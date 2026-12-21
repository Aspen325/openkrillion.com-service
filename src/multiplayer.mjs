import {diveXP} from './achievements.mjs';
import {saveMatch,supportsProfiles,publicMedals} from './profile.mjs';
import {rememberGroup} from './dive-history.mjs';
import {roomRead} from './room-reads.mjs';
import { TIERS, ROUND_MS, PREVIEW_MS } from '../public/rules.mjs';
import { resolveAnswer } from './archive.mjs';

export const GAP_MS=8500, SLOT_MS=PREVIEW_MS+ROUND_MS+GAP_MS, MAX_PLAYERS=12, ROOM_MS=2*60*60*1000;
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n&31]).join('');
const cleanCode=value=>String(value||'').trim().toUpperCase();
const validCode=code=>/^[A-HJ-NP-Z2-9]{8}$/.test(code);
const cleanName=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,24):'';
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(error,status=400)=>json({error},status);
const cookie=(player,url)=>({ 'Set-Cookie':'ok_player='+player+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'') });
const getRoom=(db,code)=>db.prepare('SELECT * FROM mp_rooms WHERE code=?').bind(code).first();
const getMember=(db,code,player)=>db.prepare('SELECT name FROM mp_members WHERE code=? AND player=?').bind(code,player||'').first();
let lastCleanup=0;

export function clock(start,now) {
  if(start===null)return {phase:'lobby',round:null,deadline:null};
  const elapsed=now-start;
  if(elapsed<0)return {phase:'countdown',round:null,deadline:start};
  const round=Math.floor(elapsed/SLOT_MS);
  if(round>=7)return {phase:'finished',round:null,deadline:null};
  const offset=elapsed%SLOT_MS, begin=start+round*SLOT_MS;
  if(offset<PREVIEW_MS)return {phase:'preview',round,deadline:begin+PREVIEW_MS};
  if(offset<PREVIEW_MS+ROUND_MS)return {phase:'answer',round,deadline:begin+PREVIEW_MS+ROUND_MS};
  return {phase:'intermission',round,deadline:begin+SLOT_MS};
}
async function cleanup(db,now) {
  if(now-lastCleanup<600000)return;
  await db.batch([
    db.prepare('DELETE FROM mp_answers WHERE code IN (SELECT code FROM mp_rooms WHERE expires_at<=?)').bind(now),
    db.prepare('DELETE FROM mp_members WHERE code IN (SELECT code FROM mp_rooms WHERE expires_at<=?)').bind(now),
    db.prepare('DELETE FROM mp_rooms WHERE expires_at<=?').bind(now)
  ]);
  lastCleanup=now;
}
const rosterSQL=`SELECT r.*,
  (SELECT json_group_array(json_array(name,player,joined_at)) FROM mp_members WHERE code=r.code) AS roster,
  (SELECT json_group_array(json_array(player,round,score,tier,answer)) FROM mp_answers WHERE code=r.code) AS scores
  FROM mp_rooms r`;
