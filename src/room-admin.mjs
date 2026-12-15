import {createHmac,timingSafeEqual} from 'node:crypto';

export async function roomAdmin(req,env,key,worker){
 const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 const supplied=Buffer.from(req.headers.get('authorization')||'');
 const expected=Buffer.from('Bearer '+key);
 if(!key||expected.length!==supplied.length||!timingSafeEqual(expected,supplied))return reply(401,{error:'Check your room admin password.'});
 const url=new URL(req.url);
 if(!['GET','POST'].includes(req.method))return reply(405,{});
 if(req.method==='POST'&&(req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.get('content-type')!=='application/json'))return reply(403,{});
 const now=Date.now(),db=env.DB;
 const [party,mp]=await Promise.all([
   db.prepare(`SELECT code,expires_at,json_extract(state,'$.capacity') AS capacity,
    (SELECT count(*) FROM json_each(state,'$.players') WHERE coalesce(json_extract(value,'$.seen'),?)>?) AS seats
    FROM party_rooms WHERE expires_at>? AND json_extract(state,'$.phase')='lobby'
    AND json_extract(state,'$.visibility')='private' AND NOT coalesce(json_extract(state,'$.rated'),0)
    ORDER BY expires_at DESC LIMIT 100`).bind(now,now-90000,now).all(),
   db.prepare(`SELECT r.code,r.expires_at,12 AS capacity,count(m.player) AS seats
    FROM mp_rooms r JOIN mp_members m ON r.code=m.code WHERE r.expires_at>? AND r.starts_at IS NULL
    GROUP BY r.code,r.expires_at ORDER BY r.expires_at DESC LIMIT 100`).bind(now).all()
 ]);
 const rooms=[];
 for(const [mode,list] of [['party',party],['multiplayer',mp]])for(const row of list.results){
   const capacity=row.capacity||16;
   if(row.seats<1||row.seats>=capacity)continue;
   const id=createHmac('sha256',key).update(mode+':'+row.code+':'+row.expires_at).digest('hex');
   rooms.push({id,mode,code:row.code,seats:row.seats,capacity,created:row.expires_at-7200000});
 }
 if(req.method==='GET')return reply(200,rooms.map(({code,...info})=>info));
 const data=await req.json().catch(()=>null);
 const target=rooms.find(r=>r.id===data?.id);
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
