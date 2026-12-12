// Calendar days for the health trackers (4.0, ARCHITECTURE §10 D59): the local day of a time as 'YYYY-MM-DD', its
// midnight, the days before it, and the sums and streaks the Today tiles and the trackers' pages read. Days go through
// the Date constructor, so a 23- or 25-hour day (clock change) is still one day. Pure: no DOM, no storage, no clock of
// its own (callers pass `now`).

export const DAY_MS = 86_400_000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const two = (n) => String(n).padStart(2, '0');

/** The local day of a time, 'YYYY-MM-DD' (null without a time). @param {unknown} at ms */
export function dayKey(at) {
  if (!isNum(at)) return null;
  const d = new Date(at);
  if (!isNum(d.getTime())) return null;
  return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** [year, month 1–12, day] of a key that names a real day, else null. @param {unknown} key */
export function keyParts(key) {
  const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(y, mo - 1, d);
  return at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d ? [y, mo, d] : null;
}

/** Local midnight of a day key (ms), or null. @param {unknown} key */
export function keyStart(key) {
  const p = keyParts(key);
  return p ? new Date(p[0], p[1] - 1, p[2]).getTime() : null;
}

/** Local midnight of the day of a time (ms). @param {number} at */
export function dayStart(at) {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The day `n` days after a key (before it: negative), or null. @param {string} key @param {number} n */
export function shiftDay(key, n) {
  const p = keyParts(key);
  return p ? dayKey(new Date(p[0], p[1] - 1, p[2] + n).getTime()) : null;
}

/** The last `n` days up to and including the day of `now`, oldest first. @param {number} now @param {number} n */
export function lastDays(now, n) {
  const today = dayKey(now);
  return Array.from({ length: Math.max(0, n) }, (_, i) => shiftDay(today, i - n + 1));
}

/** Whole days from one key to another (later − earlier), or null. @param {string} from @param {string} to */
export function daysBetween(from, to) {
  const a = keyParts(from);
  const b = keyParts(to);
  return a && b ? Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / DAY_MS) : null;
}

/**
 * A moment of a chosen day for a new entry: now when the day is today, else that day at the same time of day, so an
 * entry added afterwards stays in its day. @param {string} key @param {number} now
 */
export function momentOn(key, now) {
  if (key === dayKey(now)) return now;
  const p = keyParts(key);
  if (!p) return now;
  const d = new Date(now);
  return new Date(p[0], p[1] - 1, p[2], d.getHours(), d.getMinutes(), d.getSeconds()).getTime();
}

/** The entries (`at` in ms) of one local day, in their order. @param {{ at: number }[]} entries @param {string} key */
export function ofDay(entries, key) {
  const from = keyStart(key);
  const to = keyStart(shiftDay(key, 1));
  if (from === null || to === null) return [];
  return (Array.isArray(entries) ? entries : []).filter((e) => e.at >= from && e.at < to);
}

/** Entries grouped by their local day. @param {{ at: number }[]} entries @returns {Map<string, object[]>} */
export function byDay(entries) {
  const out = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    const key = dayKey(e?.at);
    if (key === null) continue;
    const list = out.get(key);
    if (list) list.push(e);
    else out.set(key, [e]);
  }
  return out;
}

/**
 * Days in a row that count, ending today or yesterday (today still open does not break it).
 * @param {(key: string) => boolean} good @param {string} today @param {number} [max]
 */
export function dayStreak(good, today, max = 3650) {
  let key = good(today) ? today : shiftDay(today, -1);
  let n = 0;
  while (n < max && key !== null && good(key)) {
    n += 1;
    key = shiftDay(key, -1);
  }
  return n;
}
