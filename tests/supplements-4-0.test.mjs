// Momentum 4.0 vitamins and supplements (docs/health/supplements.md): the list and its plan (weekdays, an end, days over
// keep their plan, the days the clocks change), the doses of a day, regularity, the pack, what the list adds up to against
// EFSA's levels, the reminders' slots and the settings. Invented data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DAY_PARTS, DOSE_UNITS, aboveUpper, byPart, cleanDose, cleanSupplement, countDay, dailyAmounts, doseId, dosesOn,
  lowStock, partOf, regularity, reminderSlots, stockDays, stockLeft, timesOn, withPast } from '../js/core/supplements.js';
import { EFSA_LINKS, NUTRIENTS, inNutrientUnit, nutrientOf, refOf } from '../js/core/nutrients.js';
import { LOW_DAYS, SUPPLEMENTS_DEFAULTS, validateSupplementsSettings } from '../js/core/supplements-settings.js';
import { dayKey, lastDays } from '../js/core/day.js';

const TODAY = '2026-12-12'; // a Saturday
const dayKeys = (day, n) => lastDays(new Date(`${day}T12:00`).getTime(), n);
const at = (d, h = 9, m = 0) => new Date(2026, 11, d, h, m).getTime();
const sup = (o = {}) => cleanSupplement({ id: 's1', at: at(1), name: 'Vitamin D', dose: 25, unit: 'µg', times: ['08:00'], ...o });
const dose = (sid, d, time = '08:00', o = {}) => cleanDose({ id: doseId(sid, `2026-12-${String(d).padStart(2, '0')}`, time),
  at: at(d), sid, day: `2026-12-${String(d).padStart(2, '0')}`, time, skipped: false, ...o });

test('a supplement as stored: safe defaults, odd values dropped', () => {
  const s = cleanSupplement({ id: 'x', at: NaN, name: 'Iron' });
  assert.equal(s === null || Number.isFinite(s.at), true);
  const c = sup({ times: ['20:00', '08:00', '08:00', '25:00'], days: [1, 1, 9], unit: 'stone', food: 'maybe', until: 'soon', stock: { n: -1 },
    note: ' two \n words ' });
  assert.deepEqual([c.times, c.days, c.unit, c.food, c.until, c.stock, c.note, c.off, c.past],
    [['08:00', '20:00'], [1], 'tablet', null, null, null, 'two words', false, []]);
  assert.equal(sup({ days: [0, 1, 2, 3, 4, 5, 6] }).days, null, 'all seven is every day');
  assert.equal(sup({ name: '  ' }), null);
  assert.deepEqual(cleanSupplement(sup()), sup(), 'cleaning twice changes nothing');
});

test('a dose has one id per supplement, day and time, so two phones make one dose', () => {
  assert.equal(doseId('s1', TODAY, '08:00'), 's1-20261212-0800');
  assert.equal(doseId('s1', TODAY, ''), 's1-20261212-any');
  assert.equal(doseId('x'.repeat(40), TODAY, '08:00'), undefined);
  assert.equal(cleanDose({ id: 'a', at: at(12), sid: 's1', time: 'x' }).day, TODAY);
  assert.equal(cleanDose({ id: 'a', at: at(12) }), null);
});

test('due: every day, some weekdays, from the day it was added to its last day, not while put aside', () => {
  assert.deepEqual(timesOn(sup(), TODAY), ['08:00']);
  assert.deepEqual(timesOn(sup({ times: [] }), TODAY), [''], 'without a time: once');
  assert.deepEqual(timesOn(sup({ days: [6] }), TODAY), ['08:00']);
  assert.deepEqual(timesOn(sup({ days: [1, 3] }), TODAY), []);
  assert.deepEqual(timesOn(sup(), '2026-11-30'), []);
  assert.deepEqual(timesOn(sup({ until: '2026-12-11' }), TODAY), []);
  assert.deepEqual(timesOn(sup({ until: TODAY }), TODAY), ['08:00']);
  assert.deepEqual(timesOn(sup({ off: true }), TODAY), []);
});

