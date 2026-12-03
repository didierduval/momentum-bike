// Race your past self (UX_SPEC §7.28, ARCHITECTURE §10 D24): a ride's distance over moving time (movingTrack), the
// ghost's distance at a moving second and the moving time it needed to reach a distance, the race status at equal
// moving time (ahead / behind, the time gap, the ghost stopping, the line of a best-over-distance race), the result
// stored on the ride record, the ghosts the sheet offers (best over 5 / 10 / 20 / 30 km or mi, the last 20 rides),
// the split-time cache, the take-or-lose-the-lead voice rule and the copy as string keys with typed params. Pure: no
// DOM, no storage, no clock, no English (js/ui/strings.js renders the keys; js/ui/race.js loads and shows the race).

import { DASH, KM_PER_MI, MINUS, distance as fmtDistance, fmtDuration, isNum } from '../core/format.js';
import { validateRace } from '../core/settings.js';
import { isRide } from '../core/activity.js';   // 2.0 (D32): only a ride can be a ghost
import { isDemoRide } from './insights.js';

/** Rules of UX §7.28 (tests assert them). */
export const RACE_RULES = Object.freeze({
  distances: Object.freeze([5, 10, 20, 30]),   // "Your best over a distance", in km (mi for imperial riders)
  recentRides: 20,                              // "An earlier ride": the last 20 non-demo rides with a distance
  leadMarginM: 10,                              // the lead changes hands only this far past level (no flip-flop)
  firstVoiceSec: 60,                            // no race line in the first minute of moving time (like coach cues)
  voiceGapSec: 60,                              // at most one race line a minute (of moving time)
});

const M_PER_MI = KM_PER_MI * 1000;
const EPS = 1e-6;
const UNIT_M = Object.freeze({ metric: 1000, imperial: M_PER_MI });

/** Every split the sheet may ask for, in metres: 5 / 10 / 20 / 30 km and 5 / 10 / 20 / 30 mi (so a units switch keeps
 *  the cache). */
export const RACE_SPLITS_M = Object.freeze([...RACE_RULES.distances.map((n) => n * 1000),
  ...RACE_RULES.distances.map((n) => n * M_PER_MI)].sort((a, b) => a - b));

const round1 = (x) => Math.round(x * 10) / 10;
const num = (v) => (isNum(v) ? v : null);

/**
 * Key of a split distance in the cache and in bestOverDistance(): whole metres ('5000', '8047').
 * @param {number} m
 */
export const splitKey = (m) => String(Math.round(m));

// ---- tracks: distance over moving time ------------------------------------------------------------------------

/**
 * A ride's distance over its moving time: `dist[k]` is the ride distance (m) after k moving seconds (`dist[0]` = 0),
 * `sec` the moving seconds, `end` the distance at the last one. Moving seconds follow metrics.summarize() (D6) exactly
 * — cadence ≥ 1 rpm; a ride without any cadence: power ≥ 1 W, then speed — so the track's `sec` is the moving time
 * the header clock shows and pauses count for neither side. The stored distance is cumulative; a dip (a corrupt sample)
 * never takes the track back. Null for anything that is not a Streams object.
 * @param {object|null} streams Streams (ARCHITECTURE §6) — a saved ride's or recorder.streams
 * @returns {{ dist: number[], sec: number, end: number } | null}
 */
export function movingTrack(streams) {
  if (!streams || typeof streams !== 'object') return null;
  const n = streamLength(streams);
  const col = (key, gate) => {
    const src = Array.isArray(streams[key]) ? streams[key] : [];
    return (i) => gate(src[i]);
  };
  const cadence = col('cadence', (v) => (isNum(v) && v >= 0 && v <= 200 ? v : null));
  const power = col('power', (v) => (isNum(v) && v <= 2000 ? Math.max(0, v) : null));
  const speed = col('speed', (v) => (isNum(v) && v >= 0 && v <= 80 ? v : null));
  const any = (get) => { for (let i = 0; i < n; i += 1) if (get(i) !== null) return true; return false; };
  const by = any(cadence) ? cadence : any(power) ? power : speed;
  const distance = Array.isArray(streams.distance) ? streams.distance : [];
  const dist = [0];
  let last = 0;
  for (let i = 0; i < n; i += 1) {
    const d = distance[i];
    if (isNum(d) && d > last) last = d;
    const v = by(i);
    if (v !== null && v >= 1) dist.push(last);
  }
  return { dist, sec: dist.length - 1, end: dist[dist.length - 1] };
}

