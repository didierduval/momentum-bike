// 4.17.0, B8 · B9 · B12: yoga, stretches and Pilates flow without a tap (their rep sets end alone, a rest under 10 s between
// two of them shows the next one), the page after a workout says nothing twice, a tap on "Tomorrow: Walk" opens the walk.
// Invented data only. Run: node --test tests/b-move-4-17-0.test.mjs

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { repsEndAlone, exerciseById } from '../js/core/exercises.js';
import { estimateSec, expandSteps } from '../js/core/strength.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { draftTotals } from '../js/core/strength-draft.js';
import { dayKeyOf } from '../js/core/activity.js';
import { addDays } from '../js/core/my-plans.js';
import { READY_OUTDOOR } from '../js/core/outdoor-workouts.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { pacedWorkout } from '../js/train/strength-progress.js';
import * as dom from '../js/ui/dom.js';
import { playerModel, playerPhase } from '../js/ui/strength-live.js';
import { createUpNext, pageOfItem } from '../js/ui/up-next.js';
import { figureMode } from '../js/ui/views/train.js';
import { renderStrengthDetail, renderStrengthSummary, strengthBig3 } from '../js/ui/views/strength-detail.js';
import { FIRST_TOUR } from '../js/core/tours.js';
import { STRINGS as de } from '../js/i18n/de.js';
import { STRINGS as en } from '../js/i18n/en.js';
import { STRINGS as fr } from '../js/i18n/fr.js';
import { fakeDocument, fakeEvents, fakeStorage } from './fakes/fake-dom.mjs';

const YOGA = strengthWorkoutById('st-yoga-flow');
const item = (ex, o = {}) => ({ ex, mode: 'reps', reps: 4, sec: null, sets: 1, restSec: 5, load: null, perSide: false, ...o });
const workout = (items, o = {}) => ({ id: 'sw-a', name: 'A', note: '', lang: 'en', source: 'custom', intensity: 'steady', exercises: [],
  blocks: [{ kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items, ...o }] });

/** A run on a clock of its own: go(sec) lets that many seconds pass, ticking as the app does. */
function rig(w, defaults = {}) {
  let now = Date.UTC(2026, 11, 17, 9, 0, 0);
  const run = new StrengthRecorder({ now: () => now });
  assert.equal(run.load(w, { defaults: { prepSec: 5, autoNext: true, repSets: 'tap', ...defaults } }), true);
  run.start();
  const go = (sec) => { for (let i = 0; i < sec * 4; i += 1) { now += 250; run.tick(); } };
  return { run, go, jump: (sec) => { now += sec * 1000; }, phase: () => playerPhase(run.stats()), model: () => playerModel(run.stats(), { width: 320, height: 648, workout: w }) };
}

// ---- B8 -----------------------------------------------------------------------------------------------------------

test('B8: the rep sets of stretches, yoga and Pilates end alone whatever the setting says; strength keeps it', () => {
  for (const id of ['cat-cow-stretch', 'roll-up', 'worlds-greatest-stretch']) assert.equal(repsEndAlone(exerciseById(id)), true, id);
  assert.equal(repsEndAlone(exerciseById('push-up')), false);
  assert.equal(repsEndAlone({ id: 'cx-mine', pattern: 'stretch' }), true, 'your own stretch');
  assert.equal(repsEndAlone(null), false, 'an exercise nobody knows waits');
  const steps = expandSteps(workout([item('cat-cow-stretch'), item('worlds-greatest-stretch', { perSide: true }), item('push-up', { perSide: true })]));
  const work = steps.filter((s) => s.kind === 'work');
  assert.deepEqual(work.map((s) => [s.ex, s.auto, s.alone === true, s.sec]), [['cat-cow-stretch', true, true, 29],
    ['worlds-greatest-stretch', true, true, 29], ['worlds-greatest-stretch', true, true, 29], ['push-up', false, false, null], ['push-up', false, false, null]]);
  assert.equal(steps.filter((s) => s.kind === 'switch').length, 1, 'switch sides between the two that end alone only');
});

