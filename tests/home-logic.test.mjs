// Unit tests for the Ride home logic (run: node --test tests/): bike-card state resolution and models, Ready copy,
// connecting steps, week card and streak wording, greeting, install eligibility, momentum.ui memory, the goal
// wording / goal sheet helpers and crash-recovery copy of js/ui/sheets.js, the press-and-hold stepper repeat, the
// #/ride view switch plan, and that every string key the three home modules use exists in js/ui/strings.js.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS } from '../js/ui/strings.js';
import {
  bikeKind, isAsleep, dataAgeSec, readyVariant, READY_COPY, connectSteps, offlineModel, unsupportedModel, liveParts,
  streakLine, weekModel, greetingText, greetDate, lastRideText, installEligible, readUi, writeUi, UI_KEY,
} from '../js/ui/views/ride-home.js';
import {
  stepperRange, clampStep, unitMetres, goalTab, initialPicks, goalFromPicks, distanceMinutes, recipeText, zoneOption,
  todayOption, todayChips, pressedChipId, inlineDay, recoveryText, RECOVERY_STALE_MS, GOAL_CHIPS, goalEnv, pressRepeat,
} from '../js/ui/sheets.js';
import { modeFor, switchPlan } from '../js/ui/views/ride.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const ride = (startedAt, minutes, extra = {}) => ({ id: `r${startedAt}`, startedAt, source: 'bike',
  summary: { movingSec: minutes * 60 }, laps: [], ...extra });

/** goalEnv() shape for an estimated-power TEB6 with FTP 200 (the UX example numbers). */
const TEB6 = Object.freeze({ units: 'metric', ftp: 200, levels: 16, calibrationPct: 100, currentLevel: 8, known: true,
  power: 'estimate', speed: 'bike', kcal: 'power', hasCadence: true });

// ---- bike card state ---------------------------------------------------------------------------------------------

test('bikeKind follows UX §5.1.2 (first match wins)', () => {
  assert.equal(bikeKind({ supported: false, demo: false, state: 'idle' }), 'unsupported');
  assert.equal(bikeKind({ supported: false, demo: true, state: 'connected' }), 'ready', 'the demo works anywhere');
  assert.equal(bikeKind({ supported: true, demo: false, state: 'error', errorCode: 'unsupported' }), 'unsupported');
  assert.equal(bikeKind({ supported: true, demo: false, state: 'requesting' }), 'connecting');
  assert.equal(bikeKind({ supported: true, demo: false, state: 'connecting' }), 'connecting');
  assert.equal(bikeKind({ supported: true, demo: false, state: 'connected' }), 'ready');
  assert.equal(bikeKind({ supported: true, demo: false, state: 'reconnecting' }), 'asleep');
  for (const state of ['idle', 'disconnected', 'error']) {
    assert.equal(bikeKind({ supported: true, demo: false, state, errorCode: 'gatt' }), 'offline');
  }
});

test('isAsleep: no pedalling since connecting, or the drop came ≥ 210 s after the last pedalling', () => {
  const drop = 1_000_000;
  assert.equal(isAsleep({ lastPedalAt: null, droppedAt: drop }), true);
  assert.equal(isAsleep({ lastPedalAt: drop - 5000, connectedAt: drop - 4000, droppedAt: drop }), true);
  assert.equal(isAsleep({ lastPedalAt: drop - 210_000, connectedAt: drop - 900_000, droppedAt: drop }), true);
  assert.equal(isAsleep({ lastPedalAt: drop - 209_000, connectedAt: drop - 900_000, droppedAt: drop }), false);
  assert.equal(isAsleep({ lastPedalAt: drop - 3000, droppedAt: drop }), false);
});

test('dataAgeSec counts from the later of the last reading and the connection', () => {
  assert.equal(dataAgeSec(20_000, null, null), null);
  assert.equal(dataAgeSec(20_000, 5000, null), 15);
  assert.equal(dataAgeSec(20_000, 5000, 15_000), 5, 'a fresh connection restarts the count');
  assert.equal(dataAgeSec(20_000, 19_000, 2000), 1);
  assert.equal(dataAgeSec(20_000, 30_000, null), 0, 'never negative');
});

