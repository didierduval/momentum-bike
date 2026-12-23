// Unit tests for js/core/settings.js (run: npm test).
// Covers the v2 defaults, every row of the CONTRACT_CHANGES §1.2 validation table, ride goals (§1.3),
// the v1 → v2 migration (§1.4) and the derived helpers (§1.5, ARCHITECTURE §10 D1); 2.0 adds the strength workout
// options and display.figures, 2.1 goals.strengthDays (PLAN §3.8: additive, SETTINGS_VERSION stays 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/core/settings.js';
import { HEALTH_DEFAULTS } from '../js/core/health-settings.js';
import { TOUR_DEFAULTS } from '../js/core/tour-settings.js';

const { DEFAULT_SETTINGS, mergeSettings, validateRideGoal } = S;
const NOW_YEAR = 2026;
const merge = (saved) => mergeSettings(saved, { nowYear: NOW_YEAR });
const get = (obj, path) => path.split('.').reduce((o, k) => o[k], obj);
const nest = (path, value) => path.split('.').reduceRight((acc, k) => ({ [k]: acc }), value);

/** Merge `{ a: { b: input } }` for each [input, expected] pair and check what comes back at `a.b`. */
function check(path, cases) {
  for (const [input, expected] of cases) {
    assert.deepEqual(get(merge(nest(path, input)), path), expected, `${path} = ${String(input)}`);
  }
}

function isDeepFrozen(obj) {
  return Object.isFrozen(obj)
    && Object.values(obj).every((v) => v === null || typeof v !== 'object' || isDeepFrozen(v));
}

const V2_DEFAULTS = {
  version: 2,
  onboarded: false,
  profileSkipped: false,
  units: 'metric',
  language: 'auto',
  // 2.3.1 workouts only (PLAN §1.4 H3); 3.2 every kind of activity (ARCHITECTURE §10 D48)
  activities: { bike: true, outdoor: true, machines: true, strength: true, stretch: true, mobility: true, yoga: true, pilates: true },
  profile: {
    name: '', weightKg: 75, heightCm: 175, birthYear: null, sex: null,
    ftp: null, ftpSource: null, ftpSetAt: null, maxHr: null, restHr: null, hrZoneMethod: 'max',
    birthDate: null, lifestyle: 'sit',   // weight control (D54): the date of birth, everyday life
    heightSet: false,   // 4.0 (D60): the rider gave the height
  },
  goals: {
    weeklyMinutes: 150, ride: { type: 'free', value: null, zone: null }, reminders: { days: [], time: '18:00' },
    race: null,   // 1.4 race your past self (D24; tests/ghost.test.mjs races it)
    strengthDays: 2,   // 2.1 strength days a week (PLAN §3.8, D38)
    week: [null, null, null, null, null, null, null],   // 2.4 My week (CONTRACT_CHANGES §1.8)
    weight: null, weighIn: { days: [], time: '07:30' },   // weight control (D54): the goal weight, the weigh-in reminder
    remindText: '',   // 3.15 (D58): the workout reminder's own words (tests/screen-config.test.mjs)
  },
  ride: { autoStart: true, autoStartMode: 'ask', autoStartSec: 4, autoStartWaitSec: 6,   // 3.14.1 (D56) how pedalling starts
    autoPause: true, autoLapKm: 0, autoLapMin: 0, autoLock: false,
    lapRace: 'off', lapNext: null, raceView: 'track' },   // 2.10.0 race a lap (tests/rides-2-10.test.mjs); 2.14.1 the next ride's laps
  feedback: { sounds: true, haptics: true, voice: false, voiceEvery: '5min', beat: false },   // beat: 1.3 (UX §7.24)
  alerts: { timeOn: false, timeMin: 10, distanceOn: false, distanceM: null, screen: true, sound: true, voice: false,
    vibrate: true, notify: false,   // 1.1 interval alerts (D15; tests/alerts.test.mjs validates them)
    timeLap: false, distanceLap: false,   // 2.10.0 alerts that start a lap
    hrOn: false, hrBpm: 160 },            // 2.11.0 the heart-rate alert (tests/hr-2-11.test.mjs)
  display: { keepAwake: true, primary: 'power', numberSize: 'm', fullscreen: false, layout: null, theme: 'dark',
    zoneColors: 'standard',   // 1.5 colour-blind zone colours (D31; tests/zones.test.mjs validates them)
    figures: 'animated',      // 2.0 exercise pictures (D37)
    figureLook: 'person',     // 4.22 who shows them (D87)
    accent: 'sunset',         // 3.7 Settings › Appearance › Accent colour (D53; tests/appearance-3-7.test.mjs)
    // 3.15 (D58; tests/screen-config.test.mjs): the ride screen's pages, the floating and notification numbers, the widget
    tileStart: {},
    pages: { off: [], now: null, ride: null, lapsMini: true, graphWindow: 'whole', graphLanes: ['hr', 'cadence', 'level'],
      graphZones: 'auto', lapStats: null, lapTable: true },
    float: null, notify: ['power', 'heartRate', 'cadence', 'distance'], widget: ['week', 'start'],
    shortcuts: null },   // 4.16: the app icon's shortcuts, null = the default (tests/widgets-shortcuts-4-16.test.mjs)
  bike: {
    lastId: null, lastName: null, levels: 16, level: 8, powerSource: 'auto', powerCalibration: 100,
    speedSource: 'bike', calorieSource: 'power', wheelMm: 2105, demo: false,
  },
  hrm: { lastId: null, lastName: null },
  data: { lastBackupAt: null, ftpDismissedW: null },
  training: { custom: [], plan: null },   // 1.3 (D20)
  scenic: { videoId: null, recent: [], refKmh: 25 },   // 1.5 scenic video rides (D30; tests/scenic.test.mjs validates it)
  strength: { prepSec: 10, autoNext: true, repSets: 'tap', restSetSec: 60, restMoveSec: 90, weightStep: 1, switchSec: 5,
    adjustSec: 15 },   // 2.0; 3.4 switchSec; 3.6 adjustSec
  health: HEALTH_DEFAULTS,   // 4.0 (D59; tests/health-base-4-0.test.mjs and each tracker's test)
  tour: TOUR_DEFAULTS,   // 4.10 (D74; tests/tour-4-10.test.mjs)
};

