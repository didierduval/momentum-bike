// The setup's questions, a screen each (4.9, ARCHITECTURE §10 D72, UX §7.81): date of birth, sex, height and weight, what the
// rider wants, what to take care of, a goal weight, the training so far, days and minutes, what they like and have at home,
// their day, eating, vitamins and blood results. Mostly taps; every screen can be skipped. A screen reads the answers and
// the person they make (js/core/setup.js) and puts the new ones back; the frame around it (views/setup.js) saves them, says
// Skip or Next and goes on. Words: §9.73.
//
// A screen: { title, lead, body, leave, filled, stop } — leave(): false keeps it (something typed is wrong); filled():
// whether anything was typed, where that is not what the answers say; stop(): its steppers go.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { isNum, kgToLb, lbToKg } from '../core/format.js';
import { isMinor } from '../core/health-age.js';
import { LIMITS, OPTIONS, ageOn } from '../core/settings.js';
import { BREAKS, CARE, FAST_CHOICES, GEAR, canBePregnant, daysFor, keepsDate, nightOf, reachAt, safePaces, targetOf, weightDir, weightRoom } from '../core/setup.js';
import { MINOR_GOALS, SETUP_DIETS, SETUP_GOALS, SETUP_KNOWN, SETUP_LIKES, SETUP_MINUTES, SETUP_OFTEN, SETUP_WORK } from '../core/setup-settings.js';
import { PAIN_AREAS } from '../core/setup-week.js';
import { healthyRange } from '../core/weight.js';
import { numStepper, segControl, uid } from './controls.js';
import { SAFETY } from './fasting-sheets.js';
import { heightField } from './height-sheets.js';
import { labRow, openLabSheet } from './labs-sheets.js';
import { birthFields, dayPicks, info, numField, picks, question, timeField } from './setup-parts.js';
import { GOAL_ICON, KIND_ICON, SETUP_SUPPS, dateText, gearName, kindName, nightText, reminderDays, suppName, suppOf } from './setup-words.js';
import { isoDayText, massLimits, massText, massUnit, paceChoices, paceText, rangeGuard, toMass, fromMass } from './weight-sheets.js';

const named = (ids, key, ic = null) => ids.map((id) => ({ value: id, label: t(`${key}.${id}`), ...(ic ? { icon: ic[id] } : {}) }));
const say = (text = '') => h('p', { class: 'setup-say', 'aria-live': 'polite' }, text);

function born(s) {
  const says = say();
  const young = info(t('setup.born.young'), { ic: 'heart' });
  const tell = (iso) => {
    const age = iso ? ageOn({ birthDate: iso }, s.now) : null;
    says.textContent = age === null ? '' : t('wgt.born.age', { n: age });
    young.hidden = !iso || !isMinor({ profile: { birthDate: iso } }, s.now);
  };
  const f = birthFields({ value: s.a.birthDate, now: s.now, ages: LIMITS.age, onInput: (r) => {
    s.put({ birthDate: r.iso });
    tell(r.iso);
  } });
  tell(s.a.birthDate);
  const year = s.ctx.settings.profile.birthYear;
  return { title: t('setup.born.title'), lead: t('setup.born.lead'), leave: f.check, filled: () => !f.read().empty,
    body: [f.el, says, young, !s.a.birthDate && isNum(year) && info(t('wgt.born.yearOnly', { year }))] };
}

const sex = (s) => ({ title: t('setup.sex.title'), lead: t('setup.sex.lead'), body: [
  picks({ options: [{ value: 'female', label: t('set.you.sex.female') }, { value: 'male', label: t('set.you.sex.male') }], value: s.a.sex, fk: 'sex',
    onChange: (v) => {
      s.put({ sex: v });
      s.nextSoon();
    } }).el,
] });

