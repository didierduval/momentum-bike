// Challenges with friends (2.3.2 H2; PLAN §7.3–7.5, UX_SPEC §9.30): the CHALLENGES section of the Workouts tab, the
// New challenge sheet ("Just for me" keeps it on this phone; "Create and share" opens the send sheet on its page),
// the send sheet (a challenge or your result: an optional nickname typed there, ≤ 24, remembered on this phone and
// never taken from the profile), and the sheets a link opens: "Join this challenge?" and "Update the standings?". Rules
// and progress: js/core/friend-challenge.js (pure); envelopes: js/core/share-model.js; the page: ./views/challenge.js.

import { t } from './strings.js';
import { UI_LOCALE } from '../core/format.js';
import { CATALOGUE } from '../core/exercises.js';
import { dayKeyOf } from '../core/activity.js';
import {
  FC_LIMITS, LENGTHS, TARGET_MAX, addDays, applyResult, canAdd, cleanText, createDefinition, dayNoon, findEntry,
  joinChallenge,
} from '../core/friend-challenge.js';
import { challengeEnvelope, resultEnvelope } from '../core/share-model.js';
import { encodeShare, shareLink } from '../core/share-code.js';
import { appUrl, sendLink, uiLang } from './share.js';
import { readUiMemory, writeUiMemory } from './whats-new.js';

const openSheet = (ctx, content, opts) => (ctx.ui?.sheet ?? ctx.dom.sheet)(content, opts);

// ---- words ----------------------------------------------------------------------------------------------------------

/** A value in the challenge's unit: "40 min", "3 workouts", "120 reps". */
export function valueText(def, n) {
  const v = Number.isInteger(n) ? n : 0;
  return t(`fch.val.${def.x}`, { n: v });
}

/** What counts: "Active minutes", "Workouts", "Push-up: reps". */
export function measureText(def) {
  if (def.x === 'reps') return t('fch.measure.reps', { ex: t(`ex.${def.mv}.name`) });
  return t(`fch.x.${def.x}`);
}

/** How it works, with the target: "Goal · 100 reps each", "Race · most by the end". */
export function modeText(def) {
  if (def.md === 'goal') return t('fch.line.goal', { target: valueText(def, def.v) });
  return def.v ? t('fch.line.raceTarget', { target: valueText(def, def.v) }) : t('fch.line.race');
}

/** The days: "1–7 Dec". */
export function datesText(def) {
  const f = new Intl.DateTimeFormat(UI_LOCALE, { day: 'numeric', month: 'short' });
  const a = dayNoon(def.f);
  const b = dayNoon(def.u);
  if (def.f === def.u) return f.format(a);
  try {
    return f.formatRange(a, b);
  } catch {
    return `${f.format(a)} – ${f.format(b)}`;
  }
}

/** A day as "Wed 2 Dec". */
export function dayText(day) {
  return new Intl.DateTimeFormat(UI_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }).format(dayNoon(day));
}

/** Where a challenge stands: "Starts Wed 9 Dec", "3 days left", "Last day", "Finished". */
export function stateText(def, today) {
  if (today < def.f) return t('fch.state.starts', { date: dayText(def.f) });
  if (today > def.u) return t('fch.state.over');
  if (today === def.u) return t('fch.state.last');
  const n = Math.round((dayNoon(def.u) - dayNoon(today)) / 86_400_000);
  return t('fch.state.left', { n });
}

/** A friend's name as shown: their nickname, else "Friend". */
export const friendName = (by) => (typeof by === 'string' && by ? by : t('fch.friend'));

const today = () => dayKeyOf(Date.now());

// ---- the Workouts tab's section ---------------------------------------------------------------------------------------

/**
 * CHALLENGES on the Workouts tab: one row per challenge (running first, then finished), then New challenge.
 * @param {object} ctx
 * @param {{ head: (titleKey: string, id: string) => HTMLElement, track: (close: Function) => Function }} view
 * @returns {HTMLElement}
 */
