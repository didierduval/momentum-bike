// What the search of the whole app knows (4.6, ARCHITECTURE §10 D69, UX §7.78): every place, exercise, setting and workout
// with its name, its icon, where it lives, the words people use for it and the way there. It is read from what the app
// declares already — the places from js/core/feature-map.js, the exercises from the catalogue and the rider's library, the
// settings from js/ui/settings-map.js — so a new one is found without a line here; only what has no list of its own
// (PLACES, MAKE, TRACKER_SETTINGS) stands below. tests/search-index-4-6.test.mjs fails when something of the app is
// missing, cannot be found or leads nowhere.
//
// The app's rules hold here too: an activity switched off leads to its switch and says so, what is kept from people under
// 18 is left out (docs/health/README.md §5), and so is what only the Android app has. Nothing here reads or keeps what is
// typed. js/ui/search.js shows the results and the settings page its own (views/settings.js).

import { CATALOGUE, styleOf, styleOfWorkout } from '../core/exercises.js';
import { FEATURES, featureById, statLinks } from '../core/feature-map.js';
import { LANG } from '../core/format.js';
import { isMinor } from '../core/health-age.js';
import { outdoorWorkoutList } from '../core/outdoor-workouts.js';
import { readySessions } from '../core/ready-sessions.js';
import { ready, search } from '../core/search.js';
import {
  ADULT_WORDS, FEATURE_WORDS, MACHINE_WORDS, MAKE_WORDS, PLACE_WORDS, SETTINGS_PAGE_WORDS, SETTING_WORDS, TRACKER_WORDS, wordsOf,
} from '../core/search-words.js';
import { activityOn } from '../core/settings.js';
import { STRENGTH_LIBRARY } from '../core/strength-library.js';
import { library as bikeLibraryOf } from '../core/workouts.js';
import { figureOf } from '../figure/move.js';
import { STRINGS as EN } from '../i18n/en.js';   // the English names, found in every language
import { exerciseWords } from './exercise-words.js';
import { machineList, machinesOf, machinesPlace } from './machine-tabs.js';
import { outdoorWorkoutName } from './outdoor-workout-words.js';
import { HUB_PAGES, pageHash, pageRows, rowHash, settingRow } from './settings-map.js';
import { t } from './strings.js';
import { listedPlans, planName } from './training-plan.js';
import { bikeRow, exerciseName, exerciseTags, ownExerciseList, strengthRow } from './workouts-model.js';

/**
 * @typedef {object} Found  a thing that can be found
 * @property {string} id 'feature:food', 'set:theme', 'ex:push-up'… (what "Last opened" keeps)
 * @property {'place'|'exercise'|'setting'|'workout'} kind its group
 * @property {string} name @property {string} icon a sprite symbol @property {string|null} fam the colour family of a feature
 * @property {string} path where it lives ("Settings › General"), '' for a tab's own page; an exercise: what it trains
 * @property {string} note said in place of the path: it is switched off
 * @property {string} hash its address, or '' @property {string} run else what opens it (js/ui/search.js RUN) @property {string} arg
 * @property {object|null} fig an exercise's figure
 * @property {import('../core/search.js').SearchText} text @property {number} boost
 */

/** The groups, in the order they take when their best results are equally good; names: `find.group.<kind>`. */
export const FOUND_KINDS = Object.freeze(['place', 'exercise', 'setting', 'workout']);

/** Each tab's first page and its name (app.js TABS). */
export const TAB_PAGES = Object.freeze({
  today: Object.freeze({ href: '#/today', label: 'today.tab.today' }),
  train: Object.freeze({ href: '#/workouts', label: 'today.tab.train' }),
  nutrition: Object.freeze({ href: '#/food', label: 'today.tab.nutrition' }),
  body: Object.freeze({ href: '#/weight', label: 'today.tab.body' }),
  progress: Object.freeze({ href: '#/progress', label: 'tab.progress' }),   // 4.15 (D79): under 16 a tab, else a page of Today
  friends: Object.freeze({ href: '#/friends', label: 'soc.title' }),   // 4.15 (D79)
});
const TAB_OF_GROUP = Object.freeze({ move: 'train', eat: 'nutrition', body: 'body', insight: 'progress',
  friends: 'friends' });   // 4.12 (D76); 4.15 (D79): its own tab

