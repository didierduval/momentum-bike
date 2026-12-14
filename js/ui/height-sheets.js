// The height tracker's words and sheets (4.0, docs/health/height.md): a height in the rider's unit (cm with a tenth, or feet
// and inches with a tenth), its change, an age in words; the sheets to add or change a height, a person (or the rider's
// own date of birth and sex), the parents' heights, and the 3-month reminder: a calendar event, or (4.2) the Android app's
// own. The log keeps cm.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, DATE_LOCALE, decimal, fmtClock, fmtDate, fmtSigned, isNum } from '../core/format.js';
import { HEIGHT_LIMITS, ME, PEOPLE_MAX, ageParts, farFromProfile, heightsOf, isGrowing, nextMeasureDay, nextRemindAt, oddHeight,
  personOf } from '../core/height.js';
import { dayKey } from '../core/day.js';
import { PARENT_CM } from '../core/height-settings.js';
import { LIMITS, knownHeight, parseIsoDate } from '../core/settings.js';
import { ICS_MIME, appUrl, entryEvent, googleEventUrl, icsEvents } from '../core/calendar.js';
import { fieldError, numberField, parseNumberText, segControl, uid } from './controls.js';
import { dayName, putWithUndo, saveFailed, whenField } from './tracker-parts.js';
import { downloadFile } from './reminders.js';
import { phoneSwitches } from './tracker-reminders.js';
import { CM_PER_IN, birthRange, isoDay, lenUnit, rangeGuard } from './weight-sheets.js';

const DAY = 86_400_000;

// ---- words and units (pure, unit-tested) ---------------------------------------------------------------------------

