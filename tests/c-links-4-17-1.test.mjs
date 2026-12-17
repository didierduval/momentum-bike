// 4.17.1, links and the first start: an address that comes in during a ride is no Back, a widget's link leaves a live screen
// alone, what a web link may not do by itself, the sheets of Settings opened by address, the welcome that names a friend's
// link, the ride picture's heart rate, the reminders a setup leaves behind, the privacy page. Made-up data only.
// Run: node --test tests/c-links-4-17-1.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { render } from '../tools/site/build.mjs';
import * as app from '../js/app.js';
import { dayKey } from '../js/core/day.js';
import * as fc from '../js/core/friend-challenge.js';
import { PLAN_IDS } from '../js/core/plans.js';
import { makePlan, cleanAnswers } from '../js/core/setup.js';
import { encodeShare } from '../js/core/share-code.js';
import * as M from '../js/core/share-model.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { PAGE_ONLY, TILE_ACTIONS } from '../js/core/app-links.js';
import { runLink } from '../js/ui/app-links-run.js';
import { createBackGuard } from '../js/ui/back-guard.js';
import * as dom from '../js/ui/dom.js';
import { FAST_REMINDERS } from '../js/ui/fasting-sheets.js';
import { createHubCards } from '../js/ui/hub-cards.js';
import { pictureModel, zoneSegments } from '../js/ui/ride-picture-layout.js';
import { openAllSet, saveSetup } from '../js/ui/setup-save.js';
import { whatWaits } from '../js/ui/share.js';
import { suppName } from '../js/ui/setup-words.js';
import { OPEN_PAGES } from '../js/ui/views/settings.js';
import { markWhatsNewSeen, writeUiMemory } from '../js/ui/whats-new.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { fakeDocument, fakeStorage, tick } from './fakes/fake-dom.mjs';
import { at, fakeApp, phoneOf, rider } from './fakes/fake-phone.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = at(14, 10);

