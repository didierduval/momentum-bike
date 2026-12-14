// 4.11 the plans (ARCHITECTURE §10 D75, UX §7.83): config/plans.json is right and the app's checks have teeth; what a level
// allows and costs; trial, renewal, step down; links; the mock-up shop; the test's state on this device; nothing loaded and
// nothing shut until somebody chooses a level; the service worker's two new ways. Also the newest release's pins
// (RELEASES[0], APP_VERSION, sw.js VERSION, the APK's number). Run: node --test tests/plans-4-11.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

import * as L from '../js/core/levels.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { createShop, productId } from '../js/shop/index.js';
import { LEVEL_KEY, TRY_KEY, createLevels } from '../js/ui/levels.js';
import { RELEASES } from '../js/ui/release-log.js';
import { TOUR_PAGES, pageAfter, pageOfRoute } from '../js/core/tours.js';
import { fakeStorage } from './fakes/fake-dom.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FILE = read('config/plans.json');
const PLANS = JSON.parse(FILE);
const copy = () => structuredClone(PLANS);
const at = (day, time = '12:00') => new Date(`${day}T${time}`).getTime();
const DAY = 86_400_000;

// ---- the file ------------------------------------------------------------------------------------------------------

test('config/plans.json has no mistake and no warning, and is written as admin/ writes it', () => {
  assert.deepEqual(L.checkPlans(PLANS), { ok: true, errors: [], warnings: [] });
  assert.equal(L.plansText(PLANS), FILE, 'a saved file changes only what was changed');
});

test('every icon of the feature map is in the sprite; free, plus, pro, family and team in this order', () => {
  const page = read('index.html');
  for (const f of PLANS.features) assert.ok(page.includes(`id="i-${f.icon}"`), `${f.id}: i-${f.icon}`);
  assert.deepEqual(L.levelsInOrder(PLANS).map((l) => l.id), ['free', 'plus', 'pro', 'family', 'team']);
  assert.equal(L.levelById(PLANS, 'team').price, null, 'on request');
});

test('own data, safety, privacy, accessibility and whatever runs are always free', () => {
  const always = PLANS.features.filter((f) => f.always).map((f) => f.id);
  for (const word of ['data', 'safety', 'privacy', 'access']) {
    assert.ok(always.some((id) => id.includes(word)), `${word} in ${always.join(', ')}`);
  }
  for (const id of always) assert.equal(L.allows(PLANS, 'free', id), true);
});

test('the checks have teeth', () => {
  const says = (change) => {
    const p = copy();
    change(p);
    return L.checkPlans(p).errors.map((e) => `${e.at}: ${e.text}`).join('\n');
  };
  const f = (p, id) => p.features.find((x) => x.id === id);
  assert.match(says((p) => { f(p, 'fasting').level = 'gold'; }), /feature fasting: The level "gold" does not exist/);
  assert.match(says((p) => { p.features.find((x) => x.always).level = 'plus'; }), /never behind a plan/);
  assert.match(says((p) => { f(p, 'water').name.fr = ' '; }), /the fr text is missing/);
  assert.match(says((p) => { p.features.push({ ...f(p, 'water') }); }), /there twice/);
  assert.match(says((p) => { f(p, 'fasting').limit = 3; }), /does not count these/);
  assert.match(says((p) => { f(p, 'workouts.own').limit = 0; }), /1 to 999/);
  assert.match(says((p) => { p.levels[1].price.year = null; }), /price for a year is missing/);
  assert.match(says((p) => { p.levels[0].price.month = 1; }), /Free costs nothing/);
  assert.match(says((p) => { p.trial.days = 0; }), /1 to 90 days/);
  assert.match(says((p) => { p.trial.level = 'free'; }), /needs a level that costs/);
  assert.match(says((p) => { p.promotions[0].to = '2026-02-30'; }), /first and a last day/);
  assert.match(says((p) => { [p.promotions[0].from, p.promotions[0].to] = [p.promotions[0].to, p.promotions[0].from]; }), /last day is before/);
  assert.match(says((p) => { p.promotions[0].percent = 95; }), /1 to 90/);
  assert.match(says((p) => { delete p.promotions[0].percent; }), /either percent or a price/);
  assert.match(says((p) => { p.partners[1].code = p.partners[0].code; }), /belongs to partner/);
  assert.match(says((p) => { p.partners[0].code = 'a b'; }), /capital letters/);
  assert.match(says((p) => { p.partners[0].levels = ['free']; }), /no level one can buy/);
  assert.match(says((p) => { f(p, p.levels[1].top[0]).level = 'family'; }), /which it does not have/);
  for (const raw of [null, 4, 'x', [], {}]) assert.equal(L.checkPlans(raw).ok, false);
  const odd = copy();
  odd.levels[1].price.year = 60;
  assert.match(L.checkPlans(odd).warnings.map((w) => w.text).join(), /no less than twelve months/);
  assert.equal(L.checkPlans(odd).ok, true, 'a warning keeps nothing back');
});

