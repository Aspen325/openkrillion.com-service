import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createTursoDatabase } from '../src/vercel-db.mjs';
import { restoreRequest } from '../api/index.mjs';
import worker from '../src/worker.mjs';
import { DEMO } from '../src/demo.mjs';

function fixture() {
  const sqlite=new DatabaseSync(':memory:');
  let calls=0;
  function execute(stmt) {
    const s=sqlite.prepare(stmt.sql);
    const args=(stmt.args||[]).map(v=>v.type==='integer'?Number(v.value):v.type==='null'?null:v.value);
    if (stmt.want_rows===false) { const r=s.run(...args); return {cols:[],rows:[],affected_row_count:Number(r.changes)}; }
    const list=s.all(...args), names=s.columns().map(c=>c.name);
    return {cols:names.map(name=>({name})),rows:list.map(r=>names.map(n=>{
      const v=r[n];return v===null?{type:'null'}:typeof v==='number'?{type:'integer',value:String(v)}:{type:'text',value:v};
    })),affected_row_count:0};
  }
  const fake=async (url,options)=>{
    calls++;
    assert.equal(url,'https://test.turso.io/v2/pipeline');
    assert.equal(options.headers.Authorization,'Bearer mock');
    const {requests}=JSON.parse(options.body);
    assert.equal(requests.at(-1).type,'close');
    const req=requests[0];let result;
    if(req.type==='execute') result=execute(req.stmt);
    else {
      const step_results=[],step_errors=[];
      const check=c=>!c|| (c.type==='ok'?!!step_results[c.step]:c.type==='not'?!check(c.cond):c.conds.every(check));
      for(const step of req.batch.steps){
        if(!check(step.condition)){step_results.push(null);step_errors.push(null);continue;}
        try{step_results.push(execute(step.stmt));step_errors.push(null);}
        catch(e){step_results.push(null);step_errors.push({message:e.message});}
      }
      result={step_results,step_errors};
    }
    return Response.json({results:[{type:'ok',response:{result}},{type:'ok',response:{type:'close'}}]});
  };
  return { sqlite, db:createTursoDatabase({url:'libsql://test.turso.io',token:'mock',fetcher:fake}),calls:()=>calls };
}

test('Turso adapter bootstraps schema, binds values and rolls back a failed batch',async()=>{
  const {sqlite,db}=fixture();
  try{
    assert.deepEqual(await db.prepare('SELECT 1 AS ok').first(),{ok:1});
    assert.ok(sqlite.prepare('PRAGMA table_info(runs)').all().some(c=>c.name==='paused_at'));
    await db.prepare('CREATE TABLE test (name TEXT PRIMARY KEY)').run();
    await db.prepare('INSERT INTO test VALUES(?)').bind("O'Reilly").run();
    assert.deepEqual((await db.prepare('SELECT * FROM test').all()).results,[{name:"O'Reilly"}]);
    await assert.rejects(db.batch([db.prepare('INSERT INTO test VALUES(?)').bind('rollback'),db.prepare('INSERT INTO test VALUES(?)').bind("O'Reilly")]));
    assert.equal(await db.prepare('SELECT * FROM test WHERE name=?').bind('rollback').first(),null);
  }finally{sqlite.close();}
});

test('full game persists through the Turso adapter and keeps answers atomic',async()=>{
  const {sqlite,db}=fixture();
  const env={DB:db,PLATFORM:'vercel',REFERENCE_SYNC:'false',LOCAL_DEVELOPMENT:'true',ASSETS:{fetch:async()=>new Response(null,{status:404})}};
  let cookie='';
  const call=async(path,data)=>{
    const request=new Request('https://example.vercel.app'+path,{headers:{Cookie:cookie,'Content-Type':'application/json'},...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})});
    const res=await worker.fetch(request,env,{});
    if(res.headers.has('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0];
    assert.equal(res.status,200);
    return res.json();
  };
  try{
    const g=await call('/api/start',{practice:true});
    for(let round=0;round<7;round++){
      const answer=DEMO.prompts[round].answers.find(a=>a.tier==='krillion').answer;
      const r=await call('/api/answer',{runId:g.runId,round,answer,confirm:true});
      assert.equal(r.state.score,(round+1)*100);
      if(round<6)await call('/api/next',{runId:g.runId});
    }
    const review=await call('/api/review?run='+g.runId);
    assert.equal(review.prompts.length,7);
    assert.equal((await call('/api/state?run='+g.runId)).completed,true);
  }finally{sqlite.close();}
});

