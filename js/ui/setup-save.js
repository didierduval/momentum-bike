// Saving the setup (4.9, ARCHITECTURE §10 D72, docs/health/setup.md). One tap saves the whole plan: the workouts and the
// plan first, all or nothing, then every setting in one go, then the logs (a weigh-in, a height, vitamins, blood results).
// The reminders come last and only after that tap: the Android app posts them itself and asks once whether it may; what
// it does not keep, and all of them in a browser, goes into the phone's calendar as one file. Leaving in the middle keeps
// what the app needs to speak to this person rightly: units, age, height, weight, and that a plan has to be gentle or to
// leave exercises out.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { ICS_MIME, icsEvents, reminderEvent } from '../core/calendar.js';
import { SETUP_KV, intoLibrary, personFrom, setupChanges } from '../core/setup.js';
import { slotEvent } from '../core/tracker-calendar.js';
import { remindTimes } from '../core/water.js';
import { withEntry } from '../core/weight.js';
import { FAST_REMINDERS } from './fasting-sheets.js';
import { downloadFile, reminderTexts, weighInTexts } from './reminders.js';
import { saveFailed } from './tracker-parts.js';
import { trackerUrl } from './tracker-reminders.js';
import { convertAutoLapKm } from './views/settings.js';

/** The setup's reminders as the app keeps them by name (js/ui/phone-reminders.js); the workouts' has none. */
const PHONE_NAME = Object.freeze({ vitamins: 'supplements', weigh: 'weigh-in', water: 'water' });

/** Which of the setup's reminders this phone posts already. @param {object} ctx @returns {string[]} */
export const ringingNow = (ctx) => Object.keys(PHONE_NAME).filter((id) => ctx.phone?.reminders?.on(PHONE_NAME[id]));

const libraryFailed = (ctx, err) => {
  console.error('[setup] library not saved', err);
  ctx.ui.toast(t({ full: 'setup.row.week.full', 'too-big': 'wt.kit.full', readonly: 'wt.kit.readonly' }[err?.code] ?? 'err.generic'), { kind: 'error' });
};

/**
 * Save a plan. @param {object} ctx @param {ReturnType<typeof import('../core/setup.js').makePlan>} plan @param {{ now?: number }} [o]
 * @returns {Promise<{ calendar: object[], without: object, blocked: boolean }|null>} calendar: the reminders this phone does
 *   not post itself, for a calendar file; without (4.17.1): the settings to go back to when the file is not taken; blocked: Android has notifications off; null: nothing was saved (a toast said why)
 */
export async function saveSetup(ctx, plan, { now = Date.now() } = {}) {
  const { health, weights, library } = ctx;
  const before = ctx.settings;
  const first = before.onboarded !== true;
  const c = setupChanges(plan, { settings: before, library: library.get(), weights: weights.get(), heights: health.heights.entries(), people: health.people.entries(), now });
  const kept = structuredClone(library.get());
  const touched = c.library.plan !== null || c.library.equipment !== null;
  if (touched) {
    try {
      await library.update((lib) => {
        if (!intoLibrary(lib, c.library)) throw Object.assign(new Error('a list of the library is full'), { code: 'full' });
      });
    } catch (err) {
      libraryFailed(ctx, err);
      return null;
    }
  }
  const { birthDate, kg, units } = plan.answers;
  try {
    await ctx.saveSettings({ ...c.patch, onboarded: true, profileSkipped: birthDate === null && kg === null && (first || before.profileSkipped),
      ...(units && units !== before.units ? { ride: { autoLapKm: convertAutoLapKm(before.ride.autoLapKm, units) } } : {}) });
  } catch (err) {
    console.error('[setup] settings not saved', err);
    if (touched) await library.update(() => kept).catch((e) => console.error('[setup] library not put back', e));
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
    return null;
  }
  // the logs: each on its own, so that one that cannot be written (saved by a newer Momentum) takes nothing with it
  let failed = null;
  const put = (job) => job().catch((err) => { failed ??= err; });
  if (c.weighIn) await put(() => weights.update((r) => withEntry(r, c.weighIn)));
  if (c.height) await put(() => health.heights.put(c.height));
  for (const x of c.supplements) await put(() => health.supplements.put(x));
  for (const x of c.labs) await put(() => health.labs.put(x));
  if (failed) saveFailed(ctx, failed);
  await ctx.db.kv.delete(SETUP_KV).catch((err) => console.warn('[setup] draft not removed', err));
  await quietFasting(ctx, plan);
  return remind(ctx, c.reminders, before);
}

/** 4.17.1: no fasting in the plan (pregnant, ill, not wanted): the phone stops telling them to fast. One that runs is left alone. */
async function quietFasting(ctx, plan) {
  const row = plan.rows.find((r) => r.id === 'fasting');
  const phone = ctx.phone?.reminders;
  if (!phone || !(row ? row.on && row.next === null : plan.person.doctor)) return;   // no row: it is off Today already
  for (const name of FAST_REMINDERS) if (phone.on(name)) await phone.set(name, false);
}

