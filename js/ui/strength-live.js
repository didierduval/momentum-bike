// The player's logic (2.0 H8; UX_SPEC §5.16, §7.37, §9.23, PLAN §4.7): the pure view model the player screen
// (js/ui/views/train.js, H7) draws every 250 ms from ctx.strength.stats() — the phase, the header, the bar, the stage,
// the overline, the name, the target and "last time" lines, the Done block and what a tap on it (or on the stage)
// does, the controls, the rest's −15 s / +15 s, the "what you did" row and what its load chip offers, the next-up card,
// the waiting screen after an away, the paused sheet — sized for the window (portrait, landscape, short windows, the
// pop-up view), with every accessible name; and the 250 ms frame loop, which only reads the engine (js/app.js ticks
// it). #sr-live is never the view's: js/ui/strength-audio.js announces the cues' lines, never a countdown. Copy: the
// H8 block of js/i18n/en.js (`sp.*`, `wopt.*`); loads only through format.fmtLoad. Nothing runs at import time (no
// copy, no Intl).

import { fmtDuration, fmtInt, fmtLoad, fmtMinutes, isNum, sayDuration } from '../core/format.js';
import { exerciseById } from '../core/exercises.js';
import { paceOf } from '../core/moves.js';
import { figureOf, moveSide } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { BAND_LEVELS } from '../core/library.js';
import { STRENGTH_RULES } from '../train/strength-run.js';
import { PROGRESS_RULES, paceAhead } from '../train/strength-progress.js';   // 2.5.0 the pace
import { STRINGS, speech, t, tParts } from './strings.js';

/** The player's numbers (PLAN §4.7, §4.11; UX_SPEC §5.16). Sizes in CSS px, times in seconds unless named. */
export const PLAYER_RULES = Object.freeze({
  frameMs: 250,              // the frame loop
  overlineMaxPx: 200,        // the overline drops its round part above this (§4.11)
  overlineCharPx: 6.8,       // ≈ one uppercase character of the 11 px bold overline (+0.09em): measured "SET 2 OF 3 ·
                             // ROUND 1 OF 3" ≈ 160 px, DE "SATZ 2 VON 3 · RUNDE 1 VON 3" ≈ 187 px
  subMinPx: 220,             // the header sub-line drops "about 11 min left" in a narrower column
  ariaStepSec: 5,            // the rest's accessible name moves in steps of 5 s (refreshed at most every 5 s)
  awayNoticeSec: STRENGTH_RULES.awayToastSec,   // the "You were away" toast after an away of 10 s or more
  stillThereSec: STRENGTH_RULES.stillThereSec,  // "Still there?" on the paused sheet after 10 min
  shortSec: 60,              // under 60 s of active time Finish asks "That was a short one" (the bike rule)
  repsMax: STRENGTH_RULES.repsMax,              // the "what you did" row: reps 0–200, seconds ±5 (0–3600)
  secStep: 5,
  secMax: 3600,
  restStepSec: 15,           // −15 s / +15 s
  restMaxSec: STRENGTH_RULES.restMaxSec,
  soonSec: 10,               // 4.17.0: a rest between two poses planned shorter than this shows the next one, not a ring ('soon')
});

/**
 * The window sizes (PLAN §4.7 "Layouts"), in CSS px: portrait (390 × 844: Done 144 and ring 200, or 120 and 180 under
 * 700 px tall) · landscape (844 × 390: two columns, the stage a ≈ 342 px square on the left; during a rest the next
 * exercise's still) · compact (a frame under 560 px tall: 412 × 430, 360 × 400, 455 × 412 — a 96 px still beside the
 * name) · popup (under 360 px tall, 360 × 320: no still, the next-up card on one line, the fix row behind "Fix").
 */
export const PLAYER_LAYOUTS = Object.freeze({
  portrait: Object.freeze({ headerPx: 56, donePx: 144, ringPx: 200, controlsPx: 64, stage: 'figure', nextStillPx: 72,
    stillPx: 0 }),
  portraitShort: Object.freeze({ headerPx: 56, donePx: 120, ringPx: 180, controlsPx: 64, stage: 'figure',
    nextStillPx: 72, stillPx: 0 }),
  landscape: Object.freeze({ headerPx: 48, donePx: 112, ringPx: 160, controlsPx: 56, stage: 'figure', nextStillPx: 72,
    stillPx: 0 }),
  compact: Object.freeze({ headerPx: 48, donePx: 104, ringPx: 140, controlsPx: 56, stage: 'still', nextStillPx: 72,
    stillPx: 96 }),
  popup: Object.freeze({ headerPx: 48, donePx: 88, ringPx: 112, controlsPx: 56, stage: 'none', nextStillPx: 0,
    stillPx: 0 }),
});

const P = PLAYER_RULES;
const SEP = ' · ';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const has = (key) => typeof STRINGS[key] === 'string';

// ---- the window ---------------------------------------------------------------------------------------------------

/**
 * The player's layout for a window (or the frame the player gets).
 * @param {{ width?: number, height?: number, landscape?: boolean, subWidth?: number }} [win] landscape: force (true)
 *   or forbid (false) the two columns; subWidth: the header sub-line's measured width, when the view knows it
 * @returns {{ kind: 'portrait'|'landscape'|'compact'|'popup', width: number, height: number, headerPx: number,
 *   donePx: number, ringPx: number, controlsPx: number, stage: 'figure'|'still'|'none', stagePx: number,
 *   stillPx: number, nextStillPx: number, columnPx: number, subPx: number, overlinePx: number, oneLine: boolean,
 *   fixChip: boolean, dropLeft: boolean }} stagePx: the stage's height (portrait, between 160 and 400: 400 at
 *   390 × 844, ≈ 264 at 360 × 640), its side (landscape) or the still's side (compact); columnPx: the text column;
 *   dropLeft: the header sub-line keeps only "Exercise 3 of 8"
 */
export function playerLayout({ width, height, landscape, subWidth } = {}) {
  const w = isNum(width) && width > 0 ? width : 390;
  const h = isNum(height) && height > 0 ? height : 844;
  let kind = 'portrait';
  if (h < 360) kind = 'popup';
  else if (landscape === true || (landscape !== false && w > h && w >= 600)) kind = 'landscape';
  else if (h < 560) kind = 'compact';
  const base = kind === 'portrait' ? (h < 700 ? PLAYER_LAYOUTS.portraitShort : PLAYER_LAYOUTS.portrait)
    : PLAYER_LAYOUTS[kind];
  const gutter = 16;
  let stagePx = 0;
  let columnPx = w - 2 * gutter;
  if (kind === 'portrait') {
    // header, bar 16, name block ≈ 88, gaps 24, the Done block, controls and 8 px above the bottom inset
    stagePx = Math.round(clamp(h - (base.headerPx + 16 + 88 + 24 + base.donePx + base.controlsPx + 8), 160, 400));
  } else if (kind === 'landscape') {
    stagePx = Math.round(Math.max(160, Math.min(h - 48, w * 0.44 - gutter)));
    columnPx = Math.max(160, w - stagePx - 3 * gutter);
  } else if (kind === 'compact') {
    stagePx = base.stillPx;
  }
  // the header sub-line runs under the clock, beside the 40 px ring and its 12 px gap
  const subPx = isNum(subWidth) && subWidth > 0 ? subWidth : columnPx - 52;
  // the overline: 200 px at most, less where its column is narrower (beside the compact still)
  const overlineCol = kind === 'compact' ? columnPx - base.stillPx - 12 : columnPx;
  const overlinePx = Math.max(0, Math.min(P.overlineMaxPx, overlineCol));
  return {
    kind, width: w, height: h, headerPx: base.headerPx, donePx: base.donePx, ringPx: base.ringPx,
    controlsPx: base.controlsPx, stage: base.stage, stagePx, stillPx: base.stillPx, nextStillPx: base.nextStillPx,
    columnPx, subPx, overlinePx, oneLine: kind === 'popup', fixChip: kind === 'popup', dropLeft: subPx < P.subMinPx,
  };
}

/** Whether an uppercase overline fits `px` (the character proxy of §4.11). */
function overlineFits(text, px) {
  return Array.from(text).length * P.overlineCharPx <= px;
}

// ---- names --------------------------------------------------------------------------------------------------------

/** Your own exercise in the workout that runs (2.1), or null. */
function ownExercise(ex, workout) {
  const list = Array.isArray(workout?.exercises) ? workout.exercises : [];
  return list.find((x) => isObj(x) && x.id === ex) ?? null;
}

/**
 * The display name of an exercise: `nameOf(ex)` when given, else your own exercise as typed, else `ex.<id>.name`,
 * else ''.
 * @param {string|null} ex
 * @param {{ nameOf?: ((ex: string) => string)|null, workout?: object|null }} [opts]
 * @returns {string}
 */
export function exerciseName(ex, { nameOf = null, workout = null } = {}) {
  if (typeof ex !== 'string' || !ex) return '';
  if (typeof nameOf === 'function') {
    try {
      const n = nameOf(ex);
      if (typeof n === 'string' && n.trim()) return n.trim();
    } catch { /* the default below */ }
  }
  const own = ownExercise(ex, workout);
  if (typeof own?.name === 'string' && own.name.trim()) return own.name.trim();
  return has(`ex.${ex}.name`) ? t(`ex.${ex}.name`) : '';
}

/** The form said inside a sentence ("Your plank ended…"): your own name, `ex.<id>.voice`, else the name. */
function voiceName(ex, opts) {
  const own = ownExercise(ex, opts.workout);
  if (typeof own?.name === 'string' && own.name.trim()) return own.name.trim();
  return has(`ex.${ex}.voice`) ? t(`ex.${ex}.voice`) : exerciseName(ex, opts);
}

/** An exercise's figure, tempo, usual dose and its mode: the catalogue's, else your own exercise's (the movement you
 * filmed, else the catalogue figure it "Looks like"). */
