// The AI coach (#/coach, 4.0, docs/health/coach.md): questions about the rider's own log, the weekly review, a workout from a
// wish, what is sent and the settings (#/coach?open=settings). Nothing is asked without a tap. The chat stays on this
// device; a question that is on its way goes on when the rider looks at another page. Under 18 the page only says why.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { CHAT_LIMITS, answerBlocks, chatText, isReviewDay, reviewOfToday } from '../../core/ai-chat.js';
import { readyQuestions } from '../../core/ai-questions.js';
import { summaryText } from '../../ai/summary-text.js';
import { failed, linesOf, logSummary, openRow, working } from '../ai-parts.js';
import { openSendSheet } from '../ai-send-sheet.js';
import { openAiSettings } from '../ai-settings-sheet.js';
import { openWorkoutMaker } from '../ai-maker.js';
import { openReviews, weekText } from '../ai-review.js';
import { of18 } from '../tracker-parts.js';
import { trackerView } from '../tracker-view.js';

/** The question on its way: { question, text, ctrl }, or null; its failure: { question, err }. Outlives the page. */
let run = null;
let broken = null;
let shown = null;   // the page while it is open

const words = (parts) => parts.map((p) => (p.strong ? h('strong', null, p.text) : p.text));
const answer = (text) => answerBlocks(text).map((b) => (b.list ? h('ul', null, b.lines.map((l) => h('li', null, words(l))))
  : h('p', null, words(b.lines[0]))));

const bubble = (m) => h('div', { class: ['ai-msg', `ai-msg--${m.who}`] }, h('span', { class: 'u-sr' }, `${t(`ai.said.${m.who}`)} `),
  m.who === 'me' ? h('p', null, m.text) : answer(m.text), m.cut && h('p', { class: 'ai-msg__cut' }, t('ai.cut')));

const settings = (ctx) => openAiSettings(ctx);

async function askCoach(ctx, question) {
  const words2 = chatText(question, CHAT_LIMITS.question);
  if (!words2 || run) return;
  const mine = { question: words2, text: '', ctrl: new AbortController() };
  run = mine;
  broken = null;
  shown?.refresh();
  toEnd();
  let cut = false;
  let err = null;
  try {
    const summary = summaryText(linesOf(ctx, await logSummary(ctx)));
    const out = await ctx.ai.chat({ question: words2, log: ctx.ai.memory().chat, summary, signal: mine.ctrl.signal,
      onText: (soFar) => { mine.text = soFar; paint(); } });
    mine.text = out.text;
    cut = out.cut;
  } catch (e) {
    err = e;
    cut = true;
  }
  run = null;
  if (mine.text.trim() && (!err || err.code === 'aborted')) {
    const at = Date.now();
    await ctx.ai.remember((m) => ({ chat: [...m.chat, { who: 'me', text: words2, at }, { who: 'coach', text: mine.text, at, cut }] }))
      .catch(() => ctx.ui.toast(t('err.generic'), { kind: 'error' }));
  } else {
    if (err?.code !== 'aborted') broken = { question: words2, err };
    if (shown && !shown.state.input.value.trim()) setInput(shown, words2);   // nothing the rider typed is lost
  }
  shown?.refresh();
  toAnswer();
}

/** The answer so far, without drawing the page again. */
function paint() {
  const live = shown?.body.querySelector('.ai-msg--live');
  if (!live || !run) return;
  const near = atEnd();
  live.replaceChildren(...answer(run.text));
  live.hidden = !run.text;
  if (near) toEnd();
}

const atEnd = () => { const p = shown?.page; return !p || p.scrollHeight - p.scrollTop - p.clientHeight < 120; };
const toEnd = () => { const p = shown?.page; if (p) p.scrollTop = p.scrollHeight; };

/** The newest question at the top when its answer is longer than the page, else the end; what went wrong is at the end. */
function toAnswer() {
  toEnd();
  const asked = [...(shown?.body.querySelectorAll('.ai-msg--me') ?? [])].at(-1);
  if (!asked || broken) return;
  const over = asked.getBoundingClientRect().top - shown.page.getBoundingClientRect().top - 76;   // 76: the page's head
  if (over < 0) shown.page.scrollTop += over;
}

const setInput = (view, text) => { view.state.input.value = text; fit(view.state.input); };
/** The question's field grows with its lines, up to 132 px: from there on it scrolls (and only then shows a scroll bar). */
const fit = (el) => {
  el.style.height = 'auto';
  const height = el.scrollHeight + 3;
  el.style.height = `${Math.min(height, 132)}px`;
  el.style.overflowY = height > 132 ? 'auto' : 'hidden';
};

/** The field and its button: made once, so a redraw never takes what is being typed. */
function composer(view) {
  const { ctx, state } = view;
  const go = () => {
    const text = state.input.value;
    if (!text.trim() || run) { state.input.focus(); return; }
    setInput(view, '');
    askCoach(ctx, text);
  };
  state.input = h('textarea', { class: 'input ai-ask__input', rows: '1', maxlength: String(CHAT_LIMITS.question), 'aria-label': t('ai.ask.label'),
    placeholder: t('ai.ask.hint'), enterkeyhint: 'send', dataset: { fk: 'ai-ask' }, onInput: () => fit(state.input),
    onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } } });
  state.composer = h('div', { class: 'ai-ask' }, h('div', { class: 'ai-ask__row' }, state.input,
    h('button', { class: 'ai-ask__go', type: 'button', 'aria-label': t('ai.ask.send'), dataset: { fk: 'ai-send' }, onClick: go }, icon('send'))),
  h('p', { class: 'ai-ask__line' }, t('ai.line')));
}

