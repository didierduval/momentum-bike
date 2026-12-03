// 2.9.0: workout reminders for plans and the two ready-made mixed plans (UX §7.51, §9.41; PLAN features 19 and 20):
// js/core/ready-plans.js (the plans, their layout as a plan of yours, the equipment fall-back), "one more round"
// (strength.js oneMoreRound, an entry's `more` in my-plans.js and in a shared plan), the calendar rules of a plan
// entry (calendar.js ruleRrule, entryEvent, icsEvents, googleEventUrl), js/ui/plan-calendar.js (event lengths, a plan's
// events), the plan sheet's list and sharing a ready-made plan by id. Dates are local calendar days: any time zone.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { oneMoreRound, validateStrengthWorkout } from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { LIBRARY } from '../js/core/workouts.js';
import { comingUp, itemsOn, liveItem, upNext, validatePlan } from '../js/core/my-plans.js';
import {
  FALLBACK_STRENGTH, READY_PLANS, READY_PLAN_IDS, readyDefaultDays, readyEntries, readyPlanById, readyShape,
  readyStretches, readyToMyPlan, slotDays,
} from '../js/core/ready-plans.js';
import { entryEvent, googleEventUrl, icsEvents, ruleRrule } from '../js/core/calendar.js';
import { myPlanEnvelope, planEnvelope, readEnvelope, sharedMyPlan } from '../js/core/share-model.js';
import { decodeShare, encodeShare } from '../js/core/share-code.js';
import { eventMinutes, itemSec, planEvents } from '../js/ui/plan-calendar.js';
import { listedPlans, readyOverview } from '../js/ui/training-plan.js';
import { reminderPlans } from '../js/ui/reminders.js';
import { STRINGS } from '../js/ui/strings.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const at = (d, h = 12, m = 0) => new Date(2026, 10, 30 + d, h, m).getTime();   // d: 0 = Monday 30 Nov 2026
const lookups = (bikeOn = true) => ({
  strength: (id) => strengthWorkoutById(id),
  bike: (id) => LIBRARY.find((w) => w.id === id) ?? null,
  bikeOn,
});
const done = (id, startedAt) => ({ id: `w-${startedAt}`, kind: 'strength', startedAt, source: 'timer',
  strength: { workout: { id }, sets: Array.from({ length: 6 }, () => ({ ex: 'plank', status: 'done' })) }, summary: {} });

// ---- one more round -------------------------------------------------------------------------------------------------

test('oneMoreRound: a circuit gets a round, a Sets block a set of each exercise; AMRAP, ladders, warm-up stay', () => {
  const full = strengthWorkoutById('st-full-body');
  const more = oneMoreRound(full);
  const main = (w) => w.blocks.filter((b) => b.kind === 'main');
  assert.deepEqual(main(more).map((b) => b.rounds), main(full).map((b) => b.rounds + 1));
  assert.equal(more.id, full.id, 'the same id: the plan day and "Last time" still name it');
  assert.ok(validateStrengthWorkout(more), 'still a valid workout');
  const legs = strengthWorkoutById('st-legs');
  const legs2 = oneMoreRound(legs, 1);
  assert.deepEqual(main(legs2).flatMap((b) => b.items.map((it) => it.sets)),
    main(legs).flatMap((b) => b.items.map((it) => it.sets + 1)));
  const odd = { id: 'sw-sam', blocks: [
    { kind: 'warmup', format: 'circuit', rounds: 1, items: [] },
    { kind: 'main', format: 'amrap', rounds: 20, capSec: 600, items: [] },
    { kind: 'main', format: 'sets', rounds: 1, items: [{ ex: 'push-up', sets: 4, ladder: [10, 8, 6, 4] },
      { ex: 'squat', sets: 10 }] },
    { kind: 'main', format: 'circuit', rounds: 20, items: [] },
  ] };
  const o = oneMoreRound(odd, 2);
  assert.equal(o.blocks[0].rounds, 1, 'the warm-up stays');
  assert.equal(o.blocks[1].rounds, 20, 'AMRAP stays');
  assert.deepEqual(o.blocks[2].items.map((it) => it.sets), [4, 10], 'a ladder keeps its sets; 10 sets at most');
  assert.equal(o.blocks[3].rounds, 20, '20 rounds at most');
  assert.equal(oneMoreRound(full, 0), full);
  assert.equal(odd.blocks[2].items[1].sets, 10, 'the workout itself is untouched');
});

