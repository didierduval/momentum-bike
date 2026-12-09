// navigator.bluetooth inside the Android app (ARCHITECTURE §11.2): Web Bluetooth as js/ble/base.js uses it, carried out
// by the app's own Bluetooth (android/app/src/main/java/…/Ble.kt). It behaves like Chrome on Android as
// tests/fakes/fake-bluetooth.mjs models it, so base.js, bike.js and hrm.js run unchanged: one object per device
// (requestDevice() and getDevices() hand back the same one); one tree of service and characteristic objects per
// connection, the older ones answering "no longer exists"; only the services the page asked for (filters and
// optionalServices); 'characteristicvaluechanged' after a read and on each notification; 'gattserverdisconnected' when
// the link drops or the page lets go (then at once); a pending connect cancelled by disconnect() rejects with
// AbortError; 'advertisementreceived' while watched. The app adds what Chrome cannot: devices picked once are
// remembered (getDevices()), so the bike and the strap reconnect without the chooser.

import { nativeError } from './bridge.js';

const SIG_BASE = '-0000-1000-8000-00805f9b34fb';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_WRITE = 512;

/** Chrome's texts (tests/fakes/fake-bluetooth.mjs MSG): js/ble/base.js tells failures apart by them. */
export const MSG = Object.freeze({
  disconnected: 'GATT Server is disconnected. Cannot perform GATT operations. (Re)connect first with `device.gatt.connect`.',
  disconnectedDuringOp: 'GATT Server disconnected while performing a GATT operation.',
  notPermitted: 'GATT operation not permitted.',
  connectAborted: 'The GATT connect attempt was cancelled.',
  characteristicGone: 'GATT Characteristic no longer exists.',
  serviceGone: 'GATT Service no longer exists.',
  watchAborted: 'The Bluetooth operation was cancelled.',
  noServices: 'No Services found in device.',
  noCharacteristics: 'No Characteristics matching UUID found in Service.',
  tooLong: "Value can't exceed 512 bytes.",
});

const domError = (name, message) => nativeError({ name, message });

/**
 * A UUID as Web Bluetooth takes it (a 16/32-bit number or a 128-bit string) in its canonical lowercase form.
 * @param {number|string} u
 * @returns {string}
 */
export function canonicalUuid(u) {
  if (Number.isInteger(u) && u >= 0 && u <= 0xffffffff) return u.toString(16).padStart(8, '0') + SIG_BASE;
  if (typeof u === 'string' && UUID_RE.test(u.toLowerCase())) return u.toLowerCase();
  throw new TypeError(`Invalid Bluetooth UUID: '${u}'. It must be a 128-bit UUID string or a 16/32-bit number.`);
}

function bytesOf(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  throw new TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
}

const dataView = (bytes) => new DataView(Uint8Array.from(bytes ?? []).buffer);

function fire(target, type, extra) {
  const event = new Event(type, { bubbles: true });
  if (extra) Object.assign(event, extra);
  target.dispatchEvent(event);
}

/**
 * The page's requestDevice() options in the app's terms, checked as Chrome checks them.
 * @returns {{ filters: object[], acceptAllDevices: boolean, allowed: string[] }}
 */
export function requestArgs(options) {
  if (!options || typeof options !== 'object') throw new TypeError('requestDevice() needs an options object.');
  const acceptAllDevices = options.acceptAllDevices === true;
  const hasFilters = Array.isArray(options.filters);
  if (acceptAllDevices === hasFilters) {
    throw new TypeError("Either 'filters' should be present or 'acceptAllDevices' should be true, but not both.");
  }
  const allowed = new Set();
  const filters = (options.filters ?? []).map((f) => {
    const services = (f?.services ?? []).map(canonicalUuid);
    services.forEach((s) => allowed.add(s));
    const out = { services };
    if (typeof f?.name === 'string') out.name = f.name;
    if (typeof f?.namePrefix === 'string') out.namePrefix = f.namePrefix;
    if (!services.length && out.name === undefined && out.namePrefix === undefined) {
      throw new TypeError("A filter must restrict the devices in some way.");
    }
    return out;
  });
  if (hasFilters && !filters.length) throw new TypeError("'filters' member must be non-empty to find any devices.");
  for (const s of options.optionalServices ?? []) allowed.add(canonicalUuid(s));
  return { filters, acceptAllDevices, allowed: [...allowed] };
}

