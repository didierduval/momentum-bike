// The exercise catalogue (2.0 F1; ARCHITECTURE §10 D34, PLAN §3.2, §8.4): stable ids (frozen per release by
// tests/exercises.test.mjs), equipment, props, areas, pattern, default mode and dose, tempo, MET, easier and harder ids
// and the figure that draws each. Names, tips and voice forms are copy keys (`ex.<id>.name`, `.cue.1–3`, `.voice`,
// js/i18n/en.js blocks F1 of 2.0 and 2.1, UX_SPEC §9.20 and §9.20.2), never stored or shared as text. Pure data +
// lookups: no DOM, no copy, and the one Intl object (the search's collator) is made on first use, never at import time.
// Sources: names, doses and tips from the exercises research (PLAN §8.4); METs from the 2011 Compendium of Physical
// Activities (Ainsworth et al., Med Sci Sports Exerc 43:1575), the code beside each value; every kcal from them is "est.".

/**
 * @typedef {'none'|'band'|'miniband'|'dumbbell'|'kettlebell'} EquipKind
 * @typedef {{ sets: number, reps: number|null, sec: number|null, restSec: number, range?: [number, number] }} Dose
 *   the default for a new item: `reps` (mode 'reps') or `sec` (mode 'time'), the other null; `range` is the usual
 *   [low, high] of reps — or of seconds for a timed exercise — per set (and per side), equal ends for a single value
 * @typedef {{ down: number, up: number, hold: number }} Tempo  seconds per rep phase (figure cycle, estimate, auto sets):
 *   `down` the lowering or return, `up` the lift, pull or press, `hold` the pause or squeeze; a hold exercise is
 *   { 0, 0, 3 } (its figure holds still), timed cardio loops at about 1 Hz ({ 0.5, 0.5, 0 })
 * @typedef {{
 *   id: string,                  // stable forever (records, PR keys, links, dictionaries)
 *   equip: EquipKind, equipAlt: EquipKind[],
 *   props: ('mat'|'chair'|'wall'|'door'|'bench'|'towel')[],
 *   area: string[],              // AREAS, the main one first
 *   pattern: string,             // PATTERNS
 *   mode: 'reps'|'time', perSide: boolean,
 *   load: 'body'|'band'|'weight',
 *   dose: Dose, tempo: Tempo, met: number,
 *   easier: string|null, harder: string|null,   // ids (a later release's id is allowed; shown once present)
 *   fig: string, view: 'side'|'front',          // the figure (js/figure/poses*.js, the same id) and its projection
 *   since: string,               // the release that added it ('2.0', '2.1', '2.8', '2.12', '2.13', '4.20')
 * }} Exercise
 * @typedef {{
 *   id: string, name: string, lang: string,     // 'cx-…'; 1–40 typed characters; the UI language when typed
 *   equip: EquipKind, props: string[], area: string[], pattern: string, mode: 'reps'|'time', perSide: boolean,
 *   load: 'body'|'band'|'weight', dose: Dose, fig: string, tips: string[], note: string,
 *   tempo?: Tempo,               // 4.4: the pace the film showed, or the rider set
 *   move?: object|null,          // 4.4: the movement the rider filmed (js/core/moves.js); null: filmed once, taken away
 * }} OwnExercise  your own exercise (kv 'library'.exercises, from 2.1; typed text, never translated). `fig` is always a
 *   catalogue figure, also beside a movement: older versions read it, and draw it
 */

import { checkMove } from './moves.js';
import { fold, search } from './search.js';   // 4.6: the search of the whole app (D69)

/** Equipment kinds, in the order the filters show them. */
export const EQUIPMENT = Object.freeze(['none', 'band', 'miniband', 'dumbbell', 'kettlebell']);

/** Props an exercise may need. */
export const PROPS = Object.freeze(['mat', 'chair', 'wall', 'door', 'bench', 'towel']);

/** Body areas (the catalogue's area chips); 2.12 adds the neck, hips, knees and ankles. */
export const AREAS = Object.freeze(['legs', 'glutes', 'chest', 'back', 'shoulders', 'arms', 'core', 'full', 'cardio',
  'mobility', 'neck', 'hips', 'knees', 'ankles']);

/**
 * Kinds of exercise (2.12; the catalogue's kind chips): strength, a stretch (pattern 'stretch'), a mobility move (4.20: a
 * joint led through its range, over and over), a yoga pose or a Pilates move. styleOf() reads it: mobility, yoga and
 * Pilates are listed by id in STYLE_OF, the rest go by their pattern.
 */
export const STYLES = Object.freeze(['strength', 'stretch', 'mobility', 'yoga', 'pilates']);

/** Movement patterns ('stretch' and 'cardio' never make a strength day: js/core/activity.js). */
export const PATTERNS = Object.freeze(['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump',
  'core', 'stretch', 'cardio']);

/** Plain data frozen all the way down (catalogue entries are shared by every caller). */
function frozen(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
}

const REP = Object.freeze({ down: 2, up: 1, hold: 0 });        // 2 s lowering, 1 s up: the usual rep (PLAN §8.1)
const HOLD = Object.freeze({ down: 0, up: 0, hold: 3 });       // a hold: the figure holds still
const LOOP = Object.freeze({ down: 0.5, up: 0.5, hold: 0 });   // timed cardio, about 1 Hz

