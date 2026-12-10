// 3.14 (UX_SPEC §5.2.10): the workout's progress bar on the ride screen and the ride summary — the steps to come are
// empty boxes with a border, the steps ridden filled, the current one outlined in the text colour and filling up — so
// it reads in both themes with all six accents. The CSS rules, their scope, and the contrast each part relies on,
// computed from the tokens. Run: node --test tests/progress-bar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SCOPE = ':is(.wo, .wo-sum:not(.str-wo))';

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel) {
  const at = CSS.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule ${sel}`);
  const open = CSS.indexOf('{', at);
  return CSS.slice(open + 1, CSS.indexOf('}', open));
}

/** A hex token as the block for `sel` sets it. */
function token(sel, name) {
  const body = rule(sel);
  const m = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(body);
  assert.ok(m, `${sel} ${name}`);
  return m[1];
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = (hex) => { const [r, g, b] = rgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const THEMES = {
  dark: { root: ':root', accent: (a) => `:root[data-accent="${a}"]` },
  light: { root: ':root[data-theme="light"]', accent: (a) => `:root[data-theme="light"][data-accent="${a}"]` },
};
const ACCENTS = ['ocean', 'violet', 'mint', 'lime', 'graphite'];   // sunset, the default, is the theme block itself

test('the steps: empty to come, filled once ridden, the current one outlined and filling up', () => {
  assert.match(rule(`${SCOPE} .wo__seg`), /background: transparent; box-shadow: inset 0 0 0 1\.5px var\(--c-outline\);/);
  assert.match(rule(`${SCOPE} .wo__seg`), /min-height: 5px;/, 'a low step still shows its box');
  assert.match(rule(`${SCOPE} .wo__seg.is-done`), /background: var\(--c-brand\); box-shadow: none;/);
  const cur = rule(`${SCOPE} .wo__seg.is-current`);
  assert.match(cur, /box-shadow: inset 0 0 0 2px var\(--c-text-1\);/);
  assert.match(cur, /linear-gradient\(to right, var\(--c-brand\) calc\(var\(--p, 0\) \* 100%\), transparent 0\)/);
  assert.match(cur, /min-height: 9px;/);
  assert.match(rule(`${SCOPE} .wo__bar`), /gap: 2px;/);
  // the preview of the Workouts sheet stays solid; a strength card's bar keeps its own states (css/strength-log.css)
  assert.match(rule('.wo__bar--preview .wo__seg'), /background: var\(--c-brand\);/);
  assert.match(CSS, /\.wo-sum:not\(\.str-wo\)/);
});

test('contrast: the empty boxes ≥ 3:1, the current ring ≥ 7:1, the filled steps ≥ 3:1 — every accent, both themes', () => {
  const worst = [];
  for (const [theme, at] of Object.entries(THEMES)) {
    const s1 = token(at.root, 'c-surface-1');
    const outline = token(at.root, 'c-outline');
    assert.ok(ratio(outline, s1) >= 3, `${theme} border ${ratio(outline, s1).toFixed(2)}`);
    assert.ok(ratio(token(at.root, 'c-text-1'), s1) >= 7, `${theme} current ring`);
    const brands = [['sunset', token(at.root, 'c-brand')], ...ACCENTS.map((a) => [a, token(at.accent(a), 'c-brand')])];
    for (const [name, brand] of brands) {
      assert.ok(ratio(brand, s1) >= 3, `${theme} ${name} fill ${ratio(brand, s1).toFixed(2)}`);
      worst.push([`${theme} ${name}`, ratio(brand, outline)]);
    }
  }
  // why the shape and not the colour: a fill against the old grey to-come step was far below 3:1 with some accents
  const [name, low] = worst.sort((a, b) => a[1] - b[1])[0];
  assert.ok(low < 1.5, `${name} ${low.toFixed(2)}`);
});
