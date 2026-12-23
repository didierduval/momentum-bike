// The Workouts tab, the workout page, the exercise sheet and what's new (2.0 H9; UX_SPEC §5.13–5.14, §9.21, §9.27,
// PLAN §4.2–4.5, §4.10, ARCHITECTURE §10 D39): the pure model of js/ui/workouts-model.js (rows and their meta, the
// catalogue's chips, filters and search through exercises.searchExercises, the usual dose with one default rest and
// equal range ends as one number, the workout page from estimateSec / workoutTotals / itemTarget, "last done" and an
// exercise's records), the chips of "What do you have at home?" written through ctx.library.update (the real
// createLibraryStore of js/app.js, readonly and too-big refusals), the once-per-release what's-new card, the views'
// route helpers, and the copy: every key the H9 modules use exists, and UX §9.21 / §9.27 list the H9 block word for
// word, both ways. Run: node --test tests/workouts-ui.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, t } from '../js/ui/strings.js';
import { AREAS, CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { estimateMinutes, estimateSec, workoutTotals } from '../js/core/strength.js';
import { library as bikeLibrary } from '../js/core/workouts.js';
import { validateEquipment, validateLibrary } from '../js/core/library.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import * as M from '../js/ui/workouts-model.js';
import {
  KIT_CHIPS, WHATS_NEW_RELEASE, applyKit, dismissKitToast, kitCard, kitDue, kitPressed, markWhatsNewSeen, mountWhatsNew,
  openKitSheet, readUiMemory, saveKit, toggleKit, whatsNewDue, writeUiMemory,
} from '../js/ui/whats-new.js';
import workoutsView, { SECTIONS, workoutsHash, workoutsRoute } from '../js/ui/views/workouts.js';
import createView from '../js/ui/views/create.js';   // 3.5 (D50) the Create tab
import workoutView, { findWorkout } from '../js/ui/views/workout.js';
import { dotParts } from '../js/ui/exercise-sheet.js';
import { createLibraryStore, parentHash, parseRoute, tabTap } from '../js/app.js';
import { fmtLoad } from '../js/core/format.js';
import { lastSets } from '../js/train/strength-records.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const nameOf = (x) => t(`ex.${x.id}.name`);
// 2.1 (S0): the counts, chips and rows below describe 2.0's content — its 20 exercises and 4 workouts — so the 16
// exercises and 6 workouts 2.1 adds (F1) leave them as they are; 2.1's content is tested by the 2.1 packages.
const CATALOGUE_2_0 = CATALOGUE.filter((x) => x.since === '2.0');
const LIBRARY_2_0 = STRENGTH_LIBRARY.filter((w) => ['st-7min', 'st-full-body', 'st-core-10', 'st-band-upper']
  .includes(w.id));
const NOW = new Date(2026, 10, 27, 18, 0, 0).getTime();   // Friday 27 Nov 2026, 18:00 local
const DAY = 86_400_000;

/** A fake localStorage. */
function memoryStorage(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    data,
  };
}

/** A tiny element tree standing in for the DOM (ctx.dom.h / icon): enough for the cards' logic. */
function fakeDom() {
  const make = (tag, props, children) => {
    const el = {
      tag, props: props ?? {}, children: [], attrs: {}, listeners: {}, removed: false,
      dataset: { ...(props?.dataset ?? {}) }, disabled: props?.disabled === true,
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      replaceChildren(...kids) {
        this.children = [];
        kids.forEach(add);
      },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
      remove() { this.removed = true; },
      click() {
        if (this.disabled) return undefined;
        const outs = [this.props.onClick?.({ currentTarget: this }), ...(this.listeners.click ?? []).map((fn) => fn())];
        return Promise.all(outs);
      },
    };
    for (const [k, v] of Object.entries(props ?? {})) if (!/^on[A-Z]|^dataset$|^class$/.test(k)) el.attrs[k] = String(v);
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.children.push(c);
    };
    children.forEach(add);
    return el;
  };
  const h = (tag, props, ...children) => (props && typeof props === 'object' && !Array.isArray(props) && !props.tag
    ? make(tag, props, children) : make(tag, null, [props, ...children]));
  const all = (el) => (el && typeof el === 'object' ? [el, ...(el.children ?? []).flatMap(all)] : []);
  const textOf = (el) => (typeof el === 'string' ? el : (el?.children ?? []).map(textOf).join(''));
  return { h, icon: (name) => make('svg', { class: 'ic', icon: name }, []), all, textOf };
}

/** A strength record (the shape of PLAN §3.1, what the model reads). */
function strengthRecord(id, at, sets, { workoutId = 'st-core-10', source = 'timer' } = {}) {
  return { id, kind: 'strength', schema: 3, startedAt: at, source,
    strength: { v: 1, workout: { id: workoutId }, sets }, summary: {} };
}

// ---- the catalogue: chips, filters, search ---------------------------------------------------------------------------

test('the area chips run in the UX order (Legs · Glutes · Core · …), a permutation of AREAS; only areas and kinds in use show', () => {
  // 2.12: the knees, ankles, hips and neck beside their neighbours
  assert.deepEqual(M.AREA_ORDER, ['legs', 'knees', 'ankles', 'hips', 'glutes', 'core', 'chest', 'back', 'shoulders',
    'neck', 'arms', 'full', 'cardio', 'mobility']);
  assert.deepEqual([...M.AREA_ORDER].sort(), [...AREAS].sort());
  assert.deepEqual(M.AREA_ORDER.map((a) => t(`exc.area.${a}`)),
    ['Legs', 'Knees', 'Ankles', 'Hips', 'Glutes', 'Core', 'Chest', 'Back', 'Shoulders', 'Neck', 'Arms', 'Full body',
      'Cardio', 'Stretch']);
  assert.deepEqual(M.catalogueKinds(CATALOGUE_2_0), ['none', 'band'], '2.0: body weight and bands');
  assert.deepEqual(M.catalogueAreas(CATALOGUE_2_0), ['legs', 'glutes', 'core', 'chest', 'back', 'shoulders', 'arms', 'full',
    'cardio'], 'no stretch in 2.0, so no Stretch chip');
  assert.deepEqual(M.catalogueKinds([{ id: 'a', equip: 'dumbbell', equipAlt: ['kettlebell'] }]), ['dumbbell', 'kettlebell']);
  assert.deepEqual(M.catalogueKinds(null), []);
});

