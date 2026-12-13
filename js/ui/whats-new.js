// What's new and "What do you have at home?" (2.0 H9; UX_SPEC §5.13, §9.21, §9.27, PLAN §4.2, §4.10):
// - mountWhatsNew(): the one-time card on Ride home — 2.1: "New: your own workouts" + Show me (2.0's was "New: workouts
//   with your body weight and bands" + Open Workouts) — after the 1.1 cards, never during an activity, closable,
//   remembered per release in localStorage 'momentum.ui' (`whatsNew: { '2.1': <closed at> }`, written by its ✕ or
//   Show me). ride-home.js gives it a slot that
//   follows the cards (its one-line hook); the card fills the slot or leaves it empty (an empty slot takes no room).
// - mountKitCard() / openKitSheet(): the first-visit card of the Workouts tab and the ⋯ menu's My equipment sheet —
//   the chips Mat · Chair · Bands · Mini-band · Dumbbells · Kettlebell · Door anchor · Nothing, which fill My
//   equipment's `kinds` and `props` (kv 'library'.equipment, D33) through ctx.library.update(fn); band colours and
//   weights come with My equipment in 2.1. The card shows until the rider answers (Nothing is an answer) or closes it
//   (remembered per device in 'momentum.ui' `kitClosed`).
// The pure rules are exported for tests/workouts-ui.test.mjs; the DOM goes through ctx.dom; styles css/workouts.css.
// 3.0 (D46, UX §7.59): the card is Train's (the start page, ../hub-cards.js places it): "New: Train is your start page"
// with Got it, which only closes it (you are on the page it tells of); "What do you have at home?" sits on the
// Strength page. 3.5 (D51, UX §7.64): a slim line, one of Train's notices — "New: a Create tab for all you make" —
// whose tap opens Create and whose ✕ closes it; both remember it.

import { t } from './strings.js';
import { openReleaseLog } from './release-log.js';

/** The release whose card this module shows (4.0: Today and the health trackers, its tap opens What's new; 3.5's told
 * of the Create tab, 3.0's of the new layout, 2.1's of your own workouts). */
export const WHATS_NEW_RELEASE = '4.0';

/** Per-device UI memory (the key of ride-home.js UI_KEY; merged, never replaced). */
const UI_KEY = 'momentum.ui';

/**
 * The chips of "What do you have at home?" (PLAN §4.2), in their order: each names a kind (kv 'library'.equipment
 * `kinds`) or a prop (`props`); Nothing is the answer "body weight only" (kinds ['none']). Labels: the F1 equipment
 * words where they fit, the H9 block for the plural "Bands" and for "Nothing".
 */
export const KIT_CHIPS = Object.freeze([
  Object.freeze({ id: 'mat', prop: 'mat', label: 'equip.mat' }),
  Object.freeze({ id: 'chair', prop: 'chair', label: 'equip.chair' }),
  Object.freeze({ id: 'bands', kind: 'band', label: 'wt.kit.bands' }),
  Object.freeze({ id: 'miniband', kind: 'miniband', label: 'equip.miniband' }),
  Object.freeze({ id: 'dumbbells', kind: 'dumbbell', label: 'equip.dumbbell' }),
  Object.freeze({ id: 'kettlebell', kind: 'kettlebell', label: 'equip.kettlebell' }),
  Object.freeze({ id: 'door', prop: 'door', label: 'equip.door' }),
  Object.freeze({ id: 'nothing', label: 'wt.kit.nothing' }),
]);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

// ---- the per-device memory -------------------------------------------------------------------------------------------

function safeStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/**
 * The 'momentum.ui' memory; {} when absent or unreadable.
 * @param {Storage|null} [storage]
 * @returns {object}
 */
export function readUiMemory(storage = safeStorage()) {
  try {
    const v = JSON.parse(storage?.getItem(UI_KEY) ?? 'null');
    return isObj(v) ? v : {};
  } catch {
    return {};
  }
}

/**
 * Merge `patch` into the 'momentum.ui' memory (every access guarded; a private window keeps it in memory only).
 * @param {object} patch
 * @param {Storage|null} [storage]
 * @returns {object} the merged memory
 */
