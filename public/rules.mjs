export const TIERS = {
  plankton: { name: 'Plankton', score: 10, emoji: '🫧', color: '#8fa3c4', blurb: 'The answer everyone blurts out.' },
  tooclever: { name: 'Too Clever', score: 15, emoji: '🤡', color: '#ff9f43', blurb: 'The obscure answer the whole school thought of.' },
  schooler: { name: 'Schooler', score: 30, emoji: '🐟', color: '#4de3ff', blurb: 'Solid — swims with the school.' },
  rare: { name: 'Rare', score: 60, emoji: '🦑', color: '#ff5252', blurb: 'An uncommon answer. Nice pull.' },
  deepcut: { name: 'Deep Cut', score: 85, emoji: '🏮', color: '#9d7bff', blurb: 'True obscurity. Few go this deep.' },
  krillion: { name: 'One in a Krillion', score: 100, emoji: '🌟', color: '#ffd166', blurb: 'The designated gem. Trench floor.' },
};
export const BANDS = [
  { min: 0, max: 150, tier: 'plankton', name: 'Plankton', text: 'Plenty of ocean left down there.' },
  { min: 151, max: 250, tier: 'schooler', name: 'Schooler', text: 'Swimming with the school.' },
  { min: 251, max: 350, tier: 'rare', name: 'Rare', text: 'Below the thermocline. Nice.' },
  { min: 351, max: 449, tier: 'deepcut', name: 'Deep cut', text: 'Seriously deep dive.' },
  { min: 450, max: 700, tier: 'krillion', name: 'One in a krillion', text: 'Trench dweller. Absurd.' },
];
export const ROUND_MS = 25000;
export const PREVIEW_MS = 3000;
export const ROUNDS = 7;
export const bandFor = score => [...BANDS].reverse().find(b => score >= b.min) || BANDS[0];
export const normalize = value => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const easternDate=new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export function etDate(now = Date.now()) {
  return easternDate.format(new Date(now));
}
export function resetAt(date) {
  const next = new Date(date + 'T12:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
  const day = next.toISOString().slice(0, 10);
  const probe = new Date(day + 'T04:00:00Z');
  return etDate(probe) === day ? probe.getTime() : Date.parse(day + 'T05:00:00Z');
}
// Curated equivalents only: initials are not automatically invented for every answer.
// Keep the two Congos, the two Koreas, and England / the UK distinct.
const aliasGroups = [
  ['Democratic Republic of the Congo', 'Democratic Republic of Congo', 'DR Congo', 'DRC', 'Congo-Kinshasa', 'Congo (Kinshasa)'],
  ['Republic of the Congo', 'Republic of Congo', 'Congo-Brazzaville', 'Congo (Brazzaville)'],
  ['United States', 'United States of America', 'USA', 'US', 'U.S.A.'],
  ['United Kingdom', 'United Kingdom of Great Britain and Northern Ireland', 'UK', 'Great Britain', 'Britain'],
  ['United Arab Emirates', 'UAE'],
  ['Central African Republic', 'CAR'],
  ['South Korea', 'Republic of Korea', 'ROK'],
  ['North Korea', 'Democratic People’s Republic of Korea', 'DPRK'],
  ['China', 'People’s Republic of China', 'PRC'],
  ['Russia', 'Russian Federation'],
  ['Czechia', 'Czech Republic'],
  ['Ivory Coast', 'Côte d’Ivoire', 'Cote d Ivoire'],
  ['Cape Verde', 'Cabo Verde'],
  ['East Timor', 'Timor-Leste'],
  ['Eswatini', 'Swaziland'],
  ['Myanmar', 'Burma'],
  ['Türkiye', 'Turkey'],
  ['Vatican City', 'Vatican City State', 'Vatican'],
  ['The Bahamas', 'Bahamas'],
  ['The Gambia', 'Gambia'],
  ['Saint Kitts and Nevis', 'St Kitts and Nevis'],
  ['Saint Lucia', 'St Lucia'],
  ['Saint Vincent and the Grenadines', 'St Vincent and the Grenadines'],
  ['São Tomé and Príncipe', 'Sao Tome and Principe'],
  ['New York City', 'NYC'],
  ['Washington DC', 'Washington D.C.', 'District of Columbia'],
  ['Los Angeles', 'LA'],
  ['United Nations', 'UN'],
  ['European Union', 'EU'],
  ['North Atlantic Treaty Organization', 'NATO'],
  ['National Aeronautics and Space Administration', 'NASA'],
  ['World Health Organization', 'WHO'],
  ['International Monetary Fund', 'IMF'],
  ['Federal Bureau of Investigation', 'FBI'],
  ['Central Intelligence Agency', 'CIA'],
  ['National Basketball Association', 'NBA'],
  ['National Football League', 'NFL'],
  ['National Hockey League', 'NHL'],
  ['Major League Baseball', 'MLB'],
  ['Massachusetts Institute of Technology', 'MIT'],
  ['University of California Los Angeles', 'UCLA'],
  ['Lord of the Rings', 'The Lord of the Rings', 'LOTR'],
  ['Game of Thrones', 'GOT'],
  ['Grand Theft Auto', 'GTA'],
  ['Dungeons and Dragons', 'D&D', 'DnD'],
  ['Mashed potatoes', 'mashed', 'mash'],
  ['French fries', 'fries'],
  ['Baked potato', 'jacket potato'],
];
const aliases = new Map();
for (const group of aliasGroups) {
  const keys = [...new Set(group.map(normalize))];
  for (const key of keys) aliases.set(key, keys);
}
export const answerKeys = value => {
  const key = normalize(value), withoutThe = /^the\s+/i.test(String(value).trim()) ? normalize(String(value).trim().replace(/^the\s+/i, '')) : key;
  return [...new Set([key, withoutThe, ...(aliases.get(key) || aliases.get(withoutThe) || [])])];
};
// Suggest activity forms without relaxing edit distance for unrelated words.
// Keep the prefix intact, including in compounds such as snowboarding.
const activities = [
  'jump', 'vault', 'throw', 'shoot', 'climb', 'surf', 'board', 'ski',
  'sail', 'row', 'kayak', 'curl', 'wrestle', 'box', 'fence',
  'lift', 'walk', 'hike', 'cycle', 'race', 'ride', 'skate', 'dive',
  'bowl', 'fish', 'hunt', 'dance', 'train', 'kick', 'sprint', 'swing',
].map(verb => [verb, verb.replace(/e$/, '') + 'ing']);
activities.push(['run','running'], ['swim','swimming'], ['put','putting'],
  ['canoe','canoeing']);

export function activityKeys(input) {
  const key = normalize(String(input).trim().replace(/^the\s+/i, ''));
  const variants = new Set();
  for (const [base, gerund] of activities) {
    if (key.endsWith(base)) variants.add(key.slice(0,-base.length) + gerund);
    if (key.endsWith(gerund)) variants.add(key.slice(0,-gerund.length) + base);
  }
  return variants;
}
export const typoAllowance = key => key.length < 4 ? 0 : key.length < 8 ? 1 : 2;
export function distance(a, b, limit = Infinity) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i), previous;
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], previous[j - 2] + 1);
    }
    if (Math.min(...next) > limit) return limit + 1;
    previous = row; row = next;
  }
  return row[b.length];
}
export function matchAnswer(input, answers, activitiesForInput = activityKeys(input)) {
  const key = normalize(input);
  if (!key || key.length > 256) return null;
  const equivalents = new Set(answerKeys(input));
  const allowance = [...equivalents].some(form => aliases.has(form)) ? 0 : typoAllowance(key);
  let bestRank = Infinity, bestDistance = Infinity;
  const best = new Map();
  // Streaming keeps historical lists with hundreds of thousands of entries bounded.
  for (const a of answers) {
    const canonical = normalize(a.answer), identity = aliases.get(canonical)?.[0] || canonical;
    const forms = new Set([canonical, ...(a.aliases || []).map(normalize)]);
    let rank = Infinity, d = Infinity;
    if (canonical === key) { rank = 0; d = 0; }
    else if ([...forms].some(form => equivalents.has(form) || form === key) || answerKeys(a.answer).some(form => equivalents.has(form))) { rank = 1; d = 0; }
    else if (activitiesForInput.size && [...forms].some(form => activitiesForInput.has(form))) { rank = 2; d = 0; }
    else if (bestRank >= 3 && allowance) {
      for (const form of forms) {
        // Short acronyms are exact-only, even when the input is longer.
        if (form.length < 4 || Math.abs(form.length - key.length) > allowance) continue;
        d = Math.min(d, distance(key, form, allowance));
      }
      if (d <= allowance) rank = 3;
    }
    if (!Number.isFinite(rank) || rank > bestRank || (rank === bestRank && d > bestDistance)) continue;
    if (rank < bestRank || d < bestDistance) { best.clear(); bestRank = rank; bestDistance = d; }
    const existing = best.get(identity);
    if (!existing || TIERS[a.tier].score < TIERS[existing.tier].score) best.set(identity, a);
  }
  // Group aliases by answer before checking ties. Duplicate aliases must never
  // hide an equally close, different answer farther down the list.
  return best.size === 1 ? { ...best.values().next().value, correction: bestRank >= 2 } : null;
}
export function shareText(day, results) {
  const score = results.reduce((s, r) => s + r.score, 0);
  return `OpenKrillion #${day} 🦐\n${score}/700 · ${score * 10}m\n${results.map(r => TIERS[r.tier]?.emoji || '⬛').join('')}\nhttps://openkrillion.com`;
}
