// The summary of js/core/ai-summary.js in words (4.0, docs/health/coach.md): short lines in the rider's language and
// units. The same lines are what "What I send" shows and what is sent, so the rider reads exactly what the AI reads.

import { t } from '../ui/strings.js';
import { DATE_LOCALE, distance, fmtDec, fmtInt, fmtPct, fmtSigned, kgToLb, weight } from '../core/format.js';
import { AI_PARTS } from '../core/ai-settings.js';
import { keyStart } from '../core/day.js';

const weekday = (key, style = 'short') => new Intl.DateTimeFormat(DATE_LOCALE, { weekday: style }).format(new Date(keyStart(key) + 43_200_000));
const dots = (list) => list.filter(Boolean).join(' · ');
const KIND = Object.freeze({ ride: 'act.bike', strength: 'act.strength', stretch: 'act.stretch', mobility: 'act.mobility', yoga: 'act.yoga', pilates: 'act.pilates',
  machine: 'act.machines', cardio: 'exc.area.cardio' });
/** 4.19.0 (D84): the word for what an activity added by hand was (activity.HAND_SPORTS), never "Cardio". */
const HAND = Object.freeze({ ride: 'out.sport.ride', walk: 'out.sport.walk', run: 'out.sport.run', swim: 'hand.sport.swim',
  football: 'hand.sport.football', strength: 'act.strength', other: 'str.kind.other' });

const g = (n) => `${fmtInt(n)} g`;
const ml = (n) => `${fmtInt(n)} ${t('unit.ml')}`;
const hours = (n) => `${fmtDec(n, Number.isInteger(n) ? 0 : 1)} ${t('unit.h')}`;

/** Energy and nutrients in a row ("1,820 kcal · protein 96 g · …"). */
const food = (n) => dots([`${fmtInt(n.kcal)} ${t('unit.kcal')}`, ...['protein', 'carbs', 'fat', 'fiber']
  .map((k) => n[k] !== null && t(`ai.sum.${k}`, { g: g(n[k]) }))]);

function workout(x, units) {
  const dist = x.distanceM ? distance(x.distanceM, units) : null;
  const what = x.hand ? HAND[x.hand] ?? HAND.other : x.sport ? `out.sport.${x.sport}` : KIND[x.kind] ?? 'ai.sum.other';
  const line = [t(what), `${fmtInt(x.min)} ${t('unit.min')}`,
    dist && `${dist.value} ${dist.unit}`, x.avgHr && `${fmtInt(x.avgHr)} ${t('unit.bpm')}`,
    x.sets !== null && t('ai.sum.sets', { n: x.sets }), x.areas.length > 0 && `(${x.areas.map((a) => t(`exc.area.${a}`)).join(', ')})`]
    .filter(Boolean).join(' ');
  return x.hand ? t('ai.sum.hand', { x: line }) : line;   // "Football 45 min (added by hand)"
}

