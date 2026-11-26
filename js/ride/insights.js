// History maths (pure, no DOM): goal progress, ISO weeks and local days (calendar arithmetic, DST-safe —
// never 86 400 s steps), weekly goal, streaks, eFTP, training load (CTL / ATL / TSB), totals, records,
// achievements, the celebration level and the insight codes (CONTRACT_CHANGES §4.3–4.4, UX §5.4, §7.13–7.14,
// §9.7). Demo rides (source 'sim') never count. Insights return codes; js/ui/strings.js writes the English.
// Re-exported by js/ride/metrics.js; import from there.

/** Best-effort windows in seconds (Summary.best.power keys). */
export const BEST_WINDOWS = Object.freeze([5, 60, 300, 1200, 3600]);

/** Personal-best keys in celebration priority order (UX §5.4.1). */
export const PR_KEYS = Object.freeze(
  ['power3600', 'power1200', 'power300', 'longestRide', 'farthestRide', 'power60', 'power5'],
);

/** Streak milestones that earn a celebration. */
export const STREAK_DAY_MILESTONES = Object.freeze([3, 7, 14, 21, 30, 50, 100]);
export const STREAK_WEEK_MILESTONES = Object.freeze([2, 4, 8, 12, 26, 52]);

const DEFAULT_WEEKLY_MINUTES = 150;
const K_CTL = 1 - Math.exp(-1 / 42);
const K_ATL = 1 - Math.exp(-1 / 7);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : null);
const posNum = (v) => (isNum(v) && v > 0 ? v : null);
const pad2 = (n) => String(n).padStart(2, '0');
const wkg = (watts, weightKg) => (isNum(watts) && isNum(weightKg) && weightKg > 0 ? watts / weightKg : null);

// ---- calendar helpers (local time) ---------------------------------------------------------------

/**
 * Local calendar date of an epoch-ms timestamp as 'YYYY-MM-DD'.
 * @param {number} ms
 * @returns {string|null}
 */
