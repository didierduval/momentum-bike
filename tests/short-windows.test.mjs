// 1.1 short windows (UX_SPEC §3.3, §3.14): Android split screen and the pop-up view. The landscape cockpit needs
// 700 px of width, and css/app.css, ride-live.js (LANDSCAPE_MQ) and dom.js (side sheets) use one query for it; every
// other window under 610 px tall gets the short-window frame (48 px header, 24 px pager, 56 px controls); the Main
// page's container queries keep the big number, the tiles and the controls on screen without scrolling in the target
// windows (412 × 430, 360 × 400, 455 × 412; hero and medium tiles at 360 × 320); the normal sizes (390 × 844,
// 844 × 390, 360 × 640) match none of the new queries; the crash-recovery sheet and the summary's resume link fit
// the small windows. A small media-condition evaluator reads the queries as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const UX = read('docs/UX_SPEC.md');

const COCKPIT = '(orientation: landscape) and (max-height: 520px) and (min-width: 700px)';
const SHORT = `(max-height: 609px) and (not (${COCKPIT}))`;
const WIDE = '(min-width: 700px) and (min-height: 521px)';

/**
 * Evaluates a media condition of the forms this stylesheet uses: features (orientation, min-/max-width,
 * min-/max-height in px), `and`, `or`, `not` and parentheses.
 * @param {string} cond
 * @param {{ w: number, h: number }} win
 * @returns {boolean}
 */
function matches(cond, { w, h }) {
  const tokens = cond.match(/\(|\)|[a-z-]+\s*:\s*[a-z0-9.]+|\band\b|\bor\b|\bnot\b/g);
  let i = 0;
  const feature = (text) => {
    const [name, raw] = text.split(':').map((s) => s.trim());
    const v = parseFloat(raw);
    switch (name) {
      case 'orientation': return raw === (w > h ? 'landscape' : 'portrait');
      case 'max-height': return h <= v;
      case 'min-height': return h >= v;
      case 'max-width': return w <= v;
      case 'min-width': return w >= v;
      default: throw new Error(`unknown feature ${name}`);
    }
  };
  const inParens = () => {
    assert.equal(tokens[i++], '(', cond);
    const value = tokens[i].includes(':') && tokens[i + 1] === ')' ? feature(tokens[i++]) : condition();
    assert.equal(tokens[i++], ')', cond);
    return value;
  };
  const condition = () => {
    if (tokens[i] === 'not') {
      i += 1;
      return !inParens();
    }
    let value = inParens();
    while (tokens[i] === 'and' || tokens[i] === 'or') {
      const op = tokens[i++];
      const next = inParens();
      value = op === 'and' ? value && next : value || next;
    }
    return value;
  };
  const value = condition();
  assert.equal(i, tokens.length, `parsed all of ${cond}`);
  return value;
}

/** Every `@media …` prelude in the stylesheet (whitespace-normalised). */
const mediaQueries = () => [...CSS.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1].trim().replace(/\s+/g, ' '));

