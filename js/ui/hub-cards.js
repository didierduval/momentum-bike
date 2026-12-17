// The Train page's app-wide cards (3.0, ARCHITECTURE §10 D46; UX_SPEC §7.59). Train (#/workouts) is the start page
// since 3.0, so the cards that were Ride home's and speak of the whole app live here now: what's new (whats-new.js),
// last week's recap and the backup reminder (1.1, UX §7.20, D16; their rules: ./home-cards.js), the install card
// (UX §5.10) and the week card (ring, streak, strength days and the day strip; a tap opens Progress). Ride home — the
// Bike page since 3.0 — keeps the bike's own: Today's ride, the training plan's card, the coach pick and the bike card.
// createHubCards() hands back two elements the page places (`cards` under the head, `week` after them) and
// update(records) for the list the page has read. Both elements are display: contents (css/workouts.css), so each
// card is a row of the page and an empty slot takes no room. The DOM goes through ctx.dom.
// 3.5 (ARCHITECTURE §10 D51, UX §7.64): Train shows one notice at a time, a slim line — the backup reminder when it is
// due, else what's new (whats-new.js), else install — and the week card in numbers (ring, minutes of the goal, strength
// days, the streak; no sentence: its label says it whole). Last week's recap moved to the top of Progress
// (`place: 'progress'`: views/history.js).
// 4.9 (D72): Today's notices also offer the setup — once to who used Momentum before it was there, and to who left it in
// the middle —, after what's new and before install; its ✕ closes it for good (settings.health.setup.card).

import { t } from './strings.js';
import { fmtInt } from '../core/format.js';
import {
  CARD_KV, backupCopy, backupReminder, healthForBackup, lastWeekRecap, readCardMemory, recapCopy, recapVisible,
} from './home-cards.js';
import { WHATS_NEW_RELEASE, mountWhatsNew, readUiMemory, whatsNewDue } from './whats-new.js';
import { installEligible, readUi, ringEl, weekModel, writeUi } from './views/ride-home.js';
import { plannedWeek } from './up-next.js';   // 3.2 (E2): the planned days of the week
import { dayKey } from '../core/day.js';
import { SETUP_KV, draftWaits } from '../core/setup-settings.js';   // 4.9 (D72): "Set up my goals"

/** The live activity's kind (ctx.activity()), or null. */
function activityOf(ctx) {
  try {
    return typeof ctx?.activity === 'function' ? ctx.activity() : null;
  } catch {
    return null;
  }
}

/**
 * @param {object} ctx app context
 * @param {{ place?: 'train'|'progress'|'today' }} [opts] 3.5 (D51): Train's notice and week card, or Progress's recap;
 *   4.0 (D61): Today's — the notice and the week in one row
 * @returns {{ cards: HTMLElement, week: HTMLElement, ready: Promise<void>, update: (records: object[]) => void, tick: () => void,
 *   destroy: () => void }}
 */