test('readyVariant priority: no data 30 s › 15 s › cooling down › auto-start off › ready', () => {
  assert.equal(readyVariant({}), 'ready');
  assert.equal(readyVariant({ autoStart: false }), 'manual');
  assert.equal(readyVariant({ lockout: true, pedalling: false }), 'ready');
  assert.equal(readyVariant({ autoStart: false, lockout: true, pedalling: true }), 'cooldown');
  // 3.14 (D56): Not now on the auto-start question holds recording off while the rider keeps pedalling
  assert.equal(readyVariant({ lockout: true, notNow: true, pedalling: true }), 'notNow');
  assert.equal(readyVariant({ lockout: true, notNow: true, pedalling: false }), 'ready');
  assert.equal(readyVariant({ lockout: true, notNow: true, pedalling: true, dataAgeSec: 15 }), 'noData');
  assert.equal(readyVariant({ lockout: true, pedalling: true, dataAgeSec: 15 }), 'noData');
  assert.equal(readyVariant({ dataAgeSec: 14.9 }), 'ready');
  assert.equal(readyVariant({ dataAgeSec: 30 }), 'noData30');
  for (const [title, line] of Object.values(READY_COPY)) {
    assert.equal(typeof STRINGS[title], 'string', title);
    assert.equal(typeof STRINGS[line], 'string', line);
  }
});

test('connectSteps: chooser flow, reconnect flow, demo', () => {
  const statuses = (steps) => steps.map((s) => s.status).join(' ');
  const base = { chooser: true, name: 'Toputure TEB6', known: true };
  assert.equal(statuses(connectSteps({ ...base, phase: 'choose' })), 'current todo todo');
  assert.equal(statuses(connectSteps({ ...base, phase: 'link' })), 'done current todo');
  assert.equal(statuses(connectSteps({ ...base, phase: 'read' })), 'done done current');
  assert.equal(connectSteps({ ...base, phase: 'choose' })[0].key, 'connect.step.choose');
  assert.equal(connectSteps({ ...base, known: false, phase: 'choose' })[0].key, 'connect.step.chooseFirst');
  const silent = connectSteps({ ...base, chooser: false, phase: 'link' });
  assert.deepEqual(silent.map((s) => s.key), ['connect.step.reconnecting', 'connect.step.reading']);
  assert.equal(statuses(silent), 'current todo');
  assert.equal(statuses(connectSteps({ ...base, chooser: false, phase: 'read' })), 'done current');
  assert.equal(connectSteps({ ...base, chooser: false, demo: true, phase: 'link' })[0].key, 'connect.step.connecting');
});

test('offlineModel: primary action, hints and the inline error table of UX §5.1.3', () => {
  const never = offlineModel({ known: false, canReconnect: false });
  assert.deepEqual(never.primary, { action: 'connect', key: 'bike.find', icon: 'bluetooth' });
  assert.equal(never.chooseHint, false);
  assert.equal(never.error, null);

  const known = offlineModel({ known: true, canReconnect: false });
  assert.equal(known.primary.key, 'bike.connect');
  assert.equal(known.chooseHint, true);
  assert.equal(known.chooseOther, false);

  const held = offlineModel({ known: true, canReconnect: true });
  assert.deepEqual(held.primary, { action: 'reconnect', key: 'bike.reconnect', icon: 'refresh' });
  assert.equal(held.chooseOther, true);
  assert.equal(held.chooseHint, false);

  const cancelled = offlineModel({ known: false, canReconnect: false, errorCode: 'cancelled' });
  assert.deepEqual(cancelled.error, { key: 'err.cancelled', plain: true });
  assert.deepEqual(cancelled.errorActions, []);

  assert.deepEqual(offlineModel({ known: true, canReconnect: false, errorCode: 'permission' }).errorActions, ['fix']);
  assert.deepEqual(offlineModel({ known: true, canReconnect: false, errorCode: 'permission-location' }).error,
    { key: 'err.permissionLegacy', plain: false });
  const gatt = offlineModel({ known: true, canReconnect: true, errorCode: 'gatt' });
  assert.equal(gatt.primary.key, 'common.tryAgain');
  assert.equal(gatt.primary.action, 'reconnect');
  assert.deepEqual(gatt.errorActions, ['diagnostics']);
  assert.equal(offlineModel({ known: true, canReconnect: false, errorCode: 'timeout' }).primary.key, 'common.tryAgain');
  assert.deepEqual(offlineModel({ known: true, canReconnect: false, errorCode: 'no-service' }).errorActions,
    ['showAll', 'diagnostics']);
  assert.equal(offlineModel({ known: true, canReconnect: false, errorCode: 'bt-off' }).error.key, 'err.btOff');
  assert.equal(offlineModel({ known: true, canReconnect: false, errorCode: 'unsupported' }).error, null);
  assert.equal(offlineModel({ known: true, canReconnect: true, errorCode: 'gatt', demo: true }).error, null,
    'the simulator never shows connect errors');
});

