// "Film it" in the form of your own exercise (4.4, ARCHITECTURE §10 D67, UX_SPEC §7.77): what a video fills in and what it
// leaves alone, what is stored (the movement, its pace, `move: null` once it is taken away), the pace's steps, the size
// and the speed a video is read at, the made-up film of localhost, and the words: every reason has its own. The films are
// made up from the catalogue's figures (dev/film-mock.js); the sheet itself is checked in a browser. Run:
// node --test tests/film-ui.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, t } from '../js/ui/strings.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { CATALOGUE, PATTERNS, exerciseById, validateOwnExercise } from '../js/core/exercises.js';
import { PACE, equipChoiceOf, exerciseFromForm, filmedForm, formOf, LOOKS_LIKE, MYEX_LIMITS, namesake, paceStep } from '../js/ui/my-exercise-sheet.js';
import { madeUpFilm } from '../js/ui/film-sheet.js';
import { FilmError, paceFor, pacer, READ, smallSize } from '../js/film/camera.js';
import { understand, WHY } from '../js/film/index.js';
import { define } from '../js/figure/rig.js';
import { filmOf } from '../dev/film-mock.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tipsOf = (found) => [1, 2, 3].map((i) => t(`ex.${found.like[0].id}.cue.${i}`));
const seen = (id, o) => {
  const found = understand(filmOf(id, o), {});
  assert.ok(found.ok, `${id}: ${found.why}`);
  return found;
};

/** A movement the catalogue does not have: one knee up and both arms overhead. */
function kneeUp() {
  const base = { x: 0, y: 51.2, shN: 0, shF: 0, el: 10, hipN: 0, kneeN: 6, hipF: 0, kneeF: 6 };
  define({ id: 'mv-test-knee-up', dur: 3000, focus: [], props: [{ type: 'floor' }],
    keys: [[0, base], [0.5, { ...base, shN: 170, shF: 168, el: 8, hipN: 102, kneeN: 95 }]] });
  return seen('mv-test-knee-up', { tempo: { down: 1.5, up: 1.5, hold: 1 } });
}

test('a video fills the form: the movement and its pace, and the nearest exercise\'s areas, dose, sides and tips', () => {
  const found = seen('reverse-lunge');
  const like = exerciseById('reverse-lunge');
  const form = filmedForm(formOf(null), found, { tips: tipsOf(found) });
  assert.equal(found.like[0].id, 'reverse-lunge');
  assert.ok(found.close);
  assert.deepEqual([form.pattern, form.mode, form.perSide, form.fig], ['lunge', 'reps', true, like.fig]);
  assert.deepEqual(form.area, like.area);
  assert.equal(form.equip, equipChoiceOf(like));
  assert.deepEqual(form.dose, { sets: like.dose.sets, reps: like.dose.reps, sec: 30, restSec: like.dose.restSec });
  assert.deepEqual(form.tips, tipsOf(found), 'three tips, as the catalogue has them');
  assert.equal(form.name, 'Reverse lunge 2', 'the app has a Reverse lunge already');
  const x = exerciseFromForm({ ...form, name: 'Step back' }, { id: 'cx-film' });
  assert.deepEqual(x.move, found.move);
  assert.deepEqual(x.tempo, found.tempo);
  assert.equal(x.pattern, 'lunge');
  assert.equal(x.fig, like.fig, 'older versions of the app draw the nearest one');
  assert.deepEqual(validateOwnExercise(JSON.parse(JSON.stringify(x))), x, 'what is stored is valid as it is');
});

test('what the rider chose already stays, whatever the video looks like', () => {
  const found = seen('reverse-lunge');
  const mine = { ...formOf(null), name: 'Knee down', area: ['core'], equip: 'kettlebell', props: [], tips: ['Slowly', '', ''],
    dose: { sets: 5, reps: 6, sec: 30, restSec: 90 } };
  const kept = new Set(['name', 'area', 'equip', 'tips', 'dose']);
  const form = filmedForm(mine, found, { kept, tips: tipsOf(found) });
  for (const k of ['name', 'area', 'equip', 'props', 'tips', 'dose']) assert.deepEqual(form[k], mine[k], k);
  assert.deepEqual([form.pattern, form.perSide], ['lunge', true], 'the rest comes from the video');
  assert.deepEqual(form.move, found.move);
});

