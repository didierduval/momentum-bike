// Outdoor words and numbers shared by the live screen, the activity page and History (2.13.0, UX §7.53, D43):
// the automatic name ("Morning walk", typed names win), History's row (kind, "07:30 · 42:10 · 3.42 km", distance),
// pace ("7:05" per km or mile) and the sport icons.

import { t } from './strings.js';
import { distance, fmtClock, fmtDuration, fmtInt } from '../core/format.js';
import { sportOf } from '../outdoor/geo.js';

export const SPORT_ICON = Object.freeze({ walk: 'walk', run: 'run', ride: 'cycle' });
const DASH = '--';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function slot(h) {
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 14) return 'lunch';
  if (h >= 14 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

/**
 * Pace for display: "7:05" per km or mile; '--' without one (slower than 30 min a unit reads as stopped).
 * @param {number|null} sec seconds per unit
 */
export function paceText(sec) {
  return isNum(sec) && sec > 0 && sec < 1800 ? fmtDuration(Math.round(sec)) : DASH;
}

/** "/km" or "/mi". @param {'metric'|'imperial'} units */
export const paceUnit = (units) => (units === 'imperial' ? '/mi' : '/km');

/**
 * The name of an outdoor record: the typed one, else "Morning walk", "Evening run", "Lunch ride outside"…
 * @param {object} record
 */
export function outdoorName(record) {
  const typed = typeof record?.name === 'string' ? record.name.replace(/\s+/g, ' ').trim() : '';
  if (typed) return typed;
  // 3.1: a run that followed an outdoor workout is named after it
  const workout = typeof record?.outdoor?.workout?.name === 'string' ? record.outdoor.workout.name.trim() : '';
  if (workout) return workout;
  const sport = sportOf(record?.outdoor?.sport);
  const d = isNum(record?.startedAt) ? new Date(record.startedAt) : null;
  return t(`out.name.${sport}.${d && !Number.isNaN(d.getTime()) ? slot(d.getHours()) : 'any'}`);
}

/**
 * History's row for an outdoor record: kind ("Outdoor walk"), "07:30 · 42:10 · 3.42 km", the distance as KPI.
 * @param {object} record @param {'metric'|'imperial'} [units]
 */
export function outdoorRowModel(record, units = 'metric') {
  const s = record?.summary ?? {};
  const d = distance(s.distanceM, units);
  const dist = `${d.value} ${d.unit}`;
  const sport = sportOf(record?.outdoor?.sport);
  return {
    name: outdoorName(record),
    kind: t(`out.kind.${sport}`),
    meta: t('out.row.meta', { clock: fmtClock(record?.startedAt), time: fmtDuration(s.movingSec), distance: dist }),
    kpi: dist,
    sub: isNum(s.kcal) ? `${fmtInt(s.kcal)} ${t('unit.kcal')}` : null,
    icon: SPORT_ICON[sport],
  };
}
