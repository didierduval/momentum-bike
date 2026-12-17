// The sheets of vitamins and supplements (4.0, docs/health/supplements.md): the form (name with suggestions, the dose, when,
// which days, with food or not; more: a note, a last day, the pack), a dose's menu (take, skip, take back), a new pack,
// the settings and the reminders. Where the AI is set up, "Read the label" fills in the form for the rider to check.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { dayKey } from '../core/day.js';
import { isMinor } from '../core/health-age.js';
import { EFSA_LINKS, NUTRIENTS, nutrientOf, refOf } from '../core/nutrients.js';
import { DAY_PARTS, DOSE_UNITS, SUPP_LIMITS, readDose, reminderSlots, stockDays, stockLeft, withPack, withPast } from '../core/supplements.js';
import { LOW_DAYS } from '../core/supplements-settings.js';
import { EN_DASH } from '../core/format.js';
import { fieldError, numberField, parseNumberText, segControl, switchControl, uid } from './controls.js';
import { openForm } from './form-guard.js';   // 4.17.0 asks before it throws a filled-in form away
import { photoButtons, putWithUndo, removeWithUndo } from './tracker-parts.js';
import { reminderDays } from './reminders.js';
import { openTrackerReminders, timeText } from './tracker-reminders.js';
import { answerDose, amountText, doseText, numText, packText, planText } from './supplements-words.js';

/** The suggestions, most common first: the copy key `supp.sug.<id>` and the unit a pack usually names. */
export const SUGGESTIONS = Object.freeze([['vitD', 'µg'], ['vitC', 'mg'], ['vitB12', 'µg'], ['multi', 'tablet'], ['magnesium', 'mg'],
  ['iron', 'mg'], ['omega3', 'mg'], ['zinc', 'mg'], ['calcium', 'mg'], ['folate', 'µg'], ['iodine', 'µg'], ['vitK', 'µg'],
  ['vitB6', 'mg'], ['vitE', 'mg'], ['selenium', 'µg'], ['bcomplex', 'capsule'], ['creatine', 'g'], ['protein', 'g']]
  .map(([id, unit]) => Object.freeze({ id, unit })));
