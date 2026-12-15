import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {roomAdmin} from '../src/room-admin.mjs';
import {multiplayer} from '../src/multiplayer.mjs';
import {party} from '../src/party.mjs';

test('private spectators see only revealed play and signal both rooms',async()=>{
 const sql=new DatabaseSync(':memory:');
 for(const ddl of SCHEMA)sql.exec(ddl);
 function statement(q,args=[]){
  const st=sql.prepare(q);
  return {bind:(...a)=>statement(q,a),run:()=>st.run(...args),first:()=>st.get(...args),all:()=>({results:st.all(...args)})};
 }
 const env={DB:{prepare:statement,supportsWatching:true,batch:list=>list.map(x=>x.run())}};
 const now=Date.now(),until=now+7200000,puzzle={prompts:[{text:'Question'}]};
 sql.prepare("INSERT INTO mp_rooms VALUES('ABCDEFGH','hidden',?,?,?,?)").run(JSON.stringify(puzzle),now,until,now-1000);
 sql.exec("INSERT INTO mp_members VALUES('ABCDEFGH','hidden','Alice',1); INSERT INTO mp_answers VALUES('ABCDEFGH','hidden',0,'secret','rare',30)");
 const state={visibility:'private',phase:'playing',code:'ABCDEFGH',category:0,order:[0],puzzle,turn:0,deadline:now+20000,fuseStarted:now,players:[{id:'hidden',name:'Bob',hearts:2,seen:now}],chat:['secret']};
 sql.prepare("INSERT INTO party_rooms VALUES('ABCDEFGH',1,?,?)").run(JSON.stringify(state),until);
 const call=(token,key='key')=>roomAdmin(new Request('https://example.org/api/metrics?rooms=1&watch=1',{headers:{authorization:'Bearer '+key,'sec-fetch-site':'same-origin','content-type':'application/json'},method:token?'POST':'GET',body:token?JSON.stringify({token}):undefined}),env,'key');
 const rooms=await (await call()).json();
 assert.equal(rooms.length,2);
 for(const r of rooms){
  assert.equal((await call(r.watch,'bad')).status,401);
  assert.equal((await call(r.watch+'x')).status,403);
  const game=await (await call(r.watch)).json();
  assert.equal(game.prompt,'Question');
  assert.doesNotMatch(JSON.stringify(game),/hidden|secret/);
  const url=new URL('https://example.org/api/'+r.mode+'/status?code=ABCDEFGH');
  const res=await (r.mode==='party'?party:multiplayer)(new Request(url),env,url,'hidden',{});
  const data=await res.json();
  assert.ok(data.watchUntil>now&&data.watchUntil<=Date.now()+12000,JSON.stringify(data));
  assert.equal(data.players.length,1);
 }
});