// Settings › Account (3.10, ARCHITECTURE §12, UX §7.67): the sign-in sheet — Google, then a code by email — and the
// texts of the page's rows. Google comes two ways: in Chrome, Google's own button (js/cloud/google.js); in the Android
// app, Android's sign-in sheet through the bridge op auth.google (Google refuses its page inside an app's web view;
// an app from before 3.10 has no 'auth' feature and offers the email code only). Either way the ID token goes to
// js/cloud/auth.js. ctx.cloud: { auth, sync, consent, config } (js/app.js).
// 4.14 (D78, UX §7.86): no way in without the tick of consent — "I agree that my health data is kept on the server." and
// a link to the privacy page —; the consent sheet asks who was signed in before (once) or turns sync on again, and the
// confirm takes consent back (js/cloud/consent.js).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { uid } from './controls.js';
import { DATE_LOCALE, LANG, fmtDate, fmtDayLabel } from '../core/format.js';
import { makeNonce, normalCode, normalEmail } from '../cloud/auth.js';

/** The message of a failed sign-in step (null: say nothing, the person closed it). @param {unknown} err */
export function signInErrorText(err) {
  switch (err?.code) {
    case 'cancelled': return null;
    case 'offline': return t('acc.err.offline');
    case 'rate': return t('acc.err.rate');
    case 'unavailable': return t('acc.err.unavailable');
    case 'config': return t('acc.err.config');
    case 'no-account': return t('acc.err.noGoogle');
    case 'rejected': return /otp|token|code/i.test(String(err?.detail ?? '')) ? t('acc.err.code') : t('acc.err.failed');
    default: return t('acc.err.failed');
  }
}

/**
 * The Sync row's value: what sync is doing, or when it last finished. @param {{ state: string, lastAt: number|null,
 * error?: string|null }|null} st @param {number} [now] @returns {string}
 */
export function syncStatusText(st, now = Date.now()) {
  if (!st || st.state === 'off') return '';
  if (st.consent === 'ask') return t('acc.row.ask');   // 4.14 (D78): nothing syncs without the account's consent
  if (st.consent === 'withdrawn') return t('acc.row.off');
  if (st.state === 'syncing') return t('acc.sync.busy');
  if (st.state === 'offline') return t('acc.sync.offline');
  if (st.state === 'error' && st.error === 'other-account') return t('acc.sync.otherAccount');
  if (st.state === 'error') return t(st.error === 'unavailable' ? 'acc.sync.asleep' : 'acc.sync.error');
  const note = (key, n) => (Number.isInteger(n) && n > 0 ? ` · ${t(key, { n })}` : '');
  const held = note('acc.sync.held', st.held) + note('acc.sync.refused', st.refused);   // 4.17.1 what the server refused, too
  if (!Number.isFinite(st.lastAt)) return t('acc.sync.never') + held;
  const day = new Date(st.lastAt).toDateString() === new Date(now).toDateString();
  const when = day ? new Intl.DateTimeFormat(DATE_LOCALE, { hour: '2-digit', minute: '2-digit' }).format(st.lastAt)
    : fmtDayLabel(st.lastAt, now);
  return t(day ? 'acc.sync.atTime' : 'acc.sync.atDay', { when }) + held;
}

// ---- 4.14 (D78, UX §7.86): consent for health data on the server --------------------------------------------------

/**
 * The website's privacy page in the app's language, next to the app at its part on sync (…/site/privacy.html#sync, …/site/fr/privacy.html#sync).
 * @param {string} [lang] @param {string} [base] the page's address
 */
export function privacyUrl(lang = LANG, base = globalThis.document?.baseURI || globalThis.location?.href
  || 'https://didierduval.github.io/momentum-bike/') {
  const path = lang === 'fr' || lang === 'de' ? `site/${lang}/privacy.html#sync` : 'site/privacy.html#sync';
  try {
    return new URL(path, base).href;
  } catch {
    return path;
  }
}

/**
 * The tick of consent: a box, its one line and the privacy page. In the Android app the page opens in the browser
 * (app.open): a page of this site would load in the app's own place. ask(): "Tick the box first." right under the line,
 * and the focus on the box.
 * @param {{ native?: object|null, onChange?: (on: boolean) => void }} [opts]
 * @returns {{ el: HTMLElement, on: () => boolean, focus: () => void, ask: () => false }}
 */
