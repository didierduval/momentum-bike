// Unit tests for the Node-testable parts of js/ui/dom.js and js/ui/feedback.js (run: node --test tests/).
// Pure maths (hold progress, fit rule, overlay history and stacking, focus cycling, toast timing, cue routing,
// sound table, speech queue, voice choice) plus h(), idleTimer, longPress and swallowWhenLocked on light fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dom from '../js/ui/dom.js';
import * as fb from '../js/ui/feedback.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// ---- tiny fakes ---------------------------------------------------------------------------------------------

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
  }

  get textContent() {
    return this.data;
  }
}

class FakeElement {
  constructor(tag, ns = null) {
    this.nodeType = 1;
    this.tagName = tag;
    this.namespaceURI = ns;
    this.childNodes = [];
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = [];
    const custom = new Map();
    this.style = { custom, setProperty: (k, v) => custom.set(k, v) };
  }

  setAttribute(k, v) { this.attrs.set(k, String(v)); }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  hasAttribute(k) { return this.attrs.has(k); }

  appendChild(n) {
    this.childNodes.push(n);
    return n;
  }

  addEventListener(type, fn, opts) { this.listeners.push({ type, fn, opts }); }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
}

const fakeDocument = {
  createElement: (tag) => new FakeElement(tag),
  createElementNS: (ns, tag) => new FakeElement(tag, ns),
  createTextNode: (text) => new FakeText(text),
};

function withDocument(doc, fn) {
  globalThis.document = doc;
  try {
    return fn();
  } finally {
    delete globalThis.document;
  }
}

