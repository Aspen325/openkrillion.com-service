// A delivery ID identifies one envelope, never a visitor or a room. Do not
// persist detailed events on the device. Retry ambiguous failures with the
// original envelope, including while the page is closing (keepalive).
export function deliver(events,id,send=fetch,retry=setTimeout,attempt=0){
 const again=()=>{
  if(attempt<5)retry(()=>deliver(events,id,send,retry,attempt+1),
   Math.round((800+Math.random()*400)*2**attempt));
 };
 return send('/api/metrics',{
  method:'POST',headers:{'Content-Type':'application/json','X-Event-Batch':id},
  body:JSON.stringify(events),credentials:'omit',keepalive:true,referrerPolicy:'no-referrer',
  signal:AbortSignal.timeout(8000)
 }).then(res=>{
  if(res.status===429||res.status===408||res.status>=500)again();
 },again);
}
