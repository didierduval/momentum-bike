// Shared sheets (UX_SPEC §5.1.5 goal chooser, §5.1.6 "Bike not listed?" and heart-rate strap, §5.2.9 connection
// and demo bike, §5.11 crash recovery), all built on dom.sheet(): Back, Esc and the scrim close them (except the
// recovery prompt) and each removes its own listeners and timers when it closes. Also the goal wording shared by
// the Today card and the goal sheet (todayOption, chips, recipe line) and pressRepeat(), the press-and-hold
// repeat of every − / + stepper (UX §4.4, §7.6). Pure helpers are exported for tests/home-logic.test.mjs.

import { h, icon, sheet, confirm, announce } from './dom.js';
import { t, tParts, goalText, zoneFull, zoneName, zoneDescriptor, zoneRange } from './strings.js';
import { DASH, KM_PER_MI, isNum, fmtInt, fmtDec, fmtSigned, fmtDuration, fmtClock, fmtDayLabel, distance }
  from '../core/format.js';
import { GOAL_LIMITS, validateRideGoal, effectiveFtp, effectiveMaxHr, effectiveHrZoneMethod } from '../core/settings.js';
import { targetBand, powerRecipe, hrZones, CADENCE_SPEED_RATIO } from '../ride/metrics.js';

const M_PER_MI = KM_PER_MI * 1000;
const ACTIVE = new Set(['riding', 'paused']);
const LIVE_MS = 500;                         // connection / strap sheets refresh their live rows twice a second
const DEMO_MAX_RPM = 120;
const DEMO_DEFAULT_RPM = 85;
const DEMO_DROP_MS = 8000;

/** A recovery snapshot older than this cannot be resumed, only saved or discarded (UX §5.11). */
export const RECOVERY_STALE_MS = 6 * 3600 * 1000;

/** Goal sheet tabs in order (UX §5.1.5). */
export const GOAL_TABS = Object.freeze(['free', 'time', 'distance', 'kcal', 'zone']);

/** Quick-pick chips of the goal sheet: minutes, whole km / mi, kcal, zone minutes (UX §5.1.5). */
export const GOAL_CHIPS = Object.freeze({
  time: Object.freeze([10, 20, 30, 45, 60, 90]),
  distance: Object.freeze({ metric: Object.freeze([5, 10, 15, 20, 30]), imperial: Object.freeze([3, 5, 10, 15, 20]) }),
  kcal: Object.freeze([100, 200, 300, 500, 750]),
  zone: Object.freeze([20, 30, 45, 60]),
});

const TAB_ICONS = Object.freeze({ free: 'infinity', time: 'clock', distance: 'route', kcal: 'flame', zone: 'target' });

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * Stepper range of a goal tab in display units (minutes, whole km / mi, kcal), from settings GOAL_LIMITS.
 * @param {'time'|'distance'|'kcal'|'zone'} tab
 * @returns {{ min: number, max: number, step: number } | null}
 */
export function stepperRange(tab) {
  const perMin = (lim) => ({ min: lim.min / 60, max: lim.max / 60, step: lim.step / 60 });
  switch (tab) {
    case 'time': return perMin(GOAL_LIMITS.time);
    case 'zone': return perMin(GOAL_LIMITS.zone);
    case 'distance':
    case 'kcal': {
      const { min, max, step } = GOAL_LIMITS[tab];
      return { min, max, step };
    }
    default: return null;
  }
}

/**
 * Snap a value to the range's step grid (counted from min) and clamp it; a non-number gives min.
 * @param {number} value
 * @param {{ min: number, max: number, step: number }} range
 * @returns {number}
 */
export function clampStep(value, { min, max, step }) {
  if (!isNum(value)) return min;
  const snapped = min + Math.round((value - min) / step) * step;
  return Math.min(max, Math.max(min, Math.round(snapped * 1000) / 1000));
}

/** Metres in one distance-goal unit (km or mi). @param {'metric'|'imperial'} units */
export function unitMetres(units) {
  return units === 'imperial' ? M_PER_MI : 1000;
}

/**
 * Tab that shows a goal.
 * @param {{ type?: string }|null} goal RideGoal
 * @returns {'free'|'time'|'distance'|'kcal'|'zone'}
 */
export function goalTab(goal) {
  return GOAL_TABS.includes(goal?.type) ? goal.type : 'free';
}

/**
 * Starting values of every tab: the goal's own value on its tab, the UX defaults elsewhere (30 min, 10 km / 5 mi,
 * 300 kcal, zone ride 30 min, no zone picked).
 * @param {object|null} goal RideGoal
 * @param {'metric'|'imperial'} units
 * @returns {{ time: number, distance: number, kcal: number, zoneMin: number, zone: number|null,
 *   zoneBy: 'power'|'hr' }} zoneBy (2.11.0): the zones the Zone tab shows
 */
export function initialPicks(goal, units) {
  const g = validateRideGoal(goal, units);
  const picks = { time: 30, distance: units === 'imperial' ? 5 : 10, kcal: 300, zoneMin: GOAL_LIMITS.zone.default / 60,
    zone: null, zoneBy: g.type === 'zone' && g.by === 'hr' ? 'hr' : 'power' };
  if (g.type === 'time') picks.time = clampStep(g.value / 60, stepperRange('time'));
  if (g.type === 'distance') picks.distance = clampStep(g.value / unitMetres(units), stepperRange('distance'));
  if (g.type === 'kcal') picks.kcal = clampStep(g.value, stepperRange('kcal'));
  if (g.type === 'zone') {
    picks.zoneMin = clampStep(g.value / 60, stepperRange('zone'));
    picks.zone = g.zone;
  }
  return picks;
}

/**
 * The RideGoal the goal sheet stands for, validated (CONTRACT_CHANGES §1.3); null while the Zone tab has no zone.
 * @param {string} tab
 * @param {{ time: number, distance: number, kcal: number, zoneMin: number, zone: number|null }} picks
 * @param {'metric'|'imperial'} units
 * @returns {object|null} RideGoal
 */
