// The 2.1 Settings hub (2.1 H6; PLAN §5, UX_SPEC §5.7, §7.40, §9.26, ARCHITECTURE §10 D39): the nine pages and their
// rows (every row of 1.5 once, at most 11 a page), the aliases and deep links kept forever, the parents and the tab,
// the summary lines, the new rows (Height, Strength days, Pedalling beat, the Strength page), the controls moved to
// js/ui/controls.js, the copy of the H6 block word for word in UX §9.26; then the view itself, mounted on a small fake
// DOM: the hub, each page, the aliases, the deep links' sheets, Back's focus. The two 2.1 hooks the hub asks (H7's
// strengthGoalShown, H5's equipmentRowValue and openEquipmentSheet) are injected, so no test depends on their answer.
// Run: node --test tests/settings-hub.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../js/ui/views/settings.js';
import * as C from '../js/ui/controls.js';
import { STRINGS, t } from '../js/ui/strings.js';
import { LIMITS, OPTIONS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { fmtDayLabel, fmtLoad } from '../js/core/format.js';
import { WORKOUTS_MINE } from '../js/ui/workout-picker.js';
import { workoutOptionSpecs } from '../js/ui/workout-options-sheet.js';

const app = await import('../js/app.js');
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('js/ui/views/settings.js');
const UX = read('docs/UX_SPEC.md');
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 28, 12);

/** The 52 rows of 1.5 (UX §7.40) by their id in PAGE_LISTS; My workouts and Training plan left for the Workouts tab. */
const ROWS_1_5 = Object.freeze({
  you: ['name', 'units', 'weight', 'age', 'sex', 'maxHr', 'restHr', 'hrZones', 'ftp'],
  goals: ['weekly', 'reminders', 'myWorkouts', 'trainingPlan'],
  riding: ['autoStart', 'autoPause', 'autoLap', 'layout', 'numberSize', 'fullscreen', 'keepAwake', 'autoLock'],
  alerts: ['alertTime', 'alertDistance', 'alertWith', 'notify', 'alertTry'],
  sound: ['sounds', 'haptics', 'voice', 'voiceEvery', 'test'],
  bike: ['bike', 'levels', 'power', 'calibration', 'speed', 'kcal', 'demo', 'diagnostics'],
  strap: ['strap'],
  data: ['backup', 'restore', 'storage', 'recalc', 'demoDelete', 'deleteAll'],
  app: ['theme', 'zoneColors', 'install', 'version', 'notListed', 'about'],
});
const MOVED_TO_WORKOUTS = Object.freeze(['myWorkouts', 'trainingPlan']);
const NEW_IN_2_1 = Object.freeze(['height', 'strengthDays', 'beat', 'restSet', 'prepSec', 'autoNext', 'repSets',
  'weightStep', 'figures', 'equipment']);
const PAGE_TITLES = Object.freeze(['Account', 'Profile', 'Goals', 'Bike rides', 'Strength', 'General', 'Appearance',
  'Sound, voice & alerts', 'Bike & heart-rate strap', 'Backup & data', 'Walkthrough', 'Help & about']);   // 3.7 Appearance; 3.10 Account; 4.10 Walkthrough
/** 3.10: a signed-in account for the view (ctx.cloud), so Settings › Account shows all its rows (4.14: five, no consent asked here). */
const signedInCloud = (calls = []) => ({
  auth: { user: () => ({ id: 'u1', email: 'sam@example.com' }), signOut: async () => { calls.push('signOut'); },
    deleteAccount: async () => { calls.push('deleteAccount'); } },
  sync: { status: () => ({ state: 'idle', lastAt: NOW - 60_000, error: null, user: { id: 'u1', email: 'sam@example.com' } }),
    now: async () => { calls.push('now'); }, forgetAccount: async () => { calls.push('forgetAccount'); } },
  config: {}, ready: true,
});

// ---- pages and rows -------------------------------------------------------------------------------------------------

test('twelve pages in the hub\'s order, each with its key, icon (in the sprite) and title', () => {
  assert.deepEqual(S.PAGE_KEYS, ['account', 'profile', 'goals', 'ride', 'strength', 'general', 'appearance', 'sound',
    'devices', 'data', 'tour', 'about']);   // 3.7 Appearance, after General; 3.10 Account, first; 4.10 Walkthrough
  assert.deepEqual(S.HUB_PAGES.map((p) => p.icon),
    ['cloud', 'user', 'target', 'bike', 'dumbbell', 'globe', 'palette', 'volume', 'bluetooth', 'download', 'help', 'info']);
  const index = read('index.html');
  for (const { key, icon } of S.HUB_PAGES) {
    assert.match(index, new RegExp(`<symbol id="i-${icon}"`), `i-${icon} in the sprite`);
    assert.equal(typeof STRINGS[`set.group.${key}`], 'string', `set.group.${key}`);
  }
  assert.deepEqual(S.PAGE_KEYS.map((k) => t(`set.group.${k}`)), PAGE_TITLES);
  assert.ok(Object.isFrozen(S.HUB_PAGES) && Object.isFrozen(S.PAGE_KEYS));
});

// PLAN §5's table less Rest between exercises, which changed nothing (2.1 fix C-settings)
test('at most 11 rows a page, 87 in all, no row twice (5 · 8 · 4 · 10 · 9 · 10 · 3 · 11 · 11 · 6 · 5 · 5)', () => {
  assert.deepEqual(S.PAGE_KEYS.map((p) => S.pageRows(p).length), [5, 8, 4, 10, 9, 10, 3, 11, 11, 6, 5, 5]);
  const all = S.PAGE_KEYS.flatMap((p) => S.pageRows(p));
  assert.equal(all.length, 87);   // General › Reminders (docs/reminders.md); 4.16: the app's General › Shortcuts; the Android app's General › Health Connect (§11.7); 2.2: General › Language; 2.3.1: I use an exercise bike, What's new; 2.10.2 Share;
  // 2.11.0 Heart-rate alert; 3.2 General › Activities; 3.4 Strength › Switch sides; 3.6 Strength › − and + buttons;
  // 3.7 Appearance › Accent colour; 3.10 the Account page (Sign in, Sync, Sign out, Delete account); 3.15 (D58) Bike
  // rides › Floating numbers, General › Notification numbers and the app's Home-screen widget; 4.3 (D66) the app's
  // General › Also share; 4.9 (D72) Goals › Set up my goals; 4.10 (D74) the Walkthrough page; 4.14 (D78) Account › Health
  // data on the server; 4.16 the app's General › Shortcuts
  assert.equal(new Set(all).size, all.length, 'a row lives on one page, once');
  for (const p of S.PAGE_KEYS) assert.ok(S.pageRows(p).length <= S.MAX_PAGE_ROWS, p);
  assert.equal(S.MAX_PAGE_ROWS, 11);
  assert.deepEqual(S.pageRows('nope'), []);
  assert.deepEqual(S.pageRows('constructor'), []);
  // sub-headings: Sound's alert rows, the strap
  assert.deepEqual(S.PAGE_LISTS.sound.map(([h]) => h), [null, 'set.group.alerts']);
  assert.deepEqual(S.PAGE_LISTS.devices.map(([h]) => h), [null, 'set.group.strap']);
  assert.equal(t('set.group.alerts'), 'Ride alerts');   // 2.11.0: the heart-rate alert is no interval
  assert.equal(t('set.group.strap'), 'Heart-rate strap');
});

