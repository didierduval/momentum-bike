// 1.4 ride picture (run: node --test tests/ride-picture.test.mjs; UX_SPEC §7.32, ARCHITECTURE §10 D28): what goes on
// the picture (pictureModel and its parts) in both unit systems, the numbers as shown, the power line and the zone bar,
// text fitting, the layout (inside the 1080 × 1350 frame, the blocks in order, every text within its room), the
// palette (the dark theme's tokens of css/app.css) and its contrast as UX §7.32 prints it, deliverPicture() with a
// fake navigator (share, cancel, failure, download), the copy, the precache and the two entry points in detail.js.
// The canvas drawing itself is checked in headless Chrome.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as L from '../js/ui/ride-picture-layout.js';
import { deliverPicture } from '../js/ui/ride-picture.js';
import { STRINGS } from '../js/ui/strings.js';
import { fmtClock } from '../js/core/format.js';
import { powerZones } from '../js/ride/metrics.js';
import { T0, assertClean, rig } from './recorder-rig.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { PICTURE, PICTURE_COLORS: C } = L;
const local = (y, m, d, hh = 18, mm = 12) => new Date(y, m - 1, d, hh, mm).getTime();
const glyphs = (s) => Array.from(String(s));

/** A stand-in for canvas measureText: every character 0.58 em, plus the tracking. */
const measure = (text, f) => glyphs(text).length * f.size * (0.58 + (f.tracking ?? 0));

const EST = { power: 'estimate', speed: 'cadence', kcal: 'power', hr: 'grips', level: 'manual' };
const pr = (key, value, prev) => ({ type: 'pr', key, value, prev, delta: value - prev, rank: 1 });

/** A saved TEB6 ride as the recorder leaves it (the fields the picture reads). */
function rideOf(over = {}) {
  return {
    id: 'r1', startedAt: local(2026, 11, 25), endedAt: local(2026, 11, 25, 18, 47), name: '', source: 'bike',
    sources: EST, goal: { type: 'free', value: null, zone: null }, achievements: [],
    summary: { movingSec: 1930, distanceM: 15420, avgPower: 171.4, avgHr: 142.2, hrCoverage: 0.62, kcal: 329.4,
      ftp: 200, powerZoneSecs: [100, 600, 800, 300, 100, 30, 0], hrZoneSecs: [60, 400, 500, 200, 40] },
    ...over,
  };
}

/** 1 Hz power: `sec` seconds at `watts` (a number or a function of the second). */
const powerOf = (sec, watts = 150) => Array.from({ length: sec },
  (_, i) => (typeof watts === 'function' ? watts(i) : watts));

/** Every string inside a value (deep). */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

// ---- dates and file name ---------------------------------------------------------------------------------------

test('pictureWhen: DATE_LOCALE day words, always with the year, then the phone clock', () => {
  const at = local(2026, 11, 25, 18, 12);
  assert.equal(L.pictureWhen(at), `Wed 25 Nov 2026 · ${fmtClock(at)}`);
  assert.equal(L.pictureWhen(local(2025, 1, 3, 7, 5)), `Fri 3 Jan 2025 · ${fmtClock(local(2025, 1, 3, 7, 5))}`);
  for (const bad of [null, undefined, NaN, 'x', 8.64e15 + 1]) assert.equal(L.pictureWhen(bad), '', String(bad));
});

test('pictureFileName: momentum-ride-YYYY-MM-DD.png from the local start date; no start → today', () => {
  assert.equal(L.pictureFileName(local(2026, 11, 25, 23, 59)), 'momentum-ride-2026-11-25.png');
  assert.equal(L.pictureFileName(local(2026, 1, 2, 0, 1)), 'momentum-ride-2026-01-02.png');
  assert.equal(L.pictureFileName(null, local(2026, 12, 31)), 'momentum-ride-2026-12-31.png');
  assert.equal(L.pictureFileName(NaN, local(2027, 2, 3)), 'momentum-ride-2027-02-03.png');
  assert.match(L.pictureFileName(undefined), /^momentum-ride-\d{4}-\d{2}-\d{2}\.png$/);
});

// ---- the big numbers ---------------------------------------------------------------------------------------------

test('pictureStats: moving time, distance, avg power, avg heart rate, calories — as the summary shows them', () => {
  const stats = L.pictureStats(rideOf());
  assert.deepEqual(stats.map((s) => [s.key, s.value, s.unit, s.label, s.est]), [
    ['movingTime', '32:10', '', 'Moving time', false],
    ['distance', '15.42', 'km', 'Distance', false],
    ['avgPower', '171', 'W', 'Avg power', true],
    ['avgHr', '142', 'bpm', 'Avg heart rate', false],
    ['kcal', '329', 'kcal', 'Calories', true],
  ]);
  const imperial = L.pictureStats(rideOf(), 'imperial');
  assert.deepEqual(imperial[1], { key: 'distance', value: '9.58', unit: 'mi', label: 'Distance', est: false });
  const long = L.pictureStats(rideOf({ summary: { ...rideOf().summary, movingSec: 3852, distanceM: 123456 } }));
  assert.deepEqual([long[0].value, long[1].value], ['1:04:12', '123.5']);
});

test('pictureStats: est. follows the app (estimated power, virtual speed, calories from estimated power)', () => {
  const bike = L.pictureStats(rideOf({ sources: { power: 'bike', speed: 'bike', kcal: 'power', hr: 'strap' } }));
  assert.deepEqual(bike.map((s) => s.est), [false, false, false, false, false]);
  const virtual = L.pictureStats(rideOf({ sources: { ...EST, speed: 'virtual' } }));
  assert.equal(virtual.find((s) => s.key === 'distance').est, true);
  const hrKcal = L.pictureStats(rideOf({ sources: { ...EST, kcal: 'hr' },
    summary: { ...rideOf().summary, hrCoverage: 1 } }));
  assert.equal(hrKcal.find((s) => s.key === 'kcal').est, false, 'calories all from heart rate are not from power');
});

