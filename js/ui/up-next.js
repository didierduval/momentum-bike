// The Up next card and My plans' shared UI pieces (2.4.1; UX_SPEC §7.46, §9.35). The card sits at the top of the
// Workouts tab and on Ride home: today's first item of the active plans with Start (a strength workout starts; a ride
// or a bike workout becomes the next ride's goal, and the Workouts tab goes to Ride) and Open plan, else the next
// planned day (4.18.0: on a free day first what stayed undone in the last two, "From Tuesday"), else the gentle
// Core 10 suggestion, else (Workouts tab only) "Make a plan". What it shows comes from the pure
// js/core/my-plans.js; the card reads the records itself and follows the 'settings', 'library' and ride events.
// Also here: the lookups, names and words every My plans screen uses (the plan page is views/my-plan.js), New plan,
// and the one-time move of 2.4.0's My week (settings.goals.week) into a plan named "My week".

import { h as domH, icon as domIcon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE, dateFormat } from '../core/format.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../core/strength-library.js';
import { library as bikeLibraryOf, libraryWorkout, workoutGoal } from '../core/workouts.js';
import {
  MY_PLAN_LIMITS, RIDE_MINUTES, addDays, comingUp, dayNum, itemOfValue, itemValue, itemsOn, liveItem, mondayOf, newPlan, nthOfMonth, putPlan,
  upNext, weekToPlan,
  weekdayOfKey,
} from '../core/my-plans.js';
import { dayKeyOf } from '../core/activity.js';
import { STYLES, styleOfWorkout } from '../core/exercises.js';   // 2.16.0: workouts grouped by kind
import { featureById } from '../core/feature-map.js';   // 4.0 (D61): a kind's icon
import { sportOf } from '../outdoor/geo.js';
import { bikeRow, strengthRow, usualKnob } from './workouts-model.js';
import { reminderDays } from './reminders.js';
import { comboSub } from './combo-run.js';   // 2.4.3: a session in a plan (combo-run.js imports this module back)
import { outdoorWorkoutById, outdoorWorkoutList } from '../core/outdoor-workouts.js';   // 3.1 outdoor workouts
import { outdoorWorkoutMeta, outdoorWorkoutName } from './outdoor-workout-words.js';

/** The view's element helpers (ctx.dom, as the Workouts tab's), else js/ui/dom.js's. */
export const helpers = (ctx) => ({ h: ctx?.dom?.h ?? domH, icon: ctx?.dom?.icon ?? domIcon });

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const cap = (s) => (s ? s[0].toLocaleUpperCase(DATE_LOCALE) + s.slice(1) : s);

/** Whether the rider uses the bike (settings.activities.bike, true unless switched off). */
export const bikeOn = (ctx) => ctx?.settings?.activities?.bike !== false;

/** The rider's plans (kv 'library'.plans). */
export const plansOf = (ctx) => ctx?.library?.get?.()?.plans ?? [];

/**
 * The lookups of js/core/my-plans.js: strength workouts (built-in, then your own in kv 'library'), bike workouts
 * (the library's in the rider's language, then settings.training.custom) and, from 2.4.3, sessions (kv
 * 'library'.combos).
 * @param {object} ctx
 */
export function planLookups(ctx) {
  const lib = ctx?.library?.get?.() ?? null;
  const own = lib?.workouts ?? [];
  const combos = lib?.combos ?? [];
  const custom = Array.isArray(ctx?.settings?.training?.custom) ? ctx.settings.training.custom : [];
  return {
    strength: (id) => strengthWorkoutById(id) ?? own.find((w) => w?.id === id) ?? null,
    bike: (id) => libraryWorkout(id, t) ?? custom.find((w) => w?.id === id) ?? null,
    session: (id) => combos.find((c) => c?.id === id) ?? null,
    outdoor: (id) => outdoorWorkoutById(id, lib),   // 3.1 an outdoor workout (yours, then the ready-made ones)
    bikeOn: bikeOn(ctx),
  };
}

/**
 * 3.2 (E2, D48): the days of this week (Monday first) your plans hold something on — the week strips draw them dashed
 * until done. Paused plans and items that no longer stand are left out.
 * @param {object} ctx
 * @param {number} [now]
 * @returns {Set<string>} day keys ('YYYY-MM-DD')
 */