const LINES = {
  about: (x, { units }) => [dots([x.age !== null && t('ai.sum.age', { n: x.age }), x.sex && t(`set.you.sex.${x.sex}`),
    x.heightCm !== null && (units === 'imperial' ? `${Math.floor(Math.round(x.heightCm / 2.54) / 12)} ft ${Math.round(x.heightCm / 2.54) % 12} in`
      : `${fmtInt(x.heightCm)} ${t('unit.cm')}`)])],
  goals: (x) => [dots([x.weeklyMin !== null && t('ai.sum.goalMin', { n: fmtInt(x.weeklyMin) }),
    x.strengthDays !== null && t('ai.sum.goalStrength', { n: x.strengthDays }), x.kcal !== null && t('ai.sum.goalKcal', { n: fmtInt(x.kcal) }),
    t('ai.sum.goalWater', { ml: ml(x.waterMl) }), x.fastH !== null && t('ai.sum.goalFast', { h: hours(x.fastH) })])],
  workouts: (x, { units }) => {
    const none = x.days.filter((d) => !d.items.length).map((d) => weekday(d.key));
    return [...x.days.filter((d) => d.items.length).map((d) => `${weekday(d.key)}: ${d.items.map((w) => workout(w, units)).join('; ')}`),
      none.length > 0 && t('ai.sum.noWorkout', { days: none.join(', ') }),
      ...x.weeks.map((w, i) => t('ai.sum.week', { when: t(`ai.sum.week.${i}`), min: fmtInt(w.min), n: w.count, s: w.strengthDays }))].filter(Boolean);
  },
  weight: (x, { units }) => {
    const kg = (v) => { const w = weight(v, units); return `${w.value} ${w.unit}`; };
    const change = (v, digits) => `${fmtSigned(units === 'imperial' ? kgToLb(v) : v, digits)} ${units === 'imperial' ? 'lb' : 'kg'}`;
    const inch = (cm) => (units === 'imperial' ? cm / 2.54 : cm);
    const len = (text) => `${text} ${units === 'imperial' ? t('wgt.unit.in') : t('unit.cm')}`;
    const over = (c, d) => (c ? ` (${t('ai.sum.inDays', { d, n: c.days })})` : '');
    const { waist, fat } = x;
    return [x.kg !== null && dots([kg(x.kg), x.daysAgo > 0 && t('ai.sum.daysAgo', { n: x.daysAgo }),
      x.perWeekKg !== null && t('ai.sum.pace', { d: change(x.perWeekKg, 2) }), x.goalKg !== null && t('ai.sum.goalKg', { d: kg(x.goalKg) })]),
    waist && dots([t('ai.sum.waist', { v: len(fmtDec(inch(waist.cm), 1)) }) + over(waist.change, waist.change && len(fmtSigned(inch(waist.change.cm), 1))),
      waist.daysAgo > 0 && t('ai.sum.measured', { n: waist.daysAgo }),
      fat && t('ai.sum.bodyFat', { pct: fmtPct(fat.pct / 100) }) + over(fat.change, fat.change && change(fat.change.kg, 1))])].filter(Boolean);
  },
  food: (x) => [x.today && dots([t('ai.sum.today', { x: food(x.today) }), x.goalKcal !== null && t('ai.sum.goalToday', { x: `${fmtInt(x.goalKcal)} ${t('unit.kcal')}` })]),
    x.avg && t('ai.sum.avg', { x: food(x.avg), n: x.days, of: x.of })].filter(Boolean),
  water: (x) => [x.todayMl !== null && dots([t('ai.sum.today', { x: ml(x.todayMl) }), x.goalMl !== null && t('ai.sum.goalToday', { x: ml(x.goalMl) })]),
    x.avgMl !== null && t('ai.sum.avg', { x: ml(x.avgMl), n: x.days, of: x.of }),
    x.days > 0 && t('ai.sum.met', { n: x.met })].filter(Boolean),
  fasting: (x) => [x.runningH !== null && t('ai.sum.fastNow', { h: hours(x.runningH), goal: hours(x.goalH) }),
    x.done > 0 && t('ai.sum.fasts', { n: x.done, h: hours(x.avgH), met: x.met })].filter(Boolean),
  supplements: (x) => [x.today?.due > 0 && t('ai.sum.today', { x: t('ai.sum.taken', { n: x.today.taken, of: x.today.due }) }),
    x.before.due > 0 && t('ai.sum.before', { x: t('ai.sum.taken', { n: x.before.taken, of: x.before.due }) })].filter(Boolean),
};

/**
 * The lines, part by part: { head, parts: [{ id, title, lines }] }, parts without anything left out.
 * @param {ReturnType<typeof import('../core/ai-summary.js').summarize>} s @param {{ units?: 'metric'|'imperial' }} [o]
 */
export function summaryLines(s, { units = 'metric' } = {}) {
  const head = s.review
    ? t('ai.sum.headWeek', { from: weekday(s.days[0], 'long'), to: weekday(s.days.at(-1), 'long') })
    : t('ai.sum.head', { day: weekday(s.todayKey, 'long'), h: s.hour });
  return { head, parts: AI_PARTS.filter((id) => s.parts[id]).map((id) => ({ id, title: t(`ai.part.${id}`), lines: LINES[id](s.parts[id], { units }) }))
    .filter((p) => p.lines.length) };
}

/** The text that is sent. @param {ReturnType<typeof summaryLines>} x */
export const summaryText = (x) => [x.head, ...x.parts.map((p) => (p.lines.length > 1
  ? `${p.title}:\n${p.lines.map((l) => `- ${l}`).join('\n')}` : `${p.title}: ${p.lines[0]}`))].join('\n');
