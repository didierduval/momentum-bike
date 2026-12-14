// Pictures of the real app with the made-up month (day.js), in every language, dark and light.
//   node tools/media/shots.mjs                       → site/img/app/<language>/<name>-<theme>.webp (what the website shows)
//   node tools/media/shots.mjs <folder> --png        → the same as PNG, three times as sharp, for print and films
//   … --only=today,ride --lang=en --theme=dark       → some of them
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './chrome.mjs';
import { serve } from './serve.mjs';
import { openApp } from './app.mjs';

const args = process.argv.slice(2);
const opt = (name, all) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.split('=')[1].split(',') : all; };
const png = args.includes('--png');
const out = resolve(args.find((a) => !a.startsWith('--')) ?? fileURLToPath(new URL('../../site/img/app/', import.meta.url)));

/** Pages that only need their address: name → address, or [address, px to scroll down]. */
const PAGES = { today: '#/today', food: '#/food', water: '#/water', fasting: '#/fasting', vitamins: '#/supplements', weight: '#/weight',
  measures: '#/measures', height: '#/height', progress: '#/progress', create: '#/create', workout: '#/workout/st-full-body', yoga: '#/workouts?section=yoga',
  fitness: '#/stats?only=fitness', badges: '#/badges', train: '#/workouts' };
const LIVE = ['player', 'ride'];
const only = opt('only', [...Object.keys(PAGES), ...LIVE]);

const press = (page, sel) => page.run(`document.querySelector(${JSON.stringify(sel)}).click()`);

/** A workout under way: the first exercise of the full body circuit, its figure moving. */
export async function startPlayer(page, id = 'st-full-body') {
  await page.show(`#/workout/${id}`);
  await page.until('document.querySelector(".wp-start")');
  await press(page, '.wp-start');
  await page.until('location.hash === "#/train" && document.querySelector(".sp-ctl__btn")');
  await page.run('__speed(8)');
  await page.until('document.querySelector("[data-phase=work], .sp-did__step")?.offsetParent', 8000).catch(() => {});
  await sleep(1300);
  await page.run('__speed(1)');
}

/** Waits for the figure's lowest moment, the clearest picture of a squat. */
export const lowPoint = (page) => page.run(`(async () => {
  const size = () => document.querySelector('.fig-host svg.fig > g')?.getBBox().height ?? 0;
  const wait = () => new Promise((done) => requestAnimationFrame(done));
  const tall = size();
  for (const end = performance.now() + 25000; performance.now() < end; await wait()) if (size() < tall * 0.74) return;
})()`);

/** A ride under way on the app's own demo bike. Faster than 3 times the bike's metres come too quickly to count.
 * @param {number} minutes shown on its clock, about */
export async function startRide(page, minutes = 8) {
  await page.show('#/ride', 1200);
  await page.run('[...document.querySelectorAll("button")].filter((b) => /^(Got it|Compris|Verstanden|OK)$/.test(b.textContent.trim())).forEach((b) => b.click())');
  await page.until('document.querySelector("[data-fk=start]")');
  await press(page, '[data-fk=start]');
  await page.until('document.documentElement.dataset.ride === "riding"');
  await page.run('(window.__momentum.bike?.source ?? window.__momentum.bike)?.setRider?.({ holdGrips: true })');
  await page.run('__speed(3)');
  await sleep((minutes * 60_000) / 3);
  await page.run('__speed(1)');
  // the demo rider eases off now and then: wait for the legs to turn again
  for (let i = 0; i < 40 && !(await page.run('Number(document.querySelector(".hero__num")?.textContent) > 118')); i += 1) await sleep(500);
}

async function series(chrome, base, lang, theme) {
  const dir = join(out, lang);
  mkdirSync(dir, { recursive: true });
  const save = async (page, name) => writeFileSync(join(dir, `${name}-${theme}.${png ? 'png' : 'webp'}`),
    await page.png(png ? {} : { format: 'webp', quality: 82 }));
  const open = (query = '') => openApp(chrome, base, { lang, theme, scale: png ? 3 : 1.6, query });
  const page = await open();
  for (const [name, hash] of Object.entries(PAGES)) if (only.includes(name)) { await page.show(hash, 900); await save(page, name); }
  if (only.includes('player')) { await startPlayer(page); await lowPoint(page); await save(page, 'player'); }
  const errors = [...page.errors];
  await page.close();
  if (only.includes('ride')) {
    const demo = await open('&demo=1');
    await startRide(demo);
    await save(demo, 'ride');
    errors.push(...demo.errors);
    await demo.close();
  }
  if (errors.length) console.warn(lang, theme, errors);
}

if (process.argv[1] && import.meta.url.endsWith('/shots.mjs') && process.argv[1].endsWith('shots.mjs')) {
  const server = await serve();
  const chrome = await launch();
  try {
    await Promise.all(opt('lang', ['en', 'fr', 'de']).flatMap((lang) => opt('theme', ['dark', 'light']).map((theme) => series(chrome, server.url, lang, theme))));
    console.log(`done: ${out}`);
  } finally { await chrome.close(); server.stop(); }
}