export function plannedWeek(ctx, now = Date.now()) {
  const out = new Set();
  const plans = plansOf(ctx);
  if (!plans.length) return out;
  const lookups = planLookups(ctx);
  const monday = dayKeyOf(mondayOf(now));
  for (let i = 0; i < 7; i += 1) {
    const key = addDays(monday, i);
    if (key && itemsOn(plans, key, lookups).length) out.add(key);
  }
  return out;
}

/**
 * An item's name: a strength workout's own name or its copy key, a bike workout's name, "Ride 30 min".
 * @param {{ type: string, sec?: number, workout?: object|null, id?: string }} item a live item
 */
export function itemName(item) {
  if (!item) return '';
  if (item.type === 'ride') return t('myplan.ride', { n: Math.round(item.sec / 60) });
  // 3.1: an outdoor workout of a plan, by its name
  if (item.type === 'outdoor' && item.workout) return outdoorWorkoutName(item.workout);
  // 2.16.0: a session's walk, run or ride outside, "Run outside 30 min"
  if (item.type === 'outdoor') return t(`combo.out.${sportOf(item.sport)}`, { n: Math.round(item.sec / 60) });
  const w = item.workout;
  let name;
  if (typeof w?.name === 'string' && w.name) name = w.name;
  else if (item.type === 'session') name = t('combo.untitled');
  else name = item.type === 'strength' ? t(`sw.${item.id}.name`) : String(item.id ?? '');
  // 2.9.0: a ready-made plan's later weeks: "Full body circuit · one more round"
  return item.type === 'strength' && item.more > 0 ? t('plan.ready.more', { name }) : name;
}

