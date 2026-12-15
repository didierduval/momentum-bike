// The sheets of the friends' page (4.12.0, ARCHITECTURE §10 D76, UX §7.84): share something and who sees it, comments, a
// person, adding a friend (QR code, link, by name), my profile with what is shared by itself, a group, a new challenge, a
// cheer, a report. Each asks ctx.social and tells the page through its 'social' event.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { segControl, switchControl, uid } from './controls.js';
import { qrSvg } from './qr-sheet.js';
import { sendLink, uiLang, appUrl } from './share.js';
import { encodeShare, shareLink } from '../core/share-code.js';
import { socialEnvelope } from '../core/share-model.js';
import {
  CHEERS, DEFAULT_AUDIENCES, FACES, GROUP_ICONS, METRICS, METRIC_ICON, REACH_ICON, REASONS, SOCIAL_LIMITS, AUDIENCE_ICON,
  audiencesFor, bornOf, ageGate, faceColor, handleFrom, HANDLE_RE, KIND_ICON, routeDrawing, sessionCard,
} from '../core/social.js';
import { dayKeyOf } from '../core/activity.js';
import { fmtDate } from '../core/format.js';
import { act, ago, audiencePicker, face, failed, groupIcon, kindWord, nameOf, safely, shareCard, shareMedia, tableView, togetherView } from './social-parts.js';

const S = (ctx) => ctx.social;
const btn = (cls, ic, label, onClick, fk = null, feat = null) => h('button', { class: `btn ${cls}`, type: 'button', dataset: { ...(fk ? { fk } : {}), ...(feat ? { feat } : {}) }, onClick }, ic && icon(ic), h('span', null, label));
/** A row of a menu. */
const row = (ic, label, onClick, danger = false) => h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button', onClick },
  icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
const field = (label, control, sub = null) => {
  const id = control.id || uid('soc');
  control.id = id;
  return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), control, sub && h('p', { class: 'field__hint' }, sub));
};
const switchRow = (label, sub, checked, onToggle) => h('div', { class: 'list-row list-row--static' },
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label), sub && h('span', { class: 'list-row__sub' }, sub)),
  switchControl({ label, checked, onToggle }).el);

// ---- share -------------------------------------------------------------------------------------------------------------

/**
 * Share one thing: its card as others see it, who sees it, a few words, a picture or a short video, the drawing of a route.
 * @param {object} ctx
 * @param {{ kind: string, card: object, ref: string, happened?: number, route?: () => Promise<number[]|null> }} what
 *   route: the drawing of an outdoor activity, only when it has one
 */
export async function openShareSheet(ctx, what) {
  const soc = S(ctx);
  const minor = soc.me?.minor === true;
  const known = soc.shareOf(what.ref);
  const usual = soc.prefs()[what.kind];
  let audience = known?.audience ?? (usual !== 'me' ? usual : 'friends');
  const people = new Set();
  const groups = new Set();
  let card = { ...what.card };
  let file = null;
  let stop = null;
  let close = () => {};

  const preview = h('div', { class: 'sshare__card' });
  const draw = () => preview.replaceChildren(shareCard({ kind: what.kind, card }, ctx));
  draw();

  // the chosen people and groups
  const chosen = h('div', { class: 'sshare__chosen', hidden: audience !== 'chosen' });
  const fill = async () => {
    if (chosen.childElementCount) return;
    try {
      const [circle, mine] = await Promise.all([soc.circle(), soc.groups()]);
      const pick = (set, id, pic, name) => {
        const b = h('button', { class: 'spick', type: 'button', 'aria-pressed': 'false', onClick: () => {
          if (set.has(id)) set.delete(id); else set.add(id);
          b.setAttribute('aria-pressed', String(set.has(id)));
        } }, pic, h('span', null, name));
        return b;
      };
      const all = [...circle.friends.map((w) => pick(people, w.id, face(w), w.name)), ...mine.map((g) => pick(groups, g.id, groupIcon(g.icon), g.name))];
      chosen.replaceChildren(...(all.length ? all : [h('p', { class: 'field__hint' }, t('soc.friends.none'))]));
    } catch (err) { failed(ctx, err); }
  };
  const who = audiencePicker({ value: audience, list: audiencesFor(minor), label: t('soc.aud.title'), onPick: (a) => {
    audience = a;
    chosen.hidden = a !== 'chosen';
    if (a === 'chosen') fill();
  } });
  if (audience === 'chosen') fill();

  const text = h('textarea', { class: 'input sshare__text', rows: 2, maxlength: String(SOCIAL_LIMITS.text), placeholder: t('soc.share.text'), 'aria-label': t('soc.share.text'),
    dataset: { fk: 'share-text' } });

  // a picture or a video
  const shown = h('div', { class: 'sshare__media' });
  const showFile = () => {
    if (!file) { shown.replaceChildren(); return; }
    const url = URL.createObjectURL(file.blob);
    shown.replaceChildren(file.type === 'video' ? h('video', { src: url, muted: true, loop: true, autoplay: true, playsinline: true, controls: true })
      : h('img', { src: url, alt: t('soc.share.picture') }),
    h('button', { class: 'icon-btn sshare__drop', type: 'button', 'aria-label': t('soc.share.drop'), onClick: () => { file = null; showFile(); } }, icon('close')));
  };
  const take = (kind) => {
    const input = h('input', { type: 'file', accept: `${kind}/*`, hidden: true, tabindex: '-1' });
    input.addEventListener('change', async () => {
      const got = input.files?.[0];
      input.value = '';
      if (!got) return;
      const part = h('span', { class: 'sshare__part', role: 'progressbar', 'aria-label': t('soc.share.video') }, h('span'));
      shown.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), part);
      stop?.abort();
      stop = new AbortController();
      save.disabled = true;
      try {
        const media = await import('../social/media.js');
        file = kind === 'image' ? await media.picture(got)
          : await media.video(got, { signal: stop.signal, onPart: (p) => { part.firstChild.style.width = `${p * 100}%`; } });
        if (file.cut) ctx.ui.toast(t('soc.share.cut', { n: SOCIAL_LIMITS.videoSec }));
      } catch (err) {
        file = null;
        if (err?.name !== 'AbortError') failed(ctx, err);
      }
      save.disabled = false;
      showFile();
    });
    return [btn('btn--ghost', kind === 'image' ? 'camera' : 'video', t(`soc.share.${kind === 'image' ? 'picture' : 'video'}`), () => input.click(), `share-${kind}`,
      kind === 'image' ? 'friends.pictures' : 'friends.videos'), input];
  };

  const route = what.route ? await what.route().catch(() => null) : null;
  const save = btn('btn--primary', 'send', t('soc.share.btn'), async () => {
    const done = await act(ctx, save, () => soc.share({ kind: what.kind, card, ref: what.ref, happened: what.happened, text: text.value, audience,
      people: [...people], groups: [...groups], file }));
    if (!done) return;
    close('done');
    ctx.ui.toast(audience === 'me' ? t('soc.share.mine') : t('soc.auto.done', { audience: t(`soc.aud.${audience}`) }), { icon: AUDIENCE_ICON[audience] });
  }, 'share-go');
  close = ctx.ui.sheet([
    preview,
    who.el, chosen, text,
    h('div', { class: 'sshare__add' }, take('image'), take('video')), shown,
    route && switchRow(t('soc.share.route'), t('soc.share.route.sub'), false, (on) => {
      card = { ...what.card, ...(on ? { pts: route } : {}) };
      draw();
    }),
  ], { title: t('soc.share.title'), cls: 'sheet--social', actions: save, initialFocus: '.saud__btn[aria-pressed="true"]', onClose: () => stop?.abort() });
  return close;
}