test('an entry\'s `more`: kept for a strength workout (1–3), dropped elsewhere; the live item runs the harder one', () => {
  const p = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'strength', id: 'st-core-10' }, rule: { start: '2026-11-30', freq: 'week', days: ['MO'] },
      more: 1 },
    { id: 'e2', what: { type: 'ride', sec: 1800 }, rule: { start: '2026-11-30', freq: 'once' }, more: 1 },
    { id: 'e3', what: { type: 'strength', id: 'st-legs' }, rule: { start: '2026-11-30', freq: 'once' }, more: 9 },
  ] });
  assert.equal(p.entries[0].more, 1);
  assert.equal('more' in p.entries[1], false, 'a ride has no rounds');
  assert.equal('more' in p.entries[2], false, 'more than 3 is dropped');
  const core = strengthWorkoutById('st-core-10');
  const item = liveItem({ type: 'strength', id: 'st-core-10' }, lookups(), 1);
  assert.equal(item.more, 1);
  assert.equal(item.workout.blocks.find((b) => b.kind === 'main').rounds,
    core.blocks.find((b) => b.kind === 'main').rounds + 1);
  assert.equal(liveItem({ type: 'strength', id: 'st-core-10' }, lookups()).workout, core);
  const today = itemsOn([p], '2026-11-30', lookups());
  assert.equal(today[0].item.more, 1, 'Up next starts the harder workout');
  assert.equal(comingUp(p, '2026-11-30', lookups(), { limit: 1 })[0].item.more, 1);
});

// ---- the ready-made plans ---------------------------------------------------------------------------------------------

test('the two ready-made plans: shapes, ids, defaults, every workout exists, names in three languages', () => {
  assert.deepEqual(READY_PLAN_IDS, ['legs-cycling', 'strength-basics']);
  const legs = readyPlanById('legs-cycling');
  const basics = readyPlanById('strength-basics');
  assert.deepEqual(readyShape(legs), { weeks: 6, perWeek: 4, total: 24 });
  assert.deepEqual(readyShape(basics), { weeks: 4, perWeek: 3, total: 12 });
  assert.equal(legs.bike, true);
  assert.equal(basics.bike, false);
  assert.ok(basics.weeks.flat().every((d) => d.type === 'strength'), 'Strength basics needs no bike');
  assert.deepEqual(readyDefaultDays(legs), ['MO', 'TU', 'TH', 'SA']);
  assert.deepEqual(readyDefaultDays(basics), ['MO', 'WE', 'FR']);
  for (const p of READY_PLANS) {
    for (const d of p.weeks.flat()) {
      assert.ok(d.type === 'bike' ? LIBRARY.some((w) => w.id === d.id) : strengthWorkoutById(d.id), d.id);
    }
    for (const dict of [STRINGS, FR, DE]) {
      for (const k of ['name', 'short', 'desc']) assert.ok(dict[`plan.${p.id}.${k}`], `${p.id}.${k}`);
    }
  }
  // PLAN §3.5: rides Steady 30 + Cadence builder (weeks 1–3), Endurance 45 + Hill repeats (4–6); strength Legs and
  // glutes (1–2), Band lower body (3–4), Dumbbell full body (5–6), Core 10 on the second day; basics one more round 3–4
  assert.deepEqual(legs.weeks.map((w) => w.map((d) => d.id).join(' ')), [
    'steady-30 st-legs cadence-builder st-core-10', 'steady-30 st-legs cadence-builder st-core-10',
    'steady-30 st-band-lower cadence-builder st-core-10', 'endurance-45 st-band-lower hill-repeats st-core-10',
    'endurance-45 st-dumbbell hill-repeats st-core-10', 'endurance-45 st-dumbbell hill-repeats st-core-10']);
  assert.deepEqual(basics.weeks.map((w) => w.map((d) => d.more ?? 0)), [[0, 0, 0], [0, 0, 0], [1, 1, 1], [1, 1, 1]]);
  assert.deepEqual(readyStretches(basics).map((s) => [s.from, s.to]), [[1, 2], [3, 4]]);
  const over = readyOverview(basics);
  assert.deepEqual(over.map((w) => w.title), ['Weeks 1–2', 'Weeks 3–4 · one more round']);
  assert.equal(over[1].rides, 'Full body circuit · Core 10 · Legs and glutes');
});

test('slotDays: the picked days in the order they come from the first day', () => {
  assert.deepEqual(slotDays('2026-12-03', ['MO', 'TU', 'TH', 'SA']), ['TH', 'SA', 'MO', 'TU']);   // a Thursday
  assert.deepEqual(slotDays('2026-11-30', new Set(['FR', 'MO', 'WE'])), ['MO', 'WE', 'FR']);
  assert.deepEqual(slotDays('nope', ['MO']), []);
});

