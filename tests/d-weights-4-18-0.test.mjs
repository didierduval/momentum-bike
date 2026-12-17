// 4.18.0, D1: a ready-made workout starts with the weight you used last time, and "Next time" says when to go heavier.
// Made-up workouts and weights. Run: node --test tests/d-weights-4-18-0.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { expandSteps, heavierWeight, resolveLoads, validateStrengthWorkout, weightKinds } from '../js/core/strength.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { copyOf } from '../js/core/strength-draft.js';
import { workoutEnvelope } from '../js/core/share-model.js';
import { applyNext, holdsNext, lastLoads, nextRows, nextTimes } from '../js/train/strength-progress.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { createTrainController } from '../js/ui/train-controller.js';
import { workoutPage } from '../js/ui/workouts-model.js';
import { loadChoices } from '../js/ui/strength-live.js';
import * as dom from '../js/ui/dom.js';
import workoutView from '../js/ui/views/workout.js';
import { applySetEdits, doneResult, renderStrengthSummary } from '../js/ui/views/strength-detail.js';
import { fakeDocument, fakeEvents, fakeStorage } from './fakes/fake-dom.mjs';

const DAY = 864e5;
const AT = new Date(2026, 11, 17, 9, 0).getTime();
const DUMBBELL = strengthWorkoutById('st-dumbbell');
const KETTLEBELL = strengthWorkoutById('st-kettlebell');
const KIT = { kinds: ['dumbbell', 'kettlebell'], props: ['mat', 'chair'], bands: [], minibands: [], dumbbells: [4, 6, 8, 10, 12, 16], pairs: true, kettlebells: [12, 16, 24] };

/** A saved run. kg and reps: { exercise: one value, or one per set (a left and a right side are two) }; skip: exercises. */
let ids = 0;
function run(w, { at = AT, equipment = KIT, used = null, kg = {}, reps = {}, skip = [], only = null, band = null, change = (s) => s, ...more } = {}) {
  const workout = resolveLoads(w, { equipment, used });
  const nth = {};
  const pick = (map, ex, n, or) => (map[ex] === undefined ? or : Array.isArray(map[ex]) ? map[ex][Math.min(n, map[ex].length - 1)] : map[ex]);
  let sets = expandSteps(workout, { equipment }).filter((s) => s.kind === 'work').map((s, k) => {
    const n = nth[s.ex] = (nth[s.ex] ?? -1) + 1;
    const off = skip.includes(s.ex);
    return change({ i: s.i, ex: s.ex, item: s.item, block: s.block, round: s.round, set: s.set, sets: s.sets, side: s.side, mode: s.mode, target: s.target,
      reps: s.mode === 'reps' ? (off ? 0 : pick(reps, s.ex, n, s.target.reps)) : null, sec: s.mode === 'time' ? (off ? 0 : s.target.sec) : 0,
      kg: pick(kg, s.ex, n, s.target.kg), band: band ?? s.target.band, status: off ? 'skipped' : 'done', away: false, t0: k * 60, t1: k * 60 + 30 });
  });
  if (only !== null) sets = sets.slice(0, only);
  ids += 1;
  return { id: `r${ids}`, kind: 'strength', schema: 3, source: 'timer', startedAt: at, endedAt: at + 18e5, name: null, notes: '', rpe: null, laps: [], achievements: [],
    summary: { movingSec: 1800, sets: sets.length, kcal: 100, kcalSource: 'met', weightKg: 70 }, strength: { v: 1, workout, sets }, ...more };
}
const own = (items, block = {}, more = {}) => validateStrengthWorkout({ id: 'sw-mine', name: 'Mine', source: 'custom', ...more,
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, ...block, items: items.map((x) => ({ mode: 'reps', sets: 3, restSec: 60, ...x })) }] });
const kgOf = (w, ex) => w.blocks.flatMap((b) => b.items).find((x) => x.ex === ex)?.load?.kg;
const again = (w, records, equipment = KIT) => resolveLoads(w, { equipment, used: lastLoads(records, w.id, { before: AT + 9 * DAY }) });
const squat = (records, equipment) => kgOf(again(DUMBBELL, records, equipment), 'goblet-squat');
const card = (r, opts = {}) => nextRows(r, { equipment: KIT, records: [r], base: strengthWorkoutById(r.strength.workout.id), ...opts });
/** The card in short: "goblet-squat 3x10 16<12". */
const short = (r, opts) => card(r, opts).rows.map((d) => `${d.ex} ${d.sets}x${d.next}${d.kg ? ` ${d.kg}<${d.wasKg}` : ''}`);

// ---- 1: the weight used last time -----------------------------------------------------------------------------------

