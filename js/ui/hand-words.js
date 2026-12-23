// 4.19.0 (ARCHITECTURE §10 D84, UX §7.92): how an activity added by hand reads, in one place — the word and the icon of
// its sport, its name, its line in the list, the lines under "About this data" — for the Progress list
// (views/history.js), its own page (views/strength-detail.js) and its sheet (hand-sheet.js). A record that was not added
// by hand gets null from each of them, so the callers keep what they did. Words only: no DOM, no storage.

import { handSport, isHand } from '../core/activity.js';
import { fmtClock, fmtMinutes } from '../core/format.js';
import { t } from './strings.js';

/** The word on each sport's chip: three of them are the outdoor sports', one is the strength kind's. */
const CHIP_WORD = Object.freeze({ ride: 'out.sport.ride', walk: 'out.sport.walk', run: 'out.sport.run', swim: 'hand.sport.swim',
  football: 'hand.sport.football', strength: 'str.kind.strength', other: 'hand.sport.other' });

/** Each sport's icon in the sprite of index.html; all seven take the cardio family's colour. */
export const HAND_ICON = Object.freeze({ ride: 'cycle', walk: 'walk', run: 'run', swim: 'swim', football: 'ball',
  strength: 'dumbbell', other: 'activity' });

/** The word on a sport's chip ("Other" for other). @param {string} sport one of HAND_SPORTS */
export const handChipWord = (sport) => t(CHIP_WORD[sport] ?? CHIP_WORD.other);

/**
 * The sport of an entry by hand as a name: Ride, Walk, Run, Swim, Football, Strength, and "Activity" for other — what
 * it is called until it is renamed, and what its page says under its title.
 * @param {unknown} record
 * @returns {string|null} null for a record that was not added by hand
 */
export function handWord(record) {
  const sport = handSport(record);
  if (sport === null) return null;
  return sport === 'other' ? t('str.kind.other') : t(CHIP_WORD[sport]);
}

/** The icon of an entry by hand, null for another record. @param {unknown} record @returns {string|null} */
export const handIcon = (record) => (isHand(record) ? HAND_ICON[handSport(record)] : null);

/**
 * The second line of its row, in the form of every other activity's: "18:00 · 45 min · by hand".
 * @param {unknown} record
 * @returns {string|null}
 */
export function handRowLine(record) {
  if (!isHand(record)) return null;
  const sec = record.summary?.movingSec;
  const line = t('hist.row.other', { clock: fmtClock(record.startedAt).replace(/ /g, '\u00a0'), time: fmtMinutes(sec > 0 ? sec : 0) });
  return t('hist.row.other', { clock: line, time: t('hand.tag') });
}

/**
 * The lines under "About this data": why the page holds a time and nothing else, and who never gets it.
 * @param {unknown} record
 * @returns {string[]|null}
 */
export const handAboutLines = (record) => (isHand(record) ? [t('hand.about.1'), t('hand.about.2')] : null);
