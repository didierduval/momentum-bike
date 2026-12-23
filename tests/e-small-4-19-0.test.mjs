// 4.19.0, four small repairs around the weights:
// 1 "Use next time" on your own workout is remembered in the record (strength.used), so a rating or a corrected set gives
//   the workout back what it had after a reload and from the history, too; 2 "… is back as it was." in the place of
//   "… goes up next time."; 3 the weight chips of the rest follow the weight in use; 4 "Saved for next time" only while it
//   is true. The pages run on the real library store of js/app.js (a kv in memory) and on records kept as copies, as
//   IndexedDB keeps them. Made-up workouts and weights. Run: node --test tests/e-small-4-19-0.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as core from '../js/core/strength.js';
import * as progress from '../js/train/strength-progress.js';
import { validateLibrary } from '../js/core/library.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { createTrainController } from '../js/ui/train-controller.js';
import { loadChoices } from '../js/ui/strength-live.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { t } from '../js/ui/strings.js';
import * as dom from '../js/ui/dom.js';
import { applySetEdits, doneResult, renderStrengthDetail, renderStrengthSummary, strengthName } from '../js/ui/views/strength-detail.js';
import { fakeDocument, fakeEvents, fakeStorage } from './fakes/fake-dom.mjs';

const { createLibraryStore } = await import('../js/app.js');
const { expandSteps, resolveLoads, validateStrengthWorkout } = core;

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const DAY = 864e5;
const AT = new Date(2026, 11, 21, 18, 30).getTime();
const DUMBBELL = strengthWorkoutById('st-dumbbell');
const KETTLEBELL = strengthWorkoutById('st-kettlebell');
const KIT = { kinds: ['dumbbell', 'kettlebell'], props: ['mat', 'chair'], bands: [], minibands: [], dumbbells: [5, 7, 9, 11, 14], pairs: true, kettlebells: [12, 20] };
const UP = 'Garage goes up next time.';
const BACK = 'Garage is back as it was.';

/** A saved run. kg and reps: { exercise: one value for all its sets }. */
let ids = 0;
function run(w, { at = AT, equipment = KIT, kg = {}, reps = {}, ...more } = {}) {
  const workout = resolveLoads(w, { equipment, used: null });
  const sets = expandSteps(workout, { equipment }).filter((s) => s.kind === 'work').map((s, k) => ({ i: s.i, ex: s.ex, item: s.item, block: s.block,
    round: s.round, set: s.set, sets: s.sets, side: s.side, mode: s.mode, target: s.target, reps: s.mode === 'reps' ? reps[s.ex] ?? s.target.reps : null,
    sec: s.mode === 'time' ? s.target.sec : 0, kg: kg[s.ex] ?? s.target.kg, band: s.target.band, status: 'done', away: false, t0: k * 60, t1: k * 60 + 30 }));
  ids += 1;
  return { id: `e${ids}`, kind: 'strength', schema: 3, source: 'timer', startedAt: at, endedAt: at + 18e5, name: null, notes: '', rpe: null, laps: [], achievements: [],
    summary: { movingSec: 1800, sets: sets.length, kcal: 100, kcalSource: 'met', weightKg: 70 }, strength: { v: 1, workout, sets }, ...more };
}
/** Your own workout "Garage": goblet squats with a weight, push-ups without. */
const own = (items) => validateStrengthWorkout({ id: 'sw-garage', name: 'Garage', source: 'custom',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, items: items.map((x) => ({ mode: 'reps', sets: 3, restSec: 60, ...x })) }] });
const garage = () => own([{ ex: 'goblet-squat', reps: 10, load: { kg: 7 } }, { ex: 'push-up', reps: 9 }]);
/** A run of it that brings "3 × 8 with 9 kg, up from 7 kg" and "3 × 10, up from 9". */
const topped = (w, more = {}) => run(w, { reps: { 'goblet-squat': 12 }, ...more });