test('tiles: the 20 sorted by name, "Body weight · 3 × 12", each side tagged; chips OR within a row, rows AND', () => {
  const all = M.exerciseTiles(CATALOGUE_2_0, { nameOf });
  assert.equal(all.length, 20);
  const names = all.map((x) => x.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  const squat = all.find((x) => x.id === 'bodyweight-squat');
  assert.equal(text(squat.meta), 'Body weight · 3 × 12');
  assert.equal(squat.fig, 'bodyweight-squat');
  assert.equal(text(all.find((x) => x.id === 'plank').meta), 'Body weight · 3 × 0:30');
  assert.equal(text(all.find((x) => x.id === 'banded-row').meta), 'Band · 3 × 12');
  assert.deepEqual(all.filter((x) => x.perSide).map((x) => x.id).sort(),
    CATALOGUE_2_0.filter((x) => x.perSide).map((x) => x.id).sort());
  assert.ok(all.every((x) => x.own === false));
  // equipment OR: band only, then band or body weight
  const band = M.exerciseTiles(CATALOGUE_2_0, { nameOf, equip: ['band'] });
  assert.deepEqual(band.map((x) => x.id).sort(),
    CATALOGUE_2_0.filter((x) => x.equip === 'band').map((x) => x.id).sort());
  assert.equal(M.exerciseTiles(CATALOGUE_2_0, { nameOf, equip: ['band', 'none'] }).length, 20);
  // areas OR, and AND with the equipment row
  const coreOrBack = M.exerciseTiles(CATALOGUE_2_0, { nameOf, areas: ['core', 'back'] }).map((x) => x.id);
  assert.deepEqual(coreOrBack.sort(), CATALOGUE_2_0.filter((x) => x.area.some((a) => a === 'core' || a === 'back'))
    .map((x) => x.id).sort());
  const bandBack = M.exerciseTiles(CATALOGUE_2_0, { nameOf, equip: ['band'], areas: ['back'] }).map((x) => x.id).sort();
  assert.deepEqual(bandBack, ['band-pull-apart', 'banded-row']);
  assert.deepEqual(M.exerciseTiles(CATALOGUE_2_0, { nameOf, equip: ['dumbbell'] }), [], 'no match: an empty list');
  assert.deepEqual(M.exerciseTiles(null), []);
});

test('search: case- and accent-blind, every word, in the UI language, through exercises.searchExercises (one matcher)', () => {
  const find = (query, opts = {}) => M.exerciseTiles(CATALOGUE_2_0, { nameOf, query, ...opts }).map((x) => x.name);
  assert.deepEqual(find('PÚSH ÛP'), ['Push-up', 'Knee push-up'], '4.6 (D69): the best first');
  assert.deepEqual(find('pushup'), ['Push-up', 'Knee push-up']);
  assert.deepEqual(find('band press'), ['Band chest press', 'Band overhead press']);
  assert.deepEqual(find('plank'), ['Plank', 'Side plank']);
  assert.deepEqual(find('nothing like it'), []);
  assert.deepEqual(find('plank', { areas: ['legs'] }), [], 'the search works on the filtered list');
  // the module uses the catalogue's matcher and no folding of its own for matching
  const src = read('js/ui/workouts-model.js');
  assert.match(src, /import \{[^}]*\bsearchExercises\b[^}]*\} from '\.\.\/core\/exercises\.js';/);
  assert.match(src, /searchExercises\(String\(query \?\? ''\), \{ exercises: filtered, nameOf, locale, wordsOf \}\)/);
  assert.equal((src.match(/foldText\(/g) ?? []).length, 1, 'foldText is only defined (kept for the S0 interface), never used to match');
});

// ---- the exercise sheet ----------------------------------------------------------------------------------------------

test('USUAL: the default sets × the usual range (one number for equal ends), each side, and the single default rest', () => {
  const usual = (id) => text(M.usualDose(exerciseById(id)));
  assert.equal(usual('push-up'), '3 × 6–12 reps · rest 1:00');
  assert.equal(usual('dead-bug'), '3 × 8 reps each side · rest 0:45', 'range [8, 8] prints one number');
  assert.equal(usual('bird-dog'), '3 × 8 reps each side · rest 0:45');
  assert.equal(usual('reverse-lunge'), '3 × 8–10 reps each side · rest 1:00');
  assert.equal(usual('plank'), '3 × 0:20–0:45 · rest 0:30');
  assert.equal(usual('side-plank'), '2 × 0:20–0:30 each side · rest 0:30');
  assert.equal(usual('high-knees'), '4 × 0:20–0:30 · rest 0:30');
  for (const x of CATALOGUE) {
    const line = usual(x.id);
    assert.match(line, /^\d+ × /, x.id);
    assert.match(line, / · rest \d+:\d\d$/, `${x.id}: one rest, never a range`);
    assert.doesNotMatch(line, /\b(\d+)–\1\b/, `${x.id}: equal ends print once`);
    if (x.perSide) assert.match(line, / each side · /, x.id);
  }
  // an own exercise without a range (2.1): its own reps, one rep spoken right
  assert.equal(text(M.usualDose({ id: 'cx-a', mode: 'reps', dose: { sets: 1, reps: 1, restSec: 0 } })), '1 × 1 rep');
});

test('the sheet\'s tags, its easier and harder exercises (only those the catalogue holds) and its records', () => {
  assert.deepEqual(M.exerciseTags(exerciseById('push-up')).map((k) => t(k)), ['Body weight', 'Mat', 'Chest', 'Arms']);
  assert.deepEqual(M.exerciseTags(exerciseById('banded-row')).map((k) => t(k)), ['Band', 'Door anchor', 'Back']);
  assert.deepEqual(M.exerciseTags(exerciseById('side-plank')).map((k) => t(k)), ['Body weight', 'Mat', 'Core', 'Each side']);
  assert.deepEqual(M.variants(exerciseById('push-up')),
    [{ which: 'easier', id: 'knee-push-up' }, { which: 'harder', id: 'pike-push-up' }], '2.8.0 brings the pike push-up');
  assert.deepEqual(M.variants(exerciseById('band-triceps-extension')),
    [{ which: 'easier', id: 'bench-dip' }, { which: 'harder', id: 'dumbbell-overhead-tricep-extension' }],
    '2.8.1 brings the overhead dumbbell extension');
  assert.deepEqual(M.variants(exerciseById('plank')),
    [{ which: 'easier', id: 'dead-bug' }, { which: 'harder', id: 'mountain-climber' }]);
  assert.deepEqual(M.variants(exerciseById('wall-sit')), []);
  assert.equal(t('exc.easier', { name: t('ex.knee-push-up.name') }), 'Easier · Knee push-up');
  assert.equal(t('exc.safety'), 'Start light. Stop if anything hurts.');
});

test('exerciseRecords: best set, longest hold, heaviest — never demo records, skipped or away sets; last time as the player', () => {
  const set = (ex, extra) => ({ ex, status: 'done', away: false, mode: 'reps', target: {}, ...extra });
  const records = [
    strengthRecord('s1', NOW - 3 * DAY, [set('push-up', { reps: 12 }), set('push-up', { reps: 14 }),
      set('plank', { mode: 'time', sec: 45 })]),
    strengthRecord('s2', NOW - DAY, [set('push-up', { reps: 10 }), set('push-up', { reps: 9 }),
      set('push-up', { reps: 30, status: 'skipped' }), set('push-up', { reps: 40, away: true }),
      set('plank', { mode: 'time', sec: 30 }), set('plank', { mode: 'time', sec: 60, away: true })]),
    strengthRecord('s3', NOW - 2 * DAY, [set('push-up', { reps: 50 })], { source: 'sim' }),   // demo: never
    { id: 'r1', startedAt: NOW - 4 * DAY, summary: {} },                                     // a ride
    strengthRecord('s4', NOW - 5 * DAY, [set('band-bicep-curl', { reps: 12, kg: 8, target: { pair: true } })]),
  ];
  const push = M.exerciseRecords(records, 'push-up');
  assert.deepEqual(push.best, { reps: 14, at: NOW - 3 * DAY }, 'the away 40 and the skipped 30 are never a record');
  assert.equal(push.hold, null);
  assert.equal(push.heaviest, null);
  // the last time: the newest workout's done sets, as the player's "Last time" (lastSets) lists them — an away set
  // is a logged set (the rider could fix or skip it on the waiting screen), only never a record
  assert.deepEqual(push.last, { at: NOW - DAY, mode: 'reps', values: [10, 9, 40] });
  assert.equal(text(M.lastValue(push.last)), '10 · 9 · 40 reps');
  const plank = M.exerciseRecords(records, 'plank');
  assert.deepEqual(plank.hold, { sec: 45, at: NOW - 3 * DAY }, 'the away 1:00 is not the longest hold');
  assert.equal(M.lastValue(plank.last), '0:30 · 1:00');
  const curl = M.exerciseRecords(records, 'band-bicep-curl');
  assert.deepEqual(curl.heaviest, { kg: 8, pair: true, at: NOW - 5 * DAY });
  assert.equal(text(M.lastValue(curl.last)), '12 reps', 'one set: "12 reps"');
  assert.equal(M.exerciseRecords(records, 'crunch'), null, 'never done: no records section');
  assert.equal(M.exerciseRecords(null, 'push-up'), null);
  // only away sets: no record, but the exercise was done — its last time shows
  const awayOnly = M.exerciseRecords([strengthRecord('s5', NOW - DAY, [set('crunch', { reps: 15, away: true })])],
    'crunch');
  assert.deepEqual(awayOnly, { best: null, hold: null, heaviest: null,
    last: { at: NOW - DAY, mode: 'reps', values: [15] } });
});

