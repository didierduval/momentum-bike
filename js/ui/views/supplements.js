// Vitamins and supplements (#/supplements, 4.0): the tracker's page (base version; docs/health/supplements.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'supplements',
  group: 'eat',
  title: () => t('today.feat.supplements'),
  events: ['supplements', 'doses'],
  cls: 'supplements',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
