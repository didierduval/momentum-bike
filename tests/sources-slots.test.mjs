// Unit tests for js/ride/sources.js and js/ride/slots.js: source resolution at ride start (CONTRACT_CHANGES §5.1,
// UX §7.15, lead decisions D2 speed fallback and D4 manual level) and the live slot assignment (CONTRACT_CHANGES
// §5.2, UX §5.2.3) including the TEB6 vector. Run: node --test tests/sources-slots.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveKcal, resolvePower, resolveSources, resolveSpeed } from '../js/ride/sources.js';
import { assignSlots, slotAvailability } from '../js/ride/slots.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';

const TEB6 = Object.freeze({
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
});
const SMART = Object.freeze({ ...TEB6, resistance: true, resistanceControl: { min: 1, max: 32, step: 1 },
  powerControl: { min: 0, max: 800, step: 1 }, simulation: true });
const settings = (patch = {}) => patchSettings(mergeSettings({}, { nowYear: 2026 }), patch, { nowYear: 2026 });

test('TEB6 defaults: estimate · bike speed · power kcal · grips (strap when connected) · manual', () => {
  assert.deepEqual(resolveSources(settings(), TEB6, { nowYear: 2026 }),
    { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' });
  assert.equal(resolveSources(settings(), TEB6, { hrmConnected: true }).hr, 'strap');
  assert.equal(resolveSources(settings(), { ...TEB6, heartRate: false }).hr, null);
});

test('power source: auto picks the bike only with resistance control; explicit choices fall back', () => {
  assert.equal(resolvePower('auto', TEB6), 'estimate');
  assert.equal(resolvePower('auto', SMART), 'bike');
  assert.equal(resolvePower('auto', { ...SMART, power: false }), 'estimate');
  assert.equal(resolvePower('auto', { power: true }), 'bike');
  assert.equal(resolvePower('auto', {}), null);
  assert.equal(resolvePower('estimate', SMART), 'estimate');
  assert.equal(resolvePower('estimate', { power: true }), 'bike', 'no cadence: no estimate');
  assert.equal(resolvePower('bike', TEB6), 'bike');
  assert.equal(resolvePower('bike', { cadence: true }), 'estimate', 'no power field: estimate');
  assert.equal(resolvePower('bike', {}), null);
  assert.equal(resolveSources(settings({ bike: { powerSource: 'bike' } }), TEB6).power, 'bike');
});

test('level source is always manual in v1 (D4), even on a controllable bike', () => {
  assert.equal(resolveSources(settings(), SMART).level, 'manual');
  assert.equal(resolveSources(settings(), {}).level, 'manual');
});

test('speed source (D2): bike field → cadence × 0.258 → virtual; the power setting means virtual', () => {
  assert.equal(resolveSpeed('bike', TEB6, 'estimate'), 'bike');
  assert.equal(resolveSpeed('power', TEB6, 'estimate'), 'virtual');
  assert.equal(resolveSpeed('bike', { cadence: true }, 'estimate'), 'cadence');
  assert.equal(resolveSpeed('bike', { power: true }, 'bike'), 'virtual');
  assert.equal(resolveSpeed('bike', {}, null), null);
  assert.equal(resolveSpeed('power', { speed: true }, null), 'bike', 'virtual speed needs power');
  assert.equal(resolveSources(settings({ bike: { speedSource: 'power' } }), TEB6).speed, 'virtual');
  assert.equal(resolveSources(settings(), { ...TEB6, speed: false }).speed, 'cadence');
});

test('calorie source: the chosen source, else its fallback chain (UX §7.15)', () => {
  const all = { power: 'estimate', hr: 'grips', energy: true, age: 46, weightKg: 75 };
  assert.equal(resolveKcal('power', all), 'power');
  assert.equal(resolveKcal('hr', all), 'hr');
  assert.equal(resolveKcal('bike', all), 'bike');
  assert.equal(resolveKcal('hr', { ...all, age: null }), 'power', 'Keytel needs the age');
  assert.equal(resolveKcal('hr', { ...all, hr: null }), 'power');
  assert.equal(resolveKcal('hr', { ...all, hr: null, power: null }), 'bike');
  assert.equal(resolveKcal('power', { ...all, power: null }), 'hr');
  assert.equal(resolveKcal('power', { ...all, power: null, hr: null }), 'bike');
  assert.equal(resolveKcal('bike', { ...all, energy: false }), 'power');
  assert.equal(resolveKcal('bike', { ...all, energy: false, power: null }), 'hr');
  assert.equal(resolveKcal('power', { power: null, hr: null, energy: false }), null);
  assert.equal(resolveKcal(undefined, all), 'power');
  const hrRide = settings({ bike: { calorieSource: 'hr' }, profile: { birthYear: 1980 } });
  assert.equal(resolveSources(hrRide, TEB6, { nowYear: 2026 }).kcal, 'hr');
  assert.equal(resolveSources(settings({ bike: { calorieSource: 'hr' } }), TEB6).kcal, 'power', 'no age → power');
  assert.equal(resolveSources(settings({ bike: { calorieSource: 'bike' } }), TEB6).kcal, 'bike');
});

test('slots: the TEB6 vector', () => {
  const sources = resolveSources(settings(), TEB6);
  assert.deepEqual(assignSlots({ sources, capabilities: TEB6, primary: 'power' }),
    { hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' });
  assert.deepEqual(slotAvailability(sources, TEB6), { power: true, avgPower: true, cadence: true, speed: true,
    avgSpeed: true, heartRate: true, avgHeartRate: true, level: true, distance: true, kcal: true, time: true });
});

/** Expected slots: s2 is always distance, s3 kcal. */
const slotsOf = (hero, b1, b2, s1) => ({ hero, b1, b2, s1, s2: 'distance', s3: 'kcal' });

test('slots: other big numbers on the TEB6', () => {
  const sources = resolveSources(settings(), TEB6);
  const slots = (primary) => assignSlots({ sources, capabilities: TEB6, primary });
  assert.deepEqual(slots('hr'), slotsOf('heartRate', 'cadence', 'level', 'speed'));
  assert.deepEqual(slots('cadence'), slotsOf('cadence', 'level', 'speed', 'heartRate'));
  assert.deepEqual(slots('speed'), slotsOf('speed', 'cadence', 'level', 'heartRate'));
});

test('slots: an unavailable primary falls back power → cadence → heart rate; s1 avoids a big-tile metric', () => {
  const slots = (sources, capabilities, primary) => assignSlots({ sources, capabilities, primary });
  const noPower = slots({ power: null, speed: 'cadence' }, { cadence: true }, 'power');
  assert.deepEqual(noPower, slotsOf('cadence', 'level', 'speed', 'heartRate'));
  const speedOnly = slots({ power: null, speed: 'bike' }, { speed: true }, 'power');
  assert.deepEqual([speedOnly.hero, speedOnly.s2], ['heartRate', 'distance']);
  const powerOnly = slots({ power: 'bike', speed: 'virtual' }, { power: true }, 'hr');
  assert.deepEqual(powerOnly, slotsOf('heartRate', 'level', 'speed', 'avgPower'));
  assert.deepEqual(assignSlots(), slotsOf('heartRate', 'level', null, 'avgPower'));
});

// ---- adversarial: garbage inputs and exhaustive invariants ------------------------------------------------------

test('sources: null or garbage arguments never throw and fall back to "nothing available"', () => {
  assert.equal(resolvePower('auto', null), null);
  assert.equal(resolvePower(undefined, 'x'), null);
  assert.equal(resolvePower('auto', { cadence: 1, power: 'yes' }), null, 'only real booleans count');
  assert.equal(resolveSpeed('bike', null, null), null);
  assert.equal(resolveSpeed('power', null, 'bike'), 'virtual');
  assert.equal(resolveKcal('power', null), null);
  assert.equal(resolveKcal('hr', { hr: 'grips', age: 46, weightKg: -5, power: 'estimate' }), 'power', 'weight must be > 0');
  const none = { power: null, speed: null, kcal: null, hr: null, level: 'manual' };
  assert.deepEqual(resolveSources(null, null, null), none);
  assert.deepEqual(resolveSources('x', 42, 'y'), none);
  assert.deepEqual(resolveSources(undefined, undefined), none);
  const future = settings({ bike: { calorieSource: 'hr' } });
  future.profile.birthYear = 2030;   // not a valid age: Keytel is not available
  assert.equal(resolveSources(future, TEB6, { nowYear: 2026 }).kcal, 'power');
});

test('slots: null or garbage arguments never throw', () => {
  const fallback = slotsOf('heartRate', 'level', null, 'avgPower');
  assert.deepEqual(assignSlots(null), fallback);
  assert.deepEqual(assignSlots('x'), fallback);
  assert.deepEqual(assignSlots({ sources: null, capabilities: null, primary: null }), fallback);
  assert.deepEqual(assignSlots({ sources: resolveSources(settings(), TEB6), capabilities: TEB6, primary: 'level' }),
    slotsOf('power', 'cadence', 'level', 'heartRate'), 'level is not a big-number choice: default order');
});

test('slots: for every source / capability / primary combination the layout is complete and never repeats', () => {
  const capsList = [];
  for (const cadence of [true, false]) {
    for (const speed of [true, false]) capsList.push({ cadence, speed });
  }
  const KEYS = ['power', 'cadence', 'heartRate', 'speed', 'level', 'avgPower', 'distance', 'kcal'];
  let checked = 0;
  for (const power of ['estimate', 'bike', null]) {
    for (const speed of ['bike', 'cadence', 'virtual', null]) {
      for (const caps of capsList) {
        for (const primary of ['power', 'cadence', 'hr', 'speed', undefined, 'bogus']) {
          const s = assignSlots({ sources: { power, speed }, capabilities: caps, primary });
          const has = slotAvailability({ power, speed }, caps);
          const where = JSON.stringify({ power, speed, caps, primary });
          assert.ok(KEYS.includes(s.hero) && has[s.hero], `${where}: hero ${s.hero}`);
          for (const k of ['b1', 'b2']) assert.ok(s[k] === null || (KEYS.includes(s[k]) && has[s[k]]), `${where}: ${k}`);
          assert.notEqual(s.b1, s.hero, where);
          assert.notEqual(s.b2, s.hero, where);
          if (s.b2 !== null) assert.notEqual(s.b1, s.b2, where);
          assert.notEqual(s.b1, null, `${where}: level is always available`);
          assert.deepEqual([s.s2, s.s3], ['distance', 'kcal'], where);
          assert.ok(KEYS.includes(s.s1) && s.s1 !== s.hero, `${where}: s1 ${s.s1}`);
          const wanted = { power: 'power', cadence: 'cadence', hr: 'heartRate', speed: 'speed' }[primary];
          if (wanted && has[wanted]) assert.equal(s.hero, wanted, `${where}: the primary when available`);
          checked += 1;
        }
      }
    }
  }
  assert.equal(checked, 3 * 4 * 4 * 6);
});

test('sources: every resolved value is one the recorder accepts, for any settings and capabilities', () => {
  const ALLOWED = { power: ['estimate', 'bike', null], speed: ['bike', 'cadence', 'virtual', null],
    kcal: ['power', 'hr', 'bike', null], hr: ['strap', 'grips', null], level: ['manual'] };
  const flags = ['power', 'cadence', 'speed', 'energy', 'heartRate'];
  for (let mask = 0; mask < 2 ** flags.length; mask += 1) {
    const caps = Object.fromEntries(flags.map((f, i) => [f, (mask >> i) % 2 === 1]));
    for (const control of [null, { min: 1, max: 32, step: 1 }]) {
      for (const powerSource of ['auto', 'estimate', 'bike']) {
        for (const calorieSource of ['power', 'hr', 'bike']) {
          for (const speedSource of ['bike', 'power']) {
            const s = settings({ bike: { powerSource, calorieSource, speedSource }, profile: { birthYear: 1980 } });
            const out = resolveSources(s, { ...caps, resistanceControl: control }, { hrmConnected: mask % 3 === 0,
              nowYear: 2026 });
            for (const [k, list] of Object.entries(ALLOWED)) assert.ok(list.includes(out[k]), `${k}: ${out[k]}`);
            if (out.power === 'estimate') assert.equal(caps.cadence, true);
            if (out.power === 'bike') assert.equal(caps.power, true);
            if (out.speed === 'virtual') assert.notEqual(out.power, null);
            if (out.speed === 'bike') assert.equal(caps.speed, true);
            if (out.kcal === 'power') assert.notEqual(out.power, null);
            if (out.kcal === 'bike') assert.equal(caps.energy, true);
            if (out.kcal === 'hr') assert.notEqual(out.hr, null);
          }
        }
      }
    }
  }
});
