// Blood results: their words, the sheet to add or change one, and the section of the Vitamins page (4.9, ARCHITECTURE §10
// D72, docs/health/setup.md). What the rider types is what stands on the paper: the test, the value and its unit, the
// laboratory's own range, the day. Momentum only says whether the value lies inside, below or above that range — never what
// it means, never a dose. For adults whose age is known; never in a link, a picture or a question to an AI.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { EN_DASH, decimal, fmtDate } from '../core/format.js';
import { isMinor } from '../core/health-age.js';
import { LAB_LIMITS, LAB_TESTS, LAB_UNITS, cleanLab, labState } from '../core/labs.js';
import { ageOn } from '../core/settings.js';
import { fieldError, parseNumberText, uid } from './controls.js';
import { info, picks, question } from './setup-parts.js';
import { logRow, putWithUndo, removeWithUndo, section } from './tracker-parts.js';
import { isoDay, openBirthDateSheet } from './weight-sheets.js';

const num = (v) => decimal(String(v));
/** The results the page shows before "Show all". */
const SHOWN = 6;

const testName = (id) => t({ vitD: 'supp.sug.vitD', b12: 'supp.sug.vitB12' }[id] ?? `labs.test.${id}`);
/** The test's name: the app's, or the rider's own. */
export const labName = (e) => (e.test === 'own' ? e.name : testName(e.test));
/** "30 ng/mL". */
export const labValue = (e) => [num(e.value), e.unit].filter(Boolean).join(' ');
/** The laboratory's range: "20–50", "from 20", "up to 50", '' without one. */
export function labRange(e) {
  if (e.low !== null && e.high !== null) return `${num(e.low)}${EN_DASH}${num(e.high)}`;
  if (e.low !== null) return t('labs.from', { n: num(e.low) });
  return e.high !== null ? t('labs.upTo', { n: num(e.high) }) : '';
}
/** Where it lies, in words, with the range behind it. */
export function labStateText(e) {
  const state = labState(e);
  return state ? t(`labs.state.${state}`, { range: labRange(e) }) : t('labs.state.none');
}

/** A result as a row: its name and value, where it lies, the day. */
export const labRow = (e, { fk, onClick = null }) => logRow({ ic: 'drop', title: t('labs.row', { name: labName(e), value: labValue(e) }), sub: labStateText(e),
  value: fmtDate(e.at, 'short'), fk, onClick });

/**
 * The sheet of one result.
 * @param {object} ctx app context
 * @param {{ entry?: object|null, now?: number, save: (entry: object) => unknown, remove?: ((entry: object) => unknown)|null }} o
 *   save, remove: what the caller does with it (the log on the Vitamins page, the answers in the setup)
 */
