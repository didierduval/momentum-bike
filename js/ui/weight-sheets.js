// Weight control's sheets and words (UX §7.68, ARCHITECTURE §10 D54): the weigh-in sheet (add, edit, delete: a date,
// a time, a weight and an optional waist), the goal sheet (a weight, by a date or at a pace, with the safe-pace note),
// Settings › Profile's date-of-birth sheet, and the unit words the weight page shares with them — kg or lb, cm or in,
// feet and inches for a height. The rider's units are applied here only: the log keeps kg and cm (ARCHITECTURE §2).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, MINUS, decimal, fmtDate, isNum, kgToLb, lbToKg } from '../core/format.js';
import { LIMITS, OPTIONS, ageOn, parseIsoDate } from '../core/settings.js';
import { currentWeight } from '../core/body-fat.js';
import { PACES, adultBmi, dayEnd, entryId, goalStatus, latestWeighIn, withEntry } from '../core/weight.js';
import { waistsOf } from '../core/measures.js';   // 4.7 (D70): a waist lives in two logs
import { fieldError, numberField, parseNumberText, segControl, uid } from './controls.js';

export const CM_PER_IN = 2.54;
const DAY = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');
const imperial = (units) => units === 'imperial';

// ---- words and units (pure, unit-tested) ---------------------------------------------------------------------------

/** 'kg' or 'lb'. @param {string} units */
export const massUnit = (units) => (imperial(units) ? 'lb' : 'kg');

/** kg in the rider's unit (a number), or null. */
export function toMass(kg, units) {
  return isNum(kg) ? (imperial(units) ? kgToLb(kg) : kg) : null;
}

/** A number in the rider's unit back to kg, or null. */
export function fromMass(v, units) {
  return isNum(v) ? (imperial(units) ? lbToKg(v) : v) : null;
}

/** "78.4 kg" / "172.8 lb" (the decimal sign of the language); '--' without a weight. */
export function massText(kg, units, digits = 1) {
  const v = toMass(kg, units);
  return v === null ? DASH : `${decimal(v.toFixed(digits))} ${t(`unit.${massUnit(units)}`)}`;
}

/** A change of weight with its sign, without the unit: "−1.2", "+0.4", "0.0" (one decimal). */
export function signedMass(kg, units) {
  const v = toMass(kg, units);
  if (v === null) return DASH;
  const abs = decimal(Math.abs(v).toFixed(1));
  const sign = Number(Math.abs(v).toFixed(1)) === 0 ? '' : v < 0 ? MINUS : '+';
  return `${sign}${abs}`;
}

/** A change of weight with its sign: "−1.2 kg", "+0.4 lb", "0.0 kg". */
export function massChangeText(kg, units) {
  return isNum(kg) ? `${signedMass(kg, units)} ${t(`unit.${massUnit(units)}`)}` : DASH;
}

/** The weight field's range in the rider's unit (one decimal). */
export function massLimits(units) {
  const lim = LIMITS.weightKg;
  if (!imperial(units)) return { min: lim.min, max: lim.max };
  return { min: Math.ceil(kgToLb(lim.min) * 10) / 10, max: Math.floor(kgToLb(lim.max) * 10) / 10 };
}

/** 'cm' or 'in'. */
export const lenUnit = (units) => (imperial(units) ? 'in' : 'cm');

/** A length's number in the rider's unit: "86" (a tenth when it has one), "33.9" in inches; '--' without one. */
export function lenNumber(cm, units) {
  if (!isNum(cm)) return DASH;
  if (imperial(units)) return decimal((cm / CM_PER_IN).toFixed(1));
  return decimal(cm.toFixed(Number.isInteger(Math.round(cm * 10) / 10) ? 0 : 1));
}

/** A waist: "86 cm" or "33.9 in"; '--' without one. */
export const lenText = (cm, units) => (isNum(cm) ? `${lenNumber(cm, units)} ${t(`wgt.unit.${lenUnit(units)}`)}` : DASH);

/** The waist field's range in the rider's unit (one decimal); `lim`: another place's, in cm (4.7). */
export function lenLimits(units, lim = LIMITS.waistCm) {
  if (!imperial(units)) return { min: lim.min, max: lim.max };
  return { min: Math.ceil((lim.min / CM_PER_IN) * 10) / 10, max: Math.floor((lim.max / CM_PER_IN) * 10) / 10 };
}

