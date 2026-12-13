import {checkSource} from './verify-source.mjs';
// Permission-cleared completed-review import. No remote collection in this module.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {etDate,normalize,TIERS} from '../public/rules.mjs';
import {createTursoDatabase} from '../src/vercel-db.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const manifestPath=p=>p.replace(/\.jsonl$/,'.manifest.json');
const assert=(condition,message)=>{if(!condition)throw Error(message)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function readDaily(rawPath,preparedPath,date=etDate()){
 assert(rawPath.endsWith('.jsonl')&&preparedPath.endsWith('.jsonl'),'Invalid export paths');
 const [raw,prepared,rawMeta,preparedMeta]=await Promise.all([readFile(rawPath),readFile(preparedPath),readFile(manifestPath(rawPath),'utf8').then(JSON.parse),readFile(manifestPath(preparedPath),'utf8').then(JSON.parse)]);
 return validateDaily(raw,rawMeta,preparedMeta,date,prepared);
}
export function validateDaily(raw,rawMeta,preparedMeta,date,prepared){
 const dive=148+Math.round((Date.parse(date)-Date.parse('2026-12-10'))/86400000);
 assert(rawMeta.date===date&&preparedMeta.date===date&&rawMeta.dive_number===dive&&rawMeta.origin==='https://krillion.io'&&rawMeta.method==='visible completed-game review'&&rawMeta.rights_reference&&etDate(Date.parse(rawMeta.collected_at))===date,'Source date or review provenance mismatch');
 assert(rawMeta.sha256===sha(raw)&&preparedMeta.raw_sha256===sha(raw),'Export checksum mismatch');
 const counts=Array(7).fill(0),prompts=Array(7).fill(null),groups=new Map(),chosen=new Map();
 function parse(line){
  const r=JSON.parse(line),i=r.round-1,k=normalize(r.answer??'');
  assert(r.game_id===date&&r.mode==='daily'&&r.source==='official'&&Number.isInteger(i)&&i>=0&&i<7&&typeof r.prompt==='string'&&r.prompt.trim()&&r.prompt.length<=1000&&typeof r.answer==='string'&&r.answer.length<=512&&k&&k.length<=256&&Object.hasOwn(TIERS,r.tier)&&TIERS[r.tier].score===r.score,'Invalid official row');
  return {i,k,prompt:r.prompt,answer:r.answer,tier:r.tier,score:r.score};
 }
 for(const line of raw.toString('utf8').split(/\r?\n/).filter(Boolean)){
  const r=parse(line);counts[r.i]++;
  if(prompts[r.i]===null)prompts[r.i]=r.prompt;
  assert(prompts[r.i]===r.prompt,'Conflicting prompt');
  const key=r.i+':'+r.k,old=groups.get(key);
  if(!old||r.score<old.score){groups.set(key,r);chosen.set(key,line)}
 }
 assert(counts.every(n=>n>0)&&same(counts,rawMeta.round_counts)&&counts.reduce((a,b)=>a+b,0)===rawMeta.total&&preparedMeta.raw_total===rawMeta.total,'Raw round count mismatch');
 // Python prepare.py retains source serialization and first-key insertion order.
 prepared??=Buffer.from([...chosen.values()].join('\n')+'\n');
 assert(preparedMeta.sha256===sha(prepared),'Prepared checksum mismatch');
 const unique=Array(7).fill(0),rows=[],seen=new Set();
 for(const line of prepared.toString('utf8').split(/\r?\n/).filter(Boolean)){
  const r=parse(line),key=r.i+':'+r.k;
  assert(!seen.has(key)&&same(r,groups.get(key)),'Normalized export differs from raw source');
  seen.add(key);unique[r.i]++;rows.push(r);
 }
 assert(seen.size===groups.size&&same(unique,preparedMeta.round_counts)&&rows.length===preparedMeta.total,'Prepared count mismatch');
 return {date,dive,rawCount:rawMeta.total,counts:unique,rows,prompts,id:'live:'+date+':'+sha(prepared)};
}
export async function stageDaily(db,e,{today=etDate}={}){
 const key='live:'+e.date;
 assert(e.date===today(),'Only today may be published');
 const puzzle={date:e.date,originalDate:e.date,dayNumber:e.dive,source:'Authorized Krillion completed-review edition',archiveId:e.id,verifiedDaily:true,prompts:e.prompts.map((text,i)=>({id:'p'+(i+1),text,answerCount:e.counts[i]}))};
 const content=JSON.stringify(puzzle);
 const old=await db.prepare('SELECT content FROM puzzles WHERE date=?').bind(key).first();
 assert(!old||old.content===content,'A different immutable daily edition is already published');
 if(!old){
  for(let offset=0;offset<e.rows.length;offset+=500){
   const statements=[];
   for(let j=offset;j<Math.min(offset+500,e.rows.length);j+=100){
    const chunk=e.rows.slice(j,Math.min(j+100,e.rows.length));
    statements.push(db.prepare('INSERT OR IGNORE INTO archive_answers(edition,round,answer_key,answer,tier,score) VALUES '+chunk.map(()=>'(?,?,?,?,?,?)').join(',')).bind(...chunk.flatMap(r=>[e.id,r.i,r.k,r.answer,r.tier,r.score])));
   }
   await db.batch(statements);
  }
 }
 const actual=(await db.prepare('SELECT round,COUNT(*) AS n FROM archive_answers WHERE edition=? GROUP BY round ORDER BY round').bind(e.id).all()).results;
 assert(actual.length===7&&actual.every((r,i)=>r.round===i&&r.n===e.counts[i]),'Staged round counts mismatch');
 // Check all persisted normalized keys and scores; a conflicting staged row must never be published.
 const expected=new Map(e.rows.map(r=>[r.i+':'+r.k,r]));
 for(let i=0;i<7;i++){
  let cursor='',n=0;
  for(;;){
   const page=(await db.prepare('SELECT answer_key,answer,tier,score FROM archive_answers WHERE edition=? AND round=? AND answer_key>? ORDER BY answer_key LIMIT 1000').bind(e.id,i,cursor).all()).results;
   for(const row of page){
    const r=expected.get(i+':'+row.answer_key);
    assert(r&&r.answer===row.answer&&r.tier===row.tier&&r.score===row.score,'Staged row mismatch');n++;
   }
   if(page.length<1000)break;
   cursor=page.at(-1).answer_key;
  }
  assert(n===e.counts[i],'Staged verification count mismatch');
 }
 assert(e.date===today(),'Day changed during import');
 const result=await db.prepare('INSERT OR IGNORE INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind(key,e.dive,puzzle.source,content).run();
 const final=await db.prepare('SELECT content FROM puzzles WHERE date=?').bind(key).first();
 assert(final?.content===content,'Another edition won publication');
 return {date:e.date,dive:e.dive,displayed:e.rawCount,normalized:e.rows.length,roundCounts:e.counts,status:result.meta.changes?'published':'already-published'};
}
async function main(){
 const [raw,prepared]=process.argv.slice(2);
 assert(process.env.OK_DAILY_PUBLISH==='true'&&process.env.OK_DAILY_RIGHTS_REFERENCE?.trim(),'Publication authorization missing');
 const edition=await readDaily(raw,prepared);
 await checkSource(edition);
 const db=createTursoDatabase({url:process.env.TURSO_DATABASE_URL,token:process.env.TURSO_AUTH_TOKEN});
 console.log(JSON.stringify(await stageDaily(db,edition)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Daily publication failed; inspect private logs.');process.exitCode=1});
