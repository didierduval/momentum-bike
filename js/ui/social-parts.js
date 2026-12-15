// The pieces the friends' page is built from (4.12.0, ARCHITECTURE §10 D76, UX §7.84): a face, an audience as five pictures,
// the card of a share, a table of a challenge, and how they say times and errors. Pictures first: a word stands where a
// picture cannot say it, and every picture has its word for a screen reader. Styles: css/social.css.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import {
  AUDIENCE_ICON, GROUP_ICONS, KIND_ICON, REACTIONS, challengeTable, faceColor, faceEmoji,
} from '../core/social.js';
import { decimal, distance, fmtDayLabel, fmtDuration, fmtInt } from '../core/format.js';
import { badgeLabel, BADGE_ICONS } from './badges.js';

/** Each kind's word, the app's own. */
const KIND_WORD = Object.freeze({ bike: 'train.kind.bike', walk: 'out.sport.walk', run: 'out.sport.run', ride: 'out.sport.ride',
  strength: 'train.kind.strength', stretch: 'train.kind.stretch', yoga: 'train.kind.yoga', pilates: 'train.kind.pilates',
  treadmill: 'mach.type.treadmill', rower: 'mach.type.rower', crosstrainer: 'mach.type.crosstrainer', session: 'soc.kind.session' });
export const kindWord = (k) => t(KIND_WORD[k] ?? 'soc.kind.session');
export const unitsOf = (ctx) => (ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');

/** What went wrong, in a toast. */
export function failed(ctx, err) {
  const code = err?.code ?? 'failed';
  const key = `soc.err.${code}`;
  const text = t(key);
  if (code === 'failed') console.warn('[social]', err);
  ctx.ui.toast(text === key ? t('soc.err.failed') : text, { kind: 'error' });
}

/** Run one thing of a button: busy while it runs, its error said. @returns {Promise<any>} undefined when it failed */
export async function act(ctx, button, fn) {
  if (button?.disabled) return undefined;
  if (button) button.disabled = true;
  try {
    return (await fn()) || true;
  } catch (err) {
    failed(ctx, err);
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}

const nameOf = (who) => (who?.id && who.name ? who.name : t('soc.somebody'));   // 4.12.1: a blocked stranger has an id, no name
export { nameOf };

/** @param {{ id: string|null, name?: string, face?: string }} who @param {{ size?: 's'|'m'|'l', live?: boolean }} [o] */
export function face(who, { size = 'm', live = false } = {}) {
  const known = Boolean(who?.id && who.face);
  return h('span', { class: ['sface', `sface--${size}`, live && 'is-live'], dataset: { c: known ? String(faceColor(who.face)) : '0' }, 'aria-hidden': 'true' },
    known ? faceEmoji(who.face) : '🙂');
}

/** A row of faces, the first few and how many more. */
export function faces(list, most = 5) {
  const more = list.length - most;
  return h('span', { class: 'sfaces', 'aria-hidden': 'true' }, list.slice(0, most).map((w) => face(w, { size: 's' })),
    more > 0 && h('span', { class: 'sfaces__more u-num' }, `+${more}`));
}

export const groupIcon = (ic) => h('span', { class: 'sface sface--m sface--group', 'aria-hidden': 'true' }, GROUP_ICONS[ic] ?? GROUP_ICONS.team);

/** How long ago, short: "now", "12 min", "5 h", then the day. */
export function ago(at, now = Date.now()) {
  const ms = new Date(at).getTime();
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return t('soc.now');
  if (min < 60) return `${min} ${t('unit.min')}`;
  if (min < 60 * 20) return `${Math.floor(min / 60)} ${t('unit.h')}`;
  return fmtDayLabel(ms, now);
}

/** An audience as its picture and its word. */
export const audienceTag = (a) => h('span', { class: 'saud-tag', dataset: { a } }, icon(AUDIENCE_ICON[a]), h('span', null, t(`soc.aud.${a}`)));

/**
 * Who sees it: one picture each, from a lock to the globe, the word of the chosen one below all (beside: the caller puts
 * `said` next to its own title).
 * @param {{ value: string, list: string[], label: string, onPick: (a: string) => void, fk?: string, beside?: boolean }} o
 */
export function audiencePicker({ value, list, label, onPick, fk = 'aud', beside = false }) {
  let now = value;
  const said = h('span', { class: 'saud__said', 'aria-hidden': 'true' }, t(`soc.aud.${value}`));
  const buttons = list.map((a) => h('button', { class: 'saud__btn', type: 'button', dataset: { a, fk: `${fk}-${a}` }, 'aria-label': t(`soc.aud.${a}`),
    'aria-pressed': String(a === value), onClick: () => { set(a); onPick(a); } }, icon(AUDIENCE_ICON[a])));
  function set(a) {
    now = a;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.a === a));
    said.textContent = t(`soc.aud.${a}`);
  }
  const row = h('div', { class: 'saud__row' }, buttons);
  return { el: h('div', { class: 'saud', role: 'group', 'aria-label': label }, row, beside ? null : said), said, set, get value() { return now; } };
}

