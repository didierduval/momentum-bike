// Ride home's cards that come and go (UX §7.20, ARCHITECTURE §10 D16): the Monday recap of last week — rides, moving
// time, distance, heart rate, the weekly-goal result and a coach line against the week before — and the backup
// reminder, which Settings › Your data also shows as a banner. The rules and their copy, for ride-home.js and
// settings.js to render; pure but for readCardMemory(), which reads the dismissals through the kv store it is given.
// Weeks are Progress's (§7.14): ISO weeks in local time, moving minutes of non-demo rides started that week, measured
// against the current weekly goal.
// 2.0 (PLAN §3.10, UX §7.38): every kind of record counts as the aggregators count it — the recap's minutes are the
// weekly minutes (rides' moving time, workouts' work time), its time, heart rate and (4.0.1) distance every kind's, its
// counts as Progress's week header writes them (strings.totalsParts); a backup is due after workouts too.

import { DATE_LOCALE, distance, fmtInt, fmtMinutes, isNum, weekRangeLabel } from '../core/format.js';
import { counted as countedRecord, countsIn, isRide } from '../core/activity.js';
import { isoWeekStart, localDayKey, rideTotals, weekProgress } from '../ride/metrics.js';
import { t, totalsParts } from './strings.js';

/** kv keys: the Monday ('YYYY-MM-DD') of the week whose recap was closed, and when "Later" was tapped (epoch ms). */
export const CARD_KV = Object.freeze({ recapClosed: 'recapClosed', backupLaterAt: 'backupLaterAt' });

/**
 * Backup reminder (UX §7.20): never backed up and ≥ 3 rides, or ≥ 30 days old with a ride since; "Later" = 7 days.
 * 4.17.1: or 7 days with a health entry, or one since. Nobody is reminded whose account has had everything within 7 days.
 */
export const BACKUP_RULES = Object.freeze({ minRides: 3, minHealthDays: 7, maxAgeDays: 30, laterDays: 7, syncedDays: 7 });

/** The coach line calls two weeks "about the same" within 5 min, or 10 % of the week before when that is more. */
export const RECAP_SAME = Object.freeze({ minutes: 5, share: 0.1 });

const DAY_MS = 86_400_000;

/** Local midnight `n` calendar days after the day of `ms` (DST-safe). */
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** Noon of the day of `ms`: weekProgress() then reads that day's week, clear of any DST hour (as History does). */
function noonOf(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime();
}

/** Non-demo records of every kind with a start time (activity.counted): what the cards count, each as it should. */
const counted = (rides) => (Array.isArray(rides) ? rides : []).filter(countedRecord);

/**
 * Whole calendar days from the day of `from` to the day of `to`, in local time (DST-safe): 0 on the same day, 1 the
 * day after, negative when `to` comes first. Null for a missing or out-of-range time.
 * @param {number|null} from epoch ms
 * @param {number|null} to epoch ms
 * @returns {number|null}
 */
export function calendarDays(from, to) {
  if (!isNum(from) || !isNum(to)) return null;
  const days = Math.round((addDays(to, 0) - addDays(from, 0)) / DAY_MS);
  return Number.isFinite(days) ? days : null;
}

/**
 * The coach line's verdict on last week against the week before (UX §7.20): 'first' when no ride came before last
 * week, 'same' within RECAP_SAME, else 'more' or 'less'; deltaMin is the gap in whole minutes.
 * @param {number} minutes last week's weekly-goal minutes
 * @param {number} prevMinutes the week before's
 * @param {boolean} [first] no non-demo record (of any kind) started before last week
 * @returns {{ trend: 'more'|'less'|'same'|'first', deltaMin: number }}
 */
export function recapTrend(minutes, prevMinutes, first = false) {
  if (first) return { trend: 'first', deltaMin: 0 };
  const cur = isNum(minutes) ? Math.max(0, minutes) : 0;
  const prev = isNum(prevMinutes) ? Math.max(0, prevMinutes) : 0;
  const deltaMin = Math.abs(cur - prev);
  if (deltaMin <= Math.max(RECAP_SAME.minutes, RECAP_SAME.share * prev)) return { trend: 'same', deltaMin };
  return { trend: cur > prev ? 'more' : 'less', deltaMin };
}

/** Average heart rate weighted by active time, over the records that have one (any kind); null when none does. */
function weightedHr(rides) {
  let sum = 0;
  let sec = 0;
  for (const r of rides) {
    const hr = r.summary?.avgHr;
    const moving = r.summary?.movingSec;
    if (isNum(hr) && hr > 0 && isNum(moving) && moving > 0) {
      sum += hr * moving;
      sec += moving;
    }
  }
  return sec > 0 ? sum / sec : null;
}

