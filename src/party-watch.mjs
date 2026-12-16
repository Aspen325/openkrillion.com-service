// Share only the next version check on this instance. No response, roster
// or authorization is cached across users. Turso remains authoritative.
import {roomRead} from './room-reads.mjs';
const pending=new WeakMap();
export function notifyChange(db,code){
 pending.get(db)?.get(code)?.wake();
}
function nextVersion(db,code){
 let rooms=pending.get(db);
 if(!rooms){rooms=new Map();pending.set(db,rooms)}
 if(!rooms.has(code)){
  const check={};
  check.read=new Promise(resolve=>{
   const timer=setTimeout(resolve,440);
   check.wake=()=>{clearTimeout(timer);resolve(true)};
  }).then(changed=>changed?null:roomRead(db,db.supportsWatching?
    "SELECT r.code,version,(SELECT until_ms FROM admin_watch WHERE room='party:'||r.code||':'||r.expires_at) AS watch_until FROM party_rooms r":
    'SELECT r.code,version FROM party_rooms r',code))
   .finally(()=>rooms.delete(code));
  rooms.set(code,check);
 }
 return rooms.get(code).read;
}
export async function waitForChange(db,code,version,signal,until,watchUntil){
 // Never send a deadline to the browser. Re-enter normal membership and
 // expiry checks after a change, including writes from another instance.
 for(let i=0;i<18&&!signal.aborted&&Date.now()<until;i++){
  const row=await nextVersion(db,code);
  if(!row||row.version!==version)return true;
  // Notify on observer arrival and renew the badge before its lease expires.
  if(row.watch_until>Date.now()&&(!watchUntil||watchUntil-Date.now()<5000&&row.watch_until>watchUntil))return true;
 }
 return false;
}