export function createHubCards(ctx, { place = 'train' } = {}) {
  const { h, icon } = ctx.dom;
  const train = place !== 'progress';
  const st = { alive: true, records: null, memory: null, recapKey: '', recapWeek: null, noticeKey: '', weekKey: '',
    busy: false, ui: readUi(), draft: false, offs: [] };
  const noticeSlot = h('div', { class: 'hub-slot' });
  const recapSlot = h('div', { class: 'hub-slot' });
  const cards = h('div', { class: 'hub-cards' }, train ? noticeSlot : recapSlot);
  const week = h('div', { class: 'hub-cards' });
  const live = () => activityOf(ctx) !== null;

  // A card that goes hands keyboard focus to the week card (Progress: to the page's heading), never to the page.
  const empty = (slot) => {
    const had = slot.contains(globalThis.document?.activeElement);
    slot.replaceChildren();
    if (!had) return;
    const to = week.querySelector('.week') ?? slot.closest?.('.page')?.querySelector?.('h1');
    to?.focus?.({ preventScroll: true });
  };

  // ---- last week's recap (1.1): 3.5 at the top of Progress ----
  const closeRecap = () => {
    if (!st.memory || !st.recapWeek) return;
    st.memory = { ...st.memory, recapClosed: st.recapWeek };   // kv: closed for that week only
    Promise.resolve(ctx.db?.kv?.set(CARD_KV.recapClosed, st.recapWeek)).catch((err) => {
      console.warn('[progress] closing the recap', err);
    });
    renderRecap();
  };
  const renderRecap = () => {
    if (train || !st.memory || !st.records) return;
    const recap = lastWeekRecap(st.records, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes });
    const copy = recapVisible(recap, { closedWeek: st.memory.recapClosed, rideActive: live() })
      ? recapCopy(recap, { units: ctx.settings?.units }) : null;
    const key = copy ? JSON.stringify([recap.week, copy]) : '';
    if (key === st.recapKey) return;
    st.recapKey = key;
    st.recapWeek = copy ? recap.week : null;
    if (!copy) {
      empty(recapSlot);
      return;
    }
    const titleId = `recap-${recap.week}`;
    recapSlot.replaceChildren(h('section', { class: 'card recap', 'aria-labelledby': titleId },
      h('header', { class: 'recap__head' }, h('h2', { class: 'overline', id: titleId }, copy.title),
        h('button', { class: 'icon-btn recap__close', type: 'button', 'aria-label': t('recap.close'),
          dataset: { fk: 'recap-close' }, onClick: closeRecap }, icon('close'))),
      h('p', { class: ['recap__goal', copy.met && 'is-met'] }, icon(copy.met ? 'check' : 'ring'),
        h('span', null, copy.goal)),
      h('p', { class: 'recap__totals' }, copy.totals),
      h('p', { class: 'recap__coach' }, copy.coach)));
  };

  // ---- Train's notice: one slim line at a time ----
  /** A notice: its icon, its line, an optional action and its close (✕, or "Later"). */
  const noticeEl = ({ fk, ic, text, action = null, close }) => h('section', { class: 'card notice', dataset: { fk: `notice-${fk}` } },
    h('span', { class: 'notice__ic', 'aria-hidden': 'true' }, icon(ic)),
    h('p', { class: 'notice__text' }, text),
    action && h('button', { class: 'btn btn--sm notice__act', type: 'button', dataset: { fk: action.fk },
      onClick: (e) => action.run(e.currentTarget) }, action.label),
    h('button', { class: 'icon-btn notice__close', type: 'button', 'aria-label': close.label, dataset: { fk: close.fk },
      onClick: close.run }, icon('close')));

  const backupNow = async (btn) => {
    if (st.busy) return;
    st.busy = true;
    btn.classList.add('is-busy');
    btn.setAttribute('aria-busy', 'true');
    try {
      const { backupAllRides } = await import('./views/settings.js');   // Settings' own backup, loaded when tapped
      await backupAllRides(ctx);   // saves data.lastBackupAt: the 'settings' event then takes the notice away
    } catch (err) {
      console.error('[train] backup failed', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    } finally {
      st.busy = false;
      btn.classList.remove('is-busy');
      btn.removeAttribute('aria-busy');
    }
  };
  const backupLater = () => {
    if (!st.memory) return;
    const at = Date.now();
    st.memory = { ...st.memory, backupLaterAt: at };   // kv: hidden for 7 days, here and in Settings
    Promise.resolve(ctx.db?.kv?.set(CARD_KV.backupLaterAt, at)).catch((err) => {
      console.warn('[train] putting off the backup reminder', err);
    });
    renderNotice();
  };
  const installShown = () => {
    const standalone = globalThis.matchMedia?.('(display-mode: standalone)').matches === true;
    return installEligible({ rideCount: st.records.length, canPrompt: ctx.install?.canPrompt === true,
      installed: ctx.install?.installed === true, standalone, dismissedAt: st.ui.installDismissedAt ?? null });
  };
  const install = async () => {
    let result = null;
    try { result = await ctx.install.prompt(); } catch (err) { console.error('[train] install', err); }
    if (result === 'accepted') ctx.ui?.toast?.(t('install.done'));
    st.noticeKey = '';
    if (st.alive) renderNotice();
  };

  /** 4.9: the setup on Today while it was never finished and its card not closed. @returns {''|'new'|'open'} open: its draft waits */
  const setupDue = () => {
    const { at, card } = ctx.settings?.health?.setup ?? {};
    if (place !== 'today' || !ctx.openSetup || at !== null || card !== true || live()) return '';
    if (st.draft) return 'open';
    return readUi().setupLater === dayKey(Date.now()) ? '' : 'new';   // 4.17.1: "Look around first" today: from tomorrow on
  };
  const closeSetup = () => Promise.resolve(ctx.saveSettings({ health: { setup: { ...ctx.settings.health.setup, card: false } } }))
    .catch((err) => console.warn('[today] closing the setup card', err));   // the 'settings' event takes it away

  /** The backup reminder when it is due, else what's new, the setup (Today), install; nothing while an activity is live. */
  const renderNotice = () => {
    if (!train || !st.memory || !st.records) return;
    const backup = backupCopy(backupReminder({ rides: st.records, lastBackupAt: ctx.settings?.data?.lastBackupAt ?? null,
      laterAt: st.memory.backupLaterAt, rideActive: live(), ...healthForBackup(ctx) }));
    const news = !backup && whatsNewDue({ ui: readUiMemory(), release: WHATS_NEW_RELEASE, active: live() });
    const setup = backup || news ? '' : setupDue();
    const inst = !backup && !news && !setup && installShown();
    const key = backup ? `backup:${backup.title}` : news ? `news:${WHATS_NEW_RELEASE}` : setup ? `setup:${setup}` : inst ? 'install' : '';
    if (key === st.noticeKey) return;
    st.noticeKey = key;
    if (!key) {
      empty(noticeSlot);
      return;
    }
    if (news) {   // its line, its ✕ and its tap (Create) remember it; the next notice may then show
      mountWhatsNew(noticeSlot, ctx, { onDone: () => {
        st.noticeKey = '';
        renderNotice();
      } });
      return;
    }
    if (setup) {
      noticeSlot.replaceChildren(noticeEl({ fk: 'setup', ic: 'target', text: t(`setup.card.${setup}`),
        action: { fk: 'setup-go', label: t(setup === 'open' ? 'setup.card.goOn' : 'setup.hello.start'), run: () => ctx.openSetup().then(readDraft) },
        close: { fk: 'setup-card-close', label: t('common.close'), run: closeSetup } }));
      return;
    }
    noticeSlot.replaceChildren(backup
      ? noticeEl({ fk: 'backup', ic: 'download', text: backup.title,
        action: { fk: 'backup-now', label: t('backup.nudge.go'), run: backupNow },
        close: { fk: 'backup-later', label: t('common.later'), run: backupLater } })
      : noticeEl({ fk: 'install', ic: 'install', text: t('install.title'),
        action: { fk: 'install-go', label: t('install.btn'), run: install },
        close: { fk: 'install-close', label: t('common.close'), run: () => {
          st.ui = writeUi({ installDismissedAt: Date.now() });
          renderNotice();
        } } }));
  };

  // ---- the week card in numbers: ring, minutes of the goal, strength days, the weeks in a row, the day strip → Progress ----
  const renderWeek = () => {
    if (!train || !st.records) return;
    const m = weekModel(st.records, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes,
      strengthDays: ctx.settings?.goals?.strengthDays, planned: plannedWeek(ctx) });
    const key = JSON.stringify(m);
    if (key === st.weekKey) return;
    st.weekKey = key;
    const go = () => ctx.router?.go('#/progress');
    const had = week.contains(globalThis.document?.activeElement);
    const slim = place === 'today';   // 4.0 (D61): one row on Today — the ring, the numbers, the days as dots
    const said = [t('train.week'), m.compact, m.strength?.text, m.weeks > 0 && t('streak.weeks', { n: m.weeks })].filter(Boolean).join(' · ');
    week.replaceChildren(h('section', {
      class: slim ? ['dtile', 'week', 'dweek'] : ['card', 'week', 'hub-week', 'tr-week'], role: 'link', tabindex: '0', dataset: { fk: 'week' },
      'aria-label': said,
      onClick: go,
      onKeydown: (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        go();
      },
    },
    h('div', { class: 'tr-week__top', 'aria-hidden': 'true' },
      ringEl({ ...m, value: '' }),
      h('div', { class: 'tr-week__nums' },
        h('span', { class: 'tr-week__big' }, h('b', { class: 'u-num' }, fmtInt(m.value)),
          h('span', null, t('tr.weekGoal', { goal: fmtInt(m.goal) }))),
        h('span', { class: 'tr-week__stats' },
          m.strength && h('span', { class: ['tr-week__stat', m.strength.met && 'is-met'], dataset: { metric: 'counting' } },
            icon('dumbbell'), h('span', { class: 'u-num' }, `${fmtInt(m.strength.days)}/${fmtInt(m.strength.goal)}`)),
          m.weeks > 0 && h('span', { class: 'tr-week__stat tr-week__streak' }, icon('flame'),   // 4.17.0 (Q3)
            h('span', { class: 'u-num' }, t('unit.wk', { n: fmtInt(m.weeks) })))))),
    h('div', { class: 'daystrip', 'aria-hidden': 'true' }, m.days.map((d) => h('span', {
      class: ['daystrip__day', d.done && 'is-done', d.today && 'is-today', d.workout && 'has-workout',
        d.planned && 'is-planned'] }, d.letter)))));
    if (had) week.querySelector('.week')?.focus?.({ preventScroll: true });
  };

  const renderAll = () => {
    renderRecap();
    renderNotice();
    renderWeek();
  };

  const ready = readCardMemory(ctx.db).then((memory) => {
    if (!st.alive) return;
    st.memory = memory;
    renderAll();
  }, (err) => console.warn('[train] card memory', err));
  /** 4.9: whether a setup waits that was left in the middle (kv, this device only). */
  const readDraft = async () => {
    if (place !== 'today' || ctx.settings?.health?.setup?.at !== null) return;
    const raw = await Promise.resolve(ctx.db?.kv?.get(SETUP_KV, null)).catch(() => null);
    if (!st.alive) return;
    st.draft = draftWaits(raw, Date.now());
    renderNotice();
  };
  readDraft();
  /** A new day or week, a "Later" running out (the page's clock). */
  const tick = () => {
    if (!st.alive) return;
    st.weekKey = '';
    renderAll();
  };
  const ev = ctx.events;
  if (typeof ev?.on === 'function') {
    st.offs.push(ev.on('settings', () => {   // units, the goals, a backup just made; 4.9: the setup left or finished
      renderAll();
      readDraft();
    }));
    st.offs.push(ev.on('day', tick));   // 4.16.1
    if (train) {
      for (const type of ['install-available', 'installed', 'cloud']) st.offs.push(ev.on(type, () => renderNotice()));
    }
  }
  return {
    cards,
    week,
    ready,   // 4.17.0: what stands above the list is there when the page is drawn first
    update(records) {
      if (!st.alive) return;
      st.records = Array.isArray(records) ? records : [];
      renderAll();
    },
    tick,
    destroy() {
      if (!st.alive) return;
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
    },
  };
}
