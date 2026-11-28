// My equipment (2.1 H5; UX_SPEC §5.15, PLAN §3.3, §4.4, ARCHITECTURE §10 D33): the sheet (.sheet--equipment) opened
// from Settings › Strength (2.1 H6's row), the Workouts tab's ⋯ and the catalogue's ⋯ — switches Mat · Chair or bench ·
// Door anchor; Bands and Mini-bands (a switch each: "I have them" — the 2.0 chips' answer — then the rows: a drawn
// colour dot, "Red · Medium · 15–35 lb", edit and delete; "+ Add a band": 9 colour chips, 5 strengths, an optional
// label); Dumbbells and Kettlebells (a switch each, then the weight chips + Other…, "I have them in pairs"). Every change
// saves at once through ctx.library.update(fn) (js/core/library.js validateEquipment); the 2.0 chips' answers are kept:
// the switches are their `kinds`, and nothing is answered until the rider taps. Copy: `equipSheet.*` (the H5 block of
// js/i18n/en.js), the names `equip.*` and `band.*` (F1's); weights through format.fmtLoad, never a literal unit.
// The pure rules are exported for tests/editor-ui.test.mjs. Styles css/editor.css.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { switchControl, uid } from './controls.js';
import { fmtLoad, isNum, lbToKg } from '../core/format.js';
import { BAND_COLOURS, BAND_LEVELS, LIBRARY_LIMITS, emptyEquipment, validateEquipment } from '../core/library.js';
import { EQUIPMENT } from '../core/exercises.js';
import { weightStep } from '../core/strength-draft.js';
import { kindOn } from '../core/strength.js';
import { bandWords, valueStepper } from './strength-editor.js';

const LIM = LIBRARY_LIMITS;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const round2 = (v) => Math.round(v * 100) / 100;
/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** The weight chips of PLAN §4.4, in the units shown (imperial: pounds, stored in kg). */
export const WEIGHT_CHIPS = Object.freeze({
  dumbbells: Object.freeze({ metric: Object.freeze([2, 4, 6, 8, 10, 12, 15, 20, 24]),
    imperial: Object.freeze([5, 10, 15, 20, 25, 30, 35, 40, 50]) }),
  kettlebells: Object.freeze({ metric: Object.freeze([4, 6, 8, 12, 16, 20, 24, 32]),
    imperial: Object.freeze([9, 13, 18, 26, 35, 44, 53, 70]) }),
});

/** The sheet's kinds, in its order, with their lists (the band switches show their rows). */
const KIND_LISTS = Object.freeze({ band: 'bands', miniband: 'minibands', dumbbell: 'dumbbells', kettlebell: 'kettlebells' });

/** A band's label: at most 20 typed characters (PLAN §4.4; the library keeps up to 24). */
export const BAND_LABEL_MAX = 20;

// ---- pure rules (tests/editor-ui.test.mjs) -----------------------------------------------------------------------

/**
 * A chip's weight in kg: the number itself in metric, pounds turned into kg (to 0.01 kg, so the pound value reads back
 * whole) in imperial.
 * @param {number} value in the units shown
 * @param {'metric'|'imperial'} units
 * @returns {number}
 */
export function chipKg(value, units) {
  return round2(units === 'imperial' ? lbToKg(value) : value);
}

const sameKg = (a, b) => Math.abs(a - b) < 0.005;

/**
 * The weight chips of a list: the preset chips and the rider's own values ("Other…"), lightest first, each pressed
 * when it is his.
 * @param {number[]} stored kg (equipment.dumbbells / kettlebells)
 * @param {'dumbbells'|'kettlebells'} which
 * @param {'metric'|'imperial'} units
 * @returns {{ kg: number, pressed: boolean }[]}
 */
export function weightChips(stored, which, units) {
  const mine = list(stored).filter((v) => isNum(v) && v > 0);
  const preset = (WEIGHT_CHIPS[which]?.[units === 'imperial' ? 'imperial' : 'metric'] ?? []).map((v) => chipKg(v, units));
  const all = [...preset];
  for (const v of mine) if (!all.some((x) => sameKg(x, v))) all.push(v);
  return all.sort((a, b) => a - b).map((kg) => ({ kg, pressed: mine.some((v) => sameKg(v, kg)) }));
}

/**
 * A weight chip's tap: the weight in or out of the list (at most `cap` weights: a full list takes no more).
 * @param {number[]} stored
 * @param {number} kg
 * @param {number} cap
 * @returns {number[]}
 */