// ---- what a level allows -------------------------------------------------------------------------------------------

test('allows: the level and every higher one; a limit below it; an unknown id is open', () => {
  assert.equal(L.allows(PLANS, 'free', 'fasting'), false);
  for (const l of ['plus', 'pro', 'family', 'team']) assert.equal(L.allows(PLANS, l, 'fasting'), true, l);
  assert.equal(L.allows(PLANS, 'plus', 'ai.coach'), false);
  assert.equal(L.allows(PLANS, 'free', 'workouts.own', 2), true);
  assert.equal(L.allows(PLANS, 'free', 'workouts.own', 3), false);
  assert.equal(L.allows(PLANS, 'plus', 'workouts.own', 300), true);
  assert.equal(L.allows(PLANS, 'free', 'not.in.the.map'), true, 'a new feature is never shut by accident');
});

test('stepDown: what waits after Pro is everything between the two levels, never an own thing', () => {
  const waits = L.stepDown(PLANS, 'pro', 'free').map((f) => f.id);
  assert.ok(waits.includes('fasting') && waits.includes('ai.coach'));
  assert.ok(!waits.includes('water') && !waits.includes('family.members'));
  assert.deepEqual(L.stepDown(PLANS, 'plus', 'pro'), []);
});

// ---- prices --------------------------------------------------------------------------------------------------------

