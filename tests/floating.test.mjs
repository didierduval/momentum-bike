// Unit tests for the 1.5 floating numbers (UX_SPEC §7.33, ARCHITECTURE §10 D29): js/ui/floating.js — the support
// check, the ride menu's row, the cells (order, numbers, labels, units, est., zones, tones), the frame key, the
// layout, the number fit, the redraw rule, the dark palette and the drawing on a recording canvas context — and
// js/ui/floating-pip.js on fake browser globals: the start inside the tap, redraws from samples and notifications with
// the timers starved, the ends (ride over, the window closed, the menu, a failed request), plus copy, spec and wiring.
// Run: node --test tests/floating.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Emitter } from '../js/core/emitter.js';
import {
  FLOAT_METRICS, FLOAT_RULES, FLOAT_TOKENS, bikeStale, cellMetrics, checkDue, drawFloat, fitSize, floatCells,
  floatEnds, floatFrame, floatGeometry, floatMenuRow, floatOrder, floatPalette, floatSupport, rootTokenReader,
  shouldDraw, unitGap, unitPx,
} from '../js/ui/floating.js';
import {
  floatState, floatSupported, floatingRow, isFloating, onFloatChange, startFloating, stopFloating,
} from '../js/ui/floating-pip.js';
import { STRINGS, t } from '../js/ui/strings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const UX = read('docs/UX_SPEC.md');

/** Custom properties of the first rule whose prelude is exactly `prelude` (the dark :root token block). */
function tokens(prelude) {
  const at = CSS.indexOf(`${prelude} {`);
  assert.ok(at >= 0, prelude);
  const open = CSS.indexOf('{', at);
  let depth = 0;
  let end = open;
  for (let j = open; j < CSS.length; j += 1) {
    if (CSS[j] === '{') depth += 1;
    else if (CSS[j] === '}' && --depth === 0) { end = j; break; }
  }
  const out = new Map();
  for (const m of CSS.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out.set(m[1], m[2].trim());
  }
  return out;
}

const DARK = tokens(':root');
const PALETTE = floatPalette((name) => DARK.get(name) ?? '');

// A TEB6 ride at 23:41: 172 W est. (Z3 at FTP 200), 84 rpm, 142 bpm (Z3), 11.234 km.
const ST = Object.freeze({ state: 'riding', movingSec: 1421, power3s: 172, power: 170, cadence: 84, heartRate: 142,
  distanceM: 11234, powerZone: 3, hrZone: 3, dataAgeSec: 0.4 });
const ENV = Object.freeze({ units: 'metric', sources: { power: 'estimate', speed: 'bike' }, hero: 'power', stale: false });
const byKey = (cells) => Object.fromEntries(cells.map((c) => [c.key, c]));

// ---- support, menu row, order ------------------------------------------------------------------------------------

test('floatSupport: video picture-in-picture (enabled + request) and canvas capture, else the reason', () => {
  assert.deepEqual(floatSupport({ pipEnabled: true, requestPip: true, captureStream: true }), { ok: true, reason: null });
  assert.deepEqual(floatSupport({ pipEnabled: false, requestPip: true, captureStream: true }), { ok: false, reason: 'pip' });
  assert.deepEqual(floatSupport({ pipEnabled: true, requestPip: false, captureStream: true }), { ok: false, reason: 'pip' });
  assert.deepEqual(floatSupport({ pipEnabled: true, requestPip: true, captureStream: false }), { ok: false, reason: 'capture' });
  assert.deepEqual(floatSupport(), { ok: false, reason: 'pip' });
  assert.deepEqual(floatSupport({ pipEnabled: 'true', requestPip: 1, captureStream: true }), { ok: false, reason: 'pip' });
  // Node has no document: the row would be disabled
  assert.deepEqual(floatSupported(), { ok: false, reason: 'pip' });
});

test('menu row: the experimental title with its line; Stop while on (or opening); disabled with the reason', () => {
  assert.deepEqual(floatMenuRow({ support: { ok: true }, active: false }), { title: 'float.menu', sub: 'float.sub', disabled: false });
  assert.deepEqual(floatMenuRow({ support: { ok: true }, active: true }), { title: 'float.stop', sub: null, disabled: false });
  assert.deepEqual(floatMenuRow({ support: { ok: false, reason: 'pip' } }), { title: 'float.menu', sub: 'float.na', disabled: true });
  assert.deepEqual(floatMenuRow(), { title: 'float.menu', sub: 'float.na', disabled: true });
  // stopping is always possible
  assert.deepEqual(floatMenuRow({ support: { ok: false }, active: true }), { title: 'float.stop', sub: null, disabled: false });
  assert.equal(t('float.menu'), 'Floating numbers (experimental)');
  assert.equal(t('float.stop'), 'Stop floating numbers');
});

test('order: the clock, then the ride screen\'s big number when the window has it (else power), then the rest', () => {
  assert.deepEqual(floatOrder('power'), ['time', 'power', 'cadence', 'heartRate', 'distance']);
  assert.deepEqual(floatOrder('heartRate'), ['time', 'heartRate', 'power', 'cadence', 'distance']);
  assert.deepEqual(floatOrder('cadence'), ['time', 'cadence', 'power', 'heartRate', 'distance']);
  assert.deepEqual(floatOrder('distance'), ['time', 'distance', 'power', 'cadence', 'heartRate']);
  for (const other of ['speed', 'time', null, undefined, 'kcal']) assert.deepEqual(floatOrder(other), FLOAT_METRICS);
  for (const hero of ['power', 'heartRate', 'cadence', 'distance', 'speed']) {
    assert.deepEqual([...floatOrder(hero)].sort(), [...FLOAT_METRICS].sort(), `${hero}: the same five numbers`);
  }
});

// ---- cells ---------------------------------------------------------------------------------------------------------

