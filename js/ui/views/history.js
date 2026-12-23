// History view (#/history, UX_SPEC §5.5): the month card (totals, trend vs the previous month, Monday-first calendar),
// ISO-week groups (totals, day bars, weekly-goal bar) of ride rows with zone-mix strips, newest first and rendered a
// month at a time as the list scrolls; long-press row actions (rename, TCX, CSV, delete + Undo); backup (built when
// tapped; Web Share .txt, else a .json download) and restore (file → Merge / Replace sheet). Demo rides are listed,
// never counted. Pure helpers are exported for tests/history-logic.test.mjs; the view reaches the app only via `ctx`.
// 2.0 (PLAN §4.8, UX §5.5): workouts beside the rides — All · Rides · Workouts chips (`?type=`, once both kinds
// exist), the month card by filter, a drawn square on workout days (a legend of both marks), the week header with
// both counts, workout rows (tests/strength-log.test.mjs), rides-only exports, and a restore that brings the library.
// 3.0 (ARCHITECTURE §10 D46, UX §7.59): this is the Progress tab (#/progress; #/history redirects here) — History and
// Progress on one page. Under its chips (All · Machines · Outside · Workouts, the kinds the history holds; 4.0.1, D63:
// a ride and a session on a treadmill, a rower or a cross-trainer are one kind, "Bike" until then) the top of the
// old Progress page, links to the detailed stats (#/stats?only=…, #/badges, #/year), the month card and the weeks.
// 4.17.0 (UX §5.5): one order — last week's recap while it shows, the week in one line, the heart-rate trend in a sentence
// (./progress.js mountProgressCards), then the chips right above what they filter: the month card and the weeks. The
// health week and the stats links stand after the first weeks, on a tablet in the column beside them.

import {
  DASH, DATE_LOCALE, distance, fmtClock, fmtDuration, fmtInt, fmtMinutes, isNum, monthLabel, weekRangeLabel,
} from '../../core/format.js';
import { isCardio, isDemo, isHand, isMachine, isOutdoor, isRide, isStrength, isWorkout } from '../../core/activity.js';
import { handFirstDay } from '../../core/hand.js';   // 4.19.0 an activity added by hand (D84)
import { statLinks } from '../../core/feature-map.js';
import { styleOfWorkout } from '../../core/exercises.js';   // 3.2 (E12) a workout's kind, for its icon
import { groupSessions } from '../../core/combo.js';   // 2.4.2 a session's parts as one entry
import { sessionMenuItem } from '../combo-run.js';   // 3.14 add to a session, take out of it (D57)
import { openHandSheet } from '../hand-sheet.js';   // 4.19.0 (D84)
import { handIcon, handRowLine } from '../hand-words.js';
import { parseBackup as parseBackupText, writeRestoredLibrary } from '../../data/db.js';
import { writeRestoredWeights } from '../../data/weight-store.js';
import { barActions, searchButton, settingsButton, tourButton } from '../page-head.js';   // 4.0 (D61), 4.6 (D69), 4.10 (D74)
import { friendsTab } from '../../core/main-tabs.js';   // 4.15 (D79)
import { insights, isDemoRide, isoWeekStart, localDayKey, rideTotals, weekProgress } from '../../ride/metrics.js';
import { t, totalsParts } from '../strings.js';
import { NAME_MAX, cleanRideName, dayLabel, displayName, rideBadges, rideEstimates } from './detail.js';
import {
  backupAllRides, backupHolds, replaceWarnKey, restoreReachesAccount, restoreToast, restoredSettings, settingsComeBack,
  shouldRestoreSettings,
} from './settings.js';
import { exercisesIn, strengthBadges, strengthName } from './strength-detail.js';
import { outdoorName, outdoorRowModel } from '../outdoor-format.js';   // 2.13.0 outdoor walks, runs and rides (D43)
import { machineName, machineRowModel } from '../machine-format.js';   // 3.13 treadmill, rower, cross-trainer (D55)
import { machinesTitle } from '../machine-tabs.js';   // 4.0.1 (D63) the filter's name
import { mountProgressCards } from './progress.js';   // 3.0 (D46): Progress's top cards on this page
import { createHubCards } from '../hub-cards.js';   // 3.5 (D51): last week's recap, Train's until 3.4
import { createHealthWeek } from '../health-week.js';   // 4.0 (D61): the trackers' week

// One restore rule for Settings and History (data-2): the helpers live in settings.js.
export { restoredSettings, shouldRestoreSettings };

/** Date words follow the English UI with day-first 'en-GB' patterns (UX §6); one constant, in core/format.js. */
export { DATE_LOCALE };

/** "13.35 km" → "13.35 km" with a no-break space, so a wrapping line never splits a value from its unit. */
export const keepTogether = (text) => String(text ?? '').replace(/ /g, ' ');
const HIGHLIGHT_MS = 1000;          // calendar tap → the ride row is highlighted for 1 s (UX §5.5)
const SCROLL_SETTLE_MS = 450;       // smooth scroll time before the highlight starts counting
const MEMORY_MS = 10 * 60 * 1000;   // back from a ride detail within 10 min → same month and rows (4.17.0: the place is the router's)
const BADGE = { pr: ['badge--pr', 'cel.pr.over', 'trophy'], goal: ['badge--goal', 'ach.goal', 'target'],
  demo: ['badge--demo', 'hist.demo'] };   // 4.16.1: a third one is the row's icon for it, the words are for screen readers

/** 3.2 (E12): each strength-engine kind's icon. */
const FAM_STYLE_ICON = Object.freeze({ strength: 'dumbbell', stretch: 'stretch', mobility: 'mobility', yoga: 'yoga', pilates: 'pilates' });

/**
 * The History filters (2.0, `?type=`): every record, rides, every other kind ("Workouts"). 3.0 (D46): rides are
 * "Bike", and outdoor walks, runs and rides have a chip of their own ("Outside"), out of "Workouts". 4.0.1 (D63):
 * `rides` is "Machines", the rides and the sessions on a treadmill, a rower or a cross-trainer.
 */
export const HISTORY_TYPES = Object.freeze(['all', 'rides', 'outdoor', 'workouts']);

/** 4.17.0: so many weeks of the list come before the health week and the stats links. */
export const WEEKS_FIRST = 2;

/** 4.0.1: a record of the "Machines" filter — a ride or a machine session. */
const onMachine = (r) => isRide(r) || isMachine(r);

/** 3.0: a record of the "Workouts" filter — any kind but a ride, a machine session and an outdoor activity. */
const isOtherWorkout = (r) => isWorkout(r) && !isOutdoor(r) && !isMachine(r);

/**
 * Which kinds a history holds: rides (4.0.1: or sessions on another machine, `machines`), outdoor activities (3.0) and
 * records of any other kind (workouts; a newer app's kinds too); `both` once it holds two of them (the chips show then).
 * @param {object[]} records
 * @returns {{ rides: boolean, machines: boolean, outdoor: boolean, workouts: boolean, both: boolean }}
 */
export function kindsPresent(records) {
  const list = Array.isArray(records) ? records : [];
  const machines = list.some((r) => isMachine(r));
  const rides = machines || list.some((r) => isRide(r));
  const outdoor = list.some((r) => isOutdoor(r));
  const workouts = list.some((r) => isOtherWorkout(r));
  return { rides, machines, outdoor, workouts, both: [rides, outdoor, workouts].filter(Boolean).length >= 2 };
}

/**
 * The filter shown: the route's `type` when the history holds two kinds or more (the chips show only then) and that
 * kind, else 'all'.
 * @param {unknown} type the `?type=` value
 * @param {object[]} records
 * @returns {'all'|'rides'|'outdoor'|'workouts'}
 */
export function historyType(type, records) {
  const k = kindsPresent(records);
  return HISTORY_TYPES.includes(type) && k.both && (type === 'all' || k[type]) ? type : 'all';
}

/**
 * The records a filter lists: all, the machines' only (rides, 4.0.1: and the other machines' sessions), outdoor
 * activities only (3.0), or every other kind.
 * @param {object[]} records
 * @param {'all'|'rides'|'outdoor'|'workouts'} type
 */
export function filterByType(records, type) {
  const list = Array.isArray(records) ? records : [];
  if (type === 'rides') return list.filter(onMachine);
  if (type === 'outdoor') return list.filter((r) => isOutdoor(r));
  if (type === 'workouts') return list.filter((r) => isOtherWorkout(r));
  return list;
}

// 4.6 (D69): the links under the Progress tab's top cards are in js/core/feature-map.js (the search reads them too)
export { statLinks } from '../../core/feature-map.js';

/** A record's name in the list: a ride's (detail.displayName), a workout's (strength-detail.strengthName). */
export function recordName(record) {
  if (record?.kind === 'outdoor') return outdoorName(record);   // 2.13.0 (D43)
  if (record?.kind === 'machine') return machineName(record);   // 3.13 (D55)
  return isRide(record) ? displayName(record) : strengthName(record);
}

/**
 * The month card's four cells by filter (UX §5.5, PLAN §4.8): All → ACTIVITIES · TIME · KM · KCAL once the history
 * holds another kind than rides (a session counts once), else the 1.x RIDES; Rides → RIDES · TIME · KM · KCAL (4.0.1:
 * Machines → ACTIVITIES once it holds another machine's session); Outside → ACTIVITIES · TIME · KM · KCAL; Workouts →
 * WORKOUTS · TIME · REPS · KCAL. TIME, KM (4.0.1: distanceAll, a month of walks said "0.0 KM" until then) and KCAL are
 * every listed kind's; the view draws TIME and KM.
 * @param {ReturnType<typeof rideTotals>} cur the month's rideTotals() of the listed records
 * @param {'all'|'rides'|'outdoor'|'workouts'} type
 * @param {{ mixed?: boolean, rides?: boolean, machines?: boolean, hand?: boolean }} [opts] mixed: the history holds a
 *   record that is not a ride; rides: it holds one with a distance, a ride, a walk, a machine session (a history of
 *   workouts only shows the Workouts cells: no "0.0 KM"); machines: it holds a machine session; hand (4.19.0): the
 *   month lists an activity added by hand (listsByHand)
 * @returns {{ count: { value: string, label: string }, third: 'distance'|'reps', reps: string }}
 */
