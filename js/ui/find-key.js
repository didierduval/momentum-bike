// The keys that open the search on a computer (4.6, ARCHITECTURE §10 D69), for js/app.js and ./search.js. Pure.

/**
 * Whether a key press asks for the search: "/" outside a field (wherever the keyboard has it), Ctrl+K or ⌘K anywhere.
 * @param {KeyboardEvent|object} e
 */
export function isFindKey(e) {
  if (!e || e.defaultPrevented || e.repeat || e.altKey || e.isComposing) return false;
  if (e.ctrlKey !== e.metaKey) return !e.shiftKey && String(e.key).toLowerCase() === 'k';
  return e.key === '/' && !e.ctrlKey && !e.target?.closest?.('input, textarea, select, [contenteditable]');
}
