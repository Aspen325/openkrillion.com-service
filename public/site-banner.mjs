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

let last, pending = false;
async function poll() {
  if (document.hidden || pending) return;
  pending = true;
  try {
    const res = await fetch('/api/metrics?control=1', {
      cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(8000)
    });
    if (!res.ok) return;
    const {generation, banner: next} = await res.json();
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
      config = next;
      refresh();
    }
  } catch { /* Retain the last working banner when offline. */ }
  finally { pending = false; }
}
poll();
setInterval(poll, 15000);
document.addEventListener('visibilitychange', poll);
window.addEventListener('pageshow', e => { if (e.persisted) poll(); });
}