export function goalFromPicks(tab, picks, units) {
  switch (tab) {
    case 'time': return validateRideGoal({ type: 'time', value: picks.time * 60 }, units);
    case 'distance': return validateRideGoal({ type: 'distance', value: picks.distance * unitMetres(units) }, units);
    case 'kcal': return validateRideGoal({ type: 'kcal', value: picks.kcal }, units);
    case 'zone': return picks.zone ? validateRideGoal({ type: 'zone', zone: picks.zone, value: picks.zoneMin * 60,
      by: picks.zoneBy === 'hr' ? 'hr' : undefined }, units) : null;
    default: return validateRideGoal({ type: 'free' }, units);
  }
}

/**
 * "About {m} min at 80 rpm": minutes a distance takes at 80 rpm on the TEB console speed (cadence × 0.258 km/h),
 * rounded to 5 (at least 5).
 * @param {number|null} metres
 * @returns {number|null}
 */
export function distanceMinutes(metres) {
  if (!isNum(metres) || metres <= 0) return null;
  const minutes = (metres / 1000 / (80 * CADENCE_SPEED_RATIO)) * 60;
  return Math.max(5, Math.round(minutes / 5) * 5);
}

/**
 * Bike recipe line "78–85 rpm at level 9" at the suggested level (UX §7.12), or null when the suggested level
 * cannot reach the band (narrower than 3 rpm) or there is no band.
 * @param {{ lowW: number, highW: number }|null} band
 * @param {{ levels?: number, calibrationPct?: number, currentLevel?: number|null }} [opts]
 * @returns {string|null}
 */
export function recipeText(band, opts = {}) {
  if (!band) return null;
  const { levels, calibrationPct, currentLevel } = opts;
  const r = powerRecipe(band, { levels, calibrationPct, currentLevel });
  const s = r?.suggested;
  return s && s.feasible ? t('recipe', { low: s.lowRpm, high: s.highRpm, level: s.level }) : null;
}

/**
 * What the goal wording needs to know about the ride sources. While the bike is unknown (not connected, no ride),
 * the wording assumes the TEB6: estimated power, cadence-derived bike speed, calories from power.
 * @param {object} ctx view context
 * @returns {{ units: string, ftp: number|null, levels: number, calibrationPct: number, currentLevel: number|null,
 *   known: boolean, power: string|null, speed: string|null, kcal: string|null, hasCadence: boolean }}
 */
export function goalEnv(ctx) {
  const s = ctx?.settings ?? {};
  const rec = ctx?.recorder;
  const known = ACTIVE.has(rec?.state) || ctx?.bike?.state === 'connected';
  const src = rec?.sources ?? {};
  const caps = ctx?.bike?.capabilities ?? {};
  return {
    units: s.units === 'imperial' ? 'imperial' : 'metric',
    ftp: effectiveFtp(s.profile)?.watts ?? null,
    // 2.11.0: the heart-rate zones of the profile (null without an age or a max HR)
    hrZones: hrZones(effectiveMaxHr(s.profile), s.profile?.restHr ?? null, effectiveHrZoneMethod(s.profile)),
    levels: isNum(s.bike?.levels) ? s.bike.levels : 16,
    calibrationPct: isNum(s.bike?.powerCalibration) ? s.bike.powerCalibration : 100,
    currentLevel: isNum(rec?.level) ? rec.level : (s.bike?.level ?? null),
    known,
    power: known ? src.power ?? null : 'estimate',
    speed: known ? src.speed ?? null : 'bike',
    kcal: known ? src.kcal ?? null : 'power',
    hasCadence: known ? caps.cadence === true || src.power === 'estimate' : true,
  };
}

/**
 * Zone choice / Today card wording for a target zone: title "Zone 3 · Tempo — comfortably hard", sub
 * "150–179 W · 78–85 rpm at level 9" (the recipe only for estimated power), Today sub
 * "Comfortably hard · 150–179 W · 78–85 rpm at level 9".
 * @param {number} zone 1–5
 * @param {ReturnType<typeof goalEnv>} env
 * @returns {{ key: string, title: string, sub: string, todaySub: string }}
 */
export function zoneOption(zone, env) {
  const band = targetBand(zone, env.ftp);
  const recipe = env.power === 'estimate' ? recipeText(band, env) : null;
  const watts = zoneRange(band);
  const descriptor = zoneDescriptor(zone);
  return {
    key: `p${zone}`,
    title: zoneFull(zone),
    sub: watts ? t('goalSheet.zoneSub', { watts, recipe }) : '',
    todaySub: watts ? t('goal.zoneSubRange', { descriptor, watts, recipe }) : descriptor,
  };
}

/**
 * 2.11.0: a heart-rate zone's choice / Today card wording: title "Zone 2 · Light — easy, you can chat", sub
 * "112–130 bpm", Today sub "Easy, you can chat · 112–130 bpm".
 * @param {number} zone 1–5
 * @param {ReturnType<typeof goalEnv>} env
 * @returns {{ key: string, title: string, sub: string, todaySub: string }}
 */
export function hrZoneOption(zone, env) {
  const z = Array.isArray(env.hrZones) ? env.hrZones.find((x) => x.zone === zone) : null;
  const bpm = z ? zoneRange(z, 'hr') : '';
  const descriptor = zoneDescriptor(zone, 'hr');
  return {
    key: `h${zone}`,
    title: zoneFull(zone, 'hr'),
    sub: bpm,
    todaySub: bpm ? t('goal.hr.zoneSub', { descriptor, bpm }) : descriptor,
  };
}

/**
 * The Today card's selected-goal button (UX §5.1.5 table): icon, zone swatch, title and sub-line.
 * @param {object|null} goal RideGoal
 * @param {ReturnType<typeof goalEnv>} env
 * @returns {{ icon: string, zone: string|null, title: string, sub: string }}
 */
