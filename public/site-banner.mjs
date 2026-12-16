const messages = [
  'bring back lumpyoctopus777',
  'coopbears is one in a krillion ❤️',
  'for $20, ask Timmy Walters how Milo is doing',
  'Niko Niko Nikolai',
  'finals suck, play krillion instead',
  'fun fact: nobody in Barrington high school has ever scored higher than 480 on krillion',
  'OpenKrillion is also available at openkrillion2.vercel.app (in case this one goes away)',
  'portal 2 is the best game oat',
  'if every bhs student gave me 18 cents, I could run this for free for a year',
  'the secret code is ‘cbass’',
];
const pinnedMessage = null;
const interval = 10 * 60 * 1000;
export const bannerConfig = {messages, pinnedMessage};
if (typeof document !== 'undefined') startBanner();

function startBanner() {
let config = bannerConfig;
const banner = document.getElementById('site-banner');
let timer;

// Use the same ten-minute slots across pages, including after a tab sleeps.
function refresh() {
  clearTimeout(timer);
  const now = Date.now();
  const message = config.pinnedMessage ?? config.messages[Math.floor(now / interval) % config.messages.length];
  if (banner.textContent !== message) banner.textContent = message;
  if (config.pinnedMessage == null) timer = setTimeout(refresh, interval - (now % interval));
}

refresh();
window.addEventListener('pageshow', refresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});

// Reserve the actual height when a long message wraps or the font loads.
new ResizeObserver(() => {
  document.body.style.setProperty('--site-banner-height', banner.offsetHeight + 'px');
}).observe(banner);

let last, tag='', pending = false;
async function read(){
  const combined=await window.okControlPulse?.(tag);
  if(combined?.generation!=null)return combined;
  const res=await fetch('/api/metrics?control=1&tag='+encodeURIComponent(tag),{
    cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(8000)
  });
  if(res.ok)return res.json();
}
// Share only public control data. An opted-out tab never sends presence.
// Always get a fresh baseline so a reload cannot replay a previous command.
async function shared(){
  if(last===undefined||!globalThis.navigator?.locks)return read();
  return navigator.locks.request('ok:controls',async()=>{
    let recent;
    try{recent=JSON.parse(localStorage.getItem('ok:controls'))}catch{}
    const age=Date.now()-recent?.time;
    if(age>=0&&age<14000&&recent.data?.tag===tag&&recent.data.generation>=last)return recent.data;
    const time=Date.now();
    const data=await read();
    if(Number.isSafeInteger(data?.tag)){
      // Persist only generation and configuration fingerprint.
      const {generation,tag}=data;
      try{localStorage.setItem('ok:controls',JSON.stringify({time,data:{generation,tag}}))}catch{}
    }
    return data;
  });
}
async function poll() {
  if (document.hidden || pending) return;
  pending = true;
  try {
    const {generation, banner: next,tag: version} = await shared()??{};
    if (!Number.isSafeInteger(generation) || generation < 0) return;
    // The first successful response establishes a baseline for this page.
    if (last !== undefined && generation > last) {
      last = generation;
      location.reload();
      return;
    }
    if (last !== undefined && generation < last) return;
    last = generation;
    if (Array.isArray(next?.messages) && next.messages.length &&
        next.messages.every(m => typeof m === 'string') &&
        (next.pinnedMessage === null || typeof next.pinnedMessage === 'string')) {
      if(Number.isSafeInteger(version))tag=version;
      config = next;
      refresh();
    }
  } catch { /* Retain the last working banner when offline. */ }
  finally { pending = false; }
}
// Defer until the page module registers its optional presence callback.
Promise.resolve().then(poll);
setInterval(poll, 15000);
document.addEventListener('visibilitychange', poll);
window.addEventListener('pageshow', e => { if (e.persisted) poll(); });
}