async function clearChat(ctx) {
  const { chat } = ctx.ai.memory();
  const save = (list) => ctx.ai.remember(() => ({ chat: list })).then(() => { shown?.refresh(); return true; })
    .catch(() => { ctx.ui.toast(t('err.generic'), { kind: 'error' }); return false; });
  if (await save([])) ctx.ui.toast(t('ai.cleared'), { icon: 'trash', action: { label: t('common.undo'), onClick: () => save([...chat, ...ctx.ai.memory().chat]) } });
}

const minorCard = (ctx) => h('div', { class: 'card ai-minor' }, h('span', { class: 'ai-mark' }, icon('shield')), h('p', null, t('ai.minor')), of18(ctx));

const setupCard = (ctx) => h('div', { class: 'card ai-setup' },
  h('span', { class: 'ai-mark' }, icon('sparkle')),
  h('h2', null, t('ai.setup.title')),
  h('ul', null, ['ask', 'photo', 'workout'].map((k) => h('li', null, icon('check'), h('span', null, t(`ai.setup.${k}`))))),
  h('p', null, t('ai.setup.key')),
  h('button', { class: 'btn btn--primary btn--block', type: 'button', dataset: { fk: 'ai-setup' }, onClick: () => settings(ctx) }, t('ai.setup.go')));

function draw(view) {
  const { ctx, state } = view;
  const info = ctx.ai.info();
  if (info.adult === 'no') return [minorCard(ctx)];
  if (!ctx.ai.ready()) return [setupCard(ctx)];
  const now = Date.now();
  const { chat, reviews } = ctx.ai.memory();
  const onSettings = () => settings(ctx);
  const talk = chat.length > 0 || run !== null;   // the questions first; once there is a chat, the chat stays next to the field
  const quick = h('div', { class: talk ? 'chips' : 'ai-chips', role: 'group', 'aria-label': t('ai.ready') },
    readyQuestions(now).map((k) => h('button', { class: 'chip', type: 'button', disabled: run !== null, dataset: { fk: `ai-q-${k}` },
      onClick: () => askCoach(ctx, t(`ai.q.${k}`)) }, t(`ai.q.${k}`))));
  const offer = isReviewDay(now) && !reviewOfToday(reviews, now);
  const rows = h('div', { class: 'list' },
    openRow({ ic: 'dumbbell', title: t('ai.wo.title'), sub: t('ai.wo.sub'), fk: 'ai-maker', onClick: () => openWorkoutMaker(ctx, { onSettings }) }),
    openRow({ ic: 'calendar', title: t('ai.rev.title'), sub: reviews.length ? t('ai.rev.last', { week: weekText(reviews[0].day) }) : t('ai.rev.sub'),
      fk: 'ai-reviews', onClick: () => openReviews(ctx, { onSettings }) }),
    openRow({ ic: 'shield', title: t('ai.send.title'), sub: t('ai.send.sub'), fk: 'ai-sent', onClick: () => openSendSheet(ctx) }),
    openRow({ ic: 'key', title: t('ai.settings'), sub: info.model.name, fk: 'ai-settings', onClick: onSettings }));
  return [
    offer && h('div', { class: 'card ai-monday' }, h('span', { class: 'ai-mark' }, icon('calendar')),
      h('div', null, h('h2', null, t('ai.rev.offer')), h('p', null, t('ai.rev.offerSub'))),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-monday' }, onClick: () => openReviews(ctx, { start: true, onSettings }) }, t('ai.rev.make'))),
    !talk && h('p', { class: 'ai-hello' }, t('ai.hello')),
    !talk && quick,
    rows,
    h('div', { class: 'ai-log', role: 'log', 'aria-live': 'polite', 'aria-busy': String(run !== null), 'aria-label': t('ai.log') },
      chat.map(bubble), run && bubble({ who: 'me', text: run.question }),
      run && h('div', { class: 'ai-msg ai-msg--coach ai-msg--live', hidden: !run.text }, answer(run.text))),
    run && working(t('ai.busy'), () => run?.ctrl.abort()),
    broken && !run && failed(ctx, broken.err, { onSettings }),
    chat.length > 0 && !run && h('div', { class: 'ai-clear' }, h('span', null, t('ai.keep')),
      h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'ai-clear' }, onClick: () => clearChat(ctx) }, t('ai.clear'))),
    talk && !run && quick,
    state.composer,
  ];
}

export default trackerView({
  id: 'coach',
  group: null,
  title: () => t('today.feat.coach'),
  events: ['ai'],
  cls: 'ai-page fam-coach',
  draw(view) {
    if (!view.state.composer) composer(view);
    shown = view;
    return draw(view);
  },
  opened(view) {
    const { ctx } = view;
    if (broken && !view.state.input.value) setInput(view, broken.question);
    if (ctx.ai.info().adult === 'no') return;
    if (view.query.open === 'settings') settings(ctx);
    else if (ctx.ai.ready() && (run || ctx.ai.memory().chat.length)) toAnswer();
  },
  closed(view) {
    if (shown === view) shown = null;
    if (!run) broken = null;
  },
});