/** A height in whole inches as feet and inches: 70 → { ft: 5, inch: 10 }. */
export function feetInches(totalIn) {
  const n = Math.max(0, Math.round(isNum(totalIn) ? totalIn : 0));
  return { ft: Math.floor(n / 12), inch: n % 12 };
}

/** A height in whole inches as words: "5 ft 10 in". */
export function feetInchesText(totalIn) {
  const { ft, inch } = feetInches(totalIn);
  return t('wgt.ftIn', { ft, in: inch });
}

/** A height: "178 cm", or "5 ft 10 in" in imperial; '--' without one. */
export function heightWords(cm, units) {
  if (!isNum(cm)) return DASH;
  return imperial(units) ? feetInchesText(cm / CM_PER_IN) : `${Math.round(cm)} ${t('wgt.unit.cm')}`;
}

/**
 * Typed height in inches: "5'10", "5′ 10″", "5 ft 10 in", "5 10" (feet then inches) or a plain number of inches
 * ("70"), clamped to the stepper's range like parseNumberText.
 * @param {string|null} text
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {{ value: number|null, raw: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseFeetInches(text, { min = -Infinity, max = Infinity } = {}) {
  const s = String(text ?? '').trim().toLowerCase().replace(/[′’']/g, ' ft ').replace(/[″"]/g, ' in ')
    .replace(/\s+/g, ' ').trim();
  const pair = /^(\d{1,2})\s*(?:ft|feet|pi|fuß|fuss)?\s+(\d{1,2}(?:[.,]\d+)?)\s*(?:in|inch|inches|po|zoll)?$/.exec(s);
  const onlyFt = /^(\d{1,2})\s*(?:ft|feet|pi|fuß|fuss)$/.exec(s);
  const onlyIn = /^(\d{2,3}(?:[.,]\d+)?)\s*(?:in|inch|inches|po|zoll)?$/.exec(s);
  let raw = null;
  if (pair && Number(pair[2].replace(',', '.')) < 12) raw = Number(pair[1]) * 12 + Number(pair[2].replace(',', '.'));
  else if (onlyFt) raw = Number(onlyFt[1]) * 12;
  else if (onlyIn) raw = Number(onlyIn[1].replace(',', '.'));
  if (raw === null || !Number.isFinite(raw)) return { value: null, raw: null, message: null };
  raw = Math.round(raw);
  const value = Math.min(max, Math.max(min, raw));
  return { value, raw, message: raw > max ? 'valid.high' : raw < min ? 'valid.low' : null };
}

/** A local day 'YYYY-MM-DD' (the date field's value). @param {number} ms */
export function isoDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A local time 'HH:MM' (the time field's value). @param {number} ms */
export function clockValue(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The time of a date field and a time field (local), or null. */
export function dayTimeMs(day, time) {
  const d = parseIsoDate(day);
  const m = /^(\d{2}):(\d{2})$/.exec(String(time ?? ''));
  if (!d || !m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return new Date(d.y, d.m - 1, d.d, Number(m[1]), Number(m[2])).getTime();
}

/** A 'YYYY-MM-DD' day as a date in the language ("1 Mar 2027"), at noon so no time zone moves it. */
export function isoDayText(iso, style = 'medium') {
  const d = parseIsoDate(iso);
  return d ? fmtDate(new Date(d.y, d.m - 1, d.d, 12).getTime(), style) : DASH;
}

/**
 * Settings › Profile › Date of birth's value: "14 Mar 1981", the year alone ("1981") when only the year is known, or
 * "Not set".
 * @param {object|null|undefined} profile
 */
export function birthValueText(profile) {
  if (parseIsoDate(profile?.birthDate)) return isoDayText(profile.birthDate);
  return isNum(profile?.birthYear) ? String(profile.birthYear) : t('common.notSet');
}

/** The date field's range: ages 10–100 this year (the birth-year rule of settings.js). */
export function birthRange(now) {
  const y = new Date(now).getFullYear();
  return { min: `${y - LIMITS.age.max}-01-01`, max: `${y - LIMITS.age.min}-12-31` };
}

/** The pace choices of the goal sheet, kg a week: 0.25 · 0.5 · 0.75 · 1 kg, or 0.5 · 1 · 1.5 · 2 lb. */
export const paceChoices = (units) => [...PACES[imperial(units) ? 'imperial' : 'metric']];

/** A pace: "0.5 kg a week", "1 lb a week" (whole numbers shown whole). */
export function paceText(kg, units) {
  const v = toMass(kg, units);
  if (v === null) return DASH;
  const n = Math.round(v * 100) / 100;
  return t('wgt.perWeek', { value: `${decimal(String(n))} ${t(`unit.${massUnit(units)}`)}` });
}

// ---- the weigh-in sheet --------------------------------------------------------------------------------------------

const unitsOf = (ctx) => (ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');

/**
 * A typed value past the hard range is set to the range's end when its field loses focus, which a tap on Save does
 * ("784" kg becomes 250 kg): the Save that does it only shows it, under the field ("That looks high — check it?"),
 * and the next one keeps it. watch(name) is a field's onMessage; stop() tells Save to stop this once.
 * @returns {{ watch: (name: string) => (key: string|null) => void, stop: () => boolean }}
 */
export function rangeGuard() {
  const shown = new Set();
  return {
    watch: (name) => (key) => {
      if (key) shown.add(name);
      else shown.delete(name);
    },
    stop() {
      const stop = shown.size > 0;
      shown.clear();
      return stop;
    },
  };
}

/**
 * The weigh-in sheet: a date (today at most), a time, a weight and an optional waist, prefilled with now and the
 * latest values (an entry's own when editing). Save writes the entry through ctx.weights (the latest weigh-in then
 * becomes the profile weight); Delete removes it with Undo in the toast. `focus: 'waist'` opens on the waist, the
 * weight empty. `openSheet`: the caller's (Settings closes its sheets with the view), else ctx.ui.sheet.
 * @param {object} ctx
 * @param {{ entry?: object|null, focus?: 'weight'|'waist', now?: number, openSheet?: Function }} [opts]
 */
export function openWeighInSheet(ctx, { entry = null, focus = 'weight', now = Date.now(), openSheet = ctx.ui.sheet } = {}) {
  const units = unitsOf(ctx);
  const rec = ctx.weights?.get?.();
  const last = latestWeighIn(rec);
  const editing = Boolean(entry);
  const at = editing ? entry.at : now;
  const ids = { day: uid('wday'), time: uid('wtime') };
  const day = h('input', { class: 'input', id: ids.day, type: 'date', value: isoDay(at), max: isoDay(now), required: true });
  const time = h('input', { class: 'input', id: ids.time, type: 'time', value: clockValue(at), required: true });
  // a waist on its own (focus 'waist') starts without a weight: saving it adds no second weigh-in
  const kgStart = editing ? entry.kg : focus === 'waist' ? null : last?.kg ?? ctx.settings?.profile?.weightKg ?? null;
  const waistStart = editing ? entry.waistCm : null;
  const mLim = massLimits(units);
  const lLim = lenLimits(units);
  const guard = rangeGuard();
  const weightField = numberField({ label: t('wgt.sheet.weight', { unit: t(`unit.${massUnit(units)}`) }),
    value: isNum(kgStart) ? Math.round(toMass(kgStart, units) * 10) / 10 : null, limits: mLim, decimals: 1,
    onMessage: guard.watch('kg'), onEnter: () => save.click() });
  const lastWaist = waistsOf(rec, ctx.health?.measures?.entries()).at(-1);
  const waistField = numberField({ label: t('wgt.sheet.waist', { unit: t(`wgt.unit.${lenUnit(units)}`) }),
    value: isNum(waistStart) ? Math.round((imperial(units) ? waistStart / CM_PER_IN : waistStart) * 10) / 10 : null,
    limits: lLim, decimals: 1, onMessage: guard.watch('waist'), onEnter: () => save.click(),
    placeholder: !editing && lastWaist ? lenText(lastWaist.cm, units) : t('wgt.sheet.optional') });
  const err = fieldError();
  const read = (field, lim) => parseNumberText(field.input.value, { ...lim, decimals: 1 }).value;
  let close = null;
  let busy = false;
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'weigh-save' } },
    icon('check'), t('common.save'));
  save.addEventListener('click', async () => {
    if (busy || guard.stop()) return;   // a typo just set to the range's end: shown first (rangeGuard)
    const atMs = dayTimeMs(day.value, time.value);
    const mass = read(weightField, mLim);
    const len = read(waistField, lLim);
    if (atMs === null) return err.show('wgt.sheet.noDate');
    if (day.value > isoDay(Date.now())) return err.show('trk.future');   // 4.17.0: `max` only limits the picker
    if (mass === null && len === null) return err.show('wgt.sheet.nothing');
    err.show(null);
    const next = { id: entry?.id ?? entryId(atMs), at: atMs, kg: fromMass(mass, units),
      waistCm: len === null ? null : imperial(units) ? len * CM_PER_IN : len };
    busy = true;
    const profileKg = ctx.settings?.profile?.weightKg;
    const undo = async () => {
      const left = await ctx.weights.update((r) => (editing ? withEntry(r, entry) : withEntry(r, null, next.id)));
      // the only weigh-in went: the profile has the weight it had before
      if (!latestWeighIn(left) && isNum(profileKg)) await ctx.saveSettings({ profile: { weightKg: profileKg } });
    };
    try {
      await ctx.weights.update((r) => withEntry(r, next));
      close?.();
      ctx.ui.toast(t(editing ? 'wgt.toast.saved' : 'wgt.toast.added'), { action: { label: t('common.undo'),
        onClick: () => undo().catch((e) => console.error('[weight] undo', e)) } });
    } catch (e) {
      busy = false;
      console.error('[weight] save', e);
      ctx.ui.toast(t({ readonly: 'wgt.readonly', unread: 'trk.unread' }[e?.code] ?? 'err.generic'), { kind: 'error' });
    }
  });
  const del = editing ? h('button', { class: 'btn btn--text weigh-del', type: 'button', dataset: { fk: 'weigh-delete' },
    onClick: async () => {
      if (busy) return;
      busy = true;
      try {
        await ctx.weights.update((r) => withEntry(r, null, entry.id));
        close?.();
        ctx.ui.toast(t('wgt.toast.deleted'), { action: { label: t('common.undo'),
          onClick: () => ctx.weights.update((r) => withEntry(r, entry)).catch((e) => console.error('[weight] undo', e)) } });
      } catch (e) {
        busy = false;
        console.error('[weight] delete', e);
        ctx.ui.toast(t('err.generic'), { kind: 'error' });
      }
    } }, icon('trash'), t('wgt.sheet.delete')) : null;
  const content = h('div', { class: 'weigh-sheet' },
    h('div', { class: 'weigh-sheet__when' },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.day }, t('wgt.sheet.day')), day),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.time }, t('wgt.sheet.time')), time)),
    weightField.el, waistField.el, err.el,
    h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.sheet.note'))));
  close = openSheet(content, { title: t(editing ? 'wgt.sheet.edit' : 'wgt.sheet.add'), actions: [save, del].filter(Boolean),
    initialFocus: focus === 'waist' ? waistField.input : weightField.input });
  return close;
}

