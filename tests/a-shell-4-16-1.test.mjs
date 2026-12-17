// 4.16.1, the shell: the service worker's exact address first, the tab bar that waits for its language, an address that asks
// its page to open something once, the 'day' event and what follows it, the widget's date, quiet hours after the bedtime
// vitamins, yoga as yoga in Health Connect, one step a tap in the walkthrough. Invented data only.
// Run: node --test tests/a-shell-4-16-1.test.mjs

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import * as app from '../js/app.js';
import { dayKey } from '../js/core/day.js';
import { CATALOGUE, styleOf } from '../js/core/exercises.js';
import { validatePlan } from '../js/core/my-plans.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { DAY_PARTS, cleanSupplement } from '../js/core/supplements.js';
import { cleanWater } from '../js/core/water.js';
import { healthSession } from '../js/native/health.js';
import { QUIET_START } from '../js/ui/all-reminders.js';
import * as charts from '../js/ui/charts.js';
import * as dom from '../js/ui/dom.js';
import { createHealthWeek } from '../js/ui/health-week.js';
import { startPhoneExtras } from '../js/ui/phone-extras.js';
import { open as openTour } from '../js/ui/tour.js';
import { trackerView } from '../js/ui/tracker-view.js';
import { shortDay } from '../js/ui/up-next.js';
import supplementsView from '../js/ui/views/supplements.js';
import historyView from '../js/ui/views/history.js';
import waterView from '../js/ui/views/water.js';
import weightView from '../js/ui/views/weight.js';
import { FakeEl, fakeDocument, fakeEvents, fakeStorage } from './fakes/fake-dom.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/** A fake page whose clock stands at `start`; fn gets { go(ms): the clock moves there, root }. */
async function atTime(start, fn, more = {}) {
  const globals = { document: fakeDocument(), localStorage: fakeStorage(), CSS: { escape: String }, requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), ...more };
  const keep = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: start });
  try {
    const root = document.createElement('div');
    document.body.append(root);
    await fn({ root, go: (ms) => mock.timers.setTime(ms) });
  } finally {
    mock.timers.reset();
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}

/** A canvas one can draw on, unseen. */
FakeEl.prototype.getContext = () => new Proxy({}, { get: () => () => ({ width: 0, addColorStop() {} }), set: () => true });

/** A log of ctx.health: its entries, and what is put into it. */
const log = (entries = []) => ({ list: entries, entries() { return this.list; }, get() { return { readOnly: false, entries: this.list }; },
  async put(e) { const one = { id: `n${this.list.length}`, ...e }; this.list = [...this.list, one]; return one; },
  loaded: () => false, find(id) { return this.list.find((e) => e.id === id) ?? null; }, async update(fn) { this.list = fn(this.list); return this.list; }, async remove() {} });

const makeCtx = ({ settings = {}, health = {}, weights = [], records = [] } = {}) => ({
  dom, charts, settings: { ...structuredClone(DEFAULT_SETTINGS), ...settings }, events: fakeEvents(),
  db: { rides: { list: async () => records }, kv: { get: async () => null, set: async () => {} } },
  library: { get: () => null }, weights: { get: () => ({ entries: weights }) },
  health: Object.fromEntries(['food', 'water', 'fasts', 'supplements', 'doses', 'labs', 'measures', 'heights', 'people', 'foods']
    .map((k) => [k, health[k] ?? log()])),
  router: { current: { route: 'today', query: {} }, go() {}, back() {} }, tour: { can: () => true, show() {} },
  ai: { info: () => ({ adult: 'yes' }), ready: () => false }, ui: { toast() {}, sheet: () => () => {}, explain() {}, search() {} },
  saveSettings: async () => {},
});

const LATE = new Date(2026, 11, 17, 23, 59, 50).getTime();
const AFTER = new Date(2026, 11, 18, 0, 0, 10).getTime();
const MORNING = new Date(2026, 11, 18, 7, 30).getTime();

// ---- A1: the start -----------------------------------------------------------------------------------------------------

/** sw.js with a cache of one file; asked: the options of every caches.match. */
function worker(kept) {
  const asked = [];
  const caches = { match: async (request, opts = {}) => {
    asked.push(opts.ignoreSearch === true);
    const url = opts.ignoreSearch ? request.url.split('?')[0] : request.url;
    return url === kept ? 'kept' : undefined;
  } };
  const fetched = [];
  const self = { location: new URL('https://example.test/app/sw.js'), addEventListener() {} };
  const context = vm.createContext({ self, caches, URL, setTimeout: () => 0, console, Response,
    fetch: async (request) => { fetched.push(request.url); return new Response('new'); } });
  vm.runInContext(read('sw.js'), context, { filename: 'sw.js' });
  return { asked, fetched, run: (name, ...args) => vm.runInContext(name, context)(...args) };
}

