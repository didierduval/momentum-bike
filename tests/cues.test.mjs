// Unit tests for js/ride/cues.js (run: node --test tests/cues.test.mjs). A fake clock drives one sample + one
// tick per ridden second; checks the UX §8 / CONTRACT_CHANGES §5.3 rules: rate limits, delayed vs dropped coach
// cues, silent short stops, halfway skipped on short goals, week once per ISO week, laps, state / restore.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CueEngine, CUE_RULES, COACH_KINDS } from '../js/ride/cues.js';
import { STRINGS, t, speech } from '../js/ui/strings.js';

const T0 = new Date(2026, 10, 25, 18, 0, 0).getTime();   // Wednesday 25 Nov 2026, 18:00 local
const WEEK = 150 * 60;
const SOUNDS = new Set(['connected', 'start', 'pause', 'pause-manual', 'resume', 'lap', 'coach', 'goal', 'pr', 'lost',
  'back', 'strap', 'nudge', 'saved', null]);

/** Engine on a fake clock; ride(sec) = one moving sample + tick per second, idle(sec) = ticks only. */
function rig(cfg = {}, t0 = T0) {
  let now = t0;
  const engine = new CueEngine({ now: () => now });
  const st = {};
  const cues = [];
  engine.on('cue', (c) => cues.push({ ...c, at: now, moving: st.movingSec }));
  engine.configure({ goal: null, ftp: 200, units: 'metric', voiceEvery: 'lap', weekBaseSec: 0, weeklyGoalSec: null,
    weekMetAtStart: false, ...cfg });
  const r = {
    engine, cues, st,
    get now() { return now; },
    advance(ms) { now += ms; },
    fresh() {
      Object.assign(st, { movingSec: 0, distanceM: 0, kcal: 0, power30s: 172, heartRate: 141, lapCount: 1,
        lap: { index: 1 }, prevLap: null, pauseKind: null, target: null });
    },
    start() { r.fresh(); engine.onEvent('state', { state: 'riding', reason: null }); },
    ride(sec, { speed = 8, kcalPerSec = 0.2 } = {}) {
      for (let i = 0; i < sec; i += 1) {
        now += 1000;
        st.movingSec += 1;
        st.distanceM += speed;
        st.kcal += kcalPerSec;
        engine.onSample({ ...st });
        engine.onTick({ ...st });
      }
    },
    idle(sec, pauseKind = null) {
      for (let i = 0; i < sec; i += 1) {
        now += 1000;
        engine.onTick({ ...st, pauseKind });
      }
    },
    pause(reason) { engine.onEvent('state', { state: 'paused', reason }); },
    resume() { engine.onEvent('state', { state: 'riding', reason: null }); },
    kinds() { return cues.map((c) => c.kind); },
    last(kind) { return cues.filter((c) => c.kind === kind).at(-1); },
  };
  r.fresh();
  return r;
}

const toastText = (c) => t(c.toast.key, c.toast.params);
const speechText = (c) => speech(c.speech.key, c.speech.params);

/** Shape + keys of a cue payload; both texts render without placeholders or "no value" dashes. */
function assertCue(c) {
  assert.deepEqual(Object.keys(c).filter((k) => !['at', 'moving', 'reason'].includes(k)).sort(),
    ['haptic', 'kind', 'sound', 'speech', 'toast']);
  assert.ok(SOUNDS.has(c.sound), `sound ${c.sound}`);
  assert.ok(c.haptic === null || typeof c.haptic === 'number' || Array.isArray(c.haptic), 'haptic');
  if (c.toast) {
    assert.equal(typeof STRINGS[c.toast.key], 'string', c.toast.key);
    assert.ok(['cue', 'lap', 'warn'].includes(c.toast.kind));
    assert.doesNotMatch(toastText(c), /^$|[{}[\]]|--|undefined|NaN/, c.toast.key);
  }
  if (c.speech) assert.doesNotMatch(speechText(c), /^$|[{}[\]]|--|undefined|NaN/, c.speech.key);
}

