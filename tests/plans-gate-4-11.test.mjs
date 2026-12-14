// 4.11 the gate of the plans (js/ui/level-gate.js, ARCHITECTURE §10 D75): what is shut on which level, that its handles exist in
// the app, that own things stay, and that nothing is shut while something runs. Run: node --test tests/plans-gate-4-11.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';

import { allows } from '../js/core/levels.js';
import { TARGETS, crownCss, shut, startGate } from '../js/ui/level-gate.js';
import { compareRows } from '../js/ui/level-sheets.js';

const url = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (rel) => readFileSync(url(rel), 'utf8');
const PLANS = JSON.parse(read('config/plans.json'));
const files = (dir) => readdirSync(url(dir)).flatMap((n) => (statSync(url(`${dir}/${n}`)).isDirectory() ? files(`${dir}/${n}`) : `${dir}/${n}`));
const SOURCE = files('js/ui').filter((f) => f.endsWith('.js') && !f.includes('level-')).map(read).join('\n');

/** An app where `level` is tested, with `has` in it. */
const app = (level, has = {}) => ({
  levels: { on: level !== null, plans: PLANS, allows: (id, have = 0) => level === null || allows(PLANS, level, id, have) },
  library: { get: () => ({ workouts: [], outdoor: [], plans: [], rideplans: [], ...has.library }) },
  settings: { training: { custom: has.bike ?? [] }, health: { setup: has.setup ? { plan: has.setup } : null } },
  health: { fasts: { entries: () => has.fasts ?? [] } },
});
const ids = (ctx) => shut(ctx, PLANS).map((x) => x.id);

test('every handle of the gate exists in the app', () => {
  // ids put together in the source: their first part
  const PARTS = ['chip-', 'go-', 'log-', 'sub-', 'tile-', 'new-', 'stats-', 'copy-', 'rs-', 'ai-q-'];
  for (const [id, at] of Object.entries(TARGETS)) {
    assert.ok(PLANS.features.some((f) => f.id === id), `${id} is in config/plans.json`);
    for (const sel of [...(at.stop ?? []), ...(at.mark ?? []), ...(at.enter ?? [])]) {
      for (const [, , name] of sel.matchAll(/\[data-fk(\^?)="([^"]+)"\]/g)) {
        const part = PARTS.find((p) => name.startsWith(p));
        const found = [`'${name}`, `"${name}`, `\`${name}`].some((q) => SOURCE.includes(q)) || (part && SOURCE.includes(`\`${part}\${`));
        assert.ok(found || (name.endsWith('-pick') && SOURCE.includes(`'${name.slice(0, -5)}'`)), `${id}: ${name}`);
      }
    }
  }
});

test('Free: what is shut; Plus leaves the AI shut; Pro and Family nothing the app has', () => {
  const free = ids(app('free'));
  for (const id of ['ride.race', 'ride.scenic', 'fasting', 'supplements', 'measures', 'labs', 'plans.ready', 'ai.coach', 'film']) assert.ok(free.includes(id), id);
  for (const id of ['water', 'food', 'workouts.own', 'plans.own']) assert.ok(!free.includes(id), `${id} is open on Free`);
  const plus = ids(app('plus'));
  assert.ok(!plus.includes('fasting') && plus.includes('ai.coach'));
  assert.deepEqual(ids(app('pro')).filter((id) => TARGETS[id]), []);
  assert.deepEqual(ids(app('family')).filter((id) => TARGETS[id]), []);
  assert.deepEqual(ids(app(null)), [], 'nobody tests anything');
});

