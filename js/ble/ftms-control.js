// The FTMS Control Point (0x2AD9) for a machine (stage 5, ARCHITECTURE §10 D54): Request Control once per link, one
// command at a time, each answered by its 0x80 indication within 5 s, "control not permitted" asked again once. An
// urgent command (the treadmill's Stop) does not wait for the queue: commands not yet sent are dropped and the one
// waiting for its answer stops waiting, then Stop goes out. Used by js/ble/machine.js through BleDevice's protected
// members (_subscribe, _write, _props, _isSuspect, _setTimer, _clearTimer, _log); bike.js keeps its own copy.

import { CHR } from './uuids.js';
import { parseControlPointResponse, cmd, OP_CODES } from './protocols/ftms.js';

const ANSWER_MS = 5000;           // a command's answer window, from the end of its write
const TIMEOUTS_BEFORE_DISABLE = 2; // never answers: no control on this device
const OP_NAMES = Object.freeze(Object.fromEntries(Object.entries(OP_CODES).map(([k, v]) => [v, k])));
const CANCELLED = Object.freeze({ cancelled: true });
const noop = () => {};

/** One device's control point. Never rejects: a command resolves true (done) or false. */
export class FtmsControl {
  #host;
  #gen = 0;             // bumped by an urgent command and by a link drop: queued commands of older gens are not sent
  #link = 0;            // bumped by a link drop only
  #indicating = false;
  #subscribing = null;  // the indication subscription in progress
  #hasControl = false;
  #chain = Promise.resolve();
  #waiter = null;       // { opCode, resolve, timer }
  #timeouts = 0;
  #disabled = false;

  /** @param {object} host a BleDevice subclass (machine.js) */
  constructor(host) {
    this.#host = host;
  }

  /** @returns {boolean} the control point can be written and indicates, and has not been given up on */
  get usable() {
    const props = this.#host._props(CHR.FTMS_CONTROL_POINT);
    return props.includes('write') && props.includes('indicate')
      && !this.#host._isSuspect(CHR.FTMS_CONTROL_POINT) && !this.#disabled;
  }

