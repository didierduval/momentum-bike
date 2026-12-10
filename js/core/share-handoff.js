// Links that open in the installed app (2.3.3; PLAN §7.3, ARCHITECTURE §10 D42). The manifest's launch_handler
// (`client_mode: ['focus-existing', 'auto']`) hands a tapped `#/add?z=…&v=1` link to the open Momentum window through
// `window.launchQueue`, without a reload. When the window that gets a link is not the one holding the Web Lock (a
// Chrome tab, or the second window of the app), it posts the code on `BroadcastChannel('momentum-share')` to the lock
// holder, waits for its "got it", and says "Sent to Momentum — switch to the app." — never "Use here", which could take
// the lock in the middle of a ride. The holder keeps the code like a link of its own and opens the add sheet when no
// activity, recovery or onboarding is in the way (js/app.js openPendingShare). Pure apart from the channel handed in,
// so Node tests it with real BroadcastChannels.

import { shareInHash } from './share-code.js';

/** How long the sending window waits for the lock holder's "got it". */
export const HANDOFF_WAIT_MS = 1500;
/** A code taken this recently is the same tap seen twice (boot and the launch queue both see the first launch). */
export const REPEAT_MS = 5000;

const CODE_RE = /^[A-Za-z0-9_-]{8,8192}$/;

/**
 * The channel of a database: 'momentum-share', or 'momentum-share:<db>' for a separate dev database (as the lock).
 * @param {string|null} dbName
 */
export function handoffChannelName(dbName) {
  return dbName ? `momentum-share:${dbName}` : 'momentum-share';
}

/**
 * The share code of a launch's target URL (`launchParams.targetURL`), else null.
 * @param {unknown} targetURL
 * @returns {{ code: string, v: number }|null}
 */
export function launchShare(targetURL) {
  if (typeof targetURL !== 'string' || !targetURL) return null;
  let hash = '';
  try {
    hash = new URL(targetURL).hash;
  } catch {
    return null;
  }
  const found = shareInHash(hash);
  return found?.code ? found : null;
}

/**
 * 3.10: whether a launch's target URL is the Start ride shortcut (the manifest's `./#/ride?go=1`): an open Momentum
 * window takes it too and shows the ride screen, as the Android app does from its icon's shortcut.
 * @param {unknown} targetURL
 */
export function launchRide(targetURL) {
  if (typeof targetURL !== 'string' || !targetURL) return false;
  try {
    return new URL(targetURL).hash === '#/ride?go=1';
  } catch {
    return false;
  }
}

/**
 * A share message from another window, checked: `{ type: 'share', id, code, v }` with a code that could be one.
 * @param {unknown} data
 * @returns {{ id: string, code: string, v: number }|null}
 */
export function shareMessage(data) {
  if (!data || typeof data !== 'object' || data.type !== 'share') return null;
  const { id, code, v } = data;
  if (typeof id !== 'string' || id.length > 64 || typeof code !== 'string' || !CODE_RE.test(code)) return null;
  return { id, code, v: Number.isInteger(v) && v > 0 && v < 1000 ? v : 1 };
}

/**
 * Whether `code` is the one taken last, less than REPEAT_MS ago.
 * @param {{ code: string, at: number }|null} last
 * @param {string} code
 * @param {number} now
 */
export function isRepeat(last, code, now) {
  return !!last && last.code === code && now - last.at >= 0 && now - last.at < REPEAT_MS;
}

/**
 * Send a code to the lock holder and wait for its "got it".
 * @param {BroadcastChannel} channel
 * @param {{ code: string, v?: number }} share
 * @param {{ waitMs?: number, id?: string }} [opts]
 * @returns {Promise<boolean>} whether the holder took it
 */
export function sendToHolder(channel, { code, v = 1 }, { waitMs = HANDOFF_WAIT_MS, id = randomId() } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      channel.removeEventListener('message', onMessage);
      resolve(ok);
    };
    const onMessage = (ev) => {
      if (ev?.data?.type === 'ack' && ev.data.id === id) finish(true);
    };
    const timer = setTimeout(() => finish(false), waitMs);
    channel.addEventListener('message', onMessage);
    try {
      channel.postMessage({ type: 'share', id, code, v });
    } catch {
      finish(false);
    }
  });
}

/**
 * The lock holder's side: every share message is answered with a "got it" and handed to `onShare`.
 * @param {BroadcastChannel} channel
 * @param {(share: { code: string, v: number }) => void} onShare
 * @returns {() => void} stop listening
 */
export function listenForShares(channel, onShare) {
  const onMessage = (ev) => {
    const msg = shareMessage(ev?.data);
    if (!msg) return;
    try {
      channel.postMessage({ type: 'ack', id: msg.id });
    } catch { /* the sender times out and keeps the link */ }
    onShare({ code: msg.code, v: msg.v });
  };
  channel.addEventListener('message', onMessage);
  return () => channel.removeEventListener('message', onMessage);
}

function randomId() {
  try {
    return globalThis.crypto.randomUUID();
  } catch {
    return `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

// ---- 2.3.4: a link this version can't read waits for the update -------------------------------------------------------

/** sessionStorage key of a tab's waiting link (js/app.js SHARE_KEY). */
export const SHARE_KEY = 'momentum.share';
/** A kept link is dropped after 7 days. */
export const SHARE_KEEP_MS = 7 * 86_400_000;

/**
 * Keep a link that needs a newer Momentum: it waits in this tab and opens by itself once the app is another version
 * (after the update reloads the page), never again in this one (it would only be refused again).
 * @param {Storage|null} storage sessionStorage
 * @param {{ code: string, v?: number }} share
 * @param {{ appVersion: string, now: number }} opts
 * @returns {boolean} whether it was kept
 */
export function keepForUpdate(storage, { code, v = 1 }, { appVersion, now }) {
  try {
    storage.setItem(SHARE_KEY, JSON.stringify({ code, v, at: now, after: appVersion }));
    return true;
  } catch {
    return false;
  }
}

/**
 * The link this tab keeps, or null: dropped after 7 days, and held back while the app is still the version that
 * could not read it.
 * @param {Storage|null} storage
 * @param {{ appVersion: string, now: number }} opts
 * @returns {{ code: string, v: number }|null}
 */
export function keptShare(storage, { appVersion, now }) {
  try {
    const s = JSON.parse(storage?.getItem(SHARE_KEY) ?? 'null');
    if (typeof s?.code !== 'string' || !s.code || !(now - (Number(s.at) || 0) < SHARE_KEEP_MS)) return null;
    if (typeof s.after === 'string' && s.after === appVersion) return null;
    return { code: s.code, v: Number(s.v) || 1 };
  } catch {
    return null;
  }
}