export function challengesSection(ctx, { head, track }) {
  const { h, icon } = ctx.dom;
  const rows = friendChallengeRows(ctx);
  return h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-fch' },
    head('fch.title', 'wt-fch'),
    rows.length ? h('div', { class: 'list' }, rows) : h('p', { class: 'wt-empty fch-empty' }, t('fch.empty')),
    h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'fch-new' },
      onClick: () => track(openCreateSheet(ctx)) }, icon('plus'), t('fch.new')));
}

/**
 * 3.0 (D46): one row per challenge with friends (running first, then finished), each opening #/challenge/<id> — the
 * rows of the 2.3.2 section, which Train lists under "Plans and challenges".
 * @param {object} ctx
 * @returns {HTMLElement[]}
 */
export function friendChallengeRows(ctx) {
  const { h, icon } = ctx.dom;
  const list = Array.isArray(ctx.library?.get?.()?.challenges) ? ctx.library.get().challenges : [];
  const day = today();
  const sorted = list.filter((e) => e?.def).slice()
    .sort((a, b) => Number(a.def.u < day) - Number(b.def.u < day) || (a.def.u < b.def.u ? -1 : 1));
  return sorted.map((e) => h('button', { class: 'list-row wt-nav fch-row', type: 'button',
    dataset: { fk: `fch-${e.def.id}` }, onClick: () => ctx.router.go(`#/challenge/${encodeURIComponent(e.def.id)}`) },
  h('span', { class: 'wt-thumb' }, icon('trophy')),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, e.def.n),
    h('span', { class: 'list-row__sub' }, `${datesText(e.def)} · ${stateText(e.def, day)}`)),
  icon('chevron-right', 'list-row__chev')));
}

// ---- New challenge ----------------------------------------------------------------------------------------------------

/**
 * The New challenge sheet: name, what counts (and the exercise), how it works, the target, the start and the length.
 * @param {object} ctx
 * @returns {Function} the sheet's close
 */