export const unitsOf = (ctx) => (ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');

/** A height in feet and inches, the inches to a tenth: 151.1 cm → { ft: 4, inch: 11.5 }. @param {number} cm */
export function splitHeight(cm) {
  const tenths = Math.round((cm / CM_PER_IN) * 10);
  const ft = Math.floor(tenths / 120);
  return { ft, inch: (tenths - ft * 120) / 10 };
}

/** Feet and inches back to cm (a tenth). @param {number} ft @param {number} inch */
export const joinHeight = (ft, inch) => Math.round((ft * 12 + inch) * CM_PER_IN * 10) / 10;

/** A height: "152.3 cm", or "4 ft 11.9 in"; '--' without one. Growth needs the tenth, so it always shows in cm. */
export function heightText(cm, units) {
  if (!isNum(cm)) return DASH;
  if (units !== 'imperial') return `${decimal(cm.toFixed(1))} ${t('unit.cm')}`;
  const { ft, inch } = splitHeight(cm);
  return t('wgt.ftIn', { ft, in: decimal(String(inch)) });
}

/** A change of height with its sign: "+1.4 cm", "−0.2 in", "0.0 cm". */
export function changeText(cm, units) {
  if (!isNum(cm)) return DASH;
  return `${fmtSigned(units === 'imperial' ? cm / CM_PER_IN : cm, 1)} ${t(`wgt.unit.${lenUnit(units)}`)}`;
}

/** An age on the calendar: "12 years 4 months", "12 years", "7 months". @param {{ years: number, months: number }|null} a */
export function ageText(a) {
  if (!a) return '';
  const y = a.years > 0 && t('height.age.y', { n: a.years });
  const m = (a.months > 0 || !a.years) && t('height.age.m', { n: a.months });
  return [y, m].filter(Boolean).map((s) => s.replace(' ', '\u00a0')).join(' ');   // a number never leaves its unit
}

/** "+1.4 cm since June", "+0.3 cm since 3 Dec", "+6.0 cm since June 2025": the month when it is over 6 weeks ago. */
export function sinceText(cm, from, units, now) {
  const year = new Date(from.at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' };
  const months = now - from.at > 42 * DAY;
  const date = new Intl.DateTimeFormat(DATE_LOCALE, { ...(months ? { month: 'long' } : { day: 'numeric', month: 'short' }), ...year })
    .format(new Date(from.at));
  return t(months ? 'height.since.month' : 'height.since.day', { change: changeText(cm, units), date });
}

/** A person's name; the rider is "Me". */
export const nameOf = (person) => (person.me ? t('height.me') : person.name);

/** The person the page, the tile and the add sheet open with. */
export const shownPerson = (ctx) => personOf(ctx.settings.health.height.person, ctx.health.people.entries(), ctx.settings);

/** Everyone, in the order of the chips: the rider first while they grow; an adult after the family. */
export function everyone(ctx, now) {
  const people = ctx.health.people.entries();
  const me = personOf(ME, people, ctx.settings);
  const family = people.map((p) => personOf(p.id, people, ctx.settings));
  return isGrowing(me, now) === true ? [me, ...family] : [...family, me];
}

const saveOwn = (ctx, patch) => ctx.saveSettings({ health: { height: { ...ctx.settings.health.height, ...patch } } });
/** Remember who is shown. @param {object} ctx @param {string} id a person's, or 'me' */
export const showPerson = (ctx, id) => saveOwn(ctx, { person: id === ME ? null : id });

// ---- fields --------------------------------------------------------------------------------------------------------

/**
 * A height's field: cm with a tenth, or feet and inches side by side.
 * @param {{ label: string, cm?: number|null, units: string, limits: { min: number, max: number }, last?: number|null,
 *   fk: string, onInput?: () => void }} o last: shown pale in the empty field
 */
export function heightField({ label, cm = null, units, limits, last = null, fk, onInput = () => {} }) {
  const guard = rangeGuard();
  const one = (o) => {
    const f = numberField({ decimals: 1, ...o, onMessage: guard.watch(o.label) });
    f.input.addEventListener('input', onInput);
    return f;
  };
  if (units !== 'imperial') {
    const f = one({ label: t('height.field.cm', { label }), value: cm, limits, placeholder: isNum(last) ? decimal(last.toFixed(1)) : null });
    f.input.dataset.fk = fk;
    return { el: f.el, input: f.input, stop: guard.stop, read: () => parseNumberText(f.input.value, { ...limits, decimals: 1 }).value };
  }
  const now = isNum(cm) ? splitHeight(cm) : null;
  const pale = isNum(last) ? splitHeight(last) : null;
  const ftLim = { min: 1, max: 7 };
  const inLim = { min: 0, max: 11.9 };
  const ft = one({ label: t('height.field.ft'), value: now?.ft ?? null, limits: ftLim, decimals: 0, placeholder: pale ? String(pale.ft) : null });
  const inch = one({ label: t('height.field.in'), value: now?.inch ?? null, limits: inLim, placeholder: pale ? decimal(String(pale.inch)) : null });
  ft.input.dataset.fk = fk;
  inch.input.dataset.fk = `${fk}-in`;
  const id = uid('hgt');
  return { input: ft.input, stop: guard.stop,
    el: h('div', { class: 'field', role: 'group', 'aria-labelledby': id }, h('span', { class: 'field__label', id }, label),
      h('div', { class: 'hgt-ftin' }, ft.el, inch.el)),
    read: () => {
      const f = parseNumberText(ft.input.value, ftLim).value;
      const i = inch.input.value.trim() ? parseNumberText(inch.input.value, { ...inLim, decimals: 1 }).value : 0;
      return f === null || i === null ? null : Math.min(limits.max, Math.max(limits.min, joinHeight(f, i)));
    } };
}

/** The buttons of a sheet's footer. */
const primary = (label, fk, onClick, ic = 'check') => h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk }, onClick },
  icon(ic), h('span', null, label));
const textButton = (label, fk, onClick, { ic = null, danger = false } = {}) => h('button', { class: ['btn btn--text', danger && 'btn--danger'],
  type: 'button', dataset: { fk }, onClick }, ic && icon(ic), label);

// ---- a height ------------------------------------------------------------------------------------------------------

/**
 * Add or change a height: who, the height, the day and the time, how to measure well. A height that does not fit the last
 * one (the rider's first: the profile's) is asked back once; Save then keeps it.
 * @param {object} ctx @param {{ entry?: object|null, who?: string|null, openSheet?: Function, now?: number }} [o]
 *   openSheet: tracker-parts.js andBack() when another sheet asks for the height
 */
