import test from 'node:test';
import assert from 'node:assert/strict';
import {advance,alreadyUsed,pass,partyView,startMatch,randomFuse,HEART_POINTS} from '../src/party-rules.mjs';
const newGame=()=>({code:'ABCDEFGH',host:'secret-a',players:[{id:'secret-a',name:'A'},{id:'secret-b',name:'B'}],puzzle:{prompts:[{text:'Countries'},{text:'Animals'}]},order:[0,1],turnId:0});
test('random fuse range, pass preserves time except eight-second floor',()=>{
 for(let i=0;i<100;i++){const ms=randomFuse();assert.ok(ms>=10000&&ms<=30000)}
 const s=startMatch(newGame(),0,()=>20000);pass(s,{answer:'DR Congo',tier:'rare'},5000);assert.equal(s.turn,1);assert.equal(s.deadline,20000);
 assert.equal(alreadyUsed(s,'DRC'),true);pass(s,{answer:'China',tier:'rare'},18000);assert.equal(s.deadline,26000);
});
test('pop removes a heart, clears category on next fuse, and last survivor wins',()=>{
 const s=startMatch(newGame(),0,()=>10000);assert.equal(advance(s,9999),false);assert.equal(advance(s,10000),true);assert.equal(s.players[0].hearts,1);assert.equal(s.phase,'pop');
 assert.equal(advance(s,12400,()=>15000),true);assert.equal(s.turn,1);assert.equal(s.category,1);assert.deepEqual(s.used,[]);assert.equal(s.deadline,27400);
 pass(s,{answer:'cat',tier:'rare'},13000);assert.equal(s.turn,0);advance(s,27400);assert.equal(s.phase,'finished');assert.equal(partyView(s,'secret-b',27400,3).winner,1);
});
test('rarity points grant an extra heart without exposing fuse, IDs or answer bank',()=>{
 const s=startMatch(newGame(),0,()=>30000);s.players[0].meter=HEART_POINTS-100;pass(s,{answer:'DRC',tier:'krillion'},1000);assert.equal(s.players[0].hearts,3);assert.equal(s.players[0].meter,0);
 const view=partyView(s,'secret-a',2000,1);assert.equal(view.seat,0);assert.ok(!('deadline' in view));assert.ok(!('puzzle' in view));assert.ok(!JSON.stringify(view).includes('secret-'));
});


test('custom rules control life count, extra hearts and pass floor',()=>{
 const s=newGame();s.rules={startHearts:1,maxHearts:4,heartPoints:100,minFuse:5000,maxFuse:9000,passFloor:3000};
 startMatch(s,0,r=>{assert.equal(r.maxFuse,9000);return 5000});
 assert.equal(s.players[0].hearts,1);pass(s,{answer:'A',tier:'krillion'},4000);
 assert.equal(s.players[0].hearts,2);assert.equal(s.deadline,7000);
 assert.equal(partyView(s,'secret-a',4500,1).heartsTarget,100);
});