test('weekday plans hold over the days the clocks change (29 March and 25 October 2026)', () => {
  const sundays = sup({ at: new Date(2026, 0, 1, 9).getTime(), days: [0] });
  for (const month of ['03', '10']) {
    const keys = dayKeys(`2026-${month}-31`, 31);
    const due = keys.filter((k) => timesOn(sundays, k).length);
    assert.deepEqual(due.map((k) => Number(k.slice(8))), month === '03' ? [1, 8, 15, 22, 29] : [4, 11, 18, 25]);
  }
});

test('a changed plan leaves the days that are over as they were', () => {
  const before = sup({ times: ['08:00', '20:00'] });
  const after = cleanSupplement(withPast(before, { ...before, times: ['12:00'] }, TODAY));
  assert.deepEqual(timesOn(after, '2026-12-11'), ['08:00', '20:00']);
  assert.deepEqual(timesOn(after, TODAY), ['12:00']);
  const aside = cleanSupplement(withPast(after, { ...after, off: true }, '2026-12-14'));
  assert.deepEqual([timesOn(aside, '2026-12-11').length, timesOn(aside, '2026-12-13'), timesOn(aside, '2026-12-14')], [2, ['12:00'], []]);
  assert.deepEqual(withPast(before, { ...before, note: 'x' }, TODAY).past, [], 'a note is no new plan');
  const fresh = sup({ at: at(12) });
  assert.deepEqual(withPast(fresh, { ...fresh, times: ['09:00'] }, TODAY).past, [], 'added today: nothing to keep');
});

test('a day in order, by its parts, with what was taken', () => {
  const list = [sup({ id: 'a', times: ['22:00', '08:00'] }), sup({ id: 'b', at: at(2), times: [] }), sup({ id: 'c', at: at(3), times: ['08:00'] })];
  const due = dosesOn(list, [dose('a', 12), dose('c', 12, '08:00', { skipped: true }), dose('a', 11, '22:00')], TODAY);
  assert.deepEqual(due.map((d) => [d.sup.id, d.time, d.dose?.skipped ?? null]),
    [['a', '08:00', false], ['c', '08:00', true], ['a', '22:00', null], ['b', '', null]]);
  assert.deepEqual(byPart(due).map((g) => [g.part, g.doses.length]), [['morning', 2], ['bed', 1], ['any', 1]]);
  assert.deepEqual(countDay(due), { due: 4, taken: 1, skipped: 1, open: 2 });
  assert.deepEqual(dosesOn([], [], TODAY), []);
});

test('a dose of a time that is gone answers the first open one', () => {
  const due = dosesOn([sup({ times: ['09:00', '20:00'] })], [dose('s1', 12, '08:00')], TODAY);
  assert.deepEqual(due.map((d) => d.dose !== null), [true, false]);
});

test('the parts of a day', () => {
  for (const p of DAY_PARTS) assert.equal(partOf(p.time), p.id);
  assert.deepEqual(['03:59', '04:00', '10:59', '11:00', '15:00', '20:59', '21:00', ''].map(partOf),
    ['bed', 'morning', 'morning', 'noon', 'evening', 'evening', 'bed', 'any']);
});

test('regularity: taken of due; skipped counts as due; today and the first day only what was answered', () => {
  const s = sup({ at: at(8, 21) });
  const doses = [dose('s1', 9), dose('s1', 10, '08:00', { skipped: true })];
  const keys = dayKeys(TODAY, 7);
  const r = regularity([s], doses, keys, TODAY);
  assert.deepEqual([r.due, r.taken], [3, 1]);
  assert.equal(r.days.at(-1).due, 0);
  assert.deepEqual(regularity([s], [...doses, dose('s1', 12)], keys, TODAY).days.at(-1), { key: TODAY, due: 1, taken: 1 });
  assert.equal(regularity([s], [dose('s1', 8)], keys, TODAY).days.find((d) => d.key === '2026-12-08').due, 1);
  assert.deepEqual(regularity([], [], keys, TODAY).bySup, []);
});