test('cells: the live screen\'s formats — big cells with the hero words and a unit, small cells as small tiles', () => {
  const c = byKey(floatCells(ST, ENV));
  assert.deepEqual(c.time, { key: 'time', big: true, label: 'Time', num: '23:41', unit: '', est: false, zone: null,
    tone: 'live', flag: null });
  assert.deepEqual(c.power, { key: 'power', big: true, label: 'Power', num: '172', unit: 'W', est: true,
    zone: { kind: 'p', n: 3, text: 'Z3' }, tone: 'live', flag: null });
  assert.deepEqual(c.cadence, { key: 'cadence', big: false, label: 'Cadence', num: '84', unit: '', est: false,
    zone: null, tone: 'live', flag: null });
  assert.deepEqual(c.heartRate, { key: 'heartRate', big: false, label: 'BPM', num: '142', unit: '', est: false,
    zone: { kind: 'h', n: 3, text: 'Z3' }, tone: 'live', flag: null });
  assert.deepEqual(c.distance, { key: 'distance', big: false, label: 'KM', num: '11.2', unit: '', est: false,
    zone: null, tone: 'live', flag: null });
  assert.deepEqual(floatCells(ST, ENV).map((x) => x.key), FLOAT_METRICS);
  // 3-s power first; the instant value only without it
  assert.equal(byKey(floatCells({ ...ST, power3s: null }, ENV)).power.num, '170');
});

test('cells: imperial distance, a heart-rate or distance big number, rides over an hour, virtual speed', () => {
  const imp = byKey(floatCells(ST, { ...ENV, units: 'imperial' }));
  assert.equal(imp.distance.label, 'MI');
  assert.equal(imp.distance.num, '7.0');                       // 11.234 km = 6.98 mi
  const hr = floatCells(ST, { ...ENV, hero: 'heartRate' });
  assert.deepEqual(hr.map((x) => [x.key, x.label, x.unit]), [['time', 'Time', ''], ['heartRate', 'Heart rate', 'bpm'],
    ['power', 'Power', ''], ['cadence', 'Cadence', ''], ['distance', 'KM', '']]);
  const dist = byKey(floatCells(ST, { ...ENV, hero: 'distance', units: 'imperial' }));
  assert.deepEqual([dist.distance.label, dist.distance.num, dist.distance.unit, dist.distance.big], ['Distance', '7.0', 'mi', true]);
  assert.equal(byKey(floatCells(ST, { ...ENV, hero: 'cadence' })).cadence.unit, 'rpm');
  assert.equal(byKey(floatCells({ ...ST, movingSec: 3725 }, ENV)).time.num, '1:02:05');
  const virtual = byKey(floatCells(ST, { ...ENV, sources: { power: 'bike', speed: 'virtual' } }));
  assert.equal(virtual.power.est, false);
  assert.equal(virtual.distance.est, true);
  // no zone without FTP or max HR
  const plain = byKey(floatCells({ ...ST, powerZone: null, hrZone: undefined }, ENV));
  assert.equal(plain.power.zone, null);
  assert.equal(plain.heartRate.zone, null);
});

test('cells: paused (clock says Paused, numbers frozen, no zones), stale bike values, "--" for no value', () => {
  const p = floatCells({ ...ST, state: 'paused' }, ENV);
  assert.deepEqual(p.map((x) => x.tone), ['frozen', 'frozen', 'frozen', 'frozen', 'frozen']);
  assert.equal(p[0].label, 'Paused');
  assert.equal(p[0].flag, 'paused');
  assert.ok(p.every((x) => x.zone === null));
  assert.ok(p.slice(1).every((x) => x.flag === null));
  const stale = byKey(floatCells(ST, { ...ENV, stale: true }));
  assert.deepEqual(Object.values(stale).map((x) => [x.key, x.tone]), [['time', 'live'], ['power', 'stale'],
    ['cadence', 'stale'], ['heartRate', 'live'], ['distance', 'live']]);
  const none = byKey(floatCells({ state: 'riding', movingSec: 0 }, { units: 'metric' }));
  assert.equal(none.time.num, '0:00');
  for (const k of ['power', 'cadence', 'heartRate', 'distance']) {
    assert.equal(none[k].num, '--', k);
    assert.equal(none[k].tone, 'missing', k);
  }
  assert.equal(none.power.est, false, 'no sources: no est.');
  // no zone tag on "--" (the HR tile's rule): the zone tracker can hold the last zone for a second after the reading
  const gone = byKey(floatCells({ ...ST, heartRate: null, power3s: null, power: null }, ENV));
  assert.deepEqual([gone.heartRate.num, gone.heartRate.zone, gone.power.num, gone.power.zone], ['--', null, '--', null]);
  assert.deepEqual(byKey(floatCells({ ...ST, heartRate: 0 }, ENV)).heartRate.zone, { kind: 'h', n: 3, text: 'Z3' },
    'a value (even 0) keeps its zone');
  assert.equal(floatFrame({ ...ST, heartRate: null }, ENV).key, floatFrame({ ...ST, heartRate: null, hrZone: null }, ENV).key,
    'a held zone on "--" draws nothing different');
  const empty = floatCells(null);
  assert.equal(empty.length, 5);
  assert.ok(empty.every((x) => typeof x.label === 'string' && x.label && !/undefined|NaN/.test(x.num + x.unit)));
});

test('frame key: changes when something drawn changes, not for numbers the window does not show', () => {
  const a = floatFrame(ST, ENV);
  assert.equal(floatFrame({ ...ST }, { ...ENV }).key, a.key);
  assert.notEqual(floatFrame({ ...ST, movingSec: 1422 }, ENV).key, a.key);
  assert.notEqual(floatFrame({ ...ST, hrZone: 4 }, ENV).key, a.key);
  assert.notEqual(floatFrame({ ...ST, state: 'paused' }, ENV).key, a.key);
  assert.notEqual(floatFrame(ST, { ...ENV, stale: true }).key, a.key);
  assert.notEqual(floatFrame(ST, { ...ENV, units: 'imperial' }).key, a.key);
  assert.equal(floatFrame({ ...ST, kcal: 238, power: 999, speed: 21 }, ENV).key, a.key, 'not drawn: same key');
  assert.equal(a.paused, false);
  assert.equal(floatFrame({ ...ST, state: 'paused' }, ENV).paused, true);
});

// ---- layout, fit, rules -------------------------------------------------------------------------------------------

