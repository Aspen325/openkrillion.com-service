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
async function snapshot(db,room,player,now) {
  // Read the clock, roster and scores together, including during a rematch.
  // Only the public projection below may leave the server.
  if(!room.roster)room=await readSnapshot(db,room.code);
  const stage=clock(room.starts_at,now);
  const completed=stage.phase==='finished'?7:stage.round===null?0:stage.round+(stage.phase==='intermission'?1:0);
  const revealRound=stage.phase==='intermission'?stage.round:stage.phase==='finished'?6:null;
  const members=JSON.parse(room.roster).map(([name,player,joined_at])=>({name,player,joined_at,score:0}));
  const byId=new Map(members.map(m=>[m.player,m]));
  const revealed=[];
  let mine=null;
  for(const [id,round,score,tier,answer] of JSON.parse(room.scores)){
    if(round<completed)byId.get(id).score+=score;
    if(round===stage.round&&id===player)mine={answer,tier,score};
    if(round===revealRound)revealed.push({player:id,answer,tier,score});
  }
  members.sort((a,b)=>b.score-a.score||a.joined_at-b.joined_at||(a.player<b.player?-1:a.player>b.player?1:0));
  const puzzle=JSON.parse(room.puzzle);
  const revealByPlayer=new Map(revealed.map(r=>[r.player,r]));
  const ordered=[...members].sort((a,b)=>a.joined_at-b.joined_at||a.player.localeCompare(b.player));
  const slots=new Map(ordered.map((m,i)=>[m.player,i]));
  const rematch=stage.phase==='finished'?{
    match:puzzle.mpMatch||0,
    available:room.expires_at>now+5000+7*SLOT_MS,
    ready:members.filter(m=>puzzle.mpVotes?.includes(m.player)).map(m=>slots.get(m.player))
  }:null;
  return {watchUntil:room.watch_until,rematch,revealRound,roundResults:revealRound===null?null:members.map(m=>({name:m.name,me:m.player===player,slot:slots.get(m.player),answer:revealByPlayer.get(m.player)?.answer??null,tier:revealByPlayer.get(m.player)?.tier??null,score:revealByPlayer.get(m.player)?.score??0})),code:room.code,host:room.host===player,serverNow:now,...stage,source:puzzle.source,verifiedDaily:!!puzzle.verifiedDaily,originalDate:stage.phase==='finished'?puzzle.originalDate||null:null,sample:!!puzzle.sample,players:members.map(m=>({name:m.name,me:m.player===player,host:m.player===room.host,slot:slots.get(m.player),score:m.score})),prompt:stage.round===null?null:puzzle.prompts[stage.round].text,submitted:!!mine,ownResult:mine&&stage.phase==='intermission'?mine:null};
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
    if(data.match!==(puzzle.mpMatch||0))return fail('This vote is for a previous dive.',409);
    const votes=new Set(puzzle.mpVotes||[]);
    if(data.ready===votes.has(player))return json(await snapshot(db,room,player,now()));
    if(data.ready)votes.add(player);else votes.delete(player);
    const {n}=await db.prepare('SELECT COUNT(*) AS n FROM mp_members WHERE code=?').bind(code).first();
    const guard='code=? AND starts_at=? AND puzzle=?';
    const args=[code,room.starts_at,room.puzzle];
    if(room.expires_at<=now()+5000+7*SLOT_MS)return fail('Start a new room for another dive.',409);
    if(n>=2&&votes.size===n){
      const next=await puzzleFor(env,'random',[puzzle.originalDate||puzzle.date]);
      if(!next)return fail('No new dive available. Try again.',503);
      const start=now()+5000;
      if(room.expires_at<=start+7*SLOT_MS)return fail('This room is expiring.',409);
      const fresh=JSON.stringify({...next,mpMatch:data.match+1,mpVotes:[]});
      const [,updated]=await db.batch([
        db.prepare('DELETE FROM mp_answers WHERE code=? AND EXISTS (SELECT 1 FROM mp_rooms WHERE '+guard+')').bind(code,...args),
        db.prepare('UPDATE mp_rooms SET puzzle=?,starts_at=? WHERE '+guard).bind(fresh,start,...args)
      ]);
      if(!updated.meta.changes)continue;
    }else{
      const updated=await db.prepare('UPDATE mp_rooms SET puzzle=? WHERE '+guard)
        .bind(JSON.stringify({...puzzle,mpVotes:[...votes]}),...args).run();
      if(!updated.meta.changes)continue;
    }
    return json(await snapshot(db,await readSnapshot(db,code),player,now()));
  }
  return fail('Votes changed. Please try again.',409);
}

