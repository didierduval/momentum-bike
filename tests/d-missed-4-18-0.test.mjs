// 4.18.0, D2: a missed workout is offered once more (UX §7.46). On a day with nothing planned and nothing done yet, Up
// next shows what was planned in the last two days and not done since, with its Start and "Then tomorrow: …" below; it
// goes by itself. The widgets and the plan know nothing of it. Invented data only.
// Run: node --test tests/d-missed-4-18-0.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { upNext, validatePlan, weekToPlan } from '../js/core/my-plans.js';
import { FIRST_TOUR } from '../js/core/tours.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { outdoorWorkoutById } from '../js/core/outdoor-workouts.js';
import { LIBRARY } from '../js/core/workouts.js';
import * as dom from '../js/ui/dom.js';
import { createUpNext } from '../js/ui/up-next.js';
import { STRINGS as de } from '../js/i18n/de.js';
import { STRINGS as en } from '../js/i18n/en.js';
import { STRINGS as fr } from '../js/i18n/fr.js';
import { fakeDocument, fakeEvents } from './fakes/fake-dom.mjs';
import { at, fakeApp, phoneOf, rider, settle } from './fakes/fake-phone.mjs';

// at(day, hour, minute) is December 2026; the 15th is a Tuesday
const TUE = 15;
const dayKey = (d) => `2026-12-${String(d).padStart(2, '0')}`;
const LEGS = { type: 'strength', id: 'st-legs' };
const CORE = { type: 'strength', id: 'st-core-10' };
const YOGA = { type: 'strength', id: 'st-yoga-flow' };
const RUN = { type: 'outdoor', id: 'ow-easy-run' };
const STEADY = { type: 'bike', id: 'steady-30' };
const RIDE = { type: 'ride', sec: 1800 };
const COMBO = { id: 'cm-a', name: 'Walk and core', parts: [{ type: 'outdoor', sport: 'walk', sec: 1200 }, CORE] };
const SESSION = { type: 'session', id: 'cm-a' };

const weekly = (what, ...days) => ({ what, rule: { start: '2026-12-01', freq: 'week', every: 1, days } });
const once = (what, d) => ({ what, rule: { start: dayKey(d), freq: 'once' } });
const planOf = (entries, extra = {}) => validatePlan({ id: 'mp-a', name: 'A', createdAt: at(1, 9), updatedAt: at(1, 9),
  entries: entries.map((e, i) => ({ id: `e${i + 1}`, ...e })), ...extra });
const lookups = (o = {}) => ({ strength: strengthWorkoutById, bike: (id) => LIBRARY.find((w) => w.id === id) ?? null,
  session: (id) => (id === COMBO.id ? COMBO : null), outdoor: (id) => outdoorWorkoutById(id, null), bikeOn: true, ...o });

let n = 0;
const rec = (startedAt, o) => ({ id: `r${n += 1}`, startedAt, source: 'timer', summary: { movingSec: 900 }, ...o });
const strength = (id, startedAt, sets = 9, o = {}) => rec(startedAt, { kind: 'strength',
  strength: { workout: { id }, sets: Array.from({ length: sets }, () => ({ ex: 'squat', status: 'done' })) }, ...o });
const ride = (startedAt, o = {}) => rec(startedAt, { source: 'ble', goal: null, ...o });
const steady = (startedAt) => ride(startedAt, { goal: { type: 'workout', workout: { id: STEADY.id } } });

/** What is open at `now`: "day:workout", or null. */
const look = (entries, now, records = [], o = {}) => upNext({ plans: Array.isArray(entries[0]?.entries) ? entries : [planOf(entries)],
  records, now, lookups: lookups(o) });
const open = (...args) => {
  const x = look(...args).open;
  return x && `${Number(x.key.slice(8))}:${x.item.id ?? x.item.sec}`;
};
const WEEK = [weekly(LEGS, 'TU'), weekly(CORE, 'FR')];

// ---- the rule ---------------------------------------------------------------------------------------------------------

