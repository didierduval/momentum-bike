// A saved outdoor activity (2.13.0, UX §7.53, D43): #/ride/<id> and its summary #/ride/<id>?new=1 hand an outdoor
// record here (views/detail.js). The route on an OpenStreetMap map (2.13.5, UX §7.54: tap it to open it big; "Line
// only" keeps the plain ground, ../route-map.js), the numbers (distance, moving time, pace or speed, climb, heart rate, steps, kcal), the splits with the fastest marked,
// a line when the screen was off, the files (GPX, TCX; "Hide the first and last 200 m" on by default) and how to put
// one on Strava, rename and delete with Undo. Names and pace: ../outdoor-format.js.

import { t } from '../strings.js';
import { distance, fmtClock, fmtDate, fmtDuration, fmtInt, speed } from '../../core/format.js';
import { sportOf } from '../../outdoor/geo.js';
import { GPX_MIME, TCX_MIME, outdoorFileName, toGPX, toOutdoorTCX } from '../../outdoor/outdoor-export.js';
import { SPORT_ICON, outdoorName, paceText, paceUnit } from '../outdoor-format.js';
import { createRouteMap } from '../route-map.js';
import { createComboCard, createDoneButton, leaveSession, sessionMenuItem } from '../combo-run.js';   // 3.14 add to a session (D57)
import { challengeStrip } from '../challenge.js';   // 4.0.2 the monthly challenge counts every activity (UX §7.29)
import { effortLabel, stepLength, stepTarget } from '../outdoor-workout-words.js';   // 3.1 a workout's steps
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier
import { friendsRow } from '../social-share.js';   // 4.12 (D76)

