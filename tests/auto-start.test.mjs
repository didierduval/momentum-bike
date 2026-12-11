// 3.14 (ARCHITECTURE §10 D56, UX_SPEC §7.70): what pedalling starts — js/ui/auto-start.js. The choices (the running
// session's bike part, today's planned session that starts on the bike, today's bike workout while the Bike page has
// no goal, else a ride; "Just a ride" and at most 2 other sessions), a session started from the question (its part
// began with the ride, so the ride is the part), and the sheet's flow on a recorder that asks (a tap, no tap, Not now,
// closed, dropped). Fixtures use the name "Sam". Run: node --test tests/auto-start.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MORE_SESSIONS, bikeSessions, choiceWords, startChoice, startChoices, todaysItems, wireAutoStart,
} from '../js/ui/auto-start.js';
import { validateCombo } from '../js/core/combo.js';
import { validatePlan } from '../js/core/my-plans.js';
import { Emitter } from '../js/core/emitter.js';
import { createComboRunner } from '../js/ui/combo-run.js';
import { STRINGS } from '../js/ui/strings.js';
import { T0, rig } from './recorder-rig.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PEDAL = { cadence: 85 };
const STOP = { cadence: 0 };
const ride = (min) => ({ type: 'ride', sec: min * 60 });
const core = { type: 'strength', id: 'st-core-10' };
const combo = (id, name, parts) => validateCombo({ id, name, parts, createdAt: 1, updatedAt: 1 });
const MIX = combo('cm-sam', "Sam's mix", [ride(60), core]);                       // starts on the bike
const EASY = combo('cm-easy', 'Easy then core', [{ type: 'bike', id: 'easy-20' }, core]);
const FLOOR = combo('cm-floor', 'Core first', [core, ride(20)]);                 // starts on the floor
const LATE = combo('cm-late', 'Late one', [ride(30), core]);

/** An app context as app.js builds it, enough for the runner, the plan lookups and the choices. */
function appCtx({ combos = [MIX, EASY, FLOOR, LATE], plans = [], goal = { type: 'free', value: null, zone: null },
  recorder = null, clock = () => T0 } = {}) {
  const events = new Emitter();
  const log = { goals: [], routes: [], toasts: [] };
  const ctx = {
    events,
    recorder,
    settings: { goals: { ride: goal }, activities: { bike: true }, strength: {}, units: 'metric' },
    library: { get: () => ({ workouts: [], combos, plans, equipment: null }) },
    db: { kv: { get: async (k, d) => d, set: async () => {}, delete: async () => {} } },
    setGoal(g) {   // as app.js: the recorder's idle goal (refused while riding) and goals.ride
      const ok = recorder ? recorder.setGoal(g) : true;
      ctx.settings = { ...ctx.settings, goals: { ...ctx.settings.goals, ride: g } };
      log.goals.push(g);
      events.emit('settings', { patch: { goals: { ride: g } } });
      return ok;
    },
    train: { start: () => true },
    router: { go: (h) => log.routes.push(h) },
    activity: () => (recorder && ['riding', 'paused'].includes(recorder.state) ? 'ride' : null),
    ui: { toast: (m) => log.toasts.push(m) },
  };
  ctx.combo = createComboRunner(ctx, { now: clock });
  return { ctx, log, events };
}

const sessions = (ctx, records = []) => bikeSessions(ctx, records);
const kinds = (c) => [c.first.kind, ...c.more.map((x) => (x.kind === 'session' ? x.combo.id : x.kind))];

// ---- the choices ------------------------------------------------------------------------------------------------------

test('bikeSessions: the sessions that can start and begin on the bike, with when each was last done', () => {
  const { ctx } = appCtx();
  const list = sessions(ctx, [
    { id: 'a', startedAt: 5000, combo: { id: 'run-a', index: 0, count: 2, name: 'x', sid: 'cm-late' } },
    { id: 'b', startedAt: 9000, combo: { id: 'run-b', index: 1, count: 2, name: 'x', sid: 'cm-late' } },
    { id: 'c', startedAt: 7000, combo: { id: 'run-c', index: 0, count: 2, name: 'x', sid: 'cm-easy' } }]);
  assert.deepEqual(list.map((s) => [s.combo.id, s.lastAt]), [['cm-sam', 0], ['cm-easy', 7000], ['cm-late', 9000]]);
  assert.equal(list[1].def.parts[0].workout.id, 'easy-20');
});

