// 2.11.0 heart-rate features (UX §7.52, §9.46, ARCHITECTURE §10 D42): a zone ride by heart rate (goal, recorder
// band and on-target seconds, the live chip, the goal sheet's words), the heart-rate alert (HrAlertTracker, its copy,
// the Settings row) and Progress › Heart rate (rideHrPoint, hrTrendModel). Synthetic numbers only. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, LIMITS, mergeSettings, validateRideGoal } from '../js/core/settings.js';
import { hrTargetBand, hrZones } from '../js/ride/metrics.js';
import { ALERT_RULES, HrAlertTracker, alertConfig, alertCopy } from '../js/ride/alerts.js';
import { HR_TREND_RULES, hrTrendModel, rideHrPoint } from '../js/ride/hr-trend.js';
import { onTargetChip } from '../js/ui/views/ride-live.js';
import { goalEnv, goalFromPicks, hrZoneOption, initialPicks, todayOption } from '../js/ui/sheets.js';
import { goalText, t } from '../js/ui/strings.js';
import { rideName, setTranslator } from '../js/core/format.js';
import { PAGE_LISTS } from '../js/ui/views/settings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { rig } from './recorder-rig.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const HR_GOAL = { type: 'zone', value: 1800, zone: 2, by: 'hr' };

// ---- zone ride by heart rate -----------------------------------------------------------------------------------

test('a zone goal keeps by: "hr"; a power zone keeps its 1.x shape', () => {
  assert.deepEqual(validateRideGoal(HR_GOAL), HR_GOAL);
  assert.deepEqual(validateRideGoal({ type: 'zone', value: 1800, zone: 2, by: 'power' }),
    { type: 'zone', value: 1800, zone: 2 });
  assert.deepEqual(validateRideGoal({ type: 'time', value: 600, by: 'hr' }), { type: 'time', value: 600, zone: null });
  const zones = hrZones(180);
  assert.deepEqual(hrTargetBand(2, zones), { by: 'hr', lowBpm: 108, highBpm: 126 });
  assert.equal(hrTargetBand(5, zones).highBpm, Infinity);
  assert.equal(hrTargetBand(9, zones), null);
});

test('recorder: on-target seconds and the state follow the heart rate; a second without one changes nothing', () => {
  const r = rig({ settings: { profile: { maxHr: 180 }, goals: { ride: HR_GOAL } } });   // Z2 108–126 bpm
  r.run(10, { cadence: 85, heartRate: 115 });
  assert.equal(r.rec.slots.hero, 'heartRate', 'the automatic screen makes heart rate the big number');
  let st = r.rec.stats();
  assert.deepEqual([st.targetState, st.onTargetSec], ['in', 10]);
  assert.deepEqual(st.target, { zone: 2, by: 'hr', lowBpm: 108, highBpm: 126 });
  r.run(6, { cadence: 85 });                              // grips let go: the heart rate goes stale after 5 s
  st = r.rec.stats();
  assert.equal(st.targetState, 'in', 'no heart rate: the state stays');
  assert.ok(st.onTargetSec <= 15, 'and no second counts once it is gone');
  r.run(12, { cadence: 85, heartRate: 140 });             // beyond 126 + 3.6 for 10 samples
  assert.equal(r.rec.targetState, 'above');
  r.run(3, { cadence: 85, heartRate: 120 });
  assert.equal(r.rec.targetState, 'in');
  assert.ok(r.of('target').some((p) => p.state === 'above'));
  const own = rig({ settings: { profile: { maxHr: 180 }, goals: { ride: HR_GOAL },
    display: { layout: { hero: 'power', b1: null, b2: null, s1: null, s2: null, s3: null } } } });
  own.run(3, { cadence: 85, heartRate: 115 });
  assert.equal(own.rec.slots.hero, 'power', 'the rider’s own layout stays');
  const done = r.rec.finish();
  assert.equal(done.ride.goal.by, 'hr');
  assert.ok(done.ride.summary.onTargetSec > 10);
});

test('the live chip in bpm: push, ease off, on target, waiting', () => {
  const target = { zone: 2, by: 'hr', lowBpm: 108, highBpm: 126 };
  assert.deepEqual(onTargetChip(null, { target, hr: 100 }), { kind: 'below', icon: 'arrow-up', text: 'Push · 8 bpm to go' });
  assert.deepEqual(onTargetChip('above', { target, hr: 130 }),
    { kind: 'above', icon: 'arrow-down', text: 'Ease off · 5 bpm over' });
  assert.deepEqual(onTargetChip('in', { target, hr: 115, onTargetSec: 75 }),
    { kind: 'in', icon: 'heart', text: 'Heart on target · 1:15' });
  assert.deepEqual(onTargetChip('in', { target, hr: null }), { kind: 'wait', icon: 'heart', text: 'Waiting for heart rate' });
  assert.equal(onTargetChip(null, { target: { ...target, zone: 5, lowBpm: 162, highBpm: Infinity }, hr: 190 }).kind, 'in',
    'zone 5 has no top');
  assert.equal(onTargetChip(null, { target: { lowW: 110, highW: 150 }, power: 100 }).text, 'Push · 10 W to go',
    'a power zone as before');
});