  /** @returns {boolean} the machine never answered: control is off for this device */
  get disabled() { return this.#disabled; }

  /** The link went down: control and indications are asked for again on the next link. */
  linkDown() {
    this.#gen++;
    this.#link++;
    this.#indicating = false;
    this.#subscribing = null;
    this.#hasControl = false;
    this.#chain = Promise.resolve();
    this.#timeouts = 0;
    const w = this.#waiter;
    this.#waiter = null;
    w?.resolve(CANCELLED);
  }

  /** A new device: nothing carries over. */
  forget() {
    this.linkDown();
    this.#disabled = false;
  }

  /** Machine Status 0xFF (control permission lost): ask again before the next command. */
  lost() {
    this.#hasControl = false;
  }

  /**
   * Send one command (Request Control first when needed).
   * @param {string} label for the log
   * @param {Uint8Array} bytes from protocols/ftms.js cmd
   * @param {{ urgent?: boolean, alreadyOk?: boolean }} [opts] urgent: jump the queue (Stop); alreadyOk: the machine's
   *   "operation failed" means it was already in that state (Start, Stop, Pause)
   * @returns {Promise<boolean>}
   */
  send(label, bytes, { urgent = false, alreadyOk = false } = {}) {
    if (this.#host.state !== 'connected') return Promise.resolve(this.#notSent(label, 'not connected'));
    if (!this.usable) return Promise.resolve(this.#notSent(label, 'no usable control point'));
    if (urgent) {
      this.#gen++;               // what is queued is not sent
      const w = this.#waiter;    // what waits for its answer stops waiting
      this.#waiter = null;
      w?.resolve(CANCELLED);
      return this.#run(label, bytes, alreadyOk);
    }
    const gen = this.#gen;
    const run = () => (gen === this.#gen ? this.#run(label, bytes, alreadyOk) : this.#notSent(label, 'replaced by Stop'));
    const result = this.#chain.then(run, run);
    this.#chain = result.then(noop, noop);
    return result;
  }

  async #run(label, bytes, alreadyOk) {
    try {
      const res = await this.#procedure(bytes, label);
      if (alreadyOk && res?.resultName === 'operationFailed') {
        this.#host._log('info', `${label}: the machine reports it was already in that state`);
        return true;
      }
      return !!res?.ok;
    } catch (err) {
      this.#host._log('error', `${label} failed: ${err?.message || err}`);
      return false;
    }
  }

  async #procedure(bytes, label) {
    if (!(await this.#ensureControl())) return null;
    let res = await this.#exchange(bytes, label);
    if (res?.resultName === 'controlNotPermitted') {
      this.#hasControl = false;
      if (!(await this.#ensureControl())) return res;
      res = await this.#exchange(bytes, label);
    }
    return res;
  }

  async #ensureControl() {
    if (!this.#indicating) {
      if (!this.#subscribing) {   // one subscription, even when Stop and a queued command both need it
        const link = this.#link;
        const done = this.#host._subscribe(CHR.FTMS_CONTROL_POINT, (dv) => this.#onIndication(dv))
          .then((ok) => {
            if (link !== this.#link) return false;
            this.#indicating = ok === true;
            return this.#indicating;
          }, () => false);
        this.#subscribing = done;
        done.then(() => { if (this.#subscribing === done) this.#subscribing = null; });
      }
      if (!(await this.#subscribing)) return false;
    }
    if (this.#hasControl) return true;
    const res = await this.#exchange(cmd.requestControl(), 'Request Control');
    this.#hasControl = !!res?.ok;
    return this.#hasControl;
  }

  /** Write one command and await its 0x80 indication (the window opens once the write is done). */
  async #exchange(bytes, label) {
    const host = this.#host;
    const link = this.#link;
    const opCode = bytes[0];
    let settle = noop;
    const answer = new Promise((resolve) => { settle = resolve; });
    const waiter = {
      opCode,
      timer: null,
      resolve: (value) => {
        host._clearTimer(waiter.timer);
        waiter.timer = null;
        settle(value);
      },
    };
    this.#waiter = waiter;
    let written = false;
    try {
      written = await host._write(CHR.FTMS_CONTROL_POINT, bytes, { withResponse: true, label: `Control Point: ${label}` });
    } finally {
      if (!written) {
        if (this.#waiter === waiter) this.#waiter = null;
        waiter.resolve(null);
      }
    }
    if (!written) return { ok: false, rejected: true, resultName: 'writeRejected' };
    if (link !== this.#link) return null;
    if (this.#waiter === waiter) {
      waiter.timer = host._setTimer(() => {
        waiter.timer = null;
        if (this.#waiter === waiter) this.#waiter = null;
        settle(null);
      }, ANSWER_MS);
    }
    const res = await answer;
    if (res === CANCELLED || link !== this.#link) return null;
    if (!res) {
      this.#timeouts++;
      host._log('error', `Control Point: no answer to ${label} within ${ANSWER_MS / 1000} s`);
      if (this.#timeouts >= TIMEOUTS_BEFORE_DISABLE) this.#disable();
      return null;
    }
    this.#timeouts = 0;
    host._log('info', `Control Point: ${label} -> ${res.resultName}`);
    return res;
  }

  #onIndication(dv) {
    const res = parseControlPointResponse(dv);
    const waiter = this.#waiter;
    if (waiter && res.requestOpCode === waiter.opCode) {
      this.#waiter = null;
      waiter.resolve(res);
    }
    const op = OP_NAMES[res.requestOpCode] || 'response';
    return `${op} -> ${res.resultName}`;
  }

  #disable() {
    if (this.#disabled) return;
    this.#disabled = true;
    this.#host._log('error', 'The FTMS control point never answers: control is off for this machine');
    this.#host._onControlDisabled?.();
  }

  #notSent(label, why) {
    this.#host._log('info', `${label} not sent: ${why}`);
    return false;
  }
}
