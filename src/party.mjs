import {resolveAnswer} from './archive.mjs';
import {advance,alreadyUsed,pass,partyView,startMatch,START_HEARTS} from './party-rules.mjs';
const TTL=2*60*60*1000,MAX_PLAYERS=10,alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n&31]).join('');
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(error,status=400)=>json({error},status);
const cookie=(id,url)=>({'Set-Cookie':'ok_player='+id+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'')});
const cleanName=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,24):'';
const member=(id,name)=>({id,name,hearts:START_HEARTS,meter:0,total:0});
function shuffle(n){const a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
const get=(db,code)=>db.prepare('SELECT version,state,expires_at FROM party_rooms WHERE code=?').bind(code).first();
async function save(db,code,version,s){
 const result=await db.prepare('UPDATE party_rooms SET state=?,version=version+1 WHERE code=? AND version=?').bind(JSON.stringify(s),code,version).run();
 return !!result.meta.changes;
}
export async function party(request,env,url,player,{limit,puzzleFor,now=Date.now,fuse}){
 const db=env.DB,action=url.pathname.split('/').at(-1);
 if(request.method!=='GET'&&request.method!=='POST')return fail('Unknown endpoint.',404);
 if(request.method==='GET'&&action!=='status')return fail('Unknown endpoint.',404);
 let data={};
 if(request.method==='POST'){
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail('Cross-origin requests are not accepted.',403);
  if(Number(request.headers.get('Content-Length')||0)>2000)return fail('Request too large.',413);
  if(!await limit(env,request,player))return fail('Too many requests. Try again shortly.',429);
  try{const raw=await request.text();if(raw.length>2000)return fail('Request too large.',413);data=JSON.parse(raw)}catch{return fail('Invalid request.')}
  if(!data||typeof data!=='object'||Array.isArray(data))return fail('Invalid request.');
 }
 const id=player||crypto.randomUUID(),name=cleanName(data.name);
 if(action==='create'){
  if(!name)return fail('Enter a display name.');
  const puzzle=await puzzleFor(env);
  if(!puzzle?.prompts?.length)return fail('Question bank unavailable.',503);
  await db.prepare('DELETE FROM party_rooms WHERE expires_at<=?').bind(now()).run();
  for(let i=0;i<3;i++){
   const code=makeCode(),s={code,host:id,players:[member(id,name)],puzzle,order:shuffle(puzzle.prompts.length),phase:'lobby',category:0,turn:0,turnId:0,deadline:null,used:[],last:null};
   const r=await db.prepare('INSERT OR IGNORE INTO party_rooms(code,state,expires_at) VALUES(?,?,?)').bind(code,JSON.stringify(s),now()+TTL).run();
   if(r.meta.changes)return json(partyView(s,id,now(),0),201,cookie(id,url));
  }
  return fail('Could not create a room.',503);
 }
 const code=String(data.code||url.searchParams.get('code')||'').trim().toUpperCase();
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code))return fail('Enter a valid eight-character room code.');
 let matched=null;
 for(let attempt=0;attempt<6;attempt++){
  const row=await get(db,code);if(!row||row.expires_at<=now())return fail('Room not found or expired.',404);
  const s=JSON.parse(row.state);let index=s.players.findIndex(p=>p.id===id);
  if(index<0&&action!=='join')return fail('Join the room first.',403);
  if(index<0&&action==='join'){
   if(!name)return fail('Enter a display name.');
   if(s.phase!=='lobby'||s.players.length>=MAX_PLAYERS)return fail('Room is full or already playing.',409);
   s.players.push(member(id,name));if(!await save(db,code,row.version,s))continue;
   return json(partyView(s,id,now(),row.version+1),200,cookie(id,url));
  }
  if(advance(s,now(),fuse)){if(!await save(db,code,row.version,s))continue;continue}
  const view=()=>partyView(s,id,now(),row.version);
  if(action==='status'||action==='join')return json(view(),200,action==='join'?cookie(id,url):{});
  if(action==='start'||action==='rematch'){
   if(s.host!==id)return fail('Only the host can start.',403);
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
