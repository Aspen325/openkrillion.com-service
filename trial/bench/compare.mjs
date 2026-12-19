import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir=['next','fast','wasm'],runs={};const modules={};
const rows=JSON.parse(fs.readFileSync('fixture.json'));
for(const k of dir){
 const m=await import('../'+k+'/src/historical.mjs');
 const h=await m.historicalPuzzle('2026-10-20');
 await m.historicalMatch(h,5,'test');runs[k]=[];
 modules[k]={m,h};
}
for(let i=0;i<390;i++){
 const x=rows[(i*193+35)%rows.length].answer;
 const q=[x,x.slice(0,3)+x.slice(4,5)+x[3]+x.slice(5),'improbable',x+'h','zzzzzzzz','frog legs'][i%6];
 const answers=[];
 for(const k of dir){
  const {m,h}=modules[k];
  const t=performance.now();const a=await m.historicalMatch(h,5,q);
  if(i>=30)runs[k].push(performance.now()-t);
  answers.push(a);
 }
 assert.deepEqual(answers[0],answers[1]);assert.deepEqual(answers[0],answers[2]);
 dir.push(dir.shift());
}
for(const [k,a] of Object.entries(runs)){
 a.sort((x,y)=>x-y);
 console.log(k,a.length,[.5,.95,.99].map(p=>a[Math.ceil(p*a.length)-1]),a.reduce((s,x)=>s+x)/a.length)
}