test('exerciseRecords reads sets as strength-records.js does: lastSets() for the last time, pairOf() for a pair, no weight = none', () => {
  const set = (ex, extra) => ({ ex, block: 0, status: 'done', away: false, mode: 'reps', target: {}, ...extra });
  const workout = { id: 'sw-db', blocks: [{ kind: 'main', items: [{ ex: 'band-bicep-curl', mode: 'reps', reps: 10,
    load: { kg: 6, pair: true } }] }] };
  const curl = (extra) => set('band-bicep-curl', { reps: 10, ...extra });
  const records = [
    // the newest: the rider logged the curls without a weight ("what you did"): none lifted, whatever the target said
    strengthRecord('s9', NOW - DAY, [curl({ kg: null, target: { reps: 10, kg: 12 } })]),
    // older: a pair of 6 kg dumbbells known only from the workout's item (no pair on the set or its target)
    { ...strengthRecord('s8', NOW - 2 * DAY, []),
      strength: { v: 1, workout, sets: [curl({ kg: 6, target: { reps: 10, kg: 6 } })] } },
  ];
  const rec = M.exerciseRecords(records, 'band-bicep-curl');
  assert.deepEqual(rec.heaviest, { kg: 6, pair: true, at: NOW - 2 * DAY },
    'not the 12 kg target of a set logged without weight');
  assert.equal(fmtLoad(rec.heaviest.kg, 'metric', { pair: rec.heaviest.pair }), '2 × 6 kg');
  // one reader of "last time": the sheet says what the player says
  const all = [...records, strengthRecord('s7', NOW - 3 * DAY, [set('push-up', { reps: 12 }),
    set('push-up', { reps: 11, away: true }), set('plank', { mode: 'time', sec: 40 })])];
  for (const id of ['band-bicep-curl', 'push-up', 'plank']) {
    const want = lastSets(all, [id])[id];
    const got = M.exerciseRecords(all, id).last;
    assert.equal(got.at, want[0].at, id);
    assert.deepEqual(got.values, want.map((s) => (s.mode === 'time' ? s.sec : s.reps)), id);
  }
});