class NativeCharacteristic extends EventTarget {
  #server;
  #handle;

  constructor(server, service, { uuid, handle, properties }, gen) {
    super();
    this.#server = server;
    this.#handle = handle;
    this.service = service;
    this.uuid = uuid;
    this.gen = gen;
    const p = properties ?? {};
    this.properties = Object.freeze({
      broadcast: p.broadcast === true, read: p.read === true, writeWithoutResponse: p.writeWithoutResponse === true,
      write: p.write === true, notify: p.notify === true, indicate: p.indicate === true,
      authenticatedSignedWrites: p.authenticatedSignedWrites === true, reliableWrite: p.reliableWrite === true,
      writableAuxiliaries: p.writableAuxiliaries === true,
    });
    this.value = null;
  }

  readValue() {
    if (!this.properties.read) return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    return this.#server._op(this, 'ble.read', { handle: this.#handle }).then((r) => {
      this.value = dataView(r?.bytes);
      fire(this, 'characteristicvaluechanged');   // Chrome fires it for reads too
      return this.value;
    });
  }

  writeValueWithResponse(value) { return this.#write(value, true); }

  writeValueWithoutResponse(value) { return this.#write(value, false); }

  writeValue(value) { return this.#write(value, !this.properties.writeWithoutResponse); }

  startNotifications() {
    if (!this.properties.notify && !this.properties.indicate) {
      return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    }
    return this.#server._op(this, 'ble.notify', { handle: this.#handle, on: true }).then(() => this);
  }

  stopNotifications() {
    return this.#server._op(this, 'ble.notify', { handle: this.#handle, on: false }).then(() => this);
  }

  /** A notification or indication from the device. */
  _changed(bytes) {
    this.value = dataView(bytes);
    fire(this, 'characteristicvaluechanged');
  }

  #write(value, withResponse) {
    let bytes;
    try {
      bytes = bytesOf(value);
    } catch (err) {
      return Promise.reject(err);
    }
    if (withResponse ? !this.properties.write : !this.properties.writeWithoutResponse) {
      return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    }
    if (bytes.length > MAX_WRITE) return Promise.reject(domError('InvalidModificationError', MSG.tooLong));
    return this.#server._op(this, 'ble.write', { handle: this.#handle, bytes: Array.from(bytes), withResponse })
      .then(() => undefined);
  }
}

class NativeService {
  #server;

  constructor(server, uuid, gen) {
    this.#server = server;
    this.uuid = uuid;
    this.isPrimary = true;
    this.gen = gen;
    this.characteristics = [];
  }

  get device() { return this.#server.device; }

  getCharacteristic(uuid) { return this.#find(uuid, true); }

  getCharacteristics(uuid) { return this.#find(uuid, false); }

  #find(uuid, single) {
    try {
      this.#server._alive(this, MSG.serviceGone);
      const wanted = uuid === undefined ? null : canonicalUuid(uuid);
      const list = this.characteristics.filter((c) => !wanted || c.uuid === wanted);
      if (!list.length) throw domError('NotFoundError', MSG.noCharacteristics);
      return Promise.resolve(single ? list[0] : list.slice());
    } catch (err) {
      return Promise.reject(err);
    }
  }
}

class NativeGattServer {
  #bridge;
  #device;
  #connected = false;
  #pending = null;   // { promise, reject } of the connect in progress
  #gen = 0;
  #services = [];
  #chars = new Map();   // handle → NativeCharacteristic of this connection
  #inflight = new Set();   // reject functions of the operations waiting for the app

  constructor(bridge, device) {
    this.#bridge = bridge;
    this.#device = device;
  }

  get device() { return this.#device; }

  /** What the page sees: false from the moment 'gattserverdisconnected' fires. */
  get connected() { return this.#connected; }

  connect() {
    if (this.#connected) return Promise.resolve(this);
    if (this.#pending) return this.#pending.promise;   // Android: one attempt at a time, both settle with it
    const attempt = { promise: null, reject: null };
    attempt.promise = new Promise((resolve, reject) => {
      attempt.reject = reject;
      this.#bridge.call('ble.connect', { id: this.#device.id }).then((tree) => {
        if (this.#pending !== attempt) return;   // cancelled by disconnect(): already rejected
        this.#pending = null;
        this.#build(tree);
        this.#connected = true;
        resolve(this);
      }, (err) => {
        if (this.#pending !== attempt) return;
        this.#pending = null;
        reject(err);
      });
    });
    this.#pending = attempt;
    return attempt.promise;
  }

  disconnect() {
    const attempt = this.#pending;
    const wasConnected = this.#connected;
    if (!attempt && !wasConnected) return;
    this.#pending = null;
    attempt?.reject(domError('AbortError', MSG.connectAborted));   // no event: it never connected
    this.#bridge.call('ble.disconnect', { id: this.#device.id }).catch(() => {});
    this.#down();
    if (wasConnected) fire(this.#device, 'gattserverdisconnected');
  }

  getPrimaryService(uuid) { return this.#find(uuid, true); }

  getPrimaryServices(uuid) { return this.#find(uuid, false); }

  /** The app reports the link gone (out of range, the bike asleep, Bluetooth turned off). */
  _dropped() {
    if (!this.#connected) return;
    this.#down();
    fire(this.#device, 'gattserverdisconnected');
  }

  _value(handle, bytes) {
    if (this.#connected) this.#chars.get(handle)?._changed(bytes);
  }

  /** Throws the error Chrome gives for `attr` when its connection is over. */
  _alive(attr, goneMessage) {
    if (!this.#connected) throw domError('NetworkError', MSG.disconnected);
    if (attr.gen !== this.#gen) throw domError('InvalidStateError', goneMessage);
  }

  /** One GATT operation through the app; the link going down fails it at once. */
  _op(characteristic, op, args) {
    try {
      this._alive(characteristic, MSG.characteristicGone);
    } catch (err) {
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      this.#inflight.add(reject);
      this.#bridge.call(op, { id: this.#device.id, ...args }).then((result) => {
        if (this.#inflight.delete(reject)) resolve(result);
      }, (err) => {
        if (this.#inflight.delete(reject)) reject(err);
      });
    });
  }

  #down() {
    this.#connected = false;
    this.#gen += 1;
    this.#chars.clear();
    const waiting = [...this.#inflight];
    this.#inflight.clear();
    for (const reject of waiting) reject(domError('NetworkError', MSG.disconnectedDuringOp));
  }

  #build(tree) {
    this.#gen += 1;
    const allowed = this.#device._allowed;
    this.#chars.clear();
    this.#services = [];
    for (const s of tree?.services ?? []) {
      let uuid;
      try {
        uuid = canonicalUuid(s.uuid);
      } catch {
        continue;
      }
      if (allowed.size && !allowed.has(uuid)) continue;   // Chrome: only what requestDevice() asked for
      const service = new NativeService(this, uuid, this.#gen);
      for (const c of s.characteristics ?? []) {
        let cuuid;
        try {
          cuuid = canonicalUuid(c.uuid);
        } catch {
          continue;
        }
        const characteristic = new NativeCharacteristic(this, service, { ...c, uuid: cuuid }, this.#gen);
        service.characteristics.push(characteristic);
        this.#chars.set(c.handle, characteristic);
      }
      this.#services.push(service);
    }
  }

  #find(uuid, single) {
    try {
      if (!this.#connected) throw domError('NetworkError', MSG.disconnected);
      const wanted = uuid === undefined ? null : canonicalUuid(uuid);
      const list = this.#services.filter((s) => !wanted || s.uuid === wanted);
      if (!list.length) {
        throw domError('NotFoundError', wanted ? `No Services matching UUID ${wanted} found in Device.` : MSG.noServices);
      }
      return Promise.resolve(single ? list[0] : list.slice());
    } catch (err) {
      return Promise.reject(err);
    }
  }
}

class NativeDevice extends EventTarget {
  #bridge;
  #registry;
  #name;
  #watch = null;   // token of the current watchAdvertisements()

  constructor(bridge, registry, id, name) {
    super();
    this.#bridge = bridge;
    this.#registry = registry;
    this.#name = name;
    this.id = id;
    this._allowed = new Set();
    this.gatt = new NativeGattServer(bridge, this);
    this.watchingAdvertisements = false;
  }

  get name() { return this.#name; }

  _update({ name, allowed }) {
    if (typeof name === 'string' && name) this.#name = name;
    if (Array.isArray(allowed)) {
      for (const s of allowed) {
        try {
          this._allowed.add(canonicalUuid(s));
        } catch { /* not a UUID */ }
      }
    }
  }

  /** Watch for the device's advertising (is the bike awake?) until the signal aborts; the app scans for it. */
  watchAdvertisements({ signal } = {}) {
    if (signal?.aborted) return Promise.reject(domError('AbortError', MSG.watchAborted));
    const token = {};
    this.#watch = token;
    signal?.addEventListener('abort', () => {
      if (this.#watch !== token) return;
      this.#watch = null;
      this.watchingAdvertisements = false;
      this.#bridge.call('ble.unwatch', { id: this.id }).catch(() => {});
    }, { once: true });
    return this.#bridge.call('ble.watch', { id: this.id }).then(() => {
      if (signal?.aborted) throw domError('AbortError', MSG.watchAborted);
      if (this.#watch === token) this.watchingAdvertisements = true;
    });
  }

  /** Let go of the device for good: the app forgets it (getDevices() no longer lists it; a new pick is a new object). */
  forget() {
    this.gatt.disconnect();
    this.#registry.delete(this.id);
    return this.#bridge.call('ble.forget', { id: this.id }).then(() => undefined);
  }

  /** The app heard the device advertise (it stops scanning after that). */
  _advert({ rssi }) {
    if (!this.watchingAdvertisements) return;
    this.watchingAdvertisements = false;
    this.#watch = null;
    fire(this, 'advertisementreceived', { device: this, name: this.#name, rssi: Number.isFinite(rssi) ? rssi : null, uuids: [] });
  }
}

/**
 * navigator.bluetooth for the app's page.
 * @param {{ call: Function, on: Function }} bridge js/native/bridge.js
 * @returns {EventTarget & { requestDevice: Function, getDevices: Function, getAvailability: Function }}
 */
export function createNativeBluetooth(bridge) {
  const devices = new Map();
  const deviceOf = (entry) => {
    let device = devices.get(entry.id);
    if (!device) {
      device = new NativeDevice(bridge, devices, entry.id, typeof entry.name === 'string' ? entry.name : null);
      devices.set(entry.id, device);
    }
    device._update(entry);
    return device;
  };
  bridge.on('ble.value', (m) => devices.get(m.id)?.gatt._value(m.handle, m.bytes));
  bridge.on('ble.disconnected', (m) => devices.get(m.id)?.gatt._dropped());
  bridge.on('ble.advert', (m) => devices.get(m.id)?._advert(m));

  const bluetooth = new EventTarget();
  Object.assign(bluetooth, {
    requestDevice(options) {
      let args;
      try {
        args = requestArgs(options);
      } catch (err) {
        return Promise.reject(err);
      }
      return bridge.call('ble.requestDevice', args).then(deviceOf);
    },
    getDevices() {
      return bridge.call('ble.getDevices').then((list) => (Array.isArray(list) ? list : []).map(deviceOf));
    },
    getAvailability() { return Promise.resolve(true); },
  });
  return bluetooth;
}