export function localDayKey(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local midnight `n` calendar days after the day of `ms` (DST-safe). */
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

const startOfDay = (ms) => addDays(ms, 0);

function keyToMs(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * Local midnight of the Monday that starts the ISO week containing `ms`.
 * @param {number} ms
 * @returns {number|null} epoch ms
 */
export function isoWeekStart(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
}

/** Whole number of days ≥ 1, or `fallback` for a missing / invalid value. */
const dayCount = (days, fallback) => (isNum(days) && days >= 1 ? Math.floor(days) : fallback);

/** First day (local midnight) of a `days`-long window (≥ 1 day) that ends today: today + the days − 1 before it. */
function windowStart(now, days) {
  return addDays(startOfDay(now), -(dayCount(days, 1) - 1));
}

// ---- ride accessors ------------------------------------------------------------------------------

/**
 * True for demo rides (simulated bike), which are excluded from every progress number.
 * @param {object} ride
 */
export function isDemoRide(ride) {
  return ride?.source === 'sim';
}

/** Non-demo rides with a valid start, oldest first. */
function countedRides(rides) {
  return (Array.isArray(rides) ? rides : [])
    .filter((r) => r && !isDemoRide(r) && isNum(r.startedAt))
    .sort((a, b) => a.startedAt - b.startedAt);
}

const movingOf = (ride) => Math.max(0, num(ride?.summary?.movingSec) ?? 0);

function secondsBy(rides, keyOf) {
  const map = new Map();
  for (const r of rides) {
    const key = keyOf(r.startedAt);
    map.set(key, (map.get(key) ?? 0) + movingOf(r));
  }
  return map;
}

const secondsByDay = (rides) => secondsBy(rides, localDayKey);
const secondsByWeek = (rides) => secondsBy(rides, (ms) => localDayKey(isoWeekStart(ms)));
const weekMinutes = (sec) => Math.floor(sec / 60);

// ---- goals and weeks -----------------------------------------------------------------------------

const GOAL_FIELDS = {
  time: ['movingSec', 's'], zone: ['movingSec', 's'], distance: ['distanceM', 'm'], kcal: ['kcal', 'kcal'],
  workout: ['movingSec', 's'],   // 1.3: a workout is done when its steps' total moving time has passed
};

/**
 * Progress toward a ride goal. time / zone: movingSec; distance: distanceM; kcal: kcal.
 * @param {{ type: string, value: number|null, zone?: number|null }|null} goal
 * @param {{ movingSec?: number|null, distanceM?: number|null, kcal?: number|null }} stats Summary or LiveStats
 * @returns {{ pct: number, done: boolean, remaining: number, over: number, unit: 's'|'m'|'kcal',
 *   current: number, target: number } | null} pct in percent (0…∞); null for free rides
 */
export function goalProgress(goal, stats) {
  const spec = GOAL_FIELDS[goal?.type];
  if (!spec || !isNum(goal.value) || goal.value <= 0) return null;
  const [field, unit] = spec;
  const current = Math.max(0, num(stats?.[field]) ?? 0);
  const target = goal.value;
  return {
    pct: (current / target) * 100,
    done: current >= target,
    remaining: Math.max(0, target - current),
    over: Math.max(0, current - target),
    unit,
    current,
    target,
  };
}

/**
 * Weekly goal progress for the ISO week (Monday–Sunday, local time) containing `now`. Minutes are whole
 * moving minutes of non-demo rides started that week (+ extraSec, the live ride, counted today).
 * @param {object[]} rides
 * @param {number} weeklyMinutes
 * @param {number} now epoch ms
 * @param {{ extraSec?: number, minMinutes?: number }} [opts] minMinutes: a day is done at ≥ this (streak rule)
 * @returns {{ minutes: number, goal: number, pct: number, remaining: number, daysLeft: number, perDay: number,
 *   met: boolean, days: { date: string, minutes: number, done: boolean, today: boolean, future: boolean }[] }}
 */
export function weekProgress(rides, weeklyMinutes, now = Date.now(), { extraSec = 0, minMinutes = 10 } = {}) {
  const goal = posNum(weeklyMinutes) ?? DEFAULT_WEEKLY_MINUTES;
  const monday = isoWeekStart(now);
  const todayKey = localDayKey(now);
  const byDay = secondsByDay(countedRides(rides));
  const extra = posNum(extraSec) ?? 0;
  let totalSec = 0;
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = localDayKey(addDays(monday, i));
    const sec = (byDay.get(date) ?? 0) + (date === todayKey ? extra : 0);
    totalSec += sec;
    days.push({ date, minutes: Math.floor(sec / 60), done: sec >= minMinutes * 60, today: date === todayKey,
      future: date > todayKey });
  }
  const minutes = weekMinutes(totalSec);
  const remaining = Math.max(0, goal - minutes);
  const daysLeft = 7 - days.findIndex((d) => d.today);
  return {
    minutes, goal, pct: (minutes / goal) * 100, remaining, daysLeft,
    perDay: remaining > 0 ? Math.ceil(remaining / daysLeft) : 0, met: minutes >= goal, days,
  };
}

/** Length of the run of keys in `set` going back from `startMs` in steps of `step` days. */
function runBack(set, startMs, step) {
  let count = 0;
  for (let ms = startMs; set.has(localDayKey(ms)); ms = addDays(ms, step)) count += 1;
  return count;
}

/** Longest run of consecutive keys (step days apart); ties keep the earlier run. */
function longestRun(set, step) {
  let best = { length: 0, endDate: null };
  let run = 0;
  let prev = null;
  for (const key of [...set].sort()) {
    run = prev !== null && key === localDayKey(addDays(keyToMs(prev), step)) ? run + 1 : 1;
    if (run > best.length) best = { length: run, endDate: key };
    prev = key;
  }
  return best;
}

function streakDays(rides, minMinutes) {
  const set = new Set();
  for (const [key, sec] of secondsByDay(rides)) if (sec >= minMinutes * 60) set.add(key);
  return set;
}

function goalWeeks(rides, weeklyMinutes) {
  const set = new Set();
  for (const [key, sec] of secondsByWeek(rides)) if (weekMinutes(sec) >= weeklyMinutes) set.add(key);
  return set;
}

/**
 * Ride streak (consecutive local days with ≥ minMinutes moving; today has grace until midnight) and goal
 * streak (consecutive ISO weeks meeting the weekly goal; the current week counts once met). Non-demo rides
 * started at or before `now`.
 * @param {object[]} rides
 * @param {number} now epoch ms
 * @param {{ minMinutes?: number, weeklyMinutes?: number }} [opts]
 * @returns {{ days: number, bestDays: number, todayCounted: boolean, weeks: number, bestWeeks: number,
 *   thisWeekMet: boolean }}
 */
export function streak(rides, now = Date.now(), { minMinutes = 10, weeklyMinutes = DEFAULT_WEEKLY_MINUTES } = {}) {
  const list = countedRides(rides).filter((r) => r.startedAt <= now);
  const days = streakDays(list, minMinutes);
  const today = startOfDay(now);
  const todayCounted = days.has(localDayKey(today));
  const weeks = goalWeeks(list, posNum(weeklyMinutes) ?? DEFAULT_WEEKLY_MINUTES);
  const monday = isoWeekStart(now);
  const thisWeekMet = weeks.has(localDayKey(monday));
  return {
    days: runBack(days, todayCounted ? today : addDays(today, -1), -1),
    bestDays: longestRun(days, 1).length,
    todayCounted,
    weeks: runBack(weeks, thisWeekMet ? monday : addDays(monday, -7), -7),
    bestWeeks: longestRun(weeks, 7).length,
    thisWeekMet,
  };
}

// ---- FTP -------------------------------------------------------------------------------------------

/**
 * Estimated FTP = round(0.95 × best 20-min power) over non-demo rides started within the last `days`
 * calendar days (today included). Ties keep the earlier ride. Never applied automatically (UX §7.13).
 * @param {object[]} rides
 * @param {{ now?: number, days?: number }} [opts]
 * @returns {{ watts: number, best20: number, rideId: string, date: number } | null} date = ride.startedAt
 */
export function eftp(rides, { now = Date.now(), days = 90 } = {}) {
  const from = windowStart(now, dayCount(days, 90));
  let best = null;
  for (const r of countedRides(rides)) {
    if (r.startedAt < from || r.startedAt > now) continue;
    const w = posNum(r.summary?.best?.power?.[1200]);
    if (w !== null && (best === null || w > best.best20)) best = { best20: w, rideId: r.id, date: r.startedAt };
  }
  return best && { watts: Math.round(0.95 * best.best20), ...best };
}

/**
 * Watts to offer on the FTP-suggestion card, or null: an eFTP exists, it was not dismissed (±3 %), and the
 * FTP is unset, provisional (D1) or ≥ 3 % away from the eFTP.
 * @param {{ watts: number }|null} est eftp() result
 * @param {{ ftp?: number|null, provisional?: boolean, dismissedW?: number|null }} [opts]
 * @returns {number|null}
 */
export function suggestFtp(est, { ftp = null, provisional = false, dismissedW = null } = {}) {
  const e = posNum(est?.watts);
  if (e === null) return null;
  if (posNum(dismissedW) !== null && Math.abs(e - dismissedW) < 0.03 * dismissedW) return null;
  if (posNum(ftp) === null || provisional) return e;
  return Math.abs(e - ftp) >= 0.03 * ftp ? e : null;
}

/**
 * Previous all-time bests for live PR cues: { 60, 300, 1200, 3600 } in W (null per window without data),
 * or null when there are fewer than 3 non-demo rides (live PRs off).
 * @param {object[]} rides earlier rides
 * @returns {{ [sec: number]: number|null } | null}
 */
export function liveBests(rides) {
  const list = countedRides(rides);
  if (list.length < 3) return null;
  const out = {};
  for (const w of [60, 300, 1200, 3600]) {
    const vals = list.map((r) => posNum(r.summary?.best?.power?.[w])).filter((v) => v !== null);
    out[w] = vals.length ? Math.max(...vals) : null;
  }
  return out;
}

// ---- training load -------------------------------------------------------------------------------

/**
 * Session load from a rating of perceived exertion: 100 × (movingSec / 3600) × (rpe / 10)².
 * @param {number|null} rpe 1–10
 * @param {number|null} movingSec
 * @returns {number|null}
 */
export function rpeLoad(rpe, movingSec) {
  if (!isNum(rpe) || !isNum(movingSec)) return null;
  return 100 * (Math.max(0, movingSec) / 3600) * (rpe / 10) ** 2;
}

/**
 * A ride's training load: summary.tss (power) else rpeLoad(ride.rpe, movingSec) (rpe), else null.
 * @param {object} ride
 * @returns {{ load: number, source: 'power'|'rpe' } | null}
 */
export function rideLoad(ride) {
  const tss = num(ride?.summary?.tss);
  if (tss !== null) return { load: tss, source: 'power' };
  const fromRpe = rpeLoad(num(ride?.rpe), num(ride?.summary?.movingSec));
  return fromRpe === null ? null : { load: fromRpe, source: 'rpe' };
}

/**
 * Training load per local day (non-demo rides with a load), oldest first. source is 'power' when any load
 * that day came from power; estimated is true when any power load came from estimated power.
 * @param {object[]} rides
 * @returns {{ date: string, load: number, source: 'power'|'rpe', estimated: boolean }[]}
 */
export function dailyLoad(rides) {
  const map = new Map();
  for (const r of countedRides(rides)) {
    const l = rideLoad(r);
    if (!l) continue;
    const date = localDayKey(r.startedAt);
    const e = map.get(date) ?? { date, load: 0, source: 'rpe', estimated: false };
    e.load += l.load;
    if (l.source === 'power') {
      e.source = 'power';
      if (r.sources?.power === 'estimate') e.estimated = true;
    }
    map.set(date, e);
  }
  return [...map.values()];
}

/**
 * Fitness (CTL, τ 42 d), fatigue (ATL, τ 7 d) with k = 1 − e^(−1/τ), form TSB = yesterday's CTL − ATL and
 * ramp = CTL − CTL 7 days earlier, for the last `days` local days ending today. History before the window
 * still feeds the averages.
 * @param {object[]} rides
 * @param {number} [days=90]
 * @param {number} [now] epoch ms
 * @returns {{ date: string, load: number, ctl: number, atl: number, tsb: number, ramp: number }[]}
 */
export function trainingLoad(rides, days = 90, now = Date.now()) {
  const loads = new Map(dailyLoad(rides).map((d) => [d.date, d.load]));
  const count = dayCount(days, 90); // ≥ 1: slice(-0) would return the whole history
  const today = startOfDay(now);
  let start = windowStart(now, count);
  for (const key of loads.keys()) start = Math.min(start, keyToMs(key));
  const out = [];
  let ctl = 0;
  let atl = 0;
  for (let ms = start; ms <= today; ms = addDays(ms, 1)) {
    const date = localDayKey(ms);
    const load = loads.get(date) ?? 0;
    const tsb = ctl - atl;
    ctl += (load - ctl) * K_CTL;
    atl += (load - atl) * K_ATL;
    const weekAgo = out.length >= 7 ? out[out.length - 7].ctl : 0;
    out.push({ date, load, ctl, atl, tsb, ramp: ctl - weekAgo });
  }
  return out.slice(-count);
}

/** A value as the whole number the UI shows (format.fmtSigned / toFixed(0): halves round away from zero). */
const shownInt = (v) => Math.sign(v) * Math.round(Math.abs(v));

/**
 * Form word for a TSB value, judged on the whole number the UI shows (−10.5 shows "−11": building):
 * > 5 fresh · −10…5 balanced · −30…−11 building · < −30 overreaching.
 * @param {number|null} tsb
 * @returns {'fresh'|'balanced'|'building'|'overreaching'|null}
 */
export function formLabel(tsb) {
  if (!isNum(tsb)) return null;
  const v = shownInt(tsb);
  if (v > 5) return 'fresh';
  if (v >= -10) return 'balanced';
  if (v >= -30) return 'building';
  return 'overreaching';
}

// ---- totals ----------------------------------------------------------------------------------------

const PERIODS = {
  week: { start: isoWeekStart, prev: (ms) => addDays(ms, -7) },
  month: {
    start: (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); },
    prev: (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); },
  },
  year: {
    start: (ms) => new Date(new Date(ms).getFullYear(), 0, 1).getTime(),
    prev: (ms) => new Date(new Date(ms).getFullYear() - 1, 0, 1).getTime(),
  },
};

