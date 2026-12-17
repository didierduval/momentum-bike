// Race your past self, the browser side (UX_SPEC §7.28, ARCHITECTURE §10 D24). The race of the ride in progress: its
// ghost loaded from IndexedDB when the ride starts (kept across a remount, an Undo and "Resume ride"), the lead lines
// (voice and #sr-live), the result put on the saved ride, goals.race cleared once that ride is saved or discarded.
// The views' parts: Ride home's "Race…" chip, status line and sheet (with the split-time cache, kv 'raceSplits'), the
// live chip in the hero, the summary / detail result card and "Race this ride". The maths and the copy rules are the
// pure js/ride/ghost.js; nothing here touches window / document at import time (app.js imports it in Node tests).

import { h, icon, announce } from './dom.js';
import { speech, t } from './strings.js';
import { DATE_LOCALE, distance as fmtDistance, fmtClock, fmtDuration, isNum } from '../core/format.js';
import { validateRace } from '../core/settings.js';
import { kindOf } from '../core/activity.js';   // 2.0 (D32): races are rides only; a saved workout leaves the race be
import {
  LeadTracker, armedRace, bestOverDistance, canBeGhost, cutTrack, fmtTime, lapRaceChipModel, lapTrack, movingTrack,
  raceChipModel, raceDistanceText, raceDistances, raceResult, raceResultCopy, raceStatus, racedLap, recentGhosts,
  splitsEntry, splitsFresh, storedRace, timeAt, usableTrack,
} from '../ride/ghost.js';

/** kv record of the split-time cache: { v, rides: { [rideId]: splitsEntry() } } — per device, rebuilt when stale. */
export const RACE_KV = Object.freeze({ splits: 'raceSplits', version: 1 });

const ARIA_MS = 5000;   // accessible labels refresh at most every 5 s (UX §7.1)

const unitsOf = (settings) => (settings?.units === 'imperial' ? 'imperial' : 'metric');
const quiet = (p, what) => Promise.resolve(p).catch((err) => console.warn(`[race] ${what}`, err));

/**
 * A day as the app writes it (UX §6, DATE_LOCALE): "Wed 18 Nov"; another year adds it ("Wed 18 Nov 2025").
 * @param {number} ms
 * @param {number} [now]
 */
