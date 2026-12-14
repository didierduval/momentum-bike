// The walkthrough (4.10, ARCHITECTURE §10 D74, UX §7.82, copy §9.75): the table of pages and steps, their words and their
// elements, the [?] at the head of every page, the bubble's place, what is kept, and the release's numbers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { FIRST_TOUR, TOUR_PAGES, pageAfter, pageOfRoute, stepKeys, stepsOf, tourPage } from '../js/core/tours.js';
import { HINT_DAYS, TOUR_DEFAULTS, hintOn, validateTour } from '../js/core/tour-settings.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { placeBubble } from '../js/ui/tour.js';
import { greetDateShort } from '../js/ui/views/ride-home.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = Date.UTC(2026, 11, 15, 12);
const DAY = 86_400_000;
const ADULT = mergeSettings({ profile: { birthDate: '1988-03-02' } });
const CHILD = mergeSettings({ profile: { birthDate: '2014-03-02' } });
const ids = (page, settings) => stepsOf(page, { settings, now: NOW }).map((s) => s.id);
const ALL = [...TOUR_PAGES.flatMap((p) => p.steps.map((s) => ({ page: p.id, of: p.id, s }))),
  ...FIRST_TOUR.map((s) => ({ page: 'first', of: s.page, s }))];
const VIEWS = readdirSync(new URL('../js/ui/', import.meta.url), { recursive: true }).map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.js') && f !== 'tour.js').map((f) => read(`js/ui/${f}`)).join('\n') + read('index.html') + read('js/app.js');

// ---- the table ------------------------------------------------------------------------------------------------------

test('fifteen pages, each with steps, an icon of the sprite and a name; no step twice on a page', () => {
  assert.deepEqual(TOUR_PAGES.map((p) => p.id), ['today', 'train', 'create', 'machines', 'outdoor', 'food', 'water', 'fasting',
    'supplements', 'weight', 'measures', 'height', 'progress', 'coach', 'settings']);
  const sprite = read('index.html');
  for (const p of TOUR_PAGES) {
    assert.ok(p.steps.length >= 4 || ['measures'].includes(p.id), p.id);
    assert.equal(new Set(p.steps.map((s) => s.id)).size, p.steps.length, p.id);
    for (const D of [EN, FR, DE]) assert.ok(D[p.label], p.label);
    for (const { icon } of [p, ...p.steps]) assert.ok(sprite.includes(`<symbol id="i-${icon}"`), icon);
  }
});

