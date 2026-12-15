// npm run build first. No real identities, credentials, or external services.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {normalize,etDate} from '../public/rules.mjs';
import {DEMO} from '../src/demo.mjs';
import {metrics} from '../src/metrics.mjs';
import {roomAdmin} from '../src/room-admin.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {once} from 'node:events';
import worker from '../src/worker.mjs';
import {SCHEMA} from '../src/vercel-schema.mjs';
const db=new DatabaseSync(':memory:');
db.exec(SCHEMA.join(';')+';');
let reads=0,writes=0,requests=0,bytes=0,errors=0,paths={},times=[],sync=[],assets=0;
const wrap=(sql,args=[])=>({
 bind(...values){return wrap(sql,values)},
 async first(){if(/^INSERT/i.test(sql))writes++;else reads++;return db.prepare(sql).get(...args)||null},
 async all(){reads++;return {results:db.prepare(sql).all(...args)}},
 async run(){writes++;return {success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}
});
const DB={prepare:wrap,async batch(statements){db.exec('BEGIN IMMEDIATE');try{const out=[];for(const statement of statements)out.push(await statement.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const root=resolve('public');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const ASSETS={async fetch(request){const url=new URL(request.url),path=resolve(root,'.'+decodeURIComponent(url.pathname));if(!path.startsWith(root+sep))return new Response('Not found',{status:404});try{return new Response(await readFile(path),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream'}})}catch{return new Response('Not found',{status:404})}}};
const env={PLATFORM:'vercel',DB,ASSETS,LOCAL_DEVELOPMENT:'true',HISTORICAL_ARCHIVE:'false',REFERENCE_SYNC:'false'};
if(process.argv.includes('solo')){
 env.DAILY_SYNC='true';
 const date=etDate(),archiveId='live:'+date+':fixture';
 const prompts=DEMO.prompts.map(({id,text,answers},i)=>{
  const {answer,tier}=answers[0];
  db.prepare('INSERT INTO archive_answers VALUES(?,?,?,?,?,?)').run(archiveId,i,normalize(answer),answer,tier,10);
  return {id,text,answerCount:1};
 });
 db.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').run('live:'+date,1,'fixture',
  JSON.stringify({date,originalDate:date,dayNumber:1,archiveId,verifiedDaily:true,prompts}));
}
const server=createServer(async(req,res)=>{
 try{
  const url='http://127.0.0.1:'+server.address().port+req.url;
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const ac=new AbortController();
  res.on('close',()=>{if(!res.writableFinished)ac.abort()});
  const request=new Request(url,{signal:ac.signal,method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
  const {pathname,searchParams}=new URL(url),start=performance.now(),api=pathname.startsWith('/api/');
  if(api){requests++;paths[pathname]=(paths[pathname]||0)+1}else assets++;
  const response=pathname==='/api/metrics'?(searchParams.has('rooms')?await roomAdmin(request,env,'local',worker):await metrics(request,DB,'local')):await worker.fetch(request,env,{});
  const buf=Buffer.from(await response.arrayBuffer());
  if(api&&!ac.signal.aborted){bytes+=buf.length;times.push(performance.now()-start);if(!response.ok)errors++}
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(buf);
 }catch(e){errors++;console.error('Local audit server:',e.message);res.writeHead(500);res.end('Audit server error')}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium'});
const base='http://127.0.0.1:'+server.address().port;
let started,cpu;
function reset(){
 started=performance.now();cpu=process.cpuUsage();requests=bytes=reads=writes=errors=assets=0;paths={};times=[];sync=[];
}
function report(name){
 const elapsed=performance.now()-started,usage=process.cpuUsage(cpu);
 times.sort((a,b)=>a-b);
 console.log(JSON.stringify({name,ms:Math.round(elapsed),requests,assets,paths,bytes,reads,writes,errors,cpuMs:Math.round((usage.user+usage.system)/1000),p50:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)],sync}));
 assert.equal(errors,0);reset();
}
async function page(path){
 const p=await browser.newPage({reducedMotion:'reduce'});
 await p.addInitScript(()=>localStorage.setItem('ok:settings',JSON.stringify({lowPower:true,muted:true})));
 p.on('pageerror',e=>{errors++;console.error(e.message)});
 await p.goto(base+path);return p;
}
async function hidden(p,value){
 await p.evaluate(h=>{Object.defineProperty(document,'hidden',{configurable:true,value:h});document.dispatchEvent(new Event('visibilitychange'))},value);
}
try{
 reset();
 if(process.argv.includes('solo')){
 const p=await page('/');
 await sleep(500);
 const post=async(path,data)=>{const r=await p.request.post(base+'/api/'+path,{data});assert.ok(r.ok());return r.json()};
 const {runId}=await post('start',{practice:false});
 for(let round=0;round<7;round++){
  const result=await post('answer',{runId,round,answer:DEMO.prompts[round].answers[0].answer,confirm:true});
  assert.equal(result.state.round,round+1);
  if(round<6)await post('next',{runId});
 }
 await p.request.get(base+'/api/review?run='+runId);
 report('solo');await p.close();
 const admin=await page('/stats.html');
 await admin.fill('form input','local');await admin.press('form input','Enter');
 await admin.waitForSelector('#numbers article');await sleep(20500);report('admin');await admin.close();
 const home=await page('/');await sleep(1000);reset();await sleep(61000);report('idle');await hidden(home,true);await sleep(61000);report('hidden home');await home.close();
 }else{
 const party=process.argv.includes('party'),n=Number(process.env.PLAYERS||2);
 const pages=await Promise.all(Array.from({length:n},()=>page(party?'/party.html':'/multiplayer.html')));
 const [a,b]=pages;for(const [i,p] of pages.entries())await p.fill('#name','Diver '+i);
 if(party){
  await a.selectOption('#capacity',String(n));await a.click('#custom-rules summary');
  for(const [key,value] of [['start-hearts','1'],['max-hearts','1'],['min-fuse','10'],['max-fuse','10']])await a.fill('#'+key,value);
 }
 await a.click('#create');await a.waitForSelector('#room-code');
 const code=await a.textContent('#room-code');
 let join=Date.now();
 await Promise.all(pages.slice(1).map(async p=>{await p.fill('#code',code);join=Date.now();await p.click('#join');await p.waitForSelector('#room-code')}));
 await a.waitForSelector('#start:enabled');sync.push(Date.now()-join);
 await sleep(4000);
 const start=Date.now();await a.click('#start');
 if(party){
  await b.waitForFunction(()=>document.body.dataset.partyPhase==='playing');sync.push(Date.now()-start);
  await Promise.all(pages.map(p=>p.waitForFunction(()=>document.body.dataset.partyPhase==='finished',null,{timeout:120000})));
 }else{
  await b.waitForSelector('#game');sync.push(Date.now()-start);
  for(let i=0;i<7;i++){
   await Promise.all(pages.map(p=>p.waitForSelector('#answer:enabled')));
   await Promise.all(pages.map(p=>p.fill('#answer',DEMO.prompts[i].answers[0].answer)));
   await sleep(950);
   await Promise.all(pages.map(p=>p.press('#answer','Enter')));
   await Promise.all(pages.map(p=>p.waitForFunction(()=>['plunge','landed'].includes(document.body.dataset.phase))));
  }
  await Promise.all(pages.map(p=>p.waitForSelector('#mp-rematch')));
 }
 report((party?'party':'mp')+n);
 await sleep(16000);report('results');
 await Promise.all(pages.map(p=>hidden(p,true)));await sleep(10000);report('hidden results');
 await Promise.all(pages.map(p=>hidden(p,false)));await sleep(700);
 for(const p of pages)await p.click(party?'#ready-next':'#mp-rematch');
 await Promise.all(pages.map(p=>p.waitForFunction(party=>party?document.body.dataset.partyPhase==='playing':document.body.dataset.phase==='preview',party)));
 report('rematch');await b.reload();
 await b.waitForFunction(code=>document.querySelector('#room-code').textContent===code,code);
 await b.waitForSelector(party?'#match':'#game');assert.equal(await b.textContent('#room-code'),code);
 console.log(JSON.stringify({reconnected:true}));
 }
}finally{await browser.close();server.closeAllConnections();server.close();await sleep(700);db.close()}
