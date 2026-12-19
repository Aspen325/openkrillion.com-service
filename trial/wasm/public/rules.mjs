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
export function normalize(value) {
  const text = String(value);
  if (/^[a-z0-9]*$/.test(text)) return text;
  if (/^[a-zA-Z0-9]*$/.test(text)) return text.toLowerCase();
  const decomposed = /[^\x00-\x7F]/.test(text)
    ? text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '') : text;
  return decomposed.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}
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
const aliases = new Map(), aliasNames = new Map();
for (const group of aliasGroups) {
  const keys = [...new Set(group.map(normalize))];
  for (const key of keys) aliases.set(key, keys);
  for (const name of group) aliasNames.set(normalize(name), name);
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
export const typoAllowance = key => key.length < 4 ? 0 : key.length < 8 ? 1 : key.length < 14 ? 2 : 3;
const keyboard = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const neighbors = new Map();
for (const [y, row] of keyboard.entries()) {
  for (const [x, letter] of [...row].entries()) {
    const adjacent = new Set([row[x-1], row[x+1]]);
    if (y > 0) adjacent.add(keyboard[y-1][x]).add(keyboard[y-1][x+1]);
    if (y < 2) adjacent.add(keyboard[y+1][x-1]).add(keyboard[y+1][x]);
    neighbors.set(letter, adjacent);
  }
}
// In spelling mode, swaps and repeated keys cost two, ordinary edits cost three.
// Protect word boundaries from arbitrary prefix/suffix changes and completions.
function skipCost(word, i) {
  if (word[i] === word[i-1] || word[i] === word[i+1]) return 2;
  return i === 0 || i === word.length-1 ? Infinity : 3;
}
export function distance(a, b, limit = Infinity, spelling = false) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = [0], previous;
  for (let j = 1; j <= b.length; j++) row[j] = row[j-1] + (spelling ? skipCost(b,j-1) : 1);
  for (let i = 1; i <= a.length; i++) {
    const deletion = spelling ? skipCost(a,i-1) : 1;
    const next = [row[0] + deletion];
    for (let j = 1; j <= b.length; j++) {
      const x = a[i-1], y = b[j-1];
      const change = x === y ? 0 : !spelling ? 1 : neighbors.get(x)?.has(y) ? 3 : Infinity;
      next[j] = Math.min(next[j-1] + (spelling ? skipCost(b,j-1) : 1), row[j] + deletion, row[j-1] + change);
      if (i > 1 && j > 1 && x === b[j-2] && a[i-2] === y) next[j] = Math.min(next[j], previous[j-2] + (spelling ? 2 : 1));
    }
    // A swap can jump over an unreachable row, especially at the start.
    if (Math.min(...next) > limit && Math.min(...row) + (spelling ? 2 : 1) > limit) return limit + 1;
    previous = row; row = next;
  }
  return row[b.length];
}
const stripArticle = value => String(value).trim().replace(/^the\s+/i, '');
const words = value => stripArticle(value).split(/[\s-]+/).map(normalize).filter(Boolean);
// Four letters require a swap or repeat. Longer guesses can combine one
// ordinary error with swaps/repeats, up to three mistakes across the phrase.
const budgets = [0, 3, 5, 7];
const budget = key => key.length === 4 ? 2 : budgets[typoAllowance(key)];

function spellingCost(input, name, indirect = false) {
  const target = words(name);
  // Missing spaces plus a typo. Restore only known, equal-length boundaries.
  if (input.length === 1 && target.length > 1 && target.every(word => word.length >= 4)
      && target.join('').length === input[0].length) {
    const joined = input[0];
    let offset = 0;
    input = target.map(word => {
      const start = offset;
      offset += word.length;
      return joined.slice(start, offset);
    });
  }
  if (input.length !== target.length) return Infinity;
  let total = 0;
  for (let i = 0; i < target.length; i++) {
    const a = input[i], b = target[i];
    if (a === b) continue;
    // A shared phrase must never subsidize a changed number or short qualifier.
    if (/\d/.test(a+b) || Math.min(a.length,b.length) < 4) return Infinity;
    const limit = Math.min(budget(a), budget(b));
    if (Math.abs(a.length-b.length) * 2 > limit) return Infinity;
    let cost = a.length<=256&&b.length<=256 ? wasm(a,b,limit) : distance(a,b,limit,true);
    // Allow a distant key (including the last letter) when most of a long
    // word is intact. Two ordinary edits need a longer word and both ends.
    if (cost > limit && a.length >= 7 && a.length === b.length
        && a.slice(0,2) === b.slice(0,2) && distance(a,b,1) === 1) cost = 3;
    if (cost > limit && Math.min(a.length,b.length) >= 10
        && a.slice(0,2) === b.slice(0,2) && a.slice(-2) === b.slice(-2)
        && distance(a,b,2) <= 2) cost = 5;
    if (cost > limit) return Infinity;
    // A changed initial on a secondary name can identify a different thing.
    if (indirect && a[0] !== b[0] && !(a[0] === b[1] && a[1] === b[0])) return Infinity;
    total += cost;
  }
  return total;
}

// Indexed archives also need canonical rows whose aliases have a different length.
function typoAliasKeys(tokens, scoped, equivalents) {
  const keys = new Set();
  for (const [key, name] of aliasNames) {
    if (spellingCost(tokens,name) !== Infinity) for (const form of aliases.get(key)) keys.add(form);
  }
  for (const [key, names] of scoped || []) {
    if (names.some(name => equivalents.has(normalize(name)) || spellingCost(tokens,name) !== Infinity)) keys.add(key);
  }
  return [...keys];
}

