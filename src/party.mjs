import {roomRead} from './room-reads.mjs';
import {waitForChange,notifyChange} from './party-watch.mjs';
import {checkAnswer} from './archive.mjs';
import {ratingFor,ratingBand,ratingResults} from './party-rating.mjs';
import {advance,alreadyUsed,pass,partyView,startMatch,START_HEARTS,currentRound,needsEdition} from './party-rules.mjs';
import {roomRules,DEFAULT_RULES} from './party-config.mjs';
const TTL=2*60*60*1000,MAX_PLAYERS=16,LOBBY_LEASE=90000,HEARTBEAT=15000,alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n&31]).join('');
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(error,status=400)=>json({error},status);
const cookie=(id,url)=>({'Set-Cookie':'ok_player='+id+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'')});
const cleanName=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,24):'';
const buddies=new Set(['krill','krill-gold','schooler','rare','deepcut','evil']);
const cleanBuddy=b=>buddies.has(b)?b:'krill';
const member=(id,name,now,buddy='krill')=>({id,name,buddy:cleanBuddy(buddy),hearts:START_HEARTS,meter:0,total:0,seen:now});
const sizes=new Set([2,3,6,10]);
const capacity=s=>s.capacity||MAX_PLAYERS;
const active=(p,time)=>p.seen==null||p.seen>time-LOBBY_LEASE;
function prune(s,time,except=null){
 if(s.phase!=='lobby')return false;
 const before=s.players.length;s.players=s.players.filter(p=>p.id===except||active(p,time));
 if(s.players.length&&!s.players.some(p=>p.id===s.host))s.host=s.players[0].id;
 return before!==s.players.length;
}
async function listLobbies(db,time,visibility='public'){
 const r=await db.prepare("SELECT code,version,state FROM party_rooms WHERE expires_at>? AND json_extract(state,'$.visibility')=? AND json_extract(state,'$.phase')='lobby' ORDER BY expires_at ASC LIMIT 100").bind(time,visibility).all();
 return r.results.map(row=>({...row,s:JSON.parse(row.state)}));
}