export function monthCells(cur, type, { mixed = false, rides = true, machines = false, hand = false } = {}) {
  if (type === 'outdoor' || (type === 'rides' && machines)) {   // 3.0: outdoor activities, with their distance
    return { count: { value: fmtInt(cur?.activities ?? 0), label: t('hist.month.activities') }, third: 'distance', reps: '' };
  }
  if (type === 'workouts' || (type === 'all' && mixed && !rides)) {
    // 4.19.0 (D84): never fewer than the rows show — a month that lists an activity added by hand, or nothing that
    // counts as a workout, says how many activities it lists: not "0 WORKOUTS" above them, not "2 WORKOUTS" above
    // six rows. Workouts alone stay WORKOUTS and their number.
    const listed = cur?.activities > 0 && (hand || !(cur.workouts > 0));
    return { count: listed ? { value: fmtInt(cur.activities), label: t('hist.month.activities') }
      : { value: fmtInt(cur?.workouts ?? 0), label: t('hist.month.workouts') }, third: 'reps', reps: fmtInt(cur?.reps ?? 0) };
  }
  if (type === 'all' && mixed) {
    return { count: { value: fmtInt(cur?.activities ?? 0), label: t('hist.month.activities') }, third: 'distance', reps: '' };
  }
  return { count: { value: String(cur?.rides ?? 0), label: t('hist.month.rides') }, third: 'distance', reps: '' };
}

/**
 * 4.19.0 (D84): whether the records listed in [from, to) hold an activity added by hand — then the month card counts
 * activities, not workouts (monthCells).
 * @param {object[]} list the listed records
 * @param {number} from
 * @param {number} to
 * @returns {boolean}
 */
export function listsByHand(list, from, to) {
  return (Array.isArray(list) ? list : []).some((r) => isHand(r) && r.startedAt >= from && r.startedAt < to);
}

/**
 * The week header's totals (UX §5.5): a week of rides only as in 1.x ("3 rides · 1 h 38 min · 32.5 km"); with workouts
 * "2 rides · 1 workout · 1 h 38 min · 32.5 km" — zero counts left out, the distance only when one of them has one; with a
 * walk, a run or a machine session "4 activities · …" and every kind's kilometres (4.0.1; the rides' alone until then).
 * @param {ReturnType<typeof weekSummary>} w
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function weekTotalsText(w, units = 'metric') {
  const time = fmtMinutes(w?.seconds);
  if (!w?.mixed) return t('hist.week.totals', { n: w?.rides, time, distance: distanceText(w?.distance, units, true) });
  return t('hist.week.totalsMixed', {
    ...totalsParts(w), time, distance: w.rides > 0 || w.distance > 0 ? distanceText(w.distance, units, true) : null,
  });
}

/**
 * A workout row (UX §5.5, PLAN §4.8): the name and badges, "21:40 · 24:10 · 6 exercises", the KPI "210 reps" (sets
 * when no set counts reps) over "152 kcal"; another kind "Activity" with "21:40 · 24:10" and its calories. The
 * accessible name begins with the kind ("Strength workout").
 * @param {object} record a record that is not a ride
 * @returns {{ name: string, kind: string, meta: string, kpi: string|null, sub: string|null, badges: string[],
 *   strength: boolean }}
 */
export function workoutRowModel(record, units = 'metric') {
  if (record?.kind === 'outdoor') {   // 2.13.0: "Morning walk", "07:30 · 42:10 · 3.42 km", the distance (D43)
    return { ...outdoorRowModel(record, units), badges: [], strength: false, fam: 'cardio' };
  }
  if (record?.kind === 'machine') {   // 3.13: "Morning treadmill", "07:30 · 32:10 · 5.12 km", the distance (D55)
    return { ...machineRowModel(record, units), badges: [], strength: false, fam: 'cardio' };
  }
  const s = record?.summary && typeof record.summary === 'object' ? record.summary : {};
  const strength = isStrength(record);
  const sets = Array.isArray(record?.strength?.sets) ? record.strength.sets.filter((x) => x && typeof x.ex === 'string') : [];
  const clock = keepTogether(fmtClock(record?.startedAt));
  const time = fmtDuration(isNum(s.movingSec) && s.movingSec >= 0 ? s.movingSec : 0);
  const reps = isNum(s.reps) && s.reps > 0 ? s.reps : 0;
  const done = isNum(s.sets) && s.sets >= 0 ? s.sets : sets.filter((x) => x.status === 'done' || x.status === 'partial').length;
  let kpi = null;
  if (strength) kpi = reps > 0 ? t('ssum.val.reps', { n: reps }) : t('ssum.val.sets', { n: done });
  const kcal = isNum(s.kcal) ? `${fmtInt(s.kcal)} ${t('unit.kcal')}` : null;
  return {
    name: strengthName(record),
    kind: t(strength ? 'hist.row.kind.strength' : 'hist.row.kind.other'),
    meta: strength ? t('hist.row.strength', { clock, time, n: exercisesIn(sets) })
      : handRowLine(record) ?? t('hist.row.other', { clock, time }),   // 4.19.0 (D84): "18:00 · 45 min · by hand"
    kpi: kpi ?? kcal,
    sub: kpi ? kcal : null,
    // a completed workout is the usual case: its GOAL badge shows on the detail, never in the list (UX §5.5)
    badges: strengthBadges(record).filter((b) => b !== 'goal'),
    strength,
    // 3.2 (E12): its kind's icon (strength, stretch, yoga, Pilates) in the body family's colour; timed cardio: cardio
    // 4.19.0 (D84): an activity added by hand takes its sport's icon
    icon: strength ? FAM_STYLE_ICON[styleOfWorkout(record?.strength?.workout)] : handIcon(record),
    fam: strength ? 'body' : isCardio(record) ? 'cardio' : null,
  };
}

/**
 * 4.19.0 (D84, UX §7.92): whether a day of the calendar is a button that adds an activity by hand for that day — an
 * empty day, today or one of the days before that an entry may lie on (HAND.backDays), under a filter that lists such
 * an entry (All, Workouts). A day to come, an older day and a day with something stay as they are.
 * @param {{ ms: number, out: boolean, future: boolean, rideIds: string[] }} cell a calendarCells() cell
 * @param {string} type the filter (historyType)
 * @param {number} now
 * @returns {boolean}
 */
export function addsByHand(cell, type, now) {
  if (!cell || cell.out || cell.future || cell.rideIds.length > 0) return false;
  return (type === 'all' || type === 'workouts') && cell.ms >= handFirstDay(now);
}

// ---- pure helpers -----------------------------------------------------------------------------------------

/**
 * 3.4 (UX §7.63): a finished session's result, as "Share what you did" draws and sends it — its name, the line
 * ("1:22:10 · 3 parts · 807 kcal"), a row per part (its name; "1:01:24 · 23.67 km · 169 W", "11:51 · 12 exercises",
 * "42:10 · 3.42 km") and what the link carries: each part's place in the session, kind (r ride, w workout, o outside),
 * moving seconds and distance — never a weight, a heart rate or a place.
 * @param {object[]} records a session's saved parts (one run, in part order: groupSessions)
 * @param {'metric'|'imperial'} [units]
 * @returns {{ name: string, line: string, rows: { name: string, line: string }[], startedAt: number|null, ms: number,
 *   kc: number, parts: [number, 'r'|'w'|'o', number, number|null][] }}
 */
export function sessionShareModel(records, units = 'metric') {
  const list = (Array.isArray(records) ? records : []).filter((r) => r && typeof r === 'object');
  const pos = (v) => (isNum(v) && v > 0 ? v : 0);
  const distOf = (m) => {
    if (!pos(m)) return null;
    const d = distance(m, units);
    return `${d.value} ${t(`unit.${d.unit}`)}`;
  };
  const rows = [];
  const parts = [];
  list.forEach((r, k) => {
    const s = r.summary && typeof r.summary === 'object' ? r.summary : {};
    const time = fmtDuration(pos(s.movingSec));
    const kind = isRide(r) ? 'r' : r.kind === 'outdoor' ? 'o' : 'w';
    const dm = kind === 'w' ? 0 : pos(s.distanceM);
    if (kind === 'r') {
      rows.push({ name: displayName(r), line: [time, distOf(dm),
        pos(s.avgPower) ? `${fmtInt(s.avgPower)} ${t('unit.w')}` : null].filter(Boolean).join(' · ') });
    } else if (kind === 'o') {
      rows.push({ name: outdoorName(r), line: [time, distOf(dm)].filter(Boolean).join(' · ') });
    } else {
      const sets = Array.isArray(r.strength?.sets) ? r.strength.sets.filter((x) => x && typeof x.ex === 'string') : [];
      const n = exercisesIn(sets);
      rows.push({ name: strengthName(r), line: [time, n > 0 ? t('wt.count.exercises', { n }) : null].filter(Boolean).join(' · ') });
    }
    const at = Number.isInteger(r.combo?.index) && r.combo.index >= 0 ? r.combo.index : k;
    parts.push([at, kind, Math.round(pos(s.movingSec)), dm ? Math.round(dm) : null]);
  });
  const ms = Math.round(list.reduce((a, r) => a + pos(r.summary?.movingSec), 0));
  const kc = Math.round(list.reduce((a, r) => a + pos(r.summary?.kcal), 0));
  const name = list.find((r) => typeof r.combo?.name === 'string' && r.combo.name)?.combo.name || t('combo.untitled');
  const line = [t('combo.sub', { time: fmtDuration(ms), n: list.length }), kc > 0 ? `${fmtInt(kc)} ${t('unit.kcal')}` : null]
    .filter(Boolean).join(' · ');
  return { name, line, rows, startedAt: isNum(list[0]?.startedAt) ? list[0].startedAt : null, ms, kc, parts };
}

