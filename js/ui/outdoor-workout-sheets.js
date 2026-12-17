// Choosing and making outdoor workouts (3.1, ARCHITECTURE §10 D47; UX §7.60, §9.54). The picker of the Outside start
// page — "Choose a workout": Just go (no steps), yours (each with its edit button), New outdoor workout, the
// ready-made ones (each with "Edit a copy") — and the editor of your own: a name, the sport (it words the efforts), the
// steps (an effort, a time or a distance, an optional target: a heart-rate zone, a pace or on a ride a speed; move,
// remove), Add step (a copy of the last), Repeat the last two (one more round of intervals), Save and Delete. Yours are
// kept in kv 'library'.outdoor through ctx.library.update. The DOM goes through ctx.dom. 3.1.1: Share (one of yours,
// as saved) sends it by link (./share.js shareOutdoor).

import { t } from './strings.js';
import {
  EFFORTS, OUTDOOR_WORKOUT_LIMITS, READY_OUTDOOR, newOutdoorId, validateOutdoorWorkout,
} from '../core/outdoor-workouts.js';
import { SPORTS, sportOf } from '../outdoor/geo.js';
import { SPORT_ICON } from './outdoor-format.js';
import { effortLabel, outdoorWorkoutMeta, outdoorWorkoutName } from './outdoor-workout-words.js';
import { openForm, usedInText } from './form-guard.js';   // 4.17.0 asks before it throws a filled-in form away

const MI = 1609.344;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const unitsOf = (ctx) => (ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');
const sheetOf = (ctx) => ctx.ui?.sheet ?? ctx.dom.sheet;

/** Your outdoor workouts (kv 'library'.outdoor). */
export const ownOutdoor = (ctx) => {
  const list = ctx?.library?.get?.()?.outdoor;
  return Array.isArray(list) ? list : [];
};

/**
 * "6:30" → 390 (seconds); null when it is no m:ss.
 * @param {string} text
 */
export function parsePace(text) {
  const m = /^\s*(\d{1,2})\s*[:.']\s*([0-5]\d)\s*$/.exec(String(text ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 390 → "6:30". */
export function paceInput(sec) {
  if (!isNum(sec)) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- the picker ------------------------------------------------------------------------------------------------------

/**
 * "Choose a workout" (the Outside start page): Just go, yours, New outdoor workout, the ready-made ones.
 * @param {object} ctx
 * @param {{ selected?: string|null, sport?: string, onPick: (workout: object|null) => void }} opts
 * @returns {Function} close
 */
export function openOutdoorPicker(ctx, { selected = null, sport = 'run', onPick }) {
  const { h, icon } = ctx.dom;
  const units = unitsOf(ctx);
  let close = () => {};
  const pick = (w) => {
    close('done');
    onPick?.(w);
  };
  const edit = (opts) => {
    close('done');
    openOutdoorEditor(ctx, { ...opts, onSaved: (saved) => onPick?.(saved) });
  };
  const row = (w, own) => {
    const name = outdoorWorkoutName(w);
    return h('div', { class: 'list-row wt-row ow-row', dataset: { id: w.id } },
      h('button', { class: 'wt-row__main', type: 'button', 'aria-pressed': String(selected === w.id),
        dataset: { fk: `ow-pick-${w.id}` }, onClick: () => pick(w) },
      h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true' }, icon(SPORT_ICON[sportOf(w.sport)])),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title wt-row__title' }, name),
        h('span', { class: 'list-row__sub wt-row__meta' }, outdoorWorkoutMeta(w, units)))),
      h('button', { class: 'icon-btn icon-btn--soft wt-row__play', type: 'button', dataset: { fk: `ow-edit-${w.id}` },
        'aria-label': t(own ? 'ow.editAria' : 'ow.copyAria', { name }),
        onClick: () => edit(own ? { workout: w } : { copyOf: w }) }, icon('edit')));
  };
  const own = ownOutdoor(ctx);
  const full = own.length >= OUTDOOR_WORKOUT_LIMITS.own;
  close = sheetOf(ctx)(h('div', { class: 'ow-pick' },
    h('div', { class: 'list' }, h('button', { class: 'list-row ow-free', type: 'button', 'aria-pressed': String(!selected),
      dataset: { fk: 'ow-free' }, onClick: () => pick(null) },
    h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true' }, icon('play')),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('ow.free')),
      h('span', { class: 'list-row__sub' }, t('ow.freeSub'))))),
    h('h3', { class: 'overline ow-pick__head' }, t('train.yours')),
    own.length ? h('div', { class: 'list' }, own.map((w) => row(w, true)))
      : h('p', { class: 'wt-empty' }, t('ow.noneYet')),
    full ? h('p', { class: 'dq' }, icon('info'), h('span', null, t('ow.full')))
      : h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'ow-new' },
        onClick: () => edit({ sport }) }, icon('plus'), t('ow.new')),
    h('h3', { class: 'overline ow-pick__head' }, t('train.ready')),
    h('div', { class: 'list' }, READY_OUTDOOR.map((w) => row(w, false)))),
  { title: t('ow.pick.title'), cls: 'sheet--ow-pick' });
  return close;
}

