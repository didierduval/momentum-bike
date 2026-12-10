// "Add to a session" and "Take out of the session" (3.14; UX_SPEC §7.71, ARCHITECTURE §10 D57). A finished ride,
// workout or outdoor record joins a session done near it in time — or makes a new session with the activities on their
// own near it that the rider ticks — and comes out of it again. Every part's `combo` link is written again in one
// transaction (db.rides.updateAll, noted for sync like any edit), so Progress shows the result exactly as a session
// recorded in one go, offline too; a toast offers Undo, which writes the links back. The rows are in Progress's row
// menu and each activity page's ⋯ menu (core/combo.js sessionMenuRow says which); the views load this module when
// tapped. Browser module: nothing runs at import time.

import { t } from './strings.js';
import { fmtClock, fmtDuration } from '../core/format.js';
import { JOIN_NEAR_MS, COMBO_LIMITS, joinOptions, joinPlan, leavePlan, validatePartLink } from '../core/combo.js';
import { switchControl } from './controls.js';
import { recordName, workoutRowModel } from './views/history.js';
import { isRide } from '../core/activity.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const secOf = (r) => (isNum(r?.summary?.movingSec) && r.summary.movingSec > 0 ? r.summary.movingSec : 0);
const NAME_MAX = 40;

/** A record's icon in the sheet: the bike, or the one its Progress row shows. */
const iconOf = (r) => (isRide(r) ? 'bike' : workoutRowModel(r).icon ?? 'clock');

/** "21:00 · 1:00:00" — when it started and how long it lasted. */
const whenOf = (r) => `${fmtClock(r.startedAt)} · ${fmtDuration(secOf(r))}`;

/** The running session's run id, whose parts never move. */
const activeRun = (ctx) => (ctx.combo?.active ? ctx.combo.cursor?.id ?? null : null);

/**
 * Write the patches `plan(records)` decides on in one transaction, tell the app, and offer Undo.
 * @returns {Promise<object[]|null>} the records written, or null when nothing changed or it failed
 */