/**
 * Local midnight of the 1st of the month containing `ms`, moved by `n` months.
 * @param {number} ms epoch ms
 * @param {number} [n]
 * @returns {number}
 */
export function monthStart(ms, n = 0) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
}

/**
 * Local midnight `n` calendar days after the day of `ms` (DST-safe).
 * @param {number} ms
 * @param {number} n
 */
export function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/**
 * Narrow weekday letters, Monday first ("M T W T F S S" in en-GB).
 * @param {string} [locale]
 * @returns {string[]}
 */
export function weekdayLetters(locale = DATE_LOCALE) {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)));   // 1 Jan 2024: a Monday
}

/**
 * The 42 cells (6 Monday-first weeks) of the month calendar (UX §10.10). `ride` = a non-demo ride that day
 * (.has-ride), 2.0 `workout` = a non-demo record of another kind (.has-workout, a drawn square), `demo` = only demo
 * records (.has-demo); `out` = another month (empty cell); rideIds (every record of the day) newest first, with
 * `rides`, `workouts` (strength) and `others` counting them for the cell's label.
 * @param {number} monthMs any time in the month
 * @param {object[]} rides every listed record
 * @param {number} [now]
 * @returns {{ ms: number, key: string, day: number, out: boolean, today: boolean, future: boolean, ride: boolean,
 *   workout: boolean, demo: boolean, rideIds: string[], rides: number, workouts: number, others: number }[]}
 */
export function calendarCells(monthMs, rides, now = Date.now()) {
  const first = new Date(monthStart(monthMs));
  const lead = (first.getDay() + 6) % 7;
  const todayKey = localDayKey(now);
  const byDay = new Map();
  for (const r of [...(Array.isArray(rides) ? rides : [])].sort((a, b) => b.startedAt - a.startedAt)) {
    if (!r || !isNum(r.startedAt)) continue;
    const key = localDayKey(r.startedAt);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(r);
  }
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(first.getFullYear(), first.getMonth(), 1 - lead + i);
    const key = localDayKey(d.getTime());
    const out = d.getMonth() !== first.getMonth();
    const list = out ? [] : byDay.get(key) ?? [];
    const ride = list.some((r) => isRide(r) && !isDemoRide(r));
    // 3.2 (E12): a walk, run or ride outside (and timed cardio) is cardio, as a ride: a disc; the rest a square
    const cardio = list.some((r) => (isOutdoor(r) || isCardio(r) || isMachine(r)) && !isDemoRide(r));   // 3.13 machines
    const workout = list.some((r) => !isRide(r) && !isOutdoor(r) && !isCardio(r) && !isMachine(r) && !isDemoRide(r));
    cells.push({ ms: d.getTime(), key, day: d.getDate(), out, today: key === todayKey, future: key > todayKey,
      ride, cardio, workout, demo: !ride && !cardio && !workout && list.length > 0, rideIds: list.map((r) => r.id),
      rides: list.filter((r) => isRide(r)).length, workouts: list.filter((r) => isStrength(r)).length,
      others: list.filter((r) => !isRide(r) && !isStrength(r)).length });
  }
  return cells;
}

/**
 * Moving-time trend of a month vs the previous one ("18% vs October"): null when the previous month has none.
 * @param {number} curSec
 * @param {number} prevSec
 * @returns {{ pct: number, dir: 'up'|'down' } | null}
 */
export function monthTrend(curSec, prevSec) {
  if (!isNum(prevSec) || prevSec <= 0) return null;
  const cur = isNum(curSec) && curSec > 0 ? curSec : 0;
  return { pct: Math.round((Math.abs(cur - prevSec) / prevSec) * 100), dir: cur >= prevSec ? 'up' : 'down' };
}

/**
 * 4.16.1: the same point of the month before: where the window the running month is compared with ends. The same day and
 * time, never past that month's own end (30 March against all of February).
 * @param {number} now
 * @returns {number}
 */
export function sameTimeLastMonth(now) {
  const d = new Date(now);
  return Math.min(monthStart(now),
    new Date(d.getFullYear(), d.getMonth() - 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()).getTime());
}

/**
 * 4.16.1: the month card's line: a finished month against the whole month before ("18% vs October"); the running one
 * against the same days of the month before ("18% vs the same days in October"), and nothing while it is still empty.
 * @param {object[]} list the listed records
 * @param {number} monthMs any time in the month
 * @param {number} [now]
 * @returns {{ pct: number, dir: 'up'|'down', key: 'hist.month.trend'|'hist.month.trendSoFar' } | null}
 */
export function monthCompare(list, monthMs, now = Date.now()) {
  const m0 = monthStart(monthMs);
  const running = m0 === monthStart(now);
  const to = running ? sameTimeLastMonth(now) : m0;
  const cur = rideTotals(list, { from: m0, to: monthStart(m0, 1) }).seconds;
  if (running && !(cur > 0)) return null;
  const trend = monthTrend(cur, rideTotals(list, { from: monthStart(m0, -1), to }).seconds);
  return trend && { ...trend, key: to < m0 ? 'hist.month.trendSoFar' : 'hist.month.trend' };
}

/**
 * Rides grouped by ISO week (local Monday 00:00), newest week first, rides newest first inside.
 * @param {object[]} rides
 * @returns {{ monday: number, rides: object[] }[]}
 */
export function groupByWeek(rides) {
  const groups = [];
  const index = new Map();
  const list = (Array.isArray(rides) ? rides : []).filter((r) => r && isNum(r.startedAt))
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const r of list) {
    const monday = isoWeekStart(r.startedAt);
    let g = index.get(monday);
    if (!g) {
      g = { monday, rides: [] };
      index.set(monday, g);
      groups.push(g);
    }
    g.rides.push(r);
  }
  return groups;
}

/**
 * Week groups in month chunks (the month of each week's Monday), newest first: the list renders a chunk at a time.
 * @param {{ monday: number, rides: object[] }[]} groups groupByWeek()
 * @returns {{ month: number, groups: object[] }[]}
 */
export function chunkByMonth(groups) {
  const chunks = [];
  for (const g of groups) {
    const month = monthStart(g.monday);
    const last = chunks[chunks.length - 1];
    if (last && last.month === month) last.groups.push(g);
    else chunks.push({ month, groups: [g] });
  }
  return chunks;
}

/**
 * Week header numbers (UX §5.5 item 2) from the non-demo records of one ISO week: weekly-goal minutes vs the weekly
 * goal (rides' moving time, workouts' work time: insights.weekProgress), totals, and 7 day bars with height =
 * minutes ÷ max(60, the week's top day). 2.0: `workouts` (counted workouts), `activities`, `mixed` (a record that is
 * not a ride); under a filter the goal bar and its badge still read the whole week (`goalRecords`).
 * @param {object[]} weekRides the week's listed records
 * @param {number} monday local midnight of the week's Monday
 * @param {number} weeklyMinutes settings.goals.weeklyMinutes
 * @param {number} [now]
 * @param {{ goalRecords?: object[]|null }} [opts] every record of the week, whatever the filter
 */
export function weekSummary(weekRides, monday, weeklyMinutes, now = Date.now(), { goalRecords = null } = {}) {
  const m = new Date(monday);
  const noon = new Date(m.getFullYear(), m.getMonth(), m.getDate(), 12).getTime();
  const wp = weekProgress(weekRides, weeklyMinutes, noon);
  const goal = Array.isArray(goalRecords) ? weekProgress(goalRecords, weeklyMinutes, noon) : wp;
  const totals = rideTotals(weekRides, { from: monday, to: addDays(monday, 7) });
  const todayKey = localDayKey(now);
  const top = Math.max(60, ...wp.days.map((d) => d.minutes));
  return {
    minutes: goal.minutes,
    goal: goal.goal,
    met: goal.met,
    share: Math.min(1, goal.minutes / goal.goal),
    rides: totals.rides,
    seconds: totals.seconds,
    distance: totals.distanceAll,
    workouts: totals.workouts,
    others: totals.others,
    activities: totals.activities,
    mixed: (Array.isArray(weekRides) ? weekRides : []).some((r) => r && !isRide(r) && !isDemo(r)),
    days: wp.days.map((d) => ({ date: d.date, minutes: d.minutes, h: Math.min(1, d.minutes / top),
      today: d.date === todayKey, future: d.date > todayKey })),
  };
}

/**
 * "This week" / "Last week" title key for a week, or null (older weeks show only their range).
 * @param {number} monday
 * @param {number} [now]
 * @returns {'hist.week.this'|'hist.week.last'|null}
 */
export function weekTitleKey(monday, now = Date.now()) {
  const cur = isoWeekStart(now);
  if (monday === cur) return 'hist.week.this';
  return monday === addDays(cur, -7) ? 'hist.week.last' : null;
}

/**
 * Row KPI (UX §5.5 item 3): measured average power, else the cadence of a ride with neither power nor heart rate. Null
 * (no right column: the name has the room) when the power is an estimate (4.16.1) or only the heart rate is known, which
 * stands in the second line (rowHeartRate).
 * @param {object} ride
 * @returns {{ value: string, unit: string, metric: string } | null}
 */
