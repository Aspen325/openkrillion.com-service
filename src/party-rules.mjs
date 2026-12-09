import {answerKeys,TIERS} from '../public/rules.mjs';
import {ratingResults} from './party-rating.mjs';
import {DEFAULT_RULES,rulesFor} from './party-config.mjs';
export const MIN_FUSE=10000,MAX_FUSE=30000,PASS_FLOOR=8000,POP_MS=2400,HEART_POINTS=DEFAULT_RULES.heartPoints,MAX_HEARTS=DEFAULT_RULES.maxHearts,START_HEARTS=DEFAULT_RULES.startHearts;
export const randomFuse=(rules=DEFAULT_RULES)=>rules.minFuse+crypto.getRandomValues(new Uint32Array(1))[0]%(rules.maxFuse-rules.minFuse+1);
export const currentRound=s=>s.order[(s.category-(s.editionStart||0))%s.order.length];
export const needsEdition=s=>s.phase==='pop'&&s.category+1-(s.editionStart||0)>=s.order.length;
export function nextAlive(s,from){
 for(let n=1;n<=s.players.length;n++){const i=(from+n)%s.players.length;if(s.players[i].hearts>0)return i}
 return -1;
}
export function startMatch(s,now,fuse=randomFuse){
 s.phase='playing';s.matchId=crypto.randomUUID();s.eliminated=[];s.category=0;s.editionStart=0;s.editionsSeen=s.puzzle.originalDate?[s.puzzle.originalDate]:[];s.turn=0;s.turnId=(s.turnId||0)+1;s.used=[];s.last=null;s.deadline=now+fuse(rulesFor(s));s.fuseStarted=now;
 for(const p of s.players){p.hearts=rulesFor(s).startHearts;p.meter=0;p.total=0;p.nextReady=false}
 return s;
}
export function advance(s,now,fuse=randomFuse){
 if(s.phase==='playing'&&now>=s.deadline){
  const victim=s.players[s.turn];victim.hearts=Math.max(0,victim.hearts-1);if(victim.hearts===0)(s.eliminated||=[]).push(s.turn);
  s.last={type:'pop',seat:s.turn,name:victim.name,eliminated:victim.hearts===0};s.turnId++;
  if(s.players.filter(p=>p.hearts>0).length<=1){s.phase='finished';s.deadline=null;return true}
  s.phase='pop';s.deadline=now+POP_MS;return true;
 }
 if(s.phase==='pop'&&now>=s.deadline){
  s.turn=nextAlive(s,s.turn);s.category++;s.used=[];s.last=null;s.phase='playing';s.deadline=now+fuse(rulesFor(s));s.fuseStarted=now;s.turnId++;return true;
 }
 return false;
}
export function alreadyUsed(s,answer){
 const keys=new Set(answerKeys(answer));return s.used.some(a=>answerKeys(a.answer).some(k=>keys.has(k)));
}
export function pass(s,match,now){
 const p=s.players[s.turn],points=TIERS[match.tier].score,rule=rulesFor(s);let extra=false;
 p.total+=points;p.meter+=points;
 if(p.meter>=rule.heartPoints&&p.hearts<rule.maxHearts){p.hearts++;p.meter-=rule.heartPoints;extra=true}
 p.meter=Math.min(rule.heartPoints,p.meter);
 s.used.push({answer:match.answer,tier:match.tier,score:points,seat:s.turn});
 s.last={type:'pass',seat:s.turn,name:p.name,answer:match.answer,tier:match.tier,score:points,extra};
 s.turn=nextAlive(s,s.turn);s.turnId++;s.deadline=Math.max(s.deadline,now+rule.passFloor);
 return s;
}
export function partyPlacements(s){
 if(s.phase!=='finished')return [];
 const winner=s.players.findIndex(p=>p.hearts>0);return [winner,...(s.eliminated||[]).slice().reverse()].filter((v,i,a)=>v>=0&&a.indexOf(v)===i).map((seat,i)=>({seat,placement:i+1}));
}
export function partyView(s,player,now,version){
 const seat=s.players.findIndex(p=>p.id===player);
 return {code:s.code,version,phase:s.phase,matchId:s.matchId||null,chat:s.chat||[],visibility:s.visibility||'private',quick:!!s.quick,rated:!!s.rated,capacity:s.capacity||10,host:s.host===player,seat,turn:s.turn,turnId:s.turnId,category:s.category,prompt:s.phase==='lobby'?null:s.puzzle.prompts[currentRound(s)].text,
  players:s.players.map((p,i)=>({seat:i,name:p.name,buddy:p.buddy||'krill',me:i===seat,host:p.id===s.host,hearts:p.hearts,meter:p.meter,total:p.total,nextReady:!!p.nextReady,...(s.rated?{rating:p.rating}: {})})),
  ratingResults:s.rated&&s.phase==='finished'?ratingResults(s).map(r=>({seat:s.players.findIndex(p=>p.id===r.player),placement:r.placement,delta:r.delta})):null,
  placements:partyPlacements(s),used:s.used,last:s.last,serverNow:now,rules:rulesFor(s),heartsTarget:rulesFor(s).heartPoints,maxHearts:rulesFor(s).maxHearts,
  // The fuse length and absolute deadline stay server-only. This coarse visual age
  // is independent of the random duration, so it cannot reveal when the pop occurs.
  tension:s.phase==='playing'?Math.min(1,Math.max(0,(now-s.fuseStarted)/rulesFor(s).maxFuse)):0,
  winner:s.phase==='finished'?s.players.findIndex(p=>p.hearts>0):null,sample:!!s.puzzle.sample};
}
