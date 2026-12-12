// The AI coach (#/coach, 4.0): the page to ask questions and to set the AI up (base version; docs/health/coach.md).

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { trackerView } from '../tracker-view.js';

export default trackerView({
  id: 'coach',
  group: null,
  title: () => t('today.feat.coach'),
  events: ['ai'],
  cls: 'coach',
  draw: () => [h('div', { class: 'card' }, h('p', { class: 'dq' }, icon('info'), h('span', null, t('health.soon'))))],
});
