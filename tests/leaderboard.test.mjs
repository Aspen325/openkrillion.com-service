import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/vercel-schema.mjs';
import { addScore, listScores } from '../src/leaderboard.mjs';

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(SCHEMA.join(';')+';');
  const db = {prepare:query=>({bind:(...args)=>({
    first:async()=>sql.prepare(query).get(...args) || null,
    all:async()=>({results:sql.prepare(query).all(...args)})
  })})};
  const player = crypto.randomUUID();
  function dive({mode='practice',date='archive:2026-07-16',completed=1,rounds=7,points=60}={}) {
    const id=crypto.randomUUID();
    sql.prepare('INSERT INTO runs(id,player,date,mode,next_round,completed,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(id,player,date,mode,rounds,completed,Date.now());
    for(let i=0;i<rounds;i++) sql.prepare('INSERT INTO answers(run_id,round,score,created_at) VALUES(?,?,?,?)')
      .run(id,i,points,Date.now());
    return {name:'  Test  Diver  ',runId:id};
  }
  return {db,sql,player,dive};
}

test('only the player with a completed seven-round dive can publish',async t=>{
  const {db,player,dive,sql}=fixture(t);
  const entry=dive();
  for (const data of [{...entry,score:700},{...entry,mode:'daily'},{...entry,edition:'2026-12-15'},
    {name:'Diver',score:700,mode:'daily',edition:'2026-12-15'},{...entry,runId:null},
    ...['  ',null,'a'.repeat(21),'\u200b'].map(name=>({...entry,name}))]) {
    assert.equal((await addScore(db,data,player)).status,400);
  }
  for(const other of [undefined,crypto.randomUUID()]) assert.equal((await addScore(db,entry,other)).status,403);
  assert.equal((await addScore(db,dive({completed:0,rounds:6}),player)).status,403);
  const broken=dive();
  sql.prepare('DELETE FROM answers WHERE run_id=? AND round=6').run(broken.runId);
  assert.equal((await addScore(db,broken,player)).status,403);
  sql.exec("INSERT INTO leaderboard(name,mode,score,edition) VALUES('Old','daily',700,'2026-12-15')");
  assert.equal((await listScores(db,0)).entries.length,0);
});

test('only first-attempt daily scores come from saved answers, with one public entry per run',async t=>{
  const {db,player,dive,sql}=fixture(t);
  const daily=dive({mode:'daily',date:'live:2026-12-15'});
  sql.prepare('UPDATE answers SET score=100 WHERE run_id=? AND round=4').run(daily.runId);
  const submissions=await Promise.all([addScore(db,daily,player),addScore(db,{...daily,name:'Another'},player)]);
  assert.equal(submissions[0].rank,1);
  assert.equal(submissions[1].status,409);
  const archived=await addScore(db,dive(),player);
  assert.equal(archived.status,403);
  assert.deepEqual((await listScores(db,0)).entries,[
    {id:submissions[0].id,name:'Test Diver',mode:'daily',edition:'2026-12-15',score:460}
  ]);
});

test('completed dives paginate in score order and keep practice separate',async t=>{
  const {db,player,dive}=fixture(t);
  for(let i=0;i<10;i++) await addScore(db,dive({points:85,mode:'daily',date:'live:2026-11-'+(10+i)}),player);
  const low=await addScore(db,dive({mode:'daily',date:'live:2026-12-15',points:0}),player);
  assert.equal(low.rank,11);
  assert.equal(low.page,1);
  assert.equal((await listScores(db,0)).more,true);
  const last=await listScores(db,low.page);
  assert.equal(last.entries[0].mode,'daily');
  assert.equal(last.entries[0].score,0);
  assert.equal(last.more,false);
  assert.ok((await listScores(db,-1)).error);
});

test('prior practice disqualifies the same edition and old practice scores stay off the board',async t=>{
 const {sql,db,player,dive}=fixture(t);
 const old=dive({points:100});
 sql.prepare("INSERT INTO verified_scores(run_id,name,score) VALUES(?,'Old',700)").run(old.runId);
 const retry=dive({mode:'daily',date:'live:2026-07-16'});
 assert.equal((await addScore(db,retry,player)).status,403);
 const fresh=dive({mode:'daily',date:'live:2026-07-17'});
 assert.equal((await addScore(db,fresh,player)).rank,1);
 assert.equal((await listScores(db,0)).entries.length,1);
 assert.equal(sql.prepare('SELECT count(*) n FROM verified_scores').get().n,2);
});

test('600 and above go to the Hall of Shame without affecting ranks',async t=>{
  const {sql,db,player,dive}=fixture(t);
  for (const score of [700,600,595]) {
    const entry=dive({mode:'daily',date:'live:2026-12-'+(score===700 ? 10 : score===600 ? 11 : 12),points:score===595 ? 85 : 100});
    if (score===600) sql.prepare('UPDATE answers SET score=0 WHERE run_id=? AND round=6').run(entry.runId);
    const posted=await addScore(db,entry,player);
    assert.equal(posted.shame,score>=600);
    assert.equal(posted.rank,score>=600 ? null : 1);
  }
  assert.deepEqual((await listScores(db,0)).entries.map(e=>e.score),[595]);
  assert.deepEqual((await listScores(db,0,true)).entries.map(e=>e.score),[700,600]);
});
