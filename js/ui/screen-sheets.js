// 3.15 (ARCHITECTURE §10 D58, UX §7.72): the editors of what the rider sees — a list editor (a switch per item, ↑ / ↓
// to order the ones shown), the ride screen's page views (All numbers, Graph, Laps) that Settings › Bike rides › Ride
// screen shows, and the sheets of Floating numbers (Bike rides), Notifications and the home-screen widget (General).
// Each save goes through ctx's save (settings sync per field); the view redraws from the settings it gets back.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import {
  FLOAT_CHOICES, FLOAT_MAX, GRAPH_LANES, LAP_STATS, NOTE_CHOICES, NOTE_DEFAULT, NOTE_MAX, NUMBERS_NOW, NUMBERS_RIDE,
  WIDGET_ITEMS, editorRows, moveItem, toggleItem, validateFloat, validateNotify, validatePages, validateWidget,
} from '../core/screen-config.js';
import { noteValues } from '../native/live.js';

let seq = 0;
const uid = (p) => `${p}-${Date.now().toString(36)}-${(seq += 1)}`;

/** The automatic floating numbers (js/ui/floating.js floatOrder with a power hero): what the editor starts from. */
export const FLOAT_AUTO = Object.freeze(['time', 'power', 'cadence', 'heartRate', 'distance']);

/** The words of an All numbers item (as the page labels it). @param {string} key */
export function numberName(key) {
  if (key === 'powerZone') return t('nums.zonePower');
  if (key === 'hrZone') return t('nums.zoneHr');
  return t(`label.${key}`);
}

/** The words of a metric in the floating window and the notifications (the layout picker's). @param {string} key */
export const metricName = (key) => t(`layout.metric.${key}`);

/** A switch button (UX §4.4): role switch, aria-checked. */
function switchEl({ label, on, disabled = false, onToggle, describedBy = null }) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label,
    'aria-describedby': describedBy, disabled }, h('span', { class: 'switch__thumb' }));
  el.addEventListener('click', () => onToggle(el.getAttribute('aria-checked') !== 'true'));
  return el;
}

/** A row with a switch; the whole row toggles it. */
function switchRowEl({ title, sub = '', on, disabled = false, onToggle, fk }) {
  const subId = sub ? uid('sub') : null;
  const sw = switchEl({ label: title, on, disabled, onToggle, describedBy: subId });
  const row = h('div', { class: 'list-row list-row--static', dataset: fk ? { fk } : undefined },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
      sub ? h('span', { class: 'list-row__sub', id: subId }, sub) : null), sw);
  row.addEventListener('click', (e) => { if (!sw.contains(e.target) && !sw.disabled) sw.click(); });
  return { row, sw };
}

/** A radio list (UX §4.4): one row per option, the chosen one checked. */
function radioList({ label, options, value, onPick }) {
  const rows = options.map((o) => {
    const on = o.value === value;
    const btn = h('button', { class: 'list-row', type: 'button', role: 'radio', aria: { checked: String(on) },
      dataset: { value: String(o.value) } },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, o.label),
      o.sub ? h('span', { class: 'list-row__sub' }, o.sub) : null),
    h('span', { class: 'list-row__value' }, on ? icon('check') : null));
    btn.addEventListener('click', () => { if (!on) onPick(o.value); });
    return btn;
  });
  return h('div', { class: 'list', role: 'radiogroup', 'aria-label': label }, rows);
}

/**
 * The list editor (UX §7.72): every item with a switch, the shown ones first in their order with ↑ / ↓, then the
 * hidden ones in the usual order. A switch on adds the item after the shown ones (greyed out once `max` are shown);
 * off takes it out (not below `min`). Focus stays on the control used, across the redraw.
 * @param {{ known: readonly string[], get: () => string[]|null, set: (list: string[]) => Promise<any>|any,
 *   name: (key: string) => string, max?: number, min?: number, label: string, fk?: string }} o
 * @returns {{ el: HTMLElement, render: () => void }}
 */
