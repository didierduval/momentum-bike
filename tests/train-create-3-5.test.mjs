// 3.5 (ARCHITECTURE §10 D51, UX_SPEC §7.64, §9.58): Train holds what you start, Create what you make — the tabs and
// the routes, the week card's numbers, the sources' parts, the copy and the release. The pages themselves are mounted
// in tests/fix21-workouts.test.mjs (its fake DOM).
// Run: node --test tests/train-create-3-5.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../js/app.js';
import createView from '../js/ui/views/create.js';
import workoutsView, { SECTIONS, viewModule, workoutsRoute } from '../js/ui/views/workouts.js';
import { WHATS_NEW_RELEASE } from '../js/ui/whats-new.js';
import { weekModel } from '../js/ui/views/ride-home.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (d, h = 18) => new Date(2026, 11, d, h).getTime();   // December 2026: Mon 7 … Sun 13

test('tabs and routes: Train · Create · Progress · Settings; your plans, sessions and challenges are Create\'s', () => {
  assert.deepEqual(app.TABS.map((x) => x.id), ['train', 'create', 'progress', 'settings']);
  assert.deepEqual({ ...app.TABS[1] }, { id: 'create', href: '#/create', icon: 'edit', label: 'tab.create' });
  const p = app.parseRoute;
  const r = p('#/create?section=yoga');
  assert.deepEqual([r.route, r.view, r.query], ['create', 'create', { section: 'yoga' }]);
  assert.equal(app.routeHash(r), '#/create?section=yoga');
  assert.equal(app.redirectFor(p('#/create')), null);
  for (const route of ['create', 'myplan', 'combo', 'challenge']) assert.equal(app.tabFor(route), '#/create', route);
  assert.equal(app.tabFor('workout'), '#/workouts', 'a workout\'s page is Train\'s');
  assert.equal(app.tabFor('workout', { from: 'create' }), '#/create', '… Create\'s when opened from Create');
  assert.equal(app.tabFor('workouts', { from: 'create' }), '#/workouts');
  assert.equal(app.parentHash(p('#/create?section=bike')), '#/create');
  assert.equal(app.parentHash(p('#/combo/cm-1')), '#/create');
  assert.equal(app.parentHash(p('#/myplan/mp-1')), '#/create');
  assert.equal(app.parentHash(p('#/challenge/fc-1')), '#/create');
  assert.equal(app.parentHash(p('#/workout/st-7min?from=create')), '#/create');
  assert.equal(app.parentHash(p('#/workout/st-7min')), '#/workouts');
  assert.equal(app.tabTap(p('#/create?section=yoga'), '#/create'), 'go', 'a tab tap from a page of Create goes to its root');
  assert.equal(app.tabTap(p('#/create'), '#/create'), 'scroll');
  assert.ok(SECTIONS.includes('outdoor'));
  assert.equal(workoutsRoute({ section: 'outdoor' }).section, 'outdoor');
  assert.deepEqual([createView.id, workoutsView.id, viewModule('make').id, viewModule().id],
    ['create', 'workouts', 'create', 'workouts']);
  assert.match(read('js/app.js'), /create: '\.\/ui\/views\/create\.js'/);
  assert.match(read('sw.js'), /'\.\/js\/ui\/views\/create\.js'/);
  assert.match(read('index.html'), /<a class="tab" href="#\/create">/);
});

test('the week card in numbers: weekModel counts the streak\'s days', () => {
  const ride = (d) => ({ id: `r${d}`, kind: 'ride', startedAt: at(d), summary: { movingSec: 1800 } });
  assert.equal(weekModel([], { now: at(9, 9) }).streakDays, 0);
  assert.equal(weekModel([ride(7), ride(8)], { now: at(9, 9) }).streakDays, 2);
  assert.equal(weekModel([ride(7), ride(8), ride(9)], { now: at(9, 20) }).streakDays, 3);
});

