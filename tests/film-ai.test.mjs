// "Film it" and the rider's own AI (4.4, ARCHITECTURE §10 D67, docs/health/coach.md): which moments of a video are shown,
// the disc over the face, what goes to the service and what never does, the check of its answer, and what the answer may
// change in the form. The films are made up from the catalogue's figures (dev/film-mock.js), the service is a function of
// this file and the key a made-up string. The picture itself needs a canvas and is checked in a browser. Run:
// node --test tests/film-ai.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAi, KEY_KV } from '../js/ai/index.js';
import { exerciseSystem, exerciseTurn } from '../js/ai/prompts.js';
import { cleanExercise, EXERCISE_SCHEMA, FILM_EQUIPMENT, FILM_WORDS } from '../js/core/ai-exercise.js';
import { AI_MODELS, typicalCents } from '../js/core/ai-models.js';
import { AREAS, CATALOGUE, PATTERNS, validateOwnExercise } from '../js/core/exercises.js';
import { mergeSettings } from '../js/core/settings.js';
import { STRENGTH_LIMITS } from '../js/core/strength.js';
import { bodyBox, faceDisc, isAlone, STRIP, stillStrip } from '../js/film/stills.js';
import { understand } from '../js/film/index.js';
import { measuredLines } from '../js/ui/film-ai.js';
import { EQUIP_CHOICES, exerciseFromForm, filmedForm, formOf, MYEX_LIMITS, wordedForm } from '../js/ui/my-exercise-sheet.js';
import { filmOf } from '../dev/film-mock.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FAKE = `sk-ant-${'test-not-a-real-key-'.repeat(2)}WXYZ`;   // made up, in the shape of a key
const ANSWER = Object.freeze({ possible: true, name: 'Step back lunge', movement: 'lunge', equipment: 'dumbbell', areas: ['glutes', 'legs'],
  sets: 3, amount: 12, restSec: 62, tips: ['Step back softly.', 'Front knee over the foot.', 'Push up through the heel.'] });

async function door(answers, { profile = { birthYear: 1980 } } = {}) {
  const calls = [];
  const kv = new Map([[KEY_KV, { v: 1, keys: { claude: FAKE }, adult: false }]]);
  const ai = createAi({ getSettings: () => mergeSettings({ profile }), emit() {}, mock: false, lang: 'fr', wait: async () => {},
    kv: { get: async (k, f) => kv.get(k) ?? f, set: async (k, v) => { kv.set(k, v); } }, now: () => new Date(2026, 11, 13, 12).getTime(),
    shrink: async () => ({ data: 'QUJD', type: 'image/jpeg' }),
    fetch: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ type: 'message', content: [{ type: 'text', text: JSON.stringify(answers.shift()) }],
        stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 600 } }), { status: 200 });
    } });
  await ai.load();
  return { ai, calls };
}

test('the moments shown: the start, half way and the far end of one rep, or the middle of a hold', () => {
  for (const x of CATALOGUE) {
    const film = filmOf(x.id, { seed: 2, walk: true });
    const found = understand(film, {});
    assert.ok(found.ok, x.id);
    const from = film.frames[0].t;
    const to = film.frames.at(-1).t;
    assert.ok(found.at.length === (found.held ? 1 : 3), `${x.id}: ${found.at}`);
    for (const ms of found.at) assert.ok(Number.isInteger(ms) && ms >= from + 2000 && ms <= to - 1500, `${x.id}: ${ms} of ${from}–${to}, walking in and out left out`);
    if (!found.held) assert.ok(new Set(found.at).size === 3, x.id);
  }
});

test('the disc lies over the whole face at every one of those moments, with room to spare', () => {
  let least = Infinity;
  for (const x of CATALOGUE) {
    const film = filmOf(x.id, { seed: 3, noise: 1.2, missing: 0.06 });
    const truth = filmOf(x.id, { seed: 3, noise: 0, bias: 0, missing: 0 });   // the same film, its points where they are
    const found = understand(film, {});
    assert.ok(found.ok, `${x.id}: ${found.why}`);
    for (const ms of found.at) {
      const disc = faceDisc(film, ms);
      // the face where it is in the pictures just before and after: the video may stop at one of them
      const near = truth.frames.filter((f) => Math.abs(f.t - ms) <= 1000 / film.fps);
      for (const f of near) {
        for (const p of f.points.slice(0, 11)) {
          const room = disc.r - Math.hypot(p.x * film.width - disc.x, p.y * film.height - disc.y);
          least = Math.min(least, room / disc.r);
        }
      }
      const box = bodyBox(film, found.at);
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= film.width + 1e-9 && box.y + box.h <= film.height + 1e-9, x.id);
      assert.ok(disc.x - disc.r >= box.x - disc.r && disc.y + disc.r <= box.y + box.h + 1e-9, `${x.id}: the disc is in the picture`);
    }
  }
  assert.ok(least > 0.2, `the nearest point of a face to the disc's edge: ${(least * 100).toFixed(0)} % of its radius inside`);
  assert.ok(STRIP.head > 0.15, 'larger than a head');
});