export function openCreateSheet(ctx) {
  const h = ctx.dom.h;
  const day = today();
  const field = (id, labelKey, control, hint = null) => {
    const el = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t(labelKey)), control, hint);
    return el;
  };
  const name = h('input', { class: 'input', id: 'fch-name', type: 'text', maxlength: String(FC_LIMITS.nameLength),
    placeholder: t('fch.f.namePh'), autocomplete: 'off' });
  const option = (value, label, selected = false) => h('option', { value, selected: selected || null }, label);
  const measure = h('select', { class: 'input', id: 'fch-measure' },
    option('reps', t('fch.x.reps'), true), option('min', t('fch.x.min')), option('workouts', t('fch.x.workouts')));
  const exercises = CATALOGUE.filter((x) => x.mode === 'reps')
    .map((x) => ({ id: x.id, name: t(`ex.${x.id}.name`) }))
    .sort((a, b) => a.name.localeCompare(b.name, UI_LOCALE));
  const exercise = h('select', { class: 'input', id: 'fch-ex' },
    exercises.map((x) => option(x.id, x.name, x.id === 'push-up')));
  const exField = field('fch-ex', 'fch.f.exercise', exercise);
  const mode = h('select', { class: 'input', id: 'fch-mode' },
    option('goal', t('fch.md.goal'), true), option('race', t('fch.md.race')));
  const target = h('input', { class: 'input', id: 'fch-target', type: 'text', inputmode: 'numeric', autocomplete: 'off',
    value: '100' });
  const targetLabel = h('label', { class: 'field__label', for: 'fch-target' }, t('fch.f.target'));
  const start = h('input', { class: 'input', id: 'fch-start', type: 'date', value: day, min: day,
    max: addDays(day, FC_LIMITS.startAhead) });
  const length = h('select', { class: 'input', id: 'fch-length' },
    LENGTHS.map((n) => option(String(n), t('fch.len', { n }), n === 7)));
  const err = h('p', { class: 'field__error fch-err', role: 'alert' });
  err.hidden = true;
  const full = !canAdd(ctx.library?.get?.()?.challenges ?? [], day);
  const sync = () => {
    exField.hidden = measure.value !== 'reps';
    targetLabel.textContent = t(mode.value === 'race' ? 'fch.f.targetOpt' : 'fch.f.target');
    err.hidden = true;
  };
  measure.addEventListener('change', () => {
    target.value = measure.value === 'reps' ? '100' : measure.value === 'min' ? '150' : '5';
    sync();
  });
  mode.addEventListener('change', sync);
  let close = () => {};
  let busy = false;
  const create = async (share) => {
    if (busy) return;
    const x = measure.value;
    const raw = target.value.trim();
    const v = raw === '' ? null : Number(raw);
    const fail = (key, params) => {
      err.replaceChildren(ctx.dom.icon('warning'), h('span', null, t(key, params)));
      err.hidden = false;
    };
    if (!cleanText(name.value, FC_LIMITS.nameLength)) return fail('fch.err.name');
    if ((mode.value === 'goal' || v !== null) && !(Number.isInteger(v) && v >= 1 && v <= TARGET_MAX[x])) {
      return fail('fch.err.target', { max: TARGET_MAX[x] });
    }
    const def = createDefinition({ n: name.value, x, mv: exercise.value, v, md: mode.value, f: start.value,
      days: Number(length.value) }, { today: today() });
    if (!def) return fail('fch.err.start');
    busy = true;
    let r = null;
    try {
      await ctx.library.update((lib) => {
        r = joinChallenge(lib.challenges, def, { now: Date.now(), own: true });
        lib.challenges = r.list;
      });
    } catch (e) {
      busy = false;
      console.warn('[challenge] not saved', e);
      ctx.ui?.toast?.(t(e?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (r?.status !== 'joined') {
      busy = false;
      return fail('fch.full');
    }
    close('done');
    ctx.ui?.toast?.(t('fch.created'), { icon: 'check' });
    setTimeout(() => ctx.router?.go?.(`#/challenge/${encodeURIComponent(def.id)}${share ? '?send=c' : ''}`), 0);
  };
  sync();
  const body = [
    field('fch-name', 'fch.f.name', name),
    field('fch-measure', 'fch.f.measure', measure),
    exField,
    field('fch-mode', 'fch.f.mode', mode),
    h('div', { class: 'field' }, targetLabel, target),
    field('fch-start', 'fch.f.start', start),
    field('fch-length', 'fch.f.length', length),
    err,
    full && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('fch.full'))),
  ].filter(Boolean);
  close = openSheet(ctx, h('div', { class: 'fch-form' }, body), { title: t('fch.create.title'),
    cls: 'sheet--share sheet--fch', initialFocus: name,
    actions: [
      h('button', { class: 'btn', type: 'button', disabled: full, dataset: { fk: 'fch-alone' },
        onClick: () => create(false) }, t('fch.alone')),
      h('button', { class: 'btn btn--primary', type: 'button', disabled: full, dataset: { fk: 'fch-create' },
        onClick: () => create(true) }, t('fch.createShare')),
    ] });
  return close;
}

// ---- sending ----------------------------------------------------------------------------------------------------------

/**
 * The send sheet: a challenge ('c') or your result ('r'), with the optional nickname, then the Android share sheet.
 * @param {object} ctx
 * @param {{ kind: 'c'|'r', entry: object, value?: number, onClose?: Function }} what value: your result
 * @returns {Function} the sheet's close
 */
