// BikeConnection: the exercise bike over Web Bluetooth (docs/ARCHITECTURE.md §5). Picks the
// protocol (FTMS Indoor Bike Data > Cycling Power > Cycling Speed & Cadence > FitShow UART), emits
// every notification at once as a partial Reading, learns capabilities from data, adds the bike's
// own 0x180D grip HR, reads DIS/battery, and drives the FTMS Control Point only where it works
// (never on manual-knob models such as the TEB6). Lifecycle, queue, reconnects, v2 members: base.js.
// Extras beyond §5: info.quirks { manualResistance, untrustedPower }, info.hardware/software, wheel size.

import { BleDevice, SetupError, describeError, textOf } from './base.js';
import { SVC, CHR, OPTIONAL_SERVICES, BIKE_NAME_PREFIXES, uuid16, nameOf } from './uuids.js';
import {
  parseIndoorBikeData, indoorBikeDataToReading, parseCrossTrainerData, crossTrainerDataToReading,
  parseFeatures, parseSupportedRange, parseMachineStatus, parseTrainingStatus, parseControlPointResponse,
  cmd, OP_CODES,
} from './protocols/ftms.js';
import { parseHeartRate, heartRateToReading } from './protocols/hrs.js';
import { parseCscMeasurement, CscCalculator, RevolutionRateTracker } from './protocols/csc.js';
import { parseCyclingPowerMeasurement, CrankCadenceCalculator } from './protocols/cps.js';
import { FrameAssembler, decodeFrame, INIT_SEQUENCE, POLL_STATUS, POLL_SPORT_DATA } from './protocols/fitshow.js';
import { isNum } from './protocols/bytes.js';

// Heart rate (CONTRACT_CHANGES §2.1): values outside 30–240 bpm (the 0 of released grips too) are
// dropped; a 0x180D value ≤ 5 s old wins over the FTMS field; capabilities.heartRate turns true when
// 0x180D exists, an FTMS frame announces an HR field (even 0) or a valid value arrives.
const PRIMARY_STALE_MS = 3000; // FitShow data fills in only after FTMS/CPS/CSC was silent this long
const BIKE_HR_FRESH_MS = 5000; // a 0x180D grip HR beats the FTMS HR field for this long
const CP_RESPONSE_TIMEOUT_MS = 5000; // budget bikes may never indicate: give up quietly
const CP_TIMEOUTS_BEFORE_DISABLE = 2;
const NO_DATA_HINT_MS = 8000;
const NO_DATA_FALLBACK_MS = 15000;
const START_SEQUENCE_DELAY_MS = 5000;
const FITSHOW_POLL_MS = 200; // FitShow: at most 250 ms between frames
const FITSHOW_SILENCE_MS = 1500;
const FITSHOW_FALLBACK_POLL_MS = 60000;
const LIMITS = Object.freeze({ speed: 100, cadence: 250, power: 2000, hrMin: 30, hrMax: 240, met: 30 });
const DEFAULT_RESISTANCE_RANGE = Object.freeze({ min: 0, max: 100 });
const UNTRUSTED_NAME_RE = /^(toputure|sport0)/i;
// Manual-knob models (research product.md §5 and §7.2: TEB6 16-level magnetic knob [H], TEB4, TEB2
// and the TEB1 "Sport01" module too). Their FitShow-family module may expose the TEB5's 2ACC/2AD6/
// 2AD9 set, but no command can move a knob: the control point is never offered nor written to.
const MANUAL_KNOB_RE = /\bTEB[1246]\b|^Sport01\b/i;
const LEARNABLE = Object.freeze(['power', 'cadence', 'speed', 'distance', 'energy', 'heartRate', 'resistance']);
const INSTANT_FIELDS = Object.freeze(['speed', 'cadence', 'power', 'heartRate', 'resistance']);
const DIS_FIELDS = Object.freeze([
  ['manufacturer', CHR.MANUFACTURER], ['model', CHR.MODEL], ['firmware', CHR.FIRMWARE],
  ['hardware', CHR.HARDWARE], ['software', CHR.SOFTWARE],
]);
// FitShow UART pairs [notify, write]: FFF0 first, then the FFE0 / AE00 variants QZ accepts.
const FITSHOW_PAIRS = Object.freeze([
  [CHR.FITSHOW_NOTIFY, CHR.FITSHOW_WRITE], [uuid16(0xffe4), uuid16(0xffe1)], [uuid16(0xae02), uuid16(0xae01)],
]);
const PROTOCOL_LABELS = Object.freeze({
  ftms: 'FTMS (Fitness Machine)', cps: 'Cycling Power', csc: 'Cycling Speed and Cadence', fitshow: 'FitShow UART',
});
const UNITS = Object.freeze([
  ['cadence', 'rpm'], ['speed', 'km/h'], ['power', 'W'], ['heartRate', 'bpm'], ['resistance', 'level'],
  ['distance', 'm'], ['energy', 'kcal'], ['elapsed', 's'], ['met', 'MET'],
]);
const OP_NAMES = Object.freeze(Object.fromEntries(Object.entries(OP_CODES).map(([k, v]) => [v, k])));

const noop = () => {};
const inRange = (v, min, max) => isNum(v) && v >= min && v <= max;
const bit = (value, n) => isNum(value) && ((value >>> n) & 1) === 1;

