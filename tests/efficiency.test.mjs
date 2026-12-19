import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {party} from '../src/party.mjs';
import {metrics} from '../src/metrics.mjs';
import {deliver} from '../src/metric-delivery.mjs';
import worker from '../src/worker.mjs';
import {etDate} from '../public/rules.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 sql.exec(SCHEMA.join(';'));
 t.after(()=>sql.close());
 const counts={reads:0,writes:0};
 function prepare(q,args=[]){
  return {
   bind:(...values)=>prepare(q,values),
   first(){counts.reads++;return sql.prepare(q).get(...args)},
   all(){counts.reads++;return {results:sql.prepare(q).all(...args)}},
   run(){counts.writes++;return {meta:sql.prepare(q).run(...args)}}
  };
 }
 const DB={prepare,batch(stmts){
  sql.exec('BEGIN IMMEDIATE');
  try{const result=stmts.map(s=>s.run());sql.exec('COMMIT');return result}
  catch(e){sql.exec('ROLLBACK');throw e}
 }};
 return {sql,counts,env:{DB,PLATFORM:'vercel',DAILY_SYNC:'true',HISTORICAL_ARCHIVE:'true'}};
}

test('lost acknowledgement retries a single anonymous batch and preserves event multiplicity',async t=>{
 const {env:{DB},sql}=fixture(t);
 const retries=[];
 let attempts=0;
 const send=async(path,options)=>{
  assert.equal(options.credentials,'omit');
  const request=new Request('https://test.invalid'+path,options);
  request.headers.set('Sec-Fetch-Site','same-origin');
  const response=await metrics(request,DB,'local');
  assert.equal(response.status,200);
  if(++attempts===1)throw Error('connection lost after commit');
  return response;
 };
 await deliver(['Page:Home','Page:Home','Tier:rare'],'a'.repeat(32),send,fn=>retries.push(fn));
 assert.equal(retries.length,1);
 await retries.shift()();
 assert.equal(attempts,2);
 assert.deepEqual(sql.prepare('SELECT n FROM site_totals ORDER BY metric').all().map(row=>row.n),[2,1]);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM metric_receipts').get().n,1);
 const url='https://test.invalid/api/metrics?live=1&directory=1';
 assert.equal((await metrics(new Request(url),DB,'local')).status,401);
 const result=await metrics(new Request(url,{headers:{Authorization:'Bearer local'}}),DB,'local');
 assert.match(result.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual(await result.json(),{activity:[],directory:{rooms:[]}});
});

test('pending daily can publish immediately, immutable metadata is reused, player completion is private',async t=>{
 const {sql,env,counts}=fixture(t);
 const player=crypto.randomUUID(),date=etDate();
 const today=id=>worker.fetch(new Request('https://test.invalid/api/today',{headers:{Cookie:'ok_player='+id}}),env,{});
 assert.equal((await (await today(player)).json()).dailyPending,true);
 sql.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').run('live:'+date,1,'test',JSON.stringify({
  verifiedDaily:true,date,originalDate:date,archiveId:'edition',prompts:Array.from({length:7},()=>({text:'Test'}))
 }));
 const before=counts.reads;
 const [a,b]=await Promise.all([today(player),today(player)]);
 assert.equal(counts.reads-before,3);
 assert.equal((await a.json()).dailyCompleted,false);
 assert.match(b.headers.get('Cache-Control'),/no-store/);
 sql.prepare("INSERT INTO runs(id,player,date,mode,created_at,completed) VALUES(?,?,?,'daily',0,1)").run('sample',player,'live:'+date);
 assert.equal((await (await today(player)).json()).dailyRunId,'sample');
 assert.equal((await (await today(crypto.randomUUID())).json()).dailyRunId,null);
 const archive=await worker.fetch(new Request('https://test.invalid/api/archive'),env,{});
 assert.match(archive.headers.get('Cache-Control'),/s-maxage/);
});

test('12 waiting players share version checks, receive personalized chat, and reauthorize after changes',async t=>{
 const {env,counts,sql}=fixture(t);
 const code='ABCDEFGH';
 const players=Array.from({length:12},(_,i)=>({name:'Diver '+i,id:crypto.randomUUID(),seen:Date.now(),hearts:1}));
 const s={code,phase:'lobby',players,host:players[0].id,puzzle:{prompts:[]},capacity:12};
 sql.prepare('INSERT INTO party_rooms(code,state,expires_at) VALUES(?,?,?)').run(code,JSON.stringify(s),Date.now()+60000);
 const call=(id,version,body,signal)=>{
  const url=new URL('https://test.invalid/api/party/'+(body?'chat':'status')+'?code='+code+'&since='+version);
  const req=new Request(url,body?{method:'POST',body:JSON.stringify(body)}:{signal});
  return party(req,env,url,id,{limit:async()=>true});
 };
 assert.equal((await call('outsider',0)).status,403);
 const awaiting=players.map(p=>call(p.id,0));
 await sleep(490);
 assert.ok(counts.reads<=15);
 await call(players[0].id,0,{code,message:'hello'});
 const views=await Promise.all(awaiting);
 for(const [i,response] of views.entries()){
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const data=await response.json();
  assert.equal(data.seat,i);assert.equal(data.chat[0].message,'hello');
  assert.ok(!('deadline' in data||'id' in data.players[0]));
 }
 const removed=call(players[11].id,1);
 await sleep(10);
 sql.exec("UPDATE party_rooms SET version=version+1,state=json_remove(state,'$.players[11]')");
 assert.equal((await removed).status,403);
 const ac=new AbortController(),request=call(players[0].id,2,null,ac.signal);
 ac.abort();await request;
 const reads=counts.reads;
 await sleep(510);
 assert.equal(counts.reads,reads);
});