export function openSendSheet(ctx, { kind, entry, value = 0, onClose = null }) {
  const h = ctx.dom.h;
  const def = entry.def;
  const remembered = cleanText(readUiMemory().shareName, FC_LIMITS.byLength);
  const name = h('input', { class: 'input', id: 'fch-by', type: 'text', maxlength: String(FC_LIMITS.byLength),
    autocomplete: 'nickname', value: remembered });
  let close = () => {};
  const makeLink = async () => {
    const by = cleanText(name.value, FC_LIMITS.byLength);
    writeUiMemory({ shareName: by });
    const day = today();
    try {
      const opts = { appVersion: ctx?.version ?? '', lang: uiLang(ctx), by };
      const env = kind === 'c' ? challengeEnvelope(def, opts)
        : resultEnvelope(entry, { ...opts, value, day });
      return shareLink(await encodeShare(env), appUrl());
    } catch (e) {
      console.warn('[challenge] not encoded', e);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return null;
    }
  };
  const showQr = async () => {   // 2.3.3: the same link as a QR code, over this sheet
    const link = await makeLink();
    if (!link) return;
    const { openQrSheet } = await import('./qr-sheet.js');
    openQrSheet(ctx, { title: def.n, link });
  };
  const send = async () => {
    const link = await makeLink();
    if (!link) return;
    close('done');
    const message = kind === 'c' ? t('fch.text.c', { name: def.n, dates: datesText(def) })
      : t('fch.text.r', { name: def.n, value: valueText(def, value) });
    await sendLink(ctx, { title: def.n, message, link });
  };
  const lead = kind === 'c' ? `${def.n} · ${datesText(def)}`
    : `${t('fch.you')} · ${valueText(def, value)} · ${t('fch.today')}`;
  close = openSheet(ctx, [
    h('p', { class: 'share-lead u-num' }, lead),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'fch-by' }, t('fch.send.name')), name,
      h('p', { class: 'field__hint' }, t('fch.send.nameHint'))),
    h('p', { class: 'share-hint' }, t(kind === 'c' ? 'fch.send.privacyC' : 'fch.send.privacyR')),
    h('button', { class: 'btn btn--ghost btn--block fch-qr', type: 'button', dataset: { fk: 'fch-qr' }, onClick: showQr },
      ctx.dom.icon('qr'), t('qr.show')),
  ], { title: t(kind === 'c' ? 'fch.share' : 'fch.send'), cls: 'sheet--share sheet--fch',
    onClose: (reason) => onClose?.(reason),
    actions: [h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'fch-send' }, onClick: send },
        t('fch.send.go'))] });
  return close;
}

// ---- 2.3.3: the standings as a picture --------------------------------------------------------------------------------

/**
 * The words of a challenge's standings picture, as its page shows them; your row named by the nickname you share
 * under (never the profile), else "You".
 * @param {object} entry
 * @param {object} progress challengeProgress()
 * @param {Array} rows standings(entry, progress)
 */
export function standingsPicture(entry, progress, rows) {
  const def = entry.def;
  const me = cleanText(readUiMemory().shareName, FC_LIMITS.byLength) || t('fch.you');
  return {
    name: def.n,
    dates: datesText(def),
    line: `${measureText(def)} · ${modeText(def)}`,
    rows: rows.map((r) => ({
      rank: r.rank, you: r.you === true, name: r.you ? me : friendName(r.by), value: valueText(def, r.v),
      sub: [r.d === progress.today ? t('fch.today') : t('fch.asOf', { date: dayText(r.d) }),
        r.medal ? t(`fch.medal.${r.medal}`) : null].filter(Boolean).join(' · '),
    })),
  };
}

// ---- receiving --------------------------------------------------------------------------------------------------------

/**
 * The sheet a challenge or result link opens (from js/ui/share.js openAddSheet): nothing is joined or updated
 * without a tap.
 * @param {object} ctx
 * @param {{ kind: 'c'|'r', def?: object, result?: object }} env readEnvelope()
 * @param {{ note?: string|null }} [opts]
 * @returns {Function} the sheet's close
 */
export function openChallengeLink(ctx, env, { note = null } = {}) {
  return env.kind === 'c' ? joinSheet(ctx, env.def, note) : resultSheet(ctx, env.result, note);
}

function sheetWith(ctx, { title, body, primary = null, primaryFk = null, onPrimary = null }) {
  const h = ctx.dom.h;
  let close = () => {};
  const actions = primary
    ? [h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.notNow')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: primaryFk },
        onClick: () => onPrimary(close) }, primary)]
    : [h('button', { class: 'btn btn--primary', type: 'button', onClick: () => close('done') }, t('common.gotIt'))];
  close = openSheet(ctx, body.filter(Boolean), { title, cls: 'sheet--share sheet--fch', actions });
  return close;
}

const goToChallenge = (ctx, id) => setTimeout(() => ctx.router?.go?.(`#/challenge/${encodeURIComponent(id)}`), 0);

