// 4.17.0 "Nothing you are making gets lost": what the app's bigger forms share. A form with changes is kept in this tab
// (sessionStorage, as the strength editor's drafts in views/edit.js) when the page goes away or the app closes the form,
// and offered again the next time it opens; while one is open, "A new version is ready: Reload" waits (js/app.js). And
// openForm(): a sheet the rider closes with changes asks "Discard your changes?" first.

import { confirm, sheet } from './dom.js';
import { t } from './strings.js';
import { usedIn } from '../core/my-plans.js';

export const FORM_STORE_KEY = 'momentum.formDrafts';
const STORE_V = 1;
/** A kept form comes back for this long (as a draft of the strength editor). */
const KEEP_MS = 6 * 3600 * 1000;
/** Forms kept at once, the newest. */
const KEEP_MAX = 4;
/** Reasons of a sheet's close that are the rider's, not the app's. */
const RIDER_CLOSE = new Set(['back', 'escape', 'scrim', 'drag']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** This tab's sessionStorage, or null (blocked: nothing is kept). */
function tabStore() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** The kept forms, without the old ones and the damaged ones. */
function readStore(store, now) {
  let raw = null;
  try { raw = JSON.parse(store?.getItem(FORM_STORE_KEY) ?? 'null'); } catch { /* none */ }
  return Object.fromEntries(Object.entries(isObj(raw) ? raw : {}).filter(([, e]) => isObj(e) && e.v === STORE_V
    && isObj(e.form) && now - e.at < KEEP_MS && e.at <= now + 60_000));
}

/**
 * Keep a form's changes in this tab, or forget them (`form` null). Never throws.
 * @param {string} key which form @param {object|null} form plain data @param {{ store?: Storage|null, now?: number }} [o]
 */
export function keepForm(key, form, { store = tabStore(), now = Date.now() } = {}) {
  try {
    const all = readStore(store, now);
    if (!form && !Object.hasOwn(all, key)) return;
    if (form) all[key] = { v: STORE_V, at: now, form };
    else delete all[key];
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_MAX);
    if (keep.length) store?.setItem(FORM_STORE_KEY, JSON.stringify(Object.fromEntries(keep)));
    else store?.removeItem(FORM_STORE_KEY);
  } catch { /* blocked or full */ }
}

/** The changes this tab keeps for a form, or null. @param {string} key @param {{ store?: Storage|null, now?: number }} [o] */
export function keptForm(key, { store = tabStore(), now = Date.now() } = {}) {
  try {
    return readStore(store, now)[key]?.form ?? null;
  } catch {
    return null;
  }
}

/**
 * "Used in: Morning, My week" for the question before a workout is deleted, or undefined when nothing uses it.
 * @param {object} ctx app context @param {'strength'|'bike'|'outdoor'} type @param {string} id
 */
export function usedInText(ctx, type, id) {
  const names = usedIn(ctx.library?.get?.(), type, id).map((x) => x.name || t(`${x.kind}.untitled`));
  if (!names.length) return undefined;
  return t('common.usedIn', { names: names.length > 3 ? `${names.slice(0, 3).join(', ')} …` : names.join(', ') });
}

// ---- the open forms ----------------------------------------------------------------------------------------------

const forms = new Set();
let onFree = null;

/** Whether a form with changes is open. */
export const formsUnsaved = () => [...forms].some((f) => Boolean(f.changes()));

/** Called when a form closes (js/app.js: an update that waited is offered then). @param {() => void} fn */
export const whenFormsClose = (fn) => { onFree = fn; };

/**
 * Watch an open form.
 * @param {() => object|null|undefined} changes its changes as plain data; null without any; undefined while no form is
 *   on screen (a list is)
 * @param {string|null} [key] kept in this tab under this name; null: not kept
 * @returns {{ drop(): void, end(forget?: boolean): void }} drop: what is kept goes (saved or discarded), the form stays
 *   watched; end: the form closes, its changes are kept unless `forget`
 */
export function guardForm(changes, key = null) {
  const form = { changes };
  const keep = () => {
    const now = key ? changes() : undefined;
    if (now !== undefined) keepForm(key, now);
  };
  const hidden = () => { if (globalThis.document?.visibilityState === 'hidden') keep(); };
  forms.add(form);
  globalThis.addEventListener?.('pagehide', keep);
  globalThis.document?.addEventListener?.('visibilitychange', hidden);   // the phone may end the page without another word
  const drop = () => { if (key) keepForm(key, null); };
  return {
    drop,
    end(forget = false) {
      if (forget) drop();
      else keep();
      forms.delete(form);
      globalThis.removeEventListener?.('pagehide', keep);
      globalThis.document?.removeEventListener?.('visibilitychange', hidden);
      onFree?.();
    },
  };
}

/**
 * A form's sheet that asks before it throws changes away: Back, Esc, a swipe or a tap outside with changes shows "Discard
 * your changes?"; Keep editing opens it again as it was (the same content, so nothing in it is lost).
 * @param {object} ctx app context
 * @param {Node} content the form
 * @param {object} opts dom.js sheet()'s; onClose also runs before the question
 * @param {{ changes: () => object|null, key?: string|null, onShow?: () => void }} o onShow: after each opening
 * @returns {(reason?: string) => void} close, without a question (saved, deleted, or the page goes: unsaved changes are kept)
 */
export function openForm(ctx, content, opts, { changes, key = null, onShow = null }) {
  let gone = false;   // the caller closed it: no question, and no opening again
  let close = null;
  const guard = guardForm(changes, key);
  const open = () => {
    close = (ctx.ui?.sheet ?? ctx.dom?.sheet ?? sheet)(content, { ...opts, onClose: (reason) => {
      opts.onClose?.(reason);
      if (gone || !RIDER_CLOSE.has(reason) || !changes()) {
        guard.end(reason === 'saved');
        return;
      }
      (ctx.ui?.confirm ?? ctx.dom?.confirm ?? confirm)({ title: t('wo.my.leave.title'), okText: t('wo.my.leave.discard'),
        cancelText: t('wo.my.leave.keep'), danger: true }).then((discard) => {
        if (discard || gone) guard.end(discard);
        else open();
      });
    } });
    onShow?.();
  };
  open();
  return (reason) => {
    gone = true;
    close(reason);
  };
}
