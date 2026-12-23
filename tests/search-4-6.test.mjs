// The rules of every search (4.6, ARCHITECTURE §10 D69, js/core/search.js), and the words people use
// (js/core/search-words.js): accents, capitals, parts of words, word order, words written together, plurals, small words, one
// wrong letter, the other languages, and the order of what is found. The foods keep the search they had.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { fitScore, fold, forms, ready, search, withoutFillers, wrongLetters } from '../js/core/search.js';
import * as WORDS from '../js/core/search-words.js';
import { parseFoodList, searchFoods } from '../js/core/food-search.js';
import { FOOD_LIST } from '../js/core/food-list.js';
import { AREAS, CATALOGUE, EQUIPMENT, PROPS, STYLES, searchExercises } from '../js/core/exercises.js';
import { exerciseWords } from '../js/ui/exercise-words.js';
import { STRINGS } from '../js/i18n/en.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const things = (...list) => list.map((x) => ({ id: x.name, text: ready(x) }));
const find = (query, items, opts) => search(query, items, opts).map((x) => x.item.id);

test('fold: capitals, accents, œ, ß and every sign that is no letter; a mark where a word may break is nothing', () => {
  assert.equal(fold('Épaules & Œufs'), 'epaules oeufs');
  assert.equal(fold('Weiße GRÖSSE'), 'weisse grosse');
  assert.equal(fold('  push-up…  '), 'push up');
  assert.equal(fold('Einstel­lungen'), 'einstellungen');
  assert.equal(fold('16:8'), '16 8');
  assert.equal(fold(null), '');
  assert.deepEqual([forms('jambes')[1], forms('up')[1]], ['jamb', undefined]);
});

test('wrongLetters: wrong, missing, too many, or two swapped, up to a limit', () => {
  assert.equal(wrongLetters('burpee', 'burpee'), 0);
  assert.equal(wrongLetters('burpie', 'burpee'), 1);
  assert.equal(wrongLetters('dumbell', 'dumbbell'), 1);
  assert.equal(wrongLetters('mountian', 'mountain'), 1, 'two letters next to each other swapped count once');
  assert.equal(wrongLetters('abcdef', 'uvwxyz', 2), 3, 'more than the limit: the limit and one');
});

const LIST = things(
  { name: 'Theme', alias: ['dark mode', 'light mode'], words: ['Settings', 'Appearance'], help: 'Light, dark or like your phone.' },
  { name: 'Sounds', alias: ['mute', 'beep'], words: ['Settings', 'Sound, voice & alerts'] },
  { name: 'Rest between sets', alias: ['rest time', 'pause between sets'], words: ['Settings', 'Strength'] },
  { name: 'Move on by itself', alias: ['hands free'], words: ['Settings', 'Strength'], help: 'When a rest is over, the next exercise starts.' },
  { name: 'Push-up', alias: ['press-up'], words: ['Chest', 'push'], far: ['pompe', 'Liegestütz'] },
  { name: 'Knee push-up', words: ['Chest', 'push'] },
  { name: 'Band chest press', words: ['Chest', 'push', 'Band'] },
  { name: 'Shoulder press', words: ['Shoulders', 'push'] },
);

test('any order, parts of words, capitals; an exact name before a start, a start before the rest', () => {
  assert.deepEqual(find('PUSH UP', LIST).slice(0, 2), ['Push-up', 'Knee push-up']);
  assert.deepEqual(find('pushup', LIST), ['Push-up', 'Knee push-up'], 'written together');
  assert.deepEqual(find('press chest', LIST), ['Band chest press', 'Push-up'], 'the words in any order');
  assert.deepEqual(find('thEm', LIST), ['Theme']);
  assert.deepEqual(find('', LIST), []);
  assert.deepEqual(find(' - ', LIST), []);
  assert.deepEqual(search('theme', LIST, { limit: 1 }).map((x) => x.item.id), ['Theme']);
});

