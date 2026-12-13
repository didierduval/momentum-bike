// The height tracker (4.0, docs/health/height.md): the CDC growth charts' maths against the percentiles the CDC publishes,
// ages, growth and its speed, when a height is asked back, the calm doctor line, the parents' estimate, the settings, the
// words (cm, feet and inches, changes, ages), the chart's window, the reminder, and the wiring. All people are made up.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BMI, STATURE, TABLE_MONTHS } from '../js/core/growth-tables.js';
import { LINES, ME, PEOPLE_MAX, ageMonths, ageParts, bmiRank, cleanHeight, cleanPerson, farFromProfile, growthNote, growthSpeed, heightRank, heightsOf,
  isGrowing, linePoints, lmsAt, nextMeasureDay, oddHeight, ofHundred, parentEstimate, percentOf, personOf, profileHeightFromLog,
  sinceLast, valueAt, yearChange, yearRows, zScore } from '../js/core/height.js';
import { HEIGHT_DEFAULTS, validateHeightSettings } from '../js/core/height-settings.js';
import { HEALTH_LOGS } from '../js/core/health-logs.js';
import { DEFAULT_SETTINGS, knownHeight, mergeSettings } from '../js/core/settings.js';
import { energyEstimate } from '../js/core/weight.js';
import { ageText, changeText, heightText, joinHeight, reminderEvent, sinceText, splitHeight } from '../js/ui/height-sheets.js';
import { chartWindow, heightTicks } from '../js/ui/height-chart.js';
import { googleEventUrl } from '../js/core/calendar.js';

const at = (iso, hour = 9) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, hour).getTime();
};
const row = (iso, cm, id = iso) => ({ id, at: at(iso), who: 'p1', cm });
const near = (a, b, by, msg) => assert.ok(Math.abs(a - b) <= by, `${msg ?? ''} ${a} is not ${b} ± ${by}`);

// ---- the CDC tables ------------------------------------------------------------------------------------------------

// z of the published percentiles
const Z = { 3: -1.880793608, 5: -1.644853627, 10: -1.281551566, 25: -0.67448975, 50: 0, 75: 0.67448975, 85: 1.036433389,
  90: 1.281551566, 95: 1.644853627, 97: 1.880793608 };
// rows copied from the CDC's statage.csv and bmiagerev.csv (their own percentile columns, rounded to 4 decimals)
const STATURE_P = [3, 5, 10, 25, 50, 75, 90, 95, 97];
const PUBLISHED_STATURE = {
  m: {
    24: [79.9108, 80.7298, 81.9917, 84.1029, 86.4522, 88.8052, 90.9262, 92.1969, 93.0227],
    60.5: [100.3318, 101.4523, 103.1712, 106.0265, 109.1751, 112.2998, 115.0924, 116.7550, 117.8314],
    120.5: [126.6678, 128.1625, 130.4809, 134.4008, 138.8234, 143.3168, 147.4214, 149.9053, 151.5294],
    156.5: [141.7345, 143.5608, 146.3813, 151.1165, 156.4099, 161.7364, 166.5581, 169.4561, 171.3430],
    180.5: [154.6056, 156.6566, 159.7529, 164.7713, 170.1393, 175.3105, 179.8124, 182.4429, 184.1270],
    240: [163.3333, 165.0389, 167.6593, 172.0227, 176.8492, 181.6538, 185.9599, 188.5290, 190.1943],
  },
  f: {
    24: [78.4375, 79.2598, 80.5248, 82.6352, 84.9756, 87.3112, 89.4095, 90.6635, 91.4773],
    60.5: [99.3505, 100.3891, 102.0109, 104.7829, 107.9566, 111.2321, 114.2701, 116.1301, 117.3552],
    120.5: [125.9599, 127.4524, 129.7752, 133.7239, 138.2112, 142.8051, 147.0322, 149.6044, 151.2920],
    156.5: [144.2287, 145.8894, 148.4376, 152.6721, 157.3437, 161.9818, 166.1289, 168.5987, 170.1979],
    180.5: [149.7416, 151.2611, 153.6040, 157.5271, 161.8980, 166.2812, 170.2366, 172.6084, 174.1505],
    240: [151.1112, 152.6507, 155.0181, 158.9651, 163.3383, 167.6987, 171.6129, 173.9507, 175.4671],
  },
};
const BMI_P = [3, 5, 10, 25, 50, 75, 85, 90, 95, 97];
const PUBLISHED_BMI = {
  m: {
    24: [14.5210, 14.7373, 15.0903, 15.7416, 16.5750, 17.5572, 18.1622, 18.6095, 19.3380, 19.8599],
    120.5: [13.9667, 14.2187, 14.6426, 15.4727, 16.6461, 18.2452, 19.3904, 20.3427, 22.1541, 23.7270],
    180.5: [16.2084, 16.5548, 17.1367, 18.2709, 19.8577, 21.9753, 23.4512, 24.6478, 26.8369, 28.6358],
    240: [18.7027, 19.1206, 19.8191, 21.1674, 23.0203, 25.4235, 27.0461, 28.3277, 30.5896, 32.3654],
  },
  f: {
    24: [14.1473, 14.3979, 14.8013, 15.5281, 16.4234, 17.4275, 18.0182, 18.4414, 19.1062, 19.5641],
    120.5: [13.7407, 14.0354, 14.5310, 15.4999, 16.8623, 18.6952, 19.9840, 21.0367, 22.9826, 24.6033],
    180.5: [15.9379, 16.3097, 16.9377, 18.1736, 19.9306, 22.3309, 24.0450, 25.4620, 28.1237, 30.3852],
    240: [17.4303, 17.8201, 18.4820, 19.8002, 21.7170, 24.4401, 26.4787, 28.2373, 31.7647, 35.0568],
  },
};