function exerciseInfo(ex, workout) {
  const src = exerciseById(ex) ?? ownExercise(ex, workout);
  const tempo = paceOf(src);
  return {
    fig: figureOf(src) ?? (typeof ex === 'string' && ex ? ex : null),   // 4.4: your own exercise as you filmed it
    tempo: tempo ? { ...tempo } : null,
    dose: isObj(src?.dose) ? src.dose : null,
    mode: src?.mode === 'time' || src?.mode === 'reps' ? src.mode : null,
    perSide: src?.perSide === true,   // 3.4: an each-side exercise ("Alternate sides" when played as one set)
  };
}

/**
 * The side each each-side figure's own drawing works (2.1 fix): 'R' its right, 'L' its left — the figure's own side,
 * in either view. The rig draws a figure's near limbs as its right side (js/figure/rig.js: a side view faces +x, so
 * its near side is its right; a front view's N is its right, on the image's left), and the pose files
 * (js/figure/poses*.js) draw each of these working one side, which names it: the reverse lunge by its front leg, the
 * dead bug and the bird dog by the leg that reaches (the far arm reaches with it), the band lateral walk by the leg it
 * leads with, the side plank by the forearm it is held on. tests/integration-2-1.test.mjs checks each against the
 * drawing.
 */
export const DRAWN_SIDES = Object.freeze({
  'reverse-lunge': 'R',                 // the near leg in front (the far one steps back)
  'side-plank': 'L',                    // held on its left forearm (the far elbow pinned on the mat)
  'dead-bug': 'R',                      // the near leg straightens as the far arm reaches overhead
  'bird-dog': 'R',                      // the near leg reaches back as the far arm reaches forward
  'worlds-greatest-stretch': 'R',       // the near leg in front, the near arm turning up
  'kneeling-hip-flexor-stretch': 'R',   // the near knee down: that hip opens
  'hamstring-stretch': 'R',             // the near leg up
  'banded-lateral-walk': 'R',           // leads with its right leg (N, the image's left) out to its right
  'one-arm-dumbbell-row': 'R',          // the near arm rows
  // 2.8
  'single-leg-glute-bridge': 'R',       // the near foot planted (the far leg straight, riding along)
  'lateral-lunge': 'R',                 // sits into its right hip (N, the image's left), the left leg straight
  'bicycle-crunch': 'R',                // the right (near) knee comes in, the chest turning to it
  'russian-twist': 'R',                 // the chest turns to its right (the near side)
  'donkey-kick': 'R',                   // the near leg kicks back
  'banded-pallof-press': 'R',           // the band tied to its right (the image's left) pulls that way
  'split-squat': 'R',                   // the near foot in front
  'single-leg-romanian-deadlift': 'R',  // stands on the near leg, the far one rising behind
  // 2.12: a stretch names the side it stretches
  'standing-quad-stretch': 'R',         // the near heel pulled up behind
  'seated-hamstring-stretch': 'R',      // the near leg long, the far foot against it
  'it-band-stretch': 'R',               // the near leg crossed behind, that hip pushed out
  'side-lunge-stretch': 'R',            // the near leg long (its inner thigh), sitting into the far hip
  'figure-four-stretch': 'R',           // the near ankle crossed over the far knee
  'wall-calf-stretch': 'R',             // the near leg behind, its heel down
  'bent-knee-calf-stretch': 'R',        // the near leg behind, its heel down
  'knee-to-wall-stretch': 'R',          // the near foot in front, its knee to the wall
  'lying-spinal-twist': 'R',            // the knees drop to its right (toward the viewer)
  'neck-side-stretch': 'R',             // the head tilts to its right (the image's left)
  'wall-chest-stretch': 'R',            // the near arm back on the wall
  // 2.13.2 yoga
  'warrior-two': 'R',                   // the near (right) knee bent over its ankle
  'triangle-pose': 'R',                 // leans over the near (right) leg, that hand to the shin
  'tree-pose': 'L',                     // stands on its left leg, the right foot on that thigh
  // 2.13.3 Pilates
  'single-leg-stretch': 'R',            // the near knee held in while the far leg reaches
  'side-lying-leg-lift': 'R',           // lying on its left side, the top (right) leg lifts
});

/**
 * Whether an each-side set's figure is drawn mirrored (2.1 fix; UX §5.16.3): the side pill names the figure's own
 * side, never a mirror image — "Left" shows the figure working its left side — so a figure is mirrored when the named
 * side is not the one its drawing works (DRAWN_SIDES). A figure not listed there (your own each-side exercise that
 * "Looks like" a figure working both sides alike) counts as drawn on its right, the rig's near side; a filmed figure
 * (4.4) says which side it works itself. Mirroring swaps a figure's two sides in either view. No side (a set that is
 * not one side): false.
 * @param {'L'|'R'|null|undefined} side
 * @param {string|null|undefined} fig the figure (the catalogue's `fig`, or your own exercise's "Looks like")
 * @returns {boolean}
 */
export function mirrorFor(side, fig) {
  if (side !== 'L' && side !== 'R') return false;
  const drawn = typeof fig === 'string' && Object.hasOwn(DRAWN_SIDES, fig) ? DRAWN_SIDES[fig] : moveSide(fig) ?? 'R';
  return side !== drawn;
}

// ---- targets ------------------------------------------------------------------------------------------------------

/** A band in words: "Red · Medium" (spoken "Red, Medium"), or the level hint "Medium band" (no band of his listed). */
function bandText(band, { spoken = false } = {}) {
  if (!isObj(band) || !isNum(band.level)) return '';
  const lv = Math.round(band.level);
  if (!has(`band.level.${lv}`)) return '';
  const level = t(`band.level.${lv}`);
  const colourKey = typeof band.colour === 'string' ? `band.color.${band.colour}` : '';
  const colour = colourKey && has(colourKey) ? t(colourKey) : '';
  if (!colour) return t('sp.bandLevel', { level });
  return spoken ? `${colour}, ${level}` : t('sp.band', { colour, level });
}

/** The load of a target or a logged set: a weight through fmtLoad ("8 kg", "2 × 8 kg"), or its band. */
function loadText(x, units, opts = {}) {
  if (isNum(x?.kg) && x.kg > 0) return fmtLoad(x.kg, units, { pair: x.pair === true });
  return bandText(x?.band, opts);
}

/** A length in words: "30 seconds", "2 minutes", "1 minute 30 seconds". */
function sayTime(sec) {
  if (!isNum(sec) || sec < 0) return '';
  const s = Math.round(sec);
  if (s < 60 || s % 60 === 0 || s >= 3600) return sayDuration(s);
  const whole = Math.floor(s / 60) * 60;
  return speech('sp.say.duration', { minutes: { sec: whole }, seconds: { sec: s - whole } });
}

/** "12 reps" / "1 rep", "0:30" (spoken: "30 seconds") of a target or a set. */
function amountText(x, mode, { spoken = false } = {}) {
  const m = mode === 'time' || mode === 'reps' ? mode : isNum(x?.sec) && !isNum(x?.reps) ? 'time' : 'reps';
  if (m === 'time') {
    if (!isNum(x?.sec)) return '';
    return spoken ? sayTime(x.sec) : fmtDuration(x.sec);
  }
  return isNum(x?.reps) ? t('sp.reps', { n: Math.round(x.reps) }) : '';
}

function sideText(side) {
  if (side === 'L') return t('sp.side.left');
  if (side === 'R') return t('sp.side.right');
  return '';
}

/**
 * A set's target in one line: "12 reps · Red · Medium", "0:30 · Left", "12 reps · 2 × 8 kg", "0:40 each side".
 * @param {object|null} target SetTarget { reps, sec, kg, band, pair }
 * @param {{ units?: 'metric'|'imperial', mode?: 'reps'|'time'|null, side?: 'L'|'R'|'each'|null,
 *   spoken?: boolean }} [opts] side 'each': "each side" after the amount (a workout page's row); spoken: the words of
 *   an accessible name ("12 reps, Red, Medium", "30 seconds")
 * @returns {string}
 */
export function targetText(target, { units = 'metric', mode = null, side = null, spoken = false } = {}) {
  if (!isObj(target)) return '';
  const u = units === 'imperial' ? 'imperial' : 'metric';
  const amount = amountText(target, mode, { spoken });
  const parts = [];
  if (amount) parts.push(side === 'each' ? t('sp.eachSide', { amount }) : amount);
  const load = loadText(target, u, { spoken });
  if (load) parts.push(load);
  if (side === 'L' || side === 'R') parts.push(sideText(side));
  return parts.join(spoken ? ', ' : SEP);
}

/**
 * What comes after this step, in one line: "Next: Push-up · 10 reps" ('' when nothing comes).
 * @param {object|null} next a StepView (stats().next)
 * @param {{ units?: 'metric'|'imperial', nameOf?: ((ex: string) => string)|null, workout?: object|null }} [opts]
 * @returns {string}
 */
export function nextText(next, { units = 'metric', nameOf = null, workout = null } = {}) {
  if (!isObj(next) || typeof next.ex !== 'string') return '';
  const name = exerciseName(next.ex, { nameOf, workout });
  const target = targetText(next.target, { units, mode: next.mode, side: next.side });
  const what = [name, target].filter(Boolean).join(SEP);
  return what ? t('sp.next', { what }) : '';
}

/** "12 reps · 8 kg" of a step's `prev` (strength-records.lastSets) for "Last time: …", or ''. */
function lastValue(prev, units, { spoken = false } = {}) {
  if (!isObj(prev)) return '';
  return [amountText(prev, prev.mode, { spoken }), loadText(prev, units, { spoken })].filter(Boolean)
    .join(spoken ? ', ' : SEP);
}

/**
 * "3 × 12–15 reps" (or "3 × 0:20–0:45") from an exercise's dose (PLAN §3.2; `range` per set), or '' — also when the
 * set runs in the other mode than the exercise's own (dead bug as 40 s in Core 10: its usual dose counts reps).
 */