test('every step has its name and one line in three languages, twelve words at most', () => {
  const words = (text) => text.split(/[\s  ]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  for (const { page, s } of ALL) {
    for (const [lang, D] of Object.entries({ EN, FR, DE })) {
      const [name, line] = stepKeys(page, s).map((k) => D[k]);
      assert.ok(name && line, `${lang} ${page}.${s.id}`);
      assert.ok(name.length <= 34, `${lang} ${name}`);
      assert.ok(words(line) <= 12, `${lang} ${line}`);
    }
  }
  const known = new Set(ALL.flatMap(({ page, s }) => stepKeys(page, s)));
  const left = Object.keys(EN).filter((k) => /^tour\.(first|today|train|create|machines|outdoor|food|water|fasting|supplements|weight|measures|height|progress|coach|settings)\./.test(k));
  assert.deepEqual(left.filter((k) => !known.has(k)), [], 'no words without a step');
});

test('every element a step lights up is in the app: its class, its data-fk, its id', () => {
  for (const { page, s } of ALL) {
    for (const at of s.at) {
      for (const [, name] of at.matchAll(/\.([a-z][\w-]*)/g)) {
        const [block, mod] = name.split('--');
        assert.ok(VIEWS.includes(name) || (mod && VIEWS.includes(`${block}--`)), `${page}.${s.id}: .${name}`);
      }
      for (const [, fk] of at.matchAll(/\[data-fk="([^"]+)"\]/g)) assert.ok(VIEWS.includes(fk), `${page}.${s.id}: ${fk}`);
      for (const [, id] of at.matchAll(/\[aria-labelledby="([^"]+)"\]/g)) assert.ok(VIEWS.includes(`'${id}'`) || VIEWS.includes(id.replace(/^\w+-/, '')), `${page}.${s.id}: ${id}`);
      for (const [, key] of at.matchAll(/\[data-page="([^"]+)"\]/g)) assert.ok(read('js/ui/settings-map.js').includes(`'${key}'`), key);
      for (const [, hash] of at.matchAll(/\[href="([^"]+)"\]/g)) assert.ok(VIEWS.includes(hash), hash);
    }
  }
});

test('a stand-in names a step of its own page', () => {
  for (const s of FIRST_TOUR) {
    if (s.instead) assert.ok(FIRST_TOUR.some((x) => x.page === s.page && x.id === s.instead), s.id);
  }
});

test('the first tour: seven steps at most, each page once, the [?] last', () => {
  const shown = FIRST_TOUR.filter((s) => !s.instead);
  assert.equal(shown.length, 7);
  assert.deepEqual(shown.map((s) => s.page).filter((p, i, a) => p !== a[i - 1]), ['today', 'train', 'progress']);
  assert.equal(FIRST_TOUR.at(-1).id, 'help');
});

// ---- who sees what --------------------------------------------------------------------------------------------------

test('under 18: no word about calories, a goal weight, body fat or blood results, and no coach (D60)', () => {
  for (const [page, gone] of [['food', ['goal']], ['weight', ['goal', 'energy']], ['measures', ['fat']], ['supplements', ['blood']]]) {
    const all = ids(page, ADULT);
    assert.ok(gone.every((id) => all.includes(id)), page);
    assert.deepEqual(ids(page, CHILD), all.filter((id) => !gone.includes(id)), page);
  }
  assert.deepEqual(ids('coach', CHILD), []);
  assert.equal(pageAfter('progress', { settings: CHILD, now: NOW }).id, 'settings');
  assert.equal(pageAfter('progress', { settings: ADULT, now: NOW }).id, 'coach');
});

test('short leaves out what is marked more; the whole tour ends after Settings and skips the pages that are off', () => {
  const short = patchSettings(ADULT, { tour: { full: false } });
  for (const p of TOUR_PAGES) {
    assert.deepEqual(ids(p.id, short), p.steps.filter((s) => !s.more).map((s) => s.id), p.id);
    assert.ok(ids(p.id, short).length > 0, p.id);
  }
  assert.equal(pageAfter('settings', { settings: ADULT, now: NOW }), null);
  assert.equal(pageAfter('nope', { settings: ADULT, now: NOW }), null);
  const off = patchSettings(ADULT, { activities: { bike: false, machines: false, outdoor: false } });
  assert.equal(pageAfter('create', { settings: off, now: NOW }).id, 'food');
});

test('a route and its tour: the first page only, never a section, an item or a running activity', () => {
  assert.equal(pageOfRoute({ route: 'workouts', query: {} }).id, 'train');
  assert.equal(pageOfRoute({ route: 'ride', query: {} }).id, 'machines');
  assert.equal(pageOfRoute({ route: 'settings', query: { section: 'goals' } }), null);
  assert.equal(pageOfRoute({ route: 'history', id: 'r1', query: {} }), null);
  for (const route of ['train', 'edit', 'summary', 'diagnostics']) assert.equal(pageOfRoute({ route, query: {} }), null);
  assert.equal(tourPage('nope'), null);
});

// ---- the [?] --------------------------------------------------------------------------------------------------------

test('every tab page\'s head has the [?], left of the gear; a page without a tour shows none', () => {
  const head = read('js/ui/page-head.js');
  assert.match(head, /searchButton\(ctx\), tourButton\(ctx\), settingsButton\(ctx\)/);
  assert.match(head, /export const barActions[^\n]*tourButton\(ctx\)|barActions[\s\S]{0,400}tourButton\(ctx\)/);
  for (const view of ['history', 'workouts', 'settings']) assert.match(read(`js/ui/views/${view}.js`), /tourButton\((?:this\.)?ctx\)/, view);
  const app = read('js/app.js');
  for (const p of TOUR_PAGES) for (const r of [p.hash.slice(2), ...p.routes]) assert.match(app, new RegExp(`\\b${r}\\b`), r);
});

test('what is kept: defaults, rubbish in, and a later device that does not begin again', () => {
  assert.deepEqual(mergeSettings({}).tour, TOUR_DEFAULTS);
  assert.deepEqual(validateTour({ button: 0, hint: 'x', full: null, first: 'maybe', seen: -1, hintFrom: NaN, extra: 1 }), TOUR_DEFAULTS);
  assert.deepEqual(validateTour(null), TOUR_DEFAULTS);
  const kept = patchSettings(mergeSettings({}), { tour: { first: 'done', seen: NOW, full: false } });
  assert.deepEqual(kept.tour, { ...TOUR_DEFAULTS, first: 'done', seen: NOW, full: false });
  assert.deepEqual(mergeSettings(JSON.parse(JSON.stringify(kept))).tour, kept.tour);
});

test('the glow: until the first tap, seven days at most, never without the button', () => {
  assert.equal(hintOn(TOUR_DEFAULTS, NOW), true);
  assert.equal(hintOn({ ...TOUR_DEFAULTS, hintFrom: NOW - HINT_DAYS * DAY + 1 }, NOW), true);
  assert.equal(hintOn({ ...TOUR_DEFAULTS, hintFrom: NOW - HINT_DAYS * DAY }, NOW), false);
  assert.equal(hintOn({ ...TOUR_DEFAULTS, seen: NOW }, NOW), false);
  assert.equal(hintOn({ ...TOUR_DEFAULTS, hint: false }, NOW), false);
  assert.equal(hintOn({ ...TOUR_DEFAULTS, button: false }, NOW), false);
});

test('four buttons in Today\'s head: the date above it has a short form', () => {
  assert.equal(greetDateShort(new Date(2026, 11, 24, 18).getTime(), 'en-GB').replace(',', ''), 'Thu 24 Dec');
  assert.match(read('js/ui/views/today.js'), /dataset: \{ short: greetDateShort\(/);
  assert.match(read('css/tour.css'), /content: attr\(data-short\)/);
});

test('reduced motion: nothing moves, a dot stands for the glow', () => {
  const css = read('css/tour.css');
  const still = css.slice(css.indexOf('prefers-reduced-motion'));
  assert.ok(still.length > 0 && /animation: none/.test(still) && /is-hint/.test(still));
  assert.doesNotMatch(css, /env\(/, 'the strips come from --safe-* (D73)');
});

// ---- the bubble -----------------------------------------------------------------------------------------------------

test('the bubble stands beside what it speaks of, inside the screen, and never covers it', () => {
  const sizes = [[320, 648], [412, 915], [768, 1024], [1024, 768], [1280, 800], [648, 320]];
  for (const [w, h] of sizes) {
    const room = { left: 0, top: 0, right: w, bottom: h };
    const bubble = { w: Math.min(320, w - 24), h: 130 };
    for (const size of [[48, 48], [w - 32, 90], [w - 32, 200]]) {
      for (let y = 4; y + size[1] < h - 4; y += 37) {
        for (const x of [8, (w - size[0]) / 2, w - size[0] - 8]) {
          const target = { left: x, top: y, right: x + size[0], bottom: y + size[1] };
          const p = placeBubble({ target, bubble, room });
          const where = `${w}x${h} ${size} at ${x},${y}: ${JSON.stringify(p)}`;
          assert.ok(p.left >= 0 && p.left + bubble.w <= w && p.top >= 0 && p.top + bubble.h <= h, `inside: ${where}`);
          if (p.side === 'over') continue;   // no room on any side: a low screen, a tall card
          const apart = p.left >= p.spot.left + p.spot.width || p.left + bubble.w <= p.spot.left
            || p.top >= p.spot.top + p.spot.height || p.top + bubble.h <= p.spot.top;
          assert.ok(apart, `beside: ${where}`);
          if (h > 500) assert.notEqual(p.side, 'over', where);
        }
      }
    }
  }
});

// ---- words and numbers ----------------------------------------------------------------------------------------------

test('UX §9.75 holds every text of the walkthrough word for word', () => {
  const ux = read('docs/UX_SPEC.md');
  const keys = Object.keys(EN).filter((k) => k.startsWith('tour.') || k.startsWith('rel.r4100.'));
  assert.ok(keys.length > 150);
  const esc = (s) => s.replaceAll('|', '\\|');
  for (const k of keys) assert.ok(ux.includes(`| \`${k}\` | ${[EN, FR, DE].map((D) => esc(D[k])).join(' | ')} |`), k);
});

test('offline: the engine, its tables and its styles are kept; the page loads the styles', () => {
  const sw = read('sw.js');
  for (const f of ['css/tour.css', 'js/core/tours.js', 'js/core/tour-settings.js', 'js/ui/tour.js']) assert.ok(sw.includes(f), f);
  assert.match(read('index.html'), /href="css\/tour\.css"/);
});

test('4.10.0, the newest release: its lines and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.10.0', day: '2026-12-15', lines: 3 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.10\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.10\.0'/);
  for (const D of [EN, FR, DE]) {
    for (const n of [1, 2, 3]) assert.ok(D[`rel.r4100.${n}`]);
    assert.equal(D['rel.r4100.4'], undefined);
  }
});
