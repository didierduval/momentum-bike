// What EFSA says about the common vitamins and minerals (4.0, docs/health/supplements.md): a day's reference intake and
// the upper level for adults, which of them a supplement's name means (English, French, German), and an amount in a
// nutrient's unit. Information, not advice: nothing here tells a rider to take anything. Pure.
// Sources, read on 12 Dec 2026:
//   ref    EFSA, Dietary Reference Values for nutrients: Summary report (2017), tables 2, 5, 7, 9, 11, adults (PRI or AI)
//   upper  EFSA, Overview on Tolerable Upper Intake Levels, version 11 (August 2025), tables 1–3, adults

/** A value for men and one for women; [low, high]: a range. */
const both = (men, women = men) => Object.freeze({ men, women });

/**
 * id → { unit, ref: { men, women }, upper, safe, scope }: `upper` the highest daily intake (null: EFSA set none), `safe`
 * true where it is a "safe level of intake" and no UL, `scope` 'supp' where it counts what is added only, not food.
 */
export const NUTRIENTS = Object.freeze({
  vitA: { unit: 'µg', ref: both(750, 650), upper: 3000 },
  vitB2: { unit: 'mg', ref: both(1.6), upper: null },
  vitB5: { unit: 'mg', ref: both(5), upper: null },
  vitB6: { unit: 'mg', ref: both(1.7, 1.6), upper: 12 },
  biotin: { unit: 'µg', ref: both(40), upper: null },
  folate: { unit: 'µg', ref: both(330), upper: 1000, scope: 'supp' },
  vitB12: { unit: 'µg', ref: both(4), upper: null },
  vitC: { unit: 'mg', ref: both(110, 95), upper: null },
  vitD: { unit: 'µg', ref: both(15), upper: 100 },
  vitE: { unit: 'mg', ref: both(13, 11), upper: 300 },
  vitK: { unit: 'µg', ref: both(70), upper: null },
  calcium: { unit: 'mg', ref: both([950, 1000]), upper: 2500 },
  magnesium: { unit: 'mg', ref: both(350, 300), upper: 250, scope: 'supp' },
  zinc: { unit: 'mg', ref: both([9.4, 16.3], [7.5, 12.7]), upper: 25 },
  iron: { unit: 'mg', ref: both(11, [11, 16]), upper: 40, safe: true },
  iodine: { unit: 'µg', ref: both(150), upper: 600 },
  selenium: { unit: 'µg', ref: both(70), upper: 255 },
  copper: { unit: 'mg', ref: both(1.6, 1.3), upper: 5 },
  manganese: { unit: 'mg', ref: both(3), upper: 8, safe: true },
  molybdenum: { unit: 'µg', ref: both(65), upper: 600 },
  potassium: { unit: 'mg', ref: both(3500), upper: null },
  omega3: { unit: 'mg', ref: both(250), upper: null },
});

/** Where the numbers come from (the page links them). */
export const EFSA_LINKS = Object.freeze({
  ref: 'https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf',
  upper: 'https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf',
});

/** IU in one µg of vitamin D (EFSA: 1 µg = 40 IU). */
export const IU_PER_UG_D = 40;

/** "Vitamin D", "vitamines D", "VitaminD", "Vit. D" — and "vitamine" is no vitamin E. */
const vit = (letter) => `\\bvit(?:amin(?:es|en|e|s)?\\.? |amin(?!e\\b)|\\.? ?)${letter}`;
/** Names by nutrient, tested on text in lower case without accents and hyphens. */
const NAMES = Object.freeze([
  ['vitA', new RegExp(`${vit('a')}\\b(?! (?:z|a z|to z|bis z)\\b)|\\bretinol`)],
  ['vitB2', /\bb ?2\b|\briboflavin/],
  ['vitB5', /\bb ?5\b|\bpantothen/],
  ['vitB6', /\bb ?6\b|\bpyridoxin/],
  ['biotin', /\bb ?[78]\b|\bbiotin/],
  ['folate', /\bb ?9\b|\bfolic\b|\bfolique\b|\bfolsaure\b|\bfolate?s?\b/],
  ['vitB12', /\bb ?12\b|cobalamin/],
  ['vitC', new RegExp(`${vit('c')}\\b|\\bascorbi`)],
  ['vitD', new RegExp(`${vit('d')} ?[23]?\\b|\\bd3\\b|\\bch?olecalciferol`)],
  ['vitE', new RegExp(`${vit('e')}\\b|\\btocopherol`)],
  ['vitK', new RegExp(`${vit('k')} ?[12]?\\b|\\bk2\\b`)],
  ['calcium', /\b[ck]al[cz]ium/],
  ['magnesium', /\bmagnesium/],
  ['zinc', /\bzin[ck]/],
  ['iron', /\biron\b|\bfer\b|\beisen/],
  ['iodine', /\biod(e|ine)?\b|iodid|iodur|jod/],
  ['selenium', /\bselen/],
  ['copper', /\bcopper\b|\bcuivre\b|\bkupfer/],
  ['manganese', /\bmangan/],
  ['molybdenum', /\bmolybd/],
  ['potassium', /\bpotassium\b|\bkalium/],
  ['omega3', /\bomega ?-? ?3|\bfish oil|\bfischol|\bhuile de poisson|\bepa\b|\bdha\b/],
]);
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s\-\u2010-\u2015]+/g, ' ');
/** Two vitamins by their letters ("Vitamin A+E", "vitamin D and K"): a mix. */
const MIX = new RegExp(`${vit('[a-k]')}\\d{0,2} ?(?:[+&/,]|and|und|et) ?(?:${vit('')})?[a-k]\\d{0,2}\\b`);
/** The salts a mineral is sold as: a weight beside one is the salt's as often as the mineral's. */
const SALT = /gluconat|picolinat|glycinat|citrat|ox[iy]d|chlorid|chlorur|sul(?:f|ph)at|carbonat|aspartat|malat|orotat|taurat|lactat|fumarat|threonat/;

/** Whether a name is a mineral's salt ("Zinc gluconate"). @param {unknown} name */
export const isSalt = (name) => SALT.test(plain(name));

/** The one nutrient a name means; null for none, or for a mix of several. @param {unknown} name @returns {string|null} */
export function nutrientOf(name) {
  const text = plain(name);
  if (MIX.test(text)) return null;
  const hits = NAMES.filter(([, re]) => re.test(text)).map(([id]) => id);
  return hits.length === 1 ? hits[0] : null;
}

/** An amount in a nutrient's own unit, or null when it cannot be told (a tablet, IU of another vitamin). */
export function inNutrientUnit(id, dose, unit) {
  const n = NUTRIENTS[id];
  if (!n || typeof dose !== 'number' || !(dose > 0)) return null;
  if (unit === 'IU') return id === 'vitD' ? dose / IU_PER_UG_D : null;
  const ug = { g: 1e6, mg: 1e3, 'µg': 1 }[unit];
  return ug ? (dose * ug) / (n.unit === 'mg' ? 1e3 : 1) : null;
}

/** An adult's reference intake a day: { low, high } in the nutrient's unit (both sexes' range when it is not given). */
export function refOf(id, sex = null) {
  const ref = NUTRIENTS[id]?.ref;
  if (!ref) return null;
  const all = (sex === 'male' ? [ref.men] : sex === 'female' ? [ref.women] : [ref.men, ref.women]).flat();
  return { low: Math.min(...all), high: Math.max(...all) };
}