/** The way from a record to its share. @param {object} ctx @param {object} record @param {string} name as its page shows it */
export function recordShare(ctx, record, name) {
  const card = sessionCard(record, { name });
  if (!card) return null;
  const outside = record.kind === 'outdoor';
  return { kind: 'session', card, ref: record.id, happened: record.startedAt, route: outside ? async () => {
    const streams = await ctx.db.streams.get(record.id);
    return routeDrawing(streams?.lat, streams?.lon);
  } : undefined };
}

/** Who sees a share, changed afterwards. */
export async function openAudienceSheet(ctx, s) {
  const soc = S(ctx);
  let close = () => {};
  const people = new Set(s.people ?? []);
  const groups = new Set(s.groups ?? []);
  const set = async (audience) => {
    if (await act(ctx, null, () => soc.changeShare(s.id, { audience, people: [...people], groups: [...groups] }, s.ref))) {
      close('done');
      ctx.ui.toast(audience === 'me' ? t('soc.share.mine') : t('soc.auto.done', { audience: t(`soc.aud.${audience}`) }), { icon: AUDIENCE_ICON[audience] });
    }
  };
  const chosen = h('div', { class: 'sshare__chosen', hidden: true });
  const go = btn('btn--primary btn--block', 'check', t('common.save'), () => set('chosen'));
  go.hidden = true;
  const show = async () => {
    const [circle, mine] = await Promise.all([soc.circle(), soc.groups()]);
    const pick = (list, id, pic, name) => h('button', { class: 'spick', type: 'button', 'aria-pressed': String(list.has(id)), onClick: (e) => {
      if (list.has(id)) list.delete(id); else list.add(id);
      e.currentTarget.setAttribute('aria-pressed', String(list.has(id)));
    } }, pic, h('span', null, name));
    chosen.replaceChildren(...circle.friends.map((w) => pick(people, w.id, face(w), w.name)), ...mine.map((g) => pick(groups, g.id, groupIcon(g.icon), g.name)));
    chosen.hidden = false;
    go.hidden = false;
  };
  const pick = audiencePicker({ value: s.audience, list: audiencesFor(soc.me?.minor === true), label: t('soc.aud.title'), fk: 'aud-set', onPick: (a) => {
    if (a === 'chosen') show().catch((err) => failed(ctx, err));
    else set(a);
  } });
  if (s.audience === 'chosen') show().catch((err) => failed(ctx, err));
  close = ctx.ui.sheet([pick.el, chosen, go], { title: t('soc.aud.title'), cls: 'sheet--social' });
}

/** What to share: the last activities, the newest badges, this week's goal. @param {{ kind, card, ref, happened, when, route }[]} things */
export function openPickSheet(ctx, things) {
  let close = () => {};
  close = ctx.ui.sheet(things.length ? h('div', { class: 'spickcards' }, things.map((x) => h('button', { class: 'spickcard', type: 'button', onClick: () => openShareSheet(ctx, x) },
    shareCard(x, ctx), h('span', { class: 'spickcard__when' }, ago(x.happened))))) : h('p', { class: 'sheet__lead' }, t('soc.share.none')),
  { title: t('soc.share.pick'), cls: 'sheet--social' });
  return close;
}