test('unsupportedModel variants (https, no adapter, iPhone, Android in another browser)', () => {
  assert.deepEqual(unsupportedModel({ hasBluetooth: true, secure: false }),
    { title: 'unsup.httpsTitle', body: 'unsup.httpsBody', extra: null, openChrome: false });
  assert.equal(unsupportedModel({ hasBluetooth: true, secure: true, noAdapter: true }).title, 'unsup.noAdapterTitle');
  const ios = unsupportedModel({ hasBluetooth: false, secure: true, ios: true });
  assert.equal(ios.title, 'unsup.title');
  assert.equal(ios.extra, 'unsup.ios');
  assert.equal(unsupportedModel({ hasBluetooth: false, secure: true, android: true }).openChrome, true);
  assert.equal(unsupportedModel({ hasBluetooth: false, secure: true }).openChrome, false);
});

test('liveParts: "80 rpm" · "92" · "148 W" + est., parts left out without data', () => {
  assert.deepEqual(liveParts({ cadence: 80.4, heartRate: 92, power3s: 147.7 }, 'estimate'),
    { cadence: '80 rpm', hr: '92', power: '148 W', est: true });
  assert.deepEqual(liveParts({ cadence: 0, heartRate: null, power3s: 0 }, 'bike'),
    { cadence: '0 rpm', hr: null, power: '0 W', est: false });
  assert.deepEqual(liveParts({ cadence: null, heartRate: null, power3s: 120 }, null),
    { cadence: null, hr: null, power: null, est: false });
  assert.deepEqual(liveParts(null, 'estimate'), { cadence: null, hr: null, power: null, est: true });
});

// ---- week card --------------------------------------------------------------------------------------------------

test('streakLine wording (UX §5.1.4)', () => {
  const week = { daysLeft: 4, minutes: 30 };
  assert.deepEqual(streakLine({ days: 0, todayCounted: false, weeks: 0, thisWeekMet: false }, week),
    { title: 'Ride today to start a streak', sub: '' });
  assert.deepEqual(streakLine({ days: 3, todayCounted: false, weeks: 0, thisWeekMet: false }, week),
    { title: '3-day streak', sub: 'Ride or work out today to make it 4' });
  assert.deepEqual(streakLine({ days: 4, todayCounted: true, weeks: 0, thisWeekMet: false }, week),
    { title: '4-day streak', sub: 'Back tomorrow to make it 5' });
  const monday = { daysLeft: 7, minutes: 0 };
  assert.deepEqual(streakLine({ days: 0, todayCounted: false, weeks: 0, thisWeekMet: false }, monday),
    { title: 'New week, fresh ring.', sub: '' });
  assert.equal(streakLine({ days: 0, todayCounted: false, weeks: 2, thisWeekMet: false }, monday).title,
    'Ride today to start a streak', 'last week met: no "fresh ring" line');
});

