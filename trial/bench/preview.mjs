// Temporary protected preview only. No DB, no player state, fixed work.
import * as baseline from '../trial/old/src/historical.mjs';
import * as candidate from '../src/historical.mjs';
import * as rust from '../trial/wasm/src/historical.mjs';
let cold=true;
export default {async fetch(req){
 if(process.env.VERCEL_ENV!=='preview'||Date.now()>Date.parse('2026-12-19T18:00Z')||req.method!=='GET')return new Response(null,{status:404});
 const first=cold;cold=false;
 const modules=[baseline,candidate,rust],date='2026-10-20',round=5;
 const editions=await Promise.all(modules.map(m=>m.historicalPuzzle(date)));
 const example=(await candidate.historicalReview(editions[1],round,0,'')).answers[10].answer;
 const q=[example,example.slice(0,3)+example.slice(4,5)+example[3]+example.slice(5),'improbable'];
 const times=[],cpu=[],results=[];
 const start=Math.floor(Math.random()*3);
 for(let j=0;j<3;j++){
  const n=(j+start)%3,m=modules[n],p=editions[n];
  const samples=[],cost=[],out=[];
  for(let i=0;i<4;i++){
   const tick=process.cpuUsage(),t=performance.now();
   const v=i===3?await m.historicalReview(p,round,0,''):await m.historicalMatch(p,round,q[i]);
   samples.push(performance.now()-t);const delta=process.cpuUsage(tick);cost.push(delta.user+delta.system);
   out.push(v);
  }
  times[n]=samples;cpu[n]=cost;results[n]=JSON.stringify(out);
 }
 if(new Set(results).size!==1)throw Error('Parity');
 return Response.json({times,cpu,first,rows:editions[0].prompts[round].answerCount,rss:process.memoryUsage().rss},{headers:{'Cache-Control':'no-store'}});
}};
