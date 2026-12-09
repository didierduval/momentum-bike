// 1.5 colour-blind zone colours (run: node --test tests/zones.test.mjs; UX_SPEC §5.7, §7.35, §9.10, ARCHITECTURE §10
// D31): settings.display.zoneColors (default standard, Settings order, validation, patching, the backup round trip),
// the copy, css/app.css section 1c (both "cb" blocks name every power, heart-rate and no-zone token with agreeing -rgb
// and -on companions, HR zones reuse the power fills, the text-colour mapping, verbatim in UX_SPEC §7.35), the
// colour-vision check — every pair of neighbouring zones, and "no zone" next to each zone (also along real zone-mix
// strips), ≥ 15 ΔE00 (CIEDE2000) apart in normal vision and as simulated for protanopia, deuteranopia and tritanopia
// with two models (Machado et al. 2009; Viénot et al. 1999 / Brettel et al. 1997) — the §2.3 contrast rules in both
// themes, UX_SPEC §7.35's tables digit for digit, and the wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, OPTIONS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { buildBackup, toBackupText } from '../js/data/export.js';
import { parseBackup } from '../js/data/db.js';
import { PAGE_LISTS, restoredSettings, withZoneStrip } from '../js/ui/views/settings.js';
import { zmixModel } from '../js/ui/views/history.js';
import { STRINGS } from '../js/ui/strings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const UX = read('docs/UX_SPEC.md');
const S735 = UX.slice(UX.indexOf('\n### 7.35 Zone colours'), UX.indexOf('\n## 8. Feedback events'));

// ---- the setting ----------------------------------------------------------------------------------------------

test('display.zoneColors: standard by default (nobody sees a change), two choices in Settings order', () => {
  assert.equal(DEFAULT_SETTINGS.display.zoneColors, 'standard');
  assert.deepEqual(OPTIONS.zoneColors, ['standard', 'cb']);
  assert.equal(mergeSettings(null).display.zoneColors, 'standard');
  for (const bad of ['CB', 'colourblind', 'deutan', '', null, 1, true, {}, ['cb'], undefined]) {
    assert.equal(mergeSettings({ display: { zoneColors: bad } }).display.zoneColors, 'standard', String(bad));
  }
  const base = mergeSettings({ display: { theme: 'light', numberSize: 'l', layout: { hero: 'heartRate' } } });
  const cb = patchSettings(base, { display: { zoneColors: 'cb' } });
  assert.equal(cb.display.zoneColors, 'cb');
  assert.deepEqual([cb.display.theme, cb.display.numberSize, cb.display.layout?.hero], ['light', 'l', 'heartRate'],
    'the rest of display kept');
  assert.equal(patchSettings(cb, { display: { theme: 'dark' } }).display.zoneColors, 'cb', 'a theme change keeps it');
  assert.equal(patchSettings(cb, { display: { zoneColors: 'standard' } }).display.zoneColors, 'standard');
  assert.equal(patchSettings(cb, { display: { zoneColors: 'tritan' } }).display.zoneColors, 'standard');
  assert.equal(base.display.zoneColors, 'standard', 'input untouched');
});

test('backups carry the zone colours: build → text → parse → restore', () => {
  const mine = patchSettings(mergeSettings({}), { display: { zoneColors: 'cb' }, profile: { name: 'Sam' } });
  const back = parseBackup(toBackupText(buildBackup({ settings: mine, rides: [], exportedAt: 1_764_000_000_000 })));
  assert.equal(back.settings.display.zoneColors, 'cb');
  assert.equal(restoredSettings(mergeSettings({}), back.settings).display.zoneColors, 'cb');
  // a 1.2 backup (no display.zoneColors) restores as standard
  const old = restoredSettings(mine, { version: 2, display: { theme: 'light', numberSize: 'm' } });
  assert.deepEqual([old.display.zoneColors, old.display.theme], ['standard', 'light']);
});