test('the pack: what was counted less what was taken since, and how long it lasts', () => {
  const s = sup({ stock: { n: 10, at: at(10, 12), per: 2, pack: 60 } });
  assert.equal(stockLeft(sup(), []), null);
  const doses = [dose('s1', 10), dose('s1', 11), dose('s1', 12, '08:00', { skipped: true })];
  assert.equal(stockLeft(s, doses), 8, 'before the count, and skipped, take nothing off');
  assert.equal(stockDays(s, doses, TODAY), 4, 'today is answered: four days more');
  assert.equal(stockDays(sup({ stock: { n: 1, at: at(12), per: 2 } }), [], TODAY), 0);
  assert.equal(stockDays(sup({ stock: { n: 5, at: at(12), per: 1 }, until: '2026-12-14' }), [], TODAY), null, 'the plan ends first');
  assert.equal(stockDays(sup({ stock: { n: 5, at: at(12), per: 1 }, off: true }), [], TODAY), null);
  assert.equal(stockDays(sup({ stock: { n: 2, at: at(12), per: 1 }, days: [6] }), [], TODAY), 14, 'weekly: two Saturdays');
  assert.equal(stockDays(sup({ stock: { n: 5, at: at(12), per: 1 } }), [], TODAY), 5, 'today still open: today and four more');
  assert.equal(stockDays(sup({ stock: { n: 0, at: at(12), per: 1 }, days: [2] }), [], TODAY), 0, 'empty, the next dose is on Tuesday');
  assert.equal(stockLeft(sup({ stock: { n: 1, at: at(1, 1), per: 1 } }), [dose('s1', 10), dose('s1', 11)]), 0, 'never below nothing');
  assert.deepEqual(lowStock([s], doses, TODAY, 7).map((x) => [x.left, x.days]), [[8, 4]]);
  assert.deepEqual(lowStock([s], doses, TODAY, 3), []);
});

test('names mean one nutrient in English, French and German; a mix means none', () => {
  const names = { vitD: ['Vitamin D', 'Vitamine D3', 'cholecalciferol'], vitB12: ['Vitamin B12', 'B 12'], folate: ['Folic acid', 'Acide folique', 'Folsäure'],
    iron: ['Iron', 'Fer', 'Eisen'], iodine: ['Iodine', 'Iode', 'Jod'], zinc: ['Zinc', 'Zink'], magnesium: ['Magnésium', 'Magnesium citrate'],
    manganese: ['Manganese', 'Mangan'], omega3: ['Omega-3', 'Oméga 3'], vitE: ['Vitamine E'], selenium: ['Sélénium', 'Selen'] };
  for (const [id, list] of Object.entries(names)) for (const n of list) assert.equal(nutrientOf(n), id, n);
  for (const n of ['Multivitamin', 'Vitamin D3 + K2', 'Vitamin B complex', 'Creatine', '', null]) assert.equal(nutrientOf(n), null, String(n));
});

test('amounts in a nutrient unit: weights, IU only for vitamin D, never a tablet', () => {
  assert.equal(inNutrientUnit('vitD', 1000, 'IU'), 25);
  assert.equal(inNutrientUnit('vitD', 0.025, 'mg'), 25);
  assert.equal(inNutrientUnit('magnesium', 0.3, 'g'), 300);
  assert.equal(inNutrientUnit('vitE', 400, 'IU'), null);
  assert.equal(inNutrientUnit('zinc', 1, 'tablet'), null);
  assert.equal(inNutrientUnit('zinc', null, 'mg'), null);
});

