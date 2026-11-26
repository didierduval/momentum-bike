// Faithful fake of Web Bluetooth as Chrome on Android implements it (tests only): user activation,
// requestDevice() checks, filters and per-device service grants, GATT connect/disconnect with handle
// invalidation, Android's one-outstanding-op rule, latencies (connect, discovery, per operation),
// remote drops whose failed operation and 'gattserverdisconnected' event arrive in either order,
// hung / failing ops, sleep, getDevices()/watchAdvertisements(). FakeClock: async fake timers.
// UUIDs are independent of js/ble/uuids.js on purpose, so a wrong constant there is not masked.

const SIG_BASE = '-0000-1000-8000-00805f9b34fb';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 16/32-bit SIG alias to the canonical 128-bit string. */
export const sig = (n) => n.toString(16).padStart(8, '0') + SIG_BASE;

/** UUIDs used by the profiles below (independent of js/ble/uuids.js). */
export const U = Object.freeze({
  FTMS: sig(0x1826), CPS: sig(0x1818), CSC: sig(0x1816), HRS: sig(0x180d), DIS: sig(0x180a),
  BATTERY: sig(0x180f), FITSHOW: sig(0xfff0),
  IBD: sig(0x2ad2), CTD: sig(0x2ace), FEATURE: sig(0x2acc), TRAINING: sig(0x2ad3), SPEED_RANGE: sig(0x2ad4),
  RES_RANGE: sig(0x2ad6), POWER_RANGE: sig(0x2ad8), CP: sig(0x2ad9), STATUS: sig(0x2ada),
  HR: sig(0x2a37), BODY_LOCATION: sig(0x2a38), BATTERY_LEVEL: sig(0x2a19),
  MANUFACTURER: sig(0x2a29), MODEL: sig(0x2a24), FIRMWARE: sig(0x2a26), SERIAL: sig(0x2a25),
  FFF1: sig(0xfff1), FFF2: sig(0xfff2), CP_MEASUREMENT: sig(0x2a63), CP_FEATURE: sig(0x2a65),
  CSC_MEASUREMENT: sig(0x2a5b), CSC_FEATURE: sig(0x2a5c),
});

// Chromium bluetooth_blocklist.cc defaults
const BLOCKED_SERVICES = new Set([
  sig(0x1812), '00001530-1212-efde-1523-785feabcd123', 'f000ffc0-0451-4000-b000-000000000000',
  sig(0x00060000), sig(0xfff9), sig(0xfffd), sig(0xfde2),
]);
const BLOCKED_CHARACTERISTICS = new Set([sig(0x2a03), sig(0x2a25)]);
const PROPERTY_KEYS = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate',
  'authenticatedSignedWrites', 'reliableWrite', 'writableAuxiliaries'];

export const MSG = Object.freeze({
  disconnected: 'GATT Server is disconnected. Cannot perform GATT operations. (Re)connect first with `device.gatt.connect`.',
  disconnectedDuringOp: 'GATT Server disconnected while performing a GATT operation.',
  noGesture: 'Must be handling a user gesture to show a permission request.',
  inProgress: 'GATT operation already in progress.',
  unknown: 'GATT operation failed for unknown reason.',
  notPermitted: 'GATT operation not permitted.',
  cancelled: 'User cancelled the requestDevice() chooser.',
  connectFailed: 'Connection Error: Connection attempt failed.',
  connectAborted: 'The GATT connect attempt was cancelled.',
  noLongerExists: 'GATT Characteristic no longer exists.',
});

const domError = (name, message) => new DOMException(message, name);

/** '64 02 da' -> Uint8Array */
export function hexBytes(text) {
  return Uint8Array.from(String(text).trim().split(/\s+/).filter(Boolean), (x) => parseInt(x, 16));
}

