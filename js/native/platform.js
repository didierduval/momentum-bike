// The rest of what Chrome gives the page and a WebView does not (ARCHITECTURE §11.3), inside the Android app only:
// downloads (an <a download> click on a blob: or data: link saves the file to Downloads; a calendar file opens in the
// calendar), Web Share with files, the clipboard, speechSynthesis (Android's text-to-speech), the Notifications API
// of the interval alert (Notification.permission / requestPermission, registration.showNotification and
// getNotifications), the screen wake lock, persistent storage, display-mode standalone (the app counts as installed),
// window.open to another site (the browser) and theme-color (the colour behind the status and navigation bars).
// Each piece behaves as the code using it expects from Chrome on Android; the app does the work (Platform.kt).

import { nativeError } from './bridge.js';

/** Bytes of a file per message: a backup of tens of megabytes goes to the app in pieces. */
export const CHUNK_BYTES = 768 * 1024;

const CALENDAR_NAME_RE = /\.ics$/i;
const CALENDAR_TYPE_RE = /^text\/calendar\b/i;
const EXTERNAL_SCHEMES = new Set(['mailto:', 'tel:', 'sms:', 'geo:']);

const domError = (name, message) => nativeError({ name, message });

function define(target, key, value) {
  Object.defineProperty(target, key, { value, configurable: true, writable: true, enumerable: true });
}

/** Fire `type` on `target`: its on<type> handler, then its listeners (what a browser does for its own objects). */
function fire(target, type, extra) {
  const event = new Event(type);
  if (extra) Object.assign(event, extra);
  const handler = target[`on${type}`];
  if (typeof handler === 'function') {
    try {
      handler.call(target, event);
    } catch (err) {
      console.error(`[native] on${type} failed`, err);
    }
  }
  target.dispatchEvent(event);
}

/**
 * @param {Blob} blob
 * @returns {Promise<string>} its bytes in base64
 */
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/**
 * Hand a file to the app in pieces. @returns {Promise<string>} the token app.saveFile / app.openFile / app.share take
 * @param {{ call: Function }} bridge
 * @param {Blob} blob
 * @param {string} name
 * @param {string} [type]
 */
export async function stageFile(bridge, blob, name, type) {
  const { token } = await bridge.call('app.fileBegin', { name: String(name || 'file'), mime: type || blob.type || '' });
  try {
    for (let at = 0; at < blob.size; at += CHUNK_BYTES) {
      await bridge.call('app.fileAppend', { token, data: await blobToBase64(blob.slice(at, at + CHUNK_BYTES)) });
    }
  } catch (err) {
    bridge.call('app.fileDrop', { token }).catch(() => {});
    throw err;
  }
  return token;
}

// ---- downloads ---------------------------------------------------------------------------------------------------

const isDownload = (a) => typeof a?.hasAttribute === 'function' && a.hasAttribute('download')
  && /^(blob|data):/i.test(String(a.href ?? ''));

function installDownloads(bridge, g) {
  const blobs = new Map();   // object URL → its Blob, kept a little past revokeObjectURL() for a save in progress
  const U = g.URL;
  if (typeof U?.createObjectURL === 'function') {
    const create = U.createObjectURL;
    const revoke = U.revokeObjectURL;
    U.createObjectURL = function createObjectURL(obj) {
      const url = create.call(U, obj);
      if (obj && typeof obj.slice === 'function' && typeof obj.size === 'number') blobs.set(url, obj);
      return url;
    };
    U.revokeObjectURL = function revokeObjectURL(url) {
      setTimeout(() => blobs.delete(url), 10_000);
      return revoke.call(U, url);
    };
  }
  const save = (a) => {
    a.saving = saveLink(bridge, a, blobs);   // 4.17.1: whoever clicked it can wait for the app's word (settings.js downloadText)
    a.saving.catch((err) => console.warn('[native] the file was not saved', err));
  };
  const A = g.HTMLAnchorElement;
  if (A?.prototype && typeof A.prototype.click === 'function') {
    const click = A.prototype.click;
    // js/app.js, settings, history…: a hidden <a download> clicked from code, attached or not
    A.prototype.click = function clickOrSave() {
      if (isDownload(this)) {
        save(this);
        return undefined;
      }
      return click.call(this);
    };
  }
  g.document?.addEventListener?.('click', (event) => {
    const a = event.target?.closest?.('a[download]');
    if (!a || event.defaultPrevented || !isDownload(a)) return;
    event.preventDefault();
    save(a);
  });
}