test('rewrite restoration retains query parameters and POST body',async()=>{
  const r=restoreRequest(new Request('https://example.vercel.app/api/index?__ok_route=%2Fapi%2Fanswer&run=abc',{method:'POST',body:'{"answer":"test"}',headers:{'Content-Type':'application/json'}}));
  assert.equal(r.url,'https://example.vercel.app/api/answer?run=abc');
  assert.equal(await r.text(),'{"answer":"test"}');
  assert.equal(restoreRequest(new Request('https://example.vercel.app/api/index')),null);
  assert.equal(restoreRequest(new Request('https://example.vercel.app/api/today')).url,'https://example.vercel.app/api/today');
});


test('multiplayer room ownership, synchronized clock, duplicate answers and expiry',async()=>{
 const {sqlite,db}=fixture();
 const { multiplayer,SLOT_MS }=await import('../src/multiplayer.mjs');
 let time=1000000000;
 const env={DB:db};
 const clients=['host','guest','outsider'].map(()=>({cookie:null}));
 const call=async(client,action,data)=>{
  const url=new URL('https://example.vercel.app/api/multiplayer/'+action+(data===undefined?'?code='+room.code:''));
  const req=new Request(url,{...(data===undefined?{}:{method:'POST',body:JSON.stringify(data),headers:{Origin:url.origin}})});
  const res=await multiplayer(req,env,url,client.cookie,{puzzleFor:async()=>DEMO,limit:async()=>true,now:()=>time});
  const cookie=res.headers.get('Set-Cookie');if(cookie)client.cookie=cookie.match(/ok_player=([^;]+)/)[1];
  return {status:res.status,body:await res.json()};
 };
 let room;
 try{
  const [host,guest,outsider]=clients;
  room=(await call(host,'create',{name:'Host'})).body;
  assert.equal(room.phase,'lobby');assert.equal(room.players.length,1);assert.equal(room.prompt,null);
  assert.equal((await call(host,'start',{code:room.code})).status,409);
  const joined=await call(guest,'join',{code:room.code,name:'Guest'});
  assert.equal(joined.body.players.length,2);
  assert.equal((await call(guest,'start',{code:room.code})).status,403);
  assert.equal((await call(host,'start',{code:room.code})).body.phase,'countdown');
  assert.equal((await call(outsider,'join',{code:room.code,name:'Late'})).status,409);
  assert.equal((await call(outsider,'status')).status,404);
  time+=5001;
  assert.equal((await call(host,'status')).body.phase,'preview');
  const answer=DEMO.prompts[0].answers.find(a=>a.tier==='krillion').answer;
  assert.equal((await call(host,'answer',{code:room.code,round:0,answer})).status,409);
  time+=3000;
  assert.equal((await call(host,'answer',{code:room.code,round:0,answer,confirm:true})).body.accepted,true);
  assert.equal((await call(host,'answer',{code:room.code,round:0,answer})).body.alreadySubmitted,true);
  const during=(await call(guest,'status')).body;
  assert.equal(during.players.find(p=>p.host).score,0);
  assert.equal(during.prompt,DEMO.prompts[0].text);assert.ok(!('answers' in during));assert.equal(during.roundResults,null);
  const guestAnswer=DEMO.prompts[0].answers.find(a=>a.tier==='plankton').answer;
  const last=await call(guest,'answer',{code:room.code,round:0,answer:guestAnswer,confirm:true});
  assert.equal(last.body.state.phase,'intermission');assert.equal(last.body.state.roundResults.find(p=>p.name==='Host').answer,answer);
  assert.equal(last.body.state.roundResults.find(p=>p.me).answer,guestAnswer);
  assert.equal((await call(host,'status')).body.roundResults.find(p=>p.name==='Guest').answer,guestAnswer);
  assert.equal((await call(host,'status')).body.phase,'intermission');
  assert.equal((await call(host,'status')).body.ownResult.score,100);
  assert.equal((await call(guest,'status')).body.players.find(p=>p.host).score,100);
  time+=7*SLOT_MS;
  assert.equal((await call(guest,'status')).body.phase,'finished');
  time+=7200000;
  assert.equal((await call(host,'status')).status,404);
 }finally{sqlite.close();}
});


