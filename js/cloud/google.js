// Chrome's "Sign in with Google" (3.10, ARCHITECTURE §12): Google Identity Services draws Google's own button and hands
// the page an ID token for js/cloud/auth.js (no redirect, no client secret). Its script comes from accounts.google.com
// and is loaded only when the sign-in sheet opens — the one script Momentum takes from another site, and only for this.
// The Android app does not use it (Google refuses it inside an app's web view): the bridge op auth.google opens
// Android's own sheet instead (js/ui/account.js picks).

export const GSI_SRC = 'https://accounts.google.com/gsi/client';

let loading = null;

/**
 * Load Google Identity Services once. @param {{ doc?: Document, win?: Window, timeoutMs?: number }} [opts]
 * @returns {Promise<object>} google.accounts.id
 */
export function loadGoogle({ doc = globalThis.document, win = globalThis, timeoutMs = 15000 } = {}) {
  const ready = () => win.google?.accounts?.id ?? null;
  if (ready()) return Promise.resolve(ready());
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = doc.createElement('script');
      const fail = (why) => {
        clearTimeout(timer);
        loading = null;
        script.remove();
        reject(new Error(why));
      };
      const timer = setTimeout(() => fail('Google sign-in did not load'), timeoutMs);
      script.src = GSI_SRC;
      script.async = true;
      script.onload = () => {
        clearTimeout(timer);
        if (ready()) resolve(ready());
        else fail('Google sign-in is missing');
      };
      script.onerror = () => fail('Google sign-in could not load');
      doc.head.append(script);
    });
  }
  return loading;
}

/**
 * Draw Google's button into `el`; a tap and a chosen account call onToken(idToken).
 * @param {HTMLElement} el
 * @param {{ clientId: string, nonce: string, onToken: (idToken: string) => void, onError?: (err: Error) => void,
 *   dark?: boolean, locale?: string, width?: number }} opts nonce: the hashed nonce (js/cloud/auth.js makeNonce)
 */
export async function renderGoogleButton(el, { clientId, nonce, onToken, onError = () => {}, dark = true, locale,
  width = 300 }) {
  const id = await loadGoogle();
  id.initialize({
    client_id: clientId,
    nonce,
    callback: (answer) => {
      if (typeof answer?.credential === 'string' && answer.credential) onToken(answer.credential);
      else onError(new Error('Google sent no sign-in'));
    },
    auto_select: false,
    cancel_on_tap_outside: true,
    context: 'signin',
    ux_mode: 'popup',
    itp_support: true,
    use_fedcm_for_button: true,
  });
  el.replaceChildren();
  id.renderButton(el, { type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large',
    text: 'continue_with', shape: 'pill', logo_alignment: 'left', width: Math.round(width), locale });
}