test('days in words: today, yesterday, else "Tue 24 Nov" (DATE_LOCALE); another year adds it', () => {
  assert.equal(text(M.dayValue(NOW - 3600_000, NOW)), 'today');
  assert.equal(text(M.dayValue(NOW - DAY, NOW)), 'yesterday');
  assert.equal(M.dayValue(new Date(2026, 10, 24, 21, 40).getTime(), NOW), 'Tue 24 Nov');
  // another year: the whole Intl format of DATE_LOCALE with the year (never assembled from parts)
  const old = new Date(2025, 10, 24, 21, 40);
  assert.equal(M.dayValue(old.getTime(), NOW), new Intl.DateTimeFormat('en-GB',
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(old));
  assert.match(M.dayValue(old.getTime(), NOW), /2025/);
  assert.equal(M.dayValue(null, NOW), null);
});

// ---- rows and the tab's sections -------------------------------------------------------------------------------------

test('strength rows: the estimate (estimateMinutes of estimateSec), "N exercises" (workoutTotals) and two equipment words', () => {
  const want = {
    'st-7min': '8 min · 12 exercises · chair, wall',
    'st-full-body': '16 min · 6 exercises · mat',
    'st-core-10': '10 min · 5 exercises · mat',
    'st-band-upper': '23 min · 6 exercises · band, door anchor',
  };
  for (const w of LIBRARY_2_0) {
    const r = M.strengthRow(w, { defaults: DEFAULT_SETTINGS.strength });
    assert.equal(text(r.meta), want[w.id], w.id);
    assert.equal(r.minutes, estimateMinutes(estimateSec(w, { defaults: DEFAULT_SETTINGS.strength })), w.id);
    assert.equal(r.exercises, workoutTotals(w).exercises, w.id);
    assert.equal(r.sets, workoutTotals(w).sets, w.id);
    assert.equal(text(r.name), t(`sw.${w.id}.name`));
    assert.ok(r.figs.length > 0 && r.figs.every((f) => typeof f === 'string'), `${w.id}: figures for the thumbnail`);
  }
  // the get-ready setting counts in the estimate (Off shortens it), a body-weight workout says so
  const own = { id: 'sw-a', name: 'Squats', blocks: [{ kind: 'main', items: [{ ex: 'bodyweight-squat', mode: 'reps',
    reps: 10, sets: 1 }] }] };
  assert.equal(text(M.strengthRow(own, { defaults: { prepSec: 0 } }).meta), 'Under 1 min · 1 exercise · body weight');
  assert.equal(M.strengthRow({ id: 'bad' }), null);
});

test('times and words: under 1 min, minutes, hours; one, two or more words joined', () => {
  assert.equal(text(M.timeValue(30)), 'Under 1 min');
  assert.equal(text(M.timeValue(60)), '1 min');
  assert.equal(text(M.timeValue(508)), '8 min');
  assert.equal(text(M.timeValue(3600)), '1 h');
  assert.equal(text(M.timeValue(3720)), '1 h 2 min');
  assert.equal(text(M.timeValue(7260)), '2 h 1 min');
  assert.equal(M.wordsValue([]), null);
  assert.equal(text(M.wordsValue(['equip.short.band'])), 'band');
  assert.equal(text(M.wordsValue(['equip.short.band', 'equip.short.door'])), 'band, door anchor');
  assert.equal(text(M.wordsValue(['equip.short.band', 'equip.short.door', 'equip.short.mat'])), 'band, door anchor, mat');
});

test('bike rows: "32 min · bike · knob 6–12" against the usual level; one number when it never changes', () => {
  const lib = bikeLibrary(t).filter(Boolean);
  assert.equal(lib.length, 11);
  const knob = M.usualKnob({ bike: { level: 8, levels: 16 } });
  assert.deepEqual(knob, { base: 8, levels: 16 });
  for (const w of lib) assert.match(text(M.bikeRow(w, knob).meta), /^\d+ min · bike( · knob \d+(–\d+)?)?$/, w.id);
  assert.equal(text(M.bikeRow(lib[0], knob).meta), '15 min · bike · knob 5–6');
  const flat = { id: 'my-a', name: 'Flat', steps: [{ kind: 'work', sec: 600, level: 7, offset: null, cadence: null }] };
  assert.equal(text(M.bikeRow(flat, knob).meta), '10 min · bike · knob 7');
  assert.equal(M.bikeRow({ id: 'x', steps: [] }), null);
  assert.deepEqual(M.usualKnob(null), { base: 8, levels: 16 });
});

test('the tab\'s sections: My workouts (hidden while empty; five shown, all counted), Library, Exercises, Plans', () => {
  const lib = bikeLibrary(t).filter(Boolean);
  const empty = M.workoutsModel({ settings: DEFAULT_SETTINGS, library: null, bikeLibrary: lib,
    strengthLibrary: LIBRARY_2_0, exercises: CATALOGUE_2_0 });
  assert.deepEqual(empty.sections.map((s) => s.id), ['library', 'exercises', 'plans']);
  const library = empty.sections.find((s) => s.id === 'library');
  assert.deepEqual(library.rows.map((r) => r.id), LIBRARY_2_0.map((w) => w.id));
  assert.equal(M.workoutsModel({ bikeLibrary: lib }).sections.find((s) => s.id === 'library').rows.length,
    STRENGTH_LIBRARY.length, 'by default every library workout');
  assert.equal(library.bikeCount, 11);
  const ex = empty.sections.find((s) => s.id === 'exercises');
  assert.equal(ex.count, 20);
  assert.deepEqual(ex.kinds.map((k) => t(k)), ['Body weight', 'bands']);
  assert.equal(empty.sections.find((s) => s.id === 'plans').following, false);
  const custom = Array.from({ length: 7 }, (_, i) => ({ id: `my-${i}`, name: `Mine ${i}`,
    steps: [{ kind: 'work', sec: 300, level: null, offset: 0, cadence: null }] }));
  const mine = M.workoutsModel({ settings: { ...DEFAULT_SETTINGS, training: { ...DEFAULT_SETTINGS.training, custom,
    plan: { id: 'habit' } } }, library: null, bikeLibrary: lib });
  const s = mine.sections[0];
  assert.equal(s.id, 'mine');
  assert.equal(s.rows.length, M.MINE_SHOWN);
  assert.equal(s.total, 7);
  assert.deepEqual(s.rows.map((r) => r.id), custom.slice(0, 5).map((w) => w.id), 'the stored order (D21)');
  assert.equal(mine.sections.find((x) => x.id === 'plans').following, true);
  assert.equal(t('wt.seeAll', { n: 7 }), 'See all (7)');
});

test('the Library\'s equipment chips (All · Body weight · Band) and their rows', () => {
  const rows = LIBRARY_2_0.map((w) => M.strengthRow(w));
  assert.deepEqual(M.libraryChips(rows), ['all', 'none', 'band']);
  assert.deepEqual(M.filterByKind(rows, 'all').map((r) => r.id), rows.map((r) => r.id));
  assert.deepEqual(M.filterByKind(rows, 'band').map((r) => r.id), ['st-band-upper']);
  assert.deepEqual(M.filterByKind(rows, 'none').map((r) => r.id), ['st-7min', 'st-full-body', 'st-core-10']);
  assert.deepEqual(M.libraryChips([]), ['all']);
});

// ---- the workout page --------------------------------------------------------------------------------------------------

test('the workout page: "About 8 min · 12 exercises · 13 sets", tags, blocks, item doses from itemTarget()', () => {
  const page = (id, opts = {}) => M.workoutPage(strengthWorkoutById(id), { defaults: DEFAULT_SETTINGS.strength, ...opts });
  const seven = page('st-7min');
  assert.equal(text(seven.head), 'About 8 min · 12 exercises · 13 sets');
  assert.equal(seven.minutes, estimateMinutes(estimateSec(strengthWorkoutById('st-7min'), { defaults: DEFAULT_SETTINGS.strength })));
  assert.deepEqual(seven.tags.map((k) => t(k)), ['Chair', 'Wall', 'Mat']);
  assert.equal(seven.intensity, 'hard');
  assert.equal(text(seven.note), t('sw.st-7min.note'));
  assert.equal(seven.needs, null, 'nothing said about equipment yet: no "needs" line');
  assert.equal(seven.blocks.length, 1);
  assert.equal(text(seven.blocks[0].line), 'Circuit · 1 round');
  assert.equal(text(seven.blocks[0].rest), '0:10 rest between exercises');
  assert.deepEqual(seven.blocks[0].items.map((it) => text(it.dose)).slice(-2), ['0:30', '0:15 each side']);
  const full = page('st-full-body');
  assert.equal(text(full.head), 'About 16 min · 6 exercises · 21 sets');
  assert.equal(text(full.blocks[0].line), 'Circuit · 3 rounds · rest 1:00 between rounds');
  assert.deepEqual(full.blocks[0].items.map((it) => `${text(it.name)}: ${text(it.dose)}`), ['Bodyweight squat: 12 reps',
    'Push-up: 10 reps', 'Reverse lunge: 8 reps each side', 'Glute bridge: 12 reps', 'Plank: 0:30', 'Mountain climber: 0:30']);
  const band = page('st-band-upper');
  assert.equal(text(band.blocks[0].line), 'Sets');
  assert.equal(band.blocks[0].rest, null);
  assert.deepEqual(band.blocks[0].items.map((it) => text(it.dose)), ['3 × 15 reps · Light band · rest 0:45',
    '3 × 12 reps · Medium band · rest 1:00', '3 × 12 reps · Medium band · rest 1:00', '3 × 10 reps · Light band · rest 1:00',
    '2 × 12 reps · Light band · rest 0:45', '2 × 0:30 · rest 0:30']);
  // the rider's own band, by colour and level (My equipment, 2.1)
  const mine = page('st-band-upper', { equipment: validateEquipment({ bands: [{ id: 'b1', level: 3, colour: 'red' }] }) });
  assert.equal(text(mine.blocks[0].items[1].dose), '3 × 12 reps · Red · Medium · rest 1:00');
  // the get-ready setting moves the estimate
  assert.equal(page('st-core-10', { defaults: { prepSec: 0 } }).sec, estimateSec(strengthWorkoutById('st-core-10'),
    { defaults: { prepSec: 0 } }));
  assert.equal(M.workoutPage({ id: 'nope' }), null);
});

test('the workout page: loads through fmtLoad (kg, lb, pairs), warm-up and cool-down lines, per-item rests', () => {
  const w = { id: 'sw-own', name: 'Own', source: 'custom', blocks: [
    { kind: 'warmup', format: 'circuit', rounds: 1, items: [{ ex: 'jumping-jack', mode: 'time', sec: 60, restSec: 10 },
      { ex: 'bodyweight-squat', mode: 'reps', reps: 10, restSec: 10 }] },
    { kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 90, items: [
      { ex: 'band-bicep-curl', mode: 'reps', reps: 12, restSec: 20, load: { kg: 8, pair: true } },
      { ex: 'push-up', mode: 'reps', reps: 10, restSec: 30 }, { ex: 'plank', mode: 'time', sec: 30, restSec: 15 }] },
    { kind: 'cooldown', format: 'circuit', rounds: 1, items: [{ ex: 'glute-bridge', mode: 'reps', reps: 10 }] },
  ] };
  const p = M.workoutPage(w);
  assert.equal(text(p.name), 'Own');
  assert.equal(p.note, null);
  // the warm-up's own estimate: 1:00 + 0:10 + 10 squats × 3 s = 100 s → about 2 min; the cool-down's 30 s → 1 min
  assert.equal(text(p.blocks[0].line), 'Warm-up · about 2 min');
  assert.equal(text(p.blocks[2].line), 'Cool-down · about 1 min');
  assert.equal(text(p.blocks[1].line), 'Circuit · 2 rounds · rest 1:30 between rounds');
  assert.equal(p.blocks[1].rest, null, 'different rests: each item says its own');
  assert.deepEqual(p.blocks[1].items.map((it) => text(it.dose)), ['12 reps · 2 × 8 kg · rest 0:20', '10 reps · rest 0:30',
    '0:30']);
  const lb = M.workoutPage(w, { units: 'imperial' });
  assert.equal(text(lb.blocks[1].items[0].dose), '12 reps · 2 × 17.6 lb · rest 0:20');
});

test('what My equipment lacks: said once the rider has answered, kinds and the chair or door anchor, never a block', () => {
  const page = (id, equipment) => M.workoutPage(strengthWorkoutById(id), { equipment: validateEquipment(equipment) });
  assert.equal(page('st-band-upper', {}).needs, null);
  assert.equal(text(page('st-band-upper', { kinds: ['none'] }).needs),
    'Needs band, door anchor: not in My equipment yet. You can still start it.');
  assert.equal(text(page('st-band-upper', { kinds: ['band'] }).needs),
    'Needs door anchor: not in My equipment yet. You can still start it.');
  assert.equal(page('st-band-upper', { kinds: ['band'], props: ['door'] }).needs, null);
  assert.equal(page('st-full-body', { kinds: ['none'] }).needs, null, 'a mat is never "needed"');
  assert.equal(text(page('st-7min', { kinds: ['band'], props: ['mat'] }).needs),
    'Needs chair: not in My equipment yet. You can still start it.');
});

test('lastDone: the newest counted strength record that ran the workout (not demo, not another workout, not a ride)', () => {
  const records = [
    strengthRecord('s1', NOW - 5 * DAY, []),
    strengthRecord('s2', NOW - 2 * DAY, []),
    strengthRecord('s3', NOW - DAY, [], { source: 'sim' }),
    strengthRecord('s4', NOW - 3600_000, [], { workoutId: 'st-7min' }),
    { id: 'r1', startedAt: NOW, goal: { type: 'workout', workout: { id: 'st-core-10' } } },
  ];
  assert.equal(M.lastDone(records, 'st-core-10'), NOW - 2 * DAY);
  assert.equal(M.lastDone(records, 'st-7min'), NOW - 3600_000);
  assert.equal(M.lastDone(records, 'st-band-upper'), null);
  assert.equal(M.lastDone(null, 'st-7min'), null);
  assert.equal(t('wp.lastDone', { day: M.dayValue(NOW - 2 * DAY, NOW), clock: '21:40' }), 'Last done Wed 25 Nov · 21:40');
});

// ---- "What do you have at home?" ---------------------------------------------------------------------------------------

test('the chips: Mat · Chair · Bands · Mini-band · Dumbbells · Kettlebell · Door anchor · Nothing (PLAN §4.2)', () => {
  assert.deepEqual(KIT_CHIPS.map((c) => t(c.label)), ['Mat', 'Chair', 'Bands', 'Mini-band', 'Dumbbells', 'Kettlebell',
    'Door anchor', 'Nothing']);
  assert.deepEqual(KIT_CHIPS.filter((c) => c.kind).map((c) => c.kind), ['band', 'miniband', 'dumbbell', 'kettlebell']);
  assert.deepEqual(KIT_CHIPS.filter((c) => c.prop).map((c) => c.prop), ['mat', 'chair', 'door']);
  assert.ok(Object.isFrozen(KIT_CHIPS));
});

test('chips ↔ My equipment: Nothing is exclusive; kinds and props written, other props, bands and weights kept', () => {
  let p = toggleKit(new Set(), 'bands');
  p = toggleKit(p, 'mat');
  assert.deepEqual([...p].sort(), ['bands', 'mat']);
  assert.deepEqual([...toggleKit(p, 'nothing')], ['nothing'], 'Nothing clears the others');
  assert.deepEqual([...toggleKit(new Set(['nothing']), 'chair')], ['chair'], 'any chip clears Nothing');
  assert.deepEqual([...toggleKit(p, 'bands')], ['mat'], 'a second tap lets go');
  assert.deepEqual([...toggleKit(p, 'bogus')].sort(), ['bands', 'mat']);
  const before = validateEquipment({ kinds: ['kettlebell'], props: ['wall', 'chair'], kettlebells: [12],
    bands: [{ id: 'b1', level: 3, colour: 'red' }] });
  const after = validateEquipment(applyKit(before, new Set(['bands', 'dumbbells', 'mat', 'door'])));
  assert.deepEqual(after.kinds, ['band', 'dumbbell']);
  assert.deepEqual(after.props, ['mat', 'wall', 'door'], 'the wall (not a chip) is kept, the chair untapped goes');
  assert.deepEqual(after.kettlebells, [12]);
  assert.equal(after.bands.length, 1);
  assert.deepEqual([...kitPressed(after)].sort(), ['bands', 'door', 'dumbbells', 'mat']);
  const none = validateEquipment(applyKit(after, new Set(['nothing'])));
  assert.deepEqual(none.kinds, ['none']);
  assert.deepEqual(none.props, ['wall']);
  assert.deepEqual([...kitPressed(none)], ['nothing']);
  assert.deepEqual([...kitPressed(null)], []);
});

test('the first-visit card is due until the rider answers (Nothing too) or closes it, and never on a read-only library', () => {
  assert.equal(kitDue({ library: validateLibrary(null), ui: {} }), true);
  assert.equal(kitDue({ library: validateLibrary({ equipment: { kinds: ['none'] } }), ui: {} }), false);
  assert.equal(kitDue({ library: validateLibrary({ equipment: { props: ['mat'] } }), ui: {} }), false);
  assert.equal(kitDue({ library: validateLibrary(null), ui: { kitClosed: NOW } }), false);
  assert.equal(kitDue({ library: { ...validateLibrary(null), readOnly: true }, ui: {} }), false);
  assert.equal(kitDue({}), true);
});

/** A kv store in memory for createLibraryStore. */
function memoryKv(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    get: async (k, fallback = null) => (data.has(k) ? structuredClone(data.get(k)) : fallback),
    set: async (k, v) => { data.set(k, structuredClone(v)); },
    data,
  };
}

