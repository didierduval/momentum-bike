// The setup's own controls (4.9, ARCHITECTURE §10 D72, UX §7.81): a question with its choices, choices as rows or chips
// (one, or several in the order they were tapped), a date of birth in three number fields, a time, a note. A choice is a
// button with aria-pressed: a tap chooses it, the arrow keys do not (some screens go on by themselves after a choice).
// Nothing is stored here; every control tells its caller. Styles: css/setup.css.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { UI_LOCALE } from '../core/format.js';
import { ageOn, parseIsoDate } from '../core/settings.js';
import { fieldError, numberField, parseNumberText, uid } from './controls.js';

/** A question of a screen: its words over its controls, and a small line under them. */
export function question(title, content, hint = null) {
  const id = uid('sq');
  return h('section', { class: 'setup-q', role: 'group', 'aria-labelledby': id },
    h('h2', { class: 'setup-q__title', id }, title), content, hint && h('p', { class: 'field__hint' }, hint));
}

/** A note under a question. `kind`: 'care' for what has to be read, else a quiet line. */
export const info = (text, { ic = 'info', kind = '', hidden = false } = {}) => h('p', { class: ['setup-note', kind && `setup-note--${kind}`], hidden },
  icon(ic), h('span', null, text));

// ---- choices ---------------------------------------------------------------------------------------------------------

/**
 * The list after a tap on one of several choices: on or off, `none` alone, and what excludes each other never together.
 * @param {string[]} now @param {string} v the one tapped @param {{ none?: string|null, apart?: Record<string, string> }} [o]
 * @returns {string[]} in the order they were tapped
 */
export function tapped(now, v, { none = null, apart = {} } = {}) {
  if (now.includes(v)) return now.filter((x) => x !== v);
  if (v === none) return [v];
  return [...now.filter((x) => x !== none && x !== apart[v]), v];
}

/**
 * Choices as buttons: rows with an icon, a name and a line under it, or chips.
 * @param {{ options: { value: string, label: string, sub?: string, icon?: string }[], value: string|null|string[], multi?: boolean,
 *   none?: string|null, apart?: Record<string, string>, chips?: boolean, cols?: 1|2|3, fk: string, label?: string,
 *   mark?: (place: number) => string, onChange: (v: any, tapped: string) => void }} o
 *   value: an array with `multi`; mark: the word on a chosen row, by its place in the order (0: first)
 * @returns {{ el: HTMLElement, set: (v: any) => void }}
 */
export function picks({ options, value, multi = false, none = null, apart = {}, chips = false, cols = 1, fk, label = null, mark = null, onChange }) {
  let now = multi ? [...value] : value;
  const items = options.map((o) => {
    const tag = chips ? null : h('span', { class: 'pick__mark' });
    const el = h('button', { class: chips ? 'chip' : 'pick', type: 'button', dataset: { fk: `${fk}-${o.value}` }, onClick: () => {
      now = multi ? tapped(now, o.value, { none, apart }) : o.value;
      paint();
      onChange(multi ? [...now] : now, o.value);
    } }, ...(chips ? [o.icon && icon(o.icon), o.label] : [
      o.icon && h('span', { class: 'pick__ic', 'aria-hidden': 'true' }, icon(o.icon)),
      h('span', { class: 'pick__text' }, h('span', { class: 'pick__title' }, o.label), o.sub && h('span', { class: 'pick__sub' }, o.sub)), tag]));
    return { o, el, tag };
  });
  const paint = () => {
    for (const { o, el, tag } of items) {
      const on = multi ? now.includes(o.value) : now === o.value;
      el.setAttribute('aria-pressed', String(on));
      tag?.replaceChildren(...(on ? [mark && h('span', { class: 'pick__word' }, mark(now.indexOf(o.value))), icon('check')].filter(Boolean) : []));
    }
  };
  paint();
  const el = h('div', { class: chips ? 'chips chips--wrap' : ['picks', cols > 1 && `picks--${cols}`], role: label ? 'group' : null, 'aria-label': label }, items.map((x) => x.el));
  return { el, set(v) {
    now = multi ? [...v] : v;
    paint();
  } };
}

/** The seven days as buttons, Monday first. @param {{ days: { code: string, short: string, long: string }[], value: string[], onChange: (v: string[]) => void }} o */
export function dayPicks({ days, value, onChange }) {
  let now = [...value];
  const items = days.map((d) => h('button', { class: 'setup-day', type: 'button', 'aria-label': d.long, dataset: { fk: `day-${d.code}`, day: d.code },
    onClick: () => {
      now = tapped(now, d.code);
      paint();
      onChange([...now]);
    } }, d.short.replace('.', '')));
  const paint = () => { for (const b of items) b.setAttribute('aria-pressed', String(now.includes(b.dataset.day))); };
  paint();
  return { el: h('div', { class: 'setup-days' }, items), set(v) {
    now = [...v];
    paint();
  } };
}