/** ⋯ of a share. */
export function openShareMenu(ctx, s) {
  const soc = S(ctx);
  let close = () => {};
  const list = s.mine ? [
    row(AUDIENCE_ICON[s.audience], t('soc.aud.title'), () => openAudienceSheet(ctx, s)),
    row('trash', t('soc.delete'), async () => {
      close('done');
      if (await ctx.ui.confirm({ title: t('soc.delete'), body: t('soc.delete.body'), okText: t('soc.delete'), danger: true })) act(ctx, null, () => soc.dropShare(s.id, s.ref));
    }, true),
  ] : [
    row('flag', t('soc.report'), () => openReportSheet(ctx, 'post', s.id, s.who)),
    s.who.id && row('lock', t('soc.block', { name: s.who.name }), () => { close('done'); block(ctx, s.who); }, true),
  ];
  close = ctx.ui.sheet(h('div', { class: 'list' }, list), { title: nameOf(s.mine ? { id: 1, name: t('soc.me') } : s.who), cls: 'sheet--menu' });
}

/** Report something: gone for the reporter at once. */
export function openReportSheet(ctx, what, id, who = null) {
  const soc = S(ctx);
  let close = () => {};
  close = ctx.ui.sheet(h('div', { class: 'list' }, REASONS.map((r) => row('flag', t(`soc.reason.${r}`), async () => {
    if (!await act(ctx, null, () => soc.report(what, id, r))) return;
    close('done');
    soc.changed('all');
    ctx.ui.toast(t('soc.report.done'), who?.id ? { action: { label: t('soc.block', { name: who.name }), onClick: () => block(ctx, who) } } : {});
  }))), { title: t('soc.report.title'), cls: 'sheet--menu' });
}

async function block(ctx, who) {
  if (!await ctx.ui.confirm({ title: t('soc.block', { name: who.name }), body: t('soc.block.body'), okText: t('soc.block.ok'), danger: true })) return;
  if (await act(ctx, null, () => S(ctx).block(who.id, true))) S(ctx).changed('all');
}

// ---- comments -----------------------------------------------------------------------------------------------------------

export function openCommentsSheet(ctx, s) {
  const soc = S(ctx);
  const list = h('div', { class: 'scoms', 'aria-live': 'polite' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }));
  const load = async () => {
    try {
      const all = await soc.comments(s.id);
      list.replaceChildren(...(all.length ? all.map((c) => h('div', { class: 'scom' }, face(c.who, { size: 's' }),
        h('div', { class: 'scom__main' }, h('span', { class: 'scom__who' }, h('strong', null, c.mine ? t('soc.me') : nameOf(c.who)), ' ', h('span', null, ago(c.at))), h('p', null, c.text)),
        h('button', { class: 'icon-btn scom__do', type: 'button', 'aria-label': c.drop ? t('soc.comment.drop') : t('soc.report'), onClick: async (e) => {
          if (!c.drop) return openReportSheet(ctx, 'comment', c.id, c.who);
          if (await act(ctx, e.currentTarget, () => soc.commentDrop(c.id))) { load(); soc.changed('feed'); }
          return undefined;
        } }, icon(c.drop ? 'close' : 'flag')))) : [h('p', { class: 'field__hint' }, t('soc.comments.none'))]));
    } catch (err) { list.replaceChildren(); failed(ctx, err); }
  };
  const input = h('input', { class: 'input', type: 'text', maxlength: String(SOCIAL_LIMITS.text), placeholder: t('soc.comment.ph'), 'aria-label': t('soc.comment.ph'), enterkeyhint: 'send',
    autocomplete: 'off', dataset: { fk: 'comment' } });
  const go = h('button', { class: 'btn btn--primary scoms__go', type: 'submit', 'aria-label': t('soc.comment.send') }, icon('send'));
  const form = h('form', { class: 'scoms__form', onSubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    if (await act(ctx, go, () => soc.comment(s.id, input.value))) { input.value = ''; load(); soc.changed('feed'); }
  } }, input, go);
  const close = ctx.ui.sheet(list, { title: t('soc.comments'), cls: 'sheet--social', actions: form, initialFocus: '.sheet__title', onClose: () => off() });
  const off = ctx.events.on('social', (p) => { if (p?.what === 'tick') load(); });
  load();
  return close;
}

// ---- people ---------------------------------------------------------------------------------------------------------------

/** What I am to a person, from the circle. */
const bondOf = (c, id) => {
  const has = (list) => c[list].some((w) => w.id === id);
  return { friend: has('friends'), asks: has('asks'), asked: has('asked'), follower: has('followers'), followAsks: has('followAsks'), following: c.following.find((w) => w.id === id) ?? null };
};

