// Demo machines (stage 5, ARCHITECTURE §10 D55; pure, timers injectable): a treadmill, a rower and a cross-trainer
// behind a small fake of Web Bluetooth, so the demo runs the real path — js/ble/machine.js connects, discovers, reads
// the FTMS feature and ranges, parses real Treadmill / Rower / Cross Trainer Data bytes once a second and drives the
// belt through the real Control Point (Request Control, Start, Stop, Set Target Speed and Inclination, each answered
// by its indication, with Machine Status notifications). Alone, the demo treadmill runs its own console program (it
// starts by itself 3 s after the link and changes pace); once the app takes control it only follows the app. The demo
// rower rows ~24 strokes a minute with a short rest every 3 minutes; the cross-trainer strides ~130 steps a minute.
// Use: new MachineConnection({ type, demo: true, bluetooth: demoBluetooth(type) }).

const SIG = (n) => n.toString(16).padStart(8, '0') + '-0000-1000-8000-00805f9b34fb';
const U = Object.freeze({
  FTMS: SIG(0x1826), DIS: SIG(0x180a), FEATURE: SIG(0x2acc), TREADMILL: SIG(0x2acd), CROSS: SIG(0x2ace),
  ROWER: SIG(0x2ad1), SPEED_RANGE: SIG(0x2ad4), INCLINE_RANGE: SIG(0x2ad5), CP: SIG(0x2ad9), STATUS: SIG(0x2ada),
  MANUFACTURER: SIG(0x2a29), MODEL: SIG(0x2a24),
});
const TICK_MS = 1000;
const NAMES = Object.freeze({ treadmill: 'Demo treadmill', rower: 'Demo rower', crosstrainer: 'Demo cross-trainer' });
// The treadmill's console program when nobody controls it: [seconds, km/h, incline %], looped
const PROGRAM = Object.freeze([[60, 5, 0], [120, 8, 1], [60, 10, 1], [60, 6.5, 3], [90, 9, 0], [60, 5, 0]]);
const ACCEL = 1;          // km/h per second, belt
const INCLINE_RATE = 0.5; // % per second
const SPEED_RANGE = Object.freeze({ min: 1, max: 18, step: 0.1 });
const INCLINE_RANGE = Object.freeze({ min: 0, max: 15, step: 0.5 });

const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
const u24 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, step) => Math.round(v / step) * step;
const text = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0x7f));

/** Concept2's pace from power: s per 500 m = 500 × (2.80 / W)^(1/3). @param {number} watts */
export function pace500FromWatts(watts) {
  return watts > 0 ? 500 * Math.cbrt(2.8 / watts) : 0;
}

/** The model of one demo machine: its state, a second of it, its data frame and its control point. */
export class DemoMachine {
  /**
   * @param {'treadmill'|'rower'|'crosstrainer'} type
   * @param {{ random?: () => number }} [opts]
   */
  constructor(type, { random = Math.random } = {}) {
    this.type = type;
    this.random = random;
    this.reset();
  }

  reset() {
    this.sec = 0;            // seconds since the link came up
    this.elapsed = 0;        // the console's workout clock (moving)
    this.distance = 0;       // m
    this.energy = 0;         // kcal (fractional)
    this.hr = 72;
    this.speed = 0;          // km/h, the belt (treadmill) or the machine's equivalent
    this.target = 0;         // km/h the belt goes to (0: stopped)
    this.incline = 0;
    this.targetIncline = 0;
    this.running = false;    // the treadmill's belt runs
    this.controlled = false; // the app has taken control
    this.power = 0;
    this.cadence = 0;
    this.strokes = 0;
    this.strokeAcc = 0;
    this.pace500 = 0;
    this.status = [];        // Machine Status frames waiting to be sent
  }

  /** One second of the machine. */
  step() {
    this.sec++;
    if (this.type === 'treadmill') this.#treadmillSecond();
    else if (this.type === 'rower') this.#rowerSecond();
    else this.#crossSecond();
    const effort = this.type === 'treadmill' ? this.speed / 14 + this.incline / 20 : this.power / 250;
    const hrTarget = this.speed > 0 || this.power > 0 ? 75 + effort * 95 : 72;
    this.hr += (hrTarget - this.hr) * 0.06;
  }

