// MachineRecorder (3.13, ARCHITECTURE §10 D55; pure, clock injectable): one session on a treadmill, rower or
// cross-trainer. Whole seconds since the start; a second counts as moving when the machine moved in it (belt or
// machine speed, strokes or steps, power; a value older than 3 s reads as 0), and only moving seconds are stored
// (streams t, speed, incline, power, cadence, hr, distance). Distance, energy and strokes come from the machine's own
// counters as deltas (the first value after the start or a reconnect is the baseline, a drop is a counter reset, and
// while paused the baseline follows), else from speed, power and cadence. Heart rate: the strap while it is fresh, else
// the machine's. Splits of 1 km (1 mile in imperial units) on a treadmill or cross-trainer, of 500 m on a rower.
// kcal: the machine's counter when it counts, else from power (rower, cross-trainer: 24 % efficiency) or the ACSM
// walking / running equations with the incline (treadmill). finish() → { record (kind 'machine'), streams }.

import { kcalFromWork } from '../ride/power-model.js';

export const MACHINE_RULES = Object.freeze({
  staleMs: 3000,       // a machine value not refreshed for this long reads as 0
  hrStaleMs: 5000,
  shortSec: 60,        // too short to keep: under a minute or 100 m
  shortM: 100,
  moveKmh: 0.3,        // the belt or the machine moves
  maxMps: 12,          // a distance step never faster than 43 km/h (a counter glitch otherwise)
});

