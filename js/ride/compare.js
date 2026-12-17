// Against your last ride like this (4.17.0, UX §5.4.2 item 3a): which earlier ride a ride's page compares it with, and the
// plain differences in time, distance, heart rate and knob level. Pure: no words, and no verdict, since lower is not
// always better.

import { isNum } from '../core/format.js';
import { isRide } from '../core/activity.js';
import { isDemoRide } from './insights.js';

const DAY_MS = 86_400_000;

export const COMPARE_RULES = Object.freeze({
  days: 60,             // an older ride says nothing about today
  sameTime: 0.1,        // without a workout: a moving time within 10 % of this ride's
  sameWorkout: 0.2,     // the same workout: within 20 %, so one stopped early is never compared with a full one
  hrCoverage: 0.5,      // the grips lose the heart rate; an average of less than half a ride is another number
  hrSameBpm: 3,         // up to 3 beats apart is the same heart rate
  levelDiff: 1,         // the knob line shows from one whole level on
});

const counted = (r) => !!r && isRide(r) && !isDemoRide(r) && isNum(r.startedAt) && r.summary?.movingSec > 0;
const workoutId = (r) => (r.goal?.type === 'workout' ? r.goal.workout?.id ?? null : null);
const hrOf = (s) => (isNum(s.avgHr) && !(s.hrCoverage < COMPARE_RULES.hrCoverage) ? Math.round(s.avgHr) : null);

/** The newest earlier ride of the last 60 days with about the same time; after a bike workout, of the same workout. */
export function similarRide(ride, rides) {
  if (!counted(ride)) return null;
  const workout = workoutId(ride);
  const sec = ride.summary.movingSec;
  const apart = sec * (workout ? COMPARE_RULES.sameWorkout : COMPARE_RULES.sameTime);
  const like = (r) => (!workout || workoutId(r) === workout) && Math.abs(r.summary.movingSec - sec) <= apart;
  let best = null;
  for (const r of Array.isArray(rides) ? rides : []) {
    if (!counted(r) || r.id === ride.id || r.startedAt >= ride.startedAt) continue;
    if (ride.startedAt - r.startedAt > COMPARE_RULES.days * DAY_MS || !like(r)) continue;
    if (!best || r.startedAt > best.startedAt) best = r;
  }
  return best;
}

/**
 * This ride minus the similar one; null without such a ride. A value one of the two has not got is null; `bpm` is 0 for
 * the same heart rate; `level` only when the average knob level differs by a whole level or more.
 * @param {object} ride
 * @param {object[]} rides every saved activity
 * @returns {{ ride: object, sec: number, m: number|null, bpm: number|null, level: { now: number, then: number }|null } | null}
 */
export function compareRide(ride, rides) {
  const other = similarRide(ride, rides);
  if (!other) return null;
  const a = ride.summary;
  const b = other.summary;
  // a distance worked out from the watts is not the bike's own distance
  const sameMetre = (ride.sources?.speed === 'virtual') === (other.sources?.speed === 'virtual');
  const bpm = hrOf(a) === null || hrOf(b) === null ? null : hrOf(a) - hrOf(b);
  return {
    ride: other,
    sec: a.movingSec - b.movingSec,
    m: sameMetre && isNum(a.distanceM) && isNum(b.distanceM) ? a.distanceM - b.distanceM : null,
    bpm: bpm !== null && Math.abs(bpm) <= COMPARE_RULES.hrSameBpm ? 0 : bpm,
    level: isNum(a.avgLevel) && isNum(b.avgLevel) && Math.abs(a.avgLevel - b.avgLevel) >= COMPARE_RULES.levelDiff
      ? { now: a.avgLevel, then: b.avgLevel } : null,
  };
}