/** An object as it comes back from the server: its keys in jsonb's order (by length, then by letter), no undefined. */
const viaServer = (v) => (Array.isArray(v) ? v.map(viaServer) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, viaServer(v[k])]))
  : v);

/** A fake page; fn gets its root. */
async function page(fn) {
  const globals = { document: fakeDocument(), localStorage: fakeStorage(), CSS: { escape: String }, requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  const keep = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const root = document.createElement('div');
  document.body.append(root);
  const { warn } = console;
  console.warn = () => {};   // a save that fails says so in the console, too
  try { await fn(root); } finally {
    console.warn = warn;
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/**
 * The app around one record: the library store of js/app.js on a kv in memory (it checks what it writes and says
 * 'library'), records kept as copies, and the toasts: one on screen at a time, a new one takes the place of the last.
 */
async function bench(record, workouts, { equipment = KIT, records = [record] } = {}) {
  const now = AT + 2 * DAY;
  const events = fakeEvents();
  const kv = new Map([['library', validateLibrary({ equipment, workouts })]]);
  const library = createLibraryStore({ emit: (type, p) => events.emit(type, p),
    kv: { get: async (k, or = null) => (kv.has(k) ? structuredClone(kv.get(k)) : or), set: async (k, v) => { kv.set(k, structuredClone(v)); } } });
  await library.load();
  const rows = new Map(records.map((r) => [r.id, structuredClone(r)]));
  const toasts = [];
  const b = { kv, rows, events, library, failRecord: false, sheet: null };
  const ctx = { strength: new StrengthRecorder({ now: () => now }), dom, events, library, router: { go() {}, back() {} }, activity: () => null,
    settings: { units: 'metric', strength: { prepSec: 10, autoNext: true, repSets: 'tap' }, profile: {}, goals: {}, display: {} },
    ui: {
      toast(text, o) {
        for (const old of toasts) old.off = true;
        const said = { text: String(text), kind: o?.kind ?? 'info', off: false };
        toasts.push(said);
        return () => { said.off = true; };
      },
      sheet(content, o) {
        b.sheet = { content, close: (reason) => o?.onClose?.(reason) };
        return b.sheet.close;
      },
    },
    db: { rides: {
      list: async () => [...rows.values()].map((r) => structuredClone(r)),
      get: async (id) => structuredClone(rows.get(id) ?? null),
      update: async (id, patch) => {
        b.onWrite?.(patch);
        if (b.failRecord) throw new Error('the disk is full');
        if (!rows.has(id)) return null;
        rows.set(id, { ...rows.get(id), ...structuredClone(patch), id });
        return structuredClone(rows.get(id));
      },
    } } };
  ctx.train = createTrainController(ctx, { now: () => now, timers: { setTimeout: () => 0, clearTimeout() {} }, records: () => records });
  const data = (r) => ({ records: [r, ...records.filter((x) => x.id !== r.id)] });
  return Object.assign(b, {
    ctx,
    stored: () => structuredClone(rows.get(record.id)),
    workout: () => structuredClone(library.get().workouts.find((w) => w.id === record.strength.workout.id) ?? null),
    /** [repetitions, kg] of each exercise of the workout in the library. */
    held: () => b.workout()?.blocks[0].items.map((x) => [x.reps, x.load?.kg ?? null]) ?? null,
    said: () => toasts.map((x) => x.text),
    kinds: () => toasts.map((x) => x.kind),
    onScreen: () => toasts.filter((x) => !x.off).map((x) => x.text),
    /** The summary (as after the workout, or reloaded) and the record's page in the history: from the stored record. */
    summary: (root) => renderStrengthSummary(root, b.stored(), ctx, data(b.stored())),
    history: (root) => renderStrengthDetail(root, b.stored(), ctx, data(b.stored())),
    use: (root) => root.querySelectorAll('button').find((x) => x.dataset.fk === 'next-use'),
    chip: (root, v) => root.querySelectorAll('.chip').find((x) => String(x.dataset.rpe) === String(v)),
    tap: async (el) => { el.click(); await settle(); },
    rate: (root, v) => b.tap(b.chip(root, v)),
    /** The set editor of the first exercise: one repetition less in its first set, then closed. */
    async oneRepLess(root) {
      root.querySelector('.ssum-ex__row').click();
      b.sheet.content.querySelectorAll('button').find((x) => x.className.includes('num-stepper__btn')).click();
      b.sheet.close('close');
      await settle();
    },
  });
}

// ---- 1: remembered in the record ------------------------------------------------------------------------------------

test('your own workout: "Use next time" writes the rows, the workout before and the workout as written into the record; nothing else reads them', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  const before = b.workout();
  b.summary(root);
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 8with 9 kg, up from 7 kg.*3 × 10up from 9/);
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[8, 9], [10, null]]);
  const { used } = b.stored().strength;
  assert.ok(used, 'written into the record');
  assert.deepEqual(Object.keys(used).sort(), ['now', 'rows', 'was']);
  assert.deepEqual(used.rows.map((d) => [d.ex, d.next, d.kg ?? null]), [['goblet-squat', 8, 9], ['push-up', 10, null]]);
  assert.deepEqual(used.was, before, 'as it was before');
  assert.deepEqual(used.now, b.workout(), 'as the library holds it now');
  assert.deepEqual(b.said(), [UP]);
  assert.match(b.use(root).textContent, /Saved for next time/);
  // the next start reads the sets and strength.next, never this
  assert.deepEqual(progress.lastLoads([b.stored()], 'sw-garage', { before: AT + DAY }), { 'goblet-squat': { kg: 7 } });
  // a corrected set drops an accepted weight (4.18.0) and keeps this for the page to take back
  const edited = applySetEdits({ ...b.stored(), strength: { ...b.stored().strength, next: { 'goblet-squat': 9 } } }, new Map([[0, { reps: 11 }]]));
  assert.equal('next' in edited.strength, false);
  assert.deepEqual(edited.strength.used, used);
  assert.ok(!/used|was|Garage/.test(JSON.stringify(doneResult(b.stored()))), 'not in a shared link');
}));

