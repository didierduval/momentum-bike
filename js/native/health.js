// Health Connect, web half (ARCHITECTURE §11.7), in the Android app only: Chrome has nothing like it. Switched on in
// Settings › General, the only place that asks for its permissions (Health Connect's own screen, where the
// rider picks what to share). Then each finished ride or workout goes to Health Connect as an exercise session with
// its heart rate, power, active calories and distance (healthSession() says what, HealthConnect.kt writes it); a
// ride deleted in Momentum leaves it again. Weight and height go both ways (read / write / remove) for the weight and the
// height log, drinks and foods go there only (writeLog, app 1.6.0: health-logs.js). Demo rides never go, and (4.19.0,
// D84) no activity added by hand: it is the rider's word, not a measurement. Pure helpers first; createHealth() talks
// to the app (a no-op in a browser).

import { isHand } from '../core/activity.js';
import { sharedKindOf } from '../core/exercises.js';
import { isNum } from '../core/format.js';

/** Health Connect's sport for an outdoor activity's `sport`, as HealthConnect.kt names them. */
const OUTDOOR = Object.freeze({ walk: 'walk', run: 'run', ride: 'ride' });

/** Health Connect's sport for a machine session's type (3.13, js/machine/machine-recorder.js), as HealthConnect.kt names them. */
const MACHINE = Object.freeze({ treadmill: 'treadmill', rower: 'rower', crosstrainer: 'elliptical' });

/** Kinds of measurement health.read / health.write know, with their unit. */
export const BODY_TYPES = Object.freeze({ weight: 'kg', height: 'cm' });
/** 4.3: the logs health.writeLog knows (app 1.6.0). */
export const LOG_TYPES = Object.freeze(['water', 'food']);

/** What goes to Health Connect, by the permission it needs (the app's names for them) → the words for it, `health.part.*`. */
const PARTS = Object.freeze({ sessions: 'sessions', weightWrite: 'weight', heightWrite: 'height', waterWrite: 'water', foodWrite: 'food' });
const partsOf = (rights) => Object.keys(PARTS).filter((right) => rights.includes(right)).map((right) => PARTS[right]);
/** What an app before 1.6.0 asks for, as it does not say so (status.asks). */
const asksOf = (status) => (Array.isArray(status.asks) ? status.asks : ['sessions', 'weightWrite', 'heightWrite']);

const num = (v) => (isNum(v) && Number.isFinite(v) ? v : null);

/** A series { t, v } from columnar streams: seconds from the start, the values that are there (> 0). */
function series(streams, key) {
  const t = Array.isArray(streams?.t) ? streams.t : null;
  const v = Array.isArray(streams?.[key]) ? streams[key] : null;
  if (!t || !v) return null;
  const out = { t: [], v: [] };
  for (let i = 0; i < Math.min(t.length, v.length); i += 1) {
    const at = num(t[i]);
    const value = num(v[i]);
    if (at === null || value === null || value <= 0) continue;
    out.t.push(at);
    out.v.push(Math.round(value));
  }
  return out.t.length ? out : null;
}

/**
 * What Health Connect gets for a saved record: the session and its parts; null for a demo record, an unknown kind,
 * or one without a start and an end, and (4.19.0) for an activity added by hand: its kind 'cardio' would write a swim
 * as an indoor bike session, on save, on Undo and on every rename.
 * @param {object} record a saved record of any kind (js/core/activity.js kindOf)
 * @param {object|null} streams its streams (t in seconds from the start; hr, power per recorded second)
 * @param {{ version?: number }} [opts] version: a later write of the same record wins (its save time)
 * @returns {{ id: string, version: number, sport: string, start: number, end: number, title: string, notes: string,
 *   hr: { t: number[], v: number[] }|null, power: { t: number[], v: number[] }|null, kcal: number|null,
 *   distanceM: number|null }|null}
 */
