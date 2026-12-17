// Writes the website (site/): five plain pages in three languages from texts.mjs, with the app's own icons and figures.
//   node tools/site/build.mjs
// tests/site.test.mjs checks that what is committed is what this writes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGS, PAGES, SITE, words } from './texts.mjs';
import { figureById } from '../../js/figure/poses.js';
import { keyPhases, svg } from '../../js/figure/rig.js';
import { CATALOGUE } from '../../js/core/exercises.js';
import { STRINGS as EN } from '../../js/i18n/en.js';
import { STRINGS as FR } from '../../js/i18n/fr.js';
import { STRINGS as DE } from '../../js/i18n/de.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const APP_WORDS = { en: EN, fr: FR, de: DE };
const sprite = readFileSync(join(ROOT, 'index.html'), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The figures of the landing page: they move one after the other (site.js). */
export const MOVES = ['bodyweight-squat', 'jumping-jack', 'kettlebell-swing', 'reverse-lunge', 'downward-dog', 'dumbbell-thruster', 'banded-row', 'bird-dog',
  'warrior-two', 'push-up'];

/** The app's icons a page uses, as one sprite. */
function icons(html) {
  const ids = [...new Set([...html.matchAll(/href="#i-([a-z-]+)"/g)].map((m) => m[1]))].sort();
  return `<svg class="sprite" aria-hidden="true"><defs>${ids.map((id) => {
    const m = sprite.match(new RegExp(`<symbol id="i-${id}".*?</symbol>`, 's'));
    if (!m) throw new Error(`no icon: ${id}`);
    return m[0];
  }).join('')}<linearGradient id="g-brand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="ga"/><stop offset="1" class="gb"/></linearGradient></defs></svg>`;
}
const ic = (name, cls = '') => `<svg class="ic${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// ---- the day as a 24-hour clock: midnight at the top --------------------------------------------------------------
const R = 430;
const at = (h, r = R) => { const a = (h / 24) * 2 * Math.PI - Math.PI / 2; return [500 + r * Math.cos(a), 500 + r * Math.sin(a)].map((v) => Math.round(v * 10) / 10); };
const arc = (from, to, cls, r = R) => {
  const span = (to - from + 24) % 24;
  return `<path class="${cls}" pathLength="1" d="M${at(from, r).join(' ')}A${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${at(to, r).join(' ')}"/>`;
};
const node = (h, icon, cls) => { const [x, y] = at(h); return `<g class="node ${cls}" transform="translate(${x} ${y})"><circle r="40"/><use href="#i-${icon}" x="-21" y="-21" width="42" height="42"/></g>`; };
/** The clock's drawing, also used by the flyers and the films. */
export const dial = (label = '') => `<svg class="dial" viewBox="0 0 1000 1000" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>
<circle class="track" cx="500" cy="500" r="${R}"/>
${Array.from({ length: 24 }, (_, h) => { const [a, b] = [at(h, 478), at(h, h % 6 ? 486 : 496)]; return `<path class="tick" d="M${a.join(' ')}L${b.join(' ')}"/>`; }).join('')}
${arc(20, 12, 'a-fast')}${arc(12.4, 13.3, 'a-food')}${arc(15.8, 16.3, 'a-food')}${arc(18.9, 19.7, 'a-food')}${arc(17.2, 18.3, 'a-move')}
${node(6.9, 'weight', 'n-weight')}${node(8.5, 'pill', 'n-supp')}${node(10.4, 'drop', 'n-water')}${node(12.85, 'food', 'n-food')}${node(14.7, 'drop', 'n-water')}${node(17.7, 'dumbbell', 'n-move')}${node(19.4, 'food', 'n-food')}${node(22.4, 'fasting', 'n-fast')}${node(3, 'moon', 'n-fast')}
</svg>`;

/** A picture of the app, dark or light like the page. */
const shot = (lang, up, name, alt, { eager = false, cls = '' } = {}) => `<picture class="phone${cls ? ` ${cls}` : ''}"><source media="(prefers-color-scheme: light)" srcset="${up}img/app/${lang}/${name}-light.webp"><img src="${up}img/app/${lang}/${name}-dark.webp" width="624" height="1350" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></picture>`;

function figure(id, lang, t) {
  const x = CATALOGUE.find((e) => e.id === id);
  const figId = x.fig ?? x.id;
  const fig = figureById(figId);
  const name = APP_WORDS[lang][`ex.${id}.name`];
  // its gradient ids carry the figure's name, so that the pages are the same each time they are written
  const uid = `f-${id}`;
  const still = svg(figId, keyPhases(fig).clear, t('move.fig', { x: name })).replace(/fg\d+([bu])/g, `${uid}$1`);
  return `<li class="move" data-fig="${figId}"><div class="stage">${still}</div><span>${esc(name)}</span></li>`;
}

const href = (lang, page, from) => `${from === 'en' ? '' : '../'}${lang === 'en' ? '' : `${lang}/`}${page === 'index' ? (lang === 'en' && from === 'en' ? './' : '') : `${page}.html`}` || './';
const absolute = (lang, page) => `${SITE.url}${lang === 'en' ? '' : `${lang}/`}${page === 'index' ? '' : `${page}.html`}`;

const BODY = {
  index: ({ lang, t, up, app, link }) => `
<section class="hero">
  <div class="hero__text">
    <h1>${t('h1')}</h1>
    <p class="cta"><a class="btn btn--brand" data-app href="${app}">${ic('play')}${t('start')}</a><a class="btn" data-keep href="${link('plans')}">${t('plans')}</a></p>
    <ul class="facts"><li>${ic('install')}${t('fact.offline')}</li><li>${ic('user')}${t('fact.account')}</li><li>${ic('close')}${t('fact.ads')}</li></ul>
  </div>
  <div class="hero__day">${dial(t('dial'))}${shot(lang, up, 'today', 'Momentum', { eager: true })}</div>
</section>

<section class="band" aria-labelledby="h-move">
  <h2 id="h-move">${t('move.h')}</h2>
  <ul class="moves">${MOVES.map((id) => figure(id, lang, t)).join('')}</ul>
</section>

<div class="cards">
  <section class="card card--move"><h2>${t('ride.h')}</h2><p>${t('ride.p')}</p><p class="row">${['bike', 'treadmill', 'rower', 'elliptical', 'heart'].map((i) => ic(i)).join('')}</p>${shot(lang, up, 'ride', t('ride.h'))}</section>
  <section class="card card--food"><h2>${t('eat.h')}</h2><p>${t('eat.p')}</p><p class="row">${ic('food', 'c-food')}${ic('drop', 'c-water')}${ic('fasting', 'c-fast')}${ic('pill', 'c-supp')}</p>${shot(lang, up, 'food', t('eat.h'))}</section>
  <section class="card card--body"><h2>${t('body.h')}</h2><p>${t('body.p')}</p><p class="row">${ic('weight', 'c-weight')}${ic('tape', 'c-measures')}${ic('height', 'c-height')}</p>${shot(lang, up, 'weight', t('body.h'))}</section>
  <section class="card card--wide card--plan"><div><h2>${t('plan.h')}</h2><p>${t('plan.p')}</p></div>${shot(lang, up, 'progress', t('plan.h'))}${shot(lang, up, 'player', t('move.h'))}</section>
</div>

<div class="tiles">
  <section>${ic('sparkle', 'big')}<h2>${t('coach.h')}</h2><p>${t('coach.p')}</p></section>
  <section>${ic('camera', 'big')}<h2>${t('film.h')}</h2><p>${t('film.p')}</p></section>
  <section>${ic('user', 'big')}<h2>${t('friends.h')} <b class="tag">${t(SITE.friends)}</b></h2><p>${t('friends.p')}</p></section>
</div>

<section class="yours" aria-labelledby="h-yours">
  <h2 id="h-yours">${ic('lock', 'big')}${t('yours.h')}</h2>
  <ul class="facts"><li>${ic('home')}${t('yours.device')}</li><li>${ic('close')}${t('yours.sell')}</li><li>${ic('cloud')}${t('yours.sync')}</li><li>${ic('download')}${t('yours.delete')}</li></ul>
</section>

<section class="center" aria-labelledby="h-plans">
  <h2 id="h-plans">${t('plans.h')}</h2>
  ${planBox(t, 'short')}
  <p><a class="btn" data-keep href="${link('plans')}">${t('compare')}</a></p>
</section>

<section class="center where" aria-labelledby="h-where">
  <h2 id="h-where">${t('where.h')}</h2>
  <ul><li class="on">${phoneIc}${t('where.phone')}<b class="tag tag--on">${t('now')}</b></li><li class="on">${laptopIc}${t('where.computer')}<b class="tag tag--on">${t('now')}</b></li><li>${phoneIc}${t('where.play')}<b class="tag">${t('soon')}</b></li><li>${phoneIc}${t('where.ios')}<b class="tag">${t('soon')}</b></li><li>${tabletIc}${t('where.tablet')}<b class="tag">${t('soon')}</b></li></ul>
</section>

<section class="end">
  <div><h2>${t('end.h')}</h2><p class="cta"><a class="btn btn--brand" data-app href="${app}">${ic('play')}${t('start')}</a></p></div>
  <figure class="qr"><img src="${up}img/qr-${lang}.svg" width="160" height="160" alt="QR"><figcaption>${t('scan')}</figcaption></figure>
</section>`,

  plans: ({ t }) => `
<section class="center page">
  <h1>${t('plans.h')}</h1>
  <p class="note">${ic('info')}${t('plans.notyet')}</p>
  ${planBox(t, 'full')}
</section>`,

  partners: ({ t, link }) => `
<section class="center page"><h1>${t('partners.h')}</h1></section>
<div class="offers">
  ${[['trophy', 'challenge'], ['calendar', 'plan'], ['user', 'team'], ['bike', 'bundle']].map(([i, id]) => `<section>${ic(i, 'big')}<h2>${t(`offer.${id}.h`)}</h2><p>${t(`offer.${id}.p`)}</p></section>`).join('\n  ')}
</div>
<section class="yours" aria-labelledby="h-never">
  <h2 id="h-never">${ic('shield', 'big')}${t('never.h')}</h2>
  <ul class="facts facts--no"><li>${ic('close')}${t('never.data')}</li><li>${ic('close')}${t('never.person')}</li><li>${ic('close')}${t('never.ads')}</li></ul>
</section>
<div class="tiles tiles--two">
  <section>${ic('qr', 'big')}<h2>${t('aff.h')} <b class="tag">${t('soon')}</b></h2><p>${t('aff.p')}</p></section>
  <section>${ic('send', 'big')}<h2>${t('contact.h')}</h2><p>${SITE.owner.email ? `<a href="mailto:${SITE.owner.email}">${SITE.owner.email}</a>` : blank(t, 'contact.blank')}</p></section>
</div>`,

  privacy: ({ t, link }) => {
    const line = (icon, key) => `<p class="line">${ic(icon)}<span>${t(key)}</span></p>`;
    const mail = SITE.owner.email ? `<a href="mailto:${esc(SITE.owner.email)}">${esc(SITE.owner.email)}</a>` : blank(t, 'contact.blank');
    const uses = [['sparkle', t('pv.ai'), t('pv.ai.w')], ['barcode', t('pv.food'), 'Open Food Facts'], ['barcode', t('pv.scan'), 'Google'],
      ['calendar', t('pv.cal'), 'Google'], ['map', t('pv.map'), 'OpenStreetMap'],
      ['play-circle', t('pv.video'), 'YouTube'], ['heart', t('pv.health'), t('pv.health.w')], ['share', t('pv.link'), t('pv.link.w')]];
    return `
<section class="text page">
  <h1>${t('privacy.h')}</h1>
  <p class="note">${ic('edit')}${t('draft')}</p>
  <h2>${t('pv.device.h')}</h2>
  ${line('home', 'pv.device')}
  ${line('pin', 'pv.place')}
  ${line('camera', 'pv.film')}
  ${line('key', 'pv.local')}
  <h2 id="sync">${t('pv.sync.h')}</h2>
  ${line('user', 'pv.google')}
  ${line('cloud', 'pv.copy')}
  ${line('globe', 'pv.server')}
  ${line('check', 'pv.consent')}
  ${line('clock', 'pv.keep')}
  ${line('shield', 'pv.age')}
  <h2>${t('pv.only')}</h2>
  <table><thead><tr><th scope="col">${t('pv.what')}</th><th scope="col">${t('pv.where')}</th></tr></thead><tbody>
  ${uses.map(([i, a, b]) => `<tr><td>${ic(i)}<span>${a}</span></td><td>${b}</td></tr>`).join('\n  ')}
  </tbody></table>${SITE.friends === 'new' ? `
  <h2 id="friends">${t('pv.fr.h')}</h2>
  ${line('user', 'pv.fr.who')}
  ${line('calendar', 'pv.fr.young')}
  ${line('share', 'pv.fr.share')}
  ${line('trophy', 'pv.fr.ch')}
  ${line('close', 'pv.fr.never')}
  ${line('clock', 'pv.fr.live')}
  ${line('shield', 'pv.fr.rules')}
  ${line('lock', 'pv.fr.out')}
  ${line('trash', 'pv.fr.leave')}` : ''}
  <h2>${t('pv.web.h')}</h2>
  ${line('globe', 'pv.site')}
  ${line('info', 'pv.usa')}
  <h2 id="delete">${t('pv.delete.h')}</h2>
  ${line('cloud', 'pv.delete.account')}
  ${line('home', 'pv.delete.device')}
  <p class="line">${ic('edit')}<span>${t('pv.delete.mail')} ${mail}</span></p>
  <h2>${t('pv.rights.h')}</h2>
  ${line('download', 'pv.rights')}
  ${line('check', 'pv.why')}
  ${line('close', 'pv.never')}
  <p class="line">${ic('user')}<a data-keep href="${link('imprint')}">${t('pv.who')}</a></p>
  <p><small>${t('pv.date')}</small></p>
</section>`;
  },

  imprint: ({ t }) => `
<section class="text page">
  <h1>${t('imprint')}</h1>
  <dl>${['name', 'street', 'city', 'country', 'email', 'vat'].map((k) => `<dt>${t(`im.${k}`)}</dt><dd>${SITE.owner[k] ? esc(SITE.owner[k]) : `<span class="blank">${t('im.blank')}</span>`}</dd>`).join('')}</dl>
  <p>${t('im.host')}</p>
</section>`,
};

const blank = (t, key) => `<span class="blank">${t(key)}: ${t('im.blank')}</span>`;
const phoneIc = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 18h2"/></svg>';
const tabletIc = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="3" width="15" height="18" rx="2.2"/><path d="M11 18h2"/></svg>';
const laptopIc = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="5" width="15" height="10" rx="1.6"/><path d="M2.5 18.5h19"/></svg>';

/** Where site.js puts the plans of config/plans.json, with the words it needs. */
const planBox = (t, kind) => `<div class="plans" data-plans="${kind}" data-friends="${SITE.friends}" data-words="${esc(JSON.stringify(Object.fromEntries(['month', 'year', 'per.month', 'per.year', 'per.monthly', 'request', 'upto', 'yes', 'no', 'soon', 'feature', 'noplans', 'billing', 'start.short', 'partners', 'plans.trial'].map((k) => [k, t(k)]))))}"><noscript>${t('noplans')}</noscript></div>`;

export function render(lang, page) {
  const t = words(lang);
  const up = lang === 'en' ? '' : '../';
  const link = (p, l = lang) => href(l, p, lang);
  const app = `${up}../#/hi?l=${lang}`;
  const body = BODY[page]({ lang, t, up, app, link });
  const main = `<a class="skip" href="#main">${t('skip')}</a>
<header class="top">
  <a class="logo" data-keep href="${link('index')}"><img src="${up}../assets/icons/icon.svg" width="32" height="32" alt="">Momentum</a>${SITE.preview ? `<b class="tag">${t('preview')}</b>` : ''}
  <nav><a data-keep href="${link('plans')}"${page === 'plans' ? ' aria-current="page"' : ''}>${t('plans')}</a><a data-keep href="${link('partners')}"${page === 'partners' ? ' aria-current="page"' : ''}>${t('partners')}</a></nav>
  <a class="btn btn--brand btn--sm" data-app href="${app}">${t('start.short')}</a>
</header>
<main id="main">${body}
</main>
<footer>
  <nav aria-label="${t('language')}">${LANGS.map((l) => `<a data-keep href="${link(page, l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${{ en: 'English', fr: 'Français', de: 'Deutsch' }[l]}</a>`).join('')}</nav>
  <nav><a data-keep href="${link('plans')}">${t('plans')}</a><a data-keep href="${link('partners')}">${t('partners')}</a><a data-keep href="${link('privacy')}">${t('privacy')}</a><a data-keep href="${link('imprint')}">${t('imprint')}</a></nav>
  <p>${t('medical')}</p>
</footer>`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${t(`${page}.title`)}</title>
<meta name="description" content="${esc(t(`${page}.desc`))}">${SITE.preview ? '\n<meta name="robots" content="noindex">' : ''}
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#0A0C10" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#F2F4F7" media="(prefers-color-scheme: light)">
<link rel="canonical" href="${absolute(lang, page)}">
${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${absolute(l, page)}">`).join('\n')}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Momentum">
<meta property="og:title" content="${esc(t(`${page}.title`))}">
<meta property="og:description" content="${esc(t(`${page}.desc`))}">
<meta property="og:url" content="${absolute(lang, page)}">
<meta property="og:image" content="${SITE.url}img/share-${lang}.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}../assets/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}../assets/icons/apple-touch-icon.png">
<link rel="stylesheet" href="${up}site.css">
<script type="module" src="${up}site.js"></script>
</head>
<body>
${icons(main)}
${main}
</body>
</html>
`;
}

/** Every page: path under site/ → its HTML. */
export const pages = () => Object.fromEntries(LANGS.flatMap((lang) => PAGES.map((page) => [`${lang === 'en' ? '' : `${lang}/`}${page}.html`, render(lang, page)])));

if (process.argv[1]?.endsWith('build.mjs')) {
  for (const [path, html] of Object.entries(pages())) {
    const file = join(ROOT, 'site', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
  }
  console.log('site/: 15 pages');
}