test('saveKit writes through ctx.library.update (the real store); readonly and too-big refuse with a toast, nothing saved', async () => {
  const events = [];
  const toasts = [];
  const kv = memoryKv();
  const library = createLibraryStore({ kv, emit: (type, p) => events.push({ type, p }), now: () => NOW });
  const ctx = { library, ui: { toast: (msg, opts) => toasts.push({ msg, opts }) } };
  assert.equal(await saveKit(ctx, new Set(['bands', 'mat'])), true);
  assert.deepEqual(kv.data.get('library').equipment.kinds, ['band']);
  assert.deepEqual(kv.data.get('library').equipment.props, ['mat']);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'library');
  assert.equal(toasts[0].msg, t('wt.kit.saved'));
  assert.equal(kitDue({ library: library.get(), ui: {} }), false, 'answered: the card goes');
  // a library saved by a newer Momentum
  const newer = memoryKv({ library: { v: 9, equipment: {} } });
  const ro = { library: createLibraryStore({ kv: newer, now: () => NOW }), ui: { toast: (msg, opts) => toasts.push({ msg, opts }) } };
  assert.equal(await saveKit(ro, new Set(['mat'])), false);
  assert.equal(toasts.at(-1).msg, t('wt.kit.readonly'));
  assert.equal(toasts.at(-1).opts.kind, 'error');
  assert.equal(newer.data.get('library').v, 9, 'untouched');
  // a library over 512 KB
  const big = memoryKv({ library: { v: 1, workouts: [], exercises: Array.from({ length: 50 }, (_, i) => ({ id: `cx-${i}`,
    name: `Big ${i}`, note: 'x'.repeat(3999), tips: ['y'.repeat(3999), 'y'.repeat(3999), 'y'.repeat(3999)] })) } });
  const tb = { library: createLibraryStore({ kv: big, now: () => NOW }), ui: { toast: (msg, opts) => toasts.push({ msg, opts }) } };
  await tb.library.load();
  assert.equal(await saveKit(tb, new Set(['mat'])), false);
  assert.equal(toasts.at(-1).msg, t('wt.kit.full'));
  assert.deepEqual(big.data.get('library').equipment, undefined, 'nothing written');
});

