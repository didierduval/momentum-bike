// Machine words and numbers shared by the Machines page, the activity page and History (stage 5, UX §7.69, D55):
// the type names and icons, the automatic name ("Morning treadmill", typed names win), History's row (kind,
// "07:30 · 32:10 · 5.12 km", the distance), a rower's distance in metres and its pace per 500 m ("2:05").

import { t } from './strings.js';
import { distance, fmtClock, fmtDuration, fmtInt } from '../core/format.js';

export const MACHINE_ICON = Object.freeze({ treadmill: 'treadmill', rower: 'rower', crosstrainer: 'elliptical' });
const TYPES = Object.freeze(Object.keys(MACHINE_ICON));
const DASH = '--';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** @returns {'treadmill'|'rower'|'crosstrainer'} a known type, else 'treadmill' */
export const machineTypeOf = (v) => (TYPES.includes(v) ? v : 'treadmill');

function slot(h) {
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 14) return 'lunch';
  if (h >= 14 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

/** A rower's pace per 500 m: "2:05"; '--' without one (slower than 10 min reads as stopped). */
export function pace500Text(sec) {
  return isNum(sec) && sec > 0 && sec < 600 ? fmtDuration(Math.round(sec)) : DASH;
}

/**
 * A machine's distance for display: a rower's in metres ("4,250 m", as every rowing machine shows it), the others'
 * in km or miles.
 * @param {number|null} m @param {string} type @param {'metric'|'imperial'} units
 * @returns {{ value: string, unit: string }}
 */
export function machineDistance(m, type, units = 'metric') {
  if (type === 'rower') return { value: isNum(m) ? fmtInt(Math.round(m)) : DASH, unit: 'm' };
  return distance(m, units);
}

/**
 * The name of a machine record: the typed one, else "Morning treadmill", "Evening row", "Cross-trainer"…
 * @param {object} record
 */
export function machineName(record) {
  const typed = typeof record?.name === 'string' ? record.name.replace(/\s+/g, ' ').trim() : '';
  if (typed) return typed;
  const type = machineTypeOf(record?.machine?.type);
  const d = isNum(record?.startedAt) ? new Date(record.startedAt) : null;
  return t(`mach.name.${type}.${d && !Number.isNaN(d.getTime()) ? slot(d.getHours()) : 'any'}`);
}

/**
 * History's row for a machine record: kind ("Treadmill"), "07:30 · 32:10 · 5.12 km", the distance as KPI.
 * @param {object} record @param {'metric'|'imperial'} [units]
 */
export function machineRowModel(record, units = 'metric') {
  const s = record?.summary ?? {};
  const type = machineTypeOf(record?.machine?.type);
  const d = machineDistance(s.distanceM, type, units);
  const dist = `${d.value} ${d.unit}`;
  return {
    name: machineName(record),
    kind: t(`mach.kind.${type}`),
    meta: t('out.row.meta', { clock: fmtClock(record?.startedAt), time: fmtDuration(s.movingSec), distance: dist }),
    kpi: dist,
    sub: isNum(s.kcal) ? `${fmtInt(s.kcal)} ${t('unit.kcal')}` : null,
    icon: MACHINE_ICON[type],
  };
}
