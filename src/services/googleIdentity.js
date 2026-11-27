// Google Identity Services (GIS) loader: "Sign in with Google" button + One Tap, FedCM-enabled.
// The browser only obtains Google's signed ID token and forwards it to OUR server, which verifies the signature,
// audience, expiry and single-use nonce before any session is issued. No Google secret ever ships to the client.

import { api } from './cashierApi';

const GSI_SRC = 'https://accounts.google.com/gsi/client';
let loadPromise = null;
let clientIdPromise = null;

/**
 * Google blocks OAuth inside embedded WebViews (Capacitor/Electron) and on non-http(s) origins,
 * so the button is only offered where it can actually work.
 */
export function isGoogleSignInSupported() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!/^https?:$/.test(window.location?.protocol || '')) return false;
  try {
    if (window.Capacitor?.isNativePlatform?.()) return false;
  } catch {
    /* ignore */
  }
  if (/\bElectron\//.test(navigator.userAgent || '')) return false;
  return true;
}

/** Resolves the public Web OAuth client ID configured on the server (null when Google sign-in is off). */
export function getGoogleClientId() {
  if (!clientIdPromise) {
    clientIdPromise = api
      .authProviders()
      .then((d) => (d?.providers?.google?.enabled && d.providers.google.clientId ? String(d.providers.google.clientId) : null))
      .catch(() => {
        clientIdPromise = null; // retry next time (transient network error)
        return null;
      });
  }
  return clientIdPromise;
}

export function loadGoogleIdentity() {
  if (typeof window !== 'undefined' && window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    const done = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google sign-in failed to load.')));
    let script = document.querySelector(`script[src="${GSI_SRC}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = GSI_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const timer = setTimeout(() => reject(new Error('Google sign-in timed out.')), 12000);
    script.addEventListener('load', () => { clearTimeout(timer); done(); }, { once: true });
    script.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Google sign-in is blocked or unreachable.')); }, { once: true });
  }).catch((e) => {
    loadPromise = null;
    throw e;
  });
  return loadPromise;
}

/**
 * (Re)initialises GIS with a fresh single-use server nonce. GIS keeps one global config, so the latest call wins;
 * we re-initialise after every attempt because each nonce can only be redeemed once.
 */
export async function initGoogleIdentity({ clientId, nonce, onCredential }) {
  const gsi = await loadGoogleIdentity();
  gsi.initialize({
    client_id: clientId,
    nonce,
    callback: (resp) => onCredential?.(resp?.credential || null, resp?.select_by || null),
    auto_select: false,
    cancel_on_tap_outside: true,
    context: 'signin',
    ux_mode: 'popup',
    itp_support: true,
    use_fedcm_for_prompt: true,
    use_fedcm_for_button: true,
  });
  return gsi;
}

export function renderGoogleButton(gsi, el, { width = 320, text = 'continue_with' } = {}) {
  if (!gsi || !el) return;
  el.innerHTML = '';
  gsi.renderButton(el, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    shape: 'pill',
    text,
    logo_alignment: 'left',
    width: Math.round(Math.min(400, Math.max(200, width))),
  });
}

export function promptGoogleOneTap(gsi) {
  try {
    gsi?.prompt();
  } catch {
    /* One Tap is best-effort (may be suppressed by the browser or user settings) */
  }
}

export function cancelGoogleOneTap() {
  try {
    window.google?.accounts?.id?.cancel?.();
  } catch {
    /* ignore */
  }
}

/** Google's recommended sign-out hygiene: stop One Tap from auto-selecting the account after logout. */
export function disableGoogleAutoSelect() {
  try {
    window.google?.accounts?.id?.disableAutoSelect?.();
  } catch {
    /* ignore */
  }
}