test('copy: Settings › General › Zone colours is in strings.js (UX §5.7 and §9.10 hold it word for word)', () => {
  assert.equal(STRINGS['set.app.zoneColors'], 'Zone colours');
  assert.deepEqual(OPTIONS.zoneColors.map((v) => STRINGS[`set.app.zoneColors.${v}`]), ['Standard', 'Colour-blind friendly']);
  assert.match(STRINGS['set.app.zoneColors.help'], /red–green or blue–yellow/);
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n#### 5.7.1 '));
  assert.ok(s57.includes(`| | Zone colours | list sheet | Standard · Colour-blind friendly | Standard | "${
    STRINGS['set.app.zoneColors.help']}" |`));
  const s910 = UX.slice(UX.indexOf('\n### 9.10 Settings'), UX.indexOf('\n### 9.11 '));
  assert.ok(s910.includes(`| \`set.app.zoneColors\` / \`set.app.zoneColors.help\` | Zone colours / ${
    STRINGS['set.app.zoneColors.help']} |`));
  assert.ok(s910.includes('| `set.app.zoneColors.standard` / `.cb` | Standard / Colour-blind friendly |'));
});

// ---- css/app.css section 1c --------------------------------------------------------------------------------------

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

const CB_PRELUDE = 'html[data-zones="cb"]';
const CB_LIGHT_PRELUDE = 'html[data-theme="light"][data-zones="cb"]';
const DARK = props(block(':root'));
const LIGHT = new Map([...DARK, ...props(block(':root[data-theme="light"]'))]);
const CB_DARK_ONLY = props(block(CB_PRELUDE));
const CB_LIGHT_ONLY = props(block(CB_LIGHT_PRELUDE));
const CB = { dark: new Map([...DARK, ...CB_DARK_ONLY]), light: new Map([...LIGHT, ...CB_LIGHT_ONLY]) };
const STD = { dark: DARK, light: LIGHT };
const ZN = [1, 2, 3, 4, 5, 6, 7];
const HN = [1, 2, 3, 4, 5];
const HR_FROM = [1, 2, 3, 5, 6];   // HR Z1…Z5 take the fills of power Z1, Z2, Z3, Z5, Z6 (as in the standard palette)
/** Every token the colour-blind palette redefines, in the order of the token blocks. */
const ZONE_TOKENS = [
  ...ZN.flatMap((z) => [`--pz${z}`, `--pz${z}-rgb`, `--pz${z}-on`]),
  ...HN.flatMap((z) => [`--hz${z}`, `--hz${z}-rgb`, `--hz${z}-on`]),
  '--c-no-zone',
];

test('both "cb" blocks redefine every power, heart-rate and no-zone token — and nothing else', () => {
  assert.deepEqual([...CB_DARK_ONLY.keys()], ZONE_TOKENS, CB_PRELUDE);
  assert.deepEqual([...CB_LIGHT_ONLY.keys()], ZONE_TOKENS, CB_LIGHT_PRELUDE);
  for (const name of ZONE_TOKENS) {
    assert.ok(DARK.has(name), `${name} is a token of the dark :root`);
    assert.ok(LIGHT.has(name), `${name} has a light value`);
  }
  for (const [theme, tokens] of Object.entries(CB)) {
    for (const z of ZN) assert.notEqual(tokens.get(`--pz${z}`), STD[theme].get(`--pz${z}`), `${theme} Z${z} changes`);
  }
  assert.equal(CSS.split(`${CB_PRELUDE} {`).length - 1, 1, 'one dark cb block');
  assert.equal(CSS.split(`${CB_LIGHT_PRELUDE} {`).length - 1, 1, 'one light cb block');
  // section 1c: right after the light theme (1b), before the rules (2. BASE)
  const at = CSS.indexOf('1c. ZONE COLOURS (1.5)');
  assert.ok(CSS.indexOf('1b. LIGHT THEME') < at && at < CSS.indexOf('2. BASE'));
  assert.ok(CSS.indexOf(`${CB_PRELUDE} {`) > at && CSS.indexOf(`${CB_LIGHT_PRELUDE} {`) < CSS.indexOf('2. BASE'));
});

