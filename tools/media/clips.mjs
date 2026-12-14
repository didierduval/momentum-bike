// Short recordings of the real app with the made-up month, frame by frame, for the films (video.mjs).
//   node tools/media/clips.mjs <folder> [--lang=en,fr,de] [--only=water,player]
// The app's clock, its timers and its animations run at a fifth of their speed while the pictures are taken, so that a clip
// plays back smoothly at full speed. Each clip is <folder>/<language>/<name>/0000.jpg … with its times in clip.json.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep } from './chrome.mjs';
import { serve } from './serve.mjs';
import { openApp } from './app.mjs';
import { lowPoint, startPlayer, startRide } from './shots.mjs';

const args = process.argv.slice(2);
const opt = (name, all) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.split('=')[1].split(',') : all; };
const SLOW = 5;

/** Takes pictures for `ms` of the app's time. `act`: [[ms, what to run in the page], …] */
async function record(page, dir, ms, act = []) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  await page.cmd('Animation.enable');
  await page.cmd('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
  await page.run(`__speed(${1 / SLOW})`);
  const todo = [...act];
  const times = [];
  const start = performance.now();
  for (let t = 0; t < ms; t = (performance.now() - start) / SLOW) {
    while (todo.length && todo[0][0] <= t) await page.run(todo.shift()[1]);
    const bytes = await page.png({ format: 'jpeg', quality: 92 });
    writeFileSync(join(dir, `${String(times.length).padStart(4, '0')}.jpg`), bytes);
    times.push(Math.round(t));
  }
  writeFileSync(join(dir, 'clip.json'), JSON.stringify({ ms, times }));
  await page.run('__speed(1)');
  await page.cmd('Animation.setPlaybackRate', { playbackRate: 1 });
  return times.length;
}

const tap = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click()`;
const scroll = (to, ms) => `(() => { const el = [...document.querySelectorAll('#view, #view *, html')].find((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)) ?? document.scrollingElement;
  const from = el.scrollTop, start = performance.now(); const go = () => { const k = Math.min(1, (performance.now() - start) / ${ms}); el.scrollTop = from + (${to} - from) * (k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2); if (k < 1) requestAnimationFrame(go); }; go(); })()`;

const CLIPS = {
  today: async (p, dir) => { await p.show('#/today'); return record(p, dir, 2600, [[700, scroll(420, 1200)]]); },
  food: async (p, dir) => { await p.show('#/food'); return record(p, dir, 2400, [[700, scroll(360, 1300)]]); },
  weight: async (p, dir) => { await p.show('#/weight'); return record(p, dir, 2400, [[600, scroll(330, 1300)]]); },
  fasting: async (p, dir) => { await p.show('#/fasting'); return record(p, dir, 2200); },
  progress: async (p, dir) => { await p.show('#/progress'); return record(p, dir, 2600, [[700, scroll(380, 1300)]]); },
  vitamins: async (p, dir) => { await p.show('#/supplements'); return record(p, dir, 2000); },
  player: async (p, dir) => { await startPlayer(p); await lowPoint(p); return record(p, dir, 7500); },
  // last: its "250 ml added" stays on the screen for a while
  water: async (p, dir) => { await p.show('#/water'); return record(p, dir, 2600, [[700, tap('[data-fk="quick-0"]')]]); },
};

const out = args.find((a) => !a.startsWith('--'));
const only = opt('only', [...Object.keys(CLIPS), 'ride']);
const server = await serve();
const chrome = await launch();
try {
  await Promise.all(opt('lang', ['en', 'fr', 'de']).map(async (lang) => {
    const open = (query = '') => openApp(chrome, server.url, { lang, scale: 2, query });
    const page = await open();
    for (const [name, make] of Object.entries(CLIPS)) if (only.includes(name)) console.log(lang, name, await make(page, join(out, lang, name)));
    if (only.includes('ride')) {
      const demo = await open('&demo=1');
      await startRide(demo);
      // the demo rider stops for a moment now and then: not in the film, so once more when the power falls
      for (let i = 0; i < 6; i += 1) {
        await demo.run('window.__low = 999; clearInterval(window.__watch); window.__watch = setInterval(() => { __low = Math.min(__low, Number(document.querySelector(".hero__num")?.textContent) || 0); }, 100)');
        const n = await record(demo, join(out, lang, 'ride'), 7000);
        const low = await demo.run('__low');
        console.log(lang, 'ride', n, `lowest ${low} W`);
        if (low >= 100) break;
        await sleep(4000);
      }
    }
  }));
} finally { await chrome.close(); server.stop(); }
await sleep(0);
