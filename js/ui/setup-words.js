// The setup's words (4.9, UX §7.81, §9.73): the name and the icon of every goal, kind of workout and piece of equipment, the
// names of the workouts and the plan it makes, and the texts of the weekly goal, the water and the food of a plan. The
// rules are in js/core/setup.js; here they only become sentences.

import { t } from './strings.js';
import { DATE_LOCALE, EN_DASH, fmtDate, fmtInt, fmtMinutes } from '../core/format.js';
import { fastPlan } from '../core/fasting.js';
import { WHO_MINUTES } from '../core/setup.js';
import { planName } from './fasting-sheets.js';
import { SUGGESTIONS } from './supplements-sheets.js';
import { reminderDays, reminderDaysText } from './reminders.js';
import { timeText } from './tracker-reminders.js';

export const GOAL_ICON = Object.freeze({ lose: 'weight', muscle: 'dumbbell', shape: 'heart', restart: 'refresh', endurance: 'route', move: 'walk', flex: 'stretch',
  gain: 'arrow-up' });
export const KIND_ICON = Object.freeze({ walk: 'walk', run: 'run', ride: 'cycle', bike: 'bike', strength: 'dumbbell', stretch: 'stretch', mobility: 'mobility', yoga: 'yoga', pilates: 'pilates',
  rest: 'moon' });
export const kindName = (kind) => t(`setup.kind.${kind}`);
/** Vitamins offered as chips: the most common ones of the Vitamins page. */
export const SETUP_SUPPS = Object.freeze(SUGGESTIONS.slice(0, 10).map((s) => s.id));
export const suppName = (id) => t(`supp.sug.${id}`);
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** The chip a supplement of the rider's list belongs to, or null. @param {string} name */
export const suppOf = (name) => SETUP_SUPPS.find((id) => fold(suppName(id)) === fold(name)) ?? null;

/** The name of a workout the setup makes (js/core/setup-week.js nameOf). @param {string} key @param {{ n?: number }} [p] */
export const workoutName = (key, p = {}) => t(`setup.wo.${key}`, p);
/** A day of the week's workout: its own name, a ready-made one's, or a plain ride on the bike. */
export const dayWorkout = (d) => d.name ?? (d.key ? t(d.key) : t('setup.wo.bikeRide', { n: Math.round(d.sec / 60) }));
/** "20 min". */
export const minutesText = (sec) => t('wt.min', { n: Math.max(1, Math.round(sec / 60)) });
const plain = (s) => s.replace(/\s/g, ' ');
/** A day's minutes beside its workout, unless its name says them already ("Walk, 20 min"). */
export const dayMinutes = (d) => (plain(dayWorkout(d)).includes(plain(minutesText(d.sec))) ? null : minutesText(d.sec));

/** "Monday". @param {string} code */
export const dayName = (code) => reminderDays(DATE_LOCALE).find((d) => d.code === code)?.long ?? code;
export { reminderDays, reminderDaysText, timeText };

/** "90 min a week · 2 strength days". @param {{ minutes: number, strengthDays: number }} g */
export const goalText = (g) => [t('wgt.perWeek', { value: t('wt.min', { n: fmtInt(g.minutes) }) }), g.strengthDays > 0 && t('set.sum.strengthDays', { n: g.strengthDays })].filter(Boolean).join(' · ');

/**
 * Why this weekly goal: what the week adds up to — a strength workout counts without its rests — and what is advised (WHO;
 * under 18 the 60 minutes a day of WHO and CDC).
 */
export function goalWhy(row, person) {
  if (row.planned === null) return t(`setup.row.goal.why.${person.minor ? 'young' : person.gentle ? 'gentle' : 'who'}`);
  const more = person.minor ? 'young' : row.planned >= WHO_MINUTES ? 'enough' : person.gentle ? 'gentle' : 'part';
  return `${t(row.rests ? 'setup.row.goal.why.rests' : 'setup.row.goal.why.sum')} ${t(`setup.row.goal.why.${more}`)}`;
}

/** A night: "8 h 30 of sleep", and what is advised at that age when it is short. @param {object|null} n nightOf() */
export function nightText(n) {
  if (!n) return '';
  const hours = n.from === null ? null : n.to === null ? t('setup.day.advised', { n: n.from }) : t('setup.day.advisedRange', { n: `${n.from}${EN_DASH}${n.to}` });
  return [t('setup.day.night', { time: fmtMinutes(n.min * 60) }), n.short && hours].filter(Boolean).join(' ');
}

/** A fasting plan: "16:8 · Eat from 12:00 to 20:00". @param {{ plan: string, eatUntil: string, ownHours?: number }} f */
export function fastText(f) {
  const p = fastPlan(f);
  return `${planName(p)} · ${t('fast.plan.eat', { from: timeText(p.from), until: timeText(p.until) })}`;
}

/** A goal weight's date: "8 Feb 2027". */
export const dateText = (ms) => fmtDate(ms, 'medium');

/** The equipment's names; a chair or a bench is one answer. */
export const gearName = (id) => t(['band', 'chair'].includes(id) ? `setup.gear.${id}` : id === 'none' ? 'wt.kit.nothing' : `equip.${id}`);
