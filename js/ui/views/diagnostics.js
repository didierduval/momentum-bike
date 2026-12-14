// Diagnostics view (#/diagnostics, UX_SPEC §5.8): connection state, error code and reconnect counters, what the
// bike shares (declared / seen in data / used as), live decoded values with age and source, the power check,
// data-quality checks, machine status, demo-bike controls, the raw Bluetooth log (filters, pause, auto-scroll, copy,
// share or download as a .txt capture), the GATT tree, sound / voice / vibration tests and app info. Reachable
// during a ride ("Back to ride"). "Copy report" carries no personal data. Pure helpers are exported for
// tests/settings-view-logic.test.mjs and tests/polish-shell.test.mjs; all copy lives in js/ui/strings.js (D10).
// 1.0.1: folded log entries (base.js: `count` identical notifications from `at` to `lastAt`) read "… · ×244 over
// 61 s" and update in place while repeats arrive; the Name row falls back to the bike's saved name.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { DASH, isNum, fmtInt, fmtDec } from '../../core/format.js';
import { estimatePower } from '../../ride/metrics.js';
import { resolveSources } from '../../ride/sources.js';
import { CHR } from '../../ble/uuids.js';
import { rideFileName } from '../../data/export.js';
import { switchControl, downloadText, formatBytes } from './settings.js';
import { machineConn } from '../machine-run.js';   // 3.13 (D55): a treadmill's or rower's log joins the bike's
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

const REFRESH_MS = 500;          // ≤ 4 updates / s (UX §7.1); ages and counters move every half second
const RATE_WINDOW_MS = 10000;
const LOG_MAX = 500;
const NO_DATA_S = 10;            // UX §7.5: no data for 10 s while connected
const BIKE_HR_FRESH_MS = 5000;
const SIG_RE = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i;
const SIG32_RE = /^([0-9a-f]{8})-0000-1000-8000-00805f9b34fb$/i;
const PROTOCOLS = Object.freeze({ ftms: 'FTMS', fitshow: 'FitShow', cps: 'CPS', csc: 'CSC', hrs: 'HRS' });
const PROTOCOL_CHAR = Object.freeze({ ftms: '2AD2', sim: '2AD2', cps: '2A63', csc: '2A5B', fitshow: 'FFF1' });
const LOG_FILTERS = Object.freeze({ all: null, rx: 'rx', tx: 'tx', err: 'error' });
const CAP_KEYS = Object.freeze(['power', 'cadence', 'speed', 'distance', 'energy', 'heartRate', 'resistance',
  'resistanceControl', 'powerControl']);
const RIDE_ACTIVE = new Set(['riding', 'paused']);

// ---- pure helpers (unit-tested) --------------------------------------------------------------------------------

/**
 * Protocol for display: FTMS / FitShow / CPS / CSC / HRS / demo; '--' when unknown.
 * @param {string|null} protocol info.protocol
 * @returns {string}
 */
export function protocolLabel(protocol) {
  if (protocol === 'sim') return t('diag.proto.sim');
  return PROTOCOLS[protocol] ?? DASH;
}

/**
 * Short form of a Bluetooth UUID: SIG 16-bit aliases as "2AD2", other SIG aliases as 8 hex digits, vendor UUIDs
 * as their first 8 characters; '' for nothing.
 * @param {string|null} uuid
 * @returns {string}
 */
export function shortUuid(uuid) {
  if (typeof uuid !== 'string' || !uuid) return '';
  const s = uuid.trim().toLowerCase();
  const m16 = SIG_RE.exec(s);
  if (m16) return m16[1].toUpperCase();
  const m32 = SIG32_RE.exec(s);
  if (m32) return m32[1].toUpperCase();
  return s.slice(0, 8);
}

/**
 * Local wall-clock time with seconds (and milliseconds when asked): "18:12:04" / "18:12:04.123".
 * @param {number|null} ms epoch ms
 * @param {{ millis?: boolean }} [opts]
 * @returns {string}
 */
export function clockTime(ms, { millis = false } = {}) {
  if (!isNum(ms)) return DASH;
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const base = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return millis ? `${base}.${p(d.getMilliseconds(), 3)}` : base;
}

/**
 * The repeat marker of a folded log entry (base.js: `count` ≥ 2 identical notifications, the first at `at`, the last
 * at `lastAt`): " · ×244 over 61 s" (whole seconds from 10 s, else one decimal), with millis also ", last
 * 18:13:05.373"; '' for an ordinary entry.
 * @param {{ at?: number, count?: number, lastAt?: number }} entry
 * @param {{ millis?: boolean }} [opts]
 * @returns {string}
 */
export function foldText(entry, { millis = false } = {}) {
  const n = entry?.count;
  if (!Number.isInteger(n) || n < 2) return '';
  const span = isNum(entry.at) && isNum(entry.lastAt) ? Math.max(0, entry.lastAt - entry.at) / 1000 : null;
  const tenths = isNum(span) ? Math.round(span * 10) / 10 : null;
  const over = isNum(tenths) ? ` over ${tenths >= 10 ? Math.round(span) : fmtDec(tenths, 1)} s` : '';
  const last = millis && isNum(entry.lastAt) ? `, last ${clockTime(entry.lastAt, { millis: true })}` : '';
  return ` · ×${n}${over}${last}`;
}

/**
 * One log line: "18:12:04 rx 2AD2 Indoor Bike Data: 80 rpm · 44 02 9A" (hex grouped by byte, upper case);
 * strap entries are marked "HR"; a folded entry ends with its repeat marker (foldText).
 * @param {{ at: number, kind: string, text: string, uuid?: string, hex?: string, src?: string, count?: number,
 *   lastAt?: number }} entry
 * @param {{ millis?: boolean }} [opts]
 * @returns {string}
 */
export function formatLogEntry(entry, { millis = false } = {}) {
  const e = entry ?? {};
  const parts = [clockTime(e.at, { millis }), e.kind ?? 'info'];
  if (e.src === 'hrm') parts.push('HR');
  else if (e.src === 'machine') parts.push('Machine');   // 3.13 (D55)
  const short = shortUuid(e.uuid);
  if (short) parts.push(short);
  parts.push(String(e.text ?? ''));
  const hex = typeof e.hex === 'string' && e.hex ? ` · ${e.hex.trim().toUpperCase()}` : '';
  return parts.join(' ') + hex + foldText(e, { millis });
}

/**
 * Whether a log entry passes a filter chip ('all' | 'rx' | 'tx' | 'err').
 * @param {{ kind?: string }} entry
 * @param {string} filter
 */