test('the goal sheet, the Today card and the ride\'s name say heart rate', () => {
  const picks = initialPicks(HR_GOAL, 'metric');
  assert.deepEqual([picks.zoneBy, picks.zone, picks.zoneMin], ['hr', 2, 30]);
  assert.deepEqual(goalFromPicks('zone', picks, 'metric'), HR_GOAL);
  assert.deepEqual(goalFromPicks('zone', { ...picks, zoneBy: 'power' }, 'metric'), { type: 'zone', value: 1800, zone: 2 });
  const env = goalEnv({ settings: mergeSettings({ profile: { maxHr: 180 } }) });
  assert.equal(env.hrZones.length, 5);
  assert.deepEqual(hrZoneOption(2, env), { key: 'h2', title: 'Zone 2 · Light — easy, you can chat', sub: '108–125 bpm',
    todaySub: 'Easy, you can chat · 108–125 bpm' });
  const today = todayOption(HR_GOAL, env);
  assert.deepEqual([today.title, today.zone, today.icon], ['30 min · HR zone 2 Light', 'h2', 'target']);
  assert.equal(goalText(HR_GOAL), '30 min · HR Light');
  assert.equal(goalText(HR_GOAL, { style: 'header' }), 'HR Light');
  assert.equal(goalEnv({ settings: mergeSettings({}) }).hrZones, null, 'no age, no max HR: no zones');
  setTranslator(t);
  assert.equal(rideName(Date.UTC(2026, 11, 4, 17), HR_GOAL), 'Light heart-rate ride');
  const src = read('js/ui/sheets.js');
  assert.match(src, /dataset: \{ fk: `zone-by-\$\{by\}` \}/, 'Power · Heart rate in the Zone tab');
  assert.match(src, /const noZone = noPower && !env\.hrZones;/, 'a bike without power still rides a heart-rate zone');
});

// ---- the heart-rate alert ---------------------------------------------------------------------------------------

test('settings: the heart-rate alert is off at 160 bpm, 100–220; alertConfig gives the limit only when on', () => {
  assert.deepEqual([DEFAULT_SETTINGS.alerts.hrOn, DEFAULT_SETTINGS.alerts.hrBpm], [false, 160]);
  assert.deepEqual(LIMITS.alertHrBpm, { min: 100, max: 220, step: 1 });
  const a = (alerts) => mergeSettings({ alerts }).alerts;
  assert.equal(a({ hrBpm: 90 }).hrBpm, 100);
  assert.equal(a({ hrBpm: 300 }).hrBpm, 220);
  assert.equal(a({ hrOn: 'yes' }).hrOn, false);
  assert.equal(alertConfig(mergeSettings({ alerts: { hrBpm: 150 } })).hrBpm, null);
  assert.equal(alertConfig(mergeSettings({ alerts: { hrOn: true, hrBpm: 150 } })).hrBpm, 150);
});

test('HrAlertTracker: 5 samples above → one alert; again only after 5 bpm below; never paused or without a heart rate', () => {
  const tr = new HrAlertTracker();
  const cfg = { hrBpm: 150, units: 'metric' };
  const st = (heartRate, state = 'riding') => ({ stats: { startedAt: 1, state, heartRate } });
  const run = (values, state) => values.map((v) => tr.step(st(v, state), cfg));
  assert.deepEqual(ALERT_RULES.hrAboveSec, 5);
  assert.deepEqual(run([151, 152, 153, 154]).filter(Boolean), [], '4 above: nothing yet');
  const [alert] = run([155]);
  assert.deepEqual(alert, { kind: 'hr', update: false, bpm: 155, limit: 150, units: 'metric' });
  assert.deepEqual(run(Array(30).fill(160)).filter(Boolean), [], 'staying above: no second alert');
  assert.deepEqual(run([148, 147, 160, 160, 160, 160, 160]).filter(Boolean), [], 'not 5 below yet: still disarmed');
  run([144]);
  assert.equal(run([151, 151, 151, 151, 151]).filter(Boolean).length, 1, 'came down to 144: armed again');
  const fresh = new HrAlertTracker();
  const gaps = [151, 151, null, 151, 151, 151, 151].map((v) => fresh.step(st(v), cfg));
  assert.deepEqual(gaps.filter(Boolean), [], 'a second without a heart rate breaks the run');
  assert.equal(fresh.step(st(151), cfg)?.bpm, 151);
  const paused = new HrAlertTracker();
  assert.deepEqual(Array(8).fill(0).map(() => paused.step(st(170, 'paused'), cfg)).filter(Boolean), []);
  assert.equal(new HrAlertTracker().step(st(170), { hrBpm: null }), null, 'off: nothing');
  const copy = alertCopy(alert);
  assert.deepEqual([copy.icon, t(copy.headline.key, copy.headline.params), t(copy.sub.key, copy.sub.params)],
    ['heart', 'Heart rate 155', 'Above your 150 bpm']);
  assert.equal(EN['alert.hr.head.voice'], 'Heart rate {bpm}. Ease off.');
});