function usualValue(dose, mode, exMode) {
  if (!isObj(dose) || !isNum(dose.sets) || dose.sets < 1) return '';
  if ((mode === 'time' || mode === 'reps') && exMode && mode !== exMode) return '';
  const sets = Math.round(dose.sets);
  const range = Array.isArray(dose.range) && isNum(dose.range[0]) && isNum(dose.range[1]) ? dose.range : null;
  const timed = (exMode ?? mode) === 'time' || (!exMode && mode !== 'reps' && isNum(dose.sec) && !isNum(dose.reps));
  if (timed) {
    if (range && range[0] !== range[1]) {
      return t('sp.dose.timeRange', { sets, low: fmtDuration(range[0]), high: fmtDuration(range[1]) });
    }
    const sec = range ? range[0] : dose.sec;
    return isNum(sec) ? t('sp.dose.time', { sets, time: fmtDuration(sec) }) : '';
  }
  if (range && range[0] !== range[1]) return t('sp.dose.repsRange', { sets, low: range[0], high: range[1] });
  const reps = range ? range[0] : dose.reps;
  return isNum(reps) ? t('sp.dose.reps', { sets, n: Math.round(reps) }) : '';
}

/** The numeral and its word of a count ("12" · "reps"), split as the dictionary orders `sp.reps`. */
function countParts(n) {
  const text = t('sp.reps', { n });
  const parts = tParts('sp.reps', { n });
  const num = parts.filter((p) => p.param === 'n').map((p) => p.text).join('').trim();
  const value = num || fmtInt(n);
  const unit = num ? parts.filter((p) => p.param !== 'n').map((p) => p.text).join('').trim()
    : text.replace(fmtInt(n), '').trim();
  return { value, unit, text };
}

// ---- the phase ----------------------------------------------------------------------------------------------------

/**
 * The screen a frame shows (null: no workout started, or it is finished): 'ready' the get-ready · 'lead' the 3-2-1
 * "Starts in" of a timed set (or of a rep set that ends on its own) · 'reps' a rep set waiting for Done · 'auto' a rep
 * set that ends on its own · 'timed' a timed set counting down · 'timeUp' a timed set at 0:00 waiting for Done (Move
 * on by itself off) · 'waiting' a set waiting for Start (after an away, with Move on by itself off, after a restore) ·
 * 'switch' the 5 s "Switch sides" · 'rest' · 'soon' a rest under 10 s between two stretches, yoga poses or Pilates
 * moves (4.17.0: the next one as the get-ready shows it) · 'done' the end ("Workout done"). A pause keeps the phase it froze.
 * @param {object|null} stats StrengthStats
 * @returns {'ready'|'lead'|'reps'|'auto'|'timed'|'timeUp'|'waiting'|'switch'|'rest'|'soon'|'done'|null}
 */
export function playerPhase(stats) {
  const s = isObj(stats) ? stats : null;
  if (!s || (s.state !== 'running' && s.state !== 'paused') || !s.phase) return null;
  switch (s.phase) {
    case 'prep': return 'ready';
    case 'switch': return 'switch';
    case 'rest': return soonRest(s) ? 'soon' : 'rest';
    case 'complete': return 'done';
    case 'await': return s.wait === 'done' ? 'timeUp' : 'waiting';
    case 'work':
      if (isNum(s.leadInSec) && s.leadInSec > 0) return 'lead';
      if (s.step?.mode === 'time') return 'timed';
      return s.step?.auto === true ? 'auto' : 'reps';
    default: return null;
  }
}

/**
 * 4.17.0: whether a rest is too short for a screen of its own: between two stretches, yoga poses or Pilates moves (the step's
 * `flow`), never beside a strength exercise, whose "what you did" row stays in every rest (2.10.6, the rider's wish). Its
 * planned length decides, so − and + never swap the screen under the finger. Not an EMOM's rest (another length every minute), and not the rest
 * after a set that ended while he was away (the toast says "fix it below", and the row is there), nor one before a
 * timed set that waits for Start ("Move on by itself" off).
 */
function soonRest(s) {
  const st = isObj(s.step) ? s.step : null;
  return !!st && st.flow === true && isNum(st.sec) && st.sec < P.soonSec && st.restKind !== 'minute' && isObj(s.next)
    && !(isObj(s.away) && s.away.setsEnded > 0 && s.last?.away === true)
    && !(s.autoNext === false && s.next.mode === 'time');
}

/** The phases of a work card (the set itself is on the screen). */
const WORK = Object.freeze(['lead', 'reps', 'auto', 'timed', 'timeUp', 'waiting']);

/**
 * Whether stats().away still describes the screen. The engine keeps it until the next tap, but only the screen the
 * rider came back to is about the away: the set waiting for Start, a rep set that started from the return, or — after
 * a set that ended while he was away (its entry `away: true`) — the rest or side switch straight after that set, a rep
 * set that started from the return straight after it, and the right side after that switch. A step that began by
 * itself later (in a circuit that needs no tap, every later step) is not: no "Welcome back" there, no "what you did"
 * row of an older set, no toast.
 * @param {object} s StrengthStats
 * @param {string|null} phase playerPhase(s)
 * @returns {boolean}
 */
function awayCurrent(s, phase) {
  const a = isObj(s.away) ? s.away : null;
  if (!a || !phase || phase === 'done') return false;
  if (a.waiting === true) return phase === 'waiting';
  if (a.restsDone > 0) return WORK.includes(phase);   // a rest ended meanwhile: a rep set started from the return
  const last = isObj(s.last) && s.last.away === true && isNum(s.last.i) ? s.last : null;
  if (!(a.setsEnded > 0) || !last || !isNum(s.index)) return false;
  if (s.index === last.i + 1) return phase === 'rest' || phase === 'switch' || WORK.includes(phase);
  return s.index === last.i + 2 && last.side === 'L' && s.step?.side === 'R' && WORK.includes(phase);
}

/** The work step a frame is about: the step itself, or the next work step (get-ready, switch, rest). */
function cardStep(stats, phase) {
  if (phase === 'ready' || phase === 'rest' || phase === 'soon' || phase === 'switch') return isObj(stats.next) ? stats.next : null;
  if (WORK.includes(phase)) return isObj(stats.step) ? stats.step : null;
  return null;
}

/**
 * A work card's overline (CSS uppercases it): "Set 2 of 3 · Round 1 of 3", the round part dropped when the line
 * would not fit its width; one set of one round reads "Warm-up" / "Cool-down" in those blocks, else "Exercise 3 of 12".
 */
function workOverline(step, stats, px) {
  const sets = isObj(step) && step.sets > 1;
  const rounds = isObj(step) && step.rounds > 1;
  if (sets && rounds) {
    const both = t('sp.setRound', { n: step.set, count: step.sets, r: step.round, rounds: step.rounds });
    return overlineFits(both, px) ? both : t('sp.set', { n: step.set, count: step.sets });
  }
  if (sets) return t('sp.set', { n: step.set, count: step.sets });
  if (rounds) return t('sp.round', { n: step.round, count: step.rounds });
  if (step?.blockKind === 'warmup') return t('sp.warmup');
  if (step?.blockKind === 'cooldown') return t('sp.cooldown');
  return isNum(stats.exNo) && isNum(stats.exCount) && stats.exCount > 0
    ? t('sp.exercise', { n: stats.exNo, count: stats.exCount }) : '';
}

/** The rest's overline: "Rest" · "Rest · next exercise" · "Round 2 of 3 next" · "Next: cool-down" ·
 * "Rest · next block". */
function restOverline(stats) {
  const kind = stats.step?.restKind ?? null;
  const next = isObj(stats.next) ? stats.next : null;
  if (kind === 'next') return t('sp.restNext');
  if (kind === 'minute') return t('fmt.restMinute');   // 2.6.0 EMOM: the rest of the minute
  if (kind === 'round' && next) return t('sp.restRound', { n: next.round, count: next.rounds });
  if (kind === 'block') return next?.blockKind === 'cooldown' ? t('sp.restCooldown') : t('sp.restBlock');
  return t('sp.rest');
}

// ---- the model ----------------------------------------------------------------------------------------------------

