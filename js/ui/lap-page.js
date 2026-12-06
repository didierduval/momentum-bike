// 2.14.0 the lap page (UX §7.56): every lap of the ride with its time, distance, average power, cadence, heart rate
// and speed and what started it (your tap, the auto lap by distance or time, an alert, a workout step). A lap other
// than lap 1 can be deleted — it joins the lap before it — or get another trigger. During the ride a long press on
// the Lap button (or "All laps" on the Laps page) opens it and the recorder changes; after the ride "All laps" on the
// ride's Laps card opens it and the saved ride changes. The auto lap's marks count from the ride start (2.13.6), so
// neither moves the laps still to come. Shown at the top during the ride: the Race each lap chip (2.10.0).

import * as dom from './dom.js';
import { t } from './strings.js';
import { DASH, fmtDuration, fmtInt, distance as fmtDistance, speed as fmtSpeed } from '../core/format.js';
import { choiceGroup } from './controls.js';
import { LAP_TRIGGERS } from '../ride/recorder.js';
import { lapPageRow } from '../ride/lap-edit.js';

const h = (...args) => dom.h(...args);

/** What started a lap, in words (lap 1: the start; an older ride: not recorded). */
export function triggerText(row) {
  if (row.index === 1) return t('lapPage.trig.start');
  return t(`lapPage.trig.${row.trigger ?? 'none'}`);
}

/**
 * The six numbers of a lap row as shown: [value, unit] for time, distance, power, cadence, heart rate and speed.
 * @param {ReturnType<typeof lapPageRow>} row
 * @param {'metric'|'imperial'} units
 * @returns {Array<[string, string]>}
 */
export function lapCells(row, units = 'metric') {
  const d = fmtDistance(row.distanceM, units);
  const v = fmtSpeed(row.avgSpeed, units);
  return [
    [row.movingSec === null ? DASH : fmtDuration(row.movingSec), t('lapPage.time')],
    [d.value ?? DASH, d.unit],
    [fmtInt(row.avgPower) ?? DASH, t('unit.w')],
    [fmtInt(row.avgCadence) ?? DASH, t('unit.rpm')],
    [fmtInt(row.avgHr) ?? DASH, t('unit.bpm')],
    [v.value ?? DASH, v.unit],
  ];
}

/**
 * Open the lap page.
 * @param {object} ctx
 * @param {{ getLaps: () => object[], units?: () => string, live?: boolean,
 *   onDelete: (index: number) => (boolean|Promise<boolean>), onTrigger: (index: number, trigger: string) => (boolean|Promise<boolean>),
 *   canDelete?: boolean, race?: { label: () => string, on: () => boolean, open: () => void } | null,
 *   rule?: { text: () => string, open: () => void } | null }} opts rule (2.14.1, live): this ride's auto lap and its sheet
 *   live: the list refreshes every second and the last lap is "now"; race: the Race each lap chip (live only)
 * @returns {(reason?: string) => void} close
 */
