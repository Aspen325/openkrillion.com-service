import { normalize,matchAnswer,answerKeys,activityKeys,createMatcher } from '../public/rules.mjs';
import { historicalMatch,historicalReview } from './historical.mjs';

// Only metadata is stored in puzzle and room snapshots. Large answer lists stay in SQL.
export async function resolveAnswer(db,puzzle,round,raw){
  if(puzzle.remoteArchive)return historicalMatch(puzzle,round,raw);
  if(!puzzle.archiveId)return matchAnswer(raw,puzzle.prompts[round].answers);
  const key=normalize(raw);
  if(!key||key.length>256)return null;
  const match=await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key=?').bind(puzzle.archiveId,round,key).first();
  if(match)return {...match,correction:false};
  // Lookup inflections by index before the length-limited typo scan.
  const activities=activityKeys(raw);
  const keys=[...new Set([...answerKeys(raw),...activities])];
  const equivalents=(await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key IN ('+keys.map(()=>'?').join(',')+')').bind(puzzle.archiveId,round,...keys).all()).results;
  if(equivalents.length)return matchAnswer(raw,equivalents,activities);
  const matcher=createMatcher(raw,activities);
  const {length,allowance}=matcher;
  if(!allowance)return null;
  const aliases=matcher.aliasKeys();
  if(aliases.length){
    const rows=(await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key IN ('+aliases.map(()=>'?').join(',')+')').bind(puzzle.archiveId,round,...aliases).all()).results;
    for(const row of rows)matcher.consider(row);
  }
  // Include an optional leading "The" and keep ties across page boundaries.
  let cursor='';
  for(;;){
    const rows=(await db.prepare('SELECT answer_key,answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key>? AND length(answer_key) BETWEEN ? AND ? ORDER BY answer_key LIMIT 1000').bind(puzzle.archiveId,round,cursor,length-allowance,length+allowance+3).all()).results;
    for(const row of rows)matcher.consider(row);
    if(rows.length<1000)break;
    cursor=rows.at(-1).answer_key;
  }
  return matcher.result();
}
export async function reviewPage(db,puzzle,round,offset=0,query=''){
  if(puzzle.remoteArchive)return historicalReview(puzzle,round,offset,query);
  const take=100;
  const key=normalize(query).slice(0,128);
  const args=[puzzle.archiveId,round];
  const where='edition=? AND round=?'+(key?' AND instr(answer_key,?)>0':'');
  if(key)args.push(key);
  const result=await db.prepare('SELECT answer,tier,score FROM archive_answers WHERE '+where+' ORDER BY score DESC,answer_key LIMIT ? OFFSET ?').bind(...args,take+1,offset).all();
  return {answers:result.results.slice(0,take),nextOffset:result.results.length>take?offset+take:null};
}