export function rideKpi(ride) {
  const s = ride?.summary ?? {};
  if (isNum(s.avgPower)) {
    return rideEstimates(ride).power ? null : { value: fmtInt(s.avgPower), unit: t('unit.w'), metric: 'avgPower' };
  }
  if (rowHeartRate(ride)) return null;
  if (isNum(s.avgCadence)) return { value: fmtInt(s.avgCadence), unit: t('unit.rpm'), metric: 'avgCadence' };
  return null;
}

/** 4.16.1: the average heart rate in a row's second line, for every kind of activity: "142", or null without one. */
export function rowHeartRate(record) {
  const bpm = record?.summary?.avgHr;
  return isNum(bpm) && bpm > 0 ? fmtInt(bpm) : null;
}

/**
 * Zone-mix strip (UX §10.5): power-zone seconds, else heart-rate-zone seconds, in zone order; segments under 1 % of
 * the ride dropped; moving time without zone data last ('none'). label = "Mostly zone 2 and zone 3" by the insight's
 * dominant-zone rule. Null when the ride has neither.
 * @param {object} summary
 * @returns {{ kind: 'power'|'hr', segments: { zone: string, sec: number }[], label: string } | null}
 */
export function zmixModel(summary) {
  const s = summary ?? {};
  const usable = (secs) => (Array.isArray(secs) && secs.some((v) => isNum(v) && v > 0) ? secs : null);
  const power = usable(s.powerZoneSecs);
  const secs = power ?? usable(s.hrZoneSecs);
  if (!secs) return null;
  const prefix = power ? 'p' : 'h';
  const vals = secs.map((v) => (isNum(v) && v > 0 ? v : 0));
  const zoned = vals.reduce((a, v) => a + v, 0);
  const total = Math.max(zoned, isNum(s.movingSec) ? s.movingSec : 0);
  const segments = vals.map((sec, i) => ({ zone: `${prefix}${i + 1}`, sec }))
    .filter((x) => x.sec > 0 && x.sec >= total * 0.01);
  if (total - zoned >= total * 0.01 && total - zoned > 0) segments.push({ zone: 'none', sec: total - zoned });
  // metrics.insights() applies the summary sentence's rule (zones ≥ 10 %, one zone at ≥ 70 %) to any zone seconds
  const zones = insights({ powerZoneSecs: vals, avgPower: 0 }, { ftp: 1 }).zones ?? [];
  let label = '';
  if (zones.length >= 2) label = t('zmix.aria', { a: zones[0], b: zones[1] });
  else if (zones.length === 1) label = t('zmix.aria1', { a: zones[0] });
  return { kind: power ? 'power' : 'hr', segments, label };
}

/**
 * format.fmtMinutes() split for `.stat__unit` spans: 40500 s → [{ value: '11', unit: 'h' }, { value: '15', unit: 'min' }].
 * @param {number|null} sec
 * @returns {{ value: string, unit: string }[]}
 */
export function durationParts(sec) {
  const text = fmtMinutes(sec);
  if (text === DASH) return [{ value: DASH, unit: '' }];
  const tokens = text.split(' ');
  const parts = [];
  for (let i = 0; i < tokens.length; i += 2) parts.push({ value: tokens[i], unit: tokens[i + 1] ?? '' });
  return parts;
}

/**
 * Distance for compact cells (month stats, week totals, Progress totals): 1 decimal below 100, whole units above.
 * @param {number|null} m metres
 * @param {'metric'|'imperial'} [units]
 * @returns {{ value: string, unit: string }}
 */
export function shortDistance(m, units = 'metric') {
  const d = distance(m, units, { decimals: 1 });
  if (d.value === DASH) return d;
  return Math.abs(Number(d.value.replace(',', '.'))) >= 100 ? distance(m, units, { decimals: 0 }) : d;
}

/** "32.5 km" / "--". */
function distanceText(m, units, compact = false) {
  const d = compact ? shortDistance(m, units) : distance(m, units);
  return d.value === DASH ? DASH : `${d.value} ${d.unit}`;
}

/**
 * Week goal-bar label of a History week group: "162 of 200 min this week" for the current week only, the
 * period-neutral "167 of 200 min" for every other week (stats-7).
 * @param {{ minutes: number, goal: number }} w weekSummary()
 * @param {string|null} titleKey weekTitleKey()
 * @returns {string}
 */
export function weekGoalLabel(w, titleKey) {
  return t(titleKey === 'hist.week.this' ? 'week.compact' : 'hist.week.goalAria', { value: w?.minutes, goal: w?.goal });
}

const monthNameFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const weekdayFmt = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'short' });
let letterCache = null;
const dayLetters = () => (letterCache ??= weekdayLetters());
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const round3 = (v) => Math.round(v * 1000) / 1000;

// ---- files (exports and backup) -------------------------------------------------------------------------

/** Save text as a file through a temporary download link. */
/** 3.2 (E12): an icon in its family's colour (css/workouts.css [data-fam]). */
function famOf(el, fam) {
  if (fam && el?.dataset) el.dataset.fam = fam;
  return el;
}

function download({ text, name, type }) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Web Share with one file: 'shared' | 'cancelled' | 'unsupported' | 'blocked' | 'failed'. 'blocked' = the tap's user
 * activation has run out (a large backup took seconds to build): share() needs a fresh tap.
 */
async function shareFile({ text, name, type }, title) {
  const nav = globalThis.navigator;
  if (typeof File !== 'function' || typeof nav?.share !== 'function') return 'unsupported';
  const file = new File([text], name, { type });
  if (!nav.canShare?.({ files: [file] })) return 'unsupported';
  if (nav.userActivation && nav.userActivation.isActive === false) return 'blocked';
  try {
    await nav.share({ files: [file], title: title ?? name });
    return 'shared';
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled';
    return err?.name === 'NotAllowedError' ? 'blocked' : 'failed';
  }
}

/**
 * 2.0 (D33): the library a restore brings (importBackup returns it and never writes it) — db.restoredLibrary()
 * decides with this phone's: Merge adds the file's items, Replace takes the file's; null (no library in the file, or
 * either side saved by a newer Momentum) leaves the phone's exactly as stored, never written back. One
 * implementation with Settings › Restore: db.writeRestoredLibrary.
 * @param {object} ctx app context (ctx.library)
 * @param {unknown} incoming importBackup()'s `library`
 * @param {'merge'|'replace'} mode
 * @returns {Promise<boolean>} whether a library was written
 */
export async function restoreLibrary(ctx, incoming, mode) {
  return (await writeRestoredLibrary(ctx?.library, incoming, mode)) !== null;
}

/** Resolve after the next frame (or 60 ms without frames), so a busy state paints before a long synchronous job. */
function nextPaint() {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 60);
    globalThis.requestAnimationFrame?.(() => setTimeout(() => {
      clearTimeout(timer);
      resolve();
    }, 0));
  });
}

// ---- the view -----------------------------------------------------------------------------------------------

const memory = { monthMs: null, chunks: 0, at: 0 };

class HistoryView {
  constructor(root, ctx, params = {}) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    this.rides = [];             // every record (2.0: rides and workouts); `list` is what the filter shows
    this.list = [];
    this.wantType = typeof params?.query?.type === 'string' ? params.query.type : 'all';
    this.type = 'all';
    this.error = null;
    this.loaded = false;
    this.offs = [];
    this.listOffs = [];
    this.closers = new Set();
    this.timers = new Set();
    this.io = null;
    this.chunks = [];
    this.shown = 0;
    this.picker = null;
    this.offTop = null;   // 3.0: the Progress cards at the top (./progress.js)
    this.recap = createHubCards(ctx, { place: 'progress' });   // 3.5 (D51): last week's recap, at the top
    this.healthWeek = createHealthWeek(ctx);   // 4.0 (D61): the trackers' week, hidden until something is logged
    const fresh = Date.now() - memory.at < MEMORY_MS;
    this.thisMonth = monthStart(Date.now());   // 4.16.1: the running one, as last drawn
    this.monthMs = fresh && isNum(memory.monthMs) ? memory.monthMs : this.thisMonth;
    this.wantChunks = fresh ? Math.max(2, memory.chunks) : 2;
    this.build();
    const ev = ctx.events;
    if (ev?.on) {
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
      this.offs.push(ev.on('settings', () => { if (this.loaded) this.render(); }));
      this.offs.push(ev.on('day', () => this.newDay()));
    }
    const place = () => this.placeMore();   // 4.17.0: a tablet turned, a window made wider
    globalThis.addEventListener?.('resize', place);
    this.offs.push(() => globalThis.removeEventListener?.('resize', place));
    this.load(true);
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  build() {
    const { h } = this;
    this.menuBtn = h('button', {
      class: 'icon-btn', type: 'button', 'aria-haspopup': 'dialog',
      'aria-label': t('wt.menu'), onClick: () => this.openMenu(),   // 4.19.0 (D84): "More", its menu also adds an activity
    }, this.icon('more'));
    this.body = h('div', { class: 'page__body prog' });   // 4.13 (D77): .prog, .prog-weeks: two columns on a tablet
    // 3.0 (D46): the Progress tab — its title is Progress, its menu still backs up and restores
    // 4.15 (D79): beside the Friends tab, Progress is a page of Today: back · title · its buttons
    const head = friendsTab(this.ctx.settings)
      ? h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title', tabindex: '-1' }, t('prog.title')), barActions(this.ctx, this.menuBtn))
      : h('header', { class: 'page__head' }, h('h1', { class: 'page__title', tabindex: '-1' }, t('prog.title')),
        h('div', { class: 'page__actions' }, this.menuBtn, searchButton(this.ctx), tourButton(this.ctx), settingsButton(this.ctx)));   // 4.0 (D61): the gear; 4.6 (D69)
    this.page = h('div', { class: 'page' }, head, this.body);
    this.ctx.dom.clear(this.root);
    this.root.append(this.page);
  }