/**
 * Last week in numbers — the ISO week (Monday–Sunday, local time) before the one holding `now` — or null when it has
 * no non-demo ride (UX §7.20) and no workout that counts toward the weekly minutes (2.0). Minutes, goal and "met" as
 * Progress and History count them (§7.14, §7.38: rides' moving time, workouts' work time); `movingSec` is the time of
 * every kind (a workout's active time), `rides` and `distanceM` rides only, `workouts` the counted workouts
 * (≥ 3 done sets), the heart rate every kind's that has one.
 * @param {object[]} rides saved records, any kind, any order
 * @param {{ now?: number, weeklyMinutes?: number }} [opts] weeklyMinutes: settings.goals.weeklyMinutes
 * @returns {{ week: string, monday: number, rides: number, workouts: number, movingSec: number, distanceM: number,
 *   avgHr: number|null, minutes: number, goal: number, met: boolean, prevMinutes: number,
 *   trend: 'more'|'less'|'same'|'first', deltaMin: number } | null} week: the Monday as 'YYYY-MM-DD' (what kv
 *   'recapClosed' holds)
 */
export function lastWeekRecap(rides, { now = Date.now(), weeklyMinutes = 150 } = {}) {
  const thisMonday = isoWeekStart(now);
  if (thisMonday === null) return null;
  const monday = addDays(thisMonday, -7);
  const list = counted(rides);
  const week = list.filter((r) => r.startedAt >= monday && r.startedAt < thisMonday);
  if (!week.some((r) => isRide(r) || countsIn(r, 'weeklyMinutes'))) return null;
  const totals = rideTotals(week, { from: monday, to: thisMonday });
  const last = weekProgress(list, weeklyMinutes, noonOf(monday));
  const before = weekProgress(list, weeklyMinutes, noonOf(addDays(monday, -7)));
  const first = !list.some((r) => r.startedAt < monday);
  return {
    week: localDayKey(monday), monday, rides: totals.rides, workouts: totals.workouts, others: totals.others,
    activities: totals.activities, movingSec: totals.seconds,
    distanceM: totals.distanceAll, avgHr: weightedHr(week), minutes: last.minutes, goal: last.goal, met: last.met,
    prevMinutes: before.minutes, ...recapTrend(last.minutes, before.minutes, first),
  };
}

/**
 * Whether Ride home shows the recap (UX §7.20): there is one, the rider has not closed it for that week, and no ride
 * is running.
 * @param {ReturnType<typeof lastWeekRecap>} recap
 * @param {{ closedWeek?: string|null, rideActive?: boolean }} [opts] closedWeek: kv 'recapClosed'
 * @returns {boolean}
 */
export function recapVisible(recap, { closedWeek = null, rideActive = false } = {}) {
  return !!recap && !rideActive && recap.week !== closedWeek;
}

/** Distance as History's week totals show it: 1 decimal below 100, whole units from 100 ("32.5 km", "104 mi"). */
function compactDistance(m, units) {
  const d = distance(m, units, { decimals: 1 });
  const shown = Math.abs(Number(d.value.replace(',', '.'))) >= 100 ? distance(m, units, { decimals: 0 }) : d;
  return `${shown.value} ${shown.unit}`;
}

/**
 * The recap card's words (UX §7.20, §9.2): "Last week · 16–22 Nov" (DATE_LOCALE), the goal line, History's week
 * totals plus the average heart rate ("3 rides · 2 h 40 min · 32.5 km · avg 142 bpm", the rider's units) and the
 * coach line. 2.0 (PLAN §9, H10): a week with counted workouts reads as History's mixed week header ("3 rides · 2
 * workouts · 3 h 10 min · 32.5 km", `hist.week.totalsMixed`; workouts only: "2 workouts · 45 min"); a week with a walk,
 * a run or a machine session "4 activities · …" with every kind's kilometres (4.0.1), as on Progress.
 * @param {ReturnType<typeof lastWeekRecap>} recap
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {{ title: string, goal: string, met: boolean, totals: string, coach: string } | null}
 */
export function recapCopy(recap, { units = 'metric' } = {}) {
  if (!recap) return null;
  const time = fmtMinutes(recap.movingSec);
  const distance = recap.rides > 0 || recap.distanceM > 0 ? compactDistance(recap.distanceM, units) : null;
  const totals = recap.rides > 0 && !(recap.workouts > 0) && !(recap.others > 0)
    ? t('hist.week.totals', { n: recap.rides, time, distance })
    : t('hist.week.totalsMixed', { ...totalsParts(recap), time, distance });
  return {
    title: t('recap.title', { range: weekRangeLabel(recap.monday, DATE_LOCALE) }),
    goal: t(recap.met ? 'recap.goalMet' : 'recap.goal', { value: recap.minutes, goal: recap.goal }),
    met: recap.met,
    totals: t('recap.totals', { totals, bpm: isNum(recap.avgHr) ? fmtInt(recap.avgHr) : null }),
    coach: t(`recap.coach.${recap.trend}`, { time: fmtMinutes(recap.deltaMin * 60) }),
  };
}

/** 4.17.1 The health logs (with the weight log) whose entries a day can be counted by; foods, people and supplements are lists. */
const DAY_LOGS = Object.freeze(['water', 'food', 'fasts', 'doses', 'heights', 'measures']);