export function openHeightSheet(ctx, { entry = null, who = null, openSheet = ctx.ui.sheet, now = Date.now() } = {}) {
  const units = unitsOf(ctx);
  const store = ctx.health.heights;
  let person = personOf(entry?.who ?? who ?? ctx.settings.health.height.person, ctx.health.people.entries(), ctx.settings);
  let asked = false;
  let busy = false;
  let close = null;
  const err = fieldError();
  const ask = h('p', { class: 'dq dq--warn hgt-ask', role: 'alert', hidden: true }, icon('help'), h('span', null));
  const when = whenField({ at: entry?.at ?? now, now });
  const save = primary(t('common.save'), 'height-save', onSave);
  const others = () => heightsOf(store.entries(), person.id).filter((e) => e.id !== entry?.id);
  const unask = () => {
    asked = false;
    ask.hidden = true;
    err.show(null);
    save.lastChild.textContent = t('common.save');
  };
  const slot = h('div');
  let field = null;
  const drawField = () => {
    field = heightField({ label: t('height.field.label'), cm: entry?.cm ?? null, units, limits: HEIGHT_LIMITS.cm,
      last: others().at(-1)?.cm ?? null, fk: 'height-cm', onInput: unask });
    slot.replaceChildren(field.el);
  };
  drawField();
  when.el.addEventListener('input', unask);
  const chips = everyone(ctx, now).map((p) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(p.id === person.id),
    dataset: { fk: `height-who-${p.id}`, who: p.id }, onClick: () => {
      const typed = [...slot.querySelectorAll('input')].map((i) => i.value);
      person = p;
      for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.who === p.id));
      unask();
      drawField();   // the pale last height is this person's; what was typed stays
      slot.querySelectorAll('input').forEach((i, k) => { i.value = typed[k] ?? ''; });
    } }, nameOf(p)));
  const more = h('button', { class: 'chip', type: 'button', dataset: { fk: 'height-who-new' }, onClick: () => {
    close?.();
    openPersonSheet(ctx, { now });
  } }, icon('plus'), t('height.who.new'));
  const whoId = uid('who');

  async function onSave() {
    if (busy || field.stop()) return;   // a typo just set to the range's end: shown first (rangeGuard)
    const at = when.value();
    const cm = field.read();
    if (cm === null) {
      err.show('height.sheet.nothing');
      return;
    }
    if (at === null || when.future() || (person.birthDate && !ageParts(person.birthDate, at))) {
      err.show(at === null ? 'wgt.sheet.noDate' : when.future() ? 'trk.future' : 'height.sheet.beforeBirth');
      return;
    }
    const known = person.me && !others().length ? knownHeight(ctx.settings.profile) : null;
    const odd = asked ? null : farFromProfile(person, { at, cm }, known) ? { kind: 'profile' } : oddHeight(others(), person, { at, cm });
    if (odd) {
      asked = true;
      ask.lastChild.textContent = odd.kind === 'profile' ? t('height.ask.profile', { height: heightText(cm, units), was: heightText(known, units) })
        : odd.kind === 'age' ? t('height.ask.age', { height: heightText(cm, units) }) : t(`height.ask.${odd.kind}`, { diff: changeText(odd.cm, units).replace(/^\+/, ''), height: heightText(odd.than.cm, units),
          date: fmtDate(odd.than.at) });
      ask.hidden = false;
      save.lastChild.textContent = t('height.ask.yes');
      return;
    }
    busy = true;
    const done = await putWithUndo(ctx, store, { ...(entry ?? {}), at, cm, who: person.id },
      t(entry ? 'height.toast.saved' : 'height.toast.added', { name: nameOf(person), height: heightText(cm, units) }), { ic: 'height' });
    busy = false;
    if (!done) return;
    close?.();
    if ((ctx.settings.health.height.person ?? ME) !== person.id) await showPerson(ctx, person.id);
  }

  const del = entry && textButton(t('wgt.sheet.delete'), 'height-delete', async () => {
    if (busy) return;
    busy = true;
    try {
      const gone = await store.remove(entry.id);
      close?.();
      if (gone) {
        ctx.ui.toast(t('height.toast.deleted'), { icon: 'trash', action: { label: t('common.undo'),
          onClick: () => store.put(gone).catch((e) => saveFailed(ctx, e)) } });
      }
    } catch (e) {
      busy = false;
      saveFailed(ctx, e);
    }
  }, { ic: 'trash', danger: true });

  const content = h('div', { class: 'weigh-sheet fam-height' },
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: whoId }, t('height.who')),
      h('div', { class: 'chips chips--wrap', role: 'group', 'aria-labelledby': whoId }, chips, !entry && more)),
    slot, when.el, err.el, ask,
    h('details', { class: 'explain__how hgt-how' }, h('summary', { dataset: { fk: 'height-how' } }, t('height.how.title')),
      h('ul', null, ['shoes', 'wall', 'look', 'book', 'time'].map((k) => h('li', null, t(`height.how.${k}`))))));
  close = openSheet(content, { title: t(entry ? 'height.sheet.edit' : 'today.height.add'), actions: [save, del].filter(Boolean),
    initialFocus: field.input });
  return close;
}