test('Puffer Party rooms keep fuse private, enforce turn ownership and duplicate prevention across passes',async()=>{
 const {sqlite,db}=fixture();
 const {party}=await import('../src/party.mjs');
 let time=1000000000,room;
 const host={id:null},guest={id:null},outsider={id:null};
 const puzzle={prompts:[{text:'Countries',answers:[{answer:'Democratic Republic of the Congo',tier:'rare'},{answer:'China',tier:'schooler'},{answer:'Canada',tier:'plankton'}]}]};
 const call=async(client,action,data)=>{
  const url=new URL('https://example.vercel.app/api/party/'+action+(data===undefined?'?code='+room.code:''));
  const req=new Request(url,data===undefined?{}:{method:'POST',body:JSON.stringify(data),headers:{Origin:url.origin}});
  const res=await party(req,{DB:db},url,client.id,{puzzleFor:async()=>puzzle,limit:async()=>true,now:()=>time,fuse:()=>20000});
  const cookie=res.headers.get('Set-Cookie');if(cookie)client.id=cookie.match(/ok_player=([^;]+)/)[1];
  return {status:res.status,body:await res.json()};
 };
 try{
  room=(await call(host,'create',{name:'Host'})).body;
  assert.equal(room.phase,'lobby');
  assert.equal((await call(host,'start',{code:room.code})).status,409);
  assert.equal((await call(guest,'join',{code:room.code,name:'Guest'})).body.players.length,2);
  assert.equal((await call(guest,'start',{code:room.code})).status,403);
  room=(await call(host,'start',{code:room.code})).body;
  assert.equal(room.phase,'playing');assert.equal(room.turn,0);
  assert.equal((await call(outsider,'status')).status,403);
  assert.equal((await call(guest,'answer',{code:room.code,turnId:room.turnId,answer:'China'})).status,409);
  assert.ok(!('deadline' in room));assert.ok(!JSON.stringify(room).includes(host.id));
  const request={code:room.code,turnId:room.turnId,answer:'DRC',confirm:true};
  const results=await Promise.all([call(host,'answer',request),call(host,'answer',request)]);
  assert.equal(results.filter(r=>r.body.accepted).length,1);
  room=(await call(guest,'status')).body;
  assert.equal(room.used.length,1);assert.equal(room.turn,1);
  assert.equal((await call(guest,'answer',{code:room.code,turnId:room.turnId,answer:'Democratic Republic of the Congo'})).body.rejected,true);
  time+=19000;
  room=(await call(guest,'answer',{code:room.code,turnId:room.turnId,answer:'China'})).body.state;
  assert.equal(room.turn,0);
  time+=1000;assert.equal((await call(host,'status')).body.phase,'playing');
  time+=7000;room=(await call(host,'status')).body;assert.equal(room.phase,'pop');assert.equal(room.players[0].hearts,1);
  time+=2400;room=(await call(guest,'status')).body;assert.equal(room.phase,'playing');assert.equal(room.category,1);assert.equal(room.used.length,0);
 }finally{sqlite.close()}
});


test('Puffer public directory excludes private rooms; quick play fills and starts a shared table',async()=>{
 const {sqlite,db}=fixture(),{party}=await import('../src/party.mjs');
 const host={},guest={},privateHost={},other={};let time=1000000000;
 const puzzle={prompts:[{text:'Countries',answers:[{answer:'China',tier:'schooler'}]}]};
 async function call(c,action,data){
  const url=new URL('https://example.vercel.app/api/party/'+action+(data===undefined&&c.code?'?code='+c.code:''));
  const req=new Request(url,data===undefined?{}:{method:'POST',body:JSON.stringify(data),headers:{Origin:url.origin}});
  const res=await party(req,{DB:db},url,c.id,{puzzleFor:async()=>puzzle,limit:async()=>true,now:()=>time,fuse:()=>20000});
  const cookie=res.headers.get('Set-Cookie');if(cookie)c.id=cookie.match(/ok_player=([^;]+)/)[1];
  const body=await res.json();if(body.code)c.code=body.code;return {status:res.status,body};
 }
 try{
  const priv=await call(privateHost,'create',{name:'Private'});
  const pub=await call(other,'create',{name:'Public',visibility:'public',capacity:4});
  const listed=await call({},'rooms');assert.deepEqual(listed.body.rooms.map(r=>r.code),[pub.body.code]);
  assert.notEqual(priv.body.code,pub.body.code);
  const first=await call(host,'quick',{name:'First',capacity:2});
  assert.equal(first.body.phase,'lobby');assert.equal(first.body.quick,true);
  const second=await call(guest,'quick',{name:'Second',capacity:2});
  assert.equal(second.body.code,first.body.code);assert.equal(second.body.phase,'playing');assert.equal(second.body.players.length,2);
  assert.equal((await call(host,'status')).body.phase,'playing');
  assert.ok(!(await call({},'rooms')).body.rooms.some(r=>r.code===first.body.code));
  assert.equal((await call(other,'leave',{code:pub.body.code})).body.left,true);
  assert.deepEqual((await call({},'rooms')).body.rooms,[]);
 }finally{sqlite.close()}
});


