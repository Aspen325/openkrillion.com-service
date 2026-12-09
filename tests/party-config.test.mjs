import test from 'node:test';
import assert from 'node:assert/strict';
import {roomRules,DEFAULT_RULES} from '../src/party-config.mjs';
import {currentRound,needsEdition} from '../src/party-rules.mjs';
test('host rules normalize malformed values and enforce caps',()=>{
 assert.deepEqual(roomRules(null),DEFAULT_RULES);
 assert.deepEqual(roomRules({startHearts:9,maxHearts:3,heartPoints:-1,minFuse:20000,maxFuse:5000,passFloor:30000}),{startHearts:3,maxHearts:3,heartPoints:600,minFuse:20000,maxFuse:20000,passFloor:20000});
});
test('edition rotation preserves global category numbering',()=>{
 const s={category:6,editionStart:0,phase:'pop',order:[4,2,0,1,3,5,6]};
 assert.equal(needsEdition(s),true);
 s.editionStart=7;s.category=7;s.order=[3,1,2,0];assert.equal(currentRound(s),3);assert.equal(needsEdition(s),false);
});
