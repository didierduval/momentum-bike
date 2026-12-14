// The levels side by side, and buying one (4.11, ARCHITECTURE §10 D75, UX §7.83): one sheet for every crown in the app and for
// the Plan page. Choose a level and a month or a year, look at the order, done. It is a mock-up of buying: every step says
// "Test", there is no card and nothing is paid (js/shop/mock.js). Words and prices come from config/plans.json.

import { announce, h, icon } from './dom.js';
import { t } from './strings.js';
import { segControl } from './controls.js';
import { LANG, fmtDate } from '../core/format.js';
import { isMinor } from '../core/health-age.js';
import { codeDeal, featureById, levelById, levelsInOrder, periodEnd, rankOf, textOf, yearSaves } from '../core/levels.js';

/** "3,99 €" in the app's language; whole amounts without cents. */
export function priceText(value, currency) {
  return new Intl.NumberFormat(LANG, { style: 'currency', currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
}

/** A level's name. */
export const levelName = (plans, id) => textOf(levelById(plans, id)?.name, LANG);
/** The crown, as an icon of the text's size. */
export const crown = () => icon('crown', 'lvl-crown');
/** The test's mark. */
export const testTag = () => h('span', { class: 'tag lvl-tag' }, t('lvl.test'));

/** The levels the sheet compares: all one can buy, and Free. */
const COLUMNS = 4;
const columns = (plans) => levelsInOrder(plans).filter((l) => l.price).slice(0, COLUMNS);

/** The rows: what was tapped first, then what each level shows first; `all`: everything that differs. */
export function compareRows(plans, { feature = null, all = false, minor = false } = {}) {
  const cols = columns(plans);
  const top = cols.slice(1).flatMap((l) => l.top ?? []);
  const ids = all ? plans.features.filter((f) => rankOf(plans, f.level) > 0 && f.level !== 'team').map((f) => f.id) : top;
  return [...new Set([feature, ...ids])].map((id) => featureById(plans, id)).filter((f) => f && !(minor && f.adult));
}

/** One price, with the one it replaces. */
function priceLine(ctx, plans, level, period) {
  const o = ctx.levels.offer(level.id, period);
  return [o.was !== null && h('s', { class: 'lvl-was' }, h('span', { class: 'u-sr' }, `${t('lvl.before')} `), priceText(o.was, plans.currency)),
    h('b', { class: 'u-num' }, priceText(o.price, plans.currency))];
}

/**
 * The levels sheet.
 * @param {object} ctx app context
 * @param {{ feature?: string|null, level?: string|null }} [opts] feature: what was tapped: its level is chosen, its row comes first
 */
export async function openLevels(ctx, { feature = null, level = null } = {}) {
  let plans;
  try {
    plans = await ctx.levels.ready();
  } catch (err) {
    console.warn('[levels]', err);
    ctx.ui.toast(t('lvl.offline'), { kind: 'warn' });
    return null;
  }
  const minor = isMinor(ctx.settings, Date.now());
  const wanted = featureById(plans, feature);
  const cols = columns(plans);
  const now = ctx.levels.standing().level;
  const start = level ?? (wanted && rankOf(plans, wanted.level) > 0 ? wanted.level : null) ?? (rankOf(plans, now) > 0 ? now : 'plus');
  const s = { level: cols.some((l) => l.id === start) ? start : cols.at(-1).id, period: 'year', all: false };
  const box = h('div', { class: 'lvl-sheet' });
  const foot = h('div', { class: 'lvl-foot' });
  let close = () => {};

  const pick = (id) => {
    s.level = id;
    draw();
    box.querySelector(`[data-fk="lvl-col-${id}"]`)?.focus({ preventScroll: true });
  };
  const draw = () => {
    const promo = plans.promotions?.find((p) => p.id === ctx.levels.offer(s.level, s.period)?.deal?.id);
    const saves = yearSaves(plans, s.level);
    const seg = segControl({ label: t('lvl.period'), value: s.period, options: [{ value: 'month', label: t('lvl.month') },
      { value: 'year', label: saves ? t('lvl.yearSaves', { n: saves }) : t('lvl.year') }], onPick: (v) => { s.period = v; draw(); } });
    const rows = compareRows(plans, { feature: wanted?.id, all: s.all, minor });
    const grid = { '--cols': String(cols.length) };
    box.replaceChildren(
      promo ? h('p', { class: 'lvl-promo' }, icon('tag'), h('b', null, textOf(promo.banner, LANG)), h('span', null, t('lvl.until', { date: fmtDate(new Date(`${promo.to}T12:00`).getTime()) }))) : '',
      seg.el,
      h('div', { class: 'lvl-grid', style: grid },
        h('div', { class: 'lvl-heads', role: 'group', 'aria-label': t('lvl.choose') }, cols.map((l) => h('button', { class: 'lvl-head', type: 'button',
          'aria-pressed': String(l.id === s.level), dataset: { fk: `lvl-col-${l.id}`, level: l.id }, onClick: () => pick(l.id) },
        h('span', { class: 'lvl-head__name' }, textOf(l.name, LANG)), h('span', { class: 'lvl-head__price' }, priceLine(ctx, plans, l, s.period)),
        l.people > 1 && h('span', { class: 'lvl-head__people', 'aria-label': t('lvl.people', { n: l.people }) }, icon('user'), String(l.people)),
        l.id === now && h('span', { class: 'lvl-head__now' }, t('lvl.now'))))),
        h('ul', { class: 'lvl-rows' }, rows.map((f) => h('li', { class: ['lvl-row', f.id === wanted?.id && 'is-wanted'] },
          h('span', { class: 'lvl-row__name' }, icon(f.icon), h('span', null, textOf(f.name, LANG))),
          cols.map((l) => {
            const has = rankOf(plans, l.id) >= rankOf(plans, f.level);
            return h('span', { class: ['lvl-cell', has && 'is-in', l.id === s.level && 'is-on'] },
              has ? icon('check') : f.limit ? h('span', { 'aria-hidden': 'true' }, String(f.limit)) : h('span', { class: 'lvl-no', 'aria-hidden': 'true' }),
              h('span', { class: 'u-sr' }, `${textOf(l.name, LANG)}: ${has ? t('common.on') : f.limit ? t('lvl.upTo', { n: f.limit }) : t('lvl.no')}`));
          }))))),
      h('button', { class: 'btn btn--text btn--block', type: 'button', 'aria-expanded': String(s.all), dataset: { fk: 'lvl-all' }, onClick: () => {
        s.all = !s.all;
        draw();
        box.querySelector('[data-fk="lvl-all"]')?.focus({ preventScroll: true });
      } }, t(s.all ? 'lvl.less' : 'lvl.more')));
    const st = ctx.levels.standing();
    const same = st.kind === 'paid' && st.level === s.level && !st.cancelled;
    const trial = plans.trial && s.level === plans.trial.level && ['open', 'free'].includes(st.kind);
    foot.replaceChildren(
      ...[trial && h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'lvl-trial' }, onClick: async () => {
        await ctx.levels.shop.tryOut();
        done(t('lvl.trialOn', { n: plans.trial.days }));
      } }, t('lvl.tryDays', { n: plans.trial.days })),
      s.level === 'free' || same ? h('button', { class: 'btn btn--xl', type: 'button', onClick: () => close() }, t('common.close'))
        : h('button', { class: ['btn btn--xl', trial ? 'btn--ghost' : 'btn--primary'], type: 'button', dataset: { fk: 'lvl-next' }, onClick: order },
          t('lvl.take', { level: levelName(plans, s.level) }))].filter(Boolean));
  };

  /** The order: what, how much, until when, how to end it: what the stores and the law want beside the button. */
  const order = () => {
    const l = levelById(plans, s.level);
    const at = Date.now();
    const codeId = 'lvl-code';
    const said = h('p', { class: 'field__hint', role: 'status' });
    const price = h('span', { class: 'lvl-order__price' });
    const show = () => {
      price.replaceChildren(...priceLine(ctx, plans, l, s.period).filter(Boolean), ` / ${t(`lvl.per.${s.period}`)}`);
      const { deal } = ctx.levels.offer(s.level, s.period);
      const who = deal?.kind === 'partner' ? plans.partners.find((p) => p.id === deal.id)?.name : null;
      const mine = codeDeal(plans, ctx.levels.code, at);
      said.textContent = who ? t('lvl.code.partner', { name: who }) : mine && deal && deal.id !== mine.id ? t('lvl.code.lower')
        : ctx.levels.code && deal?.id !== mine?.id ? t('lvl.code.no') : '';
      said.hidden = !said.textContent;
    };
    const input = h('input', { class: 'input', id: codeId, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '24',
      value: ctx.levels.code ?? '', dataset: { fk: 'lvl-code' }, onInput: () => {
        ctx.levels.setCode(input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || null);
        show();
      } });
    show();
    box.replaceChildren(h('div', { class: 'lvl-order card' }, h('div', { class: 'lvl-order__head' }, crown(), h('b', null, textOf(l.name, LANG))), price,
      h('p', { class: 'lvl-order__line' }, icon('refresh'), t('lvl.renews', { date: fmtDate(periodEnd(at, s.period)) })),
      h('p', { class: 'lvl-order__line' }, icon('close'), t('lvl.anytime')),
      minor && h('p', { class: 'lvl-order__line' }, icon('shield'), t('lvl.minor'))),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: codeId }, t('lvl.code')), input, said));
    const pay = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'lvl-buy' }, onClick: async () => {
      pay.disabled = true;
      await ctx.levels.shop.buy({ level: s.level, period: s.period, price: ctx.levels.offer(s.level, s.period).price });
      done(t('lvl.bought', { level: textOf(l.name, LANG) }));
    } }, t('lvl.buyTest'));
    foot.replaceChildren(pay, h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'lvl-back' }, onClick: draw }, icon('arrow-left'), t('common.back')));
    announce(t('lvl.order'));
  };

  const done = (text) => {
    box.replaceChildren(h('div', { class: 'lvl-done' }, h('span', { class: 'lvl-done__ic' }, crown()), h('h3', { tabindex: '-1' }, text), h('p', null, t('lvl.noMoney'))));
    foot.replaceChildren(h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'lvl-ok' }, onClick: () => close() }, t('common.done')));
    box.querySelector('h3').focus();
  };

  draw();
  close = ctx.ui.sheet(box, { title: wanted ? textOf(wanted.name, LANG) : t('lvl.title'), sub: testTag(), cls: 'sheet--levels', actions: foot });
  return close;
}
