// Share pictures (2.3.3; PLAN §1.4 H4): a workout's picture and a challenge's standings picture through the ride
// picture's frame (js/ui/share-picture-layout.js). Checked with a fake measure: 1080 × 1350, every text inside the
// margins and above the footer, the rows that fit and "+ n more", one look (every colour one of PICTURE_COLORS, nothing
// read from a theme), nothing personal (the profile never reaches a model; your row is your sharing nickname or
// "You"), file names, and the canvas path of js/ui/ride-picture.js with a fake document. Fixtures use "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PICTURE, PICTURE_COLORS } from '../js/ui/ride-picture-layout.js';
import { listPictureLayout, slugName, standingsPictureModel, workoutPictureModel }
  from '../js/ui/share-picture-layout.js';
import { workoutPage } from '../js/ui/workouts-model.js';
import { strengthWorkoutById, STRENGTH_LIBRARY } from '../js/core/strength-library.js';
import { createDefinition, standings } from '../js/core/friend-challenge.js';
import { standingsPicture } from '../js/ui/friend-challenge.js';
import { t } from '../js/ui/strings.js';

const measure = (text, f) => Array.from(String(text)).length * f.size * 0.56;
const { width: W, height: H, margin: M } = PICTURE;
const COLORS = new Set(Object.values(PICTURE_COLORS).flat());

function checkLayout(model) {
  const { items, boxes } = listPictureLayout(model, measure);
  assert.equal(items[0].w, W);
  assert.equal(items[0].h, H);
  for (const it of items) {
    if (it.kind === 'text') {
      const w = measure(it.text, it);
      const left = it.align === 'right' ? it.x - w : it.x;
      assert.ok(left >= M - 0.5 && left + w <= W - M + 0.5, `"${it.text}" inside the margins`);
      assert.ok(it.y > 0 && it.y <= H - M, `"${it.text}" on the picture`);
      if (it.y < boxes.footer.y) assert.ok(it.y < boxes.footer.y - 24, `"${it.text}" clear of the footer`);
    }
    for (const c of [it.fill, it.stroke, it.color]) if (c) assert.ok(COLORS.has(c), `colour ${c} is the picture's own`);
  }
  if (boxes.card) assert.ok(boxes.card.y + boxes.card.h <= boxes.footer.y - 40, 'the card stops above the footer');
  return { items, boxes };
}

const texts = (items) => items.filter((i) => i.kind === 'text').map((i) => i.text);

test('a library workout\'s picture: WORKOUT, its name, about how long, every exercise with its dose', () => {
  const w = strengthWorkoutById(STRENGTH_LIBRARY[0].id);
  const page = workoutPage(w, { equipment: null, defaults: {}, units: 'metric' });
  const name = t(`sw.${w.id}.name`);
  const model = workoutPictureModel(page, { name });
  const n = page.blocks.flatMap((b) => b.items).length;
  assert.equal(model.rows.length, n);
  assert.ok(model.rows.every((r) => r.main && r.sub && !r.value));
  assert.match(model.line, /min/);
  assert.equal(model.fileName, `momentum-workout-${slugName(name, 'workout')}.png`);
  const { items, boxes } = checkLayout(model);
  const all = texts(items);
  assert.ok(all.includes(t('spic.workout.over').toUpperCase()));
  const shown = boxes.rows.length;
  assert.ok(shown >= Math.min(n, 8), `${shown} of ${n} rows`);
  if (shown < n) assert.ok(all.includes(t('share.more', { n: n - shown })));
  assert.ok(all.includes(model.rows[0].main));
});

test('a long workout: the rows that fit, then "+ n more"; a long name in two lines', () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({ lead: null, main: `Exercise number ${i + 1} with a long name`,
    sub: '3 × 12 · 60 s rest', value: null, you: false }));
  const model = { kind: 'workout', overline: 'Workout', name: 'Sam\'s very long upper body and core workout for Fridays',
    line: 'About 45 min · 16 exercises · 48 sets', rows, title: 'x', fileName: 'x.png' };
  const { items, boxes } = checkLayout(model);
  assert.ok(boxes.rows.length >= 6 && boxes.rows.length <= 10);
  assert.ok(texts(items).includes(t('share.more', { n: 16 - boxes.rows.length })));
  assert.ok(boxes.title.h > 100, 'two lines');
});

