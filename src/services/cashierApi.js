// Thin client for the server-authoritative back office. The browser only REQUESTS actions and renders results;
// it never computes balances, prices, outcomes or approvals.
//
// Session model (industry-standard split):
//   - short-lived bearer ACCESS token: kept in sessionStorage (per tab, never localStorage)
//   - long-lived REFRESH token: an HttpOnly + Secure + SameSite=Strict cookie the JS can never read; rotated on every
//     use with server-side reuse detection. On a new tab / browser restart we silently exchange it for a new access
//     token, so players stay signed in ("keep me signed in") without exposing a long-lived secret to scripts.

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE) || '';
const TOKEN_KEY = 'dc_api_session_v1';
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
  '/api/auth/step-up',
  '/api/auth/step-up/google',
]);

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
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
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
      // Access session expired: silently rotate the refresh cookie once, then replay the same request.
      if (!retried && !NO_RETRY_PATHS.has(path) && (await refreshSession())) {
        return request(method, path, body, { idempotencyKey: idemKey }, true);
      }
      sessionStore.set(null);
    }
    throw new ApiError(res.status, data.error?.code || 'ERROR', data.error?.message || 'Request failed.');
  }
  return data;
}

let refreshInFlight = null;
/**
 * Exchanges the HttpOnly refresh cookie for a fresh access session (single-flight per tab).
 * Resolves to the server payload, or null when there is no valid saved sign-in.
 */
export function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: '{}',
        credentials: 'include',
      });
      let data = {};
      try { data = await res.json(); } catch {}
      if (res.ok && data.success !== false && data.token) {
        sessionStore.set(data.token);
        return data;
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

const setTokenFrom = (d) => {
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
  async register(payload) { return setTokenFrom(await request('POST', '/api/auth/register', payload)); },
  async login(payload) { return setTokenFrom(await request('POST', '/api/auth/login', payload)); },
  async logout() {
    try {
      await request('POST', '/api/auth/logout', {});
    } finally {
      sessionStore.set(null);
      // Google's sign-out hygiene: never let One Tap auto-select the account right after an explicit logout.
      try { if (typeof window !== 'undefined') window.google?.accounts?.id?.disableAutoSelect?.(); } catch {}
    }
  },
  stepUp: (password) => request('POST', '/api/auth/step-up', { password }),

  // Sign in with Google (the server verifies Google's ID token; the browser never decides validity)
  authProviders: () => request('GET', '/api/auth/providers'),
  googleNonce: () => request('POST', '/api/auth/google/nonce', {}),
  async googleSignIn(payload) { return setTokenFrom(await request('POST', '/api/auth/google', payload)); },
  async googleComplete(payload) { return setTokenFrom(await request('POST', '/api/auth/google/complete', payload)); },
  stepUpGoogle: (credential) => request('POST', '/api/auth/step-up/google', { credential }),

  me: () => request('GET', '/api/me'),
  geoStatus: () => request('GET', '/api/geo/status'),
  verifyGeo: ({ lat, lng, accuracy = null }) => request('POST', '/api/geo/verify', { lat, lng, accuracy }),
  dailyFree: () => request('POST', '/api/promo/daily', {}),
  selfExclude: (days) => request('POST', '/api/account/self-exclude', { days }),
  updateState: (state) => request('POST', '/api/account/state', { state }),
  ledger: () => request('GET', '/api/ledger'),

  packages: () => request('GET', '/api/payments/packages'),
  methods: () => request('GET', '/api/payments/methods'),
  createPayment: (p) => request('POST', '/api/payments/intents', p, { idempotent: true }),
  payment: (id) => request('GET', `/api/payments/intents/${encodeURIComponent(id)}`),
  cancelPayment: (id) => request('POST', `/api/payments/intents/${encodeURIComponent(id)}/cancel`, {}),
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
  redemptions: () => request('GET', '/api/redemptions'),
  cancelRedemption: (id) => request('POST', `/api/redemptions/${encodeURIComponent(id)}/cancel`, {}),

  spin: (p, idempotencyKey = null) =>
    request('POST', '/api/game/spin', p, { idempotent: !idempotencyKey, idempotencyKey }),
  gameState: () => request('GET', '/api/game/state'),
  resolveBonus: (id, payload = {}) => request('POST', `/api/game/bonus/${encodeURIComponent(id)}/resolve`, payload),
  seed: () => request('GET', '/api/game/seed'),
  rotateSeed: () => request('POST', '/api/game/seed/rotate', {}),
  spinHistory: () => request('GET', '/api/game/history'),
  verifySpin: (id) => request('GET', `/api/game/verify/${encodeURIComponent(id)}`),
  missions: () => request('GET', '/api/missions'),
  claimMission: (payload) => request('POST', '/api/missions/claim', payload),

  admin: {
    get: (path) => request('GET', `/api/admin/${path}`),
    post: (path, body) => request('POST', `/api/admin/${path}`, body || {}),
  },
};
