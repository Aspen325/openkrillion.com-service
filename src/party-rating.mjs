// Rating ledger is append-only and idempotent per match and player.
export const INITIAL_RATING=1000,K=32;
export const ratingBand=rating=>Math.floor(rating/200);
export async function ratingFor(db,id){
 const r=await db.prepare('SELECT COALESCE(SUM(delta),0) AS delta,COUNT(*) AS games,COALESCE(SUM(CASE WHEN placement=1 THEN 1 ELSE 0 END),0) AS wins FROM party_rating_results WHERE player=?').bind(id||'').first();
 return {rating:INITIAL_RATING+Number(r.delta),games:Number(r.games),wins:Number(r.wins)};
}
export function ratingResults(s){
 if(!s.rated||s.phase!=='finished')return [];
 const winner=s.players.findIndex(p=>p.hearts>0),order=[winner,...s.eliminated.slice().reverse()];
 if(order.length!==s.players.length||new Set(order).size!==order.length||winner<0)return [];
 return s.players.map((p,i)=>{
  let change=0;const placement=order.indexOf(i)+1;
  for(let j=0;j<s.players.length;j++)if(j!==i){
   const q=s.players[j],expected=1/(1+10**((q.rating-p.rating)/400));
   change+=(placement<order.indexOf(j)+1?1:0)-expected;
  }
  return {player:p.id,placement,delta:Math.round(K*change/(s.players.length-1))};
 });
}
export async function settleRatings(db,s,now){
 const results=ratingResults(s);if(!results.length)return;
 await db.batch(results.map(r=>db.prepare('INSERT OR IGNORE INTO party_rating_results(match_id,player,delta,placement,played_at) VALUES(?,?,?,?,?)').bind(s.matchId,r.player,r.delta,r.placement,now)));
}
