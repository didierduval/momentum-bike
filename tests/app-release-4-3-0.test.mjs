// 4.3.0 with the Android app 1.6.0 (ARCHITECTURE §10 D66, §11.7; UX §7.76): the health logs and Health Connect
// (js/native/health-logs.js) — the rider's own heights both ways, drinks and foods there only, each with its permission,
// what an app before 1.6.0 gets — and what the Kotlin side must keep. Invented data only; the logs are the real stores
// (tests/fakes/fake-phone.mjs). The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and the APK's number
// (move them on at the next release, as they moved here from app-release-4-2-0.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { at, rider, settle } from './fakes/fake-phone.mjs';
import { HEIGHTS_SEEN_KEY, heightFromHealth, linkLogs, logChanges } from '../js/native/health-logs.js';
import { createHealth } from '../js/native/health.js';
import { mergeSettings } from '../js/core/settings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = at(14, 13);   // Monday 14 December 2026
const RIGHTS = ['sessions', 'weightRead', 'weightWrite', 'heightRead', 'heightWrite', 'waterWrite', 'foodWrite'];
const tall = (id, when, cm, who = 'me') => ({ id, at: when, who, cm });
const drink = (id, when, ml = 250) => ({ id, at: when, ml, drink: 'water' });
const soup = { id: 'f1', at: at(14, 12), meal: 'lunch', name: 'Lentil soup', amount: 1, unit: 'portion', src: 'quick', ref: null,
  n: { kcal: 310, protein: 14.5, carbs: 40, fat: 0, fiber: null, sugar: 3.1, salt: 1.2 } };
const CHANGES = ['health.write', 'health.writeLog', 'health.remove'];

/** The rider's logs linked to an app with Health Connect: `on`, the rights `granted`, other apps' heights (`rows`). */
async function linked({ on = true, granted = RIGHTS, rows = [], checked = true, ...more } = {}) {
  const ctx = await rider(more);
  const calls = [];
  const app = { ready: Promise.resolve({ protocol: 1, features: ['health'] }), fails: false,
    call: async (op, args) => {
      calls.push([op, args]);
      if (app.fails) throw new Error('no');
      return op === 'health.status' ? { available: 'ready', on, granted, asks: RIGHTS } : op === 'health.read' ? rows : {};
    } };
  const health = createHealth(app);
  if (checked) await health.check();
  const kept = new Map();
  const logs = linkLogs({ health, stores: ctx.health, settings: () => ctx.settings, onLog: (log, fn) => ctx.events.on(log, fn),
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } }, now: () => NOW });
  /** The changes that went to Health Connect since it was last asked. */
  const sent = async () => {
    await settle();
    return calls.splice(0).filter(([op]) => CHANGES.includes(op));
  };
  return { ctx, app, health, logs, kept, calls, sent };
}

// ---- heights -----------------------------------------------------------------------------------------------------------

test('the rider’s own heights go there, follow their changes and leave with them; another person’s never do', async () => {
  const { ctx, sent } = await linked({ logs: { heights: [tall('old', at(1), 175)] } });
  const { heights } = ctx.health;
  assert.deepEqual(await sent(), [], 'those from before stay here');
  await heights.put(tall('a', at(13), 175.4));
  assert.deepEqual(await sent(), [['health.write', { type: 'height', value: 175.4, time: at(13), id: 'a', version: NOW }]]);
  await heights.put(tall('a', at(13), 175.6));
  assert.deepEqual((await sent()).map(([op, a]) => [op, a.id, a.value]), [['health.write', 'a', 175.6]], 'the same id: it replaces the copy');
  await heights.put(tall('b', at(13), 140, 'child-1'));
  await heights.put(tall('hc-x', at(12), 175.2));
  assert.deepEqual(await sent(), [], 'a child’s; one that came from there');
  await heights.put(tall('a', at(13), 141, 'child-1'));
  assert.deepEqual(await sent(), [['health.remove', { type: 'height', ids: ['a'] }]], 'it was the child’s');
  await heights.update((list) => [...list, tall('c', at(10), 175.5)], { synced: true });
  assert.deepEqual((await sent()).map(([op, a]) => [op, a.id]), [['health.write', 'c']], 'from another device');
  await heights.remove('c');
  await heights.remove('hc-x');
  assert.deepEqual(await sent(), [['health.remove', { type: 'height', ids: ['c'] }]], 'another app’s stays its own');
  await ctx.health.load();
  assert.deepEqual(await sent(), [], 'a load changes nothing: Delete all data leaves Health Connect alone');
});