/**
 * @typedef {'completeSet'|'go'|'skip'|'back'|'pause'|'resume'|'addRest'|'undoSkip'|'skipExercise'|'keepRest'
 *   |'addWork'|'keepWork'} PlayerAction
 *   what a tap does: the ctx.strength (StrengthRecorder) method of that name, addRest with `arg` (−15 or +15);
 *   3.4 keepRest: a changed rest becomes the rest of the workout's;
 *   finishing and discarding always go through ctx.train (finishModel() says what to ask first)
 * @typedef {{ id: string, label: string, aria: string, enabled: boolean, action: PlayerAction|null,
 *   arg?: number }} PlayerButton
 * @typedef {{ left: number, total: number, frac: number, text: string }} Countdown  seconds left, of `total`; frac:
 *   left ÷ total (the ring's --p, the bar); text: "10" (get-ready, switch, lead-in) or "0:45"
 * @typedef {{
 *   kind: 'startNow'|'lead'|'done'|'endNow'|'doneEarly'|'timeUp'|'start'|'switch',
 *   label: string, caption: string|null, value: string|null, unit: string|null, side: string|null,
 *   primary: boolean, enabled: boolean, action: PlayerAction|null, aria: string, countdown: Countdown|null,
 * }} DoneBlock  the block under the name (layout.donePx tall): 'startNow' the get-ready's countdown and "Start now"
 *   (a tap ends the get-ready) · 'lead' "Starts in" 3 · 2 · 1 (a tap starts the set now; 4.17.0 also a rest under
 *   10 s between two poses: 5 · 4 · 3 · 2 · 1) · 'done' "12 reps" and Done ·
 *   'endNow' a rep set that ends on its own: caption "Ends on its own · tap to end now" and a thin bar (countdown) ·
 *   'doneEarly' the timer "0:24" over its bar and "Done early" (not primary) · 'timeUp' "0:00" and "Time · tap Done" ·
 *   'start' the waiting screen's Start · 'switch' "Switch sides" 5 → 1 (a tap starts the right side now); value: the
 *   numeral, unit: its word ("reps"), side: "Left" / "Right" (the side pill)
 * @typedef {{
 *   ex: string, name: string, line: string, mode: 'reps'|'time', value: number, text: string, unit: string,
 *   min: number, max: number, step: number, load: string, skipped: boolean, away: boolean, status: string,
 *   less: { aria: string, enabled: boolean }, more: { aria: string, enabled: boolean }, skippedLabel: string,
 *   fixLabel: string|null, now?: boolean,
 * }} DidRow  "what you did", the set logged last — fixed with ctx.strength.fixLast({ reps } | { sec } | { kg } |
 *   { band } | { done: false }); fixLabel: the pop-up view hides the row behind this chip; now (2.10.6): a rep set
 *   waiting for Done — the reps Done will log, kept by the view (opts.count), no load
 * @typedef {{
 *   phase: string|null, state: string, paused: boolean, layout: object,
 *   header: { clock: string, clockSec: number, progress: number, exNo: number|null, exCount: number,
 *     exercise: string, left: string, sub: string, hr: { bpm: number, zone: number|null, text: string,
 *     aria: string }|null, clockLabel: string, progressLabel: string, menuLabel: string },
 *   bar: { total: number, index: number, done: number, fill: number },
 *   stage: { show: boolean, ex: string|null, fig: string|null, tempo: object|null, mirror: boolean,
 *     playing: boolean, still: boolean, done: boolean, tap: PlayerAction|null, label: string },
 *   overline: string, title: string, ex: string|null, side: 'L'|'R'|null, sideLabel: string,
 *   sideTag: { kind: 'L'|'R'|'alt', text: string }|null, target: string, load: string,
 *   last: string|null, big: string|null, countdown: Countdown|null, next: string|null,
 *   nextUp: { ex: string, name: string, overline: string, target: string, fig: string|null, mirror: boolean,
 *     tempo: object|null, zoom: string, oneLine: boolean }|null,
 *   setNo: number|null, setCount: number|null, roundNo: number|null, roundCount: number|null,
 *   done: DoneBlock|null, buttons: PlayerButton[], rest: { minus: PlayerButton, plus: PlayerButton,
 *     keep: { text: string, label: string, done: string, action: 'keepRest', from: number, to: number }|null }|null,
 *   did: DidRow|null, waiting: { cause: 'away'|'autoNext'|'restore'|null, wait: 'start'|'done' }|null,
 *   away: { gapSec: number, waiting: boolean, setsEnded: number, restsDone: number, at: number,
 *     notice: string|null }|null,
 *   undo: { until: number, leftMs: number, text: string, label: string, action: 'undoSkip' }|null,
 *   ready: { keepOn: string|null, safety: string|null, voice: { on: boolean, label: string, value: string },
 *     options: string }|null,
 *   pausedSheet: object|null, h1: string, cardLabel: string, stageLabel: string, restLabel: string|null,
 *   announce: null,
 * }} PlayerModel  phase: playerPhase(); layout: playerLayout(); header.sub: "Exercise 3 of 8 · about 11 min left"
 *   (the second part dropped in a column under 220 px); bar: one segment per work set (index: the current or next,
 *   0-based, = total at the end; done: sets done; fill: how far the current one is); stage.tap: the Done block's action
 *   when the stage is a Done target (rep sets, "Time · tap Done", Start), else null; stage.still: draw a still (compact
 *   window, rest, the Moving
 *   pictures setting, reduced motion); stage.playing: the figure moves (get-ready, sets) — paused: frozen; title: the
 *   exercise's name (wraps, never ellipsized; "Workout done" at the end; '' in a rest); last: "Last time: 12 reps ·
 *   8 kg" or "Usual: 3 × 12–15 reps"; load (4.16.1): what to lift in a running rep set ("2 × 8 kg", its band), where
 *   the Done block says the reps — it takes the usual dose's place; big: the frame's numeral; next: "Next: …" during a set; nextUp: a rest's card;
 *   waiting: why a set waits; away: the screen the rider came back to after an away (overline "Welcome back" on its
 *   set until the first tap; null once a later step began by itself) and its toast — show `notice` once per `at`;
 *   undo: the 6 s Undo of a skipped set; ready: the get-ready's lines and its one-tap voice; 3.4 sideTag: the side
 *   on the card ("Left side" / "Right side" for a set done one side at a time, "Alternate sides" for an each-side
 *   exercise played as one set); rest.keep: the question after −15 s / +15 s (null when no later rest is like it);
 *   pausedSheet: pausedModel(); h1, cardLabel (refresh at most every 5 s), stageLabel, restLabel: accessible names
 */

/**
 * The view model of one frame (pure; js/ui/views/train.js draws it). `stats` is ctx.strength.stats(); `opts` what
 * else the screen knows. Every text is final copy, every number a whole value ready to draw. A tap calls the
 * `action` of what was tapped — ctx.strength[action](arg) — and `stage.tap` is the Done block's own action, so the
 * stage is a Done target without a second button in the tab order. `announce` is always null: #sr-live lines are
 * the cues' (js/ui/strength-audio.js), never the view's, so nothing is said twice and a countdown never is.
 * @param {object|null} stats StrengthStats (js/train/strength-run.js)
 * @param {{ units?: 'metric'|'imperial', width?: number, height?: number, landscape?: boolean, subWidth?: number,
 *   nameOf?: (ex: string) => string, workout?: object|null, workoutName?: string, figures?: 'animated'|'still',
 *   reducedMotion?: boolean, keepOn?: boolean, safety?: boolean, voice?: boolean, sets?: object[]|null,
 *   kcal?: number|null, stillThere?: boolean, count?: { index: number, seq: number, reps: number }|null }} [opts]
 *   count (2.10.6): the reps the rider set before Done on the rep set at stats index/seq; width / height: the player's frame; workout:
 *   ctx.strength.workout (your own exercises' names); workoutName: the paused sheet's line; figures:
 *   settings.display.figures; keepOn / safety: show the get-ready's screen-on line and the one-time safety line; voice:
 *   Spoken updates is on; sets: ctx.strength.sets (the paused sheet's reps); kcal: an estimate for the paused sheet;
 *   stillThere: the engine's 600 s 'long-pause' came (after a restore the pause clock starts again); keep (3.4): the
 *   engine's restKeep() during a rest
 * @returns {PlayerModel}
 */
export function playerModel(stats, opts = {}) {
  const s = isObj(stats) ? stats : {};
  const o = isObj(opts) ? opts : {};
  const units = o.units === 'imperial' ? 'imperial' : 'metric';
  const names = { nameOf: typeof o.nameOf === 'function' ? o.nameOf : null,
    workout: isObj(o.workout) ? o.workout : null };
  const phase = playerPhase(s);
  const paused = s.state === 'paused' && phase !== null;
  const live = s.state === 'running' && phase !== null;
  const layout = playerLayout({ width: o.width, height: o.height, landscape: o.landscape, subWidth: o.subWidth });
  const step = phase ? cardStep(s, phase) : null;
  const ex = typeof step?.ex === 'string' && step.ex ? step.ex : null;
  const name = exerciseName(ex, names);
  const side = step?.side === 'L' || step?.side === 'R' ? step.side : null;
  const info = ex ? exerciseInfo(ex, names.workout) : { fig: null, tempo: null, dose: null, mode: null };
  const back = awayCurrent(s, phase);
  const welcome = back && WORK.includes(phase);

  const countdown = countdownOf(s, phase);
  const overline = !phase || phase === 'done' ? ''
    : phase === 'ready' ? t('sp.ready')
      : phase === 'switch' ? t('sp.switch')
        : phase === 'rest' ? restOverline(s)
          : welcome ? t('sp.welcomeBack') : workOverline(step, s, layout.overlinePx);
  const onCard = !!step && phase !== 'rest' && phase !== 'done';
  const lastNow = onCard ? lastValue(step.prev, units) : '';
  const load = onCard && (phase === 'reps' || phase === 'auto') ? loadText(step.target, units) : '';
  const usual = onCard && !lastNow && !load ? usualValue(info.dose, step.mode, info.mode) : '';
  // 2.10.6: the reps the rider set before Done, for this rep set only (`count`: { index, seq, reps } from the view)
  const chosen = phase === 'reps' && isObj(o.count) && o.count.index === s.index && o.count.seq === s.seq
    && isNum(o.count.reps) ? o.count.reps : null;
  const done = doneBlock(phase, { step, name, side, countdown, live, chosen });
  // 3.4: which side, large on the card (the get-ready and the switch name the set that comes)
  const sideTag = !onCard ? null
    : side ? { kind: side, text: t(side === 'L' ? 'play.side.left' : 'play.side.right') }
      : info.perSide && step?.kind === 'work' ? { kind: 'alt', text: t('play.side.alt') } : null;
  const target = onCard ? targetText(step.target, { units, mode: step.mode, side: sideTag ? null : side }) : '';

  const stage = {
    show: phase !== null && layout.stage !== 'none' && (phase !== 'rest' || layout.kind === 'landscape'),
    ex, fig: info.fig, tempo: info.tempo, mirror: mirrorFor(side, info.fig),
    playing: live && ['ready', 'soon', 'reps', 'auto', 'timed'].includes(phase),
    still: layout.stage === 'still' || phase === 'rest' || o.figures === 'still' || o.reducedMotion === true,
    done: phase === 'done',
    tap: live && done?.primary === true && (done.action === 'completeSet' || done.action === 'go') ? done.action : null,
    label: ex && name ? t('fig.aria', { name }) : '',
  };

  return {
    phase, state: typeof s.state === 'string' ? s.state : 'idle', paused, layout,
    header: headerModel(s, phase, layout, o.pace ?? null),
    bar: barModel(s, phase, info.tempo),
    stage,
    overline,
    title: phase === 'done' ? t('sp.doneTitle') : phase === 'rest' ? '' : name,
    ex, side, sideLabel: sideText(side), sideTag,
    // the side is the tag's (3.4), not the target line's
    target, load,
    last: lastNow ? t('sp.last', { value: lastNow }) : usual ? t('sp.usual', { dose: usual }) : null,
    // 3.5.2 (P2): a timed set counting down says its target and last time on one line under the countdown
    timerLine: phase === 'timed' ? [target, lastNow ? t('pl.last', { value: lastNow }) : ''].filter(Boolean).join(' · ') || null
      : null,
    big: done?.value ?? (phase === 'rest' ? countdown?.text ?? null : null),
    countdown,
    next: WORK.includes(phase) && isObj(s.next) ? nextText(s.next, { units, ...names }) || null : null,
    nextUp: phase === 'rest' ? nextUpModel(s.next, { units, names, layout }) : null,
    setNo: isNum(step?.set) ? step.set : null, setCount: isNum(step?.sets) ? step.sets : null,
    roundNo: isNum(step?.round) ? step.round : null, roundCount: isNum(step?.rounds) ? step.rounds : null,
    done,
    buttons: controls(s, phase, live),
    rest: restButtons(s, phase, live, o.keep, adjustOf(o), o.workKeep),
    timed: timedButtons(s, phase, live, o.workKeep, adjustOf(o)),   // 3.6 (D52)
    did: didRow(s, phase, { units, names, layout, back, chosen }),
    waiting: phase === 'waiting' || phase === 'timeUp'
      ? { cause: s.waitCause ?? null, wait: phase === 'timeUp' ? 'done' : 'start' } : null,
    away: back ? awayModel(s, names) : null,
    undo: isObj(s.undo) && isNum(s.undo.until) ? {
      until: s.undo.until, leftMs: Math.max(0, s.undo.until - (isNum(s.at) ? s.at : s.undo.until)),
      text: t('sp.skipped'), label: t('common.undo'), action: 'undoSkip',
    } : null,
    ready: phase === 'ready' ? {
      keepOn: o.keepOn === true ? t('sp.keepOn') : null,
      safety: o.safety === true ? t('sp.safety') : null,
      voice: { on: o.voice === true, label: t('wopt.voice'), value: t(o.voice === true ? 'common.on' : 'common.off') },
      options: t('wopt.title'),
    } : null,
    pausedSheet: paused ? pausedModel(s, o) : null,
    h1: t('sp.sr.h1'),
    cardLabel: onCard || phase === 'ready' || phase === 'switch'
      ? cardLabel(step, phase, { name, side, units, overline }) : '',
    stageLabel: stage.label,
    restLabel: phase === 'rest' ? restLabel(s, { units, names }) : null,
    announce: null,
  };
}