test('rule constants match UX §8', () => {
  assert.equal(CUE_RULES.quietStartSec, 60);
  assert.equal(CUE_RULES.coachSpacingMs, 60_000);
  assert.equal(CUE_RULES.maxWaitMs, 60_000);
  assert.equal(CUE_RULES.kindSpacingMs, 30_000);
  assert.equal(CUE_RULES.prSpacingMs, 60_000);
  assert.equal(CUE_RULES.strapSpacingMs, 60_000);
  assert.equal(CUE_RULES.lastTimeSec, 300);
  assert.equal(CUE_RULES.lastKmM, 1000);
  assert.equal(CUE_RULES.lastMiM, 1609.344);
  assert.equal(CUE_RULES.lastKcalShare, 0.1);
  assert.deepEqual([...COACH_KINDS].sort(), ['above', 'below', 'half', 'last', 'pr', 'week']);
});

test('ride start plays once per ride; payloads carry strings keys, never English', () => {
  const r = rig({ goal: { type: 'time', value: 1800, zone: null } });
  r.start();
  r.resume();
  r.engine.onEvent('state', { state: 'riding' });
  assert.deepEqual(r.kinds(), ['start']);
  const start = r.cues[0];
  assert.deepEqual(start.toast, { key: 'cue.start', params: {}, kind: 'cue' });
  assert.equal(speechText(start), 'Ride started.');
  assert.equal(start.sound, 'start');
  r.ride(1800);
  r.engine.onSample({ index: 1800, stats: { ...r.st } });   // the recorder 'sample' payload is accepted too
  assert.deepEqual(r.kinds(), ['start', 'half', 'last', 'goal']);
  r.cues.forEach(assertCue);
  for (const c of r.cues) {                     // params are data (numbers, typed values, codes), not sentences
    for (const v of Object.values({ ...c.toast?.params, ...c.speech?.params })) {
      assert.ok(typeof v !== 'string' || !/\s/.test(v), JSON.stringify(v));
    }
  }
});

test('short stops are silent; the auto-pause cue waits for the sheet; resume speaks only after a sheet', () => {
  const r = rig();
  r.start();
  r.ride(120);
  r.pause('auto');
  r.idle(6, 'short');
  r.resume();                                   // pedalled away from the banner
  assert.deepEqual(r.kinds(), ['start']);
  r.ride(10);
  r.pause('auto');
  r.idle(9, 'short');
  assert.deepEqual(r.kinds(), ['start']);
  r.idle(1, 'sheet');                           // 10 s after pausedAt: the sheet slides up
  r.idle(30, 'sheet');
  const pause = r.last('pause');
  assert.deepEqual(r.kinds(), ['start', 'pause']);
  assert.equal(pause.reason, 'auto');
  assert.equal(pause.sound, 'pause');
  assert.equal(pause.haptic, null);
  assert.equal(pause.toast, null);
  assert.equal(speechText(pause), 'Paused.');
  r.resume();
  assert.deepEqual(r.kinds(), ['start', 'pause', 'resume']);
  assert.equal(r.last('resume').haptic, null);
  assert.equal(r.last('resume').sound, 'resume');
  r.cues.forEach(assertCue);
});

test('manual pause speaks at once with a tap haptic; nudge once per pause; disconnect pauses use bike-lost', () => {
  const r = rig();
  r.start();
  r.ride(100);
  r.pause('manual');
  const pause = r.last('pause');
  assert.equal(pause.reason, 'manual');
  assert.equal(pause.sound, 'pause-manual');
  assert.equal(pause.haptic, 10);
  r.engine.onEvent('nudge', { kind: 'pedalling-while-paused' });
  r.engine.onEvent('nudge', { kind: 'pedalling-while-paused' });
  assert.equal(r.cues.filter((c) => c.kind === 'nudge').length, 1);
  assert.equal(r.last('nudge').sound, 'nudge');
  r.idle(40, 'sheet');
  r.resume();
  assert.equal(r.last('resume').haptic, 10);
  r.ride(40);
  r.pause('disconnect');
  r.engine.onEvent('bike-lost');
  assert.deepEqual(r.kinds(), ['start', 'pause', 'nudge', 'resume', 'bike-lost']);
  assert.equal(r.last('bike-lost').toast, null);
  assert.equal(speechText(r.last('bike-lost')), 'Bike disconnected. Reconnecting.');
  r.idle(5, 'sheet');
  r.engine.onEvent('bike-back');
  assert.equal(toastText(r.last('bike-back')), 'Bike reconnected');
  r.resume();                                   // a disconnect pause shows the sheet at once
  assert.equal(r.kinds().at(-1), 'resume');
  r.cues.forEach(assertCue);
});

