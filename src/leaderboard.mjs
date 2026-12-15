import { dates, hasEdition } from './historical.mjs';

const size = 10;
const validDate = date => typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;

export async function listScores(db, page, today) {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(page * size)) {
    return {error:'Invalid leaderboard page.'};
  }
  const {results} = await db.prepare(
    'SELECT id,name,score,mode,edition FROM leaderboard ORDER BY score DESC,id ASC LIMIT ? OFFSET ?'
  ).bind(size+1, page*size).all();
  return {entries:results.slice(0,size), more:results.length>size, offset:page*size, today,
    ...(page===0 ? {editions:dates} : {})};
}

export async function addScore(db, {name, score, mode, edition}, today) {
  if (typeof name !== 'string' || /[\p{Cc}\p{Cf}]/u.test(name)) return {error:'Enter a name or nickname.'};
  name = name.normalize('NFC').trim().replace(/\s+/gu,' ');
  if (!/[\p{L}\p{N}]/u.test(name) || [...name].length>20) {
    return {error:'Use 1–20 characters with at least one letter or number.'};
  }
  if (!Number.isInteger(score) || score<0 || score>700) return {error:'Enter a whole score from 0 to 700.'};
  if (mode === 'historical') {
    if (!hasEdition(edition)) return {error:'Choose a historical edition from the archive.'};
  } else if (mode !== 'daily' || !validDate(edition) || edition<dates[0] || edition>today) {
    return {error:'Choose a valid Daily Dive date through today.'};
  }
  // Submissions are voluntary. Never copy a player ID, run or answer into the public board.
  const row = await db.prepare(
    'INSERT INTO leaderboard(name,score,mode,edition) VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING id'
  ).bind(name,score,mode,edition).first();
  if (!row) return {error:'That score is already on the board for this name and edition.', duplicate:true};
  const {ahead} = await db.prepare(
    'SELECT count(*) AS ahead FROM leaderboard WHERE score>? OR (score=? AND id<?)'
  ).bind(score,score,row.id).first();
  return {id:row.id, rank:ahead+1, page:Math.floor(ahead/size)};
}