function emptyTotals(start) {
  return { start, key: localDayKey(start), rides: 0, seconds: 0, distance: 0, kcal: 0, kj: 0, tss: 0, load: 0,
    zoneSecs: [0, 0, 0, 0, 0, 0, 0], noZoneSecs: 0 };
}

function addToTotals(t, ride) {
  const s = ride.summary ?? {};
  const moving = movingOf(ride);
  t.rides += 1;
  t.seconds += moving;
  t.distance += posNum(s.distanceM) ?? 0;
  t.kcal += posNum(s.kcal) ?? 0;
  t.kj += posNum(s.kj) ?? 0;
  t.tss += posNum(s.tss) ?? 0;
  t.load += rideLoad(ride)?.load ?? 0;
  let zoned = 0;
  if (Array.isArray(s.powerZoneSecs)) {
    s.powerZoneSecs.slice(0, 7).forEach((sec, i) => { t.zoneSecs[i] += posNum(sec) ?? 0; zoned += posNum(sec) ?? 0; });
  }
  t.noZoneSecs += Math.max(0, moving - zoned);
  return t;
}

/**
 * Totals of non-demo rides started in [from, to) (epoch ms; omit for no bound). seconds = moving time,
 * distance in m, zoneSecs = moving seconds per power zone, noZoneSecs = moving seconds without zone data.
 * @param {object[]} rides
 * @param {{ from?: number, to?: number }} [range]
 */