test('every row of 1.5 is on exactly one page, except My workouts and Training plan (the Workouts tab)', () => {
  const rows15 = Object.values(ROWS_1_5).flat();
  assert.equal(rows15.length, 52, 'the 52 rows of 1.5');
  const placed = S.PAGE_KEYS.flatMap((p) => S.pageRows(p));
  for (const id of rows15) {
    const n = placed.filter((x) => x === id).length;
    assert.equal(n, MOVED_TO_WORKOUTS.includes(id) ? 0 : 1, id);
  }
  const added = placed.filter((id) => !rows15.includes(id));
  assert.deepEqual(added.sort(), [...NEW_IN_2_1, 'language', 'useBike', 'releases', 'shareApp', 'alertHr', 'activities',
    'switchSec', 'adjustSec', 'accent', 'account', 'consent', 'syncNow', 'signOut', 'deleteAccount', 'health', 'float', 'notices',
    'widget', 'healthMore', 'setup', 'tourWhole', 'tourFirst', 'tourFull', 'tourButton', 'tourHint', 'allReminders', 'shortcuts'].sort(),
    '2.1 adds Height, Strength days, Pedalling beat, the Strength page; 2.2 the Language row; 2.3.1 two rows; 2.10.2 one; '
    + '2.11.0 one; 3.2 one (General › Activities); 3.4 one (Strength › Switch sides); 3.6 one (− and + buttons); '
    + '3.7 one (Appearance › Accent colour); 3.10 four (the Account page); the Android app one (General › Health Connect); '
    + '3.15 three (Floating numbers, Notification numbers, the app\'s Home-screen widget); 4.3 one (the app\'s Also share); '
    + '4.9 one (Goals › Set up my goals); 4.10 five (the Walkthrough page); 4.14 one (Account › Health data on the server); '
    + 'General › Reminders (docs/reminders.md); 4.16 one (the app\'s General › Shortcuts)');
  assert.equal(placed.length, 52 - MOVED_TO_WORKOUTS.length + NEW_IN_2_1.length + 27);
});

test('a row lives on the page of the activity it is about (PLAN §5)', () => {
  const pageOfRow = (id) => S.PAGE_KEYS.find((p) => S.pageRows(p).includes(id));
  const expect = {
    ftp: 'ride', keepAwake: 'ride', beat: 'ride', fullscreen: 'general', units: 'general', theme: 'appearance',
    zoneColors: 'appearance', accent: 'appearance', figures: 'strength', equipment: 'strength', notListed: 'devices', strap: 'devices',
    height: 'profile', strengthDays: 'goals', reminders: 'goals', install: 'about', version: 'about',
  };
  for (const [id, page] of Object.entries(expect)) assert.equal(pageOfRow(id), page, id);
  // order inside pages: a test right after what it tests, a conditional row under its switch, destructive rows last
  const sound = S.pageRows('sound');
  assert.equal(sound.indexOf('voiceEvery'), sound.indexOf('voice') + 1);
  assert.equal(sound.indexOf('test'), sound.indexOf('voiceEvery') + 1);
  assert.equal(sound.indexOf('alertTry'), sound.indexOf('alertWith') + 1);
  assert.deepEqual(S.pageRows('data').slice(-2), ['demoDelete', 'deleteAll']);
  assert.deepEqual(S.pageRows('strength'), ['restSet', 'prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets',
    'weightStep', 'figures', 'equipment']);   // 3.4 Switch sides after Get ready, as in the Workout options sheet; 3.6
  // − and + buttons after it
  assert.deepEqual(S.pageRows('ride').slice(-2), ['beat', 'keepAwake'], 'Keep screen on moved to Bike rides, last');
});

// ---- routes, aliases, deep links ------------------------------------------------------------------------------------

test('settingsRoute: a page\'s key, the 1.x aliases, the open sheets, ?open=workouts → Workouts; anything else → hub', () => {
  for (const p of S.PAGE_KEYS) assert.deepEqual(S.settingsRoute({ section: p }), { page: p, open: null, redirect: null });
  const aliases = { you: 'profile', riding: 'ride', alerts: 'sound', bike: 'devices', strap: 'devices', app: 'general' };
  assert.deepEqual(S.SECTION_ALIASES, aliases);
  for (const [alias, page] of Object.entries(aliases)) {
    assert.deepEqual(S.settingsRoute({ section: alias }), { page, open: null, redirect: null }, alias);
  }
  for (const [open, page] of Object.entries({ ftp: 'ride', weight: 'profile', age: 'profile', weekly: 'goals' })) {
    assert.deepEqual(S.settingsRoute({ open }), { page, open, redirect: null }, open);
  }
  assert.deepEqual(S.settingsRoute({ open: 'ftp', section: 'you' }), { page: 'profile', open: 'ftp', redirect: null },
    'both given: the section\'s page, the sheet over it');
  assert.deepEqual(S.settingsRoute({ open: 'workouts' }), { page: null, open: null, redirect: WORKOUTS_MINE });
  assert.equal(WORKOUTS_MINE, '#/workouts?section=mine');
  for (const q of [{}, null, undefined, 'x', { section: 'nope' }, { section: 'constructor' }, { section: '__proto__' },
    { section: 'toString' }, { open: 'constructor' }, { open: 'nope' }, { section: 5 }, { section: '' }]) {
    assert.deepEqual(S.settingsRoute(q), { page: null, open: null, redirect: null }, JSON.stringify(q) ?? String(q));
  }
  assert.equal(S.pageOf('riding'), 'ride');
  assert.equal(S.pageOf(null), null);
  assert.equal(S.pageHash('devices'), '#/settings?section=devices');
});

test('app.js: every page and alias parses to #/settings, goes back to the hub, no tab (4.0); diagnostics → devices', () => {
  const p = app.parseRoute;
  for (const key of [...S.PAGE_KEYS, ...Object.keys(S.SECTION_ALIASES)]) {
    const r = p(S.pageHash(key));
    assert.equal(r.route, 'settings', key);
    assert.equal(app.parentHash(r), '#/settings', key);
    assert.equal(app.tabFor(r.route), null, key);
    assert.equal(app.routeHash(r), S.pageHash(key));
  }
  for (const open of ['ftp', 'weight', 'age', 'weekly', 'workouts']) {
    assert.equal(app.parentHash(p(`#/settings?open=${open}`)), '#/settings', open);
  }
  assert.equal(app.parentHash(p('#/diagnostics')), S.pageHash('devices'));
});