function size(s) {
  const units = s.a.units;
  const guard = rangeGuard();
  const seg = segControl({ label: t('set.you.units'), value: units, options: [{ value: 'metric', label: t('set.units.metric') }, { value: 'imperial', label: t('set.units.imperial') }],
    onPick: (u) => {
      s.put({ units: u });
      s.redraw();
    } });
  const tall = heightField({ label: t('set.you.height'), cm: s.a.heightCm, units, limits: LIMITS.heightCm, fk: 'height', onInput: () => {
    s.put({ heightCm: tall.input.value.trim() ? tall.read() : null });
  } });
  const was = s.a.kg;
  const kg = isNum(was) ? Math.round(toMass(was, units) * 10) / 10 : null;   // what the field shows of it
  const heavy = numField({ label: t('wgt.sheet.weight', { unit: t(`unit.${massUnit(units)}`) }), value: kg, limits: massLimits(units), decimals: 1, fk: 'weight',
    onMessage: guard.watch('kg'), onValue: (v) => s.put({ kg: v !== null && v === kg ? was : fromMass(v, units) }) });
  return { title: t('setup.size.title'), lead: t(s.p.minor ? 'setup.size.lead.young' : 'setup.size.lead'),
    leave: () => {   // both are asked, so both show their line
      const stops = [tall.stop(), guard.stop()];
      return !stops.includes(true);
    },
    filled: () => tall.input.value.trim() !== '' || heavy.input.value.trim() !== '',
    body: [seg.el, tall.el, heavy.el] };
}

function goals(s) {
  const all = s.p.minor ? MINOR_GOALS : SETUP_GOALS;
  return { title: t('setup.goals.title'), lead: t('setup.goals.lead'), body: [
    picks({ options: all.map((id) => ({ value: id, label: t(`setup.goal.${id}`), sub: t(`setup.goal.${id}.sub`), icon: GOAL_ICON[id] })), value: s.p.goals, multi: true,
      apart: { lose: 'gain', gain: 'lose' }, fk: 'goal', mark: (i) => t(i === 0 ? 'setup.goals.main' : 'setup.goals.also'), onChange: (v) => s.put({ goals: v, target: weightDir(v) === weightDir(s.a.goals) ? s.a.target : null }) }).el,
  ] };
}

function care(s) {
  const doctor = info(t(s.p.minor ? 'setup.care.doctor.young' : 'setup.care.doctor'), { ic: 'warning', kind: 'care' });
  const where = question(t('setup.care.where'), picks({ options: named(PAIN_AREAS, 'setup.area'), value: s.a.areas, multi: true, chips: true, fk: 'area',
    onChange: (v) => s.put({ areas: v }) }).el, t('setup.care.where.hint'));
  const tell = () => {
    doctor.hidden = !s.p.doctor;
    where.hidden = !s.a.care.includes('pain');
  };
  const list = CARE.filter((c) => c !== 'pregnant' || canBePregnant(s.p.profile, s.now));
  tell();
  return { title: t('setup.care.title'), lead: t('setup.care.lead'), body: [
    s.p.unsure ? info(t('setup.care.again.out'), { ic: 'warning', kind: 'care' }) : s.p.kept && info(t('setup.care.again')),
    picks({ options: named(list, 'setup.care'), value: s.a.care, multi: true, none: 'none', fk: 'care', onChange: (v) => {
      s.put({ care: v });
      tell();
    } }).el,
    where, doctor, info(t(s.p.minor ? 'setup.care.keep.young' : 'setup.care.keep'), { ic: 'shield' }),
  ] };
}

