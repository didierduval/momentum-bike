// 1.0.1 shell polish (run: node --test tests/polish-shell.test.mjs): index.html's boot watchdog run in a sandbox with a
// fake DOM (a module SyntaxError before js/app.js signalled, a download error, no signal 10 s after the load event
// while visible, css/app.css retried once as ?r=1, the repairing Reload that unregisters only this app's service
// worker and deletes only its momentum-shell-* caches, never IndexedDB; offline it only reloads), the boot signal in
// js/app.js, the diagnostics log folding in js/ble/base.js on the real TEB6's interleaved stream (exact counts, time
// spans, runs broken by any other entry, the 500-entry trim never dropping an open run), the Diagnostics helpers
// (the "×244 over 61 s" marker, merging by last activity, the saved bike name) and the app icon's gradient stops.

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { FakeBluetooth, FakeClock, U, teb6Spec, hrmSpec } from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import * as D from '../js/ui/views/diagnostics.js';

const test = (name, fn) => nodeTest(name, { timeout: 30_000 }, fn);
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const INDEX = read('index.html');
const APP = read('js/app.js');

// ---- a fake DOM for the inline watchdog ------------------------------------------------------------------------------

class FakeEl {
  constructor(tag, { id = '', className = '' } = {}) {
    this.tagName = tag.toUpperCase();
    this.nodeType = 1;
    this.id = id;
    this.className = className;
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
  }

  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, ref) {
    child.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(child);
    else this.children.splice(i, 0, child);
    return child;
  }

  get nextSibling() {
    const list = this.parentNode?.children ?? [];
    return list[list.indexOf(this) + 1] ?? null;
  }

  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  click() { for (const fn of this.listeners.click ?? []) fn({ type: 'click', target: this }); }
  /** Every descendant, depth first. */
  *all() {
    for (const c of this.children) {
      yield c;
      yield* c.all();
    }
  }
  get text() { return [this.textContent, ...this.children.map((c) => c.text)].join(' ').replace(/\s+/g, ' ').trim(); }
}

const WATCHDOG = INDEX.match(/<script id="boot-watchdog">([\s\S]*?)<\/script>/)?.[1];

/**
 * Runs index.html's watchdog in a sandbox shaped like the real <head> / <body>. Returns the fake page plus helpers:
 * fire(type, event) dispatches on window (capture listeners included), advance(ms) runs fake timers.
 */