/** Body of the first block whose prelude is exactly `prelude` (brace-matched). */
function block(prelude) {
  const at = CSS.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no block "${prelude}"`);
  let depth = 0;
  for (let j = CSS.indexOf('{', at); j < CSS.length; j += 1) {
    if (CSS[j] === '{') depth += 1;
    else if (CSS[j] === '}' && --depth === 0) return CSS.slice(CSS.indexOf('{', at) + 1, j);
  }
  throw new Error(`unclosed block "${prelude}"`);
}

const px = (re, text = CSS) => {
  const m = text.match(re);
  assert.ok(m, `no match for ${re}`);
  return Number(m[1]);
};

test('the evaluator reads conditions as the browser does', () => {
  assert.equal(matches('(orientation: landscape) and (max-height: 520px)', { w: 844, h: 390 }), true);
  assert.equal(matches('(orientation: landscape)', { w: 400, h: 400 }), false, 'a square window is portrait');
  assert.equal(matches('not ((min-width: 700px) and (min-height: 521px))', { w: 800, h: 900 }), false);
  assert.equal(matches('(max-height: 102px) or ((min-width: 115px) and (max-height: 105px))', { w: 120, h: 104 }), true);
});

test('one landscape-cockpit query: every landscape-phone block of app.css, ride-live.js and the side-sheet check', () => {
  const landscape = mediaQueries().filter((q) => q.includes('orientation: landscape'));
  const cockpitBlocks = landscape.filter((q) => q.includes(COCKPIT));
  assert.ok(cockpitBlocks.length >= 3, 'section 14, the portrait trend rule and the 359 px rule');
  assert.ok(CSS.includes(`@media ${COCKPIT} {\n  body.app { flex-direction: row; }`), 'section 14 itself');
  assert.ok(CSS.includes(`@media not (${COCKPIT}) {\n  @container ride-pages (max-height: 560px) {`), 'portrait trend rule');
  assert.ok(CSS.includes('@media (orientation: landscape) and (max-height: 359px) and (min-width: 700px) {'));
  // the two landscape-only helpers kept from 1.0.2 (paused-sheet order, tighter schematic) suit every short window
  for (const q of landscape.filter((x) => !x.includes(COCKPIT) && !x.includes('359px'))) {
    assert.equal(q, '(orientation: landscape) and (max-height: 520px)', q);
  }
  assert.match(read('js/ui/views/ride-live.js'), new RegExp(`const LANDSCAPE_MQ = '${COCKPIT.replace(/[()]/g, '\\$&')}';`));
  assert.match(read('js/ui/dom.js'), new RegExp(`function isSideSheet\\(\\) \\{[^}]*'${COCKPIT.replace(/[()]/g, '\\$&')}'`));
});

test('the short-window threshold is where the portrait Main page stops fitting (62 + 440 + 28 + 80 px)', () => {
  const root = block(':root');
  const rhead = px(/--rhead-h: (\d+)px/, root);
  const pager = px(/--pager-h: (\d+)px/, root);
  const rc = px(/--rc-h: (\d+)px/, root);
  const gap = px(/\.dash \{ container-type: size; display: grid; gap: (\d+)px/);
  // the portrait rows without the trend (pages ≤ 560 px): their minimums are what a phone must hold
  const rows = CSS.match(/@container ride-pages \(max-height: 560px\) \{\n {4}\.dash \{ grid-template-rows: minmax\((\d+)px, [^)]+\) minmax\((\d+)px, [^)]+\) minmax\((\d+)px/);
  const dashMin = Number(rows[1]) + Number(rows[2]) + Number(rows[3]) + 2 * gap;
  assert.equal(dashMin, 440);
  assert.equal(rhead + dashMin + pager + rc, 610);
  assert.ok(CSS.includes(`@media ${SHORT} {`), 'the short-window block');
  assert.equal(px(/@container ride-pages \(max-height: (\d+)px\) \{\n {4}\.dash \{ gap: 8px;/), dashMin - 1,
    'the compact Main page starts where the portrait rows no longer fit');
});

test('which windows get which layout: the normal sizes are untouched, split screen and pop-up get short windows', () => {
  const layout = (w, h) => {
    const win = { w, h };
    return [matches(COCKPIT, win) && 'cockpit', matches(SHORT, win) && 'short', matches(WIDE, win) && 'wide']
      .filter(Boolean).join('+') || 'portrait';
  };
  assert.equal(layout(390, 844), 'portrait');
  assert.equal(layout(360, 640), 'portrait');
  assert.equal(layout(844, 390), 'cockpit');
  assert.equal(layout(915, 412), 'cockpit');
  assert.equal(layout(780, 360), 'cockpit');
  assert.equal(layout(1280, 800), 'wide');
  for (const [w, h] of [[412, 430], [360, 400], [455, 412], [360, 320], [412, 580], [640, 360], [600, 412]]) {
    assert.equal(layout(w, h), 'short', `${w} × ${h}`);
  }
  assert.equal(layout(800, 560), 'short+wide', 'a short desktop window: centred column, short frame');
  // the old landscape query matched the split-screen halves that the cockpit cannot hold
  assert.equal(matches('(orientation: landscape) and (max-height: 520px)', { w: 455, h: 412 }), true);
});

test('short-window frame: 48 px header, 24 px pager (WCAG 2.5.8), 56 px controls, 56 px tab bar', () => {
  const body = block(`@media ${SHORT}`);
  const tokens = body.match(/:root \{([^}]*)\}/)[1];
  const val = (name) => px(new RegExp(`--${name}: (\\d+)px`), tokens);
  assert.equal(val('rhead-h'), 48);
  assert.equal(val('pager-h'), 24, 'pager dots keep a 24 px hit height');
  assert.equal(val('rc-h'), val('ride-ctl-h') + 8);
  assert.ok(val('ride-ctl-h') >= 48, 'Pause and Lap stay ≥ 48 px');
  assert.ok(val('tabbar-h') >= 48);
  assert.match(body, /\.sheet--pause \.pause__level \{ order: 1; \}/, 'knob row first on the paused sheet');
  assert.match(body, /\.sheet--pause \.sheet__actions \{ flex-direction: row; gap: 10px; \}/, 'Resume beside Hold to finish');
  assert.match(body, /\.sticky-cta \{ flex-direction: row;/, 'one-row Done bar on the summary');
});

test('target windows: big number, tiles and controls fit without scrolling (rows read from app.css)', () => {
  const tokens = block(`@media ${SHORT}`).match(/:root \{([^}]*)\}/)[1];
  const frame = ['rhead-h', 'pager-h', 'rc-h'].reduce((sum, n) => sum + px(new RegExp(`--${n}: (\\d+)px`), tokens), 0);
  const compact = CSS.match(/@container ride-pages \(max-height: 439px\) \{\n {4}\.dash \{ gap: (\d+)px; grid-template-rows: minmax\(0, 1fr\) clamp\((\d+)px, (\d+)%, (\d+)px\) clamp\((\d+)px, (\d+)%, (\d+)px\); \}/);
  assert.ok(compact, 'compact rows');
  const [gap, t2min, t2pct, t2max, t3min, t3pct, t3max] = compact.slice(1).map(Number);
  const two = CSS.match(/@container ride-pages \(max-height: (\d+)px\) \{\n {4}\.dash \{ grid-template-rows: minmax\(0, 1fr\) clamp\((\d+)px, (\d+)%, (\d+)px\); \}\n {4}\.dash > \.tiles3 \{ display: none; \}/);
  assert.ok(two, 'two-row rule');
  const [twoBelow, m2min, m2pct, m2max] = two.slice(1).map(Number);
  const clamp = (lo, pct, hi, of) => Math.min(hi, Math.max(lo, (pct / 100) * of));
  // the hero drops its label row below this height (the query reads the content box: + 1 px border top and bottom)
  const heroLabelRow = px(/@container \(max-height: (\d+)px\) \{\n {4}\.hero::before, \.hero::after \{ height: 4px; \}/) + 1 + 2;
  // the medium level tile switches to − / + side by side where the medium row drops under the stepper's 116 px
  const sideBySide = px(/@container ride-pages \(max-height: (\d+)px\) \{\n {4}\.tile--level\.tile--big \{ flex-direction: column; \}/);
  assert.equal(Math.ceil((116 / t2pct) * 100) - 1, sideBySide, 'row variant exactly where clamp(…, 29%, 116px) < 116');
  for (const [w, h, all] of [[412, 430, true], [360, 400, true], [455, 412, true], [360, 320, false]]) {
    const pages = h - frame;
    assert.equal(pages <= twoBelow, !all, `${w} × ${h}: ${all ? 'three rows' : 'hero and medium tiles'}`);
    const hero = all
      ? pages - 2 * gap - clamp(t2min, t2pct, t2max, pages) - clamp(t3min, t3pct, t3max, pages)
      : pages - gap - clamp(m2min, m2pct, m2max, pages);
    assert.ok(hero >= heroLabelRow, `${w} × ${h}: a ${hero} px hero keeps its label row and number`);
    // a medium level tile: border 2 + insets 4 + 4 + an 18 px number row + − / + (48) + 4
    const medium = all ? clamp(t2min, t2pct, t2max, pages) : clamp(m2min, m2pct, m2max, pages);
    assert.ok(medium >= 2 + 4 + 18 + 4 + 48 + 4, `${w} × ${h}: ${medium} px medium tiles hold the level tile`);
  }
});

test('Main page container queries: compact cards, wide-short arrangement, Number size kept', () => {
  const hasCq = (q) => assert.ok(CSS.includes(`@container ${q} {`), q);
  for (const q of ['ride-pages (max-height: 439px)', 'ride-pages (max-height: 399px)', 'ride-pages (max-height: 233px)',
    'ride-pages (150px <= height <= 439px) and (min-aspect-ratio: 2)', '(max-height: 217px)', '(max-height: 177px)',
    '(max-height: 130px)', '(max-height: 73px)', '(max-height: 113px)', '(max-height: 81px)', '(max-height: 60px)']) hasCq(q);
  // card queries read the content box (1 px border): they start below the portrait minimums, never at them
  const heroMin = 220;
  const tileMins = { big: 116, sm: 84 };
  assert.ok(px(/@container \(max-height: (\d+)px\) \{\n {4}\.hero::before, \.hero::after \{ height: 10px; \}/) < heroMin - 2);
  assert.ok(px(/@container \(max-height: (\d+)px\) \{\n {4}\.tile--big:not\(\.tile--level\)::before/) < tileMins.big - 2);
  assert.ok(px(/@container \(max-height: (\d+)px\) \{\n {4}\.tile--sm:not\(\.tile--level\)::before/) < tileMins.sm - 2);
  // every compact numeral still multiplies by --num-scale (the token feeds calc(var(--fs-…) * var(--num-scale)))
  assert.match(CSS, /\.hero__num \{ font-size: calc\(var\(--fs-hero-p\) \* var\(--num-scale\)\);/);
  assert.match(CSS, /\.tile--level\.tile--big \.level-num \.tile__num \{ font-size: calc\(clamp\([^;]*\) \* var\(--num-scale\)\); \}/);
  const heroFonts = [...CSS.matchAll(/\.hero__num \{ --fs-hero-p: clamp\((\d+)px, min\(\(100cqh - (\d+)px\) \* \.98, 36cqi\), 150px\); \}/g)];
  assert.ok(heroFonts.length >= 3, 'hero numerals sized to the room left at each step');
  // .98 ≈ 1 ÷ (.92 line height × 1.1, Number size L): an L numeral fills the room exactly, S and M stay inside it
  assert.ok(Math.abs(0.98 * 0.92 * 1.1 - 1) < 0.01);
  // the medium level tile takes the small-slot arrangement (− / + side by side) in a short Main page only
  const compactBlock = CSS.slice(CSS.indexOf('@container ride-pages (max-height: 439px) {'));
  assert.match(compactBlock, /\.tile--level\.tile--big \.stepper \{ flex: none; height: 48px; flex-direction: row-reverse;/);
  // the heart-rate hero tells the short layout when it has no reading, so the reason stays on screen
  assert.match(read('js/ui/views/ride-live.js'), /el\.classList\.toggle\('is-missing', kind === 'heartRate' && avg\?\.isNow\(\) !== false && !isNum\(st\.heartRate\)\);/);
  assert.match(CSS, /\.hero:not\(\.is-missing\) \.hero__foot \{ display: none; \}/);
});

test('crash recovery in a short window: Save beside Discard under Resume keeps every button and the ride on screen', () => {
  const body = block(`@media ${SHORT}`);
  const row = body.match(/\.sheet--recovery \.sheet__actions \{ flex-flow: row wrap; gap: (\d+)px; \}/);
  assert.ok(row, 'the recovery buttons wrap in rows');
  assert.match(body, /\.sheet--recovery \.sheet__actions > \.btn \{ flex: 1 1 0; min-width: 0; min-height: var\(--btn-h\);/);
  assert.match(body, /\.sheet--recovery \.sheet__actions > \.btn:first-child:nth-last-child\(3\) \{ flex-basis: 100%; \}/,
    'Resume ride takes the first row (a stale snapshot has no Resume: Save and Discard share one row)');
  const tokens = block(':root');
  const btn = px(/--btn-h: (\d+)px/, tokens);
  const btnXl = px(/--btn-h-xl: (\d+)px/, tokens);
  assert.ok(btn >= 48, 'buttons keep 48 px targets');
  // the not-dismissible sheet (no grab handle) in the 360 × 320 pop-up view: 1 px top border, head, body padding
  const maxH = (px(/\.sheet \{[^}]*max-height: (\d+)dvh/) / 100) * 320;
  const inset = String.raw`calc\(16px \+ env\(safe-area-inset-right\)\)`;
  const head = CSS.match(new RegExp(String.raw`\.sheet__head \{[^}]*padding: (\d+)px ${inset} (\d+)px`));
  const title = CSS.match(/\.sheet__title \{[^}]*font-size: (\d+)px;[^}]*line-height: ([\d.]+);/);
  const headH = Number(head[1]) + Number(head[2]) + Number(title[1]) * Number(title[2]);
  const acts = CSS.match(new RegExp(String.raw`\.sheet__actions \{[^}]*gap: (\d+)px;\s*padding: (\d+)px ${inset} (\d+)px`));
  const [actGap, actTop, actBottom] = acts.slice(1).map(Number);
  const bodyPad = px(/\.sheet__head \+ \.sheet__body \{ padding-top: (\d+)px; \}/)
    + px(/\.sheet__body:has\(\+ \.sheet__actions\) \{ padding-bottom: (\d+)px; \}/);
  const lead = CSS.match(/\.sheet__lead \{ margin-bottom: \d+px; font-size: (\d+)px; line-height: ([\d.]+);/);
  const leadLine = Number(lead[1]) * Number(lead[2]);
  const room = (footer) => maxH - 1 - headH - bodyPad - footer;
  const stacked = actTop + 3 * btnXl + 2 * actGap + actBottom;
  const rows = actTop + 2 * btn + Number(row[1]) + actBottom;
  assert.ok(room(stacked) < 0, `three stacked ${btnXl} px buttons: Discard is cut and the explanation hidden`);
  assert.ok(room(rows) >= 2 * leadLine, `${Math.round(room(rows))} px keep two lines of "Unfinished ride from …"`);
});

test('summary in a short window: the resume link wraps as whole phrases beside Done, a 48 px target', () => {
  const body = block(`@media ${SHORT}`);
  const link = body.match(/\.sticky-cta > \.resume-link \{([^}]*)\}/)[1];
  assert.match(link, /flex-wrap: wrap;/, '"Ended too soon?" / "Resume ride · 4:51", not a word per line');
  assert.match(link, /row-gap: 0;/);
  assert.match(link, /min-height: 48px;/);
  const done = px(/\.sticky-cta > \.resume-link:not\(\[hidden\]\) \+ \.btn--xl \{ flex: 0 1 (\d+)px; \}/, body);
  const gap = px(/\.sticky-cta \{ flex-direction: row; align-items: center; gap: (\d+)px;/, body);
  const gutter = px(/--gutter: (\d+)px/, block(':root'));
  // a 360 px window leaves the link 184 px: its longest phrase, icon + "Ended too soon?" at 14 px, needs about 130
  assert.ok(360 - 2 * gutter - gap - done >= 160, 'room for the longest phrase on one line');
});

test('UX_SPEC §3.3 lists the queries exactly as app.css, and §3.14 describes the short windows', () => {
  const s33 = UX.slice(UX.indexOf('### 3.3 Breakpoints'), UX.indexOf('### 3.4 '));
  assert.ok(s33.includes(`| **Landscape phone** | \`${COCKPIT}\` |`));
  assert.ok(s33.includes(`| **Short window** (split screen, pop-up view) | \`(max-height: 609px)\` and not the landscape phone |`));
  const s314 = UX.slice(UX.indexOf('### 3.14 Short windows (split screen, pop-up view)'), UX.indexOf('## 4. Component inventory'));
  assert.ok(s314.length > 500, '§3.14 exists');
  for (const size of ['412 × 430', '360 × 400', '455 × 412', '360 × 320']) assert.ok(s314.includes(size), size);
  assert.ok(s314.includes('- Crash recovery (§5.11): "Save ride" and "Discard" share a row under "Resume ride"'));
  const s511 = UX.slice(UX.indexOf('### 5.11 Crash-recovery dialog'), UX.indexOf('### 5.12 '));
  assert.ok(s511.includes('- Short windows (§3.14): "Save ride" beside "Discard" under "Resume ride", all 56 px.'),
    '§5.11 points to the short-window layout');
});

test('merge: the alert banner keeps clear of the level column only in the landscape layout (≥ 700 px wide)', () => {
  const at = CSS.indexOf('.toast-root > .alert-banner { align-self: flex-start; width: calc(100% - 152px); }');
  assert.ok(at > 0, 'the banner\'s landscape rule');
  const open = CSS.lastIndexOf('@media ', at);
  assert.equal(CSS.slice(open, CSS.indexOf('{', open)).trim(), `@media ${COCKPIT}`,
    'a 455 × 412 or 640 × 360 window has the portrait layout: a full-width banner under the header');
});
