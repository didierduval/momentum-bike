// Unit tests for "Customise ride screen" (ARCHITECTURE §10 D14, UX §5.2.3, §5.7.1, CONTRACT_CHANGES §1.2, §5.2):
// settings.display.layout validation, patching and the backup round trip; assignSlots with layouts (chosen metrics,
// unavailable ones falling back, never a repeat, a null layout = the 1.0.0 result); the editor's swap and picker
// helpers; "Make this the big number"; the new heroes and tiles; the landscape cells. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, OPTIONS, mergeSettings, patchSettings, validateLayout } from '../js/core/settings.js';
import {
  HERO_METRICS, SLOT_KEYS, TILE_METRICS, TILE_SLOTS, assignSlots, slotAllows, slotAvailability, slotMetricFor,
  statKey, swapLayout,
} from '../js/ride/slots.js';
import { resolveSources } from '../js/ride/sources.js';
import { buildBackup, toBackupText } from '../js/data/export.js';
import { parseBackup } from '../js/data/db.js';
import { LAYOUT_ICONS, layoutAfterPick, layoutBike, layoutOptions, layoutShown, restoredSettings } from '../js/ui/views/settings.js';
import { heroValue, landscapeCells, tileValue } from '../js/ui/views/ride-live.js';
import { makeBigPatch, metricDisplay, primaryForMetric } from '../js/ui/live-sheets.js';
import { STRINGS, t } from '../js/ui/strings.js';

const NOW_YEAR = 2026;
const merge = (saved) => mergeSettings(saved, { nowYear: NOW_YEAR });
const settings = (patch = {}) => patchSettings(merge({}), patch, { nowYear: NOW_YEAR });

