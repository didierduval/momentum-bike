// Where check.mjs and pictures.mjs look: every page by its address, the sheets used most by the taps that open them.
// A new page or sheet gets its line here. Taps go by data-fk, so they work in every language.

/** name: address. */
export const PAGES = {
  today: '#/today', train: '#/workouts', bike: '#/ride', treadmill: '#/machine?type=treadmill', outdoor: '#/outdoor',
  strength: '#/workouts?section=strength', stretch: '#/workouts?section=stretch',
  mobility: '#/workouts?section=mobility', 'mobility-moves': '#/workouts?section=mobility&tab=exercises', morning: '#/workout/st-morning-mobility', yoga: '#/workouts?section=yoga',
  pilates: '#/workouts?section=pilates', 'bike-workouts': '#/workouts?section=bike',
  exercises: '#/workouts?section=strength&tab=exercises', workout: '#/workout/st-full-body',
  create: '#/create', 'create-strength': '#/create?section=strength', editor: '#/edit/new?kind=strength&from=st-full-body',
  food: '#/food', water: '#/water', fasting: '#/fasting', vitamins: '#/supplements',
  weight: '#/weight', measures: '#/measures', height: '#/height',
  progress: '#/progress', 'by-hand': '#/progress?type=workouts',   // 4.19.0: the list with the rows added by hand (BY_HAND)
  records: '#/stats?only=records', fitness: '#/stats?only=fitness', heart: '#/stats?only=heart',
  'strength-stats': '#/stats?only=strength', challenges: '#/stats?only=challenges', badges: '#/badges', year: '#/year',
  'a-ride': '#/ride/m-r1', 'a-workout': '#/ride/m-s3', 'an-activity': '#/ride/m-h5', 'my-plan': '#/myplan/mp-media',
  coach: '#/coach', friends: '#/friends', people: '#/friends?tab=people', 'friends-challenges': '#/friends?tab=challenges',
  groups: '#/friends?tab=groups', plans: '#/plan', settings: '#/settings',
  ...Object.fromEntries(['account', 'profile', 'goals', 'ride', 'strength', 'general', 'appearance', 'sound', 'devices', 'data', 'tour', 'about']
    .map((s) => [`set-${s}`, `#/settings?section=${s}`])),
  diagnostics: '#/diagnostics',
};

const fk = (key) => `[data-fk="${key}"]`;

/** name: the page, then what is tapped one after the other; `type`: what is typed at the end. */
export const SHEETS = {
  'sheet-tiles': ['#/today', fk('tiles-edit')],
  'sheet-search': ['#/today', fk('find')],
  'sheet-log-food': ['#/today', fk('log-food')],
  'sheet-add-food': ['#/food', fk('food-add')],
  'sheet-food-goal': ['#/food', fk('food-target')],
  'sheet-eaten': ['#/food', fk('food-m-f0-breakfast-0')],
  'sheet-drink': ['#/water', fk('quick-other')],
  'sheet-water-goal': ['#/water', fk('water-settings')],
  'sheet-fast-start': ['#/fasting', fk('fast-edit-start')],
  'sheet-fast-plan': ['#/fasting', fk('fast-plan')],
  'sheet-vitamin': ['#/supplements', fk('supp-add')],
  'sheet-weigh-in': ['#/weight', fk('weigh-now')],
  'sheet-weight-goal': ['#/weight', fk('goal-open')],
  'sheet-measures': ['#/measures', fk('msr-add')],
  'sheet-height': ['#/height', fk('height-add')],
  'sheet-week-goal': ['#/progress', fk('goal-edit')],
  'sheet-add-activity': ['#/progress', fk('hand-day-2026-12-09')],   // an empty day of the calendar (see BY_HAND)
  'sheet-workout-menu': ['#/workout/st-dumbbell', fk('wp-menu')],
  'sheet-exercise': ['#/workout/st-dumbbell', fk('ex-0-0')],
  'sheet-bike-goal': ['#/ride', fk('chip-custom')],
  'sheet-new': ['#/create', fk('new')],
  'sheet-outdoor-workout': ['#/outdoor', fk('workout')],
};

/**
 * 4.19.0: the activities added by hand that app.mjs puts into the made-up month, as the app's sheet stores them:
 * [days ago, hour, minutes, sport], the record 'm-h<days ago>'. The look's clock stands on Thu 17 Dec 2026, so they lie
 * on Sat 12, Sun 13, Sun 6 and Wed 2 Dec; Wed 9 Dec holds nothing in the made-up month, with the 40 more rides or
 * without: 'sheet-add-activity' taps that day.
 */
export const BY_HAND = [[5, 16, 90, 'football'], [4, 10, 45, 'swim'], [11, 11, 150, 'strength'], [15, 19, 20, 'other']];

/** The open sheets, one after the other, with Back; true when none is left. */
export async function closeSheets(app) {
  for (let i = 0; i < 4 && await app.run('!!window.__look.top()'); i += 1) await app.back();
  return !(await app.run('!!window.__look.top()'));
}