/** Every catalogue exercise, frozen: the 2.0 block (F1), the 2.1 block, 2.8's, 2.12's, 2.13's, then 4.20's. @type {readonly Exercise[]} */
export const CATALOGUE = frozen([
  // ── 2.0 (F1) ──
  // the 15 body-weight exercises of the three circuits, in PLAN §8.4 order
  { id: 'bodyweight-squat', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'squat',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics, moderate effort
    easier: null, harder: 'jump-squat', fig: 'bodyweight-squat', view: 'side', since: '2.0' },
  { id: 'reverse-lunge', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'lunge',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (lunges), moderate effort
    easier: 'bodyweight-squat', harder: 'split-squat', fig: 'reverse-lunge', view: 'side', since: '2.0' },
  { id: 'glute-bridge', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes', 'legs'], pattern: 'hinge',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics, light or moderate, floor
    easier: null, harder: 'single-leg-glute-bridge', fig: 'glute-bridge', view: 'side', since: '2.0' },
  { id: 'wall-sit', equip: 'none', equipAlt: [], props: ['wall'], area: ['legs', 'glutes'], pattern: 'squat',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 45, range: [30, 45] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate
    easier: null, harder: null, fig: 'wall-sit', view: 'side', since: '2.0' },
  { id: 'push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [6, 12] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (push ups), moderate effort
    easier: 'knee-push-up', harder: 'pike-push-up', fig: 'push-up', view: 'side', since: '2.0' },
  { id: 'knee-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02030 calisthenics, light or moderate, floor
    easier: 'incline-push-up', harder: 'push-up', fig: 'knee-push-up', view: 'side', since: '2.0' },
  { id: 'bench-dip', equip: 'none', equipAlt: [], props: ['chair'], area: ['arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 12] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics, moderate effort
    easier: null, harder: null, fig: 'bench-dip', view: 'side', since: '2.0' },
  { id: 'plank', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'plank',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 30, range: [20, 45] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate, floor
    easier: 'dead-bug', harder: 'mountain-climber', fig: 'plank', view: 'side', since: '2.0' },
  { id: 'side-plank', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'plank',
    mode: 'time', perSide: true, load: 'body', dose: { sets: 2, reps: null, sec: 20, restSec: 30, range: [20, 30] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate, floor
    easier: 'plank', harder: null, fig: 'side-plank', view: 'front', since: '2.0' },
  { id: 'dead-bug', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 8] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 2.8,                   // 02024 calisthenics (crunches), light effort
    easier: null, harder: 'plank', fig: 'dead-bug', view: 'side', since: '2.0' },
  { id: 'bird-dog', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'back'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 8] },
    tempo: { down: 1, up: 1, hold: 2 }, met: 3.5,                   // 02030 calisthenics (back exercises)
    easier: null, harder: 'plank', fig: 'bird-dog', view: 'side', since: '2.0' },
  { id: 'crunch', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 15, sec: null, restSec: 45, range: [12, 20] },
    tempo: { ...REP }, met: 2.8,                                    // 02024 calisthenics (abdominal crunches), light
    easier: null, harder: 'bicycle-crunch', fig: 'crunch', view: 'side', since: '2.0' },
  { id: 'mountain-climber', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 20, range: [20, 40] },
    tempo: { ...LOOP }, met: 8.0,                                   // 02020 calisthenics, vigorous effort
    easier: 'plank', harder: 'burpee', fig: 'mountain-climber', view: 'side', since: '2.0' },
  { id: 'jumping-jack', equip: 'none', equipAlt: [], props: [], area: ['full', 'cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...LOOP }, met: 8.0,                                   // 02020 calisthenics (jumping jacks), vigorous
    easier: null, harder: 'burpee', fig: 'jumping-jack', view: 'front', since: '2.0' },
  { id: 'high-knees', equip: 'none', equipAlt: [], props: [], area: ['cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 4, reps: null, sec: 20, restSec: 30, range: [20, 30] },
    tempo: { ...LOOP }, met: 8.0,                                   // 12025 jogging, in place
    easier: null, harder: 'burpee', fig: 'high-knees', view: 'side', since: '2.0' },
  // the 5 band exercises of Band upper body (the rider's 4th workout, R3)
  { id: 'band-pull-apart', equip: 'band', equipAlt: [], props: [], area: ['back', 'shoulders'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 15, sec: null, restSec: 45, range: [15, 20] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: null, fig: 'band-pull-apart', view: 'front', since: '2.0' },
  { id: 'banded-row', equip: 'band', equipAlt: [], props: ['door'], area: ['back'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'one-arm-dumbbell-row', fig: 'banded-row', view: 'side', since: '2.0' },
  { id: 'band-chest-press', equip: 'band', equipAlt: [], props: ['door'], area: ['chest'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [10, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'dumbbell-floor-press', fig: 'band-chest-press', view: 'side', since: '2.0' },
  { id: 'band-overhead-press', equip: 'band', equipAlt: [], props: [], area: ['shoulders'], pattern: 'press',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [10, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'standing-dumbbell-press', fig: 'band-overhead-press', view: 'side', since: '2.0' },
  { id: 'band-bicep-curl', equip: 'band', equipAlt: [], props: [], area: ['arms'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'bicep-curl', fig: 'band-bicep-curl', view: 'side', since: '2.0' },
  // ── 2.1 ──
  // the 16 exercises of 2.1 in PLAN §8.4 order (frozen in tests/exercises-2-1.mjs): stretches, mini-band, dumbbells,
  // kettlebell. A static stretch is a hold; the slow mobility cycles take 6 s a rep, a swing or a side step 2 s. Areas
  // are the research's, as 2.0's are: hips and hamstrings are legs, the spine and the upper back are back.
  { id: 'calf-raise', equip: 'none', equipAlt: [], props: [], area: ['legs', 'ankles'], pattern: 'squat',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 15, sec: null, restSec: 30, range: [15, 20] },
    tempo: { down: 2, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics, light or moderate
    easier: null, harder: null, fig: 'calf-raise', view: 'side', since: '2.1' },
  { id: 'burpee', equip: 'none', equipAlt: [], props: [], area: ['full', 'cardio'], pattern: 'cardio',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 10] },
    tempo: { down: 1, up: 2, hold: 0 }, met: 8.0,                   // 02020 calisthenics (burpees), vigorous effort
    easier: 'mountain-climber', harder: null, fig: 'burpee', view: 'side', since: '2.1' },
  { id: 'cat-cow-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back'], pattern: 'stretch',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 1, reps: 8, sec: null, restSec: 15, range: [8, 10] },
    tempo: { down: 3, up: 3, hold: 0 }, met: 2.3,                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'cat-cow-stretch', view: 'side', since: '2.1' },
  { id: 'worlds-greatest-stretch', equip: 'none', equipAlt: [], props: ['mat'],
    area: ['mobility', 'legs', 'back', 'hips'], pattern: 'stretch', mode: 'reps', perSide: true, load: 'body',
    dose: { sets: 1, reps: 4, sec: null, restSec: 15, range: [4, 5] },
    tempo: { down: 2, up: 2, hold: 2 }, met: 2.3,                   // 02101 stretching, mild
    easier: 'kneeling-hip-flexor-stretch', harder: null, fig: 'worlds-greatest-stretch', view: 'side', since: '2.1' },
  { id: 'kneeling-hip-flexor-stretch', equip: 'none', equipAlt: [], props: ['mat'],
    area: ['mobility', 'legs', 'hips'], pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: 'worlds-greatest-stretch', fig: 'kneeling-hip-flexor-stretch', view: 'side', since: '2.1' },
  { id: 'hamstring-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild (a towel or band helps)
    easier: null, harder: null, fig: 'hamstring-stretch', view: 'side', since: '2.1' },
  { id: 'banded-squat', equip: 'band', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'squat',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'bodyweight-squat', harder: 'goblet-squat', fig: 'banded-squat', view: 'side', since: '2.1' },
  { id: 'banded-glute-bridge', equip: 'miniband', equipAlt: [], props: ['mat'], area: ['glutes', 'legs'],
    pattern: 'hinge', mode: 'reps', perSide: false, load: 'band',
    dose: { sets: 3, reps: 15, sec: null, restSec: 45, range: [15, 15] },
    tempo: { down: 1, up: 1, hold: 2 }, met: 3.5,                   // 02054 resistance training, 8-15 repetitions
    easier: 'glute-bridge', harder: null, fig: 'banded-glute-bridge', view: 'side', since: '2.1' },
  { id: 'banded-lateral-walk', equip: 'miniband', equipAlt: [], props: [], area: ['glutes', 'legs'], pattern: 'squat',
    mode: 'reps', perSide: true, load: 'band', dose: { sets: 2, reps: 10, sec: null, restSec: 45, range: [10, 12] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 3.5,                   // 02054 resistance training (a rep is a step)
    easier: null, harder: null, fig: 'banded-lateral-walk', view: 'front', since: '2.1' },
  { id: 'goblet-squat', equip: 'dumbbell', equipAlt: ['kettlebell'], props: [], area: ['legs', 'glutes'],
    pattern: 'squat', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 12] },
    tempo: { ...REP }, met: 5.0,                                    // 02052 resistance training, squats
    easier: 'banded-squat', harder: null, fig: 'goblet-squat', view: 'side', since: '2.1' },
  { id: 'dumbbell-romanian-deadlift', equip: 'dumbbell', equipAlt: [], props: [], area: ['legs', 'glutes'],
    pattern: 'hinge', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 3, reps: 10, sec: null, restSec: 90, range: [8, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'glute-bridge', harder: 'kettlebell-swing', fig: 'dumbbell-romanian-deadlift', view: 'side', since: '2.1' },
  { id: 'one-arm-dumbbell-row', equip: 'dumbbell', equipAlt: [], props: ['chair'], area: ['back'], pattern: 'pull',
    mode: 'reps', perSide: true, load: 'weight', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'banded-row', harder: null, fig: 'one-arm-dumbbell-row', view: 'side', since: '2.1' },
  { id: 'dumbbell-floor-press', equip: 'dumbbell', equipAlt: [], props: ['mat'], area: ['chest', 'arms'],
    pattern: 'push', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'band-chest-press', harder: null, fig: 'dumbbell-floor-press', view: 'side', since: '2.1' },
  { id: 'standing-dumbbell-press', equip: 'dumbbell', equipAlt: [], props: [], area: ['shoulders'], pattern: 'press',
    mode: 'reps', perSide: false, load: 'weight', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'band-overhead-press', harder: null, fig: 'standing-dumbbell-press', view: 'side', since: '2.1' },
  { id: 'bicep-curl', equip: 'dumbbell', equipAlt: [], props: [], area: ['arms'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'weight', dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [10, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'band-bicep-curl', harder: null, fig: 'bicep-curl', view: 'side', since: '2.1' },
  { id: 'kettlebell-swing', equip: 'kettlebell', equipAlt: [], props: [], area: ['glutes', 'legs', 'cardio'],
    pattern: 'hinge', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 5, reps: 10, sec: null, restSec: 45, range: [10, 15] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 8.0,                   // 02040 circuit training with kettlebells, vigorous
    easier: 'dumbbell-romanian-deadlift', harder: null, fig: 'kettlebell-swing', view: 'side', since: '2.1' },
  // ── 2.8 ──
  // the 22 more exercises of 2.8 (PLAN §8.4 #37–#58, its release column 2.2 and 2.5 moved to 2.8), each drawn in
  // js/figure/poses-2-8-*.js and checked in tests/figure-checks-2-8.mjs, whose LOOP pins each tempo to its figure.
  // 2.8.0: the floor, legs and push-ups, the core and the band (12); 2.8.1: one-sided work, the band, the weights (10).
  { id: 'superman', equip: 'none', equipAlt: [], props: ['mat'], area: ['back', 'glutes'], pattern: 'core',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [10, 10] },
    tempo: { down: 1, up: 1, hold: 2 }, met: 3.5,                   // 02030 calisthenics (back exercises)
    easier: 'bird-dog', harder: null, fig: 'superman', view: 'side', since: '2.8' },
  { id: 'prone-y-raise', equip: 'none', equipAlt: [], props: ['mat'], area: ['back', 'shoulders'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [10, 10] },
    tempo: { down: 2, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics (back exercises)
    easier: null, harder: 'banded-face-pull', fig: 'prone-y-raise', view: 'side', since: '2.8' },
  { id: 'lateral-lunge', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'lunge',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 8] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (lunges), moderate effort
    easier: 'bodyweight-squat', harder: null, fig: 'lateral-lunge', view: 'front', since: '2.8' },
  { id: 'single-leg-glute-bridge', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes', 'legs'],
    pattern: 'hinge', mode: 'reps', perSide: true, load: 'body',
    dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 10] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics, light or moderate, floor
    easier: 'glute-bridge', harder: null, fig: 'single-leg-glute-bridge', view: 'side', since: '2.8' },
  { id: 'jump-squat', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes', 'cardio'], pattern: 'jump',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 8.0,                                    // 02020 calisthenics (jumping), vigorous effort
    easier: 'bodyweight-squat', harder: null, fig: 'jump-squat', view: 'side', since: '2.8' },
  { id: 'incline-push-up', equip: 'none', equipAlt: [], props: ['bench'], area: ['chest', 'arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02030 calisthenics, light or moderate
    easier: null, harder: 'knee-push-up', fig: 'incline-push-up', view: 'side', since: '2.8' },
  { id: 'pike-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['shoulders', 'arms'], pattern: 'press',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 10] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (push ups), moderate effort
    easier: 'push-up', harder: null, fig: 'pike-push-up', view: 'side', since: '2.8' },
  { id: 'bicycle-crunch', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [10, 15] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 2.8,                   // 02024 calisthenics (crunches), light effort
    easier: 'crunch', harder: null, fig: 'bicycle-crunch', view: 'side', since: '2.8' },
  { id: 'russian-twist', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [10, 15] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 2.8,                   // 02024 calisthenics (sit ups), light effort
    easier: null, harder: null, fig: 'russian-twist', view: 'side', since: '2.8' },
  { id: 'lying-leg-raise', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [8, 12] },
    tempo: { down: 2, up: 1, hold: 0 }, met: 2.8,                   // 02024 calisthenics (abdominal), light effort
    easier: 'dead-bug', harder: null, fig: 'lying-leg-raise', view: 'side', since: '2.8' },
  { id: 'banded-face-pull', equip: 'band', equipAlt: [], props: ['door'], area: ['shoulders', 'back'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { down: 2, up: 1, hold: 1 }, met: 3.5,                   // 02054 resistance training, 8-15 repetitions
    easier: 'prone-y-raise', harder: null, fig: 'banded-face-pull', view: 'side', since: '2.8' },
  { id: 'band-triceps-extension', equip: 'band', equipAlt: [], props: ['door'], area: ['arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'bench-dip', harder: 'dumbbell-overhead-tricep-extension', fig: 'band-triceps-extension', view: 'side',
    since: '2.8' },
  { id: 'donkey-kick', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes'], pattern: 'hinge',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 30, range: [12, 12] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics, light or moderate, floor
    easier: 'glute-bridge', harder: null, fig: 'donkey-kick', view: 'side', since: '2.8' },
  { id: 'banded-lat-pulldown', equip: 'band', equipAlt: [], props: ['door'], area: ['back'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: null, fig: 'banded-lat-pulldown', view: 'front', since: '2.8' },
  { id: 'banded-pallof-press', equip: 'band', equipAlt: [], props: ['door'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'band', dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [10, 10] },
    tempo: { down: 1, up: 1, hold: 2 }, met: 3.5,                   // 02054 resistance training, 8-15 repetitions
    easier: 'plank', harder: null, fig: 'banded-pallof-press', view: 'front', since: '2.8' },
  { id: 'split-squat', equip: 'dumbbell', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'lunge',
    mode: 'reps', perSide: true, load: 'weight', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'reverse-lunge', harder: null, fig: 'split-squat', view: 'side', since: '2.8' },
  { id: 'single-leg-romanian-deadlift', equip: 'dumbbell', equipAlt: ['kettlebell'], props: [], area: ['legs', 'glutes'],
    pattern: 'hinge', mode: 'reps', perSide: true, load: 'weight',
    dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 8] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'dumbbell-romanian-deadlift', harder: null, fig: 'single-leg-romanian-deadlift', view: 'side', since: '2.8' },
  { id: 'lateral-raise', equip: 'dumbbell', equipAlt: [], props: [], area: ['shoulders'], pattern: 'press',
    mode: 'reps', perSide: false, load: 'weight', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [10, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: null, fig: 'lateral-raise', view: 'front', since: '2.8' },
  { id: 'dumbbell-overhead-tricep-extension', equip: 'dumbbell', equipAlt: [], props: [], area: ['arms'],
    pattern: 'push', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [10, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: 'band-triceps-extension', harder: null, fig: 'dumbbell-overhead-tricep-extension', view: 'side',
    since: '2.8' },
  { id: 'farmer-carry', equip: 'dumbbell', equipAlt: ['kettlebell'], props: [], area: ['full', 'core'], pattern: 'carry',
    mode: 'time', perSide: false, load: 'weight', dose: { sets: 3, reps: null, sec: 30, restSec: 60, range: [30, 45] },
    tempo: { ...LOOP }, met: 3.5,                                   // 02054 resistance training (a loaded walk)
    easier: null, harder: null, fig: 'farmer-carry', view: 'side', since: '2.8' },
  { id: 'kettlebell-deadlift', equip: 'kettlebell', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'hinge',
    mode: 'reps', perSide: false, load: 'weight', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [10, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'kettlebell-swing', fig: 'kettlebell-deadlift', view: 'side', since: '2.8' },
  { id: 'dumbbell-thruster', equip: 'dumbbell', equipAlt: [], props: [], area: ['full', 'legs', 'shoulders'],
    pattern: 'squat', mode: 'reps', perSide: false, load: 'weight',
    dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 5.0,                                    // 02052 resistance training, squats
    easier: 'goblet-squat', harder: null, fig: 'dumbbell-thruster', view: 'side', since: '2.8' },
  // ── 2.12 ──
  // the rider's stretches, yoga poses and Pilates moves (2.12; UX §9.47), each drawn in js/figure/poses-2-12-*.js and
  // checked in tests/figure-checks-2-12.mjs. A held stretch is a timed hold (2 × 0:30, each side for a one-sided one,
  // 0:15 between), 'stretch' work for the counting policy and 'mobility' first, then its body parts; METs are the
  // Compendium's mild stretching. 2.12.0: 14 stretches for the knees and thighs, the calves and ankles, the back, the
  // neck and the chest.
  { id: 'standing-quad-stretch', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'knees'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'standing-quad-stretch', view: 'side', since: '2.12' },
  { id: 'seated-hamstring-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'legs', 'knees'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: 'hamstring-stretch', harder: null, fig: 'seated-hamstring-stretch', view: 'side', since: '2.12' },
  { id: 'it-band-stretch', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'knees', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'it-band-stretch', view: 'front', since: '2.12' },
  { id: 'side-lunge-stretch', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'side-lunge-stretch', view: 'front', since: '2.12' },
  { id: 'figure-four-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'glutes', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'figure-four-stretch', view: 'side', since: '2.12' },
  { id: 'wall-calf-stretch', equip: 'none', equipAlt: [], props: ['wall'], area: ['mobility', 'legs', 'ankles'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'wall-calf-stretch', view: 'side', since: '2.12' },
  { id: 'bent-knee-calf-stretch', equip: 'none', equipAlt: [], props: ['wall'], area: ['mobility', 'legs', 'ankles'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'bent-knee-calf-stretch', view: 'side', since: '2.12' },
  { id: 'knee-to-wall-stretch', equip: 'none', equipAlt: [], props: ['mat', 'wall'], area: ['mobility', 'ankles', 'knees'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'knee-to-wall-stretch', view: 'side', since: '2.12' },
  { id: 'kneeling-shin-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'ankles', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'kneeling-shin-stretch', view: 'side', since: '2.12' },
  { id: 'knees-to-chest', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'glutes'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'knees-to-chest', view: 'side', since: '2.12' },
  { id: 'lying-spinal-twist', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'lying-spinal-twist', view: 'side', since: '2.12' },
  { id: 'upper-back-stretch', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'back', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'upper-back-stretch', view: 'side', since: '2.12' },
  { id: 'neck-side-stretch', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'neck'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'neck-side-stretch', view: 'front', since: '2.12' },
  { id: 'wall-chest-stretch', equip: 'none', equipAlt: [], props: ['wall'], area: ['mobility', 'chest', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 2.3,                                   // 02101 stretching, mild
    easier: null, harder: null, fig: 'wall-chest-stretch', view: 'side', since: '2.12' },
  // ── 2.13 ──
  // 2.13.2: the 8 yoga poses (the Yoga kind: STYLE_OF), each a timed hold like the stretches (2 × 0:30, each side for
  // a one-sided pose, 0:15 between), 'stretch' work for the counting policy, 'mobility' first; METs the Compendium's
  // Hatha yoga.
  { id: 'downward-dog', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'legs', 'ankles', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'downward-dog', view: 'side', since: '2.13' },
  { id: 'childs-pose', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'childs-pose', view: 'side', since: '2.13' },
  { id: 'cobra', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'chest'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'cobra', view: 'side', since: '2.13' },
  { id: 'chair-pose', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'glutes'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'chair-pose', view: 'side', since: '2.13' },
  { id: 'warrior-two', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'warrior-two', view: 'front', since: '2.13' },
  { id: 'triangle-pose', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'triangle-pose', view: 'front', since: '2.13' },
  { id: 'tree-pose', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'legs', 'ankles'],
    pattern: 'stretch', mode: 'time', perSide: true, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'tree-pose', view: 'front', since: '2.13' },
  { id: 'seated-forward-fold', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'legs', 'back'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 2.5,                                   // 02150 yoga, Hatha
    easier: null, harder: null, fig: 'seated-forward-fold', view: 'side', since: '2.13' },
  // 2.13.3: the 8 Pilates moves (the Pilates kind: STYLE_OF): mat work for the core, the back and the hips — the
  // hundred and swimming timed loops, the teaser and the spine stretch holds, the rest slow reps; core work for the
  // counting policy (the spine stretch a stretch); METs the Compendium's Pilates.
  { id: 'the-hundred', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 60, restSec: 30, range: [30, 100] },
    tempo: { ...LOOP }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'the-hundred', view: 'side', since: '2.13' },
  { id: 'roll-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'back'],
    pattern: 'core', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 2, reps: 6, sec: null, restSec: 30, range: [5, 8] },
    tempo: { down: 3, up: 3, hold: 0 }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'roll-up', view: 'side', since: '2.13' },
  { id: 'single-leg-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'reps', perSide: true, load: 'body',
    dose: { sets: 2, reps: 8, sec: null, restSec: 30, range: [8, 10] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'single-leg-stretch', view: 'side', since: '2.13' },
  { id: 'double-leg-stretch', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 2, reps: 8, sec: null, restSec: 30, range: [6, 10] },
    tempo: { down: 2, up: 1, hold: 1 }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'double-leg-stretch', view: 'side', since: '2.13' },
  { id: 'teaser', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 3, reps: null, sec: 20, restSec: 30, range: [10, 30] },
    tempo: { ...HOLD }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'teaser', view: 'side', since: '2.13' },
  { id: 'swimming', equip: 'none', equipAlt: [], props: ['mat'], area: ['back', 'glutes', 'core'],
    pattern: 'core', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 30, range: [20, 40] },
    tempo: { ...LOOP }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'swimming', view: 'side', since: '2.13' },
  { id: 'side-lying-leg-lift', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes', 'hips'],
    pattern: 'hinge', mode: 'reps', perSide: true, load: 'body',
    dose: { sets: 2, reps: 12, sec: null, restSec: 30, range: [10, 15] },
    tempo: { down: 1.5, up: 1.5, hold: 0 }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'side-lying-leg-lift', view: 'front', since: '2.13' },
  { id: 'spine-stretch-forward', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 2, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...HOLD }, met: 3.0,                                   // 02105 pilates, general
    easier: null, harder: null, fig: 'spine-stretch-forward', view: 'side', since: '2.13' },
  // ── 4.20 ──
  // Moves from nine short morning-routine videos the rider sent (UX §9.87), each drawn in js/figure/poses-4-20-*.js and
  // checked in tests/figure-checks-4-20.mjs. First the 13 of the Mobility kind (STYLE_OF): a joint led through its range,
  // over and over, 1 × 0:30 hands-free; 'stretch' work for the counting policy, so a morning of them is no strength day.
  { id: 'body-bounce', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'ankles', 'full'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...LOOP }, met: 2.8,   // 02024 calisthenics, light effort
    easier: null, harder: null, fig: 'body-bounce', view: 'side', since: '4.20' },
  { id: 'body-wave', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'back', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 2.8,   // 02024 calisthenics, light effort
    easier: null, harder: null, fig: 'body-wave', view: 'side', since: '4.20' },
  { id: 'arm-swing', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'arm-swing', view: 'side', since: '4.20' },
  { id: 'loose-arm-twist', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'back', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'loose-arm-twist', view: 'front', since: '4.20' },
  { id: 'trunk-twist', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'back', 'core'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'trunk-twist', view: 'front', since: '4.20' },
  { id: 'golf-swing', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'back', 'shoulders'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1, up: 1, hold: 0 }, met: 2.8,   // 02024 calisthenics, light effort
    easier: null, harder: null, fig: 'golf-swing', view: 'front', since: '4.20' },
  { id: 'march-and-clap', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'hips', 'full'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...LOOP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: 'high-knees', fig: 'march-and-clap', view: 'front', since: '4.20' },
  { id: 'squat-arm-circle', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'hips', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: null, fig: 'squat-arm-circle', view: 'front', since: '4.20' },
  { id: 'side-lunge-sweep', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'hips', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1.5, up: 1.5, hold: 0 }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: 'lateral-lunge', fig: 'side-lunge-sweep', view: 'front', since: '4.20' },
  { id: 'horse-stance', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'hips', 'legs'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { ...HOLD }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: null, fig: 'horse-stance', view: 'front', since: '4.20' },
  { id: 'deep-squat-reach', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'hips', 'back', 'ankles'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'deep-squat-reach', view: 'side', since: '4.20' },
  { id: 'neck-roll', equip: 'none', equipAlt: [], props: [], area: ['mobility', 'neck'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 2.5, up: 2.5, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'neck-roll', view: 'front', since: '4.20' },
  { id: 'knee-opener', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'hips'],
    pattern: 'stretch', mode: 'time', perSide: false, load: 'body',
    dose: { sets: 1, reps: null, sec: 30, restSec: 15, range: [30, 60] },
    tempo: { down: 1.5, up: 1.5, hold: 0 }, met: 2.3,   // 02101 stretching, mild
    easier: null, harder: null, fig: 'knee-opener', view: 'front', since: '4.20' },
  // two yoga flows, a breath each way
  { id: 'childs-pose-to-cobra', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'hips'],
    pattern: 'stretch', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 1, reps: 6, sec: null, restSec: 15, range: [5, 8] },
    tempo: { down: 3, up: 3, hold: 0 }, met: 2.5,   // 02150 yoga, Hatha
    easier: null, harder: 'down-dog-to-up-dog', fig: 'childs-pose-to-cobra', view: 'side', since: '4.20' },
  { id: 'down-dog-to-up-dog', equip: 'none', equipAlt: [], props: ['mat'], area: ['mobility', 'back', 'legs', 'shoulders'],
    pattern: 'stretch', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 1, reps: 6, sec: null, restSec: 15, range: [5, 8] },
    tempo: { down: 3, up: 3, hold: 0 }, met: 2.5,   // 02150 yoga, Hatha
    easier: 'childs-pose-to-cobra', harder: null, fig: 'down-dog-to-up-dog', view: 'side', since: '4.20' },
  // nine strength moves on the knees, the hands or the back
  { id: 'close-knee-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['arms', 'chest'],
    pattern: 'push', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 12] },
    tempo: { ...REP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: 'knee-push-up', harder: 'kneeling-triceps-press', fig: 'close-knee-push-up', view: 'side', since: '4.20' },
  { id: 'kneeling-triceps-press', equip: 'none', equipAlt: [], props: ['mat'], area: ['arms'],
    pattern: 'push', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 12] },
    tempo: { ...REP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: 'close-knee-push-up', harder: null, fig: 'kneeling-triceps-press', view: 'side', since: '4.20' },
  { id: 'knee-pike-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['shoulders', 'arms'],
    pattern: 'press', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [6, 12] },
    tempo: { ...REP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: 'pike-push-up', fig: 'knee-pike-push-up', view: 'side', since: '4.20' },
  { id: 'knee-dive-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'shoulders', 'arms'],
    pattern: 'push', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 6, sec: null, restSec: 60, range: [5, 10] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: 'knee-push-up', harder: null, fig: 'knee-dive-push-up', view: 'side', since: '4.20' },
  { id: 'crab-hip-lift', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes', 'shoulders', 'core'],
    pattern: 'hinge', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [8, 15] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: 'glute-bridge', harder: null, fig: 'crab-hip-lift', view: 'side', since: '4.20' },
  { id: 'kneeling-sit-back', equip: 'none', equipAlt: [], props: ['mat'], area: ['legs', 'glutes'],
    pattern: 'squat', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [8, 15] },
    tempo: { ...REP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: null, harder: 'bodyweight-squat', fig: 'kneeling-sit-back', view: 'side', since: '4.20' },
  { id: 'seated-knee-tuck', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [8, 15] },
    tempo: { ...REP }, met: 2.8,   // 02024 calisthenics, light effort
    easier: null, harder: 'lying-leg-raise', fig: 'seated-knee-tuck', view: 'side', since: '4.20' },
  { id: 'plank-hip-dip', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'shoulders'],
    pattern: 'plank', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 10, sec: null, restSec: 45, range: [8, 15] },
    tempo: { ...REP }, met: 3.5,   // 02030 calisthenics, light or moderate
    easier: 'plank', harder: null, fig: 'plank-hip-dip', view: 'side', since: '4.20' },
  { id: 'lying-toe-taps', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'],
    pattern: 'core', mode: 'reps', perSide: true, load: 'body',
    dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 12] },
    tempo: { ...REP }, met: 2.8,   // 02024 calisthenics, light effort
    easier: null, harder: 'dead-bug', fig: 'lying-toe-taps', view: 'side', since: '4.20' },
]);