test('any one kind at most once per 30 s (laps exempt); strap cues at most once per minute', () => {
  const r = rig();
  r.start();
  r.ride(100);
  r.pause('manual');                            // t = 100 s
  r.idle(5);
  r.resume();                                   // 105 s
  r.ride(5);
  r.pause('manual');                            // 110 s → dropped
  r.idle(5);
  r.resume();                                   // 115 s → dropped
  r.ride(20);
  r.pause('manual');                            // 135 s → 35 s after the first
  assert.deepEqual(r.kinds(), ['start', 'pause', 'resume', 'pause']);
  r.idle(5);
  r.resume();                                   // 140 s → 35 s after the first resume
  for (let lap = 2; lap <= 3; lap += 1) {       // two laps 3 s apart both play
    r.ride(3);
    Object.assign(r.st, { lapCount: lap, lap: { index: lap }, prevLap: { movingSec: 300, avgPower: 170 } });
    r.engine.onSample({ ...r.st });
    r.engine.onEvent('lap', { manual: true });
  }
  assert.equal(r.cues.filter((c) => c.kind === 'lap').length, 2);
  const strap = rig();
  strap.engine.onEvent('strap-lost');
  strap.advance(10_000);
  strap.engine.onEvent('strap-back');
  strap.advance(30_000);
  strap.engine.onEvent('strap-lost');           // 40 s → dropped
  strap.advance(21_000);
  strap.engine.onEvent('strap-lost');           // 61 s → plays
  assert.deepEqual(strap.kinds(), ['strap-lost', 'strap-back', 'strap-lost']);
  assert.equal(strap.cues[0].toast.kind, 'warn');
  assert.equal(toastText(strap.cues[0]), 'Heart-rate strap lost — reconnecting');
  assert.equal(strap.cues[1].speech, null);
  assert.equal(toastText(strap.cues[1]), 'Heart-rate strap back');
});

test('coach cues: quiet first minute, 60 s apart; blocked drift and PR cues are dropped at once', () => {
  const r = rig({ goal: { type: 'zone', value: 1800, zone: 3 } });
  r.start();
  r.ride(30);
  r.engine.onEvent('target', { state: 'above' });            // first minute → dropped
  r.ride(70);
  r.engine.onEvent('target', { state: 'below' });            // 100 s → plays
  r.ride(10);
  r.engine.onEvent('pr', { window: 60, watts: 260, prev: 250 });     // 10 s after a coach cue → dropped
  r.ride(70);
  r.engine.onEvent('target', { state: 'above' });            // 180 s → plays (80 s after the last coach cue)
  r.ride(30);
  r.engine.onEvent('pr', { window: 300, watts: 231, prev: 222 });    // 30 s after → dropped, never queued
  r.ride(120);
  assert.deepEqual(r.kinds(), ['start', 'below', 'above']);
  const below = r.cues[1];
  assert.equal(toastText(below), 'Push — aim for 150–179 W');
  assert.equal(speechText(below), 'Push a little.');
  assert.equal(below.sound, 'coach');
  assert.equal(toastText(r.cues[2]), 'Ease off — aim for 150–179 W');
});