/** A person: their face, what we are to each other, what they shared last. */
export async function openPersonSheet(ctx, who, { code = null } = {}) {
  const soc = S(ctx);
  if (!who?.id || who.id === soc.me?.id) return who?.id ? openMeSheet(ctx) : undefined;
  const body = h('div', { class: 'sperson' });
  let close = () => {};
  const draw = async () => {
    let c;
    try { c = await soc.circle(); } catch (err) { failed(ctx, err); return; }
    const b = bondOf(c, who.id);
    const say = async (button, fn) => { if (await act(ctx, button, fn)) { soc.changed('people'); draw(); } };
    const friend = b.friend ? null : b.asks ? btn('btn--primary', 'check', t('soc.yes'), (e) => say(e.currentTarget, () => soc.friend(who.id, 'yes')))
      : b.asked ? btn('btn--ghost', 'clock', t('soc.asked'), (e) => say(e.currentTarget, () => soc.friend(who.id, 'no')))
        : btn('btn--primary', 'user-plus', t('soc.friend.ask'), (e) => say(e.currentTarget, () => soc.friend(who.id, 'ask', code)), 'friend-ask');
    const follow = soc.me?.minor ? null : b.following ? btn('btn--ghost', b.following.wait ? 'clock' : 'check', t(b.following.wait ? 'soc.asked' : 'soc.following'), (e) => say(e.currentTarget, () => soc.follow(who.id, 'no')))
      : btn('btn--ghost', 'eye', t('soc.follow'), (e) => say(e.currentTarget, () => soc.follow(who.id, 'ask')), 'follow');
    const shares = h('div', { class: 'sperson__shares' });
    body.replaceChildren(h('div', { class: 'sperson__top' }, face(who, { size: 'l' }), h('strong', { class: 'sperson__name' }, who.name), h('span', { class: 'sperson__handle' }, `@${who.handle}`)),
      h('div', { class: 'sperson__do' }, friend, !b.friend && follow),
      shares,
      h('div', { class: 'list' },
        b.friend && row('user', t('soc.remove'), async () => { close('done'); if (await ctx.ui.confirm({ title: t('soc.remove'), body: who.name, okText: t('soc.remove'), danger: true })) { await act(ctx, null, () => soc.friend(who.id, 'no')); soc.changed('people'); } }, true),
        b.follower && row('eye', t('soc.follower.drop'), (e) => say(e.currentTarget, () => soc.follow(who.id, 'drop')), true),
        row('flag', t('soc.report'), () => openReportSheet(ctx, 'person', who.id, who)),
        row('lock', t('soc.block', { name: who.name }), () => { close('done'); block(ctx, who); }, true)));
    soc.feed({ who: who.id }).then((list) => shares.replaceChildren(...list.slice(0, 3).map((s) => safely(() => h('div', { class: 'sperson__share' }, shareCard(s, ctx), shareMedia(ctx, s)))).filter(Boolean))).catch(() => {});
  };
  close = ctx.ui.sheet(body, { label: who.name, cls: 'sheet--social' });
  await draw();
  return close;
}

/** The link of an invitation: the app's own address and the code (js/core/share-code.js). */
export const inviteLink = async (ctx, what, code, name) => shareLink(await encodeShare(socialEnvelope({ what, code, name }, { appVersion: ctx.version, lang: uiLang(ctx) })), appUrl());

/** An invitation as a QR code to scan and a link to send: to be friends, into a group, into a challenge. */
async function inviteParts(ctx, what, code, name) {
  if (S(ctx).mode === 'demo') return [h('div', { class: 'qr-tile qr-tile--demo', 'aria-hidden': 'true' }, icon('qr')), h('p', { class: 'field__hint' }, t('soc.demo.qr'))];
  const link = await inviteLink(ctx, what, code, name);
  const svg = qrSvg(link);
  return [svg && h('div', { class: 'qr-tile' }, svg),
    btn('btn--ghost btn--block', 'send', t('soc.add.link'), () => sendLink(ctx, { title: t('soc.title'), message: t(`soc.inv.msg.${what}`, { name }), link }), 'invite-link')];
}

/** A friend: let them scan my code, send a link, or find somebody who wants to be found. */
export async function openAddFriend(ctx) {
  const soc = S(ctx);
  const found = h('div', { class: 'list sfound' });
  const look = async () => {
    const q = input.value.trim();
    if (q.length < 3) return;
    const list = await act(ctx, null, () => soc.find(q));
    if (!Array.isArray(list)) return;
    found.replaceChildren(...(list.length ? list.map((w) => personRow(ctx, w, { onClick: () => openPersonSheet(ctx, w) })) : [h('p', { class: 'field__hint sfound__none' }, t('soc.add.none'))]));
  };
  const input = h('input', { class: 'input', type: 'search', autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'search', minlength: '3', maxlength: '24', dataset: { fk: 'find' },
    placeholder: soc.mode === 'demo' ? 'Zoé' : null });
  ctx.ui.sheet([
    await inviteParts(ctx, 'p', soc.me.code, soc.me.name).catch(() => []),
    !soc.me.minor && h('form', { class: 'sfind', onSubmit: (e) => { e.preventDefault(); look(); } },
      field(t('soc.add.find'), input), h('button', { class: 'btn btn--ghost', type: 'submit', 'aria-label': t('soc.add.find') }, icon('search'))), found,
  ], { title: t('soc.add'), cls: 'sheet--social sheet--qr', initialFocus: '.sheet__title' });
}

/** A person as a row. @param {{ onClick?: Function, end?: Node|Node[]|null, sub?: string|null, live?: boolean }} o */
export const personRow = (ctx, w, { onClick = null, end = null, sub = null, live = false } = {}) => h('div', { class: 'sprow' },
  h('button', { class: 'sprow__open', type: 'button', disabled: !w.id, dataset: { fk: `p-${w.id ?? 'x'}` }, onClick: onClick ?? (() => openPersonSheet(ctx, w)) }, face(w, { live }),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, w.id && w.id === S(ctx).me?.id ? t('soc.me') : nameOf(w)), sub && h('span', { class: 'list-row__sub' }, sub))), end);

/** Yes and no, as a check and a cross. */
export const yesNo = (yes, no) => h('span', { class: 'syesno' },
  h('button', { class: 'icon-btn syesno__yes', type: 'button', 'aria-label': t('soc.yes'), onClick: yes }, icon('check')),
  h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('soc.no'), onClick: no }, icon('close')));

