// The start keeps its speed (4.17.0): what the app fetches before Today stands on the screen, and how often it reads every
// ride, may not grow unnoticed. Both made the start of 4.16.0 slow. When a number here fails: first see whether the new
// module can wait for the first tap (a dynamic import), or whether the list was already read; only then raise it.
// The reads that really happen are counted in the app by tools/look/check.mjs. Run: node --test tests/start-budget.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/** Files of JavaScript and of CSS, and their size as the server sends it (gzip, in KB of 1000 bytes; a little room for texts). */
const BUDGET = { modules: 244, styles: 24, kb: 1570 };
/** Who may read every ride while the app starts, or in a module it starts with: file → places. */
const READERS = { 'js/app.js': 3, 'js/data/strength-repair.js': 1, 'js/ride/metrics.js': 1, 'js/ui/combo-run.js': 2, 'js/ui/exercise-sheet.js': 1,
  'js/ui/phone-extras.js': 1, 'js/ui/search.js': 1, 'js/ui/social-share.js': 3, 'js/ui/training-plan.js': 1, 'js/ui/up-next.js': 1,
  'js/ui/views/ride-home.js': 1, 'js/ui/views/today.js': 1 };

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/** Every module that loads with `entries`: their static imports and re-exports, all the way down. */
function loadedWith(entries) {
  const files = new Set();
  const add = (rel) => {
    if (files.has(rel)) return;
    files.add(rel);
    for (const m of code(read(rel)).matchAll(/(?:^|;)\s*(?:import|export)\b(?:[^'";]*?\bfrom)?\s*'(\.[^']+)'/gm)) {
      add(new URL(m[1], new URL(rel, ROOT)).href.slice(ROOT.href.length));
    }
  };
  entries.forEach(add);
  return [...files].sort();
}

const app = read('js/app.js');
// what the start asks for by itself besides its imports: the sheets, the search, the walkthrough (all but the setup)
const lazy = [...app.slice(app.indexOf('const LAZY_MODULES'), app.indexOf('});', app.indexOf('const LAZY_MODULES'))).matchAll(/(\w+): '\.\/([^']+)'/g)]
  .filter(([, name]) => name !== 'setup').map(([, , rel]) => `js/${rel}`);
const modules = loadedWith(['js/app.js', 'js/ui/views/today.js', ...lazy, 'js/i18n/fr.js']);   // French: the longest texts
const styles = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);

test('the start fetches no more files than now', () => {
  assert.ok(lazy.length >= 4 && modules.includes('js/ui/strings.js') && modules.includes('js/ui/up-next.js'), 'the imports are found');
  assert.ok(modules.length <= BUDGET.modules, `${modules.length} modules load with the start, ${BUDGET.modules} may`);
  assert.ok(styles.length <= BUDGET.styles, `${styles.length} stylesheets, ${BUDGET.styles} may`);
});

test('and not more bytes', () => {
  const kb = [...modules, ...styles].reduce((sum, f) => sum + gzipSync(read(f)).length, 0) / 1000;
  assert.ok(kb <= BUDGET.kb, `${Math.round(kb)} KB compressed, ${BUDGET.kb} may`);
  assert.ok(kb > BUDGET.kb * 0.8, `${Math.round(kb)} KB: much less than the ${BUDGET.kb} KB here. Lower the number, so that it stays a guard`);
});

test('nobody new reads every ride in a module of the start', () => {
  const found = {};
  for (const f of modules) {
    const n = [...code(read(f)).matchAll(/\brides\??\.list\??\.?\(/g)].length;
    if (n) found[f] = n;
  }
  assert.deepEqual(found, READERS);
});