function streamLength(streams) {
  if (Array.isArray(streams.t) && streams.t.length) return streams.t.length;
  let n = 0;
  for (const key of ['distance', 'cadence', 'power', 'speed']) {
    if (Array.isArray(streams[key])) n = Math.max(n, streams[key].length);
  }
  return n;
}

/**
 * A track a ghost can be raced on: some moving time and some distance (a ride without a distance stream cannot).
 * @param {object|null} track movingTrack()
 */
export function usableTrack(track) {
  return !!track && Array.isArray(track.dist) && track.sec > 0 && track.end > 0;
}

/**
 * Distance (m) of a track after `sec` moving seconds, interpolated within the second; 0 before the start, the end
 * distance from the track's last moving second on (a ghost that stopped stays where it stopped).
 * @param {{ dist: number[], sec: number, end: number }|null} track
 * @param {number} sec
 * @returns {number}
 */
export function distanceAt(track, sec) {
  if (!track || !isNum(sec) || sec <= 0) return 0;
  if (sec >= track.sec) return track.end;
  const k = Math.floor(sec);
  const a = track.dist[k] ?? track.end;
  const b = track.dist[k + 1] ?? track.end;
  return a + (b - a) * (sec - k);
}

/**
 * Moving time (s, interpolated within the second) at which a track first reached `m` metres; 0 for 0 m, null when it
 * never got that far.
 * @param {{ dist: number[], sec: number, end: number }|null} track
 * @param {number} m
 * @returns {number|null}
 */
export function timeAt(track, m) {
  if (!track || !isNum(m)) return null;
  if (m <= 0) return 0;
  if (m > track.end + EPS) return null;
  const d = track.dist;
  let lo = 1;
  let hi = d.length - 1;
  while (lo < hi) {                       // the first moving second at or past m (the distances never go down)
    const mid = (lo + hi) >> 1;
    if (d[mid] >= m - EPS) hi = mid;
    else lo = mid + 1;
  }
  const a = d[lo - 1];
  const b = d[lo];
  const t = lo - 1 + (b > a ? Math.min(1, Math.max(0, (m - a) / (b - a))) : 1);
  return Math.min(t, track.sec);
}

/**
 * The ghost of a best-over-distance race: the best ride as far as the line, where it then waits (what it rode after
 * the line does not count). Null when the ride never reached the distance.
 * @param {{ dist: number[], sec: number, end: number }|null} track
 * @param {number} m the race distance
 * @returns {{ dist: number[], sec: number, end: number } | null} sec = its moving time to the line (fractional)
 */
export function cutTrack(track, m) {
  const line = timeAt(track, m);
  if (line === null || !(m > 0)) return null;
  const k = Math.ceil(line - EPS);
  return { dist: track.dist.slice(0, k + 1).map((d) => Math.min(d, m)), sec: line, end: m };
}

// ---- the race ---------------------------------------------------------------------------------------------------

/**
 * Where the race stands (UX §7.28), compared at equal moving time — both sides only move while moving.
 * - `gapM` = your distance − the ghost's at the same moving second (> 0: you are ahead);
 * - `gapSec` = the moving time the ghost needed to reach your distance − yours (> 0: you are ahead); beyond everything
 *   the ghost rode, the ghost's time to its own end − yours to that point; null before either side has a distance;
 * - phase 'racing'; 'stopped' (an earlier ride that ended before you: the gap stays as it was at its last moving
 *   second); 'done' (best over a distance: you reached the line — `you` and `best` are the two times to it, gapSec =
 *   best − you, gapM how far the ghost was from the line when you crossed it).
 * @param {object|null} ghost movingTrack() of the ghost ride (a best-over-distance race cuts it at the line; pass it
 *   cut once with cutTrack() to save the work)
 * @param {object|null} mine movingTrack() of this ride so far
 * @param {{ distanceM?: number|null }} [race] goals.race
 * @returns {{ phase: 'racing'|'stopped'|'done', atSec: number, gapM: number, gapSec: number|null,
 *   you?: number, best?: number } | null}
 */