test('each fill comes with its own -rgb triplet and text colour; HR zones reuse the power fills', () => {
  for (const [theme, own] of [['dark', CB_DARK_ONLY], ['light', CB_LIGHT_ONLY]]) {
    for (const [prefix, n] of [['pz', ZN], ['hz', HN]]) {
      for (const z of n) {
        const fill = own.get(`--${prefix}${z}`);
        assert.match(fill, /^#[0-9A-F]{6}$/, `${theme} --${prefix}${z}`);
        const rgb = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)).join(' ');
        assert.equal(own.get(`--${prefix}${z}-rgb`), rgb, `${theme} --${prefix}${z}-rgb`);
        assert.ok(['#0A0C10', '#FFFFFF'].includes(own.get(`--${prefix}${z}-on`)), `${theme} --${prefix}${z}-on`);
      }
    }
    HN.forEach((h, i) => {
      for (const suffix of ['', '-rgb', '-on']) {
        assert.equal(own.get(`--hz${h}${suffix}`), own.get(`--pz${HR_FROM[i]}${suffix}`), `${theme} HR Z${h}${suffix}`);
      }
    });
  }
  // the dark palette keeps #0A0C10 on every fill; the light one puts white on its two deep fills only
  assert.deepEqual(ZN.map((z) => CB_DARK_ONLY.get(`--pz${z}-on`)), ZN.map(() => '#0A0C10'));
  assert.deepEqual(ZN.filter((z) => CB_LIGHT_ONLY.get(`--pz${z}-on`) === '#FFFFFF'), [2, 5]);
});

test('in this palette text and icons on a fill take the zone\'s own colour; the inner pill is an outline', () => {
  for (const z of ZN) assert.ok(CSS.includes(`${CB_PRELUDE} [data-zone="p${z}"] { --zone-on: var(--pz${z}-on); }`), `p${z}`);
  for (const z of HN) assert.ok(CSS.includes(`${CB_PRELUDE} [data-zone="h${z}"] { --zone-on: var(--hz${z}-on); }`), `h${z}`);
  assert.ok(CSS.includes(`${CB_PRELUDE} .zone-pill__n { background: none; box-shadow: inset 0 0 0 1.5px currentColor; }`));
  assert.ok(CSS.includes('.list-row__main > .zmix { margin-top: 6px; }'), 'the Settings row strip');
  // the standard palettes stay as they were: #0A0C10 on every zone through --c-on-zone
  assert.ok(CSS.includes('[data-zone^="p"], [data-zone^="h"] { --zone-on: var(--c-on-zone); }'));
});

test('UX_SPEC §7.35 holds section 1c verbatim', () => {
  const at = S735.indexOf('```css\n');
  assert.ok(at >= 0, 'a css fence in §7.35');
  const fenced = S735.slice(at + '```css\n'.length, S735.indexOf('\n```', at + 7));
  const start = CSS.indexOf('/* Colour-blind zone colours (1.5');
  assert.ok(start >= 0);
  assert.equal(fenced, CSS.slice(start, CSS.indexOf('\n\n/* =====', start)));
});

// ---- colour science: sRGB → CIELAB, CIEDE2000, colour-vision-deficiency simulation ----------------------------------

const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const unlin = (v) => {
  const x = Math.min(1, Math.max(0, v));
  return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
};

