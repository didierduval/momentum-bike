// Interval alerts (UX_SPEC §7.19, ARCHITECTURE §10 D15): the boundary maths (alertCrossing), the tracker that turns
// recorder samples into one alert per boundary — a time and a distance boundary due within 3 s become one combined
// alert — the rider's settings in canonical units (alertConfig), what an alert plays where (alertPlan), its copy as
// string keys with typed params (alertCopy) and the distance stepper of Settings › Alerts. Pure: no DOM, no timers,
// no English (js/ui/strings.js renders the keys; js/ui/ride-alert.js delivers the alert).

import { KM_PER_MI, isNum } from '../core/format.js';
import { LIMITS } from '../core/settings.js';

/** Rules of UX §7.19 (tests assert them). */
export const ALERT_RULES = Object.freeze({
  combineSec: 3,                              // time and distance boundaries ≤ 3 s of moving time apart → one alert
  bannerMs: 6000,                             // the on-screen banner stays 6 s (a tap closes it sooner)
  vibrateMs: Object.freeze([180, 90, 180]),   // the alert's own vibration pattern
  soundLateMs: 1500,                          // its sound may start this late after waking the audio (cues: 400 ms)
  tag: 'momentum-alert',                      // phone notifications replace each other under this tag
  hrAboveSec: 5,                              // 2.11.0: the heart rate above the limit this many samples → one alert
  hrRearmBpm: 5,                              // … and again only after it came this far below the limit
});

const M_PER_MI = KM_PER_MI * 1000;
const EPS = 1e-6;
const num = (v) => (isNum(v) ? v : null);
const fine = (x) => Math.round(x * 1000) / 1000;   // metres to the millimetre, seconds to the millisecond

/**
 * Metres in one unit of the rider's distance unit: 1000 (km) or 1609.344 (mi).
 * @param {'metric'|'imperial'} [units]
 */
export function unitMetres(units) {
  return units === 'imperial' ? M_PER_MI : 1000;
}

/**
 * The rider's alert settings (settings.alerts, D15) in canonical units: each interval in seconds / metres or null
 * when that alert is off (a distance never chosen is 1 km, or 1 mi in imperial), the four ways to alert, the phone
 * notification and the units. Read on every sample, so a change applies at once.
 * @param {object|null} settings
 * @returns {{ timeSec: number|null, distanceM: number|null, hrBpm: number|null, screen: boolean, sound: boolean,
 *   voice: boolean, vibrate: boolean, notify: boolean, units: 'metric'|'imperial' }} hrBpm (2.11.0): the heart-rate
 *   limit, null when that alert is off
 */
export function alertConfig(settings) {
  const a = settings?.alerts ?? {};
  const units = settings?.units === 'imperial' ? 'imperial' : 'metric';
  const distance = isNum(a.distanceM) && a.distanceM > 0 ? a.distanceM : unitMetres(units);
  return {
    timeSec: a.timeOn === true && isNum(a.timeMin) && a.timeMin > 0 ? a.timeMin * 60 : null,
    distanceM: a.distanceOn === true ? distance : null,
    hrBpm: a.hrOn === true && isNum(a.hrBpm) && a.hrBpm > 0 ? Math.round(a.hrBpm) : null,
    screen: a.screen !== false, sound: a.sound !== false, voice: a.voice === true, vibrate: a.vibrate !== false,
    notify: a.notify === true,
    units,
  };
}

/**
 * 2.10.0: the alerts that also start a new lap (settings.alerts.timeLap / distanceLap): each interval in seconds /
 * metres, or null when that alert is off or makes no lap. The recorder reads it on every sample, like the alerts.
 * @param {object|null} settings
 * @returns {{ timeSec: number|null, distanceM: number|null }}
 */
export function alertLapConfig(settings) {
  const cfg = alertConfig(settings);
  const a = settings?.alerts ?? {};
  return { timeSec: a.timeLap === true ? cfg.timeSec : null, distanceM: a.distanceLap === true ? cfg.distanceM : null };
}

