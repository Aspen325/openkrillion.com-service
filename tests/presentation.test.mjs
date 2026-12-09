import test from 'node:test';
import assert from 'node:assert/strict';
import {diveEase,chipMotion} from '../public/presentation.mjs';

test('descent progresses monotonically, settles gently, and never overshoots',()=>{
 assert.equal(diveEase(-1),0);assert.equal(diveEase(2),1);
 let previous=0;
 for(let i=0;i<=1000;i++){const p=diveEase(i/1000);assert.ok(p>=previous&&p<=1);previous=p;}
 // Nearly zero starting/ending velocity prevents a jump when handing off to landing.
 assert.ok(diveEase(.001)/.001<.001);
 assert.ok((1-diveEase(.999))/.001<.001);
});
test('all answer tiers return to center and reduced motion eliminates sway',()=>{
 for(const tier of ['plankton','tooclever','schooler','rare','deepcut','krillion',null]){
  for(const p of [0,1]){const m=chipMotion(tier,p);assert.ok(Math.abs(m.sway)<1e-10);assert.ok(Math.abs(m.tilt)<1e-10);}
  for(let i=0;i<=100;i++){const m=chipMotion(tier,i/100,true);assert.equal(m.sway,0);assert.equal(m.tilt,0);assert.equal(m.progress,diveEase(i/100));}
 }
});