test('the tables: 218 ages from 24 to 240 months, every value there, frozen', () => {
  assert.equal(TABLE_MONTHS.length, 218);
  assert.deepEqual([TABLE_MONTHS[0], TABLE_MONTHS[1], TABLE_MONTHS.at(-2), TABLE_MONTHS.at(-1)], [24, 24.5, 239.5, 240]);
  for (const tab of [STATURE, BMI]) {
    for (const sex of ['m', 'f']) {
      for (const k of ['l', 'm', 's']) {
        assert.equal(tab[sex][k].length, 218, `${sex} ${k}`);
        assert.ok(tab[sex][k].every(Number.isFinite));
        assert.ok(Object.isFrozen(tab[sex][k]));
      }
    }
  }
});

test('height: the LMS maths gives the percentiles the CDC publishes, within 0.01 cm, and back', () => {
  for (const [sex, ages] of Object.entries(PUBLISHED_STATURE)) {
    for (const [months, values] of Object.entries(ages)) {
      const lms = lmsAt('stature', sex, Number(months));
      values.forEach((cm, i) => {
        const p = STATURE_P[i];
        near(valueAt(Z[p], lms), cm, 0.01, `${sex} ${months} P${p}`);
        near(percentOf(zScore(cm, lms)), p, 0.05, `${sex} ${months} ${cm} cm`);
      });
    }
  }
});

test('BMI: the same against the CDC\'s BMI-for-age percentiles, within 0.01', () => {
  for (const [sex, ages] of Object.entries(PUBLISHED_BMI)) {
    for (const [months, values] of Object.entries(ages)) {
      const lms = lmsAt('bmi', sex, Number(months));
      values.forEach((v, i) => near(valueAt(Z[BMI_P[i]], lms), v, 0.01, `${sex} ${months} P${BMI_P[i]}`));
    }
  }
});