export function rideTotals(rides, { from = -Infinity, to = Infinity } = {}) {
  const t = emptyTotals(isNum(from) ? from : null);
  for (const r of countedRides(rides)) if (r.startedAt >= from && r.startedAt < to) addToTotals(t, r);
  return t;
}

/**
 * Totals per ISO week, month or year (non-demo), oldest first: { start, key, rides, seconds, distance, kcal,
 * kj, tss, load, zoneSecs, noZoneSecs }. With { now, count }: exactly `count` contiguous periods ending with
 * the one containing `now` (empty periods included); otherwise only periods that have rides.
 * @param {object[]} rides
 * @param {'week'|'month'|'year'} [period='week']
 * @param {{ now?: number, count?: number }} [opts]
 */
export function periodTotals(rides, period = 'week', { now, count } = {}) {
  const p = PERIODS[period] ?? PERIODS.week;
  const map = new Map();
  for (const r of countedRides(rides)) {
    const start = p.start(r.startedAt);
    const key = localDayKey(start);
    map.set(key, addToTotals(map.get(key) ?? emptyTotals(start), r));
  }
  if (!isNum(now) || !posNum(count)) return [...map.values()];
  const out = [];
  for (let i = 0, start = p.start(now); i < Math.floor(count); i += 1, start = p.prev(start)) {
    out.unshift(map.get(localDayKey(start)) ?? emptyTotals(start));
  }
  return out;
}