test('nothing planned: a ride with the Bike page\'s goal; the other sessions under it, latest done first', () => {
  const { ctx } = appCtx();
  const all = sessions(ctx, [{ id: 'b', startedAt: 9000, combo: { id: 'run-b', index: 0, count: 2, name: 'x', sid: 'cm-late' } }]);
  const c = startChoices({ sessions: all });
  assert.deepEqual(kinds(c), ['ride', 'cm-late', 'cm-sam']);
  assert.equal(c.more.length, MORE_SESSIONS);
  const easy = startChoices({ sessions: all, goal: { type: 'workout', value: 1200, zone: null, workout: { id: 'easy-20' } } });
  assert.deepEqual(kinds(easy), ['ride', 'cm-easy', 'cm-late'], 'the session that begins with the Bike page\'s workout first');
});

test('today\'s planned session that starts on the bike is the first choice; one that does not is passed over', () => {
  const { ctx } = appCtx();
  const all = sessions(ctx);
  const c = startChoices({ today: [{ type: 'session', id: 'cm-sam', workout: MIX }], sessions: all });
  assert.equal(c.first.kind, 'session');
  assert.equal(c.first.combo.id, 'cm-sam');
  assert.deepEqual(kinds(c), ['session', 'ride', 'cm-easy', 'cm-late'], '"Just a ride", then the others');
  const floor = startChoices({ today: [{ type: 'session', id: 'cm-floor', workout: FLOOR },
    { type: 'session', id: 'cm-easy', workout: EASY }], sessions: all });
  assert.equal(floor.first.combo.id, 'cm-easy', 'the floor-first one is not what pedalling means');
});

test('today\'s bike workout or ride starts while the Bike page has no goal; the Bike page\'s own goal wins', () => {
  const item = { type: 'ride', sec: 1800 };
  const free = startChoices({ today: [item] });
  assert.equal(free.first.kind, 'item');
  assert.deepEqual(free.first.goal, { type: 'time', value: 1800, zone: null });
  assert.deepEqual(kinds(free), ['item', 'ride']);
  const set = startChoices({ today: [item], goal: { type: 'distance', value: 10_000, zone: null } });
  assert.equal(set.first.kind, 'ride');
  const after = startChoices({ today: [item, { type: 'session', id: 'cm-sam', workout: MIX }],
    goal: { type: 'distance', value: 10_000, zone: null }, sessions: sessions(appCtx().ctx) });
  assert.equal(after.first.kind, 'ride', 'the first bike thing of the day decides');
});

test('a running session: its bike part first (armed: nothing else; not yet: "Just a ride"); else a ride', () => {
  const { ctx } = appCtx();
  const all = sessions(ctx);
  assert.equal(ctx.combo.start(MIX), true);
  const armed = startChoices({ cursor: ctx.combo.cursor, sessions: all });
  assert.deepEqual(kinds(armed), ['part'], 'the part set its goal: this ride is the part');
  assert.equal(armed.first.armed, true);
  const waiting = startChoices({ cursor: { ...ctx.combo.cursor, phase: 'transition' }, sessions: all });
  assert.deepEqual(kinds(waiting), ['part', 'ride'], 'no other session while one runs');
  const onFloor = startChoices({ cursor: { ...ctx.combo.cursor, index: 1, phase: 'transition' }, sessions: all });
  assert.deepEqual(kinds(onFloor), ['ride']);
});

test('todaysItems: today\'s plan items not done yet, in plan order', () => {
  const now = new Date(2026, 11, 10, 18).getTime();
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-12-01', freq: 'day', every: 1 } },
    { id: 'e2', what: { type: 'ride', sec: 1800 }, rule: { start: '2026-12-01', freq: 'day', every: 1 } }] });
  const { ctx } = appCtx({ plans: [plan] });
  assert.deepEqual(todaysItems(ctx, [], now).map((x) => x.type), ['session', 'ride']);
  const c = startChoices({ today: todaysItems(ctx, [], now), sessions: sessions(ctx) });
  assert.equal(c.first.combo.id, 'cm-sam');
});

