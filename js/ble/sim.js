// SimulatedBike: demo/test bike with the BikeConnection interface, v2 members included (ARCHITECTURE §5,
// CONTRACT_CHANGES §2.2). Profile 'teb6' (default): a Toputure TEB6 (manual 16-level knob, ~1 Hz, speed =
// cadence × 0.2579 km/h, TEB1-style cadence-only power, grip HR only while held, no control). 'smart':
// resistance 1–32, ERG and simulation change the modelled power. autoPedal (default false): the rider
// idles (0 rpm at-rest frames) until setAutoPedal(true) or setRider({ cadence }). dropConnection() runs
// the real retry countdown. Pure: timers, clock and random are injected.

import { Emitter } from '../core/emitter.js';
import { SVC, CHR, nameOf } from './uuids.js';
import { cmd } from './protocols/ftms.js';

const TICK_MS = 1000;               // the bike notifies Indoor Bike Data about once per second
const CONNECT_MS = 600;             // simulated GATT connect + discovery + subscriptions
const DEFAULT_DROP_MS = 5000;       // simulateDrop()
const DROP_CONNECTION_MS = 8000;    // dropConnection(): the demo sheet's "Drop the connection"
const GIVE_UP_MS = 5 * 60 * 1000;   // the real reconnect loop gives up after 5 min (BLE_TIMING.giveUpAfter)
const RECONNECT_DELAYS = Object.freeze([1000, 2000, 4000, 8000, 10000]);   // BLE_TIMING.reconnectDelays
const MAX_STEP_S = 5;               // longer timer gaps (suspended tab) are not integrated
const LOG_MAX = 500;
const KMH_PER_RPM = 0.2579;         // Toputure firmware: speed is cadence × this constant
// 1.2 (UX §7.22, D19): like the TEB6 console, the grips' value starts every new contact at 72 bpm and counts up
// 3 bpm every 2 s until it meets the pulse, then follows it; letting go sends 0 (no contact).
const GRIP_DEFAULT_BPM = 72;
const GRIP_STEP_BPM = 3;
const GRIP_STEP_MS = 2000;
const WARMUP_S = 180;               // the rider eases in over the first 3 minutes
const SURGE_EVERY_S = 75;           // mean gap between surges once warmed up
const COAST_EVERY_S = 300;          // mean gap between short coasting breaks once warmed up
const BATTERY_PCT = 87;
const ERG_MIN_RPM = 30;             // smart ERG: below this cadence the brake cannot hold the target

/** What a TEB6 offers: telemetry only, no resistance field, no control (manual knob). */
const TEB6_CAPABILITIES = Object.freeze({
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
});
const SMART_RESISTANCE = Object.freeze({ min: 1, max: 32, step: 1 });
const SMART_POWER = Object.freeze({ min: 0, max: 800, step: 1 });
/** The full-capability simulator (TEB5-like ranges): resistance, ERG and simulation control. */
const SMART_CAPABILITIES = Object.freeze({
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: true, resistanceControl: SMART_RESISTANCE, powerControl: SMART_POWER, simulation: true,
});
const PROFILES = Object.freeze({
  teb6: Object.freeze({
    id: 'sim', name: 'Demo bike', model: 'TEB6 profile (simulated)', levels: 16, defaultLevel: 4,
    capabilities: TEB6_CAPABILITIES,
  }),
  smart: Object.freeze({
    id: 'sim-smart', name: 'Demo smart bike', model: 'Smart bike profile (simulated)', levels: 32,
    defaultLevel: 8, capabilities: SMART_CAPABILITIES,
  }),
});

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

/** TEB1 firmware power: 1.25 W per rpm floored to 5 W steps (58 rpm → 70 W, 64 → 80 W); knob ignored. */
function bikePower(cadence) {
  return Math.floor((cadence * 1.25) / 5) * 5;
}

/** Firmware speed in km/h at FTMS resolution (0.01 km/h). */
function bikeSpeed(cadence) {
  return Math.round(cadence * KMH_PER_RPM * 100) / 100;
}

/** Smart brake: watts at a resistance level (1–32) and cadence; ≈ 106 W at level 8 and 80 rpm. */
function levelPower(cadence, level) {
  if (!(cadence > 0)) return 0;
  return Math.round(cadence * (0.6 + 0.09 * level) * Math.sqrt(cadence / 80));
}

/** Smart simulation mode: the grade as a resistance level (0 % → 8, +2.5 levels per %, 1–32). */
function gradeLevel(grade) {
  return clamp(Math.round(8 + grade * 2.5), SMART_RESISTANCE.min, SMART_RESISTANCE.max);
}

/** Flat-road speed in km/h for `watts`: 85 kg rider + bike, Crr 0.005, CdA 0.4 m², ρ 1.225, 97 % drivetrain. */
function virtualSpeed(watts) {
  if (!(watts > 0)) return 0;
  const p = watts * 0.97;
  let lo = 0;
  let hi = 30; // m/s
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2;
    if (v * (0.005 * 85 * 9.81 + 0.5 * 1.225 * 0.4 * v * v) > p) hi = v;
    else lo = v;
  }
  return Math.round(lo * 3.6 * 100) / 100;
}

/** Clamp into the range and round to its step. */
function snap(value, range) {
  const clamped = clamp(value, range.min, range.max);
  const stepped = range.min + Math.round((clamped - range.min) / range.step) * range.step;
  return Math.round(Math.min(range.max, stepped) * 1000) / 1000;
}

/**
 * A reading as an Indoor Bike Data frame (flags 0x0B54: speed, cadence, distance, power, energy, HR,
 * elapsed; 0x0B74 adds the resistance level), only for the diagnostics log. The HR field stays 0:
 * grip HR goes out on 0x2A37.
 */