/** The yoga poses, Pilates moves and (4.20) mobility moves of the catalogue by id (2.12): their kind chip. */
const STYLE_OF = Object.freeze({
  'downward-dog': 'yoga', 'childs-pose': 'yoga', cobra: 'yoga', 'chair-pose': 'yoga', 'warrior-two': 'yoga',
  'triangle-pose': 'yoga', 'tree-pose': 'yoga', 'seated-forward-fold': 'yoga',
  'the-hundred': 'pilates', 'roll-up': 'pilates', 'single-leg-stretch': 'pilates', 'double-leg-stretch': 'pilates',
  teaser: 'pilates', swimming: 'pilates', 'side-lying-leg-lift': 'pilates', 'spine-stretch-forward': 'pilates',
  // 4.20
  'body-bounce': 'mobility', 'body-wave': 'mobility', 'arm-swing': 'mobility', 'loose-arm-twist': 'mobility',
  'trunk-twist': 'mobility', 'golf-swing': 'mobility', 'march-and-clap': 'mobility', 'squat-arm-circle': 'mobility',
  'side-lunge-sweep': 'mobility', 'horse-stance': 'mobility', 'deep-squat-reach': 'mobility', 'neck-roll': 'mobility',
  'knee-opener': 'mobility',
  'childs-pose-to-cobra': 'yoga', 'down-dog-to-up-dog': 'yoga',
});