const readSnapshot=(db,code)=>db.prepare(rosterSQL+' WHERE r.code=?').bind(code).first();
export async function watchMultiplayer(db,code,expires,now){
  const room=await readSnapshot(db,code);
  if(!room||room.expires_at!==expires)return null;
  const {phase,round,deadline,prompt,players,roundResults}=await snapshot(db,room,null,now);
  if(['finished','lobby'].includes(phase))return null;
  return {phase,round,remaining:Math.ceil((deadline-now)/1000),prompt,players,roundResults};
}
// One DB result object can serve several simultaneous listeners. Reuse
// only its immutable input. Clock, membership and views stay per request.
const decoded = new WeakMap();
function decodeRoom(room) {
  if (!decoded.has(room)) decoded.set(room, {
    roster: JSON.parse(room.roster), scores: JSON.parse(room.scores), puzzle: JSON.parse(room.puzzle)
  });
  return decoded.get(room);
}
async function snapshot(db,room,player,now) {
  // Read the clock, roster and scores together, including during a rematch.
  // Only the public projection below may leave the server.
  if(!room.roster)room=await readSnapshot(db,room.code);
  const stage=clock(room.starts_at,now);
  const completed=stage.phase==='finished'?7:stage.round===null?0:stage.round+(stage.phase==='intermission'?1:0);
  const revealRound=stage.phase==='intermission'?stage.round:stage.phase==='finished'?6:null;
  const {roster,scores,puzzle}=decodeRoom(room);
  const saved=player&&stage.phase==='finished'&&supportsProfiles(db)&&
    await saveMatch(db,room,decodeRoom(room),room.starts_at+7*SLOT_MS);
  const members=roster.map(([name,player,joined_at])=>({name,player,joined_at,score:0}));
  const byId=new Map(members.map(m=>[m.player,m]));
  const revealed=[];
  let mine=null;
  for(const [id,round,score,tier,answer] of scores){
    if(round<completed)byId.get(id).score+=score;
    if(round===stage.round&&id===player)mine={answer,tier,score};
    if(round===revealRound)revealed.push({player:id,answer,tier,score});
  }
  members.sort((a,b)=>b.score-a.score||a.joined_at-b.joined_at||(a.player<b.player?-1:a.player>b.player?1:0));
  const revealByPlayer=new Map(revealed.map(r=>[r.player,r]));
  const ordered=[...members].sort((a,b)=>a.joined_at-b.joined_at||a.player.localeCompare(b.player));
  const slots=new Map(ordered.map((m,i)=>[m.player,i]));
  const rematch=stage.phase==='finished'?{
    match:puzzle.mpMatch||0,
    available:room.expires_at>now+5000+7*SLOT_MS,
    ready:members.filter(m=>puzzle.mpVotes?.includes(m.player)).map(m=>slots.get(m.player))
  }:null;
  return {...(saved&&byId.get(player)?.score>0?{matchXP:diveXP.multi}:{}),watchUntil:room.watch_until,rematch,revealRound,roundResults:revealRound===null?null:members.map(m=>({name:m.name,me:m.player===player,slot:slots.get(m.player),answer:revealByPlayer.get(m.player)?.answer??null,tier:revealByPlayer.get(m.player)?.tier??null,score:revealByPlayer.get(m.player)?.score??0})),code:room.code,host:room.host===player,serverNow:now,...stage,source:puzzle.source,verifiedDaily:!!puzzle.verifiedDaily,originalDate:stage.phase==='finished'?puzzle.originalDate||null:null,sample:!!puzzle.sample,players:members.map(m=>({name:m.name,me:m.player===player,host:m.player===room.host,slot:slots.get(m.player),score:m.score})),prompt:stage.round===null?null:puzzle.prompts[stage.round].text,submitted:!!mine,ownResult:mine&&stage.phase==='intermission'?mine:null};
}
// Compare the saved room snapshot on every write so racing votes cannot erase
// another player's choice or reset a game that has already restarted.
async function vote(env,initial,player,data,now,puzzleFor){
  const db=env.DB,code=initial.code;
  if(typeof data.ready!=='boolean')return fail('Choose whether to play again.');
  for(let attempt=0;attempt<12;attempt++){
    const room=attempt?await getRoom(db,code):initial;
    if(!room||clock(room.starts_at,now()).phase!=='finished')return fail('Voting is closed.',409);
    const puzzle=JSON.parse(room.puzzle);
    if(puzzle.mpKicked?.includes(player))return fail('No longer in room.',403);
    if(data.match!==(puzzle.mpMatch||0))return fail('This vote is for a previous dive.',409);
    const votes=new Set(puzzle.mpVotes||[]);
    if(data.ready===votes.has(player))return json(await snapshot(db,room,player,now()));
    if(data.ready)votes.add(player);else votes.delete(player);
    const {n}=await db.prepare('SELECT COUNT(*) AS n FROM mp_members WHERE code=?').bind(code).first();
    const guard='code=? AND starts_at=? AND puzzle=?';
    const args=[code,room.starts_at,room.puzzle];
    if(room.expires_at<=now()+5000+7*SLOT_MS)return fail('Start a new room for another dive.',409);
    if(n>=2&&votes.size===n){
      const members=env.HISTORICAL_ARCHIVE==='true'?(await db.prepare('SELECT player FROM mp_members WHERE code=?').bind(code).all()).results.map(m=>m.player):[];
      const next=await puzzleFor(env,'random',[puzzle.originalDate||puzzle.date],members);
      if(!next)return fail('No new dive available. Try again.',503);
      const start=now()+5000;
      if(room.expires_at<=start+7*SLOT_MS)return fail('This room is expiring.',409);
      const fresh=JSON.stringify({...next,mpKicked:puzzle.mpKicked,mpChat:puzzle.mpChat,mpChatSeq:puzzle.mpChatSeq,mpMatch:data.match+1,mpVotes:[]});
      const [,updated]=await db.batch([
        db.prepare('DELETE FROM mp_answers WHERE code=? AND EXISTS (SELECT 1 FROM mp_rooms WHERE '+guard+')').bind(code,...args),
        db.prepare('UPDATE mp_rooms SET puzzle=?,starts_at=? WHERE '+guard).bind(fresh,start,...args)
      ]);
      if(!updated.meta.changes)continue;
      if(members.length)await rememberGroup(db,members,next.originalDate);
    }else{
      const updated=await db.prepare('UPDATE mp_rooms SET puzzle=? WHERE '+guard)
        .bind(JSON.stringify({...puzzle,mpVotes:[...votes]}),...args).run();
      if(!updated.meta.changes)continue;
    }
    wake(db,code);
    return json(await snapshot(db,await readSnapshot(db,code),player,now()));
  }
  return fail('Votes changed. Please try again.',409);
}