function encodeIndoorBikeData(r) {
  const withResistance = Number.isFinite(r.resistance);
  const u = (x, max) => clamp(Math.round(x || 0), 0, max);
  const s16 = (x) => clamp(Math.round(x || 0), -32768, 32767);
  const fields = [                             // [byte count, value], little-endian
    [2, withResistance ? 0x0b74 : 0x0b54],
    [2, u(r.speed * 100, 0xffff)],
    [2, u(r.cadence * 2, 0xffff)],
    [3, u(r.distance, 0xffffff)],
    ...(withResistance ? [[2, s16(r.resistance)]] : []),
    [2, s16(r.power)],
    [2, u(r.energy, 0xfffe)],
    [2, 0xffff],                               // energy per hour: not available
    [1, 0xff],                                 // energy per minute: not available
    [1, 0],                                    // heart rate field: 0, as on the TEB5
    [2, u(r.elapsed, 0xffff)],
  ];
  const bytes = [];
  for (const [size, value] of fields) {
    const raw = value < 0 ? value + 0x10000 : value;   // sint16 two's complement
    for (let i = 0; i < size; i++) bytes.push(Math.floor(raw / 2 ** (8 * i)) & 0xff);
  }
  return Uint8Array.from(bytes);
}

/** GATT layout of the profile (TEB6: FitShow-type module, research product.md §7.4). Fresh copy. */
function gattTree(profile) {
  const svc = (uuid, chars) => ({
    uuid,
    name: nameOf(uuid),
    characteristics: chars.map(([c, properties]) => ({ uuid: c, name: nameOf(c), properties })),
  });
  const common = [
    svc(SVC.HRS, [[CHR.HR_MEASUREMENT, ['notify']]]),
    svc(SVC.DIS, [
      [CHR.MANUFACTURER, ['read']],
      [CHR.MODEL, ['read']],
      [CHR.FIRMWARE, ['read']],
    ]),
    svc(SVC.BATTERY, [[CHR.BATTERY_LEVEL, ['read', 'notify']]]),
  ];
  if (profile === 'smart') {
    return [
      svc(SVC.FTMS, [
        [CHR.FTMS_FEATURE, ['read']],
        [CHR.INDOOR_BIKE_DATA, ['notify']],
        [CHR.TRAINING_STATUS, ['read', 'notify']],
        [CHR.SUPPORTED_RESISTANCE, ['read']],
        [CHR.SUPPORTED_POWER, ['read']],
        [CHR.FTMS_CONTROL_POINT, ['write', 'indicate']],
        [CHR.FTMS_STATUS, ['notify']],
      ]),
      ...common,
    ];
  }
  return [
    svc(SVC.FTMS, [
      [CHR.FTMS_FEATURE, ['read']],
      [CHR.INDOOR_BIKE_DATA, ['notify']],
      [CHR.FTMS_CONTROL_POINT, ['write', 'indicate']],
      [CHR.FTMS_STATUS, ['notify']],
    ]),
    svc(SVC.FITSHOW, [
      [CHR.FITSHOW_NOTIFY, ['notify']],
      [CHR.FITSHOW_WRITE, ['writeWithoutResponse']],
    ]),
    ...common,
  ];
}

/**
 * Rider + console model. Cadence: warm-up ramp, slow drift, surges, short coasting breaks, noise and
 * a first-order leg/flywheel response. Grips are picked up and released every 20–90 s. Heart rate
 * follows effort (cadence × level) with a 25 s rise / 40 s recovery lag. Every random draw is
 * independent of the level, so two seeded runs at different levels see the same rider events.
 * An inactive rider (autoPedal off) does not pedal or hold the grips and draws no cadence randoms.
 */
class RiderModel {
  /** @param {() => number} random */
  constructor(random) {
    this.random = random;
    this.reset();
  }

  /** New console session: the rider gets back on the bike. */
  reset() {
    const r = this.random;
    this.t = 0;
    this.cadence = 0;               // smoothed crank cadence, rpm
    this.base = 74 + r() * 10;      // comfortable cadence for this session
    this.drift = 0;
    this.surgeLeft = 0;
    this.surgeExtra = 0;
    this.coastLeft = 0;
    this.restHr = 64 + r() * 8;
    this.hr = this.restHr + 8;
    this.gripsHeld = false;
    this.gripTimer = 8 + r() * 10;
  }

  /** The rider starts pedalling on their own: warm-up from now, grips picked up after 8–18 s. */
  mount() {
    this.t = 0;
    this.surgeLeft = 0;
    this.coastLeft = 0;
    this.gripsHeld = false;
    this.gripTimer = 8 + this.random() * 10;
  }

  /**
   * Advance the model by `dt` seconds.
   * @param {boolean} [active] false: nobody pedals on their own (a forced cadence still applies)
   * @returns {{ cadence: number, heartRate: number|null }} heartRate is null while the grips are free
   */
  step(dt, level, forcedCadence, forcedGrips, active = true) {
    if (active) {
      this.t += dt;
      this.#events(dt);
    }
    const cadence = active ? this.#cadence(dt, level, forcedCadence) : this.#idleCadence(dt, forcedCadence);
    const modelGrips = active ? this.#grips(dt) : false;
    const grips = forcedGrips ?? modelGrips;
    const heartRate = this.#heart(dt, cadence, level);
    return { cadence, heartRate: grips ? heartRate : null };
  }

