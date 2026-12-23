// The real app in a headless Chrome of its own, with made-up data, to look at and to tap: what check.mjs and pictures.mjs
// run on, and any script of your own (README.md). It brings its own small server for the checkout it shows, on a free port,
// and an empty profile; both are gone after stop(). Nobody's real data, nothing leaves this computer.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clock } from '../media/app.mjs';
import { launch, sleep } from '../media/chrome.mjs';
import { measure } from './measure.mjs';
import { BY_HAND } from './pages.mjs';

export { sleep };

/** This checkout. */
export const HERE = resolve(fileURLToPath(new URL('../..', import.meta.url)));
/** The moment the app believes it is: a Thursday evening. */
export const MOMENT = new Date(2026, 11, 17, 18, 42).getTime();
/** CSS px. rider: a phone with large text, the narrowest page the app is used on. */
export const SIZES = { rider: [320, 648], small: [360, 740], phone: [412, 915], landscape: [844, 390], tablet: [820, 1180], desktop: [1280, 800] };

const freePort = () => new Promise((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

/** tools/serve.mjs of that checkout (each serves its own folder), never one that runs already. */
async function serveFolder(root) {
  const port = await freePort();
  const proc = spawn(process.execPath, [join(root, 'tools/serve.mjs'), String(port)], { stdio: 'ignore' });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 200; i += 1) {
    if (await fetch(`${url}index.html`, { method: 'HEAD' }).then((r) => r.ok, () => false)) return { url, stop: () => proc.kill() };
    await sleep(50);
  }
  proc.kill();
  throw new Error(`no server for ${root}`);
}

// ---- in the page -----------------------------------------------------------------------------------------------------

/** GPS by hand: __pos(latitude, longitude) puts the phone there, for everybody who watches. */
const GPS = `(() => {
  let last = null, n = 0;
  const subs = new Map();
  const at = () => ({ coords: { latitude: last[0], longitude: last[1], accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() });
  const gps = { getCurrentPosition: (ok) => setTimeout(() => last && ok(at()), 30),
    watchPosition: (ok) => { subs.set(++n, ok); if (last) setTimeout(() => ok(at()), 30); return n; }, clearWatch: (i) => subs.delete(i) };
  Object.defineProperty(navigator, 'geolocation', { get: () => gps, configurable: true });
  const ask = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (d) => d?.name === 'geolocation' ? Promise.resolve({ state: 'granted', addEventListener() {}, removeEventListener() {}, onchange: null }) : ask(d);
  window.__pos = (latitude, longitude) => { last = [latitude, longitude]; for (const ok of subs.values()) ok(at()); };
  window.__pos(52.52, 13.405);
})();`;

/**
 * What the console said and what nobody caught, kept in the page; and how often every ride was read from the database. Those
 * records are everybody's (db.rides.list, 4.17.1), so they come frozen here: code that changes one is an error of the page.
 */
const LOG = `window.__log = [];
for (const k of ['error', 'warn']) { const say = console[k].bind(console); console[k] = (...a) => { window.__log.push(k + ': ' + a.map((x) => x?.stack ?? (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ').slice(0, 400)); say(...a); }; }
addEventListener('unhandledrejection', (e) => window.__log.push('unhandled: ' + (e.reason?.stack ?? e.reason)));
window.__rideReads = 0;
const freeze = (v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const result = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'result').get;
for (const proto of [IDBIndex.prototype, IDBObjectStore.prototype]) { const all = proto.getAll; proto.getAll = function (...a) {
  const req = all.apply(this, a), store = this.objectStore ?? this;
  if (store.name !== 'rides') return req;
  window.__rideReads += 1;
  if (store.transaction.mode === 'readonly') Object.defineProperty(req, 'result', { get() { const list = result.call(req); list.forEach(freeze); return list; } });
  return req;
}; }`;

/** Small helpers in the page: what is seen, what is on top, a control's name. */
const HELP = `window.__look = {
  seen(e) { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]'); },
  top() { return [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].filter(this.seen).at(-1) ?? null; },
  name(e) { return (e.getAttribute('aria-label') ?? e.innerText ?? e.textContent ?? '').replace(/\\s+/g, ' ').trim(); },
  /** The page (or the sheet on top) stands still: the same text, the same height. */
  print() { const r = this.top() ?? document.querySelector('#view') ?? document.body; const b = r.getBoundingClientRect(); return [location.hash, r.innerText.length, r.querySelectorAll('*').length, Math.round(b.top), Math.round(b.height), ...[...r.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 40).slice(0, 4).map((e) => e.scrollHeight)].join(); },
};`;

const CONTROLS = 'button, a, [role=button], [role=tab], [role=switch], [role=radio], [role=menuitem], [role=option], input, select, textarea, label, summary';

/**
 * A server for `root` and a Chrome, until stop().
 * @param {{ root?: string }} [o] the checkout to look at (default: this one)
 */
export async function start({ root = HERE } = {}) {
  const server = await serveFolder(resolve(root));
  let chrome;
  try { chrome = await launch(); } catch (err) { server.stop(); throw err; }
  return {
    url: server.url,
    open: (options) => open(chrome, server.url, options),
    async stop() { try { await chrome.close(); } finally { server.stop(); } },
  };
}

/**
 * Opens the app in a tab with its own storage.
 * data: 'month' (a made-up month of everything), 'rides' (and 40 rides with every second), 'bare' (set up, nothing in
 * it), 'new' (the first start). size: a SIZES name or [width, height]. out: the folder for shot(). query: '&demo=1' is
 * the demo bike. Everything else has a default that check.mjs uses.
 */
async function open(chrome, base, { lang = 'en', theme = 'dark', size = 'rider', scale = 2, data = 'month', at = MOMENT, query = '', out = null } = {}) {
  const [width, height] = Array.isArray(size) ? size : SIZES[size];
  const touch = width < 1100;
  const page = await chrome.page({ width, height, scale, dark: theme === 'dark', lang, mobile: touch,
    init: `window.__lang = ${JSON.stringify(lang)}; try { localStorage.setItem('momentum.lang', '${lang}'); localStorage.setItem('momentum.theme', '${theme}'); } catch (e) {}\n${clock(at)}\n${LOG}\n${GPS}\n${HELP}` });
  const { cmd, run } = page;
  await cmd('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: 5 });
  await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });   // several tabs at once: each believes it is in front
  if (out) mkdirSync(out, { recursive: true });

  const booted = 'window.__momentumBooted && window.__momentum && document.querySelector("#view")?.textContent.length > 20';
  const address = `${base}?db=media-look&nolock=1${query}`;
  await page.go(address);
  if (data === 'new') await page.until('window.__momentumBooted', 60000);
  else {
    await page.until('window.__momentumBooted && window.__momentum', 60000);
    if (data === 'bare') {
      await run(`window.__momentum.saveSettings({ onboarded: true, profileSkipped: false, language: '${lang}', display: { theme: '${theme}' }, data: { lastBackupAt: Date.now() },
        profile: { name: '', weightKg: 76, heightCm: 178, birthDate: '1990-05-20', sex: 'male', heightSet: true } })`);
    } else {
      await run(`import('/tools/media/day.js').then((m) => m.fill({ lang: '${lang}', theme: '${theme}' }))`);
      // 4.19.0: a few activities added by hand, as the app's sheet stores them (pages.mjs says which)
      await run(`(async () => { const day = new Date(); for (const [ago, hour, min, sport] of ${JSON.stringify(BY_HAND)}) {
        const startedAt = new Date(day.getFullYear(), day.getMonth(), day.getDate() - ago, hour).getTime();
        await window.__momentum.db.rides.put({ id: 'm-h' + ago, kind: 'cardio', sport, source: 'hand', startedAt, endedAt: startedAt + min * 60000,
          name: null, laps: [], summary: { movingSec: min * 60, elapsedSec: min * 60 } }, null); } })()`);
    }
    if (data === 'rides') {
      await run(`(async () => { const { generateRides } = await import('/dev/seed.js');
        for (const x of generateRides({ seed: 7, count: 40, weeks: 14, now: Date.now() }).rides) { const { ride, streams } = x.ride ? x : { ride: x, streams: x.streams }; await window.__momentum.db.rides.put(ride, streams ?? null); } })()`);
    }
    await page.go();
    await page.until(booted, 60000);
  }

  const app = {
    page, cmd, run, until: page.until, sleep,
    /** Waits until the page stands still (no change for `quiet` ms), at most `max` ms. */
    async settle({ quiet = 220, max = 4000 } = {}) {
      await sleep(80);
      let last = null, since = Date.now();
      for (const end = since + max; Date.now() < end;) {
        const now = await run('window.__look.print()').catch(() => null);
        if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quiet) return;
        await sleep(60);
      }
    },
    /** Exceptions, console errors and warnings, rejections nobody caught: those since it was asked last. */
    async errors() { return [...page.errors.splice(0), ...(await run('window.__log?.splice(0) ?? []'))]; },
    /** A page inside the app, by its hash. */
    async show(hash) {
      // the router clears #view and builds the new page in it, after it has fetched the page's module
      await run(`(() => { const page = document.querySelector('#view').firstElementChild; window.__look.left = location.hash === ${JSON.stringify(hash)} ? null : page; location.hash = ${JSON.stringify(hash)}; })()`);
      // a page with something unsaved does not let go: then the address as a new start
      await page.until('!window.__look.left?.isConnected', 2500).catch(async () => { await page.go(`${address}&again=${Date.now()}${hash}`); await page.until(booted, 60000); });
      await app.settle();
    },
    /** Loads the page again: an update, or the phone that closed the app. */
    async reload() { await page.go(); await page.until(booted, 60000); await app.settle(); },
    async back() { await run('history.back()'); await app.settle(); },
    /** A real tap: on a CSS selector, or on the control whose name fits a RegExp. long: holds that many ms. */
    async tap(what, { nth = 0, long = 0, wait = null } = {}) {
      const list = what instanceof RegExp ? `[...root.querySelectorAll(${JSON.stringify(CONTROLS)})].filter((e) => (${what}).test(L.name(e)))` : `[...root.querySelectorAll(${JSON.stringify(what)})]`;
      const find = () => run(`(() => { const L = window.__look, root = L.top() ?? document; const e = ${list}.filter(L.seen).at(${nth}); if (!e) return null;
        e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      let spot = await find();
      for (let i = 0; i < 30 && !spot; i += 1) { await sleep(100); spot = await find(); }   // a page that is still being built
      if (!spot) throw new Error(`nothing to tap: ${what}`);
      const mouse = (type) => cmd('Input.dispatchMouseEvent', { type, ...spot, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) });
      await mouse('mouseMoved'); await mouse('mousePressed');
      if (long) await sleep(long);
      await mouse('mouseReleased');
      if (wait === null) await app.settle(); else await sleep(wait);
    },
    /** Types into the field in focus, or into `field` first. */
    async type(text, field = null) {
      if (field) await run(`(() => { const e = document.querySelector(${JSON.stringify(field)}); e.focus(); e.select?.(); })()`);
      await cmd('Input.insertText', { text: String(text) });
      await app.settle();
    },
    async resize(w, h) { await page.size(w, h); await app.settle(); },
    /** The page's clock runs k times as fast. */
    speed: (k) => run(`window.__speed(${k})`),
    /** What can be read: the page, then the sheet on top. */
    text: () => run(`(() => { const t = (e) => (e?.innerText ?? '').replace(/\\n{2,}/g, '\\n').trim(); const d = window.__look.top(); return location.hash + '\\n' + t(document.querySelector('#view')) + (d ? '\\n--- SHEET\\n' + t(d) : ''); })()`),
    /** The faults on screen (measure.mjs). first: JavaScript that puts something else on the page just before. */
    measure: (options = {}, first = '') => run(`(() => { ${first}\n return (${measure})(${JSON.stringify(options)}); })()`),
    /** A picture in `out`; full: the whole page instead of the window. */
    async shot(file, { full = false } = {}) {
      const path = join(out, `${file}.png`);
      const [w, h] = await run('[innerWidth, innerHeight]');
      // the page scrolls inside .page, a sheet inside its body: the window as tall as the content for one picture
      const more = !full ? 0 : await run(`Math.max(0, ...[...(window.__look.top() ?? document).querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 100).map((e) => e.scrollHeight - e.clientHeight))`);
      if (more > 4) { await page.size(w, Math.min(h + more, 7000)); await sleep(400); }
      writeFileSync(path, await page.png());
      if (more > 4) { await page.size(w, h); await sleep(250); }
      return path;
    },
    close: () => page.close(),
  };
  await app.settle();
  return app;
}