test('LMS: a straight line between two months, nothing outside 2–20 years or without a sex, L = 0 by the logarithm', () => {
  const [a, b, mid] = [60.5, 61.5, 61].map((m) => lmsAt('stature', 'm', m));
  near(mid.m, (a.m + b.m) / 2, 1e-9);
  near(lmsAt('stature', 'm', 24.25).m, (STATURE.m.m[0] + STATURE.m.m[1]) / 2, 1e-9);
  near(lmsAt('stature', 'f', 239.75).m, (STATURE.f.m[216] + STATURE.f.m[217]) / 2, 1e-9);
  assert.equal(lmsAt('stature', 'm', 23.9), null);
  assert.equal(lmsAt('stature', 'm', 240.1), null);
  assert.equal(lmsAt('stature', null, 100), null);
  const zero = { l: 0, m: 100, s: 0.05 };
  near(valueAt(1, zero), 100 * Math.exp(0.05), 1e-9);
  near(zScore(valueAt(1, zero), zero), 1, 1e-9);
  assert.equal(zScore(null, zero), null);
});

test('percent: the normal distribution, and "of 100" never 0 or 100', () => {
  for (const [p, z] of Object.entries(Z)) near(percentOf(z), Number(p), 0.001);
  for (const line of LINES) near(percentOf(line.z), line.p, 0.001);
  assert.deepEqual([0.01, 0.6, 62.4, 99.8, null].map(ofHundred), [1, 1, 62, 99, null]);
});

test('the lines of the chart start and end at the ages asked', () => {
  const pts = linePoints('f', 0, { from: 24, to: 240 });
  assert.equal(pts[0].months, 24);
  assert.equal(pts.at(-1).months, 240);
  near(pts.at(-1).cm, 163.338, 0.01);
  assert.ok(pts.every((p, i) => !i || p.cm >= pts[i - 1].cm - 0.02), 'the middle never falls');
});

// ---- people, ages ------------------------------------------------------------------------------------------------------

test('a person and a height: checked, older entries stay valid, a parent\'s height out of range is none', () => {
  const p = cleanPerson({ id: 'a', at: 5, name: '  Lina   May ', sex: 'f', birthDate: '2014-02-30' });
  assert.deepEqual(p, { id: 'a', at: 5, name: 'Lina May', sex: 'f', birthDate: null, motherCm: null, fatherCm: null });
  assert.equal(cleanPerson({ id: 'a', at: 5, name: '' }), null);
  assert.equal(cleanPerson({ id: 'a', at: 5, name: 'X', sex: 'male', motherCm: 300, fatherCm: 181.26 }).fatherCm, 181.3);
  assert.deepEqual(cleanHeight({ id: 'h', at: 5, cm: 152.34 }), { id: 'h', at: 5, who: ME, cm: 152.3 });
  assert.equal(cleanHeight({ id: 'h', at: 5, cm: 12 }), null);
});

test('settings: safe defaults, ids and parents\' heights checked, part of the app\'s settings', () => {
  assert.deepEqual(validateHeightSettings(null), { ...HEIGHT_DEFAULTS });
  assert.deepEqual(validateHeightSettings({ person: 'p1', motherCm: 165.04, fatherCm: 'x' }), { person: 'p1', motherCm: 165, fatherCm: null, kept: null, remind: null });
  assert.deepEqual(validateHeightSettings({ kept: { cm: 171.04, set: 'yes' } }).kept, { cm: 171, set: false });
  for (const kept of [{ cm: 900, set: true }, { set: true }, 'x', []]) assert.equal(validateHeightSettings({ kept }).kept, null);
  assert.equal(validateHeightSettings({ person: 'x'.repeat(41) }).person, null);
  assert.deepEqual(DEFAULT_SETTINGS.health.height, { ...HEIGHT_DEFAULTS });
  assert.equal(mergeSettings({ health: { height: { person: 'p1' } } }).health.height.person, 'p1');
});

test('who: the rider from the profile, a person from the list, an unknown id is the rider', () => {
  const settings = { profile: { sex: 'female', birthDate: '2011-05-01', birthYear: 2011 }, health: { height: { motherCm: 165, fatherCm: null } } };
  const people = [cleanPerson({ id: 'p1', at: 1, name: 'Tom', sex: 'm', birthDate: '2013-04-10' })];
  assert.equal(personOf('p1', people, settings).name, 'Tom');
  const me = personOf('gone', people, settings);
  assert.deepEqual([me.id, me.sex, me.birthDate, me.motherCm], [ME, 'f', '2011-05-01', 165]);
  assert.equal(personOf(null, people, {}).sex, null);
});