test('rated room matchmaking and rating ledger settle exactly once',async()=>{
 const {sqlite,db}=fixture(),{party}=await import('../src/party.mjs');
 const a={},b={},outsider={};let time=1000000000;
 const puzzle={prompts:[{text:'Countries',answers:[{answer:'China',tier:'schooler'}]}]};
 async function call(c,action,data){
  const url=new URL('https://example.vercel.app/api/party/'+action+(data===undefined&&c.code?'?code='+c.code:''));
  const req=new Request(url,data===undefined?{}:{method:'POST',body:JSON.stringify(data),headers:{Origin:url.origin}});
  const res=await party(req,{DB:db},url,c.id,{puzzleFor:async()=>puzzle,limit:async()=>true,now:()=>time,fuse:()=>10000});
  const cookie=res.headers.get('Set-Cookie');if(cookie)c.id=cookie.match(/ok_player=([^;]+)/)[1];
  const body=await res.json();if(body.code)c.code=body.code;return {status:res.status,body};
 }
 try{
  const first=await call(a,'rated',{name:'A',capacity:2});assert.equal(first.body.rated,true);
  assert.equal((await call(outsider,'join',{name:'Outsider',code:a.code})).status,403);
  assert.deepEqual((await call({},'rooms')).body.rooms,[]);
  const second=await call(b,'rated',{name:'B',capacity:2});assert.equal(second.body.code,a.code);assert.equal(second.body.phase,'playing');
  assert.equal((await call(a,'rated',{name:'A',capacity:3})).body.code,a.code);
  time+=10000;assert.equal((await call(a,'status')).body.phase,'pop');
  time+=2400;let current=(await call(b,'status')).body;assert.equal(current.turn,1);
  current=(await call(b,'answer',{code:b.code,turnId:current.turnId,answer:'China'})).body.state;assert.equal(current.turn,0);
  time+=10000;assert.equal((await call(b,'status')).body.phase,'finished');
  await call(a,'status');await call(b,'status');
  assert.deepEqual((await call(a,'rating')).body,{rating:984,games:1,wins:0});
  assert.deepEqual((await call(b,'rating')).body,{rating:1016,games:1,wins:1});
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM party_rating_results').get().n,2);
 }finally{sqlite.close()}
});


test('host rules are server controlled; exhausted decks rotate across archive editions',async()=>{
 const {sqlite,db}=fixture(),{party}=await import('../src/party.mjs');let time=1000000000,loads=0;
 const a={},b={};
 const puzzleFor=async(e,excluded=[])=>{loads++;if(loads>1)assert.ok(excluded.includes('2026-07-16'));return {originalDate:loads===1?'2026-07-16':'2026-07-17',prompts:[{text:loads===1?'First category':'New category',answers:[{answer:'China',tier:'schooler'}]}]}};
 async function call(c,action,data){
  const url=new URL('https://example.vercel.app/api/party/'+action+(data===undefined?'?code='+c.code:''));
  const req=new Request(url,data===undefined?{}:{method:'POST',body:JSON.stringify(data),headers:{Origin:url.origin}});
  const res=await party(req,{DB:db},url,c.id,{puzzleFor,limit:async()=>true,now:()=>time,fuse:()=>10000});
  const cookie=res.headers.get('Set-Cookie');if(cookie)c.id=cookie.match(/ok_player=([^;]+)/)[1];const body=await res.json();if(body.code)c.code=body.code;return body;
 }
 try{
  let r=await call(a,'create',{name:'A',capacity:16,rules:{startHearts:3,maxHearts:8,heartPoints:500}});
  assert.equal(r.capacity,16);assert.equal(r.rules.startHearts,3);assert.equal(r.maxHearts,8);
  await call(b,'join',{name:'B',code:a.code});
  r=await call(a,'start',{code:a.code});assert.equal(r.players[0].hearts,3);assert.equal(r.prompt,'First category');
  time+=10000;await call(a,'status');time+=2400;r=await call(a,'status');
  assert.equal(r.category,1);assert.equal(r.prompt,'New category');assert.equal(loads,2);
 }finally{sqlite.close()}
});