test('the card: chips toggle, Done waits for a chip, then saves; the close button remembers "not now" on this phone', async () => {
  const dom = fakeDom();
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  try {
    const kv = memoryKv();
    const ctx = { dom, library: createLibraryStore({ kv, now: () => NOW }), ui: { toast() {} } };
    const card = kitCard(ctx);
    assert.ok(card, 'due on a first visit');
    const nodes = dom.all(card);
    const chip = (id) => nodes.find((n) => n.dataset?.kit === id);
    const done = nodes.find((n) => n.dataset?.fk === 'kit-done');
    assert.equal(done.disabled, true, 'nothing chosen yet');
    assert.equal(nodes.filter((n) => n.dataset?.kit).length, 8);
    chip('dumbbells').click();
    chip('kettlebell').click();
    assert.equal(chip('dumbbells').attrs['aria-pressed'], 'true');
    assert.equal(done.disabled, false);
    chip('nothing').click();
    assert.equal(chip('dumbbells').attrs['aria-pressed'], 'false');
    assert.equal(chip('nothing').attrs['aria-pressed'], 'true');
    chip('nothing').click();
    assert.equal(done.disabled, true, 'every chip let go: Done waits again');
    chip('bands').click();
    await done.click();
    assert.deepEqual(kv.data.get('library').equipment.kinds, ['band']);
    assert.equal(kitCard(ctx), null, 'answered: no card');
    // a second phone (no answer yet): "not now"
    const ctx2 = { dom, library: createLibraryStore({ kv: memoryKv(), now: () => NOW }), ui: { toast() {} } };
    let closed = 0;
    const card2 = kitCard(ctx2, { onClose: () => { closed += 1; } });
    dom.all(card2).find((n) => n.dataset?.fk === 'kit-close').click();
    assert.equal(card2.removed, true);
    assert.equal(closed, 1);
    assert.ok(readUiMemory(storage).kitClosed > 0);
    assert.equal(kitCard(ctx2), null, 'closed: not again on this phone');
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});

test('the card\'s Done keeps the keyboard focus while it saves (aria-disabled, never disabled), saves once, and comes back after a refusal', async () => {
  const dom = fakeDom();
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  const warn = console.warn;
  console.warn = () => {};
  try {
    let calls = 0;
    let settle = null;
    const library = {
      get: () => validateLibrary(null),
      // a save that waits: the 'library' redraw of the tab runs while the button still holds the focus
      update: (fn) => {
        calls += 1;
        return new Promise((resolve, reject) => {
          settle = (code) => (code ? reject(Object.assign(new Error(code), { code })) : resolve(fn({ equipment: {} })));
        });
      },
    };
    const toasts = [];
    const ctx = { dom, library, ui: { toast: (msg) => toasts.push(msg) } };
    const nodes = dom.all(kitCard(ctx));
    const done = nodes.find((n) => n.dataset?.fk === 'kit-done');
    nodes.find((n) => n.dataset?.kit === 'bands').click();
    const first = done.click();
    assert.equal(done.disabled, false, 'a disabled button would drop the focus to the page (Chrome)');
    assert.equal(done.getAttribute('aria-disabled'), 'true');
    await done.click();
    assert.equal(calls, 1, 'a second tap while it saves does nothing');
    settle('readonly');
    await first;
    assert.equal(toasts.at(-1), t('wt.kit.readonly'));
    assert.equal(done.getAttribute('aria-disabled'), null, 'refused: Done works again');
    const again = done.click();
    assert.equal(calls, 2);
    settle(null);
    await again;
    assert.equal(toasts.at(-1), t('wt.kit.saved'));
    assert.equal(done.getAttribute('aria-disabled'), 'true', 'saved: the card goes with the tab\'s redraw');
    // the source keeps it so: no `done.disabled = true` anywhere in the module
    assert.doesNotMatch(read('js/ui/whats-new.js'), /done\.disabled = true/);
  } finally {
    console.warn = warn;
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});

test('the ⋯ menu\'s My equipment sheet: the answer pressed, Done waits for a chip (an empty answer would bring the card back)', async () => {
  const dom = fakeDom();
  const sheets = [];
  const sheet = (content, opts) => {
    const s = { content, opts, closed: null };
    sheets.push(s);
    return (reason) => { s.closed = reason ?? 'close'; };
  };
  const library = createLibraryStore({ kv: memoryKv(), now: () => NOW });
  await library.update((lib) => { lib.equipment = applyKit(lib.equipment, new Set(['bands'])); });
  const ctx = { dom, library, ui: { toast() {}, sheet } };
  openKitSheet(ctx);
  const s = sheets.at(-1);
  assert.equal(s.opts.title, t('wt.menu.equipment'));
  const done = s.opts.actions;
  const chip = (id) => s.content.flatMap(dom.all).find((n) => n.dataset?.kit === id);
  assert.equal(chip('bands').attrs['aria-pressed'], 'true', 'the saved answer is pressed');
  assert.equal(done.disabled, false);
  chip('bands').click();
  assert.equal(done.disabled, true, 'every chip let go: Done waits');
  await done.click();
  assert.deepEqual(library.get().equipment.kinds, ['band'], 'nothing saved');
  assert.equal(kitDue({ library: library.get(), ui: {} }), false, 'still answered: no first-visit card');
  assert.equal(s.closed, null);
  chip('nothing').click();
  assert.equal(done.disabled, false);
  await done.click();
  assert.deepEqual(library.get().equipment.kinds, ['none'], 'Nothing is an answer');
  assert.equal(s.closed, 'done');
  // a phone that never answered: nothing pressed, Done waits from the start
  openKitSheet({ dom, library: createLibraryStore({ kv: memoryKv(), now: () => NOW }), ui: { toast() {}, sheet } });
  assert.equal(sheets.at(-1).opts.actions.disabled, true);
});

// ---- what's new --------------------------------------------------------------------------------------------------------

test('what\'s new: due once per release, never during an activity; its close or Show me remembers it', () => {
  assert.equal(WHATS_NEW_RELEASE, '4.0', '4.0 shows its own line (Today)');
  assert.equal(whatsNewDue({ ui: {}, release: '2.0' }), true);
  assert.equal(whatsNewDue({ ui: null, release: '2.0' }), true);
  assert.equal(whatsNewDue({ ui: {}, release: '2.0', active: true }), false);
  assert.equal(whatsNewDue({ ui: { whatsNew: { '2.0': 1 } }, release: '2.0' }), false);
  assert.equal(whatsNewDue({ ui: { whatsNew: { '2.0': 1 } }, release: '2.1' }), true, 'per release');
  assert.equal(whatsNewDue({ ui: {}, release: '' }), false);
  const storage = memoryStorage({ 'momentum.ui': JSON.stringify({ cmLevel: 9, swipeHints: 2 }) });
  const merged = markWhatsNewSeen({ now: NOW, storage });
  assert.deepEqual(merged, { cmLevel: 9, swipeHints: 2, whatsNew: { '4.0': NOW } }, "Ride home's own memory is kept");
  assert.deepEqual(markWhatsNewSeen({ now: NOW + 5, storage }).whatsNew, { '4.0': NOW }, 'the first time stays');
  assert.deepEqual(writeUiMemory({ kitClosed: 3 }, storage), { cmLevel: 9, swipeHints: 2, whatsNew: { '4.0': NOW }, kitClosed: 3 });
  // a rider who closed 3.0's card sees 3.5's line once (3.5)
  const closed30 = memoryStorage({ 'momentum.ui': JSON.stringify({ whatsNew: { '3.0': NOW - 1 } }) });
  assert.equal(whatsNewDue({ ui: readUiMemory(closed30), release: WHATS_NEW_RELEASE }), true);
  assert.deepEqual(markWhatsNewSeen({ now: NOW, storage: closed30 }).whatsNew, { '3.0': NOW - 1, '4.0': NOW });
  assert.deepEqual(readUiMemory(memoryStorage({ 'momentum.ui': 'not json' })), {});
  assert.deepEqual(readUiMemory(null), {});
});

test('the Train notice (3.5): one line, its words open Create, its close; both remembered and closing it; none while a workout runs', () => {
  const dom = fakeDom();
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  const slot = () => ({ kids: [], replaceChildren(...k) { this.kids = k; }, contains: () => false, closest: () => null });
  try {
    const went = [];
    const ctx = { dom, ui: { sheet: (c, o) => went.push(o.title) }, activity: () => null };
    const el = slot();
    assert.equal(typeof mountWhatsNew(el, ctx), 'function');
    assert.equal(el.kids.length, 1);
    const card = el.kids[0];
    assert.match(card.props.class, /\bnotice\b/);
    assert.match(card.props.class, /\bwhatsnew\b/);
    assert.equal(dom.textOf(card), t('today.news'), 'one line, nothing else');
    dom.all(card).find((n) => n.dataset?.fk === 'whatsnew-open').click();
    assert.deepEqual(went, [t('rel.title')], 'its words open What\'s new, the page that tells it all');
    assert.equal(el.kids.length, 0);
    const again = slot();
    mountWhatsNew(again, ctx);
    assert.equal(again.kids.length, 0, 'seen: never again');
    storage.data.clear();
    const busy = slot();
    mountWhatsNew(busy, { ...ctx, activity: () => 'strength' });
    assert.equal(busy.kids.length, 0, 'never during an activity');
    const closing = slot();
    mountWhatsNew(closing, ctx);
    dom.all(closing.kids[0]).find((n) => n.dataset?.fk === 'whatsnew-close').click();
    assert.equal(closing.kids.length, 0);
    assert.ok(readUiMemory(storage).whatsNew['4.0'] > 0);
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});

// ---- routes and the views' helpers -------------------------------------------------------------------------------------

test('#/workouts routes: the sub-lists, the Library\'s side, the exercise deep link; the address without it', () => {
  // 3.0 (D46): the bike workouts and the four kinds' pages join the 2.0 sub-lists; a kind's page has two sides
  assert.deepEqual(SECTIONS, ['mine', 'library', 'exercises', 'plans', 'bike', 'outdoor', 'strength', 'stretch', 'mobility',
    'yoga', 'pilates'], '3.5: outdoor (Create); 4.20: mobility');
  assert.deepEqual(workoutsRoute({}), { section: null, kind: 'strength', ex: null, tab: 'workouts' });
  assert.deepEqual(workoutsRoute({ section: 'library', kind: 'bike' }),
    { section: 'library', kind: 'bike', ex: null, tab: 'workouts' });
  assert.deepEqual(workoutsRoute({ section: 'challenges', ex: 'push-up' }),
    { section: null, kind: 'strength', ex: 'push-up', tab: 'workouts' }, '2.3 sections are not 2.0 pages yet');
  assert.deepEqual(workoutsRoute({ section: 'yoga', tab: 'exercises' }),
    { section: 'yoga', kind: 'strength', ex: null, tab: 'exercises' });
  assert.deepEqual(workoutsRoute(null), { section: null, kind: 'strength', ex: null, tab: 'workouts' });
  assert.equal(workoutsHash({ section: 'exercises', ex: 'plank' }, ['ex']), '#/workouts?section=exercises');
  assert.equal(workoutsHash({ ex: 'plank' }, ['ex']), '#/workouts');
  assert.equal(workoutsHash({ section: 'plans' }, ['section']), '#/workouts');
  assert.equal(workoutsHash({ section: 'yoga', ex: 'plank' }, ['ex'], '#/create'), '#/create?section=yoga', '3.5: Create');
  // the router (S0) parses them, a tab tap from any of them returns to the root, Back goes to the tab's root
  const r = parseRoute('#/workouts?section=library&kind=bike');
  assert.equal(r.route, 'workouts');
  assert.deepEqual(r.query, { section: 'library', kind: 'bike' });
  assert.equal(tabTap(r, '#/workouts'), 'go');
  assert.equal(tabTap(parseRoute('#/workouts'), '#/workouts'), 'scroll');
  assert.equal(parentHash(parseRoute('#/workouts?ex=push-up')), '#/workouts');
  assert.equal(parentHash(parseRoute('#/workout/st-7min')), '#/workouts');
  assert.equal(parseRoute('#/workout/st-7min').id, 'st-7min');
});

test('the workout page finds a library workout, else one of the rider\'s own; nothing else', () => {
  assert.equal(findWorkout('st-7min', null), strengthWorkoutById('st-7min'));
  const own = { id: 'sw-a', name: 'Mine' };
  assert.equal(findWorkout('sw-a', { workouts: [own] }), own);
  assert.equal(findWorkout('pyramid', null), null, 'a bike workout opens its own sheet, not this page');
  assert.equal(findWorkout(null, null), null);
});

test('a " · " line wraps at its separators: one inline part per item', () => {
  const dom = fakeDom();
  const nodes = dotParts(dom.h, '3 × 15 reps · Light band · rest 0:45');
  assert.deepEqual(nodes.map((n) => (typeof n === 'string' ? n : dom.textOf(n))),
    ['3 × 15 reps', ' · ', 'Light band', ' · ', 'rest 0:45']);
  assert.ok(nodes.filter((n) => typeof n !== 'string').every((n) => n.props.class === 'wt-part'));
  assert.equal(dotParts(dom.h, 'one').length, 1);
});

test('a double tap on Start or a play button starts once, and never says "Another activity is running" over the player', () => {
  const dom = fakeDom();
  const prevLs = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true });
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  try {
    let live = null;
    const starts = [];
    const toasts = [];
    const ctx = {
      dom, settings: DEFAULT_SETTINGS, library: createLibraryStore({ kv: memoryKv(), now: () => NOW }),
      router: { go() {}, back() {} },
      ui: { toast: (msg) => toasts.push(msg) },
      activity: () => live,
      // as train-controller.js start(): refused while a workout runs (the first tap's, while the player opens)
      train: { start: (def) => { starts.push(def); if (live) return false; live = 'strength'; return true; } },
    };
    const root = dom.h('main', {});
    workoutView.mount(root, ctx, { id: 'st-core-10', query: {} });
    const start = dom.all(root).find((n) => n.dataset?.fk === 'start');
    start.click();
    start.click();
    assert.equal(starts.length, 1, 'the workout page starts once');
    assert.equal(starts[0].from, '#/workout/st-core-10');
    assert.equal(starts[0].workout, strengthWorkoutById('st-core-10'));
    assert.deepEqual(toasts, [], 'no "Another activity is running" over the player that just opened');
    workoutView.unmount();
    live = null;
    // 3.0 (D46): the ready-made rows are on the Strength page (#/workouts?section=strength)
    workoutsView.mount(root, ctx, { query: { section: 'strength' } });
    const play = dom.all(root).find((n) => n.dataset?.fk === 'play-strength-st-7min');
    play.click();
    play.click();
    assert.equal(starts.length, 2, 'the row\'s play button starts once');
    assert.equal(starts[1].from, '#/workouts');
    assert.deepEqual(toasts, []);
    workoutsView.unmount();
    // a real refusal (another activity runs) still says so, and the next tap may try again
    workoutsView.mount(root, ctx, { query: { section: 'strength' } });
    const other = dom.all(root).find((n) => n.dataset?.fk === 'play-strength-st-full-body');
    other.click();
    assert.deepEqual(toasts, [t('wt.busy')]);
    live = null;
    other.click();
    assert.equal(starts.length, 4);
    assert.equal(starts[3].workout.id, 'st-full-body');
    workoutsView.unmount();
  } finally {
    workoutView.unmount();
    workoutsView.unmount();
    if (prevRaf) globalThis.requestAnimationFrame = prevRaf;
    else delete globalThis.requestAnimationFrame;
    if (prevLs) Object.defineProperty(globalThis, 'localStorage', prevLs);
    else delete globalThis.localStorage;
  }
});

test('the "Saved… in the Workouts menu" toast goes when that menu opens (over the sheet it would cover My equipment)', async () => {
  const dom = fakeDom();
  const prevLs = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true });
  try {
    let dismissed = 0;
    const sheets = [];
    const ctx = {
      dom, settings: DEFAULT_SETTINGS, library: createLibraryStore({ kv: memoryKv(), now: () => NOW }),
      router: { go() {}, back() {} },
      ui: { toast: () => () => { dismissed += 1; }, sheet: (content, opts) => { sheets.push(opts); return () => {}; } },
    };
    assert.equal(await saveKit(ctx, new Set(['bands'])), true);
    const root = dom.h('main', {});
    createView.mount(root, ctx, { query: {} });   // 3.5 (D50): the ⋯ menu is Create's
    const menu = dom.all(root).find((n) => n.dataset?.fk === 'menu');
    menu.click();
    assert.equal(sheets.at(-1).title, t('train.create'), 'the ⋯ menu opened');
    assert.equal(dismissed, 1, 'and the toast that pointed to it went');
    menu.click();
    assert.equal(dismissed, 1, 'once: nothing left to dismiss');
    dismissKitToast();
    assert.equal(dismissed, 1);
  } finally {
    createView.unmount();
    if (prevLs) Object.defineProperty(globalThis, 'localStorage', prevLs);
    else delete globalThis.localStorage;
  }
});

