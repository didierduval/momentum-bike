// Share links (2.3 F1; ARCHITECTURE §10 D42, PLAN §7.1, §7.3): a workout travels inside the link itself, no account
// and no server. A link is `<app url>#/add?z=<code>&v=1`: `z` = base64url (no padding) of zlib 'deflate' of the UTF-8
// JSON envelope (js/core/share-model.js); 'deflate' rather than 'deflate-raw' because its Adler-32 check refuses a
// damaged link; `v` is the link format (1 = this encoding) and ends every link with a digit, since some link detectors
// drop a final '-' or '_'. Caps before and while decoding: a code ≤ 8,192 characters, the inflated JSON ≤ 64 KiB (the
// reader stops there, so a zip bomb never fills memory), pasted text ≤ 16 KiB. Every failure is a ShareError with a
// reason; nothing else is ever thrown. Pure: no DOM, no storage (CompressionStream, TextEncoder, atob and btoa are
// globals of browsers and Node alike).

/** The link format this app writes and reads. */
export const LINK_VERSION = 1;

/** The caps of D42. */
export const SHARE_CAPS = Object.freeze({
  code: 8192,              // characters of `z`
  inflated: 64 * 1024,     // bytes of JSON once inflated
  paste: 16 * 1024,        // characters of pasted text
  file: 256 * 1024,        // 2.9.2: bytes of a shared file, checked before it is read
});

/** Why a code was refused (the add sheet says it in plain words). */
export const SHARE_REASONS = Object.freeze(['size', 'chars', 'zip', 'utf8', 'json', 'app', 'kind', 'version',
  'invalid']);

export class ShareError extends Error {
  /** @param {string} reason one of SHARE_REASONS */
  constructor(reason, message = reason) {
    super(message);
    this.name = 'ShareError';
    this.reason = SHARE_REASONS.includes(reason) ? reason : 'invalid';
  }
}

const CODE_RE = /^[A-Za-z0-9_-]+$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Bytes to base64url without padding. */
function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url (with or without padding) to bytes; null when it is not base64. */
function fromBase64Url(code) {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Every chunk of a readable stream, concatenated. */
async function readAll(readable, cap = Infinity) {
  const reader = readable.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > cap) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/**
 * The code of a JSON-safe value: base64url(deflate(UTF-8 JSON)).
 * @param {unknown} value
 * @returns {Promise<string>}
 */
export async function encodeShare(value) {
  let json;
  try {
    json = JSON.stringify(value);
  } catch {
    throw new ShareError('json');
  }
  if (typeof json !== 'string') throw new ShareError('json');
  const raw = new TextEncoder().encode(json);
  if (raw.byteLength > SHARE_CAPS.inflated) throw new ShareError('size');
  let zipped;
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
    zipped = await readAll(stream);
  } catch {
    throw new ShareError('zip');
  }
  const code = toBase64Url(zipped);
  if (code.length > SHARE_CAPS.code) throw new ShareError('size');
  return code;
}

/**
 * The value a code holds. Refused with a ShareError: too long or too short ('size'), characters outside base64url
 * ('chars'), not deflate or damaged ('zip'), more than 64 KiB inflated ('size'), not UTF-8 ('utf8'), not JSON ('json').
 * `__proto__`, `constructor` and `prototype` keys are dropped while parsing.
 * @param {unknown} code
 * @returns {Promise<unknown>}
 */
export async function decodeShare(code) {
  if (typeof code !== 'string') throw new ShareError('chars');
  if (code.length > SHARE_CAPS.code) throw new ShareError('size');
  if (!CODE_RE.test(code)) throw new ShareError('chars');
  if (code.length < 8) throw new ShareError('size');
  const bytes = fromBase64Url(code);
  if (!bytes) throw new ShareError('zip');   // base64url characters, but cut short
  let raw;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    raw = await readAll(stream, SHARE_CAPS.inflated);
  } catch {
    throw new ShareError('zip');
  }
  if (raw === null) throw new ShareError('size');
  let json;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    throw new ShareError('utf8');
  }
  try {
    return JSON.parse(json, (key, v) => (UNSAFE_KEYS.has(key) ? undefined : v));
  } catch {
    throw new ShareError('json');
  }
}

/**
 * The link of a code: the app's own address (no query, no hash) + `#/add?z=<code>&v=1`.
 * @param {string} code
 * @param {string} appUrl e.g. 'https://didierduval.github.io/momentum-bike/'
 * @returns {string}
 */
export function shareLink(code, appUrl) {
  let base = String(appUrl ?? '');
  try {
    const u = new URL(base);
    u.search = '';
    u.hash = '';
    base = u.href;
  } catch {
    base = base.split('#')[0].split('?')[0];
  }
  return `${base}#/add?z=${code}&v=${LINK_VERSION}`;
}

/**
 * Every share code in a text (a link, a WhatsApp message with a link in it, a hash), in order, each once:
 * `{ code, v }` where `v` is the link format (1 when the link gives none). Text longer than 16 KiB is refused
 * ('size'); 2.9.2: a file's text may be up to 256 KiB (`max`).
 * @param {unknown} text
 * @param {{ max?: number }} [opts]
 * @returns {{ code: string, v: number }[]}
 */
