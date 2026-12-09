// 3.6.1 (UX §7.65): the resume sheets said « Séance inachevée du Aujourd’hui, 11:20 » and „Unfertiges Workout vom
// Heute, 11:20“ — inlineDay lowered only the English "Today" / "Yesterday", and "du {day}" / "vom {day}" only fit a date.
// French and German now give the day and time in parentheses; the day words are lowered in every language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inlineDay, recoveryText } from '../js/ui/sheets.js';
import { strengthRecoveryText } from '../js/ui/train-controller.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fill = (tpl, p) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(p[k]));
const NN = ' ';

test('3.6.1: French and German give the day and time in parentheses (no « du Aujourd’hui », „vom Heute“)', () => {
  const run = { clock: '11:20', name: 'Gainage 10', n: 1, count: 5, time: '0:28' };
  assert.equal(fill(FR['run.recover.body'], { ...run, day: 'aujourd’hui' }),
    'Séance inachevée (aujourd’hui, 11:20) — Gainage 10 · exercice 1 sur 5 · 0:28.');
  assert.equal(fill(FR['run.recover.body'], { ...run, day: 'lun. 7 déc.' }),
    'Séance inachevée (lun. 7 déc., 11:20) — Gainage 10 · exercice 1 sur 5 · 0:28.', 'a date reads right too');
  assert.equal(fill(DE['run.recover.body'], { ...run, day: 'heute', name: 'Core 10' }),
    'Unfertiges Workout (heute, 11:20) — Core 10 · Übung 1 von 5 · 0:28.');
  const ride = { clock: '18:12', time: '23:41', distance: '11,25 km', kcal: '238' };
  assert.equal(fill(FR['recover.body'], { ...ride, day: 'hier' }), 'Sortie inachevée (hier, 18:12) — 23:41 · 11,25 km · 238 kcal.');
  assert.equal(fill(DE['recover.body'], { ...ride, day: 'gestern' }),
    'Unfertige Fahrt (gestern, 18:12) — 23:41 · 11,25 km · 238 kcal.');
  for (const d of [FR, DE]) {
    for (const k of ['recover.body', 'run.recover.body']) assert.doesNotMatch(d[k], /\b(du|vom) \{day\}/, k);
  }
  assert.match(EN['run.recover.body'], /^Unfinished workout from \{day\}, \{clock\} — /, 'English keeps "from today"');
  assert.match(EN['recover.body'], /^Unfinished ride from \{day\}, \{clock\} — /);
});

test('3.6.1: inlineDay lowers today and yesterday in the app\'s language as well as in English; a date stays', () => {
  assert.deepEqual([inlineDay('Today'), inlineDay('Yesterday'), inlineDay('Mon 24 Nov')], ['today', 'yesterday', 'Mon 24 Nov']);
  for (const src of [read('js/ui/sheets.js'), read('js/ui/train-controller.js')]) {
    assert.match(src, /const days = \['Today', 'Yesterday', t\('day\.today'\), t\('day\.yesterday'\)\];\n\s+return days\.includes\(label\) \? label\.toLowerCase\(\) : label;/);
  }
  assert.deepEqual([FR['day.today'], FR['day.yesterday'], DE['day.today'], DE['day.yesterday']].map((w) => w.toLowerCase()),
    ['aujourd’hui', 'hier', 'heute', 'gestern'], 'the words it lowers');
  const now = Date.UTC(2026, 11, 9, 12, 0);   // noon UTC: the same local day in any usual time zone
  assert.match(strengthRecoveryText({ startedAt: now - 20 * 60_000, savedAt: now }, { now }).body,
    /^Unfinished workout from today, /);
  assert.match(recoveryText({ startedAt: now - 20 * 60_000, savedAt: now }, { now }).body, /^Unfinished ride from today, /);
});

test('3.6.1: the release, its line in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.6.1', day: '2026-12-09', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.equal(typeof d['rel.r361.1'], 'string');
    assert.equal(d['rel.r361.2'], undefined);
  }
  assert.ok(FR['rel.r361.1'].includes(`«${NN}Séance inachevée (aujourd’hui, 11:20)${NN}»`));
  assert.ok(FR['rel.r361.1'].includes(`«${NN}Reprendre là où tu t’étais arrêté${NN}?${NN}»`));
  assert.ok(DE['rel.r361.1'].includes('„Unfertiges Workout (heute, 11:20)“ statt „vom Heute“'));
  assert.match(read('docs/UX_SPEC.md'), /\n- \*\*3\.6\.1\.\*\* The resume sheets /);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.6\.1';/);
  assert.match(read('sw.js'), /const VERSION = '3\.6\.1';/);
});
