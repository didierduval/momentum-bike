// The weight page (#/weight, UX §7.68, ARCHITECTURE §10 D54; 4.0 D61: the Body tab's first page, with the sub-tabs
// Weight and Height) and an Add button. Its cards: Now (the latest weigh-in, the 7-day average, the pace, BMI),
// the graph (Weight or BMI; 30 d · 90 d · 1 y · All), the goal (how far, what it asks, the day at the current pace,
// the gentle safe-pace note), BMI (its WHO category, the healthy range for the height, what BMI cannot tell), energy
// (the resting rate, everyday life, the week's workouts), the waist (waist-to-height), the log (a tap changes an
// entry) and the weigh-in reminder. Maths from js/core/weight.js; words, units and sheets from js/ui/weight-sheets.js;
// the graph from js/ui/weight-chart.js. The view reaches the app only through `ctx` and redraws on 'weights',
// 'settings' and the ride events (the week's workouts).

import { clear, h, icon } from '../dom.js';
import { t } from '../strings.js';
import { EN_DASH, decimal, fmtClock, fmtDate, fmtDayLabel, fmtInt, fmtPct, isNum } from '../../core/format.js';
import { knownHeight } from '../../core/settings.js';
import { BMI_HEALTHY, PACE_STALE_DAYS, WEIGHT_RANGES, adultBmi, bmiCategory, bmiOf, energyEstimate, goalStatus,
  graphData, healthyRange, latestWaist, latestWeighIn, projectedDate, trendSeries, waistBand, waistRatio,
  weekWorkoutKcal, weightPace } from '../../core/weight.js';
import { LIFESTYLES, goalLine, heightWords, isoDayText, lenText, massChangeText, massText, massUnit, openWeighInSheet,
  openWeightGoalSheet, paceText, signedMass, toMass } from '../weight-sheets.js';
import { weightChart } from '../weight-chart.js';
import { WEIGH_IN, openRemindersSheet, remindersValueText } from '../reminders.js';
import { phoneSwitches } from '../tracker-reminders.js';
import { segControl } from '../controls.js';
import { headButton, pageHead } from '../page-head.js';   // 4.0 (D61)
import { subTabs } from '../sub-tabs.js';

const DAY = 86_400_000;
/** The log shows this many entries until "Show all". */
export const LOG_SHOWN = 10;
/** The BMI bar: 15 to 40, its limits where the WHO's are (18.5 · 25 · 30). */
export const BMI_SCALE = Object.freeze({ min: 15, max: 40 });

// The graph's mode and range, and whether the whole log shows: kept while the app runs.
const memory = { range: '90d', mode: 'weight', all: false };

const kcalText = (v) => `${fmtInt(Math.round(v))} ${t('unit.kcal')}`;
const massNum = (kg, units) => decimal(toMass(kg, units).toFixed(1));

// ---- pure helpers (unit-tested) ---------------------------------------------------------------------------------

/** "Today, 07:31" · "Mon 24 Nov, 07:31". @param {number} at @param {number} now */
export function whenText(at, now) {
  return t('wgt.when', { day: fmtDayLabel(at, now), time: fmtClock(at) });
}

/** Where a BMI sits on the bar (0–1), or null. @param {unknown} bmi */
export function bmiScalePos(bmi) {
  if (!isNum(bmi)) return null;
  return Math.min(1, Math.max(0, (bmi - BMI_SCALE.min) / (BMI_SCALE.max - BMI_SCALE.min)));
}

/**
 * The log's rows, newest first: the weight and/or the waist, the day and time, and the change of weight from the
 * weigh-in before it.
 * @param {unknown} rec the weight log (validateWeights)
 * @param {string} units
 * @param {number} now
 * @returns {{ id: string, entry: object, title: string, when: string, change: string|null }[]}
 */
export function logRows(rec, units, now) {
  const rows = [];
  let before = null;
  for (const e of Array.isArray(rec?.entries) ? rec.entries : []) {
    const parts = [isNum(e.kg) && massText(e.kg, units),
      isNum(e.waistCm) && t('wgt.log.waist', { v: lenText(e.waistCm, units) })].filter(Boolean);
    rows.push({ id: e.id, entry: e, title: parts.join(' · '), when: whenText(e.at, now),
      change: isNum(e.kg) && isNum(before) ? massChangeText(e.kg - before, units) : null });
    if (isNum(e.kg)) before = e.kg;
  }
  return rows.reverse();
}