const TEB6 = Object.freeze({
  power: false, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
});
const TEB6_RIDE = Object.freeze({ sources: { power: 'estimate', speed: 'bike' }, capabilities: TEB6 });
/** The owner's screen: heart rate big, distance and time medium, speed, cadence and kcal small. */
const OWNER = Object.freeze({ hero: 'heartRate', b1: 'distance', b2: 'time', s1: 'speed', s2: 'cadence', s3: 'kcal' });
const AUTO_TEB6 = Object.freeze({ hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' });

/** The 1.0.0 assignSlots, verbatim: a null layout must give exactly this. */
function slots100({ sources = {}, capabilities = {}, primary = 'power' } = {}) {
  const has = {
    power: (sources?.power ?? null) !== null, avgPower: (sources?.power ?? null) !== null,
    cadence: capabilities?.cadence === true, speed: (sources?.speed ?? null) !== null,
    heartRate: true, level: true, distance: true, kcal: true,
  };
  const wanted = { power: 'power', cadence: 'cadence', hr: 'heartRate', heartRate: 'heartRate', speed: 'speed' }[primary];
  const hero = wanted && has[wanted] ? wanted : ['power', 'cadence', 'heartRate', 'speed'].find((k) => has[k]);
  const [b1 = null, b2 = null] = ['cadence', 'level', 'speed', 'avgPower'].filter((k) => k !== hero && has[k]);
  let s1 = 'heartRate';
  if (hero === 'heartRate') {
    s1 = ['speed', 'avgPower'].find((k) => has[k] && ![b1, b2].includes(k)) ?? (has.speed ? 'speed' : 'avgPower');
  }
  return { hero, b1, b2, s1, s2: 'distance', s3: 'kcal' };
}

/** Every source / capability combination a ride can have (power, speed source, cadence capability). */
function* rides() {
  for (const power of ['estimate', 'bike', null]) {
    for (const speed of ['bike', 'cadence', 'virtual', null]) {
      for (const cadence of [true, false]) yield { sources: { power, speed }, capabilities: { cadence, speed: speed === 'bike' } };
    }
  }
}

const values = (s) => SLOT_KEYS.map((k) => s[k]).filter((v) => v !== null);
const noRepeat = (s, where) => assert.equal(new Set(values(s)).size, values(s).length, `${where}: ${JSON.stringify(s)}`);

// ---- settings.display.layout ----------------------------------------------------------------------------------

test('display.layout defaults to automatic (null) for new and existing riders; primary takes time and distance', () => {
  assert.equal(DEFAULT_SETTINGS.display.layout, null);
  assert.equal(merge({}).display.layout, null);
  assert.equal(merge({ version: 2, display: { keepAwake: true, primary: 'hr', numberSize: 'l' } }).display.layout, null,
    'a 1.0.0 settings object has no layout: the screen stays automatic');
  assert.equal(merge({ version: 1, display: { primary: 'cadence' } }).display.layout, null);
  for (const p of ['power', 'cadence', 'hr', 'speed', 'time', 'distance']) assert.equal(merge({ display: { primary: p } }).display.primary, p);
  for (const p of ['movingTime', 'heartRate', 'level', 'kcal', 7, null]) assert.equal(merge({ display: { primary: p } }).display.primary, 'power');
  assert.deepEqual(OPTIONS.layoutHero, ['heartRate', 'time', 'distance', 'speed', 'cadence', 'power']);
  assert.deepEqual([...OPTIONS.layoutTile].sort(), ['avgHeartRate', 'avgPower', 'avgSpeed', 'cadence', 'distance',
    'heartRate', 'kcal', 'level', 'power', 'speed', 'time']);
});

test('validateLayout: allowed metrics per slot, unknown or disallowed → null for that slot, repeats dropped', () => {
  assert.deepEqual(validateLayout(OWNER), OWNER);
  assert.deepEqual(validateLayout({ hero: 'heartRate' }), { hero: 'heartRate', b1: null, b2: null, s1: null, s2: null, s3: null });
  // the hero holds heart rate, time, distance, speed, cadence or power only
  for (const m of ['kcal', 'level', 'avgPower', 'avgSpeed', 'avgHeartRate']) {
    assert.deepEqual(validateLayout({ hero: m, b1: 'cadence' }), { hero: null, b1: 'cadence', b2: null, s1: null, s2: null, s3: null }, m);
  }
  for (const m of HERO_METRICS) assert.equal(validateLayout({ hero: m }).hero, m);
  for (const m of TILE_METRICS) for (const slot of TILE_SLOTS) assert.equal(validateLayout({ [slot]: m })[slot], m, `${slot} ${m}`);
  // unknown values, other types and explanation keys are not slot metrics
  const odd = validateLayout({ hero: 'watts', b1: 'movingTime', b2: 'avgHr', s1: 42, s2: { m: 'kcal' }, s3: 'kcal' });
  assert.deepEqual(odd, { hero: null, b1: null, b2: null, s1: null, s2: null, s3: 'kcal' });
  // a metric twice: the earlier slot keeps it (hero, b1, b2, s1, s2, s3 order)
  assert.deepEqual(validateLayout({ hero: 'heartRate', b1: 'heartRate', b2: 'time', s1: 'time', s2: 'kcal', s3: 'kcal' }),
    { hero: 'heartRate', b1: null, b2: 'time', s1: null, s2: 'kcal', s3: null });
  // nothing chosen, or not a plain object → automatic
  for (const v of [null, undefined, {}, { hero: null, b1: null }, { hero: 'bogus' }, 'custom', [OWNER.hero], 3, new Map()]) {
    assert.equal(validateLayout(v), null, JSON.stringify(v));
  }
  const trap = new Proxy({}, { get() { throw new Error('trap'); } });
  assert.equal(validateLayout(trap), null);
  assert.deepEqual(validateLayout({ ...OWNER, extra: 'x' }), OWNER, 'extra keys are dropped');
});

test('mergeSettings validates display.layout; patchSettings replaces it whole (never key by key)', () => {
  assert.deepEqual(merge({ display: { layout: OWNER } }).display.layout, OWNER);
  assert.deepEqual(merge({ display: { layout: { ...OWNER, b1: 'kcal' } } }).display.layout,
    { ...OWNER, b1: 'kcal', s3: null }, 'kcal twice: the later slot (s3) turns automatic');
  assert.equal(merge({ display: { layout: { hero: 'avgPower' } } }).display.layout, null);
  const custom = settings({ display: { layout: OWNER } });
  assert.deepEqual(custom.display.layout, OWNER);
  assert.equal(custom.display.primary, 'power', 'the rest of display is untouched');
  const partial = patchSettings(custom, { display: { layout: { hero: 'time' } } }, { nowYear: NOW_YEAR });
  assert.deepEqual(partial.display.layout, { hero: 'time', b1: null, b2: null, s1: null, s2: null, s3: null },
    'no key of the old layout survives');
  const reset = patchSettings(custom, { display: { layout: null } }, { nowYear: NOW_YEAR });
  assert.equal(reset.display.layout, null);
  assert.equal(patchSettings(custom, { display: { numberSize: 'l' } }).display.layout.hero, 'heartRate',
    'other display patches keep the layout');
  const input = { display: { layout: { ...OWNER } } };
  const out = patchSettings(merge({}), input);
  out.display.layout.hero = 'power';
  assert.equal(input.display.layout.hero, 'heartRate', 'the patch is copied, not shared');
});

test('backups carry the layout: build → text → parse → restore', () => {
  const mine = settings({ display: { layout: OWNER, primary: 'distance' }, profile: { name: 'Sam' } });
  const text = toBackupText(buildBackup({ settings: mine, rides: [], exportedAt: 1_764_000_000_000 }));
  const back = parseBackup(text);
  assert.deepEqual(back.settings.display.layout, OWNER);
  const phone = settings({ bike: { lastId: 'dev', lastName: 'Toputure TEB6' } });
  const restored = restoredSettings(phone, back.settings);
  assert.deepEqual(restored.display.layout, OWNER);
  assert.equal(restored.display.primary, 'distance');
  const applied = patchSettings(phone, restored, { nowYear: NOW_YEAR });
  assert.deepEqual(applied.display.layout, OWNER);
  assert.equal(applied.bike.lastName, 'Toputure TEB6');
  // restoring an automatic backup over a custom phone brings automatic back
  const autoBackup = parseBackup(toBackupText(buildBackup({ settings: settings(), rides: [] })));
  assert.equal(patchSettings(mine, restoredSettings(mine, autoBackup.settings)).display.layout, null);
});

// ---- assignSlots ------------------------------------------------------------------------------------------------

test('assignSlots without a layout is exactly the 1.0.0 result for every source, capability and primary', () => {
  let n = 0;
  for (const ride of rides()) {
    for (const primary of ['power', 'cadence', 'hr', 'speed', 'heartRate', undefined, 'bogus']) {
      const expected = slots100({ ...ride, primary });
      for (const layout of [undefined, null, {}, { hero: null }, 'custom', { hero: 'kcal' }]) {
        assert.deepEqual(assignSlots({ ...ride, primary, layout }), expected, JSON.stringify({ ...ride, primary, layout }));
        n += 1;
      }
    }
  }
  assert.equal(n, 24 * 7 * 6);
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, primary: 'power' }), AUTO_TEB6);
});

