// Where each text of the dictionaries is used (the translation page, tools/translate/). Scans the app's code for the
// keys of js/i18n/en.js: quoted keys ('water.title'), keys built at run time (`water.drink.${drink}`, 'water.drink.' +
// x) and the `.one` / `.voice` twins of a key. Each use gets its file, line and the top-level function around it (the
// page groups the texts of one function as "next to it on the screen"), and each file the pages (#/water) whose view
// imports it. Writes tools/translate/context.json. Node, no dependencies. Run: node tools/translate/build-context.mjs

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanDictionary } from './dict-file.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => relative(ROOT, p).split('\\').join('/');

/** Every .js file under a folder. */
function jsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

const EN = scanDictionary(readFileSync(join(ROOT, 'js/i18n/en.js'), 'utf8')).entries;
const KEYS = EN.map((e) => e.key);
const KEYSET = new Set(KEYS);
const files = jsFiles(join(ROOT, 'js')).filter((p) => !rel(p).startsWith('js/i18n/'));

// ---- the routes: js/app.js maps a route to its view module ----------------------------------------------------------
const app = readFileSync(join(ROOT, 'js/app.js'), 'utf8');
const viewRoutes = new Map();   // 'js/ui/views/water.js' → ['water']
for (const m of app.matchAll(/^\s*(?:'([a-z-]+)'|([a-zA-Z]+)):\s*'\.\/(ui\/views\/[a-z-]+\.js)'/gm)) {
  const route = m[1] ?? m[2];
  const file = `js/${m[3]}`;
  if (!viewRoutes.has(file)) viewRoutes.set(file, []);
  if (!viewRoutes.get(file).includes(route)) viewRoutes.get(file).push(route);
}

// ---- the import graph, upwards: which files import a file --------------------------------------------------------
const importers = new Map();
for (const p of files) {
  const src = readFileSync(p, 'utf8');
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = rel(resolve(dirname(p), m[1]));
    if (!importers.has(target)) importers.set(target, new Set());
    importers.get(target).add(rel(p));
  }
}

/** The pages a file shows on: its own route, or the views that import it (stopping at the first view on each path). */
function pagesOf(file) {
  if (viewRoutes.has(file)) return [...viewRoutes.get(file)];
  const seen = new Set([file]);
  const found = new Set();
  let shell = false;
  let frontier = [file];
  for (let depth = 0; depth < 6 && frontier.length; depth++) {
    const next = [];
    for (const f of frontier) {
      for (const up of importers.get(f) ?? []) {
        if (seen.has(up)) continue;
        seen.add(up);
        if (viewRoutes.has(up)) viewRoutes.get(up).forEach((r) => found.add(r));
        else if (up === 'js/app.js') shell = true;
        else next.push(up);
      }
    }
    frontier = next;
  }
  const pages = [...found].sort();
  if (file === 'js/app.js' || (shell && !pages.length)) return ['app'];
  return pages;
}

// ---- the uses ---------------------------------------------------------------------------------------------------
const LIT_RE = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
const FN_RE = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z0-9_$]+)|^(?:export\s+)?(?:const|let)\s+([A-Za-z0-9_$]+)\s*=/;
const fileList = [];
const fnList = [];
const fnIndex = new Map();
const uses = new Map();   // key → [[file, line, fn, dyn]]

function addUse(key, fi, line, fn, dyn) {
  if (!uses.has(key)) uses.set(key, []);
  const list = uses.get(key);
  if (!list.some((u) => u[0] === fi && u[1] === line)) list.push(dyn ? [fi, line, fn, 1] : [fi, line, fn]);
}

/** Keys a template literal can make: `water.drink.${d}` → water.drink.*; only with a literal start such as "water.". */
function templateKeys(body) {
  const parts = body.split(/\$\{(?:[^{}]|\{[^{}]*\})*\}/);
  if (parts.length < 2 || !/^[a-zA-Z][\w-]*\./.test(parts[0])) return [];
  const re = new RegExp(`^${parts.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\w.-]+')}$`);
  return KEYS.filter((k) => re.test(k));
}

