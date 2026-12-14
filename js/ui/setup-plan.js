// "Your plan", the setup's last screen (4.9, ARCHITECTURE §10 D72, UX §7.81): a card for everything the answers lead to — the
// weekly goal, the training week, a goal weight, calories, water, fasting, vitamins, blood results, reminders — each with
// its value, what it is now in an app already in use, one line why, a switch, and Change: here in the card, or on its
// question. Nothing is saved before the button under it (js/ui/setup-save.js). Rules: js/core/setup.js; words: §9.73.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { kcalFloor } from '../core/food-goal.js';
import { LIMITS } from '../core/settings.js';
import { daysFor } from '../core/setup.js';
import { numStepper, switchControl, uid } from './controls.js';
import { kcalText, macroText } from './food-words.js';
import { labName, labValue } from './labs-sheets.js';
import { aiOffer, peekOf } from './setup-ai.js';
import { info } from './setup-parts.js';
import { KIND_ICON, dateText, dayMinutes, dayName, dayWorkout, fastText, goalText, goalWhy, kindName, minutesText, reminderDaysText } from './setup-words.js';
import { remindText as waterTimes } from './water-sheets.js';
import { fluidLimits, fluidUnit, fromFluid, litresText, toFluid } from './water-words.js';
import { isoDayText, massText, paceText } from './weight-sheets.js';

const ICON = Object.freeze({ goal: 'target', week: 'calendar', weight: 'weight', food: 'food', water: 'drop', fasting: 'fasting', vitamins: 'pill', labs: 'activity',
  remind: 'clock' });
const REMIND_AT = Object.freeze({ train: 'trainAt', vitamins: 'suppsAt', weigh: 'weighAt' });

/** A goal weight in words: "78 kg by 8 Feb 2027", "78 kg · 0.5 kg a week". */
function weightText(g, by, units) {
  if (!g) return t('setup.weight.none');
  if (by || g.by === 'date') return t('setup.row.weight.value', { kg: massText(g.kg, units), date: by ? dateText(by) : isoDayText(g.date) });
  return `${massText(g.kg, units)} · ${paceText(g.rateKg, units)}`;
}

/** Last time's week goes on as it is: nothing it is made from was changed, and the rider did not ask for it anew. */
const goesOn = (r) => r.stays === true && !r.on;