test('layout: 480 × 270, two big cells over three small ones, 8 px margins and gaps, nothing outside', () => {
  const { pad, gap, cells } = floatGeometry();
  assert.equal(FLOAT_RULES.width / FLOAT_RULES.height, 16 / 9);
  assert.deepEqual([pad, gap], [8, 8]);
  assert.deepEqual(cells.map((c) => c.big), [true, true, false, false, false]);
  assert.deepEqual(cells.slice(0, 2).map((c) => [c.x, c.y, c.w, c.h]), [[8, 8, 246, 138], [262, 8, 210, 138]]);
  for (const c of cells.slice(2)) {
    assert.equal(c.y, 154);
    assert.equal(c.h, 108);
    assert.ok(Math.abs(c.w - 149.333) < 0.01);
  }
  for (const c of cells) {
    assert.ok(c.x >= 8 && c.y >= 8 && c.x + c.w <= 472.001 && c.y + c.h <= 262, JSON.stringify(c));
  }
  assert.ok(Math.abs(cells[4].x + cells[4].w - 472) < 0.001, 'the last small cell ends at the right margin');
  assert.equal(cells[1].x - (cells[0].x + cells[0].w), 8);
  // numbers fit their cell's height (digits ≈ .72 em above the baseline)
  for (const big of [true, false]) {
    const m = cellMetrics(big);
    const h = big ? 138 : 108;
    assert.ok(m.numMax * 0.72 <= h - m.inTop - m.labelPx - 6 - m.inBottom, `${big ? 'big' : 'small'} numerals fit`);
  }
});

test('fitSize: the largest size up to the cap where number and unit fit the width; unit 30 % of the number', () => {
  const measure = (text, px) => text.length * px * 0.55;
  assert.equal(fitSize({ num: '84', maxPx: 88, maxWidth: 125, measure }), 88);       // 2 × 0.55 × 88 = 96.8 fits
  const px = fitSize({ num: '142', maxPx: 88, maxWidth: 125, measure });
  assert.ok(measure('142', px) <= 125 && measure('142', px + 1) > 125, `142 at ${px}`);
  const withUnit = fitSize({ num: '172', unit: 'W', maxPx: 120, maxWidth: 178, measure });
  const total = (n) => measure('172', n) + unitGap(n) + measure('W', unitPx(n));
  assert.ok(total(withUnit) <= 178 && total(withUnit + 1) > 178, `172 W at ${withUnit}`);
  assert.equal(fitSize({ num: '1:02:05:00:00:00', maxPx: 120, maxWidth: 20, measure }), 12, 'never below 12 px');
  assert.equal(unitPx(120), 36);
  assert.equal(unitPx(20), 14);
  assert.equal(unitGap(100), 6);
});

test('redraw rule: forced always; a change at most every 250 ms; anything once a second', () => {
  assert.equal(shouldDraw({ force: true, sinceMs: 0 }), true);
  assert.equal(shouldDraw({ changed: true, sinceMs: 100 }), false);
  assert.equal(shouldDraw({ changed: true, sinceMs: 250 }), true);
  assert.equal(shouldDraw({ changed: false, sinceMs: 999 }), false);
  assert.equal(shouldDraw({ changed: false, sinceMs: 1000 }), true);
  assert.equal(shouldDraw({ changed: false, sinceMs: Infinity }), true, 'the first frame');
  assert.equal(shouldDraw({ changed: false, sinceMs: NaN }), true);
  // notifications (≈ 4 / s) and the timer read the ride at most every 250 ms; samples and state always
  assert.equal(checkDue('data', 100), false);
  assert.equal(checkDue('data', 250), true);
  assert.equal(checkDue('timer', 10), false);
  for (const trigger of ['sample', 'state', 'settings', 'start']) assert.equal(checkDue(trigger, 0), true, trigger);
  assert.deepEqual(['idle', 'finished', null, 'riding', 'paused'].map(floatEnds), [true, true, true, false, false]);
  assert.equal(bikeStale({ state: 'connected', dataAgeSec: 0.4 }), false);
  assert.equal(bikeStale({ state: 'connected', dataAgeSec: 3 }), false);
  assert.equal(bikeStale({ state: 'connected', dataAgeSec: 3.5 }), true);
  assert.equal(bikeStale({ state: 'connected', dataAgeSec: null }), false, 'no data yet is not stale');
  assert.equal(bikeStale({ state: 'reconnecting', dataAgeSec: 0 }), true);
  assert.equal(bikeStale(), true);
});

// ---- palette -------------------------------------------------------------------------------------------------------

test('palette: every token is in the dark :root block of css/app.css (UX §2.1) and is read, trimmed', () => {
  for (const token of Object.values(FLOAT_TOKENS)) assert.ok(DARK.has(token), `${token} in :root`);
  assert.equal(PALETTE.bg, '#0A0C10');
  assert.equal(PALETTE.cell, '#14171E');
  assert.equal(PALETTE.text1, '#F3F5F9');
  assert.equal(PALETTE.p3, '#2FD37A');
  assert.equal(PALETTE.h5, '#FF4A4A');
  assert.match(PALETTE.font, /^Roboto, "Noto Sans"/);
  const p = floatPalette((n) => (n === '--c-bg' ? '  #0A0C10 ' : n === '--c-text-1' ? null : ''));
  assert.equal(p.bg, '#0A0C10');
  assert.equal(p.text1, '');
  assert.equal(p.font, 'sans-serif');
  assert.equal(floatPalette(() => { throw new Error('no'); }).bg, '');
  assert.ok(Object.isFrozen(p));
});

test('rootTokenReader: the first :root rule with --c-bg (the dark tokens, also in the light theme), sheets that throw skipped', () => {
  const rule = (selectorText, props) => ({ selectorText, style: { getPropertyValue: (n) => props[n] ?? '' } });
  const sheets = [
    { get cssRules() { throw new Error('SecurityError: another origin'); } },
    { cssRules: [{ cssRules: [] }, rule(':root', { '--mask-check': 'url(x)' }), rule(':root[data-theme="light"]', { '--c-bg': '#F2F4F7' })] },
    { cssRules: [rule(':root', { '--c-bg': ' #0A0C10', '--c-text-1': '#F3F5F9' })] },
  ];
  const read = rootTokenReader(sheets);
  assert.equal(typeof read, 'function');
  assert.equal(read('--c-bg').trim(), '#0A0C10');
  assert.equal(read('--c-text-1'), '#F3F5F9');
  assert.equal(rootTokenReader([{ cssRules: [rule(':root', { '--x': '1' })] }]), null);
  assert.equal(rootTokenReader(null), null);
  assert.equal(rootTokenReader([{ cssRules: null }]), null);
});

