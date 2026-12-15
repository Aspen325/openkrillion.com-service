import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {multiplayer,SLOT_MS} from '../src/multiplayer.mjs';
import {SCHEMA} from '../src/vercel-schema.mjs';

test('simultaneous rematch needs every seat and resets answers only once',async()=>{
 const sql=new DatabaseSync(':memory:');
 for(const statement of SCHEMA.filter(s=>s.includes('CREATE TABLE IF NOT EXISTS mp_')))sql.exec(statement);
 const db={prepare(query){return {bind(...args){
   const stmt=sql.prepare(query);
   return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};
 }}},batch(stmts){return stmts.map(s=>s.run())}};
 const code='ABCDEFGH',url=new URL('https://example.org/api/multiplayer/rematch');
 let time=1000000;
 sql.prepare('INSERT INTO mp_rooms VALUES(?,?,?,?,?,?)').run(code,'a',JSON.stringify({originalDate:'old',prompts:[]}),0,7200000,0);
 for(const p of ['a','b','c'])sql.prepare('INSERT INTO mp_members VALUES(?,?,?,?)').run(code,p,p,0);
 sql.prepare('INSERT INTO mp_answers VALUES(?,?,?,?,?,?)').run(code,'a',6,'answer','rare',60);
 const send=(player,ready=true,match=0)=>multiplayer(new Request(url,{method:'POST',body:JSON.stringify({code,ready,match})}),{DB:db},url,player,{
  now:()=>time,limit:()=>true,puzzleFor:async(_,mode,excluded)=>{
    assert.equal(mode,'random');assert.deepEqual(excluded,['old']);return {originalDate:'new',prompts:[]};
  }
 });
 assert.equal((await send('outsider')).status,403);
 assert.deepEqual((await (await send('a')).json()).rematch.ready,[0]);
 assert.deepEqual((await (await send('a')).json()).rematch.ready,[0]);
 assert.deepEqual((await (await send('a',false)).json()).rematch.ready,[]);
 const responses=await Promise.all([send('b'),send('c')]);
 assert.ok(responses.every(r=>r.ok));
 const results=await (await send('b')).json();
 assert.equal(results.players[0].score,60);
 assert.equal(results.rematch.ready.length,2);
 const next=await (await send('a')).json();
 assert.equal(next.phase,'countdown');assert.equal(next.deadline,time+5000);
 assert.equal(next.players.length,3);assert.ok(next.players.every(p=>p.score===0));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mp_answers').get().n,0);
 assert.equal((await send('a')).status,409);
 time+=5000+7*SLOT_MS;
 assert.equal((await send('a')).status,409);
 assert.deepEqual((await (await send('a',true,1)).json()).rematch.ready,[0]);
 sql.close();
});