test('the summary opened again, then Very hard: the workout gets back what it had, the app says so, and "Use next time" starts anew', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  await b.tap(b.use(root));
  off();
  off = b.summary(root);   // as after a reload: nothing but the stored record
  assert.match(b.use(root).textContent, /Saved for next time/);
  await b.rate(root, 4);
  assert.deepEqual([b.held(), b.said(), !!b.stored().strength.used], [[[8, 9], [10, null]], [UP], true], 'a rating that changes no row leaves all as it is');
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]], 'back');
  assert.deepEqual(b.said(), [UP, BACK]);
  assert.deepEqual(b.onScreen(), [BACK]);
  assert.deepEqual([b.stored().rpe, 'used' in b.stored().strength], [8, false], 'rated, and the record lets go of it');
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 11up from 10.*Use next time/);
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[11, 7], [10, null]]);
  assert.deepEqual(b.stored().strength.used.was.blocks[0].items.map((x) => x.reps), [10, 9], 'written again, from what it is now');
  assert.equal(b.said().at(-1), UP);
  off();
}));

test('the record\'s page in the history does the same and says so: a rating, a corrected set', () => page(async (root) => {
  for (const change of ['rating', 'set']) {
    const w = garage();
    const b = await bench(topped(w), [w]);
    let off = b.summary(root);
    await b.tap(b.use(root));
    off();
    off = b.history(root);
    assert.equal(root.querySelector('.ssum-next'), null, 'no Next time card there');
    if (change === 'rating') await b.rate(root, 8);
    else await b.oneRepLess(root);
    assert.deepEqual(b.held(), [[10, 7], [9, null]], change);
    assert.deepEqual(b.said(), [UP, BACK], `${change}: said, and "Sets updated" does not take its place`);
    assert.equal('used' in b.stored().strength, false, change);
    if (change === 'set') assert.equal(b.stored().strength.sets[0].reps, 11, 'and the set is saved');
    else assert.equal(b.stored().rpe, 8);
    off();
  }
}));

