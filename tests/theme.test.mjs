// 1.2 light theme (run: node --test tests/theme.test.mjs; UX_SPEC §2.1.1, §2.3, §5.7, §7.23, ARCHITECTURE §10 D18):
// settings.display.theme (default dark, Settings order, patching, the backup round trip), resolveTheme(), the light
// block of css/app.css (every colour, elevation and wash token of the dark :root, nothing else, both blocks verbatim in
// UX_SPEC §2.1 / §2.1.1), the WCAG 2.x contrast of the light theme computed from those tokens — every text pair
// ≥ 4.5:1, graphics and UI parts ≥ 3:1, each row exactly as UX_SPEC §2.3 prints it — and index.html's inline theme
// script run in a sandbox for every mirror value (no storage, no matchMedia), placed before the stylesheet. 2.0: the
// figure and strength tokens (--c-fig ≥ 7:1 and --c-fig-far ≥ 3:1 on --c-stage, the --c-strength hatch) in both themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  DEFAULT_SETTINGS, OPTIONS, THEME_COLOR, THEME_KEY, mergeSettings, patchSettings, resolveTheme,
} from '../js/core/settings.js';
import { buildBackup, toBackupText } from '../js/data/export.js';
import { parseBackup } from '../js/data/db.js';
import { restoredSettings } from '../js/ui/views/settings.js';
import { STRINGS } from '../js/ui/strings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const UX = read('docs/UX_SPEC.md');
const INDEX = read('index.html');

// ---- the setting ----------------------------------------------------------------------------------------------

test('display.theme: dark by default (existing riders see no change), three choices in Settings order', () => {
  assert.equal(DEFAULT_SETTINGS.display.theme, 'dark');
  assert.equal(Object.hasOwn(DEFAULT_SETTINGS, 'theme'), false, 'the 1.1 top-level placeholder is gone');
  assert.deepEqual(OPTIONS.theme, ['dark', 'light', 'system']);
  assert.equal(mergeSettings(null).display.theme, 'dark');
  assert.equal(mergeSettings({ display: { theme: 'nope' } }).display.theme, 'dark');
  const base = mergeSettings({ display: { numberSize: 'l', layout: { hero: 'heartRate' } } });
  const light = patchSettings(base, { display: { theme: 'light' } });
  assert.equal(light.display.theme, 'light');
  assert.deepEqual([light.display.numberSize, light.display.layout?.hero], ['l', 'heartRate'], 'the rest of display kept');
  assert.equal(patchSettings(light, { display: { theme: 'system' } }).display.theme, 'system');
  assert.equal(patchSettings(light, { display: { theme: 'sepia' } }).display.theme, 'dark');
  assert.equal(base.display.theme, 'dark', 'input untouched');
});

test('backups carry the theme: build → text → parse → restore', () => {
  const mine = patchSettings(mergeSettings({}), { display: { theme: 'system' }, profile: { name: 'Sam' } });
  const back = parseBackup(toBackupText(buildBackup({ settings: mine, rides: [], exportedAt: 1_764_000_000_000 })));
  assert.equal(back.settings.display.theme, 'system');
  const phone = mergeSettings({ display: { theme: 'light' } });
  assert.equal(restoredSettings(phone, back.settings).display.theme, 'system');
  // a 1.1 backup (top-level theme 'dark', no display.theme) restores as dark
  const old = restoredSettings(phone, { version: 2, theme: 'dark', display: { numberSize: 'm' } });
  assert.equal(old.display.theme, 'dark');
  assert.equal(Object.hasOwn(old, 'theme'), false);
});

test('resolveTheme: light → light, Match phone → the phone, anything else → dark', () => {
  for (const prefersLight of [true, false, undefined]) {
    assert.equal(resolveTheme('light', prefersLight), 'light');
    assert.equal(resolveTheme('dark', prefersLight), 'dark');
  }
  assert.equal(resolveTheme('system', true), 'light');
  assert.equal(resolveTheme('system', false), 'dark');
  for (const odd of [undefined, null, 'true', 1, {}]) assert.equal(resolveTheme('system', odd), 'dark', String(odd));
  for (const bad of [undefined, null, '', 'Light', 'LIGHT', 'auto', 'sepia', 1, true, {}, ['light']]) {
    assert.equal(resolveTheme(bad, true), 'dark', String(bad));
  }
});