test('automatic with the new big numbers: time and distance heroes (distance never twice)', () => {
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, primary: 'time' }),
    { hero: 'time', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' });
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, primary: 'distance' }),
    { hero: 'distance', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'speed', s3: 'kcal' });
  // no cadence: speed is on a big tile, so s2 takes avg power, then the time
  assert.deepEqual(assignSlots({ sources: { power: 'bike', speed: 'bike' }, capabilities: {}, primary: 'distance' }),
    { hero: 'distance', b1: 'level', b2: 'speed', s1: 'heartRate', s2: 'avgPower', s3: 'kcal' });
  assert.deepEqual(assignSlots({ sources: {}, capabilities: {}, primary: 'distance' }),
    { hero: 'distance', b1: 'level', b2: null, s1: 'heartRate', s2: 'time', s3: 'kcal' });
  for (const ride of rides()) {
    for (const primary of ['time', 'distance']) {
      const s = assignSlots({ ...ride, primary });
      assert.equal(s.hero, primary);
      noRepeat(s, primary);
    }
  }
});

test('a custom layout: the owner\'s screen on the TEB6 (and in the demo) is exactly what was chosen', () => {
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, primary: 'power', layout: OWNER }), OWNER);
  const sim = resolveSources(settings(), { ...TEB6, power: true }, { nowYear: NOW_YEAR });
  assert.deepEqual(assignSlots({ sources: sim, capabilities: TEB6, layout: OWNER }), OWNER);
  const all = { hero: 'power', b1: 'avgPower', b2: 'avgSpeed', s1: 'avgHeartRate', s2: 'level', s3: 'time' };
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout: all }), all);
});

