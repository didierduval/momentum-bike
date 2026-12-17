// 4.17.0, the shell: Back and Forward bring a page back to its place (B3), a second tap right after a sheet closed lands
// on nothing and Today's water counts every glass (B4), the flame counts weeks with the weekly goal reached (B10).
// Invented data only. Run: node --test tests/b-shell-4-17-0.test.mjs

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as app from '../js/app.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { streakEnds, widgetWeek } from '../js/native/phone.js';
import { remindersOn } from '../js/ui/all-reminders.js';
import * as dom from '../js/ui/dom.js';
import { glancePayload } from '../js/ui/glance.js';
import { PHONE_REMINDERS, RETIRED, linkReminders } from '../js/ui/phone-reminders.js';
import { t } from '../js/ui/strings.js';
import { createTile } from '../js/ui/tile.js';
import { TILES } from '../js/ui/tiles/index.js';
import { weekModel } from '../js/ui/views/ride-home.js';
import { fakeDocument, fakeEvents } from './fakes/fake-dom.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const at = (y, m, d, h = 18) => new Date(y, m - 1, d, h).getTime();

/** Runs fn with a fake page, a window whose listeners can be called, and a clock that stands still. */
async function onPage(fn) {
  const hands = new Map();
  const watching = new Set();
  const globals = { document: fakeDocument(), CSS: { escape: String },
    window: { addEventListener: (type, f) => hands.set(type, f), removeEventListener: (type) => hands.delete(type) },
    requestAnimationFrame: () => 0, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    MutationObserver: class { constructor(f) { this.f = f; } observe() { watching.add(this.f); } disconnect() { watching.delete(this.f); } } };
  const keep = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: at(2026, 12, 17) });
  try {
    const root = document.createElement('main');
    document.body.append(root);
    await fn({ root, hands, watching, changed: () => [...watching].forEach((f) => f()) });
  } finally {
    mock.timers.reset();
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}

/** A .page that can only be scrolled as far as it is tall. */
function page(root, max, ...kids) {
  const el = dom.h('div', { class: 'page' }, ...kids);
  let top = 0;
  el.max = max;
  Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v) => { top = Math.max(0, Math.min(el.max, v)); } });
  root.replaceChildren(el);
  return el;
}

// ---- B3: Back and Forward ------------------------------------------------------------------------------------------------

test('pagePlace: how far the page is scrolled, and the control with the focus by its data-fk or its address', () => onPage(({ root }) => {
  assert.equal(app.pagePlace(root), null, 'no page');
  const row = dom.h('button', { dataset: { fk: 'open-x' } });
  const link = dom.h('a', { href: '#/ride/r1' });
  const p = page(root, 900, row, link);
  p.scrollTop = 640;
  assert.deepEqual(app.pagePlace(root), { top: 640, sel: null });
  row.focus();
  assert.deepEqual(app.pagePlace(root), { top: 640, sel: '[data-fk="open-x"]' });
  link.focus();
  assert.equal(app.pagePlace(root).sel, 'a[href="#/ride/r1"]');
}));

test('putBack: at once, again while the page fills, and the focus with it; nothing more after a touch or 1.5 s', () => onPage(({ root, hands, watching, changed }) => {
  const p = page(root, 100);
  root.focus();
  app.putBack(root, { top: 640, sel: '[data-fk="open-x"]' });
  assert.equal(p.scrollTop, 100, 'as far as it goes');
  p.max = 900;   // its list has come in
  const row = dom.h('button', { dataset: { fk: 'open-x' } });
  p.append(row);
  changed();
  assert.equal(p.scrollTop, 640);
  assert.equal(document.activeElement, row);
  assert.equal(p.style.overflowAnchor, 'none', 'a card above that comes in later does not move it on');
  hands.get('pointerdown')();
  assert.equal(watching.size, 0);
  assert.equal(p.style.overflowAnchor, '');
  // a field that took the focus itself keeps it; the wait ends by itself
  const field = dom.h('input', { class: 'x' });
  const q = page(root, 900, field, dom.h('button', { dataset: { fk: 'open-x' } }));
  field.focus();
  app.putBack(root, { top: 10, sel: '[data-fk="open-x"]' });
  assert.equal(document.activeElement, field);
  mock.timers.tick(1500);
  assert.equal(watching.size, 0);
  q.scrollTop = 300;
  changed();
  assert.equal(q.scrollTop, 300);
}));