export async function multiplayer(request,env,url,player,{puzzleFor,limit,now=Date.now}){
  const db=env.DB,path=url.pathname;
  if(request.method==='GET'&&path==='/api/multiplayer/status'){
    const code=cleanCode(url.searchParams.get('code'));
    if(!validCode(code)||!player)return fail('Room not found.',404);
    const room=await db.prepare((db.supportsWatching?rosterSQL.replace('SELECT r.*,',
      "SELECT r.*, (SELECT until_ms FROM admin_watch WHERE room='multiplayer:'||r.code||':'||r.expires_at) AS watch_until,"):rosterSQL)+` WHERE r.code=? AND r.expires_at>?
      AND EXISTS(SELECT 1 FROM mp_members WHERE code=r.code AND player=?)`).bind(code,now(),player).first();
    if(!room||room.expires_at<=now())return fail('Room not found or expired. Join again.',404);
    return json(await snapshot(db,room,player,now()));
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
    const puzzle=await puzzleFor(env,selection);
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
    if(env.ROOM_ADMIN_JOIN&&await getMember(db,code,id))return fail('You already have a seat.',409);
    if(!await getMember(db,code,id)){
      if(!name)return fail('Enter a display name.');
      // A single conditional insert enforces capacity and prevents joining after start.
      await db.prepare('INSERT OR IGNORE INTO mp_members(code,player,name,joined_at) SELECT code,?,?,? FROM mp_rooms WHERE code=? AND starts_at IS NULL AND expires_at>? AND (SELECT COUNT(*) FROM mp_members WHERE code=?)<?').bind(id,name,now(),code,now(),code,MAX_PLAYERS).run();
      if(!await getMember(db,code,id))return fail('Room is full or the game has already started.',409);
    }
    return json(await snapshot(db,await readSnapshot(db,code),id,now()),200,cookie(id,url));
  }
  if(!player||!await getMember(db,code,player))return fail('Join the room first.',403);
  if(path==='/api/multiplayer/rematch')return vote(env,room,player,data,now,puzzleFor);
  if(path==='/api/multiplayer/start'){
    if(room.host!==player)return fail('Only the host can start.',403);
    const start=now()+5000;
    await db.prepare('UPDATE mp_rooms SET starts_at=? WHERE code=? AND host=? AND starts_at IS NULL AND expires_at>? AND (SELECT COUNT(*) FROM mp_members WHERE code=?)>=2').bind(start,code,player,start+7*SLOT_MS,code).run();
    const fresh=await readSnapshot(db,code);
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
    if(match.correction&&data.confirm!==true)return json({correction:match.answer});
    // No score or rarity is exposed until this round ends. One accepted answer per player.
    // Commit the answer and early round closure in one transaction. The original
    // clock anchor is a compare-and-swap guard against concurrent or stale requests.
    const acceptedAt=now();
    if(acceptedAt>=stage.deadline)return fail('This answer window is closed.',409);
    const remaining=stage.deadline-acceptedAt;
    const [insert]=await db.batch([
      db.prepare('INSERT OR IGNORE INTO mp_answers(code,player,round,answer,tier,score) SELECT code,?,?,?,?,? FROM mp_rooms WHERE code=? AND starts_at=?').bind(player,stage.round,match.answer,match.tier,TIERS[match.tier].score,code,room.starts_at),
      db.prepare('UPDATE mp_rooms SET starts_at=starts_at-? WHERE code=? AND starts_at=? AND (SELECT COUNT(*) FROM mp_answers WHERE code=? AND round=?)=(SELECT COUNT(*) FROM mp_members WHERE code=?)').bind(remaining,code,room.starts_at,code,stage.round,code)
    ]);
    const fresh=await readSnapshot(db,code);
    if(!insert.meta.changes){
      const duplicate=await db.prepare('SELECT 1 AS submitted FROM mp_answers WHERE code=? AND player=? AND round=?').bind(code,player,stage.round).first();
      if(!duplicate)return fail('This answer window is closed.',409);
    }
    return json({accepted:true,alreadySubmitted:!insert.meta.changes,state:await snapshot(db,fresh,player,now())});
  }
  return fail('Unknown endpoint.',404);
}