test('the weight most of the sets were done with: up, down, one lighter last set, a tie', () => {
  assert.equal(squat([]), 12, 'never done: the hint');
  for (const [kg, want] of [[[12, 16, 16], 16], [[16, 12, 12], 12], [[16, 16, 12], 16], [[12, 12, 16], 12], [16, 16]]) {
    assert.equal(squat([run(DUMBBELL, { kg: { 'goblet-squat': kg } })]), want, String(kg));
  }
  const tie = run(DUMBBELL, { kg: { 'goblet-squat': [12, 16, 8] }, change: (s) => (s.ex === 'goblet-squat' && s.set === 3 ? { ...s, status: 'partial' } : s) });
  assert.equal(squat([tie]), 16, 'the later of two; a set not done in full has no say');
  const away = run(DUMBBELL, { kg: { 'goblet-squat': [12, 16, 16] }, change: (s) => (s.ex === 'goblet-squat' && s.set > 1 ? { ...s, away: true } : s) });
  assert.equal(squat([away]), 12);
});

test('snapped to what you own now: sold, switched off, no list, pounds', () => {
  const r = [run(DUMBBELL, { kg: { 'goblet-squat': 16 } })];
  assert.equal(squat(r, { ...KIT, dumbbells: [4, 8, 10], kettlebells: [12, 24] }), 10, 'the nearest one left');
  assert.equal(squat(r, { ...KIT, kinds: ['kettlebell'], kettlebells: [12] }), 12, 'a dumbbell or a kettlebell');
  assert.equal(squat(r, null), 16, 'no list at all: as it was');
  assert.equal(squat([], null), 12);
  assert.equal(squat([run(DUMBBELL, { kg: { 'goblet-squat': 15.88 } })], { ...KIT, dumbbells: [11.34, 15.88] }), 15.88);
});

test('a weight you used and own stays, also from the other kind\'s list; a hint keeps to the first kind', () => {
  for (const [dumbbells, kettlebells, kg, first] of [[[4, 6, 8, 10], [16], 16, 10], [[16, 20], [8, 12], 12, 16]]) {
    const kit = { ...KIT, dumbbells, kettlebells };
    assert.equal(squat([], kit), first, 'never done: as before');
    const r = run(DUMBBELL, { equipment: kit, kg: { 'goblet-squat': kg } });
    const next = again(DUMBBELL, [r], kit);
    assert.equal(kgOf(next, 'goblet-squat'), kg);
    const steps = expandSteps(next, { equipment: kit }).filter((s) => s.ex === 'goblet-squat' && s.kind === 'work');
    assert.deepEqual(steps.map((s) => s.target.kg), [kg, kg, kg], 'the run works it out once more');
    const row = workoutPage(next, { equipment: kit }).blocks[0].items.find((x) => x.ex === 'goblet-squat');
    assert.equal(row.dose.params.load, `${kg} kg`, 'and the page');
    assert.equal(squat([r], { ...kit, kinds: ['dumbbell'] }), first, 'that kind switched off');
  }
  const kit = { ...KIT, dumbbells: [4, 6, 8, 10], kettlebells: [12, 16] };
  const swung = run(DUMBBELL, { equipment: kit, kg: { 'goblet-squat': 12 } });
  assert.equal(short(swung, { equipment: kit })[0], 'goblet-squat 3x10 12<10', 'the card says what the next start does');
  const twelve = run(DUMBBELL, { equipment: kit, used: lastLoads([swung], 'st-dumbbell'), reps: { 'goblet-squat': 12 } });
  const ask = card(twelve, { equipment: kit }).ask;
  assert.equal(ask['goblet-squat'], 16, 'heavier from the list that holds it');
  twelve.strength.next = ask;
  assert.equal(squat([twelve], kit), 16);
});

