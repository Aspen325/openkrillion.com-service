import {execFileSync} from 'node:child_process';
const n=40;
const out={base:[],next:[],wasm:[]};
for(let i=0;i<n;i++)for(const k of Object.keys(out)){
 const s=execFileSync(process.execPath,['--input-type=module','-e',`const a=performance.now(),b=process.cpuUsage();await import('../${k}/src/worker.mjs');const c=process.cpuUsage(b);console.log(JSON.stringify([performance.now()-a,(c.user+c.system)/1000,process.memoryUsage().rss/1048576]))`]);
 out[k].push(JSON.parse(s));
}
for(let [k,values] of Object.entries(out))console.log(k,JSON.stringify([0,1,2].map(i=>values.map(x=>x[i]).sort((a,b)=>a-b)).map(x=>[x[19],x[37],x[39]])));
