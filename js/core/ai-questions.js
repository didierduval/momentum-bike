// The coach's ready questions (4.0, docs/health/coach.md): which ones are offered at this hour, as keys of `ai.q.*`. A file of
// its own, so the Today tile loads nothing else of the coach. Pure.

/** The ready questions, the first one fitting the time of day (also the Today tile's). @param {number} now */
export function readyQuestions(now) {
  const h = new Date(now).getHours();
  return h < 11 ? ['week', 'today', 'protein', 'tomorrow'] : h < 17 ? ['protein', 'week', 'tomorrow', 'rest'] : ['tomorrow', 'protein', 'week', 'rest'];
}