test('B8: a whole yoga flow plays to its end without one tap, in the time the app said', () => {
  const { run, go } = rig(YOGA, { prepSec: 10 });
  const said = estimateSec(YOGA, { defaults: { prepSec: 10 } });
  assert.equal(run.stats().leftSec, said);
  go(said + 1);
  assert.equal(run.stats().phase, 'complete');
  assert.deepEqual([...new Set(run.sets.map((s) => s.status))], ['done']);
  for (const id of ['st-stretch', 'st-warmup']) {
    const one = strengthWorkoutById(id);
    const r = rig(one, { prepSec: 10 });
    assert.equal(r.run.stats().leftSec, estimateSec(one, { defaults: { prepSec: 10 } }), id);
  }
});

test('B8: the option changed during the workout, a restore and an old snapshot', () => {
  const w = workout([item('cat-cow-stretch'), item('push-up')]);
  const { run, go } = rig(w);
  go(6);
  run.setOptions({ repSets: 'auto' });
  run.setOptions({ repSets: 'tap' });
  assert.equal(run.stats().step.auto, true);
  assert.equal(run.stats().next.auto, false);
  const snap = JSON.parse(JSON.stringify(run.snapshot()));
  const restore = () => StrengthRecorder.restore(snap, { now: () => Date.UTC(2026, 11, 17, 9, 1, 0) });
  const back = restore();
  assert.equal(back.stats().step.auto, true, 'it ends alone after a restore too');
  for (const s of snap.steps) delete s.alone;   // kept by 4.16
  assert.ok(restore(), 'a workout under way while the app updated goes on');
});

test('B8: the editor says the same time as the workout page', () => {
  const w = workout([item('worlds-greatest-stretch', { perSide: true, sets: 2 }), item('cat-cow-stretch'), item('push-up', { perSide: true })]);
  assert.equal(draftTotals(w, { defaults: { prepSec: 10 } }).sec, estimateSec(w, { defaults: { prepSec: 10 } }));
});

test('B8: racing last time needs a set the rider ends himself', () => {
  assert.equal(pacedWorkout(YOGA), false);
  assert.equal(pacedWorkout(workout([item('cat-cow-stretch'), item('push-up')])), true);
});

test('B8: a rest under 10 s between two poses shows the next exercise as the get-ready does, with a small countdown', () => {
  const r = rig(YOGA);
  r.go(5 + 65 + 1);
  assert.equal(r.run.stats().phase, 'rest');
  const m = r.model();
  assert.equal(m.phase, 'soon');
  assert.equal(m.title, "Child's pose");
  assert.equal(m.overline, 'Exercise 2 of 10');
  assert.deepEqual([m.stage.show, m.stage.playing, figureMode(m)], [true, true, 'play']);
  assert.deepEqual([m.rest, m.did, m.nextUp], [null, null, null], 'no ring, no two buttons, no row, no card');
  assert.deepEqual([m.done.kind, m.done.label, m.done.value, m.done.primary, m.done.side], ['lead', 'Starts in', '4', false, null]);
  assert.deepEqual(m.buttons.map((b) => [b.id, b.action]), [['back', 'back'], ['pause', 'pause'], ['skip', 'skip']]);
  r.run.pause();
  assert.equal(r.model().phase, 'soon', 'a pause keeps the screen');
  assert.equal(figureMode(r.model()), 'freeze');
  r.run.resume();
  r.run[m.done.action](m.done.arg);
  assert.equal(r.phase(), 'timed', 'a tap on the countdown starts the pose, no second 3-2-1');
});

test('B8: Skip and Back in a short rest', () => {
  const r = rig(YOGA);
  r.go(71);
  r.run.back();
  assert.equal(r.run.stats().step.ex, 'cat-cow-stretch');
  r.go(70);
  for (let i = 0; i < 90 && r.phase() !== 'soon'; i += 1) r.go(1);
  assert.equal(r.phase(), 'soon');
  r.run.skip();
  assert.equal(r.run.stats().step.ex, 'childs-pose');
});

