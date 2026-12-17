// 3.15 (ARCHITECTURE §10 D58; UX §7.72): your screens your way — the ride screen's pages and tiles, the floating
// numbers, the notification numbers, the reminder's words and the Android widget's parts. The pure rules first
// (js/core/screen-config.js), then where they land: the settings, the tiles, the floating window, the notifications,
// the widget's payload, and the app 1.4.0's widget (Widget.kt, which Node cannot run: its constants and wiring are
// read, and its fit rule is checked against a model of it). Every value here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../js/core/screen-config.js';
import { DEFAULT_SETTINGS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { assignSlots, hiddenSlots, swapLayout } from '../js/ride/slots.js';
import { landscapeCells, swipeHintFits, tileRows } from '../js/ui/views/ride-live.js';
import { floatCells, floatGeometry, floatOrder } from '../js/ui/floating.js';
import { liveNotice, noteValues } from '../js/native/live.js';
import { nowLine } from '../js/ui/ride-alert.js';
import { reminderTexts } from '../js/ui/reminders.js';
import { dayStart, reminderAlarm, widgetWeek } from '../js/native/phone.js';
import * as S from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const t = (key, params = {}) => String(EN[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));

// ---- the rules (js/core/screen-config.js) ---------------------------------------------------------------------

test('pickList and the validators: known keys, each once, in order, within bounds; anything else the default', () => {
  assert.deepEqual(C.pickList(['b', 'x', 'a', 'b', 7], ['a', 'b', 'c']), ['b', 'a']);
  assert.equal(C.pickList('a', ['a']), null);
  assert.deepEqual(C.pickList(['a', 'b', 'c'], ['a', 'b', 'c'], { max: 2 }), ['a', 'b']);
  assert.equal(C.pickList([], ['a'], { min: 1 }), null);
  // floating numbers: null = automatic (as before 3.15), or 1–6 in the rider's order
  assert.equal(C.validateFloat(null), null);
  assert.equal(C.validateFloat([]), null);
  assert.deepEqual(C.validateFloat(['kcal', 'time', 'kcal', 'bogus']), ['kcal', 'time']);
  assert.equal(C.validateFloat(C.FLOAT_CHOICES).length, C.FLOAT_MAX);
  // notifications: 0–4; no list → the 3.9 line
  assert.deepEqual(C.validateNotify('x'), ['power', 'heartRate', 'cadence', 'distance']);
  assert.deepEqual(C.validateNotify([]), [], 'none: the time alone');
  assert.deepEqual(C.validateNotify(['kcal', 'speed', 'power', 'heartRate', 'cadence']), ['kcal', 'speed', 'power', 'heartRate']);
  // the widget: always drawn in its own order, never blank
  assert.deepEqual(C.validateWidget(['start', 'streak', 'week']), ['week', 'streak', 'start']);
  assert.deepEqual(C.validateWidget([]), ['week', 'start']);
  assert.deepEqual(C.validateWidget(null), ['week', 'start']);
  assert.deepEqual(C.validateWidget(['last', 'nope']), ['last']);
  // the reminder's own words: one line, trimmed, at most 60 characters
  assert.equal(C.cleanRemindText('  Leg\n\tday!  '), 'Leg day!');
  assert.equal(C.cleanRemindText(7), '');
  assert.equal(C.cleanRemindText('x'.repeat(80)).length, C.REMIND_TEXT_MAX);
  assert.equal(C.REMIND_TEXT_MAX, 60);
});

test('validatePages: hidden pages (never Main), lists in order or null for the usual, the Graph and Laps starts', () => {
  assert.deepEqual(C.validatePages(null), { off: [], now: null, ride: null, lapsMini: true, graphWindow: 'whole',
    graphLanes: ['hr', 'cadence', 'level'], graphZones: 'auto', lapStats: null, lapTable: true });
  const p = C.validatePages({ off: ['laps', 'main', 'graph', 'laps'], now: ['speed', 'power', 'nope'],
    ride: [...C.NUMBERS_RIDE], lapsMini: 'no', graphWindow: 'last10', graphLanes: ['level', 'hr', 'hr'],
    graphZones: 'hr', lapStats: ['distance'], lapTable: false });
  assert.deepEqual(p.off, ['graph', 'laps'], 'in page order; Main is never hidden');
  assert.deepEqual(p.now, ['speed', 'power']);
  assert.equal(p.ride, null, 'everything in the usual order is the default');
  assert.equal(p.lapsMini, true);
  assert.equal(p.graphWindow, 'last10');
  assert.deepEqual(p.graphLanes, ['hr', 'level'], 'the lines keep the graph\'s order');
  assert.equal(p.graphZones, 'hr');
  assert.deepEqual(p.lapStats, ['distance']);
  assert.equal(p.lapTable, false);
  assert.deepEqual(C.validatePages({ now: [], graphLanes: [] }).now, [], 'a group with nothing on');
  assert.deepEqual(C.validatePages({ graphLanes: [] }).graphLanes, []);
  assert.equal(C.validatePages({ graphWindow: 'week', graphZones: 'cadence' }).graphZones, 'auto');
  assert.equal(C.pagesAreDefault(undefined), true);
  assert.equal(C.pagesAreDefault(p), false);
  assert.equal(C.pagesAreDefault({ ride: [...C.NUMBERS_RIDE] }), true);
  assert.deepEqual(C.pagesShown(null), ['main', 'numbers', 'graph', 'laps']);
  assert.deepEqual(C.pagesShown({ off: ['numbers'] }), ['main', 'graph', 'laps']);
  assert.deepEqual(C.pagesShown({ off: ['numbers', 'graph', 'laps'] }), ['main']);
});

test('tile start: the five modes of a tile that averages; its own mode is the default and is not kept', () => {
  assert.deepEqual(C.validateTileStart({ power: 'avg30', avgPower: 'ride', cadence: 'bogus', kcal: 'lap',
    heartRate: 'lastLap' }), { power: 'avg30', heartRate: 'lastLap' });
  assert.deepEqual(C.validateTileStart(['power']), {});
  assert.equal(C.homeModeOf('avgSpeed'), 'ride');
  assert.equal(C.homeModeOf('speed'), 'now');
  const s = { display: { tileStart: { power: 'lap', avgSpeed: 'avg30' } } };
  assert.equal(C.startModeOf(s, 'power'), 'lap');
  assert.equal(C.startModeOf(s, 'avgSpeed'), 'avg30');
  assert.equal(C.startModeOf(s, 'avgPower'), 'ride');
  assert.equal(C.startModeOf(null, 'kcal'), 'now');
});

test('the list editor: the shown items in order, then the hidden ones as usual; switches within bounds; moves', () => {
  assert.deepEqual(C.editorRows(['c', 'a'], ['a', 'b', 'c']),
    [{ key: 'c', on: true }, { key: 'a', on: true }, { key: 'b', on: false }]);
  assert.deepEqual(C.editorRows(null, ['a', 'b']).map((r) => r.on), [true, true]);
  assert.deepEqual(C.toggleItem(['a'], 'b', true), ['a', 'b'], 'on: after the shown ones');
  assert.deepEqual(C.toggleItem(['a', 'b'], 'c', true, { max: 2 }), ['a', 'b'], 'full');
  assert.deepEqual(C.toggleItem(['a'], 'a', false, { min: 1 }), ['a'], 'one stays on');
  assert.deepEqual(C.toggleItem(['a', 'b'], 'a', false), ['b']);
  assert.deepEqual(C.moveItem(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b']);
  assert.deepEqual(C.moveItem(['a', 'b', 'c'], 'a', 1), ['b', 'a', 'c']);
  assert.deepEqual(C.moveItem(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c'], 'at the top');
  assert.deepEqual(C.moveItem(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c'], 'at the bottom');
  assert.deepEqual(C.moveItem(['a', 'b'], 'x', 1), ['a', 'b']);
});

// ---- the settings ---------------------------------------------------------------------------------------------

test('settings: the defaults, the checks, a patch replaces the tile start and the pages whole', () => {
  assert.deepEqual(DEFAULT_SETTINGS.display.tileStart, {});
  assert.equal(DEFAULT_SETTINGS.display.float, null);
  assert.deepEqual(DEFAULT_SETTINGS.display.notify, ['power', 'heartRate', 'cadence', 'distance']);
  assert.deepEqual(DEFAULT_SETTINGS.display.widget, ['week', 'start']);
  assert.equal(C.pagesAreDefault(DEFAULT_SETTINGS.display.pages), true);
  assert.equal(DEFAULT_SETTINGS.goals.remindText, '');
  const m = mergeSettings({ display: { layout: { hero: 'none', b1: 'none', b2: 'none' },
    tileStart: { power: 'avg30', avgPower: 'ride' }, float: ['kcal', 'kcal', 'x'], notify: 'no', widget: [] },
  goals: { remindText: '  Go\nride ' } });
  assert.deepEqual(m.display.layout, { hero: null, b1: 'none', b2: 'none', s1: null, s2: null, s3: null },
    'any tile may show nothing, never the big number');
  assert.deepEqual(m.display.tileStart, { power: 'avg30' });
  assert.deepEqual(m.display.float, ['kcal']);
  assert.deepEqual(m.display.notify, ['power', 'heartRate', 'cadence', 'distance']);
  assert.deepEqual(m.display.widget, ['week', 'start']);
  assert.equal(m.goals.remindText, 'Go ride');
  const ts = patchSettings(mergeSettings({ display: { tileStart: { power: 'lap', heartRate: 'lap' } } }),
    { display: { tileStart: { cadence: 'avg30' } } });
  assert.deepEqual(ts.display.tileStart, { cadence: 'avg30' });
  const pg = patchSettings(mergeSettings({ display: { pages: { off: ['graph'], lapTable: false } } }),
    { display: { pages: { off: ['laps'] } } });
  assert.deepEqual(pg.display.pages.off, ['laps']);
  assert.equal(pg.display.pages.lapTable, true);
});

// ---- the ride screen ------------------------------------------------------------------------------------------

test('slots: a hidden tile stays empty and is never swapped away; a number moved into one leaves its own tile hidden', () => {
  const layout = { hero: null, b1: null, b2: 'none', s1: null, s2: 'none', s3: null };
  const slots = assignSlots({ sources: { power: 'bike', speed: 'bike' }, capabilities: { cadence: true, heartRate: true },
    layout });
  assert.equal(slots.b2, null);
  assert.equal(slots.s2, null);
  assert.ok(slots.hero && slots.b1 && slots.s1 && slots.s3, 'the others are filled');
  assert.deepEqual(hiddenSlots(layout), ['b2', 's2']);
  assert.deepEqual(hiddenSlots(null), []);
  const full = { hero: 'power', b1: 'cadence', b2: 'heartRate', s1: 'speed', s2: 'distance', s3: 'kcal' };
  assert.deepEqual(swapLayout(full, 'b2', 'none'), { ...full, b2: 'none' }, 'hiding takes nothing from another tile');
  assert.deepEqual(swapLayout({ ...full, b2: 'none' }, 'b2', 'cadence'), { ...full, b1: 'none', b2: 'cadence' });
  assert.deepEqual(swapLayout(full, 'hero', 'none'), full, 'the big number always shows');
});

test('the tiles: a hidden tile takes no room, an empty one keeps its place; landscape closes up; the swipe hint', () => {
  assert.deepEqual(tileRows([]), { big: 2, small: 3, rows: 2 });
  assert.deepEqual(tileRows(['b2', 's2']), { big: 1, small: 2, rows: 2 });
  assert.deepEqual(tileRows(['b1', 'b2']), { big: 0, small: 3, rows: 1 });
  assert.deepEqual(tileRows(['b1', 'b2', 's1', 's2', 's3']), { big: 0, small: 0, rows: 0 });
  const slots = { hero: 'power', b1: 'cadence', b2: null, s1: 'heartRate', s2: null, s3: 'kcal' };
  assert.deepEqual(landscapeCells(slots, ['b2']), { cells: { b1: 'c1', b2: null, s1: 'c2', s2: 'c3', s3: 'c4' }, count: 4 });
  assert.equal(landscapeCells(slots).count, 5, 'empty tiles keep their cells, as in 1.0.0');
  assert.equal(swipeHintFits(['main', 'numbers', 'graph']), true);
  assert.equal(swipeHintFits(['main', 'graph', 'laps']), false, 'the hint names All numbers');
  assert.equal(swipeHintFits(['main']), false);
  assert.equal(swipeHintFits(null), false);
});

// ---- the floating numbers -------------------------------------------------------------------------------------

test('floating numbers: Automatic as before; the rider\'s numbers in their order, 1–6; the window\'s shapes', () => {
  assert.deepEqual(floatOrder('power', null), ['time', 'power', 'cadence', 'heartRate', 'distance']);
  assert.deepEqual(floatOrder('power', ['speed', 'kcal']), ['speed', 'kcal']);
  assert.deepEqual(floatOrder('heartRate', []), ['time', 'heartRate', 'power', 'cadence', 'distance'], 'none: automatic');
  const shape = (n) => floatGeometry(480, 270, n).cells.map((c) => c.big);
  assert.deepEqual(shape(1), [true]);
  assert.deepEqual(shape(2), [true, true]);
  assert.deepEqual(shape(3), [true, true, false]);
  assert.deepEqual(shape(5), [true, true, false, false, false]);
  assert.deepEqual(shape(6), [true, true, true, false, false, false]);
  assert.equal(floatGeometry(480, 270, 9).cells.length, 6);
  const one = floatGeometry(480, 270, 1).cells[0];
  assert.deepEqual([one.x, one.y, one.w, one.h], [8, 8, 464, 254], 'one number fills the window');
  const st = { state: 'riding', movingSec: 905, power3s: 151, power: 150, cadence: 77, heartRate: 128, distanceM: 6420,
    speed: 25.5, kcal: 140, level: 7, avgPower: 144, avgSpeed: 24.2, avgHr: 125 };
  const cells = floatCells(st, { units: 'metric', hero: 'power',
    metrics: ['speed', 'kcal', 'level', 'avgPower', 'avgSpeed', 'avgHeartRate'] });
  assert.deepEqual(cells.map((c) => [c.key, c.big, c.num]), [['speed', true, '25.5'], ['kcal', true, '140'],
    ['level', true, '7'], ['avgPower', false, '144'], ['avgSpeed', false, '24.2'], ['avgHeartRate', false, '125']]);
});

// ---- the notifications ----------------------------------------------------------------------------------------

test('notifications: the chosen numbers in their order, each when the activity has it; none: the time alone', () => {
  const ride = { kind: 'ride', paused: false, timeSec: 754, power: 182.4, hr: 134, cadence: 87, distanceM: 12_404,
    speedKmh: 27.3, kcal: 210, units: 'metric' };
  assert.deepEqual(noteValues(ride, undefined, t), ['182 W', '134 bpm', '87 rpm', '12.40 km'], 'the 3.9 line');
  assert.deepEqual(noteValues(ride, ['kcal', 'speed', 'power'], t), ['210 kcal', '27.3 km/h', '182 W']);
  assert.deepEqual(noteValues({ ...ride, units: 'imperial' }, ['speed', 'distance'], t), ['17.0 mph', '7.71 mi']);
  assert.deepEqual(noteValues({ ...ride, kind: 'outdoor' }, ['power', 'cadence', 'speed', 'heartRate'], t),
    ['27.3 km/h', '134 bpm'], 'no power or cadence outside');
  assert.deepEqual(noteValues(ride, ['heartRate', 'speed'], t, { skip: ['heartRate'] }), ['27.3 km/h']);
  assert.equal(liveNotice({ ...ride, numbers: ['heartRate', 'kcal'] }, t).text, '134 bpm · 210 kcal');
  const none = liveNotice({ ...ride, numbers: [] }, t);
  assert.deepEqual([none.title, none.text], ['Ride · 12:34', '']);
  // an alert's second line, in Chrome's notification and the app's
  assert.equal(nowLine(() => ['180 W', '142 bpm']), 'Now 180 W · 142 bpm');
  assert.equal(nowLine(() => []), '');
  assert.equal(nowLine(null), '');
});

test('reminders: your own words in the calendar event, its alarm and the phone\'s reminder; empty as before', () => {
  const href = 'https://example.test/momentum/';
  const mine = reminderTexts(href, '  Leg   day!  ');
  assert.deepEqual([mine.title, mine.alarm], ['Leg day!', 'Leg day!']);
  const usual = reminderTexts(href, '');
  assert.deepEqual([usual.title, usual.alarm], [EN['remind.event.title'], EN['remind.event.alarm']]);
  assert.equal(reminderAlarm({ days: ['MO'], time: '07:30' }, true, t, ' Go\nride ').text, 'Go ride');
  assert.equal(reminderAlarm({ days: ['MO'], time: '07:30' }, true, t).text, 'Time to move');
});

// ---- the widget -----------------------------------------------------------------------------------------------

/** A library workout played whole (one done set per work step), as the engine logs it. */
function played(wid, start) {
  const w = S.resolveLoads(strengthWorkoutById(wid), { equipment: null });
  const steps = S.expandSteps(w, { defaults: { prepSec: 10 } }).filter((s) => s.kind === 'work');
  return { id: `s${start}`, kind: 'strength', schema: 3, startedAt: start, endedAt: start + 20 * 60_000, source: 'timer',
    name: '', notes: '', rpe: null, summary: { movingSec: 1200, workSec: 600 }, achievements: [], laps: [],
    strength: { v: 1, workout: w, sets: steps.map((s) => ({ ex: s.ex, status: 'done', mode: s.mode, reps: 10,
      side: s.side, block: s.block, round: s.round, set: s.set })) } };
}
const ride = (start, min) => ({ id: `r${start}`, kind: 'ride', startedAt: start, endedAt: start + min * 60_000,
  source: 'ble', summary: { elapsedSec: min * 60, movingSec: min * 60, distanceM: 9000, kcal: 250 }, laps: [],
  achievements: [] });

test('widgetWeek: the parts the rider chose, each line when it has something to say, with the time it ends', () => {
  const now = new Date(2026, 11, 9, 12).getTime();          // Wednesday 9 December 2026, noon
  const monday = new Date(2026, 11, 7, 18).getTime();
  const tuesday = new Date(2026, 11, 8, 18).getTime();
  const records = [ride(monday, 40), ride(tuesday, 30), played('st-7min', tuesday + 3_600_000)];
  const settings = { goals: { weeklyMinutes: 120, strengthDays: 2 }, activities: { bike: true },
    display: { widget: ['last', 'week', 'next', 'streak', 'strength', 'start'] } };
  const next = { text: 'Up next · Thu 10 Dec · Leg day', ends: new Date(2026, 11, 11).getTime() };
  const w = widgetWeek(records, settings, { now, t, next, last: 'Last · Tue 8 Dec · Core 10' });
  assert.deepEqual(w.items, ['week', 'strength', 'streak', 'next', 'last', 'start']);
  assert.equal(w.strength, 'Strength · 1 of 2 days');
  assert.deepEqual([w.streak, w.streakEnds], ['', 0], '4.17.0: weeks with the goal reached; none yet');
  const met = widgetWeek(records, { ...settings, goals: { weeklyMinutes: 60 } }, { now, t });
  assert.match(met.streak, /^Goal reached 1 /);
  assert.equal(met.streakEnds, new Date(2026, 11, 21).getTime(), 'until next week is over');
  assert.deepEqual([w.next, w.nextEnds], [next.text, next.ends]);
  assert.equal(w.last, 'Last · Tue 8 Dec · Core 10');
  assert.equal(w.start, 'Start ride');
  const plain = widgetWeek(records, { ...settings, display: {} }, { now, t, next, last: 'Last · x' });
  assert.deepEqual(plain.items, ['week', 'start'], 'an old page sends nothing new');
  assert.deepEqual([plain.strength, plain.streak, plain.next, plain.last, plain.nextEnds, plain.streakEnds],
    ['', '', '', '', 0, 0]);
  assert.equal(widgetWeek(records, { ...settings, goals: { weeklyMinutes: 120, strengthDays: 0 } }, { now, t }).strength,
    '', 'the goal off');
  assert.equal(widgetWeek(records.slice(0, 2), settings, { now, t }).strength, '', 'no strength workout yet');
  assert.equal(widgetWeek(records, { ...settings, display: { widget: ['week'] } }, { now, t }).start, '');
  assert.equal(dayStart(now, 2), new Date(2026, 11, 11).getTime());
});

test('alerts in the app 1.4.0 while Momentum is off screen: live.shown, the notification, silent', () => {
  const K = 'android/app/src/main/java/io/github/didierduval/momentum/';
  const live = read(`${K}Live.kt`);
  assert.match(live, /fun onShown\(\) \{\n\s+if \(current != null && !requested\) start\(\)\n\s+bridge\.emit\("live\.shown", JSONObject\(\)\.put\("shown", true\)\)/);
  assert.match(live, /fun onHidden\(\) \{\n\s+bridge\.emit\("live\.shown", JSONObject\(\)\.put\("shown", false\)\)/);
  assert.match(read(`${K}MainActivity.kt`), /override fun onStop\(\) \{\n\s+shown = false\n\s+bridge\.live\.onHidden\(\)/);
  assert.match(read(`${K}Platform.kt`),
    /if \(args\.optBoolean\("silent"\)\) setGroup\(SILENT_GROUP\)\.setGroupAlertBehavior\(Notification\.GROUP_ALERT_SUMMARY\)/);
  const app = read('js/app.js');
  assert.match(app, /const away = live\?\.away\?\.\(\) === true;/);
  assert.match(app, /if \(alert\) safe\(\(\) => rideAlert\.deliverAlert\(alert, ctx, \{ now, away \}\), 'alert delivery'\);/);
});

test('the widget in the app 1.4.0: its parts, what its size fits, the lines that end, the setup screen', () => {
  const kt = read('android/app/src/main/java/io/github/didierduval/momentum/Widget.kt');
  const num = (name) => Number(kt.match(new RegExp(`const val ${name} = (\\d+(?:\\.\\d+)?)f`))[1]);
  const [PAD, GAP, START_GAP, START_PAD, START_MIN] = ['PADDING_DP', 'GAP_DP', 'START_GAP_DP', 'START_PAD_DP',
    'START_MIN_DP'].map(num);
  assert.match(kt, /private val LINES = listOf\("strength", "streak", "next", "last"\)/);
  assert.deepEqual(C.WIDGET_ITEMS.filter((k) => k !== 'week' && k !== 'start'), ['strength', 'streak', 'next', 'last'],
    'the settings and the app draw the lines in one order');
  assert.match(kt, /private val DEFAULT_ITEMS = listOf\("week", "start"\)/);
  // the fit rule (linesFit): the gaps in dp, the text in px at the phone's own font size, so a line at 150 % counts as
  // tall as it is drawn (1.4.0's phone check: fixed dp let two lines push Start out of the rider's widget)
  assert.match(kt, /TypedValue\.applyDimension\(TypedValue\.COMPLEX_UNIT_SP, sp, dm\)/);
  assert.match(kt, /return fm\.bottom - fm\.top/);
  assert.match(kt, /val week = textPx\(dm, 13f\) \+ textPx\(dm, 30f\) \+ 2 \* GAP_DP \* d/);
  assert.match(kt, /val start = START_GAP_DP \* d \+ maxOf\(START_MIN_DP \* d, textPx\(dm, 15f\) \+ START_PAD_DP \* d\)/);
  assert.match(kt, /val line = GAP_DP \* d \+ textPx\(dm, 14f\)/);
  assert.match(kt,
    /val room = \(heightDp - PADDING_DP\) \* d - \(if \(showWeek\) week else 0f\) - \(if \(showStart\) start else 0f\)/);
  assert.match(kt, /val fits = if \(heightDp <= 0\) said\.size\s+else linesFit\(ctx\.resources\.displayMetrics, heightDp, showWeek, showStart\)\.coerceIn\(0, said\.size\)/);
  // ...with the sizes the layout has: a change there must change the rule too
  const xml = read('android/app/src/main/res/layout/widget_week.xml');
  const view = (id) => xml.slice(xml.indexOf(`@+id/${id}"`), xml.indexOf('/>', xml.indexOf(`@+id/${id}"`)));
  assert.match(xml, /android:id="@\+id\/widget_root"[\s\S]*?android:padding="14dp"/);
  assert.match(view('widget_title'), /android:textSize="13sp"/);
  assert.match(view('widget_minutes'), /android:textSize="30sp"/);
  assert.match(view('widget_goal'), /android:textSize="14sp"/);
  assert.match(view('widget_progress'), /android:layout_height="6dp"\s+android:layout_marginTop="6dp"/);
  for (const id of ['widget_strength', 'widget_streak', 'widget_next', 'widget_last']) {
    assert.match(view(id), /android:layout_marginTop="6dp"[\s\S]*android:maxLines="1"[\s\S]*android:textSize="14sp"/, id);
  }
  assert.match(view('widget_start'), /android:layout_marginTop="10dp"[\s\S]*android:minHeight="40dp"[\s\S]*android:textSize="15sp"/);
  // the same rule here: a TextView's line as Paint gives it for Roboto (its box: 2163 up and 555 down of 2048 units,
  // rounded out to whole px) at density 2.25, at the size Android draws (from Android 14, 150 % makes 13 sp 20 dp,
  // 14 sp 22 dp and 15 sp 22.5 dp, and leaves 30 sp at 30 dp)
  const D = 2.25;
  const textPx = (dp) => Math.ceil((555 / 2048) * dp * D) - Math.floor((-2163 / 2048) * dp * D);
  assert.deepEqual([textPx(20), textPx(22), textPx(30)], [61, 67, 91], 'the title, a line and the minutes at 150 %, '
    + 'as measured on the rider\'s Pixel');
  const SIZES = { 100: { 13: 13, 14: 14, 15: 15, 30: 30 }, 150: { 13: 20, 14: 22, 15: 22.5, 30: 30 } };
  const fits = (h, { font = 100, week = true, start = true, said = 4 } = {}) => {
    if (h <= 0) return said;
    const px = (sp) => textPx(SIZES[font][sp]);
    const wk = px(13) + px(30) + 2 * GAP * D;
    const st = START_GAP * D + Math.max(START_MIN * D, px(15) + START_PAD * D);
    const room = (h - PAD) * D - (week ? wk : 0) - (start ? st : 0);
    return Math.min(said, room <= 0 ? 0 : Math.trunc(room / (GAP * D + px(14))));
  };
  assert.equal(fits(0), 4, 'size not known: every line');
  assert.equal(fits(110), 0, 'the smallest: the week and Start');
  assert.equal(fits(220), 2, 'font size 100 %');
  assert.equal(fits(220, { font: 150 }), 1, '150 %: one line (24 dp a line counted two, and Start was cut off)');
  assert.equal(fits(200, { font: 150, start: false }), 2);
  assert.equal(fits(300, { said: 2 }), 2);
  // 4.16: every widget's size comes from one place (Glance.Size), the height as before
  assert.match(read('android/app/src/main/java/io/github/didierduval/momentum/Glance.kt'),
    /OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager\.OPTION_APPWIDGET_MAX_HEIGHT/);
  assert.match(kt, /override fun onAppWidgetOptionsChanged\(/);
  // a line goes once it is no longer true, should the app not have run since
  assert.match(kt, /"streak" -> week\.optLong\("streakEnds", 0\)/);
  assert.match(kt, /"next" -> week\.optLong\("nextEnds", 0\)/);
  assert.match(kt, /if \(\(key == "strength" && over\) \|\| \(ends > 0 && now >= ends\)\) return ""/);
  // the setup screen: 1.4.0 said yes at once and opened Settings › General › Home-screen widget; 4.16 is a screen of
  // its own (tests/widgets-shortcuts-4-16.test.mjs) whose Done draws the widget, and the lines' button opens that page
  assert.match(kt, /const val ACTION_SETUP = "io\.github\.didierduval\.momentum\.WIDGET_SETUP"/);
  assert.match(kt, /class WidgetSetup : Activity\(\)/);
  assert.match(kt, /Glance\.redraw\(this, id, kind\)/);
  assert.match(kt, /setAction\(WeekWidget\.ACTION_SETUP\)/);
  assert.match(kt, /setResult\(RESULT_OK, Intent\(\)\.putExtra\(AppWidgetManager\.EXTRA_APPWIDGET_ID, id\)\)/);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.WidgetSetup"[\s\S]*?<action android:name="android\.appwidget\.action\.APPWIDGET_CONFIGURE" \/>/);
  const info = read('android/app/src/main/res/xml/widget_week.xml');
  assert.match(info, /android:configure="io\.github\.didierduval\.momentum\.WidgetSetup"/);
  assert.match(info, /android:widgetFeatures="reconfigurable"/);   // 4.16: the setup comes when it is placed too
  const layout = read('android/app/src/main/res/layout/widget_week.xml');
  for (const id of ['widget_week_box', 'widget_strength', 'widget_streak', 'widget_next', 'widget_last']) {
    assert.ok(layout.includes(`@+id/${id}`), id);
  }
  const phone = read('android/app/src/main/java/io/github/didierduval/momentum/Phone.kt');
  assert.match(phone, /WeekWidget\.ACTION_SETUP -> "#\/settings\?open=widget"/);
  assert.match(phone, /fun features\(\) = listOf\("health", "widget", "widgetParts", "remind", "reminders", "camera", "film"\)/);   // 1.5.0: two more, 1.7.0: film
  assert.match(read('android/app/src/main/java/io/github/didierduval/momentum/MainActivity.kt'),
    /bridge\.phone\.urlFor\(intent, webView\.url\)/);
  // the web half: the Settings row only in an app that draws the parts (1.4.0)
  assert.match(read('js/ui/phone-extras.js'), /canWidget: \(\) => phone\.has\('widgetParts'\)/);
  assert.match(read('js/ui/views/settings.js'), /widget: \(\) => navRow\(\{ onClick: openWidget, render: \(\) => \(\{ hidden: !ctx\.phone\?\.canWidget\?\.\(\),/);
});

// ---- the words ------------------------------------------------------------------------------------------------

test('words: every 3.15 key in three languages with the same placeholders; FR tu and its spaces, DE du', () => {
  const own = ['widget.next', 'widget.last', 'remind.words', 'alert.notifyNow'];
  const keys = Object.keys(EN).filter((k) => k.startsWith('scr.') || own.includes(k));
  assert.ok(keys.length >= 40, `${keys.length} keys`);
  const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const k of keys) {
    for (const [name, d] of [['FR', FR], ['DE', DE]]) {
      assert.equal(typeof d[k], 'string', `${name} ${k}`);
      if (!k.endsWith('.one')) assert.equal(holes(d[k]), holes(EN[k]), `${name} ${k}: the same placeholders`);
    }
    assert.doesNotMatch(FR[k], / [?!;:%]/, `FR ${k}: a narrow or no-break space before ? ! ; : %`);
    assert.doesNotMatch(FR[k], /\b(vous|votre|vos)\b/i, `FR ${k} says tu`);
    assert.doesNotMatch(DE[k], /\b(Sie|Ihr|Ihre|Ihren|Ihrem)\b/, `DE ${k} says du`);
  }
  assert.equal(EN['alert.notifyNow'], 'Now {values}');
});

test('the Notification numbers sheet\'s example: the chosen numbers in their order and units; none, no line', async () => {
  const { noteExample } = await import('../js/ui/screen-sheets.js');
  assert.equal(noteExample(['power', 'heartRate', 'cadence', 'distance']), 'For example: 180 W · 142 bpm · 85 rpm · 12.40 km');
  assert.equal(noteExample(['kcal', 'speed'], 'imperial'), 'For example: 320 kcal · 17.8 mph');
  assert.equal(noteExample([]), '');
});
