// Share pictures of a workout and of a challenge's standings (2.3.3; PLAN §1.4 H4, UX §9.32), the pure part. The same
// 1080 × 1350 frame as the ride picture (js/ui/ride-picture-layout.js: its backdrop, footer, colours and type) with a
// list card: an overline, the name, a line, then rows — a workout's exercises with their doses, or the standings with
// rank, name, value and medal. Nothing personal: a workout picture holds the workout only; a standings picture holds
// what the standings sheet shows (the nicknames typed for sharing, never the profile). The colours are the palette the
// caller passes (3.7.1: pictureColors(), the look the app shows); nothing here reads the theme. js/ui/ride-picture.js draws and shares it.

import { DATE_LOCALE } from '../core/format.js';
import { PICTURE, PICTURE_COLORS, PICTURE_TYPE, ellipsize, fitText, pictureBackdrop, pictureFooter, withPictureColors }
  from './ride-picture-layout.js';
import { t } from './strings.js';

let C = PICTURE_COLORS;   // 3.7.1: the palette of the layout under way (listPictureLayout's `colors`)
const TY = PICTURE_TYPE;
const { width: W, margin: M, ascent: ASC, descent: DESC } = PICTURE;
const CW = W - 2 * M;
const font = (size, weight, tracking = 0) => ({ size, weight, tracking });

/** Type of the list pictures (px · weight · tracking em), beside PICTURE_TYPE's date, title, wordmark and tagline. */
export const LIST_TYPE = Object.freeze({
  line: font(32, 500),
  rank: font(36, 800, -0.02),
  main: font(36, 700),
  sub: font(24, 500),
  value: font(36, 800, -0.02),
  more: font(26, 600),
});
const LT = LIST_TYPE;
const CARD_PAD = 32;
const ROW_H = 84;           // a row with a sub-line (9 fit under a one-line name)
const ROW_H_FLAT = 72;      // a row without one
const MORE_H = 64;
const RANK_W = 64;
const MAX_ROWS = 10;

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const upper = (s) => String(s ?? '').toLocaleUpperCase(DATE_LOCALE);

/** "upper-body-20": a name as a file name (letters and digits, accents dropped), else `fallback`. */
export function slugName(name, fallback) {
  const s = String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return s || fallback;
}

/**
 * A workout's picture: "WORKOUT", its name, "About 20 min · 6 exercises · 18 sets", one row per exercise (name and
 * dose), at most MAX_ROWS with "+ n more".
 * @param {object} page workoutPage() of js/ui/workouts-model.js
 * @param {{ name: string }} opts the name as the page shows it (a built-in's in this phone's language)
 */
export function workoutPictureModel(page, { name }) {
  const items = (page?.blocks ?? []).flatMap((b) => b.items ?? []);
  const rows = items.map((it) => ({ lead: null, main: text(it.name), sub: text(it.dose), value: null, you: false }));
  return {
    kind: 'workout',
    overline: t('spic.workout.over'),
    name,
    line: text(page?.head),
    rows,
    title: name,
    fileName: t('spic.file.workout', { name: slugName(name, 'workout') }),
  };
}

/**
 * 2.10.2 Share what you did: "DONE · THU 3 DEC", the name, "24 min · 5 exercises · 120 reps", one row per exercise
 * (or week of a plan) with what was done. What the rows hold is the caller's (js/ui/views/strength-detail.js doneRows:
 * never a weight; heart rate only in the line, when ticked).
 * @param {{ name: string, day: string, line: string, rows: { name: string, line: string }[], file?: string }} r
 */
export function resultPictureModel({ name, day, line, rows, file = 'workout' }) {
  return {
    kind: 'result',
    overline: day ? `${t('done.over')} · ${day}` : t('done.over'),
    name,
    line,
    rows: (rows ?? []).map((x) => ({ lead: null, main: x.name, sub: x.line || null, value: null, you: false })),
    title: name,
    fileName: t('done.file', { name: slugName(name, file) }),
  };
}

/**
 * A challenge's standings picture: "CHALLENGE STANDINGS · 1–7 Dec", its name, what counts and how it works, one row
 * per person (rank, name, "as of Wed 2 Dec · Gold", value).
 * @param {{ name: string, dates: string, line: string,
 *   rows: { rank: number, name: string, sub: string, value: string, you?: boolean }[] }} s
 *   the words of the challenge page (js/ui/friend-challenge.js standingsPicture())
 */
export function standingsPictureModel({ name, dates, line, rows }) {
  return {
    kind: 'standings',
    overline: `${t('spic.standings.over')} · ${dates}`,
    name,
    line,
    rows: (rows ?? []).map((r) => ({ lead: String(r.rank), main: r.name, sub: r.sub || null, value: r.value,
      you: r.you === true })),
    title: name,
    fileName: t('spic.file.standings', { name: slugName(name, 'challenge') }),
  };
}

/**
 * A list picture's draw items in `colors` (3.7.1: pictureColors(), the look the app shows; default the dark Sunset).
 * @param {object} model workoutPictureModel(), standingsPictureModel() or resultPictureModel()
 * @param {(text: string, font: object) => number} measure
 * @param {object} [colors]
 */
