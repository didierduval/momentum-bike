// Food and calories (#/food, 4.0): the tracker's page (base version; docs/health/food.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'food',
  group: 'eat',
  title: () => t('today.feat.food'),
  events: ['food', 'myfoods'],
  cls: 'food',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