export function toggleWeight(stored, kg, cap) {
  const mine = list(stored).filter(isNum);
  if (mine.some((v) => sameKg(v, kg))) return mine.filter((v) => !sameKg(v, kg));
  return mine.length >= cap ? mine : [...mine, kg].sort((a, b) => a - b);
}

/**
 * My equipment with a kind switched on or off: the kinds the rider has (EQUIPMENT order; none left → 'none', body
 * weight only, still an answer, so the first-visit card never comes back); a kind's list is kept while it is off.
 * @param {object|null} equipment
 * @param {'band'|'miniband'|'dumbbell'|'kettlebell'} kind
 * @param {boolean} on
 * @returns {object}
 */
export function setKind(equipment, kind, on) {
  const eq = isObj(equipment) ? equipment : emptyEquipment();
  const have = new Set(list(eq.kinds).filter((k) => k !== 'none'));
  if (on) have.add(kind); else have.delete(kind);
  const kinds = EQUIPMENT.filter((k) => k !== 'none' && have.has(k));
  return { ...eq, kinds: kinds.length ? kinds : ['none'] };
}

/**
 * My equipment with a prop switched on or off; "Chair or bench" is both.
 * @param {object|null} equipment
 * @param {'mat'|'chair'|'door'} prop
 * @param {boolean} on
 * @returns {object}
 */
export function setProp(equipment, prop, on) {
  const eq = isObj(equipment) ? equipment : emptyEquipment();
  const these = prop === 'chair' ? ['chair', 'bench'] : [prop];
  const props = list(eq.props).filter((p) => !these.includes(p));
  const kinds = list(eq.kinds).length ? eq.kinds : ['none'];   // a first answer: body weight only, unless said
  return { ...eq, kinds, props: on ? [...props, ...these] : props };
}

/** Whether a prop switch is on ("Chair or bench": either). */
export function hasProp(equipment, prop) {
  const props = list(equipment?.props);
  return prop === 'chair' ? props.includes('chair') || props.includes('bench') : props.includes(prop);
}

/**
 * The first free band id ('b1'…'b8', mini-bands 'm1'…'m6'), or null when the list is full.
 * @param {object[]} bands
 * @param {{ mini?: boolean }} [opts]
 * @returns {string|null}
 */
export function nextBandId(bands, { mini = false } = {}) {
  const used = new Set(list(bands).map((b) => b?.id));
  const cap = mini ? LIM.minibands : LIM.bands;
  for (let n = 1; n <= cap; n += 1) if (!used.has(`${mini ? 'm' : 'b'}${n}`)) return `${mini ? 'm' : 'b'}${n}`;
  return null;
}

/**
 * My equipment with a band saved (in its place when its id is there, else at the end; a full list takes no more),
 * and the kind switched on.
 * @param {object|null} equipment
 * @param {{ id: string, level: number, colour: string|null, label?: string }} band
 * @param {{ mini?: boolean }} [opts]
 * @returns {object}
 */
export function putBand(equipment, band, { mini = false } = {}) {
  const eq = isObj(equipment) ? equipment : emptyEquipment();
  const key = mini ? 'minibands' : 'bands';
  const bands = list(eq[key]).slice();
  const i = bands.findIndex((b) => b?.id === band.id);
  const value = { id: band.id, level: band.level, colour: band.colour ?? null,
    label: Array.from(String(band.label ?? '').trim()).slice(0, BAND_LABEL_MAX).join('') };
  if (i >= 0) bands[i] = value;
  else if (bands.length < (mini ? LIM.minibands : LIM.bands)) bands.push(value);
  return setKind({ ...eq, [key]: bands }, mini ? 'miniband' : 'band', true);
}

/**
 * My equipment without one band, and what Undo needs.
 * @param {object|null} equipment
 * @param {string} id
 * @param {{ mini?: boolean }} [opts]
 * @returns {{ equipment: object, removed: object|null, index: number }}
 */
export function removeBand(equipment, id, { mini = false } = {}) {
  const eq = isObj(equipment) ? equipment : emptyEquipment();
  const key = mini ? 'minibands' : 'bands';
  const bands = list(eq[key]).slice();
  const index = bands.findIndex((b) => b?.id === id);
  if (index < 0) return { equipment: eq, removed: null, index: -1 };
  const [removed] = bands.splice(index, 1);
  return { equipment: { ...eq, [key]: bands }, removed, index };
}

/**
 * Undo of removeBand: the band back at its place, unless its id was taken or the list is full meanwhile (then null).
 * @param {object|null} equipment
 * @param {object} removed
 * @param {number} index
 * @param {{ mini?: boolean }} [opts]
 * @returns {object|null}
 */