test('ages: months for the curves, years and months for the words, none before the birth', () => {
  near(ageMonths('2014-12-12', at('2026-12-12')), 144, 0.02);
  assert.deepEqual(ageParts('2014-08-31', at('2026-12-30')), { years: 12, months: 3 });
  assert.deepEqual(ageParts('2014-08-31', at('2026-08-30')), { years: 11, months: 11 });
  assert.deepEqual(ageParts('2014-08-31', at('2026-08-31')), { years: 12, months: 0 });
  assert.equal(ageParts('2014-08-31', at('2014-08-30')), null);
  assert.equal(ageMonths(null, at('2026-01-01')), null);
  assert.equal(isGrowing({ birthDate: '2006-12-13' }, at('2026-12-12')), true);
  assert.equal(isGrowing({ birthDate: '2006-12-10' }, at('2026-12-12')), false);
  assert.equal(isGrowing({ birthYear: 1990 }, at('2026-12-12')), false);
  assert.equal(isGrowing({ birthYear: null }, at('2026-12-12')), null);
});

// ---- growth ------------------------------------------------------------------------------------------------------------

const boy = { id: 'p1', sex: 'm', birthDate: '2013-06-15' };

test('changes: since the last one, over a year (10–14 months), and the speed only over half a year or more', () => {
  const list = [row('2025-06-10', 148), row('2025-12-11', 150.6), row('2026-09-01', 154.1), row('2026-12-10', 155.8)];
  assert.equal(sinceLast(list).cm, 1.7);
  assert.equal(yearChange(list).cm, 5.2);
  assert.equal(growthSpeed(list).perYear, 5.2);
  assert.equal(yearChange(list.slice(2)), null);
  assert.equal(growthSpeed(list.slice(2)), null, '100 days say too little');
  assert.equal(growthSpeed([row('2026-06-01', 150), row('2026-12-01', 153)]).perYear, 6);
  assert.deepEqual([sinceLast([]), yearChange([]), growthSpeed([])], [null, null, null]);
});

test('where a height stands: the middle is 50 of 100; nothing without a sex or a birth date', () => {
  const day = '2026-06-30';
  const mid = valueAt(0, lmsAt('stature', 'm', ageMonths(boy.birthDate, at(day))));
  assert.equal(heightRank(boy, row(day, mid)).n, 50);
  assert.equal(heightRank({ ...boy, sex: null }, row(day, mid)), null);
  assert.equal(heightRank({ ...boy, birthDate: null }, row(day, mid)), null);
});

const atZ = (iso, z) => row(iso, Math.round(valueAt(z, lmsAt('stature', 'm', ageMonths(boy.birthDate, at(iso)))) * 10) / 10);

test('the doctor line: far outside the curves, or two lines crossed in 9 months to 3 years; else none', () => {
  assert.equal(growthNote(boy, [atZ('2026-12-01', 0.2)]), null);
  assert.equal(growthNote(boy, [atZ('2026-12-01', 2.1)]), null, 'just over the top line is not far');
  assert.equal(growthNote(boy, [atZ('2026-12-01', 2.5)]).kind, 'far');
  assert.equal(growthNote(boy, [atZ('2026-12-01', -2.5)]).kind, 'far');
  const down = growthNote(boy, [atZ('2025-06-01', 0.8), atZ('2026-12-01', -0.1)]);
  assert.equal(down.kind, 'cross');
  assert.equal(growthNote(boy, [atZ('2025-06-01', 0.2), atZ('2026-12-01', -0.1)]), null, 'one line is nothing');
  assert.equal(growthNote(boy, [atZ('2026-09-01', 0.8), atZ('2026-12-01', -0.1)]), null, '3 months are too short');
  assert.equal(growthNote(boy, []), null);
});

