// The three short films for social media, each 4:3, 1:1 and 9:16, in three languages. No sound: the words are in the picture.
//   node tools/media/video.mjs <folder> <folder of clips.mjs> [--film=day,moves,ride] [--lang=en,fr,de] [--size=1x1,4x3,9x16]
//   … --look=<folder>   → no film, only a sheet of 12 moments of each one, to look at first
// Needs ffmpeg. stage.js draws every frame for its moment; Chrome takes its picture; ffmpeg joins them, 30 a second.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './chrome.mjs';
import { CSS, SPRITE } from './brand.mjs';
import { dial } from '../site/build.mjs';
import { LANGS, words } from '../site/texts.mjs';

const args = process.argv.slice(2);
const opt = (name, all) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3).split(',') : all; };
const [out, clipsDir] = args.filter((a) => !a.startsWith('--')).map((p) => resolve(p));
const look = opt('look', null)?.[0];
const FPS = 30;
const SIZES = { '1x1': [1080, 1080], '4x3': [1440, 1080], '9x16': [1080, 1920] };

const T = {
  day: { line: ['Your whole day.<br>One app.', 'Toute ta journée.<br>Une seule appli.', 'Dein ganzer Tag.<br>Eine App.'],
    words: [['Weigh in', 'Vitamins', 'Drink', 'Eat', 'Move', 'Fast'], ['Se peser', 'Vitamines', 'Boire', 'Manger', 'Bouger', 'Jeûner'], ['Wiegen', 'Vitamine', 'Trinken', 'Essen', 'Bewegen', 'Fasten']],
    clips: ['weight', 'vitamins', 'water', 'food', 'player', 'fasting'] },
  moves: { line: ['88 exercises.<br>Your living room.', '88 exercices.<br>Ton salon.', '88 Übungen.<br>Dein Wohnzimmer.'],
    many: ['exercises', 'exercices', 'Übungen'],
    kinds: [['Strength', 'Stretching', 'Yoga', 'Pilates'], ['Renfo', 'Étirements', 'Yoga', 'Pilates'], ['Kraft', 'Dehnen', 'Yoga', 'Pilates']],
    does: [[['play-circle', 'Shows you'], ['stopwatch', 'Counts'], ['voice', 'Talks']], [['play-circle', 'Montre'], ['stopwatch', 'Compte'], ['voice', 'Parle']], [['play-circle', 'Zeigt'], ['stopwatch', 'Zählt'], ['voice', 'Spricht']]],
    clips: ['player'] },
  ride: { line: ['Your machine.<br>Live.', 'Ta machine.<br>En direct.', 'Dein Gerät.<br>Live.'],
    does: [[['power', 'Power'], ['cadence', 'Cadence'], ['heart', 'Pulse'], ['trophy', 'Your week']], [['power', 'Puissance'], ['cadence', 'Cadence'], ['heart', 'Pouls'], ['trophy', 'Ta semaine']], [['power', 'Leistung'], ['cadence', 'Trittfrequenz'], ['heart', 'Puls'], ['trophy', 'Deine Woche']]],
    clips: ['ride', 'progress'] },
};
const EXAMPLE = ['Example data', 'Données d’exemple', 'Beispieldaten'];