test('the sources: Train makes nothing, Create makes everything; the recap on Progress; the fixes', () => {
  const w = read('js/ui/views/workouts.js');
  const train = w.slice(w.indexOf('  renderTrain() {'), w.indexOf('  renderCreate() {'));
  assert.doesNotMatch(train, /plansSection|this\.sessions\(\)|createKinds|newStrength|openNew/, 'Train makes nothing');
  assert.match(train, /this\.startTiles\(\), this\.sessionChips\(\)/);
  assert.match(train, /this\.again && this\.pickKind !== 'today'/, 'no Do it again on a day with something planned');
  const create = w.slice(w.indexOf('  renderCreate() {'), w.indexOf('  onPick(kind) {'));
  assert.match(create, /this\.plansSection\(\), this\.sessions\(\), this\.createKinds\(\), this\.exercisesSection\(\)/);
  assert.match(w, /make && \(section === 'bike' \|\| section === 'outdoor' \|\| body\) && h\('button'/, '+ on Create\'s pages only');
  assert.match(w, /row\('new-outdoor', 'route', 'cr\.newOutdoor', 'cr\.newOutdoorSub'/);
  assert.match(read('js/ui/views/history.js'), /createHubCards\(ctx, \{ place: 'progress' \}\)/);
  assert.match(read('js/ui/up-next.js'), /if \(where === 'workouts'\) return buildToday\(pick, today\);/);
  assert.match(read('js/ui/up-next.js'), /if \(!pick \|\| pick\.kind === 'none' \|\| pick\.kind === 'plan'\) pick = null;/);
  assert.equal(WHATS_NEW_RELEASE, '3.5');
  // the stray "false" (2.10.1) and the screen warning said twice
  assert.match(read('js/ui/views/workout.js'), /this\.foot\.replaceChildren\(\.\.\.\[\n[\s\S]*?\]\n\s+\.filter\(Boolean\)\);/);
  assert.match(read('js/ui/views/train.js'), /keepOn: firstFew && ctx\.wake\?\.refused !== true/);
  // a tile's name hyphenates, never breaks inside a word (3.4's "Renforceme / nt")
  const css = read('css/workouts.css');
  const label = css.slice(css.indexOf('.tr-tile__label {'), css.indexOf('}', css.indexOf('.tr-tile__label {')));
  assert.match(label, /overflow-wrap: normal; word-break: normal; -webkit-hyphens: auto; hyphens: auto;/);
  assert.doesNotMatch(label, /anywhere/);
});

test('copy 3.5: the group at the end of each dictionary, word for word in UX §9.58; §7.64, D51; the release', () => {
  const en = read('js/i18n/en.js');
  const from = en.indexOf('  // 3.5: Train holds what you start');
  assert.ok(from > en.indexOf("'combo.shareThis'"), 'after 3.4\'s group');
  const keys = Object.keys(EN).filter((k) => k === 'tab.create' || /^(tr|cr)\./.test(k));
  assert.equal(keys.length, 10);
  const ux = read('docs/UX_SPEC.md');
  const deck = ux.slice(ux.indexOf('\n### 9.58 '), ux.indexOf('\n### 9.40 '));
  for (const k of keys) {
    assert.ok(en.indexOf(`'${k}'`) > from, `${k} in the 3.5 group`);
    for (const d of [FR, DE]) assert.equal(typeof d[k], 'string', k);
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.58 has ${k}`);
  }
  assert.equal(FR['tr.news'], 'Nouveau : l’onglet Créer, pour tout ce que tu fabriques');
  assert.deepEqual([FR['tab.create'], DE['tab.create'], FR['tr.start'], FR['cr.models']],
    ['Créer', 'Erstellen', 'Démarrer', 'Modèles à copier']);
  assert.match(ux, /\n### 7\.64 Train and Create: starting and making \(3\.5, ARCHITECTURE §10 D51\)/);
  assert.match(ux, /\*\*3\.5 \(§7\.64, ARCHITECTURE §10 D51\): four tabs — Train · Create · Progress · Settings;\*\*/);
  assert.match(read('docs/ARCHITECTURE.md'), /- \*\*D51 Train and Create \(3\.5\)\.\*\*/);
  assert.deepEqual(RELEASES[0], { v: '3.5.0', day: '2026-12-09', lines: 3 });
  for (const d of [EN, FR, DE]) for (const n of [1, 2, 3]) assert.equal(typeof d[`rel.r350.${n}`], 'string');
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.5\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.5\.0';/);
});
