// The installed Chrome without a window, driven over its own debugging protocol. No package needed (Node 22 or newer).
// Used by shots.mjs (pictures of the app), print.mjs (PDF and PNG) and video.mjs (films).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PLACES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Starts Chrome with an empty profile of its own (never the one somebody uses), deleted by close(). `profile`: a folder of
 * the caller instead, which stays, so the same copy of the app can be opened again. `args`: more of Chrome's own flags.
 */
export async function launch({ profile = null, args = [] } = {}) {
  const exe = PLACES.find((p) => p && existsSync(p));
  if (!exe) throw new Error('Chrome not found: set CHROME to its path');
  const dir = profile ?? mkdtempSync(join(tmpdir(), 'momentum-media-'));
  const portFile = join(dir, 'DevToolsActivePort');
  rmSync(portFile, { force: true });   // of the time before
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-sync',
    '--font-render-hinting=none', '--force-color-profile=srgb', ...args, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 200 && !existsSync(portFile); i += 1) await sleep(50);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });

  let last = 0;
  const waiting = new Map();
  const listeners = new Set();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { done, fail } = waiting.get(m.id) ?? {};
      if (!done) return;   // too late
      waiting.delete(m.id);
      if (m.error) fail(new Error(m.error.message)); else done(m.result);
    } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((done, fail) => {
    last += 1;
    const id = last;
    // never wait for ever for a page that hangs; two minutes are enough for the longest film frame or PDF
    const timer = setTimeout(() => { if (waiting.delete(id)) fail(new Error(`no answer from the page: ${method}`)); }, 120_000);
    timer.unref();
    const over = (then) => (x) => { clearTimeout(timer); then(x); };
    waiting.set(last, { done: over(done), fail: over(fail) });
    ws.send(JSON.stringify({ id: last, method, params, sessionId }));
  });

  return {
    /** A tab with its own storage, or (`own: false`) with the profile's, which outlives it. */
    async page({ width = 390, height = 844, scale = 2, dark = true, mobile = true, lang = 'en', init = '', own = true } = {}) {
      const { browserContextId } = own ? await send('Target.createBrowserContext') : {};
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const cmd = (method, params) => send(method, params, sessionId);
      const errors = [];
      listeners.add((m) => {
        if (m.sessionId !== sessionId) return;
        if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      });
      await cmd('Page.enable');
      await cmd('Runtime.enable');
      const size = (w, h, s = scale, mob = mobile) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: mob });
      await size(width, height);
      await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await cmd('Emulation.setLocaleOverride', { locale: { en: 'en-GB', fr: 'fr-FR', de: 'de-DE' }[lang] ?? lang });
      if (init) await cmd('Page.addScriptToEvaluateOnNewDocument', { source: init });
      const page = {
        cmd, errors, size,
        /** Hears every event of this tab: (method, params). */
        on(hear) { listeners.add((m) => { if (m.sessionId === sessionId) hear(m.method, m.params); }); },
        /** Opens an address, or loads the page again (no address). */
        async go(url = null) {
          const loaded = new Promise((done, fail) => {
            const timer = setTimeout(() => fail(new Error(`did not load: ${url ?? 'again'}`)), 30000);
            const l = (m) => {
              if (m.sessionId !== sessionId || m.method !== 'Page.loadEventFired') return;
              clearTimeout(timer); listeners.delete(l); done();
            };
            listeners.add(l);
          });
          await (url === null ? cmd('Page.reload') : cmd('Page.navigate', { url }));
          await loaded;
        },
        async run(expression) {
          const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
          return r.result.value;
        },
        async until(expression, ms = 15000) {
          for (let t = 0; t < ms; t += 100) { if (await page.run(`!!(${expression})`)) return; await sleep(100); }
          throw new Error(`waited in vain for: ${expression}`);
        },
        /** PNG bytes of the window, or of `clip` (CSS px); `clear`: without the page's own background. */
        async png({ clip = null, clear = false, format = 'png', quality } = {}) {
          if (clear) await cmd('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
          const { data } = await cmd('Page.captureScreenshot', { format, quality, captureBeyondViewport: clip !== null, ...(clip ? { clip: { scale: 1, ...clip } } : {}) });
          return Buffer.from(data, 'base64');
        },
        async pdf(params) { return Buffer.from((await cmd('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, ...params })).data, 'base64'); },
        async close() { await (own ? send('Target.disposeBrowserContext', { browserContextId }) : send('Target.closeTarget', { targetId })); },
      };
      return page;
    },
    async close() {
      const gone = new Promise((done) => { if (proc.exitCode !== null) done(); else proc.once('exit', done); });
      await Promise.race([send('Browser.close').catch(() => {}), gone]);
      await Promise.race([gone, sleep(5000)]);
      proc.kill();
      if (profile) return;
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* Chrome still holds a file: the system clears it */ }
    },
  };
}
