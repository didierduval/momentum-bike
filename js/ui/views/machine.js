// #/machine (3.13, UX §7.69, ARCHITECTURE §10 D55): a treadmill, a rowing machine or a cross-trainer over
// Bluetooth (FTMS; a running footpod for a treadmill without FTMS). Without a session: the start page — the row of
// machines (4.0.1, D63: Bike · Treadmill · Rower · Cross-trainer, ../machine-tabs.js; Bike is the Bike page, #/ride),
// the machine's card (its line, what it says now: "8.0 km/h · 1.0 %", Try the demo or
// Disconnect), the heart-rate strap, a treadmill's Belt control card (off until switched on, with the top speed), then
// Connect or Start. A session also starts by itself when the machine starts moving while this page is open. With a
// session (../machine-run.js keeps it): the live screen — the distance big, the time, the type's tiles (a treadmill's
// speed, pace, incline, climb; a rower's pace per 500 m, strokes a minute, watts; a cross-trainer's steps a minute and
// watts); with belt control on, the belt panel under the time (speed and incline − / +, Start belt and the big Stop
// belt); Pause / Resume, Finish (hold). The router stays here while the session is live (app.js pins it).

import { t } from '../strings.js';
import { decimal, distance, fmtDuration, fmtInt, sayDistance, sayDuration, speed } from '../../core/format.js';
import {
  TOP_SPEED, armMachine, beltInclineStep, beltReady, beltSettings, beltSpeedLimit, beltStart, beltStep, beltStop,
  beltTarget, connectMachine, discardMachine, finishMachine, machineConn, machineReading, machineRecovered,
  machineShort, machineState, machineStats, machineType, onMachine, pauseMachine, reconnectMachine, releaseMachine,
  resumeMachine, saveType, savedType, setBeltSettings, startMachine,
} from '../machine-run.js';
import { MACHINE_ICON, machineDistance, pace500Text } from '../machine-format.js';
import { machineTabs, rememberMachine } from '../machine-tabs.js';   // 4.0.1 (D63)
import { paceText, paceUnit } from '../outdoor-format.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

const TYPES = Object.freeze(['treadmill', 'rower', 'crosstrainer']);
const DASH = '--';
const BUSY_STATES = new Set(['requesting', 'connecting', 'reconnecting']);

let current = null;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const oneDecimal = (v) => decimal((Math.round(v * 10) / 10).toFixed(1));

/**
 * What the machine's line says after a failed connection; null when there is nothing to say (none yet, or the
 * chooser was closed).
 * @param {{ lastErrorCode?: string|null, found?: string|null, info?: { name?: string } }|null} conn
 * @param {'treadmill'|'rower'|'crosstrainer'} type the type picked
 * @returns {string|null}
 */
export function machineErrorText(conn, type) {
  const code = conn?.lastErrorCode ?? null;
  if (!code || code === 'cancelled') return null;
  if (code === 'no-service') {
    const name = conn.info?.name || t('mach.err.device');
    const what = t(`mach.err.not.${type}`, { name });
    const found = conn.found && conn.found !== type ? t(`mach.err.found.${conn.found}`) : '';
    return found ? `${what} ${found}` : what;
  }
  if (code === 'permission' || code === 'permission-location') return t('err.permission');
  if (code === 'bt-off') return t('mach.err.btOff');
  if (code === 'timeout') return t('mach.err.timeout');
  if (code === 'unsupported') return t('mach.err.unsupported');
  return t('mach.err.gatt');
}

/**
 * The start page's line of what the machine says now: "8.0 km/h · 1.5 %", "24 strokes/min · 150 W", "Not moving".
 * @param {object|null} r the machine's latest values @param {string} type @param {'metric'|'imperial'} units
 */
export function readingLine(r, type, units = 'metric') {
  if (!r) return t('mach.read.wait');
  const parts = [];
  if (type === 'treadmill') {
    if (isNum(r.speed) && r.speed > 0.3) {
      const sp = speed(r.speed, units);
      parts.push(`${sp.value} ${sp.unit}`);
    } else parts.push(t('mach.read.beltStill'));
    if (isNum(r.incline)) parts.push(`${oneDecimal(r.incline)} %`);
    return parts.join(' · ');
  }
  if (isNum(r.cadence) && r.cadence > 0) {
    parts.push(t(type === 'rower' ? 'mach.read.strokes' : 'mach.read.steps', { n: Math.round(r.cadence) }));
  }
  if (isNum(r.power) && r.power > 0) parts.push(`${fmtInt(r.power)} ${t('unit.w')}`);
  return parts.length ? parts.join(' · ') : t('mach.read.still');
}

