// The English dictionary as source text (2.0 S0; ARCHITECTURE §10 D40, PLAN §1.0 merge rule 4, §6.1). STRINGS is one
// object literal, where a key written twice silently keeps the second text, so this reads js/i18n/en.js itself: every
// key once; the per-package blocks opened and closed in order, each with its owner's namespaces only (the "Key
// blocks" list at their head: the longest prefix decides); no literal "kg" or "lb" in a 2.x block (loads go through
// format.fmtLoad, tested here too) and no 2.x namespace outside its block. Also: js/ui/strings.js re-exports the
// same object, and the dev-only pseudo-locale (dev/pseudo-locale.js and its hook in strings.js). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS, pseudoLocaleWanted, setPseudoLocale, speech, t, tList, tParts } from '../js/ui/strings.js';
import { fmtLoad } from '../js/core/format.js';
import { PSEUDO_RULES, pseudo, pseudoLength } from '../dev/pseudo-locale.js';

const SRC = readFileSync(new URL('../js/i18n/en.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Namespaces no 1.5.0 key used: only their 2.x block may hold them (frozen at 2.0 S0). */
const NEW_IN_2_0 = Object.freeze(['ex.', 'sw.', 'equip.', 'band.', 'exc.', 'sp.', 'run.', 'fig.', 'wt.', 'wp.', 'new.',
  'ssum.', 'str.', 'wopt.']);
const KEY_LINE = /^\s*(['"])((?:\\.|(?!\1).)+)\1\s*:/;
const OPEN = /^\s*\/\/ ── (\d+\.\d+) · ([A-Z]\d*) (.+?) ──\s*$/;
const CLOSE = /^\s*\/\/ ── end ([A-Z]\d*) ──\s*$/;
const OWNER_LINE = /^\s*\/\/ {3}([A-Z]\d*)\s{2,}(\S.*)$/;
const UNIT_WORD = /(^|[^A-Za-z])(kg|lb)s?(?![A-Za-z])/i;

/**
 * Reads a dictionary's source: its keys (with line and block), its blocks and the namespace owners.
 * @param {string} src
 */
export function parseDictionary(src) {
  const lines = src.split('\n');
  const start = lines.findIndex((l) => /^export const STRINGS = Object\.freeze\(\{\s*$/.test(l));
  const end = lines.lastIndexOf('});');
  const keys = [];
  const blocks = [];
  const owners = new Map();
  const problems = [];
  if (start < 0 || end < start) return { keys, blocks, owners, problems: ['no STRINGS literal'] };
  let open = null;
  let inOwners = false;
  for (let i = start + 1; i < end; i += 1) {
    const line = lines[i];
    if (/^\s*\/\/ Namespaces in \d+\.\d+:\s*$/.test(line)) { inOwners = true; continue; }
    const own = inOwners ? OWNER_LINE.exec(line) : null;
    if (own) {
      if (owners.has(own[1])) problems.push(`${own[1]} listed twice`);
      owners.set(own[1], own[2].trim().split(/\s+/));
      continue;
    }
    inOwners = false;
    const o = OPEN.exec(line);
    if (o) {
      if (open) problems.push(`line ${i + 1}: block ${o[2]} opens inside block ${open.pkg}`);
      if (blocks.some((b) => b.pkg === o[2])) problems.push(`line ${i + 1}: a second block ${o[2]}`);
      open = { release: o[1], pkg: o[2], name: o[3], from: i + 1, to: null };
      blocks.push(open);
      continue;
    }
    const c = CLOSE.exec(line);
    if (c) {
      if (!open || open.pkg !== c[1]) problems.push(`line ${i + 1}: "end ${c[1]}" closes ${open ? open.pkg : 'nothing'}`);
      else open.to = i + 1;
      open = null;
      continue;
    }
    if (/^\s*\/\/ ── /.test(line) && !/Key blocks of/.test(line)) problems.push(`line ${i + 1}: a block marker out of form`);
    const k = KEY_LINE.exec(line);
    if (k) keys.push({ key: k[2], line: i + 1, block: open ? open.pkg : null });
  }
  if (open) problems.push(`block ${open.pkg} is never closed`);
  return { keys, blocks, owners, problems };
}

/** The owner of a key by the longest listed prefix, or null. */
function ownerOf(key, owners) {
  let best = null;
  for (const [pkg, prefixes] of owners) {
    for (const p of prefixes) if (key.startsWith(p) && (!best || p.length > best.prefix.length)) best = { pkg, prefix: p };
  }
  return best?.pkg ?? null;
}

/**
 * Every rule of this file on a dictionary source and its object: [] when it is sound.
 * @param {string} src
 * @param {Record<string, string>} strings
 */
export function dictionaryProblems(src, strings) {
  const { keys, blocks, owners, problems } = parseDictionary(src);
  const out = [...problems];
  const seen = new Map();
  for (const { key, line } of keys) {
    if (seen.has(key)) out.push(`${key} written twice (lines ${seen.get(key)} and ${line})`);
    else seen.set(key, line);
  }
  if (seen.size !== Object.keys(strings).length) out.push(`${seen.size} key lines for ${Object.keys(strings).length} keys`);
  const prefixOwner = new Map();
  for (const [pkg, prefixes] of owners) {
    for (const p of prefixes) {
      if (!p.endsWith('.')) out.push(`${pkg}: namespace ${p} must end with "."`);
      if (prefixOwner.has(p)) out.push(`${p} belongs to ${prefixOwner.get(p)} and ${pkg}`);
      prefixOwner.set(p, pkg);
    }
  }
  for (const b of blocks) if (!owners.has(b.pkg)) out.push(`block ${b.pkg} has no namespaces in the list`);
  for (const { key, block } of keys) {
    if (block) {
      const owner = ownerOf(key, owners);
      if (owner !== block) out.push(`${key} in block ${block} belongs to ${owner ?? 'no package'}`);
      const v = strings[key];
      if (typeof v === 'string' && UNIT_WORD.test(v)) out.push(`${key}: a literal kg / lb (use format.fmtLoad)`);
    } else if (NEW_IN_2_0.some((p) => key.startsWith(p))) {
      out.push(`${key} is outside its block`);
    }
  }
  return out;
}

// ---- the dictionary -------------------------------------------------------------------------------------------------

test('js/i18n/en.js: every key once, every block closed, every key in its owner\'s block, no kg / lb in a block', () => {
  assert.deepEqual(dictionaryProblems(SRC, EN), []);
});

test('the 2.0 blocks: F1, F3, F4, H4, H5, H8, H9, H10 in merge order, each naming its UX §9 table', () => {
  const { blocks, owners } = parseDictionary(SRC);
  assert.deepEqual(blocks.map((b) => b.pkg), ['F1', 'F3', 'F4', 'H4', 'H5', 'H8', 'H9', 'H10']);
  for (const b of blocks) {
    assert.equal(b.release, '2.0', b.pkg);
    assert.match(b.name, /\(UX §9\.\d+(\.\d+)?(, §9\.\d+(\.\d+)?)*\)$/, `${b.pkg} names its §9 table`);
    assert.ok(b.to > b.from, `${b.pkg} is closed after it opens`);
  }
  assert.deepEqual([...owners.keys()], ['F1', 'F3', 'F4', 'H4', 'H5', 'H8', 'H9', 'H10']);
  // the plan's namespaces (PLAN §1.0 rule 4, §1.1, §3.14)
  for (const [pkg, ns] of [['F1', ['ex.', 'sw.', 'equip.', 'band.color.', 'band.level.', 'exc.area.']], ['F3', ['sp.say.']],
    ['F4', ['fig.']], ['H8', ['sp.']], ['H9', ['wt.', 'wp.', 'exc.', 'new.']], ['H10', ['ssum.', 'hist.', 'prog.']]]) {
    for (const p of ns) assert.ok(owners.get(pkg).includes(p), `${pkg} owns ${p}`);
  }
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8');
  for (const b of blocks) {
    for (const [, sec] of b.name.matchAll(/§(9\.\d+(?:\.\d+)?)/g)) {
      assert.match(ux, new RegExp(`\\n#{3,4} ${sec.replace('.', '\\.')} `), `UX_SPEC has §${sec} for ${b.pkg}`);
    }
  }
});

test('the check has teeth: a duplicate, a stray namespace, a key of another block, a kg literal, a broken block', () => {
  const src = (body) => `export const STRINGS = Object.freeze({\n  'a.b': 'x',\n${body}\n});\n`;
  const head = '  // Namespaces in 2.0:\n  //   F1   ex. sw.\n  //   H9   wt.\n';
  const probs = (body, strings) => dictionaryProblems(src(head + body), { 'a.b': 'x', ...strings });
  assert.deepEqual(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.a.name': 'Push-up',\n  // ── end F1 ──",
    { 'ex.a.name': 'Push-up' }), []);
  assert.ok(probs("  'a.b': 'y',", {}).some((p) => /a\.b written twice/.test(p)));
  assert.ok(probs("  'ex.c': 'z',", { 'ex.c': 'z' }).some((p) => /outside its block/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'wt.x': 'Tab',\n  // ── end F1 ──", { 'wt.x': 'Tab' })
    .some((p) => /wt\.x in block F1 belongs to H9/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.l': '{n} kg',\n  // ── end F1 ──", { 'ex.l': '{n} kg' })
    .some((p) => /literal kg/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.l': 'a 12lb bell',\n  // ── end F1 ──", { 'ex.l': 'a 12lb bell' })
    .some((p) => /literal kg/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.d': 'Dead bug',", { 'ex.d': 'Dead bug' })
    .some((p) => /never closed/.test(p)));
  assert.ok(probs("  // ── 2.0 · H4 Data (UX §9.9) ──\n  // ── end H4 ──", {}).some((p) => /H4 has no namespaces/.test(p)));
  assert.ok(probs('  plain: \'x\',', { plain: 'x' }).some((p) => /1 key lines for 2 keys/.test(p)), 'a key not on its line');
  assert.ok(probs('  // ── 2.0 · F1 Content (UX §9.20)', {}).some((p) => /out of form/.test(p)));
});

test('js/ui/strings.js re-exports the dictionary of js/i18n/en.js (the same object, frozen)', () => {
  assert.equal(STRINGS, EN);
  assert.ok(Object.isFrozen(EN));
  assert.equal(STRINGS['tab.workouts'], 'Workouts');
  assert.ok(Object.keys(EN).length >= 1773, 'the 1,772 keys of 1.5.0 and the fifth tab');
});

test('en.js is data only: no import, no Intl, no DOM, nothing computed at import time', () => {
  const code = SRC.split('\n').filter((l) => !/^\s*\/\//.test(l))
    .map((l) => l.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, "''").replace(/\/\/.*$/, '')).join('\n');
  assert.doesNotMatch(code, /^\s*import\b/m);
  assert.doesNotMatch(code, /\bIntl\b|\bdocument\b|\bwindow\b|\bnavigator\b|localStorage/);
  assert.equal(code.match(/^export /gm).length, 1, 'one export: STRINGS');
});

// ---- loads ----------------------------------------------------------------------------------------------------------

test('fmtLoad: the one way a load is printed (kg, lb, a pair), never a literal unit in a template', () => {
  assert.equal(fmtLoad(8), '8 kg');
  assert.equal(fmtLoad(2.5), '2.5 kg');
  assert.equal(fmtLoad(12.25), '12.3 kg');
  assert.equal(fmtLoad(8, 'metric', { pair: true }), '2 × 8 kg');
  assert.equal(fmtLoad(8, 'imperial'), '17.6 lb');
  assert.equal(fmtLoad(2.26796185, 'imperial'), '5 lb', 'a 5 lb step stored in kg reads back whole');
  assert.equal(fmtLoad(10, 'imperial', { pair: true }), '2 × 22 lb');
  assert.equal(fmtLoad(0), '0 kg');
  for (const bad of [null, undefined, NaN, -1, '8', Infinity]) assert.equal(fmtLoad(bad), '--', String(bad));
  // why: the imperial swap relabels a literal kg without converting the number
  assert.equal(t('unit.kg', { units: 'imperial' }), 'kg', 'unit names are never swapped');
});

// ---- the pseudo-locale (dev only) -------------------------------------------------------------------------------------

test('pseudo-locale: stretched by length, accented, wrapped in ⟦ ⟧, the engine\'s syntax and unit words kept', () => {
  assert.deepEqual([PSEUDO_RULES.short, PSEUDO_RULES.medium], [10, 20]);
  assert.equal(pseudoLength(4), 8);
  assert.equal(pseudoLength(10), 20);
  assert.equal(pseudoLength(15), 24);
  assert.equal(pseudoLength(40), 54);
  assert.equal(pseudo('Ride'), '⟦Ŕíďéẋẋẋẋ⟧');
  const tpl = '{value} of {goal} min[ · avg {bpm} bpm] **Done**';
  const out = pseudo(tpl);
  assert.ok(out.startsWith('⟦') && out.endsWith('⟧'));
  assert.deepEqual(out.match(/\{[a-z]+\}|\[|\]|\*\*/gi), tpl.match(/\{[a-z]+\}|\[|\]|\*\*/gi), 'syntax untouched');
  assert.match(out, / min\[/, 'unit words untouched');
  assert.match(out, / bpm\]/);
  assert.equal(pseudo(''), '', 'a silent string stays silent');
  const literal = Array.from(tpl.replace(/\{[a-z]+\}|\[|\]|\*\*/gi, '')).length;
  assert.equal(Array.from(out).length - 2 - (tpl.length - literal), pseudoLength(literal));
});

test('pseudo-locale hook: only ?lang=qps on a dev host; t() and tParts() pass through it, speech never', () => {
  const loc = (hostname, search) => ({ hostname, search });
  for (const host of ['localhost', '127.0.0.1', '[::1]', 'app.localhost', 'momentum.test']) {
    assert.equal(pseudoLocaleWanted(loc(host, '?lang=qps')), true, host);
    assert.equal(pseudoLocaleWanted(loc(host, '?lang=fr')), false, host);
  }
  for (const host of ['user.github.io', 'localhost.example.com', 'test.example.org', '']) {
    assert.equal(pseudoLocaleWanted(loc(host, '?lang=qps')), false, host);
  }
  assert.equal(pseudoLocaleWanted(undefined), false, 'Node: no location');
  assert.equal(pseudoLocaleWanted(null), false);
  try {
    setPseudoLocale(pseudo);
    assert.equal(t('tab.ride'), '⟦Ŕíďéẋẋẋẋ⟧');
    assert.match(t('week.done', { value: 162, goal: 150 }), /^⟦.*162.*150 min.*⟧$/u, 'values are not stretched');
    assert.ok(tParts('resume.link', { countdown: '4:51' }).some((p) => p.bold && p.text.includes('Ŕ')));
    assert.equal(tList('laps.col').length, 6, 'lists still split');
    assert.equal(speech('cue.start'), 'Ride started.', 'the voice never speaks the pseudo-locale');
    assert.equal(t('no.such.key'), 'no.such.key', 'a missing key stays bare');
  } finally {
    setPseudoLocale(null);
  }
  assert.equal(t('tab.ride'), 'Ride');
  setPseudoLocale('not a function');
  assert.equal(t('tab.ride'), 'Ride');
});

test('the pseudo-locale is dev-only: not precached, never linked, loaded by strings.js on a dev host only', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sw, /['"]\.\/dev\//, 'no dev/ file in PRECACHE');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(index, /pseudo-locale|lang=qps/);
  const strings = readFileSync(new URL('../js/ui/strings.js', import.meta.url), 'utf8');
  assert.match(strings, /if \(pseudoLocaleWanted\(\)\) \{\n {2}try \{\n {4}setPseudoLocale\(\(await import\('\.\.\/\.\.\/dev\/pseudo-locale\.js'\)\)\.pseudo\);/);
});