/** CIELAB (D65) of an sRGB colour [r, g, b] (0–255, fractions allowed). */
function lab(rgb) {
  const [r, g, b] = rgb.map(lin);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIEDE2000 colour difference (Sharma, Wu & Dalal 2005). */
function deltaE2000([l1, a1, b1], [l2, a2, b2]) {
  const rad = Math.PI / 180;
  const cBar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const [ap1, ap2] = [(1 + g) * a1, (1 + g) * a2];
  const [cp1, cp2] = [Math.hypot(ap1, b1), Math.hypot(ap2, b2)];
  const hue = (b, a) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360);
  const [hp1, hp2] = [hue(b1, ap1), hue(b2, ap2)];
  let dh = 0;
  if (cp1 * cp2 !== 0) dh = hp2 - hp1 > 180 ? hp2 - hp1 - 360 : hp2 - hp1 < -180 ? hp2 - hp1 + 360 : hp2 - hp1;
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin((dh * rad) / 2);
  const lBar = (l1 + l2) / 2;
  const cpBar = (cp1 + cp2) / 2;
  let hBar = hp1 + hp2;
  if (cp1 * cp2 !== 0) {
    if (Math.abs(hp1 - hp2) <= 180) hBar /= 2;
    else hBar = hp1 + hp2 < 360 ? (hp1 + hp2 + 360) / 2 : (hp1 + hp2 - 360) / 2;
  }
  const t = 1 - 0.17 * Math.cos((hBar - 30) * rad) + 0.24 * Math.cos(2 * hBar * rad)
    + 0.32 * Math.cos((3 * hBar + 6) * rad) - 0.20 * Math.cos((4 * hBar - 63) * rad);
  const rt = -2 * Math.sqrt(cpBar ** 7 / (cpBar ** 7 + 25 ** 7))
    * Math.sin(60 * Math.exp(-(((hBar - 275) / 25) ** 2)) * rad);
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2);
  const sc = 1 + 0.045 * cpBar;
  const sh = 1 + 0.015 * cpBar * t;
  return Math.sqrt(((l2 - l1) / sl) ** 2 + ((cp2 - cp1) / sc) ** 2 + (dH / sh) ** 2 + rt * ((cp2 - cp1) / sc) * (dH / sh));
}

/** Full-severity dichromacy, linear sRGB in → linear sRGB out. Machado, Oliveira & Fernandes 2009 (severity 1.0). */
const MACHADO = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
/** Viénot, Brettel & Mollon 1999 (protan, deutan) in linear sRGB, as published with DaltonLens. */
const VIENOT = {
  protan: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]],
  deutan: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]],
};
/** Brettel, Viénot & Mollon 1997 tritanopia: two half-planes split by `n` (DaltonLens' sRGB matrices). */
const BRETTEL_TRITAN = {
  n: [0.03960, -0.02831, -0.01129],
  h1: [[1.01354, 0.14268, -0.15622], [-0.01181, 0.87561, 0.13619], [0.07707, 0.81208, 0.11085]],
  h2: [[0.93337, 0.19999, -0.13336], [0.05809, 0.82565, 0.11626], [-0.37923, 1.13825, 0.24098]],
};
const apply = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

/** How a colour looks in each simulated vision, column order of the UX_SPEC §7.35 table. */
const VIEWS = [
  ['normal', (l) => l],
  ['protan (Machado)', (l) => apply(MACHADO.protan, l)],
  ['deutan (Machado)', (l) => apply(MACHADO.deutan, l)],
  ['tritan (Machado)', (l) => apply(MACHADO.tritan, l)],
  ['protan (Viénot)', (l) => apply(VIENOT.protan, l)],
  ['deutan (Viénot)', (l) => apply(VIENOT.deutan, l)],
  ['tritan (Brettel)', (l) => {
    const { n, h1, h2 } = BRETTEL_TRITAN;
    return apply(n[0] * l[0] + n[1] * l[1] + n[2] * l[2] >= 0 ? h1 : h2, l);
  }],
];
const seen = (rgb, view) => lab(view[1](rgb.slice(0, 3).map(lin)).map(unlin));
const dE = (a, b, view) => deltaE2000(seen(a, view), seen(b, view));

test('colour science: CIEDE2000 matches Sharma\'s test data; simulations keep greys grey', () => {
  const sharma = [   // Sharma, Wu & Dalal 2005, pairs 1, 7, 17 and 25
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ];
  for (const [a, b, want] of sharma) assert.equal(deltaE2000(a, b).toFixed(4), want.toFixed(4));
  assert.deepEqual(lab([255, 255, 255]).map((v) => Math.round(v * 100) / 100 + 0), [100, 0, 0]);   // + 0: no -0
  for (const view of VIEWS) {
    for (const v of [0, 128, 255]) {
      const out = view[1]([v, v, v].map(lin)).map(unlin);
      for (const c of out) assert.ok(Math.abs(c - v) < 0.6, `${view[0]} keeps grey ${v}: ${out.map(Math.round)}`);
    }
  }
  // a dichromat's classic confusions: red and green merge for protan / deutan, blue and green for tritan
  const view = (name) => VIEWS.find((x) => x[0] === name);
  const [red, olive] = [[200, 60, 40], [110, 120, 40]];
  assert.ok(dE(red, olive, view('deutan (Machado)')) < dE(red, olive, view('normal')) / 3);
  assert.ok(dE([40, 120, 230], [0, 150, 120], view('tritan (Brettel)')) < 12);
});