export function findShareCodes(text, { max = SHARE_CAPS.paste } = {}) {
  if (typeof text !== 'string') return [];
  if (text.length > max) throw new ShareError('size');
  const out = [];
  const seen = new Set();
  const re = /#\/add\?([^\s#"'<>]*)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const query = m[1].replace(/&amp;/g, '&');
    let code = null;
    let v = LINK_VERSION;
    for (const part of query.split('&')) {
      const eq = part.indexOf('=');
      const key = eq === -1 ? part : part.slice(0, eq);
      const value = eq === -1 ? '' : part.slice(eq + 1);
      if (key === 'z' && code === null) code = value.match(/^[A-Za-z0-9_-]*/)[0];
      else if (key === 'v' && /^\d{1,4}/.test(value)) v = Number(value.match(/^\d{1,4}/)[0]);
    }
    if (code && !seen.has(code)) {
      seen.add(code);
      out.push({ code, v });
    }
  }
  return out;
}

/**
 * The code and link format of a location hash `#/add?z=…&v=…`, else null.
 * @param {unknown} hash
 * @returns {{ code: string, v: number }|null}
 */
export function shareInHash(hash) {
  if (typeof hash !== 'string' || !/^#\/add(\?|$)/.test(hash) || hash.length > SHARE_CAPS.paste) return null;
  return findShareCodes(hash)[0] ?? { code: '', v: LINK_VERSION };
}

// ---- 2.9.2: a shared item as a file ---------------------------------------------------------------------------------

/**
 * A shared file's name: 'momentum-workout-legs-15.txt' — the kind, then the name in plain ASCII (accents dropped, every
 * other character a dash, at most 40), else the kind alone. A .txt, as Chrome's Web Share and WhatsApp take it.
 * @param {'workout'|'plan'|'session'} kind
 * @param {unknown} name
 * @returns {string}
 */
export function shareFileName(kind, name) {
  const slug = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `momentum-${kind}${slug ? `-${slug}` : ''}.txt`;
}

/**
 * A shared file's text: the sentence a message would carry, then the link, each on its own line (any text editor
 * shows it; the paste box and the file picker find the link in it).
 * @param {string} message
 * @param {string} link
 * @returns {string}
 */
export function shareFileText(message, link) {
  return `${String(message ?? '').trim()}\n${link}\n`;
}

/**
 * Whether a file's text is a Momentum backup (the wrong door: it is restored in Settings › Backup & data).
 * @param {unknown} text
 * @returns {boolean}
 */
export function looksLikeBackup(text) {
  if (typeof text !== 'string') return false;
  const head = text.replace(/^\uFEFF/, '').trimStart().slice(0, 4096);
  return head.startsWith('{') && /"app"\s*:\s*"momentum"/.test(head) && /"schema"\s*:/.test(head);
}

/**
 * What a picked file holds (2.9.2): its share codes (as findShareCodes), or why there is none to show — 'size' above
 * 256 KiB (checked on the file's size before reading it), 'backup' for a backup, 'none' without a link.
 * @param {string} text the file's text
 * @returns {{ codes: { code: string, v: number }[], why: null|'backup'|'none' }}
 */
export function readShareFile(text) {
  if (looksLikeBackup(text)) return { codes: [], why: 'backup' };
  const codes = findShareCodes(text, { max: SHARE_CAPS.file });
  return { codes, why: codes.length ? null : 'none' };
}

// ---- 2.10.2: share the app itself, in a language --------------------------------------------------------------------

/** The languages a "Share Momentum" link can carry (the app's own). */
export const APP_LANGS = Object.freeze(['en', 'fr', 'de']);

/**
 * A "Share Momentum" link: the app's address with `#/hi?l=fr` — the language the sender picked for the friend.
 * @param {'en'|'fr'|'de'} lang
 * @param {string} appUrl
 * @returns {string}
 */
export function helloLink(lang, appUrl) {
  const l = APP_LANGS.includes(lang) ? lang : 'en';
  return `${String(appUrl ?? '').split('#')[0]}#/hi?l=${l}`;
}

/**
 * The language of a "Share Momentum" link in the address (`#/hi?l=fr`), or null for any other address.
 * @param {unknown} hash location.hash
 * @returns {'en'|'fr'|'de'|null}
 */
export function helloInHash(hash) {
  if (typeof hash !== 'string' || hash.length > 64) return null;
  const m = /^#\/hi\?(?:[^#]*&)?l=([a-z]{2})(?:&|$)/.exec(hash);
  return m && APP_LANGS.includes(m[1]) ? m[1] : null;
}

/**
 * What the link does on this phone: 'set' — the phone never chose a language (Settings' "Phone language", the
 * default), so the link chooses it; 'offer' — a language was chosen and it is another one: ask, never switch by
 * itself; null — nothing to do (the same language, or no link).
 * @param {'en'|'fr'|'de'|null} lang the link's
 * @param {{ setting?: string, current?: string }} phone setting: settings.language ('auto' | 'en' | 'fr' | 'de');
 *   current: the language the app shows now
 * @returns {'set'|'offer'|null}
 */
export function helloAction(lang, { setting = 'auto', current = 'en' } = {}) {
  if (!APP_LANGS.includes(lang)) return null;
  if (setting === 'auto' || !APP_LANGS.includes(setting)) return 'set';
  return setting === lang || current === lang ? null : 'offer';
}