// Only wait on states which previously needed sub-second repeated GETs.
// A local commit wakes listeners directly. Other instances probe compact
// metadata at or below the original delay, never the full answer history.
const waiting=new WeakMap();
function wake(db,code){waiting.get(db)?.get(code)?.wake()}
function nextCheck(db,code,sql,delay){
 let rooms=waiting.get(db);
 if(!rooms){rooms=new Map();waiting.set(db,rooms)}
 const current=rooms.get(code);
 if(current)return current.sql===sql?current.promise:null;
 const entry={sql};
 entry.promise=new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(false),delay);
   entry.wake=()=>{clearTimeout(timer);resolve(true)};
 }).then(local=>{
   rooms.delete(code);
   return local?null:roomRead(db,sql,code);
 });
 rooms.set(code,entry);
 return entry.promise;
}
function waitKey(view){
 if(view.phase==='lobby')return 'l'+view.players.length;
 if(view.phase==='answer'&&view.submitted)return 'a'+view.round+':'+view.deadline;
 if(view.phase==='finished'&&view.rematch.available)return 'f'+view.rematch.match+':'+view.rematch.ready.join(',');
 return null;
}
function probeSQL(db,phase){
 const extra=phase==='lobby'?',(SELECT COUNT(*) FROM mp_members WHERE code=r.code) AS n':
   phase==='finished'?",COALESCE(json_extract(r.puzzle,'$.mpVotes'),'[]') AS votes":
   db.supportsWatching?",(SELECT until_ms FROM admin_watch WHERE room='multiplayer:'||r.code||':'||r.expires_at) AS watch_until":'';
 return 'SELECT r.code,r.starts_at,r.expires_at'+extra+' FROM mp_rooms r';
}
// This projection never exposes a browser's login cookie or the puzzle.
const socialSQL=`SELECT r.code,r.host,r.expires_at,
  json_extract(r.puzzle,'$.mpChat') AS messages,
  (SELECT json_group_array(json_array(player,name,rowid,joined_at)) FROM mp_members WHERE code=r.code) AS members
  FROM mp_rooms r`;