export function todayOption(goal, env) {
  const g = validateRideGoal(goal, env.units);
  const base = { icon: TAB_ICONS[g.type], zone: null, title: goalText(g, { units: env.units }), sub: '' };
  switch (g.type) {
    case 'time': return { ...base, sub: t('goal.timeSub') };
    case 'distance': return { ...base, sub: distanceSub(g.value, env) };
    case 'kcal': return { ...base, sub: kcalSub(env) };
    case 'zone': {
      if (g.by === 'hr') {
        const z = hrZoneOption(g.zone, env);
        const title = t('goal.hr.zone', { n: Math.round(g.value / 60), z: g.zone, name: zoneName(g.zone, 'hr') });
        return { ...base, zone: z.key, title, sub: z.todaySub };
      }
      const z = zoneOption(g.zone, env);
      const title = t('goal.zone', { n: Math.round(g.value / 60), z: g.zone, name: zoneName(g.zone) });
      return { ...base, zone: z.key, title, sub: z.todaySub };
    }
    default: return { ...base, sub: t('goal.freeSub') };
  }
}

function distanceSub(metres, env) {
  if (env.speed === 'virtual') return t('goal.distanceSubVirtual');
  if (!env.hasCadence) return t('goal.distanceSubPlain');
  return t('goal.distanceSub', { m: distanceMinutes(metres) });
}

/** Where the calories come from: estimated power, heart rate or the bike's own count (bike power: no sub-line). */
function kcalSub(env) {
  if (env.kcal === 'hr') return t('goal.kcalSubHr');
  if (env.kcal === 'bike') return t('goal.kcalSubBike');
  return env.kcal === 'power' && env.power !== 'bike' ? t('goal.kcalSub') : '';
}

/**
 * Today card chips (UX §5.1.5): presets that apply at once, then "Zone…" / "Custom…" that open the goal sheet.
 * @param {'metric'|'imperial'} units
 * @returns {{ id: string, label: string, goal: object|null, tab: string|null }[]}
 */
export function todayChips(units) {
  const km = units === 'imperial' ? 5 : 10;
  const chip = (id, label, goal, tab = null) => ({ id, label, goal: goal && validateRideGoal(goal, units), tab });
  return [
    chip('free', t('goal.chip.free'), { type: 'free' }),
    ...[20, 30, 45].map((n) => chip(`time${n}`, t('goal.chip.time', { n }), { type: 'time', value: n * 60 })),
    chip('distance', t('goal.chip.distance', { n: km, units }), { type: 'distance', value: km * unitMetres(units) }),
    chip('kcal300', t('goal.chip.kcal', { n: 300 }), { type: 'kcal', value: 300 }),
    chip('zone', t('goal.chip.zone'), null, 'zone'),
    chip('custom', t('goal.chip.custom'), null, 'time'),
  ];
}

/**
 * Which Today chip shows as selected: the preset equal to the goal, "Zone…" for zone goals, else "Custom…".
 * @param {object|null} goal RideGoal
 * @param {ReturnType<typeof todayChips>} chips
 * @returns {string} chip id
 */
export function pressedChipId(goal, chips) {
  const type = goal?.type ?? 'free';
  if (type === 'free') return 'free';
  if (type === 'zone') return 'zone';
  const same = chips.find((c) => c.goal && c.goal.type === type && Math.abs(c.goal.value - goal.value) < 0.5);
  return same ? same.id : 'custom';
}

/**
 * "Today" / "Yesterday" from format.fmtDayLabel() inside a sentence ("Last ride yesterday"); dates stay as they are.
 * 3.6.1: in the app's language too (« Aujourd’hui », „Gestern“ were left capitalised mid-sentence).
 * @param {string} label
 * @returns {string}
 */
export function inlineDay(label) {
  const days = ['Today', 'Yesterday', t('day.today'), t('day.yesterday')];
  return days.includes(label) ? label.toLowerCase() : label;
}

/**
 * Crash-recovery copy (UX §5.11) from snapshot.startedAt and snapshot.preview { movingSec, distanceM, kcal }:
 * "Unfinished ride from today, 18:12 — 23:41 · 11.25 km · 238 kcal."; stale when saved more than 6 h ago.
 * @param {object|null} snapshot recorder snapshot
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 * @returns {{ body: string, stale: boolean }}
 */
export function recoveryText(snapshot, { units = 'metric', now = Date.now() } = {}) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const p = snap.preview && typeof snap.preview === 'object' ? snap.preview : {};
  const d = distance(isNum(p.distanceM) ? p.distanceM : null, units);
  const body = t('recover.body', {
    day: inlineDay(fmtDayLabel(snap.startedAt, now)),
    clock: fmtClock(snap.startedAt),
    time: fmtDuration(isNum(p.movingSec) ? p.movingSec : null),
    distance: d.value === DASH ? DASH : `${d.value} ${d.unit}`,
    kcal: fmtInt(isNum(p.kcal) ? p.kcal : null),
  });
  const savedAt = isNum(snap.savedAt) ? snap.savedAt : snap.startedAt;
  return { body, stale: !isNum(savedAt) || now - savedAt > RECOVERY_STALE_MS };
}

// ---- press-and-hold repeat ---------------------------------------------------------------------------------------

/**
 * Make a − / + button step on a tap (click: pointer, Enter, Space, TalkBack) and repeat while held: the first
 * repeat after `delayMs`, then every `everyMs` (UX §4.4: 4 / s after 500 ms). A press that turns into a scroll
 * (pointercancel) does nothing. Taps closer than `guardMs` are ignored (UX §7.6: level − / + 150 ms).
 * `onStep()` returning false ends a repeat (a limit was reached).
 * @param {HTMLElement} button
 * @param {() => (boolean|void)} onStep
 * @param {{ delayMs?: number, everyMs?: number, guardMs?: number }} [opts]
 * @returns {() => void} dispose
 */