test('sw.js: the exact address first, without its query only when that finds nothing', async () => {
  const file = 'https://example.test/app/js/app.js';
  let sw = worker(file);
  assert.equal(await sw.run('cacheFirst', { url: file }, 'js/app.js'), 'kept');
  assert.deepEqual(sw.asked, [false], 'one direct lookup');
  sw = worker(file);
  assert.equal(await sw.run('cacheFirst', { url: `${file}?retry=1` }, 'js/app.js'), 'kept');
  assert.deepEqual(sw.asked, [false, true]);
  assert.deepEqual(sw.fetched, []);
  sw = worker(file);
  await sw.run('networkFirst', { url: file });
  assert.deepEqual(sw.asked, [false]);
  sw = worker('https://example.test/app/js/other.js');
  await sw.run('networkFirst', { url: `${file}?x=1` });
  assert.deepEqual(sw.asked, [false, true]);
  assert.equal(sw.fetched.length, 1, 'not kept: the network');
});

test('the tab bar waits without its links until the app has put its tabs and language in; its place stays', () => {
  assert.match(read('index.html'), /<nav id="tabs" class="tabbar is-waiting"/);
  assert.match(read('css/app.css'), /^\.tabbar\.is-waiting \.tab \{ visibility: hidden; \}/m, 'the links only, so nothing jumps');
  const sync = /function syncTabs\(\) \{[\s\S]*?\n\}/.exec(read('js/app.js'))[0];
  assert.match(sync, /nav\.classList\.remove\('is-waiting'\)/);
  // the watchdog's and "Use here"'s screens stand in the page, not in the bar
  assert.doesNotMatch(read('index.html').split('<nav id="tabs"')[0], /is-waiting \.view/);
});

// ---- A15: open this, once ------------------------------------------------------------------------------------------------

test('withoutOpening: what a page was asked to open goes, what says which page it is stays', () => {
  const bare = (hash) => app.routeHash(app.withoutOpening(app.parseRoute(hash)));
  for (const [asked, stays] of [['#/food?add=1&scan=1', '#/food'], ['#/food?add=1&meal=lunch', '#/food'], ['#/fasting?end=1', '#/fasting'],
    ['#/fasting?start=1', '#/fasting'], ['#/water?open=settings&again=2', '#/water'], ['#/weight?open=goal', '#/weight'],
    ['#/height?open=person', '#/height'], ['#/coach?open=settings', '#/coach'], ['#/friends?tab=people&open=me', '#/friends?tab=people'],
    ['#/ride?open=race', '#/ride'], ['#/ride?open=video', '#/ride']]) assert.equal(bare(asked), stays, asked);
  for (const same of ['#/food', '#/ride?go=1', '#/friends?tab=people', '#/stats?only=streak', '#/progress?type=ride',
    '#/settings?section=general&row=units', '#/settings?open=workouts', '#/edit/new?add=squat', '#/workouts?section=mine']) {
    const r = app.parseRoute(same);
    assert.equal(app.withoutOpening(r), r, `${same}: the very same route`);
  }
  // the same reminder again is an address of its own then, for the page that is there
  const end = app.parseRoute('#/fasting?end=1');
  assert.equal(app.sameRoute(app.withoutOpening(end), end), false);
});

test('the router cleans the address before the page opens its sheet, and compares with what stays', () => {
  const swap = /function swapView\([\s\S]*?\n\}/.exec(read('js/app.js'))[0];
  const clean = swap.indexOf("history.replaceState(history.state, '', routeHash(stays))");
  assert.ok(clean > 0 && clean < swap.indexOf('view.mount('), 'the sheet puts its own history entry on top');
  assert.match(swap, /current = stays;/);
  assert.match(swap, /view\.mount\(root, ctx, \{ id: r\.id, query: \{ \.\.\.r\.query \} \}\);\s+mounted = \{ view, r: stays, depth \};/);
});

// ---- A16: a new day --------------------------------------------------------------------------------------------------------

test('a tracker page draws itself anew on the day event, and no more once it is left', () => atTime(LATE, ({ root, go }) => {
  const drawn = [];
  const ctx = makeCtx();
  const view = trackerView({ id: 'x', group: null, title: () => 'X', events: ['water'], draw: () => { drawn.push(dayKey(Date.now())); return []; } });
  view.mount(root, ctx, {});
  go(AFTER);
  ctx.events.emit('day', { day: '2026-12-18' });
  assert.deepEqual(drawn, ['2026-12-17', '2026-12-18']);
  view.unmount();
  ctx.events.emit('day', { day: '2026-12-19' });
  assert.equal(drawn.length, 2);
}));

