import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {awards,evaluate,levelAt} from '../src/achievements.mjs';
import {profile,publicMedals,matchFacts,saveMatch} from '../src/profile.mjs';
import {SCHEMA} from '../src/vercel-schema.mjs';
import {dates} from '../src/historical.mjs';
import {multiplayer,SLOT_MS} from '../src/multiplayer.mjs';

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 sql.exec(SCHEMA.join(';'));
 function prepare(query,args=[]){
  const stmt=sql.prepare(query);
  return {bind:(...values)=>prepare(query,values),first:async()=>stmt.get(...args),
   run:async()=>({meta:stmt.run(...args)}),all:async()=>({results:stmt.all(...args)})};
 }
 return {sql,db:{prepare,supportsProfiles:true}};
}
const perfect=Array(7).fill(100);
const dive=(scores,i=0)=>({
 id:'run'+i,edition:dates[i]||'extra'+i,mode:'daily',ranked:true,original:i<137,finished:i+10,
 rounds:scores.map((score,j)=>({score,answer:score?'Fish'+i+'-'+j:null,ms:4900}))
});

test('XP rolls over, badges pay once, and practice cannot award Daily Dive challenges',()=>{
 assert.deepEqual(levelAt(199),{level:1,within:199,needed:200});
 assert.deepEqual(levelAt(200),{level:2,within:0,needed:250});
 assert.deepEqual(levelAt(451),{level:3,within:1,needed:300});
 const run={...dive(perfect),ranked:false,mode:'practice'};
 const result=evaluate([run,{...run,id:'repeat'}],false,'repeat');
 assert.equal(result.summary.xp,40);
 assert.deepEqual(result.summary.badges,[]);
 assert.ok(result.unlocked.includes('socks'));
 assert.ok(!result.unlocked.some(id=>awards.find(a=>a.id===id).ranked));
 assert.equal(result.badges.find(a=>a.id==='regular').progress,1);
 assert.ok(result.badges.filter(a=>a.hidden).every(a=>a.name==='???'&&!a.goal));
 const daily=evaluate([dive(perfect)]);
 assert.ok(daily.unlocked.includes('locked'));
 assert.ok(daily.unlocked.includes('talent'));
});

test('all 49 awards are reachable, with Final Boss last and no duplicate bonus',()=>{
 const rows=[...Array(150)].map((_,i)=>dive(perfect,i));
 const patterns=[
  [0,0,0,0,0,0,0],[10,10,10,10,10,10,10],[100,0,0,0,0,0,0],
  [15,15,15,15,15,15,15],[10,15,30,60,85,100,10],[10,100,10,60,10,100,10],
  [100,100,100,100,100,85,85],[100,100,100,100,100,100,85],[100,100,60,30,30,15,15]
 ];
 for(const scores of patterns)rows.push(dive(scores,rows.length));
 for(const [i,buddy] of ['rare','krill','schooler'].entries())rows[i].buddy=buddy;
 rows[0].poked=true;rows[0].rounds[0].ms=24001;rows[0].rounds[1].corrected=true;
 for(let match=0;match<4;match++)rows.push({id:'mp'+match,mode:'multi',room:'test',match,size:12,
  matched:3,won:match>0,lost:match===0,margin:match?5:-5,comeback:true});
 const before=evaluate(rows);
 assert.equal(before.unlocked.length,47);
 const full=evaluate(rows,true);
 assert.equal(new Set(full.unlocked).size,49);
 assert.equal(full.unlocked.at(-1),'boss');
 assert.equal(full.xp,100*159+75*4+awards.reduce((sum,b)=>sum+b.xp,0));
});