export function consentTick({ native = null, onChange = () => {} } = {}) {
  const id = uid('acc');
  const url = privacyUrl();
  const box = h('input', { class: 'acc-consent__box', type: 'checkbox', id, dataset: { fk: 'consent-tick' } });
  const link = h('a', { class: 'acc-consent__link', href: url, target: '_blank', rel: 'noopener' }, t('acc.consent.link'));
  link.addEventListener('click', (e) => {
    if (!native) return;   // Chrome: a new tab
    e.preventDefault();
    native.call('app.open', { url }).catch(() => {});
  });
  const hint = h('p', { class: 'field__error acc-consent__hint', role: 'alert', hidden: true });
  box.addEventListener('change', () => {
    if (box.checked) {
      hint.hidden = true;
      hint.textContent = '';
    }
    onChange(box.checked === true);
  });
  return {
    el: h('div', { class: 'acc-consent' }, box, h('div', { class: 'acc-consent__body' },
      h('p', { class: 'acc-consent__text' }, h('label', { for: id }, t('acc.consent.tick')), ' ', link), hint)),
    on: () => box.checked === true,
    focus: () => box.focus(),
    ask() {
      hint.textContent = t('acc.consent.first');
      hint.hidden = false;
      box.focus();
      return false;
    },
  };
}

/**
 * The Settings › Account row's line for the account's consent: given (since its day), taken back, to answer, or
 * nothing while this device has not heard from the account yet. @param {string} state @param {object|null} rec
 */
export function consentRowText(state, rec) {
  if (state === 'given') {
    const at = Date.parse(rec?.given ?? '');
    return Number.isFinite(at) ? t('acc.consent.row.on', { day: fmtDate(at, 'medium') }) : '';
  }
  if (state === 'withdrawn') return t('acc.consent.row.off');
  return state === 'ask' ? t('acc.consent.row.ask') : '';
}

/** The confirm before consent is taken back (Settings › Account, the consent sheet's No). @returns {Promise<boolean>} */
export function confirmStop(ctx) {
  return ctx.ui.confirm({ title: t('acc.consent.off.title'), body: t('acc.consent.off.body'),
    okText: t('acc.consent.off.ok'), danger: true });
}

/** Take consent back: sync stops here at once, the account's copy goes with the next round (js/cloud/sync.js). */
export async function stopSync(ctx) {
  await ctx.cloud?.consent?.withdraw();
  ctx.cloud?.sync?.now?.().catch(() => {});
  ctx.ui.toast(t('acc.consent.offDone'));
}

/**
 * The consent sheet. `ask`: once, for who was signed in before 4.14 — why it asks, the tick, Keep syncing and No (the
 * confirm, then sync stops); else (Settings › Account) the tick and Turn on sync. Resolves true (given), false (taken
 * back) or null (closed without an answer).
 * @param {object} ctx @param {{ native?: object|null, ask?: boolean, openSheet?: Function }} [opts]
 * @returns {Promise<boolean|null>}
 */
export async function openConsentSheet(ctx, { native = null, ask = false, openSheet = (c, o) => ctx.ui.sheet(c, o) } = {}) {
  const { consent, sync, auth } = ctx.cloud ?? {};
  if (!consent || !auth?.user?.()) return null;
  let close = () => {};
  let answer = null;
  const okBtn = h('button', { class: 'btn btn--primary btn--block', type: 'button', 'aria-disabled': 'true',
    dataset: { fk: 'consent-yes' } }, t(ask ? 'acc.consent.keep' : 'acc.consent.on'));
  const tick = consentTick({ native, onChange: (on) => okBtn.setAttribute('aria-disabled', String(!on)) });
  const ticked = () => tick.on() || tick.ask();
  const go = h('div', { class: 'acc-go' }, okBtn);   // dimmed, the button takes no pointer: its tap lands here
  go.addEventListener('click', (e) => { if (e.target === go) ticked(); });
  okBtn.addEventListener('click', () => {
    if (!ticked()) return;
    answer = true;
    consent.give();
    sync?.now?.().catch(() => {});
    close();
  });
  const noBtn = ask ? h('button', { class: 'btn btn--text btn--block', type: 'button', dataset: { fk: 'consent-no' } },
    t('acc.consent.no')) : null;
  noBtn?.addEventListener('click', async () => {
    if (!(await confirmStop(ctx))) return;
    answer = false;
    await stopSync(ctx);
    close();
  });
  const content = h('div', { class: 'acc-sheet' }, ask ? h('p', { class: 'acc-lead' }, t('acc.consent.lead')) : null,
    tick.el, go, noBtn);
  await new Promise((resolve) => {
    close = openSheet(content, { title: t('acc.consent.title'), onClose: () => resolve() }) ?? (() => {});
  });
  return answer;
}