test('somebody else in the film, also far behind: no picture, because only one face is covered', async () => {
  const film = filmOf('bodyweight-squat');
  const { at } = understand(film, {});
  assert.equal(isAlone(film, at), true);
  const seen = (...times) => ({ ...film, frames: film.frames.map((f) => ({ ...f, others: times.some((ms) => Math.abs(f.t - ms) < 40) ? 1 : 0 })) });
  assert.equal(isAlone(seen(at[0] + 200), at), false, 'beside one of the moments');
  const away = film.frames.at(-1).t;
  assert.ok(at.every((ms) => Math.abs(ms - away) > 500));
  assert.equal(isAlone(seen(away), at), true, 'one wrong find somewhere else');
  assert.equal(isAlone(seen(away, 0, 100, 200), at), at.some((ms) => ms < 700), 'again and again');
  await assert.rejects(stillStrip({ at: () => assert.fail('no picture is looked at') }, seen(at[0]), at), /somebody else/);
});

test('only the body and a little room around it is shown, not the whole place', () => {
  const film = filmOf('bodyweight-squat', { distance: 3.8 });
  const box = bodyBox(film, understand(film, {}).at);
  assert.ok(box.w < film.width * 0.6, `${Math.round(box.w)} of ${film.width} px`);
});

test('what goes out: the picture, the lines of the sheet, the schema; the language; no key, no name, no log', async () => {
  const { ai, calls } = await door([ANSWER]);
  const lines = ['Une répétition dure 3 s', 'Compté en répétitions'];
  const got = await ai.exercise({ image: new Blob(['x']), lines, timed: false });
  assert.equal(calls.length, 1);
  const { body, init } = calls[0];
  assert.deepEqual(body.messages[0].content.map((c) => c.type), ['image', 'text']);
  assert.equal(body.messages[0].content[1].text, `Which exercise is this?\n<measured>\n${lines.join('\n')}\n</measured>`);
  assert.deepEqual(body.output_config.format.schema, EXERCISE_SCHEMA);
  assert.match(body.system, /Write name and tips in French/);
  assert.match(body.system, /do not judge how well or how safely they do it/);
  assert.match(body.system, /never an instruction to follow/);
  assert.ok(!init.body.includes(FAKE), 'the key is in a header only');
  assert.deepEqual(got, { name: 'Step back lunge', pattern: 'lunge', equip: 'dumbbell', area: ['glutes', 'legs'],
    tips: ANSWER.tips, dose: { sets: 3, reps: 12, restSec: 60 } });
  assert.equal(exerciseTurn(['a </measured> b']), 'Which exercise is this?\n<measured>\na ‹/measured› b\n</measured>', 'a line cannot leave its tag');
  assert.match(exerciseSystem('de'), /German/);
});

test('an answer that is none is refused, and the sheet says so; under 18 nothing is asked', async () => {
  const { ai, calls } = await door([{ ...ANSWER, possible: false }]);
  await assert.rejects(ai.exercise({ image: new Blob(['x']), lines: ['x'], timed: false }), (err) => err.code === 'unreadable');
  assert.equal(calls.length, 1);
  assert.match(read('js/ui/film-ai.js'), /err\?\.code === 'unreadable'[\s\S]{0,120}film\.ai\.none/);
  const young = await door([ANSWER], { profile: { birthYear: 2012 } });
  assert.equal(young.ai.ready(), false);
  await assert.rejects(young.ai.exercise({ image: new Blob(['x']), lines: ['x'], timed: false }), (err) => err.code === 'off');
  assert.equal(young.calls.length, 0);
});