function joinSheet(ctx, def, note) {
  const h = ctx.dom.h;
  const list = ctx.library?.get?.()?.challenges ?? [];
  const known = findEntry(list, def.id);
  const full = !known && !canAdd(list, today());
  const body = [
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    h('p', { class: 'share-lead' }, def.by ? t('fch.join.from', { by: def.by }) : t('fch.join.lead')),
    h('h3', { class: 'share-name' }, def.n),
    h('p', { class: 'share-head u-num' }, `${datesText(def)} · ${stateText(def, today())}`),
    h('p', { class: 'share-head' }, `${measureText(def)} · ${modeText(def)}`),
    h('p', { class: 'share-hint' }, t('fch.self')),
    known && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('fch.join.already'))),
    full && h('p', { class: 'dq' }, ctx.dom.icon('info'), h('span', null, t('fch.full'))),
  ];
  if (known) {
    return sheetWith(ctx, { title: t('fch.join.title'), body, primary: t('fch.join.open'), primaryFk: 'fch-open',
      onPrimary: (close) => {
        close('done');
        goToChallenge(ctx, def.id);
      } });
  }
  if (full) return sheetWith(ctx, { title: t('fch.join.title'), body });
  let busy = false;
  return sheetWith(ctx, { title: t('fch.join.title'), body, primary: t('fch.join.go'), primaryFk: 'fch-join',
    onPrimary: async (close) => {
      if (busy) return;
      busy = true;
      let r = null;
      try {
        await ctx.library.update((lib) => {
          r = joinChallenge(lib.challenges, def, { now: Date.now() });
          lib.challenges = r.list;
        });
      } catch (e) {
        busy = false;
        console.warn('[challenge] not joined', e);
        ctx.ui?.toast?.(t(e?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
        return;
      }
      close('done');
      if (r?.status === 'joined' || r?.status === 'already') {
        if (r.status === 'joined') ctx.ui?.toast?.(t('fch.joined'), { icon: 'check' });
        goToChallenge(ctx, def.id);
      } else {
        ctx.ui?.toast?.(t('fch.full'), { kind: 'warn' });
      }
    } });
}

/** The words of a result that cannot be taken. */
const RESULT_REFUSALS = Object.freeze({ notJoined: 'fch.res.notJoined', own: 'fch.res.own', older: 'fch.res.older',
  full: 'fch.res.full', future: 'fch.res.bad', range: 'fch.res.bad', invalid: 'fch.res.bad' });

function resultSheet(ctx, result, note) {
  const h = ctx.dom.h;
  const trial = applyResult(ctx.library?.get?.()?.challenges ?? [], result, { now: Date.now() });
  const entry = trial.entry;
  const who = friendName(result.by);
  const line = entry ? t('fch.res.line', { by: who, value: valueText(entry.def, result.v), date: dayText(result.d) })
    : null;
  const ok = trial.status === 'added' || trial.status === 'updated';
  const body = [
    note && h('p', { class: 'dq share-note' }, ctx.dom.icon('info'), h('span', null, note)),
    entry && h('h3', { class: 'share-name' }, entry.def.n),
    line && h('p', { class: 'share-head u-num' }, line),
    !ok && h('p', { class: 'share-lead share-err' }, t(RESULT_REFUSALS[trial.status] ?? 'fch.res.bad', { by: who })),
  ];
  if (!ok) return sheetWith(ctx, { title: t('fch.res.title'), body });
  let busy = false;
  return sheetWith(ctx, { title: t('fch.res.title'), body, primary: t('fch.res.go'), primaryFk: 'fch-update',
    onPrimary: async (close) => {
      if (busy) return;
      busy = true;
      let r = null;
      try {
        await ctx.library.update((lib) => {
          r = applyResult(lib.challenges, result, { now: Date.now() });
          lib.challenges = r.list;
        });
      } catch (e) {
        busy = false;
        console.warn('[challenge] result not kept', e);
        ctx.ui?.toast?.(t(e?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
        return;
      }
      close('done');
      if (r?.status === 'added' || r?.status === 'updated') {
        ctx.ui?.toast?.(t('fch.res.done'), { icon: 'check' });
        goToChallenge(ctx, result.c);
      }
    } });
}