// ---- the goal sheet ------------------------------------------------------------------------------------------------

/**
 * The goal sheet: the goal weight, then By a date (a date field, from tomorrow) or At a pace (four chips, kg or lb a
 * week); a live line says what that means (the pace a date asks, or the day a pace gets there) and warns, gently,
 * when it is faster than about 1 % of the weight a week. Save stores goals.weight (its start: the latest weigh-in,
 * kept while the goal weight stays the same); Remove clears it.
 * @param {object} ctx
 * @param {{ now?: number }} [opts]
 */
export function openWeightGoalSheet(ctx, { now = Date.now() } = {}) {
  const units = unitsOf(ctx);
  const s = ctx.settings ?? {};
  const rec = ctx.weights?.get?.();
  const last = latestWeighIn(rec);
  const curKg = currentWeight(rec, s.profile)?.kg ?? null;   // 4.17.0: the app's 75 kg is nobody's weight
  const old = s.goals?.weight ?? null;
  const choices = paceChoices(units);
  const draft = {
    kg: old?.kg ?? (isNum(curKg) ? curKg - (imperial(units) ? lbToKg(10) : 5) : null),
    by: old?.by ?? 'rate',
    date: old?.date ?? isoDay(now + 120 * DAY),
    rateKg: old?.rateKg ?? choices[1],
  };
  const mLim = massLimits(units);
  const guard = rangeGuard();
  const goalField = numberField({ label: t('wgt.goal.weight', { unit: t(`unit.${massUnit(units)}`) }),
    value: isNum(draft.kg) ? Math.round(toMass(draft.kg, units) * 10) / 10 : null, limits: mLim, decimals: 1,
    onValid: (v) => { draft.kg = fromMass(v, units); update(); }, onMessage: guard.watch('kg') });
  const dateId = uid('gdate');
  const date = h('input', { class: 'input', id: dateId, type: 'date', value: draft.date, min: isoDay(now + DAY) });
  date.addEventListener('change', () => { draft.date = date.value; update(); });
  date.addEventListener('input', () => { draft.date = date.value; update(); });
  const paceId = uid('gpace');
  const chips = choices.map((kg) => {
    const chip = h('button', { class: 'chip', type: 'button', aria: { pressed: String(Math.abs(kg - draft.rateKg) < 1e-6) },
      onClick: () => {
        draft.rateKg = kg;
        for (const c of chips) c.setAttribute('aria-pressed', String(c === chip));
        update();
      } }, paceText(kg, units));
    return chip;
  });
  const byDate = h('div', { class: 'field' }, h('label', { class: 'field__label', for: dateId }, t('wgt.goal.date')), date);
  const byPace = h('div', { class: 'field' }, h('span', { class: 'field__label', id: paceId }, t('wgt.goal.pace')),
    h('div', { class: 'chips chips--wrap', role: 'group', 'aria-labelledby': paceId }, chips));
  const seg = segControl({ label: t('wgt.goal.how'), value: draft.by,
    options: [{ value: 'date', label: t('wgt.goal.byDate') }, { value: 'rate', label: t('wgt.goal.byPace') }],
    onPick: (v) => { draft.by = v; update(); } });
  const line = h('p', { class: 'weigh-goal__line', 'aria-live': 'polite' });
  const warn = h('p', { class: 'dq dq--warn', hidden: true }, icon('warning'), h('span', null));
  const young = !adultBmi(s.profile, now);
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'goal-save' } },
    icon('check'), t('common.save'));
  /** The goal as it would be stored, or null when the sheet does not hold one yet. */
  const stored = () => {
    if (!isNum(draft.kg) || draft.kg < LIMITS.weightKg.min || draft.kg > LIMITS.weightKg.max) return null;
    if (draft.by === 'date' && !parseIsoDate(draft.date)) return null;
    const same = old && Math.abs(old.kg - draft.kg) < 0.01;
    return { kg: draft.kg, by: draft.by, date: draft.by === 'date' ? draft.date : null,
      rateKg: draft.by === 'rate' ? draft.rateKg : null,
      fromKg: same && isNum(old.fromKg) ? old.fromKg : curKg, fromAt: same && isNum(old.fromAt) ? old.fromAt : now };
  };
  function update() {
    byDate.hidden = draft.by !== 'date';
    byPace.hidden = draft.by !== 'rate';
    const goal = stored();
    const probe = last ? rec : { entries: isNum(curKg) ? [{ id: 'now', at: now, kg: curKg }] : [] };
    const st = goal ? goalStatus(goal, probe, now) : null;
    save.disabled = !goal || (goal.by === 'date' && (st ? st.late : dayEnd(goal.date) <= now));
    line.textContent = goalLine(st, units);
    warn.hidden = !st?.tooFast;
    if (st?.tooFast) warn.lastChild.textContent = t('wgt.goal.tooFast', { safe: paceText(st.safeKg, units) });
  }
  let close = null;
  save.addEventListener('click', async () => {
    if (guard.stop()) return;   // a typo just set to the range's end: shown first (rangeGuard)
    const goal = stored();
    if (!goal) return;
    await ctx.saveSettings({ goals: { weight: goal } });
    close?.();
    ctx.ui.toast(t('wgt.goal.saved'));
  });
  const remove = old ? h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'goal-remove' }, onClick: async () => {
    await ctx.saveSettings({ goals: { weight: null } });
    close?.();
    ctx.ui.toast(t('wgt.goal.removed'));
  } }, t('wgt.goal.remove')) : null;
  update();
  const content = h('div', { class: 'weigh-goal' },
    isNum(curKg) && h('p', { class: 'sheet__lead' }, t('wgt.goal.lead', { now: massText(curKg, units) })),
    young && h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.goal.young'))),
    goalField.el, h('div', { class: 'field' }, seg.el), byDate, byPace, line, warn);
  close = ctx.ui.sheet(content, { title: t(old ? 'wgt.goal.edit' : 'wgt.goal.set'), actions: [save, remove].filter(Boolean),
    initialFocus: goalField.input });
  return close;
}