test('the router: a place per history entry, for Back and Forward and another filter only; no page keeps its own', () => {
  const src = read('js/app.js');
  const swap = /function swapView\([\s\S]*?\n\}/.exec(src)[0];
  assert.ok(swap.indexOf('places.set(mounted.depth') < swap.indexOf('mounted.view.unmount'), 'noted before the page goes');
  assert.ok(swap.indexOf('putBack(root, at)') > swap.indexOf('root.focus('), 'after the page took the focus');
  assert.match(swap, /before\?\.hash === routeHash\(stays\)/, 'the same page only');
  assert.match(/function onHashChange\([\s\S]*?\n\}/.exec(src)[0], /returning = isNum\(st\?\.mDepth\) \? 'entry' : null;/);
  const nav = /function navigate\([\s\S]*?\n\}/.exec(src)[0];
  assert.match(nav, /returning = !replace \? null : staysOnPage\(parseRoute\(target\)\) \? 'same' : 'below';/, 'a tab or a link: the top');
  // an activity deleted: the list it was opened from, at its place and with its filter
  assert.match(swap, /places\.get\(returning === 'below' \? depth - 1 : depth\)/);
  assert.match(nav, /target === '#\/history' && list\?\.startsWith\('#\/progress\?'\)\) target = list;/);
  for (const view of ['detail', 'strength-detail', 'outdoor-detail', 'machine-detail']) {
    const del = /async delete(?:Ride|Record)\([\s\S]*?\n  \}/.exec(read(`js/ui/views/${view}.js`))[0];
    assert.match(del, /'#\/history'/, view);
    assert.match(del, /router\.go\((?:to|'#\/history'), \{ replace: true \}\)/, view);
  }
  assert.doesNotMatch(read('js/ui/views/history.js'), /restoreTop|memory\.scrollTop/);
  assert.doesNotMatch(read('js/ui/views/badges.js'), /restoreTop|memory/);
  assert.doesNotMatch(read('js/ui/views/settings.js'), /leftPage/);
});

// ---- B4: two quick taps ----------------------------------------------------------------------------------------------------

test('a sheet closed by a tap, whatever its reason, leaves the scrim in the way for 350 ms; Back, Esc, a drag do not', () => onPage(() => {
  const root = dom.h('div', { id: 'overlay-root' });
  document.body.append(root);
  const scrim = () => root.querySelector('.scrim');
  const last = { reason: null };
  const open = () => dom.sheet(dom.h('p', null, 'x'), { title: 'Sheet', history: false, onClose: (r) => { last.reason = r; } });
  open()('close');
  assert.equal(last.reason, 'close');
  assert.ok(scrim().classList.contains('is-closing'));
  assert.notEqual(scrim().inert, true, 'it takes the second tap');
  mock.timers.tick(300);
  assert.ok(scrim(), 'still there after 300 ms');
  mock.timers.tick(60);
  assert.equal(scrim(), null, 'gone after 350 ms');
  mock.timers.tick(1000);
  for (const reason of ['saved', 'done', 'pick', 'scrim']) {
    open()(reason);
    assert.notEqual(scrim().inert, true, reason);
    mock.timers.tick(340);
    assert.ok(scrim(), reason);
    mock.timers.tick(1000);
    assert.equal(scrim(), null, reason);
  }
  for (const reason of ['back', 'escape', 'drag', 'replaced', 'lock']) {
    open()(reason);
    assert.equal(scrim().inert, true, `a tap after ${reason} reaches the page`);
    mock.timers.tick(1000);
  }
}));

test('Today: the water tile counts glasses 300 ms apart, every other button waits 600 ms', () => onPage(() => {
  assert.equal(TILES.water.guardMs, 300);
  assert.deepEqual(Object.values(TILES).filter((x) => x.guardMs !== undefined).map((x) => x.id), ['water']);
  const keep = performance.now;
  let now = 1000;
  performance.now = () => now;
  try {
    const tapped = (spec) => {
      let n = 0;
      const tile = createTile({}, { id: 'x', icon: 'drop', title: 'today.feat.water', href: '#/water', ...spec,
        data: () => ({ value: '1', action: { icon: 'plus', label: 'Add', run: () => { n += 1; } } }) });
      tile.update({ now: 0, records: [] });
      for (const gap of [0, 340, 340, 340, 100]) {
        now += gap;
        tile.el.querySelector('.dtile__go').click();
      }
      now += 5000;
      return n;
    };
    assert.equal(tapped({ guardMs: 300 }), 4, 'the one 100 ms later is a double tap');
    assert.equal(tapped({}), 2);
  } finally {
    performance.now = keep;
  }
}));

// ---- B10: the flame ----------------------------------------------------------------------------------------------------------

const ride = (ms, min) => ({ id: `r${ms}`, startedAt: ms, summary: { movingSec: min * 60 } });
/** Mon, Wed, Fri and Sun, 40 minutes each, in the weeks from Monday 2 November 2026: `weeks` whole ones. */
const weeksOf = (weeks) => Array.from({ length: weeks }, (_, w) => [0, 2, 4, 6].map((d) => ride(at(2026, 11, 2 + 7 * w + d), 40))).flat();