export function raceStatus(ghost, mine, { distanceM = null } = {}) {
  if (!usableTrack(ghost) || !mine) return null;
  if (isNum(distanceM) && distanceM > 0) {
    const line = ghost.end > distanceM + EPS ? cutTrack(ghost, distanceM) : ghost;   // callers may pass it uncut
    if (!usableTrack(line) || line.end < distanceM - EPS) return null;               // it never reached the line
    const you = timeAt(mine, distanceM);
    if (you !== null) {
      const best = line.sec;
      return { phase: 'done', atSec: you, gapM: distanceM - distanceAt(line, you), gapSec: best - you, you, best };
    }
    return gapAt(line, mine, mine.sec, 'racing');
  }
  return mine.sec >= ghost.sec ? gapAt(ghost, mine, ghost.sec, 'stopped') : gapAt(ghost, mine, mine.sec, 'racing');
}

function gapAt(ghost, mine, sec, phase) {
  const mineM = distanceAt(mine, sec);
  const common = Math.min(mineM, ghost.end);
  const tg = common > 0 ? timeAt(ghost, common) : null;
  const tm = common > 0 ? timeAt(mine, common) : null;
  const gapSec = tg !== null && tm !== null ? tg - tm : null;
  return { phase, atSec: sec, gapM: mineM - distanceAt(ghost, sec), gapSec };
}

/**
 * The result stored on the ride record (CONTRACT_CHANGES §6.1): `{ rideId, distanceM, gapM, gapSec, complete }` —
 * gaps as raceStatus() at the end of the ride, to 0.1 m / 0.1 s; `complete` when the race had an end (the ghost
 * stopped before you, or you reached the line), so "beat" is earned, not a lead at the moment you stopped.
 * @param {object|null} ghost the raced ride's movingTrack() (or its cutTrack() for a best-over-distance race)
 * @param {object|null} mine movingTrack() of the finished ride
 * @param {{ rideId: string, distanceM: number|null }|null} race goals.race of the ride
 * @returns {{ rideId: string, distanceM: number|null, gapM: number, gapSec: number|null, complete: boolean } | null}
 */
export function raceResult(ghost, mine, race) {
  const r = validateRace(race);
  const st = r ? raceStatus(ghost, mine, r) : null;
  if (!st) return null;
  return { rideId: r.rideId, distanceM: r.distanceM, gapM: round1(st.gapM),
    gapSec: isNum(st.gapSec) ? round1(st.gapSec) : null, complete: st.phase !== 'racing' };
}

/**
 * A stored race result as it can be shown, or null (anything else on the record is ignored).
 * @param {unknown} race ride.race
 * @returns {{ rideId: string, distanceM: number|null, gapM: number, gapSec: number|null, complete: boolean } | null}
 */
export function storedRace(race) {
  const r = validateRace(race);
  if (!r || !isNum(race.gapM)) return null;
  return { ...r, gapM: race.gapM, gapSec: num(race.gapSec), complete: race.complete === true };
}

// ---- which ghosts the sheet offers ------------------------------------------------------------------------------

const counted = (r) => !!r && isRide(r) && !isDemoRide(r) && typeof r.id === 'string' && isNum(r.startedAt)
  && isNum(r.summary?.distanceM) && r.summary.distanceM > 0 && isNum(r.summary?.movingSec) && r.summary.movingSec > 0;

/**
 * A ride that can be a ghost: not a demo ride (demo rides never are), with a distance and a moving time. Rides only:
 * a workout or any other kind of record never is (2.0, PLAN §3.10).
 * @param {object|null} ride
 */
export function canBeGhost(ride) {
  return counted(ride);
}

/**
 * "An earlier ride": the newest RACE_RULES.recentRides (20) rides that can be ghosts, newest first.
 * @param {object[]} rides any order
 * @returns {object[]}
 */
export function recentGhosts(rides) {
  return (Array.isArray(rides) ? rides : []).filter(counted).sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, RACE_RULES.recentRides);
}