// ---- records ---------------------------------------------------------------------------------------

// Records and PRs compare at display precision, so a "+0 W" best never appears (UX: strictly greater).
const ROUND = {
  power: (w) => Math.round(w), sec: (s) => Math.floor(s), m: (m) => Math.round(m / 10) * 10,
  kj: (v) => Math.round(v), load: (v) => Math.round(v),
};

function beats(value, current, field, kind) {
  return value !== null && (current === null || ROUND[kind](value) > ROUND[kind](current[field]));
}

function scopeStart(scope, now) {
  if (scope === 'year') return new Date(new Date(now).getFullYear(), 0, 1).getTime();
  if (scope === '90d') return windowStart(now, 90);
  return -Infinity;
}

/**
 * Personal records over non-demo rides in scope ('all' | 'year' = this calendar year | '90d' = last 90 days).
 * Strictly greater at display precision; ties keep the earlier ride. date = ride.startedAt (epoch ms);
 * wkg uses the weight saved with that ride; longestStreak.endDate is 'YYYY-MM-DD'.
 * @param {object[]} rides
 * @param {{ scope?: 'all'|'year'|'90d', now?: number }} [opts]
 */
export function records(rides, { scope = 'all', now = Date.now() } = {}) {
  const from = scopeStart(scope, now);
  const list = countedRides(rides).filter((r) => r.startedAt >= from);
  const power = Object.fromEntries(BEST_WINDOWS.map((w) => [w, null]));
  let longestRide = null;
  let farthestRide = null;
  let mostKj = null;
  let highestLoad = null;
  for (const r of list) {
    const s = r.summary ?? {};
    const at = { rideId: r.id, date: r.startedAt };
    for (const w of BEST_WINDOWS) {
      const watts = posNum(s.best?.power?.[w]);
      if (beats(watts, power[w], 'watts', 'power')) power[w] = { watts, wkg: wkg(watts, s.weightKg), ...at };
    }
    const sec = posNum(s.movingSec);
    if (beats(sec, longestRide, 'sec', 'sec')) longestRide = { sec, ...at };
    const m = posNum(s.distanceM);
    if (beats(m, farthestRide, 'm', 'm')) farthestRide = { m, ...at };
    const kj = posNum(s.kj);
    if (beats(kj, mostKj, 'kj', 'kj')) mostKj = { kj, ...at };
    const load = posNum(rideLoad(r)?.load);
    if (beats(load, highestLoad, 'load', 'load')) highestLoad = { load, ...at };
  }
  const run = longestRun(streakDays(list, 10), 1);
  const longestStreak = run.length ? { days: run.length, endDate: run.endDate } : null;
  return { power, longestRide, farthestRide, mostKj, highestLoad, longestStreak };
}

