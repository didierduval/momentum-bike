// Share a workout (2.3 H1; ARCHITECTURE §10 D42, UX_SPEC §9.29, PLAN §7.3): the Share row of a workout page's ⋯, the
// add sheet a link opens, and the Paste a link box of Workouts ⋯. Sending: the envelope (js/core/share-model.js) is
// encoded (js/core/share-code.js) into a link on the app's own address, handed to the Android share sheet, else copied,
// else shown to copy by hand. Receiving: the code is decoded and checked, the workout built for this phone (new ids, a
// unique name) and shown in this phone's language; nothing is saved without a tap on Add to my workouts, which adds a
// new workout and never replaces one. Loaded lazily by js/app.js (openPendingShare) and the two menus. 2.3.2: a
// challenge or a friend's result opens its own sheet (./friend-challenge.js); sendLink() sends both kinds. 2.3.3: the
// same link as a QR code (./qr-sheet.js) and the workout as a picture (./share-picture-layout.js), both from the ⋯.
// 2.3.4: bike workouts (the Workouts sheet's ⋯) and training plans (the plan sheet's ⋯), their add sheets ("Add to my
// bike workouts", never replacing one; "See the plan", never stopping the one you follow), and a link that needs a
// newer Momentum kept across the update (js/core/share-handoff.js keepForUpdate), so it opens once the app is updated.
// 3.1.1 (D47): outdoor workouts (the outdoor editor's Share), their add sheet ("Add to my outdoor workouts", opening
// the Outside page with it), and the outdoor workouts inside a shared plan or session (added to yours with it).
// 3.3.1 (D49): a training plan of yours (its page's ⋯, and a finished one's Share what you did), its add sheet ("Add to
// my training plans", with the bike workouts of the sender's in it; then its page, where it starts).

import { STRINGS, t } from './strings.js';
import { DATE_LOCALE, LANG, distance as fmtDistance, fmtDuration } from '../core/format.js';
import { choiceGroup } from './controls.js';   // 2.10.2 Share Momentum: the friend's language
import { APP_LANGS, ShareError, decodeShare, findShareCodes, helloLink, shareLink, LINK_VERSION, SHARE_CAPS,
  readShareFile, shareFileName, shareFileText } from '../core/share-code.js';
import { addSharedBikeWorkout, addSharedWorkout, adoptOwnExercises, bikeEnvelope, codeOf, comboEnvelope, myPlanEnvelope, planEnvelope, readEnvelope,
  sharedBikeWorkout, sharedCombo, sharedMyPlan, sharedWorkout, withoutWeights, workoutEnvelope, doneDay, withDone,
  addSharedOutdoorWorkout, outdoorEnvelope, sharedOutdoorWorkout, ridePlanEnvelope, sharedRidePlan,
} from '../core/share-model.js';
import { OUTDOOR_WORKOUT_LIMITS, readyOutdoorById } from '../core/outdoor-workouts.js';   // 3.1.1
import { outdoorWorkoutMeta, outdoorWorkoutName, stepText } from './outdoor-workout-words.js';
import { MY_PLAN_LIMITS, putPlan } from '../core/my-plans.js';
import { COMBO_LIMITS, putCombo } from '../core/combo.js';   // 2.4.4 sharing a session
import { cleanText } from '../core/friend-challenge.js';
import { keepForUpdate } from '../core/share-handoff.js';
import { OWN_PLAN_LIMITS, isOwnPlanId, planById, planShape, putRidePlan } from '../core/plans.js';
import { readyPlanById, readyShape } from '../core/ready-plans.js';
import { WORKOUT_LIMITS, libraryWorkout, resolveWorkout } from '../core/workouts.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { isFull } from '../core/strength-draft.js';
import { dotParts, openExerciseSheet } from './exercise-sheet.js';
import { stillFigure } from './figure.js';   // 2.10.5 the read-only page's pictures
import { workoutPage } from './workouts-model.js';

/** 4.17.1: at most so much of a link's names on the welcome (the app's own names are no longer). */
const SENT_NAME_MAX = 40;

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
export async function shareWorkout(ctx, workout, { file = false } = {}) {
  const made = await workoutLink(ctx, workout);
  if (!made) return;
  const what = { title: made.name, message: t('share.text', { name: made.name }), link: made.link };
  if (file) saveShareFile(ctx, { kind: 'workout', ...what });   // 2.9.2
  else await sendLink(ctx, what);
}

/**
 * 2.9.2: save a shared item as a file (Downloads): a .txt holding the sentence and the link, which the friend opens
 * with Choose a file in the paste box (or pastes) — the same preview as the link, then Add.
 * @param {object} ctx
 * @param {{ kind: 'workout'|'plan'|'session', title: string, message: string, link: string }} what
 * @returns {string|null} the file's name
 */
export function saveShareFile(ctx, { kind, title, message, link }) {
  const name = shareFileName(kind, title);
  try {
    const url = URL.createObjectURL(new Blob([shareFileText(message, link)], { type: 'text/plain;charset=utf-8' }));
    const a = ctx.dom.h('a', { href: url, download: name, hidden: true });
    globalThis.document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    console.warn('[share] file not saved', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
  ctx?.ui?.toast?.(t('share.file.saved', { file: name }), { icon: 'download' });
  return name;
}

/** A workout's name as this phone shows it (a built-in's in its language). */
const workoutName = (workout) => (strengthWorkoutById(workout?.id) ? t(`sw.${workout.id}.name`) : workout?.name ?? '');

/** A workout's link, or null (an error toast said so). */
async function workoutLink(ctx, workout) {
  try {
    const env = workoutEnvelope(workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx),
      equipment: ctx?.library?.get?.()?.equipment ?? null });
    return { name: workoutName(workout), link: shareLink(await codeOf(env), appUrl()) };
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
 * 2.10.2 Share Momentum (Settings › Help & about): the friend's language (English, Français, Deutsch; this phone's
 * first), then Share — the invitation in that language with a link that opens Momentum in it (on a phone that never
 * chose a language; one that did is only asked) — or its QR code.
 * @param {object} ctx
 * @returns {() => void} close
 */
export function openShareAppSheet(ctx) {
  const { h } = ctx.dom;
  const here = APP_LANGS.includes(LANG) ? LANG : 'en';
  const lead = h('p', { class: 'sheet__lead', id: 'share-app-lead' }, t('hello.lead'));
  const pick = choiceGroup({ labelledBy: 'share-app-lead', value: here,
    options: APP_LANGS.map((l) => ({ value: l, title: t(`set.lang.${l}`) })) });
  const what = () => ({ title: 'Momentum', message: t(`hello.msg.${pick.value}`), link: helloLink(pick.value, appUrl()) });
  let close = () => {};
  const send = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'share-app' },
    onClick: () => {
      close('done');
      sendLink(ctx, what());
    } }, t('share.action'));
  const qr = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'share-app-qr' }, onClick: () => {
    const w = what();
    close('done');
    import('./qr-sheet.js').then((m) => m.openQrSheet(ctx, { title: w.title, link: w.link }))
      .catch((err) => console.warn('[share] QR not loaded', err));
  } }, t('qr.show'));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([lead, pick.el, qr], { title: t('hello.title'), cls: 'sheet--share-app',
    actions: send });
  return close;
}

// ---- 2.10.2 share what you did --------------------------------------------------------------------------------------