/**
 * "Your best over a distance": 5 / 10 / 20 / 30 km (mi for imperial riders) that some earlier non-demo ride reached.
 * @param {object[]} rides
 * @param {'metric'|'imperial'} [units]
 * @returns {{ n: number, distanceM: number }[]}
 */
export function raceDistances(rides, units = 'metric') {
  const unit = UNIT_M[units] ?? UNIT_M.metric;
  let longest = 0;
  for (const r of Array.isArray(rides) ? rides : []) if (counted(r)) longest = Math.max(longest, r.summary.distanceM);
  return RACE_RULES.distances.filter((n) => n * unit <= longest + EPS)
    .map((n) => ({ n, distanceM: Math.round(n * unit * 1000) / 1000 }));
}

/**
 * Moving time (s, 0.1 s) at which a ride first reached each split of RACE_SPLITS_M it reached.
 * @param {object|null} track movingTrack() of the ride
 * @returns {Record<string, number>} splitKey() → seconds
 */
export function splitTimes(track) {
  const out = {};
  if (!usableTrack(track)) return out;
  for (const m of RACE_SPLITS_M) {
    const t = timeAt(track, m);
    if (t !== null) out[splitKey(m)] = round1(t);
  }
  return out;
}

/**
 * The cache entry of a ride's split times (kv 'raceSplits'): its summary's distance and moving time as a fingerprint
 * (a recalculation that changes the distance makes it stale) and the splits.
 * @param {object} ride
 * @param {object|null} track movingTrack() of its streams
 * @returns {{ d: number, n: number, s: Record<string, number> }}
 */
export function splitsEntry(ride, track) {
  return { d: round1(ride?.summary?.distanceM ?? 0), n: ride?.summary?.movingSec ?? 0, s: splitTimes(track) };
}

/**
 * A cached entry still describes this ride (same distance and moving time in its summary).
 * @param {unknown} entry
 * @param {object} ride
 */
export function splitsFresh(entry, ride) {
  return !!entry && typeof entry === 'object' && entry.d === round1(ride?.summary?.distanceM ?? NaN)
    && entry.n === ride?.summary?.movingSec && !!entry.s && typeof entry.s === 'object';
}

/**
 * Your fastest earlier ride to a distance — the moving time when its distance stream first reached it; a tie keeps
 * the earlier ride (as records do). Demo rides never count.
 * @param {object[]} rides
 * @param {Record<string, { s: Record<string, number> }>} splits ride id → splitsEntry()
 * @param {number} distanceM
 * @returns {{ rideId: string, startedAt: number, sec: number } | null}
 */
export function bestOverDistance(rides, splits, distanceM) {
  if (!isNum(distanceM) || distanceM <= 0) return null;
  const key = splitKey(distanceM);
  let best = null;
  for (const r of Array.isArray(rides) ? rides : []) {
    if (!counted(r) || r.summary.distanceM + 0.5 < distanceM) continue;
    const sec = num(splits?.[r.id]?.s?.[key]);
    if (sec === null) continue;
    if (!best || sec < best.sec || (sec === best.sec && r.startedAt < best.startedAt)) {
      best = { rideId: r.id, startedAt: r.startedAt, sec };
    }
  }
  return best;
}

/**
 * The race of the next ride, if its ghost is still here: goals.race when the ride it names can be a ghost (a deleted
 * or a demo ride means no race — quietly).
 * @param {unknown} race settings.goals.race
 * @param {object[]} rides
 * @returns {{ race: { rideId: string, distanceM: number|null }, ghost: object } | null}
 */
export function armedRace(race, rides) {
  const r = validateRace(race);
  if (!r) return null;
  const ghost = (Array.isArray(rides) ? rides : []).find((x) => x?.id === r.rideId);
  return ghost && canBeGhost(ghost) ? { race: r, ghost } : null;
}

// ---- voice: one line when you take or lose the lead ------------------------------------------------------------

/**
 * Who leads, with a margin (RACE_RULES.leadMarginM) so a level race never flips the lead every second, and when to
 * say so: one line when the lead changes hands — the first one once a side leads — never in the first minute of
 * moving time, at most once a minute, never after the race has an end (UX §7.28, §8).
 */
export class LeadTracker {
  constructor() {
    this.side = null;
    this.spoken = null;
    this.at = -Infinity;
  }

