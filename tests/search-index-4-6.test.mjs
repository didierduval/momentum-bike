// The index of the whole app's search (4.6, ARCHITECTURE §10 D69, js/ui/search-index.js). Nothing of the app is missing from
// it: a new place, machine, setting, tracker setting, "New …" or exercise that cannot be found, or a result that leads
// nowhere, fails here. Everything is first of its group by its own name, in the three languages, and found with a letter
// wrong; and the app's rules hold: switched off, under 18, only in the Android app.
// Run: node --test tests/search-index-4-6.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import * as app from '../js/app.js';
import { CATALOGUE, styleOf } from '../js/core/exercises.js';
import { FEATURES, featureById, statLinks } from '../js/core/feature-map.js';
import { outdoorWorkoutList } from '../js/core/outdoor-workouts.js';
import { readySessions } from '../js/core/ready-sessions.js';
import { fold } from '../js/core/search.js';
import { ADULT_WORDS } from '../js/core/search-words.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { STRENGTH_LIBRARY } from '../js/core/strength-library.js';
import { STRINGS } from '../js/i18n/en.js';
import { exerciseWords } from '../js/ui/exercise-words.js';
import { machineList } from '../js/ui/machine-tabs.js';
import { RUN } from '../js/ui/search.js';
import {
  FOUND_KINDS, MAKE, PLACES, TAB_PAGES, TRACKER_SETTINGS, findIn, searchIndex, settingsIndex, tabOfFeature,
} from '../js/ui/search-index.js';
import { HUB_PAGES, PAGE_KEYS, pageRows, rowHash, settingRow } from '../js/ui/settings-map.js';
import { t } from '../js/ui/strings.js';
import { STAT_SECTIONS } from '../js/ui/views/progress.js';
import { wantedRow } from '../js/ui/views/settings.js';
import { workoutsRoute } from '../js/ui/views/workouts.js';
import { exerciseTiles } from '../js/ui/workouts-model.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = Date.UTC(2026, 11, 14, 9);

/** One of each kind of record: every page of Progress has something. */
const RECORDS = [{ id: 'r1', kind: 'ride', startedAt: NOW - 9e7, summary: { movingSec: 1800 } },
  { id: 's1', kind: 'strength', startedAt: NOW - 8e7, summary: {} }, { id: 'o1', kind: 'outdoor', startedAt: NOW - 7e7, summary: {} }];

/** Something of the rider's own in every list. */
const LIBRARY = {
  combos: [{ id: 'cm-1', name: 'Sunday double' }], plans: [{ id: 'mp-1', name: 'Spring block' }],
  challenges: [{ def: { id: 'fc-1', n: 'Hundred push-ups' } }],
  workouts: [{ ...structuredClone(STRENGTH_LIBRARY[0]), id: 'ws-1', name: 'Garage half hour', source: 'custom' }], exercises: [],
};

/** @param {{ off?: string[], birthYear?: number|null, library?: object }} [o] off: the activities the rider switched off */
function ctxOf({ off = [], birthYear = 1980, library = LIBRARY } = {}) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.profile = { ...settings.profile, birthYear };
  settings.activities = { ...settings.activities, ...Object.fromEntries(off.map((k) => [k, false])) };
  return { settings, library: { get: () => library } };
}
const indexOf = (o) => searchIndex(ctxOf(o), { records: RECORDS, now: NOW });
const ALL = indexOf();
const byId = new Map(ALL.map((x) => [x.id, x]));
const ids = (query, index = ALL) => findIn(query, index).groups.flatMap((g) => g.items.map((x) => x.id));

// ---- nothing is missing --------------------------------------------------------------------------------------------------

