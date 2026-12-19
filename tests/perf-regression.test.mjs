import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize, matchAnswer} from '../public/rules.mjs';
import {historicalPuzzle,historicalMatch,historicalReview,dates,parseArchive} from '../src/historical.mjs';
import {FIRST_ANSWERS} from '../src/historical-first.mjs';
import {promptAliases,promptCategorySuffixes} from '../src/answer-aliases.mjs';
import {createTursoDatabase} from '../src/vercel-db.mjs';
import {resolveAnswer} from '../src/archive.mjs';

test('normalization keeps Unicode, punctuation and whitespace semantics',()=>{
 const original=v=>String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]/g,'');
 for(const v of [null,123,'A&B','\n','ski jump','Æ Ø','Straße','İ','ⓑ','ＦＵＬＬ','é','e\u0301','😊',...Array.from({length:128},(_,i)=>'A'+String.fromCharCode(i)+'B')]){
  assert.equal(normalize(v),original(v));
 }
});

test('indexed answers preserve tiers, spelling and review order on all bundled rounds',async()=>{
 const p=await historicalPuzzle(dates[0]);
 for(const [i,text] of FIRST_ANSWERS.entries()){
  const rows=[...parseArchive(text)],question=p.prompts[i].text;
  for(const {answer} of rows){
   for(const guess of [answer,answer.slice(1),answer+'s']){
    const options={scoped:promptAliases(question,guess),categorySuffixes:promptCategorySuffixes(question)};
    assert.deepEqual(await historicalMatch(p,i,guess),matchAnswer(guess,rows,undefined,options));
   }
  }
  const page=await historicalReview(p,i,0,'');
  assert.deepEqual(page.answers,rows.slice(0,100));
  page.answers[0].answer='mutated';
  assert.deepEqual((await historicalReview(p,i,0,'')).answers,rows.slice(0,100));
  const bad=structuredClone(p);
  bad.prompts[i].answerCount++;
  await assert.rejects(historicalMatch(bad,i,'test'),/Incomplete/);
  bad.prompts[i].folder='invalid';
  await assert.rejects(historicalReview(bad,i,0,''),/Unrecognized/);
 }
});

test('a primary-key miss skips only redundant lookups',async()=>{
 const calls=[];
 const db={prepare(sql){return {bind(...args){calls.push({sql,args});return {first:()=>null,all:()=>({results:[]})}}}}};
 const p={archiveId:'test',prompts:[{text:'Test'}]};
 await resolveAnswer(db,p,0,'zz');
 assert.equal(calls.length,1);
 await resolveAnswer(db,p,0,'ski jump');
 assert.ok(calls.some(({args})=>args.includes('skijumping')));
});

test('Turso rows preserve column labels and reject out-of-range integers',async()=>{
 const data=(name,value)=>({cols:[{name}],rows:[[value]]});
 const results=[data('name',{type:'text',value:'admin_watch'}),data('__proto__',{type:'text',value:'safe'}),data('n',{type:'integer',value:'9007199254740992'})];
 const db=createTursoDatabase({url:'libsql://test.invalid',token:'fixture',fetcher:async()=>Response.json({
  results:[{type:'ok',response:{result:results.shift()}},{type:'ok'}]
 })});
 const row=await db.prepare('SELECT 1').first();
 assert.equal(row.__proto__,'safe');
 assert.equal(Object.getPrototypeOf(row),Object.prototype);
 await assert.rejects(db.prepare('SELECT 2').all(),/safe range/);
});