function weight(s) {
  const room = weightRoom(s.p);
  const units = s.a.units;
  const title = t('setup.weight.title');
  if (room.why) return { title, lead: t('setup.plan.now', { value: massText(s.p.kg, units) }), body: [info(t(`setup.weight.${room.why}`), { ic: 'heart' })] };
  const paces = safePaces(paceChoices(units), { dir: room.dir, kg: s.p.kg });
  const standing = (target = s.a.target) => targetOf({ ...s.a, target }, s.p, { settings: s.ctx.settings, now: s.now });
  // it starts with what was chosen, else with a goal weight of before, each with its pace while that is a safe one. What nobody
  // chose stays open (null): the suggestion stands there, and it goes along when an answer changes
  const had = s.ctx.settings.goals.weight;
  const near = (r) => paces.find((x) => Math.abs(x - r) < 0.005) ?? r;   // the number of its chip
  s.put({ target: [s.a.target, had].flatMap((x) => (x ? [{ kg: x.kg, rateKg: near(x.rateKg) }, { kg: x.kg, rateKg: null }] : [])).find((x) => standing(x))
    ?? { kg: null, rateKg: null } });
  const pace = picks({ options: paces.map((r) => ({ value: String(r), label: paceText(r, units) })), value: null, chips: true, fk: 'pace', onChange: (r) => {
    s.put({ target: { ...s.a.target, rateKg: Number(r) } });
    tell();
  } });
  const reach = say();
  const tell = () => {
    const x = standing();
    const dated = keepsDate(s.a.target, had, { kg: s.p.kg, now: s.now });   // a goal for a date goes on with it, until a pace or another weight is tapped
    pace.set(dated ? null : String(x.rateKg));
    reach.textContent = t('setup.weight.reach', { kg: massText(x.kg, units), date: dated ? isoDayText(had.date) : dateText(reachAt({ from: s.p.kg, ...x }, s.now)) });
  };
  const imperial = units === 'imperial';
  const step = imperial ? 1 : 0.5;
  // the ends of the room on the stepper's grid, inside the room
  const ends = { min: Math.ceil((imperial ? kgToLb(room.min) : room.min) / step) * step, max: Math.floor((imperial ? kgToLb(room.max) : room.max) / step) * step };
  const id = uid('goal');
  const stepper = numStepper({ ...ends, max: Math.max(ends.min, ends.max), step, decimals: imperial ? 0 : 1, unit: t(`unit.${massUnit(units)}`), labelledBy: id,
    value: Math.round(toMass(standing().kg, units) / step) * step, onChange: (v) => {
      s.put({ target: { ...s.a.target, kg: Math.min(room.max, Math.max(room.min, imperial ? lbToKg(v) : v)) } });
      tell();
    } });
  const healthy = healthyRange(s.p.heightCm);
  tell();
  return { title, lead: t(room.dir === 'gain' ? 'setup.weight.lead.gain' : 'setup.weight.lead.lose'), stop: () => stepper.destroy(), body: [
    h('section', { class: 'setup-q' }, h('h2', { class: 'setup-q__title', id }, t('setup.weight.goal', { value: massText(s.p.kg, units) })), stepper.el,
      h('p', { class: 'field__hint' }, t('setup.weight.healthy', { from: massText(healthy.minKg, units, 0), to: massText(healthy.maxKg, units, 0) }))),
    question(t('setup.weight.pace'), pace.el),
    reach,
    h('button', { class: 'btn btn--text setup-none', type: 'button', dataset: { fk: 'no-weight-goal' }, onClick: () => {
      s.put({ target: null, pick: { ...s.a.pick, weight: true } });   // said: a goal of before goes too
      s.next({ quiet: true });
    } }, t('setup.weight.none')),
  ] };
}

function sofar(s) {
  const asked = () => s.p.goals.includes('restart') || (s.a.often === 'none' && ['some', 'well'].includes(s.a.known));
  const back = question(t('setup.sofar.break'), picks({ options: named(BREAKS, 'setup.break'), value: s.a.breakLen, chips: true, fk: 'break',
    onChange: (v) => s.put({ breakLen: v }) }).el);
  const tell = () => { back.hidden = !asked(); };
  const put = (patch) => {
    s.put(patch);
    if (!asked() && s.a.breakLen) s.put({ breakLen: null });
    tell();
  };
  tell();
  return { title: t('setup.sofar.title'), lead: t(s.p.goals.includes('restart') ? 'setup.sofar.lead.back' : 'setup.sofar.lead'), body: [
    question(t('setup.sofar.often'), picks({ options: named(SETUP_OFTEN, 'setup.often'), value: s.a.often, chips: true, fk: 'often', onChange: (v) => put({ often: v }) }).el),
    question(t('setup.sofar.known'), picks({ options: named(SETUP_KNOWN, 'setup.known'), value: s.a.known, chips: true, fk: 'known', onChange: (v) => put({ known: v }) }).el),
    back,
  ] };
}

