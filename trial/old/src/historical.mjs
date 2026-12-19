import { promptAliases, promptCategorySuffixes } from '../../../src/answer-aliases.mjs';
import { ARCHIVE_REVISION,ARCHIVE_INDEX } from '../../../src/historical-index.mjs';
import { FIRST_META,FIRST_ANSWERS } from '../../../src/historical-first.mjs';
import { normalize,TIERS,matchAnswer } from '../public/rules.mjs';
export const dates=Object.keys(ARCHIVE_INDEX).sort();
export const archiveStart='2026-12-09';
const FIRST=dates[0],DAY=86400000,base='https://raw.githubusercontent.com/Microhx/krillion-answers/'+ARCHIVE_REVISION+'/data/daily/';
const credit='Krillion historical reveal data · Microhx/krillion-answers';
export const catalog=()=>dates.map(date=>({date,answers:ARCHIVE_INDEX[date].count}));
export const hasEdition=date=>typeof date==='string'&&Object.hasOwn(ARCHIVE_INDEX,date);
export function dailyEdition(date){
 const index=Math.floor((Date.parse(date)-Date.parse(archiveStart))/DAY);
 return Number.isFinite(index)&&index>=0?dates[index%dates.length]:null;
}
export function chooseEdition(value,excluded=[]){
 if(value==='random'){const available=dates.filter(date=>!excluded.includes(date));const pool=available.length?available:dates;return pool[crypto.getRandomValues(new Uint32Array(1))[0]%pool.length];}
 return hasEdition(value)?value:null;
}
const texts=new Map(),pending=new Map(),metaCache=new Map();
let textSize=0;
const CACHE_BYTES=12*1024*1024;
async function fetchText(path,max){
 const res=await fetch(base+path,{signal:AbortSignal.timeout(15000),redirect:'error',headers:{Accept:'text/plain'}});
 if(!res.ok)throw Error('Historical archive unavailable ('+res.status+')');
 const value=await res.text();
 if(value.length>max)throw Error('Historical archive file too large');
 return value;
}
async function getMeta(date){
 if(date===FIRST)return FIRST_META;
 if(metaCache.has(date))return metaCache.get(date);
 const key=date+'/meta.json';
 if(!pending.has(key))pending.set(key,loadMeta(date).finally(()=>pending.delete(key)));
 return pending.get(key);
}
async function loadMeta(date){
 const m=JSON.parse(await fetchText(date+'/meta.json',65536));
 if(m.game_id!==date||m.mode!=='daily'||m.prompts?.length!==7)throw Error('Invalid archive edition');
 metaCache.set(date,m);if(metaCache.size>32)metaCache.delete(metaCache.keys().next().value);
 return m;
}
export async function historicalPuzzle(originalDate,playDate=originalDate){
 if(!hasEdition(originalDate))throw Error('Historical edition unavailable');
 const m=await getMeta(originalDate),entry=ARCHIVE_INDEX[originalDate];
 const prompts=m.prompts.map((p,i)=>{
  if(p.round!==i+1||p.folder!==entry.files[i].folder||typeof p.prompt!=='string'||!p.prompt.trim()||!Number.isInteger(p.answers)||p.answers<1)throw Error('Invalid historical prompt');
  return {id:'p'+(i+1),text:p.prompt,folder:p.folder,answerCount:p.answers};
 });
 if(prompts.reduce((n,p)=>n+p.answerCount,0)!==entry.count)throw Error('Historical answer count mismatch');
 return {date:playDate,dayNumber:Math.floor((Date.parse(originalDate)-Date.parse('2026-07-16'))/DAY)+1,source:credit,archiveId:'remote:'+ARCHIVE_REVISION+':'+originalDate,remoteArchive:true,originalDate,prompts};
}
async function answerText(puzzle,round){
 const date=puzzle.originalDate,entry=ARCHIVE_INDEX[date],f=entry?.files?.[round];
 if(!f||puzzle.archiveId!=='remote:'+ARCHIVE_REVISION+':'+date||puzzle.prompts[round]?.folder!==f.folder)throw Error('Unrecognized archive reference');
 if(date===FIRST)return FIRST_ANSWERS[round];
 const key=date+'/'+f.folder+'/answers.txt';
 if(texts.has(key)){const t=texts.get(key);texts.delete(key);texts.set(key,t);return t;}
 if(!pending.has(key))pending.set(key,(async()=>{
  const t=await fetchText(key,Math.max(f.bytes,1024)+1024);
  const bytes=t.length*2;
  if(bytes<=CACHE_BYTES){while(textSize+bytes>CACHE_BYTES&&texts.size){const k=texts.keys().next().value;textSize-=texts.get(k).length*2;texts.delete(k);}texts.set(key,t);textSize+=bytes;}
  return t;
 })().finally(()=>pending.delete(key)));
 return pending.get(key);
}
const tierByScore=Object.fromEntries(Object.entries(TIERS).map(([tier,v])=>[v.score,tier]));
export function* parseArchive(text){
 for(const line of text.matchAll(/^(.+?) — (One in a Krillion|Deep Cut|Rare|Schooler|Too Clever|Plankton) \((100|85|60|30|15|10)\)\r?$/gm)){
  const answer=line[1],score=Number(line[3]),tier=tierByScore[score];
  if(TIERS[tier].name!==line[2])throw Error('Archive tier mismatch');
  yield {answer,tier,score};
 }
}
export async function historicalMatch(puzzle,round,input){
 const key=normalize(input);if(!key||key.length>256)return null;
 let seen=0;
 const text=await answerText(puzzle,round);
 function* answers(){for(const a of parseArchive(text)){seen++;yield a;}}
 const match=matchAnswer(input,answers(),undefined,{scoped:promptAliases(puzzle.prompts[round].text,input),categorySuffixes:promptCategorySuffixes(puzzle.prompts[round].text)});
 if(seen!==puzzle.prompts[round].answerCount)throw Error('Incomplete archive answer file');
 return match;
}
export async function historicalReview(puzzle,round,offset,query){
 const key=normalize(query).slice(0,128),answers=[];let n=0,seen=0,more=false;
 for(const a of parseArchive(await answerText(puzzle,round))){
  seen++;
  if(key&&!normalize(a.answer).includes(key))continue;
  if(n++<offset)continue;
  if(answers.length<100)answers.push(a);else more=true;
 }
 if(seen!==puzzle.prompts[round].answerCount)throw Error('Incomplete archive answer file');
 return {answers,nextOffset:more?offset+100:null};
}
