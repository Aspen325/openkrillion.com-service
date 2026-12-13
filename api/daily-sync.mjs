// Only this repository's main-branch workflow can submit today's review.
// Tokens never leave the request. The response contains no export or SQL data.
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {gunzipSync} from 'node:zlib';
import {createTursoDatabase} from '../src/vercel-db.mjs';
import {etDate} from '../public/rules.mjs';
import {validateDaily,stageDaily} from '../scripts/publish-daily.mjs';
import {checkSource} from '../scripts/verify-source.mjs';
import {initCache,loadExport,storeExport,claimAttempt} from '../scripts/daily-export-cache.mjs';

const issuer='https://token.actions.githubusercontent.com';
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'));
const repo='Aspen325/openkrillion.com-service',ref='refs/heads/main';
const audience='https://openkrillion-brown.vercel.app/api/daily-sync';
export async function authenticate(token,sha,key=keys){
 const {payload:p}=await jwtVerify(token,key,{issuer,audience,algorithms:['RS256'],maxTokenAge:'5m',requiredClaims:['exp','iat','nbf']});
 if(!sha||p.sha!==sha||p.repository!==repo||p.repository_id!=='1487312687'||
    p.repository_owner_id!=='199966068'||p.ref!==ref||p.workflow_ref!==repo+'/.github/workflows/daily-sync.yml@'+ref||
    !['push','schedule','workflow_dispatch'].includes(p.event_name)||p.runner_environment!=='github-hosted')
    throw Error('Untrusted workflow');
}
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function sync(db,operation,date,body,check=checkSource){
 if(date!==etDate())throw Error('Wrong day');
 await initCache(db);
 if(operation==='begin'){
  if(await db.prepare('SELECT 1 AS ok FROM puzzles WHERE date=?').bind('live:'+date).first())return {status:'published',date};
  if(await loadExport(db,date))return {status:'cached',date};
  await claimAttempt(db,date);
  return {status:'collect',date};
 }
 if(operation==='store'){
  const payload=gunzipSync(body,{maxOutputLength:128*1024*1024});
  const newline=payload.indexOf(10);
  if(newline<1||newline>32768)throw Error('Invalid manifest');
  const manifest=payload.subarray(0,newline).toString('utf8'),meta=JSON.parse(manifest);
  const bytes=payload.subarray(newline+1);
  validateDaily(bytes,meta,meta.prepared,date);
  await storeExport(db,date,bytes,manifest);
  return {status:'cached',date};
 }
 if(operation!=='publish')throw Error('Invalid operation');
 const {raw,manifest}=await loadExport(db,date),meta=JSON.parse(manifest);
 const e=validateDaily(raw,meta,meta.prepared,date);
 await check(e);
 return {...await stageDaily(db,e),displayedCounts:meta.round_counts};
}
export default {
 async fetch(req){
  if(process.env.VERCEL_ENV!=='production'||req.method!=='POST')return reply({},404);
  try{await authenticate(req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1],process.env.VERCEL_GIT_COMMIT_SHA)}
  catch{return reply({},403)}
  try{
   const db=createTursoDatabase({url:process.env.TURSO_DATABASE_URL,token:process.env.TURSO_AUTH_TOKEN});
   const q=new URL(req.url).searchParams;
   return reply(await sync(db,q.get('op'),q.get('date'),Buffer.from(await req.arrayBuffer())));
  }catch{return reply({error:'Sync failed'},503)}
 }
};