export function pressRepeat(button, onStep, { delayMs = 500, everyMs = 250, guardMs = 150 } = {}) {
  if (!button || typeof onStep !== 'function') return () => {};
  let hold = null;          // { id, timer, interval } of the press in progress
  let repeated = false;     // the last press repeated: swallow its click
  let swallowUntil = 0;
  let lastTap = -Infinity;
  const call = () => {
    try { return onStep() !== false; } catch (err) { console.error('[sheets] stepper', err); return false; }
  };
  const stop = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    clearInterval(hold.interval);
    hold = null;
    for (const [type, fn] of winTypes) window.removeEventListener(type, fn, true);
  };
  const onUp = (e) => {
    if (!hold || (e.pointerId !== undefined && e.pointerId !== hold.id)) return;
    if (repeated) swallowUntil = performance.now() + 400;
    stop();
  };
  const onCancel = (e) => {
    if (!hold || (e.pointerId !== undefined && e.pointerId !== hold.id)) return;
    repeated = false;
    stop();
  };
  const winTypes = [['pointerup', onUp], ['pointercancel', onCancel], ['blur', onCancel]];
  const onDown = (e) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (button.disabled || button.getAttribute('aria-disabled') === 'true') return;
    stop();
    repeated = false;
    hold = { id: e.pointerId, timer: 0, interval: 0 };
    for (const [type, fn] of winTypes) window.addEventListener(type, fn, true);
    hold.timer = setTimeout(() => {
      if (!hold) return;
      repeated = true;
      if (!call()) return;
      hold.interval = setInterval(() => { if (!call()) stop(); }, everyMs);
    }, delayMs);
  };
  const onClick = () => {
    if (repeated && performance.now() < swallowUntil) {
      repeated = false;
      return;
    }
    repeated = false;
    const now = performance.now();
    if (now - lastTap < guardMs) return;
    lastTap = now;
    call();
  };
  const noMenu = (e) => e.preventDefault();
  const types = [['pointerdown', onDown], ['click', onClick], ['contextmenu', noMenu]];
  for (const [type, fn] of types) button.addEventListener(type, fn);
  return () => {
    stop();
    for (const [type, fn] of types) button.removeEventListener(type, fn);
  };
}

// ---- small DOM helpers -------------------------------------------------------------------------------------------

const rideActive = (ctx) => ACTIVE.has(ctx?.recorder?.state);

function quiet(promise, what) {
  Promise.resolve(promise).catch((err) => console.error(`[sheets] ${what} failed`, err));
}

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function button(cls, label, onClick, ic = null, extra = {}) {
  return h('button', { class: cls, type: 'button', onClick, ...extra }, ic, label);
}

/**
 * Number stepper (UX §4.4 `.num-stepper`): − · value · +; − / + repeat while held; tapping the value turns it into
 * an input for typing (Enter / blur applies, Esc cancels). Values snap to the range.
 */
function numStepper({ value, range, unit, label, onChange }) {
  let current = clampStep(value, range);
  const num = h('span', null, String(current));
  const valueBtn = h('button', { class: 'num-stepper__value', type: 'button' }, num,
    h('span', { class: 'num-stepper__unit' }, unit));
  const minus = h('button', { class: 'num-stepper__btn', type: 'button',
    'aria-label': `${fmtSigned(-range.step)} ${unit}` }, icon('minus'));
  const plus = h('button', { class: 'num-stepper__btn', type: 'button',
    'aria-label': `${fmtSigned(range.step)} ${unit}` }, icon('plus'));
  const el = h('div', { class: 'num-stepper', role: 'group', 'aria-label': label }, minus, valueBtn, plus);
  const show = () => {
    setText(num, String(current));
    valueBtn.setAttribute('aria-label', `${current} ${unit}`);
    minus.setAttribute('aria-disabled', String(current <= range.min));
    plus.setAttribute('aria-disabled', String(current >= range.max));
  };
  const set = (v, notify) => {
    const next = clampStep(v, range);
    const changed = next !== current;
    current = next;
    show();
    if (notify && changed) onChange(current);
    return changed;
  };
  const edit = () => {
    const input = h('input', { class: 'input', type: 'text', inputmode: 'numeric', enterkeyhint: 'done',
      'aria-label': label, value: String(current) });
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      const v = Number(String(input.value).replace(',', '.').trim());
      input.replaceWith(valueBtn);
      if (apply && input.value.trim() !== '' && isNum(v)) set(v, true);
      valueBtn.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    valueBtn.replaceWith(input);
    input.focus();
    input.select();
  };
  valueBtn.addEventListener('click', edit);
  const offs = [
    pressRepeat(minus, () => set(current - range.step, true) && current > range.min),
    pressRepeat(plus, () => set(current + range.step, true) && current < range.max),
  ];
  show();
  return {
    el,
    get value() { return current; },
    set: (v) => set(v, false),
    dispose: () => { for (const off of offs) off(); },
  };
}

/** `.chips` row of aria-pressed chips; returns { el, select(value) }. */
function chipRow(values, labelOf, ariaLabel, onPick) {
  const chips = values.map((v) => h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false',
    onClick: () => onPick(v) }, labelOf(v)));
  const el = h('div', { class: 'chips', role: 'group', 'aria-label': ariaLabel }, chips);
  const select = (value) => chips.forEach((c, i) => c.setAttribute('aria-pressed', String(values[i] === value)));
  return { el, select };
}

/** Rows of `.list-row--static` title · value pairs; returns { el, set(key, value|null) }. */
function infoList(keys) {
  const rows = new Map();
  const el = h('div', { class: 'list' }, keys.map(([key, title]) => {
    const value = h('span', { class: 'list-row__value u-num' });
    const row = h('div', { class: 'list-row list-row--static' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)), value);
    rows.set(key, { row, value });
    return row;
  }));
  const set = (key, text) => {
    const r = rows.get(key);
    if (!r) return;
    r.row.hidden = text === null || text === undefined || text === '';
    if (!r.row.hidden) setText(r.value, text);
  };
  return { el, set };
}

// ---- goal sheet (UX §5.1.5) ------------------------------------------------------------------------------------