test('the views start a workout through ctx.train.start({ workout, from }) and say so when another activity runs', () => {
  for (const file of ['js/ui/views/workouts.js', 'js/ui/views/workout.js']) {
    const src = read(file);
    assert.match(src, /ctx\.train\?\.start\?\.\(\{ workout, from: /, file);
    assert.match(src, /'wt\.busy'/, file);
  }
  // 2.1 (H5): the catalogue's tiles come from the catalogue and your own exercises, after "Only what I have"
  assert.match(read('js/ui/views/workouts.js'), /exerciseTiles\(this\.shownExercises\(\), \{ query: this\.st\.search/);
  assert.match(read('js/ui/views/workouts.js'), /catalogue\(\) \{ return \[\.\.\.CATALOGUE, \.\.\.ownExerciseList\(this\.lib\(\)\)\]; \}/);
  assert.match(read('js/ui/whats-new.js'), /ctx\.library\.update\(\(lib\) => \{/);
  assert.match(read('js/ui/whats-new.js'), /err\?\.code === 'readonly' \? 'wt\.kit\.readonly' : err\?\.code === 'too-big'/);
});

// ---- copy and styles ---------------------------------------------------------------------------------------------------

const H9_FILES = ['js/ui/views/workouts.js', 'js/ui/views/workout.js', 'js/ui/exercise-sheet.js', 'js/ui/workouts-model.js',
  'js/ui/whats-new.js'];

test('every copy key the H9 modules name exists in the dictionary', () => {
  const keys = new Set();
  for (const f of H9_FILES) {
    const src = read(f);
    for (const m of src.matchAll(/\bt\('([a-zA-Z][\w.-]*)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\bkey: '([a-zA-Z][\w.-]*)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/countValue\('([\w.]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/label: '([\w.]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 40, `found only ${keys.size} keys`);
  const missing = [...keys].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
  // the keys built from data
  for (const x of CATALOGUE) {
    for (const k of [...M.exerciseTags(x), `equip.${x.equip}`, `ex.${x.id}.name`]) assert.equal(typeof STRINGS[k], 'string', k);
  }
  for (const w of STRENGTH_LIBRARY) {
    for (const k of [`sw.${w.id}.name`, `sw.${w.id}.note`, `wo.intensity.${w.intensity}`]) assert.equal(typeof STRINGS[k], 'string', k);
  }
  for (const k of M.catalogueKinds(CATALOGUE)) assert.equal(typeof STRINGS[`wt.kinds.${k}`], 'string', k);
});

/** The H9 block of js/i18n/en.js: its keys in order. */
function blockKeys() {
  const lines = read('js/i18n/en.js').split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.0 · H9 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end H9 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from, 'the H9 block');
  return lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
}

/** UX §9.21 and §9.27: their `key` | text rows. */
function uxRows() {
  const ux = read('docs/UX_SPEC.md');
  const rows = new Map();
  for (const [from, to] of [['\n### 9.21 ', '\n### 9.22 '], ['\n### 9.27 ', '\n---\n']]) {
    const a = ux.indexOf(from);
    const b = ux.indexOf(to, a + 1);
    assert.ok(a > 0 && b > a, `UX_SPEC ${from.trim()}`);
    for (const line of ux.slice(a, b).split('\n')) {
      const m = /^\| `([^`]+)` \| (.*) \|$/.exec(line);
      if (!m) continue;
      assert.ok(!rows.has(m[1]), `${m[1]} listed twice`);
      rows.set(m[1], m[2]);
    }
  }
  return rows;
}

test('the H9 block of en.js and UX §9.21 / §9.27 list the same keys, word for word', () => {
  const keys = blockKeys();
  assert.equal(new Set(keys).size, keys.length);
  const rows = uxRows();
  assert.deepEqual([...rows.keys()].sort(), [...keys].sort(), 'UX §9.21 + §9.27 = the H9 block');
  for (const k of keys) assert.equal(rows.get(k), STRINGS[k], `${k}: UX §9 word for word`);
  assert.ok(keys.every((k) => /^(wt|wp|exc|new)\./.test(k) && !k.startsWith('exc.area.')), 'H9 namespaces only');
  assert.ok(keys.filter((k) => k.startsWith('new.')).every((k) => {
    const ux = read('docs/UX_SPEC.md');
    return ux.slice(ux.indexOf('\n### 9.27 ')).includes(`| \`${k}\` |`);
  }), 'what\'s new lines live in §9.27');
});

test('css/workouts.css: tokens only (no colour literal), every stage and thumbnail on --c-stage', () => {
  const css = read('css/workouts.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(css, /rgba?\(\s*\d/, 'no rgb() literal');
  assert.doesNotMatch(css, /hsla?\(/);
  assert.match(css, /:is\(\.wt-thumb, \.wt-figs__one, \.exc-tile__fig, \.wp-ex__fig, \.exs-variant__thumb\) \{[^}]*background: var\(--c-stage\)/);
  assert.match(css, /\.exs-stage \{[^}]*background: var\(--c-stage\)/);
  assert.match(css, /\.exs-stage \{[^}]*height: 280px/);
  assert.match(css, /@media \(max-height: 699px\) \{ \.exs-stage \{ height: 240px; \} \}/);
});

test('css/workouts.css: every figure box is one track of its own size, so a wide tile scales its still down instead of cutting it', () => {
  // An auto grid track grows to the SVG's width ÷ aspect ratio: a 185 px tile (844 × 390, three columns) made the still
  // 138 px tall in its 120 px box, and the box cut its feet, hands and floor off.
  const css = read('css/workouts.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const box = /:is\(\.wt-thumb, \.wt-figs__one, \.exc-tile__fig, \.wp-ex__fig, \.exs-variant__thumb\) \{([^}]*)\}/.exec(css);
  assert.ok(box, 'the figure boxes\' rule');
  assert.match(box[1], /display: grid;/);
  assert.match(box[1], /grid-template: minmax\(0, 1fr\) \/ minmax\(0, 1fr\);/);
  assert.match(box[1], /overflow: hidden;/);
  assert.match(css, /:is\(\.wt-thumb, [^)]*\) > svg\.fig \{[^}]*width: 100%; height: 100%;/);
  assert.match(css, /\.exc-tile__fig \{[^}]*height: 120px/);
});