/**
 * The boundary maths (UX §7.19): which multiples of each interval — counted from the ride start — a step from `prev`
 * to `cur` reached, i.e. the latest k × interval with prev < k × interval ≤ cur. One value per interval even when the
 * step passed several (after a gap); null when the interval is off, nothing moved (paused) or no boundary was passed.
 * The interval is the one of `cfg` now, so a change mid-ride applies from the next boundary.
 * @param {{ movingSec?: number|null, distanceM?: number|null }|null} prev the previous sample
 * @param {{ movingSec?: number|null, distanceM?: number|null }|null} cur this sample
 * @param {{ timeSec?: number|null, distanceM?: number|null }|null} cfg alertConfig()
 * @returns {{ timeSec: number|null, distanceM: number|null }}
 */
export function alertCrossing(prev, cur, cfg) {
  return {
    timeSec: crossed(prev?.movingSec, cur?.movingSec, cfg?.timeSec),
    distanceM: crossed(prev?.distanceM, cur?.distanceM, cfg?.distanceM),
  };
}

function crossed(a, b, step) {
  if (!isNum(a) || !isNum(b) || !isNum(step) || step <= 0 || b <= a) return null;
  const k = Math.floor(b / step + 1e-9);
  return k >= 1 && k > Math.floor(a / step + 1e-9) ? fine(k * step) : null;
}

/** The next multiple of `step` above `v`. */
function nextBoundary(v, step) {
  return fine((Math.floor(v / step + 1e-9) + 1) * step);
}

/**
 * Follows one ride's samples (the recorder 'sample' payload or LiveStats) and returns the alert due on each:
 * `{ update: false, … }` for a new alert, `{ update: true, … }` when a boundary of the other kind came within 3 s of
 * moving time — and of ride time, pauses included — after the last alert (that alert becomes the combined one: no
 * second sound), or null. A boundary is alerted once: one the other kind's alert already took (it was ≤ 3 s ahead)
 * is not alerted again. A sample that arrives paused (the Pause tap processes the seconds due first) leaves the
 * previous riding one as the reference, so a boundary it reached alerts with the sample that resumes. A new ride —
 * or a ride this tracker joins mid-way (crash recovery) — starts from its first sample, so nothing passed is replayed.
 */
export class AlertTracker {
  #ride = undefined;   // startedAt of the ride followed
  #prev = null;        // { movingSec, distanceM } of the previous riding sample
  #done = { timeSec: 0, distanceM: 0 };   // the latest boundary alerted per kind
  #last = null;        // { atSec, atRideSec, timeSec, distanceM } of the last alert (moving / ride seconds)

  /**
   * @param {object} sample recorder 'sample' payload ({ index, stats }) or LiveStats
   * @param {ReturnType<typeof alertConfig>} cfg the settings now
   * @returns {object|null} alert: { update, timeSec, distanceM, movingSec, distanceNow, heartRate, units }
   */
  step(sample, cfg) {
    const st = sample?.stats && typeof sample.stats === 'object' ? sample.stats : sample;
    if (!st || typeof st !== 'object') return null;
    const cur = { movingSec: num(st.movingSec), distanceM: num(st.distanceM) };
    if (st.startedAt !== this.#ride) {
      this.reset();
      this.#ride = st.startedAt;
      this.#prev = cur;
      return null;
    }
    // never while paused; the riding sample before stays the reference, so the resume alerts what was passed
    if (st.state !== 'riding') return null;
    const prev = this.#prev;
    this.#prev = cur;
    if (cur.movingSec === null) return null;
    const hit = alertCrossing(prev, cur, cfg);
    let timeSec = hit.timeSec !== null && hit.timeSec > this.#done.timeSec + EPS ? hit.timeSec : null;
    let distanceM = hit.distanceM !== null && hit.distanceM > this.#done.distanceM + EPS ? hit.distanceM : null;
    if (timeSec === null && distanceM === null) return null;
    const last = this.#last;
    const rideSec = num(st.elapsedSec);
    const joins = last && this.#soonAfter(last, cur.movingSec, rideSec)
      && (timeSec === null || last.timeSec === null) && (distanceM === null || last.distanceM === null);
    if (joins) {
      timeSec ??= last.timeSec;
      distanceM ??= last.distanceM;
      this.#mark(timeSec, distanceM);
      this.#last = { ...last, timeSec, distanceM };
      return this.#alert(st, cur, cfg, timeSec, distanceM, true);
    }
    if (distanceM === null && isNum(cfg?.distanceM)) distanceM = this.#soonDistance(st, cur, cfg.distanceM);
    if (timeSec === null && isNum(cfg?.timeSec)) timeSec = this.#soonTime(cur, cfg.timeSec);
    this.#mark(timeSec, distanceM);
    this.#last = { atSec: cur.movingSec, atRideSec: rideSec, timeSec, distanceM };
    return this.#alert(st, cur, cfg, timeSec, distanceM, false);
  }

