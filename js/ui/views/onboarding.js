// Onboarding overlay (UX_SPEC §5.9; first launch, not a route): Welcome → A little about you → Your weekly goal,
// with progress dots, Skip on steps 2–3, a focus trap, the page behind made inert, and Back = previous step (one
// history entry while past step 1). Saves through ctx.saveSettings and sets onboarded / profileSkipped. 4.0.1 (D63): the
// app is for the whole day, so the first start asks nothing about a bike any more — no demo ride, no Connect bike, no
// "I don't have an exercise bike" and no FTP (Settings › Bike rides has it; unset, the D1 provisional FTP applies). It
// ends on Today. Exits: Done, Skip. open(ctx) → Promise<void> that settles once the overlay has closed.

import { h, icon, trapFocus } from '../dom.js';
import { t } from '../strings.js';
import { isNum } from '../../core/format.js';
import { LIMITS, ageFromBirthYear, effectiveMaxHr, mergeSettings } from '../../core/settings.js';
import {
  localeUnits, weightView, weightFromView, convertAutoLapKm, parseNumberText,
  numStepper, segControl, numberField, fieldError, uid,
} from './settings.js';

/** Weekly-goal chips of step 3 (UX §5.9); anything else is "Custom". */
export const WEEKLY_CHOICES = Object.freeze([60, 90, 150, 200]);
const STEPS = 3;
const POP_WAIT_MS = 600;           // history.back() of our own entry: wait this long for its popstate
const LEAVE_MS = 400;              // exit animation fallback

// ---- pure helpers (unit-tested) --------------------------------------------------------------------------------

/**
 * The form's starting values: the current settings, with the units preset from the device locale on a first
 * launch (UX §5.9).
 * @param {object} settings
 * @param {string|null} [lang] navigator.language
 * @param {number} [nowYear]
 * @returns {{ units: 'metric'|'imperial', weightKg: number, age: number|null, knowMaxHr: boolean,
 *   maxHr: number|null, weeklyMinutes: number }}
 */
export function initialForm(settings, lang = null, nowYear = new Date().getFullYear()) {
  const s = mergeSettings(settings, { nowYear });
  const p = s.profile;
  return {
    units: !s.onboarded && s.units === 'metric' ? localeUnits(lang) : s.units,
    weightKg: p.weightKg,
    age: ageFromBirthYear(p.birthYear, nowYear),
    knowMaxHr: p.maxHr !== null,
    maxHr: p.maxHr,
    weeklyMinutes: s.goals.weeklyMinutes,
  };
}

/**
 * Settings patch of step 2, clamped to the hard ranges of CONTRACT_CHANGES §1.2 (UX §5.9: out-of-range values are
 * clamped on save). The FTP is not asked here (4.0.1) and keeps the value it has.
 * @param {ReturnType<typeof initialForm>} form
 * @param {{ nowYear?: number, autoLapKm?: number }} [opts] autoLapKm: current ride.autoLapKm
 * @returns {object}
 */
export function profilePatch(form, { nowYear = new Date().getFullYear(), autoLapKm = 0 } = {}) {
  const units = form?.units === 'imperial' ? 'imperial' : 'metric';
  const age = isNum(form?.age) ? clamp(Math.round(form.age), LIMITS.age.min, LIMITS.age.max) : null;
  const maxHr = form?.knowMaxHr && isNum(form.maxHr) ? clamp(Math.round(form.maxHr), LIMITS.maxHr.min, LIMITS.maxHr.max) : null;
  const weightKg = isNum(form?.weightKg) ? clamp(form.weightKg, LIMITS.weightKg.min, LIMITS.weightKg.max) : 75;
  return {
    units,
    ride: { autoLapKm: convertAutoLapKm(autoLapKm, units) },
    profile: { weightKg, birthYear: age === null ? null : nowYear - age, maxHr },
  };
}

/**
 * Patch written when onboarding closes. profileSkipped is true unless step 2 was completed (UX §5.9: Skip keeps the
 * defaults; the first summary then shows the profile nudge).
 * @param {{ profileDone: boolean, weeklyMinutes?: number|null }} s weeklyMinutes: the chosen goal (Done on step 3), or
 *   null to keep the current one (Skip)
 * @returns {object}
 */
export function finishPatch({ profileDone, weeklyMinutes = null }) {
  const patch = { onboarded: true, profileSkipped: !profileDone };
  if (isNum(weeklyMinutes)) patch.goals = { weeklyMinutes };
  return patch;
}