test('asked back once: less or much more than the last, against the next one too, or far from the age', () => {
  const list = [row('2026-06-01', 152), row('2026-12-01', 155)];
  assert.deepEqual({ ...oddHeight(list, boy, { at: at('2026-12-10'), cm: 145 }), than: null }, { kind: 'less', cm: 10, than: null });
  assert.equal(oddHeight(list, boy, { at: at('2026-12-10'), cm: 165.5 }).kind, 'more');
  assert.equal(oddHeight(list, boy, { at: at('2026-12-10'), cm: 154.2 }), null, 'a measurement may be off a little');
  assert.equal(oddHeight(list, boy, { at: at('2026-09-01'), cm: 153.4 }), null);
  assert.equal(oddHeight(list, boy, { at: at('2026-03-01'), cm: 160 }).kind, 'more', 'an older height above the next one');
  assert.equal(oddHeight([], boy, { at: at('2026-12-01'), cm: 105 }).kind, 'age');
  assert.equal(oddHeight([], boy, { at: at('2026-12-01'), cm: 150 }), null);
  const adult = { birthYear: 1975 };
  assert.equal(oddHeight([row('2020-06-01', 178)], adult, { at: at('2026-12-01'), cm: 176.5 }), null);
  assert.equal(oddHeight([row('2020-06-01', 178)], adult, { at: at('2026-12-01'), cm: 187 }).kind, 'more');
});

test('the parents\' estimate: their mean ± 6.5 cm, 8.5 cm to each side; nothing with half of it', () => {
  assert.deepEqual(parentEstimate({ sex: 'm', motherCm: 165, fatherCm: 180 }), { cm: 179, lo: 170.5, hi: 187.5 });
  assert.deepEqual(parentEstimate({ sex: 'f', motherCm: 165, fatherCm: 180 }), { cm: 166, lo: 157.5, hi: 174.5 });
  assert.equal(parentEstimate({ sex: 'f', motherCm: 165, fatherCm: null }), null);
  assert.equal(parentEstimate({ sex: null, motherCm: 165, fatherCm: 180 }), null);
});

test('BMI for the age: only with a weight and a height within half a year; the edge outside the curves', () => {
  const height = row('2026-12-01', 155);
  const mid = valueAt(0, lmsAt('bmi', 'm', ageMonths(boy.birthDate, height.at)));
  const kg = mid * 1.55 ** 2;
  const r = bmiRank(boy, { at: height.at, kg }, height);
  assert.deepEqual([r.n, r.edge], [50, false]);
  assert.equal(bmiRank(boy, { at: at('2026-03-01'), kg }, height), null);
  assert.equal(bmiRank(boy, { at: height.at, kg: 85 }, height).edge, true);
  assert.equal(bmiRank(boy, null, height), null);
});

test('year by year: the last height at each age, newest first, with the gap in years', () => {
  const rows = yearRows(boy, [row('2023-07-01', 138), row('2025-07-01', 148), row('2026-05-01', 152.2), row('2026-07-01', 153)]);
  assert.deepEqual(rows.map((r) => [r.age, r.entry.cm, r.change, r.years]), [[13, 153, 0.8, 1], [12, 152.2, 14.2, 2], [10, 138, null, 0]]);
  assert.deepEqual(yearRows({}, [row('2023-07-01', 138)]), []);
});

test('the next measurement: 3 months after the last, tomorrow when that is past, never after the 28th', () => {
  assert.equal(nextMeasureDay(row('2026-12-12', 150), at('2026-12-12')), '2027-03-12');
  assert.equal(nextMeasureDay(row('2026-11-30', 150), at('2026-12-12')), '2027-02-28');
  assert.equal(nextMeasureDay(row('2025-01-01', 150), at('2026-12-12')), '2026-12-13');
  assert.equal(nextMeasureDay(null, at('2026-12-30')), '2027-03-28');
  assert.equal(nextMeasureDay(row('2025-01-01', 150), at('2026-12-30')), '2027-01-01');
});

// ---- the profile's height ----------------------------------------------------------------------------------------------