test('every place of the app is there: feature-map.js, the machines, the pages of Progress, the tabs\' own pages', () => {
  assert.equal(byId.size, ALL.length, 'nothing twice');
  for (const f of FEATURES) assert.ok(byId.has(`feature:${f.id}`), `${f.id} of feature-map.js`);
  for (const m of machineList(DEFAULT_SETTINGS)) assert.equal(byId.get(`machine:${m.id}`)?.hash, m.href, m.id);
  const links = statLinks(RECORDS);
  assert.ok(links.length >= 9, 'with a record of each kind, all of them');
  for (const l of links) assert.ok(ALL.some((x) => x.hash === l.href), `Progress › ${l.id}`);
  assert.deepEqual(Object.entries(TAB_PAGES).map(([id, { href, label }]) => ({ id, href, label })),
    [...app.TABS_YOUNG, app.TABS[4]].map(({ id, href, label }) => ({ id, href, label })), 'the tabs of app.js (4.15: Progress or Friends)');
  for (const { href } of Object.values(TAB_PAGES)) assert.ok(ALL.some((x) => x.kind === 'place' && x.hash === href), href);
});

test('every page of Settings and every setting of every page, and every exercise', () => {
  const settings = settingsIndex(ctxOf(), { records: RECORDS, now: NOW });
  const found = new Map(settings.map((x) => [x.id, x]));
  for (const { key } of HUB_PAGES) assert.equal(found.get(`page:${key}`)?.name, t(`set.group.${key}`), key);
  for (const page of PAGE_KEYS) {
    for (const id of pageRows(page)) {
      const row = settingRow(id, ctxOf(), RECORDS);
      if (row.name === t(`set.group.${page}`)) continue;   // the page itself
      assert.equal(found.has(`set:${id}`), row.shown || row.switch !== null, `${page} › ${id}`);
    }
  }
  for (const x of CATALOGUE) assert.equal(byId.get(`ex:${x.id}`)?.arg, x.id, x.id);
  const own = { ...LIBRARY, exercises: [{ id: 'cx-1', name: 'Doorway lean', equip: 'none', area: ['chest'], pattern: 'push', mode: 'reps', dose: { sets: 3, reps: 10, restSec: 60 } }] };
  const mine = indexOf({ library: own }).find((x) => x.arg === 'cx-1');
  assert.equal(mine?.name, 'Doorway lean', 'the rider\'s own exercises too');
  assert.ok(mine.path.startsWith(t('myex.tag')), 'and said to be theirs');
});