export function restoreBand(equipment, removed, index, { mini = false } = {}) {
  const eq = isObj(equipment) ? equipment : emptyEquipment();
  const key = mini ? 'minibands' : 'bands';
  const bands = list(eq[key]).slice();
  if (!isObj(removed) || bands.some((b) => b?.id === removed.id) || bands.length >= (mini ? LIM.minibands : LIM.bands)) {
    return null;
  }
  bands.splice(Math.min(Math.max(0, index), bands.length), 0, removed);
  return { ...eq, [key]: bands };
}

/** The first colour no band of the list has yet (a new band's preset), else the first colour. */
export function freeColour(bands) {
  const used = new Set(list(bands).map((b) => b?.colour));
  return BAND_COLOURS.find((c) => !used.has(c)) ?? BAND_COLOURS[0];
}

/**
 * The value of the My equipment row (Settings › Strength) and of the hub's Strength line: "3 bands · 4 dumbbells", or
 * "Body weight only" when nothing is listed. A kind the rider has without listing any (the 2.0 chips) says its word
 * ("Bands · 4 dumbbells", "1 band · dumbbells"); a kind switched off keeps its list for later and is not counted
 * (strength.kindOn: equipment that names no kind yet counts its lists).
 * @param {object|null} equipment kv 'library'.equipment (validateEquipment)
 * @returns {string}
 */
export function equipmentRowValue(equipment) {
  const eq = validateEquipment(equipment);
  const parts = [];
  for (const [kind, key] of Object.entries(KIND_LISTS)) {
    if (!kindOn(eq, kind)) continue;
    const n = list(eq[key]).length;
    if (n) parts.push({ key: `equipSheet.sum.${key}`, params: { n } });
    else if (eq.kinds.includes(kind)) {
      // its word alone: capitalised when it starts the line (the sheet's own "Bands"), as the row's other values are
      parts.push({ key: parts.length ? `wt.kinds.${kind}` : `equipSheet.${key}` });
    }
  }
  if (!parts.length) return t('equipSheet.sum.none');
  return text(parts.slice(1).reduce((a, b) => ({ key: 'equipSheet.sum.two', params: { a, b } }), parts[0]));
}

// ---- the sheet ---------------------------------------------------------------------------------------------------

/** Save a change of My equipment (ctx.library.update, serialized; it emits 'library'); a refusal says why. */
async function saveEquipment(ctx, change) {
  try {
    await ctx.library.update((lib) => {
      lib.equipment = change(validateEquipment(lib.equipment));
    });
    return true;
  } catch (err) {
    console.warn('[equipment] not saved', err);
    ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : err?.code === 'too-big' ? 'wt.kit.full'
      : 'err.generic'), { kind: 'error' });
    return false;
  }
}

/** A switch row (`.list-row--static` with a `.switch`; the row's tap toggles it). */
function switchRow(title, checked, onToggle, fk) {
  const sw = switchControl({ label: title, checked, onToggle });
  sw.el.dataset.fk = fk;
  const row = h('div', { class: 'list-row list-row--static sed-switch' },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)), sw.el);
  row.addEventListener('click', (e) => { if (!sw.el.contains(e.target)) sw.el.click(); });
  return row;
}

/**
 * Open the sheet.
 * @param {object} ctx app context (ctx.library, ctx.settings for the units)
 * @param {{ onClose?: () => void }} [opts]
 * @returns {() => void} close
 */
