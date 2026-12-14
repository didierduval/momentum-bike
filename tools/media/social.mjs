// Pictures for social media: "day", "moves" and "ride", in 4:3, 1:1, 9:16 and 16:9, in three languages.
//   node tools/media/social.mjs <folder> <folder of shots.mjs --png>
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch } from './chrome.mjs';
import { serve } from './serve.mjs';
import { print } from './print.mjs';
import { CSS, LIGHT, LOGO, SPRITE, figure, ic } from './brand.mjs';
import { dial } from '../site/build.mjs';
import { LANGS, words } from '../site/texts.mjs';

const [out, shots] = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((p) => resolve(p));
const SIZES = { '4x3': [1600, 1200], '1x1': [1080, 1080], '9x16': [1080, 1920], '16x9': [1920, 1080] };
const T = {
  moves: ['88 exercises.<br>Your living room.', '88 exercices.<br>Ton salon.', '88 Übungen.<br>Dein Wohnzimmer.'],
  ride: ['Your machine.<br>Live.', 'Ta machine.<br>En direct.', 'Dein Gerät.<br>Live.'],
  eg: ['Example data', 'Données d’exemple', 'Beispieldaten'],
};
const FIGS = ['bodyweight-squat', 'push-up', 'reverse-lunge', 'jumping-jack', 'glute-bridge', 'kettlebell-swing', 'downward-dog', 'warrior-two', 'tree-pose', 'bird-dog', 'side-plank', 'teaser'];
const shot = (lang, name) => `<div class="phone"><img src="data:image/png;base64,${readFileSync(join(shots, lang, `${name}-dark.png`)).toString('base64')}" alt=""></div>`;

const css = `* { text-wrap: initial } body { width: 100vw; height: 100vh; font-size: 4vmin; line-height: 1.3 } .ic { width: 1em; height: 1em; flex: none }
.pic { position: relative; width: 100vw; height: 100vh; overflow: hidden; background: var(--bg) } .pic:not(.moves) { background: radial-gradient(60vmin 60vmin at 20% 40%, rgb(255 138 76 / .18), transparent), radial-gradient(80vmin 80vmin at 80% 60%, rgb(255 46 147 / .24), transparent), var(--bg) }
.text { position: absolute; display: grid; gap: 3.4vmin } h1 { font-size: 9.2vmin; line-height: 1.03; max-width: none; white-space: nowrap } .brand { font-size: 4.6vmin } .eg { position: absolute; right: 2.6vmin; bottom: 2.2vmin; font-size: 1.9vmin; color: var(--soft) }
.facts { display: grid; gap: 1.5vmin; font-size: 3.5vmin } .facts li { display: flex; gap: 1.6vmin; align-items: center } .facts .ic { font-size: 4.6vmin; color: var(--ok) }
.day .seen { position: absolute; display: grid; place-items: center } .day .seen > * { grid-area: 1 / 1 } .day .phone { width: 34.5%; box-shadow: 0 0 0 .7vmin #14171E } .ride .phone { position: absolute; box-shadow: 0 0 0 1vmin #14171E, 0 0 0 1.2vmin #262B37, 0 4vmin 10vmin rgb(0 0 0 / .6) }
.moves ul.grid { position: absolute; display: grid; gap: 1.8vmin } .moves .grid li { background: var(--card); border-radius: 3vmin; display: grid; place-items: center; padding: 1.4vmin; min-height: 0 } .grid svg { width: 100%; height: 100% }
.row { display: flex; gap: 2.6vmin; font-size: 8vmin; color: #FF7DB2 }
/* side by side */ .w .text { left: 8vmin; top: 50%; translate: 0 -50% } .ride .eg { right: auto; left: 7vmin }
.s4x3 .seen { width: 74vmin; right: -5vmin; top: 13vmin } .s4x3.day .seen { width: 66vmin; right: -1vmin; top: 29vmin } .s4x3.day .text { top: 8vmin; translate: none } .s4x3.day .facts { margin-top: 24vmin }
.s16x9 .seen { width: 88vmin; right: 7vmin; top: 6vmin } .s16x9.moves h1 { font-size: 8.2vmin } .s16x9 .grid { width: 82vmin; height: 84vmin; right: 7vmin; top: 8vmin; grid-template: repeat(4, 1fr) / repeat(3, 1fr) }
.s4x3 .grid { left: 8vmin; right: 8vmin; bottom: 8vmin; height: 52vmin; grid-template: repeat(2, 1fr) / repeat(6, 1fr) } .s4x3.moves .text { top: 8vmin; translate: none } .s4x3.moves .facts { display: none }
.s4x3 .phone.p1, .s1x1 .phone.p1 { width: 43vmin; right: 9vmin; top: 8vmin } .s16x9 .phone.p1 { width: 52vmin; right: 22vmin; top: 9vmin; }
/* one above the other */ .s1x1 .text { left: 7vmin; top: 7vmin } .s1x1 .grid { left: 7vmin; right: 7vmin; bottom: 7vmin; height: 55vmin; grid-template: repeat(3, 1fr) / repeat(4, 1fr) } .s1x1 .facts { display: none } .s1x1 .seen { width: 62vmin; right: 4vmin; bottom: 4vmin }
.s1x1.ride h1 { font-size: 6.9vmin } .s1x1 .phone.p1 { width: 39vmin; right: 5vmin } .s1x1.ride .text { gap: 5vmin } .s1x1 .row { flex-wrap: wrap; width: 24vmin }
.s9x16 .text { left: 8vmin; right: 8vmin; top: 20vmin } .s9x16 h1 { font-size: 9.1vmin } .s9x16.day h1, .s9x16.ride h1 { font-size: 10.4vmin } .s9x16 .facts { position: absolute; display: flex; flex-wrap: nowrap; justify-content: space-between; left: 0; right: 0; font-size: 3.1vmin } .s9x16 .seen { width: 84vmin; left: 8vmin; top: 56vmin } .s9x16 .facts { top: 126vmin }
.s9x16 .grid { left: 8vmin; right: 8vmin; top: 62vmin; height: 76vmin; grid-template: repeat(4, 1fr) / repeat(3, 1fr) } .s9x16 .phone.p1 { width: 62vmin; left: 19vmin; top: 76vmin } .s9x16.ride .facts { display: none } .s9x16.ride .eg { top: 12vmin; bottom: auto; left: 8vmin }`;

