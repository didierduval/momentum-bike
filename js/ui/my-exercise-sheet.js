// Your own exercises (2.1 H5; UX_SPEC §5.15, PLAN §3.2, §4.4): the sheet that makes or edits one (.sheet--myex: Name
// ≤ 40, Equipment, Measure, Each side, its usual sets, reps and rest (4.4), "Looks like" — 10 suggested catalogue
// figures and More… — Areas, Tips 3 × ≤ 80) and the list "Your own exercises" from the Workouts tab's ⋯ (at most 50; one
// used in a workout cannot be deleted: "Used in Upper body 20 and Legs 15. Remove it there first."). Saved in kv
// 'library'.exercises through ctx.library.update(fn) and read back through exercises.validateOwnExercise (the one rule
// for their fields); typed text, never translated; an own exercise borrows a catalogue figure. Saving one also refreshes
// the copies your own workouts carry (strength workouts copy the own exercises they use, PLAN §3.4), so a renamed exercise
// reads the same everywhere.
// 4.4 "Film it" (ARCHITECTURE §10 D67, UX_SPEC §7.77): the sheet above this one (js/ui/film-sheet.js, loaded when it is
// opened) makes a moving figure from a video of the rider. It stands on top of the form, "Movement" takes the place of
// "Looks like", the pace can be changed, and the other fields start from the catalogue's nearest exercise, except the
// ones the rider chose already (filmedForm). `fig` stays that nearest one: older versions of the app draw it. With their
// own AI key a tap more asks it for a better name, areas, a dose and tips (js/ui/film-ai.js, wordedForm). An exercise that
// is saved already keeps its words when it is filmed again; the AI, asked for new ones, takes their place (4.5.1).
// Copy: `myex.*` (the H5 block of js/i18n/en.js), `film.*` (4.4), the dose's words `sed.dose.*`; styles css/editor.css.
// The pure rules are exported for tests/editor-ui.test.mjs and tests/film-ui.test.mjs.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { fieldError, parseNumberText, segControl, switchControl, uid } from './controls.js';
import { keptForm, openForm } from './form-guard.js';   // 4.17.0 no own exercise is thrown away without a question
import { CATALOGUE, PATTERNS, TEMPO_LIMITS, validateOwnExercise } from '../core/exercises.js';
import { fmtDec } from '../core/format.js';
import { LIBRARY_LIMITS } from '../core/library.js';
import { checkMove } from '../core/moves.js';
import { STRENGTH_LIMITS } from '../core/strength.js';
import { uniqueName } from '../core/strength-draft.js';
import { figureInfo, isHoldTempo, mountFigure, stillFigure } from './figure.js';
import { figureOf, figureOfMove, focusFor } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { countStepper, timeStepper, valueStepper } from './strength-editor.js';
import { AREA_ORDER, exerciseName, ownExerciseList, tileDose } from './workouts-model.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** The "Looks like" suggestions of PLAN §4.4, in order: a movement pattern each, drawn by a catalogue figure. */
export const LOOKS_LIKE = Object.freeze(['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump',
  'stretch']);

/** Where a pattern finds its figure when the catalogue has none of its own yet (a jump looks like timed cardio). */
const PATTERN_FALLBACK = Object.freeze({ jump: 'cardio' });

/** The figure that says a movement best, while it is drawn (a row for Pull, a jumping jack for Jump); else the first
 * catalogue exercise of the movement. */
const PATTERN_FIGURE = Object.freeze({ squat: 'bodyweight-squat', hinge: 'glute-bridge', lunge: 'reverse-lunge',
  push: 'push-up', pull: 'banded-row', press: 'band-overhead-press', plank: 'plank', jump: 'jumping-jack' });

/** The Equipment choices (PLAN §4.4): an equipment kind, or a prop with body weight ("Other": a towel and such). */
export const EQUIP_CHOICES = Object.freeze([
  Object.freeze({ id: 'none', equip: 'none', props: Object.freeze([]), label: 'equip.none' }),
  Object.freeze({ id: 'band', equip: 'band', props: Object.freeze([]), label: 'equip.band' }),
  Object.freeze({ id: 'miniband', equip: 'miniband', props: Object.freeze([]), label: 'equip.miniband' }),
  Object.freeze({ id: 'dumbbell', equip: 'dumbbell', props: Object.freeze([]), label: 'equip.dumbbell' }),
  Object.freeze({ id: 'kettlebell', equip: 'kettlebell', props: Object.freeze([]), label: 'equip.kettlebell' }),
  Object.freeze({ id: 'chair', equip: 'none', props: Object.freeze(['chair']), label: 'equip.chair' }),
  Object.freeze({ id: 'other', equip: 'none', props: Object.freeze(['towel']), label: 'myex.equip.other' }),
]);

/** The cap and the lengths (PLAN §3.2; exercises.validateOwnExercise keeps them too). */
export const MYEX_LIMITS = Object.freeze({ exercises: LIBRARY_LIMITS.exercises, name: 40, tip: 80, tips: 3 });

/** A new exercise's usual sets, reps or seconds, and rest (validateOwnExercise's). */
const DOSE = Object.freeze({ sets: 3, reps: 10, sec: 30, restSec: 60 });

/** The pace's fields (4.4): seconds one way, at the far end, and back. */
export const PACE = Object.freeze({ way: Object.freeze({ min: 0.2, max: TEMPO_LIMITS.way }), hold: Object.freeze({ min: 0, max: 30 }) });