test('a custom layout: partly chosen — the other slots keep the automatic arrangement around that hero', () => {
  // only the hero chosen: like Big number = heart rate
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout: { hero: 'heartRate' } }), assignSlots({ ...TEB6_RIDE, primary: 'hr' }));
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout: { hero: 'distance' } }),
    { hero: 'distance', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'speed', s3: 'kcal' });
  // a chosen tile pushes its automatic metric into the slot it emptied (kcal ↔ cadence)
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout: { b1: 'kcal' } }),
    { hero: 'power', b1: 'kcal', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'cadence' });
  // the primary metric chosen for a tile: the automatic hero skips it
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, primary: 'power', layout: { b1: 'power' } }),
    { hero: 'cadence', b1: 'power', b2: 'speed', s1: 'heartRate', s2: 'distance', s3: 'kcal' });
  // medium tiles distance and time, the rest automatic → the owner's screen
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout: { hero: 'heartRate', b1: 'distance', b2: 'time' } }),
    { hero: 'heartRate', b1: 'distance', b2: 'time', s1: 'speed', s2: 'cadence', s3: 'kcal' });
});

test('a custom layout: metrics this ride cannot show fall back, never twice, never an empty slot', () => {
  const bare = { sources: { power: null, speed: null }, capabilities: { cadence: false } };
  const wish = { hero: 'power', b1: 'cadence', b2: 'speed', s1: 'avgPower', s2: 'avgSpeed', s3: 'time' };
  // hero: power → cadence → heart rate; b1 level and s2 distance from the automatic arrangement; kcal, pushed out of
  // s3 by the time, takes the first open slot; nothing automatic is left for s1, so the first metric not shown yet
  const s = assignSlots({ ...bare, layout: wish });
  assert.deepEqual(s, { hero: 'heartRate', b1: 'level', b2: 'kcal', s1: 'avgHeartRate', s2: 'distance', s3: 'time' });
  // power on a bike that cannot estimate it: the hero falls back to the automatic rule
  const noPower = { sources: { power: null, speed: 'cadence' }, capabilities: { cadence: true } };
  assert.deepEqual(assignSlots({ ...noPower, layout: { ...OWNER, hero: 'power', s1: 'avgPower' } }),
    { hero: 'heartRate', b1: 'distance', b2: 'time', s1: 'speed', s2: 'cadence', s3: 'kcal' });
  // every hero-able metric already on a tile: the first chosen tile a hero may show moves up
  const full = assignSlots({ ...bare, layout: { b1: 'heartRate', b2: 'time', s1: 'distance', s2: 'kcal', s3: 'level' } });
  assert.equal(full.hero, 'heartRate');
  noRepeat(full, 'full');
  assert.ok(values(full).length === 6);
});

test('a custom layout: for every bike and every single choice the screen is complete, available and never repeats', () => {
  let n = 0;
  for (const ride of rides()) {
    const has = slotAvailability(ride.sources, ride.capabilities);
    const layouts = [OWNER, { hero: 'time', b1: 'avgHeartRate', b2: 'level', s1: 'avgSpeed', s2: 'power', s3: 'cadence' }];
    for (const slot of SLOT_KEYS) {
      for (const m of slot === 'hero' ? HERO_METRICS : TILE_METRICS) layouts.push({ [slot]: m });
    }
    for (const layout of layouts) {
      for (const primary of ['power', 'hr', 'distance']) {
        const s = assignSlots({ ...ride, primary, layout });
        const where = JSON.stringify({ ...ride, primary, layout });
        assert.ok(HERO_METRICS.includes(s.hero) && has[s.hero], `${where}: hero ${s.hero}`);
        for (const slot of TILE_SLOTS) assert.ok(TILE_METRICS.includes(s[slot]) && has[s[slot]], `${where}: ${slot} ${s[slot]}`);
        noRepeat(s, where);
        for (const slot of SLOT_KEYS) {
          if (layout[slot] && has[layout[slot]]) assert.equal(s[slot], layout[slot], `${where}: the choice for ${slot} stays`);
        }
        n += 1;
      }
    }
  }
  assert.equal(n, 24 * (2 + 6 + 5 * 11) * 3);
});