// ---- the editor ----------------------------------------------------------------------------------------------------

const plainStep = (s) => ({ effort: s.effort, sec: s.sec ?? null, m: s.m ?? null, hr: s.hr ?? null, pace: s.pace ?? null,
  kmh: s.kmh ?? null });

/**
 * The editor of one of your outdoor workouts: a new one (`sport`), yours (`workout`) or a copy of one (`copyOf`).
 * @param {object} ctx
 * @param {{ workout?: object|null, copyOf?: object|null, sport?: string, onSaved?: ((w: object) => void)|null }} [opts]
 * @returns {Function} close
 */
export function openOutdoorEditor(ctx, { workout = null, copyOf = null, sport = 'run', onSaved = null } = {}) {
  const { h, icon } = ctx.dom;
  const units = unitsOf(ctx);
  const own = ownOutdoor(ctx);
  const from = workout ?? copyOf;
  const draft = {
    id: workout ? workout.id : newOutdoorId(own.map((w) => w.id)),
    name: workout ? workout.name : copyOf ? t('ow.copyName', { name: outdoorWorkoutName(copyOf) }).slice(0, OUTDOOR_WORKOUT_LIMITS.name) : '',
    sport: sportOf(from?.sport ?? sport),
    steps: from ? from.steps.map(plainStep) : [{ effort: 'easy', sec: 600, m: null, hr: null, pace: null, kmh: null }],
  };
  const nameIn = h('input', { class: 'input', type: 'text', id: 'ow-name', maxlength: String(OUTDOOR_WORKOUT_LIMITS.name),
    value: draft.name, placeholder: t('ow.f.namePh'), autocomplete: 'off', dataset: { fk: 'ow-name' } });
  nameIn.addEventListener('input', () => { draft.name = nameIn.value; });
  const sportBtns = SPORTS.map((s) => h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(s === draft.sport),
    dataset: { fk: `ow-sport-${s}`, sport: s }, onClick: () => {
      draft.sport = s;
      for (const b of sportBtns) b.setAttribute('aria-pressed', String(b.dataset.sport === s));
      for (const st of draft.steps) {   // a pace on foot, a speed on a bike
        if (s === 'ride') st.pace = null;
        else st.kmh = null;
      }
      renderSteps();
    } }, icon(SPORT_ICON[s]), h('span', null, t(`out.sport.${s}`))));
  const stepsEl = h('div', { class: 'ow-steps' });
  const totalEl = h('p', { class: 'ow-total', 'aria-live': 'polite' });

  const lengthValue = (st) => (isNum(st.sec) ? String(Number((st.sec / 60).toFixed(2)))
    : String(Number((units === 'imperial' ? st.m / MI : st.m / 1000).toFixed(2))));
  const select = (fk, label, options, value, onChange) => {
    const el = h('select', { class: 'input ow-select', 'aria-label': label, dataset: { fk } },
      options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
    el.addEventListener('change', () => onChange(el.value));
    return el;
  };

  const stepRow = (st, i) => {
    const n = draft.steps.length;
    const kindOfLength = isNum(st.sec) ? 'time' : 'distance';
    const lengthIn = h('input', { class: 'input ow-num', type: 'number', inputmode: 'decimal', min: '0', step: '0.5',
      value: lengthValue(st), 'aria-label': t(kindOfLength === 'time' ? 'ow.f.minutes' : 'ow.f.distance', { n: i + 1 }),
      dataset: { fk: `ow-len-${i}` } });
    lengthIn.addEventListener('change', () => {
      const v = Number(String(lengthIn.value).replace(',', '.'));
      if (!(v > 0)) {
        lengthIn.value = lengthValue(st);
        return;
      }
      if (isNum(st.sec)) st.sec = Math.round(v * 60);
      else st.m = Math.round(units === 'imperial' ? v * MI : v * 1000);
      renderTotal();
    });
    const targetKind = isNum(st.hr) ? `z${st.hr}` : isNum(st.pace) ? 'pace' : isNum(st.kmh) ? 'speed' : 'none';
    const targetOpts = [['none', t('ow.f.noTarget')], ...[1, 2, 3, 4, 5].map((z) => [`z${z}`, t('ow.zone', { n: z })]),
      draft.sport === 'ride' ? ['speed', t('ow.f.speed')] : ['pace', t('ow.f.pace')]];
    let targetIn = null;
    if (targetKind === 'pace') {
      targetIn = h('input', { class: 'input ow-num', type: 'text', inputmode: 'numeric', placeholder: '6:30',
        value: paceInput(units === 'imperial' ? st.pace * (MI / 1000) : st.pace),
        'aria-label': t('ow.f.paceAria', { unit: units === 'imperial' ? 'mi' : 'km' }), dataset: { fk: `ow-pace-${i}` } });
      targetIn.addEventListener('change', () => {
        const sec = parsePace(targetIn.value);
        if (sec === null) {
          targetIn.value = paceInput(units === 'imperial' ? st.pace * (MI / 1000) : st.pace);
          return;
        }
        st.pace = Math.round(units === 'imperial' ? sec / (MI / 1000) : sec);
      });
    } else if (targetKind === 'speed') {
      targetIn = h('input', { class: 'input ow-num', type: 'number', inputmode: 'decimal', step: '0.5',
        value: String(Number((units === 'imperial' ? st.kmh / 1.609344 : st.kmh).toFixed(1))),
        'aria-label': t('ow.f.speedAria', { unit: units === 'imperial' ? 'mph' : 'km/h' }), dataset: { fk: `ow-speed-${i}` } });
      targetIn.addEventListener('change', () => {
        const v = Number(String(targetIn.value).replace(',', '.'));
        if (v > 0) st.kmh = Math.round((units === 'imperial' ? v * 1.609344 : v) * 2) / 2;
      });
    }
    const btn = (fk, ic, label, onClick, disabled = false) => h('button', { class: 'icon-btn icon-btn--sm', type: 'button',
      'aria-label': label, disabled, dataset: { fk }, onClick }, icon(ic));
    return h('li', { class: 'card ow-step', dataset: { i: String(i) } },
      h('div', { class: 'ow-step__head' },
        h('span', { class: 'overline' }, t('ow.f.step', { n: i + 1 })),
        h('span', { class: 'ow-step__btns' },
          btn(`ow-up-${i}`, 'arrow-up', t('ow.f.up', { n: i + 1 }), () => move(i, -1), i === 0),
          btn(`ow-down-${i}`, 'arrow-down', t('ow.f.down', { n: i + 1 }), () => move(i, 1), i === n - 1),
          btn(`ow-remove-${i}`, 'trash', t('ow.f.remove', { n: i + 1 }), () => remove(i), n === 1))),
      select(`ow-effort-${i}`, t('ow.f.effort', { n: i + 1 }), EFFORTS.map((e) => [e, effortLabel(draft.sport, e)]), st.effort,
        (v) => {
          st.effort = v;
          renderTotal();
        }),
      h('div', { class: 'ow-step__line' },
        lengthIn,
        select(`ow-unit-${i}`, t('ow.f.lengthKind', { n: i + 1 }),
          [['time', t('ow.f.min')], ['distance', units === 'imperial' ? t('ow.f.mi') : t('ow.f.km')]], kindOfLength, (v) => {
            if (v === 'time') {
              st.sec = 300;
              st.m = null;
            } else {
              st.m = units === 'imperial' ? Math.round(MI) : 1000;
              st.sec = null;
            }
            renderSteps();
          })),
      h('div', { class: 'ow-step__line' },
        select(`ow-target-${i}`, t('ow.f.target', { n: i + 1 }), targetOpts, targetKind, (v) => {
          st.hr = v.startsWith('z') ? Number(v.slice(1)) : null;
          st.pace = v === 'pace' ? (draft.sport === 'walk' ? 600 : 360) : null;
          st.kmh = v === 'speed' ? 25 : null;
          renderSteps();
        }),
        targetIn));
  };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= draft.steps.length) return;
    [draft.steps[i], draft.steps[j]] = [draft.steps[j], draft.steps[i]];
    renderSteps(`ow-${d < 0 ? 'up' : 'down'}-${j}`);
  };
  const remove = (i) => {
    if (draft.steps.length <= 1) return;
    draft.steps.splice(i, 1);
    renderSteps('ow-add');
  };
  const renderTotal = () => {
    const w = validateOutdoorWorkout({ ...draft, name: draft.name || 'x' });
    totalEl.textContent = w ? outdoorWorkoutMeta(w, units) : '';
  };
  const renderSteps = (focusFk = null) => {
    stepsEl.replaceChildren(h('ol', { class: 'ow-step-list' }, draft.steps.map(stepRow)));
    renderTotal();
    if (focusFk) (body.querySelector(`[data-fk="${focusFk}"]:not([disabled])`) ?? body.querySelector('[data-fk="ow-add"]'))
      ?.focus?.({ preventScroll: true });
  };
  const addBtn = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'ow-add' }, onClick: () => {
    if (draft.steps.length >= OUTDOOR_WORKOUT_LIMITS.steps) return;
    draft.steps.push(plainStep(draft.steps[draft.steps.length - 1]));
    renderSteps(`ow-effort-${draft.steps.length - 1}`);
  } }, icon('plus'), t('ow.f.add'));
  const repeatBtn = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'ow-repeat' }, onClick: () => {
    const n = draft.steps.length;
    if (n < 2 || n + 2 > OUTDOOR_WORKOUT_LIMITS.steps) return;
    draft.steps.push(plainStep(draft.steps[n - 2]), plainStep(draft.steps[n - 1]));
    renderSteps('ow-repeat');
  } }, icon('refresh'), t('ow.f.repeat'));
  const body = h('div', { class: 'ow-edit' },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'ow-name' }, t('ow.f.name')), nameIn),
    h('div', { class: 'seg ow-sport', role: 'group', 'aria-label': t('out.sport.label') }, sportBtns),
    totalEl,
    stepsEl,
    h('div', { class: 'ow-edit__more' }, addBtn, repeatBtn),
    h('p', { class: 'ow-note' }, t('ow.f.note')),
    // 3.1.1: send it as saved (the share sheet, else the link copied)
    workout && h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'ow-share' },
      onClick: () => {
        import('./share.js').then((m) => m.shareOutdoor(ctx, ownOutdoor(ctx).find((w) => w.id === workout.id) ?? workout))
          .catch((err) => console.warn('[outdoor workouts] share', err));
      } }, icon('share'), t('ow.f.share')));
  let close = () => {};
  const start = JSON.stringify(draft);
  const save = async () => {
    const name = draft.name.trim();
    if (!name) {
      ctx.ui?.toast?.(t('ow.f.needName'), { kind: 'warn' });
      nameIn.focus();
      return;
    }
    const w = validateOutdoorWorkout({ ...draft, name, source: 'custom' });
    if (!w) {
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    try {
      await ctx.library.update((lib) => {
        const list = Array.isArray(lib.outdoor) ? lib.outdoor.filter((x) => x?.id !== w.id) : [];
        const at = (lib.outdoor ?? []).findIndex((x) => x?.id === w.id);
        if (at >= 0) list.splice(at, 0, w);
        else list.unshift(w);
        lib.outdoor = list.slice(0, OUTDOOR_WORKOUT_LIMITS.own);
      });
    } catch (err) {
      console.warn('[outdoor workouts] save', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    close('saved');
    ctx.ui?.toast?.(t('ow.saved', { name: w.name }));
    onSaved?.(w);
  };
  const del = async () => {
    const ok = await (ctx.ui?.confirm ?? ctx.dom.confirm)({ title: t('ow.f.deleteAsk', { name: draft.name || workout.name }),
      body: usedInText(ctx, 'outdoor', workout.id), okText: t('ow.f.delete'), danger: true });
    if (!ok) return;
    let at = -1;
    let gone = null;
    try {
      await ctx.library.update((lib) => {
        at = (lib.outdoor ?? []).findIndex((x) => x?.id === draft.id);
        gone = lib.outdoor?.[at] ?? null;
        lib.outdoor = (lib.outdoor ?? []).filter((x) => x?.id !== draft.id);
      });
    } catch (err) {
      console.warn('[outdoor workouts] delete', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    close('saved');
    ctx.ui?.toast?.(t('ow.deleted'), !gone ? {} : { action: { label: t('common.undo'), onClick: () => {   // 4.17.0: as the others
      ctx.library.update((lib) => {
        const list = (lib.outdoor ?? []).filter((x) => x?.id !== gone.id);
        if (list.length >= OUTDOOR_WORKOUT_LIMITS.own) return;
        list.splice(at, 0, gone);
        lib.outdoor = list;
      }).catch((err) => console.warn('[outdoor workouts] not restored', err));
    } } });
  };
  const actions = [
    workout && h('button', { class: 'btn btn--text btn--danger', type: 'button', dataset: { fk: 'ow-delete' },
      onClick: del }, icon('trash'), t('ow.f.delete')),
    h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ow-save' }, onClick: save }, t('common.save')),
  ].filter(Boolean);
  renderSteps();
  close = openForm(ctx, body, { title: t(workout ? 'ow.f.titleEdit' : 'ow.f.titleNew'), cls: 'sheet--ow-edit',
    actions, initialFocus: workout ? null : nameIn }, { changes: () => (JSON.stringify(draft) === start ? null : {}) });
  return close;
}