test('combined pulse keeps generation, omits known config and expires abandoned presence',async t=>{
 const {env:{DB},sql}=fixture(t);
 const send=tag=>metrics(new Request('https://test.invalid/api/metrics?withControl=1&tag='+tag,{
   method:'POST',headers:{'sec-fetch-site':'same-origin','content-type':'application/json'},
   body:JSON.stringify({visitor:'a'.repeat(32),mode:'Daily',room:''})
 }),DB,'key');
 const first=await (await send('')).json();
 assert.ok(first.banner.messages.length);
 sql.exec('INSERT INTO site_control VALUES(1,123)');
 const changed=await (await send(first.tag)).json();
 assert.deepEqual(changed,{generation:123,tag:first.tag});
 sql.exec('UPDATE live_play SET seen=unixepoch()-51');
 const req=new Request('https://test.invalid/api/metrics?live=1&directory=1&responses=1',{headers:{authorization:'Bearer key'}});
 const result=await (await metrics(req,DB,'key')).json();
 assert.deepEqual(result.activity,[]);
 assert.deepEqual(result.responses,[]);
});

test('batched simultaneous statuses isolate players and recheck remote lobby changes',async t=>{
 const {env,sql,counts}=fixture(t);
 const code='ABCDEFGH',id=crypto.randomUUID(),other=crypto.randomUUID();
 sql.prepare('INSERT INTO mp_rooms VALUES(?,?,?,?,?,NULL)').run(code,id,'{"prompts":[]}',Date.now(),Date.now()+7200000);
 const join=sql.prepare('INSERT INTO mp_members VALUES(?,?,?,?)');
 join.run(code,id,'Host',0);
 const read=(player,wait='')=>worker.fetch(new Request('https://example.org/api/multiplayer/status?code='+code+'&wait='+wait,{headers:{cookie:'ok_player='+player}}),env,{});
 const views=await Promise.all([read(id),read(other),read(id)]);
 assert.equal(counts.reads,1);
 assert.equal(views[1].status,404);
 assert.equal((await views[0].json()).host,true);
 const pending=read(id,'l1');
 await sleep(25);
 join.run(code,other,'Guest',1);
 const next=await (await pending).json();
 assert.equal(next.players.length,2);
 assert.deepEqual(next.players.map(p=>p.me),[true,false]);
 assert.ok(!JSON.stringify(next).includes(other));
 const dropped=new AbortController();
 const aborted=worker.fetch(new Request('https://example.org/api/multiplayer/status?code='+code+'&wait=l2',{headers:{cookie:'ok_player='+id},signal:dropped.signal}),env,{});
 dropped.abort();
 assert.equal((await aborted).status,204);
});

test('party delta requires the matching seat and never delays a new spectator signal',async t=>{
 const {env,sql}=fixture(t);env.DB.supportsWatching=true;
 const code='ABCDEFGH',id=crypto.randomUUID(),expiry=Date.now()+7200000;
 const state={code,host:id,phase:'lobby',players:[{id,name:'Host',seen:Date.now()}],puzzle:{prompts:[]}};
 sql.prepare('INSERT INTO party_rooms VALUES(?,?,?,?)').run(code,2,JSON.stringify(state),expiry);
 const get=(player,suffix)=>worker.fetch(new Request('https://example.org/api/party/status?code='+code+suffix,{headers:{cookie:'ok_player='+player}}),env,{});
 assert.equal((await get(crypto.randomUUID(),'&base=2:0')).status,403);
 assert.equal((await (await get(id,'&base=2:1')).json()).seat,0);
 const pending=get(id,'&base=2:0&since=2');
 await sleep(30);
 sql.prepare('INSERT INTO admin_watch VALUES(?,?)').run('party:'+code+':'+expiry,Date.now()+12000);
 const delta=await (await pending).json();
 assert.equal(delta.unchanged,true);
 assert.ok(delta.watchUntil>Date.now());
 assert.ok(!('players' in delta||'deadline' in delta));
});

test('optional online count piggybacks on one warm control write and excludes expired slots',async t=>{
 const {env:{DB},sql,counts}=fixture(t);
 const post=visitor=>metrics(new Request('https://test.invalid/api/metrics?withControl=1&includeOnline=1',{
  method:'POST',headers:{'sec-fetch-site':'same-origin','content-type':'application/json'},
  body:JSON.stringify({visitor:visitor.repeat(32),mode:'Browsing',room:''})
 }),DB,'key').then(r=>r.json());
 assert.equal((await post('a')).online,1);
 const reads=counts.reads;
 assert.equal((await post('b')).online,2);
 assert.equal(counts.reads-reads,1);
 sql.exec('UPDATE live_play SET seen=unixepoch()-51');
 assert.equal((await post('a')).online,1);
 const fallback=await metrics(new Request('https://test.invalid/api/metrics?online=1'),DB,'key');
 assert.deepEqual(await fallback.json(),{online:1});
});
