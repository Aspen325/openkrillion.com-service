import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const version=process.argv[2], root='../'+version+'/';
const summary=x=>{x.sort((a,b)=>a-b);return [.5,.95,.99].map(q=>+x[Math.ceil(x.length*q)-1].toFixed(4))};
const timer=performance.now();
const worker=(await import(root+'src/worker.mjs')).default;
const startMs=performance.now()-timer;
const rules=await import(root+'public/rules.mjs');
const {historicalPuzzle,historicalMatch,historicalReview,parseArchive}=await import(root+'src/historical.mjs');
const {createTursoDatabase}=await import(root+'src/vercel-db.mjs');
const {partyView}=await import(root+'src/party-rules.mjs');
const {resolveAnswer}=await import(root+'src/archive.mjs');
function stat(name,x,cpu,total,before,after){
 console.log(JSON.stringify({version,name,n:x.length,ms:summary(x),cpu:+((cpu.user+cpu.system)/1000/x.length).toFixed(5),ops:+(x.length*1000/total).toFixed(1),heapMB:+((after.heapUsed-before.heapUsed)/1048576).toFixed(3),rssMB:+(after.rss/1048576).toFixed(1)}))
}
async function run(name,n,fn){
 for(let i=0;i<Math.min(n,12);i++)await fn(i);
 global.gc();const x=[],before=process.memoryUsage(),cpu=process.cpuUsage(),t=performance.now();
 for(let i=0;i<n;i++){const a=performance.now();await fn(i);x.push(performance.now()-a)}
 const elapsed=performance.now()-t,c=process.cpuUsage(cpu);global.gc();stat(name,x,c,elapsed,before,process.memoryUsage());
}
console.log(JSON.stringify({version,startMs}));
const h=await historicalPuzzle('2026-10-20'),round=5;
const fixture=JSON.parse(readFileSync('fixture.json'));
const input=fixture.slice(0,1000).map(x=>x.answer);
const typos=input.map(x=>x.slice(0,2)+x.slice(3,4)+x.slice(2,3)+x.slice(4));
const probes=input.slice(0,25).flatMap((a,i)=>[a,typos[i],'no such object '+i,'#&*no match']);
global.gc();const mem=process.memoryUsage(),a=performance.now();
await historicalMatch(h,round,input[0]);const first=performance.now()-a;global.gc();
console.log(JSON.stringify({firstHistory:first,retained:(process.memoryUsage().heapUsed-mem.heapUsed)/1048576}));
const digest=createHash('sha256');
for(const raw of probes)digest.update(JSON.stringify(await historicalMatch(h,round,raw)));
console.log(JSON.stringify({version,parity:digest.digest('hex')}));
await run('exact',150,i=>historicalMatch(h,round,input[i*5]));
await run('typo',150,i=>historicalMatch(h,round,typos[i]));
await run('miss',120,i=>historicalMatch(h,round,'neverhere'+i));
await run('review',120,i=>historicalReview(h,round,100*(i%10),''));
await run('review-search',120,i=>historicalReview(h,round,100*(i%3),'net'));
await run('normalize1k',300,()=>input.map(rules.normalize));
await run('score1k',300,()=>fixture.slice(0,1000).reduce((sum,r)=>sum+rules.TIERS[r.tier].score,0));
await run('matcher1k',180,i=>rules.matchAnswer(typos[i],fixture.slice(0,1000)));
const payload=JSON.stringify(fixture.slice(0,1000));await run('JSON1k',150,()=>JSON.stringify(JSON.parse(payload)));
const rows=fixture.slice(0,1000).map(({answer,tier,score})=>[{type:'text',value:answer},{type:'text',value:tier},{type:'integer',value:String(score)}]);
const b=JSON.stringify({results:[{type:'ok',response:{result:{cols:['answer','tier','score'].map(name=>({name})),rows}}},{type:'ok'}]});
const db=createTursoDatabase({url:'libsql://example.invalid',token:'fake',fetcher:async()=>({ok:true,json:async()=>JSON.parse(b)})});
await run('libsql1k',200,()=>db.prepare('SELECT 1').all());
let trips=0;const mock={prepare(){return {bind:()=>({first:async()=>{trips++;return null},all:async()=>{trips++;return {results:[]}}})}}};
for(const q of ['zz','neverhere','skijump','drc']){
 trips=0;await resolveAnswer(mock,{prompts:[{text:'Name any object'}],archiveId:'test'},0,q);
 console.log(JSON.stringify({q,trips}));
}
const ids=Array.from({length:16},()=>crypto.randomUUID()),code='ABCDEFGH';
const s={code,phase:'playing',order:[0],category:0,puzzle:h,players:ids.map((id,i)=>({name:'test'+i,id,hearts:2,total:0})),host:ids[0],fuseStarted:Date.now(),used:[],chat:[]};
const party=JSON.stringify(s);
await run('party16',200,()=>ids.map(id=>JSON.stringify(partyView(JSON.parse(party),id,Date.now(),2))));
const members=ids.slice(0,12),room={code,roster:JSON.stringify(members.map((id,i)=>['test'+i,id,i])),scores:JSON.stringify(members.flatMap(id=>Array.from({length:7},(_,i)=>[id,i,60,'rare','example']))),host:ids[0],puzzle:JSON.stringify({...h,mpChat:Array.from({length:40},()=>({author:ids[1],message:'test chat message'.repeat(6)}))}),starts_at:Date.now()-280000,expires_at:Date.now()+500000};
let calls=0;
const DB={prepare:()=>({bind:()=>({all:async()=>{calls++;return {results:[{...room}]}}})})};
await run('status12',125,async()=>{
 calls=0;
 const responses=await Promise.all(members.map(id=>worker.fetch(new Request('https://test.invalid/api/multiplayer/status?code='+code,{headers:{cookie:'ok_player='+id}}),{DB,PLATFORM:'vercel'},{}).then(r=>r.json())));
 assert.equal(calls,1);
 responses.forEach((r,i)=>{assert.equal(r.players.find(p=>p.me).name,'test'+i);assert.equal(r.players[0].score,420)});
});