/** Left out under 18: sports supplements. */
const ADULT_ONLY = Object.freeze(['creatine', 'protein']);
const SUNDAY_FIRST = Object.freeze(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']);
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const chip = (label, { on = null, fk, onClick, ic = null, said = null }) => h('button', { class: 'chip', type: 'button',
  'aria-pressed': on === null ? null : String(on), 'aria-label': said, dataset: { fk }, onClick }, label, ic && icon(ic));
const group = (label, el) => {
  const id = uid('sg');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-labelledby', id);
  return h('div', { class: 'field' }, h('span', { class: 'field__label', id }, label), el);
};

/** EFSA's numbers for a nutrient as one calm line (adults only). @param {string} id @param {string|null} sex */
export function efsaLine(id, sex) {
  const n = NUTRIENTS[id];
  const ref = refOf(id, sex);
  const range = ref.low === ref.high ? numText(ref.low) : `${numText(ref.low)}${EN_DASH}${numText(ref.high)}`;
  const unit = t(`supp.unit.${n.unit}`);
  return t(n.upper === null ? 'supp.efsa.ref' : n.safe ? 'supp.efsa.refSafe' : n.scope === 'supp' ? 'supp.efsa.refSupp' : 'supp.efsa.refUpper',
    { ref: `${range} ${unit}`, upper: n.upper === null ? '' : `${numText(n.upper)} ${unit}` });
}

/**
 * Add or change a supplement. @param {object} ctx @param {{ sup?: object|null, now?: number }} [o] sup: the one to change
 */
export function openSupplementSheet(ctx, { sup = null, now = Date.now() } = {}) {
  const minor = isMinor(ctx.settings, now);
  const today = dayKey(now);
  const left = sup ? stockLeft(sup, ctx.health.doses.entries()) : null;
  const draft = { unit: sup?.unit ?? 'tablet', unitChosen: Boolean(sup), times: new Set(sup?.times ?? [DAY_PARTS[0].time]), days: new Set(sup?.days ?? []),
    some: sup ? sup.days !== null : false, food: sup?.food ?? null };
  const ids = { name: uid('sname'), unit: uid('sunit'), time: uid('stime'), note: uid('snote'), until: uid('suntil') };
  const err = fieldError();

  // ---- what it is
  const name = h('input', { class: 'input', id: ids.name, type: 'text', value: sup?.name ?? '', maxlength: '60', autocomplete: 'off',
    enterkeyhint: 'done', placeholder: t('supp.form.namePh'), dataset: { fk: 'supp-name' } });
  const sugs = h('div', { class: 'chips', role: 'group', 'aria-label': t('supp.form.sug') });
  const info = h('p', { class: 'field__hint', 'aria-live': 'polite' });
  const drawName = () => {
    const typed = fold(name.value.trim());
    const all = SUGGESTIONS.filter((s) => !minor || !ADULT_ONLY.includes(s.id)).map((s) => ({ ...s, label: t(`supp.sug.${s.id}`) }));
    const fit = all.filter((s) => fold(s.label).includes(typed) && fold(s.label) !== typed);
    sugs.replaceChildren(...fit.map((s) => chip(s.label, { fk: `sug-${s.id}`, onClick: () => {
      name.value = s.label;
      setUnit(s.unit);
      drawName();
      dose.input.focus();
    } })));
    sugs.hidden = !fit.length;
    const id = nutrientOf(name.value);
    // a typed "Zinc" is counted in mg like the tapped one, until the rider chose a unit
    const usual = all.find((s) => fold(s.label) === typed)?.unit ?? (id ? NUTRIENTS[id].unit : null);
    if (usual && !draft.unitChosen) setUnit(usual);
    info.textContent = minor ? t('supp.young') : id ? efsaLine(id, ctx.settings.profile?.sex ?? null) : '';
    info.hidden = !info.textContent;
  };
  name.addEventListener('input', drawName);
  const dose = numberField({ label: t('supp.form.dose'), value: sup?.dose ?? null, decimals: 4, placeholder: t('wgt.sheet.optional'),
    parse: (text) => ({ value: readDose(text) ?? null, raw: null, message: null }) });
  dose.input.addEventListener('change', () => {   // the field shows the number it read: "1.000" is 1000
    const n = readDose(dose.input.value);
    if (typeof n === 'number') dose.set(n);
  });
  const unit = h('select', { class: 'input', id: ids.unit, dataset: { fk: 'supp-unit' }, onChange: () => {
    draft.unit = unit.value;
    draft.unitChosen = true;
  } },
    DOSE_UNITS.map((u) => h('option', { value: u, selected: u === draft.unit }, t(`supp.unitName.${u}`))));
  const setUnit = (u) => {
    draft.unit = u;
    unit.value = u;
  };

  // ---- when
  const times = h('div', { class: 'chips chips--wrap' });
  const exact = h('input', { class: 'input', id: ids.time, type: 'time', dataset: { fk: 'supp-time' } });
  let fresh = !sup;   // the form's own "Morning", not chosen by the rider yet: a first exact time takes its place
  const toggle = (time) => {
    fresh = false;
    if (draft.times.has(time)) draft.times.delete(time);
    else if (draft.times.size < SUPP_LIMITS.times) draft.times.add(time);
    drawTimes();
  };
  function drawTimes() {
    const fk = document.activeElement?.dataset?.fk;
    const own = [...draft.times].filter((x) => !DAY_PARTS.some((p) => p.time === x)).sort();
    times.replaceChildren(...DAY_PARTS.map((p) => chip(t(`supp.part.${p.id}`), { on: draft.times.has(p.time), fk: `part-${p.id}`,
      said: `${t(`supp.part.${p.id}`)}, ${timeText(p.time)}`, onClick: () => toggle(p.time) })),
    ...own.map((x) => chip(timeText(x), { on: true, fk: `own-${x}`, ic: 'close', said: t('supp.form.dropTime', { time: timeText(x) }),
      onClick: () => toggle(x) })),
    chip(t('supp.part.any'), { on: draft.times.size === 0, fk: 'part-any', onClick: () => { fresh = false; draft.times.clear(); drawTimes(); } }));
    if (fk) times.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
  }
  const addTime = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'supp-time-add' }, onClick: () => {
    if (!exact.value) return exact.focus();
    if (fresh) draft.times.clear();
    if (!draft.times.has(exact.value)) toggle(exact.value);
    exact.value = '';
  } }, icon('plus'), t('supp.form.addTime'));
  const dayChips = reminderDays().map((d) => {
    const n = SUNDAY_FIRST.indexOf(d.code);
    const b = chip(d.short, { on: draft.days.has(n), fk: `day-${n}`, said: d.long, onClick: () => {
      if (draft.days.has(n)) draft.days.delete(n);
      else draft.days.add(n);
      b.setAttribute('aria-pressed', String(draft.days.has(n)));
    } });
    return b;
  });
  const dayRow = h('div', { class: 'remind__days', role: 'group', 'aria-label': t('remind.days'), hidden: !draft.some }, dayChips);
  const daySeg = segControl({ label: t('remind.days'), value: draft.some, options: [{ value: false, label: t('set.goals.reminders.daily') },
    { value: true, label: t('supp.form.someDays') }], onPick: (v) => { draft.some = v; dayRow.hidden = !v; } });
  const foodSeg = segControl({ label: t('supp.form.food'), value: draft.food, options: [{ value: null, label: t('supp.food.any') },
    { value: 'with', label: t('supp.food.withShort') }, { value: 'without', label: t('supp.food.withoutShort') }], onPick: (v) => { draft.food = v; } });

  // ---- more: a note, the last day, the pack
  const noteField = h('input', { class: 'input', id: ids.note, type: 'text', value: sup?.note ?? '', maxlength: String(SUPP_LIMITS.note),
    autocomplete: 'off', dataset: { fk: 'supp-note' } });
  const until = h('input', { class: 'input', id: ids.until, type: 'date', value: sup?.until ?? '', min: today, dataset: { fk: 'supp-until' } });
  const countLim = { min: 0, max: SUPP_LIMITS.stock };
  const perLim = { min: 0.25, max: SUPP_LIMITS.per };
  const count = numberField({ label: t('supp.form.left'), value: left, limits: countLim, decimals: 2, placeholder: t('wgt.sheet.optional') });
  const per = numberField({ label: t('supp.form.per'), value: sup?.stock?.per ?? 1, limits: perLim, decimals: 2 });
  const more = h('details', { class: 'supp-more', open: Boolean(sup && (sup.note || sup.until || sup.stock)) },
    h('summary', { class: 'supp-more__sum', dataset: { fk: 'supp-more' } }, h('span', null, t('supp.form.more')), icon('chevron-down')),
    h('div', { class: 'supp-form' }, count.el, per.el, h('p', { class: 'field__hint' }, t('supp.form.packHint')),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.until }, t('supp.form.until')), until),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.note }, t('supp.form.note')), noteField)));

  // ---- the label, read by the AI (only where it is set up)
  let close = null;
  let abort = null;   // one for each opening: closing the form stops the reading
  const readLabel = () => {
    const photo = photoButtons(ctx, { fk: 'supp-label', label: t('supp.label.read'), onPhoto: async (image) => {
      photo.busy(true);
      photo.say(t('supp.label.reading'));
      try {
        const r = await ctx.ai.label({ kind: 'supplement', image, signal: abort.signal });
        if (r?.name) name.value = String(r.name).slice(0, 60);
        if (typeof r?.dose === 'number' && r.dose > 0) dose.set(r.dose);
        if (DOSE_UNITS.includes(r?.unit)) {
          setUnit(r.unit);
          draft.unitChosen = true;
        }
        drawName();
        ctx.ui.toast(t('supp.label.check'), { icon: 'info' });
      } catch (e) {
        if (e?.code !== 'aborted') ctx.ui.toast(ctx.ai.errorText(e), { kind: 'error' });
      }
      photo.busy(false);
      photo.say(null);
    } });
    return photo.el;
  };

  // ---- save, put aside, delete
  let busy = false;
  const value = () => {
    const stockN = parseNumberText(count.input.value, { ...countLim, decimals: 2 }).value;
    const perN = parseNumberText(per.input.value, { ...perLim, decimals: 2 }).value ?? 1;
    const same = sup?.stock && stockN === left && perN === sup.stock.per;   // not touched: the count and its time stay
    const stock = same ? sup.stock : stockN === null ? null : { n: stockN, at: Date.now(), per: perN, pack: sup?.stock?.pack ?? (stockN || null) };
    return { ...(sup ?? {}), name: name.value, dose: readDose(dose.input.value) ?? null,
      unit: draft.unit, times: [...draft.times], days: draft.some ? [...draft.days] : null, food: draft.food, note: noteField.value,
      until: until.value || null, stock, off: sup?.off ?? false };
  };
  const put = async (next, said) => {
    if (busy) return;
    busy = true;
    const done = await putWithUndo(ctx, ctx.health.supplements, sup ? withPast(sup, next, today) : next, said, { ic: 'pill' });
    busy = false;
    if (done) close?.('saved');
  };
  /** Say what is missing right under its field, and go there. */
  const fail = (key, field, focus) => {
    err.show(key);
    field.after(err.el);
    focus.focus();
    err.el.scrollIntoView({ block: 'center' });
  };
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'supp-save' }, onClick: () => {
    if (!name.value.trim()) return fail('supp.form.noName', name, name);
    if (readDose(dose.input.value) === undefined) return fail('supp.form.badDose', dose.el, dose.input);
    if (draft.some && !draft.days.size) return fail('supp.form.noDay', dayRow, dayChips[0]);
    if (exact.value) addTime.click();   // a time typed and not added yet
    const next = value();
    return put(next, t(sup ? 'supp.toast.changed' : 'supp.toast.added', { name: next.name.trim() }));
  } }, icon('check'), t('common.save'));
  const aside = sup && h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'supp-aside' },
    onClick: () => put({ ...value(), name: name.value.trim() || sup.name, off: !sup.off }, t(sup.off ? 'supp.toast.back' : 'supp.toast.aside', { name: sup.name })) },
  icon(sup.off ? 'refresh' : 'pause'), t(sup.off ? 'supp.form.back' : 'supp.form.aside'));
  const del = sup && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'supp-delete' }, onClick: async () => {
    if (await removeWithUndo(ctx, ctx.health.supplements, sup.id, t('supp.toast.deleted', { name: sup.name }))) close?.('saved');
  } }, icon('trash'), t('wgt.sheet.delete'));
  drawName();
  drawTimes();
  const content = h('div', { class: 'supp-form' },
    !sup && ctx.ai?.ready?.() === true && readLabel(),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.name }, t('supp.form.name')), name, sugs, info),
    h('div', { class: 'supp-dose' }, dose.el, h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.unit }, t('supp.form.unit')), unit)),
    group(t('supp.form.when'), times),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.time }, t('supp.form.exact')), h('div', { class: 'supp-exact' }, exact, addTime)),
    h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('remind.days')), daySeg.el, dayRow),
    h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('supp.form.food')), foodSeg.el),
    more, aside && h('div', { class: 'supp-aside' }, aside, h('p', { class: 'field__hint' }, t('supp.form.asideHint')), del));
  const filled = () => JSON.stringify([name.value.trim(), dose.input.value, draft.unit, [...draft.times].sort(), draft.some, [...draft.days].sort(),
    draft.food, count.input.value, per.input.value, until.value, noteField.value.trim(), exact.value]);
  const start = filled();
  close = openForm(ctx, content, { title: t(sup ? 'supp.form.edit' : 'supp.form.add'), actions: [save],
    initialFocus: sup ? '.chip' : name, onClose: () => abort.abort() },
  { changes: () => (filled() === start ? null : {}), onShow: () => { abort = new AbortController(); } });
  return close;
}