test('the code\'s links into Settings still land on a page (sheets.js, detail.js)', () => {
  const links = new Set();
  for (const f of ['js/ui/sheets.js', 'js/ui/views/detail.js', 'js/app.js', 'js/ui/views/ride-home.js']) {
    for (const m of read(f).matchAll(/#\/settings\?([a-z]+=[a-z]+)/g)) links.add(m[1]);
  }
  assert.ok(links.size >= 2, [...links].join(' '));
  for (const link of links) {
    const [k, v] = link.split('=');
    const r = S.settingsRoute({ [k]: v });
    assert.ok(r.page || r.redirect, `?${link} opens a page`);
  }
});

// ---- the 2.1 hooks, injected ----------------------------------------------------------------------------------------

test('strengthDaysRowShown: H7\'s rule asked as if the goal were on (so Off stays reachable); both answers', () => {
  const asked = [];
  const yes = (records, goal) => { asked.push(goal); return true; };
  const no = () => false;
  assert.equal(S.strengthDaysRowShown([{ kind: 'strength' }], { goalShown: yes }), true);
  assert.deepEqual(asked, [1], 'asked with a goal of 1, never the saved 0');
  assert.equal(S.strengthDaysRowShown([{ kind: 'strength' }], { goalShown: no }), false);
  assert.equal(S.strengthDaysRowShown(null, { goalShown: yes }), false, 'records not loaded yet: hidden');
  assert.equal(S.strengthDaysRowShown([], { goalShown: () => 'yes' }), false, 'only a true counts');
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(S.strengthDaysRowShown([], { goalShown: () => { throw new Error('x'); } }), false);
  } finally {
    console.error = err;
  }
  assert.equal(typeof S.strengthDaysRowShown([]), 'boolean', 'the real (or stub) rule by default');
  assert.equal(S.strengthDaysText(0), 'Off');
  assert.equal(S.strengthDaysText(1), '1 day');
  assert.equal(S.strengthDaysText(4), '4 days');
  assert.deepEqual(Object.keys(S.HUB_DEPS).sort(), ['equipmentRowValue', 'openEquipmentSheet', 'strengthGoalShown']);
});

// ---- the summary lines ----------------------------------------------------------------------------------------------

test('hubSummaries: each page\'s most telling values; the hooks injected, both answers', () => {
  const settings = mergeSettings({ profile: { name: 'Sam', weightKg: 78, birthYear: 1981 }, goals: { strengthDays: 3 },
    data: { lastBackupAt: NOW - 3 * DAY } }, { nowYear: 2026 });
  const base = { settings, records: [], equipment: null, bike: { name: 'Toputure TEB6', status: 'Not connected' },
    version: '2.1.0', now: NOW, nowYear: 2026 };
  const on = { strengthGoalShown: () => true, equipmentRowValue: () => '3 bands · 4 dumbbells' };
  const off = { strengthGoalShown: () => false, equipmentRowValue: () => '' };
  const a = S.hubSummaries(base, on);
  assert.deepEqual(Object.keys(a), S.PAGE_KEYS);
  assert.equal(a.profile.text, 'Sam · 78 kg · 45 years');
  assert.equal(a.goals.text, '150 min a week · 3 strength days');
  assert.equal(a.ride.text, `FTP ${S.ftpValueText(settings.profile)}`);
  assert.match(a.ride.text, /^FTP \d+ W · provisional$/);
  assert.equal(a.strength.text, 'Rest 1:00 · 3 bands · 4 dumbbells');
  assert.equal(a.general.text, 'Metric · English');   // 3.7: units · language
  assert.equal(a.appearance.text, 'Dark · Sunset');   // 3.7: theme · accent
  assert.equal(a.sound.text, 'Sounds on · voice off');
  assert.equal(a.devices.text, 'Toputure TEB6 · Not connected');
  assert.equal(a.data.text, `Last backup: ${fmtDayLabel(NOW - 3 * DAY, NOW)}`);
  assert.equal(a.about.text, '2.1.0 · Up to date');
  assert.ok(Object.values(a).every((s) => s.warn === false));
  const b = S.hubSummaries(base, off);
  assert.equal(b.goals.text, '150 min a week', 'no strength days while the goal does not show');
  assert.equal(b.strength.text, 'Rest 1:00', 'no equipment line, no part');
  // more variants: imperial, light, voice, no name, no age, one day, an update, no bike
  const s2 = patchSettings(settings, { units: 'imperial', display: { theme: 'light' }, feedback: { sounds: false, voice: true },
    profile: { name: '', birthYear: null }, goals: { strengthDays: 1 }, strength: { restSetSec: 45, restMoveSec: 0 } });
  const c = S.hubSummaries({ ...base, settings: s2, bike: { name: null, status: 'No bike yet' }, updateReady: true }, on);
  assert.equal(c.profile.text, '172 lb');
  assert.equal(c.goals.text, '150 min a week · 1 strength day');
  assert.equal(c.strength.text, 'Rest 0:45 · 3 bands · 4 dumbbells', 'the kept restMoveSec (0) is not said');
  assert.equal(c.general.text, 'Imperial · English');
  assert.equal(c.appearance.text, 'Light · Sunset');
  const french = S.hubSummaries({ ...base, settings: patchSettings(settings, { language: 'fr', display: { accent: 'mint' } }) },
    on);
  assert.deepEqual([french.general.text, french.appearance.text], ['Metric · Français', 'Dark · Mint']);
  assert.equal(c.sound.text, 'Sounds off · voice on');
  assert.equal(c.devices.text, 'No bike yet');
  assert.equal(c.about.text, '2.1.0 · Update ready');
  // the records not loaded yet: no strength days asked, no backup due
  let asked = 0;
  const d = S.hubSummaries({ ...base, records: null }, { ...on, strengthGoalShown: () => { asked += 1; return true; } });
  assert.equal(asked, 0);
  assert.equal(d.goals.text, '150 min a week');
  assert.equal(S.hubSummaries({ settings: null }, off).profile.text, '75 kg', 'defaults when nothing is known');
});

test('hubSummaries: a due backup turns Backup & data\'s line into a warning (the reminder\'s rule, "Later" too)', () => {
  const rides = [1, 2, 3].map((i) => ({ id: `r${i}`, startedAt: NOW - i * DAY, summary: { movingSec: 1800 } }));
  const never = mergeSettings({});
  const due = S.hubSummaries({ settings: never, records: rides, now: NOW }, { strengthGoalShown: () => false });
  assert.deepEqual(due.data, { text: 'Backup due', warn: true });
  const old = mergeSettings({ data: { lastBackupAt: NOW - 40 * DAY } });
  const r40 = [...rides, { id: 'r0', startedAt: NOW - 39 * DAY }];
  const dueOld = S.hubSummaries({ settings: old, records: r40, now: NOW }, {});
  assert.equal(dueOld.data.text, `Backup due · last one ${fmtDayLabel(NOW - 40 * DAY, NOW)}`);
  assert.equal(dueOld.data.warn, true);
  const later = S.hubSummaries({ settings: never, records: rides, now: NOW, laterAt: NOW - DAY }, {});
  assert.deepEqual(later.data, { text: 'Last backup: never', warn: false }, '"Later" puts the warning off too');
  const riding = S.hubSummaries({ settings: never, records: rides, now: NOW, rideActive: true }, {});
  assert.equal(riding.data.warn, false, 'never during a ride');
  const two = S.hubSummaries({ settings: never, records: rides.slice(0, 2), now: NOW }, {});
  assert.equal(two.data.warn, false, 'fewer than 3 activities: not due');
  // 2.1 check: until the reminder's "Later" is read (dueReady false) the line waits, so it never flashes a warning
  const waiting = S.hubSummaries({ settings: never, records: rides, now: NOW, dueReady: false }, {});
  assert.deepEqual(waiting.data, { text: 'Last backup: never', warn: false }, '"Later" not read yet: no warning');
  assert.equal(S.hubSummaries({ settings: never, records: rides, now: NOW, dueReady: true }, {}).data.warn, true);
});

// ---- the new rows' values -------------------------------------------------------------------------------------------

test('Height: whole cm (120–230) or inches (48–90), back to cm inside LIMITS', () => {
  assert.deepEqual(S.heightView(175), { value: 175, unit: 'cm', min: 120, max: 230, step: 1, decimals: 0 });
  assert.deepEqual(S.heightView(175, 'imperial'), { value: 69, unit: 'in', min: 48, max: 90, step: 1, decimals: 0 });
  assert.equal(S.heightText(177.8), '178 cm');
  assert.equal(S.heightText(177.8, 'imperial'), '5 ft 10 in');   // D54: feet and inches
  assert.equal(S.heightFromView(70, 'imperial'), 177.8);
  assert.equal(S.heightFromView(181, 'metric'), 181);
  assert.equal(S.heightFromView(null), null);
  for (const v of [48, 90]) {
    const cm = S.heightFromView(v, 'imperial');
    assert.ok(cm >= LIMITS.heightCm.min && cm <= LIMITS.heightCm.max, `${v} in = ${cm} cm`);
    assert.equal(mergeSettings({ profile: { heightCm: cm } }).profile.heightCm, cm, 'kept by mergeSettings');
  }
  assert.equal(S.heightView(null).value, 175, 'the default when unknown');
});

test('Weight steps: 0.5 · 1 · 2.5 kg, in imperial 1 · 2.5 · 5 lb, always through fmtLoad', () => {
  assert.deepEqual(OPTIONS.weightStep.map((kg) => S.weightStepLabel(kg)), ['0.5 kg', '1 kg', '2.5 kg']);
  assert.deepEqual(OPTIONS.weightStep.map((kg) => S.weightStepLabel(kg, 'imperial')), ['1 lb', '2.5 lb', '5 lb']);
  assert.equal(S.weightStepLabel(2, 'imperial'), fmtLoad(2, 'imperial'), 'an unknown step: its own weight');
  assert.doesNotMatch(SRC.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''), /['"`][^'"`\n]*\d\s?(kg|lb)\b/,
    'no literal load in a template');
});

test('backupCountsText: the records said by kind (rides, then workouts)', () => {
  const ride = { startedAt: 1 };
  const lift = { kind: 'strength', startedAt: 2 };
  assert.equal(S.backupCountsText([ride, ride, lift]), '2 rides · 1 workout');
  assert.equal(S.backupCountsText([ride]), '1 ride');
  assert.equal(S.backupCountsText([lift, { kind: 'cardio' }, { kind: 'rowing' }]), '3 workouts');
  assert.equal(S.backupCountsText([]), '');
  assert.equal(S.backupCountsText(null), '');
});

// ---- js/ui/controls.js ----------------------------------------------------------------------------------------------

test('controls.js holds the form controls; views/settings.js re-exports the 13 under the same names', () => {
  const names = ['uid', 'fieldError', 'numStepper', 'segControl', 'switchControl', 'choiceGroup', 'numberField',
    'debounced', 'stepValue', 'snapValue', 'stepperText', 'rangeMessageKey', 'parseNumberText'];
  for (const n of names) {
    assert.equal(typeof C[n], 'function', `controls.${n}`);
    assert.equal(S[n], C[n], `views/settings.js re-exports ${n}`);
  }
  const src = read('js/ui/controls.js');
  assert.doesNotMatch(src, /from '\.\/views\/settings\.js'/, 'controls.js no longer imports the view');
  assert.doesNotMatch(src, /S0 STUB/);
  assert.doesNotMatch(SRC, /^export function (numStepper|segControl|switchControl|choiceGroup|numberField)\b/m,
    'the code lives in one place');
  // diagnostics keeps its import from the view
  assert.match(read('js/ui/views/diagnostics.js'), /import \{ switchControl, downloadText, formatBytes \} from '\.\/settings\.js';/);
});

test('parseClockText: m:ss or seconds, clamped like parseNumberText (the rest steppers)', () => {
  const lim = { min: 0, max: 300 };
  assert.deepEqual(C.parseClockText('1:30', lim), { value: 90, raw: 90, message: null });
  assert.deepEqual(C.parseClockText(' 0:05 ', lim), { value: 5, raw: 5, message: null });
  assert.deepEqual(C.parseClockText('90', lim), { value: 90, raw: 90, message: null });
  assert.deepEqual(C.parseClockText('6:00', lim), { value: 300, raw: 360, message: 'valid.high' });
  assert.deepEqual(C.parseClockText('45,4', lim), { value: 45, raw: 45, message: null });
  for (const bad of ['', '1:75', 'abc', '1:2', '-5', null, ':30', '1:30:00']) {
    assert.deepEqual(C.parseClockText(bad, lim), { value: null, raw: null, message: null }, String(bad));
  }
});

// ---- copy -----------------------------------------------------------------------------------------------------------

test('the H6 block holds exactly the keys of UX §9.26, word for word; every key the hub needs exists', () => {
  const en = read('js/i18n/en.js');
  const block = en.slice(en.indexOf('// ── 2.1 · H6 Settings hub (UX §9.26) ──'), en.indexOf('// ── end 2.1 · H6 ──'));
  const mine = [...block.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  assert.ok(mine.length >= 45, `${mine.length} keys`);
  const s926 = UX.slice(UX.indexOf('\n### 9.26 '), UX.indexOf('\n### 9.27 '));
  const rows = s926.split('\n').filter((l) => /^\| `/.test(l));
  const listed = [];
  for (const row of rows) {
    const [keyCell, text] = row.slice(1, row.lastIndexOf('|')).split('|').map((c) => c.trim());
    const ks = [];
    for (const m of keyCell.matchAll(/`([^`]+)`/g)) ks.push(m[1].startsWith('.') ? ks.at(-1).replace(/\.[^.]+$/, '') + m[1] : m[1]);
    const texts = text.split(' / ');
    assert.equal(texts.length, ks.length, row);
    ks.forEach((k, i) => {
      assert.equal(STRINGS[k], texts[i], `${k} word for word`);
      listed.push(k);
    });
  }
  assert.deepEqual([...listed].sort(), [...mine].sort(), 'UX §9.26 lists the block, no more, no less');
  for (const k of ['set.group.goals', 'set.group.sound', 'set.group.data', 'set.group.alerts', 'set.group.strap']) {
    assert.equal(typeof STRINGS[k], 'string', k);
  }
  for (const [k, v] of Object.entries({ 'set.group.sound': 'Sound, voice & alerts', 'set.group.data': 'Backup & data',
    'set.group.alerts': 'Ride alerts', 'set.app.help': 'Bike not listed?',
    'set.riding.keepAwake.help': 'Keeps the screen awake while the bike is connected or a ride runs. Workouts always keep it on.',
    'set.privacy': 'No account needed. Your data stays on this phone unless you sync it, share it or use the AI.',
    'set.app.about.help': 'No account needed. Your data stays on this phone unless you sync it, share it or use the AI.',
    'laps.autoNote': 'Auto lap: every {every} · change in Settings › Bike rides',
    'persist.toast': 'Rides are stored on this phone. Back them up in Settings › Backup & data.',
    'run.persist.toast': 'Workouts are stored on this phone. Back them up in Settings › Backup & data.' })) {
    assert.equal(STRINGS[k], v, `${k}: the 2.1 text (PLAN §4.13)`);
  }
  assert.match(STRINGS['set.alerts.with.help'], /under Sound, voice & alerts\.$/);
  // PLAN §4.13: a line citing WHO says only what WHO says
  assert.equal(STRINGS['set.goals.strengthDays.help'],
    'Days with at least 3 sets of strength exercises. WHO advises strength exercises on 2 or more days a week.');
  for (const old of ['set.group.you', 'set.group.riding', 'set.group.bike', 'set.group.app']) {
    assert.equal(STRINGS[old], undefined, `${old}: the 1.x group title has no page any more`);
  }
  // every literal key of the view exists (review-shell's ux-22 scans it too) and every template key it builds
  for (const m of SRC.matchAll(/\bt\(\s*'([A-Za-z0-9_.-]+)'/g)) assert.equal(typeof STRINGS[m[1]], 'string', m[1]);
  for (const p of S.PAGE_KEYS) assert.equal(typeof STRINGS[`set.group.${p}`], 'string', p);
});

test('UX §5.7: its table holds the twelve pages in order, each with as many rows as the page (the code)', () => {
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n#### 5.7.1 '));
  const counts = [];
  for (const line of s57.split('\n')) {
    if (!line.startsWith('|') || /^\|[\s|:-]+\|$/.test(line) || /^\| Group \|/.test(line)) continue;
    const group = line.slice(1).split('|')[0].trim();
    if (group) counts.push([group, 0]);
    counts.at(-1)[1] += 1;
  }
  assert.deepEqual(counts.map(([g]) => g), PAGE_TITLES);
  assert.deepEqual(counts.map(([, n]) => n), S.PAGE_KEYS.map((p) => S.pageRows(p).length));
  assert.match(s57, /Training plan \(§7\.26\)\s+Workouts › Plans/, 'and where My workouts and Training plan went');
  assert.match(UX, /\n#### 5\.7\.2 Workout reminders \(`\.sheet--remind`/, 'the reminders subsection stays');
  const s740 = UX.slice(UX.indexOf('\n### 7.40 '), UX.indexOf('\n## 8. '));
  const mapped = s740.split('\n').filter((l) => /^\| [A-Z][^|]* › /.test(l)).flatMap((l) => l.split('| |'));
  assert.equal(mapped.length, 52, 'UX §7.40 maps the 52 rows of 1.5');
});

// ---- the view on a small fake DOM -----------------------------------------------------------------------------------

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }

  set textContent(v) { this.data = String(v); }

  remove() { this.parentNode?._drop(this); }
}

class FakeEl {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.connected = false;
    this.style = { setProperty() {} };
    const cls = new Set();
    this.cls = cls;
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c), toggle: (c, on = !cls.has(c)) => { if (on) cls.add(c); else cls.delete(c); return on; },
    };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'class') for (const c of String(v).split(/\s+/).filter(Boolean)) this.cls.add(c);
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  hasAttribute(k) { return this.attrs.has(k); }

  removeAttribute(k) { this.attrs.delete(k); }

  get id() { return this.getAttribute('id') ?? ''; }

  get hidden() { return this.attrs.has('hidden'); }

  set hidden(v) { if (v) this.attrs.set('hidden', ''); else this.attrs.delete('hidden'); }

  get disabled() { return this.attrs.has('disabled'); }

  set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }

  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }

  get isConnected() {
    for (let n = this; n; n = n.parentNode) if (n.connected) return true;
    return false;
  }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = v === '' ? [] : [new FakeText(v)];
    for (const c of this.childNodes) c.parentNode = this;
  }

  get firstChild() { return this.childNodes[0] ?? null; }

  get lastChild() { return this.childNodes.at(-1) ?? null; }

  _drop(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
  }

  _insert(i, nodes) {
    const list = nodes.map((n) => (typeof n === 'string' ? new FakeText(n) : n));
    for (const n of list) n.parentNode?._drop(n);
    this.childNodes.splice(i, 0, ...list);
    for (const n of list) n.parentNode = this;
  }

  appendChild(n) { this._insert(this.childNodes.length, [n]); return n; }

  append(...nodes) { this._insert(this.childNodes.length, nodes); }

  prepend(...nodes) { this._insert(0, nodes); }

  before(...nodes) { const p = this.parentNode; p._insert(p.childNodes.indexOf(this), nodes); }

  after(...nodes) { const p = this.parentNode; p._insert(p.childNodes.indexOf(this) + 1, nodes); }

  replaceWith(n) { const p = this.parentNode; const i = p.childNodes.indexOf(this); p._drop(this); p._insert(i, [n]); }

  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this._insert(0, nodes);
  }

  remove() { this.parentNode?._drop(this); }

  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }

  _all() {
    const out = [];
    for (const c of this.childNodes) if (c.nodeType === 1) out.push(c, ...c._all());
    return out;
  }

  _match(sel) {
    if (sel.startsWith('.')) return sel.slice(1).split('.').every((c) => this.cls.has(c));
    return this.tagName === sel.toUpperCase();
  }

  querySelectorAll(sel) {
    const scoped = /^:scope > (.+)$/.exec(sel);
    if (scoped) return this.childNodes.filter((c) => c.nodeType === 1 && c._match(scoped[1]));
    return this._all().filter((e) => e._match(sel));
  }

  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }

  closest(sel) {
    for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n._match(sel)) return n;
    return null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  dispatch(type) {
    const ev = { type, target: this, isPrimary: true, preventDefault() {}, stopPropagation() {} };
    for (let n = this; n; n = n.parentNode) {
      ev.currentTarget = n;
      for (const fn of [...(n.listeners?.get(type) ?? [])]) fn(ev);
    }
  }

  click() { if (!this.disabled) this.dispatch('click'); }

  focus() { globalThis.document.activeElement = this; }

  scrollTo() {}

  scrollIntoView() {}
}

