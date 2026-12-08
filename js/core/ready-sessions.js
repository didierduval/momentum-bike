// Ready-made sessions (3.2, ARCHITECTURE §10 D48; UX §7.61): sessions to start at once or copy into yours, as the
// ready-made workouts and plans are. Each is a session's shape (js/core/combo.js: 2–8 parts of My plans WHATs and
// outdoor parts) with an 'rs-…' id; its name is a copy key `rs.<id>.name` the caller resolves. Pure data.

import { validatePart } from './combo.js';

const rs = (id, parts) => Object.freeze({ id, name: `rs.${id}.name`, parts: Object.freeze(parts.map((p) => Object.freeze(p))) });

/** The ready-made sessions, those with a bike part first. */
export const READY_SESSIONS = Object.freeze([
  rs('rs-ride-stretch', [{ type: 'strength', id: 'st-warmup' }, { type: 'ride', sec: 2700 },
    { type: 'strength', id: 'st-stretch-ride' }]),
  rs('rs-ride-core', [{ type: 'ride', sec: 1800 }, { type: 'strength', id: 'st-core-10' },
    { type: 'strength', id: 'st-stretch' }]),
  rs('rs-walk-core', [{ type: 'outdoor', sport: 'walk', sec: 1200 }, { type: 'strength', id: 'st-core-10' }]),
  rs('rs-run-yoga', [{ type: 'outdoor', sport: 'run', sec: 1800, wid: 'ow-easy-run' }, { type: 'strength', id: 'st-yoga-flow' }]),
  rs('rs-strength-stretch', [{ type: 'strength', id: 'st-full-body' }, { type: 'strength', id: 'st-stretch' }]),
]);

/** Whether a session needs the bike (a ride or a bike workout among its parts). */
export const needsBikeParts = (session) => (Array.isArray(session?.parts) ? session.parts : [])
  .some((p) => p?.type === 'ride' || p?.type === 'bike');

/**
 * The ready-made sessions this rider can do: without the bike, those with a bike part are left out.
 * @param {{ bikeOn?: boolean }} [opts]
 */
export function readySessions({ bikeOn = true } = {}) {
  return READY_SESSIONS.filter((s) => bikeOn || !needsBikeParts(s));
}

/** A ready-made session by id, else null. */
export function readySessionById(id) {
  return READY_SESSIONS.find((s) => s.id === id) ?? null;
}

/** Every part of every ready-made session is a valid part (tests). */
export const readySessionsValid = () => READY_SESSIONS.every((s) => s.parts.length >= 2 && s.parts.every((p) => !!validatePart(p)));