// ---- the colour-vision check -----------------------------------------------------------------------------------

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

const MIN_DE = 15;
/** Pairs that sit side by side: neighbouring zones, HR Z3 / Z4 (= power Z3 / Z5, the one HR pair that is not also a
 *  power pair), and "no zone" next to every zone: it sits under the lowest zone with minutes in the minutes-per-week
 *  columns and right after the last zone with time in a zone-mix strip (history.js zmixModel), which can be any power
 *  or heart-rate zone (the heart-rate fills are power fills). */
const NEIGHBOURS = [
  ['Z1 / Z2', 'pz1', 'pz2'], ['Z2 / Z3', 'pz2', 'pz3'], ['Z3 / Z4', 'pz3', 'pz4'], ['Z4 / Z5', 'pz4', 'pz5'],
  ['Z5 / Z6', 'pz5', 'pz6'], ['Z6 / Z7', 'pz6', 'pz7'], ['HR Z3 / Z4', 'hz3', 'hz4'],
  ...ZN.map((z) => [`Z${z} / no zone`, `pz${z}`, 'c-no-zone']),
];
const T = (tokens, name) => colourOf(tokens, `var(--${name})`);
const THEME_NAME = { dark: 'Dark', light: 'Light' };

/** The UX_SPEC §7.35 colour-vision row of a pair: | Dark · Z4 / Z5 | normal | protan | … | (ΔE00, 1 decimal). */
const cvdRow = (theme, tokens, [label, a, b]) => `| ${THEME_NAME[theme]} · ${label} | ${
  VIEWS.map((view) => dE(T(tokens, a), T(tokens, b), view).toFixed(1)).join(' | ')} |`;

test(`neighbouring zones stay ≥ ${MIN_DE} ΔE00 apart for protanopia, deuteranopia and tritanopia (two models)`, () => {
  for (const [theme, tokens] of Object.entries(CB)) {
    for (const [label, a, b] of NEIGHBOURS) {
      for (const view of VIEWS) {
        const d = dE(T(tokens, a), T(tokens, b), view);
        assert.ok(d >= MIN_DE, `${theme} ${label}, ${view[0]}: ${d.toFixed(1)}`);
      }
    }
    // normal vision: every two zones stay clearly apart, not only neighbours
    for (const i of ZN) {
      for (const j of ZN.filter((k) => k > i)) {
        const d = dE(T(tokens, `pz${i}`), T(tokens, `pz${j}`), VIEWS[0]);
        assert.ok(d >= MIN_DE, `${theme} Z${i} / Z${j} in normal vision: ${d.toFixed(1)}`);
      }
    }
  }
});

/** Token of a zone-mix segment: 'p3' → 'pz3', 'h5' → 'hz5', 'none' → 'c-no-zone'. */
const segToken = (zone) => (zone === 'none' ? 'c-no-zone' : `${zone[0]}z${zone.slice(1)}`);