function emitter() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, payload) { for (const fn of [...(map.get(type) ?? [])]) fn(payload); },
    count: () => [...map.values()].reduce((n, s) => n + s.size, 0),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

/** Mount the view on the fake DOM: { root, ctx, sheets, gone, saves, deps calls, rows(), unmount }. */
async function mount(query, { settings = {}, records = [], deps = {}, library = null, kv = null, cloud = undefined, phone = null } = {}) {
  const doc = { createElement: (tag) => new FakeEl(tag), createElementNS: (ns, tag) => new FakeEl(tag),
    createTextNode: (s) => new FakeText(s), activeElement: null, body: new FakeEl('body') };
  globalThis.document = doc;
  const root = new FakeEl('main');
  root.connected = true;
  const sheets = [];
  const gone = [];
  const saves = [];
  const events = emitter();
  const ctx = {
    settings: mergeSettings({ onboarded: true, ...settings }),
    saveSettings(patch) {
      saves.push(patch);
      this.settings = patchSettings(this.settings, patch);
      events.emit('settings');
      return Promise.resolve(this.settings);
    },
    ui: {
      sheet: (content, opts) => {
        const entry = { content, opts, closed: null };
        sheets.push(entry);
        return (reason = 'close') => { if (!entry.closed) { entry.closed = reason; opts?.onClose?.(reason); } };
      },
      toast: () => {}, banner: () => () => {}, confirm: async () => false,
    },
    router: { go: (hash, opts) => gone.push([hash, opts ?? null]), back: () => gone.push(['back', null]) },
    db: { rides: { list: async () => records }, estimate: async () => ({ usage: 1_200_000, persisted: false }),
      kv: kv ?? { get: async () => null, set: async () => {} } },
    events, library: library ? { get: () => library } : null, bike: null, hrm: null, recorder: { state: 'idle' },
    version: '2.1.0', update: null, cloud, phone,
  };
  S.default.mount(root, ctx, { id: null, query }, deps);
  await tick();
  const rows = () => root.querySelectorAll('.list-row').filter((r) => !r.hidden && r.dataset.row !== undefined);
  return { root, ctx, sheets, gone, saves, events, rows, title: () => (root.querySelector('.topbar__title')
    ?? root.querySelector('.page__title'))?.textContent, unmount: () => S.default.unmount() };
}
const titleOf = (row) => row.querySelector('.list-row__title')?.textContent ?? null;
const rowById = (m, id) => m.root.querySelectorAll('.list-row').find((r) => r.dataset.row === id);