export function listEditor({ known, get, set, name, max = Infinity, min = 0, label, fk = 'list' }) {
  const el = h('div', { class: 'list order-list', role: 'group', 'aria-label': label, dataset: { fk } });
  let busy = false;
  const apply = (next, focus) => {
    if (busy) return;
    busy = true;
    Promise.resolve(set(next)).catch(() => {}).finally(() => {
      busy = false;
      render(focus);
    });
  };
  function render(focus = null) {
    const shown = (get() ?? known).filter((k) => known.includes(k));
    const rows = editorRows(shown, known);
    const nOn = shown.length;
    el.replaceChildren(...rows.map((r, i) => {
      const title = name(r.key);
      const move = (dir) => apply(moveItem(shown, r.key, dir), { key: r.key, what: dir < 0 ? 'up' : 'down' });
      const up = h('button', { class: 'icon-btn order-list__move', type: 'button', disabled: i === 0,
        'aria-label': t('scr.moveUp', { name: title }), dataset: { move: 'up' } }, icon('arrow-up'));
      const down = h('button', { class: 'icon-btn order-list__move', type: 'button', disabled: i === nOn - 1,
        'aria-label': t('scr.moveDown', { name: title }), dataset: { move: 'down' } }, icon('arrow-down'));
      up.addEventListener('click', () => move(-1));
      down.addEventListener('click', () => move(+1));
      const blocked = r.on ? nOn <= min : nOn >= max;
      const sw = switchEl({ label: title, on: r.on, disabled: blocked, onToggle: (on) => apply(
        toggleItem(shown, r.key, on, { max, min }), { key: r.key, what: 'switch' }) });
      sw.dataset.move = 'switch';
      const row = h('div', { class: ['list-row', 'list-row--static', 'order-list__row', !r.on && 'is-off'],
        dataset: { key: r.key } },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)),
      r.on ? h('span', { class: 'order-list__moves' }, up, down) : null, sw);
      return row;
    }));
    if (focus) {
      const row = el.querySelector(`[data-key="${focus.key}"]`);
      const want = row?.querySelector(`[data-move="${focus.what}"]`);
      const target = want && !want.disabled ? want : row?.querySelector('[data-move="switch"]');
      target?.focus({ preventScroll: false });
    }
  }
  render();
  return { el, render };
}

/**
 * The ride screen's page views of Settings › Bike rides › Ride screen (UX §7.72): All numbers, Graph and Laps — each
 * a "Show this page" switch and what the page shows. Main has its own view (the schematic, in views/settings.js).
 * @param {'numbers'|'graph'|'laps'} page
 * @param {{ S: () => object, save: (patch: object) => Promise<any> }} io
 * @returns {{ el: HTMLElement, render: () => void }}
 */
export function pageEditor(page, { S, save }) {
  const el = h('div', { class: 'scr-page', dataset: { page } });
  const P = () => validatePages(S()?.display?.pages);
  const put = (patch) => save({ display: { pages: { ...P(), ...patch } } });
  const head = (key) => h('h3', { class: 'overline scr-page__head' }, t(key));

  function render() {
    const p = P();
    const shown = !p.off.includes(page);
    const parts = [];
    const showRow = switchRowEl({ title: t('scr.showPage'), on: shown, fk: `show-${page}`, onToggle: (on) => put({
      off: on ? p.off.filter((k) => k !== page) : [...p.off, page] }).finally(render) });
    parts.push(h('div', { class: 'list' }, showRow.row));
    if (page === 'numbers') {
      const now = listEditor({ known: NUMBERS_NOW, get: () => P().now, label: t('nums.now'), fk: 'nums-now',
        name: numberName, set: (list) => put({ now: list }) });
      const ride = listEditor({ known: NUMBERS_RIDE, get: () => P().ride, label: t('nums.ride'), fk: 'nums-ride',
        name: numberName, set: (list) => put({ ride: list }) });
      const mini = switchRowEl({ title: t('nums.laps'), sub: t('scr.lapsMini'), on: p.lapsMini, fk: 'nums-laps',
        onToggle: (on) => put({ lapsMini: on }).finally(render) });
      parts.push(head('nums.now'), now.el, head('nums.ride'), ride.el, head('nums.laps'), h('div', { class: 'list' }, mini.row));
    } else if (page === 'graph') {
      parts.push(head('scr.graph.window'), radioList({ label: t('scr.graph.window'), value: p.graphWindow,
        options: [{ value: 'whole', label: t('graph.whole') }, { value: 'last10', label: t('graph.last10') }],
        onPick: (v) => put({ graphWindow: v }).finally(render) }));
      parts.push(head('scr.graph.lanes'), h('div', { class: 'list' }, GRAPH_LANES.map((k) => switchRowEl({
        title: t(`graph.lane.${k}`), on: p.graphLanes.includes(k), fk: `lane-${k}`,
        onToggle: (on) => put({ graphLanes: GRAPH_LANES.filter((x) => (x === k ? on : p.graphLanes.includes(x))) })
          .finally(render) }).row)));
      parts.push(head('graph.zones'), radioList({ label: t('graph.zones'), value: p.graphZones,
        options: [{ value: 'auto', label: t('scr.graph.zones.auto') }, { value: 'power', label: t('graph.zonesPower') },
          { value: 'hr', label: t('graph.zonesHr') }, { value: 'off', label: t('scr.graph.zones.off') }],
        onPick: (v) => put({ graphZones: v }).finally(render) }));
    } else {
      const stats = listEditor({ known: LAP_STATS, get: () => P().lapStats, label: t('scr.laps.card'), fk: 'lap-stats',
        name: numberName, set: (list) => put({ lapStats: list }) });
      const table = switchRowEl({ title: t('scr.laps.table'), sub: t('scr.laps.tableSub'), on: p.lapTable, fk: 'lap-table',
        onToggle: (on) => put({ lapTable: on }).finally(render) });
      parts.push(head('scr.laps.card'), stats.el, head('scr.laps.tableHead'), h('div', { class: 'list' }, table.row));
    }
    const focused = el.contains(globalThis.document?.activeElement) ? globalThis.document.activeElement : null;
    const fk = focused?.closest?.('[data-fk]')?.dataset?.fk ?? null;
    el.replaceChildren(...parts);
    if (fk) el.querySelector(`[data-fk="${fk}"] .switch, [data-fk="${fk}"]`)?.focus?.();
    el.classList.toggle('is-off', !shown);
  }
  render();
  return { el, render };
}