/** A route as its drawing. @param {number[]} pts */
function routeSvg(pts) {
  const d = pts.reduce((s, v, i) => `${s}${i === 0 ? 'M' : i % 2 ? ' ' : 'L'}${v}`, '');
  return h('svg', { class: 'scard__route', viewBox: '-40 -40 1080 1080', 'aria-hidden': 'true', focusable: 'false' },
    h('path', { d, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

/**
 * What a card says: its icon, its title, its numbers. A card this app cannot read (a newer kind, a broken one) is drawn plain,
 * never stopping the page (4.12.1). @param {{ kind: string, card: object }} s @param {object} ctx
 */
export function cardWords(s, ctx) {
  try {
    const w = wordsOf(s, ctx);
    if (typeof w?.title === 'string' && Array.isArray(w.nums)) return w;
  } catch { /* drawn plain below */ }
  return { ic: 'activity', title: '', over: null, nums: [] };
}

function wordsOf({ kind, card }, ctx) {
  const units = unitsOf(ctx);
  if (kind === 'session') {
    const m = card.m ? distance(card.m, units) : null;
    return { ic: KIND_ICON[card.t] ?? 'activity', title: card.n ?? kindWord(card.t), over: card.n ? kindWord(card.t) : null,
      nums: [fmtDuration(card.sec), m && `${m.value} ${m.unit}`, card.sets && t('soc.sets', { n: card.sets })].filter(Boolean) };
  }
  if (kind === 'achievement') {
    const [group, n] = [card.badge.split('.')[0], Number(card.badge.slice(card.badge.indexOf('.') + 1))];
    return { ic: BADGE_ICONS[group] ?? 'medal', title: Number.isFinite(n) && BADGE_ICONS[group] ? badgeLabel(group, n, units) : t('soc.kind.badge'),
      over: t('soc.kind.badge'), nums: [] };
  }
  if (kind === 'goal') return { ic: card.done ? 'flag' : 'target', title: t(`soc.goal.${card.goal}`), over: null, nums: [`${Math.round(card.pct)} %`], part: card.pct / 100 };
  return { ic: 'trophy', title: card.n, over: t('soc.kind.challenge'), nums: [] };
}

/** The coloured card of a share. */
export function shareCard(s, ctx) {
  const w = cardWords(s, ctx);
  return h('div', { class: ['scard', `scard--${s.kind}`] },
    h('span', { class: 'scard__ic', 'aria-hidden': 'true' }, icon(w.ic)),
    h('div', { class: 'scard__text' }, w.over && h('span', { class: 'scard__over' }, w.over), h('strong', { class: 'scard__title' }, w.title),
      w.nums.length > 0 && h('span', { class: 'scard__nums u-num' }, w.nums.map((n) => h('span', null, n))),
      w.part !== undefined && h('span', { class: 'scard__bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.min(100, w.part * 100)}%` } }))),
    s.card.pts && routeSvg(s.card.pts));
}

/** One share drawn, or nothing when it cannot be: one odd share never empties a page (4.12.1). */
export function safely(draw) {
  try {
    return draw();
  } catch (err) {
    console.warn('[social] a share not drawn', err);
    return null;
  }
}

/** The picture or video of a share: loaded when it comes near the screen. */
export function shareMedia(ctx, s) {
  if (!s.media) return null;
  const box = h('div', { class: 'smedia' });
  const load = async () => {
    let url = null;
    try { url = await ctx.social.fileUrl(s.media); } catch { url = null; }
    if (!url) { box.classList.add('is-gone'); box.append(icon('image')); return; }
    box.append(s.mediaType === 'video'
      ? h('video', { src: url, controls: true, muted: true, loop: true, playsinline: true, preload: 'metadata', 'aria-label': t('soc.share.video') })
      : h('img', { src: url, alt: t('soc.share.picture'), decoding: 'async' }));
  };
  if (typeof IntersectionObserver !== 'function') load();
  else {
    const io = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '300px' });
    io.observe(box);
  }
  return box;
}

/**
 * A share in the feed.
 * @param {object} ctx @param {object} s a share as ctx.social.feed() gives it
 * @param {{ onWho: Function, onMenu: Function, onAudience: Function, onComments: Function, onReact: (kind: string|null) => void }} on
 */
export function shareView(ctx, s, on) {
  const picker = h('div', { class: 'sreact__all', role: 'group', 'aria-label': t('soc.react'), hidden: true },
    Object.entries(REACTIONS).map(([k, e]) => h('button', { class: 'sreact__btn', type: 'button', 'aria-label': t(`soc.react.${k}`), 'aria-pressed': String(s.my === k),
      dataset: { k }, onClick: () => { picker.hidden = true; on.onReact(s.my === k ? null : k); } }, e)));
  const open = h('button', { class: ['schip', s.my && 'is-mine'], type: 'button', 'aria-label': t('soc.react'), 'aria-expanded': 'false', dataset: { fk: `react-${s.id}` },
    onClick: () => { picker.hidden = !picker.hidden; open.setAttribute('aria-expanded', String(!picker.hidden)); } },
  h('span', { 'aria-hidden': 'true' }, s.my ? REACTIONS[s.my] : '🙂'), !s.my && icon('plus'));
  const counts = Object.entries(s.reactions ?? {}).sort((a, b) => b[1] - a[1]);
  const name = s.mine ? t('soc.me') : nameOf(s.who);
  return h('article', { class: 'card spost', dataset: { id: s.id, kind: s.kind } },
    h('header', { class: 'spost__head' },
      h('button', { class: 'spost__who', type: 'button', dataset: { fk: `who-${s.id}` }, onClick: on.onWho }, face(s.who),
        h('span', { class: 'spost__names' }, h('strong', null, name), h('span', { class: 'spost__when' }, ago(s.at)))),
      s.mine ? h('button', { class: 'spost__aud', type: 'button', 'aria-label': `${t('soc.aud.title')} ${t(`soc.aud.${s.audience}`)}`, dataset: { fk: `aud-${s.id}`, a: s.audience },
        onClick: on.onAudience }, icon(AUDIENCE_ICON[s.audience])) : s.audience === 'all' && h('span', { class: 'spost__pub', title: t('soc.aud.all') }, icon('globe')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('soc.menu'), 'aria-haspopup': 'dialog', dataset: { fk: `menu-${s.id}` }, onClick: on.onMenu }, icon('more'))),
    s.text && h('p', { class: 'spost__text' }, s.text),
    shareCard(s, ctx),
    shareMedia(ctx, s),
    h('footer', { class: 'spost__foot' }, open,
      counts.map(([k, n]) => h('button', { class: ['schip', s.my === k && 'is-mine'], type: 'button', 'aria-label': `${t(`soc.react.${k}`)} ${n}`, onClick: () => on.onReact(s.my === k ? null : k) },
        h('span', { 'aria-hidden': 'true' }, REACTIONS[k]), h('span', { class: 'u-num' }, String(n)))),
      h('button', { class: 'schip schip--end', type: 'button', 'aria-label': `${t('soc.comments')} ${s.comments}`, 'aria-haspopup': 'dialog', dataset: { fk: `com-${s.id}` }, onClick: on.onComments },
        icon('comment'), s.comments > 0 && h('span', { class: 'u-num' }, s.comments > 99 ? '99+' : String(s.comments)))),
    picker);
}

// ---- challenges ------------------------------------------------------------------------------------------------------

/** A value in a challenge: "96 min", "3×", "12.4 km", "5 days". Kilometres stay kilometres: everybody reads the same table. */
export function valueWords(metric, v) {
  if (metric === 'min') return `${fmtInt(Math.round(v))} ${t('unit.min')}`;
  if (metric === 'km') return `${v >= 100 ? fmtInt(Math.round(v)) : decimal(String(Math.round(v * 10) / 10))} ${t('unit.km')}`;
  if (metric === 'days') return t('unit.days', { n: Math.round(v) });
  return t('soc.times', { n: Math.round(v) });
}

const MEDAL = ['', '🥇', '🥈', '🥉'];

/**
 * The table: bars instead of ranks, medals for three, and one line with my next step.
 * @param {object} c a challenge @param {{ most?: number }} [o] most: the first rows; mine always
 */
export function tableView(c, { most = 5 } = {}) {
  const { rows, next, lead } = challengeTable(c.rows);
  const shown = rows.filter((r, i) => i < most || r.me);
  const line = c.state !== 'in' ? null : next ? t('soc.ch.next', { by: valueWords(c.metric, next.by), name: nameOf(next.who) })
    : lead > 0 ? t('soc.ch.lead', { by: valueWords(c.metric, lead) }) : null;
  return h('div', { class: 'stable' },
    h('ol', { class: 'stable__rows' }, shown.map((r) => h('li', { class: ['stable__row', r.me && 'is-me'] }, face(r.who, { size: 's' }),
      h('span', { class: 'stable__main' },
        h('span', { class: 'stable__name' }, r.me ? t('soc.me') : nameOf(r.who), r.medal && h('span', { class: 'stable__medal', role: 'img', 'aria-label': t('soc.ch.medal', { n: r.medal }) }, MEDAL[r.medal])),
        h('span', { class: 'stable__bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.max(2, r.part * 100)}%` } }))),
      h('span', { class: 'stable__v u-num' }, valueWords(c.metric, r.v))))),
    line && h('p', { class: 'stable__next' }, icon('arrow-up'), h('span', null, line)));
}

/** What everybody did together: the number that only grows, and its bar when the challenge has a goal. */
export function togetherView(c) {
  if (c.metric === 'days' || (!c.goal && c.n < 2)) return null;
  const part = c.goal ? Math.min(1, c.sum / c.goal) : null;
  return h('div', { class: 'stogether' }, h('span', { class: 'stogether__ic', 'aria-hidden': 'true' }, '🤝'),
    h('div', { class: 'stogether__main' }, h('span', null, t('soc.ch.together'), ' ', h('strong', { class: 'u-num' }, valueWords(c.metric, c.sum)),
      c.goal && h('span', { class: 'stogether__goal u-num' }, ` / ${valueWords(c.metric, c.goal)}`)),
    part !== null && h('span', { class: 'stable__bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${part * 100}%` } }))));
}