// ---- a person ------------------------------------------------------------------------------------------------------

/**
 * Add or change a family member — a name, a date of birth, boy or girl — or, for the rider (`me`), the profile's date of
 * birth and sex. A new person goes on to their first height.
 * @param {object} ctx @param {{ person?: object|null, now?: number }} [o] person: personOf()'s
 */
export function openPersonSheet(ctx, { person = null, now = Date.now() } = {}) {
  const me = person?.me === true;
  const people = ctx.health.people;
  const stored = person && !me ? people.find(person.id) : null;
  let sex = person?.sex ?? null;
  let busy = false;
  let close = null;
  const ids = [uid('pname'), uid('pborn'), uid('psex')];
  const err = fieldError();
  const name = h('input', { class: 'input', id: ids[0], type: 'text', value: person?.name ?? '', maxlength: '30', autocomplete: 'off',
    enterkeyhint: 'done', dataset: { fk: 'person-name' } });
  const range = me ? birthRange(now) : { min: `${new Date(now).getFullYear() - LIMITS.age.max}-01-01`, max: isoDay(now) };
  const born = h('input', { class: 'input', id: ids[1], type: 'date', value: person?.birthDate ?? '', min: range.min, max: range.max,
    dataset: { fk: 'person-born' } });
  const seg = segControl({ labelledBy: ids[2], value: sex, onPick: (v) => { sex = v; },
    options: [{ value: 'f', label: t(me ? 'set.you.sex.female' : 'height.girl') },
      { value: 'm', label: t(me ? 'set.you.sex.male' : 'height.boy') }] });

  const onSave = async () => {
    if (busy) return;
    const birthDate = born.value || null;
    if (!me && !stored && people.entries().length >= PEOPLE_MAX) {
      err.show('height.person.full', { n: PEOPLE_MAX });
      return;
    }
    if (!me && !name.value.trim()) {
      err.show('height.person.noName');
      return;
    }
    if (birthDate && (!parseIsoDate(birthDate) || birthDate < range.min || birthDate > range.max)) {
      err.show('height.person.badDate');
      return;
    }
    busy = true;
    if (me) {
      await ctx.saveSettings({ profile: { ...(birthDate ? { birthDate, birthYear: Number(birthDate.slice(0, 4)) } : {}),
        ...(sex ? { sex: sex === 'm' ? 'male' : 'female' } : {}) } });
      close?.();
      return;
    }
    const entry = { ...(stored ?? {}), at: stored?.at ?? now, name: name.value, birthDate, sex };
    if (stored) {
      const done = await putWithUndo(ctx, people, entry, t('height.toast.person', { name: name.value.trim() }), { ic: 'user' });
      busy = false;
      if (done) close?.();
      return;
    }
    try {   // no toast: the sheet of their first height follows, with their name on it; the person's own sheet removes them
      const x = await people.put(entry);
      close?.();
      await showPerson(ctx, x.id);
      openHeightSheet(ctx, { who: x.id, now });
    } catch (e) {
      busy = false;
      saveFailed(ctx, e);
    }
  };

  const del = stored && textButton(t('height.person.remove'), 'person-delete', async () => {
    if (busy) return;
    busy = true;
    const heights = ctx.health.heights;
    const theirs = heightsOf(heights.entries(), stored.id);
    try {
      await heights.update((list) => list.filter((e) => e.who !== stored.id));
      await people.remove(stored.id);
      const wasShown = ctx.settings.health.height.person === stored.id;
      if (wasShown) await showPerson(ctx, ME);
      close?.();
      ctx.ui.toast(t('height.toast.noPerson', { name: stored.name }), { icon: 'trash', action: { label: t('common.undo'), onClick: async () => {
        try {
          await people.put(stored);
          await heights.update((list) => [...list, ...theirs]);
          if (wasShown) await showPerson(ctx, stored.id);
        } catch (e) {
          saveFailed(ctx, e);
        }
      } } });
    } catch (e) {
      busy = false;
      saveFailed(ctx, e);
    }
  }, { ic: 'trash', danger: true });

  const content = h('div', { class: 'weigh-sheet fam-height' },
    !me && h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[0] }, t('height.person.name')), name),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[1] }, t('set.you.born')), born),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids[2] }, t('height.person.sex')), seg.el),
    err.el,
    h('p', { class: 'dq' }, icon('info'), h('span', null, t('height.person.why'))));
  const old = Boolean(stored || me);
  close = ctx.ui.sheet(content, { title: me ? t('height.person.me') : stored ? stored.name : t('height.person.add'),
    actions: [primary(t(old ? 'common.save' : 'height.person.next'), 'person-save', onSave, old ? 'check' : 'chevron-right'), del].filter(Boolean),
    initialFocus: me ? born : name });
  return close;
}