/**
 * The goal sheet's live line (and the page's): what the goal means at the latest weight.
 * @param {ReturnType<typeof goalStatus>} st
 * @param {string} units
 * @returns {string}
 */
export function goalLine(st, units) {
  if (!st) return '';
  if (st.dir === 'reached') return t('wgt.goal.there');
  if (st.late) return t('wgt.goal.late');
  const left = massText(st.leftKg, units);
  if (st.perWeek === null || st.byAt === null) return '';
  return t(st.dir === 'lose' ? 'wgt.goal.lineLose' : 'wgt.goal.lineGain',
    { left, pace: paceText(st.perWeek, units), date: fmtDate(st.byAt) });
}

// ---- Settings › Profile › Date of birth -----------------------------------------------------------------------------

/**
 * The date-of-birth sheet (D54): a date field (ages 10–100), saved as soon as it holds a date in range (the birth year
 * follows it); "Not set" clears both. With the year alone on file, a line says so: the day is never made up.
 * @param {object} ctx
 * @param {{ save: (patch: object) => any, openSheet?: Function, now?: number }} deps
 */
export function openBirthDateSheet(ctx, { save, openSheet = ctx.ui.sheet, now = Date.now() }) {
  const p = ctx.settings?.profile ?? {};
  const range = birthRange(now);
  const id = uid('born');
  const err = fieldError();
  const input = h('input', { class: 'input', id, type: 'date', value: parseIsoDate(p.birthDate) ? p.birthDate : '',
    min: range.min, max: range.max, 'aria-describedby': err.el.id });
  const age = h('p', { class: 'field__hint', 'aria-live': 'polite' });
  const showAge = (iso) => {
    const a = parseIsoDate(iso) ? ageOn({ birthDate: iso }, now) : null;
    age.textContent = a === null ? '' : t('wgt.born.age', { n: a });
  };
  const commit = () => {
    const v = input.value;
    if (!v) return;
    if (!parseIsoDate(v) || v < range.min || v > range.max) {
      err.show(v > range.max ? 'valid.low' : 'valid.high');
      return;
    }
    err.show(null);
    showAge(v);
    if (v !== p.birthDate) save({ profile: { birthDate: v, birthYear: Number(v.slice(0, 4)) } });
  };
  input.addEventListener('change', commit);
  input.addEventListener('blur', commit);
  showAge(p.birthDate);
  const yearOnly = !parseIsoDate(p.birthDate) && isNum(p.birthYear);
  let close = null;
  const clear = isNum(p.birthYear) || p.birthDate ? h('button', { class: 'btn btn--text', type: 'button', onClick: () => {
    save({ profile: { birthDate: null, birthYear: null } });
    close?.();
  } }, t('common.notSet')) : null;
  close = openSheet([h('p', { class: 'sheet__lead' }, t('wgt.born.lead')),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('set.you.born')), input, age, err.el),
    yearOnly && h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.born.yearOnly', { year: p.birthYear })))],
  { title: t('set.you.born'), actions: clear, initialFocus: input, onClose: commit });
  return close;
}

/** The everyday-life choices of the energy card, in order (profile.lifestyle). */
export const LIFESTYLES = OPTIONS.lifestyle;
