// The water tracker's sheets (4.0, docs/health/water.md): a drink (any amount, what it was, when; add, change, delete),
// the settings (the goal worked out or the rider's own, the glass, two more quick amounts, workouts count or not) and
// the reminders, for a calendar or by the Android app itself. Amounts are typed in the rider's unit (js/ui/water-words.js).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DRINKS, WATER_LIMITS, WORKOUT_CAP, WORKOUT_ML_PER_H, goalParts, remindTimes } from '../core/water.js';
import { REMIND_EVERY, REMIND_START, WATER_SETTING_LIMITS } from '../core/water-settings.js';
import { fieldError, numberField, parseNumberText, segControl, switchControl, uid } from './controls.js';
import { putWithUndo, removeWithUndo, whenField } from './tracker-parts.js';
import { openTrackerReminders, timeText } from './tracker-reminders.js';
import { rangeGuard } from './weight-sheets.js';
import { fluidLimits, fluidText, fluidUnit, fromFluid, glassMl, litresText, otherAmounts, quickAmounts, toFluid } from './water-words.js';

/** Chips of which one is on. @returns {{ el: HTMLElement, set: (v: any) => void, get value(): any }} */
function chipPick({ label, options, value, onPick = () => {}, fk }) {
  let current = value;
  const id = uid('chips');
  const btns = options.map((o) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(o.value === value),
    dataset: { fk: `${fk}-${o.value}` }, onClick: () => { set(o.value); onPick(o.value); } }, o.label));
  const set = (v) => {
    current = v;
    btns.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i].value === v)));
  };
  return { el: h('div', { class: 'field' }, h('span', { class: 'field__label', id }, label),
    h('div', { class: 'chips chips--wrap', role: 'group', 'aria-labelledby': id }, btns)), set, get value() { return current; } };
}

/**
 * A drink: its amount (the quick ones as chips, or typed), what it was and when. @param {object} ctx
 * @param {{ entry?: object|null, at?: number, now?: number }} [o] entry: the one to change; at: a new one's time
 */
export function openDrinkSheet(ctx, { entry = null, at = Date.now(), now = Date.now() } = {}) {
  const { units } = ctx.settings;
  const lim = fluidLimits(WATER_LIMITS.ml, units);
  const guard = rangeGuard();
  const start = entry?.ml ?? glassMl(ctx.settings);
  let exact = start;   // the ml behind the number shown: an entry keeps its own while its number is not touched
  const amounts = chipPick({ label: t('water.sheet.quick'), fk: 'drink-ml', value: start,
    options: quickAmounts(ctx.settings).map((ml) => ({ value: ml, label: fluidText(ml, units) })),
    onPick: (ml) => { field.set(toFluid(ml, units)); exact = ml; } });
  const field = numberField({ label: t('water.sheet.amount', { unit: fluidUnit(units) }), value: toFluid(start, units), limits: lim,
    onValid: (v) => {
      if (v !== toFluid(exact, units)) exact = fromFluid(v, units);
      amounts.set(exact);
    }, onMessage: guard.watch('ml'), onEnter: () => save.click() });
  const drink = chipPick({ label: t('water.sheet.drink'), fk: 'drink', value: entry?.drink ?? 'water',
    options: DRINKS.map((d) => ({ value: d, label: t(`water.drink.${d}`) })) });
  const when = whenField({ at: entry?.at ?? at, now });
  const err = fieldError();
  let close = null;
  let busy = false;
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'drink-save' }, onClick: async () => {
    if (busy || guard.stop()) return;
    const time = when.value();
    if (time === null || when.future()) return err.show(time === null ? 'wgt.sheet.noDate' : 'trk.future');
    if (parseNumberText(field.input.value, lim).value === null) return err.show('water.sheet.noAmount');
    busy = true;
    const said = entry ? t('water.toast.changed')
      : t('water.toast.added', { amount: fluidText(exact, units), drink: t(`water.drink.${drink.value}`) });
    const done = await putWithUndo(ctx, ctx.health.water, { ...(entry ?? {}), at: time, ml: exact, drink: drink.value }, said, { ic: 'drop' });
    busy = false;
    if (done) close?.();
  } }, icon('check'), t(entry ? 'common.save' : 'water.sheet.save'));
  const del = entry && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'drink-delete' }, onClick: async () => {
    if (await removeWithUndo(ctx, ctx.health.water, entry.id, t('water.toast.deleted'))) close?.();
  } }, icon('trash'), t('wgt.sheet.delete'));
  close = ctx.ui.sheet(h('div', { class: 'water-sheet' }, amounts.el, field.el, drink.el, when.el, err.el),
    { title: t(entry ? 'water.sheet.edit' : 'water.sheet.add'), actions: [save, del].filter(Boolean),
      initialFocus: '.sheet__title, .chip' });
  return close;
}