test('pictureStats: a number the ride lacks is left out; heart rate needs the Heart rate card (≥ 60 s)', () => {
  const s = rideOf().summary;
  const keys = (summary) => L.pictureStats(rideOf({ summary })).map((x) => x.key);
  assert.deepEqual(keys({ ...s, distanceM: 0, avgPower: null }), ['movingTime', 'avgHr', 'kcal']);
  assert.deepEqual(keys({ ...s, avgHr: null }), ['movingTime', 'distance', 'avgPower', 'kcal']);
  assert.deepEqual(keys({ ...s, hrCoverage: 0.02 }), ['movingTime', 'distance', 'avgPower', 'kcal'], '38 s of grip HR');
  assert.deepEqual(keys({ ...s, hrCoverage: 0.05 }), ['movingTime', 'distance', 'avgPower', 'avgHr', 'kcal'], '96 s');
  assert.deepEqual(keys({ ...s, kcal: null, avgPower: 0 }), ['movingTime', 'distance', 'avgHr']);
  assert.deepEqual(keys({}), ['movingTime']);
  assert.deepEqual(L.pictureStats(null).map((x) => [x.value, x.unit]), [['--', '']]);
});

// ---- the highlight -------------------------------------------------------------------------------------------------

test('pictureHighlight: the celebration on the sunset; a demo ride says so; a plain ride has none', () => {
  const prRide = rideOf({ achievements: [pr('power60', 260, 250), pr('power1200', 196, 187)] });
  assert.deepEqual(L.pictureHighlight(prRide),
    { kind: 'pr', icon: 'trophy', brand: true, text: 'New personal best · 20-min power · 196 W est.' });
  const bikePower = rideOf({ sources: { ...EST, power: 'bike' }, achievements: [pr('power1200', 196, 187)] });
  assert.equal(L.pictureHighlight(bikePower).text, 'New personal best · 20-min power · 196 W');
  const far = rideOf({ achievements: [pr('farthestRide', 15420, 14000)] });
  assert.equal(L.pictureHighlight(far, 'imperial').text, 'New personal best · Farthest ride · 9.58 mi');
  const goal = rideOf({ goal: { type: 'zone', value: 1800, zone: 3 },
    achievements: [{ type: 'goal', key: 'zone', value: 1800, delta: 60, zone: 3, onTargetSec: 1300 }] });
  assert.deepEqual(L.pictureHighlight(goal),
    { kind: 'goal', icon: 'target', brand: true, text: 'Goal complete · 30 min · Tempo' });
  const week = rideOf({ achievements: [{ type: 'week', key: 'week', value: 150, prev: 120, goal: 150,
    spareDays: 2 }] });
  assert.equal(L.pictureHighlight(week).text, 'Weekly goal · 150 of 150 minutes');
  const streak = L.pictureHighlight(rideOf({ achievements: [{ type: 'streak', key: 'days', value: 7, prev: 6,
    best: 7 }] }));
  assert.deepEqual([streak.icon, streak.text], ['flame', 'Streak · 7 days in a row']);
  assert.equal(L.pictureHighlight(rideOf()), null);
  assert.equal(L.pictureHighlight(null), null);
  const demo = rideOf({ source: 'sim', achievements: [pr('power1200', 300, 200)] });
  assert.deepEqual(L.pictureHighlight(demo), { kind: 'demo', icon: null, text: 'Demo ride', brand: false });
});

// ---- the chart ------------------------------------------------------------------------------------------------------

test('powerColumns: equal slices of the ride, the mean of each with its zone; gaps where nothing was valid', () => {
  const zones = powerZones(200);
  const cols = L.powerColumns(powerOf(1200, (i) => (i < 600 ? 100 : 200)), { zones });
  assert.equal(cols.length, L.POWER_COLUMNS);
  assert.deepEqual(cols.slice(0, 2), [{ watts: 100, zone: 1 }, { watts: 100, zone: 1 }]);
  assert.deepEqual(cols.at(-1), { watts: 200, zone: 4 });
  const short = L.powerColumns([100, 160, null, 0, 250], { zones });
  assert.deepEqual(short, [{ watts: 100, zone: 1 }, { watts: 160, zone: 3 }, null, { watts: 0, zone: 1 },
    { watts: 250, zone: 6 }], 'one column per second on a short ride; a coasting 0 is a real 0');
  const odd = L.powerColumns([NaN, -5, 2500, '200', undefined, 120], { count: 2 });
  assert.deepEqual(odd, [null, { watts: 120, zone: null }], 'invalid seconds ignored; no zones without an FTP');
  const mixed = L.powerColumns([100, 200, 300, 400], { count: 2 });
  assert.deepEqual(mixed.map((c) => c.watts), [150, 350]);
  assert.deepEqual(L.powerColumns(null), []);
  assert.deepEqual(L.powerColumns([1, 2, 3], { count: 0 }), []);
});