  /**
   * @param {{ phase: string, gapM: number }|null} status raceStatus()
   * @param {number} movingSec this ride's moving seconds
   * @returns {'ahead'|'behind'|null} the line to say now
   */
  step(status, movingSec) {
    if (!status || status.phase !== 'racing' || !isNum(status.gapM) || !isNum(movingSec)) return null;
    if (status.gapM >= RACE_RULES.leadMarginM) this.side = 'ahead';
    else if (status.gapM <= -RACE_RULES.leadMarginM) this.side = 'behind';
    if (!this.side || this.side === this.spoken) return null;
    if (movingSec < RACE_RULES.firstVoiceSec || movingSec - this.at < RACE_RULES.voiceGapSec) return null;
    this.spoken = this.side;
    this.at = movingSec;
    return this.side;
  }
}

// ---- copy (string keys and typed params; js/ui/strings.js renders them) ----------------------------------------

/**
 * A time to a distance, to the nearest second ("18:20"; the clock floors, but 1099.99 s to the line is 18:20).
 * @param {number|null} sec
 * @returns {string}
 */
export function fmtTime(sec) {
  return isNum(sec) && sec >= 0 ? fmtDuration(Math.round(sec)) : DASH;
}

/**
 * A time gap: "+0:14" (you are ahead), "−0:09" (true minus), "0:00".
 * @param {number|null} sec
 * @returns {string}
 */
export function fmtGap(sec) {
  if (!isNum(sec)) return DASH;
  const r = Math.round(sec);
  if (r === 0) return fmtDuration(0);
  return `${r > 0 ? '+' : MINUS}${fmtDuration(Math.abs(r))}`;
}

/**
 * A distance gap in the app's distance format (km or mi, 2 decimals, UX §6): "0.12 km"; `zero` when it reads 0.00.
 * @param {number|null} m
 * @param {'metric'|'imperial'} [units]
 * @returns {{ text: string, zero: boolean }}
 */
export function gapDistance(m, units = 'metric') {
  const d = fmtDistance(isNum(m) ? Math.abs(m) : null, units === 'imperial' ? 'imperial' : 'metric');
  return { text: `${d.value} ${d.unit}`, zero: Number(d.value.replace(',', '.')) === 0 };
}

/**
 * A race distance in words: "10 km", "5 mi"; another unit's distance with 1 decimal ("6.2 mi").
 * @param {number} m
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function raceDistanceText(m, units = 'metric') {
  const u = units === 'imperial' ? 'imperial' : 'metric';
  const n = isNum(m) ? m / UNIT_M[u] : null;
  if (n === null) return DASH;
  const whole = Math.abs(n - Math.round(n)) < 0.01;
  return `${whole ? Math.round(n) : n.toFixed(1)} ${u === 'imperial' ? 'mi' : 'km'}`;
}

/**
 * The live chip (UX §7.28): its look and words for raceStatus().
 * - racing: "0.12 km ahead" (look 'ahead', arrow up) + the time gap "+0:14" / "0.09 km behind" (arrow down) + "−0:09"
 *   / "Level" (the gap reads 0.00, no icon);
 * - stopped: the final gap, then "Your past self stopped here" (flag);
 * - done: "You 18:20 · best 18:42" (flag; look 'ahead' when you beat it).
 * @param {ReturnType<typeof raceStatus>} status
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {{ phase: string, look: 'ahead'|'behind'|'level', icon: string|null, main: { key: string, params: object },
 *   aux: { key?: string, text?: string } | null } | null}
 */
export function raceChipModel(status, { units = 'metric' } = {}) {
  if (!status) return null;
  if (status.phase === 'done') {
    const won = Math.round(status.gapSec) > 0;
    const lost = Math.round(status.gapSec) < 0;
    return { phase: 'done', look: won ? 'ahead' : lost ? 'behind' : 'level', icon: 'flag',
      main: { key: 'race.done', params: { you: fmtTime(status.you), best: fmtTime(status.best) } }, aux: null };
  }
  const d = gapDistance(status.gapM, units);
  const side = d.zero ? 'level' : status.gapM > 0 ? 'ahead' : 'behind';
  const main = side === 'level' ? { key: 'race.level', params: {} }
    : { key: side === 'ahead' ? 'race.ahead' : 'race.behind', params: { distance: d.text } };
  if (status.phase === 'stopped') {
    return { phase: 'stopped', look: side, icon: 'flag', main, aux: { key: 'race.stopped' } };
  }
  const gap = side !== 'level' && isNum(status.gapSec) ? fmtGap(status.gapSec) : null;
  return { phase: 'racing', look: side, icon: side === 'ahead' ? 'arrow-up' : side === 'behind' ? 'arrow-down' : null,
    main, aux: gap ? { text: gap } : null };
}

