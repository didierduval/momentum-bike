// An update as somebody who uses the app has it: installs the version that is live now in an empty Chrome, notes drinks, a
// weigh-in and a weekly goal, waits for the next version, takes it with the app's own button and looks whether everything
// is still there. Start it BEFORE the push (README.md):
//   node tools/release/update-user.mjs [--to <version>] [--minutes 40] [--pics <folder>]    (default: the version of this folder)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CACHES, installed, newProfile, openSite } from './browser.mjs';
import { liveVersion, say, sleep } from './site.mjs';

const here = /const VERSION = '([^']+)'/.exec(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'))[1];
const { values: { to, minutes, pics } } = parseArgs({ options: { to: { type: 'string', default: here }, minutes: { type: 'string', default: '40' }, pics: { type: 'string' } } });
if (pics) mkdirSync(pics, { recursive: true });

const RUNS = `return /APP_VERSION = '([^']+)'/.exec(await (await fetch('js/app.js')).text())?.[1];`;
/** What the person has, as the pages say it. */
const HAS = `const water = (await __h.read('#/water', /([\\d.,]+ (?:ml|l|fl oz)) of [\\d.,]+ (?:ml|l|fl oz)/))[0], weight = (await __h.read('#/weight', /[\\d.,]+ ?(?:kg|lb)/))[0];
  await __h.read('#/settings?section=goals', /Goals/); const goal = __h.text(await __h.need(() => __h.button(/Weekly goal/)), 400).match(/\\d+ ?min/)?.[0]; return { water, weight, goal };`;
const expect = (ok, what) => { if (!ok) throw new Error(what); };

const profile = newProfile();
let app;
try {
  // one lost request must not become a version called 'no answer'
  let from = await liveVersion();
  for (let i = 0; i < 12 && !/^\d/.test(from); i += 1) { await sleep(5000); from = await liveVersion(); }
  expect(/^\d/.test(from), 'the site does not say its version for a minute');
  expect(from !== to, `${to} is live already: this test starts before the push`);
  app = await openSite(profile.dir);
  await app.open();
  expect(await installed(app, from), `${from} does not install`);
  await app.open();
  expect(await app.until(`return !!navigator.serviceWorker.controller && window.__momentumBooted === true;`), 'the second start does not come from the offline copy');
  say('installed', await app.js(RUNS), JSON.stringify(await app.js(`return ${CACHES};`)));

  // past the setup and the first tour, then the entries
  await app.js(`(await __h.need(() => document.querySelector('#setup') && __h.button(/^Look around first/, document.querySelector('#setup')))).click(); await __h.wait(1500);
    const tour = document.querySelector('.tour__bubble'); if (tour) { __h.button(/^Close$/, tour)?.click(); await __h.wait(800); }`);
  await app.js(`location.hash = '#/water'; (await __h.need(() => __h.fk('quick-0'))).click(); await __h.wait(900); __h.fk('quick-2').click(); await __h.wait(1200);
    location.hash = '#/settings?section=goals'; (await __h.need(() => __h.button(/Weekly goal/))).click(); await __h.wait(1200);
    for (let i = 0; i < 5; i++) { (await __h.need(() => __h.button(/^More$/, __h.top() ?? document))).click(); await __h.wait(250); } await __h.wait(700); history.back(); await __h.wait(900);
    location.hash = '#/weight'; (await __h.need(() => __h.fk('weigh-now'))).click(); await __h.wait(1200);
    __h.set([...__h.top().querySelectorAll('input')].find((x) => x.offsetParent && !/date|time/.test(x.type)), '76'); await __h.wait(400); __h.button(/^Save$/, __h.top()).click(); await __h.wait(1500);`);
  const had = JSON.stringify(await app.js(HAS));
  say('has', had);
  say(`READY. Push now; waiting for ${to}, ${minutes} minutes at most`);

  let live = from;
  for (const end = Date.now() + Number(minutes) * 60_000; live !== to && Date.now() < end; live = await liveVersion()) await sleep(4000);
  expect(live === to, `${to} did not come, live is ${live}`);
  say('live is', live);
  await sleep(20_000);   // GitHub's servers do not all change at once

  // Settings › Help & about: "Check for updates" turns into "Update now" when the new version is here
  let ready = false;
  for (let n = 1; n <= 6 && !ready; n += 1) {
    const t = Date.now();
    ready = await app.js(`location.hash = '#/settings?section=about'; await __h.wait(800); const now = () => __h.button(/^Update now/); const b = await __h.need(() => now() ?? __h.button(/^Check for updates$/));
      if (!now()) { b.click(); await __h.wait(400); for (let i = 0; i < 280 && __h.button(/^Checking/); i++) await __h.wait(250); await __h.wait(400); } return !!now();`);
    say(`asked for updates, time ${n}: ${ready ? 'ready' : 'nothing yet'} after ${((Date.now() - t) / 1000).toFixed(1)} s`);
    if (!ready) await sleep(20_000);
  }
  expect(ready, 'the app does not find the new version');
  await app.js(`setTimeout(() => __h.button(/^Update now/).click(), 50);`);
  await sleep(4000);
  expect(await installed(app, to, 60), `${to} does not start after the update`);
  await sleep(1500);
  const caches = await app.js(`return ${CACHES};`);
  const runs = await app.js(RUNS);
  say('after', runs, JSON.stringify(caches));
  if (pics) writeFileSync(join(pics, 'update-after.png'), await app.png());
  // beside the version: the clips of the exercises, in a cache of their own that stays (D87)
  expect(runs === to && Object.keys(caches).filter((name) => !name.startsWith('momentum-mo-')).length === 1 && Object.values(caches).every((c) => c.files && !c.empty), 'not the new version alone, or an empty file in it');
  await sleep(3000);
  const opened = await app.js(`return document.querySelector('#setup') ? 'the setup' : document.querySelector('.tour__bubble') ? 'a tour' : '';`);
  if (opened) say(`(${opened} opened by itself)`);
  const has = JSON.stringify(await app.js(HAS));
  expect(has === had, `it has ${has} now, it had ${had}`);
  say('has the same:', has);
  say("what's new:", await app.js(`location.hash = '#/settings?section=about'; (await __h.need(() => __h.button(/What's new/))).click(); await __h.wait(1200); return __h.text(__h.top(), 400);`));
  const said = [...new Set(app.errors)];
  expect(!said.length, `the page reported: ${said.slice(0, 5).join(' | ')}`);
  say('the update is good');
} catch (err) {
  say('STOPPED', err.message);
  if (pics && app) await app.png().then((b) => writeFileSync(join(pics, 'update-stopped.png'), b)).catch(() => {});
  process.exitCode = 1;
} finally { await app?.close(); profile.remove(); }