/**
 * Ride goal sheet: Free · Time · Distance · Calories · Zone tabs with quick chips and a stepper; Zone shows the five
 * target zones with watts and the bike recipe, then "How long?". "Use this goal" resolves with the validated goal;
 * the caller applies it with ctx.setGoal(goal) (settings + recorder, also during a paused ride). Back / Esc / scrim
 * resolve null. Title "Change goal" while a ride is paused. The promise has a close() that dismisses the sheet.
 * Extension: `tab` opens a given tab (the Today card's "Zone…" / "Custom…" chips).
 * @param {object} ctx view context
 * @param {{ goal?: object|null, tab?: string|null }} [opts] goal: the goal to start from (default: the current one)
 * @returns {Promise<object|null> & { close: () => void }} the chosen RideGoal, or null
 */
export function openGoalSheet(ctx, { goal = null, tab = null } = {}) {
  let close = () => {};
  const promise = new Promise((resolve) => {
    const env = goalEnv(ctx);
    const start = validateRideGoal(goal ?? ctx.recorder?.goal ?? ctx.settings?.goals?.ride, env.units);
    const picks = initialPicks(start, env.units);
    const noPower = env.known && env.power === null;
    // 2.11.0: without power the Zone tab still rides a heart-rate zone
    const noZone = noPower && !env.hrZones;
    if (noPower) picks.zoneBy = 'hr';
    const st = { tab: GOAL_TABS.includes(tab) ? tab : goalTab(start), result: null, disposers: [] };
    if (st.tab === 'zone' && noZone) st.tab = 'free';

    const panel = h('div', { class: 'stack' });
    const tabs = GOAL_TABS.map((id) => h('button', {
      class: 'seg__btn', type: 'button', 'aria-pressed': 'false',
      'aria-disabled': id === 'zone' && noZone ? 'true' : null,
      onClick: () => showTab(id),
    }, t(`goalSheet.tab.${id}`)));
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': t('goalSheet.title') }, tabs);
    const use = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: () => apply() },
      icon('check'), t('goalSheet.use'));

    const disposePanel = () => {
      for (const off of st.disposers.splice(0)) off();
    };
    const sync = () => {
      const ok = goalFromPicks(st.tab, picks, env.units) !== null;
      use.setAttribute('aria-disabled', String(!ok));
    };
    const showTab = (id) => {
      if (id === 'zone' && noZone) return;
      st.tab = id;
      tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(GOAL_TABS[i] === id)));
      disposePanel();
      panel.replaceChildren(...panelFor(id));
      sync();
    };
    const panelFor = (id) => {
      if (id === 'free') return [h('p', { class: 'sheet__lead' }, t('goalSheet.freeText'))];
      if (id === 'zone') return zonePanel();
      return [valuePanel(id)];
    };
    const valuePanel = (id) => {
      const key = id === 'time' ? 'time' : id === 'distance' ? 'distance' : 'kcal';
      const unit = id === 'time' ? t('unit.min') : id === 'kcal' ? t('unit.kcal')
        : t(env.units === 'imperial' ? 'unit.mi' : 'unit.km');
      const presets = id === 'distance' ? GOAL_CHIPS.distance[env.units] : GOAL_CHIPS[key];
      const chipLabel = (n) => (id === 'time' ? t('goal.chip.time', { n })
        : id === 'kcal' ? t('goal.chip.kcal', { n }) : t('goal.chip.distance', { n, units: env.units }));
      const label = t(`goalSheet.tab.${id}`);
      const chips = chipRow(presets, chipLabel, label, (n) => { stepper.set(n); picks[key] = n; chips.select(n); sync(); });
      const stepper = numStepper({ value: picks[key], range: stepperRange(id), unit, label,
        onChange: (v) => { picks[key] = v; chips.select(v); sync(); } });
      st.disposers.push(stepper.dispose);
      chips.select(picks[key]);
      return h('div', { class: 'stack' }, chips.el, stepper.el);
    };
    // 2.11.0: Power · Heart rate over the zones; switching keeps the zone number and the minutes
    const byButtons = ['power', 'hr'].map((by) => h('button', { class: 'seg__btn', type: 'button',
      'aria-pressed': String(picks.zoneBy === by), 'aria-disabled': by === 'power' && noPower ? 'true' : null,
      dataset: { fk: `zone-by-${by}` }, onClick: () => {
        if ((by === 'power' && noPower) || picks.zoneBy === by) return;
        picks.zoneBy = by;
        showTab('zone');
      } }, t(`goalSheet.by.${by}`)));
    const bySeg = () => h('div', { class: 'seg', role: 'group', 'aria-label': t('goalSheet.by.label') }, byButtons);
    const zonePanel = () => {
      byButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(['power', 'hr'][i] === picks.zoneBy)));
      const hr = picks.zoneBy === 'hr';
      if (hr && !env.hrZones) {
        return [bySeg(), h('p', { class: 'sheet__lead' }, t('goalSheet.hr.noMaxHr')),
          button('btn btn--sm', t('goalSheet.hr.setAge'), () => { close(); ctx.router?.go('#/settings?open=age'); })];
      }
      if (!hr && !env.ftp) {
        return [bySeg(), h('p', { class: 'sheet__lead' }, t('goalSheet.noFtp')),
          button('btn btn--sm', t('goalSheet.setFtp'), () => { close(); ctx.router?.go('#/settings?open=ftp'); }),
          h('p', { class: 'dq' }, icon('info', 'ic--sm'), t('goalSheet.noFtpHint'))];
      }
      const choices = [1, 2, 3, 4, 5].map((z) => {
        const o = hr ? hrZoneOption(z, env) : zoneOption(z, env);
        return h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': String(picks.zone === z),
          tabindex: picks.zone === z || (picks.zone === null && z === 1) ? '0' : '-1', onClick: () => pickZone(z) },
        h('span', { class: 'choice__radio', 'aria-hidden': 'true' }),
        h('span', { class: 'choice__title' },
          h('i', { class: 'choice__sw', dataset: { zone: o.key }, 'aria-hidden': 'true' }), o.title),
        o.sub && h('span', { class: 'choice__sub' }, o.sub));
      });
      const group = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': t('goalSheet.tab.zone'),
        onKeydown: (e) => moveZone(e) }, choices);
      const pickZone = (z) => {
        picks.zone = z;
        choices.forEach((c, i) => {
          c.setAttribute('aria-checked', String(i + 1 === z));
          c.tabIndex = i + 1 === z ? 0 : -1;
        });
        sync();
      };
      const moveZone = (e) => {
        const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        const next = Math.min(5, Math.max(1, (picks.zone ?? 0) + dir));
        pickZone(next);
        choices[next - 1].focus();
      };
      const label = t('goalSheet.howLong');
      const chips = chipRow(GOAL_CHIPS.zone, (n) => t('goal.chip.time', { n }), label,
        (n) => { stepper.set(n); picks.zoneMin = n; chips.select(n); sync(); });
      const stepper = numStepper({ value: picks.zoneMin, range: stepperRange('zone'), unit: t('unit.min'), label,
        onChange: (v) => { picks.zoneMin = v; chips.select(v); sync(); } });
      st.disposers.push(stepper.dispose);
      chips.select(picks.zoneMin);
      return [bySeg(), group, hr && h('p', { class: 'dq' }, icon('info', 'ic--sm'), t('goalSheet.hr.hint')),
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, label), chips.el, stepper.el)].filter(Boolean);
    };
    const apply = () => {
      const g = goalFromPicks(st.tab, picks, env.units);
      if (!g) return;
      st.result = g;
      close('done');
    };

    const body = h('div', { class: 'stack' }, seg, noZone && h('p', { class: 'dq' }, icon('info', 'ic--sm'),
      t('goalSheet.noPower')), panel);
    close = sheet(body, {
      title: t(ctx.recorder?.state === 'paused' ? 'goalSheet.titlePaused' : 'goalSheet.title'),
      cls: 'sheet--goal',
      actions: use,
      onClose: () => {
        disposePanel();
        resolve(st.result);
      },
    });
    showTab(st.tab);
    tabs[GOAL_TABS.indexOf(st.tab)]?.focus({ preventScroll: true });
  });
  promise.close = () => close();
  return promise;
}

