// Serialized GATT operation queue (pure; timers injectable for tests).
// Web Bluetooth rejects overlapping GATT operations ("GATT operation already in progress"), and a
// hung operation must never freeze the connection, so every read/write/subscribe goes through here:
// one at a time, each with a timeout, with a single retry for transient "busy" errors.

export class GattTimeoutError extends Error {
  constructor(label, ms) {
    super(`${label || 'GATT operation'} timed out after ${ms} ms`);
    this.name = 'GattTimeoutError';
  }
}

export class GattQueueClearedError extends Error {
  constructor(label) {
    super(`${label || 'GATT operation'} cancelled (connection reset)`);
    this.name = 'GattQueueClearedError';
  }
}

const BUSY_RE = /in progress|busy|already/i;

export class GattQueue {
  #tail = Promise.resolve();
  #generation = 0;
  #pending = 0;
  #opts;

  /**
   * @param {{ timeoutMs?: number, retryDelayMs?: number,
   *           setTimeout?: typeof setTimeout, clearTimeout?: typeof clearTimeout }} [opts]
   */
  constructor(opts = {}) {
    this.#opts = {
      timeoutMs: opts.timeoutMs ?? 6000,
      retryDelayMs: opts.retryDelayMs ?? 150,
      setTimeout: opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimeout: opts.clearTimeout ?? ((id) => clearTimeout(id)),
    };
  }

  /** Number of operations queued or running. */
  get size() {
    return this.#pending;
  }

  /**
   * Run `fn` after every previously queued operation has settled.
   * @template T
   * @param {() => Promise<T>} fn
   * @param {{ timeoutMs?: number, label?: string, retries?: number }} [opts]
   *   retries: extra attempts for transient "operation in progress / busy" errors (default 1)
   * @returns {Promise<T>}
   */
  run(fn, { timeoutMs, label, retries = 1 } = {}) {
    const generation = this.#generation;
    const ms = timeoutMs ?? this.#opts.timeoutMs;
    this.#pending++;
    const task = this.#tail.then(async () => {
      for (let attempt = 0; ; attempt++) {
        if (generation !== this.#generation) throw new GattQueueClearedError(label);
        try {
          return await this.#withTimeout(fn, ms, label);
        } catch (err) {
          const transient = !(err instanceof GattTimeoutError) && BUSY_RE.test(String(err?.message));
          if (!transient || attempt >= retries) throw err;
          await new Promise((r) => this.#opts.setTimeout(r, this.#opts.retryDelayMs));
        }
      }
    });
    const settle = () => { this.#pending--; };
    this.#tail = task.then(settle, settle);
    return task;
  }

  /** Cancel everything not yet started (they reject with GattQueueClearedError). */
  clear() {
    this.#generation++;
  }

  #withTimeout(fn, ms, label) {
    return new Promise((resolve, reject) => {
      const timer = this.#opts.setTimeout(() => reject(new GattTimeoutError(label, ms)), ms);
      Promise.resolve()
        .then(fn)
        .then(
          (v) => { this.#opts.clearTimeout(timer); resolve(v); },
          (e) => { this.#opts.clearTimeout(timer); reject(e); },
        );
    });
  }
}