/** What each card says: its value, what it was, why. @returns {{ value: string|null, now?: string|null, why?: string|null }} */
const SAYS = {
  goal: (r, { s }) => ({ value: goalText(r.next), now: r.now && goalText(r.now), why: goalWhy(r, s.plan.person) }),
  week(r) {
    const list = r.now.map((x) => x.name || t('myplan.untitled')).join(', ');
    if (goesOn(r)) return { value: list, why: t('setup.row.week.stays') };
    return { value: t('setup.row.week.sum', { n: r.next.length, min: Math.round(r.next.reduce((x, d) => x + d.sec, 0) / 60) }),
      now: list && t('setup.row.week.now', { list }),
      why: r.full ? null : [r.ai?.why, r.easyStart ? t('setup.row.week.easy') : !r.ai?.why && t('setup.row.week.why')].filter(Boolean).join(' ') };
  },
  weight: (r, { units }) => ({ value: weightText(r.next, r.by, units), now: r.now && weightText(r.now, null, units),
    why: r.next && r.by === null ? null : r.next ? t(r.healthy ? 'setup.row.weight.why' : 'setup.row.weight.first', { pace: paceText(r.next.rateKg, units) }) : t(['low', 'high'].includes(r.why) ? `setup.weight.${r.why}` : `setup.row.weight.why.${r.why}`) }),
  food(r) {
    const now = r.now !== null && r.now !== undefined ? t('setup.plan.perDay', { n: kcalText(r.now) }) : null;
    if (r.off) return { value: t('setup.row.food.off'), now, why: t(`setup.row.food.why.${r.why}`) };
    if (r.next === null) return { value: t('setup.row.food.missing'), now, why: t(`setup.row.food.need.${r.missing.length > 1 ? 'both' : r.missing[0] ?? 'both'}`) };
    const { gap, floored, floor } = r.goal;
    const why = r.own ? 'own' : gap.kcal < 0 ? 'lose' : gap.kcal > 0 ? 'gain' : 'life';
    return { value: t('setup.plan.perDay', { n: kcalText(r.next) }), more: r.macros && macroText(r.macros), now,
      why: [t(`setup.row.food.why.${why}`, { kcal: kcalText(Math.abs(gap.kcal)) }), floored && t('setup.row.food.why.floor', { kcal: kcalText(floor) }),
        r.guess && t('setup.row.guess', { kg: r.guessKg })].filter(Boolean).join(' ') };
  },
  water: (r, { units }) => ({ value: t('setup.plan.perDay', { n: litresText(r.next, units) }), now: r.now !== null ? t('setup.plan.perDay', { n: litresText(r.now, units) }) : null,
    why: [t(r.heart ? 'setup.row.water.why.heart' : r.own ? 'setup.row.water.why.own' : r.minor ? 'setup.row.water.why.age' : 'setup.row.water.why'),
      r.guess && !r.own && t('setup.row.guess', { kg: r.guessKg })].filter(Boolean).join(' ') }),
  fasting: (r) => ({ value: r.next ? fastText(r.next) : t('setup.row.fasting.none'), now: r.now ? (r.now.on ? fastText(r.now) : t('common.off')) : null,
    why: t(r.next ? 'setup.row.fasting.why' : r.why === 'doctor' ? 'setup.row.fasting.why.doctor' : 'setup.row.fasting.why.no') }),
  vitamins: (r) => ({ value: r.next.map((x) => x.name).join(', '), why: t('setup.row.vitamins.why') }),
  labs: (r) => ({ value: r.next.map((x) => `${labName(x)} ${labValue(x)}`).join(', '), why: t('labs.where') }),
};