export function openLapPage(ctx, { getLaps, units = () => 'metric', live = false, onDelete, onTrigger,
  canDelete = true, race = null, rule = null, resplit = null } = {}) {
  const list = h('div', { class: 'lappage__list' });
  const raceText = h('span');
  const raceBtn = race ? h('button', { class: 'chip lapcard__pick lappage__race', type: 'button' }, dom.icon('flag'), raceText) : null;
  const lead = h('p', { class: 'sheet__lead' }, t(live ? 'lapPage.leadLive' : 'lapPage.lead'));
  const ruleText = h('span');
  const ruleBtn = rule ? h('button', { class: 'today__lap lappage__rule', type: 'button', 'aria-haspopup': 'dialog',
    onClick: () => rule.open() }, dom.icon('flag'), ruleText, h('span', { class: 'lappage__change' }, t('today.change'))) : null;
  // 2.15.0: re-split the laps (live: with the ride's auto lap now; after the ride: a value to pick); the caller asks
  const resplitText = h('span');
  const resplitBtn = resplit ? h('button', { class: 'btn btn--ghost btn--sm lappage__resplit', type: 'button',
    onClick: () => Promise.resolve(resplit.run()).then(() => { sig = ''; render(); }) }, dom.icon('refresh'), resplitText) : null;
  let cards = [];
  let sig = '';
  let timer = 0;
  let busy = false;
  let close = () => {};

  const rows = () => (typeof getLaps === 'function' ? getLaps() : []).map(lapPageRow);

  function build(all) {
    const u = units();
    cards = all.slice().reverse().map((row) => {
      const current = live && row.index === all.length;
      const cells = lapCells(row, u).map(([value, unit]) => {
        const val = h('b', { class: 'lappage__v' }, value);
        const un = h('span', { class: 'lappage__u' }, unit);
        return { el: h('div', { class: 'lappage__cell' }, val, un), val, un };
      });
      const trig = row.index === 1
        ? h('span', { class: 'lappage__trig' }, triggerText(row))
        : h('button', { class: 'chip lappage__trig', type: 'button', 'aria-label': t('lapPage.trigAria', { n: row.index, what: triggerText(row) }),
          onClick: () => pickTrigger(row) }, triggerText(row), dom.icon('chevron-down'));
      const del = row.index > 1 && canDelete
        ? h('button', { class: 'btn btn--ghost btn--sm lappage__del', type: 'button', onClick: () => remove(row) },
          dom.icon('trash'), t('lapPage.delete'))
        : null;
      const el = h('article', { class: ['lappage__lap', current && 'is-current'], dataset: { lap: String(row.index) } },
        h('header', { class: 'lappage__head' }, h('b', null, t('laps.card', { n: row.index })),
          current && h('span', { class: 'tag lappage__now' }, t('lapPage.current')), trig),
        h('div', { class: 'lappage__grid' }, cells.map((c) => c.el)),
        del && h('footer', { class: 'lappage__foot' }, del));
      return { el, cells, index: row.index };
    });
    list.replaceChildren(...cards.map((c) => c.el));
  }

  function render() {
    const all = rows();
    const s = `${units()}|${all.map((r) => `${r.index}:${r.trigger}`).join(',')}`;
    if (s !== sig) {
      sig = s;
      build(all);
    } else {
      const u = units();
      for (const card of cards) {
        const row = all[card.index - 1];
        if (!row) continue;
        lapCells(row, u).forEach(([value, unit], i) => {
          const c = card.cells[i];
          if (c.val.textContent !== value) c.val.textContent = value;
          if (c.un.textContent !== unit) c.un.textContent = unit;
        });
      }
    }
    if (ruleBtn && ruleText.textContent !== rule.text()) ruleText.textContent = rule.text();
    if (resplitBtn) {
      const label = resplit.label();
      resplitBtn.hidden = !label;
      if (label && resplitText.textContent !== label) resplitText.textContent = label;
    }
    if (raceBtn) {
      raceText.textContent = race.label();
      raceBtn.classList.toggle('is-on', race.on());
    }
  }

  async function remove(row) {
    if (busy) return;
    const ok = await dom.confirm({ title: t('lapPage.deleteTitle', { n: row.index }),
      body: t('lapPage.deleteBody', { n: row.index, m: row.index - 1 }), okText: t('lapPage.deleteOk'), danger: true });
    if (!ok) return;
    busy = true;
    try {
      await onDelete?.(row.index);
    } finally {
      busy = false;
    }
    sig = '';
    render();
  }

  function pickTrigger(row) {
    let closeSub = () => {};
    const lead2 = h('p', { class: 'sheet__lead', id: 'lap-trig-lead' }, t('lapPage.trigLead'));
    const g = choiceGroup({ labelledBy: 'lap-trig-lead', value: row.trigger,
      options: LAP_TRIGGERS.map((v) => ({ value: v, title: t(`lapPage.trig.${v}`) })),
      onPick: async (v) => {
        closeSub('done');
        if (v !== row.trigger) await onTrigger?.(row.index, v);
        sig = '';
        render();
      } });
    closeSub = dom.sheet([lead2, g.el], { title: t('lapPage.trigTitle', { n: row.index }), cls: 'sheet--lap-trig' });
  }

  if (raceBtn) raceBtn.addEventListener('click', () => race.open());
  render();
  if (live) timer = setInterval(render, 1000);
  close = dom.sheet([ruleBtn, resplitBtn, raceBtn && h('div', { class: 'lappage__racing' }, raceBtn), lead, list].filter(Boolean),
    // base: the trigger picker, the race sheet and the delete question open over it and come back to it
    { title: t('lapPage.title'), cls: 'sheet--laps', base: true, onClose: () => clearInterval(timer) });
  return close;
}