test('a challenge\'s standings picture: rank, name, value, "as of" and the medal; your nickname or "You"', () => {
  const today = '2026-12-03';
  const def = createDefinition({ n: 'Push-up week', x: 'reps', mv: 'push-up', v: 100, md: 'goal', f: today, days: 7 },
    { today, rand: () => 0.5 });
  const entry = { def, pid: 'p-sam00001', own: true, joinedAt: 0,
    friends: [{ pid: 'p-sam00002', by: 'Sam', v: 80, d: '2026-12-02' }, { pid: 'p-sam00003', by: '', v: 20, d: today }] };
  const progress = { value: 100, today, pct: 1, medal: 'gold' };
  const words = standingsPicture(entry, progress, standings(entry, progress));
  assert.deepEqual(words.rows.map((r) => [r.rank, r.name, r.value]),
    [[1, t('fch.you'), t('fch.val.reps', { n: 100 })], [2, 'Sam', t('fch.val.reps', { n: 80 })],
      [3, t('fch.friend'), t('fch.val.reps', { n: 20 })]]);
  assert.match(words.rows[0].sub, new RegExp(t('fch.medal.gold')));
  assert.match(words.rows[1].sub, new RegExp(t('fch.medal.silver')));
  const model = standingsPictureModel(words);
  assert.ok(model.overline.startsWith(t('spic.standings.over')));
  assert.equal(model.fileName, 'momentum-standings-push-up-week.png');
  assert.equal(model.rows[0].you, true);
  const json = JSON.stringify(model);
  for (const field of ['pid', 'p-sam', 'joinedAt', 'weight', 'ftp', 'birth']) assert.ok(!json.includes(field), field);
  const { items, boxes } = checkLayout(model);
  assert.equal(boxes.rows.length, 3);
  assert.ok(texts(items).includes('Sam'));
  assert.ok(items.some((i) => i.kind === 'rect' && i.fill === PICTURE_COLORS.surface3), 'your row stands out');
});

test('the layout reads no theme itself (3.7.1: the caller passes the palette), and the same model gives the same items', () => {
  const model = standingsPictureModel({ name: 'Plank week', dates: '1–7 Dec', line: 'Workouts · Race',
    rows: [{ rank: 1, name: 'Sam', sub: 'today', value: '3 workouts' }] });
  const a = JSON.stringify(listPictureLayout(model, measure));
  globalThis.document = { documentElement: { dataset: { theme: 'light' } } };
  try {
    assert.equal(JSON.stringify(listPictureLayout(model, measure)), a);
  } finally {
    delete globalThis.document;
  }
});

test('slugName: accents dropped, letters and digits, a fallback', () => {
  assert.equal(slugName('Haut du corps 20', 'w'), 'haut-du-corps-20');
  assert.equal(slugName('Übungen für Sam', 'w'), 'ubungen-fur-sam');
  assert.equal(slugName('💪💪', 'workout'), 'workout');
});

test('ride-picture.js draws a list picture on a 1080 × 1350 canvas (fake document)', async () => {
  const { renderPicture } = await import('../js/ui/ride-picture.js');
  const calls = [];
  const g = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (k === 'measureText' ? (s) => ({ width: String(s).length * 20 })
      : (...args) => { calls.push(k); return { addColorStop() {} }; })),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const canvas = { getContext: () => g };
  const doc = { createElement: () => canvas, documentElement: {}, getElementById: () => null };
  const model = standingsPictureModel({ name: 'Plank week', dates: '1–7 Dec', line: 'Workouts · Race',
    rows: [{ rank: 1, name: 'Sam', sub: 'today', value: '3 workouts' }] });
  const { listPictureLayout: layout } = await import('../js/ui/share-picture-layout.js');
  const out = renderPicture(model, doc, layout);
  assert.equal(out.width, 1080);
  assert.equal(out.height, 1350);
  assert.ok(calls.filter((c) => c === 'fillText').length >= 5);
});
