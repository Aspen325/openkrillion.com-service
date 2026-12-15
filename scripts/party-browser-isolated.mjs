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
const root=resolve('public');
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
 const child=spawn(process.execPath,['scripts/party-browser-audit.mjs','http://127.0.0.1:'+server.address().port],{stdio:'inherit',env:{...process.env,ISOLATED_BOARD_TEST:'1'}});
 const [code]=await once(child,'exit');if(code!==0)process.exitCode=code||1;
}finally{
 await new Promise(r=>server.close(r));
 // Let the final shared version check drain after the last tab closes.
 await new Promise(r=>setTimeout(r,550));
 db.close();
}