  /** Forget the ride (the next sample starts a new one). */
  reset() {
    this.#ride = undefined;
    this.#prev = null;
    this.#done = { timeSec: 0, distanceM: 0 };
    this.#last = null;
  }

  /**
   * Within 3 s of the last alert in moving time and in ride time (LiveStats elapsedSec, pauses included): after a
   * pause or a stop the banner of that alert is long gone, so a boundary then is an alert of its own, never a silent
   * update. Without a ride time (plain stats) moving time decides alone.
   */
  #soonAfter(last, movingSec, rideSec) {
    const near = (now, then) => now === null || then === null || now - then <= ALERT_RULES.combineSec + EPS;
    return near(movingSec, last.atSec) && near(rideSec, last.atRideSec);
  }

  /** The next distance boundary when the current speed reaches it within 3 s (combined now, not alerted again). */
  #soonDistance(st, cur, step) {
    const v = num(st.speed) === null ? 0 : st.speed / 3.6;
    if (cur.distanceM === null || !(v > 0)) return null;
    const next = nextBoundary(cur.distanceM, step);
    const soon = (next - cur.distanceM) / v <= ALERT_RULES.combineSec + EPS;
    return soon && next > this.#done.distanceM + EPS ? next : null;
  }

  /** The next time boundary when it is at most 3 s of moving time away. */
  #soonTime(cur, step) {
    const next = nextBoundary(cur.movingSec, step);
    return next - cur.movingSec <= ALERT_RULES.combineSec + EPS && next > this.#done.timeSec + EPS ? next : null;
  }

  #mark(timeSec, distanceM) {
    if (timeSec !== null) this.#done.timeSec = Math.max(this.#done.timeSec, timeSec);
    if (distanceM !== null) this.#done.distanceM = Math.max(this.#done.distanceM, distanceM);
  }

  #alert(st, cur, cfg, timeSec, distanceM, update) {
    const hr = num(st.heartRate);
    return { update, timeSec, distanceM, movingSec: cur.movingSec, distanceNow: cur.distanceM,
      heartRate: hr !== null && hr >= 30 && hr <= 240 ? Math.round(hr) : null, units: cfg?.units ?? 'metric' };
  }
}

/**
 * 2.11.0: the heart-rate alert. Follows one ride's samples like AlertTracker and returns
 * `{ kind: 'hr', update: false, bpm, limit, units }` once the heart rate has been above the limit for 5 samples in a
 * row while riding; it alerts again only after the heart rate came 5 bpm below the limit. A second without a heart
 * rate (grips let go, the console still measuring) breaks the run but never re-arms. A new ride starts armed.
 */
export class HrAlertTracker {
  #ride = undefined;
  #above = 0;          // samples in a row above the limit
  #armed = true;