for (const p of files) {
  const file = rel(p);
  const fi = fileList.push(file) - 1;
  const src = readFileSync(p, 'utf8');
  const lines = src.split('\n');
  let fn = '';
  let inBlockComment = false;
  // Literals are matched on the whole text (template literals can span lines); the line of a match is its start.
  const lineStarts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (pos) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const fnAt = [];   // per line: the top-level function or const around it
  const commentLine = [];
  lines.forEach((text, i) => {
    const t = text.trim();
    if (inBlockComment) { commentLine[i + 1] = true; if (t.includes('*/')) inBlockComment = false; }
    else if (t.startsWith('/*')) { commentLine[i + 1] = true; inBlockComment = !t.includes('*/'); }
    else if (t.startsWith('//') || t.startsWith('*')) commentLine[i + 1] = true;
    const m = text.match(FN_RE);
    if (m) fn = m[1] ?? m[2];
    fnAt[i + 1] = fn;
  });
  for (const m of src.matchAll(LIT_RE)) {
    const line = lineOf(m.index);
    if (commentLine[line]) continue;
    const before = lines[line - 1].slice(0, m.index - lineStarts[line - 1]);
    if (/\/\/.*$/.test(before.replace(LIT_RE, ''))) continue;   // inside a trailing comment
    const q = m[0][0];
    const body = m[0].slice(1, -1);
    const name = fnAt[line] || '';
    if (!fnIndex.has(name)) fnIndex.set(name, fnList.push(name) - 1);
    const fnI = fnIndex.get(name);
    if (q !== '`' || !body.includes('${')) {
      if (KEYSET.has(body)) addUse(body, fi, line, fnI, false);
      else if (/^[a-zA-Z][\w-]*(\.[\w-]+)*\.$/.test(body)) {
        // 'water.drink.' + x : a prefix followed by a +
        const after = src.slice(m.index + m[0].length, m.index + m[0].length + 4);
        if (/^\s*\+/.test(after)) for (const k of KEYS) if (k.startsWith(body)) addUse(k, fi, line, fnI, true);
      }
    } else {
      for (const k of templateKeys(body)) addUse(k, fi, line, fnI, true);
    }
  }
}

// The `.one` and `.voice` twins are used wherever their base key is.
for (const k of KEYS) {
  const base = k.replace(/\.(one|voice)$/, '');
  if (base !== k && !uses.has(k) && uses.has(base)) uses.set(k, uses.get(base).map((u) => [u[0], u[1], u[2], 1]));
}

// ---- other facts the page warns about -----------------------------------------------------------------------------
const testsDir = join(ROOT, 'tests');
const tests = readdirSync(testsDir).filter((f) => f.endsWith('.mjs')).map((f) => readFileSync(join(testsDir, f), 'utf8')).join('\n');
const inTests = KEYS.filter((k) => tests.includes(`'${k}'`) || tests.includes(`"${k}"`));
const spec = readFileSync(join(ROOT, 'docs/UX_SPEC.md'), 'utf8');
const inSpec = EN.filter((e) => e.value.length >= 12 && spec.includes(e.value)).map((e) => e.key);

const out = {
  generated: new Date().toISOString(),
  files: fileList,
  fns: fnList,
  pages: fileList.map(pagesOf),
  uses: Object.fromEntries(KEYS.filter((k) => uses.has(k)).map((k) => [k, uses.get(k)])),
  inTests,
  inSpec,
};
writeFileSync(join(ROOT, 'tools/translate/context.json'), `${JSON.stringify(out)}\n`);
const unused = KEYS.filter((k) => !uses.has(k));
console.log(`context.json: ${Object.keys(out.uses).length} of ${KEYS.length} keys found in the code`
  + ` (${unused.length} not found: ${unused.slice(0, 12).join(', ')}${unused.length > 12 ? ', …' : ''}),`
  + ` ${inTests.length} named in tests, ${inSpec.length} quoted in UX_SPEC.md`);
