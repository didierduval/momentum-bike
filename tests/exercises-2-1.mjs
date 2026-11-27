// The content of 2.1, frozen by the 2.1 scaffold (PLAN §1.2, §3.5, §8.4: the rows marked 2.1). Not a test file
// (npm test runs tests/**/*.test.mjs): the shared list every 2.1 package and test reads.
// - EXERCISES_2_1: the 16 exercises of 2.1 in PLAN §8.4 order — the order F1's 2.1 block of js/core/exercises.js
//   adds them in. Each id is stable forever (records, PR keys, links, dictionaries: `ex.<id>.*`, the 2.1 F1 block of
//   js/i18n/en.js); its figure id is the exercise id (the catalogue's `fig`), drawn in `view` ('side' or 'front';
//   worlds-greatest-stretch is side view with the torso twist) by one pose file of js/figure/, each owned by one
//   figure helper: H1 poses-stretch.js, H2 poses-standing.js, H3 poses-weights.js, H4 poses-dumbbell.js. The
//   kettlebell swing's figure is 2.0's (poses-proto.js, F4), so 15 figures are new.
// - WORKOUTS_2_1: the 6 ready-made workouts of 2.1 (PLAN §3.5; `sw.<id>.*` in the same F1 block).
// Read by tests/figure.test.mjs (the figures still pending until H1–H4 are merged) and tests/i18n-keys.test.mjs
// (F1's 2.1 namespaces); F1 and the figure helpers may import it in their own tests. Data only.

const row = (id, view, file, pkg, twist = false) => Object.freeze({ id, fig: id, view, twist, file, pkg });

/** @type {readonly { id: string, fig: string, view: 'side'|'front', twist: boolean, file: string, pkg: string }[]} */
export const EXERCISES_2_1 = Object.freeze([
  row('calf-raise', 'side', 'js/figure/poses-standing.js', 'H2'),
  row('burpee', 'side', 'js/figure/poses-standing.js', 'H2'),
  row('cat-cow-stretch', 'side', 'js/figure/poses-stretch.js', 'H1'),
  row('worlds-greatest-stretch', 'side', 'js/figure/poses-stretch.js', 'H1', true),
  row('kneeling-hip-flexor-stretch', 'side', 'js/figure/poses-stretch.js', 'H1'),
  row('hamstring-stretch', 'side', 'js/figure/poses-stretch.js', 'H1'),
  row('banded-squat', 'side', 'js/figure/poses-standing.js', 'H2'),
  row('banded-glute-bridge', 'side', 'js/figure/poses-standing.js', 'H2'),
  row('banded-lateral-walk', 'front', 'js/figure/poses-weights.js', 'H3'),
  row('goblet-squat', 'side', 'js/figure/poses-weights.js', 'H3'),
  row('dumbbell-romanian-deadlift', 'side', 'js/figure/poses-weights.js', 'H3'),
  row('one-arm-dumbbell-row', 'side', 'js/figure/poses-weights.js', 'H3'),
  row('dumbbell-floor-press', 'side', 'js/figure/poses-dumbbell.js', 'H4'),
  row('standing-dumbbell-press', 'side', 'js/figure/poses-dumbbell.js', 'H4'),
  row('bicep-curl', 'side', 'js/figure/poses-dumbbell.js', 'H4'),
  row('kettlebell-swing', 'side', 'js/figure/poses-proto.js', 'F4 (2.0)'),
]);

/** The 2.1 ready-made workouts (PLAN §3.5), in that table's order. */
export const WORKOUTS_2_1 = Object.freeze(['st-legs', 'st-band-lower', 'st-dumbbell', 'st-kettlebell', 'st-warmup',
  'st-stretch']);

/** The figures 2.1 draws: every 2.1 exercise's figure but the kettlebell swing's, which 2.0 has. */
export const NEW_FIGURES_2_1 = Object.freeze(EXERCISES_2_1.filter((x) => x.file !== 'js/figure/poses-proto.js')
  .map((x) => x.fig));
