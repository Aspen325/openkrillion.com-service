import {readFileSync,writeFileSync} from 'node:fs';
import {distance} from '../base/public/rules.mjs';
import assert from 'node:assert/strict';
const bytes=readFileSync('distance.wasm'),ts=performance.now();
const mod=new WebAssembly.Module(bytes),mid=performance.now();
const {memory,ptr,score}=new WebAssembly.Instance(mod).exports,buf=new Uint8Array(memory.buffer,ptr(),512);
console.log('bytes, compile, init, memory',bytes.length,mid-ts,performance.now()-mid,memory.buffer.byteLength);
function wasm(a,b,l){
 for(let i=0;i<a.length;i++)buf[i]=a.charCodeAt(i);
 for(let i=0;i<b.length;i++)buf[256+i]=b.charCodeAt(i);
 const v=score(a.length,b.length,l);return v===1000?Infinity:v;
}
const list=['kangaroo','tungsten','skijumping','democratic','krillion','mississippi','pineapple','spaghetti','strawberry','saxophone','swimming','pufferfish'];
const pairs=Array.from({length:1024},(_,i)=>{
 const a=list[i%list.length],j=1+i%(a.length-2);
 return [a,[a.slice(0,j)+a[j+1]+a[j]+a.slice(j+2),list[(i+3)%list.length],a.slice(0,j)+a.slice(j+1),a.slice(0,j)+'r'+a.slice(j+1),a+a.at(-1)][Math.floor(i/12)%5]];
});
writeFileSync('pairs',pairs.map(x=>x.join(' ')).join('\n'));
for(const [a,b] of pairs)for(let l of [2,3,5,7])assert.equal(wasm(a,b,l),distance(a,b,l,true));
for(const fn of [distance,wasm]){
 const times=[];let hash=0;
 for(let i=-20;i<201;i++){
  const t=performance.now();let sum=0;
  for(const [a,b] of pairs)sum+=Math.min(6,fn(a,b,5,true));
  if(i>=0){times.push((performance.now()-t)*1000);hash+=sum}
 }
 times.sort((a,b)=>a-b);console.log(fn.name,'us',times[100],times[190],times[198],hash);
}
