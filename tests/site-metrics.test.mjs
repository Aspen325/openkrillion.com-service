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
 const live=async(token='test-key')=>metrics(new Request('https://example.org/api/metrics?live=1',{headers:{authorization:'Bearer '+token}}),db,'test-key');
 assert.equal((await live('invalid')).status,401);
 const sample={visitor:'a'.repeat(32),mode:'Daily',room:''};
 assert.equal((await send(sample)).status,200);
 assert.equal((await send({...sample,mode:'Party',room:'ABCD1234'})).status,400);
 const party={...sample,mode:'Party',room:'b'.repeat(32)};
 await send(party);
 await send({...party,visitor:'c'.repeat(32)});
 assert.deepEqual(await (await live()).json(),[{mode:'Party',n:2}]);
 sql.exec('UPDATE live_play SET seen=unixepoch()-51');
 assert.deepEqual(await (await live()).json(),[]);
 sql.close();
});