function page({ online = true, visible = true, readyState = 'interactive', registrations = null, cacheNames = null,
  hangUnregister = false } = {}) {
  const html = new FakeEl('html');
  const head = html.appendChild(new FakeEl('head'));
  const body = html.appendChild(new FakeEl('body', { className: 'app' }));
  head.appendChild(new FakeEl('script', { id: 'boot-watchdog' }));
  const css = head.appendChild(new FakeEl('link', { id: 'app-css' }));
  const entry = head.appendChild(new FakeEl('script', { id: 'app-entry' }));
  const sprite = body.appendChild(new FakeEl('svg', { className: 'u-hidden' }));
  const view = body.appendChild(new FakeEl('main', { id: 'view', className: 'view' }));
  view.appendChild(new FakeEl('noscript'));
  const tabs = body.appendChild(new FakeEl('nav', { id: 'tabs', className: 'tabbar' }));
  const overlay = body.appendChild(new FakeEl('div', { id: 'overlay-root' }));
  const toast = body.appendChild(new FakeEl('div', { id: 'toast-root' }));
  body.appendChild(new FakeEl('div', { id: 'sr-live' }));

  const winListeners = {};
  const docListeners = {};
  const timers = [];
  let now = 0;
  const calls = { reload: 0, unregistered: [], deleted: [], idb: 0 };
  const regs = (registrations ?? ['https://example.test/app/', 'https://example.test/other-app/', 'https://example.test/'])
    .map((scope) => ({
      scope,
      unregister() {
        calls.unregistered.push(scope);
        return hangUnregister ? new Promise(() => {}) : Promise.resolve(true);
      },
    }));
  const names = cacheNames ?? ['momentum-shell-1.0.0', 'momentum-shell-1.0.1', 'other-app-v3', 'momentum-ui', 'workbox-x'];
  const win = {
    addEventListener(type, fn, capture) { (winListeners[type] ??= []).push({ fn, capture: capture === true }); },
  };
  const document = {
    readyState,
    visibilityState: visible ? 'visible' : 'hidden',
    body,
    head,
    documentElement: html,
    getElementById: (id) => [...html.all()].find((e) => e.id === id) ?? null,
    querySelector: (sel) => (sel === 'svg.u-hidden' ? [...html.all()].find((e) => e.tagName === 'SVG'
      && e.className.split(' ').includes('u-hidden')) ?? null : null),
    createElement: (tag) => new FakeEl(tag),
    addEventListener(type, fn) { (docListeners[type] ??= []).push(fn); },
  };
  const sandbox = {
    window: win,
    document,
    location: { href: 'https://example.test/app/index.html?db=x#/ride', reload() { calls.reload += 1; } },
    navigator: {
      onLine: online,
      serviceWorker: { getRegistrations: () => Promise.resolve(regs) },
    },
    caches: {
      keys: () => Promise.resolve([...names]),
      delete: (name) => {
        calls.deleted.push(name);
        return Promise.resolve(true);
      },
    },
    indexedDB: { deleteDatabase() { calls.idb += 1; } },
    setTimeout: (fn, ms) => {
      timers.push({ at: now + (Number(ms) || 0), fn });
      return timers.length;
    },
    URL,
  };
  vm.createContext(sandbox);
  vm.runInContext(WATCHDOG, sandbox, { filename: 'index.html' });
  const api = {
    win, document, css, entry, sprite, view, tabs, overlay, toast, calls, sandbox,
    fire(type, event = {}) {
      for (const l of winListeners[type] ?? []) l.fn({ type, ...event });
    },
    docFire(type) { for (const fn of docListeners[type] ?? []) fn({ type }); },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        now = next.at;
        next.fn();
        await new Promise((resolve) => setImmediate(resolve));
      }
      now = end;
      await new Promise((resolve) => setImmediate(resolve));
    },
    get box() { return document.getElementById('boot-failed'); },
    get reloadButton() { return [...(api.box?.all() ?? [])].find((e) => e.tagName === 'BUTTON') ?? null; },
    async settle() { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); },
  };
  return api;
}

const syntaxError = (extra = {}) => ({
  target: undefined,
  error: new SyntaxError("The requested module './ui/strings.js' does not provide an export named 'tPlural'"),
  message: "Uncaught SyntaxError: The requested module './ui/strings.js' does not provide an export named 'tPlural'",
  filename: 'https://example.test/app/js/app.js',
  ...extra,
});

function assertBox(p, what) {
  const box = p.box;
  assert.ok(box, `${what}: the box is shown`);
  assert.equal(box.className, 'view');
  assert.equal(box.parentNode, p.document.body);
  assert.equal(p.view.nextSibling, box, 'right after #view');
  const alert = box.children[0];
  assert.equal(alert.className, 'empty');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.match(box.text, /^Momentum couldn't start Part of the app didn't download\. Connect to the internet once, then reload\. Reload$/);
  assert.equal(p.reloadButton.className, 'btn btn--primary btn--xl');
  assert.equal(p.view.getAttribute('data-boot'), 'failed');
  for (const el of [p.view, p.tabs, p.overlay, p.toast]) assert.equal(el.hidden, true, `${el.id} hidden behind the box`);
}

// ---- structure ---------------------------------------------------------------------------------------------------------