test('rootTokenReader: with the colour-blind zone colours (1.5, UX §7.35) the zone fills come from the dark cb rule', () => {
  const rule = (selectorText, props) => ({ selectorText, style: { getPropertyValue: (n) => props[n] ?? '' } });
  const sheets = [{ cssRules: [
    rule(':root', { '--c-bg': '#0A0C10', '--pz6': '#FF3B5C', '--hz5': '#FF3B5C' }),
    rule('html[data-zones="cb"]', { '--pz6': ' #D6465A', '--hz5': '#D6465A' }),
    rule('html[data-theme="light"][data-zones="cb"]', { '--pz6': '#B0263F' }),
  ] }];
  assert.equal(rootTokenReader(sheets)('--pz6'), '#FF3B5C', 'standard by default');
  assert.equal(rootTokenReader(sheets, { zones: 'standard' })('--pz6'), '#FF3B5C');
  const cb = rootTokenReader(sheets, { zones: 'cb' });
  assert.equal(cb('--pz6'), '#D6465A', 'the dark cb fill, never the light one');
  assert.equal(cb('--hz5'), '#D6465A');
  assert.equal(cb('--c-bg'), '#0A0C10', 'everything else from :root');
  // the real stylesheet has that rule, so the reader finds it in the browser
  assert.match(readFileSync(new URL('../css/app.css', import.meta.url), 'utf8'), /\nhtml\[data-zones="cb"\] \{/);
});

// ---- drawing -------------------------------------------------------------------------------------------------------

/** A canvas 2D context that records what is drawn; text is 0.55 em per character. */
function recordingContext() {
  const g = {
    font: '10px sans-serif', fillStyle: '#000000', textAlign: 'start', textBaseline: 'alphabetic', letterSpacing: '0px',
    texts: [], fills: [], path: null, frame: 0,
    measureText(text) {
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 10);
      return { width: String(text).length * px * 0.55 };
    },
    fillText(text, x, y) {
      this.texts.push({ text: String(text), x, y, font: this.font, fill: this.fillStyle, align: this.textAlign,
        base: this.textBaseline, width: this.measureText(text).width, frame: this.frame });
    },
    fillRect(x, y, w, h) {
      if (x === 0 && y === 0) this.frame += 1;         // each frame starts by painting the page
      this.fills.push({ x, y, w, h, fill: this.fillStyle, kind: 'rect' });
    },
    beginPath() { this.path = null; },
    roundRect(x, y, w, h, r) { this.path = { x, y, w, h, r }; },
    rect(x, y, w, h) { this.path = { x, y, w, h }; },
    fill() { this.fills.push({ ...this.path, fill: this.fillStyle, kind: 'path' }); },
    save() {},
    restore() {},
  };
  return g;
}

const pxOf = (font) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]);

test('drawFloat: page colour, five surface-1 cells, uppercase labels in text-2, numbers in text-1, units, tags', () => {
  const g = recordingContext();
  const frame = floatFrame(ST, ENV);
  const sizes = drawFloat(g, frame, PALETTE);
  assert.deepEqual(g.fills[0], { x: 0, y: 0, w: 480, h: 270, fill: PALETTE.bg, kind: 'rect' });
  const cells = g.fills.filter((f) => f.kind === 'path' && f.fill === PALETTE.cell);
  assert.equal(cells.length, 5);
  const text = (s) => g.texts.find((x) => x.text === s);
  for (const label of ['TIME', 'POWER', 'CADENCE', 'BPM', 'KM']) {
    assert.ok(text(label), label);
    assert.equal(text(label).fill, PALETTE.text2, `${label} in text-2`);
    assert.match(text(label).font, /^700 /);
  }
  for (const num of ['23:41', '172', '84', '142', '11.2']) {
    assert.equal(text(num)?.fill, PALETTE.text1, `${num} in text-1`);
    assert.equal(text(num).base, 'alphabetic');
  }
  assert.equal(text('W').fill, PALETTE.text2);
  assert.match(text('W').font, /^600 /);
  assert.ok(text('W').x > text('172').x + text('172').width, 'the unit after the number');
  // est. on power: est on est-soft; zone tags: on-zone text on the zone fills
  assert.equal(text('est.').fill, PALETTE.est);
  assert.ok(g.fills.some((f) => f.fill === PALETTE.estSoft));
  const zones = g.texts.filter((x) => x.text === 'Z3');
  assert.equal(zones.length, 2);
  assert.ok(zones.every((z) => z.fill === PALETTE.onZone));
  assert.ok(g.fills.some((f) => f.fill === PALETTE.p3) && g.fills.some((f) => f.fill === PALETTE.h3));
  // a row's numbers share one size; the big row is the larger
  assert.equal(pxOf(text('23:41').font), sizes.big);
  assert.equal(pxOf(text('172').font), sizes.big);
  for (const n of ['84', '142', '11.2']) assert.equal(pxOf(text(n).font), sizes.small, n);
  assert.ok(sizes.big > sizes.small && sizes.small >= 40, JSON.stringify(sizes));
  // everything inside its cell
  const geo = floatGeometry();
  for (const x of g.texts.filter((tx) => tx.align === 'left' || tx.align === 'start')) {
    const cell = geo.cells.find((c) => x.x >= c.x && x.x <= c.x + c.w && x.y >= c.y && x.y <= c.y + c.h);
    assert.ok(cell, `${x.text} sits in a cell`);
    assert.ok(x.x + x.width <= cell.x + cell.w + 0.5, `${x.text} ends inside its cell`);
  }
  assert.ok(g.texts.every((x) => !/undefined|NaN|null/.test(x.text)));
  assert.equal(g.letterSpacing, '0px', 'spacing reset after drawing');
});

test('drawFloat: paused (warn "PAUSED" with its mark, frozen text-2), stale (text-3), "--" (text-3), no colours of its own', () => {
  const g = recordingContext();
  drawFloat(g, floatFrame({ ...ST, state: 'paused' }, ENV), PALETTE);
  const paused = g.texts.find((x) => x.text === 'PAUSED');
  assert.equal(paused.fill, PALETTE.warn);
  assert.equal(g.fills.filter((f) => f.kind === 'rect' && f.fill === PALETTE.warn).length, 2, 'two pause bars');
  assert.ok(!g.texts.some((x) => x.text === 'TIME'));
  for (const num of ['23:41', '172', '84', '142', '11.2']) assert.equal(g.texts.find((x) => x.text === num).fill, PALETTE.text2, num);
  assert.ok(!g.texts.some((x) => x.text === 'Z3'), 'no zone tags while paused');
  const s = recordingContext();
  drawFloat(s, floatFrame({ ...ST, heartRate: null }, { ...ENV, stale: true }), PALETTE);
  const fill = (txt) => s.texts.find((x) => x.text === txt)?.fill;
  assert.equal(fill('172'), PALETTE.text3);
  assert.equal(fill('84'), PALETTE.text3);
  assert.equal(fill('--'), PALETTE.text3);
  assert.equal(fill('23:41'), PALETTE.text1);
  assert.equal(s.texts.filter((x) => x.text === 'Z3').length, 1, 'the power zone only: no zone tag on the "--" heart rate');
  // every colour the drawing used came from the palette
  const colours = new Set(Object.values(PALETTE));
  for (const used of [...g.fills, ...g.texts, ...s.fills, ...s.texts].map((x) => x.fill)) assert.ok(colours.has(used), used);
});

