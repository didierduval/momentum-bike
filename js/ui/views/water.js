// Water (#/water, 4.0): the tracker's page (base version; docs/health/water.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'water',
  group: 'eat',
  title: () => t('today.feat.water'),
  events: ['water'],
  cls: 'water',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