test('the newest run counts, of this workout only, never a demo; an exercise without a done set: the run before', () => {
  const old = run(DUMBBELL, { at: AT - 4 * DAY, kg: { 'goblet-squat': 16 } });
  const heavy = run(own([{ ex: 'goblet-squat', reps: 5, load: { kg: 16 } }]), { at: AT - DAY });
  const swings = run(KETTLEBELL, { at: AT - DAY, kg: { 'goblet-squat': 24 } });
  assert.equal(squat([heavy, swings]), 12, 'no leak');
  assert.equal(squat([old, run(DUMBBELL, { at: AT - DAY, kg: { 'goblet-squat': 8 }, source: 'sim' })]), 16);
  assert.equal(squat([old, run(DUMBBELL, { at: AT - DAY, kg: { 'goblet-squat': 8 } })]), 8);
  assert.equal(squat([old, run(DUMBBELL, { at: AT - DAY, kg: { 'goblet-squat': 8 }, skip: ['goblet-squat'] })]), 16);
  const early = run(DUMBBELL, { at: AT - DAY, kg: { 'goblet-squat': 8, 'bicep-curl': 8 }, only: 3 });
  const curls = run(DUMBBELL, { at: AT - 3 * DAY, kg: { 'bicep-curl': 10 } });
  assert.deepEqual([squat([early, curls]), kgOf(again(DUMBBELL, [early, curls]), 'bicep-curl')], [8, 10], 'ended early');
  assert.deepEqual(lastLoads(null, 'st-dumbbell'), {});
  assert.deepEqual(lastLoads([old], undefined), {});
  assert.deepEqual(lastLoads([old], 'st-dumbbell', { before: old.startedAt }), {}, 'earlier ones only');
});

test('timed swings and pairs; your own workout keeps the weight typed in it', () => {
  const w = again(KETTLEBELL, [run(KETTLEBELL, { kg: { 'kettlebell-swing': 16 } })]);
  assert.deepEqual([kgOf(w, 'kettlebell-swing'), kgOf(w, 'goblet-squat')], [16, 12]);
  const p = again(DUMBBELL, [run(DUMBBELL, { kg: { 'dumbbell-floor-press': 10 } })]);
  assert.deepEqual(p.blocks[0].items.find((x) => x.ex === 'dumbbell-floor-press').load, { kg: 10, pair: true });
  const mine = own([{ ex: 'goblet-squat', reps: 10, load: { kg: 9 } }]);
  assert.equal(kgOf(again(mine, [run(mine, { kg: { 'goblet-squat': 16 } })]), 'goblet-squat'), 9);
});

test('bands: the one used most, by level and colour; gone since: the nearest to its level', () => {
  const w = strengthWorkoutById('st-band-upper');
  const bands = [{ id: 'b1', level: 2, colour: 'red' }, { id: 'b2', level: 4, colour: 'blue' }, { id: 'b3', level: 4, colour: 'black' }];
  const kit = { ...KIT, kinds: ['band'], bands };
  const r = run(w, { equipment: kit, band: { level: 4, colour: 'black' } });
  const loads = (equipment) => [...new Set(again(w, [r], equipment).blocks.flatMap((b) => b.items).filter((x) => x.load).map((x) => JSON.stringify(x.load)))];
  assert.deepEqual(loads(kit), ['{"band":"b3","bandLevel":4}']);
  assert.deepEqual(loads({ ...kit, bands: bands.slice(0, 1) }), ['{"band":"b1","bandLevel":2}']);
  assert.deepEqual(loads({ ...kit, bands: [] }), ['{"bandLevel":4}']);
});