test('drawFloat: a long label row shrinks its words before it drops the zone tag; never wider than the cell', () => {
  const g = recordingContext();
  const frame = floatFrame(ST, { ...ENV, hero: 'heartRate' });     // POWER est. Z3 in a small cell
  drawFloat(g, frame, PALETTE);
  const power = g.texts.find((x) => x.text === 'POWER');
  const small = floatGeometry().cells[2];
  assert.ok(power.x >= small.x && power.x < small.x + small.w);
  assert.ok(pxOf(power.font) <= cellMetrics(false).labelPx && pxOf(power.font) >= 11);
  assert.ok(g.texts.some((x) => x.text === 'est.'), 'est. always stays');
  const g2 = recordingContext();
  drawFloat(g2, { cells: [] }, PALETTE);
  assert.equal(g2.fills.length, 1, 'an empty frame paints only the page');
});

// ---- the picture-in-picture wrapper on fake browser globals -------------------------------------------------------

class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.parent = null;
    this.listeners = new Map();
    this.className = '';
  }

  setAttribute(k, v) { this.attrs.set(k, String(v)); }

  getAttribute(k) { return this.attrs.get(k) ?? null; }

  append(...nodes) {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }

  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }

  dispatch(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, target: this }); }

  count(type) { return this.listeners.get(type)?.size ?? 0; }
}

class FakeCanvas extends FakeNode {
  constructor() {
    super('canvas');
    this.width = 300;
    this.height = 150;
    this.g = recordingContext();
    this.tracks = [];
  }

  getContext(kind) { return kind === '2d' ? this.g : null; }

  captureStream(...args) {
    this.captureArgs = args;
    const track = { stopped: false, stop() { this.stopped = true; } };
    this.tracks.push(track);
    return { getTracks: () => [track] };
  }
}

class FakeVideo extends FakeNode {
  constructor(env) {
    super('video');
    this.env = env;
    this.readyState = 0;
    this.pipCalls = 0;
    this.playCalls = 0;
    this.srcObject = null;
  }

  play() {
    this.playCalls += 1;
    if (this.env.hang) return new Promise(() => {});      // a stream that never delivers a frame
    this.readyState = 1;            // the canvas stream's first frame
    return Promise.resolve();
  }

  pause() { this.paused = true; }

  requestPictureInPicture() {
    this.pipCalls += 1;
    this.env.pipAt = this.env.clock;
    const refuse = (message, name) => Promise.reject(Object.assign(new Error(message), { name }));
    if (this.readyState < 1) return refuse('Metadata for the video element are not loaded yet', 'InvalidStateError');
    if (this.env.reject) return refuse('Must be handling a user gesture', 'NotAllowedError');
    this.env.doc.pictureInPictureElement = this;
    return Promise.resolve({ width: 480, height: 270 });
  }
}