// ---- pure rules (tests/editor-ui.test.mjs) -----------------------------------------------------------------------

/**
 * The "Looks like" grid: for each suggested pattern its figure — the one that says it best while drawn (a row for
 * Pull), else the first catalogue exercise of it whose figure is drawn (a pattern with none yet is left out) — and the
 * pattern's copy key.
 * @param {readonly object[]} [catalogue]
 * @param {(fig: string) => boolean} [drawn] figure.figureInfo by default
 * @returns {{ pattern: string, ex: string, fig: string, label: string }[]}
 */
export function looksLikeOptions(catalogue = CATALOGUE, drawn = (fig) => figureInfo(fig) !== null) {
  const out = [];
  const pool = list(catalogue).filter((x) => typeof x?.fig === 'string' && drawn(x.fig));
  for (const pattern of LOOKS_LIKE) {
    const x = pool.find((e) => e.id === PATTERN_FIGURE[pattern]) ?? pool.find((e) => e.pattern === pattern)
      ?? (PATTERN_FALLBACK[pattern] ? pool.find((e) => e.pattern === PATTERN_FALLBACK[pattern]) : null);
    if (x && !out.some((o) => o.fig === x.fig)) out.push({ pattern, ex: x.id, fig: x.fig, label: `myex.pattern.${pattern}` });
  }
  return out;
}

/**
 * The Equipment choice an exercise reads as: its kind, else a chair it needs, else "Other" (a towel), else body weight.
 * @param {object|null} x an OwnExercise
 * @returns {string} an EQUIP_CHOICES id
 */
export function equipChoiceOf(x) {
  if (x?.equip && x.equip !== 'none' && EQUIP_CHOICES.some((c) => c.id === x.equip)) return x.equip;
  if (list(x?.props).includes('chair')) return 'chair';
  if (list(x?.props).includes('towel')) return 'other';
  return 'none';
}

/**
 * A new own-exercise id: 'cx-' + base-36 of `now`, unique among `taken` (+1 ms until free).
 * @param {number} now epoch ms
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function newOwnId(now, taken = []) {
  const used = new Set(taken ?? []);
  let n = Math.max(0, Math.floor(Number(now) || 0));
  while (used.has(`cx-${n.toString(36)}`)) n += 1;
  return `cx-${n.toString(36)}`;
}

/**
 * The form's state of an exercise (a new one: body weight, reps, the first suggestion's figure and movement).
 * @param {object|null} x an OwnExercise, or null for a new one
 * @param {{ looksLike?: { fig: string, pattern?: string }[] }} [opts]
 * @returns {{ name: string, equip: string, props: string[], mode: 'reps'|'time', perSide: boolean, fig: string|null,
 *   pattern: string|null, area: string[], tips: string[], note: string, dose: { sets: number, reps: number, sec: number,
 *   restSec: number }, move: object|null, tempo: object|null }} pattern: the movement picked in Looks like; move: the
 *   filmed movement (4.4)
 */
export function formOf(x, { looksLike = looksLikeOptions() } = {}) {
  const own = typeof x?.fig === 'string';
  return {
    name: typeof x?.name === 'string' ? x.name : '',
    equip: equipChoiceOf(x),
    mode: x?.mode === 'time' ? 'time' : 'reps',
    perSide: x?.perSide === true,
    fig: own ? x.fig : looksLike[0]?.fig ?? null,
    pattern: own ? (typeof x.pattern === 'string' ? x.pattern : null) : looksLike[0]?.pattern ?? null,
    area: list(x?.area).slice(),
    tips: Array.from({ length: MYEX_LIMITS.tips }, (_, i) => (typeof x?.tips?.[i] === 'string' ? x.tips[i] : '')),
    note: typeof x?.note === 'string' ? x.note : '',
    props: list(x?.props).slice(),
    dose: Object.fromEntries(Object.entries(DOSE).map(([k, v]) => [k, Number.isFinite(x?.dose?.[k]) ? x.dose[k] : v])),
    move: checkMove(x?.move),
    tempo: isObj(x?.tempo) ? x.tempo : null,
  };
}

/**
 * The form as this tab kept it (4.17.0: a reload, an update, the phone ending the page), or null: every field as formOf()
 * gives it, the film checked again; what does not fit a field is left out.
 * @param {unknown} raw @returns {ReturnType<typeof formOf>|null}
 */
export function revivedForm(raw) {
  if (!isObj(raw)) return null;
  const words = (v, max) => list(v).filter((x) => typeof x === 'string').slice(0, max);
  return { ...formOf({ ...raw, area: words(raw.area, AREA_ORDER.length), props: words(raw.props, 8) }),
    equip: EQUIP_CHOICES.some((c) => c.id === raw.equip) ? raw.equip : 'none',
    fig: typeof raw.fig === 'string' ? raw.fig : null, pattern: PATTERNS.includes(raw.pattern) ? raw.pattern : null };
}

/**
 * The form after a video (4.4). The movement, its pace, its measure and whether it goes by sides are the video's; the
 * nearest catalogue exercise starts the rest. Whatever the rider chose already stays (`kept`); its name, equipment and tips
 * come along only when the video really looks like that exercise.
 * @param {ReturnType<typeof formOf>} form
 * @param {{ move: object, tempo: object, held: boolean, mode: 'reps'|'time', perSide: boolean, close: boolean,
 *   like: { id: string }[] }} found js/film/index.js understand()
 * @param {{ kept?: Set<string>, tips?: string[], names?: string[] }} [o] kept: fields of the form; tips: the nearest one's,
 *   in the app's language; names: the rider's own exercises' names
 * @returns {ReturnType<typeof formOf>}
 */