// ---- fields ----------------------------------------------------------------------------------------------------------

/**
 * A number in a field that may stay empty.
 * @param {{ label: string, value?: number|null, limits: { min: number, max: number }, decimals?: number, fk: string,
 *   onMessage?: (key: string|null) => void, onValue: (v: number|null) => void }} o onValue: null while it is empty or no number
 */
export function numField({ label, value = null, limits, decimals = 0, fk, onMessage, onValue }) {
  const f = numberField({ label, value, limits, decimals, onMessage });
  const tell = () => onValue(parseNumberText(f.input.value, { ...limits, decimals }).value);
  f.input.dataset.fk = fk;
  f.input.addEventListener('input', tell);
  f.input.addEventListener('change', tell);
  return f;
}

/** A time of the day. @param {{ label: string, value: string, fk: string, onChange: (time: string) => void }} o */
export function timeField({ label, value, fk, onChange }) {
  const id = uid('st');
  const input = h('input', { class: 'input', id, type: 'time', value, dataset: { fk } });
  input.addEventListener('change', () => {
    if (input.value) onChange(input.value);
    else input.value = value;   // the phone's clock has a Clear button: a time stays a time
  });
  return { el: h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input), input };
}

/** Day, month and year in the order the phone's language writes them. @param {string|undefined} [locale] @returns {('day'|'month'|'year')[]} */
export function dateOrder(locale = UI_LOCALE) {
  const parts = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(new Date(2000, 10, 22))
    .map((x) => x.type).filter((x) => ['day', 'month', 'year'].includes(x));
  return parts.length === 3 ? parts : ['day', 'month', 'year'];
}

/**
 * What three typed numbers say: a date, nothing yet, or what is wrong with it.
 * @param {{ day: string, month: string, year: string }} v @param {number} now ms @param {{ min: number, max: number }} ages
 * @returns {{ iso: string|null, empty: boolean, error: 'setup.born.bad'|'setup.born.min'|null }}
 */
export function readBirth({ day, month, year }, now, ages) {
  const [d, m, y] = [day, month, year].map((s) => String(s).trim());
  const empty = !d && !m && !y;
  if (!/^\d{1,2}$/.test(d) || !/^\d{1,2}$/.test(m) || !/^\d{4}$/.test(y)) return { iso: null, empty, error: empty ? null : 'setup.born.bad' };
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  if (!parseIsoDate(iso)) return { iso: null, empty, error: 'setup.born.bad' };
  const age = ageOn({ birthDate: iso }, now);
  if (age === null || age > ages.max || new Date(`${iso}T00:00`).getTime() > now) return { iso: null, empty, error: 'setup.born.bad' };
  // the settings keep a date whose year makes someone 10 this year
  return Number(y) > new Date(now).getFullYear() - ages.min ? { iso: null, empty, error: 'setup.born.min' } : { iso, empty, error: null };
}

/**
 * A date of birth as three numbers: quicker than a calendar that opens on today.
 * @param {{ value: string|null, now: number, ages: { min: number, max: number }, onInput: (r: ReturnType<typeof readBirth>) => void }} o
 * @returns {{ el: HTMLElement, read: () => ReturnType<typeof readBirth>, check: () => boolean }} check: false shows what is wrong
 */
export function birthFields({ value, now, ages, onInput }) {
  const [y = '', m = '', d = ''] = value ? value.split('-') : [];
  const start = { day: d.replace(/^0/, ''), month: m.replace(/^0/, ''), year: y };
  const err = fieldError();
  const inputs = {};
  const read = () => readBirth({ day: inputs.day.value, month: inputs.month.value, year: inputs.year.value }, now, ages);
  const order = dateOrder();
  const fields = order.map((part, i) => {
    const id = uid('sb');
    const long = part === 'year' ? 4 : 2;
    const input = h('input', { class: 'input', id, type: 'text', inputmode: 'numeric', autocomplete: `bday-${part}`, maxlength: String(long),
      enterkeyhint: i < 2 ? 'next' : 'done', value: start[part], placeholder: t(`setup.born.${part}.ph`), 'aria-describedby': err.el.id, dataset: { fk: `born-${part}` } });
    inputs[part] = input;
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '');
      err.show(null);
      const full = input.value.length === long || (part === 'day' && Number(input.value) > 3) || (part === 'month' && Number(input.value) > 1);
      if (full && order[i + 1] && !inputs[order[i + 1]].value) inputs[order[i + 1]].focus();
      onInput(read());
    });
    return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t(`setup.born.${part}`)), input);
  });
  return { el: h('div', { class: 'setup-birth' }, h('div', { class: 'setup-birth__row' }, fields), err.el), read, check() {
    const r = read();
    err.show(r.error);
    if (r.error) inputs[order[0]].focus();
    return r.error === null;
  } };
}