// ---- defaults -------------------------------------------------------------------------------

test('DEFAULT_SETTINGS: exactly the v2 object of CONTRACT_CHANGES §1.1, without powerScale', () => {
  assert.deepEqual(DEFAULT_SETTINGS, V2_DEFAULTS);
  assert.equal(S.SETTINGS_VERSION, 2);
  assert.equal(Object.hasOwn(DEFAULT_SETTINGS.bike, 'powerScale'), false);
});

test('DEFAULT_SETTINGS and the tables are deep-frozen', () => {
  for (const table of [DEFAULT_SETTINGS, S.LIMITS, S.GOAL_LIMITS, S.OPTIONS]) assert.ok(isDeepFrozen(table));
  assert.throws(() => { DEFAULT_SETTINGS.profile.ftp = 250; }, TypeError);
  assert.equal(DEFAULT_SETTINGS.profile.ftp, null);
});

test('mergeSettings: garbage in → fresh, mutable defaults', () => {
  for (const v of [undefined, null, 42, 'x', true, [], [1, 2], () => {}, new Date(0), new Map()]) {
    const s = merge(v);
    assert.deepEqual(s, V2_DEFAULTS);
    assert.notEqual(s, DEFAULT_SETTINGS);
    assert.notEqual(s.goals.ride, DEFAULT_SETTINGS.goals.ride);
    assert.equal(Object.isFrozen(s) || Object.isFrozen(s.profile), false);
  }
  assert.deepEqual(merge(DEFAULT_SETTINGS), V2_DEFAULTS);
  assert.deepEqual(mergeSettings({}), V2_DEFAULTS);
  assert.deepEqual(mergeSettings({}, null), V2_DEFAULTS);
});

test('mergeSettings: a valid v2 object round-trips unchanged', () => {
  const custom = {
    version: 2, onboarded: true, profileSkipped: true, units: 'imperial', language: 'de',
    activities: { bike: false, outdoor: true, machines: false, strength: true, stretch: false, mobility: false, yoga: true, pilates: true },
    profile: {
      name: 'Alex', weightKg: 78.5, heightCm: 181, birthYear: 1981, sex: 'female', ftp: 175,
      ftpSource: 'suggested', ftpSetAt: 1_764_000_000_000, maxHr: 182, restHr: 52, hrZoneMethod: 'hrr',
      birthDate: '1981-03-14', lifestyle: 'mixed',   // weight control (D54)
      heightSet: true,   // 4.0 (D60)
    },
    goals: {
      weeklyMinutes: 200, ride: { type: 'zone', value: 2700, zone: 3 },
      weight: { kg: 72.5, by: 'date', date: '2027-03-01', rateKg: null, fromKg: 78.5, fromAt: 1_764_000_000_000 },
      weighIn: { days: ['MO', 'TH'], time: '06:45' },
      reminders: { days: ['MO', 'WE', 'FR'], time: '07:30' },
      race: { rideId: 'r1764000000000', distanceM: 16093.44 },
      strengthDays: 3,
      week: [{ type: 'strength', id: 'st-core-10' }, null, { type: 'ride', sec: 1800 }, null,
        { type: 'bike', id: 'steady-30' }, { type: 'strength', id: 'sw-sam1' }, null],
      remindText: 'Leg day, no excuses',   // 3.15 (D58)
    },
    ride: { autoStart: false, autoStartMode: 'tap', autoStartSec: 12, autoStartWaitSec: 20, autoPause: true,
      autoLapKm: 8.04672, autoLapMin: 0, autoLock: true, lapRace: 'fastest',
      lapNext: { km: 2.5, min: 0 }, raceView: 'gap' },
    feedback: { sounds: false, haptics: false, voice: true, voiceEvery: 'lap', beat: true },
    alerts: { timeOn: true, timeMin: 15, distanceOn: true, distanceM: 804.672, screen: false, sound: true, voice: true,
      vibrate: false, notify: true, timeLap: true, distanceLap: false, hrOn: true, hrBpm: 152 },
    display: { keepAwake: false, primary: 'hr', numberSize: 'l', fullscreen: true, layout: null, theme: 'light',
      zoneColors: 'cb', figures: 'still', figureLook: 'simple', accent: 'violet',
      // 3.15 (D58): every choice away from its default
      tileStart: { power: 'avg30', heartRate: 'lap' },
      pages: { off: ['graph'], now: ['heartRate', 'power', 'cadence'], ride: ['avgPower', 'distance', 'timeInZones'],
        lapsMini: false, graphWindow: 'last10', graphLanes: ['hr'], graphZones: 'hr', lapStats: ['avgHr', 'avgPower'],
        lapTable: false },
      float: ['time', 'heartRate', 'power'], notify: ['heartRate', 'speed'], widget: ['week', 'streak', 'next', 'start'],
      shortcuts: ['water', 'scan', 'workout'] },   // 4.16
    bike: {
      lastId: 'aGVsbG8=', lastName: 'Toputure TEB6', levels: 24, level: 13, powerSource: 'estimate',
      powerCalibration: 115, speedSource: 'power', calorieSource: 'hr', wheelMm: 2096, demo: true,
    },
    hrm: { lastId: 'c3RyYXA=', lastName: 'HRM-Pro' },
    data: { lastBackupAt: 1_763_000_000_000, ftpDismissedW: 186 },
    // 4.0 (D59): every tracker's settings away from their defaults
    health: {
      tiles: { order: ['water', 'food'], off: ['coach'] },
      water: { ...HEALTH_DEFAULTS.water, goalMl: 2400, glassMl: 300 },
      food: { ...HEALTH_DEFAULTS.food, goalKcal: 2150 },
      fasting: { ...HEALTH_DEFAULTS.fasting, plan: '16:8' },
      supplements: { ...HEALTH_DEFAULTS.supplements, lowStock: false },
      height: { ...HEALTH_DEFAULTS.height },
      ai: { ...HEALTH_DEFAULTS.ai, provider: 'gemini' },
      setup: { ...HEALTH_DEFAULTS.setup, at: 1_764_000_000_000, goals: ['muscle', 'move'], days: ['MO', 'TH'], minutes: 30,
        likes: ['strength', 'walk'], work: { kind: 'fixed', from: '08:00', to: '16:30' }, card: false },   // 4.9 (D72)
      social: { session: 'friends', achievement: 'me', goal: 'all', cheers: false },   // 4.12 (D76)
    },
    training: {   // 1.3 (D20): your own workouts and the plan you follow
      custom: [{ id: 'my-sam1', name: "Sam's hills", note: '', intensity: 'hard', source: 'custom',
        steps: [{ kind: 'warmup', sec: 300, level: 6, offset: null, cadence: [80, 90] },
          { kind: 'work', sec: 120, level: 12, offset: null, cadence: [60, 70] }] }],
      plan: { id: 'ride-45', startedAt: 1_763_000_000_000, days: ['MO', 'WE', 'FR'], done: ['w1s1'], skipped: [] },
    },
    scenic: { videoId: 'M7lc1UVf-VE', recent: [{ id: 'M7lc1UVf-VE', title: 'Alpine pass climb' },
      { id: 'a1B2c3D4e5_', title: null }], refKmh: 25.75 },
    strength: { prepSec: 15, autoNext: false, repSets: 'auto', restSetSec: 45, restMoveSec: 120, weightStep: 2.5,
      switchSec: 15, adjustSec: 8 },   // 3.4 switchSec; 3.6 adjustSec
    tour: { button: false, hint: false, full: false, first: 'done', seen: 1_764_000_000_000, hintFrom: 1_763_900_000_000 },   // 4.10 (D74)
  };
  assert.deepEqual(merge(custom), custom);
  assert.deepEqual(merge(merge(custom)), custom);
  assert.deepEqual(merge(JSON.parse(JSON.stringify(custom))), custom);
});

