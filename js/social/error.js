// What went wrong on the friends' side (4.12.0, D76): a short code the page has words for (soc.err.<code>).

export class SocialError extends Error {
  /** @param {string} code 'offline', 'gone', 'limit', 'link', 'taken'… (supabase/social-1.sql raises 'soc:<code>') */
  constructor(code, cause) {
    super(code, cause ? { cause } : undefined);
    this.name = 'SocialError';
    this.code = code;
  }
}