/** A day as the result's overline says it ("Thu 3 Dec"). */
const resultDay = (ms) => {
  try {
    return isFinite(ms) ? new Date(ms).toLocaleDateString(DATE_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' })
      : '';
  } catch {
    return '';
  }
};

/**
 * Share a finished workout: its result as a picture (resultPictureModel: never a weight, heart rate only when ticked)
 * with a link to add the same workout — for a part of a session still in your sessions, the session — both in one
 * share sheet when the phone allows it, else the picture to Downloads and the link the usual way.
 * @param {object} ctx
 * @param {object} record the workout's record (record.strength.workout: the workout as run)
 * @param {{ name: string, line: string, rows: { name: string, line: string }[] }} result
 *   js/ui/views/strength-detail.js strengthName, doneLine, doneRows
 */
export async function shareDoneWorkout(ctx, record, { name, line, rows, hr = false }) {
  const lib = ctx?.library?.get?.() ?? null;
  const sid = record?.combo?.sid;
  const combo = sid ? (Array.isArray(lib?.combos) ? lib.combos : []).find((c) => c?.id === sid) ?? null : null;
  let link = null;
  let message = t('done.msg.workout', { name });
  try {
    let env;
    if (combo) {
      const { planLookups } = await import('./up-next.js');
      const lk = planLookups(ctx);
      env = comboEnvelope(combo, { strength: lk.strength, bike: lk.bike, outdoor: lk.outdoor, appVersion: ctx?.version ?? '',
        lang: uiLang(ctx), equipment: lib?.equipment ?? null, base: (await knobOf(ctx)).base });
      message = t('done.msg.session', { name: combo.name });
    } else {
      env = workoutEnvelope(record.strength.workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx),
        equipment: lib?.equipment ?? null });
    }
    // 2.10.4: the link also carries what was done, so the friend sees it before (and without) adding anything
    const { doneResult } = await import('./views/strength-detail.js');
    link = shareLink(await codeOf(withDone(withoutWeights(env), doneResult(record, { hr, day: doneDay }))), appUrl());
  } catch (err) {
    console.warn('[share] result link not made', err);   // the picture still goes, with its own words
    message = t('done.msg.plain', { name });
  }
  const { resultPictureModel } = await import('./share-picture-layout.js');
  return deliverResult(ctx, resultPictureModel({ name, day: resultDay(record?.startedAt), line, rows }), { message, link });
}

/**
 * 2.10.3 Share what you did, for a ride: the ride's picture (its numbers and power line; the average heart rate only
 * when ticked) with a link to add the workout it followed — the workout as you keep it (one of yours, a built-in by
 * id), else as the ride kept it — or, for a part of a session still in your sessions, the session.
 * @param {object} ctx
 * @param {object} ride the saved ride (ride.goal.workout: the workout it followed; ride.combo.sid: its session)
 * @param {object|null} streams
 * @param {{ hr?: boolean }} [opts]
 */
export async function shareDoneRide(ctx, ride, streams, { hr = false } = {}) {
  const { pictureModel, pictureLayout } = await import('./ride-picture-layout.js');
  const made = await rideResultLink(ctx, ride, { hr });
  const model = pictureModel(ride, streams, { units: ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric', hr });
  return deliverResult(ctx, model, made, pictureLayout);
}

/** The link and words of a ride's result: its session, else its workout; the words alone when neither can go. */
async function rideResultLink(ctx, ride, { hr = false } = {}) {
  const lib = ctx?.library?.get?.() ?? null;
  const sid = ride?.combo?.sid;
  const combo = sid ? (Array.isArray(lib?.combos) ? lib.combos : []).find((c) => c?.id === sid) ?? null : null;
  const goal = ride?.goal?.type === 'workout' && ride.goal.workout && typeof ride.goal.workout === 'object'
    ? ride.goal.workout : null;
  const custom = Array.isArray(ctx?.settings?.training?.custom) ? ctx.settings.training.custom : [];
  const workout = goal ? custom.find((w) => w?.id === goal.id) ?? goal : null;
  const name = workout?.name || ride?.name || '';
  // 2.10.4: what was done travels with the link (numbers only; the heart rate only when ticked)
  const s = ride?.summary ?? {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
  const done = { k: 'ride', t: doneDay(ride?.startedAt), ms: num(s.movingSec) ?? 0, dm: num(s.distanceM), w: num(s.avgPower),
    kc: num(s.kcal), hr: hr ? num(s.avgHr) : undefined };
  for (const k of Object.keys(done)) if (done[k] === undefined) delete done[k];
  try {
    const base = (await knobOf(ctx)).base;
    if (combo) {
      const { planLookups } = await import('./up-next.js');
      const lk = planLookups(ctx);
      const env = comboEnvelope(combo, { strength: lk.strength, bike: lk.bike, outdoor: lk.outdoor, appVersion: ctx?.version ?? '',
        lang: uiLang(ctx), equipment: lib?.equipment ?? null, base });
      return { message: t('done.msg.session', { name: combo.name }),
        link: shareLink(await codeOf(withDone(withoutWeights(env), done)), appUrl()) };
    }
    if (workout) {
      const env = bikeEnvelope(workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx), base });
      return { message: t('done.msg.workout', { name }), link: shareLink(await codeOf(withDone(env, done)), appUrl()) };
    }
  } catch (err) {
    console.warn('[share] ride result link not made', err);
  }
  return { message: t('done.msg.plain', { name }), link: null };
}

/** The session a run's saved parts belong to, while it is still in your sessions (else null). */
function sessionOf(ctx, records) {
  const sid = (Array.isArray(records) ? records : []).find((r) => r?.combo?.sid)?.combo?.sid;
  const lib = ctx?.library?.get?.() ?? null;
  return sid ? (Array.isArray(lib?.combos) ? lib.combos : []).find((c) => c?.id === sid) ?? null : null;
}

/**
 * 3.4 Share what you did, for a whole session (UX §7.63): one picture of its parts with the session's total, and a
 * link to add the same session that also carries what was done (each part's time and distance: validateDone 'ses')
 * — while the session is still in your sessions; else the picture alone.
 * @param {object} ctx
 * @param {object[]} records the run's saved parts, in part order
 */
export async function shareDoneSession(ctx, records) {
  const { sessionShareModel } = await import('./views/history.js');
  const m = sessionShareModel(records, ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');
  const combo = sessionOf(ctx, records);
  let link = null;
  let message = t('done.msg.plain', { name: m.name });
  if (combo && m.parts.length) {
    try {
      const lib = ctx?.library?.get?.() ?? null;
      const { planLookups } = await import('./up-next.js');
      const lk = planLookups(ctx);
      const env = comboEnvelope(combo, { strength: lk.strength, bike: lk.bike, outdoor: lk.outdoor, appVersion: ctx?.version ?? '',
        lang: uiLang(ctx), equipment: lib?.equipment ?? null, base: (await knobOf(ctx)).base });
      const done = { k: 'ses', t: doneDay(m.startedAt ?? Date.now()), ms: m.ms, ...(m.kc > 0 ? { kc: m.kc } : {}), ps: m.parts };
      link = shareLink(await codeOf(withDone(withoutWeights(env), done)), appUrl());
      message = t('done.msg.session', { name: m.name });
    } catch (err) {
      console.warn('[share] session result link not made', err);   // the picture still goes, with its own words
    }
  }
  const { resultPictureModel } = await import('./share-picture-layout.js');
  return deliverResult(ctx, resultPictureModel({ name: m.name, day: resultDay(m.startedAt ?? Date.now()), line: m.line,
    rows: m.rows, file: 'session' }), { message, link });
}

/**
 * 3.4: a finished session's Share (its group in Progress, "Session done"): Share what you did · Share this session
 * (the session to add, while it is still in your sessions).
 * @param {object} ctx
 * @param {object[]} records the run's saved parts, in part order
 * @returns {() => void} close
 */
export function openSessionShareMenu(ctx, records) {
  const { h, icon } = ctx.dom;
  const list = (Array.isArray(records) ? records : []).filter((r) => r && typeof r === 'object');
  if (!list.length) return () => {};
  const combo = sessionOf(ctx, list);
  const fail = (err) => {
    console.warn('[share] session share failed', err);
    ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
  };
  let close = () => {};
  const row = (fk, ic, label, run) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick: () => {
    close('done');
    Promise.resolve().then(run).catch(fail);
  } }, icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
    row('session-done', 'image', t('done.action'), () => shareDoneSession(ctx, list)),
    combo ? row('session-share', 'share', t('combo.shareThis'), () => shareCombo(ctx, combo)) : null),
    { title: list.find((r) => r.combo?.name)?.combo.name || t('combo.untitled'), cls: 'sheet--wp-menu' });
  return close;
}

/**
 * Share a finished training plan: its result (how many rides of how many, week by week) and a link to the plan.
 * @param {object} ctx
 * @param {{ planId: string, name: string, line: string, rows: { name: string, line: string }[] }} result
 */