test('mergeSettings: unknown keys are dropped at every level', () => {
  const s = merge({
    extra: 1, profile: { ftp: 200, nickname: 'x' }, goals: { ride: { type: 'time', value: 1800, note: 'x' } },
    bike: { levels: 16, colour: 'red' }, hrm: { battery: 80 }, data: { foo: true }, display: { zoom: 2 },
  });
  assert.equal(Object.hasOwn(s, 'extra'), false);
  assert.deepEqual(Object.keys(s).sort(), Object.keys(V2_DEFAULTS).sort());
  for (const group of ['profile', 'goals', 'ride', 'feedback', 'alerts', 'display', 'bike', 'hrm', 'data', 'scenic',
    'strength']) {
    assert.deepEqual(Object.keys(s[group]).sort(), Object.keys(V2_DEFAULTS[group]).sort(), group);
  }
  assert.deepEqual(s.goals.ride, { type: 'time', value: 1800, zone: null });
});

test('mergeSettings: never throws on hostile input', () => {
  const evil = { units: 'imperial', get profile() { throw new Error('boom'); } };
  assert.deepEqual(merge(evil), V2_DEFAULTS);
  const trap = new Proxy({}, { get() { throw new Error('trap'); } });
  assert.deepEqual(merge(trap), V2_DEFAULTS);
  const polluted = JSON.parse('{"__proto__":{"units":"imperial"},"profile":{"__proto__":{"ftp":200}}}');
  const s = merge(polluted);
  assert.equal(s.units, 'metric');
  assert.equal(s.profile.ftp, null);
  assert.equal({}.units, undefined);
  assert.equal(Object.getPrototypeOf(s), Object.prototype);
});

// ---- validation table (CONTRACT_CHANGES §1.2) ----------------------------------------------

test('validation: units and display.theme (1.2: it replaces the top-level theme, which was always dark)', () => {
  check('units', [['metric', 'metric'], ['imperial', 'imperial'], ['si', 'metric'], [null, 'metric'], [1, 'metric']]);
  check('display.theme', [['dark', 'dark'], ['light', 'light'], ['system', 'system'], ['Light', 'dark'],
    ['auto', 'dark'], [null, 'dark'], [1, 'dark'], [true, 'dark'], [undefined, 'dark']]);
  const old = merge({ version: 2, theme: 'dark', display: { numberSize: 'l' } });   // a 1.1 object
  assert.equal(Object.hasOwn(old, 'theme'), false, 'the 1.1 top-level theme is dropped');
  assert.deepEqual([old.display.theme, old.display.numberSize], ['dark', 'l']);
  assert.equal(merge({ theme: 'light' }).display.theme, 'dark', 'a stray top-level value is not carried over');
});

test('validation: weight and height clamp; a wrong type takes the default', () => {
  check('profile.weightKg', [
    [72.5, 72.5], [30, 30], [29.9, 30], [10, 30], [250, 250], [300, 250],
    ['80', 75], [NaN, 75], [Infinity, 75], [null, 75],
  ]);
  check('profile.heightCm', [[180, 180], [120, 120], [100, 120], [230, 230], [260, 230], ['x', 175]]);
});

test('validation: name is trimmed and cut to 30 characters', () => {
  check('profile.name', [
    ['  Alex  ', 'Alex'], ['', ''], [42, ''], [null, ''],
    ['A'.repeat(40), 'A'.repeat(30)], [`${'a'.repeat(29)} bcd`, 'a'.repeat(29)],
  ]);
  check('profile.name', [['\u{1F600}'.repeat(31), '\u{1F600}'.repeat(30)]]);   // emoji never cut in half
});