test('view: the hub — twelve rows with their titles and summaries; a tap opens the page', async () => {
  const keep = globalThis.document;
  try {
    const m = await mount({}, { settings: { profile: { name: 'Sam', weightKg: 80 } }, records: [],
      deps: { strengthGoalShown: () => true, equipmentRowValue: () => '2 bands' } });
    assert.equal(m.title(), 'Settings');
    const all = m.root.querySelectorAll('.hub-row');
    assert.equal(titleOf(all[1]), 'Plan');   // 4.11 (D75): under the account, its own page #/plan
    const hub = all.filter((r) => r.dataset.page !== 'plan');
    assert.equal(hub.length, 12);   // 3.7 Appearance; 3.10 Account; 4.10 Walkthrough
    assert.deepEqual(hub.map(titleOf), PAGE_TITLES);
    const sums = hub.map((r) => r.querySelector('.hub-row__sum').textContent);
    assert.equal(sums[0], 'Not signed in');   // 3.10 Account
    assert.match(sums[1], /^Sam · 80 kg/);
    assert.equal(sums[2], '150 min a week · 2 strength days');
    assert.equal(sums[4], 'Rest 1:00 · 2 bands');
    assert.equal(sums[6], 'Dark · Sunset');   // 3.7 Appearance
    assert.equal(sums[10], '? on every page');   // 4.10
    assert.equal(sums[11], '2.1.0 · Up to date');
    hub[8].click();
    assert.deepEqual(m.gone.at(-1), ['#/settings?section=devices', null]);
    m.unmount();
    assert.equal(m.events.count(), 0, 'every listener off when the view goes');
  } finally {
    globalThis.document = keep;
  }
});

