// The calorie goal (4.0, docs/health/food.md): worked out — each part on its own line, the workouts and the weight goal
// with a switch —, the rider's own number, or none (4.9), and the protein and fat that split it. Every change is saved at once. What it
// still needs to know (a date of birth, a height) is asked here, in the sheets of their own pages, which lead back to this
// one. Maths: js/core/food-goal.js.
// 4.21.0 (docs/health/food.md decision 9a): under the segment a small card offers the number the food and weight logs
// suggest (js/core/food-log-goal.js), when there is one. "Use it" makes it the person's own number, Undo takes it back;
// nothing is written without that tap.
// 4.23.0 (decision 9b): while the card has nothing to offer, a box in its place names the worked-out goal an estimate,
// says what the last 4 weeks of the logs must hold and counts what they hold; once they hold enough, it says what the
// log found.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { MINUS, fmtInt, isNum } from '../core/format.js';
import { ageOn } from '../core/settings.js';
import { FAT_CHOICES, FOOD_DEFAULTS, PROTEIN_CHOICES } from '../core/food-settings.js';
import { dayGoal, kcalFloor, macroTargets, proteinPerKg } from '../core/food-goal.js';
import { LOG_GOAL, logGoal, logStatus } from '../core/food-log-goal.js';
import { ME } from '../core/height.js';
import { numberField, segControl, switchControl, uid } from './controls.js';
import { andBack, logRow, note, of18 } from './tracker-parts.js';
import { openHeightSheet } from './height-sheets.js';
import { heightWords, massText, openBirthDateSheet } from './weight-sheets.js';
import { gramText, kcalText, plain } from './food-words.js';

/** "+250 kcal", "−500 kcal". */
const signed = (v) => `${v < 0 ? MINUS : '+'}${kcalText(Math.abs(v))}`;

/** The card's sentence when the log asked for less or for more than the number it gives. */
const LOG_HELD = Object.freeze({ less: 'food.goal.log.less', more: 'food.goal.log.more' });

/**
 * @param {object} ctx
 * @param {{ records?: object[]|null }} [o] the rides and workouts, for the day's workouts. Not a list (not read yet, or
 *   the read failed): the day is worked out without them and no number from the log is offered, since that number
 *   counts them
 */
