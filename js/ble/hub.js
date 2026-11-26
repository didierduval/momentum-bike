// BikeHub: the one bike object views talk to (docs/ARCHITECTURE.md §5, CONTRACT_CHANGES §2.1).
// Forwards the events of the active source (BikeConnection or SimulatedBike, 'retry' included) and
// proxies its members and methods; use(source) swaps the source, then emits 'source' followed by a
// synthetic 'state' and 'info' for the new one. use() does NOT disconnect the previous source (the
// app does that); a swapped-out source keeps its own state (link, device object, retry mode). The
// hub's setRetryForever() mode is applied to every source it uses from then on.

import { Emitter } from '../core/emitter.js';

const FORWARDED = Object.freeze(['state', 'data', 'info', 'log', 'machine-status', 'error', 'retry']);

/** Facade over the active bike source. Events: 'source' plus every FORWARDED event. */
export class BikeHub extends Emitter {
  #source = null;
  #offs = [];
  #retryForever = false;

  /** @param {object|null} [source] initial source (BikeConnection | SimulatedBike) */
  constructor(source = null) {
    super();
    if (source) this.use(source);
  }

  /**
   * Make `source` the active bike: stop forwarding the old one (left as it is), forward the new one,
   * hand it the hub's retry mode, then emit 'source' (the source), 'state' (its state) and 'info'
   * ({ info, capabilities }).
   * @param {object} source
   */
  use(source) {
    if (!source || typeof source.on !== 'function') {
      throw new TypeError('BikeHub.use(): source must be a BikeConnection or SimulatedBike');
    }
    for (const off of this.#offs) off();
    this.#source = source;
    this.#offs = FORWARDED.map((type) => source.on(type, (payload) => {
      if (this.#source === source) this.emit(type, payload);
    }));
    this.#applyRetryForever(source);
    this.emit('source', source);
    if (this.#source !== source) return;
    this.emit('state', source.state);
    if (this.#source !== source) return;
    this.emit('info', { info: source.info, capabilities: source.capabilities });
  }

  /** @returns {object|null} the active source */
  get source() { return this.#source; }

  /** @returns {string} state of the active source ('idle' without one) */
  get state() { return this.#source?.state ?? 'idle'; }

  /** @returns {object|null} info of the active source */
  get info() { return this.#source?.info ?? null; }

  /** @returns {object|null} capabilities of the active source */
  get capabilities() { return this.#source?.capabilities ?? null; }

  /** @returns {string|null} lastError of the active source */
  get lastError() { return this.#source?.lastError ?? null; }

  /** @returns {string|null} lastErrorCode of the active source */
  get lastErrorCode() { return this.#source?.lastErrorCode ?? null; }

  /** @returns {number} reconnectAttempt of the active source (0 without one) */
  get reconnectAttempt() {
    const n = this.#source?.reconnectAttempt;
    return Number.isFinite(n) ? n : 0;
  }

  /** @returns {number|null} nextRetryAt of the active source */
  get nextRetryAt() {
    const at = this.#source?.nextRetryAt;
    return Number.isFinite(at) ? at : null;
  }

  /** @returns {number|null} lastDataAt of the active source */
  get lastDataAt() {
    const at = this.#source?.lastDataAt;
    return Number.isFinite(at) ? at : null;
  }

  /** @returns {boolean} the active source can reconnect without the chooser */
  get canReconnect() { return this.#source?.canReconnect === true; }

  /** @returns {boolean} the active source is the simulator */
  get isSim() { return this.#source?.info?.protocol === 'sim'; }

  /** @param {{ acceptAll?: boolean }} [opts] @returns {Promise<boolean>} */
  connect(opts) { return this.#call('connect', false, opts); }

  /** @returns {Promise<boolean>} reconnect without the chooser ("Reconnect now") */
  reconnect() { return this.#call('reconnect', false); }

  /** @param {string|null} id @returns {Promise<boolean>} */
  reconnectKnown(id) { return this.#call('reconnectKnown', false, id); }

  /** @returns {Promise<void>} */
  disconnect() { return this.#call('disconnect', undefined); }

  /**
   * true while a ride is active: the active source (and every later one) never gives up reconnecting.
   * @param {boolean} on
   */
  setRetryForever(on) {
    this.#retryForever = on === true;
    this.#applyRetryForever(this.#source);
  }

  /** @param {number} level @returns {Promise<boolean>} */
  setResistance(level) { return this.#call('setResistance', false, level); }

  /** @param {number} watts @returns {Promise<boolean>} */
  setTargetPower(watts) { return this.#call('setTargetPower', false, watts); }

  /** @param {{ grade?: number, windSpeed?: number, crr?: number, cw?: number }} params @returns {Promise<boolean>} */
  setSimulation(params) { return this.#call('setSimulation', false, params); }

  /** @returns {Promise<boolean>} */
  startWorkout() { return this.#call('startWorkout', false); }

  /** @returns {Promise<boolean>} */
  pauseWorkout() { return this.#call('pauseWorkout', false); }

  /** @returns {Promise<boolean>} */
  stopWorkout() { return this.#call('stopWorkout', false); }

  /** @returns {object[]} diagnostics log of the active source ([] without one) */
  getLog() {
    const s = this.#source;
    return s && typeof s.getLog === 'function' ? s.getLog() : [];
  }

  /** @returns {object[]} GATT tree of the active source ([] without one) */
  getGattTree() {
    const s = this.#source;
    return s && typeof s.getGattTree === 'function' ? s.getGattTree() : [];
  }

  #applyRetryForever(source) {
    if (!source || typeof source.setRetryForever !== 'function') return;
    try {
      source.setRetryForever(this.#retryForever);
    } catch (err) {
      console.error('[hub] setRetryForever failed', err);
    }
  }

  /** Call a source method; a missing source/method or a throw/rejection resolves to `fallback`. */
  #call(method, fallback, ...args) {
    const s = this.#source;
    if (!s || typeof s[method] !== 'function') return Promise.resolve(fallback);
    try {
      return Promise.resolve(s[method](...args)).catch((err) => {
        console.error(`[hub] ${method} failed`, err);
        return fallback;
      });
    } catch (err) {
      console.error(`[hub] ${method} failed`, err);
      return Promise.resolve(fallback);
    }
  }
}