test('choiceWords: the big line and the line under it', () => {
  const { ctx } = appCtx();
  const s = choiceWords(ctx, { kind: 'session', combo: MIX });
  assert.equal(s.name, "Sam's mix");
  assert.match(s.meta, /^Session · About 1 h 1\d min · 2 parts$/);
  assert.deepEqual(choiceWords(ctx, { kind: 'ride' }, { primary: true }), { name: 'Ride', meta: 'Free ride', icon: 'bike' });
  assert.equal(choiceWords(ctx, { kind: 'ride' }).name, 'Just a ride');
  assert.deepEqual(choiceWords(ctx, { kind: 'item', item: { type: 'ride', sec: 1800 } }),
    { name: 'Ride 30 min', meta: 'Planned for today', icon: 'calendar' });
  ctx.combo.start(MIX);
  const part = choiceWords(ctx, { kind: 'part', armed: true });
  assert.equal(part.meta, "Part 1 of 2 · Sam's mix");
});

// ---- starting a choice on a recorder that asks ------------------------------------------------------------------------

test('a session from the question: its part began with the ride — the ride is part 1, its goal frozen at the start', () => {
  const r = rig({ askFirst: true });
  const { ctx, log } = appCtx({ recorder: r.rec, clock: () => r.clock.now });
  r.run(7, PEDAL);
  assert.equal(r.rec.state, 'idle');
  assert.equal(startChoice(ctx, r.rec, { kind: 'session', combo: MIX }), true);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0, 'from the first pedalling second');
  assert.equal(r.rec.goal.type, 'time');
  assert.equal(r.rec.goal.value, 3600, 'the bike part\'s goal, set before the ride began');
  assert.equal(ctx.combo.cursor.partAt, T0);
  assert.equal(ctx.combo.cursor.startedAt, T0);
  const link = ctx.combo.tag({ id: 'r1', startedAt: r.rec.startedAt });
  assert.deepEqual([link.index, link.count, link.sid], [0, 2, 'cm-sam'], 'the ride is the session\'s first part');
  assert.deepEqual(log.routes, ['#/ride']);
});

test('the running session\'s part from the question (not armed yet): started at the first pedalling second', () => {
  const r = rig({ askFirst: true });
  const { ctx } = appCtx({ recorder: r.rec, clock: () => r.clock.now });
  ctx.combo.start(FLOOR);   // Core first: the player; then the ride part waits
  ctx.events.emit('ride-saved', { ride: { id: 's1', kind: 'strength', startedAt: T0 - 1, combo: { ...ctx.combo.tag({
    kind: 'strength', startedAt: T0 }) } } });
  assert.equal(ctx.combo.cursor.phase, 'transition');
  r.clock.now += 60_000;
  r.run(6, PEDAL);
  const since = r.rec.autoStartPending.since;
  assert.equal(startChoice(ctx, r.rec, startChoices({ cursor: ctx.combo.cursor }).first), true);
  assert.equal(ctx.combo.cursor.partAt, since);
  assert.equal(ctx.combo.tag({ id: 'r2', startedAt: r.rec.startedAt }).index, 1);
  assert.equal(r.rec.goal.value, 1200);
});

/** A stand-in for js/ui/dom.js: elements as plain objects, the sheet recorded. */
function fakeUi() {
  const sheets = [];
  const el = (tag, props, ...kids) => ({ tag, props: props ?? {}, kids: kids.flat(Infinity).filter((k) => k != null && k !== false),
    textContent: '', style: { setProperty() {} }, prepend(x) { this.kids.unshift(x); } });
  const ui = {
    h: el,
    icon: (name) => el('svg', { name }),
    sheet: (body, opts) => {
      const s = { body, opts, closed: null };
      sheets.push(s);
      return (reason = 'close') => {
        if (s.closed) return;
        s.closed = reason;
        opts.onClose?.(reason);
      };
    },
  };
  const all = (node, out = []) => {
    if (Array.isArray(node)) node.forEach((n) => all(n, out));
    else if (node && typeof node === 'object' && node.tag) {
      out.push(node);
      all(node.kids, out);
    }
    return out;
  };
  const buttons = (s) => all(s.body).filter((n) => n.tag === 'button');
  const tap = (s, kind) => buttons(s).find((b) => b.props.dataset?.kind === kind).props.onClick();
  return { ui, sheets, buttons, tap };
}