/** Uint8Array / DataView / array -> '64 02 da' */
export function hexOf(bytes) {
  const u8 = bytes instanceof DataView ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Uint8Array.from(bytes);
  return Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

/** Test-side value (hex string, array, typed array, DataView) -> fresh Uint8Array. */
function toBytes(value) {
  if (typeof value === 'string') return hexBytes(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  return new Uint8Array(0);
}

/** Page-side BufferSource check (Chrome throws TypeError for anything else). */
function bufferSource(value) {
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return toBytes(value);
  throw new TypeError("Failed to execute 'writeValue' on 'BluetoothRemoteGATTCharacteristic': The provided value is not of type '(ArrayBuffer or ArrayBufferView)'.");
}

/** Blink's UUID rules: number alias or lower-case 128-bit string; '0x1826' and upper case throw. */
function toUuid(value, kind = 'Service') {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff) return sig(value);
  if (typeof value === 'string' && UUID_RE.test(value)) return value;
  throw new TypeError(`Invalid ${kind} name: '${value}'. It must be a valid UUID alias (e.g. 0x1234), `
    + "UUID (lowercase hex characters e.g. '00001234-0000-1000-8000-00805f9b34fb'), or recognized standard name.");
}

/**
 * Async fake timers. tick(ms) runs every timer due within ms in time order (moving now() to each)
 * and drains promise jobs before and after every callback, so async code settles like in a browser.
 */
export class FakeClock {
  t;
  #seq = 0;
  #timers = new Map();

  constructor(start = 1_764_000_000_000) {
    this.t = start;
  }

  now = () => this.t;
  setTimeout = (fn, ms = 0) => this.#add(fn, ms, false);
  setInterval = (fn, ms = 0) => this.#add(fn, ms, true);
  clearTimeout = (id) => { this.#timers.delete(id); };
  clearInterval = (id) => { this.#timers.delete(id); };

  /** Number of pending timers. */
  get pending() { return this.#timers.size; }

  /** Drain promise jobs (several macrotask turns). */
  async flush() {
    for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
  }

  /** Advance fake time by ms, firing due timers. @param {number} [ms] */
  async tick(ms = 0) {
    const end = this.t + ms;
    await this.flush();
    for (;;) {
      let nextId = null;
      let next = null;
      for (const [id, timer] of this.#timers) {
        if (timer.at <= end && (!next || timer.at < next.at)) { nextId = id; next = timer; }
      }
      if (!next) break;
      const at = next.at;
      if (next.repeat) next.at += next.ms;
      else this.#timers.delete(nextId);
      if (at > this.t) this.t = at;
      next.fn();
      await this.flush();
    }
    this.t = end;
    await this.flush();
  }

  #add(fn, ms, repeat) {
    const id = ++this.#seq;
    const delay = Math.max(repeat ? 1 : 0, Number(ms) || 0);
    this.#timers.set(id, { fn, at: this.t + delay, ms: delay, repeat });
    return id;
  }
}

/** EventTarget that counts listeners per type, so tests can prove nothing leaks. */
export class CountingTarget extends EventTarget {
  #listeners = new Map();

  addEventListener(type, listener, options) {
    if (listener) {
      if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
      this.#listeners.get(type).add(listener);
    }
    super.addEventListener(type, listener, options);
  }

  removeEventListener(type, listener, options) {
    this.#listeners.get(type)?.delete(listener);
    super.removeEventListener(type, listener, options);
  }

  /** @param {string} type @returns {number} */
  listenerCount(type) {
    return this.#listeners.get(type)?.size ?? 0;
  }
}

// ------------------------------------------------------------------ page-side GATT objects

class FakeGattServer {
  #device;
  #p;

  constructor(device, peripheral) {
    this.#device = device;
    this.#p = peripheral;
  }

  get device() { return this.#device; }
  /** What the page sees: flips to false together with 'gattserverdisconnected', like Blink. */
  get connected() { return this.#p.pageConnected; }
  connect() { return this.#p.connect(); }
  disconnect() { this.#p.pageDisconnect(); }
  getPrimaryService(uuid) { return this.#p.getServices(uuid, true); }
  getPrimaryServices(uuid) { return this.#p.getServices(uuid, false); }
}

class FakeRemoteService {
  #p;

  constructor(peripheral, uuid, gen) {
    this.#p = peripheral;
    this.uuid = uuid;
    this.isPrimary = true;
    this.gen = gen;
  }

  get device() { return this.#p.device; }
  getCharacteristic(uuid) { return this.#p.getCharacteristics(this, uuid, true); }
  getCharacteristics(uuid) { return this.#p.getCharacteristics(this, uuid, false); }
}

class FakeRemoteCharacteristic extends CountingTarget {
  #p;
  #model;

  constructor(peripheral, service, model, gen) {
    super();
    this.#p = peripheral;
    this.#model = model;
    this.service = service;
    this.uuid = model.uuid;
    this.gen = gen;
    this.properties = Object.freeze({ ...model.props });
    this.value = null;
  }

  readValue() {
    if (!this.properties.read) return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    return this.#p.op(this, 'read', () => {
      const bytes = toBytes(this.#model.onRead ? this.#model.onRead() : this.#model.value);
      const dv = new DataView(bytes.buffer);
      this.value = dv;
      this.dispatchEvent(new Event('characteristicvaluechanged')); // Blink fires it for reads too
      return dv;
    });
  }

  writeValueWithResponse(value) {
    return this.#write(value, true);
  }

  writeValueWithoutResponse(value) {
    return this.#write(value, false);
  }

  writeValue(value) {
    return this.#write(value, !this.properties.writeWithoutResponse); // Android prefers no-response
  }

  startNotifications() {
    if (!this.properties.notify && !this.properties.indicate) {
      return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    }
    return this.#p.op(this, 'subscribe', () => {
      // Chrome dispatches values that arrive during the CCCD write right after it: a page that adds
      // its listener only once startNotifications() resolved loses them (research webbt §4.3).
      if (this.listenerCount('characteristicvaluechanged') === 0) this.#p.stats.subscribeWithoutListener++;
      this.#model.subscribed = true;
      return this;
    });
  }

  stopNotifications() {
    return this.#p.op(this, 'subscribe', () => {
      this.#model.subscribed = false;
      return this;
    });
  }

  #write(value, withResponse) {
    let bytes;
    try {
      bytes = bufferSource(value);
    } catch (err) {
      return Promise.reject(err);
    }
    if (withResponse ? !this.properties.write : !this.properties.writeWithoutResponse) {
      return Promise.reject(domError('NotSupportedError', MSG.notPermitted));
    }
    if (bytes.length > 512) return Promise.reject(domError('InvalidModificationError', "Value can't exceed 512 bytes."));
    return this.#p.op(this, 'write', () => {
      this.#p.writes.push({ uuid: this.uuid, hex: hexOf(bytes), withResponse, at: this.#p.clock.now() });
      if (this.#model.onWrite) this.#model.onWrite(bytes, this.#p.writeContext());
    });
  }
}

class FakeBluetoothDevice extends CountingTarget {
  #p;

  constructor(peripheral, id, { watchAdvertisements = false } = {}) {
    super();
    this.#p = peripheral;
    this.id = id;
    this.gatt = new FakeGattServer(this, peripheral);
    this.watchingAdvertisements = false;
    if (watchAdvertisements) this.watchAdvertisements = (opts) => this.#watch(opts);
  }

  get name() { return this.#p.name; }

  #watch({ signal } = {}) {
    if (signal?.aborted) return Promise.reject(domError('AbortError', 'The Bluetooth operation was cancelled.'));
    this.watchingAdvertisements = true;
    this.#p.watchers.add(this);
    signal?.addEventListener('abort', () => {
      this.watchingAdvertisements = false;
      this.#p.watchers.delete(this);
    }, { once: true });
    this.#p.scheduleAdvertisement(this);
    return Promise.resolve();
  }
}

// ------------------------------------------------------------------ the physical peripheral

/**
 * Test-side model of one BLE peripheral. Control it with notify(), drop(), sleep(), wake(),
 * hang(), fail(), setValue(), connectError; inspect writes, writesTo(), isSubscribed(), stats,
 * pageCharacteristics.
 * Latencies (spec or property): connectLatencyMs, discoveryLatencyMs (getPrimaryServices /
 * getCharacteristics), opLatencyMs (read / write / CCCD), per characteristic `latencyMs`. With the
 * default 0 everything settles on promise jobs, so timer-driven operations can never overlap: use
 * realistic values (tests/ble-robustness.test.mjs) to prove serialization.
 */
export class FakePeripheral {
  constructor(bluetooth, spec, id) {
    this.bt = bluetooth;
    this.clock = bluetooth.clock;
    this.name = spec.name ?? null;
    this.advertisedServices = (spec.advertisedServices ?? []).map((u) => toUuid(u));
    this.services = new Map(); // service uuid -> Map(char uuid -> model)
    for (const [suuid, chars] of Object.entries(spec.services ?? {})) {
      const map = new Map();
      for (const [cuuid, c] of Object.entries(chars)) {
        const props = Object.fromEntries(PROPERTY_KEYS.map((k) => [k, (c.props ?? []).includes(k)]));
        const value = c.text !== undefined ? new TextEncoder().encode(c.text) : toBytes(c.value ?? []);
        map.set(cuuid, {
          uuid: cuuid, props, value, subscribed: false, onRead: c.onRead, onWrite: c.onWrite, latencyMs: c.latencyMs,
        });
      }
      this.services.set(suuid, map);
    }
    this.awake = spec.awake ?? true;
    this.connected = false; // the radio link (device side)
    this.pageConnected = false; // device.gatt.connected as the page sees it
    this.linkToken = 0; // one per successful connection: a late drop event never hits a newer link
    this.gen = 0; // connection generation: page objects of older generations are dead
    this.pendingConnect = null;
    this.pendingOp = null;
    this.pendingDiscoveries = new Set(); // { reject, timer } of in-flight getPrimaryServices/getCharacteristics
    this.sleepConnect = spec.sleepConnect ?? 'fail'; // while asleep: 'fail' after connectFailMs, or 'hang'
    this.connectFailMs = spec.connectFailMs ?? 30000; // Android gives up after ~30 s (status 133)
    // { name, message }: every connect() rejects with it at once (e.g. the adapter is switched off)
    this.connectError = spec.connectError ?? null;
    this.connectLatencyMs = spec.connectLatencyMs ?? 0; // real: ~0.5-2 s (connect + MTU + discovery)
    this.discoveryLatencyMs = spec.discoveryLatencyMs ?? 0; // getPrimaryServices / getCharacteristics
    this.opLatencyMs = spec.opLatencyMs ?? 0; // 0: settles on a promise job
    this.hangs = new Map(); // `${uuid}:${kind}` -> remaining count
    this.failures = new Map(); // `${uuid}:${kind}` -> { left, name, message }
    this.writes = [];
    this.watchers = new Set();
    this.pageCharacteristics = []; // every page-side characteristic object ever created
    this.stats = { connectAttempts: [], concurrencyErrors: 0, ops: 0, subscribeWithoutListener: 0 };
    this.#page = { gen: -1, services: new Map(), chars: new Map() };
    this.device = new FakeBluetoothDevice(this, id, { watchAdvertisements: bluetooth.options.watchAdvertisements });
  }

  #page;

  /** Advertising = awake and not connected (a connected peripheral stops advertising). */
  get advertising() { return this.awake && !this.connected; }

  /** @param {string} uuid @returns {boolean} the page enabled notifications/indications (this link) */
  isSubscribed(uuid) { return !!this.#model(uuid)?.subscribed; }

  /** Hex strings written to one characteristic, in order. */
  writesTo(uuid) { return this.writes.filter((w) => w.uuid === uuid).map((w) => w.hex); }

  /** Replace a readable value. */
  setValue(uuid, value) { const m = this.#model(uuid); if (m) m.value = toBytes(value); }

  /**
   * Make operations hang (never settle until the link goes down).
   * @param {string} uuid @param {'read'|'write'|'subscribe'|'any'} [kind] @param {number} [times]
   */
  hang(uuid, kind = 'any', times = Infinity) { this.hangs.set(`${uuid}:${kind}`, times); }

  /**
   * Make operations fail with an ordinary GATT error while the link stays up (default: Android's
   * NotSupportedError "GATT operation failed for unknown reason").
   * @param {string} uuid @param {'read'|'write'|'subscribe'|'any'} [kind]
   * @param {{ times?: number, name?: string, message?: string }} [opts]
   */
  fail(uuid, kind = 'any', { times = 1, name = 'NotSupportedError', message = MSG.unknown } = {}) {
    this.failures.set(`${uuid}:${kind}`, { left: times, name, message });
  }

  /** Push a notification/indication; returns false when the page would not receive it. */
  notify(uuid, value) {
    const model = this.#model(uuid);
    if (!model || !this.connected || !model.subscribed) return false;
    const target = this.#page.gen === this.gen ? this.#page.chars.get(uuid) : null;
    if (!target) return false;
    const bytes = toBytes(value);
    target.value = new DataView(bytes.buffer);
    target.dispatchEvent(new Event('characteristicvaluechanged'));
    return true;
  }

  /**
   * Remote link loss (console asleep, out of range). The radio link is gone at once (new operations
   * fail with NetworkError), but the page learns it later: the in-flight operation's failure and the
   * 'gattserverdisconnected' event (with gatt.connected turning false) reach the renderer as separate
   * tasks, in either order. order 'ops-first' (default): the operation fails first, the event comes
   * on the next timer turn; 'event-first': event first, then the operation fails.
   * @param {{ order?: 'ops-first'|'event-first' }} [opts]
   * @returns {boolean} false when not connected
   */
  drop({ order = 'ops-first' } = {}) {
    if (!this.connected) return false;
    const token = this.linkToken;
    const failInFlight = this.#linkDown({ rejectNow: order !== 'event-first' });
    this.clock.setTimeout(() => {
      if (this.linkToken === token && this.pageConnected) {
        this.pageConnected = false;
        this.device.dispatchEvent(new Event('gattserverdisconnected', { bubbles: true }));
      }
      if (failInFlight) this.clock.setTimeout(failInFlight, 0);
    }, 0);
    return true;
  }

  /** Console sleeps: link dropped, no advertising, connects fail or hang. */
  sleep() {
    this.awake = false;
    this.drop();
  }

  /** Console wakes up: advertising again (watchers get an advertisement). */
  wake() {
    this.awake = true;
    for (const device of this.watchers) this.scheduleAdvertisement(device);
  }

  scheduleAdvertisement(device) {
    this.clock.setTimeout(() => {
      if (!device.watchingAdvertisements || !this.advertising) return;
      const event = new Event('advertisementreceived');
      Object.assign(event, { device, name: this.name, rssi: -60, uuids: [...this.advertisedServices] });
      device.dispatchEvent(event);
    }, 100);
  }

  /**
   * Context handed to onWrite handlers: deferred notifications, like a real peripheral answer.
   * notifyAfter(ms, …) models a server that indicates only once the procedure is done.
   */
  writeContext() {
    return {
      peripheral: this,
      isSubscribed: (uuid) => this.isSubscribed(uuid),
      notify: (uuid, value) => queueMicrotask(() => this.notify(uuid, value)),
      notifyAfter: (ms, uuid, value) => this.clock.setTimeout(() => this.notify(uuid, value), ms),
    };
  }

  // --- page-facing implementation ---

  connect() {
    this.stats.connectAttempts.push(this.clock.now());
    if (this.connectError) return Promise.reject(domError(this.connectError.name, this.connectError.message));
    if (this.connected && this.pageConnected) return Promise.resolve(this.device.gatt);
    if (this.pendingConnect) return this.pendingConnect.promise; // Android: queued, settles with the first
    const pc = { promise: null, resolve: null, reject: null, timer: null };
    pc.promise = new Promise((resolve, reject) => { pc.resolve = resolve; pc.reject = reject; });
    this.pendingConnect = pc;
    if (!this.awake) {
      if (this.sleepConnect === 'fail') {
        pc.timer = this.#later(() => this.#settleConnect(pc, domError('NetworkError', MSG.connectFailed)), this.connectFailMs);
      }
    } else {
      pc.timer = this.#later(() => this.#settleConnect(pc, null), this.connectLatencyMs);
    }
    return pc.promise;
  }

  pageDisconnect() {
    const pc = this.pendingConnect;
    if (pc) {
      this.pendingConnect = null;
      if (pc.timer !== null) this.clock.clearTimeout(pc.timer);
      pc.reject(domError('AbortError', MSG.connectAborted)); // no event: it never connected
    }
    if (this.connected) this.#linkDown();
    if (!this.pageConnected) return;
    // Blink: connected was still true for the page (even after a not yet reported remote drop), so
    // disconnect() fires the event synchronously; the late browser-side report is then ignored.
    this.pageConnected = false;
    this.device.dispatchEvent(new Event('gattserverdisconnected', { bubbles: true }));
  }

  getServices(uuid, single) {
    try {
      if (!this.connected) throw domError('NetworkError', MSG.disconnected);
      const allowed = this.bt.allowedServices(this.device);
      let wanted = null;
      if (uuid !== undefined) {
        wanted = toUuid(uuid);
        if (BLOCKED_SERVICES.has(wanted)) throw domError('SecurityError', 'getPrimaryService(s) called with blocklisted UUID. https://goo.gl/4NeimX');
        if (!allowed.has(wanted)) {
          throw domError('SecurityError', "Origin is not allowed to access the service. Tip: Add the service UUID to 'optionalServices' in requestDevice() options. https://goo.gl/HxfxSQ");
        }
      } else if (!allowed.size) {
        throw domError('SecurityError', "Origin is not allowed to access any service. Tip: Add the service UUID to 'optionalServices' in requestDevice() options. https://goo.gl/HxfxSQ");
      }
      const list = [...this.services.keys()]
        .filter((s) => allowed.has(s) && !BLOCKED_SERVICES.has(s) && (!wanted || s === wanted))
        .map((s) => this.#serviceObject(s));
      if (!list.length) throw domError('NotFoundError', wanted ? `No Services matching UUID ${wanted} found in Device.` : 'No Services found in device.');
      return this.#deferred(() => (single ? list[0] : list));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  getCharacteristics(service, uuid, single) {
    try {
      this.#checkAlive(service);
      let wanted = null;
      if (uuid !== undefined) {
        wanted = toUuid(uuid, 'Characteristic');
        if (BLOCKED_CHARACTERISTICS.has(wanted)) throw domError('SecurityError', 'getCharacteristic(s) called with blocklisted UUID. https://goo.gl/4NeimX');
      }
      const models = [...this.services.get(service.uuid).values()]
        .filter((m) => !BLOCKED_CHARACTERISTICS.has(m.uuid) && (!wanted || m.uuid === wanted));
      if (!models.length) throw domError('NotFoundError', 'No Characteristics matching UUID found in Service.');
      const list = models.map((m) => this.#charObject(service, m));
      return this.#deferred(() => (single ? list[0] : list));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  /** Android allows ONE outstanding GATT operation per connection (Chrome does not queue). */
  op(target, kind, run) {
    this.stats.ops++;
    try {
      this.#checkAlive(target);
    } catch (err) {
      return Promise.reject(err);
    }
    if (this.pendingOp) {
      this.stats.concurrencyErrors++;
      return Promise.reject(this.pendingOp.target === target
        ? domError('NetworkError', MSG.inProgress) : domError('NotSupportedError', MSG.unknown));
    }
    return new Promise((resolve, reject) => {
      const op = { target, kind, reject, timer: null };
      this.pendingOp = op;
      if (this.#consumeHang(target.uuid, kind)) return; // settles only when the link goes down
      const failure = this.#consume(this.failures, target.uuid, kind);
      op.timer = this.#later(() => {
        if (this.pendingOp !== op) return;
        this.pendingOp = null;
        if (failure) {
          reject(domError(failure.name, failure.message));
          return;
        }
        try {
          resolve(run());
        } catch (err) {
          reject(err);
        }
      }, this.#model(target.uuid)?.latencyMs ?? this.opLatencyMs);
    });
  }

  #checkAlive(attr) {
    if (attr.gen !== this.gen) {
      throw this.connected ? domError('InvalidStateError', MSG.noLongerExists) : domError('NetworkError', MSG.disconnected);
    }
    if (!this.connected) throw domError('NetworkError', MSG.disconnected);
  }

  #consumeHang(uuid, kind) {
    for (const key of [`${uuid}:${kind}`, `${uuid}:any`]) {
      const left = this.hangs.get(key);
      if (!left) continue;
      if (left !== Infinity) this.hangs.set(key, left - 1);
      return true;
    }
    return false;
  }

  /** Take one entry of a { left } countdown map. @returns {object|null} */
  #consume(map, uuid, kind) {
    for (const key of [`${uuid}:${kind}`, `${uuid}:any`]) {
      const entry = map.get(key);
      if (!entry || !entry.left) continue;
      entry.left--;
      return entry;
    }
    return null;
  }

  #settleConnect(pc, error) {
    if (this.pendingConnect !== pc) return;
    this.pendingConnect = null;
    if (error || !this.awake) {
      pc.reject(error || domError('NetworkError', MSG.connectFailed));
      return;
    }
    this.connected = true;
    this.pageConnected = true;
    this.linkToken++;
    this.gen++;
    for (const chars of this.services.values()) for (const m of chars.values()) m.subscribed = false;
    pc.resolve(this.device.gatt);
  }

  /**
   * Radio link down: the in-flight operation and discoveries fail now (rejectNow) or later.
   * @returns {(() => void)|null} the function failing them when not done here
   */
  #linkDown({ rejectNow = true } = {}) {
    this.connected = false;
    this.gen++;
    for (const chars of this.services.values()) for (const m of chars.values()) m.subscribed = false;
    const rejects = [];
    const op = this.pendingOp;
    this.pendingOp = null;
    if (op) {
      if (op.timer !== null) this.clock.clearTimeout(op.timer);
      rejects.push(op.reject);
    }
    for (const d of this.pendingDiscoveries) {
      if (d.timer !== null) this.clock.clearTimeout(d.timer);
      rejects.push(d.reject);
    }
    this.pendingDiscoveries.clear();
    const fail = () => { for (const reject of rejects) reject(domError('NetworkError', MSG.disconnectedDuringOp)); };
    if (rejectNow) {
      fail();
      return null;
    }
    return rejects.length ? fail : null;
  }

  #model(uuid) {
    for (const chars of this.services.values()) if (chars.has(uuid)) return chars.get(uuid);
    return null;
  }

  #pageCache() {
    if (this.#page.gen !== this.gen) this.#page = { gen: this.gen, services: new Map(), chars: new Map() };
    return this.#page;
  }

  #serviceObject(uuid) {
    const page = this.#pageCache();
    if (!page.services.has(uuid)) page.services.set(uuid, new FakeRemoteService(this, uuid, this.gen));
    return page.services.get(uuid);
  }

  #charObject(service, model) {
    const page = this.#pageCache();
    if (!page.chars.has(model.uuid)) {
      const c = new FakeRemoteCharacteristic(this, service, model, this.gen);
      page.chars.set(model.uuid, c);
      this.pageCharacteristics.push(c);
    }
    return page.chars.get(model.uuid);
  }

  #later(fn, ms) {
    if (ms > 0) return this.clock.setTimeout(fn, ms);
    queueMicrotask(fn);
    return null;
  }

  /** Discovery result after discoveryLatencyMs; a drop meanwhile fails it (like an operation). */
  #deferred(fn) {
    return new Promise((resolve, reject) => {
      const entry = { reject, timer: null };
      this.pendingDiscoveries.add(entry);
      entry.timer = this.#later(() => {
        if (!this.pendingDiscoveries.delete(entry)) return; // already failed by a drop
        try {
          resolve(fn());
        } catch (err) {
          reject(err);
        }
      }, this.discoveryLatencyMs);
    });
  }
}

