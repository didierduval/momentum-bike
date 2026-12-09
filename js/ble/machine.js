// MachineConnection (stage 5, ARCHITECTURE §10 D55): a treadmill, rower or cross-trainer over Web Bluetooth — FTMS
// Treadmill Data 0x2ACD, Rower Data 0x2AD1, Cross Trainer Data 0x2ACE — or a running footpod (RSC 0x1814) for a
// treadmill without Bluetooth. Generic by machine type: no brand adapter (none is needed for FTMS machines). Emits each
// notification as a partial Reading (source 'machine': speed, distance, incline, power, cadence = strokes or steps per
// minute, strokes, pace500, resistance, energy, heartRate, elapsed), learns capabilities from data, and drives a
// treadmill's belt (speed, incline, start, stop) through the FTMS control point (./ftms-control.js) only when the page
// asks: js/ui/machine-run.js asks only while the rider has switched belt control on. Lifecycle, queue, reconnects: base.js.

import { BleDevice, SetupError, textOf } from './base.js';
import { SVC, CHR, nameOf } from './uuids.js';
import {
  parseTreadmillData, treadmillDataToReading, parseRowerData, rowerDataToReading, parseCrossTrainerData,
  crossTrainerDataToReading, parseFeatures, parseSupportedRange, parseMachineStatus, parseTrainingStatus, cmd,
} from './protocols/ftms.js';
import { parseRscMeasurement, rscToReading } from './protocols/rsc.js';
import { parseHeartRate, heartRateToReading } from './protocols/hrs.js';
import { isNum } from './protocols/bytes.js';
import { FtmsControl } from './ftms-control.js';

/** The machine types, in the Machines page's order. */
export const MACHINE_TYPES = Object.freeze(['treadmill', 'rower', 'crosstrainer']);

const DATA_CHR = Object.freeze({
  treadmill: CHR.TREADMILL_DATA, rower: CHR.ROWER_DATA, crosstrainer: CHR.CROSS_TRAINER_DATA,
});
const FOUND = Object.freeze([   // what else a picked device may be (the Machines page names it)
  ['treadmill', CHR.TREADMILL_DATA], ['rower', CHR.ROWER_DATA], ['crosstrainer', CHR.CROSS_TRAINER_DATA],
  ['bike', CHR.INDOOR_BIKE_DATA],
]);
const PROTOCOL_LABELS = Object.freeze({ ftms: 'FTMS (Fitness Machine)', rsc: 'Running Speed and Cadence (footpod)' });
const OPTIONAL = Object.freeze([SVC.FTMS, SVC.RSC, SVC.HRS, SVC.DIS, SVC.BATTERY]);
const LIMITS = Object.freeze({
  speed: 40, incline: [-10, 40], power: 2000, cadence: 250, hr: [30, 240], pace500: [30, 3600], resistance: [0, 100],
});
// Without a Supported Range characteristic, a target the machine declares is kept to these
const DEFAULT_RANGES = Object.freeze({
  speed: Object.freeze({ min: 1, max: 12, step: 0.1 }), incline: Object.freeze({ min: 0, max: 10, step: 0.5 }),
});
const LEARNABLE = Object.freeze(['speed', 'distance', 'incline', 'power', 'cadence', 'strokes', 'heartRate', 'energy']);
const DIS_FIELDS = Object.freeze([['manufacturer', CHR.MANUFACTURER], ['model', CHR.MODEL], ['firmware', CHR.FIRMWARE]]);
const UNITS = Object.freeze([
  ['speed', 'km/h'], ['incline', '%'], ['cadence', '/min'], ['strokes', 'strokes'], ['pace500', 's/500 m'],
  ['power', 'W'], ['heartRate', 'bpm'], ['distance', 'm'], ['energy', 'kcal'], ['resistance', 'level'], ['elapsed', 's'],
]);

const inRange = (v, min, max) => isNum(v) && v >= min && v <= max;
const validRange = (r) => !!r && isNum(r.min) && isNum(r.max) && isNum(r.step) && r.max > r.min && r.step > 0;

function baseCapabilities() {
  return {
    speed: false, distance: false, incline: false, power: false, cadence: false, strokes: false, heartRate: false,
    energy: false, speedControl: null, inclineControl: null, control: false,
  };
}

/** Clamp into a range and round to its step. */
export function snapTo(value, range) {
  const clamped = Math.min(range.max, Math.max(range.min, value));
  const stepped = range.min + Math.round((clamped - range.min) / range.step) * range.step;
  return Math.round(Math.min(range.max, stepped) * 100) / 100;
}