test('daily historical puzzle is pinned; completion redirects stale starts to random and midnight unlocks new daily',async t=>{
 const {sqlite,db}=fixture(),{ARCHIVE_INDEX}=await import('../src/historical-index.mjs');
 const realFetch=globalThis.fetch;let archiveRequests=0;
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-09T18:00:00Z')});
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const m=String(url).match(/\/daily\/(\d{4}-\d{2}-\d{2})\/meta\.json$/);
  if(!m)return realFetch(url,options);archiveRequests++;
  const date=m[1],entry=ARCHIVE_INDEX[date];
  return Response.json({game_id:date,mode:'daily',prompts:entry.files.map((f,i)=>({round:i+1,folder:f.folder,prompt:'Archived '+date+' prompt '+i,answers:i===6?entry.count-6:1}))});
 });
 const env={DB:db,PLATFORM:'vercel',HISTORICAL_ARCHIVE:'true',LOCAL_DEVELOPMENT:'true',REFERENCE_SYNC:'false'};
 let cookie='';
 const call=async(path,data)=>{const req=new Request('https://example.vercel.app'+path,{headers:{Cookie:cookie},...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})});const res=await worker.fetch(req,env,{});if(res.headers.has('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0];assert.equal(res.status,200);return res.json()};
 try{
  let info=await call('/api/today');assert.equal(info.originalDate,'2026-07-16');assert.equal(info.dailyCompleted,false);
  assert.ok(sqlite.prepare('SELECT content FROM puzzles WHERE date=?').get(info.date));
  const daily=await call('/api/start',{});assert.equal(daily.mode,'daily');assert.equal((await call('/api/start',{})).runId,daily.runId);
  for(let round=0;round<7;round++){await call('/api/answer',{runId:daily.runId,round,answer:'',timeout:true});if(round<6)await call('/api/next',{runId:daily.runId});}
  info=await call('/api/today');assert.equal(info.dailyCompleted,true);assert.equal(info.dailyRunId,daily.runId);
  const practice=await call('/api/start',{});assert.equal(practice.mode,'practice');assert.notEqual(practice.originalDate,info.originalDate);assert.notEqual(practice.runId,daily.runId);
  assert.equal((await call('/api/state?run='+daily.runId)).completed,true);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM runs WHERE mode='daily'").get().n,1);
  t.mock.timers.setTime(new Date('2026-12-10T05:00:01Z').getTime());
  info=await call('/api/today');assert.equal(info.date,'2026-12-10');assert.equal(info.originalDate,'2026-07-17');assert.equal(info.dailyCompleted,false);
  const next=await call('/api/start',{});assert.equal(next.mode,'daily');assert.notEqual(next.runId,daily.runId);assert.equal(next.originalDate,'2026-07-17');
  assert.ok(archiveRequests>=1);
 }finally{sqlite.close();t.mock.timers.reset();}
});


test('host can edit room rules before the match; guests and active rooms cannot',async()=>{
 const {sqlite,db}=fixture(),{party}=await import('../src/party.mjs');let time=1000000000;const a={},b={};const puzzle={prompts:[{text:'Countries',answers:[]}]};
 async function call(c,action,data){const url=new URL('https://example.vercel.app/api/party/'+action);const res=await party(new Request(url,{method:'POST',body:JSON.stringify(data)}),{DB:db},url,c.id,{puzzleFor:async()=>puzzle,limit:async()=>true,now:()=>time,fuse:()=>20000});const cookie=res.headers.get('Set-Cookie');if(cookie)c.id=cookie.match(/ok_player=([^;]+)/)[1];return {status:res.status,body:await res.json()}}
 try{const r=await call(a,'create',{name:'A'}),code=r.body.code;assert.equal(r.body.capacity,6);await call(b,'join',{name:'B',code});assert.equal((await call(b,'settings',{code,capacity:4})).status,403);const updated=await call(a,'settings',{code,capacity:4,visibility:'public',rules:{startHearts:3}});assert.equal(updated.body.capacity,4);assert.equal(updated.body.visibility,'public');assert.equal(updated.body.rules.startHearts,3);assert.equal((await call(a,'settings',{code,capacity:1})).status,409);assert.equal((await call(a,'start',{code})).body.players[0].hearts,3);assert.equal((await call(a,'settings',{code,capacity:4})).status,403)}finally{sqlite.close()}
});