test('a name to start from: numbered, as the app has that exercise; a long one is cut at a word; typed ones stay', () => {
  const found = seen('reverse-lunge');
  const nameOf = (names, o = {}) => filmedForm({ ...formOf(null), name: o.name ?? '' }, found, { names, kept: new Set(o.kept) }).name;
  assert.equal(nameOf(['reverse lunge 2', 'Reverse lunge 3']), 'Reverse lunge 4', 'two of the rider\'s own are there');
  assert.equal(nameOf([], { name: 'Squat 2' }), 'Reverse lunge 2', 'filmed again: the first suggestion goes');
  assert.equal(nameOf([], { name: 'Mine', kept: ['name'] }), 'Mine');
  for (const [lang, dict] of Object.entries({ EN, FR, DE })) {
    const all = CATALOGUE.map((x) => dict[`ex.${x.id}.name`]);
    for (const n of all) {
      const s = namesake(n, all);
      assert.ok(s.length <= MYEX_LIMITS.name && s.endsWith(' 2'), `${lang}: ${s}`);
      const words = s.slice(0, -2);
      assert.ok(n === words || (n.startsWith(words) && /^\s/.test(n.slice(words.length))), `${lang}: ${n} is cut at a word: ${s}`);
    }
  }
  assert.equal(namesake('A very long exercise name with (words in brackets)'), 'A very long exercise name with 2');
});

test('a movement the catalogue does not have: no equipment and no tips are borrowed, and its areas are a start', () => {
  const found = kneeUp();
  assert.equal(found.close, false);
  const form = filmedForm(formOf(null), found, { tips: tipsOf(found) });
  const movement = (p) => t(LOOKS_LIKE.includes(p) ? `myex.pattern.${p}` : `film.pattern.${p}`);
  assert.equal(form.name, movement(form.pattern), 'no other exercise\'s name: only the movement\'s');
  assert.equal(filmedForm({ ...formOf(null), pattern: 'stretch' }, found, { kept: new Set(['pattern']) }).name, 'Stretch', 'the movement the rider chose');
  assert.deepEqual([form.equip, form.props, form.tips], ['none', [], ['', '', '']]);
  assert.equal(form.perSide, true, 'one leg works: each side');
  assert.ok(form.area.length > 0);
  const x = exerciseFromForm({ ...form, name: 'Knee up', pattern: 'core', area: ['core', 'legs'] }, { id: 'cx-knee' });
  assert.equal(x.pattern, 'core', 'the movement the rider says it is');
  assert.deepEqual(x.area, ['core', 'legs']);
  assert.ok(x.move);
});

test('a pose that is held is counted in seconds, and has no pace', () => {
  const found = seen('plank');
  assert.ok(found.held);
  const form = filmedForm({ ...formOf(null), mode: 'reps' }, found, { kept: new Set(['mode']), tips: tipsOf(found) });
  assert.equal(form.mode, 'time', 'reps of a pose that does not move: no');
  assert.equal(form.dose.sec, exerciseById('plank').dose.sec);
  const x = exerciseFromForm({ ...form, name: 'My plank' }, { id: 'cx-plank' });
  assert.equal(x.mode, 'time');
  assert.equal(x.tempo.down + x.tempo.up, 0);
});

test('take the figure away, and the exercise says so for the other devices; one never filmed says nothing', () => {
  const found = seen('push-up');
  const filmed = exerciseFromForm({ ...filmedForm(formOf(null), found), name: 'Down and up' }, { id: 'cx-a' });
  const form = formOf(filmed);
  assert.deepEqual(form.move, filmed.move, 'opened again it has its movement');
  const without = exerciseFromForm({ ...form, move: null, tempo: null }, { id: 'cx-a', prev: filmed });
  assert.ok(Object.hasOwn(without, 'move'));
  assert.equal(without.move, null);
  assert.ok(!Object.hasOwn(without, 'tempo'));
  const again = exerciseFromForm(formOf(without), { id: 'cx-a', prev: without });
  assert.equal(again.move, null, 'and goes on saying it');
  const never = exerciseFromForm({ ...formOf(null), name: 'By hand' }, { id: 'cx-b' });
  assert.ok(!Object.hasOwn(never, 'move') && !Object.hasOwn(never, 'tempo'));
});

