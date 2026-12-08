import { normalize,matchAnswer } from '../public/rules.mjs';
import { historicalMatch,historicalReview } from './historical.mjs';

// Only metadata is stored in puzzle and room snapshots. Large answer lists stay in SQL.
export async function resolveAnswer(db,puzzle,round,raw){
  if(puzzle.remoteArchive)return historicalMatch(puzzle,round,raw);
  if(!puzzle.archiveId)return matchAnswer(raw,puzzle.prompts[round].answers);
  const key=normalize(raw);
  if(!key||key.length>256)return null;
  const match=await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key=?').bind(puzzle.archiveId,round,key).first();
  return match?{...match,correction:false}:null;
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