const NAME_MAX = 60;
const STRAVA_UPLOAD = 'https://www.strava.com/upload/select';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Save `text` as a file (Blob + <a download>). */
function download(text, name, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

class OutdoorPage {
  constructor(root, record, ctx, { summary = false, streams = null, records = [] } = {}) {
    this.root = root;
    this.record = record;
    this.ctx = ctx;
    this.streams = streams;
    this.records = records;
    this.isSummary = summary;
    this.alive = true;
    this.closers = new Set();
    this.hideEnds = true;
    this.render();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  render() {
    const { h } = this;
    const r = this.record;
    const s = r.summary ?? {};
    const sport = sportOf(r.outdoor?.sport);
    const units = this.units();
    this.nameEl = h('span', null, outdoorName(r));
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
    const medal = challengeStrip(this.ctx, r, this.records);   // 4.0.2: the news right after it, later under the numbers
    const body = h('div', { class: 'page__body od-detail' },
      h('div', { class: 'od-head' },
        h('span', { class: 'od-head__ic' }, this.icon(SPORT_ICON[sport])),
        h('div', null,
          this.isSummary ? h('h1', { class: 'od-head__name' }, this.nameEl) : null,
          h('p', { class: 'od-head__when' }, `${fmtDate(r.startedAt, 'long')} · ${fmtClock(r.startedAt)}`))),
      this.comboSlot(),
      this.isSummary ? medal : null,
      this.statsGrid(s, sport, units),   // 4.17.1: the numbers first, then the map
      this.routeCard(),
      this.isSummary ? null : medal,
      friendsRow(this.ctx, r),
      this.stepsCard(sport, units),   // 3.1: the workout's steps, each one's time, distance and pace
      this.splitsCard(units),
      this.gapsNote(),
      this.filesCard(),
      this.isSummary ? null : h('button', { class: 'btn btn--danger btn--block od-delete', type: 'button',
        onClick: () => this.deleteRecord() }, this.icon('trash'), t('out.delete')));
    const page = h('div', { class: 'page od-page' }, top, body,
      this.isSummary ? h('div', { class: 'sticky-cta' }, this.doneButton()) : null);
    this.root.replaceChildren(page);
  }

  /** 4.16.1: Done, or "Next: Yoga flow" between two parts of a session (one button, kept across renders). */
  doneButton() {
    if (!this.doneBtn) {
      this.doneBtn = createDoneButton(this.ctx, { record: this.record, onDone: () => this.done() });
      this.closers.add(() => this.doneBtn?.destroy());
    }
    return this.doneBtn.el;
  }

  /** 2.16.0: a session's outdoor part — "Next: Yoga flow", or "Session done" (one card, kept across renders). On the
   * summary only, as a ride's and a workout's: the button that starts the next part is there (4.16.1). */
  comboSlot() {
    if (!this.isSummary || !this.record?.combo) return null;
    if (!this.comboCard) {
      this.comboCard = createComboCard(this.ctx, { where: 'summary', record: this.record });
      this.closers.add(() => this.comboCard?.destroy());
    }
    return this.comboCard.el;
  }

  routeCard() {
    const { h } = this;
    const lat = this.streams?.lat;
    const has = Array.isArray(lat) && lat.some(isNum);
    if (!has) return h('div', { class: 'card od-route-card' }, h('p', { class: 'od-empty' }, t('out.noRoute')));
    this.map?.destroy();
    this.map = createRouteMap(this.ctx, { mode: 'static', sport: sportOf(this.record.outdoor?.sport),
      onOpen: () => this.openMap() });
    this.map.setRoute(this.streams.lat, this.streams.lon);
    return h('div', { class: 'card od-route-card' }, this.map.el,
      h('p', { class: 'od-route__note' }, t('out.routeNote')));
  }

  /** The map big, in a sheet: drag, pinch, + and −; Back or a swipe down closes it. */
  openMap() {
    const map = createRouteMap(this.ctx, { mode: 'full', sport: sportOf(this.record.outdoor?.sport) });
    map.setRoute(this.streams.lat, this.streams.lon);
    this.openSheet(map.el, { title: outdoorName(this.record), cls: 'sheet--map',
      onClose: () => map.destroy() });
  }

  statsGrid(s, sport, units) {
    const { h } = this;
    const d = distance(s.distanceM, units);
    const cells = [
      [t('out.k.distance'), d.value, d.unit],
      [t('out.k.time'), fmtDuration(s.movingSec), ''],
      sport === 'ride'
        ? [t('out.k.avgSpeed'), speed(s.avgSpeedKmh, units).value, speed(0, units).unit]
        : [t('out.k.avgPace'), paceText(isNum(s.paceSecKm) ? s.paceSecKm * (units === 'imperial' ? 1.609344 : 1) : null),
          paceUnit(units)],
      [t('out.k.elapsed'), fmtDuration(s.elapsedSec), ''],
      sport === 'ride' && isNum(s.maxSpeedKmh) ? [t('out.k.maxSpeed'), speed(s.maxSpeedKmh, units).value, speed(0, units).unit] : null,
      [t('out.k.climb'), fmtInt(units === 'imperial' ? (s.climbM ?? 0) * 3.28084 : s.climbM), units === 'imperial' ? 'ft' : 'm'],
      isNum(s.avgHr) ? [t('out.k.hrAvgMax'), `${s.avgHr} / ${s.maxHr}`, t('unit.bpm')] : null,
      isNum(s.steps) ? [t('out.k.steps'), fmtInt(s.steps), isNum(s.avgCadence) ? t('out.spm', { n: s.avgCadence }) : ''] : null,
      isNum(s.kcal) ? [t('out.k.kcal'), fmtInt(s.kcal), t('unit.kcal')] : null,
    ].filter(Boolean);
    return h('div', { class: 'od-stats' }, cells.map(([k, v, u]) => h('div', { class: 'od-stat' },
      h('span', { class: 'od-stat__k' }, k), h('span', { class: 'od-stat__v u-num' }, v,
        u ? h('span', { class: 'od-stat__u' }, ` ${u}`) : null))));
  }

  /** 3.1 (D47): a run that followed an outdoor workout — its name, then each step done: planned, time, distance, pace. */
  stepsCard(sport, units) {
    const w = this.record.outdoor?.workout;
    const log = Array.isArray(w?.log) ? w.log : [];
    if (!w || !Array.isArray(w.steps) || !log.length) return null;
    const { h } = this;
    const per = units === 'imperial' ? 1609.344 : 1000;
    const rows = log.map((x) => {
      const step = w.steps[x.i];
      if (!step) return null;
      const pace = x.m >= 20 ? (x.sec / x.m) * per : null;
      const plan = [effortLabel(sport, step.effort), stepLength(step, units), stepTarget(step, units)].filter(Boolean)
        .join(' · ');
      return h('tr', { class: x.part ? 'od-step--part' : null },
        h('td', { 'data-l': t('ow.d.step') }, h('span', { class: 'od-steps__n' }, String(x.i + 1)), ` ${plan}`),
        h('td', { class: 'u-num', 'data-l': t('out.split.time') }, fmtDuration(x.sec)),
        h('td', { class: 'u-num', 'data-l': t('out.k.distance') }, distance(x.m, units, { decimals: 2 }).value),
        h('td', { class: 'u-num', 'data-l': sport === 'ride' ? t('out.k.speed') : t('out.split.pace') },
          sport === 'ride' ? (x.sec > 0 ? speed((x.m / x.sec) * 3.6, units).value : '--') : paceText(pace)));
    }).filter(Boolean);
    const done = log.filter((x) => !x.part).length;
    return h('section', { class: 'card od-steps' },
      h('h2', { class: 'overline' }, t('ow.d.title', { name: w.name })),
      h('p', { class: 'od-steps__sum' }, t(done >= w.steps.length ? 'ow.d.all' : 'ow.d.some',
        { n: done, count: w.steps.length })),
      h('table', { class: 'od-table' },
        h('thead', null, h('tr', null, h('th', null, t('ow.d.step')), h('th', null, t('out.split.time')),
          h('th', null, distance(0, units).unit), h('th', null, sport === 'ride' ? speed(0, units).unit : paceUnit(units)))),
        h('tbody', null, rows)));
  }

  splitsCard(units) {
    const { h } = this;
    const sp = Array.isArray(this.record.outdoor?.splits) ? this.record.outdoor.splits : [];
    if (!sp.length) return null;
    const whole = sp.filter((x) => !x.part);
    const best = whole.length > 1 ? Math.min(...whole.map((x) => x.sec)) : null;
    const unitLabel = units === 'imperial' ? 'mi' : 'km';
    const rows = sp.map((x) => {
      const pace = x.m > 0 ? (x.sec / x.m) * (units === 'imperial' ? 1609.344 : 1000) : null;
      return h('tr', { class: x.sec === best && !x.part ? 'od-best' : null },
        h('td', { 'data-l': unitLabel }, x.part ? `${distance(x.m, units, { decimals: 2 }).value}` : String(x.n)),
        h('td', { class: 'u-num', 'data-l': t('out.split.time') }, fmtDuration(x.sec)),
        h('td', { class: 'u-num', 'data-l': t('out.split.pace') }, `${paceText(pace)} ${paceUnit(units)}`),
        h('td', { class: 'u-num', 'data-l': t('out.k.hr') }, isNum(x.hr) ? String(x.hr) : '--'));
    });
    return h('section', { class: 'card od-splits' },
      h('h2', { class: 'overline' }, t('out.splits')),
      h('table', { class: 'od-table' },
        h('thead', null, h('tr', null, h('th', null, unitLabel), h('th', null, t('out.split.time')),
          h('th', null, t('out.split.pace')), h('th', null, t('out.k.hr')))),
        h('tbody', null, rows)),
      best !== null ? h('p', { class: 'od-best__note' }, t('out.split.best')) : null);
  }

  gapsNote() {
    const gaps = Array.isArray(this.record.outdoor?.gaps) ? this.record.outdoor.gaps : [];
    if (!gaps.length) return null;
    const sec = gaps.reduce((a, g) => a + Math.max(0, (g.toSec ?? 0) - (g.fromSec ?? 0)), 0);
    return this.h('p', { class: 'od-note' }, this.icon('info', 'ic--sm'),
      this.h('span', null, t('out.gaps', { n: gaps.length, time: fmtDuration(sec) })));
  }

  filesCard() {
    const { h } = this;
    const hide = h('input', { type: 'checkbox', id: 'od-hide', checked: true,
      onChange: (e) => { this.hideEnds = e.target.checked; } });
    return h('section', { class: 'card od-files' },
      h('h2', { class: 'overline' }, t('out.files')),
      h('p', { class: 'od-files__lead' }, t('out.files.lead')),
      h('label', { class: 'od-check', for: 'od-hide' }, hide, h('span', null, t('out.hideEnds'))),
      h('div', { class: 'od-files__btns' },
        h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'gpx' }, onClick: () => this.save('gpx') },
          this.icon('download'), t('out.saveGpx')),
        h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'tcx' }, onClick: () => this.save('tcx') },
          this.icon('download'), t('out.saveTcx'))),
      h('button', { class: 'btn btn--text od-strava', type: 'button', onClick: () => this.openStrava() },
        this.icon('upload'), t('out.strava')));
  }

  save(kind) {
    if (!this.streams) {
      this.ctx.ui.toast(t('out.noRoute'), { kind: 'warn' });
      return;
    }
    try {
      const opts = { name: outdoorName(this.record), hideEnds: this.hideEnds };
      const text = kind === 'tcx' ? toOutdoorTCX(this.record, this.streams, opts) : toGPX(this.record, this.streams, opts);
      if (!text) {
        this.ctx.ui.toast(t('out.tooShortFile'), { kind: 'warn' });
        return;
      }
      download(text, outdoorFileName(this.record, kind), kind === 'tcx' ? TCX_MIME : GPX_MIME);
      this.ctx.ui.toast(t('out.fileSaved', { name: outdoorFileName(this.record, kind) }));
    } catch (err) {
      console.error('[outdoor] file', err);
      this.ctx.ui.toast(t('err.generic'), { kind: 'error' });
    }
  }

  openStrava() {
    const { h } = this;
    const body = h('div', { class: 'od-howto' },
      h('ol', null,
        h('li', null, t('out.strava.1')),
        h('li', null, t('out.strava.2'), ' ', h('a', { href: STRAVA_UPLOAD, target: '_blank', rel: 'noopener' },
          'strava.com/upload')),
        h('li', null, t('out.strava.3'))),
      h('p', { class: 'od-howto__note' }, t('out.strava.note')));
    const gpx = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: () => this.save('gpx') },
      this.icon('download'), t('out.saveGpx'));
    this.openSheet(body, { title: t('out.strava'), actions: gpx });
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
      row('download', t('out.saveGpx'), () => this.save('gpx')),
      row('download', t('out.saveTcx'), () => this.save('tcx')),
      row('upload', t('out.strava'), () => this.openStrava()),
      row('trash', t('out.delete'), () => this.deleteRecord(), true));
    close = this.openSheet(list, { title: outdoorName(this.record), cls: 'sheet--menu' });
  }

  /** 3.14: a session joined or left — this record as written. */
  took(written) {
    const mine = (written ?? []).find((r) => r?.id === this.record.id);
    if (mine) this.record = mine;
  }

  openRename() {
    const { h } = this;
    const auto = outdoorName({ ...this.record, name: null });
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), value: outdoorName(this.record),
      placeholder: auto, 'aria-label': t('out.rename'), autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false' });
    let close = () => {};
    const commit = () => {
      close();
      const text = input.value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
      const name = !text || text === auto ? null : text;
      if (name === (this.record.name ?? null)) return;
      this.record = { ...this.record, name };
      this.nameEl.textContent = outdoorName(this.record);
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
    const ok = await this.ctx.ui.confirm({ title: t('out.deleteConfirm'), okText: t('out.delete'), danger: true });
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
    if (!removed?.ride) removed = { ride: this.record, streams: this.streams };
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
    if (this.isSummary && leaveSession(this.ctx, this.record)) return;   // 4.16.1
    this.ctx.router.go('#/workouts', { replace: true });
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.map?.destroy();
    for (const close of [...this.closers]) {
      try { close?.('unmount'); } catch { /* gone */ }
    }
    this.closers.clear();
  }
}

/**
 * Draw an outdoor record's page into `el` (views/detail.js). Returns its dispose function.
 * @param {HTMLElement} el @param {object} record @param {object} ctx
 * @param {{ summary?: boolean, streams?: object|null, records?: object[] }} [data] records: the history, every kind
 */
export function renderOutdoorPage(el, record, ctx, data = {}) {
  const page = new OutdoorPage(el, record, ctx, data);
  return () => page.destroy();
}