export function healthSession(record, streams, { version = 0 } = {}) {
  if (!record || typeof record !== 'object' || typeof record.id !== 'string' || record.source === 'sim' || isHand(record)) return null;
  const kind = record.kind ?? 'ride';
  let sport = null;
  if (kind === 'ride') sport = 'bike';
  else if (kind === 'outdoor') sport = OUTDOOR[record.outdoor?.sport] ?? null;   // js/outdoor/outdoor-recorder.js
  else if (kind === 'strength') sport = sharedKindOf(record.strength?.workout);   // 4.16.1: yoga, Pilates, a stretch as such; 4.20: mobility as a stretch
  else if (kind === 'cardio') sport = 'bike';   // a session's bike part done without the bike
  else if (kind === 'machine') sport = MACHINE[record.machine?.type] ?? null;   // 3.13: a treadmill, rower, cross-trainer
  if (!sport) return null;
  const s = record.summary ?? {};
  const start = num(record.startedAt);
  const lasted = num(s.elapsedSec) ?? num(s.movingSec);
  const end = num(record.endedAt) ?? (start !== null && lasted !== null ? start + lasted * 1000 : null);
  if (start === null || end === null || end <= start) return null;
  const kcal = num(s.kcal) ?? num(s.kcalTotal);
  const distanceM = kind === 'strength' ? null : num(s.distanceM) ?? num(s.distance);
  return {
    id: record.id,
    version: Math.max(0, Math.round(num(version) ?? 0)),
    sport,
    start: Math.round(start),
    end: Math.round(end),
    title: typeof record.name === 'string' ? record.name.trim() : '',
    notes: typeof record.notes === 'string' ? record.notes.trim() : '',
    hr: series(streams, 'hr'),
    power: kind === 'ride' || kind === 'machine' ? series(streams, 'power') : null,
    kcal: kcal !== null && kcal > 0 ? Math.round(kcal) : null,
    distanceM: distanceM !== null && distanceM > 0 ? Math.round(distanceM) : null,
  };
}

/**
 * The Settings row (General › Health Connect) for the app's last status; hidden without one (Chrome).
 * @param {{ available?: string, on?: boolean, granted?: string[], asks?: string[] }|null} status health.status
 * @param {{ busy?: boolean, refused?: boolean }} [o] busy: the switch was just tapped; refused: Android did not allow it
 * @returns {{ hidden: boolean, checked: boolean, sub: string, what: string[], warn: boolean, disabled: boolean }} sub:
 *   strings key; what (4.3): the parts it names (`health.part.*`), those shared now, or those it would share
 */
export function healthRow(status, { busy = false, refused = false } = {}) {
  const row = (sub, more = {}) => ({ hidden: false, checked: false, sub, what: [], warn: false, disabled: busy, ...more });
  if (!status || typeof status !== 'object') return row('', { hidden: true, disabled: true });
  if (status.available === 'no') return row('health.na', { disabled: true });
  if (status.available === 'install') return row('health.install', { warn: true });
  if (status.on === true) return row('health.on', { checked: true, what: partsOf(['sessions', ...(status.granted ?? [])]) });
  // refused, then allowed in Android's settings: off still, and one more tap switches it on
  if (refused && !(status.granted ?? []).includes('sessions')) return row('health.blocked', { warn: true });
  return row('health.off', { what: partsOf(asksOf(status)) });
}

/**
 * 4.3: what could go to Health Connect too while it is on: the parts this app can ask for and does not have yet (after an
 * update to 1.6.0 water and food; an app before it has none to ask for). @param {object|null} status @returns {string[]}
 */
export function healthMore(status) {
  if (status?.on !== true || !Array.isArray(status.asks)) return [];
  return partsOf(status.asks.filter((right) => !(status.granted ?? []).includes(right)));
}

/**
 * The app's Health Connect, for app.js and the Settings row; every method resolves (null or false when it can't).
 * @param {{ call: Function, ready: Promise<object> }|null} bridge js/native/bridge.js, null in a browser
 */
