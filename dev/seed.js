// Dev-only seeder: realistic Momentum rides over the last ~14 weeks, made by driving the real RideRecorder with
// synthetic Toputure TEB6 readings (cadence × knob level, console speed and counters, grip or strap heart rate)
// on a fast fake clock, then saved with the real db module (rides.put(ride, streams)) into the IndexedDB named by
// ?db=<name> (default 'dev-seed'). Same seed + same day → same rides. planRides / simulateRide / generateRides
// are pure (tests/history-logic.test.mjs); seedDatabase / clearDatabase need IndexedDB (dev/seed.html) and refuse
// to run off localhost or on the app's own database: GitHub Pages publishes dev/ with the app (pwa-6).

import { RideRecorder } from '../js/ride/recorder.js';
import {
  achievements, cadenceForPower, estimatePower, powerRecipe, rpeLoad, targetBand,
} from '../js/ride/metrics.js';
import { effectiveFtp, mergeSettings, patchSettings } from '../js/core/settings.js';
import { DB_NAME, createDb } from '../js/data/db.js';

/** Database the seeder writes when the page has no ?db= flag. */
export const DEFAULT_DB = 'dev-seed';

/**
 * Local development hosts — the same rule as isDevHost() in js/app.js (not imported from there: importing app.js in a
 * browser boots the app): localhost, 127.0.0.1, [::1] and *.localhost.
 * @param {string} hostname
 */
export function isLocalDevHost(hostname) {
  const name = String(hostname ?? '').toLowerCase();
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || name === '::1'
    || name.endsWith('.localhost');
}

/**
 * Throws unless the seeder may write database `name` here: never the app's own database ('momentum-bike': a rider's
 * real rides and settings), never a name app.js would not accept for ?db=, and in a browser only on a local dev host
 * (the published copy of dev/seed.html must not be able to wipe a phone).
 * @param {string} name
 * @param {string|null} [hostname] location.hostname; null outside a browser (Node tests)
 */
export function assertSeedTarget(name, hostname = globalThis.location?.hostname ?? null) {
  if (name === DB_NAME) throw new Error(`The seeder never touches the app's own database "${DB_NAME}".`);
  if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
    throw new Error('Use a database name of letters, digits, "-" or "_" (at most 64).');
  }
  if (hostname !== null && hostname !== undefined && !isLocalDevHost(hostname)) {
    throw new Error('The seeder only runs on localhost.');
  }
}

/** What a Toputure TEB6 offers (CONTRACT_CHANGES §2.2): telemetry, manual 16-level knob, no control. */
export const TEB6_CAPS = Object.freeze({
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
});
const TEB6_INFO = Object.freeze({ name: 'Toputure TEB6', protocol: 'ftms' });
const DEMO_INFO = Object.freeze({ name: 'Demo bike', protocol: 'sim' });
const FREE_GOAL = Object.freeze({ type: 'free', value: null, zone: null });

const KMH_PER_RPM = 0.2579;          // TEB firmware speed (js/ble/sim.js)
const SET_FTP = 175;                 // the rider's own FTP once set ('set' mode)
const REST_HR = 58;
const PROFILE = Object.freeze({ name: 'Alex', weightKg: 78, heightCm: 180, birthYear: 1979, sex: 'male' });
const TRUE_FTP = [166, 193];         // what the rider could really hold, first → last week (they get fitter)
const NOTES = ['Legs heavy after work.', 'New saddle height — felt better.', 'Watched a film, easy spin.',
  'Hot room, lots of water.'];

// ---- small helpers -----------------------------------------------------------------------------------

/**
 * Deterministic PRNG (mulberry32): the same seed gives the same sequence in Node and every browser.
 * @param {number} seed
 * @returns {() => number} uniform [0, 1)
 */
