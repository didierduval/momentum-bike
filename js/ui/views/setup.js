// The setup (4.9, ARCHITECTURE §10 D72, UX §7.81, docs/health/setup.md): the app's first start, and "Set up my goals" for
// who has it already. One question a screen, mostly taps; each can be skipped, Back goes back, the bar shows how far. At
// the end stands "Your plan" (js/ui/setup-plan.js), and one tap saves all of it. The answers wait in the kv record
// 'setup', on this device only: a first start goes on where it was left, one begun again for a day. Who uses Momentum
// already signs in or opens a backup on the first screen and answers nothing. The screens: js/ui/setup-steps.js; the
// rules: js/core/setup.js; what saving does: js/ui/setup-save.js. open(ctx) → Promise that settles once it has closed.

import { closeTopOverlay, h, icon, trapFocus } from '../dom.js';
import { t } from '../strings.js';
import { LANG } from '../../core/format.js';
import { dayKey } from '../../core/day.js';
import { SETUP_KV, SETUP_STEPS, answered, cleanAnswers, cleanDraft, inUse, makePlan, personFrom, resumeAnswers, startAnswers, stepsFor, targetOf,
  weekQuestion, weightRoom } from '../../core/setup.js';
import { writeRestoredWeights } from '../../data/weight-store.js';
import { SETUP_GUARD_KEY, createStepGuard } from '../back-guard.js';
import { uid } from '../controls.js';
import { info } from '../setup-parts.js';
import { planScreen } from '../setup-plan.js';
import { openAllSet, ringingNow, saveBasics, saveSetup } from '../setup-save.js';
import { STEP_SCREENS } from '../setup-steps.js';
import { suppName, suppOf, workoutName } from '../setup-words.js';
import { markWhatsNewSeen, writeUiMemory } from '../whats-new.js';
import { localeUnits, restoreLibrary, restoredSettings } from './settings.js';

const LEAVE_MS = 400;        // the exit animation's fallback
const SOON_MS = 260;         // a single choice is seen before the next question comes
const DRAFT_MS = 400;        // a burst of taps is written once
const SYNC_WAIT_MS = 15_000; // longer than this, the rider may go on without their data
const ROUTE_WAIT_MS = 1500;
const SENT_WAIT_MS = 1000;   // 4.17.1: the welcome waits no longer for the name of what a link holds

let current = null;

/**
 * Show the setup over everything. Called again while it is open it gives the same promise.
 * @param {object} ctx app context
 * @param {{ first?: boolean, sent?: Promise<{ name: string, by: string }>|null }} [o] first: before the app's first page;
 *   sent (4.17.1): a friend's link waits, and what it holds
 * @returns {Promise<'saved'|'later'|'closed'|'brought'>} brought: the rider's own data came from an account or a backup
 */
export function open(ctx, o = {}) {
  if (current) return current;
  current = load(ctx, o).then((data) => new Promise((resolve) => create(ctx, data, resolve))).finally(() => { current = null; });
  return current;
}

/** What the setup starts from: the draft, else what the app knows already. */
async function load(ctx, { first = false, sent = null } = {}) {
  const now = Date.now();
  const waits = sent && Promise.race([sent.catch(() => null), new Promise((r) => { setTimeout(r, SENT_WAIT_MS, null); })]);
  const [records, raw] = await Promise.all([Promise.resolve(ctx.db.rides.list()).catch(() => []), Promise.resolve(ctx.db.kv.get(SETUP_KV, null)).catch(() => null)]);
  const have = { settings: ctx.settings, library: ctx.library.get(), weights: ctx.weights.get(), supplements: ctx.health.supplements.entries() };
  const start = startAnswers({ ...have, records, now, suggest: suppOf });
  if (first && start.units === 'metric') start.units = localeUnits(globalThis.navigator?.language ?? null);
  const draft = cleanDraft(raw, now);
  const again = !first && inUse({ ...have, records });
  return { first, again, sent: sent && (await waits ?? { name: '', by: '' }), records, start, draft, answers: draft ? resumeAnswers(draft, { start, settings: ctx.settings }) : start };
}