test('changed in between, by hand or deleted: nothing is put back, nothing is said, the record lets go of it', () => page(async (root) => {
  for (const change of ['by hand', 'deleted']) {
    const w = garage();
    const b = await bench(topped(w), [w]);
    let off = b.summary(root);
    await b.tap(b.use(root));
    assert.ok(b.stored().strength.used, 'remembered until then');
    off();
    await b.library.update((lib) => {
      if (change === 'deleted') lib.workouts = [];
      else lib.workouts[0].blocks[0].items[1].reps = 14;
    });
    off = b.history(root);
    await b.rate(root, 8);
    assert.deepEqual(b.held(), change === 'deleted' ? null : [[8, 9], [14, null]], change);
    assert.deepEqual(b.said(), [UP], change);
    assert.deepEqual([b.stored().rpe, 'used' in b.stored().strength], [8, false], change);
    off();
  }
}));

test('the order of the keys does not matter: the record and the library back from the server', () => page(async (root) => {
  const same = progress.sameData;
  assert.equal(same({ a: 1, b: { c: [1, { d: 2, e: 3 }], f: null } }, { b: { f: null, c: [1, { e: 3, d: 2 }] }, a: 1 }), true);
  assert.equal(same({ a: 1, gone: undefined }, { a: 1 }), true, 'a key without a value is not there');
  for (const [x, y] of [[{ a: 1 }, { a: 2 }], [{ a: 1 }, { a: 1, b: 2 }], [[1, 2], [2, 1]], [{ a: null }, {}], [{ 0: 1 }, [1]], [1, '1'], [null, {}], [{ a: [1] }, { a: [1, 2] }]]) {
    assert.equal(same(x, y), false, JSON.stringify([x, y]));
    assert.equal(same(y, x), false, JSON.stringify([y, x]));
  }
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  await b.tap(b.use(root));
  off();
  const record = b.stored();
  b.rows.set(record.id, viaServer(record));
  assert.notEqual(JSON.stringify(b.stored().strength.used.now), JSON.stringify(b.workout()), 'the same workout, written another way');
  assert.deepEqual(b.stored(), record);
  off = b.summary(root);
  assert.match(b.use(root).textContent, /Saved for next time/);
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]]);
  assert.equal(b.said().at(-1), BACK);
  off();
}));

// ---- 2: the message --------------------------------------------------------------------------------------------------

test('"… goes up next time." never stands while the workout is back; both taps in the same moment: no "goes up" at all', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  await b.tap(b.use(root));
  assert.deepEqual(b.onScreen(), [UP]);
  const seen = [];   // what stands on screen each time the library changes
  b.events.on('library', () => seen.push([b.held()[0][1], ...b.onScreen()]));
  await b.rate(root, 8);
  assert.deepEqual(seen, [[7]], 'off the screen before the workout is back');
  assert.deepEqual(b.onScreen(), [BACK]);
  off();
  // the same moment
  const now = await bench(topped(w), [w]);
  off = now.summary(root);
  now.use(root).click();
  await now.rate(root, 8);
  assert.deepEqual(now.held(), [[10, 7], [9, null]], 'as it was');
  assert.deepEqual(now.said().filter((x) => x !== BACK), [], 'never "goes up"');
  assert.deepEqual([now.stored().rpe, 'used' in now.stored().strength], [8, false]);
  off();
}));