/** @param {object} s the frame's view of the setup (views/setup.js) */
export function planScreen(s) {
  const wrap = h('div', { class: 'splan' });
  const steppers = [];
  const stop = () => { for (const x of steppers.splice(0)) x.destroy(); };
  const env = () => ({ s, units: s.a.units ?? s.ctx.settings.units });
  const kg = () => massText(s.ctx.settings.profile.weightKg, env().units, 0);
  const rowOf = (id) => {
    const r = s.plan.rows.find((x) => x.id === id) ?? null;
    return r && { ...r, guessKg: kg(), minor: s.plan.person.minor };
  };
  const set = (patch) => s.put({ set: { ...s.a.set, ...patch } });
  /** Away with a number of one's own: the worked-out one is back. */
  const unset = (key) => {
    const { [key]: gone, ...rest } = s.a.set;
    s.put({ set: gone === undefined ? s.a.set : rest });
  };
  const button = (label, fk, onClick, { ic = null, cls = 'btn btn--ghost btn--sm' } = {}) => h('button', { class: cls, type: 'button', dataset: { fk }, onClick }, ic && icon(ic), label);

  /** A card's words; they change on their own while one of its steppers is held. */
  function says(id) {
    const r = rowOf(id);
    const x = SAYS[id](r, env());
    const keeps = s.again && (r.same || goesOn(r));
    return [x.value && h('p', { class: 'splan__value' }, x.value), x.more && h('p', { class: 'splan__more u-num' }, x.more),
      keeps ? h('p', { class: 'splan__now' }, t('setup.plan.same')) : x.now && h('p', { class: 'splan__now' }, t('setup.plan.now', { value: x.now })),
      x.why && h('p', { class: 'splan__why' }, x.why)].filter(Boolean);
  }

  /**
   * One card. `edit`: what Change opens in it; `go`: the question it goes to instead; `sw`: no switch where there is nothing to choose.
   * @param {string} id @param {{ sw?: boolean, body?: Node|null, edit?: (() => (Node|null|false)[])|null, go?: string|null, label?: string }} o
   */
  function card(id, { sw = true, body = null, edit = null, go = null, label = t('common.change') } = {}) {
    const r = rowOf(id);
    const name = t(`setup.row.${id}`);
    const tid = uid('splan');
    const head = h('div', { class: 'splan__says' }, says(id));
    const open = edit !== null && s.view.open === id;
    const sws = sw && !(s.again && r.same) ? switchControl({ label: name, checked: r.on, onToggle: (on) => {
      s.put({ pick: { ...s.a.pick, [id]: on } });
      draw();
    } }) : null;
    if (sws) sws.el.dataset.fk = `row-${id}`;
    const change = (edit || go) && h('button', { class: 'btn btn--text btn--sm splan__change', type: 'button', 'aria-label': `${open ? t('common.done') : label}: ${name}`,
      'aria-expanded': edit ? String(open) : null, dataset: { fk: `change-${id}` }, onClick: () => {
        if (go) return s.go(go);
        s.view.open = open ? null : id;
        return draw();
      } }, icon(open ? 'check' : 'edit'), open ? t('common.done') : label);
    const tell = () => head.replaceChildren(...says(id));
    return h('section', { class: ['card splan__card', sws && !r.on && 'is-off'], 'aria-labelledby': tid, dataset: { row: id } },
      h('div', { class: 'splan__head' }, h('span', { class: 'splan__ic', 'aria-hidden': 'true' }, icon(ICON[id])), h('h2', { class: 'splan__title', id: tid }, name), sws?.el),
      head, body, open && h('div', { class: 'splan__edit' }, edit(tell)), change);
  }

  const stepper = (label, o) => {
    const id = uid('spv');
    const x = numStepper({ ...o, labelledBy: id });
    steppers.push(x);
    return h('div', { class: 'splan__num' }, h('span', { class: 'field__label', id }, label), x.el);
  };

  /** The way back to the worked-out number, once there is one of one's own. */
  const worked = (key, fk) => {
    const el = button(t('setup.plan.worked'), fk, () => {
      unset(key);
      draw();
    }, { ic: 'refresh' });
    const show = () => { el.hidden = s.a.set[key] === undefined; };
    show();
    return { el, show };
  };

  // ---- the cards ----

  const goal = () => {
    const r = rowOf('goal');
    return r && card('goal', { sw: s.again, edit: (tell) => [
      stepper(t('set.goals.weekly'), { ...LIMITS.weeklyMinutes, snap: true, unit: t('unit.min'), value: r.next.minutes, onChange: (v) => {
        set({ minutes: v });
        tell();
      } }),
      stepper(t('set.goals.strengthDays'), { ...LIMITS.strengthDays, value: r.next.strengthDays, onChange: (v) => {
        set({ strengthDays: v });
        tell();
      } }),
    ] });
  };

  /** A day of the week: its workout, or the choice of another kind. */
  function dayLine(code, d, choose) {
    const name = dayName(code);
    const id = uid('spd');
    const kind = d?.kind ?? 'rest';
    const peek = d && !choose ? peekOf(s, d) : null;   // its exercises, before anything is taken
    const min = d && (choose ? minutesText(d.sec) : dayMinutes(d));
    const what = choose ? h('select', { class: 'input splan-day__pick', id, dataset: { fk: `kind-${code}` }, onChange: (e) => {
      s.put({ week: { ...s.a.week, [code]: e.target.value } });
      draw();
    } }, [...rowOf('week').may, 'rest'].map((k) => h('option', { value: k, selected: k === kind }, kindName(k))))
      : peek ? h('button', { class: 'splan-day__what', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: `peek-${code}` }, onClick: peek }, dayWorkout(d))
        : h('span', { class: 'splan-day__what' }, d ? dayWorkout(d) : kindName('rest'));
    return h('li', { class: ['splan-day', !d && 'is-rest'] }, h('span', { class: 'splan-day__ic', 'aria-hidden': 'true' }, icon(KIND_ICON[kind])),
      h(choose ? 'label' : 'span', { class: 'splan-day__name', for: choose ? id : null }, name), what, min && h('span', { class: 'splan-day__min u-num' }, min));
  }

  const week = () => {
    const r = rowOf('week');
    if (!r) {   // no day chosen, or every day a rest day: still one tap to a week
      const rest = s.a.days.length > 0;
      const tid = uid('splan');
      return h('section', { class: 'card splan__card', 'aria-labelledby': tid, dataset: { row: 'week' } },
        h('div', { class: 'splan__head' }, h('span', { class: 'splan__ic', 'aria-hidden': 'true' }, icon(ICON.week)), h('h2', { class: 'splan__title', id: tid }, t('setup.row.week'))),
        h('p', { class: 'splan__why' }, t(rest ? 'setup.row.week.rest' : 'setup.row.week.none')),
        h('div', { class: 'splan__btns' }, button(t('setup.days.choose'), 'week-for-me', () => {
          s.put({ days: rest ? s.a.days : daysFor(s.p), minutes: s.a.minutes ?? 20, week: {} });
          draw();
        }, { ic: 'sparkle', cls: 'btn btn--sm' }), button(t('setup.row.week.days'), 'week-days', () => s.go('days'))));
    }
    const choose = s.view.open === 'week';
    const keeps = goesOn(r);
    const days = () => [
      r.unsure && h('div', { class: 'stack' }, info(t('setup.row.week.unsure'), { ic: 'warning', kind: 'care' }), button(t('setup.row.week.care'), 'week-care', () => s.go('care'), { ic: 'heart' })),
      h('ul', { class: 'splan-week' }, s.a.days.map((code) => dayLine(code, r.next.find((d) => d.day === code) ?? null, choose))),
      r.full && info(t('setup.row.week.full'), { ic: 'warning', kind: 'care' })];
    const afresh = () => [!r.full && button(t('setup.row.week.restart'), 'week-restart', () => {
      s.put({ pick: { ...s.a.pick, week: true } });
      draw();
    }, { ic: 'refresh' })];
    return card('week', { sw: !keeps, body: h('div', { class: 'stack' }, keeps && !choose ? afresh() : [...days(), !choose && aiOffer(s, r, draw)]),
      edit: () => [h('div', { class: 'splan__btns' }, button(t('setup.row.week.days'), 'week-days', () => s.go('days')), button(t('setup.row.week.likes'), 'week-likes', () => s.go('likes')))] });
  };

  const weight = () => {
    const r = rowOf('weight');
    if (!r) return null;
    const missing = ['height', 'weight'].includes(r.why);
    return card('weight', { sw: r.next !== null || r.now !== null, go: r.asks ? 'weight' : missing ? 'size' : null, label: t(missing ? 'setup.plan.tell' : 'common.change'),
      body: r.same && !r.asks && button(t('setup.row.weight.drop'), 'weight-drop', () => {   // a goal weight of before, without a question of its own now
        s.put({ target: null, pick: { ...s.a.pick, weight: true } });
        draw();
      }) });
  };

  const food = () => {
    const r = rowOf('food');
    if (!r) return null;
    if (r.off) return card('food', { sw: s.again });
    if (r.next === null) return card('food', { sw: false, go: r.missing.includes('born') ? 'born' : 'size', label: t('setup.plan.tell') });
    const floor = kcalFloor(s.plan.person.profile);
    const back = worked('kcal', 'food-worked');
    return card('food', { edit: r.on ? (tell) => [
      stepper(t('setup.row.food.own'), { min: floor, max: 6000, step: 50, value: r.next, unit: t('unit.kcal'), onChange: (v) => {
        set({ kcal: v });
        tell();
        back.show();
      } }),
      back.el,
    ] : null });
  };

  const water = () => {
    const r = rowOf('water');
    const { units } = env();
    const imperial = units === 'imperial';
    const back = worked('waterMl', 'water-worked');
    return card('water', { edit: r.on ? (tell) => [
      stepper(t('setup.row.water.own'), { ...fluidLimits({ min: 1000, max: r.minor ? 3000 : 5000 }, units), step: imperial ? 4 : 100, value: toFluid(r.next, units), unit: fluidUnit(units),
        onChange: (v) => {
          set({ waterMl: fromFluid(v, units) });
          tell();
          back.show();
        } }),
      back.el,
    ] : null });
  };

  const plain = (id, o) => () => (rowOf(id) ? card(id, o) : null);

  /** The reminders: each with its time and a switch of its own. */
  const remind = () => {
    const r = rowOf('remind');
    const tid = uid('splan');
    const { phone } = s.ctx;
    const row = (x) => {
      const id = uid('sprem');
      const name = t(`setup.remind.${x.id}`);
      const sw = switchControl({ label: name, checked: x.on, onToggle: (on) => {
        s.put({ remind: { ...s.a.remind, [x.id]: on } });
        draw();
      } });
      sw.el.dataset.fk = `remind-${x.id}`;
      const time = REMIND_AT[x.id] && h('input', { class: 'input splan-rem__time', id, type: 'time', value: x.time, 'aria-label': `${name}: ${t('remind.time')}`, disabled: !x.on,
        dataset: { fk: `at-${x.id}` }, onChange: (e) => {
          if (e.target.value) set({ [REMIND_AT[x.id]]: e.target.value });
          draw();
        } });
      return h('li', { class: ['splan-rem', !x.on && 'is-off'] }, h('span', { class: 'splan-rem__text' }, h('span', { class: 'splan-rem__name' }, name),
        h('span', { class: 'splan-rem__sub' }, x.id === 'water' ? waterTimes(x) : x.days ? reminderDaysText(x.days) : t('set.goals.reminders.daily'))), time, sw.el);
    };
    return h('section', { class: 'card splan__card', 'aria-labelledby': tid, dataset: { row: 'remind' } },
      h('div', { class: 'splan__head' }, h('span', { class: 'splan__ic', 'aria-hidden': 'true' }, icon(ICON.remind)), h('h2', { class: 'splan__title', id: tid }, t('setup.row.remind'))),
      h('ul', { class: 'splan-rems' }, r.items.map(row)),
      h('p', { class: 'splan__why' }, t(phone?.canRemind?.() ? 'setup.row.remind.phone' : 'setup.row.remind.chrome')));
  };

  const CARDS = { goal, week, weight, food, water, fasting: plain('fasting', { go: s.p.gentle ? null : 'eat' }), vitamins: plain('vitamins', { go: 'vitamins' }),
    labs: plain('labs', { go: 'vitamins' }), remind };
  const notes = () => {
    const p = s.plan.person;
    return [p.doctor && info(t(p.minor ? 'setup.care.doctor.young' : 'setup.care.doctor'), { ic: 'warning', kind: 'care' }), p.kept && info(t('setup.plan.kept'), { ic: 'heart' }),
      p.age === null && h('div', { class: 'stack' }, info(t('setup.plan.noAge')), button(t('setup.plan.born'), 'plan-born', () => s.go('born'), { ic: 'calendar' }))];
  };

  function draw() {
    const at = wrap.contains(document.activeElement) ? document.activeElement : null;
    const fk = at?.dataset.fk ?? null;
    const row = at?.closest('[data-row]')?.dataset.row;
    stop();
    wrap.replaceChildren(...[...notes(), ...Object.values(CARDS).map((make) => make())].filter(Boolean));
    if (!fk) return;
    // what was tapped, or the first button of its card where that has gone
    const to = wrap.querySelector(`[data-fk="${CSS.escape(fk)}"]`) ?? [...wrap.children].find((x) => row && x.dataset.row === row)?.querySelector('button');
    to?.focus({ preventScroll: true });
  }
  draw();
  return { title: t('setup.plan.title'), lead: t(s.again ? 'setup.plan.lead.again' : s.p.minor ? 'setup.plan.lead.young' : 'setup.plan.lead'), body: [wrap], stop };
}