/**
 * The pace the page shows: weightPace() while it is fresh (a weigh-in in the last PACE_STALE_DAYS days), else null.
 * @param {unknown} rec
 * @param {number} now
 */
export function freshPace(rec, now) {
  const pace = weightPace(rec);
  return pace && now - pace.at <= PACE_STALE_DAYS * DAY ? pace : null;
}

/**
 * The graph's input in the rider's unit (D54): Weight (kg or lb; the goal and the healthy band with it) or BMI (the
 * band 18.5–24.9, no goal; Weight without a height). The band only where BMI's adult categories apply.
 * @param {unknown} rec
 * @param {{ range: string, mode: 'weight'|'bmi', units: string, now: number, heightCm: number|null,
 *   goalKg: number|null, adult: boolean }} o
 */
export function chartInput(rec, { range, mode, units, now, heightCm, goalKg, adult }) {
  const g = graphData(rec, { range, now, heightCm, goalKg });
  const bmi = mode === 'bmi' && isNum(heightCm);
  const conv = (kg) => toMass(kg, units);
  const points = g.points.map((p) => (bmi ? { at: p.at, v: p.bmi, avg: bmiOf(p.avg, heightCm) }
    : { at: p.at, v: conv(p.kg), avg: conv(p.avg) }));
  let band = null;
  if (adult && bmi) band = { lo: BMI_HEALTHY.min, hi: BMI_HEALTHY.max };
  else if (adult && g.band) band = { lo: conv(g.band.minKg), hi: conv(g.band.maxKg) };
  const unit = bmi ? '' : t(`unit.${massUnit(units)}`);
  const last = points[points.length - 1];
  const fmt = (v) => `${decimal(v.toFixed(1))}${unit ? ` ${unit}` : ''}`;
  const aria = last ? t('wgt.chart.aria', { n: points.length, from: fmt(points[0].avg), to: fmt(last.avg),
    what: t(bmi ? 'wgt.chart.bmi' : 'wgt.chart.weight') }) : t('wgt.chart.empty');
  return { mode: bmi ? 'bmi' : 'weight', points, from: g.from, to: g.to, goal: bmi ? null : conv(g.goalKg), band,
    unit, aria };
}

// ---- the page ---------------------------------------------------------------------------------------------------