  #treadmillSecond() {
    if (!this.controlled) {
      if (this.sec === 3) this.#start();   // the demo runner pressed Start
      if (this.running && this.sec > 3) {
        const total = PROGRAM.reduce((n, [s]) => n + s, 0);
        let t = (this.sec - 3) % total;
        for (const [s, kmh, incline] of PROGRAM) {
          if (t < s) {
            if (this.target !== kmh) this.status.push([0x05, ...u16(Math.round(kmh * 100))]);
            this.target = kmh;
            this.targetIncline = incline;
            break;
          }
          t -= s;
        }
      }
    }
    const goal = this.running ? this.target : 0;
    this.speed = goal > this.speed ? Math.min(goal, this.speed + ACCEL) : Math.max(goal, this.speed - ACCEL);
    this.speed = Math.round(this.speed * 100) / 100;
    const ig = this.running ? this.targetIncline : this.incline;
    this.incline = ig > this.incline ? Math.min(ig, this.incline + INCLINE_RATE) : Math.max(ig, this.incline - INCLINE_RATE);
    if (this.speed > 0) {
      this.elapsed++;
      this.distance += this.speed / 3.6;
      // ACSM walking / running VO2 (ml/kg/min) for a 75 kg runner → kcal
      const mMin = (this.speed * 1000) / 60;
      const grade = this.incline / 100;
      const vo2 = this.speed < 7.5 ? 0.1 * mMin + 1.8 * mMin * grade + 3.5 : 0.2 * mMin + 0.9 * mMin * grade + 3.5;
      this.energy += (vo2 * 75 * 5) / 1000 / 60;
    }
  }

  #rowerSecond() {
    const cycle = this.sec % 200;   // 3 min rowing, 20 s rest
    const rowing = this.sec > 2 && cycle < 180;
    if (rowing) {
      const piece = Math.floor(this.sec / 60) % 3;   // easy, steady, harder minutes
      const base = [125, 150, 185][piece];
      this.power = Math.round(base + (this.random() - 0.5) * 20);
      this.cadence = Math.round(([22, 24, 27][piece] + (this.random() - 0.5) * 2) * 2) / 2;
      this.pace500 = Math.round(pace500FromWatts(this.power));
      this.strokeAcc += this.cadence / 60;
      const whole = Math.floor(this.strokeAcc);
      this.strokes += whole;
      this.strokeAcc -= whole;
      this.distance += 500 / this.pace500;
      this.speed = Math.round((1800 / this.pace500) * 100) / 100;
      this.elapsed++;
      this.energy += (4 * this.power + 300) / 3600;
    } else {
      this.power = 0;
      this.cadence = 0;
      this.pace500 = 0;
      this.speed = 0;
    }
  }

  #crossSecond() {
    const cycle = this.sec % 240;
    const moving = this.sec > 2 && cycle < 225;
    if (moving) {
      this.cadence = Math.round(130 + (this.random() - 0.5) * 10);
      this.power = Math.round(115 + (this.random() - 0.5) * 30);
      this.speed = Math.round((this.cadence / 13) * 100) / 100;   // ~10 km/h, the console's figure
      this.distance += this.speed / 3.6;
      this.elapsed++;
      this.energy += (this.power * 1 / 0.24 / 4184) * 1 + 0.02;
    } else {
      this.cadence = 0;
      this.power = 0;
      this.speed = 0;
    }
  }

  #start() {
    if (this.running) return;
    this.running = true;
    this.target = this.target > 0 ? this.target : 2;
    this.status.push([0x04]);
  }

  /** The data frame of this second (real FTMS bytes). @returns {Uint8Array} */
  frame() {
    const hr = Math.round(this.hr);
    const energy = Math.round(this.energy);
    if (this.type === 'treadmill') {
      // flags: distance (2), inclination (3), energy (7), heart rate (8), elapsed (10); bit 0 clear = speed present
      const flags = (1 << 2) | (1 << 3) | (1 << 7) | (1 << 8) | (1 << 10);
      return Uint8Array.from([...u16(flags), ...u16(Math.round(this.speed * 100)), ...u24(Math.round(this.distance)),
        ...u16(Math.round(this.incline * 10) & 0xffff), ...u16(0x7fff), ...u16(energy), ...u16(0xffff), 0xff, hr,
        ...u16(this.elapsed)]);
    }
    if (this.type === 'rower') {
      // flags: distance (2), pace (3), power (5), energy (8), heart rate (9), elapsed (11); bit 0 clear = rate + count
      const flags = (1 << 2) | (1 << 3) | (1 << 5) | (1 << 8) | (1 << 9) | (1 << 11);
      return Uint8Array.from([...u16(flags), Math.round(this.cadence * 2), ...u16(this.strokes),
        ...u24(Math.round(this.distance)), ...u16(this.pace500), ...u16(this.power), ...u16(energy), ...u16(0xffff),
        0xff, hr, ...u16(this.elapsed)]);
    }
    // cross-trainer, 24-bit flags: distance (2), steps (3), resistance (7), power (8), energy (10), HR (11), elapsed (13)
    const flags = (1 << 2) | (1 << 3) | (1 << 7) | (1 << 8) | (1 << 10) | (1 << 11) | (1 << 13);
    return Uint8Array.from([...u24(flags), ...u16(Math.round(this.speed * 100)), ...u24(Math.round(this.distance)),
      ...u16(this.cadence), ...u16(this.cadence), ...u16(8), ...u16(this.power), ...u16(energy), ...u16(0xffff), 0xff,
      hr, ...u16(this.elapsed)]);
  }

  /** Fitness Machine Feature (0x2ACC): fitness bits, target bits. @returns {Uint8Array} */
  feature() {
    const bits = (list) => list.reduce((n, b) => n | (1 << b), 0) >>> 0;
    const fitness = this.type === 'treadmill' ? bits([2, 3, 9, 10, 12])
      : this.type === 'rower' ? bits([1, 2, 5, 9, 10, 12, 14]) : bits([1, 2, 6, 7, 9, 10, 12, 14]);
    const target = this.type === 'treadmill' ? bits([0, 1]) : 0;
    return Uint8Array.from([fitness & 0xff, (fitness >>> 8) & 0xff, (fitness >>> 16) & 0xff, 0, target, 0, 0, 0]);
  }

  /**
   * A Control Point write: the indication to answer with, or null for no answer. Request Control, Start, Stop / Pause,
   * Set Target Speed and Inclination (a treadmill's); anything else is "op code not supported".
   * @param {Uint8Array} bytes
   * @returns {Uint8Array}
   */
  control(bytes) {
    const op = bytes[0];
    const answer = (result) => Uint8Array.of(0x80, op, result);
    if (op === 0x00) {
      this.controlled = true;
      return answer(0x01);
    }
    if (!this.controlled) return answer(0x05);   // control not permitted
    if (this.type !== 'treadmill') return answer(0x02);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (op === 0x07) {
      if (this.running) return answer(0x04);   // already running: operation failed
      this.#start();
      return answer(0x01);
    }
    if (op === 0x08) {
      if (!this.running) return answer(0x04);
      this.running = false;
      this.target = 0;
      this.status.push([0x02, bytes[1] === 0x02 ? 0x02 : 0x01]);
      return answer(0x01);
    }
    if (op === 0x02 && bytes.length >= 3) {
      const kmh = dv.getUint16(1, true) / 100;
      if (kmh < SPEED_RANGE.min || kmh > SPEED_RANGE.max) return answer(0x03);
      this.target = round(kmh, SPEED_RANGE.step);
      if (!this.running) this.#start();
      this.status.push([0x05, ...u16(Math.round(this.target * 100))]);
      return answer(0x01);
    }
    if (op === 0x03 && bytes.length >= 3) {
      const pct = dv.getInt16(1, true) / 10;
      if (pct < INCLINE_RANGE.min || pct > INCLINE_RANGE.max) return answer(0x03);
      this.targetIncline = clamp(round(pct, INCLINE_RANGE.step), INCLINE_RANGE.min, INCLINE_RANGE.max);
      this.status.push([0x06, ...u16(Math.round(this.targetIncline * 10) & 0xffff)]);
      return answer(0x01);
    }
    return answer(0x02);
  }
}