test('B8: when a rest keeps its own screen', () => {
  const ten = rig(workout([item('cat-cow-stretch', { restSec: 10 }), item('cat-cow-stretch')]));
  ten.go(6); ten.run.completeSet(); ten.go(1);
  assert.equal(ten.phase(), 'rest', '10 s');
  ten.run.addRest(-5);
  assert.equal(ten.phase(), 'rest', 'shortened under the finger: the same screen');
  // strength: "what you did" is in every rest (the rider's wish of 2.10.6), so a short one keeps the screen that has it
  for (const [a, b] of [['push-up', 'push-up'], ['push-up', 'cat-cow-stretch'], ['cat-cow-stretch', 'push-up']]) {
    const short = rig(workout([item(a), item(b)]));
    short.go(6); short.run.completeSet(); short.go(1);
    assert.equal(short.phase(), 'rest', `${a} > ${b}`);
    const m = short.model();
    assert.ok(m.rest && m.did, 'the ring and the row');
  }
  const own = { id: 'cx-mine', name: 'Mine', pattern: 'stretch', mode: 'reps', area: [], equip: ['none'], cues: [] };
  const mine = expandSteps({ ...workout([item('cat-cow-stretch'), item('cx-mine')]), exercises: [own] });
  assert.equal(mine.find((s) => s.kind === 'rest')?.flow, true, 'your own stretch is one of them');
  const off = rig(YOGA, { autoNext: false });
  off.go(71);
  assert.equal(off.phase(), 'rest', 'nothing starts on its own: "Starts in" would not be true');
  const s = rig(YOGA).run.stats();
  const rest = { ...s, phase: 'rest', remainingSec: 4, phaseSec: 5, step: { ...s.step, kind: 'rest', sec: 5, restKind: 'next', flow: true } };
  assert.equal(playerPhase(rest), 'soon');
  assert.equal(playerPhase({ ...rest, step: { ...rest.step, restKind: 'minute' } }), 'rest', 'the rest of an EMOM minute');
  assert.equal(playerPhase({ ...rest, away: { setsEnded: 1 }, last: { away: true } }), 'rest', 'the toast says "fix it below"');
});

// ---- B9 -----------------------------------------------------------------------------------------------------------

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
const AT = new Date(2026, 11, 17, 9, 0).getTime();

/** A saved workout: every work step done, or `change(set)` of it. */
function saved(w, id, startedAt, change = (s) => s) {
  const sets = expandSteps(w).filter((s) => s.kind === 'work').map((s, k) => change({ i: s.i, ex: s.ex, block: s.block, item: s.item, round: s.round,
    set: s.set, sets: s.sets, side: s.side, mode: s.mode, target: s.target, reps: s.target.reps, sec: s.mode === 'time' ? s.target.sec : 20,
    kg: null, band: null, status: 'done', away: false, t0: k * 60, t1: k * 60 + 30 }));
  return { id, kind: 'strength', source: 'strength', startedAt, endedAt: startedAt + 9e5, achievements: [], summary: { movingSec: 900, reps: sets.reduce((a, s) => a + (s.reps ?? 0), 0),
    sets: sets.length, kcal: 50, kcalSource: 'met', weightKg: 70 }, strength: { workout: w, sets } };
}
const ctxOf = (more = {}) => ({ dom, settings: { units: 'metric', goals: {}, strength: {}, profile: {} }, events: fakeEvents(), db: { rides: {} },
  router: { go() {}, back() {} }, ui: {}, library: { get: () => ({ workouts: [], plans: [] }) }, ...more });
const has = (root, sel) => !!root.querySelector(sel);

test('B9: the summary of a workout done whole: no Workout card, no "same again", no bare "Good work."', () => page((root) => {
  const before = saved(YOGA, 'r0', AT - 864e5);
  const r = saved(YOGA, 'r1', AT);
  renderStrengthSummary(root, r, ctxOf(), { records: [before, r] });
  assert.equal(has(root, '.str-wo'), false);
  assert.equal(has(root, '.ssum-next'), false, 'no pose goes up');
  assert.equal(has(root, '.insight'), false);
  assert.ok(has(root, '.ssum-ex') && has(root, '.celebrate'));
  const detail = document.createElement('div');
  renderStrengthDetail(detail, r, ctxOf(), { records: [before, r] });
  assert.equal(has(detail, '.str-wo'), true, 'the page in the list has no header that says it');
}));

test('B9: a set missing keeps the Workout card; Next time lists only what goes up', () => page((root) => {
  const w = workout([item('push-up', { reps: 10 }), item('bodyweight-squat', { reps: 12 })]);
  const r = saved(w, 'r2', AT, (s) => (s.ex === 'bodyweight-squat' ? { ...s, status: 'skipped', reps: 0 } : s));
  renderStrengthSummary(root, r, ctxOf(), { records: [saved(w, 'r0', AT - 864e5), r] });
  assert.equal(has(root, '.str-wo'), true);
  assert.equal(root.querySelectorAll('.ssum-next__row').length, 1);
  assert.match(root.querySelector('.ssum-next').textContent, /Push-up.*1 × 11.*up from 10/);
}));