/** The settings: the goal, the glass, the two other quick amounts, workouts. @param {object} ctx @param {{ sec?: number, now?: number }} [day] */
export function openWaterSettings(ctx, { sec = 0, now = Date.now() } = {}) {
  const { units } = ctx.settings;
  const w = ctx.settings.health.water;
  const guard = rangeGuard();
  const glass = glassMl(ctx.settings);
  const [small, big] = otherAmounts(ctx.settings);
  const { total: worked, minor } = goalParts({ ...ctx.settings, health: { water: { ...w, goalMl: null, workouts: false } } }, { now, sec });
  const most = minor ? WORKOUT_CAP.minor.total : WATER_SETTING_LIMITS.goalMl.max;
  const draft = { own: w.goalMl !== null, goalMl: Math.min(w.goalMl ?? worked, most), glass, small, big, workouts: w.workouts };
  const amount = (key, label, lim) => numberField({ label: `${label} (${fluidUnit(units)})`, value: toFluid(draft[key], units),
    limits: fluidLimits(lim, units), onMessage: guard.watch(key),
    onValid: (v) => { if (v !== toFluid(draft[key], units)) draft[key] = fromFluid(v, units); } });
  const { goalMl, glassMl: cup } = WATER_SETTING_LIMITS;
  const own = amount('goalMl', t('water.set.own'), { min: goalMl.min, max: most });
  const hint = h('p', { class: 'field__hint' }, t('water.set.workedOut', { amount: litresText(worked, units) }));
  const show = () => {
    own.el.hidden = !draft.own;
    hint.hidden = draft.own;
  };
  const goal = segControl({ label: t('water.set.goal'), value: draft.own, options: [{ value: false, label: t('water.set.auto') },
    { value: true, label: t('water.set.mine') }], onPick: (v) => { draft.own = v; show(); } });
  const extra = switchControl({ label: t('water.set.workouts'), checked: draft.workouts, onToggle: (on) => { draft.workouts = on; } });
  extra.el.dataset.fk = 'water-workouts';
  show();
  let close = null;
  const put = async () => {
    if (guard.stop()) return false;
    const quick = w.quickMl !== null || draft.small !== small || draft.big !== big ? [draft.small, draft.big] : null;
    await ctx.saveSettings({ health: { water: { ...ctx.settings.health.water, goalMl: draft.own ? draft.goalMl : null,
      glassMl: draft.glass === glass ? w.glassMl : draft.glass, quickMl: quick, workouts: draft.workouts } } });
    return true;
  };
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'water-set-save' }, onClick: async () => {
    if (!await put()) return;
    close?.();
    ctx.ui.toast(t('water.set.saved'));
  } }, icon('check'), t('common.save'));
  const content = h('div', { class: 'water-sheet' },
    h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('water.set.goal')), goal.el, hint), own.el,
    h('div', { class: 'water-switch' }, h('div', null, h('p', { class: 'field__label' }, t('water.set.workouts')),
      h('p', { class: 'field__hint' }, t('water.set.workoutsHint', { amount: fluidText(WORKOUT_ML_PER_H, units) }))), extra.el),
    amount('glass', t('water.set.glass'), cup).el, amount('small', t('water.set.small'), cup).el,
    amount('big', t('water.set.big'), cup).el,
    h('div', { class: 'list' }, h('button', { class: 'list-row', type: 'button', dataset: { fk: 'water-set-remind' },
      onClick: async () => { if (await put()) openWaterReminders(ctx); } }, icon('clock', 'list-row__ic'),   // what was changed here is kept
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('water.remind.title')),
      h('span', { class: 'list-row__sub' }, remindText(ctx.settings.health.water.remind))), icon('chevron-right', 'list-row__chev'))));
  close = ctx.ui.sheet(content, { title: t('water.set.title'), actions: [save], initialFocus: '.seg__btn' });
  return close;
}

/** The reminders in words: "9:00–19:00, every 2 h", or "Off". @param {object|null} remind */
export function remindText(remind) {
  if (!remind) return t('common.off');
  return t('water.remind.value', { from: timeText(remind.from), to: timeText(remind.to), every: everyText(remind.every) });
}
const everyText = (min) => (min < 60 || min % 60 ? `${min} ${t('unit.min')}` : `${min / 60} ${t('unit.h')}`);

/** The reminders: from, to and how often, as calendar events or (4.1) by this phone. @param {object} ctx */
export function openWaterReminders(ctx) {
  const draft = { ...(ctx.settings.health.water.remind ?? REMIND_START) };
  const time = (key, label) => {
    const id = uid('wtime');
    const input = h('input', { class: 'input', id, type: 'time', value: draft[key], dataset: { fk: `water-${key}` } });
    const read = () => {
      if (input.value) draft[key] = input.value;
      sheet.refresh();
    };
    input.addEventListener('input', read);
    input.addEventListener('change', read);
    return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input);
  };
  const every = chipPick({ label: t('water.remind.every'), fk: 'water-every', value: draft.every,
    options: REMIND_EVERY.map((m) => ({ value: m, label: everyText(m) })), onPick: (v) => { draft.every = v; sheet.refresh(); } });
  const keep = (remind) => ctx.saveSettings({ health: { water: { ...ctx.settings.health.water, remind } } });
  const sheet = openTrackerReminders(ctx, { title: t('water.remind.title'), lead: t('water.remind.lead'), hash: '#/water',
    event: t('water.remind.event'), file: t('water.remind.file'), slots: () => remindTimes(draft).map((x) => ({ time: x })),
    fields: [h('div', { class: 'weigh-sheet__when' }, time('from', t('water.remind.from')), time('to', t('water.remind.to'))), every.el],
    sent: () => keep({ ...draft }),
    phone: { name: 'water', lead: t('water.remind.lead.app'), keep: (on) => keep(on ? { ...draft } : null) } });
  return sheet.close;
}
