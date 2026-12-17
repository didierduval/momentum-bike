// 4.16 widgets and shortcuts (ARCHITECTURE §11.7, §11.6): the action links (#/do/<action>) that the Android app's
// shortcuts, its widgets' buttons and Chrome's manifest shortcuts open; what a link does (a Today tile's own +, through
// the app's own stores); the rider's choice of shortcuts; what the widgets get (glance); and the Android side kept in
// step: the same actions, an icon for each, every word in three languages, the old Start ride shortcut off, every
// widget with its setup when placed and its words on one line.
// Run: node --test tests/widgets-shortcuts-4-16.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Paris';

const L = await import('../js/core/app-links.js');
const { GLANCE_TILES, glanceItem, linkWords, shortcutItems } = await import('../js/native/phone.js');
const { glancePayload } = await import('../js/ui/glance.js');
const { runLink } = await import('../js/ui/app-links-run.js');
const { shortcutChoices } = await import('../js/ui/shortcuts-sheet.js');
const { createHealthStores } = await import('../js/data/health-stores.js');
const { mergeSettings, patchSettings } = await import('../js/core/settings.js');
const app = await import('../js/app.js');
const EN = (await import('../js/i18n/en.js')).STRINGS;
const FR = (await import('../js/i18n/fr.js')).STRINGS;
const DE = (await import('../js/i18n/de.js')).STRINGS;

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KT = 'android/app/src/main/java/io/github/didierduval/momentum/';
const RES = 'android/app/src/main/res/';
const NOW = new Date(2026, 11, 12, 18, 30).getTime();   // made up

function fakeKv() {
  const map = new Map();
  return { map, get: async (key, fallback) => (map.has(key) ? structuredClone(map.get(key)) : fallback),
    set: async (key, value) => { map.set(key, structuredClone(value)); }, del: async (key) => { map.delete(key); } };
}

/** A ctx as Today's tiles read it: empty logs, the given settings. */
function fakeCtx(settings = {}) {
  const toasts = [];
  const went = [];
  return { settings: mergeSettings(settings), health: createHealthStores({ kv: fakeKv(), now: () => NOW }),
    weights: { get: () => ({ entries: [] }) }, ai: { ready: () => false }, library: { get: () => null },
    router: { go(hash) { went.push(hash); } }, ui: { toast(said) { toasts.push(said); } }, toasts, went };
}

// ---- the links ------------------------------------------------------------------------------------------------------

test('links: one address per action, with the moment of the tap when the app sends it', () => {
  assert.deepEqual(L.parseLink('#/do/water'), { action: 'water', at: null });
  assert.deepEqual(L.parseLink('#/do/water?at=1765800000000'), { action: 'water', at: 1765800000000 });
  assert.deepEqual(L.parseLink('/do/fasting/'), { action: 'fasting', at: null });
  assert.deepEqual(L.parseLink('#/do/water?at=-5'), { action: 'water', at: null }, 'a time that cannot be: none');
  for (const bad of ['#/do/nope', '#/today', '#/do/', '#/do/Water', '', null, undefined, 42]) {
    assert.equal(L.parseLink(bad), null, String(bad));
  }
  for (const a of L.LINK_ACTIONS) assert.deepEqual(L.parseLink(L.linkHash(a, 42)), { action: a, at: 42 });
  assert.equal(L.linkHash('scan'), '#/do/scan');
  assert.deepEqual(L.linkInUrl('https://example.test/app/#/do/search'), { action: 'search', at: null });
  assert.equal(L.linkInUrl('not an address'), null);
  assert.equal(L.linkInUrl('https://example.test/app/#/ride?go=1'), null, 'Start ride keeps its own way (launchRide)');
  assert.ok(L.TILE_ACTIONS.every((a) => L.LINK_ACTIONS.includes(a)));
  assert.deepEqual(Object.keys(L.LINK_ICONS), L.LINK_ACTIONS);
  const index = read('index.html');
  for (const sym of Object.values(L.LINK_ICONS)) assert.match(index, new RegExp(`<symbol id="i-${sym}"`), sym);
});