test('what Create\'s "+ New" makes, and the sheets a tracker\'s page opens by its address', () => {
  const made = { plan: 'plan', challenge: 'challenge', combo: 'session', strength: 'workout', bike: 'bikeWorkout', outdoor: 'outdoorWorkout', exercise: 'exercise' };
  const rows = [...read('js/ui/views/workouts.js').matchAll(/row\('new-([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(rows.sort(), Object.keys(made).sort(), 'a new row of "+ New" needs its line in MAKE');
  for (const id of Object.values(made)) assert.ok(byId.has(`make:${id}`) && MAKE.some((m) => m.id === id), id);
  const pages = ['food', 'water', 'fasting', 'supplements', 'weight', 'measures', 'height', 'coach'];
  for (const page of pages) {
    const opens = [...read(`js/ui/views/${page}.js`).matchAll(/open === '([a-z]+)'/g)].map((m) => m[1]);
    const known = TRACKER_SETTINGS.filter((s) => s.href.startsWith(`#/${page}?`)).map((s) => s.href.split('open=')[1]);
    // who is shown on the height page is no setting
    assert.deepEqual(known.sort(), opens.filter((x) => x !== 'person').sort(), `#/${page}?open=… needs its line in TRACKER_SETTINGS`);
  }
});

test('every route of the app is reached, or is named here with the reason', () => {
  const none = { history: 'the old address of Progress', detail: 'one ride\'s page', summary: 'a ride that just ended', train: 'the player',
    edit: 'the editor: New workout opens it', diagnostics: 'opened by its row in Settings' };
  const reached = new Set(ALL.filter((x) => x.hash).map((x) => app.parseRoute(x.hash).route));
  for (const route of app.ROUTES) assert.equal(reached.has(route), !Object.hasOwn(none, route), `${route}: ${none[route] ?? 'no result leads there'}`);
});

// ---- every result leads to the thing itself ------------------------------------------------------------------------------

test('every result has one way to open it, and it exists: the route, its section, its row, its sheet', async () => {
  const outdoor = new Set(outdoorWorkoutList(LIBRARY).map((w) => w.id));
  const workouts = new Set([...STRENGTH_LIBRARY, ...LIBRARY.workouts].map((w) => w.id));
  const check = {
    settings: (q) => PAGE_KEYS.includes(q.section) && (q.row === undefined || wantedRow(q, q.section) === q.row),
    workouts: (q) => workoutsRoute(q).section === q.section,
    create: (q) => workoutsRoute(q).section === q.section,
    stats: (q) => Object.hasOwn(STAT_SECTIONS, q.only),
    machine: (q) => machineList(DEFAULT_SETTINGS).some((m) => m.id === q.show),
    outdoor: (q) => outdoor.has(q.w),
    friends: (q) => ['people', 'challenges', 'groups'].includes(q.tab),   // 4.12 (D76)
  };
  const file = (route) => (route === 'ride' ? 'ride-home' : route);
  for (const x of ALL) {
    assert.ok(FOUND_KINDS.includes(x.kind) && x.name && typeof x.path === 'string', x.id);
    assert.notEqual(x.hash === '', x.run === '', `${x.id}: an address or a sheet`);
    if (x.run) {
      assert.equal(typeof RUN[x.run]?.open, 'function', `${x.id}: ${x.run}`);
      continue;
    }
    const r = app.parseRoute(x.hash);
    assert.equal(r.unknown, false, x.hash);
    const asks = Object.keys(r.query);
    if (asks.includes('open')) assert.ok(read(`js/ui/views/${file(r.route)}.js`).includes(`open === '${r.query.open}'`), x.hash);
    else if (asks.length) assert.ok(check[r.route]?.(r.query), x.hash);
    if (r.route === 'workout') assert.ok(workouts.has(r.id), x.hash);
  }
  // the functions behind the sheets are there
  const src = read('js/ui/search.js');
  const calls = [...src.matchAll(/import\('(\.\/[^']+)'\)\.then\(\(m\) => m\.(\w+)\(/g)];
  assert.equal(calls.length, Object.keys(RUN).length - 2, 'all but the exercise and the new workout, imported at the top');
  for (const [, file, fn] of calls) assert.equal(typeof (await import(new URL(`../js/ui/${file}`, import.meta.url)))[fn], 'function', `${file} ${fn}`);
  for (const run of Object.keys(RUN)) assert.ok(ALL.some((x) => x.run === run), `${run}: nothing opens it`);
});

test('where a result lives is what is said: its path begins with the tab or the page it is under', () => {
  for (const x of ALL) {
    if (!x.hash || x.note) continue;
    const { route, query } = app.parseRoute(x.hash);
    const tab = app.tabFor(route, query);
    const under = tab ? t([...app.TABS, ...app.TABS_YOUNG].find((y) => y.href === tab).label) : '';
    if (route === 'settings') assert.ok(x.path === t('set.title') || x.path.startsWith(`${t('set.title')} › `) || x.id === 'feature:settings', `${x.id}: ${x.path}`);
    else if (x.path === '') assert.ok(['place:today', 'place:train', 'feature:history'].includes(x.id), `${x.id} has no path`);
    else if (tab) assert.ok(x.path === under || x.path.startsWith(`${under} › `), `${x.id}: ${x.path}, not under ${under}`);
  }
  for (const f of FEATURES) if (f.id !== 'settings' && f.group !== 'app') assert.ok(Object.hasOwn(TAB_PAGES, tabOfFeature(f) ?? ''), f.id);
  const here = settingsIndex(ctxOf(), { records: RECORDS, now: NOW, inSettings: true });
  assert.ok(here.every((x) => !x.path.startsWith(t('set.title'))), 'in Settings itself the paths need not say so');
});

// ---- found by its name, in the three languages ---------------------------------------------------------------------------

/** What people type → what comes first, in each language. */
const EVERYDAY = {
  en: { 'dark mode': 'set:theme', BMI: 'feature:weight', calories: 'feature:food', barcode: 'feature:food', drink: 'feature:water', run: 'feature:outdoor',
    treadmill: 'machine:treadmill', language: 'set:language', backup: 'set:backup', miles: 'set:units', birthday: 'set:age', password: 'feature:account',
    friend: 'feature:challenges', stats: 'feature:history', records: 'stats:records', mute: 'set:sounds', 'press-up': 'ex:push-up', gobelt: 'ex:goblet-squat',
    'turn off the sounds': 'set:sounds', 'my exercises': 'place:ownExercises', 'all exercises': 'place:exercises', 'calorie goal': 'set:foodGoal', estimate: 'set:foodGoal', 'water reminder': 'set:waterRemind', water: 'feature:water',
    sync: 'feature:account', 'sign out': 'feature:account', streak: 'feature:history', strava: 'feature:history', steps: 'feature:outdoor', 'run 5 km': 'feature:outdoor',
    youtube: 'place:video', 'race myself': 'place:race', session: 'place:readySessions', kettlebell: 'ex:kettlebell-swing', 'zone 2': 'set:hrZones', 'warm up': 'feature:stretch',
    trophy: 'feature:badges', gemini: 'feature:coach', 'report a problem': 'set:diagnostics', sugar: 'feature:food',
    'what is new': 'set:releases', 'create a workout': 'make:workout',
    waist: 'feature:measures', measure: 'feature:measures', 'tape measure': 'feature:measures', 'body fat': 'feature:measures', weigh: 'feature:weight' },
  fr: { 'mode sombre': 'set:theme', IMC: 'feature:weight', calories: 'feature:food', 'code-barres': 'feature:food', boire: 'feature:water', courir: 'feature:outdoor',
    'tapis de course': 'machine:treadmill', langue: 'set:language', sauvegarde: 'set:backup', anniversaire: 'set:age', 'mot de passe': 'feature:account',
    ami: 'feature:challenges', stats: 'feature:history', pompe: 'ex:push-up', 'mes exercices': 'place:ownExercises', epaule: 'ex:band-overhead-press', 'changer la langue': 'set:language', treadmill: 'machine:treadmill',
    eau: 'feature:water', rapels: 'set:reminders', synchroniser: 'feature:account', 'jours d’affilée': 'feature:history', pas: 'feature:outdoor', 'courir 5 km': 'feature:outdoor',
    youtube: 'place:video', 'contre moi-même': 'place:race', enchaînement: 'place:readySessions', kettlebell: 'ex:kettlebell-swing', gainage: 'ex:plank', 'échauffement': 'feature:stretch',
    'trophée': 'feature:badges', 'signaler un problème': 'set:diagnostics', sucre: 'feature:food', estimation: 'set:foodGoal',
    'quoi de neuf': 'set:releases', 'créer un entraînement': 'make:workout', 'nouveau entraînement': 'make:workout',
    'tour de taille': 'feature:measures', mesurer: 'feature:measures', 'masse grasse': 'feature:measures', taille: 'feature:height' },
  de: { Dunkelmodus: 'set:theme', BMI: 'feature:weight', Kalorien: 'feature:food', Strichcode: 'feature:food', trinken: 'feature:water', laufen: 'feature:outdoor',
    Laufband: 'machine:treadmill', Sprache: 'set:language', Sicherung: 'page:data', Geburtstag: 'set:age', Passwort: 'feature:account',
    Freund: 'feature:challenges', Statistik: 'feature:history', Kniebeugge: 'ex:bodyweight-squat', 'Liegestütz': 'ex:push-up', 'meine Übungen': 'place:ownExercises', treadmill: 'machine:treadmill',
    Wasser: 'feature:water', synchronisieren: 'feature:account', abmelden: 'feature:account', 'Tage in Folge': 'feature:history', Schritte: 'feature:outdoor', 'laufen 5 km': 'feature:outdoor',
    YouTube: 'place:video', 'gegen mich selbst': 'place:race', Kombi: 'place:readySessions', Kettlebell: 'ex:kettlebell-swing', 'Aufwärmen': 'feature:stretch', Pokal: 'feature:badges',
    'Problem melden': 'set:diagnostics', Zucker: 'feature:food', 'Schätzung': 'set:foodGoal', 'was ist neu': 'set:releases', 'Workout erstellen': 'make:workout',
    Taille: 'feature:measures', Bauchumfang: 'feature:measures', messen: 'feature:measures', 'Körperfett': 'feature:measures', 'Größe': 'feature:height' },
};

/** Runs in a process of its own, in the language asked for (it is fixed when the app loads): prints what went wrong. */
const IN_LANGUAGE = `
const [lang, root, now, words] = process.argv.slice(-4);
globalThis.document = {};
globalThis.location = { protocol: 'http:', hostname: 'localhost', search: '', hash: '' };
globalThis.localStorage = { getItem: (k) => (k === 'momentum.lang' ? lang : null), setItem() {} };
const load = (path) => import(new URL(path, root).href);
const { LANG } = await load('js/core/format.js');
const { DEFAULT_SETTINGS } = await load('js/core/settings.js');
const { findIn, searchIndex } = await load('js/ui/search-index.js');
const settings = structuredClone(DEFAULT_SETTINGS);
settings.profile = { ...settings.profile, birthYear: 1980 };
const records = JSON.parse(process.env.FIND_RECORDS);
const index = searchIndex({ settings, library: { get: () => ({}) } }, { records, now: Number(now) });
const place = (query, x) => findIn(query, index).groups.find((g) => g.kind === x.kind)?.items.findIndex((y) => y.name === x.name) ?? -1;
const longest = (words) => words.reduce((at, w, i) => (w.length > words[at].length ? i : at), 0);
/** the name with a letter missing in the middle of its longest word */
const slip = (name) => { const w = name.split(' '); const i = longest(w); if (w[i].length < 5) return null;
  const m = Math.floor(w[i].length / 2); w[i] = w[i].slice(0, m) + w[i].slice(m + 1); return w.join(' '); };
const plain = (name) => name.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toUpperCase().split(' ').reverse().join(' ');
const out = { lang: LANG, n: index.length, notFirst: [], plainLost: [], slipLost: [], first: {} };
for (const x of index) {
  if (place(x.name, x) !== 0) out.notFirst.push(x.id);
  if (place(plain(x.name), x) < 0) out.plainLost.push(x.id);
  const wrong = slip(x.name);
  if (wrong && place(wrong, x) < 0) out.slipLost.push(x.id + ' ← ' + wrong);
}
for (const query of JSON.parse(words)) out.first[query] = findIn(query, index).groups[0]?.items[0]?.id ?? null;
console.log(JSON.stringify(out));
`;

for (const lang of ['en', 'fr', 'de']) {
  test(`${lang}: everything is first of its group by its own name, found in capitals, without accents, in any order and with a letter missing`, () => {
    const root = new URL('../', import.meta.url).href;
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', IN_LANGUAGE, '--', lang, root, String(NOW), JSON.stringify(Object.keys(EVERYDAY[lang]))],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), env: { ...process.env, FIND_RECORDS: JSON.stringify(RECORDS) }, encoding: 'utf8', maxBuffer: 1e7 }));
    assert.equal(out.lang, lang);
    assert.ok(out.n > 250, `${out.n} things`);
    assert.deepEqual(out.notFirst, [], 'not first by its own name');
    assert.deepEqual(out.plainLost, [], 'in capitals, without accents, the words the other way round');
    assert.deepEqual(out.slipLost, [], 'with a letter missing');
    assert.deepEqual(out.first, EVERYDAY[lang], 'the words people use');
  });
}

test('legs, band and abs find those exercises, and their group comes first', () => {
  const has = { legs: (x) => x.area.includes('legs'), band: (x) => [x.equip, ...(x.equipAlt ?? [])].includes('band'), abs: (x) => x.area.includes('core') };
  for (const [word, is] of Object.entries(has)) {
    const { groups } = findIn(word, ALL);
    assert.equal(groups[0].kind, 'exercise', word);
    const got = new Set(groups[0].items.map((x) => x.arg));
    for (const x of CATALOGUE.filter(is)) assert.ok(got.has(x.id), `${word}: ${x.id}`);
  }
});

// ---- the app's rules -----------------------------------------------------------------------------------------------------

test('an activity switched off: its page says so and leads to the switch, its workouts are not offered, its moves come last', () => {
  const index = indexOf({ off: ['yoga'] });
  const yoga = index.find((x) => x.id === 'feature:yoga');
  assert.equal(yoga.note, t('find.off', { name: t('set.activities') }));
  assert.equal(yoga.hash, rowHash('general', 'activities'));
  assert.ok(ALL.some((x) => x.kind === 'workout' && x.fam === 'yoga') && !index.some((x) => x.kind === 'workout' && x.fam === 'yoga'));
  const poses = CATALOGUE.filter((x) => styleOf(x) === 'yoga').map((x) => `ex:${x.id}`);
  const found = findIn('pose', index).groups.find((g) => g.kind === 'exercise').items.map((x) => x.id);
  assert.ok(poses.some((id) => found.includes(id)), 'still found by name');
  const bodies = indexOf({ off: ['strength', 'stretch', 'mobility', 'yoga', 'pilates'] });
  assert.ok(!bodies.some((x) => x.id === 'make:workout' || x.id === 'workout:ws-1'));
  const noBike = indexOf({ off: ['bike'] });
  for (const id of ['machine:bike', 'place:bikeWorkouts', 'place:race', 'place:video', 'make:bikeWorkout']) assert.ok(byId.has(id) && !noBike.some((x) => x.id === id), id);
  assert.deepEqual(noBike.filter((x) => x.id.startsWith('session:')).map((x) => x.id.slice(8)), readySessions({ bikeOn: false }).map((s) => s.id), 'and only the sessions without a ride');
  assert.ok(!noBike.some((x) => x.id.startsWith('bikeworkout:')));
  assert.ok(!indexOf({ off: ['outdoor'] }).some((x) => x.id.startsWith('outdoor:') || x.id === 'make:outdoorWorkout'));
});

test('under 18 (docs/health/README.md §5): no coach, no calorie goal, no word about losing weight or long fasts', () => {
  const young = indexOf({ birthYear: 2011 });
  const there = new Set(young.map((x) => x.id));
  for (const id of ['feature:coach', 'set:foodGoal', 'set:coachSettings']) assert.ok(byId.has(id) && !there.has(id), id);
  for (const [id, lists] of Object.entries(ADULT_WORDS)) {
    const words = lists.flatMap((l) => l.split(',')).map(fold);
    const is = TRACKER_SETTINGS.some((s) => s.id === id) ? `set:${id}` : `feature:${id}`;
    assert.ok(words.some((w) => byId.get(is).text.alias.includes(w)), `${is}: an adult finds it`);
    const { text } = young.find((x) => x.id === is);
    for (const w of words) assert.ok(![...text.alias, ...text.words, ...text.far].includes(w), `${is} under 18: ${w}`);
  }
  for (const query of ['diet', 'coach', '16:8', 'photo']) assert.deepEqual(ids(query, young), [], query);
  assert.ok(ids('diet').length > 0);
});

test('what only the Android app has is found there and nowhere else; what waits for a record is found by it', () => {
  for (const id of ['set:widget', 'set:health', 'set:healthMore']) assert.ok(!byId.has(id), `${id} in a browser`);
  const phone = { ...ctxOf(), phone: { canWidget: () => true, health: { status: null } } };
  assert.ok(searchIndex(phone, { records: RECORDS, now: NOW }).some((x) => x.id === 'set:widget'), 'the app\'s widget');
  const fresh = searchIndex(ctxOf(), { records: [], now: NOW });
  assert.ok(!fresh.some((x) => x.id === 'stats:records') && !fresh.some((x) => x.id === 'set:strengthDays'));
  for (const word of ['records', 'fitness', 'fastest kilometre']) assert.equal(ids(word, fresh)[0], 'feature:history', `${word}: Progress, until there are some`);
  assert.ok(byId.has('set:strengthDays'));
  // a setting that another one switches on leads to that switch and says so
  const every = byId.get('set:voiceEvery');
  assert.deepEqual([every.hash, every.note], [rowHash('sound', 'voice'), t('find.needs', { name: t('set.sound.voice') })]);
});

test('the rider\'s own workouts, sessions, plans and challenges are found by their names', () => {
  const own = { 'garage half': '#/workout/ws-1', 'sunday double': '#/combo/cm-1', 'spring block': '#/myplan/mp-1', hundred: '#/challenge/fc-1' };
  for (const [query, hash] of Object.entries(own)) assert.equal(findIn(query, ALL).groups[0].items[0].hash, hash, query);
});

test('an exercise the rider named comes first by any word of its name, before all that trains the same; an exact name stays first', () => {
  const made = (id, name, area) => ({ id, name, equip: 'none', area, pattern: 'pull', mode: 'reps', dose: { sets: 3, reps: 10, restSec: 60 } });
  const exercises = [made('cx-1', 'Arm circles', ['shoulders']), made('cx-2', 'Morning stretch', ['back']), made('cx-3', 'Plank with a twist', ['core']),
    made('cx-4', 'Rope swings', ['back'])];
  const index = indexOf({ library: { ...LIBRARY, exercises } });
  const everywhere = (q) => findIn(q, index).groups.find((g) => g.kind === 'exercise')?.items.map((x) => x.name) ?? [];
  // the fields of Train, Create and the picker
  const field = (q) => exerciseTiles([...CATALOGUE, ...exercises], { query: q, nameOf: (x) => x.name ?? t(`ex.${x.id}.name`), wordsOf: exerciseWords }).map((x) => x.name);
  for (const names of [everywhere, field]) {
    for (const [q, name] of [['arm', 'Arm circles'], ['ar', 'Arm circles'], ['circle arm', 'Arm circles'], ['swings', 'Rope swings'], ['stretch', 'Morning stretch'],
      ['twist', 'Plank with a twist']]) {
      assert.equal(names(q)[0], name, q);
    }
    assert.ok(names('arm').length > 5, 'all that trains the arms comes after it');
    assert.deepEqual(names('plank').slice(0, 2), ['Plank', 'Plank with a twist']);
  }
  assert.equal(findIn('stretch', index).groups[0].kind, 'place', 'and a page before an exercise that shares the word');
});

test('PLACES and the kinds: their names exist, and no place repeats one of feature-map.js', () => {
  for (const p of PLACES) assert.ok(typeof STRINGS[p.label] === 'string' && !FEATURES.some((f) => f.href === p.href), p.id);
  for (const kind of FOUND_KINDS) assert.equal(typeof STRINGS[`find.group.${kind}`], 'string', kind);
  assert.equal(featureById('history').href, TAB_PAGES.progress.href, 'History is the tab\'s own page: it is called Progress in the results');
});
