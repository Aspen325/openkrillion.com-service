// Durable private Turso export cache for ephemeral hosted runners.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {etDate} from '../public/rules.mjs';
import {createTursoDatabase} from '../src/vercel-db.mjs';
import {readDaily} from './publish-daily.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const ensure=(condition,message)=>{if(!condition)throw Error(message)};
const chunkSize=32768;
export async function initCache(db){
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS daily_sync_exports (date TEXT PRIMARY KEY,digest TEXT NOT NULL,manifest TEXT NOT NULL,chunks INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS daily_sync_export_chunks (date TEXT NOT NULL,digest TEXT NOT NULL,idx INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(date,digest,idx)) WITHOUT ROWID'),
  db.prepare('CREATE TABLE IF NOT EXISTS daily_sync_attempts (date TEXT PRIMARY KEY,n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 3))')
 ]);
}
async function chunks(db,date,digest,count){
 ensure(Number.isInteger(count)&&count>0&&count<=10000,'Invalid export chunk count');
 const data=[];
 for(let i=0;i<count;i+=16){
  const page=(await db.prepare('SELECT idx,payload FROM daily_sync_export_chunks WHERE date=? AND digest=? AND idx>=? AND idx<? ORDER BY idx').bind(date,digest,i,Math.min(i+16,count)).all()).results;
  ensure(page.length===Math.min(16,count-i)&&page.every((r,j)=>r.idx===i+j),'Incomplete private export');
  data.push(...page.map(r=>r.payload));
 }
 const b=gunzipSync(Buffer.from(data.join(''),'base64'),{maxOutputLength:256*1024*1024});
 ensure(sha(b)===digest,'Private export digest mismatch');
 return b;
}
export async function loadExport(db,date){
 const row=await db.prepare('SELECT digest,manifest,chunks FROM daily_sync_exports WHERE date=?').bind(date).first();
 if(!row)return null;
 const raw=await chunks(db,date,row.digest,row.chunks),meta=JSON.parse(row.manifest);
 ensure(meta.date===date&&meta.sha256===row.digest,'Private manifest mismatch');
 return {raw,manifest:row.manifest};
}
export async function storeExport(db,date,raw,manifest){
 const meta=JSON.parse(manifest),digest=sha(raw);
 ensure(meta.date===date&&meta.sha256===digest,'Private export manifest mismatch');
 const previous=await loadExport(db,date);
 if(previous){ensure(sha(previous.raw)===digest,'A different private export already exists');return;}
 const payload=gzipSync(raw).toString('base64'),parts=[];
 for(let i=0;i<payload.length;i+=chunkSize)parts.push(payload.slice(i,i+chunkSize));
 for(let i=0;i<parts.length;i+=8){
  await db.batch(parts.slice(i,i+8).map((part,j)=>db.prepare('INSERT OR IGNORE INTO daily_sync_export_chunks(date,digest,idx,payload) VALUES(?,?,?,?)').bind(date,digest,i+j,part)));
 }
 await chunks(db,date,digest,parts.length);
 await db.prepare('INSERT OR IGNORE INTO daily_sync_exports(date,digest,manifest,chunks) VALUES(?,?,?,?)').bind(date,digest,manifest,parts.length).run();
 const saved=await loadExport(db,date);
 ensure(saved&&sha(saved.raw)===digest,'Private export publication conflict');
}
export async function claimAttempt(db,date){
 const published=await db.prepare('SELECT 1 AS ok FROM puzzles WHERE date=?').bind('live:'+date).first();
 ensure(!published,'Edition already published without a cached export');
 const row=await db.prepare('INSERT INTO daily_sync_attempts(date,n) VALUES(?,1) ON CONFLICT(date) DO UPDATE SET n=n+1 WHERE n<3 RETURNING n').bind(date).first();
 ensure(row,'Daily guest attempt limit reached');
 return row.n;
}
async function main(){
 ensure(process.env.OK_DAILY_SYNC_AUTHORIZED==='true'&&process.env.OK_DAILY_PUBLISH==='true'&&process.env.OK_DAILY_RIGHTS_REFERENCE?.trim(),'Authorization missing');
 const [mode,date,a,b]=process.argv.slice(2);
 ensure(date===etDate(),'Source date is not today');
 const db=createTursoDatabase({url:process.env.TURSO_DATABASE_URL,token:process.env.TURSO_AUTH_TOKEN});
 await initCache(db);
 if(mode==='restore'){
  const value=await loadExport(db,date);
  if(!value){await claimAttempt(db,date);console.log('collect');return}
  await writeFile(join(a,date+'.jsonl'),value.raw,{mode:0o600,flag:'wx'});
  await writeFile(join(a,date+'.manifest.json'),value.manifest,{mode:0o600,flag:'wx'});
  console.log('restored');return;
 }
 if(mode==='store'){
  await readDaily(a,b,date);
  await storeExport(db,date,await readFile(a),await readFile(a.replace(/\.jsonl$/,'.manifest.json'),'utf8'));
  console.log('stored');return;
 }
 throw Error('Unknown cache command');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Private export cache operation failed.');process.exitCode=1});