/**
 * The kind of an exercise (2.12): 'mobility', 'yoga' or 'pilates' for the catalogue's poses and moves (STYLE_OF), 'stretch' for
 * any other with the pattern 'stretch' (your own too), else 'strength'.
 * @param {unknown} x an exercise (catalogue or your own)
 * @returns {'strength'|'stretch'|'mobility'|'yoga'|'pilates'}
 */
export function styleOf(x) {
  const id = x && typeof x === 'object' ? x.id : null;
  if (typeof id === 'string' && Object.hasOwn(STYLE_OF, id)) return STYLE_OF[id];
  return x && typeof x === 'object' && x.pattern === 'stretch' ? 'stretch' : 'strength';
}

/**
 * 4.17.0: whether an exercise's rep sets always end on their own, after the time their reps take: a stretch, a mobility
 * move, a yoga pose or a Pilates move has no hand free for Done (settings.strength.repSets is for strength).
 * @param {unknown} x an exercise (catalogue or your own)
 * @returns {boolean}
 */
export function repsEndAlone(x) {
  return styleOf(x) !== 'strength';
}

/**
 * The kind of a whole workout (2.16.0, a session's Add part and the plan pickers): the kind most of its exercises
 * have (the catalogue's, else the workout's own), a tie going to the first in STYLES; 'strength' for an empty one.
 * "Yoga flow" is 'yoga', "Full stretch after a ride" 'stretch', a circuit with a stretch at the end 'strength'.
 * @param {unknown} w a strength workout (built-in or your own)
 * @returns {'strength'|'stretch'|'mobility'|'yoga'|'pilates'}
 */