function create(ctx, { first, again, sent, records, start, draft, answers }, resolve) {
  const st = { answers, waits: draft !== null, step: 'hello', from: null, now: Date.now(), person: null, plan: null, screen: null, closing: false, saving: false, soon: 0,
    view: { open: null } };   // waits: a draft that nobody has gone on with yet
  const titleId = uid('setup');
  const cleanups = [];

  // ---- what the screens see ----
  const env = () => ({ settings: ctx.settings, library: ctx.library.get(), weights: ctx.weights.get(), supplements: ctx.health.supplements.entries(), records, again,
    ringing: ringingNow(ctx), now: st.now, lang: LANG, planName: t('setup.wo.plan'), nameOf: workoutName, suppName });
  const s = {
    ctx, again, first, view: st.view,
    get a() { return st.answers; },
    get p() { return (st.person ??= personFrom(st.answers, env())); },
    get plan() { return (st.plan ??= makePlan(st.answers, env())); },
    get now() { return st.now; },
    put(patch) {
      st.answers = cleanAnswers({ ...st.answers, ...patch });
      st.person = null;
      st.plan = null;
      keepSoon();
      foot();
    },
    planWith: (patch) => makePlan({ ...st.answers, ...patch }, env()),
    weekQuestion: () => weekQuestion(st.answers, env()),
    next: (o) => next(o),
    nextSoon() {
      clearTimeout(st.soon);
      st.soon = setTimeout(() => next(), SOON_MS);
    },
    /** From "Your plan" to a question and back to it. */
    go(step) {
      st.from = 'plan';
      show(step);
    },
    redraw: () => show(st.step, { same: true }),
  };

  // ---- the draft, on this device ----
  let keepTimer = 0;
  let writing = Promise.resolve();
  const keep = () => {
    clearTimeout(keepTimer);
    keepTimer = 0;
    if (st.closing || st.step === 'hello') return writing;
    const record = { v: 1, at: Date.now(), again: !first && again, step: st.from ?? st.step, answers: st.answers };
    writing = writing.then(() => ctx.db.kv.set(SETUP_KV, record)).catch((err) => console.warn('[setup] answers not kept', err));
    return writing;
  };
  const keepSoon = () => {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keep, DRAFT_MS);
  };
  const onHide = () => { if (document.visibilityState === 'hidden' && keepTimer) keep(); };
  document.addEventListener('visibilitychange', onHide);
  cleanups.push(() => {
    clearTimeout(keepTimer);
    clearTimeout(st.soon);
    document.removeEventListener('visibilitychange', onHide);
  });

  // ---- chrome ----
  const back = h('button', { class: 'icon-btn setup__back', type: 'button', 'aria-label': t('common.back'), dataset: { fk: 'setup-back' }, onClick: () => prev() }, icon('arrow-left'));
  const fill = h('span', { class: 'setup__fill' });
  const bar = h('div', { class: 'setup__bar', role: 'progressbar', 'aria-label': t('setup.progress'), 'aria-valuemin': '0' }, fill);
  const shut = h('button', { class: 'icon-btn setup__close', type: 'button', 'aria-label': t('common.close'), dataset: { fk: 'setup-close' }, onClick: () => leaveEarly() }, icon('close'));
  const page = h('div', { class: 'setup__page' });
  const scroll = h('div', { class: 'setup__scroll' }, page);
  const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'setup-next' }, onClick: () => next() });
  const actions = h('div', { class: 'setup__foot' }, go);
  const root = h('div', { class: 'setup', id: 'setup', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId }, h('div', { class: 'setup__top' }, back, bar, shut), scroll, actions);
  root.addEventListener('keydown', (e) => {   // Enter in a field: the next empty field, else the next question
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement) || !page.contains(e.target)) return;
    e.preventDefault();
    const fields = [...page.querySelectorAll('input')].filter((x) => x.getClientRects().length > 0);
    const empty = fields.slice(fields.indexOf(e.target) + 1).find((x) => !x.value);
    if (empty) empty.focus();
    else {
      e.target.dispatchEvent(new Event('change', { bubbles: true }));
      next();
    }
  });

  // ---- steps ----
  const steps = () => stepsFor(s.p);
  const after = (step) => steps().find((x) => SETUP_STEPS.indexOf(x) > SETUP_STEPS.indexOf(step)) ?? 'plan';
  const before = (step) => steps().filter((x) => SETUP_STEPS.indexOf(x) < SETUP_STEPS.indexOf(step)).at(-1) ?? 'hello';

  /** The button under a screen: Skip until there is an answer, Next from then on. */
  function foot() {
    if (st.step === 'hello' || !st.screen) return;
    const { screen } = st;
    const said = st.step === 'plan' || (screen.filled ? screen.filled() : answered(st.step, st.answers));
    const key = st.step === 'plan' ? (again ? 'common.save' : 'setup.plan.start') : st.from ? 'setup.back.plan' : said ? 'setup.next' : 'onb.skip';
    go.className = `btn btn--xl ${said || st.from ? 'btn--primary' : 'setup__skip'}`;
    go.replaceChildren(...[st.step === 'plan' && icon('check'), t(key)].filter(Boolean));
  }

  function show(step, { same = false } = {}) {
    clearTimeout(st.soon);
    st.screen?.stop?.();
    const focus = same && page.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    if (!same) {
      st.now = Date.now();
      st.person = null;
      st.plan = null;
      st.view.open = null;
    }
    st.step = step;
    if (step === 'plan') st.from = null;
    st.screen = step === 'hello' ? hello() : step === 'plan' ? planScreen(s) : STEP_SCREENS[step](s);
    const { title, lead, body } = st.screen;
    page.replaceChildren(...[st.screen.top, h('h1', { class: 'setup__title', id: titleId, tabindex: '-1' }, title), lead && h('p', { class: 'setup__lead' }, lead), ...body].filter(Boolean));
    page.dataset.step = step;
    const all = steps();
    const n = all.indexOf(step);
    const total = all.length - 1;
    bar.hidden = step === 'hello';
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(n));
    bar.setAttribute('aria-valuetext', t('onb.stepOf', { n, total }));
    fill.style.width = `${Math.round((n / total) * 100)}%`;
    back.hidden = step === 'hello';
    shut.hidden = step === 'hello' && first;
    actions.replaceChildren(...(step === 'hello' ? st.screen.actions : [go]));
    foot();
    if (!same) {
      scroll.scrollTop = 0;
      keep();
    }
    const at = focus ? page.querySelector(`[data-fk="${CSS.escape(focus)}"]`) : page.querySelector('.setup__title');
    try { at?.focus({ preventScroll: true }); } catch { /* detached */ }
    const backs = all.indexOf(st.from ? 'plan' : step) + (st.from ? 1 : 0) + (first ? 0 : 1);   // a first start's first screen: Back leaves the app
    if (backs > 0) guard.hold(backs);
    else guard.release();
  }

  /** A goal weight is still to choose after the goals changed on the way from "Your plan". */
  const needsWeight = () => {
    const room = steps().includes('weight') ? weightRoom(s.p) : null;
    return room !== null && !room.why && targetOf(st.answers, s.p, env()) === null && st.answers.pick.weight !== true;
  };

  function next({ quiet = false } = {}) {
    if (st.closing || st.saving) return;
    if (st.step === 'plan') {
      save();
      return;
    }
    if (!quiet && st.screen?.leave && !st.screen.leave()) return;
    if (st.from) {
      const weight = ['goals', 'size', 'care'].includes(st.step) && needsWeight();
      if (!weight) st.from = null;
      show(weight ? 'weight' : 'plan');
    } else show(after(st.step));
  }

  function prev() {
    if (st.closing || st.saving) return;
    if (st.step === 'hello') {
      if (!first) finish('closed');
    } else if (st.from) show('plan');
    else show(before(st.step));
  }

  // ---- the first screen ----
  const button = (cls, fk, label, onClick, ic = null) => h('button', { class: `btn ${cls}`, type: 'button', dataset: { fk }, onClick }, ic && icon(ic), label);
  function hello() {
    const startNow = () => {
      ctx.feedback?.unlock?.();
      show(after('hello'));
    };
    if (!first) {
      const done = ctx.settings.health.setup.at !== null;
      return { title: t('setup.again'), lead: t(again ? 'setup.again.lead' : 'setup.hello.point.time'), body: [again && info(t('setup.hello.point.time'), { ic: 'clock' })], actions: [
        st.waits ? button('btn--primary btn--xl', 'setup-go-on', t('setup.hello.goOn'), () => show(steps().includes(draft.step) ? draft.step : 'born'))
          : button('btn--primary btn--xl', 'setup-start', t('setup.hello.start'), startNow),
        st.waits && button('btn--ghost', 'setup-afresh', t('setup.hello.afresh'), () => {
          Object.assign(st, { answers: start, waits: false });
          startNow();
        }),
        done && !st.waits && button('btn--ghost', 'setup-to-plan', t('setup.hello.toPlan'), () => show('plan')),
      ].filter(Boolean) };
    }
    // 4.17.1: the best sentence first; who comes with a friend's link reads of that, and sees it with one tap: the questions
    // wait on the second button, and on Today's card
    const here = ['shield', t('setup.hello.point.here')];
    const points = sent ? [['share', t(`setup.sent${sent.by ? '.by' : ''}${sent.name ? '.name' : ''}`, sent)], here]
      : [here, ['clock', t('setup.hello.point.time')], ['target', t('setup.hello.point.ready')]];
    return { top: h('img', { class: 'setup__icon', src: 'assets/icons/icon-192.png', alt: '', width: '88', height: '88' }), title: t('setup.hello.title'), lead: t('setup.hello.lead'),
      body: [h('ul', { class: 'setup-points' }, points.map(([ic, text]) => h('li', null, icon(ic), h('span', null, text))))],
      actions: sent ? [button('btn--primary btn--xl', 'setup-see', t('setup.sent.see'), () => leaveNow()), button('btn--ghost', 'setup-start', t('setup.again'), startNow),
        button('btn--text', 'setup-have', t('setup.hello.have'), bringBack)]
        : [button('btn--primary btn--xl', 'setup-start', t('setup.hello.start'), startNow), button('btn--ghost', 'setup-have', t('setup.hello.have'), bringBack),
          button('btn--text', 'setup-later', t('setup.hello.later'), () => {
            writeUiMemory({ setupLater: dayKey(Date.now()) });   // 4.17.1: asked just now; Today's card offers it from tomorrow on
            leaveNow();
          })] };
  }

  // ---- "I already use Momentum" ----
  const row = (ic, title, sub, fk, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick }, h('span', { class: 'list-row__ic', 'aria-hidden': 'true' }, icon(ic)),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), h('span', { class: 'list-row__sub' }, sub)), icon('chevron-right', 'list-row__chev'));
  const picker = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (file) openBackup(file);
  });
  root.append(picker);

  function bringBack() {
    const close = ctx.ui.sheet(h('div', { class: 'stack' }, h('p', { class: 'sheet__lead' }, t('setup.have.lead')), h('div', { class: 'list' },
      ctx.cloud?.ready === true && row('user', t('setup.have.signIn'), t('setup.have.signIn.sub'), 'have-sign-in', () => {
        close();
        signIn();
      }),
      row('upload', t('setup.have.file'), t('setup.have.file.sub'), 'have-file', () => {
        picker.click();   // inside the tap, or the browser opens no file list
        close();
      }))), { title: t('setup.have.title') });
  }

  /** The page while data is on its way, with a way on when it takes long. */
  function waiting(text, more = null) {
    page.replaceChildren(h('h1', { class: 'setup__title', id: titleId, tabindex: '-1' }, text), h('div', { class: 'ai-busy', role: 'status' }, h('span', { class: 'ai-busy__dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'ai-busy__text' }, more ?? t('setup.have.busy'))));
    actions.replaceChildren(...(more ? [button('btn--primary btn--xl', 'setup-here', t('setup.have.here'), () => show('born'))] : []));
  }

  async function signIn() {
    try {
      const { openSignInSheet } = await import('../account.js');
      await openSignInSheet(ctx, { native: ctx.native ?? null });
    } catch (err) {
      console.error('[setup] sign-in', err);
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
    }
    if (st.closing || !ctx.cloud?.auth?.user?.()) return;
    waiting(t('setup.have.getting'));
    const slow = setTimeout(() => { if (st.step === 'hello' && !st.closing) waiting(t('setup.have.getting'), t('setup.have.slow')); }, SYNC_WAIT_MS);
    await ctx.cloud.sync.now().catch(() => {});
    clearTimeout(slow);
    if (st.closing || st.step !== 'hello') return;   // the settings came (onSettings), or the rider went on
    if (ctx.cloud.sync.status().state === 'idle') {   // an account without a setup of its own: it is made here
      show('born');
      page.insertBefore(info(t('setup.have.empty'), { ic: 'cloud' }), page.children[2] ?? null);
    } else waiting(t('setup.have.getting'), t('setup.have.slow'));
  }

  async function openBackup(file) {
    let text = '';
    try {
      text = await file.text();
      ctx.db.parseBackup(text);
    } catch {
      ctx.ui.toast(t('restore.bad'), { kind: 'error' });
      return;
    }
    waiting(t('setup.have.getting'));
    st.saving = true;
    try {
      const res = await ctx.db.importBackup(text, { mode: 'merge' });
      await restoreLibrary(ctx, res, 'merge');
      await writeRestoredWeights(ctx.weights, res.weights, 'merge');
      await ctx.health.restore(res.health, 'merge');
      const settings = restoredSettings(ctx.settings, res.settings, res.exportedAt);
      if (settings) await ctx.saveSettings(settings);
      ctx.events.emit('ride-updated', { ids: null, reason: 'restore' });
      st.saving = false;
      if (settings) brought();
      else {   // rides of an older app, without its settings: the questions still come
        ctx.ui.toast(t('setup.have.done'), { icon: 'check' });
        show('born');
      }
    } catch (err) {
      console.error('[setup] restore', err);
      st.saving = false;
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      show('hello');
    }
  }

  const brought = () => {
    ctx.db.kv.delete(SETUP_KV).catch(() => {});
    ctx.ui.toast(t('setup.have.done'), { icon: 'check' });
    finish('brought', { today: true });
  };
  // the account's own settings came in, also late, while the rider was answering already
  cleanups.push(ctx.events.on('settings', () => { if (first && !st.saving && !st.closing && ctx.settings.onboarded) brought(); }));

  // ---- leaving ----
  function leaveEarly() {
    if (st.closing || st.saving) return;
    if (!first) {
      keep().then(() => finish('closed'));
      return;
    }
    const choice = (ic, title, sub, fk, run) => row(ic, title, sub, fk, () => {
      close();
      run();
    });
    const close = ctx.ui.sheet(h('div', { class: 'list' },
      st.step !== 'plan' && choice('sparkle', t('setup.leave.plan'), t('setup.leave.plan.sub'), 'leave-plan', () => show('plan')),
      choice('clock', t('setup.leave.later'), t('setup.leave.later.sub'), 'leave-later', () => leaveNow())), { title: t('setup.leave.title') });
  }

  async function leaveNow() {
    if (st.saving) return;
    st.saving = true;
    try {
      await keep();
      await saveBasics(ctx, st.answers, { now: Date.now() });
      finish('later', { today: true });
    } catch (err) {
      console.error('[setup] not saved', err);
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
    } finally {
      st.saving = false;
    }
  }

  async function save() {
    if (st.saving) return;
    st.saving = true;
    go.classList.add('is-busy');
    clearTimeout(keepTimer);
    keepTimer = 0;
    await writing;
    const done = await saveSetup(ctx, s.plan, { now: Date.now() }).catch((err) => {
      console.error('[setup] not saved', err);
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      return null;
    });
    go.classList.remove('is-busy');
    if (done) await finish('saved', { today: true, then: () => openAllSet(ctx, done, { again }) });
    else st.plan = null;
    st.saving = false;
  }

  // ---- open and close ----
  for (const id of ['view', 'tabs']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const was = el.inert;
    el.inert = true;
    cleanups.push(() => { el.inert = was; });
  }
  const guard = createStepGuard({ onBack: () => { if (!closeTopOverlay()) prev(); } });
  cleanups.push(() => guard.release());
  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  cleanups.push(trapFocus(root));

  /** @param {string} reason @param {{ today?: boolean, then?: (() => Promise<void>)|null }} [o] then: a last sheet, before the app goes on */
  async function finish(reason, { today = false, then = null } = {}) {
    if (st.closing) return;
    st.closing = true;
    st.screen?.stop?.();
    for (const fn of cleanups.splice(0).reverse()) {
      try { fn(); } catch (err) { console.error('[setup] cleanup', err); }
    }
    leave(root);
    if (today) await toToday(ctx);
    await then?.();
    resolve(reason);
  }

  if (first) markWhatsNewSeen();   // everything is new to them: no "what is new" on their first day
  if (first && draft && draft.step !== 'hello') show(steps().includes(draft.step) ? draft.step : 'plan');
  else show('hello');
}

/** Today behind it, so that a sheet that follows opens on the right page. */
async function toToday(ctx) {
  if (ctx.router?.current?.route !== 'today') ctx.router?.go?.('#/today');
  const until = Date.now() + ROUTE_WAIT_MS;
  do await new Promise((r) => { setTimeout(r, 50); });   // also for the guard's own step back
  while ((ctx.router?.current?.route !== 'today' || history.state?.[SETUP_GUARD_KEY]) && Date.now() < until);
}

function leave(el) {
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    el.remove();
  };
  el.removeAttribute('id');
  el.classList.add('is-closing');
  el.addEventListener('animationend', (e) => { if (e.target === el) remove(); });
  setTimeout(remove, LEAVE_MS);
}