function picture(kind, size, lang) {
  const i = LANGS.indexOf(lang), t = words(lang);
  const facts = `<ul class="facts"><li>${ic('install')}${t('fact.offline')}</li><li>${ic('user')}${t('fact.account')}</li><li>${ic('close')}${t('fact.ads')}</li></ul>`;
  const seen = { day: `<div class="seen">${dial()}${shot(lang, 'today')}</div>`, moves: `<ul class="grid">${FIGS.map((id) => `<li>${figure(id)}</li>`).join('')}</ul>`, ride: shot(lang, 'ride').replace('"phone"', '"phone p1"') }[kind];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${CSS}${kind === 'moves' ? LIGHT : ''}${css}</style></head><body>${SPRITE}<div class="pic ${kind} s${size}${/^(4x3|16x9)$/.test(size) ? ' w' : ''}">
  ${seen}<div class="text"><div class="brand">${LOGO}Momentum</div><h1>${kind === 'day' ? t('h1') : T[kind][i]}</h1>${kind === 'ride' ? `<p class="row">${['bike', 'treadmill', 'rower', 'elliptical', 'heart'].map((n) => ic(n)).join('')}</p>` : ''}${kind === 'ride' && size !== '16x9' ? '' : facts}</div>${kind === 'moves' ? '' : `<p class="eg">${T.eg[i]}</p>`}</div></body></html>`;
}

const server = await serve();
const chrome = await launch();
try {
  await Promise.all(LANGS.map(async (lang) => {
    for (const kind of ['day', 'moves', 'ride']) for (const [size, [width, height]] of Object.entries(SIZES))
      await print(chrome, server.url, picture(kind, size, lang), { png: join(out, size, `momentum-${kind}-${size}-${lang}.png`), width, height });
  }));
} finally { await chrome.close(); server.stop(); }