test('a ready-made workout stays as it was: the weights in the record\'s next, no "used"; rated Very hard: no "goes up" left or said', () => page(async (root) => {
  const earlier = run(DUMBBELL, { at: AT - 2 * DAY });
  const rec = run(DUMBBELL);
  const name = t('sprog.next.saved', { name: strengthName(rec) });
  const b = await bench(rec, [], { records: [rec, earlier] });
  let off = b.summary(root);
  await b.tap(b.use(root));
  assert.ok(Object.keys(b.stored().strength.next).length > 0);
  assert.equal('used' in b.stored().strength, false);
  assert.deepEqual(b.onScreen(), [name]);
  await b.rate(root, 8);
  assert.equal('next' in b.stored().strength, false, '4.18.0: a hard rating takes the weights back');
  assert.deepEqual(b.onScreen(), [], 'and the message with them');
  off();
  const now = await bench(rec, [], { records: [rec, earlier] });
  off = now.summary(root);
  now.use(root).click();
  await now.rate(root, 8);
  assert.deepEqual(now.said(), [], 'the same moment: nothing said');
  assert.equal('next' in now.stored().strength, false);
  off();
  // a corrected set drops the accepted weights as well (4.18.0): the message leaves before the record is written
  const edit = await bench(rec, [], { records: [rec, earlier] });
  off = edit.summary(root);
  await edit.tap(edit.use(root));
  assert.deepEqual(edit.onScreen(), [name]);
  const seen = [];
  edit.onWrite = () => seen.push(edit.onScreen());
  await edit.oneRepLess(root);
  assert.equal('next' in edit.stored().strength, false);
  assert.deepEqual(seen, [[]], 'off the screen when the record is written');
  assert.deepEqual(edit.onScreen(), [t('ssum.sets.saved')]);
  off();
}));

// ---- 3: the chips of the rest ----------------------------------------------------------------------------------------

test('the weight chips of the rest follow the weight in use: a kettlebell beside dumbbells, the other way round, pounds', () => {
  const entry = (kg, more = {}) => ({ ex: 'goblet-squat', kg, block: 0, item: 0, target: {}, ...more });
  const chips = (c) => c.own.map((x) => (x.pressed ? `[${x.label}]` : x.label)).join(' ');
  // a workout of dumbbells, the goblet squat done with the 20 kg kettlebell
  const kettle = loadChoices(entry(20), { equipment: KIT, workout: DUMBBELL });
  assert.deepEqual([kettle.kind, chips(kettle), kettle.pair], ['kettlebell', '12 kg [20 kg]', false]);
  // a workout of kettlebells, done with the 9 kg dumbbell
  const bell = loadChoices(entry(9), { equipment: KIT, workout: KETTLEBELL });
  assert.deepEqual([bell.kind, chips(bell)], ['dumbbell', '5 kg 7 kg [9 kg] 11 kg 14 kg']);
  // pounds: 35 lb and 25 lb, kept to 0.01 kg
  const lb = { ...KIT, dumbbells: [4.54, 9.07, 11.34], kettlebells: [11.34, 15.88] };
  const pounds = loadChoices(entry(15.88), { equipment: lb, workout: DUMBBELL, units: 'imperial' });
  assert.deepEqual([pounds.kind, chips(pounds)], ['kettlebell', '25 lb [35 lb]']);
  const both = loadChoices(entry(11.34), { equipment: lb, workout: DUMBBELL, units: 'imperial' });
  assert.deepEqual([both.kind, chips(both)], ['dumbbell', '10 lb 20 lb [25 lb]'], 'in both lists: the first kind of the workout');
  assert.equal(loadChoices(entry(11.34), { equipment: lb, workout: KETTLEBELL }).kind, 'kettlebell');
  // as before: a weight of no list, a kind switched off, no equipment, an exercise of one kind, a pair
  assert.deepEqual([loadChoices(entry(8), { equipment: KIT, workout: DUMBBELL }).kind, loadChoices(entry(8), { equipment: KIT, workout: KETTLEBELL }).kind],
    ['dumbbell', 'kettlebell']);
  const off = loadChoices(entry(20), { equipment: { ...KIT, kinds: ['dumbbell'] }, workout: DUMBBELL });
  assert.deepEqual([off.kind, chips(off)], ['dumbbell', '5 kg 7 kg 9 kg 11 kg 14 kg'], 'kettlebells switched off in My equipment');
  assert.equal(loadChoices(entry(20), { equipment: null, workout: DUMBBELL }).kind, 'dumbbell');
  assert.equal(loadChoices({ ex: 'kettlebell-swing', kg: 9, target: {} }, { equipment: KIT, workout: KETTLEBELL }).kind, 'kettlebell', 'a swing takes no dumbbell');
  const pair = loadChoices({ ex: 'bicep-curl', kg: 7, target: { kg: 7, pair: true } }, { equipment: KIT, workout: DUMBBELL });
  assert.deepEqual([pair.kind, pair.pair, chips(pair)], ['dumbbell', true, '2 × 5 kg [2 × 7 kg] 2 × 9 kg 2 × 11 kg 2 × 14 kg']);
  // one rule with the next heavier weight, which answers as it did
  const kind = (kg, kit = KIT, workout = DUMBBELL) => core.kindOfWeight('goblet-squat', kg, { equipment: kit, workout });
  assert.deepEqual([kind(20), kind(9), kind(8), kind(20, { ...KIT, kinds: ['dumbbell'] }), kind(20, null), kind(11.34, lb), kind(11.34, lb, KETTLEBELL)],
    ['kettlebell', 'dumbbell', null, null, null, 'dumbbell', 'kettlebell']);
  const up = (kg, kit = KIT) => core.heavierWeight('goblet-squat', kg, { equipment: kit, workout: DUMBBELL });
  assert.deepEqual([up(7), up(12), up(20), up(14), up(8), up(7, null)], [9, null, null, null, 9, null]);
});

