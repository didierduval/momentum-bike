// Running a session (2.4.2; UX_SPEC §7.47, §9.36, ARCHITECTURE §10 D45): ctx.combo, the session runner, and the
// session card. Start runs the parts in order: a bike part becomes the next ride's goal (ctx.setGoal) and the rider
// goes to Ride, where pedalling starts it as any ride; a strength part starts the player (ctx.train.start). Each part
// is saved by app.js as any ride or workout is — the same side effects, once — and gets `combo: { id, index, count,
// name }` just before (tag()). When it is saved ('ride-saved'), the cursor moves on and the rider lands on its summary,
// where the session card says "Next: Core 10" (or "Session done" with the totals); the card also shows on Ride
// home and the Workouts tab while a session runs, with Skip this part and End session. The cursor
// (js/train/run-cursor.js) is kept in kv 'activeCombo', so after a reload or a crash the card offers Continue / End
// session. The goal a bike part set is given back when the part ends, unless another goal was saved meanwhile (a plan's
// next goal): the newest wins, and 1.3's goal sync is untouched (only ctx.setGoal writes the goal). 2.16.0: an outdoor
// part opens #/outdoor with its sport picked ("Go outside"); the rider taps Start there and the GPS record it saves is
// the part (outdoor-run.js tags it). Browser module: nothing runs at import time; app.js creates the runner, views
// mount the card. 4.16.1: between two parts the summary's fixed button reads "Next: Core 10" and starts it
// (createDoneButton, one for the three summaries); the last Done goes back to where the session began (leaveSession).

import { t } from './strings.js';
import { fmtDuration, fmtInt } from '../core/format.js';
import { COMBO_KV, comboStatus, newCombo, partTag, putCombo, runDef, runTotals, sessionMenuRow } from '../core/combo.js';
import { beginPart, currentPart, partDone, restoreRun, skipPart, snapshotRun, startRun, stopRun } from '../train/run-cursor.js';
import { bikeRow, strengthRow, usualKnob } from './workouts-model.js';
import { bikeOn, helpers, itemName, planLookups } from './up-next.js';
import { styleOfWorkout } from '../core/exercises.js';
import { sportOf } from '../outdoor/geo.js';
import { SPORT_ICON } from './outdoor-format.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const FREE = Object.freeze({ type: 'free', value: null, zone: null });

/** The rider's sessions (kv 'library'.combos). */
export const combosOf = (ctx) => ctx?.library?.get?.()?.combos ?? [];

/** A session's status for the rider: its estimate and why it cannot start (js/core/combo.js comboStatus). */
export const statusOf = (ctx, combo) => comboStatus(combo, planLookups(ctx), { defaults: ctx?.settings?.strength ?? {} });

/**
 * 3.14 (D57, UX §7.71): the session row of a finished record's menu — "Add to a session…" for an activity on its own,
 * "Take out of the session" for a part of one — or null (a part of the session running now). js/ui/session-join.js
 * loads when it is tapped; `onDone(written)` lets the view show the records as written.
 * @param {object} ctx
 * @param {object} record
 * @param {{ onDone?: (written: object[]) => void }} [opts]
 * @returns {{ icon: string, label: string, run: () => void }|null}
 */