export function raceDay(ms, now = Date.now()) {
  if (!isNum(ms)) return '';
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (new Date(ms).getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return new Intl.DateTimeFormat(DATE_LOCALE, opts).format(new Date(ms));
}

// ---- the race of the ride in progress ---------------------------------------------------------------------------

let ctl = null;

/**
 * Start following rides (js/app.js, once): a ride that becomes active is armed with goals.race (or, for a ride taken
 * back by Undo or "Resume ride", the race it had); its ghost's streams load from ctx.db; every recorder sample may
 * speak a lead line; a saved or discarded ride clears goals.race.
 * @param {object} ctx app context
 */
export function initRace(ctx) {
  if (!ctx?.recorder || ctl?.ctx === ctx) return;
  ctl = { ctx, active: null, kept: null, seq: 0 };
  ctx.recorder.on('state', onRideState);
  ctx.recorder.on('sample', onRideSample);
  ctx.events?.on?.('ride-saved', onRideSaved);
  ctx.events?.on?.('ride-resumed', onRideResumed);
  onRideState({ state: ctx.recorder.state });
}

function onRideState(p) {
  const rec = ctl.ctx.recorder;
  const state = p?.state ?? rec.state;
  if (state === 'riding' || state === 'paused') {
    if (!ctl.active || ctl.active.startedAt !== rec.startedAt) arm(rec.startedAt);
  } else if (state === 'idle') {
    // discarded: the race is used up; Undo brings the same ride back — and its race with it (ctl.kept)
    const a = ctl.active;
    ctl.active = null;
    if (p?.reason === 'discard') used(a);
  }
  // 'finished': the race stays until the ride is saved (raceRecordFor reads it; a failed save restores the ride)
}

/**
 * The kind of record a 'ride-saved' payload is about (2.0: the store-level event fires for every kind, with `kind` in
 * the payload): the record's own kind, else the payload's `kind`, else a ride (1.x payloads).
 */
function savedKind(p) {
  if (p?.ride && typeof p.ride === 'object') return kindOf(p.ride);
  return typeof p?.kind === 'string' && p.kind ? p.kind : 'ride';
}

function onRideSaved(p) {
  if (p?.restored === true) return;   // a deleted ride put back by Undo (History, detail): no ride was ridden
  if (savedKind(p) !== 'ride') return;   // 2.0: a workout (or any other kind) saved: the race waits for a ride
  const a = ctl.active;
  const startedAt = p?.ride?.startedAt;
  if (a && isNum(startedAt) && a.startedAt !== startedAt) return;   // not the ride in progress
  ctl.active = null;
  used(a ?? { fromSetting: true });   // no ride in progress: crash recovery saved the ride the race was chosen for
}

/**
 * "Resume ride" after a reload (js/app.js emits 'ride-resumed' right after it restored the ride): this page never saw
 * the ride's race, which its save used up, so the ride goes on without one, and a race chosen since stays for the
 * next ride (UX §7.28). A comeback in the same page already races what it raced (ctl.kept).
 */
function onRideResumed() {
  const a = ctl.active;
  if (!a?.fromSetting || a.startedAt !== ctl.ctx.recorder.startedAt) return;
  ctl.seq += 1;   // a ghost still loading is dropped
  Object.assign(a, { race: null, taken: null, fromSetting: false, ghost: null, ghostRide: null });
}

/**
 * A ride was saved or discarded: its race is used up. goals.race is cleared when the ride took it from there and it
 * still names that race (a race chosen since stays for the next ride; a ride taken back by Undo or "Resume ride"
 * races its own). The ride's race (none included), lead and end are kept for its comeback (same start), so the
 * comeback neither takes the next ride's race nor repeats the end toast or a lead line.
 */
function used(a) {
  if (isNum(a?.startedAt)) ctl.kept = { startedAt: a.startedAt, race: a.race ?? null, lead: a.lead, ended: a.ended };
  if (a?.fromSetting) clearRaceSetting(a.taken);
}

/** Clear goals.race; with `taken` (the race a ride took at its start) only while the setting still names it. */
function clearRaceSetting(taken) {
  const ctx = ctl.ctx;
  const now = validateRace(ctx.settings?.goals?.race);
  if (!now || (taken !== undefined && (now.rideId !== taken?.rideId || now.distanceM !== taken?.distanceM))) return;
  quiet(ctx.saveSettings?.({ goals: { race: null } }), 'clearing goals.race');
}

/**
 * Crash recovery's Discard (js/app.js): the ride the race was chosen for is thrown away, so goals.race is used up as
 * it is by any discarded ride (UX §7.28). Nothing while a ride is in progress.
 * @param {object} ctx
 */
export function raceRecoveryDiscarded(ctx) {
  if (ctl?.ctx !== ctx || ctl.active) return;
  clearRaceSetting();
}

function arm(startedAt) {
  const seq = ++ctl.seq;
  const kept = ctl.kept?.startedAt === startedAt ? ctl.kept : null;   // Undo or "Resume ride": the same ride back
  const taken = kept ? null : validateRace(ctl.ctx.settings?.goals?.race);
  const race = kept ? kept.race : taken;
  ctl.active = { startedAt, race, taken, fromSetting: !kept, ghost: null, ghostRide: null, mine: null, mineN: -1,
    lead: kept?.lead ?? new LeadTracker(), ended: kept?.ended ?? null };
  if (!race) return;
  loadGhost(ctl.ctx, race).then((g) => {
    const a = ctl.active;
    if (seq !== ctl.seq || !a || a.startedAt !== startedAt) return;
    if (!g) {
      a.race = null;   // the ghost is gone (deleted), a demo ride or without a distance: no race, quietly
      return;
    }
    a.ghost = g.track;
    a.ghostRide = g.ride;
  });
}

/**
 * The ghost of a race: its ride (a ride that can be a ghost) and its moving track — cut at the line for a
 * best-over-distance race. Null when it cannot be raced.
 * @param {object} ctx
 * @param {{ rideId: string, distanceM: number|null }} race
 * @returns {Promise<{ ride: object, track: object } | null>}
 */
async function loadGhost(ctx, race) {
  let ride = null;
  let streams = null;
  try {
    [ride, streams] = await Promise.all([ctx.db.rides.get(race.rideId), ctx.db.streams.get(race.rideId)]);
  } catch (err) {
    console.warn('[race] the ghost could not be read', err);
    return null;
  }
  if (!canBeGhost(ride)) return null;
  const track = movingTrack(streams);
  const raced = usableTrack(track) && isNum(race.distanceM) ? cutTrack(track, race.distanceM) : track;
  return usableTrack(raced) ? { ride, track: raced } : null;
}

/** raceStatus() now: this ride's track is rebuilt when the recorder committed a sample. */
function statusOf(a) {
  const streams = ctl.ctx.recorder.streams;
  const n = Array.isArray(streams?.t) ? streams.t.length : 0;
  if (!a.mine || a.mineN !== n) {
    a.mine = movingTrack(streams);
    a.mineN = n;
  }
  return raceStatus(a.ghost, a.mine, a.race);
}

function onRideSample() {
  const a = ctl.active;
  if (!a?.ghost) return;
  const status = statusOf(a);
  if (!status) return;
  const units = unitsOf(ctl.ctx.settings);
  if (status.phase !== 'racing') {
    if (a.ended !== status.phase) {   // the race has an end: say it once (a narrow hero's chip drops the words)
      a.ended = status.phase;
      const m = raceChipModel(status, { units });
      const main = t(m.main.key, m.main.params);
      const text = status.phase === 'stopped' ? t('race.toastStopped', { gap: main }) : main;
      ctl.ctx.ui?.toast?.(text, { kind: 'cue', icon: 'flag' });
      announce(text);
    }
    return;
  }
  const line = a.lead.step(status, a.mine.sec);
  if (!line) return;
  const text = speech(line === 'ahead' ? 'race.cue.ahead' : 'race.cue.behind');
  quiet(ctl.ctx.feedback?.say?.(text), 'speech');   // honours Spoken updates; silent while the page is hidden
  announce(text);
}

/**
 * The race of the ride in progress as the live chip needs it, or null (no race, its ghost still loading or gone).
 * @param {object} ctx
 * @returns {{ status: object, race: { rideId: string, distanceM: number|null } } | null}
 */
export function liveRace(ctx) {
  const a = ctl?.ctx === ctx ? ctl.active : null;
  if (!a?.ghost || a.startedAt !== ctx.recorder?.startedAt) return null;
  const status = statusOf(a);
  return status ? { status, race: a.race } : null;
}

/** 2.10.0: the raced lap's track, kept until another lap is raced (or another ride). */
let lapCache = { key: '', track: null };

/**
 * 2.10.0 race a lap: the lap in progress against the last or the fastest finished lap of this ride
 * (settings.ride.lapRace), as raceStatus() of the two laps' tracks — or null (off, no usable lap yet). 2.13.6: also
 * on a workout ride (its auto laps split a long step). The raced lap's track is worked out once per lap.
 * @param {object} ctx
 * @returns {{ status: object, lap: number, mode: 'last'|'fastest' } | null}
 */
export function liveLapRace(ctx) {
  const mode = ctx?.settings?.ride?.lapRace;
  const rec = ctx?.recorder;
  if ((mode !== 'last' && mode !== 'fastest') || !rec) return null;
  const laps = Array.isArray(rec.laps) ? rec.laps : [];
  if (laps.length < 2) return null;
  const lap = racedLap(typeof rec.lapStats === 'function' ? rec.lapStats() : [], mode);
  const raced = lap === null ? null : laps.find((l) => l.index === lap);
  if (!raced) return null;
  const key = `${rec.startedAt}|${mode}|${lap}|${laps.length}|${raced.startIdx}|${raced.endIdx}`;   // 4.17.1: split again
  if (lapCache.key !== key) lapCache = { key, track: lapTrack(rec.streams, raced.startIdx, raced.endIdx) };
  const cur = laps[laps.length - 1];
  const mine = lapTrack(rec.streams, cur.startIdx, null);
  const status = raceStatus(lapCache.track, mine);
  return status ? { status, lap, mode, ghost: lapCache.track, mine } : null;   // 2.15.0: the tracks for the picture
}

/**
 * 2.15.0 the race as a picture: the ride race in progress (against a past ride) as raceFigureModel() needs it —
 * the past ride's track (cut at the race distance), yours, and that distance — or null (no race, its ghost loading).
 * @param {object} ctx
 * @returns {{ ghost: object, mine: object, distanceM: number|null } | null}
 */
export function liveRaceTracks(ctx) {
  const a = ctl?.ctx === ctx ? ctl.active : null;
  if (!a?.ghost || a.startedAt !== ctx.recorder?.startedAt || !statusOf(a)) return null;
  return { ghost: a.ghost, mine: a.mine, distanceM: a.race?.distanceM ?? null };
}

/**
 * The lap race's chip words (lapRaceChipModel), or null.
 * @param {object} ctx
 * @param {'metric'|'imperial'} units
 */
export function lapRaceModel(ctx, units, { short = false } = {}) {
  const live = liveLapRace(ctx);
  return live ? lapRaceChipModel(live.status, { units, lap: live.lap, short }) : null;
}

/**
 * The race result to store on a ride being saved (CONTRACT_CHANGES §6.1), or null — js/app.js calls it in its save
 * pipeline before rides.put. The ride in progress uses its armed race; a ride saved from crash recovery the race
 * still chosen (it was never saved or discarded). Rides only (2.0): any other kind of record gets none.
 * @param {object} ctx
 * @param {object} ride recorder.finish().ride
 * @param {object} streams its streams
 * @returns {Promise<object|null>}
 */
export async function raceRecordFor(ctx, ride, streams) {
  if (kindOf(ride) !== 'ride') return null;
  try {
    const a = ctl?.ctx === ctx && ctl.active?.startedAt === ride?.startedAt ? ctl.active : null;
    const race = a ? a.race : validateRace(ctx?.settings?.goals?.race);
    if (!race) return null;
    const ghost = a?.ghost ?? (await loadGhost(ctx, race))?.track ?? null;
    return ghost ? raceResult(ghost, movingTrack(streams), race) : null;
  } catch (err) {
    console.warn('[race] no result for this ride', err);
    return null;
  }
}

// ---- split times (best over a distance) -------------------------------------------------------------------------

// the cache in memory; `failed`: rides whose streams could not be read (not asked again in this page's life)
const splits = { loading: null, byId: new Map(), inflight: new Map(), failed: new Set() };

function loadSplits(db) {
  splits.loading ??= Promise.resolve(db?.kv?.get?.(RACE_KV.splits, null)).then((v) => {
    if (!v || v.v !== RACE_KV.version || !v.rides || typeof v.rides !== 'object') return;
    for (const [id, entry] of Object.entries(v.rides)) if (!splits.byId.has(id)) splits.byId.set(id, entry);
  }).catch(() => {});
  return splits.loading;
}

/**
 * Make sure the split times of `rides` are known (cache, else their streams — one at a time, longest ride first, so
 * the longest distances are settled first); `onEach` after each ride. The cache is saved once at the end, holding the
 * rides of `keepIds` only (the rider's rides now).
 * @param {object} ctx
 * @param {object[]} rides
 * @param {{ onEach?: () => void, keepIds?: Set<string>|null }} [opts]
 */
async function ensureSplits(ctx, rides, { onEach = null, keepIds = null } = {}) {
  await loadSplits(ctx.db);
  let changed = false;
  const todo = [...rides].sort((a, b) => b.summary.distanceM - a.summary.distanceM);
  for (const ride of todo) {
    if (!splitsFresh(splits.byId.get(ride.id), ride)) {
      let p = splits.inflight.get(ride.id);
      if (!p) {
        p = Promise.resolve(ctx.db.streams.get(ride.id)).then((s) => splitsEntry(ride, movingTrack(s)), () => null)
          .finally(() => splits.inflight.delete(ride.id));
        splits.inflight.set(ride.id, p);
      }
      const entry = await p;
      if (entry) {
        splits.byId.set(ride.id, entry);
        changed = true;
      } else {
        splits.failed.add(ride.id);   // not read again in this page's life (Ride home would ask on every render)
      }
    }
    onEach?.(ride);
  }
  for (const id of keepIds ? [...splits.byId.keys()] : []) {
    if (keepIds.has(id)) continue;
    splits.byId.delete(id);
    changed = true;
  }
  if (!changed) return;
  const record = { v: RACE_KV.version, rides: Object.fromEntries(splits.byId) };
  quiet(ctx.db.kv?.set?.(RACE_KV.splits, record), 'split cache');
}

/** The cached split times that still describe their ride (a stale entry never picks a ghost). */
function freshSplits(rides) {
  const out = {};
  for (const r of rides) {
    const entry = splits.byId.get(r?.id);
    if (splitsFresh(entry, r)) out[r.id] = entry;
  }
  return out;
}

// ---- Ride home: the "Race…" chip and the status line (UX §5.1.5) ------------------------------------------------

/**
 * The Today's ride card's race parts: the "Race…" chip for the end of the chip row (pressed while a race is chosen)
 * and the line under the goal ("Race: your best over 10 km · 21:40" / "Race: your ride of Wed 18 Nov · 10.42 km").
 * A chosen race whose ghost is gone counts as none. `key` changes when either does (the card rebuilds on it).
 * @param {object} ctx
 * @param {object[]} rides the rider's rides
 * @param {{ onOpen: () => void, onChange: () => void }} hooks onOpen: the chip was tapped; onChange: a best time arrived
 * @returns {{ key: string, chip: Element, line: Element|null }}
 */
export function raceToday(ctx, rides, { onOpen, onChange }) {
  const units = unitsOf(ctx.settings);
  const armed = armedRace(ctx.settings?.goals?.race, rides);
  let text = null;
  if (armed && armed.race.distanceM !== null) {
    const entry = splits.byId.get(armed.ghost.id);
    const fresh = splitsFresh(entry, armed.ghost);
    const sec = fresh ? entry.s?.[String(Math.round(armed.race.distanceM))] : null;
    if (!fresh && !splits.failed.has(armed.ghost.id)) {
      quiet(ensureSplits(ctx, [armed.ghost]).then(() => {
        if (splitsFresh(splits.byId.get(armed.ghost.id), armed.ghost)) onChange?.();
      }), 'best time');
    }
    text = t('race.home.best', { distance: raceDistanceText(armed.race.distanceM, units),
      time: isNum(sec) ? fmtTime(sec) : null });
  } else if (armed) {
    const d = fmtDistance(armed.ghost.summary.distanceM, units);
    text = t('race.home.ride', { day: raceDay(armed.ghost.startedAt), distance: `${d.value} ${d.unit}` });
  }
  const chip = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!!armed), 'aria-haspopup': 'dialog',
    dataset: { fk: 'chip-race' }, onClick: () => onOpen?.() }, t('race.chip'));
  const line = text ? h('p', { class: 'today__race' }, icon('flag'), h('span', null, text)) : null;
  return { key: JSON.stringify([!!armed, text]), chip, line };
}

