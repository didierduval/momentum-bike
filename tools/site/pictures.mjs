// The website's QR codes and the pictures shown with a shared link (site/img/).
//   node tools/site/pictures.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { qrSvg } from '../media/qr.mjs';
import { launch, sleep } from '../media/chrome.mjs';
import { serve } from '../media/serve.mjs';
import { LANGS, SITE } from './texts.mjs';

const out = (name) => fileURLToPath(new URL(`../../site/img/${name}`, import.meta.url));
for (const lang of LANGS) writeFileSync(out(`qr-${lang}.svg`), qrSvg(`${SITE.url.replace(/site\/$/, '')}#/hi?l=${lang}`));

const server = await serve();
const chrome = await launch();
try {
  for (const lang of LANGS) {
    const page = await chrome.page({ width: 1200, height: 630, scale: 1, mobile: false, lang });
    await page.go(`${server.url}site/${lang === 'en' ? '' : `${lang}/`}`);
    // the first view alone, without buttons: what a chat shows of the link
    await page.run(`(() => { const s = document.createElement('style'); s.textContent = \`
      .top, footer, main > :not(.hero), .cta, .facts { display: none !important } main { max-width: none; padding: 0 70px; height: 630px; align-content: center }
      .hero { padding: 0; grid-template-columns: 1fr 570px } h1 { font-size: 76px } * { animation: none !important }\`; document.head.append(s);
      document.querySelector('.hero__text').prepend(document.querySelector('.logo')); document.querySelector('.logo').style.fontSize = '34px'; document.querySelector('.logo img').width = 56; document.querySelector('.logo img').height = 56; })()`);
    await sleep(900);
    writeFileSync(out(`share-${lang}.png`), await page.png());
    await page.close();
  }
} finally { await chrome.close(); server.stop(); }