// ---- the parents' heights ------------------------------------------------------------------------------------------

/** "How tall might they be": the parents' heights, saved with the person (the rider's own in the settings). */
export function openParentsSheet(ctx, person) {
  const units = unitsOf(ctx);
  const err = fieldError();
  const field = (who) => heightField({ label: t(`height.parents.${who}`), cm: person[`${who}Cm`], units, limits: PARENT_CM, fk: `parent-${who}` });
  const mother = field('mother');
  const father = field('father');
  let close = null;
  const put = async (motherCm, fatherCm) => {
    try {
      if (person.me) await saveOwn(ctx, { motherCm, fatherCm });
      else await ctx.health.people.put({ ...ctx.health.people.find(person.id), motherCm, fatherCm });
      close?.();
    } catch (e) {
      saveFailed(ctx, e);
    }
  };
  const save = primary(t('common.save'), 'parents-save', () => {
    if ([mother.stop(), father.stop()].includes(true)) return;
    const [m, f] = [mother.read(), father.read()];
    if (m === null || f === null) err.show('height.parents.both');
    else put(m, f);
  });
  const clear = (person.motherCm !== null || person.fatherCm !== null)
    && textButton(t('height.parents.remove'), 'parents-remove', () => put(null, null));
  close = ctx.ui.sheet(h('div', { class: 'weigh-sheet fam-height' }, h('p', { class: 'sheet__lead' }, t('height.parents.lead')),
    mother.el, father.el, err.el),
  { title: t('height.parents.title'), actions: [save, clear].filter(Boolean), initialFocus: mother.input });
  return close;
}

// ---- the reminder --------------------------------------------------------------------------------------------------

/** The reminder's event: every 3 months from `day` at `time`; no name in it, since a calendar is another service. */
export function reminderEvent(day, time) {
  const ev = entryEvent({ start: day, freq: 'month', every: 3, monthBy: 'date', end: 'never' }, { fromKey: day, time, minutes: 15 });
  return ev ? { ev, texts: (href) => ({ title: t('height.remind.event'), details: t('remind.event.details', { url: appUrl(href) }) }) } : null;
}

