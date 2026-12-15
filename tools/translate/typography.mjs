// French and German typography for texts typed in the translation page (tools/translate/), the rules tests/i18n.test.mjs
// holds the dictionaries to (UX_SPEC §7.41): French puts U+202F before ; ! ? and inside « », U+00A0 before : and %;
// German quotes with „…“. Web addresses are left as they are. Pure: the page and the Node scripts share it.

const NNBSP = '\u202F';
const NBSP = '\u00A0';

function fixFrench(s) {
  return s
    .replace(/[ \u00A0]+([;!?])/g, `${NNBSP}$1`)
    .replace(/([^\s\u202F\u00A0({\]])([;!?])(?=\s|$)/g, `$1${NNBSP}$2`)
    .replace(/[ \u202F]+([:%])/g, `${NBSP}$1`)
    .replace(/«[ \u00A0\u202F]*/g, `«${NNBSP}`)
    .replace(/[ \u00A0\u202F]*»/g, `${NNBSP}»`)
    .replace(/"([^"\n]+)"/g, `«${NNBSP}$1${NNBSP}»`)
    .replace(/“([^”\n]+)”/g, `«${NNBSP}$1${NNBSP}»`)
    .replace(/(\w)'(\w)/g, '$1’$2');
}

function fixGerman(s) {
  return s.replace(/"([^"\n]+)"/g, '„$1“').replace(/“([^”\n]+)”/g, '„$1“').replace(/«\s?([^»\n]+?)\s?»/g, '„$1“');
}

/**
 * A text with its language's typography set right (English unchanged).
 * @param {string} lang 'en' | 'de' | 'fr'
 * @param {string} text
 */
export function fixTypography(lang, text) {
  const s = String(text);
  if (lang !== 'fr' && lang !== 'de') return s;
  const fix = lang === 'fr' ? fixFrench : fixGerman;
  return s.split(/(https?:\/\/\S+)/).map((part, i) => (i % 2 ? part : fix(part))).join('');
}