async function saveLink(bridge, a, blobs) {
  const href = String(a.href);
  const blob = blobs.get(href) ?? await (await fetch(href)).blob();
  const name = a.getAttribute('download') || 'download';
  const token = await stageFile(bridge, blob, name, blob.type);
  const calendar = CALENDAR_NAME_RE.test(name) || CALENDAR_TYPE_RE.test(blob.type ?? '');
  await bridge.call(calendar ? 'app.openFile' : 'app.saveFile', { token });
}

// ---- share and clipboard -------------------------------------------------------------------------------------------

/** navigator.canShare as Chrome answers it, any file type allowed (the app shares anything). */
export function canShareData(data) {
  if (!data || typeof data !== 'object') return false;
  const files = data.files === undefined ? [] : Array.from(data.files);
  return files.length > 0 || ['title', 'text', 'url'].some((k) => typeof data[k] === 'string' && data[k] !== '');
}

function installShare(bridge, g) {
  const nav = g.navigator;
  const str = (v) => (typeof v === 'string' ? v : '');
  define(nav, 'canShare', (data) => canShareData(data));
  define(nav, 'share', async (data) => {
    if (!canShareData(data)) throw new TypeError('No known share data fields supplied.');
    const files = [];
    for (const f of Array.from(data.files ?? [])) files.push({ token: await stageFile(bridge, f, f.name, f.type) });
    let url = str(data.url);
    if (url) {
      try {
        url = new URL(url, g.location?.href).href;
      } catch { /* as given */ }
    }
    await bridge.call('app.share', { files, title: str(data.title), text: str(data.text), url });
  });
}

function installClipboard(bridge, g) {
  const nav = g.navigator;
  const writeText = (text) => bridge.call('app.clipboard', { text: String(text) }).then(() => undefined);
  if (nav.clipboard) {
    try {
      define(nav.clipboard, 'writeText', writeText);
      return;
    } catch { /* replaced below */ }
  }
  define(nav, 'clipboard', { writeText, readText: () => Promise.reject(domError('NotAllowedError', 'Read permission denied.')) });
}

// ---- speech ---------------------------------------------------------------------------------------------------------

export class NativeUtterance extends EventTarget {
  constructor(text = '') {
    super();
    this.text = String(text);
    this.lang = '';
    this.voice = null;
    this.volume = 1;
    this.rate = 1;
    this.pitch = 1;
    this.onstart = null;
    this.onend = null;
    this.onerror = null;
    this.onpause = null;
    this.onresume = null;
    this.onmark = null;
    this.onboundary = null;
  }
}

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** speechSynthesis on Android's text-to-speech: one queue, events per utterance, voices once the engine is up. */
export class NativeSpeech extends EventTarget {
  #bridge;
  #voices = [];
  #asked = false;
  #queue = new Map();   // uid → { u, watchdog }, in speaking order
  #seq = 0;

