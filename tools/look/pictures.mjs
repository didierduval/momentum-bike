// Pictures of the app to look at, with one sheet that has them side by side:
//   node tools/look/pictures.mjs <folder> [--only today,food] [--lang fr] [--theme light] [--size rider] [--data rides] [--full] [--root <checkout>]
// The names are those of pages.mjs (pages and sheets; default: every page). --size: rider, small, phone, landscape, tablet,
// desktop or 390x844. --full: the whole page instead of the window.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { SIZES, start, sleep } from './app.mjs';
import { PAGES, SHEETS, closeSheets } from './pages.mjs';
import { launch } from '../media/chrome.mjs';

const { values: ask, positionals: [out] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string', default: Object.keys(PAGES).join() },
  lang: { type: 'string', default: 'en' }, theme: { type: 'string', default: 'dark' }, size: { type: 'string', default: 'rider' },
  data: { type: 'string', default: 'rides' }, full: { type: 'boolean', default: false }, root: { type: 'string' } } });
if (!out) throw new Error('node tools/look/pictures.mjs <folder> …: where should they go?');
const size = SIZES[ask.size] ?? ask.size.split('x').map(Number);

/** All of them on one sheet, `cell` px wide each. */
async function sheet(file, pictures, cell) {
  const cols = Math.min(pictures.length, Math.max(1, Math.floor(1900 / (cell + 12)))), width = cols * (cell + 12) + 12;
  const chrome = await launch();
  try {
    const page = await chrome.page({ width, height: 800, scale: 1, mobile: false });
    const figures = pictures.map((p) => `<figure style="margin:0"><figcaption style="color:#fff;padding:2px 0">${basename(p, '.png')}</figcaption><img style="width:${cell}px;display:block" src="data:image/png;base64,${readFileSync(p).toString('base64')}"></figure>`).join('');
    await page.run(`document.documentElement.innerHTML = ${JSON.stringify(`<body style="margin:12px;background:#777;font:12px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:12px;align-items:start">${figures}</body>`)}`);
    await sleep(600);
    writeFileSync(file, await page.png({ clip: { x: 0, y: 0, width, height: await page.run('document.documentElement.scrollHeight') } }));
  } finally { await chrome.close(); }
}

const look = await start({ root: ask.root });
const made = [];
try {
  const app = await look.open({ lang: ask.lang, theme: ask.theme, data: ask.data, size, out, scale: 1.5 });
  for (const name of ask.only.split(',')) {
    const [hash, ...taps] = SHEETS[name] ?? [PAGES[name]];
    if (!hash) throw new Error(`no page or sheet is called ${name} (pages.mjs)`);
    await app.show(hash);
    for (const x of taps) await app.tap(x);
    made.push(await app.shot(`${name}-${ask.lang}-${ask.theme}-${ask.size}`, { full: ask.full }));
    await closeSheets(app);
  }
} finally { await look.stop(); }
const all = join(out, `all-${ask.lang}-${ask.theme}-${ask.size}.png`);
await sheet(all, made, Math.min(size[0], 420));
console.log(`${made.length} pictures, side by side in ${all}`);
