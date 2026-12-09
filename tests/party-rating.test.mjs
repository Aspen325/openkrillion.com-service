import test from 'node:test';
import assert from 'node:assert/strict';
import {ratingResults,ratingBand} from '../src/party-rating.mjs';
test('equal-rating duel awards 16 points and debits 16; casual does not count',()=>{
 const s={rated:true,phase:'finished',players:[{id:'a',rating:1000,hearts:1},{id:'b',rating:1000,hearts:0}],eliminated:[1]};
 assert.deepEqual(ratingResults(s),[{player:'a',placement:1,delta:16},{player:'b',placement:2,delta:-16}]);
 assert.deepEqual(ratingResults({...s,rated:false}),[]);assert.equal(ratingBand(1000),5);
});
test('three-player placement uses elimination order and pairwise expectations',()=>{
 const s={rated:true,phase:'finished',players:[{id:'a',rating:1000,hearts:0},{id:'b',rating:1000,hearts:0},{id:'c',rating:1000,hearts:1}],eliminated:[1,0]};
 assert.deepEqual(ratingResults(s),[{player:'a',placement:2,delta:0},{player:'b',placement:3,delta:-16},{player:'c',placement:1,delta:16}]);
});
