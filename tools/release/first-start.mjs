// The first start on the published site, by a made-up person in an empty Chrome: every question of the setup, "Your plan",
// Today, the goals that were kept; then the same app once more without any network.
//   node tools/release/first-start.mjs [version] [--pics <folder>]    (default: the version of HEAD, no pictures)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CACHES, installed, newProfile, openSite } from './browser.mjs';
import { published, say, sleep } from './site.mjs';

const { values: { pics }, positionals: [version = published().version] } = parseArgs({ allowPositionals: true, options: { pics: { type: 'string' } } });
if (pics) mkdirSync(pics, { recursive: true });

// what the person answers, by the name of the page (data-step); a page that is not here is left as it comes
const ANSWER = {
  born: `__h.set(__h.fk('born-month'), '5'); __h.set(__h.fk('born-day'), '14'); __h.set(__h.fk('born-year'), '1986');`,
  sex: `__h.fk('sex-female').click();`,
  size: `__h.button(/^Metric/, document.querySelector('.setup__page'))?.click(); await __h.wait(600); __h.set(__h.fk('height'), '168'); __h.set(__h.fk('weight'), '78');`,
  goals: `__h.fk('goal-lose').click(); await __h.wait(200); __h.fk('goal-muscle').click();`,
  care: `__h.fk('care-none').click();`,
  sofar: `__h.fk('often-some').click(); await __h.wait(200); __h.fk('known-some').click();`,
  days: `for (const i of [1, 3, 5]) { document.querySelectorAll('.setup-day')[i].click(); await __h.wait(150); } __h.fk('minutes-30').click();`,
  likes: `for (const k of ['like-strength', 'like-walk']) { const b = __h.fk(k); if (b.getAttribute('aria-pressed') !== 'true') b.click(); await __h.wait(150); }`,
  day: `document.querySelector('[data-fk^="life-"]').click();`,
};
const STEP = `return document.querySelector('.setup__page')?.dataset.step ?? null;`;

const profile = newProfile();
let app;
const picture = async (name) => { if (pics) writeFileSync(join(pics, `first-${name}.png`), await app.png()); };
const expect = (ok, what) => { if (!ok) throw new Error(what); };
try {
  app = await openSite(profile.dir);
  const began = Date.now();
  await app.open();
  let step = await app.until(STEP, 60);
  expect(step, 'the setup did not open');
  say(`the setup stands after ${((Date.now() - began) / 1000).toFixed(1)} s`);
  await picture(step);
  const seen = [];
  while (step !== 'plan' && seen.length < 20) {
    seen.push(step);
    await app.js(`${ANSWER[step] ?? ''} await __h.wait(350);`);
    // some answers go on by themselves, the others wait for the button
    if (await app.js(STEP) === step) await app.js(`(document.querySelector('.setup__page').dataset.step === 'hello' ? document.querySelector('.setup__foot button') : __h.fk('setup-next')).click();`);
    const next = await app.until(`const s = document.querySelector('.setup__page')?.dataset.step; return s && s !== ${JSON.stringify(step)} ? s : null;`, 8);
    expect(next, `the setup stays on "${step}": ${await app.js(`return __h.text(document.querySelector('#setup'));`)}`);
    step = next;
  }
  await sleep(900);
  say('answered:', seen.join(', '));
  say('your plan:', await app.js(`return __h.text(document.querySelector('.setup__page'), 260);`));
  await picture('plan');
  await app.js(`__h.fk('setup-next').click();`);
  expect(await app.until(`return !document.querySelector('#setup') && location.hash === '#/today';`, 20), 'Today did not open after the setup');
  await sleep(1500);
  await picture('today');
  say('today:', await app.js(`return __h.text(document.querySelector('main'), 160);`));
  say('kept:', await app.js(`return (await __h.read('#/weight', /[\\d.,]+ ?kg/))[0];`), '·', await app.js(`await __h.read('#/settings?section=goals', /Goals/); return __h.text(await __h.need(() => __h.button(/Weekly goal/)), 400).match(/\\d+ ?min/)?.[0] ?? 'NO GOAL';`));

  expect(await installed(app, version), `the offline copy of ${version} did not come: ${JSON.stringify(await app.js(`return caches.keys();`))}`);
  const caches = await app.js(`return ${CACHES};`);
  say('offline copy:', JSON.stringify(caches));
  expect(Object.values(caches).every((c) => c.files > 0 && !c.empty), 'an empty file in the offline copy');
  const said = [...new Set(app.errors)];
  await app.close();

  app = await openSite(profile.dir, { offline: true });
  await app.open();
  expect(await app.until(`return window.__momentumBooted === true && !!document.querySelector('main h1') && !document.querySelector('#setup');`), 'it does not start without a network');
  await sleep(1000);
  say('without a network:', await app.js(`return __h.text(document.querySelector('main'), 120);`));
  expect(!said.length && !app.errors.length, `the page reported: ${[...said, ...app.errors].slice(0, 5).join(' | ')}`);
  say('the first start is good');
} catch (err) {
  say('STOPPED', err.message);
  await picture('stopped').catch(() => {});
  process.exitCode = 1;
} finally { await app?.close(); profile.remove(); }