/** A dose's menu: take or skip it, take it back, a new pack, change the supplement. @param {object} ctx @param {object} d dosesOn() @param {string} day */
export function openDoseSheet(ctx, d, day) {
  const { sup, dose } = d;
  let close = null;
  const act = (cls, ic, label, fk, run) => h('button', { class: cls, type: 'button', dataset: { fk }, onClick: async () => {
    close?.();
    await run();
  } }, icon(ic), label);
  const doses = ctx.health.doses.entries();
  const left = stockLeft(sup, doses);
  const lines = [[doseText(sup), planText(sup)].filter(Boolean).join(' · '), sup.note,
    left === null ? null : packText(left, stockDays(sup, doses, dayKey(Date.now())))].filter(Boolean);
  close = ctx.ui.sheet(h('div', { class: 'supp-menu' }, lines.map((x) => h('p', null, x))), { title: sup.name, actions: [
    (!dose || dose.skipped) && act('btn btn--primary btn--xl', 'check', t(day === dayKey(Date.now()) ? 'supp.take' : 'supp.took'), 'dose-take', () => answerDose(ctx, d, day)),
    !dose && act('btn btn--ghost', 'skip-forward', t('supp.skip'), 'dose-skip', () => answerDose(ctx, d, day, { skipped: true })),
    dose && act('btn btn--ghost', 'refresh', t('supp.reset'), 'dose-reset', () => removeWithUndo(ctx, ctx.health.doses, dose.id, t('supp.toast.reset', { name: sup.name }))),
    sup.stock && act('btn btn--ghost', 'plus', t('supp.pack.new'), 'dose-pack', () => openPackSheet(ctx, sup)),
    act('btn btn--text', 'edit', t('supp.form.edit'), 'dose-edit', () => openSupplementSheet(ctx, { sup })),
  ].filter(Boolean) });
  return close;
}