/**
 * The result card of the summary and the ride detail (UX §5.4.2): the headline — a complete race "You beat your past
 * self by 0:42" (the time gap; the distance when no time gap) / "0.12 km behind your past self" (a best-over-distance
 * race: the time, "0:23 behind your past self") / "Level with your past self"; a race you stopped before it had an end
 * "0.12 km ahead of your past self" / "… behind …" — and what was raced: "Your best over 10 km · you 18:20 · best
 * 18:42" (the times when you reached the line) / "Your ride of Wed 18 Nov · 10.42 km · 32:10" (when that ride is
 * still here; without it no line).
 * @param {unknown} race ride.race
 * @param {{ units?: 'metric'|'imperial', you?: number|null, ghost?: object|null, day?: string|null }} [opts]
 *   you: this ride's moving time to the race distance; ghost: the raced ride when still here; day: its date label
 * @returns {{ outcome: 'won'|'lost'|'level'|'ahead'|'behind', title: { key: string, params: object },
 *   sub: { key: string, params: object } | null, value: string } | null} value: the gap for the explanation sheet
 */
export function raceResultCopy(race, { units = 'metric', you = null, ghost = null, day = null } = {}) {
  const r = storedRace(race);
  if (!r) return null;
  const dist = gapDistance(r.gapM, units);
  const whole = isNum(r.gapSec) ? Math.abs(Math.round(r.gapSec)) : 0;
  const time = whole >= 1 ? fmtDuration(whole) : null;
  let outcome;
  let gap;
  if (r.distanceM !== null && r.complete) {          // best over a distance, line reached: the times decide
    outcome = time === null ? 'level' : r.gapSec > 0 ? 'won' : 'lost';
    gap = time;
  } else if (r.complete) {                            // an earlier ride that stopped before you
    outcome = dist.zero ? 'level' : r.gapM > 0 ? 'won' : 'lost';
    gap = outcome === 'won' ? (r.gapSec > 0 && time ? time : dist.text) : dist.text;
  } else {                                            // you stopped first: a lead, not a win
    outcome = dist.zero ? 'level' : r.gapM > 0 ? 'ahead' : 'behind';
    gap = dist.text;
  }
  const titleKey = { won: 'race.result.won', lost: 'race.result.lost', level: 'race.result.level',
    ahead: 'race.result.ahead', behind: 'race.result.lost' }[outcome];
  const title = { key: titleKey, params: outcome === 'level' ? {} : { gap } };
  let sub = null;
  if (r.distanceM !== null) {
    const reached = r.complete && isNum(you);
    sub = { key: 'race.result.best', params: { distance: raceDistanceText(r.distanceM, units),
      you: reached ? fmtTime(you) : null, best: reached && isNum(r.gapSec) ? fmtTime(you + r.gapSec) : null } };
  } else if (ghost && day) {
    const d = fmtDistance(ghost.summary?.distanceM ?? null, units === 'imperial' ? 'imperial' : 'metric');
    sub = { key: 'race.result.ride', params: { day, distance: `${d.value} ${d.unit}`,
      time: fmtDuration(ghost.summary?.movingSec ?? null) } };
  }
  return { outcome, title, sub, value: outcome === 'level' ? DASH : gap ?? DASH };
}

// ---- 2.10.0 race a lap: the lap in progress against the last or the fastest lap of this ride --------------------

/** Rules of the lap race (tests assert them). */
export const LAP_RACE_RULES = Object.freeze({
  minSec: 30,   // a lap is raced only with at least 30 s of moving time and some distance (no accidental double tap)
});

