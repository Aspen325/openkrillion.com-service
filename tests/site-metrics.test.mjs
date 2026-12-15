import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {metrics} from '../src/metrics.mjs';

test('daily totals reject arbitrary fields and protect reads',async()=>{
 const sql=new DatabaseSync(':memory:');
 const db={prepare(query){
   const run=(args=[])=>sql.prepare(query).run(...args);
   return {run,bind:(...args)=>({run:()=>run(args)}),all:()=>({results:sql.prepare(query).all()})};
 },batch(statements){for(const s of statements)s.run()}};
 const send=(data,token)=>metrics(new Request('https://example.org/api/metrics',{
   method:data?'POST':'GET',body:JSON.stringify(data),
   headers:{'content-type':'application/json','sec-fetch-site':'same-origin','content-length':String(JSON.stringify(data)?.length||0),authorization:'Bearer '+token}
 }),db,'test-key');
 assert.equal((await send()).status,401);
 assert.equal((await send(['Page:Home','Tier:private'])).status,400);
 assert.equal((await send(['Page:Home','Page:Home','Score:000','Time:20s+','Round:7'])).status,200);
 const rows=await (await send(undefined,'test-key')).json();
 assert.equal(rows.length,4);
 assert.equal(rows.find(row=>row.metric==='Page:Home').n,2);
 sql.close();
});