// ---- "Bike not listed?" (UX §5.1.6) ----------------------------------------------------------------------------

/**
 * Help sheet for a bike missing from Chrome's list: the five steps, "Show all devices" (chooser without filters)
 * and "Open diagnostics". During an active ride with a held device, reconnecting needs no chooser, so "Show all
 * devices" is left out (mid-ride connects go through ctx.reconnectBike()).
 * @param {object} ctx
 * @returns {(reason?: string) => void} close
 */
export function openBikeNotListedSheet(ctx) {
  const steps = h('ol', null, [1, 2, 3, 4, 5].map((n) => h('li', null, t(`help.${n}`))));
  const showAll = !(rideActive(ctx) && ctx.bike?.canReconnect) && button('btn btn--primary btn--xl', t('help.showAll'),
    () => {
      quiet(ctx.connectBike?.({ acceptAll: true }), 'connectBike');   // first: the chooser needs the tap
      ctx.feedback?.unlock?.();
      close();
    }, icon('bluetooth'), { 'data-chooser': 'true' });
  const diag = button('btn btn--ghost', t('help.diag'), () => {
    close();
    ctx.router?.go('#/diagnostics');
  }, icon('diagnostics', 'ic--sm'));
  const close = sheet(steps, { title: t('help.title'), actions: [showAll, diag] });
  return close;
}

// ---- connection details (UX §5.2.9) ----------------------------------------------------------------------------

/**
 * Connection sheet of the real bike: status, last data, battery, power source; "Reconnect now" (or "Connect bike"
 * without a held device) while not connected; "Disconnect" and "Forget this bike" when no ride is active;
 * "Bike not listed?" and "Diagnostics". Rows refresh twice a second while open.
 * @param {object} ctx
 * @returns {(reason?: string) => void} close
 */
export function openConnectionSheet(ctx) {
  const bike = ctx.bike;
  const info = infoList([['status', t('conn.status')], ['lastData', t('conn.lastData')], ['battery', t('conn.battery')],
    ['power', t('conn.power')]]);
  const actions = h('div', { class: 'stack' });
  let shape = '';
  const refresh = () => {
    const state = bike.state;
    const connected = state === 'connected';
    info.set('status', connected ? t('conn.connected')
      : state === 'reconnecting' ? t('conn.reconnecting', { n: bike.reconnectAttempt || 1 })
        : state === 'requesting' || state === 'connecting' ? t('pill.connecting') : t('pill.notConnected'));
    const at = bike.lastDataAt;
    info.set('lastData', isNum(at) ? t('conn.lastDataValue', { s: fmtDec(Math.max(0, Date.now() - at) / 1000, 1) }) : null);
    const battery = bike.info?.battery;
    info.set('battery', isNum(battery) ? t('conn.batteryValue', { n: Math.round(battery) }) : null);
    const power = ctx.recorder?.sources?.power;
    info.set('power', power === 'estimate' ? t('conn.powerEst') : power === 'bike' ? t('conn.powerBike') : null);
    const next = `${connected}|${state === 'requesting' || state === 'connecting'}|${bike.canReconnect}|${rideActive(ctx)}|`
      + `${!!ctx.settings?.bike?.lastName}`;
    if (next !== shape) {
      shape = next;
      actions.replaceChildren(...connectionActions(ctx, close));
    }
  };
  const offs = ['state', 'info', 'retry'].map((type) => bike.on(type, refresh));
  const timer = setInterval(refresh, LIVE_MS);
  const title = bike.info?.name ?? ctx.settings?.bike?.lastName ?? t('bike.yourBike');
  const help = h('div', { class: 'bikecard__alt' },
    button('btn btn--text', t('bike.notListed'), () => openBikeNotListedSheet(ctx)),
    button('btn btn--text', t('err.diagnostics'), () => {
      close();
      ctx.router?.go('#/diagnostics');
    }, icon('diagnostics', 'ic--sm')));
  const close = sheet(h('div', { class: 'stack' }, info.el, help), {
    title,
    actions,
    onClose: () => {
      clearInterval(timer);
      for (const off of offs) off();
    },
  });
  refresh();
  return close;
}

