// One category, "Machines" (4.0.1, UX §7.73, ARCHITECTURE §10 D63): the exercise bike (#/ride) and the treadmill, the
// rower and the cross-trainer (#/machine) are one place of the app — one tile on Train, one entry in Today's All
// features, one switch in Settings › General › Activities, one filter on Progress. Their two pages share this row of
// machines under the top bar (the look of Nutrition's and Body's sub-tabs, ./sub-tabs.js), and the tile opens the
// machine shown last on this phone (localStorage 'momentum.machine'), the bike at first. Without an exercise bike
// (Settings › Bike & heart-rate strap) the row holds the three others; whoever switched only Machines off in
// 3.13–4.0 has the bike alone, under its own name and without a row.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { activityOn } from '../core/settings.js';
import { MACHINE_ICON } from './machine-format.js';
import { saveType, savedType } from './machine-run.js';

const KEY = 'momentum.machine';
const OTHERS = Object.freeze(Object.keys(MACHINE_ICON));   // treadmill, rower, crosstrainer

const iconOf = (machine) => (machine === 'bike' ? 'bike' : MACHINE_ICON[machine]);
const hrefOf = (machine) => (machine === 'bike' ? '#/ride' : '#/machine');
const nameOf = (machine) => t(machine === 'bike' ? 'bikep.title' : `mach.type.${machine}`);

/**
 * The machines the rider uses, in the row's order.
 * @param {object|null|undefined} settings
 * @returns {('bike'|'treadmill'|'rower'|'crosstrainer')[]} empty once both are switched off
 */
export function machinesOf(settings) {
  return [...(activityOn(settings, 'bike') ? ['bike'] : []), ...(activityOn(settings, 'machines') ? OTHERS : [])];
}

/**
 * The machines one by one, for the search (4.6); empty while there is only one, which the category then stands for.
 * @param {object|null|undefined} settings
 * @returns {{ id: string, icon: string, name: string, label: string, href: string }[]} label: the name's copy key
 */
export function machineList(settings) {
  const list = machinesOf(settings);
  return list.length < 2 ? [] : list.map((id) => ({ id, icon: iconOf(id), name: nameOf(id),
    label: id === 'bike' ? 'bikep.title' : `mach.type.${id}`, href: id === 'bike' ? '#/ride' : `#/machine?show=${id}` }));
}

/** The category's name: "Machines", or "Bike" while the bike is the only one. @param {object|null|undefined} settings */
export const machinesTitle = (settings) => t(activityOn(settings, 'machines') ? 'mach.title' : 'bikep.title');

/** Keep the machine shown: the tile opens it next time. @param {string} machine */
export function rememberMachine(machine) {
  try { globalThis.localStorage?.setItem(KEY, machine); } catch { /* private mode */ }
  if (machine !== 'bike') saveType(machine);
}

/** The machine shown last on this phone, if the rider still uses it; else the bike, else the type picked last. */
export function lastMachine(settings) {
  const list = machinesOf(settings);
  let last = null;
  try { last = globalThis.localStorage?.getItem(KEY) ?? null; } catch { /* private mode */ }
  if (list.includes(last)) return last;
  return list.length && list[0] !== 'bike' ? savedType() : 'bike';
}

/**
 * Where the category opens, as Train's tile and All features show it.
 * @param {object|null|undefined} settings
 * @returns {{ icon: string, href: string, name: string }}
 */
export function machinesPlace(settings) {
  const machine = lastMachine(settings);
  return { icon: iconOf(machine), href: hrefOf(machine), name: machinesTitle(settings) };
}

/**
 * The row of machines, or null when there is nothing to choose. The other page takes this one's place in the history,
 * so Back leaves Machines however often the rider switched.
 * @param {object} ctx app context
 * @param {string} current the machine shown
 * @param {((machine: string) => boolean)|null} [onPick] the page's own switch: true when it showed the machine itself
 * @returns {HTMLElement|null}
 */
export function machineTabs(ctx, current, onPick = null) {
  const list = machinesOf(ctx.settings);
  if (list.length < 2) return null;
  const nav = h('nav', { class: 'subtabs', 'aria-label': t('mach.title') }, list.map((machine) => h('a', {
    class: ['subtab', 'fam-machines'], href: hrefOf(machine), dataset: { fk: `mach-${machine}`, machine },
    onClick: (e) => {
      e.preventDefault();
      if (e.currentTarget.getAttribute('aria-current') === 'page') {   // the same one again: back to the top
        nav.closest('.page')?.scrollTo?.({ top: 0, behavior: 'smooth' });
        return;
      }
      rememberMachine(machine);
      if (onPick?.(machine) === true) markMachine(nav, machine);
      else ctx.router?.go?.(hrefOf(machine), { replace: true });
    },
  },
  h('span', { class: 'subtab__ic', 'aria-hidden': 'true' }, icon(iconOf(machine))),
  h('span', { class: 'subtab__label' }, nameOf(machine)))));
  markMachine(nav, current);
  return nav;
}

/** Mark the machine shown. @param {HTMLElement|null} nav @param {string} machine */
export function markMachine(nav, machine) {
  for (const a of nav?.children ?? []) {
    if (a.dataset.machine === machine) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
