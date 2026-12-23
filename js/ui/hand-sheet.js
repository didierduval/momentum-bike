// 4.19.0 (ARCHITECTURE §10 D84, UX §7.92): the sheet of an activity added by hand — what it was (seven sports), how
// long (minutes) and when it started — for a new entry and for one that is being changed, and what stores it: a new
// record with Undo, a changed one with Undo. Deleting stays the opener's (its confirm, its Undo). The rules of the
// record are js/core/hand.js, its words js/ui/hand-words.js. The page under the sheet follows by the events every
// record sends ('ride-saved', 'ride-updated', 'ride-deleted'): nothing else is called by hand, there is no summary
// page, no celebration and no "keep it safe" question.

import { HAND_SPORTS } from '../core/activity.js';
import { HAND, handDayGiven, handFields, handFirstDay, handPatch, handProblem, handRecord, handStart, handUndo, lastHand } from '../core/hand.js';
import { fieldError, numStepper, uid } from './controls.js';
import { h, icon } from './dom.js';
import { HAND_ICON, handChipWord, handIcon, handWord } from './hand-words.js';
import { t } from './strings.js';
import { whenField } from './tracker-parts.js';
import { clockValue, isoDay, rangeGuard } from './weight-sheets.js';

/** A failed save says so with the app's usual words; nothing is left half done (each write is one transaction). */
function failed(ctx, err) {
  console.error('[hand] not saved', err);
  ctx.ui.toast(t('err.generic'), { kind: 'error' });
}

/** The page of record `id` is the one shown. */
function onPageOf(ctx, id) {
  const at = ctx.router?.current;
  return at?.route === 'detail' && at.id === id;
}

/**
 * Store a new entry and say so ("Football added"), with Undo, which deletes it again.
 * @param {object} ctx
 * @param {{ sport: string, minutes: number, at: number }} fields
 * @returns {Promise<object|null>} the record as stored, null when it failed (said in a toast)
 */
export async function addHand(ctx, fields) {
  let record = null;
  try {
    record = handRecord(fields, { now: Date.now(), records: await ctx.db.rides.list() });
    if (!record) throw new TypeError('hand: not an entry');
    await ctx.db.rides.put(record, null);
  } catch (err) {
    failed(ctx, err);
    return null;
  }
  ctx.events?.emit('ride-saved', { id: record.id, ride: record, kind: record.kind });
  ctx.ui.toast(t('hand.added', { name: handWord(record) }), { icon: handIcon(record), action: { label: t('common.undo'), onClick: async () => {
    try {
      const gone = await ctx.db.rides.delete(record.id);
      ctx.events?.emit('ride-deleted', { id: record.id, ride: gone?.ride ?? record });
      if (onPageOf(ctx, record.id)) ctx.router.go('#/history', { replace: true });   // its page has nothing left to show
    } catch (err) {
      failed(ctx, err);
    }
  } } });
  return record;
}

/**
 * Rewrite a stored entry — its sport, its start, its end and its two times, nothing else — and say so, with Undo,
 * which writes those back as they were (a name or a note given in between stays).
 * @param {object} ctx
 * @param {object} entry the entry as the opener has it (its id is what counts: the stored copy is the one rewritten)
 * @param {{ sport: string, minutes: number, at: number }} fields
 * @returns {Promise<object|null>} the record as stored, null when it failed (said in a toast)
 */
export async function changeHand(ctx, entry, fields) {
  const write = async (patchOf) => {
    const res = await ctx.db.rides.updateAll((all) => {
      const stored = all.find((r) => r.id === entry.id);
      const patch = stored ? patchOf(stored) : null;
      return patch ? [[entry.id, patch]] : [];
    });
    if (!res.after.length) throw new Error('hand: the entry is gone');
    ctx.events?.emit('ride-updated', { id: entry.id, ride: res.after[0], reason: 'hand' });
    return res;
  };
  try {
    const { before, after } = await write((stored) => handPatch(stored, fields));
    ctx.ui.toast(t('hand.changed'), { icon: 'check', action: { label: t('common.undo'),
      onClick: () => write((stored) => handUndo(stored, before[0])).catch((err) => failed(ctx, err)) } });
    return after[0];
  } catch (err) {
    failed(ctx, err);
    return null;
  }
}

/**
 * Open the sheet. A new entry starts as the newest entry by hand was (sport and minutes); the very first time no
 * sport is pressed and Save asks for one. Without a day its start is now less the minutes shown and follows the
 * minutes until the day or the time is touched; for a day of the calendar it is that day at the same time of day. An
 * entry that is being changed shows what it holds, and Delete beside Save.
 * @param {object} ctx
 * @param {{ entry?: object|null, day?: number|null, records?: object[]|null, now?: number, openSheet?: Function,
 *   remove?: ((entry: object) => unknown)|null }} [o] entry: the one to change; day: a moment of the calendar day a new
 *   one is for; records: what the store holds, when the opener has it at hand (else it is read); openSheet: the
 *   opener's (a view closes its sheets when it goes), else ctx.ui.sheet; remove: the opener's delete, behind Delete
 * @returns {Promise<(reason?: string) => void>} close
 */