/** ctx.train on a real engine with these records. */
function rig(records, { equipment = KIT } = {}) {
  const now = AT + 9 * DAY;
  const strength = new StrengthRecorder({ now: () => now });
  const ctx = { strength, dom, settings: { units: 'metric', strength: { prepSec: 10, autoNext: true, repSets: 'tap' }, profile: {}, goals: {}, display: {} }, events: fakeEvents(),
    library: { get: () => ({ equipment, workouts: [], plans: [] }) }, router: { go() {}, back() {} }, ui: { toast() {} }, activity: () => null,
    db: { rides: { list: async () => records } } };
  ctx.train = createTrainController(ctx, { now: () => now, timers: { setTimeout: () => 0, clearTimeout() {} }, records: () => records });
  return { ctx, strength };
}
/** A fake page; fn gets its root. */
async function page(fn) {
  const globals = { document: fakeDocument(), localStorage: fakeStorage(), CSS: { escape: String }, requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  const keep = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const root = document.createElement('div');
  document.body.append(root);
  try { await fn(root); } finally {
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const button = (root, fk) => root.querySelectorAll('button').find((b) => b.dataset.fk === fk);

test('the page and the run that starts say the same weight, also in a plan\'s extra round; the page follows a saved workout', () => page(async (root) => {
  const records = [run(DUMBBELL, { kg: { 'goblet-squat': 16 } })];
  const { ctx, strength } = rig(records);
  const squatRow = () => root.querySelectorAll('.wp-ex').find((e) => e.dataset.ex === 'goblet-squat').textContent;
  workoutView.mount(root, ctx, { id: 'st-dumbbell' });
  assert.match(squatRow(), /16 kg/, 'on the first drawing');
  const row = root.querySelector('.wp-ex');
  ctx.events.emit('records', {});
  assert.equal(root.querySelector('.wp-ex'), row, 'nothing changed: nothing drawn again');
  records.unshift(run(DUMBBELL, { at: AT + DAY, kg: { 'goblet-squat': 10 } }));
  ctx.events.emit('records', {});
  assert.match(squatRow(), /10 kg/);
  await settle();
  button(root, 'start').click();
  const goblet = strength.snapshot().steps.filter((s) => s.kind === 'work' && s.ex === 'goblet-squat');
  assert.deepEqual(goblet.map((s) => s.target.kg), [10, 10, 10]);
  assert.equal(kgOf(strength.workout, 'goblet-squat'), 10, 'and the record keeps it as planned');
  workoutView.unmount();
  const more = rig(records);
  const longer = { ...DUMBBELL, blocks: DUMBBELL.blocks.map((b) => ({ ...b, items: b.items.map((x) => ({ ...x, sets: x.sets + 1 })) })) };
  assert.equal(more.ctx.train.start({ workout: longer }), true);
  assert.deepEqual(more.strength.snapshot().steps.filter((s) => s.kind === 'work' && s.ex === 'goblet-squat').map((s) => s.target.kg), [10, 10, 10, 10]);
}));

test('a copy takes the page\'s weights; a shared workout and a preview keep the built-in ones', () => {
  const used = lastLoads([run(DUMBBELL, { kg: { 'goblet-squat': 16 } })], 'st-dumbbell');
  assert.equal(kgOf(copyOf(DUMBBELL, { name: 'Copy', equipment: KIT, used }), 'goblet-squat'), 16);
  assert.equal(kgOf(copyOf(DUMBBELL, { name: 'Copy', equipment: KIT }), 'goblet-squat'), 12);
  const dose = workoutPage(DUMBBELL, { equipment: KIT }).blocks[0].items.find((x) => x.ex === 'goblet-squat').dose;
  assert.equal(dose.params.load, '12 kg', 'share.js, ai-maker.js and setup-ai.js call it like this');
  assert.ok(!JSON.stringify(workoutEnvelope(DUMBBELL, { appVersion: '1', lang: 'en' })).includes('16'));
});

// ---- 2: the card ----------------------------------------------------------------------------------------------------

test('the kinds of weight and the next heavier one', () => {
  assert.deepEqual(weightKinds('goblet-squat', DUMBBELL), ['dumbbell', 'kettlebell']);
  assert.deepEqual(weightKinds('goblet-squat', KETTLEBELL), ['kettlebell', 'dumbbell']);
  const up = (kg, kit = KIT) => heavierWeight('goblet-squat', kg, { equipment: kit, workout: DUMBBELL });
  assert.deepEqual([up(8), up(12)], [10, 16]);
  assert.equal(up(8, { ...KIT, dumbbells: [8, 12] }), 12, 'half as heavy again is allowed');
  assert.equal(up(8, { ...KIT, dumbbells: [8, 12.5] }), null);
  assert.equal(up(24, { ...KIT, dumbbells: [8, 10], kettlebells: [24, 28] }), 28, 'the list that holds it');
  assert.equal(up(16), null, 'the heaviest of the dumbbells: no jump to the kettlebells');
  assert.equal(up(8, { ...KIT, kinds: ['kettlebell'], kettlebells: [10] }), 10);
  assert.equal(up(8, null), null);
  const choices = loadChoices({ ex: 'goblet-squat', kg: 12, block: 0, item: 0, target: {} }, { equipment: KIT, workout: KETTLEBELL });
  assert.equal(choices.kind, 'kettlebell', 'the chips of the rest follow the same rule');
});

test('good: every set there, both sides, at its target, not lighter than planned', () => {
  const up = (o) => nextTimes(run(DUMBBELL, o)).filter((d) => d.up).map((d) => d.ex);
  assert.equal(up({}).length, 6);
  assert.ok(!up({ kg: { 'goblet-squat': [12, 12, 10] } }).includes('goblet-squat'));
  assert.ok(!up({ reps: { 'one-arm-dumbbell-row': [10, 10, 10, 9, 10, 10] } }).includes('one-arm-dumbbell-row'), 'the other side');
  assert.deepEqual(up({ only: 5 }), ['goblet-squat'], 'ended early: the next exercise lacks sets');
});

test('ready-made: one good run says repetitions, as a hint; the top of the range at once, a heavier weight', () => {
  const easy = run(DUMBBELL, { reps: { 'bicep-curl': 11 } });
  const r = card(easy);
  assert.equal(r.ask, null);
  assert.equal(r.rows.length, 5);
  assert.equal(short(easy)[0], 'goblet-squat 3x11');
  const top = run(DUMBBELL, { reps: { 'goblet-squat': 12 } });   // the curls' 12 repetitions are the top of their range, too
  assert.deepEqual(short(top), ['goblet-squat 3x10 16<12', 'bicep-curl 2x12 8<6'], 'on a tie the order of the workout');
  assert.deepEqual(card(top).ask, { 'goblet-squat': 16, 'bicep-curl': 8 });
});

test('ready-made: two good runs with the same weight; at most two, the smallest steps first', () => {
  const before = run(DUMBBELL, { at: AT - 2 * DAY });
  const now = run(DUMBBELL);
  assert.deepEqual(short(now, { records: [now, before] }), ['one-arm-dumbbell-row 3x10 12<10', 'dumbbell-romanian-deadlift 3x10 12<10']);
  const other = run(DUMBBELL, { at: AT - 2 * DAY, kg: { 'one-arm-dumbbell-row': 8, 'dumbbell-romanian-deadlift': [10, 10, 12] } });
  assert.deepEqual(short(now, { records: [now, other] }), ['dumbbell-floor-press 3x10 10<8', 'goblet-squat 3x10 16<12'], 'another weight before');
  const missed = run(DUMBBELL, { at: AT - DAY, reps: { 'one-arm-dumbbell-row': 8 } });
  assert.ok(!short(now, { records: [now, missed, before] }).some((x) => x.startsWith('one-arm')), 'two in a row');
  const demo = run(DUMBBELL, { at: AT - DAY, source: 'sim', reps: { 'one-arm-dumbbell-row': 8 } });
  const skipped = run(DUMBBELL, { at: AT - DAY, skip: ['one-arm-dumbbell-row'] });
  assert.equal(short(now, { records: [now, demo, skipped, before] })[0], 'one-arm-dumbbell-row 3x10 12<10');
  const later = run(DUMBBELL, { at: AT + DAY });
  assert.deepEqual(short(now, { records: [now, later] }), ['bicep-curl 2x12 8<6'], 'a later run is not the one before');
  const gap = card(now, { records: [now, before], equipment: { ...KIT, dumbbells: [6, 8, 10, 16] } });
  assert.equal(gap.ask['one-arm-dumbbell-row'], undefined, '10 to 16 is too far');
});

test('done heavier than planned: that weight, said as it will be; alone when it is there', () => {
  const r = run(DUMBBELL, { kg: { 'goblet-squat': [12, 16, 16] }, reps: { 'bicep-curl': 11 } });
  assert.deepEqual(short(r), ['goblet-squat 3x10 16<12']);
  assert.equal(card(r).ask, null, 'it happens by itself');
  assert.equal(squat([r]), 16);
  assert.equal(short(run(DUMBBELL, { kg: { 'goblet-squat': [12, 12, 16] }, reps: { 'bicep-curl': 11 } }))[0], 'goblet-squat 3x11', 'most sets as planned');
  const typed = run(DUMBBELL, { kg: { 'goblet-squat': 13 }, reps: { 'bicep-curl': 11 } });
  assert.equal(squat([typed]), 12);
  assert.equal(short(typed)[0], 'goblet-squat 3x11', 'the next start snaps 13 back to 12: the card does not promise it');
  assert.deepEqual(short(run(KETTLEBELL, { kg: { 'kettlebell-swing': 16 } })), ['kettlebell-swing 10x20 16<12'], 'timed: the same seconds');
  const fewer = { ...DUMBBELL, blocks: DUMBBELL.blocks.map((b) => ({ ...b, items: b.items.map((x) => (x.ex === 'goblet-squat' ? { ...x, reps: 6 } : x)) })) };
  assert.equal(short(run(fewer, { kg: { 'goblet-squat': 16 } }))[0], 'goblet-squat 3x10 16<12', 'changed for one run: the built-in repetitions come back');
});

test('your own workout: repetitions first, then weight', () => {
  const mine = (reps, kg = 8) => own([{ ex: 'goblet-squat', reps, load: { kg } }]);
  assert.deepEqual(short(run(mine(11))), ['goblet-squat 3x12']);
  assert.deepEqual(short(run(mine(12))), ['goblet-squat 3x8 10<8']);
  assert.deepEqual(short(run(mine(10), { reps: { 'goblet-squat': [12, 13, 12] } })), ['goblet-squat 3x8 10<8'], 'more than asked');
  assert.deepEqual(short(run(mine(10), { reps: { 'goblet-squat': [12, 12, 11] } })), ['goblet-squat 3x11']);
  assert.deepEqual(short(run(mine(12, 16))), ['goblet-squat 3x13'], 'no heavier one');
  assert.deepEqual(short(run(mine(12)), { equipment: { ...KIT, dumbbells: [8, 14], kettlebells: [] } }), ['goblet-squat 3x13'], 'too far');
  assert.deepEqual(short(run(mine(10), { kg: { 'goblet-squat': [8, 12, 12] } })), ['goblet-squat 3x10 12<8'], 'lifted already');
  assert.deepEqual(short(run(mine(12), { kg: { 'goblet-squat': [8, 8, 6] } })), []);
  assert.equal(card(run(mine(12))).ask, null);
});

test('nothing gets heavier: ladder, EMOM, AMRAP, timed, twice in different ways, no range, under 16, Very hard', () => {
  const goblet = { ex: 'goblet-squat', reps: 12, load: { kg: 8 } };
  const weights = (w, opts, extra) => card(run(w, extra), opts).rows.filter((d) => d.kg);
  assert.equal(weights(own([goblet])).length, 1);
  assert.deepEqual(weights(own([{ ...goblet, ladder: [14, 13, 12] }])), []);
  assert.deepEqual(weights(own([{ ...goblet, sets: 1 }], { format: 'emom', rounds: 4 })), []);
  assert.deepEqual(weights(own([{ ...goblet, sets: 1 }], { format: 'amrap', capSec: 60 })), []);
  assert.deepEqual(weights(own([{ ex: 'farmer-carry', mode: 'time', sec: 60, load: { kg: 8, pair: true } }])), []);
  assert.deepEqual(weights(own([goblet, { ...goblet, reps: 15 }])), []);
  assert.deepEqual(weights(own([goblet, { ...goblet, load: { kg: 10 } }])), []);
  assert.deepEqual(weights(own([{ ...goblet, ex: 'cx-bag' }], {}, { exercises: [{ id: 'cx-bag', name: 'Bag', equip: 'dumbbell', mode: 'reps' }] })), []);
  assert.deepEqual(weights(own([goblet]), { young: true }), []);
  assert.deepEqual(weights(own([goblet]), {}, { rpe: 8 }), []);
  assert.equal(weights(own([goblet]), {}, { rpe: 6 }).length, 1);
  const two = [run(DUMBBELL, { at: AT - DAY }), run(DUMBBELL)];
  for (const [r, opts] of [[two[1], { young: true }], [{ ...two[1], rpe: 10 }, {}]]) {
    const c = card(r, { records: two, ...opts });
    assert.deepEqual([c.ask, c.rows.length, c.rows.some((d) => d.kg)], [null, 6, false], 'as before: the repetitions, a hint');
  }
  assert.deepEqual(nextRows(null), { rows: [], ask: null });
});

// ---- 3: "Use next time" ---------------------------------------------------------------------------------------------

test('your own workout gets the weight and the repetitions, once; then it reads as saved', () => {
  const w = own([{ ex: 'bicep-curl', reps: 12, sets: 2, load: { kg: 6, pair: true } }, { ex: 'push-up', reps: 10 }]);
  const { rows } = card(run(w));
  assert.equal(holdsNext(w, rows), false);
  const next = applyNext(w, rows);
  assert.deepEqual(next.blocks[0].items.map((x) => [x.reps, x.load]), [[10, { kg: 8, pair: true }], [11, null]]);
  assert.equal(holdsNext(next, rows), true);
  assert.equal(holdsNext(applyNext(next, [{ ex: 'bicep-curl', mode: 'reps', next: 9, up: true, kg: 10 }]), rows), false, 'heavier since: not what the card says');
  assert.equal(kgOf(w, 'bicep-curl'), 6, 'the workout given is not changed');
});

test('a row without a weight means the weight of that run, also when the workout was raised since', () => {
  const w = own([{ ex: 'goblet-squat', reps: 12, load: { kg: 8 } }]);
  const raised = applyNext(w, card(run(w)).rows);
  assert.deepEqual([raised.blocks[0].items[0].reps, kgOf(raised, 'goblet-squat')], [8, 10]);
  const { rows } = card(run(w, { rpe: 8 }));
  assert.deepEqual([rows[0].next, rows[0].kg, rows[0].wasKg], [13, undefined, 8]);
  assert.equal(holdsNext(raised, rows), false);
  const back = applyNext(raised, rows);
  assert.deepEqual([back.blocks[0].items[0].reps, kgOf(back, 'goblet-squat')], [13, 8]);
  assert.equal(holdsNext(back, rows), true);
  const lighter = own([{ ex: 'goblet-squat', reps: 12, load: { kg: 6 } }]);
  assert.equal(kgOf(applyNext(lighter, rows), 'goblet-squat'), 6, 'one made lighter since stays lighter');
  assert.equal(holdsNext(applyNext(lighter, rows), rows), true);
  // planned below the usual range: the raised workout has more repetitions than the row says, but not its weight
  const few = own([{ ex: 'goblet-squat', reps: 7, load: { kg: 12 } }]);
  const done = { reps: { 'goblet-squat': 12 } };
  const heavy = applyNext(few, card(run(few, done)).rows);
  assert.deepEqual([heavy.blocks[0].items[0].reps, kgOf(heavy, 'goblet-squat')], [8, 16]);
  const calm = card(run(few, { ...done, rpe: 8 })).rows;
  assert.deepEqual([calm[0].next, calm[0].kg], [8, undefined]);
  assert.equal(holdsNext(heavy, calm), false, 'rated Very hard after a reload: 16 kg is not "Saved"');
});

test('your own workout: use, then rate or edit: it gets back what it had, unless it was changed in between', () => page(async (root) => {
  const w = own([{ ex: 'goblet-squat', reps: 10, load: { kg: 8 } }, { ex: 'push-up', reps: 10 }]);
  const now = run(w, { reps: { 'goblet-squat': 12 } });
  const { ctx } = rig([now]);
  let lib = { equipment: KIT, workouts: [w], plans: [] };
  ctx.library = { get: () => lib, update: async (fn) => { const draft = structuredClone(lib); lib = fn(draft) ?? draft; return lib; } };
  let stored = now;
  ctx.db.rides.update = async (id, patch) => { stored = { ...stored, ...patch }; return stored; };
  ctx.db.rides.get = async () => stored;
  const held = () => lib.workouts[0].blocks[0].items.map((x) => [x.reps, x.load?.kg ?? null]);
  const use = () => button(root, 'next-use');
  const text = () => root.querySelector('.ssum-next')?.textContent ?? '';
  const tap = async (b) => { b.click(); await settle(); };
  const rate = (v) => tap(root.querySelectorAll('.chip').find((b) => String(b.dataset.rpe) === String(v)));
  const mount = (r) => renderStrengthSummary(root, r, ctx, { records: [r] });
  mount(now);
  await tap(use());
  assert.deepEqual(held(), [[8, 10], [11, null]]);
  await rate(4);
  assert.deepEqual(held(), [[8, 10], [11, null]], 'a rating that changes nothing');
  assert.match(use().textContent, /Saved for next time/);
  await rate(8);
  assert.deepEqual(held(), [[10, 8], [10, null]], 'taken back');
  assert.match(text(), /3 × 11up from 10/);
  assert.match(use().textContent, /Use next time/);
  await tap(use());
  assert.deepEqual(held(), [[11, 8], [11, null]]);
  await rate(6);
  assert.deepEqual(held(), [[10, 8], [10, null]], 'the other way round, too');
  use().click();
  await tap(use());   // a double tap: what it had before stays known
  assert.deepEqual(held(), [[8, 10], [11, null]]);
  // a tap on the rating while it is still being saved
  await rate(8);
  await rate(6);
  use().click();
  await rate(8);
  assert.deepEqual(held(), [[10, 8], [10, null]]);
  await rate(6);
  await tap(use());
  // the workout changed in between: it stays, and the row brings the weight of this run
  lib = { ...lib, workouts: [{ ...lib.workouts[0], name: 'Renamed' }] };
  await rate(8);
  assert.deepEqual(held(), [[8, 10], [11, null]]);
  assert.match(use().textContent, /Use next time/);
  await tap(use());
  assert.deepEqual(held(), [[11, 8], [11, null]]);
  assert.equal(lib.workouts[0].name, 'Renamed');
}));

test('your own workout: use, then a set corrected', () => page(async (root) => {
  const w = own([{ ex: 'goblet-squat', reps: 10, load: { kg: 8 } }]);
  const now = run(w, { reps: { 'goblet-squat': 12 } });
  const { ctx } = rig([now]);
  let lib = { equipment: KIT, workouts: [w], plans: [] };
  ctx.library = { get: () => lib, update: async (fn) => { const draft = structuredClone(lib); lib = fn(draft) ?? draft; return lib; } };
  ctx.db.rides.update = async (id, patch) => ({ ...now, ...patch });
  let sheet = null;
  ctx.ui.sheet = (content, o) => { sheet = { content, o }; return { close() { o?.onClose?.(); } }; };
  renderStrengthSummary(root, now, ctx, { records: [now] });
  button(root, 'next-use').click();
  await settle();
  root.querySelector('.ssum-ex__row').click();
  sheet.content.querySelectorAll('button').find((b) => b.className.includes('num-stepper__btn')).click();
  sheet.o.onClose();
  await settle();
  assert.equal(lib.workouts[0].blocks[0].items[0].load.kg, 8);
  assert.match(root.querySelector('.ssum-next').textContent, /3 × 11up from 10.*Use next time/);
  button(root, 'next-use').click();
  await settle();
  assert.deepEqual([lib.workouts[0].blocks[0].items[0].reps, lib.workouts[0].blocks[0].items[0].load.kg], [11, 8]);
}));

test('accepted, then a run with it, then without; sets edited: asked afresh', () => {
  const first = run(DUMBBELL, { at: AT - 3 * DAY });
  first.strength.next = { 'one-arm-dumbbell-row': 12, 'goblet-squat': -1, 'bicep-curl': 'x', 'dumbbell-floor-press': NaN };
  const row = (records) => kgOf(again(DUMBBELL, records), 'one-arm-dumbbell-row');
  assert.equal(row([first]), 12);
  assert.deepEqual([squat([first]), kgOf(again(DUMBBELL, [first]), 'bicep-curl')], [12, 6], 'only a number above 0 is read');
  const second = run(DUMBBELL, { at: AT - 2 * DAY, used: lastLoads([first], 'st-dumbbell') });
  assert.equal(row([first, second]), 12);
  assert.equal(row([first, second, run(DUMBBELL, { at: AT - DAY, kg: { 'one-arm-dumbbell-row': 10 } })]), 10);
  const edited = applySetEdits(first, new Map([[0, { reps: 9 }]]));
  assert.equal('next' in edited.strength, false);
  assert.equal(row([edited]), 10);
  const shared = JSON.stringify([doneResult(first), workoutEnvelope(first.strength.workout, { appVersion: '1', lang: 'en' })]);
  assert.ok(!/next/.test(shared), 'not in a shared link');
});

test('the card: the button keeps the weights in the record; a hard rating takes them back; pounds and pairs', () => page(async (root) => {
  const before = run(DUMBBELL, { at: AT - 2 * DAY });
  const now = run(DUMBBELL);
  const { ctx } = rig([now, before]);
  const writes = [];
  let stored = now;
  ctx.db.rides.update = async (id, patch) => { writes.push(patch); stored = { ...stored, ...patch }; return stored; };
  const mount = (r) => renderStrengthSummary(root, r, ctx, { records: [r, before] });
  mount(now);
  const use = () => button(root, 'next-use');
  const text = () => root.querySelector('.ssum-next')?.textContent ?? '';
  assert.match(text(), /One-arm dumbbell row3 × 10with 12 kg, up from 10 kg.*3 × 10with 2 × 12 kg, up from 2 × 10 kg/);
  assert.equal(root.querySelectorAll('.ssum-next__row').length, 2);
  use().click();
  await settle();
  assert.deepEqual(writes.at(-1).strength.next, { 'one-arm-dumbbell-row': 12, 'dumbbell-romanian-deadlift': 12 });
  assert.match(use().textContent, /Saved for next time/);
  mount(stored);
  assert.match(use().textContent, /Saved for next time/, 'after a reload');
  const rate = (v) => root.querySelectorAll('.chip').find((b) => String(b.dataset.rpe) === String(v)).click();
  rate(8);
  await settle();
  assert.equal(use(), undefined);
  assert.match(text(), /Goblet squat3 × 11up from 10/);
  assert.equal('next' in stored.strength, false);
  rate(4);
  await settle();
  assert.match(use().textContent, /Use next time/, 'asked afresh');
  ctx.settings.units = 'imperial';
  mount(now);
  assert.match(text(), /with 2 × 26.5 lb, up from 2 × 22 lb/);
  ctx.settings.profile = { birthYear: new Date().getFullYear() - 12 };
  mount(now);
  assert.equal(use(), undefined, 'under 16');
}));

test('a failed save says so and leaves the button', () => page(async (root) => {
  const now = run(DUMBBELL);
  const { ctx } = rig([now]);
  ctx.db.rides.update = async () => { throw new Error('full'); };
  const said = [];
  ctx.ui.toast = (text, o) => said.push(o?.kind);
  renderStrengthSummary(root, now, ctx, { records: [now] });
  const warn = console.warn;
  console.warn = () => {};
  try { button(root, 'next-use').click(); await settle(); } finally { console.warn = warn; }
  assert.deepEqual(said, ['error']);
  assert.match(button(root, 'next-use').textContent, /Use next time/);
}));

test('every ready-made workout comes out the same without an earlier run', () => {
  for (const w of STRENGTH_LIBRARY) assert.deepEqual(resolveLoads(w, { equipment: KIT, used: {} }), resolveLoads(w, { equipment: KIT }), w.id);
});
