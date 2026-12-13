import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
import {etDate} from '../public/rules.mjs';
import {stageDaily} from '../scripts/publish-daily.mjs';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../src/vercel-schema.mjs';

async function smoke(){
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(SCHEMA.join(';'));
function prepare(sql,args=[]){
 const stmt=sqlite.prepare(sql);
 return {bind:(...v)=>prepare(sql,v),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};
}
let interrupt=false;
const DB={prepare,batch(stmts){
 if(interrupt&&sqlite.prepare('SELECT 1 FROM archive_answers LIMIT 1').get())throw Error('interrupted');
 sqlite.exec('BEGIN');
 try{const result=stmts.map(s=>s.run());sqlite.exec('COMMIT');return result}
 catch(e){sqlite.exec('ROLLBACK');throw e}
}};
async function request(path,data){
 const r=await worker.fetch(new Request('https://isolated.test/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),
  {DB,DAILY_SYNC:'true',HISTORICAL_ARCHIVE:'true',LOCAL_DEVELOPMENT:'true'}, {});
 assert(r.ok);return r.json();
}

 try {
 const date=etDate(),prompts=Array.from({length:7},(_,i)=>'Fixture '+i);
 const e={date,dive:151,rawCount:700,counts:Array(7).fill(100),prompts,id:'fixture',
 rows:Array.from({length:700},(_,n)=>({i:Math.floor(n/100),k:'x'+n,answer:'x'+n,tier:'rare',score:60}))};
 const pending=(await request('today')).dailyPending;
 interrupt=true;
 try{await stageDaily(DB,e)}catch(error){if(error.message!=='interrupted')throw error}
 interrupt=false;
 const partial=(await request('today')).dailyPending;
 const staged=prepare('SELECT count(*) as n FROM archive_answers').first().n;
 const first=await stageDaily(DB,e),retry=await stageDaily(DB,e);
 const solo=await request('start',{}),mp=await request('multiplayer/create',{name:'Test',edition:'daily'});
 return Response.json({date,pending,partial,staged,published:first.status,duplicate:retry.status,rows:first.normalized,
 solo:solo.verifiedDaily&&solo.prompts.every((p,i)=>p.text===prompts[i]),
 multiplayer:mp.verifiedDaily&&JSON.parse(prepare('SELECT puzzle FROM mp_rooms WHERE code=?',[mp.code]).first().puzzle).archiveId===e.id},
 {headers:{'Cache-Control':'no-store'}});
 }finally{sqlite.close()}
}
const allowed = new Set(['/', '/about', '/privacy', '/robots.txt', '/sitemap.xml', '/BingSiteAuth.xml', '/llms.txt', '/llms-full.txt', '/pricing.md', '/models.md']);
export function restoreRequest(request) {
  const url = new URL(request.url);
  // Vercel can expose either the public path or the rewrite destination.
  // Explicit path markers avoid relying on undocumented forwarding headers.
  if (url.pathname === '/api/index' || url.pathname === '/api/index.mjs') {
    const path = url.searchParams.get('__ok_route');
    if (!path || (!allowed.has(path) && !/^\/api\/[a-z]+(?:\/[a-z]+)?$/.test(path))) return null;
    url.pathname = path;
  }
  url.searchParams.delete('__ok_route');
  return url.href === request.url ? request : new Request(url,request);
}
export default {
  async fetch(incoming) {
    const request = restoreRequest(incoming);
    if (!request) return new Response('Not found', {status:404});
    const path = new URL(request.url).pathname;
    const env = {
      PLATFORM:'vercel', CLIENT_IP_HEADER:'x-vercel-forwarded-for',
      LOCAL_DEVELOPMENT:'false', HISTORICAL_ARCHIVE:process.env.HISTORICAL_ARCHIVE==='false'?'false':'true',
      REFERENCE_SYNC:process.env.REFERENCE_SYNC === 'false' ? 'false' : 'true',
      DAILY_SYNC:process.env.DAILY_SYNC==='true'?'true':'false',
      ADMIN_TOKEN:process.env.ADMIN_TOKEN,
      // All public assets are deployed directly to the Vercel CDN.
      ASSETS:{ fetch:async()=>new Response('Not found',{status:404}) },
    };
    if (path.startsWith('/api/')) {
      try { return await smoke(); }
      catch { return Response.json({error:'Fixture failed'},{status:503,headers:{'Cache-Control':'no-store'}}); }
    }
    return worker.fetch(request,env,{});
  }
};