test('a blocked halfway cue waits for its slot and says the time left at that moment', () => {
  const r = rig({ goal: { type: 'time', value: 1800, zone: null } });
  r.start();
  r.ride(880);
  r.engine.onEvent('target', { state: 'above' });            // coach cue at 880 s
  r.ride(59);                                                // halfway crossed at 900 s → waiting
  assert.deepEqual(r.kinds(), ['start', 'above']);
  r.ride(1);                                                 // 940 s: 60 s after the drift cue
  const half = r.last('half');
  assert.equal(half.moving, 940);
  assert.equal(half.at - r.cues[1].at, 60_000);
  assert.equal(toastText(half), 'Halfway — 14:20 to go');
  assert.equal(speechText(half), 'Halfway. 14 minutes to go.');
  assert.equal(half.sound, 'coach');
});

test('a waiting weekly-goal cue plays when the quiet minute ends, or is dropped after 60 s', () => {
  const ok = rig({ weekBaseSec: WEEK - 10, weeklyGoalSec: WEEK });
  ok.start();
  ok.ride(65);                                               // week crossed at 10 s, waits until 60 s
  const week = ok.last('week');
  assert.equal(week.moving, 60);
  assert.equal(toastText(week), "That's your weekly goal — 150 minutes!");
  assert.equal(speechText(week), "That's your weekly goal. 150 minutes.");
  assert.equal(week.sound, 'goal');

  const late = rig({ weekBaseSec: WEEK - 10, weeklyGoalSec: WEEK });
  late.start();
  late.ride(20);                                             // crossed at 10 s, waiting for the quiet minute
  late.pause('manual');
  late.idle(70, 'sheet');                                    // waited > 60 s → dropped
  late.resume();
  late.ride(120);
  assert.deepEqual(late.kinds(), ['start', 'pause', 'resume']);
});

test('halfway is skipped when the final stretch comes at or before it (≤ 10 min, ≤ 2 km / 2 mi)', () => {
  const cases = [
    { goal: { type: 'time', value: 600 }, kinds: ['last', 'goal'], last: '5 minutes left. Finish strong.' },
    { goal: { type: 'time', value: 1800 }, kinds: ['half', 'last', 'goal'], at: { half: 900, last: 1500 } },
    { goal: { type: 'time', value: 300 }, kinds: ['goal'] },
    { goal: { type: 'distance', value: 2000 }, kinds: ['last', 'goal'], last: '1 km to go.',
      say: '1 kilometre to go.' },
    { goal: { type: 'distance', value: 3000 }, kinds: ['half', 'last', 'goal'] },
    { goal: { type: 'distance', value: 3218.688 }, units: 'imperial', kinds: ['last', 'goal'], last: '1 mi to go.',
      say: '1 mile to go.' },
    { goal: { type: 'distance', value: 4828.032 }, units: 'imperial', kinds: ['half', 'last', 'goal'] },
    { goal: { type: 'kcal', value: 100 }, kinds: ['half', 'last', 'goal'], last: '10 kcal to go.' },
  ];
  for (const c of cases) {
    const r = rig({ goal: { zone: null, ...c.goal }, units: c.units ?? 'metric' });
    r.start();
    r.ride(c.goal.type === 'time' ? c.goal.value : 700);
    const label = JSON.stringify(c.goal);
    assert.deepEqual(r.kinds().filter((k) => k !== 'start'), c.kinds, label);
    if (c.last) assert.equal(toastText(r.last('last')), c.last, label);
    if (c.say) assert.equal(speechText(r.last('last')), c.say, label);
    for (const [kind, sec] of Object.entries(c.at ?? {})) assert.equal(r.last(kind).moving, sec, `${label} ${kind}`);
    assert.equal(r.cues.filter((x) => x.kind === 'goal').length, 1, label);
  }
});

