// Body measurements' words and sheet (4.7, UX_SPEC §7.79, docs/health/measures.md): body fat in words ("about 24 %", and
// the one sentence that stands beside BMI), read the same way by the Measurements page, the Weight page and Today; and the
// sheet to add or change a measuring: the usual places and those of the last time at once, the others under "More
// places", nothing required but one value, and above them, for the field in use, where the tape goes. The log keeps cm.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { UI_LOCALE, decimal, fmtPct } from '../core/format.js';
import { DAY_MS } from '../core/day.js';
import { CHANGE_DAYS, PLACES, fieldOf, openPlaces, valuesOf } from '../core/measures.js';
import { bmiCase, bodyFat, currentWeight } from '../core/body-fat.js';
import { LIMITS, knownHeight } from '../core/settings.js';
import { bmiOf } from '../core/weight.js';
import { fieldError, numberField, parseNumberText, uid } from './controls.js';
import { putWithUndo, removeWithUndo, whenField } from './tracker-parts.js';
import { tapeFigure } from './tape-figure.js';
import { unitsOf } from './height-sheets.js';
import { CM_PER_IN, lenLimits, lenText, lenUnit, rangeGuard } from './weight-sheets.js';

// ---- words ----------------------------------------------------------------------------------------------------------

/** A share of body fat as every page shows it, a whole number: "24 %". @param {number} pct */
export const pctText = (pct) => fmtPct(Math.round(pct) / 100);

const whole = (v) => String(v).replace(/ /g, '\u00a0');   // a number never leaves its unit, a day never its month

/** t(), with each value kept in one piece on narrow screens. @param {string} key @param {Record<string, string|number>} values */
export const sentence = (key, values) => t(key, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, whole(v)])));

/** "Waist 88 cm". @param {string} place @param {number} cm @param {string} units */
export const placeText = (place, cm, units) => `${t(`msr.place.${place}`)} ${whole(lenText(cm, units))}`;

/** A day of the last months: "3 Nov". @param {number} ms */
export const shortDay = (ms) => new Intl.DateTimeFormat(UI_LOCALE, { day: 'numeric', month: 'short' }).format(new Date(ms));

/** The rider's body fat (bodyFat's result) from the profile and the two logs. @param {object} ctx @param {number} now */
export const fatOfRider = (ctx, now) => bodyFat({ profile: ctx.settings?.profile, weights: ctx.weights?.get?.(),
  measures: ctx.health?.measures?.entries(), now });

/**
 * What BMI alone cannot say, in one sentence, or null: today's BMI beside an estimate of the last 90 days.
 * @param {object} ctx @param {ReturnType<typeof bodyFat>} fat fatOfRider() @param {number} now
 */
export function caseText(ctx, fat, now) {
  const profile = ctx.settings?.profile;
  if (!fat.latest || now - fat.latest.at > CHANGE_DAYS * DAY_MS) return null;
  const bmi = bmiOf(currentWeight(ctx.weights?.get?.(), profile)?.kg, knownHeight(profile));
  const kind = bmiCase(bmi, fat.latest.pct, profile.sex);
  return kind && t(`msr.case.${kind}`, { bmi: decimal(bmi.toFixed(1)), pct: pctText(fat.latest.pct) });
}

// ---- the sheet -------------------------------------------------------------------------------------------------------

const toUnit = (cm, units) => Math.round((units === 'imperial' ? cm / CM_PER_IN : cm) * 10) / 10;
const toCm = (v, units) => (v === null ? null : units === 'imperial' ? v * CM_PER_IN : v);

/** One place's field: its length in the rider's unit, the last one pale in it; `how`: where the tape goes, drawn and in words. */
function placeField({ place, entry, last, units, onMessage }) {
  const limits = lenLimits(units, LIMITS[fieldOf(place)]);
  const cm = entry?.[fieldOf(place)] ?? null;
  const { el, input } = numberField({ label: `${t(`msr.place.${place}`)} (${t(`wgt.unit.${lenUnit(units)}`)})`, limits, decimals: 1,
    value: cm === null ? null : toUnit(cm, units), placeholder: last === null ? null : lenText(last, units), onMessage });
  const words = h('span', { id: uid('how') }, t(place === 'waist' ? 'wgt.waist.how' : `msr.how.${place}`));
  const start = input.value;
  input.dataset.fk = `msr-${place}`;
  input.enterKeyHint = 'next';
  input.setAttribute('aria-describedby', `${words.id} ${input.getAttribute('aria-describedby')}`);
  return { place, el, input,
    how: h('div', { class: 'msr-how__one' }, tapeFigure(place), h('p', { class: 'field__hint' }, h('b', null, t(`msr.place.${place}`)), words)),
    // a value left as it was keeps its millimetres: inches with one decimal would move it a little at every save
    read: () => (input.value === start ? cm : toCm(parseNumberText(input.value, { ...limits, decimals: 1 }).value, units)) };
}

