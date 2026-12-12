// Who the health trackers speak to (4.0, ARCHITECTURE §10 D60): under 18 there is no calorie deficit, no fasting plan
// longer than a night and no AI (the providers' terms ask for 18+); the weight is read on growth charts. The one rule is
// the weight page's (adultBmi): without a date or year of birth the rider counts as an adult; 18 from the year alone
// still counts as under 18, because the birthday may be to come — the full date of birth settles it. Pure.

import { ageOn } from './settings.js';
import { ADULT_AGE, adultBmi } from './weight.js';

/** Whether the rider's profile says under 18. @param {object|null|undefined} settings @param {number} now ms */
export const isMinor = (settings, now) => !adultBmi(settings?.profile ?? {}, now);

/** Whether only the day of birth is missing to know that the rider is 18 (the pages then say so). */
export const maybeAdult = (settings, now) => isMinor(settings, now) && ageOn(settings?.profile, now) === ADULT_AGE;