function baseCapabilities() {
  return {
    power: false, cadence: false, speed: false, distance: false, energy: false, heartRate: false,
    resistance: false, resistanceControl: null, powerControl: null, simulation: false,
  };
}

function freshControl() {
  return { indicating: false, hasControl: false, chain: Promise.resolve(), waiter: null, timeouts: 0 };
}

function freshFitShow() {
  return {
    notify: null, write: null, assembler: new FrameAssembler(), polling: false, pollUntil: 0,
    pollIndex: 0, pollFailures: 0, timer: null, frameAt: 0, maxLevel: 0,
  };
}

function validRange(r) {
  return !!r && isNum(r.min) && isNum(r.max) && isNum(r.step) && r.max > r.min && r.step > 0;
}

/** Clamp into [min, max] and round to the range's step. */
function snap(value, range) {
  const clamped = Math.min(range.max, Math.max(range.min, value));
  const stepped = range.min + Math.round((clamped - range.min) / range.step) * range.step;
  return Math.round(Math.min(range.max, stepped) * 1000) / 1000;
}

function describeFields(fields) {
  return UNITS.filter(([k]) => isNum(fields[k]))
    .map(([k, unit]) => (k === 'resistance' ? `level ${fields[k]}` : `${fields[k]} ${unit}`)).join(', ');
}

/** What a frame carried that was dropped as implausible, for the log. */
function describeDropped(fields, sent) {
  const dropped = Object.keys(fields).filter((k) => k !== 'rr' && isNum(fields[k]) && sent[k] === undefined);
  return dropped.length ? `ignored ${dropped.map((k) => `${k} ${fields[k]}`).join(', ')}` : '';
}

function describeFitShowFrame(f) {
  const what = f.status ? `status ${f.status}` : `cmd 0x${(f.cmd ?? 0).toString(16)}`;
  const data = f.decoded ? describeFields(f.decoded) : '';
  const info = f.info ? Object.entries(f.info).map(([k, v]) => `${k} ${v}`).join(', ') : '';
  return [what, data, info].filter(Boolean).join(': ');
}

/** "12" for numbers, "?" otherwise (log text). */
function fmt(value) {
  return isNum(value) ? String(value) : '?';
}

/**
 * The exercise bike. Events: 'state', 'data' (Reading, source 'bike'), 'info' ({ info, capabilities }),
 * 'log', 'machine-status' ({ code, name, ...params }), 'error' (message).
 */
export class BikeConnection extends BleDevice {
  #wheelMm;
  #protocol = null;
  #profile = null; // per device, read once: { features, ranges, cpsFeature, cscFeature, dis }
  #battery = null;
  #learned = {};
  #caps = baseCapabilities();
  #untrusted = false; // learned: implausible or cadence-only bike power
  #power = { byCadence: new Map(), varies: false, ratios: [], samples: 0 };
  #controlDisabled = false; // per device: the control point never answers
  #encoding = null; // per device: Set Target Resistance encoding that worked
  #lastPrimaryAt = 0;
  #bikeHrAt = 0;
  #gripContact = false; // 1.2: a valid 0x2A37 value came since the last "no contact" (D19)
  #ctrl = freshControl();
  #fs = freshFitShow();
  #csc = null;
  #crank = null;
  #wheel = null;

  /**
   * @param {{ bluetooth?: object, now?: () => number, setTimeout?: Function, clearTimeout?: Function,
   *   logLimit?: number, wheelCircumferenceMm?: number }} [opts] wheelCircumferenceMm: CSC/CPS wheel
   *   speed only (default 2105)
   */
  constructor(opts = {}) {
    super(opts || {}, 'bike');
    const mm = Number(opts?.wheelCircumferenceMm);
    this.#wheelMm = Number.isFinite(mm) && mm > 0 ? mm : 2105;
  }

  /** @returns {boolean} Web Bluetooth exists and the page is a secure context */
  static isSupported() {
    return !!globalThis.navigator?.bluetooth && globalThis.isSecureContext === true;
  }

