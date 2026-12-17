// #/outdoor (2.13.0, UX §7.53, ARCHITECTURE §10 D43): a walk, run or ride outside. Without a run: the start page —
// Walk · Run · Ride, the GPS line ("Looking for GPS…", "GPS ready · ±6 m", what to do when location is off), the
// heart-rate strap or watch, the honest line about the screen, Start. With a run (../outdoor-run.js keeps it): the
// live screen — distance big, moving time, pace (speed on a ride), average, heart rate, steps or climb, the current
// split; Pause / Resume, Pocket screen (black, big numbers, hold to unlock), Finish (hold). Each finished split is
// spoken when Voice is on. The router stays here while the run is live (app.js pins it). 2.13.5 (UX §7.54): a
// Numbers · Map switch on the live screen; Map shows distance, time and pace in one line over the map that follows
// you (../route-map.js), and the choice is kept for the next run. 2.16.0: during a session's outdoor part, the start
// page picks its sport and shows the session card (Skip, End), and the live screen shows the part's planned time and
// says once when it is reached (the run goes on until Finish).
// 3.1 (D47, UX §7.60): the start page's Workout row (Just go, or an outdoor workout: ../outdoor-workout-sheets.js picks
// and edits them; `#/outdoor?w=<id>` and a session's part pick one); the live screen's step panel: "Step 3 of 18",
// the effort, the time or distance left, the target and whether you are on it, what comes next.

import { t } from '../strings.js';
import { distance, fmtDuration, fmtInt, sayDistance, sayDuration, speed } from '../../core/format.js';
import { SPORTS, sportOf } from '../../outdoor/geo.js';
import {
  coolGps, discardOutdoor, finishOutdoor, gpsStatus, onOutdoor, outdoorShort, outdoorState, outdoorStats,
  outdoorTrack, pauseOutdoor, resumeOutdoor, retryGps, startOutdoor, warmGps,
} from '../outdoor-run.js';
import { SPORT_ICON, paceText, paceUnit } from '../outdoor-format.js';
import { createRouteMap } from '../route-map.js';
import { createComboCard } from '../combo-run.js';
import { outdoorWorkoutById } from '../../core/outdoor-workouts.js';   // 3.1 outdoor workouts
import { outdoorSteps } from '../outdoor-run.js';
import { openOutdoorPicker } from '../outdoor-workout-sheets.js';
import {
  effortLabel, outdoorWorkoutMeta, outdoorWorkoutName, shortLength, stepLength, stepTarget,
} from '../outdoor-workout-words.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

const SPORT_KEY = 'momentum.outdoorSport';
const VIEW_KEY = 'momentum.outdoorView';
const DASH = '--';

let current = null;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function savedSport() {
  try { return sportOf(globalThis.localStorage?.getItem(SPORT_KEY)); } catch { return 'walk'; }
}

function saveSport(s) {
  try { globalThis.localStorage?.setItem(SPORT_KEY, s); } catch { /* private mode */ }
}

function savedView() {
  try { return globalThis.localStorage?.getItem(VIEW_KEY) === 'map' ? 'map' : 'numbers'; } catch { return 'numbers'; }
}

function saveView(v) {
  try { globalThis.localStorage?.setItem(VIEW_KEY, v); } catch { /* private mode */ }
}

/**
 * The words spoken when a split ends: "1 kilometre. 7 minutes. Pace 7 minutes 5 seconds." (Voice on).
 * @param {{ n: number, sec: number }} split @param {'metric'|'imperial'} units
 */
export function splitSpeech(split, units) {
  const unitM = units === 'imperial' ? 1609.344 : 1000;
  return t('out.say.split', { distance: sayDistance(split.n * unitM, units), pace: sayDuration(split.sec) });
}