/**
 * The header: the clock (pauses excluded), the ring of planned work done, "Exercise 3 of 8 · about 11 min left" — 2.5.0:
 * on a workout done before, "Exercise 3 of 8 · 0:12 ahead" (or "behind", "level with last time") once a set is logged.
 */
function headerModel(s, phase, layout, pace = null) {
  const exNo = isNum(s.exNo) ? s.exNo : null;
  const exCount = isNum(s.exCount) ? s.exCount : 0;
  const exercise = exNo !== null && exCount > 0 && phase && phase !== 'done'
    ? t('sp.exercise', { n: exNo, count: exCount }) : '';
  const leftSec = isNum(s.leftSec) ? s.leftSec : 0;
  const left = phase && phase !== 'done' && leftSec > 0
    ? t('sp.left', { time: fmtMinutes(Math.ceil(leftSec / 60) * 60) }) : '';
  // 2.6.0: an EMOM says its minute, an AMRAP its round and its time left (in place of the exercise and time left)
  const cur = isObj(s.step) ? s.step : null;
  const fmtTail = isNum(s.capLeftSec) ? t('fmt.capLeft', { round: cur?.round ?? 1, time: fmtDuration(s.capLeftSec) })
    : isNum(cur?.slotNo) && isNum(cur?.slotCount) ? t('fmt.minute', { n: cur.slotNo, count: cur.slotCount }) : '';
  // 2.9.1: an EMOM's minutes fix the clock, so no pace in one; an AMRAP adds it after its round and time left when the
  // rider is ahead or behind (quiet: "level" would only lengthen the line), never in the narrow layout
  const inEmom = !isNum(s.capLeftSec) && isNum(cur?.slotNo) && isNum(cur?.slotCount);
  const ahead = phase && phase !== 'done' && !inEmom ? paceAhead(pace, s.last) : null;
  const paceText = ahead === null ? '' : Math.abs(ahead) <= PROGRESS_RULES.levelSec ? t('sprog.level')
    : t(ahead > 0 ? 'sprog.ahead' : 'sprog.behind', { time: fmtDuration(Math.abs(ahead)) });
  const amrapPace = fmtTail && ahead !== null && Math.abs(ahead) > PROGRESS_RULES.levelSec && !layout.dropLeft
    ? paceText : '';
  const tail = fmtTail || paceText || left;
  const sub = fmtTail ? (amrapPace ? t('sp.sub', { exercise: fmtTail, left: amrapPace }) : fmtTail)
    : exercise && tail ? (layout.dropLeft && !paceText ? exercise : t('sp.sub', { exercise, left: tail }))
      : exercise || tail;
  const clockSec = isNum(s.clockSec) ? Math.max(0, Math.round(s.clockSec)) : 0;
  const progress = isNum(s.plannedWorkSec) && s.plannedWorkSec > 0 && isNum(s.doneWorkSec)
    ? clamp(s.doneWorkSec / s.plannedWorkSec, 0, 1) : phase === 'done' ? 1 : 0;
  const bpm = isObj(s.hr) && isNum(s.hr.bpm) ? Math.round(s.hr.bpm) : null;
  const zone = bpm !== null && isNum(s.hr.zone) ? s.hr.zone : null;
  return {
    clock: fmtDuration(clockSec), clockSec, progress, exNo, exCount, exercise, left, sub, ahead,
    hr: bpm === null ? null : { bpm, zone, text: fmtInt(bpm), aria: t('sp.sr.hr', { bpm, zone }) },
    clockLabel: t('sp.sr.clock', { time: sayTime(clockSec) }),
    progressLabel: t('sp.sr.progress', { pct: Math.round(progress * 100) }),
    menuLabel: t('sp.sr.menu'),
  };
}

/** The bar: one segment per work set; fill: how far the current one is (a rep set: against its reps × tempo). */
function barModel(s, phase, tempo) {
  const total = isNum(s.workCount) ? s.workCount : 0;
  let fill = 0;
  if (phase === 'timed' || phase === 'auto') {
    fill = isNum(s.phaseSec) && s.phaseSec > 0 && isNum(s.remainingSec) ? 1 - s.remainingSec / s.phaseSec : 0;
  } else if (phase === 'reps') {
    const perRep = isObj(tempo) ? (tempo.down || 0) + (tempo.up || 0) + (tempo.hold || 0) : 0;
    const sec = (isNum(s.step?.target?.reps) ? s.step.target.reps : 0) * (perRep > 0 ? perRep : 3);
    fill = sec > 0 && isNum(s.phaseElapsedSec) ? s.phaseElapsedSec / sec : 0;
  } else if (phase === 'timeUp') {
    fill = 1;
  }
  return {
    total, index: isNum(s.workIndex) ? clamp(s.workIndex, 0, total) : 0, done: isNum(s.doneSets) ? s.doneSets : 0,
    fill: clamp(fill, 0, 1),
  };
}

/** The phase's countdown (get-ready, lead-in, timed set, auto rep set, switch, rest), or null. */
function countdownOf(s, phase) {
  if (phase === 'lead') {
    const total = STRENGTH_RULES.leadInSec;
    const left = clamp(Math.round(s.leadInSec), 0, total);
    return { left, total, frac: left / total, text: fmtInt(left) };
  }
  if (!['ready', 'timed', 'auto', 'switch', 'rest', 'soon'].includes(phase) || !isNum(s.remainingSec)) return null;
  const left = Math.max(0, Math.round(s.remainingSec));
  const total = isNum(s.phaseSec) && s.phaseSec > 0 ? Math.max(Math.round(s.phaseSec), left) : Math.max(left, 1);
  const text = phase === 'ready' || phase === 'switch' || phase === 'soon' ? fmtInt(left) : fmtDuration(left);
  return { left, total, frac: clamp(left / total, 0, 1), text };
}

