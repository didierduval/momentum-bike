// The English dictionary as source text (2.0 S0; ARCHITECTURE §10 D40, PLAN §1.0 merge rule 4, §6.1). STRINGS is one
// object literal, where a key written twice silently keeps the second text, so this reads js/i18n/en.js itself: every
// key once; the per-package blocks opened and closed in order, each with its owner's namespaces only (the "Key
// blocks" list at their head: the longest prefix decides); no literal "kg" or "lb" in a 2.x block (loads go through
// format.fmtLoad, tested here too) and no 2.x namespace outside its block. Also: js/ui/strings.js re-exports the
// same object, and the dev-only pseudo-locale (dev/pseudo-locale.js and its hook in strings.js). 2.1 (S0): a block
// and its namespaces belong to a package of a release ("2.1 F1" is not "2.0 F1"); 2.1's blocks close with
// "end <release> · <package>"; a release's namespace list may go on under a package's first line. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS, pseudoLocaleWanted, setPseudoLocale, speech, t, tList, tParts } from '../js/ui/strings.js';
import { fmtLoad } from '../js/core/format.js';
import { PSEUDO_RULES, pseudo, pseudoLength } from '../dev/pseudo-locale.js';
import { EXERCISES_2_1, WORKOUTS_2_1 } from './exercises-2-1.mjs';

