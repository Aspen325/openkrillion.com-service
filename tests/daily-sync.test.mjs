import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {stageDaily,readDaily} from '../scripts/publish-daily.mjs';
import {etDate} from '../public/rules.mjs';
import worker from '../src/worker.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

test('same-day validation, partial failure, retry, duplicate and both selectors',async()=>{
 const date=etDate(),dive=148+Math.round((Date.parse(date)-Date.parse('2026-12-10'))/86400000);
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(SCHEMA.join(';'));
 const wrap=(sql,args=[])=>({bind(...v){return wrap(sql,v)},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}});
 let failAt=2,batches=0;
 const DB={prepare:wrap,async batch(stmts){if(++batches===failAt)throw Error('synthetic interruption');sqlite.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 const env={DB,DAILY_SYNC:'true',HISTORICAL_ARCHIVE:'true',REFERENCE_SYNC:'false',LOCAL_DEVELOPMENT:'true'};
 const call=async(path,data,cookie='')=>{const res=await worker.fetch(new Request('https://example.test'+path,{headers:{Cookie:cookie,'Content-Type':'application/json'},...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})}),env,{});return {status:res.status,body:await res.json(),cookie:res.headers.get('Set-Cookie')?.split(';')[0]}};
 const dir=await mkdtemp(join(tmpdir(),'daily-sync-'));
 try{
  // A synthetic 700-row export: no third-party answer data or network calls.
  const rows=Array.from({length:700},(_,i)=>({mode:'daily',source:'official',game_id:date,round:Math.floor(i/100)+1,prompt:'Synthetic round '+(Math.floor(i/100)+1),answer:'Synthetic answer '+i,tier:'rare',score:60}));
  const bytes=rows.map(r=>JSON.stringify(r)).join('\n')+'\n',sha=createHash('sha256').update(bytes).digest('hex'),counts=Array(7).fill(100);
  const raw=join(dir,'raw.jsonl'),prepared=join(dir,'prepared.jsonl');
  await writeFile(raw,bytes);await writeFile(prepared,bytes);
  await writeFile(join(dir,'raw.manifest.json'),JSON.stringify({date,dive_number:dive,origin:'https://krillion.io',method:'visible completed-game review',rights_reference:'synthetic fixture',collected_at:new Date().toISOString(),round_counts:counts,total:700,sha256:sha}));
  await writeFile(join(dir,'prepared.manifest.json'),JSON.stringify({date,round_counts:counts,total:700,raw_total:700,raw_sha256:sha,sha256:sha}));
  const e=await readDaily(raw,prepared,date);
  assert.equal((await call('/api/today')).body.dailyPending,true);
  assert.equal((await call('/api/start',{})).status,409);
  assert.equal((await call('/api/multiplayer/create',{name:'Host',edition:'daily'})).status,409);
  // An already-existing historical run must keep its original puzzle and ranking.
  const oldPuzzle={date,dayNumber:1,source:'Legacy',prompts:Array.from({length:7},(_,i)=>({id:'p'+i,text:'Old '+i,answers:[{answer:'Old',tier:'rare'}]}))};
  sqlite.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').run(date,1,'Legacy',JSON.stringify(oldPuzzle));
  const player=crypto.randomUUID(),oldRun=crypto.randomUUID(),cookie='ok_player='+player;
  sqlite.prepare("INSERT INTO runs(id,player,date,mode,round_start,created_at) VALUES(?,?,?,'daily',?,?)").run(oldRun,player,date,Date.now(),Date.now());
  await assert.rejects(stageDaily(DB,e));
  assert.equal((await call('/api/today')).body.dailyPending,true);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM archive_answers').get().n,500);
  failAt=-1;
  assert.equal((await stageDaily(DB,e)).status,'published');
  assert.equal((await stageDaily(DB,e)).status,'already-published');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM archive_answers').get().n,700);
  const today=(await call('/api/today',undefined,cookie)).body;
  assert.equal(today.dailyPending,false);assert.equal(today.originalDate,date);
  const old=await call('/api/state?run='+oldRun,undefined,cookie);assert.equal(old.body.prompts[0].text,'Old 0');
  const solo=await call('/api/start',{},cookie);
  assert.equal(solo.body.verifiedDaily,true);assert.notEqual(solo.body.runId,oldRun);assert.equal(solo.body.prompts[0].text,today.prompts[0].text);
  const mp=await call('/api/multiplayer/create',{name:'Host',edition:'daily'},cookie);
  assert.equal(mp.status,201);assert.equal(mp.body.verifiedDaily,true);
  const saved=JSON.parse(sqlite.prepare('SELECT puzzle FROM mp_rooms WHERE code=?').get(mp.body.code).puzzle);
  assert.equal(saved.archiveId,e.id);assert.equal(saved.prompts[0].text,today.prompts[0].text);
  assert.equal(sqlite.prepare('SELECT date FROM runs WHERE id=?').get(solo.body.runId).date,'live:'+date);
  await assert.rejects(stageDaily(DB,{...e,id:'different'}));
 }finally{sqlite.close();await rm(dir,{recursive:true,force:true})}
});