test('assignSlots never throws on garbage', () => {
  for (const layout of [42, 'x', [], () => {}, { hero: {} }, new Proxy({}, { get() { throw new Error('x'); } })]) {
    assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout }), AUTO_TEB6);
  }
  assert.doesNotThrow(() => assignSlots({ sources: null, capabilities: 'x', primary: 3, layout: OWNER }));
});

// ---- the editor: swap, picker, bike -------------------------------------------------------------------------------

test('swapLayout: picking a metric another slot shows swaps the two; a tile metric never moves into the hero', () => {
  assert.deepEqual(swapLayout(AUTO_TEB6, 'hero', 'heartRate'), { ...AUTO_TEB6, hero: 'heartRate', s1: 'power' });
  assert.deepEqual(swapLayout(AUTO_TEB6, 's2', 'cadence'), { ...AUTO_TEB6, b1: 'distance', s2: 'cadence' });
  assert.deepEqual(swapLayout(AUTO_TEB6, 'b1', 'time'), { ...AUTO_TEB6, b1: 'time' }, 'a metric not shown: replaces');
  // s1 picks the hero's power while showing heart rate: heart rate may be the hero → swap
  assert.deepEqual(swapLayout(AUTO_TEB6, 's1', 'power'), { ...AUTO_TEB6, hero: 'heartRate', s1: 'power' });
  // s3 picks the hero's power while showing kcal: kcal cannot be the hero → the hero turns automatic
  assert.deepEqual(swapLayout(AUTO_TEB6, 's3', 'power'), { ...AUTO_TEB6, hero: null, s3: 'power' });
  // the same metric again, or one the slot may not hold: unchanged copy
  assert.deepEqual(swapLayout(AUTO_TEB6, 'b2', 'level'), AUTO_TEB6);
  assert.deepEqual(swapLayout(AUTO_TEB6, 'hero', 'kcal'), AUTO_TEB6);
  assert.deepEqual(swapLayout(AUTO_TEB6, 'b7', 'kcal'), AUTO_TEB6);
  const input = { ...OWNER };
  const out = swapLayout(input, 'hero', 'time');
  assert.deepEqual(input, OWNER, 'the input is not changed');
  assert.deepEqual(out, { ...OWNER, hero: 'time', b2: 'heartRate' });
  assert.deepEqual(swapLayout(null, 'hero', 'time'), { hero: 'time', b1: null, b2: null, s1: null, s2: null, s3: null });
  // every swap of a valid layout is valid again (validateLayout keeps it)
  for (const slot of SLOT_KEYS) {
    for (const m of slot === 'hero' ? HERO_METRICS : TILE_METRICS) {
      const next = swapLayout(OWNER, slot, m);
      assert.deepEqual(validateLayout(next), next, `${slot} ← ${m}`);
      assert.equal(next[slot], m);
    }
  }
});

test('slot rules and keys: slotAllows, statKey / slotMetricFor', () => {
  assert.equal(slotAllows('hero', 'time'), true);
  assert.equal(slotAllows('hero', 'kcal'), false);
  assert.equal(slotAllows('s3', 'avgHeartRate'), true);
  assert.equal(slotAllows('s3', null), false);
  assert.equal(slotAllows('x', 'kcal'), false);
  assert.equal(statKey('time'), 'movingTime');
  assert.equal(statKey('avgHeartRate'), 'avgHr');
  assert.equal(statKey('heartRate'), 'heartRate');
  assert.equal(statKey(null), null);
  assert.equal(slotMetricFor('movingTime'), 'time');
  assert.equal(slotMetricFor('avgHr'), 'avgHeartRate');
  assert.equal(slotMetricFor('distance'), 'distance');
  assert.equal(slotMetricFor('np'), null);
  for (const m of TILE_METRICS) {
    assert.equal(slotMetricFor(statKey(m)), m);
    assert.equal(typeof STRINGS[`explain.${statKey(m)}.title`] === 'string' || statKey(m) === 'avgHr', true, m);
    assert.equal(typeof STRINGS[`label.${statKey(m)}`], 'string', `label.${statKey(m)}`);
  }
});