async function apply(ctx, plan, toastText, onDone) {
  let res;
  try {
    res = await ctx.db.rides.updateAll(plan);
  } catch (err) {
    console.warn('[sessions] not changed', err);
    ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
  if (!res?.after?.length) return null;
  const changed = (written) => {
    ctx.events?.emit?.('ride-updated', { ids: written.map((r) => r.id), all: true, count: written.length, reason: 'session' });
    try { onDone?.(written); } catch (err) { console.warn('[sessions] view', err); }
  };
  changed(res.after);
  const before = res.before.map((r) => [r.id, { combo: r.combo ?? null }]);
  ctx.ui?.toast?.(toastText, { action: { label: t('common.undo'), onClick: async () => {
    try {
      const back = await ctx.db.rides.updateAll(() => before);
      if (back?.after?.length) changed(back.after);
    } catch {
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    }
  } } });
  return res.after;
}

/**
 * Join `record` (and `ids`, records on their own) to the session `runId`, or make a new session named `name`.
 * @param {object} ctx
 * @param {{ record: object, runId?: string|null, ids?: string[], name?: string, onDone?: Function }} opts
 */
export function joinSession(ctx, { record, runId = null, ids = [], name = '', onDone = null }) {
  const all = [record.id, ...ids];
  return apply(ctx, (records) => joinPlan(records, { ids: all, runId, name }),
    t(runId ? 'join.added' : 'join.made', { name: name || t('combo.untitled') }), onDone);
}

/**
 * Take `record` out of its session (the other parts numbered again; one left is a plain activity again).
 * @param {object} ctx
 * @param {object} record
 * @param {{ onDone?: Function }} [opts]
 */
export function takeOutOfSession(ctx, record, { onDone = null } = {}) {
  const name = validatePartLink(record?.combo)?.name || t('combo.untitled');
  return apply(ctx, (records) => leavePlan(records, record.id), t('join.taken', { name }), onDone);
}

/**
 * The "Add to a session" sheet: the sessions done within 6 hours (a tap joins), then "New session with…" — the
 * activities on their own within 6 hours, each with a switch, a name (the first activity's, to change at will) and
 * Make the session. "Nothing else within 6 hours" when there is neither.
 * @param {object} ctx
 * @param {object} record
 * @param {{ onDone?: (written: object[]) => void }} [opts] onDone: the view shows the records as written
 * @returns {Promise<(() => void)|null>} close
 */
export async function openJoinSheet(ctx, record, { onDone = null } = {}) {
  let records;
  try {
    records = await ctx.db.rides.list();
  } catch {
    ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
  const self = records.find((r) => r?.id === record?.id) ?? record;
  const { runs, loose } = joinOptions(records, self, { activeRunId: activeRun(ctx) });
  const { h, icon } = ctx.dom;
  let close = () => {};
  const row = (ic, title, sub, extra, attrs = {}) => h(attrs.onClick ? 'button' : 'div', {
    class: ['list-row', !attrs.onClick && 'list-row--static'], ...(attrs.onClick ? { type: 'button' } : {}), ...attrs },
  icon(ic, 'list-row__ic'),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
    sub && h('span', { class: 'list-row__sub' }, sub)),
  extra);

  const sessions = runs.length > 0 && h('section', { class: 'join__part' },
    h('h3', { class: 'overline join__head' }, t('join.sessions')),
    h('div', { class: 'list' }, runs.map((run) => row('workout', run.name || t('combo.untitled'),
      t('combo.hist.meta', { clock: fmtClock(run.startedAt), time: fmtDuration(run.records.reduce((s, r) => s + secOf(r), 0)),
        n: run.count }),
      icon('plus', 'list-row__chev'), { dataset: { run: run.id }, onClick: () => {
        close();
        joinSession(ctx, { record: self, runId: run.id, name: run.name, onDone });
      } }))));

  let make = null;
  let fresh = null;
  if (loose.length) {
    const picked = new Set();
    let touched = false;
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), value: recordName(self),
      'aria-label': t('join.name'), autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false',
      onInput: () => { touched = true; } });
    const firstName = () => {
      const chosen = [self, ...loose.filter((r) => picked.has(r.id))].sort((a, b) => a.startedAt - b.startedAt);
      return recordName(chosen[0]);
    };
    const room = COMBO_LIMITS.parts - 1;
    const switches = [];
    const sync = () => {
      make.disabled = picked.size === 0;
      for (const { sw, id } of switches) sw.setDisabled(!picked.has(id) && picked.size >= room);
      if (!touched) input.value = firstName();
    };
    const rows = loose.map((r) => {
      const sw = switchControl({ label: recordName(r), onToggle: (on) => {
        if (on) picked.add(r.id);
        else picked.delete(r.id);
        sync();
      } });
      switches.push({ sw, id: r.id });
      return row(iconOf(r), recordName(r), whenOf(r), sw.el, { dataset: { id: r.id } });
    });
    make = h('button', { class: 'btn btn--primary btn--block join__make', type: 'button', disabled: true, onClick: () => {
      if (!picked.size) return;
      const name = input.value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || firstName();
      close();
      joinSession(ctx, { record: self, ids: [...picked], name, onDone });
    } }, t('join.make'));
    fresh = h('section', { class: 'join__part' },
      h('h3', { class: 'overline join__head' }, t('join.new')),
      h('p', { class: 'join__hint' }, t('join.newHint')),
      h('div', { class: 'list' },
        row('check', recordName(self), `${whenOf(self)} · ${t('join.this')}`, null, { dataset: { id: self.id, self: '1' } }),
        rows),
      h('label', { class: 'field join__name' }, h('span', { class: 'field__label' }, t('join.name')), input));
  }
  const body = [
    sessions,
    fresh,
    !sessions && !fresh && h('p', { class: 'sheet__lead join__none' }, t('join.none', { h: Math.round(JOIN_NEAR_MS / 3_600_000) })),
  ];
  close = ctx.dom.sheet(body, { title: t('join.title'), sub: `${recordName(self)} · ${whenOf(self)}`, cls: 'sheet--join',
    ...(make ? { actions: make } : {}) });
  return close;
}