export function createMatcher(input, activitiesForInput = activityKeys(input), { scoped, categorySuffixes = [] } = {}) {
  const key = normalize(input);
  const equivalents = new Set(answerKeys(input));
  const tokens = words(input), stem = normalize(stripArticle(input));
  // Normalization discards symbols. Don't turn a noisy input into a near miss.
  const noisy = /[^\p{L}\p{M}\d\s.'’&-]{2,}/u.test(input);
  const allowance = noisy || [...equivalents].some(form => aliases.has(form)) ? 0 : typoAllowance(stem);
  const suffixes = categorySuffixes.map(words).filter(parts => parts.length);
  const canComplete = !noisy && stem.length >= 3 && !/\d/.test(stem);
  // Exact completion keys let SQL archives use their normal indexed lookup.
  const completionKeys = canComplete ? [...new Set(suffixes.flatMap(parts => {
    if (parts.every((part,i) => tokens[tokens.length-parts.length+i] === part)) return [];
    const expanded = stem + parts.join('');
    return [expanded, 'the' + expanded];
  }))] : [];
  const completionLength = canComplete ? Math.max(0, ...suffixes.map(parts => parts.join('').length)) : 0;
  function categoryNames(name) {
    if (!canComplete || !suffixes.length) return [];
    const parts = words(name);
    return suffixes.filter(suffix => parts.length > suffix.length
      && suffix.every((part,i) => parts[parts.length-suffix.length+i] === part))
      .map(suffix => parts.slice(0,-suffix.length).join(' '));
  }
  let bestRank = Infinity, bestDistance = Infinity;
  const best = new Map();
  // Streaming keeps historical lists with hundreds of thousands of entries bounded.
  function consider(a) { considerKeyed(a, normalize(a.answer)); }
  // A later duplicate may still lower the tier of an exact match.
  function considerKeyed(a, canonical) {
    if (bestRank === 0 && canonical !== key) return;
    const identity = aliases.get(canonical)?.[0] || canonical;
    const extra = scoped?.get(canonical);
    const alternate = extra ? [...(a.aliases || []), ...extra] : (a.aliases || []);
    const forms = alternate.map(normalize);
    const abbreviated = categoryNames(a.answer);
    let rank = Infinity, d = Infinity;
    if (canonical === key) { rank = 0; d = 0; }
    else if (equivalents.has(canonical) || forms.some(form => equivalents.has(form)) ||
        ((aliases.has(canonical) || /^the\s/i.test(String(a.answer).trim())) &&
          answerKeys(a.answer).some(form => equivalents.has(form)))) { rank = 1; d = 0; }
    // A complete qualifier plus the prompt's generic noun is an exact,
    // context-specific answer, not an arbitrary substring completion.
    else if (abbreviated.some(name => equivalents.has(normalize(name)))) { rank = 1.5; d = 0; }
    else if (activitiesForInput.size && (activitiesForInput.has(canonical) || forms.some(form => activitiesForInput.has(form)))) { rank = 2; d = 0; }
    else if (bestRank >= 3 && allowance) {
      const names = [a.answer, ...alternate, ...abbreviated];
      for (const form of aliases.get(canonical) || []) names.push(aliasNames.get(form));
      for (const name of names) {
        const form = name === a.answer ? canonical : normalize(name);
        const length = /^the\s/i.test(name) ? normalize(stripArticle(name)).length : form.length;
        if (Math.abs(length - stem.length) > allowance) continue;
        const cost = spellingCost(tokens, name, form !== canonical);
        d = Math.min(d, cost);
      }
      if (d <= budget(stem)) rank = 3;
    }
    if (!Number.isFinite(rank) || rank > bestRank || (rank === bestRank && d > bestDistance)) return;
    if (rank < bestRank || d < bestDistance) { best.clear(); bestRank = rank; bestDistance = d; }
    const existing = best.get(identity);
    if (!existing || TIERS[a.tier].score < TIERS[existing.tier].score) best.set(identity, a);
  }
  // Group aliases by answer before checking ties. Duplicate aliases must never
  // hide an equally close, different answer farther down the list.
  return {
    consider, considerKeyed, allowance, length: stem.length, completionKeys, completionLength,
    aliasKeys: () => typoAliasKeys(tokens, scoped, equivalents),
    hasExactOrActivity: () => bestRank <= 2,
    result() {
      if (best.size === 1) return { ...best.values().next().value, correction: bestRank >= 2 };
      return null;
    },
  };
}
export function matchAnswer(input, answers, activitiesForInput = activityKeys(input), options) {
  const key = normalize(input);
  if (!key || key.length > 256) return null;
  const matcher = createMatcher(input, activitiesForInput, options);
  for (const answer of answers) matcher.consider(answer);
  return matcher.result();
}
export function shareText(day, results) {
  const score = results.reduce((s, r) => s + r.score, 0);
  return `OpenKrillion #${day} 🦐\n${score}/700 · ${score * 10}m\n${results.map(r => TIERS[r.tier]?.emoji || '⬛').join('')}\nhttps://openkrillion.com`;
}
const {memory,ptr,score}=new WebAssembly.Instance(new WebAssembly.Module(Buffer.from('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','base64'))).exports;
const buf=new Uint8Array(memory.buffer,ptr(),512);
function wasm(a,b,l){
 for(let i=0;i<a.length;i++)buf[i]=a.charCodeAt(i);
 for(let i=0;i<b.length;i++)buf[256+i]=b.charCodeAt(i);
 const v=score(a.length,b.length,l);return v===1000?Infinity:v;
}