class MachineView {
  constructor(root, ctx, params = {}) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    const show = params?.query?.show;   // 4.6: the search opens one of them, #/machine?show=rower
    this.type = machineState() === null && TYPES.includes(show) ? show : machineType() ?? savedType();
    this.offs = [];
    this.disposers = [];
    this.mode = null;
    this.busy = false;
    this.saidStart = false;
    this.lastSplits = 0;
    this.offs.push(onMachine(() => this.update()));
    const ev = this.ctx.events;
    if (typeof ev?.on === 'function') this.offs.push(ev.on('settings', () => this.render(true)));
    if (typeof ctx.hrm?.on === 'function') {
      const fn = () => this.update();
      ctx.hrm.on('state', fn);
      this.offs.push(() => ctx.hrm.off?.('state', fn));
    }
    armMachine(ctx, true);
    this.render(true);
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  /** The connection of the type shown (one of another type does not count). */
  conn() {
    const c = machineConn();
    return c && c.type === this.type ? c : null;
  }

  render(force = false) {
    const mode = machineState() ? 'live' : 'start';
    if (!force && mode === this.mode) return;
    const was = this.mode;
    this.mode = mode;
    for (const d of this.disposers.splice(0)) d?.();
    if (mode === 'live') {
      this.type = machineType() ?? this.type;
      if (was === 'start' && !this.saidStart) {   // the machine started moving: the session started by itself
        this.ctx.feedback?.say?.(t('out.say.start', { sport: t(`mach.type.${this.type}`) }));
      }
      this.saidStart = false;
    }
    this.root.replaceChildren(mode === 'live' ? this.buildLive() : this.buildStart());
    this.update();
  }

  update() {
    if (!this.alive) return;
    const mode = machineState() ? 'live' : 'start';
    if (mode !== this.mode) {
      this.render();
      return;
    }
    if (mode === 'live') this.updateLive();
    else this.updateStart();
  }

  // ---- start page ----

