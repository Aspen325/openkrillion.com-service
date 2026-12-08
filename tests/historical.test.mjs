import test from 'node:test';
import assert from 'node:assert/strict';
import { dates, catalog, dailyEdition,historicalPuzzle,historicalMatch,historicalReview } from '../src/historical.mjs';
test('historical archive indexes complete original-score editions',()=>{
 assert.equal(dates.length,137);
 assert.equal(catalog().reduce((n,e)=>n+e.answers,0),2748723);
 assert.equal(dailyEdition('2026-12-08'),null);
 assert.equal(dailyEdition('2026-12-09'),'2026-07-16');
 assert.ok(!dates.includes('2026-07-30'));
});
test('bundled first edition matches official counts and scores',async()=>{
 const p=await historicalPuzzle('2026-07-16');assert.equal(p.prompts.reduce((n,x)=>n+x.answerCount,0),367);
 assert.equal((await historicalMatch(p,0,'Kouprey')).score,100);
 assert.equal((await historicalMatch(p,0,'kangaroo')).score,10);
 assert.equal(await historicalMatch(p,0,'not an answer'),null);
 const page=await historicalReview(p,0,0,'');assert.equal(page.answers.length,39);assert.equal(page.nextOffset,null);
});