// ---- the sheet: choose a race --------------------------------------------------------------------------------------

/**
 * "Race your past self" (UX §5.1.5, §7.28): No race · Your best over a distance (5 / 10 / 20 / 30 km or mi that an
 * earlier non-demo ride reached; each row shows the best time, worked out from the rides' streams the first time) · An
 * earlier ride (the last 20). A pick saves goals.race and closes the sheet.
 * @param {object} ctx
 * @param {{ rides?: object[] }} [opts] the rider's rides (any order)
 * @returns {() => void} close
 */
export function openRaceSheet(ctx, { rides = [] } = {}) {
  const units = unitsOf(ctx.settings);
  const armed = armedRace(ctx.settings?.goals?.race, rides)?.race ?? null;
  const dists = raceDistances(rides, units);
  const recent = recentGhosts(rides);
  let close = () => {};
  let chosen = null;
  const pick = (race) => {
    close();
    const same = (race === null && armed === null)
      || (race && armed && race.rideId === armed.rideId && race.distanceM === armed.distanceM);
    if (!same) quiet(ctx.saveSettings?.({ goals: { race } }), 'saving goals.race');
  };
  const row = ({ on, title, sub, onClick, disabled = false }) => {
    const subEl = h('span', { class: 'list-row__sub' }, sub);
    const el = h('button', { class: 'list-row', type: 'button', role: 'radio', 'aria-checked': String(on), disabled,
      onClick }, h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), sub && subEl),
    h('span', { class: 'list-row__value' }, on ? icon('check') : null));
    if (on) chosen = el;
    return { el, subEl };
  };
  const group = (titleKey, rows) => {
    const id = `race-${titleKey.replace(/\W/g, '-')}`;
    return [h('h3', { class: 'list__title', id }, t(titleKey)),
      h('div', { class: 'list', role: 'radiogroup', 'aria-labelledby': id }, rows.map((r) => r.el))];
  };

  const none = row({ on: armed === null, title: t('race.none'), onClick: () => pick(null) });
  const bestRows = dists.map((d) => {
    const on = armed !== null && armed.distanceM !== null && Math.abs(armed.distanceM - d.distanceM) < 0.5;
    const r = row({ on, title: t('goal.distance', { n: d.n, units }), sub: t('race.finding'), disabled: true,
      onClick: () => { if (r.best) pick({ rideId: r.best.rideId, distanceM: d.distanceM }); } });
    return Object.assign(r, { d, best: null, done: false });
  });
  const rideRows = recent.map((ride) => {
    const dist = fmtDistance(ride.summary.distanceM, units);
    return row({ on: armed !== null && armed.distanceM === null && armed.rideId === ride.id,
      title: t('race.rideTitle', { day: raceDay(ride.startedAt), clock: fmtClock(ride.startedAt) }),
      sub: t('race.rideSub', { distance: `${dist.value} ${dist.unit}`, time: fmtDuration(ride.summary.movingSec) }),
      onClick: () => pick({ rideId: ride.id, distanceM: null }) });
  });
  const bestGroup = bestRows.length ? group('race.best', bestRows) : [];
  const content = [
    h('p', { class: 'sheet__lead' }, t('race.lead')),
    h('div', { class: 'list', role: 'radiogroup', 'aria-label': t('race.none') }, none.el),
    bestGroup,
    rideRows.length ? group('race.rides', rideRows) : null,
    !bestRows.length && !rideRows.length
      ? h('p', { class: 'dq' }, icon('info'), h('span', null, t('race.empty'))) : null,
  ];

  // The best times: a row settles once every ride that reached its distance is known (cache, else its streams).
  let open = true;
  const shortest = dists.length ? dists[0].distanceM : Infinity;
  const candidates = rides.filter((r) => canBeGhost(r) && r.summary.distanceM + 0.5 >= shortest);
  const settle = (force = false) => {
    if (!open) return;
    const known = freshSplits(candidates);
    for (const r of bestRows) {
      if (r.done) continue;
      const waiting = candidates.some((c) => c.summary.distanceM + 0.5 >= r.d.distanceM && !splitsFresh(known[c.id], c));
      if (waiting && !force) continue;
      r.done = true;
      r.best = bestOverDistance(rides, known, r.d.distanceM);
      if (r.best) {
        r.subEl.textContent = t('race.bestSub', { time: fmtTime(r.best.sec), day: raceDay(r.best.startedAt) });
        r.el.disabled = false;
      } else {
        r.el.remove();   // no ride's streams reached it after all
      }
    }
    if (bestGroup.length && bestRows.every((r) => r.done && !r.best)) for (const el of bestGroup) el.remove();
  };
  settle();   // what this page already knows shows at once
  close = ctx.ui.sheet(content, { title: t('race.title'), cls: 'sheet--race',
    initialFocus: chosen && !chosen.disabled && chosen.parentElement ? chosen : undefined,
    onClose: () => { open = false; } });
  if (bestRows.some((r) => !r.done)) {
    quiet(ensureSplits(ctx, candidates, { onEach: () => settle(), keepIds: new Set(rides.map((r) => r.id)) })
      .then(() => settle(true)), 'best times');
  }
  return close;
}