function asked({ settings, combos, plans } = {}) {
  const r = rig({ askFirst: true, settings });
  const { ctx, log } = appCtx({ recorder: r.rec, clock: () => r.clock.now, combos, plans });
  const f = fakeUi();
  const wired = wireAutoStart(ctx, { recorder: r.rec, records: () => [], now: () => r.clock.now, ui: f.ui });
  return { r, ctx, log, f, wired };
}

test('the sheet: four pedalling seconds open it — big buttons, first choice first, Not now last; no history entry', () => {
  const { r, f, wired } = asked();
  r.run(3, PEDAL);
  assert.equal(f.sheets.length, 0);
  r.run(1, PEDAL);
  assert.equal(f.sheets.length, 1);
  assert.equal(wired.open, true);
  const s = f.sheets[0];
  assert.equal(s.opts.title, 'Start recording?');
  assert.equal(s.opts.history, false, 'opened without a tap');
  assert.equal(s.opts.cls, 'sheet--autostart');
  assert.deepEqual(f.buttons(s).map((b) => b.props.dataset.kind), ['ride', 'session', 'session', 'later']);
  assert.equal(s.opts.initialFocus, f.buttons(s)[0]);
  r.run(6, PEDAL);
  assert.equal(r.rec.state, 'riding', 'no tap: it starts');
  assert.equal(s.closed, 'done');
  assert.equal(wired.open, false);
});

