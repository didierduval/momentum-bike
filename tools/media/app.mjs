// Opens the real app in Chrome with the made-up month of day.js, at a chosen moment, and lets its clock run faster.
import { sleep } from './chrome.mjs';

/** A quiet Thursday evening. The pictures say 18:42 whatever the time is when they are made. */
export const MOMENT = new Date(2027, 2, 11, 18, 42).getTime();

/** In the page: Date starts at `start`; __speed(k) makes Date, performance.now() and the timers run k times as fast, __jump(ms) moves the wall clock. */
export const clock = (start) => `(() => {
  const D = Date, perf = performance.now.bind(performance), st = setTimeout.bind(window), si = setInterval.bind(window);
  let k = 1, real0 = D.now(), fake0 = Number(sessionStorage.getItem('media.now')) || ${start}, p0 = perf(), pf0 = p0;
  const now = () => Math.round(fake0 + (D.now() - real0) * k);
  window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } };
  performance.now = () => pf0 + (perf() - p0) * k;
  window.setTimeout = (f, ms = 0, ...a) => st(f, ms / k, ...a);
  window.setInterval = (f, ms = 0, ...a) => si(f, ms / k, ...a);
  window.__speed = (next) => { fake0 = now(); real0 = D.now(); pf0 = performance.now(); p0 = perf(); k = next; };
  window.__jump = (ms) => { fake0 += ms; };
  addEventListener('pagehide', () => sessionStorage.setItem('media.now', String(now())));
  Object.defineProperty(navigator, 'languages', { get: () => [window.__lang], configurable: true });
})();`;

export async function openApp(chrome, base, { lang = 'en', theme = 'dark', width = 390, height = 844, scale = 2, start = MOMENT, query = '' } = {}) {
  const page = await chrome.page({ width, height, scale, dark: theme === 'dark', lang,
    init: `window.__lang = ${JSON.stringify(lang)}; try { localStorage.setItem('momentum.lang', '${lang}'); localStorage.setItem('momentum.theme', '${theme}'); } catch (e) {}\n${clock(start)}` });
  const url = `${base}?db=media&nolock=1${query}`;
  await page.go(url);
  await page.until('window.__momentumBooted && window.__momentum');
  await page.run(`import('/tools/media/day.js').then((m) => m.fill({ lang: '${lang}', theme: '${theme}' }))`);
  await page.go();
  await page.until('window.__momentumBooted && window.__momentum && document.querySelector("#view")?.textContent.length > 50');
  // no card that only greets, no scroll bar
  await page.run(`new Promise((done) => setTimeout(() => { document.querySelectorAll('#view .notice__close').forEach((b) => b.click()); done(); }, 700))`);
  await page.run(`(() => { const s = document.createElement('style'); s.textContent = '*{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}'; document.head.append(s); })()`);
  page.show = async (hash, wait = 700) => { await page.run(`location.hash = ${JSON.stringify(hash)}`); await sleep(wait); };
  return page;
}