// one unit (--u) is a hundredth of the picture's shorter side
const css = `${CSS}
* { text-wrap: initial } html, body { width: 100%; height: 100%; overflow: hidden } [hidden] { display: none !important }
.film { --u: 1vmin; position: fixed; inset: 0; background: radial-gradient(55vmin 55vmin at 25% 45%, rgb(255 138 76 / .16), transparent), radial-gradient(70vmin 70vmin at 80% 60%, rgb(255 46 147 / .20), transparent), var(--bg); }
.film > * { position: absolute } .ic { width: 1em; height: 1em; flex: none }
.eg { right: 2.4vmin; bottom: 2vmin; font-size: 2vmin; color: var(--soft); z-index: 5 }
.phone { position: absolute; width: calc(40 * var(--u)); box-shadow: 0 0 0 .9vmin #14171E, 0 0 0 1.05vmin #262B37, 0 4vmin 9vmin rgb(0 0 0 / .55) } .phone canvas { display: block; width: 100% }
.clock { width: calc(46 * var(--u)) } .clock .now { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; line-height: 1.05 } .clock b { font-size: 9.5vmin; font-weight: 800; letter-spacing: -.03em; font-variant-numeric: tabular-nums } .clock span { font-size: 5vmin; font-weight: 800 }
.hand { fill: #fff; } .dial .a-fast { opacity: .7 }
.last { inset: 0; display: grid; align-content: center; justify-items: center; text-align: center; gap: 3.6vmin; opacity: 0 } .last img { width: 17vmin; height: 17vmin; border-radius: 4vmin } .last h1 { font-size: 10.4vmin; line-height: 1.04 }
.last ul { display: flex; gap: 4vmin; font-size: 3vmin; color: var(--soft) } .last li { display: flex; align-items: center; gap: 1vmin } .last li .ic { font-size: 4vmin; color: var(--ok) }
.go { display: flex; align-items: center; gap: 1.4vmin; padding: 2.2vmin 5vmin; border-radius: 99vmin; font-size: 4.4vmin; font-weight: 800; color: #1A0711; background: linear-gradient(135deg, #FF8A4C, #FF2E93) }
.one { inset: 0; display: grid; grid-template-rows: 1fr auto; justify-items: center; padding: 8vmin 8vmin 11vmin } .one .fig { display: grid; place-items: center; height: 100% } .one .fig svg { width: 76vmin; height: 62vmin } .one h2 { font-size: 13vmin; line-height: 1 }
.all { inset: 0; display: grid; align-content: center; justify-items: center; gap: 5vmin } .all h1 { font-size: 9vmin } .all b { background: linear-gradient(135deg, #FF8A4C, #FF2E93); -webkit-background-clip: text; color: transparent; font-size: 1.7em; font-variant-numeric: tabular-nums }
.all ul { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2vmin; width: 90vmin } .all li { background: var(--card); border-radius: 3.4vmin; height: 19vmin; display: grid; place-items: center; padding: 1.5vmin } .all li svg { width: 100%; height: 100% }
.show { inset: 0 } .show ul { position: absolute; display: grid; gap: 5.5vmin } .show li { display: flex; align-items: center; gap: 2.6vmin; font-size: 5.4vmin; font-weight: 800 } .show li .ic { width: 12vmin; height: 12vmin; padding: 2.8vmin; border-radius: 3.6vmin; background: var(--card2); color: #FF7DB2 }
.first { inset: 0; display: grid; align-content: center; justify-items: center; gap: 7vmin } .first ul { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4vmin } .first li { width: 27vmin; height: 27vmin; border-radius: 6vmin; background: var(--card); display: grid; place-items: center; font-size: 15vmin } .first p { font-size: 12vmin; color: #5CC8FF; line-height: 0 }
/* square */ .s1x1 .clock { left: 4vmin; top: 27vmin } .s1x1 .phone { left: 55vmin; top: 6.5vmin } .s1x1 .show ul { left: 6vmin; top: 50%; translate: 0 -50% }
.s1x1 .ride .show li { font-size: 4.3vmin; gap: 2vmin } .s1x1 .ride .show li .ic { width: 11vmin; height: 11vmin }
/* wide */ .s4x3 .clock { left: 8vmin; top: 20vmin; width: 60vmin } .s4x3 .phone { left: 80vmin; top: 5vmin; width: 41.5vmin } .s4x3 .show ul { left: 13vmin; top: 50%; translate: 0 -50% } .s4x3 .show li { font-size: 6.4vmin } .s4x3 .first ul { grid-template-columns: repeat(4, 1fr) } .s4x3 .all ul { grid-template-columns: repeat(6, 1fr); width: 121vmin }
/* tall: nothing that matters in the last sixth, the networks write there */ .s9x16 .clock { left: 21vmin; top: 12vmin; width: 58vmin } .s9x16 .phone { left: 21vmin; top: 78vmin; width: 58vmin } .s9x16 .clock b { font-size: 12vmin } .s9x16 .clock span { font-size: 6.4vmin }
.s9x16 .show ul { left: 0; right: 0; top: 15vmin; grid-template-columns: repeat(3, 1fr); gap: 2vmin } .s9x16 .show li { flex-direction: column; font-size: 4.6vmin; text-align: center } .s9x16 .show li .ic { width: 17vmin; height: 17vmin; padding: 4vmin; border-radius: 5vmin } .s9x16 .show .phone { top: 50vmin; left: 18vmin; width: 64vmin }
.s9x16 .ride .show ul { grid-template-columns: repeat(4, 1fr) } .s9x16 .ride .show li { font-size: 3.4vmin }
.s9x16 .all ul { grid-template-columns: repeat(3, 1fr) } .s9x16 .all li { height: 24vmin } .s9x16 .last { padding-bottom: 16vmin } .s9x16 .one { padding-bottom: 40vmin } .s9x16 .eg { left: 0; right: 0; bottom: auto; top: 4vmin; text-align: center; font-size: 2.4vmin }
`;
const page = (lang, size, film) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${css}</style></head><body class="s${size}">${SPRITE}<div id="stage"></div><p class="eg" style="position:fixed">${EXAMPLE[LANGS.indexOf(lang)]}</p><script type="module" src="/tools/media/stage.js"></script></body></html>`;

// its own small server: the project, the clips, and the stage for a film
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPE = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.html': 'text/html' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/stage') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(url.searchParams.get('lang'), url.searchParams.get('size'))); return; }
  const clip = url.pathname.startsWith('/clips/');
  const base = clip ? clipsDir : ROOT;
  const file = normalize(join(base, decodeURIComponent(clip ? url.pathname.slice(7) : url.pathname)));
  if (!file.startsWith(normalize(base)) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

const ffmpeg = async (list, end) => {
  let p = null;
  // a busy computer refuses a new program now and then
  for (let n = 0; !p; n += 1) { try { p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...list], { stdio: ['pipe', 'inherit', 'inherit'] }); } catch (e) { if (n > 8) throw e; await sleep(1500); } }
  p.done = new Promise((ok, no) => p.on('close', (c) => (c ? no(new Error(`ffmpeg ${c} ${end}`)) : ok())));
  return p;
};

async function make(chrome, film, lang, size) {
  const i = LANGS.indexOf(lang), t = words(lang), [w, h] = SIZES[size], d = T[film];
  const p = await chrome.page({ width: w, height: h, scale: 1, dark: true, lang, mobile: false });
  await p.go(`${base}/stage?lang=${lang}&size=${size}`);
  await p.until('window.film');
  const pick = (x) => x?.[i];
  const length = await p.run(`window.film(${JSON.stringify({ name: film, lang, clips: d.clips, line: pick(d.line), words: pick(d.words), many: pick(d.many), kinds: pick(d.kinds), does: pick(d.does), dial: film === 'day' ? dial() : '',
    start: t('start'), facts: [['install', t('fact.offline')], ['user', t('fact.account')], ['close', t('fact.ads')]] })})`);
  const frame = async (s) => { await p.run(`window.seek(${s})`); return p.png({ format: 'jpeg', quality: 94 }); };
  const name = `momentum-${film}-${size}-${lang}`;
  const feed = async (start, list) => { const proc = await start; for (const s of list) { const bytes = await frame(s); if (!proc.stdin.write(bytes)) await new Promise((ok) => proc.stdin.once('drain', ok)); } proc.stdin.end(); await proc.done; };
  if (look) {
    mkdirSync(look, { recursive: true });
    const small = size === '9x16' ? '270:480' : size === '1x1' ? '400:400' : '480:360';
    await feed(ffmpeg(['-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-', '-vf', `scale=${small},tile=${size === '9x16' ? '6x2' : '4x3'}:padding=6`, '-frames:v', '1', join(look, `${name}.png`)], name), Array.from({ length: 12 }, (_, k) => 0.15 + (k / 11) * (length - 0.3)));
  } else {
    const dir = join(out, film); mkdirSync(dir, { recursive: true });
    await feed(ffmpeg(['-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', join(dir, `${name}.mp4`)], name),
      Array.from({ length: Math.round(length * FPS) }, (_, k) => k / FPS));
  }
  if (p.errors.length) console.warn(name, p.errors);
  await p.close();
  console.log(name, `${length.toFixed(1)} s`);
}

const chrome = await launch();
try {
  const todo = opt('film', Object.keys(T)).flatMap((f) => opt('lang', LANGS).flatMap((l) => opt('size', Object.keys(SIZES)).map((s) => [f, l, s])));
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) await make(chrome, ...todo.shift()); }));
} finally { await chrome.close(); server.close(); }