export function styleOfWorkout(w) {
  const counts = new Map(STYLES.map((s) => [s, 0]));
  const own = Array.isArray(w?.exercises) ? w.exercises : [];
  for (const b of Array.isArray(w?.blocks) ? w.blocks : []) {
    for (const it of Array.isArray(b?.items) ? b.items : []) {
      const ex = exerciseById(it?.ex) ?? own.find((x) => x?.id === it?.ex) ?? null;
      if (ex) counts.set(styleOf(ex), counts.get(styleOf(ex)) + 1);
    }
  }
  let best = 'strength';
  for (const s of STYLES) if (counts.get(s) > counts.get(best)) best = s;
  return best;
}

/**
 * 4.20: a workout's kind for those who know no mobility: the friends' server and a friend's older app take a fixed list of
 * kinds, and Health Connect has no such exercise. There a mobility workout is a stretch.
 * @param {unknown} w a strength workout (built-in or your own)
 * @returns {'strength'|'stretch'|'yoga'|'pilates'}
 */
export function sharedKindOf(w) {
  const kind = styleOfWorkout(w);
  return kind === 'mobility' ? 'stretch' : kind;
}

// ---- stretch afterwards (2.12.1) --------------------------------------------------------------------------------
// The rider's "stretch afterwards": every strength exercise names the stretches recommended after it (2–3, AFTER), a
// ride names the legs, hips, lower back and neck (RIDE_AFTER), and your own exercise goes by its body areas
// (AREA_AFTER). A stretch needs none. The editor and Sessions gather them, legs first (STRETCH_ORDER), at the end.