test('room chat is member-only, bounded, and rate limited; casual ready votes start one new game',async()=>{
 const {sqlite,db}=fixture(),{party}=await import('../src/party.mjs');let time=1000000000;const a={},b={},outsider={};const puzzle={prompts:[{text:'Countries',answers:[]}]};
 async function call(c,action,data){const url=new URL('https://example.vercel.app/api/party/'+action);const res=await party(new Request(url,{method:'POST',body:JSON.stringify(data)}),{DB:db},url,c.id,{puzzleFor:async()=>puzzle,limit:async()=>true,now:()=>time,fuse:()=>10000});const cookie=res.headers.get('Set-Cookie');if(cookie)c.id=cookie.match(/ok_player=([^;]+)/)[1];return {status:res.status,body:await res.json()}}
 try{
 const r=await call(a,'create',{name:'A',rules:{startHearts:1,maxHearts:1}}),code=r.body.code;await call(b,'join',{name:'B',code});
 assert.equal((await call(outsider,'chat',{code,message:'hello'})).status,403);
 assert.equal((await call(a,'chat',{code,message:'x'.repeat(161)})).status,400);
 const message=await call(a,'chat',{code,message:'<b>hello</b>'});assert.equal(message.body.chat[0].message,'<b>hello</b>');assert.equal(message.body.chat[0].name,'A');assert.ok(!JSON.stringify(message.body.chat).includes(a.id));
 assert.equal((await call(a,'chat',{code,message:'spam'})).status,429);
 assert.equal((await call(b,'status',{code})).body.chat.length,1);
 for(let i=0;i<42;i++){time+=1800;await call(a,'chat',{code,message:'hello '+i})}
 assert.equal((await call(b,'status',{code})).body.chat.length,40);
 const playing=(await call(a,'start',{code})).body;time+=10000;
 const finished=(await call(b,'status',{code})).body;assert.equal(finished.phase,'finished');
 const ready=(await call(a,'ready',{code,matchId:playing.matchId,ready:true})).body;assert.equal(ready.phase,'finished');assert.equal(ready.players[0].nextReady,true);
 const next=(await call(b,'ready',{code,matchId:playing.matchId,ready:true})).body;assert.equal(next.phase,'playing');assert.notEqual(next.matchId,playing.matchId);assert.ok(next.players.every(p=>!p.nextReady));assert.equal((await call(b,'ready',{code,matchId:playing.matchId,ready:true})).status,409);
 }finally{sqlite.close()}
});

import {authenticate,sync} from '../api/daily-sync.mjs';
import {generateKeyPair,SignJWT} from 'jose';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {etDate,resetAt} from '../public/rules.mjs';
import {verifySource} from '../scripts/verify-source.mjs';

test('signed publisher requires the deployed main workflow, owner, audience and repository',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const repo='Aspen325/openkrillion.com-service',ref='refs/heads/main';
 const claims={sha:'release',ref,repository:repo,repository_id:'1487312687',repository_owner_id:'199966068',
  event_name:'schedule',runner_environment:'github-hosted',workflow_ref:repo+'/.github/workflows/daily-sync.yml@'+ref,
  aud:'https://openkrillion-brown.vercel.app/api/daily-sync',iss:'https://token.actions.githubusercontent.com'};
 const token=extra=>new SignJWT({...claims,...extra}).setProtectedHeader({alg:'RS256'}).setIssuedAt().setNotBefore('0s').setExpirationTime('5m').sign(privateKey);
 await authenticate(await token({}),'release',publicKey);
 for(const change of [{sha:'other'},{ref:'refs/heads/dev'},{repository_id:'2'},{workflow_ref:'other'},{event_name:'pull_request'},{aud:'other'},{iss:'other'}])
  await assert.rejects(authenticate(await token(change),'release',publicKey));
});