/** The tab a place of feature-map.js is under, or null (Settings). @param {{ id: string, group: string }} f */
export const tabOfFeature = (f) => (f.id === 'coach' ? 'today' : TAB_OF_GROUP[f.group] ?? null);

const bike = (settings) => activityOn(settings, 'bike');
const BODY_KINDS = Object.freeze(['strength', 'stretch', 'mobility', 'yoga', 'pilates']);

/** The pages and lists that are no place of feature-map.js. `run`: a sheet of its own, opened over the present page; `on`: the
 * page or the section of the tab it stands on. */
export const PLACES = Object.freeze([
  { id: 'today', tab: null, icon: 'home', label: 'today.tab.today', href: '#/today' },
  { id: 'train', tab: null, icon: 'activity', label: 'today.tab.train', href: '#/workouts' },
  { id: 'exercises', tab: 'train', icon: 'dumbbell', label: 'wt.exercises', href: '#/create?section=exercises' },
  { id: 'ownExercises', tab: 'train', icon: 'edit', label: 'myex.menu', run: 'ownExercises' },
  { id: 'bikeWorkouts', tab: 'train', icon: 'workout', label: 'wt.lib.bike', href: '#/workouts?section=bike', shown: bike },
  { id: 'trainingPlans', tab: 'train', icon: 'calendar', label: 'wt.plans.title', href: '#/workouts?section=plans' },
  { id: 'readySessions', tab: 'train', on: 'combo.sec', icon: 'route', label: 'rs.title', run: 'readySessions' },
  { id: 'race', tab: 'train', on: 'train.kind.bike', icon: 'flag', label: 'race.title', href: '#/ride?open=race', shown: bike },
  { id: 'video', tab: 'train', on: 'train.kind.bike', icon: 'play-circle', label: 'video.title', href: '#/ride?open=video', shown: bike },
  { id: 'tiles', tab: 'today', icon: 'edit', label: 'today.edit', run: 'tiles' },
  { id: 'addActivity', tab: 'progress', icon: 'plus', label: 'hand.add', run: 'addActivity' },   // 4.19.0 (D84): its sheet, from anywhere
].map(Object.freeze));

/** What Create's "+ New" makes (views/workouts.js openNew()), and a link from a friend. */
export const MAKE = Object.freeze([
  { id: 'plan', icon: 'calendar', label: 'myplan.new', run: 'newPlan' },
  { id: 'challenge', icon: 'trophy', label: 'fch.new', run: 'newChallenge' },
  { id: 'session', icon: 'route', label: 'combo.new', run: 'newSession' },
  { id: 'workout', icon: 'dumbbell', label: 'sed.newWorkout', run: 'newWorkout',
    shown: (settings) => BODY_KINDS.some((kind) => activityOn(settings, kind)) },
  { id: 'bikeWorkout', icon: 'workout', label: 'train.newBike', run: 'newBikeWorkout', shown: bike },
  { id: 'outdoorWorkout', icon: 'route', label: 'ow.new', run: 'newOutdoorWorkout', shown: (settings) => activityOn(settings, 'outdoor') },
  { id: 'exercise', icon: 'edit', label: 'myex.new', run: 'newExercise' },
  { id: 'paste', icon: 'copy', label: 'share.paste.title', run: 'paste' },
].map(Object.freeze));