/** "Shown" or "Hidden" for a page row of the Ride screen sheet. @param {object} settings @param {string} page */
export function pageValue(settings, page) {
  return t(validatePages(settings?.display?.pages).off.includes(page) ? 'scr.hidden' : 'scr.shown');
}

/**
 * Bike rides › Floating numbers (UX §7.72): which numbers float, in order, 1–6 (Automatic: the clock, the big number
 * and the rest of power · cadence · heart rate · distance, as before 3.15).
 * @param {{ openSheet: Function, save: Function, S: () => object }} io
 */
export function openFloatSheet({ openSheet, save, S }) {
  const auto = switchRowEl({ title: t('scr.float.auto'), sub: t('scr.float.autoSub'), on: false, onToggle: () => {} });
  const editor = listEditor({ known: FLOAT_CHOICES, max: FLOAT_MAX, min: 1, label: t('scr.float.title'), fk: 'float',
    get: () => validateFloat(S()?.display?.float) ?? [...FLOAT_AUTO], name: metricName,
    set: (list) => save({ display: { float: list } }).then(sync) });
  const count = h('p', { class: 'field__hint', 'aria-live': 'polite' });
  const autoBox = h('div', { class: 'list' }, auto.row);
  function sync() {
    const chosen = validateFloat(S()?.display?.float);
    auto.sw.setAttribute('aria-checked', String(!chosen));
    editor.el.classList.toggle('is-auto', !chosen);
    count.textContent = t('scr.float.count', { n: (chosen ?? FLOAT_AUTO).length, max: FLOAT_MAX });
  }
  auto.sw.addEventListener('click', () => {
    const chosen = validateFloat(S()?.display?.float);
    save({ display: { float: chosen ? null : [...FLOAT_AUTO] } }).then(() => {
      editor.render();
      sync();
    });
  });
  sync();
  openSheet(h('div', { class: 'scr-sheet' }, h('p', { class: 'sheet__lead' }, t('scr.float.lead')), autoBox,
    h('h3', { class: 'overline scr-page__head' }, t('scr.float.which')), editor.el, count),
  { title: t('scr.float.title'), initialFocus: auto.sw });
}

/** The Floating numbers row's value: "Automatic" or "4 numbers". @param {object} settings */
export function floatValue(settings) {
  const chosen = validateFloat(settings?.display?.float);
  return chosen ? t('scr.numbers', { n: chosen.length }) : t('set.riding.layout.auto');
}