  async load(first = false) {
    let rides;
    try {
      rides = await this.ctx.db.rides.list();
      this.error = null;
    } catch (err) {
      console.warn('[history]', err);
      rides = [];
      this.error = err;
    }
    if (!this.alive) return;
    this.rides = Array.isArray(rides) ? rides.filter((r) => r && isNum(r.startedAt)) : [];
    this.type = historyType(this.wantType, this.rides);
    this.list = filterByType(this.rides, this.type);
    this.loaded = true;
    this.recap?.update(this.rides);
    this.healthWeek?.update(this.rides);
    if (first) await this.recap?.ready;   // 4.17.0: the recap is drawn with the page, not into it
    if (!this.alive) return;
    this.render();
  }

  /** 4.16.1: a new day while the page is open: the month card goes on with it, unless the rider looks at another month. */
  newDay() {
    const month = monthStart(Date.now());
    if (this.monthMs === this.thisMonth) this.monthMs = month;
    this.thisMonth = month;
    if (this.loaded) this.render();
  }

  // ---- rendering --------------------------------------------------------------------------------------------

  render() {
    const top = this.page.scrollTop;
    const want = Math.max(this.wantChunks, this.shown, 1);   // a re-render keeps the months already shown
    this.teardownList();
    this.ctx.dom.clear(this.body);
    if (this.error) {
      this.body.append(this.emptyState(t('err.idb'), false));
      return;
    }
    // 3.5 (D51): last week's recap (an empty slot takes no room); 3.0: Progress's top cards
    this.body.append(this.recap.cards, this.topCards());
    // 4.0 (D61): the week's health, and the links to the stats
    this.more = this.h('div', { class: 'stack prog-side' }, this.healthWeek.el, this.statsRow());
    if (!this.rides.length) {
      this.body.append(this.more, this.emptyState(t('hist.empty.body'), true));
      return;
    }
    const chips = this.typeChips();
    if (chips) this.body.append(chips);   // 4.17.0: right above what they filter
    const oldest = Math.min(...this.list.map((r) => r.startedAt));
    this.monthMs = Math.min(monthStart(Date.now()), Math.max(monthStart(oldest), this.monthMs));
    this.monthEl = this.monthCard();
    this.body.append(this.monthEl);
    if (this.list.every(isDemoRide)) {
      this.body.append(this.h('p', { class: 'dq' }, this.icon('info'), t('hist.demoOnly')));
    }
    this.listEl = this.h('div', { class: 'stack prog-weeks' });
    this.sentinel = this.h('div', { class: 'prog-more', 'aria-hidden': 'true' });
    this.body.append(this.listEl, this.sentinel);
    this.chunks = chunkByMonth(groupByWeek(this.list));
    this.shown = 0;
    this.showMore(want);
    this.placeMore();
    this.wireList();
    this.page.scrollTop = top;
  }

  /**
   * 4.17.0: the health week and the stats links: after the list's first weeks, or under the calendar where the stylesheet
   * gives the page two columns and the list one of its own (css/tablet.css, which alone knows when).
   */
  placeMore() {
    const { listEl, more } = this;
    if (!listEl || !more) return;
    const columns = globalThis.getComputedStyle?.(this.body).display === 'grid';
    if (more.parentNode === (columns ? this.body : listEl)) return;   // nothing to move: a focus inside stays
    if (columns) listEl.before(more);
    else if (listEl.children.length > WEEKS_FIRST) listEl.children[WEEKS_FIRST].before(more);
    else listEl.append(more);
  }

  /**
   * 2.0: All · Rides · Workouts (`?type=`), only once the history holds both kinds; the route keeps the choice. 3.0:
   * All · Bike (4.0.1: Machines) · Outside · Workouts, the kinds it holds, once it holds two of them.
   */
  typeChips() {
    const kinds = kindsPresent(this.rides);
    if (!kinds.both) return null;
    const { h } = this;
    const pick = (type) => {
      if (type === this.type) return;
      this.ctx.router.go(type === 'all' ? '#/progress' : `#/progress?type=${type}`, { replace: true });
    };
    return h('div', { class: 'chips hist-types', role: 'group', 'aria-label': t('hist.type.aria') },
      HISTORY_TYPES.filter((type) => type === 'all' || kinds[type]).map((type) => h('button', { class: 'chip',
        type: 'button', dataset: { type }, aria: { pressed: String(type === this.type) }, onClick: () => pick(type) },
      // 4.0.1 (D63): the rides' chip is the category's name ("Bike" while the bike is the only machine)
      type === 'rides' ? (kinds.machines ? t('mach.title') : machinesTitle(this.ctx.settings)) : t(`hist.type.${type}`))));
  }

  /** 3.0 (D46): the top of the 2.x Progress page in a slot; 4.17.0: the week in one line, the heart's sentence. */
  topCards() {
    try { this.offTop?.(); } catch { /* gone */ }
    this.offTop = null;
    const el = this.h('div', { class: 'prog-top' });
    try {
      this.offTop = mountProgressCards(el, this.ctx, { records: this.rides });
    } catch (err) {
      console.error('[progress] top cards', err);
    }
    return el;
  }

  /** 3.0 (D46): the links to the detailed stats, the badges and the year; 3.5.1 (G1): a grid of icons, one word each
   * (each button named in full). */
  statsRow() {
    const { h } = this;
    return h('section', { class: 'prog-stats', 'aria-labelledby': 'prog-stats-title' },
      h('h2', { class: 'overline', id: 'prog-stats-title' }, t('stats.more')),
      h('div', { class: 'prog-grid' }, statLinks(this.rides).map((l) => h('button', { class: 'prog-grid__item',
        type: 'button', 'aria-label': t(l.label), dataset: { fk: `stats-${l.id}`, fam: l.id === 'strength' ? 'body' : null },
        onClick: () => this.ctx.router.go(l.href) },
      this.icon(l.icon, 'prog-grid__ic'), h('span', { class: 'prog-grid__label', 'aria-hidden': 'true' }, t(l.short))))));
  }