export async function shareDonePlan(ctx, { planId, name, line, rows, done = null }) {
  let link = null;
  try {
    const env = await anyPlanEnvelope(ctx, planId);   // 3.3.1 a plan of yours too
    link = shareLink(await codeOf(done ? withDone(env, { k: 'plan', t: doneDay(Date.now()), ...done }) : env), appUrl());
  } catch (err) {
    console.warn('[share] plan link not made', err);
  }
  const { resultPictureModel } = await import('./share-picture-layout.js');
  return deliverResult(ctx, resultPictureModel({ name, day: resultDay(Date.now()), line, rows, file: 'plan' }),
    { message: t(link ? 'done.msg.plan' : 'done.msg.plain', { name }), link });
}

/**
 * The result's picture and words: one share sheet with the PNG and the message + link (Chrome on Android), else the
 * picture to Downloads (a toast says so) and the link through sendLink().
 * @returns {Promise<'shared'|'cancelled'|'downloaded'>}
 */
async function deliverResult(ctx, model, { message, link }, layout = null) {
  const [{ renderPicture, pictureBlob, pictureColorsFor }, { listPictureLayout }] = await Promise.all([
    import('./ride-picture.js'), import('./share-picture-layout.js')]);
  const blob = await pictureBlob(renderPicture(model, globalThis.document, layout ?? listPictureLayout,
    pictureColorsFor(ctx)));   // 3.7.1: the look the app shows
  const text = link ? `${message}\n${link}` : message;
  const nav = globalThis.navigator;
  const file = typeof File === 'function' ? new File([blob], model.fileName, { type: 'image/png' }) : null;
  let can = false;
  try {
    can = !!file && typeof nav?.share === 'function' && nav.canShare?.({ files: [file], text }) === true;
  } catch {
    can = false;
  }
  if (can) {
    try {
      await nav.share({ files: [file], title: model.title, text });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      console.warn('[share] result share refused', err);
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = ctx.dom.h('a', { href: url, download: model.fileName, hidden: true });
    globalThis.document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    ctx?.ui?.toast?.(t('picture.saved'));
  } catch (err) {
    console.warn('[share] picture not saved', err);
  }
  if (link) await sendLink(ctx, { title: model.title, message, link });
  return 'downloaded';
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
export async function openAddSheet(ctx, { code, v = LINK_VERSION }, { note = null, view = true } = {}) {
  let env;
  try {
    if (v > LINK_VERSION) throw new ShareError('version');
    env = readEnvelope(await decodeShare(code));
  } catch (err) {
    const key = errorKey(err);
    if (key === 'share.err.newer') return newerRefusal(ctx, { code, v });   // 2.3.4: kept for the update
    return refusal(ctx, key);
  }
  // 2.10.4: a result link ("Share what you did") opens what was done, read only; adding is a small link below it
  if (view && env.done && ['w', 'b', 's', 'p'].includes(env.kind)) {
    return doneSheet(ctx, env, () => openAddSheet(ctx, { code, v }, { note, view: false }));
  }
  if (env.kind === 'c' || env.kind === 'r') {   // 2.3.2: Join challenge · Update the standings
    const fc = await import('./friend-challenge.js');
    return fc.openChallengeLink(ctx, env, { note });
  }
  if (env.kind === 'f') {   // 4.12 (D76): be friends · join a group · join a challenge
    const soc = await import('./social-sheets.js');
    return soc.openInvite(ctx, env.invite);
  }
  if (env.kind === 'b') return bikeAddSheet(ctx, env, note);   // 2.3.4
  if (env.kind === 'p') return planAddSheet(ctx, env, note);
  if (env.kind === 'm') return myPlanAddSheet(ctx, env, note);   // 2.4.1
  if (env.kind === 's') return comboAddSheet(ctx, env, note);   // 2.4.4
  if (env.kind === 'o') return outdoorAddSheet(ctx, env, note);   // 3.1.1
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
    let exAdded = 0;
    try {
      await ctx.library.update((library) => {
        // 2.9.2: its own exercises join Your own exercises (deduplicated, never overwriting one of yours)
        const ad = adoptOwnExercises(library.exercises, build(library));
        const r = addSharedWorkout(library.workouts, ad.workout);
        library.workouts = r.list;
        if (r.added) {
          added = ad.workout;
          library.exercises = ad.exercises;
          exAdded = ad.added;
        }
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
    ctx.ui?.toast?.(exAdded ? t('share.file.exAdded', { n: exAdded }) : t('share.added'), { icon: 'check' });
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

// ---- 2.10.4 a friend's result, read only -------------------------------------------------------------------------

/**
 * What a result link shows (pure, tests/sharing-2-10.test.mjs): the name of what was done, "Done · Thu 3 Dec", the
 * line ("42:10 · 12.30 km · 150 W · 300 kcal", "10:00 · 5 exercises · 120 reps", "12 of 12 rides") and its rows (each
 * exercise's sets, or each week of a plan), in this phone's language and units.
 * @param {{ kind: string, lib: string|null, d: object, done: object }} env readEnvelope() with `done`
 * @param {{ units?: 'metric'|'imperial', nameOf?: (env: object) => string }} [opts]
 * @returns {{ name: string, day: string, line: string, rows: { name: string, line: string }[] }}
 */
export function doneView(env, { units = 'metric', nameOf = null } = {}) {
  const x = env.done;
  const [y, mo, d] = x.t.split('-').map(Number);
  const day = resultDay(new Date(y, mo - 1, d, 12).getTime());
  const bpm = x.hr ? t('done.bpm', { n: x.hr }) : null;
  let line = '';
  let rows = [];
  if (x.k === 'ride') {
    const dist = x.dm ? fmtDistance(x.dm, units) : null;
    line = [fmtDuration(x.ms), dist && `${dist.value} ${t(`unit.${dist.unit}`)}`, x.w && `${x.w} ${t('unit.w')}`,
      x.kc && `${x.kc} ${t('unit.kcal')}`, bpm].filter(Boolean).join(' · ');
  } else if (x.k === 'str') {
    line = [fmtDuration(x.ms), t('wt.count.exercises', { n: x.n ?? (x.ex ?? []).length }),
      x.rp ? t('done.reps', { n: x.rp }) : t('wt.count.sets', { n: x.st ?? 0 }), bpm].filter(Boolean).join(' · ');
    rows = (x.ex ?? []).map(([e, m, vals]) => {
      const f = (n) => (n === null ? t('ssum.ex.skipped') : m === 't' ? fmtDuration(n) : String(n));
      const values = vals.map((v) => (Array.isArray(v) ? t('ssum.ex.side', { left: f(v[0]), right: f(v[1]) }) : f(v)))
        .join(' · ');
      return { e, name: typeof STRINGS[`ex.${e}.name`] === 'string' ? t(`ex.${e}.name`) : e,
        line: m === 'r' ? t('ssum.ex.reps', { values }) : values };
    });
  } else if (x.k === 'ses') {   // 3.4 a session: its total, then each part done by its place in the session
    line = [t('combo.sub', { time: fmtDuration(x.ms), n: (x.ps ?? []).length }), x.kc && `${x.kc} ${t('unit.kcal')}`, bpm]
      .filter(Boolean).join(' · ');
    rows = (x.ps ?? []).map(([i, , sec, dm]) => {
      const dist = dm ? fmtDistance(dm, units) : null;
      return { i, name: String(i + 1), line: [fmtDuration(sec), dist && `${dist.value} ${t(`unit.${dist.unit}`)}`]
        .filter(Boolean).join(' · ') };
    });
  } else {
    line = t('done.weekRides', { n: x.pd, total: x.pt });
    rows = (x.wk ?? []).map(([dn, pl], i) => ({ name: t('plan.weekN', { n: i + 1 }),
      line: t('done.weekRides', { n: dn, total: pl }) }));
  }
  return { name: typeof nameOf === 'function' ? nameOf(env) : env.d?.n ?? '', day, line, rows };
}

/**
 * 4.17.1: what the welcome of somebody new says of a link that waits: its name and who sent it, '' where the link does not
 * say or cannot be read (its own sheet says so then). Strangers write links: only a short name of each is shown.
 * @param {{ code: string, v?: number }} share
 * @returns {Promise<{ name: string, by: string }>}
 */
export async function whatWaits({ code, v = LINK_VERSION }) {
  const said = (name, by = '') => ({ name: cleanText(name, SENT_NAME_MAX), by: cleanText(by, SENT_NAME_MAX) });
  try {
    if (v > LINK_VERSION) return said('');
    const env = readEnvelope(await decodeShare(code));
    if (env.kind === 'c') return said(env.def.n, env.def.by);
    if (env.kind === 'r') return said('', env.result.by);
    if (env.kind === 'f') return env.invite.what === 'p' ? said('', env.invite.name) : said(env.invite.name);
    if (env.kind === 'o' && env.lib) return said(outdoorWorkoutName(readyOutdoorById(env.lib)));
    return said(await sharedName(env));
  } catch {
    return said('');
  }
}

/** The name of what a link holds, in this phone's language (a built-in's own name). */
async function sharedName(env) {
  if (env.kind === 'w' && env.lib) return t(`sw.${env.lib}.name`);
  if (env.kind === 'p' && env.lib) return t(`plan.${env.lib}.name`);
  if (env.kind === 'b' && env.lib) {
    const { libraryWorkout } = await import('../core/workouts.js');
    return libraryWorkout(env.lib, t)?.name ?? '';
  }
  return typeof env.d?.n === 'string' ? env.d.n : '';
}

/**
 * 2.10.5: what a shared link holds, as the read-only page shows it: its name, its facts ("About 10 min · 1 exercise ·
 * 3 sets"), its note, and its sections — a workout's blocks with each exercise (picture, dose; `ex` opens its how-to),
 * a bike workout's steps, a session's parts, a plan's description. Nothing is saved: the preview builders the add
 * sheets use, without the add.
 * @param {object} ctx
 * @param {object} env readEnvelope()
 * @returns {Promise<{ name: string, head: string, note: string, sections: { title: string|null, rest?: string|null,
 *   rows: { name: string, dose: string, fig?: string|null, ex?: string|null }[] }[] }>}
 */
async function sharedContent(ctx, env) {
  const lib = ctx.library?.get?.() ?? null;
  const name = await sharedName(env);
  const units = ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
  if (env.kind === 'w') {
    const preview = sharedWorkout(env, { library: lib, now: Date.now(), lang: uiLang(ctx), nameOf: (id) => t(`sw.${id}.name`),
      noteOf: (id) => t(`sw.${id}.note`), untitled: t('tab.workouts') });
    const m = workoutPage(preview, { equipment: lib?.equipment ?? null, defaults: ctx.settings?.strength ?? {}, units });
    return { name: name || preview.name, head: text(m.head), note: text(m.note) || '',
      sections: m.blocks.map((b) => ({ title: text(b.line), rest: b.rest ? text(b.rest) : null,
        rows: b.items.map((it) => ({ name: text(it.name), dose: text(it.dose), fig: it.fig ?? null,
          ex: typeof STRINGS[`ex.${it.ex}.name`] === 'string' ? it.ex : null })) })) };
  }
  if (env.kind === 'b') {
    const picker = await import('./workout-picker.js');
    const preview = sharedBikeWorkout(env, { custom: [], now: Date.now(), t, untitled: t('tab.workouts') });
    const resolved = resolveWorkout(preview, picker.usualLevel(ctx.settings));
    const { workoutSec } = await import('../core/workouts.js');
    const rows = picker.stepGroups(resolved.steps).flatMap((g) => g.steps.map((s) => {
      const c = picker.stepCells(s);
      return { name: g.times > 1 ? `${c.kind} · ×${g.times}` : c.kind, dose: [c.time, c.knob, c.cadence].filter(Boolean).join(' · ') };
    }));
    return { name: name || preview.name, head: t('goal.chip.time', { n: Math.round(workoutSec(resolved) / 60) }),
      note: preview.note || '', sections: [{ title: null, rows }] };
  }
  if (env.kind === 's') {
    const { libraryWorkout } = await import('../core/workouts.js');
    const preview = sharedCombo(env, { library: lib, custom: [], now: Date.now(), lang: uiLang(ctx), t,
      nameOf: (id) => t(`sw.${id}.name`), noteOf: (id) => t(`sw.${id}.note`), untitled: t('tab.workouts'),
      comboUntitled: t('combo.untitled') });
    const partName = (p) => {
      if (p.type === 'ride') return t('myplan.ride', { n: Math.round(p.sec / 60) });
      if (p.type === 'outdoor' && p.wid) return outdoorShareName(preview, p.wid);   // 3.1.1 its outdoor workout
      if (p.type === 'outdoor') return t(`combo.out.${p.sport}`, { n: Math.round(p.sec / 60) });   // 2.16.0
      if (p.type === 'strength') return preview.workouts.find((w) => w.id === p.id)?.name ?? t(`sw.${p.id}.name`);
      return preview.bikes.find((w) => w.id === p.id)?.name ?? libraryWorkout(p.id, t)?.name ?? p.id;
    };
    return { name: name || preview.combo.name, head: '', note: '', sections: [{ title: null,
      rows: preview.combo.parts.map((p, i) => ({ name: `${i + 1} · ${partName(p)}`, dose: t(partKindKey(p)), i })) }] };
  }
  if (env.kind === 'p' && !env.lib) {   // 3.3.1 a training plan of someone's own: its weeks
    const preview = ridePlanPreview(ctx, env);
    const shape = planShape(preview.plan);
    return { name: name || preview.plan.name, note: '',
      head: `${t('tp.weeks', { n: shape.weeks })} · ${t('tp.perWeek', { n: shape.perWeek })}`,
      sections: [{ title: null, rows: ridePlanWeeks(preview).map((w) => ({ name: w.name, dose: w.line })) }] };
  }
  const ready = readyPlanById(env.lib);
  const p = ready ?? planById(env.lib);
  const shape = p ? (ready ? readyShape(p) : planShape(p)) : null;
  return { name, head: shape ? t(ready ? 'plan.ready.facts' : 'plan.facts', { weeks: shape.weeks, n: shape.perWeek }) : '',
    note: p ? t(`plan.${p.id}.desc`) : '', sections: [] };
}

/**
 * 2.10.5 a friend's result, read only, as a page over the app (Back or ← closes it): what was done ("Done · Thu 3
 * Dec", the line), then what it is — a workout's exercises with their pictures and doses and, under each, what your
 * friend did; a bike workout's steps; a session's parts; a plan. Nothing is added; the ⋯ holds "Add this workout to
 * mine" ("Add this session to mine", "See this plan"), which opens the usual add sheet.
 */
async function doneSheet(ctx, env, onAdd) {
  const h = ctx.dom.h;
  const icon = ctx.dom.icon;
  let c;
  try {
    c = await sharedContent(ctx, env);
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const m = doneView(env, { units: ctx.settings?.units === 'imperial' ? 'imperial' : 'metric', nameOf: () => c.name });
  const didOf = (row) => m.rows.find((r) => (row.ex && r.e === row.ex) || r.name === row.name)?.line ?? null;
  const addKey = env.kind === 's' ? 'done.view.addSession' : env.kind === 'p' ? 'done.view.seePlan' : 'done.view.add';
  let close = () => {};
  const closers = new Set();
  const openMenu = () => {
    let shut = () => {};
    shut = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' }, h('button', { class: 'list-row', type: 'button',
      dataset: { fk: 'done-view-add' }, onClick: () => {
        shut('done');
        close('done');
        setTimeout(() => onAdd(), 0);   // after the page's own history step
      } }, icon('plus', 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(addKey))))), { title: c.name, cls: 'sheet--wp-menu' });
    closers.add(shut);
  };
  const exRow = (row) => {
    // 3.4: a session's part says what was done in it (by its place in the session)
    const did = env.kind === 'w' ? didOf(row) : env.done?.k === 'ses' && Number.isInteger(row.i)
      ? m.rows.find((r) => r.i === row.i)?.line ?? null : null;
    const fig = row.fig ? stillFigure(row.fig, { pose: 'clear' }) : null;
    const inner = [
      env.kind === 'w' && h('span', { class: ['wp-ex__fig', !fig && 'wp-ex__fig--icon'], 'aria-hidden': 'true' },
        fig ?? icon('dumbbell')),
      h('span', { class: 'list-row__main' },
        h('span', { class: 'list-row__title wp-ex__name' }, row.name),
        row.dose && h('span', { class: 'list-row__sub wp-ex__dose u-num' }, row.dose),
        did && h('span', { class: 'list-row__sub shared__did u-num' }, t('done.view.did', { sets: did }))),
      row.ex && icon('info', 'wp-ex__info'),
    ].filter(Boolean);
    return row.ex
      ? h('button', { class: 'list-row wp-ex', type: 'button', onClick: () => {
        const shut = openExerciseSheet(ctx, row.ex, { context: 'workout' });
        if (typeof shut === 'function') closers.add(shut);
      } }, inner)
      : h('div', { class: ['list-row', 'list-row--static', env.kind === 'w' && 'wp-ex'] }, inner);
  };
  const page = h('div', { class: 'page wp shared' },
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), dataset: { fk: 'done-view-back' },
        onClick: () => close('done') }, icon('arrow-left')),
      h('span', { class: 'topbar__title' }, t('done.view.title')),
      h('div', { class: 'topbar__actions' }, h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'),
        'aria-haspopup': 'dialog', dataset: { fk: 'done-view-menu' }, onClick: openMenu }, icon('more')))),
    h('div', { class: 'page__body wp-body' },
      h('header', { class: 'wp-headblock' },
        h('p', { class: 'overline shared__day' }, `${t('done.over')} · ${m.day}`),
        h('h1', { class: 'wp-title', tabindex: '-1' }, c.name),
        h('p', { class: 'shared__line u-num' }, m.line),
        h('p', { class: 'dq shared__lead' }, icon('info'), h('span', null, t('done.view.lead'))),
        c.head && h('p', { class: 'wp-head u-num' }, c.head),
        c.note && h('p', { class: 'wp-note' }, c.note)),
      ...c.sections.map((s) => h('section', { class: 'wp-block' },
        s.title && h('h2', { class: 'overline wp-block__title' }, s.title),
        h('div', { class: 'list wp-list' }, s.rows.map(exRow)),
        s.rest && h('p', { class: 'dq wp-rest' }, icon('clock'), h('span', null, s.rest)))),
      env.kind !== 'w' && env.done?.k !== 'ses' && m.rows.length > 0 && h('section', { class: 'wp-block' },
        h('div', { class: 'list wp-list' }, m.rows.map((r) => h('div', { class: 'list-row list-row--static' },
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, r.name),
            h('span', { class: 'list-row__sub u-num' }, r.line))))))));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(page, { base: true, cls: 'sheet--page', label: c.name,
    initialFocus: '.wp-title', onClose: () => { for (const f of closers) { try { f(); } catch { /* gone */ } } } });
  return close;
}