class OutdoorView {
  constructor(root, ctx, params = {}) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    // 3.1: the workout to follow — the address's `w`, else a session part's, else none (Just go)
    const lib = ctx.library?.get?.() ?? null;
    const wid = typeof params?.query?.w === 'string' ? params.query.w : ctx.combo?.outdoorPart?.wid ?? null;
    this.workout = wid ? outdoorWorkoutById(wid, lib) : null;
    this.offs = [];
    this.disposers = [];
    this.sport = ctx.combo?.outdoorPart?.sport ?? savedSport();   // 2.16.0: a session's part picks its sport
    if (this.workout) this.sport = sportOf(this.workout.sport);   // 3.1: a workout picks its own
    // 4.16: a shortcut's or a widget's walk, run or ride outside (#/outdoor?sport=…) picks it, as a tap on its chip does
    const asked = params?.query?.sport;
    if (!this.workout && !ctx.combo?.outdoorPart && SPORTS.includes(asked)) {
      this.sport = asked;
      saveSport(asked);
    }
    this.lastSplits = null;
    this.mode = null;
    this.pocket = null;
    this.busy = false;
    this.offs.push(onOutdoor(() => this.update()));
    const ev = ctx.events;
    if (typeof ev?.on === 'function') this.offs.push(ev.on('settings', () => this.render(true)));
    if (typeof ctx.hrm?.on === 'function') {
      const fn = () => this.update();
      ctx.hrm.on('state', fn);
      this.offs.push(() => ctx.hrm.off?.('state', fn));
    }
    warmGps();
    this.render(true);
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  render(force = false) {
    const mode = outdoorState() ? 'live' : 'start';
    if (!force && mode === this.mode) return;
    this.mode = mode;
    for (const d of this.disposers.splice(0)) d?.();
    this.map = null;
    this.comboCard?.destroy();
    this.comboCard = null;
    this.root.replaceChildren(mode === 'live' ? this.buildLive() : this.buildStart());
    this.update();
  }

  update() {
    if (!this.alive) return;
    const mode = outdoorState() ? 'live' : 'start';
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
    this.sportBtns = SPORTS.map((s) => h('button', { class: 'od-sport', type: 'button', 'aria-pressed': 'false',
      dataset: { fk: `sport-${s}`, sport: s }, onClick: () => this.pickSport(s) },
    this.icon(SPORT_ICON[s], 'od-sport__ic'), h('span', { class: 'od-sport__label' }, t(`out.sport.${s}`))));
    this.gpsLine = h('p', { class: 'od-line', role: 'status' });
    this.gpsRetry = h('button', { class: 'btn btn--ghost od-retry', type: 'button', hidden: true,
      onClick: () => retryGps() }, t('out.gps.retry'));
    this.hrLine = h('div', { class: 'od-hr' });
    this.startBtn = h('button', { class: 'btn btn--primary btn--block btn--lg od-start', type: 'button',
      dataset: { fk: 'start' }, onClick: () => this.start() }, this.icon('play', 'ic--fill'),
    h('span', { class: 'btn__label' }, t('out.start')));
    this.comboCard = createComboCard(this.ctx, { where: 'outdoor' });   // 2.16.0: a session's outdoor part
    return h('div', { class: 'page od' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title', tabindex: '-1' }, t('out.title')), barActions(this.ctx)),
      h('div', { class: 'page__body od-body' },
        this.comboCard.el,
        h('p', { class: 'od-lead' }, t('out.lead')),
        h('div', { class: 'od-sports', role: 'group', 'aria-label': t('out.sport.label') }, this.sportBtns),
        this.workoutRow = h('div', { class: 'list od-workout' }),   // 3.1: Just go, or a workout's steps
        h('div', { class: 'card od-card' },
          h('div', { class: 'od-row' }, this.icon('pin', 'od-row__ic'), this.gpsLine, this.gpsRetry),
          this.hrLine),
        h('p', { class: 'od-note' }, this.icon('info', 'ic--sm'), h('span', null, t('out.screenNote'))),
        this.startBtn));
  }

  pickSport(s) {
    this.sport = sportOf(s);
    saveSport(this.sport);
    if (this.workout && this.workout.sport !== this.sport) this.workout = null;   // 3.1: a workout is for its sport
    this.updateStart();
  }

  /** 3.1: the Workout row — Just go, or the workout picked; a tap opens "Choose a workout". */
  renderWorkoutRow() {
    if (!this.workoutRow) return;
    const { h } = this;
    const w = this.workout;
    const key = w ? `${w.id}|${outdoorWorkoutMeta(w, this.units())}|${outdoorWorkoutName(w)}` : 'free';
    if (this.workoutRow.dataset.key === key) return;
    this.workoutRow.dataset.key = key;
    this.workoutRow.replaceChildren(h('button', { class: 'list-row wt-nav', type: 'button', 'aria-haspopup': 'dialog',
      dataset: { fk: 'workout' }, onClick: () => this.openPicker() },
    h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true' }, this.icon(w ? 'workout' : 'route')),
    h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__sub' }, t('ow.row.label')),
      h('span', { class: 'list-row__title' }, w ? outdoorWorkoutName(w) : t('ow.free')),
      h('span', { class: 'list-row__sub' }, w ? outdoorWorkoutMeta(w, this.units()) : t('ow.freeSub'))),
    this.icon('chevron-right', 'list-row__chev')));
  }