test('offerFor: the lowest of promotion and partner, never both added up; codes count only when typed', () => {
  const before = { now: at('2026-12-20') };
  const during = { now: at('2026-12-26', '00:00') };
  assert.deepEqual(L.offerFor(PLANS, 'pro', 'year', during).deal, null, 'nothing can be bought yet, so the published file offers nothing to everybody');
  const sale = copy();
  sale.promotions.find((x) => x.id === 'newyear').on = true;
  assert.deepEqual(L.offerFor(PLANS, 'pro', 'year', before), { price: 59.99, was: null, percent: 0, deal: null });
  assert.equal(L.offerFor(sale, 'pro', 'year', during).price, 41.99);
  assert.equal(L.offerFor(sale, 'pro', 'year', { now: at('2027-01-31', '23:59') }).price, 41.99, 'the last day too');
  assert.equal(L.offerFor(sale, 'pro', 'year', { now: at('2027-02-01', '00:00') }).price, 59.99);
  assert.equal(L.offerFor(sale, 'pro', 'month', during).price, 7.99, 'years only');
  const club = L.offerFor(PLANS, 'plus', 'year', { ...before, code: 'demo club' });
  assert.deepEqual([club.price, club.was, club.deal], [23.99, 29.99, { kind: 'partner', id: 'demo-club' }]);
  assert.deepEqual(L.offerFor(sale, 'plus', 'year', { ...during, code: 'DEMOCLUB' }).deal, { kind: 'promotion', id: 'newyear' });
  assert.equal(L.offerFor(PLANS, 'plus', 'year', { ...before, code: 'NOPE' }).deal, null);
  assert.equal(L.offerFor(PLANS, 'team', 'year', before), null);
  const p = copy();
  Object.assign(p.promotions.find((x) => x.id === 'spring'), { on: true, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(L.offerFor(p, 'plus', 'month', before).price, 3.99, 'its code was not typed');
  assert.equal(L.offerFor(p, 'plus', 'month', { ...before, code: 'spring' }).price, 2.99, 'a fixed price');
  assert.equal(L.codeDeal(p, 'spring', before.now).id, 'spring');
  assert.equal(L.codeDeal(PLANS, 'spring', before.now), null, 'it is off');
});

test('a year saves 37 percent; links carry a code and a partner, anything else is dropped', () => {
  for (const l of ['plus', 'pro', 'family']) assert.equal(L.yearSaves(PLANS, l), 37);
  const link = L.planLink('https://example.test/app/#/today', { code: 'DEMOCLUB', ref: 'demo-club' });
  assert.equal(link, 'https://example.test/app/#/plan?code=DEMOCLUB&ref=demo-club');
  assert.equal(L.planLink('https://example.test/app/', {}), 'https://example.test/app/#/plan');
  assert.deepEqual(L.fromLink({ code: 'demo-club', ref: 'demo-club' }), { code: 'DEMOCLUB', ref: 'demo-club' });
  assert.deepEqual(L.fromLink({ code: '<b>', ref: 'A/../b' }), { code: null, ref: null });
  assert.deepEqual(L.fromLink(null), { code: null, ref: null });
});

// ---- where somebody stands -----------------------------------------------------------------------------------------

test('standing: open, free, a trial that runs out by itself, renewals, a cancelled level until its last day', () => {
  const t0 = at('2026-12-15');
  const kind = (hold, now = t0) => { const s = L.standing(PLANS, hold, now); return [s.kind, s.level, s.days]; };
  assert.deepEqual(kind(null), ['open', null, null]);
  assert.deepEqual(kind({ as: 'nobody' }), ['open', null, null]);
  assert.deepEqual(kind({ as: 'free', since: t0 }), ['free', 'free', null]);
  assert.deepEqual(kind({ as: 'trial', since: t0 }), ['trial', 'pro', 14]);
  assert.deepEqual(kind({ as: 'trial', since: t0 }, t0 + 13.5 * DAY), ['trial', 'pro', 1]);
  assert.deepEqual(kind({ as: 'trial', since: t0 }, t0 + 14 * DAY), ['over', 'free', null]);
  assert.deepEqual(kind({ as: 'over', since: t0 }), ['over', 'free', null]);
  const plus = { as: 'plus', since: t0, period: 'month' };
  assert.equal(L.dayOf(L.standing(PLANS, plus, t0).until), '2027-01-15');
  assert.equal(L.dayOf(L.standing(PLANS, plus, at('2027-03-20')).until), '2027-04-15', 'renewed');
  const gone = { ...plus, cancelled: true };
  assert.deepEqual([L.standing(PLANS, gone, t0).level, L.standing(PLANS, gone, t0).cancelled], ['plus', true]);
  assert.equal(L.standing(PLANS, gone, at('2027-01-16')).kind, 'free');
  assert.equal(L.dayOf(L.periodEnd(at('2028-01-31'), 'month')), '2028-02-29');
  assert.equal(L.dayOf(L.periodEnd(at('2028-02-29'), 'year')), '2029-02-28');
});

test('the mock-up shop: buy, try, cancel, keep; only "mock" exists; a product has one id everywhere', async () => {
  let held = null;
  const shop = createShop('mock', { read: () => held, write: (h) => { held = h; }, now: () => 5 });
  assert.equal(shop.kind, 'mock');
  await shop.buy({ level: 'plus', period: 'year', price: 29.99 });
  assert.deepEqual(held, { as: 'plus', since: 5, period: 'year', price: 29.99 });
  await shop.cancel();
  assert.equal(held.cancelled, true);
  await shop.restore();
  assert.equal(held.cancelled, false);
  await shop.tryOut();
  assert.equal(held.as, 'trial');
  await shop.cancel();
  assert.equal(held.as, 'free');
  for (const kind of ['play', 'apple', 'web']) assert.throws(() => createShop(kind, {}), /yet/);
  assert.equal(productId('pro', 'month'), 'momentum.pro.month');
});

test('buying has no card field and asks for nothing but a code', () => {
  for (const file of ['js/ui/level-sheets.js', 'js/ui/views/plan.js', 'js/shop/mock.js', 'js/shop/index.js']) {
    const src = read(file);
    assert.doesNotMatch(src, /cc-number|cc-exp|iban|cardnumber|type: 'password'|fetch\(|innerHTML/i, file);
  }
  assert.equal(read('js/ui/level-sheets.js').match(/h\('input'/g).length, 1, 'the code');
});

// ---- the test on this device ---------------------------------------------------------------------------------------

const levelsWith = (start = {}, o = {}) => {
  const storage = fakeStorage(start);
  let fetched = 0;
  let changes = 0;
  const api = createLevels({ storage, now: () => o.now ?? at('2026-12-15'), onChange: () => { changes += 1; },
    fetchFile: async () => { fetched += 1; return o.file ?? copy(); } });
  return { storage, api, fetched: () => fetched, changes: () => changes };
};

test('nobody notices anything: nothing held, nothing fetched, everything allowed', async () => {
  const { storage, api, fetched } = levelsWith();
  assert.equal(api.on, false);
  for (const f of PLANS.features) assert.equal(api.allows(f.id, 999), true);
  assert.equal(api.standing().kind, 'open');
  assert.equal(fetched(), 0);
  assert.equal(storage.getItem(LEVEL_KEY), null);
  await api.ready();
  assert.equal(api.allows('ai.coach'), true, 'also once the file is read (the Plan page)');
});

test('a test: a level at a time, a promotion, then one step ends it and Undo takes it back', async () => {
  const { storage, api } = levelsWith();
  await api.ready();
  api.test('free');
  assert.equal(api.allows('fasting'), false);
  api.test('plus');
  assert.equal(api.allows('fasting'), true);
  assert.equal(api.allows('ai.coach'), false);
  api.test('trial');
  assert.equal(api.allows('ai.coach'), true);
  assert.equal(api.offer('pro', 'year').price, 59.99);
  api.setPromo(true);
  assert.equal(api.offer('pro', 'year').price, 41.99, 'as if it ran today');
  assert.equal(api.take({ code: 'democlub', ref: 'demo-club' }), true);
  assert.equal(api.take({}), false);
  const undo = api.stop();
  assert.equal(api.on, false);
  assert.equal(api.allows('ai.coach'), true);
  assert.deepEqual(JSON.parse(storage.getItem(LEVEL_KEY)), { code: 'DEMOCLUB', ref: 'demo-club' }, 'what a link brought stays');
  undo();
  assert.equal(api.standing().kind, 'trial');
  assert.equal(api.promoOn, true);
});

test('admin/: "Try on this device" is taken at once, a file with mistakes never is, and the end of the test drops it', async () => {
  const { storage, api, fetched } = levelsWith();
  await api.ready();
  api.test('free');
  const mine = copy();
  mine.features.find((f) => f.id === 'fasting').level = 'free';
  storage.setItem(TRY_KEY, JSON.stringify(mine));
  api.changed(TRY_KEY);
  await api.ready();
  assert.equal(api.allows('fasting'), true);
  assert.equal(api.trying, true);
  assert.equal(fetched(), 1);
  mine.features[0].level = 'gold';
  storage.setItem(TRY_KEY, JSON.stringify(mine));
  api.changed(TRY_KEY);
  await api.ready();
  assert.equal(api.trying, false);
  assert.equal(api.allows('fasting'), false, 'the app\'s own file again');
  storage.setItem(TRY_KEY, JSON.stringify(PLANS));
  api.stop()();
  assert.ok(storage.getItem(TRY_KEY), 'Undo brings the tried file back too');
  api.stop();
  assert.equal(storage.getItem(TRY_KEY), null);
});

test('a broken storage or a broken file: everything stays on', async () => {
  const { api } = levelsWith({ [LEVEL_KEY]: '{not json' });
  assert.equal(api.on, false);
  const bad = levelsWith({ [LEVEL_KEY]: '{"hold":{"as":"free","since":1}}' }, { file: { schema: 9 } });
  await assert.rejects(bad.api.ready());
  assert.equal(bad.api.allows('ai.coach'), true);
});

test('wiring: the gate and the sheet are loaded only while a test runs; delete-all ends it', () => {
  const app = read('js/app.js');
  assert.doesNotMatch(app, /level-gate|level-sheets/, 'js/ui/level-test.js loads them');
  const wire = read('js/ui/level-test.js');
  assert.doesNotMatch(wire, /^import .*level-(gate|sheets)/m);
  assert.match(wire, /if \(!ctx\.levels\.on\) \{[^}]*return;/s);
  assert.match(read('js/ui/views/settings.js'), /removeItem\(LEVEL_KEY\)/);
});

test('an offer, a price, a promotion\'s words: only in the sheet, which only the Plan page and a running test can open', () => {
  const src = readdirSync(new URL('../js/', import.meta.url), { recursive: true }).map((f) => `js/${String(f).replaceAll('\\', '/')}`).filter((f) => f.endsWith('.js'));
  const naming = (re) => src.filter((f) => re.test(read(f))).sort();
  assert.deepEqual(naming(/levels\.offer\(|offerFor\(|\.promotions\b/), ['js/core/levels.js', 'js/ui/level-sheets.js', 'js/ui/levels.js']);
  assert.deepEqual(naming(/\bopenLevels\(|level-sheets\.js/), ['js/ui/level-sheets.js', 'js/ui/level-test.js', 'js/ui/views/plan.js']);
  assert.deepEqual(naming(/config\/plans\.json'/), ['js/ui/levels.js']);
  assert.match(read('js/ui/views/settings.js'), /t\('lvl\.open'\)/, 'the Settings row says that everything is on');
});

test('the Plan page has its own tour; the whole tour ends before it', () => {
  assert.equal(pageOfRoute({ route: 'plan', query: {} }).id, 'plan');
  assert.deepEqual(TOUR_PAGES.filter((p) => p.own).map((p) => p.id), ['plan']);
  for (const p of TOUR_PAGES) assert.notEqual(pageAfter(p.id, { settings: {}, now: at('2026-12-28') })?.id, 'plan', p.id);
});

// ---- the service worker --------------------------------------------------------------------------------------------

function worker({ online = true, body = 'new', status = 200 } = {}) {
  const on = {};
  const self = { location: new URL('https://example.test/app/sw.js'), addEventListener: (type, fn) => { on[type] = fn; } };
  const res = (text, code = 200) => ({ ok: code < 300, status: code, text, clone() { return this; }, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
  const context = vm.createContext({ self, URL, console, setTimeout: () => 0, Request: class {}, caches: { match: async () => res('shell') },
    fetch: async () => { if (!online) throw new TypeError('offline'); return res(body, status); } });
  vm.runInContext(read('sw.js'), context);
  return async (path, mode = 'cors') => {
    let answer;
    on.fetch({ request: { method: 'GET', url: `https://example.test/app/${path}`, mode }, respondWith: (p) => { answer = p; } });
    return answer === undefined ? 'the browser' : (await answer).text;
  };
}

test('sw.js: admin/ and site/ belong to the browser, the plans file is the newest, else the shell\'s', async () => {
  const get = worker();
  for (const path of ['admin/', 'admin', 'admin/admin.js', 'site/', 'site/index.html']) {
    assert.equal(await get(path, path.endsWith('/') ? 'navigate' : 'cors'), 'the browser', path);
  }
  assert.equal(await get('administration.js'), 'shell', 'only these folders');
  assert.equal(await get('config/plans.json'), 'new');
  assert.equal(await worker({ online: false })('config/plans.json'), 'shell');
  assert.equal(await worker({ body: '' })('config/plans.json'), 'shell', 'never an empty file (4.3.1)');
  assert.equal(await worker({ status: 503 })('config/plans.json'), 'shell');
  assert.equal(await get('', 'navigate'), 'shell');
});

// ---- words, docs, release ------------------------------------------------------------------------------------------

test('UX §9.76 holds every text word for word; the three languages have the same', () => {
  const keys = Object.keys(EN).filter((k) => k.startsWith('lvl.'));
  assert.ok(keys.length > 30);
  const doc = read('docs/UX_SPEC.md');
  const deck = doc.slice(doc.indexOf('\n### 9.76 '), doc.indexOf('\n## 10', doc.indexOf('\n### 9.76 ')));
  for (const k of [...keys, ...Object.keys(EN).filter((x) => x.startsWith('tour.plan.')), 'rel.r4110.1']) {
    const row = `| \`${k}\` | ${[EN, FR, DE].map((D) => D[k]).join(' | ')} |`;
    assert.ok(deck.includes(`\n${row}\n`), row);
  }
  for (const D of [FR, DE]) assert.deepEqual(Object.keys(D).filter((k) => k.startsWith('lvl.')).sort(), [...keys].sort());
  assert.match(doc, /\n### 7\.83 /);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D75 /);
  assert.match(read('docs/ARCHITECTURE.md'), /\n## 13\. /);
});

test('every text of the plans is used, and every used one exists', () => {
  const src = ['js/ui/level-sheets.js', 'js/ui/level-test.js', 'js/ui/views/plan.js', 'js/ui/views/settings.js', 'js/ui/search-index.js'].map(read).join('\n');
  const used = new Set([...src.matchAll(/'(lvl\.[\w.]+)'/g)].map((m) => m[1]));
  for (const k of ['lvl.per.month', 'lvl.per.year', 'lvl.as.trial', 'lvl.as.over']) used.add(k);   // put together in the source
  used.delete('lvl.sum');
  for (const k of used) assert.ok(k in EN, k);
  const left = Object.keys(EN).filter((k) => k.startsWith('lvl.') && !used.has(k.replace(/\.one$/, '')));
  assert.deepEqual(left, []);
});

test('4.11.0, the newest release: its line, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.11.0', day: '2026-12-15', lines: 1 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.11\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.11\.0'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
});
