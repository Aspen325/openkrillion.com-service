import { promptAliases, promptCategorySuffixes } from './answer-aliases.mjs';
import { normalize,matchAnswer,answerKeys,activityKeys,createMatcher } from '../public/rules.mjs';
import { historicalMatch,historicalReview } from './historical.mjs';

// Keep hints separate from matches so a timer or confirmation can never score one.
export async function checkAnswer(db,puzzle,round,raw){
  let hint = null;
  const match = await resolveAnswer(db,puzzle,round,raw,()=>{
    hint = { rejected:true, checkSpelling:true, message:'Check your spelling.' };
  });
  return { match, hint };
}

// Only metadata is stored in puzzle and room snapshots. Large answer lists stay in SQL.
export async function resolveAnswer(db,puzzle,round,raw,onNearMiss){
  if(puzzle.remoteArchive)return historicalMatch(puzzle,round,raw,onNearMiss);
  const options={scoped:promptAliases(puzzle.prompts[round].text,raw),categorySuffixes:promptCategorySuffixes(puzzle.prompts[round].text),onNearMiss};
  if(!puzzle.archiveId)return matchAnswer(raw,puzzle.prompts[round].answers,undefined,options);
  const key=normalize(raw);
  if(!key||key.length>256)return null;
  const match=await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key=?').bind(puzzle.archiveId,round,key).first();
  if(match)return {...match,correction:false};
  // Lookup inflections by index before the length-limited typo scan.
  const activities=activityKeys(raw);
  const matcher=createMatcher(raw,activities,options);
  const {length,allowance}=matcher;
  const aliasKeys=allowance||options.scoped ? matcher.aliasKeys() : [];
  const keys=[...new Set([...answerKeys(raw),...activities,...aliasKeys,...matcher.completionKeys])];
  const indexed=(await db.prepare('SELECT answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key IN ('+keys.map(()=>'?').join(',')+')').bind(puzzle.archiveId,round,...keys).all()).results;
  for(const row of indexed)matcher.consider(row);
  if(!allowance||matcher.hasExactOrActivity())return matcher.result();
  // Include an optional leading "The" and keep ties across page boundaries.
  let cursor='';
  for(;;){
    const rows=(await db.prepare('SELECT answer_key,answer,tier FROM archive_answers WHERE edition=? AND round=? AND answer_key>? AND length(answer_key) BETWEEN ? AND ? ORDER BY answer_key LIMIT 1000').bind(puzzle.archiveId,round,cursor,length-allowance,length+allowance+3+matcher.completionLength).all()).results;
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