/** A new pack: how many it holds; they come on top of what is left. @param {object} ctx @param {object} sup */
export function openPackSheet(ctx, sup) {
  const doses = () => ctx.health.doses.entries();
  const left = stockLeft(sup, doses()) ?? 0;
  const lim = { min: 1, max: SUPP_LIMITS.stock - Math.ceil(left) };
  const field = numberField({ label: t('supp.pack.size'), value: sup.stock?.pack ?? null, limits: lim });
  const err = fieldError();
  let close = null;
  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'pack-save' }, onClick: async () => {
    const pack = parseNumberText(field.input.value, lim).value;
    if (pack === null) return err.show('supp.pack.noSize');
    const done = await putWithUndo(ctx, ctx.health.supplements, { ...sup, stock: withPack(sup, doses(), pack, Date.now()) },
      t('supp.toast.pack', { name: sup.name, left: numText(left + pack) }), { ic: 'pill' });
    if (done) close?.();
  } }, icon('check'), t('supp.pack.add'));
  close = ctx.ui.sheet(h('div', { class: 'supp-form' }, h('p', { class: 'sheet__lead' }, t('supp.pack.lead', { left: numText(left) })), field.el, err.el),
    { title: `${t('supp.pack.new')} · ${sup.name}`, actions: [save] });
  return close;
}

