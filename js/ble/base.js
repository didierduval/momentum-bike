// Web Bluetooth device base of BikeConnection (bike.js) and HeartRateMonitor (hrm.js); not in
// ARCHITECTURE.md §3. Owns the lifecycle: chooser, budgeted GATT connect, discovery, ONE GattQueue and
// ONE owner object per BluetoothDevice, notifications, drop reconnects (1, 2, 4, 8 s, then every 10 s
// for 5 min, or without limit under setRetryForever(true)), reconnect() without the chooser, error
// codes, diagnostics log and leak-free teardown. A failure caused by the link dying is a LinkError
// (retry), never a "not supported" verdict. Browser objects are injected (tests: tests/fakes/).
//
// v2 (CONTRACT_CHANGES §2.1): lastErrorCode, reconnectAttempt, nextRetryAt, lastDataAt, canReconnect,
// reconnect(), setRetryForever(), 'retry' ({ attempt, nextRetryAt, errorCode }), Reading.first (bike).
// Connect budget: connect() (from the moment the chooser closes), reconnect() from a resting state and
// reconnectKnown() get 20 s in total for GATT connect + discovery + setup. It replaces the old "one
// retry": a failed attempt is retried silently 1 s later, at most 3 times, while ≥ 3 s of budget is
// left (an adapter-off error is not retried). Where the old timeouts overlap the budget the stricter
// one wins: each attempt's connect timeout is min(15 s, budget left); discovery (10 s) and every
// operation (5 s) are cut at the budget too (a cut never marks a characteristic "stuck"). So a
// user-started connect ends within 20 s (it could take 31 s before). The reconnect loop has no budget.
//
// Review fixes: gatt.connect() failing with "Bluetooth Device is no longer in range." means Chrome purged the
// (unbonded) device from its cache, and only the chooser's scan brings it back (research BRIEF §3.3): no retry, the
// device is released (canReconnect false, the UI offers the chooser). A device set up once in this page life never
// gets a "not supported" verdict (Android reports a failed discovery as an empty service table), and a first
// incomplete discovery is retried inside the budget before it does. forget() lets go of the device for good.
// D13 (1.0.1): disconnect({ reason }) is the app letting go of a device nobody uses (background, idle computer); only
// the diagnostics line names the reason, and the held device stays so reconnect() needs no chooser. disconnect(),
// disconnect(null) and any other argument behave exactly as before.
// Log folding (1.0.1): repeats of a notification (same characteristic, bytes and decoded text) fold into one entry
// with an exact `count` and `lastAt` (the time span is at…lastAt), so the 500 entries cover many minutes instead of
// about one (the real TEB6 sends ~8 notifications a second, many of them repeats: the grips' "00 00", the
// resistance-only 2AD2 half). A characteristic keeps its last two different packets open, so alternating packets
// (the two 2AD2 halves, FitShow 0x42 / 0x43) fold too, and notifications of other characteristics do not break a run;
// any other entry (info, read, write, error) breaks every run, so events and data stay in order. Entries: { seq, at,
// kind, text, uuid?, hex?, count?, lastAt? } (seq: per device, never reused); a repeat emits 'log' with the updated
// entry (same seq); trimming to the limit drops the oldest entry that is not an open run.

import { Emitter } from '../core/emitter.js';
import { GattQueue, GattTimeoutError, GattQueueClearedError } from './gatt-queue.js';
import { CHR, canonicalUuid, nameOf } from './uuids.js';
import { toHex, toDataView, isNum } from './protocols/bytes.js';

/** Timing constants in ms (exported for tests and the diagnostics screen). */
export const BLE_TIMING = Object.freeze({
  connectTimeout: 15000, // one gatt.connect(); Android may hang ~30 s on an absent device
  connectBudget: 20000, // connect() / reconnect() / reconnectKnown(): every attempt of one call
  connectRetries: 3, // silent retries inside the budget
  connectRetryDelay: 1000,
  minAttempt: 2000, // no retry when less budget than this is left after the retry delay
  discoveryTimeout: 10000,
  opTimeout: 5000, // read / write / startNotifications
  reconnectDelays: Object.freeze([1000, 2000, 4000, 8000, 10000]), // then every 10 s
  giveUpAfter: 5 * 60 * 1000, // unless setRetryForever(true)
  watchdog: 30000, // no notification for this long: health-check read
  advertisementWait: 10000, // reconnectKnown() with watchAdvertisements()
  getDevicesTimeout: 5000,
});

/** Every lastErrorCode value (CONTRACT_CHANGES §2.1); null = no error. */
export const ERROR_CODES = Object.freeze([
  'cancelled', 'permission', 'permission-location', 'bt-off', 'gatt', 'timeout', 'unsupported', 'no-service',
]);

const PROPERTY_NAMES = Object.freeze([
  'broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate',
  'authenticatedSignedWrites', 'reliableWrite', 'writableAuxiliaries',
]);
const HEALTH_CHECK_UUIDS = Object.freeze([
  CHR.BATTERY_LEVEL, CHR.TRAINING_STATUS, CHR.FTMS_FEATURE, CHR.MANUFACTURER, CHR.MODEL,
]);
const RESTING_STATES = new Set(['idle', 'disconnected', 'error']);
// Blink NetworkError texts meaning the link is gone ("GATT Server is disconnected…", "GATT Server
// disconnected while performing…", "…no longer in range"); "already in progress" is not one of them.
const LINK_GONE_RE = /disconnected|no longer in range/i;
// gatt.connect() rejected with NetworkError "Bluetooth Device is no longer in range." (DEVICE_NO_LONGER_IN_RANGE):
// Chrome dropped the device from its cache. Any scan (another chooser, the strap's) purges an unbonded device
// that has not advertised for 180 s, and only a scan that sees it again (the bike chooser) brings it back.
const NOT_IN_RANGE_RE = /no longer in range/i;
// The radio is off or missing ("Bluetooth adapter not available.", "…adapter is off", "Bluetooth is
// turned off"): lastErrorCode 'bt-off', the "Bluetooth is off" UI (UX §7.5). Chrome on Android never says so
// for gatt.connect(): with the radio off it fails like any other connect ("Connection attempt failed."), so
// there the copy of 'gatt' / 'timeout' and of the failing paused sheet asks to check Bluetooth instead.
const BT_OFF_RE = new RegExp('adapter\\b.*\\b(not available|unavailable|off|disabled|powered off)\\b'
  + '|bluetooth (is )?(turned |switched |powered )?(off|disabled)\\b', 'i');
// Chooser NotFoundErrors that do not mean "unsupported" (Blink bluetooth_error.cc):
// "User selected a device that doesn't exist anymore." (CHOSEN_DEVICE_VANISHED: purged between being listed and
// being picked) → 'gatt', worth another try; "User or their enterprise policy has disabled Web Bluetooth."
// (CHOOSER_NOT_SHOWN_API_LOCALLY_DISABLED: Bluetooth blocked for the site in Chrome's site settings, or by
// policy) → 'permission'.
const VANISHED_RE = /(doesn't|does not) exist anymore/i;
const SITE_BLOCKED_RE = /disabled web bluetooth/i;
// Reading.first goes to the first bike Reading after a (re)connect that carries one of these: a
// heart-rate- or resistance-only notification arriving before it does not use the flag up.
const FIRST_FIELDS = new Set(['cadence', 'power', 'speed', 'distance', 'energy', 'elapsed']);
// BluetoothDevice -> the BleDevice using it. Two objects (say the bike and the heart-rate monitor
// picked from "show all devices") on one device would mean two GATT queues on one Android link.
const OWNERS = new WeakMap();

/** The link a procedure belongs to is gone (dropped, closed or stuck): the procedure must stop. */
export class LinkError extends Error {
  /**
   * @param {string} message
   * @param {{ timedOut?: boolean }} [opts] timedOut: an operation hung or the connect budget ran out
   */
  constructor(message, { timedOut = false } = {}) {
    super(message);
    this.name = 'LinkError';
    this.timedOut = timedOut === true;
  }
}

/** The device can never work with this class (no supported service): no retry, state 'error'. */
export class SetupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SetupError';
  }
}

/**
 * Human-readable one-liner for any thrown value ("NetworkError: GATT Server is disconnected…").
 * @param {any} err
 * @returns {string}
 */