  /**
   * @param {object} sample recorder 'sample' payload ({ index, stats }) or LiveStats
   * @param {ReturnType<typeof alertConfig>} cfg the settings now
   * @returns {object|null}
   */
  step(sample, cfg) {
    const st = sample?.stats && typeof sample.stats === 'object' ? sample.stats : sample;
    if (!st || typeof st !== 'object') return null;
    if (st.startedAt !== this.#ride) {
      this.reset();
      this.#ride = st.startedAt;
    }
    const limit = num(cfg?.hrBpm);
    const hr = num(st.heartRate);
    if (limit === null || st.state !== 'riding' || hr === null) {
      this.#above = 0;
      return null;
    }
    if (hr < limit - ALERT_RULES.hrRearmBpm) this.#armed = true;
    this.#above = hr > limit ? this.#above + 1 : 0;
    if (!this.#armed || this.#above < ALERT_RULES.hrAboveSec) return null;
    this.#armed = false;
    return { kind: 'hr', update: false, bpm: Math.round(hr), limit, units: cfg?.units ?? 'metric' };
  }

  /** Forget the ride (the next sample starts a new one). */
  reset() {
    this.#ride = undefined;
    this.#above = 0;
    this.#armed = true;
  }
}

/**
 * What an alert plays (UX §7.19). A visible page: the alert's own choices — banner (with the edge flash and the
 * announcement), sound, voice, vibration — even when the general Sound & voice switches are off; an update (a boundary
 * joining the last alert) only refreshes the banner. A hidden page: nothing in the page, only the phone notification
 * when it is on and permitted (an update replaces it quietly). "Try the alert" (`test`) shows the notification too.
 * 3.15 (D58) `away`: in the Android app a ride keeps the page shown (ARCHITECTURE §11.5), so while Momentum is off
 * screen (the screen off, another app in front) the page still plays the alert's own choices, and the notification
 * comes too: `silent` when the page plays a sound or the voice itself, so nothing sounds twice. A vibration counts only
 * with `buzz`, the app's own (app 1.4.0, feedback.js setBuzzer): Android takes the page's for touch feedback, which a
 * phone may have off (the rider's Pixel does), and then the notification's own buzz is the only one.
 * @param {ReturnType<typeof alertConfig>|null} cfg
 * @param {{ hidden?: boolean, away?: boolean, buzz?: boolean, permission?: string, update?: boolean,
 *   test?: boolean }} [env]
 * @returns {{ banner: boolean, sound: boolean, voice: boolean, vibrate: boolean, notify: boolean, quiet: boolean,
 *   silent: boolean }}
 */
export function alertPlan(cfg,
  { hidden = false, away = false, buzz = false, permission = 'default', update = false, test = false } = {}) {
  const c = cfg ?? {};
  const notify = c.notify === true && permission === 'granted' && (hidden || away || test);
  if (hidden && !test) {
    return { banner: false, sound: false, voice: false, vibrate: false, notify, quiet: update, silent: false };
  }
  const fresh = !update;
  const sound = c.sound === true && fresh;
  const voice = c.voice === true && fresh;
  const vibrate = c.vibrate === true && fresh;
  return { banner: c.screen === true, sound, voice, vibrate, notify, quiet: update,
    silent: notify && away && !test && (sound || voice || (vibrate && buzz)) };
}

/**
 * The alert's copy as string keys with typed params (render with strings.t / speech): the banner icon, headline
 * ("20 minutes", "5 km", "20 minutes · 5 km"), sub-line (the other numbers now; parts without data left out, null
 * when nothing is left) and the spoken text ("20 minutes. 6.4 kilometres. Heart rate 132.").
 * @param {{ timeSec: number|null, distanceM: number|null, movingSec?: number|null, distanceNow?: number|null,
 *   heartRate?: number|null, units?: string }} alert
 * @returns {{ icon: string, headline: { key: string, params: object }, sub: { key: string, params: object }|null,
 *   speech: { key: string, params: object } }}
 */
export function alertCopy(alert) {
  const units = alert?.units === 'imperial' ? 'imperial' : 'metric';
  if (alert?.kind === 'hr') {
    // 2.11.0: "Heart rate 165" · "Above your 160 bpm" — spoken "Heart rate 165. Ease off."
    const params = { bpm: num(alert.bpm), limit: num(alert.limit), units };
    return { icon: 'heart', headline: { key: 'alert.hr.head', params }, sub: { key: 'alert.hr.sub', params },
      speech: { key: 'alert.hr.head', params } };
  }
  const timeSec = num(alert?.timeSec);
  const distanceM = num(alert?.distanceM);
  const bpm = num(alert?.heartRate);
  const movingSec = num(alert?.movingSec);
  const far = num(alert?.distanceNow);
  const hrSub = bpm === null ? null : { key: 'alert.subHr', params: { bpm, units } };
  const time = timeSec === null ? null : { key: 'alert.time', params: { n: Math.round(timeSec / 60), units } };
  const dist = distanceM === null ? null : { key: 'alert.distance', params: { n: unitCount(distanceM, units), units } };
  if (time && dist) {
    return { icon: 'clock', headline: { key: 'alert.both', params: { time, distance: dist, units } }, sub: hrSub,
      speech: { key: 'alert.both', params: { minutes: { sec: timeSec }, distance: { m: distanceM }, bpm, units } } };
  }
  if (dist) {
    return { icon: 'route', headline: dist,
      sub: movingSec === null ? hrSub : { key: 'alert.subDistance', params: { time: { sec: movingSec }, bpm, units } },
      speech: { key: 'alert.distance', params: { distance: { m: distanceM },
        minutes: movingSec === null ? null : { sec: movingSec }, bpm, units } } };
  }
  const covered = far !== null && far > 0 ? { m: far } : null;
  return { icon: 'clock', headline: time ?? { key: 'alert.time', params: { n: null, units } },
    sub: covered ? { key: 'alert.subTime', params: { distance: covered, bpm, units } } : hrSub,
    speech: { key: 'alert.time', params: { minutes: timeSec === null ? null : { sec: timeSec }, distance: covered, bpm,
      units } } };
}

/** A distance in the rider's unit, rounded to 0.1 (804.672 m → 0.5 mi; 1000 m → 0.6 mi; 5000 m → 5 km). */
function unitCount(m, units) {
  return Number((m / unitMetres(units)).toFixed(1));
}

/**
 * The alert "Try the alert" plays (Settings › Alerts): the headline the rider's intervals would give — both when both
 * are on, else the one that is on, else the time alert's interval — with no ride numbers (no sub-line).
 * @param {object|null} settings
 * @returns {object} an alert for alertCopy() / alertPlan()
 */
export function sampleAlert(settings) {
  const cfg = alertConfig(settings);
  const minutes = settings?.alerts?.timeMin;
  const timeSec = cfg.timeSec ?? (cfg.distanceM === null && isNum(minutes) && minutes > 0 ? minutes * 60 : null);
  return { update: false, timeSec, distanceM: cfg.distanceM, movingSec: null, distanceNow: null, heartRate: null,
    units: cfg.units };
}

// ---- Settings › Alerts: the distance stepper (stored in metres, shown in the rider's unit) ----------------------

/**
 * The distance alert's stepper in the rider's unit: 0.5–100 km or 0.5–60 mi, step 0.5, one decimal. A distance never
 * chosen is 1 unit; a stored one keeps its metres (5 km shows as 3.1 mi after a switch to imperial) and shows as it
 * is even outside this unit's range — 500 m is 0.3 mi, as the Settings row says — with the range widened to hold it
 * (+ then goes to 0.5 mi), never clamped to a value the alert does not use.
 * @param {number|null} distanceM settings.alerts.distanceM
 * @param {'metric'|'imperial'} [units]
 * @returns {{ value: number, unit: 'km'|'mi', min: number, max: number, step: number, decimals: number }}
 */
export function alertDistanceView(distanceM, units = 'metric') {
  const imperial = units === 'imperial';
  const lim = imperial ? LIMITS.alertDistanceMi : LIMITS.alertDistanceKm;
  // to the stepper's own precision (1e-6), so − at a widened bound is no change rather than a nudge of the metres
  const value = isNum(distanceM) && distanceM > 0 ? Math.round((distanceM / unitMetres(units)) * 1e6) / 1e6 : 1;
  return { value, unit: imperial ? 'mi' : 'km', min: Math.min(lim.min, value), max: Math.max(lim.max, value),
    step: lim.step, decimals: 1 };
}

/**
 * A stepper distance (km or mi) back to metres.
 * @param {number} value
 * @param {'metric'|'imperial'} [units]
 * @returns {number|null}
 */
export function alertDistanceFromView(value, units = 'metric') {
  return isNum(value) && value > 0 ? fine(value * unitMetres(units)) : null;
}

/**
 * The distance alert's interval for the Settings row, in the rider's unit with at most one decimal ("1", "0.5",
 * "3.1"); a distance never chosen is "1".
 * @param {number|null} distanceM
 * @param {'metric'|'imperial'} [units]
 * @returns {number}
 */
export function alertDistanceCount(distanceM, units = 'metric') {
  return isNum(distanceM) && distanceM > 0 ? unitCount(distanceM, units) : 1;
}