/** The settings: whether and how early a low pack is said; the reminders. @param {object} ctx */
export function openSupplementsSettings(ctx) {
  const s = () => ctx.settings.health.supplements;
  const save = (patch) => ctx.saveSettings({ health: { supplements: { ...s(), ...patch } } });
  const days = h('div', { class: 'chips chips--wrap' }, LOW_DAYS.map((n) => chip(t('unit.days', { n }), { on: n === s().lowDays, fk: `low-${n}`,
    onClick: (e) => {
      for (const b of days.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      save({ lowDays: n });
    } })));
  const daysField = group(t('supp.set.lowDays'), days);
  daysField.hidden = !s().lowStock;
  const low = switchControl({ label: t('supp.set.low'), checked: s().lowStock, onToggle: (on) => {
    daysField.hidden = !on;
    save({ lowStock: on });
  } });
  low.el.dataset.fk = 'supp-low';
  return ctx.ui.sheet(h('div', { class: 'supp-form' },
    h('div', { class: 'supp-switch' }, h('p', { class: 'field__label' }, t('supp.set.low')), low.el), daysField,
    h('div', { class: 'list' }, h('button', { class: 'list-row', type: 'button', dataset: { fk: 'supp-set-remind' }, onClick: () => openSupplementReminders(ctx) },
      icon('clock', 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('supp.remind.title')),
        h('span', { class: 'list-row__sub' }, suppRemindText(ctx))), icon('chevron-right', 'list-row__chev')))),
  { title: t('supp.set.title') });
}

/** The reminders row's value: at the list's times, or (4.1) that this phone does it. @param {object} ctx */
export const suppRemindText = (ctx) => t(ctx.phone?.reminders?.on('supplements') ? 'trk.remind.here' : 'supp.remind.sub');

/** The reminders: one per time of the list (its names stay out of the calendar and the notification). @param {object} ctx */
export function openSupplementReminders(ctx) {
  return openTrackerReminders(ctx, { title: t('supp.remind.title'), lead: t('supp.remind.lead'), hash: '#/supplements', event: t('supp.remind.event'),
    file: t('supp.remind.file'), empty: t('supp.remind.empty'), slots: () => reminderSlots(ctx.health.supplements.entries(), dayKey(Date.now())),
    phone: { name: 'supplements', lead: t('supp.remind.lead.app') } }).close;
}

/** The links to EFSA's tables. */
export const efsaLinks = () => [['ref', 'supp.efsa.srcRef'], ['upper', 'supp.efsa.srcUpper']].map(([id, key]) => h('a', { class: 'supp-src',
  href: EFSA_LINKS[id], target: '_blank', rel: 'noopener', dataset: { fk: `efsa-${id}` } }, icon('external'), h('span', null, t(key))));

/** A sum above the level as one calm sentence. @param {{ id: string, amount: number, upper: number, unit: string, safe: boolean }} x */
export const aboveText = (x) => t(x.safe ? 'supp.above.safe' : 'supp.above.upper', { name: t(`supp.nut.${x.id}`),
  amount: amountText(x.amount, x.unit), upper: amountText(x.upper, x.unit) });