function connectionActions(ctx, close) {
  const bike = ctx.bike;
  const state = bike.state;
  const busy = state === 'requesting' || state === 'connecting';
  const out = [];
  if (state !== 'connected') {
    if (bike.canReconnect || busy) {
      out.push(button(['btn btn--xl', busy && 'is-busy'], t('asleep.reconnectNow'),
        () => quiet(ctx.reconnectBike?.(), 'reconnectBike'), icon('refresh'),
        { 'aria-busy': busy ? 'true' : null, 'data-chooser': 'true' }));
    } else {
      out.push(button('btn btn--primary btn--xl', t('bike.connect'), () => {
        quiet(ctx.connectBike?.(), 'connectBike');
        ctx.feedback?.unlock?.();
      }, icon('bluetooth'), { 'data-chooser': 'true' }));
    }
  } else if (!rideActive(ctx)) {
    out.push(button('btn btn--ghost', t('bike.disconnect'), () => {
      quiet(ctx.disconnectBike?.(), 'disconnectBike');
      close();
    }));
  }
  if (!rideActive(ctx) && ctx.settings?.bike?.lastName) {
    out.push(button('btn btn--text btn--danger', t('set.bike.forget'), () => forgetBike(ctx, close)));
  }
  return out;
}

async function forgetBike(ctx, close) {
  const name = ctx.settings?.bike?.lastName ?? t('bike.yourBike');
  const ok = await confirm({ title: t('set.bike.forgetConfirm', { name }), okText: t('set.bike.forget'),
    cancelText: t('common.cancel'), danger: true });
  if (!ok) return;
  close();
  // forgetBike also lets go of the device held from this page life (no one-tap Reconnect to it afterwards)
  quiet(ctx.forgetBike ? ctx.forgetBike() : ctx.disconnectBike?.(), 'forgetBike');
  quiet(ctx.saveSettings?.({ bike: { lastId: null, lastName: null } }), 'saveSettings');
}

// ---- heart-rate strap (UX §5.1.6) ------------------------------------------------------------------------------

/** Strap lastErrorCode → the strap sheet's inline error (a cancelled chooser has none: the hint says what to do). */
const STRAP_ERRORS = Object.freeze({
  permission: 'err.permission', 'permission-location': 'err.permissionLegacy', 'bt-off': 'strap.err.btOff',
  gatt: 'strap.err.gatt', timeout: 'strap.err.timeout', 'no-service': 'strap.err.noService',
});

/**
 * Why the strap's last connect failed, while it rests (idle / disconnected / error): a strings key, or null. A
 * successful connect and Disconnect clear lastErrorCode, so the line goes with them.
 * @param {string} state hrm.state
 * @param {string|null|undefined} code hrm.lastErrorCode
 * @returns {string|null}
 */
export function strapErrorKey(state, code) {
  if (state !== 'idle' && state !== 'disconnected' && state !== 'error') return null;
  return typeof code === 'string' && Object.hasOwn(STRAP_ERRORS, code) ? STRAP_ERRORS[code] : null;
}

/**
 * Heart-rate strap sheet: Connect strap (chooser) while not connected — with the reason of the last failed connect
 * (strapErrorKey) — "{name} · ♥ 72 bpm · Connected" with
 * Disconnect and Forget (clears settings.hrm, no confirm) while connected; the hand-grips note at the bottom.
 * @param {object} ctx
 * @returns {(reason?: string) => void} close
 */
export function openHrStrapSheet(ctx) {
  const hrm = ctx.hrm;
  const body = h('div', { class: 'stack' });
  const actions = h('div', { class: 'stack' });
  const note = h('p', { class: 'dq' }, icon('info', 'ic--sm'), t('strap.grips'));
  const live = { bpm: null, at: 0 };
  let shape = '';
  let bpmNode = null;
  const bpmText = () => (live.bpm !== null && Date.now() - live.at <= 5000 ? fmtInt(live.bpm) : DASH);
  const render = () => {
    const state = hrm?.state ?? 'idle';
    const kind = state === 'connected' ? 'on' : state === 'reconnecting' ? 'lost'
      : state === 'requesting' || state === 'connecting' ? 'busy' : 'off';
    const errKey = kind === 'off' ? strapErrorKey(state, hrm?.lastErrorCode) : null;
    const next = `${kind}|${errKey ?? ''}`;
    if (next === shape) {
      if (bpmNode) setText(bpmNode, bpmText());
      return;
    }
    if (errKey && shape) announce(t(errKey));     // a failure while the sheet is open (not the one it opened with)
    shape = next;
    bpmNode = null;
    const name = hrm?.info?.name ?? ctx.settings?.hrm?.lastName ?? t('strap.title');
    if (kind === 'on' || kind === 'lost') {
      const line = kind === 'on' ? strapLine(name, (node) => { bpmNode = node; }, bpmText())
        : h('p', { class: 'bikecard__line' }, h('b', null, name), h('br'), t('tile.hrStrap'));
      body.replaceChildren(line, note);
      actions.replaceChildren(
        button('btn btn--ghost', t('strap.disconnect'), () => quiet(ctx.disconnectHrm?.(), 'disconnectHrm')),
        button('btn btn--text btn--danger', t('strap.forget'), () => {
          quiet(ctx.disconnectHrm?.(), 'disconnectHrm');
          quiet(ctx.saveSettings?.({ hrm: { lastId: null, lastName: null } }), 'saveSettings');
          close();
        }));
    } else {
      body.replaceChildren(...[errKey && h('p', { class: 'bikecard__error' }, icon('warning'), t(errKey)),
        h('p', { class: 'sheet__lead' }, t('strap.body')), h('p', { class: 'bikecard__hint' }, t('strap.hint')), note]
        .filter(Boolean));
      actions.replaceChildren(button(['btn btn--primary btn--xl', kind === 'busy' && 'is-busy'], t('strap.connect'),
        () => {
          quiet(ctx.connectHrm?.(), 'connectHrm');   // first: the chooser needs the tap
          ctx.feedback?.unlock?.();
        }, icon('heart'), { 'aria-busy': kind === 'busy' ? 'true' : null, 'data-chooser': 'true' }));
    }
  };
  const onData = (r) => {
    if (isNum(r?.heartRate)) {
      live.bpm = r.heartRate;
      live.at = Date.now();
      if (bpmNode) setText(bpmNode, bpmText());
    }
  };
  const offs = hrm ? [hrm.on('state', render), hrm.on('info', () => { shape = ''; render(); }), hrm.on('data', onData)]
    : [];
  const timer = setInterval(render, LIVE_MS);
  const close = sheet(body, {
    title: t('strap.title'),
    actions,
    onClose: () => {
      clearInterval(timer);
      for (const off of offs) off();
    },
  });
  render();
  return close;
}