test('validation: birth year must mean an age of 10–100 (nowYear option)', () => {
  check('profile.birthYear', [
    [1981, 1981], [1926, 1926], [1925, null], [2016, 2016], [2017, null],
    [1980.6, 1981], ['1981', null], [null, null],
  ]);
  assert.equal(mergeSettings({ profile: { birthYear: 2016 } }, { nowYear: 2025 }).profile.birthYear, null);
  const year = new Date().getFullYear();
  assert.equal(mergeSettings({ profile: { birthYear: year - 40 } }).profile.birthYear, year - 40);
  assert.equal(mergeSettings({ profile: { birthYear: year - 5 } }).profile.birthYear, null);
  assert.equal(mergeSettings({ profile: { birthYear: year - 40 } }, { nowYear: 'x' }).profile.birthYear, year - 40);
});

test('validation: sex, FTP source and HR-zone method enums', () => {
  check('profile.sex', [['male', 'male'], ['female', 'female'], ['other', null], [null, null]]);
  const source = (ftp, ftpSource) => merge({ profile: { ftp, ftpSource } }).profile.ftpSource;
  assert.equal(source(200, 'user'), 'user');
  assert.equal(source(200, 'suggested'), 'suggested');
  assert.equal(source(200, 'auto'), null);
  assert.equal(source(null, 'user'), null);   // no FTP → no source
  assert.equal(source(700, 'user'), null);    // invalid FTP is dropped with its source
  check('profile.hrZoneMethod', [['max', 'max'], ['hrr', 'hrr'], ['karvonen', 'max'], [null, 'max']]);
  assert.equal(merge({ profile: { hrZoneMethod: 'hrr', restHr: null } }).profile.hrZoneMethod, 'hrr');
});

test('validation: FTP, max HR, resting HR and dismissed FTP are integers in range, else null', () => {
  check('profile.ftp', [
    [250, 250], [50, 50], [49, null], [600, 600], [601, null], [199.6, 200], ['250', null], [0, null],
  ]);
  check('profile.maxHr', [[185, 185], [120, 120], [119, null], [230, 230], [231, null], ['185', null]]);
  check('profile.restHr', [[55, 55], [30, 30], [29, null], [100, 100], [101, null]]);
  check('data.ftpDismissedW', [[186, 186], [50, 50], [49, null], [600, 600], [601, null], ['186', null]]);
});

test('validation: epoch fields must be finite and > 0', () => {
  for (const path of ['profile.ftpSetAt', 'data.lastBackupAt']) {
    check(path, [
      [1_764_000_000_000, 1_764_000_000_000], [0, null], [-1, null], [NaN, null], [Infinity, null],
      ['2026-11-26', null], [null, null],
    ]);
  }
});

test('validation: weekly goal clamps to 30–1200 and rounds to 10', () => {
  check('goals.weeklyMinutes', [
    [150, 150], [155, 160], [154, 150], [30, 30], [25, 30], [1200, 1200], [1300, 1200],
    ['150', 150], [null, 150],
  ]);
});

test('validation: an invalid ride goal becomes the free goal', () => {
  const free = { type: 'free', value: null, zone: null };
  check('goals.ride', [
    [{ type: 'time', value: 1800 }, { type: 'time', value: 1800, zone: null }],
    [{ type: 'walk', value: 10 }, free], [null, free], ['zone', free], [[], free],
  ]);
});

