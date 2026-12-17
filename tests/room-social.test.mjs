import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {multiplayer} from '../src/multiplayer.mjs';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {metrics,ensurePresence} from '../src/metrics.mjs';

function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const statement of SCHEMA.filter(s=>s.includes('CREATE TABLE IF NOT EXISTS mp_')))sql.exec(statement);
 function wrap(query,args=[]){
  const stmt=sql.prepare(query);
  return {bind:(...values)=>wrap(query,values),first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})};
 }
 return {sql,db:{prepare:wrap,batch:stmts=>stmts.map(s=>s.run())}};
}

test('online count exposes only active browser total',async()=>{
 const {sql,db}=fixture();
 await ensurePresence(db);
 sql.exec("INSERT INTO live_play VALUES ('one','Party','private',unixepoch()),('two','Browsing','',unixepoch()-52)");
 const res=await metrics(new Request('https://example.org/api/metrics?online=1'),db,'test');
 assert.deepEqual(await res.json(),{online:1});
 sql.close();
});

test('room chat is private, throttled and tied to membership through a kick',async()=>{
 const {sql,db}=fixture(),code='ABCDEFGH';
 const host='private-host',guest='private-guest';
 sql.prepare('INSERT INTO mp_rooms VALUES(?,?,?,?,?,?)').run(code,host,JSON.stringify({mpVotes:[guest]}),0,7200000,null);
 for(const [id,name] of [[host,'Reef'],[guest,'Wave']])sql.prepare('INSERT INTO mp_members VALUES(?,?,?,?)').run(code,id,name,1);
 const send=(player,data,route='social')=>{
  const url=new URL('https://example.org/api/multiplayer/'+route+'?code='+code);
  return multiplayer(new Request(url,data?{method:'POST',body:JSON.stringify({code,...data})}:{}),{DB:db},url,player,{now:()=>1000,limit:()=>true});
 };
 const msg={action:'chat',name:'Fake',message:'Hello'};
 assert.equal((await send('outsider')).status,403);
 assert.equal((await send('outsider',msg)).status,403);
 assert.equal((await send(guest,msg)).status,200);
 assert.equal((await send(guest,msg)).status,429);
 const view=await (await send(host)).json();
 assert.equal(view.messages[0].name,'Wave');
 assert.ok(!JSON.stringify(view).includes('private-'));
 const target=view.players.find(p=>!p.host);
 const kick={action:'kick',...target};
 assert.equal((await send(guest,kick)).status,403);
 assert.equal((await send(host,{...kick,joined:2})).status,409);
 sql.prepare('INSERT INTO mp_answers VALUES(?,?,?,?,?,?)').run(code,guest,0,'answer','rare',60);
 assert.equal((await send(host,kick)).status,200);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM mp_answers').get().n,0);
 assert.equal((await send(guest)).status,403);
 assert.equal((await send(guest,msg)).status,403);
 assert.equal((await send(guest,{name:'New'},'join')).status,403);
 assert.deepEqual((await (await send(host)).json()).messages,[]);
 assert.deepEqual(JSON.parse(sql.prepare('SELECT puzzle FROM mp_rooms').get().puzzle).mpVotes,[]);
 sql.close();
});
