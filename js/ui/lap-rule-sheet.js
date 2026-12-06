// 2.14.1 the laps of one ride (UX §7.57): the sheet that gives this ride its own auto lap — Off · Distance · Time, a
// stepper in km (mi) or minutes, the first marks — before the ride (Ride home's Laps line) and during it (the lap
// page). "Use my setting" goes back to Settings › Bike rides › Auto lap, which every other ride keeps using.

import * as dom from './dom.js';
import { t } from './strings.js';
import { numStepper, segControl } from './controls.js';
import { LAP_RULE_LIMITS, cleanLapRule, lapDistIn, lapDistKm, lapMarks, lapNum, sameLapRule } from '../core/lap-rule.js';

const h = (...args) => dom.h(...args);

/**
 * A rule in words: "Lap every 5 km" (mi in imperial), "Lap every 10 min" or "No auto lap".
 * @param {{ km?: number, min?: number }|null} rule
 * @param {'metric'|'imperial'} [units]
 */
export function lapRuleText(rule, units = 'metric') {
  const r = cleanLapRule(rule) ?? { km: 0, min: 0 };
  if (r.km) return t('lapRule.rowDist', { n: lapNum(lapDistIn(r.km, units)), units });
  if (r.min) return t('lapRule.rowTime', { n: lapNum(r.min) });
  return t('lapRule.rowOff');
}

/**
 * Open the sheet.
 * @param {object} ctx
 * @param {{ rule: object|null, setting: object|null, baseKind?: 'setting'|'workout', units?: 'metric'|'imperial',
 *   live?: boolean, workout?: boolean, onPick: (rule: { km: number, min: number } | null) => void }} opts
 *   rule: what this ride (or workout) uses now; setting: what it falls back to — the rider's setting for every ride, or
 *   (baseKind 'workout', 2.14.2) the ride's workout's laps; workout: the sheet of a saved workout (the editor);
 *   onPick(null): back to that fallback
 * @returns {(reason?: string) => void} close
 */
export function openLapRuleSheet(ctx, { rule, setting, baseKind = 'setting', units = 'metric', live = false,
  workout = false, resplit = false, onPick }) {
  const r = cleanLapRule(rule) ?? { km: 0, min: 0 };
  const L = LAP_RULE_LIMITS;
  // 2.15.0 resplit: the value a saved ride's laps are split by (no Off, no fallback button)
  let mode = r.km ? 'dist' : r.min ? 'time' : resplit ? 'dist' : 'off';
  let dist = r.km ? Math.min(L.dist.max, Math.max(L.dist.min, lapDistIn(r.km, units))) : 5;
  let time = r.min || 10;
  let close = () => {};

  const current = () => (mode === 'dist' ? { km: lapDistKm(dist, units), min: 0 }
    : mode === 'time' ? { km: 0, min: time } : { km: 0, min: 0 });
  const marks = h('p', { class: 'lap-rule__marks' });
  const distStep = numStepper({ value: dist, min: L.dist.min, max: L.dist.max, step: L.dist.step, decimals: 1,
    unit: t(units === 'imperial' ? 'unit.mi' : 'unit.km'), label: t('lapRule.stepper'), format: lapNum,
    onChange: (v) => { dist = v; refresh(); } });
  const timeStep = numStepper({ value: time, min: L.time.min, max: L.time.max, step: L.time.step,
    unit: t('unit.min'), label: t('lapRule.stepper'), onChange: (v) => { time = v; refresh(); } });
  const seg = segControl({ label: t('lapRule.title'), value: mode,
    options: (resplit ? ['dist', 'time'] : ['off', 'dist', 'time']).map((v) => ({ value: v, label: t(`lapRule.${v}`) })),
    onPick: (v) => { mode = v; refresh(); } });

  function refresh() {
    distStep.el.hidden = mode !== 'dist';
    timeStep.el.hidden = mode !== 'time';
    const m = lapMarks(current(), units);
    marks.textContent = m.length
      ? t(mode === 'dist' ? 'lapRule.marksDist' : 'lapRule.marksTime', { a: m[0], b: m[1], c: m[2], units })
      : t('lapRule.none');
  }

  const fromWorkout = baseKind === 'workout';
  const lead = h('p', { class: 'sheet__lead' }, t(resplit ? 'lapRule.leadResplit' : workout ? 'lapRule.leadWorkout'
    : live ? 'lapRule.leadLive' : fromWorkout ? 'lapRule.leadOverWorkout' : 'lapRule.lead'),
    ' ', t(fromWorkout ? 'lapRule.settingWorkout' : 'lapRule.setting', { what: lapRuleText(setting, units) }));
  const pick = (value) => {
    close('done');
    onPick?.(value);
  };
  const useBtn = resplit || sameLapRule(r, setting) ? null
    : h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => pick(null) },
      t(fromWorkout ? 'lapRule.useWorkout' : 'lapRule.useSetting'));
  const doneBtn = h('button', { class: 'btn btn--primary', type: 'button', onClick: () => pick(current()) },
    t('common.done'));
  refresh();
  close = dom.sheet([lead, seg.el, h('div', { class: 'lap-rule__value' }, distStep.el, timeStep.el), marks],
    { title: t(resplit ? 'lapRule.titleResplit' : workout ? 'lapRule.titleWorkout' : 'lapRule.title'), cls: 'sheet--lap-rule', actions: [useBtn, doneBtn].filter(Boolean) });
  return close;
}
