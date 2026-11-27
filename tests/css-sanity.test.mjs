// Every stylesheet parses as written: every comment closed, braces and parentheses balanced outside comments and
// strings, and no prose left outside a comment. A merge that keeps both sides of two blocks appended after the same
// comment opener can leave the second block's header ("   17. 1.4 RACE …") outside any comment; the browser then drops
// the rules after it without a word (1.4 merge: the race chip lost its styles). 2.0 (merge rule 3): every css/*.css
// file — each feature has its own — starts with its header comment and is linked from index.html after css/app.css.
// Run: node --test tests/css-sanity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const BACKSLASH = String.fromCharCode(92);

/** Problems of a stylesheet's text, [] when it is sound. */
export function cssProblems(src) {
  const problems = [];
  let depth = 0;
  let paren = 0;
  let i = 0;
  let line = 1;
  const code = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) { problems.push(`line ${line}: comment never closed`); break; }
      for (const ch of src.slice(i, end + 2)) if (ch === '\n') { line += 1; code.push('\n'); }
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === BACKSLASH ? 2 : 1;
      if (src[j] !== c) problems.push(`line ${line}: string never closed`);
      code.push('""');
      i = j + 1;
      continue;
    }
    if (c === '\n') line += 1;
    if (c === '{') depth += 1;
    if (c === '}') {
      depth -= 1;
      if (depth < 0) { problems.push(`line ${line}: } without {`); depth = 0; }
    }
    if (c === '(') paren += 1;
    if (c === ')') paren -= 1;
    code.push(c);
    i += 1;
  }
  if (depth) problems.push(`unbalanced braces: ${depth}`);
  if (paren) problems.push(`unbalanced parentheses: ${paren}`);
  code.join('').split('\n').forEach((l, n) => {
    if (/^\s+\d+[a-z]?\.\s+[A-Z0-9]/.test(l) || l.includes('*/')) {
      problems.push(`line ${n + 1}: prose outside a comment: ${l.trim().slice(0, 60)}`);
    }
  });
  return problems;
}

test('css/app.css: comments closed, braces and parentheses balanced, no prose outside comments', () => {
  assert.deepEqual(cssProblems(readFileSync(new URL('../css/app.css', import.meta.url), 'utf8')), []);
});

const CSS_FILES = readdirSync(new URL('../css/', import.meta.url)).filter((f) => f.endsWith('.css')).sort();

test('every css/*.css file: sound as written, opening with its header comment', () => {
  for (const f of ['app.css', 'workouts.css', 'player.css', 'figure.css', 'strength-log.css',
    'editor.css', 'hub.css']) {   // 2.1: the editor's and the Settings hub's
    assert.ok(CSS_FILES.includes(f), `css/${f}`);
  }
  for (const f of CSS_FILES) {
    const src = readFileSync(new URL(`../css/${f}`, import.meta.url), 'utf8');
    assert.deepEqual(cssProblems(src), [], `css/${f}`);
    assert.match(src, /^\/\*[\s\S]*?\*\//, `css/${f} starts with its header comment`);
  }
});

test('index.html links every stylesheet once, css/app.css first (merge rule 3)', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const linked = [...index.matchAll(/<link rel="stylesheet" href="css\/([a-z-]+\.css)"/g)].map((m) => m[1]);
  assert.equal(linked[0], 'app.css');
  assert.deepEqual([...linked].sort(), CSS_FILES, 'each css/*.css file linked once, none missing');
  assert.equal(new Set(linked).size, linked.length);
});

test('the check catches a section header left outside its comment, and unclosed comments and braces', () => {
  const ok = '/* ===\n   16. A BLOCK\n   === */\n.a { color: red; }\n';
  assert.deepEqual(cssProblems(ok), []);
  const merged = '/* ===\n   16. A BLOCK\n   === */\n.a { color: red; }\n   17. ANOTHER (it\'s here)\n   === */\n.b { color: blue; }\n';
  assert.ok(cssProblems(merged).some((p) => /prose outside a comment/.test(p)));
  assert.ok(cssProblems('/* open\n.a { }').some((p) => /comment never closed/.test(p)));
  assert.ok(cssProblems('.a { color: red;\n').some((p) => /unbalanced braces/.test(p)));
  assert.deepEqual(cssProblems('.a::before { content: "x } ( y"; }\n'), [], 'strings are skipped');
});
