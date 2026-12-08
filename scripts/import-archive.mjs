// Import only data for which the operator has permission. No automatic downloads.
// Node 24+. Default is a local validation/dry run; publish requires an explicit rights reference.
import { createReadStream } from 'node:fs';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createTursoDatabase } from '../src/vercel-db.mjs';
import { normalize,TIERS,etDate } from '../public/rules.mjs';
const [file,...args]=process.argv.slice(2);
const opt=key=>args.find(a=>a.startsWith('--'+key+'='))?.slice(key.length+3);
const publish=args.includes('--publish'), start=opt('start'), rights=opt('rights-reference'), attribution=opt('attribution');
function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s}
if(!file||!validDate(start))throw Error('Usage: node scripts/import-archive.mjs authorized.jsonl.gz --start=YYYY-MM-DD [--publish --rights-reference=REFERENCE --attribution=SOURCE]');
if(publish&&(!rights||!attribution||start<=etDate()))throw Error('Publish requires a future start date, source attribution and a documented permission reference.');
const dir=await mkdtemp(join(tmpdir(),'ok-archive-')), local=new DatabaseSync(join(dir,'stage.sqlite'));
try{
 local.exec('PRAGMA journal_mode=WAL; CREATE TABLE meta(game TEXT, round INTEGER, prompt TEXT, PRIMARY KEY(game,round)); CREATE TABLE answers(game TEXT,round INTEGER,k TEXT,answer TEXT,tier TEXT,score INTEGER,PRIMARY KEY(game,round,k)) WITHOUT ROWID');
 const meta=local.prepare('INSERT OR IGNORE INTO meta VALUES(?,?,?)'), getMeta=local.prepare('SELECT prompt FROM meta WHERE game=? AND round=?'), add=local.prepare('INSERT OR IGNORE INTO answers VALUES(?,?,?,?,?,?)'), get=local.prepare('SELECT tier,score FROM answers WHERE game=? AND round=? AND k=?');
 const hash=createHash('sha256');let accepted=0,skipped=0,duplicates=0,conflicts=0;
 const input=createReadStream(file), lines=createInterface({input:file.endsWith('.gz')?input.pipe(createGunzip()):input,crlfDelay:Infinity});
 local.exec('BEGIN');
 for await(const line of lines){
   if(!line.trim())continue;
   hash.update(line+'\n');
   const row=JSON.parse(line);
   // Do not present observed player submissions as publisher-accepted answers.
   if(row.mode!=='daily'||row.source!=='official'){skipped++;continue;}
   const game=row.game_id,round=row.round-1,key=normalize(row.answer??'');
   if(!validDate(game)||!Number.isInteger(round)||round<0||round>6||typeof row.prompt!=='string'||!row.prompt.trim()||row.prompt.length>1000||typeof row.answer!=='string'||!key||key.length>256||row.answer.length>512||!Object.hasOwn(TIERS,row.tier)||row.score!==TIERS[row.tier].score)throw Error('Invalid official row: '+game+' round '+row.round);
   meta.run(game,round,row.prompt);
   if(getMeta.get(game,round).prompt!==row.prompt)throw Error('Conflicting prompt text: '+game+' round '+round);
   if(!add.run(game,round,key,row.answer,row.tier,row.score).changes){duplicates++;const old=get.get(game,round,key);if(old.tier!==row.tier||old.score!==row.score)conflicts++;}
   else accepted++;
   if((accepted+duplicates)%20000===0)local.exec('COMMIT; BEGIN');
 }
 local.exec('COMMIT');
 if(conflicts)throw Error(conflicts+' normalized answer keys have conflicting tiers. Resolve these conflicts before publishing.');
 const digest=hash.digest('hex'),games=local.prepare('SELECT game,COUNT(*) AS n FROM meta GROUP BY game ORDER BY game').all();
 if(!games.length||games.some(g=>g.n!==7))throw Error('Every imported edition must have all seven rounds.');
 const schedule=games.map((g,i)=>({originalDate:g.game,playDate:new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10),id:digest+':'+g.game}));
 console.log(JSON.stringify({mode:publish?'publish':'dry-run',editions:games.length,accepted,duplicates,skipped,firstPlayDate:schedule[0].playDate,lastPlayDate:schedule.at(-1).playDate},null,2));
 if(!publish)process.exitCode=0;
 else{
  const db=createTursoDatabase({url:process.env.TURSO_DATABASE_URL,token:process.env.TURSO_AUTH_TOKEN});
  // Reject existing schedules, except an identical, previously published edition.
  for(const e of schedule){
   const old=await db.prepare('SELECT content FROM puzzles WHERE date=?').bind(e.playDate).first();
   if(old&&JSON.parse(old.content).archiveId!==e.id)throw Error('Date already has a puzzle: '+e.playDate);
  }
  const select=local.prepare('SELECT round,k,answer,tier,score FROM answers WHERE game=? ORDER BY round,k');
  for(const e of schedule){
   const old=await db.prepare('SELECT content FROM puzzles WHERE date=?').bind(e.playDate).first();
   if(old&&JSON.parse(old.content).archiveId===e.id)continue;
   let batch=[],chunk=[];
   async function flush(){
    if(chunk.length){const values=chunk.map(()=>'(?,?,?,?,?,?)').join(',');batch.push(db.prepare('INSERT OR IGNORE INTO archive_answers(edition,round,answer_key,answer,tier,score) VALUES '+values).bind(...chunk.flat()));chunk=[];}
    if(batch.length){await db.batch(batch);batch=[];}
   }
   for(const row of select.iterate(e.originalDate)){
    chunk.push([e.id,row.round,row.k,row.answer,row.tier,row.score]);
    if(chunk.length===100){const values=chunk.map(()=>'(?,?,?,?,?,?)').join(',');batch.push(db.prepare('INSERT OR IGNORE INTO archive_answers(edition,round,answer_key,answer,tier,score) VALUES '+values).bind(...chunk.flat()));chunk=[];}
    if(batch.length>=5)await flush();
   }
   await flush();
   const prompts=local.prepare('SELECT round,prompt FROM meta WHERE game=? ORDER BY round').all(e.originalDate).map(p=>({id:'p'+(p.round+1),text:p.prompt}));
   const expected=local.prepare('SELECT COUNT(*) AS n FROM answers WHERE game=?').get(e.originalDate).n;
   const actual=await db.prepare('SELECT COUNT(*) AS n FROM archive_answers WHERE edition=?').bind(e.id).first();
   if(actual.n!==expected)throw Error('Incomplete edition '+e.originalDate);
   const puzzle={date:e.playDate,dayNumber:Math.floor((Date.parse(e.playDate)-Date.parse('2026-07-16'))/86400000)+1,source:attribution,archiveId:e.id,originalDate:e.originalDate,prompts};
   const saved=await db.prepare('INSERT OR IGNORE INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind(e.playDate,puzzle.dayNumber,puzzle.source,JSON.stringify(puzzle)).run();
   if(!saved.meta.changes)throw Error('Date was occupied during import: '+e.playDate);
   console.log('Published authorized edition '+e.originalDate+' for '+e.playDate+' ('+expected+' answers)');
  }
 }
}finally{local.close();await rm(dir,{recursive:true,force:true});}
