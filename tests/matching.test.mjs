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

test('typos and adjacent swapped letters are suggested; equal alternatives stay ambiguous', () => {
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