test('copy: Settings › Appearance › Theme (General until 3.6) is in strings.js (UX §5.7 and §9.10 hold it word for word)', () => {
  assert.equal(STRINGS['set.app.theme'], 'Theme');
  assert.deepEqual(OPTIONS.theme.map((v) => STRINGS[`set.app.theme.${v}`]), ['Dark', 'Light', 'Match phone']);
  assert.match(STRINGS['set.app.theme.help'], /bright room/);
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n#### 5.7.1 '));
  // 3.7: the first row of Appearance, the page after General (2.1–3.6: General's, after Units), the key unchanged
  assert.ok(s57.includes(`| Appearance | Theme | list sheet | Dark · Light · Match phone | Dark | "${
    STRINGS['set.app.theme.help']}" |`));
  assert.ok(s57.indexOf('| General | Language |') < s57.indexOf('| Appearance | Theme |'), 'the page after General');
  const s910 = UX.slice(UX.indexOf('\n### 9.10 Settings'), UX.indexOf('\n### 9.11 '));
  assert.ok(s910.includes(`| \`set.app.theme\` / \`set.app.theme.help\` | Theme / ${STRINGS['set.app.theme.help']} |`));
  assert.ok(s910.includes('| `set.app.theme.dark` / `.light` / `.system` | Dark / Light / Match phone |'));
});

// ---- css/app.css: the light block -----------------------------------------------------------------------------

/** Body of the first rule whose prelude is exactly `prelude` (brace-matched). */
function block(prelude, text = CSS) {
  const at = text.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no block "${prelude}"`);
  const open = text.indexOf('{', at);
  let depth = 0;
  for (let j = open; j < text.length; j += 1) {
    if (text[j] === '{') depth += 1;
    else if (text[j] === '}' && --depth === 0) return text.slice(open + 1, j);
  }
  throw new Error(`unclosed block "${prelude}"`);
}

/** Custom properties of a declaration block, in order (comments dropped). */
function props(body) {
  const out = new Map();
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out.set(m[1], m[2].trim());
  }
  return out;
}

const LIGHT_PRELUDE = ':root[data-theme="light"]';
const DARK = props(block(':root'));
const LIGHT_ONLY = props(block(LIGHT_PRELUDE));
const LIGHT = new Map([...DARK, ...LIGHT_ONLY]);
/** Colour, elevation and wash tokens: surfaces, text, brand, status, series (--c-*), gradients (--g-*), shadows (--e-*),
 *  zones (--pz*, --hz*) and the hero glow's alpha. */
const THEMED = /^--(?:[cge]-|pz\d|hz\d|hero-glow$)/;

test('the light block redefines every colour, elevation and wash token of the dark :root — and nothing else', () => {
  const themed = [...DARK.keys()].filter((k) => THEMED.test(k));
  assert.ok(themed.length >= 88, `found only ${themed.length} themed tokens`);
  assert.deepEqual(themed.filter((k) => !LIGHT_ONLY.has(k)), [], 'tokens without a light value');
  assert.deepEqual([...LIGHT_ONLY.keys()].filter((k) => !DARK.has(k)), [], 'light tokens the dark :root lacks');
  assert.deepEqual([...LIGHT_ONLY.keys()].filter((k) => !THEMED.test(k)), [], 'sizes, fonts and timings stay shared');
  assert.deepEqual([...LIGHT_ONLY.keys()], themed, 'same order as the dark block, so the two read side by side');
  assert.match(block(':root'), /^\s*color-scheme: dark;/);
  assert.match(block(LIGHT_PRELUDE), /^\s*color-scheme: light;/);
  assert.equal(CSS.split(`${LIGHT_PRELUDE} {`).length - 1, 1, 'one light token block');
  // dark rules use the new tokens, so nothing outside the token blocks is a white-on-dark literal any more
  const rules = CSS.slice(CSS.indexOf('2. BASE'));
  assert.doesNotMatch(rules, /rgb\(255 255 255 \/ \.0\d\)|rgb\(255 77 94|rgb\(255 138 76|#FF9A52|rgb\(0 0 0 \/ \.55\)/);
});

test('UX_SPEC §2.1 and §2.1.1 hold the two token blocks verbatim', () => {
  const fence = (heading) => {
    const at = UX.indexOf(heading);
    assert.ok(at >= 0, heading);
    const open = UX.indexOf('```css\n', at) + '```css\n'.length;
    return UX.slice(open, UX.indexOf('\n```', open));
  };
  const darkCss = CSS.slice(CSS.indexOf(':root {'), CSS.indexOf('\n\n/* =====', CSS.indexOf(':root {')));
  assert.equal(fence('### 2.1 Ready-to-paste'), darkCss);
  const lightAt = CSS.indexOf('/* Light theme (1.2');
  const lightCss = CSS.slice(lightAt, CSS.indexOf('\n\n/* =====', lightAt));
  assert.equal(fence('#### 2.1.1 Light theme'), lightCss);
});