/** A day key as a local date at noon. */
const dateOf = (key) => {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const fmt = (key, opts) => dateFormat(DATE_LOCALE, opts).format(dateOf(key));

/** "Thu 3 Dec". */
export const shortDay = (key) => fmt(key, { weekday: 'short', day: 'numeric', month: 'short' });
/** "Thu 3 Dec 2026". */
export const longDay = (key) => fmt(key, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** "Thursday" (capitalised). */
const weekdayName = (i) => cap(reminderDays(DATE_LOCALE)[i]?.long ?? '');

/**
 * A planned day in words, from today: Today, Tomorrow, the weekday within six days, else "Thu 17 Dec".
 * @param {string} key
 * @param {string} today
 */
export function dayWord(key, today) {
  const ahead = dayNum(key) - dayNum(today);
  if (ahead === 0) return t('day.today');
  if (ahead === 1) return t('upnext.tomorrow');
  if (ahead > 1 && ahead < 7) return weekdayName(weekdayOfKey(key));
  return shortDay(key);
}

/** 4.18.0: a planned day inside a sentence, in small letters where the language has them: "yesterday", « mardi », „morgen“. */
function dayInline(key, today) {
  const ahead = dayNum(key) - dayNum(today);
  if (ahead === -1) return t('wp.day.yesterday');
  if (ahead === 1) return t('upnext.tomorrow').toLocaleLowerCase(DATE_LOCALE);
  return Math.abs(ahead) < 7 ? reminderDays(DATE_LOCALE)[weekdayOfKey(key)]?.long ?? '' : shortDay(key);
}

/** 4.18.0: "Then tomorrow: Core 10" under what is still open; '' without a next planned day. */
function thenLine(pick, today) {
  const { then } = pick;
  if (!then) return '';
  // "From Tuesday … Then Tuesday" reads as one day: its date there
  const day = weekdayOfKey(then.key) === weekdayOfKey(pick.key) ? shortDay(then.key) : dayInline(then.key, today);
  return t('upnext.then', { day, name: itemName(then.item) });
}

/**
 * A rule in words: "Every 2 weeks on Mon, Thu · from Thu 3 Dec 2026 · until Fri 5 Mar 2027".
 * @param {import('../core/my-plans.js').Rule} rule
 */
export function ruleText(rule) {
  if (!rule) return '';
  const n = rule.every;
  const one = n === 1;
  const names = reminderDays(DATE_LOCALE);
  let head;
  switch (rule.freq) {
    case 'day': head = one ? t('myplan.rule.day1') : t('myplan.rule.dayN', { n }); break;
    case 'week': {
      const days = rule.days.map((c) => names.find((d) => d.code === c)?.short ?? c).join(', ');
      head = t(one ? 'myplan.rule.week1' : 'myplan.rule.weekN', { n, days });
      break;
    }
    case 'month':
      head = rule.monthBy === 'weekday'
        ? t(one ? 'myplan.rule.monthDay1' : 'myplan.rule.monthDayN', { n, nth: t(`myplan.nth.${nthOfMonth(rule.start)}`),
          day: names[weekdayOfKey(rule.start)]?.long ?? '' })
        : t(one ? 'myplan.rule.month1' : 'myplan.rule.monthN', { n, d: Number(rule.start.slice(8)) });
      break;
    case 'year':
      head = t(one ? 'myplan.rule.year1' : 'myplan.rule.yearN', { n,
        date: fmt(rule.start, { day: 'numeric', month: 'short' }) });
      break;
    default: return t('myplan.rule.once', { date: longDay(rule.start) });
  }
  const parts = [head, t('myplan.rule.from', { date: longDay(rule.start) })];
  if (rule.end === 'on') parts.push(t('myplan.rule.until', { date: longDay(rule.until) }));
  if (rule.end === 'after') parts.push(rule.count === 1 ? t('myplan.rule.time1') : t('myplan.rule.times', { n: rule.count }));
  return parts.join(' · ');
}

/** A WHAT's name, or why it no longer shows ("Workout not found", "Needs the bike"); `more`: an entry's extra rounds. */
export function whatText(ctx, what, lookups = planLookups(ctx), more = null) {
  if (!what) return '';
  if (what.type === 'session') {   // 2.4.3
    const c = lookups.session?.(what.id) ?? null;
    if (!c) return t('combo.notInPlan');
    if (!lookups.bikeOn && c.parts?.some((p) => p?.type !== 'strength')) return t('myplan.needsBike');
    return c.name || t('combo.untitled');
  }
  if (what.type === 'outdoor') {   // 3.1
    const w = lookups.outdoor?.(what.id) ?? null;
    return w ? outdoorWorkoutName(w) : t('myplan.gone');
  }
  if (what.type !== 'strength' && !lookups.bikeOn) return t('myplan.needsBike');
  const w = what.type === 'strength' ? lookups.strength(what.id) : what.type === 'bike' ? lookups.bike(what.id) : null;
  if (what.type !== 'ride' && !w) return t('myplan.gone');
  return itemName({ ...what, workout: w, more: what.type === 'strength' ? more : null });
}

/**
 * A plan's line in lists: "Off", "Nothing in it yet", "Next: Thursday · Legs and glutes", "Nothing coming up".
 * @param {object} ctx
 * @param {object} plan
 * @param {number} [now]
 */
export function planSub(ctx, plan, now = Date.now()) {
  if (plan.paused) return t('myplan.paused');
  if (!plan.entries.length) return t('myplan.empty');
  const today = dayKeyOf(now);
  const next = comingUp(plan, today, planLookups(ctx), { limit: 1 })[0];
  return next ? t('myplan.next', { day: dayWord(next.key, today), name: itemName(next.item) }) : t('myplan.nothingAhead');
}

/**
 * The strength workouts a picker offers (2.16.0): built-in, then yours, each with its kind (exercises.styleOfWorkout:
 * strength, stretch, mobility, yoga or pilates) and its name.
 * @param {object} ctx
 * @returns {{ id: string, name: string, style: string }[]}
 */
export function strengthChoices(ctx) {
  const lib = ctx?.library?.get?.() ?? null;
  return [...STRENGTH_LIBRARY.map((w) => ({ id: w.id, name: t(`sw.${w.id}.name`), style: styleOfWorkout(w) })),
    ...(lib?.workouts ?? []).filter((w) => w?.id).map((w) => ({ id: w.id, name: w.name || w.id,
      style: styleOfWorkout(w) }))];
}

/**
 * The bike workouts a picker offers (2.16.0, as 2.4.1's): the library's in the rider's language, then yours
 * (settings.training.custom); none without the bike.
 * @param {object} ctx
 * @returns {object[]}
 */
export function bikeChoices(ctx) {
  if (!bikeOn(ctx)) return [];
  return [...bikeLibraryOf(t).filter(Boolean),
    ...(Array.isArray(ctx?.settings?.training?.custom) ? ctx.settings.training.custom : [])].filter((w) => w?.id);
}

/** The picker's group title of each kind of workout (2.16.0). */
export const STYLE_GROUP = Object.freeze({ strength: 'myplan.group.strength', stretch: 'myplan.group.stretch',
  mobility: 'myplan.group.mobility', yoga: 'myplan.group.yoga', pilates: 'myplan.group.pilates' });

/**
 * The WHAT picker: Pick… · strength workouts (built-in, then yours; 2.16.0 in groups: strength, stretching, mobility,
 * yoga, Pilates) · rides · bike workouts · sessions (2.4.3; no rides, no bike workouts and no session with a bike part
 * without the bike). A WHAT no longer there keeps its option, so opening an entry never changes it.
 * @param {object} ctx
 * @param {string} value itemValue() of the current WHAT ('' for none)
 * @param {string} id the element id
 * @param {{ minutes?: number[], sessions?: boolean }} [opts] the ride lengths offered (2.4.2 sessions add 5 and 10
 *   min); sessions: offer the rider's sessions (not inside a session)
 */
export function whatSelect(ctx, value, id, { minutes: rides = RIDE_MINUTES, sessions = true } = {}) {
  const { h } = helpers(ctx);
  const lib = ctx.library?.get?.() ?? null;
  const withBike = bikeOn(ctx);
  const option = (v, label) => h('option', { value: v, selected: v === value || null }, label);
  const strength = strengthChoices(ctx);
  const bikes = bikeChoices(ctx);
  const minutes = [...rides];
  const rideNow = /^r:(\d+)$/.exec(value);
  if (rideNow && !minutes.includes(Number(rideNow[1]) / 60)) minutes.push(Number(rideNow[1]) / 60);
  const combos = sessions ? (lib?.combos ?? []).filter((c) => c?.id && c.parts?.length
    && (withBike || c.parts.every((p) => p?.type === 'strength' || p?.type === 'outdoor'))) : [];
  const outdoor = outdoorWorkoutList(lib);   // 3.1: yours, then the ready-made ones
  const values = new Set(['', ...strength.map((w) => `s:${w.id}`), ...bikes.map((w) => `b:${w.id}`),
    ...(withBike ? minutes.map((n) => `r:${n * 60}`) : []), ...combos.map((c) => `c:${c.id}`),
    ...outdoor.map((w) => `o:${w.id}`)]);
  return h('select', { class: 'input', id, dataset: { fk: id } },
    option('', t('myplan.pick')),
    !values.has(value) && option(value, t('myplan.gone')),
    STYLES.map((st) => {
      const of = strength.filter((w) => w.style === st);
      return of.length > 0 && h('optgroup', { label: t(STYLE_GROUP[st]) }, of.map((w) => option(`s:${w.id}`, w.name)));
    }),
    withBike && h('optgroup', { label: t('myplan.group.ride') },
      minutes.map((n) => option(`r:${n * 60}`, t('myplan.ride', { n })))),
    withBike && bikes.length > 0 && h('optgroup', { label: t('myplan.group.bike') },
      bikes.map((w) => option(`b:${w.id}`, w.name || w.id))),
    h('optgroup', { label: t('ow.group') }, outdoor.map((w) => option(`o:${w.id}`, outdoorWorkoutName(w)))),
    combos.length > 0 && h('optgroup', { label: t('combo.sec') },
      combos.map((c) => option(`c:${c.id}`, c.name || t('combo.untitled')))));
}

/**
 * New plan: an empty plan named "My plan" (made unique), saved first in the list, and its page opened.
 * @param {object} ctx
 * @returns {Promise<string|null>} its id
 */
export async function createPlan(ctx) {
  let id = null;
  let full = false;
  try {
    await ctx.library.update((lib) => {
      const list = lib.plans ?? [];
      const p = newPlan({ now: Date.now(), name: t('myplan.untitled'), taken: list.map((x) => x.id),
        names: list.map((x) => x.name) });
      const r = putPlan(list, p);
      full = !r.saved;
      if (r.saved) {
        lib.plans = r.list;
        id = p.id;
      }
    });
  } catch (err) {
    console.warn('[my plans] not created', err);
    ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
    return null;
  }
  if (full) {
    ctx.ui?.toast?.(t('myplan.full'), { kind: 'warn' });
    return null;
  }
  if (id) ctx.router?.go?.(`#/myplan/${encodeURIComponent(id)}`);
  return id;
}

/** 4.17.1 myplan.weekName in every language: your week keeps its name when the app's language changes. */
export const WEEK_NAMES = Object.freeze(['My week', 'Ma semaine', 'Meine Woche']);

/**
 * 4.17.1 "Add to my week" of a workout's and a session's ⋯ menu: the entry sheet of your week with it filled in. Your
 * week: the plan of that name, else the first one, of those that are on and have room. None: a new one that is kept
 * with its first entry (views/my-plan.js).
 * @param {object} ctx
 * @param {{ type: string, id: string }} what
 */
export function addToWeek(ctx, what) {
  const plans = plansOf(ctx);
  const open = plans.filter((p) => p?.id && !p.paused && p.entries.length < MY_PLAN_LIMITS.entries);
  const plan = open.find((p) => WEEK_NAMES.includes(p.name)) ?? open[0] ?? null;
  if (!plan && plans.length >= MY_PLAN_LIMITS.plans) {
    ctx.ui?.toast?.(t('myplan.full'), { kind: 'warn' });
    return;
  }
  ctx.router?.go?.(`#/myplan/${plan ? encodeURIComponent(plan.id) : 'new'}?add=${encodeURIComponent(itemValue(what))}`);
}

let moving = null;

/**
 * 2.4.0's My week, once: a non-empty settings.goals.week becomes a plan named "My week" (first in the list), then the
 * week is cleared. Runs at most once at a time; a full or newer library leaves the week as it is.
 * @param {object} ctx
 * @returns {Promise<void>}
 */
export function moveMyWeek(ctx) {
  const week = ctx?.settings?.goals?.week;
  if (moving || !Array.isArray(week) || !week.some(Boolean) || typeof ctx.library?.update !== 'function') {
    return moving ?? Promise.resolve();
  }
  moving = (async () => {
    let saved = false;
    try {
      await ctx.library.update((lib) => {
        const list = lib.plans ?? [];
        const p = weekToPlan(week, { now: Date.now(), name: t('myplan.weekName'), taken: list.map((x) => x.id),
          names: list.map((x) => x.name) });
        const r = p ? putPlan(list, p) : { saved: false };
        if (r.saved) lib.plans = r.list;
        saved = r.saved;
      });
      if (saved) await ctx.saveSettings?.({ goals: { week: [null, null, null, null, null, null, null] } });
    } catch (err) {
      console.warn('[my plans] My week not moved', err);
    } finally {
      moving = null;
    }
  })();
  return moving;
}

// ---- the Up next card ---------------------------------------------------------------------------------------------

/**
 * 4.17.0 (Q4): the page of what is planned, where it starts: a strength workout's, a session's, Outside with the workout
 * chosen. A bike workout and a ride have none (null): the Bike page with that goal is theirs.
 * @param {{ type?: string, id?: string|null }|null|undefined} item
 * @returns {string|null}
 */
export function pageOfItem(item) {
  const id = typeof item?.id === 'string' && item.id ? encodeURIComponent(item.id) : null;
  if (!id) return null;
  if (item.type === 'strength') return `#/workout/${id}`;
  if (item.type === 'session') return `#/combo/${id}`;
  return item.type === 'outdoor' ? `#/outdoor?w=${id}` : null;
}

/**
 * 4.17.1: the address a planned thing opens from outside the page (the Android app's Up next widget; GlanceModel.kt takes
 * no other): its page, for a ride the Bike page that chooses it (chooseRideOf). It never starts anything.
 * @param {{ type?: string, id?: string|null, sec?: number }|null|undefined} item @returns {string} '' without one
 */
export function addressOfItem(item) {
  const ride = item?.type === 'bike' || item?.type === 'ride' ? itemValue(item) : '';
  return pageOfItem(item) ?? (ride ? `#/ride?pick=${ride}` : '');
}

/**
 * A planned ride becomes the next ride's goal, and says so.
 * @param {object} ctx @param {object} item a live item @returns {boolean} false: it went wrong, and said so
 */
function chooseRide(ctx, item) {
  const goal = item.type === 'ride' ? { type: 'time', value: item.sec, zone: null } : workoutGoal(item.workout);
  try {
    if (typeof ctx.setGoal === 'function') ctx.setGoal(goal);   // the recorder's next ride and goals.ride
    else Promise.resolve(ctx.saveSettings?.({ goals: { ride: goal } })).catch(() => {});
  } catch (err) {
    console.error('[up next] goal', err);
    ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    return false;
  }
  ctx.ui?.toast?.(t('upnext.goalSet', { name: itemName(item) }));
  return true;
}

/** 4.17.1: the ride an address names (`#/ride?pick=b:…`), chosen as by a tap on Up next; one that is gone changes nothing. */
export function chooseRideOf(ctx, value) {
  const item = liveItem(itemOfValue(value), planLookups(ctx));
  return item?.type === 'ride' || item?.type === 'bike' ? chooseRide(ctx, item) : false;
}

/**
 * The Up next card. `el` is a slot that holds the card or nothing (an empty slot takes no room).
 * 3.5 (D51, UX §7.64): Train's is Today — on a day with something planned its name, its line and one big Start (the
 * page's only gradient); a later day's item a quiet line that opens it (4.17.0: itself, no longer its plan); no "Make a
 * plan" (Create's).
 * @param {object} ctx
 * @param {{ where: 'workouts'|'home'|'today', now?: () => number, onPick?: ((kind: string|null) => void)|null }} opts
 *   where: Train (Start is the page's primary), Ride home (a secondary Start, "Make a plan" never) or 4.0 (D61) Today
 *   (one row with a round Start); onPick (3.5): told
 *   what the card shows ('today', 'open' (4.18.0), 'next', 'suggest' or null) each time that changes
 * @returns {{ el: Element, refresh: () => void, destroy: () => void }}
 */
export function createUpNext(ctx, { where = 'workouts', now = Date.now, onPick = null } = {}) {
  const { h, icon } = helpers(ctx);
  const st = { alive: true, records: null, key: '', pick: null, started: false, offs: [], kind: undefined };
  const el = h('div', { class: 'upnext-slot', dataset: { where } });

  const busy = () => {
    try {
      return typeof ctx.activity === 'function' ? !!ctx.activity() : false;
    } catch {
      return false;
    }
  };

  const start = () => {
    const pick = st.pick;
    if (!pick?.item || st.started) return;
    if (busy()) {
      ctx.ui?.toast?.(t('wt.busy'), { kind: 'warn' });
      return;
    }
    const item = pick.item;
    if (item.type === 'session') {   // 2.4.3: the session starts (its first part: the player, or the bike's goal)
      if (ctx.combo?.start?.(item.workout) === true) st.started = true;
      else if (!ctx.combo?.active) ctx.ui?.toast?.(t('err.generic'), { kind: 'warn' });
      return;
    }
    if (item.type === 'outdoor') {   // 3.1: the Outside start page with the workout picked (Start is there)
      st.started = true;
      ctx.router?.go?.(`#/outdoor?w=${encodeURIComponent(item.id)}`);
      return;
    }
    if (item.type === 'strength') {
      // inside the tap: the player's get-ready voice may play (ctx.train.start unlocks audio)
      const ok = ctx.train?.start?.({ workout: item.workout, from: where === 'home' ? '#/ride' : where === 'today' ? '#/today' : '#/workouts' }) === true;
      if (ok) st.started = true;
      else ctx.ui?.toast?.(t('err.generic'), { kind: 'warn' });
      return;
    }
    if (!chooseRide(ctx, item)) return;
    if (where !== 'home') {
      st.started = true;
      ctx.router?.go?.('#/ride');
    }
  };

  /** 4.17.0: a tap on the row, whatever the day: its own page, or for a ride the Bike page with it chosen. */
  const open = () => {
    const page = pageOfItem(st.pick?.item);
    if (page) ctx.router?.go?.(page);
    else start();
  };

  const metaOf = (item) => {
    if (item.type === 'session') return comboSub(ctx, item.workout);   // 2.4.3 "About 15 min · 2 parts"
    if (item.type === 'strength') {
      const row = strengthRow(item.workout, { defaults: ctx.settings?.strength,
        equipment: ctx.library?.get?.()?.equipment ?? null });
      return row ? text(row.meta) : '';
    }
    if (item.type === 'bike') {
      const row = bikeRow(item.workout, usualKnob(ctx.settings));
      return row ? text(row.meta) : '';
    }
    if (item.type === 'outdoor' && item.workout) {   // 3.1
      return outdoorWorkoutMeta(item.workout, ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');
    }
    return '';
  };

  /** 3.5 (D51): Train's Today — a day ahead as a quiet line (a tap opens it), today's item with one big Start (4.18.0:
   * and one still open from the last two days). */
  const buildToday = (pick, today) => {
    const id = 'upnext-workouts';
    const name = itemName(pick.item);
    const meta = metaOf(pick.item);
    if (pick.kind === 'next') {
      const when = dayWord(pick.key, today);
      return h('button', { class: 'card tr-today tr-today--next', type: 'button', dataset: { fk: 'upnext-open-workouts',
        kind: pick.kind }, 'aria-label': t('upnext.day', { day: when, name }), onClick: open },
      h('span', { class: 'tr-today__text' },
        h('span', { class: 'overline tr-today__when' }, when),
        h('span', { class: 'tr-today__name' }, name),
        pick.doneToday && h('span', { class: 'tr-today__meta' }, t('upnext.doneToday')),
        meta && h('span', { class: 'tr-today__meta' }, meta)),
      icon('chevron-right', 'tr-today__chev'));
    }
    const gentle = pick.kind === 'suggest';
    const when = pick.kind === 'today' ? t('day.today') : pick.kind === 'open' ? t('upnext.from', { day: dayInline(pick.key, today) })
      : t('upnext.title');
    const lines = gentle ? [t('upnext.suggestWhy'), meta]
      : [meta, pick.more > 0 ? t('upnext.alsoToday', { n: pick.more }) : '', thenLine(pick, today)];
    return h('section', { class: 'card tr-today', 'aria-labelledby': `${id}-pick`, dataset: { kind: pick.kind } },
      h('div', { class: 'tr-today__text' },
        h('h2', { class: 'overline tr-today__when' }, when),
        h('p', { class: 'tr-today__name', id: `${id}-pick` }, gentle ? t('upnext.suggest', { name }) : name),
        lines.filter(Boolean).map((line) => h('p', { class: 'tr-today__meta' }, line))),
      h('button', { class: 'btn btn--primary btn--block tr-today__go', type: 'button', dataset: { fk: 'upnext-start-workouts' },
        'aria-describedby': `${id}-pick`, onClick: start }, icon('play', 'ic--fill'), t('upnext.start')));
  };

  /** 4.0 (D61): Today's row — the kind's icon, what comes next, and a round Start; a tap on the row opens it. */
  const buildRow = (pick, today) => {
    const { item, kind } = pick;
    const name = itemName(item);
    const when = kind === 'today' ? t('day.today') : kind === 'next' ? dayWord(pick.key, today)
      : kind === 'open' ? t('upnext.from', { day: dayInline(pick.key, today) }) : t('upnext.title');
    const line = [kind === 'today' && pick.more > 0 ? t('upnext.alsoToday', { n: pick.more }) : '',
      kind === 'next' && pick.doneToday ? t('upnext.doneToday') : '', metaOf(item)].filter(Boolean).join(' · ');
    const then = thenLine(pick, today);
    // a bike workout has no place of its own (4.0.1, D63: the bike is one of the machines): the bike's icon, as below
    const place = item.type === 'strength' ? featureById(styleOfWorkout(item.workout))
      : item.type === 'outdoor' ? featureById('outdoor') : null;
    return h('section', { class: ['dtile', 'dnext', `fam-${item.type === 'session' ? 'strength' : place?.id ?? 'bike'}`],
      dataset: { kind } },
    h('button', { class: 'dnext__open', type: 'button', dataset: { fk: 'upnext-open-today' },
      onClick: open },
    h('span', { class: 'dtile__ic', 'aria-hidden': 'true' }, icon(item.type === 'session' ? 'activity' : place?.icon ?? 'bike')),
    h('span', { class: 'dnext__text' },
      h('span', { class: 'overline dnext__when' }, when),
      h('span', { class: 'dnext__name' }, name),
      line && h('span', { class: 'dtile__sub' }, line),
      then && h('span', { class: 'dtile__sub' }, then))),
    kind !== 'next' && h('button', { class: 'dnext__go', type: 'button', 'aria-label': t('today.next.start', { name }),
      dataset: { fk: 'upnext-start-today' }, onClick: start }, icon('play', 'ic--fill')));
  };

  const build = (pick, today) => {
    if (where === 'today') return buildRow(pick, today);
    if (where === 'workouts') return buildToday(pick, today);
    const primary = where === 'workouts';
    let title = '';
    let lines = [];
    let withStart = false;
    if (pick.kind === 'today') {
      title = t('upnext.today', { name: itemName(pick.item) });
      lines = [metaOf(pick.item), pick.more > 0 ? t('upnext.alsoToday', { n: pick.more }) : ''];
      withStart = true;
    } else if (pick.kind === 'next') {
      title = t('upnext.day', { day: dayWord(pick.key, today), name: itemName(pick.item) });
      lines = [pick.doneToday ? t('upnext.doneToday') : '', metaOf(pick.item)];
    } else if (pick.kind === 'suggest') {
      title = t('upnext.suggest', { name: itemName(pick.item) });
      lines = [t('upnext.suggestWhy'), metaOf(pick.item)];
      withStart = true;
    } else {
      title = t('upnext.plan');
      lines = [t(bikeOn(ctx) ? 'upnext.planWhy' : 'upnext.planWhyNoBike')];
    }
    const id = `upnext-${where}`;
    const planId = pick.plan?.id ?? null;
    const second = planId
      ? h('button', { class: ['btn', 'btn--sm', withStart && 'btn--ghost'], type: 'button',
        dataset: { fk: `upnext-open-${where}` }, onClick: () => ctx.router?.go?.(`#/myplan/${encodeURIComponent(planId)}`) },
      t('myplan.open'))
      : h('button', { class: ['btn', 'btn--sm', withStart && 'btn--ghost'], type: 'button',
        dataset: { fk: `upnext-new-${where}` }, onClick: () => createPlan(ctx) }, t('myplan.new'));
    return h('section', { class: 'card coach upnext', 'aria-labelledby': `${id}-title`, dataset: { kind: pick.kind } },
      h('span', { class: 'coach__ic', 'aria-hidden': 'true' }, icon(pick.kind === 'plan' ? 'calendar' : 'sparkle')),
      h('div', { class: 'coach__text' },
        h('h2', { class: 'overline', id: `${id}-title` }, t('upnext.title')),
        h('p', { class: 'coach__pick', id: `${id}-pick` }, title),
        lines.filter(Boolean).map((line) => h('p', { class: 'coach__why' }, line))),
      h('div', { class: 'coach__actions' },
        withStart && h('button', { class: ['btn', 'btn--sm', primary && 'btn--primary'], type: 'button',
          dataset: { fk: `upnext-start-${where}` }, 'aria-describedby': `${id}-pick`, onClick: start },
        icon('play', 'ic--fill'), t('upnext.start')),
        second));
  };

  const render = () => {
    if (!st.alive || !st.records) return;
    const at = now();
    const today = dayKeyOf(at);
    let pick = null;
    try {
      pick = upNext({ plans: plansOf(ctx), records: st.records, now: at, lookups: planLookups(ctx) });
    } catch (err) {
      console.error('[up next] pick', err);
    }
    // 4.18.0: on a free day what is still open takes the place of the next day's line, which follows it as "Then …"
    if (pick?.open && where !== 'home') pick = { kind: 'open', ...pick.open, then: pick.kind === 'next' ? pick : null };
    // Ride home stays the bike's: no "Make a plan" there (UX §7.46); 3.5 (D51) nor on Train (making is Create's)
    if (!pick || pick.kind === 'none' || pick.kind === 'plan') pick = null;
    const kind = pick?.kind ?? null;
    if (kind !== st.kind) {
      st.kind = kind;
      try { onPick?.(kind); } catch (err) { console.error('[up next] onPick', err); }
    }
    // today: the same day is "Thursday", then "Tomorrow" (4.18.0: also "yesterday", then "Tuesday")
    const key = pick ? JSON.stringify([today, pick.kind, pick.key ?? today, pick.more ?? 0, pick.doneToday ?? false,
      pick.plan?.id ?? '', itemValue(pick.item), itemName(pick.item), pick.item ? metaOf(pick.item) : '', thenLine(pick, today)]) : '';
    st.pick = pick;
    if (key === st.key) return;
    st.key = key;
    const active = globalThis.document?.activeElement;
    const had = active && typeof el.contains === 'function' && el.contains(active) ? active.dataset?.fk ?? null : null;
    el.replaceChildren(...(pick ? [build(pick, today)] : []));
    if (had) el.querySelector?.(`[data-fk="${had}"]`)?.focus?.({ preventScroll: true });
  };

  const load = async () => {
    try {
      const list = await ctx.db?.rides?.list?.();
      if (!st.alive) return;
      st.records = Array.isArray(list) ? list : [];
    } catch (err) {
      if (!st.alive) return;
      st.records = [];
      if (err?.code !== 'unavailable') console.error('[up next] records', err);
    }
    render();
  };

  const ev = ctx.events;
  if (typeof ev?.on === 'function') {
    st.offs.push(ev.on('settings', render), ev.on('library', render), ev.on('day', render));
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated', 'ride-resumed']) st.offs.push(ev.on(type, load));
  }
  const clock = setInterval(render, 60 * 1000);   // a new day at midnight
  clock?.unref?.();   // Node (tests): never keeps the process alive
  st.offs.push(() => clearInterval(clock));
  moveMyWeek(ctx);
  load();

  return {
    el,
    refresh: render,
    destroy() {
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
    },
  };
}