export function filmedForm(form, found, { kept = new Set(), tips = [], names = [] } = {}) {
  const like = CATALOGUE.find((x) => x.id === found.like[0].id);
  const start = (field, value, by = field) => (kept.has(by) ? form[field] : value);
  return {
    ...form, move: found.move, tempo: found.tempo, fig: like.fig,
    name: kept.has('name') ? form.name : startName(found, start('pattern', like.pattern) ?? like.pattern, names),
    pattern: start('pattern', like.pattern),
    mode: found.held ? 'time' : start('mode', found.mode),
    perSide: start('perSide', found.perSide),
    equip: start('equip', found.close ? equipChoiceOf(like) : 'none'),
    props: start('props', found.close ? like.props.slice() : found.move.mat ? ['mat'] : [], 'equip'),
    area: start('area', like.area.slice()),
    dose: start('dose', { sets: like.dose.sets, reps: like.dose.reps ?? DOSE.reps, sec: like.dose.sec ?? DOSE.sec, restSec: like.dose.restSec }),
    tips: start('tips', Array.from({ length: MYEX_LIMITS.tips }, (_, i) => (found.close ? shorter(tips[i] ?? '', MYEX_LIMITS.tip) : ''))),
  };
}

/**
 * The fields a saved exercise comes with (4.5.1): a new film leaves them as they are, the AI may fill them anew.
 * @param {object|null} x the OwnExercise that is opened, null for a new one
 * @returns {Set<string>} fields of the form
 */
export function savedFields(x) {
  return new Set(!x ? [] : ['name', 'equip', 'mode', 'dose', ...(list(x.area).length ? ['area'] : []),
    ...(list(x.tips).some(Boolean) ? ['tips'] : []), ...(x.move ? ['pattern'] : [])]);
}

/**
 * The form with the AI's words (4.4): they take the place of what the film had started and of what was saved (4.5.1),
 * never of what the rider chose or typed on this visit. What the film measured stays (the movement, its pace, reps or
 * seconds, each side).
 * @param {ReturnType<typeof formOf>} form @param {object} words js/core/ai-exercise.js cleanExercise()
 * @param {{ kept?: Set<string>, names?: string[] }} [o] as for filmedForm() @returns {ReturnType<typeof formOf>}
 */
export function wordedForm(form, words, { kept = new Set(), names = [] } = {}) {
  const start = (field, value) => (kept.has(field) ? form[field] : value);
  return {
    ...form, name: start('name', uniqueName(words.name, takenNames(names))),
    pattern: start('pattern', words.pattern), equip: start('equip', words.equip), area: start('area', words.area.slice()),
    dose: start('dose', { ...form.dose, ...words.dose }),
    tips: start('tips', Array.from({ length: MYEX_LIMITS.tips }, (_, i) => words.tips[i] ?? '')),
  };
}

/** What a movement is called: in Looks like, on the chips after a video, in a name to start from. */
const movementKey = (p) => (LOOKS_LIKE.includes(p) ? `myex.pattern.${p}` : `film.pattern.${p}`);

/**
 * The name for one more of an exercise the app has: with a number ("Push-up 2"), a long one cut at a word to have room for it.
 * @param {string} name @param {string[]} [taken] @returns {string}
 */
export function namesake(name, taken = []) {
  const room = MYEX_LIMITS.name - 2;
  let s = name;
  if (s.length > room) s = s.replace(/\s*\([^)]*\)$/, '');
  if (s.length > room) s = s.slice(0, room + 1).replace(/\s+\S*$/, '').replace(/(\s+\S{1,3})+$/, '');
  return uniqueName(s, [s, ...taken]);
}

/** The names that are there already: the catalogue's, in the app's language, and the rider's own. */
const takenNames = (names) => [...CATALOGUE.map((x) => text(exerciseName(x.id))), ...names];

/** A name to start from: after the exercise the video looks like, or only the movement when it is not the same. */
function startName(found, pattern, names) {
  const taken = takenNames(names);
  return found.close ? namesake(text(exerciseName(found.like[0].id)), taken) : uniqueName(t(movementKey(pattern)), taken);
}

/** A line cut at a word when it is longer than the field. */
function shorter(line, max) {
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  return `${cut.slice(0, Math.max(1, cut.lastIndexOf(' '))).replace(/[\s,;:]+$/, '')}…`;
}

/**
 * One step of a pace field: halves of a second, tenths below one.
 * @param {number} v @param {number} dir -1 or 1 @param {{ min: number, max: number }} limits @returns {number}
 */
export function paceStep(v, dir, { min, max }) {
  const step = v < 1 || (v === 1 && dir < 0) ? 0.1 : 0.5;
  const grid = dir > 0 ? Math.floor(v / step + 1e-6) + 1 : Math.ceil(v / step - 1e-6) - 1;
  return Math.min(max, Math.max(min, Math.round(grid * step * 10) / 10));
}