test('links: where each lands (a real page of the app), and which may still log', () => {
  assert.equal(L.landingOf('water'), '#/today');
  assert.equal(L.landingOf('ride'), '#/ride?go=1');
  assert.equal(L.landingOf('ride', { bike: false }), '#/workouts', 'no bike: Train');
  assert.equal(L.landingOf('walk'), '#/outdoor?sport=walk');
  assert.equal(L.landingOf('run'), '#/outdoor?sport=run');
  assert.equal(L.landingOf('outride'), '#/outdoor?sport=ride');
  assert.equal(L.landingOf('scan'), '#/food?add=1&scan=1');
  assert.equal(L.landingOf('search'), null, 'the search opens over the page that shows');
  for (const a of L.LINK_ACTIONS) {
    const hash = L.landingOf(a);
    if (hash) assert.equal(app.parseRoute(hash).unknown, false, `${a} → ${hash}`);
  }
  assert.equal(app.parseRoute('#/do/water').unknown, true, 'a link itself is no page: it is taken before the router');
  const now = 1_800_000_000_000;
  assert.equal(L.linkLogs({ action: 'water', at: now - 60_000 }, now), true);
  assert.equal(L.linkLogs({ action: 'water', at: null }, now), true, 'Chrome\'s shortcuts have no time: now');
  assert.equal(L.linkLogs({ action: 'water', at: now - L.LINK_FRESH_MS }, now), false, 'tapped long ago: its page only');
  assert.equal(L.linkLogs({ action: 'water', at: now + 120_000 }, now), false, 'a clock far off');
  assert.equal(L.linkLogs({ action: 'ride', at: now }, now), false, 'not a tile');
  assert.equal(L.sameLaunch({ hash: '#/do/water', at: now }, '#/do/water', now + 1000), true);
  assert.equal(L.sameLaunch({ hash: '#/do/water', at: now }, '#/do/water', now + L.LINK_REPEAT_MS), false);
  assert.equal(L.sameLaunch({ hash: '#/do/water', at: now }, '#/do/scan', now), false);
  assert.equal(L.sameLaunch(null, '#/do/water', now), false);
});

test('a link does what Today\'s + does, through the app\'s own store, with Undo; late, it logs nothing', async () => {
  const ctx = fakeCtx();
  assert.equal(await runLink(ctx, { action: 'water', at: NOW }, { now: NOW }), 'done');
  assert.equal(ctx.health.water.entries().length, 1, 'a glass in the water log');
  assert.equal(ctx.toasts.length, 1, 'said, with its Undo');
  assert.equal(await runLink(ctx, { action: 'water', at: NOW - L.LINK_FRESH_MS }, { now: NOW }), 'late');
  assert.equal(ctx.health.water.entries().length, 1, 'a late link logs nothing');
  let found = 0;
  assert.equal(await runLink(ctx, { action: 'search', at: null }, { openFind: () => { found += 1; } }), 'search');
  assert.equal(found, 1);
  assert.equal(await runLink(ctx, { action: 'ride', at: NOW }, { now: NOW }), 'none', 'its page is all it needs');
  // the app wires it: captured before the router, run once the page is ready, never before the first setup
  const src = read('js/app.js');
  assert.match(src, /if \(!ctx\.settings\?\.onboarded\) return;/);
  assert.match(src, /if \(link\.action !== 'water' && \(activityActive\(\) \|\| outdoorLive\(\) \|\| ctx\.train\?\.active === true\)\) return;/);
  assert.match(src, /mod\.runLink\(ctx, link, \{ openFind: \(\) => openFind\(\) \}\)/);
});

// ---- the shortcuts ----------------------------------------------------------------------------------------------------

test('shortcuts: the rider\'s choice (at most 8, each once), else a default; none is a choice', () => {
  assert.deepEqual(L.shortcutsOf({}), ['ride', 'water', 'fasting', 'search']);
  assert.deepEqual(L.shortcutsOf({ activities: { bike: false } }), ['workout', 'water', 'fasting', 'search']);
  assert.deepEqual(L.validateShortcuts(['water', 'nope', 'water', 'scan']), ['water', 'scan']);
  assert.equal(L.validateShortcuts('water'), null);
  assert.equal(L.validateShortcuts([...L.LINK_ACTIONS]).length, L.SHORTCUTS_MAX);
  assert.deepEqual(L.shortcutsOf({ display: { shortcuts: [] } }), []);
  assert.equal(mergeSettings({}).display.shortcuts, null);
  assert.deepEqual(mergeSettings({ display: { shortcuts: ['scan', 'scan', 'bogus', 3] } }).display.shortcuts, ['scan']);
  assert.deepEqual(patchSettings(mergeSettings({}), { display: { shortcuts: ['run'] } }).display.shortcuts, ['run']);
  assert.ok(!shortcutChoices(mergeSettings({ activities: { bike: false } })).includes('ride'), 'no bike: no Start ride');
  assert.deepEqual(shortcutChoices(mergeSettings({})), L.LINK_ACTIONS);
  assert.deepEqual(shortcutItems(['water', 'nope'], (k) => k), [{ id: 'water', short: 'link.water', long: 'link.water.long' }]);
  assert.deepEqual(Object.keys(linkWords((k) => k)), L.LINK_ACTIONS);
});