/** The trackers' own settings: sheets of their pages, opened by `?open=`. `adult`: not under 18 (README §5). */
export const TRACKER_SETTINGS = Object.freeze([
  { id: 'foodGoal', of: 'food', label: 'food.goal', icon: 'target', href: '#/food?open=settings', adult: true },
  { id: 'waterGoal', of: 'water', label: 'water.set.title', icon: 'target', href: '#/water?open=settings' },
  { id: 'waterRemind', of: 'water', label: 'water.remind.title', icon: 'clock', href: '#/water?open=reminders' },
  { id: 'fastingPlan', of: 'fasting', label: 'fast.settings', icon: 'calendar', href: '#/fasting?open=settings' },
  { id: 'suppSettings', of: 'supplements', label: 'supp.set.title', icon: 'settings', href: '#/supplements?open=settings' },
  { id: 'suppRemind', of: 'supplements', label: 'supp.remind.title', icon: 'clock', href: '#/supplements?open=reminders' },
  { id: 'labs', of: 'supplements', label: 'labs.title', icon: 'drop', href: '#/supplements?open=labs', adult: true },
  { id: 'weightGoal', of: 'weight', label: 'wgt.goal.title', icon: 'target', href: '#/weight?open=goal' },
  { id: 'weightRemind', of: 'weight', label: 'wgt.remind.title', icon: 'clock', href: '#/weight?open=reminder' },
  { id: 'heightRemind', of: 'height', label: 'height.remind.title', icon: 'clock', href: '#/height?open=reminder' },
  { id: 'plan', of: 'account', label: 'lvl.title', icon: 'crown', href: '#/plan' },   // 4.11 (D75)
  { id: 'coachSettings', of: 'coach', label: 'ai.settings', icon: 'settings', href: '#/coach?open=settings', adult: true },
].map(Object.freeze));

/** Progress's own pages (statLinks()) → their entry in PLACE_WORDS. */
const STAT_WORDS = Object.freeze({ records: 'records', fitness: 'fitness', heart: 'heart', strength: 'strengthStats',
  outdoor: 'outdoorStats', year: 'year' });

/** A page of the app comes before a setting or an exercise that merely shares the word ("calories": Food). */
const FEATURE_BOOST = 250;
const PLACE_BOOST = 100;
/** The moves of an activity the rider switched off: after the others. */
const OFF_BOOST = -300;

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const list = (v) => (Array.isArray(v) ? v : []);
const join = (...parts) => parts.filter(Boolean).join(' › ');

/** @returns {Found} */
const found = ({ id, kind, name, icon, fam = null, path = '', note = '', hash = '', run = '', arg = '', fig = null, boost = 0, text: words }) => ({
  id, kind, name, icon, fam, path, note, hash, run, arg, fig, boost, text: words });

/** The words of a thing from its entries in js/core/search-words.js, [table, id] each. */
function wordsFrom(entries) {
  const near = [];
  const far = [];
  for (const [table, id] of entries) {
    const w = wordsOf(table, id, LANG);
    near.push(...w.near);
    far.push(...w.far);
  }
  return { near, far };
}

/** The texts a thing is found by: its name, its English name, what people call it, and where it lives. */
function textsOf({ name, label = '', words = [], about = [], help = '' }) {
  const { near, far } = wordsFrom(words);
  return ready({ name, alias: [EN[label] ?? '', ...near], words: about, far, help });
}

// ---- the places ----------------------------------------------------------------------------------------------------------

/** What is said of a place that belongs to an activity the rider switched off, and where its switch is. */
const switchedOff = () => ({ note: t('find.off', { name: t('set.activities') }), hash: rowHash('general', 'activities') });

/** Progress's entry is found by the words of its pages that wait for a first ride or workout, too ("records"). */
function progressWords(stats) {
  const waiting = Object.keys(STAT_WORDS).filter((id) => !stats.some((l) => l.id === id));
  return { words: [[PLACE_WORDS, 'allStats'], ...waiting.map((id) => [PLACE_WORDS, STAT_WORDS[id]])],
    about: waiting.flatMap((id) => [t(`stats.${id}`), EN[`stats.${id}`]]) };
}