// ---- 4: "Saved for next time" only while it is true ------------------------------------------------------------------

test('"Saved for next time" follows the library while the page is open: renamed, changed, deleted elsewhere; the card alone is drawn again', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  const off = b.summary(root);
  await b.tap(b.use(root));
  assert.match(b.use(root).textContent, /Saved for next time/);
  const rating = root.querySelector('.rpe');
  await b.library.update((lib) => { lib.workouts[0].name = 'Garage, evenings'; });
  assert.match(b.use(root).textContent, /Saved for next time/, 'renamed: it still holds what the card says');
  await b.library.update((lib) => { lib.workouts[0].blocks[0].items[0].reps = 6; });
  assert.match(b.use(root).textContent, /Use next time/, 'fewer repetitions since: no longer so');
  assert.equal(b.use(root).disabled, false);
  await b.library.update((lib) => { lib.workouts[0].blocks[0].items[0].reps = 8; });
  assert.match(b.use(root).textContent, /Saved for next time/, 'and back');
  await b.library.update((lib) => { lib.workouts = []; });
  assert.equal(b.use(root), undefined, 'deleted: no button');
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 8with 9 kg/, 'the rows stay');
  assert.equal(root.querySelector('.rpe'), rating, 'the rest of the page was not drawn again');
  off();
}));

test('no workout to change (deleted in another window): the tap says nothing; after a reload "Saved" is read from the library, not from the record', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  b.kv.set('library', validateLibrary({ equipment: KIT, workouts: [] }));   // behind the page's back
  assert.match(b.use(root).textContent, /Use next time/);
  await b.tap(b.use(root));
  assert.deepEqual(b.said(), []);
  assert.equal(b.use(root), undefined);
  assert.equal('used' in b.stored().strength, false);
  off();
  // used, then the workout was made lighter elsewhere while the app was closed
  const again = await bench(topped(w), [w]);
  off = again.summary(root);
  await again.tap(again.use(root));
  off();
  await again.library.update((lib) => { lib.workouts[0].blocks[0].items[0].load = { kg: 5, pair: false }; });
  off = again.summary(root);
  assert.match(again.use(root).textContent, /Use next time/);
  off();
}));

// ---- a save that fails ------------------------------------------------------------------------------------------------

