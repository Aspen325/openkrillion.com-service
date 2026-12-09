import {resolveAnswer} from './archive.mjs';
import {advance,alreadyUsed,pass,partyView,startMatch,START_HEARTS} from './party-rules.mjs';
const TTL=2*60*60*1000,MAX_PLAYERS=10,LOBBY_LEASE=90000,HEARTBEAT=15000,alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n&31]).join('');
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(error,status=400)=>json({error},status);
const cookie=(id,url)=>({'Set-Cookie':'ok_player='+id+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'')});
const cleanName=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,24):'';
const member=(id,name,now)=>({id,name,hearts:START_HEARTS,meter:0,total:0,seen:now});
const sizes=new Set([2,3,6,10]);
const capacity=s=>s.capacity||MAX_PLAYERS;
const active=(p,time)=>p.seen==null||p.seen>time-LOBBY_LEASE;
function prune(s,time,except=null){
 if(s.phase!=='lobby')return false;
 const before=s.players.length;s.players=s.players.filter(p=>p.id===except||active(p,time));
 if(s.players.length&&!s.players.some(p=>p.id===s.host))s.host=s.players[0].id;
 return before!==s.players.length;
}
async function listLobbies(db,time){
 const r=await db.prepare("SELECT code,version,state FROM party_rooms WHERE expires_at>? AND json_extract(state,'$.visibility')='public' AND json_extract(state,'$.phase')='lobby' ORDER BY expires_at ASC LIMIT 100").bind(time).all();
 return r.results.map(row=>({...row,s:JSON.parse(row.state)}));
}