test('the sets, reps and rest of the form are stored for every exercise of your own', () => {
  const form = { ...formOf(null), name: 'By hand', dose: { sets: 4, reps: 12, sec: 45, restSec: 75 } };
  assert.deepEqual(exerciseFromForm(form, { id: 'cx-d' }).dose, { sets: 4, reps: 12, sec: null, restSec: 75 });
  assert.deepEqual(exerciseFromForm({ ...form, mode: 'time' }, { id: 'cx-d' }).dose, { sets: 4, reps: null, sec: 45, restSec: 75 });
  const old = exerciseFromForm({ ...form, dose: undefined }, { id: 'cx-d', prev: { dose: { sets: 2, reps: 9, sec: null, restSec: 30 }, mode: 'reps' } });
  assert.equal(old.dose.sets, 2, 'a form without them keeps what was there');
});

test('the pace moves by half a second, by a tenth below one', () => {
  const up = (v, l = PACE.way) => paceStep(v, 1, l);
  const down = (v, l = PACE.way) => paceStep(v, -1, l);
  assert.deepEqual([up(1), up(2.5), up(0.9), up(0.3), up(1.2)], [1.5, 3, 1, 0.4, 1.5]);
  assert.deepEqual([down(2), down(1.5), down(1), down(0.5), down(1.2)], [1.5, 1, 0.9, 0.4, 1]);
  assert.equal(down(PACE.way.min), PACE.way.min);
  assert.equal(up(PACE.way.max), PACE.way.max);
  assert.equal(down(0, PACE.hold), 0);
  for (let v = PACE.way.min, n = 0; v < PACE.way.max; v = up(v), n += 1) assert.ok(up(v) > v && n < 60, `on from ${v}`);
});

test('the made-up film belongs to a page of this computer', () => {
  const at = (hostname, search) => madeUpFilm({ hostname, search });
  assert.deepEqual(at('localhost', '?film=push-up&filmo={"people":2}'), { id: 'push-up', o: { people: 2 } });
  assert.deepEqual(at('127.0.0.1', '?film=plank&filmo={oops'), { id: 'plank', o: {} });
  assert.equal(at('localhost', '?x=1'), null);
  for (const host of ['didierduval.github.io', 'localhost.example.com', '192.168.1.4', '']) assert.equal(at(host, '?film=push-up'), null, host);
  assert.equal(madeUpFilm(undefined), null);
  assert.doesNotMatch(read('sw.js'), /film-mock/, 'the released app never has it');
});

test('a video is looked at small, and no faster than the phone can follow', () => {
  assert.deepEqual(smallSize(1920, 1080), [720, 406]);
  assert.deepEqual(smallSize(1080, 1920), [406, 720]);
  assert.deepEqual(smallSize(640, 360), [640, 360], 'never larger than it is');
  assert.deepEqual(smallSize(3, 3), [4, 4]);
  assert.equal(paceFor(4), READ.fastest, 'a quick one: twice as fast as it was filmed');
  assert.ok(paceFor(60) > 0.9 && paceFor(60) <= 1.05, 'about as fast as life at 60 ms a picture');
  assert.equal(paceFor(2000), READ.slowest);
  for (const ms of [5, 20, 50, 90, 200]) assert.ok(paceFor(ms) >= paceFor(ms + 10));
  const speed = (ms, gap, n = 60) => {
    const pace = pacer();
    let v = 0;
    for (let i = 0; i < n; i += 1) v = pace(ms, gap);
    return v;
  };
  assert.equal(speed(5, 1 / 15), READ.fastest);
  assert.ok(Math.abs(speed(60, 1 / 15) - 1) < 0.06);
  assert.ok(speed(5, 0.2) < 0.7, 'pictures left out on the way: slower, however quick the tracker is');
  assert.ok(speed(5, 0.2) >= READ.slowest);
  const err = new FilmError('load', new Error('x'));
  assert.deepEqual([err.name, err.why, err instanceof Error], ['FilmError', 'load', true]);
});

