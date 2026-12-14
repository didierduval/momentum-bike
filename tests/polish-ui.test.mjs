// 1.0.2 polish from the live checks of the published site: the click of a hold / long-press release is swallowed
// page-wide; Bluetooth chooser taps never trigger the ride screen's full-screen request; chart pause ticks keep clear
// of the top lane's label and value; English dates on the home screen; the demo can't dead-end after "Stop pedalling";
// the power-warning copy; the CSS of the landscape paused sheet, the onboarding title and narrow History rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dom from '../js/ui/dom.js';
import { pauseTickXs } from '../js/ui/charts.js';
import { greetDate, weekModel } from '../js/ui/views/ride-home.js';
import { DATE_LOCALE } from '../js/core/format.js';
import { DATE_LOCALE as HISTORY_LOCALE } from '../js/ui/views/history.js';
import { SimulatedBike } from '../js/ble/sim.js';
import { t } from '../js/ui/strings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ev = (type, props = {}) => Object.assign(new Event(type, { cancelable: true }), props);

/** A page stand-in: the guard listens first, then a control counts the clicks that reach it. */
function page(opts) {
  const target = new EventTarget();
  const off = dom.swallowNextClick({ target, ...opts });
  const seen = { clicks: 0 };
  target.addEventListener('click', () => { seen.clicks += 1; });
  return { target, off, seen };
}

test('swallowNextClick: the release click after a completed hold is swallowed once, page-wide, then taps work', () => {
  const { target, off, seen } = page({ ms: 1000 });
  const first = ev('click');
  target.dispatchEvent(first);
  assert.equal(first.defaultPrevented, true);
  assert.equal(seen.clicks, 0, 'the release never reaches the control that replaced the pressed one');
  const menu = ev('contextmenu');
  target.dispatchEvent(menu);
  assert.equal(menu.defaultPrevented, false, 'the guard is gone after the one click');
  target.dispatchEvent(ev('click'));
  assert.equal(seen.clicks, 1, 'the next tap works');
  off();
});

test('swallowNextClick: the context menu of a long-press is suppressed while the guard is up', () => {
  const { target, off } = page({ ms: 1000 });
  const menu = ev('contextmenu');
  target.dispatchEvent(menu);
  assert.equal(menu.defaultPrevented, true);
  off();
});

test('swallowNextClick: with the finger still down the window starts only when that pointer lifts', async () => {
  const held = page({ pointerId: 7, ms: 20 });
  await wait(40);                                                // held well past the window after completion
  held.target.dispatchEvent(ev('pointerup', { pointerId: 3 }));  // another finger is not the press
  held.target.dispatchEvent(ev('click'));
  assert.equal(held.seen.clicks, 0, 'still swallowed: the press has not lifted');
  held.off();

  const lifted = page({ pointerId: 7, ms: 20 });
  lifted.target.dispatchEvent(ev('pointerup', { pointerId: 7 }));
  await wait(40);
  lifted.target.dispatchEvent(ev('click'));
  assert.equal(lifted.seen.clicks, 1, 'lifted and the window is over: a later click works');
  lifted.off();
});

test('swallowNextClick: a new press or a key ends the guard at once (keyboard activation is never eaten)', () => {
  for (const type of ['pointerdown', 'keydown']) {
    const { target, off, seen } = page({ ms: 1000 });
    target.dispatchEvent(ev(type));
    target.dispatchEvent(ev('click'));
    assert.equal(seen.clicks, 1, type);
    off();
  }
  assert.equal(typeof dom.swallowNextClick({ target: null }), 'function', 'no page: a no-op');
});

test('hold and long-press arm the guard; chooser controls are marked and the full-screen tap skips them', () => {
  const src = read('js/ui/dom.js');
  assert.match(src, /swallowNextClick\(\{ pointerId: heldPointer \}\)/, 'holdButton, on a completed hold');
  assert.match(src, /swallowNextClick\(\{ pointerId \}\)/, 'longPress, when it fires');
  assert.match(read('js/ui/views/ride-live.js'), /if \(e\?\.target\?\.closest\?\.\('\[data-chooser\]'\)\) return;/);
  const count = (s) => (s.match(/'data-chooser': 'true'/g) || []).length;
  assert.equal(count(read('js/ui/sheets.js')), 4, 'Show all devices, Reconnect, Connect bike, Connect strap');
  assert.equal(count(read('js/ui/live-sheets.js')), 2, 'the paused sheet: Reconnect, Connect');
});