test('view: every page shows its rows (≤ 11), each 1.5 row once across the pages, the titles of 1.5 kept', async () => {
  const keep = globalThis.document;
  const seen = [];
  try {
    for (const p of S.PAGE_KEYS) {
      const m = await mount({ section: p }, { records: [{ id: 'd', source: 'sim', startedAt: 1 }],
        settings: { feedback: { voice: true } }, deps: { strengthGoalShown: () => true }, cloud: signedInCloud() });
      assert.equal(m.title(), t(`set.group.${p}`), p);
      const shown = m.rows();
      // a browser has no app-only row (General › Health Connect)
      assert.deepEqual(shown.map((r) => r.dataset.row), S.pageRows(p).filter((id) => !S.APP_ONLY_ROWS.includes(id)),
        `${p}: every row, in order`);
      assert.ok(shown.length <= 11, p);
      seen.push(...shown.map(titleOf));
      m.unmount();
    }
    assert.equal(new Set(seen).size, seen.length, 'no title twice');
    for (const title of ['Name', 'Units', 'Weight', 'Date of birth', 'Sex',   // D54: Age → Date of birth 'Max heart rate', 'Resting heart rate', 'Heart-rate zones',
      'FTP', 'Weekly goal', 'Workout reminders', 'Start automatically when I pedal', 'Pause automatically when I stop',
      'Auto lap', 'Ride screen', 'Number size', 'Full screen', 'Keep screen on', 'Lock the screen while riding',
      'Time alert', 'Distance alert', 'Alert with', 'Phone notification', 'Try the alert', 'Sounds', 'Vibration',
      'Spoken updates', 'Speak every', 'Play a test', 'Your bike', 'Knob levels', 'Power', 'Power calibration', 'Speed',
      'Calories from', 'Demo bike', 'Diagnostics', 'Add a strap', 'Back up everything', 'Restore a backup', 'Storage',
      'Recalculate all rides', 'Delete demo rides', 'Delete all data', 'Theme', 'Zone colours', 'Install Momentum',
      'Version', 'Bike not listed?', 'About & privacy']) {
      assert.equal(seen.filter((x) => x === title).length, 1, title);
    }
    assert.ok(!seen.includes('My workouts') && !seen.includes('Training plan'), 'the two rows that moved are gone');
    for (const title of ['Height', 'Strength days a week', 'Pedalling beat', 'Rest between sets',
      ...['prepSec', 'autoNext', 'repSets', 'figures'].map((id) => workoutOptionSpecs(mergeSettings({})).find((s) => s.id === id).title),
      'Weight steps', 'My equipment']) {
      assert.ok(seen.includes(title), title);
    }
    assert.ok(!seen.includes('Rest between exercises'), 'no row that changes nothing (2.1 fix C-settings)');
  } finally {
    globalThis.document = keep;
  }
});

test('view: General in the Android app — what Health Connect gets, and what it could get too (4.3, D66)', async () => {
  const keep = globalThis.document;
  try {
    const asks = ['sessions', 'weightWrite', 'heightWrite', 'waterWrite', 'foodWrite'];
    const asked = [];
    const health = { status: { available: 'ready', on: true, granted: asks.slice(0, 3), asks }, check: async () => health.status,
      toggle: async (on) => { asked.push(on); return health.status; } };
    const m = await mount({ section: 'general' }, { phone: { health } });
    const subOf = (id) => rowById(m, id).querySelector('.list-row__sub');
    assert.deepEqual(m.rows().map((r) => r.dataset.row).slice(-2), ['health', 'healthMore']);
    assert.equal(subOf('health').textContent, 'Shared with Health Connect: rides and workouts, weight, height.');
    assert.equal(titleOf(rowById(m, 'healthMore')), 'Also share: water, food');
    assert.equal(subOf('healthMore').textContent, t('health.more.sub'));
    rowById(m, 'healthMore').click();
    assert.equal(rowById(m, 'healthMore').disabled, true, 'while Android asks');
    await tick();
    assert.deepEqual(asked, [true]);
    assert.equal(subOf('healthMore').textContent, t('health.blocked'), 'not allowed: where Android keeps it');
    assert.ok(subOf('healthMore').classList.contains('is-warn') && !rowById(m, 'healthMore').disabled);
    health.status = { ...health.status, granted: asks };   // allowed there meanwhile: the app is back in front
    m.events.emit('health-connect', health.status);
    assert.equal(rowById(m, 'healthMore').hidden, true);
    assert.equal(subOf('health').textContent, 'Shared with Health Connect: rides and workouts, weight, height, water, food.');
    m.unmount();
    assert.equal(m.events.count(), 0);
  } finally {
    globalThis.document = keep;
  }
});