/**
 * Add or change a measuring. Enter goes to the next place. The weigh-ins' own waists are changed in the weigh-in sheet.
 * @param {object} ctx @param {{ entry?: object|null, focus?: string|null, now?: number, openSheet?: Function }} [o]
 *   focus: the place to start with (default: the first one, or the first that the entry holds)
 */
export function openMeasureSheet(ctx, { entry = null, focus = null, now = Date.now(), openSheet = ctx.ui.sheet } = {}) {
  const units = unitsOf(ctx);
  const store = ctx.health.measures;
  const open = openPlaces(entry ?? store.entries().at(-1) ?? null);
  const guard = rangeGuard();
  const err = fieldError();
  const when = whenField({ at: entry?.at ?? now, now });
  const lastOf = (place) => (entry ? null : valuesOf(place, ctx.weights?.get?.(), store.entries()).at(-1)?.cm ?? null);
  const fields = PLACES.map((place) => placeField({ place, entry, last: lastOf(place), units, onMessage: guard.watch(place) }));
  const [first, rest] = [fields.filter((f) => open.includes(f.place)), fields.filter((f) => !open.includes(f.place))];
  const more = rest.length > 0 && h('details', { class: 'explain__how msr-more' }, h('summary', { dataset: { fk: 'msr-more' } }, t('msr.more')),
    h('div', { class: 'msr-more__in' }, rest.map((f) => f.el)));
  let busy = false;
  let close = null;

  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'msr-save' }, onClick: async () => {
    if (busy || guard.stop()) return;   // a typo just set to the range's end: shown first (rangeGuard)
    const at = when.value();
    const values = Object.fromEntries(fields.map((f) => [fieldOf(f.place), f.read()]));
    const wrong = Object.values(values).every((cm) => cm === null) ? 'msr.nothing' : at === null ? 'wgt.sheet.noDate' : when.future() ? 'trk.future' : null;
    err.show(wrong);
    if (wrong) return;
    busy = true;
    const done = await putWithUndo(ctx, store, { ...(entry ?? {}), at, ...values }, t(entry ? 'msr.toast.saved' : 'msr.toast.added'), { ic: 'tape' });
    busy = false;
    if (done) close?.();
  } }, icon('check'), t('common.save'));
  const del = entry && h('button', { class: 'btn btn--text btn--danger', type: 'button', dataset: { fk: 'msr-delete' }, onClick: async () => {
    if (busy) return;
    busy = true;
    if (await removeWithUndo(ctx, store, entry.id, t('msr.toast.deleted'))) close?.();
    busy = false;
  } }, icon('trash'), t('wgt.sheet.delete'));

  // where the tape goes has one spot for all of them, as high as the longest: nothing moves under the finger on the way from
  // one field to the next
  const point = (place) => { for (const f of fields) f.how.classList.toggle('is-on', f.place === place); };
  for (const f of fields) {
    f.input.addEventListener('focus', () => point(f.place));
    f.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const row = [...first, ...(more?.open ? rest : [])];
      (row[row.indexOf(f) + 1]?.input ?? save).focus();
    });
  }
  const start = focus ?? (entry && PLACES.find((p) => entry[fieldOf(p)] !== null)) ?? first[0].place;
  point(start);
  const content = h('div', { class: 'weigh-sheet msr-sheet fam-measures' }, h('div', { class: 'msr-how' }, fields.map((f) => f.how)),
    first.map((f) => f.el), more, when.el, err.el);
  close = openSheet(content, { title: t(entry ? 'msr.edit' : 'msr.add'), actions: [save, del].filter(Boolean),
    initialFocus: fields.find((f) => f.place === start).input });
  return close;
}
