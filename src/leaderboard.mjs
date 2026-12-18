const size = 10;
export const shameThreshold = 600;
const scoreFilter = shame => shame ? 's.score >= ?' : 's.score < ?';

// Compare the original seven-question edition, including a daily that used
// an archived puzzle. A resumed daily is still the same run. Practicing it
// before finishing disqualifies it, but playing again later does not.
const edition=alias=>`coalesce((SELECT json_extract(content,'$.originalDate') FROM puzzles WHERE date=${alias}.date),
  replace(replace(${alias}.date,'live:',''),'archive:',''))`;
export const eligible=`r.mode='daily' AND r.date NOT LIKE 'archive:%' AND r.completed=1 AND r.next_round=7
 AND NOT EXISTS (SELECT 1 FROM runs prev WHERE prev.player=r.player AND prev.id<>r.id
   AND (prev.created_at<r.created_at OR (prev.created_at=r.created_at AND prev.rowid<r.rowid)
     OR (prev.mode='practice' AND prev.created_at<(SELECT max(created_at) FROM answers WHERE run_id=r.id)))
   AND ${edition('prev')}=${edition('r')})`;

// Both the public list and the results screen use the server's run key.
export function editionFor(run) {
  if (run.date.startsWith('archive:')) return {mode:'historical',edition:run.date.slice(8)};
  return {mode:run.mode,edition:run.date.replace(/^live:/,'')};
}

export async function listScores(db, page, shame=false) {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(page * size)) {
    return {error:'Invalid leaderboard page.'};
  }
  const {results} = await db.prepare(`
    SELECT s.id,s.name,s.score,r.date,r.mode
    FROM verified_scores s JOIN runs r ON r.id=s.run_id
    WHERE ${scoreFilter(shame)} AND ${eligible}
    ORDER BY s.score DESC,s.id ASC LIMIT ? OFFSET ?
  `).bind(shameThreshold,size+1,page*size).all();
  const entries = results.slice(0,size).map(({id,name,score,date,mode}) =>
    ({id,name,score,...editionFor({date,mode})}));
  return {entries, more:results.length>size, offset:page*size};
}

export async function addScore(db, data, player) {
  if (!player) return {error:'Use the browser where you finished the dive.',status:403};
  let {name,runId} = data;
  if (Object.keys(data).some(key=>key!=='name' && key!=='runId') ||
      typeof runId!=='string' || !/^[a-f0-9-]{36}$/.test(runId)) {
    return {error:'Post your score from a completed dive.',status:400};
  }
  if (typeof name !== 'string' || /[\p{Cc}\p{Cf}]/u.test(name)) return {error:'Enter a name or nickname.',status:400};
  name = name.normalize('NFC').trim().replace(/\s+/gu,' ');
  if (!/[\p{L}\p{N}]/u.test(name) || [...name].length>20) {
    return {error:'Use 1–20 characters with at least one letter or number.',status:400};
  }

  // Validate ownership and completion, total the seven saved rounds, and claim
  // the run in one statement. The unique key also covers simultaneous posts.
  const row = await db.prepare(`
    INSERT INTO verified_scores(run_id,name,score)
    SELECT r.id,?,SUM(a.score)
    FROM runs r JOIN answers a ON a.run_id=r.id
    WHERE r.id=? AND r.player=? AND ${eligible}
    GROUP BY r.id
    HAVING COUNT(*)=7 AND COUNT(DISTINCT CASE WHEN a.round IN (0,1,2,3,4,5,6) THEN a.round END)=7
    ON CONFLICT(run_id) DO NOTHING RETURNING id,score
  `).bind(name,runId,player).first();
  if (!row) {
    const posted = await db.prepare(`
      SELECT s.id FROM verified_scores s JOIN runs r ON r.id=s.run_id
      WHERE r.id=? AND r.player=?
    `).bind(runId,player).first();
    return posted ? {error:'This dive is already on the leaderboard.',status:409}
      : {error:'Only a completed first Daily Dive attempt without practice can be posted.',status:403};
  }
  const shame = row.score >= shameThreshold;
  const {ahead} = await db.prepare(
    `SELECT count(*) AS ahead FROM verified_scores s JOIN runs r ON r.id=s.run_id
      WHERE ${scoreFilter(shame)} AND (s.score>? OR (s.score=? AND s.id<?)) AND ${eligible}`
  ).bind(shameThreshold,row.score,row.score,row.id).first();
  return {id:row.id, shame, rank:shame ? null : ahead+1, page:Math.floor(ahead/size)};
}
