// 3.14 (ARCHITECTURE §10 D57, UX_SPEC §7.71): finished activities combined into a session — "Add to a session" (a
// session done near it, or a new one with activities on their own near it) and "Take out of the session". The pure
// decisions of js/core/combo.js (what is offered, the patches), the write in one transaction (db.rides.updateAll, noted
// for sync), js/ui/session-join.js (the event, the toast and its Undo), Progress's grouping — the same as a session
// recorded in one go — My plans, and the menus. Fixtures use the name "Sam". Run: node --test tests/combine-sessions.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COMBO_LIMITS, JOIN_NEAR_MS, groupSessions, joinOptions, joinPlan, leavePlan, sessionMenuRow, validatePartLink,
} from '../js/core/combo.js';
import { activityCount } from '../js/core/activity.js';
import { itemDone } from '../js/core/my-plans.js';
import { createDb, SYNC_KV } from '../js/data/db.js';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import { Emitter } from '../js/core/emitter.js';
import { joinSession, takeOutOfSession } from '../js/ui/session-join.js';
import { sessionMenuItem } from '../js/ui/combo-run.js';
import { STRINGS } from '../js/ui/strings.js';
import * as dom from '../js/ui/dom.js';
import { openJoinSheet } from '../js/ui/session-join.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;
const at = (h, m) => new Date(2026, 11, 5, h, m).getTime();   // Saturday 5 Dec 2026, local time
const link = (id, index, count, extra = {}) => ({ id, index, count, name: "Sam's evening", ...extra });

/** An evening like the rider's (made-up values): a ride on its own, then a circuit and stretches as a session of two. */
function evening() {
  return [
    { id: 'ride', startedAt: at(21, 0), summary: { movingSec: 3600, distanceM: 24_000 }, laps: [] },
    { id: 'circuit', kind: 'strength', startedAt: at(22, 5), summary: { movingSec: 420 },
      combo: link('run-c1', 0, 2, { sid: 'cm-sam' }), strength: { workout: { id: 'st-7min' }, sets: [] } },
    { id: 'stretch', kind: 'strength', startedAt: at(22, 15), summary: { movingSec: 480 },
      combo: link('run-c1', 1, 2, { sid: 'cm-sam' }), strength: { workout: { id: 'st-stretch' }, sets: [] } },
  ];
}

/** The records with the patches applied, as updateAll writes them. */
const applied = (records, patches) => {
  const by = new Map(patches);
  return records.map((r) => (by.has(r.id) ? { ...r, ...by.get(r.id) } : r));
};

// ---- what is offered --------------------------------------------------------------------------------------------------

test('joinOptions: the sessions within 6 hours, nearest first, and the activities on their own, in time order', () => {
  const list = [...evening(),
    { id: 'walk', kind: 'outdoor', startedAt: at(18, 0), summary: {}, laps: [] },
    { id: 'old', startedAt: at(10, 0), summary: {}, laps: [] },                          // 11 h before: too far
    { id: 'lone', startedAt: at(20, 0), summary: {}, combo: link('run-gone', 1, 3) },     // its other parts deleted
    { id: 'm1', startedAt: at(19, 0), summary: {}, combo: link('run-m', 0, 2) },
    { id: 'm2', startedAt: at(19, 30), summary: {}, combo: link('run-m', 1, 2) }];
  const ride = list[0];
  const o = joinOptions(list, ride);
  // the circuit started 65 min after the ride, the nearest part of run-m 90 min before it
  assert.deepEqual(o.runs.map((r) => [r.id, r.count]), [['run-c1', 2], ['run-m', 2]], 'nearest part first');
  assert.equal(o.runs[0].name, "Sam's evening");
  assert.deepEqual(o.runs[0].records.map((r) => r.id), ['circuit', 'stretch']);
  assert.equal(o.runs[0].startedAt, at(22, 5));
  assert.deepEqual(o.loose.map((r) => r.id), ['walk', 'lone'], 'a session of one is an activity on its own');
  assert.equal(JOIN_NEAR_MS, 6 * 3600 * 1000);
  const running = joinOptions(list, ride, { activeRunId: 'run-m' });
  assert.deepEqual(running.runs.map((r) => r.id), ['run-c1'], 'never the session running now');
  const own = joinOptions(list, list[1]);
  assert.deepEqual(own.runs.map((r) => r.id), ['run-m'], 'never its own session');
  const full = Array.from({ length: COMBO_LIMITS.parts }, (_, i) => ({ id: `f${i}`, startedAt: at(21, 30 + i),
    summary: {}, combo: link('run-full', i, COMBO_LIMITS.parts) }));
  assert.deepEqual(joinOptions([ride, ...full], ride).runs, [], 'a session of 8 parts is full');
  assert.deepEqual(joinOptions([ride], ride), { runs: [], loose: [] });
});

