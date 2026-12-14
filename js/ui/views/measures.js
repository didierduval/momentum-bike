// Measurements (#/measures, 4.7; UX_SPEC §7.79, docs/health/measures.md): what a tape measure tells. Body fat, estimated from
// the waist, the weight, the height and the age, with its word, its kilograms, how far off it may be and what changed in 90
// days (or the one thing that is missing); the sentence that BMI alone cannot say; the waist beside the height (until 4.6
// on the Weight page); every place ever measured with its change, one of them in the graph; and the log, the waists typed
// in a weigh-in too. Under 18: no body fat, everything else. ?add=1 opens the sheet. Maths: js/core/measures.js and
// js/core/body-fat.js; the sheet and the shared words: js/ui/measures-sheets.js.

import { h, icon } from '../dom.js';
import { t, tParts } from '../strings.js';
import { decimal, fmtDayLabel, fmtInt, isNum } from '../../core/format.js';
import { changeOf, measureRows, placesOf, valuesOf, waistsOf } from '../../core/measures.js';
import { FAT_LIMITS, fatBand } from '../../core/body-fat.js';
import { ME } from '../../core/height.js';
import { ageOn, knownHeight } from '../../core/settings.js';
import { WEIGHT_RANGES, graphSpan, waistBand, waistRatio } from '../../core/weight.js';
import { trackerView } from '../tracker-view.js';
import { headButton } from '../page-head.js';
import { logRow, note, of18, scaleBar, section } from '../tracker-parts.js';
import { changeText, openHeightSheet, unitsOf } from '../height-sheets.js';
import { caseText, fatOfRider, openMeasureSheet, pctText, placeText, sentence, shortDay } from '../measures-sheets.js';
import { CM_PER_IN, heightWords, lenText, lenUnit, massChangeText, massText, massUnit, openBirthDateSheet, openWeighInSheet, toMass }
  from '../weight-sheets.js';
import { weightChart } from '../weight-chart.js';
import { LOG_SHOWN, whenText } from './weight.js';

/** The bar of body fat: 40 points, the three limits inside. */
const FAT_BAR = Object.freeze({ male: { min: 5, max: 45 }, female: { min: 15, max: 55 } });
/** The colour of a word, as on the BMI card: under the healthy range is amber too. */
const LEVEL = Object.freeze({ low: 'raised', ok: 'ok', raised: 'raised', high: 'high' });
const RANGES = WEIGHT_RANGES.filter((r) => r.key !== '30d');
/** The adults of the study (docs/health/measures.md). */
const STUDY_PEOPLE = 14_065;
const memory = { range: null, shown: null };   // the graph's, kept while the app runs; null: the page chooses

const head = (id, title, when = null) => h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id }, title),
  when && h('span', { class: 'wgt-when' }, when));
const waistButton = (ctx) => h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'msr-waist' },
  onClick: () => openMeasureSheet(ctx, { focus: 'waist' }) }, icon('plus'), t('wgt.waist.add'));
const points = (n) => t('msr.points', { n });

// ---- body fat --------------------------------------------------------------------------------------------------------

/** Where each thing an estimate still needs is given. */
const need = (ctx) => ({
  sex: ['user', 'msr.fat.need.sex', () => ctx.router.go('#/settings?section=profile')],
  born: ['calendar', 'food.goal.need.born', () => openBirthDateSheet(ctx, { save: (patch) => ctx.saveSettings(patch) })],
  height: ['height', 'wgt.bmi.addHeight', () => openHeightSheet(ctx, { who: ME })],
  weight: ['weight', 'wgt.add', () => openWeighInSheet(ctx, {})],
});

