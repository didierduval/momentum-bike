// Pictures of any page of this project, to look at: node tools/media/look.mjs <folder> <width>x<height> <dark|light> <path> …
// Writes the whole page and says what the page's console reported and whether it is wider than the window.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './chrome.mjs';
import { serve } from './serve.mjs';

const [out, size, theme, ...paths] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(out, { recursive: true });
const server = await serve();
const chrome = await launch();
try {
  for (const path of paths) {
    const page = await chrome.page({ width, height, scale: 1, dark: theme === 'dark', mobile: width < 900 });
    await page.go(server.url + path);
    await sleep(500);
    const full = await page.run('document.documentElement.scrollHeight');
    await page.run(`(async () => { for (let y = 0; y < ${full}; y += 600) { scrollTo(0, y); await new Promise((d) => setTimeout(d, 90)); } scrollTo(0, 0); })()`);
    await sleep(1600);
    const wide = await page.run('document.documentElement.scrollWidth');
    const broken = await page.run('[...document.images].filter((i) => !i.naturalWidth).map((i) => i.src)');
    const name = `${path.replace(/^site\//, '').replace(/\W+/g, '-') || 'index'}-${width}-${theme}`;
    writeFileSync(`${out}/${name}.png`, await page.png({ clip: { x: 0, y: 0, width, height: Math.min(full, 9000) } }));
    console.log(name, full, wide > width ? `TOO WIDE ${wide}` : 'fits', broken.length ? broken : '', page.errors.length ? page.errors : '');
    await page.close();
  }
} finally { await chrome.close(); server.stop(); }
