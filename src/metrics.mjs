import {publicRooms} from './party.mjs';
import { timingSafeEqual } from 'node:crypto';

const cutoff=Date.parse('2026-12-16T04:40:00Z');
const closes=Date.parse('2026-12-16T06:00:00Z');
const feedbackTable="CREATE TABLE IF NOT EXISTS board_feedback (slot TEXT PRIMARY KEY, ticket TEXT UNIQUE, message TEXT, sent INTEGER)";
const cleaned=new WeakSet();
const initialized=new WeakSet();
async function invite(db,visitor){
  if(!initialized.has(db)){
    await db.prepare(feedbackTable).run();
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO board_feedback(slot) VALUES ('snapshot')"),
      db.prepare(`INSERT OR IGNORE INTO board_feedback(slot,ticket)
        SELECT visitor,lower(hex(randomblob(24))) FROM live_play
        WHERE changes()=1 AND seen>unixepoch()-50 AND mode IN ('Daily','Historical','Practice','Multiplayer','Party','Results','Paused')
        ORDER BY seen DESC LIMIT 3`)]);
    initialized.add(db);
  }
  return (await db.prepare("SELECT ticket FROM board_feedback WHERE slot=? AND message IS NULL").bind(visitor).first())?.ticket;
}
const valid = /^(?:Page:(?:Home|Party|Multiplayer|About|Privacy)|Screen:(?:Small|Medium|Large)|Visit:(?:First|Same day|Next day|Within week|Later)|Load:(?:Fast|Moderate|Slow)|Active:(?:30s|2m|5m|10m|20m)|Problem:(?:Script|Promise|API|Offline)|Feature:(?:Guide|Copied|Logbook|Wardrobe|Review|Posted|Rejected|Correction|Confirmed|Timeout|Resume|Menu|Pause|Settings)|(?:Started|Completed):(?:daily|practice|historical)|Round:[1-7]|Tier:(?:miss|plankton|tooclever|rare|deepcut|evil|krillion|other|schooler)|Score:[0-7]00|Time:(?:0-5s|5-10s|10-20s|20s\+)|(?:Party|Multiplayer):(?:Entered|Finished|Playing|Lobby|Rated|Public|[1-9][0-9]? players))$/;
const schema = 'CREATE TABLE IF NOT EXISTS site_totals(day TEXT, metric TEXT, n INTEGER NOT NULL, PRIMARY KEY(day,metric)) WITHOUT ROWID';
export const presence = 'CREATE TABLE IF NOT EXISTS live_play (visitor TEXT PRIMARY KEY, mode TEXT NOT NULL, room TEXT NOT NULL, seen INTEGER NOT NULL) WITHOUT ROWID';
const purge = "DELETE FROM live_play WHERE seen<=unixepoch()-50";
const solo = ['Daily','Historical','Practice','Browsing','Results','Paused'];
const shared = ['Party','Multiplayer','Party lobby','Multiplayer lobby'];