// ------------------------------------------------------------------ navigator.bluetooth

/** Validate requestDevice() options like Blink; returns { acceptAll, filters, allowed }. */
function validateRequest(options) {
  if (!options || typeof options !== 'object') throw new TypeError('requestDevice() needs an options object.');
  const hasFilters = options.filters !== undefined;
  const acceptAll = options.acceptAllDevices === true;
  if (hasFilters === acceptAll) {
    throw new TypeError("Either 'filters' should be present or 'acceptAllDevices' should be true, but not both.");
  }
  if (options.exclusionFilters !== undefined && !hasFilters) throw new TypeError("'exclusionFilters' requires 'filters'.");
  const allowed = new Set();
  const filters = [];
  if (hasFilters) {
    if (!Array.isArray(options.filters) || !options.filters.length) {
      throw new TypeError("'filters' member must be non-empty to find any devices.");
    }
    for (const f of options.filters) {
      if (!f || (f.services === undefined && f.name === undefined && f.namePrefix === undefined && f.manufacturerData === undefined)) {
        throw new TypeError('A filter must restrict the devices in some way.');
      }
      const out = {};
      if (f.services !== undefined) {
        if (!Array.isArray(f.services) || !f.services.length) throw new TypeError("'services', if present, must contain at least one service.");
        out.services = f.services.map((s) => toUuid(s));
        for (const s of out.services) {
          if (BLOCKED_SERVICES.has(s)) throw domError('SecurityError', 'requestDevice() called with a filter containing a blocklisted UUID. https://goo.gl/4NeimX');
          allowed.add(s);
        }
      }
      if (f.name !== undefined) out.name = String(f.name);
      if (f.namePrefix !== undefined) {
        if (!String(f.namePrefix).length) throw new TypeError("'namePrefix', if present, must be non-empty.");
        out.namePrefix = String(f.namePrefix);
      }
      if (f.manufacturerData !== undefined) out.manufacturerData = f.manufacturerData;
      filters.push(out);
    }
  }
  for (const s of options.optionalServices ?? []) {
    const uuid = toUuid(s);
    if (!BLOCKED_SERVICES.has(uuid)) allowed.add(uuid);
  }
  return { acceptAll, filters, allowed };
}