test('weekModel: ring, lines, day strip; demo rides never count', () => {
  const now = at(2026, 11, 25, 18);                       // Wednesday
  const rides = [
    ride(at(2026, 11, 23, 9), 30), ride(at(2026, 11, 24, 19), 20), ride(at(2026, 11, 25, 7), 15),
    ride(at(2026, 11, 25, 8), 600, { source: 'sim' }),    // demo
  ];
  const m = weekModel(rides, { weeklyMinutes: 150, now, locale: 'en-GB' });
  assert.equal(m.value, 65);
  assert.equal(m.goal, 150);
  assert.equal(m.done, false);
  assert.ok(Math.abs(m.pct - 65 / 150) < 1e-9);
  assert.equal(m.big, '85 min to go');
  assert.equal(m.sub, '5 days left · about 17 min a day');
  assert.equal(m.compact, '65 of 150 min this week');
  assert.deepEqual(m.streak, { title: '3-day streak', sub: 'Back tomorrow to make it 4' });
  assert.deepEqual(m.days.map((d) => d.letter), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  assert.deepEqual(m.days.map((d) => d.done), [true, true, true, false, false, false, false]);
  assert.deepEqual(m.days.map((d) => d.today), [false, false, true, false, false, false, false]);

  const met = weekModel([...rides, ride(at(2026, 11, 25, 12), 97)], { weeklyMinutes: 150, now, locale: 'en-GB' });
  assert.equal(met.done, true);
  assert.equal(met.pct, 1, 'the ring never draws a second lap');
  assert.equal(met.big, 'Goal done — 162 of 150 min');
  assert.equal(met.sub, '5 days left this week');

  const sunday = weekModel(rides, { weeklyMinutes: 150, now: at(2026, 11, 29, 10), locale: 'en-GB' });
  assert.equal(sunday.sub, 'Last day of the week');
  const sundayMet = weekModel([...rides, ride(at(2026, 11, 29, 9), 120)], { weeklyMinutes: 150, now: at(2026, 11, 29, 10) });
  assert.equal(sundayMet.sub, 'Last day of the week');

  const empty = weekModel([], { weeklyMinutes: 150, now: at(2026, 11, 30, 10) });   // Monday, nothing ridden
  assert.equal(empty.value, 0);
  assert.equal(empty.big, '150 min to go');
  assert.equal(empty.streak.title, 'New week, fresh ring.');
});

test('greetingText and greetDate', () => {
  assert.equal(greetingText('', at(2026, 11, 25, 8)), 'Good morning');
  assert.equal(greetingText('  Alex ', at(2026, 11, 25, 13)), 'Good afternoon, Alex');
  assert.equal(greetingText('Alex', at(2026, 11, 25, 18)), 'Good evening, Alex');
  assert.equal(greetingText(null, at(2026, 11, 25, 23)), 'Hello');
  assert.equal(greetDate(at(2026, 11, 25, 18), 'en-GB'), 'Wednesday 25 November');
});

test('lastRideText uses the newest non-demo ride', () => {
  const now = at(2026, 11, 25, 18);
  assert.equal(lastRideText([], now), 'No rides yet');
  assert.equal(lastRideText([ride(at(2026, 11, 25, 9), 5, { source: 'sim' })], now), 'No rides yet');
  assert.equal(lastRideText([ride(at(2026, 11, 20, 9), 30), ride(at(2026, 11, 24, 9), 30)], now), 'Last ride yesterday');
  assert.equal(lastRideText([ride(at(2026, 11, 25, 7), 30)], now), 'Last ride today');
  assert.equal(inlineDay('Mon 24 Nov'), 'Mon 24 Nov');
});

test('installEligible (UX §5.10)', () => {
  const now = 100 * DAY;
  const ok = { rideCount: 1, canPrompt: true, installed: false, standalone: false, dismissedAt: null, now };
  assert.equal(installEligible(ok), true);
  assert.equal(installEligible({ ...ok, rideCount: 0 }), false);
  assert.equal(installEligible({ ...ok, canPrompt: false }), false);
  assert.equal(installEligible({ ...ok, installed: true }), false);
  assert.equal(installEligible({ ...ok, standalone: true }), false);
  assert.equal(installEligible({ ...ok, dismissedAt: now - 29 * DAY }), false);
  assert.equal(installEligible({ ...ok, dismissedAt: now - 30 * DAY }), true);
});

test('momentum.ui memory: merge, bad data, storage failures', () => {
  const data = new Map();
  const storage = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, v) };
  assert.deepEqual(readUi(storage), {});
  writeUi({ swipeHints: 2 }, storage);
  assert.deepEqual(writeUi({ cmLevel: true }, storage), { swipeHints: 2, cmLevel: true });
  assert.deepEqual(JSON.parse(data.get(UI_KEY)), { swipeHints: 2, cmLevel: true });
  data.set(UI_KEY, '{not json');
  assert.deepEqual(readUi(storage), {});
  data.set(UI_KEY, '[1,2]');
  assert.deepEqual(readUi(storage), {});
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.deepEqual(readUi(broken), {});
  assert.deepEqual(writeUi({ cmLevel: true }, broken), { cmLevel: true });
  assert.deepEqual(readUi(null), {});
});

