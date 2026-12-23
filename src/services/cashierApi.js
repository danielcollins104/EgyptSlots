// Thin client for the server-authoritative back office. The browser / native app only REQUESTS actions and renders results;
// it never computes balances, prices, outcomes or approvals.
//
// Session model (industry-standard split):
//   - short-lived bearer ACCESS token: kept in sessionStorage (per tab / app launch, never localStorage)
//   - long-lived REFRESH token:
//       * Web: an HttpOnly + Secure + SameSite=Strict cookie the JS can never read
//       * Native Android/iOS (Capacitor): encrypted in Android Keystore / iOS Keychain via capacitor-secure-storage-plugin
//     Rotated on every use with server-side reuse detection. On a new tab / app restart we silently exchange it for a
//     new access token, so players stay signed in ("keep me signed in") without exposing a long-lived secret in localStorage.

export function isNativeCapacitor() {
  try {
    return typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

const ENV_API_BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE) || '';
const API_BASE = ENV_API_BASE || (isNativeCapacitor() ? 'https://oopsiwon.com' : '');
const TOKEN_KEY = 'dc_api_session_v1';
const NATIVE_REFRESH_KEY = 'dc_native_refresh_token_v1';

// Endpoints that must never trigger the automatic refresh-and-retry loop.
const NO_RETRY_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/google',
  '/api/auth/google/complete',
  '/api/auth/google/nonce',
  '/api/auth/providers',
  '/api/auth/passkey/login/options',
  '/api/auth/passkey/login/verify',
  '/api/auth/step-up',
  '/api/auth/step-up/google',
]);

async function getNativeRefreshToken() {
  if (!isNativeCapacitor()) return null;
  try {
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    const res = await SecureStoragePlugin.get({ key: NATIVE_REFRESH_KEY });
    return res?.value || null;
  } catch {
    return null;
  }
}

async function setNativeRefreshToken(token) {
  if (!isNativeCapacitor()) return;
  try {
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    if (token) {
      await SecureStoragePlugin.set({ key: NATIVE_REFRESH_KEY, value: String(token) });
    } else {
      await SecureStoragePlugin.remove({ key: NATIVE_REFRESH_KEY }).catch(() => {});
    }
  } catch {
    /* ignore */
  }
}

const notifyAuthChanged = () => {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dc-api-auth-changed', { detail: { hasSession: Boolean(sessionStore.get()) } }));
    }
  } catch {}
};

export const sessionStore = {
  get() {
    try { return sessionStorage.getItem(TOKEN_KEY) || null; } catch { return null; }
  },
  set(token) {
    try { token ? sessionStorage.setItem(TOKEN_KEY, token) : sessionStorage.removeItem(TOKEN_KEY); } catch {}
    notifyAuthChanged();
  },
  subscribe(cb) {
    if (typeof window === 'undefined') return () => {};
    const handler = (e) => cb(e.detail);
    window.addEventListener('dc-api-auth-changed', handler);
    return () => window.removeEventListener('dc-api-auth-changed', handler);
  },
};

const newKey = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(method, path, body, { idempotent = false, idempotencyKey = null } = {}, retried = false) {
  const headers = { Accept: 'application/json' };
  const token = sessionStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // Pin the idempotency key BEFORE the first attempt so a refresh-and-retry can never double-apply an action.
  const idemKey = idempotencyKey || (idempotent ? newKey() : null);
  if (idemKey) headers['Idempotency-Key'] = idemKey;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server.');
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok || data.success === false) {
    if (res.status === 401 && data.error?.code === 'AUTH_REQUIRED') {
      // Access session expired: silently rotate the refresh token once, then replay the same request.
      if (!retried && !NO_RETRY_PATHS.has(path) && (await refreshSession())) {
        return request(method, path, body, { idempotencyKey: idemKey }, true);
      }
      sessionStore.set(null);
    }
    throw new ApiError(res.status, data.error?.code || 'ERROR', data.error?.message || 'Request failed.', data.error?.details || null);
  }
  return data;
}

let refreshInFlight = null;
/**
 * Exchanges the HttpOnly refresh cookie (Web) or Keychain/Keystore refresh token (Native) for a fresh access session.
 * Resolves to the server payload, or null when there is no valid saved sign-in.
 */
export function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const native = isNativeCapacitor();
      let payload = {};
      if (native) {
        const storedRt = await getNativeRefreshToken();
        if (!storedRt) return null;
        payload = { client: 'native', refreshToken: storedRt };
      }
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });
      let data = {};
      try { data = await res.json(); } catch {}
      if (res.ok && data.success !== false && data.token) {
        if (native && data.refreshToken) {
          await setNativeRefreshToken(data.refreshToken);
        }
        sessionStore.set(data.token);
        return data;
      }
      if (native && res.status === 401) {
        await setNativeRefreshToken(null);
      }
      return null;
    } catch {
      return null;
    } finally {
      setTimeout(() => { refreshInFlight = null; }, 0);
    }
  })();
  return refreshInFlight;
}

