// Makes js/core/food-list.js, the food tracker's built-in list (4.0, docs/health/food.md), from tools/food-picks.txt and
// two official tables, read once and never saved: CIQUAL 2025 (ANSES, CC BY 4.0, the XML on Zenodo,
// doi 10.5281/zenodo.17550133) and BLS 4.0 (Max Rubner-Institut, CC BY 4.0, the pages of blsdb.de,
// doi 10.25826/Data20251217-134202-0).  Run it only when the picks change (about 70 MB are read):
//   curl -s https://zenodo.org/api/records/17550133/files/compo_2025_11_03.xml/content | node tools/make-food-list.mjs
// (Zenodo turns Node's own fetch away, so the XML comes through a pipe.)
// Values per 100 g as the tables give them (EU rules: protein N × 6.25, kcal with fibre); "< x" and "traces" become 0,
// "-" (not measured) null. An `r` food is the sum of its ingredients' shares; what is missing to 1 is water.

import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const BLS = 'https://www.blsdb.de/food?foodId=';
const CONST = { 328: 'kcal', 25003: 'protein', 31000: 'carbs', 40000: 'fat', 34100: 'fiber', 32000: 'sugar', 10004: 'salt', 25000: 'jones' };
const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'salt'];
const here = new URL('.', import.meta.url);

const picks = (await readFile(new URL('food-picks.txt', here), 'utf8')).split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#')).map((l) => l.split(';').map((s) => s.trim()));
const need = new Set(picks.flatMap(([code]) => code.match(/[cb]\d+/g) ?? []));
const values = new Map();

/** A table's number: '12,8' → 12.8, '< 0,5' and 'traces' → 0, '-' → null. */
const num = (s) => (/^(&lt;|<|traces)/.test(s) ? 0 : /^\d/.test(s) ? Number(s.replace(',', '.')) : null);

async function readCiqual() {
  let food = null;
  let key = null;
  for await (const line of createInterface({ input: process.stdin })) {
    const m = /<(alim_code|const_code|teneur)> *(.*?) *<\//.exec(line);
    if (!m) continue;
    if (m[1] === 'alim_code') food = `c${m[2]}`;
    else if (m[1] === 'const_code') key = CONST[m[2]] ?? null;
    else if (key && need.has(food)) values.set(food, { ...values.get(food), [key]: num(m[2]) });
  }
}

async function readBls(id) {
  const res = await fetch(`${BLS}${id.slice(1)}`);
  if (!res.ok) throw new Error(`BLS ${id}: HTTP ${res.status}`);
  const text = (await res.text()).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const table = text.slice(text.indexOf('Nährstoffgehalt pro 100 g'));
  const read = (label, unit) => {
    const m = new RegExp(`${label} ([\\d.]+) ${unit}\\b`).exec(table);
    return m ? Number(m[1]) : null;
  };
  values.set(id, { kcal: read('Energie \\(Kilokalorien\\)', 'kcal'), protein: read('Protein \\(Nx6,25\\)', 'g'), fat: read('Fett', 'g'),
    carbs: read('Kohlenhydrate, verfügbar', 'g'), fiber: read('Ballaststoffe, gesamt', 'g'),
    sugar: read('Zucker \\(Mono- und Disaccharide\\), gesamt', 'g'), salt: read('Salz \\(Natriumchlorid\\)', 'g') });
}

const recipe = (text) => {
  const parts = text.split('+').map((p) => p.split('*')).map(([code, share]) => [values.get(code), Number(share)]);
  return Object.fromEntries(KEYS.map((k) => [k, parts.reduce((s, [v, share]) => s + (v[k] ?? 0) * share, 0)]));
};

await readCiqual();
for (const id of [...need].filter((x) => x[0] === 'b')) await readBls(id);
const rows = picks.map(([code, amount, en, fr, de, words = '']) => {
  const [id, ingredients] = code.split('=');
  const v = ingredients ? recipe(ingredients) : values.get(id);
  if (!v || v.kcal === null) throw new Error(`${code} ${en}: no energy in the table`);
  const n = { ...v, protein: v.protein ?? v.jones ?? null };
  const at = 4 * ((n.protein ?? 0) + (n.carbs ?? 0)) + 9 * (n.fat ?? 0) + 2 * (n.fiber ?? 0);
  if (Math.abs(at - n.kcal) > Math.max(15, n.kcal * 0.12)) console.log(`check ${id} ${en}: ${n.kcal} kcal, ${Math.round(at)} from its nutrients`);
  const cells = KEYS.map((k) => (n[k] === null || n[k] === undefined ? '' : String(Number(n[k].toFixed(k === 'kcal' ? 0 : k === 'salt' ? 2 : 1)))));
  return [id, amount, en, fr, de, words, ...cells].join(';');
});
if (new Set(rows.map((r) => r.split(';')[0])).size !== rows.length) throw new Error('a food is listed twice');
if (rows.some((r) => /[`\\$]/.test(r))) throw new Error('a name has a character the file cannot hold');

await writeFile(new URL('../js/core/food-list.js', here), `// The food tracker's built-in list (4.0, docs/health/food.md): ${rows.length} everyday foods in English, French and German with
// energy and nutrients per 100 g (drinks: per 100 ml). Made by tools/make-food-list.mjs, not by hand, from
// CIQUAL 2025 (ANSES, CC BY 4.0, ids c…) and BLS 4.0 (Max Rubner-Institut, CC BY 4.0, ids b…); ids r… are worked out from
// ingredients of these tables. Loaded only when a food is looked up (dynamic import); js/core/food-search.js reads it.
// A line: id; usual amount ('150p' a piece, '150' a portion in g, '250m' one in ml); en; fr; de; other words;
// kcal; protein; carbs; fat; fibre; sugar; salt (g; empty: not known).

export const FOOD_LIST = \`
${rows.join('\n')}
\`;
`);
console.log(`${rows.length} foods written`);