/**
 * 2.3.4: a link made by a newer Momentum. It is kept in this tab and opens by itself after the update; with an update
 * already waiting, "Update and open" applies it now.
 */
function newerRefusal(ctx, share) {
  let storage = null;
  try {
    storage = globalThis.sessionStorage;
  } catch { /* none */ }
  keepForUpdate(storage, share, { appVersion: ctx?.version ?? '', now: Date.now() });
  const h = ctx.dom.h;
  let close = () => {};
  const ready = ctx.update?.available === true && typeof ctx.update.apply === 'function';
  const actions = ready ? [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')),
    h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'share-update' }, onClick: () => {
      close('done');
      ctx.update.apply();
    } }, t('linkup.update')),
  ] : [h('button', { class: 'btn btn--primary', type: 'button', onClick: () => close('done') }, t('common.gotIt'))];
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([h('p', { class: 'share-lead share-err' }, t('share.err.newer')),
    h('p', { class: 'share-hint' }, t('linkup.kept'))], { title: t('share.err.title'), cls: 'sheet--share', actions });
  return close;
}

// ---- 2.3.4: bike workouts and plans -----------------------------------------------------------------------------------

/** The rider's usual knob level and knob size (as the Workouts sheet resolves a workout). */
async function knobOf(ctx) {
  const { usualLevel } = await import('./workout-picker.js');
  return usualLevel(ctx.settings);
}