export function sessionMenuItem(ctx, record, { onDone = null } = {}) {
  const which = sessionMenuRow(record, ctx?.combo?.active ? ctx.combo.cursor?.id ?? null : null);
  if (!which) return null;
  const fail = (err) => {
    console.warn('[sessions] not loaded', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
  };
  const run = () => import('./session-join.js').then((m) => (which === 'add'
    ? m.openJoinSheet(ctx, record, { onDone }) : m.takeOutOfSession(ctx, record, { onDone }))).catch(fail);
  return { icon: 'workout', label: t(which === 'add' ? 'join.add' : 'join.out'), run };
}

/** "About 34 min · 2 parts", or why it cannot start ("Needs the bike"). */
export function comboSub(ctx, combo) {
  const s = statusOf(ctx, combo);
  if (s.why === 'needsBike') return t('combo.needsBike');
  if (s.why === 'gone') return t('combo.gone');
  if (!s.count) return t('combo.empty');
  return t('combo.sub', { time: estimateText(s.sec), n: s.count });
}

/** "About 34 min" / "About 1 h 08 min". */
export function estimateText(sec) {
  const min = Math.max(1, Math.round((Number(sec) || 0) / 60));
  return min < 60 ? t('combo.about.min', { n: min })
    : t('combo.about.h', { h: Math.floor(min / 60), m: String(min % 60).padStart(2, '0') });
}

/** A part's name: "Ride 30 min", "Core 10", a bike workout's name. */
export const partName = (part) => itemName(part?.item ? { ...part.item, workout: part.workout ?? null } : part);

/** The kind of a live part for the rider (2.16.0): 'strength', 'stretch', 'mobility', 'yoga', 'pilates', 'bike' or 'outdoor'. */
export function partKind(live) {
  if (live?.kind === 'strength') return live.workout ? styleOfWorkout(live.workout) : 'strength';
  return live?.kind === 'outdoor' ? 'outdoor' : live?.kind === 'bike' ? 'bike' : 'strength';
}

/** A part's icon (2.16.0): a dumbbell, a stretching figure for stretches, mobility, yoga and Pilates, the bike, or the sport. */
export function partIcon(live) {
  const kind = partKind(live);
  if (kind === 'outdoor') return SPORT_ICON[sportOf(live?.part?.sport ?? live?.sport ?? live?.item?.sport)];
  if (kind === 'bike') return 'bike';
  return kind === 'strength' ? 'dumbbell' : 'stretch';
}

/** A part's line: "Strength · about 10 min · 6 exercises" / "Yoga · about 15 min" / "Bike · 30 min" / "Outside · 30 min". */
export function partMeta(ctx, live) {
  if (!live || live.blocked) return t(live?.blocked === 'needsBike' ? 'combo.needsBike' : 'combo.gone');
  if (live.kind === 'outdoor') return t('combo.kind.outdoor', { meta: t('combo.min', { n: Math.round(live.sec / 60) }) });
  if (live.kind === 'strength') {
    const row = strengthRow(live.workout, { defaults: ctx.settings?.strength,
      equipment: ctx.library?.get?.()?.equipment ?? null });
    return t(`combo.kind.${partKind(live)}`, { meta: row ? text(row.meta) : '' });
  }
  if (live.part.type === 'bike') {   // 2.18.0: "Bike · 45 min · knob 8" (the Workouts line says "bike" itself)
    const row = bikeRow(live.workout, usualKnob(ctx.settings));
    return t('combo.kind.bike', { meta: row ? t('combo.bikeMeta', row.meta?.params ?? {}) : '' });
  }
  return t('combo.kind.bike', { meta: t('combo.min', { n: Math.round(live.sec / 60) }) });
}

/**
 * New session: an empty session named "My session" (made unique), first in the list, and its page opened.
 * @param {object} ctx
 * @returns {Promise<string|null>} its id
 */
export async function createCombo(ctx) {
  let id = null;
  let full = false;
  try {
    await ctx.library.update((lib) => {
      const list = lib.combos ?? [];
      const c = newCombo({ now: Date.now(), name: t('combo.untitled'), taken: list.map((x) => x.id),
        names: list.map((x) => x.name) });
      const r = putCombo(list, c);
      full = !r.saved;
      if (r.saved) {
        lib.combos = r.list;
        id = c.id;
      }
    });
  } catch (err) {
    console.warn('[sessions] not created', err);
    ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
    return null;
  }
  if (full) {
    ctx.ui?.toast?.(t('combo.full'), { kind: 'warn' });
    return null;
  }
  if (id) ctx.router?.go?.(`#/combo/${encodeURIComponent(id)}`);
  return id;
}

// ---- the runner (ctx.combo) ---------------------------------------------------------------------------------------

/**
 * @param {object} ctx app context (db, events, settings, setGoal, train, router, activity, ui)
 * @param {{ now?: () => number }} [deps]
 */
export function createComboRunner(ctx, { now = Date.now } = {}) {
  let cursor = null;       // the run cursor, or null; phase 'done' kept in memory until "Session done" was seen
  let restored = false;    // read back from kv after a reload or a crash: the card says Continue
  let armedGoal = null;    // the goal a bike part set (settings.goals.ride as saved), to give back
  let settingGoal = false;
  let chain = Promise.resolve();
  const emit = () => ctx.events?.emit?.('combo', { cursor });
  const toast = (...a) => (ctx.ui?.toast ?? ctx.dom?.toast)?.(...a);
  const busy = () => {
    try { return typeof ctx.activity === 'function' && ctx.activity() !== null; } catch { return false; }
  };

  const persist = () => {
    const snap = cursor && cursor.phase !== 'done' ? snapshotRun(cursor, now()) : null;
    chain = chain.then(() => (snap ? ctx.db?.kv?.set?.(COMBO_KV, snap) : ctx.db?.kv?.delete?.(COMBO_KV)))
      .catch((err) => console.warn('[sessions] cursor not saved', err));
    return chain;
  };

  /** Give the goal a bike part set back, unless another goal was saved since (newest wins) or a ride runs. */
  const giveBack = () => {
    if (!armedGoal) return;
    const set = armedGoal;
    armedGoal = null;
    if (ctx.activity?.() === 'ride' || !same(ctx.settings?.goals?.ride, set)) return;
    settingGoal = true;
    try {
      ctx.setGoal?.(isObj(cursor?.idleGoal) ? cursor.idleGoal : { ...FREE });
    } catch (err) {
      console.warn('[sessions] goal not given back', err);
    } finally {
      settingGoal = false;
    }
  };

  const update = (next) => {
    cursor = next;
    if (cursor?.phase === 'done') giveBack();
    persist();
    emit();
  };

  /** Begin the part the cursor is on: a strength part opens the player, a bike part arms the next ride, an outdoor
   * part (2.16.0) opens #/outdoor, where its sport is picked and the rider taps Start. 3.14 (D56): `at`, when the part
   * began — the ride that pedalling asked about began at its first pedalling second, before this call. 4.16.1:
   * `fromSummary`, the part takes the place of the summary it is started from (app.js go()), so Back and the last Done
   * never meet an earlier part's summary. */
  function startPart({ at, fromSummary = false } = {}) {
    const nav = fromSummary ? { replace: true, fromSummary: true } : undefined;
    const part = currentPart(cursor);
    if (!part || !['ready', 'transition', 'part'].includes(cursor.phase)) return false;
    if (busy()) {
      toast(t('wt.busy'), { kind: 'warn' });
      return false;
    }
    const from = Number.isFinite(at) && at <= now() ? at : now();
    const before = cursor;
    const begun = cursor.phase === 'part' ? { ...cursor, partAt: from } : beginPart(cursor, { now: from });
    if (part.kind === 'strength') {
      cursor = begun;   // before the player starts: its record is this part's
      const ok = ctx.train?.start?.({ workout: part.workout, from: '#/workouts' }, { nav }) === true;
      if (!ok) {
        cursor = before;
        toast(t('err.generic'), { kind: 'warn' });
        return false;
      }
    } else if (part.kind === 'outdoor') {
      cursor = begun;   // the GPS record the rider starts from here on is this part's
      ctx.router?.go?.('#/outdoor', nav);
    } else {
      if (!bikeOn(ctx)) {
        toast(t('combo.needsBike'), { kind: 'warn' });
        return false;
      }
      settingGoal = true;
      try {
        ctx.setGoal?.(part.goal);
      } finally {
        settingGoal = false;
      }
      armedGoal = ctx.settings?.goals?.ride ?? part.goal;
      cursor = begun;
      ctx.router?.go?.('#/ride', nav);
    }
    restored = false;
    persist();
    emit();
    return true;
  }

  const runner = {
    get cursor() { return cursor; },
    get restored() { return restored; },
    /** A session runs (a part, or between parts). */
    get active() { return !!cursor && cursor.phase !== 'done'; },

    /** 2.16.0: the outdoor part being done now ({ sport, sec, n, count, name }), else null: #/outdoor picks its sport,
     * shows its card on the start page and says when its time is reached. */
    get outdoorPart() {
      const part = cursor?.phase === 'part' ? currentPart(cursor) : null;
      return part?.kind === 'outdoor' ? { sport: sportOf(part.sport), sec: part.sec, n: cursor.index + 1,
        count: cursor.count, name: part.name ?? '', ...(part.item?.wid ? { wid: part.item.wid } : {}) } : null;   // 3.1
    },

    /** Read kv 'activeCombo' back (boot, before crash recovery: a recovered part is still tagged). */
    async load() {
      let snap = null;
      try {
        snap = await ctx.db?.kv?.get?.(COMBO_KV, null);
      } catch {
        return;
      }
      const c = restoreRun(snap);
      if (!c || c.phase === 'done') {
        if (snap) ctx.db?.kv?.delete?.(COMBO_KV)?.catch?.(() => {});
        return;
      }
      cursor = c;
      restored = true;
      if (c.phase === 'part' && c.def.parts[c.index]?.kind === 'bike') armedGoal = ctx.settings?.goals?.ride ?? null;
      emit();
    },

    /**
     * Start a session (its page's Start): refused while another activity runs or when it cannot start.
     * @param {object} combo a session of kv 'library'.combos
     * @param {{ at?: number }} [opts] 3.14: when it began (the first pedalling second of the ride asked about)
     */
    start(combo, { at } = {}) {
      if (busy() || runner.active) {
        toast(t(runner.active ? 'combo.running' : 'wt.busy'), { kind: 'warn' });
        return false;
      }
      const def = runDef(combo, planLookups(ctx), { defaults: ctx.settings?.strength ?? {} });
      if (!def) return false;
      def.parts.forEach((p) => { p.name = partName(p); });
      const from = Number.isFinite(at) && at <= now() ? at : now();
      cursor = startRun(def, { now: from, idleGoal: ctx.settings?.goals?.ride ?? null });
      armedGoal = null;
      const began = ctx.router?.place?.() ?? null;   // 4.16.1: before the first part opens its page
      if (!startPart({ at: from })) {
        cursor = null;
        persist();
        emit();
        return false;
      }
      keepPlace(cursor.id, began);
      return true;
    },

    /** Start (or start again) the part the cursor is on. */
    startPart,

    /** Skip the part the cursor is on ("Part skipped"). */
    skip() {
      if (!runner.active) return;
      if (cursor.def.parts[cursor.index]?.kind === 'bike') giveBack();
      update(skipPart(cursor));
      toast(t('combo.skipped'));
    },

    /** End the session where it is (confirmed by the card): the parts saved stay. */
    end() {
      if (!runner.active) return;
      giveBack();
      cursor = stopRun(cursor);
      cursor = null;
      restored = false;
      persist();
      emit();
      toast(t('combo.ended'));
    },

    /** "Session done" was seen (its card unmounted): the cursor goes. */
    dismiss() {
      if (cursor?.phase !== 'done') return;
      cursor = null;
      emit();
    },

    /**
     * app.js, just before a ride or workout is stored: the `combo` link when it is the running part.
     * @param {object} record
     */
    tag(record) {
      const link = partTag(cursor, record);
      if (link && isObj(record)) record.combo = link;
      return link;
    },
  };

  ctx.events?.on?.('ride-saved', (p) => {
    const r = p?.ride;
    if (!runner.active || cursor.phase !== 'part' || r?.combo?.id !== cursor.id || r.combo.index !== cursor.index) return;
    if (cursor.def.parts[cursor.index]?.kind === 'bike') giveBack();
    update(partDone(cursor, { recordId: r.id, status: 'done' }));
  });
  // a goal saved by someone else while a bike part is armed (a plan's next goal): it is the one to give back
  ctx.events?.on?.('settings', ({ patch } = {}) => {
    if (settingGoal || !runner.active || !patch?.goals?.ride || !armedGoal) return;
    if (same(ctx.settings?.goals?.ride, armedGoal)) return;
    armedGoal = null;
    cursor = { ...cursor, idleGoal: ctx.settings.goals.ride, idleGoalAt: now() };
    persist();
  });
  return runner;
}

// ---- the summaries of a session's parts (4.16.1) -----------------------------------------------------------------------

// Where the session began, for the last Done: { id, hash, depth } in sessionStorage, which lives as long as the page's
// history does (a reload keeps both, a new start of the app has neither).
const PLACE_KEY = 'momentum.sessionFrom';

function keepPlace(id, at) {
  try {
    if (at) globalThis.sessionStorage?.setItem(PLACE_KEY, JSON.stringify({ ...at, id }));
    else globalThis.sessionStorage?.removeItem(PLACE_KEY);
  } catch { /* no storage: Done goes where it went before */ }
}

/** The part a summary's session waits for (its live part), or null: no session, another one's record, or it is over. */
export function nextPartOf(ctx, record) {
  const c = ctx?.combo?.cursor ?? null;
  return c?.phase === 'transition' && !!c.id && record?.combo?.id === c.id ? currentPart(c) : null;
}

/**
 * Done (and ✕) on a part's summary once its session is over: back to the page the session began on, over everything
 * since. False: not such a summary — the view leaves as it does after any activity.
 * @param {object} ctx
 * @param {object|null} record
 * @returns {boolean}
 */
export function leaveSession(ctx, record) {
  const id = record?.combo?.id;
  if (!id || typeof ctx?.router?.backTo !== 'function' || (ctx.combo?.active && ctx.combo.cursor?.id === id)) return false;
  let at = null;
  try {
    at = JSON.parse(globalThis.sessionStorage?.getItem(PLACE_KEY) ?? 'null');
  } catch { /* no storage */ }
  if (at?.id !== id || typeof at.hash !== 'string') return false;
  ctx.router.backTo(at);
  return true;
}

/**
 * The fixed button of a ride's, a workout's or an outdoor summary: Done — and while the record's session waits for its
 * next part "Next: Core 10", which starts it. It follows the session (Skip this part, End session) in place.
 * @param {object} ctx
 * @param {{ record: object|null, onDone: () => void, onNext?: () => void }} opts onNext: just before the part starts
 * @returns {{ el: Element, destroy: () => void }}
 */
export function createDoneButton(ctx, { record, onDone, onNext = null }) {
  const { h, icon } = helpers(ctx);
  let started = false;   // the next part is opening: a second quick tap does nothing, the words stay
  const el = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'sum-done' }, onClick: () => {
    if (started) return;
    if (!nextPartOf(ctx, record)) {
      onDone();
      return;
    }
    onNext?.();
    started = true;   // before the runner tells everyone
    started = ctx.combo.startPart({ fromSummary: true }) === true;
  } });
  const render = () => {
    if (started) return;
    const part = nextPartOf(ctx, record);
    el.replaceChildren(...(part ? [icon('play', 'ic--fill'), h('span', { class: 'btn__two' },
      t('combo.nextBtn', { name: part.name ?? '' }))] : [t('common.done')]));
  };
  render();
  const off = ctx?.events?.on?.('combo', render);
  return { el, destroy: () => off?.() };
}