  emptyState(body, actions) {
    const { h } = this;
    return h('div', { class: 'empty' },
      h('div', { class: 'empty__art' }, this.icon('history', 'ic--lg')),
      h('h2', { class: 'empty__title' }, t('hist.empty.title')),
      h('p', { class: 'empty__body' }, body),
      actions && h('div', { class: 'empty__actions' },
        // 4.0.1 (D63): Train, where every kind starts (until then "Start a ride" and "Try a demo ride")
        h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'empty-train' },
          onClick: () => this.ctx.router.go('#/workouts') }, t('hist.empty.start')),
        // 4.19.0 (D84): or what was done without the app
        h('button', { class: 'btn btn--xl', type: 'button', dataset: { fk: 'empty-hand' },
          onClick: () => this.openHand() }, this.icon('plus'), t('hand.add'))));
  }

  /**
   * 4.19.0 (D84, UX §7.92): the sheet of an activity added by hand — a new one (`day`: for that day of the calendar),
   * or `entry` to change. Its Delete is this page's own.
   */
  openHand({ entry = null, day = null } = {}) {
    openHandSheet(this.ctx, { entry, day, records: this.rides, openSheet: (content, opts) => this.sheet(content, opts),
      remove: (ride) => this.deleteRide(ride) }).catch((err) => this.fail(err));
  }

  monthCard() {
    const { h } = this;
    const units = this.ctx.settings?.units;
    const m0 = this.monthMs;
    const prev = monthStart(m0, -1);
    const next = monthStart(m0, 1);
    const now = Date.now();
    const cur = rideTotals(this.list, { from: m0, to: next });
    const trend = monthCompare(this.list, m0, now);   // 4.16.1: the running month against the same days
    const oldest = Math.min(...this.list.map((r) => r.startedAt));
    const canPrev = prev >= monthStart(oldest);
    const canNext = next <= monthStart(now);
    const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat__val' }, value),
      h('div', { class: 'stat__label' }, label));
    const time = durationParts(cur.seconds).flatMap((p, i) => [i ? ' ' : null, p.value,
      p.unit && h('span', { class: 'stat__unit' }, p.unit)]);
    const dist = shortDistance(cur.distanceAll, units);
    // 2.0: the cells follow the filter (ACTIVITIES · TIME · KM · KCAL, RIDES …, WORKOUTS · TIME · REPS · KCAL)
    const kinds = kindsPresent(this.rides);
    const cells = monthCells(cur, this.type, { mixed: kinds.workouts || kinds.outdoor || kinds.machines,
      rides: kinds.rides || kinds.outdoor, machines: kinds.machines, hand: listsByHand(this.list, m0, next) });
    const third = cells.third === 'reps' ? stat(cells.reps, t('hist.month.reps')) : stat(dist.value, t(`unit.${dist.unit}`));
    const navBtn = (dir, ok, target, ic) => h('button', {
      class: 'icon-btn', type: 'button', disabled: !ok, dataset: { dir },
      'aria-label': t(`hist.month.${dir}`, { month: monthLabel(target, DATE_LOCALE) }),
      onClick: () => this.setMonth(target, dir),
    }, this.icon(ic));
    return h('section', { class: 'month card' },
      h('header', { class: 'month__head' },
        h('h2', { class: 'month__title' }, this.icon('calendar'), monthLabel(m0, DATE_LOCALE)),
        h('div', { class: 'month__nav' }, navBtn('prev', canPrev, prev, 'chevron-left'),
          navBtn('next', canNext, next, 'chevron-right'))),
      h('div', { class: 'month__stats' },
        stat(cells.count.value, cells.count.label),
        stat(time, t('hist.month.time')),
        third,
        stat(fmtInt(cur.kcal), t('hist.month.kcal'))),
      trend && h('p', { class: 'month__trend' }, this.icon(trend.dir === 'up' ? 'arrow-up' : 'arrow-down'),
        t(trend.key, { pct: trend.pct, month: monthNameFmt.format(prev) })),
      this.calendar(m0, now),
      // 3.2 (E12): the disc (a ride or outside) and the square (a workout), once the month can hold both
      this.type === 'all' && ((k) => (k.rides || k.outdoor) && k.workouts)(kindsPresent(this.rides)) && this.legend());
  }

  /** 2.0: the two drawn marks and their words (shape and word, never colour alone; UX §5.5). */
  legend() {
    const { h } = this;
    return h('p', { class: 'cal-legend', 'aria-hidden': 'true' },
      h('span', { class: 'cal-legend__item cal-legend__item--ride' }, t('hist.legend.ride')),
      h('span', { class: 'cal-legend__item cal-legend__item--workout' }, t('hist.legend.workout')));
  }

  calendar(m0, now) {
    const { h } = this;
    const letters = dayLetters();
    const cells = calendarCells(m0, this.list, now);
    return h('div', { class: 'cal' },
      letters.map((l) => h('span', { class: 'cal__dow', 'aria-hidden': 'true' }, l)),
      cells.map((c) => {
        if (c.out) return h('span', { class: 'cal__day is-out', 'aria-hidden': 'true' });
        const cls = ['cal__day', c.ride && 'has-ride', c.cardio && 'has-cardio', c.workout && 'has-workout', c.demo && 'has-demo',
          c.today && 'is-today', c.future && 'is-future'];
        if (addsByHand(c, this.type, now)) {   // 4.19.0 (D84): an empty day adds an activity for that day
          return h('button', { class: cls, type: 'button', 'aria-label': t('hand.day', { day: dayLabel(c.ms, now) }),
            dataset: { add: c.key, fk: `hand-day-${c.key}` }, onClick: () => this.openHand({ day: c.ms }) }, String(c.day));
        }
        if (!c.rideIds.length) return h('span', { class: cls, 'aria-hidden': 'true' }, String(c.day));
        const label = [dayLabel(c.ms, now), c.rides > 0 && t('unit.rides', { n: c.rides }),
          c.workouts > 0 && t('hist.count.workouts', { n: c.workouts }),
          c.others > 0 && t('hist.count.activities', { n: c.others }), c.demo && t('hist.demo')]
          .filter(Boolean).join(' · ');
        return h('button', { class: cls, type: 'button', 'aria-label': label, dataset: { day: c.key },
          onClick: () => this.onDay(c) }, String(c.day));
      }));
  }

  setMonth(ms, dir) {
    const hadFocus = this.monthEl.contains(document.activeElement);
    this.monthMs = monthStart(ms);
    const el = this.monthCard();
    this.monthEl.replaceWith(el);
    this.monthEl = el;
    if (!hadFocus) return;   // keep keyboard focus on the arrow (or the other one at the end of the range)
    const same = el.querySelector(`.month__nav [data-dir="${dir}"]:not([disabled])`);
    (same ?? el.querySelector('.month__nav .icon-btn:not([disabled])'))?.focus({ preventScroll: true });
  }

  showMore(n) {
    const end = Math.min(this.chunks.length, this.shown + Math.max(0, n));
    const weekly = this.ctx.settings?.goals?.weeklyMinutes;
    const now = Date.now();
    for (let i = this.shown; i < end; i += 1) {
      for (const g of this.chunks[i].groups) {
        try {
          this.listEl.append(this.weekGroup(g, weekly, now));
        } catch (err) {
          console.error('[history] week skipped', g.monday, err);   // one unreadable ride never empties the list
        }
      }
    }
    this.shown = end;
    if (this.shown >= this.chunks.length) {
      this.io?.disconnect();
      this.io = null;
    }
  }

  weekGroup(g, weekly, now) {
    const { h } = this;
    const units = this.ctx.settings?.units;
    // the goal bar reads the whole week, whatever the filter (2.0: rides and workouts count toward it)
    const all = this.type === 'all' ? null
      : this.rides.filter((r) => r.startedAt >= g.monday && r.startedAt < addDays(g.monday, 7));
    const w = weekSummary(g.rides, g.monday, weekly, now, { goalRecords: all });
    const titleKey = weekTitleKey(g.monday, now);
    const range = weekRangeLabel(g.monday, DATE_LOCALE);
    const counted = w.rides > 0 || w.activities > 0;
    const letters = dayLetters();
    const head = h('header', { class: 'wk__head' },
      h('h2', { class: 'wk__title' },
        titleKey ? [t(titleKey), h('span', { class: 'wk__range' }, range)] : range,
        w.met && h('span', { class: 'badge badge--goal' }, t('hist.goal'))),
      counted && h('span', { class: 'wk__totals' }, weekTotalsText(w, units)));
    // 3.5.1 (G1): this week's bars went — the calendar right above shows this week's days (past weeks keep theirs)
    const bars = counted && titleKey !== 'hist.week.this' && h('div', { class: 'wkbars', 'aria-hidden': 'true' }, w.days.map((d, i) => h('div', {
      class: ['wkbars__col', d.today && 'is-today', d.future && 'is-future'],
    }, h('i', { class: 'wkbars__bar', style: { '--h': round3(d.h) } }), h('span', null, letters[i]))));
    const goal = counted && h('div', { class: 'wk__goal', style: { '--p': round3(w.share) }, role: 'img',
      'aria-label': weekGoalLabel(w, titleKey) });
    return h('section', { class: 'wk', dataset: { week: String(g.monday) } }, head, bars, goal,
      groupSessions(g.rides).map((r) => (r?.records ? this.sessionGroup(r)
        : isRide(r) ? this.rideRow(r) : this.workoutRow(r))));
  }

  /** 2.4.2 (UX §7.47): a session's parts as one entry — "SESSION · Ride 30 + Core", "18:12 · 42:10 · 2 parts"; 3.4
   * (UX §7.63) its Share: what you did, or the session itself. */
  sessionGroup(g) {
    const { h } = this;
    const first = g.records[0];
    const share = () => import('../share.js').then((m) => m.openSessionShareMenu(this.ctx, g.records)).catch((err) => {
      console.warn('[session] share not loaded', err);
      this.ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    });
    const sec = g.records.reduce((s, r) => s + (isNum(r.summary?.movingSec) ? r.summary.movingSec : 0), 0);
    return h('section', { class: 'card combo-group', dataset: { combo: g.combo.id } },
      h('header', { class: 'combo-group__head' },
        h('span', { class: 'overline' }, t('combo.title')),
        h('span', { class: 'combo-group__name' }, g.combo.name || t('combo.untitled')),
        h('span', { class: 'combo-group__meta' }, t('combo.hist.meta', { clock: keepTogether(fmtClock(first.startedAt)),
          time: fmtDuration(sec), n: g.records.length })),
        h('button', { class: 'icon-btn combo-group__share', type: 'button', 'aria-haspopup': 'dialog',
          'aria-label': t('combo.shareAria', { name: g.combo.name || t('combo.untitled') }), dataset: { fk: 'combo-group-share' },
          onClick: share }, this.icon('share'))),
      g.records.map((r) => (isRide(r) ? this.rideRow(r) : this.workoutRow(r))));
  }

  /** 4.16.1: a row's name and marks: PR and the goal as icons with their words for screen readers, DEMO as a word. */
  rowName(icon, name, badges) {
    const { h } = this;
    return h('span', { class: 'ride-row__name' }, icon, h('span', { class: 'ride-row__title' }, name), badges.map((b) => {
      const [cls, key, ic] = BADGE[b];
      return ic ? h('span', { class: ['badge', 'badge--ic', cls], role: 'img', 'aria-label': t(key) }, this.icon(ic))
        : h('span', { class: ['badge', cls] }, t(key));
    }));
  }

  /** 4.16.1: a row's second line, with a heart and the average heart rate when there is one; a number keeps its word. */
  rowMeta(text, record) {
    const { h } = this;
    const bpm = rowHeartRate(record);
    return h('span', { class: 'ride-row__meta' }, text.replace(/(\d) (?=\p{L})/gu, '$1\u00a0'), bpm && ['\u00a0· ',
      h('span', { class: 'ride-row__hr', role: 'img', 'aria-label': t('sp.sr.hr', { bpm }) }, this.icon('heart'), bpm)]);
  }

  /** 2.0: a workout's row (`.ride-row--strength`): the dumbbell, name and badges, "21:40 · 24:10 · 6 exercises". */
  workoutRow(record) {
    const { h } = this;
    const m = workoutRowModel(record, this.ctx.settings?.units);
    const date = new Date(record.startedAt);
    return h('a', { class: ['card', 'ride-row', 'ride-row--strength', !m.strength && 'ride-row--other', !m.kpi && 'ride-row--wide'],
      href: `#/ride/${encodeURIComponent(record.id)}`, dataset: { id: record.id } },
    h('span', { class: 'u-sr' }, `${m.kind}, `),
    h('span', { class: 'ride-row__date' }, h('span', { class: 'ride-row__dow' }, weekdayFmt.format(date)),
      h('span', { class: 'ride-row__dom' }, String(date.getDate()))),
    h('span', { class: 'ride-row__main' },
      this.rowName(famOf(this.icon(m.icon ?? (m.strength ? 'dumbbell' : 'clock'), 'ride-row__kind'), m.fam), m.name, m.badges),
      this.rowMeta(m.meta, record)),
    m.kpi && h('span', { class: 'ride-row__kpi' },
      h('span', { class: 'ride-row__kpi-main' }, m.kpi),
      m.sub && h('span', { class: 'ride-row__kpi-sub' }, m.sub)));
  }

  rideRow(ride) {
    const { h } = this;
    const s = ride.summary ?? {};
    const units = this.ctx.settings?.units;
    const kpi = rideKpi(ride);
    const mix = zmixModel(s);
    const date = new Date(ride.startedAt);
    return h('a', { class: ['card', 'ride-row', !kpi && 'ride-row--wide'], href: `#/ride/${encodeURIComponent(ride.id)}`, dataset: { id: ride.id } },
      h('span', { class: 'ride-row__date' }, h('span', { class: 'ride-row__dow' }, weekdayFmt.format(date)),
        h('span', { class: 'ride-row__dom' }, String(date.getDate()))),
      h('span', { class: 'ride-row__main' },
        this.rowName(famOf(this.icon('bike', 'ride-row__kind'), 'cardio'), displayName(ride), rideBadges(ride)),   // 3.2 (E12)
        // non-breaking spaces inside each part: a narrow row wraps the line at the " · " only, never "13.35 / km"
        this.rowMeta(t('hist.row.meta', {
          clock: keepTogether(fmtClock(ride.startedAt)), time: fmtDuration(s.movingSec),
          distance: keepTogether(distanceText(s.distanceM, units)),
        }), ride)),
      kpi && h('span', { class: 'ride-row__kpi' },
        h('span', { class: 'ride-row__kpi-main' }, `${kpi.value} ${kpi.unit}`),
        isNum(s.kcal) && h('span', { class: 'ride-row__kpi-sub' }, `${fmtInt(s.kcal)} ${t('unit.kcal')}`)),
      mix && h('span', { class: 'zmix', ...(mix.label ? { role: 'img', 'aria-label': mix.label } : { 'aria-hidden': 'true' }) },
        mix.segments.map((seg) => h('i', { class: 'zmix__seg', dataset: { zone: seg.zone }, style: { '--h': seg.sec } }))));
  }

  wireList() {
    const list = this.listEl;
    let pointer = 'touch';
    const onDown = (e) => { pointer = e.pointerType || 'touch'; };
    const onMenu = (e) => {
      const row = e.target.closest?.('.ride-row');
      if (!row || !list.contains(row)) return;
      e.preventDefault();
      if (pointer === 'mouse') this.openRowSheet(row.dataset.id);   // touch: the long-press opens it
    };
    list.addEventListener('pointerdown', onDown, true);
    list.addEventListener('contextmenu', onMenu);
    this.listOffs.push(
      () => list.removeEventListener('pointerdown', onDown, true),
      () => list.removeEventListener('contextmenu', onMenu),
      this.ctx.dom.longPress(list, { selector: '.ride-row', keyboard: false,
        onFire: (row) => this.openRowSheet(row.dataset.id) }),
    );
    if (this.shown < this.chunks.length && typeof IntersectionObserver === 'function') {
      this.io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) this.showMore(1);
      }, { root: this.page, rootMargin: '0px 0px 900px 0px' });
      this.io.observe(this.sentinel);
    }
  }

  teardownList() {
    for (const off of this.listOffs.splice(0)) {
      try { off(); } catch { /* already gone */ }
    }
    this.io?.disconnect();
    this.io = null;
  }

  // ---- calendar → list --------------------------------------------------------------------------------------

  onDay(cell) {
    if (cell.rideIds.length === 1) {
      this.focusRide(cell.rideIds[0]);
      return;
    }
    const { h } = this;
    const units = this.ctx.settings?.units;
    const rides = cell.rideIds.map((id) => this.rides.find((r) => r.id === id)).filter(Boolean)
      .sort((a, b) => a.startedAt - b.startedAt);
    let close = () => {};
    const list = h('div', { class: 'list' }, rides.map((r) => h('button', {
      class: 'list-row', type: 'button',
      onClick: () => { close(); this.later(() => this.focusRide(r.id), 250); },
    }, !isRide(r) && this.icon(workoutRowModel(r).icon ?? (isStrength(r) ? 'dumbbell' : 'clock'), 'list-row__ic'),
    h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, recordName(r)),
      h('span', { class: 'list-row__sub' }, isRide(r) ? t('hist.row.meta', {
        clock: fmtClock(r.startedAt), time: fmtDuration(r.summary?.movingSec), distance: distanceText(r.summary?.distanceM, units),
      }) : workoutRowModel(r, units).meta)),
    isDemo(r) && h('span', { class: 'badge badge--demo' }, t('hist.demo')),
    this.icon('chevron-right', 'list-row__chev'))));
    const title = rides.every((r) => isRide(r)) ? t('hist.dayRides', { day: dayLabel(cell.ms) })
      : t('hist.dayAll', { day: dayLabel(cell.ms) });
    close = this.sheet(list, { title, cls: 'sheet--menu' });
  }

  focusRide(id) {
    if (!this.alive || !this.listEl) return;
    const idx = this.chunks.findIndex((c) => c.groups.some((g) => g.rides.some((r) => r.id === id)));
    if (idx >= this.shown) this.showMore(idx + 1 - this.shown);
    const row = [...this.listEl.querySelectorAll('.ride-row')].find((el) => el.dataset.id === id);
    if (!row) return;
    const smooth = !reducedMotion();
    row.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    row.focus({ preventScroll: true });
    row.classList.add('is-highlight');
    this.later(() => row.classList.remove('is-highlight'), HIGHLIGHT_MS + (smooth ? SCROLL_SETTLE_MS : 0));
  }

  // ---- row actions ------------------------------------------------------------------------------------------

  openRowSheet(id) {
    const ride = this.rides.find((r) => r.id === id);
    if (!ride) return;
    const { h } = this;
    const ex = this.ctx.exporter;
    // 2.0: TCX and the ride CSV carry rides only (export.isRideExport; toTCX / toCSV refuse anything else)
    const exportable = typeof ex?.isRideExport === 'function' ? ex.isRideExport(ride) : isRide(ride);
    const files = { tcx: null, csv: null };
    const ready = !exportable ? Promise.resolve() : Promise.resolve(this.ctx.db.streams.get(id)).then((streams) => {
      files.tcx = { text: ex.toTCX(ride, streams), name: ex.rideFileName(ride, 'tcx'), type: ex.EXPORT_MIME.tcx };
      files.csv = { text: ex.toCSV(ride, streams), name: ex.rideFileName(ride, 'csv'), type: ex.EXPORT_MIME.csv };
    }).catch((err) => console.warn('[history] export', err));
    let close = () => {};
    const item = (ic, key, fn, danger = false) => h('button', {
      class: ['list-row', danger && 'list-row--danger'], type: 'button', onClick: () => { close(); fn(); },
    }, this.icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(key))));
    const session = sessionMenuItem(this.ctx, ride);   // 3.14 (D57, UX §7.71)
    const list = h('div', { class: 'list' },
      isHand(ride) && item('edit', 'hand.change', () => this.openHand({ entry: ride })),   // 4.19.0 (D84)
      item('edit', 'hist.row.sheet.rename', () => this.later(() => this.openRename(ride), 250)),
      session && h('button', { class: 'list-row', type: 'button', dataset: { fk: 'row-session' },
        onClick: () => { close(); this.later(session.run, 250); } },
      this.icon(session.icon, 'list-row__ic'), h('span', { class: 'list-row__main' },
        h('span', { class: 'list-row__title' }, session.label))),
      exportable && item('download', 'hist.row.sheet.tcx', () => this.exportFile(ride, files, ready, 'tcx')),
      exportable && item('share', 'hist.row.sheet.csv', () => this.exportFile(ride, files, ready, 'csv')),
      item('trash', 'hist.row.sheet.delete', () => this.deleteRide(ride), true));
    close = this.sheet(list, { title: recordName(ride), sub: dayLabel(ride.startedAt), cls: 'sheet--menu' });
  }

  async exportFile(ride, files, ready, kind) {
    if (!files[kind]) await ready;
    const f = files[kind];
    if (!f) {
      this.fail();
      return;
    }
    if (kind === 'csv') {
      const res = await shareFile(f, displayName(ride));   // Web Share takes .csv; .tcx always downloads
      if (res === 'shared' || res === 'cancelled') return;
    }
    download(f);
    this.ctx.ui.toast(t('export.saved'));
  }

  openRename(ride) {
    if (!this.alive) return;
    const { h } = this;
    const bike = isRide(ride);
    // 2.0: a workout's automatic name stays automatic (name null, PLAN §3.1)
    const auto = bike ? displayName({ startedAt: ride.startedAt, goal: ride.goal }) : recordName({ ...ride, name: null });
    const title = t(bike ? 'rename.title' : isStrength(ride) ? 'ssum.rename' : 'ssum.renameOther');
    const input = h('input', { class: 'input', type: 'text', maxlength: NAME_MAX, value: recordName(ride),
      placeholder: auto, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': title });
    const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.save'));
    const close = this.sheet(h('div', { class: 'field' }, input), { title, actions: save,
      initialFocus: input });
    const commit = async () => {
      const typed = cleanRideName(input.value, auto);
      close();
      if (typed === recordName(ride)) return;
      const name = !bike && typed === auto ? null : typed;
      try {
        const saved = await this.ctx.db.rides.update(ride.id, { name });
        this.ctx.events?.emit('ride-updated', { id: ride.id, ride: saved });
      } catch (err) {
        this.fail(err);
      }
    };
    save.addEventListener('click', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      }
    });
  }

  async deleteRide(ride) {
    const ctx = this.ctx;
    // 2.0: a workout's own words (an unknown kind's too)
    const copy = isRide(ride) ? ['sum.deleteConfirm', 'sum.delete', 'sum.deleted']
      : isStrength(ride) ? ['ssum.deleteConfirm', 'ssum.delete', 'ssum.deleted']
        : ['ssum.deleteOtherConfirm', 'ssum.deleteOther', 'ssum.deletedOther'];
    const ok = await ctx.ui.confirm({ title: t(copy[0]), okText: t(copy[1]), danger: true });
    if (!ok) return;
    let removed;
    try {
      removed = await ctx.db.rides.delete(ride.id);
    } catch (err) {
      this.fail(err);
      return;
    }
    if (!removed?.ride) removed = { ride, streams: null };
    ctx.events?.emit('ride-deleted', { id: ride.id, ride: removed.ride });
    ctx.ui.toast(t(copy[2]), {
      action: {
        label: t('common.undo'),
        onClick: async () => {
          try {
            await ctx.db.rides.put(removed.ride, removed.streams ?? null);
            ctx.events?.emit('ride-saved', { id: removed.ride.id, ride: removed.ride, restored: true });
          } catch {
            ctx.ui.toast(t('err.generic'), { kind: 'error' });
          }
        },
      },
    });
  }

  // ---- backup and restore -----------------------------------------------------------------------------------

  openMenu() {
    const { h } = this;
    let close = () => {};
    const item = (ic, key, fn) => h('button', { class: 'list-row', type: 'button', onClick: () => { close(); fn(); } },
      this.icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(key))));
    const last = this.ctx.settings?.data?.lastBackupAt;
    // The backup is built only when this row is tapped (a year of rides is tens of MB): the row shows a spinner
    // meanwhile, and the menu closes once the file is ready.
    const backupRow = h('button', { class: 'list-row', type: 'button', onClick: () => this.backup(backupRow, () => close()) },
      this.icon('download', 'list-row__ic'),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('hist.backup')),
        h('span', { class: 'list-row__sub' }, isNum(last) ? t('set.backup.last', { date: dayLabel(last) }) : t('set.backup.never'))));
    const add = item('plus', 'hand.add', () => this.openHand());   // 4.19.0 (D84): what was done without the app
    add.dataset.fk = 'hand-add';
    const list = h('div', { class: 'list' }, add, backupRow, item('upload', 'hist.restore', () => this.pickFile()));
    close = this.sheet(list, { label: t('hist.title'), cls: 'sheet--menu' });
  }

  async prepareBackup() {
    const ex = this.ctx.exporter;
    const obj = await this.ctx.db.exportBackup();
    const text = ex.toBackupText(obj);
    const now = Date.now();
    return {
      json: { text, name: ex.backupFileName(now, 'json'), type: ex.EXPORT_MIME.json },
      txt: { text, name: ex.backupFileName(now, 'txt'), type: ex.EXPORT_MIME.txt },
    };
  }

  /** "Back up all rides": build the file (row busy), close the menu, then share it or save it to Downloads. */
  async backup(row, closeMenu) {
    if (this.backingUp) return;
    this.backingUp = true;
    const busy = (on) => {
      row.classList.toggle('is-busy', on);
      row.setAttribute('aria-busy', String(on));
      const spin = row.querySelector(':scope > .spinner');
      if (on && !spin) row.append(this.h('span', { class: 'spinner', 'aria-hidden': 'true' }));
      else if (!on) spin?.remove();
    };
    busy(true);
    let files = null;
    try {
      await nextPaint();
      files = await this.prepareBackup();
    } catch (err) {
      this.fail(err);
    } finally {
      this.backingUp = false;
      busy(false);
      closeMenu();
    }
    if (files && this.alive) await this.deliverBackup(files);
  }

  /** Web Share the .txt; when the tap's activation ran out while building, a "Backup ready" sheet asks for a new tap. */
  async deliverBackup(files) {
    const res = await shareFile(files.txt, t('hist.backup'));
    if (res === 'cancelled') return;
    if (res === 'blocked') {
      this.openBackupReady(files);
      return;
    }
    if (res !== 'shared') this.saveBackupFile(files);
    this.backedUp();
  }

  openBackupReady(files) {
    if (!this.alive) return;
    const { h } = this;
    const share = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, this.icon('share'),
      t('backup.ready.share'));
    const save = h('button', { class: 'btn btn--ghost', type: 'button' }, this.icon('download'), t('backup.ready.download'));
    const close = this.sheet(h('p', { class: 'sheet__lead' }, t('backup.ready.body')),
      { title: t('backup.ready.title'), actions: [share, save] });
    share.addEventListener('click', async () => {
      close();
      const res = await shareFile(files.txt, t('hist.backup'));   // inside this tap: a fresh user activation
      if (res === 'cancelled') return;
      if (res !== 'shared') this.saveBackupFile(files);
      this.backedUp();
    });
    save.addEventListener('click', () => {
      close();
      this.saveBackupFile(files);
      this.backedUp();
    });
  }

  saveBackupFile(files) {
    download(files.json);
    this.ctx.ui.toast(t('backup.saved'));
  }

  backedUp() {
    Promise.resolve(this.ctx.saveSettings?.({ data: { lastBackupAt: Date.now() } }))
      .catch((err) => console.warn('[history] lastBackupAt', err));
  }

  pickFile() {
    this.picker?.remove();
    const input = this.h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true });
    const done = () => {
      input.remove();
      if (this.picker === input) this.picker = null;
    };
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      done();
      if (file) this.restoreFile(file);
    }, { once: true });
    input.addEventListener('cancel', done, { once: true });
    document.body.append(input);
    this.picker = input;
    input.click();
  }

  async restoreFile(file) {
    let backup;
    try {
      const text = await file.text();
      backup = (this.ctx.db.parseBackup ?? parseBackupText)(text);
    } catch (err) {
      if (err?.code !== 'not-a-backup') console.warn('[history] restore', err);
      this.ctx.ui.toast(t('restore.bad'), { kind: 'error' });
      return;
    }
    if (this.alive) this.openRestoreSheet(backup);
  }

  openRestoreSheet(backup) {
    const { h } = this;
    let mode = 'merge';
    const buttons = ['merge', 'replace'].map((m) => h('button', { class: 'seg__btn', type: 'button',
      'aria-pressed': String(m === mode), onClick: () => { mode = m; sync(); } }, t(`restore.${m}`)));
    const warn = h('p', { class: 'field__error', hidden: true }, this.icon('warning'),
      t(replaceWarnKey(backup, restoreReachesAccount(this.ctx))));
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('restore.go'));
    const sync = () => {
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(['merge', 'replace'][i] === mode)));
      warn.hidden = mode !== 'replace';
    };
    const close = this.sheet(h('div', { class: 'stack' }, h('p', null, backupHolds(backup)),   // 4.17.1
      h('div', { class: 'seg', role: 'group', 'aria-label': t('restore.title') }, buttons), warn),
    { title: t('restore.title'), actions: go });
    go.addEventListener('click', async () => {
      go.classList.add('is-busy');
      go.disabled = true;
      await this.restore(backup, mode);
      close();
    });
  }

  async restore(backup, mode) {
    const ctx = this.ctx;
    // what is on this phone before the import decides whether a Merge also brings the settings back (data-2)
    const withSettings = await settingsComeBack(ctx, mode);
    let res;
    try {
      if (mode === 'replace') await backupAllRides(ctx);   // 4.16.1: a file to go back to first; without it nothing is deleted
      res = await ctx.db.importBackup(backup, { mode });
    } catch (err) {
      ctx.ui.toast(t(err?.code === 'not-a-backup' ? 'restore.bad' : 'err.generic'), { kind: 'error' });
      return;
    }
    let patch = withSettings
      ? restoredSettings(ctx.settings, res.settings, res.exportedAt) : null;
    if (patch) {
      try {
        await ctx.saveSettings(patch);
      } catch (err) {
        console.warn('[history] restore settings', err);
        patch = null;
      }
    }
    await restoreLibrary(ctx, res.library, mode);
    await writeRestoredWeights(ctx.weights, res.weights, mode);   // D54: the weight log, written like the library
    await ctx.health?.restore?.(res.health, mode);   // 4.0 (D59): the health trackers' logs
    ctx.events?.emit('ride-updated', { all: true, restored: true, count: res.added });
    ctx.ui.toast(restoreToast(res, !!patch));
  }

  // ---- plumbing ---------------------------------------------------------------------------------------------

  sheet(content, opts) {
    let close = () => {};
    const onClose = opts.onClose;
    close = this.ctx.ui.sheet(content, {
      ...opts,
      onClose: (reason) => {
        this.closers.delete(close);
        onClose?.(reason);
      },
    });
    this.closers.add(close);
    return close;
  }

  later(fn, ms) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (this.alive) fn();
    }, ms);
    this.timers.add(id);
  }

  fail(err) {
    if (err) console.warn('[history]', err);
    this.ctx.ui.toast(t('err.generic'), { kind: 'error' });
  }

  destroy() {
    if (!this.alive) return;
    memory.monthMs = this.monthMs;
    memory.chunks = this.shown;
    memory.at = Date.now();
    this.alive = false;
    this.teardownList();
    try { this.offTop?.(); } catch { /* gone */ }
    this.offTop = null;
    this.recap?.destroy();
    this.healthWeek?.destroy();
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* already gone */ }
    }
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (const close of [...this.closers]) {
      try { close('close'); } catch { /* already closed */ }
    }
    this.closers.clear();
    this.picker?.remove();
    this.picker = null;
    this.page.remove();
  }
}

let active = null;

export default {
  id: 'history',
  /**
   * @param {HTMLElement} root view outlet
   * @param {object} ctx app context
   * @param {{ query?: { type?: string } }} [params] 2.0: `?type=` all | rides | workouts (3.0: | outdoor)
   */
  mount(root, ctx, params = {}) {
    active?.destroy();
    active = new HistoryView(root, ctx, params ?? {});
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