function fakeEnv({ pip = true, capture = true, reject = false, hang = false } = {}) {
  const env = { reject, hang, clock: 10_000, intervals: new Map(), timeouts: [], nextId: 1, canvas: null, video: null,
    holder: null, made: [] };
  const sheet = { cssRules: [{ selectorText: ':root', style: { getPropertyValue: (n) => DARK.get(n) ?? '' } }] };
  const doc = {
    pictureInPictureEnabled: pip, pictureInPictureElement: null, exits: 0, body: new FakeNode('body'), styleSheets: [sheet],
    createElement(tag) {
      env.made.push(tag);
      if (tag === 'canvas') return (env.canvas = new FakeCanvas());
      if (tag === 'video') return (env.video = new FakeVideo(env));
      return (env.holder = new FakeNode(tag));
    },
    exitPictureInPicture() {
      this.exits += 1;
      const el = this.pictureInPictureElement;
      this.pictureInPictureElement = null;
      el?.dispatch('leavepictureinpicture');
      return Promise.resolve();
    },
  };
  env.doc = doc;
  env.win = {
    document: doc,
    HTMLVideoElement: { prototype: { requestPictureInPicture() {} } },
    HTMLCanvasElement: { prototype: capture ? { captureStream() {} } : {} },
    performance: { now: () => env.clock },
    setInterval: (fn, ms) => {
      const id = env.nextId++;
      env.intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => { env.intervals.delete(id); },
    setTimeout: (fn, ms) => {       // recorded; a test runs them (play() usually resolves first and clears its own)
      env.timeouts.push({ fn, ms });
      return env.timeouts.length;
    },
    clearTimeout: () => {},
  };
  /** The 1 s timer, when Chrome lets a hidden page have it. */
  env.fireTimer = () => { for (const { fn } of [...env.intervals.values()]) fn(); };
  env.texts = () => env.canvas.g.texts.map((x) => x.text);
  return env;
}

class FakeRecorder extends Emitter {
  constructor() {
    super();
    this.state = 'riding';
    this.st = { ...ST };
    this.statsCalls = 0;
  }

  stats() {
    this.statsCalls += 1;
    return { ...this.st, state: this.state };
  }

  get slots() { return { hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' }; }

  get sources() { return { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' }; }

  setState(state) {
    const prev = this.state;
    this.state = state;
    this.emit('state', { state, prev, reason: null });
  }

  /** One recorded second: the payload's stats are built on first read, as the real recorder does. */
  sample() {
    this.st.movingSec += 1;
    const rec = this;
    let memo = null;
    this.emit('sample', { index: this.st.movingSec, get stats() { return (memo ??= rec.stats()); } });
  }
}

function fakeCtx() {
  const toasts = [];
  const bike = Object.assign(new Emitter(), { state: 'connected' });
  return {
    recorder: new FakeRecorder(), bike, hrm: new Emitter(), events: new Emitter(), settings: { units: 'metric' },
    ui: { toast: (msg, opts) => toasts.push({ msg, kind: opts?.kind ?? 'info' }) }, toasts,
  };
}

const flush = () => new Promise((r) => setImmediate(r));

test('start inside the tap: canvas 480 × 270 → captureStream() → muted video → picture-in-picture, a toast', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  assert.deepEqual(floatSupported(env.win), { ok: true, reason: null });
  const seen = [];
  const off = onFloatChange((on) => seen.push(on));
  const p = startFloating(ctx, { win: env.win });
  assert.equal(floatState().starting, true);
  assert.equal(await p, true);
  assert.equal(isFloating(), true);
  assert.deepEqual(floatState(), { active: true, starting: false, lastStop: floatState().lastStop });
  assert.equal(env.video.pipCalls, 1);
  assert.deepEqual([env.canvas.width, env.canvas.height], [480, 270]);
  assert.deepEqual(env.canvas.captureArgs, [], 'no frame rate: a frame per draw');
  assert.equal(env.video.muted, true);
  assert.equal(env.video.playsInline, true);
  assert.equal(env.video.playCalls, 1);
  assert.ok(env.video.srcObject && typeof env.video.srcObject.getTracks === 'function');
  const holder = env.doc.body.children[0];
  assert.equal(holder.className, 'float-src');
  assert.equal(holder.getAttribute('aria-hidden'), 'true');
  assert.deepEqual(holder.children, [env.canvas, env.video]);
  assert.ok(env.texts().includes('23:41') && env.texts().includes('172'), 'the numbers are on the canvas');
  assert.ok(env.canvas.g.texts.some((x) => x.text === '23:41' && x.fill === DARK.get('--c-text-1')), 'dark tokens');
  assert.deepEqual(ctx.toasts, [{ msg: t('float.on'), kind: 'info' }]);
  assert.deepEqual(seen.slice(-1), [true]);
  // a second tap while it is up starts nothing new
  assert.equal(await startFloating(ctx, { win: env.win }), true);
  assert.equal(env.video.pipCalls, 1);
  assert.equal(stopFloating('menu'), true);
  assert.equal(floatState().lastStop, 'menu');
  assert.deepEqual(seen.slice(-1), [false]);
  off();
});

test('redraws come from samples and notifications — the starved timer is not needed; at most 4 / s, at least 1 / s', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  await startFloating(ctx, { win: env.win });
  const draws = () => env.canvas.g.fills.filter((f) => f.kind === 'rect' && f.w === 480).length;
  const before = draws();
  for (let i = 0; i < 5; i += 1) {         // five recorded seconds, no timer at all (a hidden page)
    env.clock += 1000;
    ctx.recorder.sample();
  }
  assert.equal(draws(), before + 5, 'one frame per sample');
  assert.ok(env.texts().includes('23:46'));
  // notifications: the ride is read at most every 250 ms, and an unchanged frame is not drawn again within a second
  const calls = ctx.recorder.statsCalls;
  const d0 = draws();
  for (let i = 0; i < 10; i += 1) {
    env.clock += 50;
    ctx.bike.emit('data', { cadence: 84 });
  }
  assert.ok(ctx.recorder.statsCalls - calls <= 2, `read ${ctx.recorder.statsCalls - calls} times in 500 ms`);
  assert.equal(draws(), d0, 'nothing changed: no frame');
  ctx.recorder.st.heartRate = 150;
  env.clock += 300;
  ctx.hrm.emit('data', { heartRate: 150 });
  assert.equal(draws(), d0 + 1, 'a strap reading redraws');
  assert.ok(env.texts().includes('150'));
  // nothing changes for a second: the heartbeat (a notification or the timer) redraws anyway
  env.clock += 1000;
  env.fireTimer();
  assert.equal(draws(), d0 + 2, 'at least once a second');
  // the units change at once
  ctx.settings.units = 'imperial';
  ctx.events.emit('settings', {});
  assert.ok(env.texts().includes('MI') && env.texts().includes('7.0'));
  // a stale bike greys power and cadence
  ctx.bike.state = 'reconnecting';
  env.clock += 1000;
  ctx.recorder.sample();
  const last = (txt) => env.canvas.g.texts.filter((x) => x.text === txt).at(-1);
  assert.equal(last('172').fill, DARK.get('--c-text-3'));
  stopFloating('menu');
});

test('pause and resume redraw at once; the end of the ride closes the window and lets go of everything', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  const base = { sample: ctx.recorder.listenerCount('sample'), state: ctx.recorder.listenerCount('state') };
  await startFloating(ctx, { win: env.win });
  const lastFrame = () => env.canvas.g.texts.filter((x) => x.frame === env.canvas.g.frame).map((x) => x.text);
  ctx.recorder.setState('paused');
  assert.ok(lastFrame().includes('PAUSED') && !lastFrame().includes('TIME'), 'paused at once (no 250 ms wait)');
  ctx.recorder.setState('riding');
  assert.ok(lastFrame().includes('TIME') && !lastFrame().includes('PAUSED'), 'riding again at once');
  ctx.recorder.setState('finished');
  assert.equal(isFloating(), false);
  assert.equal(floatState().lastStop, 'ride-end');
  assert.equal(env.doc.exits, 1, 'the window was closed');
  assert.ok(env.canvas.tracks.every((tr) => tr.stopped), 'the stream stopped');
  assert.equal(env.video.srcObject, null);
  assert.deepEqual(env.doc.body.children, [], 'the holder is gone');
  assert.equal(ctx.recorder.listenerCount('sample'), base.sample);
  assert.equal(ctx.recorder.listenerCount('state'), base.state);
  assert.equal(ctx.bike.listenerCount('data'), 0);
  assert.equal(ctx.hrm.listenerCount('data'), 0);
  assert.equal(ctx.events.listenerCount('settings'), 0);
  assert.equal(env.intervals.size, 0, 'no timer left');
  assert.equal(env.video.count('leavepictureinpicture') + env.video.count('pause'), 0);
  assert.deepEqual(ctx.toasts.map((x) => x.msg), [t('float.on')], 'closing is quiet');
  // a discarded ride (idle) ends it too
  const env2 = fakeEnv();
  const ctx2 = fakeCtx();
  await startFloating(ctx2, { win: env2.win });
  ctx2.recorder.setState('idle');
  assert.equal(isFloating(), false);
});

test('the window\'s own close (leavepictureinpicture) stops it; its pause control is undone at most every 2 s', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  await startFloating(ctx, { win: env.win });
  env.video.dispatch('pause');
  assert.equal(env.video.playCalls, 2, 'played on');
  env.clock += 500;
  env.video.dispatch('pause');
  assert.equal(env.video.playCalls, 2, 'not twice within 2 s');
  env.clock += 2000;
  env.video.dispatch('pause');
  assert.equal(env.video.playCalls, 3);
  env.doc.pictureInPictureElement = null;     // the rider closed the small window
  env.video.dispatch('leavepictureinpicture');
  assert.equal(isFloating(), false);
  assert.equal(floatState().lastStop, 'closed');
  assert.equal(env.doc.exits, 0, 'already closed: no second exit');
  assert.deepEqual(env.doc.body.children, []);
});

test('a refused request: error toast, everything undone; unsupported or no ride: nothing is made', async () => {
  const env = fakeEnv({ reject: true });
  const ctx = fakeCtx();
  assert.equal(await startFloating(ctx, { win: env.win }), false);
  assert.equal(isFloating(), false);
  assert.equal(env.video.pipCalls, 1);
  assert.deepEqual(ctx.toasts, [{ msg: t('float.failed'), kind: 'error' }]);
  assert.deepEqual(env.doc.body.children, []);
  assert.ok(env.canvas.tracks.every((tr) => tr.stopped));
  for (const opts of [{ pip: false }, { capture: false }]) {
    const e = fakeEnv(opts);
    const c = fakeCtx();
    assert.equal(await startFloating(c, { win: e.win }), false, JSON.stringify(opts));
    assert.deepEqual(e.made, [], 'nothing made');
    assert.deepEqual(c.toasts, []);
  }
  const e3 = fakeEnv();
  const c3 = fakeCtx();
  c3.recorder.state = 'idle';
  assert.equal(await startFloating(c3, { win: e3.win }), false);
  assert.deepEqual(e3.made, []);
});

test('the start waits 2 s in all for the first frame (play() and the metadata together), then the request says why', async () => {
  const env = fakeEnv({ hang: true });
  const ctx = fakeCtx();
  const p = startFloating(ctx, { win: env.win });
  await flush();
  assert.deepEqual(env.timeouts.map((x) => x.ms), [FLOAT_RULES.firstFrameMs], 'play() may take the whole budget');
  env.clock += 1500;
  env.timeouts[0].fn();
  await flush();
  assert.deepEqual(env.timeouts.map((x) => x.ms), [2000, 500], 'the first frame gets what is left');
  env.clock += 500;
  env.timeouts[1].fn();
  assert.equal(await p, false);
  assert.equal(env.video.pipCalls, 1, 'asked anyway: the browser says why (no metadata)');
  assert.deepEqual(ctx.toasts, [{ msg: t('float.failed'), kind: 'error' }]);
  assert.deepEqual(env.doc.body.children, []);
  assert.ok(env.canvas.tracks.every((tr) => tr.stopped));
  assert.equal(isFloating(), false);
});

test('a second tap while it opens waits for the same start; Stop while it opens calls it off quietly', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  const a = startFloating(ctx, { win: env.win });
  const b = startFloating(ctx, { win: env.win });
  assert.equal(a, b);
  assert.equal(await a, true);
  assert.equal(env.video.pipCalls, 1);
  stopFloating('menu');
  const env2 = fakeEnv();
  const ctx2 = fakeCtx();
  const c = startFloating(ctx2, { win: env2.win });
  assert.equal(stopFloating('menu'), true, 'a start in progress counts');
  assert.equal(await c, false);
  await flush();
  assert.equal(isFloating(), false);
  assert.equal(env2.video?.pipCalls ?? 0, 0, 'called off before the request');
  assert.deepEqual(env2.doc.body.children, []);
  assert.deepEqual(ctx2.toasts, [], 'no error toast for a Stop');
  assert.equal(stopFloating('menu'), false, 'nothing left to stop');
});

