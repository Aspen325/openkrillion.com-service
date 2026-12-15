import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../src/vercel-schema.mjs';
import { addScore, listScores } from '../src/leaderboard.mjs';

function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(SCHEMA.join(';')+';');
  return {prepare:sql=>({bind:(...args)=>({
    first:async()=>db.prepare(sql).get(...args),
    all:async()=>({results:db.prepare(sql).all(...args)})
  })})};
}
const day = '2026-12-15';
const entry = {name:'  Test   Diver ',mode:'daily',edition:day,score:480};

test('leaderboard requires a name, a whole score, and a valid edition', async t=>{
  const db = database(t);
  for (const diff of [{name:'  '},{name:null},{name:'a'.repeat(21)},{name:'\u200b'},{score:null},
    {score:701},{score:450.5},{score:-1},{score:'480'},{mode:'test'},{edition:'2026-11-31'},
    {edition:'2026-12-16'},{edition:'2026-01-01'},{mode:'historical',edition:'2026-07-30'}]) {
    assert.ok((await addScore(db,{...entry,...diff},day)).error,JSON.stringify(diff));
  }
  assert.equal((await listScores(db,0,day)).entries.length,0);
  assert.ok((await listScores(db,-1,day)).error);
});

test('shared leaderboard orders scores, ignores duplicates and retains lower scores on later pages', async t=>{
  const db = database(t);
  assert.equal((await addScore(db,entry,day)).rank,1);
  assert.ok((await addScore(db,{...entry,name:'test diver'},day)).duplicate);
  await addScore(db,{...entry,mode:'historical',edition:'2026-07-16'},day);
  for(let i=0;i<9;i++) await addScore(db,{...entry,name:'Diver '+i,score:700-i*10},day);
  const low=await addScore(db,{...entry,score:0,name:'海星'},day);
  const first=await listScores(db,0,day);
  assert.equal(first.entries.length,10);
  assert.equal(first.entries[0].score,700);
  assert.equal(first.entries[9].name,'Test Diver');
  assert.equal(first.entries[9].mode,'daily');
  assert.equal(first.more,true);
  assert.equal(low.rank,12);
  const last=await listScores(db,low.page,day);
  assert.equal(last.entries[0].mode,'historical');
  assert.equal(last.entries[0].edition,'2026-07-16');
  assert.equal(last.entries[1].name,'海星');
  assert.equal(last.more,false);
});