test('weeks in a row: a rest day loses nothing, this week counts once its goal is reached, a missed week ends it', () => {
  const history = weeksOf(6);   // until Sunday 13 December
  const model = (records, now) => weekModel(records, { weeklyMinutes: 150, now }).weeks;
  assert.equal(model(history, at(2026, 12, 15)), 6, 'a Tuesday with nothing done yet');
  const week = [ride(at(2026, 12, 14), 80), ride(at(2026, 12, 16), 80)];
  assert.equal(model([...history, week[0]], at(2026, 12, 15)), 6, 'half of it done');
  assert.equal(model([...history, ...week], at(2026, 12, 17)), 7);
  assert.equal(model(history, at(2026, 12, 20, 23)), 6, 'until Sunday night');
  assert.equal(model(history, at(2026, 12, 21, 1)), 0, 'a whole week missed');
  assert.equal(weekModel(history, { weeklyMinutes: 170, now: at(2026, 12, 15) }).weeks, 0, 'a new goal measures the past weeks, too');
  assert.equal(model([], at(2026, 12, 15)), 0);
  // over the night the clocks go back (25 October 2026)
  assert.equal(model([ride(at(2026, 10, 14), 150), ride(at(2026, 10, 25, 20), 150), ride(at(2026, 10, 26, 7), 150)], at(2026, 10, 27)), 3);
});

test('the flame on Today and Train: "7 wk", read out whole, and none at 0 weeks', () => {
  const card = read('js/ui/hub-cards.js');
  assert.match(card, /m\.weeks > 0 && h\('span', \{ class: 'tr-week__stat tr-week__streak' \}, icon\('flame'\)/);
  assert.match(card, /m\.weeks > 0 && t\('streak\.weeks', \{ n: m\.weeks \}\)/);
  for (const [lang, short, long, one] of [['en', '7 wk', 'Goal reached 7 weeks in a row', 'Goal reached 1 week'],
    ['fr', '7 sem.', 'Objectif atteint 7 semaines d’affilée', 'Objectif atteint 1 semaine'],
    ['de', '7 Wo.', 'Ziel 7 Wochen in Folge erreicht', 'Ziel 1 Woche erreicht']]) {
    const src = read(`js/i18n/${lang}.js`);
    const word = (key) => new RegExp(`^  '${key.replace(/\./g, '\\.')}': '(.*)',$`, 'm').exec(src)[1];
    assert.deepEqual([word('unit.wk').replace('{n}', 7), word('streak.weeks').replace('{n}', 7), word('streak.weeks.one').replace('{n}', 1)],
      [short, long, one], lang);
    assert.doesNotMatch(src, /'streak\.(days|makeIt|tomorrow|start|startBoth|fresh)'|'rem\.(ch\.)?streak'/, 'the words of the day streak\'s line are gone');
  }
});

test('the widgets: the weeks, until the Monday by which the next one has to be done', () => {
  const settings = { ...structuredClone(DEFAULT_SETTINGS), display: { ...DEFAULT_SETTINGS.display, widget: ['week', 'streak'] } };
  settings.goals.weeklyMinutes = 150;
  const now = at(2026, 12, 15);
  const line = (records) => { const w = widgetWeek(records, settings, { now, t }); return [w.streak, w.streakEnds]; };
  assert.deepEqual(line(weeksOf(6)), ['6 weeks in a row', at(2026, 12, 21, 0)]);
  assert.deepEqual(line([...weeksOf(6), ride(at(2026, 12, 14), 150)]), ['7 weeks in a row', at(2026, 12, 28, 0)]);
  assert.deepEqual(line([]), ['', 0]);
  assert.equal(streakEnds({ thisWeekMet: true }, at(2026, 10, 20)), at(2026, 11, 2, 0), 'over the night the clocks go back');
  const ctx = { settings, health: Object.fromEntries(['food', 'water', 'fasts', 'supplements', 'doses', 'measures', 'heights', 'people', 'foods']
    .map((k) => [k, { entries: () => [], get: () => ({ entries: [] }), loaded: () => true }])), weights: { get: () => ({ entries: [] }) } };
  const item = (records) => glancePayload(ctx, { records, now }).items.streak;
  const six = item(weeksOf(6));
  assert.deepEqual([six.title, six.value, six.sub, six.ends], ['Streak', '6 weeks', '', at(2026, 12, 21, 0)]);
  assert.deepEqual([item([]).value, item([]).sub], ['--', 'Reach your weekly goal to start one']);
});

test('the evening reminder of the day streak is gone, and the app drops the one it still keeps', async () => {
  assert.deepEqual(RETIRED, ['streak']);
  assert.ok(!PHONE_REMINDERS.includes('streak'));
  const kept = [{ name: 'streak' }, { name: 'week' }];
  const puts = [];
  const phone = { has: () => false, exactTimes() {},
    reminders: async () => ({ items: kept.map((x) => ({ ...x })), exact: true, notify: true }),
    putReminder: async (r) => {
      puts.push(r);
      if (!r.on) kept.splice(kept.findIndex((x) => x.name === r.name), 1);
      return { items: kept.map((x) => ({ ...x })), exact: true, notify: true };
    } };
  const ctx = { events: fakeEvents(), settings: structuredClone(DEFAULT_SETTINGS), health: {}, db: { rides: { list: async () => [] } } };
  const link = linkReminders(ctx, phone);
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(puts[0], { name: 'streak', on: false });
  assert.deepEqual(kept, [{ name: 'week' }]);
  assert.deepEqual([link.on('streak'), link.on('week')], [false, true]);
  assert.equal(remindersOn({ phone: { reminders: link } }), 1, 'Settings counts what rings');
  assert.doesNotMatch(read('js/ui/all-reminders.js'), /'streak'/);
  await link.clear();
});