test('layoutBike: the bike the editor previews (unknown until a bike reports capabilities: everything available)', () => {
  const unknown = layoutBike(settings(), null);
  assert.equal(unknown.known, false);
  assert.ok(Object.values(unknown.has).every(Boolean));
  assert.equal(layoutBike(settings(), { power: false, cadence: false, speed: false }).known, false);
  const teb6 = layoutBike(settings(), TEB6);
  assert.equal(teb6.known, true);
  assert.deepEqual(teb6.sources.power, 'estimate');
  assert.ok(Object.values(teb6.has).every(Boolean));
  const speedOnly = layoutBike(settings(), { speed: true, heartRate: true });
  assert.deepEqual([speedOnly.has.power, speedOnly.has.avgPower, speedOnly.has.cadence, speedOnly.has.speed],
    [false, false, false, true]);
  assert.deepEqual(layoutShown(settings(), teb6), AUTO_TEB6);
  assert.deepEqual(layoutShown(settings({ display: { layout: OWNER } }), teb6), OWNER);
});

test('layoutOptions: allowed metrics in order, the shown one checked, unavailable ones disabled with a reason, swaps named', () => {
  const has = layoutBike(settings(), { speed: true, heartRate: true }).has;   // no power, no cadence
  const shown = assignSlots({ sources: { power: null, speed: 'bike' }, capabilities: {}, layout: OWNER });
  assert.deepEqual(shown, { hero: 'heartRate', b1: 'distance', b2: 'time', s1: 'speed', s2: 'level', s3: 'kcal' });
  const hero = layoutOptions('hero', shown, has);
  assert.deepEqual(hero.map((o) => o.metric), HERO_METRICS);
  assert.deepEqual(hero.filter((o) => o.checked).map((o) => o.metric), ['heartRate']);
  assert.deepEqual(hero.filter((o) => o.disabled).map((o) => [o.metric, o.why]),
    [['cadence', 'layout.why.cadence'], ['power', 'layout.why.power']]);
  const time = hero.find((o) => o.metric === 'time');
  assert.deepEqual([time.swap, time.from], ['b2', null], 'time ↔ heart rate between the hero and medium tile 2');
  const s3 = layoutOptions('s3', shown, has);
  assert.deepEqual(s3.map((o) => o.metric), ['none', ...TILE_METRICS], '3.15 (D58): Nothing first, then the metrics');
  assert.deepEqual(s3[0], { metric: 'none', checked: false, disabled: false, why: null, swap: null, from: null });
  const hr = s3.find((o) => o.metric === 'heartRate');
  assert.deepEqual([hr.swap, hr.from], [null, 'hero'], 'kcal cannot be the big number: the hero turns automatic');
  assert.deepEqual(s3.find((o) => o.metric === 'level').swap, 's2');
  assert.deepEqual(s3.find((o) => o.metric === 'avgSpeed'), { metric: 'avgSpeed', checked: false, disabled: false,
    why: null, swap: null, from: null });
  assert.deepEqual(s3.filter((o) => o.disabled).map((o) => o.why), ['layout.why.cadence', 'layout.why.power',
    'layout.why.power']);
  for (const o of s3.slice(1)) assert.equal(typeof STRINGS[`layout.metric.${o.metric}`], 'string', o.metric);
  for (const key of ['layout.why.power', 'layout.why.speed', 'layout.why.cadence']) assert.ok(t(key).length < 45, key);
  for (const m of TILE_METRICS) assert.equal(typeof LAYOUT_ICONS[m], 'string', m);
});

test('layoutAfterPick: the first pick turns the automatic screen into a custom one with only that change', () => {
  const shown = layoutShown(settings(), layoutBike(settings(), TEB6));
  assert.deepEqual(layoutAfterPick(shown, 'hero', 'heartRate'), { ...AUTO_TEB6, hero: 'heartRate', s1: 'power' });
  // the owner's screen in five picks from automatic (hero, b1, b2, s1, s2; s3 stays kcal)
  let layout = shown;
  for (const [slot, m] of [['hero', 'heartRate'], ['b1', 'distance'], ['b2', 'time'], ['s1', 'speed'], ['s2', 'cadence']]) {
    layout = layoutAfterPick(assignSlots({ ...TEB6_RIDE, layout }), slot, m);
  }
  assert.deepEqual(layout, OWNER);
  assert.deepEqual(assignSlots({ ...TEB6_RIDE, layout }), OWNER);
});

