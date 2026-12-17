// 4.17.0, words that fit and nothing you are making gets lost: the forms that ask before they throw changes away and come
// back after a reload, where a workout is used, a plan that is over, one name per page, German and French words and
// decimals, New workout on Train's kind pages. Invented data only.
// Run: node --test tests/b-words-4-17-0.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { FEATURES } from '../js/core/feature-map.js';
import { FEATURE_WORDS } from '../js/core/search-words.js';
import { STRINGS as de } from '../js/i18n/de.js';
import { STRINGS as en } from '../js/i18n/en.js';
import { STRINGS as fr } from '../js/i18n/fr.js';
import { usedIn } from '../js/core/my-plans.js';
import { PLANS, defaultDays, newPlanState, sessionKey } from '../js/core/plans.js';
import * as D from '../js/core/workout-draft.js';
import { FORM_STORE_KEY, formsUnsaved, guardForm, keepForm, keptForm, openForm, usedInText, whenFormsClose } from '../js/ui/form-guard.js';
import { formOf, revivedForm } from '../js/ui/my-exercise-sheet.js';
import { draftSig, planCardModel, planEndTitle, planRowValue, revivedEdit } from '../js/ui/training-plan.js';
import { revivedDraft } from '../js/ui/workout-editor.js';
import { fakeStorage } from './fakes/fake-dom.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 17, 18, 0).getTime();
const HOUR = 3600_000;
const json = (v) => JSON.parse(JSON.stringify(v));
const settle = () => new Promise((resolve) => setImmediate(resolve));

// ---- B14 nothing you are making gets lost ------------------------------------------------------------------------

test('a form is kept in this tab for 6 hours, the newest four, and never throws', () => {
  const store = fakeStorage();
  keepForm('plan', { name: 'Sam' }, { store, now: NOW });
  assert.deepEqual(keptForm('plan', { store, now: NOW + HOUR }), { name: 'Sam' });
  assert.equal(keptForm('bike', { store, now: NOW }), null);
  assert.equal(keptForm('plan', { store, now: NOW + 6 * HOUR }), null);
  for (let i = 0; i < 5; i += 1) keepForm(`f${i}`, { i }, { store, now: NOW + i + 1 });
  assert.equal(keptForm('plan', { store, now: NOW + 9 }), null, 'the oldest went');
  assert.equal(keptForm('f1', { store, now: NOW + 9 }).i, 1);
  for (let i = 0; i < 5; i += 1) keepForm(`f${i}`, null, { store, now: NOW + 9 });
  assert.equal(store.getItem(FORM_STORE_KEY), null, 'nothing kept, nothing stored');
  store.setItem(FORM_STORE_KEY, '{broken');
  assert.equal(keptForm('plan', { store, now: NOW }), null);
  assert.doesNotThrow(() => keepForm('plan', {}, { store: { getItem() { throw new Error('blocked'); } }, now: NOW }));
});

