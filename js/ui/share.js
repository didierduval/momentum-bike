// Share a workout (2.3 H1; ARCHITECTURE §10 D42, UX_SPEC §9.29, PLAN §7.3): the Share row of a workout page's ⋯, the
// add sheet a link opens, and the Paste a link box of Workouts ⋯. Sending: the envelope (js/core/share-model.js) is
// encoded (js/core/share-code.js) into a link on the app's own address, handed to the Android share sheet, else copied,
// else shown to copy by hand. Receiving: the code is decoded and checked, the workout built for this phone (new ids, a
// unique name) and shown in this phone's language; nothing is saved without a tap on Add to my workouts, which adds a
// new workout and never replaces one. Loaded lazily by js/app.js (openPendingShare) and the two menus. 2.3.2: a
// challenge or a friend's result opens its own sheet (./friend-challenge.js); sendLink() sends both kinds. 2.3.3: the
// same link as a QR code (./qr-sheet.js) and the workout as a picture (./share-picture-layout.js), both from the ⋯.

import { t } from './strings.js';
import { ShareError, decodeShare, encodeShare, findShareCodes, shareLink, LINK_VERSION } from '../core/share-code.js';
import { addSharedWorkout, readEnvelope, sharedWorkout, workoutEnvelope } from '../core/share-model.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { isFull } from '../core/strength-draft.js';
import { dotParts } from './exercise-sheet.js';
import { workoutPage } from './workouts-model.js';

/** Rows the add sheet lists before "+ n more". */
const MAX_ROWS = 8;

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

export function uiLang(ctx) {
  const tag = ctx?.lang?.locale;
  return typeof tag === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : 'en';
}

/** The app's own address (the manifest's start_url resolved against the page: no query, no hash). */
export function appUrl(loc = globalThis.location) {
  try {
    return new URL('./', loc.href).href;
  } catch {
    return 'https://didierduval.github.io/momentum-bike/';
  }
}

/** The copy key of a refusal. */
export function errorKey(err) {
  const reason = err instanceof ShareError ? err.reason : 'invalid';
  if (reason === 'size') return 'share.err.size';
  if (reason === 'version' || reason === 'kind') return 'share.err.newer';
  return 'share.err.damaged';
}

/**
 * Share a workout: the Android share sheet, else the link copied (a toast says so), else a sheet to copy it by hand.
 * @param {object} ctx
 * @param {object} workout a built-in or one of yours
 * @returns {Promise<void>}
 */
export async function shareWorkout(ctx, workout) {
  const made = await workoutLink(ctx, workout);
  if (made) await sendLink(ctx, { title: made.name, message: t('share.text', { name: made.name }), link: made.link });
}

/** A workout's name as this phone shows it (a built-in's in its language). */
const workoutName = (workout) => (strengthWorkoutById(workout?.id) ? t(`sw.${workout.id}.name`) : workout?.name ?? '');