  openPicker() {
    const close = openOutdoorPicker(this.ctx, { selected: this.workout?.id ?? null, sport: this.sport, onPick: (w) => {
      if (!this.alive) return;
      this.workout = w ?? null;
      if (w) {
        this.sport = sportOf(w.sport);
        saveSport(this.sport);
      }
      this.updateStart();
      this.root.querySelector('[data-fk="workout"]')?.focus?.({ preventScroll: true });
    } });
    if (typeof close === 'function') this.offs.push(() => close('unmount'));
  }

  updateStart() {
    for (const b of this.sportBtns ?? []) b.setAttribute('aria-pressed', String(b.dataset.sport === this.sport));
    this.renderWorkoutRow();
    const g = gpsStatus();
    let text;
    let state = 'wait';
    if (g.error === 'denied') text = t('out.gps.denied');
    else if (g.error === 'unsupported') text = t('out.gps.unsupported');
    else if (g.error === 'unavailable') text = t('out.gps.unavailable');
    else if (!g.fix) text = t('out.gps.searching');
    else if (g.fix.acc > 35) {
      text = t('out.gps.weak', { m: Math.round(g.fix.acc) });
      state = 'weak';
    } else {
      text = t('out.gps.ready', { m: Math.round(g.fix.acc) });
      state = 'ok';
    }
    if (this.gpsLine) {
      this.gpsLine.textContent = text;
      this.gpsLine.dataset.state = g.error ? 'error' : state;
    }
    if (this.gpsRetry) this.gpsRetry.hidden = !g.error || g.error === 'unsupported';
    if (this.startBtn) this.startBtn.disabled = g.error === 'unsupported';
    this.renderHr();
  }

  renderHr() {
    if (!this.hrLine) return;
    const { h } = this;
    const st = this.ctx.hrm?.state;
    const kids = [this.icon('heart', 'od-row__ic')];
    if (st === 'connected') {
      kids.push(h('span', { class: 'od-line' }, t('out.hr.connected', { name: this.ctx.hrm?.info?.name || t('out.hr.strap') })));
    } else if (st === 'connecting' || st === 'requesting' || st === 'reconnecting') {
      kids.push(h('span', { class: 'od-line' }, t('out.hr.connecting')));
    } else {
      kids.push(h('span', { class: 'od-line' }, t('out.hr.none')),
        h('button', { class: 'btn btn--ghost od-retry', type: 'button', dataset: { fk: 'hr' },
          onClick: () => Promise.resolve(this.ctx.connectHrm?.()).catch(() => {}) }, t('out.hr.connect')));
    }
    this.hrLine.replaceChildren(h('div', { class: 'od-row' }, kids));
  }