function places(ctx, records, minor) {
  const { settings } = ctx;
  const out = [];
  const stats = statLinks(records);
  const adult = (id) => (minor ? [] : [[ADULT_WORDS, id]]);
  for (const f of FEATURES) {
    if (f.id === 'coach' && minor) continue;
    const on = typeof f.shown !== 'function' || f.shown(settings);
    if (f.group === 'friends' && !on) continue;   // 4.12 (D76): not under 16, and no switch brings it
    const place = f.id === 'machines' && on ? machinesPlace(settings) : { icon: f.icon, href: f.href, name: t(f.label) };
    const tab = TAB_PAGES[tabOfFeature(f)] ?? null;
    const root = tab && tab.href === f.href;   // the tab's own page: its name finds it too ("Nutrition": Food)
    const inSettings = f.id !== 'settings' && f.href.startsWith('#/settings');
    const own = f.id === 'history';   // Progress, as its page and its tab call it
    const name = own ? t(tab.label) : place.name;
    const path = own ? '' : tab ? t(tab.label) : inSettings ? t('set.title') : '';
    // one machine: the place is called after it, and its words are the place's ("Bike"); none: the bike's
    const machine = f.id === 'machines' ? (on ? machinesOf(settings) : ['bike']) : [];
    const more = own ? progressWords(stats) : { words: [], about: [] };
    out.push(found({ id: `feature:${f.id}`, kind: 'place', name, icon: place.icon, fam: f.id, path, hash: place.href,
      boost: on ? FEATURE_BOOST : 0, ...(on ? {} : switchedOff()),
      text: textsOf({ name, label: f.label, about: [path, root ? '' : tab?.label ? EN[tab.label] : '', ...more.about],
        words: [[FEATURE_WORDS, f.id], ...adult(f.id), ...more.words,
          ...(machine.length === 1 ? [[MACHINE_WORDS, machine[0]]] : [])] }) }));
    if (root) out.at(-1).text = ready({ ...out.at(-1).text, alias: [...out.at(-1).text.alias, t(f.label), t(tab.label), EN[tab.label]] });
  }
  for (const m of machineList(settings)) {
    const path = join(t(TAB_PAGES.train.label), t('mach.title'));
    out.push(found({ id: `machine:${m.id}`, kind: 'place', name: m.name, icon: m.icon, fam: 'machines', path, hash: m.href, boost: PLACE_BOOST,
      text: textsOf({ name: m.name, label: m.label, words: [[MACHINE_WORDS, m.id]], about: [path] }) }));
  }
  for (const p of PLACES) {
    if (typeof p.shown === 'function' && !p.shown(settings)) continue;
    const path = p.tab ? join(t(TAB_PAGES[p.tab].label), p.on && t(p.on)) : '';
    out.push(found({ id: `place:${p.id}`, kind: 'place', name: t(p.label), icon: p.icon, path, hash: p.href ?? '', run: p.run ?? '',
      boost: PLACE_BOOST, text: textsOf({ name: t(p.label), label: p.label, words: [[PLACE_WORDS, p.id]], about: [path] }) }));
  }
  const known = new Set(FEATURES.map((f) => f.href));
  for (const l of stats) {
    if (known.has(l.href)) continue;
    const path = t(TAB_PAGES.progress.label);
    out.push(found({ id: `stats:${l.id}`, kind: 'place', name: t(l.label), icon: l.icon, path, hash: l.href, boost: PLACE_BOOST,
      text: textsOf({ name: t(l.label), label: l.label, words: [[PLACE_WORDS, STAT_WORDS[l.id] ?? l.id]], about: [path] }) }));
  }
  for (const m of MAKE) {
    if (typeof m.shown === 'function' && !m.shown(settings)) continue;
    const path = join(t(TAB_PAGES.train.label), t(featureById('create').label));
    out.push(found({ id: `make:${m.id}`, kind: 'place', name: t(m.label), icon: m.icon, path, run: m.run,
      text: textsOf({ name: t(m.label), label: m.label, words: [[MAKE_WORDS, m.id]], about: [path] }) }));
  }
  return out;
}

// ---- the settings --------------------------------------------------------------------------------------------------------

/**
 * Every setting of every page of Settings as the rider has it, the pages themselves, and the trackers' own settings.
 * @param {object} ctx app context
 * @param {{ records?: object[]|null, now?: number, inSettings?: boolean }} [opts] records: what is recorded (two rows need
 *   some); inSettings: for Settings' own field, whose paths need not begin with "Settings"
 * @returns {Found[]}
 */