test('Settings › Sound, voice & alerts: Heart-rate alert under Ride alerts; app.js steps it with the interval alerts', () => {
  assert.deepEqual(PAGE_LISTS.sound[1], ['set.group.alerts',
    ['alertTime', 'alertDistance', 'alertHr', 'alertWith', 'alertTry', 'notify']]);
  assert.equal(t('set.group.alerts'), 'Ride alerts');
  assert.equal(t('set.alerts.hr.value', { n: 160 }), 'Above 160 bpm');
  const app = read('js/app.js');
  assert.match(app, /const hr = safe\(\(\) => hrAlerts\.step\(payload, cfg\), 'hrAlerts\.step'\);/);
  // 3.15 (D58): with the rider's notification numbers, a "Now …" line in the notification
  assert.match(app, /if \(hr\) safe\(\(\) => rideAlert\.deliverAlert\(hr, ctx, \{ now, away \}\), 'hr alert delivery'\);/);
});

// ---- Progress › Heart rate --------------------------------------------------------------------------------------

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 4, 18).getTime();   // Friday 4 Dec 2026, 18:00 local
const point = (daysAgo, avgHr, avgPower, hrSec = 600) => ({ startedAt: NOW - daysAgo * DAY, hrSec, avgHr, avgPower });

test('rideHrPoint: only the seconds with a heart rate, the power in those seconds; under 2 minutes no point', () => {
  const hr = [null, ...Array(150).fill(120), null, null];
  const power = [300, ...Array(150).fill(150), 0, 0];
  assert.deepEqual(rideHrPoint({ startedAt: 5 }, { hr, power }), { startedAt: 5, hrSec: 150, avgHr: 120, avgPower: 150 });
  assert.equal(rideHrPoint({ startedAt: 5 }, { hr: Array(119).fill(120), power: Array(119).fill(100) }), null);
  assert.equal(rideHrPoint({ startedAt: 5 }, { hr: Array(130).fill(120), power: [] }).avgPower, null, 'no power: no effort');
  assert.equal(HR_TREND_RULES.minHrSec, 120);
});

test('hrTrendModel: 8 weekly averages, the last 28 days\' average, the effort per heartbeat against the 28 before', () => {
  const points = [point(40, 130, 130), point(35, 130, 130), point(10, 120, 132), point(3, 120, 132, 1200)];
  const m = hrTrendModel(points, NOW);
  assert.equal(m.weeks.length, 8);
  assert.equal(m.weeks[7].start, new Date(2026, 10, 30).getTime(), 'this week starts on Monday');
  assert.equal(m.weeks[7].avgHr, 120);
  assert.equal(m.avgHr, 120);
  assert.equal(m.rides, 2);
  assert.deepEqual(m.change, { pct: 10, beats: 9, dir: 'better' }, '132 / 120 against 130 / 130: 10 % more per beat, 9 % fewer beats');
  assert.deepEqual(hrTrendModel([point(40, 130, 130), point(10, 120, 132), point(3, 120, 132)], NOW).change, null,
    'one ride before: no change yet');
  assert.equal(hrTrendModel([point(40, 120, 120), point(35, 120, 120), point(10, 121, 120), point(3, 121, 120)], NOW)
    .change.dir, 'same');
  assert.equal(hrTrendModel([point(40, 120, 130), point(35, 120, 130), point(10, 130, 120), point(3, 130, 120)], NOW)
    .change.dir, 'worse');
  assert.equal(hrTrendModel([], NOW).avgHr, null);
});

test('the Progress card, its strings in three languages, the release', () => {
  const src = read('js/ui/views/progress.js');
  assert.match(src, /this\.hrTrendCard\(rides, now\),/);
  assert.match(src, /if \(!list\.length\) return null;/, 'no card without a ride with a heart rate');
  assert.match(read('css/app.css'), /\.hrtrend__bars \{/);
  assert.match(read('sw.js'), /'\.\/js\/ride\/hr-trend\.js'/);
  for (const d of [EN, FR, DE]) {
    for (const k of ['prog.hr.title', 'prog.hr.effort', 'goal.hr.zone', 'alert.hr.head', 'set.alerts.hr.title',
      'rel.r2110.1', 'rel.r2110.2', 'rel.r2110.3']) assert.ok(d[k], k);
  }
  assert.equal(t('prog.hr.effort', { signed: { signed: 4 } }), 'Effort per heartbeat: +4 % vs the 4 weeks before');
  assert.deepEqual(RELEASES.find((r) => r.v === '2.11.0'), { v: '2.11.0', day: '2026-12-04', lines: 3 });
});