test('another app’s newest height is taken when Momentum knows none, or while the rider grows and it says something new', () => {
  const row = (d, cm, more = {}) => ({ time: at(d), value: cm, id: `r${d}`, source: 'other', mine: false, ...more });
  const take = (rows, { heights = [], profile = {}, seen = [] } = {}) =>
    heightFromHealth(rows, { heights, settings: mergeSettings({ profile }), seen: new Set(seen), now: NOW });
  const adult = { birthDate: '1980-06-01', birthYear: 1980 };
  const teen = { birthDate: '2013-03-01', birthYear: 2013 };
  const taken = { id: 'hc-r10', at: at(10), who: 'me', cm: 180.3 };
  assert.deepEqual(take([row(10, 180.2999), row(9, 181)]), taken, 'none known: the newest, to a tenth');
  assert.deepEqual(take([row(12, 150, { mine: true }), row(10, 180.3)], { profile: adult }), taken, 'not Momentum’s own');
  for (const [why, rows, o] of [
    ['a grown-up’s height in the profile stays', [row(10, 180)], { profile: { ...adult, heightCm: 178, heightSet: true } }],
    ['and one in the log', [row(10, 180)], { profile: adult, heights: [tall('a', at(1), 178)] }],
    ['an age that is not known', [row(10, 180)], { heights: [tall('a', at(1), 178)] }],
    ['older than the last one here', [row(10, 160)], { profile: teen, heights: [tall('a', at(11), 158)] }],
    ['nearly the same', [row(10, 158.4)], { profile: teen, heights: [tall('a', at(1), 158)] }],
    ['taken or left out before', [row(10, 180), row(9, 179)], { seen: ['hc-r10'] }],
    ['no height', [row(10, 20)], {}], ['nothing there', [], {}], ['broken', [{ time: at(10), value: 180 }], {}],
  ]) assert.equal(take(rows, o), null, why);
  assert.equal(take([row(10, 158.5)], { profile: teen, heights: [tall('a', at(1), 158), tall('b', at(12), 120, 'child-1')] })?.cm, 158.5,
    'who grows: half a centimetre more, whatever another person’s last one');
});

test('a height is taken in once the log is read, at the start and back in front; deleted here, it stays out', async () => {
  const { ctx, logs, kept, calls, sent } = await linked({ unread: true, rows: [{ time: at(10), value: 180.2, id: 'r10', source: 'other', mine: false }] });
  assert.equal(await logs.pull(), 0, 'an empty list is not the log yet');
  await ctx.health.load();
  await settle();
  const { heights } = ctx.health;
  assert.deepEqual(heights.entries().map((e) => [e.id, e.who, e.cm]), [['hc-r10', 'me', 180.2]]);
  assert.deepEqual(calls.find(([op]) => op === 'health.read')[1], { type: 'height', since: NOW - 30 * 86_400_000, until: NOW + 60_000, limit: 1000 });
  assert.deepEqual(await sent(), [], 'it does not go back');
  await heights.remove('hc-r10');
  assert.equal(await logs.pull(), 0);
  assert.deepEqual([heights.entries().length, JSON.parse(kept.get(HEIGHTS_SEEN_KEY))], [0, ['hc-r10']]);
  const unread = await linked({ granted: ['sessions', 'heightWrite'] });
  assert.equal(await unread.logs.pull(), 0);
  assert.ok(!unread.calls.some(([op]) => op === 'health.read'), 'not without its permission');
});