/**
 * A lap's track (movingTrack() of its samples), its distance counted from the lap's start: the same moving seconds
 * and distances the ghost race uses, so raceStatus() compares two laps exactly as it compares two rides.
 * @param {object|null} streams the ride's Streams (recorder.streams)
 * @param {number} startIdx the lap's first sample
 * @param {number|null} [endIdx] after its last sample (null: the lap in progress)
 * @returns {{ dist: number[], sec: number, end: number } | null}
 */
export function lapTrack(streams, startIdx, endIdx = null) {
  if (!streams || typeof streams !== 'object') return null;
  const n = streamLength(streams);
  const a = Math.min(n, Math.max(0, Number.isInteger(startIdx) ? startIdx : 0));
  const b = Math.min(n, Math.max(a, Number.isInteger(endIdx) ? endIdx : n));
  const distance = Array.isArray(streams.distance) ? streams.distance : [];
  let base = 0;   // the ride distance before the lap (cumulative; a corrupt sample never takes it back)
  for (let i = 0; i < a; i += 1) if (isNum(distance[i]) && distance[i] > base) base = distance[i];
  const slice = {};
  for (const key of ['cadence', 'power', 'speed']) if (Array.isArray(streams[key])) slice[key] = streams[key].slice(a, b);
  slice.distance = distance.slice(a, b).map((d) => (isNum(d) ? Math.max(0, d - base) : d));
  slice.t = Array.from({ length: b - a }, (_, k) => k);
  return movingTrack(slice);
}

/**
 * The lap the lap in progress races: 'last' the latest finished lap, 'fastest' the finished lap with the highest
 * average speed (distance ÷ moving time; the earlier one on a tie). Only laps of ≥ 30 s moving with a distance count
 * (an earlier usable lap stands in for a too-short last one). Null when off or no finished lap is usable yet.
 * @param {object[]} laps recorder.lapStats() (the last one is the lap in progress)
 * @param {'off'|'last'|'fastest'} mode settings.ride.lapRace
 * @returns {number|null} the raced lap's index (its number)
 */
export function racedLap(laps, mode) {
  if (mode !== 'last' && mode !== 'fastest') return null;
  const done = (Array.isArray(laps) ? laps.slice(0, -1) : [])
    .filter((l) => isNum(l?.index) && isNum(l.movingSec) && l.movingSec >= LAP_RACE_RULES.minSec
      && isNum(l.distanceM) && l.distanceM > 0);
  if (!done.length) return null;
  if (mode === 'last') return done[done.length - 1].index;
  let best = done[0];
  for (const l of done) if (l.distanceM / l.movingSec > best.distanceM / best.movingSec + EPS) best = l;
  return best.index;
}

/**
 * The lap race's words (the ghost race's look, raceChipModel): "0.12 km ahead of lap 2" + "+0:14" / "… behind lap 2" /
 * "Level with lap 2"; once the lap in progress has ridden longer than the raced lap: the gap where that lap ended,
 * then "Lap 2 ended here". `short` (the hero's chip, a narrow place): "Lap 2 +0.12 km" / "Lap 2 −0.12 km" /
 * "Lap 2 level".
 * @param {ReturnType<typeof raceStatus>} status raceStatus(lapTrack(raced lap), lapTrack(lap in progress))
 * @param {{ units?: 'metric'|'imperial', lap: number, short?: boolean }} opts lap: the raced lap's number
 */
export function lapRaceChipModel(status, { units = 'metric', lap, short = false } = {}) {
  const m = raceChipModel(status, { units });
  if (!m || m.phase === 'done') return null;
  const level = m.main.key === 'race.level';
  const sign = m.look === 'behind' ? MINUS : '+';
  const main = short
    ? (level ? { key: 'lapRace.shortLevel', params: { n: lap } }
      : { key: 'lapRace.short', params: { n: lap, gap: `${sign}${m.main.params.distance}` } })
    : { key: { 'race.ahead': 'lapRace.ahead', 'race.behind': 'lapRace.behind', 'race.level': 'lapRace.level' }[m.main.key],
      params: { ...m.main.params, n: lap } };
  return m.phase === 'stopped' ? { ...m, main, aux: { key: 'lapRace.ended', params: { n: lap } } } : { ...m, main };
}