test('compressed review through Turso adapter checks source and resumes without another collection',async()=>{
 const {sqlite,db}=fixture();
 try{
  const date=etDate(),dive=148+(Date.parse(date)-Date.parse('2026-12-10'))/86400000;
  const rows=Array.from({length:700},(_,i)=>({mode:'daily',source:'official',game_id:date,round:1+Math.floor(i/100),prompt:'Test '+Math.floor(i/100),answer:'Item '+i,tier:'rare',score:60}));
  const bytes=items=>Buffer.from(items.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const raw=bytes([{...rows[0],tier:'deepcut',score:85},...rows]);
  const digest=b=>createHash('sha256').update(b).digest('hex');
  const meta={date,dive_number:dive,origin:'https://krillion.io',method:'visible completed-game review',rights_reference:'fixture',collected_at:new Date().toISOString(),round_counts:[101,...Array(6).fill(100)],total:701,sha256:digest(raw),
   prepared:{date,round_counts:Array(7).fill(100),total:700,raw_total:701,raw_sha256:digest(raw),sha256:digest(bytes(rows))}};
  const data=()=>gzipSync(Buffer.concat([Buffer.from(JSON.stringify(meta)+'\n'),raw]));
  const official={date,dayNumber:dive,resetsAt:new Date(resetAt(date)).toISOString(),prompts:Array.from({length:7},(_,i)=>({text:'Test '+i}))};
  const check=e=>verifySource(e,official);
  assert.equal((await sync(db,'begin',date)).status,'collect');
  meta.total=700;await assert.rejects(sync(db,'store',date,data()));meta.total=701;
  assert.equal((await sync(db,'store',date,data())).status,'cached');
  assert.equal((await sync(db,'begin',date)).status,'cached');
  for(const change of [{date:'1999-01-01'},{dayNumber:0},{resetsAt:'bad'},{prompts:[]},{prompts:Array(7).fill({text:'wrong'})}])
   await assert.rejects(sync(db,'publish',date,null,e=>verifySource(e,{...official,...change})));
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM puzzles').get().n,0);
  const first=await sync(db,'publish',date,null,check);
  assert.equal(first.normalized,700);assert.equal(first.displayed,701);
  assert.equal((await sync(db,'publish',date,null,check)).status,'already-published');
  assert.equal((await sync(db,'begin',date)).status,'published');
  assert.equal(sqlite.prepare('SELECT n FROM daily_sync_attempts').get().n,1);
 }finally{sqlite.close()}
});

test('verified daily suggests ski jumping and awards the stored tier in solo and multiplayer',async()=>{
 const {sqlite,db}=fixture();
 try{
  const date=etDate(),edition='live:'+date+':test',env={DB:db,DAILY_SYNC:'true',LOCAL_DEVELOPMENT:'true'};
  const puzzle={date,originalDate:date,verifiedDaily:true,archiveId:edition,dayNumber:1,source:'fixture',
    prompts:Array.from({length:7},(_,i)=>({id:'p'+i,text:'Sport '+i,answerCount:1}))};
  await db.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind('live:'+date,1,'fixture',JSON.stringify(puzzle)).run();
  await db.prepare('INSERT INTO archive_answers VALUES(?,?,?,?,?,?)').bind(edition,0,'skijumping','Ski Jumping','rare',60).run();
  const cookie='ok_player='+crypto.randomUUID();
  const post=async(path,data)=>{
   const r=await worker.fetch(new Request('https://example.test/api/'+path,{method:'POST',headers:{Cookie:cookie},body:JSON.stringify(data)}),env,{});
   assert(r.ok);return r.json();
  };
  const {runId}=await post('start',{});
  const guess={round:0,answer:'ski jump'};
  assert.equal((await post('answer',{runId,...guess})).correction,'Ski Jumping');
  const {result}=await post('answer',{runId,...guess,confirm:true});
  assert.equal(result.score,60);assert.equal(result.answer,'Ski Jumping');
  const {code}=await post('multiplayer/create',{edition:'daily',name:'Host'});
  sqlite.prepare('UPDATE mp_rooms SET starts_at=? WHERE code=?').run(Date.now()-5000,code);
  const retry=await post('multiplayer/answer',{code,round:0,answer:'ski jumpinx',confirm:true});
  assert.deepEqual(retry,{rejected:true,checkSpelling:true,message:'Check your spelling.'});
  assert.equal((await post('multiplayer/answer',{code,...guess})).correction,'Ski Jumping');
  assert.equal((await post('multiplayer/answer',{code,...guess,confirm:true})).accepted,true);
  assert.equal(sqlite.prepare('SELECT score FROM mp_answers WHERE code=?').get(code).score,60);
 }finally{sqlite.close()}
});
