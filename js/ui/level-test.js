// ctx.levels in the app (4.11, ARCHITECTURE §10 D75): made at the start, with nothing loaded and nothing shown while no level
// is tested. While one is: the gate (./level-gate.js) and the small "Test" mark on every page, whose one tap ends it all.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { createLevels } from './levels.js';

const storageOf = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

/**
 * Give ctx its levels and follow them.
 * @param {object} ctx app context @param {{ live: () => boolean, tabs: () => Element|null }} o live: something is recorded now: nothing is gated
 */
export function wireLevels(ctx, { live, tabs }) {
  let gate = null;
  let mark = null;
  let turn = 0;

  const sync = async () => {
    const mine = ++turn;
    if (!ctx.levels.on) {
      gate?.stop();
      gate = null;
      mark?.remove();
      mark = null;
      return;
    }
    try {
      const [{ startGate }, sheets, plans] = await Promise.all([import('./level-gate.js'), import('./level-sheets.js'), ctx.levels.ready()]);
      if (mine !== turn) return;
      gate ??= startGate(ctx, { live, open: (feature) => sheets.openLevels(ctx, { feature }) });
      gate.update();
      const st = ctx.levels.standing();
      const name = sheets.levelName(plans, st.level);
      const el = h('button', { class: 'lvl-mark', type: 'button', 'aria-label': `${t('lvl.test')}: ${name}. ${t('lvl.end')}`, dataset: { fk: 'lvl-mark' }, onClick: end },
        h('b', null, t('lvl.test')), h('span', null, name), icon('close'));
      if (mark) mark.replaceWith(el);
      else document.body.insertBefore(el, tabs());
      mark = el;
    } catch (err) {
      console.warn('[levels] the test is not shown', err);
    }
  };

  const end = () => {
    const undo = ctx.levels.stop();
    ctx.ui.toast(t('lvl.ended'), { icon: 'check', action: { label: t('common.undo'), onClick: undo } });
  };

  ctx.levels = createLevels({ storage: storageOf(), onChange: () => {
    ctx.events.emit('levels', {});
    sync();
  } });
  ctx.endLevelTest = end;
  globalThis.addEventListener?.('storage', (e) => ctx.levels.changed(e.key));   // the admin page in another tab
  // a trial's last day, a cancelled level's end: looked at when the page comes back
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ctx.levels.on) sync(); });
  sync();
}