/** The number with its word, its bar, its kilograms, its error, its change, and where it comes from. */
function estimate({ profile, units, fat: { latest: x, change } }) {
  const sex = profile.sex;
  const { ok, raised, high } = FAT_LIMITS[sex];
  const bar = FAT_BAR[sex];
  const band = fatBand(x.pct, sex);
  const unit = t(`unit.${massUnit(units)}`);
  const [all, fatMass] = [x.kg, x.fatKg].map((kg) => Math.round(toMass(kg, units)));   // whole, so the two parts add up
  const kg = massText(x.kg, units);
  return [
    h('div', { class: 'msr-fat__top' },
      h('p', { class: 'msr-fat__num' }, tParts('msr.about', { v: pctText(x.pct) }).map((p) => (p.param ? h('b', { class: 'u-num' }, p.text) : p.text))),
      h('span', { class: 'wgt-cat', dataset: { level: LEVEL[band] } }, t(`msr.fat.${band}`))),
    scaleBar({ ...bar, value: x.pct, parts: [{ to: ok, level: 'raised' }, { to: raised, level: 'ok' }, { to: high, level: 'raised' },
      { to: bar.max, level: 'high' }] }),
    h('p', { class: 'msr-fat__kg' }, sentence('msr.fat.kg', { fat: `${fmtInt(fatMass)} ${unit}`, rest: `${fmtInt(all - fatMass)} ${unit}` })),
    h('p', { class: 'msr-fat__give' }, sentence('msr.fat.give', { points: points(x.error) })),
    change && h('p', { class: 'msr-fat__change' }, sentence('msr.fat.change', { date: shortDay(change.since),
      fat: massChangeText(change.fatKg, units), rest: massChangeText(change.restKg, units) })),
    band === 'low' && note(t('msr.fat.doctor')),
    !x.near && note(x.weighedAt === null ? sentence('msr.fat.profileWeight', { kg })
      : sentence('msr.fat.oldWeight', { date: shortDay(x.weighedAt), kg })),
    h('details', { class: 'explain__how hgt-how' }, h('summary', { dataset: { fk: 'msr-why' } }, t('msr.why.title')), h('ul', null, [
      sentence('msr.why.how', { waist: lenText(x.waistCm, units), kg, height: heightWords(knownHeight(profile), units), age: ageOn(profile, x.at),
        people: fmtInt(STUDY_PEOPLE) }),
      sentence('msr.why.close', { points: points(x.error) }),
      t(`msr.why.${sex}`),
      t('fast.safe.device'),
    ].map((text) => h('li', null, text)))),
  ];
}

function fatCard(m) {
  const { ctx, units, now, fat } = m;
  const lead = (text) => h('p', { class: 'msr-lead' }, text);
  const inside = {
    minor: () => [lead(t('msr.fat.young')), of18(ctx)],
    empty: () => [lead(t('msr.fat.empty')), waistButton(ctx)],
    need: () => [lead(t('msr.fat.need')), h('div', { class: 'list' }, fat.missing.map((x) => {
      const [ic, title, onClick] = need(ctx)[x];
      return logRow({ ic, title: t(title), fk: `msr-need-${x}`, onClick });
    }))],
    odd: () => [lead(sentence('msr.fat.odd', { waist: lenText(fat.tried.waistCm, units), kg: massText(fat.tried.kg, units),
      height: heightWords(fat.tried.heightCm, units) }))],
    ok: () => estimate(m),
  };
  return h('section', { class: 'card msr-fat', 'aria-labelledby': 'msr-fat-title' },
    head('msr-fat-title', t('msr.fat.title'), fat.latest && whenText(fat.latest.at, now)), inside[fat.state]());
}

/** One sentence where there are both a BMI and an estimate. */
function caseCard({ ctx, fat, now }) {
  const text = caseText(ctx, fat, now);
  return text && h('section', { class: 'card', 'aria-labelledby': 'msr-case-title' }, head('msr-case-title', t('msr.case.title')),
    h('p', { class: 'msr-text' }, text));
}

// ---- the waist beside the height ---------------------------------------------------------------------------------------