test('sessionMenuRow: "add" on its own, "out" in a session, nothing for the session running now', () => {
  const [ride, circuit] = evening();
  assert.equal(sessionMenuRow(ride), 'add');
  assert.equal(sessionMenuRow(circuit), 'out');
  assert.equal(sessionMenuRow(circuit, 'run-c1'), null);
  assert.equal(sessionMenuRow({ ...ride, combo: null }), 'add');
  assert.equal(sessionMenuRow(null), null);
});

// ---- the patches ------------------------------------------------------------------------------------------------------

test('the rider\'s case: the ride joins the circuit and the stretches — one session of 3, in time order', () => {
  const list = evening();
  const patches = joinPlan(list, { ids: ['ride'], runId: 'run-c1' });
  assert.deepEqual(patches, [
    ['ride', { combo: link('run-c1', 0, 3, { sid: 'cm-sam' }) }],
    ['circuit', { combo: link('run-c1', 1, 3, { sid: 'cm-sam' }) }],
    ['stretch', { combo: link('run-c1', 2, 3, { sid: 'cm-sam' }) }],
  ], 'its name and plan id kept; every part numbered by start time');
  const after = applied(list, patches);
  const groups = groupSessions([...after].reverse());
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].combo, { id: 'run-c1', name: "Sam's evening", count: 3 });
  assert.deepEqual(groups[0].records.map((r) => r.id), ['ride', 'circuit', 'stretch']);
  assert.equal(activityCount(after), 1, 'counted once, as any session');
});

test('the result is exactly a session recorded in one go: the same links, the same grouping', () => {
  const list = evening();
  const joined = applied(list, joinPlan(list, { ids: ['ride'], runId: 'run-c1' }));
  const inOneGo = list.map((r, index) => ({ ...r, combo: link('run-c1', index, 3, { sid: 'cm-sam' }) }));
  assert.deepEqual(joined.map((r) => validatePartLink(r.combo)), inOneGo.map((r) => validatePartLink(r.combo)));
  assert.deepEqual(groupSessions([...joined].reverse()), groupSessions([...inOneGo].reverse()));
});

test('a new session from activities on their own: a fresh run id, the name given, at least 2 and at most 8 parts', () => {
  const list = evening().map((r) => ({ ...r, combo: null }));
  const patches = joinPlan(list, { ids: ['stretch', 'ride'], name: '  Sam  evening ' });
  const id = `run-${at(21, 0).toString(36)}`;
  assert.deepEqual(patches, [['ride', { combo: { id, index: 0, count: 2, name: 'Sam evening' } }],
    ['stretch', { combo: { id, index: 1, count: 2, name: 'Sam evening' } }]]);
  assert.ok(validatePartLink(patches[0][1].combo), 'a valid link');
  // a run id already in use moves on by a millisecond
  const taken = [...list, { id: 'x', startedAt: at(8, 0), summary: {}, combo: { id, index: 0, count: 2, name: 'x' } },
    { id: 'y', startedAt: at(8, 5), summary: {}, combo: { id, index: 1, count: 2, name: 'x' } }];
  assert.equal(joinPlan(taken, { ids: ['ride', 'circuit'], name: 'Sam' })[0][1].combo.id,
    `run-${(at(21, 0) + 1).toString(36)}`);
  assert.deepEqual(joinPlan(list, { ids: ['ride'], name: 'Sam' }), [], 'one activity is no session');
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `a${i}`, startedAt: at(12, i), summary: {} }));
  assert.deepEqual(joinPlan(many, { ids: many.map((r) => r.id), name: 'Sam' }), [], 'nine is too many');
  assert.deepEqual(joinPlan(evening(), { ids: ['circuit', 'ride'], name: 'Sam' }).map(([rid]) => rid), [],
    'a part of a session never joins another: take it out first');
});