test('index.html: the watchdog runs before the stylesheet and the entry module; js/app.js signals once it ran', () => {
  assert.ok(WATCHDOG, 'the inline <script id="boot-watchdog">');
  const head = INDEX.slice(INDEX.indexOf('<head>'), INDEX.indexOf('</head>'));
  const iWatch = head.indexOf('<script id="boot-watchdog">');
  const iCss = head.indexOf('<link rel="stylesheet" href="css/app.css" id="app-css">');
  const iEntry = head.indexOf('<script type="module" src="js/app.js" id="app-entry"></script>');
  assert.ok(iWatch >= 0 && iCss > iWatch && iEntry > iCss, 'watchdog → stylesheet → entry module, all in <head>');
  // 2.0 (merge rule 3): the per-feature stylesheets follow css/app.css, the only one the watchdog retries
  const sheets = (INDEX.match(/<link rel="stylesheet"[^>]*>/g) ?? []);
  assert.equal(sheets[0], '<link rel="stylesheet" href="css/app.css" id="app-css">');
  for (const s of sheets.slice(1)) assert.match(s, /^<link rel="stylesheet" href="css\/[a-z-]+\.css">$/, s);
  assert.ok(head.lastIndexOf('<link rel="stylesheet"') < iEntry, 'every stylesheet before the entry module');
  assert.doesNotMatch(INDEX, /getElementById\('app-entry'\)\.addEventListener/, 'the 1.0.0 listener is replaced');
  assert.match(WATCHDOG, /window\.__momentumBooted === true/);
  // js/app.js: the first statement of the browser block, before boot(); Node imports never set it
  const block = APP.slice(APP.indexOf('if (IS_BROWSER) {'));
  assert.match(block, /^if \(IS_BROWSER\) \{\n {2}window\.__momentumBooted = true;[^\n]*\n {2}boot\(\)/);
  assert.equal(APP.match(/__momentumBooted/g).length, 1, 'one line in js/app.js');
  assert.equal(globalThis.window, undefined);
});

// ---- failures shown at once -----------------------------------------------------------------------------------------

test('watchdog: a module SyntaxError from this app before js/app.js signalled shows the box at once', async () => {
  const p = page();
  p.fire('error', syntaxError());
  assertBox(p, 'link error');
  p.fire('error', syntaxError());
  p.fire('error', { target: p.entry });
  assert.equal([...p.document.body.all()].filter((e) => e.id === 'boot-failed').length, 1, 'one box only');
  // a parse error of a module served with the version query (the service worker's stored response URL)
  const q = page();
  q.fire('error', syntaxError({ error: null, message: 'Uncaught SyntaxError: Unexpected token \'}\'',
    filename: 'https://example.test/app/js/ui/views/ride.js?v=1.0.1' }));
  assertBox(q, 'parse error');
});

test('watchdog: errors that are not a failed start are ignored', async () => {
  const booted = page();
  booted.sandbox.window.__momentumBooted = true;
  booted.fire('error', syntaxError());
  assert.equal(booted.box, null, 'after the boot signal');
  const others = [
    syntaxError({ filename: 'https://cdn.example.org/widget.js' }),
    syntaxError({ filename: 'chrome-extension://abc/inject.js' }),
    syntaxError({ filename: 'https://example.test/other-app/app.js' }),
    syntaxError({ filename: '' }),
    { target: undefined, error: new TypeError('x is undefined'), message: 'Uncaught TypeError: x is undefined',
      filename: 'https://example.test/app/js/app.js' },
    { target: new FakeEl('img'), message: '' },
  ];
  for (const event of others) {
    const p = page();
    p.fire('error', event);
    assert.equal(p.box, null, `${event.filename ?? event.target?.tagName} ${event.message}`);
  }
});

test('watchdog: the entry module failing to download shows the box (after parsing, when the DOM is there)', async () => {
  const p = page({ readyState: 'loading' });
  p.fire('error', { target: p.entry });
  assert.equal(p.box, null, 'still parsing: waits for DOMContentLoaded');
  p.document.readyState = 'interactive';
  p.docFire('DOMContentLoaded');
  assertBox(p, 'download error');
});

// ---- no boot signal -----------------------------------------------------------------------------------------------------

test('watchdog: no boot signal 10 s after the load event, page visible → the box; never before', async () => {
  const p = page();
  await p.advance(60_000);
  assert.equal(p.box, null, 'the timer starts at the load event (a slow first load never trips it)');
  p.fire('load');
  await p.advance(9_999);
  assert.equal(p.box, null);
  await p.advance(1);
  assertBox(p, 'no signal');
});

test('watchdog: hidden at the deadline → the box waits until the page is visible', async () => {
  const p = page({ visible: false });
  p.fire('load');
  await p.advance(30_000);
  assert.equal(p.box, null);
  p.document.visibilityState = 'visible';
  p.docFire('visibilitychange');
  assertBox(p, 'shown again');
});

test('watchdog: the boot signal (or a view rendered by an older js/app.js) keeps the box away', async () => {
  const p = page();
  p.fire('load');
  await p.advance(3_000);
  p.sandbox.window.__momentumBooted = true;
  await p.advance(60_000);
  p.docFire('visibilitychange');
  assert.equal(p.box, null);
  const old = page();
  old.fire('load');
  old.view.appendChild(new FakeEl('div', { className: 'page' }));   // 1.0.0 js/app.js mounted a view, no flag
  await old.advance(60_000);
  assert.equal(old.box, null);
  const early = page({ visible: false });
  early.sandbox.window.__momentumBooted = true;
  early.fire('load');
  await early.advance(20_000);
  early.document.visibilityState = 'visible';
  early.docFire('visibilitychange');
  assert.equal(early.box, null, 'booted while hidden');
});

// ---- the stylesheet ------------------------------------------------------------------------------------------------------

test('watchdog: css/app.css failing is retried once as css/app.css?r=1; a second failure shows the box', async () => {
  const p = page();
  p.fire('error', { target: p.css });
  const retry = p.document.getElementById('app-css-retry');
  assert.ok(retry, 'a retry link');
  assert.equal(retry.tagName, 'LINK');
  assert.equal(retry.rel, 'stylesheet');
  assert.equal(retry.href, 'css/app.css?r=1');
  assert.equal(p.css.nextSibling, retry, 'right after the failed one');
  assert.equal(p.box, null);
  p.fire('error', { target: p.css });
  assert.equal([...p.document.head.all()].filter((e) => e.tagName === 'LINK').length, 2, 'only one retry');
  p.sandbox.window.__momentumBooted = true;   // the app may run, unstyled: the box still covers it
  p.fire('error', { target: retry });
  assertBox(p, 'stylesheet');
  assert.equal(p.sprite.style.display, 'none', 'the unstyled sprite would leave a blank box');
  assert.match(p.reloadButton.style.cssText, /min-height: 48px/, 'a button a thumb can hit, without the stylesheet');
  const js = page();
  js.fire('error', syntaxError());
  assert.equal(js.reloadButton.style.cssText, undefined, 'with the stylesheet, only its classes');
  assert.equal(js.sprite.style.display, undefined);
  const ok = page();
  ok.fire('error', { target: ok.css });
  ok.fire('load');
  ok.sandbox.window.__momentumBooted = true;
  await ok.advance(20_000);
  assert.equal(ok.box, null, 'the retry loaded');
});

// ---- Reload repairs -------------------------------------------------------------------------------------------------------

test('Reload: unregisters only this app\'s worker, deletes only momentum-shell-* caches, never IndexedDB, then reloads',
  async () => {
    const p = page();
    p.fire('error', syntaxError());
    p.reloadButton.click();
    assert.equal(p.reloadButton.disabled, true);
    await p.settle();
    assert.deepEqual(p.calls.unregistered, ['https://example.test/app/'], 'not the other app, not the origin root');
    assert.deepEqual(p.calls.deleted.sort(), ['momentum-shell-1.0.0', 'momentum-shell-1.0.1']);
    assert.equal(p.calls.idb, 0, 'IndexedDB (the rides) is never touched');
    assert.equal(p.calls.reload, 1);
    await p.advance(10_000);
    assert.equal(p.calls.reload, 1, 'once');
  });

test('Reload offline only reloads (the cache may be all there is); a hanging unregister still reloads', async () => {
  const off = page({ online: false });
  off.fire('error', { target: off.entry });
  off.reloadButton.click();
  await off.settle();
  assert.deepEqual([off.calls.unregistered, off.calls.deleted, off.calls.reload], [[], [], 1]);
  const stuck = page({ hangUnregister: true });
  stuck.fire('error', syntaxError());
  stuck.reloadButton.click();
  await stuck.settle();
  assert.equal(stuck.calls.reload, 0);
  await stuck.advance(4_000);
  assert.equal(stuck.calls.reload, 1, 'after 4 s at the latest');
  const bare = page();
  delete bare.sandbox.caches;
  bare.sandbox.navigator.serviceWorker = undefined;
  bare.fire('error', syntaxError());
  bare.reloadButton.click();
  await bare.settle();
  assert.equal(bare.calls.reload, 1, 'no service worker / Cache API: just reload');
});

// ---- diagnostics log folding (js/ble/base.js) on the real TEB6 stream --------------------------------------------------

const A_RES = '21 00 00 00';   // 2AD2 half 1: More Data + resistance (always 0 on the TEB6)
const B_ZERO = '54 0b 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00';   // half 2: speed … elapsed, all 0
const B_ELAPSED = (s) => `54 0b 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 ${(s & 0xff).toString(16).padStart(2, '0')} ${(s >> 8).toString(16).padStart(2, '0')}`;
const HR_NONE = '00 00';       // 2A37: grips not held
const FS_42 = '02 42 02 00 00 01 00 00 00 00 00 00 00 41 03';
const FS_43 = '02 43 01 00 00 00 80 00 00 00 00 c2 03';

async function connectedTeb6() {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock });
  const p = bt.addPeripheral(teb6Spec());
  const bike = new BikeConnection({ bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const done = bt.gesture(() => bike.connect());
  await clock.tick(0);
  assert.equal(await done, true, bike.lastError);
  for (const uuid of [U.IBD, U.HR, U.FFF1]) assert.ok(p.isSubscribed(uuid), uuid);
  const events = [];
  bike.on('log', (e) => events.push(e));
  return { clock, bt, p, bike, events };
}

/** The TEB6 at rest for `seconds`: 2AD2 halves at 2 Hz, grips at 4 Hz, FitShow 0x42 / 0x43 at 1 Hz, interleaved. */
function restStream(r, seconds, { b = () => B_ZERO } = {}) {
  const t0 = r.clock.t;
  const sent = { A: 0, B: 0, HR: 0, F42: 0, F43: 0 };
  for (let ms = 0; ms < seconds * 1000; ms += 125) {
    r.clock.t = t0 + ms;
    const phase = ms % 1000;
    if (phase === 0) { r.p.notify(U.IBD, A_RES); sent.A += 1; }
    if (phase === 500) { r.p.notify(U.IBD, b(ms / 1000)); sent.B += 1; }
    if (phase % 250 === 125) { r.p.notify(U.HR, HR_NONE); sent.HR += 1; }
    if (phase === 250) { r.p.notify(U.FFF1, FS_42); sent.F42 += 1; }
    if (phase === 750) { r.p.notify(U.FFF1, FS_43); sent.F43 += 1; }
  }
  return { t0, sent };
}

const rxOf = (bike, uuid, hex) => bike.getLog().filter((e) => e.kind === 'rx' && e.uuid === uuid && (!hex || e.hex === hex));

test('log folding: 61 s of the TEB6 at rest (≈ 490 notifications) are 5 entries with exact counts and spans', async () => {
  const r = await connectedTeb6();
  const before = r.bike.getLog().length;
  const setupSeq = r.bike.getLog().at(-1).seq;
  const { t0, sent } = restStream(r, 61);
  assert.deepEqual(sent, { A: 61, B: 61, HR: 244, F42: 61, F43: 61 });
  const log = r.bike.getLog();
  assert.equal(log.length, before + 5, 'one entry per distinct packet');
  const [a] = rxOf(r.bike, U.IBD, A_RES);
  const [b] = rxOf(r.bike, U.IBD, B_ZERO);
  const [hr] = rxOf(r.bike, U.HR);
  const [f42] = rxOf(r.bike, U.FFF1, FS_42);
  const [f43] = rxOf(r.bike, U.FFF1, FS_43);
  assert.deepEqual([a.count, b.count, hr.count, f42.count, f43.count], [61, 61, 244, 61, 61]);
  assert.deepEqual([hr.at - t0, hr.lastAt - t0], [125, 60_875]);
  assert.deepEqual([a.at - t0, a.lastAt - t0], [0, 60_000]);
  assert.equal(D.foldText(hr), ' · ×244 over 61 s');
  assert.match(D.formatLogEntry({ ...hr, src: 'bike' }), /^\d\d:\d\d:\d\d rx 2A37 Heart Rate Measurement: .* · 00 00 · ×244 over 61 s$/);
  assert.match(D.formatLogEntry(a), / · 21 00 00 00 · ×61 over 60 s$/);
  // every notification is in exactly one entry
  const rx = log.filter((e) => e.seq > setupSeq);
  assert.ok(rx.every((e) => e.kind === 'rx'));
  assert.equal(rx.reduce((n, e) => n + (e.count ?? 1), 0), 61 + 61 + 244 + 61 + 61);
  // 'log' events: each new entry once, each repeat as the updated entry (same seq, count + 1)
  const hrEvents = r.events.filter((e) => e.uuid === U.HR);
  assert.equal(hrEvents.length, 244);
  assert.ok(hrEvents.every((e) => e.seq === hr.seq));
  assert.deepEqual(hrEvents.map((e) => e.count ?? 1), Array.from({ length: 244 }, (_, i) => i + 1));
  assert.equal(new Set(log.map((e) => e.seq)).size, log.length, 'seq is unique');
  // copies: changing what getLog() or an event returned never changes the buffer
  r.bike.getLog().at(-1).count = 1;
  hrEvents.at(-1).count = 0;
  assert.equal(rxOf(r.bike, U.HR)[0].count, 244);
  await r.bike.disconnect();
});

test('log folding: any other entry (info, read, write, error) breaks every run; other characteristics do not', async () => {
  const r = await connectedTeb6();
  const mark = r.bike.getLog().length;
  r.p.notify(U.HR, HR_NONE);
  r.p.notify(U.IBD, A_RES);
  r.p.notify(U.HR, HR_NONE);   // a 2AD2 notification in between does not break the 2A37 run
  r.p.notify(U.IBD, A_RES);
  r.bike._log('info', 'something happened');
  r.p.notify(U.HR, HR_NONE);
  r.bike._log('tx', 'a write', { uuid: U.FFF2, hex: '02 42 42 03' });
  r.p.notify(U.HR, HR_NONE);
  r.bike._log('error', 'a failure');
  r.p.notify(U.HR, HR_NONE);
  // a read: Chrome also fires 'characteristicvaluechanged' (the subscribed battery logs it as a notification), then
  // the rx "(read)" entry, which is not a notification and breaks the runs
  await r.bike._read(U.BATTERY_LEVEL);
  r.p.notify(U.HR, HR_NONE);
  r.p.notify(U.HR, HR_NONE);
  const tail = r.bike.getLog().slice(mark).map((e) => `${e.kind}:${e.uuid === U.HR ? 'HR' : e.uuid === U.IBD ? 'IBD' : ''}${e.count ? `×${e.count}` : ''}${/\(read\)$/.test(e.text) ? '(read)' : ''}`);
  assert.deepEqual(tail, ['rx:HR×2', 'rx:IBD×2', 'info:', 'rx:HR', 'tx:', 'rx:HR', 'error:', 'rx:HR', 'rx:', 'rx:(read)',
    'rx:HR×2']);
  await r.bike.disconnect();
});

test('log folding: two different packets per characteristic stay open (alternation folds); a third closes the oldest',
  async () => {
    const r = await connectedTeb6();
    const mark = r.bike.getLog().length;
    const hr = (bpm) => `16 ${bpm.toString(16)}`;   // contact detected
    // no contact → held the grips briefly → released: the blip folds into the no-contact run
    for (const v of [HR_NONE, hr(70), HR_NONE, HR_NONE]) r.p.notify(U.HR, v);
    // held for longer: 70, 71, 72 … then released: a new no-contact entry (the old run was closed by then)
    for (const v of [hr(70), hr(71), hr(72), HR_NONE, HR_NONE]) r.p.notify(U.HR, v);
    const rows = r.bike.getLog().slice(mark).map((e) => `${e.hex}${e.count ? `×${e.count}` : ''}`);
    assert.deepEqual(rows, ['00 00×3', '16 46×2', '16 47', '16 48', '00 00×2']);
    await r.bike.disconnect();
  });

test('log folding: riding — the constant 2AD2 half folds while the other half changes every second', async () => {
  const r = await connectedTeb6();
  const mark = r.bike.getLog().length;
  for (let s = 1; s <= 30; s += 1) {
    r.clock.t += 500;
    r.p.notify(U.IBD, A_RES);
    r.clock.t += 500;
    r.p.notify(U.IBD, B_ELAPSED(s));
  }
  const rows = r.bike.getLog().slice(mark);
  assert.equal(rows.length, 31);
  assert.equal(rows[0].hex, A_RES);
  assert.equal(rows[0].count, 30);
  assert.ok(rows.slice(1).every((e) => e.count === undefined && e.hex.startsWith('54 0b')));
  await r.bike.disconnect();
});

test('log folding: 10 minutes riding stay within 500 entries; open runs keep their whole count, the oldest go first',
  async () => {
    const r = await connectedTeb6();
    const { t0, sent } = restStream(r, 600, { b: (s) => B_ELAPSED(Math.ceil(s)) });
    const log = r.bike.getLog();
    assert.equal(log.length, 500);
    const [a] = rxOf(r.bike, U.IBD, A_RES);
    const [hr] = rxOf(r.bike, U.HR);
    assert.deepEqual([a.count, a.at - t0, hr.count, hr.at - t0], [sent.A, 0, sent.HR, 125], 'still whole');
    const bs = rxOf(r.bike, U.IBD).filter((e) => e.hex !== A_RES);
    assert.equal(bs.length, 500 - 4, 'A, HR, FitShow 0x42 and 0x43 (open runs) + the newest second halves');
    assert.equal(bs.at(-1).hex, B_ELAPSED(600));
    assert.equal(bs[0].hex, B_ELAPSED(600 - bs.length + 1), 'the oldest closed entries were dropped first');
    assert.equal(log.filter((e) => e.kind === 'info' && /Subscribed/.test(e.text)).length, 0, 'setup lines aged out');
    await r.bike.disconnect();
  });

test('log folding: the strap\'s identical notifications fold too; a disconnect line ends the run', async () => {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock });
  const p = bt.addPeripheral(hrmSpec());
  const hrm = new HeartRateMonitor({ bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const done = bt.gesture(() => hrm.connect());
  await clock.tick(0);
  assert.equal(await done, true);
  const mark = hrm.getLog().length;
  for (let i = 0; i < 5; i += 1) {
    clock.t += 1000;
    p.notify(U.HR, '00 48');
  }
  await hrm.disconnect();
  const rows = hrm.getLog().slice(mark);
  assert.deepEqual(rows.map((e) => [e.kind, e.count ?? 1]), [['rx', 5], ['info', 1]]);
  assert.equal(D.foldText(rows[0]), ' · ×5 over 4.0 s');
});

// ---- Diagnostics helpers ---------------------------------------------------------------------------------------------------

const SIG = (h4) => `0000${h4}-0000-1000-8000-00805f9b34fb`;
const local = (hh, mm, ss, ms = 0) => new Date(2026, 10, 26, hh, mm, ss, ms).getTime();

test('formatLogEntry: folded entries end with "· ×n over s s" (the capture adds the last time); others unchanged', () => {
  const at = local(18, 12, 4, 125);
  const hr = { at, kind: 'rx', text: 'Heart Rate Measurement: no value (grips released)', uuid: SIG('2a37'), hex: '00 00',
    count: 244, lastAt: at + 60_750 };
  assert.equal(D.formatLogEntry(hr), '18:12:04 rx 2A37 Heart Rate Measurement: no value (grips released) · 00 00 · ×244 over 61 s');
  assert.equal(D.formatLogEntry(hr, { millis: true }),
    '18:12:04.125 rx 2A37 Heart Rate Measurement: no value (grips released) · 00 00 · ×244 over 61 s, last 18:13:04.875');
  assert.equal(D.foldText({ at, count: 3, lastAt: at + 500 }), ' · ×3 over 0.5 s');
  assert.equal(D.foldText({ at, count: 2, lastAt: at + 9_940 }), ' · ×2 over 9.9 s');
  assert.equal(D.foldText({ at, count: 2, lastAt: at + 9_960 }), ' · ×2 over 10 s', 'rounds to 10.0: whole seconds');
  assert.equal(D.foldText({ at, count: 2, lastAt: at + 10_000 }), ' · ×2 over 10 s');
  assert.equal(D.foldText({ at, count: 2 }), ' · ×2');
  for (const e of [{ at }, { at, count: 1, lastAt: at }, { at, count: 2.5 }, { at, count: '3' }, null]) {
    assert.equal(D.foldText(e), '', JSON.stringify(e));
  }
  assert.equal(D.formatLogEntry({ at, kind: 'rx', text: 'Indoor Bike Data: 80 rpm', uuid: SIG('2ad2'), hex: '44 02 9a' }),
    '18:12:04 rx 2AD2 Indoor Bike Data: 80 rpm · 44 02 9A');
  const cap = D.logCaptureText([{ ...hr, src: 'bike' }], { app: '1.0.1', device: 'Toputure TEB6 · FTMS', now: at });
  assert.match(cap.split('\n')[3], / · 00 00 · ×244 over 61 s, last 18:13:04\.875$/);
});

test('mergeLogs: a run still going on is kept by its last repeat, and listed at its first time', () => {
  const bike = [
    { seq: 1, at: 100, kind: 'rx', text: 'grips', count: 900, lastAt: 9_000 },   // started first, still going
    ...Array.from({ length: 4 }, (_, i) => ({ seq: i + 2, at: 1_000 + i, kind: 'rx', text: `b${i}` })),
  ];
  const hrm = [{ seq: 1, at: 5_000, kind: 'rx', text: 'strap' }];
  const merged = D.mergeLogs(bike, hrm, 3);
  assert.deepEqual(merged.map((e) => `${e.text}:${e.src}`), ['grips:bike', 'b3:bike', 'strap:hrm']);
  assert.deepEqual(D.mergeLogs(bike, hrm).map((e) => e.text), ['grips', 'b0', 'b1', 'b2', 'b3', 'strap']);
});

test('deviceName: the device\'s own name, else the saved bike name (never for the demo bike)', () => {
  assert.equal(D.deviceName({ name: 'Toputure TEB6' }, { savedName: 'Old name' }), 'Toputure TEB6');
  assert.equal(D.deviceName({ name: null }, { savedName: 'Toputure TEB6' }), 'Toputure TEB6');
  assert.equal(D.deviceName({}, { savedName: 'Toputure TEB6' }), 'Toputure TEB6');
  assert.equal(D.deviceName({ name: '  ' }, { savedName: 'Toputure TEB6' }), 'Toputure TEB6');
  assert.equal(D.deviceName(null, { savedName: 'Toputure TEB6' }), 'Toputure TEB6');
  assert.equal(D.deviceName({ name: null }, { savedName: 'Toputure TEB6', sim: true }), null);
  assert.equal(D.deviceName({ name: null }, { savedName: null }), null);
  assert.equal(D.deviceName({ name: null }), null);
  const src = read('js/ui/views/diagnostics.js');
  assert.match(src, /deviceName\(bike\?\.info, \{ savedName: ctx\.settings\.bike\?\.lastName, sim: bike\?\.isSim === true \}\)/);
  assert.match(src, /setText\(r\.name\.dd, bikeName\(\) \?\? DASH\)/);
  assert.match(src, /\[t\('diag\.kv\.name'\), bikeName\(\)\]/, 'the report too');
});

// ---- the app icon ----------------------------------------------------------------------------------------------------------

test('icon.svg: the ring gradient runs #FF2E93 → #FF8A4C like the PNG icons; the in-app #g-ring is unchanged', () => {
  const svg = read('assets/icons/icon.svg');
  const stops = [...svg.matchAll(/<stop offset="([\d.]+)" stop-color="(#[0-9A-Fa-f]{6})"\/>/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(stops, ['0 #FF2E93', '1 #FF8A4C']);
  assert.match(svg, /<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">/);
  assert.match(INDEX, /<linearGradient id="g-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8A4C"\/><stop offset="1" stop-color="#FF2E93"\/><\/linearGradient>/);
});