/** The stretches recommended after each strength exercise of the catalogue, by id. */
const AFTER = Object.freeze({
  'bodyweight-squat': ['standing-quad-stretch', 'figure-four-stretch', 'seated-hamstring-stretch'],
  'reverse-lunge': ['kneeling-hip-flexor-stretch', 'standing-quad-stretch', 'figure-four-stretch'],
  'glute-bridge': ['figure-four-stretch', 'kneeling-hip-flexor-stretch'],
  'wall-sit': ['standing-quad-stretch', 'wall-calf-stretch'],
  'push-up': ['wall-chest-stretch', 'upper-back-stretch'],
  'knee-push-up': ['wall-chest-stretch', 'upper-back-stretch'],
  'bench-dip': ['wall-chest-stretch', 'upper-back-stretch'],
  plank: ['knees-to-chest', 'cat-cow-stretch'],
  'side-plank': ['lying-spinal-twist', 'knees-to-chest'],
  'dead-bug': ['knees-to-chest', 'lying-spinal-twist'],
  'bird-dog': ['cat-cow-stretch', 'knees-to-chest'],
  crunch: ['knees-to-chest', 'cat-cow-stretch'],
  'mountain-climber': ['kneeling-hip-flexor-stretch', 'wall-calf-stretch'],
  'jumping-jack': ['wall-calf-stretch', 'standing-quad-stretch'],
  'high-knees': ['kneeling-hip-flexor-stretch', 'wall-calf-stretch'],
  'band-pull-apart': ['upper-back-stretch', 'neck-side-stretch'],
  'banded-row': ['upper-back-stretch', 'wall-chest-stretch'],
  'band-chest-press': ['wall-chest-stretch', 'upper-back-stretch'],
  'band-overhead-press': ['upper-back-stretch', 'neck-side-stretch'],
  'band-bicep-curl': ['wall-chest-stretch'],
  'calf-raise': ['wall-calf-stretch', 'bent-knee-calf-stretch'],
  burpee: ['standing-quad-stretch', 'wall-chest-stretch', 'wall-calf-stretch'],
  'banded-squat': ['standing-quad-stretch', 'figure-four-stretch'],
  'banded-glute-bridge': ['figure-four-stretch', 'kneeling-hip-flexor-stretch'],
  'banded-lateral-walk': ['figure-four-stretch', 'it-band-stretch'],
  'goblet-squat': ['standing-quad-stretch', 'figure-four-stretch', 'side-lunge-stretch'],
  'dumbbell-romanian-deadlift': ['seated-hamstring-stretch', 'knees-to-chest'],
  'one-arm-dumbbell-row': ['upper-back-stretch', 'wall-chest-stretch'],
  'dumbbell-floor-press': ['wall-chest-stretch', 'upper-back-stretch'],
  'standing-dumbbell-press': ['upper-back-stretch', 'neck-side-stretch'],
  'bicep-curl': ['wall-chest-stretch'],
  'kettlebell-swing': ['seated-hamstring-stretch', 'kneeling-hip-flexor-stretch', 'knees-to-chest'],
  superman: ['knees-to-chest', 'cat-cow-stretch'],
  'prone-y-raise': ['upper-back-stretch', 'neck-side-stretch'],
  'lateral-lunge': ['side-lunge-stretch', 'standing-quad-stretch'],
  'single-leg-glute-bridge': ['figure-four-stretch', 'kneeling-hip-flexor-stretch'],
  'jump-squat': ['standing-quad-stretch', 'wall-calf-stretch', 'figure-four-stretch'],
  'incline-push-up': ['wall-chest-stretch', 'upper-back-stretch'],
  'pike-push-up': ['upper-back-stretch', 'wall-chest-stretch'],
  'bicycle-crunch': ['lying-spinal-twist', 'knees-to-chest'],
  'russian-twist': ['lying-spinal-twist', 'knees-to-chest'],
  'lying-leg-raise': ['knees-to-chest', 'kneeling-hip-flexor-stretch'],
  'banded-face-pull': ['upper-back-stretch', 'neck-side-stretch'],
  'band-triceps-extension': ['upper-back-stretch'],
  'donkey-kick': ['figure-four-stretch', 'kneeling-hip-flexor-stretch'],
  'banded-lat-pulldown': ['upper-back-stretch', 'cat-cow-stretch'],
  'banded-pallof-press': ['lying-spinal-twist'],
  'split-squat': ['kneeling-hip-flexor-stretch', 'standing-quad-stretch'],
  'single-leg-romanian-deadlift': ['seated-hamstring-stretch', 'figure-four-stretch'],
  'lateral-raise': ['upper-back-stretch', 'neck-side-stretch'],
  'dumbbell-overhead-tricep-extension': ['upper-back-stretch'],
  'farmer-carry': ['neck-side-stretch', 'upper-back-stretch'],
  'kettlebell-deadlift': ['seated-hamstring-stretch', 'knees-to-chest'],
  'dumbbell-thruster': ['standing-quad-stretch', 'upper-back-stretch'],
  // 2.13.3 Pilates
  'the-hundred': ['knees-to-chest', 'cat-cow-stretch'],
  'roll-up': ['knees-to-chest', 'seated-hamstring-stretch'],
  'single-leg-stretch': ['knees-to-chest', 'kneeling-hip-flexor-stretch'],
  'double-leg-stretch': ['knees-to-chest', 'kneeling-hip-flexor-stretch'],
  teaser: ['knees-to-chest', 'kneeling-hip-flexor-stretch'],
  swimming: ['knees-to-chest', 'cat-cow-stretch'],
  'side-lying-leg-lift': ['figure-four-stretch', 'it-band-stretch'],
  // 4.20
  'close-knee-push-up': ['wall-chest-stretch', 'upper-back-stretch'],
  'kneeling-triceps-press': ['upper-back-stretch', 'wall-chest-stretch'],
  'knee-pike-push-up': ['upper-back-stretch', 'wall-chest-stretch'],
  'knee-dive-push-up': ['wall-chest-stretch', 'upper-back-stretch'],
  'crab-hip-lift': ['figure-four-stretch', 'wall-chest-stretch'],
  'kneeling-sit-back': ['standing-quad-stretch', 'figure-four-stretch'],
  'seated-knee-tuck': ['knees-to-chest', 'kneeling-hip-flexor-stretch'],
  'plank-hip-dip': ['knees-to-chest', 'cat-cow-stretch'],
  'lying-toe-taps': ['knees-to-chest', 'lying-spinal-twist'],
});