export function logMatches(entry, filter) {
  const kind = LOG_FILTERS[filter] ?? null;
  return kind === null || entry?.kind === kind;
}

/**
 * Bike, strap and machine logs merged by time (stable), tagged with `src`, newest `limit` entries kept. "Newest"
 * counts a folded entry by its last repeat (`lastAt`), so a run still going on is never cut because it started long ago.
 * @param {object[]} bikeLog
 * @param {object[]} [hrmLog]
 * @param {number} [limit]
 * @param {object[]} [machineLog] 3.13 (D55): a treadmill's, rower's or cross-trainer's
 * @returns {object[]}
 */
export function mergeLogs(bikeLog, hrmLog = [], limit = LOG_MAX, machineLog = []) {
  const tag = (list, src) => (Array.isArray(list) ? list : []).filter(Boolean).map((e, i) => ({ ...e, src, i }));
  const all = [...tag(bikeLog, 'bike'), ...tag(hrmLog, 'hrm'), ...tag(machineLog, 'machine')];   // 3.13: the machine (D55)
  all.sort((a, b) => (num(a.at) - num(b.at)) || (a.src === b.src ? a.i - b.i : a.src === 'bike' ? -1 : 1));
  let kept = all;
  if (all.length > limit) {
    const recent = all.map((e, k) => ({ k, t: isNum(e.lastAt) ? e.lastAt : num(e.at) }))
      .sort((a, b) => (b.t - a.t) || (b.k - a.k))
      .slice(0, Math.max(0, limit));
    const keep = new Set(recent.map((r) => r.k));
    kept = all.filter((_, k) => keep.has(k));
  }
  return kept.map(({ i, ...e }) => e);
}

/**
 * The Connection card's name: the one the device gives, else — for the real bike only, never the demo — the name
 * saved when it was set up (settings.bike.lastName), since a device can come back without exposing one.
 * @param {{ name?: string|null }|null} info bike.info
 * @param {{ savedName?: string|null, sim?: boolean }} [opts]
 * @returns {string|null}
 */
export function deviceName(info, { savedName = null, sim = false } = {}) {
  if (typeof info?.name === 'string' && info.name.trim()) return info.name;
  return !sim && typeof savedName === 'string' && savedName.trim() ? savedName : null;
}

/**
 * Notifications per second over the last `windowMs` (fewer seconds while the window is still filling).
 * @param {number[]} times epoch ms of received readings
 * @param {number} now
 * @param {{ windowMs?: number, since?: number }} [opts] since: when counting started
 * @returns {number|null} null before one full second of observation
 */
export function notificationRate(times, now, { windowMs = RATE_WINDOW_MS, since = -Infinity } = {}) {
  const from = Math.max(now - windowMs, since);
  const span = (now - from) / 1000;
  if (!(span >= 1)) return null;
  const n = (Array.isArray(times) ? times : []).filter((at) => at > from && at <= now).length;
  return n / span;
}

/**
 * Seconds without bike data, counting from the later of the last reading and the moment the bike connected
 * (lastDataAt survives drops, so a fresh connection is not "silent for minutes").
 * @param {number|null} lastDataAt
 * @param {number|null} connectedAt
 * @param {number} now
 * @returns {number|null}
 */
export function silentSeconds(lastDataAt, connectedAt, now) {
  const ref = Math.max(isNum(lastDataAt) ? lastDataAt : -Infinity, isNum(connectedAt) ? connectedAt : -Infinity);
  return Number.isFinite(ref) ? Math.max(0, (now - ref) / 1000) : null;
}

/**
 * When the current link came up, from the diagnostics log of a source that was already connected when the
 * view opened (base.js "Connected to …", the simulator's "GATT connected" / "… reconnected"); null if unknown.
 * @param {{ at: number, kind: string, text: string }[]} log oldest first
 * @returns {number|null}
 */
export function connectedAtFromLog(log) {
  const list = Array.isArray(log) ? log : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const e = list[i];
    const up = /^(Connected to|GATT connected)|reconnected\b/i.test(String(e?.text ?? ''));
    if (e?.kind === 'info' && up && isNum(e.at)) return e.at;
  }
  return null;
}

/**
 * Age for the live-values table: "420 ms" below 10 s, else "12 s"; '--' when unknown.
 * @param {number|null} ms
 * @returns {string}
 */
export function ageText(ms) {
  if (!isNum(ms) || ms < 0) return DASH;
  return ms < 10000 ? `${Math.round(ms)} ms` : `${Math.round(ms / 1000)} s`;
}

/**
 * "Used as" column of "What your bike shares" for one capability key.
 * @param {string} key one of CAP_KEYS
 * @param {{ power?: string|null, speed?: string|null, kcal?: string|null, hr?: string|null }|null} sources
 * @param {object|null} caps Capabilities
 * @returns {string}
 */
export function usedAs(key, sources, caps) {
  const s = sources ?? {};
  const c = caps ?? {};
  switch (key) {
    case 'power':
      if (s.power === 'bike') return t('diag.used.bike');
      return s.power === 'estimate' ? t('diag.used.estimate') : t('diag.used.none');
    case 'cadence':
      return c.cadence === true ? t('diag.used.bike') : t('diag.used.none');
    case 'speed':
      if (s.speed === 'bike') return t('diag.used.bike');
      if (s.speed === 'cadence') return t('diag.used.cadence');
      return s.speed === 'virtual' ? t('diag.used.virtual') : t('diag.used.none');
    case 'distance':
      if (s.speed === 'bike' && c.distance === true) return t('diag.used.bike');
      return s.speed ? t('diag.used.speed') : t('diag.used.none');
    case 'energy':
      return s.kcal === 'bike' ? t('diag.used.bike') : t('diag.used.none');
    case 'heartRate':
      if (s.hr === 'strap') return t('diag.used.strap');
      return s.hr === 'grips' ? t('diag.used.grips') : t('diag.used.none');
    default:                                  // resistance, resistance / power control: no UI in v1 (D4)
      return t('diag.used.none');
  }
}

/**
 * "Declared" column: yes / no, or the declared range of a control ("1–32").
 * @param {string} key
 * @param {object|null} caps
 * @returns {string}
 */
export function declaredText(key, caps) {
  const v = caps?.[key];
  if (v && typeof v === 'object') return isNum(v.min) && isNum(v.max) ? `${fmtInt(v.min)}–${fmtInt(v.max)}` : t('diag.yes');
  return v === true ? t('diag.yes') : t('diag.no');
}