test('no tap: the planned session starts by itself after 10 s — before the ride, so the ride is its part', () => {
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-01-01', freq: 'day', every: 1 } }] });
  const { r, ctx, f } = asked({ plans: [plan] });
  r.run(4, PEDAL);
  assert.equal(f.buttons(f.sheets[0])[0].props.dataset.kind, 'session');
  r.run(6, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.equal(r.rec.goal.value, 3600);
  assert.equal(ctx.combo.cursor.def.id, 'cm-sam');
  assert.equal(ctx.combo.tag({ id: 'r1', startedAt: r.rec.startedAt }).index, 0);
});

test('a tap on "Just a ride" starts a plain ride at once; the session does not start', () => {
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-01-01', freq: 'day', every: 1 } }] });
  const { r, ctx, f } = asked({ plans: [plan] });
  r.run(5, PEDAL);
  f.tap(f.sheets[0], 'ride');
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.equal(ctx.combo.active, false);
  assert.equal(f.sheets[0].closed, 'done');
});

test('Not now — or closing the sheet — starts nothing; the pedals must rest 10 s before it asks again', () => {
  const { r, f } = asked();
  r.run(4, PEDAL);
  f.tap(f.sheets[0], 'later');
  assert.equal(r.rec.stats().notNow, true);
  r.run(20, PEDAL);
  assert.equal(r.rec.state, 'idle');
  assert.equal(f.sheets.length, 1);
  r.run(10, STOP);
  r.run(4, PEDAL);
  assert.equal(f.sheets.length, 2, 'asked again');
  f.sheets[1].opts.onClose('scrim');
  assert.equal(r.rec.stats().notNow, true, 'the scrim is Not now too');
  r.run(15, PEDAL);
  assert.equal(r.rec.state, 'idle');
});

test('the sheet goes with the question: the pedals stopped, Start ride tapped, or another sheet over it', () => {
  const a = asked();
  a.r.run(5, PEDAL);
  a.r.run(3, STOP);
  assert.equal(a.f.sheets[0].closed, 'done');
  assert.equal(a.wired.open, false);

  const b = asked();
  b.r.run(5, PEDAL);
  b.r.rec.start();
  assert.equal(b.f.sheets[0].closed, 'done');

  const c = asked();
  c.r.run(5, PEDAL);
  c.f.sheets[0].opts.onClose('replaced');
  assert.equal(c.r.rec.stats().notNow, false, 'replaced is no answer');
  c.r.run(5, PEDAL);
  assert.equal(c.r.rec.state, 'riding', 'it starts as planned');
});

// ---- wiring, copy, docs --------------------------------------------------------------------------------------------

test('app.js wires the question; the module is precached; the copy is in EN, FR and DE', async () => {
  const app = read('js/app.js');
  assert.match(app, /wireAutoStart\(ctx, \{ recorder, records: \(\) => rideCache/);
  assert.match(read('sw.js'), /'\.\/js\/ui\/auto-start\.js'/);
  const keys = ['auto.title', 'auto.sub', 'auto.subNow', 'auto.ride', 'auto.justRide', 'auto.today', 'auto.notNow',
    'ready.notNowTitle', 'ready.notNowLine'];
  const FR = (await import('../js/i18n/fr.js')).STRINGS;
  const DE = (await import('../js/i18n/de.js')).STRINGS;
  for (const k of keys) {
    for (const [lang, table] of [['en', STRINGS], ['fr', FR], ['de', DE]]) assert.equal(typeof table[k], 'string', `${lang} ${k}`);
  }
  assert.match(STRINGS['auto.sub'], /\{n\}/);
  assert.match(FR['auto.sub'], /\{n\}/);
  assert.match(DE['auto.sub'], /\{n\}/);
});

test('the big buttons are 72 px; the countdown fill sits under the words and stops for reduced motion', () => {
  const css = read('css/app.css');
  assert.match(css, /\.as-choice \{[^}]*min-height: 72px/);
  assert.match(css, /\.as-choice__fill \{[^}]*animation: as-fill var\(--as-ms/);
  // with the other reduced-motion rules (§15: the scenic block after §18 has the cockpit's @media only)
  const motion = css.slice(css.indexOf('15. MOTION'), css.indexOf('16. GUIDED WORKOUTS'));
  assert.match(motion, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\}[\s\S]*?\n {2}\.as-choice__fill \{ display: none; \}/);
  const block = css.slice(css.indexOf('21. WHAT PEDALLING STARTS'));
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b/i, 'tokens only');
});

// ---- 3.14.1 Settings › Bike rides › Start automatically when I pedal (UX §7.70) ---------------------------------------

test('"Start without asking": no sheet — what the question would offer first starts at once, the session\'s part', () => {
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-01-01', freq: 'day', every: 1 } }] });
  const { r, ctx, f, wired } = asked({ plans: [plan], settings: { ride: { autoStartMode: 'start' } } });
  r.run(3, PEDAL);
  assert.equal(r.rec.state, 'idle');
  r.run(1, PEDAL);
  assert.equal(f.sheets.length, 0, 'no question');
  assert.equal(wired.open, false);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.equal(ctx.combo.cursor.def.id, 'cm-sam', 'the planned session');
  assert.equal(r.rec.goal.value, 3600, 'its bike part\'s goal');
  assert.equal(ctx.combo.tag({ id: 'r1', startedAt: r.rec.startedAt }).index, 0, 'the ride is its first part');
});

test('"Ask, and wait for my tap": no countdown and no fill; nothing starts by itself; a tap starts it from the first second', () => {
  const { r, f, wired } = asked({ settings: { ride: { autoStartMode: 'tap', autoStartSec: 6 } } });
  r.run(5, PEDAL);
  assert.equal(f.sheets.length, 0);
  r.run(1, PEDAL);
  const [s] = f.sheets;
  assert.equal(s.body[0].textContent, 'Tap what to record. Nothing records until you do.');
  const first = f.buttons(s)[0];
  assert.ok(!first.kids.some((k) => k.props?.class === 'as-choice__fill'), 'no fill: it does not start by itself');
  r.run(60, PEDAL);
  assert.equal(r.rec.state, 'idle', 'a minute later: still waiting');
  assert.equal(s.closed, null, 'the question stays while the pedals turn');
  assert.equal(wired.open, true);
  f.tap(s, 'ride');
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.equal(s.closed, 'done');
});