// ---- the session card ------------------------------------------------------------------------------------------------

/**
 * The session card: what the running session needs next. `where`: 'summary' (a just-saved part's summary: shown
 * when that record belongs to the run), 'home' (Ride home), 'workouts' (the Workouts tab) or 'outdoor' (2.16.0, the
 * start page of #/outdoor: no "Go outside" there, its own Start is the next step).
 * @param {object} ctx
 * @param {{ where: 'summary'|'home'|'workouts'|'outdoor', record?: object|null }} opts
 * @returns {{ el: Element, destroy: () => void }}
 */
export function createComboCard(ctx, { where, record = null }) {
  const { h, icon } = helpers(ctx);
  const el = h('div', { class: 'combo-slot', dataset: { where } });
  const st = { alive: true, showedDone: false, totals: null, offs: [] };
  const runner = () => ctx.combo ?? null;

  const mine = (c) => (where === 'summary' ? !!c && record?.combo?.id === c.id : !!c);

  const button = (fk, label, onClick, cls = '') => h('button', { class: ['btn', 'btn--sm', cls], type: 'button',
    dataset: { fk: `combo-${fk}-${where}` }, onClick }, label);

  const endSession = async () => {
    const ok = await (ctx.dom?.confirm ?? (() => Promise.resolve(true)))({ title: t('combo.end.title'),
      body: t('combo.end.body'), okText: t('combo.end.ok'), cancelText: t('common.cancel'), danger: true });
    if (ok) runner()?.end();
  };

  // 3.4 (UX §7.63): the finished session's Share — what you did, or the session itself
  const shareRun = async (c) => {
    try {
      const list = await ctx.db?.rides?.list?.();
      const records = (Array.isArray(list) ? list : []).filter((r) => r?.combo?.id === c.id)
        .sort((a, b) => ((a.combo.index ?? 0) - (b.combo.index ?? 0)) || (a.startedAt - b.startedAt));
      if (!records.length || !st.alive) return;
      const m = await import('./share.js');
      m.openSessionShareMenu(ctx, records);
    } catch (err) {
      console.warn('[session] share failed', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    }
  };

  const build = (c) => {
    const name = c.def?.name || t('combo.untitled');
    if (c.phase === 'done') {
      st.showedDone = true;
      const tot = st.totals;
      const lines = [t('combo.done.parts', { n: c.results.filter((r) => r.status === 'done').length, count: c.count })];
      if (tot && tot.parts) {
        lines.push([fmtDuration(tot.sec), tot.kcal > 0 ? `${fmtInt(tot.kcal)} ${t('unit.kcal')}` : '']
          .filter(Boolean).join(' · '));
      }
      return h('section', { class: 'card coach combo-card', dataset: { phase: 'done' }, 'aria-labelledby': `combo-${where}-t` },
        h('span', { class: 'coach__ic', 'aria-hidden': 'true' }, icon('check')),
        h('div', { class: 'coach__text' },
          h('h2', { class: 'overline', id: `combo-${where}-t` }, t('combo.done.title')),
          h('p', { class: 'coach__pick' }, name),
          lines.map((line) => h('p', { class: 'coach__why' }, line))),
        c.results.some((r) => r.status === 'done') && h('div', { class: 'coach__actions' },
          button('share', t('share.action'), () => shareRun(c), 'btn--primary')));
    }
    const part = currentPart(c);
    const n = c.index + 1;
    let over = t('combo.part', { n, count: c.count });
    let title = part?.name ?? '';
    let why = '';
    let primary = null;
    if (c.phase === 'transition') {
      over = t('combo.partDone', { n: c.index, count: c.count });
      title = t('combo.next', { name: part?.name ?? '' });
      // 4.16.1: on a summary the fixed button below starts it (createDoneButton)
      if (where !== 'summary') primary = button('start', t(part?.kind === 'bike' ? 'combo.start.bike' : part?.kind === 'outdoor'
        ? 'combo.start.outdoor' : 'combo.start.strength'), () => runner()?.startPart(), 'btn--primary');
    } else if (part?.kind === 'bike') {
      why = t('combo.pedal');
      if (where !== 'home') primary = button('go', t('combo.toBike'), () => runner()?.startPart(), 'btn--primary');
    } else if (part?.kind === 'outdoor') {   // 2.16.0
      why = t('combo.outside');
      if (where !== 'outdoor') primary = button('go', t('combo.start.outdoor'), () => runner()?.startPart(), 'btn--primary');
    } else {
      why = t('combo.notDone');
      primary = button('continue', t('combo.continue'), () => runner()?.startPart(), 'btn--primary');
    }
    if (runner()?.restored && c.phase !== 'transition') {
      why = t('combo.stopped', { n, count: c.count });
      if (!primary) primary = button('continue', t('combo.continue'), () => runner()?.startPart(), 'btn--primary');
    }
    const after = c.def?.parts?.[c.index + 1];
    return h('section', { class: 'card coach combo-card', dataset: { phase: c.phase }, 'aria-labelledby': `combo-${where}-t` },
      h('span', { class: 'coach__ic', 'aria-hidden': 'true' }, icon(partIcon(part))),
      h('div', { class: 'coach__text' },
        h('h2', { class: 'overline', id: `combo-${where}-t` }, `${t('combo.title')} · ${name}`),
        h('p', { class: 'combo-card__over' }, over),
        h('p', { class: 'coach__pick' }, title),
        why && h('p', { class: 'coach__why' }, why),
        c.phase === 'part' && after && h('p', { class: 'coach__why' }, t('combo.then', { name: after.name ?? '' }))),
      h('div', { class: 'coach__actions' }, primary,
        button('skip', t('combo.skip'), () => runner()?.skip(), 'btn--ghost'),
        button('end', t('combo.end'), endSession, 'btn--ghost')));
  };

  const loadTotals = async (c) => {
    try {
      const list = await ctx.db?.rides?.list?.();
      if (!st.alive || runner()?.cursor !== c) return;
      st.totals = runTotals(Array.isArray(list) ? list : [], c.id);
      render();
    } catch { /* no totals */ }
  };

  function render() {
    if (!st.alive) return;
    const c = runner()?.cursor ?? null;
    // 4.17.1: the outdoor page is left in the moment the last part is saved: "Session done" waits for the summary.
    // A last part skipped there has no summary: the card shows at once
    const leaving = where === 'outdoor' && c?.phase === 'done' && c.results.at(-1)?.status === 'done';
    const show = mine(c) && (c.phase !== 'part' || where !== 'summary') && !leaving;
    if (show && c.phase === 'done' && !st.totals) loadTotals(c);
    el.replaceChildren(...(show ? [build(c)] : []));
  }

  if (typeof ctx.events?.on === 'function') st.offs.push(ctx.events.on('combo', () => {
    st.totals = null;
    render();
  }));
  render();
  return {
    el,
    destroy() {
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
      if (st.showedDone) runner()?.dismiss();
    },
  };
}