test('status-bar colours: each theme\'s --c-bg; the manifest\'s splash colours stay dark', () => {
  assert.equal(THEME_COLOR.dark, DARK.get('--c-bg'));
  assert.equal(THEME_COLOR.light, LIGHT_ONLY.get('--c-bg'));
  assert.ok(INDEX.includes(`<meta name="theme-color" content="${THEME_COLOR.dark}">`));
  assert.ok(INDEX.includes('<meta name="color-scheme" content="dark">'));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([manifest.background_color, manifest.theme_color], [THEME_COLOR.dark, THEME_COLOR.dark]);
});

// ---- contrast (WCAG 2.x) --------------------------------------------------------------------------------------

/** A colour value of a theme's tokens → [r, g, b, alpha] (var() references resolved). */
function colourOf(tokens, value) {
  let v = value.trim();
  for (let i = 0; i < 10 && v.includes('var('); i += 1) {
    v = v.replace(/var\((--[a-z0-9-]+)\)/gi, (_, name) => {
      assert.ok(tokens.has(name), `unknown token ${name}`);
      return tokens.get(name);
    });
  }
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  throw new Error(`not a colour: ${value}`);
}

const over = (top, base) => top.slice(0, 3).map((c, i) => Math.round(c * top[3] + base[i] * (1 - top[3]))).concat(1);
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = (c) => `#${c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const T = (name) => colourOf(LIGHT, `var(--${name})`);
const B = { bg: T('c-bg'), bar: T('c-bar'), s1: T('c-surface-1'), s2: T('c-surface-2'), s3: T('c-surface-3') };
const ZONES = [1, 2, 3, 4, 5, 6, 7].map((z) => T(`pz${z}`));
const glow = (z) => over(colourOf(LIGHT, `rgb(var(--pz${z}-rgb) / var(--hero-glow))`), B.s1);
const GLOWS = [1, 2, 3, 4, 5, 6, 7].map(glow);
const A = T('c-brand-a');
const Z = T('c-brand-b');
const MID = A.slice(0, 3).map((c, i) => Math.round((c + Z[i]) / 2)).concat(1);
const wash = LIGHT.get('--g-accent').match(/rgb\([^)]*\)/g).map((s) => colourOf(LIGHT, s));
const TOAST = new Map([...LIGHT, ...props(block(`${LIGHT_PRELUDE} .toast`))]);
const toastBg = over(colourOf(TOAST, /\n\.toast \{[^}]*background: (rgb\([^)]*\))/.exec(CSS)[1]), B.s1);
const each = (fg, bgs) => bgs.map((bg) => [fg, bg]);

/** Light text pairs, as UX_SPEC §2.3 prints them: [label, [foreground, background] …]. */
const TEXT = [
  ['text-1 on bg / bar / s-1 / s-2 / s-3', each(T('c-text-1'), Object.values(B))],
  ['text-2 on bg / bar / s-1 / s-2 / s-3', each(T('c-text-2'), Object.values(B))],
  ['text-3 on bg / bar / s-1 / s-2 / s-3', each(T('c-text-3'), Object.values(B))],
  ['brand-text on bg / s-1 / s-2 / s-3', each(T('c-brand-text'), [B.bg, B.s1, B.s2, B.s3])],
  ['brand-text on brand-soft over s-1 / s-2 (on-target chip, links on selected)',
    each(T('c-brand-text'), [over(T('c-brand-soft'), B.s1), over(T('c-brand-soft'), B.s2)])],
  ['text-1 on brand-soft over s-2 / s-3 (selected chip, knob button)',
    each(T('c-text-1'), [over(T('c-brand-soft'), B.s2), over(T('c-brand-soft'), B.s3)])],
  ['**on-brand on the sunset gradient** — stop A / midpoint / stop B', each(T('c-on-brand'), [A, MID, Z])],
  ['on-light on the near-black Pause button / pressed (text-2)', each(T('c-on-light'), [T('c-text-1'), T('c-text-2')])],
  ['danger-text on bg / s-1 / s-2 / s-3', each(T('c-danger-text'), [B.bg, B.s1, B.s2, B.s3])],
  ['danger-text on danger-soft over bg / on the hold fill (danger 22 % over s-1)', each(T('c-danger-text'),
    [over(T('c-danger-soft'), B.bg), over(colourOf(LIGHT, 'rgb(var(--c-danger-rgb) / .22)'), B.s1)])],
  ['warn on bg / s-1 / s-2 / s-3 / on warn-soft over bg (banner)',
    each(T('c-warn'), [B.bg, B.s1, B.s2, B.s3, over(T('c-warn-soft'), B.bg)])],
  ['text-1 on warn-soft over bg (banner text)', each(T('c-text-1'), [over(T('c-warn-soft'), B.bg)])],
  ['ok on s-1 / on ok-soft over s-1 (GOAL badge)', each(T('c-ok'), [B.s1, over(T('c-ok-soft'), B.s1)])],
  ['info on s-1 / s-2 / on info-soft over s-1 (form word, Diagnostics)',
    each(T('c-info'), [B.s1, B.s2, over(T('c-info-soft'), B.s1)])],
  ['est on s-1 / on est-soft over s-1 (the "est." tag)', each(T('c-est'), [B.s1, over(T('c-est-soft'), B.s1)])],
  ['text-1 on info-soft over bg / on danger-soft over bg (banners)',
    each(T('c-text-1'), [over(T('c-info-soft'), B.bg), over(T('c-danger-soft'), B.bg)])],
  ['text-1 on the hero glow (zone at `--hero-glow` over s-1), Z1 … Z7', each(T('c-text-1'), GLOWS)],
  ['text-2 on the hero glow, Z1 … Z7', each(T('c-text-2'), GLOWS)],
  ['est tag on the hero glow (est on est-soft over the glow), Z1 … Z7',
    GLOWS.map((g) => [T('c-est'), over(T('c-est-soft'), g)])],
  ['on-zone on the zone fills Z1 … Z7', each(T('c-on-zone'), ZONES)],
  ['on-zone on `.zone-pill__n` (white 25 % over the fill), Z1 … Z7',
    ZONES.map((z) => [T('c-on-zone'), over([255, 255, 255, 0.25], z)])],
  ['text-2 on `data-zone="none"` (surface-3)', each(T('c-text-2'), [B.s3])],
  ['text-2 on the plain `.tag` (ink 7 % over s-1 / s-2)', each(T('c-text-2'),
    [over(colourOf(LIGHT, 'rgb(var(--c-tint-rgb) / .07)'), B.s1), over(colourOf(LIGHT, 'rgb(var(--c-tint-rgb) / .07)'), B.s2)])],
  ['text-1 on `.card--accent` over bg / over s-1 (both stops)',
    each(T('c-text-1'), [B.bg, B.s1].flatMap((base) => wash.map((w) => over(w, base))))],
  ['text-2 on `.card--accent` over bg / over s-1 (both stops)',
    each(T('c-text-2'), [B.bg, B.s1].flatMap((base) => wash.map((w) => over(w, base))))],
  ['brand-text on `.card--accent` over bg / over s-1 (both stops)',
    each(T('c-brand-text'), [B.bg, B.s1].flatMap((base) => wash.map((w) => over(w, base))))],
  ['text-1 on the alert banner (accent wash over s-2, both stops)', each(T('c-text-1'), wash.map((w) => over(w, B.s2)))],
  ['text-2 on the alert banner (accent wash over s-2, both stops)', each(T('c-text-2'), wash.map((w) => over(w, B.s2)))],
  ['the dark toast (96 % over white): text-1 / text-2 / brand-text action',
    ['c-text-1', 'c-text-2', 'c-brand-text'].map((n) => [colourOf(TOAST, `var(--${n})`), toastBg])],
  ['text-1 at 60 % over s-1 (pending level; the 90-day curve uses the same mix)',
    [[over(T('c-text-1').slice(0, 3).concat(0.6), B.s1), B.s1]]],
];

/** Light graphics and UI parts (WCAG 1.4.11). */
const PARTS = [
  ['`--c-outline` vs s-1 / s-2 / s-3', each(T('c-outline'), [B.s1, B.s2, B.s3])],
  ['brand ring (focus, selected) vs bg / s-1 / s-2 / s-3', each(T('c-brand'), [B.bg, B.s1, B.s2, B.s3])],
  ['selected ring vs its brand-soft fill over s-3 (knob button)', each(T('c-brand'), [over(T('c-brand-soft'), B.s3)])],
  ['active tab icon on its brand-soft pill over the bar', each(T('c-brand'), [over(T('c-brand-soft'), B.bar)])],
  ['switch: the white thumb on the on track (`--c-brand`)', [[T('c-surface-1'), T('c-brand')]]],
  ['ring and goal-bar gradient — stop A / midpoint / stop B vs the surface-3 track', [A, MID, Z].map((c) => [c, B.s3])],
  ['zone fills Z1 … Z7 vs s-1', ZONES.map((z) => [z, B.s1])],
  ['zone fills Z1 … Z7 vs bg', ZONES.map((z) => [z, B.bg])],
  ['zone-bar marker (text-1) vs the zone fills Z1 … Z7', each(T('c-text-1'), ZONES)],
  ['inactive pager dot (`--c-outline`) vs bg', each(T('c-outline'), [B.bg])],
  ['`--c-no-zone` vs s-1 / bg', each(T('c-no-zone'), [B.s1, B.bg])],
  ['pause-sheet icons: warn on warn-soft / danger on danger-soft (over s-1)',
    [[T('c-warn'), over(T('c-warn-soft'), B.s1)], [T('c-danger'), over(T('c-danger-soft'), B.s1)]]],
  ['invalid input border (`--c-danger`) vs s-2', each(T('c-danger'), [B.s2])],
  ['streak icon: flame on flame-soft over s-1', [[T('c-flame'), over(T('c-flame-soft'), B.s1)]]],
  ['ok check vs s-1 / info icon on info-soft over s-1', [[T('c-ok'), B.s1], [T('c-info'), over(T('c-info-soft'), B.s1)]]],
  ['landscape goal-reached badge: the white check on `--c-ok`', [[[255, 255, 255, 1], T('c-ok')]]],
  ['data series vs s-1: HR / cadence / level / CTL / ATL / form + / form − / volume / 90-day curve',
    ['c-hr', 'c-cadence', 'c-level', 'c-ctl', 'c-atl', 'c-form-pos', 'c-form-neg', 'c-volume']
      .map((n) => [T(n), B.s1]).concat([[over(T('c-curve-90'), B.s1), B.s1]])],
  // 2.0 exercise figures and strength minutes (PLAN §4.12; the body's 7:1 is its own test below)
  ['figure body / far limbs (`--c-fig` / `--c-fig-far`) on the stage (`--c-stage`)',
    [[T('c-fig'), T('c-stage')], [T('c-fig-far'), T('c-stage')]]],
  ['the strength hatch (`--c-strength`) vs s-1', [[T('c-strength'), B.s1]]],
];

/** One colour when every pair shares it, else one per pair (in the order of the ratios). */
const list = (colours) => (new Set(colours).size === 1 ? colours[0] : colours.join(' / '));
/** The UX_SPEC §2.3.1 row of a pair list: | label | foreground(s) | background(s) | ratios |. */
const row = ([label, pairs]) => `| ${label} | ${list(pairs.map(([fg]) => hex(fg)))} | `
  + `${list(pairs.map(([, bg]) => hex(bg)))} | ${pairs.map(([fg, bg]) => ratio(fg, bg).toFixed(2)).join(' / ')} |`;
const S23 = UX.slice(UX.indexOf('\n### 2.3 Contrast table'), UX.indexOf('\n## 3. App shell'));
const S23_LIGHT = S23.slice(S23.indexOf('#### 2.3.1 Light theme'));

test('light text pairs are ≥ 4.5:1 (computed; the large-text exemption is never used)', () => {
  for (const [label, pairs] of TEXT) {
    for (const [fg, bg] of pairs) {
      const r = ratio(fg, bg);
      assert.ok(r >= 4.5, `${label}: ${hex(fg)} on ${hex(bg)} = ${r.toFixed(2)}`);
    }
  }
  // white on the deeper sunset stays rejected, as in the dark theme
  assert.ok([A, MID, Z].every((c) => ratio([255, 255, 255, 1], c) < 4.5));
});

test('light graphics and UI parts are ≥ 3:1', () => {
  for (const [label, pairs] of PARTS) {
    for (const [fg, bg] of pairs) {
      const r = ratio(fg, bg);
      assert.ok(r >= 3, `${label}: ${hex(fg)} vs ${hex(bg)} = ${r.toFixed(2)}`);
    }
  }
});

test('2.0 figure and strength tokens: body ≥ 7:1 and far limbs ≥ 3:1 on the stage, the hatch ≥ 3:1, both themes', () => {
  const D = (name) => colourOf(DARK, `var(--${name})`);
  for (const [theme, C] of [['dark', D], ['light', T]]) {
    assert.ok(ratio(C('c-fig'), C('c-stage')) >= 7, `${theme}: figure body on the stage`);
    assert.ok(ratio(C('c-fig-far'), C('c-stage')) >= 3, `${theme}: far limbs on the stage`);
    assert.ok(ratio(C('c-fig'), C('c-fig-far')) >= 2, `${theme}: near and far limbs read apart`);
    assert.ok(ratio(C('c-strength'), C('c-surface-1')) >= 3, `${theme}: the hatch on a card`);
  }
  for (const tokens of [DARK, LIGHT_ONLY]) {
    assert.equal(tokens.get('--c-stage'), 'var(--c-surface-2)', 'the stage is surface-2');
    assert.equal(tokens.get('--c-strength'), 'var(--c-text-2)', 'the hatch is drawn in text-2');
  }
  // the dark theme's ratios, printed in §2.3's non-text paragraph
  const r = (a, b) => ratio(D(a), D(b)).toFixed(2);
  const want = `figure body / far limbs on the stage (surface-2) = ${r('c-fig', 'c-stage')} / ${r('c-fig-far', 'c-stage')}; `
    + `the strength hatch (text-2) vs surface-1 = ${r('c-strength', 'c-surface-1')}`;
  const s23dark = UX.slice(UX.indexOf('\n### 2.3 Contrast table'), UX.indexOf('\n#### 2.3.1 ')).replace(/\s+/g, ' ');
  assert.ok(s23dark.includes(want), `UX_SPEC §2.3 says: ${want}`);
});

test('UX_SPEC §2.3.1 prints every light pair exactly as computed', () => {
  assert.ok(S23_LIGHT.length > 100, 'the §2.3.1 light table');
  for (const pair of [...TEXT, ...PARTS]) {
    const want = row(pair);
    assert.ok(S23_LIGHT.includes(`\n${want}\n`), `UX_SPEC §2.3.1 row:\n${want}`);
  }
  const printed = S23_LIGHT.split('\n').filter((l) => /^\| [^-|]/.test(l) && !/^\| (Pair|Part) /.test(l));
  assert.equal(printed.length, TEXT.length + PARTS.length, 'no stale rows');
});

// ---- index.html: the inline theme script ---------------------------------------------------------------------

const BOOT = INDEX.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)?.[1];

/** Runs index.html's theme script with a fake document, localStorage and matchMedia. */
function bootTheme({ stored = null, prefersLight = false, storage = 'ok', matchMedia = true } = {}) {
  const attrs = {};
  const metas = { 'theme-color': '#0A0C10', 'color-scheme': 'dark' };
  const sandbox = {
    document: {
      documentElement: { setAttribute: (k, v) => { attrs[k] = String(v); } },
      querySelector: (sel) => {
        const name = /^meta\[name="([a-z-]+)"\]$/.exec(sel)?.[1];
        return Object.hasOwn(metas, name ?? '') ? { setAttribute: (k, v) => { if (k === 'content') metas[name] = v; } } : null;
      },
    },
  };
  sandbox.window = sandbox;
  if (matchMedia) sandbox.matchMedia = (q) => ({ matches: q === '(prefers-color-scheme: light)' && prefersLight });
  if (storage === 'ok') sandbox.localStorage = { getItem: (k) => (k === THEME_KEY ? stored : null) };
  else if (storage === 'throws') sandbox.localStorage = { getItem() { throw new Error('SecurityError'); } };
  else Object.defineProperty(sandbox, 'localStorage', { get() { throw new Error('SecurityError: access denied'); } });
  vm.createContext(sandbox);
  vm.runInContext(BOOT, sandbox, { filename: 'index.html#theme-boot' });
  return { theme: attrs['data-theme'], color: metas['theme-color'], scheme: metas['color-scheme'] };
}

test('index.html: the theme script runs first in <head>, right after the two metas it sets', () => {
  assert.ok(BOOT, 'the inline <script id="theme-boot">');
  const head = INDEX.slice(INDEX.indexOf('<head>'), INDEX.indexOf('</head>'));
  const at = (s) => head.indexOf(s);
  assert.ok(at('<meta name="theme-color"') < at('<script id="theme-boot">'));
  assert.ok(at('<meta name="color-scheme"') < at('<script id="theme-boot">'));
  assert.ok(at('<script id="theme-boot">') < at('<script id="boot-watchdog">'), 'before the watchdog');
  assert.ok(at('<script id="theme-boot">') < at('<link rel="stylesheet"'), 'before the stylesheet');
  assert.equal(head.indexOf('<script'), at('<script id="theme-boot">'), 'the first script');
  assert.ok(BOOT.includes(`'${THEME_KEY}'`), 'reads the mirror js/app.js writes');
});

test('index.html: the theme script paints what resolveTheme() would, from every mirror value', () => {
  for (const stored of [null, '', 'dark', 'light', 'system', 'Light', 'auto', 'sepia', '{"theme":"light"}']) {
    for (const prefersLight of [false, true]) {
      const got = bootTheme({ stored, prefersLight });
      const theme = resolveTheme(stored, prefersLight);
      assert.deepEqual(got, { theme, color: THEME_COLOR[theme], scheme: theme }, `${stored} / prefers light ${prefersLight}`);
    }
  }
});

test('index.html: no storage, a throwing storage or no matchMedia → dark, never an error', () => {
  const dark = { theme: 'dark', color: THEME_COLOR.dark, scheme: 'dark' };
  assert.deepEqual(bootTheme({ storage: 'throws', prefersLight: true }), dark);
  assert.deepEqual(bootTheme({ storage: 'denied', prefersLight: true }), dark);
  assert.deepEqual(bootTheme({ stored: 'system', prefersLight: true, matchMedia: false }), dark);
  assert.deepEqual(bootTheme({ stored: 'light', matchMedia: false }), { theme: 'light', color: THEME_COLOR.light, scheme: 'light' });
});

test('wiring: app.js paints and mirrors the setting, follows the phone; charts redraw; Delete all clears the mirror', () => {
  const app = read('js/app.js');
  assert.match(app, /if \(!prev \|\| prev\.display\?\.theme !== next\.display\?\.theme\) applyTheme\(next\.display\?\.theme \?\? 'dark'\);/);
  assert.match(app, /localStorage\.setItem\(THEME_KEY, setting\)/);
  assert.match(app, /matchMedia\?\.\(PREFERS_LIGHT\)\?\.addEventListener\?\.\('change'/);
  assert.match(app, /const PREFERS_LIGHT = '\(prefers-color-scheme: light\)';/);
  assert.match(app, /setAttribute\('content', THEME_COLOR\[theme\]\)/);
  assert.match(app, /^async function boot\(\) \{\n {2}flags = [^\n]*\n {2}startTheme\(\);/m, 'before the window lock');
  assert.match(read('js/ui/charts.js'), /attributeFilter: \['data-theme'(, 'data-zones')?(, 'data-accent')?\]/);   // 1.5:
  // zone colours too; 3.7 the accent
  assert.match(read('js/ui/views/settings.js'), /localStorage\?\.removeItem\(THEME_KEY\)/);
});
