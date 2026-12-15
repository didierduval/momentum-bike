// Settings › General › Shortcuts (4.16, the Android app; ARCHITECTURE §11.7): which actions the app icon's menu shows
// when you touch and hold it, in which order (the phone shows its first ones: four on most phones), and Android's own
// "Add to home screen" for any of them. Their words follow the app's language (phone-extras.js sends them). In Chrome
// the installed app has the manifest's fixed shortcuts instead, so the row is the app's only (APP_ONLY_ROWS).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LINK_ACTIONS, LINK_ICONS, SHORTCUTS_MAX, shortcutsOf, validateShortcuts } from '../core/app-links.js';
import { listEditor } from './screen-sheets.js';

/** The actions this rider can pick: Start ride only with the bike. @param {object} settings */
export const shortcutChoices = (settings) => LINK_ACTIONS.filter((a) => a !== 'ride' || settings?.activities?.bike !== false);

/**
 * @param {object} ctx the app context (settings, saveSettings, ui, phone)
 * @param {{ openSheet: Function }} o Settings' sheet opener (its focus and Back rules)
 */
export function openShortcutsSheet(ctx, { openSheet }) {
  const S = () => ctx.settings;
  const room = ctx.phone?.shortcutRoom?.() ?? null;
  const shows = Number.isInteger(room?.max) && room.max > 0 ? Math.min(room.max, 4) : 4;
  const list = listEditor({ known: shortcutChoices(S()),
    get: () => shortcutsOf(S()),
    set: (on) => ctx.saveSettings({ display: { shortcuts: validateShortcuts(on) ?? [] } }),
    name: (id) => t(`link.${id}.long`), max: SHORTCUTS_MAX, min: 0, label: t('sc.title'), fk: 'shortcuts' });
  const pin = async (id) => {
    const r = await ctx.phone?.pinShortcut?.(id);
    if (r?.asked !== true) ctx.ui?.toast?.(t('sc.pin.no'), { kind: 'warn' });
  };
  const pins = h('div', { class: 'list', role: 'group', 'aria-label': t('sc.pin.title') },
    shortcutChoices(S()).map((id) => h('button', { class: 'list-row', type: 'button', dataset: { fk: `sc-pin-${id}` },
      onClick: () => pin(id) }, icon(LINK_ICONS[id] ?? 'plus', 'list-row__ic'),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(`link.${id}.long`))),
    icon('plus', 'list-row__chev'))));
  return openSheet(h('div', { class: 'scr-sheet' },
    h('p', { class: 'sheet__lead' }, t('sc.lead', { n: shows })), list.el,
    h('h3', { class: 'overline' }, t('sc.pin.title')), h('p', { class: 'field__hint' }, t('sc.pin.lead')), pins,
    h('p', { class: 'field__hint' }, t('sc.old'))), { title: t('sc.title') });
}
