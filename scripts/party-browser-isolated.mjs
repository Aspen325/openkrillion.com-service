import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
// Exercise the actual worker and static assets against an isolated, in-memory DB.
// No deployment credentials, real rooms or external reference service are used.
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import worker from '../src/worker.mjs';
import {SCHEMA} from '../src/vercel-schema.mjs';
const db=new DatabaseSync(':memory:');
db.exec(SCHEMA.join(';')+';');
const wrap=(sql,args=[])=>({
 bind(...values){return wrap(sql,values)},
 async first(){return db.prepare(sql).get(...args)||null},
 async all(){return {results:db.prepare(sql).all(...args)}},
 async run(){return {success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}
});
const DB={prepare:wrap,async batch(statements){db.exec('BEGIN IMMEDIATE');try{const out=[];for(const statement of statements)out.push(await statement.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const root=resolve(process.env.BROWSER_ROOT||'public');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const ASSETS={async fetch(request){const url=new URL(request.url),path=resolve(root,'.'+decodeURIComponent(url.pathname));if(!path.startsWith(root+sep))return new Response('Not found',{status:404});try{return new Response(await readFile(path),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream'}})}catch{return new Response('Not found',{status:404})}}};
const env={DB,ASSETS,PLATFORM:'vercel',LOCAL_DEVELOPMENT:'true',HISTORICAL_ARCHIVE:'false',REFERENCE_SYNC:'false'};
const server=createServer(async(req,res)=>{
 try{
  const url='http://127.0.0.1:'+server.address().port+req.url;
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const ac=new AbortController();
  res.on('close',()=>{if(!res.writableFinished)ac.abort()});
  const request=new Request(url,{signal:ac.signal,method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
  const response=await worker.fetch(request,env,{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error('Local audit server:',e.message);res.writeHead(500);res.end('Audit server error')}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
try{
 await checkRematch('http://127.0.0.1:'+server.address().port);
 const child=spawn(process.execPath,['scripts/party-browser-audit.mjs','http://127.0.0.1:'+server.address().port],{stdio:'inherit',env:{...process.env,ISOLATED_BOARD_TEST:'1'}});
 const [code]=await once(child,'exit');if(code!==0)process.exitCode=code||1;
}finally{
 await new Promise(r=>server.close(r));
 // Let the final shared version check drain after the last tab closes.
 await new Promise(r=>setTimeout(r,550));
 db.close();
}

async function checkRematch(base){
 let launch={headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})};
if(process.env.PARTY_SERVERLESS_CHROMIUM){
 const require=createRequire(process.env.PARTY_SERVERLESS_CHROMIUM+'/package.json');
 const binary=(await import(pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default;
 // Independent browser contexts require separate renderer processes.
 launch={...launch,executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')};
}
const browser=await chromium.launch(launch);

 try{
  const a=await browser.newPage({viewport:{width:375,height:667},hasTouch:true});
  const b=await browser.newPage({viewport:{width:1280,height:800}});
  const create=await a.request.post(base+'/api/multiplayer/create',{data:{name:'Alice',edition:'random'}});
  assert.ok(create.ok(),await create.text());
  const {code}=await create.json();
  const join=await b.request.post(base+'/api/multiplayer/join',{data:{code,name:'Ben'}});
  assert.ok(join.ok(),await join.text());
  // Advance only this test room past the last reveal.
  db.prepare('UPDATE mp_rooms SET starts_at=? WHERE code=?').run(Date.now()-400000,code);
  db.prepare('INSERT INTO mp_answers(code,player,round,score) SELECT code,host,0,60 FROM mp_rooms WHERE code=?').run(code);
  for(const page of [a,b]){
   page.setDefaultTimeout(10000);
   await page.goto(base+'/multiplayer.html?room='+code);
   const button=page.locator('#mp-rematch');
   await button.waitFor();
   const box=await button.boundingBox();
   assert.ok(box.y>=0 && box.y+box.height<=page.viewportSize().height);
   assert.equal(await button.innerText(),'PLAY AGAIN');
  }
  const vote=a.locator('#mp-rematch');
  await vote.tap();
  await b.locator('#mp-votes').filter({hasText:'1 / 2'}).waitFor();
  await vote.tap();
  await a.locator('#mp-votes').filter({hasText:'0 / 2'}).waitFor();
  await vote.tap();
  await a.locator('#mp-votes').filter({hasText:'1 / 2'}).waitFor();
  await b.locator('#mp-rematch').click();
  await Promise.all([a,b].map(async page=>{
   await page.locator('#results').waitFor({state:'hidden'});
   await page.locator('#prompt-card').waitFor();
   const status=await page.request.get(base+'/api/multiplayer/status?code='+code);
   const state=await status.json();
   assert.equal(state.round,0);
   assert.deepEqual(state.players.map(p=>p.score),[0,0]);
  }));
  console.log('Simultaneous Play Again passed on mobile and desktop');
 }finally{await browser.close()}
}