function days(s) {
  const sum = say();
  const tell = () => {
    const n = s.a.days.length;
    sum.textContent = n && s.a.minutes ? t('setup.days.sum', { n, min: n * s.a.minutes }) : '';
  };
  const which = dayPicks({ days: reminderDays(), value: s.a.days, onChange: (v) => {
    s.put({ days: v });
    tell();
  } });
  const long = picks({ options: SETUP_MINUTES.map((n) => ({ value: n, label: t('wt.min', { n }) })), value: s.a.minutes, chips: true, fk: 'minutes', onChange: (v) => {
    s.put({ minutes: v });
    tell();
  } });
  tell();
  return { title: t('setup.days.title'), lead: t('setup.days.lead'), body: [
    question(t('setup.days.which'), h('div', { class: 'stack' }, which.el, h('button', { class: 'btn btn--ghost btn--sm setup-choose', type: 'button', dataset: { fk: 'days-for-me' }, onClick: () => {
      const v = daysFor(s.p);
      which.set(v);
      s.put({ days: v, minutes: s.a.minutes ?? 20 });
      long.set(s.a.minutes);
      tell();
    } }, icon('sparkle'), t('setup.days.choose')))),
    question(t('setup.days.long'), long.el),
    sum,
  ] };
}

const likes = (s) => ({ title: t('setup.likes.title'), lead: t('setup.likes.lead'), body: [
  picks({ options: SETUP_LIKES.filter((k) => k !== 'run' || !s.p.limits.noRun).map((k) => ({ value: k, label: kindName(k), icon: KIND_ICON[k] })), value: s.a.likes, multi: true,
    cols: 2, fk: 'like', label: t('setup.likes.title'), onChange: (v) => s.put({ likes: v }) }).el,
  s.p.limits.noRun && info(t('setup.likes.noRun')),
  question(t('wt.kit.title'), picks({ options: GEAR.map((g) => ({ value: g, label: gearName(g) })), value: s.a.gear, multi: true, none: 'none', chips: true, fk: 'gear',
    onChange: (v) => s.put({ gear: v }) }).el, t('setup.likes.gear.hint')),
] });

/** The times a day starts with; they are taken when the rider goes on. */
const usualDay = (p) => ({ wake: '07:00', bed: p.minor ? '21:30' : '22:30', from: '08:00', to: p.minor ? '15:30' : '17:00' });

function day(s) {
  const std = usualDay(s.p);
  const v = { wake: s.a.wake ?? std.wake, bed: s.a.bed ?? std.bed, from: s.a.work?.from ?? std.from, to: s.a.work?.to ?? std.to };
  const night = say();
  const tell = () => { night.textContent = nightText(nightOf(v, s.p.age)); };
  const hours = h('div', { class: 'setup-two' }, ['from', 'to'].map((k) => timeField({ label: t(`setup.${k}`), value: v[k], fk: `work-${k}`, onChange: (x) => {
    v[k] = x;
    s.put({ work: { kind: 'fixed', from: v.from, to: v.to } });
  } }).el));
  const showHours = () => { hours.hidden = s.a.work?.kind !== 'fixed'; };
  showHours();
  tell();
  return { title: t('setup.day.title'), lead: t('setup.day.lead'), leave: () => {
    s.put({ wake: v.wake, bed: v.bed });
    return true;
  }, body: [
    question(t('setup.day.life'), picks({ options: named(OPTIONS.lifestyle, 'wgt.life'), value: s.a.life, chips: true, fk: 'life',
      onChange: (x) => s.put({ life: x }) }).el),
    question(t('setup.day.work'), h('div', { class: 'stack' }, picks({ options: named(s.p.minor ? ['fixed', 'none'] : SETUP_WORK, 'setup.work'), value: s.a.work?.kind ?? null, chips: true, fk: 'work',
      onChange: (kind) => {
        s.put({ work: kind === 'fixed' ? { kind, from: v.from, to: v.to } : { kind } });
        showHours();
      } }).el, hours)),
    question(t('setup.day.sleep'), h('div', { class: 'stack' }, h('div', { class: 'setup-two' }, ['bed', 'wake'].map((k) => timeField({ label: t(`setup.day.${k}`), value: v[k], fk: k,
      onChange: (x) => {
        v[k] = x;
        s.put({ [k]: x });
        tell();
      } }).el)), night)),
  ] };
}