/** Cheer somebody who trains now: one tap on a picture. */
export function openCheerSheet(ctx, live) {
  const soc = S(ctx);
  let close = () => {};
  close = ctx.ui.sheet([
    h('div', { class: 'scheer__who' }, face(live.who, { size: 'l', live: true }), h('span', { class: 'saud-tag' }, icon(KIND_ICON[live.what] ?? 'activity'), h('span', null, `${kindWord(live.what)}, ${live.min} ${t('unit.min')}`))),
    h('div', { class: 'scheer__all' }, Object.entries(CHEERS).map(([k, e]) => h('button', { class: 'scheer__btn', type: 'button', dataset: { k }, onClick: async (ev) => {
      if (!await act(ctx, ev.currentTarget, () => soc.cheer(live.who.id, k))) return;
      close('done');
      ctx.feedback?.tapBuzz?.(20);
      ctx.ui.toast(`${e} ${t('soc.cheer.sent', { name: live.who.name })}`);
    } }, h('span', { class: 'scheer__e', 'aria-hidden': 'true' }, e), h('span', null, t(`soc.cheer.${k}`))))),
  ], { title: t('soc.cheer.title', { name: live.who.name }), cls: 'sheet--social' });
}

// ---- me ---------------------------------------------------------------------------------------------------------------------

/** Faces and colours; shut: only the face, and a tap on it shows the others. */
function facePicker(value, onPick, { shut = false } = {}) {
  let [animal, colour] = [value.split('-')[0], faceColor(value)];
  const big = h('span', null, face({ id: 1, face: value }, { size: 'l' }));
  const open = shut && h('button', { class: 'sfacepick__open', type: 'button', 'aria-label': t('soc.me.face'), 'aria-expanded': 'false', dataset: { fk: 'face' }, onClick: () => {
    for (const r of el.querySelectorAll('.sfacepick__row')) r.hidden = !r.hidden;
    open.setAttribute('aria-expanded', String(open.getAttribute('aria-expanded') !== 'true'));
  } }, big, h('span', { class: 'sfacepick__edit', 'aria-hidden': 'true' }, icon('edit')));
  const show = () => {
    const v = `${animal}-${colour}`;
    big.replaceChildren(face({ id: 1, face: v }, { size: 'l' }));
    for (const b of el.querySelectorAll('[data-animal]')) b.setAttribute('aria-pressed', String(b.dataset.animal === animal));
    for (const b of el.querySelectorAll('[data-colour]')) b.setAttribute('aria-pressed', String(Number(b.dataset.colour) === colour));
    onPick(v);
  };
  const el = h('div', { class: 'sfacepick' }, open || big,
    h('div', { class: 'sfacepick__row', role: 'group', 'aria-label': t('soc.me.face'), hidden: shut }, Object.entries(FACES).map(([a, e]) => h('button', { type: 'button', dataset: { animal: a }, 'aria-label': t(`soc.face.${a}`),
      'aria-pressed': String(a === animal), onClick: () => { animal = a; show(); } }, e))),
    h('div', { class: 'sfacepick__row sfacepick__row--c', role: 'group', 'aria-label': t('soc.me.colour'), hidden: shut }, [1, 2, 3, 4, 5, 6, 7, 8].map((c) => h('button', { type: 'button', dataset: { colour: String(c), c: String(c) },
      'aria-label': `${t('soc.me.colour')} ${c}`, 'aria-pressed': String(c === colour), onClick: () => { colour = c; show(); } }))));
  return el;
}

/** My profile, who may find and follow me, what I share by itself, and the way out. */
export function openMeSheet(ctx) {
  const soc = S(ctx);
  const me = soc.me;
  const prefs = soc.prefs();
  let close = () => {};
  const set = (patch) => act(ctx, null, () => soc.setMe(patch));
  const name = h('input', { class: 'input', type: 'text', maxlength: String(SOCIAL_LIMITS.name), value: me.name, autocomplete: 'nickname', onChange: () => set({ name: name.value }) });
  const handle = h('input', { class: 'input', type: 'text', maxlength: '20', value: me.handle, autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', onChange: () => {
    const v = handle.value.trim().toLowerCase();
    if (HANDLE_RE.test(v)) set({ handle: v });
    else failed(ctx, { code: 'handle' });
  } });
  let wait = 0;
  const list = audiencesFor(me.minor, DEFAULT_AUDIENCES);
  const auto = (kind, ic) => {
    const p = audiencePicker({ value: prefs[kind], list, label: t(`soc.auto.${kind}`), fk: `auto-${kind}`, beside: true, onPick: (a) => act(ctx, null, () => soc.setPrefs({ [kind]: a })) });
    return h('div', { class: 'sauto' }, h('span', { class: 'sauto__name' }, icon(ic), h('span', null, t(`soc.auto.${kind}`)), p.said), p.el);
  };
  const asks = [['no', 'soc.me.follow.no'], ['ask', 'soc.me.follow.ask'], ['all', 'soc.aud.all']];
  close = ctx.ui.sheet([
    facePicker(me.face, (v) => { clearTimeout(wait); wait = setTimeout(() => set({ face: v }), 500); }, { shut: true }),
    field(t('soc.me.name'), name), field('@', handle),
    h('section', { class: 'ssec' }, h('h3', { class: 'overline' }, t('soc.auto.title')), auto('session', 'activity'), auto('achievement', 'medal'), auto('goal', 'target')),
    h('section', { class: 'ssec' }, h('h3', { class: 'overline' }, t('soc.me.others')),
      h('div', { class: 'list' },
        switchRow(t('soc.me.live'), t('soc.me.live.sub'), me.live, (on) => set({ live: on })),
        switchRow(t('soc.me.cheers'), null, prefs.cheers, (on) => act(ctx, null, () => soc.setPrefs({ cheers: on }))),
        !me.minor && switchRow(t('soc.me.find'), null, me.findable, (on) => set({ findable: on }))),
      !me.minor && h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('soc.me.follow')),
        segControl({ label: t('soc.me.follow'), value: me.follow, options: asks.map(([value, k]) => ({ value, label: t(k) })), onPick: (v) => set({ follow: v }) }).el)),
    h('div', { class: 'list' },
      row('lock', t('soc.blocked'), () => openBlockedSheet(ctx)),
      row('trash', t(soc.mode === 'demo' ? 'soc.demo.end' : 'soc.leave'), async () => {
        if (soc.mode !== 'demo' && !await ctx.ui.confirm({ title: t('soc.leave'), body: t('soc.leave.body'), okText: t('soc.leave'), danger: true })) return;
        close('done');
        await act(ctx, null, () => soc.leave());
      }, true)),
  ], { title: t('soc.me.title'), cls: 'sheet--social', initialFocus: '.sheet__title' });
}