const SRC = readFileSync(new URL('../js/i18n/en.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Namespaces no 1.5.0 key used: only their 2.x block may hold them (frozen at 2.0 S0). */
const NEW_IN_2_0 = Object.freeze(['ex.', 'sw.', 'equip.', 'band.', 'exc.', 'sp.', 'run.', 'fig.', 'wt.', 'wp.', 'new.',
  'ssum.', 'str.', 'wopt.']);
/** The same for 2.1 (frozen at 2.1 S0): no key before 2.1 began with these. */
const NEW_IN_2_1 = Object.freeze(['sed.', 'picker.', 'blockmenu.', 'myex.', 'equipSheet.', 'set.sum.', 'set.strength.',
  'week.strength.', 'prog.goal.strength.', 'cel.strength.', 'explain.counting.']);
const NEW_IN_2X = Object.freeze([...NEW_IN_2_0, ...NEW_IN_2_1]);
const KEY_LINE = /^\s*(['"])((?:\\.|(?!\1).)+)\1\s*:/;
const OPEN = /^\s*\/\/ ── (\d+\.\d+) · ([A-Z]\d*) (.+?) ──\s*$/;
const CLOSE = /^\s*\/\/ ── end (?:(\d+\.\d+) · )?([A-Z]\d*) ──\s*$/;
const OWNERS_HEAD = /^\s*\/\/ Namespaces in (\d+\.\d+):\s*$/;
const OWNER_LINE = /^\s*\/\/ {3}([A-Z]\d*)\s{2,}(\S.*)$/;
const OWNER_MORE = /^\s*\/\/ {8}(\S.*)$/;
const UNIT_WORD = /(^|[^A-Za-z])(kg|lb)s?(?![A-Za-z])/i;

/**
 * Reads a dictionary's source: its keys (with line and block), its blocks and the namespace owners. A block and an
 * owner are named "<release> <package>" ('2.0 F1').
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
  let ownersOf = null;   // the release whose namespace list is being read
  let lastOwner = null;  // the package whose line a continuation line goes on
  for (let i = start + 1; i < end; i += 1) {
    const line = lines[i];
    const head = OWNERS_HEAD.exec(line);
    if (head) { ownersOf = head[1]; lastOwner = null; continue; }
    if (ownersOf) {
      const own = OWNER_LINE.exec(line);
      if (own) {
        const label = `${ownersOf} ${own[1]}`;
        if (owners.has(label)) problems.push(`${label} listed twice`);
        owners.set(label, own[2].trim().split(/\s+/));
        lastOwner = label;
        continue;
      }
      const more = lastOwner ? OWNER_MORE.exec(line) : null;
      if (more) {
        owners.get(lastOwner).push(...more[1].trim().split(/\s+/));
        continue;
      }
    }
    ownersOf = null;
    lastOwner = null;
    const o = OPEN.exec(line);
    if (o) {
      const label = `${o[1]} ${o[2]}`;
      if (open) problems.push(`line ${i + 1}: block ${label} opens inside block ${open.label}`);
      if (blocks.some((b) => b.label === label)) problems.push(`line ${i + 1}: a second block ${label}`);
      open = { release: o[1], pkg: o[2], label, name: o[3], from: i + 1, to: null };
      blocks.push(open);
      continue;
    }
    const c = CLOSE.exec(line);
    if (c) {
      // 2.0's blocks close with "end <package>", every later release's with "end <release> · <package>"
      const closes = open && open.pkg === c[2] && (c[1] ? c[1] === open.release : open.release === '2.0');
      const what = c[1] ? `${c[1]} · ${c[2]}` : c[2];
      if (!closes) problems.push(`line ${i + 1}: "end ${what}" closes ${open ? open.label : 'nothing'}`);
      else open.to = i + 1;
      open = null;
      continue;
    }
    if (/^\s*\/\/ ── /.test(line) && !/Key blocks of/.test(line)) problems.push(`line ${i + 1}: a block marker out of form`);
    const k = KEY_LINE.exec(line);
    if (k) keys.push({ key: k[2], line: i + 1, block: open ? open.label : null });
  }
  if (open) problems.push(`block ${open.label} is never closed`);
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
  for (const b of blocks) if (!owners.has(b.label)) out.push(`block ${b.label} has no namespaces in the list`);
  for (const { key, block } of keys) {
    if (block) {
      const owner = ownerOf(key, owners);
      if (owner !== block) out.push(`${key} in block ${block} belongs to ${owner ?? 'no package'}`);
      const v = strings[key];
      if (typeof v === 'string' && UNIT_WORD.test(v)) out.push(`${key}: a literal kg / lb (use format.fmtLoad)`);
    } else if (NEW_IN_2X.some((p) => key.startsWith(p))) {
      out.push(`${key} is outside its block`);
    }
  }
  return out;
}

// ---- the dictionary -------------------------------------------------------------------------------------------------

test('js/i18n/en.js: every key once, every block closed, every key in its owner\'s block, no kg / lb in a block', () => {
  assert.deepEqual(dictionaryProblems(SRC, EN), []);
});

/** Every block in order: 2.0's in its merge order, then 2.1's in its own (PLAN §1.1, §1.2: F1 → H1–H4 → H7 → H5 → H6). */
const BLOCKS = Object.freeze(['2.0 F1', '2.0 F3', '2.0 F4', '2.0 H4', '2.0 H5', '2.0 H8', '2.0 H9', '2.0 H10',
  '2.1 F1', '2.1 H7', '2.1 H5', '2.1 H6', '2.2 F1', '2.3 H1', '2.3 H2',
  '2.3 H3', '2.3 H4', '2.3 H5', '2.3 H6', '2.4 H1', '2.4 H2', '2.5 H1', '2.6 H1',
  '2.7 H1', '2.8 H1', '2.9 H1', '2.9 H2', '2.10 R1', '2.10 S1', '2.10 C1', '2.10 S2', '2.11 H1', '2.12 S1', '2.13 O1', '2.13 S1', '2.13 Y1', '2.13 P1', '2.13 M1',
  '4.20 M1', '4.20 Y1', '4.20 H1']);

test('the 2.x blocks: 2.0 F1 F3 F4 H4 H5 H8 H9 H10, then 2.1 F1 H7 H5 H6, in merge order, each naming its UX §9 table', () => {
  const { blocks, owners } = parseDictionary(SRC);
  assert.deepEqual(blocks.map((b) => b.label), BLOCKS);
  for (const b of blocks) {
    assert.match(b.name, /\(UX §9\.\d+(\.\d+)?(, §9\.\d+(\.\d+)?)*\)$/, `${b.label} names its §9 table`);
    assert.ok(b.to > b.from, `${b.label} is closed after it opens`);
  }
  assert.deepEqual([...owners.keys()], BLOCKS, 'each release lists its packages\' namespaces, in block order');
  // the plan's namespaces (PLAN §1.0 rule 4, §1.1, §1.2, §3.14)
  for (const [pkg, ns] of [['2.0 F1', ['ex.', 'sw.', 'equip.', 'band.color.', 'band.level.', 'exc.area.']],
    ['2.0 F3', ['sp.say.']], ['2.0 F4', ['fig.']], ['2.0 H8', ['sp.']], ['2.0 H9', ['wt.', 'wp.', 'exc.', 'new.']],
    ['2.0 H10', ['ssum.', 'hist.', 'prog.']],
    ['2.1 H5', ['sed.', 'picker.', 'blockmenu.', 'myex.', 'equipSheet.']], ['2.1 H6', ['set.group.', 'set.sum.']],
    ['2.1 H7', ['week.strength.', 'prog.goal.strength.', 'cel.strength.', 'explain.counting.']]]) {
    for (const p of ns) assert.ok(owners.get(pkg).includes(p), `${pkg} owns ${p}`);
  }
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8');
  for (const b of blocks) {
    for (const [, sec] of b.name.matchAll(/§(9\.\d+(?:\.\d+)?)/g)) {
      assert.match(ux, new RegExp(`\\n#{3,4} ${sec.replaceAll('.', '\\.')} `), `UX_SPEC has §${sec} for ${b.label}`);
    }
  }
});

test('2.1 F1 owns exactly the 16 exercises and 6 workouts of 2.1 (tests/exercises-2-1.mjs); 2.0 F1 keeps ex. and sw.', () => {
  const { owners } = parseDictionary(SRC);
  assert.deepEqual(owners.get('2.1 F1'), [...EXERCISES_2_1.map((x) => `ex.${x.id}.`), ...WORKOUTS_2_1.map((id) => `sw.${id}.`)]);
  const owner = (key) => {
    let best = null;
    for (const [pkg, prefixes] of owners) {
      for (const p of prefixes) if (key.startsWith(p) && (!best || p.length > best.p.length)) best = { pkg, p };
    }
    return best?.pkg ?? null;
  };
  assert.equal(owner('ex.calf-raise.name'), '2.1 F1');
  assert.equal(owner('sw.st-legs.note'), '2.1 F1');
  assert.equal(owner('ex.push-up.name'), '2.0 F1', '2.0\'s exercises stay 2.0 F1\'s');
  assert.equal(owner('ex.superman.name'), '2.8 H1', 'a 2.8 exercise is no 2.1 key: it would fail in the 2.1 block');
  assert.equal(owner('set.goals.strengthDays'), '2.1 H6', 'a new Settings row is H6\'s');
  assert.equal(owner('set.group.profile'), '2.1 H6');
  assert.equal(owner('prog.goal.strength.line'), '2.1 H7', 'the longest prefix of any release decides');
  assert.equal(owner('prog.goal.edit'), '2.0 H10');
  assert.equal(owner('equipSheet.title'), '2.1 H5');
  assert.equal(owner('equip.dumbbell'), '2.0 F1');
  // no key written before 2.1 is in a 2.1-only namespace, so a 2.1 key outside its block fails the first test
  for (const p of NEW_IN_2_1) assert.ok(owner(`${p}x`)?.startsWith('2.1 '), `${p} is a 2.1 package's`);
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
    .some((p) => /wt\.x in block 2\.0 F1 belongs to 2\.0 H9/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.l': '{n} kg',\n  // ── end F1 ──", { 'ex.l': '{n} kg' })
    .some((p) => /literal kg/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.l': 'a 12lb bell',\n  // ── end F1 ──", { 'ex.l': 'a 12lb bell' })
    .some((p) => /literal kg/.test(p)));
  assert.ok(probs("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.d': 'Dead bug',", { 'ex.d': 'Dead bug' })
    .some((p) => /never closed/.test(p)));
  assert.ok(probs("  // ── 2.0 · H4 Data (UX §9.9) ──\n  // ── end H4 ──", {}).some((p) => /2\.0 H4 has no namespaces/.test(p)));
  assert.ok(probs('  plain: \'x\',', { plain: 'x' }).some((p) => /1 key lines for 2 keys/.test(p)), 'a key not on its line');
  assert.ok(probs('  // ── 2.0 · F1 Content (UX §9.20)', {}).some((p) => /out of form/.test(p)));
  // 2.1 (S0): packages are named by their release; a later release's block closes with its release; lists go on
  const head21 = `${head}  // Namespaces in 2.1:\n  //   F1   ex.calf-raise.\n  //        sw.st-legs.\n  //   H5   sed.\n`;
  const probs21 = (body, strings) => dictionaryProblems(src(head21 + body), { 'a.b': 'x', ...strings });
  const f21 = (keys) => `  // ── 2.1 · F1 Content (UX §9.20.2) ──\n${keys}\n  // ── end 2.1 · F1 ──`;
  assert.deepEqual(probs21(f21("  'ex.calf-raise.name': 'Calf raise',\n  'sw.st-legs.name': 'Legs and glutes',"),
    { 'ex.calf-raise.name': 'Calf raise', 'sw.st-legs.name': 'Legs and glutes' }), [], 'a continuation line counts');
  assert.ok(probs21(f21("  'ex.push-up.cue.4': 'More.',"), { 'ex.push-up.cue.4': 'More.' })
    .some((p) => /ex\.push-up\.cue\.4 in block 2\.1 F1 belongs to 2\.0 F1/.test(p)), 'another release\'s namespace');
  assert.ok(probs21("  // ── 2.0 · F1 Content (UX §9.20) ──\n  'ex.calf-raise.name': 'Calf raise',\n  // ── end F1 ──",
    { 'ex.calf-raise.name': 'Calf raise' }).some((p) => /in block 2\.0 F1 belongs to 2\.1 F1/.test(p)));
  assert.ok(probs21("  // ── 2.1 · H5 Editor (UX §9.22) ──\n  // ── end H5 ──", {})
    .some((p) => /"end H5" closes 2\.1 H5/.test(p)), 'a 2.1 block closes with its release');
  assert.ok(probs21("  // ── 2.0 · F1 Content (UX §9.20) ──\n  // ── end 2.1 · F1 ──", {})
    .some((p) => /"end 2\.1 · F1" closes 2\.0 F1/.test(p)));
  assert.ok(probs21(`${f21('')}\n${f21('')}`, {}).some((p) => /a second block 2\.1 F1/.test(p)));
  assert.ok(probs21("  'sed.title': 'Edit',", { 'sed.title': 'Edit' }).some((p) => /sed\.title is outside its block/.test(p)),
    'a 2.1 namespace outside its block');
  assert.ok(dictionaryProblems(src(`${head}  // Namespaces in 2.1:\n  //   F1   ex.\n`), { 'a.b': 'x' })
    .some((p) => /ex\. belongs to 2\.0 F1 and 2\.1 F1/.test(p)), 'one namespace, one package of one release');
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