// ---- goal wording and goal sheet helpers (js/ui/sheets.js) --------------------------------------------------------

test('stepper ranges come from GOAL_LIMITS (UX §5.1.5)', () => {
  assert.deepEqual(stepperRange('time'), { min: 5, max: 240, step: 5 });
  assert.deepEqual(stepperRange('distance'), { min: 1, max: 200, step: 1 });
  assert.deepEqual(stepperRange('kcal'), { min: 50, max: 2000, step: 50 });
  assert.deepEqual(stepperRange('zone'), { min: 10, max: 120, step: 5 });
  assert.equal(stepperRange('free'), null);
  assert.equal(clampStep(33, stepperRange('time')), 35);
  assert.equal(clampStep(1, stepperRange('time')), 5);
  assert.equal(clampStep(999, stepperRange('kcal')), 1000);
  assert.equal(clampStep(5000, stepperRange('kcal')), 2000);
  assert.equal(clampStep(Number.NaN, stepperRange('zone')), 10);
  assert.deepEqual(GOAL_CHIPS.distance.imperial, [3, 5, 10, 15, 20]);
});

test('initialPicks / goalFromPicks round-trip, imperial distance in whole miles', () => {
  assert.equal(goalTab({ type: 'kcal', value: 300 }), 'kcal');
  assert.equal(goalTab(null), 'free');
  assert.deepEqual(initialPicks(null, 'metric'), { time: 30, distance: 10, kcal: 300, zoneMin: 30, zone: null,
    zoneBy: 'power' });   // 2.11.0: the Zone tab's Power · Heart rate
  assert.equal(initialPicks(null, 'imperial').distance, 5);
  const zone = initialPicks({ type: 'zone', value: 2700, zone: 3 }, 'metric');
  assert.equal(zone.zone, 3);
  assert.equal(zone.zoneMin, 45);
  assert.deepEqual(goalFromPicks('zone', zone, 'metric'), { type: 'zone', value: 2700, zone: 3 });
  assert.equal(goalFromPicks('zone', { ...zone, zone: null }, 'metric'), null);
  assert.deepEqual(goalFromPicks('time', { time: 45 }, 'metric'), { type: 'time', value: 2700, zone: null });
  assert.deepEqual(goalFromPicks('kcal', { kcal: 500 }, 'metric'), { type: 'kcal', value: 500, zone: null });
  assert.deepEqual(goalFromPicks('free', {}, 'metric'), { type: 'free', value: null, zone: null });
  const mi = goalFromPicks('distance', { distance: 5 }, 'imperial');
  assert.equal(mi.type, 'distance');
  assert.ok(Math.abs(mi.value - 5 * unitMetres('imperial')) < 0.01);
  assert.equal(initialPicks(mi, 'imperial').distance, 5);
  assert.equal(initialPicks({ type: 'distance', value: 15000 }, 'metric').distance, 15);
});

test('distanceMinutes: "About {m} min at 80 rpm" rounds to 5', () => {
  assert.equal(distanceMinutes(10_000), 30);
  assert.equal(distanceMinutes(5 * unitMetres('imperial')), 25);
  assert.equal(distanceMinutes(1000), 5);
  assert.equal(distanceMinutes(null), null);
});