/** A light element for dom.h() (the ride menu's row): attributes, children, text, classList and listeners. */
class RowEl {
  constructor(tag, ns = null) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns;
    this.childNodes = [];
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.hidden = false;
    this.disabled = false;
    this.text = null;
    const classes = new Set();
    this.classList = {
      add: (c) => { classes.add(c); },
      remove: (c) => { classes.delete(c); },
      contains: (c) => classes.has(c),
      toggle: (c, on) => {
        const want = on === undefined ? !classes.has(c) : on === true;
        if (want) classes.add(c);
        else classes.delete(c);
        return want;
      },
    };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'class') for (const c of String(v).split(/\s+/).filter(Boolean)) this.classList.add(c);
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  appendChild(n) {
    this.childNodes.push(n);
    return n;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  get textContent() { return this.text ?? this.childNodes.map((c) => c.textContent ?? '').join(''); }

  set textContent(v) {
    this.text = String(v);
    this.childNodes = [];
  }

  /** The handlers of a tap (also on a disabled row, so the row's own guard is what is tested). */
  dispatch(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, target: this }); }
}

const ROW_DOC = {
  createElement: (tag) => new RowEl(tag),
  createElementNS: (ns, tag) => new RowEl(tag, ns),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
};

/** floatingRow() with dom.h() on the light document above (Node has none). */
function makeRow(ctx, opts) {
  const had = Object.hasOwn(globalThis, 'document');
  const prev = globalThis.document;
  globalThis.document = ROW_DOC;
  try {
    return floatingRow(ctx, opts);
  } finally {
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
}

test('the ride menu\'s row: data-chooser (full screen at the next tap leaves its tap alone), its states, the tap', async () => {
  const env = fakeEnv();
  const ctx = fakeCtx();
  const closed = [];
  const { row, dispose } = makeRow(ctx, { close: (reason) => closed.push(reason), win: env.win });
  // The ride screen's full screen at the next tap (UX §7.11) skips [data-chooser] taps: its requestFullscreen() would
  // use up the tap's user activation and requestPictureInPicture() would be refused (seen in Chrome with Full screen on
  // and the page not in full screen: NotAllowedError, "The floating window didn't open").
  assert.equal(row.getAttribute('data-chooser'), 'true');
  assert.deepEqual([row.tagName, row.getAttribute('type'), row.getAttribute('class')], ['BUTTON', 'button', 'list-row']);
  const live = read('js/ui/views/ride-live.js');
  const fsBlock = live.slice(live.indexOf('// ---- full screen at the next tap'), live.indexOf('// ---- hidden page'));
  const skip = fsBlock.indexOf("closest?.('[data-chooser]')) return;");
  assert.ok(skip > 0 && skip < fsBlock.indexOf('req.call('), 'ride-live.js asks for full screen only after the data-chooser check');
  const [icon, main] = row.childNodes;
  const [title, sub] = main.childNodes;
  assert.equal(icon.childNodes[0].getAttribute('href'), '#i-external');
  const look = () => ({ title: title.textContent, sub: sub.hidden ? null : sub.textContent, disabled: row.disabled,
    na: row.classList.contains('list-row--na') });
  assert.deepEqual(look(), { title: t('float.menu'), sub: t('float.sub'), disabled: false, na: false });
  // the tap: the menu closes first, then the window starts inside the same tap (play() before the handler returns)
  row.dispatch('click');
  assert.deepEqual(closed, ['floating']);
  assert.equal(env.video?.playCalls, 1, 'started inside the tap');
  assert.deepEqual(look(), { title: t('float.stop'), sub: null, disabled: false, na: false }, 'opening: Stop');
  await flush();
  assert.equal(isFloating(), true);
  assert.equal(env.video.pipCalls, 1);
  assert.deepEqual(look(), { title: t('float.stop'), sub: null, disabled: false, na: false });
  // a tap on Stop closes the menu and the window
  row.dispatch('click');
  assert.deepEqual(closed, ['floating', 'floating']);
  assert.equal(isFloating(), false);
  assert.equal(floatState().lastStop, 'menu');
  assert.deepEqual(look(), { title: t('float.menu'), sub: t('float.sub'), disabled: false, na: false });
  dispose();
  // unsupported: disabled with the reason, and a tap does nothing at all
  for (const opts of [{ pip: false }, { capture: false }]) {
    const e2 = fakeEnv(opts);
    const shut = [];
    const r2 = makeRow(fakeCtx(), { close: (reason) => shut.push(reason), win: e2.win });
    const [, m2] = r2.row.childNodes;
    const [t2, s2] = m2.childNodes;
    assert.deepEqual({ title: t2.textContent, sub: s2.hidden ? null : s2.textContent, disabled: r2.row.disabled,
      na: r2.row.classList.contains('list-row--na') }, { title: t('float.menu'), sub: t('float.na'), disabled: true, na: true },
    JSON.stringify(opts));
    r2.row.dispatch('click');
    assert.deepEqual(shut, [], 'the menu stays');
    assert.deepEqual(e2.made, [], 'nothing made');
    r2.dispose();
  }
  assert.equal(isFloating(), false);
});

// ---- copy, spec and wiring ---------------------------------------------------------------------------------------

test('copy: the row, its line, Stop, the reason and the two toasts (UX §9.3 word for word; §0.1 tone)', () => {
  const copy = {
    'float.menu': 'Floating numbers (experimental)',
    'float.sub': 'Your numbers in a small window over a video',
    'float.stop': 'Stop floating numbers',
    'float.na': "This browser can't show a floating window.",
    'float.on': 'Floating numbers on. Switch to your video — they stay on top.',
    'float.failed': "The floating window didn't open. Try again — your ride is safe.",
  };
  for (const [k, v] of Object.entries(copy)) assert.equal(STRINGS[k], v, k);
  const s93 = UX.slice(UX.indexOf('\n### 9.3 Live ride'), UX.indexOf('\n### 9.4 '));
  assert.ok(s93.includes(`| \`float.menu\` | ${copy['float.menu']} |`));
  assert.ok(s93.includes(`| \`float.sub\` / \`float.stop\` / \`float.na\` | ${copy['float.sub']} / ${copy['float.stop']} / ${copy['float.na']} |`));
  assert.ok(s93.includes(`| \`float.on\` / \`float.failed\` | ${copy['float.on']} / ${copy['float.failed']} |`));
  assert.ok(!Object.values(copy).some((v) => /!/.test(v)), 'no "!" (§0.1)');
  // every key the two modules use exists
  for (const f of ['js/ui/floating.js', 'js/ui/floating-pip.js']) {
    const src = read(f);
    for (const m of src.matchAll(/\bt\(\s*'([A-Za-z0-9_.-]+)'/g)) assert.equal(typeof STRINGS[m[1]], 'string', `${f}: ${m[1]}`);
    for (const m of src.matchAll(/'((?:float|hero|tile|unit)\.[A-Za-z0-9.]+)'/g)) assert.equal(typeof STRINGS[m[1]], 'string', `${f}: ${m[1]}`);
    assert.doesNotMatch(src.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, ''), /#[0-9A-Fa-f]{3,8}\b|rgba?\(/, `${f}: no colour of its own`);
  }
});

test('spec and wiring: UX §7.33 and §5.2.9, D29, the ride menu, the lock-loss hook, PRECACHE, the CSS block', () => {
  assert.ok(UX.includes('\n### 7.33 Floating numbers (experimental)'));
  const s529 = UX.slice(UX.indexOf('\n#### 5.2.9 Ride sheets'), UX.indexOf('\n### 5.3 '));
  assert.match(s529, /"Floating numbers\s+\(experimental\)"/);
  assert.match(s529, /`float\.stop`/);
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*D29 Floating numbers \(1\.5, experimental\)\.\*\*/);
  const live = read('js/ui/live-sheets.js');
  assert.match(live, /import \{ floatingRow \} from '\.\/floating-pip\.js';/);
  assert.match(live, /full\?\.row, floating\.row, diag,/);
  assert.match(live, /offs\.push\(floating\.dispose\)/);
  const app = read('js/app.js');
  const lost = app.slice(app.indexOf('async function onLockLost'), app.indexOf('function renderWindowState'));
  assert.match(lost, /stopFloating\('lock'\)/);
  const sw = read('sw.js');
  for (const f of ['./js/ui/floating.js', './js/ui/floating-pip.js']) assert.ok(sw.includes(`'${f}'`), f);
  assert.match(CSS, /\n\.float-src \{ position: fixed;[^}]*opacity: 0;[^}]*pointer-events: none; \}/);
  assert.match(CSS, /\.list-row\.list-row--na:disabled \{ opacity: 1; \}/);
  assert.match(CSS, /\.list-row--na:disabled :is\(\.list-row__ic, \.list-row__title\) \{ opacity: \.45; \}/);
});