test('a record that cannot be saved: the workout is not raised; a library that cannot be written: the rating is not saved, and a second try works', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  b.failRecord = true;
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[10, 7], [9, null]], 'what the record cannot remember is not raised');
  assert.deepEqual([b.said(), b.kinds()], [[t('err.generic')], ['error']]);
  assert.match(b.use(root).textContent, /Use next time/);
  assert.equal(b.use(root).disabled, false);
  b.failRecord = false;
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[8, 9], [10, null]]);
  off();
  // the library says no when the rating wants the workout back
  off = b.history(root);
  const { update } = b.library;
  b.library.update = () => Promise.reject(Object.assign(new Error('saved by a newer Momentum'), { code: 'readonly' }));
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[8, 9], [10, null]]);
  assert.equal(b.said().at(-1), t('wt.kit.readonly'));
  assert.deepEqual([b.stored().rpe, !!b.stored().strength.used], [null, true], 'not rated, still remembered');
  assert.equal(b.chip(root, 8).getAttribute('aria-pressed'), 'false');
  b.library.update = update;
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]]);
  assert.equal(b.said().at(-1), BACK);
  assert.deepEqual([b.stored().rpe, 'used' in b.stored().strength], [8, false]);
  off();
}));

test('the workout is put back, then the rating cannot be saved: it stays back, the card asks afresh, nothing is taken back twice', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  await b.tap(b.use(root));
  off();
  off = b.summary(root);
  b.failRecord = true;
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]], 'back: the lighter way round');
  assert.deepEqual(b.said().slice(1), [BACK, t('err.generic')]);
  assert.equal(b.stored().rpe, null, 'the rating is not saved');
  assert.equal(b.chip(root, 8).getAttribute('aria-pressed'), 'false', 'nor shown');
  assert.match(b.use(root).textContent, /Use next time/, 'the card says what the workout holds');
  assert.equal(b.use(root).disabled, false);
  off();
  // the record could not let go of it either: opened again it is not "Saved", and a hard rating changes the workout no more
  b.failRecord = false;
  assert.ok(b.stored().strength.used);
  off = b.summary(root);
  assert.match(b.use(root).textContent, /Use next time/);
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]]);
  assert.equal(b.said().length, 3, 'nothing more to say');
  assert.deepEqual([b.stored().rpe, 'used' in b.stored().strength], [8, false]);
  off();
}));

// ---- never heavier by a rating or a corrected set ---------------------------------------------------------------------

test('a workout rated or corrected never ends heavier: what "Use next time" brought down stays down', () => page(async (root) => {
  const w = own([{ ex: 'goblet-squat', reps: 10, load: { kg: 7 } }]);
  const heavy = own([{ ex: 'goblet-squat', reps: 8, load: { kg: 9 } }]);   // raised by hand since that run
  const b = await bench(topped(w, { rpe: 8 }), [heavy]);
  const off = b.summary(root);
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 11up from 10.*Use next time/);
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[11, 7]], '4.18.0: a row without a weight means the weight of that run');
  await b.rate(root, 6);
  assert.deepEqual(b.held(), [[11, 7]], 'not back to 9 kg');
  assert.deepEqual(b.said().filter((x) => x === BACK), []);
  assert.equal('used' in b.stored().strength, false);
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 8with 9 kg, up from 7 kg.*Use next time/, 'heavier only by your own tap');
  off();
  // exercise by exercise: the one that was raised goes back, the one that was brought down stays
  const item = (ex, reps, kg) => ({ ex, reps, load: kg ? { kg } : null });
  const was = own([item('goblet-squat', 8, 9), item('bicep-curl', 12, 5), item('push-up', 9)]);
  const now = own([item('goblet-squat', 11, 7), item('bicep-curl', 8, 7), item('push-up', 10)]);
  const dose = (x) => x?.blocks[0].items.map((it) => [it.reps, it.load?.kg ?? null]);
  assert.deepEqual(dose(progress.backFrom(was, now)), [[11, 7], [12, 5], [9, null]]);
  assert.deepEqual(dose(progress.backFrom(now, was)), [[11, 7], [12, 5], [10, null]]);
  assert.equal(progress.backFrom(was, own([item('goblet-squat', 11, 7), item('bicep-curl', 12, 5), item('push-up', 9)])), null, 'nothing would change');
  assert.equal(progress.backFrom(was, own([item('bicep-curl', 8, 7), item('goblet-squat', 11, 7), item('push-up', 10)])), null, 'not built alike');
  assert.equal(progress.backFrom(was, own([item('goblet-squat', 11, 7)])), null);
  assert.equal(progress.backFrom(null, now), null);
}));

