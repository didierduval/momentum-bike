// 3.7 (UX §7.66, §9.60; ARCHITECTURE §10 D53): Settings › Appearance — Theme and Zone colours from General, and the new
// Accent colour (settings.display.accent: Sunset, Ocean, Violet, Mint, Lime, Graphite), painted before the first frame
// from the mirror 'momentum.accent' and swapped in css/app.css section 1d, every pair held to UX §2.3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ACCENT_KEY, DEFAULT_SETTINGS, OPTIONS, THEME_KEY, mergeSettings, patchSettings } from '../js/core/settings.js';
import * as S from '../js/ui/views/settings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const UX = read('docs/UX_SPEC.md');
const INDEX = read('index.html');
const ACCENTS = ['sunset', 'ocean', 'violet', 'mint', 'lime', 'graphite'];
const NN = ' ';

// ---- the setting ---------------------------------------------------------------------------------------------------

test('3.7 setting: display.accent, Sunset by default (riders see no change), six choices; anything else → sunset', () => {
  assert.deepEqual([...OPTIONS.accent], ACCENTS);
  assert.equal(DEFAULT_SETTINGS.display.accent, 'sunset');
  assert.equal(mergeSettings({}).display.accent, 'sunset');
  assert.equal(mergeSettings({ display: { theme: 'light' } }).display.accent, 'sunset', 'a 3.6 backup');
  for (const a of ACCENTS) assert.equal(mergeSettings({ display: { accent: a } }).display.accent, a);
  for (const bad of ['pink', 'Ocean', '', null, 3]) assert.equal(mergeSettings({ display: { accent: bad } }).display.accent, 'sunset');
  assert.equal(patchSettings(mergeSettings({}), { display: { accent: 'lime' } }).display.accent, 'lime');
  assert.equal(ACCENT_KEY, 'momentum.accent');
  assert.notEqual(ACCENT_KEY, THEME_KEY);
});

