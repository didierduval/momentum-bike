// A saved machine session (3.13, UX §7.69, D55): #/ride/<id> and its summary #/ride/<id>?new=1 hand a machine
// record here (views/detail.js). The type and the time, the numbers of its type (a treadmill's speed, pace, climb and
// incline; a rower's pace per 500 m, strokes and watts; a cross-trainer's steps a minute and watts; heart rate and
// calories for all), the splits (a kilometre or a mile, 500 m on a rower) with the fastest marked, the machine and its
// belt control, rename and delete with Undo. Names and numbers: ../machine-format.js; the outdoor page's styles.

import { t } from '../strings.js';
import { decimal, distance, fmtClock, fmtDate, fmtDuration, fmtInt, speed } from '../../core/format.js';
import { MACHINE_ICON, machineDistance, machineName, machineTypeOf, pace500Text } from '../machine-format.js';
import { paceText, paceUnit } from '../outdoor-format.js';
import { sessionMenuItem } from '../combo-run.js';   // 3.14 add to a session (D57)
import { challengeStrip } from '../challenge.js';   // 4.0.2 the monthly challenge counts every activity (UX §7.29)
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier
import { friendsRow } from '../social-share.js';   // 4.12 (D76)

const NAME_MAX = 60;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const oneDecimal = (v) => decimal((Math.round(v * 10) / 10).toFixed(1));

/**
 * The numbers of a machine record's page, by type: [label, value, unit] rows (rows without a value are left out).
 * @param {object} record @param {'metric'|'imperial'} units
 * @returns {[string, string, string][]}
 */
export function machineStatRows(record, units = 'metric') {
  const s = record?.summary ?? {};
  const type = machineTypeOf(record?.machine?.type);
  const d = machineDistance(s.distanceM, type, units);
  const per = units === 'imperial' ? 1.609344 : 1;
  const rows = [
    [t('out.k.distance'), d.value, d.unit],
    [t('out.k.time'), fmtDuration(s.movingSec), ''],
  ];
  if (type === 'rower') {
    rows.push(isNum(s.pace500Sec) ? [t('mach.k.avgPace500'), pace500Text(s.pace500Sec), t('mach.u.per500')] : null,
      isNum(s.avgCadence) ? [t('mach.k.strokeRate'), fmtInt(s.avgCadence), t('mach.u.perMin')] : null,
      isNum(s.strokes) && s.strokes > 0 ? [t('mach.k.strokes'), fmtInt(s.strokes), ''] : null);
  } else {
    rows.push(isNum(s.avgSpeedKmh) ? [t('out.k.avgSpeed'), speed(s.avgSpeedKmh, units).value, speed(0, units).unit] : null);
    if (type === 'treadmill') {
      rows.push(isNum(s.paceSecKm) ? [t('out.k.avgPace'), paceText(s.paceSecKm * per), paceUnit(units)] : null,
        isNum(s.maxSpeedKmh) ? [t('out.k.maxSpeed'), speed(s.maxSpeedKmh, units).value, speed(0, units).unit] : null,
        isNum(s.avgIncline) ? [t('mach.k.inclineAvgMax'), `${oneDecimal(s.avgIncline)} / ${oneDecimal(s.maxIncline ?? s.avgIncline)}`, '%'] : null,
        [t('out.k.climb'), fmtInt(units === 'imperial' ? (s.climbM ?? 0) * 3.28084 : s.climbM ?? 0), units === 'imperial' ? 'ft' : 'm']);
    } else {
      rows.push(isNum(s.avgCadence) ? [t('mach.k.stepRate'), fmtInt(s.avgCadence), t('mach.u.perMin')] : null);
    }
  }
  rows.push(isNum(s.avgPower) ? [t('mach.k.powerAvgMax'), `${fmtInt(s.avgPower)} / ${fmtInt(s.maxPower ?? s.avgPower)}`, t('unit.w')] : null,
    isNum(s.avgHr) ? [t('out.k.hrAvgMax'), `${s.avgHr} / ${s.maxHr ?? s.avgHr}`, t('unit.bpm')] : null,
    isNum(s.kcal) ? [t('out.k.kcal'), fmtInt(s.kcal), t('unit.kcal')] : null,
    [t('out.k.elapsed'), fmtDuration(s.elapsedSec), '']);
  return rows.filter(Boolean);
}