function prValue(ride, key) {
  const s = ride?.summary ?? {};
  if (key === 'longestRide') return posNum(s.movingSec) === null ? null : ROUND.sec(s.movingSec);
  if (key === 'farthestRide') return posNum(s.distanceM) === null ? null : ROUND.m(s.distanceM);
  const w = posNum(s.best?.power?.[Number(key.slice(5))]);
  return w === null ? null : ROUND.power(w);
}

const earlierRides = (ride, rides) => countedRides(rides)
  .filter((r) => r.id !== ride.id && r.startedAt < ride.startedAt);

/**
 * Best-efforts table rows for a ride vs earlier non-demo rides: { [sec]: { watts, wkg, rank, best, delta } }
 * (null for windows the ride did not cover). rank 1 (PR) / 2 / 3 or null (lower, or no earlier ride covered
 * the window); ties rank behind the earlier ride; best = best earlier watts; delta = watts − best in whole
 * watts as shown (a PR is ≥ +1 W, never "+0 W", the same rule as achievements()).
 * @param {object} ride
 * @param {object[]} rides history (rides not started before `ride` are ignored)
 */
export function effortRanks(ride, rides) {
  const others = !ride || isDemoRide(ride) ? [] : earlierRides(ride, rides);
  const out = {};
  for (const w of BEST_WINDOWS) {
    const watts = posNum(ride?.summary?.best?.power?.[w]);
    if (watts === null) { out[w] = null; continue; }
    const vals = others.map((r) => posNum(r.summary?.best?.power?.[w])).filter((v) => v !== null);
    const best = vals.length ? Math.max(...vals) : null;
    const ahead = vals.filter((v) => ROUND.power(v) >= ROUND.power(watts)).length;
    out[w] = { watts, wkg: wkg(watts, ride.summary.weightKg), rank: vals.length && ahead < 3 ? ahead + 1 : null,
      best, delta: best === null ? null : ROUND.power(watts) - ROUND.power(best) };
  }
  return out;
}

// ---- achievements and celebration ------------------------------------------------------------------

function prAchievements(ride, prev) {
  const out = [];
  for (const key of PR_KEYS) {
    const value = prValue(ride, key);
    const vals = prev.map((r) => prValue(r, key)).filter((v) => v !== null);
    if (value === null || !vals.length) continue;
    const best = Math.max(...vals);
    if (value > best) out.push({ type: 'pr', key, value, prev: best, delta: value - best, rank: 1 });
  }
  return out;
}

function goalAchievement(ride) {
  const goal = ride.goal;
  const gp = goalProgress(goal, ride.summary);
  if (!gp?.done) return null;
  const zone = goal.type === 'zone';
  return { type: 'goal', key: goal.type, value: goal.value, prev: null, delta: gp.over, rank: null,
    zone: zone ? goal.zone ?? null : null, onTargetSec: zone ? num(ride.summary?.onTargetSec) : null };
}