/** When this phone's own reminder rings next (4.2), or null: it is off here, or nobody is followed. @param {object} ctx */
const nextHere = (ctx, now) => (ctx.phone?.reminders?.on('height')
  ? nextRemindAt(ctx.settings, ctx.health.people.entries(), ctx.health.heights.entries(), now) : null);

/** The reminder row's second line: that this phone does it, and when next, or why every 3 months. @param {object} ctx */
export function heightRemindText(ctx, now) {
  const at = nextHere(ctx, now);
  return at === null ? t('height.remind.sub') : t('height.remind.next', { when: t('wgt.when', { day: dayName(dayKey(at), now), time: fmtClock(at) }) });
}

/**
 * "Every 3 months": the first day and the time, then Google Calendar or an .ics file; 4.2: in the Android app (from 1.5.0) a
 * switch, and the calendar while it is off. Nothing but the phone's own is kept (settings.health.height.remind).
 */
export function openHeightReminder(ctx, { last = null, now = Date.now(), download = downloadFile } = {}) {
  const ids = [uid('rday'), uid('rtime')];
  const next = nextHere(ctx, now);
  const day = h('input', { class: 'input', id: ids[0], type: 'date', value: next === null ? nextMeasureDay(last, now) : isoDay(next),
    min: isoDay(now), dataset: { fk: 'height-remind-day' } });
  const time = h('input', { class: 'input', id: ids[1], type: 'time', value: ctx.settings.health.height.remind?.time ?? '09:00',
    dataset: { fk: 'height-remind-time' } });
  const href = globalThis.location?.href;
  let close = null;
  const here = phoneSwitches(ctx, [{ name: 'height', label: t('remind.here'),
    keep: (on) => saveOwn(ctx, { remind: on ? { day: day.value, time: time.value } : null }) }], () => sync());
  const google = primary(t('remind.google'), 'height-remind-google', () => {
    const r = reminderEvent(day.value, time.value);
    const url = r && googleEventUrl(r.ev, r.texts(href));
    if (!url) return;
    globalThis.open?.(url, '_blank', 'noopener');   // inside the tap: a new tab, never a blocked pop-up
    close?.();
  }, 'calendar');
  const file = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'height-remind-ics' }, onClick: () => {
    const r = reminderEvent(day.value, time.value);
    const text = r && icsEvents([{ ...r.ev, ...r.texts(href), alarm: t('height.remind.event'), uid: `height-${now.toString(36)}@momentum` }],
      { now: new Date(), url: appUrl(href) });
    if (!text) return;
    download(text, t('height.remind.file'), ICS_MIME);
    close?.();
    ctx.ui.toast(t('remind.saved'));
  } }, icon('download'), t('remind.ics'));
  const calendar = here && h('div', { class: 'trk-cal' }, google, file);
  if (here) google.className = 'btn btn--ghost';
  const sync = () => {
    const ok = Boolean(reminderEvent(day.value, time.value));
    google.disabled = !ok;
    file.disabled = !ok;
    if (!here) return;
    here.allow(ok);
    calendar.hidden = here.any();
  };
  const changed = () => {
    sync();
    if (here?.any() && !google.disabled) saveOwn(ctx, { remind: { day: day.value, time: time.value } });   // it moves with them
  };
  for (const el of [day, time]) el.addEventListener('input', changed);
  sync();
  close = ctx.ui.sheet(h('div', { class: 'weigh-sheet' }, h('p', { class: 'sheet__lead' }, t(here ? 'height.remind.lead.app' : 'height.remind.lead')),
    h('div', { class: 'weigh-sheet__when' },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[0] }, t('height.remind.first')), day),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[1] }, t('remind.time')), time)),
    here ? [here.el, calendar] : h('p', { class: 'dq' }, icon('info'), h('span', null, t('trk.remind.calendar')))),
  { title: t('height.remind.title'), ...(here ? {} : { actions: [google, file] }) });
  return close;
}