/** Whether this page runs inside the Android app with native Google sign-in (an app from 3.10 on). */
async function nativeGoogle(native) {
  if (!native) return false;
  try {
    const info = await native.ready;
    return Array.isArray(info?.features) && info.features.includes('auth');
  } catch {
    return false;
  }
}

/** The DOMException names of the app's auth.google failures, as sign-in error codes. */
function nativeErrorCode(err) {
  switch (err?.name) {
    case 'AbortError': return 'cancelled';
    case 'NotFoundError': return 'no-account';
    case 'NetworkError': return 'offline';
    default: return 'failed';
  }
}

/**
 * Open the sign-in sheet. Resolves once it closes; signing in closes it (and toasts who signed in).
 * @param {object} ctx the app context (ctx.cloud, ctx.ui, ctx.settings)
 * @param {{ native?: object|null, openSheet?: Function }} [opts] native: the app's bridge (null in Chrome)
 */
export async function openSignInSheet(ctx, { native = null, openSheet = (c, o) => ctx.ui.sheet(c, o) } = {}) {
  const { auth, config } = ctx.cloud ?? {};
  if (!auth) return;
  let close = () => {};
  let done = false;
  const errEl = h('p', { class: 'field__error', role: 'alert', hidden: true });
  const say = (text) => {
    errEl.textContent = text ?? '';
    errEl.hidden = !text;
  };
  const finish = (user) => {
    done = true;
    ctx.cloud?.consent?.give(user?.id);   // 4.14 (D78): the tick, kept with the account by the first sync round
    close();
    ctx.ui.toast(t('acc.welcome', { email: user?.email || t('acc.you') }), { icon: 'check' });
  };
  const fail = (err) => {
    if (done) return;
    if (err?.code !== 'cancelled') console.warn('[account] sign-in', err);
    say(signInErrorText(err));
  };

  // ---- 4.14 (D78): the tick of consent; every way in below stays off until it is set ----
  const gated = [];   // the ways in: dimmed and inert (Google's own button) or aria-disabled (ours)
  const tick = consentTick({ native, onChange: (on) => {
    say(null);
    for (const el of gated) {
      el.classList.toggle('is-off', !on);
      if (el.tagName === 'BUTTON') el.setAttribute('aria-disabled', String(!on));
      else el.inert = !on;
    }
  } });
  /** False, and why (right under the tick), while the box is not ticked. */
  const ticked = () => {
    if (tick.on()) return true;
    say(null);
    return tick.ask();
  };
  const gate = (el) => {
    gated.push(el);
    el.classList.add('is-off');
    if (el.tagName === 'BUTTON') el.setAttribute('aria-disabled', 'true');
    else el.inert = true;
    return el;
  };

  // ---- Google ----
  const googleBox = h('div', { class: 'acc-google' });
  const dark = (document.documentElement?.dataset?.theme ?? 'dark') !== 'light';
  if (await nativeGoogle(native)) {
    const btn = gate(h('button', { class: 'btn btn--block acc-google__btn', type: 'button', dataset: { fk: 'acc-google' } },
      icon('user'), t('acc.google')));
    btn.addEventListener('click', async () => {
      if (btn.classList.contains('is-busy') || !ticked()) return;
      say(null);
      btn.classList.add('is-busy');
      try {
        const nonce = await makeNonce();
        const res = await native.call('auth.google', { clientId: config.googleClientId, nonce: nonce.hashed });
        finish(await auth.signInWithIdToken(res?.idToken, nonce.raw));
      } catch (err) {
        // the bridge rejects with a DOMException (its numeric `code` is not ours); auth.js's errors carry a string one
        fail(typeof err?.code === 'string' ? err : { code: nativeErrorCode(err), detail: err?.message });
      } finally {
        btn.classList.remove('is-busy');
      }
    });
    googleBox.append(btn);
  } else if (native) {
    // an app from before 1.2.0: Google refuses its web button inside an app, and this app has no sheet of its own yet
    googleBox.append(h('p', { class: 'acc-note' }, t('acc.google.update')));
  } else if (config?.googleClientId) {
    const holder = gate(h('div', { class: 'acc-google__holder' }, h('p', { class: 'acc-note' }, t('acc.google.loading'))));
    googleBox.append(holder);
    makeNonce().then((nonce) => import('../cloud/google.js').then((g) => g.renderGoogleButton(holder, {
      clientId: config.googleClientId, nonce: nonce.hashed, dark, locale: DATE_LOCALE,
      width: Math.min(360, Math.max(220, holder.clientWidth || 300)),
      onToken: (idToken) => {
        if (!ticked()) return;   // never without the tick
        say(null);
        auth.signInWithIdToken(idToken, nonce.raw).then(finish, fail);
      },
      onError: () => say(t('acc.err.failed')),
    }))).catch((err) => {
      console.warn('[account] Google sign-in did not load', err);
      holder.replaceChildren(h('p', { class: 'acc-note' }, t('acc.google.failed')));
    });
  }

  // a tap on a way in that is still off (dimmed, it takes no pointer: the tap lands here) says why
  googleBox.addEventListener('click', (e) => { if (e.target === googleBox && !tick.on()) ticked(); });

  // ---- a code by email (only once Supabase sends codes: CLOUD.emailCodes) ----
  const withEmail = config?.emailCodes === true;
  const emailId = uid('acc');
  const codeId = uid('acc');
  const email = h('input', { class: 'input', id: emailId, type: 'email', autocomplete: 'email', inputmode: 'email',
    autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'send' });
  const code = h('input', { class: 'input acc-code', id: codeId, type: 'text', autocomplete: 'one-time-code',
    inputmode: 'numeric', maxlength: '12', enterkeyhint: 'go' });
  const sendBtn = gate(h('button', { class: 'btn btn--block', type: 'button' }, icon('upload'), t('acc.email.send')));
  const goBtn = gate(h('button', { class: 'btn btn--primary btn--block', type: 'button' }, t('acc.code.go')));
  const sentEl = h('p', { class: 'acc-note' });
  const againBtn = h('button', { class: 'btn btn--text', type: 'button' }, t('acc.code.again'));
  const otherBtn = h('button', { class: 'btn btn--text', type: 'button' }, t('acc.code.other'));
  const step1 = h('div', { class: 'acc-step' },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: emailId }, t('acc.email')), email), sendBtn);
  const step2 = h('div', { class: 'acc-step', hidden: true }, sentEl,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: codeId }, t('acc.code')), code), goBtn,
    h('div', { class: 'acc-links' }, againBtn, otherBtn));
  let sentTo = null;

  const send = async () => {
    if (sendBtn.classList.contains('is-busy') || againBtn.disabled || !ticked()) return;
    say(null);
    const to = normalEmail(email.value);
    if (!to) {
      say(t('acc.err.email'));
      email.focus();
      return;
    }
    sendBtn.classList.add('is-busy');
    againBtn.disabled = true;
    try {
      sentTo = await auth.sendCode(to);
      sentEl.textContent = t('acc.code.sent', { email: sentTo });
      step1.hidden = true;
      step2.hidden = false;
      code.value = '';
      code.focus();
    } catch (err) {
      fail(err);
    } finally {
      sendBtn.classList.remove('is-busy');
      setTimeout(() => { againBtn.disabled = false; }, 30_000);
    }
  };
  const verify = async () => {
    if (goBtn.classList.contains('is-busy') || !sentTo || !ticked()) return;
    say(null);
    if (!normalCode(code.value)) {
      say(t('acc.err.code'));
      code.focus();
      return;
    }
    goBtn.classList.add('is-busy');
    try {
      finish(await auth.verifyCode(sentTo, code.value));
    } catch (err) {
      fail(err);
    } finally {
      goBtn.classList.remove('is-busy');
    }
  };
  sendBtn.addEventListener('click', send);
  againBtn.addEventListener('click', send);
  goBtn.addEventListener('click', verify);
  email.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') verify(); });
  code.addEventListener('input', () => { if (normalCode(code.value)?.length === 6) verify(); });
  otherBtn.addEventListener('click', () => {
    say(null);
    sentTo = null;
    step2.hidden = true;
    step1.hidden = false;
    email.focus();
  });

  const withGoogle = googleBox.childElementCount > 0;
  if (!withGoogle && !withEmail) say(t('acc.err.config'));
  const content = h('div', { class: 'acc-sheet' },
    h('p', { class: 'acc-lead' }, t('acc.sheet.lead')),
    withGoogle || withEmail ? tick.el : null,
    withGoogle ? googleBox : null,
    withGoogle && withEmail ? h('p', { class: 'acc-or' }, h('span', null, t('acc.or'))) : null,
    withEmail ? step1 : null, withEmail ? step2 : null, errEl,
    h('p', { class: 'acc-note acc-where' }, icon('shield', 'ic--sm'), h('span', null, t('acc.where'))));
  await new Promise((resolve) => {
    close = openSheet(content, { title: t('acc.sheet.title'), onClose: () => resolve() }) ?? (() => {});
  });
}