export function listPictureLayout(model, measure, colors = PICTURE_COLORS) {
  return withPictureColors(colors, (P) => {
    const keep = C;
    C = P;
    try {
      return listLayout(model, measure);
    } finally {
      C = keep;
    }
  });
}

/**
 * Where everything goes on a list picture, as draw items in paint order (the kinds of pictureLayout()), plus the boxes
 * `header`, `title`, `card`, `rows` (one per row shown), `more` and `footer` for the tests.
 * @param {ReturnType<typeof workoutPictureModel>} model
 * @param {(text: string, font: object) => number} measure px width
 */
function listLayout(model, measure) {
  const items = [];
  const boxes = { rows: [] };
  const put = (str, x, y, f, color, align = 'left') => {
    items.push({ kind: 'text', text: str, x, y, size: f.size, weight: f.weight, tracking: f.tracking, color, align });
  };
  pictureBackdrop(items);

  // ---- header: overline, name (1 or 2 lines), the line
  let y = M;
  const over = ellipsize(upper(model.overline), measure, TY.date, CW);
  if (over) {
    put(over, M, y + Math.round(TY.date.size * ASC), TY.date, C.brandText);
    y += Math.round(TY.date.size * (ASC + DESC)) + 24;
  }
  const fitTitle = (lines, [max, min]) => fitText(model.name, measure,
    { maxWidth: CW, max, min, step: 4, maxLines: lines, weight: TY.title.weight, tracking: TY.title.tracking });
  let title = fitTitle(1, TY.title.one);
  if (!title.fits) title = fitTitle(2, TY.title.two);
  const tf = font(title.size, TY.title.weight, TY.title.tracking);
  const lineH = Math.round(title.size * TY.title.lineHeight);
  const titleTop = y;
  title.lines.forEach((l, i) => put(l, M, titleTop + Math.round(title.size * ASC) + i * lineH, tf, C.text1));
  y = titleTop + (title.lines.length - 1) * lineH + Math.round(title.size * (ASC + DESC));
  boxes.title = { x: M, y: titleTop, w: CW, h: y - titleTop };
  const line = ellipsize(model.line ?? '', measure, LT.line, CW);
  if (line) {
    y += 20;
    put(line, M, y + Math.round(LT.line.size * ASC), LT.line, C.text2);
    y += Math.round(LT.line.size * (ASC + DESC));
  }
  boxes.header = { x: M, y: M, w: CW, h: y - M };

  boxes.footer = pictureFooter(items, put, measure);

  // ---- the card: as many rows as fit (at most MAX_ROWS), "+ n more" for the rest
  const all = model.rows ?? [];
  const top = y + 48;
  const room = boxes.footer.y - 48 - top - 2 * CARD_PAD;
  const rowH = all.some((r) => r.sub) ? ROW_H : ROW_H_FLAT;
  let shown = Math.min(all.length, MAX_ROWS, Math.floor(room / rowH));
  if (shown < all.length) shown = Math.max(0, Math.min(shown, Math.floor((room - MORE_H) / rowH)));
  const rest = all.length - shown;
  const cardH = 2 * CARD_PAD + shown * rowH + (rest > 0 ? MORE_H : 0);
  if (all.length) {
    items.push({ kind: 'rect', x: M, y: top, w: CW, h: cardH, r: 32, fill: C.surface1, stroke: C.line });
    boxes.card = { x: M, y: top, w: CW, h: cardH };
  }
  const inX = M + CARD_PAD;
  const inW = CW - 2 * CARD_PAD;
  const lead = all.some((r) => r.lead) ? RANK_W : 0;
  for (let i = 0; i < shown; i += 1) {
    const r = all[i];
    const rowTop = top + CARD_PAD + i * rowH;
    if (i > 0) items.push({ kind: 'rect', x: inX, y: rowTop, w: inW, h: 2, r: 0, fill: C.line });
    if (r.you) items.push({ kind: 'rect', x: inX - 16, y: rowTop + 6, w: inW + 32, h: rowH - 12, r: 20, fill: C.surface3 });
    const mainBase = rowTop + (r.sub ? 16 : Math.round((rowH - LT.main.size * ASC) / 2)) + Math.round(LT.main.size * ASC);
    if (r.lead) put(r.lead, inX, mainBase, LT.rank, C.brandText);
    let valueW = 0;
    if (r.value) {
      const v = ellipsize(r.value, measure, LT.value, inW / 2);
      valueW = measure(v, LT.value) + 24;
      put(v, inX + inW, mainBase, LT.value, C.text1, 'right');
    }
    const mainW = inW - lead - valueW;
    put(ellipsize(r.main, measure, LT.main, mainW), inX + lead, mainBase, LT.main, C.text1);
    if (r.sub) {
      put(ellipsize(r.sub, measure, LT.sub, mainW), inX + lead, mainBase + 12 + Math.round(LT.sub.size * ASC),
        LT.sub, C.text2);
    }
    boxes.rows.push({ x: inX, y: rowTop, w: inW, h: rowH });
  }
  if (rest > 0) {
    const moreTop = top + CARD_PAD + shown * rowH;
    put(t('share.more', { n: rest }), inX + lead, moreTop + Math.round(MORE_H / 2 + (LT.more.size * ASC) / 2), LT.more,
      C.text2);
    boxes.more = { x: inX, y: moreTop, w: inW, h: MORE_H };
  }
  return { items, boxes };
}
