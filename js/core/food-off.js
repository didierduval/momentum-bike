// Open Food Facts (4.0, docs/health/food.md): the addresses the app asks (only the barcode or the typed words leave the
// phone) and its answers as foods. Pure: the fetching is js/ui/food-online.js. The database is under the ODbL: the app
// names it wherever its foods are shown.

import { cleanNutrition } from './food.js';

export const OFF_HOST = 'https://world.openfoodfacts.org';
export const OFF_SEARCH_HOST = 'https://search.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_en,product_name_fr,product_name_de,brands,quantity,serving_quantity,nutriments';
const SEARCH_FIELDS = 'code,product_name,brands,quantity,serving_quantity,nutriments';
const KJ_PER_KCAL = 4.184;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const numberOf = (v) => {
  const n = typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};
const textOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** A barcode as Open Food Facts writes it: 8 or 13 digits (an American 12-digit one gets its leading zero). @param {string} code */
function fullCode(code) {
  const digits = code.replace(/^0+/, '');
  return digits.padStart(digits.length > 8 ? 13 : 8, '0');
}

/** The digits of a typed or scanned barcode (fullCode), or null: 8, 12, 13 or 14 digits with a right check digit. @param {unknown} text */
export function barcodeOf(text) {
  const code = String(text ?? '').replace(/[\s-]/g, '');
  if (!/^(?:\d{8}|\d{12,14})$/.test(code)) return null;
  const digits = [...code].map(Number).reverse();
  const sum = digits.slice(1).reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[0] && /[1-9]/.test(code) ? fullCode(code) : null;
}

/** A product's address. @param {string} code */
export const productUrl = (code) => `${OFF_HOST}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`;

/** The search's address. @param {string} words @param {string} lang @param {number} [size] */
export const searchUrl = (words, lang, size = 20) => `${OFF_SEARCH_HOST}/search?q=${encodeURIComponent(words)}`
  + `&langs=${[...new Set([lang, 'en'])].join(',')}&page_size=${size}&fields=${SEARCH_FIELDS}`;

/** The older search, for when the first one does not answer. @param {string} words @param {number} [size] */
export const oldSearchUrl = (words, size = 20) => `${OFF_HOST}/cgi/search.pl?search_terms=${encodeURIComponent(words)}`
  + `&search_simple=1&action=process&json=1&page_size=${size}&fields=${SEARCH_FIELDS}`;

/** The first brand, without the language mark the search puts before it ("xx:Nordhof" → "Nordhof"). */
function brandOf(v) {
  const first = Array.isArray(v) ? v[0] : textOf(v).split(',')[0];
  return textOf(first).replace(/^[a-z]{2}:/, '');
}

/**
 * A product or search hit as a Food (js/core/food.js), or null without a name or its energy.
 * @param {unknown} p @param {string} [lang] its name in this language when it has one
 */
export function foodOfProduct(p, lang = 'en') {
  if (!isObj(p)) return null;
  const x = isObj(p.nutriments) ? p.nutriments : {};
  const name = textOf(p[`product_name_${lang}`]) || textOf(p.product_name) || textOf(p.product_name_en)
    || textOf(p.product_name_fr) || textOf(p.product_name_de);
  const kj = numberOf(x['energy-kj_100g']) ?? numberOf(x.energy_100g);
  const kcal = numberOf(x['energy-kcal_100g']) ?? (kj === null ? null : kj / KJ_PER_KCAL);
  const code = /^\d{6,14}$/.test(String(p.code ?? '')) ? fullCode(String(p.code)) : null;
  if (!name || kcal === null || kcal > 950) return null;   // pure fat has 900: more is a typing mistake
  const grams = (v) => { const g = numberOf(v); return g === null || g > 100 ? null : g; };
  const n = cleanNutrition({ kcal, protein: grams(x.proteins_100g), carbs: grams(x.carbohydrates_100g), fat: grams(x.fat_100g),
    fiber: grams(x.fiber_100g), sugar: grams(x.sugars_100g), salt: grams(x.salt_100g) });
  if (!n) return null;
  const unit = /\d\s*(?:ml|cl|dl|l|litres?|liter)\b/i.test(textOf(p.quantity)) ? 'ml' : 'g';
  const serving = numberOf(p.serving_quantity);
  const each = serving && serving >= 2 && serving <= 2000 && serving !== 100 ? { unit: 'portion', amount: Math.round(serving * 10) / 10 } : null;
  const brand = brandOf(p.brands).slice(0, 40);
  // the brand is said next to the name, unless the name already has it
  return { src: 'off', ref: code, code, name: name.slice(0, 80), brand: name.toLowerCase().includes(brand.toLowerCase()) ? '' : brand, per: 100, unit, n, each,
    usual: each ? { amount: 1, unit: 'portion' } : { amount: 100, unit } };
}

/** The product of a barcode answer, or null when it is not known or has no energy. @param {unknown} json @param {string} [lang] */
export function parseProduct(json, lang = 'en') {
  return isObj(json) && json.status !== 0 && isObj(json.product)
    ? foodOfProduct({ code: json.code, ...json.product }, lang) : null;
}

/**
 * How far an entry's energy can be trusted, the database being filled in by anyone: 0 fine, 1 none at all (water, or
 * not filled in), 2 not even half of what its protein, carbohydrates and fat make.
 */
function doubt({ n }) {
  const made = 4 * (n.protein ?? 0) + 4 * (n.carbs ?? 0) + 9 * (n.fat ?? 0);
  return made > 2 * n.kcal + 40 ? 2 : n.kcal === 0 ? 1 : 0;
}

/**
 * The foods of a search answer (`hits` of the search, `products` of the older one), each product once (by its barcode,
 * or its name, brand and energy: one spread has many jars), those with an energy that cannot be right last.
 * @param {unknown} json @param {string} [lang]
 */
export function parseSearch(json, lang = 'en') {
  const list = isObj(json) ? json.hits ?? json.products : null;
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((p) => foodOfProduct(p, lang)).filter((f) => {
    if (!f) return false;
    const keys = [f.ref, `${f.name}|${f.brand}|${f.unit}|${Math.round(f.n.kcal / 5)}`.toLowerCase()];
    if (keys.some((k) => k && seen.has(k))) return false;
    for (const k of keys) seen.add(k);
    return true;
  }).sort((a, b) => doubt(a) - doubt(b));
}