  start() {
    if (this.busy) return;
    const workout = this.workout && this.workout.sport === this.sport ? this.workout : null;
    // the start word first, then (outdoor-run.js) the first step of a workout
    this.ctx.feedback?.say?.(workout ? t('ow.say.start', { name: outdoorWorkoutName(workout) })
      : t('out.say.start', { sport: t(`out.sport.${this.sport}`) }));
    if (!startOutdoor(this.ctx, this.sport, { workout })) {
      this.ctx.feedback?.hush?.();
      this.ctx.ui?.toast?.(t('out.busy'), { kind: 'warn' });
      return;
    }
    this.lastSplits = 0;
  }

  // ---- live screen ----

  tile(key, label) {
    const { h } = this;
    const value = h('span', { class: 'od-tile__v u-num' }, DASH);
    const unit = h('span', { class: 'od-tile__u' });
    this.tiles[key] = { value, unit, label: h('span', { class: 'od-tile__k' }, label) };
    return h('div', { class: 'od-tile', dataset: { tile: key } }, this.tiles[key].label,
      h('span', { class: 'od-tile__vu' }, value, unit));
  }

  buildLive() {
    const { h } = this;
    const s = outdoorStats();
    const sport = s?.sport ?? 'walk';
    this.tiles = {};
    this.lastSplits = s?.splits ?? 0;
    // 2.16.0: a session's outdoor part: "Part 2 of 4 · 30 min planned", then said once when reached
    this.part = this.ctx.combo?.outdoorPart ?? null;
    this.partSaid = !!this.part && isNum(s?.movingSec) && s.movingSec >= this.part.sec;
    this.partLine = this.part ? h('p', { class: 'od-part', role: 'status', dataset: { fk: 'part' } }) : null;
    // 3.1: the step panel of a workout
    this.stepEl = outdoorSteps() ? h('section', { class: 'card od-step', 'aria-live': 'polite', dataset: { fk: 'step' } }) : null;
    this.gpsChip = h('span', { class: 'chip od-chip' });
    this.stateChip = h('span', { class: 'chip od-chip od-chip--state' });
    this.dist = h('span', { class: 'od-hero__v u-num' }, '0.00');
    this.distUnit = h('span', { class: 'od-hero__u' });
    this.time = h('span', { class: 'od-time u-num' }, '0:00');
    this.pauseBtn = h('button', { class: 'btn btn--lg od-pause', type: 'button', dataset: { fk: 'pause' },
      onClick: () => (outdoorState() === 'running' ? pauseOutdoor() : resumeOutdoor()) });
    const finish = h('button', { class: 'btn btn--danger btn--hold btn--lg od-finish', type: 'button',
      dataset: { fk: 'finish' } }, this.icon('stop', 'ic--fill'), h('span', { class: 'btn__label' }, t('out.finish')));
    this.disposers.push(this.ctx.ui?.holdButton?.(finish, { onDone: () => this.finish(),
      confirm: { title: t('out.finishAsk'), okText: t('out.finish') } }));
    // 4.16.1: the Pocket screen's lock stands in the bar, its name is for screen readers
    const pocketBtn = h('button', { class: 'icon-btn od-pocketbtn', type: 'button', dataset: { fk: 'pocket' },
      'aria-label': t('out.pocket'), onClick: () => this.openPocket() }, this.icon('lock'));
    this.viewBtns = ['numbers', 'map'].map((v) => h('button', { class: 'seg__btn', type: 'button',
      'aria-pressed': 'false', dataset: { fk: `view-${v}`, view: v }, onClick: () => this.setView(v) },
    this.icon(v === 'map' ? 'map' : 'speed'), h('span', null, t(`map.view.${v}`))));
    this.mini = { dist: h('span', { class: 'u-num' }), time: h('span', { class: 'u-num' }), pace: h('span', { class: 'u-num' }) };
    this.numbersEl = h('div', { class: 'od-numbers' },
      h('div', { class: 'od-hero' }, h('span', { class: 'od-hero__vu' }, this.dist, this.distUnit),
        h('span', { class: 'od-hero__k' }, t('out.k.distance')), this.time),
      h('div', { class: 'od-tiles' },
        sport === 'ride' ? this.tile('speed', t('out.k.speed')) : this.tile('pace', t('out.k.pace')),
        sport === 'ride' ? this.tile('avg', t('out.k.avgSpeed')) : this.tile('avg', t('out.k.avgPace')),
        this.tile('hr', t('out.k.hr')),
        sport === 'ride' ? this.tile('climb', t('out.k.climb')) : this.tile('steps', t('out.k.steps')),
        this.tile('split', t('out.k.split'))));
    this.mapEl = h('div', { class: 'od-mapview', hidden: true },
      h('div', { class: 'od-mini', role: 'status' }, this.mini.dist, this.mini.time, this.mini.pace));
    this.page = h('div', { class: 'page od od--live', dataset: { sport, view: 'numbers' } },
      h('header', { class: 'od-top' },
        h('span', { class: 'od-top__sport' }, this.icon(SPORT_ICON[sport]), t(`out.sport.${sport}`)),
        this.stateChip, this.gpsChip),
      h('div', { class: 'seg od-seg', role: 'group', 'aria-label': t('map.view.label') }, this.viewBtns),
      this.partLine,
      this.stepEl,
      this.numbersEl,
      this.mapEl,
      h('p', { class: 'od-gap', hidden: true }),
      h('div', { class: 'od-actions' }, this.pauseBtn, finish, pocketBtn));
    this.setView(savedView(), { save: false });
    return this.page;
  }

