// The UI language of Momentum (2.2, PLAN §1.3 F1/H2, UX §7.41): English, French or German. settings.language holds
// the rider's choice ('auto' | 'en' | 'fr' | 'de'); js/app.js mirrors it into localStorage `momentum.lang` so that the
// next launch reads it synchronously, before any string is drawn (format.js picks its locale at import, strings.js
// loads the dictionary with a top-level await). 'auto' follows the phone's first language when it is French or
// German, else English. Node (the tests) always runs in English.

export const LANGS = Object.freeze(['en', 'fr', 'de']);
export const LANG_CHOICES = Object.freeze(['auto', 'en', 'fr', 'de']);
export const LANG_KEY = 'momentum.lang';
/** Date and number locale per UI language: day-first English, and the decimal comma in French and German. */
export const LOCALE_TAG = Object.freeze({ en: 'en-GB', fr: 'fr-FR', de: 'de-DE' });

/** The phone's language among ours: 'fr' / 'de' when its first language is one of them, else 'en'. */
export function phoneLang(languages) {
  const first = String((languages ?? [])[0] ?? '').toLowerCase();
  const base = first.split(/[-_]/)[0];
  return base === 'fr' || base === 'de' ? base : 'en';
}

/** The language a choice means on this phone. */
export function resolveLang(choice, languages) {
  return LANGS.includes(choice) ? choice : phoneLang(languages);
}

function phoneLanguages() {
  const nav = globalThis.navigator;
  return nav?.languages?.length ? Array.from(nav.languages) : [nav?.language ?? 'en'];
}

/** The stored choice (the mirror), 'auto' when none or storage is blocked. */
export function storedChoice() {
  try {
    const v = globalThis.localStorage?.getItem(LANG_KEY);
    return LANG_CHOICES.includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** The language of this launch: a page served over http(s) reads the mirror and the phone; anything else is English. */
export function bootLang() {
  try {
    const proto = String(globalThis.location?.protocol ?? '');
    if (typeof document === 'undefined' || !proto.startsWith('http')) return 'en';
    return resolveLang(storedChoice(), phoneLanguages());
  } catch {
    return 'en';
  }
}