/**
 * General › Notifications (UX §7.72): the numbers the phone's notifications show — the app's live notification while
 * an activity runs, and the alerts' notification (Chrome and the app) — 0–4, in order.
 * @param {{ openSheet: Function, save: Function, S: () => object, inApp?: boolean }} io
 */
export function openNotifySheet({ openSheet, save, S, inApp = false }) {
  const example = h('p', { class: 'field__hint', 'aria-live': 'polite' });
  const reset = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('refresh'), t('scr.reset'));
  // the example line says the chosen numbers in their order; Reset is off at the default
  const sync = () => {
    const list = validateNotify(S()?.display?.notify);
    example.textContent = noteExample(list, S()?.units);
    example.hidden = !example.textContent;
    reset.disabled = list.length === NOTE_DEFAULT.length && list.every((k, i) => k === NOTE_DEFAULT[i]);
  };
  const editor = listEditor({ known: NOTE_CHOICES, max: NOTE_MAX, label: t('scr.notify.title'), fk: 'notify',
    get: () => validateNotify(S()?.display?.notify), name: metricName,
    set: (list) => Promise.resolve(save({ display: { notify: list } })).finally(sync) });
  reset.addEventListener('click', () => Promise.resolve(save({ display: { notify: [...NOTE_DEFAULT] } }))
    .finally(() => { editor.render(); sync(); }));
  sync();
  openSheet(h('div', { class: 'scr-sheet' },
    h('p', { class: 'sheet__lead' }, t(inApp ? 'scr.notify.leadApp' : 'scr.notify.lead')), example, editor.el,
    h('p', { class: 'field__hint' }, t('scr.notify.max', { max: NOTE_MAX }))),
  { title: t('scr.notify.title'), actions: reset });
}

/** A made-up ride the example line is drawn from (UX §7.72). */
const NOTE_SAMPLE = Object.freeze({ kind: 'ride', power: 180, hr: 142, cadence: 85, distanceM: 12_400, speedKmh: 28.6,
  kcal: 320 });

/**
 * The Notification numbers sheet's example: "For example: 180 W · 142 bpm · 85 rpm · 12.40 km" in the chosen order
 * and units; '' with no number chosen.
 * @param {readonly string[]} list
 * @param {unknown} [units] settings.units
 */
export function noteExample(list, units = 'metric') {
  const values = noteValues({ ...NOTE_SAMPLE, units: units === 'imperial' ? 'imperial' : 'metric' }, list, t);
  return values.length ? t('scr.notify.example', { values: values.join(' · ') }) : '';
}

/** The Notifications row's value: "Power, Heart rate…" (the first two) or "Time only". @param {object} settings */
export function notifyValue(settings) {
  const list = validateNotify(settings?.display?.notify);
  if (!list.length) return t('scr.notify.none');
  return t('scr.numbers', { n: list.length });
}

/**
 * General › Home-screen widget (the Android app; UX §7.72): a switch per part, drawn top to bottom in this order;
 * the widget shows as many as its size fits.
 * @param {{ openSheet: Function, save: Function, S: () => object }} io
 */
export function openWidgetSheet({ openSheet, save, S }) {
  const list = h('div', { class: 'list', role: 'group', 'aria-label': t('scr.widget.title') });
  const render = (focusKey = null) => {
    const on = validateWidget(S()?.display?.widget);
    list.replaceChildren(...WIDGET_ITEMS.map((k) => {
      const r = switchRowEl({ title: t(`scr.widget.${k}`), sub: t(`scr.widget.${k}.sub`), on: on.includes(k),
        disabled: on.length <= 1 && on.includes(k), fk: `widget-${k}`,
        onToggle: (yes) => save({ display: { widget: WIDGET_ITEMS.filter((x) => (x === k ? yes : on.includes(x))) } })
          .then(() => render(k)) });
      return r.row;
    }));
    if (focusKey) list.querySelector(`[data-fk="widget-${focusKey}"] .switch`)?.focus();
  };
  render();
  openSheet(h('div', { class: 'scr-sheet' }, h('p', { class: 'sheet__lead' }, t('scr.widget.lead')), list,
    h('p', { class: 'field__hint' }, t('scr.widget.fit'))), { title: t('scr.widget.title') });
}

/** The widget row's value: how many parts it shows. @param {object} settings */
export function widgetValue(settings) {
  return t('scr.parts', { n: validateWidget(settings?.display?.widget).length });
}
