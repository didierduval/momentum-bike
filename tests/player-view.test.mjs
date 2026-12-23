// The player screen (2.0 H7; UX_SPEC §5.16, PLAN §4.7): js/ui/views/train.js's pure helpers — the window's layout,
// what the stage's figure does in each phase, alternating items, the bar of work sets, the question before a save —
// and the Workout options sheet's values, rows, settings patches and engine options (js/ui/workout-options-sheet.js);
// plus the rules the view must keep as source: finishing and discarding only through ctx.train, the system Back through
// createBackGuard, words only from H8's keys, tokens only in css/player.css. The words themselves are H8's
// (js/ui/strength-live.js, tests/strength-ui-logic.test.mjs). Run: node --test tests/player-view.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dom from '../js/ui/dom.js';
import { STRINGS } from '../js/ui/strings.js';
import {
  PLAYER_ACTIONS, PLAYER_VIEW_RULES, barSegments, figureMode, finishQuestion, frameLayout, holdFinishButton, isAlternating,
  keyAction, sheetSettled, stageIsDone,
} from '../js/ui/views/train.js';
import {
  WORKOUT_OPTION_IDS, applyWorkoutOption, engineOptionsFor, workoutOptionPatch, workoutOptionSpecs, workoutOptionValues,
} from '../js/ui/workout-options-sheet.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const VIEW = read('js/ui/views/train.js');
const SHEET = read('js/ui/workout-options-sheet.js');
const CSS = read('css/player.css');

// ---- a small fake DOM: enough for dom.js's h(), icon() and holdButton() ------------------------------------------------

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }
}

class FakeEl extends EventTarget {
  constructor(tag) {
    super();
    this.nodeType = 1;
    this.tagName = tag;
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c), toggle: (c, on = !cls.has(c)) => (on ? cls.add(c) : cls.delete(c)),
    };
    const props = new Map();
    this.style = { setProperty: (k, v) => props.set(k, String(v)), getPropertyValue: (k) => props.get(k) ?? '' };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'class') for (const c of String(v).split(/\s+/).filter(Boolean)) this.classList.add(c);
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  hasAttribute(k) { return this.attrs.has(k); }

  removeAttribute(k) { this.attrs.delete(k); }

  get id() { return this.getAttribute('id') ?? ''; }

  appendChild(n) {
    this.childNodes.push(n);
    n.parentNode = this;
    return n;
  }

  after(n) {
    const list = this.parentNode?.childNodes;
    if (!list) return;
    list.splice(list.indexOf(this) + 1, 0, n);
    n.parentNode = this.parentNode;
  }

  remove() {
    const list = this.parentNode?.childNodes;
    if (list) list.splice(list.indexOf(this), 1);
    this.parentNode = null;
  }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  /** '.a-class' only, depth first. */
  querySelector(sel) {
    for (const n of this.childNodes) {
      if (n.nodeType !== 1) continue;
      if (n.classList.contains(sel.slice(1))) return n;
      const deep = n.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }

  getBoundingClientRect() { return { left: 0, top: 0, right: 300, bottom: 56, width: 300, height: 56 }; }
}

