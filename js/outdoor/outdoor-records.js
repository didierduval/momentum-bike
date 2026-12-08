// Outside records (3.1, ARCHITECTURE §10 D47; UX §7.60): the bests of your walks, runs and rides outside, for the
// Progress tab's "Outside records" page (#/stats?only=outdoor). Pure: from the saved records alone (their summaries and
// splits; no streams). Per sport: the longest distance and the longest moving time; on foot the best average pace (of
// an activity of 1 km or more), on a bike the best average speed; the fastest whole split (a km, or a mile for a rider
// in miles) of records kept in the rider's units; on foot, the fastest 5 km (five whole km splits in a row) in km.
// Demo records never count.

import { SPORTS, sportOf } from './geo.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** At least this far for a best average pace or speed. */
export const RECORD_MIN_M = 1000;

/**
 * @param {object[]} records every saved record (any kind)
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {Record<'walk'|'run'|'ride', { count: number,
 *   longest: { m: number, at: number, id: string }|null, longestTime: { sec: number, at: number, id: string }|null,
 *   bestPace: { sec: number, at: number, id: string }|null, bestSpeed: { kmh: number, at: number, id: string }|null,
 *   fastestSplit: { sec: number, at: number, id: string }|null, fastest5k: { sec: number, at: number, id: string }|null }>}
 *   only the sports with a record; bestPace in seconds per km
 */
export function outdoorRecords(records, { units = 'metric' } = {}) {
  const out = {};
  const want = units === 'imperial' ? 'imperial' : 'metric';
  for (const r of Array.isArray(records) ? records : []) {
    if (r?.kind !== 'outdoor' || r.source === 'sim' || !isNum(r.startedAt)) continue;
    const sport = sportOf(r.outdoor?.sport);
    const s = r.summary ?? {};
    const e = out[sport] ??= { count: 0, longest: null, longestTime: null, bestPace: null, bestSpeed: null,
      fastestSplit: null, fastest5k: null };
    const at = r.startedAt;
    const id = r.id;
    e.count += 1;
    if (isNum(s.distanceM) && s.distanceM > 0 && s.distanceM > (e.longest?.m ?? 0)) e.longest = { m: s.distanceM, at, id };
    if (isNum(s.movingSec) && s.movingSec > 0 && s.movingSec > (e.longestTime?.sec ?? 0)) {
      e.longestTime = { sec: s.movingSec, at, id };
    }
    if (isNum(s.distanceM) && s.distanceM >= RECORD_MIN_M && isNum(s.movingSec) && s.movingSec > 0) {
      if (sport === 'ride') {
        const kmh = (s.distanceM / s.movingSec) * 3.6;
        if (kmh > (e.bestSpeed?.kmh ?? 0)) e.bestSpeed = { kmh, at, id };
      } else {
        const pace = (s.movingSec / s.distanceM) * 1000;
        if (pace < (e.bestPace?.sec ?? Infinity)) e.bestPace = { sec: pace, at, id };
      }
    }
    const recUnits = r.outdoor?.units === 'imperial' ? 'imperial' : 'metric';
    if (recUnits !== want) continue;
    const whole = (Array.isArray(r.outdoor?.splits) ? r.outdoor.splits : []).filter((x) => x && !x.part && isNum(x.sec)
      && x.sec > 0);
    for (const x of whole) {
      if (x.sec < (e.fastestSplit?.sec ?? Infinity)) e.fastestSplit = { sec: x.sec, at, id };
    }
    if (sport !== 'ride' && want === 'metric' && whole.length >= 5) {
      for (let i = 0; i + 5 <= whole.length; i += 1) {
        const sec = whole.slice(i, i + 5).reduce((a, x) => a + x.sec, 0);
        if (sec < (e.fastest5k?.sec ?? Infinity)) e.fastest5k = { sec, at, id };
      }
    }
  }
  return Object.fromEntries(SPORTS.filter((sp) => out[sp]).map((sp) => [sp, out[sp]]));
}