// ---- the texts and the documents --------------------------------------------------------------------------------------

/** A lighter step comes into My equipment: an 8 kg dumbbell between the 7 and the 9. */
const buy8 = (b) => b.library.update((lib) => { lib.equipment = { ...lib.equipment, dumbbells: [5, 7, 8, 9, 11, 14] }; });

test('new weights in My equipment in between take nothing back by themselves: a rating that changes no row leaves the workout, Very hard gives it back', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  let off = b.summary(root);
  await b.tap(b.use(root));
  off();
  assert.deepEqual(b.held(), [[8, 9], [10, null]]);
  await buy8(b);
  off = b.summary(root);
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 8with 8 kg, up from 7 kg/, 'the card says something else, by the new weight alone');
  await b.rate(root, 4);
  assert.deepEqual([b.held(), b.said(), !!b.stored().strength.used], [[[8, 9], [10, null]], [UP], true], 'the rating changed no row: nothing is taken back');
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]], 'Very hard: back');
  assert.deepEqual(b.said(), [UP, BACK]);
  assert.equal('used' in b.stored().strength, false);
  off();
}));

test('Use next time tapped again after the card asked afresh keeps the workout from before the first tap: Very hard leaves nothing of either', () => page(async (root) => {
  const w = garage();
  const b = await bench(topped(w), [w]);
  const before = b.workout();
  let off = b.summary(root);
  await b.tap(b.use(root));
  off();
  await buy8(b);
  off = b.summary(root);
  assert.match(b.use(root).textContent, /Use next time/, 'it asks afresh');
  await b.tap(b.use(root));
  assert.deepEqual(b.held(), [[8, 8], [10, null]], 'the smaller step the card now says');
  assert.match(b.use(root).textContent, /Saved for next time/);
  assert.deepEqual(b.stored().strength.used.was, before, 'still the workout from before the first tap');
  await b.rate(root, 8);
  assert.deepEqual(b.held(), [[10, 7], [9, null]], 'all of it back');
  assert.equal(b.said().at(-1), BACK);
  off();
}));

test('the new text in English, French and German, after "… goes up next time."; UX_SPEC and CONTRACT_CHANGES say it', () => {
  assert.equal(EN['sprog.next.back'], '{name} is back as it was.');
  assert.equal(FR['sprog.next.back'], '{name} reprend ses valeurs d’avant.');
  assert.equal(DE['sprog.next.back'], '{name} ist wieder wie vorher.');
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const at = lines.findIndex((l) => l.includes("'sprog.next.saved':"));
    assert.match(lines[at + 1], /^ {2}'sprog\.next\.back': /, lang);
  }
  const ux = read('docs/UX_SPEC.md');
  const part = ux.slice(ux.indexOf('### 7.48'), ux.indexOf('### 7.49'));
  for (const said of ['`strength.used`', '"{name} is back as it was."', 'never heavier']) assert.ok(part.includes(said), `UX §7.48: ${said}`);
  assert.ok(ux.slice(ux.indexOf('### 9.37'), ux.indexOf('### 9.38')).includes('"{name} is back as it was."'), 'UX §9.37 lists the text');
  assert.match(read('docs/CONTRACT_CHANGES.md'), /used\? \/\* 4\.19\.0/);
});