test('Chrome: the manifest\'s shortcuts open the same links, Start ride its own', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.shortcuts[0].url, './#/ride?go=1');
  for (const s of manifest.shortcuts.slice(1)) {
    const link = L.parseLink(s.url.replace(/^\.\//, ''));
    assert.ok(link && link.at === null, s.url);
    assert.ok(s.short_name.length <= 12, `${s.short_name}: short enough for a launcher`);
  }
});

// ---- the widgets' contents --------------------------------------------------------------------------------------------

test('glance: a tile\'s data as a widget draws it, words cut and without soft hyphens', () => {
  const item = glanceItem('water', { value: '1.2', unit: 'L', sub: 'of 2 L', share: 1.7, done: true,
    action: { label: '+ 250 ml', run() {} } }, { title: 'Wa­ter', href: '#/water', ends: 99 });
  assert.deepEqual(item, { title: 'Water', value: '1.2', unit: 'L', sub: 'of 2 L', share: 1, done: true, act: 'water',
    action: '+ 250 ml', href: '#/water', ends: 99, keep: false });
  assert.equal(glanceItem('weight', { value: '80' }, { title: 'Weight' }).keep, true, 'a weigh-in stays after its day');
  assert.equal(glanceItem('weight', { value: '80' }, { title: 'Weight' }).act, '', 'no + to run: no button');
  assert.equal(glanceItem('week', { share: NaN }, { title: 'x', act: 'ride', action: 'Go' }).share, null);
  assert.equal(glanceItem('week', {}, { title: 'x', act: 'nope' }).act, '');
  assert.equal(glanceItem('water', { value: 'x'.repeat(99) }, { title: 'y'.repeat(99) }).title.length, 40);
});

test('glance: Today\'s own tiles, the week, the streak, what is next, the words of every link', () => {
  const ctx = fakeCtx();
  const g = glancePayload(ctx, { records: [], now: NOW });
  assert.equal(g.v, 1);
  assert.ok(['en', 'fr', 'de'].includes(g.lang));
  assert.deepEqual(Object.keys(g.links), L.LINK_ACTIONS);
  for (const id of ['water', 'week', 'streak', 'next']) assert.ok(g.items[id], id);
  for (const id of Object.keys(g.items)) {
    assert.ok([...GLANCE_TILES, 'week', 'streak', 'next', 'challenge'].includes(id), id);
    assert.ok(g.items[id].ends > NOW, `${id} ends after now`);
  }
  assert.equal(g.items.water.act, 'water');
  assert.equal(g.items.water.href, '#/water');
  assert.equal(g.items.week.act, 'ride');
  assert.equal(g.items.week.value, '0');
  assert.equal(glancePayload(fakeCtx({ activities: { bike: false } }), { records: [], now: NOW }).items.week.act, 'workout');
  assert.equal(g.items.next.act, 'workout');
  // the app reads the same keys (Glance.kt)
  const kt = read(`${KT}Glance.kt`);
  for (const key of ['title', 'value', 'unit', 'sub', 'share', 'act', 'action', 'href', 'ends', 'keep', 'fast', 'goalH']) {
    assert.match(kt, new RegExp(`"${key}"`), key);
  }
  // phone-extras sends it with the week when the app has glance, and after every log a tile shows
  const extras = read('js/ui/phone-extras.js');
  assert.match(extras, /week\.glance = await glanceOf\(/);
  assert.match(extras, /every\?\.unref\?\.\(\)/, 'the half-hourly redraw never keeps a test alive');
});

// ---- the Android side -------------------------------------------------------------------------------------------------

test('Android: the same actions, an icon for each, the same contents; ids never the old shortcut\'s', () => {
  const model = read(`${KT}GlanceModel.kt`);
  const list = (name) => [...new RegExp(`val ${name} = (?:listOf|setOf)\\(([^)]*)\\)`).exec(model)[1].matchAll(/"(\w+)"/g)]
    .map((m) => m[1]);
  assert.deepEqual(list('ACTIONS'), L.LINK_ACTIONS);
  assert.deepEqual(list('TILE_SHOWS'), [...GLANCE_TILES, 'week', 'next', 'challenge', 'streak']);
  for (const a of L.LINK_ACTIONS) {
    for (const f of [`ic_act_${a}`, `ic_sc_${a}`, `ic_sc_${a}_fg`]) assert.ok(existsSync(new URL(`../${RES}drawable/${f}.xml`, import.meta.url)), f);
  }
  for (const f of ['ic_act_week', 'ic_act_next', 'ic_act_streak', 'ic_act_challenge', 'ic_btn_plus', 'ic_btn_check',
    'ic_btn_play', 'ic_btn_stop', 'widget_card', 'widget_card_light', 'widget_round']) {
    assert.ok(existsSync(new URL(`../${RES}drawable/${f}.xml`, import.meta.url)), f);
  }
  const links = read(`${KT}Links.kt`);
  for (const a of L.LINK_ACTIONS.filter((x) => x !== 'search')) {
    assert.match(links, new RegExp(`"${a}" -> R\\.drawable\\.ic_act_${a}\\n`), a);
    assert.match(links, new RegExp(`"${a}" -> R\\.drawable\\.ic_sc_${a}\\n`), a);
  }
  assert.match(model, /fun shortcutId\(action: String\) = "do_\$action"/);
  assert.match(links, /if \(intent\.flags and Intent\.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0\) return null/,
    'opened again from Recents: not the tap again');
  assert.match(read(`${KT}Phone.kt`), /Links\.ACTION -> Links\.route\(intent\) \?: return null/);
  assert.match(read(`${KT}Phone.kt`), /listOf\("glance", "shortcuts"\)/);
  // the shortcuts' cap is the page's
  assert.match(links, new RegExp(`private const val SHORTCUTS_MAX = ${L.SHORTCUTS_MAX}\\b`));
});

test('Android: three widgets more, each with its setup when placed; the old Start ride shortcut off, with a message', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const w of ['TileWidget', 'TodayWidget', 'QuickWidget']) {
    assert.match(manifest, new RegExp(`android:name="\\.${w}"`), w);
    assert.match(read(`${KT}Glance.kt`), new RegExp(`class ${w} : AppWidgetProvider\\(\\)`), w);
  }
  assert.match(manifest, /android:name="\.WidgetSetup"[\s\S]*?android:theme="@style\/Theme\.Momentum"/, 'a screen, no longer NoDisplay');
  for (const f of ['widget_week', 'widget_tile', 'widget_today', 'widget_quick']) {
    const info = read(`${RES}xml/${f}.xml`);
    assert.match(info, /android:configure="io\.github\.didierduval\.momentum\.WidgetSetup"/, f);
    assert.match(info, /android:widgetFeatures="reconfigurable"/, `${f}: the setup comes when it is placed`);
  }
  const sc = read(`${RES}xml/shortcuts.xml`);
  assert.match(sc, /android:enabled="false"/);
  assert.match(sc, /android:shortcutDisabledMessage="@string\/shortcut_moved"/);
  // every word of a widget on one line: never "Démarre/r"
  for (const f of ['widget_week', 'widget_tile', 'widget_today', 'widget_quick']) {
    const xml = read(`${RES}layout/${f}.xml`);
    for (const m of xml.matchAll(/<(TextView|Button|Chronometer)\b([\s\S]*?)\/>/g)) {
      assert.match(m[2], /android:maxLines="1"/, `${f}: ${/android:id="@\+id\/(\w+)"/.exec(m[2])?.[1]}`);
    }
  }
  // the words fit the widget's width (Glance.kt, Widget.kt): the biggest size that fits, never below 10 sp
  assert.match(read(`${KT}Widget.kt`), /GlanceModel\.fitSp\(15f, 10f,/);
});