/**
 * Which step-3 chip is selected for a weekly goal: one of WEEKLY_CHOICES, else 'custom'.
 * @param {number} minutes
 * @returns {number|'custom'}
 */
export function weeklyChoice(minutes) {
  return WEEKLY_CHOICES.includes(minutes) ? minutes : 'custom';
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

// ---- the overlay ------------------------------------------------------------------------------------------------

let current = null;

/**
 * Show the first-launch onboarding overlay (UX §5.9) above everything. Calling it again while it is open returns
 * the same promise.
 * @param {object} ctx app context
 * @returns {Promise<void>} settles after the overlay closed (settings saved, history entry removed)
 */
export function open(ctx) {
  if (current) return current;
  current = new Promise((resolve) => createOnboarding(ctx, resolve)).finally(() => { current = null; });
  return current;
}

function createOnboarding(ctx, resolve) {
  const nowYear = new Date().getFullYear();
  const form = initialForm(ctx.settings, globalThis.navigator?.language ?? null, nowYear);
  const token = `onb-${Date.now().toString(36)}`;
  const st = { step: 1, profileDone: false, closing: false, guard: false, ignorePops: 0, popWaiter: null };
  const cleanups = [];
  const titleId = uid('onb-title');

  const save = (patch) => Promise.resolve()
    .then(() => ctx.saveSettings(patch))
    .catch((err) => {
      console.error('[onboarding] save failed', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return null;
    });

  // ---- chrome ----
  const dotsLabel = h('span', { class: 'u-sr' });
  const dotEls = Array.from({ length: STEPS }, () => h('span', { class: 'onb__dot', 'aria-hidden': 'true' }));
  const dots = h('p', { class: 'onb__dots' }, dotsLabel, dotEls);
  const skip = h('button', { class: 'btn btn--text onb__skip', type: 'button' }, t('onb.skip'));
  skip.addEventListener('click', () => finish({}));
  const stepEl = h('div', { class: 'onb__step' });
  const actionsEl = h('div', { class: 'onb__actions' });
  const root = h('div', { class: 'onb', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'onb__top' }, dots, skip), stepEl, actionsEl);

  const button = (cls, label, onClick, ic) => {
    const b = h('button', { class: cls, type: 'button' }, ic ? icon(ic) : null, label);
    b.addEventListener('click', onClick);
    return b;
  };
  const title = (key) => h('h1', { class: 'onb__title', id: titleId, tabindex: '-1' }, t(key));

  // ---- steps ----
  let teardownStep = () => {};
  const renderStep = (n) => {
    teardownStep();
    teardownStep = () => {};
    st.step = n;
    dotEls.forEach((d, i) => {
      d.classList.toggle('is-current', i === n - 1);
    });
    dotsLabel.textContent = t('onb.stepOf', { n, total: STEPS });
    skip.hidden = n === 1;
    const built = n === 1 ? stepWelcome() : n === 2 ? stepAboutYou() : stepGoal();
    stepEl.replaceChildren(...built.content);
    actionsEl.replaceChildren(...built.actions);
    teardownStep = built.teardown ?? (() => {});
    stepEl.scrollTop = 0;
    const heading = stepEl.querySelector('.onb__title');
    try { heading?.focus({ preventScroll: true }); } catch { /* detached */ }
    syncGuard();
  };

  function stepWelcome() {
    const points = [['activity', 'onb.1.point1'], ['apple', 'onb.1.point2'], ['shield', 'onb.1.point3']];
    return {
      content: [
        h('img', { class: 'onb__icon', src: 'assets/icons/icon-192.png', alt: '', width: '96', height: '96' }),
        title('app.name'),
        h('p', { class: 'onb__lead' }, t('onb.1.lead')),
        h('ul', { class: 'onb__points' }, points.map(([ic, key]) => h('li', { class: 'onb__point' }, icon(ic),
          h('span', null, t(key))))),
      ],
      actions: [
        button('btn btn--primary btn--xl', t('onb.1.start'), () => {
          ctx.feedback?.unlock?.();
          renderStep(2);
        }),
      ],
    };
  }

  function stepAboutYou() {
    // Units
    const unitsLabel = uid('onb-units');
    const units = segControl({ labelledBy: unitsLabel, value: form.units,
      options: [{ value: 'metric', label: t('set.units.metric') }, { value: 'imperial', label: t('set.units.imperial') }],
      onPick: (u) => {
        form.units = u;
        const v = weightView(form.weightKg, u);
        weight.setLimits({ min: v.min, max: v.max, step: v.step, decimals: v.decimals });
        weight.setUnit(v.unit);
        weight.set(v.value);
      } });
    // Weight
    const weightLabel = uid('onb-weight');
    const wv = weightView(form.weightKg, form.units);
    const weightErr = fieldError();
    const weight = numStepper({ ...wv, labelledBy: weightLabel,
      onChange: (v) => { form.weightKg = weightFromView(v, form.units); },
      onMessage: (key) => weightErr.show(key) });
    // Age (optional) + "Estimated max heart rate: … · I know mine"
    const ageId = uid('onb-age');
    const ageErr = fieldError(`${ageId}-err`);
    const ageInput = h('input', { class: 'input', id: ageId, type: 'text', inputmode: 'numeric', autocomplete: 'off',
      enterkeyhint: 'next', placeholder: t('onb.2.agePh'), value: isNum(form.age) ? String(form.age) : '',
      'aria-describedby': `${ageId}-err ${ageId}-hint` });
    const estText = h('span', null, '');
    const knowLink = h('button', { class: 'link', type: 'button' }, t('onb.2.maxhrKnow'));
    const hint = h('p', { class: 'field__hint', id: `${ageId}-hint` }, estText, ' ', knowLink);
    const maxField = numberField({ label: t('onb.2.maxhr'), value: form.maxHr, limits: LIMITS.maxHr,
      placeholder: '182', onValid: (v) => { form.maxHr = v; } });
    const syncAge = (commit) => {
      const res = parseNumberText(ageInput.value, LIMITS.age);
      ageErr.show(res.message);
      ageInput.setAttribute('aria-invalid', String(!!res.message));
      if (commit && res.message && res.value !== null) ageInput.value = String(res.value);
      form.age = res.value;
      const est = res.value === null ? null : effectiveMaxHr({ birthYear: nowYear - res.value }, nowYear);
      hint.hidden = est === null;
      estText.textContent = est === null ? '' : t('onb.2.maxhrEst', { n: est });
      maxField.el.hidden = !form.knowMaxHr;
    };
    ageInput.addEventListener('input', () => syncAge(false));
    ageInput.addEventListener('change', () => syncAge(true));
    knowLink.addEventListener('click', () => {
      form.knowMaxHr = true;
      syncAge(false);
      if (!isNum(form.maxHr)) {
        const est = isNum(form.age) ? effectiveMaxHr({ birthYear: nowYear - form.age }, nowYear) : null;
        if (isNum(est)) {
          maxField.set(est);
          form.maxHr = est;
        }
      }
      maxField.focus();
    });
    syncAge(false);
    const next = button('btn btn--primary btn--xl', t('onb.2.continue'), async () => {
      if (next.classList.contains('is-busy')) return;
      weight.commit();
      syncAge(true);
      if (form.knowMaxHr) maxField.commit();
      next.classList.add('is-busy');
      const ok = await save(profilePatch(form, { nowYear, autoLapKm: ctx.settings?.ride?.autoLapKm }));
      next.classList.remove('is-busy');
      if (st.closing) return;
      if (ok !== null) st.profileDone = true;
      renderStep(3);
    });
    return {
      content: [
        title('onb.2.title'),
        h('p', { class: 'onb__lead' }, t('onb.2.lead')),
        h('div', { class: 'field' }, h('span', { class: 'field__label', id: unitsLabel }, t('onb.2.units')), units.el),
        h('div', { class: 'field' }, h('span', { class: 'field__label', id: weightLabel }, t('onb.2.weight')),
          weight.el, weightErr.el),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: ageId }, t('onb.2.age')),
          ageInput, ageErr.el, hint),
        maxField.el,
      ],
      actions: [next],
      teardown: () => weight.destroy(),
    };
  }

  function stepGoal() {
    let choice = weeklyChoice(form.weeklyMinutes);
    const customLabel = uid('onb-custom');
    const custom = numStepper({ ...LIMITS.weeklyMinutes, snap: true, unit: t('unit.min'), labelledBy: customLabel,
      value: form.weeklyMinutes, onChange: (v) => { form.weeklyMinutes = v; } });
    const customField = h('div', { class: 'field' },
      h('span', { class: 'field__label', id: customLabel }, t('onb.3.custom')), custom.el);
    const chips = [...WEEKLY_CHOICES, 'custom'].map((value) => {
      const chip = h('button', { class: 'chip', type: 'button', aria: { pressed: String(value === choice) } },
        value === 'custom' ? t('onb.3.custom') : t('goal.chip.time', { n: value }));
      chip.addEventListener('click', () => {
        choice = value;
        for (const c of chips) c.setAttribute('aria-pressed', String(c === chip));
        if (value === 'custom') {
          custom.set(form.weeklyMinutes);
          customField.hidden = false;
          custom.valueEl.focus();
        } else {
          form.weeklyMinutes = value;
          customField.hidden = true;
        }
      });
      return chip;
    });
    customField.hidden = choice !== 'custom';
    const content = [
      title('onb.3.title'),
      h('p', { class: 'onb__lead' }, t('onb.3.lead')),
      // the five goals wrap onto two lines instead of scrolling: "Custom" must never hide past the edge (ux-13)
      h('div', { class: 'chips chips--wrap', role: 'group', 'aria-label': t('onb.3.lead') }, chips),
      customField,
      h('p', { class: 'field__hint' }, t('onb.3.who')),
    ];
    const inst = ctx.install;
    if (inst?.canPrompt && !inst.installed && typeof inst.prompt === 'function') {
      const card = h('section', { class: 'card install' }, h('span', { class: 'install__ic' }, icon('install')),
        h('p', { class: 'install__text' }, t('onb.3.install')));
      card.append(button('btn btn--sm', t('onb.3.installBtn'), async () => {
        try { await inst.prompt(); } catch (err) { console.error('[onboarding] install prompt', err); }
        if (!inst.canPrompt || inst.installed) card.remove();
      }));
      content.push(card);
    }
    const actions = [button('btn btn--primary btn--xl', t('onb.3.done'), () => {
      ctx.feedback?.unlock?.();
      finish({ weekly: true, route: '#/today' });
    })];
    return { content, actions, teardown: () => custom.destroy() };
  }

  // ---- Back: one history entry while past step 1; Back returns a step ----
  function syncGuard() {
    if (st.closing || st.step <= 1 || st.guard) return;
    try {
      history.pushState({ momentumOnb: token }, '');
      st.guard = true;
    } catch (err) {
      console.error('[onboarding] history', err);
    }
  }
  const onPop = (e) => {
    if (st.ignorePops > 0) {
      st.ignorePops -= 1;
      st.popWaiter?.();
      return;
    }
    if (st.closing || !st.guard || e.state?.momentumOnb === token) return;
    st.guard = false;
    if (st.step > 1) {
      ctx.feedback?.unlock?.();
      renderStep(st.step - 1);
    }
  };
  globalThis.addEventListener('popstate', onPop);

  const dropGuard = () => new Promise((done) => {
    if (!st.guard || history.state?.momentumOnb !== token) {
      st.guard = false;
      done();
      return;
    }
    st.guard = false;
    st.ignorePops += 1;
    const timer = setTimeout(() => {
      st.popWaiter = null;
      st.ignorePops = Math.max(0, st.ignorePops - 1);
      done();
    }, POP_WAIT_MS);
    st.popWaiter = () => {
      clearTimeout(timer);
      st.popWaiter = null;
      done();
    };
    history.back();
  });

  // ---- open / close ----
  const inertBefore = new Map();
  for (const id of ['view', 'tabs']) {
    const el = document.getElementById(id);
    if (!el) continue;
    inertBefore.set(el, el.inert);
    el.inert = true;
  }
  cleanups.push(() => { for (const [el, was] of inertBefore) el.inert = was; });
  try { ctx.recorder?.suppressAutoStart?.('onboarding', true); } catch { /* recorder optional */ }
  cleanups.push(() => {
    try { ctx.recorder?.suppressAutoStart?.('onboarding', false); } catch { /* recorder optional */ }
  });

  (document.getElementById('overlay-root') ?? document.body).appendChild(root);
  const releaseFocus = trapFocus(root);
  cleanups.push(releaseFocus);
  renderStep(1);

  async function finish({ weekly = false, route = null }) {
    if (st.closing) return;
    st.closing = true;
    const saved = save(finishPatch({ profileDone: st.profileDone, weeklyMinutes: weekly ? form.weeklyMinutes : null }));
    teardownStep();
    for (const fn of cleanups.splice(0).reverse()) {
      try { fn(); } catch (err) { console.error('[onboarding] cleanup', err); }
    }
    leave(root);
    await dropGuard();
    globalThis.removeEventListener('popstate', onPop);
    await saved;
    if (route && ctx.router?.current?.route !== route.replace(/^#\//, '')) ctx.router?.go?.(route);
    resolve();
  }
}

function leave(el) {
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    el.remove();
  };
  el.classList.add('is-closing');
  el.addEventListener('animationend', (e) => { if (e.target === el) remove(); });
  setTimeout(remove, LEAVE_MS);
}
