// Height (#/height, 4.0): the tracker's page (base version; docs/health/height.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'height',
  group: 'body',
  title: () => t('today.feat.height'),
  events: ['heights', 'people'],
  cls: 'height',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