test('readyEntries: one weekly entry per day and stretch of weeks, ending after those weeks, rides and strength alternating', () => {
  const e = readyEntries('legs-cycling', { start: '2026-12-03', days: ['MO', 'TU', 'TH', 'SA'] });
  assert.equal(e.length, 8);
  const rows = e.map((x) => `${x.what.id} ${x.rule.days[0]} ${x.rule.start} ×${x.rule.count}`);
  assert.deepEqual(rows, [
    'steady-30 TH 2026-12-03 ×3', 'st-legs SA 2026-12-03 ×2', 'cadence-builder MO 2026-12-03 ×3',
    'st-core-10 TU 2026-12-03 ×6', 'st-band-lower SA 2026-12-17 ×2', 'endurance-45 TH 2026-12-24 ×3',
    'hill-repeats MO 2026-12-24 ×3', 'st-dumbbell SA 2026-12-31 ×2']);
  assert.ok(e.every((x) => x.rule.freq === 'week' && x.rule.end === 'after' && x.rule.every === 1));
  // 24 days in all, each plan week holds its 4 days, one plan day a day
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: e });
  const days = comingUp(plan, '2026-12-03', lookups(), { limit: 99 });
  assert.equal(days.length, 24);
  assert.equal(new Set(days.map((d) => d.key)).size, 24);
  assert.deepEqual(days.slice(0, 4).map((d) => d.key), ['2026-12-03', '2026-12-05', '2026-12-07', '2026-12-08']);
  assert.equal(days.at(-1).key, '2027-01-12');
  // without the bike, the rides drop out
  assert.equal(comingUp(plan, '2026-12-03', lookups(false), { limit: 99 }).length, 12);
});

test('readyEntries: the equipment fall-back, the extra round, and what does not make a start', () => {
  const noKit = readyEntries('legs-cycling', { start: '2026-11-30', days: ['MO', 'TU', 'TH', 'SA'],
    fits: (id) => id === 'st-legs' || id === 'st-core-10' });
  const strength = noKit.filter((x) => x.what.type === 'strength').map((x) => `${x.what.id} ×${x.rule.count}`);
  assert.deepEqual(strength, ['st-legs ×6', 'st-core-10 ×6'], 'Legs and glutes again without bands or dumbbells');
  assert.equal(FALLBACK_STRENGTH, 'st-legs');
  const basics = readyEntries('strength-basics', { start: '2026-11-30', days: ['MO', 'WE', 'FR'] });
  assert.deepEqual(basics.map((x) => [x.what.id, x.rule.start, x.rule.count, x.more ?? 0]), [
    ['st-full-body', '2026-11-30', 2, 0], ['st-core-10', '2026-11-30', 2, 0], ['st-legs', '2026-11-30', 2, 0],
    ['st-full-body', '2026-12-14', 2, 1], ['st-core-10', '2026-12-14', 2, 1], ['st-legs', '2026-12-14', 2, 1]]);
  assert.equal(readyEntries('strength-basics', { start: '2026-11-30', days: ['MO', 'WE'] }), null, 'three days');
  assert.equal(readyEntries('strength-basics', { start: '2026-11-30', days: ['MO', 'WE', 'FR', 'SA'] }), null);
  assert.equal(readyEntries('get-started', { start: '2026-11-30', days: ['MO', 'WE', 'FR'] }), null, 'a ride plan');
  assert.equal(readyEntries('strength-basics', { start: '30/11', days: ['MO', 'WE', 'FR'] }), null);
});

test('readyToMyPlan: a plan of yours named after it, switched on; Up next shows its first day', () => {
  const p = readyToMyPlan('strength-basics', { now: at(0, 9), name: 'Strength basics', start: '2026-11-30',
    days: ['MO', 'WE', 'FR'], taken: ['mp-x'], names: ['Strength basics'] });
  assert.equal(p.name, 'Strength basics 2', 'made unique');
  assert.equal(p.paused, false);
  assert.equal(p.entries.length, 6);
  assert.equal(p.entries[3].more, 1);
  const pick = upNext({ plans: [p], records: [], now: at(0, 9), lookups: lookups(false) });
  assert.equal(pick.kind, 'today');
  assert.equal(pick.item.id, 'st-full-body');
  const after = upNext({ plans: [p], records: [done('st-full-body', at(0, 10))], now: at(0, 11), lookups: lookups() });
  assert.equal(after.kind, 'next');
  assert.equal(after.key, '2026-12-02');
  const week3 = upNext({ plans: [p], records: [], now: at(14, 9), lookups: lookups() });
  assert.equal(week3.item.more, 1, 'week 3: one more round');
  assert.equal(readyToMyPlan('strength-basics', { now: 1, name: 'x', start: '2026-11-30', days: [] }), null);
});