test('3.7 hub: Appearance after General — Theme, Accent colour, Zone colours; General keeps four rows (and Health Connect in the app)', () => {
  const at = S.PAGE_KEYS.indexOf('appearance');
  assert.equal(at, S.PAGE_KEYS.indexOf('general') + 1);
  assert.equal(S.HUB_PAGES[at].icon, 'palette');
  assert.match(INDEX, /<symbol id="i-palette" viewBox="0 0 24 24">/);
  assert.deepEqual(S.pageRows('appearance'), ['theme', 'accent', 'zoneColors']);
  // health: §11.7, app only, as healthMore (4.3); 3.15 (D58): Notification numbers, and the app's Home-screen widget
  assert.deepEqual(S.pageRows('general'), ['language', 'units', 'fullscreen', 'activities', 'notices', 'allReminders', 'widget', 'shortcuts',
    'health', 'healthMore']);   // General › Reminders (docs/reminders.md); 4.16: the app's Shortcuts
  const view = read('js/ui/views/settings.js');
  assert.match(view, /accent: \(\) => accentRow\(\),/);
  assert.match(view, /const btns = OPTIONS\.accent\.map\(\(id\) => \{/);
  assert.match(view, /if \(b\.getAttribute\('aria-pressed'\) !== 'true'\) save\(\{ display: \{ accent: id \} \}\);/);
  assert.match(view, /for \(const b of btns\) b\.setAttribute\('aria-pressed', String\(b\.dataset\.accent === on\)\);/);
  assert.match(view, /h\('div', \{ class: 'swatches', role: 'group', 'aria-labelledby': titleId \}, btns\)/);
  assert.match(view, /globalThis\.localStorage\?\.removeItem\(ACCENT_KEY\);/, 'Delete all removes the mirror');
});

// ---- before the first paint ----------------------------------------------------------------------------------------

const BOOT = INDEX.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)?.[1];

/** index.html's theme script with a fake document; `items` is localStorage, or 'throws'. */
function boot(items) {
  const attrs = {};
  const sandbox = {
    document: {
      documentElement: { setAttribute: (k, v) => { attrs[k] = String(v); } },
      querySelector: () => ({ setAttribute: () => {} }),
    },
    matchMedia: () => ({ matches: false }),
  };
  sandbox.window = sandbox;
  sandbox.localStorage = items === 'throws' ? { getItem() { throw new Error('SecurityError'); } }
    : { getItem: (k) => (Object.hasOwn(items, k) ? items[k] : null) };
  vm.createContext(sandbox);
  vm.runInContext(BOOT, sandbox);
  return attrs;
}

test('3.7 index.html: the theme script sets <html data-accent> from the mirror; unknown, missing or unreadable → none', () => {
  assert.ok(BOOT);
  for (const a of ACCENTS) assert.equal(boot({ [ACCENT_KEY]: a })['data-accent'], a);
  assert.deepEqual(boot({ [ACCENT_KEY]: 'ocean', [THEME_KEY]: 'light' }), { 'data-theme': 'light', 'data-accent': 'ocean' });
  for (const bad of ['pink', '', 'ocean ', '<b>']) assert.equal(boot({ [ACCENT_KEY]: bad })['data-accent'], undefined, bad);
  assert.equal(boot({})['data-accent'], undefined);
  assert.deepEqual(boot('throws'), { 'data-theme': 'dark' }, 'a blocked storage paints dark, Sunset');
});

test('3.7 wiring: app.js paints and mirrors the accent on every settings change; charts redraw on it', () => {
  const app = read('js/app.js');
  const at = app.indexOf('function applySettings(');
  const apply = app.slice(at, app.indexOf('\n}\n', at));
  assert.match(apply, /\n {2}applyAccent\(next\.display\?\.accent\);/);
  assert.ok(apply.indexOf('applyAccent(') < apply.indexOf('if (!prev) return;'), 'the first load paints it too');
  assert.match(app, /const accent = OPTIONS\.accent\.includes\(setting\) \? setting : 'sunset';/);
  assert.match(app, /if \(html\.dataset\.accent !== accent\) html\.dataset\.accent = accent;/);
  assert.match(app, /if \(localStorage\.getItem\(ACCENT_KEY\) !== accent\) localStorage\.setItem\(ACCENT_KEY, accent\);/);
  assert.match(read('js/ui/charts.js'), /attributeFilter: \['data-theme', 'data-zones', 'data-accent'\]/);
});

// ---- css/app.css section 1d ------------------------------------------------------------------------------------------

/** Custom properties of the first rule whose prelude is exactly `prelude`. */
function rule(prelude) {
  const at = CSS.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no rule "${prelude}"`);
  const body = CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at));
  return new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]));
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const over = (fg, alpha, bg) => fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));
const softAlpha = (v) => Number(/\/ (\.\d+)\)$/.exec(v)[1]);
const SURF = {
  dark: { bg: hex('#0A0C10'), bar: hex('#0D0F14'), s1: hex('#14171E'), s2: hex('#1B1F28'), s3: hex('#262B37') },
  light: { bg: hex('#F2F4F7'), bar: hex('#FFFFFF'), s1: hex('#FFFFFF'), s2: hex('#EDF0F4'), s3: hex('#E1E5EB') },
};
const TOKENS = ['--c-brand-a', '--c-brand-b', '--c-brand', '--c-brand-rgb', '--c-brand-text', '--c-brand-soft',
  '--c-on-brand', '--g-accent', '--e-brand'];

test('3.7 section 1d: between the zone colours (1c) and 2. BASE; UX §7.66 holds it verbatim', () => {
  const at = CSS.indexOf('1d. ACCENT COLOURS (3.7)');
  assert.ok(CSS.indexOf('1c. ZONE COLOURS (1.5)') < at && at < CSS.indexOf('2. BASE'));
  const start = CSS.indexOf('/* Accent colours (3.7');
  const s766 = UX.slice(UX.indexOf('\n### 7.66 '), UX.indexOf('\n## 8. '));
  const open = s766.indexOf('```css\n') + '```css\n'.length;
  assert.equal(s766.slice(open, s766.indexOf('\n```', open)), CSS.slice(start, CSS.indexOf('\n\n/* =====', start)));
});

test('3.7 section 1d: each accent swaps the same nine brand tokens in both themes; Sunset is the token blocks', () => {
  assert.equal(CSS.indexOf(':root[data-accent="sunset"]'), -1, 'Sunset needs no rule');
  for (const a of ACCENTS.slice(1)) {
    for (const prelude of [`:root[data-accent="${a}"]`, `:root[data-theme="light"][data-accent="${a}"]`]) {
      const p = rule(prelude);
      assert.deepEqual([...p.keys()].sort(), [...TOKENS].sort(), prelude);
      assert.equal(p.get('--c-brand-rgb'), hex(p.get('--c-brand')).join(' '), `${prelude}: the triplet is the solid accent`);
    }
    const toast = rule(`:root[data-theme="light"][data-accent="${a}"] .toast`);
    assert.equal(toast.get('--c-brand'), rule(`:root[data-accent="${a}"]`).get('--c-brand'), `${a}: the dark toast`);
    assert.equal(toast.get('--c-brand-text'), rule(`:root[data-accent="${a}"]`).get('--c-brand-text'));
  }
  assert.match(CSS, /\n#g-ring > stop:first-child \{ stop-color: var\(--c-brand-a\); \}\n#g-ring > stop:last-child \{ stop-color: var\(--c-brand-b\); \}/);
  for (const a of ACCENTS) {
    for (const prelude of [`.swatch[data-accent="${a}"]`, `:root[data-theme="light"] .swatch[data-accent="${a}"]`]) {
      assert.deepEqual([...rule(prelude).keys()], ['--sw-a', '--sw-b', '--sw-on'], prelude);
    }
  }
});

test('3.7 contrast (UX §2.3, computed): words on both stops ≥ 4.5, accent ≥ 3 on surfaces and its soft fill, its words ≥ 4.5, stops ≥ 3 on the ring track', () => {
  const dark = rule(':root');
  const light = new Map([...dark, ...rule(':root[data-theme="light"]')]);
  for (const a of ACCENTS) {
    for (const [theme, base, prelude] of [['dark', dark, `:root[data-accent="${a}"]`],
      ['light', light, `:root[data-theme="light"][data-accent="${a}"]`]]) {
      const p = a === 'sunset' ? base : new Map([...base, ...rule(prelude)]);
      const B = SURF[theme];
      const [A, Z, BR, TX, ON] = ['--c-brand-a', '--c-brand-b', '--c-brand', '--c-brand-text', '--c-on-brand']
        .map((k) => hex(p.get(k)));
      const tag = `${a} ${theme}`;
      assert.ok(ratio(ON, A) >= 4.5 && ratio(ON, Z) >= 4.5, `${tag}: words on the gradient`);
      for (const s of ['bg', 's1', 's2']) {
        assert.ok(ratio(BR, B[s]) >= 3, `${tag}: accent on ${s}`);
        assert.ok(ratio(TX, B[s]) >= 4.5, `${tag}: accent words on ${s}`);
      }
      assert.ok(ratio(A, B.s3) >= 3 && ratio(Z, B.s3) >= 3, `${tag}: ring stops on the s-3 track`);
      if (a !== 'sunset') {
        const alpha = softAlpha(p.get('--c-brand-soft'));
        assert.ok(ratio(BR, over(BR, alpha, B.s3)) >= 3 && ratio(BR, over(BR, alpha, B.bar)) >= 3, `${tag}: on its soft fill`);
      }
    }
    // the swatch shows the accent's own stops and words, in each theme
    const sw = rule(`.swatch[data-accent="${a}"]`);
    const swl = rule(`:root[data-theme="light"] .swatch[data-accent="${a}"]`);
    const own = a === 'sunset' ? [dark, light] : [rule(`:root[data-accent="${a}"]`), rule(`:root[data-theme="light"][data-accent="${a}"]`)];
    assert.deepEqual([sw.get('--sw-a'), sw.get('--sw-b'), sw.get('--sw-on')],
      ['--c-brand-a', '--c-brand-b', '--c-on-brand'].map((k) => own[0].get(k)), `${a}: dark swatch`);
    assert.deepEqual([swl.get('--sw-a'), swl.get('--sw-b'), swl.get('--sw-on')],
      ['--c-brand-a', '--c-brand-b', '--c-on-brand'].map((k) => own[1].get(k)), `${a}: light swatch`);
  }
});

test('3.7 with Ocean the body family takes Violet\'s colours, so cardio (the accent) and body stay apart', () => {
  assert.match(CSS, /\nhtml\[data-accent="ocean"\] \{ --fam-body: #C7A9FF; --fam-body-bg: rgb\(157 114 255 \/ \.14\); \}/);
  assert.match(CSS, /\nhtml\[data-theme="light"\]\[data-accent="ocean"\] \{ --fam-body: #5729C2;/);
  assert.match(read('css/workouts.css'), /--fam-cardio: var\(--c-brand-text\);/);
});

test('3.7 the on switch: its thumb stays ≥ 3:1 on every accent track (a dark thumb on four dark-theme tracks)', () => {
  const darkThumb = ['ocean', 'mint', 'lime', 'graphite'];
  for (const a of darkThumb) {
    assert.ok(CSS.includes(`:root[data-accent="${a}"]:not([data-theme="light"]) .switch[aria-checked="true"] .switch__thumb`), a);
  }
  for (const a of ACCENTS.slice(1)) {
    const d = hex(rule(`:root[data-accent="${a}"]`).get('--c-brand'));
    const thumb = darkThumb.includes(a) ? hex('#0A0C10') : hex('#F3F5F9');
    assert.ok(ratio(thumb, d) >= 3, `${a} dark`);
    assert.ok(ratio(hex('#FFFFFF'), hex(rule(`:root[data-theme="light"][data-accent="${a}"]`).get('--c-brand'))) >= 3, `${a} light`);
  }
});

// ---- the words, the docs, the release ------------------------------------------------------------------------------

const KEYS = ['set.group.appearance', 'set.appearance.sum', 'set.accent', 'set.accent.help', ...ACCENTS.map((a) => `set.accent.${a}`)];

test('3.7 copy: EN word for word with UX §9.60; FR (tu) and DE (du); General names its language', () => {
  const s960 = UX.slice(UX.indexOf('\n### 9.60 '), UX.indexOf('\n### 9.40 '));
  for (const k of KEYS) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
    assert.ok(s960.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.60 ${k}`);
  }
  assert.deepEqual(ACCENTS.map((a) => FR[`set.accent.${a}`]), ['Soleil couchant', 'Océan', 'Violet', 'Menthe', 'Citron vert', 'Graphite']);
  assert.deepEqual(ACCENTS.map((a) => DE[`set.accent.${a}`]), ['Abendrot', 'Ozean', 'Violett', 'Minze', 'Limette', 'Graphit']);
  assert.deepEqual([FR['set.group.appearance'], FR['set.accent'], DE['set.group.appearance'], DE['set.accent']],
    ['Apparence', 'Couleur d’accent', 'Darstellung', 'Akzentfarbe']);
  for (const d of [EN, FR, DE]) {
    assert.equal(d['set.sum.general'], '{units} · {language}');
    assert.equal(d['set.appearance.sum'], '{theme} · {accent}');
  }
  for (const k of KEYS) assert.doesNotMatch(FR[k], / [?!;:]/, `FR ${k}`);
});

test('3.7 docs: UX §5.7 (the Appearance rows), §7.40 (74 rows since 3.10 and Health Connect), ARCHITECTURE D53, CONTRACT_CHANGES display.accent', () => {
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n#### 5.7.1 '));
  const look = s57.indexOf('| Appearance | Theme |');
  assert.ok(look > s57.indexOf('| | Activities |'), 'after General');
  assert.ok(s57.indexOf('| | Accent colour | six swatches in the row') > look);
  assert.ok(s57.indexOf('| | Zone colours |') > s57.indexOf('| | Accent colour |'));
  assert.match(s57, /\[i-palette\] +Appearance +> +Dark · Sunset/);
  assert.match(s57, /\[i-globe\] +General +> +Metric · English/);
  // 3.15 (D58): Bike rides › Floating numbers, General › Notification numbers and Home-screen widget; 4.3: Also share (D66); 4.10: the Walkthrough page (D74); 4.14: Account › Health data on the server (D78)
  assert.match(UX, /\*\*87 rows, at most 11 a page:\*\* Account 5 · Profile 8 · Goals 4 · Bike rides 10 · Strength 9 · General 10 · Appearance 3 · /);   // General › Reminders; 4.16: General › Shortcuts
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D53 Appearance: the accent colour \(3\.7\)\.\*\*/);
  const cc = read('docs/CONTRACT_CHANGES.md');
  assert.match(cc, /\n {4}accent: 'sunset', +\/\/ NEW 3\.7 \(ARCHITECTURE §10 D53\)/);
  assert.match(cc, /\| `display\.accent` \(3\.7, D53\) \| enum \| sunset, ocean, violet, mint, lime, graphite \(`OPTIONS\.accent`, Settings order\) \| 'sunset' \|/);
  assert.match(cc, /`localStorage` key `momentum\.accent` \(NEW 3\.7/);
});

test('3.7.0: the release, its two lines in three languages, the versions', () => {
  // 3.7.1 came after: the newest release's test pins RELEASES[0] and the versions
  assert.deepEqual(RELEASES.find((r) => r.v === '3.7.0'), { v: '3.7.0', day: '2026-12-09', lines: 2 });
  for (const d of [EN, FR, DE]) {
    for (const n of [1, 2]) assert.equal(typeof d[`rel.r370.${n}`], 'string', `rel.r370.${n}`);
    assert.equal(d['rel.r370.3'], undefined);
  }
  assert.match(EN['rel.r370.1'], /^Settings › Appearance \(new\): pick an accent colour — Sunset, Ocean, Violet, Mint, Lime or Graphite — /);
  assert.match(FR['rel.r370.1'], /^Réglages › Apparence \(nouveau\) : choisis une couleur d’accent/);
  assert.match(DE['rel.r370.1'], /^Optionen › Darstellung \(neu\): Wähle eine Akzentfarbe/);
  assert.ok(!FR['rel.r370.1'].includes(` ${NN}`));
});