test('words: the page\'s and Android\'s, in English, German and French', () => {
  const keys = ['glance.streak', 'glance.streak.none', 'glance.next.none', 'sc.title', 'sc.row', 'sc.lead', 'sc.pin.title',
    'sc.pin.lead', 'sc.pin.no', 'sc.old', 'sc.count', 'sc.count.one', ...L.LINK_ACTIONS.flatMap((a) => [`link.${a}`, `link.${a}.long`])];
  for (const [lang, S] of [['en', EN], ['fr', FR], ['de', DE]]) {
    for (const k of keys) assert.ok(typeof S[k] === 'string' && S[k].trim(), `${lang} ${k}`);
    assert.match(S['sc.lead'], /\{n\}/, `${lang} sc.lead`);
  }
  const names = (folder) => [...read(`${RES}${folder}/strings_glance.xml`).matchAll(/<string name="(\w+)">/g)].map((m) => m[1]);
  assert.deepEqual(names('values-fr'), names('values'));
  assert.deepEqual(names('values-de'), names('values'));
  for (const a of L.LINK_ACTIONS) assert.ok(names('values').includes(`glance_do_${a}`), a);
  for (const id of [...GLANCE_TILES, 'week', 'next', 'challenge', 'streak']) assert.ok(names('values').includes(`glance_${id}`), id);
  // the widgets' buttons say what the app's own buttons say (Android's words only until the page sent its own)
  const en = read(`${RES}values/strings_glance.xml`);
  for (const a of L.LINK_ACTIONS) {
    assert.ok(en.includes(`<string name="glance_do_${a}">${EN[`link.${a}`].replace(/'/g, '\\\'').replace(/’/g, '’')}</string>`), a);
  }
});