test('goal complete is exempt from coach spacing; a goal change re-arms halfway only when not yet passed', () => {
  const r = rig({ goal: { type: 'time', value: 600, zone: null } });
  r.start();
  r.ride(598);
  r.engine.onEvent('target', { state: 'above' });            // coach cue 2 s before the goal
  r.ride(2);
  assert.deepEqual(r.kinds(), ['start', 'last', 'above', 'goal']);
  const goal = r.last('goal');
  assert.equal(toastText(goal), "Goal complete! Keep going or stop when you're ready.");
  assert.equal(speechText(goal), 'Goal complete. 10 minutes done.');

  const up = rig({ goal: { type: 'time', value: 1800, zone: null } });
  up.start();
  up.ride(1000);                                             // halfway played at 900
  up.pause('manual');
  up.engine.configure({ goal: { type: 'time', value: 3600, zone: null } });
  up.resume();
  up.ride(800);                                              // new halfway at 1800 → plays again
  assert.equal(up.cues.filter((c) => c.kind === 'half').length, 2);
  assert.equal(up.last('half').moving, 1800);

  const down = rig({ goal: { type: 'time', value: 1800, zone: null } });
  down.start();
  down.ride(1000);
  down.pause('manual');
  down.engine.configure({ goal: { type: 'time', value: 1200, zone: null } });   // 600 and 900 already passed
  down.resume();
  down.ride(300);
  assert.deepEqual(down.kinds().filter((k) => ['half', 'last', 'goal'].includes(k)), ['half', 'goal']);
  assert.equal(down.last('goal').moving, 1200);
});

test('weekly goal cue at most once per ISO week, never for demo rides', () => {
  const r = rig({ weekBaseSec: WEEK - 120, weeklyGoalSec: WEEK });
  r.start();
  r.ride(130);
  assert.equal(r.cues.filter((c) => c.kind === 'week').length, 1);
  assert.equal(r.engine.state().weekKey, '2026-11-23');      // Monday of the ride's ISO week (injected clock)
  const again = () => {
    r.engine.onEvent('state', { state: 'finished' });
    r.engine.reset();
    r.advance(3_600_000);
    r.start();
    r.ride(130);
    return r.cues.filter((c) => c.kind === 'week').length;
  };
  assert.equal(again(), 1);                                  // same week (even if misconfigured as not met)
  r.advance(7 * 86_400_000);
  assert.equal(again(), 2);                                  // next ISO week
  r.engine.configure({ weekMetAtStart: true });
  r.advance(7 * 86_400_000);
  assert.equal(again(), 2);                                  // already met when the ride started
  const demo = rig({ weekBaseSec: WEEK - 120, weeklyGoalSec: WEEK, demo: true });
  demo.start();
  demo.ride(130);
  assert.deepEqual(demo.kinds(), ['start']);
});

test('live PR: once per window per ride, ≤ 1 per minute, "est." only for estimated power, never in demo', () => {
  const r = rig();
  r.start();
  r.ride(100);
  r.engine.onEvent('pr', { window: 300, watts: 231.4, prev: 222 });
  const pr = r.last('pr');
  assert.equal(toastText(pr), 'New 5-min best — 231 W est.');
  assert.equal(speechText(pr), 'New 5-minute best. About 231 watts.');
  assert.equal(pr.sound, 'pr');
  r.ride(70);
  r.engine.onEvent('pr', { window: 300, watts: 240, prev: 231 });   // same window → ignored
  r.engine.onEvent('pr', { window: 1200, watts: 205, prev: 200 });  // plays (70 s later)
  r.ride(10);
  r.engine.onEvent('pr', { window: 3600, watts: 190, prev: 185 });  // 10 s later → dropped
  r.ride(100);
  r.engine.onEvent('pr', { window: 3600, watts: 195, prev: 185 });  // window already used this ride
  assert.deepEqual(r.cues.filter((c) => c.kind === 'pr').map((c) => c.toast.params.window.key),
    ['cue.window.300', 'cue.window.1200']);
  const bike = rig({ estimated: false });
  bike.start();
  bike.ride(100);
  bike.engine.onEvent('pr', { window: 60, watts: 400, prev: 380 });
  assert.equal(toastText(bike.last('pr')), 'New 1-min best — 400 W');
  assert.equal(speechText(bike.last('pr')), 'New 1-minute best. 400 watts.');
  const demo = rig({ demo: true });
  demo.start();
  demo.ride(100);
  demo.engine.onEvent('pr', { window: 60, watts: 400, prev: 380 });
  assert.deepEqual(demo.kinds(), ['start']);
});