/** A bike workout's link, or null (an error toast said so). */
async function bikeLink(ctx, workout) {
  try {
    const env = bikeEnvelope(workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx),
      base: (await knobOf(ctx)).base });
    return { name: workout.name, link: shareLink(await codeOf(env), appUrl()) };
  } catch (err) {
    console.warn('[share] bike workout not encoded', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
}

/**
 * 3.3.1: a plan's envelope — a built-in one by its id; one of yours inline, with your bike workouts in it.
 * @param {object} ctx
 * @param {string} planId
 */
async function anyPlanEnvelope(ctx, planId) {
  const opts = { appVersion: ctx?.version ?? '', lang: uiLang(ctx) };
  if (!isOwnPlanId(planId)) return planEnvelope(planId, opts);
  const custom = Array.isArray(ctx?.settings?.training?.custom) ? ctx.settings.training.custom : [];
  return ridePlanEnvelope(planById(planId), { ...opts, base: (await knobOf(ctx)).base,
    bike: (id) => custom.find((w) => w?.id === id) ?? null });
}

/** A plan's link, or null. */
async function planLink(ctx, planId) {
  try {
    const env = await anyPlanEnvelope(ctx, planId);
    const name = isOwnPlanId(planId) ? planById(planId)?.name || t('tp.untitled') : t(`plan.${planId}.name`);
    return { name, link: shareLink(await codeOf(env), appUrl()) };
  } catch (err) {
    console.warn('[share] plan not encoded', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
}

/**
 * 2.3.4: share a bike workout (a built-in or yours) or a training plan: the Android share sheet, else the link copied.
 * @param {object} ctx
 * @param {{ kind: 'b'|'p', workout?: object, planId?: string, qr?: boolean }} what qr: show the QR sheet instead
 */
export async function shareRide(ctx, { kind, workout = null, planId = null, qr = false }) {
  const made = kind === 'p' ? await planLink(ctx, planId) : await bikeLink(ctx, workout);
  if (!made) return null;
  if (qr) {
    const { openQrSheet } = await import('./qr-sheet.js');
    return openQrSheet(ctx, { title: made.name, link: made.link });
  }
  return sendLink(ctx, { title: made.name, link: made.link,
    message: t(kind === 'p' ? 'pshare.text' : 'bshare.text', { name: made.name }) });
}

/** The add sheet of a bike workout: its name, minutes and steps in this rider's knob levels; Add (never replaces). */
async function bikeAddSheet(ctx, env, note) {
  const picker = await import('./workout-picker.js');
  const knob = picker.usualLevel(ctx.settings);
  const custom = () => (Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : []);
  const build = () => sharedBikeWorkout(env, { custom: custom(), now: Date.now(), t, untitled: t('tab.workouts') });
  let preview;
  try {
    preview = build();
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const lines = picker.stepGroups(resolveWorkout(preview, knob).steps).flatMap((g) => g.steps.map((s) => {
    const c = picker.stepCells(s);
    return { name: g.times > 1 ? `${c.kind} · ×${g.times}` : c.kind, dose: [c.time, c.knob, c.cadence].filter(Boolean).join(' · ') };
  }));
  const rows = lines.slice(0, MAX_ROWS).map((r) => h('li', { class: 'share-ex' },
    h('span', { class: 'share-ex__name' }, r.name), h('span', { class: 'share-ex__dose u-num' }, r.dose)));
  const full = custom().length >= WORKOUT_LIMITS.custom;
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: full, dataset: { fk: 'share-add' },
    onClick: () => add() }, t('bshare.add'));
  const add = async () => {
    addBtn.disabled = true;
    let w = null;
    try {
      w = build();
      const r = addSharedBikeWorkout(custom(), w);
      if (!r.added) throw Object.assign(new Error('full'), { code: 'full' });
      await ctx.saveSettings({ training: { custom: r.list } });
    } catch (err) {
      console.warn('[share] bike workout not added', err);
      ctx.ui?.toast?.(t(err?.code === 'full' ? 'bshare.full' : 'err.generic'), { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('bshare.added'), { icon: 'check' });
    setTimeout(() => picker.openWorkoutsSheet(ctx, { workoutId: w.id }), 0);
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('bshare.lead')),
    h('h3', { class: 'share-name' }, preview.name),
    h('p', { class: 'share-head u-num' }, picker.workoutMeta(preview, knob)),
    preview.note && h('p', { class: 'share-desc' }, preview.note),
    h('ul', { class: 'share-list' }, rows),
    lines.length > MAX_ROWS && h('p', { class: 'share-more' }, t('share.more', { n: lines.length - MAX_ROWS })),
    full && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('bshare.full'))),
  ].filter(Boolean), { title: t('bshare.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')), addBtn] });
  return close;
}