test('B9: yoga, stretches and Pilates count their poses as the player does, strength its reps', () => {
  const second = (r) => strengthBig3(r)[1];
  assert.deepEqual(second(saved(YOGA, 'a', AT)), { key: 'exercises', label: 'Exercises', value: '10', est: false });
  const half = saved(YOGA, 'b', AT, (s) => (s.item > 3 ? { ...s, status: 'skipped' } : s));
  assert.equal(second(half).value, '4', 'done ones only');
  const noKcal = { ...saved(YOGA, 'c', AT), summary: { movingSec: 60 } };
  assert.deepEqual(strengthBig3(noKcal).map((x) => x.key), ['time', 'exercises'], 'never the same tile twice');
  assert.equal(second(saved(workout([item('push-up', { reps: 10 })]), 'd', AT)).key, 'reps');
});

// ---- B12 ----------------------------------------------------------------------------------------------------------

test('B12: what is planned has its own page', () => {
  assert.equal(pageOfItem({ type: 'strength', id: 'st-core-10' }), '#/workout/st-core-10');
  assert.equal(pageOfItem({ type: 'session', id: 'cs-1' }), '#/combo/cs-1');
  assert.equal(pageOfItem({ type: 'outdoor', id: 'ow-walk' }), '#/outdoor?w=ow-walk');
  for (const x of [{ type: 'bike', id: 'w1' }, { type: 'ride', sec: 1200 }, { type: 'strength' }, null]) assert.equal(pageOfItem(x), null);
});

test('B12: a tap on tomorrow\'s row opens the thing on Today and on Train; a ride the Bike page with it chosen', async () => {
  const walk = READY_OUTDOOR[0].id;
  const tomorrow = addDays(dayKeyOf(AT), 1);
  const cases = [[{ type: 'outdoor', id: walk }, `#/outdoor?w=${walk}`, null], [{ type: 'strength', id: 'st-core-10' }, '#/workout/st-core-10', null],
    [{ type: 'ride', sec: 1200 }, '#/ride', 1200]];
  for (const where of ['today', 'workouts']) {
    for (const [what, hash, goal] of cases) {
      await page(async (root) => {
        const gone = [];
        const goals = [];
        const plan = { id: 'mp-1', name: 'P', paused: false, createdAt: AT, updatedAt: AT, entries: [{ id: 'e1', what, rule: { freq: 'once', every: 1, start: tomorrow, end: 'never', days: [] } }] };
        const ctx = ctxOf({ router: { go: (x) => gone.push(x) }, setGoal: (g) => goals.push(g), settings: { units: 'metric', goals: {}, strength: {}, general: {}, training: {}, riding: {} },
          library: { get: () => ({ workouts: [], plans: [plan], combos: [], outdoor: [] }), update: async () => {} }, db: { rides: { list: async () => [] } } });
        mock.timers.enable({ apis: ['Date'], now: AT });
        try {
          const card = createUpNext(ctx, { where, now: () => AT });
          root.append(card.el);
          await settle();
          const row = card.el.querySelector(where === 'today' ? '.dnext__open' : '.tr-today--next');
          assert.ok(row, `${where} ${what.type}: the row shows`);
          row.click();
          assert.deepEqual(gone, [hash], `${where} ${what.type}`);
          assert.deepEqual(goals.map((g) => g.value), goal ? [goal] : []);
          card.destroy();
        } finally { mock.timers.reset(); }
      });
    }
  }
});

test('B8: no ready-made workout lost or won a step', () => {
  for (const w of STRENGTH_LIBRARY) assert.ok(expandSteps(w).filter((s) => s.kind === 'work').every((s) => s.mode === 'time' || s.auto === (s.alone === true)), w.id);
});

test('B12: the walkthrough never promises a ▶ the card has not', () => {
  for (const dict of [en, fr, de]) for (const key of ['tour.today.next.s', 'tour.train.next.s']) assert.ok(!dict[key].includes('▶'), key);
  const start = FIRST_TOUR.find((s) => s.id === 'start');
  assert.match(start.at.join(), /:not\(\.tr-today--next\)/, 'the first tour\'s "One tap on ▶" needs the card with the button');
});