test('zone-mix strips: segments side by side stay apart, also "no zone" after a heart-rate Z5 or a power Z6', () => {
  // 1.5 check fix: "no zone" follows the last zone with time, not Z7. Heart-rate strips (no FTP yet) with grip-free
  // minutes end "… HR Z5 · no zone"; in the first dark palette protanopia saw the two 6.2 ΔE00 apart.
  const strips = [
    zmixModel({ movingSec: 2400, powerZoneSecs: null, hrZoneSecs: [300, 600, 500, 300, 200] }),
    zmixModel({ movingSec: 2400, powerZoneSecs: [200, 600, 500, 300, 200, 150, 0] }),
    zmixModel({ movingSec: 2400, powerZoneSecs: [0, 900, 400, 600, 0, 0, 0] }),
  ];
  assert.deepEqual(strips.map((s) => s.segments.map((x) => x.zone).slice(-2)),
    [['h5', 'none'], ['p6', 'none'], ['p4', 'none']]);
  for (const [theme, tokens] of Object.entries(CB)) {
    for (const strip of strips) {
      const names = strip.segments.map((x) => segToken(x.zone));
      for (let i = 1; i < names.length; i += 1) {
        for (const view of VIEWS) {
          const d = dE(T(tokens, names[i - 1]), T(tokens, names[i]), view);
          assert.ok(d >= MIN_DE, `${theme} ${names[i - 1]} · ${names[i]}, ${view[0]}: ${d.toFixed(1)}`);
        }
      }
    }
    for (const z of HN) {   // every heart-rate fill against "no zone", in every vision
      for (const view of VIEWS) {
        const d = dE(T(tokens, `hz${z}`), T(tokens, 'c-no-zone'), view);
        assert.ok(d >= MIN_DE, `${theme} HR Z${z} / no zone, ${view[0]}: ${d.toFixed(1)}`);
      }
    }
  }
});

/** Worst neighbour ΔE00 of a palette over every simulated vision. */
const worstOf = (tokens) => Math.min(...NEIGHBOURS.flatMap(([, a, b]) =>
  VIEWS.map((v) => dE(T(tokens, a), T(tokens, b), v))));

test('the check has teeth: the standard palettes fail it; the Okabe–Ito set\'s own closest pairs sit lower', () => {
  const dark = worstOf(STD.dark);
  const light = worstOf(STD.light);
  assert.ok(dark < MIN_DE && light < 5, `standard: dark ${dark.toFixed(1)}, light ${light.toFixed(1)}`);
  const deutan = VIEWS.find(([name]) => name === 'deutan (Machado)');
  const lightZ4Z5 = dE(T(STD.light, 'pz4'), T(STD.light, 'pz5'), deutan);
  const okabeIto = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7']
    .map((h) => colourOf(DARK, h));
  const closest = VIEWS.slice(1, 4).map((view) => Math.min(...okabeIto.flatMap((a, i) => okabeIto.slice(i + 1)
    .map((b) => dE(a, b, view)))));
  assert.ok(Math.max(...closest) < MIN_DE);
  // UX_SPEC §7.35 quotes these numbers (prose, so line breaks count as spaces)
  const prose = S735.replace(/\s+/g, ' ');
  const [lo, hi] = [Math.min(...closest), Math.max(...closest)].map((d) => d.toFixed(1));
  assert.ok(prose.includes(`${lo}–${hi} apart (with Machado 2009)`), `Okabe–Ito ${closest.map((d) => d.toFixed(1))}`);
  assert.ok(prose.includes(`fall to ${dark.toFixed(1)} (dark) and ${light.toFixed(1)} (light)`));
  assert.ok(prose.includes(`Z4 and Z5 are ${lightZ4Z5.toFixed(1)} ΔE00 apart for it`), `light Z4/Z5 ${lightZ4Z5.toFixed(1)}`);
});

test('UX_SPEC §7.35 prints the colour-vision table exactly as computed', () => {
  const rows = Object.entries(CB).flatMap(([theme, tokens]) => NEIGHBOURS.map((pair) => cvdRow(theme, tokens, pair)));
  for (const want of rows) assert.ok(S735.includes(`\n${want}\n`), `UX_SPEC §7.35 row:\n${want}`);
  const printed = S735.split('\n').filter((l) => /^\| (Dark|Light) · /.test(l));
  assert.equal(printed.length, rows.length, 'no stale rows');
  assert.ok(S735.includes(`| Pair | ${VIEWS.map(([name]) => name).join(' | ')} |`), 'the column heads');
});