/** Without a waist the body-fat card asks for it; under 18 there is no such card, so this one does. */
function waistCard({ ctx, units, now, profile, weights, measures, fat }) {
  const w = waistsOf(weights, measures).at(-1);
  if (!w && fat.state !== 'minor') return null;
  const ratio = w ? waistRatio(w.cm, knownHeight(profile)) : null;
  const band = waistBand(ratio);
  return h('section', { class: 'card msr-waist', 'aria-labelledby': 'msr-waist-title' },
    head('msr-waist-title', t('wgt.waist.title'), w && whenText(w.at, now)),
    w ? h('p', { class: 'wgt-big' }, h('span', { class: 'wgt-big__val' }, lenText(w.cm, units)),
      band && h('span', { class: 'wgt-cat', dataset: { level: band } }, t(`wgt.waist.band.${band}`)))
      : h('p', { class: 'msr-lead' }, t('wgt.waist.lead')),
    w && h('p', { class: 'msr-text' }, isNum(ratio) ? t('wgt.waist.ratio', { v: decimal(ratio.toFixed(2)) }) : t('wgt.waist.noHeight')),
    note(t('wgt.waist.how')),
    !w && waistButton(ctx));
}

// ---- every place, and one graph ------------------------------------------------------------------------------------------

/** What the rows and the graph show: body fat, then each place: its points, its latest value in words, its change. */
function seriesOf({ units, now, profile, weights, measures, fat }) {
  const unit = t(`wgt.unit.${lenUnit(units)}`);
  const last = fat.series.at(-1);
  const healthy = FAT_LIMITS[profile.sex];
  const places = placesOf(weights, measures).map((place) => {
    const values = valuesOf(place, weights, measures);
    const change = changeOf(values, now);
    return { id: place, name: t(`msr.place.${place}`), unit, say: (cm) => lenText(cm, units), value: lenText(values.at(-1).cm, units),
      points: values.map((x) => ({ at: x.at, v: units === 'imperial' ? x.cm / CM_PER_IN : x.cm, raw: x.cm })),
      sub: change ? sentence('height.since.day', { change: changeText(change.cm, units), date: shortDay(change.since) }) : fmtDayLabel(values.at(-1).at, now) };
  });
  const about = (pct) => t('msr.about', { v: pctText(pct) });
  return [last && { id: 'fat', name: t('msr.fat.title'), unit: '%', say: about, value: about(last.pct),
    points: fat.series.map((x) => ({ at: x.at, v: x.pct, raw: x.pct })), band: { lo: healthy.ok, hi: healthy.raised },
    sub: fat.change ? sentence('msr.list.fat', { change: massChangeText(fat.change.fatKg, units), date: shortDay(fat.change.since) })
      : fmtDayLabel(last.at, now) },
  ...places].filter(Boolean);
}

