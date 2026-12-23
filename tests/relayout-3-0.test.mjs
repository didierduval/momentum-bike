// 3.0 relayout (ARCHITECTURE §10 D46, UX_SPEC §7.59, §9.53): Train is the start page, the Bike page is Ride home,
// History and Progress are one page with stats pages. The pure parts: the workouts of each kind (Train's tiles and a
// kind's page), this month's challenges as Train's rows, the Progress tab's links to the stats pages and their
// sections, the routes, and the copy of §9.53 in all three languages. Run: node --test tests/relayout-3-0.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRENGTH_LIBRARY } from '../js/core/strength-library.js';
import { STYLES, styleOfWorkout } from '../js/core/exercises.js';
import { kindCounts, workoutsOfKind } from '../js/ui/workouts-model.js';
import { challengeRows } from '../js/ui/challenge.js';
import { HISTORY_TYPES, statLinks } from '../js/ui/views/history.js';
import { ALL_CARDS, STAT_SECTIONS, SUMMARY_CARDS, statSection } from '../js/ui/views/progress.js';
import { BODY_KINDS, SECTIONS, workoutsRoute } from '../js/ui/views/workouts.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import * as app from '../js/app.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = new Date(2026, 11, 8, 9, 0, 0).getTime();
const ride = (day, km = 20) => ({ id: `r${day}`, kind: 'ride', startedAt: new Date(2026, 11, day, 18).getTime(),
  endedAt: new Date(2026, 11, day, 19).getTime(), summary: { movingSec: 3600, distanceM: km * 1000 } });

test('the four body kinds are exercises.STYLES; every ready-made workout is in exactly one', () => {
  assert.deepEqual([...BODY_KINDS], [...STYLES]);
  const seen = new Map();
  for (const k of BODY_KINDS) {
    for (const w of workoutsOfKind(k).ready) seen.set(w.id, [...(seen.get(w.id) ?? []), k]);
  }
  assert.equal(seen.size, STRENGTH_LIBRARY.length);
  for (const [id, kinds] of seen) assert.equal(kinds.length, 1, id);
  assert.deepEqual(workoutsOfKind('yoga').ready.map((w) => w.id), STRENGTH_LIBRARY.filter((w) => styleOfWorkout(w) === 'yoga')
    .map((w) => w.id));
  assert.ok(workoutsOfKind('pilates').ready.length >= 1 && workoutsOfKind('stretch').ready.length >= 2);
});

test('your own workouts join their kind, yours first; the counts are yours and the ready-made ones', () => {
  const yoga = STRENGTH_LIBRARY.find((w) => styleOfWorkout(w) === 'yoga');
  const mine = { ...structuredClone(yoga), id: 'sw-mine', name: 'My yoga' };
  const library = { workouts: [mine, null, { id: 'bad' }] };
  const { own, ready } = workoutsOfKind('yoga', { library });
  assert.deepEqual(own.map((w) => w.id), ['sw-mine'], 'only real workouts of the kind');
  assert.ok(ready.length >= 1);
  const counts = kindCounts({ library });
  const base = kindCounts({});
  assert.equal(counts.yoga, base.yoga + 1);
  assert.equal(counts.strength, base.strength);
  assert.equal(Object.values(base).reduce((a, b) => a + b, 0), STRENGTH_LIBRARY.length);
});

test('the challenge rows (3.5: on Create): the minutes one for everyone (4.0.2), the workouts one as Progress shows it', () => {
  const two = challengeRows([ride(3, 25), ride(5, 24)], { now: NOW });
  assert.deepEqual(two.map((r) => r.id), ['minutes']);
  assert.match(two[0].title, /600/);
  assert.equal(two[0].p, 120 / 600, 'two rides of an hour');
  assert.deepEqual(challengeRows([], { now: NOW }).map((r) => r.id), ['minutes'], 'nothing done yet');
  const lift = { id: 'w1', kind: 'strength', startedAt: NOW - 1000, summary: { movingSec: 1200, workSec: 600 } };
  assert.deepEqual(challengeRows([lift], { now: NOW }).map((r) => r.id), ['minutes', 'workouts']);
});