function shuffle(n){const a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
const get=(db,code)=>db.prepare(db.supportsWatching?
 "SELECT version,state,expires_at,(SELECT until_ms FROM admin_watch WHERE room='party:'||r.code||':'||r.expires_at) AS watch_until FROM party_rooms r WHERE code=?":
 'SELECT version,state,expires_at FROM party_rooms WHERE code=?').bind(code).first();
const ratedConflict="EXISTS(SELECT 1 FROM party_rooms r JOIN json_each(r.state,'$.players') p WHERE r.code<>? AND r.expires_at>? AND json_extract(r.state,'$.rated')=1 AND json_extract(r.state,'$.phase') IN ('lobby','playing','pop') AND json_extract(p.value,'$.id')=? AND (json_extract(r.state,'$.phase')<>'lobby' OR CAST(json_extract(p.value,'$.seen') AS INTEGER)>?))";
async function save(db,code,version,s,guard=null){
 const saved=await commitRoom(db,code,version,s,guard);
 if(saved)notifyChange(db,code);
 return saved;
}
async function commitRoom(db,code,version,s,guard){
 if(s.rated&&s.phase==='finished'&&!s.ratingsRecorded){
  s.ratingsRecorded=true;
  const updates=[db.prepare('UPDATE party_rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify(s),code,version),...ratingResults(s).map(r=>db.prepare("INSERT OR IGNORE INTO party_rating_results(match_id,player,delta,placement,played_at) SELECT ?,?,?,?,? FROM party_rooms WHERE code=? AND json_extract(state,'$.matchId')=? AND json_extract(state,'$.phase')='finished'").bind(s.matchId,r.player,r.delta,r.placement,Date.now(),code,s.matchId))];
  const [result]=await db.batch(updates);return !!result.meta.changes;
 }
 const result=guard?await db.prepare('UPDATE party_rooms SET state=?,version=version+1 WHERE code=? AND version=? AND NOT '+ratedConflict).bind(JSON.stringify(s),code,version,code,guard.time,guard.id,guard.time-LOBBY_LEASE).run():await db.prepare('UPDATE party_rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify(s),code,version).run();
 return !!result.meta.changes;
}
export async function publicRooms(db,time=Date.now()){
 const rows=await listLobbies(db,time);
 return {rooms:rows.map(({s})=>{
  const players=s.players.filter(p=>active(p,time));
  return {code:s.code,host:players.find(p=>p.id===s.host)?.name||players[0]?.name||'',count:players.length,capacity:capacity(s),quick:!!s.quick};
 }).filter(r=>r.count>0&&r.count<r.capacity).slice(0,40)};
}
export async function party(request,env,url,player,{limit,puzzleFor,now=Date.now,fuse}){
 const db=env.DB,action=url.pathname.split('/').at(-1);
 if(request.method!=='GET'&&request.method!=='POST')return fail('Unknown endpoint.',404);
 if(request.method==='GET'&&!['status','rooms','rating'].includes(action))return fail('Unknown endpoint.',404);
 let data={};
 if(request.method==='POST'){
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail('Cross-origin requests are not accepted.',403);
  if(Number(request.headers.get('Content-Length')||0)>2000)return fail('Request too large.',413);
  if(!await limit(env,request,player))return fail('Too many requests. Try again shortly.',429);
  try{const raw=await request.text();if(raw.length>2000)return fail('Request too large.',413);data=JSON.parse(raw)}catch{return fail('Invalid request.')}
  if(!data||typeof data!=='object'||Array.isArray(data))return fail('Invalid request.');
 }
 if(action==='rating')return request.method==='GET'?json(await ratingFor(db,player)):fail('Unknown endpoint.',404);
 if(action==='rooms'){
  if(request.method!=='GET')return fail('Unknown endpoint.',404);
  if(url.searchParams.has('rating')){
   const [directory,stats]=await Promise.allSettled([publicRooms(db,now()),ratingFor(db,player)]);
   return json({rooms:directory.value?.rooms??null,stats:stats.value??null});
  }
  return json(await publicRooms(db,now()));
 }
 const id=player||crypto.randomUUID(),name=env.ROOM_ADMIN_JOIN?'OpenKrillion Admin':cleanName(data.name).replace(/^OpenKrillion Admin$/i,'Diver');
 if(action==='create'||action==='quick'||action==='rated'){
  if(!name)return fail('Enter a display name.');
  const rated=action==='rated',quick=action==='quick'||rated,publicRoom=!rated&&(quick||data.visibility==='public');
  const stats=rated?await ratingFor(db,id):null,band=rated?ratingBand(stats.rating):null;
  const rules=quick?DEFAULT_RULES:roomRules(data.rules);
  const cap=Number(data.capacity??(quick?2:6));
  if(quick?!sizes.has(cap):!Number.isInteger(cap)||cap<2||cap>MAX_PLAYERS)return fail('Invalid room size.');
  let puzzle;
  for(let attempt=0;attempt<8;attempt++){
   const time=now();
   if(rated){
    const existing=(await db.prepare("SELECT code,version,state FROM party_rooms r WHERE expires_at>? AND json_extract(state,'$.rated')=1 AND json_extract(state,'$.phase') IN ('lobby','playing','pop') AND EXISTS(SELECT 1 FROM json_each(r.state,'$.players') p WHERE json_extract(p.value,'$.id')=? AND (json_extract(r.state,'$.phase')<>'lobby' OR CAST(json_extract(p.value,'$.seen') AS INTEGER)>?)) LIMIT 1").bind(time,id,time-LOBBY_LEASE).first());
    if(existing){const s=JSON.parse(existing.state);return json(partyView(s,id,time,existing.version),200,cookie(id,url))}
   }
   if(quick){
    const candidates=(await listLobbies(db,time,rated?'rated':'public')).filter(({s})=>s.quick&&capacity(s)===cap&&(!rated||s.band===band));
    for(const row of candidates){
     const s=row.s;prune(s,time,id);
     const existing=s.players.find(p=>p.id===id);
     if(!s.players.length||!existing&&s.players.length>=cap)continue;
     if(existing){existing.seen=time;}else s.players.push({...member(id,name,time,data.buddy),...(rated?{rating:stats.rating}:{})});
     if(s.players.length===cap)startMatch(s,time,fuse);
     if(await save(db,s.code,row.version,s,rated?{time,id}:null))return json(partyView(s,id,time,row.version+1),200,cookie(id,url));
    }
   }
   // Fetch only when a room actually needs a puzzle.
   puzzle ||= await puzzleFor(env);
   if(!puzzle?.prompts?.length)return fail('Question bank unavailable.',503);
   const created=now(),code=makeCode(),s={code,host:id,players:[{...member(id,name,created,data.buddy),...(rated?{rating:stats.rating}:{})}],puzzle,order:shuffle(puzzle.prompts.length),phase:'lobby',category:0,turn:0,turnId:0,deadline:null,used:[],last:null,visibility:rated?'rated':publicRoom?'public':'private',quick,rated,band,capacity:cap,rules};
   // Conditional insert serializes empty-queue creation for each table size.
   const queueInsert="INSERT OR IGNORE INTO party_rooms(code,state,expires_at) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM party_rooms r WHERE r.expires_at>? AND json_extract(r.state,'$.phase')='lobby' AND json_extract(r.state,'$.quick')=1 AND json_extract(r.state,'$.capacity')=? AND json_extract(r.state,'$.visibility')=? AND (json_extract(r.state,'$.visibility')<>'rated' OR json_extract(r.state,'$.band')=?) AND EXISTS(SELECT 1 FROM json_each(r.state,'$.players') p WHERE CAST(json_extract(p.value,'$.seen') AS INTEGER)>?))";
   const args=[code,JSON.stringify(s),created+TTL,created,cap,s.visibility,band??0,created-LOBBY_LEASE];
   const r=quick?await db.prepare(queueInsert+(rated?' AND NOT '+ratedConflict:'')).bind(...args,...(rated?[code,created,id,created-LOBBY_LEASE]:[])).run():
    await db.prepare('INSERT OR IGNORE INTO party_rooms(code,state,expires_at) VALUES(?,?,?)').bind(code,JSON.stringify(s),created+TTL).run();
   if(r.meta.changes){
    await db.prepare('DELETE FROM party_rooms WHERE expires_at<=?').bind(created).run();
    return json(partyView(s,id,created,0),201,cookie(id,url));
   }
  }
  return fail('Could not join a room. Try again.',409);
 }
 const code=String(data.code||url.searchParams.get('code')||'').trim().toUpperCase();
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code))return fail('Enter a valid eight-character room code.');
 let matched=null;
 let watch=env.PLATFORM==='vercel'&&action==='status'&&request.method==='GET'&&url.searchParams.get('since');
 for(let attempt=0;attempt<6;attempt++){
  const row=action==='status'&&env.PLATFORM==='vercel'
   ?await roomRead(db,db.supportsWatching?
     "SELECT r.code,version,state,expires_at,(SELECT until_ms FROM admin_watch WHERE room='party:'||r.code||':'||r.expires_at) AS watch_until FROM party_rooms r":
     "SELECT r.code,version,state,expires_at FROM party_rooms r",code)
   :await get(db,code);
  if(!row||row.expires_at<=now())return fail('Room not found or expired.',404);
  const s=JSON.parse(row.state),time=now();
  if(s.phase==='lobby'){
   const removed=prune(s,time,id),self=s.players.find(p=>p.id===id);
   if(self&&(self.seen==null||time-self.seen>=HEARTBEAT)){self.seen=time;if(!await save(db,code,row.version,s))continue;continue}
   if(removed){if(!s.players.length)return fail('Room expired.',404);if(!await save(db,code,row.version,s))continue;continue}
  }
  let index=s.players.findIndex(p=>p.id===id);
  if(env.ROOM_ADMIN_JOIN&&(s.visibility!=='private'||s.rated||s.phase!=='lobby'||index>=0))return fail('Lobby changed or you already have a seat.',409);
  if(index<0&&action!=='join')return fail('Join the room first.',403);
  if(index<0&&action==='join'){
   if(s.rated)return fail('Rated rooms are only available through matchmaking.',403);
   if(!name)return fail('Enter a display name.');
   if(s.phase!=='lobby'||s.players.length>=capacity(s))return fail('Room is full or already playing.',409);
   s.players.push(member(id,name,time,data.buddy));if(s.quick&&s.players.length===capacity(s))startMatch(s,time,fuse);if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1),200,cookie(id,url));
  }
  if(action==='leave'){
   if(s.rated&&['playing','pop'].includes(s.phase))return fail('Rated games cannot be abandoned; reconnect to the match.',409);
   if(s.phase==='lobby'){
    s.players.splice(index,1);
    if(!s.players.length){const r=await db.prepare('DELETE FROM party_rooms WHERE code=? AND version=?').bind(code,row.version).run();if(!r.meta.changes)continue;return json({left:true})}
    if(s.host===id)s.host=s.players[0].id;
    if(!await save(db,code,row.version,s))continue;
   }
   if(s.phase==='finished'&&!s.rated&&s.players[index].nextReady){
    s.players[index].nextReady=false;if(!await save(db,code,row.version,s))continue;
   }
   // Leaving an active game does not pause it or affect other players.
   return json({left:true});
  }
  // Rotate to a new archived edition before the next fuse begins.
  if(s.phase==='pop'&&now()>=s.deadline&&needsEdition(s)){
   try{
    const next=await puzzleFor(env,s.editionsSeen||[]);
    if(next?.prompts?.length){s.puzzle=next;s.order=shuffle(next.prompts.length);s.editionStart=s.category+1;if(next.originalDate)s.editionsSeen=[...new Set([...(s.editionsSeen||[]),next.originalDate])]}
   }catch{/* Keep the current deck on upstream failure. */}
  }
  if(advance(s,now(),fuse)){if(!await save(db,code,row.version,s))continue;continue}
  // Rated results are committed in the same transaction as the final pop.
  if(watch===String(row.version)){
   watch=false;
   const until=Math.min(Date.now()+7700,row.expires_at,s.deadline??Infinity,
    s.phase==='lobby'?s.players[index].seen+HEARTBEAT:Infinity);
   const changed=await waitForChange(db,code,row.version,request.signal,until,row.watch_until);
   if(changed||now()>=row.expires_at||s.deadline!=null&&now()>=s.deadline||
      s.phase==='lobby'&&now()-s.players[index].seen>=HEARTBEAT)continue;
  }
  // Opt-in delta only when the viewer, version and room still match.
  // Absolute fuse deadlines and other players' private fields stay server-side.
  if(action==='status'&&request.method==='GET'&&url.searchParams.get('base')===row.version+':'+index){
   return json({unchanged:true,version:row.version,serverNow:now(),watchUntil:row.watch_until});
  }
  const view=()=>({...partyView(s,id,now(),row.version),watchUntil:row.watch_until});
  if(action==='status'||action==='join')return json(view(),200,action==='join'?cookie(id,url):{});
  if(action==='chat'){
   const message=typeof data.message==='string'?data.message.replace(/[\u0000-\u001f\u007f]/g,' ').trim():'';
   if(!message||message.length>160)return fail('Enter a message of 1–160 characters.');
   const sender=s.players[index];
   if(sender.lastChatAt!=null&&time-sender.lastChatAt<1800)return fail('Please slow down.',429);
   sender.lastChatAt=time;
   const messages=s.chat||[];
   s.chat=[...messages,{id:(s.chatSeq||0)+1,name:sender.name,buddy:sender.buddy||'krill',message,at:time}].slice(-40);s.chatSeq=(s.chatSeq||0)+1;
   if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1));
  }
  if(action==='ready'){
   if(s.rated||s.phase!=='finished'||data.matchId!==s.matchId)return fail('That match is no longer accepting rematch votes.',409);
   s.players[index].nextReady=data.ready===true;
   if(s.players.length>=2&&s.players.every(p=>p.nextReady)){
    const puzzle=await puzzleFor(env,s.editionsSeen||[]);
    if(!puzzle?.prompts?.length)return fail('Question bank unavailable.',503);
    s.puzzle=puzzle;s.order=shuffle(puzzle.prompts.length);startMatch(s,now(),fuse);
   }
   if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1));
  }
  if(action==='settings'){
   if(s.host!==id||s.quick||s.phase!=='lobby')return fail('Only the host of a waiting room can edit its settings.',403);
   const cap=Number(data.capacity??capacity(s));if(!Number.isInteger(cap)||cap<Math.max(2,s.players.length)||cap>MAX_PLAYERS)return fail('Seats must fit all joined players.',409);
   s.capacity=cap;s.rules=roomRules({...s.rules,...data.rules});
   if(['public','private'].includes(data.visibility))s.visibility=data.visibility;
   if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1));
  }
  if(action==='start'||action==='rematch'){
   if(s.host!==id)return fail('Only the host can start.',403);
   if(s.rated&&action==='rematch')return fail('Join Rated matchmaking again for a new opponent.',409);
   if(action==='start'&&s.quick&&s.players.length<capacity(s))return fail('Waiting for the selected table to fill.',409);
   if(s.players.length<2)return fail('At least two players are needed.',409);
   if(action==='start'&&s.phase!=='lobby'||action==='rematch'&&s.phase!=='finished')return fail('The match is not ready.',409);
   if(action==='rematch'){const puzzle=await puzzleFor(env,s.editionsSeen||[]);s.puzzle=puzzle;s.order=shuffle(puzzle.prompts.length)}
   startMatch(s,now(),fuse);
   if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1));
  }
  if(action!=='answer')return fail('Unknown endpoint.',404);
  if(s.phase!=='playing'||s.turn!==index||data.turnId!==s.turnId)return fail('It is no longer your turn.',409);
  const raw=typeof data.answer==='string'?data.answer.trim().slice(0,256):'';
  if(!raw)return fail('Enter an answer.');
  // Resolve outside the atomic compare-and-swap, then reread on a race.
  if(!matched||matched.turnId!==s.turnId)matched={turnId:s.turnId,value:await checkAnswer(db,s.puzzle,currentRound(s),raw)};
  const {match,hint}=matched.value;
  if(now()>=s.deadline)continue;
  if(!match)return json(hint??{rejected:true,message:'No echo. Try another answer.'});
  if(alreadyUsed(s,match.answer))return json({rejected:true,message:'Already used this category.'});
  if(match.correction&&data.confirm!==true)return json({correction:match.answer});
  pass(s,match,now());if(!await save(db,code,row.version,s))continue;
  return json({accepted:true,state:partyView(s,id,now(),row.version+1)});
 }
 return fail('Room changed. Try again.',409);
}