/** "{name} · ♥ 72 bpm · Connected" with the heart icon before the bpm (strings carry no glyphs). */
function strapLine(name, keepBpm, bpm) {
  const parts = tParts('strap.connected', { name, bpm: '\u0000' });
  return h('p', { class: 'bikecard__live' }, parts.map((p) => {
    if (p.param !== 'bpm') return p.text;
    const node = h('b', null, bpm);
    keepBpm(node);
    return [icon('heart', 'ic--xs'), node];
  }));
}

// ---- demo bike (UX §5.2.9, §7.16) ------------------------------------------------------------------------------

/**
 * Demo bike sheet: cadence slider (0–120 rpm), "Hold the grips" switch, Stop pedalling, Drop the connection (an 8 s
 * drop) and — only while no ride is active — Leave demo. Talks to the simulator behind ctx.bike for each action.
 * @param {object} ctx
 * @returns {(reason?: string) => void} close
 */
export function openDemoSheet(ctx) {
  const sim = () => (ctx.bike?.isSim ? ctx.bike.source : null);
  const liveRpm = ctx.bike?.state === 'connected' ? ctx.recorder?.live?.cadence : null;
  let rpm = isNum(liveRpm) ? Math.min(DEMO_MAX_RPM, Math.max(0, Math.round(liveRpm))) : DEMO_DEFAULT_RPM;
  let grips = false;
  const rpmLabel = h('span', { class: 'list-row__value u-num' });
  const range = h('input', { class: 'range', type: 'range', min: '0', max: String(DEMO_MAX_RPM), step: '1',
    value: String(rpm), 'aria-label': t('demo.cadence') });
  const showRpm = () => {
    range.value = String(rpm);
    range.style.setProperty('--p', String(rpm / DEMO_MAX_RPM));
    setText(rpmLabel, `${rpm} ${t('unit.rpm')}`);
    range.setAttribute('aria-valuetext', `${rpm} ${t('unit.rpm')}`);
  };
  range.addEventListener('input', () => {
    rpm = Math.round(Number(range.value)) || 0;
    showRpm();
    sim()?.setRider?.({ cadence: rpm });
  });
  const gripSwitch = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': 'false',
    'aria-label': t('demo.grips'), onClick: () => {
      grips = !grips;
      gripSwitch.setAttribute('aria-checked', String(grips));
      sim()?.setRider?.({ holdGrips: grips });
    } }, h('span', { class: 'switch__thumb' }));
  const body = h('div', { class: 'stack' },
    h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('demo.cadence')),
      h('div', { class: 'row' }, range, rpmLabel)),
    h('div', { class: 'list' }, h('div', { class: 'list-row list-row--static' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('demo.grips'))), gripSwitch)),
    h('div', { class: 'bikecard__alt' },
      button('btn', t('demo.stop'), () => {
        rpm = 0;
        showRpm();
        sim()?.setRider?.({ cadence: 0 });
      }, icon('pause', 'ic--fill')),
      button('btn', t('demo.drop'), () => {
        sim()?.dropConnection?.(DEMO_DROP_MS);
        close();
      }, icon('bluetooth-off'))));
  const leave = !rideActive(ctx) && button('btn btn--text', t('demo.leave'), () => {
    close();
    quiet(ctx.stopDemo?.(), 'stopDemo');
  });
  showRpm();
  const close = sheet(body, { title: t('demo.title'), actions: leave || null });
  return close;
}

// ---- crash recovery (UX §5.11) ---------------------------------------------------------------------------------

/**
 * "Pick up where you left off?" — not dismissible. Resume ride (hidden for snapshots older than 6 h, when Save ride
 * becomes primary), Save ride, Discard (asks "Discard this ride? It can't be undone." first). The app acts on the
 * answer. Closing it from outside (dom.closeAll) leaves the promise pending.
 * @param {object} ctx
 * @param {object} snapshot recorder snapshot (startedAt, savedAt, preview { movingSec, distanceM, kcal })
 * @returns {Promise<'resume'|'save'|'discard'> & { close: () => void }}
 */
export function openCrashRecovery(ctx, snapshot) {
  let close = () => {};
  const promise = new Promise((resolve) => {
    const { body, stale } = recoveryText(snapshot, { units: ctx.settings?.units });
    let answered = false;
    const answer = (choice) => {
      if (answered) return;
      answered = true;
      close('done');
      resolve(choice);
    };
    const resume = !stale && button('btn btn--primary btn--xl', t('recover.resume'), () => answer('resume'),
      icon('play', 'ic--fill'));
    const save = button(['btn btn--xl', stale && 'btn--primary'], t('recover.save'), () => answer('save'),
      icon('check'));
    const discard = button('btn btn--danger btn--xl', t('recover.discard'), async () => {
      const ok = await confirm({ title: t('recover.discardConfirm'), okText: t('recover.discard'),
        cancelText: t('common.cancel'), danger: true });
      if (ok) answer('discard');
    }, icon('trash'));
    close = sheet(h('p', { class: 'sheet__lead' }, body), {
      title: t('recover.title'),
      dismissible: false,
      cls: 'sheet--recovery',
      actions: [resume, save, discard],
      initialFocus: resume || save,
    });
  });
  promise.close = () => close();
  return promise;
}