  /**
   * @returns {{ id: string|null, name: string|null, protocol: 'ftms'|'cps'|'csc'|'fitshow'|null,
   *   manufacturer?: string, model?: string, firmware?: string, hardware?: string, software?: string,
   *   battery?: number, quirks: { manualResistance: boolean, untrustedPower: boolean } }}
   */
  get info() {
    const base = super.info;
    const info = { ...base, protocol: this.#protocol };
    for (const [key, value] of Object.entries(this.#profile?.dis || {})) {
      if (value) info[key] = value;
    }
    if (isNum(this.#battery)) info.battery = this.#battery;
    info.quirks = {
      manualResistance: !this.#caps.resistanceControl,
      untrustedPower: UNTRUSTED_NAME_RE.test(base.name || '') || this.#untrusted,
    };
    return info;
  }

  /** @returns {object} Capabilities (a copy) */
  get capabilities() {
    const c = this.#caps;
    return {
      ...c,
      resistanceControl: c.resistanceControl ? { ...c.resistanceControl } : null,
      powerControl: c.powerControl ? { ...c.powerControl } : null,
    };
  }

  get _noun() { return 'bike'; }

  get _wakeHint() { return 'Wake the console (pedal or press M)'; }

  // --- control (never throw; false when unsupported or refused) ---------------------------------

  /** @param {number} level target resistance level (clamped to the bike's range) @returns {Promise<boolean>} */
  async setResistance(level) {
    const range = this.#caps.resistanceControl;
    if (!range) return this.#notSent(`setResistance(${fmt(level)})`, this.#noControlReason('resistance'));
    if (!isNum(level)) return this.#notSent(`setResistance(${fmt(level)})`, 'not a number');
    const target = snap(level, range);
    return this.#runControl(`Set resistance ${target}`, () => this.#sendResistance(target, range));
  }

  /** @param {number} watts ERG target (clamped to the bike's range) @returns {Promise<boolean>} */
  async setTargetPower(watts) {
    const range = this.#caps.powerControl;
    if (!range) return this.#notSent(`setTargetPower(${fmt(watts)})`, this.#noControlReason('power'));
    if (!isNum(watts)) return this.#notSent(`setTargetPower(${fmt(watts)})`, 'not a number');
    const target = snap(watts, range);
    return this.#runControl(`Set target power ${target} W`, async () => {
      const res = await this.#procedure(cmd.setTargetPower(target), `Set Target Power ${target} W`);
      return !!res?.ok;
    });
  }

  /**
   * @param {{ grade?: number, windSpeed?: number, crr?: number, cw?: number }} [params]
   * @returns {Promise<boolean>}
   */
  async setSimulation(params = {}) {
    if (!this.#caps.simulation) return this.#notSent('setSimulation()', this.#noControlReason('simulation'));
    const p = params || {};
    const num = (v, d, min, max) => (isNum(v) ? Math.min(max, Math.max(min, v)) : d);
    const sim = {
      grade: num(p.grade, 0, -40, 40), windSpeed: num(p.windSpeed, 0, -30, 30),
      crr: num(p.crr, 0.004, 0, 0.0255), cw: num(p.cw, 0.51, 0, 2.55),
    };
    return this.#runControl(`Simulation grade ${sim.grade} %`, async () => {
      const res = await this.#procedure(cmd.setIndoorBikeSimulation(sim), `Set Simulation (grade ${sim.grade} %)`);
      return !!res?.ok;
    });
  }

  /** FTMS Start or Resume. @returns {Promise<boolean>} */
  async startWorkout() {
    return this.#machineCommand('Start or Resume', cmd.startOrResume());
  }

  /** FTMS Pause. @returns {Promise<boolean>} */
  async pauseWorkout() {
    return this.#machineCommand('Pause', cmd.pause());
  }

  /** FTMS Stop. @returns {Promise<boolean>} */
  async stopWorkout() {
    return this.#machineCommand('Stop', cmd.stop());
  }

  // --- base hooks ---------------------------------------------------------------------------------

  _requestOptions({ acceptAll }) {
    if (acceptAll) return { acceptAllDevices: true, optionalServices: [...OPTIONAL_SERVICES] };
    return {
      filters: [
        { services: [SVC.FTMS] }, { services: [SVC.CPS] }, { services: [SVC.CSC] }, { services: [SVC.FITSHOW] },
        ...BIKE_NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
      ],
      optionalServices: [...OPTIONAL_SERVICES],
    };
  }

  _onNewDevice() {
    this.#protocol = null;
    this.#profile = null;
    this.#battery = null;
    this.#learned = {};
    this.#caps = baseCapabilities();
    this.#untrusted = false;
    this.#power = { byCadence: new Map(), varies: false, ratios: [], samples: 0 };
    this.#controlDisabled = false;
    this.#encoding = null;
  }

  _onLinkDown() {
    const waiter = this.#ctrl.waiter;
    this.#ctrl = freshControl();
    if (waiter) waiter.resolve(null);
    this.#fs = freshFitShow();
    this.#lastPrimaryAt = 0;
    this.#bikeHrAt = 0;
    this.#csc = null;
    this.#crank = null;
    this.#wheel = null;
  }

  async _setup() {
    const protocol = this.#chooseProtocol();
    if (!protocol) {
      throw new SetupError(`${super.info.name || 'This device'} does not look like a supported bike: no Fitness `
        + 'Machine (Indoor Bike Data), Cycling Power, Cycling Speed and Cadence or FitShow service.');
    }
    this.#protocol = protocol;
    this._log('info', `Protocol: ${PROTOCOL_LABELS[protocol]}`);
    // read once per device, but again after a link whose profile reads failed (partial profile)
    if (!this.#profile?.complete || this.#profile.protocol !== protocol) {
      this.#profile = await this.#readProfile(protocol);
    }
    this.#declareCapabilities();
    if (!(await this.#subscribeData(protocol))) throw new Error(`could not subscribe to the ${protocol} data`);
    await this.#subscribeExtras(protocol);
    await this.#readBattery();
    await this.#startProtocol(protocol);
  }

  // --- setup steps --------------------------------------------------------------------------------

  #chooseProtocol() {
    if (this._canNotify(CHR.INDOOR_BIKE_DATA) || this._canNotify(CHR.CROSS_TRAINER_DATA)) return 'ftms';
    if (this._canNotify(CHR.CP_MEASUREMENT)) return 'cps';
    if (this._canNotify(CHR.CSC_MEASUREMENT)) return 'csc';
    if (this.#fitshowPair()) return 'fitshow';
    return null;
  }

  #fitshowPair() {
    for (const [notify, write] of FITSHOW_PAIRS) {
      if (!this._canNotify(notify)) continue;
      const props = this._props(write);
      const writable = props.includes('writeWithoutResponse') || props.includes('write');
      return { notify, write: writable ? write : null };
    }
    return null;
  }

  async #readProfile(protocol) {
    const profile = {
      protocol, features: null, ranges: {}, cpsFeature: null, cscFeature: null, dis: {}, complete: true,
    };
    // A readable characteristic whose read failed makes the profile incomplete (read again next link)
    const read = async (uuid) => {
      const dv = await this._read(uuid);
      if (!dv && this._props(uuid).includes('read') && !this._isSuspect(uuid)) profile.complete = false;
      return dv;
    };
    if (protocol === 'ftms') {
      const features = await read(CHR.FTMS_FEATURE);
      if (features) {
        profile.features = parseFeatures(features);
        const on = (o) => Object.keys(o).filter((k) => o[k]).join(', ') || 'none';
        this._log('info', `Features: ${on(profile.features.fitness)}; targets: ${on(profile.features.target)}`);
      }
      for (const [kind, uuid] of [['resistance', CHR.SUPPORTED_RESISTANCE], ['power', CHR.SUPPORTED_POWER]]) {
        const dv = await read(uuid);
        if (!dv) continue;
        const range = parseSupportedRange(dv, kind);
        if (range) profile.ranges[kind] = { min: range.min, max: range.max, step: range.step };
        this._log('info', `${nameOf(uuid)}: ${range ? `${range.min}..${range.max} step ${range.step}` : 'invalid, ignored'}`);
      }
    } else if (protocol === 'cps') {
      const dv = await read(CHR.CP_FEATURE);
      if (dv && dv.byteLength >= 4) profile.cpsFeature = dv.getUint32(0, true);
    } else if (protocol === 'csc') {
      const dv = await read(CHR.CSC_FEATURE);
      if (dv && dv.byteLength >= 2) profile.cscFeature = dv.getUint16(0, true);
    }
    for (const [key, uuid] of DIS_FIELDS) {
      const dv = await read(uuid);
      const text = dv ? textOf(dv) : null;
      if (text) profile.dis[key] = text;
    }
    return profile;
  }

  #declareCapabilities() {
    const p = this.#profile || {};
    const caps = baseCapabilities();
    const fit = p.features?.fitness || {};
    if (this.#protocol === 'ftms') {
      caps.speed = true; // Instantaneous Speed is mandatory in Indoor Bike / Cross Trainer Data
      caps.cadence = !!fit.cadence;
      caps.distance = !!fit.totalDistance;
      caps.resistance = !!fit.resistanceLevel;
      caps.energy = !!fit.expendedEnergy;
      caps.heartRate = !!fit.heartRate;
      caps.power = !!fit.powerMeasurement;
    } else if (this.#protocol === 'cps') {
      caps.power = true;
      caps.speed = bit(p.cpsFeature, 2);
      caps.cadence = bit(p.cpsFeature, 3);
    } else if (this.#protocol === 'csc') {
      caps.speed = bit(p.cscFeature, 0);
      caps.cadence = bit(p.cscFeature, 1);
    }
    if (this._canNotify(CHR.HR_MEASUREMENT)) caps.heartRate = true;
    for (const key of LEARNABLE) if (this.#learned[key]) caps[key] = true;
    if (this.#cpUsable()) {
      const target = p.features?.target || {};
      if (target.resistance && validRange(p.ranges?.resistance)) caps.resistanceControl = { ...p.ranges.resistance };
      if (target.power && validRange(p.ranges?.power)) caps.powerControl = { ...p.ranges.power };
      caps.simulation = !!target.indoorBikeSimulation;
    }
    this.#caps = caps;
  }

  /** The main data subscription: essential, so one timeout never makes it "suspect" for good. */
  async #subscribeData(protocol) {
    const essential = { essential: true };
    if (protocol === 'ftms') {
      if (this._canNotify(CHR.INDOOR_BIKE_DATA)) {
        return this._subscribe(CHR.INDOOR_BIKE_DATA,
          (dv) => this.#onFtmsData(dv, parseIndoorBikeData, indoorBikeDataToReading), essential);
      }
      // 2ACE only as a fallback: the TEB5 repeats its 2AD2 data there, so it is ignored when 2AD2 exists
      return this._subscribe(CHR.CROSS_TRAINER_DATA,
        (dv) => this.#onFtmsData(dv, parseCrossTrainerData, crossTrainerDataToReading), essential);
    }
    if (protocol === 'cps') {
      this.#crank = new CrankCadenceCalculator();
      this.#wheel = new RevolutionRateTracker({
        revBits: 32, timeHz: 2048, maxRate: LIMITS.speed / 3.6 / (this.#wheelMm / 1000),
      });
      return this._subscribe(CHR.CP_MEASUREMENT, (dv) => this.#onCyclingPower(dv), essential);
    }
    if (protocol === 'csc') {
      this.#csc = new CscCalculator({ wheelCircumferenceMm: this.#wheelMm });
      return this._subscribe(CHR.CSC_MEASUREMENT, (dv) => this.#onCsc(dv), essential);
    }
    const pair = this.#fitshowPair();
    this.#fs.notify = pair.notify;
    this.#fs.write = pair.write;
    return this._subscribe(pair.notify, (dv) => this.#onFitShow(dv), essential);
  }

  async #subscribeExtras(protocol) {
    if (this._canNotify(CHR.HR_MEASUREMENT)) {
      await this._subscribe(CHR.HR_MEASUREMENT, (dv) => this.#onBikeHeartRate(dv));
    }
    if (protocol !== 'ftms') return;
    if (this._canNotify(CHR.FTMS_STATUS)) await this._subscribe(CHR.FTMS_STATUS, (dv) => this.#onMachineStatus(dv));
    if (this._canNotify(CHR.TRAINING_STATUS)) {
      await this._subscribe(CHR.TRAINING_STATUS, (dv) => {
        const t = parseTrainingStatus(dv);
        return t.text ? `${t.name} (${t.text})` : t.name;
      });
    }
    // FitShow UART next to FTMS: logged for diagnostics, used only while FTMS stays silent
    const pair = this.#fitshowPair();
    if (pair && (await this._subscribe(pair.notify, (dv) => this.#onFitShow(dv)))) {
      this.#fs.notify = pair.notify;
      this.#fs.write = pair.write;
    }
  }

  async #readBattery() {
    const dv = await this._read(CHR.BATTERY_LEVEL);
    if (dv) this.#setBattery(dv, false);
    if (this._canNotify(CHR.BATTERY_LEVEL)) {
      await this._subscribe(CHR.BATTERY_LEVEL, (v) => this.#setBattery(v, true));
    }
  }

  #setBattery(dv, announce) {
    const pct = dv.byteLength >= 1 ? dv.getUint8(0) : null;
    if (!inRange(pct, 1, 100)) return 'no value';
    if (pct !== this.#battery) {
      this.#battery = pct;
      if (announce && this.state === 'connected') this._emitInfo();
    }
    return `${pct} %`;
  }

  async #startProtocol(protocol) {
    if (protocol === 'fitshow') {
      if (!this.#fs.write) return;
      for (const frame of INIT_SEQUENCE) {
        await this._write(this.#fs.write, frame, {
          withResponse: this.#fitshowWithResponse(), label: 'FitShow: query parameters',
        });
      }
      this._setTimer(() => {
        if (!this.#fs.frameAt) this.#startFitShowPolling(0);
      }, FITSHOW_SILENCE_MS);
      return;
    }
    if (protocol !== 'ftms') return;
    this._setTimer(() => {
      if (!this.#lastPrimaryAt) this._log('info', 'No data yet: pedal a few strokes or press M to wake the console.');
    }, NO_DATA_HINT_MS);
    this._setTimer(() => this.#noDataFallback(), NO_DATA_FALLBACK_MS);
  }

  /** FTMS silent 15 s after subscribing: read-only FitShow polls, then one Request Control + Start. */
  #noDataFallback() {
    if (this.#lastPrimaryAt || this.state !== 'connected') return;
    this._log('info', 'Still no FTMS data after 15 s: trying the fallbacks');
    if (this.#fs.notify && this.#fs.write) this.#startFitShowPolling(FITSHOW_FALLBACK_POLL_MS);
    if (!this.#cpUsable()) return;
    this._setTimer(() => {
      if (this.#lastPrimaryAt || this.state !== 'connected') return;
      this._log('info', 'Sending the FTMS start sequence (Request Control, Start)');
      this.startWorkout();
    }, START_SEQUENCE_DELAY_MS);
  }

  // --- FitShow polling ------------------------------------------------------------------------------

  #fitshowWithResponse() {
    return !this._props(this.#fs.write).includes('writeWithoutResponse');
  }

  #startFitShowPolling(maxMs) {
    const fs = this.#fs;
    if (fs.polling || !fs.write) return;
    fs.polling = true;
    fs.pollUntil = maxMs > 0 ? this._now() + maxMs : Infinity;
    fs.pollFailures = 0;
    this._log('info', `FitShow: polling status and sport data every ${FITSHOW_POLL_MS} ms (read-only frames)`);
    this.#pollFitShow(fs);
  }

  async #pollFitShow(fs) {
    if (fs !== this.#fs || !fs.polling) return;
    if (this._now() >= fs.pollUntil) {
      fs.polling = false;
      this._log('info', 'FitShow: polling stopped (no data)');
      return;
    }
    const frame = fs.pollIndex % 2 === 0 ? POLL_STATUS : POLL_SPORT_DATA;
    fs.pollIndex++;
    let ok = false;
    try {
      ok = await this._write(fs.write, frame, { withResponse: this.#fitshowWithResponse(), log: false });
    } catch {
      return; // link gone: _onLinkDown() replaced #fs
    }
    if (fs !== this.#fs || !fs.polling) return;
    fs.pollFailures = ok ? 0 : fs.pollFailures + 1;
    if (fs.pollFailures >= 5) {
      fs.polling = false;
      this._log('error', 'FitShow: polling stopped after 5 failed writes');
      return;
    }
    fs.timer = this._setTimer(() => this.#pollFitShow(fs), FITSHOW_POLL_MS);
  }

  #stopFitShowPolling(reason) {
    const fs = this.#fs;
    if (!fs.polling) return;
    fs.polling = false;
    this._clearTimer(fs.timer);
    fs.timer = null;
    this._log('info', `FitShow: polling stopped (${reason})`);
  }

  // --- notification handlers (never throw; base.js logs the returned summary) -------------------

  #onFtmsData(dv, parse, toReading) {
    const parsed = parse(dv);
    const fields = toReading(parsed);
    this.#primaryData();
    // an announced HR field means grip HR, even while it reads 0 (grips released)
    const sent = this.#emitBike(fields, 'ftms', isNum(parsed.fields?.heartRate) ? ['heartRate'] : []);
    const notes = [describeFields(sent) || 'no usable field', describeDropped(fields, sent)];
    if (parsed.moreData) notes.push('more data follows');
    if (parsed.trailingBytes) notes.push(`+${parsed.trailingBytes} undeclared bytes`);
    if (parsed.truncated) notes.push('truncated');
    return notes.filter(Boolean).join('; ');
  }

  #onCyclingPower(dv) {
    const p = parseCyclingPowerMeasurement(dv);
    const now = this._now();
    const fields = {};
    if (isNum(p.power)) fields.power = p.power;
    if (this.#crank && isNum(p.crankRevs) && isNum(p.crankEventTime)) {
      const cadence = this.#crank.update(p.crankRevs, p.crankEventTime, now);
      if (cadence !== null) fields.cadence = cadence;
    }
    if (this.#wheel && isNum(p.wheelRevs) && isNum(p.wheelEventTime)) {
      const rps = this.#wheel.update(p.wheelRevs, p.wheelEventTime, now);
      if (isNum(rps)) fields.speed = Math.round(rps * this.#wheelMm * 0.36) / 100;
    }
    this.#primaryData();
    return describeFields(this.#emitBike(fields, 'cps')) || 'no usable field';
  }

  #onCsc(dv) {
    const fields = this.#csc ? this.#csc.update(parseCscMeasurement(dv), this._now()) : {};
    this.#primaryData();
    return describeFields(this.#emitBike(fields, 'csc')) || 'first sample (no rate yet)';
  }

  #onFitShow(dv) {
    const fs = this.#fs;
    const frames = fs.assembler.push(dv);
    const notes = [];
    for (const frame of frames) {
      const f = decodeFrame(frame);
      if (!f.valid) continue;
      notes.push(describeFitShowFrame(f));
      if (f.cmd === 0x42 || f.cmd === 0x43) {
        fs.frameAt = this._now();
        // the FTMS-silence fallback keeps polling as long as the console answers
        if (fs.polling && Number.isFinite(fs.pollUntil)) fs.pollUntil = fs.frameAt + FITSHOW_FALLBACK_POLL_MS;
      }
      if (isNum(f.info?.maxLevel) && f.info.maxLevel > 0) fs.maxLevel = f.info.maxLevel;
      if (!f.decoded) continue;
      if (this.#protocol === 'fitshow') {
        this.#emitBike(f.decoded, 'fitshow');
      } else if (!this.#lastPrimaryAt || this._now() - this.#lastPrimaryAt > PRIMARY_STALE_MS) {
        // FTMS silent: instantaneous values only (the console counters use other units/baselines)
        const instant = {};
        for (const key of INSTANT_FIELDS) if (isNum(f.decoded[key])) instant[key] = f.decoded[key];
        this.#emitBike(instant, 'fitshow');
      }
    }
    return notes.join('; ') || null;
  }

  #onBikeHeartRate(dv) {
    const parsed = parseHeartRate(dv);
    const fields = parsed.contactDetected === false ? {} : heartRateToReading(parsed);
    if (inRange(fields.heartRate, LIMITS.hrMin, LIMITS.hrMax)) {
      this.#bikeHrAt = this._now();
      this.#gripContact = true;
    } else if (this.#gripContact && (parsed.contactDetected === false || parsed.heartRate === 0)) {
      // 1.2 (D19): the grips were let go (the TEB6 sends 0 bpm): one hrContact 0 so the recorder ends the grip value
      // at once and treats the next one as a new contact; the zeros that follow are not data.
      this.#gripContact = false;
      fields.hrContact = 0;
    }
    const sent = this.#emitBike(fields, 'hrs');
    if (isNum(sent.heartRate)) return `${sent.heartRate} bpm (bike)`;
    return parsed.contactDetected === false ? 'no skin contact' : 'no value (grips released)';
  }

  #onMachineStatus(dv) {
    const status = parseMachineStatus(dv);
    if (status.code === 0xff) {
      this.#ctrl.hasControl = false;
      this._log('info', 'Control permission lost; it will be requested again before the next command');
    }
    const payload = {};
    for (const [key, value] of Object.entries(status)) {
      if (value !== undefined) payload[key] = Array.isArray(value) ? value.slice() : value;
    }
    this.emit('machine-status', payload);
    return status.name;
  }

  #onControlPoint(dv) {
    const res = parseControlPointResponse(dv);
    const waiter = this.#ctrl.waiter;
    if (waiter && res.requestOpCode === waiter.opCode) {
      this.#ctrl.waiter = null;
      waiter.resolve(res);
    }
    const op = OP_NAMES[res.requestOpCode]
      || (isNum(res.requestOpCode) ? `op 0x${res.requestOpCode.toString(16).padStart(2, '0')}` : 'invalid response');
    return `${op} -> ${res.resultName}`;
  }

  #primaryData() {
    this.#lastPrimaryAt = this._now();
    if (this.#fs.polling && this.#protocol !== 'fitshow') this.#stopFitShowPolling(`${this.#protocol} data arrived`);
  }

  /**
   * Judge, learn and emit bike fields. `announced`: capability keys the frame declared even though
   * their value was dropped (learned too). @returns {object} the fields actually emitted
   */
  #emitBike(fields, origin, announced = []) {
    const f = fields || {};
    const out = {};
    if (inRange(f.speed, 0, LIMITS.speed)) out.speed = f.speed;
    if (inRange(f.cadence, 0, LIMITS.cadence)) out.cadence = f.cadence;
    if (inRange(f.power, 0, LIMITS.power)) out.power = f.power;
    for (const key of ['distance', 'energy', 'elapsed']) if (inRange(f[key], 0, Infinity)) out[key] = f[key];
    if (isNum(f.met) && f.met > 0 && f.met < LIMITS.met) out.met = f.met;
    const r = this.#resistanceRange();
    if (inRange(f.resistance, r.min, r.max)) out.resistance = f.resistance;
    if (inRange(f.heartRate, LIMITS.hrMin, LIMITS.hrMax) && (origin === 'hrs' || !this.#bikeHrFresh())) {
      out.heartRate = f.heartRate;
    }
    if (origin === 'hrs' && Array.isArray(f.rr) && f.rr.length) out.rr = f.rr.filter(isNum);
    if (origin === 'hrs' && f.hrContact === 0) out.hrContact = 0;
    const learn = [...announced, ...Object.keys(out)];
    if (!Object.keys(out).length) {
      this.#learn(learn);
      return out;
    }
    this.#observePower(out);
    this.#learn(learn);
    this._emitData(out);
    return out;
  }

  #resistanceRange() {
    const declared = this.#profile?.ranges?.resistance;
    if (validRange(declared)) return declared;
    if (this.#fs.maxLevel > 0) return { min: 0, max: this.#fs.maxLevel };
    return DEFAULT_RESISTANCE_RANGE;
  }

  #bikeHrFresh() {
    return this.#bikeHrAt > 0 && this._now() - this.#bikeHrAt <= BIKE_HR_FRESH_MS;
  }

  /** Learn capabilities from these field keys; one 'info' at most. @param {string[]} keys */
  #learn(keys) {
    let changed = false;
    for (const key of LEARNABLE) {
      if (!keys.includes(key) || this.#learned[key]) continue;
      this.#learned[key] = true;
      if (!this.#caps[key]) {
        this.#caps[key] = true;
        changed = true;
      }
    }
    if (changed && this.state === 'connected') this._emitInfo();
  }

  /** Learn untrustedPower: median W/rpm outside 0.5–3.5, or power a pure function of cadence. */
  #observePower(out) {
    const p = this.#power;
    if (this.#untrusted || !isNum(out.power) || !isNum(out.cadence) || out.cadence <= 40) return;
    const key = Math.round(out.cadence * 2);
    const seen = p.byCadence.get(key);
    if (seen === undefined) p.byCadence.set(key, out.power);
    else if (seen !== out.power) p.varies = true;
    p.ratios.push(out.power / out.cadence);
    if (p.ratios.length > 60) p.ratios.shift();
    p.samples++;
    if (p.samples < 30) return;
    const sorted = [...p.ratios].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const implausible = median < 0.5 || median > 3.5;
    const cadenceOnly = !p.varies && p.byCadence.size >= 5;
    if (!implausible && !cadenceOnly) return;
    this.#untrusted = true;
    const why = implausible ? `implausible (${median.toFixed(2)} W/rpm)` : 'derived from cadence only';
    this._log('info', `Bike power looks ${why}`);
    if (this.state === 'connected') this._emitInfo();
  }

  // --- FTMS control point ---------------------------------------------------------------------------

  #cpUsable() {
    const props = this._props(CHR.FTMS_CONTROL_POINT);
    return this.#protocol === 'ftms' && props.includes('write') && props.includes('indicate')
      && !this._isSuspect(CHR.FTMS_CONTROL_POINT) && !this.#controlDisabled && !this.#manualKnob();
  }

  /** @returns {boolean} a known manual-knob model, by advertised name or DIS model number */
  #manualKnob() {
    return MANUAL_KNOB_RE.test(super.info.name || '') || MANUAL_KNOB_RE.test(this.#profile?.dis?.model || '');
  }

  #noControlReason(kind) {
    if (this.state !== 'connected') return 'not connected';
    if (this.#protocol !== 'ftms') return 'this bike protocol has no control';
    if (this.#manualKnob()) return 'resistance is a manual knob on this bike model (nothing can be controlled)';
    const props = this._props(CHR.FTMS_CONTROL_POINT);
    if (!props.length) return 'resistance is a manual knob on this bike (no FTMS control point)';
    if (!this.#cpUsable()) return 'the FTMS control point is not usable (write + indicate needed, or it never answered)';
    return `the bike does not offer ${kind} control`;
  }

  #notSent(what, why) {
    this._log('info', `${what} not sent: ${why}`);
    return false;
  }

  async #machineCommand(label, bytes) {
    if (!this.#cpUsable()) return this.#notSent(label, this.#noControlReason('workout'));
    return this.#runControl(label, async () => {
      const res = await this.#procedure(bytes, label);
      if (res?.resultName === 'operationFailed') {
        this._log('info', `${label}: the bike reports it was already in that state`);
        return true;
      }
      return !!res?.ok;
    });
  }

  /** Serialize control procedures (one at a time per FTMS); never rejects. */
  #runControl(label, task) {
    if (this.state !== 'connected') return Promise.resolve(this.#notSent(label, 'not connected'));
    const ctrl = this.#ctrl;
    const run = async () => {
      if (ctrl !== this.#ctrl || this.state !== 'connected') return false;
      try {
        return (await task()) === true;
      } catch (err) {
        this._log('error', `${label} failed: ${describeError(err)}`);
        return false;
      }
    };
    const result = ctrl.chain.then(run, run);
    ctrl.chain = result.then(noop, noop);
    return result;
  }

  async #sendResistance(level, range) {
    const all = range.max > 25.5 ? ['int16x10', 'uint8'] : ['uint8x10', 'int16x10', 'uint8'];
    const order = this.#encoding && all.includes(this.#encoding)
      ? [this.#encoding, ...all.filter((e) => e !== this.#encoding)] : all;
    for (const encoding of order) {
      const bytes = cmd.setTargetResistance(level, { encoding });
      const res = await this.#procedure(bytes, `Set Target Resistance ${level} (${encoding})`);
      if (res?.ok) {
        this.#encoding = encoding;
        return true;
      }
      if (!res || !(res.rejected || res.resultName === 'invalidParameter')) return false;
      this._log('info', `Resistance encoding ${encoding} refused; trying the next one`);
    }
    return false;
  }

  /** Request Control when needed, send one command, retry once after "control not permitted". */
  async #procedure(bytes, label) {
    // re-checked per command: commands queued behind the one that disabled control are not sent
    if (!this.#cpUsable() || !(await this.#ensureControl())) return null;
    let res = await this.#exchange(bytes, label);
    if (res?.resultName === 'controlNotPermitted') {
      this.#ctrl.hasControl = false;
      if (!(await this.#ensureControl())) return res;
      res = await this.#exchange(bytes, label);
    }
    return res;
  }

  async #ensureControl() {
    const ctrl = this.#ctrl;
    if (!ctrl.indicating) {
      if (!(await this._subscribe(CHR.FTMS_CONTROL_POINT, (dv) => this.#onControlPoint(dv)))) return false;
      ctrl.indicating = true;
    }
    if (ctrl.hasControl) return true;
    const res = await this.#exchange(cmd.requestControl(), 'Request Control');
    ctrl.hasControl = !!res?.ok;
    return ctrl.hasControl;
  }

  /**
   * Write one command and await its 0x80 indication. The waiter is registered before the write (the
   * indication may beat the write's own promise), but the answer window opens only once the write
   * is done: time spent queued behind other GATT operations must not eat it.
   * @returns {Promise<object|null>} null: no answer
   */
  async #exchange(bytes, label) {
    const ctrl = this.#ctrl;
    const opCode = bytes[0];
    let settle = noop;
    const response = new Promise((resolve) => { settle = resolve; });
    const waiter = {
      opCode,
      timer: null,
      resolve: (value) => {
        this._clearTimer(waiter.timer);
        waiter.timer = null;
        settle(value);
      },
    };
    ctrl.waiter = waiter;
    let written = false;
    try {
      written = await this._write(CHR.FTMS_CONTROL_POINT, bytes, {
        withResponse: true, label: `Control Point: ${label}`,
      });
    } finally {
      if (!written) {
        if (ctrl.waiter === waiter) ctrl.waiter = null;
        waiter.resolve(null);
      }
    }
    if (!written) return { ok: false, rejected: true, resultName: 'writeRejected' };
    if (ctrl !== this.#ctrl) return null; // the link went down meanwhile
    if (ctrl.waiter === waiter) {
      waiter.timer = this._setTimer(() => {
        waiter.timer = null;
        if (ctrl.waiter === waiter) ctrl.waiter = null;
        settle(null);
      }, CP_RESPONSE_TIMEOUT_MS);
    }
    const res = await response;
    if (ctrl !== this.#ctrl) return null; // the link went down meanwhile
    if (!res) {
      ctrl.timeouts++;
      this._log('error', `Control Point: no answer to ${label} within ${CP_RESPONSE_TIMEOUT_MS / 1000} s`);
      if (ctrl.timeouts >= CP_TIMEOUTS_BEFORE_DISABLE) this.#disableControl();
      return null;
    }
    ctrl.timeouts = 0;
    this._log('info', `Control Point: ${label} -> ${res.resultName}`);
    return res;
  }

  #disableControl() {
    if (this.#controlDisabled) return;
    this.#controlDisabled = true;
    this._log('error', 'The FTMS control point never answers: control disabled for this bike');
    this.#declareCapabilities();
    this._emitInfo();
  }
}