/** Hand the reminders on. Android's question about notifications comes once, with the first of them. */
async function remind(ctx, items, before) {
  const { phone } = ctx;
  const g = before.goals;
  const same = (a, b) => a.time === b.time && a.days.join() === b.days.join();
  const calendar = [];
  const without = {};
  let ask = true;
  let blocked = false;
  for (const x of items) {
    const name = PHONE_NAME[x.id] ?? null;
    if (name ? phone?.reminders : phone?.canRemind?.()) {
      if (x.on) {
        const answer = await (name ? phone.reminders.set(name, true, { ask }) : phone.remindHere({ days: x.days, time: x.time }));
        ask = false;
        blocked ||= answer?.notify === false;
      } else if (name && phone.reminders.on(name)) await phone.reminders.set(name, false);
    } else if (x.on) {   // in a calendar already, and unchanged: not once more
      const there = x.id === 'train' ? same(g.reminders, x) : x.id === 'weigh' ? same(g.weighIn, x)
        : x.id === 'water' ? x.was && JSON.stringify(before.health.water.remind) === JSON.stringify({ from: x.from, to: x.to, every: x.every }) : x.was;
      if (!there) {
        calendar.push(x);
        // what the calendar holds without the file: the reminder of before, or none
        if (x.id === 'train') without.goals = { ...without.goals, reminders: g.reminders };
        else if (x.id === 'weigh') without.goals = { ...without.goals, weighIn: g.weighIn };
        else if (x.id === 'water') without.health = { water: { remind: before.health.water.remind } };
      }
    }
  }
  return { calendar, without, blocked };
}

/** The reminders as one calendar file. @param {object[]} items saveSetup().calendar @param {object} settings @param {Date} now @returns {string|null} */
export function remindersFile(items, settings, now = new Date()) {
  const href = globalThis.location?.href;
  const page = (hash, title) => ({ title, alarm: title, details: t('remind.event.details', { url: trackerUrl(href, hash) }) });
  const events = items.flatMap((x) => {
    if (x.id === 'train') return [{ ...reminderEvent(x, now), ...reminderTexts(href, settings.goals.remindText) }];
    if (x.id === 'weigh') return [{ ...reminderEvent(x, now), ...weighInTexts(href) }];
    if (x.id === 'water') return remindTimes(x).map((time) => ({ ...slotEvent({ time }, now), ...page('#/water', t('water.remind.event')) }));
    return [{ ...slotEvent({ time: x.time }, now), ...page('#/supplements', t('supp.remind.event')) }];
  });
  const id = () => `${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}@momentum`;
  return icsEvents(events.map(({ url, ...e }) => ({ ...e, uid: id() })), { now, url: trackerUrl(href, '') });
}

/**
 * The plan is saved: a short message, or a sheet when something is left to do — the calendar file for the reminders,
 * Momentum on the home screen. 4.17.1: in a browser, reminders whose file was not taken are off again, as nothing would
 * remind (Set up my goals offers the file anew). @param {object} ctx
 * @param {{ calendar: object[], without?: object, blocked: boolean }} done saveSetup()
 * @param {{ again: boolean }} o @returns {Promise<void>} once the sheet has gone, at once without one
 */
export function openAllSet(ctx, { calendar, without = {}, blocked }, { again }) {
  const { install } = ctx;
  const canInstall = !again && install?.canPrompt === true && !install.installed;
  const said = t(again ? 'setup.saved' : 'setup.ready');
  if (!calendar.length && !canInstall && !blocked) {
    ctx.ui.toast(said, { icon: 'check' });
    return Promise.resolve();
  }
  const line = (ic, text) => h('p', { class: 'dq' }, icon(ic), h('span', null, text));
  let taken = false;
  const closed = async () => {
    if (taken || ctx.phone || !Object.keys(without).length) return;
    const { water } = ctx.settings.health;
    await ctx.saveSettings({ ...without, ...(without.health ? { health: { water: { ...water, ...without.health.water } } } : {}) })
      .catch((err) => console.error('[setup] reminders not put back', err));
  };
  const file = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'set-calendar' }, onClick: () => {
    const text = remindersFile(calendar, ctx.settings);
    if (!text) return;
    downloadFile(text, t('remind.file'), ICS_MIME);
    taken = true;
    file.className = 'btn btn--ghost';
    ctx.ui.toast(t('remind.saved'));
  } }, icon('calendar'), t('setup.done.calendar'));
  const add = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'set-install' }, onClick: async () => {
    await Promise.resolve(install.prompt()).catch((err) => console.error('[setup] install prompt', err));
    if (!install.canPrompt || install.installed) add.remove();
  } }, icon('install'), t('onb.3.installBtn'));
  return new Promise((resolve) => {
    const done = h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'set-done' }, onClick: () => close() }, t('common.done'));
    const close = ctx.ui.sheet(h('div', { class: 'stack' },
      calendar.length > 0 && line('calendar', t('setup.done.calendar.why')), blocked && line('warning', t('remind.here.blocked')), canInstall && line('install', t('onb.3.install'))),
    { title: said, actions: [calendar.length > 0 && file, canInstall && add, done].filter(Boolean), onClose: () => closed().then(resolve) });
  });
}

/**
 * The rider leaves before the end: what they said about themselves is kept, and the app is open to them.
 * @param {object} ctx @param {object} a the answers so far @param {{ now?: number }} [o]
 */
export function saveBasics(ctx, a, { now = Date.now() } = {}) {
  const { settings } = ctx;
  const p = personFrom(a, { settings, weights: ctx.weights.get(), now });
  const { birthDate, birthYear, sex, heightCm, heightSet, weightKg, lifestyle } = p.profile;
  const units = a.units ?? settings.units;
  return ctx.saveSettings({ onboarded: true, profileSkipped: a.birthDate === null && a.kg === null, units,
    ...(units !== settings.units ? { ride: { autoLapKm: convertAutoLapKm(settings.ride.autoLapKm, units) } } : {}),
    profile: { birthDate, birthYear, sex, heightCm, heightSet, weightKg, lifestyle },
    ...(p.gentle || p.leftOut ? { health: { setup: { ...settings.health.setup, gentle: p.gentle, leftOut: p.leftOut } } } : {}) });
}
