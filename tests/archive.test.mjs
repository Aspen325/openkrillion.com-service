import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAnswer,reviewPage } from '../src/archive.mjs';
test('normal and indexed archive scoring use the same tiers',async()=>{
 const sample={prompts:[{answers:[{answer:'Example',tier:'rare'}]}]};
 assert.equal((await resolveAnswer(null,sample,0,'example')).tier,'rare');
 const rows=Array.from({length:101},(_,i)=>({answer:'Answer '+i,tier:'rare',score:60}));
 const db={prepare(sql){return {bind(...args){return {async first(){assert.equal(args[2],'example');return {answer:'Example',tier:'rare'};},async all(){assert.equal(args.at(-2),101);return {results:rows};}}}}}};
 const puzzle={archiveId:'test',prompts:[{id:'p1',text:'Test'}]};
 assert.deepEqual(await resolveAnswer(db,puzzle,0,'Ex-ample'),{answer:'Example',tier:'rare',correction:false});
 const page=await reviewPage(db,puzzle,0);assert.equal(page.answers.length,100);assert.equal(page.nextOffset,100);
});