export function writeUiMemory(patch, storage = safeStorage()) {
  const next = { ...readUiMemory(storage), ...patch };
  try { storage?.setItem(UI_KEY, JSON.stringify(next)); } catch { /* private mode, quota: memory only */ }
  return next;
}

// ---- what's new ------------------------------------------------------------------------------------------------------

/**
 * Whether the card of a release is still due: not closed (or seen) yet, and no ride or workout running.
 * @param {{ ui?: object|null, release: string, active?: boolean }} input ui: the 'momentum.ui' memory
 * @returns {boolean}
 */
export function whatsNewDue({ ui = null, release, active = false }) {
  if (active === true || typeof release !== 'string' || !release) return false;
  const seen = isObj(ui?.whatsNew) ? ui.whatsNew : {};
  return !Object.hasOwn(seen, release);
}

/**
 * Remember a release's card as seen: its ✕ or its Show me. (2.0 also counted a visit of the Workouts tab, the place
 * its card pointed to; 2.1's card tells of more, so a visit no longer closes it.)
 * @param {{ release?: string, now?: number, storage?: Storage|null }} [opts]
 * @returns {object} the merged memory
 */
export function markWhatsNewSeen({ release = WHATS_NEW_RELEASE, now = Date.now(), storage = safeStorage() } = {}) {
  const ui = readUiMemory(storage);
  const seen = isObj(ui.whatsNew) ? ui.whatsNew : {};
  if (Object.hasOwn(seen, release)) return ui;
  return writeUiMemory({ whatsNew: { ...seen, [release]: now } }, storage);
}

/** The live activity's kind (ctx.activity()), or null. */
function activityOf(ctx) {
  try {
    return typeof ctx?.activity === 'function' ? ctx.activity() : null;
  } catch {
    return null;
  }
}

/**
 * Fill (or leave empty) the what's-new slot of Train (3.0; Ride home's until 2.18): 3.5's slim line.
 * @param {HTMLElement} el the slot
 * @param {object} ctx app context
 * @param {{ onDone?: (() => void)|null }} [opts] 3.5: called once the line has gone (hub-cards.js shows the next notice)
 * @returns {() => void} cleanup (listeners, timers), called when the page unmounts
 */
export function mountWhatsNew(el, ctx, { onDone = null } = {}) {
  if (!el || !ctx?.dom) return () => {};
  // Ride home itself goes while a ride or a workout is live (the live ride replaces it, the player pins #/train), so
  // the activity is asked once, here.
  if (!whatsNewDue({ ui: readUiMemory(), release: WHATS_NEW_RELEASE, active: activityOf(ctx) !== null })) {
    return () => {};
  }
  const { h, icon } = ctx.dom;
  const hide = () => {
    const had = el.contains(globalThis.document?.activeElement);
    el.replaceChildren();
    // a line that goes hands the keyboard focus to the week card, never to the page (as ride-home.js dropCard)
    if (had) el.closest('.page')?.querySelector('.week')?.focus?.({ preventScroll: true });
    onDone?.();
  };
  const close = () => {
    markWhatsNewSeen();
    hide();
  };
  // 3.5: one line — its words open what it tells of (4.0: What's new), its ✕ closes it; both remember it
  el.replaceChildren(h('section', { class: 'card notice whatsnew', dataset: { fk: 'notice-news' } },
    h('span', { class: 'notice__ic', 'aria-hidden': 'true' }, icon('sparkle')),
    h('button', { class: 'notice__text notice__link', type: 'button', dataset: { fk: 'whatsnew-open' }, onClick: () => {
      close();
      openReleaseLog(ctx);
    } }, t('today.news')),
    h('button', { class: 'icon-btn notice__close whatsnew__close', type: 'button', 'aria-label': t('common.close'),
      dataset: { fk: 'whatsnew-close' }, onClick: close }, icon('close'))));
  return () => {};
}

// ---- "What do you have at home?" -------------------------------------------------------------------------------------

/**
 * The chips My equipment presses: each kind and prop it lists; Nothing for an answer of body weight only.
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {Set<string>} chip ids
 */