/** The add sheet of a plan: its name, weeks and rides a week; See the plan (the plan sheet, where it starts). */
async function planAddSheet(ctx, env, note) {
  if (!env.lib) return ridePlanAddSheet(ctx, env, note);   // 3.3.1 a training plan of someone's own
  const ready = readyPlanById(env.lib);   // 2.9.0: a ready-made mixed plan becomes a plan of yours, beside any other
  const p = ready ?? planById(env.lib);
  if (!p) return refusal(ctx, 'share.err.newer');
  const h = ctx.dom.h;
  const shape = ready ? readyShape(p) : planShape(p);
  const followed = ctx.settings?.training?.plan?.id ?? null;
  const other = !ready && followed && followed !== p.id && planById(followed) ? followed : null;
  let close = () => {};
  const open = async () => {
    close('done');
    const { openPlanSheet } = await import('./training-plan.js');
    openPlanSheet(ctx, { planId: p.id });
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('pshare.lead')),
    h('h3', { class: 'share-name' }, t(`plan.${p.id}.name`)),
    h('p', { class: 'share-head u-num' }, t(ready ? 'plan.ready.facts' : 'plan.facts', { weeks: shape.weeks,
      n: shape.perWeek })),
    h('p', { class: 'share-desc' }, t(`plan.${p.id}.desc`)),
    ready?.bike && ctx.settings?.activities?.bike === false && h('p', { class: 'dq share-needs' }, ctx.dom.icon('info'),
      h('span', null, t('plan.ready.needsBike'))),
    other && h('p', { class: 'dq share-needs' }, ctx.dom.icon('info'),
      h('span', null, t('pshare.following', { name: planById(other)?.name || t(`plan.${other}.name`) }))),   // 3.3 yours
  ].filter(Boolean), { title: t('pshare.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')),
    h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'share-plan' }, onClick: open },
      t('pshare.open'))] });
  return close;
}

// ---- 3.3.1: a training plan of someone's own -----------------------------------------------------------------------

/** 3.3.1: what a shared training plan of someone's own would add here (nothing saved). */
function ridePlanPreview(ctx, env) {
  const custom = Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : [];
  return sharedRidePlan(env, { rideplans: ctx.library?.get?.()?.rideplans ?? [], custom, now: Date.now(), t,
    untitled: t('tab.workouts'), planUntitled: t('tp.untitled') });
}

/** 3.3.1: its weeks in words, "Week 1" · "Easy 20 min · Pyramid · Hills" (the sender's bike workouts by name). */
function ridePlanWeeks(preview) {
  const name = (r) => {
    if (r.kind === 'library') return libraryWorkout(r.id, t)?.name ?? r.id;
    if (r.kind === 'mine') return preview.bikes.find((b) => b.id === r.id)?.name ?? t('plan.wo.steady', { n: r.min });
    return t(r.kind === 'easy' ? 'plan.wo.easy' : 'plan.wo.steady', { n: r.min });
  };
  return preview.plan.weeks.map((rides, i) => ({ name: t('plan.weekN', { n: i + 1 }), line: rides.map(name).join(' · ') }));
}

/**
 * 3.3.1: the add sheet of a training plan of someone's own: its name, weeks and rides a week, every week's rides; Add
 * to my training plans (with the bike workouts of theirs in it, as new ones of yours), then its page, where it starts.
 */
async function ridePlanAddSheet(ctx, env, note) {
  let preview;
  try {
    preview = ridePlanPreview(ctx, env);
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const custom = () => (Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : []);
  const weeks = ridePlanWeeks(preview);
  const shape = planShape(preview.plan);
  const noRoom = (ctx.library?.get?.()?.rideplans?.length ?? 0) >= OWN_PLAN_LIMITS.plans
    ? t('tp.full', { n: OWN_PLAN_LIMITS.plans })
    : custom().length + preview.bikes.length > WORKOUT_LIMITS.custom ? t('mshare.noRoom') : null;
  const bikeOff = ctx.settings?.activities?.bike === false;
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: !!noRoom,
    dataset: { fk: 'share-add' }, onClick: () => add() }, t('tp.share.add'));
  const add = async () => {
    addBtn.disabled = true;
    let made = null;
    try {
      made = ridePlanPreview(ctx, env);
      await ctx.library.update((l) => {
        const r = putRidePlan(l.rideplans ?? [], made.plan);
        if (!r.saved) throw Object.assign(new Error('full'), { code: 'full' });
        l.rideplans = r.list;
      });
      if (made.bikes.length) await ctx.saveSettings({ training: { custom: [...made.bikes, ...custom()] } });
    } catch (err) {
      console.warn('[share] training plan not added', err);
      ctx.ui?.toast?.(err?.code === 'full' ? t('tp.full', { n: OWN_PLAN_LIMITS.plans })
        : t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('tp.share.added', { name: made.plan.name }), { icon: 'check' });
    const { openPlanSheet } = await import('./training-plan.js');
    openPlanSheet(ctx, { planId: made.plan.id, view: 'overview' });
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('pshare.lead')),
    h('h3', { class: 'share-name' }, preview.plan.name),
    h('p', { class: 'share-head u-num' }, `${t('tp.weeks', { n: shape.weeks })} · ${t('tp.perWeek', { n: shape.perWeek })}`),
    h('ul', { class: 'share-list' }, weeks.slice(0, MAX_ROWS).map((w) => h('li', { class: 'share-ex' },
      h('span', { class: 'share-ex__name' }, w.name), h('span', { class: 'share-ex__dose' }, w.line)))),
    weeks.length > MAX_ROWS && h('p', { class: 'share-more' }, t('share.more', { n: weeks.length - MAX_ROWS })),
    preview.bikes.length > 0 && h('p', { class: 'share-hint' }, t('mshare.withOwn')),
    bikeOff && h('p', { class: 'dq share-needs' }, ctx.dom.icon('info'), h('span', null, t('plan.ready.needsBike'))),
    noRoom && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, noRoom)),
  ].filter(Boolean), { title: t('pshare.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')), addBtn] });
  return close;
}

// ---- 2.4.1: plans of your own --------------------------------------------------------------------------------------

/**
 * Share one of your plans (its own workouts travel inside): the Android share sheet, else the link copied; or its QR.
 * @param {object} ctx
 * @param {object} plan kv 'library'.plans entry
 * @param {{ qr?: boolean }} [opts]
 */
export async function shareMyPlan(ctx, plan, { qr = false, file = false } = {}) {
  let made;
  try {
    const { planLookups } = await import('./up-next.js');
    const lk = planLookups(ctx);
    const env = myPlanEnvelope(plan, { strength: lk.strength, bike: lk.bike, session: lk.session, outdoor: lk.outdoor,
      appVersion: ctx?.version ?? '',
      lang: uiLang(ctx), equipment: ctx?.library?.get?.()?.equipment ?? null, base: (await knobOf(ctx)).base });
    made = { name: plan.name, link: shareLink(await codeOf(env), appUrl()) };
  } catch (err) {
    console.warn('[share] plan not encoded', err);
    ctx?.ui?.toast?.(t(err?.reason === 'invalid' ? 'mshare.empty' : 'err.generic'), { kind: 'error' });
    return null;
  }
  if (qr) {
    const { openQrSheet } = await import('./qr-sheet.js');
    return openQrSheet(ctx, { title: made.name, link: made.link });
  }
  const what = { title: made.name, link: made.link, message: t('mshare.text', { name: made.name }) };
  return file ? saveShareFile(ctx, { kind: 'plan', ...what }) : sendLink(ctx, what);
}

