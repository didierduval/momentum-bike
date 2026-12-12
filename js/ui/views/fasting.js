// Fasting (#/fasting, 4.0): the tracker's page (base version; docs/health/fasting.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'fasting',
  group: 'eat',
  title: () => t('today.feat.fasting'),
  events: ['fasts'],
  cls: 'fasting',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