test('Progress: its filters, its links to the stats pages, and the cards of each page', () => {
  assert.deepEqual(HISTORY_TYPES, ['all', 'rides', 'outdoor', 'workouts']);
  assert.deepEqual(statLinks([]).map((l) => l.id), ['challenges', 'badges', 'year', 'weight']);
  assert.deepEqual(statLinks([ride(3)]).map((l) => l.id), ['records', 'fitness', 'heart', 'challenges', 'badges', 'year',
    'weight']);
  const lift = { id: 'w1', kind: 'strength', startedAt: NOW - 1000 };
  assert.deepEqual(statLinks([lift]).map((l) => l.id), ['records', 'strength', 'challenges', 'badges', 'year', 'weight']);
  assert.deepEqual(statLinks([{ ...ride(3), source: 'sim' }]).map((l) => l.id), ['challenges', 'badges', 'year', 'weight'],
    'demo rides never count');
  for (const l of statLinks([ride(3), lift])) assert.equal(typeof EN[l.label], 'string', l.label);
  for (const [section, cards] of Object.entries(STAT_SECTIONS)) {
    for (const c of cards) assert.ok(ALL_CARDS.includes(c), `${section}: ${c}`);
    assert.equal(statSection({ only: section }), section);
    assert.equal(typeof EN[`stats.title.${section}`], 'string', section);
  }
  assert.deepEqual(SUMMARY_CARDS.filter((c) => !ALL_CARDS.includes(c)), ['hrLine'], '4.17.0: hrTrend in one line');
  assert.equal(statSection({ only: 'nope' }), null);
  assert.equal(statSection(null), null);
  assert.equal(new Set(ALL_CARDS).size, ALL_CARDS.length);
});

test('routes: the kind pages and the stats pages; History lands on Progress', () => {
  assert.deepEqual(SECTIONS.slice(-7), ['bike', 'outdoor', 'strength', 'stretch', 'mobility', 'yoga', 'pilates'], '3.5: outdoor (Create); 4.20: mobility');
  assert.equal(workoutsRoute({ section: 'pilates', tab: 'exercises' }).tab, 'exercises');
  assert.equal(workoutsRoute({ section: 'pilates', tab: 'x' }).tab, 'workouts');
  const p = app.parseRoute;
  assert.equal(app.routeHash(p('')), '#/today', '4.0 (D61): Today is the start page');
  assert.equal(app.redirectFor(p('#/history?type=outdoor')), '#/progress?type=outdoor');
  assert.equal(app.redirectFor(p('#/history'), { pin: '#/train' }), '#/train', 'a live workout still pins first');
  assert.equal(app.tabFor('ride'), '#/workouts');
  assert.equal(app.tabFor('machine'), '#/workouts', '4.0.1 (D63): the other machines too');
  assert.equal(app.tabFor('stats'), '#/progress');
  assert.equal(app.parentHash(p('#/workouts?section=yoga')), '#/workouts');
  assert.match(read('index.html'), /<html lang="en" data-ride="idle" data-route="today"/);
  assert.match(read('sw.js'), /'\.\/js\/ui\/hub-cards\.js'/);
});

test('copy: §9.53 lists the 3.0 keys word for word; French and German have every one', () => {
  const ux = read('docs/UX_SPEC.md');
  const start = ux.indexOf('### 9.53 Train, the Bike page, Progress (3.0)');
  const deck = ux.slice(start, ux.indexOf('\n### ', start + 10));
  const keys = Object.keys(EN).filter((k) => /^(train|bikep|stats)\./.test(k) || k === 'tab.train');
  assert.ok(keys.length >= 55, String(keys.length));
  for (const k of keys) {
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.53 has ${k}`);
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
  for (const k of ['rel.r300.1', 'rel.r300.2', 'rel.r300.3', 'hist.type.outdoor']) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
  }
  assert.equal(FR['tab.train'], 'Entraînement');
  assert.equal(DE['tab.train'], 'Training');
  assert.equal(EN['hist.type.rides'], undefined, '4.0.1 (D63): the chip is the category\'s name, "Machines" or "Bike"');
});
