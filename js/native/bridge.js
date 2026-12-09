// The web half of the Android app's bridge (ARCHITECTURE §11): the app puts a `MomentumNative` object into Momentum's
// own pages only (never into a frame of another site). A request is JSON text { id, op, args }; it gets one reply,
// { id, ok: true, result } or { id, ok: false, error: { name, message } }, rejected here as a DOMException of that name
// and text, so code written for the browser's own APIs (Web Bluetooth's error texts above all) reads it unchanged.
// Events from the app ({ event, ... }) go to on(event) listeners. In a browser there is no MomentumNative:
// createBridge() returns null and nothing changes.

/**
 * The app's { name, message } as the error a browser API would reject with.
 * @param {{ name?: string, message?: string }|undefined} e
 * @returns {Error}
 */
export function nativeError(e) {
  const name = typeof e?.name === 'string' && e.name ? e.name : 'UnknownError';
  const message = typeof e?.message === 'string' ? e.message : 'The app could not do this.';
  if (name === 'TypeError') return new TypeError(message);
  if (typeof globalThis.DOMException === 'function') return new globalThis.DOMException(message, name);
  return Object.assign(new Error(message), { name });
}

/**
 * @param {object} [port] the object the app injected (postMessage, addEventListener('message') or onmessage)
 * @returns {{ call: (op: string, args?: object) => Promise<any>, on: (event: string, fn: Function) => Function,
 *   ready: Promise<object> }|null} ready: the app's hello (version, protocol, Android version, notification permission)
 */
export function createBridge(port = globalThis.MomentumNative) {
  if (!port || typeof port.postMessage !== 'function') return null;
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();

  const receive = (message) => {
    let msg;
    try {
      msg = JSON.parse(typeof message?.data === 'string' ? message.data : '');
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (typeof msg.event === 'string') {
      for (const fn of [...(listeners.get(msg.event) ?? [])]) {
        try {
          fn(msg);
        } catch (err) {
          console.error(`[native] ${msg.event} listener failed`, err);
        }
      }
      return;
    }
    const waiter = pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id);
    if (msg.ok === true) waiter.resolve(msg.result ?? null);
    else waiter.reject(nativeError(msg.error));
  };
  if (typeof port.addEventListener === 'function') port.addEventListener('message', receive);
  else port.onmessage = receive;

  const call = (op, args = {}) => new Promise((resolve, reject) => {
    seq += 1;
    const id = seq;
    pending.set(id, { resolve, reject });
    try {
      port.postMessage(JSON.stringify({ id, op, args }));
    } catch (err) {
      pending.delete(id);
      reject(err);
    }
  });

  const on = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  };

  // first: the app closes what an earlier page left open (Bluetooth links, speech, the screen kept on)
  const ready = call('hello');
  ready.catch((err) => console.error('[native] the app did not answer', err));
  return { call, on, ready };
}