// ---- the live chip (UX §5.2.4) ------------------------------------------------------------------------------------

/**
 * The race chip of the live Main page (UX §5.2.4): first in the hero's foot, in the zone descriptor's place; in the top
 * row, in the zone pill's place, while the foot's left side says something it must keep — the on-target chip of a
 * target-zone ride, or why a heart-rate hero has no reading. CSS moves it up in a hero too short for its foot (§3.14)
 * and drops the time gap in a narrow one. Hidden while there is no race. `data-metric="race"`: a long-press explains
 * it (ride-live.js reads raceExplainValue()).
 * @param {object} ctx
 * @param {Element} heroEl the live hero (`.hero`)
 * @returns {{ el: Element, update: (st: object, env: { units: string }) => void, destroy: () => void } | null}
 */
export function createRaceChip(ctx, heroEl) {
  const foot = heroEl?.querySelector?.('.hero__foot');
  const top = heroEl?.querySelector?.('.hero__top');
  if (!foot || !top) return null;
  const ic = icon('arrow-up');
  const main = h('span', { class: 'race__main' });
  const sep = h('span', { class: 'race__sep', 'aria-hidden': 'true' }, '·');
  const aux = h('span', { class: 'race__aux' });
  const el = h('span', { class: 'race', role: 'img', tabindex: '0', hidden: true, dataset: { metric: 'race' } },
    ic, main, sep, aux);
  foot.prepend(el);
  const use = ic.querySelector('use');
  let sig = '';
  let ariaAt = 0;
  return {
    el,
    update(st, env) {
      const live = liveRace(ctx);
      // 2.10.0: without a race against a past ride, the lap race (if on) has the chip
      const m = live ? raceChipModel(live.status, { units: env?.units }) : lapRaceModel(ctx, env?.units, { short: true });
      if (!m) {
        if (!el.hidden) el.hidden = true;
        sig = '';
        return;
      }
      // the foot's left side keeps the on-target chip and a missing heart rate's reason: the chip goes up then
      const up = !!foot.querySelector(':scope > .on-target:not([hidden])') || heroEl.classList.contains('is-missing');
      if (up && el.parentElement !== top) top.append(el);
      else if (!up && el.parentElement !== foot) foot.prepend(el);
      const metric = live ? 'race' : 'lapRace';   // the long-press explains the race shown
      if (el.dataset.metric !== metric) el.dataset.metric = metric;
      const mainText = t(m.main.key, m.main.params);
      const auxText = m.aux ? m.aux.text ?? t(m.aux.key, m.aux.params ?? {}) : '';
      const next = JSON.stringify([m.look, m.phase, m.icon, mainText, auxText]);
      if (next !== sig) {
        sig = next;
        el.className = ['race', `race--${m.look}`, m.phase !== 'racing' && 'race--end',
          m.phase === 'done' && 'race--done', !m.icon && 'race--plain'].filter(Boolean).join(' ');
        if (m.icon) use?.setAttribute('href', `#i-${m.icon}`);
        main.textContent = mainText;
        aux.textContent = auxText;
        sep.hidden = !auxText;
        aux.hidden = !auxText;
        el.hidden = false;
      }
      const now = Date.now();
      if (now - ariaAt >= ARIA_MS || !el.hasAttribute('aria-label')) {
        ariaAt = now;
        el.setAttribute('aria-label', t('sr.race', { text: [mainText, auxText].filter(Boolean).join(', ') }));
      }
    },
    destroy() { el.remove(); },
  };
}