test('take out: the other parts are numbered again; a session left with one part is an activity again', () => {
  const three = applied(evening(), joinPlan(evening(), { ids: ['ride'], runId: 'run-c1' }));
  const out = leavePlan(three, 'circuit');
  assert.deepEqual(out, [['circuit', { combo: null }], ['ride', { combo: link('run-c1', 0, 2, { sid: 'cm-sam' }) }],
    ['stretch', { combo: link('run-c1', 1, 2, { sid: 'cm-sam' }) }]], 'the ride part 1 of 2, the stretches part 2 of 2');
  const two = applied(three, out);
  const rows = (list) => groupSessions([...list].reverse()).map((g) => (g.records ? g.records.map((r) => r.id) : g.id));
  assert.deepEqual(rows(two), [['ride', 'stretch'], 'circuit'], 'Progress: the session of 2, the circuit on its own');
  const last = leavePlan(two, 'ride');
  assert.deepEqual(last, [['ride', { combo: null }], ['stretch', { combo: null }]]);
  assert.equal(activityCount(applied(two, last)), 3, 'three activities on their own again');
  assert.deepEqual(leavePlan(evening(), 'ride'), [], 'nothing to take out');
});

test('My plans: a planned session stays done when a part joins it (its plan id is kept)', () => {
  const now = at(23, 0);
  const item = { type: 'session', id: 'cm-sam', workout: { id: 'cm-sam', parts: [{}, {}] } };
  const done = itemDone(item, evening(), now);
  const joined = applied(evening(), joinPlan(evening(), { ids: ['ride'], runId: 'run-c1' }));
  assert.equal(itemDone(item, joined, now), done);
});

// ---- the write: one transaction, noted for sync ------------------------------------------------------------------------

async function store() {
  const clock = { now: at(23, 0) };
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, track: true, now: () => clock.now });
  for (const r of evening()) await db.rides.put(r);
  await db.kv.set(SYNC_KV, { v: 1, dirty: {} });
  return { db, clock };
}

test('db.rides.updateAll: every patch in one transaction, the changes noted for sync, before and after returned', async () => {
  const { db } = await store();
  let seen = null;
  const res = await db.rides.updateAll((all) => {
    seen = all.map((r) => r.id);
    return joinPlan(all, { ids: ['ride'], runId: 'run-c1' });
  });
  assert.deepEqual(seen, ['stretch', 'circuit', 'ride'], 'every record, newest first');
  assert.deepEqual(res.after.map((r) => [r.id, r.combo.index, r.combo.count]), [['ride', 0, 3], ['circuit', 1, 3], ['stretch', 2, 3]]);
  assert.deepEqual(res.before.map((r) => r.combo?.count ?? null), [null, 2, 2]);
  assert.equal((await db.rides.get('ride')).combo.id, 'run-c1');
  const notes = (await db.kv.get(SYNC_KV)).dirty;
  assert.deepEqual(Object.keys(notes).sort(), ['ride:circuit', 'ride:ride', 'ride:stretch']);
  assert.equal((await db.rides.get('ride')).summary.distanceM, 24_000, 'the rest of the record untouched');
  const none = await db.rides.updateAll(() => [['nope', { combo: null }]]);
  assert.deepEqual(none, { before: [], after: [] });
  await assert.rejects(() => db.rides.updateAll(null), TypeError);
});

/** The app as session-join.js uses it: the database, the events, the toasts. */
async function app() {
  const { db } = await store();
  const events = new Emitter();
  const heard = [];
  events.on('ride-updated', (p) => heard.push(p));
  const toasts = [];
  const ctx = { db, events, ui: { toast: (text, opts) => toasts.push({ text, opts }) }, combo: { active: false } };
  return { ctx, db, heard, toasts };
}

