// Small pieces the AI coach's page and sheets share (4.0, docs/health/coach.md): the summary as it is sent, prices in
// words, a saved coach setting, a line while the AI works, and an error with its way out. Elements only.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { fmtDec } from '../core/format.js';
import { typicalCents } from '../core/ai-models.js';
import { summarize } from '../core/ai-summary.js';
import { summaryLines } from '../ai/summary-text.js';

/** The summary of the rider's log right now. @param {object} ctx @param {{ review?: boolean, off?: string[] }} [o] */
export async function logSummary(ctx, { review = false, off } = {}) {
  const { health } = ctx;
  return summarize({ settings: ctx.settings, records: await ctx.db.rides.list(), weights: ctx.weights.get(), measures: health.measures.entries(),
    water: health.water.entries(), food: health.food.entries(), fasts: health.fasts.entries(),
    supplements: health.supplements.entries(), doses: health.doses.entries() }, { now: Date.now(), review, off });
}

/** Its lines in the rider's words and units. @param {object} ctx @param {object} s */
export const linesOf = (ctx, s) => summaryLines(s, { units: ctx.settings.units === 'imperial' ? 'imperial' : 'metric' });

/** Save one or more values of settings.health.ai (one value, saved whole). @param {object} ctx @param {object} patch */
export async function saveAi(ctx, patch) {
  try {
    await ctx.saveSettings({ health: { ai: { ...ctx.settings.health.ai, ...patch } } });
    return true;
  } catch (err) {
    console.error('[coach] setting not saved', err);
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
    return false;
  }
}

/** Cents in words: "less than 1 cent", "about 3 cents". @param {number} cents */
export function centsText(cents) {
  return cents < 0.75 ? t('ai.cents.less') : t('ai.cents', { n: Math.max(1, Math.round(cents)) });
}

/** "A meal photo: about 3 cents · a question: about 2 cents" @param {object} model */
export const priceText = (model) => t('ai.price', { meal: centsText(typicalCents(model, 'meal')), chat: centsText(typicalCents(model, 'chat')) });

/** Dollars of the month's estimate, at least a cent once anything was asked. @param {number} usd */
export const usdText = (usd) => fmtDec(usd > 0 ? Math.max(0.01, usd) : 0, 2);

/** The quiet line while an answer is on its way, with Stop. @param {string} text @param {() => void} onStop */
export const working = (text, onStop) => h('div', { class: 'ai-busy', role: 'status' }, h('span', { class: 'ai-busy__dots', 'aria-hidden': 'true' },
  h('i'), h('i'), h('i')), h('span', { class: 'ai-busy__text' }, text),
h('button', { class: 'btn btn--ghost ai-busy__stop', type: 'button', dataset: { fk: 'ai-stop' }, onClick: onStop }, t('ai.stop')));

/** What went wrong, and the settings when they are the way out. @param {object} ctx @param {object} err @param {{ onSettings?: () => void }} [o] */
export const failed = (ctx, err, { onSettings = null } = {}) => h('div', { class: 'ai-fail', role: 'alert' },
  h('p', { class: 'dq' }, icon('warning'), h('span', null, ctx.ai.errorText(err))),
  onSettings && ['key', 'quota', 'off'].includes(err?.code) && h('button', { class: 'btn btn--ghost', type: 'button',
    dataset: { fk: 'ai-fix' }, onClick: onSettings }, t('ai.settings')));

/** A row that opens something. @param {{ ic: string, title: string, sub?: string|null, fk: string, onClick: () => void }} o */
export const openRow = ({ ic, title, sub = null, fk, onClick }) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick },
  h('span', { class: 'list-row__ic', 'aria-hidden': 'true' }, icon(ic)),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), sub && h('span', { class: 'list-row__sub' }, sub)),
  h('span', { class: 'list-row__chev', 'aria-hidden': 'true' }, icon('chevron-right')));
