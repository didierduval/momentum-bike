// Flyers to print, A5 and A4, in three languages: "day" (dark) and "moves" (light, less ink).
//   node tools/media/flyers.mjs <folder> <folder of shots.mjs --png>
//   … --partner="Demo Club" --code=DEMOCLUB --ref=demo-club --percent=20    → a partner's own flyer, with its QR code
// Each one twice: -a5.pdf to look at or print at home, print/…-a5-bleed.pdf for a print shop (3 mm more on every side).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch } from './chrome.mjs';
import { serve } from './serve.mjs';
import { print } from './print.mjs';
import { qrSvg } from './qr.mjs';
import { CSS, LIGHT, LOGO, SPRITE, figure, ic } from './brand.mjs';
import { dial } from '../site/build.mjs';
import { LANGS, SITE, words } from '../site/texts.mjs';

const args = process.argv.slice(2);
const [out, shots] = args.filter((a) => !a.startsWith('--')).map((p) => resolve(p));
const opt = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null;
const partner = opt('partner') ? { name: opt('partner'), code: opt('code'), ref: opt('ref'), percent: Number(opt('percent')) } : null;

const T = {
  moves: ['88 exercises.<br>Your living room.', '88 exercices.<br>Ton salon.', '88 Übungen.<br>Dein Wohnzimmer.'],
  kinds: [['Strength', 'Stretching', 'Yoga', 'Pilates'], ['Renfo', 'Étirements', 'Yoga', 'Pilates'], ['Kraft', 'Dehnen', 'Yoga', 'Pilates']],
  scan: ['Scan. Start free.', 'Scanne. Commence.', 'Scannen. Loslegen.'],
  small: ['Example data. In Chrome on Android and on computers. Momentum informs, it is not a medical device.',
    'Données d’exemple. Dans Chrome sur Android et sur ordinateur. Momentum informe, ce n’est pas un dispositif médical.',
    'Beispieldaten. In Chrome auf Android und am Computer. Momentum informiert, es ist kein Medizinprodukt.'],
  off: ['for your first year', 'sur ta première année', 'im ersten Jahr'],
};
const appUrl = SITE.url.replace(/site\/$/, '');

/** Where a flyer's QR code leads: the website in its language, or the app with the partner's code. */
const target = (lang) => (partner ? `${appUrl}#/plan?code=${partner.code}&ref=${partner.ref}` : `${SITE.url}${lang === 'en' ? '' : `${lang}/`}?ref=flyer`);
const uri = (lang, name) => `data:image/png;base64,${readFileSync(join(shots, lang, `${name}-dark.png`)).toString('base64')}`;