export async function openHandSheet(ctx, { entry = null, day = null, records = null, now = Date.now(), openSheet = ctx.ui.sheet,
  remove = null } = {}) {
  const old = entry ? handFields(entry) : null;
  let last = null;
  if (!old) {
    try {
      last = lastHand(records ?? await ctx.db.rides.list());
    } catch {
      last = null;   // the list cannot be read: the sheet opens as the first time
    }
  }
  let sport = old?.sport ?? last?.sport ?? null;
  const minutes = old?.minutes ?? last?.minutes ?? HAND.start;
  const fixed = Boolean(old) || handDayGiven({ now, day });   // the minutes never move this start
  let touched = false;
  let busy = false;
  let close = null;
  const guard = rangeGuard();
  const err = fieldError();
  // the sheet's message line: once it says something it is brought into view (while changing, with Delete under
  // Save, the sheet may scroll)
  const tell = (key, params = null) => {
    err.show(key, params);
    if (key) err.el.scrollIntoView?.({ block: 'nearest' });
  };
  // a sport, the day or the time takes the message away: with it goes what Save held back for a typed number past
  // the limits (the limit stands in the field by then), or the next Save would do nothing, without a word
  const say = (key) => {
    if (!key) guard.watch('minutes')(null);
    tell(key, key ? { n: HAND.backDays } : null);
  };

  const ids = { what: uid('hand-what'), long: uid('hand-long') };
  const chips = HAND_SPORTS.map((s) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(s === sport),
    dataset: { fk: `hand-${s}` }, onClick: () => {
      sport = s;
      chips.forEach((b, i) => b.setAttribute('aria-pressed', String(HAND_SPORTS[i] === s)));
      say(null);
    } }, icon(HAND_ICON[s]), h('span', { class: 'hand-chips__word' }, handChipWord(s))));

  const when = whenField({ at: old?.at ?? handStart({ now, minutes, day }), now });
  const dayEl = when.el.querySelector('input[type="date"]');
  const timeEl = when.el.querySelector('input[type="time"]');
  // the picker offers the days an entry may lie on (a typed day is checked by Save); an older entry keeps its own
  dayEl?.setAttribute('min', isoDay(Math.min(handFirstDay(now), old?.at ?? Infinity)));
  for (const el of [dayEl, timeEl]) {
    for (const type of ['input', 'change']) el?.addEventListener(type, () => { touched = true; say(null); });
  }
  const stepper = numStepper({ value: minutes, min: HAND.min, max: HAND.max, step: HAND.step, unit: t('unit.min'),
    labelledBy: ids.long, describedBy: err.el.id,
    onChange: (v) => {
      if (fixed || touched || !dayEl || !timeEl) return;
      const at = handStart({ now: Date.now(), minutes: v });
      dayEl.value = isoDay(at);
      timeEl.value = clockValue(at);
    },
    onMessage: (key, params) => {
      guard.watch('minutes')(key);
      tell(key, params);
    } });

  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'hand-save' }, onClick: async () => {
    if (busy) return;
    stepper.commit();
    if (guard.stop()) return;   // a typed number past the limits was set to the limit: this Save only shows it
    const fields = { sport, minutes: stepper.value, at: when.value() };
    const problem = handProblem(fields, { now: Date.now(), own: old?.at ?? null });
    if (problem) return say(problem);
    busy = true;
    const done = old ? await changeHand(ctx, entry, fields) : await addHand(ctx, fields);
    busy = false;
    if (done) close?.();
  } }, icon('check'), t('common.save'));
  const del = old && typeof remove === 'function' ? h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'hand-delete' },
    onClick: () => { if (!busy) remove(entry); } }, icon('trash'), t('wgt.sheet.delete')) : null;
  // deleted (its Delete was confirmed, or it went elsewhere): there is nothing left to change
  const offDeleted = old ? ctx.events?.on?.('ride-deleted', (e) => { if (e?.id === entry.id) close?.(); }) : null;

  const content = h('div', { class: old ? 'hand-sheet hand-sheet--edit' : 'hand-sheet' },
    h('p', { class: 'hand-sheet__lead' }, t('hand.sub')),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.what }, t('hand.what')),
      h('div', { class: 'hand-chips', role: 'group', 'aria-labelledby': ids.what }, chips)),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.long }, t('hand.long')), stepper.el),
    when.el, err.el);
  // the focus goes to the sport that is pressed, else to the first: never to a field, which would raise the keyboard
  close = openSheet(content, { title: t(old ? 'hand.edit' : 'hand.add'), actions: [save, del].filter(Boolean),
    initialFocus: chips[HAND_SPORTS.indexOf(sport)] ?? chips[0], onClose: () => {
      offDeleted?.();
      stepper.destroy();
    } });
  return close;
}