// ---- sharing ----------------------------------------------------------------------------------------------------------

test('sharing: a ready-made plan travels by id; a plan of yours carries its extra rounds', async () => {
  for (const id of READY_PLAN_IDS) {
    const env = planEnvelope(id, { appVersion: '2.9.0', lang: 'fr' });
    const back = readEnvelope(await decodeShare(await encodeShare(env)));
    assert.deepEqual([back.kind, back.lib], ['p', id]);
  }
  const mine = readyToMyPlan('strength-basics', { now: at(0), name: 'Strength basics', start: '2026-11-30',
    days: ['MO', 'WE', 'FR'] });
  const env = myPlanEnvelope(mine, { strength: () => null, appVersion: '2.9.0', lang: 'en' });
  assert.deepEqual(env.d.e.map((e) => e.mo ?? 0), [0, 0, 0, 1, 1, 1]);
  const back = readEnvelope(await decodeShare(await encodeShare(env)));
  const got = sharedMyPlan(back, { library: { plans: [] }, now: at(1), lang: 'en' });
  assert.deepEqual(got.plan.entries.map((e) => e.more ?? 0), [0, 0, 0, 1, 1, 1]);
});

test('the plan sheet lists the ride plans, then the ready-made ones; without the bike only Strength basics', () => {
  assert.deepEqual(listedPlans(true).map((p) => p.id), ['get-started', 'ride-45', 'stamina-60', 'get-faster',
    'legs-cycling', 'strength-basics']);
  assert.deepEqual(listedPlans(false).map((p) => [p.id, p.ready, p.perWeek]), [['strength-basics', true, 3]]);
});

// ---- a plan's days to the calendar -----------------------------------------------------------------------------------

const R = (r) => ({ every: 1, days: [], monthBy: 'date', end: 'never', until: null, count: null, ...r });

test('ruleRrule: every kind of repeat rule as RFC 5545', () => {
  assert.equal(ruleRrule(R({ start: '2026-12-03', freq: 'once' })), '');
  assert.equal(ruleRrule(R({ start: '2026-12-03', freq: 'day', every: 2 })), 'FREQ=DAILY;INTERVAL=2');
  assert.equal(ruleRrule(R({ start: '2026-12-03', freq: 'week', days: ['TH', 'MO'] })),
    'FREQ=WEEKLY;BYDAY=MO,TH;WKST=MO');
  assert.equal(ruleRrule(R({ start: '2026-12-05', freq: 'month' })), 'FREQ=MONTHLY;BYMONTHDAY=5');
  assert.equal(ruleRrule(R({ start: '2026-12-04', freq: 'month', monthBy: 'weekday', end: 'on', until: '2027-03-31' })),
    'FREQ=MONTHLY;BYDAY=1FR;UNTIL=20270331T235959');
  assert.equal(ruleRrule(R({ start: '2026-12-31', freq: 'month', monthBy: 'weekday' })), 'FREQ=MONTHLY;BYDAY=5TH');
  assert.equal(ruleRrule(R({ start: '2026-12-03', freq: 'year', every: 3, end: 'after', count: 4 })),
    'FREQ=YEARLY;INTERVAL=3;COUNT=4');
});

test('entryEvent: from the first day ahead, the times still to come, the workout\'s length', () => {
  const r = R({ start: '2026-11-26', freq: 'week', days: ['TH'], end: 'after', count: 3 });
  assert.deepEqual(entryEvent(r, { fromKey: '2026-12-03', time: '07:30', minutes: 45 }), {
    start: '20261203T073000', end: '20261203T081500', rule: 'FREQ=WEEKLY;BYDAY=TH;WKST=MO;COUNT=2', first: '2026-12-03' });
  assert.equal(entryEvent(r, { fromKey: '2026-12-11', time: '07:30' }), null, 'all three are past');
  assert.equal(entryEvent(R({ start: '2026-11-02', freq: 'once' }), { fromKey: '2026-12-03', time: '18:00' }), null);
  assert.equal(entryEvent(r, { fromKey: '2026-12-03', time: '25:00' }), null);
  const late = entryEvent(R({ start: '2026-12-03', freq: 'day' }), { fromKey: '2026-12-03', time: '23:45', minutes: 30 });
  assert.equal(late.end, '20261204T001500', 'past midnight: the next day, no time zone');
});