test('joinSession and takeOutOfSession: written, told to the app (Progress and sync follow), Undo puts it back', async () => {
  const { ctx, db, heard, toasts } = await app();
  const seen = [];
  const written = await joinSession(ctx, { record: evening()[0], runId: 'run-c1', name: "Sam's evening",
    onDone: (w) => seen.push(w.map((r) => r.id)) });
  assert.deepEqual(written.map((r) => r.id), ['ride', 'circuit', 'stretch']);
  assert.deepEqual(heard.at(-1), { ids: ['ride', 'circuit', 'stretch'], all: true, count: 3, reason: 'session' });
  assert.equal(toasts.at(-1).text, "Added to Sam's evening");
  assert.deepEqual(seen, [['ride', 'circuit', 'stretch']]);
  await toasts.at(-1).opts.action.onClick();   // Undo
  assert.equal((await db.rides.get('ride')).combo, null);
  assert.equal((await db.rides.get('stretch')).combo.count, 2);
  assert.equal(heard.length, 2, 'the Undo is told too');

  const ride = await db.rides.get('circuit');
  await takeOutOfSession(ctx, ride);
  assert.equal(toasts.at(-1).text, "Taken out of Sam's evening");
  assert.deepEqual([(await db.rides.get('circuit')).combo, (await db.rides.get('stretch')).combo], [null, null]);
  const made = await joinSession(ctx, { record: await db.rides.get('ride'), ids: ['circuit'], name: 'Sam' });
  assert.equal(made.length, 2);
  assert.equal(toasts.at(-1).text, 'Session made: Sam');
});

test('a failed write says so and changes nothing', async () => {
  const toasts = [];
  const ctx = { db: { rides: { updateAll: async () => { throw new Error('quota'); } } }, events: new Emitter(),
    ui: { toast: (text, opts) => toasts.push({ text, opts }) } };
  assert.equal(await joinSession(ctx, { record: evening()[0], runId: 'run-c1' }), null);
  assert.equal(toasts[0].opts.kind, 'error');
});

// ---- the menus, the copy ----------------------------------------------------------------------------------------------

test('the menus: Progress\'s row menu and every activity page\'s ⋯ menu carry the session row', () => {
  for (const file of ['js/ui/views/history.js', 'js/ui/views/detail.js', 'js/ui/views/strength-detail.js',
    'js/ui/views/outdoor-detail.js', 'js/ui/views/machine-detail.js']) {
    assert.match(read(file), /sessionMenuItem\(this\.ctx, this\.(ride|record)|sessionMenuItem\(this\.ctx, ride\)/, file);
  }
  const [ride, circuit] = evening();
  const ctx = { combo: { active: true, cursor: { id: 'run-other' } } };
  assert.equal(sessionMenuItem(ctx, ride).label, 'Add to a session…');
  assert.equal(sessionMenuItem(ctx, circuit).label, 'Take out of the session');
  assert.equal(sessionMenuItem({ combo: { active: true, cursor: { id: 'run-c1' } } }, circuit), null);
  assert.match(read('sw.js'), /'\.\/js\/ui\/session-join\.js'/);
});

test('copy: every join.* string in EN, FR and DE', async () => {
  const FR = (await import('../js/i18n/fr.js')).STRINGS;
  const DE = (await import('../js/i18n/de.js')).STRINGS;
  const keys = Object.keys(STRINGS).filter((k) => k.startsWith('join.'));
  assert.equal(keys.length, 13);
  for (const k of keys) {
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
  for (const table of [STRINGS, FR, DE]) assert.match(table['join.none'], /\{h\}/);
});

// ---- the sheet, on a small stand-in for the page --------------------------------------------------------------------

/** Just enough of `document` for js/ui/dom.js's h(): elements, attributes, listeners, text. */
function fakeDocument() {
  class El {
    constructor(tag) {
      Object.assign(this, { nodeType: 1, tagName: tag.toUpperCase(), attrs: new Map(), childNodes: [], dataset: {}, on: {} });
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    get disabled() { return this.attrs.has('disabled'); }
    set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
    appendChild(n) { n.parentNode = this; this.childNodes.push(n); return n; }
    addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
    click() { if (!this.disabled) for (const fn of this.on.click ?? []) fn({ type: 'click', target: this, preventDefault() {} }); }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
    has(cls) { return (this.attrs.get('class') ?? '').split(' ').includes(cls); }
    all() { return this.childNodes.flatMap((c) => (c.nodeType === 1 ? [c, ...c.all()] : [])); }
  }
  return { createElement: (tag) => new El(tag), createElementNS: (_, tag) => new El(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }) };
}

async function sheetApp(records) {
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, now: () => at(23, 0) });
  for (const r of records) await db.rides.put(r);
  const sheets = [];
  const closed = [];
  const heard = [];
  const events = new Emitter();
  events.on('ride-updated', (p) => heard.push(p));
  const ctx = { db, events, combo: { active: false }, ui: { toast: () => {} },
    dom: { h: dom.h, icon: dom.icon, sheet: (content, opts) => { sheets.push({ content: [content].flat(9).filter(Boolean), opts }); return (why) => closed.push(why ?? 'close'); } } };
  return { ctx, db, sheets, closed, heard };
}