// ---- "Make this the big number" ---------------------------------------------------------------------------------

test('makeBigPatch: time and distance too; display.primary when automatic, a swap into the hero when custom', () => {
  assert.equal(primaryForMetric('movingTime'), 'time');
  assert.equal(primaryForMetric('distance'), 'distance');
  assert.equal(primaryForMetric('avgHr'), null);
  const auto = { primary: 'power', layout: null };
  assert.deepEqual(makeBigPatch('movingTime', auto), { display: { primary: 'time' } });
  assert.deepEqual(makeBigPatch('distance', auto), { display: { primary: 'distance' } });
  assert.deepEqual(makeBigPatch('heartRate', auto), { display: { primary: 'hr' } });
  assert.equal(makeBigPatch('power', auto), null, 'already the big number');
  assert.equal(makeBigPatch('kcal', auto), null);
  assert.equal(makeBigPatch('elapsed', auto), null);
  const custom = { primary: 'power', layout: OWNER };
  assert.deepEqual(makeBigPatch('distance', custom), { display: { layout: { ...OWNER, hero: 'distance', b1: 'heartRate' } } });
  assert.deepEqual(makeBigPatch('movingTime', custom), { display: { layout: { ...OWNER, hero: 'time', b2: 'heartRate' } } });
  assert.deepEqual(makeBigPatch('power', custom), { display: { layout: { ...OWNER, hero: 'power' } } });
  assert.equal(makeBigPatch('heartRate', custom), null);
  // the patch is valid settings
  const next = patchSettings(settings({ display: { layout: OWNER } }), makeBigPatch('distance', custom));
  assert.deepEqual(next.display.layout, { ...OWNER, hero: 'distance', b1: 'heartRate' });
  assert.equal(next.display.primary, 'power');
});

// ---- the live view: new heroes and tiles, landscape cells ----------------------------------------------------------

const ST = Object.freeze({ movingSec: 1421, distanceM: 11234, speed: 24.04, avgSpeed: 21.37, heartRate: 142, avgHr: 131.6,
  cadence: 84.4, power: 170, power3s: 172.4, powerZone: 3, hrZone: 3, kcal: 238.4, avgPower: 168.2, level: 8, levels: 16 });

test('heroValue: time like the header clock, distance like the distance tile in the rider\'s units', () => {
  assert.deepEqual(heroValue('time', ST), { num: '23:41', unit: '', raw: 1421, zone: null });
  assert.equal(heroValue('time', { movingSec: 3735 }).num, '1:02:15');
  assert.equal(heroValue('time', {}).num, '--');
  assert.deepEqual(heroValue('distance', ST), { num: '11.2', unit: 'km', raw: 11234, zone: null });
  assert.deepEqual(heroValue('distance', ST, 'imperial'), { num: '7.0', unit: 'mi', raw: 11234, zone: null });
  assert.equal(heroValue('distance', { distanceM: null }).num, '--');
  assert.equal(heroValue('distance', ST).num, tileValue('distance', ST).num, 'the same number as the tile');
  // the 1.0.0 heroes are unchanged
  assert.deepEqual(heroValue('power', ST), { num: '172', unit: 'W', raw: 172.4, zone: 3 });
  assert.deepEqual(heroValue('heartRate', ST), { num: '142', unit: 'bpm', raw: 142, zone: 3 });
  assert.deepEqual(heroValue('cadence', ST), { num: '84', unit: 'rpm', raw: 84.4, zone: null });
  assert.deepEqual(heroValue('speed', ST, 'imperial'), { num: '14.9', unit: 'mph', raw: 24.04, zone: null });
  assert.deepEqual(heroValue('bogus', { power: 90 }), { num: '90', unit: 'W', raw: 90, zone: null });
});