function weekAchievement(ride, prev, goal) {
  const monday = isoWeekStart(ride.startedAt);
  const sameWeek = prev.filter((r) => isoWeekStart(r.startedAt) === monday);
  const beforeSec = sameWeek.reduce((sum, r) => sum + movingOf(r), 0);
  const before = weekMinutes(beforeSec);
  const after = weekMinutes(beforeSec + movingOf(ride));
  if (!(before < goal && after >= goal)) return null;
  const spareDays = 6 - ((new Date(ride.startedAt).getDay() + 6) % 7);
  return { type: 'week', key: 'week', value: after, prev: before, delta: after - before, rank: null, goal, spareDays };
}

function streakAchievements(ride, prev, weeklyMinutes) {
  const opts = { weeklyMinutes };
  const before = streak(prev, ride.startedAt, opts);
  const after = streak([...prev, ride], ride.startedAt, opts);
  const out = [];
  const add = (key, value, was, best, milestones) => {
    if (value > was && milestones.includes(value)) {
      out.push({ type: 'streak', key, value, prev: was, delta: value - was, rank: null, best });
    }
  };
  add('days', after.days, before.days, after.bestDays, STREAK_DAY_MILESTONES);
  add('weeks', after.weeks, before.weeks, after.bestWeeks, STREAK_WEEK_MILESTONES);
  return out;
}

/**
 * Achievements of a just-finished ride vs earlier non-demo rides, in celebration priority order:
 * PRs (PR_KEYS order; need ≥ 1 earlier ride covering the window; strictly greater at display precision —
 * power whole W, time whole s, distance 10 m), goal, week, streak. Demo rides → [].
 *   pr     { key, value, prev, delta, rank: 1 }               value/prev in W, s or m
 *   goal   { key: goal type, value: goal target, delta: amount over, zone, onTargetSec }
 *   week   { key: 'week', value: minutes after, prev: minutes before, goal, spareDays (days after the ride's) }
 *   streak { key: 'days'|'weeks', value, prev, best }
 * @param {object} ride
 * @param {object[]} previousRides
 * @param {{ goals?: { weeklyMinutes?: number } }} settings
 * @param {{ now?: number }} [_opts] accepted for the contract; streaks and weeks use the ride's start day
 * @returns {{ type: 'pr'|'goal'|'week'|'streak', key: string, value: number, prev: number|null,
 *   delta: number|null, rank: number|null }[]}
 */
export function achievements(ride, previousRides, settings, _opts = {}) {
  if (!ride || isDemoRide(ride) || !isNum(ride.startedAt)) return [];
  const prev = earlierRides(ride, previousRides);
  const weekly = posNum(settings?.goals?.weeklyMinutes) ?? DEFAULT_WEEKLY_MINUTES;
  const goal = goalAchievement(ride);
  const week = weekAchievement(ride, prev, weekly);
  return [
    ...prAchievements(ride, prev),
    ...(goal ? [goal] : []),
    ...(week ? [week] : []),
    ...streakAchievements(ride, prev, weekly),
  ];
}

const prRank = (a) => (a.type === 'pr' && PR_KEYS.includes(a.key) ? PR_KEYS.indexOf(a.key) : PR_KEYS.length);

/**
 * The single summary header (UX §5.4.1): first match of pr > goal > week > streak; demo rides are plain.
 * @param {object[]} list achievements()
 * @param {{ isDemo?: boolean }} [opts]
 * @returns {{ level: 'pr'|'goal'|'week'|'streak'|'plain', achievement: object|null }}
 */
export function celebration(list, { isDemo = false } = {}) {
  const items = !isDemo && Array.isArray(list) ? list.filter(Boolean) : [];
  const prs = items.filter((a) => a.type === 'pr').sort((a, b) => prRank(a) - prRank(b));
  if (prs.length) return { level: 'pr', achievement: prs[0] };
  for (const type of ['goal', 'week', 'streak']) {
    const a = items.find((x) => x.type === type);
    if (a) return { level: type, achievement: a };
  }
  return { level: 'plain', achievement: null };
}

