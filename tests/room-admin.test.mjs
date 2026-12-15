import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {roomAdmin} from '../src/room-admin.mjs';

test('only admins can list and join private waiting rooms',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE party_rooms(code,state,expires_at);CREATE TABLE mp_rooms(code,starts_at,expires_at);CREATE TABLE mp_members(code,player)');
 const until=Date.now()+7200000;
 for(const [code,extra] of [['ABCDEFGH',{}],['PUB',{visibility:'public'}],['FULL',{capacity:1}],['LIVE',{phase:'playing'}],['RATED',{rated:true}]]){
  db.prepare('INSERT INTO party_rooms VALUES(?,?,?)').run(code,JSON.stringify({phase:'lobby',visibility:'private',capacity:6,players:[{seen:Date.now()}],...extra}),until);
 }
 db.prepare('INSERT INTO mp_rooms VALUES(?,NULL,?)').run('JKLMPQRS',until);
 db.exec("INSERT INTO mp_members VALUES('JKLMPQRS','host')");
 const env={DB:{prepare:sql=>({bind:(...args)=>({all:()=>({results:db.prepare(sql).all(...args)})})})}};
 let joined;
 const worker={async fetch(request,context){
   assert.ok(context.ROOM_ADMIN_JOIN);
   assert.equal(request.headers.get('authorization'),null);
   joined=await request.json();
   return Response.json({},{headers:{'Set-Cookie':'ok_player=test'}});
 }};
 const call=(id,key='secret')=>roomAdmin(new Request('https://example.com/api/metrics?rooms=1',{
  headers:{authorization:'Bearer '+key,'sec-fetch-site':'same-origin','content-type':'application/json'},
  method:id?'POST':'GET',body:id?JSON.stringify({id}):undefined
 }),env,'secret',worker);
 assert.equal((await call(null,'wrong')).status,401);
 const list=await (await call()).json();
 assert.equal(list.length,2);
 assert.ok(!JSON.stringify(list).includes('ABCDEFGH'));
 assert.equal((await call('fake')).status,409);
 for(const row of list){
  const res=await call(row.id);
  assert.equal(res.headers.get('set-cookie'),'ok_player=test');
  assert.equal(joined.name,'OpenKrillion Admin');
  assert.equal(joined.code,row.mode==='party'?'ABCDEFGH':'JKLMPQRS');
 }
 db.exec('UPDATE mp_rooms SET starts_at=1');
 assert.equal((await call(list[1].id)).status,409);
 db.close();
});