test('what people call a thing is nearly as good as its name; what it is about comes after, those named so first', () => {
  assert.equal(find('dark mode', LIST)[0], 'Theme');
  assert.equal(find('dark', LIST)[0], 'Theme');
  assert.equal(find('press-up', LIST)[0], 'Push-up');
  assert.deepEqual(find('push', LIST), ['Push-up', 'Knee push-up', 'Band chest press', 'Shoulder press'], 'those whose name holds the word first');
  assert.deepEqual(find('chest', LIST), ['Band chest press', 'Push-up', 'Knee push-up']);
  assert.deepEqual(find('strength settings', LIST), ['Rest between sets', 'Move on by itself'], 'the page it is on counts');
});

test('a question is fine: the small words may be missing', () => {
  assert.deepEqual(find('how do I turn off the sounds', LIST), ['Sounds']);
  assert.equal(withoutFillers('turn on the'), 'turn on the', 'only small words: as it is');
  assert.equal(withoutFillers('exercices pour le dos'), 'exercices dos');
});

test('one wrong letter is forgiven, and only where nothing fits as typed', () => {
  assert.deepEqual(find('thmee', LIST), ['Theme']);
  assert.deepEqual(find('sonuds', LIST), ['Sounds']);
  assert.deepEqual(find('shuolder press', LIST), ['Shoulder press']);
  assert.deepEqual(find('xyzzy', LIST), []);
  assert.deepEqual(find('band', LIST), ['Band chest press'], 'nothing that merely looks like it ("hands") beside what fits');
  // short words are too much alike, and numbers are never guessed
  const near = things({ name: 'Arms' }, { name: 'Level 12' });
  assert.deepEqual(find('art', near), []);
  assert.deepEqual(find('13', near), []);
  assert.equal(fitScore('level 13', near[1].text, { joined: true, typos: new Map() }), 0);
  // a letter too many only in front of a longer beginning: "musi" + "c" is no "musc(les)"
  const long = things({ name: 'Muscles' }, { name: 'Stretching' });
  assert.deepEqual(find('music', long), []);
  assert.deepEqual(find('streetch', long), ['Stretching']);
});

test('a wrong letter that happens to fit the inside of another word, or the next one, is forgiven all the same', () => {
  const items = things({ name: 'Standing hamstring stretch' }, { name: 'Train' }, { name: 'Band squat thrust' }, { name: 'Squat' }, { name: 'Push-up' });
  assert.equal(find('trin', items)[0], 'Train', 'it is in "hamstring"');
  assert.deepEqual(find('squatt', items).sort(), ['Band squat thrust', 'Squat'], 'a letter twice, not the beginning of "squat thrust"');
  assert.ok(find('squat thr', items).includes('Band squat thrust'));
  assert.deepEqual(find('pushup', items), ['Push-up'], 'words written together are no wrong letter');
  assert.deepEqual(find('hamst', items), ['Standing hamstring stretch'], 'nor is the beginning of a word');
});

test('up to three letters only begin a word; more may be inside one of its name, never of the words about it', () => {
  const items = things({ name: 'Son' }, { name: 'Maison' }, { name: 'Liegestütz', words: ['Schulterdrücken'] });
  assert.deepEqual(find('son', items), ['Son']);
  assert.deepEqual(find('aison', items), ['Maison']);
  assert.deepEqual(find('stütz', items), ['Liegestütz']);
  assert.deepEqual(find('ulter', items), []);
});

test('where nothing fits with its numbers, what fits without them and their unit', () => {
  const items = things({ name: 'Run 6 × 1 min' }, { name: 'Outside', alias: ['run'] }, { name: 'Pedalling beat', alias: ['1/min'] }, { name: 'Core 10' });
  assert.deepEqual(find('core 10', items), ['Core 10']);
  assert.deepEqual(find('core 20', items), ['Core 10']);
  assert.deepEqual(find('run 5 km', items), ['Outside', 'Run 6 × 1 min']);
  assert.deepEqual(find('run 30min', items), ['Outside', 'Run 6 × 1 min'], 'written together, too');
  assert.deepEqual(find('20 min', items), [], 'numbers alone: nothing');
  const more = things({ name: 'Account', alias: ['second phone', 'x'] }, { name: 'Plank' });
  for (const q of ['plank 60 seconds', 'plank 30 sec', '3 x 12 plank', 'plank 45 secondes', 'plank 60 Sekunden', 'plank 10 fois', 'plank 12 Wiederholungen']) {
    assert.deepEqual(find(q, more), ['Plank'], `${q}: the unit goes too`);
  }
});

