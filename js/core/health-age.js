// Who the health trackers speak to (4.0, ARCHITECTURE §10 D60): under 18 there is no calorie deficit, no fasting plan
// longer than a night and no AI (the providers' terms ask for 18+); the weight is read on growth charts. Without a date
// or year of birth the rider counts as an adult. Pure.

import { ageOn } from './settings.js';
import { ADULT_AGE } from './weight.js';

/** Whether the rider's profile says under 18. @param {object|null|undefined} settings @param {number} now ms */
export function isMinor(settings, now) {
  const age = ageOn(settings?.profile, now);
  return age !== null && age < ADULT_AGE;
}
