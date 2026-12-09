import test from 'node:test';
import assert from 'node:assert/strict';
import {nextTap,UNLOCK_TAPS,allBuddiesUnlocked,UNLOCK_KEY} from '../public/buddy-unlock.mjs';
test('secret requires twenty consecutive taps, with no unlock on tap nineteen',()=>{
 let state=null;
 for(let i=0;i<UNLOCK_TAPS;i++){state=nextTap(state,i*200);assert.equal(state.unlocked,i===UNLOCK_TAPS-1)}
 assert.equal(nextTap(state,state.at+5001).count,UNLOCK_TAPS+1);
});
test('cosmetic unlock storage flag is independent of history and settings',()=>{
 const data=new Map([['ok:history','{}']]),store={getItem:key=>data.get(key)};
 assert.equal(allBuddiesUnlocked(store),false);data.set(UNLOCK_KEY,'true');assert.equal(allBuddiesUnlocked(store),true);assert.equal(data.get('ok:history'),'{}');
 assert.equal(allBuddiesUnlocked({getItem(){throw Error('storage blocked')}}),false);
});