/**
 * The exercise Save stores: the form through exercises.validateOwnExercise — its pattern the movement picked in
 * "Looks like" while that suggestion's figure is the one chosen (Jump is a jump, though a jumping jack draws it: a jump
 * counts toward a strength day, cardio does not), else the figure's exercise's; its dose the form's (2.1–4.3: the one it
 * had), props by its Equipment choice (other props it had kept). 4.4: a filmed one keeps its movement, its pace and the
 * movement chosen for it; `move: null` says that its film was taken away, so that the other devices take it away too.
 * Null when no name is left.
 * @param {ReturnType<typeof formOf>} form
 * @param {{ id: string, lang?: string, prev?: object|null, looksLike?: { pattern: string, fig: string }[] }} opts
 *   prev: the exercise being edited; looksLike: the suggestions (looksLikeOptions())
 * @returns {object|null} an OwnExercise
 */
export function exerciseFromForm(form, { id, lang = 'en', prev = null, looksLike = looksLikeOptions() } = {}) {
  const choice = EQUIP_CHOICES.find((c) => c.id === form?.equip) ?? EQUIP_CHOICES[0];
  const like = CATALOGUE.find((x) => x.fig === form?.fig) ?? null;
  const asked = new Set(EQUIP_CHOICES.flatMap((c) => c.props));
  const props = [...list(form?.props ?? prev?.props).filter((p) => !asked.has(p)), ...choice.props];
  const dose = form?.dose ?? (isObj(prev?.dose) && prev.mode === form?.mode ? prev.dose : undefined);
  const picked = list(looksLike).some((o) => o?.pattern === form?.pattern && o?.fig === form?.fig);
  const pattern = picked || form?.move ? form.pattern : like?.pattern ?? prev?.pattern;
  return validateOwnExercise({
    id, name: form?.name, lang, equip: choice.equip, props, area: form?.area, pattern,
    mode: form?.mode, perSide: form?.perSide === true, dose, fig: form?.fig,
    tips: form?.tips, note: form?.note ?? prev?.note ?? '',
    ...(form?.tempo ? { tempo: form.tempo } : {}),
    ...(form?.move ? { move: form.move } : isObj(prev) && Object.hasOwn(prev, 'move') ? { move: null } : {}),
  });
}

/**
 * The rider's workouts that use an exercise (its id in a block).
 * @param {object[]} workouts kv 'library'.workouts
 * @param {string} id
 * @returns {object[]}
 */
export function workoutsUsing(workouts, id) {
  return list(workouts).filter((w) => list(w?.blocks).some((b) => list(b?.items).some((it) => it?.ex === id)));
}

/**
 * Names joined for a sentence: "Upper body 20", "Upper body 20 and Legs 15", "A, B and C" (typed values).
 * @param {string[]} names
 * @returns {object|string|null}
 */
export function namesValue(names) {
  const ns = list(names).filter((n) => typeof n === 'string' && n);
  if (!ns.length) return null;
  if (ns.length === 1) return ns[0];
  const head = ns.slice(0, -1).reduce((a, b) => (a === null ? b : { key: 'myex.list.more', params: { a, b } }), null);
  return { key: 'myex.list.two', params: { a: head, b: ns[ns.length - 1] } };
}

/**
 * The library's workouts with their copy of an own exercise refreshed (a workout copies the own exercises it uses).
 * @param {object[]} workouts
 * @param {object} exercise
 * @returns {object[]}
 */
export function refreshCopies(workouts, exercise) {
  return list(workouts).map((w) => (list(w?.exercises).some((x) => x?.id === exercise.id)
    ? { ...w, exercises: w.exercises.map((x) => (x?.id === exercise.id ? structuredClone(exercise) : x)) } : w));
}

// ---- the sheets --------------------------------------------------------------------------------------------------

/** The UI language for typed text (2.2 sets ctx.lang; English until then). */
function uiLang(ctx) {
  const tag = ctx?.lang?.locale;
  return typeof tag === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : 'en';
}

/** A refusal of the library in words. */
function refusal(ctx, err) {
  console.warn('[myex] not saved', err);
  ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : err?.code === 'too-big' ? 'wt.kit.full'
    : 'err.generic'), { kind: 'error' });
}

/**
 * Make a new exercise (id null) or edit one of yours.
 * @param {object} ctx app context (ctx.library)
 * @param {{ id?: string|null, onSaved?: (exercise: object) => void }} [opts] id: 'cx-…'; onSaved: the picker adds it
 * @returns {() => void} close
 */
