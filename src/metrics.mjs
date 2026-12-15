import { timingSafeEqual } from 'node:crypto';

const valid = /^(?:Page:(?:Home|Party|Multiplayer|About|Privacy)|Screen:(?:Small|Medium|Large)|Visit:(?:First|Same day|Next day|Within week|Later)|Load:(?:Fast|Moderate|Slow)|Active:(?:30s|2m|5m|10m|20m)|Problem:(?:Script|Promise|API|Offline)|Feature:(?:Guide|Copied|Logbook|Wardrobe|Review|Posted|Rejected|Correction|Confirmed|Timeout|Resume|Menu|Pause|Settings)|(?:Started|Completed):(?:daily|practice|historical)|Round:[1-7]|Tier:(?:miss|plankton|tooclever|rare|deepcut|evil|krillion|other|schooler)|Score:[0-7]00|Time:(?:0-5s|5-10s|10-20s|20s\+)|(?:Party|Multiplayer):(?:Entered|Finished|Playing|Lobby|Rated|Public|[1-9][0-9]? players))$/;
const schema = 'CREATE TABLE IF NOT EXISTS site_totals(day TEXT, metric TEXT, n INTEGER NOT NULL, PRIMARY KEY(day,metric)) WITHOUT ROWID';
export async function metrics(req, db, key) {
  const reply = (status, value=null) => Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
  if(req.method==='GET'){
    const token = Buffer.from(req.headers.get('authorization')||'');
    const expected = Buffer.from('Bearer '+key);
    if(!key || token.length!==expected.length || !timingSafeEqual(token,expected)) return reply(401);
    await db.prepare(schema).run();
    return reply(200,(await db.prepare("SELECT day,metric,n FROM site_totals WHERE day>=date('now','-89 days') ORDER BY day DESC, metric").all()).results);
  }
  if(req.method!=='POST'||req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.get('content-type')!=='application/json'||Number(req.headers.get('content-length')||9999)>1500) return reply(403);
  const events=await req.json().catch(()=>null);
  if(!Array.isArray(events)||!events.length||events.length>32||!events.every(x=>typeof x==='string' && valid.test(x))) return reply(400);
  await db.batch([db.prepare(schema),db.prepare("DELETE FROM site_totals WHERE day<date('now','-89 days')"),
    db.prepare("INSERT INTO site_totals(day,metric,n) VALUES "+events.map(()=>"(date('now'),?,1)").join(',')+" ON CONFLICT(day,metric) DO UPDATE SET n=n+1").bind(...events)]);
  return reply(200);
}