test('lap cues: numbers of the closed lap and the delta, whichever comes first — lap event or sample', () => {
  const r = rig();
  r.start();
  r.ride(599);
  r.advance(1000);                                           // sample first, then the lap event (auto lap)
  Object.assign(r.st, { movingSec: 600, lapCount: 2, lap: { index: 2 },
    prevLap: { movingSec: 600, avgPower: 172.4, avgCadence: 85.2, avgHr: 140.6 } });
  r.engine.onSample({ ...r.st });
  r.engine.onEvent('lap', { auto: true });
  const lap1 = r.last('lap');
  assert.equal(toastText(lap1), 'Lap 1 · 10:00 · 172 W · 85 rpm · 141 bpm');
  assert.equal(speechText(lap1), 'Lap 1. 10 minutes. About 172 watts.');
  assert.equal(lap1.toast.kind, 'lap');
  assert.equal(lap1.haptic, null);
  r.ride(599);
  r.advance(1000);                                           // lap event first (Lap button), then the sample
  r.engine.onEvent('lap', { manual: true });
  assert.equal(r.cues.filter((c) => c.kind === 'lap').length, 1);
  Object.assign(r.st, { movingSec: 1200, lapCount: 3, lap: { index: 3 },
    prevLap: { movingSec: 600, avgPower: 178, avgCadence: 86, avgHr: 145 } });
  r.engine.onSample({ ...r.st });
  const lap2 = r.last('lap');
  assert.equal(toastText(lap2), 'Lap 2 · 10:00 · 178 W (+6) · 86 rpm · 145 bpm');
  assert.deepEqual(lap2.haptic, [20, 40, 20]);
  Object.assign(r.st, { prevLap: null });                    // stats without lap data: number only, after 2 s
  r.engine.onEvent('lap', {});
  r.idle(1);
  assert.equal(r.cues.filter((c) => c.kind === 'lap').length, 2);
  r.idle(1);
  assert.equal(toastText(r.last('lap')), 'Lap 3');
  assert.equal(speechText(r.last('lap')), 'Lap 3.');
  r.cues.forEach(assertCue);
});

test('periodic spoken updates follow voiceEvery and units, and give way to another spoken cue', () => {
  const five = rig({ voiceEvery: '5min', goal: { type: 'time', value: 1800, zone: null } });
  five.start();
  five.ride(1250);
  const periodic = five.cues.filter((c) => c.kind === 'periodic');
  assert.deepEqual(periodic.map((c) => c.moving), [300, 600, 1200]);   // 900 s is the halfway cue
  assert.equal(speechText(periodic[0]), '5 minutes. 2.4 kilometres. About 172 watts. Heart rate 141.');
  assert.equal(periodic[0].toast, null);
  assert.equal(periodic[0].sound, null);
  const km = rig({ voiceEvery: 'km', units: 'imperial', estimated: false });
  km.start();
  km.ride(210);
  assert.deepEqual(km.cues.filter((c) => c.kind === 'periodic').map((c) => c.moving), [202]);
  assert.equal(speechText(km.last('periodic')), '3 minutes. 1 mile. 172 watts. Heart rate 141.');
  const lap = rig({ voiceEvery: 'lap' });
  lap.start();
  lap.ride(700);
  assert.deepEqual(lap.kinds(), ['start']);
});