export function openMyExerciseSheet(ctx, { id = null, onSaved } = {}) {
  const lib = () => ctx.library?.get?.() ?? null;
  const prev = id ? ownExerciseList(lib()).find((x) => x.id === id) ?? null : null;
  const options = looksLikeOptions();
  let form = formOf(prev, { looksLike: options });
  const start = JSON.stringify(form);
  const formKey = `myex:${prev?.id ?? 'new'}`;
  const waiting = keptForm(formKey);   // 4.17.0: what was not saved yet is offered again
  form = revivedForm(waiting?.form) ?? form;
  // a video fills in only what is open (4.4): not what was saved, nor what the rider chooses on this visit. The AI is asked
  // for new words, so it leaves only the second alone (4.5.1; until then its answer changed nothing in a saved exercise).
  const saved = savedFields(prev);
  const kept = new Set(list(waiting?.kept));
  const otherNames = () => ownExerciseList(lib()).filter((x) => x.id !== id).map((x) => x.name);
  let found = null;      // what the video of this visit showed
  let worded = null;     // who filled in the words, once the rider asked their AI
  let more = !options.some((o) => o.fig === form.fig) && !!form.fig;   // "Looks like": every catalogue figure
  let open = true;
  const live = { fig: null, playing: true, steppers: [], pace: [] };   // what has to be let go before it is drawn again

  const ids = { name: uid('myex-name'), equip: uid('myex-eq'), measure: uid('myex-m'), like: uid('myex-like'),
    area: uid('myex-area'), tips: uid('myex-tips'), pace: uid('myex-pace') };
  const nameErr = h('p', { class: 'field__error', id: `${ids.name}-err`, hidden: true }, icon('warning'), h('span', null, ''));
  const showErr = (key) => {
    nameErr.hidden = !key;
    nameErr.lastElementChild.textContent = key ? t(key, { n: MYEX_LIMITS.exercises }) : '';
    nameInput.setAttribute('aria-invalid', String(key === 'myex.err.name'));
  };
  const nameInput = h('input', { class: 'input', id: ids.name, type: 'text', maxlength: String(MYEX_LIMITS.name),
    autocomplete: 'off', enterkeyhint: 'done', value: form.name, dataset: { fk: 'myex-name' },
    'aria-describedby': `${ids.name}-hint ${ids.name}-err` });
  nameInput.addEventListener('input', () => {
    form.name = nameInput.value;
    kept[form.name.trim() ? 'add' : 'delete']('name');
    if (form.name.trim()) showErr(null);
    else saved.delete('name');   // emptied: open again
  });
  // a name the video or the AI suggested is marked, so typing takes its place
  nameInput.addEventListener('focus', () => { if (!kept.has('name') && (worded || !saved.has('name'))) nameInput.select(); });
  const field = (labelId, label, ...content) => h('div', { class: 'field' }, h('span', { class: 'field__label', id: labelId }, label), content);
  const chips = (labelledBy, values, isOn, onTap, cls = '') => {
    const buttons = values.map((v) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(isOn(v.id)),
      dataset: { value: v.id }, onClick: () => {
        onTap(v.id);
        for (const b of buttons) b.setAttribute('aria-pressed', String(isOn(b.dataset.value)));
      } }, t(v.label)));
    return h('div', { class: ['chips chips--wrap', cls], role: 'group', 'aria-labelledby': labelledBy }, buttons);
  };

  // ---- the figure of a video (4.4) ----
  const figEl = h('div', { class: 'exs-fig' });
  const pause = h('button', { class: 'icon-btn exs-pause', type: 'button', dataset: { fk: 'myex-pause' }, onClick: () => {
    live.playing = !live.playing;
    if (live.playing) live.fig?.play();
    else live.fig?.pause();
    pauseLabel();
  } });
  const pauseLabel = () => {
    pause.setAttribute('aria-label', t(live.playing ? 'exc.pause' : 'exc.play'));
    pause.replaceChildren(icon(live.playing ? 'pause' : 'play', live.playing ? '' : 'ic--fill'));
  };
  const mountFig = () => {
    live.fig?.destroy();
    const fig = form.move ? figureOfMove(form.move) : null;
    const still = ctx.settings?.display?.figures === 'still';
    live.fig = fig ? mountFigure(figEl, fig, { mode: still ? 'still' : 'animated', playing: live.playing && !still,
      tempo: isHoldTempo(form.tempo) ? null : form.tempo, name: form.name.trim() || t('myex.newTitle') }) : null;
    pause.hidden = still || !fig || figureInfo(fig).hold;
    pauseLabel();
  };
  const openFilm = async () => {
    for (const s of live.steppers) s.commit();
    let films;
    try {
      films = await import('./film-sheet.js');
    } catch (err) {
      console.warn('[film]', err);
      ctx.ui?.toast?.(t('film.no.load'), { kind: 'error' });
      return;
    }
    if (!open) return;
    films.openFilmSheet(ctx, { onFound: (seen) => {
      if (!open) return;
      found = seen;
      worded = null;
      form = filmedForm(form, seen, { kept: new Set([...saved, ...kept]), names: otherNames(),
        tips: [1, 2, 3].map((i) => t(`ex.${seen.like[0].id}.cue.${i}`)) });
      more = false;
      live.playing = true;
      draw();
      body.closest('.sheet__body')?.scrollTo?.({ top: 0 });
      body.querySelector('.myex-found')?.focus({ preventScroll: true });
    } });
  };
  const openAi = async () => {
    for (const s of live.steppers) s.commit();
    const { stills } = found;
    let sheet;
    try {
      sheet = await import('./film-ai.js');
    } catch (err) {
      console.warn('[film] ai', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    if (!open || found?.stills !== stills) return;
    sheet.openFilmAi(ctx, { stills, lines: sheet.measuredLines(found, form), timed: form.mode === 'time', saved: prev !== null, onAnswer: (words) => {
      if (!open) return;
      worded = t(`ai.who.${ctx.ai.info().provider}`);
      form = wordedForm(form, words, { kept, names: otherNames() });
      recolour();
      draw();
      body.closest('.sheet__body')?.scrollTo?.({ top: 0 });
      body.querySelector('.myex-found')?.focus({ preventScroll: true });
    } });
  };
  /** The parts of the filmed figure in colour follow the areas. */
  const recolour = () => {
    form.move = checkMove({ ...form.move, fo: focusFor(form.area, form.move.sd ?? null) }) ?? form.move;
  };
  const filmRow = () => h('div', { class: 'list' }, h('button', { class: 'list-row', type: 'button', dataset: { fk: 'myex-film' }, onClick: openFilm },
    h('span', { class: 'list-row__ic', 'aria-hidden': 'true' }, icon('camera')),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('film.it')),
      h('span', { class: 'list-row__sub' }, t('film.itSub'))),
    h('span', { class: 'list-row__chev', 'aria-hidden': 'true' }, icon('chevron-right'))));
  const foundWords = () => {
    const sec = form.tempo ? form.tempo.down + form.tempo.up + form.tempo.hold : 0;
    return h('div', { class: 'myex-found', tabindex: '-1' },
      h('p', null, found.held ? t('film.found.hold') : t('film.found.reps', { n: found.reps, sec: fmtDec(sec, sec % 1 ? 1 : 0) }), ' ',
        worded ? t('film.ai.done', { who: worded }) : prev ? t('film.found.saved')
          : t(found.close ? 'film.found.close' : 'film.found.far', { name: text(exerciseName(found.like[0].id)) })),
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('film.copies'))));
  };
  const filmBox = () => h('div', { class: 'myex-film' }, h('div', { class: 'exs-stage myex-stage' }, figEl, pause),
    found && foundWords(),
    found?.stills && ctx.ai?.ready?.() === true && h('button', { class: 'btn btn--block', type: 'button', dataset: { fk: 'myex-ai' }, onClick: openAi },
      icon('sparkle'), h('span', null, t('film.ai.title'))),
    h('div', { class: 'myex-film__acts' },
      h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'myex-film' }, onClick: openFilm }, icon('camera'), h('span', null, t('film.again'))),
      h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'myex-unfilm' }, onClick: () => {
        form = { ...form, move: null, tempo: null };
        found = null;
        worded = null;
        draw();
        body.querySelector('[data-fk="myex-film"]')?.focus({ preventScroll: true });
      } }, t('film.remove'))));

  // ---- its fields ----
  const equipField = () => field(ids.equip, t('myex.equipment'),
    found && h('p', { class: 'field__hint' }, t('film.hands')),
    chips(ids.equip, EQUIP_CHOICES, (v) => form.equip === v, (v) => {
      form.equip = v;
      kept.add('equip');
    }));
  const numbers = h('div', { class: 'list' });
  const numberErr = fieldError();
  const numberRow = (label, make, o) => {
    const lid = uid('myex-n');
    const s = make({ ...o, labelledBy: lid, compact: true, onMessage: (m) => numberErr.show(m) });
    live.steppers.push(s);
    return h('div', { class: 'list-row list-row--static myex-num' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title', id: lid }, label)), s.el);
  };
  const drawNumbers = () => {
    for (const s of live.steppers.splice(0)) s.destroy();
    numberErr.show(null);
    const L = STRENGTH_LIMITS;
    const dose = (key, limits) => ({ value: form.dose[key], limits, onChange: (v) => {
      form.dose = { ...form.dose, [key]: v };
      kept.add('dose');
    } });
    const sideSub = uid('myex-side');
    const side = switchControl({ label: t('sed.dose.eachSide'), checked: form.perSide, describedBy: sideSub,
      onToggle: (on) => {
        form.perSide = on;
        kept.add('perSide');
      } });
    const sideRow = h('div', { class: 'list-row list-row--static sed-switch' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('sed.dose.eachSide')),
        h('span', { class: 'list-row__sub', id: sideSub }, t('sed.dose.eachSideSub'))), side.el);
    sideRow.addEventListener('click', (e) => { if (!side.el.contains(e.target)) side.el.click(); });
    numbers.replaceChildren(sideRow,
      numberRow(t('sed.dose.sets'), countStepper, dose('sets', L.sets)),
      form.mode === 'time' ? numberRow(t('sed.dose.time'), timeStepper, dose('sec', L.sec))
        : numberRow(t('sed.dose.reps'), countStepper, dose('reps', L.reps)),
      numberRow(t('sed.dose.restAfter'), timeStepper, dose('restSec', L.restSec)));
    if (form.move && !isHoldTempo(form.tempo)) pace.replaceChildren(...paceRows());
  };
  const measure = () => segControl({ labelledBy: ids.measure, value: form.mode,
    options: [{ value: 'reps', label: t('sed.dose.reps') }, { value: 'time', label: t('sed.dose.time') }],
    onPick: (v) => {
      for (const s of live.steppers) s.commit();
      form.mode = v;
      kept.add('mode');
      drawNumbers();
    } }).el;
  // the pace of a filmed movement: there, hold, back; which of them is "down" the figure says
  const pace = h('div', { class: 'list' });
  const paceRows = () => {
    const out = figureInfo(figureOfMove(form.move)).first;
    const one = (part, limits) => ({ value: form.tempo[part], next: (v, dir) => paceStep(v, dir, limits),
      format: (v) => t('film.pace.sec', { sec: fmtDec(v, v % 1 ? 1 : 0) }), inputmode: 'decimal',
      parse: (s) => parseNumberText(s.replace(/[^\d.,]/g, ''), { ...limits, decimals: 1 }),
      onChange: (v) => {
        form.tempo = { ...form.tempo, [part]: v };
        live.fig?.setTempo(form.tempo);
      } });
    return [numberRow(t('film.pace.out'), valueStepper, one(out, PACE.way)),
      numberRow(t('film.pace.hold'), valueStepper, one('hold', PACE.hold)),
      numberRow(t('film.pace.back'), valueStepper, one(out === 'up' ? 'down' : 'up', PACE.way))];
  };

  // "Looks like": the suggestions, then every catalogue figure (More…)
  const grid = h('div', { class: 'myex-like', role: 'radiogroup', 'aria-labelledby': ids.like });
  const drawGrid = () => {
    // each tile with its movement: a suggestion's (Jump, drawn by a jumping jack), else the figure's exercise's
    const tiles = more
      ? CATALOGUE.filter((x) => typeof x.fig === 'string' && figureInfo(x.fig))
        .filter((x, i, all) => all.findIndex((y) => y.fig === x.fig) === i)
        .map((x) => ({ fig: x.fig, pattern: x.pattern, label: text(exerciseName(x.id)) }))
      : options.map((o) => ({ fig: o.fig, pattern: o.pattern, label: t(o.label) }));
    const buttons = tiles.map((tile) => {
      const svg = stillFigure(tile.fig, { pose: 'clear' });
      const on = tile.fig === form.fig;
      return h('button', { class: 'myex-like__tile', type: 'button', role: 'radio', 'aria-checked': String(on),
        tabindex: on || (!tiles.some((x) => x.fig === form.fig) && tile === tiles[0]) ? '0' : '-1',
        dataset: { fig: tile.fig }, onClick: () => {
          form.fig = tile.fig;
          form.pattern = tile.pattern ?? null;
          for (const b of grid.querySelectorAll('.myex-like__tile')) {
            b.setAttribute('aria-checked', String(b.dataset.fig === form.fig));
            b.tabIndex = b.dataset.fig === form.fig ? 0 : -1;
          }
        } },
      h('span', { class: ['sed-thumb', !svg && 'sed-thumb--icon'], 'aria-hidden': 'true' }, svg ?? icon('dumbbell')),
      h('span', { class: 'myex-like__name' }, tile.label));
    });
    grid.replaceChildren(...buttons);
    moreBtn.textContent = t(more ? 'myex.less' : 'myex.more');
    moreBtn.setAttribute('aria-expanded', String(more));
  };
  const moreBtn = h('button', { class: 'btn btn--text myex-more', type: 'button', dataset: { fk: 'myex-more' },
    onClick: () => {
      more = !more;
      drawGrid();
    } });
  grid.addEventListener('keydown', (e) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!delta) return;
    const all = [...grid.querySelectorAll('.myex-like__tile')];
    const i = all.indexOf(globalThis.document?.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = all[(i + delta + all.length) % all.length];
    next.focus();
    next.click();
  });
  const movementField = () => field(ids.like, t('film.movement'),
    chips(ids.like, PATTERNS.map((p) => ({ id: p, label: movementKey(p) })),
      (p) => form.pattern === p, (p) => {
        form.pattern = p;
        kept.add('pattern');
      }));

  const areaField = () => field(ids.area, t('myex.areas'), chips(ids.area, AREA_ORDER.map((a) => ({ id: a, label: `exc.area.${a}` })),
    (a) => form.area.includes(a), (a) => {
      form.area = form.area.includes(a) ? form.area.filter((x) => x !== a) : [...form.area, a];
      kept.add('area');
      if (!form.move) return;
      recolour();
      mountFig();
    }));
  const tipsField = () => field(ids.tips, t('myex.tips'),
    h('div', { class: 'stack myex-tips', role: 'group', 'aria-labelledby': ids.tips, style: { '--gap': '8px' } }, form.tips.map((tip, i) => {
      const input = h('input', { class: 'input', type: 'text', maxlength: String(MYEX_LIMITS.tip), autocomplete: 'off',
        enterkeyhint: i < MYEX_LIMITS.tips - 1 ? 'next' : 'done', value: tip,
        'aria-label': t('myex.tipN', { number: i + 1 }), dataset: { fk: `myex-tip-${i}` } });
      input.addEventListener('input', () => {
        form.tips[i] = input.value;
        kept.add('tips');
      });
      return input;
    })));

  const body = h('div', { class: 'myex' });
  const draw = () => {
    nameInput.value = form.name;
    if (form.name.trim()) showErr(null);
    body.replaceChildren(...[
      form.move ? filmBox() : filmRow(),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.name }, t('myex.name')), nameInput,
        h('p', { class: 'field__hint', id: `${ids.name}-hint` }, t('myex.nameHint')), nameErr),
      form.move && movementField(),
      equipField(),
      field(ids.measure, t('sed.dose.measure'), measure()),
      h('div', { class: 'stack', style: { '--gap': '8px' } }, numbers, numberErr.el),
      form.move && !isHoldTempo(form.tempo) && field(ids.pace, t('film.pace'), h('p', { class: 'field__hint' }, t('film.paceHint')), pace),
      !form.move && field(ids.like, t('myex.looksLike'), h('p', { class: 'field__hint' }, t('myex.looksLikeHint')), grid, moreBtn),
      areaField(),
      tipsField(),
    ].filter(Boolean));
    drawNumbers();
    if (!form.move) drawGrid();
    mountFig();
  };

  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'myex-save' } },
    icon('check'), t('common.save'));
  let close = () => {};
  let saving = false;
  save.addEventListener('click', async () => {
    if (saving) return;
    for (const s of live.steppers) s.commit();
    form.name = nameInput.value;
    if (!form.name.trim()) {
      showErr('myex.err.name');
      nameInput.focus();
      return;
    }
    const mine = ownExerciseList(lib());
    if (!prev && mine.length >= MYEX_LIMITS.exercises) {
      showErr('myex.full');
      return;
    }
    const exId = prev?.id ?? newOwnId(Date.now(), list(lib()?.exercises).map((x) => x?.id));
    const x = exerciseFromForm(form, { id: exId, lang: prev?.lang ?? uiLang(ctx), prev, looksLike: options });
    if (!x) {
      showErr('myex.err.name');
      return;
    }
    saving = true;
    try {
      await ctx.library.update((l) => {
        const others = list(l.exercises).filter((e) => e?.id !== x.id);
        const at = list(l.exercises).findIndex((e) => e?.id === x.id);
        l.exercises = at >= 0 ? list(l.exercises).map((e) => (e?.id === x.id ? x : e)) : [...others, x];
        l.workouts = refreshCopies(l.workouts, x);
      });
    } catch (err) {
      saving = false;
      refusal(ctx, err);
      return;
    }
    saving = false;
    close('saved');
    try { onSaved?.(x); } catch (err) { console.error('[myex] onSaved', err); }
  });

  close = openForm(ctx, body, {
    title: t(prev ? 'myex.editTitle' : 'myex.newTitle'), cls: 'sheet--myex', actions: save,
    onClose: () => {
      open = false;
      for (const s of live.steppers) s.commit();   // a number still being typed counts
      live.fig?.destroy();
      for (const s of live.steppers.splice(0)) s.destroy();
    },
  }, {
    key: formKey,
    changes: () => (JSON.stringify(form) === start ? null : { form, kept: [...kept] }),
    onShow: () => {
      open = true;
      draw();
    },
  });
  return close;
}