function matchesFilter(f, p) {
  if (f.name !== undefined && p.name !== f.name) return false;
  if (f.namePrefix !== undefined && !(typeof p.name === 'string' && p.name.startsWith(f.namePrefix))) return false;
  if (f.services && !f.services.every((s) => p.advertisedServices.includes(s))) return false;
  if (f.manufacturerData !== undefined) return false; // the fake advertises no manufacturer data
  return true;
}

/**
 * navigator.bluetooth stand-in. Options: { clock, getDevices: bool, watchAdvertisements: bool,
 * chooser(candidates, options) -> device|null (default: first match), requireGesture: bool
 * (default true: requestDevice() outside gesture() rejects with SecurityError, like Chrome without
 * transient user activation) }.
 */
export class FakeBluetooth extends CountingTarget {
  #grants = new Map(); // page device -> Set(allowed service uuids), merged across requests
  #activation = false;

  constructor({
    clock = new FakeClock(), getDevices = false, watchAdvertisements = false, chooser = null, requireGesture = true,
  } = {}) {
    super();
    this.clock = clock;
    this.options = { getDevices, watchAdvertisements, requireGesture };
    this.peripherals = [];
    this.requests = [];
    this.chooser = chooser ?? ((candidates) => candidates[0] ?? null);
    if (getDevices) {
      this.getDevices = () => Promise.resolve(this.peripherals.map((p) => p.device).filter((d) => this.#grants.has(d)));
    }
  }

  /** @param {object} spec see the profiles below @returns {FakePeripheral} */
  addPeripheral(spec) {
    const p = new FakePeripheral(this, spec, `fake-device-${this.peripherals.length + 1}`);
    this.peripherals.push(p);
    return p;
  }

  /** @returns {Set<string>} services the page may use on this device */
  allowedServices(device) {
    return this.#grants.get(device) ?? new Set();
  }

  getAvailability() {
    return Promise.resolve(true);
  }

  /**
   * Run fn as the handler of a user tap. The activation lasts only for fn's synchronous part:
   * stricter than Chrome's 5 s, so code that awaits anything before requestDevice() fails here.
   * @template T @param {() => T} fn @returns {T}
   */
  gesture(fn) {
    const was = this.#activation;
    this.#activation = true;
    try {
      return fn();
    } finally {
      this.#activation = was;
    }
  }

  requestDevice(options) {
    try {
      if (this.options.requireGesture && !this.#activation) throw domError('SecurityError', MSG.noGesture);
      const parsed = validateRequest(options);
      this.requests.push(options);
      const candidates = this.peripherals
        .filter((p) => p.advertising && (parsed.acceptAll || parsed.filters.some((f) => matchesFilter(f, p))))
        .map((p) => p.device);
      const chosen = this.chooser(candidates, options);
      if (!chosen) return Promise.reject(domError('NotFoundError', MSG.cancelled));
      const grant = this.#grants.get(chosen) ?? new Set();
      for (const s of parsed.allowed) grant.add(s);
      this.#grants.set(chosen, grant);
      return new Promise((resolve) => queueMicrotask(() => resolve(chosen)));
    } catch (err) {
      return Promise.reject(err);
    }
  }
}

// ------------------------------------------------------------------ device profiles

/**
 * FTMS Control Point model (write + indicate). Answers 80 <op> <result> and sends Machine Status
 * like the Toputure TEB5 module. Options: which Set Target Resistance forms it accepts, silent (never
 * answers), replyDelayMs (answers only once the procedure is done, e.g. the brake motor moved).
 * state.control can be cleared by a test to simulate another client taking over.
 */
export function ftmsControlPoint({ acceptInt16 = true, acceptUint8x10 = false, silent = false, replyDelayMs = 0 } = {}) {
  const state = { control: false, level: null, power: null, started: false, silent, replyDelayMs, commands: [] };
  const onWrite = (bytes, ctx) => {
    if (!ctx.isSubscribed(U.CP)) throw new DOMException('GATT Error: CCCD improperly configured.', 'NotSupportedError');
    const op = bytes[0];
    state.commands.push(hexOf(bytes));
    if (state.silent) return;
    const reply = (result) => (state.replyDelayMs > 0
      ? ctx.notifyAfter(state.replyDelayMs, U.CP, [0x80, op, result])
      : ctx.notify(U.CP, [0x80, op, result]));
    if (op === 0x00) { state.control = true; reply(0x01); return; }
    if (!state.control) { reply(0x05); return; }
    switch (op) {
      case 0x04:
        if (bytes.length === 3 && acceptInt16) {
          state.level = ((bytes[1] | (bytes[2] << 8)) << 16 >> 16) / 10;
          reply(0x01);
          ctx.notify(U.STATUS, [0x07, bytes[1], bytes[2]]);
        } else if (bytes.length === 2 && acceptUint8x10) {
          state.level = bytes[1] / 10;
          reply(0x01);
          ctx.notify(U.STATUS, [0x07, bytes[1]]);
        } else {
          reply(0x03);
        }
        return;
      case 0x05:
        state.power = (bytes[1] | (bytes[2] << 8)) << 16 >> 16;
        reply(0x01);
        ctx.notify(U.STATUS, [0x08, bytes[1], bytes[2]]);
        return;
      case 0x07:
        state.started = true;
        reply(0x01);
        ctx.notify(U.STATUS, [0x04]);
        return;
      case 0x08:
        reply(0x01);
        ctx.notify(U.STATUS, [0x02, bytes[1]]);
        return;
      case 0x11:
        reply(0x01);
        ctx.notify(U.STATUS, [0x12, ...bytes.slice(1)]);
        return;
      case 0x01:
        state.control = false;
        reply(0x01);
        return;
      default:
        reply(0x02);
    }
  };
  return { state, onWrite };
}

const DIS_FITSHOW = Object.freeze({
  [U.MANUFACTURER]: { props: ['read'], text: 'FitShow' },
  [U.MODEL]: { props: ['read'], text: 'TEB6' },
  [U.FIRMWARE]: { props: ['read'], text: 'V1.0.3\0' },
  [U.SERIAL]: { props: ['read'], text: 'SN0001' }, // blocklisted: never visible to the page
});

/**
 * Toputure TEB6 as research expects it: FTMS with 2AD2 only (no 2ACC/2AD6/2AD9), FitShow FFF0,
 * the module's own 0x180D grip HR, DIS and battery.
 */
export function teb6Spec(overrides = {}) {
  return {
    name: 'Toputure TEB6',
    advertisedServices: [U.FTMS],
    services: {
      [U.FTMS]: { [U.IBD]: { props: ['notify'] } },
      [U.FITSHOW]: { [U.FFF1]: { props: ['notify'] }, [U.FFF2]: { props: ['writeWithoutResponse'] } },
      [U.HRS]: { [U.HR]: { props: ['notify'] } },
      [U.DIS]: { ...DIS_FITSHOW },
      [U.BATTERY]: { [U.BATTERY_LEVEL]: { props: ['read', 'notify'], value: [87] } },
    },
    ...overrides,
  };
}

/**
 * Toputure TEB5-like module: full FTMS (features, ranges 1..32 / 0..800 W, 2AD9 write + indicate,
 * 2ACE next to 2AD2, 2AD3, 2ADA), 0x180D, FitShow. `cp` is the control point model.
 */
export function teb5Spec(cp = ftmsControlPoint(), overrides = {}) {
  return {
    name: 'Toputure TEB5',
    advertisedServices: [U.FTMS],
    services: {
      [U.FTMS]: {
        // fitness: cadence, distance, resistance, energy, HR, elapsed, power; targets: resistance, power, simulation
        [U.FEATURE]: { props: ['read'], value: '86 56 00 00 0c 20 00 00' },
        [U.SPEED_RANGE]: { props: ['read'], value: '00 00 a0 0f 0a 00' },
        [U.RES_RANGE]: { props: ['read'], value: '0a 00 40 01 0a 00' },
        [U.POWER_RANGE]: { props: ['read'], value: '00 00 20 03 01 00' },
        [U.CP]: { props: ['write', 'indicate'], onWrite: cp.onWrite },
        [U.CTD]: { props: ['notify'] },
        [U.IBD]: { props: ['notify'] },
        [U.TRAINING]: { props: ['read', 'notify'], value: '01 0d' },
        [U.STATUS]: { props: ['notify'] },
      },
      [U.HRS]: { [U.HR]: { props: ['notify'] } },
      [U.DIS]: { [U.MANUFACTURER]: { props: ['read'], text: 'Toputure' } },
      [U.FITSHOW]: { [U.FFF1]: { props: ['notify'] }, [U.FFF2]: { props: ['writeWithoutResponse'] } },
    },
    ...overrides,
  };
}

/** Chest strap: 0x180D (2A37 notify, 2A38 read), battery, DIS. */
export function hrmSpec(overrides = {}) {
  return {
    name: 'HRM-Pro:123456',
    advertisedServices: [U.HRS],
    services: {
      [U.HRS]: { [U.HR]: { props: ['notify'] }, [U.BODY_LOCATION]: { props: ['read'], value: [1] } },
      [U.BATTERY]: { [U.BATTERY_LEVEL]: { props: ['read'], value: [64] } },
      [U.DIS]: { [U.MANUFACTURER]: { props: ['read'], text: 'Garmin' } },
    },
    ...overrides,
  };
}

/** Cadence-only CSC sensor (feature: crank data). */
export function cscSpec(overrides = {}) {
  return {
    name: 'CADENCE 1234',
    advertisedServices: [U.CSC],
    services: {
      [U.CSC]: { [U.CSC_MEASUREMENT]: { props: ['notify'] }, [U.CSC_FEATURE]: { props: ['read'], value: '02 00' } },
    },
    ...overrides,
  };
}

/** Cycling Power meter with crank data (feature bit 3). */
export function cpsSpec(overrides = {}) {
  return {
    name: 'POWER 42',
    advertisedServices: [U.CPS],
    services: {
      [U.CPS]: { [U.CP_MEASUREMENT]: { props: ['notify'] }, [U.CP_FEATURE]: { props: ['read'], value: '08 00 00 00' } },
    },
    ...overrides,
  };
}

/**
 * FitShow-only console (FFF0, advertises FFF0 only). It answers polls on FFF2 with the given
 * frames (status, sport data) and the parameters query with a 32-level parameters frame.
 */
export function fitshowSpec({ status, data } = {}, overrides = {}) {
  const onWrite = (bytes, ctx) => {
    const frame = hexOf(bytes);
    if (frame === '02 42 42 03' && status) ctx.notify(U.FFF1, status);
    else if (frame === '02 43 01 42 03' && data) ctx.notify(U.FFF1, data);
    else if (frame === '02 41 02 43 03') ctx.notify(U.FFF1, '02 41 02 20 00 02 00 61 03');
  };
  return {
    name: 'FS-BK-0042',
    advertisedServices: [U.FITSHOW],
    services: {
      [U.FITSHOW]: { [U.FFF1]: { props: ['notify'] }, [U.FFF2]: { props: ['writeWithoutResponse'], onWrite } },
    },
    ...overrides,
  };
}