test('UX_SPEC §7.35 lists both palettes as css/app.css defines them (fill · text · CIELAB lightness)', () => {
  const NAMES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2 max', 'Anaerobic', 'Sprint'];
  const L = (fill) => `L* ${Math.round(lab(colourOf(DARK, fill))[0])}`;
  const cell = (own, z) => `${own.get(`--pz${z}`)} · ${own.get(`--pz${z}-on`)} · ${L(own.get(`--pz${z}`))}`;
  for (const z of ZN) {
    const hr = HR_FROM.indexOf(z);
    const name = `Z${z} ${NAMES[z - 1]}${hr >= 0 ? ` · HR Z${hr + 1}` : ''}`;
    const want = `| ${name} | ${cell(CB_DARK_ONLY, z)} | ${cell(CB_LIGHT_ONLY, z)} |`;
    assert.ok(S735.includes(`\n${want}\n`), `UX_SPEC §7.35 palette row:\n${want}`);
  }
  const nz = (own) => `${own.get('--c-no-zone')} · ${L(own.get('--c-no-zone'))}`;
  const noZone = `| No zone | ${nz(CB_DARK_ONLY)} | ${nz(CB_LIGHT_ONLY)} |`;
  assert.ok(S735.includes(`\n${noZone}\n`), `UX_SPEC §7.35 palette row:\n${noZone}`);
});

// ---- contrast (WCAG 2.x), both themes ----------------------------------------------------------------------------