test('drift toast uses the live target band, else the zone at the frozen FTP; no toast without a band', () => {
  const r = rig({ goal: { type: 'zone', value: 1800, zone: 1 }, ftp: 200 });
  r.start();
  r.ride(100);
  r.engine.onEvent('target', { state: 'above' });
  assert.equal(toastText(r.last('above')), 'Ease off — aim for 0–109 W');
  r.st.target = { zone: 3, lowW: 150, highW: 180, recipe: null };   // LiveStats.target wins over the goal zone
  r.ride(61);
  r.engine.onEvent('target', { state: 'above' });
  assert.equal(r.cues.filter((c) => c.kind === 'above').length, 2);
  assert.equal(toastText(r.last('above')), 'Ease off — aim for 150–179 W');
  const none = rig({ goal: null, ftp: null });
  none.start();
  none.ride(100);
  none.engine.onEvent('target', { state: 'below' });
  assert.equal(none.last('below').toast, null);
  assert.equal(speechText(none.last('below')), 'Push a little.');
});

test('connection and saved cues', () => {
  const r = rig();
  r.engine.onEvent('bike-connected', { fromTap: true });
  r.engine.onEvent('bike-connected', { fromTap: true });     // within 30 s → dropped
  r.engine.onEvent('bike-lost');                             // no active ride → nothing
  assert.deepEqual(r.kinds(), ['connected']);
  const c = r.cues[0];
  assert.equal(toastText(c), 'Connected — start pedalling');
  assert.equal(speechText(c), 'Bike connected.');
  assert.equal(c.haptic, 10);
  assert.equal(c.sound, 'connected');
  r.advance(31_000);
  r.engine.onEvent('bike-connected', { fromTap: false });
  assert.equal(r.last('connected').haptic, null);
  r.engine.onEvent('bike-back');
  assert.equal(r.last('bike-back').sound, 'back');
  r.engine.onEvent('saved', { movingSec: 1920 });
  const saved = r.last('saved');
  assert.equal(saved.toast, null);
  assert.equal(saved.sound, 'saved');
  assert.equal(speechText(saved), 'Ride saved. 32 minutes.');
  r.cues.forEach(assertCue);
});

test('state / restore round trip: nothing replays, the resume speaks, later cues still come', () => {
  const a = rig({ goal: { type: 'time', value: 1800, zone: null } });
  a.start();
  a.ride(960);                                               // halfway at 900
  a.engine.onEvent('pr', { window: 300, watts: 231, prev: 222 });    // 60 s later → plays
  assert.deepEqual(a.kinds(), ['start', 'half', 'pr']);
  const saved = JSON.parse(JSON.stringify(a.engine.state()));
  assert.equal(saved.ride.half, true);
  assert.deepEqual(saved.ride.prWindows, [300]);
  assert.deepEqual(saved.ride.prev, { movingSec: 960, distanceM: 7680, kcal: a.st.kcal });

  const b = rig({ goal: { type: 'time', value: 1800, zone: null } }, a.now + 120_000);
  b.engine.restore(saved);
  Object.assign(b.st, { movingSec: 960, distanceM: 7680, kcal: a.st.kcal });
  b.resume();                                                // restored paused (manual) → "Resumed." with haptic
  b.engine.onEvent('pr', { window: 300, watts: 240, prev: 231 });    // window already celebrated
  b.ride(840);
  assert.deepEqual(b.kinds(), ['resume', 'last', 'goal']);
  assert.equal(b.cues[0].haptic, 10);
  assert.equal(b.last('last').moving, 1500);
  assert.deepEqual(b.engine.state().ride.prWindows, [300]);
  b.cues.forEach(assertCue);
  const junk = [null, 42, 'x', {}, { ride: { prWindows: 'no', lapsClosed: -1, prev: 'x' }, lastAt: { a: 'b' } }];
  for (const st of junk) {
    const e = new CueEngine({ now: () => T0 });
    assert.doesNotThrow(() => e.restore(st));
    assert.equal(e.state().ride.active, false);
  }
});

test('reset() forgets the ride but keeps the configuration', () => {
  const r = rig({ goal: { type: 'time', value: 600, zone: null } });
  r.start();
  r.ride(400);
  r.engine.onEvent('state', { state: 'finished' });
  r.engine.reset();
  assert.equal(r.engine.state().ride.active, false);
  r.start();
  r.ride(600);
  assert.deepEqual(r.kinds(), ['start', 'last', 'start', 'last', 'goal']);
});