  buildStart() {
    const { h } = this;
    rememberMachine(this.type);
    this.machLine = h('p', { class: 'od-line', role: 'status', dataset: { fk: 'machine-line' } });
    this.readLine = h('p', { class: 'mc-read u-num', dataset: { fk: 'reading' }, hidden: true });
    this.machBtns = h('div', { class: 'mc-btns' });
    this.hrLine = h('div', { class: 'od-hr' });
    this.beltCard = h('section', { class: 'card od-card mc-beltset', dataset: { fk: 'belt-card' } });
    this.mainBtn = h('button', { class: 'btn btn--primary btn--block btn--lg od-start', type: 'button',
      dataset: { fk: 'main' }, onClick: () => this.mainAction() });
    return h('div', { class: 'page od mc' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title', tabindex: '-1' }, t('mach.title')), barActions(this.ctx)),
      machineTabs(this.ctx, this.type, (machine) => this.pickType(machine)),
      h('div', { class: 'page__body od-body' },
        h('div', { class: 'card od-card' },
          h('div', { class: 'od-row' }, this.icon('bluetooth', 'od-row__ic'), this.machLine),
          this.readLine,
          this.machBtns,
          this.hrLine),
        this.beltCard,
        h('p', { class: 'od-note' }, this.icon('info', 'ic--sm'), h('span', null, t('mach.note'))),
        this.mainBtn));
  }

  /** A tap on the row: another type on this page; the bike has its own (false: the row opens it). */
  pickType(ty) {
    if (!TYPES.includes(ty)) return false;
    this.type = ty;
    this.updateStart();
    return true;
  }

  updateStart() {
    if (!this.mainBtn) return;
    const { h } = this;
    const c = this.conn();
    const st = c?.state ?? 'idle';
    let text;
    let state = 'wait';
    if (st === 'connected') {
      text = t(c.isDemo ? 'mach.line.demo' : 'mach.line.connected', { name: c.info.name || t(`mach.type.${this.type}`) });
      state = 'ok';
    } else if (st === 'requesting') text = t(`mach.line.choose.${this.type}`);
    else if (BUSY_STATES.has(st)) text = t('mach.line.connecting');
    else {
      const err = machineErrorText(c, this.type);
      text = err ?? t('mach.line.none');
      if (err) state = 'error';
    }
    this.machLine.textContent = text;
    this.machLine.dataset.state = state;
    this.readLine.hidden = st !== 'connected';
    if (st === 'connected') this.readLine.textContent = readingLine(machineReading(), this.type, this.units());
    // the card's buttons: Try the demo while nothing is connected, Disconnect once something is
    const key = `${this.type}|${st === 'connected' ? 'on' : BUSY_STATES.has(st) ? 'busy' : 'off'}`;
    if (this.machBtns.dataset.key !== key) {
      this.machBtns.dataset.key = key;
      if (st === 'connected') {
        this.machBtns.replaceChildren(h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'disconnect' },
          onClick: () => releaseMachine({ forget: true }) }, t('mach.disconnect')));
      } else if (BUSY_STATES.has(st)) this.machBtns.replaceChildren();
      else {
        this.machBtns.replaceChildren(h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'demo' },
          onClick: () => this.connect(true) }, this.icon('play'), t('mach.demo')));
      }
    }
    // the main button: Connect, Connecting…, Start
    const mainKey = st === 'connected' ? 'start' : BUSY_STATES.has(st) ? 'busy' : 'connect';
    if (this.mainBtn.dataset.key !== mainKey) {
      this.mainBtn.dataset.key = mainKey;
      this.mainBtn.disabled = mainKey === 'busy';
      this.mainBtn.replaceChildren(this.icon(mainKey === 'start' ? 'play' : 'bluetooth', mainKey === 'start' ? 'ic--fill' : ''),
        h('span', { class: 'btn__label' }, t(mainKey === 'start' ? 'out.start' : mainKey === 'busy'
          ? 'mach.line.connecting' : 'mach.connect')));
    }
    this.renderBeltCard(c);
    this.renderHr();
  }

  mainAction() {
    const c = this.conn();
    if (c?.state === 'connected') this.start();
    else if (!BUSY_STATES.has(c?.state)) this.connect(false);
  }

  /** Connect the type shown (the browser's chooser, or the demo machine); called from the tap itself. */
  connect(demo) {
    saveType(this.type);
    connectMachine(this.ctx, this.type, { demo }).catch(() => false);
  }

  start() {
    if (this.busy) return;
    this.saidStart = true;
    this.ctx.feedback?.say?.(t('out.say.start', { sport: t(`mach.type.${this.type}`) }));
    if (!startMachine(this.ctx)) {
      this.saidStart = false;
      this.ctx.feedback?.hush?.();
      this.ctx.ui?.toast?.(t('out.busy'), { kind: 'warn' });
    }
  }

  /** A treadmill's Belt control card: the switch, the top speed, the safety line (rebuilt when what it shows changes). */
  renderBeltCard(c) {
    const card = this.beltCard;
    if (!card) return;
    card.hidden = this.type !== 'treadmill';
    if (card.hidden) return;
    const { h } = this;
    const b = beltSettings();
    const units = this.units();
    const none = c?.state === 'connected' && c.capabilities.control !== true;
    const key = `${b.on}|${b.topKmh}|${units}|${none}`;
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(b.on),
      'aria-label': t('mach.belt.switch'), dataset: { fk: 'belt-on' }, onClick: () => this.toggleBelt() },
    h('span', { class: 'switch__thumb' }));
    const row = h('div', { class: 'list-row list-row--static mc-beltset__row' },
      h('span', { class: 'list-row__main' },
        h('span', { class: 'list-row__title' }, t('mach.belt.switch')),
        h('span', { class: 'list-row__sub' }, t(b.on ? 'mach.belt.onSub' : 'mach.belt.offSub'))), sw);
    row.addEventListener('click', (e) => { if (!sw.contains(e.target)) sw.click(); });
    const top = speed(b.topKmh, units);
    const kids = [h('h2', { class: 'overline' }, t('mach.belt.title')), row];
    if (b.on) {
      kids.push(h('div', { class: 'mc-belt__row' },
        h('span', { class: 'mc-belt__k' }, t('mach.belt.top')),
        h('div', { class: 'mc-step' },
          h('button', { class: 'icon-btn icon-btn--soft', type: 'button', 'aria-label': t('mach.belt.topDown'),
            dataset: { fk: 'top-down' }, disabled: b.topKmh <= TOP_SPEED.min, onClick: () => this.topStep(-1) },
          this.icon('minus')),
          h('span', { class: 'mc-step__v u-num', dataset: { fk: 'top' } }, `${top.value} ${top.unit}`),
          h('button', { class: 'icon-btn icon-btn--soft', type: 'button', 'aria-label': t('mach.belt.topUp'),
            dataset: { fk: 'top-up' }, disabled: b.topKmh >= TOP_SPEED.max, onClick: () => this.topStep(1) },
          this.icon('plus')))),
      h('p', { class: 'mc-small' }, t('mach.belt.topNote')));
    }
    if (none) kids.push(h('p', { class: 'mc-warn', role: 'status' }, this.icon('warning', 'ic--sm'), h('span', null, t('mach.belt.none'))));
    kids.push(h('p', { class: 'mc-small' }, this.icon('warning', 'ic--sm'), h('span', null, t('mach.belt.safety'))));
    card.replaceChildren(...kids);
  }

  async toggleBelt() {
    const on = !beltSettings().on;
    if (on) {
      const ok = await this.ctx.ui?.confirm?.({ title: t('mach.belt.askTitle'), body: t('mach.belt.askBody'),
        okText: t('mach.belt.askOk'), cancelText: t('common.cancel') });
      if (!ok || !this.alive) {
        this.beltCard.dataset.key = '';
        this.updateStart();
        return;
      }
    }
    setBeltSettings({ on });
  }

  topStep(dir) {
    const b = beltSettings();
    setBeltSettings({ topKmh: Math.min(TOP_SPEED.max, Math.max(TOP_SPEED.min, b.topKmh + dir * TOP_SPEED.step)) });
  }

  renderHr() {
    if (!this.hrLine) return;
    const { h } = this;
    const st = this.ctx.hrm?.state;
    const key = st === 'connected' ? `on|${this.ctx.hrm?.info?.name ?? ''}` : BUSY_STATES.has(st) ? 'busy' : 'off';
    if (this.hrLine.dataset.key === key) return;
    this.hrLine.dataset.key = key;
    const kids = [this.icon('heart', 'od-row__ic')];
    if (st === 'connected') {
      kids.push(h('span', { class: 'od-line' }, t('out.hr.connected', { name: this.ctx.hrm?.info?.name || t('out.hr.strap') })));
    } else if (BUSY_STATES.has(st)) kids.push(h('span', { class: 'od-line' }, t('out.hr.connecting')));
    else {
      kids.push(h('span', { class: 'od-line' }, t('mach.hr.none')),
        h('button', { class: 'btn btn--ghost od-retry', type: 'button', dataset: { fk: 'hr' },
          onClick: () => Promise.resolve(this.ctx.connectHrm?.()).catch(() => {}) }, t('out.hr.connect')));
    }
    this.hrLine.replaceChildren(h('div', { class: 'od-row' }, kids));
  }

  // ---- live screen ----

  tile(key, label) {
    const { h } = this;
    const value = h('span', { class: 'od-tile__v u-num' }, DASH);
    const unit = h('span', { class: 'od-tile__u' });
    this.tiles[key] = { value, unit };
    return h('div', { class: 'od-tile', dataset: { tile: key } }, h('span', { class: 'od-tile__k' }, label),
      h('span', { class: 'od-tile__vu' }, value, unit));
  }

  buildLive() {
    const { h } = this;
    const s = machineStats();
    const type = s?.type ?? this.type;
    this.tiles = {};
    this.lastSplits = s?.splits ?? 0;
    this.stateChip = h('span', { class: 'chip od-chip od-chip--state' });
    this.dist = h('span', { class: 'od-hero__v u-num' }, '0.00');
    this.distUnit = h('span', { class: 'od-hero__u' });
    this.time = h('span', { class: 'od-time u-num' }, '0:00');
    this.connLine = h('div', { class: 'card mc-conn', role: 'status', hidden: true });
    this.beltPanel = type === 'treadmill' ? this.buildBeltPanel() : null;
    this.pauseBtn = h('button', { class: 'btn btn--lg od-pause', type: 'button', dataset: { fk: 'pause' },
      onClick: () => (machineState() === 'running' ? pauseMachine() : resumeMachine()) });
    const finish = h('button', { class: 'btn btn--danger btn--hold btn--lg od-finish', type: 'button',
      dataset: { fk: 'finish' } }, this.icon('stop', 'ic--fill'), h('span', { class: 'btn__label' }, t('out.finish')));
    this.disposers.push(this.ctx.ui?.holdButton?.(finish, { onDone: () => this.finish(),
      confirm: { title: t('out.finishAsk'), okText: t('out.finish') } }));
    const tl = (key, label) => this.tile(key, label);
    const tiles = type === 'rower'
      ? [tl('pace500', t('mach.k.pace500')), tl('rate', t('mach.k.strokeRate')), tl('power', t('mach.k.power')),
        tl('hr', t('out.k.hr')), tl('avg500', t('mach.k.avgPace500')), tl('strokes', t('mach.k.strokes')),
        tl('split', t('out.k.split'))]
      : type === 'crosstrainer'
        ? [tl('steps', t('mach.k.stepRate')), tl('power', t('mach.k.power')), tl('speed', t('out.k.speed')),
          tl('hr', t('out.k.hr')), tl('resistance', t('mach.k.resistance')), tl('kcal', t('out.k.kcal')),
          tl('split', t('out.k.split'))]
        : [tl('speed', t('out.k.speed')), tl('pace', t('out.k.pace')), tl('incline', t('mach.k.incline')),
          tl('hr', t('out.k.hr')), tl('climb', t('out.k.climb')), tl('kcal', t('out.k.kcal')),
          tl('split', t('out.k.split'))];
    return h('div', { class: 'page od od--live mc mc--live', dataset: { type } },
      h('header', { class: 'od-top' },
        h('span', { class: 'od-top__sport' }, this.icon(MACHINE_ICON[type]), t(`mach.type.${type}`)),
        this.stateChip),
      h('div', { class: 'od-hero' }, h('span', { class: 'od-hero__vu' }, this.dist, this.distUnit),
        h('span', { class: 'od-hero__k' }, t('out.k.distance')), this.time),
      this.connLine,
      this.beltPanel,
      h('div', { class: 'od-tiles' }, tiles),
      h('div', { class: 'od-actions' }, this.pauseBtn, finish));
  }

  /** The belt panel (belt control on): speed and incline − / +, Start belt, the big Stop belt. */
  buildBeltPanel() {
    const { h } = this;
    const step = (fk, ic, label, fn) => h('button', { class: 'icon-btn icon-btn--soft mc-step__btn', type: 'button',
      'aria-label': label, dataset: { fk }, onClick: fn }, this.icon(ic));
    this.belt = {
      speed: h('span', { class: 'mc-step__v u-num', dataset: { fk: 'belt-speed' } }, DASH),
      incline: h('span', { class: 'mc-step__v u-num', dataset: { fk: 'belt-incline' } }, DASH),
      note: h('p', { class: 'mc-note', role: 'status' }),
    };
    this.belt.inclineRow = h('div', { class: 'mc-belt__row' },
      h('span', { class: 'mc-belt__k' }, t('mach.k.incline')),
      h('div', { class: 'mc-step' }, step('incline-down', 'minus', t('mach.belt.lower'), () => this.inclineStep(-1)),
        this.belt.incline, step('incline-up', 'plus', t('mach.belt.higher'), () => this.inclineStep(1))));
    this.belt.start = h('button', { class: 'btn btn--primary btn--block mc-beltstart', type: 'button',
      dataset: { fk: 'belt-start' }, onClick: () => this.beltGo() }, this.icon('play', 'ic--fill'),
    h('span', { class: 'btn__label' }, t('mach.belt.start')));
    this.belt.stop = h('button', { class: 'btn btn--block mc-stop', type: 'button', dataset: { fk: 'belt-stop' },
      onClick: () => this.stopNow() }, this.icon('stop', 'ic--fill'), h('span', { class: 'btn__label' }, t('mach.belt.stop')));
    return h('section', { class: 'card mc-belt', 'aria-label': t('mach.belt.title'), hidden: true },
      h('div', { class: 'mc-belt__row' },
        h('span', { class: 'mc-belt__k' }, t('out.k.speed')),
        h('div', { class: 'mc-step' }, step('speed-down', 'minus', t('mach.belt.slower'), () => this.speedStep(-1)),
          this.belt.speed, step('speed-up', 'plus', t('mach.belt.faster'), () => this.speedStep(1)))),
      this.belt.inclineRow,
      this.belt.note,
      this.belt.start,
      this.belt.stop);
  }

  speedStep(dir) {
    const tg = beltTarget();
    const base = tg.kmh ?? machineReading()?.speed ?? 0;
    const top = beltSpeedLimit();
    if (dir > 0 && base >= top - 0.01) {
      const sp = speed(top, this.units());
      this.ctx.ui?.toast?.(t('mach.belt.atTop', { speed: `${sp.value} ${sp.unit}` }));
      return;
    }
    beltStep(dir).then((ok) => {
      if (!ok && this.alive && beltTarget().kmh !== null) this.ctx.ui?.toast?.(t('mach.belt.refused'), { kind: 'warn' });
    });
  }

  inclineStep(dir) {
    beltInclineStep(dir).then((ok) => {
      if (!ok && this.alive && beltTarget().kmh !== null) this.ctx.ui?.toast?.(t('mach.belt.refused'), { kind: 'warn' });
    });
  }

  beltGo() {
    beltStart().then((ok) => {
      if (!ok && this.alive) this.ctx.ui?.toast?.(t('mach.belt.refused'), { kind: 'warn' });
    });
  }

  stopNow() {
    beltStop().then((ok) => {
      if (!ok && this.alive) this.ctx.ui?.toast?.(t('mach.belt.stopFailed'), { kind: 'error' });
    });
  }

  updateLive() {
    const s = machineStats();
    if (!s || !this.tiles) return;
    const units = s.units;
    const d = machineDistance(s.distanceM, s.type, units);
    this.dist.textContent = d.value;
    this.distUnit.textContent = d.unit;
    this.time.textContent = fmtDuration(s.movingSec);
    const set = (key, value, unit = '') => {
      const tl = this.tiles[key];
      if (!tl) return;
      tl.value.textContent = value;
      tl.unit.textContent = unit;
    };
    const live = (v) => s.moving && isNum(v) && v > 0;
    const sp = speed(s.speedKmh, units);
    set('speed', isNum(s.speedKmh) && s.speedKmh > 0.3 ? sp.value : DASH, sp.unit);
    set('pace', s.moving ? paceText(s.paceSec) : DASH, paceUnit(units));
    set('incline', isNum(s.incline) ? oneDecimal(s.incline) : DASH, '%');
    set('climb', fmtInt(units === 'imperial' ? s.climbM * 3.28084 : s.climbM), units === 'imperial' ? 'ft' : 'm');
    set('kcal', fmtInt(s.kcal), t('unit.kcal'));
    set('pace500', pace500Text(s.pace500), t('mach.u.per500'));
    set('avg500', pace500Text(s.avgPace500), t('mach.u.per500'));
    set('rate', live(s.cadence) ? String(Math.round(s.cadence)) : DASH, t('mach.u.perMin'));
    set('steps', live(s.cadence) ? String(Math.round(s.cadence)) : DASH, t('mach.u.perMin'));
    set('power', live(s.power) ? fmtInt(s.power) : DASH, t('unit.w'));
    set('strokes', fmtInt(s.strokes));
    set('resistance', isNum(s.resistance) ? oneDecimal(s.resistance).replace(/[.,]0$/, '') : DASH);
    set('hr', isNum(s.hr) ? String(s.hr) : DASH, t('unit.bpm'));
    const splitLen = s.type === 'rower' ? `${fmtInt(Math.round(s.splitM))} m`
      : `${distance(s.splitM, units, { decimals: 2 }).value} ${d.unit}`;
    set('split', fmtDuration(s.splitSec), splitLen);
    const paused = s.state === 'paused';
    this.stateChip.textContent = paused ? t('out.chip.paused') : s.moving ? t('out.chip.moving') : t('out.chip.stopped');
    this.stateChip.dataset.state = paused ? 'paused' : s.moving ? 'moving' : 'stopped';
    const pauseKey = paused ? 'resume' : 'pause';
    if (this.pauseBtn.dataset.key !== pauseKey) {
      this.pauseBtn.dataset.key = pauseKey;
      this.pauseBtn.replaceChildren(this.icon(paused ? 'play' : 'pause', 'ic--fill'),
        this.h('span', { class: 'btn__label' }, t(paused ? 'out.resume' : 'out.pause')));
      this.pauseBtn.classList.toggle('btn--primary', paused);
    }
    this.updateConn(s.type);
    this.updateBelt();
    if (s.splits > this.lastSplits) {
      this.lastSplits = s.splits;
      this.announceSplit(s);
    }
  }

  /** The machine's line on the live screen: shown only while it is not connected (with Connect or Reconnect). */
  updateConn(type) {
    const c = machineConn();
    const mine = c && c.type === type ? c : null;
    const st = mine?.state ?? 'idle';
    const key = st === 'connected' ? 'on' : BUSY_STATES.has(st) ? 'busy' : 'off';
    if (this.connLine.dataset.key === key) return;
    this.connLine.dataset.key = key;
    this.connLine.hidden = key === 'on';
    if (key === 'on') return;
    const { h } = this;
    const kids = [this.icon('bluetooth', 'od-row__ic'),
      h('span', { class: 'od-line' }, t(key === 'busy' ? 'mach.line.connecting' : 'mach.live.lost'))];
    if (key === 'off') {
      kids.push(h('button', { class: 'btn btn--ghost od-retry', type: 'button', dataset: { fk: 'reconnect' },
        onClick: () => {
          if (mine?.canReconnect) reconnectMachine().catch(() => false);
          else connectMachine(this.ctx, type, { demo: mine ? mine.isDemo : machineRecovered()?.demo === true }).catch(() => false);
        } }, t('mach.connect')));
    }
    this.connLine.replaceChildren(h('div', { class: 'od-row' }, kids));
  }

  updateBelt() {
    if (!this.beltPanel) return;
    const ready = beltReady();
    this.beltPanel.hidden = !ready;
    if (!ready) return;
    const units = this.units();
    const tg = beltTarget();
    const r = machineReading();
    const moving = isNum(r?.speed) && r.speed > 0.3;
    const kmh = tg.kmh ?? (moving ? r.speed : null);
    const sp = speed(kmh, units);
    this.belt.speed.textContent = isNum(kmh) ? `${sp.value} ${sp.unit}` : DASH;
    const incline = tg.incline ?? r?.incline;
    this.belt.incline.textContent = isNum(incline) ? `${oneDecimal(incline)} %` : DASH;
    this.belt.inclineRow.hidden = !machineConn()?.capabilities?.inclineControl;
    this.belt.start.hidden = moving;
    const note = tg.note === 'safety' ? t('mach.belt.safetyKey') : tg.note === 'stopped' && !moving ? t('mach.belt.stopped') : '';
    this.belt.note.textContent = note;
    this.belt.note.dataset.state = tg.note ?? '';
    this.belt.note.hidden = !note;
  }

  /** A split just done: a short buzz, and its time spoken (Voice on) for a kilometre or a mile. */
  announceSplit(s) {
    const sp = s.lastSplit;
    if (!sp) return;
    if (s.type !== 'rower') {
      this.ctx.feedback?.say?.(t('out.say.split', { distance: sayDistance(sp.n * s.splitLen, s.units),
        pace: sayDuration(sp.sec) }));
    }
    this.ctx.feedback?.vibrate?.([60, 80, 60]);
  }

  // ---- finish ----

  async finish() {
    if (this.busy) return false;
    this.busy = true;
    try {
      if (machineShort()) {
        if (machineState() === 'running') pauseMachine();
        const drop = await this.ctx.ui.confirm({ title: t('out.short.title'), body: t('out.short.body'),
          okText: t('out.short.discard'), cancelText: t('out.short.keep'), danger: true });
        if (drop) {
          await discardMachine(this.ctx);
          this.ctx.ui?.toast?.(t('out.discarded'));
          this.ctx.router.go('#/workouts', { replace: true });
        }
        return false;
      }
      const id = await finishMachine(this.ctx);
      if (!id) {
        this.ctx.ui?.toast?.(t('out.saveFailed'), { kind: 'error' });
        return false;
      }
      this.ctx.feedback?.say?.(t('out.say.saved'));
      this.ctx.router.go(`#/ride/${encodeURIComponent(id)}?new=1`, { replace: true });
      return true;
    } finally {
      this.busy = false;
    }
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* gone */ }
    }
    for (const d of this.disposers.splice(0)) d?.();
    armMachine(this.ctx, false);
    if (!machineState()) releaseMachine();   // Momentum holds a machine only while it is in use (D13)
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'machine',
  mount(root, ctx, params) {
    current?.destroy();
    current = new MachineView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};