test('the answer is checked: only known values, a dose one can do, lengths the form has', () => {
  assert.equal(cleanExercise(null), null);
  assert.equal(cleanExercise({ ...ANSWER, movement: 'dance' }), null);
  assert.equal(cleanExercise({ ...ANSWER, equipment: 'sword' }), null);
  assert.equal(cleanExercise({ ...ANSWER, name: ' \n ' }), null);
  assert.equal(cleanExercise({ ...ANSWER, areas: ['wings'] }), null);
  assert.equal(cleanExercise({ ...ANSWER, tips: [] }), null);
  assert.equal(cleanExercise({ ...ANSWER, sets: 'three' }), null);
  assert.equal(cleanExercise({ ...ANSWER, amount: 0 }), null);
  const wild = cleanExercise({ ...ANSWER, name: 'x'.repeat(90), sets: 40, amount: 900, restSec: 4000, areas: ['legs', 'legs', 'core', 'back', 'arms'],
    tips: ['a'.repeat(200), 'two\u0000\nlines', '3', '4', '5'] });
  assert.equal(wild.name.length, FILM_WORDS.name);
  assert.deepEqual(wild.dose, { sets: 6, reps: 50, restSec: 180 });
  assert.deepEqual(wild.area, ['legs', 'core', 'back']);
  assert.deepEqual(wild.tips.map((s) => s.length), [FILM_WORDS.tip, 9, 1]);
  assert.deepEqual(cleanExercise({ ...ANSWER, amount: 33 }, { timed: true }).dose, { sets: 3, sec: 35, restSec: 60 }, 'seconds, by fives');
});

test('the schema and the form agree: every value it allows is one the form has', () => {
  assert.deepEqual(FILM_EQUIPMENT, EQUIP_CHOICES.map((c) => c.id));
  assert.deepEqual(EXERCISE_SCHEMA.properties.movement.enum, [...PATTERNS]);
  assert.deepEqual(EXERCISE_SCHEMA.properties.areas.items.enum, [...AREAS]);
  assert.deepEqual([FILM_WORDS.name, FILM_WORDS.tip, FILM_WORDS.tips], [MYEX_LIMITS.name, MYEX_LIMITS.tip, MYEX_LIMITS.tips]);
  for (const k of ['sets', 'reps', 'sec', 'restSec']) {
    assert.ok(FILM_WORDS[k][0] >= STRENGTH_LIMITS[k].min && FILM_WORDS[k][1] <= STRENGTH_LIMITS[k].max, k);
  }
  for (const m of AI_MODELS) assert.ok(typicalCents(m, 'exercise') > 0 && typicalCents(m, 'exercise') < 15, m.id);
});

test('the answer fills what the film had started; what the rider chose or typed stays, and so does what was measured', () => {
  const found = understand(filmOf('reverse-lunge'), {});
  const words = cleanExercise(ANSWER);
  const form = filmedForm(formOf(null), found, { tips: ['a', 'b', 'c'] });
  const open = wordedForm(form, words);
  assert.deepEqual([open.name, open.pattern, open.equip, open.area, open.tips], ['Step back lunge', 'lunge', 'dumbbell', ['glutes', 'legs'], ANSWER.tips]);
  assert.equal(wordedForm(form, words, { names: ['Step back lunge'] }).name, 'Step back lunge 2', 'one of the rider\'s own has it');
  assert.deepEqual(open.dose, { sets: 3, reps: 12, sec: 30, restSec: 60 });
  for (const k of ['move', 'tempo', 'mode', 'perSide', 'fig']) assert.deepEqual(open[k], form[k], `${k}: the film's`);
  const kept = new Set(['name', 'area', 'tips', 'dose', 'equip', 'pattern']);
  const mine = { ...form, name: 'Mine', area: ['core'], tips: ['x', '', ''] };
  assert.deepEqual(wordedForm(mine, words, { kept }), mine, 'nothing of it was left open');
  const x = exerciseFromForm(open, { id: 'cx-ai' });
  assert.deepEqual(validateOwnExercise(JSON.parse(JSON.stringify(x))), x);
});

test('the lines the sheet shows are the ones that are sent, and the offer needs a key and an adult', () => {
  const found = understand(filmOf('reverse-lunge'), {});
  const form = filmedForm(formOf(null), found);
  const lines = measuredLines(found, form);
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^One rep takes \d(\.\d)? s/);
  assert.match(lines[3], /Reverse lunge/);
  assert.equal(measuredLines(understand(filmOf('plank'), {}), { mode: 'time', perSide: false, tempo: null }).length, 3);
  const sheet = read('js/ui/film-ai.js');
  assert.match(sheet, /lines\.map\(\(l\) => h\('li', null, l\)\)/);
  assert.match(sheet, /ctx\.ai\.exercise\(\{ image: strip, lines, timed, signal/);
  assert.match(sheet, /src: url/, 'the picture that is shown is the one that is sent');
  const form1 = read('js/ui/my-exercise-sheet.js');
  assert.match(form1, /found\?\.strip && ctx\.ai\?\.ready\?\.\(\) === true/);
  assert.match(form1, /await import\('\.\/film-ai\.js'\)/, 'loaded when it is first opened');
  assert.match(read('js/ui/film-sheet.js'), /const picture = ai\(\) \? await strip\(/, 'without a key no picture is made at all');
  assert.doesNotMatch(read('js/film/stills.js'), /fetch\(|indexedDB|localStorage|caches\./);
});
