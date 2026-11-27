// The repair pass (2.0 H4; ARCHITECTURE §10 D32, PLAN §1.8, §3.11): an older app's "Recalculate all rides" rewrites
// a workout's summary as if it were a ride (its sets survive in `strength`). At start-up, in the background after
// cleanSavedGripHr(), js/app.js runs this pass: every strength record whose summary disagrees with its sets
// (strength-summary.needsRepair) gets its summary rebuilt (summarizeStrength) and is written back once.
// Each record is re-read and written in one strict transaction (db.rides.rewrite), so an edit, a delete or a restore
// landing meanwhile is never undone; one failing record never stops the others; a window that lost the one-window
// lock stops (`stop`). Demo records, records of a newer strength format (`strength.v` > 1: shown from their summary,
// never rewritten) and records without sets are left alone. Idempotent: a repaired record needs no repair. Open views
// reload on the 'ride-updated' it emits ({ all: true, count, reason: 'strength-repair' }) when it repaired any.

import { isDemo, isStrength } from '../core/activity.js';
import { needsRepair, summarizeStrength } from '../train/strength-summary.js';

/** The strength format this pass knows how to rebuild (`strength.v`). */
export const REPAIR_FORMAT = 1;

/**
 * Whether the repair pass may rebuild a record's summary at all: a non-demo strength record of the known format
 * (`strength.v` 1, or none) with a list of sets to rebuild it from.
 * @param {unknown} record
 * @returns {boolean}
 */
export function repairable(record) {
  if (!isStrength(record) || isDemo(record)) return false;
  const s = record.strength;
  if (!s || typeof s !== 'object' || (s.v !== undefined && s.v !== REPAIR_FORMAT)) return false;
  return Array.isArray(s.sets) && s.sets.length > 0;
}

/**
 * The run summarizeStrength() rebuilds a summary from (strength-run.js finish()'s shape): the record's times, the
 * workout and sets it ran, the paused and elapsed time an older recalculation kept, and a strap's heart rate from the
 * record's streams. A summary that kept no paused time gives null, so summarizeStrength works it out from the wall
 * clock and the sets (a made-up 0 would hide a real pause). The run's clock totals (strength.totals, 2.0 I1) come
 * along, so a record the player saved keeps the very numbers it showed.
 * @param {object} record
 * @param {object|null} streams
 * @returns {{ startedAt: number, endedAt: number|null, pausedSec: number|null, elapsedSec: number|null,
 *   workout: object|null, sets: object[], totals: object|null, hr: { t: number[], hr: number[] }|null }}
 */
export function runOfRecord(record, streams) {
  const sm = record.summary && typeof record.summary === 'object' ? record.summary : {};
  const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const hr = Array.isArray(streams?.t) && Array.isArray(streams?.hr) ? { t: streams.t, hr: streams.hr } : null;
  const paused = fin(sm.pausedSec);
  return {
    startedAt: record.startedAt,
    endedAt: fin(record.endedAt),
    pausedSec: paused === null ? null : Math.max(0, paused),
    elapsedSec: fin(sm.elapsedSec),
    workout: record.strength.workout ?? null,
    sets: record.strength.sets,
    totals: record.strength.totals && typeof record.strength.totals === 'object' ? record.strength.totals : null,
    hr,
  };
}

/**
 * The profile a rebuilt summary uses: the current settings' profile, with the weight the record's summary holds (the
 * weight the workout — or the recalculation that rewrote it — was saved with), so the calories stay where they were.
 * @param {object} record
 * @param {object|null} settings
 * @returns {object}
 */
export function profileOfRecord(record, settings) {
  const profile = { ...(settings?.profile ?? {}) };
  const w = record.summary?.weightKg;
  if (typeof w === 'number' && Number.isFinite(w) && w > 0) profile.weightKg = w;
  return profile;
}

/**
 * The record with its summary rebuilt from its sets, or null when it needs nothing.
 * @param {object} record
 * @param {object|null} streams
 * @param {object|null} settings
 * @param {{ needs?: (record: object) => boolean, summarize?: Function }} [deps]
 * @returns {object|null}
 */
export function repairedRecord(record, streams, settings, { needs = needsRepair, summarize = summarizeStrength } = {}) {
  if (!repairable(record) || !needs(record)) return null;
  const summary = summarize(runOfRecord(record, streams), {
    profile: profileOfRecord(record, settings), rpe: typeof record.rpe === 'number' ? record.rpe : null,
  });
  if (!summary || typeof summary !== 'object') return null;
  return { ...record, summary };
}

/**
 * Rebuild the strength summaries an older app rewrote.
 * @param {object} ctx app context (ctx.db, ctx.settings, ctx.events)
 * @param {{ stop?: () => boolean, onError?: (err: unknown, id: string) => void,
 *   needs?: (record: object) => boolean, summarize?: Function }} [opts] stop: a window that lost the lock; needs /
 *   summarize: strength-summary.js's needsRepair / summarizeStrength (tests pass their own)
 * @returns {Promise<{ repaired: number }>}
 */
export async function repairStrengthRecords(ctx, { stop = () => false, onError = () => {}, ...deps } = {}) {
  const db = ctx?.db;
  if (typeof db?.rides?.list !== 'function' || typeof db?.rides?.rewrite !== 'function') return { repaired: 0 };
  const needs = deps.needs ?? needsRepair;
  let list;
  try {
    list = await db.rides.list();
  } catch (err) {
    onError(err, null);
    return { repaired: 0 };
  }
  let repaired = 0;
  for (const record of Array.isArray(list) ? list : []) {
    if (stop()) break;
    // a cheap look at the listed copy first: a sound workout costs no transaction at start-up
    if (!repairable(record) || !needs(record)) continue;
    try {
      // the fresh copy decides (an edit or a delete may have landed since the list was read)
      const out = await db.rides.rewrite(record.id, (fresh, streams) => {
        const next = repairedRecord(fresh, streams, ctx.settings, deps);
        return next ? { ride: next } : null;
      });
      if (out) repaired += 1;
    } catch (err) {
      onError(err, record.id);
    }
  }
  if (repaired > 0 && !stop()) {
    ctx.events?.emit?.('ride-updated', { ids: null, all: true, count: repaired, reason: 'strength-repair' });
  }
  return { repaired };
}
