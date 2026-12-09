// Accounts and cloud sync (3.10, ARCHITECTURE §12): Momentum's Supabase project and its Google sign-in client. All
// three values are public by design — they ship in every copy of the page. What keeps each person's data private is
// the database's row-level security (supabase/schema.sql). Never put a secret here: no service_role or secret key,
// no database password, no Google client secret.

export const CLOUD = Object.freeze({
  url: 'https://urunpkdgzehguruwrfyl.supabase.co',   // project "momentum", Central EU (Frankfurt)
  key: 'sb_publishable_JqzwXfF0V6XMLxspreZ4iA_A9BW1bjZ',   // the publishable key
  // the Web OAuth client of Google Cloud project momentum-517221: Chrome's button, and the audience Android's sheet asks for
  googleClientId: '503141817307-38dpba8q2cv58or0l2ical45ug3nm7ts.apps.googleusercontent.com',
  // A code by email needs Supabase to send one: its built-in mailer only sends a link, so this stays off until the
  // project has its own SMTP and a template with {{ .Token }} (ARCHITECTURE §12).
  emailCodes: false,
});

/** Whether this copy of Momentum has a cloud project to sign in to. @param {{ url?: string, key?: string }} [c] */
export function cloudReady(c = CLOUD) {
  return typeof c?.url === 'string' && /^https:\/\/[^/]+$/.test(c.url.replace(/\/+$/, '')) && typeof c?.key === 'string'
    && c.key.length > 20;
}