test('recipe and zone wording with the UX example numbers (FTP 200, level 8 of 16)', () => {
  assert.equal(recipeText({ lowW: 150, highW: 180 }, { levels: 16, calibrationPct: 100, currentLevel: 8 }),
    '78–85 rpm at level 9');
  assert.equal(recipeText(null), null);
  const z3 = zoneOption(3, TEB6);
  assert.equal(z3.key, 'p3');
  assert.equal(z3.title, 'Zone 3 · Tempo — comfortably hard');
  assert.equal(z3.sub, '150–179 W · 78–85 rpm at level 9');
  assert.equal(z3.todaySub, 'Comfortably hard · 150–179 W · 78–85 rpm at level 9');
  assert.equal(zoneOption(1, TEB6).sub, '< 110 W · 50–90 rpm at level 1');
  assert.equal(zoneOption(2, TEB6).sub, '110–149 W · 74–87 rpm at level 6');
  assert.equal(zoneOption(3, { ...TEB6, power: 'bike' }).sub, '150–179 W', 'no recipe for bike power');
  assert.equal(zoneOption(3, { ...TEB6, ftp: null }).todaySub, 'Comfortably hard');
});

test('todayOption per goal type (UX §5.1.5 table)', () => {
  assert.deepEqual(todayOption(null, TEB6),
    { icon: 'infinity', zone: null, title: 'Free ride', sub: 'Ride as long as you like — the ring shows your week.' });
  assert.deepEqual(todayOption({ type: 'time', value: 1800 }, TEB6),
    { icon: 'clock', zone: null, title: '30 minutes', sub: "Pauses don't count." });
  assert.deepEqual(todayOption({ type: 'distance', value: 10_000 }, TEB6),
    { icon: 'route', zone: null, title: '10 km', sub: 'About 30 min at 80 rpm' });
  assert.equal(todayOption({ type: 'distance', value: 10_000 }, { ...TEB6, speed: 'virtual' }).sub,
    'Counted from your virtual speed (est.)');
  assert.equal(todayOption({ type: 'distance', value: 10_000 }, { ...TEB6, hasCadence: false }).sub,
    "Counted from your bike's distance");
  assert.equal(todayOption({ type: 'distance', value: 8046.72 }, { ...TEB6, units: 'imperial' }).title, '5 mi');
  assert.deepEqual(todayOption({ type: 'kcal', value: 300 }, TEB6),
    { icon: 'flame', zone: null, title: '300 kcal', sub: 'Counted from your estimated power' });
  assert.equal(todayOption({ type: 'kcal', value: 300 }, { ...TEB6, kcal: 'hr' }).sub, 'Counted from your heart rate');
  assert.equal(todayOption({ type: 'kcal', value: 300 }, { ...TEB6, kcal: 'bike' }).sub, "Counted from your bike's calories");
  assert.equal(todayOption({ type: 'kcal', value: 300 }, { ...TEB6, kcal: 'power', power: 'bike' }).sub, '');
  assert.deepEqual(todayOption({ type: 'zone', value: 1800, zone: 3 }, TEB6), {
    icon: 'target', zone: 'p3', title: '30 min · Zone 3 Tempo',
    sub: 'Comfortably hard · 150–179 W · 78–85 rpm at level 9',
  });
});

test('goalEnv assumes the TEB6 while the bike is unknown and reads the frozen sources otherwise', () => {
  const settings = { units: 'metric', profile: { weightKg: 75, ftp: null }, bike: { levels: 16, level: 8, powerCalibration: 100 } };
  const idle = goalEnv({ settings, recorder: { state: 'idle', sources: { power: null, speed: null, kcal: null }, level: 8 },
    bike: { state: 'idle', capabilities: {} } });
  assert.equal(idle.known, false);
  assert.equal(idle.power, 'estimate');
  assert.equal(idle.ftp, 150, 'provisional FTP: 2 W/kg × 75 kg (D1)');
  const noPower = goalEnv({ settings, recorder: { state: 'idle', sources: { power: null, speed: 'bike', kcal: null }, level: 8 },
    bike: { state: 'connected', capabilities: { speed: true } } });
  assert.equal(noPower.known, true);
  assert.equal(noPower.power, null);
  assert.equal(noPower.hasCadence, false);
});

