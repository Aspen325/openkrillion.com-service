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