async function openBlockedSheet(ctx) {
  const soc = S(ctx);
  const c = await soc.circle().catch((err) => { failed(ctx, err); return null; });
  if (!c) return;
  const list = h('div', { class: 'list' }, c.blocked.map((w) => {
    const el = personRow(ctx, w, { onClick: () => {}, end: btn('btn--ghost btn--sm', null, t('soc.unblock'), async (e) => { if (await act(ctx, e.currentTarget, () => soc.block(w.id, false))) el.remove(); }) });
    return el;
  }));
  ctx.ui.sheet(c.blocked.length ? list : h('p', { class: 'sheet__lead' }, t('soc.blocked.none')), { title: t('soc.blocked'), cls: 'sheet--social' });
}

/** The first time for real: a name, a face, the age, and the one rule. */
export function openJoinSheet(ctx) {
  const soc = S(ctx);
  const p = ctx.settings.profile;
  const known = bornOf(p);
  let mine = 'fox-1';
  let agreed = false;
  let close = () => {};
  const name = h('input', { class: 'input', type: 'text', maxlength: String(SOCIAL_LIMITS.name), value: p.name ?? '', autocomplete: 'nickname', dataset: { fk: 'join-name' } });
  const born = h('input', { class: 'input', type: 'date', max: dayKeyOf(Date.now()) });
  const agree = h('input', { type: 'checkbox', onChange: () => { agreed = agree.checked; go.disabled = !agreed; } });
  const go = btn('btn--primary', 'check', t('soc.door.join'), async () => {
    const b = known ?? born.value;
    if (!b) return failed(ctx, { code: 'born' });
    if (ageGate(b, Date.now()) === 'no') return failed(ctx, { code: 'age' });
    if (!name.value.trim()) return failed(ctx, { code: 'name' });
    const ok = await act(ctx, go, async () => {
      for (let i = 0; ; i++) {   // a handle that is taken: another number
        try { await soc.join({ name: name.value, handle: handleFrom(name.value), face: mine, born: b }); return true; } catch (err) { if (err.code !== 'taken' || i > 4) throw err; }
      }
    });
    if (!ok) return undefined;
    if (!known) await ctx.saveSettings({ profile: { birthDate: b, birthYear: Number(b.slice(0, 4)) } });
    close('done');
    const inv = waiting;
    waiting = null;
    return inv ? openInvite(ctx, inv) : openMeSheet(ctx);   // who came by a link goes on with it
  }, 'join-go');
  go.disabled = true;
  close = ctx.ui.sheet([
    facePicker(mine, (v) => { mine = v; }),
    field(t('soc.me.name'), name, t('soc.join.name.sub')),
    !known && field(t('soc.join.born'), born, t('soc.join.born.sub')),
    h('label', { class: 'sagree' }, agree, h('span', null, t('soc.join.rules'))),
  ], { title: t('soc.join.title'), cls: 'sheet--social', actions: go, initialFocus: '.sheet__title' });
}

// ---- groups ------------------------------------------------------------------------------------------------------------------

export function openNewGroup(ctx) {
  let ic = 'team';
  let close = () => {};
  const name = h('input', { class: 'input', type: 'text', maxlength: String(SOCIAL_LIMITS.group), dataset: { fk: 'group-name' } });
  const icons = h('div', { class: 'sfacepick__row', role: 'group', 'aria-label': t('soc.me.face') }, Object.entries(GROUP_ICONS).map(([k, e]) => h('button', { type: 'button', dataset: { k }, 'aria-label': t(`soc.gicon.${k}`),
    'aria-pressed': String(k === ic), onClick: () => { ic = k; for (const b of icons.children) b.setAttribute('aria-pressed', String(b.dataset.k === k)); } }, e)));
  const go = btn('btn--primary', 'check', t('soc.group.create'), async () => {
    if (!name.value.trim()) return failed(ctx, { code: 'name' });
    const id = await act(ctx, go, () => S(ctx).groupMake(name.value, ic));
    if (!id) return undefined;
    S(ctx).changed('groups');
    const g = (await S(ctx).groups().catch(() => [])).find((x) => x.id === id);
    return g ? openGroupSheet(ctx, g) : close('done');
  }, 'group-go');
  close = ctx.ui.sheet([icons, field(t('soc.group.name'), name)], { title: t('soc.group.new'), cls: 'sheet--social', actions: go });
}