test('yesterday and the day before, never three days ago; the answer of before stays the same', () => {
  assert.equal(open(WEEK, at(TUE, 12)), null, 'the day itself');
  for (const d of [16, 17]) {
    const pick = look(WEEK, at(d, 0, 0));
    assert.deepEqual([pick.kind, pick.key, pick.item.id, pick.doneToday, pick.ahead], ['next', dayKey(18), CORE.id, false, 18 - d]);
    assert.deepEqual([pick.open.key, pick.open.plan.id, pick.open.entry.id, pick.open.item.id, pick.open.item.workout.id],
      [dayKey(TUE), 'mp-a', 'e1', LEGS.id, LEGS.id]);
    assert.equal(open(WEEK, at(d, 23, 59)), '15:st-legs');
  }
  assert.equal(open([weekly(LEGS, 'TU')], at(18, 0, 0)), null, 'it went by itself');
});

test('yesterday comes before the day before, and the plans keep their order', () => {
  assert.equal(open([weekly(LEGS, 'MO'), weekly(CORE, 'TU')], at(16)), '15:st-core-10');
  assert.equal(open([weekly(LEGS, 'MO'), weekly(CORE, 'TU')], at(16), [strength(CORE.id, at(TUE, 18))]), '14:st-legs', 'yesterday\'s is done');
  assert.equal(open([weekly(LEGS, 'TU'), weekly(CORE, 'TU')], at(16)), '15:st-legs');
  assert.equal(open([weekly(LEGS, 'TU'), weekly(CORE, 'TU')], at(16), [strength(LEGS.id, at(TUE, 18))]), '15:st-core-10', 'two on one day, one done');
});

test('done on the day, a day late, a day early', () => {
  const now = at(17, 18);
  for (const [when, left] of [[at(13, 23), '15:st-legs'], [at(14, 0, 0), null], [at(TUE, 0, 0), null], [at(TUE, 23, 59), null], [at(16, 8), null]]) {
    assert.equal(open(WEEK, now, [strength(LEGS.id, when)]), left, new Date(when).toString());
  }
  assert.equal(open(WEEK, now, [strength(LEGS.id, at(16), 9, { source: 'sim' })]), '15:st-legs', 'a demo is nothing');
  assert.equal(open(WEEK, now, [strength(YOGA.id, at(16))]), '15:st-legs', 'another workout on another day');
});

test('planned on two days running: the day before\'s activity belongs there', () => {
  const both = [weekly(RIDE, 'MO', 'TU')];
  assert.equal(open(both, at(16), [ride(at(14))]), '15:1800');
  assert.equal(open(both, at(16), [ride(at(TUE))]), null, 'Tuesday\'s answers both');
  assert.equal(open([weekly(LEGS, 'MO', 'TU')], at(16), [strength(LEGS.id, at(14))]), '15:st-legs');
  // a ride of another length, or a bike workout, has its own day too; a ride nobody planned is Tuesday's, early
  assert.equal(open([weekly({ type: 'ride', sec: 2700 }, 'MO'), weekly(RIDE, 'TU')], at(16), [ride(at(14))]), '15:1800');
  assert.equal(open([weekly(STEADY, 'MO'), weekly(RIDE, 'TU')], at(16), [steady(at(14))]), '15:1800');
  assert.equal(open([weekly(RIDE, 'MO'), weekly(STEADY, 'TU')], at(16), [steady(at(14))]), null, 'that very workout, early');
});

test('only on a free day: nothing planned, nothing done, whatever it was', () => {
  const now = at(17, 18);
  assert.equal(look([...WEEK, weekly(YOGA, 'TH')], now).kind, 'today');
  assert.equal(open([...WEEK, weekly(YOGA, 'TH')], now), null);
  const done = look([...WEEK, weekly(YOGA, 'TH')], now, [strength(YOGA.id, at(17, 8))]);
  assert.deepEqual([done.kind, done.doneToday, done.open], ['next', true, null]);
  for (const r of [strength(YOGA.id, at(17, 8)), ride(at(17, 0, 0)), rec(at(17, 8), { kind: 'outdoor', outdoor: { sport: 'walk' } }), rec(at(17, 8), { kind: 'machine' }),
    rec(at(17, 8), { kind: 'something-new' })]) assert.equal(open(WEEK, now, [r]), null, r.kind ?? 'ride');
  assert.equal(open(WEEK, now, [ride(at(17, 8), { source: 'sim' })]), '15:st-legs', 'a demo ride is no activity');
  assert.equal(open(WEEK, now, [strength(YOGA.id, at(16, 23, 59))]), '15:st-legs', 'yesterday evening is not today');
});