test('old dives are credited once without inventing times, private data or cosmetics',async t=>{
 const {sql,db}=fixture(t);
 sql.exec("INSERT INTO runs(id,player,date,mode,next_round,completed,created_at) VALUES('old','reef','live:2026-12-01','daily',7,1,10),('open','reef','live:2026-12-02','daily',0,0,20)");
 for(let n=0;n<7;n++)sql.prepare("INSERT INTO answers(run_id,round,answer,tier,score,created_at) VALUES('old',?,?,'krillion',100,?)").run(n,'SecretAnswer'+n,20+n);
 const report=await profile(db,'reef','old');
 assert.ok(report.unlocked.includes('talent'));
 assert.ok(!report.unlocked.includes('locked'));
 assert.equal(report.solo,1);
 assert.equal(report.summary.xp,report.xp);
 assert.deepEqual(await profile(db,'reef','old'),report);
 assert.equal((await profile(db,'guest','old')).xp,0);
 assert.ok(!(JSON.stringify(report).includes('SecretAnswer')));
 for(const edit of [{title:'boss',pins:[]},{title:'',pins:['socks','socks']},{xp:999999},{title:'',pins:['socks','camera','float','talent']}]){
  assert.ok((await profile(db,'reef',null,edit)).error);
 }
 const secret=await profile(db,'reef',null,{code:' cbass '});
 assert.equal(secret.xp,report.xp+100);
 assert.equal((await profile(db,'reef',null,{code:'cbass'})).xp,secret.xp);
 assert.deepEqual((await profile(db,'reef')).prefs,{pins:[],title:''});
 assert.deepEqual(publicMedals('{}'),{pins:[],title:''});
 await profile(db,'reef',null,{title:'socks',pins:['talent']});
 assert.deepEqual((await profile(db,'reef')).prefs,{title:'socks',pins:['talent']});
});

test('two scoring players earn match credit once, share only their selected badges, and can rematch',async t=>{
 const {sql,db}=fixture(t),code='ABCDEFGH',room={code,created_at:1};
 const roster=[['Host','private-a',2],['Friend','private-b',3],['Idle','private-c',4]];
 const scores=[['private-a',6,15,'tooclever','Example'],['private-b',6,10,'plankton','Other']];
 assert.deepEqual(matchFacts(roster,scores.slice(0,1),code,0),[]);
 sql.prepare('INSERT INTO mp_rooms VALUES(?,?,?,?,?,?)').run(code,'private-a','{}',1,7200000,2);
 for(const [name,id,time] of roster)sql.prepare('INSERT INTO mp_members VALUES(?,?,?,?)').run(code,id,name,time);
 for(const [id,round,score,tier,answer] of scores)sql.prepare('INSERT INTO mp_answers VALUES(?,?,?,?,?,?)').run(code,id,round,answer,tier,score);
 const get=async(route,id)=>{
  const url=new URL('https://example.org/api/multiplayer/'+route+'?code='+code);
  const res=await multiplayer(new Request(url),{DB:db},url,id,{now:()=>7*SLOT_MS+10,limit:()=>true});
  assert.equal(res.status,200);return res.json();
 };
 assert.equal((await get('status','private-a')).matchXP,75);
 assert.equal((await get('status','private-c')).matchXP,undefined);
 await saveMatch({...db},room,{roster,scores,puzzle:{}},100);
 const report=await profile(db,'private-a');
 assert.equal(report.xp,75+20+75);assert.equal(report.multi,1);assert.equal(report.wins,1);
 assert.equal((await profile(db,'private-c')).xp,0);
 await profile(db,'private-a',null,{title:'grass',pins:['photo']});
 const social=await get('social','private-b');
 const host=social.players.find(p=>p.host);
 assert.equal(host.medals.title,'Grass Has Been Touched');
 assert.equal(host.medals.pins[0].name,'Photo Finish');
 assert.ok(!JSON.stringify(social).includes('private-'));
 await saveMatch(db,room,{roster,scores:scores.map(r=>[r[0],6,25-r[2],r[3],r[4]]),puzzle:{mpMatch:1}},7*SLOT_MS+50);
 assert.ok((await profile(db,'private-b')).unlocked.includes('again'));
 assert.equal((await profile(db,'private-a')).multi,2);
});