class MachinePage {
  constructor(root, record, ctx, { summary = false, records = [] } = {}) {
    this.root = root;
    this.record = record;
    this.ctx = ctx;
    this.records = records;
    this.isSummary = summary;
    this.alive = true;
    this.closers = new Set();
    this.render();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  render() {
    const { h } = this;
    const r = this.record;
    const type = machineTypeOf(r.machine?.type);
    const units = this.units();
    this.nameEl = h('span', null, machineName(r));
    const top = this.isSummary
      ? h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.close'), onClick: () => this.done() },
          this.icon('close')),
        h('span', { class: 'topbar__title' }, this.icon('check'), t('out.saved')))
      : h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title' }, this.nameEl),
        barActions(this.ctx, h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('out.menu'), 'aria-haspopup': 'dialog',
          onClick: () => this.openMenu() }, this.icon('more'))));
    const stats = h('div', { class: 'od-stats', dataset: { fk: 'stats' } }, machineStatRows(r, units).map(([k, v, u]) =>
      h('div', { class: 'od-stat' }, h('span', { class: 'od-stat__k' }, k), h('span', { class: 'od-stat__v u-num' }, v,
        u ? h('span', { class: 'od-stat__u' }, ` ${u}`) : null))));
    const medal = challengeStrip(this.ctx, r, this.records);   // 4.0.2: the news right after it, later under the numbers
    const body = h('div', { class: 'page__body od-detail' },
      h('div', { class: 'od-head' },
        h('span', { class: 'od-head__ic' }, this.icon(MACHINE_ICON[type])),
        h('div', null,
          this.isSummary ? h('h1', { class: 'od-head__name' }, this.nameEl) : null,
          h('p', { class: 'od-head__when' }, `${t(`mach.kind.${type}`)} · ${fmtDate(r.startedAt, 'long')} · ${fmtClock(r.startedAt)}`))),
      r.source === 'sim' ? h('p', { class: 'od-note', dataset: { fk: 'demo' } }, this.icon('info', 'ic--sm'),
        h('span', null, t('mach.d.demo'))) : null,
      this.isSummary ? medal : null,
      stats,
      this.isSummary ? null : medal,
      friendsRow(this.ctx, r),
      this.splitsCard(type, units),
      this.machineCard(units),
      this.isSummary ? null : h('button', { class: 'btn btn--danger btn--block od-delete', type: 'button',
        onClick: () => this.deleteRecord() }, this.icon('trash'), t('out.delete')));
    const page = h('div', { class: 'page od-page mc-page' }, top, body,
      this.isSummary ? h('div', { class: 'sticky-cta' },
        h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: () => this.done() }, t('common.done')))
        : null);
    this.root.replaceChildren(page);
  }

  /** The splits: each kilometre or mile (500 m on a rower), its time, its pace and heart rate; the fastest marked. */
  splitsCard(type, units) {
    const { h } = this;
    const sp = Array.isArray(this.record.machine?.splits) ? this.record.machine.splits : [];
    if (!sp.length) return null;
    const whole = sp.filter((x) => !x.part);
    const best = whole.length > 1 ? Math.min(...whole.map((x) => x.sec)) : null;
    const rower = type === 'rower';
    const unitLabel = rower ? 'm' : units === 'imperial' ? 'mi' : 'km';
    const len = rower ? 500 : units === 'imperial' ? 1609.344 : 1000;
    const rows = sp.map((x) => {
      const pace = x.m > 0 ? (x.sec / x.m) * (rower ? 500 : len) : null;
      const n = rower ? fmtInt(x.part ? Math.round((x.n - 1) * 500 + x.m) : x.n * 500)
        : x.part ? distance(x.m, units, { decimals: 2 }).value : String(x.n);
      return h('tr', { class: x.sec === best && !x.part ? 'od-best' : null },
        h('td', { 'data-l': unitLabel }, n),
        h('td', { class: 'u-num', 'data-l': t('out.split.time') }, fmtDuration(x.sec)),
        h('td', { class: 'u-num', 'data-l': t('out.split.pace') },
          rower ? `${pace500Text(pace)} ${t('mach.u.per500')}` : `${paceText(pace)} ${paceUnit(units)}`),
        h('td', { class: 'u-num', 'data-l': t('out.k.hr') }, isNum(x.hr) ? String(x.hr) : '--'));
    });
    return h('section', { class: 'card od-splits', dataset: { fk: 'splits' } },
      h('h2', { class: 'overline' }, t('out.splits')),
      h('table', { class: 'od-table' },
        h('thead', null, h('tr', null, h('th', null, unitLabel), h('th', null, t('out.split.time')),
          h('th', null, t('out.split.pace')), h('th', null, t('out.k.hr')))),
        h('tbody', null, rows)),
      best !== null ? h('p', { class: 'od-best__note' }, t('out.split.best')) : null);
  }

  /** The machine it was done on, and a treadmill's belt control ("Belt control on · top speed 10.0 km/h"). */
  machineCard(units) {
    const { h } = this;
    const name = this.record.device?.name;
    const belt = this.record.machine?.belt;
    const lines = [
      name ? h('p', { class: 'mc-small' }, this.icon('bluetooth', 'ic--sm'), h('span', null, t('mach.d.device', { name }))) : null,
      belt?.control ? h('p', { class: 'mc-small', dataset: { fk: 'belt' } }, this.icon('treadmill', 'ic--sm'),
        h('span', null, t('mach.d.belt', { speed: `${speed(belt.topKmh, units).value} ${speed(0, units).unit}` }))) : null,
    ].filter(Boolean);
    return lines.length ? h('section', { class: 'card od-card mc-machine' }, lines) : null;
  }

  openSheet(content, opts) {
    let close = null;
    close = this.ctx.ui.sheet(content, { ...opts, onClose: (reason) => { this.closers.delete(close); opts?.onClose?.(reason); } });
    this.closers.add(close);
    return close;
  }

  openMenu() {
    const { h } = this;
    let close = () => {};
    const row = (ic, label, fn, danger = false) => h('button', { class: ['list-row', danger && 'list-row--danger'],
      type: 'button', onClick: () => { close(); fn(); } }, this.icon(ic, 'list-row__ic'),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
    // 3.14 (D57): its record as written (the menu's row follows it)
    const session = sessionMenuItem(this.ctx, this.record, { onDone: (written) => this.took(written) });
    const list = h('div', { class: 'list' },
      row('edit', t('hist.row.sheet.rename'), () => this.openRename()),
      session && row(session.icon, session.label, session.run),
      row('trash', t('out.delete'), () => this.deleteRecord(), true));
    close = this.openSheet(list, { title: machineName(this.record), cls: 'sheet--menu' });
  }

  /** 3.14: a session joined or left — this record as written. */
  took(written) {
    const mine = (written ?? []).find((r) => r?.id === this.record.id);
    if (mine) this.record = mine;
  }

  openRename() {
    const { h } = this;
    const auto = machineName({ ...this.record, name: null });
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), value: machineName(this.record),
      placeholder: auto, 'aria-label': t('out.rename'), autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false' });
    let close = () => {};
    const commit = () => {
      close();
      const text = input.value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
      const name = !text || text === auto ? null : text;
      if (name === (this.record.name ?? null)) return;
      this.record = { ...this.record, name };
      this.nameEl.textContent = machineName(this.record);
      Promise.resolve(this.ctx.db.rides.update(this.record.id, { name }))
        .then((saved) => { if (saved) this.ctx.events?.emit('ride-updated', { id: this.record.id, ride: saved }); })
        .catch(() => this.ctx.ui.toast(t('err.generic'), { kind: 'error' }));
    };
    const form = h('form', { onSubmit: (e) => { e.preventDefault(); commit(); } }, input);
    const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: commit }, t('common.save'));
    close = this.openSheet(form, { title: t('out.rename'), actions: save, initialFocus: input });
    input.select?.();
  }

  async deleteRecord() {
    const ok = await this.ctx.ui.confirm({ title: t('mach.d.deleteConfirm'), okText: t('out.delete'), danger: true });
    if (!ok || !this.alive) return;
    const ctx = this.ctx;
    const id = this.record.id;
    let removed;
    try {
      removed = await ctx.db.rides.delete(id);
    } catch {
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      return;
    }
    if (!removed?.ride) removed = { ride: this.record, streams: null };
    ctx.events?.emit('ride-deleted', { id, ride: removed.ride });
    ctx.router.go('#/history', { replace: true });
    ctx.ui.toast(t('out.deleted'), { action: { label: t('common.undo'), onClick: async () => {
      try {
        await ctx.db.rides.put(removed.ride, removed.streams ?? null);
      } catch {
        ctx.ui.toast(t('err.generic'), { kind: 'error' });
        return;
      }
      ctx.events?.emit('ride-saved', { id: removed.ride.id, ride: removed.ride, restored: true });
    } } });
  }

  done() {
    this.ctx.router.go('#/workouts', { replace: true });
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    for (const close of [...this.closers]) {
      try { close?.('unmount'); } catch { /* gone */ }
    }
    this.closers.clear();
  }
}

/**
 * Draw a machine record's page into `el` (views/detail.js). Returns its dispose function.
 * @param {HTMLElement} el @param {object} record @param {object} ctx
 * @param {{ summary?: boolean, records?: object[] }} [data] records: the history, every kind
 */
export function renderMachinePage(el, record, ctx, data = {}) {
  const page = new MachinePage(el, record, ctx, data);
  return () => page.destroy();
}