test('icsEvents and googleEventUrl: several events in one file, one event a link', () => {
  const a = entryEvent(R({ start: '2026-12-03', freq: 'week', days: ['TH'] }), { fromKey: '2026-12-03', time: '18:00' });
  const b = entryEvent(R({ start: '2026-12-05', freq: 'once' }), { fromKey: '2026-12-03', time: '18:00', minutes: 60 });
  const text = icsEvents([{ ...a, uid: 'a@momentum', title: 'Core 10 · Momentum', details: 'Open Momentum', alarm: 'Time for Core 10' },
    { ...b, uid: 'b@momentum', title: 'Ride 60 min · Momentum', details: 'x', alarm: 'y' }], { now: Date.UTC(2026, 11, 3) });
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2);
  assert.equal(text.match(/RRULE:/g).length, 1, 'a one-off has no rule');
  assert.ok(text.includes('DTSTART:20261205T180000\r\nDTEND:20261205T190000'));
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.equal(icsEvents([], { now: Date.UTC(2026, 11, 3) }), null);
  const url = new URL(googleEventUrl(a, { title: 'Core 10 · Momentum', details: 'Open' }));
  assert.equal(url.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=TH;WKST=MO');
  assert.equal(url.searchParams.get('dates'), '20261203T180000/20261203T183000');
  assert.equal(new URL(googleEventUrl(b, { title: 't', details: 'd' })).searchParams.has('recur'), false);
});

test('plan-calendar: event lengths, a plan\'s events from today, the plans the reminders sheet offers', () => {
  assert.equal(eventMinutes(null), 30);
  assert.equal(eventMinutes(8 * 60), 15);
  assert.equal(eventMinutes(16 * 60 + 5), 20);
  assert.equal(eventMinutes(10 * 3600), 240);
  const lk = lookups();
  assert.equal(itemSec({ type: 'ride', sec: 1800 }, lk), 1800);
  assert.ok(itemSec(liveItem({ type: 'strength', id: 'st-core-10' }, lk), lk) > 300);
  const p = readyToMyPlan('legs-cycling', { now: at(0), name: 'Stronger legs for cycling', start: '2026-11-30',
    days: ['MO', 'TU', 'TH', 'SA'] });
  const evs = planEvents(p, { today: '2026-12-10', time: '18:00', lookups: lk });
  // Legs and glutes (Tuesdays 1 and 8 December) is over by Thursday 10 December: 7 events, each with what is left
  assert.deepEqual(evs.map((x) => `${x.entry.what.id} ${x.ev.first} ${x.ev.rule.match(/COUNT=(\d+)/)?.[1]}`), [
    'steady-30 2026-12-14 1', 'cadence-builder 2026-12-10 2', 'st-core-10 2026-12-12 5', 'st-band-lower 2026-12-15 2',
    'endurance-45 2026-12-21 3', 'hill-repeats 2026-12-24 3', 'st-dumbbell 2026-12-29 2']);
  assert.equal(evs[2].name, 'Core 10', 'the name the calendar shows');
  assert.equal(evs[0].ev.end, '20261214T183000', 'Steady 30 takes 30 min');
  assert.equal(planEvents(p, { today: '2026-12-10', time: '18:00', lookups: lookups(false) }).length, 3, 'no rides');
  assert.deepEqual(reminderPlans([p, { ...p, id: 'mp-off', paused: true }, { ...p, id: 'mp-empty', entries: [] }, null])
    .map((x) => x.id), [p.id]);
});

test('copy: the 2.9.0 strings in three languages, French typography, the UX tables', () => {
  const keys = Object.keys(STRINGS).filter((k) => /^(rplan|pcal|plan\.ready)\./.test(k));
  assert.ok(keys.length >= 25);
  for (const k of keys) {
    assert.ok(FR[k] && DE[k], `${k} in FR and DE`);
    assert.doesNotMatch(FR[k], / [:;!?]/, `${k}: French narrow spaces`);
    assert.doesNotMatch(DE[k], /\bSie\b/, `${k}: du`);
  }
  assert.equal(STRINGS['set.goals.reminders'], 'Workout reminders');
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8');
  assert.match(ux, /\n### 7\.51 Workout reminders and ready-made plans \(2\.9\.0\)/);
  assert.match(ux, /\n### 9\.41 Workout reminders and ready-made plans \(2\.9\.0\)/);
});
