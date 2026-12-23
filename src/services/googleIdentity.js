// Google Sign-In adapter for BOTH Web (Google Identity Services button + One Tap, FedCM) and
// Native Android / iOS apps (@capgo/capacitor-social-login -> Android Credential Manager & iOS GoogleSignIn SDK).
//
// In both environments the client only obtains Google's signed ID token (`credential` / `idToken`) bound to a
// single-use server nonce and forwards it to OUR backend, which verifies the RS256 signature, audience, expiry
// and nonce before any session is issued. No Google secret ever ships to the client.

import { api, isNativeCapacitor } from './cashierApi';

const GSI_SRC = 'https://accounts.google.com/gsi/client';
let loadPromise = null;
let configPromise = null;
let nativeInitKey = null;

export function getCapacitorPlatform() {
  try {
    return (typeof window !== 'undefined' && window.Capacitor?.getPlatform?.()) || 'web';
  } catch {
    return 'web';
  }
}

export function isWebGoogleSignInSupported() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (isNativeCapacitor()) return false;
  if (!/^https?:$/.test(window.location?.protocol || '')) return false;
  if (/\bElectron\//.test(navigator.userAgent || '')) return false;
  return true;
}

export function isGoogleSignInSupported() {
  return isNativeCapacitor() || isWebGoogleSignInSupported();
}

/**
 * Resolves the public OAuth client IDs configured on the server:
 *   `{ enabled, clientId (Web / Android webClientId), iosClientId }`
 */
export function getGoogleProviderConfig() {
  if (!configPromise) {
    configPromise = api
      .authProviders()
      .then((d) => {
        const g = d?.providers?.google;
        if (!g?.enabled || !g.clientId) return null;
        return {
          clientId: String(g.clientId),
          iosClientId: g.iosClientId ? String(g.iosClientId) : null,
        };
      })
      .catch(() => {
        configPromise = null; // retry next time on transient network error
        return null;
      });
  }
  return configPromise;
}

export async function getGoogleClientId() {
  const cfg = await getGoogleProviderConfig();
  return cfg?.clientId || null;
}

/**
 * Prewarms provider config + GIS script in the background so Google Sign-In renders
 * instantaneously with zero layout shift when the user opens sign-in or sees One Tap.
 */
export async function preloadGoogleIdentity() {
  if (!isGoogleSignInSupported()) return null;
  const cfg = await getGoogleProviderConfig();
  if (!cfg?.clientId) return null;
  if (isWebGoogleSignInSupported()) {
    loadGoogleIdentity().catch(() => {});
  }
  return cfg;
}

/**
 * Native Android (Google Credential Manager) & iOS (GoogleSignIn SDK) one-tap login via @capgo/capacitor-social-login.
 * Binds a fresh single-use server nonce into Google's ID token and returns the signed `idToken`.
 */
export async function triggerNativeGoogleSignIn() {
  const cfg = await getGoogleProviderConfig();
  if (!cfg?.clientId) throw new Error('Google sign-in is not configured on the server.');
  const platform = getCapacitorPlatform();
  if (platform === 'ios' && !cfg.iosClientId) {
    throw new Error('iOS Google sign-in requires GOOGLE_IOS_CLIENT_ID to be configured.');
  }

  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  const initKey = `${cfg.clientId}|${cfg.iosClientId || ''}`;
  if (nativeInitKey !== initKey) {
    await SocialLogin.initialize({
      google: {
        webClientId: cfg.clientId,
        ...(cfg.iosClientId
          ? { iOSClientId: cfg.iosClientId, iOSServerClientId: cfg.clientId }
          : {}),
        mode: 'online',
        // Avoid AuthorizationClient hang on stock Capacitor BridgeActivity; we only need the signed idToken.
        skipAuthOnlyAuthorizationAfterSignIn: true,
      },
    });
    nativeInitKey = initKey;
  }

  const { nonce } = await api.googleNonce();
  const res = await SocialLogin.login({
    provider: 'google',
    options: {
      nonce,
      filterByAuthorizedAccounts: false,
    },
  });

  const idToken = res?.result?.idToken;
  if (!idToken) {
    throw new Error('Google sign-in did not return an ID token.');
  }
  return idToken;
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
 * (Re)initialises Web GIS with a fresh single-use server nonce and FedCM enabled.
 * `autoSelect: true` enables effortless 1-tap returning-player login (safely disabled on logout via `disableAutoSelect()`).
 */
export async function initGoogleIdentity({ clientId, nonce, onCredential, autoSelect = true, context = 'signin' }) {
  const gsi = await loadGoogleIdentity();
  gsi.initialize({
    client_id: clientId,
    nonce,
    callback: (resp) => onCredential?.(resp?.credential || null, resp?.select_by || null),
    auto_select: Boolean(autoSelect),
    cancel_on_tap_outside: true,
    context,
    ux_mode: 'popup',
    itp_support: true,
    use_fedcm_for_prompt: true,
    use_fedcm_for_button: true,
  });
  return gsi;
}

/**
 * Non-blocking lobby FedCM Google One Tap prompt for signed-out visitors.
 * Automatically signs returning Google players back in without opening a modal.
 */
export async function triggerLobbyGoogleOneTap({ onCredential, autoSelect = true } = {}) {
  if (!isWebGoogleSignInSupported()) return false;
  try {
    const cfg = await getGoogleProviderConfig();
    if (!cfg?.clientId) return false;
    const { nonce } = await api.googleNonce();
    const gsi = await initGoogleIdentity({
      clientId: cfg.clientId,
      nonce,
      autoSelect,
      context: 'signin',
      onCredential: (credential) => {
        if (credential) onCredential?.(credential);
      },
    });
    promptGoogleOneTap(gsi);
    return true;
  } catch {
    return false;
  }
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
