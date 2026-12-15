// 4.15 (ARCHITECTURE §10 D79, UX §7.88): the bar's fifth tab is Friends, where friends may be shown (from 16, or while the
// age is not known); under 16 it stays Progress. Progress is a page of Today then (its tile, the week card, All
// features). Pure: js/app.js tabsFor() and the pages whose head depends on it ask here.

import { ageGate, bornOf } from './social.js';

/** Whether the bar ends with Friends (else with Progress). @param {object|null|undefined} settings @param {number} [now] */
export function friendsTab(settings, now = Date.now()) {
  return ageGate(bornOf(settings?.profile), now) !== 'no';
}