  /** Numbers or Map on the live screen; the map is made the first time it shows. */
  setView(v, { save = true } = {}) {
    const view = v === 'map' ? 'map' : 'numbers';
    if (save) saveView(view);
    this.page.dataset.view = view;
    for (const b of this.viewBtns) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    this.numbersEl.hidden = view === 'map';
    this.mapEl.hidden = view !== 'map';
    if (view === 'map' && !this.map) {
      this.map = createRouteMap(this.ctx, { mode: 'live', sport: outdoorStats()?.sport ?? 'walk' });
      this.mapEl.append(this.map.el);
      const map = this.map;
      this.disposers.push(() => map.destroy());
    }
    if (this.tiles) this.updateLive();
  }

  updateLive() {
    const s = outdoorStats();
    if (!s || !this.tiles) return;
    const units = s.units;
    const d = distance(s.distanceM, units);
    this.dist.textContent = d.value;
    this.distUnit.textContent = d.unit;
    this.time.textContent = fmtDuration(s.movingSec);
    const set = (key, value, unit = '') => {
      const tl = this.tiles[key];
      if (!tl) return;
      tl.value.textContent = value;
      tl.unit.textContent = unit;
    };
    if (s.sport === 'ride') {
      const sp = speed(s.speedKmh, units);
      set('speed', s.moving ? sp.value : DASH, sp.unit);
      const av = speed(s.avgSpeedKmh, units);
      set('avg', s.movingSec > 0 ? av.value : DASH, av.unit);
      set('climb', fmtInt(units === 'imperial' ? s.climbM * 3.28084 : s.climbM), units === 'imperial' ? 'ft' : 'm');
    } else {
      set('pace', s.moving ? paceText(s.paceSec) : DASH, paceUnit(units));
      set('avg', paceText(s.avgPaceSec), paceUnit(units));
      set('steps', s.motion ? fmtInt(s.steps) : DASH, s.motion && s.cadence > 0 ? t('out.spm', { n: s.cadence }) : '');
    }
    set('hr', isNum(s.hr) ? String(s.hr) : DASH, t('unit.bpm'));
    if (this.map && !this.mapEl.hidden) {
      this.mini.dist.textContent = `${d.value} ${d.unit}`;
      this.mini.time.textContent = fmtDuration(s.movingSec);
      this.mini.pace.textContent = s.sport === 'ride'
        ? `${s.moving ? speed(s.speedKmh, units).value : DASH} ${speed(0, units).unit}`
        : `${s.moving ? paceText(s.paceSec) : DASH} ${paceUnit(units)}`;
      const track = outdoorTrack();
      this.map.setRoute(track?.lat, track?.lon);
      this.map.setHere(gpsStatus().fix);
    }
    set('split', fmtDuration(s.splitSec), `${distance(s.splitM, units, { decimals: 2 }).value} ${d.unit}`);
    const gpsKey = s.gps === 'good' ? 'out.chip.gps' : s.gps === 'weak' ? 'out.chip.gpsWeak' : 'out.chip.gpsWait';
    this.gpsChip.textContent = t(gpsKey);
    this.gpsChip.dataset.state = s.gps;
    const paused = s.state === 'paused';
    this.stateChip.textContent = paused ? t('out.chip.paused') : s.moving ? t('out.chip.moving') : t('out.chip.stopped');
    this.stateChip.dataset.state = paused ? 'paused' : s.moving ? 'moving' : 'stopped';
    this.pauseBtn.replaceChildren(this.icon(paused ? 'play' : 'pause', 'ic--fill'),
      this.h('span', { class: 'btn__label' }, t(paused ? 'out.resume' : 'out.pause')));
    this.pauseBtn.classList.toggle('btn--primary', paused);
    const gap = this.root.querySelector('.od-gap');
    if (gap) {
      gap.hidden = !s.waitingGap;
      gap.textContent = s.waitingGap ? t('out.gapWait') : '';
    }
    if (s.splits > (this.lastSplits ?? 0)) {
      this.lastSplits = s.splits;
      this.announceSplit();
    }
    this.updatePart(s);
    this.updateStep(s);
    this.updatePocket(s);
  }