test('view: Settings › Account — signed out, Sign in opens the sheet; signed in, five rows: consent, sync, sign out, delete', async () => {
  const keep = globalThis.document;
  try {
    const signedOut = { auth: { user: () => null }, config: {}, ready: true,
      sync: { status: () => ({ state: 'off', lastAt: null, error: null, user: null }) } };
    const out = await mount({ section: 'account' }, { cloud: signedOut });
    assert.deepEqual(out.rows().map((r) => r.dataset.row), ['account']);
    assert.equal(titleOf(out.rows()[0]), 'Sign in');
    out.rows()[0].click();
    for (let i = 0; i < 4 && !out.sheets.length; i++) await tick();
    assert.equal(out.sheets.at(-1)?.opts.title, 'Sign in to sync');
    assert.match(out.sheets.at(-1).content.textContent, /Accounts aren't set up in this copy of Momentum\./,
      'no Google client and no email codes: it says so');
    out.unmount();

    const calls = [];
    const m = await mount({ section: 'account' }, { cloud: signedInCloud(calls) });
    assert.deepEqual(m.rows().map((r) => r.dataset.row), ['account', 'consent', 'syncNow', 'signOut', 'deleteAccount']);
    assert.deepEqual(m.rows().map(titleOf), ['sam@example.com', 'Health data on the server', 'Sync', 'Sign out', 'Delete account']);
    assert.match(rowById(m, 'syncNow').querySelector('.list-row__sub').textContent, /^Last synced /);
    m.ctx.ui.confirm = async (o) => { calls.push(`confirm: ${o.title}${o.danger ? ' (danger)' : ''}`); return true; };
    rowById(m, 'syncNow').querySelector('.btn').click();
    rowById(m, 'signOut').click();
    await tick();
    rowById(m, 'deleteAccount').click();
    await tick();
    assert.deepEqual(calls, ['now', 'confirm: Sign out on this device?', 'signOut', 'confirm: Delete your account? (danger)',
      'deleteAccount', 'forgetAccount']);
    m.unmount();
    assert.equal(m.events.count(), 0, 'every listener off when the view goes');
  } finally {
    globalThis.document = keep;
  }
});