export function describeError(err) {
  if (err === null || err === undefined) return 'unknown error';
  if (typeof err !== 'object') return String(err);
  const message = String(err.message || '').trim() || 'unknown error';
  const name = typeof err.name === 'string' ? err.name : '';
  return name && name !== 'Error' && !message.startsWith(name) ? `${name}: ${message}` : message;
}

/**
 * UTF-8 string characteristic (Device Information) to trimmed text without NULs; null when empty.
 * @param {DataView} dataView
 * @returns {string|null}
 */
export function textOf(dataView) {
  try {
    const dv = toDataView(dataView);
    const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    const raw = typeof TextDecoder === 'function'
      ? new TextDecoder('utf-8').decode(bytes)
      : String.fromCharCode(...bytes);
    // eslint-disable-next-line no-control-regex
    const text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    return text ? text.slice(0, 64) : null;
  } catch {
    return null;
  }
}

/** Text without trailing full stops, so Blink messages ("… failed.") can be joined into sentences. */
function sentence(text) {
  return String(text ?? '').trim().replace(/[.\s]+$/u, '');
}

let hintedAndroid; // Android major version from UA client hints (undefined: not asked yet)

/**
 * Android major version (null: not Android or unknown). Chrome's reduced user agent is frozen at
 * "Android 10; K", so the real version comes from UA client hints, asked once (async) and cached.
 * @returns {number|null}
 */
function detectAndroidVersion() {
  const nav = globalThis.navigator;
  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  const m = /Android (\d+)[^;)]*;\s*([^;)]*)/.exec(ua);
  if (!m) return null;
  if (m[2].trim() !== 'K') return Number(m[1]);
  if (hintedAndroid === undefined) {
    hintedAndroid = null;
    try {
      Promise.resolve(nav.userAgentData?.getHighEntropyValues?.(['platformVersion'])).then((v) => {
        const n = parseInt(v?.platformVersion, 10);
        if (Number.isFinite(n) && n > 0) hintedAndroid = n;
      }, () => {});
    } catch { /* no client hints */ }
  }
  return hintedAndroid;
}

/**
 * Map a requestDevice() rejection to { text, code, cancelled? } (only chooser errors may be told
 * apart by text, research BRIEF §3.2). A SecurityError (gesture) has no code: the next tap retries.
 */
function chooserError(err, androidVersion) {
  const name = err?.name || '';
  const message = sentence(err?.message);
  if (name === 'NotFoundError' && /cancel/i.test(message)) {
    return { cancelled: true, code: 'cancelled', text: 'No device selected.' };
  }
  if (name === 'NotFoundError' && /permission|denied/i.test(message)) {
    return {
      code: isNum(androidVersion) && androidVersion < 12 ? 'permission-location' : 'permission',
      text: 'Chrome may not scan for Bluetooth devices. Allow it in Android Settings > Apps > Chrome > '
        + 'Permissions ("Nearby devices" on Android 12+, "Location" with Location switched on before).',
    };
  }
  if (name === 'NotFoundError' && VANISHED_RE.test(message)) {
    return {
      code: 'gatt',
      text: `The device was gone by the time it was picked (${message}). Wake it (it may have been asleep or `
        + 'busy with another app), then try again.',
    };
  }
  if (name === 'NotFoundError' && SITE_BLOCKED_RE.test(message)) {
    return {
      code: 'permission',
      text: `Bluetooth is blocked for this site (${message}). Allow it in Chrome > Settings > Site settings, then try again.`,
    };
  }
  if (name === 'NotFoundError' && BT_OFF_RE.test(message)) {
    return { code: 'bt-off', text: `Bluetooth is switched off (${message}). Turn it on, then try again.` };
  }
  if (name === 'NotFoundError') {
    return { code: 'unsupported', text: `Bluetooth is unavailable or switched off (${message || name}).` };
  }
  if (name === 'SecurityError') return { code: null, text: `The Bluetooth request was blocked: ${message || name}.` };
  return { code: null, text: `Could not open the Bluetooth chooser: ${sentence(describeError(err))}.` };
}

/**
 * Base class for one Web Bluetooth peripheral. Events: 'state' (string), 'data' (Reading),
 * 'info' ({ info, capabilities }), 'log' (entry), 'error' (message),
 * 'retry' ({ attempt, nextRetryAt, errorCode }: a reconnect attempt was scheduled).
 * Subclass hooks: _requestOptions({ acceptAll }), async _setup(), _onLinkDown(), _onNewDevice(),
 * getters _noun / _wakeHint, and the info / capabilities getters.
 */
export class BleDevice extends Emitter {
  #bluetooth;
  #now;
  #setTimeout;
  #clearTimeout;
  #logLimit;
  #kind;
  #android; // injected Android major version (undefined: detect)
  #state = 'idle';
  #lastError = null;
  #errorCode = null;
  #device = null;
  #watched = null; // device carrying our gattserverdisconnected listener
  #queue = null; // one GattQueue per BluetoothDevice
  #chars = new Map(); // uuid -> { characteristic, service, properties: string[] } (current link only)
  #tree = []; // last discovered GATT tree (kept after a disconnect, for diagnostics)
  #suspect = new Set(); // characteristics whose operation hung: never touched again on this device
  #listeners = []; // { target, type, fn } registered on the current link
  #linkTimers = new Set();
  #pauses = new Set();
  #epoch = 0; // bumped whenever the current link is torn down; stale callbacks compare and bail
  #flow = 0; // bumped by connect(), reconnect(), reconnectKnown(), disconnect() and each reconnect loop
  #linkUp = false;
  #wanted = false; // the user wants a connection (false after disconnect() and terminal failures)
  #chooser = null; // in-flight connect() promise
  #silent = null; // in-flight reconnectKnown() promise
  #manual = null; // in-flight reconnect() promise (from a resting state)
  #advertCancel = null; // stops an in-flight watchAdvertisements() wait
  #reconnect = null; // { flow, startedAt, attempt, timer, nextAt, running, waiters }
  #budget = null; // { flow, deadline } of the running budgeted connect
  #retryForever = false;
  #proven = false; // the held device finished a setup in this page life: never a "not supported" verdict
  #lastRxAt = 0;
  #lastDataAt = null;
  #firstPending = false; // the next bike Reading with a FIRST_FIELDS value gets first: true
  #log = [];
  #logSeq = 0;
  #runs = new Map(); // uuid -> open runs of identical notifications: ≤ 2 log entries, the most recently seen first