const MI = 1609.344;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, d = 0) => (isNum(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const avg = (sum, n) => (n > 0 ? sum / n : null);

/** kcal of one second on a treadmill (ACSM walking below 7.5 km/h, running above; the incline as grade). */
export function treadmillKcalPerSec(kmh, inclinePct, weightKg) {
  if (!isNum(kmh) || kmh <= 0) return 0;
  const mMin = (kmh * 1000) / 60;
  const grade = Math.max(0, isNum(inclinePct) ? inclinePct : 0) / 100;
  const vo2 = kmh < 7.5 ? 0.1 * mMin + 1.8 * mMin * grade + 3.5 : 0.2 * mMin + 0.9 * mMin * grade + 3.5;
  const kg = isNum(weightKg) && weightKg > 0 ? weightKg : 75;
  return (vo2 * kg * 5) / 1000 / 60;   // ml O2 → l, 5 kcal per litre, per second
}

export class MachineRecorder {
  /**
   * @param {{ type?: 'treadmill'|'rower'|'crosstrainer', units?: 'metric'|'imperial', profile?: object|null,
   *   now?: () => number }} [opts] profile: { weightKg }
   */
  constructor({ type = 'treadmill', units = 'metric', profile = null, now = () => Date.now() } = {}) {
    this.type = ['treadmill', 'rower', 'crosstrainer'].includes(type) ? type : 'treadmill';
    this.units = units === 'imperial' ? 'imperial' : 'metric';
    this.profile = profile ?? {};
    this.now = now;
    this.state = 'idle';
    this.startedAt = null;
    this.endedAt = null;
    this.k = 0;                 // the last whole second handled
    this.cur = {};              // field → { v, at } from the machine
    this.strap = null;          // { v, at }
    this.last = { distance: null, energy: null, strokes: null };   // the counters' last values (baselines)
    this.distAt = null;          // when the last distance value came
    this.distanceM = 0;
    this.kcalMachine = 0;
    this.kcalCalc = 0;
    this.strokes = 0;
    this.strokeAcc = 0;          // strokes from the rate, without a counter
    this.counters = { distance: false, energy: false, strokes: false };
    this.movingSec = 0;
    this.activeSec = 0;          // seconds not paused
    this.maxSpeed = 0;
    this.sum = { power: 0, powerN: 0, cad: 0, cadN: 0, hr: 0, hrN: 0, incline: 0, inclineN: 0 };
    this.max = { power: 0, cad: 0, hr: 0, incline: null };
    this.climbM = 0;
    this.hrSource = null;        // 'strap' | 'machine'
    this.splits = [];
    this.split = { startM: 0, sec: 0, hrSum: 0, hrN: 0 };
    this.prevDist = 0;           // the distance at the last tick (splits, climb)
    this.recent = [];            // the last 10 moving seconds' distance, for a rower's pace without the machine's
    this.s = { t: [], speed: [], incline: [], power: [], cadence: [], hr: [], distance: [] };
  }

  /** @returns {number} the split length in metres */
  get splitM() {
    if (this.type === 'rower') return 500;
    return this.units === 'imperial' ? MI : 1000;
  }

  start(at = this.now()) {
    if (this.state !== 'idle') return;
    this.state = 'running';
    this.startedAt = at;
    this.k = 0;
  }

  pause() {
    if (this.state !== 'running') return;
    this.tick();
    this.state = 'paused';
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'running';
    // the seconds paused are skipped, not filled
    if (isNum(this.startedAt)) this.k = Math.max(this.k, Math.floor((this.now() - this.startedAt) / 1000));
  }

  /**
   * A partial Reading from the machine: speed, incline, power, cadence, pace500, resistance, heartRate (instant
   * values) and distance, energy, strokes (counters). `first` (a fresh link) makes the counters a baseline.
   * @param {object} r
   * @param {number} [at]
   */
  addReading(r, at = this.now()) {
    if (!r || typeof r !== 'object') return;
    for (const key of ['speed', 'incline', 'power', 'cadence', 'pace500', 'resistance', 'heartRate']) {
      if (isNum(r[key])) this.cur[key] = { v: r[key], at };
    }
    const counting = this.state === 'running';
    for (const key of ['distance', 'energy', 'strokes']) {
      if (!isNum(r[key])) continue;
      const prev = this.last[key];
      this.last[key] = r[key];
      if (r.first === true || prev === null) continue;   // a baseline
      let d = r[key] >= prev ? r[key] - prev : r[key];   // a drop: the counter restarted from 0
      if (!counting || d <= 0) continue;
      if (key === 'distance') {
        const gapSec = Math.max(1, ((at - (this.distAt ?? at)) / 1000) + 2);
        d = Math.min(d, gapSec * MACHINE_RULES.maxMps);
        this.distanceM += d;
        this.counters.distance = true;
      } else if (key === 'energy') {
        this.kcalMachine += d;
        this.counters.energy = true;
      } else {
        this.strokes += d;
        this.counters.strokes = true;
      }
    }
    if (isNum(r.distance)) this.distAt = at;
  }

  /** The strap's heart rate (preferred over the machine's while fresh). */
  addHr(bpm, at = this.now()) {
    if (isNum(bpm) && bpm >= 30 && bpm <= 240) this.strap = { v: bpm, at };
  }

  #val(key, at) {
    const c = this.cur[key];
    return c && at - c.at <= MACHINE_RULES.staleMs ? c.v : null;
  }

  #hr(at) {
    if (this.strap && at - this.strap.at <= MACHINE_RULES.hrStaleMs) return { v: this.strap.v, src: 'strap' };
    const c = this.cur.heartRate;
    if (c && at - c.at <= MACHINE_RULES.hrStaleMs) return { v: c.v, src: 'machine' };
    return null;
  }

  /** Whether the machine moves now. */
  movingAt(at = this.now()) {
    const speed = this.#val('speed', at) ?? 0;
    const cad = this.#val('cadence', at) ?? 0;
    const power = this.#val('power', at) ?? 0;
    if (this.type === 'treadmill') return speed > MACHINE_RULES.moveKmh;
    return cad > 0 || power > 0 || speed > MACHINE_RULES.moveKmh;
  }

  /** Catch up with the clock: one sample per whole second while running. */
  tick(at = this.now()) {
    if (this.state !== 'running' || !isNum(this.startedAt)) return;
    const k = Math.floor((at - this.startedAt) / 1000);
    while (this.k < k) {
      this.k++;
      this.#second(this.startedAt + this.k * 1000, at);
    }
  }

  #second(secAt, at) {
    this.activeSec++;
    const when = Math.min(secAt, at);
    const moving = this.movingAt(when);
    const speed = this.#val('speed', when);
    const incline = this.#val('incline', when);
    const power = this.#val('power', when);
    const cad = this.#val('cadence', when);
    const hr = this.#hr(when);
    if (!moving) {
      this.prevDist = this.distanceM;
      return;
    }
    this.movingSec++;
    if (!this.counters.distance && isNum(speed) && speed > 0) this.distanceM += speed / 3.6;
    if (this.type === 'rower' && !this.counters.strokes && isNum(cad) && cad > 0) {
      this.strokeAcc += cad / 60;
      const whole = Math.floor(this.strokeAcc);
      this.strokes += whole;
      this.strokeAcc -= whole;
    }
    const dm = Math.max(0, this.distanceM - this.prevDist);
    this.prevDist = this.distanceM;
    this.recent.push(dm);
    if (this.recent.length > 10) this.recent.shift();
    if (isNum(speed)) this.maxSpeed = Math.max(this.maxSpeed, speed);
    if (isNum(incline)) {
      this.sum.incline += incline;
      this.sum.inclineN++;
      this.max.incline = this.max.incline === null ? incline : Math.max(this.max.incline, incline);
      if (incline > 0) this.climbM += (dm * incline) / 100;
    }
    if (isNum(power)) {
      this.sum.power += power;
      this.sum.powerN++;
      this.max.power = Math.max(this.max.power, power);
    }
    if (isNum(cad) && cad > 0) {
      this.sum.cad += cad;
      this.sum.cadN++;
      this.max.cad = Math.max(this.max.cad, cad);
    }
    if (hr) {
      this.sum.hr += hr.v;
      this.sum.hrN++;
      this.max.hr = Math.max(this.max.hr, hr.v);
      if (this.hrSource !== 'strap') this.hrSource = hr.src;
    }
    // kcal without the machine's counter
    if (this.type === 'treadmill') this.kcalCalc += treadmillKcalPerSec(speed, incline, this.profile?.weightKg);
    else if (isNum(power) && power > 0) this.kcalCalc += kcalFromWork(power / 1000);
    // splits
    const sp = this.split;
    sp.sec++;
    if (hr) {
      sp.hrSum += hr.v;
      sp.hrN++;
    }
    while (this.distanceM - sp.startM >= this.splitM) {
      this.splits.push({ n: this.splits.length + 1, sec: sp.sec, m: this.splitM, hr: sp.hrN ? Math.round(sp.hrSum / sp.hrN) : null });
      sp.startM += this.splitM;
      sp.sec = 0;
      sp.hrSum = 0;
      sp.hrN = 0;
    }
    const s = this.s;
    s.t.push(this.k);
    s.speed.push(isNum(speed) ? round(speed, 2) : null);
    s.incline.push(isNum(incline) ? round(incline, 1) : null);
    s.power.push(isNum(power) ? Math.round(power) : null);
    s.cadence.push(isNum(cad) ? round(cad, 1) : null);
    s.hr.push(hr ? Math.round(hr.v) : null);
    s.distance.push(Math.round(this.distanceM));
  }

  /** @returns {number} kcal so far (the machine's counter when it counts) */
  get kcal() {
    return this.counters.energy && this.kcalMachine > 0 ? this.kcalMachine : this.kcalCalc;
  }

  /** Live numbers for the screen. */
  stats(at = this.now()) {
    const speed = this.#val('speed', at);
    const moving = this.state === 'running' && this.movingAt(at);
    const unitM = this.units === 'imperial' ? MI : 1000;
    const hr = this.#hr(at);
    let pace500 = this.#val('pace500', at);
    if (!isNum(pace500) && this.type === 'rower') {
      const m = this.recent.reduce((a, b) => a + b, 0);
      pace500 = m >= 5 && moving ? Math.round((this.recent.length * 500) / m) : null;
    }
    const sp = this.split;
    return {
      type: this.type,
      units: this.units,
      state: this.state,
      moving,
      startedAt: this.startedAt,
      movingSec: this.movingSec,
      activeSec: this.activeSec,
      distanceM: this.distanceM,
      speedKmh: isNum(speed) ? speed : null,
      avgSpeedKmh: this.movingSec > 0 ? (this.distanceM / this.movingSec) * 3.6 : null,
      maxSpeedKmh: this.maxSpeed,
      unitM,
      paceSec: isNum(speed) && speed > 0.5 ? Math.round((unitM / 1000) * (3600 / speed)) : null,
      avgPaceSec: this.distanceM >= 50 ? Math.round((this.movingSec / this.distanceM) * unitM) : null,
      pace500: moving && isNum(pace500) ? pace500 : null,
      avgPace500: this.distanceM >= 50 ? Math.round((this.movingSec / this.distanceM) * 500) : null,
      incline: this.#val('incline', at),
      climbM: this.climbM,
      power: this.#val('power', at),
      avgPower: avg(this.sum.power, this.sum.powerN),
      cadence: this.#val('cadence', at),
      avgCadence: avg(this.sum.cad, this.sum.cadN),
      strokes: Math.round(this.strokes),
      resistance: this.#val('resistance', at),
      hr: hr ? hr.v : null,
      avgHr: avg(this.sum.hr, this.sum.hrN),
      kcal: this.kcal,
      splits: this.splits.length,
      lastSplit: this.splits[this.splits.length - 1] ?? null,
      splitSec: sp.sec,
      splitM: Math.max(0, this.distanceM - sp.startM),
      splitLen: this.splitM,
    };
  }

  /** Too short to keep (the finish asks first). */
  isShort() {
    // a rower or a cross-trainer may send no distance at all: then a minute of strokes or steps is enough
    const metres = this.type === 'treadmill' || this.distanceM > 0;
    return this.movingSec < MACHINE_RULES.shortSec || (metres && this.distanceM < MACHINE_RULES.shortM);
  }

  /** Plain JSON that restore() takes back (kv 'activeMachine'). */
  snapshot() {
    return {
      v: 1, type: this.type, units: this.units, state: this.state, startedAt: this.startedAt, k: this.k,
      distanceM: this.distanceM, kcalMachine: this.kcalMachine, kcalCalc: this.kcalCalc, strokes: this.strokes,
      counters: { ...this.counters }, movingSec: this.movingSec, activeSec: this.activeSec, maxSpeed: this.maxSpeed,
      sum: { ...this.sum }, max: { ...this.max }, climbM: this.climbM, hrSource: this.hrSource,
      splits: this.splits.slice(), split: { ...this.split }, s: this.s, savedAt: this.now(),
    };
  }

  /**
   * A recorder from a snapshot, paused (the rider resumes or finishes); null when the snapshot is unusable.
   * @param {unknown} snap
   * @param {{ profile?: object|null, now?: () => number }} [opts]
   * @returns {MachineRecorder|null}
   */
  static restore(snap, { profile = null, now = () => Date.now() } = {}) {
    if (!snap || typeof snap !== 'object' || snap.v !== 1 || !isNum(snap.startedAt) || !snap.s
      || !Array.isArray(snap.s.t)) return null;
    const r = new MachineRecorder({ type: snap.type, units: snap.units, profile, now });
    r.state = 'paused';
    r.startedAt = snap.startedAt;
    for (const key of ['k', 'distanceM', 'kcalMachine', 'kcalCalc', 'strokes', 'movingSec', 'activeSec', 'maxSpeed',
      'climbM']) {
      if (isNum(snap[key])) r[key] = snap[key];
    }
    r.prevDist = r.distanceM;
    if (snap.counters && typeof snap.counters === 'object') {
      for (const key of Object.keys(r.counters)) r.counters[key] = snap.counters[key] === true;
    }
    for (const key of Object.keys(r.sum)) if (isNum(snap.sum?.[key])) r.sum[key] = snap.sum[key];
    for (const key of Object.keys(r.max)) if (isNum(snap.max?.[key])) r.max[key] = snap.max[key];
    r.hrSource = snap.hrSource === 'strap' || snap.hrSource === 'machine' ? snap.hrSource : null;
    r.splits = Array.isArray(snap.splits) ? snap.splits.filter((x) => x && isNum(x.sec)) : [];
    if (snap.split && isNum(snap.split.startM)) r.split = { startM: snap.split.startM, sec: Number(snap.split.sec) || 0,
      hrSum: Number(snap.split.hrSum) || 0, hrN: Number(snap.split.hrN) || 0 };
    for (const key of Object.keys(r.s)) r.s[key] = Array.isArray(snap.s[key]) ? snap.s[key] : [];
    return r;
  }

  /**
   * End the session: { record, streams }. The record's id is 'm' + startedAt (saved twice, it stays one record).
   * @param {number} [at] epoch ms
   * @param {{ demo?: boolean, device?: { name?: string|null, protocol?: string|null }, belt?: object|null }} [meta]
   */
  finish(at = this.now(), { demo = false, device = null, belt = null } = {}) {
    if (this.state === 'running') this.tick(at);
    else if (this.state === 'paused') at = this.startedAt + this.k * 1000;   // 4.17.1: it ended when the pause began
    this.state = 'finished';
    this.endedAt = at;
    const splits = this.splits.slice();
    const sp = this.split;
    const restM = this.distanceM - sp.startM;
    if (restM >= 10 && sp.sec > 0) {
      splits.push({ n: splits.length + 1, sec: sp.sec, m: Math.round(restM), hr: sp.hrN ? Math.round(sp.hrSum / sp.hrN) : null,
        part: true });
    }
    const machineKcal = this.counters.energy && this.kcalMachine > 0;
    const kcalSource = machineKcal ? 'machine' : this.type === 'treadmill' ? 'acsm' : 'power';
    const summary = {
      movingSec: this.movingSec,
      elapsedSec: isNum(this.startedAt) ? Math.max(0, Math.round((at - this.startedAt) / 1000)) : 0,
      distanceM: Math.round(this.distanceM),
      avgSpeedKmh: this.movingSec > 0 ? round((this.distanceM / this.movingSec) * 3.6, 1) : 0,
      maxSpeedKmh: round(this.maxSpeed, 1),
      paceSecKm: this.distanceM >= 50 ? Math.round((this.movingSec / this.distanceM) * 1000) : null,
      pace500Sec: this.distanceM >= 50 ? Math.round((this.movingSec / this.distanceM) * 500) : null,
      climbM: Math.round(this.climbM),
      avgIncline: round(avg(this.sum.incline, this.sum.inclineN), 1),
      maxIncline: this.max.incline === null ? null : round(this.max.incline, 1),
      avgPower: this.sum.powerN ? Math.round(this.sum.power / this.sum.powerN) : null,
      maxPower: this.sum.powerN ? Math.round(this.max.power) : null,
      avgCadence: this.sum.cadN ? round(this.sum.cad / this.sum.cadN, 1) : null,
      maxCadence: this.sum.cadN ? round(this.max.cad, 1) : null,
      strokes: this.type === 'rower' && this.strokes > 0 ? Math.round(this.strokes) : null,
      avgHr: this.sum.hrN ? Math.round(this.sum.hr / this.sum.hrN) : null,
      maxHr: this.sum.hrN ? Math.round(this.max.hr) : null,
      kcal: Math.round(this.kcal),
      kcalSource,
    };
    const record = {
      id: `m${this.startedAt}`,
      kind: 'machine',
      startedAt: this.startedAt,
      endedAt: at,
      source: demo ? 'sim' : 'machine',
      device: { name: device?.name ?? null, protocol: device?.protocol ?? null },
      machine: { v: 1, type: this.type, units: this.units, splits, belt: belt ?? null },
      summary,
      sources: { hr: this.hrSource },
    };
    const streams = {};
    for (const [key, col] of Object.entries(this.s)) {
      if (key === 't' || col.some((v) => v !== null && v !== undefined)) streams[key] = col.slice();
    }
    return { record, streams };
  }
}
