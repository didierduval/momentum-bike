// Makes one HTML file a reviewer can open on any computer, with no app, server or internet needed: the translation
// page, its code, the three dictionaries, where each text is used and the check's suggestions. The reviewer's
// "Download changes" file comes back to the rider, who loads it into the page here (Load changes, then Save to the
// files) or runs: node tools/translate/apply.mjs <file.json>
//
//   node tools/translate/bundle.mjs [--view en,de|en,fr|en,de,fr] [out.html]
//
// Default output: tools/translate/out/momentum-texts-review.html (out/ is never committed).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const read = (...p) => readFileSync(join(...p), 'utf8');

const args = process.argv.slice(2);
const vi = args.indexOf('--view');
const view = vi >= 0 ? args.splice(vi, 2)[1] : 'en,de,fr';
if (!['en,de,fr', 'en,de', 'en,fr'].includes(view)) {
  console.error('--view must be en,de or en,fr or en,de,fr');
  process.exit(1);
}
const out = resolve(args[0] ?? join(HERE, 'out', 'momentum-texts-review.html'));

/** Text for inside a <script>: no "</script" or "<!--" can end it early. */
const scriptSafe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const dataUrl = (src) => `data:text/javascript;base64,${Buffer.from(src, 'utf8').toString('base64')}`;

const data = {
  view,
  files: Object.fromEntries(['en', 'de', 'fr'].map((l) => [l, read(ROOT, 'js', 'i18n', `${l}.js`)])),
  context: JSON.parse(read(HERE, 'context.json')),
  suggestions: JSON.parse(read(HERE, 'suggestions.json')),
};
// JSON with every "<" escaped: safe inside a script, the same text once parsed.
const json = JSON.stringify(data).replace(/</g, '\\u003c');

// The page's two helper modules travel as data: addresses, so page.js keeps its own imports unchanged.
const importMap = {
  imports: {
    './dict-file.mjs': dataUrl(read(HERE, 'dict-file.mjs')),
    './typography.mjs': dataUrl(read(HERE, 'typography.mjs')),
  },
};

let html = read(HERE, 'index.html');
const css = read(HERE, 'page.css');
const page = read(HERE, 'page.js');
if (!html.includes('<link rel="stylesheet" href="page.css">') || !html.includes('<script type="module" src="page.js"></script>')) {
  console.error('index.html changed: the bundle no longer finds where to put the style and the code.');
  process.exit(1);
}
html = html
  .replace('<link rel="stylesheet" href="page.css">', () => `<style>\n${css.replace(/<\/style/gi, '<\\/style')}</style>`)
  .replace('<script type="module" src="page.js"></script>', () => [
    `<script>globalThis.TRANSLATE_DATA = ${json};</script>`,
    `<script type="importmap">${JSON.stringify(importMap)}</script>`,
    `<script type="module">\n${scriptSafe(page)}</script>`,
  ].join('\n'));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
const mb = (Buffer.byteLength(html) / 1048576).toFixed(1);
console.log(`Made ${out} (${mb} MB, view ${view}, ${data.suggestions.items?.length ?? 0} suggestions).`);
console.log('Send this one file. The reviewer opens it in a browser, works, clicks "Download changes" and sends that file back.');