  #events(dt) {
    const r = this.random;
    if (this.coastLeft > 0) {
      this.coastLeft = Math.max(0, this.coastLeft - dt);
    } else if (this.surgeLeft > 0) {
      this.surgeLeft = Math.max(0, this.surgeLeft - dt);
    } else if (this.t > WARMUP_S) {
      if (r() < dt / COAST_EVERY_S) {
        this.coastLeft = 3 + r() * 6;
      } else if (r() < dt / SURGE_EVERY_S) {
        this.surgeLeft = 10 + r() * 20;
        this.surgeExtra = 8 + r() * 14;
      }
    }
    // Slow, mean-reverting drift of the comfortable cadence.
    this.drift = clamp(this.drift + (r() - 0.5) * 1.2 * dt - this.drift * 0.02 * dt, -6, 6);
  }

  #cadence(dt, level, forced) {
    const r = this.random;
    const noise = (r() + r() + r() - 1.5) * 1.6;
    if (forced != null) {
      this.cadence = forced;
      return forced;
    }
    let target = 0;
    if (this.coastLeft <= 0) {
      const warm = this.t < WARMUP_S ? 0.8 + 0.2 * (this.t / WARMUP_S) : 1;
      const surge = this.surgeLeft > 0 ? this.surgeExtra : 0;
      target = (this.base * warm + this.drift + surge) * (1 - 0.01 * (level - 1));
    }
    const tau = target === 0 ? 0.8 : target < this.cadence ? 1.5 : 2.5;
    this.cadence += (target - this.cadence) * (1 - Math.exp(-dt / tau));
    if (target === 0 && this.cadence < 10) this.cadence = 0;   // crank stopped: no more pulses
    return this.cadence > 0 ? Math.max(0, Math.round(this.cadence + noise)) : 0;
  }

  /** Nobody pedals: the crank coasts to a stop (or follows a forced cadence). No random draw. */
  #idleCadence(dt, forced) {
    if (forced != null) {
      this.cadence = forced;
      return forced;
    }
    this.cadence -= this.cadence * (1 - Math.exp(-dt / 0.8));
    if (this.cadence < 10) this.cadence = 0;
    return Math.round(this.cadence);
  }

  #grips(dt) {
    this.gripTimer -= dt;
    if (this.gripTimer <= 0) {
      this.gripsHeld = !this.gripsHeld;
      this.gripTimer = this.gripsHeld ? 30 + this.random() * 60 : 20 + this.random() * 40;
    }
    return this.gripsHeld;
  }

  #heart(dt, cadence, level) {
    const effort = Math.min(1.3, Math.pow(cadence / 80, 1.5) * (0.5 + 0.0375 * level));
    const target = Math.min(190, this.restHr + 100 * effort + (0.15 * this.t) / 60);
    const tau = target > this.hr ? 25 : 40;
    this.hr += (target - this.hr) * (1 - Math.exp(-dt / tau));
    const noise = this.random() - 0.5;
    return clamp(Math.round(this.hr + noise), 40, 240);
  }
}

/**
 * Simulated bike with the BikeConnection interface.
 * Events: 'state' (string), 'data' (Reading, source 'bike'), 'info' ({ info, capabilities }),
 * 'log' (entry), 'machine-status' ({ code, name, ... } as parseMachineStatus gives), 'error' (message),
 * 'retry' ({ attempt, nextRetryAt, errorCode: null }).
 */
export class SimulatedBike extends Emitter {
  #timers;
  #random;
  #rider;
  #profile;
  #autoPedal;
  #state = 'idle';
  #info;
  #lastError = null;
  #logBuffer = [];
  #waiters = [];
  #gen = 0;                 // bumped on every timer reset; stale callbacks compare and bail out
  #ticker = null;
  #connectTimer = null;
  #dropTimer = null;
  #lastTickAt = 0;
  #discovered = false;      // connected at least once: GATT tree known, canReconnect
  #hasControl = false;
  #level;
  #forcedCadence = null;
  #forcedGrips = null;
  #distanceM = 0;
  #energyKcal = 0;
  #elapsedS = 0;
  #drop = null;             // { startedAt, wakeAt, attempt, nextAt, resetCounters, answering }
  #retryForever = false;
  #lastDataAt = null;
  #firstPending = false;
  #grip = { shown: null, stepAt: 0, met: false };   // teb6: the console's grip value (GRIP_* above)
  #mode = 'resistance';     // smart: 'resistance' | 'erg' | 'sim'
  #targetPower = 0;
  #simParams = { windSpeed: 0, grade: 0, crr: 0.004, cw: 0.51 };