// ---- the fake Web Bluetooth ------------------------------------------------------------------------------------------

class DemoCharacteristic extends EventTarget {
  constructor(link, uuid, props, { read = null, write = null } = {}) {
    super();
    this.link = link;
    this.uuid = uuid;
    this.properties = Object.freeze({
      broadcast: false, read: !!props.read, writeWithoutResponse: false, write: !!props.write, notify: !!props.notify,
      indicate: !!props.indicate, authenticatedSignedWrites: false, reliableWrite: false, writableAuxiliaries: false,
    });
    this.value = null;
    this.notifying = false;
    this.onRead = read;
    this.onWrite = write;
  }

  #check() {
    if (!this.link.gatt.connected) {
      return Promise.reject(new DOMException('GATT Server is disconnected. Cannot perform GATT operations.', 'NetworkError'));
    }
    return null;
  }

  readValue() {
    const fail = this.#check();
    if (fail) return fail;
    this.value = new DataView(this.onRead().buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
    return Promise.resolve(this.value);
  }

  writeValueWithResponse(value) {
    const fail = this.#check();
    if (fail) return fail;
    const bytes = new Uint8Array(ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value);
    const reply = this.onWrite?.(bytes);
    if (reply) this.link.later(() => this.push(reply));   // the indication follows the write
    return Promise.resolve();
  }

  writeValue(value) { return this.writeValueWithResponse(value); }

  startNotifications() {
    const fail = this.#check();
    if (fail) return fail;
    this.notifying = true;
    return Promise.resolve(this);
  }

  stopNotifications() {
    this.notifying = false;
    return Promise.resolve(this);
  }

  push(bytes) {
    if (!this.notifying || !this.link.gatt.connected) return;
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

class DemoService {
  constructor(uuid, characteristics) {
    this.uuid = uuid;
    this.isPrimary = true;
    this.list = characteristics;
  }

  getCharacteristics() { return Promise.resolve([...this.list]); }

  getCharacteristic(uuid) {
    const c = this.list.find((x) => x.uuid === uuid);
    return c ? Promise.resolve(c) : Promise.reject(new DOMException('No Characteristics matching UUID found.', 'NotFoundError'));
  }
}

class DemoDevice extends EventTarget {
  constructor(type, timers, random) {
    super();
    this.id = `demo-${type}`;
    this.name = NAMES[type];
    this.machine = new DemoMachine(type, { random });
    this.timers = timers;
    this.ticker = null;
    const device = this;
    this.gatt = {
      device,
      connected: false,
      connect() {
        if (!this.connected) {
          this.connected = true;
          device.start();
        }
        return Promise.resolve(this);
      },
      disconnect() {
        if (!this.connected) return;
        this.connected = false;
        device.stop();
        device.dispatchEvent(new Event('gattserverdisconnected'));
      },
      getPrimaryServices() { return Promise.resolve([...device.services]); },
      getPrimaryService(uuid) {
        const s = device.services.find((x) => x.uuid === uuid);
        return s ? Promise.resolve(s) : Promise.reject(new DOMException('No Services matching UUID found.', 'NotFoundError'));
      },
    };
    const m = this.machine;
    const dataUuid = type === 'treadmill' ? U.TREADMILL : type === 'rower' ? U.ROWER : U.CROSS;
    this.data = new DemoCharacteristic(this, dataUuid, { notify: true });
    this.status = new DemoCharacteristic(this, U.STATUS, { notify: true });
    this.cp = new DemoCharacteristic(this, U.CP, { write: true, indicate: true }, { write: (bytes) => m.control(bytes) });
    const ftms = [
      new DemoCharacteristic(this, U.FEATURE, { read: true }, { read: () => m.feature() }),
      this.data, this.cp, this.status,
    ];
    if (type === 'treadmill') {
      const range = (r, div) => Uint8Array.from([...u16(Math.round(r.min * div)), ...u16(Math.round(r.max * div)),
        ...u16(Math.round(r.step * div))]);
      ftms.push(new DemoCharacteristic(this, U.SPEED_RANGE, { read: true }, { read: () => range(SPEED_RANGE, 100) }),
        new DemoCharacteristic(this, U.INCLINE_RANGE, { read: true }, { read: () => range(INCLINE_RANGE, 10) }));
    }
    this.services = [
      new DemoService(U.FTMS, ftms),
      new DemoService(U.DIS, [
        new DemoCharacteristic(this, U.MANUFACTURER, { read: true }, { read: () => text('Momentum') }),
        new DemoCharacteristic(this, U.MODEL, { read: true }, { read: () => text(NAMES[type]) }),
      ]),
    ];
  }

  later(fn) { this.timers.setTimeout(fn, 20); }

  start() {
    this.machine.reset();
    this.ticker = this.timers.setInterval(() => this.second(), TICK_MS);
  }

  stop() {
    if (this.ticker !== null) this.timers.clearInterval(this.ticker);
    this.ticker = null;
  }

  second() {
    this.machine.step();
    this.data.push(this.machine.frame());
    for (const frame of this.machine.status.splice(0)) this.status.push(frame);
  }

  watchAdvertisements() { return Promise.resolve(); }

  forget() {
    this.gatt.disconnect();
    return Promise.resolve();
  }
}

/**
 * A fake navigator.bluetooth with one demo machine: requestDevice() picks it at once (no chooser).
 * @param {'treadmill'|'rower'|'crosstrainer'} type
 * @param {{ setInterval?: Function, clearInterval?: Function, setTimeout?: Function, random?: () => number }} [opts]
 * @returns {{ requestDevice: Function, getDevices: Function, getAvailability: Function, device: DemoDevice }}
 */
export function demoBluetooth(type, opts = {}) {
  const timers = {
    setInterval: opts.setInterval ?? ((fn, ms) => globalThis.setInterval(fn, ms)),
    clearInterval: opts.clearInterval ?? ((id) => globalThis.clearInterval(id)),
    setTimeout: opts.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms)),
  };
  const device = new DemoDevice(NAMES[type] ? type : 'treadmill', timers, opts.random ?? Math.random);
  return {
    device,
    requestDevice: () => Promise.resolve(device),
    getDevices: () => Promise.resolve([device]),
    getAvailability: () => Promise.resolve(true),
  };
}