function fakeTimers() {
  let now = 0;
  let seq = 0;
  const due = new Map();
  return {
    setTimeout(fn, ms) {
      seq += 1;
      due.set(seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout(id) { due.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

function pointer(target, type, { x = 0, y = 0, id = 1 } = {}) {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { pointerId: id, isPrimary: true, pointerType: 'touch', button: 0, clientX: x, clientY: y });
  target.dispatchEvent(e);
  return e;
}

function click(target) {
  const e = new Event('click', { cancelable: true });
  target.dispatchEvent(e);
  return e;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- dom.js: builder -----------------------------------------------------------------------------------------

test('dom.classNames: strings, nested arrays and objects', () => {
  assert.equal(dom.classNames('  btn   btn--xl '), 'btn btn--xl');
  assert.equal(dom.classNames(['btn', false, null, ['btn--primary', ''], undefined]), 'btn btn--primary');
  assert.equal(dom.classNames({ tile: true, 'is-stale': false, 'is-frozen': 1 }), 'tile is-frozen');
  assert.equal(dom.classNames(null), '');
  assert.equal(dom.classNames(0), '');
});

test('dom.iconHref: sprite names of UX §11.1', () => {
  assert.equal(dom.iconHref('pause'), '#i-pause');
  assert.equal(dom.iconHref('i-chevron-right'), '#i-chevron-right');
  assert.equal(dom.iconHref('#i-heart'), '#i-heart');
});

test('dom.h: props, listeners, children and the NaN guard', () => {
  const onClick = () => {};
  const el = withDocument(fakeDocument, () => dom.h('button', {
    class: ['btn', false, ['btn--primary']], dataset: { metric: 'power', skip: null, bad: NaN },
    aria: { pressed: false, label: 'Go', describedBy: 'hint' }, style: { '--p': 0.5, color: 'red', width: NaN },
    onClick, onPointerDown: [onClick, { passive: true }], disabled: true, hidden: false, title: null,
    value: 'x', tabIndex: 0, htmlFor: 'f', 'aria-hidden': false, 'data-n': 0, width: NaN, notAHandler: () => 1,
  }, 'Go ', 42, NaN, null, undefined, true, false, [dom.h('b', 'x'), ['y']], new Set(['z'])));
  assert.equal(el.tagName, 'button');
  assert.equal(el.namespaceURI, null);
  assert.equal(el.getAttribute('class'), 'btn btn--primary');
  assert.deepEqual(el.dataset, { metric: 'power' });
  assert.equal(el.getAttribute('aria-pressed'), 'false');
  assert.equal(el.getAttribute('aria-label'), 'Go');
  assert.equal(el.getAttribute('aria-describedby'), 'hint');
  assert.equal(el.style.custom.get('--p'), '0.5');
  assert.equal(el.style.color, 'red');
  assert.equal(el.style.width, undefined);
  assert.deepEqual(el.listeners.map((l) => [l.type, l.fn === onClick, l.opts]),
    [['click', true, undefined], ['pointerdown', true, { passive: true }]]);
  assert.equal(el.getAttribute('disabled'), '');
  assert.equal(el.hasAttribute('hidden'), false);
  assert.equal(el.hasAttribute('title'), false);
  assert.equal(el.value, 'x');
  assert.equal(el.hasAttribute('value'), false);
  assert.equal(el.getAttribute('tabindex'), '0');
  assert.equal(el.getAttribute('for'), 'f');
  assert.equal(el.getAttribute('aria-hidden'), 'false');
  assert.equal(el.getAttribute('data-n'), '0');
  assert.equal(el.hasAttribute('width'), false);
  assert.equal(el.hasAttribute('notAHandler'), false);
  assert.equal(el.textContent, 'Go 42--xyz');
});

test('dom.h / dom.icon: props may be omitted; SVG tags use the SVG namespace', () => {
  withDocument(fakeDocument, () => {
    assert.equal(dom.h('b', 'text').textContent, 'text');
    assert.equal(dom.h('div', null, 'a', 1).textContent, 'a1');
    assert.equal(dom.h('i').childNodes.length, 0);
    const ic = dom.icon('i-stop', 'ic--sm ic--fill');
    assert.equal(ic.tagName, 'svg');
    assert.equal(ic.namespaceURI, SVG_NS);
    assert.equal(ic.getAttribute('class'), 'ic ic--sm ic--fill');
    assert.equal(ic.getAttribute('aria-hidden'), 'true');
    const use = ic.childNodes[0];
    assert.equal(use.tagName, 'use');
    assert.equal(use.namespaceURI, SVG_NS);
    assert.equal(use.getAttribute('href'), '#i-stop');
  });
});

// ---- dom.js: timing and maths --------------------------------------------------------------------------------

test('dom.toastDuration: UX §3.10 durations', () => {
  assert.equal(dom.toastDuration('info'), 4000);
  assert.equal(dom.toastDuration(), 4000);
  assert.equal(dom.toastDuration('lap'), 6000);
  assert.equal(dom.toastDuration('cue'), 6000);
  assert.equal(dom.toastDuration('error'), 6000);
  assert.equal(dom.toastDuration('warn'), 6000);
  assert.equal(dom.toastDuration('info', true), 10000);
  assert.equal(dom.toastDuration('error', true), 10000);
  assert.equal(dom.toastDuration('bogus'), 4000);
});

test('dom hold maths: linear progress, reduced-motion steps, release meaning', () => {
  assert.equal(dom.holdProgress(0, 1200), 0);
  assert.equal(dom.holdProgress(600, 1200), 0.5);
  assert.equal(dom.holdProgress(1500, 1200), 1);
  assert.equal(dom.holdProgress(-5, 1200), 0);
  assert.equal(dom.holdProgress(NaN, 1200), 0);
  assert.equal(dom.holdProgress(10, 0), 1);
  assert.deepEqual([0, 0.2, 0.25, 0.49, 0.5, 0.74, 0.75, 0.99, 1, 1.4].map(dom.holdStep),
    [0, 0, 25, 25, 50, 50, 75, 75, 100, 100]);
  assert.equal(dom.holdStep(NaN), 0);
  assert.equal(dom.holdReleaseAction(120, 1200), 'tap');
  assert.equal(dom.holdReleaseAction(249, 1200), 'tap');
  assert.equal(dom.holdReleaseAction(250, 1200), 'hint');
  assert.equal(dom.holdReleaseAction(1199, 1200), 'hint');
  assert.equal(dom.holdReleaseAction(1200, 1200), 'done');
  assert.equal(dom.holdReleaseAction(400, 1000, 500), 'tap');
});

test('dom.fitFontSize: UX §4.6 fit rule', () => {
  // "1:02:05" in a 128 px landscape ring: inner diameter 108 − 12 = 96 px available → ≈ 23 px
  const clock = dom.fitFontSize({ tokenPx: 32, availablePx: 96, length: 7 });
  assert.ok(Math.abs(clock - 96 / (7 * 0.58)) < 1e-9);
  assert.equal(Math.floor(clock), 23);
  // the hero never grows past its token size, and shrinks once the string gets long
  assert.equal(dom.fitFontSize({ tokenPx: 132, availablePx: 326, unitPx: 36, length: 3 }), 132);
  const four = dom.fitFontSize({ tokenPx: 132, availablePx: 326, unitPx: 36, length: 4 });
  assert.ok(four < 132 && Math.abs(four - 290 / (4 * 0.58)) < 1e-9);
  // nothing measurable (no layout yet) → token size; absurdly narrow → floor at minPx
  assert.equal(dom.fitFontSize({ tokenPx: 64, availablePx: 0, length: 3 }), 64);
  assert.equal(dom.fitFontSize({ tokenPx: 64, availablePx: NaN, length: 3 }), 64);
  assert.equal(dom.fitFontSize({ tokenPx: 64, availablePx: 100, length: 0 }), 64);
  assert.equal(dom.fitFontSize({ tokenPx: 64, availablePx: 20, unitPx: 30, length: 3 }), 8);
  assert.equal(dom.fitFontSize({ tokenPx: NaN, availablePx: 100, length: 3 }), null);
  assert.equal(dom.fitFontSize({ tokenPx: 40, availablePx: 100, length: 4, ratio: 0.5 }), 40);
});

test('dom.movedBeyond: 10 px long-press tolerance (Euclidean)', () => {
  assert.equal(dom.movedBeyond(6, 8, 10), false);     // exactly 10 px
  assert.equal(dom.movedBeyond(7, 8, 10), true);
  assert.equal(dom.movedBeyond(-11, 0, 10), true);
  assert.equal(dom.movedBeyond(NaN, 0, 10), false);
});

test('dom.nextFocusIndex: Tab cycles and wraps', () => {
  assert.equal(dom.nextFocusIndex(0, 3), 1);
  assert.equal(dom.nextFocusIndex(2, 3), 0);
  assert.equal(dom.nextFocusIndex(0, 3, true), 2);
  assert.equal(dom.nextFocusIndex(-1, 3), 0);
  assert.equal(dom.nextFocusIndex(-1, 3, true), 2);
  assert.equal(dom.nextFocusIndex(0, 0), -1);
});

test('dom.planSheetOpen: CONTRACT_CHANGES §8.2 stacking rule', () => {
  const pause = { id: 'pause', base: true };
  const menu = { id: 'menu', base: false };
  assert.deepEqual(dom.planSheetOpen([], false), { replace: [] });
  assert.deepEqual(dom.planSheetOpen([pause], false), { replace: [] });          // menu opens above the base
  assert.deepEqual(dom.planSheetOpen([pause, menu], false), { replace: ['menu'] }); // knob picker replaces menu
  assert.deepEqual(dom.planSheetOpen([menu], false), { replace: ['menu'] });
  assert.deepEqual(dom.planSheetOpen([menu], true), { replace: ['menu'] });       // paused sheet shows at once
  assert.deepEqual(dom.planSheetOpen([pause, menu], true), { replace: ['pause', 'menu'] });
  assert.deepEqual(dom.planSheetOpen([pause, menu], false, true), { replace: [] }, '4.4: a step of the sheet below it');
});

test('dom.poppedOverlays: which overlay entries a Back removed', () => {
  const e = (id, open = true) => ({ id, open });
  const entries = [e('a'), e('b', false), e('c')];
  assert.deepEqual(dom.poppedOverlays(entries, null), { keep: [], popped: entries });
  assert.deepEqual(dom.poppedOverlays(entries, undefined).popped.map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(dom.poppedOverlays(entries, 'b'), { keep: [e('a'), e('b', false)], popped: [e('c')] });
  assert.deepEqual(dom.poppedOverlays(entries, 'c'), { keep: entries, popped: [] });
  assert.equal(dom.poppedOverlays(entries, 'zzz'), null);                          // not ours: leave it
  assert.deepEqual(dom.poppedOverlays([], null), { keep: [], popped: [] });
});

test('dom.shouldDismissDrag: > 80 px dismisses', () => {
  assert.equal(dom.shouldDismissDrag(80), false);
  assert.equal(dom.shouldDismissDrag(81), true);
  assert.equal(dom.shouldDismissDrag(NaN), false);
  assert.equal(dom.shouldDismissDrag(50, 40), true);
});

test('dom.tapGuard: leading edge, one call per window', () => {
  let now = 1000;
  const calls = [];
  const guarded = dom.tapGuard((v) => { calls.push(v); return v * 2; }, 600, () => now);
  assert.equal(guarded(1), 2);
  now += 599;
  assert.equal(guarded(2), undefined);
  now += 1;
  assert.equal(guarded(3), 6);
  assert.deepEqual(calls, [1, 3]);
});

// ---- dom.js: event helpers on EventTarget fakes ----------------------------------------------------------------

test('dom.idleTimer: fires after ms without a touch, touches restart it, stop() ends it', () => {
  const timers = fakeTimers();
  const root = new EventTarget();
  let idle = 0;
  const it = dom.idleTimer(root, 10000, () => { idle += 1; }, timers);
  timers.advance(9999);
  assert.equal(idle, 0);
  root.dispatchEvent(new Event('pointerdown'));
  timers.advance(9999);
  assert.equal(idle, 0);
  timers.advance(1);
  assert.equal(idle, 1);
  timers.advance(30000);
  assert.equal(idle, 1);                              // once per idle period
  root.dispatchEvent(new Event('keydown'));
  timers.advance(10000);
  assert.equal(idle, 2);
  it.reset();
  timers.advance(10000);
  assert.equal(idle, 3);
  it.stop();
  root.dispatchEvent(new Event('pointerdown'));
  timers.advance(30000);
  assert.equal(idle, 3);
});

test('dom.swallowWhenLocked: taps swallowed while locked, toast throttled to 3 s, scrolling untouched', () => {
  const root = new EventTarget();
  let locked = true;
  let now = 0;
  const seen = [];
  const off = dom.swallowWhenLocked(root, null, {
    isLocked: () => locked, onSwallow: (e) => seen.push(e.type), now: () => now,
  });
  assert.equal(click(root).defaultPrevented, true);
  assert.deepEqual(seen, ['click']);
  now = 2999;
  assert.equal(click(root).defaultPrevented, true);
  assert.equal(seen.length, 1);
  now = 3000;
  click(root);
  assert.equal(seen.length, 2);
  const menu = new Event('contextmenu', { cancelable: true });
  root.dispatchEvent(menu);
  assert.equal(menu.defaultPrevented, true);
  assert.equal(pointer(root, 'pointerdown').defaultPrevented, false);   // swipes and scrolling keep working
  locked = false;
  assert.equal(click(root).defaultPrevented, false);
  off();
  locked = true;
  assert.equal(click(root).defaultPrevented, false);
  const offAllowed = dom.swallowWhenLocked(root, () => root, { isLocked: () => true, onSwallow: () => seen.push('x') });
  assert.equal(click(root).defaultPrevented, false);                    // the lock chip itself passes
  offAllowed();
  assert.equal(seen.length, 2);
});

test('dom.longPress: fires after ms within tolerance, swallows the click after it, Enter fires too', async () => {
  const el = new EventTarget();
  const fired = [];
  const off = dom.longPress(el, { ms: 30, tolerancePx: 10, onFire: (target) => fired.push(target) });
  pointer(el, 'pointerdown');
  pointer(el, 'pointermove', { x: 6, y: 8 });        // 10 px: still a press
  await sleep(70);
  assert.equal(fired.length, 1);
  assert.equal(fired[0], el);
  pointer(el, 'pointerup');
  assert.equal(click(el).defaultPrevented, true);
  pointer(el, 'pointerdown');
  pointer(el, 'pointermove', { x: 8, y: 8 });        // 11.3 px: a swipe
  await sleep(70);
  pointer(el, 'pointerup');
  assert.equal(fired.length, 1);
  assert.equal(click(el).defaultPrevented, false);
  pointer(el, 'pointerdown');
  pointer(el, 'pointerup');                          // released early
  await sleep(70);
  assert.equal(fired.length, 1);
  const enter = new Event('keydown', { cancelable: true });
  Object.assign(enter, { key: 'Enter', repeat: false });
  el.dispatchEvent(enter);
  assert.equal(fired.length, 2);
  assert.equal(enter.defaultPrevented, true);
  off();
  pointer(el, 'pointerdown');
  await sleep(70);
  assert.equal(fired.length, 2);
});

test('dom: helpers that need a page are no-ops without one', () => {
  assert.doesNotThrow(() => dom.announce('Ride started'));
  assert.equal(typeof dom.holdButton(null), 'function');
  assert.equal(typeof dom.longPress(null, { onFire: () => {} }), 'function');
  assert.equal(dom.fitNumber(null), null);
  assert.equal(typeof dom.trapFocus(null), 'function');
});

// ---- feedback.js ---------------------------------------------------------------------------------------------

const CUE_SOUNDS = ['connected', 'start', 'pause', 'pause-manual', 'resume', 'lap', 'coach', 'goal', 'pr', 'lost',
  'back', 'strap', 'nudge', 'saved'];                 // CONTRACT_CHANGES §5.3

function heldPeak(tones) {
  return Math.max(...tones.map((a) => tones
    .filter((b) => b.at <= a.at && a.at < b.at + b.on)
    .reduce((sum, b) => sum + b.gain, 0)));
}

test('feedback.SOUNDS: every cue sound kind, short (< 400 ms), sane volume, all distinct', () => {
  for (const kind of [...CUE_SOUNDS, 'error', 'drift']) {
    assert.ok(fb.SOUND_KINDS.includes(kind), kind);
    const len = fb.soundLength(kind);
    assert.ok(len > 0 && len < 400, `${kind}: ${len} ms`);
    for (const n of fb.SOUNDS[kind]) {
      assert.ok(n.f >= 200 && n.f <= 2000, `${kind} ${n.f} Hz`);
      assert.ok(n.gain > 0 && n.gain <= 0.15, `${kind} gain ${n.gain}`);
      assert.ok(n.on >= 20 && n.rel >= 20, `${kind} envelope`);
      assert.ok(['sine', 'triangle'].includes(n.type));
    }
    assert.ok(heldPeak(fb.SOUNDS[kind]) <= 0.2, `${kind} peak`);
  }
  const signatures = fb.SOUND_KINDS.map((k) => JSON.stringify(fb.SOUNDS[k]));
  assert.equal(new Set(signatures).size, signatures.length);
  const freqs = (k) => fb.SOUNDS[k].map((n) => n.f);
  assert.deepEqual(freqs('start'), [660, 880]);
  assert.deepEqual(freqs('pause'), [880, 660]);
  assert.deepEqual(freqs('connected'), [523, 784]);
  assert.deepEqual(freqs('lost'), [330, 330, 330]);
  assert.deepEqual(freqs('coach'), [990, 990]);
  assert.deepEqual(freqs('pr'), [1320, 1760]);
  assert.deepEqual(freqs('saved'), [523, 659, 784]);
  assert.equal(fb.soundLength('error'), 200);
  assert.equal(fb.soundLength('nope'), 0);
  assert.equal(fb.soundLength('constructor'), 0);
});

test('feedback.normalizePattern: valid durations only', () => {
  assert.equal(fb.normalizePattern(10), 10);
  assert.equal(fb.normalizePattern(10.6), 11);
  assert.equal(fb.normalizePattern(0), 0);
  assert.equal(fb.normalizePattern(99999), 10000);
  assert.deepEqual(fb.normalizePattern([20, 40, 20]), [20, 40, 20]);
  assert.equal(fb.normalizePattern([20, NaN, 20]), null);
  assert.equal(fb.normalizePattern([]), null);
  assert.equal(fb.normalizePattern(-1), null);
  assert.equal(fb.normalizePattern('10'), null);
  assert.equal(fb.normalizePattern(null), null);
  assert.equal(fb.normalizePattern(new Array(100).fill(10)), null);
});

test('feedback.channelOn: UX §8 defaults (sounds and haptics on, voice off)', () => {
  assert.equal(fb.channelOn(null, 'sounds'), true);
  assert.equal(fb.channelOn(null, 'haptics'), true);
  assert.equal(fb.channelOn(null, 'voice'), false);
  const s = { feedback: { sounds: false, haptics: true, voice: true } };
  assert.equal(fb.channelOn(s, 'sounds'), false);
  assert.equal(fb.channelOn(s, 'haptics'), true);
  assert.equal(fb.channelOn(s, 'voice'), true);
});

test('feedback.cueActions: routing by settings.feedback and page visibility', () => {
  const lap = { kind: 'lap', sound: 'lap', haptic: [20, 40, 20], speech: { key: 'cue.lap', params: { n: 3 } } };
  const on = { feedback: { sounds: true, haptics: true, voice: true } };
  assert.deepEqual(fb.cueActions(lap, on), {
    sound: 'lap', haptic: [20, 40, 20], speech: { key: 'cue.lap', params: { n: 3 }, priority: 'high' },
  });
  assert.deepEqual(fb.cueActions(lap, { feedback: { sounds: true, haptics: true, voice: false } }).speech, null);
  assert.deepEqual(fb.cueActions(lap, null), { sound: 'lap', haptic: [20, 40, 20], speech: null });
  assert.deepEqual(fb.cueActions(lap, { feedback: { sounds: false, haptics: false, voice: true } }),
    { sound: null, haptic: null, speech: { key: 'cue.lap', params: { n: 3 }, priority: 'high' } });
  assert.deepEqual(fb.cueActions(lap, on, { hidden: true }), { sound: null, haptic: null, speech: null });
  const periodic = { kind: 'periodic', sound: null, haptic: null, speech: { key: 'cue.periodic' } };
  assert.deepEqual(fb.cueActions(periodic, on),
    { sound: null, haptic: null, speech: { key: 'cue.periodic', params: {}, priority: 'normal' } });
  assert.equal(fb.cueActions({ kind: 'goal', speech: { key: 'cue.goal' } }, on).speech.priority, 'high');
  assert.equal(fb.cueActions({ kind: 'week', speech: { key: 'cue.week' } }, on).speech.priority, 'high');
  assert.equal(fb.cueActions({ kind: 'x', sound: 'toString' }, on).sound, null);
  assert.equal(fb.cueActions({ kind: 'x', haptic: 'buzz' }, on).haptic, null);
  assert.deepEqual(fb.cueActions(null, on), { sound: null, haptic: null, speech: null });
});

function fakeEngine() {
  return {
    spoken: [],
    dones: [],
    cancels: 0,
    speak(text, done) {
      this.spoken.push(text);
      this.dones.push(done);
    },
    cancel() { this.cancels += 1; },
    finishLast() { this.dones[this.dones.length - 1](); },
  };
}

test('feedback.SpeechQueue: interrupts normal speech, never a lap or goal message', () => {
  let now = 0;
  const engine = fakeEngine();
  const q = new fb.SpeechQueue({ engine, now: () => now });
  q.push('Paused.');
  q.push('Resumed.');                                 // fresher news cuts the normal message short
  assert.deepEqual(engine.spoken, ['Paused.', 'Resumed.']);
  assert.equal(engine.cancels, 1);
  engine.dones[0]();                                  // the cancelled utterance reporting late: ignored
  assert.equal(q.speaking, 'Resumed.');
  engine.finishLast();
  assert.equal(q.speaking, null);
  q.push('Lap 3. 10 minutes.', 'high');
  q.push('Halfway.');
  q.push('Heart-rate strap lost.');                   // supersedes the waiting normal item
  assert.equal(q.speaking, 'Lap 3. 10 minutes.');
  assert.deepEqual(q.pending, ['Heart-rate strap lost.']);
  assert.equal(engine.cancels, 1);
  engine.finishLast();
  assert.deepEqual(engine.spoken.slice(-1), ['Heart-rate strap lost.']);
  engine.finishLast();
  q.push('Goal complete.', 'high');
  q.push('That is your weekly goal.', 'high');        // high items queue behind each other
  assert.deepEqual(q.pending, ['That is your weekly goal.']);
  engine.finishLast();
  assert.equal(q.speaking, 'That is your weekly goal.');
  engine.finishLast();
  assert.equal(q.push(''), false);
});

test('feedback.SpeechQueue: drops utterances queued more than 5 s ago; clear() stops everything', () => {
  let now = 0;
  const engine = fakeEngine();
  const q = new fb.SpeechQueue({ engine, now: () => now });
  q.push('Lap 2.', 'high');
  q.push('Bike reconnected.');
  now = 5001;
  engine.finishLast();
  assert.deepEqual(engine.spoken, ['Lap 2.']);
  assert.equal(q.speaking, null);
  q.push('Lap 3.', 'high');
  q.push('Bike reconnected.');
  now = 10001;                                        // exactly 5 s old: still fresh
  engine.finishLast();
  assert.equal(q.speaking, 'Bike reconnected.');
  q.clear();
  assert.equal(q.speaking, null);
  assert.deepEqual(q.pending, []);
  assert.equal(engine.cancels, 1);
  const broken = new fb.SpeechQueue({ engine: { speak() { throw new Error('no voice'); }, cancel() {} } });
  assert.equal(broken.push('x'), true);
  assert.equal(broken.speaking, null);
});

test('feedback.englishPrefs / pickVoice: an English voice, device locale first', () => {
  assert.deepEqual(fb.englishPrefs(['de-DE', 'en-AU', 'en_au', 'en-GB']), ['en-au', 'en-gb', 'en-us', 'en']);
  assert.deepEqual(fb.englishPrefs(), ['en-gb', 'en-us', 'en']);
  const voices = [
    { name: 'de', lang: 'de-DE', localService: true, default: true },
    { name: 'us-net', lang: 'en-US', localService: false },
    { name: 'us', lang: 'en_US', localService: true },
    { name: 'gb', lang: 'en-GB', localService: true },
    { name: 'in', lang: 'en-IN', localService: true, default: true },
  ];
  assert.equal(fb.pickVoice(voices).name, 'gb');
  assert.equal(fb.pickVoice(voices, fb.englishPrefs(['en-US'])).name, 'us');
  assert.equal(fb.pickVoice(voices, fb.englishPrefs(['en-IN'])).name, 'in');
  assert.equal(fb.pickVoice(voices.slice(0, 1)), null);
  assert.equal(fb.pickVoice([{ lang: 'en-NZ' }]).lang, 'en-NZ');
  assert.equal(fb.pickVoice(null), null);
});

test('feedback: safe without Web Audio, speech or a page (Node)', () => {
  assert.doesNotThrow(() => fb.unlock());
  assert.equal(fb.play('lap'), false);
  assert.equal(fb.play('nope', { force: true }), false);
  assert.equal(fb.say('Ride started.', { force: true }), false);
  assert.equal(fb.say(''), false);
  assert.doesNotThrow(() => fb.hush());
  const plan = fb.handleCue({ kind: 'start', sound: 'start', haptic: null, speech: { key: 'cue.start' } },
    { feedback: { sounds: true, haptics: true, voice: true } });
  assert.equal(plan.sound, 'start');
  assert.equal(plan.speech.key, 'cue.start');
  assert.deepEqual(fb.handleCue(null), { sound: null, haptic: null, speech: null });
});

test('feedback: configure() gates vibrate by settings; force bypasses; hidden pages stay silent', () => {
  const calls = [];
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { vibrate: (p) => { calls.push(p); return true; }, languages: ['en-GB'] }, configurable: true,
  });
  try {
    let settings = { feedback: { haptics: true } };
    fb.configure({ getSettings: () => settings });
    assert.equal(fb.vibrate([20, 40, 20.4]), true);
    settings = { feedback: { haptics: false } };
    assert.equal(fb.vibrate(10), false);
    assert.equal(fb.vibrate(10, { force: true }), true);
    assert.equal(fb.vibrate(NaN, { force: true }), false);
    fb.handleCue({ kind: 'lap', haptic: [20, 40, 20] });                     // configured settings: haptics off
    fb.handleCue({ kind: 'lap', haptic: [20, 40, 20] }, { feedback: { haptics: true } });
    fb.configure({});
    assert.equal(fb.vibrate(15), true);
    withDocument({ visibilityState: 'hidden' }, () => {
      assert.deepEqual(fb.handleCue({ kind: 'lap', haptic: 30 }), { sound: null, haptic: null, speech: null });
    });
    assert.deepEqual(calls, [[20, 40, 20], 10, [20, 40, 20], 15]);
  } finally {
    fb.configure({});
    Object.defineProperty(globalThis, 'navigator', desc);
  }
});

// ---- sheets above Chrome's keyboard (4.0) -------------------------------------------------------------------

test('keyboardRoom lifts a sheet by what the keyboard covers, and only for a keyboard', () => {
  const none = { lift: 0, room: null };
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 400 }), { lift: 260, room: 400 }, 'a phone held upright');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 400, top: 90 }), { lift: 170, room: 400 }, 'Chrome moved the view down itself');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 400, top: 260 }), { lift: 0, room: 400 }, 'down to the bottom: nothing to lift');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 660 }), none, 'no keyboard');
  assert.deepEqual(dom.keyboardRoom({ page: 400, seen: 400 }), none, 'the Android app shrinks its page itself');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 604 }), none, 'an address bar');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 400, scale: 1.65 }), none, 'zoomed in by hand');
  assert.deepEqual(dom.keyboardRoom({ page: 340, seen: 140 }), none, 'a phone on its side: no room for a sheet above the keys');
  assert.deepEqual(dom.keyboardRoom({ page: undefined, seen: 400 }), none);
});

test('a sheet moves up and gets no taller than the room above the keys while the keyboard is open', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /html\[data-keyboard\] \.sheet \{ bottom: var\(--kb-lift\); max-height: calc\(var\(--kb-room\) - 12px\); min-height: 0; \}/);
  const js = readFileSync(new URL('../js/ui/dom.js', import.meta.url), 'utf8');
  assert.match(js, /visualViewport\?\.addEventListener\?\.\(type, onVisibleArea\)/);
});