test('EFSA: the adult levels, as published (upper levels v11, August 2025)', () => {
  const upper = { vitA: 3000, vitD: 100, vitE: 300, vitB6: 12, folate: 1000, calcium: 2500, magnesium: 250, zinc: 25, iodine: 600,
    selenium: 255, copper: 5, molybdenum: 600, iron: 40, manganese: 8 };
  for (const [id, n] of Object.entries(NUTRIENTS)) assert.equal(n.upper, upper[id] ?? null, id);
  assert.deepEqual(Object.keys(NUTRIENTS).filter((id) => NUTRIENTS[id].safe), ['iron', 'manganese']);
  assert.deepEqual(Object.keys(NUTRIENTS).filter((id) => NUTRIENTS[id].scope), ['folate', 'magnesium']);
  assert.deepEqual(refOf('vitC', 'female'), { low: 95, high: 95 });
  assert.deepEqual(refOf('vitC'), { low: 95, high: 110 });
  assert.equal(refOf('nothing'), null);
  for (const url of Object.values(EFSA_LINKS)) assert.match(url, /^https:\/\/www\.efsa\.europa\.eu\//);
});

test('above an upper level: the sum of the list, as a daily average; never under 18', () => {
  const one = sup({ dose: 2000, unit: 'IU', times: ['08:00', '20:00'] });
  assert.equal(dailyAmounts([one], TODAY).get('vitD'), 100);
  assert.deepEqual(aboveUpper([one], TODAY), [], 'at the level is not above it');
  const both = [one, sup({ id: 's2', name: 'Vitamine D3', dose: 10 })];
  assert.deepEqual(aboveUpper(both, TODAY), [{ id: 'vitD', amount: 110, upper: 100, unit: 'µg', safe: false }]);
  assert.deepEqual(aboveUpper(both, TODAY, { minor: true }), []);
  assert.deepEqual(aboveUpper([{ ...both[0], off: true }, both[1]], TODAY), [], 'put aside does not count');
  assert.deepEqual(aboveUpper([sup({ dose: 500, unit: 'µg', days: [1] })], TODAY), [], 'once a week counts a seventh');
  assert.equal(aboveUpper([sup({ name: 'Iron', dose: 45, unit: 'mg' })], TODAY)[0].safe, true);
});

test('reminders: one slot per time, weekdays and end, none twice at a time; none for what is put aside or over', () => {
  const slots = reminderSlots([sup(), sup({ id: 's2', name: 'Zinc', times: ['08:00', '20:00'] }), sup({ id: 's3', name: 'Iron', times: [], days: [1] }),
    sup({ id: 's4', name: 'Old', until: '2026-12-01' }), sup({ id: 's5', name: 'Off', off: true })], TODAY);
  assert.deepEqual(slots.map((s) => [s.time, s.days, s.names]), [['08:00', null, ['Vitamin D', 'Zinc', 'Iron']], ['20:00', null, ['Zinc']]]);
  const apart = reminderSlots([sup({ until: '2026-12-20' }), sup({ id: 's2', name: 'Zinc', days: [1, 3] }), sup({ id: 's3', name: 'Iron', days: [1] })], TODAY);
  assert.deepEqual(apart.map((s) => [s.days, s.until, s.names]), [[null, '2026-12-20', ['Vitamin D']], [[1, 3], null, ['Zinc', 'Iron']]]);
});

test('settings: safe defaults', () => {
  assert.deepEqual(validateSupplementsSettings(null), { ...SUPPLEMENTS_DEFAULTS });
  assert.deepEqual(validateSupplementsSettings({ lowStock: false, lowDays: 5 }), { lowStock: false, lowDays: 7 });
  for (const n of LOW_DAYS) assert.equal(validateSupplementsSettings({ lowDays: n }).lowDays, n);
});

test('the files are in the app shell; units and parts have a name in the three languages', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['js/core/supplements.js', 'js/core/supplements-settings.js', 'js/core/nutrients.js', 'js/ui/supplements-sheets.js',
    'js/ui/supplements-words.js', 'js/ui/views/supplements.js', 'js/ui/tiles/supplements-tile.js', 'css/supplements.css']) {
    assert.ok(sw.includes(`'./${f}'`), f);
  }
  for (const lang of ['en', 'fr', 'de']) {
    const text = readFileSync(new URL(`../js/i18n/${lang}.js`, import.meta.url), 'utf8');
    const keys = [...DOSE_UNITS.map((u) => `supp.unitName.${u}`), ...DAY_PARTS.map((p) => `supp.part.${p.id}`), 'supp.part.any',
      ...Object.keys(NUTRIENTS).filter((id) => NUTRIENTS[id].upper !== null).map((id) => `supp.nut.${id}`)];
    for (const k of keys) assert.ok(text.includes(`'${k}': '`), `${lang} ${k}`);
  }
  assert.equal(dayKey(at(12)), TODAY);
});