/** By body area: your own exercise (and any exercise without an AFTER row) gets its areas' stretches. */
const AREA_AFTER = Object.freeze({
  legs: ['standing-quad-stretch', 'seated-hamstring-stretch'], knees: ['standing-quad-stretch'],
  ankles: ['wall-calf-stretch'], hips: ['kneeling-hip-flexor-stretch'], glutes: ['figure-four-stretch'],
  core: ['knees-to-chest'], back: ['knees-to-chest', 'upper-back-stretch'], chest: ['wall-chest-stretch'],
  shoulders: ['upper-back-stretch'], neck: ['neck-side-stretch'], arms: ['wall-chest-stretch'],
  full: ['standing-quad-stretch', 'knees-to-chest'], cardio: ['wall-calf-stretch', 'kneeling-hip-flexor-stretch'],
});

/** After a ride: the quads, hip flexors, hamstrings, calves and glutes a ride works, the lower back and the neck. */
export const RIDE_AFTER = Object.freeze(['standing-quad-stretch', 'kneeling-hip-flexor-stretch', 'seated-hamstring-stretch',
  'wall-calf-stretch', 'figure-four-stretch', 'knees-to-chest', 'neck-side-stretch']);

/** The order gathered stretches run in: the legs first, then the back, the chest and the neck. */
export const STRETCH_ORDER = Object.freeze(['standing-quad-stretch', 'kneeling-hip-flexor-stretch',
  'seated-hamstring-stretch', 'hamstring-stretch', 'wall-calf-stretch', 'bent-knee-calf-stretch', 'knee-to-wall-stretch',
  'kneeling-shin-stretch', 'it-band-stretch', 'side-lunge-stretch', 'figure-four-stretch', 'worlds-greatest-stretch',
  'knees-to-chest', 'lying-spinal-twist', 'cat-cow-stretch', 'upper-back-stretch', 'wall-chest-stretch',
  'neck-side-stretch']);

/**
 * The stretches recommended after an exercise (2.12.1): its AFTER row, else its areas' (your own exercise), at most 3;
 * none after a stretch, a mobility move or a yoga pose.
 * @param {unknown} x an exercise (catalogue or your own)
 * @returns {string[]} stretch ids
 */
export function stretchesAfter(x) {
  if (!x || typeof x !== 'object' || x.pattern === 'stretch' || styleOf(x) === 'yoga') return [];
  if (typeof x.id === 'string' && Object.hasOwn(AFTER, x.id)) return [...AFTER[x.id]];
  const areas = Array.isArray(x.area) ? x.area : [];
  return [...new Set(areas.flatMap((a) => (Object.hasOwn(AREA_AFTER, a) ? AREA_AFTER[a] : [])))].slice(0, 3);
}

/**
 * Stretches gathered for the end of a workout or a session (2.12.1): each group (an exercise's or a ride's list) votes
 * for its stretches; the `max` most named (ties: STRETCH_ORDER) are kept, minus `exclude` (already there), in
 * STRETCH_ORDER — the legs first. Never throws.
 * @param {unknown} groups string[][]
 * @param {{ max?: number, exclude?: string[] }} [opts]
 * @returns {string[]} stretch ids
 */
export function gatherStretches(groups, { max = 8, exclude = [] } = {}) {
  const votes = new Map();
  const skip = new Set(Array.isArray(exclude) ? exclude : []);
  for (const g of Array.isArray(groups) ? groups : []) {
    for (const id of new Set(Array.isArray(g) ? g : [])) {
      if (typeof id === 'string' && STRETCH_ORDER.includes(id) && !skip.has(id)) votes.set(id, (votes.get(id) ?? 0) + 1);
    }
  }
  const rank = (id) => STRETCH_ORDER.indexOf(id);
  const kept = [...votes.keys()].sort((a, b) => votes.get(b) - votes.get(a) || rank(a) - rank(b))
    .slice(0, Math.max(0, max));
  return kept.sort((a, b) => rank(a) - rank(b));
}

/**
 * The catalogue entry of an id, or null.
 * @param {unknown} id
 * @returns {Exercise|null}
 */
export function exerciseById(id) {
  return CATALOGUE.find((x) => x.id === id) ?? null;
}

/** Your own exercise's limits (PLAN §2-A #28, §3.2, §4.4); the dose numbers are strength.js STRENGTH_LIMITS'. */
const OWN = Object.freeze({
  name: 40, tip: 80, tips: 3, note: 200,
  sets: [1, 10], reps: [1, 100], sec: [5, 600], restSec: [0, 600],
});
/** An own exercise's pace (4.4), in seconds: a way there or back, a wait, and the shortest rep there is. */
export const TEMPO_LIMITS = Object.freeze({ way: 10, hold: 60, least: 0.4 });
const OWN_ID_RE = /^cx-[a-z0-9][a-z0-9-]{0,36}$/;
const LANG_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const LOAD_OF_EQUIP = Object.freeze({ none: 'body', band: 'band', miniband: 'band', dumbbell: 'weight',
  kettlebell: 'weight' });