export function mulberry32(seed) {
  let a = (Math.floor(Number(seed)) >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = (rng, lo, hi) => lo + (hi - lo) * rng();
const intBetween = (rng, lo, hi) => Math.floor(between(rng, lo, hi + 1));
const chance = (rng, p) => rng() < p;
const gauss = (rng) => {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
};
/** Local midnight `n` calendar days after the day of `ms` (DST-safe). */
const addDays = (ms, n) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};
const atTime = (dayMs, h, m) => {
  const d = new Date(dayMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
};
const weekday = (ms) => (new Date(ms).getDay() + 6) % 7;   // Monday 0 … Sunday 6

function pickWeighted(rng, entries) {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [value, w] of entries) {
    r -= w;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

// ---- settings ----------------------------------------------------------------------------------------

/**
 * Settings the seeded app starts with: onboarded, a 78 kg rider aged 47, weekly goal 150 min; ftpMode 'set' → FTP
 * 175 W set by the rider 38 days ago (earlier rides used the provisional FTP), 'provisional' → no FTP (D1).
 * @param {{ ftpMode?: 'set'|'provisional', now?: number }} [opts]
 */
export function seedSettings({ ftpMode = 'set', now = Date.now() } = {}) {
  const set = ftpMode !== 'provisional';
  return mergeSettings({
    onboarded: true,
    units: 'metric',
    profile: {
      ...PROFILE,
      ftp: set ? SET_FTP : null,
      ftpSource: set ? 'user' : null,
      ftpSetAt: set ? atTime(addDays(now, -38), 20, 5) : null,
    },
    goals: { weeklyMinutes: 150, ride: FREE_GOAL },
  }, { nowYear: new Date(now).getFullYear() });
}

/** Settings in force for one ride: FTP of that day, auto-lap, start level and goal (frozen by the recorder). */
export function rideSettings(base, spec) {
  return patchSettings(base, {
    profile: { ftp: spec.ftp, ftpSource: spec.ftp ? 'user' : null },
    ride: { autoLapMin: spec.autoLapMin ?? 0, autoLapKm: spec.autoLapKm ?? 0 },
    bike: { level: spec.segments[0].level, demo: spec.demo === true },
    goals: { ride: spec.goal ?? FREE_GOAL },
  });
}

// ---- segments ----------------------------------------------------------------------------------------

/** Knob level whose estimate at `rpm` is closest to `watts`. */
function levelFor(watts, rpm) {
  let best = 1;
  let diff = Infinity;
  for (let level = 1; level <= 16; level += 1) {
    const d = Math.abs(estimatePower(rpm, level) - watts);
    if (d < diff) {
      diff = d;
      best = level;
    }
  }
  return best;
}

/** A steady block: the rider settles on the level nearest the effort, then the cadence that gives the watts. */
function effort(sec, watts, rpm = 82, extra = {}) {
  const level = extra.level ?? levelFor(watts, rpm);
  const cad = cadenceForPower(watts, level) ?? rpm;
  return { sec: Math.max(1, Math.round(sec)), level, rpm: clamp(cad, 50, 112), sd: 2.4, ...extra };
}

/** Steady blocks of 6–13 min at lo…hi × FTP with 76–90 rpm (the knob moves between them). */
function blocks(rng, totalSec, tf, lo, hi) {
  const out = [];
  let left = Math.round(totalSec);
  while (left > 0) {
    const sec = left < 900 ? left : Math.min(left, intBetween(rng, 360, 780));
    out.push(effort(sec, between(rng, lo, hi) * tf, between(rng, 76, 90)));
    left -= sec;
  }
  return out;
}

/** A target-zone block that follows the app's recipe for the zone at the FTP the app uses. */
function zoneBlock(sec, zone, ftp, currentLevel, extra = {}) {
  const band = targetBand(zone, ftp);
  const recipe = band ? powerRecipe(band, { currentLevel }) : null;
  const s = recipe?.suggested;
  if (!s?.feasible) return effort(sec, band ? band.midW : 0.7 * ftp, 82, extra);
  return { sec: Math.round(sec), level: s.level, rpm: (s.lowRpm + s.highRpm) / 2, sd: 1.5, ...extra };
}

/** Estimated distance (m) and kcal of planned segments (no noise), to size goal rides. */
function estimateTotals(segments) {
  let m = 0;
  let kj = 0;
  for (const seg of segments) {
    if (seg.stop) continue;
    m += (seg.sec * seg.rpm * KMH_PER_RPM) / 3.6;
    kj += (seg.sec * estimatePower(seg.rpm, seg.level)) / 1000;
  }
  return { m, kcal: kj / (4.184 * 0.22) };
}

/** Lengthen the last steady segment until `pass(totals)` holds (distance / kcal goals). */
function extendUntil(segments, pass, guard = 200) {
  const main = segments[segments.length - 2] ?? segments[segments.length - 1];
  for (let k = 0; k < guard && !pass(estimateTotals(segments)); k += 1) main.sec += 30;
}

const warm = (min, tf) => effort(min * 60, 0.52 * tf, 76);
const cool = (min, tf, extra = {}) => effort(min * 60, 0.45 * tf, 72, extra);

/** Insert a stop (auto-pause, or a manual pause) into the middle of a block list. */
function withStop(rng, segs, { sec, manual = false }) {
  const k = Math.max(1, Math.floor(segs.length / 2));
  const at = segs[k];
  const split = Math.floor(at.sec * between(rng, 0.3, 0.7));
  const first = { ...at, sec: split };
  const second = { ...at, sec: at.sec - split };
  segs.splice(k, 1, first, { sec, level: at.level, rpm: 0, sd: 0, stop: true, manual }, second);
  return segs;
}

// ---- ride types --------------------------------------------------------------------------------------

const TYPE_RPE = { recovery: 2, short: 4, endurance: 4, z2: 4, tempo: 6, long: 6, intervals: 8, threshold: 8 };

/** Goal, segments, laps and stops of one ride type. tf = the rider's real FTP that day, ftp = the app's FTP. */
function buildRide(rng, type, tf, ftp, flags) {
  switch (type) {
    case 'demo': {
      return { goal: null, segments: [{ sec: intBetween(rng, 6, 12) * 60, level: 4, rpm: 85, sd: 3 }] };
    }
    case 'recovery': {
      const goal = chance(rng, 0.5) ? { type: 'time', value: 1200, zone: null } : null;
      const main = goal ? 21 * 60 : intBetween(rng, 15, 25) * 60;
      return { goal, segments: [warm(3, tf), effort(main - 180, between(rng, 0.44, 0.52) * tf, between(rng, 68, 76))] };
    }
    case 'short': {
      const min = chance(rng, 0.5) ? 10 : 15;
      const goal = { type: 'time', value: min * 60, zone: null };
      return { goal, segments: [effort((min + 1) * 60, between(rng, 0.62, 0.7) * tf, 84)] };
    }
    case 'endurance': {
      const kind = pickWeighted(rng, [['free', 0.35], ['distance', 0.2], ['kcal', 0.15], ['time', 0.3]]);
      const segs = [warm(5, tf), ...blocks(rng, intBetween(rng, 30, 50) * 60, tf, 0.6, 0.72), cool(3, tf)];
      let goal = null;
      if (kind === 'distance') {
        goal = { type: 'distance', value: chance(rng, 0.7) ? 10000 : 15000, zone: null };
        extendUntil(segs, (x) => x.m >= goal.value + 250);
      } else if (kind === 'kcal') {
        goal = { type: 'kcal', value: 300, zone: null };
        extendUntil(segs, (x) => x.kcal >= 315);
      } else if (kind === 'time') {
        goal = { type: 'time', value: 2700, zone: null };
        // most riders make it; one in four stops a few minutes short
        const total = segs.reduce((a, s) => a + s.sec, 0);
        const want = chance(rng, 0.75) ? 2700 + intBetween(rng, 60, 240) : 2700 - intBetween(rng, 120, 420);
        segs[segs.length - 2].sec = Math.max(300, segs[segs.length - 2].sec + (want - total));
      }
      if (flags.shortStop) withStop(rng, segs, { sec: intBetween(rng, 5, 8) });
      return { goal, segments: segs };
    }
    case 'z2': {
      const goal = { type: 'zone', value: 2700, zone: 2 };
      const segs = [warm(4, tf), zoneBlock(2700, 2, ftp, 6, { lap: true }), cool(3, tf, { lap: true })];
      return { goal, segments: segs };
    }
    case 'tempo': {
      const goal = { type: 'zone', value: 1800, zone: 3 };
      const segs = [warm(6, tf), zoneBlock(1800, 3, ftp, 7, { lap: true }), cool(4, tf, { lap: true })];
      return { goal, segments: segs };
    }
    case 'intervals': {
      const reps = intBetween(rng, 4, 6);
      const work = intBetween(rng, 3, 5) * 60;
      const rest = intBetween(rng, 2, 3) * 60;
      const segs = [warm(10, tf)];
      for (let k = 0; k < reps; k += 1) {
        segs.push(effort(work, between(rng, 1.06, 1.16) * tf, between(rng, 88, 95), { lap: true }));
        segs.push(effort(rest, 0.5 * tf, 75));
      }
      if (chance(rng, 0.6)) segs.push(effort(12, between(rng, 1.7, 2.0) * tf, 104, { sd: 1.5 }), effort(60, 0.45 * tf, 72));
      segs.push(cool(5, tf, { lap: true }));
      const goal = chance(rng, 0.3) ? { type: 'time', value: 2700, zone: null } : null;
      if (goal) extendUntil(segs, () => segs.reduce((a, s) => a + s.sec, 0) >= 2820);
      return { goal, segments: segs };
    }
    case 'threshold': {
      const segs = [warm(10, tf), effort(1200, between(rng, 1.02, 1.05) * tf, 88, { lap: true, sd: 1.8 }),
        cool(6, tf, { lap: true })];
      return { goal: null, segments: segs };
    }
    case 'long':
    default: {
      const segs = [warm(8, tf), ...blocks(rng, intBetween(rng, 52, 64) * 60, tf, 0.6, 0.7), cool(5, tf)];
      withStop(rng, segs, flags.manualStop ? { sec: intBetween(rng, 120, 200), manual: true } : { sec: intBetween(rng, 25, 70) });
      const goal = chance(rng, 0.5) ? { type: 'time', value: 3600, zone: null } : null;
      if (goal) extendUntil(segs, () => segs.reduce((a, s) => (s.stop ? a : a + s.sec), 0) >= 3700);
      return { goal, segments: segs };
    }
  }
}

// ---- the plan ----------------------------------------------------------------------------------------

/** Which days get rides: demo days, a streak up to yesterday, one double day, the rest weighted by weekday and recency. */
function pickSlots(rng, { n, span, days, todayOk }) {
  const used = new Map();
  const slots = [];
  const add = (i, extra = {}) => {
    slots.push({ i, ...extra });
    used.set(i, (used.get(i) ?? 0) + 1);
  };
  const demoDays = [0, Math.floor(span * 0.45), span - 6].filter((i) => i >= 0 && i < span)
    .slice(0, n >= 12 ? 3 : n >= 5 ? 1 : 0);
  demoDays.forEach((i) => add(i, { demo: true }));
  let real = n - demoDays.length;
  const streak = [span - 2, span - 3, span - 4, ...(todayOk ? [span - 1] : [])];
  for (const i of streak) {
    if (real > 0 && i > 0 && !used.has(i)) {
      add(i, i === span - 1 ? { part: 'early' } : {});
      real -= 1;
    }
  }
  const twice = span - 11;
  if (real >= 2 && twice > 0 && !used.has(twice)) {
    add(twice, { part: 'am', twice: 'am' });
    add(twice, { part: 'pm', twice: 'pm' });
    real -= 2;
  }
  const lastDay = todayOk ? span - 1 : span - 2;
  const weight = (i) => {
    const dow = weekday(days[i]);
    return (dow === 1 || dow === 3 || dow >= 5 ? 1.7 : 1) * (0.4 + 1.2 * (i / span));
  };
  // the last three complete ISO weeks get ≥ 3 rides each, so they can meet the weekly goal (a goal streak)
  const thisMonday = span - 1 - weekday(days[span - 1]);
  for (let w = 1; w <= 3; w += 1) {
    const from = thisMonday - 7 * w;
    const inWeek = () => slots.filter((s) => !s.demo && s.i >= from && s.i < from + 7).length;
    while (real > 0 && from >= 1 && inWeek() < 3) {
      const cands = [];
      for (let i = Math.max(1, from); i < from + 7; i += 1) if (!used.has(i)) cands.push([i, weight(i)]);
      if (!cands.length) break;
      add(pickWeighted(rng, cands));
      real -= 1;
    }
  }
  for (let max = 1; real > 0 && max <= 3; max += 1) {
    while (real > 0) {
      const cands = [];
      for (let i = 1; i <= lastDay; i += 1) {
        if ((used.get(i) ?? 0) >= max || (i === span - 1 && max > 1)) continue;
        cands.push([i, weight(i)]);
      }
      if (!cands.length) break;
      add(pickWeighted(rng, cands), max > 1 ? { part: 'pm' } : {});
      real -= 1;
    }
  }
  const order = { early: 0, am: 1, noon: 2, pm: 3 };
  return slots.sort((a, b) => a.i - b.i || (order[a.part] ?? 2) - (order[b.part] ?? 2));
}

function startTime(rng, dayMs, part) {
  const weekend = weekday(dayMs) >= 5;
  const p = part ?? (weekend ? (chance(rng, 0.6) ? 'am' : 'pm') : pickWeighted(rng, [['am', 0.35], ['noon', 0.12], ['pm', 0.53]]));
  if (p === 'early') return atTime(dayMs, 6, 30);
  if (p === 'am') return atTime(dayMs, weekend ? 9 : 6, (weekend ? 0 : 40) + intBetween(rng, 0, 45));
  if (p === 'noon') return atTime(dayMs, 12, 10 + intBetween(rng, 0, 20));
  return atTime(dayMs, 18, intBetween(rng, 0, 110));
}

function typeFor(rng, slot, k, ctx) {
  if (slot.demo) return 'demo';
  if (slot.twice === 'am') return 'recovery';
  if (slot.twice === 'pm') return 'intervals';
  if (k === ctx.lastReal) return 'tempo';
  if (ctx.threshold.has(k)) return 'threshold';
  if (weekday(slot.startedAt) >= 5) return pickWeighted(rng, [['long', 0.45], ['endurance', 0.35], ['z2', 0.2]]);
  return pickWeighted(rng, [['intervals', 0.2], ['tempo', 0.15], ['endurance', 0.25], ['recovery', 0.15],
    ['short', 0.15], ['z2', 0.1]]);
}

/**
 * The ride plan: one spec per ride, oldest first — start time, type, goal, per-second segments (level, cadence,
 * stops, laps), heart-rate source, RPE, name and notes. Pure and deterministic for (seed, count, weeks, day of now).
 * @param {{ seed?: number, count?: number, weeks?: number, now?: number, ftpMode?: 'set'|'provisional' }} [opts]
 * @returns {{ settings: object, specs: object[] }}
 */
export function planRides({ seed = 1, count = 40, weeks = 14, now = Date.now(), ftpMode = 'set' } = {}) {
  const rng = mulberry32(seed);
  const settings = seedSettings({ ftpMode, now });
  const n = clamp(Math.round(Number(count) || 0), 0, 200);
  const span = clamp(Math.round(weeks * 7), 7, 400);
  const today = addDays(now, 0);
  const first = addDays(today, -(span - 1));
  const days = Array.from({ length: span }, (_, i) => addDays(first, i));
  const todayOk = now - atTime(today, 6, 30) > 90 * 60 * 1000;   // a 06:30 ride (≤ 75 min) has ended
  const slots = pickSlots(rng, { n, span, days, todayOk });
  slots.forEach((s) => { s.startedAt = startTime(rng, days[s.i], s.part); });
  slots.sort((a, b) => a.startedAt - b.startedAt);

  const realIdx = slots.map((s, k) => (s.demo ? -1 : k)).filter((k) => k >= 0);
  const lastReal = realIdx[realIdx.length - 1];
  const free = realIdx.filter((k) => !slots[k].twice && k !== lastReal);   // slots whose type is not fixed
  const nearest = (day) => free.reduce((best, k) => (Math.abs(slots[k].i - day) < Math.abs(slots[best].i - day) ? k : best), free[0]);
  const threshold = new Set(free.length >= 8 ? [nearest(Math.round(span * 0.25)), nearest(span - 9)] : []);
  const ctx = { lastReal, threshold };
  const ftpSetAt = settings.profile.ftpSetAt;
  const provisional = effectiveFtp({ ...settings.profile, ftp: null })?.watts ?? 150;
  const strapAt = new Set(realIdx.slice(-6).filter((k, j) => j % 3 === 1));
  let longs = 0;
  let notes = 0;

  const specs = slots.map((slot, k) => {
    const type = typeFor(rng, slot, k, ctx);
    const tf = TRUE_FTP[0] + (TRUE_FTP[1] - TRUE_FTP[0]) * (slot.i / Math.max(1, span - 1)) + gauss(rng) * 2.5;
    const ftp = settings.profile.ftp !== null && slot.startedAt >= ftpSetAt ? settings.profile.ftp : null;
    if (type === 'long') longs += 1;
    const flags = { shortStop: chance(rng, 0.25), manualStop: type === 'long' && longs === 2 };
    const built = buildRide(rng, type, tf, ftp ?? provisional, flags);
    const hr = slot.demo ? 'grips' : strapAt.has(k) ? 'strap' : chance(rng, 0.65) ? 'grips' : null;
    const named = type === 'recovery' && chance(rng, 0.4) ? 'Recovery spin'
      : type === 'threshold' ? 'FTP check' : type === 'long' && weekday(slot.startedAt) === 6 && chance(rng, 0.5) ? 'Long Sunday ride' : null;
    const note = !slot.demo && notes < NOTES.length && chance(rng, 0.1) ? NOTES[notes++] : null;
    return {
      index: k,
      seed: Math.floor(rng() * 2 ** 31),
      startedAt: slot.startedAt,
      type,
      demo: slot.demo === true,
      trueFtp: tf,
      ftp,
      goal: built.goal,
      segments: built.segments,
      autoLapMin: type === 'long' && longs % 2 === 1 ? 10 : 0,
      autoLapKm: type === 'long' && longs % 2 === 0 ? 5 : 0,
      hr,
      gripShare: between(rng, 0.35, 0.8),
      rpe: !slot.demo && chance(rng, 0.55) ? TYPE_RPE[type] ?? null : null,
      name: named,
      notes: note,
    };
  });
  meetRecentWeeks(specs, today, settings.goals.weeklyMinutes);
  return { settings, specs };
}

const plannedMinutes = (spec) => spec.segments.reduce((a, s) => (s.stop ? a : a + s.sec), 0) / 60;

const MAX_RIDE_MIN = 75;   // the seeded rides stay 10–75 min

/**
 * The last three complete ISO weeks meet the weekly goal, so Progress has a goal streak to show: rides of a week
 * short of goal + 10 min get their main block stretched (free rides first), 5 minutes at a time, never past
 * 75 min a ride. Deterministic.
 */
function meetRecentWeeks(specs, today, goalMin) {
  const thisMonday = addDays(today, -weekday(today));
  for (let w = 1; w <= 3; w += 1) {
    const from = addDays(thisMonday, -7 * w);
    const to = addDays(from, 7);
    const inWeek = specs.filter((s) => !s.demo && s.startedAt >= from && s.startedAt < to);
    const order = [...inWeek].sort((a, b) => Number(Boolean(a.goal)) - Number(Boolean(b.goal)));
    let minutes = inWeek.reduce((a, s) => a + plannedMinutes(s), 0);
    for (let k = 0; minutes < goalMin + 10 && k < 400; k += 1) {
      const room = order.filter((s) => plannedMinutes(s) + 5 <= MAX_RIDE_MIN);
      if (!room.length) break;
      const spec = room[k % room.length];
      const main = [...spec.segments].reverse().find((s, j) => !s.stop && j > 0) ?? spec.segments[0];
      main.sec += 300;
      minutes += 5;
    }
  }
}

// ---- simulation --------------------------------------------------------------------------------------

/** Lagging heart rate toward the effort, with cardiac drift; decays while stopped. */
function stepHr(st, watts, tf, rng, maxHr) {
  const effortShare = clamp(watts / tf, 0, 1.7);
  const drift = Math.min(8, st.moving / 300);
  const target = REST_HR + (maxHr - REST_HR) * clamp(0.36 + 0.5 * effortShare, 0.28, 0.99) + (watts > 0 ? drift : 0);
  const k = target > st.hr ? 1 - Math.exp(-1 / 22) : 1 - Math.exp(-1 / 38);
  st.hr += (target - st.hr) * k + gauss(rng) * 0.6;
  return clamp(st.hr, 50, 205);
}

/** Grip holding pattern: holds and releases whose mean lengths give the spec's share of time with a reading. */
function holding(st, spec, rng) {
  if (spec.hr !== 'grips') return false;
  if (st.holdLeft <= 0) {
    st.holding = !st.holding;
    const release = 80;
    const hold = (release * spec.gripShare) / (1 - spec.gripShare);
    st.holdLeft = Math.max(8, Math.round((st.holding ? hold : release) * between(rng, 0.4, 1.6)));
  }
  st.holdLeft -= 1;
  return st.holding;
}

function cadenceAt(st, seg, rng) {
  st.walk = st.walk * 0.9 + gauss(rng) * seg.sd * 0.45;
  let c = seg.rpm + st.walk + gauss(rng) * 0.7;
  if (st.ramp < 3) {
    c *= 0.55 + 0.15 * st.ramp;
    st.ramp += 1;
  }
  return clamp(Math.round(c * 2) / 2, 0, 140);
}

/**
 * Ride one spec through a real RideRecorder: bike readings at +500 ms of every second (first reading flagged as
 * the counter baseline), strap readings for strap rides, tick() at each whole second, level changes, manual laps
 * and pauses as the segments say; the rider starts pedalling at spec.startedAt (auto-start back-fills it) and
 * stops at the end (auto-pause), then finish(). RPE, name and notes are applied the way the summary would.
 * @param {object} spec planRides() entry
 * @param {object} settings rideSettings(base, spec)
 * @returns {{ ride: object, streams: object }|null}
 */
export function simulateRide(spec, settings) {
  const rng = mulberry32(spec.seed);
  const S0 = spec.startedAt;
  const clock = { now: S0 - 5000 };
  const rec = new RideRecorder({ now: () => clock.now, getSettings: () => settings });
  rec.setCapabilities(TEB6_CAPS, spec.demo ? DEMO_INFO : TEB6_INFO);
  rec.setHrmConnected(spec.hr === 'strap');
  rec.setBikeConnected(true);
  let level = rec.setLevel(spec.segments[0].level);
  rec.setGoal(spec.goal ?? FREE_GOAL);
  const maxHr = 208 - 0.7 * (new Date(S0).getFullYear() - PROFILE.birthYear);
  const st = { dist: 0, energy: 0, elapsed: 0, hr: 68 + gauss(rng) * 3, walk: 0, ramp: 0, moving: 0,
    first: true, holding: false, holdLeft: intBetween(rng, 10, 60) };

  const second = (cadence) => {
    const start = clock.now;
    const at = start + 500;
    clock.now = at;
    const speed = Math.round(cadence * KMH_PER_RPM * 100) / 100;
    const firmware = Math.floor((cadence * 1.25) / 5) * 5;          // TEB firmware power (the app estimates)
    st.dist += speed / 3.6;
    st.energy += firmware / 0.24 / 4184;
    if (cadence > 0) {
      st.elapsed += 1;
      st.moving += 1;
    }
    const reading = { source: 'bike', at, power: firmware, cadence, speed, distance: Math.floor(st.dist),
      energy: Math.floor(st.energy), elapsed: st.elapsed };
    if (st.first) {
      reading.first = true;
      st.first = false;
    }
    const hr = Math.round(stepHr(st, estimatePower(cadence, level) ?? 0, spec.trueFtp, rng, maxHr));
    if (holding(st, spec, rng)) reading.heartRate = hr;
    rec.ingest(reading);
    if (spec.hr === 'strap') rec.ingest({ source: 'hrm', at, heartRate: hr });
    clock.now = start + 1000;
    rec.tick();
  };

  for (let k = 0; k < 3; k += 1) second(0);                   // connected, not pedalling yet
  for (const seg of spec.segments) {
    if (seg.level !== level) level = rec.setLevel(seg.level);
    if (seg.lap && rec.state === 'riding') rec.lap();
    for (let k = 0; k < seg.sec; k += 1) {
      if (seg.stop) {
        st.ramp = 0;
        st.walk = 0;
        second(0);
        if (seg.manual && k === 1 && rec.state === 'riding') rec.pause('manual');
      } else {
        second(cadenceAt(st, seg, rng));
      }
    }
    if (seg.manual && rec.state === 'paused') rec.resume();
  }
  for (let k = 0; k < 6; k += 1) second(0);                   // the rider gets off: auto-pause
  const out = rec.finish();
  if (!out) return null;
  const { ride, streams } = out;
  if (spec.name) ride.name = spec.name;
  if (spec.notes) ride.notes = spec.notes;
  if (spec.rpe !== null && spec.rpe !== undefined) {
    ride.rpe = spec.rpe;
    if (ride.summary.tss === null) {
      ride.summary.load = rpeLoad(spec.rpe, ride.summary.movingSec);
      ride.summary.loadSource = 'rpe';
    }
  }
  return { ride, streams };
}

/**
 * Every planned ride simulated, oldest first, with achievements computed against the rides before it (as the
 * app's finish pipeline does). Pure; takes a few seconds for 40 rides.
 * @param {Parameters<typeof planRides>[0]} [opts]
 * @returns {{ settings: object, rides: { ride: object, streams: object }[] }}
 */
export function generateRides(opts = {}) {
  const plan = planRides(opts);
  const out = [];
  for (const spec of plan.specs) {
    const r = simulateRide(spec, rideSettings(plan.settings, spec));
    if (!r) continue;
    r.ride.achievements = achievements(r.ride, out.map((x) => x.ride), plan.settings);
    out.push(r);
  }
  return { settings: plan.settings, rides: out };
}

// ---- IndexedDB (browser) -----------------------------------------------------------------------------

/**
 * Replace the contents of database `name` with freshly generated rides (rides.put(ride, streams) one by one) and
 * the seeded settings (kv 'settings'); kv 'activeRide' / 'lastFinished' are cleared with everything else.
 * @param {{ name?: string, seed?: number, count?: number, weeks?: number, ftpMode?: 'set'|'provisional',
 *   now?: number, onProgress?: (p: { done: number, total: number, ride: object }) => void }} [opts]
 * @returns {Promise<{ name: string, count: number, demo: number }>}
 */
export async function seedDatabase({ name = DEFAULT_DB, onProgress = () => {}, ...opts } = {}) {
  assertSeedTarget(name);
  const db = createDb({ name });
  try {
    await db.clearAll();
    const plan = planRides(opts);
    const saved = [];
    for (const spec of plan.specs) {
      const r = simulateRide(spec, rideSettings(plan.settings, spec));
      if (!r) continue;
      r.ride.achievements = achievements(r.ride, saved, plan.settings);
      await db.rides.put(r.ride, r.streams);
      saved.push(r.ride);
      onProgress({ done: saved.length, total: plan.specs.length, ride: r.ride });
      await new Promise((resolve) => { setTimeout(resolve, 0); });   // keep the page responsive
    }
    await db.kv.set('settings', plan.settings, { durability: 'strict' });
    return { name, count: saved.length, demo: saved.filter((r) => r.source === 'sim').length };
  } finally {
    await db.close();
  }
}

/**
 * Delete every ride, stream and kv entry (settings included) of database `name`.
 * @param {{ name?: string }} [opts]
 */
export async function clearDatabase({ name = DEFAULT_DB } = {}) {
  assertSeedTarget(name);
  const db = createDb({ name });
  try {
    await db.clearAll();
  } finally {
    await db.close();
  }
}
