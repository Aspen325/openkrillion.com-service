import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {dates} from '../src/historical.mjs';
import {pickDive,randomDive,rememberGroup} from '../src/dive-history.mjs';
import {metrics} from '../src/metrics.mjs';
import worker from '../src/worker.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 sql.exec(SCHEMA.join(';')+';');
 function wrap(query,args=[]){
  const stmt=sql.prepare(query);
  return {bind:(...values)=>wrap(query,values),first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)})};
 }
 return {sql,db:{prepare:wrap}};
}

test('set draw skips the last twenty, prefers fresh sets and stays playable after exhaustion',()=>{
 const played=dates.map((edition,i)=>({edition,player:'a',played:1000-i}));
 assert.equal(pickDive(dates,played.slice(0,25),()=>0),dates[25]);
 assert.equal(pickDive(dates,played,()=>0),dates[20]);
 assert.equal(pickDive(dates,[...played,{edition:dates[20],player:'b',played:9999}],()=>0),dates[21]);
 assert.equal(pickDive(dates.slice(0,2),[played[0],{...played[1],player:'b'}],()=>0),dates[1]);
});

test('solo and room history are combined for every player, including pinned daily editions',async t=>{
 const {sql,db}=fixture(t);
 sql.prepare("INSERT INTO puzzles(date,day_number,source,content) VALUES('day',1,'test',?)").run(JSON.stringify({originalDate:dates[1]}));
 const add=sql.prepare("INSERT INTO runs(id,player,date,mode,created_at) VALUES(?,?,?,?,?)");
 for(let i=0;i<20;i++)add.run('solo'+i,'a',i===1?'day':'archive:'+dates[i],i===1?'daily':'practice',i);
 for(let i=20;i<40;i++)await rememberGroup(db,['b','c'],dates[i]);
 for(let i=0;i<100;i++)assert.ok(dates.indexOf(await randomDive(db,['a','b'],[dates[40]]))>40);
 assert.equal(sql.prepare('SELECT count(*) n FROM dive_history').get().n,40);
});

test('requests work before a first dive, enforce limits and only expose text and time to admins',async t=>{
 const {db}=fixture(t);let cookie='';
 const post=async text=>{
  const r=await worker.fetch(new Request('https://test.invalid/api/feedback',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({kind:'change',text})}),{DB:db},{});
  cookie=r.headers.get('Set-Cookie')?.split(';')[0]||cookie;return r.status;
 };
 assert.equal(await post('  '),400);
 assert.equal(await post('a'.repeat(501)),400);
 for(let i=0;i<3;i++)assert.equal(await post('test'+i),200);
 assert.equal(await post('limit'),429);
 const read=key=>metrics(new Request('https://test.invalid/api/metrics?requests=1',{headers:{Authorization:'Bearer '+key}}),db,'local');
 assert.equal((await read('wrong')).status,401);
 const entries=await (await read('local')).json();
 assert.equal(entries[0].text,'test2');
 assert.deepEqual(Object.keys(entries[0]).sort(),['created_at','text']);
});