test('the profile height follows the rider\'s own latest height, and only when that one changed', () => {
  const mine = { id: 'h1', at: 10, who: ME, cm: 178.4 };
  const later = { id: 'h3', at: 30, who: ME, cm: 179 };
  const child = { id: 'h2', at: 20, who: 'p1', cm: 150 };
  const was = { heightCm: 176, heightSet: true };
  const now = { heightCm: 178.4, heightSet: true };
  const kept = { cm: 176, set: true };
  assert.deepEqual(profileHeightFromLog([mine], [], was), { profile: now, kept }, 'the first one: the height before it is kept');
  assert.deepEqual(profileHeightFromLog([mine, later], [mine], now, kept), { profile: { heightCm: 179, heightSet: true }, kept });
  assert.equal(profileHeightFromLog([mine, child], [mine], { heightCm: 180, heightSet: true }, kept), null, 'a child\'s height leaves one set in Settings');
  assert.equal(profileHeightFromLog([child], [], was), null);
  assert.deepEqual(profileHeightFromLog([{ ...mine, cm: 177 }], [mine], now, kept).profile, { heightCm: 177, heightSet: true }, 'corrected');
  assert.equal(profileHeightFromLog([{ id: 'h4', at: 5, who: ME, cm: 170 }, mine], [mine], now, kept), null, 'an older one added');
  assert.equal(profileHeightFromLog([{ ...mine, cm: 95 }], [], was), null, 'no height of a profile');
  assert.equal(heightsOf([mine, child], 'p1').length, 1);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(p\?\.loaded \|\| p\?\.synced\) return;[\s\S]{0,200}profileHeightFromLog\(p\?\.heights\?\.entries, p\?\.prev\?\.entries/);
});

test('the profile height comes back when the rider\'s logged ones go (Undo, deleted, given to a child)', () => {
  const mine = { id: 'h1', at: 10, who: ME, cm: 152 };
  const later = { id: 'h3', at: 30, who: ME, cm: 179 };
  const kept = { cm: 176, set: true };
  const back = { profile: { heightCm: 176, heightSet: true }, kept: null };
  const now = { heightCm: 152, heightSet: true };
  assert.deepEqual(profileHeightFromLog([], [mine], now, kept), back);
  assert.deepEqual(profileHeightFromLog([{ ...mine, who: 'p1' }], [mine], now, kept), back, 'it was the child\'s');
  assert.deepEqual(profileHeightFromLog([mine], [mine, later], { heightCm: 179, heightSet: true }, kept).profile, now, 'the one before');
  assert.deepEqual(profileHeightFromLog([], [mine], now, { cm: 175, set: false }).profile, { heightCm: 175, heightSet: false },
    'no height was ever given: none is known again');
  const byHand = { heightCm: 181, heightSet: true };
  assert.deepEqual(profileHeightFromLog([], [mine], byHand, kept), { profile: null, kept: null }, 'set in Settings since: it stays');
  assert.equal(profileHeightFromLog([mine], [mine, later], byHand, kept), null);
});

test('a first height far from the profile\'s is asked back: perhaps a child\'s, logged as the rider\'s', () => {
  const adult = { birthDate: '1985-01-01', birthYear: 1985 };
  const teen = { birthDate: '2012-01-01', birthYear: 2012 };
  const x = (cm) => ({ at: at('2026-12-12'), cm });
  assert.deepEqual([174, 178.9, 173, 180, 151].map((cm) => farFromProfile(adult, x(cm), 176)), [false, false, false, true, true]);
  assert.deepEqual([150, 165, 147, 170].map((cm) => farFromProfile(teen, x(cm), 150)), [false, false, true, true], 'a teenager may have grown');
  assert.equal(farFromProfile(adult, x(120), null), false, 'nobody gave a height');
  assert.equal(HEALTH_LOGS.find((l) => l.name === 'people').limit, PEOPLE_MAX);
});

test('nothing is worked out from a height nobody gave', () => {
  const p = (more) => mergeSettings({ profile: { birthYear: 1985, sex: 'female', ...more } }).profile;
  assert.equal(knownHeight(p({})), null, 'the default says nothing');
  assert.equal(knownHeight(p({ heightCm: 175, heightSet: true })), 175);
  assert.equal(knownHeight(p({ heightCm: 168 })), 168, 'older settings: another number was typed by the rider');
  assert.equal(knownHeight(null), null);
  const now = at('2026-12-12');
  assert.equal(energyEstimate({ profile: p({}), kg: 70, now }), null);
  assert.ok(energyEstimate({ profile: p({ heightCm: 168 }), kg: 70, now }).bmr > 1000);
});