test('water: a glass tapped after midnight on the page of the day before belongs to the new day; a day picked stays', () => atTime(LATE, async ({ root, go }) => {
  const ctx = makeCtx();
  waterView.mount(root, ctx, {});
  go(AFTER);
  root.querySelector('[data-fk="quick-0"]').click();
  await settle();
  assert.equal(dayKey(ctx.health.water.entries().at(-1).at), '2026-12-18');
  waterView.unmount();

  go(LATE);
  ctx.health.water = log([cleanWater({ id: 'a', at: new Date(2026, 11, 16, 9).getTime(), ml: 250 })]);
  waterView.mount(root, ctx, {});
  root.querySelector('[data-fk="day-before"]').click();
  go(AFTER);
  ctx.events.emit('day', { day: '2026-12-18' });
  root.querySelector('[data-fk="quick-0"]').click();
  await settle();
  assert.equal(dayKey(ctx.health.water.entries().at(-1).at), '2026-12-16', 'the rider chose that day');
  waterView.unmount();
}));

test('vitamins: a check tapped after midnight writes nothing to the day before; the new day shows, its check counts', () => atTime(LATE, async ({ root, go }) => {
  const sup = cleanSupplement({ id: 's1', at: new Date(2026, 11, 1, 8).getTime(), name: 'Vitamin D', dose: 1, unit: 'tablet', times: ['08:00'] });
  const ctx = makeCtx({ health: { supplements: log([sup]) } });
  supplementsView.mount(root, ctx, {});
  const check = () => root.querySelector('.supp-check');
  assert.ok(check(), 'a dose is due');
  go(AFTER);
  check().click();
  await settle();
  assert.deepEqual(ctx.health.doses.entries(), []);
  check().click();
  await settle();
  assert.deepEqual(ctx.health.doses.entries().map((d) => d.day), ['2026-12-18']);
  supplementsView.unmount();
}));

test('the Weight page says Yesterday in the morning', () => atTime(LATE, ({ root, go }) => {
  const ctx = makeCtx({ weights: [{ id: 'w1', at: new Date(2026, 11, 17, 7, 20).getTime(), kg: 70 }] });
  weightView.mount(root, ctx, {});
  const before = root.textContent;
  go(MORNING);
  ctx.events.emit('day', { day: '2026-12-18' });
  assert.match(before, /Today/);
  assert.match(root.textContent, /Yesterday/);
  weightView.unmount();
}));

test('Progress: the month card goes on with the new month, a month one looks back at stays', () => atTime(new Date(2026, 11, 31, 23, 50).getTime(), async ({ root, go }) => {
  const ride = { id: 'r1', kind: 'ride', source: 'ble', startedAt: new Date(2026, 10, 3, 18).getTime(), endedAt: new Date(2026, 10, 3, 18, 30).getTime(),
    laps: [], summary: { movingSec: 1800, elapsedSec: 1800, distanceM: 9000, kcal: 200 } };
  const NEW = new Date(2027, 0, 1, 0, 1).getTime();
  const shown = () => root.querySelector('.month__title').textContent;
  const ctx = makeCtx({ records: [ride] });
  historyView.mount(root, ctx, {});
  await settle();
  assert.match(shown(), /December/);
  go(NEW);
  ctx.events.emit('day', { day: '2027-01-01' });
  assert.match(shown(), /January/);
  root.querySelector('.month__nav [data-dir="prev"]').click();
  ctx.events.emit('day', { day: '2027-01-02' });
  assert.match(shown(), /December/, 'the month the rider went back to');
  historyView.unmount();
}));

test('Progress > Health: the running week moves on with a new Monday, an older one stays', () => atTime(new Date(2026, 11, 20, 23, 50).getTime(), ({ go }) => {
  const entries = [cleanWater({ id: 'a', at: new Date(2026, 11, 2, 9).getTime(), ml: 250 })];
  const ctx = makeCtx({ health: { water: log(entries) } });
  const now = createHealthWeek(ctx);
  const back = createHealthWeek(ctx);
  const name = (w) => w.el.querySelector('.hweek__week').textContent;
  back.el.querySelector('[data-fk="hweek-before"]').click();
  assert.deepEqual([name(now), name(back)], ['This week', 'Last week']);
  go(new Date(2026, 11, 21, 7).getTime());   // Monday
  ctx.events.emit('day', { day: '2026-12-21' });
  assert.equal(name(now), 'This week');
  assert.match(name(back), /7.*13/);
  now.destroy();
  back.destroy();
}));

