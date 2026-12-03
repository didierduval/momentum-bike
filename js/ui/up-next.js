// My week's sheet and the Up next card (2.4; UX_SPEC §7.46, §9.35, PLAN §1.5). The sheet (Workouts ⋯ › My week, and
// the card's My week button) has one picker per weekday, Monday first: nothing, a strength workout (the built-in ones,
// then your own), a ride goal (20 · 30 · 45 · 60 min) or a bike workout (the library's, then your own) — no ride and
// no bike workout without the bike (settings.activities.bike false). A change is saved at once (goals.week). The card
// sits at the top of the Workouts tab and on Ride home: today's item with Start (a strength workout starts; a ride or
// a bike workout becomes the next ride's goal, and the Workouts tab goes to Ride), else the next planned day, else
// the gentle Core 10 suggestion, else (Workouts tab only) an invitation to plan the week. What it shows comes from the
// pure js/core/my-week.js; the card reads the records itself and follows the 'settings', 'library' and ride events.

import { h as domH, icon as domIcon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE } from '../core/format.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../core/strength-library.js';
import { library as bikeLibraryOf, libraryWorkout, workoutGoal } from '../core/workouts.js';
import { RIDE_MINUTES, itemOfValue, itemValue, liveWeek, upNext, withDay } from '../core/my-week.js';
import { bikeRow, strengthRow, usualKnob } from './workouts-model.js';
import { reminderDays } from './reminders.js';

/** The view's element helpers (ctx.dom, as the Workouts tab's), else js/ui/dom.js's. */
const helpers = (ctx) => ({ h: ctx?.dom?.h ?? domH, icon: ctx?.dom?.icon ?? domIcon });

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const cap = (s) => (s ? s[0].toLocaleUpperCase(DATE_LOCALE) + s.slice(1) : s);

/** Whether the rider uses the bike (settings.activities.bike, true unless switched off). */
const bikeOn = (ctx) => ctx.settings?.activities?.bike !== false;

/**
 * The lookups of js/core/my-week.js: strength workouts (built-in, then your own in kv 'library') and bike workouts
 * (the library's in the rider's language, then settings.training.custom).
 * @param {object} ctx
 */
export function weekLookups(ctx) {
  const own = ctx.library?.get?.()?.workouts ?? [];
  const custom = Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : [];
  return {
    strength: (id) => strengthWorkoutById(id) ?? own.find((w) => w?.id === id) ?? null,
    bike: (id) => libraryWorkout(id, t) ?? custom.find((w) => w?.id === id) ?? null,
    bikeOn: bikeOn(ctx),
  };
}

/**
 * A live item's name: a strength workout's own name or its copy key, a bike workout's name, "Ride 30 min".
 * @param {{ type: string, sec?: number, workout?: object|null, id?: string }} item
 */
export function itemName(item) {
  if (!item) return '';
  if (item.type === 'ride') return t('myweek.ride', { n: Math.round(item.sec / 60) });
  const w = item.workout;
  if (typeof w?.name === 'string' && w.name) return w.name;
  return item.type === 'strength' ? t(`sw.${item.id}.name`) : String(item.id ?? '');
}

/** "Thursday", "Tomorrow", "Next Monday" — the day of a planned item ahead of today. */
function dayLabel(day, ahead) {
  if (ahead === 1) return t('upnext.tomorrow');
  const long = cap(reminderDays(DATE_LOCALE)[day]?.long ?? '');
  return ahead === 7 ? t('upnext.nextWeek', { day: long }) : long;
}

// ---- the My week sheet --------------------------------------------------------------------------------------------

/**
 * Open My week: seven pickers, Monday first; each change is saved at once.
 * @param {object} ctx
 * @returns {Function} the sheet's close
 */
export function openMyWeek(ctx) {
  const { h } = helpers(ctx);
  const days = reminderDays(DATE_LOCALE);
  const lib = ctx.library?.get?.() ?? null;
  const settings = ctx.settings ?? {};
  const withBike = bikeOn(ctx);
  const option = (value, label, selected) => h('option', { value, selected: selected || null }, label);
  const strength = [...STRENGTH_LIBRARY.map((w) => ({ id: w.id, name: t(`sw.${w.id}.name`) })),
    ...(lib?.workouts ?? []).filter((w) => w?.id).map((w) => ({ id: w.id, name: w.name || w.id }))];
  const bikes = withBike ? [...bikeLibraryOf(t).filter(Boolean),
    ...(Array.isArray(settings.training?.custom) ? settings.training.custom : [])].filter((w) => w?.id) : [];
  const picker = (i) => {
    const stored = settings.goals?.week?.[i] ?? null;
    const live = liveWeek(settings.goals?.week, weekLookups(ctx))[i];
    const cur = live ? itemValue(stored) : '';
    const minutes = [...RIDE_MINUTES];
    if (live?.type === 'ride' && !minutes.includes(live.sec / 60)) minutes.push(live.sec / 60);
    const sel = h('select', { class: 'input', id: `myweek-${i}`, dataset: { fk: `myweek-${i}` } },
      option('', t('myweek.none'), cur === ''),
      h('optgroup', { label: t('myweek.group.strength') },
        strength.map((w) => option(`s:${w.id}`, w.name, cur === `s:${w.id}`))),
      withBike && h('optgroup', { label: t('myweek.group.ride') },
        minutes.map((n) => option(`r:${n * 60}`, t('myweek.ride', { n }), cur === `r:${n * 60}`))),
      withBike && bikes.length > 0 && h('optgroup', { label: t('myweek.group.bike') },
        bikes.map((w) => option(`b:${w.id}`, w.name || w.id, cur === `b:${w.id}`))));
    sel.addEventListener('change', () => {
      const week = withDay(ctx.settings?.goals?.week, i, itemOfValue(sel.value));
      Promise.resolve(ctx.saveSettings?.({ goals: { week } })).catch((err) => {
        console.error('[my week] save', err);
        ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      });
    });
    return h('div', { class: 'field myweek__day' },
      h('label', { class: 'field__label', for: `myweek-${i}` }, cap(days[i]?.long ?? '')), sel);
  };
  const body = h('div', { class: 'myweek' },
    h('p', { class: 'myweek__lead' }, t(withBike ? 'myweek.lead' : 'myweek.leadNoBike')),
    Array.from({ length: 7 }, (_, i) => picker(i)));
  return (ctx.ui?.sheet ?? ctx.dom.sheet)(body, { title: t('myweek.title'), cls: 'sheet--myweek' });
}