const ready=new WeakMap();
export function ensurePresence(db){
  if(!ready.has(db))ready.set(db,(async()=>{
    await db.prepare(presence).run();
    await db.prepare('CREATE INDEX IF NOT EXISTS live_expiry ON live_play(seen)').run();
  })().catch(error=>{ready.delete(db);throw error}));
  return ready.get(db);
}
const reporting=new WeakMap();
async function ensureReports(db){
  const day=Math.floor(Date.now()/86400000);
  if(reporting.get(db)?.day!==day){
    const init=Promise.resolve().then(()=>db.batch([
      db.prepare(schema),
      db.prepare("CREATE TABLE IF NOT EXISTS metric_receipts (batch TEXT PRIMARY KEY,created INTEGER NOT NULL) WITHOUT ROWID"),
      db.prepare("DELETE FROM metric_receipts WHERE created<unixepoch()-86400"),
      db.prepare("DELETE FROM site_totals WHERE day<date('now','-89 days')")
    ])).catch(error=>{reporting.delete(db);throw error});
    reporting.set(db,{day,init});
  }
  return reporting.get(db).init;
}
async function live(db){
  await ensurePresence(db);
  await db.prepare(purge).run();
  const {results}=await db.prepare("SELECT mode, count(*) AS n FROM live_play WHERE seen>unixepoch()-50 GROUP BY mode,room ORDER BY mode,n DESC").all();
  return results;
}
export async function metrics(req, db, key) {
  const reply = (status, value=null) => Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
  if(req.method==='GET'){
    const token = Buffer.from(req.headers.get('authorization')||'');
    const expected = Buffer.from('Bearer '+key);
    if(!key || token.length!==expected.length || !timingSafeEqual(token,expected)) return reply(401);
    const params=new URL(req.url).searchParams;
    if(params.has('feedback')){
      await db.prepare(feedbackTable).run();
      if(Date.now()>=closes&&!cleaned.has(db)){
        await db.prepare("UPDATE board_feedback SET slot=lower(hex(randomblob(16))),ticket=NULL WHERE ticket IS NOT NULL AND unixepoch()>=?").bind(closes/1000).run();
        cleaned.add(db);
      }
      return reply(200,(await db.prepare("SELECT message,sent FROM board_feedback WHERE sent IS NOT NULL ORDER BY sent DESC").all()).results);
    }
    if(params.has('live')){
      if(!params.has('directory'))return reply(200,await live(db));
      const [activity,directory]=await Promise.allSettled([live(db),publicRooms(db)]);
      return reply(200,{activity:activity.value??null,directory:directory.value??null});
    }
    await ensureReports(db);
    return reply(200,(await db.prepare("SELECT day,metric,n FROM site_totals WHERE day>=date('now','-89 days') ORDER BY day DESC, metric").all()).results);
  }
  if(req.method!=='POST'||req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.get('content-type')!=='application/json'||Number(req.headers.get('content-length'))>1500) return reply(403);
  const body=await req.text();
  if(body.length>1500)return reply(413);
  let events;
  try{events=JSON.parse(body)}catch{return reply(400)}
  if(new URL(req.url).searchParams.has('feedback')){
    if(Date.now()>=closes)return reply(410);
    const message=events?.message;
    if(typeof message!=='string'||!message.trim()||message.length>300||typeof events.ticket!=='string'||!/^[a-f0-9]{48}$/.test(events.ticket))return reply(400);
    await db.prepare(feedbackTable).run();
    const row=await db.prepare("UPDATE board_feedback SET message=?,sent=unixepoch(),ticket=NULL,slot=lower(hex(randomblob(16))) WHERE ticket=? AND message IS NULL RETURNING sent").bind(message.trim(),events.ticket).first();
    return reply(row?200:403);
  }
  if(events && !Array.isArray(events)){
    const {visitor,mode,room}=events;
    if(typeof visitor!=='string'||!/^[a-f0-9]{32}$/.test(visitor)||Object.keys(events).length!==3||
      !(solo.includes(mode)&&room===''||shared.includes(mode)&&typeof room==='string'&&/^[a-f0-9]{32}$/.test(room)))return reply(400);
    await ensurePresence(db);
    const ticket=Date.now()<cutoff?await invite(db,visitor).catch(()=>null):null;
    await db.batch([db.prepare(purge),
      db.prepare('INSERT OR REPLACE INTO live_play(visitor,mode,room,seen) VALUES(?,?,?,unixepoch())').bind(visitor,mode,room)]);
    return reply(200,ticket?{ticket}:null);
  }
  if(!Array.isArray(events)||!events.length||events.length>32||!events.every(x=>typeof x==='string' && valid.test(x))) return reply(400);
  const batch=req.headers.get('X-Event-Batch');
  if(batch!==null&&!/^[a-f0-9]{32}$/.test(batch))return reply(400);
  await ensureReports(db);
  // changes() refers to the receipt insert on the same transaction/connection.
  // A replay adds zero rows, while repeated events in one batch keep their count.
  const totals=db.prepare(`INSERT INTO site_totals(day,metric,n)
    SELECT date('now'),value,COUNT(*) FROM json_each(?)
    WHERE ${batch?'changes()=1':'1'} GROUP BY value
    ON CONFLICT(day,metric) DO UPDATE SET n=n+excluded.n`).bind(JSON.stringify(events));
  if(batch)await db.batch([
    db.prepare('INSERT OR IGNORE INTO metric_receipts(batch,created) VALUES(?,unixepoch())').bind(batch),totals
  ]);
  else await totals.run();
  return reply(200);
}