  /**
   * @param {{ bluetooth?: object, now?: () => number, setTimeout?: Function, clearTimeout?: Function,
   *   logLimit?: number, androidVersion?: number|null }} [opts] defaults: navigator.bluetooth,
   *   Date.now, the global timers, 500, detected (decides 'permission' vs 'permission-location')
   * @param {'bike'|'hrm'} [kind] Reading.source of the data this device emits
   */
  constructor({
    bluetooth = globalThis.navigator?.bluetooth, now, setTimeout: st, clearTimeout: ct, logLimit = 500,
    androidVersion,
  } = {}, kind = 'bike') {
    super();
    this.#bluetooth = bluetooth ?? null;
    this.#now = typeof now === 'function' ? now : () => Date.now();
    this.#setTimeout = typeof st === 'function' ? st : (fn, ms) => setTimeout(fn, ms);
    this.#clearTimeout = typeof ct === 'function' ? ct : (st ? () => {} : (id) => clearTimeout(id));
    this.#logLimit = Number.isInteger(logLimit) && logLimit > 0 ? logLimit : 500;
    this.#kind = kind;
    this.#android = isNum(androidVersion) || androidVersion === null ? androidVersion : undefined;
    if (this.#android === undefined) detectAndroidVersion(); // starts the client-hints query early
  }

  /** @returns {'idle'|'requesting'|'connecting'|'connected'|'reconnecting'|'disconnected'|'error'} */
  get state() { return this.#state; }

  /** @returns {string|null} last human-readable error */
  get lastError() { return this.#lastError; }

  /**
   * @returns {string|null} why the last connect / reconnect attempt failed (one of ERROR_CODES); set by
   * connect(), reconnect(), reconnectKnown() and every failed attempt of the reconnect loop, cleared
   * by a successful connection and by disconnect()
   */
  get lastErrorCode() { return this.#errorCode; }

  /** @returns {number} reconnect attempt running now or scheduled next (1 = the first); 0 outside the loop */
  get reconnectAttempt() {
    const run = this.#reconnect;
    if (!run) return 0;
    if (run.running) return run.attempt;
    return run.nextAt !== null ? run.attempt + 1 : Math.max(run.attempt, 1);
  }

  /** @returns {number|null} epoch ms of the next scheduled reconnect attempt (null: none scheduled) */
  get nextRetryAt() { return this.#reconnect?.nextAt ?? null; }

  /** @returns {number|null} epoch ms of the last emitted Reading (a notification with usable data) */
  get lastDataAt() { return this.#lastDataAt; }

  /**
   * @returns {boolean} a BluetoothDevice from this page life is held: reconnect() needs no chooser. False again
   * after forget() and once Chrome reported the device "no longer in range" (only the chooser can find it then).
   */
  get canReconnect() { return !!this.#device?.gatt; }

  /** @returns {{ id: string|null, name: string|null }} subclasses add their own keys */
  get info() {
    const d = this.#device;
    return { id: typeof d?.id === 'string' ? d.id : null, name: typeof d?.name === 'string' && d.name ? d.name : null };
  }

  /** @returns {object} subclasses return their Capabilities */
  get capabilities() { return {}; }

  /** Noun used in messages ('bike', 'heart-rate monitor'). @returns {string} */
  get _noun() { return 'device'; }

  /** What the user should do when the device is unreachable. @returns {string} */
  get _wakeHint() { return 'Make sure it is switched on and in range'; }

  /**
   * Open the browser's device chooser and connect. MUST be called from a user gesture: the
   * requestDevice() call happens synchronously, before any await. Never rejects.
   * @param {{ acceptAll?: boolean }} [opts] acceptAll: "show all devices" fallback
   * @returns {Promise<boolean>} true once connected
   */
  async connect({ acceptAll = false } = {}) {
    if (this.#state === 'connected') return true;
    if (this.#chooser) return this.#chooser;
    const bt = this.#bluetooth;
    if (!bt || typeof bt.requestDevice !== 'function') {
      this.#fail('Web Bluetooth is not available here. Use Chrome on Android, over HTTPS.', { code: 'unsupported' });
      return false;
    }
    let request;
    try {
      request = Promise.resolve(bt.requestDevice(this._requestOptions({ acceptAll: acceptAll === true })));
    } catch (err) {
      request = Promise.reject(err);
    }
    const previous = this.#state;
    const flow = this.#newFlow();
    this._log('info', `Device chooser opened${acceptAll === true ? ' (all devices)' : ''}`);
    this.#setState('requesting');
    const run = this.#afterChooser(flow, request, previous);
    this.#chooser = run;
    try {
      return await run;
    } finally {
      if (this.#chooser === run) this.#chooser = null;
    }
  }

  /**
   * Reconnect to the BluetoothDevice held from this page life, without the chooser and without a
   * user gesture: GATT connect, full discovery, re-subscribe (20 s budget, silent retries). While the
   * reconnect loop runs this is "Reconnect now": one attempt at once, the loop goes on if it fails.
   * Joins a connection already in progress.
   * @returns {Promise<boolean>} true once connected; false without a held device; never rejects
   */
  async reconnect() {
    if (this.#state === 'connected') return true;
    if (this.#chooser) return this.#chooser;
    if (this.#silent) return this.#silent;
    if (this.#manual) return this.#manual;
    if (this.#reconnect) return this.#reconnectNow(this.#reconnect);
    if (!RESTING_STATES.has(this.#state)) return false; // a setup is finishing ('info' listeners run)
    const device = this.#device;
    if (!device?.gatt) {
      this._log('info', 'Reconnect: no device from this page session; pick it in the chooser');
      return false;
    }
    const flow = this.#newFlow();
    const run = this.#manualReconnect(flow, device);
    this.#manual = run;
    try {
      return await run;
    } finally {
      if (this.#manual === run) this.#manual = null;
    }
  }

  /**
   * Silent reconnect without the chooser: the device object still held from this page session, or
   * navigator.bluetooth.getDevices() when it exists (behind a Chrome flag until ~M169). When the
   * device supports watchAdvertisements(), first waits up to 10 s for it to advertise.
   * @param {string|null} id the saved device id (info.id)
   * @returns {Promise<boolean>} true once connected; never rejects
   */
  async reconnectKnown(id) {
    if (this.#state === 'connected') return !id || this.#device?.id === id;
    if (this.#chooser || this.#silent || this.#manual || this.#state === 'reconnecting'
      || this.#state === 'requesting') return false;
    const flow = this.#newFlow();
    const run = this.#silentReconnect(flow, typeof id === 'string' && id ? id : null);
    this.#silent = run;
    try {
      return await run;
    } finally {
      if (this.#silent === run) this.#silent = null;
    }
  }

  /**
   * While true (a ride is active) the reconnect loop never gives up: after the 1, 2, 4, 8 s backoff
   * it keeps retrying every 10 s. false (default): it gives up 5 min after the drop. A running loop
   * follows at once: on during the last window plans a real attempt; off drops a planned try at or
   * past the 5-minute mark (no countdown to it) and gives up at the mark, or on the next turn when it
   * has passed. This never starts a loop by itself.
   * @param {boolean} on
   */
  setRetryForever(on) {
    const next = on === true;
    if (next === this.#retryForever) return;
    this.#retryForever = next;
    this._log('info', next ? 'Reconnects: no time limit (ride active)' : 'Reconnects: give up after 5 minutes');
    const run = this.#reconnect;
    if (!run || run.running || run.timer === null) return;
    if (next && run.nextAt === null) {
      // the last window of the 5 minutes only waits to give up: plan a real attempt instead
      this.#clearTimeout(run.timer);
      run.timer = null;
      this.#scheduleReconnect(run);
    } else if (!next && run.nextAt !== null && run.nextAt - run.startedAt >= BLE_TIMING.giveUpAfter) {
      // the planned try lies at or past the 5-minute mark, so it would never run: drop the countdown
      // and only wait for the mark (at once, on the next turn, when it has passed)
      this.#clearTimeout(run.timer);
      this.#armReconnect(run, run.startedAt + BLE_TIMING.giveUpAfter - this.#now(), null);
    }
  }

  /**
   * User-initiated disconnect: tears everything down; nothing reconnects by itself afterwards. The held
   * BluetoothDevice stays (canReconnect), so reconnect() needs no chooser.
   * @param {{ reason?: string }|null} [opts] reason: why the app let go of the device (ARCHITECTURE §10 D13). It only
   *   changes the diagnostics line: "Let go of the bike: Momentum in the background" instead of "Disconnected by user".
   *   undefined, null or any other value is a plain disconnect() (never a throw: the teardown always runs)
   */
  async disconnect(opts) {
    const reason = opts !== null && typeof opts === 'object' ? opts.reason : undefined;
    const was = this.#state;
    this.#wanted = false;
    this.#flow++;
    this.#stopReconnect();
    this.#cancelPauses();
    this.#cancelAdvertWait();
    this.#abortLink();
    this.#unwatchDevice();
    this.#errorCode = null;
    if (was === 'idle') return;
    if (was !== 'disconnected') {
      const why = typeof reason === 'string' ? reason.trim() : '';
      this._log('info', why ? `Let go of the ${this._noun}: ${why}` : 'Disconnected by user');
    }
    this.#setState('disconnected');
  }

  /**
   * "Forget this device": disconnect() and let go of the BluetoothDevice held from this page life, so canReconnect
   * turns false, info.id / info.name turn null (per-device data is dropped, 'info' is emitted) and the next
   * connection needs the chooser. Where the browser has BluetoothDevice.forget() (behind a flag on stable Chrome,
   * research BRIEF §3.1) it also revokes the site's permission; its failure is ignored. Never rejects.
   * @returns {Promise<void>}
   */
  async forget() {
    const device = this.#device;
    await this.disconnect();
    if (this.#device !== device) return; // a new connection started meanwhile: it owns the device now
    this.#release();
    this.#tree = [];
    this.#lastError = null;
    if (device) this._log('info', `Forgot ${device.name || `the ${this._noun}`}: the next connection uses the chooser`);
    this._emitInfo();
    if (!device || typeof device.forget !== 'function') return;
    try {
      await device.forget();
    } catch (err) {
      this._log('info', `BluetoothDevice.forget() failed (${describeError(err)}); ignored`);
    }
  }

  /**
   * Diagnostics ring buffer, oldest first: copies of { seq, at, kind, text, uuid?, hex?, count?, lastAt? }. An entry
   * with `count` (≥ 2) stands for that many identical notifications, the first at `at`, the last at `lastAt`.
   */
  getLog() {
    return this.#log.map((entry) => ({ ...entry }));
  }

  /** Last discovered services: [{ uuid, name, characteristics: [{ uuid, name, properties }] }]. */
  getGattTree() {
    return this.#tree.map((s) => ({
      uuid: s.uuid,
      name: s.name,
      characteristics: s.characteristics.map((c) => ({ uuid: c.uuid, name: c.name, properties: [...c.properties] })),
    }));
  }

  // --- protected helpers for subclasses --------------------------------------------------------

  /** Injected clock. @returns {number} epoch ms */
  _now() { return this.#now(); }

  /** @param {string} uuid @returns {boolean} the current link exposes this characteristic */
  _has(uuid) { return this.#chars.has(uuid); }

  /** @param {string} uuid @returns {string[]} its property names ([] when absent) */
  _props(uuid) { return this.#chars.get(uuid)?.properties.slice() ?? []; }

  /** @param {string} uuid @returns {boolean} an operation on it hung earlier (it is avoided) */
  _isSuspect(uuid) { return this.#suspect.has(uuid); }

  /** @param {string} uuid @returns {boolean} present, notify or indicate, not suspect */
  _canNotify(uuid) {
    const p = this.#chars.get(uuid)?.properties;
    return !!p && (p.includes('notify') || p.includes('indicate')) && !this.#suspect.has(uuid);
  }

  /**
   * Best-effort read through the queue. Ordinary GATT errors give null; a hung or lost link throws
   * LinkError (it aborts a setup; while connected the link is reset).
   * @param {string} uuid
   * @param {{ label?: string }} [opts]
   * @returns {Promise<DataView|null>}
   */
  async _read(uuid, { label } = {}) {
    const entry = this.#chars.get(uuid);
    const name = label || nameOf(uuid);
    if (!entry || !entry.properties.includes('read')) return null;
    if (this.#suspect.has(uuid)) {
      this._log('info', `${name}: skipped (it timed out earlier)`, { uuid });
      return null;
    }
    try {
      const value = await this.#op(() => entry.characteristic.readValue(), { label: `Read ${name}`, uuid });
      const dv = toDataView(value);
      this._log('rx', `${name} (read)`, { uuid, hex: toHex(dv) });
      return dv;
    } catch (err) {
      if (err instanceof LinkError) throw err;
      this._log('error', `${name}: read failed (${describeError(err)})`, { uuid });
      return null;
    }
  }

  /**
   * Write through the queue. withResponse defaults to true when the characteristic supports it.
   * @param {string} uuid
   * @param {ArrayLike<number>} bytes
   * @param {{ withResponse?: boolean, label?: string, log?: boolean }} [opts]
   * @returns {Promise<boolean>} false on an ordinary error; throws LinkError like _read()
   */
  async _write(uuid, bytes, { withResponse, label, log = true } = {}) {
    const entry = this.#chars.get(uuid);
    const name = label || nameOf(uuid);
    if (!entry) return false;
    const props = entry.properties;
    const useResponse = typeof withResponse === 'boolean' ? withResponse : props.includes('write');
    if (!props.includes(useResponse ? 'write' : 'writeWithoutResponse')) {
      this._log('error', `${name}: ${useResponse ? 'write' : 'write without response'} not supported`, { uuid });
      return false;
    }
    if (this.#suspect.has(uuid)) {
      this._log('info', `${name}: not written (it timed out earlier)`, { uuid });
      return false;
    }
    const data = Uint8Array.from(bytes);
    const c = entry.characteristic;
    const method = useResponse ? 'writeValueWithResponse' : 'writeValueWithoutResponse';
    const run = typeof c[method] === 'function' ? () => c[method](data) : () => c.writeValue(data);
    if (log) this._log('tx', name, { uuid, hex: toHex(data) });
    try {
      await this.#op(run, { label: `Write ${name}`, uuid });
      return true;
    } catch (err) {
      if (err instanceof LinkError) throw err;
      this._log('error', `${name}: write failed (${describeError(err)})`, { uuid });
      return false;
    }
  }

  /**
   * Add a 'characteristicvaluechanged' listener, then startNotifications() through the queue.
   * The handler gets the DataView (read synchronously from the event); its optional string return
   * value becomes the rx log text. It never needs to catch: errors are logged, not thrown.
   * essential: the device is useless without it (the main data characteristic), so a timeout never
   * marks it "suspect" (skipped on later links): the next connection attempt tries it again.
   * @param {string} uuid
   * @param {(dv: DataView) => (string|null|void)} handler
   * @param {{ essential?: boolean }} [opts]
   * @returns {Promise<boolean>} false on an ordinary error; throws LinkError like _read()
   */
  async _subscribe(uuid, handler, { essential = false } = {}) {
    const entry = this.#chars.get(uuid);
    const name = nameOf(uuid);
    if (!entry || !this._canNotify(uuid)) return false;
    const target = entry.characteristic;
    const epoch = this.#epoch;
    const fn = (event) => this.#onValue(epoch, uuid, name, event, handler);
    target.addEventListener('characteristicvaluechanged', fn);
    this.#listeners.push({ target, type: 'characteristicvaluechanged', fn });
    try {
      await this.#op(() => target.startNotifications(), { label: `Subscribe ${name}`, uuid, essential });
      this._log('info', `Subscribed to ${name}`, { uuid });
      return true;
    } catch (err) {
      this.#removeListener(target, 'characteristicvaluechanged', fn);
      if (err instanceof LinkError) throw err;
      this._log('error', `${name}: subscribe failed (${describeError(err)})`, { uuid });
      return false;
    }
  }

  /**
   * Emit a Reading { source, at, ...fields } with only finite numbers (rr: finite array) and only
   * while connected. Nothing is emitted when no field is left. Bike only: the first Reading after
   * each (re)connect that carries a FIRST_FIELDS value also gets first: true (the recorder takes
   * its counters as a baseline and ignores it for auto-start).
   * @param {object} fields
   * @returns {boolean} emitted
   */
  _emitData(fields) {
    if (this.#state !== 'connected' || !fields) return false;
    const reading = { source: this.#kind, at: this.#now() };
    let count = 0;
    let marks = false;
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'rr') {
        const rr = Array.isArray(value) ? value.filter(isNum) : [];
        if (rr.length) { reading.rr = rr; count++; }
      } else if (key !== 'source' && key !== 'at' && isNum(value)) {
        reading[key] = value;
        count++;
        if (FIRST_FIELDS.has(key)) marks = true;
      }
    }
    if (!count) return false;
    if (marks && this.#firstPending) {
      this.#firstPending = false;
      reading.first = true;
    }
    this.#lastDataAt = reading.at;
    this.emit('data', reading);
    return true;
  }

  /** Emit 'info' with the current info and capabilities. */
  _emitInfo() {
    this.emit('info', { info: this.info, capabilities: this.capabilities });
  }

  /**
   * Append a diagnostics entry and emit 'log'.
   * @param {'info'|'rx'|'tx'|'error'} kind
   * @param {string} text
   * @param {{ uuid?: string, hex?: string }} [extra]
   */
  _log(kind, text, extra = {}) {
    this.#runs.clear(); // any entry that is not a notification breaks every run of identical notifications
    const entry = { seq: ++this.#logSeq, at: this.#now(), kind, text: String(text) };
    if (typeof extra.uuid === 'string') entry.uuid = extra.uuid;
    if (typeof extra.hex === 'string') entry.hex = extra.hex;
    this.#append(entry);
  }

  /**
   * Log one received notification. A repeat of one of the last two different packets of its characteristic (same
   * bytes and decoded text) folds into that packet's entry in place: count + 1, lastAt = now, and 'log' is emitted
   * with the updated entry. Anything else is a new entry that stays open; a third different packet closes the run
   * of the characteristic seen least recently.
   * @param {string} uuid @param {string} text @param {string} hex
   */
  #logNotification(uuid, text, hex) {
    const now = this.#now();
    const runs = this.#runs.get(uuid) ?? [];
    const run = runs.find((e) => e.hex === hex && e.text === text);
    if (run) {
      run.count = (run.count ?? 1) + 1;
      run.lastAt = now;
      if (runs[0] !== run) this.#runs.set(uuid, [run, runs[0]]);
      this.emit('log', { ...run });
      return;
    }
    const entry = { seq: ++this.#logSeq, at: now, kind: 'rx', text, uuid, hex };
    this.#runs.set(uuid, runs.length ? [entry, runs[0]] : [entry]);
    this.#append(entry);
  }

  /** Push, trim to the limit (an open run's entry goes last, so its count stays whole), emit 'log' (a copy). */
  #append(entry) {
    this.#log.push(entry);
    while (this.#log.length > this.#logLimit) {
      const open = new Set([...this.#runs.values()].flat());
      const i = this.#log.findIndex((e) => !open.has(e));
      const [gone] = this.#log.splice(Math.max(0, i), 1);
      const runs = this.#runs.get(gone.uuid);
      if (runs?.includes(gone)) this.#runs.set(gone.uuid, runs.filter((e) => e !== gone));
    }
    this.emit('log', { ...entry });
  }

  /**
   * Timer bound to the current link: cleared on teardown, ignored once the link changed.
   * @param {() => any} fn may be async; errors are logged
   * @param {number} ms
   * @returns {any} timer id
   */
  _setTimer(fn, ms) {
    const epoch = this.#epoch;
    const id = this.#setTimeout(() => {
      this.#linkTimers.delete(id);
      if (epoch !== this.#epoch) return;
      this.#guard(fn);
    }, ms);
    this.#linkTimers.add(id);
    return id;
  }

  /** @param {any} id a _setTimer() id (null/undefined ignored) */
  _clearTimer(id) {
    if (id === null || id === undefined) return;
    this.#clearTimeout(id);
    this.#linkTimers.delete(id);
  }

  // --- hooks (overridden by subclasses) ---------------------------------------------------------

  /** @returns {object} requestDevice() options */
  _requestOptions() { return { acceptAllDevices: true }; }

  /** Choose the protocol, read, subscribe. Throw SetupError for an unsupported device. */
  async _setup() {}

  /** The link went down (drop, reset, disconnect, new attempt): forget per-connection state. */
  _onLinkDown() {}

  /** A different BluetoothDevice was picked: forget per-device caches. */
  _onNewDevice() {}

  // --- connection flows -------------------------------------------------------------------------

  /** Start a new flow: supersede the reconnect loop, pending pauses and any half-built link. */
  #newFlow() {
    this.#stopReconnect();
    this.#cancelPauses();
    this.#cancelAdvertWait();
    if (this.#state !== 'connected') this.#abortLink();
    return ++this.#flow;
  }

  /**
   * Make this object the one user of `device`. @returns {string|null} why not, or null when claimed
   * (another BleDevice that is not resting keeps it: two queues on one link would collide).
   */
  #claim(device) {
    const owner = OWNERS.get(device);
    if (owner && owner !== this && !RESTING_STATES.has(owner.state)) {
      return `${device.name || 'This device'} is already connected as the ${owner._noun}. Disconnect it there first.`;
    }
    OWNERS.set(device, this);
    return null;
  }

  #androidVersion() {
    return this.#android !== undefined ? this.#android : detectAndroidVersion();
  }

  async #afterChooser(flow, request, previous) {
    let device;
    try {
      device = await request;
    } catch (err) {
      if (flow !== this.#flow) return false;
      const { text, cancelled, code } = chooserError(err, this.#androidVersion());
      this.#lastError = text;
      this.#errorCode = code;
      if (!RESTING_STATES.has(previous)) {
        this.#wanted = false; // the chooser interrupted a reconnect loop that #newFlow() stopped
        this.#unwatchDevice();
      }
      if (cancelled) {
        this._log('info', text);
        this.#setState(RESTING_STATES.has(previous) ? previous : 'disconnected');
        return false;
      }
      this.#fail(text, { code });
      return false;
    }
    if (flow !== this.#flow) return false;
    if (!device || !device.gatt) {
      this.#fail('The browser returned no usable Bluetooth device.', { code: 'gatt' });
      return false;
    }
    const busy = this.#claim(device);
    if (busy) {
      if (!RESTING_STATES.has(previous)) {
        this.#wanted = false;
        this.#unwatchDevice();
      }
      this.#fail(busy, { code: 'gatt' });
      return false;
    }
    this.#attach(device);
    this.#wanted = true;
    this.#lastError = null;
    this.#errorCode = null;
    this.#setState('connecting');
    return this.#connectWithBudget(flow, { silent: false, resting: 'error' });
  }

  async #manualReconnect(flow, device) {
    const busy = this.#claim(device);
    if (busy) {
      this.#fail(busy, { code: 'gatt' });
      return false;
    }
    this.#attach(device);
    this.#wanted = true;
    this.#lastError = null;
    this.#errorCode = null;
    this._log('info', `Reconnecting to ${this.#label()} (no chooser)`);
    this.#setState('connecting');
    return this.#connectWithBudget(flow, { silent: false, resting: 'error' });
  }

  async #silentReconnect(flow, id) {
    const resting = this.#state === 'idle' ? 'idle' : 'disconnected';
    let device = this.#device && (!id || this.#device.id === id) ? this.#device : null;
    if (!device) device = await this.#findPermittedDevice(id);
    if (flow !== this.#flow || !device) return false;
    if (typeof device.watchAdvertisements === 'function') {
      const seen = await this.#waitForAdvertisement(device);
      if (flow !== this.#flow) return false;
      if (seen === false) {
        this.#lastError = `${device.name || 'The device'} is not advertising (asleep or out of range).`;
        this.#errorCode = 'timeout';
        this._log('info', this.#lastError);
        return false;
      }
    }
    const busy = this.#claim(device);
    if (busy) {
      this.#lastError = busy;
      this.#errorCode = 'gatt';
      this._log('info', busy);
      return false;
    }
    this.#attach(device);
    this.#wanted = true;
    this._log('info', `Silent reconnect to ${this.#label()}`);
    this.#setState('connecting');
    return this.#connectWithBudget(flow, { silent: true, resting });
  }

  async #findPermittedDevice(id) {
    const bt = this.#bluetooth;
    if (!id) return null;
    if (!bt || typeof bt.getDevices !== 'function') {
      this._log('info', 'Silent reconnect unavailable: navigator.bluetooth.getDevices() is behind a Chrome flag. '
        + 'Pick the device in the chooser.');
      return null;
    }
    try {
      const devices = await this.#withTimeout(bt.getDevices(), BLE_TIMING.getDevicesTimeout, 'getDevices()');
      const found = (Array.isArray(devices) ? devices : []).find((d) => d && d.id === id) || null;
      if (!found) this._log('info', 'The saved device is not permitted any more; pick it in the chooser');
      return found;
    } catch (err) {
      this._log('error', `getDevices() failed: ${describeError(err)}`);
      return null;
    }
  }

  /**
   * Cancelled by the next connect() / reconnectKnown() / disconnect(), so no scan, listener or
   * timer outlives the flow that started it.
   * @returns {Promise<true|false|'unsupported'|'aborted'>} seen / timeout / API failed / cancelled
   */
  #waitForAdvertisement(device) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    return new Promise((resolve) => {
      let done = false;
      let timer = null;
      let cancel = null;
      const finish = (value) => {
        if (done) return;
        done = true;
        if (this.#advertCancel === cancel) this.#advertCancel = null;
        this.#clearTimeout(timer);
        try { device.removeEventListener('advertisementreceived', onAdvert); } catch { /* ignore */ }
        try { controller?.abort(); } catch { /* ignore */ }
        resolve(value);
      };
      cancel = () => finish('aborted');
      this.#cancelAdvertWait();
      this.#advertCancel = cancel;
      const onAdvert = () => finish(true);
      device.addEventListener('advertisementreceived', onAdvert);
      timer = this.#setTimeout(() => finish(false), BLE_TIMING.advertisementWait);
      Promise.resolve()
        .then(() => device.watchAdvertisements(controller ? { signal: controller.signal } : undefined))
        .catch((err) => {
          if (!done) this._log('info', `watchAdvertisements() failed (${describeError(err)}); trying to connect anyway`);
          finish('unsupported');
        });
    });
  }

  #cancelAdvertWait() {
    const cancel = this.#advertCancel;
    this.#advertCancel = null;
    if (cancel) cancel();
  }

  /**
   * The budgeted connect of connect(), reconnect() and reconnectKnown() (see the header): attempts
   * 1 s apart, at most 1 + connectRetries, all inside one 20 s budget.
   * @returns {Promise<boolean>} connected
   */
  async #connectWithBudget(flow, { silent, resting }) {
    const budget = { flow, deadline: this.#now() + BLE_TIMING.connectBudget };
    let result = null;
    let outOfTime = false;
    for (let attempt = 0; ; attempt++) {
      if (flow !== this.#flow) return false;
      this.#budget = budget;
      try {
        result = await this.#attempt();
      } finally {
        if (this.#budget === budget) this.#budget = null;
      }
      if (flow !== this.#flow) return false;
      if (result.ok) return this.#online(flow);
      if (result.fatal) {
        this.#wanted = false;
        this.#unwatchDevice();
        this.#fail(result.message, { silent, resting, code: result.code });
        return false;
      }
      if (result.evicted) {
        // Chrome dropped the device from its cache: only the chooser brings it back, no silent retry
        const text = this.#evictedText(result.message);
        this.#wanted = false;
        this.#release();
        this.#fail(text, { silent, resting, code: 'gatt' });
        return false;
      }
      if (result.code === 'bt-off') break; // the radio is off: a retry within seconds cannot help
      outOfTime = budget.deadline - this.#now() < BLE_TIMING.connectRetryDelay + BLE_TIMING.minAttempt;
      if (outOfTime || attempt >= BLE_TIMING.connectRetries) break;
      this._log('info', `Connection failed; retrying (${attempt + 1} of ${BLE_TIMING.connectRetries})`);
      await this.#pause(BLE_TIMING.connectRetryDelay);
      if (flow !== this.#flow) return false;
    }
    this.#wanted = false;
    this.#unwatchDevice();
    if (result.code === 'no-service') {
      // the discovery was still incomplete, or showed no usable service, after the silent retries: now a verdict
      this.#fail(result.message, { silent, resting, code: 'no-service' });
      return false;
    }
    let code = 'gatt';
    if (result.code === 'bt-off') code = 'bt-off';
    else if (outOfTime || result.code === 'timeout') code = 'timeout';
    this.#fail(`Could not connect to ${this.#label()}: ${result.message}. ${this._wakeHint}, then try again.`,
      { silent, resting, code });
    return false;
  }

  /** ms left of the running connect budget (Infinity outside a budgeted connect). */
  #budgetLeft() {
    const b = this.#budget;
    return b && b.flow === this.#flow ? b.deadline - this.#now() : Infinity;
  }

  /**
   * One GATT connect + discovery + subclass setup.
   * @returns {Promise<object>} { ok } | { fatal, code: 'no-service', message } (a verdict) |
   *   { code: 'no-service', message, unsure: true } (incomplete discovery of a device never set up: retried
   *   inside the budget, a verdict after it) | { code: 'timeout'|'bt-off'|'gatt', message, evicted? }
   *   (evicted: gatt.connect() said "no longer in range", only the chooser can help)
   */
  async #attempt() {
    const device = this.#device;
    this.#abortLink();
    const epoch = this.#epoch;
    this.#watchDevice();
    let linking = true; // still in gatt.connect()
    let complete = true; // the discovery listed every service and characteristic table
    try {
      const left = this.#budgetLeft();
      if (left <= 0) throw new LinkError('the connection time is used up', { timedOut: true });
      this._log('info', `Connecting to ${this.#label()} (GATT)`);
      const server = await this.#queue.run(() => device.gatt.connect(), {
        timeoutMs: Math.min(BLE_TIMING.connectTimeout, left), label: 'GATT connect', retries: 0,
      });
      linking = false;
      this.#check(epoch);
      this.#linkUp = true;
      complete = await this.#discover(server || device.gatt);
      this.#check(epoch);
      await this._setup();
      this.#check(epoch);
      this.#proven = true;
      this.#lastRxAt = this.#now();
      this.#armWatchdog();
      return { ok: true };
    } catch (err) {
      const stale = epoch !== this.#epoch;
      // "Not a supported device" is a verdict only when the link was still alive while we looked;
      // a link that died during discovery leaves an empty or partial table, which proves nothing.
      const linkAlive = !stale && this.#linkUp && device.gatt?.connected !== false;
      if (!stale) {
        this.#epoch++;
        this.#teardownLink();
        this.#closeLink();
      }
      if (err instanceof SetupError && linkAlive) {
        // Chrome on Android reports a failed discovery (GATT 129/133) as an empty table ("No Services found in
        // device.") on a live link. So a device set up before in this page life is only retried (the budget, the
        // reconnect loop), and a device never set up gets its verdict once its tables were complete, or once
        // the silent retries of the budget still found nothing usable.
        if (this.#proven) {
          const why = 'its services were not found this time (the discovery failed)';
          if (this.#wanted) this._log('error', `Connection attempt failed: ${why}`);
          return { ok: false, code: 'gatt', message: why };
        }
        if (!complete) {
          if (this.#wanted) this._log('error', `Connection attempt failed: ${sentence(err.message)} (incomplete discovery)`);
          return { ok: false, code: 'no-service', message: err.message, unsure: true };
        }
        return { fatal: true, code: 'no-service', message: err.message };
      }
      let message;
      if (stale || err instanceof SetupError) message = 'the connection dropped during setup';
      else if (err instanceof LinkError || err instanceof GattTimeoutError) message = sentence(err.message);
      else message = sentence(describeError(err));
      let code = 'gatt';
      if (err instanceof GattTimeoutError || err?.timedOut === true) code = 'timeout';
      else if (BT_OFF_RE.test(describeError(err))) code = 'bt-off';
      if (this.#wanted) this._log('error', `Connection attempt failed: ${message}`);
      // only the connect itself: an operation failing with this text is a link loss (LinkError, retried)
      const evicted = linking && !stale && err?.name === 'NetworkError' && NOT_IN_RANGE_RE.test(String(err?.message || ''));
      return evicted ? { ok: false, code, message, evicted: true } : { ok: false, code, message };
    }
  }

  #check(epoch) {
    if (epoch !== this.#epoch) throw new LinkError('The connection attempt was superseded');
  }

  /**
   * Discover the GATT tree of the current link (#chars, #tree).
   * @returns {Promise<boolean>} complete: false when the service list came back empty ("No Services found in
   *   device.": also what Android reports after a failed discovery) or a characteristic list failed
   */
  async #discover(server) {
    let services = [];
    let complete = true;
    try {
      services = await this.#op(() => server.getPrimaryServices(), {
        label: 'Discover services', timeoutMs: BLE_TIMING.discoveryTimeout,
      });
    } catch (err) {
      if (err instanceof LinkError) throw err;
      if (err?.name !== 'NotFoundError' && err?.name !== 'SecurityError') throw err;
      if (err.name === 'NotFoundError') complete = false;
      this._log('info', `No accessible service (${describeError(err)})`);
    }
    const chars = new Map();
    const tree = [];
    for (const service of Array.isArray(services) ? services : []) {
      const suuid = canonicalUuid(service.uuid) || String(service.uuid);
      const node = { uuid: suuid, name: nameOf(suuid), characteristics: [] };
      let list = [];
      try {
        list = await this.#op(() => service.getCharacteristics(), {
          label: `Discover ${node.name}`, timeoutMs: BLE_TIMING.discoveryTimeout,
        });
      } catch (err) {
        if (err instanceof LinkError) throw err;
        complete = false;
        this._log('info', `${node.name}: no accessible characteristic (${describeError(err)})`, { uuid: suuid });
      }
      for (const c of Array.isArray(list) ? list : []) {
        const cuuid = canonicalUuid(c.uuid) || String(c.uuid);
        const properties = PROPERTY_NAMES.filter((k) => c.properties?.[k] === true);
        node.characteristics.push({ uuid: cuuid, name: nameOf(cuuid), properties });
        if (!chars.has(cuuid)) chars.set(cuuid, { characteristic: c, service: suuid, properties });
      }
      tree.push(node);
    }
    this.#chars = chars;
    this.#tree = tree;
    this._log('info', `Services: ${tree.map((s) => s.name).join(', ') || 'none'}`);
    return complete;
  }

  /**
   * A setup finished: go 'connected', unless the link went down meanwhile (also from inside an
   * 'info' listener). Then the flow never stays in 'connecting'/'reconnecting': it reconnects.
   * @param {number} flow the flow whose setup finished
   * @returns {boolean} connected
   */
  #online(flow) {
    const epoch = this.#epoch;
    const linkOk = () => flow === this.#flow && epoch === this.#epoch && this.#linkUp && this.#wanted;
    if (linkOk()) {
      this.#lastError = null;
      this.#errorCode = null;
      this._log('info', `Connected to ${this.#label()}`);
      this._emitInfo(); // listeners run synchronously and may disconnect() or close the link
    }
    if (flow !== this.#flow) return false; // superseded: the new flow owns the state
    if (linkOk()) {
      this.#firstPending = this.#kind === 'bike';
      this.#setState('connected');
      return this.#state === 'connected';
    }
    this.#abortLink();
    if (!this.#wanted) {
      this.#setState('disconnected');
      return false;
    }
    this.#lastError = `Connection lost. ${this._wakeHint}.`;
    this._log('error', this.#lastError);
    this.#startReconnect();
    return false;
  }

  #fail(text, { silent = false, resting = 'error', code } = {}) {
    this.#lastError = text;
    if (code !== undefined) this.#errorCode = code;
    this._log('error', text);
    this.#setState(silent ? resting : 'error');
    if (!silent) this.emit('error', text);
  }

  // --- link loss and the reconnect loop -----------------------------------------------------------

  #onGattDisconnected = () => {
    if (!this.#linkUp) return; // our own disconnect(), or no link of ours
    if (this.#device?.gatt?.connected) return; // stale event from an earlier link
    this.#linkUp = false;
    if (this.#state === 'connected') {
      this.#lost(`Connection lost. ${this._wakeHint}.`);
    } else {
      this.#epoch++; // a connection attempt is running: make it fail (and retry)
      this.#teardownLink();
    }
  };

  #lost(reason) {
    this.#epoch++;
    this.#teardownLink();
    this.#lastError = reason;
    this._log('error', reason);
    if (this.#wanted) this.#startReconnect();
    else this.#setState('disconnected');
  }

  /** While connected: a GATT operation hung. Close the link (Chrome then rejects it) and reconnect. */
  #resetLink(reason) {
    this.#epoch++;
    this.#teardownLink();
    this.#closeLink();
    this.#lastError = reason;
    if (this.#wanted) this.#startReconnect();
    else this.#setState('disconnected');
  }

  #startReconnect() {
    this.#stopReconnect();
    const run = {
      flow: ++this.#flow, startedAt: this.#now(), attempt: 0, timer: null, nextAt: null, running: false, waiters: [],
    };
    this.#reconnect = run;
    this.#setState('reconnecting');
    // a 'state' listener may have stopped the loop (disconnect()) or started its first attempt
    // (reconnect()): that attempt plans the next one itself, so a timer here would run a 2nd loop
    if (this.#reconnect === run && !run.running && run.timer === null) this.#scheduleReconnect(run);
  }

  /** Plan the next attempt and announce it ('retry'); the last window of the 5 minutes only gives up. */
  #scheduleReconnect(run) {
    const elapsed = this.#now() - run.startedAt;
    const limited = !this.#retryForever;
    if (limited && elapsed >= BLE_TIMING.giveUpAfter) {
      this.#giveUp(run);
      return;
    }
    const delays = BLE_TIMING.reconnectDelays;
    const delay = delays[Math.min(run.attempt, delays.length - 1)];
    if (limited && elapsed + delay >= BLE_TIMING.giveUpAfter) {
      this.#armReconnect(run, BLE_TIMING.giveUpAfter - elapsed, null);
      return;
    }
    this.#armReconnect(run, delay, this.#now() + delay);
    this.emit('retry', { attempt: run.attempt + 1, nextRetryAt: run.nextAt, errorCode: this.#errorCode });
  }

  /**
   * The loop's one timer: the next attempt at nextAt, or (nextAt null) the wait for the give-up, which
   * gives up when it fires even if the wall clock (now()) reads short of the mark: timers run on a
   * monotonic clock, so a slewed or stepped-back Date.now() must not start an unannounced attempt.
   */
  #armReconnect(run, delay, nextAt) {
    run.nextAt = nextAt;
    run.timer = this.#setTimeout(() => {
      run.timer = null;
      run.nextAt = null;
      if (nextAt === null && !this.#retryForever) this.#guard(() => this.#giveUp(run));
      else this.#guard(() => this.#reconnectTick(run));
    }, Math.max(0, delay));
  }

  async #reconnectTick(run) {
    if (this.#reconnect !== run || run.running) return;
    if (!this.#retryForever && this.#now() - run.startedAt >= BLE_TIMING.giveUpAfter) {
      this.#giveUp(run);
      return;
    }
    run.attempt++;
    run.running = true;
    run.nextAt = null;
    this._log('info', `Reconnect attempt ${run.attempt}`);
    let result;
    try {
      result = await this.#attempt();
    } finally {
      run.running = false;
    }
    if (this.#reconnect === run && run.flow === this.#flow) {
      if (result.ok) {
        this.#reconnect = null;
        this.#online(run.flow);
      } else if (result.fatal) {
        this.#reconnect = null;
        this.#wanted = false;
        this.#unwatchDevice();
        this.#fail(result.message, { code: result.code });
      } else if (result.evicted) {
        // Chrome dropped the device from its cache: retrying (even forever, mid-ride) cannot succeed until a
        // chooser scan sees it again, so stop and release it: the UI offers the chooser (BRIEF §3.3)
        this.#reconnect = null;
        this.#wanted = false;
        const text = this.#evictedText(result.message);
        this.#release();
        this.#fail(text, { silent: true, resting: 'disconnected', code: 'gatt' });
        this.emit('error', text);
      } else {
        this.#errorCode = result.code;
        this.#scheduleReconnect(run);
      }
    }
    this.#releaseWaiters(run);
  }

  /** "Reconnect now" while the loop runs: start the next attempt at once (or join the running one). */
  #reconnectNow(run) {
    const done = new Promise((resolve) => run.waiters.push(resolve));
    if (!run.running) {
      if (run.timer !== null) this.#clearTimeout(run.timer);
      run.timer = null;
      run.nextAt = null;
      this._log('info', 'Reconnect requested: trying now');
      this.#guard(() => this.#reconnectTick(run));
    }
    return done;
  }

  /** Resolve reconnect() calls waiting on this loop's attempt. */
  #releaseWaiters(run) {
    const waiters = run.waiters;
    run.waiters = [];
    const ok = this.#state === 'connected';
    for (const resolve of waiters) resolve(ok);
  }

  #giveUp(run) {
    if (this.#reconnect !== run) return;
    this.#reconnect = null;
    this.#wanted = false;
    this.#abortLink();
    this.#unwatchDevice();
    const text = `The ${this._noun} did not come back within 5 minutes. ${this._wakeHint}, then connect again.`;
    this.#lastError = text;
    this._log('error', text);
    this.#setState('disconnected');
    this.emit('error', text);
    this.#releaseWaiters(run);
  }

  #stopReconnect() {
    const run = this.#reconnect;
    this.#reconnect = null;
    if (!run) return;
    if (run.timer !== null) this.#clearTimeout(run.timer);
    run.timer = null;
    run.nextAt = null;
    this.#releaseWaiters(run);
  }

  // --- link plumbing ------------------------------------------------------------------------------

  #attach(device) {
    if (this.#device === device) return;
    this.#abortLink();
    this.#unwatchDevice();
    this.#device = device;
    this.#queue = new GattQueue({
      timeoutMs: BLE_TIMING.opTimeout, setTimeout: this.#setTimeout, clearTimeout: this.#clearTimeout,
    });
    this.#suspect = new Set();
    this.#tree = [];
    this.#lastDataAt = null;
    this.#proven = false;
    this.#guard(() => this._onNewDevice());
    this._log('info', `Selected ${this.#label()}`);
  }

  /**
   * Let go of the held BluetoothDevice (evicted from Chrome's cache, or forgotten): canReconnect turns false and
   * per-device state goes, as if it had never been picked. The GATT tree stays for diagnostics (forget() clears it).
   */
  #release() {
    const device = this.#device;
    this.#abortLink();
    this.#unwatchDevice();
    if (!device) return;
    if (OWNERS.get(device) === this) OWNERS.delete(device);
    this.#device = null;
    this.#queue = null;
    this.#suspect = new Set();
    this.#lastDataAt = null;
    this.#proven = false;
    this.#guard(() => this._onNewDevice());
  }

  /** lastError of an evicted device ("…no longer in range"): it has to be picked in the chooser again. */
  #evictedText(message) {
    return `${this.#label()} has to be picked in the list again: Chrome no longer knows it (${sentence(message)}). `
      + `${this._wakeHint}, then connect.`;
  }

  #watchDevice() {
    const device = this.#device;
    if (!device || this.#watched === device) return;
    this.#unwatchDevice();
    device.addEventListener('gattserverdisconnected', this.#onGattDisconnected);
    this.#watched = device;
  }

  #unwatchDevice() {
    const device = this.#watched;
    this.#watched = null;
    if (!device) return;
    try {
      device.removeEventListener('gattserverdisconnected', this.#onGattDisconnected);
    } catch { /* ignore */ }
  }

  /** Invalidate the current link: listeners, timers, queued operations, then close it. */
  #abortLink() {
    this.#epoch++;
    this.#teardownLink();
    this.#closeLink();
  }

  #teardownLink() {
    for (const { target, type, fn } of this.#listeners) {
      try { target.removeEventListener(type, fn); } catch { /* stale object */ }
    }
    this.#listeners = [];
    for (const id of this.#linkTimers) this.#clearTimeout(id);
    this.#linkTimers.clear();
    this.#queue?.clear();
    this.#chars = new Map();
    this.#guard(() => this._onLinkDown());
  }

  #closeLink() {
    this.#linkUp = false;
    const gatt = this.#device?.gatt;
    if (!gatt || typeof gatt.disconnect !== 'function') return;
    try {
      gatt.disconnect(); // also cancels a pending connect (AbortError) and rejects stuck operations
    } catch (err) {
      this._log('error', `disconnect() failed: ${describeError(err)}`);
    }
  }

  #removeListener(target, type, fn) {
    try { target.removeEventListener(type, fn); } catch { /* ignore */ }
    this.#listeners = this.#listeners.filter((l) => !(l.target === target && l.type === type && l.fn === fn));
  }

  /**
   * Run one GATT operation through the device queue, tied to the current link. A failure caused by
   * the link dying becomes a LinkError even when it beats the 'gattserverdisconnected' event (both
   * come from the browser process, in either order), so callers never mistake it for "absent".
   * Inside a budgeted connect the timeout is also cut at the budget; such a cut is a timed-out
   * LinkError that does not make the characteristic "suspect".
   */
  async #op(fn, { label, timeoutMs = BLE_TIMING.opTimeout, uuid = null, essential = false } = {}) {
    const epoch = this.#epoch;
    if (!this.#linkUp || !this.#queue) throw new LinkError(`${label}: not connected`);
    const left = this.#budgetLeft();
    if (left <= 0) throw new LinkError(`${label}: the connection time is used up`, { timedOut: true });
    const ms = Math.min(timeoutMs, left);
    let value;
    try {
      value = await this.#queue.run(fn, { timeoutMs: ms, label });
    } catch (err) {
      if (epoch !== this.#epoch || err instanceof GattQueueClearedError) throw new LinkError(`${label}: link closed`);
      if (err instanceof GattTimeoutError) {
        if (ms < timeoutMs) throw new LinkError(`${label}: the connection time ran out`, { timedOut: true });
        throw this.#hung(uuid, label, essential);
      }
      if (this.#linkGone(err)) throw new LinkError(`${label}: ${sentence(describeError(err))}`);
      throw err;
    }
    if (epoch !== this.#epoch) throw new LinkError(`${label}: link closed`);
    return value;
  }

  /** @returns {boolean} the error means the link is gone, not that the attribute failed */
  #linkGone(err) {
    if (this.#device?.gatt?.connected === false) return true;
    return err?.name === 'NetworkError' && LINK_GONE_RE.test(String(err?.message || ''));
  }

  #hung(uuid, label, essential = false) {
    if (uuid && !essential) this.#suspect.add(uuid);
    const text = `${label} timed out; the Bluetooth link looks stuck`;
    this._log('error', text, uuid ? { uuid } : {});
    if (this.#state === 'connected') this.#resetLink(`${text}. Reconnecting.`);
    return new LinkError(text, { timedOut: true });
  }

  #onValue(epoch, uuid, name, event, handler) {
    const dv = event?.target?.value; // read synchronously: the next packet replaces it
    if (epoch !== this.#epoch || !dv) return;
    this.#lastRxAt = this.#now();
    const hex = toHex(dv);
    let summary = null;
    try {
      summary = handler(dv);
    } catch (err) {
      this._log('error', `${name}: handler failed (${describeError(err)})`, { uuid, hex });
      return;
    }
    this.#logNotification(uuid, typeof summary === 'string' && summary ? `${name}: ${summary}` : name, hex);
  }

  #armWatchdog() {
    const tick = () => {
      if (this.#state === 'connected' && this.#now() - this.#lastRxAt >= BLE_TIMING.watchdog) {
        this.#guard(() => this.#healthCheck());
      }
      this._setTimer(tick, BLE_TIMING.watchdog);
    };
    this._setTimer(tick, BLE_TIMING.watchdog);
  }

  async #healthCheck() {
    const uuid = HEALTH_CHECK_UUIDS.find((u) => this.#chars.get(u)?.properties.includes('read') && !this.#suspect.has(u));
    if (!uuid) return;
    const silent = Math.round((this.#now() - this.#lastRxAt) / 1000);
    this._log('info', `No notification for ${silent} s; checking the link`);
    try {
      await this.#op(() => this.#chars.get(uuid).characteristic.readValue(), {
        label: `Health check (${nameOf(uuid)})`, uuid,
      });
      this.#lastRxAt = this.#now();
    } catch (err) {
      if (err instanceof LinkError || this.#state !== 'connected') return;
      this._log('error', `Health check failed (${describeError(err)}); reconnecting`);
      this.#resetLink(`The link stopped answering. ${this._wakeHint}.`);
    }
  }

  #pause(ms) {
    return new Promise((resolve) => {
      const entry = { id: null, resolve };
      entry.id = this.#setTimeout(() => {
        this.#pauses.delete(entry);
        resolve(true);
      }, ms);
      this.#pauses.add(entry);
    });
  }

  #cancelPauses() {
    for (const entry of this.#pauses) {
      this.#clearTimeout(entry.id);
      entry.resolve(false);
    }
    this.#pauses.clear();
  }

  #withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
      const timer = this.#setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
      Promise.resolve(promise).then(
        (v) => { this.#clearTimeout(timer); resolve(v); },
        (e) => { this.#clearTimeout(timer); reject(e); },
      );
    });
  }

  #guard(fn) {
    try {
      const result = fn();
      if (result && typeof result.then === 'function') {
        result.then(undefined, (err) => this._log('error', `Internal error: ${describeError(err)}`));
      }
    } catch (err) {
      this._log('error', `Internal error: ${describeError(err)}`);
    }
  }

  #label() {
    return this.#device?.name || `the ${this._noun}`;
  }

  #setState(next) {
    if (next === this.#state) return;
    this.#state = next;
    this.emit('state', next);
  }
}