test('own workouts and plans are counted; what the setup made is the app\'s present', () => {
  const w = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i}` }));
  assert.ok(!ids(app('free', { library: { workouts: w(1), outdoor: w(1) } })).includes('workouts.own'));
  assert.ok(ids(app('free', { library: { workouts: w(2) }, bike: [{ id: 'b' }] })).includes('workouts.own'));
  const first = { id: 'first', entries: w(3).map((x) => ({ what: { id: x.id } })) };
  const ctx = app('free', { library: { workouts: w(3), plans: [first] }, setup: 'first' });
  assert.ok(!ids(ctx).includes('workouts.own') && !ids(ctx).includes('plans.own'));
  assert.ok(ids(app('free', { library: { plans: [{ id: 'mine' }] } })).includes('plans.own'));
});

test('a fast that runs goes on: its page is not shut until it has ended', () => {
  assert.ok(!ids(app('free', { fasts: [{ start: 1, end: null }] })).includes('fasting'));
  assert.ok(ids(app('free', { fasts: [{ start: 1, end: 2 }] })).includes('fasting'));
});

test('crowns: one rule set for rows, corners and the rest; nothing shut, no style', () => {
  assert.equal(crownCss([]), '');
  const css = crownCss(shut(app('free'), PLANS));
  assert.match(css, /\[data-fk="go-fasting"\]/);
  assert.match(css, /\[data-feat="friends\./, 'a page can say it itself');
  assert.equal(css.split('{').length, css.split('}').length);
});

/** The smallest document the gate needs. */
function stage(ctx, live = false) {
  const on = {};
  const style = { textContent: '', remove() { this.gone = true; } };
  const win = { addEventListener: (t, fn) => { on[t] = fn; }, removeEventListener: (t) => { delete on[t]; } };
  const doc = { createElement: () => style, head: { append() {} }, defaultView: win };
  const went = [];
  const opened = [];
  ctx.router = { go: (hash) => went.push(hash) };
  ctx.events = { on: () => () => {} };
  const state = { live };
  const gate = startGate(ctx, { open: (id) => opened.push(id), live: () => state.live, doc });
  const tap = (sel, type = 'click', extra = {}) => {
    const e = { target: { closest: (s) => (s.includes(sel) ? {} : null) }, preventDefault() { this.stopped = true; }, stopImmediatePropagation() {}, ...extra };
    on[type]?.(e);
    return e.stopped === true;
  };
  return { gate, style, tap, went, opened, ctx, state, on };
}

test('a tap on a crown opens the levels instead; a page with only a mark opens; nothing is shut while something runs', () => {
  const s = stage(app('free'));
  assert.equal(s.tap('[data-fk="chip-video"]'), true);
  assert.deepEqual(s.opened, ['ride.scenic']);
  assert.equal(s.tap('[data-fk="go-fasting"]'), false, 'own fasts stay in reach');
  assert.equal(s.tap('[data-fk="food-add"]'), false);
  assert.equal(s.tap('[data-fk="ai-ask"]', 'keydown', { key: 'Enter' }), true);
  assert.equal(s.tap('[data-fk="ai-ask"]', 'keydown', { key: 'Enter', shiftKey: true }), false);
  s.state.live = true;
  assert.equal(s.tap('[data-fk="chip-video"]'), false);
  s.gate.stop();
  assert.equal(s.style.gone, true);
  assert.equal(Object.keys(s.on).length, 0);
});

test('addresses that make something new are shut, the pages are not', () => {
  const s = stage(app('free'));
  s.ctx.router.go('#/supplements?add=1');
  s.ctx.router.go('#/supplements');
  s.ctx.router.go('#/fasting');
  assert.deepEqual(s.opened, ['supplements']);
  assert.deepEqual(s.went, ['#/supplements', '#/fasting']);
  s.gate.stop();
  s.ctx.router.go('#/supplements?add=1');
  assert.equal(s.went.length, 3);
});

test('the comparison: what was tapped first; under 18 without what is for adults', () => {
  const rows = compareRows(PLANS, { feature: 'labs' }).map((f) => f.id);
  assert.equal(rows[0], 'labs');
  assert.equal(new Set(rows).size, rows.length);
  assert.ok(rows.length <= 12, 'a short list');
  const all = compareRows(PLANS, { all: true });
  assert.ok(all.length > rows.length);
  for (const f of compareRows(PLANS, { all: true, minor: true })) assert.notEqual(f.adult, true, f.id);
});
