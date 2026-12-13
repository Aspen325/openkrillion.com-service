// Live acceptance only. No Turso connection or persistent storage.
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {stageDaily,readDaily} from './publish-daily.mjs';
import {checkSource} from './verify-source.mjs';
import {initCache,storeExport,loadExport} from './daily-export-cache.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(SCHEMA.join(';'));
function prepare(sql,args=[]){
 const stmt=sqlite.prepare(sql);
 return {bind:(...v)=>prepare(sql,v),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};
}
let interrupt=false;
const DB={prepare,batch(stmts){
 if(interrupt&&sqlite.prepare('SELECT 1 FROM archive_answers LIMIT 1').get())throw Error('interrupted');
 sqlite.exec('BEGIN');
 try{const result=stmts.map(s=>s.run());sqlite.exec('COMMIT');return result}
 catch(e){sqlite.exec('ROLLBACK');throw e}
}};
async function request(path,data){
 const r=await worker.fetch(new Request('https://isolated.test/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),
  {DB,DAILY_SYNC:'true',HISTORICAL_ARCHIVE:'true',LOCAL_DEVELOPMENT:'true'}, {});
 assert(r.ok);return r.json();
}
async function main(){
 const [raw,prepared]=process.argv.slice(2);
 const e=await readDaily(raw,prepared);
 await checkSource(e);
 await initCache(DB);
 const bytes=await readFile(raw);
 await storeExport(DB,e.date,bytes,await readFile(raw.replace(/\.jsonl$/,'.manifest.json'),'utf8'));
 assert(bytes.equals((await loadExport(DB,e.date)).raw));
 if(e.rows.length>500){
  interrupt=true;await assert.rejects(stageDaily(DB,e),/interrupted/);interrupt=false;
  assert((await request('today')).dailyPending);
 }
 const summary=await stageDaily(DB,e);
 assert.equal(summary.status,'published');
 assert.equal((await stageDaily(DB,e)).status,'already-published');
 const today=await request('today'),solo=await request('start',{}),room=await request('multiplayer/create',{edition:'daily',name:'Test'});
 assert(today.verifiedDaily&&solo.verifiedDaily&&room.verifiedDaily);
 for(const result of [today,solo])assert.deepEqual(result.prompts.map(p=>p.text),e.prompts);
 assert.equal(JSON.parse(prepare('SELECT puzzle FROM mp_rooms WHERE code=?',[room.code]).first().puzzle).archiveId,e.id);
 console.log(JSON.stringify({...summary,status:'isolated-pass'}));
}
main().catch(()=>{console.error('Isolated validation failed');process.exitCode=1}).finally(()=>sqlite.close());
