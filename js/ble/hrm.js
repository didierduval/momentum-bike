// HeartRateMonitor: a chest strap (Heart Rate Service 0x180D) over Web Bluetooth. Same lifecycle as
// BikeConnection (base.js: chooser, 20 s connect budget, queue, reconnect loop, diagnostics), incl.
// the v2 lastDataAt, canReconnect and reconnect() (CONTRACT_CHANGES §2.3; also lastErrorCode, 'retry').
// Emits Readings { source: 'hrm', at, heartRate?, rr? } (never Reading.first); values outside 30–240
// bpm and "no skin contact" values are left out. Extras beyond docs/ARCHITECTURE.md §5:
// info.protocol 'hrs', info.battery/manufacturer/model, capabilities { heartRate: true, rr }.

import { BleDevice, SetupError, textOf } from './base.js';
import { SVC, CHR } from './uuids.js';
import { parseHeartRate, heartRateToReading } from './protocols/hrs.js';
import { isNum } from './protocols/bytes.js';

const HR_MIN = 30;
const HR_MAX = 240;

/** Chest-strap heart-rate monitor. Events: 'state', 'data', 'info', 'log', 'error'. */
export class HeartRateMonitor extends BleDevice {
  #battery = null;
  #dis = null; // per device: { manufacturer?, model? }, read once
  #rr = false;

  /**
   * @param {{ bluetooth?: object, now?: () => number, setTimeout?: Function, clearTimeout?: Function,
   *   logLimit?: number }} [opts]
   */
  constructor(opts = {}) {
    super(opts || {}, 'hrm');
  }

  /** @returns {boolean} Web Bluetooth exists and the page is a secure context */
  static isSupported() {
    return !!globalThis.navigator?.bluetooth && globalThis.isSecureContext === true;
  }

  /** @returns {{ id: string|null, name: string|null, protocol: 'hrs', battery?: number,
   *   manufacturer?: string, model?: string }} */
  get info() {
    const info = { ...super.info, protocol: 'hrs' };
    for (const [key, value] of Object.entries(this.#dis || {})) if (value) info[key] = value;
    if (isNum(this.#battery)) info.battery = this.#battery;
    return info;
  }

  /** @returns {{ heartRate: true, rr: boolean }} rr turns true once RR intervals arrive */
  get capabilities() {
    return { heartRate: true, rr: this.#rr };
  }

  get _noun() { return 'heart-rate monitor'; }

  get _wakeHint() { return 'Wear the strap (moisten the electrodes) and keep the phone close'; }

  _requestOptions({ acceptAll }) {
    const optionalServices = [SVC.HRS, SVC.BATTERY, SVC.DIS];
    if (acceptAll) return { acceptAllDevices: true, optionalServices };
    return { filters: [{ services: [SVC.HRS] }], optionalServices };
  }

  _onNewDevice() {
    this.#battery = null;
    this.#dis = null;
    this.#rr = false;
  }

  async _setup() {
    if (!this._canNotify(CHR.HR_MEASUREMENT)) {
      throw new SetupError(`${super.info.name || 'This device'} has no Heart Rate Measurement characteristic.`);
    }
    // essential: a timeout here never makes the strap's only useful characteristic "suspect"
    if (!(await this._subscribe(CHR.HR_MEASUREMENT, (dv) => this.#onHeartRate(dv), { essential: true }))) {
      throw new Error('could not subscribe to Heart Rate Measurement');
    }
    if (!this.#dis) {
      const dis = {};
      for (const [key, uuid] of [['manufacturer', CHR.MANUFACTURER], ['model', CHR.MODEL]]) {
        const dv = await this._read(uuid);
        const text = dv ? textOf(dv) : null;
        if (text) dis[key] = text;
      }
      this.#dis = dis;
    }
    const level = await this._read(CHR.BATTERY_LEVEL);
    if (level) this.#setBattery(level, false);
    if (this._canNotify(CHR.BATTERY_LEVEL)) await this._subscribe(CHR.BATTERY_LEVEL, (dv) => this.#setBattery(dv, true));
  }

  #onHeartRate(dv) {
    const parsed = parseHeartRate(dv);
    const fields = parsed.contactDetected === false ? {} : heartRateToReading(parsed);
    const out = {};
    if (isNum(fields.heartRate) && fields.heartRate >= HR_MIN && fields.heartRate <= HR_MAX) out.heartRate = fields.heartRate;
    if (Array.isArray(fields.rr) && fields.rr.length) {
      out.rr = fields.rr;
      if (!this.#rr) {
        this.#rr = true;
        if (this.state === 'connected') this._emitInfo();
      }
    }
    this._emitData(out);
    if (parsed.contactDetected === false) return 'no skin contact';
    const rr = out.rr ? `, RR ${out.rr.map((v) => Math.round(v)).join('/')} ms` : '';
    return isNum(out.heartRate) ? `${out.heartRate} bpm${rr}` : `no value${rr}`;
  }

  #setBattery(dv, announce) {
    const pct = dv.byteLength >= 1 ? dv.getUint8(0) : null;
    if (!isNum(pct) || pct < 1 || pct > 100) return 'no value';
    if (pct !== this.#battery) {
      this.#battery = pct;
      if (announce && this.state === 'connected') this._emitInfo();
    }
    return `${pct} %`;
  }
}
