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
  const queue=[];
  let timer;
  function flush(){
    clearTimeout(timer); timer=null;
    if(!queue.length)return;
    fetch('/api/metrics',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(queue.splice(0,32)),keepalive:true,referrerPolicy:'no-referrer'}).catch(()=>{});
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
