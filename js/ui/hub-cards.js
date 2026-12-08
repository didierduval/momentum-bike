// The Train page's app-wide cards (3.0, ARCHITECTURE §10 D46; UX_SPEC §7.59). Train (#/workouts) is the start page
// since 3.0, so the cards that were Ride home's and speak of the whole app live here now: what's new (whats-new.js),
// last week's recap and the backup reminder (1.1, UX §7.20, D16; their rules: ./home-cards.js), the install card
// (UX §5.10) and the week card (ring, streak, strength days and the day strip; a tap opens Progress). Ride home — the
// Bike page since 3.0 — keeps the bike's own: Today's ride, the training plan's card, the coach pick and the bike card.
// createHubCards() hands back two elements the page places (`cards` under the greeting, `week` after Today) and
// update(records) for the list the page has read. Both elements are display: contents (css/workouts.css), so each
// card is a row of the page and an empty slot takes no room. The DOM goes through ctx.dom.

import { t } from './strings.js';
import {
  CARD_KV, backupCopy, backupReminder, lastWeekRecap, readCardMemory, recapCopy, recapVisible,
} from './home-cards.js';
import { mountWhatsNew } from './whats-new.js';
import { installEligible, readUi, ringEl, weekModel, writeUi } from './views/ride-home.js';
import { plannedWeek } from './up-next.js';   // 3.2 (E2): the planned days of the week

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
 * @returns {{ cards: HTMLElement, week: HTMLElement, update: (records: object[]) => void, tick: () => void,
 *   destroy: () => void }}
 */