/**
 * The live value of the race explanation sheet (long-press the chip): the chip's words, the time gap small.
 * @param {object} ctx
 * @param {'metric'|'imperial'} units
 * @returns {{ value: string, unit: string } | null}
 */
export function raceExplainValue(ctx, units, { lap = false } = {}) {
  const live = lap ? null : liveRace(ctx);
  const m = lap ? lapRaceModel(ctx, units) : live ? raceChipModel(live.status, { units }) : null;
  if (!m) return null;
  return { value: t(m.main.key, m.main.params), unit: m.aux?.text ?? '' };
}

// ---- summary and ride detail (UX §5.4.2, §5.4.3) -------------------------------------------------------------------

/**
 * The race result card: "You beat your past self by 0:42" and what was raced; null when the ride raced nobody.
 * `info` is the explanation's value (detail.js keeps it for the long-press).
 * @param {object} ride
 * @param {{ rides?: object[], streams?: object|null, units?: 'metric'|'imperial' }} [opts]
 * @returns {{ el: Element, info: { metric: string, label: string, value: string, unit: string, est: boolean } } | null}
 */
export function raceResultCard(ride, { rides = [], streams = null, units = 'metric' } = {}) {
  const race = storedRace(ride?.race);
  if (!race) return null;
  const ghost = (Array.isArray(rides) ? rides : []).find((r) => r?.id === race.rideId) ?? null;
  const you = race.distanceM !== null && streams ? timeAt(movingTrack(streams), race.distanceM) : null;
  const copy = raceResultCopy(race, { units, you, ghost: canBeGhost(ghost) ? ghost : null,
    day: canBeGhost(ghost) ? raceDay(ghost.startedAt) : null });
  if (!copy) return null;
  const id = `race-result-${String(ride.id).replace(/\W/g, '')}`;
  const el = h('section', { class: 'card race-result', role: 'group', tabindex: '0', 'aria-labelledby': id,
    dataset: { metric: 'race' } },
  h('span', { class: 'race-result__ic', 'aria-hidden': 'true' }, icon('flag')),
  h('h2', { class: 'race-result__title', id }, t(copy.title.key, copy.title.params)),
  copy.sub && h('p', { class: 'race-result__sub' }, t(copy.sub.key, { units, ...copy.sub.params })));
  return { el, info: { metric: 'race', label: t('explain.race.title'), value: copy.value, unit: '', est: false } };
}

/**
 * "Race this ride" in the ride detail ⋯ menu: offered for a ride that can be a ghost (not a demo ride, with a
 * distance).
 * @param {object|null} ride
 */
export function canRaceRide(ride) {
  return canBeGhost(ride);
}

/**
 * "Race this ride": the next ride races this one (goals.race = { rideId, distanceM: null }); a toast says so.
 * @param {object} ctx
 * @param {object} ride
 */
export function raceThisRide(ctx, ride) {
  if (!canBeGhost(ride)) return;
  quiet(Promise.resolve(ctx.saveSettings?.({ goals: { race: { rideId: ride.id, distanceM: null } } }))
    .then(() => ctx.ui?.toast?.(t('race.set'))), 'saving goals.race');
}