export function settingsIndex(ctx, { records = null, now = Date.now(), inSettings = false } = {}) {
  const minor = isMinor(ctx.settings, now);
  const top = t('set.title');
  const from = inSettings ? '' : top;
  const out = [];
  for (const { key, icon } of HUB_PAGES) {
    const page = t(`set.group.${key}`);
    out.push(found({ id: `page:${key}`, kind: 'setting', name: page, icon, path: from, hash: pageHash(key), boost: 20,
      text: textsOf({ name: page, label: `set.group.${key}`, words: [[SETTINGS_PAGE_WORDS, key]], about: [top, EN['set.title']] }) }));
  }
  for (const { key, icon } of HUB_PAGES) {
    const page = t(`set.group.${key}`);
    for (const id of pageRows(key)) {
      const row = settingRow(id, ctx, records);
      if ((!row.shown && !row.switch) || row.name === page) continue;   // not there for this rider, or the page itself
      const first = row.switch ? settingRow(row.switch, ctx, records).name : '';
      out.push(found({ id: `set:${id}`, kind: 'setting', name: row.name, icon, path: join(from, page), hash: rowHash(key, row.switch ?? id),
        note: first && t('find.needs', { name: first }),
        text: textsOf({ name: row.name, label: row.label, words: [[SETTING_WORDS, id]], help: row.help,
          about: [top, EN['set.title'], page, EN[`set.group.${key}`]] }) }));
    }
  }
  for (const s of TRACKER_SETTINGS) {
    if (s.adult && minor) continue;
    const f = featureById(s.of);
    const tab = TAB_PAGES[tabOfFeature(f)];
    const path = tab ? join(t(tab.label), t(f.label)) : from;   // 4.11: the plan is a page of Settings
    out.push(found({ id: `set:${s.id}`, kind: 'setting', name: t(s.label), icon: s.icon, fam: s.of, path, hash: s.href,
      text: textsOf({ name: t(s.label), label: s.label, words: [[TRACKER_WORDS, s.id], ...(minor ? [] : [[ADULT_WORDS, s.id]])],
        about: [top, EN['set.title'], path, EN[f.label]] }) }));
  }
  return out;
}

// ---- the exercises and the workouts --------------------------------------------------------------------------------------

/** What an exercise is and trains, in a few words ("Yours · Legs · Glutes · Dumbbells"). */
function exerciseLine(x) {
  const tags = exerciseTags(x);
  const areas = tags.filter((k) => k.startsWith('exc.area.')).slice(0, 2);
  const equip = tags.filter((k) => k.startsWith('equip.')).slice(0, 1);
  const style = styleOf(x) === 'strength' || (styleOf(x) === 'stretch' && areas.includes('exc.area.mobility')) ? [] : [`exc.style.${styleOf(x)}`];
  return [...(x.id.startsWith('cx-') ? ['myex.tag'] : []), ...style, ...areas, ...equip].map((k) => t(k)).join(' · ');
}

function exercises(ctx) {
  const own = ownExerciseList(ctx.library?.get?.());
  return [...own, ...CATALOGUE].map((x) => {   // of equals the rider's own first
    const name = text(exerciseName(x.id, { exercises: own }));
    return found({ id: `ex:${x.id}`, kind: 'exercise', name, icon: 'dumbbell', path: exerciseLine(x), run: 'exercise', arg: x.id,
      fig: figureOf(x), boost: activityOn(ctx.settings, styleOf(x)) ? 0 : OFF_BOOST,
      text: { ...exerciseWords(x), name: ready({ name }).name } });
  });
}

