// Consent for health data on the server (4.14, ARCHITECTURE §10 D78 and §12.5, UX §7.86). Under the GDPR (art. 9)
// health data may be kept on the server only with the person's explicit consent: the sign-in sheet's tick gives it,
// who signed in before 4.14 is asked once, Settings › Account takes it back.
// The decision belongs to the account: Supabase Auth's user metadata keeps `health_consent` { v, given, withdrawn }
// (ISO times; the later of the two decides), so every device of the account follows it. Every sync round asks first
// (check(), called by js/cloud/sync.js): a decision made on this device goes to the account unless the account holds a
// later one, then the account's decision is kept here, and the round goes on only while consent is given.
// Taken back, or refused when asked: no device syncs any more and the account's copy on the server is deleted — by each
// device that learns of it, once for each withdrawal, so that a round still running elsewhere leaves nothing behind —;
// each device keeps its own data. Given again, each device joins the account afresh (js/cloud/sync.js join()).
// This device's copy lives in kv 'consent': never in a backup, gone with Settings › Delete all data. Pure helpers are
// exported for the tests; createConsent() touches nothing until it is called.

/** The kv key of this device's copy. */
export const CONSENT_KV = 'consent';
/** The key of the account's user metadata that holds the decision. */
export const CONSENT_FIELD = 'health_consent';
/** The version of what is agreed to (the tick's line and the privacy page it links): a later one asks again. */
export const CONSENT_VERSION = 1;

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const isTime = (v) => typeof v === 'string' && ISO_RE.test(v) && Number.isFinite(Date.parse(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A decision as it should look ({ v, given, withdrawn }: ISO times, either may be null but not both), or null.
 * @param {unknown} rec
 * @returns {{ v: number, given: string|null, withdrawn: string|null }|null}
 */
export function validConsent(rec) {
  if (!isObj(rec) || !Number.isInteger(rec.v) || rec.v < 1) return null;
  const given = isTime(rec.given) ? rec.given : null;
  const withdrawn = isTime(rec.withdrawn) ? rec.withdrawn : null;
  return given === null && withdrawn === null ? null : { v: rec.v, given, withdrawn };
}

/** The time (ms) of a decision's latest step; -Infinity when there is none. @param {unknown} rec */
export function decidedAt(rec) {
  const r = validConsent(rec);
  if (!r) return -Infinity;
  return Math.max(r.given ? Date.parse(r.given) : -Infinity, r.withdrawn ? Date.parse(r.withdrawn) : -Infinity);
}

/**
 * What a decision says: 'given' (health data may be kept on the server), 'withdrawn' (taken back, or refused when
 * asked), 'ask' (nothing decided, or consent to an older version of the text).
 * @param {unknown} rec @param {number} [version]
 * @returns {'given'|'withdrawn'|'ask'}
 */
export function consentState(rec, version = CONSENT_VERSION) {
  const r = validConsent(rec);
  if (!r) return 'ask';
  if (r.given === null || (r.withdrawn !== null && Date.parse(r.withdrawn) >= Date.parse(r.given))) return 'withdrawn';
  return r.v >= version ? 'given' : 'ask';
}

/**
 * Whether sync runs on what this device knows: given, or not heard yet ('unknown': the next round asks the account
 * first). Settings › Account shows the Sync row then. @param {string} state
 */
export const consentSyncs = (state) => state === 'given' || state === 'unknown';

/**
 * The decision after one more step: `on` gives consent, otherwise it is taken back; the other step's time stays. The
 * step is always later than the last one, also on a clock that went back.
 * @param {unknown} rec the decision so far @param {boolean} on @param {number} nowMs
 */
export function decide(rec, on, nowMs) {
  const r = validConsent(rec);
  const at = new Date(Math.max(Math.floor(nowMs), decidedAt(r) + 1)).toISOString();
  return on ? { v: CONSENT_VERSION, given: at, withdrawn: r?.withdrawn ?? null }
    : { v: CONSENT_VERSION, given: r?.given ?? null, withdrawn: at };
}

/** The decision an account holds: a user of Supabase Auth (its user_metadata), or null. @param {unknown} user */
export function consentOfUser(user) {
  return validConsent(isObj(user) && isObj(user.user_metadata) ? user.user_metadata[CONSENT_FIELD] : null);
}

/**
 * This device's copy as it should look, or null: whose it is, the decision known here, whether the account has it
 * (false: made here, still to be sent) and the withdrawal this device has acted on (`cleared`).
 * @param {unknown} c
 * @returns {{ user: string, rec: object|null, sent: boolean, cleared: string|null }|null}
 */
export function validCopy(c) {
  if (!isObj(c) || typeof c.user !== 'string' || !c.user) return null;
  return { user: c.user, rec: validConsent(c.rec), sent: c.sent !== false, cleared: isTime(c.cleared) ? c.cleared : null };
}

/**
 * The consent of the account signed in on this device.
 * @param {{ auth: { user(): ({ id: string }|null), request(path: string, opts?: object): Promise<any> },
 *   kv: { get: Function, set: Function, delete: Function }, now?: () => number,
 *   onChange?: (state: string) => void }} opts onChange: a decision made here, or a new one heard from the account
 */
export function createConsent({ auth, kv, now = Date.now, onChange = () => {} }) {
  let copy = null;
  let loading = null;
  let writing = Promise.resolve();

  const signedIn = () => auth.user()?.id ?? null;
  const mine = () => {
    const id = signedIn();
    return id && copy?.user === id ? copy : null;
  };
  const tell = () => {
    try {
      onChange(api.state());
    } catch (err) {
      console.error('[consent] change listener failed', err);
    }
  };
  /** Keep a copy (in memory at once, then in kv, writes in order). */
  const keep = (next) => {
    copy = next;
    writing = writing.then(() => kv.set(CONSENT_KV, next, { durability: 'strict' }))
      .catch((err) => console.warn('[consent] not stored', err));
    return writing;
  };
  /** A decision made here, for the account `userId`: the next sync round sends it. */
  const step = (on, userId) => {
    if (!userId) return Promise.resolve();
    const base = copy?.user === userId ? copy : null;
    const done = keep({ user: userId, rec: decide(base?.rec ?? null, on, now()), sent: false, cleared: base?.cleared ?? null });
    tell();
    return done;
  };

  const api = {
    /** Read this device's copy once (later calls share it). */
    load() {
      loading ??= (async () => {
        try {
          copy = validCopy(await kv.get(CONSENT_KV, null));
        } catch (err) {
          console.warn('[consent] copy not readable', err);
          copy = null;
        }
      })();
      return loading;
    },

    /**
     * For the person signed in: 'given' | 'withdrawn' | 'ask' | 'unknown' (this device has not heard from the account
     * yet: before the first sync round, or offline since the update).
     */
    state() {
      const c = mine();
      return c ? consentState(c.rec) : 'unknown';
    },

    /** The decision known here ({ v, given, withdrawn }) for the person signed in, or null. */
    record() {
      const rec = mine()?.rec ?? null;
      return rec ? { ...rec } : null;
    },

    /** Consent given here now (the sign-in sheet's tick, the consent sheet). @param {string} [userId] */
    give(userId = signedIn()) {
      return step(true, userId);
    },

    /** Consent taken back here now: this device stops at once, the others at their next round. @param {string} [userId] */
    withdraw(userId = signedIn()) {
      return step(false, userId);
    },

    /**
     * The start of every sync round: a decision made here goes to the account unless it holds a later one; then the
     * account's decision is the one kept here. `clear`: taken back, and this device has not yet deleted the account's
     * copy and reset its sync for that withdrawal (then cleared()). 4.17.1 `missed`: given again before this device
     * heard of the withdrawal, so the account was emptied without it: it only resets its sync (then cleared()).
     * @param {{ id: string }} user
     * @returns {Promise<{ state: 'given'|'withdrawn'|'ask', clear: boolean, missed: boolean, withdrawn: string|null }>}
     */
    async check(user) {
      await api.load();
      const id = user?.id ?? null;
      if (!id) return { state: 'ask', clear: false, missed: false, withdrawn: null };
      const before = api.state();
      let rec = consentOfUser(await auth.request('/auth/v1/user', { method: 'GET' }));
      const here = copy?.user === id ? copy : null;   // read after the call: a decision made meanwhile counts
      if (here && !here.sent && here.rec && decidedAt(here.rec) > decidedAt(rec)) {
        // 4.17.1: a withdrawal this device has not heard of stays in the account: it emptied it, for every device (missed)
        const own = rec?.withdrawn && !(Date.parse(here.rec.withdrawn) >= Date.parse(rec.withdrawn))
          ? { ...here.rec, withdrawn: rec.withdrawn } : here.rec;
        const answer = await auth.request('/auth/v1/user', { method: 'PUT', body: { data: { [CONSENT_FIELD]: own } } });
        rec = consentOfUser(answer) ?? own;
      }
      if (copy !== here && copy?.user === id && !copy.sent) {   // decided again during the calls: the next round sends it
        return { state: consentState(copy.rec), clear: false, missed: false, withdrawn: null };
      }
      const cleared = here?.cleared ?? null;
      await keep({ user: id, rec, sent: true, cleared });
      const state = consentState(rec);
      if (state !== before) tell();
      const missed = state === 'given' && rec.withdrawn !== null && rec.withdrawn !== cleared;
      const withdrawn = state === 'withdrawn' || missed ? rec.withdrawn : null;
      return { state, clear: state === 'withdrawn' && withdrawn !== null && withdrawn !== cleared, missed, withdrawn };
    },

    /**
     * The account's copy is deleted (4.17.1 or was, when missed) and this device's sync reset for the withdrawal of `withdrawn`.
     * @param {string} userId @param {string} withdrawn
     */
    async cleared(userId, withdrawn) {
      if (copy?.user !== userId || !isTime(withdrawn)) return;
      await keep({ ...copy, cleared: withdrawn });
    },
  };
  return api;
}