async function readSocial(env,code,player,time){
  const db=env.DB;
  const sql=supportsProfiles(db)?socialSQL.replace('rowid,joined_at','rowid,joined_at,(SELECT cosmetics FROM diver_profiles WHERE player=mp_members.player)'):socialSQL;
  const row=env.PLATFORM==='vercel'?await roomRead(db,sql,code):await db.prepare(sql+' WHERE r.code=?').bind(code).first();
  if(!row||row.expires_at<=time)return fail('Room expired.',404);
  const members=JSON.parse(row.members);
  if(!members.some(([id])=>id===player))return fail('You are no longer in this room.',403);
  const players=members.map(([id,name,seat,joined,style])=>({name,medals:publicMedals(style),me:id===player,host:id===row.host,
    ...(player===row.host&&id!==player?{seat,joined}:{})}));
  const messages=JSON.parse(row.messages||'[]').map(({id,name,message,author})=>({id,name,message,me:author===player,host:author===row.host}));
  return json({players,messages});
}
async function changeSocial(db,initial,player,data,now){
  const {code,host}=initial;
  const kick=data.action==='kick';
  if(kick&&player!==host)return fail('Only the host can remove players.',403);
  const message=typeof data.message==='string'?data.message.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim():'';
  if(!kick&&(data.action!=='chat'||!message||message.length>160))return fail('Enter a message of 1–160 characters.');
  const target=kick&&Number.isSafeInteger(data.seat)&&Number.isSafeInteger(data.joined)?
    await db.prepare('SELECT player FROM mp_members WHERE code=? AND rowid=? AND joined_at=? AND name=?').bind(code,data.seat,data.joined,String(data.name)).first():null;
  if(kick&&(!target||target.player===host))return fail('Select another player.',409);
  // Compare and swap so messages, removals and simultaneous votes cannot overwrite each other.
  for(let n=0;n<8;n++){
    const room=n?await getRoom(db,code):initial,time=now();
    if(!room||room.expires_at<=time)return fail('Room expired.',404);
    const state=JSON.parse(room.puzzle),chat=state.mpChat||[];
    if(state.mpKicked?.includes(player))return fail('You are no longer in this room.',403);
    if(kick){
      const id=target.player;
      if(state.mpKicked?.includes(id))return fail('Already removed.',409);
      state.mpKicked=[...(state.mpKicked||[]),id];
      state.mpVotes=(state.mpVotes||[]).filter(p=>p!==id);
      state.mpChat=chat.filter(m=>m.author!==id);
      const guard='EXISTS (SELECT 1 FROM mp_rooms WHERE code=? AND puzzle=? AND host=?)';
      const args=[code,id,code,room.puzzle,player];
      const [,removed]=await db.batch([
        db.prepare('DELETE FROM mp_answers WHERE code=? AND player=? AND '+guard).bind(...args),
        db.prepare('DELETE FROM mp_members WHERE code=? AND player=? AND '+guard).bind(...args),
        db.prepare('UPDATE mp_rooms SET puzzle=? WHERE code=? AND puzzle=? AND host=?').bind(JSON.stringify(state),code,room.puzzle,player)
      ]);
      if(!removed.meta.changes)continue;
      wake(db,code);
    }else{
      const sender=await getMember(db,code,player);
      if(!sender)return fail('Join the room first.',403);
      if(chat.some(m=>m.author===player&&time-m.at<1800))return fail('Wait a moment before sending again.',429);
      state.mpChatSeq=(state.mpChatSeq||0)+1;
      state.mpChat=[...chat,{id:state.mpChatSeq,author:player,name:sender.name,message,at:time}].slice(-40);
      const sent=await db.prepare('UPDATE mp_rooms SET puzzle=? WHERE code=? AND puzzle=?').bind(JSON.stringify(state),code,room.puzzle).run();
      if(!sent.meta.changes)continue;
    }
    return json({ok:true});
  }
  return fail('Room busy. Try again.',409);
}

