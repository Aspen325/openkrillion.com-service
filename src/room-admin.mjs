import {requestRefresh} from './site-control.mjs';
import {partyView} from './party-rules.mjs';
import {watchMultiplayer,clock, MAX_PLAYERS} from './multiplayer.mjs';
import {ensurePresence} from './metrics.mjs';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

const lastWatchSweep=new WeakMap();
export async function roomAdmin(req,env,key,worker){
 const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 const supplied=Buffer.from(req.headers.get('authorization')||'');
 const expected=Buffer.from('Bearer '+key);
 if(!key||expected.length!==supplied.length||!timingSafeEqual(expected,supplied))return reply(401,{error:'Check your room admin password.'});
 const url=new URL(req.url);
 if(!['GET','POST'].includes(req.method))return reply(405,{});
 if(req.method==='POST'&&(req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.get('content-type')!=='application/json'))return reply(403,{});
 const now=Date.now(),db=env.DB;
 if(req.method==='POST' && url.searchParams.has('refresh')){
   const body=await req.json().catch(()=>null);
   if(body?.action!=='refresh-all')return reply(400,{error:'Missing refresh confirmation.'});
   if(!await requestRefresh(db,now))return reply(429,{error:'Wait 30 seconds between refreshes.'});
   return reply(200,{ok:true});
 }
 const sign=value=>createHmac('sha256',key).update('watch:'+value).digest('hex');
 if(req.method==='POST'&&url.searchParams.has('watch')){
   const {token}=await req.json().catch(()=>null)||{};
   const [mode,code,expiry,mac]=String(token).split(':');
   const room=[mode,code,expiry].join(':');
   const expires=Number(expiry);
   if(!db.supportsWatching||mac!==sign(room)||!(expires>now))return reply(403,{error:'Watch link expired.'});
   let game;
   if(mode==='party'){
     const row=await db.prepare('SELECT state,version FROM party_rooms WHERE code=? AND expires_at=?').bind(code,expires).first();
     const s=row&&JSON.parse(row.state);
     if(s&&!s.rated&&s.visibility==='private'&&['playing','pop'].includes(s.phase)){
       const {phase,prompt,players,turn,last}=partyView(s,null,now,row.version);
       game={phase,prompt,players,turn,last};
     }
   }else if(mode==='multiplayer')game=await watchMultiplayer(db,code,expires,now);
   if(!game)return reply(409,{error:'Game ended or unavailable.'});
   const lease=db.prepare('INSERT OR REPLACE INTO admin_watch(room,until_ms) VALUES(?,?)').bind(room,now+12000);
   if(now-(lastWatchSweep.get(db)??0)>30000){
     await db.batch([db.prepare('DELETE FROM admin_watch WHERE until_ms<?').bind(now),lease]);
     lastWatchSweep.set(db,now);
   }else await lease.run();
   return reply(200,game);
 }
 await ensurePresence(db);
 const [signals,party,mp]=await Promise.all([
   db.prepare("SELECT room,mode FROM live_play WHERE seen>unixepoch()-50 AND room<>'' GROUP BY room,mode").all(),
   db.prepare(`SELECT code,expires_at,json_extract(state,'$.capacity') AS capacity,
    json_extract(state,'$.phase') AS phase,json_extract(state,'$.visibility') AS visibility,
    json_extract(state,'$.rated') AS rated,
    (SELECT json_group_array(json_extract(value,'$.name')) FROM json_each(state,'$.players')) AS names,
    (SELECT json_group_array(json_extract(value,'$.name')) FROM json_each(state,'$.players')
      WHERE json_extract(value,'$.seen')>?) AS waiting
    FROM party_rooms WHERE expires_at>? AND json_extract(state,'$.phase') IN ('lobby','playing','pop','finished')
    ORDER BY expires_at DESC`).bind(now-90000,now).all(),
   db.prepare(`SELECT r.code,r.expires_at,r.starts_at,max(m.joined_at) AS joined,json_group_array(m.name) AS names
    FROM mp_rooms r JOIN mp_members m ON r.code=m.code WHERE r.expires_at>?
    GROUP BY r.code,r.expires_at,r.starts_at ORDER BY r.expires_at DESC`).bind(now).all()
 ]);
 const live=new Set(signals.results.map(r=>r.mode+':'+r.room));
 const rooms=[];
 for(const [mode,list] of [['party',party],['multiplayer',mp]])for(const row of list.results){
   const phase=mode==='party'?row.phase:clock(row.starts_at,now).phase;
   const lobby=phase==='lobby';
   const hash=createHash('sha256').update(row.code).digest('hex').slice(0,32);
   const signal=(mode==='party'?'Party':'Multiplayer')+(lobby?' lobby':'');
   const recent=live.has(signal+':'+hash);
   const waiting=mode==='party'?JSON.parse(row.waiting).length>0:recent||row.joined>now-50000;
   const group=lobby?(waiting?'waiting':'earlier'):phase!=='finished'&&recent?'playing':'earlier';
   const names=JSON.parse(lobby&&mode==='party'&&waiting?row.waiting:row.names).map(name=>typeof name==='string'?name:'Diver');
   if(!names.length)continue;
   const capacity=mode==='party'?row.capacity||16:MAX_PLAYERS;
   const visibility=mode==='multiplayer'?'private':row.rated?'rated':row.visibility;
   const joinable=group==='waiting'&&visibility==='private'&&names.length<capacity;
   const id=joinable?createHmac('sha256',key).update(mode+':'+row.code+':'+row.expires_at).digest('hex'):null;
   const ref=mode+':'+row.code+':'+row.expires_at;
   const watch=db.supportsWatching&&visibility==='private'&&!lobby&&phase!=='finished'?ref+':'+sign(ref):undefined;
   rooms.push({id,watch,mode,code:row.code,seats:names.length,names,capacity,visibility,phase,group,created:row.expires_at-7200000});
 }
 if(req.method==='GET')return reply(200,rooms.sort((a,b)=>b.created-a.created).map(({code,...info})=>info));
 const data=await req.json().catch(()=>null);
 const target=rooms.find(r=>r.id&&r.id===data?.id);
 if(!target)return reply(409,{error:'Lobby unavailable. Refresh the list.'});
 const headers=new Headers(req.headers);
 for(const name of ['authorization','content-length','transfer-encoding'])headers.delete(name);
 const join=new Request(new URL('/api/'+target.mode+'/join',url),{method:'POST',headers,body:JSON.stringify({code:target.code,name:'OpenKrillion Admin'})});
 const result=await worker.fetch(join,{...env,ROOM_ADMIN_JOIN:true},{});
 if(!result.ok)return result;
 const response=reply(200,{path:'/'+target.mode+'.html?room='+encodeURIComponent(target.code)});
 const cookie=result.headers.get('set-cookie');
 if(cookie)response.headers.set('Set-Cookie',cookie);
 return response;
}
