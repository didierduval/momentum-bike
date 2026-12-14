// 4.11 the page that sets up the plans (admin/, ARCHITECTURE §10 D75): what it takes for a plans file, what it says has changed,
// that it stays a page without a server and a secret, and works in the browsers and the app alike.
// Run: node --test tests/plans-admin-4-11.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { changesOf, isPlansShape } from '../admin/draft.js';
import { planLink } from '../js/core/levels.js';
import { encodeQr } from '../js/core/qr.js';
import { LEVEL_KEY, TRY_KEY } from '../js/ui/levels.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PLANS = JSON.parse(read('config/plans.json'));
const JS = read('admin/admin.js');
const HTML = read('admin/index.html');

test('a file of another shape is refused, one with a small mistake can be opened and put right', () => {
  assert.equal(isPlansShape(PLANS), true);
  const small = structuredClone(PLANS);
  small.features[0].level = 'gold';
  assert.equal(isPlansShape(small), true);
  for (const raw of [null, {}, [], 'x', { ...PLANS, schema: 2 }, { ...PLANS, features: {} }, { ...PLANS, trial: null },
    { ...PLANS, levels: [{ id: 'free' }] }, { ...PLANS, partners: [null] }, { ...PLANS, promotions: [{ id: 'a', levels: [], periods: [] }] }]) {
    assert.equal(isPlansShape(raw), false);
  }
});

test('what changed, a line each', () => {
  assert.deepEqual(changesOf(PLANS, structuredClone(PLANS)), ['None']);
  const d = structuredClone(PLANS);
  d.features.find((f) => f.id === 'fasting').level = 'free';
  d.features.find((f) => f.id === 'workouts.own').limit = 5;
  d.levels.find((l) => l.id === 'plus').price.month = 4.99;
  d.levels.find((l) => l.id === 'family').people = 5;
  d.trial.days = 7;
  d.promotions[0].on = !d.promotions[0].on;
  d.partners = [d.partners[0], { ...d.partners[1], id: 'other' }];
  assert.deepEqual(changesOf(PLANS, d, (v) => `€${v}`), ['Plus, month: €3.99 → €4.99', 'Family: 6 → 5 people', 'Your own workouts: 3 → 5 before plus',
    'Fasting: plus → free', 'Trial: 7 days of pro', 'Promotion newyear', 'Partner other: new', 'Partner demo-studio: removed']);
});

test('every partner\'s link fits a QR code on an address as long as the live one', () => {
  for (const p of PLANS.partners) assert.ok(encodeQr(planLink('https://example.test/a-longer-folder/app/', { code: p.code, ref: p.id })));
});

test('no server, no secret, no foreign file; text is never HTML; the app\'s own storage keys', () => {
  for (const src of [JS, HTML, read('admin/draft.js'), read('admin/admin.css')]) {
    assert.doesNotMatch(src.replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\//);
    assert.doesNotMatch(src, /innerHTML|apikey|password|token|supabase/i);
  }
  assert.deepEqual([...JS.matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1]), ["'../index.html'", 'FILE']);
  assert.ok(JS.includes(`LEVEL_KEY = '${LEVEL_KEY}'`) && JS.includes(`TRY_KEY = '${TRY_KEY}'`));
  assert.match(HTML, /name="robots" content="noindex"/);
});

test('every file it names exists, and the shell does not carry it', () => {
  for (const [, rel] of [...HTML.matchAll(/(?:href|src)="([^"#]+?)(?:#[^"]*)?"/g), ...JS.matchAll(/from '([^']+)'/g)]) {
    assert.ok(existsSync(new URL(rel, new URL('../admin/', import.meta.url))), rel);
  }
  assert.doesNotMatch(read('sw.js'), /'\.\/admin\//);
});

test('the same in the Android app: no download there, the text is copied', () => {
  assert.match(JS, /if \(window\.MomentumNative\) \{ copy\(body\); return; \}/);
  assert.doesNotMatch(HTML, /viewport-fit=cover/, 'the page leaves the strips to the phone');
});