// ---- the Up next card ---------------------------------------------------------------------------------------------

/**
 * The Up next card. `el` is a slot that holds the card or nothing (an empty slot takes no room).
 * @param {object} ctx
 * @param {{ where: 'workouts'|'home', track?: (close: Function) => Function, now?: () => number }} opts
 *   where: the Workouts tab (Start is the page's primary; "Plan your week" shows) or Ride home (a secondary Start)
 * @returns {{ el: Element, refresh: () => void, destroy: () => void }}
 */
export function createUpNext(ctx, { where = 'workouts', track = (c) => c, now = Date.now } = {}) {
  const { h, icon } = helpers(ctx);
  const st = { alive: true, records: null, key: '', pick: null, started: false, offs: [] };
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
    if (item.type === 'strength') {
      // inside the tap: the player's get-ready voice may play (ctx.train.start unlocks audio)
      const ok = ctx.train?.start?.({ workout: item.workout, from: where === 'home' ? '#/ride' : '#/workouts' }) === true;
      if (ok) st.started = true;
      else ctx.ui?.toast?.(t('err.generic'), { kind: 'warn' });
      return;
    }
    const goal = item.type === 'ride' ? { type: 'time', value: item.sec, zone: null } : workoutGoal(item.workout);
    try {
      if (typeof ctx.setGoal === 'function') ctx.setGoal(goal);   // the recorder's next ride and goals.ride
      else Promise.resolve(ctx.saveSettings?.({ goals: { ride: goal } })).catch(() => {});
    } catch (err) {
      console.error('[up next] goal', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    ctx.ui?.toast?.(t('upnext.goalSet', { name: itemName(item) }));
    if (where !== 'home') {
      st.started = true;
      ctx.router?.go?.('#/ride');
    }
  };

  const openWeek = () => track(openMyWeek(ctx));

  const metaOf = (item) => {
    if (item.type === 'strength') {
      const row = strengthRow(item.workout, { defaults: ctx.settings?.strength,
        equipment: ctx.library?.get?.()?.equipment ?? null });
      return row ? text(row.meta) : '';
    }
    if (item.type === 'bike') {
      const row = bikeRow(item.workout, usualKnob(ctx.settings));
      return row ? text(row.meta) : '';
    }
    return '';
  };

  const build = (pick) => {
    const primary = where === 'workouts';
    let title = '';
    let lines = [];
    let withStart = false;
    if (pick.kind === 'today') {
      title = t('upnext.today', { name: itemName(pick.item) });
      lines = [metaOf(pick.item)];
      withStart = true;
    } else if (pick.kind === 'next') {
      title = t('upnext.day', { day: dayLabel(pick.day, pick.ahead), name: itemName(pick.item) });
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
        h('button', { class: ['btn', 'btn--sm', withStart ? 'btn--ghost' : null], type: 'button',
          dataset: { fk: `upnext-week-${where}` }, onClick: openWeek }, t('myweek.title'))));
  };

  const render = () => {
    if (!st.alive || !st.records) return;
    let pick = null;
    try {
      pick = upNext({ week: ctx.settings?.goals?.week, records: st.records, now: now(), lookups: weekLookups(ctx) });
    } catch (err) {
      console.error('[up next] pick', err);
    }
    // Ride home stays the bike's: no "plan your week" there (UX §7.46)
    if (!pick || pick.kind === 'none' || (pick.kind === 'plan' && where === 'home')) pick = null;
    const key = pick ? JSON.stringify([pick.kind, pick.day, pick.ahead ?? 0, pick.doneToday ?? false,
      itemValue(pick.item), itemName(pick.item), pick.item ? metaOf(pick.item) : '']) : '';
    st.pick = pick;
    if (key === st.key) return;
    st.key = key;
    const active = globalThis.document?.activeElement;
    const had = !!(active && el.contains(active)) ? active.dataset?.fk ?? null : null;
    el.replaceChildren(...(pick ? [build(pick)] : []));
    if (had) (el.querySelector(`[data-fk="${had}"]`) ?? null)?.focus?.({ preventScroll: true });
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
    st.offs.push(ev.on('settings', render), ev.on('library', render));
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated', 'ride-resumed']) st.offs.push(ev.on(type, load));
  }
  const clock = setInterval(render, 60 * 1000);   // a new day at midnight
  clock?.unref?.();   // Node (tests): never keeps the process alive
  st.offs.push(() => clearInterval(clock));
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