/**
 * Data-quality findings for the current link (UX §5.8 "Power check" and the no-data rule of §7.5).
 * @param {{ connected: boolean, observedSec: number, rate: number|null, silentSec: number|null,
 *   sources?: object|null, caps?: object|null, hrSeen: boolean, speed?: number|null, cadence?: number|null,
 *   counterReset?: boolean }} s
 * @returns {{ level: 'ok'|'warn'|'info', text: string }[]}
 */
export function qualityChecks(s) {
  if (!s?.connected) return [];
  const out = [];
  if (isNum(s.silentSec) && s.silentSec >= NO_DATA_S) {
    out.push({ level: 'warn', text: t('diag.dq.noData', { s: Math.round(s.silentSec) }) });
  } else if (s.observedSec >= 10 && isNum(s.rate) && s.rate < 0.5) {
    out.push({ level: 'warn', text: t('diag.dq.rate', { n: fmtDec(s.rate, 1) }) });
  }
  if (s.sources?.power === 'estimate' && s.caps?.power === true) out.push({ level: 'info', text: t('diag.dq.powerIgnored') });
  if (!s.hrSeen && s.observedSec >= 10) out.push({ level: 'info', text: t('diag.dq.hrNone') });
  if (isNum(s.speed) && isNum(s.cadence) && s.cadence >= 30) {
    out.push({ level: 'info', text: t('diag.dq.speedRatio', { r: (s.speed / s.cadence).toFixed(3) }) });
  }
  if (s.counterReset) out.push({ level: 'info', text: t('diag.dq.reset') });
  if (!out.some((x) => x.level === 'warn') && isNum(s.rate) && s.rate > 0) out.unshift({ level: 'ok', text: t('diag.dq.ok') });
  return out;
}

/**
 * The "Copy report" text (no personal data: no profile, no rides, no device ids).
 * @param {{ generatedAt: number, sections: { title: string, rows?: Array<[string, string]>, lines?: string[] }[] }} r
 * @returns {string}
 */
export function reportText(r) {
  const generated = isNum(r?.generatedAt) ? new Date(r.generatedAt).toISOString() : DASH;
  const out = [t('diag.report.title'), `${t('diag.report.generated')}: ${generated}`];
  for (const sec of r?.sections ?? []) {
    out.push('', `== ${sec.title} ==`);
    for (const [k, v] of sec.rows ?? []) out.push(`${k}: ${v === null || v === undefined || v === '' ? DASH : v}`);
    for (const line of sec.lines ?? []) out.push(line);
  }
  return `${out.join('\n')}\n`;
}

/**
 * The .txt log capture: a short header then every entry with date, time and milliseconds.
 * @param {object[]} entries mergeLogs() output
 * @param {{ app?: string, device?: string, now?: number }} [meta]
 * @returns {string}
 */
export function logCaptureText(entries, { app = '', device = '', now = Date.now() } = {}) {
  const head = [`# ${t('app.name')} ${app}`.trim(), `# ${device || DASH}`, `# ${new Date(now).toISOString()}`];
  const lines = (entries ?? []).map((e) => {
    const day = isNum(e.at) ? new Date(e.at).toISOString().slice(0, 10) : DASH;
    return `${day} ${formatLogEntry(e, { millis: true })}`;
  });
  return `${[...head, ...lines].join('\n')}\n`;
}

const num = (v) => (isNum(v) ? v : 0);

// ---- the view ---------------------------------------------------------------------------------------------------

let active = null;

