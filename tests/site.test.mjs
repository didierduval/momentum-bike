// The website (site/, written by tools/site/build.mjs): what is committed is what the words make, every link leads
// somewhere, nothing comes from another company, and the plans come from config/plans.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOVES, pages, render } from '../tools/site/build.mjs';
import { LANGS, PAGES, SITE, TEXTS } from '../tools/site/texts.mjs';
import { CATALOGUE } from '../js/core/exercises.js';
import { matrixFromPath, readQr } from './qr-reader.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const made = pages();

test('site: the committed pages are the ones tools/site/build.mjs writes', () => {
  assert.equal(Object.keys(made).length, LANGS.length * PAGES.length);
  for (const [path, html] of Object.entries(made)) assert.equal(read(`site/${path}`), html, `site/${path}: run node tools/site/build.mjs`);
});

test('site: every text in three languages, with the same blanks', () => {
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const [key, all] of Object.entries(TEXTS)) {
    assert.equal(all.length, 3, key);
    for (const s of all) assert.ok(s && s === s.trim(), key);
    assert.equal(new Set(all.map(vars)).size, 1, key);
  }
  const used = read('tools/site/build.mjs');
  for (const key of Object.keys(TEXTS)) {
    const family = /^(im|offer|yours|where|never|pv|index|plans|partners|privacy|imprint)\./.test(key);
    assert.ok(family || used.includes(`'${key}'`) || key === SITE.friends || ['soon', 'new'].includes(key), `${key} is not used`);
  }
});

test('site: titles, descriptions, languages; hidden from search engines while it is a preview', () => {
  const titles = new Set();
  for (const [path, html] of Object.entries(made)) {
    const lang = path.includes('/') ? path.slice(0, 2) : 'en';
    assert.match(html, new RegExp(`<html lang="${lang}">`), path);
    titles.add(html.match(/<title>(.+)<\/title>/)[1]);
    const desc = html.match(/name="description" content="([^"]+)"/)[1];
    assert.ok(desc.length >= 20 && desc.length <= 170, `${path}: ${desc.length}`);
    assert.equal((html.match(/hreflang="/g) ?? []).length, 6, path);
    assert.equal((html.match(/<h1/g) ?? []).length, 1, path);
    assert.equal(/name="robots" content="noindex"/.test(html), SITE.preview, path);
  }
  assert.equal(titles.size, LANGS.length * PAGES.length, 'each page has a title of its own');
});

test('site: every link and picture exists, and nothing is loaded from elsewhere', () => {
  for (const [path, html] of Object.entries(made)) {
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of html.matchAll(/ (href|src|srcset|content)="([^"]*)"/g)) {
      const [, attr, url] = m;
      if (attr === 'content') continue;
      if (url.startsWith('#')) { assert.ok(ids.has(url.slice(1)), `${path}: ${url}`); continue; }
      if (/^(https?:)?\/\//.test(url)) { assert.ok(url.startsWith(SITE.url), `${path}: ${url}`); continue; }
      const file = normalize(join('site', dirname(path), url.split(/[?#]/)[0]));
      const at = join(ROOT, file);
      assert.ok(existsSync(at) && (!statSync(at).isDirectory() || existsSync(join(at, 'index.html'))), `${path}: ${url}`);
    }
  }
  for (const file of ['site/site.css', 'site/site.js']) assert.doesNotMatch(read(file), /(https?:)?\/\/(?!www\.w3\.org\/2000\/svg)[a-z0-9-]+\.[a-z]/i, file);
  assert.doesNotMatch(read('site/site.js'), /localStorage|sessionStorage|document\.cookie|sendBeacon/, 'keeps nothing, sends nothing');
});

test('site: the plans come from config/plans.json; no price is written into a page', () => {
  assert.match(read('site/site.js'), /config\/plans\.json/);
  const plans = JSON.parse(read('config/plans.json'));
  for (const list of [plans.levels, plans.features, plans.groups]) {
    for (const x of list) for (const lang of LANGS) assert.ok(x.name[lang], `${x.id} ${lang}`);
  }
  for (const [path, html] of Object.entries(made)) assert.doesNotMatch(html, /\d[.,]\d\d\s?€|€\s?\d/, path);
  for (const lang of LANGS) assert.ok(made[`${lang === 'en' ? '' : `${lang}/`}plans.html`].includes(TEXTS['plans.notyet'][LANGS.indexOf(lang)]));
});

test('site: what it says of the app is true', () => {
  for (const s of TEXTS['move.h']) assert.ok(s.startsWith(`${CATALOGUE.length} `), `${s}: the app has ${CATALOGUE.length}`);
  for (const id of MOVES) assert.ok(CATALOGUE.some((x) => x.id === id), id);
});

test('site: one switch, SITE.friends, turns "coming" into "new" and opens the privacy page\'s section on friends', () => {
  const was = SITE.friends;
  try {
    for (const lang of LANGS) {
      const i = LANGS.indexOf(lang);
      SITE.friends = 'soon';
      assert.ok(!render(lang, 'privacy').includes('id="friends"'));
      assert.ok(render(lang, 'index').includes(`${TEXTS['friends.h'][i]} <b class="tag">${TEXTS.soon[i]}</b>`));
      SITE.friends = 'new';
      assert.ok(render(lang, 'privacy').includes('id="friends"'));
      assert.ok(render(lang, 'index').includes(`${TEXTS['friends.h'][i]} <b class="tag">${TEXTS.new[i]}</b>`));
    }
  } finally { SITE.friends = was; }
});

test('site: the privacy page names every company the app talks to, and how to delete', () => {
  for (const lang of LANGS) {
    const html = render(lang, 'privacy');
    for (const who of ['Google', 'Supabase', 'Anthropic', 'Open Food Facts', 'OpenStreetMap', 'YouTube', 'GitHub', 'Health Connect']) assert.ok(html.includes(who), `${lang}: ${who}`);
    assert.ok(html.includes('id="delete"'));
  }
});

test('site: pictures stay light, and the QR codes open the app', () => {
  const big = [];
  for (const lang of LANGS) {
    for (const f of readdirSync(join(ROOT, 'site/img/app', lang))) if (statSync(join(ROOT, 'site/img/app', lang, f)).size > 60_000) big.push(`${lang}/${f}`);
    const svg = read(`site/img/qr-${lang}.svg`);
    const size = Number(svg.match(/viewBox="0 0 (\d+)/)[1]) - 8;
    const qr = readQr(matrixFromPath(svg.match(/fill="#0A0C10" d="([^"]+)"/)[1], size), size);
    assert.deepEqual([qr.text, qr.problems], [`${SITE.url.replace('site/', '')}#/hi?l=${lang}`, []]);
  }
  assert.deepEqual(big, []);
});