function describe(fields) {
  return UNITS.filter(([k]) => isNum(fields[k])).map(([k, unit]) => `${fields[k]} ${unit}`).join(', ');
}

/**
 * A treadmill, rower or cross-trainer. Events: 'state', 'data' (Reading, source 'machine'), 'info' ({ info,
 * capabilities }), 'log', 'machine-status' ({ code, name, ... } from FTMS 0x2ADA), 'error'.
 */
export class MachineConnection extends BleDevice {
  #type;
  #demo;
  #protocol = null;
  #profile = null;   // per device: { protocol, features, ranges, dis, complete }
  #battery = null;
  #learned = {};
  #caps = baseCapabilities();
  #control;
  #found = null;     // what a device without this type's data offers instead ('rower', 'bike'…), else null

  /**
   * @param {{ type?: 'treadmill'|'rower'|'crosstrainer', demo?: boolean, bluetooth?: object, now?: () => number,
   *   setTimeout?: Function, clearTimeout?: Function, logLimit?: number }} [opts] demo: a demo machine
   *   (js/ble/sim-machines.js passed as `bluetooth`); its records are source 'sim'
   */
  constructor(opts = {}) {
    super(opts || {}, 'machine');
    this.#type = MACHINE_TYPES.includes(opts?.type) ? opts.type : 'treadmill';
    this.#demo = opts?.demo === true;
    this.#control = new FtmsControl(this);
  }

  /** @returns {boolean} Web Bluetooth exists and the page is a secure context */
  static isSupported() {
    return !!globalThis.navigator?.bluetooth && globalThis.isSecureContext === true;
  }