test('where nothing has all the words, what has the most of them', () => {
  const items = things({ name: 'Account', alias: ['delete account'] }, { name: 'Delete demo rides' }, { name: 'Weight goal' });
  assert.deepEqual(find('delete my whole account', items), ['Account']);
  assert.deepEqual(find('up weight', items), [], 'two words, one of them too short to count: not a part of them');
  assert.deepEqual(find('xyzzy qwert', items), []);
});

test('the other languages are asked where nothing else fits; an explanation comes last', () => {
  assert.deepEqual(find('pompe', LIST), ['Push-up']);
  assert.deepEqual(find('liegestutz', LIST), ['Push-up']);
  assert.deepEqual(find('phone', LIST), ['Theme'], 'a word of its explanation');
  assert.deepEqual(find('rest', LIST), ['Rest between sets', 'Move on by itself']);
  assert.deepEqual(find('hone', LIST), [], 'never the inside of a word there');
});

test('a plural finds the singular, not every word that begins like it', () => {
  const de = things({ name: 'Dehnung des oberen Rückens', words: ['Rücken'] }, { name: 'Ausfallschritt rückwärts', words: ['Beine'] });
  assert.deepEqual(find('Rücken', de), ['Dehnung des oberen Rückens']);
  const fr = things({ name: 'Pompe' }, { name: 'Pompe sur les genoux' });
  assert.deepEqual(find('pompes', fr), ['Pompe', 'Pompe sur les genoux']);
  assert.deepEqual(find('water', things({ name: 'Power', alias: ['watts'] }, { name: 'Water' })), ['Water'], 'not every ending: "wat" is in "watts" too');
  assert.deepEqual(find('push ups', LIST), ['Push-up', 'Knee push-up']);
});

test('boost lifts a thing among those found, never one that is not', () => {
  const items = things({ name: 'Calories from' }, { name: 'Food', alias: ['calories'] });
  items[1].boost = 250;
  assert.deepEqual(find('calories', items), ['Food', 'Calories from']);
  assert.deepEqual(find('from', items), ['Calories from']);
  assert.equal(fitScore('', items[0].text), 0);
  // a thing found only by what is said about it (the tab it is under) is not lifted over one of that name
  const tabs = things({ name: 'Water', words: ['Nutrition'] }, { name: 'Nutrition goal' });
  tabs[0].boost = 250;
  assert.deepEqual(find('nutri', tabs), ['Nutrition goal', 'Water']);
  // what comes after the others comes after them for every word
  const off = things({ name: 'Cobra' }, { name: 'Cobra twist' });
  off[0].boost = -300;
  assert.deepEqual(find('cobra', off).length, 2);
  off[0].boost = -960;
  assert.deepEqual(find('cobra', off), ['Cobra twist', 'Cobra']);
});

test('the small words of a question cost a little: what has every word as typed comes first', () => {
  const items = things({ name: 'Exercises' }, { name: 'Your own exercises', alias: ['my exercises'] });
  assert.deepEqual(find('my exercises', items), ['Your own exercises', 'Exercises']);
  assert.equal(find('the exercises', items)[0], 'Exercises');
});

test('the foods: the same list as before 4.6, and a wrong letter or words together where that found nothing', () => {
  const en = parseFoodList(FOOD_LIST, 'en');
  const names = (q) => searchFoods(q, en, { lang: 'en' }).map((f) => f.name);
  assert.match(names('banana')[0], /^Banana/);
  assert.deepEqual(names('bananna'), names('banana').filter((n) => names('bananna').includes(n)));
  assert.match(names('bananna')[0], /^Banana/);
  assert.match(names('icecream')[0], /^Ice cream/);
  assert.deepEqual(names('xyzzy'), []);
  // one engine, not a copy of it
  const src = read('js/core/food-search.js');
  assert.match(src, /import \{ fitScore, fold \} from '\.\/search\.js';/);
  assert.doesNotMatch(src, /normalize\('NFD'\)/);
  assert.doesNotMatch(read('js/core/exercises.js'), /normalize\('NFD'\)/);
});

