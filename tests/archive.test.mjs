import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer,resolveAnswer,reviewPage } from '../src/archive.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { normalize } from '../public/rules.mjs';
test('normal and indexed archive scoring use the same tiers',async()=>{
 const sample={prompts:[{answers:[{answer:'Example',tier:'rare'}]}]};
 assert.equal((await resolveAnswer(null,sample,0,'example')).tier,'rare');
 const rows=Array.from({length:101},(_,i)=>({answer:'Answer '+i,tier:'rare',score:60}));
 const db={prepare(sql){return {bind(...args){return {async first(){assert.equal(args[2],'example');return {answer:'Example',tier:'rare'};},async all(){assert.equal(args.at(-2),101);return {results:rows};}}}}}};
 const puzzle={archiveId:'test',prompts:[{id:'p1',text:'Test'}]};
 assert.deepEqual(await resolveAnswer(db,puzzle,0,'Ex-ample'),{answer:'Example',tier:'rare',correction:false});
 const page=await reviewPage(db,puzzle,0);assert.equal(page.answers.length,100);assert.equal(page.nextOffset,100);
});

test('SQL archives accept common aliases and typo corrections without changing scores',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('../migrations/0004_archive.sql',import.meta.url),'utf8'));
 const insert=sql.prepare('INSERT INTO archive_answers VALUES(?,?,?,?,?,?)');
 for(const [answer,tier,score] of [['Democratic Republic of the Congo','rare',60],['Brazil','plankton',10]])insert.run('test',0,normalize(answer),answer,tier,score);
 const db={prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};}};}};}};
 try{
  const puzzle={archiveId:'test',prompts:[{id:'p1',text:'Name a country'}]};
  insert.run('test',0,'unitedkingdom','United Kingdom','rare',60);
  insert.run('test',0,'apollo11','Apollo 11','rare',60);
  assert.equal((await resolveAnswer(db,puzzle,0,'great britian')).answer,'United Kingdom');
  assert.equal((await resolveAnswer(db,puzzle,0,'the braizl')).correction,true);
  assert.equal(await resolveAnswer(db,puzzle,0,'Apollo 12'),null);
  insert.run('test',1,'timpani','Timpani','rare',60);
  insert.run('test',2,'sodium','Sodium','rare',60);
  puzzle.prompts.push({text:'Name a musical instrument'},{text:'Name a chemical element'});
  assert.equal((await resolveAnswer(db,puzzle,1,'kettledrms')).answer,'Timpani');
  assert.equal((await resolveAnswer(db,puzzle,2,'Na')).answer,'Sodium');
  assert.equal((await checkAnswer(db,puzzle,1,'kettledrumq')).hint.checkSpelling,true);
  assert.equal(await resolveAnswer(db,puzzle,2,'Au'),null);
  const alias=await resolveAnswer(db,puzzle,0,'drc');
  assert.equal(alias.answer,'Democratic Republic of the Congo');assert.equal(alias.correction,false);assert.equal(alias.tier,'rare');
  const typo=await resolveAnswer(db,puzzle,0,'braizl');
  assert.equal(typo.answer,'Brazil');assert.equal(typo.correction,true);
  assert.equal(await resolveAnswer(db,puzzle,0,'congo'),null);
 }finally{sql.close();}
});

test('ambiguous and risky alias guesses only prompt a retry', async () => {
  const sample = {prompts:[{text:'Name a fish', answers:[
    {answer:'Threebanded Sheephead', tier:'rare', aliases:['Sea donkey']},
    {answer:'Baker',tier:'rare'}, {answer:'Baher',tier:'rare'},
  ]}]};
  for (const input of ['sea monkey','zzzzzz','sea sonkey','bajer']) {
    const {match,hint} = await checkAnswer(null,sample,0,input);
    assert.equal(match,null,input);
    assert.equal(Boolean(hint),['sea sonkey','bajer'].includes(input),input);
  }
  assert.equal((await checkAnswer(null,sample,0,'sea donkye')).match.correction,true);
});