const withNativeFlag = (payload = {}) => (isNativeCapacitor() ? { ...payload, client: 'native' } : payload);

const setTokenFrom = async (d) => {
  if (isNativeCapacitor() && d?.refreshToken) {
    await setNativeRefreshToken(d.refreshToken);
  }
  if (d?.token) sessionStore.set(d.token);
  return d;
};

export const api = {
  hasSession: () => Boolean(sessionStore.get()),
  /** Restores a persistent sign-in on boot. Returns true when an access session is available. */
  async restoreSession() {
    if (sessionStore.get()) return true;
    return Boolean(await refreshSession());
  },
  async register(payload) { return setTokenFrom(await request('POST', '/api/auth/register', withNativeFlag(payload))); },
  async login(payload) { return setTokenFrom(await request('POST', '/api/auth/login', withNativeFlag(payload))); },
  async logout() {
    try {
      const native = isNativeCapacitor();
      const rt = native ? await getNativeRefreshToken() : null;
      await request('POST', '/api/auth/logout', native && rt ? { client: 'native', refreshToken: rt } : {});
    } finally {
      await setNativeRefreshToken(null);
      sessionStore.set(null);
      // Google's sign-out hygiene: never let One Tap / native Credential Manager auto-select right after logout.
      try { if (typeof window !== 'undefined') window.google?.accounts?.id?.disableAutoSelect?.(); } catch {}
      if (isNativeCapacitor()) {
        try {
          const { SocialLogin } = await import('@capgo/capacitor-social-login');
          await SocialLogin.logout({ provider: 'google' });
        } catch {}
      }
    }
  },
  stepUp: (password) => request('POST', '/api/auth/step-up', { password }),

  // Sign in with Google (the server verifies Google's ID token; the browser/app never decides validity)
  authProviders: () => request('GET', '/api/auth/providers'),
  googleNonce: () => request('POST', '/api/auth/google/nonce', {}),
  async googleSignIn(payload) { return setTokenFrom(await request('POST', '/api/auth/google', withNativeFlag(payload))); },
  async googleComplete(payload) { return setTokenFrom(await request('POST', '/api/auth/google/complete', withNativeFlag(payload))); },
  stepUpGoogle: (credential) => request('POST', '/api/auth/step-up/google', { credential }),

  // WebAuthn Passkeys (Immediate Quick Sign-In, Conditional Autofill, Explicit Button & Conditional Create)
  passkeyLoginOptions: () => request('POST', '/api/auth/passkey/login/options', {}),
  async passkeyLoginVerify(credential) {
    return setTokenFrom(await request('POST', '/api/auth/passkey/login/verify', withNativeFlag(credential)));
  },
  passkeyRegisterOptions: (payload = {}) => request('POST', '/api/auth/passkey/register/options', payload),
  passkeyRegisterVerify: (credential) => request('POST', '/api/auth/passkey/register/verify', credential),
  listPasskeys: () => request('GET', '/api/auth/passkeys'),
  deletePasskey: (id) => request('DELETE', `/api/auth/passkeys/${encodeURIComponent(id)}`),

  me: () => request('GET', '/api/me'),
  geoStatus: () => request('GET', '/api/geo/status'),
  verifyGeo: ({ lat, lng, accuracy = null }) => request('POST', '/api/geo/verify', { lat, lng, accuracy }),
  dailyFree: () => request('POST', '/api/promo/daily', {}),
  selfExclude: (days) => request('POST', '/api/account/self-exclude', { days }),
  updateState: (state) => request('POST', '/api/account/state', { state }),
  ledger: () => request('GET', '/api/ledger'),

  packages: () => request('GET', '/api/payments/packages'),
  methods: () => request('GET', '/api/payments/methods'),
  savedCards: () => request('GET', '/api/payments/saved-cards'),
  setDefaultSavedCard: (id) => request('POST', `/api/payments/saved-cards/${encodeURIComponent(id)}/default`, {}),
  removeSavedCard: (id) => request('DELETE', `/api/payments/saved-cards/${encodeURIComponent(id)}`),
  createPayment: (p) => request('POST', '/api/payments/intents', p, { idempotent: true }),
  payment: (id) => request('GET', `/api/payments/intents/${encodeURIComponent(id)}`),
  syncPayment: (id) => request('POST', `/api/payments/intents/${encodeURIComponent(id)}/sync`, {}),
  cancelPayment: (id) => request('POST', `/api/payments/intents/${encodeURIComponent(id)}/cancel`, {}),
  chargeCardIntent: (id, payload) => request('POST', `/api/payments/intents/${encodeURIComponent(id)}/charge`, payload),
  chargePayment: (id, sourceId, verificationToken = null) =>
    request('POST', `/api/payments/intents/${encodeURIComponent(id)}/charge`, {
      sourceId,
      ...(verificationToken ? { verificationToken } : {}),
    }),
  payments: () => request('GET', '/api/payments/intents'),

  redemptionMethods: () => request('GET', '/api/redemptions/methods'),
  destinations: () => request('GET', '/api/redemptions/destinations'),
  addDestination: (p) => request('POST', '/api/redemptions/destinations', p),
  removeDestination: (id) => request('DELETE', `/api/redemptions/destinations/${encodeURIComponent(id)}`),
  redeem: (p) => request('POST', '/api/redemptions', p, { idempotent: true }),
  redeemToEmbeddedWallet: (p) => request('POST', '/api/redemptions/embedded', p, { idempotent: true }),
  redemptions: () => request('GET', '/api/redemptions'),
  cancelRedemption: (id) => request('POST', `/api/redemptions/${encodeURIComponent(id)}/cancel`, {}),

  // Embedded Crypto Wallet, Auto-Top-Up On-Ramp, 2-Tap Checkout & Off-Ramp
  cryptoWallet: () => request('GET', '/api/crypto-wallet'),
  provisionCryptoWallet: () => request('POST', '/api/crypto-wallet/provision', {}),
  setPreferredCoin: (asset) => request('POST', '/api/crypto-wallet/preference', { asset }),
  walletRecovery: () => request('GET', '/api/crypto-wallet/recovery'),
  quoteWalletCheckout: (p) => request('POST', '/api/crypto-wallet/quote', p),
  checkoutWithWallet: (p) => request('POST', '/api/crypto-wallet/checkout', p, { idempotent: true }),
  onRampOptions: () => request('GET', '/api/onramp/options'),
  signMoonPayUrl: (p) => request('POST', '/api/onramp/moonpay/sign', p),
  quoteOnRamp: (p) => request('POST', '/api/onramp/quote', p),
  createOnRampOrder: (p) => request('POST', '/api/onramp/orders', p, { idempotent: true }),
  onRampOrders: () => request('GET', '/api/onramp/orders'),
  onRampOrder: (id) => request('GET', `/api/onramp/orders/${encodeURIComponent(id)}`),
  syncOnRampOrder: (id) => request('POST', `/api/onramp/orders/${encodeURIComponent(id)}/sync`, {}),
  createOffRampOrder: (p) => request('POST', '/api/offramp/orders', p, { idempotent: true }),
  offRampOrders: () => request('GET', '/api/offramp/orders'),

  spin: (p, idempotencyKey = null) =>
    request('POST', '/api/game/spin', p, { idempotent: !idempotencyKey, idempotencyKey }),
  claimLast50Boost: () => request('POST', '/api/game/last50-boost', {}),
  gameState: () => request('GET', '/api/game/state'),
  resolveBonus: (id, payload = {}) => request('POST', `/api/game/bonus/${encodeURIComponent(id)}/resolve`, payload),
  stepBonus: (id, payload = {}) => request('POST', `/api/game/bonus/${encodeURIComponent(id)}/step`, payload),
  seed: () => request('GET', '/api/game/seed'),
  rotateSeed: () => request('POST', '/api/game/seed/rotate', {}),
  spinHistory: () => request('GET', '/api/game/history'),
  verifySpin: (id) => request('GET', `/api/game/verify/${encodeURIComponent(id)}`),
  jackpotState: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.betGC) qs.set('betGC', String(params.betGC));
    if (params.betSC) qs.set('betSC', String(params.betSC));
    const q = qs.toString();
    return request('GET', `/api/jackpots/state${q ? `?${q}` : ''}`);
  },
  jackpotHistory: (limit = 25) => request('GET', `/api/jackpots/history?limit=${encodeURIComponent(limit)}`),
  missions: () => request('GET', '/api/missions'),
  claimMission: (payload) => request('POST', '/api/missions/claim', payload),
  upgradeRoyalPass: () => request('POST', '/api/missions/royal-pass/upgrade', {}),
  buyAnkhShield: () => request('POST', '/api/missions/buy-shield', {}),
  unlockCosmetic: (cosmeticId) => request('POST', '/api/missions/cosmetics/unlock', { cosmeticId }),
  ascendRelicPrestige: () => request('POST', '/api/missions/relic-prestige', {}),
  claimOverflowChest: () => request('POST', '/api/missions/overflow-chest', {}),

  // Responsible Gambling (server-enforced limits), W-9/OFAC Compliance & CCPA/VCDPA Privacy
  getRgLimits: () => request('GET', '/api/rg/limits'),
  setRgLimits: (payload) => request('POST', '/api/rg/limits', payload),
  getComplianceStatus: () => request('GET', '/api/compliance/status'),
  submitW9: (payload) => request('POST', '/api/compliance/w9', payload),
  exportPrivacyData: () => request('GET', '/api/privacy/export'),
  submitPrivacyRequest: (payload) => request('POST', '/api/privacy/request', payload),
  listPrivacyRequests: () => request('GET', '/api/privacy/requests'),

  admin: {
    get: (path) => request('GET', `/api/admin/${path}`),
    post: (path, body) => request('POST', `/api/admin/${path}`, body || {}),
  },
};