  constructor(bridge) {
    super();
    this.#bridge = bridge;
    this.onvoiceschanged = null;
    bridge.on('tts.start', (m) => {
      const entry = this.#queue.get(m.uid);
      if (entry) fire(entry.u, 'start', { utterance: entry.u, charIndex: 0, elapsedTime: 0 });
    });
    bridge.on('tts.end', (m) => this.#finish(m.uid, 'end'));
    bridge.on('tts.error', (m) => this.#finish(m.uid, 'error', { error: m.error || 'synthesis-failed' }));
    bridge.on('tts.voiceschanged', () => this.#loadVoices());
  }

  get speaking() { return this.#queue.size > 0; }

  get pending() { return this.#queue.size > 1; }

  get paused() { return false; }

  getVoices() {
    if (!this.#asked) {
      this.#asked = true;
      this.#loadVoices();   // 'voiceschanged' once they are in, as in Chrome
    }
    return this.#voices.slice();
  }

  speak(u) {
    if (!(u instanceof NativeUtterance)) {
      throw new TypeError("Failed to execute 'speak' on 'SpeechSynthesis': parameter 1 is not of type 'SpeechSynthesisUtterance'.");
    }
    this.#seq += 1;
    const uid = `u${this.#seq}`;
    const text = String(u.text ?? '');
    // a lost 'end' must not leave `speaking` true for ever (js/ui/scenic.js waits for it)
    const watchdog = setTimeout(() => this.#finish(uid, 'error', { error: 'synthesis-failed' }), 30_000 + text.length * 150);
    this.#queue.set(uid, { u, watchdog });
    if (!text.trim()) {   // the silent unlock of js/ui/feedback.js: nothing to say
      Promise.resolve().then(() => this.#finish(uid, 'end'));
      return;
    }
    this.#bridge.call('tts.speak', {
      uid, text, lang: String(u.lang ?? ''), voice: typeof u.voice?.name === 'string' ? u.voice.name : '',
      rate: num(u.rate, 1), pitch: num(u.pitch, 1), volume: num(u.volume, 1),
    }).catch(() => this.#finish(uid, 'error', { error: 'synthesis-unavailable' }));
  }

  cancel() {
    const entries = [...this.#queue.values()];
    this.#queue.clear();
    entries.forEach(({ u, watchdog }, i) => {
      clearTimeout(watchdog);
      fire(u, 'error', { utterance: u, error: i === 0 ? 'interrupted' : 'canceled', charIndex: 0, elapsedTime: 0 });
    });
    this.#bridge.call('tts.cancel').catch(() => {});
  }

  pause() {}

  resume() {}

  #finish(uid, type, extra) {
    const entry = this.#queue.get(uid);
    if (!entry) return;
    this.#queue.delete(uid);
    clearTimeout(entry.watchdog);
    fire(entry.u, type, { utterance: entry.u, charIndex: 0, elapsedTime: 0, ...extra });
  }

  #loadVoices() {
    this.#bridge.call('tts.voices').then((list) => {
      this.#voices = (Array.isArray(list) ? list : []).map((v) => Object.freeze({
        name: String(v?.name ?? ''), voiceURI: String(v?.name ?? ''), lang: String(v?.lang ?? ''),
        localService: v?.local !== false, default: v?.default === true,
      }));
      fire(this, 'voiceschanged');
    }, () => {});
  }
}

function installSpeech(bridge, g) {
  define(g, 'speechSynthesis', new NativeSpeech(bridge));
  define(g, 'SpeechSynthesisUtterance', NativeUtterance);
}

// ---- notifications --------------------------------------------------------------------------------------------------

function installNotifications(bridge, g) {
  const state = { permission: 'default' };
  class NativeNotification extends EventTarget {
    constructor() {
      super();
      throw new TypeError("Failed to construct 'Notification': Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.");
    }

    static get permission() { return state.permission; }

    static get maxActions() { return 0; }

    static requestPermission(callback) {
      return bridge.call('app.requestNotifyPermission').then((p) => {
        state.permission = p;
        return p;
      }, () => state.permission).then((p) => {
        try {
          callback?.(p);
        } catch { /* the page's callback */ }
        return p;
      });
    }
  }
  define(g, 'Notification', NativeNotification);
  const R = g.ServiceWorkerRegistration;
  if (R?.prototype) {
    define(R.prototype, 'showNotification', function showNotification(title, options = {}) {
      if (state.permission !== 'granted') {
        return Promise.reject(new TypeError('No notification permission has been granted for this origin.'));
      }
      return bridge.call('app.notify', {
        title: String(title ?? ''), body: String(options?.body ?? ''), tag: String(options?.tag ?? ''),
        renotify: options?.renotify === true,
        ...(options?.silent === true ? { silent: true } : {}),   // 3.15: app 1.4.0 posts it without a sound
      }).then(() => undefined);
    });
    define(R.prototype, 'getNotifications', function getNotifications(filter = {}) {
      const tag = String(filter?.tag ?? '');
      return bridge.call('app.notifications', { tag }).then((n) => Array.from({ length: Number(n) || 0 }, () => ({
        tag, title: '', body: '', close: () => { bridge.call('app.closeNotifications', { tag }).catch(() => {}); },
      })));
    });
  }
  bridge.ready.then((info) => {
    if (typeof info?.notify === 'string') state.permission = info.notify;
  }, () => {});
  // the rider may have changed it in Android's settings meanwhile
  g.document?.addEventListener?.('visibilitychange', () => {
    if (g.document.visibilityState !== 'visible') return;
    bridge.call('app.notifyPermission').then((p) => { state.permission = p; }, () => {});
  });
}

