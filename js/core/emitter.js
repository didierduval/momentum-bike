// Tiny synchronous event emitter shared by the BLE, ride and UI layers (works in browsers and Node).
// A throwing listener is caught and logged so one bad subscriber can never break the
// Bluetooth → recorder → UI pipeline.

export class Emitter {
  #listeners = new Map();

  /**
   * Subscribe to an event.
   * @param {string} type
   * @param {(payload: any) => void} fn
   * @returns {() => void} unsubscribe function
   */
  on(type, fn) {
    let set = this.#listeners.get(type);
    if (!set) {
      set = new Set();
      this.#listeners.set(type, set);
    }
    set.add(fn);
    return () => this.off(type, fn);
  }

  /** @param {string} type @param {(payload: any) => void} fn */
  off(type, fn) {
    const set = this.#listeners.get(type);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) this.#listeners.delete(type);
  }

  /**
   * Subscribe for a single emission.
   * @returns {() => void} unsubscribe function (no-op once fired)
   */
  once(type, fn) {
    const off = this.on(type, (payload) => {
      off();
      fn(payload);
    });
    return off;
  }

  /**
   * Call every listener of `type` synchronously, in subscription order. A listener removed by an
   * earlier listener during the same emit is skipped (DOM EventTarget semantics).
   */
  emit(type, payload) {
    const set = this.#listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      if (!set.has(fn)) continue;
      try {
        fn(payload);
      } catch (err) {
        console.error(`[emitter] listener for "${type}" failed`, err);
      }
    }
  }

  /** @param {string} type @returns {number} */
  listenerCount(type) {
    return this.#listeners.get(type)?.size ?? 0;
  }
}