test('every page that shows today listens to the day; Today looks again when it is back on the screen', () => {
  for (const f of ['progress', 'year', 'badges']) assert.match(read(`js/ui/views/${f}.js`), /of \['settings', 'day'\]/, f);
  assert.match(read('js/ui/views/history.js'), /ev\.on\('day', \(\) => this\.newDay\(\)\)/);
  assert.match(read('js/ui/views/workouts.js'), /of \['library', 'day'\]/);
  assert.match(read('js/ui/views/ride-home.js'), /ev\.on\('day', newDay\)/);
  for (const f of ['up-next', 'hub-cards']) assert.match(read(`js/ui/${f}.js`), /ev\.on\('day', /, f);
  const today = read('js/ui/views/today.js');
  assert.match(today, /'library', 'day',/);
  assert.match(today, /document\.addEventListener\('visibilitychange', shown\)/);
  assert.match(today, /document\.removeEventListener\('visibilitychange', shown\)/);
  const main = read('js/app.js');
  assert.match(/function onTick\(\) \{[\s\S]*?\n\}/.exec(main)[0], /checkDay\(\);/);
  assert.match(/function onVisibility\(\) \{[\s\S]*?\n\}/.exec(main)[0], /checkDay\(\);/);
});

// ---- A17: three small ones -----------------------------------------------------------------------------------------------

test('quiet hours as proposed begin after the last vitamins of the day and end before the first', () => {
  for (const { id, time } of DAY_PARTS) assert.ok(time > QUIET_START.to && time < QUIET_START.from, `${id} ${time}`);
});

test('Health Connect: yoga, Pilates and stretching as what they are', () => {
  const at = new Date(2026, 11, 7, 18).getTime();
  const done = (...ex) => healthSession({ id: 's', kind: 'strength', startedAt: at, endedAt: at + 900_000, summary: {},
    strength: { workout: { blocks: [{ items: ex.map((x) => ({ ex: x })) }] } } }, null)?.sport;
  for (const style of ['strength', 'stretch', 'yoga', 'pilates']) {
    assert.equal(done(...CATALOGUE.filter((x) => styleOf(x) === style).slice(0, 3).map((x) => x.id)), style);
  }
  assert.equal(healthSession({ id: 's', kind: 'strength', startedAt: at, endedAt: at + 900_000, summary: {} }, null).sport, 'strength');
});

test('the Up next widget names the day, never "Tomorrow": it stays there through the day itself', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: new Date(2026, 11, 17, 18, 42).getTime() });
  try {
    const sent = [];
    const bridge = { ready: Promise.resolve({ protocol: 1, features: ['widget', 'widgetParts', 'glance'] }), on: () => () => {},
      call: async (op, args) => { if (op === 'widget.update') sent.push(args); return { placed: 1 }; } };
    const what = { type: 'strength', id: 'st-core-10' };
    const plan = (date) => validatePlan({ id: 'mp-x', name: 'Plan', entries: [{ id: 'e1', what, rule: { start: date, freq: 'once' } }] });
    const ctx = makeCtx();
    ctx.weights = null;
    ctx.library = { get: () => ({ plans: [plan(ctx.date)], strength: [], combos: [], exercises: [] }) };
    ctx.date = '2026-12-18';
    startPhoneExtras(ctx, bridge);
    for (let i = 0; i < 20 && !sent.length; i += 1) { await settle(); mock.timers.tick(600); await new Promise((resolve) => setImmediate(resolve)); }
    assert.equal(sent.at(-1)?.glance?.items?.next?.sub, shortDay('2026-12-18'));
  } finally {
    mock.timers.reset();
  }
});

// ---- A11: the walkthrough -------------------------------------------------------------------------------------------------

test('the walkthrough: a tap inside the bubble never reaches the page beside it, which would go on a step of its own', () => atTime(LATE, ({ root }) => {
  root.setAttribute('id', 'view');
  const over = document.createElement('div');
  over.setAttribute('id', 'overlay-root');
  document.body.append(over);
  Object.assign(document, { querySelectorAll: () => [], querySelector: () => null });   // the page behind it is empty
  const close = openTour(makeCtx(), { page: 'food' });
  try {
    const tour = over.querySelector('.tour');
    let beside = 0;
    tour.addEventListener('click', () => { beside += 1; });
    tour.querySelector('[data-fk="tour-next"]').click();
    tour.querySelector('.tour__bar').click();
    assert.equal(beside, 0);
    tour.click();
    assert.equal(beside, 1);
  } finally {
    close();
  }
}, { location: { hash: '#/food', href: 'http://localhost/#/food' }, innerWidth: 320, innerHeight: 648, addEventListener() {}, removeEventListener() {},
  getComputedStyle: () => ({}), window: globalThis, history: { state: null, pushState() {}, replaceState() {}, back() {}, go() {} } }));