test('zoneSegments: shares in zone order, < 1 % dropped, a legend of the three largest ≥ 10 % zones', () => {
  const z = L.zoneSegments({ powerZoneSecs: [100, 600, 800, 300, 100, 30, 0] });
  assert.equal(z.zoneKind, 'power');
  assert.deepEqual(z.segments.map((s) => s.zone), [1, 2, 3, 4, 5, 6]);
  assert.ok(Math.abs(z.segments.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
  assert.deepEqual(z.legend, [{ zone: 2, text: 'Z2 Endurance · 31 %' }, { zone: 3, text: 'Z3 Tempo · 41 %' },
    { zone: 4, text: 'Z4 Threshold · 16 %' }], 'largest-remainder percentages, as the Zones card');
  const tiny = L.zoneSegments({ powerZoneSecs: [5, 995, 0, 0, 0, 0, 0] });
  assert.deepEqual(tiny.segments.map((s) => s.zone), [2], 'a zone under 1 % is not drawn');
  assert.deepEqual(tiny.legend, [{ zone: 2, text: 'Z2 Endurance · 99 %' }]);
  const hr = L.zoneSegments({ powerZoneSecs: [0, 0, 0, 0, 0, 0, 0], hrZoneSecs: [0, 300, 600, 100, 0] });
  assert.equal(hr.zoneKind, 'hr');
  assert.deepEqual(hr.legend.map((e) => e.text), ['Z2 Light · 30 %', 'Z3 Moderate · 60 %', 'Z4 Hard · 10 %']);
  assert.equal(L.zoneSegments({ powerZoneSecs: null, hrZoneSecs: [0, 0, 0, 0, 0] }), null);
  assert.equal(L.zoneSegments(null), null);
});

test('pictureChart: the power line with ≥ 60 s of power, else the zone bar, else nothing', () => {
  const ride = rideOf();
  const power = L.pictureChart(ride, { power: powerOf(1930, (i) => 120 + (i % 60)) });
  assert.equal(power.kind, 'power');
  assert.equal(power.columns.length, 120);
  assert.equal(power.zoned, true);
  assert.equal(Math.round(power.peak), Math.round(Math.max(...power.columns.map((c) => c.watts))));
  assert.deepEqual(power.legend.map((e) => e.zone), [2, 3, 4], 'the power zones of the summary name the colours');
  assert.deepEqual(power.fallback, { kind: 'zones', ...L.zoneSegments(ride.summary) },
    'the zone bar stands by for a power line without room');
  const noFtp = L.pictureChart(rideOf({ summary: { ...ride.summary, ftp: null, powerZoneSecs: null } }),
    { power: powerOf(300) });
  assert.deepEqual([noFtp.zoned, noFtp.legend, noFtp.columns[0].zone], [false, [], null]);
  assert.equal(noFtp.fallback.zoneKind, 'hr', 'no power zones: the heart-rate zone bar stands by');
  const bareLine = L.pictureChart(rideOf({ summary: { movingSec: 300 } }), { power: powerOf(300) });
  assert.equal(bareLine.fallback, null, 'no zone data: nothing stands by');
  const few = L.pictureChart(ride, { power: powerOf(59) });
  assert.equal(few.kind, 'zones', '59 s of power: the zone bar instead');
  assert.equal(L.pictureChart(ride, null).kind, 'zones');
  assert.equal(L.pictureChart(ride, { power: powerOf(600, 0) }).kind, 'zones', 'only zeros: no power line');
  const bare = rideOf({ summary: { movingSec: 600 } });
  assert.equal(L.pictureChart(bare, null), null);
});

// ---- the model ------------------------------------------------------------------------------------------------------

test('pictureModel: name, date, numbers, highlight, chart, share title and file name', () => {
  const ride = rideOf({ name: 'Hill repeats', achievements: [pr('power1200', 196, 187)] });
  const m = L.pictureModel(ride, { power: powerOf(1930) }, { units: 'imperial' });
  assert.equal(m.name, 'Hill repeats');
  assert.equal(m.title, 'Hill repeats');
  assert.equal(m.when, `Wed 25 Nov 2026 · ${fmtClock(ride.startedAt)}`);
  assert.equal(m.stats[1].unit, 'mi');
  assert.equal(m.highlight.kind, 'pr');
  assert.equal(m.chart.kind, 'power');
  assert.equal(m.demo, false);
  assert.equal(m.fileName, 'momentum-ride-2026-11-25.png');
  assert.equal(L.pictureModel(rideOf()).name, 'Evening ride', 'no name: the auto name');
  assert.equal(L.pictureModel(rideOf({ source: 'sim' })).demo, true);
  assert.equal(L.pictureModel(rideOf(), null, { units: 'nope' }).stats[1].unit, 'km');
});

/** Record a TEB6 ride with the real recorder (grip heart rate, knob 8) and finish it. */
function record({ minutes = 20, settings = {} } = {}) {
  const r = rig({ settings, start: T0 });
  r.rec.setLevel(8);
  let dist = 0;
  r.run(minutes * 60, (k) => {
    const cadence = k < 300 ? 80 : 90;
    dist += (cadence * 0.258) / 3.6;
    return { cadence, speed: cadence * 0.258, distance: Math.floor(dist), heartRate: 140 + (k % 10),
      power: cadence * 2 };
  });
  r.run(6, () => ({ cadence: 0, speed: 0, power: 0 }));
  return r.rec.finish();
}

test('a recorded ride: clean values, est. on the estimates, and never the rider\'s own name', () => {
  const { ride, streams } = record({ settings: { profile: { name: 'Sam' } } });
  for (const units of ['metric', 'imperial']) {
    const m = L.pictureModel(ride, streams, { units });
    assertClean(assert, m);
    for (const s of strings(m)) assert.doesNotMatch(s, /NaN|undefined|null|\[object|Infinity|Sam/, s);
    assert.deepEqual(m.stats.map((s) => s.key), ['movingTime', 'distance', 'avgPower', 'avgHr', 'kcal']);
    assert.deepEqual(m.stats.map((s) => s.est), [false, false, true, false, true]);
    assert.equal(m.chart.kind, 'power');
    assert.equal(m.chart.columns.length, 120);
  }
  assert.doesNotMatch(JSON.stringify(ride), /Sam/, 'the profile name is not part of a ride');
});

test('corrupt or partial rides never show NaN / undefined', () => {
  const odd = [null, {}, { summary: null },
    { startedAt: 'x', summary: { movingSec: NaN, distanceM: -1, kcal: Infinity } },
    rideOf({ achievements: [{ type: 'pr', key: 'nope', value: 1 }, null, { type: 'goal' }], goal: null }),
    rideOf({ summary: { powerZoneSecs: [NaN, null, 'x', -5, 0, 0, 0], hrZoneSecs: [1, 2] } })];
  for (const ride of odd) {
    const m = L.pictureModel(ride, { power: [NaN, null, 'x'] });
    for (const s of strings(m)) assert.doesNotMatch(s, /NaN|undefined|null|\[object|Infinity/, JSON.stringify(ride));
    const { items } = L.pictureLayout(m, measure);
    for (const it of items.filter((i) => i.kind === 'text')) assert.ok(it.text.length > 0, 'no empty text item');
  }
});

// ---- text fitting ---------------------------------------------------------------------------------------------------

const F = { size: 40, weight: 700, tracking: 0 };

test('ellipsize: unchanged when it fits; else whole characters and "…"', () => {
  assert.equal(L.ellipsize('Evening ride', measure, F, 1000), 'Evening ride');
  const cut = L.ellipsize('Evening ride with friends', measure, F, 300);
  assert.match(cut, /…$/);
  assert.ok(measure(cut, F) <= 300);
  assert.ok(measure(L.ellipsize('Evening ride with friends', measure, F, 330), F) > measure(cut, F) - 1);
  const emoji = L.ellipsize('Ride \u{1F6B4}\u{1F6B4}\u{1F6B4}\u{1F6B4}', measure, F, 7 * 0.58 * 40);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji), 'no lone surrogate');
  assert.equal(L.ellipsize('Long', measure, F, 1), '…');
  assert.equal(L.ellipsize(null, measure, F, 100), '');
});

test('wrapWords: greedy lines; runs of spaces are one; a word longer than a line is cut', () => {
  assert.deepEqual(L.wrapWords('Sam and the long   Sunday ride', measure, F, 10 * 0.58 * 40),
    ['Sam and', 'the long', 'Sunday', 'ride']);
  assert.deepEqual(L.wrapWords('Supercalifragilistic', measure, F, 8 * 0.58 * 40), ['Supercal', 'ifragili', 'stic']);
  assert.deepEqual(L.wrapWords('', measure, F, 100), []);
  assert.deepEqual(L.wrapWords('x', measure, F, 1), ['x'], 'a glyph wider than the line still makes progress');
});

test('fitText: the largest size on maxLines with whole words; at the minimum the last line is cut', () => {
  const oneLine = { maxWidth: 936, max: 96, min: 72, step: 4, maxLines: 1 };
  const one = L.fitText('Evening ride', measure, { ...oneLine, weight: 800 });
  assert.deepEqual(one, { size: 96, lines: ['Evening ride'], fits: true });
  const shrink = L.fitText('Sunday hill climb ride', measure, oneLine);
  assert.equal(shrink.fits, true);
  assert.ok(shrink.size < 96 && measure(shrink.lines[0], { size: shrink.size, tracking: 0 }) <= 936);
  const two = L.fitText('Sam and the very long Sunday hill climb', measure,
    { maxWidth: 936, max: 72, min: 56, step: 4, maxLines: 2 });
  assert.equal(two.fits, true);
  assert.equal(two.lines.length, 2);
  const cut = L.fitText('a b c d e f g h i j k l m n o p q r s t u v w x y z', measure,
    { maxWidth: 200, max: 40, min: 40, maxLines: 2 });
  assert.equal(cut.fits, false);
  assert.equal(cut.lines.length, 2);
  assert.match(cut.lines[1], /…$/);
  assert.deepEqual(L.fitText('  ', measure, { maxWidth: 100, max: 40, min: 20 }), { size: 40, lines: [], fits: true });
  assert.equal(L.fitSize((s) => s * 3, 200, { max: 96, min: 40, step: 4 }), 64);
  assert.equal(L.fitSize((s) => s * 30, 200, { max: 96, min: 40, step: 4 }), 40, 'none fits: the minimum');
});

// ---- the layout -----------------------------------------------------------------------------------------------------

const W = PICTURE.width;
const H = PICTURE.height;
const M = PICTURE.margin;

/** Box of a text item from the stand-in measure (baseline at y). */
function textBox(it) {
  const w = measure(it.text, it);
  const x = it.align === 'right' ? it.x - w : it.x;
  return { x, y: it.y - it.size * PICTURE.ascent, w, h: it.size * (PICTURE.ascent + PICTURE.descent) };
}
const inside = (b, o, slack = 0.5) => b.x >= o.x - slack && b.y >= o.y - slack && b.x + b.w <= o.x + o.w + slack
  && b.y + b.h <= o.y + o.h + slack;
const bottom = (b) => b.y + b.h;
const LONG_NAME = 'Sam and the very long Sunday hill climb';
const TWO_ZONES = [0, 600, 800, 0, 0, 0, 0];             // legend: Z2 and Z3, one row
const THREE_LONG_ZONES = [0, 0, 0, 300, 300, 300, 0];    // legend: Z4 Threshold, Z5 VO2 max, Z6 Anaerobic, two rows
const SHORT = { movingSec: 1930, distanceM: 5000 };       // "32:10", "5.00 km": the hero row at its largest, 136 px

function models() {
  const base = rideOf({ achievements: [pr('power1200', 196, 187)] });
  const power = { power: powerOf(1930, (i) => 100 + (i % 120)) };
  const mk = (ride, streams = power, units = 'metric') => L.pictureModel(ride, streams, { units });
  const s = base.summary;
  return {
    full: mk(base),
    imperial: mk(base, power, 'imperial'),
    plain: mk(rideOf()),
    demo: mk(rideOf({ source: 'sim' })),
    longName: mk(rideOf({ name: 'Sam and the very long Sunday hill climb' })),
    longWord: mk(rideOf({ name: 'Supercalifragilisticexpialidocious-and-more-and-more' })),
    hours: mk(rideOf({ summary: { ...s, movingSec: 36000 + 3599, distanceM: 199999, kcal: 9999, avgPower: 1999 } })),
    zones: mk(base, null),
    hrZones: mk(rideOf({ summary: { ...s, powerZoneSecs: null } }), null),
    noChart: mk(rideOf({ summary: { movingSec: 1930, distanceM: 15420 } }), null),
    one: mk(rideOf({ summary: { movingSec: 600 } }), null),
    three: mk(rideOf({ summary: { ...s, avgHr: null, kcal: null } })),
    four: mk(rideOf({ summary: { ...s, avgHr: null } })),
    noFtp: mk(rideOf({ summary: { ...s, ftp: null } })),
    corrupt: mk(null, null),
    // the tallest header (date, a two-line name, a highlight) over all five numbers at their largest (short values):
    // the least room for the chart, with a one-row legend (two zones) and a two-row one (three long zone names)
    longHighlight: mk({ ...base, name: LONG_NAME, summary: { ...s, ...SHORT, powerZoneSecs: TWO_ZONES } }),
    longDemo: mk(rideOf({ source: 'sim', name: LONG_NAME, summary: { ...s, ...SHORT, powerZoneSecs: TWO_ZONES } })),
    longWideLegend: mk({ ...base, name: LONG_NAME, summary: { ...s, ...SHORT, powerZoneSecs: THREE_LONG_ZONES } }),
    longZones: mk({ ...base, name: LONG_NAME, summary: { ...s, ...SHORT, powerZoneSecs: THREE_LONG_ZONES } }, null),
  };
}

test('layout: every item inside the 1080 × 1350 frame, every text inside the margins', () => {
  for (const [name, m] of Object.entries(models())) {
    const { items } = L.pictureLayout(m, measure);
    assert.deepEqual([...new Set(items.map((i) => i.kind))].filter((k) => !['rect', 'bar', 'text', 'glow', 'logo',
      'icon'].includes(k)), [], name);
    for (const it of items) {
      if (it.kind === 'glow') continue;
      const box = it.kind === 'text' ? textBox(it) : { x: it.x, y: it.y, w: it.w ?? it.size, h: it.h ?? it.size };
      assert.ok(inside(box, { x: 0, y: 0, w: W, h: H }), `${name}: ${it.kind} ${JSON.stringify(box)}`);
      if (it.kind === 'text') {
        assert.ok(inside(box, { x: M, y: M, w: W - 2 * M, h: H - 2 * M }), `${name}: "${it.text}" outside the margins`);
        assert.doesNotMatch(it.text, /NaN|undefined|null|\[object/, name);
      }
    }
  }
});

test('layout: header, numbers, chart and footer stack in order without touching', () => {
  for (const [name, m] of Object.entries(models())) {
    const { boxes } = L.pictureLayout(m, measure);
    assert.equal(boxes.header.y, M, name);
    assert.equal(bottom(boxes.footer), H - M, `${name}: the footer sits on the bottom margin`);
    assert.ok(boxes.stats.y >= bottom(boxes.header) + 48, `${name}: numbers under the header`);
    const last = boxes.chart ?? boxes.stats;
    if (boxes.chart) assert.ok(boxes.chart.y >= bottom(boxes.stats) + 32, `${name}: chart under the numbers`);
    assert.ok(bottom(last) <= boxes.footer.y - 48, `${name}: cards above the footer`);
    if (boxes.highlight) assert.ok(boxes.highlight.y >= bottom(boxes.title), `${name}: highlight under the name`);
  }
});

test('layout: a ride with a chart always shows one; with no room for the power line the zone bar stands in', () => {
  const all = models();
  for (const [name, m] of Object.entries(all)) {
    const { boxes } = L.pictureLayout(m, measure);
    assert.equal(!!boxes.chart, !!m.chart, `${name}: the chart is ${m.chart ? 'left out' : 'drawn from nothing'}`);
  }
  const kinds = (m) => {
    const { items, boxes } = L.pictureLayout(m, measure);
    const bars = items.filter((i) => i.kind === 'bar');
    const segs = items.filter((i) => i.kind === 'rect' && i.h === 56);
    for (const b of [...bars, ...segs]) assert.ok(inside(b, boxes.chart), 'chart marks inside the card');
    return { bars: bars.length, segs: segs.length, boxes };
  };
  // two-line name + highlight + five numbers + a one-row legend: the power line still fits (≥ 96 px of plot)
  for (const name of ['longHighlight', 'longDemo']) {
    const k = kinds(all[name]);
    const { items } = L.pictureLayout(all[name], measure);
    assert.ok(all[name].highlight && k.boxes.highlight, `${name}: has the highlight pill`);
    assert.equal(k.boxes.title.h, 78 + Math.round(72 * 0.98), `${name}: two title lines at 72 px`);
    assert.deepEqual(items.filter((i) => ['32:10', '5.00'].includes(i.text)).map((i) => i.size), [136, 136],
      `${name}: the hero numbers at their largest`);
    assert.equal(all[name].stats.length, 5, `${name}: all five numbers`);
    assert.equal(k.bars, 120, `${name}: the power line`);
    assert.ok(k.boxes.chart.h >= 36 + 48 + 96 + 64 + 36, `${name}: ${k.boxes.chart.h} px chart card`);
  }
  // … and with a two-row legend the zone bar takes its place, with the same legend
  const wide = kinds(all.longWideLegend);
  assert.deepEqual([wide.bars, wide.segs], [0, 3], 'the zone bar stands in for the power line');
  const legend = L.pictureLayout(all.longWideLegend, measure).items
    .filter((i) => i.kind === 'text' && /^Z\d /.test(i.text));
  assert.deepEqual(legend.map((i) => i.text), all.longWideLegend.chart.legend.map((e) => e.text));
  assert.equal(new Set(legend.map((i) => i.y)).size, 2, 'two legend rows');
  assert.equal(kinds(all.longZones).segs, 3, 'no streams: the zone bar, as before');
  // with room, the same ride keeps the power line
  const wideZones = { ...rideOf().summary, powerZoneSecs: THREE_LONG_ZONES };
  const roomy = L.pictureModel(rideOf({ summary: wideZones }), { power: powerOf(1930, (i) => 100 + (i % 120)) });
  assert.equal(kinds(roomy).bars, 120, 'a one-line name: the power line with the two-row legend');
});

test('layout: the name on one line at 96–72 px, else two at 72–56; long words never leave the frame', () => {
  const lines = (m) => {
    const { items, boxes } = L.pictureLayout(m, measure);
    return items.filter((i) => i.kind === 'text' && i.weight === 800 && inside(textBox(i), boxes.title));
  };
  const all = models();
  assert.deepEqual(lines(all.plain).map((i) => [i.text, i.size]), [['Evening ride', 96]]);
  const long = lines(all.longName);
  assert.equal(long.length, 2);
  assert.ok(long.every((i) => i.size <= 72 && i.size >= 56));
  assert.equal(long.map((i) => i.text).join(' '), 'Sam and the very long Sunday hill climb');
  const word = lines(all.longWord);
  assert.ok(word.length <= 2 && word.every((i) => measure(i.text, i) <= W - 2 * M + 0.5));
});

test('layout: the numbers share a size per row and fit their columns; est. tags sit beside their labels', () => {
  for (const [name, m] of Object.entries(models())) {
    const { items, boxes } = L.pictureLayout(m, measure);
    const values = items.filter((i) => i.kind === 'text' && i.weight === 800
      && m.stats.some((s) => s.value === i.text));
    for (const v of values) assert.ok(inside(textBox(v), boxes.stats), `${name}: ${v.text} inside the card`);
    const heroSizes = new Set(values.slice(0, Math.min(2, values.length)).map((v) => v.size));
    assert.ok(heroSizes.size <= 1, `${name}: one hero size`);
    const est = items.filter((i) => i.kind === 'text' && i.text === 'est.');
    assert.equal(est.length, m.stats.filter((s) => s.est).length, `${name}: one est. tag per estimate`);
    // the columns never overlap: each value + unit ends before the next column starts
    const rowsByY = new Map();
    for (const it of items.filter((i) => i.kind === 'text' && inside(textBox(i), boxes.stats))) {
      const key = Math.round(it.y);
      rowsByY.set(key, [...(rowsByY.get(key) ?? []), textBox(it)].sort((a, b) => a.x - b.x));
    }
    for (const row of rowsByY.values()) {
      for (let i = 1; i < row.length; i += 1) assert.ok(row[i - 1].x + row[i - 1].w <= row[i].x + 0.5, name);
    }
  }
  const hours = L.pictureLayout(models().hours, measure).items.find((i) => i.text === '10:59:59');
  assert.ok(hours.size < 136, 'a long value shrinks to fit');
});

test('layout: power columns and the zone bar stay in the chart card; the legend names the colours', () => {
  const all = models();
  const full = L.pictureLayout(all.full, measure);
  const bars = full.items.filter((i) => i.kind === 'bar');
  assert.equal(bars.length, 120);
  for (const b of bars) assert.ok(inside(b, full.boxes.chart), 'bar inside the card');
  assert.ok(bars.every((b) => C.power.includes(b.fill)), 'zone colours');
  const legend = full.items.filter((i) => i.kind === 'text' && /^Z\d /.test(i.text));
  assert.deepEqual(legend.map((i) => i.text), all.full.chart.legend.map((e) => e.text));
  const zones = L.pictureLayout(all.zones, measure);
  const segs = zones.items.filter((i) => i.kind === 'rect' && i.h === 56);
  assert.equal(segs.length, all.zones.chart.segments.length);
  for (const sgm of segs) assert.ok(inside(sgm, zones.boxes.chart));
  assert.ok(zones.items.some((i) => i.text === 'TIME IN ZONES'));
  assert.ok(zones.items.some((i) => i.text === 'POWER' && i.align === 'right'));
  const hr = L.pictureLayout(all.hrZones, measure);
  assert.ok(hr.items.some((i) => i.text === 'HEART RATE' && i.align === 'right'));
  const noFtp = L.pictureLayout(all.noFtp, measure).items.filter((i) => i.kind === 'bar');
  assert.ok(noFtp.every((b) => b.fill === C.neutral), 'no FTP: neutral columns');
  assert.equal(L.pictureLayout(all.noChart, measure).boxes.chart, undefined);
});

test('layout: highlight pill, demo mark, logo, wordmark and tagline', () => {
  const all = models();
  const full = L.pictureLayout(all.full, measure).items;
  assert.ok(full.some((i) => i.kind === 'rect' && i.fill === 'brand' && i.h === 68));
  assert.ok(full.some((i) => i.kind === 'icon' && i.name === 'trophy' && i.color === C.onBrand));
  assert.ok(full.some((i) => i.kind === 'text' && i.text.startsWith('New personal best') && i.color === C.onBrand));
  const demo = L.pictureLayout(all.demo, measure).items;
  assert.ok(demo.some((i) => i.kind === 'rect' && i.fill === C.surface3 && i.h === 68));
  assert.ok(demo.some((i) => i.kind === 'text' && i.text === 'Demo ride' && i.color === C.text2));
  assert.ok(!demo.some((i) => i.fill === 'brand'), 'no sunset on a demo ride');
  for (const items of [full, demo, L.pictureLayout(all.corrupt, measure).items]) {
    assert.ok(items.some((i) => i.kind === 'logo' && i.size === 72));
    assert.ok(items.some((i) => i.kind === 'text' && i.text === 'Momentum'));
    assert.ok(items.some((i) => i.kind === 'text' && i.text === 'Keep the wheel turning.' && i.align === 'right'));
  }
  const date = full.find((i) => i.kind === 'text' && i.color === C.brandText);
  assert.equal(date.text, all.full.when.toLocaleUpperCase('en-GB'));
});

// ---- palette and contrast -------------------------------------------------------------------------------------------

const CSS = read('css/app.css');
function rootTokens() {
  const at = CSS.indexOf(':root {');
  const body = CSS.slice(at, CSS.indexOf('\n}', at));
  return new Map([...body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)]
    .map((m) => [m[1], m[2].trim()]));
}
const TOKENS = rootTokens();

test('palette: PICTURE_COLORS is the dark theme\'s tokens of css/app.css (UX §2.1), the default dark Sunset (3.7.1: pictureColors() gives the light and accent looks)', () => {
  const map = { bg: '--c-bg', surface1: '--c-surface-1', surface3: '--c-surface-3', line: '--c-line',
    text1: '--c-text-1', text2: '--c-text-2', onBrand: '--c-on-brand', brandA: '--c-brand-a', brandB: '--c-brand-b',
    brandText: '--c-brand-text', est: '--c-est', estSoft: '--c-est-soft' };
  for (const [key, token] of Object.entries(map)) assert.equal(C[key], TOKENS.get(token), `${key} = ${token}`);
  C.power.forEach((c, i) => assert.equal(c, TOKENS.get(`--pz${i + 1}`), `power zone ${i + 1}`));
  C.hr.forEach((c, i) => assert.equal(c, TOKENS.get(`--hz${i + 1}`), `heart-rate zone ${i + 1}`));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
  assert.equal(C.glowB, `rgb(${rgb(C.brandB)} / .16)`);
  assert.equal(C.glowA, `rgb(${rgb(C.brandA)} / .10)`);
  assert.equal(C.neutral, `rgb(${rgb(C.text2)} / .6)`);
});

/** '#RRGGBB' or 'rgb(r g b / a)' → [r, g, b, a]. */
function colour(v) {
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(v);
  assert.ok(m, `not a colour: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}
const over = (top, base) => top.slice(0, 3).map((c, i) => Math.round(c * top[3] + base[i] * (1 - top[3]))).concat(1);
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hexOf = (c) => `#${c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const P = Object.fromEntries(Object.entries(C).filter(([, v]) => typeof v === 'string')
  .map(([k, v]) => [k, colour(v)]));
const BG = P.bg;
const S1 = P.surface1;
const WASH_B = over(P.glowB, BG);
const WASH_A = over(P.glowA, BG);
const MID = P.brandA.slice(0, 3).map((c, i) => Math.round((c + P.brandB[i]) / 2)).concat(1);

/** Text pairs on the picture, as UX §7.32 prints them: [label, foreground, backgrounds]. */
const TEXT_PAIRS = [
  ['text-1 on bg / surface-1 / top-right wash / bottom-left wash', P.text1, [BG, S1, WASH_B, WASH_A]],
  ['text-2 on bg / surface-1 / top-right wash / bottom-left wash', P.text2, [BG, S1, WASH_B, WASH_A]],
  ['brand-text (the date) on bg / top-right wash', P.brandText, [BG, WASH_B]],
  ['on-brand on the highlight sunset — stop A / midpoint / stop B', P.onBrand, [P.brandA, MID, P.brandB]],
  ['text-2 on surface-3 (the demo mark)', P.text2, [P.surface3]],
  ['est on est-soft over surface-1 (the est. tag)', P.est, [over(P.estSoft, S1)]],
];
/** Marks that carry the chart (≥ 3:1 against the card). */
const MARK_PAIRS = [
  ['power zone fills Z1 … Z7 vs surface-1 (heart-rate zones use the same fills)', C.power.map(colour), [S1]],
  ['neutral columns (text-2 at 60 % over surface-1, no FTP) vs surface-1', [over(P.neutral, S1)], [S1]],
];

const row = (label, fgs, bgs, ratios) => `| ${label} | ${fgs.map(hexOf).join(' / ')} | ${
  bgs.map(hexOf).join(' / ')} | ${ratios.map((r) => r.toFixed(2)).join(' / ')} |`;

test('contrast: every text on the picture ≥ 4.5:1 and every chart mark ≥ 3:1, as UX §7.32 prints them', () => {
  const ux = read('docs/UX_SPEC.md');
  const s732 = ux.slice(ux.indexOf('\n### 7.32 '), ux.indexOf('\n## 8. '));
  assert.ok(s732.length > 100, 'UX §7.32 exists');
  for (const [label, fg, bgs] of TEXT_PAIRS) {
    const ratios = bgs.map((bg) => ratio(fg, bg));
    for (const r of ratios) assert.ok(r >= 4.5, `${label}: ${r.toFixed(2)}`);
    const want = row(label, [fg], bgs, ratios);
    assert.ok(s732.includes(want), `UX §7.32 row:\n${want}`);
  }
  for (const [label, fgs, [bg]] of MARK_PAIRS) {
    const ratios = fgs.map((fg) => ratio(fg, bg));
    for (const r of ratios) assert.ok(r >= 3, `${label}: ${r.toFixed(2)}`);
    const want = row(label, fgs, [bg], ratios);
    assert.ok(s732.includes(want), `UX §7.32 row:\n${want}`);
  }
});

// ---- deliverPicture -------------------------------------------------------------------------------------------------

function fakeEnv({ share, canShare } = {}) {
  const calls = { share: [], canShare: [], download: [], toast: [] };
  const nav = {};
  if (canShare !== undefined) {
    nav.canShare = (data) => {
      calls.canShare.push(data);
      return typeof canShare === 'function' ? canShare(data) : canShare;
    };
  }
  if (share !== undefined) nav.share = async (data) => { calls.share.push(data); return share(data); };
  return {
    calls,
    opts: { fileName: 'momentum-ride-2026-11-25.png', title: 'Evening ride', nav,
      download: (blob, name) => calls.download.push({ blob, name }), toast: (msg) => calls.toast.push(msg) },
  };
}
const PNG = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

test('deliverPicture: shares the PNG as a file with the ride name when the browser can', async () => {
  const env = fakeEnv({ canShare: (data) => data.files?.[0]?.type === 'image/png', share: () => undefined });
  assert.equal(await deliverPicture(PNG, env.opts), 'shared');
  assert.equal(env.calls.share.length, 1);
  const [{ files, title }] = env.calls.share;
  assert.equal(title, 'Evening ride');
  assert.equal(files.length, 1);
  assert.ok(files[0] instanceof File);
  assert.deepEqual([files[0].name, files[0].type, files[0].size], ['momentum-ride-2026-11-25.png', 'image/png', 4]);
  assert.deepEqual([env.calls.download, env.calls.toast], [[], []]);
});

test('deliverPicture: the rider closing the share sheet (AbortError) is no error and saves nothing', async () => {
  const abort = () => { throw Object.assign(new Error('cancel'), { name: 'AbortError' }); };
  const env = fakeEnv({ canShare: true, share: abort });
  assert.equal(await deliverPicture(PNG, env.opts), 'cancelled');
  assert.deepEqual([env.calls.download, env.calls.toast], [[], []]);
});

test('deliverPicture: no file sharing, a refusal or a failure → download, "Picture saved to Downloads."', async () => {
  const cases = {
    'no navigator.share': fakeEnv({ canShare: true }),
    'no navigator.canShare': fakeEnv({ share: () => undefined }),
    'canShare says no': fakeEnv({ canShare: false, share: () => undefined }),
    'canShare throws': fakeEnv({ canShare: () => { throw new TypeError('bad'); }, share: () => undefined }),
    'share fails': fakeEnv({ canShare: true,
      share: () => { throw Object.assign(new Error('no activation'), { name: 'NotAllowedError' }); } }),
  };
  for (const [name, env] of Object.entries(cases)) {
    assert.equal(await deliverPicture(PNG, env.opts), 'downloaded', name);
    assert.deepEqual(env.calls.download.map((d) => [d.name, d.blob]), [['momentum-ride-2026-11-25.png', PNG]], name);
    assert.deepEqual(env.calls.toast, ['Picture saved to Downloads.'], name);
  }
  const noNav = fakeEnv();
  assert.equal(await deliverPicture(PNG, { ...noNav.opts, nav: undefined }), 'downloaded');
});

// ---- copy, precache, entry points -----------------------------------------------------------------------------------

test('copy: every key the picture uses is in strings.js and in the UX §9.7 copy deck', () => {
  for (const file of ['js/ui/ride-picture-layout.js', 'js/ui/ride-picture.js']) {
    const src = read(file);
    const keys = [...src.matchAll(/\bt\('([A-Za-z0-9_.-]+)'/g)].map((m) => m[1]);
    assert.ok(keys.length > 0, file);
    for (const k of keys) assert.equal(typeof STRINGS[k], 'string', `${file}: ${k}`);
  }
  const dynamic = ['movingTime', 'distance', 'avgPower', 'avgHr', 'kcal'].map((k) => `label.${k}`)
    .concat(['km', 'mi', 'w', 'bpm', 'kcal'].map((u) => `unit.${u}`));
  for (const k of dynamic) assert.equal(typeof STRINGS[k], 'string', k);
  const ux = read('docs/UX_SPEC.md');
  const s97 = ux.slice(ux.indexOf('\n### 9.7 '), ux.indexOf('\n### 9.8 '));
  const deckRow = (keys, texts) => `| ${keys.map((k) => `\`${k}\``).join(' / ')} | ${texts.join(' / ')} |`;
  const plain = (k) => STRINGS[k].replace(/\[|\]/g, '');
  for (const keys of [['picture.share', 'picture.saved', 'picture.file'],
    ['picture.when', 'picture.highlight', 'picture.demo', 'picture.zone']]) {
    const want = deckRow(keys, keys.map(plain));
    assert.ok(s97.includes(want), `UX §9.7 row:\n${want}`);
  }
  assert.deepEqual(['picture.share', 'picture.saved', 'picture.file'].map((k) => STRINGS[k]),
    ['Share picture', 'Picture saved to Downloads.', 'momentum-ride-{date}.png']);
});

test('entry points: "Share picture" in the summary\'s share sheet and the ride ⋯ menu, imported on the tap', () => {
  const detail = read('js/ui/views/detail.js');
  const sheet = detail.slice(detail.indexOf('  openShareSheet() {'), detail.indexOf('  openMenu() {'));
  const menu = detail.slice(detail.indexOf('  openMenu() {'), detail.indexOf('  openRename() {'));
  assert.match(sheet, /\['image', t\('picture\.share'\), \(\) => this\.sharePicture\(\)\]/);
  assert.ok(sheet.indexOf("'picture.share'") < sheet.indexOf("'sum.export.tcx'"), 'first row of the share sheet');
  assert.match(menu, /\['image', t\('picture\.share'\), \(\) => this\.sharePicture\(\)\]/);
  assert.ok(menu.indexOf("'hist.row.sheet.rename'") < menu.indexOf("'picture.share'"), 'after Rename');
  assert.ok(detail.includes("import('../ride-picture.js').then((m) => m.shareRidePicture(ctx, ride, streams, { hr }))"));
  assert.doesNotMatch(detail, /^import .*ride-picture/m, 'no static import (loaded on the tap, no import cycle)');
  const sw = read('sw.js');
  for (const f of ['ride-picture.js', 'ride-picture-layout.js']) assert.ok(sw.includes(`'./js/ui/${f}'`), f);
  const index = read('index.html');
  assert.match(index, /<symbol id="i-image" viewBox="0 0 24 24">/);
  for (const name of ['trophy', 'target', 'ring', 'flame']) assert.ok(index.includes(`<symbol id="i-${name}"`), name);
});

test('the picture modules never touch the DOM at import time and never write HTML', () => {
  const layout = read('js/ui/ride-picture-layout.js');
  assert.doesNotMatch(layout, /\bdocument\b|\bwindow\b|\bnavigator\b|localStorage|indexedDB/, 'the layout is pure');
  const draw = read('js/ui/ride-picture.js');
  assert.doesNotMatch(draw, /innerHTML|outerHTML|insertAdjacentHTML/);
});