  /** 3.1: the step panel — "Step 3 of 18 · Fast run", what is left, the target and whether you are on it, Next. */
  updateStep(s) {
    if (!this.stepEl) return;
    const steps = outdoorSteps();
    if (!steps) return;
    const { h } = this;
    const { now, target, workout } = steps;
    const units = s.units;
    let key;
    let kids;
    if (now.done) {
      key = 'done';
      kids = [h('p', { class: 'overline' }, outdoorWorkoutName(workout)),
        h('p', { class: 'od-step__now' }, this.icon('check'), t('ow.live.done')),
        h('p', { class: 'od-step__next' }, t('ow.live.doneSub'))];
    } else {
      const left = now.leftSec !== null ? fmtDuration(Math.ceil(now.leftSec)) : shortLength(now.leftM, units);
      const tgt = stepTarget(now.step, units);
      key = [now.n, left, tgt, target, now.next ? now.next.effort : ''].join('|');
      kids = [h('p', { class: 'overline' }, t('ow.live.step', { n: now.n, count: now.count })),
        h('div', { class: 'od-step__row' },
          h('span', { class: 'od-step__now' }, effortLabel(workout.sport, now.step.effort)),
          h('span', { class: 'od-step__left u-num' }, left)),
        tgt && h('p', { class: 'od-step__target', dataset: { state: target ?? 'none' } },
          h('span', null, tgt), target && h('span', { class: 'od-step__state' }, t(`ow.live.${target}`))),
        h('p', { class: 'od-step__next' }, now.next
          ? t('ow.live.next', { what: effortLabel(workout.sport, now.next.effort), length: stepLength(now.next, units) })
          : t('ow.live.last'))];
    }
    if (this.stepEl.dataset.key === key) return;
    this.stepEl.dataset.key = key;
    this.stepEl.dataset.target = target ?? 'none';
    this.stepEl.replaceChildren(...kids.filter(Boolean));
  }