export function openLabSheet(ctx, { entry = null, now = Date.now(), save, remove = null }) {
  const draft = { test: entry?.test ?? 'vitD' };
  const ids = { name: uid('lname'), value: uid('lval'), unit: uid('lunit'), low: uid('llow'), high: uid('lhigh'), day: uid('lday') };
  const err = fieldError();
  const field = (id, label, input) => h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input);
  const numInput = (id, value, fk) => h('input', { class: 'input', id, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: value === null || value === undefined ? '' : num(value),
    'aria-describedby': err.el.id, dataset: { fk } });
  const value = numInput(ids.value, entry?.value, 'lab-value');
  const low = numInput(ids.low, entry?.low, 'lab-low');
  const high = numInput(ids.high, entry?.high, 'lab-high');
  const name = h('input', { class: 'input', id: ids.name, type: 'text', maxlength: String(LAB_LIMITS.name), autocomplete: 'off', value: entry?.name ?? '',
    dataset: { fk: 'lab-name' } });
  const nameField = field(ids.name, t('labs.name'), name);
  const day = h('input', { class: 'input', id: ids.day, type: 'date', value: isoDay(entry?.at ?? now), max: isoDay(now), dataset: { fk: 'lab-day' } });
  const unitSlot = h('div', { class: 'field' });
  const iron = info(t('labs.iron'), { kind: 'care', ic: 'warning' });
  let unit = null;
  const draw = () => {
    const own = draft.test === 'own';
    nameField.hidden = !own;
    iron.hidden = draft.test !== 'ferritin';
    const was = unit?.value ?? entry?.unit ?? '';
    const units = LAB_UNITS[draft.test];
    unit = own ? h('input', { class: 'input', id: ids.unit, type: 'text', maxlength: String(LAB_LIMITS.unit), autocomplete: 'off', autocapitalize: 'none', value: was, dataset: { fk: 'lab-unit' } })
      : h('select', { class: 'input', id: ids.unit, dataset: { fk: 'lab-unit' } },
        (units.includes(was) || !was || entry?.test !== draft.test ? units : [was, ...units]).map((u) => h('option', { value: u, selected: u === was }, u)));
    unitSlot.replaceChildren(h('label', { class: 'field__label', for: ids.unit }, t('labs.unit')), unit);
  };
  const tests = picks({ options: LAB_TESTS.map((id) => ({ value: id, label: testName(id) })), value: draft.test, chips: true, fk: 'lab-test', onChange: (id) => {
    draft.test = id;
    draw();
  } });
  draw();
  const read = (input) => parseNumberText(input.value, { min: 0, max: LAB_LIMITS.value, decimals: 4 }).value;
  let close = null;
  let busy = false;
  const done = async (fn, x) => {
    if (busy) return;
    busy = true;
    try {
      if (await fn(x) !== false) close?.('done');
    } finally {
      busy = false;
    }
  };
  const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'lab-save' }, onClick: () => {
    const v = read(value);
    if (draft.test === 'own' && !name.value.trim()) {
      err.show('labs.need.name');
      name.focus();
      return;
    }
    if (v === null) {
      err.show('labs.need.value');
      value.focus();
      return;
    }
    const [from, to] = [read(low), read(high)];
    if (from !== null && to !== null && from >= to) {
      err.show('labs.need.range');
      low.focus();
      return;
    }
    const [y, m, d] = (day.value || isoDay(now)).split('-').map(Number);
    const same = entry && isoDay(entry.at) === day.value;
    const at = same ? entry.at : Math.min(now, new Date(y, m - 1, d, 12).getTime());
    const x = cleanLab({ id: entry?.id ?? 'new', at, test: draft.test, name: name.value, value: v, unit: unit.value, low: from, high: to });
    if (x) done(save, entry ? x : { ...x, id: undefined });
  } }, icon('check'), t('common.save'));
  const gone = entry && remove ? h('button', { class: 'btn btn--text btn--danger', type: 'button', dataset: { fk: 'lab-delete' }, onClick: () => done(remove, entry) },
    icon('trash'), t('wgt.sheet.delete')) : null;
  close = ctx.ui.sheet(h('div', { class: 'stack lab-sheet' },
    question(t('labs.test'), tests.el), nameField,
    h('div', { class: 'setup-two' }, field(ids.value, t('labs.value'), value), unitSlot),
    question(t('labs.range'), h('div', { class: 'setup-two' }, field(ids.low, t('setup.from'), low), field(ids.high, t('setup.to'), high))),
    field(ids.day, t('labs.day'), day), err.el, iron, info(t('labs.note'))),
  { title: t(entry ? 'labs.edit.title' : 'labs.add'), actions: [go, gone].filter(Boolean) });
  return close;
}

/** Add or change a result of the log, with Undo. */
export function openLab(ctx, entry = null) {
  const store = ctx.health.labs;
  return openLabSheet(ctx, { entry, save: async (x) => (await putWithUndo(ctx, store, x, t(entry ? 'labs.toast.saved' : 'labs.toast.added'))) !== null,
    remove: (x) => removeWithUndo(ctx, store, x.id, t('labs.toast.deleted')) });
}

/**
 * The section of the Vitamins page: the results, newest first, and the way to add one; nothing under 18 (D60). Without a
 * known age it asks for the date of birth.
 * @param {object} ctx @param {{ all: boolean, onAll: () => void, now?: number }} o all: every result is shown
 * @returns {HTMLElement|null}
 */
export function labsSection(ctx, { all, onAll, now = Date.now() }) {
  if (isMinor(ctx.settings, now)) return null;
  const entries = [...ctx.health.labs.entries()].reverse();
  const body = [];
  if (entries.length) {
    const some = all ? entries : entries.slice(0, SHOWN);
    body.push(h('div', { class: 'list' }, some.map((e) => labRow(e, { fk: `lab-${e.id}`, onClick: () => openLab(ctx, e) }))));
    if (entries.length > some.length) body.push(h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'lab-all' }, onClick: onAll }, t('wgt.log.all', { n: entries.length })));
    if (some.some((e) => ['below', 'above'].includes(labState(e)))) body.push(info(t('labs.doctor')));
  } else body.push(h('p', { class: 'field__hint' }, t('labs.lead')));
  body.push(ageOn(ctx.settings.profile, now) !== null ? h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'lab-add' }, onClick: () => openLab(ctx) }, icon('plus'), t('labs.add'))
    : h('div', { class: 'stack' }, info(t('labs.age')), h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'lab-born' },
      onClick: () => openBirthDateSheet(ctx, { save: (patch) => ctx.saveSettings(patch) }) }, icon('calendar'), t('set.you.born'))));
  body.push(h('p', { class: 'field__hint' }, t('labs.where')));
  return section(t('labs.title'), body, { id: 'labs' });
}