test('the words: three lists each, none empty or twice, and no id the app does not know', () => {
  const ids = { AREA_WORDS: AREAS, EQUIP_WORDS: [...EQUIPMENT, ...PROPS], STYLE_WORDS: STYLES, EXERCISE_WORDS: CATALOGUE.map((x) => x.id) };
  for (const [name, table] of Object.entries(WORDS)) {
    if (typeof table === 'function') continue;
    for (const [id, row] of Object.entries(table)) {
      assert.equal(row.length, 3, `${name}.${id}: English, French, German`);
      row.forEach((list, i) => {
        const words = list.split(',').map((w) => w.trim());
        assert.ok(words.every(Boolean), `${name}.${id}[${i}]: an empty word`);
        assert.equal(new Set(words.map(fold)).size, words.length, `${name}.${id}[${i}]: twice in "${list}"`);
      });
    }
    if (ids[name]) assert.deepEqual(Object.keys(table).filter((id) => !ids[name].includes(id)), [], name);
  }
  assert.deepEqual([...AREAS].sort(), Object.keys(WORDS.AREA_WORDS).sort(), 'every body area');
  assert.deepEqual([...STYLES].sort(), Object.keys(WORDS.STYLE_WORDS).sort(), 'every kind');
  assert.deepEqual([...EQUIPMENT, ...PROPS].sort(), Object.keys(WORDS.EQUIP_WORDS).sort(), 'all the equipment');
  const { near, far } = WORDS.wordsOf(WORDS.AREA_WORDS, 'legs', 'fr');
  assert.ok(near.includes('cuisses') && near.includes('thighs'), 'French and English');
  assert.ok(far.includes('Oberschenkel') && !near.includes('Oberschenkel'), 'German last');
  assert.deepEqual(WORDS.wordsOf(WORDS.AREA_WORDS, 'constructor', 'en'), { near: [], far: [] });
});

test('exercises: by name, by what they train, need and are, and by what people call them', () => {
  const nameOf = (x) => STRINGS[`ex.${x.id}.name`];
  const ids = (q) => searchExercises(q, { nameOf, wordsOf: exerciseWords }).map((x) => x.id);
  for (const x of CATALOGUE) {
    assert.equal(ids(nameOf(x))[0], x.id, `${nameOf(x)}: its own name finds it first`);
    const [word] = nameOf(x).split(/[ -]/).filter((w) => w.length > 4);
    if (word) assert.ok(ids(`${word.slice(0, 2)}${word.slice(3)}`).length > 0, `${word}: one letter missing`);
  }
  const all = (kind, word) => CATALOGUE.filter((x) => kind(x)).every((x) => ids(word).includes(x.id));
  assert.ok(all((x) => x.area.includes('legs'), 'legs'), 'legs');
  assert.ok(all((x) => x.equip === 'band' || x.equipAlt.includes('band'), 'band'), 'band');
  assert.ok(all((x) => x.area.includes('core'), 'abs'), 'abs');
  assert.ok(all((x) => x.equip === 'dumbbell', 'weights'), 'weights');
  assert.deepEqual(ids('calves').slice(0, 3).sort(), ['bent-knee-calf-stretch', 'calf-raise', 'wall-calf-stretch'], 'its own words before its body area’s');
  assert.equal(ids('press-up')[0], 'push-up');
  assert.deepEqual(ids('stretches for the neck'), ['neck-side-stretch', 'neck-roll']);
  assert.ok(ids('warrior 2').includes('warrior-two'));
  assert.ok(ids('mollets').includes('calf-raise'), 'French, where the app speaks English');
  // the rider's own exercises too
  const own = { id: 'cx-1', name: 'Towel twist', mode: 'reps', equip: 'none', equipAlt: [], props: ['towel'], area: ['core'], pattern: 'core' };
  assert.deepEqual(searchExercises('abs towel', { exercises: [own], wordsOf: exerciseWords }).map((x) => x.id), ['cx-1']);
});