/** The Done block of a phase (null in a rest, at the end and with no workout). */
function doneBlock(phase, { step, name, side, countdown, live, chosen = null }) {
  if (!phase || phase === 'rest' || phase === 'done') return null;
  const n = isObj(step) && step.sets > 1 ? step.set : null;
  const count = n !== null ? step.sets : null;
  const reps = isNum(step?.target?.reps) ? countParts(Math.round(step.target.reps)) : null;
  // 2.10.6: a rep set's reps changed before Done (the "Reps you did" row): the block says them and Done logs them
  const picked = phase === 'reps' && isNum(chosen) && isNum(step?.target?.reps)
    ? clamp(Math.round(chosen), 0, P.repsMax) : null;
  if (picked !== null) {
    const parts = countParts(picked);
    return { kind: 'done', label: t('sp.done'), caption: null, value: parts.value, unit: parts.unit,
      side: side ? sideText(side) : null, primary: true, enabled: live, action: 'completeSet', arg: { reps: picked },
      aria: t('sp.sr.done', { name, n, count }), countdown: null };
  }
  const make = (kind, label, extra) => ({
    kind, label, caption: null, value: null, unit: null, side: side ? sideText(side) : null, primary: true,
    enabled: live, action: null, aria: label, countdown: null, ...extra,
  });
  const startNow = name ? t('sp.sr.startNow', { name }) : t('sp.startNow');
  switch (phase) {
    case 'ready':
      return make('startNow', t('sp.startNow'), { value: countdown?.text ?? null, action: 'skip', countdown,
        aria: startNow, side: null });
    case 'switch':
      return make('switch', t('sp.startNow'), { caption: t('sp.switch'), value: countdown?.text ?? null,
        primary: false, action: 'skip', countdown, aria: startNow, side: sideText('R') });
    case 'lead':
    case 'soon':
      return make('lead', t('sp.startsIn'), { value: countdown?.text ?? null, primary: false,
        side: phase === 'soon' ? null : side ? sideText(side) : null,   // the card's tag says it
        ...(phase === 'soon' ? { action: 'skip', arg: { atOnce: true } } : { action: 'completeSet' }),
        countdown, aria: startNow });
    case 'reps':
      return make('done', t('sp.done'), { value: reps?.value ?? null, unit: reps?.unit ?? null,
        action: 'completeSet', aria: t('sp.sr.done', { name, n, count }) });
    case 'auto':
      return make('endNow', t('sp.done'), { caption: t('sp.autoEnds'), value: reps?.value ?? null,
        unit: reps?.unit ?? null, action: 'completeSet', countdown, aria: t('sp.sr.endNow', { name, n, count }) });
    case 'timed':
      return make('doneEarly', t('sp.doneEarly'), { value: countdown?.text ?? null, primary: false,
        action: 'completeSet', countdown, aria: t('sp.sr.doneEarly', { name, n, count }) });
    case 'timeUp':
      return make('timeUp', t('sp.done'), { caption: t('sp.timeUp'), value: fmtDuration(0), action: 'completeSet',
        aria: t('sp.sr.done', { name, n, count }) });
    case 'waiting': {
      const timed = step?.mode === 'time';
      return make('start', t('sp.start'), {
        value: timed ? fmtDuration(isNum(step?.target?.sec) ? step.target.sec : 0) : reps?.value ?? null,
        unit: timed ? null : reps?.unit ?? null, action: 'go', aria: t('sp.sr.start', { name, n, count }),
      });
    }
    default:
      return null;
  }
}

/** Back · Pause (Resume) · Skip (Skip rest), with what each does now; disabled while paused and at the end. */
function controls(s, phase, live) {
  const rest = phase === 'rest' || phase === 'soon';
  const restart = phase === 'timeUp' || ((phase === 'timed' || phase === 'auto') && isNum(s.phaseElapsedSec)
    && s.phaseElapsedSec > STRENGTH_RULES.restartAfterSec);
  const backAria = rest || phase === 'switch' ? t('sp.sr.backRest') : restart ? t('sp.sr.restart') : t('sp.sr.back');
  const canBack = live && s.canBack === true;
  const canMove = live && phase !== 'done';
  const pause = s.state === 'paused' && phase !== null
    ? { id: 'resume', label: t('sp.ctl.resume'), aria: t('sp.ctl.resume'), enabled: true, action: 'resume' }
    : { id: 'pause', label: t('sp.ctl.pause'), aria: t('sp.ctl.pause'), enabled: canMove,
      action: canMove ? 'pause' : null };
  const skipAria = rest ? t('sp.sr.skipRest') : phase === 'ready' || phase === 'switch' ? t('sp.startNow')
    : t('sp.sr.skipSet');
  return [
    { id: 'back', label: t('sp.ctl.back'), aria: backAria, enabled: canBack, action: canBack ? 'back' : null },
    pause,
    { id: 'skip', label: t(rest ? 'sp.ctl.skipRest' : 'sp.ctl.skip'), aria: skipAria, enabled: canMove,
      action: canMove ? 'skip' : null },
  ];
}

/** A "keep it" the engine offers (restKeep(), workKeep()), or null. */
function keepOf(live, keep) {
  return live && isObj(keep) && isNum(keep.from) && isNum(keep.to) && keep.to > 0 && keep.count > 0 ? keep : null;
}

/** 3.6: the seconds of − and + (settings.strength.adjustSec 1–60, passed as `adjustSec`; else 15). */
function adjustOf(o) {
  return isNum(o?.adjustSec) && o.adjustSec >= 1 ? Math.min(60, Math.round(o.adjustSec)) : P.restStepSec;
}

/** −15 s / +15 s in a rest (its time left stays 0…600 s; −15 with 15 s or less left ends the rest); 3.4 `keep`, after
 * a change: "Rest 0:25 instead of 0:10 from now on?" (keep: the engine's restKeep(), later rests as long as this one
 * was planned). 3.6: `step` seconds a tap (Settings › Strength › − and + buttons), its words "−10 s", "10 seconds less". */
function restButtons(s, phase, live, keep = null, step = P.restStepSec, workKeep = null) {
  if (phase !== 'rest') return null;
  const left = isNum(s.remainingSec) ? s.remainingSec : 0;
  const k = keepOf(live, keep);
  const times = k ? { time: fmtDuration(k.to), was: fmtDuration(k.from) } : null;
  // 3.6: with no question of its own, the rest asks the timed set's just done ("0:45 instead of 0:30 for the next
  // sets?"): during the set the hands were busy
  const w = k ? null : keepOf(live, workKeep);
  const wTimes = w ? { time: fmtDuration(w.to), was: fmtDuration(w.from) } : null;
  return {
    keep: k ? { text: t('play.keep.ask', times), label: t('play.keep.yes'), done: t('play.keep.done', times),
      action: 'keepRest', from: k.from, to: k.to }
      : w ? { text: t('pl.workKeep.ask', wTimes), label: t('play.keep.yes'), done: t('pl.workKeep.done', wTimes),
        action: 'keepWork', from: w.from, to: w.to } : null,
    minus: { id: 'minus15', label: t('pl.minus', { n: step }), aria: t('pl.minusAria', { n: step }),
      enabled: live && left > 0, action: live ? 'addRest' : null, arg: -step },
    plus: { id: 'plus15', label: t('pl.plus', { n: step }), aria: t('pl.plusAria', { n: step }),
      enabled: live && left < P.restMaxSec, action: live ? 'addRest' : null, arg: step },
  };
}

/**
 * 3.6 (D52): − and + on a timed set counting down — + gives it `step` seconds, − takes them off (with that much or
 * less left it ends the set, as Done early); after a change, as a rest's: "0:45 instead of 0:30 for the next sets?"
 * (keep: the engine's workKeep(), the later timed sets of that exercise planned as this one was).
 */
function timedButtons(s, phase, live, keep = null, step = P.restStepSec) {
  if (phase !== 'timed' || isNum(s.step?.slotNo)) return null;   // not in an EMOM: its minute holds the set
  const k = keepOf(live, keep);
  const times = k ? { time: fmtDuration(k.to), was: fmtDuration(k.from) } : null;
  return {
    keep: k ? { text: t('pl.workKeep.ask', times), label: t('play.keep.yes'), done: t('pl.workKeep.done', times),
      action: 'keepWork', from: k.from, to: k.to } : null,
    minus: { id: 'workMinus', label: t('pl.minus', { n: step }), aria: t('pl.minusAria', { n: step }), enabled: live,
      action: live ? 'addWork' : null, arg: -step },
    plus: { id: 'workPlus', label: t('pl.plus', { n: step }), aria: t('pl.plusAria', { n: step }), enabled: live,
      action: live ? 'addWork' : null, arg: step },
  };
}

/** A rest's next-up card: "Next · set 3 of 3", the name, "12 reps · 8 kg" (one line in the pop-up view). */
function nextUpModel(next, { units, names, layout }) {
  if (!isObj(next) || typeof next.ex !== 'string') return null;
  const info = exerciseInfo(next.ex, names.workout);
  return {
    ex: next.ex,
    name: exerciseName(next.ex, names),
    overline: next.sets > 1 ? t('sp.nextUp', { n: next.set, count: next.sets }) : t('sp.nextUpPlain'),
    target: targetText(next.target, { units, mode: next.mode, side: next.side }),
    fig: info.fig,
    mirror: mirrorFor(next.side, info.fig),
    tempo: info.tempo,   // 3.4: the card's picture moves
    zoom: t('play.nextZoom', { name: exerciseName(next.ex, names) }),   // 3.4: a tap shows it large
    oneLine: layout.oneLine,
  };
}

/** 2.10.6: the screens between a logged set and the next set's start, where "what you did" stays open. */
const AFTER_SET = Object.freeze(['rest', 'switch', 'ready', 'waiting']);

/**
 * 2.10.6: a rep set waiting for Done — the reps it will log, set before the tap (`count`, else its target). Done logs
 * them with completeSet({ reps }); `now: true` tells the view to keep the number rather than fix a logged set.
 */
function countRow(step, count, { names, layout, live }) {
  if (!isObj(step) || typeof step.ex !== 'string' || !isNum(step.target?.reps)) return null;
  const name = exerciseName(step.ex, names);
  const value = isNum(count) ? clamp(Math.round(count), 0, P.repsMax) : Math.round(step.target.reps);
  const parts = countParts(value);
  return {
    ex: step.ex, name, now: true,
    line: t('sp.now.reps'),
    mode: 'reps', value, text: parts.value, unit: parts.unit,
    min: 0, max: P.repsMax, step: 1, load: '',
    skipped: value === 0, away: false, status: value === 0 ? 'skipped' : 'done',
    less: { aria: t('sp.sr.fewer'), enabled: live && value > 0 },
    more: { aria: t('sp.sr.more'), enabled: live && value < P.repsMax },
    skippedLabel: t('sp.didSkipped'),
    fixLabel: layout.fixChip ? t('sp.fix') : null,
  };
}

/**
 * "What you did": after a set is logged, until the next set is on the screen (a rest, switch sides, the next get-ready,
 * a set waiting for Start — 2.10.6, before only in a rest; not the 3-second "Starts in", too short to use), and on the
 * waiting screen when a set ended while the rider was away (`back`). 4.17.0: not in a rest under 10 s between two poses. On a rep set
 * waiting for Done, the reps it will log (countRow).
 */