// ---- drinks and foods -----------------------------------------------------------------------------------------------------

test('a drink and a food go as they were logged; a nutrient nobody knows stays unknown, none of it is 0', async () => {
  const { ctx, sent } = await linked();
  await ctx.health.water.put({ ...drink('w1', at(14, 8)), drink: 'tea' });
  await ctx.health.food.put(soup);
  assert.deepEqual(await sent(), [
    ['health.writeLog', { type: 'water', entries: [{ id: 'w1', at: at(14, 8), ml: 250, version: NOW }] }],
    ['health.writeLog', { type: 'food', entries: [{ id: 'f1', at: at(14, 12), name: 'Lentil soup', meal: 'lunch', kcal: 310, protein: 14.5,
      carbs: 40, fat: 0, fiber: null, sugar: 3.1, sodium: 0.48, version: NOW }] }]], 'salt is 2.5 times its sodium');
  await ctx.health.food.put({ ...soup, meal: 'dinner', n: { ...soup.n, salt: 300 } });
  const [[, { entries: [again] }]] = await sent();
  assert.deepEqual([again.id, again.meal, again.sodium], ['f1', 'dinner', null], 'the same id; more than Health Connect takes: left out');
});

test('deleted and brought back at once: it ends up there; many at once: the newest 50, taken away in steps', async () => {
  const { ctx, sent } = await linked();
  const { water } = ctx.health;
  await water.put(drink('w1', at(14, 8)));
  await sent();
  const gone = await water.remove('w1');
  await water.put(gone);
  assert.deepEqual((await sent()).map(([op, a]) => [op, a.ids ?? a.entries.map((e) => e.id)]), [['health.remove', ['w1']], ['health.writeLog', ['w1']]]);
  await water.update((list) => [...list, ...Array.from({ length: 450 }, (_, i) => drink(`m${i}`, at(1) + i * 60_000))]);
  const [[, { entries }], ...more] = await sent();
  assert.deepEqual([entries.length, entries.at(-1).id, more.length], [50, 'm449', 0]);
  await water.update(() => []);
  assert.deepEqual((await sent()).map(([op, a]) => [op, a.ids.length]), [['health.remove', 200], ['health.remove', 200], ['health.remove', 51]]);
});

test('a backup put back: only what differs goes', async () => {
  const { ctx, sent } = await linked({ logs: { water: [drink('w1', at(13, 8)), drink('w2', at(13, 9))] } });
  await ctx.health.water.restore({ v: 1, entries: [drink('w1', at(13, 8)), drink('w3', at(13, 10))] }, 'replace');
  assert.deepEqual((await sent()).map(([op, a]) => [op, a.ids ?? a.entries.map((e) => e.id)]), [['health.remove', ['w2']], ['health.writeLog', ['w3']]]);
  const prev = { entries: [drink('a', 1), drink('b', 2)] };
  assert.deepEqual(logChanges({ entries: [{ ...drink('a', 1) }, drink('b', 2, 300)] }, prev), { write: [drink('b', 2, 300)], gone: [] });
});

test('each log needs its own permission; off, an app before 1.6.0: nothing is asked of it', async () => {
  const log = async ({ ctx }) => {
    await ctx.health.water.put(drink('w1', at(14, 8)));
    await ctx.health.food.put(soup);
    await ctx.health.heights.put(tall('a', at(13), 175));
  };
  for (const [o, want] of [[{ granted: ['sessions', 'waterWrite'] }, ['water']], [{ granted: ['sessions', 'foodWrite'] }, ['food']],
    [{ granted: ['sessions', 'weightRead', 'weightWrite', 'heightRead', 'heightWrite'] }, ['height']], [{ on: false }, []]]) {
    const l = await linked(o);
    await log(l);
    assert.deepEqual((await l.sent()).map(([, a]) => a.type), want, JSON.stringify(o));
  }
});

