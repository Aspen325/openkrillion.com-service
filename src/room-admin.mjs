import {clock, MAX_PLAYERS} from './multiplayer.mjs';
import {presence} from './metrics.mjs';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

export async function roomAdmin(req,env,key,worker){
 const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 const supplied=Buffer.from(req.headers.get('authorization')||'');
 const expected=Buffer.from('Bearer '+key);
 if(!key||expected.length!==supplied.length||!timingSafeEqual(expected,supplied))return reply(401,{error:'Check your room admin password.'});
 const url=new URL(req.url);
 if(!['GET','POST'].includes(req.method))return reply(405,{});
 if(req.method==='POST'&&(req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.get('content-type')!=='application/json'))return reply(403,{});
 const now=Date.now(),db=env.DB;
 await db.prepare(presence).run();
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
   rooms.push({id,mode,code:row.code,seats:names.length,names,capacity,visibility,phase,group,created:row.expires_at-7200000});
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