function didRow(s, phase, { units, names, layout, back, chosen = null }) {
  const awayRow = back && s.away.setsEnded > 0 && WORK.includes(phase);   // the toast says "fix it below": it wins
  if (phase === 'reps' && !awayRow) return countRow(s.step, chosen, { names, layout, live: s.state === 'running' });
  const e = isObj(s.last) ? s.last : null;
  const show = AFTER_SET.includes(phase) || awayRow;
  if (!show || !e || typeof e.ex !== 'string') return null;
  const name = exerciseName(e.ex, names);
  const timed = e.mode === 'time';
  const value = timed ? (isNum(e.sec) ? e.sec : 0) : (isNum(e.reps) ? e.reps : 0);
  const max = timed ? P.secMax : P.repsMax;
  const count = timed ? null : countParts(value);
  const live = s.state === 'running';
  return {
    ex: e.ex, name,
    // 2.10.6: the side too, as switch sides shows the left side's row on the right side's card
    line: [e.sets > 1 ? t('sp.did', { name, n: e.set, count: e.sets }) : name,
      e.side === 'L' || e.side === 'R' ? sideText(e.side) : ''].filter(Boolean).join(' · '),
    mode: timed ? 'time' : 'reps', value,
    text: timed ? fmtDuration(value) : count.value, unit: timed ? '' : count.unit,
    min: 0, max, step: timed ? P.secStep : 1,
    // a logged set keeps no pair of its own, its target does ("2 × 8 kg", as the next-up card and the picker read it)
    load: loadText({ kg: e.kg, band: e.band, pair: typeof e.pair === 'boolean' ? e.pair : e.target?.pair === true },
      units),
    skipped: e.status === 'skipped', away: e.away === true, status: typeof e.status === 'string' ? e.status : 'done',
    less: { aria: t(timed ? 'sp.sr.lessSec' : 'sp.sr.fewer'), enabled: live && value > 0 },
    more: { aria: t(timed ? 'sp.sr.moreSec' : 'sp.sr.more'), enabled: live && value < max },
    skippedLabel: t('sp.didSkipped'),
    fixLabel: layout.fixChip ? t('sp.fix') : null,
  };
}

// ---- the "what you did" load picker ---------------------------------------------------------------------------------

/** My equipment's list of each kind of load (kv 'library'.equipment). */
const LOAD_LISTS = Object.freeze({ band: 'bands', miniband: 'minibands', dumbbell: 'dumbbells',
  kettlebell: 'kettlebells' });
const WEIGHT_KINDS = Object.freeze(['dumbbell', 'kettlebell']);

/** The equipment an exercise holds, its first kind and the others it takes: the catalogue's, else your own's. */
function equipOf(ex, workout) {
  const src = exerciseById(ex) ?? ownExercise(ex, workout);
  return { equip: typeof src?.equip === 'string' ? src.equip : 'none',
    alt: Array.isArray(src?.equipAlt) ? src.equipAlt.filter((k) => typeof k === 'string') : [] };
}

/** The rider's list of a kind: bands with a level, weights in kg above 0. */
function listOf(equipment, kind) {
  const list = equipment?.[LOAD_LISTS[kind]];
  if (!Array.isArray(list)) return [];
  return kind === 'band' || kind === 'miniband' ? list.filter((b) => isObj(b) && isNum(b.level))
    : list.filter((v) => isNum(v) && v > 0);
}

/** A set's band list as strength.js resolveBand() picks it: mini-bands for an 'm…' band id, else for a mini-band
 * exercise. */
function bandKind(entry, workout) {
  const block = Array.isArray(workout?.blocks) ? workout.blocks[entry.block] : null;
  const item = Array.isArray(block?.items) ? block.items[entry.item] : null;
  const id = isObj(item) && item.ex === entry.ex ? item.load?.band : null;
  if (typeof id === 'string') return id.startsWith('m') ? 'miniband' : 'band';
  return equipOf(entry.ex, workout).equip === 'miniband' ? 'miniband' : 'band';
}

/** A set's kind of weight as strength.js itemTarget() resolves it: of the exercise's kinds (a goblet squat takes a
 * dumbbell or a kettlebell), those the workout's other exercises use first (Kettlebell 15: the kettlebell of its
 * swings), the first the rider lists any of — else the first. */
function weightKind(entry, equipment, workout) {
  const info = equipOf(entry.ex, workout);
  const own = [info.equip, ...info.alt].filter((k) => WEIGHT_KINDS.includes(k));
  const items = (Array.isArray(workout?.blocks) ? workout.blocks : [])
    .flatMap((b) => (Array.isArray(b?.items) ? b.items : []));
  const others = new Set(items.filter((it) => isObj(it) && it.ex !== entry.ex)
    .map((it) => equipOf(it.ex, workout).equip));
  const kinds = [...own.filter((k) => others.has(k)), ...own.filter((k) => !others.has(k))];
  if (!kinds.length) kinds.push('dumbbell');
  return kinds.find((k) => listOf(equipment, k).length > 0) ?? kinds[0];
}

/**
 * What the rest's "what you did" load chip offers (2.1 fix; UX §5.16.6): the rider's own equipment of the kind the
 * set holds. A band: his mini-bands for a mini-band exercise, else his bands ("Red · Medium"), then the five levels;
 * a pick logs `{ band: { level, colour } }`, as records copy a band (PLAN §3.3; never its id). A weight: his
 * kettlebells for a kettlebell exercise, else his dumbbells — one that takes either holds the kind its workout
 * resolved (Kettlebell 15's goblet squat: the kettlebell) — a pick logs `{ kg }`, and `kg` and `pair` start the
 * stepper. Each `what` is the argument of ctx.strength.fixLast(); one chip at most is pressed, the logged load's.
 * @param {object|null} entry the set logged last (stats().last)
 * @param {{ equipment?: object|null, workout?: object|null, units?: 'metric'|'imperial' }} [opts] equipment: My
 *   equipment; workout: ctx.strength.workout (the plan as run, your own exercises)
 * @returns {{ kind: 'band'|'miniband'|'dumbbell'|'kettlebell',
 *   own: { label: string, pressed: boolean, what: object }[],
 *   levels: { label: string, pressed: boolean, what: object }[], kg: number|null, pair: boolean }|null}
 *   own: his bands or weights; levels: the five band levels ([] for a weight); null: the set holds no load
 */
export function loadChoices(entry, { equipment = null, workout = null, units = 'metric' } = {}) {
  const e = isObj(entry) && typeof entry.ex === 'string' && entry.ex ? entry : null;
  if (!e) return null;
  const u = units === 'imperial' ? 'imperial' : 'metric';
  const w = isObj(workout) ? workout : null;
  let found = false;
  const once = (match) => {   // two of his bands (or weights) alike: only the first reads as the one logged
    const pressed = !found && match;
    if (pressed) found = true;
    return pressed;
  };
  if (isNum(e.kg) && e.kg > 0) {
    const kind = weightKind(e, equipment, w);
    const pair = kind === 'dumbbell' && e.target?.pair === true;
    const own = listOf(equipment, kind).map((kg) => ({ label: fmtLoad(kg, u, { pair }), pressed: once(kg === e.kg),
      what: { kg } }));
    return { kind, own, levels: [], kg: e.kg, pair };
  }
  if (!isObj(e.band) || !isNum(e.band.level)) return null;
  const kind = bandKind(e, w);
  const level = Math.round(e.band.level);
  const colour = typeof e.band.colour === 'string' ? e.band.colour : null;
  const own = listOf(equipment, kind).map((b) => {
    const band = { level: Math.round(b.level), colour: typeof b.colour === 'string' ? b.colour : null };
    return { label: bandText(band), pressed: once(band.level === level && band.colour === colour), what: { band } };
  });
  const levels = BAND_LEVELS.map((n) => ({ label: t(`band.level.${n}`), pressed: once(!colour && level === n),
    what: { band: { level: n, colour: null } } }));
  return { kind, own, levels, kg: null, pair: false };
}

/** The screen the rider came back to after an away (stats().away while awayCurrent()) and its toast; `at` (the
 * engine's stamp of the return) tells one away from the next, so the toast shows once per away. */
function awayModel(s, names) {
  const a = isObj(s.away) ? s.away : null;
  if (!a) return null;
  return {
    gapSec: isNum(a.gapSec) ? a.gapSec : 0, waiting: a.waiting === true,
    setsEnded: isNum(a.setsEnded) ? a.setsEnded : 0, restsDone: isNum(a.restsDone) ? a.restsDone : 0,
    at: isNum(a.at) ? a.at : 0,
    notice: awayNotice(s, names),
  };
}

/** The work card's accessible name: "Set 2 of 3. Push-up. 12 reps. Last time 12 reps, 8 kg." */
function cardLabel(step, phase, { name, side, units, overline }) {
  if (!isObj(step) || !name) return '';
  const set = phase === 'ready' || phase === 'switch' || !(step.sets > 1)
    ? overline : t('sp.set', { n: step.set, count: step.sets });
  const target = targetText(step.target, { units, mode: step.mode, side, spoken: true });
  const last = lastValue(step.prev, units, { spoken: true });
  return t('sp.sr.card', { set: set || null, name, target: target || null, last: last || null });
}

/** The rest's accessible name, in steps of 5 s: "Rest, 40 seconds left. Next: Push-up, 12 reps." */
function restLabel(s, { units, names }) {
  const left = isNum(s.remainingSec) ? Math.max(0, s.remainingSec) : 0;
  const time = sayTime(Math.ceil(left / P.ariaStepSec) * P.ariaStepSec);
  const n = isObj(s.next) && typeof s.next.ex === 'string' ? s.next : null;
  const name = n ? exerciseName(n.ex, names) : '';
  const target = n ? targetText(n.target, { units, mode: n.mode, side: n.side, spoken: true }) : '';
  return t('sp.sr.rest', { time, name: name || null, target: target || null });
}

