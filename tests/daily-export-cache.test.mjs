import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes} from 'node:crypto';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {initCache,loadExport,storeExport,claimAttempt} from '../scripts/daily-export-cache.mjs';
test('private cache persists exact export across retries and bounds guest attempts',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(SCHEMA.join(';'));
 const prepare=(q,args=[])=>({bind(...v){return prepare(q,v)},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}}}});
 let fail=false;
 const db={prepare,async batch(stmts){if(fail){fail=false;throw Error('synthetic failure')}sql.exec('BEGIN');try{const result=[];for(const s of stmts)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
 try{
  await initCache(db);const day='2026-12-11',raw=randomBytes(300000),digest=createHash('sha256').update(raw).digest('hex'),meta=JSON.stringify({date:day,sha256:digest});
  assert.equal(await loadExport(db,day),null);
  assert.equal(await claimAttempt(db,day),1);
  assert.equal(await claimAttempt(db,day),2);
  assert.equal(await claimAttempt(db,day),3);
  await assert.rejects(claimAttempt(db,day));
  fail=true;await assert.rejects(storeExport(db,day,raw,meta));
  assert.equal(await loadExport(db,day),null);
  await storeExport(db,day,raw,meta);assert.deepEqual((await loadExport(db,day)).raw,raw);
  await storeExport(db,day,raw,meta);
  const changed=Buffer.from('different'),changedMeta=JSON.stringify({date:day,sha256:createHash('sha256').update(changed).digest('hex')});
  await assert.rejects(storeExport(db,day,changed,changedMeta));
  sql.prepare('DELETE FROM daily_sync_export_chunks WHERE date=? AND idx=0').run(day);
  await assert.rejects(loadExport(db,day));
 }finally{sql.close()}
});