class WeightView {
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    this.records = [];
    this.offs = [];
    this.chart = null;
    this.build();
    const ev = ctx.events;
    if (ev?.on) {
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
      for (const type of ['weights', 'settings', 'reminders']) this.offs.push(ev.on(type, () => this.render()));
    }
    this.render();
    this.load();
  }

  get units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  build() {
    // 4.0 (D61): the Body tab's first page — its title, Add, the gear, and the sub-tabs (Weight, Height)
    this.body = h('div', { class: 'page__body wgt' });
    this.page = h('div', { class: 'page' },
      pageHead(this.ctx, { title: t('wgt.title'),
        actions: [headButton('plus', t('wgt.add'), () => this.addWeighIn(), 'weigh-add')] }),
      subTabs(this.ctx, 'body', 'weight'), this.body);
    clear(this.root);
    this.root.append(this.page);
  }

  /** The records (for the week's workouts): read once, then again when a ride or workout is saved or deleted. */
  async load() {
    let list = [];
    try {
      list = await this.ctx.db?.rides?.list?.() ?? [];
    } catch (err) {
      console.warn('[weight] records', err);
    }
    if (!this.alive) return;
    this.records = Array.isArray(list) ? list : [];
    this.render();
  }

  addWeighIn(focus = 'weight') {
    openWeighInSheet(this.ctx, { focus });
  }

  render() {
    if (!this.alive) return;
    const top = this.page.scrollTop;
    const now = Date.now();
    const s = this.ctx.settings ?? {};
    const p = s.profile ?? {};
    const rec = this.ctx.weights?.get?.() ?? { entries: [] };
    const units = this.units;
    const last = latestWeighIn(rec);
    const kg = last?.kg ?? (isNum(p.weightKg) ? p.weightKg : null);
    const m = { now, s, p, rec, units, last, kg, adult: adultBmi(p, now), pace: freshPace(rec, now),
      st: goalStatus(s.goals?.weight, rec, now), heightCm: knownHeight(p) };
    this.chart?.destroy();
    this.chart = null;
    clear(this.body);
    this.body.append(...[
      rec.readOnly && h('p', { class: 'dq dq--warn' }, icon('warning'), h('span', null, t('wgt.readonly'))),
      this.nowCard(m),
      last && this.graphCard(m),
      this.goalCard(m),
      this.bmiCard(m),
      this.energyCard(m),
      this.waistCard(m),
      (rec.entries?.length ?? 0) > 0 && this.logCard(m),
      this.reminderCard(m),
    ].filter(Boolean));
    this.page.scrollTop = top;
  }

  head(title, id, extra = null) {
    return h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id }, title), extra);
  }

  stat(value, unit, label) {
    return h('div', { class: 'stat' }, h('div', { class: 'stat__val' }, value, unit && h('span', { class: 'stat__unit' }, unit)),
      h('div', { class: 'stat__label' }, label));
  }

  nowCard(m) {
    const { units, last, rec } = m;
    const addBtn = h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'weigh-now' },
      onClick: () => this.addWeighIn() }, icon('plus'), t(last ? 'wgt.add' : 'wgt.addFirst'));
    if (!last) {
      return h('section', { class: 'card wgt-now', 'aria-labelledby': 'wgt-now-title' },
        this.head(t('wgt.now.title'), 'wgt-now-title'),
        h('p', { class: 'wgt-lead' }, t('wgt.empty.lead')),
        h('div', { class: 'row--wrap' }, addBtn));
    }
    const unit = t(`unit.${massUnit(units)}`);
    const series = trendSeries(rec);
    const avg = series[series.length - 1].avg;
    const recent = series.filter((x) => x.at > last.at - 7 * DAY).length;
    const bmi = bmiOf(last.kg, m.heightCm);
    const pace = m.pace;
    const cells = [
      this.stat(massNum(last.kg, units), unit, t('wgt.now.latest')),
      recent > 1 && this.stat(massNum(avg, units), unit, t('wgt.now.avg')),
      pace && this.stat(signedMass(pace.perWeek, units), t('wgt.unit.perWeek', { unit }), t('wgt.now.pace')),
      isNum(bmi) && this.stat(decimal(bmi.toFixed(1)), null, t('wgt.bmi.short')),
    ].filter(Boolean);
    return h('section', { class: 'card wgt-now', 'aria-labelledby': 'wgt-now-title' },
      this.head(t('wgt.now.title'), 'wgt-now-title', h('span', { class: 'wgt-when' }, whenText(last.at, m.now))),
      h('div', { class: 'stats4' }, cells),
      !pace && h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.now.paceWait'))),
      h('div', { class: 'row--wrap wgt-now__actions' }, addBtn));
  }

  graphCard(m) {
    const { units } = m;
    const canvas = h('canvas', { class: 'chart__canvas' });
    const fig = h('figure', { class: 'chart', dataset: { chart: 'weight' } }, canvas);
    const input = () => chartInput(m.rec, { range: memory.range, mode: m.heightCm ? memory.mode : 'weight', units,
      now: m.now, heightCm: m.heightCm, goalKg: m.s.goals?.weight?.kg ?? null, adult: m.adult });
    this.chart = weightChart(canvas, input());
    const seg = segControl({ label: t('wgt.graph.what'), value: m.heightCm ? memory.mode : 'weight',
      options: [{ value: 'weight', label: t('wgt.chart.weight') },
        { value: 'bmi', label: t('wgt.bmi.short'), disabled: !m.heightCm }],
      onPick: (v) => {
        memory.mode = v;
        this.chart?.update(input());
      } });
    const chips = WEIGHT_RANGES.map((r) => h('button', { class: 'chip', type: 'button',
      'aria-pressed': String(r.key === memory.range), dataset: { range: r.key }, onClick: () => {
        memory.range = r.key;
        for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.range === r.key));
        this.chart?.update(input());
      } }, t(`wgt.range.${r.key}`)));
    return h('section', { class: 'card wgt-graph', 'aria-labelledby': 'wgt-graph-title' },
      this.head(t('wgt.graph.title'), 'wgt-graph-title'),
      h('div', { class: 'stack' },
        h('div', { class: 'wgt-graph__bar' }, seg.el,
          h('div', { class: 'chips', role: 'group', 'aria-label': t('wgt.graph.range') }, chips)),
        fig));
  }

  goalCard(m) {
    const { units, st, pace } = m;
    const goal = m.s.goals?.weight ?? null;
    const edit = h('button', { class: goal ? 'btn btn--ghost' : 'btn btn--primary', type: 'button',
      dataset: { fk: 'goal-open' }, onClick: () => openWeightGoalSheet(this.ctx) },
    icon(goal ? 'edit' : 'target'), t(goal ? 'wgt.goal.edit' : 'wgt.goal.set'));
    const head = this.head(t('wgt.goal.title'), 'wgt-goal-title');
    if (!goal) {
      return h('section', { class: 'card wgt-goal', 'aria-labelledby': 'wgt-goal-title' }, head,
        h('p', { class: 'wgt-lead' }, t('wgt.goal.none')), h('div', { class: 'row--wrap' }, edit));
    }
    const how = goal.by === 'date' ? t('wgt.goal.byOn', { date: isoDayText(goal.date) }) : paceText(goal.rateKg, units);
    const lines = [];
    if (st) {
      lines.push(h('div', { class: 'goalbar' },
        h('div', { class: 'goalbar__top' }, h('span', null, t('wgt.goal.from', { from: massText(st.fromKg, units) })),
          h('span', null, st.dir === 'reached' ? t('wgt.goal.reached')
            : t('wgt.goal.left', { pct: fmtPct(st.progress), left: massText(st.leftKg, units) }))),
        h('div', { class: 'goalbar__track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100',
          'aria-valuenow': String(Math.round(st.progress * 100)), 'aria-label': t('wgt.goal.title') },
        h('div', { class: 'goalbar__fill', style: { '--p': st.progress.toFixed(3) } }))));
      const line = goalLine(st, units);
      if (line) lines.push(h('p', { class: 'wgt-line' }, line));
      if (st.dir !== 'reached') {
        const proj = projectedDate(pace, goal.kg, m.now);
        let text = t('wgt.goal.projWait');
        if (proj?.at) text = t('wgt.goal.proj', { date: fmtDate(proj.at), pace: t('wgt.perWeek', { value: massChangeText(pace.perWeek, units) }) });
        else if (proj?.reached) text = t('wgt.goal.projThere');
        else if (pace) text = t('wgt.goal.projAway');
        lines.push(h('p', { class: 'dq' }, icon('activity'), h('span', null, text)));
      }
      if (st.tooFast) {
        lines.push(h('p', { class: 'dq dq--warn' }, icon('warning'),
          h('span', null, t('wgt.goal.tooFast', { safe: paceText(st.safeKg, units) }))));
      }
    } else {
      lines.push(h('p', { class: 'wgt-line' }, t('wgt.goal.noWeigh')));
    }
    return h('section', { class: 'card wgt-goal', 'aria-labelledby': 'wgt-goal-title' }, head,
      h('p', { class: 'wgt-big' }, h('span', { class: 'wgt-big__val' }, massText(goal.kg, units)),
        h('span', { class: 'wgt-big__sub' }, how)),
      ...lines, h('div', { class: 'row--wrap' }, edit));
  }

  bmiCard(m) {
    const { units, kg, heightCm } = m;
    const head = this.head(t('wgt.bmi.title'), 'wgt-bmi-title');
    if (!isNum(kg)) return null;
    if (!heightCm) {
      return h('section', { class: 'card wgt-bmi', 'aria-labelledby': 'wgt-bmi-title' }, head,
        h('p', { class: 'wgt-lead' }, t('wgt.bmi.noHeight')),
        h('div', { class: 'row--wrap' }, h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'bmi-height' },
          onClick: () => this.ctx.router.go('#/settings?open=height') }, icon('edit'), t('wgt.bmi.addHeight'))));
    }
    const bmi = bmiOf(kg, heightCm);
    const cat = m.adult ? bmiCategory(bmi) : null;
    const level = cat === 'healthy' ? 'ok' : cat === 'under' || cat === 'over' ? 'raised' : cat ? 'high' : null;
    const pos = bmiScalePos(bmi);
    const range = healthyRange(heightCm);
    const span = BMI_SCALE.max - BMI_SCALE.min;
    const seg = (lo, hi, lvl) => h('span', { class: 'wgt-scale__seg', dataset: { level: lvl },
      style: { flexGrow: String(hi - lo) } });
    return h('section', { class: 'card wgt-bmi', 'aria-labelledby': 'wgt-bmi-title' }, head,
      h('p', { class: 'wgt-big' }, h('span', { class: 'wgt-big__val' }, decimal(bmi.toFixed(1))),
        cat && h('span', { class: 'wgt-cat', dataset: { level } }, t(`wgt.bmi.cat.${cat}`))),
      m.adult && h('div', { class: 'wgt-scale', 'aria-hidden': 'true' },
        h('div', { class: 'wgt-scale__bar' }, seg(BMI_SCALE.min, 18.5, 'raised'), seg(18.5, 25, 'ok'), seg(25, 30, 'raised'),
          seg(30, BMI_SCALE.max, 'high'),
          h('span', { class: 'wgt-scale__mark', style: { left: `${(pos * 100).toFixed(1)}%` } })),
        h('div', { class: 'wgt-scale__ticks' }, [18.5, 25, 30].map((v) => h('span', {
          style: { left: `${(((v - BMI_SCALE.min) / span) * 100).toFixed(1)}%` } }, decimal(String(v)))))),
      m.adult && range && h('p', { class: 'wgt-line' }, t('wgt.bmi.range', { height: heightWords(heightCm, units),
        range: `${massNum(range.minKg, units)}${EN_DASH}${massNum(range.maxKg, units)} ${t(`unit.${massUnit(units)}`)}` })),
      !m.adult && h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.bmi.young'))),
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.bmi.note'))));
  }

  energyCard(m) {
    const { p, kg, units, st } = m;
    const head = this.head(t('wgt.energy.title'), 'wgt-energy-title');
    if (!m.adult) {   // the formula is an adult's: it would ask too little of a body that grows (D60)
      return h('section', { class: 'card wgt-energy', 'aria-labelledby': 'wgt-energy-title' }, head, h('p', { class: 'wgt-lead' }, t('wgt.energy.young')));
    }
    const week = weekWorkoutKcal(this.records, m.now);
    const est = isNum(kg) ? energyEstimate({ profile: p, kg, now: m.now, weekKcal: week.kcal }) : null;
    if (!est) {
      return h('section', { class: 'card wgt-energy', 'aria-labelledby': 'wgt-energy-title' }, head,
        h('p', { class: 'wgt-lead' }, t('wgt.energy.need')),
        h('div', { class: 'row--wrap' }, h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'energy-profile' },
          onClick: () => this.ctx.router.go('#/settings?section=profile') }, icon('user'), t('wgt.energy.profile'))));
    }
    const row = (label, value, sub = null) => h('div', { class: 'wgt-kv' },
      h('span', { class: 'wgt-kv__k' }, label, sub && h('span', { class: 'wgt-kv__sub' }, sub)),
      h('span', { class: 'wgt-kv__v' }, value));
    const life = segControl({ label: t('wgt.energy.life'), value: p.lifestyle ?? 'sit',
      options: LIFESTYLES.map((v) => ({ value: v, label: t(`wgt.life.${v}`) })),
      onPick: (v) => this.ctx.saveSettings({ profile: { lifestyle: v } }) });
    const gap = st && isNum(st.kcalPerDay) && st.dir !== 'reached' && !st.late
      ? t(st.dir === 'lose' ? 'wgt.energy.lose' : 'wgt.energy.gain', { pace: paceText(st.perWeek, units),
        kcal: kcalText(st.kcalPerDay) }) : null;
    return h('section', { class: 'card wgt-energy', 'aria-labelledby': 'wgt-energy-title' }, head,
      h('div', { class: 'wgt-kvs' },
        row(t('wgt.energy.rest'), kcalText(est.bmr)),
        row(t('wgt.energy.everyday'), kcalText(est.everyday)),
        row(t('wgt.energy.workouts'), kcalText(est.workouts),
          t('wgt.energy.week', { kcal: kcalText(week.kcal), n: week.count })),
        h('div', { class: 'wgt-kv wgt-kv--total' }, h('span', { class: 'wgt-kv__k' }, t('wgt.energy.total')),
          h('span', { class: 'wgt-kv__v' }, t('wgt.energy.perDay', { kcal: kcalText(est.total) })))),
      h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('wgt.energy.life')), life.el),
      gap && h('p', { class: 'wgt-line' }, gap),
      p.sex !== 'male' && p.sex !== 'female' && h('p', { class: 'dq' }, icon('user'), h('span', null, t('wgt.energy.sex'))),
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.energy.note'))));
  }

  waistCard(m) {
    const { units, rec, heightCm } = m;
    const w = latestWaist(rec);
    const head = this.head(t('wgt.waist.title'), 'wgt-waist-title', w && h('span', { class: 'wgt-when' }, whenText(w.at, m.now)));
    const add = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'waist-add' },
      onClick: () => this.addWeighIn('waist') }, icon('plus'), t('wgt.waist.add'));
    if (!w) {
      return h('section', { class: 'card wgt-waist', 'aria-labelledby': 'wgt-waist-title' }, head,
        h('p', { class: 'wgt-lead' }, t('wgt.waist.lead')),
        h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.waist.how'))),
        h('div', { class: 'row--wrap' }, add));
    }
    const ratio = waistRatio(w.waistCm, heightCm);
    const band = waistBand(ratio);
    return h('section', { class: 'card wgt-waist', 'aria-labelledby': 'wgt-waist-title' }, head,
      h('p', { class: 'wgt-big' }, h('span', { class: 'wgt-big__val' }, lenText(w.waistCm, units)),
        band && h('span', { class: 'wgt-cat', dataset: { level: band } }, t(`wgt.waist.band.${band}`))),
      isNum(ratio) ? h('p', { class: 'wgt-line' }, t('wgt.waist.ratio', { v: decimal(ratio.toFixed(2)) }))
        : h('p', { class: 'wgt-line' }, t('wgt.waist.noHeight')),
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('wgt.waist.how'))),
      h('div', { class: 'row--wrap' }, add));
  }

  logCard(m) {
    const rows = logRows(m.rec, m.units, m.now);
    if (!rows.length) return null;
    const shown = memory.all ? rows : rows.slice(0, LOG_SHOWN);
    const list = h('div', { class: 'list wgt-log' }, shown.map((r) => h('button', { class: 'list-row', type: 'button',
      dataset: { fk: `weigh-${r.id}` }, onClick: () => openWeighInSheet(this.ctx, { entry: r.entry }) },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, r.title),
      h('span', { class: 'list-row__sub' }, r.when)),
    r.change && h('span', { class: 'list-row__value u-num wgt-log__change' }, r.change),
    icon('chevron-right', 'list-row__chev'))));
    const more = rows.length > shown.length && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'log-all' },
      onClick: () => {
        memory.all = true;
        this.render();
      } }, t('wgt.log.all', { n: rows.length }));
    return h('section', { class: 'wgt-logcard', 'aria-labelledby': 'wgt-log-title' },
      h('h2', { class: 'overline wgt-logcard__head', id: 'wgt-log-title' }, h('span', null, t('wgt.log.title')),
        h('span', { class: 'wgt-when' }, t('wgt.log.count', { n: rows.length }))),
      list, more);
  }

  /** The weigh-in reminder's sheet (its card, and #/weight?open=reminder). */
  openReminder() {
    openRemindersSheet(this.ctx, { openSheet: this.ctx.ui.sheet, save: (patch) => this.ctx.saveSettings(patch),
      switches: phoneSwitches }, WEIGH_IN);
  }

  reminderCard(m) {
    const value = remindersValueText(m.s.goals?.weighIn);
    const link = this.ctx.phone?.reminders;   // 4.2: the Android app posts it itself; days it has not switched on are a calendar's
    const byApp = link && (link.on(WEIGH_IN.phone.name) || !m.s.goals?.weighIn?.days?.length);
    return h('div', { class: 'list wgt-remind' },
      h('button', { class: 'list-row', type: 'button', dataset: { fk: 'weigh-remind' }, onClick: () => this.openReminder() },
      icon('calendar', 'list-row__ic'),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('wgt.remind.title')),
        h('span', { class: 'list-row__sub' }, t(byApp ? 'set.goals.reminders.phone' : 'wgt.remind.help'))),
      h('span', { class: 'list-row__value' }, value), icon('chevron-right', 'list-row__chev')));
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.chart?.destroy();
    this.chart = null;
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* already gone */ }
    }
    this.page.remove();
  }
}

let active = null;

export default {
  id: 'weight',
  /**
   * @param {HTMLElement} root view outlet
   * @param {object} ctx app context
   * @param {{ query?: Record<string, string> }} [params] query.open: 'goal' | 'reminder' opens that sheet (4.6, the search)
   */
  mount(root, ctx, params = {}) {
    active?.destroy();
    active = new WeightView(root, ctx);
    const open = params?.query?.open;
    if (open === 'goal') openWeightGoalSheet(ctx);
    else if (open === 'reminder') active.openReminder();
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
