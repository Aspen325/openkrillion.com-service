// Run with Node 24. No network access. Compact synthetic room metadata.
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {multiplayer, SLOT_MS} from '../src/multiplayer.mjs';
import {party} from '../src/party.mjs';
import {metrics} from '../src/metrics.mjs';
import {DEFAULT_RULES} from '../src/party-config.mjs';
import assert from 'node:assert/strict';
const sql=new DatabaseSync(':memory:');
sql.exec(SCHEMA.join(';')+';');
let reads=0,writes=0;
const stmt=(q,args=[])=>({
 bind:(...values)=>stmt(q,values),
 first(){reads++;return sql.prepare(q).get(...args)},
 all(){reads++;return {results:sql.prepare(q).all(...args)}},
 run(){writes++;return {meta:sql.prepare(q).run(...args)}}
});
const DB={prepare:stmt,batch:list=>list.map(s=>s.run())};
async function bench(name,send,n=500){
 let bytes=0;
 for(let i=0;i<30;i++)assert.ok((await send(i)).ok);
 reads=writes=0;
 const cpu=process.cpuUsage(),start=performance.now();
 for(let i=0;i<n;i++){
  const res=await send(i);assert.ok(res.ok);bytes+=(await res.arrayBuffer()).byteLength;
 }
 const usage=process.cpuUsage(cpu);
 console.log(JSON.stringify({name,n,reads,writes,bytes,cpuMs:(usage.system+usage.user)/1000,ms:performance.now()-start}));
}
const puzzle={prompts:Array.from({length:7},(_,i)=>({text:'Question '+i}))};
const t=Date.now(),code='ABCDEFGH';
const players=Array.from({length:12},(_,i)=>({id:'user'+i,name:'Diver '+i,hearts:1,meter:0,total:0,rating:1000,seen:t}));
sql.prepare('INSERT INTO mp_rooms VALUES(?,?,?,?,?,?)').run(code,players[0].id,JSON.stringify(puzzle),t-200000,t+7200000,t-4*SLOT_MS-5000);
for(const [i,p] of players.entries()){
 sql.prepare('INSERT INTO mp_members VALUES(?,?,?,?)').run(code,p.id,p.name,t+i);
 for(let r=0;r<4;r++)sql.prepare('INSERT INTO mp_answers VALUES(?,?,?,?,?,?)').run(code,p.id,r,'Answer','rare',60);
}
const req=mode=>new Request('https://example.org/api/'+mode+'/status?code='+code);
await bench('mp12',i=>{const r=req('multiplayer');return multiplayer(r,{DB},new URL(r.url),players[i%12].id,{now:()=>t})});
const s={code,host:players[0].id,phase:'playing',players,puzzle,order:[0],used:[],category:0,turn:0,turnId:1,deadline:t+30000,fuseStarted:t,rules:DEFAULT_RULES};
sql.prepare('INSERT INTO party_rooms VALUES(?,?,?,?)').run(code,1,JSON.stringify(s),t+7200000);
const read=i=>{const r=req('party');return party(r,{DB},new URL(r.url),players[i%12].id,{now:()=>t})};
await bench('party12',read);
Object.assign(s,{phase:'finished',rated:true,matchId:'match',eliminated:players.slice(1).map((p,i)=>i+1)});
s.players.slice(1).forEach(p=>p.hearts=0);
sql.prepare('UPDATE party_rooms SET state=?').run(JSON.stringify(s));
await bench('ratedResults12',read);
let batch=0;
const post=data=>metrics(new Request('https://example.org/api/metrics',{method:'POST',headers:{...(Array.isArray(data)?{'X-Event-Batch':String(++batch).padStart(32,'0')}:{}),'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(data)}),DB,'test');
await bench('presence',i=>post({visitor:String(i).padStart(32,'0'),mode:'Browsing',room:''}));
await bench('events',()=>post(['Page:Home','Page:Home','Screen:Large']));
sql.close();