const nodesOf = (sheet) => [...sheet.content, sheet.opts.actions].filter(Boolean).flatMap((n) => [n, ...n.all()]);
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };

test('the sheet: the nearby session first — a tap joins it; Progress and sync are told', async () => {
  const keep = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const walk = { id: 'walk', kind: 'outdoor', startedAt: at(18, 0), summary: { movingSec: 1800 }, laps: [] };
    const app = await sheetApp([...evening(), walk]);
    await openJoinSheet(app.ctx, evening()[0]);
    const [sheet] = app.sheets;
    assert.equal(sheet.opts.title, 'Add to a session');
    assert.equal(sheet.opts.cls, 'sheet--join');
    const nodes = nodesOf(sheet);
    const run = nodes.find((n) => n.dataset.run === 'run-c1');
    assert.match(run.textContent, /Sam's evening/);
    assert.match(run.textContent, /2 parts/);
    assert.ok(nodes.some((n) => n.dataset.id === 'walk'), 'the walk on its own is offered for a new session');
    run.click();
    await until(() => app.heard.length);
    assert.deepEqual(app.closed, ['close']);
    assert.deepEqual(app.heard[0].ids, ['ride', 'circuit', 'stretch']);
    assert.equal((await app.db.rides.get('ride')).combo.index, 0);
  } finally {
    globalThis.document = keep;
  }
});

test('the sheet: New session with… — Make the session waits for a choice; the name is the first activity\'s', async () => {
  const keep = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const loose = evening().map((r) => ({ ...r, combo: null, name: r.id === 'ride' ? 'Long ride' : `Sam ${r.id}` }));
    const app = await sheetApp(loose);
    await openJoinSheet(app.ctx, loose[1]);   // from the circuit's menu
    const [sheet] = app.sheets;
    const nodes = nodesOf(sheet);
    const make = sheet.opts.actions;
    assert.ok(make.disabled, 'nothing chosen yet');
    const input = nodes.find((n) => n.tagName === 'INPUT');
    assert.equal(input.value, 'Sam circuit');
    const self = nodes.find((n) => n.dataset.self === '1');
    assert.match(self.textContent, /this one/);
    const sw = (id) => nodes.find((n) => n.dataset.id === id).all().find((n) => n.getAttribute('role') === 'switch');
    sw('ride').click();
    assert.equal(make.disabled, false);
    assert.equal(input.value, 'Long ride', 'the ride came first');
    sw('stretch').click();
    make.click();
    await until(() => app.heard.length);
    const got = await app.db.rides.list();
    assert.deepEqual(got.map((r) => [r.id, r.combo?.index, r.combo?.count, r.combo?.name]).reverse(),
      [['ride', 0, 3, 'Long ride'], ['circuit', 1, 3, 'Long ride'], ['stretch', 2, 3, 'Long ride']]);
  } finally {
    globalThis.document = keep;
  }
});

test('the sheet: nothing within 6 hours says so', async () => {
  const keep = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const app = await sheetApp([evening()[0], { id: 'old', startedAt: at(9, 0), summary: {}, laps: [] }]);
    await openJoinSheet(app.ctx, evening()[0]);
    const text = app.sheets[0].content.map((n) => n.textContent).join(' ');
    assert.match(text, /Nothing else within 6 hours/);
    assert.equal(app.sheets[0].opts.actions, undefined);
  } finally {
    globalThis.document = keep;
  }
});
