import test from 'node:test';
import assert from 'node:assert/strict';
import {diveStartRequest,preferredEdition,defaultDailySelection} from '../public/dive-selection.mjs';

test('primary start respects historical selections and never sends them as daily runs',()=>{
 assert.deepEqual(diveStartRequest('2026-07-16'),{practice:true,edition:'2026-07-16'});
 assert.deepEqual(diveStartRequest('2026-07-17'),{practice:true,edition:'2026-07-17'});
 assert.deepEqual(diveStartRequest('random'),{practice:true,edition:'random'});
 assert.deepEqual(diveStartRequest('daily'),{practice:false});
 assert.deepEqual(diveStartRequest('daily',true),{practice:true,edition:'daily'});
});
test('menu selection is restored without changing the saved run',()=>{
 const editions=[{date:'2026-07-16'},{date:'2026-07-17'}];
 assert.equal(preferredEdition(editions,null,'2026-07-17'),'2026-07-17');
 assert.equal(preferredEdition(editions,'2026-07-16','2026-07-17'),'2026-07-16');
 assert.equal(preferredEdition(editions,null,'random'),'random');
 assert.equal(preferredEdition(editions,'unavailable','unavailable'),'daily');
});

test('daily completion selects random and next calendar day restores daily',()=>{
 assert.equal(defaultDailySelection({completed:true,previous:'daily'}),'random');assert.equal(defaultDailySelection({completed:true,previous:'2026-07-17'}),'2026-07-17');
 assert.equal(defaultDailySelection({completed:false,newDay:true,previous:'random'}),'daily');assert.equal(defaultDailySelection({completed:true,newDay:true,previous:'random'}),'random');
});
