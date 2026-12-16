const messages = [
  'bring back lumpyoctopus777',
  'coopbears is one in a krillion ❤️',
  'for $20, ask Timmy Walters how Milo is doing',
  'Niko Niko Nikolai',
  'finals suck, play krillion instead',
  'fun fact: nobody in Barrington high school has ever scored higher than 480 on krillion',
  'OpenKrillion is also available at openkrillion2.vercel.app (in case this one goes away)',
  'portal 2 is the best game oat',
];
const pinnedMessage = 'Luis Castro is playing this game instead of studying right now';
const interval = 10 * 60 * 1000;
const banner = document.getElementById('site-banner');
let timer;

// Use the same ten-minute slots across pages, including after a tab sleeps.
function refresh() {
  clearTimeout(timer);
  const now = Date.now();
  const message = pinnedMessage ?? messages[Math.floor(now / interval) % messages.length];
  if (banner.textContent !== message) banner.textContent = message;
  if (pinnedMessage == null) timer = setTimeout(refresh, interval - (now % interval));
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