/** Diagnostics route module (UX §5.8). */
const view = {
  id: 'diagnostics',
  /** @param {HTMLElement} root @param {object} ctx @param {object} [params] */
  mount(root, ctx, params) {
    active?.destroy();
    active = createDiagnostics(root, ctx, params ?? {});
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
export default view;

function createDiagnostics(root, ctx) {
  const offs = [];
  const st = {
    disposed: false, mountedAt: Date.now(), connectedAt: null, rxTimes: [], retries: 0, status: null,
    live: new Map(), hrSeen: false, counterReset: false, lastHrsAt: null,
    filter: 'all', paused: false, follow: true, pendingWhilePaused: 0, queue: [], raf: 0, storage: null,
  };
  const bike = ctx.bike;
  const hrm = ctx.hrm;
  const rideActive = () => RIDE_ACTIVE.has(ctx.recorder?.state);
  const setText = (el, text) => {
    const s = text === null || text === undefined ? '' : String(text);
    if (el.textContent !== s) el.textContent = s;
  };
  const card = (title, ...children) => h('section', { class: 'card' },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, title)), children);
  const btn = (cls, label, onClick, ic) => {
    const b = h('button', { class: cls, type: 'button' }, ic ? icon(ic) : null, label);
    b.addEventListener('click', onClick);
    return b;
  };
  const toastError = (err) => {
    if (err) console.error('[diagnostics]', err);
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
  };
  const sources = () => {
    if (rideActive()) {
      const s = ctx.recorder?.sources;
      if (s && Object.keys(s).length) return s;
    }
    try {
      return resolveSources(ctx.settings, bike?.capabilities ?? {}, { hrmConnected: hrm?.state === 'connected' });
    } catch {
      return {};
    }
  };
  const level = () => (rideActive() && isNum(ctx.recorder?.level) ? ctx.recorder.level : ctx.settings.bike.level);
  const liveValue = (key) => st.live.get(key)?.value ?? null;
  const connected = () => bike?.state === 'connected';
  const bikeName = () => deviceName(bike?.info, { savedName: ctx.settings.bike?.lastName, sim: bike?.isSim === true });

  // ---- top bar ----
  const leftSlot = h('div');
  const copyBtn = btn('btn btn--text diag-copy', t('diag.copy'), () => shareReport());
  const topbar = h('header', { class: 'topbar' }, leftSlot, h('h1', { class: 'topbar__title' }, t('diag.title')),
    barActions(ctx, copyBtn));
  const renderTopbar = () => {
    const riding = rideActive();
    if (leftSlot.dataset.mode === String(riding)) return;
    leftSlot.dataset.mode = String(riding);
    topbar.querySelector('.head-find').hidden = riding;   // 4.6: no search over a ride
    leftSlot.replaceChildren(riding
      // Back to the live ride's own entry (its Back guard) instead of pushing another #/ride: the router steps back
      // when there is an earlier in-app entry, else replaces this one with #/ride (lifecycle-2)
      ? btn('btn btn--primary btn--sm', t('diag.back'), () => ctx.router.back())
      : h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: goBack }, icon('arrow-left')));
  };
  const goBack = () => ctx.router.back();   // the router falls back to the parent route (#/settings)

  // ---- 1. Connection ----
  const kv = (pairs) => {
    const refs = {};
    const dl = h('dl', { class: 'diag__kv' });
    for (const [key, label] of pairs) {
      const dd = h('dd', null, DASH);
      refs[key] = { dt: h('dt', null, label), dd };
      dl.append(refs[key].dt, dd);
    }
    return { dl, refs };
  };
  const conn = kv([
    ['state', t('diag.kv.state')], ['name', t('diag.kv.name')], ['protocol', t('diag.kv.protocol')],
    ['manufacturer', t('diag.kv.manufacturer')], ['model', t('diag.kv.model')], ['firmware', t('diag.kv.firmware')],
    ['battery', t('diag.kv.battery')], ['rate', t('diag.kv.rate')], ['lastData', t('diag.kv.lastData')],
    ['attempt', t('diag.kv.attempt')], ['retries', t('diag.kv.retries')], ['errorCode', t('diag.kv.errorCode')],
    ['error', t('diag.kv.error')], ['getDevices', t('diag.kv.getDevices')], ['strap', t('diag.kv.strap')],
  ]);
  const connActions = h('div', { class: 'row--wrap' });
  const connCard = card(t('diag.section.connection'), h('div', { class: 'stack' }, conn.dl, connActions));
  const renderConnActions = () => {
    const sim = bike?.isSim === true;
    const mode = `${rideActive()}|${sim}|${bike?.state}`;
    if (connActions.dataset.mode === mode) return;
    connActions.dataset.mode = mode;
    const list = [];
    if (rideActive()) {
      if (!connected()) list.push(btn('btn btn--sm', t('pause.reconnect'), () => ctx.reconnectBike(), 'refresh'));
    } else {
      if (!connected() && !sim) {
        // connectBike() runs first in the tap: requestDevice() needs the user gesture
        list.push(btn('btn btn--sm', t('diag.connectAll'), () => ctx.connectBike({ acceptAll: true }), 'bluetooth'));
      }
      if (connected() && !sim) list.push(btn('btn btn--ghost btn--sm', t('bike.disconnect'), () => ctx.disconnectBike()));
      if (!sim) list.push(btn('btn btn--ghost btn--sm', t('diag.useDemo'), () => ctx.startDemo({ autoPedal: false }), 'play'));
    }
    connActions.replaceChildren(...list);
    connActions.hidden = list.length === 0;
  };
  const renderConnection = (now) => {
    const info = bike?.info ?? {};
    const r = conn.refs;
    setText(r.state.dd, bike?.state ?? DASH);
    setText(r.name.dd, bikeName() ?? DASH);
    setText(r.protocol.dd, protocolLabel(info.protocol));
    setText(r.manufacturer.dd, info.manufacturer ?? DASH);
    setText(r.model.dd, info.model ?? DASH);
    setText(r.firmware.dd, info.firmware ?? DASH);
    setText(r.battery.dd, isNum(info.battery) ? t('conn.batteryValue', { n: fmtInt(info.battery) }) : DASH);
    const rate = notificationRate(st.rxTimes, now, { since: st.mountedAt });
    setText(r.rate.dd, isNum(rate) ? t('diag.kv.rateValue', { n: fmtDec(rate, 1) }) : DASH);
    const age = isNum(bike?.lastDataAt) ? (now - bike.lastDataAt) / 1000 : null;
    setText(r.lastData.dd, isNum(age) ? t('conn.lastDataValue', { s: fmtDec(Math.max(0, age), 1) }) : DASH);
    const attempt = bike?.reconnectAttempt ?? 0;
    const next = isNum(bike?.nextRetryAt) ? Math.max(0, Math.ceil((bike.nextRetryAt - now) / 1000)) : null;
    setText(r.attempt.dd, attempt > 0 ? `${fmtInt(attempt)}${isNum(next) ? ` · ${t('asleep.next', { s: next })}` : ''}` : '0');
    setText(r.retries.dd, fmtInt(st.retries));
    setText(r.errorCode.dd, bike?.lastErrorCode ?? DASH);
    setText(r.error.dd, bike?.lastError ?? DASH);
    setText(r.getDevices.dd, typeof globalThis.navigator?.bluetooth?.getDevices === 'function' ? t('diag.yes') : t('diag.no'));
    const hinfo = hrm?.info ?? {};
    const strapBattery = isNum(hinfo.battery) ? t('conn.batteryValue', { n: fmtInt(hinfo.battery) }) : null;
    const strapBits = [hrm?.state ?? DASH, hinfo.name, strapBattery];
    setText(r.strap.dd, strapBits.filter(Boolean).join(' · '));
    renderConnActions();
  };

  // ---- 2. What your bike shares ----
  const capNames = {
    power: t('hero.power'), cadence: t('label.cadence'), speed: t('label.speed'), distance: t('label.distance'),
    energy: t('diag.cap.energy'), heartRate: t('label.heartRate'), resistance: t('tile.resistance'),
    resistanceControl: t('diag.cap.resistanceControl'), powerControl: t('diag.cap.powerControl'),
  };
  const capCells = {};
  const colHead = (text) => h('span', { role: 'columnheader' }, text);
  const cell = () => h('span', { role: 'cell' });
  const capsEl = h('div', { class: 'diag__caps', role: 'table', 'aria-label': t('diag.section.caps') },
    h('div', { role: 'row' }, colHead(''), colHead(t('diag.caps.declared')), colHead(t('diag.caps.seen')),
      colHead(t('diag.caps.used'))),
    CAP_KEYS.map((key) => {
      capCells[key] = { declared: cell(), seen: cell(), used: cell() };
      return h('div', { role: 'row' }, h('span', { role: 'rowheader' }, capNames[key]), capCells[key].declared,
        capCells[key].seen, capCells[key].used);
    }));
  const seenText = (key) => {
    const fieldOf = { heartRate: st.live.get('heartRate') ?? st.live.get('hrStrap') };
    const e = fieldOf[key] ?? st.live.get(key);
    if (!e) return DASH;
    return valueText(key, e.value);
  };
  const renderCaps = () => {
    const caps = bike?.capabilities ?? {};
    const src = sources();
    for (const key of CAP_KEYS) {
      setText(capCells[key].declared, declaredText(key, caps));
      setText(capCells[key].seen, key.endsWith('Control') ? DASH : seenText(key));
      setText(capCells[key].used, usedAs(key, src, caps));
    }
  };

  // ---- 3. Live values ----
  const LIVE_ROWS = [
    ['power', t('diag.live.powerBike')], ['powerEst', t('diag.live.powerEst')], ['cadence', t('label.cadence')],
    ['speed', t('label.speed')], ['distance', t('label.distance')], ['energy', t('diag.cap.energy')],
    ['heartRate', t('diag.live.hrBike')], ['hrStrap', t('diag.live.hrStrap')], ['resistance', t('tile.resistance')],
    ['level', t('label.level')], ['elapsed', t('diag.live.elapsed')],
  ];
  const liveCells = {};
  const th = (key) => h('th', { scope: 'col' }, t(key));
  const liveTable = h('table', { class: 'table' },
    h('thead', null, h('tr', null, th('diag.live.field'), th('diag.live.value'), th('diag.live.age'),
      th('diag.live.source'))),
    h('tbody', null, LIVE_ROWS.map(([key, label]) => {
      liveCells[key] = { value: h('td'), age: h('td'), src: h('td') };
      liveCells[key].row = h('tr', null, h('td', null, label), liveCells[key].value, liveCells[key].age, liveCells[key].src);
      return liveCells[key].row;
    })));
  const noBike = h('p', { class: 'dq' }, icon('info'), h('span', null, t('diag.noBike')));
  const powerCheck = h('p', { class: 'dq' }, icon('power'), h('span', null, ''));
  const liveCard = card(t('diag.section.live'), noBike, h('div', { class: 'totals' }, liveTable));
  const powerCard = card(t('diag.section.powerCheck'), powerCheck);
  function valueText(key, v) {
    if (!isNum(v)) return DASH;
    switch (key) {
      case 'power': case 'powerEst': return `${fmtInt(v)} ${t('unit.w')}`;
      case 'cadence': return `${fmtInt(v)} ${t('unit.rpm')}`;
      case 'speed': return `${fmtDec(v, 1)} ${t('unit.kmh')}`;
      case 'distance': return `${fmtInt(v)} m`;
      case 'energy': return `${fmtInt(v)} ${t('unit.kcal')}`;
      case 'heartRate': case 'hrStrap': return `${fmtInt(v)} ${t('unit.bpm')}`;
      case 'elapsed': return `${fmtInt(v)} s`;
      default: return fmtDec(v, Number.isInteger(v) ? 0 : 1);
    }
  }
  const bikeSource = () => PROTOCOL_CHAR[bike?.info?.protocol] ?? DASH;
  const renderLive = (now) => {
    noBike.hidden = connected();
    liveTable.parentElement.hidden = !connected() && st.live.size === 0;
    const lv = level();
    const levels = ctx.settings.bike.levels;
    const cal = ctx.settings.bike.powerCalibration;
    const cad = st.live.get('cadence');
    const est = cad ? estimatePower(cad.value, lv, { levels, calibrationPct: cal }) : null;
    const rows = {
      powerEst: cad ? { value: est, at: cad.at, src: t('diag.src.model') } : null,
      level: { value: lv, at: null, src: t('diag.src.user') },
      hrStrap: st.live.get('hrStrap') ? { ...st.live.get('hrStrap'), src: t('diag.src.strap') } : null,
    };
    for (const [key] of LIVE_ROWS) {
      const cells = liveCells[key];
      let e = rows[key];
      if (e === undefined) {
        const raw = st.live.get(key);
        let source = bikeSource();
        if (key === 'heartRate' && isNum(st.lastHrsAt) && now - st.lastHrsAt <= BIKE_HR_FRESH_MS) source = '180D';
        e = raw ? { ...raw, src: source } : null;
      }
      setText(cells.value, e ? (key === 'level' ? `${fmtInt(e.value)} /${fmtInt(levels)}` : valueText(key, e.value)) : DASH);
      setText(cells.age, e && isNum(e.at) ? ageText(now - e.at) : DASH);
      setText(cells.src, e ? e.src : DASH);
    }
    const pw = st.live.get('power');
    setText(powerCheck.lastChild, t('diag.powerCheck', {
      bike: pw ? fmtInt(pw.value) : DASH, est: isNum(est) ? fmtInt(est) : DASH,
      rpm: cad ? fmtInt(cad.value) : DASH, level: fmtInt(lv),
    }));
  };

  // ---- 4. Data quality ----
  const qualityList = h('div');
  const qualityCard = card(t('diag.section.quality'), qualityList);
  const QUALITY_ICONS = { ok: 'check', warn: 'warning', info: 'info' };
  const renderQuality = (now) => {
    const cad = st.live.get('cadence');
    const spd = st.live.get('speed');
    const fresh = (e) => e && now - e.at <= 5000;
    const checks = qualityChecks({
      connected: connected(), observedSec: (now - Math.max(st.mountedAt, st.connectedAt ?? 0)) / 1000,
      rate: notificationRate(st.rxTimes, now, { since: st.mountedAt }),
      silentSec: silentSeconds(bike?.lastDataAt, st.connectedAt, now), sources: sources(), caps: bike?.capabilities,
      hrSeen: st.hrSeen, speed: fresh(spd) ? spd.value : null, cadence: fresh(cad) ? cad.value : null,
      counterReset: st.counterReset,
    });
    const key = checks.map((c) => `${c.level}:${c.text}`).join('|');
    qualityCard.hidden = checks.length === 0;
    if (qualityList.dataset.key === key) return;
    qualityList.dataset.key = key;
    qualityList.replaceChildren(...checks.map((c) => h('p', { class: 'dq' }, icon(QUALITY_ICONS[c.level]),
      h('span', null, c.text))));
  };

  // ---- 5. Machine status ----
  const statusLine = h('p', { class: 'dq' }, icon('info'), h('span', null, ''));
  const statusCard = card(t('diag.section.status'), statusLine);
  const renderStatus = (now) => {
    const s = st.status;
    const text = s ? t('diag.status.ago', {
      name: s.name ?? DASH, code: isNum(s.code) ? `0x${s.code.toString(16).padStart(2, '0').toUpperCase()}` : DASH,
      s: Math.round((now - s.at) / 1000),
    }) : t('diag.status.none');
    setText(statusLine.lastChild, text);
  };

  // ---- 6. Demo bike ----
  const demoCard = h('section', { class: 'card' });
  const renderDemo = () => {
    const sim = bike?.isSim === true;
    const mode = `${sim}|${rideActive()}`;
    demoCard.hidden = !sim;
    if (demoCard.dataset.mode === mode) return;
    demoCard.dataset.mode = mode;
    if (!sim) {
      demoCard.replaceChildren();
      return;
    }
    const rider = (patch) => () => {
      try { bike.source?.setRider?.(patch); } catch (err) { toastError(err); }
    };
    const grips = switchControl({ label: t('demo.grips'), checked: false,
      onToggle: (on) => rider({ holdGrips: on })() });
    const list = [
      btn('btn btn--sm', t('demo.stop'), rider({ cadence: 0 }), 'stop'),
      btn('btn btn--sm', t('diag.demo.rpm', { n: 80 }), rider({ cadence: 80 }), 'cadence'),
      btn('btn btn--sm', t('diag.demo.model'), rider({ cadence: null }), 'refresh'),
    ];
    demoCard.replaceChildren(
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('demo.title'))),
      h('div', { class: 'stack' },
        h('div', { class: 'row--wrap' }, list),
        h('div', { class: 'row--between' }, h('span', null, t('demo.grips')), grips.el),
        h('div', { class: 'row--wrap' },
          btn('btn btn--sm', t('demo.drop'), () => {
            try { bike.source?.dropConnection?.(); } catch (err) { toastError(err); }
          }, 'bluetooth-off'),
          rideActive() ? null : btn('btn btn--text', t('demo.leave'), () => ctx.stopDemo()))));
  };

  // ---- 7. Log ----
  const logList = h('ol', { class: 'diag__log', 'aria-label': t('diag.section.log'), tabindex: '0' });
  const logEmpty = h('p', { class: 'dq' }, icon('info'), h('span', null, t('diag.log.empty')));
  const pausedNote = h('p', { class: 'field__hint', hidden: true });
  const filterChips = [['all', 'diag.log.all'], ['rx', 'diag.log.rx'], ['tx', 'diag.log.tx'], ['err', 'diag.log.err']]
    .map(([value, key]) => {
      const chip = h('button', { class: 'chip', type: 'button', aria: { pressed: String(value === st.filter) } }, t(key));
      chip.addEventListener('click', () => {
        if (st.filter === value) return;
        st.filter = value;
        for (const c of filterChips) c.setAttribute('aria-pressed', String(c === chip));
        renderLog();
      });
      return chip;
    });
  const filterRow = h('div', { class: 'chips', role: 'group', 'aria-label': t('diag.section.log') }, filterChips);
  const toggleChip = (pressed, ic, key) => h('button', { class: 'chip', type: 'button', aria: { pressed: String(pressed) } },
    icon(ic), t(key));
  const pauseChip = toggleChip(false, 'pause', 'diag.log.pause');
  const followChip = toggleChip(true, 'arrow-down', 'diag.log.follow');
  pauseChip.addEventListener('click', () => {
    st.paused = !st.paused;
    pauseChip.setAttribute('aria-pressed', String(st.paused));
    if (!st.paused) renderLog();
    else st.pendingWhilePaused = 0;
    syncPausedNote();
  });
  followChip.addEventListener('click', () => {
    st.follow = !st.follow;
    followChip.setAttribute('aria-pressed', String(st.follow));
    if (st.follow) scrollLogEnd();
  });
  const canShareFiles = () => typeof globalThis.navigator?.share === 'function'
    && typeof globalThis.navigator?.canShare === 'function';
  const logActions = h('div', { class: 'row--wrap' },
    btn('btn btn--sm', t('diag.log.copy'), () => copyLog(), 'copy'),
    btn('btn btn--sm', canShareFiles() ? t('diag.log.share') : t('diag.log.download'), () => shareLog(),
      canShareFiles() ? 'share' : 'download'));
  const logCard = card(t('diag.section.log'), h('div', { class: 'stack' }, filterRow,
    h('div', { class: 'row--wrap' }, pauseChip, followChip), pausedNote, logEmpty, logList, logActions));
  const allLog = () => mergeLogs(bike?.getLog?.() ?? [], hrm?.getLog?.() ?? [], LOG_MAX, machineConn()?.getLog?.() ?? []);
  const rowKind = (kind) => (['rx', 'tx', 'error'].includes(kind) ? kind : 'info');
  const rows = new Map();   // `${src}:${seq}` -> its <li> while on screen: a folded entry's repeats update it in place
  const rowKey = (e) => (Number.isInteger(e?.seq) ? `${e.src}:${e.seq}` : null);
  const logRow = (e) => {
    const li = h('li', { class: ['diag__logrow', `diag__logrow--${rowKind(e.kind)}`] }, formatLogEntry(e));
    const key = rowKey(e);
    if (key) {
      li.dataset.key = key;
      rows.set(key, li);
    }
    return li;
  };
  const scrollLogEnd = () => { logList.scrollTop = logList.scrollHeight; };
  const syncPausedNote = () => {
    pausedNote.hidden = !st.paused || st.pendingWhilePaused === 0;
    setText(pausedNote, st.pendingWhilePaused ? t('diag.log.paused', { n: st.pendingWhilePaused }) : '');
  };
  function renderLog() {
    const entries = allLog().filter((e) => logMatches(e, st.filter));
    rows.clear();
    st.queue = [];
    logList.replaceChildren(...entries.map(logRow));
    logEmpty.hidden = entries.length > 0;
    logList.hidden = entries.length === 0;
    st.pendingWhilePaused = 0;
    syncPausedNote();
    if (st.follow) scrollLogEnd();
  }
  const flushLog = () => {
    st.raf = 0;
    if (st.disposed) return;
    const batch = st.queue.filter((e) => logMatches(e, st.filter));
    st.queue = [];
    if (!batch.length) return;
    logList.append(...batch.map(logRow));
    while (logList.childElementCount > LOG_MAX) {
      const first = logList.firstElementChild;
      if (first.dataset.key) rows.delete(first.dataset.key);
      first.remove();
    }
    logEmpty.hidden = true;
    logList.hidden = false;
    if (st.follow) scrollLogEnd();
  };
  /** A repeat folded into an entry already listed (or still queued): its line changes, no new row. */
  const updateRow = (e) => {
    const key = rowKey(e);
    if (!key || st.paused) return;   // after a pause the whole list is rendered again
    const queued = st.queue.findIndex((q) => rowKey(q) === key);
    if (queued >= 0) {
      st.queue[queued] = e;
      return;
    }
    const li = rows.get(key);
    if (li) setText(li, formatLogEntry(e));
  };
  const onLog = (src) => (entry) => {
    if (src === 'bike' && entry?.uuid === CHR.HR_MEASUREMENT && entry.kind === 'rx') {
      st.lastHrsAt = entry.lastAt ?? entry.at ?? Date.now();
    }
    if (Number.isInteger(entry?.count) && entry.count > 1) {
      updateRow({ ...entry, src });
      return;
    }
    if (st.paused) {
      st.pendingWhilePaused += 1;
      syncPausedNote();
      return;
    }
    st.queue.push({ ...entry, src });
    if (st.queue.length > LOG_MAX) st.queue.splice(0, st.queue.length - LOG_MAX);   // no frames while hidden
    if (!st.raf) st.raf = requestAnimationFrame(flushLog);
  };

  // ---- 8. Bluetooth services ----
  const treeCard = h('section', { class: 'card diag__tree' });
  const renderTree = () => {
    const tree = bike?.getGattTree?.() ?? [];
    const key = JSON.stringify(tree);
    if (treeCard.dataset.key === key) return;
    treeCard.dataset.key = key;
    const head = h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('diag.section.services')));
    if (!tree.length) {
      treeCard.replaceChildren(head, h('p', { class: 'dq' }, icon('info'), h('span', null, t('diag.noBike'))));
      return;
    }
    treeCard.replaceChildren(head, ...tree.map((svc, i) => h('details', { open: i === 0 },
      h('summary', null, `${svc.name ?? DASH} · ${shortUuid(svc.uuid)}`),
      h('ul', null, (svc.characteristics ?? []).map((c) => h('li', null,
        `${shortUuid(c.uuid)} ${c.name ?? ''} · ${(c.properties ?? []).join(', ') || DASH}`))))));
  };

  // ---- 9. Tools ----
  const fb = ctx.feedback;
  const tool = (label, ic, fn) => btn('btn', label, () => {
    try {
      fb?.unlock?.();
      fn();
    } catch (err) {
      toastError(err);
    }
  }, ic);
  const toolsCard = card(t('diag.section.tools'), h('div', { class: 'stack' },
    tool(t('diag.test.sound'), 'volume', () => fb?.play?.('connected', { force: true })),
    tool(t('diag.test.voice'), 'voice', () => fb?.say?.(t('set.testVoice'), { force: true })),
    tool(t('diag.test.vibrate'), 'vibrate', () => fb?.vibrate?.([40, 60, 40], { force: true }))));

  // ---- 10. App ----
  const appInfo = () => {
    const nav = globalThis.navigator ?? {};
    let standalone = false;
    try { standalone = globalThis.matchMedia?.('(display-mode: standalone)').matches === true; } catch { standalone = false; }
    const est = st.storage;
    const brands = nav.userAgentData?.brands?.filter((b) => !/not.?a.?brand/i.test(b.brand))
      .map((b) => `${b.brand} ${b.version}`).join(', ');
    const platform = nav.userAgentData?.platform;
    return [
      [t('diag.app.version'), ctx.version ?? DASH],
      [t('diag.app.browser'), brands ? `${brands}${platform ? ` · ${platform}` : ''}` : (nav.userAgent ?? DASH)],
      [t('diag.app.mode'), standalone ? t('diag.app.standalone') : t('diag.app.tab')],
      [t('diag.app.sw'), nav.serviceWorker?.controller ? t('diag.yes') : t('diag.no')],
      [t('diag.app.bluetooth'), nav.bluetooth ? t('diag.yes') : t('diag.no')],
      [t('diag.app.secure'), globalThis.isSecureContext ? t('diag.yes') : t('diag.no')],
      [t('diag.app.storage'), storageText(est)],
    ];
  };
  function storageText(est) {
    if (!isNum(est?.usage)) return DASH;
    const quota = isNum(est.quota) ? ` / ${formatBytes(est.quota)}` : '';
    return `${formatBytes(est.usage)}${quota}${est.persisted ? ` · ${t('diag.app.persisted')}` : ''}`;
  }
  const appDl = h('dl', { class: 'diag__kv' });
  const appCard = card(t('diag.section.app'), appDl);
  const renderApp = () => {
    const pairs = appInfo();
    const key = JSON.stringify(pairs);
    if (appDl.dataset.key === key) return;
    appDl.dataset.key = key;
    appDl.replaceChildren(...pairs.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
  };

  // ---- report, copy, share ----
  const buildReport = (now = Date.now()) => {
    const caps = bike?.capabilities ?? {};
    const src = sources();
    const b = ctx.settings.bike;
    const info = bike?.info ?? {};
    const capLine = (k) => `${capNames[k]}: ${declaredText(k, caps)} / ${k.endsWith('Control') ? DASH : seenText(k)}`
      + ` / ${usedAs(k, src, caps)}`;
    const liveLine = ([k, label]) => {
      const c = liveCells[k];
      return `${label}: ${c.value.textContent} · ${c.age.textContent} · ${c.src.textContent}`;
    };
    const treeLines = (bike?.getGattTree?.() ?? []).flatMap((svc) => [
      `${svc.name} (${shortUuid(svc.uuid)})`,
      ...(svc.characteristics ?? []).map((c) => `  ${c.name} (${shortUuid(c.uuid)}): ${(c.properties ?? []).join(', ')}`)]);
    const lastData = isNum(bike?.lastDataAt) ? `${((now - bike.lastDataAt) / 1000).toFixed(1)} s` : null;
    return reportText({
      generatedAt: now,
      sections: [
        { title: t('diag.section.app'), rows: appInfo() },
        { title: t('diag.section.connection'), rows: [
          [t('diag.kv.state'), bike?.state], [t('diag.kv.name'), bikeName()],
          [t('diag.kv.protocol'), protocolLabel(info.protocol)], [t('diag.kv.manufacturer'), info.manufacturer],
          [t('diag.kv.model'), info.model], [t('diag.kv.firmware'), info.firmware],
          [t('diag.kv.battery'), isNum(info.battery) ? `${info.battery} %` : null],
          [t('diag.kv.rate'), fmtDec(notificationRate(st.rxTimes, now, { since: st.mountedAt }), 2)],
          [t('diag.kv.lastData'), lastData],
          [t('diag.kv.attempt'), String(bike?.reconnectAttempt ?? 0)], [t('diag.kv.retries'), String(st.retries)],
          [t('diag.kv.errorCode'), bike?.lastErrorCode], [t('diag.kv.error'), bike?.lastError],
          [t('diag.kv.strap'), `${hrm?.state ?? DASH}${hrm?.info?.name ? ` · ${hrm.info.name}` : ''}`],
          [t('diag.report.settings'), `powerSource=${b.powerSource} powerCalibration=${b.powerCalibration} `
            + `levels=${b.levels} level=${level()} speedSource=${b.speedSource} calorieSource=${b.calorieSource}`],
          [t('diag.report.sources'), `power=${src.power ?? DASH} speed=${src.speed ?? DASH} kcal=${src.kcal ?? DASH} `
            + `hr=${src.hr ?? DASH}`],
        ] },
        { title: t('diag.section.caps'), lines: CAP_KEYS.map(capLine) },
        { title: t('diag.section.live'), lines: LIVE_ROWS.map(liveLine) },
        { title: t('diag.section.powerCheck'), lines: [powerCheck.lastChild.textContent] },
        { title: t('diag.section.quality'), lines: Array.from(qualityList.children, (p) => p.textContent) },
        { title: t('diag.section.status'), lines: [statusLine.lastChild.textContent] },
        { title: t('diag.section.services'), lines: treeLines },
        { title: t('diag.section.log'), lines: allLog().map((e) => formatLogEntry(e, { millis: true })) },
      ],
    });
  };
  const deviceLabel = () => `${bikeName() ?? DASH} · ${protocolLabel(bike?.info?.protocol)}`;
  /** Web Share a .txt file when the browser can; else run `fallback`. Must start inside the tap (no await before). */
  const shareFile = (text, name, fallback) => {
    const nav = globalThis.navigator;
    try {
      const file = new File([text], name, { type: 'text/plain' });
      if (typeof nav?.share === 'function' && nav.canShare?.({ files: [file] })) {
        nav.share({ files: [file], title: t('diag.report.title') }).catch((err) => {
          if (err?.name !== 'AbortError') fallback();
        });
        return;
      }
    } catch (err) {
      console.error('[diagnostics] share', err);
    }
    fallback();
  };
  const download = (text, name) => {
    downloadText(text, name, 'text/plain');
    ctx.ui.toast(t('export.saved'));
  };
  const copyText = (text, doneKey, name) => {
    const clip = globalThis.navigator?.clipboard;
    if (typeof clip?.writeText !== 'function') {
      download(text, name);
      return;
    }
    clip.writeText(text).then(() => ctx.ui.toast(t(doneKey)), () => download(text, name));
  };
  const fileName = (what) => rideFileName({ startedAt: Date.now(), name: what }, 'txt');
  function shareReport() {
    const text = buildReport();
    const name = fileName('diagnostics');
    shareFile(text, name, () => copyText(text, 'diag.copied', name));
  }
  const logText = () => logCaptureText(allLog(), { app: ctx.version ?? '', device: deviceLabel() });
  function copyLog() {
    copyText(logText(), 'diag.log.copied', fileName('bluetooth log'));
  }
  function shareLog() {
    const text = logText();
    const name = fileName('bluetooth log');
    shareFile(text, name, () => download(text, name));
  }

  // ---- assemble ----
  const body = h('div', { class: 'page__body' }, connCard, h('section', { class: 'card' },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('diag.section.caps'))), capsEl),
  liveCard, powerCard, qualityCard, statusCard, demoCard, logCard, treeCard, toolsCard, appCard);
  const page = h('div', { class: 'page' }, topbar, body);
  root.replaceChildren(page);

  // ---- live wiring ----
  const on = (emitter, type, fn) => {
    if (typeof emitter?.on === 'function') offs.push(emitter.on(type, fn));
  };
  const trackCounter = (key, value) => {
    const prev = st.live.get(key);
    if (prev && isNum(prev.value) && isNum(value) && value < prev.value) st.counterReset = true;
  };
  on(bike, 'data', (r) => {
    if (!r || typeof r !== 'object') return;
    const at = isNum(r.at) ? r.at : Date.now();
    st.rxTimes.push(at);
    while (st.rxTimes.length && st.rxTimes[0] < at - RATE_WINDOW_MS * 2) st.rxTimes.shift();
    for (const key of ['power', 'cadence', 'speed', 'distance', 'energy', 'heartRate', 'resistance', 'elapsed']) {
      if (!isNum(r[key])) continue;
      if (key === 'distance' || key === 'energy' || key === 'elapsed') trackCounter(key, r[key]);
      st.live.set(key, { value: r[key], at });
    }
    if (isNum(r.heartRate)) st.hrSeen = true;
  });
  on(hrm, 'data', (r) => {
    if (!isNum(r?.heartRate)) return;
    st.live.set('hrStrap', { value: r.heartRate, at: isNum(r.at) ? r.at : Date.now() });
    st.hrSeen = true;
  });
  on(bike, 'state', (s) => {
    if (s === 'connected') st.connectedAt = Date.now();
    renderTree();
    tick();
  });
  on(bike, 'retry', () => { st.retries += 1; });
  on(bike, 'machine-status', (p) => { st.status = { ...(p ?? {}), at: Date.now() }; });
  on(bike, 'info', () => {
    renderTree();
    renderCaps();
  });
  on(bike, 'source', () => {
    st.live.clear();
    st.rxTimes = [];
    st.hrSeen = false;
    st.counterReset = false;
    st.status = null;
    st.connectedAt = bike?.state === 'connected' ? Date.now() : null;
    renderLog();
    renderTree();
    tick();
  });
  on(bike, 'log', onLog('bike'));
  on(hrm, 'log', onLog('hrm'));
  on(machineConn(), 'log', onLog('machine'));   // 3.13 (D55): the machine connected last, while it is held
  on(hrm, 'state', () => tick());
  on(ctx.recorder, 'state', () => tick());
  on(ctx.events, 'settings', () => tick());

  function tick() {
    if (st.disposed) return;
    const now = Date.now();
    renderTopbar();
    renderConnection(now);
    renderCaps();
    renderLive(now);
    renderQuality(now);
    renderStatus(now);
    renderDemo();
    renderApp();
  }
  const interval = setInterval(() => {
    if (globalThis.document?.visibilityState !== 'hidden') tick();
  }, REFRESH_MS);
  if (connected()) st.connectedAt = connectedAtFromLog(bike?.getLog?.() ?? []);
  Promise.resolve().then(() => ctx.db?.estimate?.()).then((est) => {
    st.storage = est ?? null;
    renderApp();
  }).catch(() => {});

  renderLog();
  renderTree();
  tick();

  return {
    destroy() {
      if (st.disposed) return;
      st.disposed = true;
      clearInterval(interval);
      if (st.raf) cancelAnimationFrame(st.raf);
      for (const off of offs) off();
      page.remove();
    },
  };
}