function valuesSection(view, m) {
  const all = seriesOf(m);
  if (!all.length) return null;
  const charted = all.some((s) => s.points.length > 1);   // one value is no line: rows only
  const shown = () => all.find((s) => s.id === memory.shown) ?? all.find((s) => s.points.length > 1);
  const within = (s, range) => {
    const { from, to } = graphSpan(s.points, range, m.now);
    return { from, to, points: s.points.filter((p) => p.at >= from && p.at <= to) };
  };
  // until a range is picked: the shortest one with two values in it
  const rangeOf = (s) => memory.range ?? RANGES.find((r) => within(s, r.key).points.length > 1)?.key ?? 'all';
  const input = (s) => {
    const span = within(s, rangeOf(s));
    const [first, last] = [span.points[0], span.points.at(-1)];
    return { mode: 'measure', ...span, unit: s.unit, band: s.band ?? null, label: s.name, empty: t('msr.graph.empty'),
      read: (p) => `${shortDay(p.at)} · ${s.say(p.raw)}`,
      aria: last ? t('msr.graph.aria', { what: s.name, n: span.points.length, from: s.say(first.raw), to: s.say(last.raw) }) : t('msr.graph.empty') };
  };
  const rowOf = (s) => h(charted ? 'button' : 'div', { class: ['list-row msr-row', !charted && 'list-row--static'], type: charted ? 'button' : null,
    dataset: { fk: `msr-row-${s.id}`, of: s.id }, onClick: charted ? () => pick({ shown: s.id }) : null },
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, s.name), h('span', { class: 'list-row__sub' }, s.sub)),
  h('span', { class: 'list-row__value u-num' }, s.value));
  const rows = all.map(rowOf);
  const list = h('div', { class: 'list msr-rows' }, rows);
  if (!charted) return section(t('msr.list.title'), list, { id: 'msr-list-title' });

  const title = h('h3', { class: 'card__title' });
  const canvas = h('canvas', { class: 'chart__canvas' });
  const chips = RANGES.map((r) => h('button', { class: 'chip', type: 'button', dataset: { fk: `msr-range-${r.key}`, range: r.key },
    onClick: () => pick({ range: r.key }) }, t(`wgt.range.${r.key}`)));
  const graph = h('div', { class: 'card msr-graph' }, title,
    h('div', { class: 'chips chips--wrap', role: 'group', 'aria-label': t('wgt.graph.range') }, chips),
    h('figure', { class: 'chart', dataset: { chart: 'weight' } }, canvas),
    all.length > 1 && h('p', { class: 'field__hint' }, t('msr.graph.hint')));
  view.chart = weightChart(canvas, input(shown()));
  const mark = () => {
    const s = shown();
    title.textContent = s.name;
    for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.range === rangeOf(s)));
    for (const r of rows) r.setAttribute('aria-pressed', String(r.dataset.of === s.id));
  };
  function pick(choice) {
    Object.assign(memory, choice);
    view.chart?.update(input(shown()));
    mark();
    if (choice.shown) graph.scrollIntoView({ block: 'nearest', behavior: 'smooth' });   // a row further down: its line comes into sight
  }
  mark();
  return section(t('msr.list.title'), [graph, list], { id: 'msr-list-title' });
}

// ---- the log ---------------------------------------------------------------------------------------------------------------

/** Every measuring, newest first; a waist typed in a weigh-in stands here too and opens the weigh-in. */
function logSection(view, { ctx, units, now, weights, measures }) {
  const rows = measureRows(weights, measures);
  if (!rows.length) return null;
  const shown = view.state.all ? rows : rows.slice(0, LOG_SHOWN);
  const weighed = (r) => r.log === 'weights';
  return section(t('wgt.log.title'), [h('div', { class: 'list' }, shown.map((r) => logRow({ ic: weighed(r) ? 'weight' : 'tape', title: whenText(r.at, now),
    sub: [...r.values.map((v) => placeText(v.place, v.cm, units)), weighed(r) && t('msr.log.weighIn')].filter(Boolean).join(' · '), fk: `msr-log-${r.id}`,
    onClick: () => (weighed(r) ? openWeighInSheet(ctx, { entry: r.entry, focus: 'waist' }) : openMeasureSheet(ctx, { entry: r.entry })) }))),
  rows.length > shown.length && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'msr-log-all' }, onClick: () => {
    view.state.all = true;
    view.refresh();
  } }, t('wgt.log.all', { n: rows.length }))], { id: 'msr-log-title' });
}

export default trackerView({
  id: 'measures',
  group: 'body',
  title: () => t('today.feat.measures'),
  events: ['measures', 'weights'],
  cls: 'msr fam-measures',
  actions: (view) => [headButton('plus', t('msr.add'), () => openMeasureSheet(view.ctx), 'msr-add')],
  draw(view) {
    view.chart?.destroy();
    view.chart = null;
    const { ctx } = view;
    const now = Date.now();
    const m = { ctx, now, units: unitsOf(ctx), profile: ctx.settings?.profile ?? {}, weights: ctx.weights?.get?.(), measures: ctx.health.measures.entries(),
      fat: fatOfRider(ctx, now) };
    return [fatCard(m), caseCard(m), waistCard(m), valuesSection(view, m), logSection(view, m), note(t('msr.note'))];
  },
  opened(view) {
    if (view.query.add) openMeasureSheet(view.ctx);
  },
  closed(view) {
    view.chart?.destroy();
    view.chart = null;
  },
});