export async function openGroupSheet(ctx, g) {
  const soc = S(ctx);
  let close = () => {};
  const people = h('div', { class: 'list' }, g.people.map((w) => {
    const el = personRow(ctx, w, { end: g.mine && w.id && w.id !== soc.me.id && h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('soc.group.drop', { name: w.name }), onClick: async (e) => {
      if (await act(ctx, e.currentTarget, () => soc.groupLeave(g.id, w.id))) { el.remove(); soc.changed('groups'); }
    } }, icon('close')) });
    return el;
  }));
  const invite = h('div', { class: 'sinvite', hidden: true });
  close = ctx.ui.sheet([
    h('div', { class: 'sperson__top' }, groupIcon(g.icon)), people,
    btn('btn--ghost btn--block', 'user-plus', t('soc.group.invite'), async (e) => { e.currentTarget.hidden = true; invite.hidden = false; invite.append(...(await inviteParts(ctx, 'g', g.code, g.name)).filter(Boolean)); }, 'group-invite'), invite,
    h('div', { class: 'list' },
      row('trophy', t('soc.ch.new'), () => openNewChallenge(ctx, { group: g })),
      !g.mine && row('flag', t('soc.report'), () => openReportSheet(ctx, 'group', g.id)),
      row('trash', t(g.mine ? 'soc.group.end' : 'soc.group.leave'), async () => {
        close('done');
        if (await ctx.ui.confirm({ title: t(g.mine ? 'soc.group.end' : 'soc.group.leave'), body: g.name, okText: t(g.mine ? 'soc.group.end' : 'soc.group.leave'), danger: true })
          && await act(ctx, null, () => soc.groupLeave(g.id))) soc.changed('groups');
      }, true)),
  ], { title: g.name, cls: 'sheet--social sheet--qr', initialFocus: '.sheet__title' });
}

// ---- challenges -------------------------------------------------------------------------------------------------------------

const LENGTHS = [7, 14, 30];

/** A new challenge: what counts, how long, with whom. @param {{ group?: object|null }} [o] */
export async function openNewChallenge(ctx, { group = null } = {}) {
  const soc = S(ctx);
  const st = { metric: 'min', days: 7, reach: group ? 'group' : 'private', group: group?.id ?? null, people: new Set() };
  let close = () => {};
  const [circle, groups] = await Promise.all([soc.circle(), soc.groups()]).catch((err) => { failed(ctx, err); return [null, null]; });
  if (!circle) return;
  const name = h('input', { class: 'input', type: 'text', maxlength: String(SOCIAL_LIMITS.challenge), dataset: { fk: 'ch-name' } });
  const goal = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: '1', max: '100000' });
  const goalField = field(t('soc.ch.goal'), goal);
  const usual = () => `${t(`soc.ch.metric.${st.metric}`)} · ${t('unit.days', { n: st.days })}`;   // the name, when nobody writes one
  const tile = (list, key, icons, word, feat = {}) => {
    const el = h('div', { class: 'stiles', role: 'group' }, list.map((v) => h('button', { class: 'stile', type: 'button', dataset: { v, fk: `ch-${key}-${v}`, ...(feat[v] ? { feat: feat[v] } : {}) }, 'aria-pressed': String(st[key] === v), onClick: () => {
      st[key] = v;
      for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === v));
      show();
    } }, icon(icons[v]), h('span', null, t(`${word}${v}`)))));
    return el;
  };
  const who = h('div', { class: 'sshare__chosen' });
  const show = () => {
    goalField.hidden = st.metric === 'days';
    goal.placeholder = st.metric === 'km' || st.metric === 'min' ? t(`unit.${st.metric}`) : t(`soc.ch.metric.${st.metric}`);
    name.placeholder = usual();
    const pick = (on, pic, text, onClick) => h('button', { class: 'spick', type: 'button', 'aria-pressed': String(on), onClick }, pic, h('span', null, text));
    who.replaceChildren(...(st.reach === 'private' ? circle.friends.map((w) => pick(st.people.has(w.id), face(w), w.name, () => { if (st.people.has(w.id)) st.people.delete(w.id); else st.people.add(w.id); show(); }))
      : st.reach === 'group' ? groups.map((g) => pick(st.group === g.id, groupIcon(g.icon), g.name, () => { st.group = g.id; show(); })) : []));
    if (st.reach === 'group' && !groups.length) who.append(h('p', { class: 'field__hint' }, t('soc.groups.none')));
  };
  const reach = ['private', 'group', ...(soc.me.minor ? [] : ['public'])];
  const go = btn('btn--primary', 'trophy', t('soc.ch.start'), async () => {
    const n = name.value.trim() || usual();
    if (st.reach === 'group' && !st.group) return failed(ctx, { code: 'nobody' });
    const id = await act(ctx, go, () => soc.challengeMake({ name: n, metric: st.metric, goal: st.metric !== 'days' && Number(goal.value) > 0 ? Math.round(Number(goal.value)) : null,
      first: dayKeyOf(Date.now()), days: st.days, reach: st.reach, group: st.reach === 'group' ? st.group : null, people: [...st.people] }));
    if (!id) return undefined;
    soc.changed('challenges');
    const c = await soc.challenge(id).catch(() => null);
    return c ? openChallengeSheet(ctx, c) : close('done');
  }, 'ch-go');
  show();
  close = ctx.ui.sheet([
    tile(METRICS, 'metric', METRIC_ICON, 'soc.ch.metric.'),
    segControl({ label: t('soc.ch.length'), value: 7, options: LENGTHS.map((n) => ({ value: n, label: t('unit.days', { n }) })), onPick: (n) => { st.days = n; show(); } }).el,
    tile(reach, 'reach', REACH_ICON, 'soc.ch.reach.', { public: 'friends.challenges.create' }), who,
    field(t('soc.ch.name'), name), goalField,
  ], { title: t('soc.ch.new'), cls: 'sheet--social', actions: go, initialFocus: '.sheet__title' });
}

