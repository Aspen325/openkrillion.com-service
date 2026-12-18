import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAnswer, distance } from '../public/rules.mjs';
import { historicalPuzzle, historicalMatch } from '../src/historical.mjs';

const country = answer => ({ answer, tier: 'rare' });
test('common abbreviations and alternate country names score without confirmation', () => {
  for (const [input, answer] of [
    ['drc', 'Democratic Republic of the Congo'],
    ['D.R.C.', 'Democratic Republic of Congo'],
    ['Democratic Republic of the Congo', 'DR Congo'],
    ['the DRC', 'Congo-Kinshasa'],
    ['usa', 'United States of America'],
    ['U.K.', 'United Kingdom'],
    ['uae', 'United Arab Emirates'],
    ['Côte d’Ivoire', 'Ivory Coast'],
    ['czech republic', 'Czechia'],
    ['st. lucia', 'Saint Lucia'],
  ]) assert.deepEqual(matchAnswer(input, [country(answer)]), { ...country(answer), correction: false });
});

test('short acronyms and distinct countries never get guessed from initials', () => {
  const answers = ['Democratic Republic of the Congo', 'Republic of the Congo'].map(country);
  assert.equal(matchAnswer('drc', answers).answer, answers[0].answer);
  assert.equal(matchAnswer('Congo-Brazzaville', answers).answer, answers[1].answer);
  assert.equal(matchAnswer('congo', answers), null);
  assert.equal(matchAnswer('drx', answers), null);
  assert.equal(matchAnswer('England', [country('United Kingdom')]), null);
  assert.equal(matchAnswer('South Korea', [country('North Korea')]), null);
  assert.equal(matchAnswer('abcd', [country('ABC')]), null);
});

test('typos and adjacent swapped letters are corrected; equal alternatives stay ambiguous', () => {
  assert.equal(distance('braizl', 'brazil', 1), 1);
  assert.deepEqual(matchAnswer('braizl', [country('Brazil')]), { ...country('Brazil'), correction: true });
  assert.equal(matchAnswer('cameroon', [country('Cameroon'), country('Cameron')]).answer, 'Cameroon');
  assert.equal(matchAnswer('cart', [
    { answer: 'Carts', aliases: ['carp', 'carts'], tier: 'rare' }, country('Care'),
  ]), null);
  assert.equal(matchAnswer('', [country('Brazil')]), null);
  assert.equal(matchAnswer('x'.repeat(257), [country('Brazil')]), null);
});

test('duplicate archive entries keep the lower original score', () => {
  assert.equal(matchAnswer('drc', [
    { answer: 'Democratic Republic of the Congo', tier: 'rare' },
    { answer: 'DR Congo', tier: 'schooler' },
  ]).tier, 'schooler');
  assert.equal(matchAnswer('Brazil', [country('Brazil'), { answer: 'Brazil', tier: 'plankton' }]).tier, 'plankton');
});

test('historical answer files use the same typo correction as current games', async () => {
  const puzzle = await historicalPuzzle('2026-07-16');
  const result = await historicalMatch(puzzle, 0, 'kagnaroo');
  assert.equal(result.answer.toLowerCase(), 'kangaroo');
  assert.equal(result.correction, true);
  assert.equal(result.score, 10);
});

test('activity suggestions retain qualifiers and handle spelling changes in either direction',()=>{
  for(const [input,answer] of [['ski jump','Ski Jumping'],['SKI-JUMP','Ski Jumping'],
    ['high jumping','High Jump'],['figure skate','Figure Skating'],['speed skating','Speed Skate'],
    ['swim','Swimming'],['trail run','Trail Running'],['snowboard','Snowboarding'],
    ['pole vault','Pole Vaulting'],['the ski jump','Ski Jumping']]){
    assert.deepEqual(matchAnswer(input,[country(answer)]),{...country(answer),correction:true});
  }
  assert.equal(matchAnswer('jump',[country('Ski Jumping')]),null);
  assert.equal(matchAnswer('ski jump',[country('Long Jumping')]),null);
  assert.equal(matchAnswer('spring',[country('Spr')]),null);
  const options=['Ski Jumps','Ski Jumping','Ski Jump'].map(x=>country(x));
  assert.equal(matchAnswer('ski jump',options.slice(0,2)).answer,'Ski Jumping');
  assert.deepEqual(matchAnswer('ski jump',options),{...country('Ski Jump'),correction:false});
  assert.equal(matchAnswer('jump',[{...country('A'),aliases:['Jumping']},{...country('B'),aliases:['Jumping']}]),null);
});