export function createHealth(bridge) {
  let supported = false;
  let status = null;
  const ready = bridge
    ? bridge.ready.then((info) => {
      supported = Array.isArray(info?.features) && info.features.includes('health');
    }, () => {})
    : Promise.resolve();
  const quiet = (op) => (err) => {
    console.warn(`[health] ${op} failed`, err);
    return null;
  };
  const keep = (s) => {
    if (s && typeof s === 'object') status = s;
    return status;
  };

  return {
    /** Whether the app offers Health Connect (an app from before it has no 'health' feature). */
    get supported() { return supported; },
    /** The last status the app gave, or null. */
    get status() { return status; },
    /** 4.3: on, and the rider allows this part: an app's name for a permission ('waterWrite', 'heightRead'…). */
    can: (right) => status?.on === true && (status.granted ?? []).includes(right),
    /** Ask the app again. */
    async check() {
      await ready;
      if (!supported) return null;
      return bridge.call('health.status').then(keep, quiet('health.status'));
    },
    /** On: Health Connect's permission screen first (inside the rider's tap). Off: Momentum stops writing. */
    async toggle(on) {
      await ready;
      if (!supported) return null;
      if (on && status?.available === 'install') {
        await bridge.call('health.install').catch(quiet('health.install'));
        return status;
      }
      return bridge.call(on ? 'health.enable' : 'health.disable').then(keep, quiet('health.toggle'));
    },
    /** A saved record goes to Health Connect when it is on; resolves with what was written, or null. */
    async saved(record, streams, version = Date.now()) {
      await ready;
      if (!supported || status?.on !== true) return null;
      const session = healthSession(record, streams, { version });
      if (!session) return null;
      return bridge.call('health.writeSession', session).catch(quiet('health.writeSession'));
    },
    /** A record deleted in Momentum leaves Health Connect too. */
    async deleted(id) {
      await ready;
      if (!supported || status?.on !== true || typeof id !== 'string') return null;
      return bridge.call('health.deleteSession', { id }).catch(quiet('health.deleteSession'));
    },
    /**
     * Weight or height measurements from every app that shares them, newest first (rejects when Health Connect is
     * off or not allowed: the weight log says so).
     * @param {'weight'|'height'} type
     * @param {{ since?: number, until?: number, limit?: number }} [opts] epoch ms
     * @returns {Promise<{ time: number, value: number, id: string, source: string, mine: boolean }[]>} kg, or cm
     */
    async read(type, { since = 0, until = Date.now() + 60_000, limit = 1000 } = {}) {
      await ready;
      if (!supported) throw new TypeError('Health Connect is only in the Android app.');
      if (!Object.hasOwn(BODY_TYPES, type)) throw new TypeError(`Unknown type ${type}`);
      const rows = await bridge.call('health.read', { type, since, until, limit });
      return Array.isArray(rows) ? rows : [];
    },
    /**
     * One weight (kg) or height (cm) measurement; with the log's own id, writing it again replaces it.
     * @returns {Promise<{ id: string|null }>}
     */
    async write(type, value, { time = Date.now(), id = '', version = Date.now() } = {}) {
      await ready;
      if (!supported) throw new TypeError('Health Connect is only in the Android app.');
      if (!Object.hasOwn(BODY_TYPES, type) || num(value) === null || value <= 0) throw new TypeError('Bad measurement');
      return bridge.call('health.write', { type, value, time, id: String(id ?? ''), version });
    },
    /**
     * 4.3 (app 1.6.0): drinks or foods of the log (health-logs.js says what goes of each); the same id again replaces.
     * @param {'water'|'food'} type @param {{ id: string, at: number, version: number }[]} entries
     */
    async writeLog(type, entries) {
      await ready;
      if (!supported || status?.on !== true || !LOG_TYPES.includes(type) || !entries.length) return null;
      return bridge.call('health.writeLog', { type, entries }).catch(quiet('health.writeLog'));
    },
    /**
     * Entries that left their log leave Health Connect too, by the log's ids they were written with (3.13).
     * @param {'weight'|'height'|'water'|'food'} type
     * @param {string[]} ids
     */
    async remove(type, ids) {
      await ready;
      if (!supported || status?.on !== true || !(Object.hasOwn(BODY_TYPES, type) || LOG_TYPES.includes(type))) return null;
      const list = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id);
      if (!list.length) return null;
      return bridge.call('health.remove', { type, ids: list }).catch(quiet('health.remove'));
    },
  };
}