/** A workout's link, or null (an error toast said so). */
async function workoutLink(ctx, workout) {
  try {
    const env = workoutEnvelope(workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx),
      equipment: ctx?.library?.get?.()?.equipment ?? null });
    return { name: workoutName(workout), link: shareLink(await encodeShare(env), appUrl()) };
  } catch (err) {
    console.warn('[share] not encoded', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
}

/**
 * 2.3.3: a workout's link as a QR code, for a friend standing next to you.
 * @param {object} ctx
 * @param {object} workout
 * @returns {Promise<Function|null>} the sheet's close
 */
export async function showWorkoutQr(ctx, workout) {
  const made = await workoutLink(ctx, workout);
  if (!made) return null;
  const { openQrSheet } = await import('./qr-sheet.js');
  return openQrSheet(ctx, { title: made.name, link: made.link });
}

/**
 * 2.3.3: a workout's picture (name, about how long, the exercises), shared as a PNG or downloaded.
 * @param {object} ctx
 * @param {object} workout
 * @returns {Promise<string>} what ride-picture.js did
 */
export async function shareWorkoutPicture(ctx, workout) {
  const [{ shareListPicture }, { workoutPictureModel }] = await Promise.all([import('./ride-picture.js'),
    import('./share-picture-layout.js')]);
  const page = workoutPage(workout, { equipment: ctx.library?.get?.()?.equipment ?? null,
    defaults: ctx.settings?.strength ?? {}, units: ctx.settings?.units === 'imperial' ? 'imperial' : 'metric' });
  if (!page) throw new Error('share: not a workout');
  return shareListPicture(ctx, () => workoutPictureModel(page, { name: workoutName(workout) }));
}

/**
 * Hand a link to the Android share sheet, else copy it (a toast says so), else show a sheet to copy it by hand
 * (2.3.2: shared by workouts and challenges).
 * @param {object} ctx
 * @param {{ title: string, message: string, link: string }} what
 * @returns {Promise<void>}
 */
export async function sendLink(ctx, { title, message, link }) {
  const nav = globalThis.navigator;
  if (typeof nav?.share === 'function') {
    try {
      await nav.share({ title, text: message, url: link });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;   // the rider closed the share sheet
      console.warn('[share] share sheet refused', err);
    }
  }
  try {
    await nav.clipboard.writeText(`${message}
${link}`);
    ctx?.ui?.toast?.(t('share.copied'), { icon: 'copy' });
    return;
  } catch {
    /* no clipboard: the link to copy by hand */
  }
  const h = ctx.dom.h;
  const field = h('textarea', { class: 'input share-link', readonly: true, rows: 4, 'aria-label': t('share.copyTitle') },
    link);
  (ctx.ui?.sheet ?? ctx.dom.sheet)([h('p', { class: 'share-lead' }, t('share.copyLead')), field],
    { title: t('share.copyTitle'), cls: 'sheet--share' });
  requestAnimationFrame(() => field.select?.());
}

/**
 * The add sheet of a share code: a preview in this phone's language and Add to my workouts, or what is wrong.
 * @param {object} ctx
 * @param {{ code: string, v?: number }} share
 * @param {{ note?: string|null }} [opts] note: a line above the preview ("Found 2 links: showing the first.")
 * @returns {Promise<Function|null>} the sheet's close
 */
export async function openAddSheet(ctx, { code, v = LINK_VERSION }, { note = null } = {}) {
  let env;
  try {
    if (v > LINK_VERSION) throw new ShareError('version');
    env = readEnvelope(await decodeShare(code));
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  if (env.kind === 'c' || env.kind === 'r') {   // 2.3.2: Join challenge · Update the standings
    const fc = await import('./friend-challenge.js');
    return fc.openChallengeLink(ctx, env, { note });
  }
  const build = (library) => sharedWorkout(env, { library, now: Date.now(), lang: uiLang(ctx),
    nameOf: (id) => t(`sw.${id}.name`), noteOf: (id) => t(`sw.${id}.note`), untitled: t('tab.workouts') });
  let preview;
  try {
    preview = build(ctx.library?.get?.() ?? null);
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const lib = ctx.library?.get?.() ?? null;
  const m = workoutPage(preview, { equipment: lib?.equipment ?? null, defaults: ctx.settings?.strength ?? {},
    units: ctx.settings?.units === 'imperial' ? 'imperial' : 'metric' });
  const items = m.blocks.flatMap((b) => b.items);
  const rows = items.slice(0, MAX_ROWS).map((it) => h('li', { class: 'share-ex' },
    h('span', { class: 'share-ex__name' }, text(it.name)),
    h('span', { class: 'share-ex__dose u-num' }, dotParts(h, text(it.dose)))));
  const full = isFull(lib?.workouts ?? []);
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: full, dataset: { fk: 'share-add' },
    onClick: () => add() }, t('share.add'));
  const add = async () => {
    addBtn.disabled = true;
    let added = null;
    try {
      await ctx.library.update((library) => {
        const w = build(library);
        const r = addSharedWorkout(library.workouts, w);
        library.workouts = r.list;
        if (r.added) added = w;
      });
    } catch (err) {
      console.warn('[share] not added', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    if (!added) {
      ctx.ui?.toast?.(t('sed.full'), { kind: 'warn' });
      return;
    }
    ctx.ui?.toast?.(t('share.added'), { icon: 'check' });
    setTimeout(() => ctx.router?.go?.(`#/workout/${encodeURIComponent(added.id)}`), 0);
  };
  const body = [
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('share.lead')),
    h('h3', { class: 'share-name' }, preview.name),
    h('p', { class: 'share-head u-num' }, dotParts(h, text(m.head))),
    preview.note && h('p', { class: 'share-desc' }, preview.note),
    m.needs && h('p', { class: 'dq share-needs' }, ctx.dom.icon('info'), h('span', null, text(m.needs))),
    h('ul', { class: 'share-list' }, rows),
    items.length > MAX_ROWS && h('p', { class: 'share-more' }, t('share.more', { n: items.length - MAX_ROWS })),
    full && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('sed.full'))),
  ].filter(Boolean);
  const actions = [h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')),
    addBtn];
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, { title: t('share.title'), cls: 'sheet--share', actions });
  return close;
}

function refusal(ctx, key) {
  const h = ctx.dom.h;
  let close = () => {};
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([h('p', { class: 'share-lead share-err' }, t(key))], {
    title: t('share.err.title'), cls: 'sheet--share',
    actions: [h('button', { class: 'btn btn--primary', type: 'button', onClick: () => close('done') },
      t('common.gotIt'))] });
  return close;
}

/**
 * The Paste a link box (Workouts ⋯): a message or link from WhatsApp; the first code found opens the add sheet.
 * @param {object} ctx
 * @returns {Function} the sheet's close
 */
export function openPasteBox(ctx) {
  const h = ctx.dom.h;
  const field = h('textarea', { class: 'input share-paste', rows: 4, placeholder: t('share.paste.placeholder'),
    'aria-label': t('share.paste.title'), maxlength: 16384 });
  const err = h('p', { class: 'share-err', role: 'alert', hidden: true });
  let close = () => {};
  const show = () => {
    let found = [];
    try {
      found = findShareCodes(field.value);
    } catch (e) {
      err.textContent = t(errorKey(e));
      err.hidden = false;
      return;
    }
    if (!found.length) {
      err.textContent = t('share.err.none');
      err.hidden = false;
      return;
    }
    close('done');
    const note = found.length > 1 ? t('share.paste.found', { n: found.length }) : null;
    setTimeout(() => openAddSheet(ctx, found[0], { note }), 0);
  };
  field.addEventListener('input', () => {
    err.hidden = true;
  });
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    h('p', { class: 'share-lead' }, t('share.paste.lead')),
    field, err,
    h('p', { class: 'share-hint' }, t('share.paste.hint')),
  ], { title: t('share.paste.title'), cls: 'sheet--share', initialFocus: field,
    actions: [h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'share-show' }, onClick: show },
        t('share.paste.show'))] });
  return close;
}