test('an open form with changes holds the update back, and says when it closes', () => {
  let changes = null;
  let closed = 0;
  whenFormsClose(() => { closed += 1; });
  const guard = guardForm(() => changes);
  assert.equal(formsUnsaved(), false);
  changes = {};
  assert.equal(formsUnsaved(), true);
  guard.end();
  assert.equal(formsUnsaved(), false);
  assert.equal(closed, 1);
  whenFormsClose(null);
  const app = read('js/app.js');
  assert.match(app, /if \(formsUnsaved\(\)\) \{[^\n]*\n\s+updateOffered = false;\n\s+return false;/, 'a Reload tapped over a form waits');
  assert.match(app, /whenFormsClose\(\(\) => \{\n\s+if \(update\.available && !updateOffered\) setTimeout\(maybeOfferUpdate,/);
});

test('openForm: closed by the rider with changes it asks; Keep editing opens it again, Discard lets it go', async () => {
  const asked = [];
  const opened = [];
  let answer;
  const ctx = { ui: { sheet: (content, opts) => { opened.push(opts); return (reason) => opts.onClose(reason ?? 'close'); },
    confirm: (o) => { asked.push(o.title); return new Promise((resolve) => { answer = resolve; }); } } };
  let changes = null;
  let shown = 0;
  const open = () => openForm(ctx, {}, { title: 'x' }, { changes: () => changes, onShow: () => { shown += 1; } });
  open();
  opened.at(-1).onClose('back');
  assert.equal(asked.length, 0, 'nothing changed, nothing asked');
  for (const reason of ['back', 'drag', 'scrim', 'escape']) {
    changes = {};
    open();
    const before = opened.length;
    opened.at(-1).onClose(reason);
    assert.equal(asked.at(-1), 'Discard your changes?');
    answer(false);
    await settle();
    assert.equal(opened.length, before + 1, `${reason}: kept, so open again`);
    assert.equal(formsUnsaved(), true);
    opened.at(-1).onClose(reason);
    answer(true);
    await settle();
    assert.equal(opened.length, before + 1);
    assert.equal(formsUnsaved(), false, 'let go');
  }
  assert.equal(asked.length, 8);
  const close = open();
  close('saved');
  assert.equal(asked.length, 8, 'saved: no question');
  assert.ok(shown > 8);
  for (const f of ['my-exercise-sheet', 'supplements-sheets', 'outdoor-workout-sheets']) assert.match(read(`js/ui/${f}.js`), /close = openForm\(ctx, /, f);
});

test('what was kept is read back: the own exercise, the bike workout, the training plan', () => {
  const form = { ...formOf(null), name: 'Chair push-up', area: ['chest'], equip: 'chair' };
  assert.deepEqual(json(revivedForm(json(form))), json(form));
  assert.equal(revivedForm('x'), null);
  assert.equal(revivedForm({ name: 'a', equip: 'sofa', area: [3] }).equip, 'none');

  const start = D.blankDraft();
  const draft = { ...start, name: 'Long Sunday', steps: [D.newStep({ base: 8, levels: 16 })] };
  const back = revivedDraft(json({ draft, start, isNew: true }), { base: 8, levels: 16 });
  assert.equal(D.isDirty(back.draft, draft), false);
  assert.equal(D.isDirty(back.draft, back.start), true);
  assert.equal(back.isNew, true);
  assert.equal(revivedDraft(null), null);
  assert.equal(revivedDraft({ draft: { steps: 3 }, start }), null);

  const plan = { id: null, name: 'Sam', from: null, weeks: [[{ spec: { kind: 'easy', min: 20 }, key: null }], [{ spec: { kind: 'steady', min: 45 }, key: 'w2r1' }]] };
  const edit = { draft: plan, start: draftSig({ name: '', weeks: [] }), follow: false, back: { overview: 'start' }, copyOf: null, err: 'name' };
  assert.deepEqual(revivedEdit(json(edit)), { ...edit, err: null });
  assert.equal(revivedEdit({ ...edit, draft: { ...plan, weeks: [[{ spec: { kind: 'fly' } }]] } }), null);
  assert.equal(revivedEdit(undefined), null);
});

test('deleting a workout says where it is used', () => {
  const lib = {
    combos: [{ name: 'Morning', parts: [{ type: 'strength', id: 'sw-a' }, { type: 'outdoor', sport: 'run', sec: 600, wid: 'ow-a' }] }, { name: '', parts: [{ type: 'bike', id: 'my-a' }] }],
    plans: [{ name: 'My week', entries: [{ what: { type: 'strength', id: 'sw-a' } }, { what: { type: 'strength', id: 'sw-a' } }, { what: { type: 'outdoor', id: 'ow-a' } }] }],
    rideplans: [{ name: 'Spring', weeks: [[{ kind: 'easy', min: 20 }, { kind: 'mine', id: 'my-a', min: 30 }]] }],
  };
  const ctx = { library: { get: () => lib } };
  assert.equal(usedInText(ctx, 'strength', 'sw-a'), 'Used in: Morning, My week', 'each once');
  assert.equal(usedInText(ctx, 'outdoor', 'ow-a'), 'Used in: Morning, My week');
  assert.equal(usedInText(ctx, 'bike', 'my-a'), 'Used in: My session, Spring', 'one without a name');
  assert.equal(usedInText(ctx, 'strength', 'sw-b'), undefined, 'not used: no line');
  assert.equal(usedInText({}, 'strength', 'sw-a'), undefined);
  lib.plans = ['a', 'b', 'c'].map((name) => ({ name, entries: lib.plans[0].entries }));
  assert.equal(usedInText(ctx, 'strength', 'sw-a'), 'Used in: Morning, a, b …');
  assert.deepEqual(usedIn(null, 'bike', 'x'), []);
  for (const f of ['views/workout', 'workout-editor', 'outdoor-workout-sheets']) assert.match(read(`js/ui/${f}.js`), /body: usedInText\(ctx, '(?:strength|bike|outdoor)', \w+\.id\)/, f);
  assert.match(read('js/ui/outdoor-workout-sheets.js'), /toast\?\.\(t\('ow\.deleted'\), !gone \? \{\} : \{ action: \{ label: t\('common\.undo'\)/);
});

test('a plan whose rides were mostly skipped is over, not complete, and at 0 rides there is nothing to share', () => {
  assert.equal(planEndTitle({ done: 0, total: 12 }), 'Plan over');
  assert.equal(planEndTitle({ done: 5, total: 12 }), 'Plan over');
  assert.equal(planEndTitle({ done: 6, total: 12 }), 'Plan complete');
  assert.equal(planEndTitle({ done: 12, total: 12 }), 'Plan complete — every ride done!');
  const p = PLANS[0];
  const keys = p.weeks.flatMap((rides, w) => rides.map((_, i) => sessionKey(w + 1, i + 1)));
  const state = { ...newPlanState(p.id, { start: new Date(NOW), days: defaultDays(3) }), skipped: keys };
  assert.equal(planCardModel({ state, now: NOW }).title, 'Plan over', 'the card says it too');
  assert.match(planRowValue(state, NOW), / · Plan over$/, 'and Create\'s row');
  const src = read('js/ui/training-plan.js');
  assert.match(src, /st\.done > 0 && h\('button', \{ class: 'btn btn--ghost', type: 'button', dataset: \{ fk: 'plan-done-share' \}/);
});

// ---- B13 words that fit ------------------------------------------------------------------------------------------

test('one name per page: the tiles of All features and Train\'s door say what the page\'s title says', () => {
  const label = (id) => FEATURES.find((f) => f.id === id).label;
  assert.equal(label('create'), 'train.create');
  assert.equal(label('history'), 'prog.title');
  assert.match(read('js/ui/views/workouts.js'), /fk: 'create', lead: this\.thumb\(\[\], 'edit'\), title: t\('train\.create'\)/);
  for (const [l, dict] of [['en', en], ['fr', fr], ['de', de]]) {
    assert.ok(dict['rplan.none'].includes(`› ${dict['train.create']},`), `${l}: the calendar's hint names the door`);
    assert.equal(dict['today.create'], undefined);
  }
  // the old names are still found
  const [enC, frC, deC] = FEATURE_WORDS.create;
  const [enH, frH, deH] = FEATURE_WORDS.history;
  assert.match(enC, /\bplans\b/);
  assert.match(frC, /Plans/);
  assert.match(deC, /Pläne/);
  assert.match(enH, /\bhistory\b/);
  assert.match(frH, /Historique/);
  assert.match(deH, /Verlauf/);
});

test('French and German: a session is an enchaînement, a Kombi-Training; short words in narrow places', () => {
  assert.equal(fr['sw.st-yoga-flow.name'], 'Flow de yoga');
  assert.ok(fr['combo.emptyList'].includes(fr['sw.st-yoga-flow.name']), 'the help names a workout by its name');
  assert.ok(fr['today.createSub'].includes('enchaînements, séances'));
  assert.ok(de['today.createSub'].includes('Kombi-Trainings, Workouts'));
  assert.equal(fr['train.kind.strength'], 'Renfo');
  assert.equal(de['set.bike.kcal.hr'], 'Puls');
  assert.equal(de['hist.month.activities'], 'Aktiv');
  for (const k of ['set.bike.power.help', 'set.bike.power.warn', 'set.power.bikeWarn']) {
    assert.ok(de[k].includes(`„${de['set.bike.power.estimate']}“`) && !de[k].includes('Schätzung'), k);
  }
  assert.equal(de['wopt.repSets'], 'Wiederholungs\u00ADsätze');
  assert.match(read('js/ui/views/settings.js'), /classList\.toggle\('list-row--long', !!r\.sub && String\(r\.value \?\? ''\)\.length > 11\)/);
});

test('Settings writes the weight and the storage size with the language\'s decimal sign', () => {
  const script = 'globalThis.location = { protocol: "http:", search: "?lang=de", href: "http://localhost/?lang=de" }; globalThis.document = {};'
    + 'Object.defineProperty(globalThis, "navigator", { value: { languages: ["de-DE"], language: "de-DE" }, configurable: true });'
    + 'const S = await import(\'./js/ui/views/settings.js\');'
    + 'console.log(JSON.stringify([S.weightText(76.3), S.weightText(76), S.formatBytes(4_900_000), S.formatBytes(640_000)]));';
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), ['76,3 kg', '76 kg', '4,9 MB', '640 KB']);
});
