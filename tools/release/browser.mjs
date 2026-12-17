// A made-up person's phone: a headless Chrome with a profile of its own that can be opened again (an installed app), and
// small helpers in the page. Everything goes by what the page shows, as the published app gives scripts nothing else.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../media/chrome.mjs';
import { PAGE, sleep } from './site.mjs';

/** In the page. The app is opened in English, so names may be used. */
const HELP = `window.__h = {
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  top: () => [...document.querySelectorAll('dialog[open], [role=dialog]')].at(-1) ?? null,
  fk: (key) => [...document.querySelectorAll('[data-fk="' + key + '"]')].at(-1) ?? null,
  name: (e) => (e.getAttribute('aria-label') ?? e.textContent).replace(/\\s+/g, ' ').trim(),
  button: (re, root = document) => [...root.querySelectorAll('button, a')].find((b) => b.offsetParent && re.test(__h.name(b))) ?? null,
  set(e, value) { e.value = value; for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true })); },
  text: (e, n = 300) => (e?.innerText ?? '').replace(/\\u00ad/g, '').replace(/\\s+/g, ' ').trim().slice(0, n),
  /** Waits for something (12 s at most) instead of a fixed time: right after an update the first visits are slow. */
  async need(find, what = String(find)) { for (let i = 0; i < 80; i++) { const x = find(); if (x) return x; await __h.wait(150); } throw new Error('not there: ' + what); },
  async read(hash, re) { location.hash = hash; return __h.need(() => re.exec(__h.text(document.querySelector('main'), 900)), re + ' on ' + hash); },
};`;

/** The installed copies of the app shell, and whether each file in them has something in it. */
export const CACHES = `(async () => { const all = {}; for (const name of await caches.keys()) { const cache = await caches.open(name); const files = await cache.keys(); let empty = 0;
  for (const f of files) if (!(await (await cache.match(f)).arrayBuffer()).byteLength) empty++; all[name] = { files: files.length, empty }; } return all; })()`;

/** A folder for the profile; remove() at the end. */
export function newProfile() {
  const dir = mkdtempSync(join(tmpdir(), 'momentum-release-'));
  return { dir, remove() { try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* the system clears it */ } } };
}

/** The app in that profile. offline: every name of the internet resolves to nothing. */
export async function openSite(dir, { offline = false } = {}) {
  const chrome = await launch({ profile: dir, args: ['--lang=en-GB', '--accept-lang=en-GB', ...(offline ? ['--host-resolver-rules=MAP * ~NOTFOUND'] : [])] });
  try {
    const page = await chrome.page({ width: 412, height: 915, own: false, init: HELP });
    const errors = [], lost = [], asked = new Map();
    page.on((method, p) => {
      if (method === 'Runtime.exceptionThrown') errors.push((p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 300));
      if (method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
      if (method === 'Network.requestWillBeSent') asked.set(p.requestId, p.request.url);
      if (method === 'Network.loadingFailed' && !p.canceled) lost.push(`${p.errorText} ${asked.get(p.requestId) ?? ''}`);
    });
    await page.cmd('Network.enable');
    return {
      /** Runs the body of an async function in the page. */
      js: (body) => page.run(`(async () => { ${body} })()`),
      /** Waits until the body returns something. */
      async until(body, seconds = 30) {
        for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(300)) {
          const v = await page.run(`(async () => { ${body} })()`).catch(() => null);   // a page that loads again answers nothing
          if (v) return v;
        }
        return null;
      },
      open: () => page.go(PAGE),
      png: () => page.png(),
      errors, lost,
      close: () => chrome.close(),
    };
  } catch (err) { await chrome.close(); throw err; }
}

/** The app has started and its worker holds the whole shell of `version` (any version without one). */
export const installed = (app, version = '', seconds = 120) => app.until(`const w = await navigator.serviceWorker.getRegistration();
  return w?.active?.state === 'activated' && window.__momentumBooted === true && (await caches.keys()).some((k) => k.endsWith(${JSON.stringify(version ? `-${version}` : '')}));`, seconds);