  /** @returns {'treadmill'|'rower'|'crosstrainer'} */
  get type() { return this.#type; }

  /** @returns {boolean} a demo machine */
  get isDemo() { return this.#demo; }

  /** @returns {'treadmill'|'rower'|'crosstrainer'|'bike'|null} after a failed setup: what the device is instead */
  get found() { return this.#found; }

  /**
   * @returns {{ id: string|null, name: string|null, type: string, protocol: 'ftms'|'rsc'|null, demo: boolean,
   *   manufacturer?: string, model?: string, firmware?: string, battery?: number }}
   */
  get info() {
    const info = { ...super.info, type: this.#type, protocol: this.#protocol, demo: this.#demo };
    for (const [key, value] of Object.entries(this.#profile?.dis || {})) if (value) info[key] = value;
    if (isNum(this.#battery)) info.battery = this.#battery;
    return info;
  }

  /** @returns {object} the machine's capabilities (a copy): what it sends, and speedControl / inclineControl ranges */
  get capabilities() {
    const c = this.#caps;
    return {
      ...c,
      speedControl: c.speedControl ? { ...c.speedControl } : null,
      inclineControl: c.inclineControl ? { ...c.inclineControl } : null,
    };
  }

  get _noun() { return this.#type === 'treadmill' ? 'treadmill' : this.#type === 'rower' ? 'rower' : 'cross-trainer'; }

  get _wakeHint() { return 'Wake the machine (press a key on its console) and keep it close'; }

  // ---- control (never throw; false when unsupported or refused) ----------------------------------------------------

  /** Belt speed, kept to the machine's range. @param {number} kmh @returns {Promise<boolean>} */
  setSpeed(kmh) {
    const range = this.#caps.speedControl;
    if (!range || !isNum(kmh)) return this.#notSent(`Set speed ${kmh}`, range ? 'not a number' : 'no speed control');
    const v = snapTo(kmh, range);
    return this.#control.send(`Set speed ${v} km/h`, cmd.setTargetSpeed(v));
  }

  /** Incline, kept to the machine's range. @param {number} percent @returns {Promise<boolean>} */
  setIncline(percent) {
    const range = this.#caps.inclineControl;
    if (!range || !isNum(percent)) return this.#notSent(`Set incline ${percent}`, range ? 'not a number' : 'no incline control');
    const v = snapTo(percent, range);
    return this.#control.send(`Set incline ${v} %`, cmd.setTargetInclination(v));
  }

  /** FTMS Start or Resume (the belt starts). @returns {Promise<boolean>} */
  startBelt() {
    if (!this.#caps.control) return this.#notSent('Start', 'no control');
    return this.#control.send('Start or Resume', cmd.startOrResume(), { alreadyOk: true });
  }

  /** FTMS Stop, ahead of anything queued. @returns {Promise<boolean>} */
  stopBelt() {
    if (!this.#caps.control) return this.#notSent('Stop', 'no control');
    return this.#control.send('Stop', cmd.stop(), { urgent: true, alreadyOk: true });
  }

  /** FTMS Pause. @returns {Promise<boolean>} */
  pauseBelt() {
    if (!this.#caps.control) return this.#notSent('Pause', 'no control');
    return this.#control.send('Pause', cmd.pause(), { alreadyOk: true });
  }

  #notSent(what, why) {
    this._log('info', `${what} not sent: ${why}`);
    return Promise.resolve(false);
  }

  // ---- base hooks ---------------------------------------------------------------------------------------------------

  _requestOptions({ acceptAll }) {
    if (acceptAll) return { acceptAllDevices: true, optionalServices: [...OPTIONAL] };
    const filters = [{ services: [SVC.FTMS] }];
    if (this.#type === 'treadmill') filters.push({ services: [SVC.RSC] });
    return { filters, optionalServices: [...OPTIONAL] };
  }

  _onNewDevice() {
    this.#protocol = null;
    this.#profile = null;
    this.#battery = null;
    this.#learned = {};
    this.#caps = baseCapabilities();
    this.#found = null;
    this.#control.forget();
  }

  _onLinkDown() {
    this.#control.linkDown();
  }

  /** ./ftms-control.js: the control point never answers. */
  _onControlDisabled() {
    this.#declare();
    if (this.state === 'connected') this._emitInfo();
  }

  async _setup() {
    const type = this.#type;
    let protocol = null;
    if (this._canNotify(DATA_CHR[type])) protocol = 'ftms';
    else if (type === 'treadmill' && this._canNotify(CHR.RSC_MEASUREMENT)) protocol = 'rsc';
    if (!protocol) {
      this.#found = FOUND.find(([, uuid]) => this._canNotify(uuid))?.[0] ?? null;
      const what = this.#found ? `It sends ${this.#found} data.` : 'It sends no fitness machine data.';
      throw new SetupError(`${super.info.name || 'This device'} is not a ${this._noun} Momentum can read. ${what}`);
    }
    this.#found = null;
    this.#protocol = protocol;
    this._log('info', `Machine: ${type}; protocol: ${PROTOCOL_LABELS[protocol]}`);
    if (!this.#profile?.complete || this.#profile.protocol !== protocol) this.#profile = await this.#readProfile(protocol);
    this.#declare();
    const data = protocol === 'rsc' ? CHR.RSC_MEASUREMENT : DATA_CHR[type];
    if (!(await this._subscribe(data, (dv) => this.#onData(dv), { essential: true }))) {
      throw new Error(`could not subscribe to ${nameOf(data)}`);
    }
    if (protocol === 'ftms' && this._canNotify(CHR.FTMS_STATUS)) {
      await this._subscribe(CHR.FTMS_STATUS, (dv) => this.#onStatus(dv));
    }
    if (protocol === 'ftms' && this._canNotify(CHR.TRAINING_STATUS)) {
      await this._subscribe(CHR.TRAINING_STATUS, (dv) => {
        const t = parseTrainingStatus(dv);
        return t.text ? `${t.name} (${t.text})` : t.name;
      });
    }
    if (this._canNotify(CHR.HR_MEASUREMENT)) await this._subscribe(CHR.HR_MEASUREMENT, (dv) => this.#onHeartRate(dv));
    const battery = await this._read(CHR.BATTERY_LEVEL);
    if (battery && battery.byteLength >= 1 && inRange(battery.getUint8(0), 1, 100)) this.#battery = battery.getUint8(0);
  }

  async #readProfile(protocol) {
    const profile = { protocol, features: null, ranges: {}, dis: {}, complete: true };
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
      if (this.#type === 'treadmill') {
        for (const [kind, uuid] of [['speed', CHR.SUPPORTED_SPEED], ['inclination', CHR.SUPPORTED_INCLINATION]]) {
          const dv = await read(uuid);
          if (!dv) continue;
          const range = parseSupportedRange(dv, kind);
          if (range) profile.ranges[kind] = { min: range.min, max: range.max, step: range.step };
          this._log('info', `${nameOf(uuid)}: ${range ? `${range.min}..${range.max} step ${range.step}` : 'invalid, ignored'}`);
        }
      }
    }
    for (const [key, uuid] of DIS_FIELDS) {
      const dv = await read(uuid);
      const text = dv ? textOf(dv) : null;
      if (text) profile.dis[key] = text;
    }
    return profile;
  }

  #declare() {
    const p = this.#profile || {};
    const caps = baseCapabilities();
    const fit = p.features?.fitness || {};
    const type = this.#type;
    if (this.#protocol === 'ftms') {
      caps.speed = type !== 'rower';   // Instantaneous Speed is in every Treadmill / Cross Trainer Data record
      caps.distance = !!fit.totalDistance;
      caps.incline = type === 'treadmill' && !!fit.inclination;
      caps.energy = !!fit.expendedEnergy;
      caps.heartRate = !!fit.heartRate;
      caps.power = !!fit.powerMeasurement || !!fit.forceOnBeltAndPowerOutput;
      caps.cadence = type === 'rower' || !!fit.cadence || !!fit.stepCount;
      caps.strokes = type === 'rower';
    } else if (this.#protocol === 'rsc') {
      caps.speed = true;
      caps.cadence = true;
    }
    if (this._canNotify(CHR.HR_MEASUREMENT)) caps.heartRate = true;
    for (const key of LEARNABLE) if (this.#learned[key]) caps[key] = true;
    if (type === 'treadmill' && this.#protocol === 'ftms' && this.#control.usable) {
      const target = p.features?.target || {};
      if (target.speed) caps.speedControl = validRange(p.ranges?.speed) ? { ...p.ranges.speed } : { ...DEFAULT_RANGES.speed };
      if (target.inclination) {
        caps.inclineControl = validRange(p.ranges?.inclination) ? { ...p.ranges.inclination } : { ...DEFAULT_RANGES.incline };
      }
      caps.control = !!caps.speedControl;
    }
    this.#caps = caps;
  }

  // ---- notifications (never throw; base.js logs the returned summary) ----------------------------------------------

  #onData(dv) {
    let fields;
    let parsed = null;
    if (this.#protocol === 'rsc') {
      fields = rscToReading(parseRscMeasurement(dv));
    } else if (this.#type === 'treadmill') {
      parsed = parseTreadmillData(dv);
      fields = treadmillDataToReading(parsed);
    } else if (this.#type === 'rower') {
      parsed = parseRowerData(dv);
      fields = rowerDataToReading(parsed);
    } else {
      parsed = parseCrossTrainerData(dv);
      fields = crossTrainerDataToReading(parsed);
      if (isNum(parsed.fields?.inclination)) fields.incline = parsed.fields.inclination;
    }
    const sent = this.#emit(fields);
    const notes = [describe(sent) || 'no usable field'];
    if (parsed?.moreData) notes.push('more data follows');
    if (parsed?.trailingBytes) notes.push(`+${parsed.trailingBytes} undeclared bytes`);
    if (parsed?.truncated) notes.push('truncated');
    return notes.join('; ');
  }

  #onHeartRate(dv) {
    const parsed = parseHeartRate(dv);
    const fields = parsed.contactDetected === false ? {} : heartRateToReading(parsed);
    const sent = this.#emit({ heartRate: fields.heartRate });
    return isNum(sent.heartRate) ? `${sent.heartRate} bpm (machine)` : 'no value';
  }

  #onStatus(dv) {
    const status = parseMachineStatus(dv);
    if (status.code === 0xff) {
      this.#control.lost();
      this._log('info', 'Control permission lost; it will be requested again before the next command');
    }
    const payload = {};
    for (const [key, value] of Object.entries(status)) if (value !== undefined) payload[key] = value;
    this.emit('machine-status', payload);
    return status.name;
  }

  /** Judge, learn and emit. @returns {object} the fields emitted */
  #emit(fields) {
    const f = fields || {};
    const out = {};
    if (inRange(f.speed, 0, LIMITS.speed)) out.speed = f.speed;
    if (inRange(f.incline, ...LIMITS.incline)) out.incline = f.incline;
    if (inRange(f.power, 0, LIMITS.power)) out.power = f.power;
    if (inRange(f.cadence, 0, LIMITS.cadence)) out.cadence = f.cadence;
    if (inRange(f.pace500, ...LIMITS.pace500)) out.pace500 = f.pace500;
    if (inRange(f.resistance, ...LIMITS.resistance)) out.resistance = f.resistance;
    if (inRange(f.heartRate, ...LIMITS.hr)) out.heartRate = f.heartRate;
    for (const key of ['distance', 'strokes', 'energy', 'elapsed']) if (inRange(f[key], 0, Infinity)) out[key] = f[key];
    if (!Object.keys(out).length) return out;
    let changed = false;
    for (const key of LEARNABLE) {
      if (out[key] === undefined || this.#learned[key]) continue;
      this.#learned[key] = true;
      if (!this.#caps[key]) {
        this.#caps[key] = true;
        changed = true;
      }
    }
    if (changed && this.state === 'connected') this._emitInfo();
    this._emitData(out);
    return out;
  }
}