const over = (top, base) => top.slice(0, 3).map((c, i) => Math.round(c * top[3] + base[i] * (1 - top[3]))).concat(1);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = (c) => `#${c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const each = (fg, bgs) => bgs.map((bg) => [fg, bg]);

/** Text pairs and graphics of one theme's colour-blind palette: [[label, pairs]] each. */
function contrastPairs(tokens) {
  const C = (name) => T(tokens, name);
  const s1 = C('c-surface-1');
  const bg = C('c-bg');
  const fills = ZN.map((z) => C(`pz${z}`));
  const glows = ZN.map((z) => over(colourOf(tokens, `rgb(var(--pz${z}-rgb) / var(--hero-glow))`), s1));
  return {
    text: [
      ['text on the fills Z1 … Z7 (each zone\'s `--pz*-on`)', ZN.map((z, i) => [C(`pz${z}-on`), fills[i]])],
      ['text-1 on the hero glow (zone at `--hero-glow` over s-1), Z1 … Z7', each(C('c-text-1'), glows)],
      ['text-2 on the hero glow, Z1 … Z7', each(C('c-text-2'), glows)],
      ['est tag on the hero glow (est on est-soft over the glow), Z1 … Z7',
        glows.map((g) => [C('c-est'), over(C('c-est-soft'), g)])],
    ],
    parts: [
      ['fills Z1 … Z7 vs s-1 (also what the zone-bar marker\'s s-1 halo meets)', fills.map((f) => [f, s1])],
      ['fills Z1 … Z7 vs bg', fills.map((f) => [f, bg])],
      ['no zone vs s-1 / bg', each(C('c-no-zone'), [s1, bg])],
    ],
  };
}

/** One colour when every pair shares it, else one per pair. */
const list = (colours) => (new Set(colours).size === 1 ? colours[0] : colours.join(' / '));
/** The UX_SPEC §7.35 contrast row: | Dark: label | foreground(s) | background(s) | ratios |. */
const contrastRow = (theme, [label, pairs]) => `| ${THEME_NAME[theme]}: ${label} | ${list(pairs.map(([fg]) => hex(fg)))} | `
  + `${list(pairs.map(([, bg]) => hex(bg)))} | ${pairs.map(([fg, bg]) => ratio(fg, bg).toFixed(2)).join(' / ')} |`;

test('the §2.3 contrast rules hold in both themes: text ≥ 4.5:1, fills and no zone ≥ 3:1', () => {
  for (const [theme, tokens] of Object.entries(CB)) {
    const { text, parts } = contrastPairs(tokens);
    for (const [min, rows] of [[4.5, text], [3, parts]]) {
      for (const [label, pairs] of rows) {
        for (const [fg, bg] of pairs) {
          const r = ratio(fg, bg);
          assert.ok(r >= min, `${theme} ${label}: ${hex(fg)} on ${hex(bg)} = ${r.toFixed(2)}`);
        }
      }
    }
    // the light theme's zone-bar marker (text-1) still meets every black-text fill without its halo
    if (theme === 'light') {
      for (const z of ZN.filter((k) => tokens.get(`--pz${k}-on`) === '#0A0C10')) {
        assert.ok(ratio(T(tokens, 'c-text-1'), T(tokens, `pz${z}`)) >= 3, `marker on Z${z}`);
      }
    }
  }
});

test('UX_SPEC §7.35 prints every contrast pair exactly as computed', () => {
  const rows = Object.entries(CB).flatMap(([theme, tokens]) => {
    const { text, parts } = contrastPairs(tokens);
    return [...text, ...parts].map((pair) => contrastRow(theme, pair));
  });
  for (const want of rows) assert.ok(S735.includes(`\n${want}\n`), `UX_SPEC §7.35 row:\n${want}`);
  const printed = S735.split('\n').filter((l) => /^\| (Dark|Light): /.test(l));
  assert.equal(printed.length, rows.length, 'no stale rows');
});

// ---- wiring ------------------------------------------------------------------------------------------------------

test('wiring: app.js keeps <html data-zones> in step, charts redraw on it, Settings has the row and its sheet', () => {
  const has = (text, snippet, what = snippet) => assert.ok(text.includes(snippet), what);
  const app = read('js/app.js');
  const at = app.indexOf('function applySettings(');
  const apply = app.slice(at, app.indexOf('\n}\n', at));
  has(apply, "  const zones = next.display?.zoneColors === 'cb' ? 'cb' : 'standard';\n"
    + '  if (html.dataset.zones !== zones) html.dataset.zones = zones;\n  if (!prev) return;',
  'written only when it changes, before the early return (so the first load sets it too)');
  has(read('js/ui/charts.js'), "attributeFilter: ['data-theme', 'data-zones'");   // 3.7: then 'data-accent'
  const view = read('js/ui/views/settings.js');
  has(view, "title: t('set.app.zoneColors'), lead: t('set.app.zoneColors.help'), value: S().display.zoneColors,",
    'the help text leads the sheet');
  has(view, 'options: OPTIONS.zoneColors.map((v) => ({ value: v, label: t(`set.app.zoneColors.${v}`) })),');
  has(view, 'onPick: (v) => save({ display: { zoneColors: v } }),');
  has(view, "withZoneStrip(navRow({ onClick: openZoneColorsSheet, render: () => ({ title: t('set.app.zoneColors'),\n"
    + '      sub: t(`set.app.zoneColors.${S().display.zoneColors}`) }) })),', 'the row names the choice over the strip');
  assert.ok(view.indexOf('openZoneColorsSheet, render') > view.indexOf('onClick: openThemeSheet'), 'after Theme');
  // 2.1: the General page of the hub, right under Theme; 3.7: Appearance's, after Theme and Accent colour
  const look = PAGE_LISTS.appearance.flatMap(([, ids]) => ids);
  assert.deepEqual(look, ['theme', 'accent', 'zoneColors'], 'Settings › Appearance');
});

test('withZoneStrip puts a decorative Z1–Z7 strip under the row\'s text', () => {
  class El {
    constructor(tag) { Object.assign(this, { nodeType: 1, tagName: tag, attrs: {}, dataset: {}, children: [] }); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    appendChild(c) { this.children.push(c); return c; }
    append(c) { this.children.push(c); }
  }
  const main = new El('span');
  const row = Object.assign(new El('button'), { querySelector: (sel) => (sel === '.list-row__main' ? main : null) });
  const prev = globalThis.document;
  globalThis.document = { createElement: (tag) => new El(tag), createTextNode: (s) => ({ nodeType: 3, data: s }) };
  try {
    assert.equal(withZoneStrip(row), row);
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
  const [strip] = main.children;
  assert.deepEqual([strip.tagName, strip.attrs.class, strip.attrs['aria-hidden']], ['span', 'zmix', 'true']);
  assert.deepEqual(strip.children.map((c) => [c.attrs.class, c.dataset.zone]), ZN.map((z) => ['zmix__seg', `p${z}`]));
});