test('view: the conditional rows — Strength days by the injected rule, Speak every, Delete demo rides', async () => {
  const keep = globalThis.document;
  try {
    for (const answer of [true, false]) {
      const m = await mount({ section: 'goals' }, { records: [{ kind: 'strength', startedAt: 1 }],
        deps: { strengthGoalShown: () => answer } });
      assert.equal(!rowById(m, 'strengthDays').hidden, answer, `rule says ${answer}`);
      assert.equal(m.rows().length, answer ? 4 : 3);
      m.unmount();
    }
    const off = await mount({ section: 'goals' }, { settings: { goals: { strengthDays: 0 } },
      records: [{ kind: 'strength' }], deps: { strengthGoalShown: (r, goal) => goal > 0 } });
    assert.equal(rowById(off, 'strengthDays').hidden, false, 'a goal set to Off keeps its row');
    assert.equal(rowById(off, 'strengthDays').querySelector('.list-row__value').textContent, 'Off');
    off.unmount();
    const sound = await mount({ section: 'sound' });
    assert.equal(rowById(sound, 'voiceEvery').hidden, true, 'Speak every waits for Spoken updates');
    sound.unmount();
    const data = await mount({ section: 'data' }, { records: [{ id: 'r1', startedAt: 1 }] });
    assert.equal(rowById(data, 'demoDelete').hidden, true, 'no demo ride, no Delete demo rides');
    assert.match(rowById(data, 'backup').textContent, /1 ride/, 'the counts by kind');
    data.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('view: the aliases show their page; ?open= opens its sheet over it; ?open=workouts goes to Workouts', async () => {
  const keep = globalThis.document;
  try {
    for (const [alias, page] of Object.entries(S.SECTION_ALIASES)) {
      const m = await mount({ section: alias });
      assert.equal(m.title(), t(`set.group.${page}`), alias);
      m.unmount();
    }
    // D54: ?open=weight adds a weigh-in (the log sets the weight), ?open=age opens the date of birth, ?open=height
    for (const [open, title] of [['ftp', 'FTP'], ['weight', 'Add a weigh-in'], ['age', 'Date of birth'],
      ['weekly', 'Weekly goal'], ['height', 'Height']]) {
      const m = await mount({ open });
      assert.equal(m.title(), t(`set.group.${S.OPEN_PAGES[open]}`), open);
      assert.equal(m.sheets.at(-1)?.opts?.title, title, `${open} opens its sheet`);
      m.unmount();
      assert.ok(m.sheets.at(-1).closed, 'and the sheet closes with the view');
    }
    const w = await mount({ open: 'workouts' });
    assert.deepEqual(w.gone, [['#/workouts?section=mine', { replace: true }]]);
    w.unmount();
    const hub = await mount({ section: 'nope' });
    assert.equal(hub.title(), 'Settings');
    hub.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('view: Back from a page goes back; the hub then focuses that page\'s row', async () => {
  const keep = globalThis.document;
  try {
    const page = await mount({ section: 'sound' });
    page.root.querySelector('.topbar').querySelector('.icon-btn').click();
    assert.deepEqual(page.gone.at(-1), ['back', null]);
    page.unmount();
    const hub = await mount({});
    assert.equal(globalThis.document.activeElement?.dataset?.page, 'sound');
    hub.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('view (2.1 check): the row that takes the focus back is scrolled into sight (a short window, landscape)', async () => {
  const keep = globalThis.document;
  const proto = FakeEl.prototype.scrollIntoView;
  const scrolled = [];
  FakeEl.prototype.scrollIntoView = function scrollIntoView(opts) { scrolled.push([this.dataset.page, opts]); };
  try {
    const page = await mount({ section: 'about' });
    page.unmount();
    const hub = await mount({});
    assert.equal(globalThis.document.activeElement?.dataset?.page, 'about');
    assert.deepEqual(scrolled, [['about', { block: 'nearest' }]], 'only as far as needed: a row on screen stays put');
    hub.unmount();
  } finally {
    FakeEl.prototype.scrollIntoView = proto;
    globalThis.document = keep;
  }
});

test('view (2.1 check): the hub waits for the reminder\'s "Later" before it warns, so a Later never flashes', async () => {
  const keep = globalThis.document;
  const rides = [1, 2, 3].map((i) => ({ id: `r${i}`, startedAt: Date.now() - i * DAY, summary: { movingSec: 1800 } }));
  /** kv whose reads wait until open() is called (the "Later" memory still being read). */
  const gatedKv = (laterAt) => {
    let open = null;
    const gate = new Promise((resolve) => { open = resolve; });
    return { open, kv: { get: (key) => gate.then(() => (key === 'backupLaterAt' ? laterAt : null)), set: async () => {} } };
  };
  const dataLine = (m) => m.root.querySelectorAll('.hub-row').find((r) => r.dataset.page === 'data')
    .querySelector('.hub-row__sum');
  try {
    const held = gatedKv(Date.now() - 60_000);
    const later = await mount({}, { records: rides, kv: held.kv });
    assert.equal(dataLine(later).textContent, 'Last backup: never', 'records loaded, "Later" still being read');
    assert.equal(dataLine(later).classList.contains('is-warn'), false);
    held.open();
    await tick();
    assert.equal(dataLine(later).classList.contains('is-warn'), false, 'a Later given a minute ago holds');
    later.unmount();
    const none = gatedKv(null);
    const due = await mount({}, { records: rides, kv: none.kv });
    assert.equal(dataLine(due).classList.contains('is-warn'), false, 'nothing said before "Later" is known');
    none.open();
    await tick();
    assert.equal(dataLine(due).textContent, 'Backup due', 'then the warning, once');
    assert.equal(dataLine(due).classList.contains('is-warn'), true);
    due.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('view: Settings › Strength — the sheet\'s rows save the same settings; rests in m:ss; weight steps by units', async () => {
  const keep = globalThis.document;
  try {
    let opened = 0;
    const m = await mount({ section: 'strength' }, { settings: { units: 'imperial' },
      deps: { equipmentRowValue: () => '3 bands · 4 dumbbells', openEquipmentSheet: () => { opened += 1; return () => {}; } } });
    assert.equal(rowById(m, 'equipment').querySelector('.list-row__sub').textContent, '3 bands · 4 dumbbells');
    rowById(m, 'equipment').click();
    assert.equal(opened, 1, 'My equipment opens H5\'s sheet');
    assert.deepEqual(rowById(m, 'weightStep').querySelectorAll('.seg__btn').map((b) => b.textContent), ['1 lb', '2.5 lb', '5 lb']);
    const prep = rowById(m, 'prepSec').querySelectorAll('.seg__btn');
    assert.deepEqual(prep.map((b) => b.textContent), ['Off', '5 s', '10 s', '15 s']);
    prep[1].click();
    await tick();   // a save lands a microtask later (the view's save() catches a failure with a toast)
    assert.deepEqual(m.saves.at(-1), { strength: { prepSec: 5 } });
    rowById(m, 'autoNext').click();
    await tick();
    assert.deepEqual(m.saves.at(-1), { strength: { autoNext: false } });
    rowById(m, 'figures').querySelectorAll('.seg__btn')[1].click();
    await tick();
    assert.deepEqual(m.saves.at(-1), { display: { figures: 'still' } });
    assert.equal(rowById(m, 'restSet').querySelector('.list-row__value').textContent, '1:00');
    rowById(m, 'restSet').click();
    const sheet = m.sheets.at(-1);
    assert.equal(sheet.opts.title, 'Rest between sets');
    const field = sheet.content.find((n) => n?.querySelector?.('.num-stepper'));
    const value = field.querySelector('.num-stepper__value');
    assert.equal(value.textContent, '1:00');
    field.querySelectorAll('.num-stepper__btn')[1].click();
    assert.equal(value.textContent, '1:15');
    m.sheets.at(-1).opts.onClose('close');
    await tick();
    assert.deepEqual(m.saves.at(-1), { strength: { restSetSec: 75 } });
    rowById(m, 'repSets').click();
    assert.equal(m.sheets.at(-1).opts.title, workoutOptionSpecs(m.ctx.settings).find((s) => s.id === 'repSets').title);
    m.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('view: Height and Strength days open their steppers; Pedalling beat and Full screen save their settings', async () => {
  const keep = globalThis.document;
  try {
    const p = await mount({ section: 'profile' }, { settings: { units: 'imperial', profile: { heightCm: 180 } } });
    assert.equal(rowById(p, 'height').querySelector('.list-row__value').textContent, '5 ft 11 in');   // D54
    rowById(p, 'height').click();
    assert.equal(p.sheets.at(-1).opts.title, 'Height');
    p.unmount();
    const g = await mount({ section: 'goals' }, { records: [{ kind: 'strength' }], deps: { strengthGoalShown: () => true } });
    rowById(g, 'strengthDays').click();
    const field = g.sheets.at(-1).content.find((n) => n?.querySelector?.('.num-stepper'));
    assert.equal(field.querySelector('.num-stepper__value').textContent, '2 days');
    g.unmount();
    const r = await mount({ section: 'ride' });
    rowById(r, 'beat').click();
    await tick();
    assert.deepEqual(r.saves.at(-1), { feedback: { beat: true } });
    r.unmount();
    const gen = await mount({ section: 'general' });
    rowById(gen, 'fullscreen').click();
    await tick();
    assert.deepEqual(gen.saves.at(-1), { display: { fullscreen: true } });
    gen.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('css (2.1 check): a value with no space (a 30-character name) wraps inside its row, never over the help line', () => {
  const css = read('css/hub.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.hub-page \.list-row__value \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /\.hub-page \.list-row__value > span \{[^}]*min-width: 0;/);
  assert.equal(LIMITS.nameLength, 30, 'the longest name the Name sheet takes');
  // Storage (title · value · Protect): in a longer language the action wraps under the value, the title keeps a word
  const act = '.hub-page .list-row--static:has(> .btn--text:not([hidden]))';
  const esc = act.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(css, new RegExp(`${esc} \\{[^}]*flex-wrap: wrap;`));
  assert.match(css, new RegExp(`${esc} > \\.list-row__main \\{[^}]*min-width: auto;`));
  assert.match(css, new RegExp(`${esc} \\.list-row__title \\{[^}]*overflow-wrap: break-word;`));
  assert.match(SRC, /const actionBtn = h\('button', \{ class: 'btn btn--text', type: 'button' \}\);/, 'the row the rule finds');
});

test('source: the 2.0 flows the other tests pin stay as they were (one backup, the restore, delete all)', () => {
  assert.equal(SRC.match(/exportBackup\(/g)?.length, 1);
  assert.match(SRC, /await backupAllRides\(ctx\);/);
  assert.match(SRC, /const res = await ctx\.db\.importBackup\(text, \{ mode \}\);\n\s+await restoreLibrary\(ctx, res, mode\);/);
  assert.match(SRC, /import \{ parseBackup, writeRestoredLibrary \} from '\.\.\/\.\.\/data\/db\.js';/);
  assert.match(SRC, /localStorage\?\.removeItem\(THEME_KEY\)/);
  assert.doesNotMatch(SRC, /workout-editor\.js|openMyWorkouts|training-plan\.js/, 'My workouts and the plan left Settings');
  assert.match(read('css/hub.css'), /^\/\* =+/);
  assert.doesNotMatch(read('css/hub.css').replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b|rgba?\(\s*\d/i, 'tokens only');
});
