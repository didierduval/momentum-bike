// Outdoor workouts in words (3.1, ARCHITECTURE §10 D47; UX §7.60, §9.54): a workout's name (a ready-made one's is a
// copy key), a step's effort by sport ("Walk", "Fast run", "Hard ride"), its length ("1 min", "500 m", "1.5 km"), its
// target ("Zone 3", "6:30 /km", "25 km/h"), the line of a list ("34 min · 18 steps") and what the voice says at each
// step ("Fast run, 1 minute, zone 4"). Shared by the start page, the editor, the live screen and the activity page.

import { t } from './strings.js';
import { decimal, fmtDuration, sayDistance, sayDuration } from '../core/format.js';
import { sportOf } from '../outdoor/geo.js';
import { outdoorWorkoutTotals } from '../core/outdoor-workouts.js';
import { paceText, paceUnit } from './outdoor-format.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MI = 1609.344;

/** A workout's name: yours as typed, a ready-made one's from its copy key. */
export function outdoorWorkoutName(w) {
  const n = typeof w?.name === 'string' ? w.name : '';
  return w?.source === 'library' && n.startsWith('ow.') ? t(n) : n;
}

/** "Walk", "Easy run", "Hard ride"… @param {string} sport @param {string} effort */
export function effortLabel(sport, effort) {
  return t(`ow.effort.${sportOf(sport)}.${effort}`);
}

/** A distance in the rider's units, short: "500 m", "1 km", "1.5 km", "0.62 mi". */
export function shortLength(m, units = 'metric') {
  if (!isNum(m)) return '';
  if (units === 'imperial') return t('ow.mi', { n: trim(m / MI, 2) });
  return m < 1000 ? t('ow.m', { n: Math.round(m) }) : t('ow.km', { n: trim(m / 1000, 2) });
}

function trim(v, d) {
  return decimal(String(Number(v.toFixed(d))));   // "1,5 km" in French and German
}

/** A step's length: "1 min", "1:30", "500 m". */
export function stepLength(step, units = 'metric') {
  if (isNum(step?.sec)) return step.sec % 60 === 0 ? t('ow.min', { n: step.sec / 60 }) : fmtDuration(step.sec);
  return shortLength(step?.m, units);
}

/** A pace kept per km, in the rider's units: "6:30 /km", "10:28 /mi". */
export function paceTarget(secKm, units = 'metric') {
  const per = units === 'imperial' ? secKm * (MI / 1000) : secKm;
  return `${paceText(per)} ${paceUnit(units)}`;
}

/** A speed kept in km/h, in the rider's units: "25 km/h", "15.5 mph". */
export function speedTarget(kmh, units = 'metric') {
  return units === 'imperial' ? t('ow.mph', { n: trim(kmh / 1.609344, 1) }) : t('ow.kmh', { n: trim(kmh, 1) });
}

/** A step's target, or '' without one: "Zone 3", "6:30 /km", "25 km/h". */
export function stepTarget(step, units = 'metric') {
  if (isNum(step?.hr)) return t('ow.zone', { n: step.hr });
  if (isNum(step?.pace)) return paceTarget(step.pace, units);
  if (isNum(step?.kmh)) return speedTarget(step.kmh, units);
  return '';
}

/** A step in a list: "Fast run · 1 min · Zone 4". */
export function stepText(step, sport, units = 'metric') {
  return [effortLabel(sport, step?.effort), stepLength(step, units), stepTarget(step, units)].filter(Boolean).join(' · ');
}

/** What the voice says when a step starts: "Fast run, 1 minute, zone 4." */
export function stepSpeech(step, sport, units = 'metric') {
  const length = isNum(step?.sec) ? sayDuration(step.sec) : sayDistance(step?.m ?? 0, units);
  let target = '';
  if (isNum(step?.hr)) target = t('ow.say.zone', { n: step.hr });
  else if (isNum(step?.pace)) {
    target = t('ow.say.pace', { pace: sayDuration(units === 'imperial' ? Math.round(step.pace * (MI / 1000)) : step.pace) });
  } else if (isNum(step?.kmh)) target = t('ow.say.speed', { speed: speedTarget(step.kmh, units) });
  return t(target ? 'ow.say.stepTarget' : 'ow.say.step', { what: effortLabel(sport, step?.effort), length, target });
}

/** A workout's line in a list: "34 min · 18 steps", "23 min + 4 km · 10 steps". */
export function outdoorWorkoutMeta(w, units = 'metric') {
  const tot = outdoorWorkoutTotals(w);
  const parts = [];
  if (tot.sec > 0) parts.push(t('ow.min', { n: Math.round(tot.sec / 60) }));
  if (tot.m > 0) parts.push(shortLength(tot.m, units));
  return t('ow.meta', { length: parts.join(' + '), n: tot.count });
}
