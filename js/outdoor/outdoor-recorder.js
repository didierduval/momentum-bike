// OutdoorRecorder (2.13.0, ARCHITECTURE §10 D43; pure: injected clock, no timers, no DOM) — a walk, run or ride
// outside, recorded from GPS fixes, heart-rate readings and motion samples the view feeds in. tick() (every 250 ms
// to 1 s) processes each whole second since the start: a second is moving when the last 10 s covered at least the
// sport's stop speed (or, walking or running, the step cadence is 60 a minute or more), and only moving seconds add
// time, a stream sample and split time. A frozen page (screen off) leaves a gap: its seconds count as moving only if
// the first fix after it shows the rider moved, and the distance joins the two points in a straight line. 4.17.1: more
// than 15 s without a usable position (a tunnel) is the same on a running page, and the seconds are shared evenly over
// the metres, so each kilometre gets its own.
// snapshot() / OutdoorRecorder.restore() keep a run across a crash or reload; finish() returns { record, streams }.

import { Climb, GEO_RULES, GpsTrack, UNIT_M, distanceM, sportOf } from './geo.js';
import { StepCounter } from './steps.js';
import { kcalFromHr } from '../ride/power-model.js';

/** Recorder rules (ms, s, m); tests assert them. */
export const OUTDOOR_RULES = Object.freeze({
  hrFreshMs: 5000,       // a heart rate older than this is no reading
  fixFreshMs: 5000,      // a position older than this is not drawn for the second
  gapSec: 15,            // more seconds than this at once: the page was frozen
  speedWindowSec: 10,    // moving and current speed: distance over the last 10 s
  paceWindowSec: 30,     // current pace: the last 30 s
  stepMoving: 60,        // steps a minute that make a second moving (walk, run)
  shortSec: 60,          // shorter than this, or under shortM, is offered to discard
  shortM: 100,
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, d = 0) => (isNum(v) ? Number(v.toFixed(d)) : null);

/** The default profile numbers for calories when the rider gave none. */
const DEFAULT_KG = 75;

/**
 * Calories from distance when there is no usable heart rate: walking and running cost about 0.75 and 1.0 kcal per
 * kg per km; cycling by MET from the average speed (Compendium of Physical Activities).
 * @param {'walk'|'run'|'ride'} sport @param {number} distM @param {number} movingSec @param {number} kg
 * @returns {number}
 */
export function kcalFromDistance(sport, distM, movingSec, kg = DEFAULT_KG) {
  const km = Math.max(0, distM) / 1000;
  const w = isNum(kg) && kg > 0 ? kg : DEFAULT_KG;
  if (sport === 'run') return w * km;
  if (sport === 'walk') return 0.75 * w * km;
  const h = Math.max(0, movingSec) / 3600;
  const kmh = h > 0 ? km / h : 0;
  const met = kmh < 16 ? 4 : kmh < 19 ? 6 : kmh < 22 ? 8 : kmh < 25 ? 10 : 12;
  return met * w * h;
}

/** Records one outdoor activity. Events are the caller's: it reads stats() after each call. */
export class OutdoorRecorder {
  /**
   * @param {{ sport?: string, units?: 'metric'|'imperial', profile?: object|null, now?: () => number }} [opts]
   */
  constructor({ sport = 'walk', units = 'metric', profile = null, now = () => Date.now() } = {}) {
    this.sport = sportOf(sport);
    this.units = units === 'imperial' ? 'imperial' : 'metric';
    this.unitM = UNIT_M[this.units];
    this.profile = profile && typeof profile === 'object' ? profile : null;
    this.now = now;
    this.state = 'idle';
    this.startedAt = null;
    this.endedAt = null;
    this.k = 0;                 // seconds processed since the start
    this.activeSec = 0;         // 3.1: seconds not paused (standing still and a frozen page count): a workout's clock
    this.movingSec = 0;
    this.distanceM = 0;
    this.maxSpeed = 0;          // m/s, from the 10 s window
    this.track = new GpsTrack({ sport: this.sport });
    this.climb = new Climb();
    this.stepper = new StepCounter();
    this.stepsBase = 0;         // steps restored from a snapshot
    this.motion = false;        // motion samples arrived
    this.pos = null;            // last position { t, lat, lon, acc, alt }
    this.acc = null;            // accuracy of the latest fix, even a weak one
    this.fixAt = null;
    this.hr = null;             // { bpm, at }
    this.hrSum = 0;
    this.hrN = 0;
    this.hrMax = 0;
    this.hrSeen = false;
    this.distAt = [];           // cumulative distance per processed second (the last 31 kept)
    this.splits = [];           // done splits { n, sec, m, hr }
    this.split = { sec: 0, hrSum: 0, hrN: 0, startM: 0 };
    this.gap = null;            // { fromSec, toSec } waiting for its first fix
    this.at = null;             // 4.17.1: { k, movingSec } at the last usable position
    this.owed = 0;              // 4.17.1: seconds since then that were not counted and that nothing showed to be still
    this.stale = 0;             // 4.17.1: positions from before the gap that came after it
    this.gaps = [];
    this.kcal = 0;
    this.kcalHrSec = 0;
    this.s = { t: [], lat: [], lon: [], alt: [], distance: [], speed: [], hr: [], cadence: [] };
  }

  get steps() { return this.stepsBase + this.stepper.steps; }

  /** @param {number} [at] epoch ms */
  start(at = this.now()) {
    if (this.state !== 'idle') return;
    this.state = 'running';
    this.startedAt = at;
  }

  /** Manual pause: no time, no distance, no steps until resume(). */
  pause() {
    if (this.state !== 'running') return;
    this.tick();
    this.state = 'paused';
  }

  resume() {
    if (this.state !== 'paused') return;
    this.k = Math.max(this.k, this.#secNow());   // paused seconds are skipped
    this.track.reset();                          // a walk while paused adds nothing
    this.climb.base = null;                      // 4.17.1: nor does a lift
    this.gap = null;
    this.at = null;
    this.owed = 0;
    this.state = 'running';
  }

  #secNow(at = this.now()) {
    return this.startedAt === null ? 0 : Math.max(0, Math.floor((at - this.startedAt) / 1000));
  }

  /**
   * A GPS fix. Ignored unless running; a weak fix only updates the accuracy shown.
   * @param {{ t: number, lat: number, lon: number, acc?: number, alt?: number|null }} fix
   * @returns {string} the GpsTrack verdict ('move', 'still', 'weak', …) or 'off'
   */
  addFix(fix) {
    if (fix && isNum(fix.acc)) this.acc = fix.acc;
    if (fix && isNum(fix.t)) this.fixAt = fix.t;
    if (this.state !== 'running') return 'off';
    this.tick();   // 4.17.1: a page just woken may hear the fix before its own clock
    if (this.#isStale(fix)) return 'stale';
    const res = this.track.add(fix);
    if (!res.point) return res.kind;
    this.pos = { ...res.point, alt: isNum(fix.alt) ? fix.alt : null };
    if (isNum(fix.alt)) this.climb.add(fix.alt);
    // 4.17.1: long without a position, the page frozen or not: the seconds owed count when the metres show movement
    const since = this.at ? this.k - this.at.k : 0;
    const long = since > OUTDOOR_RULES.gapSec;
    const open = long ? this.movingSec - this.at.movingSec + this.owed : 0;
    const moved = this.owed > 0 && open > 0 && res.addM / open >= GEO_RULES.stopSpeed[this.sport];
    if (res.addM > 0) {
      this.#cover(res.addM, moved ? this.owed : 0);
      if (long) {   // the speed window goes on at the gap's own speed: the metres did not all come in this second
        const mps = res.addM / since;
        this.distAt = Array.from({ length: OUTDOOR_RULES.paceWindowSec + 1 },
          (_, i) => this.distanceM - mps * (OUTDOOR_RULES.paceWindowSec - i));
      }
    }
    if (this.gap && (res.kind === 'move' || res.kind === 'still')) {
      this.gaps.push({ fromSec: this.gap.fromSec, toSec: this.gap.toSec, m: Math.round(res.addM), moving: moved });
      this.gap = null;
    }
    this.at = { k: this.k, movingSec: this.movingSec, t: isNum(fix.t) ? fix.t : null };
    this.owed = 0;
    this.stale = 0;
    return res.kind;
  }

  /**
   * 4.17.1: after a gap a page may first hear the position it was frozen with. By the positions' own clock it is hardly
   * newer than the last one, and taken for the first after the gap it would say that nobody moved. Three at most, in
   * case a phone gives no true times.
   */
  #isStale(fix) {
    if (!this.gap || this.stale >= 3 || !isNum(fix?.t) || !isNum(this.at?.t)) return false;
    if ((fix.t - this.at.t) / 1000 >= (this.gap.toSec - this.gap.fromSec) / 2) return false;
    this.stale += 1;
    return true;
  }

  /** 4.17.1: add metres, the seconds owed for them shared evenly, closing each split on the way. */
  #cover(m, owed) {
    let metres = m;
    let secs = owed;
    while (metres > 0) {
      const part = Math.min(metres, (this.splits.length + 1) * this.unitM - this.distanceM);
      const sec = part === metres ? secs : Math.round((secs * part) / metres);
      this.distanceM += part;
      this.movingSec += sec;
      this.split.sec += sec;
      metres -= part;
      secs -= sec;
      this.#crossSplits();
    }
  }

  /** @param {number} bpm @param {number} [at] epoch ms */
  addHr(bpm, at = this.now()) {
    if (!isNum(bpm) || bpm < 30 || bpm > 240) return;
    this.hr = { bpm: Math.round(bpm), at };
  }

  /** A devicemotion sample (acceleration including gravity, m/s²); counted while running, walking or running. */
  addMotion(at, x, y, z) {
    if (this.state !== 'running' || this.sport === 'ride' || !isNum(x) || !isNum(y) || !isNum(z)) return;
    this.motion = true;   // a phone without a motion sensor sends empty events: they never count
    this.stepper.add(at, x, y, z);
  }

  #hrNow(at) {
    return this.hr && at - this.hr.at <= OUTDOOR_RULES.hrFreshMs ? this.hr.bpm : null;
  }

  #distAgo(sec) {
    const n = this.distAt.length;
    if (!n) return null;
    return this.distAt[Math.max(0, n - 1 - sec)];
  }

  #crossSplits() {
    while (this.distanceM >= (this.splits.length + 1) * this.unitM) {
      const sp = this.split;
      this.splits.push({ n: this.splits.length + 1, sec: sp.sec, m: Math.round(this.unitM),
        hr: sp.hrN ? Math.round(sp.hrSum / sp.hrN) : null });
      this.split = { sec: 0, hrSum: 0, hrN: 0, startM: (this.splits.length) * this.unitM };
    }
  }

  /**
   * Process every whole second since the start whose end has passed. More than `gapSec` at once is a frozen page:
   * those seconds wait for the next fix (see addFix).
   * @param {number} [at] epoch ms
   */
  tick(at = this.now()) {
    if (this.state !== 'running') return;
    const target = this.#secNow(at);
    if (target - this.k > OUTDOOR_RULES.gapSec) {
      this.gap = { fromSec: this.gap?.fromSec ?? this.k, toSec: target };   // 4.17.1: frozen again before a fix: one gap
      this.owed += target - this.k;
      this.activeSec += target - this.k;   // 3.1: the world went on while the page was frozen
      this.k = target;
      this.distAt = [];
      return;
    }
    const prof = this.profile ?? {};
    const age = isNum(prof.age) ? prof.age : null;
    while (this.k < target) {
      const secAt = this.startedAt + (this.k + 1) * 1000;
      this.distAt.push(this.distanceM);
      if (this.distAt.length > OUTDOOR_RULES.paceWindowSec + 1) this.distAt.shift();
      const back = this.#distAgo(OUTDOOR_RULES.speedWindowSec);
      const speed = back === null ? 0 : (this.distanceM - back) / OUTDOOR_RULES.speedWindowSec;
      const cad = this.sport === 'ride' ? 0 : this.stepper.cadence(secAt);
      const moving = speed >= GEO_RULES.stopSpeed[this.sport] || cad >= OUTDOOR_RULES.stepMoving;
      if (moving) {
        const bpm = this.#hrNow(secAt);
        const fresh = this.pos && secAt - this.pos.t <= OUTDOOR_RULES.fixFreshMs;
        this.movingSec += 1;
        this.split.sec += 1;
        this.maxSpeed = Math.max(this.maxSpeed, speed);
        if (bpm !== null) {
          this.hrSeen = true;
          this.hrSum += bpm;
          this.hrN += 1;
          this.hrMax = Math.max(this.hrMax, bpm);
          this.split.hrSum += bpm;
          this.split.hrN += 1;
          const k = kcalFromHr({ hr: bpm, weightKg: prof.weightKg ?? DEFAULT_KG, age, sex: prof.sex ?? null,
            heightCm: prof.heightCm ?? null });
          if (isNum(k)) {
            this.kcal += k;
            this.kcalHrSec += 1;
          }
        }
        const s = this.s;
        s.t.push(this.k);
        s.lat.push(fresh ? round(this.pos.lat, 6) : null);
        s.lon.push(fresh ? round(this.pos.lon, 6) : null);
        s.alt.push(fresh && isNum(this.pos.alt) ? round(this.pos.alt, 1) : null);
        s.distance.push(round(this.distanceM, 1));
        s.speed.push(round(speed * 3.6, 1));
        s.hr.push(bpm);
        s.cadence.push(this.sport === 'ride' || !this.motion ? null : cad);
      } else if (this.sport === 'ride' || !this.motion) this.owed += 1;   // 4.17.1: a step counter would have shown a walk
      this.k += 1;
      this.activeSec += 1;
    }
  }

  /**
   * Live numbers for the screen.
   * @param {number} [at] epoch ms
   */
  stats(at = this.now()) {
    const back10 = this.#distAgo(OUTDOOR_RULES.speedWindowSec);
    const back30 = this.#distAgo(OUTDOOR_RULES.paceWindowSec);
    const speed = back10 === null ? 0 : (this.distanceM - back10) / OUTDOOR_RULES.speedWindowSec;
    const span = Math.min(OUTDOOR_RULES.paceWindowSec, Math.max(0, this.distAt.length - 1));
    const m30 = back30 === null ? 0 : this.distanceM - back30;
    const fixAge = this.fixAt === null ? null : at - this.fixAt;
    let gps = 'searching';
    if (fixAge !== null && fixAge <= 10_000) gps = isNum(this.acc) && this.acc <= GEO_RULES.maxAccM ? 'good' : 'weak';
    return {
      state: this.state,
      sport: this.sport,
      units: this.units,
      unitM: this.unitM,
      elapsedSec: this.startedAt === null ? 0 : this.#secNow(at),
      activeSec: this.activeSec,   // 3.1: a workout's clock
      movingSec: this.movingSec,
      distanceM: this.distanceM,
      moving: this.state === 'running' && (speed >= GEO_RULES.stopSpeed[this.sport]
        || (this.sport !== 'ride' && this.stepper.cadence(at) >= OUTDOOR_RULES.stepMoving)),
      speedKmh: speed * 3.6,
      paceSec: span >= 10 && m30 >= 10 ? (span / m30) * this.unitM : null,
      avgPaceSec: this.distanceM >= 50 ? (this.movingSec / this.distanceM) * this.unitM : null,
      avgSpeedKmh: this.movingSec > 0 ? (this.distanceM / this.movingSec) * 3.6 : 0,
      hr: this.#hrNow(at),
      steps: this.steps,
      cadence: this.sport === 'ride' ? 0 : this.stepper.cadence(at),
      motion: this.motion,
      gps,
      acc: this.acc,
      climbM: this.climb.up,
      splits: this.splits.length,
      lastSplit: this.splits.length ? this.splits[this.splits.length - 1] : null,
      splitSec: this.split.sec,
      splitM: this.distanceM - this.split.startM,
      waitingGap: this.gap !== null,
    };
  }

  /** Too short to keep: under a minute of moving or under 100 m. */
  isShort() {
    return this.movingSec < OUTDOOR_RULES.shortSec || this.distanceM < OUTDOOR_RULES.shortM;
  }

  /** Plain JSON that restore() takes back (kv 'activeOutdoor'). */
  snapshot() {
    return {
      v: 1, sport: this.sport, units: this.units, state: this.state, startedAt: this.startedAt, k: this.k,
      activeSec: this.activeSec,
      movingSec: this.movingSec, distanceM: this.distanceM, maxSpeed: this.maxSpeed, steps: this.steps,
      motion: this.motion, climbUp: this.climb.up, climbBase: this.climb.base, anchor: this.track.anchor,
      pos: this.pos, hrSum: this.hrSum, hrN: this.hrN, hrMax: this.hrMax, hrSeen: this.hrSeen, kcal: this.kcal,
      kcalHrSec: this.kcalHrSec, splits: this.splits, split: this.split, gaps: this.gaps, s: this.s,
      savedAt: this.now(),
    };
  }

  /**
   * A recorder from a snapshot, paused (the rider resumes or finishes it); null when the snapshot is unusable.
   * @param {unknown} snap
   * @param {{ profile?: object|null, now?: () => number }} [opts]
   * @returns {OutdoorRecorder|null}
   */
  static restore(snap, { profile = null, now = () => Date.now() } = {}) {
    if (!snap || typeof snap !== 'object' || snap.v !== 1 || !isNum(snap.startedAt) || !snap.s
      || !Array.isArray(snap.s.t)) return null;
    const r = new OutdoorRecorder({ sport: snap.sport, units: snap.units, profile, now });
    r.state = 'paused';
    r.startedAt = snap.startedAt;
    r.k = isNum(snap.k) ? snap.k : 0;
    for (const key of ['movingSec', 'distanceM', 'maxSpeed', 'hrSum', 'hrN', 'hrMax', 'kcal', 'kcalHrSec', 'activeSec']) {
      if (isNum(snap[key])) r[key] = snap[key];
    }
    r.stepsBase = isNum(snap.steps) ? snap.steps : 0;
    r.motion = snap.motion === true;
    r.hrSeen = snap.hrSeen === true;
    r.climb.up = isNum(snap.climbUp) ? snap.climbUp : 0;
    r.climb.base = isNum(snap.climbBase) ? snap.climbBase : null;
    r.pos = snap.pos ?? null;
    r.splits = Array.isArray(snap.splits) ? snap.splits : [];
    r.split = snap.split && typeof snap.split === 'object' ? snap.split : r.split;
    r.gaps = Array.isArray(snap.gaps) ? snap.gaps : [];
    for (const key of Object.keys(r.s)) r.s[key] = Array.isArray(snap.s[key]) ? snap.s[key] : [];
    return r;
  }

  /**
   * End the activity: { record, streams }. The record's id is 'o' + startedAt (saved twice, it stays one record).
   * 4.17.1: finished while paused (or found again the next day), it ended when the pause began.
   * @param {number} [at] epoch ms
   */
  finish(at = this.now()) {
    if (this.state === 'running') this.tick(at);
    else if (this.state === 'paused') at = this.startedAt + this.k * 1000;
    this.state = 'finished';
    this.endedAt = at;
    const sp = this.split;
    const splits = this.splits.slice();
    const restM = this.distanceM - sp.startM;
    if (restM >= 10 && sp.sec > 0) {
      splits.push({ n: splits.length + 1, sec: sp.sec, m: Math.round(restM), hr: sp.hrN ? Math.round(sp.hrSum / sp.hrN) : null,
        part: true });
    }
    const prof = this.profile ?? {};
    const useHr = this.kcalHrSec >= this.movingSec * 0.5 && this.kcalHrSec > 0;
    const kcal = useHr ? this.kcal * (this.movingSec / this.kcalHrSec)
      : kcalFromDistance(this.sport, this.distanceM, this.movingSec, prof.weightKg);
    const cad = this.s.cadence.filter((v) => isNum(v) && v > 0);
    const summary = {
      movingSec: this.movingSec,
      elapsedSec: this.#secNow(at),
      distanceM: Math.round(this.distanceM),
      avgSpeedKmh: this.movingSec > 0 ? round((this.distanceM / this.movingSec) * 3.6, 1) : 0,
      maxSpeedKmh: round(this.maxSpeed * 3.6, 1),
      paceSecKm: this.distanceM >= 50 ? Math.round((this.movingSec / this.distanceM) * 1000) : null,
      climbM: Math.round(this.climb.up),
      avgHr: this.hrN ? Math.round(this.hrSum / this.hrN) : null,
      maxHr: this.hrN ? this.hrMax : null,
      kcal: Math.round(kcal),
      kcalSource: useHr ? 'hr' : 'distance',
      steps: this.motion ? this.steps : null,
      avgCadence: cad.length ? Math.round(cad.reduce((a, b) => a + b, 0) / cad.length) : null,
    };
    const record = {
      id: `o${this.startedAt}`,
      kind: 'outdoor',
      startedAt: this.startedAt,
      endedAt: at,
      source: 'gps',
      outdoor: { v: 1, sport: this.sport, units: this.units, splits, gaps: this.gaps.slice() },
      summary,
      sources: { hr: this.hrSeen ? 'strap' : null, steps: this.motion ? 'phone' : null },
    };
    const streams = {};
    for (const [key, col] of Object.entries(this.s)) {
      if (key === 't' || col.some((v) => v !== null && v !== undefined)) streams[key] = col.slice();
    }
    return { record, streams };
  }
}

/** Distance helper re-exported for the view's "GPS ready" check. */
export { distanceM };
