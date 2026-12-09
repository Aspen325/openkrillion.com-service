const vercel = typeof process !== 'undefined' && process.env.VERCEL === '1';
function deploymentOrigin() {
  if (!vercel) return 'https://openkrillion.com';
  const candidate = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://'+process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL ? 'https://'+process.env.VERCEL_URL : '');
  try { const u=new URL(candidate); if(u.protocol==='https:' && !u.username && !u.password) return u.origin; } catch {}
  return 'https://openkrillion.com';
}
export const SITE = {
  name: 'OpenKrillion', origin: deploymentOrigin(),
  repository: 'https://github.com/VulcanEon/openkrillion.com-service',
  description: 'Play Krillion online with OpenKrillion, an independent open-source daily trivia game. Seven prompts, 25 seconds each. Think rare, dive deeper, and share your score.',
  title: 'Krillion Game — Play Free Daily Trivia | OpenKrillion',
  languages: ['en', 'zh'], gameplayLanguage: 'en',
  price: { amount: 0, currency: 'USD', label: 'Free to play', checkout: false },
  rounds: 7, previewSeconds: 3, answerSeconds: 25, maxScore: 700, metresPerPoint: 10,
  models: [], credits: false, accounts: false,
  modes: ['daily', 'practice', 'multiplayer', 'puffer-party'],
  features: ['Daily seven-prompt trivia', 'Practice dives', 'Private multiplayer rooms with synchronized rounds and leaderboards', 'Puffer Party with public and private rooms, casual and rated matchmaking, and shared hidden fuse', 'Six rarity tiers', 'Typo correction with confirmation', 'Animated ocean descent', 'Synthesized sound effects', 'Score and depth report', 'Answer review', 'Local history and streaks', 'Shareable results', 'Low-power and colorblind modes'],
  analytics: { plausible: vercel ? '' : 'https://analytics.howtosurvive.ai/js/pa-TN8noFWTdpdOXZHfj4hrX.js' },
};
export const publicConfig = site => ({ name: site.name, origin: site.origin, repository: site.repository, price: site.price, rounds: site.rounds, previewSeconds: site.previewSeconds, answerSeconds: site.answerSeconds, maxScore: site.maxScore, metresPerPoint: site.metresPerPoint, models: site.models, credits: site.credits, accounts: site.accounts, modes: site.modes, features: site.features, languages: site.languages, gameplayLanguage: site.gameplayLanguage });