  /**
   * @param {{ profile?: 'teb6'|'smart', autoPedal?: boolean, setInterval?: Function,
   *   clearInterval?: Function, setTimeout?: Function, clearTimeout?: Function, now?: () => number,
   *   random?: () => number }} [opts]
   *   profile: 'teb6' (default) or 'smart' (unknown values: 'teb6'). autoPedal (default false): the
   *   rider model pedals on its own from the start. Timer defaults are the globals; a clear function
   *   left out while its set function is injected is a no-op (stale callbacks are ignored anyway).
   *   Inject a seeded `random` for deterministic runs.
   */
  constructor(opts = {}) {
    super();
    const {
      setInterval: si, clearInterval: ci, setTimeout: st, clearTimeout: ct, now, random, profile, autoPedal,
    } = opts ?? {};
    this.#timers = {
      setInterval: (fn, ms) => (si ? si(fn, ms) : setInterval(fn, ms)),
      clearInterval: (id) => (si ? ci?.(id) : clearInterval(id)),
      setTimeout: (fn, ms) => (st ? st(fn, ms) : setTimeout(fn, ms)),
      clearTimeout: (id) => (st ? ct?.(id) : clearTimeout(id)),
      now: () => (now ? now() : Date.now()),
    };
    const rnd = random ?? Math.random;
    this.#random = () => {
      const x = rnd();
      return Number.isFinite(x) ? clamp(x, 0, 0.999999) : 0.5;
    };
    this.#profile = Object.hasOwn(PROFILES, profile) ? profile : 'teb6';
    this.#autoPedal = autoPedal === true;
    const p = PROFILES[this.#profile];
    this.#info = { id: p.id, name: p.name, protocol: 'sim' };
    this.#level = p.defaultLevel;
    this.#rider = new RiderModel(this.#random);
    if (profile !== undefined && profile !== this.#profile) {
      this.#addLog('error', `Unknown simulator profile ${String(profile)}; using teb6`);
    }
    this.#addLog('info', this.#profile === 'smart'
      ? 'Simulator ready (smart profile: resistance 1-32, ERG, simulation)'
      : 'Simulator ready (TEB6 profile: manual knob, cadence-only power, grip HR)');
  }

  /** The simulator needs no Bluetooth, so it is always supported. */
  static isSupported() {
    return true;
  }

  /** @returns {'teb6'|'smart'} */
  get profile() { return this.#profile; }

  /** @returns {boolean} the rider model pedals on its own */
  get autoPedal() { return this.#autoPedal; }

  /** @returns {number|null} the cadence forced with setRider() (0 = "Stop pedalling"), null when the model decides */
  get forcedCadence() { return this.#forcedCadence; }

  /** @returns {string} 'idle'|'connecting'|'connected'|'reconnecting'|'disconnected' */
  get state() { return this.#state; }

  /** @returns {{ id: string, name: string, protocol: 'sim', manufacturer?: string, model?: string,
   *   firmware?: string, battery?: number }} a copy */
  get info() { return { ...this.#info }; }

  /** @returns {object} the profile's fixed Capabilities (a copy) */
  get capabilities() {
    const c = PROFILES[this.#profile].capabilities;
    return {
      ...c,
      resistanceControl: c.resistanceControl ? { ...c.resistanceControl } : null,
      powerControl: c.powerControl ? { ...c.powerControl } : null,
    };
  }

  /** @returns {string|null} last human-readable error */
  get lastError() { return this.#lastError; }

  /** @returns {null} the simulator never fails a connection */
  get lastErrorCode() { return null; }

  /** @returns {number} reconnect attempt running or scheduled next during a drop; 0 otherwise */
  get reconnectAttempt() {
    const d = this.#drop;
    if (!d) return 0;
    return d.nextAt !== null ? d.attempt + 1 : Math.max(d.attempt, 1);
  }

  /** @returns {number|null} epoch ms of the next simulated reconnect attempt */
  get nextRetryAt() { return this.#drop?.nextAt ?? null; }

  /** @returns {number|null} epoch ms of the last emitted Reading */
  get lastDataAt() { return this.#lastDataAt; }

  /** @returns {boolean} connected once: reconnect() works without connect() */
  get canReconnect() { return this.#discovered; }

  /** @returns {number} level the model uses: the TEB6 knob (1–16) or the smart resistance (1–32) */
  get level() { return this.#level; }

  /**
   * Connect: 'connecting', then 'connected' about 600 ms later. Each new connection starts a fresh
   * console session (counters at 0, rider back on the bike). Joins an attempt already in progress.
   * @param {{ acceptAll?: boolean }} [opts] accepted for interface parity
   * @returns {Promise<boolean>} true once connected; false if cancelled or the reconnect gave up
   */
  async connect(opts = {}) {
    if (this.#state === 'connected') return true;
    const done = new Promise((resolve) => this.#waiters.push(resolve));
    if (this.#state !== 'connecting' && this.#state !== 'reconnecting') {
      this.#startConnect(opts?.acceptAll ? 'Connecting (all devices)' : 'Connecting');
    }
    return done;
  }

  /**
   * Reconnect without the chooser (BikeConnection parity). During a drop it is "Reconnect now": the
   * console answers and the bike is back ~600 ms later. From a resting state: a new console session
   * like connect(), once the simulator was connected before (canReconnect).
   * @returns {Promise<boolean>}
   */
  async reconnect() {
    if (this.#state === 'connected') return true;
    if (this.#state !== 'connecting' && !this.#drop && !this.#discovered) {
      this.#addLog('info', 'Reconnect: never connected yet; use connect()');
      return false;
    }
    const done = new Promise((resolve) => this.#waiters.push(resolve));
    if (this.#drop) this.#reconnectNow();
    else if (this.#state !== 'connecting') this.#startConnect('Reconnecting (no chooser)');
    return done;
  }

  /**
   * Silent reconnect. The simulator is always "known", whatever the id.
   * @param {string|null} [id]
   * @returns {Promise<boolean>}
   */
  async reconnectKnown(id) {
    if (this.#state === 'connected') return true;
    this.#addLog('info', `Silent reconnect requested (${id ?? 'no saved id'})`);
    return this.connect();
  }

  /** User-initiated disconnect: readings stop and nothing reconnects by itself. */
  async disconnect() {
    const was = this.#state;
    this.#clearTimers();
    this.#drop = null;
    this.#hasControl = false;
    if (was !== 'idle' && was !== 'disconnected') {
      this.#addLog('info', 'Disconnected by user');
      this.#setState('disconnected');
    }
    this.#settle(false);
  }

  /**
   * true while a ride is active: a drop never gives up (retries every 10 s after the backoff).
   * @param {boolean} on
   */
  setRetryForever(on) {
    const next = on === true;
    if (next === this.#retryForever) return;
    this.#retryForever = next;
    this.#addLog('info', next ? 'Reconnects: no time limit (ride active)' : 'Reconnects: give up after 5 minutes');
    const d = this.#drop;
    if (!d || d.answering || this.#dropTimer === null) return;
    // on: the last window only waited to give up, so plan a real retry; off: a try planned at or past
    // the 5-minute mark would never run, so drop the countdown and wait for the mark only (real loop)
    if (next ? d.nextAt === null : d.nextAt !== null && d.nextAt >= d.startedAt + GIVE_UP_MS) {
      this.#clearTimers();
      this.#scheduleRetry();
    }
  }

  /**
   * Smart profile: Set Target Resistance (1–32, snapped). TEB6: not possible (manual knob).
   * @param {number} level @returns {Promise<boolean>}
   */
  async setResistance(level) {
    const arg = Number.isFinite(level) ? level : '?';
    if (this.#profile !== 'smart') {
      return this.#unsupported(`setResistance(${arg})`, 'resistance is a manual knob on this bike');
    }
    if (!Number.isFinite(level)) return this.#unsupported(`setResistance(${arg})`, 'not a number');
    const target = snap(level, SMART_RESISTANCE);
    const raw = Math.round(target * 10);
    return this.#control(`Set Target Resistance ${target}`,
      toHex(cmd.setTargetResistance(target, { encoding: 'int16x10' })),
      { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: target },
      toHex([0x07, raw & 0xff, (raw >> 8) & 0xff]),
      () => { this.#mode = 'resistance'; this.#level = target; });
  }

  /**
   * Smart profile: ERG target (0–800 W): the modelled power holds it above 30 rpm. TEB6: not possible.
   * @param {number} watts @returns {Promise<boolean>}
   */
  async setTargetPower(watts) {
    const arg = Number.isFinite(watts) ? watts : '?';
    if (this.#profile !== 'smart') {
      return this.#unsupported(`setTargetPower(${arg})`, 'no ERG mode; power is a cadence estimate');
    }
    if (!Number.isFinite(watts)) return this.#unsupported(`setTargetPower(${arg})`, 'not a number');
    const target = snap(watts, SMART_POWER);
    const bytes = cmd.setTargetPower(target);
    return this.#control(`Set Target Power ${target} W`, toHex(bytes),
      { code: 0x08, name: 'targetPowerChanged', targetPower: target }, toHex([0x08, ...bytes.slice(1)]),
      () => { this.#mode = 'erg'; this.#targetPower = target; });
  }

  /**
   * Smart profile: simulation mode; the grade becomes a resistance level (0 % → 8, +2.5 per %).
   * TEB6: not possible.
   * @param {{ grade?: number, windSpeed?: number, crr?: number, cw?: number }} [params]
   * @returns {Promise<boolean>}
   */
  async setSimulation(params) {
    const arg = Number.isFinite(params?.grade) ? `grade ${params.grade} %` : '';
    if (this.#profile !== 'smart') return this.#unsupported(`setSimulation(${arg})`, 'no simulation mode on this bike');
    const p = params || {};
    const num = (v, d, min, max) => (Number.isFinite(v) ? clamp(v, min, max) : d);
    const sim = {
      windSpeed: Math.round(num(p.windSpeed, 0, -30, 30) * 1000) / 1000,
      grade: Math.round(num(p.grade, 0, -40, 40) * 100) / 100,
      crr: Math.round(num(p.crr, 0.004, 0, 0.0255) * 10000) / 10000,
      cw: Math.round(num(p.cw, 0.51, 0, 2.55) * 100) / 100,
    };
    const bytes = cmd.setIndoorBikeSimulation(sim);
    return this.#control(`Set Simulation (grade ${sim.grade} %)`, toHex(bytes),
      { code: 0x12, name: 'indoorBikeSimulationParametersChanged', ...sim }, toHex([0x12, ...bytes.slice(1)]),
      () => { this.#mode = 'sim'; this.#simParams = sim; });
  }

  // Start/Pause/Stop are acknowledged like the TEB5's FitShow-type module did (80 op 01, then a
  // 0x2ADA status). The 'machine-status' payloads mirror protocols/ftms.js parseMachineStatus().

  /** FTMS Start/Resume. @returns {Promise<boolean>} false when not connected */
  async startWorkout() {
    return this.#control('Start or Resume', '07', { code: 0x04, name: 'startedOrResumedByUser' }, '04');
  }

  /** FTMS Pause. @returns {Promise<boolean>} false when not connected */
  async pauseWorkout() {
    const status = { code: 0x02, name: 'stoppedOrPausedByUser', control: 'pause' };
    return this.#control('Pause', '08 02', status, '02 02');
  }

  /** FTMS Stop. @returns {Promise<boolean>} false when not connected */
  async stopWorkout() {
    const status = { code: 0x02, name: 'stoppedOrPausedByUser', control: 'stop' };
    return this.#control('Stop', '08 01', status, '02 01');
  }

  /** Diagnostics ring buffer (max 500, oldest first): copies of { at, kind, text, uuid?, hex? }. */
  getLog() {
    return this.#logBuffer.map((entry) => ({ ...entry }));
  }

  /** Simulated GATT tree of the profile ([] until the first connection). */
  getGattTree() {
    return this.#discovered ? gattTree(this.#profile) : [];
  }

  /**
   * Demo/test hook: true = the rider model pedals on its own (warm-up from standstill to its 74–84
   * rpm comfort cadence, surges, short coasting breaks, intermittent grip HR); false = an idle rider:
   * the crank coasts to 0 rpm, the bike keeps sending its at-rest frames, no grip HR unless
   * holdGrips. A cadence forced with setRider() wins either way.
   * @param {boolean} on
   * @returns {boolean} the mode now in use
   */
  setAutoPedal(on) {
    const next = on === true;
    if (next === this.#autoPedal) return next;
    this.#autoPedal = next;
    if (next) this.#rider.mount();
    this.#addLog('info', next ? 'Demo rider pedals on their own' : 'Demo rider idle (not pedalling)');
    return next;
  }

  /**
   * Test/demo hook: force rider values. `cadence`: a number forces that rpm (0 = stopped), null hands
   * back to the model. `holdGrips` (alias `grips`): true/false forces holding the HR grips, null hands
   * back to the model (the auto-pedalling rider toggles them; an idle rider does not hold them). Keys
   * left out stay as they are. Forced values apply exactly from the next reading.
   * @param {{ cadence?: number|null, holdGrips?: boolean|null, grips?: boolean|null }} [rider]
   */
  setRider(rider = {}) {
    const r = rider ?? {};
    const { cadence } = r;
    const grips = r.holdGrips !== undefined ? r.holdGrips : r.grips;
    if (cadence === null) {
      this.#forcedCadence = null;
    } else if (typeof cadence === 'number' && Number.isFinite(cadence)) {
      this.#forcedCadence = clamp(cadence, 0, 250);
    }
    if (grips === null) this.#forcedGrips = null;
    else if (typeof grips === 'boolean') this.#forcedGrips = grips;
  }

  /**
   * Demo: Resume after "Stop pedalling" (a forced 0 rpm) or with an idle rider hands the cadence back to the model
   * and lets the rider pedal on their own, so the demo can't dead-end in auto-pause. A chosen cadence (> 0) stays.
   * @returns {boolean} whether the rider was released
   */
  resumePedalling() {
    if (this.#forcedCadence !== null && this.#forcedCadence > 0) return false;
    const changed = this.#forcedCadence === 0 || !this.#autoPedal;
    this.#forcedCadence = null;
    this.setAutoPedal(true);
    return changed;
  }

  /**
   * Test/demo hook: the level the app was told (clamped to the profile: TEB6 knob 1–16, smart
   * resistance 1–32). TEB6: it only lowers the modelled cadence slightly (−1 % per level above 1) and
   * raises the effort behind the HR model; the bike's power figure ignores it, as on the TEB1. Smart:
   * the resistance level behind the modelled power (in resistance mode).
   * @param {number|string} level
   * @returns {number} the level now in use
   */
  setLevel(level) {
    const n = typeof level === 'string' ? Number(level) : level;
    if (typeof n === 'number' && Number.isFinite(n)) this.#level = clamp(n, 1, PROFILES[this.#profile].levels);
    return this.#level;
  }

  /**
   * Demo/test hook ("Drop the connection"): the console falls asleep. State 'reconnecting'; no
   * readings; 'retry' events count down like the real loop (attempts after 1, 2, 4, 8, then every
   * 10 s); the try that falls on `ms` reconnects ('connected', Reading.first on the next reading).
   * With `ms` ≥ 5 min (or Infinity) the loop gives up at 5 min ('disconnected', lastError, 'error')
   * unless setRetryForever(true); reconnect() ends the drop at once.
   * @param {number} [ms=8000]
   * @param {{ resetCounters?: boolean }} [opts] resetCounters (default true): the woken console
   *   restarts its distance/energy/time counters at 0, as device counters may do
   * @returns {boolean} false when not connected
   */
  dropConnection(ms = DROP_CONNECTION_MS, opts = {}) {
    return this.#dropLink(ms, opts, DROP_CONNECTION_MS);
  }

  /**
   * Older name of dropConnection() with a 5 s default.
   * @param {number} [ms=5000]
   * @param {{ resetCounters?: boolean }} [opts]
   * @returns {boolean} false when not connected
   */
  simulateDrop(ms = DEFAULT_DROP_MS, opts = {}) {
    return this.#dropLink(ms, opts, DEFAULT_DROP_MS);
  }

  // --- internals -------------------------------------------------------------------------------

  #startConnect(label) {
    this.#clearTimers();
    this.#drop = null;
    this.#rider.reset();
    this.#resetCounters();
    const kind = this.#profile === 'smart' ? 'smart bike' : 'TEB6';
    this.#addLog('info', `${label}: ${PROFILES[this.#profile].name} (simulated ${kind})`);
    this.#setState('connecting');
    if (this.#state !== 'connecting') return;             // a 'state' listener disconnected
    this.#connectTimer = this.#after(CONNECT_MS, () => {
      this.#connectTimer = null;
      this.#finishConnect();
    });
  }

  #finishConnect() {
    this.#discovered = true;
    this.#hasControl = false;
    const p = PROFILES[this.#profile];
    this.#info = {
      id: p.id, name: p.name, protocol: 'sim',
      manufacturer: 'Momentum', model: p.model, firmware: 'sim-1.0', battery: BATTERY_PCT,
    };
    if (this.#profile === 'smart') {
      this.#addLog('info', 'GATT connected: Fitness Machine, Heart Rate, Device Information, Battery');
      this.#addLog('rx', 'Fitness Machine Feature: cadence, distance, resistance, energy, HR, elapsed time, '
        + 'power; targets: resistance, power, simulation', { uuid: CHR.FTMS_FEATURE, hex: '86 56 00 00 0c 20 00 00' });
      this.#addLog('rx', 'Supported Resistance Level Range: 1..32 step 1',
        { uuid: CHR.SUPPORTED_RESISTANCE, hex: '0a 00 40 01 0a 00' });
      this.#addLog('rx', 'Supported Power Range: 0..800 step 1', { uuid: CHR.SUPPORTED_POWER, hex: '00 00 20 03 01 00' });
    } else {
      this.#addLog('info', 'GATT connected: Fitness Machine, FitShow, Heart Rate, Device Information, Battery');
      this.#addLog('rx', 'Fitness Machine Feature: cadence, distance, energy, HR, elapsed time, power; no targets',
        { uuid: CHR.FTMS_FEATURE, hex: '06 56 00 00 00 00 00 00' });
    }
    this.#addLog('rx', `Battery Level: ${BATTERY_PCT} %`,
      { uuid: CHR.BATTERY_LEVEL, hex: toHex([BATTERY_PCT]) });
    this.#addLog('info', this.#profile === 'smart'
      ? 'Using FTMS Indoor Bike Data + Control Point (resistance, ERG, simulation) + grip HR'
      : 'Using FTMS Indoor Bike Data + grip HR; resistance is a manual knob (no control)');
    this.emit('info', { info: this.info, capabilities: this.capabilities });
    if (this.#state !== 'connecting' && this.#state !== 'reconnecting') return;   // listener disconnected
    this.#lastError = null;
    this.#drop = null;
    this.#firstPending = true;
    this.#grip = { shown: null, stepAt: 0, met: false };
    this.#lastTickAt = this.#timers.now();
    this.#ticker = this.#every(TICK_MS, () => this.#tick());
    this.#setState('connected');
    if (this.#state === 'connected') this.#settle(true);
  }

  #dropLink(ms, opts, fallbackMs) {
    if (this.#state !== 'connected') return false;
    const resetCounters = opts?.resetCounters !== false;
    const wait = ms === Infinity ? Infinity : Number.isFinite(ms) ? Math.max(0, ms) : fallbackMs;
    this.#clearTimers();
    this.#hasControl = false;
    this.#lastError = 'Connection lost (console asleep?). Pedal or press M to wake it.';
    this.#addLog('error', 'GATT server disconnected (simulated console sleep)');
    const at = this.#timers.now();
    this.#drop = { startedAt: at, wakeAt: at + wait, attempt: 0, nextAt: null, resetCounters, answering: false };
    this.#setState('reconnecting');
    // a 'state' listener may have disconnected, or called reconnect() (the console answers already)
    if (this.#state !== 'reconnecting' || !this.#drop || this.#drop.answering) return true;
    this.#scheduleRetry();
    return true;
  }

  /**
   * Plan the next simulated attempt and announce it ('retry'). A try of the backoff that would come
   * after the console woke up is moved to the wake-up time, so the countdown ends when the bike is
   * back. A console that sleeps past the 5 minutes gets a silent give-up window instead (real loop).
   */
  #scheduleRetry() {
    const d = this.#drop;
    const now = this.#timers.now();
    const giveUpAt = d.startedAt + GIVE_UP_MS;
    const delay = RECONNECT_DELAYS[Math.min(d.attempt, RECONNECT_DELAYS.length - 1)];
    if (!this.#retryForever && d.wakeAt >= giveUpAt && now + delay >= giveUpAt) {
      d.nextAt = null;
      this.#dropTimer = this.#after(Math.max(0, giveUpAt - now), () => {
        this.#dropTimer = null;
        this.#retryTick();
      });
      return;
    }
    const at = Math.min(now + delay, Math.max(now, d.wakeAt));
    d.nextAt = at;
    this.#dropTimer = this.#after(at - now, () => {
      this.#dropTimer = null;
      d.nextAt = null;
      this.#retryTick();
    });
    this.emit('retry', { attempt: d.attempt + 1, nextRetryAt: at, errorCode: null });
  }

  #retryTick() {
    const d = this.#drop;
    if (!d) return;
    const now = this.#timers.now();
    const giveUpAt = d.startedAt + GIVE_UP_MS;
    if (now >= d.wakeAt && (this.#retryForever || d.wakeAt < giveUpAt)) {
      this.#wake();
      return;
    }
    if (!this.#retryForever && now >= giveUpAt) {
      this.#giveUp();
      return;
    }
    d.attempt++;
    this.#addLog('info', `Reconnect attempt ${d.attempt}: no answer (console asleep)`);
    this.#scheduleRetry();
  }

  /** "Reconnect now" during a drop: the console answers this attempt (~600 ms to connect). */
  #reconnectNow() {
    const d = this.#drop;
    if (d.answering) return;
    this.#clearTimers();
    d.answering = true;
    d.wakeAt = Math.min(d.wakeAt, this.#timers.now());
    d.attempt++;
    d.nextAt = null;
    this.#addLog('info', `Reconnect attempt ${d.attempt} (requested now)`);
    this.#dropTimer = this.#after(CONNECT_MS, () => {
      this.#dropTimer = null;
      this.#wake();
    });
  }

  #wake() {
    const d = this.#drop;
    if (!d) return;
    if (d.resetCounters) this.#resetCounters();
    this.#addLog('info', `Console awake again after ${Math.round(this.#timers.now() - d.startedAt)} ms; reconnected`
      + (d.resetCounters ? ' (console counters restarted at 0)' : ''));
    this.#finishConnect();
  }

  #giveUp() {
    this.#clearTimers();
    this.#drop = null;
    this.#lastError = 'The bike did not come back within 5 minutes. '
      + 'Wake the console (pedal or press M), then connect again.';
    this.#addLog('error', this.#lastError);
    this.#setState('disconnected');
    this.emit('error', this.#lastError);
    this.#settle(false);
  }

  #tick() {
    const at = this.#timers.now();
    const gap = (at - this.#lastTickAt) / 1000;
    this.#lastTickAt = at;
    const dt = Number.isFinite(gap) && gap > 0 ? Math.min(gap, MAX_STEP_S) : TICK_MS / 1000;
    const smart = this.#profile === 'smart';
    const { cadence, heartRate } = this.#rider.step(dt, this.#effortLevel(), this.#forcedCadence,
      this.#forcedGrips, this.#autoPedal);
    const power = smart ? this.#smartPower(cadence) : bikePower(cadence);
    const speed = smart ? virtualSpeed(power) : bikeSpeed(cadence);
    this.#distanceM += (speed / 3.6) * dt;
    this.#energyKcal += (power / 0.24 / 4184) * dt;      // console estimate: 24 % efficiency
    if (cadence > 0) this.#elapsedS += dt;               // the console clock runs while pedalling
    const reading = {
      source: 'bike', at, power, cadence, speed,
      distance: Math.floor(this.#distanceM),
      energy: Math.floor(this.#energyKcal),
      elapsed: Math.floor(this.#elapsedS),
    };
    if (smart) reading.resistance = this.#smartLevelNow();
    const gripHr = smart ? heartRate : this.#gripConsole(heartRate, at);
    if (gripHr != null) reading.heartRate = gripHr;
    else if (this.#grip.released) {
      this.#grip.released = false;
      reading.hrContact = 0;   // the grips were let go (once, as BikeConnection sends it)
    }
    for (const key of Object.keys(reading)) {
      if (key !== 'source' && !Number.isFinite(reading[key])) delete reading[key];
    }
    if (this.#firstPending) {
      this.#firstPending = false;
      reading.first = true;
    }
    const level = smart ? `, level ${reading.resistance}` : '';
    this.#addLog('rx', `Indoor Bike Data: ${cadence} rpm, ${speed} km/h, ${power} W${level}`,
      { uuid: CHR.INDOOR_BIKE_DATA, hex: toHex(encodeIndoorBikeData(reading)) });
    if (reading.heartRate != null) {
      this.#addLog('rx', `Heart Rate: ${reading.heartRate} bpm (grips)`,
        { uuid: CHR.HR_MEASUREMENT, hex: toHex([0, reading.heartRate]) });
    } else if (reading.hrContact === 0) {
      this.#addLog('rx', 'Heart Rate: 0 bpm (grips released)', { uuid: CHR.HR_MEASUREMENT, hex: toHex([0, 0]) });
    }
    this.#lastDataAt = at;
    this.emit('data', reading);
  }

  /**
   * teb6 grips as the console shows them: a new contact starts at GRIP_DEFAULT_BPM and steps up GRIP_STEP_BPM every
   * GRIP_STEP_MS until within a step of the pulse, then follows the pulse. Letting go marks a release.
   * @param {number|null} pulse the rider's heart rate while the grips are held, else null
   * @param {number} at ms
   * @returns {number|null} the value the console sends, or null while the grips are free
   */
  #gripConsole(pulse, at) {
    const g = this.#grip;
    if (pulse == null) {
      if (g.shown !== null) this.#grip = { shown: null, stepAt: 0, met: false, released: true };
      return null;
    }
    if (g.shown === null) {
      this.#grip = { shown: GRIP_DEFAULT_BPM, stepAt: at, met: false };
    } else if (!g.met && pulse - g.shown > GRIP_STEP_BPM) {
      if (at - g.stepAt >= GRIP_STEP_MS) {
        g.shown += GRIP_STEP_BPM;
        g.stepAt = at;
      }
    } else {
      g.met = true;
      g.shown = pulse;
    }
    return this.#grip.shown;
  }

  /** Smart profile: watts the brake produces at this cadence in the current mode. */
  #smartPower(cadence) {
    if (!(cadence > 0)) return 0;
    if (this.#mode === 'erg') {
      return cadence >= ERG_MIN_RPM ? this.#targetPower : Math.round((this.#targetPower * cadence) / ERG_MIN_RPM);
    }
    return levelPower(cadence, this.#smartLevelNow());
  }

  /** Smart profile: the resistance level in effect (simulation mode: from the grade). */
  #smartLevelNow() {
    return this.#mode === 'sim' ? gradeLevel(this.#simParams.grade) : this.#level;
  }

  /** Effort 1–16 behind the rider model (cadence dip, HR): the TEB6 knob, or the smart load scaled. */
  #effortLevel() {
    if (this.#profile !== 'smart') return this.#level;
    if (this.#mode === 'erg') return clamp(1 + (this.#targetPower - 50) / 20, 1, 16);
    return 1 + ((this.#smartLevelNow() - 1) * 15) / 31;
  }

  #control(label, hex, status, statusHex, apply) {
    if (this.#state !== 'connected') {
      this.#addLog('info', `${label} not sent: not connected`);
      return false;
    }
    const cp = CHR.FTMS_CONTROL_POINT;
    if (!this.#hasControl) {
      this.#addLog('tx', 'Control Point: Request Control', { uuid: cp, hex: '00' });
      this.#addLog('rx', 'Control Point: Request Control → Success', { uuid: cp, hex: '80 00 01' });
      this.#hasControl = true;
    }
    this.#addLog('tx', `Control Point: ${label}`, { uuid: cp, hex });
    this.#addLog('rx', `Control Point: ${label} → Success`, { uuid: cp, hex: `80 ${hex.slice(0, 2)} 01` });
    if (apply) apply();
    const detail = status.control ? ` (${status.control})` : '';
    this.#addLog('rx', `Fitness Machine Status: ${status.name}${detail}`,
      { uuid: CHR.FTMS_STATUS, hex: statusHex });
    this.emit('machine-status', { ...status });
    return true;
  }

  #unsupported(what, why) {
    this.#addLog('info', `${what} not sent: ${why}`);
    return false;
  }

  #resetCounters() {
    this.#distanceM = 0;
    this.#energyKcal = 0;
    this.#elapsedS = 0;
  }

  #setState(next) {
    if (next === this.#state) return;
    this.#state = next;
    this.emit('state', next);
  }

  #settle(ok) {
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const resolve of waiters) resolve(ok);
  }

  #addLog(kind, text, extra = {}) {
    const entry = { at: this.#timers.now(), kind, text, ...extra };
    this.#logBuffer.push(entry);
    if (this.#logBuffer.length > LOG_MAX) this.#logBuffer.splice(0, this.#logBuffer.length - LOG_MAX);
    this.emit('log', entry);
  }

  #after(ms, fn) {
    const gen = this.#gen;
    return this.#timers.setTimeout(() => {
      if (gen === this.#gen) this.#guard(fn);
    }, ms);
  }

  #every(ms, fn) {
    const gen = this.#gen;
    return this.#timers.setInterval(() => {
      if (gen === this.#gen) this.#guard(fn);
    }, ms);
  }

  #guard(fn) {
    try {
      fn();
    } catch (err) {
      this.#addLog('error', `Simulator error: ${err?.message ?? String(err)}`);
    }
  }

  #clearTimers() {
    this.#gen++;
    if (this.#ticker != null) this.#timers.clearInterval(this.#ticker);
    if (this.#connectTimer != null) this.#timers.clearTimeout(this.#connectTimer);
    if (this.#dropTimer != null) this.#timers.clearTimeout(this.#dropTimer);
    this.#ticker = null;
    this.#connectTimer = null;
    this.#dropTimer = null;
  }
}