  /** 2.16.0: the session part's planned time, and once it is reached a word and a buzz (the run goes on). */
  updatePart(s) {
    if (!this.part || !this.partLine) return;
    const n = Math.round(this.part.sec / 60);
    const reached = s.movingSec >= this.part.sec;
    this.partLine.textContent = t(reached ? 'combo.out.reached' : 'combo.out.planned',
      { n, part: this.part.n, count: this.part.count });
    this.partLine.dataset.state = reached ? 'done' : 'go';
    if (reached && !this.partSaid) {
      this.partSaid = true;
      this.ctx.feedback?.say?.(t('combo.out.say', { n }));
      this.ctx.feedback?.vibrate?.([200, 100, 200]);
    }
  }

  /** The split just done, spoken (Voice on) with a short buzz. */
  announceSplit() {
    const s = outdoorStats();
    if (!s?.lastSplit) return;
    this.ctx.feedback?.say?.(splitSpeech(s.lastSplit, s.units));
    this.ctx.feedback?.vibrate?.([60, 80, 60]);
  }

  // ---- pocket screen ----

  openPocket() {
    if (this.pocket) return;
    const { h } = this;
    const unlock = h('button', { class: 'btn btn--ghost btn--hold od-unlock', type: 'button', dataset: { fk: 'unlock' } },
      this.icon('unlock'), h('span', { class: 'btn__label' }, t('out.unlock')));
    this.pocketEls = { time: h('span', { class: 'od-pk__time u-num' }), dist: h('span', { class: 'od-pk__dist u-num' }),
      pace: h('span', { class: 'od-pk__pace u-num' }) };
    const el = h('div', { class: 'od-pocket', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('out.pocket') },
      this.pocketEls.dist, this.pocketEls.time, this.pocketEls.pace,
      h('p', { class: 'od-pk__note' }, t('out.pocketNote')), unlock);
    const stop = (e) => { if (!unlock.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } };
    for (const type of ['click', 'pointerdown', 'touchstart', 'keydown']) el.addEventListener(type, stop, true);
    const off = this.ctx.ui?.holdButton?.(unlock, { ms: 1000, onDone: () => this.closePocket(), confirm: null,
      labels: null });
    this.pocket = { el, off };
    document.body.append(el);
    this.updatePocket(outdoorStats());
  }

  updatePocket(s) {
    if (!this.pocket || !s) return;
    const d = distance(s.distanceM, s.units);
    this.pocketEls.dist.textContent = `${d.value} ${d.unit}`;
    this.pocketEls.time.textContent = fmtDuration(s.movingSec);
    this.pocketEls.pace.textContent = s.sport === 'ride' ? `${speed(s.speedKmh, s.units).value} ${speed(0, s.units).unit}`
      : `${paceText(s.avgPaceSec)} ${paceUnit(s.units)}`;
  }

  closePocket() {
    if (!this.pocket) return;
    this.pocket.off?.();
    this.pocket.el.remove();
    this.pocket = null;
  }

  // ---- finish ----

  async finish() {
    if (this.busy) return false;
    this.busy = true;
    try {
      this.closePocket();
      if (outdoorShort()) {
        if (outdoorState() === 'running') pauseOutdoor();
        const drop = await this.ctx.ui.confirm({ title: t('out.short.title'), body: t('out.short.body'),
          okText: t('out.short.discard'), cancelText: t('out.short.keep'), danger: true });
        if (drop) {
          await discardOutdoor(this.ctx);
          this.ctx.ui?.toast?.(t('out.discarded'));
          this.ctx.router.go('#/workouts', { replace: true });
        }
        return false;
      }
      const id = await finishOutdoor(this.ctx);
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
    this.comboCard?.destroy();
    this.comboCard = null;
    this.closePocket();
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* gone */ }
    }
    for (const d of this.disposers.splice(0)) d?.();
    coolGps();
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'outdoor',
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new OutdoorView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};
