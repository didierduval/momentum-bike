// What the admin page (admin.js, 4.11, ARCHITECTURE §10 D75) says about a draft of config/plans.json. Pure, tested in
// tests/plans-admin-4-11.test.mjs.

import { PERIODS, SCHEMA } from '../js/core/levels.js';

/** Enough of a plans file to show it and put its mistakes right; checkPlans() finds those. */
export function isPlansShape(raw) {
  const named = (x) => !!x && typeof x.id === 'string' && !!x.name && typeof x.name === 'object';
  const deal = (x) => !!x && typeof x.id === 'string' && Array.isArray(x.levels) && Array.isArray(x.periods);
  return raw?.schema === SCHEMA && !!raw.trial && typeof raw.trial === 'object'
    && ['levels', 'groups', 'features'].every((k) => Array.isArray(raw[k]) && raw[k].every(named))
    && ['promotions', 'partners'].every((k) => Array.isArray(raw[k]) && raw[k].every(deal))
    && raw.promotions.every((x) => !!x.banner && typeof x.banner === 'object');
}

/** The draft against the published file, a line a change. `money` writes a price. */
export function changesOf(live, draft, money = String) {
  const out = [];
  const find = (list, id) => list.find((x) => x.id === id);
  for (const l of draft.levels) {
    const was = find(live.levels, l.id);
    for (const p of PERIODS) {
      if (l.price && was?.price && l.price[p] !== was.price[p]) out.push(`${l.name.en}, ${p}: ${money(was.price[p])} → ${money(l.price[p])}`);
    }
    if (was && l.people !== was.people) out.push(`${l.name.en}: ${was.people} → ${l.people} people`);
  }
  for (const f of draft.features) {
    const was = find(live.features, f.id);
    if (was?.level !== f.level) out.push(`${f.name.en}: ${was?.level ?? 'new'} → ${f.level}`);
    else if (was.limit !== f.limit) out.push(`${f.name.en}: ${was.limit ?? 0} → ${f.limit ?? 0} before ${f.level}`);
  }
  if (draft.trial.days !== live.trial.days || draft.trial.level !== live.trial.level) out.push(`Trial: ${draft.trial.days} days of ${draft.trial.level}`);
  for (const [key, name] of [['promotions', 'Promotion'], ['partners', 'Partner']]) {
    for (const x of draft[key]) {
      const was = find(live[key], x.id);
      if (!was) out.push(`${name} ${x.id}: new`);
      else if (JSON.stringify(x) !== JSON.stringify(was)) out.push(`${name} ${x.id}`);
    }
    for (const x of live[key]) if (!find(draft[key], x.id)) out.push(`${name} ${x.id}: removed`);
  }
  return out.length ? out : ['None'];
}