// ---- insight codes ---------------------------------------------------------------------------------

/** Zones holding ≥ 10 % of the zoned time, by time; just the first when it holds ≥ 70 %. */
function dominantZones(zoneSecs) {
  if (!Array.isArray(zoneSecs)) return null;
  const secs = zoneSecs.map((v) => posNum(v) ?? 0);
  const total = secs.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const big = secs.map((sec, i) => ({ zone: i + 1, sec }))
    .filter((z) => z.sec / total >= 0.10)
    .sort((a, b) => b.sec - a.sec || a.zone - b.zone);
  if (!big.length) return null;
  return big[0].sec / total >= 0.70 ? [big[0].zone] : big.slice(0, 2).map((z) => z.zone);
}

/** pct % of ftp as an exact decimal (105 % of 51 W is 53.55, while 1.05 × 51 is 53.550000000000004). */
const pctOf = (pct, ftp) => (pct * ftp) / 100;

function pushCode(bestPower, ftp) {
  if (posNum(bestPower?.[300]) !== null && bestPower[300] >= pctOf(105, ftp)) return '5min';
  if (posNum(bestPower?.[60]) !== null && bestPower[60] >= pctOf(120, ftp)) return '1min';
  return null;
}

/**
 * True when the ride averaged Tempo or harder: intensity (NP ÷ FTP) of at least 0.76 as the summary shows it (two
 * decimals), above the top of Endurance (75 % FTP). A short hard ride has a low training load, but it is not "easy".
 * Unknown intensity (no power or no FTP) never counts as hard.
 */
function wasHard(s) {
  const intensity = posNum(s.intensity);
  return intensity !== null && Math.round(intensity * 100) >= 76;
}

/** Recovery hint by training load, judged like the title on the whole number the summary shows. */
function recoveryCode(load, hard) {
  if (load === null) return null;
  if (load < 25) return hard ? 'fresh' : 'easy';
  if (load < 150) return 'fresh';
  return load <= 300 ? 'tomorrow' : 'rest';
}

function titleCode(s, load, hard, { isFirst, isDemo, hasPr }) {
  if (isDemo) return 'demo';
  if (isFirst) return 'good-start';
  if (hasPr || (load !== null && load >= 100)) return 'strong';
  if (!hard && ((load !== null && load < 25) || (num(s.movingSec) ?? 0) < 900)) return 'easy';
  return 'nice';
}

/**
 * Insight codes for the summary card (UX §9.7); js/ui/strings.js composes the sentences. Load = summary.load
 * (else tss) as the whole number the Power card shows, so "300" never reads as "> 300"; unknown load skips
 * the load tests.
 * @param {object} summary
 * @param {{ ftp?: number|null, isFirst?: boolean, isDemo?: boolean, hasPr?: boolean, week?: object|null }} [ctx]
 *   ftp defaults to summary.ftp; week = weekProgress() result
 * @returns {{ title: 'demo'|'good-start'|'strong'|'easy'|'nice', zones: number[]|null, push: '5min'|'1min'|null,
 *   recovery: 'easy'|'fresh'|'tomorrow'|'rest'|null, fallback: 'no-ftp'|'no-power'|null,
 *   week: { minutes: number, goal: number, met: boolean, remaining: number }|null }}
 */
export function insights(summary, { ftp, isFirst = false, isDemo = false, hasPr = false, week = null } = {}) {
  const s = summary ?? {};
  const f = posNum(ftp === undefined ? s.ftp : ftp);
  const rawLoad = num(s.load) ?? num(s.tss);
  const load = rawLoad === null ? null : shownInt(rawLoad);
  const fallback = num(s.avgPower) === null ? 'no-power' : f === null ? 'no-ftp' : null;
  const hard = wasHard(s);
  return {
    title: titleCode(s, load, hard, { isFirst, isDemo, hasPr }),
    zones: fallback ? null : dominantZones(s.powerZoneSecs),
    push: fallback ? null : pushCode(s.best?.power, f),
    recovery: recoveryCode(load, hard),
    fallback,
    week: week ? { minutes: week.minutes, goal: week.goal, met: week.met, remaining: week.remaining } : null,
  };
}