test('the same tomorrow: that is enough', () => {
  assert.equal(open([weekly(LEGS, 'TU', 'FR')], at(16)), '15:st-legs');
  assert.equal(open([weekly(LEGS, 'TU', 'FR')], at(17)), null);
  assert.equal(open([weekly(RIDE, 'TU', 'FR')], at(17)), null);
  assert.equal(open([planOf([weekly(LEGS, 'TU')]), planOf([weekly(LEGS, 'FR')], { id: 'mp-b' })], at(17)), null, 'in another plan too');
  assert.equal(open([weekly(LEGS, 'TU', 'FR'), weekly(CORE, 'TU')], at(17)), '15:st-core-10', 'the other one of that day');
});

test('a plan changed after that day, made today, switched off, without its times', () => {
  const p = (o) => [planOf(WEEK, o)];
  assert.equal(open(p({ updatedAt: at(TUE, 23, 59) }), at(17)), '15:st-legs', 'changed on the day');
  assert.equal(open(p({ updatedAt: at(16, 0, 0) }), at(17)), null, 'changed after it');
  assert.equal(open(p({ updatedAt: null, createdAt: null }), at(17)), '15:st-legs');
  assert.equal(open(p({ paused: true }), at(17)), null);
  assert.equal(open([planOf(WEEK, { updatedAt: at(16, 8) }), planOf([weekly(YOGA, 'TU')], { id: 'mp-b' })], at(17)), '15:st-yoga-flow', 'the other plan stands');
  const made = weekToPlan([LEGS, LEGS, null, null, CORE, null, null], { now: at(16, 9), name: 'My week' });
  assert.equal(made.entries[0].rule.start, dayKey(14), 'its week began on Monday');
  assert.equal(open([made], at(16, 10)), null);
});

test('two plans with the same workout are one thing to do', () => {
  const two = [planOf(WEEK), planOf(WEEK, { id: 'mp-b' })];
  assert.equal(look(two, at(17)).open.plan.id, 'mp-a');
  assert.equal(open(two, at(17), [strength(LEGS.id, at(16))]), null);
});

test('who began it is not asked again: one part of a session, a workout cut short, a short ride', () => {
  const now = at(17, 18);
  const part = (o) => rec(at(TUE, 18), { kind: 'outdoor', outdoor: { sport: 'walk' }, combo: { id: 'run-1', index: 0, count: 2, sid: COMBO.id, ...o } });
  assert.equal(open([weekly(SESSION, 'TU')], now), '15:cm-a');
  assert.equal(open([weekly(SESSION, 'TU')], now, [part()]), null);
  assert.equal(open([weekly(SESSION, 'TU')], now, [part({ sid: 'cm-b' })]), '15:cm-a');
  assert.equal(open(WEEK, now, [strength(LEGS.id, at(TUE, 18), 1)]), null);
  assert.equal(open([weekly(STEADY, 'TU')], now, [steady(at(TUE, 18))]), null);
  assert.equal(open([weekly(STEADY, 'TU')], now, [ride(at(TUE, 18))]), '15:steady-30', 'a ride without it');
  assert.equal(open([weekly(RUN, 'TU')], now, [rec(at(16), { kind: 'outdoor', outdoor: { sport: 'run', workout: { id: RUN.id } } })]), null);
  assert.equal(open([weekly(RUN, 'TU')], now, [rec(at(16), { kind: 'outdoor', outdoor: { sport: 'run', workout: null } })]), '15:ow-easy-run');
});

test('a planned ride is answered by any ride, outside too, not by a walk', () => {
  const e = [weekly(RIDE, 'TU')];
  assert.equal(open(e, at(17)), '15:1800');
  for (const r of [ride(at(16), { summary: { movingSec: 300 } }), steady(at(16)), rec(at(16), { kind: 'outdoor', outdoor: { sport: 'ride' } })]) assert.equal(open(e, at(17), [r]), null);
  assert.equal(open(e, at(17), [rec(at(16), { kind: 'outdoor', outdoor: { sport: 'walk' } })]), '15:1800');
});

test('a workout deleted since, the bike switched off', () => {
  assert.equal(open([weekly({ type: 'strength', id: 'sw-gone' }, 'TU'), weekly(CORE, 'TU')], at(16)), '15:st-core-10');
  assert.equal(open([weekly(RIDE, 'TU')], at(16), [], { bikeOn: false }), null);
  assert.equal(open([weekly(STEADY, 'TU'), weekly(RUN, 'TU')], at(16), [], { bikeOn: false }), '15:ow-easy-run');
});

