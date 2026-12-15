import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {roomAdmin} from '../src/room-admin.mjs';

test('admins see current rosters and can only enter eligible private lobbies',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE party_rooms(code,state,expires_at);CREATE TABLE mp_rooms(code,starts_at,expires_at);CREATE TABLE mp_members(code,player,name,joined_at)');
 const until=Date.now()+7200000;
 for(const [code,extra] of [['ABCDEFGH',{}],['PUB',{visibility:'public'}],['FULL',{capacity:1}],['LIVE',{phase:'playing'}],['RATED',{rated:true}],['OVER',{phase:'finished'}],['PUBLICLIVE',{phase:'pop',visibility:'public'}]]){
  db.prepare('INSERT INTO party_rooms VALUES(?,?,?)').run(code,JSON.stringify({phase:'lobby',visibility:'private',capacity:6,players:[{seen:Date.now(),name:'<Diver>',id:'hidden-id'}],...extra}),until);
 }
 db.prepare('INSERT INTO mp_rooms VALUES(?,NULL,?)').run('JKLMPQRS',until);
 db.prepare("INSERT INTO mp_members VALUES('JKLMPQRS','host','Sam',?)").run(Date.now());
 const env={DB:{prepare:sql=>({run:()=>db.prepare(sql).run(),all:()=>({results:db.prepare(sql).all()}),bind:(...args)=>({all:()=>({results:db.prepare(sql).all(...args)})})})}};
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
 assert.equal(list.length,8);
 assert.equal(list.filter(r=>r.group==='earlier').length,3);
 assert.equal(list.find(r=>r.phase==='finished').group,'earlier');
 function pulse(mode,code){
  db.prepare("INSERT OR REPLACE INTO live_play VALUES(?,?,?,unixepoch())").run(mode,mode,createHash('sha256').update(code).digest('hex').slice(0,32));
 }
 pulse('Party','LIVE');
 assert.equal((await (await call()).json()).filter(r=>r.group==='playing').length,1);
 db.exec('UPDATE live_play SET seen=unixepoch()-51');
 assert.equal((await (await call()).json()).filter(r=>r.group==='playing').length,0);
 assert.equal(list.filter(r=>r.id).length,2);
 assert.deepEqual(list.find(r=>r.mode==='multiplayer').names,['Sam']);
 assert.deepEqual(list.find(r=>r.visibility==='public'&&r.phase==='pop').names,['<Diver>']);
 assert.ok(!JSON.stringify(list).includes('hidden-id'));
 assert.equal((await call(null)).status,200);
 assert.ok(list.filter(r=>r.visibility!=='private'||r.phase!=='lobby').every(r=>r.id===null));
 assert.ok(!JSON.stringify(list).includes('ABCDEFGH'));
 assert.equal((await call('fake')).status,409);
 for(const row of list.filter(r=>r.id)){
  const res=await call(row.id);
  assert.equal(res.headers.get('set-cookie'),'ok_player=test');
  assert.equal(joined.name,'OpenKrillion Admin');
  assert.equal(joined.code,row.mode==='party'?'ABCDEFGH':'JKLMPQRS');
 }
 db.prepare('UPDATE mp_rooms SET starts_at=?').run(Date.now());
 pulse('Multiplayer','JKLMPQRS');
 assert.equal((await (await call()).json()).find(r=>r.mode==='multiplayer').group,'playing');
 assert.deepEqual((await (await call()).json()).find(r=>r.mode==='multiplayer').names,['Sam']);
 db.exec('UPDATE mp_rooms SET starts_at=1');
 assert.equal((await (await call()).json()).find(r=>r.mode==='multiplayer').group,'earlier');
 assert.equal((await call(list.find(r=>r.mode==='multiplayer').id)).status,409);
 db.close();
});