test('spelling suggestions handle repeats, nearby keys, articles and long aliases', () => {
  for (const [input, answer] of [
    ['ilon', 'Lion'], ['lioon', 'Lion'], ['brszil', 'Brazil'], ['frnce', 'France'],
    ['the kagnaroo', 'Kangaroo'], ['avengres', 'The Avengers'],
    ['great britian', 'United Kingdom'], ['czech repbulic', 'Czechia'],
    ['guradians of the glaaxy', 'Guardians of the Galaxy'],
    ['untied staets of amreica', 'United States'],
  ]) assert.deepEqual(matchAnswer(input, [country(answer)]), {...country(answer), correction:true}, input);
});

test('similar wrong answers, short qualifiers, changed numbers and noise stay wrong', () => {
  for (const [input, answer] of [
    ['Iran', 'Iraq'], ['Austria', 'Australia'], ['goats', 'Goat'],
    ['moron', 'Boron'], ['chili', 'Chile'], ['dear', 'Deer'],
    ['fried tomatoes', 'Fried potatoes'], ['masked potatoes', 'Mashed potatoes'],
    ['Michael Gordon', 'Michael Jordan'], ['LeBron Jones', 'LeBron James'],
    ['bad station', 'Gas station'], ['World War II', 'World War I'],
    ['Apollo 12', 'Apollo 11'], ['Formula 2', 'Formula 1'],
    ['the lord of rings', 'The Lord of the Rings'],
    ['qwerty', 'Yttrium'], ['xxzz station', 'Fire station'], ['aaaaaa', 'Banana'],
    ['br@@zil', 'Brazil'], ['braz1l', 'Brazil'], ['United States of xxxx', 'United States of America'],
  ]) assert.equal(matchAnswer(input, [country(answer)]), null, input);
});

test('long-word corrections require a unique match and enough unchanged letters', () => {
  const answers = [country('Watermelon')];
  assert.equal(matchAnswer('watermelox', answers)?.answer, 'Watermelon');
  assert.equal(matchAnswer('watar malon', answers), null);
  assert.equal(matchAnswer('watarmalon', answers)?.answer, 'Watermelon');
  assert.equal(matchAnswer('water', answers), null);
  assert.equal(matchAnswer('watermelox', [...answers, country('Watermelos')]), null);
});

test('ties between plausible typos stay unresolved regardless of order', () => {
  const answers = ['Baker', 'Baher'].map(country);
  for (const order of [answers, [...answers].reverse()]) {
    assert.equal(matchAnswer('bajer', order), null);
  }
});

test('a missing space and a swap can coexist without changing qualifiers', () => {
  assert.equal(matchAnswer('mashedpotaotes',[country('Mashed potatoes')]).correction,true);
  assert.equal(matchAnswer('badstation',[country('Gas station')]),null);
  assert.equal(matchAnswer('apollo12',[country('Apollo 11')]),null);
});

test('question-specific alternate names still require a listed historical answer', async () => {
  const puzzle = await historicalPuzzle('2026-07-16');
  for (const [round,input,answer,correction] of [
    [2,'bow ties','Farfalle',false], [2,'bow tie pasat','Farfalle',true],
    [4,'Na','Sodium',false], [4,'aluminum','Aluminium',false],
    [5,'ping ponng','Table tennis',true], [6,'kettledrms','Timpani',true],
  ]) {
    const result = await historicalMatch(puzzle,round,input);
    assert.equal(result?.answer,answer,input);
    assert.equal(result.correction,correction);
    assert.equal(result.score,(await historicalMatch(puzzle,round,answer)).score);
  }
  assert.equal(await historicalMatch(puzzle,4,'Au'),null);
  assert.equal(await historicalMatch(puzzle,4,'Naa'),null);
  assert.equal(await historicalMatch(puzzle,0,'Na'),null);
});
