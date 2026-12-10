// Test rig for js/ride/recorder.js (not a test file itself): a RideRecorder on a fake clock with a TEB6-like
// bike, driven in 250 ms steps the way app.js drives it (tick() every 250 ms, one bike notification per second
// at +500 ms). Used by tests/recorder.test.mjs and tests/recorder-data.test.mjs.

import { RideRecorder, RECORDER_EVENTS } from '../js/ride/recorder.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';

/** Thursday 26 Nov 2026, 17:00:00 UTC — a whole second, so readings at +500 ms sit mid-tick. */
export const T0 = Date.UTC(2026, 10, 26, 17, 0, 0);
export const NOW_YEAR = 2026;

/** What a Toputure TEB6 offers (CONTRACT_CHANGES §2.2): telemetry, manual knob, no control. */
export const TEB6 = Object.freeze({
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
});
export const TEB6_INFO = Object.freeze({ name: 'Toputure TEB6', protocol: 'ftms' });

export const rep = (v, n) => Array(n).fill(v);

/** Settings v2 defaults with a (deep) patch applied and validated. */
export function makeSettings(patch = {}) {
  return patchSettings(mergeSettings({}, { nowYear: NOW_YEAR }), patch, { nowYear: NOW_YEAR });
}

function feedAll(recs, at, fields) {
  if (!fields) return;
  const { hrm, ...bike } = fields;
  for (const rec of recs) {
    if (Object.keys(bike).length) rec.ingest({ source: 'bike', at, ...bike });
    if (hrm !== undefined) rec.ingest({ source: 'hrm', at, heartRate: hrm });
  }
}

/**
 * Advance `clock.now` by `sec` seconds in 250 ms steps. At +500 ms of each second, `feed` (an object, or a function
 * of the second's index within this call) gives bike fields (plus `hrm` for a strap reading) or null; every
 * `tickEvery` ms each recorder ticks; `onStep(now)` runs after every step.
 */
export function drive(recs, clock, sec, feed = null, { tickEvery = 250, onStep = null } = {}) {
  const steps = Math.round(sec * 4);
  let second = 0;
  for (let k = 0; k < steps; k += 1) {
    clock.now += 250;
    if (feed && clock.now % 1000 === 500) {
      feedAll(recs, clock.now, typeof feed === 'function' ? feed(second) : feed);
      second += 1;
    }
    if (clock.now % tickEvery === 0) for (const rec of recs) rec.tick();
    onStep?.(clock.now);
  }
}

/**
 * A recorder wired like app.js: capabilities + device info, bike connected (unless `connect: false`), every event
 * recorded as { type, p, at }. `askFirst: true` asks before an automatic start, as the app does (3.14, D56).
 */
export function rig({ settings = {}, caps = TEB6, info = TEB6_INFO, connect = true, start = T0, gripWarmup = false,
  askFirst = false } = {}) {
  const clock = { now: start };
  let current = makeSettings(settings);
  const getSettings = () => current;
  // 2.10.6: the console's grip warm-up (D19) hides a steady bike heart rate for up to 8 s; only the grip tests want it
  // 3.14 (D56): the app's recorder asks before an automatic start; the tests about anything else start after 2 s
  const rec = new RideRecorder({ now: () => clock.now, getSettings, gripWarmup, askFirst });
  const events = [];
  for (const type of RECORDER_EVENTS) rec.on(type, (p) => events.push({ type, p, at: clock.now }));
  rec.setCapabilities(caps, info);
  if (connect) rec.setBikeConnected(true);
  return {
    rec,
    events,
    clock,
    getSettings,
    get now() { return clock.now; },
    patch(patch) { current = patchSettings(current, patch, { nowYear: NOW_YEAR }); },
    of(type) { return events.filter((e) => e.type === type).map((e) => e.p); },
    types() { return events.filter((e) => e.type !== 'sample').map((e) => e.type); },
    clear() { events.length = 0; },
    run(sec, feed = null, opts = {}) { drive([rec], clock, sec, feed, opts); },
  };
}

/** Fails on any NaN or undefined inside `value` (Infinity is allowed: open zone bounds). */
export function assertClean(assert, value, path = 'value') {
  if (value === undefined) assert.fail(`${path} is undefined`);
  if (typeof value === 'number') assert.ok(!Number.isNaN(value), `${path} is NaN`);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertClean(assert, v, `${path}.${k}`);
  }
}