// ---- words ---------------------------------------------------------------------------------------------------------------

test('feet and inches: a tenth of an inch, 12 inches roll over, every tenth of a cm survives within 0.13 cm', () => {
  assert.deepEqual(splitHeight(151.1), { ft: 4, inch: 11.5 });
  assert.deepEqual(splitHeight(152.4), { ft: 5, inch: 0 });
  assert.deepEqual(splitHeight(152.35), { ft: 5, inch: 0 });
  assert.equal(joinHeight(4, 11.5), 151.1);
  for (let cm = 40; cm <= 230; cm += 0.7) {
    const { ft, inch } = splitHeight(cm);
    assert.ok(inch >= 0 && inch < 12);
    near(joinHeight(ft, inch), cm, 0.18);
  }
});

test('words: heights, changes, ages, since when', () => {
  assert.equal(heightText(152.34, 'metric'), '152.3 cm');
  assert.equal(heightText(150, 'metric'), '150.0 cm');
  assert.equal(heightText(151.1, 'imperial'), '4 ft 11.5 in');
  assert.equal(heightText(null, 'metric'), '--');
  assert.equal(changeText(1.4, 'metric'), '+1.4 cm');
  assert.equal(changeText(-2.54, 'imperial'), '−1.0 in');
  assert.equal(ageText({ years: 12, months: 4 }), '12\u00a0years 4\u00a0months');
  assert.equal(ageText({ years: 1, months: 1 }), '1\u00a0year 1\u00a0month');
  assert.equal(ageText({ years: 13, months: 0 }), '13\u00a0years');
  assert.equal(ageText({ years: 0, months: 0 }), '0\u00a0months');
  assert.equal(ageText(null), '');
  const now = at('2026-12-12');
  assert.equal(sinceText(1.4, row('2026-06-03', 1), 'metric', now), '+1.4 cm since June');
  assert.equal(sinceText(6, row('2025-06-03', 1), 'metric', now), '+6.0 cm since June 2025');
  assert.equal(sinceText(0.3, row('2026-12-03', 1), 'metric', now), '+0.3 cm since 3 Dec');
});

test('the chart: the last years on whole years and at least 4 wide, or 2 to 20; ticks in cm or feet', () => {
  assert.deepEqual(chartWindow([130, 150], 'all'), { from: 24, to: 240 });
  assert.deepEqual(chartWindow([130, 150], 'recent'), { from: 108, to: 156 });
  assert.deepEqual(chartWindow([26], 'recent'), { from: 24, to: 72 });
  assert.deepEqual(chartWindow([239], 'recent'), { from: 192, to: 240 });
  assert.deepEqual(chartWindow([300], 'recent'), { from: 24, to: 240 });
  assert.deepEqual(heightTicks(128, 172, 'metric').map((x) => x.text), ['130', '140', '150', '160', '170']);
  assert.deepEqual(heightTicks(120, 175, 'imperial').map((x) => x.text), ['4′0″', '4′6″', '5′0″', '5′6″']);
});

test('the reminder: every 3 months, and no name in what goes to the calendar', () => {
  const r = reminderEvent('2027-03-12', '09:00');
  assert.equal(r.ev.rule, 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=12');
  assert.equal(r.ev.start, '20270312T090000');
  assert.match(googleEventUrl(r.ev, r.texts('https://example.org/bike/#/height')), /Measure%20the%20height/);
  assert.equal(reminderEvent('', '09:00'), null);
});

test('wiring: the files are precached, the tile follows the page\'s person', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['js/core/growth-tables.js', 'js/ui/height-chart.js', 'js/ui/height-sheets.js', 'js/core/height.js']) assert.ok(sw.includes(`'./${f}'`), f);
  const tile = readFileSync(new URL('../js/ui/tiles/height-tile.js', import.meta.url), 'utf8');
  assert.match(tile, /shownPerson\(ctx\)/);
});