export async function multiplayer(request,env,url,player,{puzzleFor,limit,now=Date.now}){
  const db=env.DB,path=url.pathname;
  if(request.method==='GET'&&path==='/api/multiplayer/social'){
    const code=cleanCode(url.searchParams.get('code'));
    if(!validCode(code)||!player)return fail('Room not found.',404);
    return readSocial(env,code,player,now());
  }
  if(request.method==='GET'&&path==='/api/multiplayer/status'){
    const code=cleanCode(url.searchParams.get('code'));
    if(!validCode(code)||!player)return fail('Room not found.',404);
    const sql=db.supportsWatching?rosterSQL.replace('SELECT r.*,',
      "SELECT r.*, (SELECT until_ms FROM admin_watch WHERE room='multiplayer:'||r.code||':'||r.expires_at) AS watch_until,"):rosterSQL;
    const read=()=>env.PLATFORM==='vercel'?roomRead(db,sql,code):db.prepare(sql+' WHERE r.code=?').bind(code).first();
    const known=url.searchParams.get('wait');
    let room=await read();
    for(let pass=0;pass<2;pass++){
      // The batch is internal. Check membership in the very same snapshot,
      // including after every change and before returning a personalized view.
      if(!room||room.expires_at<=now()||!decodeRoom(room).roster.some(m=>m[1]===player))
        return fail('Room not found or expired. Join again.',404);
      const view=await snapshot(db,room,player,now());
      if(pass||env.PLATFORM!=='vercel'||!known||known!==waitKey(view))return json(view);
      const voteEnd=view.phase==='finished'?room.expires_at-5000-7*SLOT_MS:Infinity;
      const until=Math.min(now()+7200,room.expires_at,view.deadline??Infinity,voteEnd);
      const probe=probeSQL(db,view.phase);
      for(let i=0;i<10&&!request.signal.aborted&&now()<until;i++){
        const interval=view.phase==='finished'&&!view.rematch.ready.length?1500:740;
        const changed=await nextCheck(db,code,probe,Math.min(interval,until-now()));
        if(!changed||changed.starts_at!==room.starts_at||changed.expires_at!==room.expires_at||
           changed.n!==undefined&&changed.n!==view.players.length||
           changed.votes!==undefined&&changed.votes!==JSON.stringify(decodeRoom(room).puzzle.mpVotes||[])||
           changed.watch_until!==undefined&&changed.watch_until!==room.watch_until)break;
        if(i===9||now()>=until){
          if(now()>=voteEnd||now()>=room.expires_at||view.deadline&&now()>=view.deadline)break;
          return json({unchanged:true,serverNow:now(),watchUntil:room.watch_until});
        }
      }
      if(request.signal.aborted)return new Response(null,{status:204});
      room=await read();
    }
  }
  if(request.method!=='POST')return fail('Unknown endpoint.',404);
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail('Cross-origin requests are not accepted.',403);
  if(Number(request.headers.get('Content-Length')||0)>2000)return fail('Request too large.',413);
  if(!await limit(env,request,player))return fail('Too many requests. Try again shortly.',429);
  let data;
  try{const raw=await request.text();if(raw.length>2000)return fail('Request too large.',413);data=JSON.parse(raw);}
  catch{return fail('Invalid request.');}
  if(!data||typeof data!=='object'||Array.isArray(data))return fail('Invalid request.');
  const id=player||crypto.randomUUID(),name=env.ROOM_ADMIN_JOIN?'OpenKrillion Admin':cleanName(data.name).replace(/^OpenKrillion Admin$/i,'Diver'),code=cleanCode(data.code);
  if(path==='/api/multiplayer/create'){
    if(!name)return fail('Enter a display name.');
    const selection=data.edition==='daily'?'daily':'random';
    // Defer the random draw until the roster is known.
    const puzzle=selection==='random'&&env.HISTORICAL_ARCHIVE==='true'
      ?{pendingDraw:true,source:'Random historical dive'}:await puzzleFor(env,selection);
    if(!puzzle)return fail('Today’s Daily Dive is pending. Choose random historical practice.',409);
    const created=now();await cleanup(db,created);
    // Room-specific snapshot prevents a midnight refresh from changing questions mid-game.
    for(let attempt=0;attempt<3;attempt++){
      const code=roomCode();
      const result=await db.prepare('INSERT OR IGNORE INTO mp_rooms(code,host,puzzle,created_at,expires_at) VALUES(?,?,?,?,?)').bind(code,id,JSON.stringify(puzzle),created,created+ROOM_MS).run();
      if(!result.meta.changes)continue;
      await db.prepare('INSERT INTO mp_members(code,player,name,joined_at) VALUES(?,?,?,?)').bind(code,id,name,created).run();
      return json(await snapshot(db,await readSnapshot(db,code),id,now()),201,cookie(id,url));
    }
    return fail('Could not create room. Try again.',503);
  }
  if(!validCode(code))return fail('Enter a valid eight-character room code.');
  const room=await getRoom(db,code);
  if(!room||room.expires_at<=now())return fail('Room not found or expired.',404);
  if(path==='/api/multiplayer/join'){
    if(JSON.parse(room.puzzle).mpKicked?.includes(id))return fail('The host removed you from this room.',403);
    if(env.ROOM_ADMIN_JOIN&&await getMember(db,code,id))return fail('You already have a seat.',409);
    if(!await getMember(db,code,id)){
      if(!name)return fail('Enter a display name.');
      // A single conditional insert enforces capacity and prevents joining after start.
      await db.prepare('INSERT OR IGNORE INTO mp_members(code,player,name,joined_at) SELECT code,?,?,? FROM mp_rooms WHERE code=? AND starts_at IS NULL AND expires_at>? AND NOT EXISTS (SELECT 1 FROM json_each(puzzle,\'$.mpKicked\') WHERE value=?) AND (SELECT COUNT(*) FROM mp_members WHERE code=?)<?').bind(id,name,now(),code,now(),id,code,MAX_PLAYERS).run();
      if(!await getMember(db,code,id))return fail('Room is full or the game has already started.',409);
    }
    wake(db,code);
    return json(await snapshot(db,await readSnapshot(db,code),id,now()),200,cookie(id,url));
  }
  if(!player||!await getMember(db,code,player))return fail('Join the room first.',403);
  if(path==='/api/multiplayer/social')return changeSocial(db,room,player,data,now);
  if(path==='/api/multiplayer/rematch')return vote(env,room,player,data,now,puzzleFor);
  if(path==='/api/multiplayer/start'){
    if(room.host!==player)return fail('Only the host can start.',403);
    let draw={};
    if(room.starts_at===null&&JSON.parse(room.puzzle).pendingDraw){
      const members=(await db.prepare('SELECT player FROM mp_members WHERE code=?').bind(code).all()).results.map(m=>m.player);
      if(members.length<2)return fail('At least two players are needed.',409);
      const selected=await puzzleFor(env,'random',[],members);
      if(!selected)return fail('No dive available. Try again.',503);
      draw={...selected,pendingDraw:null};
    }
    const start=now()+5000;
    // Merge the draw into the latest row so concurrent messages survive.
    const started=await db.prepare('UPDATE mp_rooms SET starts_at=?,puzzle=json_patch(puzzle,?) WHERE code=? AND host=? AND starts_at IS NULL AND expires_at>? AND (SELECT COUNT(*) FROM mp_members WHERE code=?)>=2').bind(start,JSON.stringify(draw),code,player,start+7*SLOT_MS,code).run();
    wake(db,code);
    const fresh=await readSnapshot(db,code);
    if(started.meta.changes&&env.HISTORICAL_ARCHIVE==='true')await rememberGroup(db,JSON.parse(fresh.roster).map(m=>m[1]),JSON.parse(fresh.puzzle).originalDate);
    if(fresh.starts_at===null)return fail('At least two players are needed, or the room is expiring.',409);
    return json(await snapshot(db,fresh,player,now()));
  }
  if(path==='/api/multiplayer/answer'){
    const time=now(),stage=clock(room.starts_at,time);
    if(stage.phase!=='answer'||data.round!==stage.round)return fail('This answer window is closed.',409);
    const existing=await db.prepare('SELECT 1 AS submitted FROM mp_answers WHERE code=? AND player=? AND round=?').bind(code,player,stage.round).first();
    if(existing)return json({accepted:true,alreadySubmitted:true});
    const raw=typeof data.answer==='string'?data.answer.trim().slice(0,256):'';
    if(!raw)return fail('Enter an answer.');
    const puzzle=JSON.parse(room.puzzle),match=await resolveAnswer(db,puzzle,stage.round,raw);
    if(!match)return json({rejected:true,message:'No echo. Try another answer.'});
    // No score or rarity is exposed until this round ends. One accepted answer per player.
    // Commit the answer and early round closure in one transaction. The original
    // clock anchor is a compare-and-swap guard against concurrent or stale requests.
    const acceptedAt=now();
    if(acceptedAt>=stage.deadline)return fail('This answer window is closed.',409);
    const remaining=stage.deadline-acceptedAt;
    const [insert]=await db.batch([
      db.prepare('INSERT OR IGNORE INTO mp_answers(code,player,round,answer,tier,score) SELECT code,?,?,?,?,? FROM mp_rooms WHERE code=? AND starts_at=? AND EXISTS (SELECT 1 FROM mp_members WHERE code=? AND player=?)').bind(player,stage.round,match.answer,match.tier,TIERS[match.tier].score,code,room.starts_at,code,player),
      db.prepare('UPDATE mp_rooms SET starts_at=starts_at-? WHERE code=? AND starts_at=? AND (SELECT COUNT(*) FROM mp_answers WHERE code=? AND round=?)=(SELECT COUNT(*) FROM mp_members WHERE code=?)').bind(remaining,code,room.starts_at,code,stage.round,code)
    ]);
    wake(db,code);
    const fresh=await readSnapshot(db,code);
    if(!insert.meta.changes){
      const duplicate=await db.prepare('SELECT 1 AS submitted FROM mp_answers WHERE code=? AND player=? AND round=?').bind(code,player,stage.round).first();
      if(!duplicate)return fail('This answer window is closed.',409);
    }
    return json({accepted:true,alreadySubmitted:!insert.meta.changes,state:await snapshot(db,fresh,player,now())});
  }
  return fail('Unknown endpoint.',404);
}
