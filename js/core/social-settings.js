// settings.health.social (4.12.0, ARCHITECTURE §10 D76): what somebody shares by itself, per kind, and whether cheers show.
// One cloud doc, 'settings:health.social'. Import-free: js/core/settings.js reads it while it loads (health-settings.js).

/** What can be shared; each has its own default audience in the settings. */
export const SHARED_KINDS = Object.freeze(['session', 'achievement', 'goal']);

/** Nothing is ever shared by itself before somebody chose it: every kind starts at "only me". */
export const SOCIAL_DEFAULTS = Object.freeze({ session: 'me', achievement: 'me', goal: 'me', cheers: true });
/** The audiences a default can have (a chosen person is picked for one share only). */
export const DEFAULT_AUDIENCES = Object.freeze(['me', 'friends', 'followers', 'all']);

/** @param {unknown} raw @returns {{ session: string, achievement: string, goal: string, cheers: boolean }} */
export function validateSocial(raw) {
  const s = raw !== null && typeof raw === 'object' ? raw : {};
  const out = { cheers: s.cheers !== false };
  for (const k of SHARED_KINDS) out[k] = DEFAULT_AUDIENCES.includes(s[k]) ? s[k] : 'me';
  return { session: out.session, achievement: out.achievement, goal: out.goal, cheers: out.cheers };
}