test('Today chips and which one is pressed', () => {
  const chips = todayChips('metric');
  assert.deepEqual(chips.map((c) => c.label), ['Free ride', '20 min', '30 min', '45 min', '10 km', '300 kcal', 'Zone…', 'Custom…']);
  assert.deepEqual(chips.find((c) => c.id === 'zone'), { id: 'zone', label: 'Zone…', goal: null, tab: 'zone' });
  assert.equal(todayChips('imperial')[4].label, '5 mi');
  assert.equal(pressedChipId(null, chips), 'free');
  assert.equal(pressedChipId({ type: 'time', value: 1800 }, chips), 'time30');
  assert.equal(pressedChipId({ type: 'distance', value: 10_000 }, chips), 'distance');
  assert.equal(pressedChipId({ type: 'time', value: 3600 }, chips), 'custom');
  assert.equal(pressedChipId({ type: 'zone', value: 1800, zone: 2 }, chips), 'zone');
  const mi = todayChips('imperial');
  assert.equal(pressedChipId({ type: 'distance', value: 8046.72 }, mi), 'distance');
});

test('recoveryText: body from snapshot.preview, stale after 6 h', () => {
  const now = at(2026, 11, 25, 18, 30);
  const snap = { startedAt: at(2026, 11, 25, 18, 12), savedAt: now - 60_000,
    preview: { movingSec: 1421, distanceM: 11_254, kcal: 238.4 } };
  const r = recoveryText(snap, { units: 'metric', now });
  assert.equal(r.stale, false);
  assert.match(r.body, /^Unfinished ride from today, .+ — 23:41 · 11\.25 km · 238 kcal\.$/);
  assert.equal(recoveryText({ ...snap, savedAt: now - RECOVERY_STALE_MS - 1 }, { now }).stale, true);
  const bare = recoveryText({ startedAt: now - 2 * DAY }, { now });
  assert.equal(bare.stale, true);
  assert.doesNotMatch(bare.body, /NaN|undefined/);
  assert.match(recoveryText({ ...snap, preview: null }, { now }).body, /— -- · -- · -- kcal\.$/);
});

// ---- press-and-hold repeat ----------------------------------------------------------------------------------------

function pointer(type, props = {}) {
  const e = new Event(type);
  for (const [k, v] of Object.entries({ isPrimary: true, pointerId: 1, pointerType: 'touch', button: 0, ...props })) {
    Object.defineProperty(e, k, { value: v });
  }
  return e;
}

test('pressRepeat: tap steps once, a hold repeats 4 / s after 500 ms, its click is swallowed, scrolls do nothing', (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  // The click-swallow window uses performance.now(): freeze it, or a slow machine (> 400 ms between the release and
  // its click) lets the swallowed click step once more and the test flakes.
  t.mock.method(performance, 'now', () => 10_000);
  const hadWindow = 'window' in globalThis;
  globalThis.window ??= new EventTarget();
  t.after(() => {
    mock.timers.reset();
    if (!hadWindow) delete globalThis.window;
  });
  const button = new EventTarget();
  button.getAttribute = () => null;
  let steps = 0;
  const dispose = pressRepeat(button, () => { steps += 1; }, { guardMs: 0 });

  button.dispatchEvent(pointer('pointerdown'));
  window.dispatchEvent(pointer('pointerup'));
  button.dispatchEvent(new Event('click'));
  assert.equal(steps, 1, 'a tap steps on its click');

  button.dispatchEvent(pointer('pointerdown', { pointerId: 2 }));
  mock.timers.tick(499);
  assert.equal(steps, 1);
  mock.timers.tick(1);
  assert.equal(steps, 2, 'first repeat after 500 ms');
  mock.timers.tick(750);
  assert.equal(steps, 5, 'then every 250 ms');
  window.dispatchEvent(pointer('pointerup', { pointerId: 2 }));
  button.dispatchEvent(new Event('click'));
  mock.timers.tick(1000);
  assert.equal(steps, 5, 'released: no more steps, the click of the hold is swallowed');

  button.dispatchEvent(pointer('pointerdown', { pointerId: 3 }));
  window.dispatchEvent(pointer('pointercancel', { pointerId: 3 }));
  mock.timers.tick(1000);
  assert.equal(steps, 5, 'a press that became a scroll does nothing');

  button.dispatchEvent(new Event('click'));
  assert.equal(steps, 6, 'keyboard / TalkBack activation steps');

  let limited = 0;
  const off = pressRepeat(button, () => { limited += 1; return limited < 3; }, { guardMs: 0 });
  dispose();
  button.dispatchEvent(pointer('pointerdown', { pointerId: 4 }));
  mock.timers.tick(500);
  for (let i = 0; i < 12; i += 1) mock.timers.tick(250);
  window.dispatchEvent(pointer('pointerup', { pointerId: 4 }));
  assert.equal(limited, 3, 'onStep() returning false ends the repeat');
  assert.equal(steps, 6, 'disposed: the first stepper no longer listens');
  off();
});

