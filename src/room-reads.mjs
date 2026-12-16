// Collect simultaneous reads before dispatch. Never reuse a row after dispatch.
// Only internal, fixed SQL prefixes are accepted. Each consumer must authorize
// and project its own view, and parse its own copy of the immutable JSON.
const queues=new WeakMap();
export function roomRead(db,sql,code){
 let groups=queues.get(db);
 if(!groups){groups=new Map();queues.set(db,groups)}
 let group=groups.get(sql);
 if(!group){
  group=new Map();groups.set(sql,group);
  setTimeout(async()=>{
   if(groups.get(sql)===group)groups.delete(sql);
   const codes=[...group.keys()];
   try{
    const query=sql+' WHERE r.code IN ('+codes.map(()=>'?').join(',')+')';
    const {results}=await db.prepare(query).bind(...codes).all();
    const rows=new Map(results.map(row=>[row.code,row]));
    for(const [key,entry] of group)entry.resolve(rows.get(key));
   }catch(error){for(const entry of group.values())entry.reject(error)}
  },4);
 }
 if(!group.has(code)){
  let resolve,reject;
  const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail});
  group.set(code,{resolve,reject,promise});
  if(group.size>=32)groups.delete(sql);
 }
 return group.get(code).promise;
}
