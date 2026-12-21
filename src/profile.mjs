import {eligible} from './leaderboard.mjs';
import {dates} from './historical.mjs';
import {awards,groups,ranks,diveXP,evaluate} from './achievements.mjs';

const originals=new Set(dates.filter(d=>d<='2026-11-30'));
export const buddies=['krill','rare','schooler','deepcut','krill-gold','evil','plankton','puffer','tooclever','orb'];
export const supportsProfiles=db=>db.supportsProfiles||typeof db.exec==='function';
const empty={title:'',pins:[]};
const brief=({id,name,rarity})=>({id,name,rarity});
const byId=new Map(awards.map(a=>[a.id,a]));
export function publicMedals(value){
 if(!value)return undefined;
 const {title='',pins=[]}=JSON.parse(value);
 return {title:byId.get(title)?.name||'',pins:pins.map(id=>byId.get(id)).filter(Boolean).map(brief)};
}

// Rebuild progress from completed dives, including pre-update games. No
// mutating XP endpoint, so retries and multiple tabs cannot double credit.
const runsSQL=`SELECT r.id,r.mode,coalesce((SELECT json_extract(content,'$.originalDate') FROM puzzles WHERE date=r.date),
  replace(replace(r.date,'archive:',''),'live:','')) edition,
  (${eligible}) ranked,max(a.created_at) finished,
  json_group_array(json_array(a.round,a.answer,a.score,t.ms,t.corrected,t.buddy,t.poked)) rounds
  FROM runs r JOIN answers a ON a.run_id=r.id
  LEFT JOIN profile_rounds t ON t.run=r.id AND t.round=a.round
  WHERE r.player=? AND r.completed=1 AND r.next_round=7
  GROUP BY r.id HAVING count(*)=7`;

export async function profile(db,player,run=null,edit=null){
 const events=[];
 let prefs=empty,secret=false;
 if(player){
  const [solo,matches,settings]=await Promise.all([
   db.prepare(runsSQL).bind(player).all(),
   db.prepare('SELECT game,finished,details FROM profile_matches WHERE player=?').bind(player).all(),
   db.prepare('SELECT cosmetics,discovered FROM diver_profiles WHERE player=?').bind(player).first()
  ]);
  for(const row of solo.results){
   const rounds=JSON.parse(row.rounds).sort((a,b)=>a[0]-b[0]);
   events.push({...row,original:originals.has(row.edition),buddy:rounds[6][5],poked:rounds.some(r=>r[6]),
    rounds:rounds.map(([,answer,score,ms,corrected])=>({answer,score,ms,corrected}))});
  }
  for(const row of matches.results)events.push({mode:'multi',id:row.game,finished:row.finished,...JSON.parse(row.details)});
  events.sort((a,b)=>a.finished-b.finished||a.id.localeCompare(b.id));
  if(settings){prefs={...empty,...JSON.parse(settings.cosmetics)};secret=settings.discovered}
 }
 const report=evaluate(events,secret,run);
 if(edit){
  if(typeof edit.code==='string'){
   if(!['cbass','choade 3000'].includes(edit.code.trim().toLowerCase()))return {error:'Unknown code. Watch the homepage banner.'};
   const when=secret||Date.now();
   await db.prepare("INSERT INTO diver_profiles(player,discovered) VALUES(?,?) ON CONFLICT(player) DO UPDATE SET discovered=excluded.discovered WHERE discovered=0").bind(player,when).run();
   Object.assign(report,evaluate(events,when,run));
  }else{
   const {title,pins}=edit;
   if(!Array.isArray(pins)||pins.length>3||new Set(pins).size!==pins.length||
      (title!==''&&!report.unlocked.includes(title))||pins.some(id=>!report.unlocked.includes(id)))
    return {error:'Choose an earned title and up to three different badges.'};
   prefs={title,pins};
   await db.prepare('INSERT INTO diver_profiles(player,cosmetics) VALUES(?,?) ON CONFLICT(player) DO UPDATE SET cosmetics=excluded.cosmetics')
    .bind(player,JSON.stringify(prefs)).run();
  }
 }
 return {...report,groups,ranks,prefs,diveXP};
}

// Keep just match facts. No chat, names, answers or rival identifiers.
export function matchFacts(roster,scores,room,match){
 const players=roster.map(([,id])=>{
  const own=scores.filter(row=>row[0]===id);
  const total=own.reduce((s,r)=>s+r[2],0);
  return {id,own,total,before:total-(own.find(r=>r[1]===6)?.[2]||0)};
 }).filter(p=>p.total>0);
 if(players.length<2)return [];
 return players.map(p=>{
  const others=players.filter(q=>q!==p);
  const margin=p.total-Math.max(...others.map(q=>q.total));
  const matched=Math.max(...others.map(q=>p.own.filter(a=>a[4]&&q.own.some(b=>a[1]===b[1]&&a[4]===b[4])).length));
  return [p.id,JSON.stringify({room,match,matched,size:players.length,margin,won:margin>0,lost:margin<0,
    comeback:others.every(q=>p.before<q.before)})];
 });
}
const recorded=new WeakMap();
export async function saveMatch(db,room,decoded,finished){
 const key=room.code+'-'+room.created_at,match=decoded.puzzle.mpMatch||0,id=key+'-'+match;
 if(!recorded.has(db))recorded.set(db,new Map());
 const cache=recorded.get(db);
 if(!cache.has(id)){
  if(cache.size>=256)cache.delete(cache.keys().next().value);
  const rows=matchFacts(decoded.roster,decoded.scores,key,match);
  if(!rows.length)return;
  cache.set(id,db.prepare(`INSERT OR IGNORE INTO profile_matches(player,game,finished,details)
    SELECT json_extract(value,'$[0]'),?,?,json_extract(value,'$[1]') FROM json_each(?)`)
    .bind(id,finished,JSON.stringify(rows)).run().then(()=>true).catch(()=>{cache.delete(id);console.warn('Could not save match progress')}));
 }
 return cache.get(id);
}