test('validation: goals.race (1.4) — null or { rideId, distanceM }; a bad id or distance → no race', () => {
  const race = (v) => merge({ goals: { race: v } }).goals.race;
  assert.equal(race(undefined), null);
  assert.deepEqual(race({ rideId: 'r1', distanceM: 10000 }), { rideId: 'r1', distanceM: 10000 });
  assert.deepEqual(race({ rideId: 'r1', distanceM: null }), { rideId: 'r1', distanceM: null });
  assert.deepEqual(race({ rideId: 'r1' }), { rideId: 'r1', distanceM: null });                  // an earlier ride
  assert.deepEqual(race({ rideId: 'r1', distanceM: 8046.72 }), { rideId: 'r1', distanceM: 8046.72 });   // 5 mi
  assert.deepEqual(race({ rideId: 'r1', distanceM: 10000.00049, extra: 1 }), { rideId: 'r1', distanceM: 10000 });
  for (const bad of [null, 'r1', 5, [], { rideId: '' }, { rideId: 7 }, { rideId: 'x'.repeat(129) },
    { rideId: 'r1', distanceM: 999 }, { rideId: 'r1', distanceM: 100001 }, { rideId: 'r1', distanceM: '10000' },
    { rideId: 'r1', distanceM: NaN }]) {
    assert.equal(race(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(S.validateRace({ rideId: 'x'.repeat(128), distanceM: 1000 }), { rideId: 'x'.repeat(128), distanceM: 1000 });
  // independent of the ride goal; a patch replaces it whole (or clears it)
  const base = merge({ goals: { ride: { type: 'time', value: 1800 }, race: { rideId: 'r1', distanceM: 10000 } } });
  assert.deepEqual(base.goals.ride, { type: 'time', value: 1800, zone: null });
  assert.deepEqual(S.patchSettings(base, { goals: { race: { rideId: 'r2' } } }).goals.race, { rideId: 'r2', distanceM: null });
  assert.equal(S.patchSettings(base, { goals: { race: null } }).goals.race, null);
  assert.deepEqual(S.patchSettings(base, { goals: { weeklyMinutes: 200 } }).goals.race, { rideId: 'r1', distanceM: 10000 });
});

test('validation: auto-lap accepts only the listed values', () => {
  check('ride.autoLapMin', [[0, 0], [5, 5], [10, 10], [7, 0], [-5, 0], ['5', 0]]);
  check('ride.autoLapKm', [
    [0, 0], [5, 5], [10, 10], [8.04672, 8.04672], [16.09344, 16.09344],
    [5 * 1.609344, 8.04672], [10 * 1.609344, 16.09344], [8, 0], [3, 0], ['5', 0],
  ]);
});

test('validation: voice, display and source enums', () => {
  check('feedback.voiceEvery', [['km', 'km'], ['5min', '5min'], ['lap', 'lap'], ['1km', '5min']]);
  check('display.primary', [
    ['power', 'power'], ['cadence', 'cadence'], ['hr', 'hr'], ['speed', 'speed'], ['heartRate', 'power'],
  ]);
  check('display.numberSize', [['s', 's'], ['m', 'm'], ['l', 'l'], ['xl', 'm']]);
  check('bike.powerSource', [['auto', 'auto'], ['estimate', 'estimate'], ['bike', 'bike'], ['power', 'auto']]);
  check('bike.speedSource', [['bike', 'bike'], ['power', 'power'], ['virtual', 'bike']]);
  check('bike.calorieSource', [['power', 'power'], ['hr', 'hr'], ['bike', 'bike'], ['kcal', 'power']]);
});

test('validation: knob levels 4–32 (else 16), level clamped to 1…levels', () => {
  check('bike.levels', [[16, 16], [4, 4], [32, 32], [3, 16], [33, 16], [10.4, 10], ['16', 16]]);
  const level = (bike) => merge({ bike }).bike.level;
  assert.equal(level({ level: 0 }), 1);
  assert.equal(level({ level: 20 }), 16);
  assert.equal(level({ levels: 10, level: 12 }), 10);
  assert.equal(level({ levels: 4 }), 4);                // the default 8 is clamped too
  assert.equal(level({ levels: 40, level: 30 }), 16);   // levels reset to 16 first
  assert.equal(level({ level: 7.6 }), 8);
  assert.equal(level({ level: 'x' }), 8);
});

test('validation: power calibration clamps to 50–200 and rounds to 5 %', () => {
  check('bike.powerCalibration', [
    [100, 100], [103, 105], [102, 100], [47, 50], [203, 200], [50, 50], [200, 200], ['110', 100],
  ]);
});

test('validation: every boolean accepts only true / false, else its default', () => {
  const paths = [
    'onboarded', 'profileSkipped', 'ride.autoStart', 'ride.autoPause', 'ride.autoLock', 'feedback.sounds',
    'feedback.haptics', 'feedback.voice', 'feedback.beat', 'display.keepAwake', 'display.fullscreen', 'bike.demo',
    'strength.autoNext',   // 2.0
  ];
  for (const path of paths) {
    const def = get(DEFAULT_SETTINGS, path);
    check(path, [[true, true], [false, false], ['true', def], [1, def], [0, def], [null, def]]);
  }
});

const OPTIONS_OF = (name) => [...S.OPTIONS[name]];

test('validation (2.0, PLAN §3.8): the strength workout options and display.figures', () => {
  check('strength.prepSec', [[0, 0], [5, 5], [10, 10], [15, 15], [3, 10], [12, 10], ['10', 10], [null, 10], [-5, 10]]);
  check('strength.repSets', [['tap', 'tap'], ['auto', 'auto'], ['Auto', 'tap'], ['done', 'tap'], [1, 'tap'], [null, 'tap']]);
  for (const path of ['strength.restSetSec', 'strength.restMoveSec']) {
    const def = get(DEFAULT_SETTINGS, path);
    check(path, [[0, 0], [15, 15], [45, 45], [300, 300], [301, 300], [600, 300], [-30, 0], [52, 45], [53, 60],
      [7.4, 0], [7.5, 15], ['60', def], [NaN, def], [null, def]]);
  }
  check('strength.weightStep', [[0.5, 0.5], [1, 1], [2.5, 2.5], [2, 1], [5, 1], [0, 1], ['1', 1], [null, 1]]);
  check('display.figures', [['animated', 'animated'], ['still', 'still'], ['art', 'animated'], ['Still', 'animated'],
    [null, 'animated'], [true, 'animated']]);
  assert.deepEqual(OPTIONS_OF('prepSec'), [0, 5, 10, 15]);
  assert.deepEqual(OPTIONS_OF('repSets'), ['tap', 'auto']);
  assert.deepEqual(OPTIONS_OF('weightStep'), [0.5, 1, 2.5]);
  assert.deepEqual(OPTIONS_OF('weightStepLb'), [1, 2.5, 5], 'imperial labels, index for index');
  assert.deepEqual(OPTIONS_OF('figures'), ['animated', 'still']);
  check('display.figureLook', [['person', 'person'], ['simple', 'simple'], ['Mo', 'person'], [null, 'person'], [true, 'person']]);   // 4.22 (D87)
  assert.deepEqual(S.LIMITS.restSetSec, { min: 0, max: 300, step: 15 });
  assert.deepEqual(S.LIMITS.restMoveSec, { min: 0, max: 300, step: 15 });
  assert.equal(S.SETTINGS_VERSION, 2, 'additive keys: no version bump (a one-way door, D32)');
  // a 1.5.0 settings object (no strength group, no display.figures) gets the defaults; extra keys are dropped
  const old = merge({ version: 2, onboarded: true, display: { theme: 'light' } });
  assert.deepEqual(old.strength, V2_DEFAULTS.strength);
  assert.equal(old.display.figures, 'animated');
  assert.deepEqual(S.validateStrengthSettings({ prepSec: 5, notify: true, repBeep: 'tempo' }),
    { ...V2_DEFAULTS.strength, prepSec: 5 }, 'the first drafts\' notify and repBeep are not settings');
  assert.deepEqual(S.validateStrengthSettings(JSON.parse('{"__proto__":{"prepSec":5},"repSets":"auto"}')),
    { ...V2_DEFAULTS.strength, repSets: 'auto' });
  for (const bad of [undefined, null, 'x', 7, [], [1]]) assert.deepEqual(S.validateStrengthSettings(bad), V2_DEFAULTS.strength);
  const trap = new Proxy({}, { get() { throw new Error('trap'); } });
  assert.deepEqual(S.validateStrengthSettings(trap), V2_DEFAULTS.strength, 'never throws');
  // a patch merges into the group; the rest of display is kept
  const base = merge({ display: { theme: 'light' } });
  const next = S.patchSettings(base, { strength: { repSets: 'auto' }, display: { figures: 'still' } });
  assert.deepEqual(next.strength, { ...V2_DEFAULTS.strength, repSets: 'auto' });
  assert.deepEqual([next.display.figures, next.display.theme], ['still', 'light']);
});

test('validation (2.1, PLAN §3.8): goals.strengthDays — a whole number of days 0–7 (0 = off), anything else 2', () => {
  check('goals.strengthDays', [
    [0, 0], [1, 1], [2, 2], [3, 3], [7, 7], [2.4, 2], [6.6, 7], [8, 2], [-1, 2], [14, 2], ['3', 2], [true, 2],
    [null, 2], [NaN, 2], [Infinity, 2],
  ]);
  assert.equal(DEFAULT_SETTINGS.goals.strengthDays, 2, 'WHO: strength exercises on 2 or more days a week');
  assert.deepEqual(S.LIMITS.strengthDays, { min: 0, max: 7 });
  assert.equal(S.SETTINGS_VERSION, 2, 'additive: no version bump (a one-way door, D32)');
  // a 2.0 settings object (no strengthDays) gets the default; a patch sets it and keeps the other goals
  const old = merge({ version: 2, onboarded: true, goals: { weeklyMinutes: 200 } });
  assert.equal(old.goals.strengthDays, 2);
  assert.equal(old.goals.weeklyMinutes, 200);
  const next = S.patchSettings(old, { goals: { strengthDays: 0 } });
  assert.deepEqual([next.goals.strengthDays, next.goals.weeklyMinutes], [0, 200], 'Off is kept, not the default');
  assert.equal(S.patchSettings(next, { goals: { weeklyMinutes: 150 } }).goals.strengthDays, 0);
  assert.equal(S.patchSettings(old, { goals: { strengthDays: 9 } }).goals.strengthDays, 2, 'out of range: the default');
});

test('validation: device ids and names are strings of ≤ 128 characters, else null', () => {
  for (const path of ['bike.lastId', 'bike.lastName', 'hrm.lastId', 'hrm.lastName']) {
    check(path, [
      ['Toputure TEB6', 'Toputure TEB6'], ['x'.repeat(128), 'x'.repeat(128)], ['x'.repeat(129), null],
      [42, null], [null, null],
    ]);
  }
});

test('validation: wheel size and version', () => {
  check('bike.wheelMm', [[2096, 2096], [0, 2105], [-1, 2105], ['2105', 2105]]);
  for (const version of [1, 2, 7, 'x', undefined]) assert.equal(merge({ version }).version, 2);
});

// ---- ride goals (CONTRACT_CHANGES §1.3) ------------------------------------------------------

test('validateRideGoal: time and kcal snap to their step and clamp', () => {
  const time = (value) => validateRideGoal({ type: 'time', value });
  assert.deepEqual(time(1800), { type: 'time', value: 1800, zone: null });
  assert.equal(time(450).value, 600);
  assert.equal(time(100).value, 300);
  assert.equal(time(20_000).value, 14_400);
  const kcal = (value) => validateRideGoal({ type: 'kcal', value });
  assert.deepEqual(kcal(300), { type: 'kcal', value: 300, zone: null });
  assert.equal(kcal(320).value, 300);
  assert.equal(kcal(10).value, 50);
  assert.equal(kcal(5000).value, 2000);
  for (const value of [0, -5, null, '1800', NaN]) {
    assert.deepEqual(time(value), { type: 'free', value: null, zone: null }, `time ${value}`);
    assert.equal(kcal(value).type, 'free', `kcal ${value}`);
  }
});

test('validateRideGoal: distance snaps to whole km or mi of the rider units', () => {
  const dist = (value, units) => validateRideGoal({ type: 'distance', value, zone: 2 }, units).value;
  assert.deepEqual(validateRideGoal({ type: 'distance', value: 10_000 }), { type: 'distance', value: 10_000, zone: null });
  assert.equal(dist(10_400, 'metric'), 10_000);
  assert.equal(dist(400, 'metric'), 1000);
  assert.equal(dist(250_000, 'metric'), 200_000);
  assert.equal(dist(8046.72, 'imperial'), 8046.72);       // 5 mi
  assert.equal(dist(10_000, 'imperial'), 9656.064);       // 6.2 mi → 6 mi
  assert.equal(dist(400_000, 'imperial'), 321_868.8);     // 200 mi
  assert.equal(dist(500, 'imperial'), 1609.344);          // at least 1 mi
  assert.equal(dist(8046.72, 'metric'), 8000);
  assert.equal(validateRideGoal({ type: 'distance', value: 0 }).type, 'free');
  assert.equal(validateRideGoal({ type: 'distance', value: 5000 }, 'nautical').value, 5000);   // unknown → metric
});

test('validateRideGoal: zone goals need zone 1–5; duration defaults to 30 min', () => {
  const zone = (g) => validateRideGoal({ type: 'zone', ...g });
  assert.deepEqual(zone({ zone: 3, value: 1800 }), { type: 'zone', value: 1800, zone: 3 });
  assert.deepEqual(zone({ zone: 1 }), { type: 'zone', value: 1800, zone: 1 });
  assert.equal(zone({ zone: 5, value: 100 }).value, 600);
  assert.equal(zone({ zone: 2, value: 9000 }).value, 7200);
  assert.equal(zone({ zone: 4, value: 2000 }).value, 2100);
  assert.equal(zone({ zone: 2, value: -1 }).value, 1800);
  for (const z of [0, 6, 7, '3', 2.5, null, undefined]) assert.equal(zone({ zone: z, value: 1800 }).type, 'free');
});

test('validateRideGoal: free, unknown and malformed goals → free; extra keys dropped', () => {
  const free = { type: 'free', value: null, zone: null };
  for (const g of [{ type: 'free', value: 300, zone: 3 }, { type: 'race' }, {}, null, undefined, 'time', 5, []]) {
    assert.deepEqual(validateRideGoal(g), free);
  }
  assert.deepEqual(validateRideGoal({ type: 'kcal', value: 500, zone: 4, extra: 1 }), { type: 'kcal', value: 500, zone: null });
});

test('mergeSettings: a stored distance goal follows the units setting', () => {
  const ride = (units, value) => merge({ units, goals: { ride: { type: 'distance', value } } }).goals.ride;
  assert.deepEqual(ride('imperial', 10_000), { type: 'distance', value: 9656.064, zone: null });
  assert.deepEqual(ride('metric', 8046.72), { type: 'distance', value: 8000, zone: null });
});

// ---- migration (CONTRACT_CHANGES §1.4) --------------------------------------------------------

test('migration v1 → v2: full v1 object', () => {
  const v1 = {
    version: 1, onboarded: true, units: 'imperial', theme: 'light',
    profile: { name: 'Alex', weightKg: 80, heightCm: 182, birthYear: 1980, sex: 'male', ftp: 210, maxHr: null, restHr: 52 },
    ride: { autoStart: true, autoPause: false, autoLapKm: 0, autoLapMin: 10 },
    feedback: { sounds: false, haptics: true, voice: true, voiceEvery: 'km' },
    display: { keepAwake: true, primary: 'cadence' },
    bike: {
      lastId: 'abc==', lastName: 'Toputure TEB6', speedSource: 'auto', calorieSource: 'auto',
      powerScale: 1.07, wheelMm: 2105,
    },
    hrm: { lastId: null, lastName: null },
  };
  assert.deepEqual(merge(v1), {
    ...V2_DEFAULTS,
    onboarded: true,
    units: 'imperial',
    profile: { ...V2_DEFAULTS.profile, name: 'Alex', weightKg: 80, heightCm: 182, birthYear: 1980, sex: 'male', ftp: 210, restHr: 52 },
    ride: { ...V2_DEFAULTS.ride, autoPause: false, autoLapMin: 10 },
    feedback: { sounds: false, haptics: true, voice: true, voiceEvery: 'km', beat: false },
    display: { ...V2_DEFAULTS.display, primary: 'cadence' },
    bike: { ...V2_DEFAULTS.bike, lastId: 'abc==', lastName: 'Toputure TEB6', powerCalibration: 105 },
  });
});

test('migration v1 → v2: powerScale → powerCalibration (round to 5, clamp), then dropped', () => {
  const cal = (powerScale, extra = {}) => merge({ version: 1, bike: { powerScale, ...extra } }).bike;
  assert.equal(cal(1.0).powerCalibration, 100);
  assert.equal(cal(0.93).powerCalibration, 95);
  assert.equal(cal(1.07).powerCalibration, 105);
  assert.equal(cal(0.3).powerCalibration, 50);
  assert.equal(cal(2.5).powerCalibration, 200);
  assert.equal(cal('x').powerCalibration, 100);
  assert.equal(Object.hasOwn(cal(1.2), 'powerScale'), false);
  assert.equal(merge({ bike: { powerScale: 1.2 } }).bike.powerCalibration, 120);   // no version → v1
  const v2 = merge({ version: 2, bike: { powerScale: 1.5, powerCalibration: 90 } }).bike;
  assert.equal(v2.powerCalibration, 90);   // a v2 object ignores a stray powerScale
  assert.equal(Object.hasOwn(v2, 'powerScale'), false);
});

test('migration v1 → v2: source values and theme', () => {
  const bike = (b) => merge({ version: 1, bike: b }).bike;
  assert.equal(bike({ speedSource: 'auto' }).speedSource, 'bike');
  assert.equal(bike({ speedSource: 'power' }).speedSource, 'power');
  assert.equal(bike({ calorieSource: 'auto' }).calorieSource, 'power');
  assert.equal(bike({ calorieSource: 'hr' }).calorieSource, 'hr');
  assert.equal(bike({ calorieSource: 'bike' }).calorieSource, 'bike');
  assert.equal(merge({ version: 1, theme: 'system' }).display.theme, 'dark');   // v1 themes became dark
  const s = merge({ version: 1 });
  assert.deepEqual(s.goals, V2_DEFAULTS.goals);
  assert.deepEqual(s.data, V2_DEFAULTS.data);
  assert.equal(s.version, 2);
});

// ---- patchSettings ------------------------------------------------------------------------------

test('patchSettings: merges branches, replaces goals.ride whole, re-validates', () => {
  const base = merge({ profile: { name: 'Alex', ftp: 175, ftpSource: 'user' }, goals: { ride: { type: 'distance', value: 10_000 } } });
  const next = S.patchSettings(base, { profile: { ftp: 186, ftpSource: 'suggested', ftpSetAt: 5 } }, { nowYear: NOW_YEAR });
  assert.equal(next.profile.name, 'Alex');
  assert.equal(next.profile.ftp, 186);
  assert.equal(next.profile.ftpSource, 'suggested');
  assert.deepEqual(next.goals.ride, { type: 'distance', value: 10_000, zone: null });
  assert.equal(base.profile.ftp, 175);   // input untouched
  const zone = S.patchSettings(base, { goals: { ride: { type: 'zone', zone: 2 } } });
  assert.deepEqual(zone.goals.ride, { type: 'zone', value: 1800, zone: 2 });   // not the old 10 000 m
  assert.equal(zone.goals.weeklyMinutes, 150);
  assert.equal(S.patchSettings(base, { bike: { levels: 99 } }).bike.levels, 16);
  assert.equal(S.patchSettings(base, { units: 'imperial' }).goals.ride.value, 9656.064);
  assert.deepEqual(S.patchSettings(base, null), base);
  assert.deepEqual(S.patchSettings(base, 'x'), base);
  assert.deepEqual(S.patchSettings(null, { units: 'imperial' }), { ...V2_DEFAULTS, units: 'imperial' });
});

// ---- helpers (CONTRACT_CHANGES §1.5, §10 D1) ----------------------------------------------------

test('effectiveFtp: own FTP, else provisional 2.0 W/kg rounded to 5 W, null without weight', () => {
  assert.deepEqual(S.effectiveFtp({ ftp: 250, weightKg: 75 }), { watts: 250, provisional: false });
  assert.deepEqual(S.effectiveFtp({ ftp: null, weightKg: 75 }), { watts: 150, provisional: true });
  assert.deepEqual(S.effectiveFtp(DEFAULT_SETTINGS.profile), { watts: 150, provisional: true });
  assert.equal(S.effectiveFtp({ weightKg: 78 }).watts, 155);
  assert.equal(S.effectiveFtp({ weightKg: 77 }).watts, 155);
  assert.equal(S.effectiveFtp({ weightKg: 76 }).watts, 150);
  assert.equal(S.effectiveFtp({ weightKg: 72.5 }).watts, 145);
  assert.equal(S.effectiveFtp({ weightKg: 30 }).watts, 60);
  assert.equal(S.effectiveFtp({ weightKg: 250 }).watts, 500);
  assert.equal(S.effectiveFtp({ weightKg: 5 }).watts, 50);   // kept within the FTP range
  assert.equal(S.effectiveFtp({ ftp: 0, weightKg: 80 }).provisional, true);
  assert.equal(S.effectiveFtp({ ftp: '250', weightKg: 80 }).provisional, true);
  for (const p of [{ ftp: null, weightKg: null }, { weightKg: 0 }, {}, null, undefined, 'x']) {
    assert.equal(S.effectiveFtp(p), null);
  }
  assert.equal(S.PROVISIONAL_FTP_WKG, 2.0);
});

test('ageFromBirthYear', () => {
  assert.equal(S.ageFromBirthYear(1981, 2026), 45);
  assert.equal(S.ageFromBirthYear(2026, 2026), 0);
  assert.equal(S.ageFromBirthYear(2030, 2026), null);
  assert.equal(S.ageFromBirthYear(null, 2026), null);
  assert.equal(S.ageFromBirthYear('1981', 2026), null);
  assert.equal(S.ageFromBirthYear(1981, NaN), null);
  assert.equal(S.ageFromBirthYear(1981), new Date().getFullYear() - 1981);
});

test('effectiveMaxHr and maxHrSource: own value, else Tanaka from age, else null', () => {
  assert.equal(S.effectiveMaxHr({ maxHr: 185, birthYear: 1981 }, 2026), 185);
  assert.equal(S.effectiveMaxHr({ maxHr: null, birthYear: 1981 }, 2026), 177);   // 208 − 0.7 × 45 = 176.5
  assert.equal(S.effectiveMaxHr({ birthYear: 1986 }, 2026), 180);                // age 40
  assert.equal(S.effectiveMaxHr({ birthYear: 1996 }, 2026), 187);                // age 30
  assert.equal(S.effectiveMaxHr({ maxHr: null, birthYear: null }, 2026), null);
  assert.equal(S.effectiveMaxHr({ maxHr: 0, birthYear: null }, 2026), null);
  assert.equal(S.effectiveMaxHr(null, 2026), null);
  assert.equal(S.effectiveMaxHr(DEFAULT_SETTINGS.profile), null);
  assert.equal(S.effectiveMaxHr({ birthYear: 1981 }), Math.round(208 - 0.7 * (new Date().getFullYear() - 1981)));
  assert.equal(S.maxHrSource({ maxHr: 185, birthYear: 1981 }, 2026), 'user');
  assert.equal(S.maxHrSource({ maxHr: null, birthYear: 1981 }, 2026), 'age');
  assert.equal(S.maxHrSource({ maxHr: null, birthYear: null }, 2026), null);
  assert.equal(S.maxHrSource({ birthYear: 2030 }, 2026), null);
  assert.equal(S.maxHrSource(undefined), null);
});

test('effectiveHrZoneMethod: hrr only with a resting HR', () => {
  assert.equal(S.effectiveHrZoneMethod({ hrZoneMethod: 'hrr', restHr: 52 }), 'hrr');
  assert.equal(S.effectiveHrZoneMethod({ hrZoneMethod: 'hrr', restHr: null }), 'max');
  assert.equal(S.effectiveHrZoneMethod({ hrZoneMethod: 'max', restHr: 52 }), 'max');
  assert.equal(S.effectiveHrZoneMethod(null), 'max');
});

test('numScale: s / m / l → 0.9 / 1 / 1.1, anything else → 1', () => {
  assert.equal(S.numScale({ numberSize: 's' }), 0.9);
  assert.equal(S.numScale({ numberSize: 'm' }), 1);
  assert.equal(S.numScale({ numberSize: 'l' }), 1.1);
  assert.equal(S.numScale(DEFAULT_SETTINGS.display), 1);
  for (const d of [{ numberSize: 'xl' }, { numberSize: 'toString' }, {}, null, undefined]) assert.equal(S.numScale(d), 1);
});

test('deepClone: deep, unfrozen copy of plain data', () => {
  const copy = S.deepClone(DEFAULT_SETTINGS);
  assert.deepEqual(copy, V2_DEFAULTS);
  assert.notEqual(copy.bike, DEFAULT_SETTINGS.bike);
  copy.bike.level = 3;
  assert.equal(DEFAULT_SETTINGS.bike.level, 8);
  const data = { a: [1, { b: 2 }], c: null, d: 'x' };
  const c2 = S.deepClone(data);
  assert.deepEqual(c2, data);
  assert.notEqual(c2.a, data.a);
  assert.notEqual(c2.a[1], data.a[1]);
  const weird = S.deepClone(JSON.parse('{"__proto__":{"x":1}}'));
  assert.equal(Object.getPrototypeOf(weird), Object.prototype);
  assert.deepEqual(Object.keys(weird), ['__proto__']);
  for (const v of [null, undefined, 3, 'x', true]) assert.equal(S.deepClone(v), v);
});