export function openEquipmentSheet(ctx, { onClose } = {}) {
  const units = () => (ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');
  const eq = () => validateEquipment(ctx.library?.get?.()?.equipment);
  const readOnly = () => ctx.library?.get?.()?.readOnly === true;
  const body = h('div', { class: 'eqs' });
  const st = { child: null, offs: [], alive: true };
  const save = (change) => (readOnly() ? (ctx.ui?.toast?.(t('wt.kit.readonly'), { kind: 'error' }), Promise.resolve(false))
    : saveEquipment(ctx, change));

  const bandRows = (kind) => {
    const mini = kind === 'miniband';
    const bands = list(eq()[mini ? 'minibands' : 'bands']);
    const full = bands.length >= (mini ? LIM.minibands : LIM.bands);
    return [
      bands.length > 0 && h('div', { class: 'list eqs-bands' }, bands.map((b) => {
        const words = text(bandWords(b, { label: true }));
        return h('div', { class: 'list-row list-row--static eqs-band', dataset: { band: b.id } },
          h('span', { class: 'sed-dot sed-dot--lg', dataset: { colour: b.colour ?? 'none' }, 'aria-hidden': 'true' }),
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, words)),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('equipSheet.editBand', { band: words }),
            dataset: { fk: `edit-${b.id}` }, onClick: () => openBand(kind, b) }, icon('edit')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('equipSheet.deleteBand', { band: words }),
            dataset: { fk: `delete-${b.id}` }, onClick: () => deleteBand(kind, b) }, icon('trash')));
      })),
      full ? h('p', { class: 'dq' }, icon('info'), h('span', null, t(mini ? 'equipSheet.minibandsFull' : 'equipSheet.bandsFull')))
        : h('button', { class: 'btn btn--ghost btn--sm eqs-add', type: 'button', dataset: { fk: `add-${kind}` },
          onClick: () => openBand(kind, null) }, icon('plus'), t(mini ? 'equipSheet.addMiniband' : 'equipSheet.addBand')),
    ];
  };

  const weightRows = (kind) => {
    const key = KIND_LISTS[kind];
    const u = units();
    const cap = kind === 'dumbbell' ? LIM.dumbbells : LIM.kettlebells;
    const chips = weightChips(eq()[key], key, u);
    const full = list(eq()[key]).length >= cap;
    return [
      h('div', { class: 'chips chips--wrap eqs-chips', role: 'group', 'aria-label': t(`equipSheet.${key}`) },
        chips.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(c.pressed),
          'aria-disabled': String(!c.pressed && full), dataset: { fk: `w-${kind}-${c.kg}` }, onClick: () => {
            if (!c.pressed && full) return;
            save((e) => ({ ...e, [key]: toggleWeight(e[key], c.kg, cap) }));
          } }, fmtLoad(c.kg, u))),
        !full && h('button', { class: 'chip eqs-other', type: 'button', dataset: { fk: `other-${kind}` },
          onClick: () => openOther(kind) }, icon('plus'), t('equipSheet.other'))),
      full && h('p', { class: 'dq' }, icon('info'), h('span', null, t('equipSheet.weightsFull'))),
      kind === 'dumbbell' && h('div', { class: 'list' }, switchRow(t('equipSheet.pairs'), eq().pairs !== false,
        (on) => save((e) => ({ ...e, pairs: on })), 'pairs')),
    ];
  };

  const draw = () => {
    if (!st.alive) return;
    const active = globalThis.document?.activeElement;
    const fk = active && body.contains(active) ? active.dataset?.fk ?? null : null;
    const e = eq();
    const kinds = new Set(e.kinds);
    const section = (kind, title) => {
      const on = kinds.has(kind);
      return h('section', { class: 'eqs-sec', dataset: { kind } },
        h('div', { class: 'list' }, switchRow(title, on, (v) => save((x) => setKind(x, kind, v)), `kind-${kind}`)),
        on && h('div', { class: 'eqs-sec__body' }, kind === 'band' || kind === 'miniband' ? bandRows(kind) : weightRows(kind)));
    };
    body.replaceChildren(...[
      h('p', { class: 'sheet__lead' }, t('equipSheet.lead')),
      readOnly() && h('p', { class: 'dq' }, icon('warning'), h('span', null, t('wt.kit.readonly'))),
      h('div', { class: 'list' },
        switchRow(t('equip.mat'), hasProp(e, 'mat'), (v) => save((x) => setProp(x, 'mat', v)), 'prop-mat'),
        switchRow(t('equipSheet.chair'), hasProp(e, 'chair'), (v) => save((x) => setProp(x, 'chair', v)), 'prop-chair'),
        switchRow(t('equipSheet.door'), hasProp(e, 'door'), (v) => save((x) => setProp(x, 'door', v)), 'prop-door')),
      section('band', t('equipSheet.bands')),
      section('miniband', t('equipSheet.minibands')),
      section('dumbbell', t('equipSheet.dumbbells')),
      section('kettlebell', t('equipSheet.kettlebells'))].filter(Boolean));
    if (fk) body.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
  };

  const deleteBand = async (kind, band) => {
    const mini = kind === 'miniband';
    let undo = null;
    const ok = await save((e) => {
      const r = removeBand(e, band.id, { mini });
      undo = r;
      return r.equipment;
    });
    if (!ok || !undo?.removed) return;
    body.querySelector(`[data-fk="add-${kind}"]`)?.focus?.({ preventScroll: true });
    ctx.ui?.toast?.(t('equipSheet.bandRemoved'), { action: { label: t('common.undo'), onClick: () => {
      save((e) => restoreBand(e, undo.removed, undo.index, { mini }) ?? e);
    } } });
  };

  const openBand = (kind, band) => {
    st.child?.('replaced');
    const mini = kind === 'miniband';
    const e = eq();
    const id = band?.id ?? nextBandId(e[mini ? 'minibands' : 'bands'], { mini });
    if (!id) return;
    const pick = { colour: band?.colour ?? freeColour(e[mini ? 'minibands' : 'bands']), level: band?.level ?? 3 };
    const colourId = uid('eqs-c');
    const levelId = uid('eqs-l');
    const labelId = uid('eqs-label');
    const chipSet = (values, labelOf, current, onPick, labelledBy, dot) => {
      const buttons = values.map((v) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(v === current()),
        dataset: { value: String(v) }, onClick: () => {
          onPick(v);
          for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === String(current())));
        } }, dot && h('span', { class: 'sed-dot', dataset: { colour: v }, 'aria-hidden': 'true' }), labelOf(v)));
      return h('div', { class: 'chips chips--wrap eqs-chips', role: 'group', 'aria-labelledby': labelledBy }, buttons);
    };
    const input = h('input', { class: 'input', id: labelId, type: 'text', maxlength: String(BAND_LABEL_MAX),
      autocomplete: 'off', enterkeyhint: 'done', value: band?.label ?? '' });
    const ok = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'band-save' } },
      icon('check'), t('common.save'));
    let close = () => {};
    ok.addEventListener('click', async () => {
      const saved = await save((x) => putBand(x, { id, colour: pick.colour, level: pick.level, label: input.value }, { mini }));
      if (saved) close('done');
    });
    close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'eqs-band-form' },
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: colourId }, t('equipSheet.colour')),
        chipSet(BAND_COLOURS, (c) => t(`band.color.${c}`), () => pick.colour, (c) => { pick.colour = c; }, colourId, true)),
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: levelId }, t('equipSheet.strength')),
        chipSet(BAND_LEVELS, (n) => t(`band.level.${n}`), () => pick.level, (n) => { pick.level = n; }, levelId, false)),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: labelId }, t('equipSheet.label')), input,
        h('p', { class: 'field__hint' }, t('equipSheet.labelHint')))), {
      title: t(band ? (mini ? 'equipSheet.editMiniband' : 'equipSheet.editBandTitle')
        : (mini ? 'equipSheet.addMiniband' : 'equipSheet.addBand')),
      cls: 'sheet--eqs-band', actions: ok,
      onClose: () => { if (st.child === close) st.child = null; },
    });
    st.child = close;
  };

  const openOther = (kind) => {
    st.child?.('replaced');
    const key = KIND_LISTS[kind];
    const u = units();
    const step = ctx.settings?.strength?.weightStep ?? 1;
    const cap = kind === 'dumbbell' ? LIM.dumbbells : LIM.kettlebells;
    const range = kind === 'dumbbell' ? LIM.dumbbellKg : LIM.kettlebellKg;
    const labelId = uid('eqs-o');
    let kg = list(eq()[key]).at(-1) ?? chipKg(WEIGHT_CHIPS[key][u][0], u);
    const stepper = valueStepper({ labelledBy: labelId, value: kg, format: (v) => fmtLoad(v, u),
      next: (v, dir) => Math.min(range.max, Math.max(range.min, weightStep(v, dir, { step, units: u }))),
      onChange: (v) => { kg = v; } });
    const ok = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'other-add' } },
      icon('plus'), t('equipSheet.otherAdd'));
    let close = () => {};
    ok.addEventListener('click', async () => {
      const saved = await save((e) => {
        const mine = list(e[key]);
        return mine.some((v) => sameKg(v, kg)) ? e : { ...e, [key]: toggleWeight(mine, kg, cap) };
      });
      if (saved) close('done');
    });
    close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'field' },
      h('span', { class: 'field__label', id: labelId }, t(`equipSheet.${key}`)), stepper.el), {
      title: t('equipSheet.otherTitle'), cls: 'sheet--eqs-other', actions: ok,
      onClose: () => {
        stepper.destroy();
        if (st.child === close) st.child = null;
      },
    });
    st.child = close;
  };

  draw();
  if (typeof ctx.events?.on === 'function') st.offs.push(ctx.events.on('library', () => draw()));
  const close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, {
    title: t('equipSheet.title'), cls: 'sheet--equipment', base: true,
    onClose: (reason) => {
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
      try { onClose?.(reason); } catch (err) { console.error('[equipment] onClose', err); }
    },
  });
  return close;
}