/** When a challenge ends, as a short line. */
export function whenWords(time) {
  if (time.state === 'soon') return t('soc.ch.soon', { n: time.until });
  if (time.state === 'over') return t('soc.ch.over');
  return time.left === 0 ? t('soc.ch.lastDay') : t('soc.ch.left', { n: time.left });
}

/** A challenge whole: everybody, the invitation, the way out. */
export async function openChallengeSheet(ctx, c) {
  const soc = S(ctx);
  let close = () => {};
  const mine = c.state === 'in';
  const join = btn('btn--primary', 'check', t('soc.ch.join'), async () => {
    if (await act(ctx, join, () => soc.challengeJoin(c.id))) { close('done'); soc.changed('challenges'); }
  }, 'ch-join');
  const canInvite = mine && c.reach !== 'public' ? c.mine || c.reach === 'group' : mine;
  const invite = canInvite && c.code ? await inviteParts(ctx, 'c', c.code, c.name).catch(() => []) : [];
  close = ctx.ui.sheet([
    h('p', { class: 'sch__line' }, h('span', { class: 'saud-tag' }, icon(REACH_ICON[c.reach]), h('span', null, t(`soc.ch.reach.${c.reach}`))),
      h('span', { class: 'saud-tag' }, icon(METRIC_ICON[c.metric]), h('span', null, t(`soc.ch.metric.${c.metric}`))),
      h('span', { class: 'saud-tag' }, icon('calendar'), h('span', null, `${fmtDate(new Date(`${c.first}T12:00`).getTime(), 'short')} – ${fmtDate(new Date(`${c.last}T12:00`).getTime(), 'short')}`))),
    togetherView(c), tableView(c, { most: 50 }),
    invite.length > 0 && h('details', { class: 'sinvite-more' }, h('summary', null, icon('user-plus'), h('span', null, t('soc.group.invite'))), h('div', { class: 'sinvite' }, invite)),
    h('div', { class: 'list' },
      mine && !c.mine && row('close', t('soc.ch.leave'), async () => { if (await act(ctx, null, () => soc.challengeLeave(c.id))) { close('done'); soc.changed('challenges'); } }, true),
      c.mine && row('trash', t('soc.ch.end'), async () => {
        close('done');
        if (await ctx.ui.confirm({ title: t('soc.ch.end'), body: c.name, okText: t('soc.ch.end'), danger: true }) && await act(ctx, null, () => soc.challengeLeave(c.id))) soc.changed('challenges');
      }, true),
      !c.mine && row('flag', t('soc.report'), () => openReportSheet(ctx, 'challenge', c.id, c.owner))),
  ], { title: c.name, cls: 'sheet--social sheet--qr', actions: mine || c.last < dayKeyOf(Date.now()) ? null : join, initialFocus: '.sheet__title' });
}

/** The invitation somebody opened before they took part: it goes on once they joined. */
let waiting = null;

// ---- an invitation that was opened --------------------------------------------------------------------------------------------

/**
 * A link or a QR code of somebody: be friends, join a group, join a challenge. Asks the server what the code stands for.
 * @param {object} ctx @param {{ what: 'p'|'g'|'c', code: string, name: string }} inv
 */
export async function openInvite(ctx, inv) {
  const soc = S(ctx);
  if (!soc) return;
  if (!soc.shown) { ctx.ui.toast(t('soc.err.age')); return; }
  if (soc.mode !== 'real') {
    if (soc.mode === 'demo' && await soc.there()) await soc.endDemo();   // a real friend asks: the made-up ones go
    const door = soc.mode === 'demo' ? 'soon' : await soc.door().catch(() => 'soon');
    if (door !== 'in') {   // the page says what is missing: an account, a name — or that it is not open yet
      waiting = inv;
      ctx.router.go('#/friends');
      ctx.ui.toast(t(`soc.inv.door.${door}`, { name: inv.name }));
      return;
    }
  }
  const got = await soc.code(inv.code).catch((err) => { failed(ctx, err); return null; });
  if (!got) return;
  if (got.t === 'person') { openPersonSheet(ctx, got.who, { code: inv.code }); return; }
  let close = () => {};
  const go = btn('btn--primary', 'check', t('soc.ch.join'), async () => {
    if (!await act(ctx, go, () => (got.t === 'group' ? soc.groupJoin(inv.code) : soc.challengeJoin(got.id, inv.code)))) return;
    close('done');
    soc.changed('all');
    ctx.router.go(got.t === 'group' ? '#/friends?tab=groups' : '#/friends?tab=challenges');
  });
  close = ctx.ui.sheet([h('div', { class: 'sperson__top' }, got.t === 'group' ? groupIcon(got.icon) : h('span', { class: 'sface sface--m', 'aria-hidden': 'true' }, '🏆'),
    h('strong', { class: 'sperson__name' }, got.name), got.n && h('span', { class: 'sperson__handle' }, t('soc.group.n', { n: got.n })))],
  { label: got.name, cls: 'sheet--social', actions: go });
}