test('chart pause ticks keep clear of the top lane label and value (no "POWER\'")', () => {
  // 1 Hz moving-time samples; pauses (a > 1.5 s step) at samples 11, 41 and 96; x = 30 + 3 px per sample
  const times = [];
  let clock = 0;
  for (let i = 0; i < 100; i += 1) {
    clock += i === 11 || i === 41 || i === 96 ? 60 : 1;
    times.push(clock);
  }
  const x = (i) => 30 + i * 3;
  assert.deepEqual(pauseTickXs(times, 0, 100, x), [x(11), x(41), x(96)], 'no header: every pause');
  const head = { labelLeft: 30, labelRight: 69.6, valueLeft: 300 };   // "POWER" 30–69.6, the value from 300
  assert.deepEqual(pauseTickXs(times, 0, 100, x, head), [x(41)], 'x 63 sits on "POWER", x 318 on the value');
});

test('home date and week letters use DATE_LOCALE (English words), the one constant History uses too', () => {
  assert.equal(DATE_LOCALE, 'en-GB');
  assert.equal(HISTORY_LOCALE, DATE_LOCALE);
  const now = new Date(2026, 10, 25, 9, 0).getTime();   // Wednesday 25 November 2026
  const en = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
  assert.equal(greetDate(now), en);
  assert.match(greetDate(now), /Wednesday/);
  assert.deepEqual(weekModel([], { now }).days.map((d) => d.letter), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
});

test('demo: Resume after "Stop pedalling" hands the rider back to the model; a chosen cadence stays', () => {
  const stopped = new SimulatedBike({ profile: 'teb6' });
  stopped.setRider({ cadence: 0 });
  assert.equal(stopped.forcedCadence, 0);
  assert.equal(stopped.resumePedalling(), true);
  assert.equal(stopped.forcedCadence, null);
  assert.equal(stopped.autoPedal, true, 'the rider pedals on their own again');

  const idle = new SimulatedBike({ profile: 'teb6' });   // a remembered demo starts with an idle rider
  assert.equal(idle.autoPedal, false);
  assert.equal(idle.resumePedalling(), true);
  assert.equal(idle.autoPedal, true);

  const chosen = new SimulatedBike({ profile: 'teb6' });
  chosen.setRider({ cadence: 60 });
  assert.equal(chosen.resumePedalling(), false);
  assert.equal(chosen.forcedCadence, 60);
  assert.match(read('js/app.js'), /function resumeRide\(\) \{\n {2}feedback\.unlock\(\);\n {2}sim\?\.resumePedalling\(\);/);
});

test('power warning copy (UX §9)', () => {
  const copy = "Your bike's own figure is simply twice your cadence and ignores the knob. Use Estimate unless you know better.";
  assert.equal(t('set.bike.power.warn'), copy);
  assert.equal(t('set.power.bikeWarn'), copy);
});

test('CSS: landscape paused sheet puts the knob row first; quiet title focus in the setup; narrow History rows wrap', () => {
  const css = read('css/app.css');
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 520px\) \{\n {2}\.sheet--pause \.pause__level \{ order: 1; \}\n {2}\.sheet--pause :is\(\.sofar, \.goalbar, \.pause__nudge, \.pause__still, \.pause__hint\) \{ order: 2; \}/);
  assert.match(read('css/setup.css'), /\.setup__title:focus \{ outline: none; \}/);
  assert.match(css, /\.ride-row \{ container-type: inline-size; \}\n@container \(max-width: 340px\) \{\n {2}\.ride-row__meta \{ white-space: normal; text-overflow: clip; \}/);
});

test('History meta line: a value and its unit stay together when a narrow row wraps it', async () => {
  const { keepTogether } = await import('../js/ui/views/history.js');
  assert.equal(keepTogether('13.35 km'), '13.35 km');
  assert.equal(keepTogether('6:27 PM'), '6:27 PM');
  assert.equal(keepTogether(null), '');
  assert.match(read('js/ui/views/history.js'), /distance: keepTogether\(distanceText\(s\.distanceM, units\)\)/);
});