test('tileValue: time, avg speed and avg heart rate formatted as on All numbers; units on big tiles only where 1.0.0 did', () => {
  assert.deepEqual(tileValue('time', ST), { num: '23:41', unit: '' });
  assert.equal(tileValue('time', ST).num, metricDisplay('movingTime', ST).value);
  assert.deepEqual(tileValue('avgSpeed', ST), { num: '21.4', unit: 'km/h' });
  assert.deepEqual(tileValue('avgSpeed', ST, { units: 'imperial' }), { num: '13.3', unit: 'mph' });
  assert.equal(tileValue('avgSpeed', ST).num, metricDisplay('avgSpeed', ST).value);
  assert.deepEqual(tileValue('avgHeartRate', ST), { num: '132', unit: '' });
  assert.deepEqual(tileValue('avgHeartRate', ST, { big: true }), { num: '132', unit: 'bpm' });
  assert.equal(tileValue('avgHeartRate', {}).num, '--');
  // the 1.0.0 tiles are unchanged
  assert.deepEqual(tileValue('distance', ST), { num: '11.2', unit: '' });
  assert.deepEqual(tileValue('heartRate', ST), { num: '142', unit: '' });
  assert.deepEqual(tileValue('heartRate', ST, { big: true }), { num: '142', unit: 'bpm' });
  assert.deepEqual(tileValue('speed', ST), { num: '24.0', unit: 'km/h' });
  assert.deepEqual(tileValue('cadence', ST), { num: '84', unit: 'rpm' });
  assert.deepEqual(tileValue('kcal', ST), { num: '238', unit: '' });
  assert.deepEqual(tileValue('avgPower', ST), { num: '168', unit: 'W' });
  assert.deepEqual(tileValue('power', ST), { num: '172', unit: 'W' });
  // labels for the new heroes and tiles
  assert.deepEqual(['hero.time', 'hero.distance', 'tile.time', 'tile.avgSpeed', 'tile.avgBpm'].map((k) => t(k)),
    ['Time', 'Distance', 'Time', 'Avg speed', 'Avg BPM']);
  assert.equal(t('sr.tile', { label: t('label.movingTime'), value: '23:41', unit: '' }), 'Moving time, 23:41');
});

test('landscapeCells: time and distance tiles hide (the left column shows both), the others fill the cells in order', () => {
  assert.deepEqual(landscapeCells(AUTO_TEB6), { cells: { b1: 'c1', b2: 'c2', s1: 'c3', s2: null, s3: 'c4' }, count: 4 },
    'automatic: b1 b2 / s1 s3, s2 (distance) hidden — the 1.0.0 landscape');
  assert.deepEqual(landscapeCells(OWNER), { cells: { b1: null, b2: null, s1: 'c1', s2: 'c2', s3: 'c3' }, count: 3 });
  const five = { hero: 'distance', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'speed', s3: 'kcal' };
  assert.deepEqual(landscapeCells(five), { cells: { b1: 'c1', b2: 'c2', s1: 'c3', s2: 'c4', s3: 'c5' }, count: 5 });
  assert.deepEqual(landscapeCells({ hero: 'heartRate', b1: 'level', b2: null, s1: 'avgPower', s2: 'distance', s3: 'kcal' }),
    { cells: { b1: 'c1', b2: 'c2', s1: 'c3', s2: null, s3: 'c4' }, count: 4 }, 'an empty tile keeps its cell, as in 1.0.0');
  assert.deepEqual(landscapeCells(null).count, 5);
});

test('copy of the editor exists (strings) and the slot names read well for screen readers', () => {
  for (const slot of SLOT_KEYS) assert.equal(typeof STRINGS[`layout.slot.${slot}`], 'string', slot);
  assert.equal(t('sr.layoutSlot', { slot: t('layout.slot.hero'), metric: t('layout.metric.heartRate') }), 'Big number: Heart rate');
  assert.equal(t('layout.swap', { slot: t('layout.slot.s2') }), 'Swaps with Small tile 2');
  assert.equal(t('set.riding.layout'), 'Ride screen');
  assert.equal(t('layout.title'), 'Customise ride screen');
  assert.equal(t('layout.reset'), 'Reset to automatic');
  assert.equal(t('set.applyNext'), 'Changes apply to your next ride.');
});