/** The rider's own workouts, sessions, plans and challenges, then the ready-made ones, of the activities they use. */
function workouts(ctx) {
  const { settings } = ctx;
  const lib = ctx.library?.get?.() ?? {};
  const train = t(TAB_PAGES.train.label);
  const out = [];
  const add = (id, name, icon, where, way, { fam = null, label = '' } = {}) => {
    if (!name) return;
    const path = join(train, where);
    out.push(found({ id, kind: 'workout', name, icon, fam, path, ...way, text: textsOf({ name, label, about: [path, t('wt.mine')] }) }));
  };
  for (const c of list(lib.combos)) add(`combo:${c.id}`, c.name, 'route', t('combo.sec'), { hash: `#/combo/${encodeURIComponent(c.id)}` });
  for (const p of list(lib.plans)) add(`plan:${p.id}`, p.name, 'calendar', t('today.feat.plans'), { hash: `#/myplan/${encodeURIComponent(p.id)}` });
  for (const c of list(lib.challenges)) {
    if (c?.def) add(`challenge:${c.def.id}`, c.def.n, 'trophy', t('today.feat.challenges'), { hash: `#/challenge/${encodeURIComponent(c.def.id)}` });
  }
  for (const s of readySessions({ bikeOn: bike(settings) })) add(`session:${s.id}`, t(s.name), 'route', t('combo.sec'), { run: 'readySessions' }, { label: s.name });
  for (const w of [...list(lib.workouts), ...STRENGTH_LIBRARY]) {
    const style = styleOfWorkout(w);
    const f = featureById(style);
    if (!f || !activityOn(settings, style)) continue;
    const name = strengthRow(w)?.name;
    add(`workout:${w.id}`, text(name), f.icon, t(f.label), { hash: `#/workout/${encodeURIComponent(w.id)}` },
      { fam: f.id, label: name?.key ?? '' });
  }
  if (bike(settings)) {
    for (const w of [...list(settings?.training?.custom), ...bikeLibraryOf(t)]) {
      const row = bikeRow(w);
      if (row) add(`bikeworkout:${w.id}`, row.name, 'workout', t('wt.lib.bike'), { run: 'bikeWorkout', arg: w.id }, { fam: 'machines' });
    }
  }
  if (activityOn(settings, 'outdoor')) {
    for (const w of outdoorWorkoutList(lib)) {
      add(`outdoor:${w.id}`, outdoorWorkoutName(w), 'route', t('train.kind.outdoor'), { hash: `#/outdoor?w=${encodeURIComponent(w.id)}` },
        { fam: 'outdoor', label: w.source === 'library' ? w.name : '' });
    }
  }
  for (const p of listedPlans(bike(settings))) {
    add(`rideplan:${p.id}`, planName(p.id), 'calendar', t('wt.plans.title'), { run: 'trainingPlan', arg: p.id }, { label: p.own ? '' : `plan.${p.id}.name` });
  }
  return out;
}

/**
 * Everything the rider can find, in the order of equals: places, exercises, settings, workouts. What two lists name is
 * here once (Settings › Account is a place of feature-map.js).
 * @param {object} ctx app context
 * @param {{ records?: object[]|null, now?: number }} [opts] records: what is recorded, null while it is not read yet
 * @returns {Found[]}
 */
export function searchIndex(ctx, { records = null, now = Date.now() } = {}) {
  const pages = places(ctx, records, isMinor(ctx.settings, now));
  const taken = new Set(pages.filter((x) => x.hash && !x.note).map((x) => x.hash));
  return [...pages, ...exercises(ctx), ...settingsIndex(ctx, { records, now }).filter((x) => !taken.has(x.hash)), ...workouts(ctx)];
}

/**
 * What a typed text finds, in groups, the one with the best result first.
 * @param {string} query as typed @param {readonly Found[]} index
 * @returns {{ total: number, groups: { kind: string, items: Found[] }[] }} best first in each group
 */
export function findIn(query, index) {
  const hits = search(query, index);
  const groups = FOUND_KINDS.map((kind) => {
    const of = hits.filter((x) => x.item.kind === kind);
    return { kind, best: of[0]?.score ?? 0, items: of.map((x) => x.item) };
  }).filter((g) => g.items.length);
  groups.sort((a, b) => b.best - a.best || FOUND_KINDS.indexOf(a.kind) - FOUND_KINDS.indexOf(b.kind));
  return { total: hits.length, groups: groups.map(({ kind, items }) => ({ kind, items })) };
}