/** The add sheet of a plan of someone's own: its name, what and when; Add to my plans (with their own workouts). */
async function myPlanAddSheet(ctx, env, note) {
  const { ruleText } = await import('./up-next.js');
  const { libraryWorkout } = await import('../core/workouts.js');
  const custom = () => (Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : []);
  const build = () => sharedMyPlan(env, { library: ctx.library?.get?.() ?? null, custom: custom(), now: Date.now(),
    lang: uiLang(ctx), t, nameOf: (id) => t(`sw.${id}.name`), noteOf: (id) => t(`sw.${id}.note`),
    untitled: t('tab.workouts'), planUntitled: t('myplan.untitled'), comboUntitled: t('combo.untitled') });
  let preview;
  try {
    preview = build();
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const lib = ctx.library?.get?.() ?? null;
  const whatName = (what) => {
    if (what.type === 'ride') return t('myplan.ride', { n: Math.round(what.sec / 60) });
    if (what.type === 'strength') return preview.workouts.find((w) => w.id === what.id)?.name ?? t(`sw.${what.id}.name`);
    if (what.type === 'session') return preview.sessions.find((c) => c.id === what.id)?.name ?? t('combo.untitled');
    if (what.type === 'outdoor') return outdoorShareName(preview, what.id);   // 3.1.1
    return preview.bikes.find((w) => w.id === what.id)?.name ?? libraryWorkout(what.id, t)?.name ?? what.id;
  };
  const rows = preview.plan.entries.slice(0, MAX_ROWS).map((e) => h('li', { class: 'share-ex' },
    h('span', { class: 'share-ex__name' }, whatName(e.what)), h('span', { class: 'share-ex__dose' }, ruleText(e.rule))));
  const noRoom = (lib?.plans?.length ?? 0) >= MY_PLAN_LIMITS.plans ? 'myplan.full'
    : (lib?.combos?.length ?? 0) + preview.sessions.length > COMBO_LIMITS.combos ? 'combo.full'
      : isFull([...(lib?.workouts ?? []), ...preview.workouts.slice(1)]) && preview.workouts.length > 0 ? 'mshare.noRoom'
      : custom().length + preview.bikes.length > WORKOUT_LIMITS.custom ? 'mshare.noRoom'
        : outdoorNoRoom(lib, preview) ? 'mshare.noRoom' : null;
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: !!noRoom,
    dataset: { fk: 'share-add' }, onClick: () => add() }, t('mshare.add'));
  const add = async () => {
    addBtn.disabled = true;
    let made = null;
    try {
      made = build();
      await ctx.library.update((l) => {
        let ws = l.workouts ?? [];
        let xs = l.exercises ?? [];   // 2.9.2: their own exercises join Your own exercises
        for (const w of [...made.workouts].reverse()) {
          const ad = adoptOwnExercises(xs, w);
          const r = addSharedWorkout(ws, ad.workout);
          if (!r.added) throw Object.assign(new Error('full'), { code: 'full' });
          ws = r.list;
          xs = ad.exercises;
        }
        l.exercises = xs;
        let cs = l.combos ?? [];   // 2.4.4: the plan's sessions, as new sessions of yours
        for (const c of [...made.sessions].reverse()) {
          const rc = putCombo(cs, c);
          if (!rc.saved) throw Object.assign(new Error('full'), { code: 'full' });
          cs = rc.list;
        }
        const r = putPlan(l.plans ?? [], made.plan);
        if (!r.saved) throw Object.assign(new Error('full'), { code: 'full' });
        l.workouts = ws;
        l.combos = cs;
        l.plans = r.list;
        l.outdoor = withOutdoor(l.outdoor, made.newOutdoor);   // 3.1.1
      });
      if (made.bikes.length) await ctx.saveSettings({ training: { custom: [...made.bikes, ...custom()] } });
    } catch (err) {
      console.warn('[share] plan not added', err);
      ctx.ui?.toast?.(t(err?.code === 'full' ? 'mshare.noRoom' : err?.code === 'readonly' ? 'wt.kit.readonly'
        : 'err.generic'), { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('mshare.added'), { icon: 'check' });
    ctx.router?.go?.(`#/myplan/${encodeURIComponent(made.plan.id)}`);
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('mshare.lead')),
    h('h3', { class: 'share-name' }, preview.plan.name),
    h('ul', { class: 'share-list' }, rows),
    preview.plan.entries.length > MAX_ROWS && h('p', { class: 'share-more' },
      t('share.more', { n: preview.plan.entries.length - MAX_ROWS })),
    (preview.workouts.length + preview.bikes.length + (preview.newOutdoor?.length ?? 0)) > 0
      && h('p', { class: 'share-hint' }, t('mshare.withOwn')),
    noRoom && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t(noRoom))),
  ].filter(Boolean), { title: t('mshare.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')), addBtn] });
  return close;
}

// ---- 2.4.4: sessions -------------------------------------------------------------------------------------------------

/**
 * Share one of your sessions (its own workouts travel inside): the Android share sheet, else the link copied; or its
 * QR code.
 * @param {object} ctx
 * @param {object} combo kv 'library'.combos entry
 * @param {{ qr?: boolean }} [opts]
 */
export async function shareCombo(ctx, combo, { qr = false, file = false } = {}) {
  let made;
  try {
    const { planLookups } = await import('./up-next.js');
    const lk = planLookups(ctx);
    const env = comboEnvelope(combo, { strength: lk.strength, bike: lk.bike, outdoor: lk.outdoor, appVersion: ctx?.version ?? '',
      lang: uiLang(ctx), equipment: ctx?.library?.get?.()?.equipment ?? null, base: (await knobOf(ctx)).base });
    made = { name: combo.name, link: shareLink(await codeOf(env), appUrl()) };
  } catch (err) {
    console.warn('[share] session not encoded', err);
    ctx?.ui?.toast?.(t(err?.reason === 'invalid' ? 'combo.share.empty' : 'err.generic'), { kind: 'error' });
    return null;
  }
  if (qr) {
    const { openQrSheet } = await import('./qr-sheet.js');
    return openQrSheet(ctx, { title: made.name, link: made.link });
  }
  const what = { title: made.name, link: made.link, message: t('combo.share.text', { name: made.name }) };
  return file ? saveShareFile(ctx, { kind: 'session', ...what }) : sendLink(ctx, what);
}

/** A shared session part's kind word: Strength, Bike or (2.16.0) Outside. */
const partKindKey = (p) => (p?.type === 'strength' ? 'combo.share.strength' : p?.type === 'outdoor' ? 'combo.share.outdoor'
  : 'combo.share.bike');

