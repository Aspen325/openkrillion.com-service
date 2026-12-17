import { normalize } from '../public/rules.mjs';

// Alternate names are scoped to the question. A match still requires a real
// row in this round, and all points come from that row.
const symbols = new Map(`
H Hydrogen He Helium Li Lithium Be Beryllium B Boron C Carbon N Nitrogen O Oxygen F Fluorine Ne Neon
Na Sodium Mg Magnesium Al Aluminium Si Silicon P Phosphorus S Sulfur Cl Chlorine Ar Argon
K Potassium Ca Calcium Sc Scandium Ti Titanium V Vanadium Cr Chromium Mn Manganese Fe Iron Co Cobalt
Ni Nickel Cu Copper Zn Zinc Ga Gallium Ge Germanium As Arsenic Se Selenium Br Bromine Kr Krypton
Rb Rubidium Sr Strontium Y Yttrium Zr Zirconium Nb Niobium Mo Molybdenum Tc Technetium Ru Ruthenium
Rh Rhodium Pd Palladium Ag Silver Cd Cadmium In Indium Sn Tin Sb Antimony Te Tellurium I Iodine Xe Xenon
Cs Cesium Ba Barium La Lanthanum Ce Cerium Pr Praseodymium Nd Neodymium Pm Promethium Sm Samarium
Eu Europium Gd Gadolinium Tb Terbium Dy Dysprosium Ho Holmium Er Erbium Tm Thulium Yb Ytterbium Lu Lutetium
Hf Hafnium Ta Tantalum W Tungsten Re Rhenium Os Osmium Ir Iridium Pt Platinum Au Gold Hg Mercury
Tl Thallium Pb Lead Bi Bismuth Po Polonium At Astatine Rn Radon Fr Francium Ra Radium Ac Actinium
Th Thorium Pa Protactinium U Uranium Np Neptunium Pu Plutonium Am Americium Cm Curium Bk Berkelium
Cf Californium Es Einsteinium Fm Fermium Md Mendelevium No Nobelium Lr Lawrencium Rf Rutherfordium
Db Dubnium Sg Seaborgium Bh Bohrium Hs Hassium Mt Meitnerium Ds Darmstadtium Rg Roentgenium
Cn Copernicium Nh Nihonium Fl Flerovium Mc Moscovium Lv Livermorium Ts Tennessine Og Oganesson
`.trim().toLowerCase().match(/[a-z]+ [a-z]+/g).map(pair => pair.split(' ')));

const topics = [
  [/\bchemical elements?\b/i, [
    ['Aluminium', 'Aluminum'], ['Cesium', 'Caesium'], ['Sulfur', 'Sulphur'],
  ]],
  [/\bpasta shape/i, [
    ['Farfalle', 'Bow ties', 'Bow tie pasta', 'Bowtie'],
    ['Conchiglie', 'Shells', 'Pasta shells'], ['Rotelle', 'Wagon wheels'],
    ['Angel hair', 'Capellini'], ['Lasagna', 'Lasagne'], ['Fettuccine', 'Fettuccini'],
  ]],
  [/\b(symphony orchestra|musical instrument|brass instrument)\b/i, [
    ['Double bass', 'Upright bass', 'Contrabass'], ['Timpani', 'Kettledrums'],
    ['English horn', 'Cor anglais'], ['Cello', 'Violoncello'],
    ['Contrabassoon', 'Double bassoon'], ['Tubular bells', 'Orchestral chimes'],
  ]],
  [/\b(sport|event)\b.*\bolympics?\b/i, [
    ['Table tennis', 'Ping pong'], ['Soccer', 'Association football'],
    ['Artistic swimming', 'Synchronized swimming', 'Synchronised swimming'],
    ['Breaking', 'Breakdancing'], ['Athletics', 'Track and field'],
  ]],
];

export function promptAliases(prompt, raw) {
  const topic = topics.find(([pattern]) => pattern.test(prompt));
  if (!topic) return;
  const [, groups] = topic;
  const symbol = /chemical element/i.test(prompt) ? raw.trim().toLowerCase() : '';
  const element = symbols.get(symbol);
  const result = new Map();
  for (const group of groups) {
    const names = group.map(normalize).includes(element) ? [...group, symbol] : group;
    for (const name of group) result.set(normalize(name), names);
  }
  if (element && !result.has(element)) result.set(element, [symbol]);
  return result;
}

// Only generic nouns explicitly requested by the prompt may be omitted.
// Keep this allowlist small: a missing identifying word (e.g. "red" versus
// "red velvet") is not a complete answer.
const categoryNouns = [
  'cake','pie','cookie','bread','soup','salad','sandwich','pizza','cheese',
  'ice cream','pasta','sauce','juice','tea','coffee','cereal','soda'
];
export function promptCategorySuffixes(prompt) {
  const question = String(prompt ?? '').trim();
  for (const noun of categoryNouns) {
    // Require the category to finish the question, not merely appear in it.
    const pattern = new RegExp('\\b(?:types?|kinds?|variet(?:y|ies)|styles?|flavou?rs?)\\s+of\\s+(?:an?\\s+)?' +
      noun + '(?:s|es)?\\s*[?.!]*$|\\b(?:name|list|give)(?:\\s+me)?\\s+(?:an?|one)\\s+' +
      noun + '(?:s|es)?\\s*[?.!]*$', 'i');
    if (pattern.test(question)) {
      const plural = noun === 'sandwich' ? noun + 'es' : noun + 's';
      return [noun, plural];
    }
  }
  return [];
}