test('a change right after the start waits for the app’s first answer; one that fails does not stop the next', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { ctx, app, sent } = await linked({ checked: false });
  await ctx.health.water.put(drink('w1', at(14, 8)));
  assert.deepEqual((await sent()).map(([, a]) => a.entries[0].id), ['w1']);
  app.fails = true;
  await ctx.health.heights.put(tall('a', at(13), 175));
  await sent();
  app.fails = false;
  await ctx.health.heights.put(tall('b', at(14), 175.5));
  assert.deepEqual((await sent()).map(([, a]) => a.id), ['b']);
});

// ---- the Android side ------------------------------------------------------------------------------------------------------

test('Android: every permission the app asks for is declared, and its privacy text names what it is for', () => {
  const kt = read('android/app/src/main/java/io/github/didierduval/momentum/HealthConnect.kt');
  const names = /val NAMES: Map<String, String> = linkedMapOf\(([\s\S]*?)\n {8}\)/.exec(kt)[1].match(/ to "\w+"/g).map((s) => s.slice(5, -1));
  assert.deepEqual(RIGHTS.filter((r) => !names.includes(r)), []);
  const declared = read('android/app/src/main/AndroidManifest.xml').match(/<uses-permission android:name="android\.permission\.health\.\w+"/g);
  assert.equal(declared.length, names.length, 'one that is not declared makes Android refuse the whole question');
  for (const p of ['WRITE_HEIGHT', 'WRITE_HYDRATION', 'WRITE_NUTRITION']) assert.ok(declared.some((d) => d.includes(`.${p}"`)), p);
  assert.doesNotMatch(kt, /getReadPermission\((Hydration|Nutrition)Record/, 'D66: other apps’ drinks would count twice');
  for (const [dir, words] of [['values', ['what you drink and what you eat', 'your own height', 'Other people’s heights are never sent']],
    ['values-fr', ['ce que tu bois et ce que tu manges', 'ta propre taille', 'La taille des autres personnes n’est jamais envoyée']],
    ['values-de', ['was du trinkst und isst', 'deine eigene Größe', 'Die Größe anderer Personen wird nie geschickt']]]) {
    const text = /<string name="health_rationale">([\s\S]*?)<\/string>/.exec(read(`android/app/src/main/res/${dir}/strings.xml`))[1];
    for (const w of words) assert.ok(text.includes(w), `${dir}: ${w}`);
    assert.doesNotMatch(text, /'/, 'a straight one ends the text early on Android');
  }
  assert.match(kt.slice(kt.indexOf('class HealthRationaleActivity')), /fitsSystemWindows = true/, 'its title clears the status bar');
});

// ---- the release -------------------------------------------------------------------------------------------------------------

test('4.3.0, 4.3.1, then 4.3.2 the newest release: their lines, the new file offline, and the app’s number', () => {
  // 4.3.1: an update never stores an empty file; 4.3.2: it asks again for a lost one (sw.js; tests in app-logic.test.mjs)
  assert.deepEqual(RELEASES.slice(0, 3), [{ v: '4.3.2', day: '2026-12-13', lines: 2 }, { v: '4.3.1', day: '2026-12-13', lines: 1 },
    { v: '4.3.0', day: '2026-12-13', lines: 1 }]);
  assert.match(read('js/app.js'), /APP_VERSION = '4\.3\.2'/);
  assert.match(read('sw.js'), /const VERSION = '4\.3\.2'/);
  assert.ok(read('sw.js').includes("'./js/native/health-logs.js',"));
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 8\n\s+versionName = "1\.6\.0"/);
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r430.1'].includes('1.6.0'), 'it needs the new app');
    assert.ok(d['rel.r430.1'].includes(d['health.more'].split(/\s?:/)[0]), 'the row by its own name');
    assert.equal(d['rel.r430.2'], undefined);
    assert.ok(d['rel.r431.1'].includes('Momentum'));
    assert.equal(d['rel.r431.2'], undefined);
    assert.ok(d['rel.r432.1'].includes('Momentum'));
    assert.ok(d['rel.r432.2'].includes(d['upd.check']), 'the button by its own name');
    assert.equal(d['rel.r432.3'], undefined);
  }
});