/** The add sheet of someone's session: its name and parts; Add to my sessions (with their own workouts). */
async function comboAddSheet(ctx, env, note) {
  const { libraryWorkout } = await import('../core/workouts.js');
  const custom = () => (Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : []);
  const build = () => sharedCombo(env, { library: ctx.library?.get?.() ?? null, custom: custom(), now: Date.now(),
    lang: uiLang(ctx), t, nameOf: (id) => t(`sw.${id}.name`), noteOf: (id) => t(`sw.${id}.note`),
    untitled: t('tab.workouts'), comboUntitled: t('combo.untitled') });
  let preview;
  try {
    preview = build();
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const lib = ctx.library?.get?.() ?? null;
  const bikeOff = ctx.settings?.activities?.bike === false;
  const partName = (p) => {
    if (p.type === 'ride') return t('myplan.ride', { n: Math.round(p.sec / 60) });
    if (p.type === 'outdoor' && p.wid) return outdoorShareName(preview, p.wid);   // 3.1.1 its outdoor workout
    if (p.type === 'outdoor') return t(`combo.out.${p.sport}`, { n: Math.round(p.sec / 60) });   // 2.16.0
    if (p.type === 'strength') return preview.workouts.find((w) => w.id === p.id)?.name ?? t(`sw.${p.id}.name`);
    return preview.bikes.find((w) => w.id === p.id)?.name ?? libraryWorkout(p.id, t)?.name ?? p.id;
  };
  const rows = preview.combo.parts.map((p, i) => h('li', { class: 'share-ex' },
    h('span', { class: 'share-ex__name' }, `${i + 1} · ${partName(p)}`),
    h('span', { class: 'share-ex__dose' }, t(partKindKey(p)))));
  const noRoom = (lib?.combos?.length ?? 0) >= COMBO_LIMITS.combos ? 'combo.full'
    : isFull([...(lib?.workouts ?? []), ...preview.workouts.slice(1)]) && preview.workouts.length > 0 ? 'combo.share.noRoom'
      : custom().length + preview.bikes.length > WORKOUT_LIMITS.custom ? 'combo.share.noRoom'
        : outdoorNoRoom(lib, preview) ? 'combo.share.noRoom' : null;
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: !!noRoom,
    dataset: { fk: 'share-add' }, onClick: () => add() }, t('combo.share.add'));
  const add = async () => {
    addBtn.disabled = true;
    let made = null;
    try {
      made = build();
      await ctx.library.update((l) => {
        let ws = l.workouts ?? [];
        let xs = l.exercises ?? [];   // 2.9.2: their own exercises join Your own exercises
        for (const w of [...made.workouts].reverse()) {
          const ad = adoptOwnExercises(xs, w);
          const r = addSharedWorkout(ws, ad.workout);
          if (!r.added) throw Object.assign(new Error('full'), { code: 'full' });
          ws = r.list;
          xs = ad.exercises;
        }
        l.exercises = xs;
        const r = putCombo(l.combos ?? [], made.combo);
        if (!r.saved) throw Object.assign(new Error('full'), { code: 'full' });
        l.workouts = ws;
        l.combos = r.list;
        l.outdoor = withOutdoor(l.outdoor, made.newOutdoor);   // 3.1.1
      });
      if (made.bikes.length) await ctx.saveSettings({ training: { custom: [...made.bikes, ...custom()] } });
    } catch (err) {
      console.warn('[share] session not added', err);
      ctx.ui?.toast?.(t(err?.code === 'full' ? 'combo.share.noRoom' : err?.code === 'readonly' ? 'wt.kit.readonly'
        : 'err.generic'), { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('combo.share.added'), { icon: 'check' });
    ctx.router?.go?.(`#/combo/${encodeURIComponent(made.combo.id)}`);
  };
  const withBike = preview.combo.parts.some((p) => p.type === 'ride' || p.type === 'bike');   // 2.16.0: outside needs none
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('combo.share.lead')),
    h('h3', { class: 'share-name' }, preview.combo.name),
    h('ul', { class: 'share-list' }, rows),
    (preview.workouts.length + preview.bikes.length + (preview.newOutdoor?.length ?? 0)) > 0
      && h('p', { class: 'share-hint' }, t('combo.share.withOwn')),
    bikeOff && withBike && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('combo.why.needsBike'))),
    noRoom && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t(noRoom))),
  ].filter(Boolean), { title: t('combo.share.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')), addBtn] });
  return close;
}

// ---- 3.1.1: outdoor workouts ---------------------------------------------------------------------------------------

/** The name of a shared plan's or session's outdoor workout: yours-to-be (new), else the ready-made one's. */
function outdoorShareName(preview, id) {
  const made = (preview.newOutdoor ?? []).find((w) => w.id === id);
  if (made) return made.name;
  const ready = readyOutdoorById(id);
  return ready ? outdoorWorkoutName(ready) : id;
}

/** Whether a shared plan's or session's outdoor workouts would not fit among yours. */
function outdoorNoRoom(lib, preview) {
  return (lib?.outdoor?.length ?? 0) + (preview.newOutdoor?.length ?? 0) > OUTDOOR_WORKOUT_LIMITS.own;
}

/** Your outdoor workouts with the new ones first (never replacing one). */
function withOutdoor(list, added) {
  let out = Array.isArray(list) ? list : [];
  for (const w of [...(added ?? [])].reverse()) {
    const r = addSharedOutdoorWorkout(out, w);
    if (!r.added) throw Object.assign(new Error('full'), { code: 'full' });
    out = r.list;
  }
  return out;
}

/**
 * 3.1.1: share an outdoor workout (yours, or a ready-made one): the Android share sheet, else the link copied.
 * @param {object} ctx
 * @param {object} workout
 */
export async function shareOutdoor(ctx, workout) {
  let made;
  try {
    const env = outdoorEnvelope(workout, { appVersion: ctx?.version ?? '', lang: uiLang(ctx) });
    made = { name: outdoorWorkoutName(workout), link: shareLink(await codeOf(env), appUrl()) };
  } catch (err) {
    console.warn('[share] outdoor workout not encoded', err);
    ctx?.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return null;
  }
  return sendLink(ctx, { title: made.name, link: made.link, message: t('oshare.text', { name: made.name }) });
}

/** The add sheet of an outdoor workout: its name, length and steps; Add to my outdoor workouts (never replaces). */
async function outdoorAddSheet(ctx, env, note) {
  const own = () => (Array.isArray(ctx.library?.get?.()?.outdoor) ? ctx.library.get().outdoor : []);
  const build = () => sharedOutdoorWorkout(env, { own: own(), now: Date.now(), t, untitled: t('ow.row.label') });
  let preview;
  try {
    preview = build();
  } catch (err) {
    return refusal(ctx, errorKey(err));
  }
  const h = ctx.dom.h;
  const units = ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
  const rows = preview.steps.slice(0, MAX_ROWS).map((s, i) => h('li', { class: 'share-ex' },
    h('span', { class: 'share-ex__name' }, `${i + 1} · ${stepText(s, preview.sport, units)}`)));
  const full = own().length >= OUTDOOR_WORKOUT_LIMITS.own;
  let close = () => {};
  const addBtn = h('button', { class: 'btn btn--primary', type: 'button', disabled: full, dataset: { fk: 'share-add' },
    onClick: () => add() }, t('oshare.add'));
  const add = async () => {
    addBtn.disabled = true;
    let w = null;
    try {
      w = build();
      await ctx.library.update((l) => {
        const r = addSharedOutdoorWorkout(l.outdoor ?? [], w);
        if (!r.added) throw Object.assign(new Error('full'), { code: 'full' });
        l.outdoor = r.list;
      });
    } catch (err) {
      console.warn('[share] outdoor workout not added', err);
      ctx.ui?.toast?.(t(err?.code === 'full' ? 'ow.full' : err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'),
        { kind: 'error' });
      addBtn.disabled = false;
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('oshare.added'), { icon: 'check' });
    ctx.router?.go?.(`#/outdoor?w=${encodeURIComponent(w.id)}`);
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, t('oshare.lead')),
    h('h3', { class: 'share-name' }, preview.name),
    h('p', { class: 'share-head u-num' }, `${t(`out.sport.${preview.sport}`)} · ${outdoorWorkoutMeta(preview, units)}`),
    h('ul', { class: 'share-list' }, rows),
    preview.steps.length > MAX_ROWS && h('p', { class: 'share-more' }, t('share.more', { n: preview.steps.length - MAX_ROWS })),
    full && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('ow.full'))),
  ].filter(Boolean), { title: t('oshare.title'), cls: 'sheet--share', actions: [
    h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')), addBtn] });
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
  const fail = (key) => {
    err.textContent = t(key);
    err.hidden = false;
  };
  // 2.9.2: a shared file (≤ 256 KiB, checked before it is read) opens as its link would: the preview, then Add
  const picker = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true, tabindex: '-1',
    'aria-hidden': 'true', dataset: { fk: 'share-file-input' } });
  picker.addEventListener('change', async () => {
    const f = picker.files?.[0];
    picker.value = '';
    if (!f) return;
    if (!(f.size <= SHARE_CAPS.file)) {
      fail('share.file.tooBig');
      return;
    }
    let found;
    try {
      found = readShareFile(await f.text());
    } catch (e) {
      fail(e instanceof ShareError ? errorKey(e) : 'share.file.unreadable');
      return;
    }
    if (found.why) {
      fail(found.why === 'backup' ? 'share.file.backup' : 'share.file.none');
      return;
    }
    close('done');
    const note = found.codes.length > 1 ? t('share.paste.found', { n: found.codes.length }) : null;
    setTimeout(() => openAddSheet(ctx, found.codes[0], { note }), 0);
  });
  const choose = h('button', { class: 'btn btn--ghost btn--block share-file', type: 'button',
    dataset: { fk: 'share-file' }, onClick: () => picker.click() }, ctx.dom.icon('download'), t('share.file.choose'));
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
    choose, picker,
  ], { title: t('share.paste.title'), cls: 'sheet--share', initialFocus: field,
    actions: [h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'share-show' }, onClick: show },
        t('share.paste.show'))] });
  return close;
}