test('every reason, step, tip and movement has its words, in plain sentences', () => {
  for (const why of [...WHY, 'open', 'load', 'device', 'hand']) {
    const line = STRINGS[`film.no.${why}`];
    assert.equal(typeof line, 'string', why);
    assert.ok(line.length <= 140, `${why}: ${line.length} characters`);
  }
  const sheet = read('js/ui/film-sheet.js');
  for (const [, keys] of sheet.matchAll(/TIPS = Object\.freeze\(\[([^\]]+)\]/g)) {
    for (const [, k] of keys.matchAll(/'(\w+)'/g)) assert.equal(typeof STRINGS[`film.tip.${k}`], 'string', k);
  }
  for (const step of ['open', 'load', 'read', 'make']) assert.equal(typeof STRINGS[`film.busy.${step}`], 'string', step);
  for (const p of PATTERNS) assert.equal(typeof STRINGS[LOOKS_LIKE.includes(p) ? `myex.pattern.${p}` : `film.pattern.${p}`], 'string', p);
  const own = read('js/ui/my-exercise-sheet.js') + sheet;
  const keys = new Set([...own.matchAll(/'(film\.[\w.]+)'/g)].map((m) => m[1]));
  assert.ok(keys.size > 20);
  for (const k of keys) assert.equal(typeof STRINGS[k], 'string', k);
});

test('the sheet promises only what is so: the video stays here, and the app does not judge the movement', () => {
  assert.match(STRINGS['film.private'], /on this device only\. It does not keep it and sends it nowhere\./);
  assert.match(STRINGS['film.copies'], /cannot tell whether a movement is done well or is safe/);
  const sources = ['js/ui/film-sheet.js', 'js/film/camera.js', 'js/film/index.js'].map(read).join('\n');
  assert.doesNotMatch(sources, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|indexedDB|localStorage|caches\./, 'nothing of it is sent or kept');
  assert.match(read('js/film/camera.js'), /URL\.revokeObjectURL\(url\)/);
});

test('UX §9.69 holds every word of it, in the code\'s order and in three languages; §7.77 and D67 are written', () => {
  const ux = read('docs/UX_SPEC.md');
  const from = ux.indexOf('\n### 9.69 ') + 1;
  const part = ux.slice(from, ux.indexOf('\n### ', from));
  const rows = [...part.matchAll(/^\| `([\w.]+)` \| (.+?) \| (.+?) \| (.+?) \|$/gm)].map((m) => m.slice(1));
  const keys = Object.keys(STRINGS).filter((k) => k.startsWith('film.') || /^rel\.r4(40|50|51)\./.test(k));
  assert.deepEqual(rows.map((r) => r[0]), [...keys, 'ai.know.sent']);
  for (const [k, en, fr, de] of rows) assert.deepEqual([en, fr, de], [EN[k], FR[k], DE[k]], k);
  assert.match(ux, /^### 7\.77 Film it \(4\.4, ARCHITECTURE §10 D67\)$/m);
  assert.match(read('docs/ARCHITECTURE.md'), /^- \*\*D67 Film it: /m);
});

// D67: the part that finds the body in a real video (tests/film-tracker.test.mjs)
test('the body tracker comes with the first video, and the help says so before it', async () => {
  const { openTracker, SIZE_MB } = await import('../js/film/tracker.js');
  assert.equal(typeof openTracker, 'function');
  assert.match(read('js/film/camera.js'), /\(await import\('\.\/tracker\.js'\)\)\.openTracker/);
  const sheet = read('js/ui/film-sheet.js');
  assert.match(sheet, /t\('film\.first', \{ size: SIZE_MB \}\)/);
  assert.match(sheet, /trackerIsHere\(\)\.then\(\(here\) => \{ first\.hidden = here; \}\)/, 'only until it is here');
  for (const words of [EN, FR, DE]) for (const k of ['film.first', 'film.busy.load']) assert.match(words[k], /\{size\}/);
  assert.ok(SIZE_MB > 1 && SIZE_MB < 40);
});