// ---- notices and sheets -------------------------------------------------------------------------------------------

/**
 * The toast after an away of 10 s or more (PLAN §4.7; 6 s): "You were away for 2 minutes. The rest ended; Push-up
 * waits for you." · "You were away for 45 seconds. Your plank ended at 0:30: fix it below if you stopped early." ·
 * "You were away for 1 minute. Push-up waits for you." (nothing ended, or what ended was the get-ready before the
 * first set or the side switch before a right side — the engine counts those with the rests); null when there is
 * nothing worth saying.
 * @param {object|null} stats StrengthStats
 * @param {{ nameOf?: ((ex: string) => string)|null, workout?: object|null }} [opts]
 * @returns {string|null}
 */
export function awayNotice(stats, { nameOf = null, workout = null } = {}) {
  const a = isObj(stats?.away) ? stats.away : null;
  if (!a || !isNum(a.gapSec) || a.gapSec < P.awayNoticeSec) return null;
  const names = { nameOf, workout };
  const gap = sayTime(a.gapSec);
  const e = isObj(stats.last) ? stats.last : null;
  if (a.setsEnded > 0 && e && typeof e.ex === 'string') {
    return t('sp.gap.set', { gap, name: voiceName(e.ex, names), time: fmtDuration(isNum(e.sec) ? e.sec : 0) });
  }
  const step = isObj(stats.step) && stats.step.kind === 'work' ? stats.step : isObj(stats.next) ? stats.next : null;
  const name = exerciseName(step?.ex ?? null, names);
  if (!name) return null;
  // a countdown ended meanwhile: a rest — unless the step waiting is the first set (the get-ready ended) or a right
  // side (its switch ended)
  const rest = a.restsDone > 0 && stats.workIndex !== 0 && step?.side !== 'R';
  return t(rest ? 'sp.gap.rest' : 'sp.gap.wait', { gap, name });
}

/**
 * The paused sheet (PLAN §4.7): "Paused · 12:40" — "Core 10 · exercise 3 of 8"; TIME · SETS 7 OF 18 · REPS 84 ·
 * KCAL 61 est. (reps with `opts.sets`, for a workout with rep sets; kcal with `opts.kcal`); Resume; Hold to finish;
 * "Skip this exercise (2 sets left)"; the ⋯ menu (How to do this exercise · Workout options · Discard workout);
 * "Still there?" after 10 minutes paused (or `opts.stillThere`); a line after the idle pause or a restore.
 * @param {object|null} stats StrengthStats (state 'paused')
 * @param {{ workoutName?: string, sets?: object[]|null, workout?: object|null, kcal?: number|null,
 *   stillThere?: boolean }} [opts]
 * @returns {{ title: string, sub: string, note: string|null, stats: { id: string, label: string, value: string }[],
 *   resume: { label: string, action: 'resume' }, hold: { label: string },
 *   skipExercise: { label: string, enabled: boolean, action: 'skipExercise', n: number }|null,
 *   still: { text: string, save: string }|null, menu: { id: 'howTo'|'options'|'discard', label: string }[] }}
 */
export function pausedModel(stats, opts = {}) {
  const s = isObj(stats) ? stats : {};
  const o = isObj(opts) ? opts : {};
  const clock = fmtDuration(isNum(s.clockSec) ? Math.max(0, Math.round(s.clockSec)) : 0);
  const typed = typeof o.workoutName === 'string' ? o.workoutName.trim() : '';
  const workoutName = typed || t('run.workout');
  const exNo = isNum(s.exNo) ? s.exNo : null;
  const exCount = isNum(s.exCount) ? s.exCount : 0;
  const rows = [
    { id: 'time', label: t('sp.so.time'), value: clock },
    { id: 'sets', label: t('sp.so.sets'), value: t('sp.setsOf', { done: isNum(s.doneSets) ? s.doneSets : 0,
      total: isNum(s.workCount) ? s.workCount : 0 }) },
  ];
  // REPS only for a workout with rep sets (a timed circuit such as Core 10 has none to count)
  const hasReps = Array.isArray(o.workout?.blocks)
    ? o.workout.blocks.some((b) => Array.isArray(b?.items) && b.items.some((it) => it?.mode === 'reps'))
    : Array.isArray(o.sets) && o.sets.some((e) => isObj(e) && e.mode === 'reps');
  if (Array.isArray(o.sets) && hasReps) {
    const reps = o.sets.filter((e) => isObj(e) && (e.status === 'done' || e.status === 'partial') && isNum(e.reps))
      .reduce((a, e) => a + e.reps, 0);
    rows.push({ id: 'reps', label: t('sp.so.reps'), value: fmtInt(reps) });
  }
  if (isNum(o.kcal) && o.kcal >= 0) {
    rows.push({ id: 'kcal', label: t('sp.so.kcal'), value: `${fmtInt(o.kcal)} ${t('common.est')}` });
  }
  const leftSets = isNum(s.exerciseLeft) ? s.exerciseLeft : 0;
  const pausedFor = isNum(s.at) && isNum(s.pausedAt) ? (s.at - s.pausedAt) / 1000 : 0;
  const still = o.stillThere === true || (s.reason !== 'restore' && pausedFor >= P.stillThereSec);
  return {
    title: t('sp.paused', { time: clock }),
    sub: exNo !== null && exCount > 0 ? t('sp.pausedSub', { name: workoutName, n: exNo, count: exCount }) : workoutName,
    note: s.reason === 'idle' ? t('sp.pausedIdle') : s.reason === 'restore' ? t('sp.pausedRestored') : null,
    stats: rows,
    resume: { label: t('sp.ctl.resume'), action: 'resume' },
    hold: { label: t('hold.label') },
    skipExercise: leftSets > 0 && s.phase !== 'complete'
      ? { label: t('sp.skipExercise', { n: leftSets }), enabled: true, action: 'skipExercise', n: leftSets } : null,
    still: still ? { text: t('sp.still'), save: t('sp.stillSave') } : null,
    menu: [
      { id: 'howTo', label: t('sp.menu.howTo') },
      { id: 'options', label: t('wopt.title') },
      { id: 'discard', label: t('sp.menu.discard') },
    ],
  };
}

/**
 * What to ask before a workout is saved (the paused sheet's Hold to finish, or a plain tap on it): 'nothing' — no set
 * done yet ("Nothing to save yet"; Keep going · Discard); 'short' — under 60 s of active time ("That was a short one
 * (0:45). Save it anyway?"; Discard · Save); 'save' — the plain tap's question ("Finish this workout?" "12:40 · 7 sets
 * will be saved."; Keep going · Finish and save; a completed hold saves without asking). Buttons: 'keep' closes,
 * 'discard' → ctx.train.discard(), 'save' → ctx.train.finish().
 * @param {object|null} stats StrengthStats
 * @returns {{ kind: 'nothing'|'short'|'save', title: string, body: string,
 *   buttons: { id: 'keep'|'discard'|'save', label: string, danger: boolean }[] }}
 */
export function finishModel(stats) {
  const s = isObj(stats) ? stats : {};
  const sets = isNum(s.doneSets) ? s.doneSets : 0;
  const time = fmtDuration(isNum(s.clockSec) ? Math.max(0, Math.round(s.clockSec)) : 0);
  const keep = { id: 'keep', label: t('sp.keepGoing'), danger: false };
  if (sets <= 0) {
    return { kind: 'nothing', title: t('sp.nothingTitle'), body: t('sp.nothingBody'),
      buttons: [keep, { id: 'discard', label: t('sp.discard.ok'), danger: true }] };
  }
  if (isNum(s.activeSec) && s.activeSec < P.shortSec) {
    return { kind: 'short', title: t('short.title', { time }), body: '',
      buttons: [{ id: 'discard', label: t('short.discard'), danger: true }, { id: 'save', label: t('short.save'),
        danger: false }] };
  }
  return { kind: 'save', title: t('sp.finishTitle'), body: t('sp.finishBody', { time, n: sets }),
    buttons: [keep, { id: 'save', label: t('sp.finishOk'), danger: false }] };
}

// ---- the frame loop -----------------------------------------------------------------------------------------------

/**
 * The player's frame loop: `onFrame(engine.stats())` at once and then every 250 ms while the page is visible, nothing
 * while it is hidden (a frame as soon as it is visible again). It only reads the engine and never ticks it: js/app.js
 * does, and the away rule depends on that.
 * @param {{ engine: { stats(): object }, onFrame: (stats: object) => void, everyMs?: number,
 *   timers?: { setInterval: Function, clearInterval: Function }, doc?: object|null }} opts timers, doc: for tests
 * @returns {{ start(): void, stop(): void, frame(): void, readonly running: boolean }} frame(): draw now (after a tap)
 */
export function createPlayerLoop({ engine, onFrame, everyMs = P.frameMs, timers = globalThis,
  doc = globalThis.document }) {
  let timer = 0;
  let running = false;
  const visible = () => !(doc?.hidden === true || doc?.visibilityState === 'hidden');
  const frame = () => {
    if (!running || !visible() || typeof engine?.stats !== 'function' || typeof onFrame !== 'function') return;
    let stats;
    try {
      stats = engine.stats();
    } catch (err) {
      console.error('[player] stats failed', err);
      return;
    }
    try {
      onFrame(stats);
    } catch (err) {
      console.error('[player] frame failed', err);
    }
  };
  const onVisibility = () => { if (visible()) frame(); };
  const ms = isNum(everyMs) && everyMs >= 16 ? everyMs : P.frameMs;
  return {
    start() {
      if (running) return;
      running = true;
      timer = timers.setInterval(frame, ms);
      doc?.addEventListener?.('visibilitychange', onVisibility);
      frame();
    },
    stop() {
      if (!running) return;
      running = false;
      timers.clearInterval(timer);
      timer = 0;
      doc?.removeEventListener?.('visibilitychange', onVisibility);
    },
    frame,
    get running() { return running; },
  };
}