const fakeDocument = {
  createElement: (tag) => new FakeEl(tag),
  createElementNS: (ns, tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
};

/** Run `fn({ frames, clock })` with the fake document, a manual animation frame and a manual performance.now(). */
function withFakeDom(fn) {
  const keep = { doc: globalThis.document, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  const frames = [];
  const clock = { now: 0 };
  globalThis.document = fakeDocument;
  globalThis.requestAnimationFrame = (cb) => frames.push(cb);
  globalThis.cancelAnimationFrame = () => {};
  Object.defineProperty(globalThis.performance, 'now', { value: () => clock.now, configurable: true, writable: true });
  try {
    return fn({ frames, clock });
  } finally {
    if (keep.doc === undefined) delete globalThis.document;
    else globalThis.document = keep.doc;
    globalThis.requestAnimationFrame = keep.raf;
    globalThis.cancelAnimationFrame = keep.caf;
    delete globalThis.performance.now;   // back to the prototype's now()
  }
}

/** A primary touch pointer event on `target`. */
function pointer(target, type, id = 1) {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { pointerId: id, isPrimary: true, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
  target.dispatchEvent(e);
  return e;
}

// ---- the layout ------------------------------------------------------------------------------------------------------

test('frameLayout: portrait, landscape from 700 × 520, short windows under 560 px, the pop-up view under 360 px', () => {
  const cases = [
    [390, 844, 'portrait'], [412, 915, 'portrait'], [360, 640, 'portrait'], [600, 900, 'portrait'],
    [844, 390, 'landscape'], [915, 412, 'landscape'], [740, 360, 'landscape'], [1024, 520, 'landscape'],
    [412, 430, 'compact'], [360, 400, 'compact'], [455, 412, 'compact'], [640, 400, 'compact'], [1024, 559, 'compact'],
    [360, 320, 'popup'], [844, 340, 'popup'], [300, 200, 'popup'],
  ];
  for (const [width, height, want] of cases) assert.equal(frameLayout({ width, height }), want, `${width} × ${height}`);
  assert.equal(frameLayout(), 'portrait', 'no size yet: the phone in portrait');
  assert.equal(frameLayout({ width: NaN, height: -1 }), 'portrait');
  assert.equal(PLAYER_VIEW_RULES.tallMinH, 700, 'the 144 px Done from 700 px tall, 120 under');
});

// ---- the stage's figure ------------------------------------------------------------------------------------------------

test('figureMode: a set plays, a pause freezes it mid-rep, everything else shows the start pose (PLAN §8.1)', () => {
  const m = (phase, extra = {}) => ({ phase, state: 'running', paused: false, stage: { ex: 'push-up', done: false }, ...extra });
  for (const phase of ['reps', 'auto', 'timed']) {
    assert.equal(figureMode(m(phase)), 'play', phase);
    assert.equal(figureMode(m(phase, { state: 'paused', paused: true })), 'freeze', `${phase} paused`);
    assert.equal(figureMode(m(phase), 'compact'), 'start', `${phase}: the short windows' 96 px still`);
    assert.equal(figureMode(m(phase), 'popup'), 'start', `${phase}: the pop-up view`);
    assert.equal(figureMode(m(phase), 'landscape'), 'play', `${phase} in landscape`);
  }
  for (const phase of ['ready', 'lead', 'waiting', 'switch', 'rest']) assert.equal(figureMode(m(phase)), 'start', phase);
  assert.equal(figureMode(m('timeUp')), 'freeze', 'a timed set at 0:00 stays where it stopped');
  assert.equal(figureMode(m('done')), null, 'the end shows the check');
  assert.equal(figureMode(m('reps', { stage: { ex: 'push-up', done: true } })), null);
  assert.equal(figureMode(m('reps', { stage: { ex: null } })), null, 'no exercise, no figure');
  assert.equal(figureMode({ phase: null }), null, 'the S0 stub model');
  assert.equal(figureMode(null), null);
});

test('the stage is the Done block\'s own target, behind the same 600 ms debounce (PLAN §4.7 "same debounce")', () => {
  const m = (phase, action, extra = {}) => ({ phase, state: 'running', stage: { ex: 'push-up', tap: action },
    done: { kind: 'done', action, enabled: true, primary: true }, ...extra });
  assert.equal(stageIsDone(m('reps', 'completeSet')), true, 'a rep set');
  assert.equal(stageIsDone(m('waiting', 'go')), true, 'a set waiting for Start');
  assert.equal(stageIsDone(m('timeUp', 'completeSet')), true, '"Time · tap Done"');
  assert.equal(stageIsDone(m('timed', null, { done: { kind: 'doneEarly', action: 'completeSet', primary: false } })), false,
    'a timed set: Done early is a deliberate tap');
  assert.equal(stageIsDone(m('ready', null, { done: { kind: 'startNow', action: 'skip', primary: true } })), false);
  assert.equal(stageIsDone(m('reps', 'completeSet', { state: 'paused' })), false, 'paused');
  assert.equal(stageIsDone(m('reps', 'completeSet', { done: { action: 'completeSet', enabled: false } })), false);
  assert.equal(stageIsDone(m('reps', 'go', { done: { action: 'completeSet', enabled: true } })), false,
    'the stage only ever repeats the block\'s action');
  assert.equal(stageIsDone({ phase: null, done: null, stage: null }), false, 'the S0 stub model');
  assert.equal(stageIsDone(null), false);
  // one guard for both: the stage's tap goes through tapDone, no debounce of its own
  assert.match(VIEW, /const tapStage = \(\) => \{ if \(stageIsDone\(lastModel\)\) tapDone\(\); \};/);
  assert.match(VIEW, /stage\.addEventListener\('click', tapStage\);/);
  assert.doesNotMatch(VIEW, /const tapStage = dom\.tapGuard\(/, 'no debounce of its own');
  assert.match(VIEW, /doneBtn\.addEventListener\('click', tapDone\);\n\s+earlyBtn\.addEventListener\('click', tapDone\);/,
    'the block and Done early share it too');
});

test('isAlternating: an each-side exercise played as one set mirrors every other loop', () => {
  assert.equal(isAlternating({ kind: 'work', ex: 'reverse-lunge', side: null }), true, "the 7-minute circuit's lunge");
  assert.equal(isAlternating({ kind: 'work', ex: 'dead-bug', side: null }), true);
  assert.equal(isAlternating({ kind: 'work', ex: 'bird-dog', side: null }), true);
  assert.equal(isAlternating({ kind: 'work', ex: 'reverse-lunge', side: 'L' }), false, 'a side of its own');
  assert.equal(isAlternating({ kind: 'work', ex: 'side-plank', side: 'R' }), false);
  assert.equal(isAlternating({ kind: 'work', ex: 'push-up', side: null }), false, 'not an each-side exercise');
  assert.equal(isAlternating({ kind: 'rest', ex: null, side: null }), false);
  assert.equal(isAlternating(null), false);
});

// ---- the bar ---------------------------------------------------------------------------------------------------------

test('barSegments: one segment per work step — done, skipped, the current one, the next ones', () => {
  const steps = [
    { i: 0, kind: 'prep' }, { i: 1, kind: 'work' }, { i: 2, kind: 'rest' }, { i: 3, kind: 'work' }, { i: 4, kind: 'rest' },
    { i: 5, kind: 'work' }, { i: 6, kind: 'switch' }, { i: 7, kind: 'work' },
  ];
  const sets = [{ i: 1, status: 'done' }, { i: 3, status: 'skipped' }];
  assert.deepEqual(barSegments(steps, sets, { phase: 'work', index: 5 }), ['done', 'skipped', 'current', 'next']);
  assert.deepEqual(barSegments(steps, sets, { phase: 'await', index: 7 }), ['done', 'skipped', 'next', 'current']);
  assert.deepEqual(barSegments(steps, [...sets, { i: 5, status: 'partial' }], { phase: 'rest', index: 6 }),
    ['done', 'skipped', 'done', 'next'], 'a rest: no current segment; a partly held set counts as done');
  assert.deepEqual(barSegments(null, null, null), []);
  assert.deepEqual(barSegments([null, 7, { i: 1, kind: 'work' }], [null], {}), ['next']);
});

// ---- saving ----------------------------------------------------------------------------------------------------------

test('finishQuestion: nothing done → Keep going · Discard; under a minute → Discard · Save; else the plain question', () => {
  const nothing = finishQuestion({ doneSets: 0, activeSec: 300, clockSec: 300 });
  assert.equal(nothing.kind, 'nothing');
  assert.deepEqual(nothing.buttons.map((b) => [b.id, b.danger]), [['keep', false], ['discard', true]]);
  const short = finishQuestion({ doneSets: 2, activeSec: 45, clockSec: 45 });
  assert.equal(short.kind, 'short');
  assert.deepEqual(short.buttons.map((b) => [b.id, b.danger]), [['discard', true], ['save', false]]);
  const save = finishQuestion({ doneSets: 7, activeSec: 760, clockSec: 760 });
  assert.equal(save.kind, 'save');
  assert.deepEqual(save.buttons.map((b) => b.id), ['keep', 'save']);
  for (const q of [nothing, short, save]) {
    assert.equal(typeof q.title, 'string');
    assert.ok(q.title.length > 0);
    for (const b of q.buttons) assert.ok(typeof b.label === 'string' && b.label.length > 0, b.id);
  }
  assert.equal(finishQuestion(null).kind, 'nothing');
});

test('Hold to finish: one text in the label — "Keep holding to finish…" while held, the hint after an early release', () => {
  withFakeDom(({ clock }) => {
    const btn = holdFinishButton(dom, STRINGS['hold.label']);
    const label = btn.querySelector('.btn__label');
    assert.equal(label.textContent, STRINGS['hold.label'], 'the label has its words before holdButton() takes it');
    assert.equal(holdFinishButton(dom, '').querySelector('.btn__label').textContent, STRINGS['hold.label'], 'S0 stub model');
    const dispose = dom.holdButton(btn, { ms: PLAYER_VIEW_RULES.holdMs, onDone: () => {} });
    assert.equal(label.childNodes.filter((n) => n.nodeType === 3).length, 1, 'holdButton() adds no second text node');
    pointer(btn, 'pointerdown');
    assert.ok(btn.classList.contains('is-holding'));
    assert.equal(label.textContent, STRINGS['hold.holding'], 'not "Hold to finishKeep holding to finish…"');
    clock.now = 500;
    pointer(btn, 'pointerup');
    assert.equal(label.textContent, STRINGS['hold.early'], 'released early: the hint alone');
    dispose();
    assert.equal(label.textContent, STRINGS['hold.label']);
  });
  // the paused sheet builds it so, and nothing writes into the label afterwards
  assert.match(VIEW, /const holdBtn = holdFinishButton\(dom, lastModel\?\.pausedSheet\?\.hold\?\.label\);/);
  assert.doesNotMatch(VIEW, /createTextNode\(/);
  assert.doesNotMatch(VIEW, /holdText/);
});

test('the paused sheet takes no press for the Pause debounce after it opens (a double tap on Pause)', () => {
  // 390 × 844: Pause is the control at y 772–836 and the sheet's last row, "Skip this exercise", opens at 780–828;
  // in landscape the side sheet's row opens over Pause too — the second tap of a double tap skipped the exercise
  assert.equal(sheetSettled(1000, 1000), false);
  assert.equal(sheetSettled(1000, 1180), false, 'a double tap\'s second tap');
  assert.equal(sheetSettled(1000, 1000 + PLAYER_VIEW_RULES.tapMs - 1), false);
  assert.equal(sheetSettled(1000, 1000 + PLAYER_VIEW_RULES.tapMs), true);
  assert.equal(sheetSettled(null, 5000), false);
  assert.equal(sheetSettled(1000, NaN), false);
  // the guard: on the sheet's panel, capture phase, both the press (a hold would start) and the click
  assert.match(VIEW, /const openedAt = performance\.now\(\);\n\s+const early = \(ev\) => \{\n\s+if \(sheetSettled\(openedAt, performance\.now\(\)\)\) return;\n\s+ev\.preventDefault\(\);\n\s+ev\.stopPropagation\(\);/);
  assert.match(VIEW, /for \(const type of \['pointerdown', 'click'\]\) \{\n\s+panel\?\.addEventListener\(type, early, \{ capture: true \}\);\n\s+disposers\.push\(/);
  assert.match(VIEW, /const panel = headEl\.closest\?\.\('\.sheet'\) \?\? null;/);
});

test('desktop keys: Space Pause, Enter Done, → Skip, ← Back — also on a control a pointer pressed, not on one reached by Tab', () => {
  const el = (matches) => ({ closest: (sel) => (sel.split(/,\s*/).some((s) => matches.includes(s)) ? {} : null) });
  const key = (k, extra = {}) => ({ key: k, target: el([]), ...extra });
  assert.equal(keyAction(key(' ')), 'pause');
  assert.equal(keyAction(key('Spacebar')), 'pause');
  assert.equal(keyAction(key('Enter')), 'done');
  assert.equal(keyAction(key('ArrowRight')), 'skip');
  assert.equal(keyAction(key('ArrowLeft')), 'back');
  assert.equal(keyAction(key('a')), null);
  assert.equal(keyAction(key('Tab')), null);
  for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'defaultPrevented']) assert.equal(keyAction(key(' ', { [mod]: true })), null, mod);
  // the Done block just clicked keeps the focus: Space still pauses (it logged the next set)
  const button = el(['button']);
  assert.equal(keyAction({ key: ' ', target: button }), 'pause', 'a clicked button keeps the focus, not the keys');
  assert.equal(keyAction({ key: 'ArrowRight', target: button }), 'skip');
  assert.equal(keyAction({ key: ' ', target: button }, { tabbed: true }), null, 'reached by Tab: its own Space');
  assert.equal(keyAction({ key: 'Enter', target: el(['[role="switch"]']) }, { tabbed: true }), null);
  assert.equal(keyAction({ key: ' ', target: el(['input']) }), null, 'typing');
  assert.equal(keyAction({ key: 'Enter', target: el(['textarea']) }, { tabbed: true }), null);
  assert.equal(keyAction(null), null);
  // the wiring: Tab marks the focus as the keyboard's, a pointer press clears it; a handled key is prevented
  assert.match(VIEW, /listen\(globalThis\.document, 'pointerdown', \(\) => \{ tabbed = false; \}, \{ capture: true \}\);/);
  assert.match(VIEW, /if \(ev\.key === 'Tab'\) tabbed = true;/);
  assert.match(VIEW, /const action = keyAction\(ev, \{ tabbed \}\);\n\s+if \(!action\) return;\n\s+ev\.preventDefault\(\);/);
});

test('the player finishes and discards only through ctx.train, never on the engine (H5, D36)', () => {
  assert.ok(!PLAYER_ACTIONS.includes('finish') && !PLAYER_ACTIONS.includes('discard'));
  assert.deepEqual([...PLAYER_ACTIONS].sort(), ['addRest', 'addWork', 'back', 'completeSet', 'go', 'keepRest',
    'keepWork', 'pause', 'resume', 'skip', 'skipExercise', 'undoSkip']);   // 3.4 keepRest: a changed rest for the rest
  // of the workout; 3.6 addWork, keepWork: − / + on a timed set and its next sets
  const code = VIEW.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\b(engine|strength)\??\.(finish|discard)\b/, 'no ctx.strength.finish() / discard()');
  assert.match(code, /ctx\.train\?\.finish\?\.\(\)/);
  assert.match(code, /ctx\.train\?\.discard\?\.\(\)/);
  assert.match(code, /if \(!PLAYER_ACTIONS\.includes\(action\)/, 'a model action is checked before it runs');
});

test('the system Back: createBackGuard on #/train, armed while live, released when the workout stops, disposed', () => {
  assert.match(VIEW, /import \{ createBackGuard \} from '\.\.\/back-guard\.js';/);
  assert.match(VIEW, /createBackGuard\(\{ href: '#\/train', onBack \}\)/);
  assert.match(VIEW, /if \(isLive\(engine\?\.state\)\) guard\.arm\(\);/);
  assert.match(VIEW, /if \(isLive\(p\?\.state\)\) guard\.arm\(\);\n\s+else guard\.release\(\);/);
  assert.match(VIEW, /offs\.push\(\(\) => guard\.dispose\(\)\);/);
});

test("the view draws H8's model: strength-live imported as a namespace, its keys and the app's shared ones only", () => {
  assert.match(VIEW, /import \* as live from '\.\.\/strength-live\.js';/, 'the S0 stub can never break the link step');
  for (const name of ['playerModel', 'createPlayerLoop', 'targetText']) assert.match(VIEW, new RegExp(`live\\.${name}\\(`));
  const keys = (src) => [...src.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1]);
  const allowed = /^(sp\.|wopt\.|play\.|common\.|short\.|hold\.label$)/;   // 3.4 play.*: the player's new words
  for (const k of [...keys(VIEW), ...keys(SHEET)]) assert.match(k, allowed, k);
  for (const tpl of VIEW.matchAll(/`([^`]*)`/g)) assert.doesNotMatch(tpl[1], /\b(kg|lb)\b/, 'no unit in a template');
  assert.doesNotMatch(VIEW, /\.toFixed\(/, 'no toFixed in a view');
  assert.doesNotMatch(VIEW, /new Intl\./);
});

test('css/player.css: tokens only (no colour literal), the 144 px Done, rings and controls of PLAN §4.7', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b/, 'no hex colour');
  assert.doesNotMatch(code, /\brgba?\(\s*\d/, 'no rgb() literal: rgb(var(--…-rgb) / a) only');
  assert.match(code, /--sp-done-h: 144px/);
  assert.match(code, /\.sp\[data-tall="0"\] \{ --sp-done-h: 120px; --sp-ring: 180px; \}/);
  assert.match(code, /--sp-done-h: 112px/, 'landscape');
  assert.match(code, /--sp-done-h: 104px/, 'short windows');
  assert.match(code, /--sp-done-h: 88px/, 'the pop-up view');
  assert.match(code, /\.sp-stage \{[^}]*background: var\(--c-stage\)/, 'the knockout outline is drawn in --c-stage');
});

test('the stage\'s figure box is 86 % of the stage, whatever css/figure.css says about figure hosts', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const FIG_CSS = read('css/figure.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const INDEX = read('index.html');
  // figure.css comes after player.css and makes every host relative: one class would lose to it (the box was the
  // SVG's default 300 × 225, small on a 400 px stage and cut on a 71 px one)
  assert.ok(INDEX.indexOf('css/figure.css') > INDEX.indexOf('css/player.css'), 'figure.css is linked after player.css');
  assert.match(FIG_CSS, /\.fig-host \{ position: relative; \}/);
  assert.match(code, /\.sp-stage > \.sp-stage__fig \{ position: absolute; inset: 7%; \}/, 'two classes beat .fig-host');
  assert.doesNotMatch(code, /(^|\n)\.sp-stage__fig \{/, 'no one-class rule for the box');
});

test('landscape keeps the controls on screen: the away\'s did row over the stage, the timer beside Done early, links in ⋯', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  // the waiting screen after an away with its did row ran 5 px past 844 × 390 (35 px past 740 × 360)
  assert.match(code, /\.sp\[data-layout="landscape"\]:not\(\[data-screen="rest"\]\) \.sp-did \{ grid-column: 1; grid-row: 1 \/ -1; align-self: end; z-index: 1;/);
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-did \{ grid-row: 7; \}/, 'a rest\'s did row stays in the column');
  // a timed set's stacked timer and Done early (140 px) ran 22 px past 740 × 360
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-act \{ flex-direction: row; align-items: stretch; \}/);
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-timer \{ flex: 1 1 0px; min-width: 0; \}/);
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-early \{ flex: 0 1 auto; width: auto; max-width: 50%;/);
  // the get-ready ran 11 px past 740 × 360 (21 px past 844 × 390 under ?lang=qps): under 400 px tall its links stay in
  // ⋯ (as in short windows)
  assert.match(code, /@media \(max-height: 399\.98px\) \{ \.sp\[data-layout="landscape"\]\[data-screen="ready"\] \.sp-links \{ display: none; \} \}/);
  // a short window's get-ready with its lines (the first workouts) ran 13 px past 360 × 400, and a set after an away
  // with its "what you did" row 4 px: the 88 px block there (a rest's did row keeps the block)
  assert.match(code, /\.sp\[data-layout="compact"\]:is\(:has\(\.sp-notes:not\(\[hidden\]\)\), :not\(\[data-screen="rest"\]\):has\(\.sp-did:not\(\[hidden\]\)\)\) \{ --sp-done-h: 88px; \}/);
  const doneHeights = [...code.matchAll(/--sp-done-h: (\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(doneHeights.length >= 6 && doneHeights.every((px) => px >= 88), `PLAN §4.7: Done ≥ 88 px in every window (${doneHeights})`);
});

test('a rest in the grid layouts: the ring takes the room left and shrinks, never over the overline or the did row', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  const rows = (sel) => new RegExp(`${sel} \\{ grid-template-rows: ([^;]+);`).exec(code)?.[1].trim().split(/ (?![^(]*\))/);
  // landscape: row 5, the ring's, takes the room left (the empty row 8 before the Done block gives it up in a rest)
  const land = rows('\\.sp\\[data-layout="landscape"\\]\\[data-screen="rest"\\]');
  assert.equal(land?.length, 10);
  assert.equal(land[4], 'minmax(0, 1fr)');
  assert.equal(land[7], '0');
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-rest \{ grid-row: 5;/);
  // short windows and the pop-up view: row 6
  const short = rows('\\.sp:is\\(\\[data-layout="compact"\\], \\[data-layout="popup"\\]\\)\\[data-screen="rest"\\]');
  assert.equal(short?.length, 12);
  assert.equal(short[5], 'minmax(0, 1fr)');
  assert.equal(short[9], '0');
  assert.match(code, /\.sp:is\(\[data-layout="compact"\], \[data-layout="popup"\]\) \.sp-rest \{ grid-row: 6;/);
  // the ring follows its row there, up to its size (a fixed 150 px ring overlapped the overline by 7 px at 844 × 390)
  assert.match(code, /\[data-screen="rest"\] \.sp-rest__ring\.ring \{ width: auto; height: min\(var\(--sp-ring\), 100%\); \}/);
  // the landscape cards over the stage span the whole column, so they never stretch the right column's rows
  assert.match(code, /\.sp\[data-layout="landscape"\] :is\(\.sp-next, \.sp-notes\) \{ grid-column: 1; grid-row: 1 \/ -1; align-self: end;/);
});

test('the rest\'s time is 28 % of its ring (56/800 in the 200 px ring), not app.css\'s 34 px of every ring centre', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  const APP = read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // `.ring__center b` (one class and an element) beats one class, whatever the order: the time was 34 px / 700 in
  // every layout, and overflowed a small ring
  assert.match(APP, /\.ring__center b \{ font-size: 34px; font-weight: var\(--fw-bold\);/);
  assert.match(code, /\.sp-rest__ring \.sp-rest__num \{ font-size: calc\(28cqh \* var\(--num-scale\)\); font-weight: var\(--fw-heavy\);/);
  assert.doesNotMatch(code, /(^|\}) ?\.sp-rest__num \{/, 'no one-class rule for it');
  assert.match(code, /\.sp-rest__ring\.ring \{[^}]*container-type: size;/, 'cqh: the ring\'s own height');
  assert.match(VIEW, /const restNum = h\('b', \{ class: 'sp-rest__num u-num'/);
});

test('landscape: the figure stands above the card over the stage\'s foot (a rest\'s next-up card, the get-ready\'s lines)', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(code, /\.sp\[data-layout="landscape"\] \.sp-stage__fig \{ bottom: max\(7%, calc\(var\(--sp-foot, 0px\) \+ 14px\)\); \}/,
    'the card is 10 px above the stage\'s bottom edge: its height + 14 px keeps the figure clear of it');
  assert.match(code, /\.sp\[data-layout="landscape"\] :is\(\.sp-next, \.sp-notes\) \{[^}]*margin: 0 10px 10px;/);
  // the view measures the card in landscape only, after it has its words, and only when it changes: a rest's next-up
  // card, else the get-ready's lines or the "what you did" row of a set that ended while away
  assert.match(VIEW, /const cards = el\.dataset\.screen === 'rest' \? \[nextEl\] : \[notes, didEl\];/);
  assert.match(VIEW, /const over = layout === 'landscape' \? cards\.find\(\(x\) => !x\.hasAttribute\('hidden'\)\) \?\? null : null;/);
  assert.match(VIEW, /if \(key === footKey\) return;/);
  assert.match(VIEW, /setVar\(el, '--sp-foot', over \? `\$\{Math\.ceil\(over\.offsetHeight \|\| 0\)\}px` : '0px'\);/);
  assert.match(VIEW, /renderNext\(m\);\n\s+syncFoot\(\);/);
});

// ---- the Workout options sheet ---------------------------------------------------------------------------------------

test('workout options: the values and their defaults (settings.strength, feedback.voice, display.figures)', () => {
  assert.deepEqual(workoutOptionValues(null), { prepSec: 10, switchSec: 5, adjustSec: 15, autoNext: true, repSets: 'tap',
    voice: false, figureLook: 'person', figures: 'animated' });
  assert.deepEqual(workoutOptionValues({ strength: { prepSec: 0, autoNext: false, repSets: 'auto', switchSec: 15,
    adjustSec: 10 }, feedback: { voice: true }, display: { figures: 'still' } }),
  { prepSec: 0, switchSec: 15, adjustSec: 10, autoNext: false, repSets: 'auto', voice: true, figureLook: 'person', figures: 'still' });
  assert.equal(workoutOptionValues({ strength: { prepSec: 7 } }).prepSec, 10, 'Off · 5 · 10 · 15 only');
  assert.equal(workoutOptionValues({ strength: { switchSec: 7 } }).switchSec, 5, '3.4: 5 · 10 · 15 · 20 only');
});

test('workout options: eight rows in order — Get ready, Switch sides (3.4), − and + buttons (3.6), Move on by itself, Rep sets, Spoken updates, Shown by (4.22), Moving pictures', () => {
  const specs = workoutOptionSpecs({ strength: { prepSec: 5, switchSec: 10 }, display: { figures: 'still' } })
    .filter((s) => s.id !== 'adjustSec');   // 3.6: its own test (timed-adjust-3-6)
  assert.deepEqual(specs.map((s) => s.id), WORKOUT_OPTION_IDS.filter((id) => id !== 'adjustSec'));
  assert.deepEqual([...WORKOUT_OPTION_IDS], ['prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets', 'voice',
    'figureLook', 'figures']);
  assert.deepEqual(specs.map((s) => s.kind), ['seg', 'seg', 'switch', 'choice', 'switch', 'seg', 'seg']);
  assert.deepEqual(specs[0].options.map((o) => o.value), [0, 5, 10, 15]);
  assert.equal(specs[0].value, 5);
  assert.deepEqual(specs[1].options.map((o) => o.value), [5, 10, 15, 20]);
  assert.deepEqual(specs[1].options.map((o) => o.label), ['5 s', '10 s', '15 s', '20 s']);
  assert.equal(specs[1].value, 10);
  assert.equal(specs[1].title, 'Switch sides');
  assert.deepEqual(specs[3].options.map((o) => o.value), ['tap', 'auto']);
  assert.deepEqual(specs[5].options.map((o) => o.label), ['Person', 'Simple figure']);
  assert.deepEqual(specs[6].options.map((o) => o.value), ['animated', 'still']);
  assert.equal(specs[6].value, 'still');
  for (const s of specs) {
    assert.ok(s.title && s.sub, `${s.id} has a title and a help line`);
    for (const o of s.options ?? []) assert.ok(o.label, `${s.id} ${o.value}`);
  }
});

test('workout options: the settings patch of each change, and what the engine takes during a workout', () => {
  assert.deepEqual(workoutOptionPatch('prepSec', 15), { strength: { prepSec: 15 } });
  assert.equal(workoutOptionPatch('prepSec', 12), null);
  assert.deepEqual(workoutOptionPatch('autoNext', false), { strength: { autoNext: false } });
  assert.equal(workoutOptionPatch('autoNext', 'no'), null);
  assert.deepEqual(workoutOptionPatch('repSets', 'auto'), { strength: { repSets: 'auto' } });
  assert.equal(workoutOptionPatch('repSets', 'never'), null);
  assert.deepEqual(workoutOptionPatch('voice', true), { feedback: { voice: true } });
  assert.deepEqual(workoutOptionPatch('figures', 'still'), { display: { figures: 'still' } });
  assert.equal(workoutOptionPatch('figures', 'art'), null);
  assert.deepEqual(workoutOptionPatch('figureLook', 'simple'), { display: { figureLook: 'simple' } });   // 4.22 (D87)
  assert.equal(workoutOptionPatch('figureLook', 'art'), null);
  assert.equal(workoutOptionPatch('nope', 1), null);
  assert.deepEqual(workoutOptionPatch('switchSec', 15), { strength: { switchSec: 15 } });   // 3.4
  assert.equal(workoutOptionPatch('switchSec', 3), null);
  const after = { strength: { prepSec: 5, autoNext: false, repSets: 'auto', switchSec: 20 } };
  for (const id of ['prepSec', 'switchSec', 'autoNext', 'repSets']) {
    assert.deepEqual(engineOptionsFor(id, after), { autoNext: false, repSets: 'auto', prepSec: 5, switchSec: 20 }, id);
  }
  assert.equal(engineOptionsFor('voice', after), null);
  assert.equal(engineOptionsFor('figures', after), null);
});

test('workout options: a change is saved at once; during a workout the engine gets it for the next set', async () => {
  const make = (state) => {
    const calls = { saved: [], engine: [] };
    const ctx = {
      settings: { strength: { prepSec: 10, autoNext: true, repSets: 'tap' } },
      saveSettings(patch) {
        calls.saved.push(patch);
        ctx.settings = { ...ctx.settings, strength: { ...ctx.settings.strength, ...(patch.strength ?? {}) } };
        return Promise.resolve(ctx.settings);
      },
      strength: { state, setOptions: (o) => { calls.engine.push(o); return true; } },
    };
    return { ctx, calls };
  };
  const during = make('running');
  await applyWorkoutOption(during.ctx, 'autoNext', false);
  assert.deepEqual(during.calls.saved, [{ strength: { autoNext: false } }]);
  assert.deepEqual(during.calls.engine, [{ autoNext: false, repSets: 'tap', prepSec: 10, switchSec: 5 }]);
  await applyWorkoutOption(during.ctx, 'voice', true);
  assert.equal(during.calls.engine.length, 1, 'the voice is not the engine\'s');
  const paused = make('paused');
  await applyWorkoutOption(paused.ctx, 'repSets', 'auto');
  assert.deepEqual(paused.calls.engine, [{ autoNext: true, repSets: 'auto', prepSec: 10, switchSec: 5 }]);
  const idle = make('idle');
  await applyWorkoutOption(idle.ctx, 'prepSec', 5);
  assert.deepEqual(idle.calls.saved, [{ strength: { prepSec: 5 } }]);
  assert.deepEqual(idle.calls.engine, [], 'no workout: settings only');
  assert.equal(await applyWorkoutOption(idle.ctx, 'prepSec', 8), null, 'an invalid value saves nothing');
  assert.equal(idle.calls.saved.length, 1);
});