export function kitPressed(equipment) {
  const kinds = list(equipment?.kinds);
  const props = list(equipment?.props);
  const out = new Set(KIT_CHIPS.filter((c) => (c.kind && kinds.includes(c.kind)) || (c.prop && props.includes(c.prop)))
    .map((c) => c.id));
  if (!out.size && kinds.includes('none')) out.add('nothing');
  return out;
}

/**
 * A tap on a chip: it toggles; Nothing clears the others, any other chip clears Nothing.
 * @param {Iterable<string>} pressed chip ids
 * @param {string} id
 * @returns {Set<string>}
 */
export function toggleKit(pressed, id) {
  const next = new Set(pressed ?? []);
  if (!KIT_CHIPS.some((c) => c.id === id)) return next;
  if (next.has(id)) {
    next.delete(id);
    return next;
  }
  if (id === 'nothing') return new Set(['nothing']);
  next.delete('nothing');
  next.add(id);
  return next;
}

/**
 * My equipment with the chips' answer: `kinds` the chips' kinds (['none'] for Nothing), `props` the chips' props
 * beside the props the chips do not ask about (kept); bands, weights and the rest untouched.
 * @param {object|null} equipment
 * @param {Iterable<string>} pressed chip ids
 * @returns {object} a new equipment object (ctx.library.update validates it)
 */
export function applyKit(equipment, pressed) {
  const on = new Set(pressed ?? []);
  const chips = KIT_CHIPS.filter((c) => on.has(c.id));
  const asked = new Set(KIT_CHIPS.map((c) => c.prop).filter(Boolean));
  const kinds = on.has('nothing') ? ['none'] : chips.map((c) => c.kind).filter(Boolean);
  const props = [...list(equipment?.props).filter((p) => !asked.has(p)), ...chips.map((c) => c.prop).filter(Boolean)];
  return { ...(isObj(equipment) ? equipment : {}), kinds, props };
}

/**
 * Whether the first-visit card shows (PLAN §4.2): a library that can be written, My equipment still empty (no kind
 * and no prop: the chips never answered here or on a restored phone), and not closed on this phone.
 * @param {{ library?: object|null, ui?: object|null }} input
 * @returns {boolean}
 */
export function kitDue({ library = null, ui = null } = {}) {
  if (library?.readOnly === true) return false;
  const eq = library?.equipment;
  if (list(eq?.kinds).length || list(eq?.props).length) return false;
  return !(isObj(ui) && ui.kitClosed);
}

let savedToast = null;   // the dismiss of the "Saved. You can change it in My equipment…" toast

/**
 * Let the "Saved… in the Workouts menu" toast go: the ⋯ menu it points to opens as a bottom sheet, and the toast
 * (over sheets, above the tab bar) would cover its My equipment row.
 */
export function dismissKitToast() {
  const dismiss = savedToast;
  savedToast = null;
  try { dismiss?.(); } catch { /* gone */ }
}

/**
 * Save the chips' answer into My equipment (ctx.library.update, serialized; it emits 'library'). A library saved by
 * a newer Momentum, or one over 512 KB, refuses: the rider is told, nothing changes.
 * @param {object} ctx
 * @param {Iterable<string>} pressed
 * @returns {Promise<boolean>} saved
 */
export async function saveKit(ctx, pressed) {
  const chosen = new Set(pressed ?? []);
  try {
    await ctx.library.update((lib) => {
      lib.equipment = applyKit(lib.equipment, chosen);
    });
    const dismiss = ctx.ui?.toast?.(t('wt.kit.saved'));
    savedToast = typeof dismiss === 'function' ? dismiss : null;
    return true;
  } catch (err) {
    console.warn('[workouts] equipment not saved', err);
    ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : err?.code === 'too-big' ? 'wt.kit.full'
      : 'err.generic'), { kind: 'error' });
    return false;
  }
}

/** The chips and their state: a .chips--wrap group of aria-pressed buttons; onChange(pressed) after each tap. */
function kitChips(ctx, { labelledBy, pressed, onChange }) {
  const { h } = ctx.dom;
  let state = new Set(pressed);
  const buttons = KIT_CHIPS.map((c) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(state.has(c.id)), dataset: { kit: c.id },
    onClick: () => {
      state = toggleKit(state, c.id);
      for (const b of buttons) b.setAttribute('aria-pressed', String(state.has(b.dataset.kit)));
      onChange?.(state);
    },
  }, t(c.label)));
  return { el: h('div', { class: 'chips chips--wrap wt-kit__chips', role: 'group', 'aria-labelledby': labelledBy }, buttons),
    get pressed() { return new Set(state); } };
}