/**
 * 4.17.1 What the backup reminder needs to know of the health logs and of sync: the days with an entry after the last
 * backup (counting stops at BACKUP_RULES.minHealthDays; what came from Health Connect is there, too), and whether this
 * person's account holds everything: signed in, consent given, nothing refused, synced within 7 days (or this start's first
 * round still runs: after a holiday the card came up for those seconds and went again).
 * @param {object} ctx @param {number} [now] @returns {{ healthDays: number, synced: boolean }}
 */
export function healthForBackup(ctx, now = Date.now()) {
  const since = ctx?.settings?.data?.lastBackupAt ?? 0;
  const days = new Set();
  for (const entries of [ctx?.weights?.get?.()?.entries, ...DAY_LOGS.map((name) => ctx?.health?.[name]?.entries?.())]) {
    for (let i = (entries?.length ?? 0) - 1; i >= 0 && entries[i].at > since && days.size < BACKUP_RULES.minHealthDays; i -= 1) {
      if (!String(entries[i].id).startsWith('hc-')) days.add(localDayKey(entries[i].at));
    }
  }
  const st = ctx?.cloud?.sync?.status?.() ?? null;
  const synced = !!st?.user && st.consent === 'given' && st.error !== 'other-account' && !(st.refused > 0)
    && (['off', 'idle', 'syncing'].includes(st.state) || (isNum(st.lastAt) && now - st.lastAt < BACKUP_RULES.syncedDays * DAY_MS));
  return { healthDays: days.size, synced };
}

/**
 * Whether a backup is due (UX §7.20): never backed up with ≥ 3 non-demo rides ('never'), or the last backup ≥ 30
 * calendar days old with ≥ 1 non-demo ride started after it ('old'). Never while "Later" holds (7 days) or a ride
 * is running; a fresh backup ends it. 2.0 (PLAN §3.10): every kind of record counts — a backup is due after
 * workouts too. 4.17.1: so do days with a health entry (`health`: they alone made it due), and never while sync works.
 * @param {{ rides?: object[], lastBackupAt?: number|null, laterAt?: number|null, now?: number, rideActive?: boolean,
 *   healthDays?: number, synced?: boolean }} input lastBackupAt: settings.data.lastBackupAt; laterAt: kv 'backupLaterAt';
 *   healthDays, synced: healthForBackup()'s
 * @returns {{ kind: 'never'|'old', rides: number, days: number|null, health?: true } | null} rides: all (never) or since (old)
 */
export function backupReminder({ rides = [], lastBackupAt = null, laterAt = null, now = Date.now(),
  rideActive = false, healthDays = 0, synced = false } = {}) {
  if (rideActive || synced) return null;
  if (isNum(laterAt) && now - laterAt < BACKUP_RULES.laterDays * DAY_MS) return null;
  const list = counted(rides);
  if (!isNum(lastBackupAt)) {
    if (list.length >= BACKUP_RULES.minRides) return { kind: 'never', rides: list.length, days: null };
    return healthDays >= BACKUP_RULES.minHealthDays ? { kind: 'never', rides: list.length, days: null, health: true } : null;
  }
  const days = calendarDays(lastBackupAt, now);
  if (!(days >= BACKUP_RULES.maxAgeDays)) return null;
  const since = list.filter((r) => r.startedAt > lastBackupAt).length;
  if (since > 0) return { kind: 'old', rides: since, days };
  return healthDays > 0 ? { kind: 'old', rides: 0, days, health: true } : null;
}

/**
 * The reminder's words (UX §9.12): "Back up your rides" / "Time for a backup" and the line under it.
 * @param {ReturnType<typeof backupReminder>} due
 * @returns {{ title: string, body: string } | null}
 */
export function backupCopy(due) {
  if (!due) return null;
  if (due.kind === 'never') {
    return { title: t(due.health ? 'backup.nudge.title.health' : 'backup.nudge.title'), body: t('backup.nudge.body') };
  }
  return { title: t('backup.nudge.oldTitle'), body: due.health ? t('backup.nudge.oldBody.health', { days: due.days })
    : t('backup.nudge.oldBody', { days: due.days, n: due.rides }) };
}

/**
 * The dismissals in kv: { recapClosed, backupLaterAt }, null each when missing, malformed or unreadable (private
 * mode: the cards then simply show).
 * @param {{ kv?: { get: Function } }|null} db ctx.db
 * @returns {Promise<{ recapClosed: string|null, backupLaterAt: number|null }>}
 */
export async function readCardMemory(db) {
  const get = async (key) => {
    try {
      return (await db?.kv?.get(key, null)) ?? null;
    } catch {
      return null;
    }
  };
  const [closed, later] = await Promise.all([get(CARD_KV.recapClosed), get(CARD_KV.backupLaterAt)]);
  return { recapClosed: typeof closed === 'string' ? closed : null, backupLaterAt: isNum(later) ? later : null };
}
