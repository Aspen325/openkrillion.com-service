import {dates,chooseEdition} from './historical.mjs';

// Regular runs already persist. Multiplayer rooms expire, so retain only the
// last time each browser played each edition, without room names or chat.
const ready=new WeakMap();
async function init(db){
 if(!ready.has(db))ready.set(db,(async()=>{
  await db.prepare('CREATE INDEX IF NOT EXISTS player_runs ON runs(player,created_at)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dive_history(player TEXT,edition TEXT,seen INTEGER,PRIMARY KEY(player,edition)) WITHOUT ROWID').run();
 })().catch(e=>{ready.delete(db);throw e}));
 return ready.get(db);
}
export async function rememberGroup(db,players,edition){
 if(!edition||!players.length)return;
 try{
  await init(db);
  await db.prepare(`INSERT INTO dive_history(player,edition,seen)
    SELECT value,?,? FROM json_each(?) WHERE true
    ON CONFLICT(player,edition) DO UPDATE SET seen=max(seen,excluded.seen)`)
   .bind(edition,Date.now(),JSON.stringify(players)).run();
 }catch{console.warn('Could not save group dive history')}
}

export function pickDive(pool,history,random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296){
 const byPlayer=new Map(),seen=new Map();
 for(const {player,edition,played} of history){
  if(!pool.includes(edition))continue;
  if(!byPlayer.has(player))byPlayer.set(player,new Map());
  const list=byPlayer.get(player);
  list.set(edition,Math.max(list.get(edition)||0,played));
  seen.set(edition,Math.max(seen.get(edition)||0,played));
 }
 const recent=new Set();
 for(const list of byPlayer.values()){
  const sorted=[...list].sort((a,b)=>b[1]-a[1]);
  for(const [date] of sorted.slice(0,Math.min(20,pool.length-1)))recent.add(date);
 }
 let choices=pool.filter(d=>!recent.has(d));
 // If a large group covers the archive, use its least recently played quarter.
 if(!choices.length)choices=[...pool].sort((a,b)=>seen.get(a)-seen.get(b)).slice(0,Math.ceil(pool.length/4));
 const fresh=choices.filter(d=>!seen.has(d));
 if(fresh.length&&random()<.95)choices=fresh;
 return choices[Math.floor(random()*choices.length)];
}

export async function randomDive(db,players,excluded=[]){
 const ids=JSON.stringify(players.filter(Boolean));
 if(ids==='[]')return chooseEdition('random',excluded);
 try{
  await init(db);
  const {results}=await db.prepare(`SELECT player,edition,max(played) played FROM (
   SELECT r.player,CASE WHEN r.date LIKE 'archive:%' THEN substr(r.date,9)
    ELSE coalesce(json_extract(p.content,'$.originalDate'),replace(r.date,'live:','')) END edition,r.created_at played
   FROM runs r LEFT JOIN puzzles p ON p.date=r.date WHERE r.player IN (SELECT value FROM json_each(?))
   UNION ALL SELECT player,edition,seen FROM dive_history WHERE player IN (SELECT value FROM json_each(?))
  ) GROUP BY player,edition`).bind(ids,ids).all();
  const pool=dates.filter(d=>!excluded.includes(d));
  return pickDive(pool.length?pool:dates,results);
 }catch{console.warn('Could not load dive history');return chooseEdition('random',excluded)}
}