let kitSeq = 0;

/**
 * The first-visit card of the Workouts tab: title, lead, the chips, Done (saves, once a chip is pressed) and a close
 * button (not now: remembered on this phone). Returns null when it is not due.
 * @param {object} ctx
 * @param {{ onClose?: () => void }} [opts] onClose: the card went away without an answer
 * @returns {HTMLElement|null}
 */
export function kitCard(ctx, { onClose = null } = {}) {
  if (!kitDue({ library: ctx.library?.get?.() ?? null, ui: readUiMemory() })) return null;
  const { h, icon } = ctx.dom;
  kitSeq += 1;
  const titleId = `wt-kit-title-${kitSeq}`;
  const done = h('button', { class: 'btn btn--sm', type: 'button', disabled: true, dataset: { fk: 'kit-done' } },
    icon('check'), t('common.done'));
  const chips = kitChips(ctx, { labelledBy: titleId, pressed: kitPressed(ctx.library?.get?.()?.equipment),
    onChange: (p) => { done.disabled = p.size === 0; } });
  const card = h('section', { class: 'card wt-kit', 'aria-labelledby': titleId },
    h('header', { class: 'wt-kit__head' },
      h('h2', { class: 'wt-kit__title', id: titleId }, t('wt.kit.title')),
      h('button', { class: 'icon-btn wt-kit__close', type: 'button', 'aria-label': t('common.notNow'),
        dataset: { fk: 'kit-close' }, onClick: () => {
          writeUiMemory({ kitClosed: Date.now() });
          card.remove();
          onClose?.();
        } }, icon('close'))),
    h('p', { class: 'wt-kit__lead' }, t('wt.kit.lead')),
    chips.el,
    h('div', { class: 'wt-kit__actions' }, done));
  done.addEventListener('click', () => saveOnce(ctx, done, chips.pressed));
  return card;
}

/**
 * Done: save the chips' answer once. The button stays enabled (aria-disabled) while it saves: a disabled button
 * drops the keyboard focus to the page, and the tab's redraw ('library') hands it to the page's heading only while
 * it is still on the card. A refusal makes it usable again.
 * @param {object} ctx
 * @param {HTMLElement} done
 * @param {Set<string>} pressed
 * @returns {Promise<boolean>} saved (false: refused, or nothing chosen, or a save already running)
 */
async function saveOnce(ctx, done, pressed) {
  if (done.disabled || done.getAttribute('aria-disabled') === 'true' || !pressed.size) return false;
  done.setAttribute('aria-disabled', 'true');
  const ok = await saveKit(ctx, pressed);
  if (!ok) done.removeAttribute('aria-disabled');
  return ok;
}

/**
 * The ⋯ menu's My equipment (2.0: the same chips in a sheet, the rider's answer pressed; Done saves and closes). As
 * on the card, Done waits for a chip (Nothing is an answer): an empty answer would forget the rider's and bring the
 * first-visit card back.
 * @param {object} ctx
 * @returns {() => void} close
 */
export function openKitSheet(ctx) {
  const { h, icon } = ctx.dom;
  kitSeq += 1;
  const titleId = `wt-kit-sheet-${kitSeq}`;
  let done = null;
  const chips = kitChips(ctx, { labelledBy: titleId, pressed: kitPressed(ctx.library?.get?.()?.equipment),
    onChange: (p) => { done.disabled = p.size === 0; } });
  done = h('button', { class: 'btn btn--primary btn--xl', type: 'button', disabled: chips.pressed.size === 0 },
    icon('check'), t('common.done'));
  let close = () => {};
  done.addEventListener('click', async () => {
    if (await saveOnce(ctx, done, chips.pressed)) close('done');
  });
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    h('p', { class: 'sheet__lead', id: titleId }, t('wt.kit.title')),
    h('p', { class: 'wt-kit__lead' }, t('wt.kit.lead')),
    chips.el,
  ], { title: t('wt.menu.equipment'), cls: 'sheet--kit', actions: done });
  return close;
}