export function openFoodGoalSheet(ctx, { records = null } = {}) {
  const body = h('div', { class: 'food-form fam-food' });
  const known = Array.isArray(records);
  const list = known ? records : [];
  let how = ctx.settings.health.food.goalOff ? 'off' : isNum(ctx.settings.health.food.goalKcal) ? 'own' : 'worked';
  const again = () => openFoodGoalSheet(ctx, { records });
  const save = (patch) => ctx.saveSettings({ health: { food: { ...ctx.settings.health.food, ...patch } } });
  const change = async (patch) => {
    await save(patch);
    draw();
  };
  const goalNow = () => dayGoal({ settings: ctx.settings, weights: ctx.weights?.get?.(), records: list, now: Date.now() });
  const seg = segControl({ label: t('food.goal.how'), value: how,
    options: [{ value: 'worked', label: t('food.goal.worked') }, { value: 'own', label: t('food.goal.own') }, { value: 'off', label: t('food.goal.off') }],
    onPick: async (v) => {
      how = v;
      used = null;   // another way was picked: the number from the log is no longer "just set"
      if (v === 'off') return change({ goalOff: true });
      await save({ goalOff: false });
      // the goal without today's workouts: they are not added to a number of one's own
      return change({ goalKcal: v === 'own' ? Math.max(1000, Math.min(6000, goalNow().base ?? 2000)) : null });
    } });

  const line = (title, value, { sub = null, control = null, total = false } = {}) => h('div',
    { class: ['list-row list-row--static', total && 'food-goal__total'] },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), sub && h('span', { class: 'list-row__sub' }, sub)),
    value !== null && h('span', { class: 'list-row__value u-num' }, value), control);
  const toggle = (key, label) => {
    const s = switchControl({ label, checked: ctx.settings.health.food[key] !== false, onToggle: (on) => change({ [key]: on }) });
    s.el.dataset.fk = `goal-${key}`;
    return s.el;
  };
  const toProfile = (label) => h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'goal-profile' }, onClick: () => {
    close();
    ctx.router.go('#/settings?section=profile');
  } }, icon('user'), label);

  const ask = { born: ['calendar', 'food.goal.need.born', () => openBirthDateSheet(ctx, { save: (patch) => ctx.saveSettings(patch),
    openSheet: andBack(ctx, again) })],
  height: ['height', 'wgt.bmi.addHeight', () => openHeightSheet(ctx, { who: ME, openSheet: andBack(ctx, again) })] };
  const worked = (goal) => {
    const p = ctx.settings.profile;
    if (goal.kind === 'none') {
      return [h('p', { class: 'sheet__lead' }, t('food.goal.need')),
        h('div', { class: 'list' }, goal.missing.map((x) => logRow({ ic: ask[x][0], title: t(ask[x][1]), fk: `goal-${x}`, onClick: ask[x][2] })))];
    }
    const food = ctx.settings.health.food;
    const why = goal.gap.why ? t(`food.goal.gap.${goal.gap.why}`) : goal.gap.dir && goal.gap.dir !== 'reached' ? null : t('food.goal.gap.none');
    return [
      h('p', { class: 'sheet__lead' }, t('food.goal.explain', { kg: massText(goal.kg, ctx.settings.units), height: heightWords(p.heightCm, ctx.settings.units),
        n: ageOn(p, Date.now()) })),
      h('div', { class: 'list' },
        line(t('food.goal.rest'), kcalText(goal.rest)),
        line(t('wgt.energy.life'), signed(goal.everyday - goal.rest), { sub: t(`wgt.life.${p.lifestyle ?? 'sit'}`) }),
        line(t('food.goal.gap'), food.weightGoal !== false && goal.gap.kcal ? signed(goal.gap.kcal) : null,
          { sub: food.weightGoal === false ? null : why, control: toggle('weightGoal', t('food.goal.gap')) }),
        line(t('food.goal.workouts'), food.addWorkouts !== false ? signed(goal.workouts) : null,
          { control: toggle('addWorkouts', t('food.goal.workouts')) }),
        line(t('food.goal.today'), kcalText(goal.kcal), { total: true, sub: goal.floored ? t('food.goal.floored', { kcal: kcalText(goal.floor) }) : null })),
      p.sex !== 'male' && p.sex !== 'female' && note(t('wgt.energy.sex')),
      toProfile(t('food.goal.profile')),
    ].filter(Boolean);
  };
  const ownPart = (goal) => {
    const low = kcalFloor(ctx.settings.profile);
    const field = numberField({ label: t('food.goal.number'), value: goal.kcal, limits: { min: low, max: 6000 } });
    field.input.dataset.fk = 'goal-number';
    field.input.addEventListener('change', () => {
      const v = field.commit();
      if (v !== null) save({ goalKcal: v }).then(() => { drawSplit(); drawLog(); });
    });
    return [field.el, h('p', { class: 'field__hint' }, t('food.goal.low', { kcal: kcalText(low) }))];
  };

  // ---- 4.21.0: a number from the log ------------------------------------------------------------------------------
  const logBox = h('div', { class: 'food-log' });
  /** After "Use it", while this sheet is open: the number set, and what was stored and shown before the tap. */
  let used = null;
  const logButton = (fk, label, textId, onClick) => h('button', { class: 'btn btn--ghost food-log__btn', type: 'button', dataset: { fk },
    'aria-describedby': textId, onClick }, label);
  /** What the log suggests now, or null. Never while the rides and workouts are not known: the number counts them. */
  const fromLog = () => (known ? logGoal({ settings: ctx.settings, weights: ctx.weights?.get?.(), entries: ctx.health.food.entries(), records: list,
    now: Date.now() }) : null);
  const useLog = async (kcal) => {
    if (used) return;
    // a card can be old (a sheet left open over midnight): the number is taken only if the log still gives it
    if (fromLog()?.kcal !== kcal) {
      draw();
      if (!body.contains(document.activeElement)) seg.el.querySelector('[aria-pressed="true"]')?.focus();
      return;
    }
    const { goalKcal, goalOff } = ctx.settings.health.food;
    used = { kcal, before: { goalKcal, goalOff }, how };
    how = 'own';
    seg.set(how);
    await change({ goalOff: false, goalKcal: kcal });
    body.querySelector('[data-fk="goal-log-undo"]')?.focus();
    logBox.scrollIntoView?.({ block: 'nearest' });   // in a short window the sentence stays in view, not Undo alone
  };
  const undoLog = async () => {
    if (!used) return;
    const { before } = used;
    how = used.how;
    used = null;
    seg.set(how);
    await change(before);
    body.querySelector('[data-fk="goal-log-use"]')?.focus();
  };
  function drawLog() {
    const food = ctx.settings.health.food;
    // "just set" ends as soon as the stored number is another one: typed over, or another way picked
    if (used && (food.goalOff === true || food.goalKcal !== used.kcal)) used = null;
    const id = uid('log');
    const sug = used ? null : fromLog();
    if (used) {
      logBox.replaceChildren(h('p', { class: 'food-log__text', id }, t('food.goal.log.used', { kcal: kcalText(used.kcal) })),
        logButton('goal-log-undo', t('common.undo'), id, undoLog));
    } else if (sug) {
      logBox.replaceChildren(h('p', { class: 'food-log__text', id }, t(LOG_HELD[sug.held] ?? 'food.goal.log.plain', { kcal: kcalText(sug.kcal) })),
        h('p', { class: 'food-log__from' }, t('food.goal.log.from', { n: fmtInt(sug.food.days), w: fmtInt(sug.weigh.days) })),
        logButton('goal-log-use', t('food.goal.log.use'), id, () => useLog(sug.kcal)));
    } else {
      logBox.replaceChildren();
    }
    logBox.hidden = !used && !sug;
    drawEst(!used && !sug);
  }

  // ---- 4.23.0: what the log has so far (decision 9b). A box of its own under the card, in the sheet only while it
  //      has something to say and never beside an offer; it reads, it writes nothing ------------------------------------
  const estBox = h('div', { class: 'food-est' });
  const estLine = (key, params, cls = 'food-log__from') => h('p', { class: cls }, t(key, params));
  /** What the log has so far, or null. Never from a log that could not be read; the rides not known: the counts at most. */
  const logState = () => (ctx.health.food.loaded?.() === false || ctx.weights?.loaded?.() === false ? null
    : logStatus({ settings: ctx.settings, weights: ctx.weights?.get?.(), entries: ctx.health.food.entries(), records: known ? list : null,
      now: Date.now() }));
  function drawEst(show) {
    estBox.remove();
    const st = show ? logState() : null;
    if (!st || st.kind === 'offer') return;
    const head = (key) => estLine(key, {}, 'food-log__text');
    if (st.kind === 'count') {
      const { foodDays, weighDays, spanDays } = LOG_GOAL;
      estBox.replaceChildren(...[head(st.own ? 'food.goal.est.own' : 'food.goal.est.worked'),
        estLine('food.goal.est.wait', { of: fmtInt(foodDays), wof: fmtInt(weighDays) }),
        estLine('food.goal.est.count', { n: fmtInt(st.food.days), w: fmtInt(st.weigh.days) }),
        st.weigh.days >= weighDays && st.weigh.span < spanDays && estLine('food.goal.est.span', { n: fmtInt(st.weigh.span), of: fmtInt(spanDays) }),
        st.food.days < foodDays && st.food.short > 0 && estLine('food.goal.est.short', { n: st.food.short })].filter(Boolean));
    } else if (st.kind === 'fits') {
      estBox.replaceChildren(head('food.goal.est.fits'),
        estLine('food.goal.est.fits.from', { kcal: kcalText(LOG_GOAL.apart), n: fmtInt(st.food.days), w: fmtInt(st.weigh.days) }));
    } else {
      estBox.replaceChildren(head('food.goal.est.none'), estLine('food.goal.est.none.why', { kcal: kcalText(LOG_GOAL.apart) }));
    }
    logBox.after(estBox);
  }

  const split = h('div', { class: 'food-form' });
  const chips = (title, values, now, text, key) => {
    const id = uid('split');
    return h('div', { class: 'field' }, h('span', { class: 'field__label', id }, title),
      h('div', { class: 'chips chips--wrap', role: 'group', 'aria-labelledby': id }, values.map((v) => h('button', { class: 'chip', type: 'button',
        aria: { pressed: String(v === now) }, dataset: { fk: `${key}-${v}` }, onClick: () => change({ [key]: v }) }, text(v)))));
  };
  function drawSplit() {
    const goal = goalNow();
    const food = ctx.settings.health.food;
    const m = macroTargets({ goal, settings: ctx.settings });
    if (!m) {
      split.replaceChildren();
      return;
    }
    const tile = (k) => h('span', null, h('b', { class: 'u-num' }, gramText(m[k])), t(`food.n.${k}`));
    split.replaceChildren(h('h3', { class: 'overline' }, t('food.split')),
      h('div', { class: 'food-split' }, ['protein', 'carbs', 'fat'].map(tile)),
      chips(t('food.split.protein'), PROTEIN_CHOICES, proteinPerKg(food, goal), (v) => `${plain(v)} ${t('food.gPerKg')}`, 'proteinPerKg'),
      chips(t('food.split.fat'), FAT_CHOICES, food.fatPct ?? FOOD_DEFAULTS.fatPct, (v) => t('food.pct', { n: fmtInt(v) }), 'fatPct'),
      note(t('food.split.note')));
  }
  function draw() {
    const goal = goalNow();
    if (goal.minor) {   // under 18 there is nothing to set: only why
      body.replaceChildren(...[h('p', { class: 'sheet__lead' }, t('food.goal.young.text')), h('p', null, t('food.goal.young.eat')), of18(ctx, again),
        note(t('food.doctor'))].filter(Boolean));
      return;
    }
    const fk = body.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    body.replaceChildren(...[seg.el, logBox, ...(goal.off ? [h('p', { class: 'sheet__lead' }, t('food.goal.off.text'))] : how === 'own' ? ownPart(goal) : worked(goal)),
      split, !goal.off && note(t('food.goal.note')), note(t('food.doctor'))].filter(Boolean));
    drawLog();
    drawSplit();
    if (fk) body.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
  }
  draw();
  const close = ctx.ui.sheet(body, { title: t('food.goal'), cls: 'food-sheet',
    actions: h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'goal-done' }, onClick: () => close() }, t('common.done')) });
  return close;
}