// ---- screen, storage, installed, links, bars -------------------------------------------------------------------------

function installWakeLock(bridge, g) {
  const held = new Set();
  let on = false;
  const sync = () => {
    if (held.size > 0 === on) return;
    on = held.size > 0;
    bridge.call('app.screenOn', { on }).catch(() => {});
  };
  const drop = (sentinel) => {
    if (!held.delete(sentinel)) return;
    sentinel.released = true;
    fire(sentinel, 'release');
    sync();
  };
  class NativeWakeLockSentinel extends EventTarget {
    constructor() {
      super();
      this.type = 'screen';
      this.released = false;
      this.onrelease = null;
    }

    release() {
      drop(this);
      return Promise.resolve();
    }
  }
  define(g.navigator, 'wakeLock', {
    request(type = 'screen') {
      if (type !== 'screen') {
        return Promise.reject(new TypeError(`The provided value '${type}' is not a valid enum value of type WakeLockType.`));
      }
      if (g.document?.visibilityState === 'hidden') {
        return Promise.reject(domError('NotAllowedError', 'The requesting page is not visible'));
      }
      const sentinel = new NativeWakeLockSentinel();
      held.add(sentinel);
      sync();
      return Promise.resolve(sentinel);
    },
  });
  // Chrome lets go of every lock when the page is hidden; js/app.js asks again when it is back
  g.document?.addEventListener?.('visibilitychange', () => {
    if (g.document.visibilityState === 'hidden') for (const s of [...held]) drop(s);
  });
}

function installStorage(g) {
  const storage = g.navigator.storage;
  if (!storage) return;
  define(storage, 'persist', () => Promise.resolve(true));   // an app's storage is never evicted
  define(storage, 'persisted', () => Promise.resolve(true));
}

function installDisplayMode(g) {
  const original = g.matchMedia;
  if (typeof original !== 'function') return;
  define(g, 'matchMedia', function matchMedia(query) {
    const m = /^\s*\(\s*display-mode\s*:\s*([a-z-]+)\s*\)\s*$/i.exec(String(query));
    if (!m) return original.call(g, query);
    return {
      matches: m[1].toLowerCase() === 'standalone', media: String(query), onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent() { return false; },
    };
  });
}

function installOpen(bridge, g) {
  const original = g.open;
  define(g, 'open', function open(url, target, features) {
    let href = null;
    try {
      href = new URL(String(url ?? ''), g.location.href);
    } catch { /* not a URL */ }
    const elsewhere = href && ((/^https?:$/.test(href.protocol) && href.origin !== g.location.origin)
      || EXTERNAL_SCHEMES.has(href.protocol));
    if (elsewhere) {
      bridge.call('app.open', { url: href.href }).catch(() => {});
      return null;
    }
    return typeof original === 'function' ? original.call(g, url, target, features) : null;
  });
}

function installBars(bridge, g) {
  const doc = g.document;
  if (!doc?.head || typeof g.MutationObserver !== 'function') return;
  let last = '';
  const sync = () => {
    const color = doc.querySelector('meta[name="theme-color"]')?.getAttribute('content')?.trim() ?? '';
    if (!color || color === last) return;
    last = color;
    bridge.call('app.bars', { color }).catch(() => {});
  };
  new g.MutationObserver(sync).observe(doc.head, { subtree: true, childList: true, attributes: true, attributeFilter: ['content'] });
  sync();
}

/**
 * Put every piece in place; one that fails leaves the others working.
 * @param {{ call: Function, on: Function, ready: Promise<object> }} bridge
 * @param {object} [g] the page's global object
 */
export function installPlatform(bridge, g = globalThis) {
  const pieces = {
    downloads: installDownloads, share: installShare, clipboard: installClipboard, speech: installSpeech,
    notifications: installNotifications, wakeLock: installWakeLock, storage: (_, x) => installStorage(x),
    displayMode: (_, x) => installDisplayMode(x), open: installOpen, bars: installBars,
  };
  for (const [name, install] of Object.entries(pieces)) {
    try {
      install(bridge, g);
    } catch (err) {
      console.error(`[native] ${name} not installed`, err);
    }
  }
}