function shuffle(n){const a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
const get=(db,code)=>db.prepare('SELECT version,state,expires_at FROM party_rooms WHERE code=?').bind(code).first();
async function save(db,code,version,s){
 const result=await db.prepare('UPDATE party_rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify(s),code,version).run();
 return !!result.meta.changes;
}
export async function party(request,env,url,player,{limit,puzzleFor,now=Date.now,fuse}){
 const db=env.DB,action=url.pathname.split('/').at(-1);
 if(request.method!=='GET'&&request.method!=='POST')return fail('Unknown endpoint.',404);
 if(request.method==='GET'&&!['status','rooms'].includes(action))return fail('Unknown endpoint.',404);
 let data={};
 if(request.method==='POST'){
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail('Cross-origin requests are not accepted.',403);
  if(Number(request.headers.get('Content-Length')||0)>2000)return fail('Request too large.',413);
  if(!await limit(env,request,player))return fail('Too many requests. Try again shortly.',429);
  try{const raw=await request.text();if(raw.length>2000)return fail('Request too large.',413);data=JSON.parse(raw)}catch{return fail('Invalid request.')}
  if(!data||typeof data!=='object'||Array.isArray(data))return fail('Invalid request.');
 }
 if(action==='rooms'){
  if(request.method!=='GET')return fail('Unknown endpoint.',404);
  const time=now(),rows=await listLobbies(db,time);
  return json({rooms:rows.map(({s})=>{const players=s.players.filter(p=>active(p,time));return {code:s.code,host:players.find(p=>p.id===s.host)?.name||players[0]?.name||'',count:players.length,capacity:capacity(s),quick:!!s.quick}}).filter(r=>r.count>0&&r.count<r.capacity).slice(0,40)});
 }
 const id=player||crypto.randomUUID(),name=cleanName(data.name);
 if(action==='create'||action==='quick'){
  if(!name)return fail('Enter a display name.');
  const quick=action==='quick',publicRoom=quick||data.visibility==='public';
  const cap=Number(data.capacity??(quick?2:10));
  if(quick?!sizes.has(cap):!Number.isInteger(cap)||cap<2||cap>MAX_PLAYERS)return fail('Invalid room size.');
  let puzzle;
  for(let attempt=0;attempt<8;attempt++){
   const time=now();
   if(quick){
    const candidates=(await listLobbies(db,time)).filter(({s})=>s.quick&&capacity(s)===cap);
    for(const row of candidates){
     const s=row.s;prune(s,time,id);
     const existing=s.players.find(p=>p.id===id);
     if(!s.players.length||!existing&&s.players.length>=cap)continue;
     if(existing){existing.seen=time;}else s.players.push(member(id,name,time));
     if(s.players.length===cap)startMatch(s,time,fuse);
     if(await save(db,s.code,row.version,s))return json(partyView(s,id,time,row.version+1),200,cookie(id,url));
    }
   }
   // Fetch only when a room actually needs a puzzle.
   puzzle ||= await puzzleFor(env);
   if(!puzzle?.prompts?.length)return fail('Question bank unavailable.',503);
   const created=now(),code=makeCode(),s={code,host:id,players:[member(id,name,created)],puzzle,order:shuffle(puzzle.prompts.length),phase:'lobby',category:0,turn:0,turnId:0,deadline:null,used:[],last:null,visibility:publicRoom?'public':'private',quick,capacity:cap};
   // Conditional insert serializes empty-queue creation for each table size.
   const r=quick?await db.prepare("INSERT OR IGNORE INTO party_rooms(code,state,expires_at) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM party_rooms r WHERE r.expires_at>? AND json_extract(r.state,'$.phase')='lobby' AND json_extract(r.state,'$.quick')=1 AND json_extract(r.state,'$.capacity')=? AND EXISTS(SELECT 1 FROM json_each(r.state,'$.players') p WHERE CAST(json_extract(p.value,'$.seen') AS INTEGER)>?))").bind(code,JSON.stringify(s),created+TTL,created,cap,created-LOBBY_LEASE).run():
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
 for(let attempt=0;attempt<6;attempt++){
  const row=await get(db,code);if(!row||row.expires_at<=now())return fail('Room not found or expired.',404);
  const s=JSON.parse(row.state),time=now();
  if(s.phase==='lobby'){
   const removed=prune(s,time,id),self=s.players.find(p=>p.id===id);
   if(self&&(self.seen==null||time-self.seen>=HEARTBEAT)){self.seen=time;if(!await save(db,code,row.version,s))continue;continue}
   if(removed){if(!s.players.length)return fail('Room expired.',404);if(!await save(db,code,row.version,s))continue;continue}
  }
  let index=s.players.findIndex(p=>p.id===id);
  if(index<0&&action!=='join')return fail('Join the room first.',403);
  if(index<0&&action==='join'){
   if(!name)return fail('Enter a display name.');
   if(s.phase!=='lobby'||s.players.length>=capacity(s))return fail('Room is full or already playing.',409);
   s.players.push(member(id,name,time));if(s.quick&&s.players.length===capacity(s))startMatch(s,time,fuse);if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1),200,cookie(id,url));
  }
  if(action==='leave'){
   if(s.phase==='lobby'){
    s.players.splice(index,1);
    if(!s.players.length){const r=await db.prepare('DELETE FROM party_rooms WHERE code=? AND version=?').bind(code,row.version).run();if(!r.meta.changes)continue;return json({left:true})}
    if(s.host===id)s.host=s.players[0].id;
    if(!await save(db,code,row.version,s))continue;
   }
   // Leaving an active game does not pause it or affect other players.
   return json({left:true});
  }
  if(advance(s,now(),fuse)){if(!await save(db,code,row.version,s))continue;continue}
  const view=()=>partyView(s,id,now(),row.version);
  if(action==='status'||action==='join')return json(view(),200,action==='join'?cookie(id,url):{});
  if(action==='start'||action==='rematch'){
   if(s.host!==id)return fail('Only the host can start.',403);
   if(action==='start'&&s.quick&&s.players.length<capacity(s))return fail('Waiting for the selected table to fill.',409);
   if(s.players.length<2)return fail('At least two players are needed.',409);
   if(action==='start'&&s.phase!=='lobby'||action==='rematch'&&s.phase!=='finished')return fail('The match is not ready.',409);
   if(action==='rematch'){const puzzle=await puzzleFor(env);s.puzzle=puzzle;s.order=shuffle(puzzle.prompts.length)}
   startMatch(s,now(),fuse);
   if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1));
  }
  if(action!=='answer')return fail('Unknown endpoint.',404);
  if(s.phase!=='playing'||s.turn!==index||data.turnId!==s.turnId)return fail('It is no longer your turn.',409);
  const raw=typeof data.answer==='string'?data.answer.trim().slice(0,256):'';
  if(!raw)return fail('Enter an answer.');
  // Resolve outside the atomic compare-and-swap, then reread on a race.
  if(!matched||matched.turnId!==s.turnId)matched={turnId:s.turnId,value:await resolveAnswer(db,s.puzzle,s.order[s.category%s.order.length],raw)};
  const match=matched.value;
  if(now()>=s.deadline)continue;
  if(!match)return json({rejected:true,message:'No echo. Try another answer.'});
  if(alreadyUsed(s,match.answer))return json({rejected:true,message:'Already used this category.'});
  if(match.correction&&data.confirm!==true)return json({correction:match.answer});
  pass(s,match,now());if(!await save(db,code,row.version,s))continue;
  return json({accepted:true,state:partyView(s,id,now(),row.version+1)});
 }
 return fail('Room changed. Try again.',409);
}
