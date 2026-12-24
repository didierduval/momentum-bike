// The release log (2.3.1; UX_SPEC §9.31): Settings › Help & info › What's new lists every version, newest first, with
// its date and a line or three about what it brought (copy keys `rel.r<version>.<n>`, js/i18n blocks 2.3 H3). The
// list below is the one place a release adds its entry, beside APP_VERSION and sw.js VERSION.

import { t } from './strings.js';
import { fmtDate } from '../core/format.js';

/** Every release, newest first: its version, its day (UTC) and how many lines it has. */
export const RELEASES = Object.freeze([
  Object.freeze({ v: '4.23.0', day: '2026-12-24', lines: 2 }),   // the calorie goal is named an estimate (D88)
  Object.freeze({ v: '4.22.6', day: '2026-12-24', lines: 1 }),   // tips after a second reading
  Object.freeze({ v: '4.22.5', day: '2026-12-24', lines: 1 }),   // five held pictures, French and German tips
  Object.freeze({ v: '4.22.4', day: '2026-12-24', lines: 1 }),   // four held pictures drawn anew
  Object.freeze({ v: '4.22.3', day: '2026-12-24', lines: 1 }),   // ten clips made anew, six repaired, fifteen pictures
  Object.freeze({ v: '4.22.2', day: '2026-12-24', lines: 1 }),   // eight of the 4.20 exercises shown and explained as in their videos
  Object.freeze({ v: '4.22.1', day: '2026-12-24', lines: 1 }),   // two clips made anew: body bounce, loose-arm twists
  Object.freeze({ v: '4.22.0', day: '2026-12-24', lines: 3 }),   // a person shows the exercises (D87)
  Object.freeze({ v: '4.21.0', day: '2026-12-24', lines: 3 }),   // food and weight in one line, a number from the log (D86)
  Object.freeze({ v: '4.20.0', day: '2026-12-23', lines: 3 }),   // the Mobility kind, 24 exercises (D85)
  Object.freeze({ v: '4.19.0', day: '2026-12-23', lines: 3 }),   // an activity added by hand (D84), four small points of the weights
  Object.freeze({ v: '4.18.0', day: '2026-12-17', lines: 3 }),   // weights remembered, a missed workout once more (the review's fourth release, D83)
  Object.freeze({ v: '4.17.1', day: '2026-12-17', lines: 3 }),   // solid underneath (the review's third release, D82), app 1.8.1
  Object.freeze({ v: '4.17.0', day: '2026-12-17', lines: 3 }),   // every day easier (the review's second release, D81)
  Object.freeze({ v: '4.16.1', day: '2026-12-17', lines: 3 }),   // a fast start, and nothing in the way (the review of 17 Dec, D80)
  Object.freeze({ v: '4.16.0', day: '2026-12-15', lines: 3 }),   // clearer German and French (texts check); reminders (docs/reminders.md); widgets and shortcuts, app 1.8.0
  Object.freeze({ v: '4.15.0', day: '2026-12-15', lines: 1 }),   // Friends in the bar, Progress on Today (D79)
  Object.freeze({ v: '4.14.0', day: '2026-12-15', lines: 1 }),   // consent for health data on the server (D78)
  Object.freeze({ v: '4.13.0', day: '2026-12-15', lines: 1 }),
  Object.freeze({ v: '4.12.1', day: '2026-12-15', lines: 2 }),
  Object.freeze({ v: '4.12.0', day: '2026-12-15', lines: 3 }),
  Object.freeze({ v: '4.11.0', day: '2026-12-15', lines: 1 }),
  Object.freeze({ v: '4.10.0', day: '2026-12-15', lines: 3 }),
  Object.freeze({ v: '4.9.1', day: '2026-12-14', lines: 1 }),
  Object.freeze({ v: '4.9.0', day: '2026-12-14', lines: 3 }),
  Object.freeze({ v: '4.7.0', day: '2026-12-14', lines: 3 }),
  Object.freeze({ v: '4.6.0', day: '2026-12-14', lines: 3 }),
  Object.freeze({ v: '4.5.1', day: '2026-12-14', lines: 1 }),
  Object.freeze({ v: '4.5.0', day: '2026-12-14', lines: 3 }),
  Object.freeze({ v: '4.4.0', day: '2026-12-14', lines: 3 }),
  Object.freeze({ v: '4.3.2', day: '2026-12-13', lines: 2 }),
  Object.freeze({ v: '4.3.1', day: '2026-12-13', lines: 1 }),
  Object.freeze({ v: '4.3.0', day: '2026-12-13', lines: 1 }),
  Object.freeze({ v: '4.2.0', day: '2026-12-13', lines: 1 }),
  Object.freeze({ v: '4.1.0', day: '2026-12-13', lines: 2 }),
  Object.freeze({ v: '4.0.2', day: '2026-12-13', lines: 1 }),
  Object.freeze({ v: '4.0.1', day: '2026-12-13', lines: 3 }),
  Object.freeze({ v: '4.0.0', day: '2026-12-13', lines: 3 }),
  Object.freeze({ v: '3.15.0', day: '2026-12-11', lines: 3 }),
  Object.freeze({ v: '3.14.1', day: '2026-12-11', lines: 1 }),
  Object.freeze({ v: '3.14.0', day: '2026-12-11', lines: 3 }),
  Object.freeze({ v: '3.13.0', day: '2026-12-10', lines: 2 }),
  Object.freeze({ v: '3.12.0', day: '2026-12-10', lines: 2 }),
  Object.freeze({ v: '3.11.0', day: '2026-12-10', lines: 2 }),
  Object.freeze({ v: '3.10.0', day: '2026-12-10', lines: 2 }),
  Object.freeze({ v: '3.9.0', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.8.0', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.7.2', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.7.1', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.7.0', day: '2026-12-09', lines: 2 }),
  Object.freeze({ v: '3.6.1', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.6.0', day: '2026-12-09', lines: 2 }),
  Object.freeze({ v: '3.5.2', day: '2026-12-09', lines: 1 }),
  Object.freeze({ v: '3.5.1', day: '2026-12-09', lines: 2 }),
  Object.freeze({ v: '3.5.0', day: '2026-12-09', lines: 3 }),
  Object.freeze({ v: '3.4.0', day: '2026-12-08', lines: 3 }),
  Object.freeze({ v: '3.3.2', day: '2026-12-08', lines: 1 }),
  Object.freeze({ v: '3.3.1', day: '2026-12-08', lines: 1 }),
  Object.freeze({ v: '3.3.0', day: '2026-12-08', lines: 2 }),
  Object.freeze({ v: '3.2.0', day: '2026-12-08', lines: 3 }),
  Object.freeze({ v: '3.1.1', day: '2026-12-08', lines: 1 }),
  Object.freeze({ v: '3.1.0', day: '2026-12-08', lines: 3 }),
  Object.freeze({ v: '3.0.0', day: '2026-12-08', lines: 3 }),
  Object.freeze({ v: '2.18.0', day: '2026-12-07', lines: 1 }),
  Object.freeze({ v: '2.17.0', day: '2026-12-07', lines: 2 }),
  Object.freeze({ v: '2.16.0', day: '2026-12-06', lines: 2 }),
  Object.freeze({ v: '2.15.0', day: '2026-12-06', lines: 2 }),
  Object.freeze({ v: '2.14.2', day: '2026-12-06', lines: 1 }),
  Object.freeze({ v: '2.14.1', day: '2026-12-06', lines: 1 }),
  Object.freeze({ v: '2.14.0', day: '2026-12-05', lines: 3 }),
  Object.freeze({ v: '2.13.6', day: '2026-12-05', lines: 2 }),
  Object.freeze({ v: '2.13.5', day: '2026-12-04', lines: 1 }),
  Object.freeze({ v: '2.13.4', day: '2026-12-04', lines: 1 }),
  Object.freeze({ v: '2.13.3', day: '2026-12-04', lines: 1 }),
  Object.freeze({ v: '2.13.2', day: '2026-12-04', lines: 1 }),
  Object.freeze({ v: '2.13.1', day: '2026-12-04', lines: 2 }),
  Object.freeze({ v: '2.13.0', day: '2026-12-04', lines: 3 }),
  Object.freeze({ v: '2.12.0', day: '2026-12-04', lines: 2 }),
  Object.freeze({ v: '2.11.0', day: '2026-12-04', lines: 3 }),
  Object.freeze({ v: '2.10.7', day: '2026-12-04', lines: 1 }),
  Object.freeze({ v: '2.10.6', day: '2026-12-04', lines: 2 }),
  Object.freeze({ v: '2.10.5', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.10.4', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.10.3', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.10.2', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.10.1', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.10.0', day: '2026-12-03', lines: 3 }),
  Object.freeze({ v: '2.9.2', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.9.1', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.9.0', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.8.1', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.8.0', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.7.0', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.6.1', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.6.0', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.5.1', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.5.0', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.4.4', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.4.3', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.4.2', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.4.1', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.4.0', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.3.5', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.3.4', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.3.3', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.3.2', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.3.1', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.3.0', day: '2026-12-03', lines: 2 }),
  Object.freeze({ v: '2.2.0', day: '2026-12-03', lines: 1 }),
  Object.freeze({ v: '2.1.0', day: '2026-11-28', lines: 3 }),
  Object.freeze({ v: '2.0.0', day: '2026-11-27', lines: 2 }),
  Object.freeze({ v: '1.5.0', day: '2026-11-27', lines: 2 }),
  Object.freeze({ v: '1.4.0', day: '2026-11-27', lines: 2 }),
  Object.freeze({ v: '1.3.0', day: '2026-11-27', lines: 2 }),
  Object.freeze({ v: '1.2.0', day: '2026-11-26', lines: 2 }),
  Object.freeze({ v: '1.1.0', day: '2026-11-26', lines: 2 }),
  Object.freeze({ v: '1.0.2', day: '2026-11-26', lines: 1 }),
  Object.freeze({ v: '1.0.0', day: '2026-11-26', lines: 1 }),
]);

/**
 * The copy keys of a release's lines.
 * @param {{ v: string, lines: number }} release
 * @returns {string[]}
 */
export function releaseKeys(release) {
  const id = `rel.r${release.v.replaceAll('.', '')}`;
  return Array.from({ length: release.lines }, (_, i) => `${id}.${i + 1}`);
}

/** A release's day at noon UTC (the same date in every time zone of the riders). */
export function releaseTime(release) {
  const [y, m, d] = release.day.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12);
}

/**
 * Open the release log in a sheet.
 * @param {object} ctx
 * @param {(content: any, opts: object) => Function} [openSheet] the caller's sheet opener
 * @returns {Function} the sheet's close
 */
export function openReleaseLog(ctx, openSheet = (c, o) => (ctx.ui?.sheet ?? ctx.dom.sheet)(c, o)) {
  const h = ctx.dom?.h;
  const list = h('div', { class: 'rel-list' }, RELEASES.map((r) => h('section', { class: 'rel' },
    h('h3', { class: 'rel__head u-num' }, t('rel.head', { v: r.v, date: fmtDate(releaseTime(r), 'medium') })),
    h('ul', { class: 'rel__lines' }, releaseKeys(r).map((key) => h('li', null, t(key)))))));
  return openSheet(list, { title: t('rel.title'), cls: 'sheet--releases' });
}