/**
 * Validate your own exercise (2.1; PLAN §3.2, §4.4): clamp and drop, never throw; null when nothing valid is left
 * (no `cx-…` id or no name).
 * - name: bidi marks and controls stripped, spaces collapsed, 1–40 characters (an emoji is never split), as
 *   js/core/library.js cleans it; typed text, never translated. lang: a language tag, else 'en'.
 * - equip: one of EQUIPMENT, else 'none'; load follows it (none → body, band and mini-band → band, dumbbells and
 *   kettlebell → weight). props and area: known values only, each once, in the given order.
 * - pattern: one of PATTERNS, else the "Looks like" exercise's, else 'core'. mode 'reps' | 'time' (else 'reps');
 *   perSide true or false.
 * - dose: sets 1–10 (3), restSec 0–600 (60) and the mode's own target, reps 1–100 (10) or sec 5–600 (30), the other
 *   null; whole numbers.
 * - fig ("Looks like"): a catalogue figure, else the first catalogue exercise of the pattern's, else bodyweight-squat.
 * - tips: three lines of at most 80 characters ('' when absent); note: at most 200 characters, line breaks kept.
 * - tempo (4.4): seconds down, up and held (validateTempo); left out when there is none.
 * - move (4.4): the filmed movement as checkMove() lets it pass, or null when its film was taken away. Anything else is
 *   left out, also a movement in a form only a newer version reads: an exercise without the field says "this app knows
 *   nothing of a movement", and then the other devices keep theirs (keepFilmed).
 * @param {unknown} raw
 * @returns {OwnExercise|null}
 */
export function validateOwnExercise(raw) {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = typeof raw.id === 'string' && OWN_ID_RE.test(raw.id) ? raw.id : null;
    const name = cleanText(raw.name, OWN.name, false);
    if (!id || !name) return null;
    const equip = EQUIPMENT.includes(raw.equip) ? raw.equip : 'none';
    const like = typeof raw.fig === 'string' ? CATALOGUE.find((x) => x.fig === raw.fig) ?? null : null;
    const pattern = PATTERNS.includes(raw.pattern) ? raw.pattern : like?.pattern ?? 'core';
    const mode = raw.mode === 'time' ? 'time' : 'reps';
    const dose = raw.dose && typeof raw.dose === 'object' ? raw.dose : {};
    const tips = Array.isArray(raw.tips) ? raw.tips : [];
    const tempo = validateTempo(raw.tempo);
    const move = raw.move === null ? null : checkMove(raw.move) ?? undefined;
    return {
      id, name, lang: typeof raw.lang === 'string' && LANG_RE.test(raw.lang) ? raw.lang : 'en',
      equip, props: known(raw.props, PROPS), area: known(raw.area, AREAS), pattern, mode, perSide: raw.perSide === true,
      load: LOAD_OF_EQUIP[equip],
      dose: {
        sets: whole(dose.sets, OWN.sets, 3),
        reps: mode === 'reps' ? whole(dose.reps, OWN.reps, 10) : null,
        sec: mode === 'time' ? whole(dose.sec, OWN.sec, 30) : null,
        restSec: whole(dose.restSec, OWN.restSec, 60),
      },
      fig: like?.fig ?? CATALOGUE.find((x) => x.pattern === pattern)?.fig ?? 'bodyweight-squat',
      tips: Array.from({ length: OWN.tips }, (_, i) => cleanText(tips[i], OWN.tip, false)),
      note: cleanText(raw.note, OWN.note, true),
      ...(tempo ? { tempo } : {}),
      ...(move === undefined ? {} : { move }),
    };
  } catch {
    return null;
  }
}

/**
 * A pace as it may be stored: seconds down and up (0–10) and held (0–60), in tenths, a whole rep of at least 0.4 s; a
 * held pose is { 0, 0, hold }. Null for anything else.
 * @param {unknown} raw
 * @returns {Tempo|null}
 */
export function validateTempo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sec = (v, max) => (typeof v === 'number' && v >= 0 && v <= max ? Math.round(v * 10) / 10 : NaN);
  const tempo = { down: sec(raw.down, TEMPO_LIMITS.way), up: sec(raw.up, TEMPO_LIMITS.way), hold: sec(raw.hold, TEMPO_LIMITS.hold) };
  return tempo.down + tempo.up + tempo.hold >= TEMPO_LIMITS.least ? tempo : null;
}

/** Typed text: bidi marks and controls stripped, spaces collapsed, at most `max` characters (code points). */
function cleanText(v, max, keepLines) {
  if (typeof v !== 'string') return '';
  let s = v.replace(/[‪-‮⁦-⁩‎‏؜]/g, '');
  s = keepLines
    ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '').replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
    : s.replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  return Array.from(s.trim()).slice(0, max).join('').trim();
}

/** The known values of a list, each once, in the given order. */
function known(list, allowed) {
  return Array.isArray(list) ? [...new Set(list.filter((v) => allowed.includes(v)))].slice(0, allowed.length) : [];
}

/** A whole number kept in [min, max]; anything but a finite number is the default. */
function whole(v, [min, max], fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
}

/** One collator per locale, made on first use (never at import time). */
const collators = new Map();

function collatorFor(locale) {
  const tag = typeof locale === 'string' && locale ? locale : 'en';
  let c = collators.get(tag);
  if (!c) {
    try {
      c = new Intl.Collator(tag, { sensitivity: 'base', numeric: true });
    } catch {
      c = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
    }
    collators.set(tag, c);
  }
  return c;
}

/** Without nameOf: an own exercise's typed name, else the id ("bodyweight-squat" reads "bodyweight squat"). */
function plainName(x) {
  return typeof x.name === 'string' && x.name ? x.name : x.id;
}

/**
 * Exercises matching a search, best first, of equals by name in the UI language (Intl.Collator; ties by id). The rules
 * are the whole app's (js/core/search.js, 4.6): accents, capitals, spaces and dashes don't matter ("pushup", "push up",
 * "pushup knee" find Push-up or Knee push-up; "epaule" finds « Élévation … épaules »), every word of the query must fit,
 * in any order, and where nothing fits as typed one wrong letter is forgiven. The name counts first; with `wordsOf` also
 * what people call it and what it is about ("legs", "band"). An empty query keeps every exercise, by name. Returns a new
 * array of the same entries; never throws (also with null or missing options).
 * @param {string} query
 * @param {{ exercises?: readonly (Exercise|OwnExercise)[], nameOf?: (x: Exercise|OwnExercise) => string, locale?: string,
 *   wordsOf?: ((x: Exercise|OwnExercise) => { alias?: string[], words?: string[] })|null }} [opts] nameOf: the displayed
 *   name (t(`ex.${id}.name`) for a catalogue entry); wordsOf: its other words, folded (js/ui/exercise-words.js)
 * @returns {(Exercise|OwnExercise)[]}
 */
export function searchExercises(query, opts = {}) {
  const { exercises = CATALOGUE, nameOf = plainName, locale = 'en', wordsOf = null } = opts !== null && typeof opts === 'object'
    ? opts : {};
  const list = Array.isArray(exercises) ? exercises.filter((x) => x && typeof x === 'object' && typeof x.id === 'string')
    : [];
  const nameFn = typeof nameOf === 'function' ? nameOf : plainName;
  const named = list.map((x) => {
    let name;
    try {
      name = String(nameFn(x) ?? '');
    } catch {
      name = plainName(x);
    }
    return { x, name };
  });
  const collator = collatorFor(locale);
  named.sort((a, b) => collator.compare(a.name, b.name) || (a.x.id < b.x.id ? -1 : a.x.id > b.x.id ? 1 : 0));
  if (!fold(query)) return named.map(({ x }) => x);
  const textOf = ({ x, name }) => ({ ...wordsOf?.(x), name: fold(name) });
  return search(query, named, { textOf }).map(({ item }) => item.x);
}
