import {deliver} from './metric-delivery.mjs';
import { inject } from '@vercel/analytics';

const blocked = navigator.globalPrivacyControl || navigator.doNotTrack==='1';
const choice = document.getElementById('allow-stats');
let enabled=false;
try { enabled=!blocked && localStorage.getItem('ok:no-stats')!=='1'; } catch {}
if(choice){
  choice.checked=enabled;
  choice.disabled=!!blocked;
  choice.onchange=()=>{
    try { localStorage.setItem('ok:no-stats',choice.checked?'0':'1'); location.reload(); }
    catch { choice.checked=enabled; }
  };
}
// Production builds also run the browser audit on a local loopback server.
// Never inject tracking into automated browsers or local development.
if (enabled && process.env.VERCEL_ENV === 'production' && !navigator.webdriver && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  // A browser shares one short-lived slot across tabs. Only the visible page refreshes it.
  let previous='',pending=false,refreshAt=0;
  const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  async function pulse(force=false){
    if(document.hidden||pending||!window.okPlay)return;
    pending=true;
    try{
      const [mode,code]=window.okPlay();
      if(!force && previous===mode+code&&Date.now()<refreshAt)return;
      const now=Date.now();
      let slot=JSON.parse(localStorage.getItem('ok:live')||'null');
      if(!slot||now-slot.time>60000)slot={id:hex(crypto.getRandomValues(new Uint8Array(16)))};
      localStorage.setItem('ok:live',JSON.stringify({id:slot.id,time:now}));
      const room=code?hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))).slice(0,16)):'';
      const res=await fetch('/api/metrics',{method:'POST',headers:{'Content-Type':'application/json'},
        credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000),
        body:JSON.stringify({visitor:slot.id,mode,room})});
      if(res.ok){previous=mode+code;refreshAt=now+20000;if(now<cutoff)showInvite((await res.json())?.ticket);}
    }catch{}finally{pending=false}
  }
  const cutoff=Date.parse('2026-12-16T04:40:00Z');
  const closes=Date.parse('2026-12-16T06:00:00Z');
  const key='ok:boardInvite';
  function showInvite(ticket){
    if(!ticket||Date.now()>=closes||localStorage.getItem(key)==='done'||document.getElementById('boardInvite'))return;
    localStorage.setItem(key,ticket);
    const box=document.createElement('aside');
    box.id='boardInvite';
    box.style.cssText='position:fixed;top:calc(var(--site-banner-height,32px) + 8px);right:10px;width:min(325px,92vw);box-sizing:border-box;background:#082741;color:white;border:1px solid #65efdc;border-radius:14px;padding:12px;z-index:99999;font:15px/1.4 system-ui;max-height:60dvh;overflow:auto;box-shadow:0 6px 30px #0018';
    box.innerHTML=`<details open><summary style="cursor:pointer;color:#65efdc">Leaderboard feedback</summary>
    <p>hi, you are one of three people playing right now. Would you do me a favor and try out the leaderboard and then tell me what you think. Thanks.</p>
    <textarea maxlength="300" rows="3" aria-label="Private feedback to admin" placeholder="Reply privately to the admin" style="width:100%;box-sizing:border-box;font:16px system-ui;color:#082741;background:white"></textarea>
    <button type="button">Send</button> <button type="button">Dismiss</button><div role="status"></div></details>`;
    const [send,dismiss]=box.querySelectorAll('button'), input=box.querySelector('textarea'),status=box.querySelector('[role=status]');
    box.onkeydown=box.onkeyup=e=>e.stopPropagation();
    dismiss.onclick=()=>{localStorage.setItem(key,'done');box.remove()};
    send.onclick=async()=>{
      const message=input.value.trim();
      if(!message){status.textContent='Write a reply first.';return}
      send.disabled=true;
      try{
        const r=await fetch('/api/metrics?feedback=1',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,message}),signal:AbortSignal.timeout(9000)});
        if([403,410].includes(r.status)){status.textContent='This invitation has closed.';return}
        if(!r.ok)throw Error();
        localStorage.setItem(key,'done');box.textContent='Thanks! Your reply was sent.';setTimeout(()=>box.remove(),3000);
      }catch{status.textContent='Couldn’t send. Try again.';send.disabled=false}
    };
    document.body.append(box);
    setTimeout(()=>box.remove(),closes-Date.now());
  }
  try{if(Date.now()<closes)showInvite(localStorage.getItem(key));else localStorage.removeItem(key)}catch{}
  setInterval(()=>pulse(),2000);
  document.addEventListener('visibilitychange',()=>pulse(true));
  addEventListener('pageshow',()=>pulse(true));
  const queue=[];
  let timer;
  function flush(){
    clearTimeout(timer); timer=null;
    if(!queue.length)return;
    void deliver(queue.splice(0,32),hex(crypto.getRandomValues(new Uint8Array(16))));
  }
  const count=window.okMetric=(event)=>{
    queue.push(event);
    if(queue.length>=32) flush();
    else timer??=setTimeout(flush,8000);
  };
  const page=({'/':'Home','/about':'About','/privacy':'Privacy','/party':'Party','/multiplayer':'Multiplayer','/party.html':'Party','/multiplayer.html':'Multiplayer'})[location.pathname];
  if(page)count('Page:'+page);
  count('Screen:'+(innerWidth<640?'Small':innerWidth<1100?'Medium':'Large'));
  try {
    const day=Math.floor(Date.now()/86400000);
    const last=Number(localStorage.getItem('ok:last-day'));
    const gap=day-last;
    count('Visit:'+(!last?'First':gap<=0?'Same day':gap===1?'Next day':gap<=7?'Within week':'Later'));
    localStorage.setItem('ok:last-day',String(day));
  }catch{}
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
  addEventListener('load',()=>{
    const ms=performance.now();
    count('Load:'+(ms<1500?'Fast':ms<4000?'Moderate':'Slow'));
  },{once:true});
  for(const [type,label] of Object.entries({error:'Script',unhandledrejection:'Promise',offline:'Offline'}))
    addEventListener(type,()=>count('Problem:'+label),{once:true});
  let seconds=0;
  const clock=setInterval(()=>{
    if(document.hidden)return;
    seconds+=5;
    if([30,120,300,600,1200].includes(seconds)) count('Active:'+(seconds===30?'30s':seconds/60+'m'));
    if(seconds>=1200)clearInterval(clock);
  },5000);
  inject({
    ...VERCEL_ANALYTICS_OPTIONS,
    beforeSend(event) {
      // Private room invitations include a ?room= code.
      const url = new URL(event.url, location.origin);
      return { ...event, url: url.origin + url.pathname };
    },
  });
}