test('the last one of a plan that has ended is still offered, beside whatever comes then', () => {
  const last = look([once(LEGS, TUE)], at(16));
  assert.deepEqual([last.kind, last.open.item.id], ['plan', LEGS.id], 'Wednesday: nothing ahead');
  assert.deepEqual([look([once(LEGS, TUE)], at(17)).kind, open([once(LEGS, TUE)], at(17))], ['suggest', '15:st-legs'], 'before the gentle suggestion');
  const counted = { what: LEGS, rule: { start: dayKey(8), freq: 'week', every: 1, days: ['TU'], end: 'after', count: 2 } };
  assert.equal(open([counted], at(16)), '15:st-legs');
});

test('the changes of the clocks: days are calendar days, in a zone that has them', () => {
  const script = `
    import { upNext, validatePlan } from './js/core/my-plans.js';
    const w = { id: 'st-legs' };
    const ask = (start, now, updated = 1, done = []) => upNext({ plans: [validatePlan({ id: 'mp-a', name: 'A', updatedAt: updated, entries: [{ id: 'e1', what: { type: 'strength', id: w.id }, rule: { start } }] })],
      records: done.map((startedAt) => ({ kind: 'strength', startedAt, strength: { workout: w, sets: [] } })), now, lookups: { strength: () => w } }).open?.key ?? null;
    const L = (...a) => new Date(...a).getTime();
    console.log(JSON.stringify([new Date(2026, 9, 25, 12).getTimezoneOffset() !== new Date(2026, 9, 24, 12).getTimezoneOffset(),
      ask('2026-10-24', L(2026, 9, 26, 0, 0)), ask('2026-10-24', L(2026, 9, 26, 23, 59)), ask('2026-10-24', L(2026, 9, 27, 0, 0)), ask('2026-10-25', L(2026, 9, 27, 23, 59)),
      ask('2026-10-25', L(2026, 9, 26, 12), L(2026, 9, 25, 23, 59)), ask('2026-10-25', L(2026, 9, 26, 12), L(2026, 9, 26, 0, 0)), ask('2026-10-26', L(2026, 9, 27, 12), 1, [L(2026, 9, 25, 0, 0)]),
      ask('2027-03-27', L(2027, 2, 29, 0, 0)), ask('2027-03-27', L(2027, 2, 29, 23, 59)), ask('2027-03-27', L(2027, 2, 30, 0, 0)), ask('2027-03-28', L(2027, 2, 29, 0, 30)),
      ask('2027-03-28', L(2027, 2, 29, 12), L(2027, 2, 28, 23, 59)), ask('2027-03-28', L(2027, 2, 29, 12), L(2027, 2, 29, 0, 0)), ask('2027-03-29', L(2027, 2, 30, 12), 1, [L(2027, 2, 28, 0, 0)])]));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: new URL('..', import.meta.url), env: { ...process.env, TZ: 'Europe/Berlin' }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [true,
    '2026-10-24', '2026-10-24', null, '2026-10-25', '2026-10-25', null, null,
    '2027-03-27', '2027-03-27', null, '2027-03-28', '2027-03-28', null, null]);
});

// ---- the card -----------------------------------------------------------------------------------------------------------

/** The card on a page of its own; `go`, `goals`, `trained`: what a tap did; `set`: other records, another time. */
async function card(where, entries, now, o = {}) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: fakeDocument(), configurable: true, writable: true });
  const did = { go: [], goals: [], trained: [], sessions: [], picks: [] };
  let records = o.records ?? [];
  let clock = now;
  const lib = { workouts: o.workouts ?? [], plans: [planOf(entries)], combos: [COMBO], outdoor: [] };
  const ctx = { dom, settings: { units: 'metric', goals: {}, strength: {}, general: {}, training: {}, riding: {} }, events: fakeEvents(), ui: { toast() {} },
    router: { go: (x) => did.go.push(x) }, setGoal: (g) => did.goals.push(g), db: { rides: { list: async () => records } },
    library: { get: () => lib, update: async () => {} }, train: { start: (x) => did.trained.push(x) > 0 }, combo: { start: (c) => did.sessions.push(c.id) > 0 } };
  const up = createUpNext(ctx, { where, now: () => clock, onPick: (k) => did.picks.push(k) });
  try {
    await settle();
    await o.then({ el: up.el, did, ctx, lib, find: (s) => up.el.querySelector(s), texts: () => [...up.el.querySelectorAll('.dnext__when, .dnext__name, .dtile__sub, .tr-today__when, .tr-today__name, .tr-today__meta')].map((x) => x.textContent),
      set: async ({ records: r = records, now: at1 = clock }) => { records = r; clock = at1; ctx.events.emit('ride-saved', {}); await settle(); } });
  } finally {
    up.destroy();
    if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document;
  }
}

test('the card: "From …", its name and line, its Start, "Then …"; Do it again stays on Train', async () => {
  await card('today', WEEK, at(16), { then: ({ texts, find }) => {
    const [when, name, line, then, ...rest] = texts();
    assert.deepEqual([when, name, then, rest], ['From yesterday', 'Legs and glutes', 'Then Friday: Core 10', []]);
    assert.match(line, /^19 min · 5 exercises/);
    assert.equal(find('.dnext').dataset.kind, 'open');
    assert.equal(find('.dnext__go').getAttribute('aria-label'), en['today.next.start'].replace('{name}', 'Legs and glutes'));
  } });
  await card('workouts', WEEK, at(17), { then: ({ texts, find, did }) => {
    assert.deepEqual(texts().filter((_, i) => i !== 2), ['From Tuesday', 'Legs and glutes', 'Then tomorrow: Core 10']);
    assert.equal(find('.tr-today__go').textContent, 'Start');
    assert.equal(find('.tr-today--next'), null);
    assert.deepEqual(did.picks, ['open'], 'not "today", which hides Do it again');
  } });
  assert.match(readFileSync(new URL('../js/ui/views/workouts.js', import.meta.url), 'utf8'), /this\.again && this\.pickKind !== 'today'/);
  assert.ok(FIRST_TOUR.find((s) => s.id === 'start').at.includes('.upnext-slot .tr-today:not(.tr-today--next)'), 'the tour\'s ▶ is there');
});

test('"Then …": none without a next day, the date when it is the same weekday again, further off as everywhere', async () => {
  const thenOf = async (entries, now) => {
    let out;
    await card('today', entries, now, { then: ({ texts }) => { out = texts().slice(3); } });
    return out;
  };
  assert.deepEqual(await thenOf([once(LEGS, TUE)], at(17)), [], 'and no gentle suggestion beside it');
  assert.deepEqual(await thenOf([weekly(LEGS, 'TU')], at(17)), ['Then Tue 22 Dec: Legs and glutes']);
  assert.deepEqual(await thenOf([once(LEGS, TUE), once(CORE, 28)], at(17)), ['Then Mon 28 Dec: Core 10']);
  assert.deepEqual(await thenOf([once(LEGS, TUE), once(CORE, 22)], at(16)), ['Then Tue 22 Dec: Core 10']);
  assert.deepEqual(await thenOf([once(LEGS, TUE), once(CORE, 21)], at(16)), ['Then Monday: Core 10']);
});

test('a tap opens it, Start starts it, every kind on both pages', async () => {
  const cases = [[LEGS, '#/workout/st-legs', (d) => assert.equal(d.trained[0].workout.id, LEGS.id)],
    [RUN, '#/outdoor?w=ow-easy-run', (d) => assert.deepEqual(d.go, ['#/outdoor?w=ow-easy-run'])],
    [SESSION, '#/combo/cm-a', (d) => assert.deepEqual(d.sessions, ['cm-a'])],
    [RIDE, '#/ride', (d) => assert.deepEqual([d.goals[0].value, d.go], [1800, ['#/ride']])],
    [STEADY, '#/ride', (d) => assert.deepEqual([d.goals[0].workout.id, d.go], ['steady-30', ['#/ride']])]];
  for (const [what, hash, started] of cases) {
    const entries = [weekly(what, 'TU'), weekly(YOGA, 'SA')];
    await card('today', entries, at(17), { then: ({ find, did }) => { find('.dnext__open').click(); assert.deepEqual(did.go, [hash], what.type); } });
    await card('today', entries, at(17), { then: ({ find, did }) => { find('.dnext__go').click(); started(did); } });
    await card('workouts', entries, at(17), { then: ({ find, did }) => { find('.tr-today__go').click(); started(did); } });
  }
});

test('the card follows: midnight, an activity saved, one deleted', async () => {
  await card('today', WEEK, at(16, 23, 59), { then: async ({ texts, set, did }) => {
    const heads = () => [texts()[0], texts().at(-1)];
    assert.deepEqual(heads(), ['From yesterday', 'Then Friday: Core 10']);
    await set({ now: at(17, 0, 0) });
    assert.deepEqual(heads(), ['From Tuesday', 'Then tomorrow: Core 10']);
    await set({ records: [ride(at(17, 0, 0))] });
    assert.deepEqual([texts()[0], texts()[1]], ['Tomorrow', 'Core 10']);
    await set({ records: [] });
    assert.equal(texts()[0], 'From Tuesday');
    await set({ now: at(18, 0, 0) });
    assert.equal(texts()[0], 'Today');
    assert.deepEqual(did.picks, ['open', 'next', 'open', 'today']);
  } });
  // the quiet line of a later day, too, changes its word at midnight
  await card('today', [weekly(CORE, 'FR')], at(16, 23, 59), { then: async ({ texts, set }) => {
    assert.equal(texts()[0], 'Friday');
    await set({ now: at(17, 0, 0) });
    assert.equal(texts()[0], 'Tomorrow');
  } });
});

test('the words in three languages', () => {
  const NB = '\u00a0';
  assert.deepEqual([en, fr, de].map((d) => [d['upnext.from'], d['upnext.then']]), [['From {day}', 'Then {day}: {name}'],
    ['Prévu {day}', `Puis {day}${NB}: {name}`], ['Geplant: {day}', 'Dann {day}: {name}']]);
  // the language is chosen when the app's modules load: one start for each
  const said = (lang) => {
    const script = `const { fakeDocument, fakeEvents } = await import('./tests/fakes/fake-dom.mjs');
      globalThis.document = fakeDocument();
      globalThis.location = { protocol: 'https:' };
      globalThis.localStorage = { getItem: (k) => (k === 'momentum.lang' ? '${lang}' : null), setItem() {} };
      const dom = await import('./js/ui/dom.js');
      const { createUpNext } = await import('./js/ui/up-next.js');
      const entry = (id, what, day) => ({ id, what: { type: 'strength', id: what }, rule: { start: '2026-12-01', freq: 'week', every: 1, days: [day] } });
      const plans = [{ id: 'mp-a', name: 'A', entries: [entry('e1', 'st-legs', 'TU'), entry('e2', 'st-core-10', 'FR')] }];
      const ctx = { dom, settings: {}, events: fakeEvents(), db: { rides: { list: async () => [] } }, library: { get: () => ({ plans, workouts: [], combos: [] }) } };
      const out = [];
      for (const d of [16, 17]) {
        const up = createUpNext(ctx, { where: 'today', now: () => new Date(2026, 11, d, 12).getTime() });
        for (let i = 0; i < 12; i += 1) await new Promise((r) => setImmediate(r));
        out.push(up.el.querySelector('.dnext__when').textContent, [...up.el.querySelectorAll('.dtile__sub')].at(-1).textContent);
        up.destroy();
      }
      console.log(JSON.stringify(out));`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  };
  assert.deepEqual(said('fr'), ['Prévu hier', `Puis vendredi${NB}: Gainage 10`, 'Prévu mardi', `Puis demain${NB}: Gainage 10`]);
  assert.deepEqual(said('de'), ['Geplant: gestern', 'Dann Freitag: Rumpf 10', 'Geplant: Dienstag', 'Dann morgen: Rumpf 10']);
});

// ---- what must not change ------------------------------------------------------------------------------------------------

test('the widget keeps to the plan: the next planned day, its address and its end', async (t) => {
  const ctx = await rider();
  ctx.library = { get: () => ({ plans: [planOf(WEEK)], workouts: [], combos: [], outdoor: [] }) };
  ctx.settings = { ...ctx.settings, display: { ...ctx.settings?.display, widget: ['next'] } };
  ctx.ai = { ready: () => false };
  const phone = fakeApp([], ['widget', 'glance']);
  const { mock } = await import('node:test');
  await phoneOf(t, ctx, phone, at(17, 10));
  mock.timers.tick(600);
  for (let i = 0; i < 200 && !phone.calls.some((c) => c.op === 'widget.update'); i += 1) await settle();
  const sent = phone.calls.find((c) => c.op === 'widget.update').args;
  const next = sent.glance.items.next;
  assert.deepEqual([next.value, next.sub, next.open, next.ends], ['Core 10', 'Fri 18 Dec', '#/workout/st-core-10', at(19, 0)]);
  assert.ok(!JSON.stringify(sent).includes('Legs'), 'nothing of Tuesday');
});
