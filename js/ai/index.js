// ctx.ai (4.0, ARCHITECTURE §10 D62, docs/health/README.md): the app's AI features behind one small door, whoever answers
// (Claude or Gemini, with the rider's own API key kept on this device). Base version: nobody answers yet — ready() is
// false, so the screens show no AI button. The contract the trackers build on:
//   ready()                        a key is on this device and the rider is an adult
//   load()                         read the key (js/app.js, before the first page); later changes emit 'ai'
//   meal({ text, image, signal })  → { items: [{ name, amount, unit: 'g'|'ml', n }], note }  a meal in words or a photo;
//                                  n: { kcal, protein, carbs, fat, fiber, sugar, salt } for that amount (null: unknown)
//   label({ kind: 'food', image, signal })        → { name, per: 100, unit: 'g'|'ml', n }    a nutrition table's photo
//   label({ kind: 'supplement', image, signal })  → { name, dose, unit }                     a pack's photo (DOSE_UNITS)
//   errorText(err)                 what to tell the rider, in their language
// image: a Blob (a photo; made smaller before it is sent). A refusal rejects with err.code: 'off' | 'key' | 'quota' |
// 'network' | 'busy' | 'refused' | 'unreadable' | 'aborted'.

import { t } from '../ui/strings.js';

/** @param {{ getSettings: () => object, kv: object, emit: (type: string, payload?: object) => void }} deps */
export function createAi(deps) {
  const off = async () => {
    throw Object.assign(new Error('AI is not set up'), { code: 'off' });
  };
  return { ready: () => false, load: async () => {}, meal: off, label: off, errorText: () => t('err.generic') };
}