/**
 * The list of your own exercises (the Workouts tab's ⋯ "Your own exercises"): edit, delete (when no workout uses
 * it), "+ New exercise".
 * @param {object} ctx
 * @returns {() => void} close
 */
export function openMyExercises(ctx) {
  const lib = () => ctx.library?.get?.() ?? null;
  const body = h('div', { class: 'myex-list' });
  const newBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'myex-new' } },
    icon('plus'), t('myex.new'));
  const st = { offs: [], alive: true };
  const draw = (focus = null) => {
    if (!st.alive) return;
    const active = globalThis.document?.activeElement;
    const fk = focus ?? (active && body.contains(active) ? active.dataset?.fk ?? null : null);
    const mine = ownExerciseList(lib());
    const full = mine.length >= MYEX_LIMITS.exercises;
    newBtn.disabled = full;
    body.replaceChildren(...[
      mine.length ? h('div', { class: 'list' }, mine.map((x) => {
        const svg = stillFigure(figureOf(x), { pose: 'clear' });
        return h('div', { class: 'list-row list-row--static myex-row', dataset: { ex: x.id } },
          h('span', { class: ['sed-thumb', 'sed-thumb--sm', !svg && 'sed-thumb--icon'], 'aria-hidden': 'true' },
            svg ?? icon('dumbbell')),
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title myex-row__name' }, x.name),
            h('span', { class: 'list-row__sub' }, t('exc.tile', { equipment: { key: `equip.${x.equip}` }, dose: tileDose(x) }))),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('myex.editAria', { name: x.name }),
            dataset: { fk: `myex-edit-${x.id}` }, onClick: () => openMyExerciseSheet(ctx, { id: x.id }) }, icon('edit')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('myex.deleteAria', { name: x.name }),
            dataset: { fk: `myex-delete-${x.id}` }, onClick: () => remove(x) }, icon('trash')));
      })) : h('p', { class: 'sheet__lead' }, t('myex.empty')),
      full && h('p', { class: 'dq' }, icon('info'), h('span', null, t('myex.full')))].filter(Boolean));
    if (fk) {
      const el = body.querySelector(`[data-fk="${CSS.escape(fk)}"]`) ?? (fk === 'myex-new' ? newBtn : null);
      el?.focus?.({ preventScroll: true });
    }
  };
  const remove = async (x) => {
    const using = workoutsUsing(lib()?.workouts, x.id);
    if (using.length) {
      const names = using.map((w) => (typeof w.name === 'string' && w.name ? w.name : t(`sw.${w.id}.name`)));
      await ctx.ui?.confirm?.({ title: t('myex.inUseTitle', { name: x.name }),
        body: t('myex.inUse', { names: namesValue(names) }), okText: t('common.gotIt'), cancelText: t('common.close') });
      return;
    }
    const ok = await ctx.ui?.confirm?.({ title: t('myex.deleteConfirm', { name: x.name }), okText: t('myex.deleteOk'),
      danger: true });
    if (!ok) return;
    try {
      await ctx.library.update((l) => { l.exercises = list(l.exercises).filter((e) => e?.id !== x.id); });
    } catch (err) {
      refusal(ctx, err);
      return;
    }
    draw('myex-new');
  };
  newBtn.addEventListener('click', () => {
    if (!newBtn.disabled) openMyExerciseSheet(ctx);
  });
  draw();
  if (typeof ctx.events?.on === 'function') st.offs.push(ctx.events.on('library', () => draw()));
  return (ctx.ui?.sheet ?? ctx.dom.sheet)([h('p', { class: 'sheet__lead' }, t('myex.lead')), body], {
    title: t('myex.listTitle'), cls: 'sheet--myex-list', base: true, actions: newBtn,
    onClose: () => {
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
    },
  });
}