test('pressRepeat guards quick double taps', () => {
  const button = new EventTarget();
  button.getAttribute = () => null;
  let steps = 0;
  const off = pressRepeat(button, () => { steps += 1; }, { guardMs: 10_000 });
  button.dispatchEvent(new Event('click'));
  button.dispatchEvent(new Event('click'));
  assert.equal(steps, 1);
  off();
});

// ---- #/ride view switch ------------------------------------------------------------------------------------------

test('modeFor / switchPlan: live while riding or paused, home after finish (held briefly) or discard', () => {
  assert.equal(modeFor('riding'), 'live');
  assert.equal(modeFor('paused'), 'live');
  assert.equal(modeFor('idle'), 'home');
  assert.equal(modeFor('finished'), 'home');
  assert.equal(switchPlan('home', { state: 'riding' }), 'now');
  assert.equal(switchPlan('live', { state: 'paused' }), 'none');
  assert.equal(switchPlan('live', { state: 'finished' }), 'later');
  assert.equal(switchPlan('live', { state: 'idle' }), 'now');
  assert.equal(switchPlan('home', { state: 'idle' }), 'none');
  assert.equal(switchPlan(null, { state: 'idle' }), 'now');
});

// ---- copy keys -------------------------------------------------------------------------------------------------------

test('every string key used by the home modules exists in js/ui/strings.js', () => {
  const files = ['../js/ui/views/ride-home.js', '../js/ui/sheets.js', '../js/ui/views/ride.js'];
  const keys = new Set();
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.-]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\['([a-z]+\.[a-zA-Z0-9_.]+)',\s*'(?:off|ok|warn)'\]/g)) keys.add(m[1]);   // pill keys
    for (const m of src.matchAll(/\bkey:\s*'([a-z]+\.[a-zA-Z0-9_.]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/textBtn\('([a-zA-Z0-9_.]+)'/g)) keys.add(m[1]);
  }
  for (const g of ['morning', 'afternoon', 'evening', 'night']) keys.add(`home.greet.${g}`);
  for (const tab of ['free', 'time', 'distance', 'kcal', 'zone']) keys.add(`goalSheet.tab.${tab}`);
  for (const n of [1, 2, 3, 4, 5]) keys.add(`help.${n}`);
  for (const k of ['err.cancelled', 'err.permission', 'err.permissionLegacy', 'err.btOff', 'err.gatt', 'err.timeout',
    'err.noService', 'unsup.title', 'unsup.body', 'unsup.ios', 'unsup.httpsTitle', 'unsup.httpsBody',
    'unsup.noAdapterTitle', 'unsup.noAdapterBody', 'asleep.title', 'lost.title', 'asleep.line', 'lost.line',
    'week.done', 'week.compact', 'streak.tomorrow', 'streak.makeIt', 'sr.levelUp', 'sr.levelDown', 'goalSheet.title',
    'goalSheet.titlePaused', 'unit.km', 'unit.mi', 'bike.find', 'bike.connect', 'bike.reconnect', 'common.tryAgain']) {
    keys.add(k);
  }
  assert.ok(keys.size > 80, `scanned ${keys.size} keys`);
  const missing = [...keys].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
});
