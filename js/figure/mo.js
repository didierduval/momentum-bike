// The person who shows the exercises (4.22, ARCHITECTURE §10 D87): which exercises have a moving clip or a held picture, and
// where their files are (assets/mo/, written by tools/mo/pack.py together with the list below; made with Google's Gemini and
// checked against our own figures). The loop of a clip runs as evenly as the figure's: the moment t of a clip that lasts D
// is the figure's phase u = t / D. An exercise that is not in the list keeps its simple figure. DOM-free, Node-tested.

// <list> written by tools/mo/pack.py
const MOVING = `
  arm-swing band-bicep-curl band-chest-press band-overhead-press band-pull-apart band-triceps-extension banded-face-pull
  banded-glute-bridge banded-lat-pulldown banded-lateral-walk banded-pallof-press banded-row banded-squat bench-dip bicep-curl
  bicycle-crunch bird-dog body-bounce body-wave bodyweight-squat burpee calf-raise cat-cow-stretch childs-pose-to-cobra
  close-knee-push-up crab-hip-lift crunch dead-bug deep-squat-reach donkey-kick double-leg-stretch down-dog-to-up-dog
  dumbbell-floor-press dumbbell-overhead-tricep-extension dumbbell-romanian-deadlift dumbbell-thruster farmer-carry glute-bridge
  goblet-squat golf-swing high-knees incline-push-up jump-squat jumping-jack kettlebell-deadlift kettlebell-swing
  knee-dive-push-up knee-opener knee-pike-push-up knee-push-up knee-to-wall-stretch kneeling-sit-back kneeling-triceps-press
  lateral-lunge lateral-raise loose-arm-twist lying-leg-raise lying-toe-taps march-and-clap mountain-climber neck-roll
  one-arm-dumbbell-row pike-push-up plank-hip-dip prone-y-raise push-up reverse-lunge roll-up russian-twist seated-knee-tuck
  side-lunge-sweep side-lying-leg-lift single-leg-glute-bridge single-leg-romanian-deadlift single-leg-stretch split-squat
  squat-arm-circle standing-dumbbell-press superman swimming the-hundred trunk-twist worlds-greatest-stretch`;
const HELD = `
  bent-knee-calf-stretch chair-pose childs-pose cobra downward-dog figure-four-stretch hamstring-stretch horse-stance
  it-band-stretch kneeling-hip-flexor-stretch kneeling-shin-stretch knees-to-chest lying-spinal-twist neck-side-stretch plank
  seated-forward-fold seated-hamstring-stretch side-lunge-stretch side-plank spine-stretch-forward standing-quad-stretch teaser
  tree-pose triangle-pose upper-back-stretch wall-calf-stretch wall-chest-stretch wall-sit warrior-two`;
// </list>

/** A file made anew: exercise → 2, 3 …; the new address passes the copy a phone keeps for good. */
const REV = Object.freeze({
  'band-triceps-extension': 2, 'banded-lateral-walk': 2, 'banded-pallof-press': 2, 'banded-row': 2, 'banded-squat': 2,
  'bent-knee-calf-stretch': 2, 'body-bounce': 3, 'bodyweight-squat': 2, 'childs-pose-to-cobra': 2, 'close-knee-push-up': 2,
  'crunch': 2, 'dumbbell-overhead-tricep-extension': 2, 'figure-four-stretch': 2, 'goblet-squat': 2, 'golf-swing': 2,
  'it-band-stretch': 2, 'jump-squat': 2, 'kettlebell-deadlift': 2, 'knee-pike-push-up': 2, 'kneeling-hip-flexor-stretch': 2,
  'kneeling-shin-stretch': 2, 'kneeling-sit-back': 2, 'kneeling-triceps-press': 2, 'knees-to-chest': 2, 'lateral-lunge': 2,
  'loose-arm-twist': 2, 'march-and-clap': 2, 'neck-side-stretch': 2, 'pike-push-up': 2, 'reverse-lunge': 2,
  'seated-forward-fold': 2, 'seated-hamstring-stretch': 2, 'side-lunge-stretch': 2, 'spine-stretch-forward': 2,
  'split-squat': 2, 'the-hundred': 2, 'tree-pose': 3, 'triangle-pose': 2, 'upper-back-stretch': 2, 'wall-chest-stretch': 2,
  'wall-sit': 2, 'warrior-two': 3,
});

/** The folder, under the app's address (sw.js MO_DIR keeps it in a cache of its own). */
export const MO_DIR = 'assets/mo/';

const words = (s) => s.split(/\s+/).filter(Boolean);
const moving = new Set(words(MOVING));
const held = new Set(words(HELD));

/**
 * How the person shows a figure: 'clip' (moving), 'held' (one picture), or null (not drawn: the simple figure).
 * @param {unknown} figId a figure id (the catalogue's `fig`)
 * @returns {'clip'|'held'|null}
 */
export const moKind = (figId) => (moving.has(figId) ? 'clip' : held.has(figId) ? 'held' : null);

/**
 * The address of a figure's file.
 * @param {string} figId
 * @param {'clip'|'start'|'end'|'tile'} what a held exercise has 'end' and 'tile' only
 * @returns {string}
 */
export function moFile(figId, what) {
  const name = { clip: '.mp4', start: '-a.webp', end: '-b.webp', tile: '.webp' }[what];
  return `./${MO_DIR}${figId}${name}${REV[figId] ? `?r=${REV[figId]}` : ''}`;
}

/**
 * Every file of these exercises that a workout shows: the tile, and the held picture, or the start pose and the clip.
 * @param {Iterable<string>} [figs]
 * @param {boolean} [still] start and end, no clip (Moving pictures: Still, or the phone's reduced motion)
 */
export function moFiles(figs = [...moving, ...held], still = false) {
  const out = [];
  for (const id of new Set(figs)) {
    const kind = moKind(id);
    const shown = kind === 'held' ? ['end'] : ['start', still ? 'end' : 'clip'];
    if (kind) out.push(...['tile', ...shown].map((what) => moFile(id, what)));
  }
  return out;
}