function flyer(kind, lang, size, bleed) {
  const i = LANGS.indexOf(lang);
  const t = words(lang);
  const [w, h] = size === 'a5' ? [148, 210] : [210, 297];
  const u = w / 100;   // one hundredth of the width, in mm
  const middle = kind === 'day'
    ? `<div class="day">${dial()}<div class="phone"><img src="${uri(lang, 'today')}" alt=""></div></div>`
    : `<ul class="grid">${MOVES12.map((id) => `<li>${figure(id)}</li>`).join('')}</ul><p class="kinds">${T.kinds[i].map((k, n) => `<span>${ic(['dumbbell', 'stretch', 'yoga', 'pilates'][n])}${k}</span>`).join('')}</p>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${CSS}${kind === 'moves' ? LIGHT : ''}
  @page { size: ${w + 2 * bleed}mm ${h + 2 * bleed}mm; margin: 0 }
  * { text-wrap: initial } body { font-size: ${4 * u}mm; line-height: 1.35 }
  .sheet { position: relative; width: ${w + 2 * bleed}mm; height: ${h + 2 * bleed}mm; overflow: hidden; padding: ${bleed + 6 * u}mm ${bleed + 7 * u}mm ${bleed + 4.5 * u}mm; display: grid; grid-template-rows: auto auto 1fr auto auto; gap: ${2.8 * u}mm;
           background: ${kind === 'day' ? `radial-gradient(60% 42% at 62% 52%, rgb(255 46 147 / .20), transparent), radial-gradient(60% 40% at 20% 60%, rgb(255 138 76 / .13), transparent), var(--bg)` : 'var(--bg)'}; }
  .brand { font-size: ${5 * u}mm } h1 { font-size: ${9.4 * u}mm; line-height: 1.02 }
  .day { position: relative; display: grid; place-items: center; align-self: center; width: ${(partner ? 60 : 63.5) * u}mm; justify-self: center } .day > * { grid-area: 1 / 1 }
  .day .phone { width: 34.5%; box-shadow: 0 0 0 ${0.9 * u}mm #14171E }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: ${2 * u}mm; align-content: center } .grid li { padding: ${1.4 * u}mm; border-radius: ${3.4 * u}mm; background: var(--card); height: ${17 * u}mm; display: grid; place-items: center }
  .kinds { display: flex; justify-content: space-between; color: var(--text); font-weight: 700; font-size: ${3.6 * u}mm } .kinds span, .facts li { display: flex; align-items: center; gap: ${1.5 * u}mm } .kinds .ic { color: var(--brand); width: ${5 * u}mm; height: ${5 * u}mm }
  .ic { width: ${6 * u}mm; height: ${6 * u}mm }
  .foot { display: grid; grid-template-columns: ${24 * u}mm 1fr; gap: ${5 * u}mm; align-items: center } .foot .code { background: #fff; border-radius: ${3 * u}mm; overflow: hidden; border: .2mm solid var(--line) } .foot .code svg { display: block }
  .foot h2 { font-size: ${5.8 * u}mm; white-space: nowrap } .facts { display: grid; gap: ${.7 * u}mm; margin-top: ${1.4 * u}mm; font-size: ${3.5 * u}mm } .facts .ic { width: ${4.6 * u}mm; height: ${4.6 * u}mm }
  .small { font-size: ${2.1 * u}mm; line-height: 1.3 }
  .deal { display: flex; align-items: center; justify-content: space-between; gap: ${3 * u}mm; padding: ${2.2 * u}mm ${4 * u}mm; border-radius: ${4 * u}mm; background: linear-gradient(135deg, #FF8A4C, #FF2E93); color: #1A0711; font-weight: 800 } .deal b { font-size: 1.25em; letter-spacing: .02em; white-space: nowrap }
  </style></head><body>${SPRITE}<div class="sheet" data-fit="${kind} ${lang} ${size}">
  <div class="brand">${LOGO}Momentum${partner ? `<span style="margin-left:auto;color:var(--soft);font-size:.8em">${partner.name}</span>` : ''}</div>
  <h1>${kind === 'day' ? t('h1') : T.moves[i]}</h1>${middle}
  <div class="foot"><div class="code">${qrSvg(target(lang))}</div><div>${partner ? `<p class="deal"><b>−${partner.percent}${lang === 'en' ? '' : ' '}%</b><b>${partner.code}</b></p>` : `<h2>${T.scan[i]}</h2>`}
    <ul class="facts">${partner ? `<li>${ic('calendar')}${T.off[i]}</li>` : `<li>${ic('user')}${t('fact.account')}</li>`}<li>${ic('install')}${t('fact.offline')}</li><li>${ic('close')}${t('fact.ads')}</li></ul></div></div>
  <p class="small">${T.small[i]}</p></div></body></html>`;
}
const MOVES12 = ['bodyweight-squat', 'push-up', 'reverse-lunge', 'jumping-jack', 'glute-bridge', 'kettlebell-swing', 'downward-dog', 'warrior-two', 'tree-pose', 'bird-dog', 'side-plank', 'teaser'];

const server = await serve();
const chrome = await launch();
try {
  for (const lang of LANGS) {
    for (const kind of partner ? ['day'] : ['day', 'moves']) {
      for (const size of partner ? ['a5'] : ['a5', 'a4']) {
        const name = `${partner ? partner.ref : 'momentum'}-${kind}-${size}-${lang}`;
        await print(chrome, server.url, flyer(kind, lang, size, 0), { pdf: join(out, `${name}.pdf`) });
        await print(chrome, server.url, flyer(kind, lang, size, 3), { pdf: join(out, 'print-shop', `${name}-bleed.pdf`) });
      }
    }
  }
} finally { await chrome.close(); server.stop(); }