export function createHubCards(ctx) {
  const { h, icon } = ctx.dom;
  const st = { alive: true, records: null, memory: null, recapKey: '', recapWeek: null, backupKey: '', weekKey: '',
    installKey: '', busy: false, ui: readUi(), offs: [] };
  const whatsNew = h('div', { class: 'whats-new-slot' });
  const recapSlot = h('div', { class: 'hub-slot' });
  const backupSlot = h('div', { class: 'hub-slot' });
  const installSlot = h('div', { class: 'hub-slot' });
  const cards = h('div', { class: 'hub-cards' }, whatsNew, recapSlot, backupSlot, installSlot);
  const week = h('div', { class: 'hub-cards' });
  const live = () => activityOf(ctx) !== null;

  // A card that goes hands keyboard focus to the week card, never to the page.
  const empty = (slot) => {
    const had = slot.contains(globalThis.document?.activeElement);
    slot.replaceChildren();
    if (had) week.querySelector('.week')?.focus?.({ preventScroll: true });
  };

  // ---- last week's recap (1.1) ----
  const closeRecap = () => {
    if (!st.memory || !st.recapWeek) return;
    st.memory = { ...st.memory, recapClosed: st.recapWeek };   // kv: closed for that week only
    Promise.resolve(ctx.db?.kv?.set(CARD_KV.recapClosed, st.recapWeek)).catch((err) => {
      console.warn('[train] closing the recap', err);
    });
    renderRecap();
  };
  const renderRecap = () => {
    if (!st.memory || !st.records) return;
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

  // ---- the backup reminder (1.1) ----
  const backupNow = async (btn) => {
    if (st.busy) return;
    st.busy = true;
    btn.classList.add('is-busy');
    btn.setAttribute('aria-busy', 'true');
    try {
      const { backupAllRides } = await import('./views/settings.js');   // Settings' own backup, loaded when tapped
      await backupAllRides(ctx);   // saves data.lastBackupAt: the 'settings' event then takes the card away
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
    renderBackup();
  };
  const renderBackup = () => {
    if (!st.memory || !st.records) return;
    const copy = backupCopy(backupReminder({ rides: st.records, lastBackupAt: ctx.settings?.data?.lastBackupAt ?? null,
      laterAt: st.memory.backupLaterAt, rideActive: live() }));
    const key = copy ? JSON.stringify(copy) : '';
    if (key === st.backupKey) return;
    st.backupKey = key;
    if (!copy) {
      empty(backupSlot);
      return;
    }
    backupSlot.replaceChildren(h('section', { class: 'card backup-nudge', 'aria-labelledby': 'backup-nudge-title' },
      h('span', { class: 'backup-nudge__ic', 'aria-hidden': 'true' }, icon('download')),
      h('div', { class: 'backup-nudge__text' },
        h('h2', { class: 'backup-nudge__title', id: 'backup-nudge-title' }, copy.title), h('p', null, copy.body)),
      h('div', { class: 'backup-nudge__actions' },
        h('button', { class: 'btn btn--sm', type: 'button', dataset: { fk: 'backup-now' },
          onClick: (e) => backupNow(e.currentTarget) }, t('backup.nudge.go')),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'backup-later' },
          onClick: backupLater }, t('common.later')))));
  };

  // ---- the install card (UX §5.10) ----
  const renderInstall = () => {
    if (!st.records) return;
    const standalone = globalThis.matchMedia?.('(display-mode: standalone)').matches === true;
    const show = installEligible({ rideCount: st.records.length, canPrompt: ctx.install?.canPrompt === true,
      installed: ctx.install?.installed === true, standalone, dismissedAt: st.ui.installDismissedAt ?? null });
    const key = show ? 'on' : '';
    if (key === st.installKey) return;
    st.installKey = key;
    if (!show) {
      empty(installSlot);
      return;
    }
    installSlot.replaceChildren(h('section', { class: 'card install' },
      h('span', { class: 'install__ic', 'aria-hidden': 'true' }, icon('install')),
      h('p', { class: 'install__text' }, h('b', null, t('install.title')), t('install.body')),
      h('button', { class: 'btn btn--sm', type: 'button', onClick: async () => {
        let result = null;
        try { result = await ctx.install.prompt(); } catch (err) { console.error('[train] install', err); }
        if (result === 'accepted') ctx.ui?.toast?.(t('install.done'));
        st.installKey = '';
        if (st.alive) renderInstall();
      } }, t('install.btn')),
      h('button', { class: 'icon-btn install__close', type: 'button', 'aria-label': t('common.close'), onClick: () => {
        st.ui = writeUi({ installDismissedAt: Date.now() });
        renderInstall();
      } }, icon('close'))));
  };

  // ---- the week card: ring, this week's line, strength days, the streak and the day strip → Progress ----
  const renderWeek = () => {
    if (!st.records) return;
    const m = weekModel(st.records, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes,
      strengthDays: ctx.settings?.goals?.strengthDays, planned: plannedWeek(ctx) });
    const key = JSON.stringify(m);
    if (key === st.weekKey) return;
    st.weekKey = key;
    const go = () => ctx.router?.go('#/progress');
    const had = week.contains(globalThis.document?.activeElement);
    week.replaceChildren(h('section', {
      class: ['card', 'week', 'hub-week'], role: 'link', tabindex: '0', dataset: { fk: 'week' },
      'aria-label': `${t('train.week')} · ${m.compact}`,
      onClick: go,
      onKeydown: (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        go();
      },
    }, ringEl(m, true),
    h('div', null, h('span', { class: 'overline' }, t('train.week')),
      h('span', { class: 'week__big' }, m.done ? m.compact : t('recap.goal', { value: m.value, goal: m.goal })),
      m.strength && h('span', { class: 'week__sub', dataset: { metric: 'counting' } }, m.strength.text),
      h('span', { class: 'week__sub hub-week__streak' }, m.streak.title, m.streak.sub && ` · ${m.streak.sub}`)),
    h('div', { class: 'daystrip', 'aria-hidden': 'true' }, m.days.map((d) => h('span', {
      class: ['daystrip__day', d.done && 'is-done', d.today && 'is-today', d.workout && 'has-workout',
        d.planned && 'is-planned'] }, d.letter)))));
    if (had) week.querySelector('.week')?.focus?.({ preventScroll: true });
  };

  const renderAll = () => {
    renderRecap();
    renderBackup();
    renderInstall();
    renderWeek();
  };

  // ---- what's new: one closable card per release (whats-new.js) ----
  try {
    const off = mountWhatsNew(whatsNew, ctx);
    if (typeof off === 'function') st.offs.push(off);
  } catch (err) {
    console.error('[train] what\'s new', err);
  }
  readCardMemory(ctx.db).then((memory) => {
    if (!st.alive) return;
    st.memory = memory;
    renderAll();
  }, (err) => console.warn('[train] card memory', err));
  const ev = ctx.events;
  if (typeof ev?.on === 'function') {
    st.offs.push(ev.on('settings', () => renderAll()));   // units, the goals, a backup just made
    for (const type of ['install-available', 'installed']) st.offs.push(ev.on(type, () => renderInstall()));
  }
  return {
    cards,
    week,
    update(records) {
      if (!st.alive) return;
      st.records = Array.isArray(records) ? records : [];
      renderAll();
    },
    /** A new day or week, a "Later" running out (the page's clock). */
    tick() {
      if (!st.alive) return;
      st.weekKey = '';
      renderAll();
    },
    destroy() {
      if (!st.alive) return;
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
    },
  };
}
