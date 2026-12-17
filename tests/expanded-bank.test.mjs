import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO, expandSample } from '../src/demo.mjs';
import { normalize, matchAnswer, TIERS } from '../public/rules.mjs';
test('expanded bank has unique canonical answers and non-conflicting aliases',()=>{
 for(const p of DEMO.prompts){
  const seen=new Map();
  for(const a of p.answers){
   assert.ok(TIERS[a.tier]);
   for(const word of [a.answer,...a.aliases]){
    const key=normalize(word);
    assert.ok(!seen.has(key)||seen.get(key)===a.answer, p.id+': '+word);
    seen.set(key,a.answer);
    assert.equal(matchAnswer(word,p.answers).answer,a.answer);
   }
  }
 }
 assert.ok(DEMO.prompts.reduce((n,p)=>n+p.answers.length,0)>400);
 assert.equal(DEMO.prompts[2].answers.length,37);
 assert.equal(DEMO.prompts[3].answers.length,14);
 assert.equal(DEMO.prompts[5].answers.length,15);
 assert.ok(DEMO.prompts[1].answers.every(a=>normalize(a.answer).length===4));
 assert.ok(DEMO.prompts[5].answers.every(a=>normalize(a.answer).endsWith('e')));
});
test('old saved sample upgrades, reference and new snapshots remain unchanged',()=>{
 const old={...DEMO,sample:true,bankVersion:1,date:'2026-12-08',prompts:DEMO.prompts.map(p=>({...p,answers:p.answers.slice(0,5)}))};
 assert.equal(expandSample(old).bankVersion,2);
 assert.equal(expandSample(old).date,old.date);
 assert.equal(expandSample(old).prompts[0].answers.length,DEMO.prompts[0].answers.length);
 const ref={...old,sample:false};
 assert.equal(expandSample(ref),ref);
 const current={...DEMO,sample:true};assert.equal(expandSample(current),current);
});

test('withholding a sample answer never turns it into a different answer', () => {
  for (const {answers} of DEMO.prompts) {
    for (const omitted of answers) {
      const remaining = answers.filter(answer => answer !== omitted);
      assert.equal(matchAnswer(omitted.answer, remaining), null, omitted.answer);
    }
  }
});

test('swapping the first distinct pair in a long enough sample word recovers the answer', () => {
  for (const {answers} of DEMO.prompts) {
    for (const {answer} of answers) {
      const typo = answer.replace(/([a-z])(?!\1)([a-z])(?=[a-z]{2})/i, '$2$1');
      if (typo === answer) continue;
      assert.equal(matchAnswer(typo, answers)?.answer, answer, typo);
    }
  }
});