function eat(s) {
  const b12 = info(t('setup.eat.vegan'), { hidden: s.a.diet !== 'vegan' });
  // who should not fast: what the fasting page shows before a first plan (fasting-sheets.js), so that it need not ask again
  const safe = h('div', { class: 'setup-note setup-note--care' }, icon('warning'), h('div', { class: 'fast-safe' }, h('p', null, t('fast.safe.lead')),
    h('ul', { class: 'fast-safe__list' }, SAFETY.map((id) => h('li', null, t(`fast.safe.${id}`)))), h('p', null, t('fast.safe.stop'))));
  const tell = () => { safe.hidden = s.a.fast === null || s.a.fast === 'no' || s.ctx.settings.health.fasting.noted; };
  tell();
  const fasting = s.p.gentle ? info(t('setup.eat.noFast'), { ic: 'heart' })
    : question(t('setup.eat.fast'), picks({ options: FAST_CHOICES.map((f) => ({ value: f, label: t(`setup.fast.${f.replace(':', '-')}`), sub: f === 'no' ? null : t(`setup.fast.${f.replace(':', '-')}.sub`) })),
      value: s.a.fast, fk: 'fast', onChange: (v) => {
        s.put({ fast: v });
        tell();
      } }).el, t('setup.eat.fast.hint'));
  return { title: t('setup.eat.title'), lead: t('setup.eat.lead'), body: [
    question(t('setup.eat.diet'), picks({ options: named(SETUP_DIETS, 'setup.diet'), value: s.a.diet, chips: true, fk: 'diet', onChange: (v) => {
      s.put({ diet: v });
      b12.hidden = v !== 'vegan';
    } }).el),
    b12, fasting, !s.p.gentle && safe,
  ] };
}

function vitamins(s) {
  const listed = s.ctx.health.supplements.entries().filter((x) => !x.off);
  const have = new Set(listed.map((x) => suppOf(x.name)).filter(Boolean));
  const when = question(t('setup.vit.when'), picks({ options: named(['morning', 'noon', 'evening'], 'supp.part'), value: s.a.suppTime ?? 'morning', chips: true, fk: 'supp-time',
    onChange: (v) => s.put({ suppTime: v }) }).el);
  const iron = info(t('labs.iron'), { ic: 'warning' });
  const picked = () => s.a.supps.filter((x) => !have.has(x));
  const tell = () => {
    when.hidden = !picked().length;
    iron.hidden = !picked().includes('iron');
  };
  const labs = h('div', { class: 'stack' });
  const drawLabs = () => {
    const known = s.p.age !== null;
    labs.replaceChildren(...[
      s.a.labs.length > 0 && h('div', { class: 'list' }, s.a.labs.map((x) => labRow(x, { fk: `lab-${x.id}`, onClick: () => edit(x) }))),
      known ? h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'lab-add' }, onClick: () => edit(null) }, icon('plus'), t('labs.add')) : info(t('labs.age')),
    ].filter(Boolean));
  };
  const edit = (entry) => openLabSheet(s.ctx, { entry, now: s.now,
    save: (x) => {
      const id = entry?.id ?? `l${Date.now().toString(36)}`;
      s.put({ labs: entry ? s.a.labs.map((y) => (y.id === id ? { ...x, id } : y)) : [...s.a.labs, { ...x, id }] });
      drawLabs();
    },
    remove: (x) => {
      s.put({ labs: s.a.labs.filter((y) => y.id !== x.id) });
      drawLabs();
    } });
  tell();
  drawLabs();
  return { title: t('setup.vit.title'), lead: t('setup.vit.lead'), body: [
    listed.length > 0 && info(t('setup.vit.have', { list: listed.map((x) => x.name).join(', ') }), { ic: 'pill' }),
    picks({ options: SETUP_SUPPS.filter((id) => !have.has(id)).map((id) => ({ value: id, label: suppName(id) })), value: picked(), multi: true, chips: true, fk: 'supp', label: t('setup.vit.lead'),
      onChange: (v) => {
        s.put({ supps: v });
        tell();
      } }).el,
    when, iron,
    question(t('labs.title'), labs, t('setup.vit.labs')),
  ] };
}

/** Every question's screen by its step (js/core/setup.js SETUP_STEPS, without the first and the last). */
export const STEP_SCREENS = Object.freeze({ born, sex, size, goals, care, weight, sofar, days, likes, day, eat, vitamins });