/** `run` on a pretend page. */
async function onPage(run) {
  const globals = { document: fakeDocument(), localStorage: fakeStorage(), CSS: { escape: String } };
  const keep = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  try {
    return await run();
  } finally {
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}

// ---- C7: the live screen stays ---------------------------------------------------------------------------------------------

test('a popstate without a state is a new address, not a Back: the guard asks nothing and is due again', () => {
  const on = {};
  const win = { location: { href: 'x' }, history: { state: { mDepth: 2 }, pushed: 0, pushState(s) { this.state = s; this.pushed += 1; }, back() {} },
    addEventListener: (type, fn) => { on[type] = fn; }, removeEventListener() {}, setTimeout() {} };
  let backs = 0;
  const g = createBackGuard({ href: '#/train', onBack: () => { backs += 1; }, win, tracker: { pushAllowed: () => true } });
  g.arm();
  assert.equal(g.pushed, true);
  on.popstate({ state: null });   // a widget's link, a reminder
  assert.deepEqual([backs, g.pushed, win.history.pushed], [0, false, 1]);
  win.history.state = { mDepth: 3 };   // the router has stamped it
  on.pointerup({ type: 'pointerup' });
  assert.equal(g.pushed, true, 'the next tap puts the guard on top again');
  on.popstate({ state: { mDepth: 3 } });
  assert.equal(backs, 1, 'a real Back still asks');
});

test('the live ride does the same; a link, a share and a language wait while one is outside, too', () => {
  const live = read('js/ui/views/ride-live.js');
  assert.match(live, /guardDue = true;[^\n]*\n\s+if \(st === null \|\| st === undefined\) return;[^\n]*\n\s+onBack\(\);/);
  const src = read('js/app.js');
  for (const name of ['runPendingLink', 'useHello', 'openPendingShare']) {
    const body = new RegExp(`async function ${name}\\([\\s\\S]*?\\n\\}`).exec(src)[0];
    assert.match(body, /activityActive\(\) \|\| outdoorLive\(\) \|\| ctx\.train\?\.active === true/, name);
  }
});

// ---- S3: Settings' sheets by address ---------------------------------------------------------------------------------------

test('Settings: the sheet goes out of the address, its page stays, so the same link opens it again', () => {
  assert.deepEqual(app.SETTINGS_OPENS, OPEN_PAGES, 'app.js knows them without loading Settings');
  const bare = (hash) => app.routeHash(app.withoutOpening(app.parseRoute(hash)));
  assert.equal(bare('#/settings?open=ftp'), '#/settings?section=ride');
  assert.equal(bare('#/settings?open=reminders&again=2'), '#/settings?section=general');
  assert.equal(bare('#/settings?section=goals&open=weekly'), '#/settings?section=goals');
  assert.equal(bare('#/settings?section=profile&open=weekly'), '#/settings?section=profile', 'the page it was asked over');
  for (const same of ['#/settings', '#/settings?section=ride', '#/settings?open=workouts', '#/settings?open=toString']) {
    const r = app.parseRoute(same);
    assert.equal(app.withoutOpening(r), r, same);
  }
});

// ---- C9: what a link may do ------------------------------------------------------------------------------------------------

test('in a browser a link starts no fast and ticks no vitamin: it opens their page; the app\'s own shortcuts do it', async () => {
  assert.deepEqual(PAGE_ONLY, ['fasting', 'supplements']);
  assert.ok(PAGE_ONLY.every((a) => TILE_ACTIONS.includes(a)));
  for (const native of [null, {}]) {
    const ctx = await rider({ logs: { supplements: [{ id: 's-1', at: NOW - 86_400_000, name: 'Made up', dose: null, unit: 'tablet', times: ['08:00'], days: null,
      off: false, food: null, note: '', until: null, stock: null, past: [] }] } });
    const went = [];
    Object.assign(ctx, { native, router: { go: (hash) => went.push(hash) }, ui: { toast() {}, sheet: () => () => {} } });
    for (const action of PAGE_ONLY) await runLink(ctx, { action, at: NOW }, { now: NOW });
    const wrote = ctx.health.fasts.entries().length + ctx.health.doses.entries().length;
    if (native) assert.ok(wrote > 0, 'the Android app: done as before');
    else assert.deepEqual([went, wrote], [['#/fasting', '#/supplements'], 0]);
  }
});

test('the privacy page names Google\'s calendar and scanner, and what a challenge shows', () => {
  for (const [lang, words] of Object.entries({ en: ['Barcode scanner in the Android app', 'Google Calendar', 'the others see your number'],
    fr: ['Lecteur de code-barres', 'Google Agenda', 'les autres voient ton chiffre'], de: ['Barcode-Scanner der Android-App', 'Google Kalender', 'sehen die anderen deine Zahl'] })) {
    const html = render(lang, 'privacy');
    for (const w of words) assert.ok(html.includes(w), `${lang}: ${w}`);
    assert.equal(read(lang === 'en' ? 'site/privacy.html' : `site/${lang}/privacy.html`), html, `${lang}: run node tools/site/build.mjs`);
  }
});

// ---- C8: a friend's link on the welcome ------------------------------------------------------------------------------------

const waits = async (env) => whatWaits({ code: await M.codeOf(env) });

test('what a waiting link holds: its name and who sent it, short and clean, and nothing for one that cannot be read', async () => {
  const workout = M.workoutEnvelope(strengthWorkoutById('st-core-10'), {});
  assert.deepEqual(await waits(workout), { name: EN['sw.st-core-10.name'], by: '' });
  assert.deepEqual(await waits(M.planEnvelope(PLAN_IDS[0], {})), { name: EN[`plan.${PLAN_IDS[0]}.name`], by: '' });
  const def = fc.createDefinition({ n: 'Winter', x: fc.METRICS[0], md: 'race', f: '2026-12-18', days: 14 }, { today: '2026-12-17' });
  assert.deepEqual(await waits(M.challengeEnvelope(def, { by: 'Alex' })), { name: 'Winter', by: 'Alex' });
  assert.deepEqual(await waits(M.challengeEnvelope(def, {})), { name: 'Winter', by: '' });
  const code = 'abcdefghij0123456789';
  assert.deepEqual(await waits(M.socialEnvelope({ what: 'p', code, name: 'Alex' })), { name: '', by: 'Alex' });
  assert.deepEqual(await waits(M.socialEnvelope({ what: 'g', code, name: 'Family' })), { name: 'Family', by: '' });
  // a stranger's link: cut, on one line, without marks that turn the text around
  const odd = { ...workout, d: { ...workout.d, n: `‮A\n\nB${'x'.repeat(200)}` } };
  delete odd.d.lib;
  const { name } = await whatWaits({ code: await encodeShare(odd) });
  assert.ok([...name].length <= 40 && !/[\n‮]/.test(name), JSON.stringify(name));
  assert.deepEqual(await whatWaits({ code: 'AAAAAAAAAAAAAAAA' }), { name: '', by: '' });
  assert.deepEqual(await whatWaits({ code: await M.codeOf(workout), v: 99 }), { name: '', by: '' }, 'a newer link');
});

test('the welcome says it in three languages, with "See it" first; the walkthrough waits for the sheet', () => {
  for (const D of [EN, FR, DE]) {
    for (const [key, holes] of [['setup.sent', []], ['setup.sent.name', ['{name}']], ['setup.sent.by', ['{by}']], ['setup.sent.by.name', ['{by}', '{name}']], ['setup.sent.see', []]]) {
      assert.deepEqual([...(D[key].match(/\{\w+\}/g) ?? [])].sort(), holes, key);
    }
  }
  const setup = read('js/ui/views/setup.js');
  const sent = setup.slice(setup.indexOf('actions: sent ? ['), setup.indexOf("button('btn--primary btn--xl', 'setup-start', t('setup.hello.start'), startNow), button('btn--ghost', 'setup-have'"));
  assert.ok(sent.indexOf("'setup-see'") < sent.indexOf("'setup-start'") && sent.indexOf("'setup-start'") < sent.indexOf("'setup-have'"));
  assert.doesNotMatch(sent, /setupLater/, 'the card on Today offers the questions at once');
  const src = read('js/app.js');
  assert.match(/async function beginTour\([\s\S]*?\n\}/.exec(src)[0], /canFind\(\) && !shareWaiting && !shareOpening && !document/);
  const first = /async function runFirstStart\([\s\S]*?\n\}/.exec(src)[0];
  assert.doesNotMatch(first, /takeShare/, 'it only looks at the link');
});

test('"Look around first": Today\'s card offers the setup from the next day on, an unfinished one at once', () => onPage(async () => {
  markWhatsNewSeen();
  const shown = async (draft = null) => {
    const ctx = await rider();
    ctx.db.kv = { get: async (k, f) => (k === 'setup' && draft ? draft : f), set: async () => {} };
    Object.assign(ctx, { dom: { h: dom.h, icon: dom.icon }, openSetup: async () => {}, activity: () => null });
    const cards = createHubCards(ctx, { place: 'today' });
    cards.update([]);
    await tick();
    return cards.cards.querySelector('.notice__text')?.textContent ?? null;
  };
  assert.equal(await shown(), EN['setup.card.new']);
  writeUiMemory({ setupLater: dayKey(Date.now()) });
  assert.equal(await shown(), null);
  assert.equal(await shown({ v: 1, at: Date.now(), again: false, step: 'days', answers: {} }), EN['setup.card.open']);
  writeUiMemory({ setupLater: dayKey(Date.now() - 86_400_000) });
  assert.equal(await shown(), EN['setup.card.new']);
}));

test('the picture of a ride: the heart rate goes along only when said, its zones neither', () => {
  const ride = { id: 'r1', type: 'ride', name: 'Easy', startedAt: NOW, summary: { movingSec: 1800, distanceM: 9000, avgHr: 131, hrZoneSecs: [600, 900, 300, 0, 0] } };
  const off = pictureModel(ride, null, { hr: false });
  const on = pictureModel(ride, null, { hr: true });
  assert.doesNotMatch(JSON.stringify(off.stats), /131/);
  assert.equal(off.chart, null, 'no heart-rate zones either');
  assert.equal(on.chart.zoneKind, 'hr');
  assert.equal(zoneSegments({ ...ride.summary, powerZoneSecs: [900, 900] }, { hr: false }).zoneKind, 'power');
  const detail = read('js/ui/views/detail.js');
  assert.match(detail, /if \(this\.hasHr\(\)\) this\.openHrSheet\(t\('picture\.share'\), null, share\);\n\s+else share\(false\)/);
  for (const name of ['openShareSheet', 'openHrSheet']) assert.equal(detail.split(`\n  ${name}(`).length, 2, `${name} once`);
  assert.match(read('js/ui/ride-picture.js'), /shareRidePicture\(ctx, ride, streams, \{ hr = false, \.\.\.env \} = \{\}\)/, 'off unless said');
});

// ---- C10: what a setup leaves behind ---------------------------------------------------------------------------------------

const ADULT = Object.freeze({ birthDate: '1985-05-04', sex: 'female', heightCm: 168, kg: 82, goals: ['lose'], target: { kg: 78, rateKg: 0.5 }, care: ['none'], often: 'some', known: 'some',
  days: ['MO', 'WE', 'FR'], minutes: 30, likes: ['walk', 'strength'], gear: ['none'], life: 'sit', work: { kind: 'none' }, wake: '06:45', bed: '23:00', diet: 'all',
  fast: '16:8', supps: [], remind: { water: true, weigh: true } });

async function setupApp() {
  const ctx = await rider();
  let lib = { workouts: [], outdoor: [], plans: [], equipment: { kinds: [], props: [] } };
  ctx.db.kv = { get: async (k, f) => f, set: async () => {}, delete: async () => {} };
  ctx.library = { get: () => lib, update: async (fn) => { const next = structuredClone(lib); lib = fn(next) ?? next; return lib; } };
  ctx.saveSettings = async (patch) => { ctx.settings = patchSettings(ctx.settings, patch); };
  ctx.ui = { toast() {}, sheet: (el, o) => { ctx.sheet = o; return () => o.onClose(); } };
  return ctx;
}
const planOf = (ctx, a, again = false) => makePlan(cleanAnswers(a), { settings: ctx.settings, library: ctx.library.get(), weights: ctx.weights.get(), now: NOW, lang: 'en',
  planName: 'My week', nameOf: (key) => key, suppName, again });

test('a plan without fasting ends the fasting reminders on the phone; one with it leaves them', async (t) => {
  const ctx = await setupApp();
  const phone = fakeApp();
  await phoneOf(t, ctx, phone, NOW);
  for (const name of ['fast-start', 'fast-end']) await ctx.phone.reminders.set(name, true);
  const fasting = () => FAST_REMINDERS.filter((name) => ctx.phone.reminders.on(name));
  await saveSetup(ctx, planOf(ctx, ADULT), { now: NOW });
  assert.deepEqual(fasting(), ['fast-start', 'fast-end']);
  await saveSetup(ctx, planOf(ctx, { ...ADULT, care: ['pregnant'] }, true), { now: NOW });
  assert.deepEqual(fasting(), [], 'pregnant: the phone tells nobody to fast');
  await ctx.phone.reminders.set('fast-soon', true);   // its tile is off Today by now
  await saveSetup(ctx, planOf(ctx, { ...ADULT, care: ['pregnant'] }, true), { now: NOW });
  assert.deepEqual(fasting(), []);
});

test('in a browser: the calendar file not taken, its reminders are off again, or as they were; taken, they stay', () => onPage(async () => {
  const ctx = await setupApp();
  const values = () => [ctx.settings.goals.reminders.days.length > 0, ctx.settings.goals.weighIn.days.length > 0, ctx.settings.health.water.remind !== null];
  const round = async (ctx2, a, again) => {
    const done = await saveSetup(ctx2, planOf(ctx2, a, again), { now: NOW });
    const closed = openAllSet(ctx2, done, { again });
    return { done, close: async () => { ctx2.sheet.onClose(); await closed; } };
  };
  let r = await round(ctx, ADULT, false);
  assert.deepEqual([values(), r.done.calendar.map((x) => x.id)], [[true, true, true], ['train', 'weigh', 'water']]);
  const { goalMl } = ctx.settings.health.water;
  await r.close();
  assert.deepEqual([values(), ctx.settings.health.water.goalMl], [[false, false, false], goalMl], 'nothing would remind; the goal stays');
  // a calendar that has the weigh-in already keeps the one it has
  await ctx.saveSettings({ goals: { weighIn: { days: ['SU'], time: '08:00' } } });
  r = await round(ctx, ADULT, true);
  await r.close();
  assert.deepEqual(ctx.settings.goals.weighIn, { days: ['SU'], time: '08:00' });
  // the Android app rings by itself
  const inApp = await setupApp();
  inApp.phone = {};
  r = await round(inApp, ADULT, false);
  await r.close();
  assert.ok(inApp.settings.goals.reminders.days.length > 0);
  assert.match(read('js/ui/setup-save.js'), /downloadFile\(text, [^\n]+\n\s+taken = true;/);
}));
