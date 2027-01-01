import { AppError, bad } from './ledger.js';
import { extractEdgeGeo } from './geo.js';

/** Fixed-window in-memory limiter. */
export class RateLimiter {
  constructor() { this.buckets = new Map(); }
  hit(key, limit, windowMs) {
    const now = Date.now();
    const b = this.buckets.get(key);
    if (!b || now > b.reset) { this.buckets.set(key, { n: 1, reset: now + windowMs }); return true; }
    b.n++;
    if (this.buckets.size > 50000) this.buckets.clear();
    return b.n <= limit;
  }
}

/**
 * Paths that MUST stay 404 (closed legacy / client-influenced credit paths).
 */
export const LEGACY_BLOCKED = new Set([
  '/api/wallet',
  '/api/balance/set',
  '/api/admin/adjust-balance',
  '/api/redemptions/update',
  '/api/orders/update',
  '/api/provably-fair/rotate',
  '/api/crypto/verify',
  '/api/verify-crypto-tx',
]);

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

/** Minimal RFC 6265 cookie-header parser (first occurrence wins). */
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    let v = part.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

/**
 * Runtime-agnostic HTTP API router for the server-authoritative casino back office.
 * Zero `node:sqlite`, `node:fs`, or legacy SecurityServer imports — runs identically
 * inside Cloudflare Durable Objects and Node.js.
 */
export class FinanceApiRouter {
  constructor({ finance, fallback = null }) {
    this.f = finance;
    this.fallback = fallback;
    this.limiter = new RateLimiter();
    this.routes = [];
    this._define();
  }

  _r(method, pattern, opts, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, opts, handler });
  }

  _cors(headers) {
    const origin = headers.origin || headers.Origin;
    const allowed = [...this.f.config.corsOrigins, ...(this.f.config.session?.nativeOrigins || [])];
    const out = { ...SECURITY_HEADERS, Vary: 'Origin' };
    if (origin && allowed.includes(origin)) {
      out['Access-Control-Allow-Origin'] = origin;
      out['Access-Control-Allow-Credentials'] = 'true';
      out['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
      out['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Idempotency-Key';
      out['Access-Control-Max-Age'] = '600';
    }
    return out;
  }

  /** Serialises the HttpOnly refresh cookie. `value === null` clears it. */
  _refreshCookie(value, maxAgeSeconds = 0) {
    const s = this.f.config.session || {};
    const name = s.refreshCookieName || 'dc_rt';
    const parts = [`${name}=${value === null ? '' : value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${value === null ? 0 : Math.max(0, Math.floor(maxAgeSeconds))}`];
    if (s.cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }

  async handleRequest(method, rawPath, headers = {}, body = '', _env = {}, ctx = {}) {
    const qIdx = String(rawPath || '').indexOf('?');
    const path = qIdx >= 0 ? rawPath.slice(0, qIdx) : String(rawPath || '');
    const query = qIdx >= 0 ? Object.fromEntries(new URLSearchParams(rawPath.slice(qIdx + 1))) : (ctx.query || {});
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const outHeaders = this._cors(h);
    const ip = ctx.ip || 'unknown';
    let cookieOut = null;
    const withCookie = (hdrs) => (cookieOut ? { ...hdrs, 'Set-Cookie': cookieOut } : hdrs);
    const reply = (status, payload) => ({ status, headers: withCookie(outHeaders), body: payload });
    if (method === 'OPTIONS') return { status: 204, headers: outHeaders, body: null };
    let route = null;

    try {
      route = this.routes.find((r) => r.method === method && r.re.test(path));
      if (!route) {
        if (LEGACY_BLOCKED.has(path) || !this.fallback) {
          return reply(404, { success: false, error: { code: 'NOT_FOUND', message: 'Not found.' } });
        }
        return this.fallback(method, rawPath, headers, body, _env, ctx);
      }

      const cls = route.opts.limit || 'general';
      const [limit, win] = { auth: [10, 60000], refresh: [30, 60000], webhook: [300, 60000], spin: [8, 1000], general: [180, 60000] }[cls];
      if (!this.limiter.hit(`${cls}:${ip}`, limit, win)) throw new AppError(429, 'RATE_LIMITED', 'Too many requests.');

      const rawBody = typeof body === 'string' ? body : JSON.stringify(body || {});
      let json = {};
      // Cookie-authenticated routes always require JSON so cross-site form posts are impossible (forces CORS preflight).
      if (route.opts.requireJson && !String(h['content-type'] || '').toLowerCase().startsWith('application/json')) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'JSON required.');
      }
      if (method === 'POST' && !route.opts.raw && rawBody.length > 0) {
        if (!String(h['content-type'] || '').toLowerCase().startsWith('application/json')) throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'JSON required.');
        try { json = JSON.parse(rawBody); } catch { throw bad('INVALID_JSON', 'Malformed JSON.'); }
        if (json === null || typeof json !== 'object' || Array.isArray(json)) throw bad('INVALID_JSON', 'JSON object required.');
      }

      const m = route.re.exec(path);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const authz = String(h.authorization || '');
      const token = authz.startsWith('Bearer ') ? authz.slice(7).trim() : null;
      const cookies = parseCookies(h.cookie);

      const ctxObj = {
        f: this.f, params, query, body: json, rawBody, headers: h, ip, token, cookies,
        userAgent: h['user-agent'] || null,
        idem: h['idempotency-key'] || json.idempotencyKey,
        // Native app (Capacitor WebView origin) that explicitly asked to keep its refresh token in OS secure storage.
        // Browsers cannot forge Origin, so script on the website can never switch itself into this mode.
        nativeClient: json.client === 'native' && (this.f.config.session?.nativeOrigins || []).includes(h.origin),
        refreshCookieValue: cookies[this.f.config.session?.refreshCookieName || 'dc_rt'] || null,
        setRefreshCookie: (refresh) => {
          if (!refresh?.refreshToken) return;
          const secs = (Date.parse(refresh.refreshExpiresAt) - Date.now()) / 1000;
          cookieOut = this._refreshCookie(refresh.refreshToken, secs);
        },
        clearRefreshCookie: () => { cookieOut = this._refreshCookie(null); },
      };
      // Delivers a refresh token: HttpOnly cookie for browsers, response body for native apps (stored in Keychain/Keystore).
      ctxObj.deliverRefresh = (refresh, out) => {
        if (!refresh?.refreshToken) return out;
        if (ctxObj.nativeClient) return { ...out, refreshToken: refresh.refreshToken, refreshExpiresAt: refresh.refreshExpiresAt };
        ctxObj.setRefreshCookie(refresh);
        return out;
      };
      ctxObj.presentedRefreshToken = ctxObj.nativeClient && typeof json.refreshToken === 'string' ? json.refreshToken : ctxObj.refreshCookieValue;
      const edgeGeo = extractEdgeGeo({ ctxGeo: ctx.geo, headers: h, trustProxy: Boolean(this.f.config.trustProxy) });
      if (route.opts.auth) {
        const a = this.f.accounts.authenticate(token, route.opts.role || null);
        ctxObj.user = a.user;
        ctxObj.session = a.session;
        if (route.opts.stepUp) this.f.accounts.requireStepUp(a.session);
      } else if (route.opts.optionalAuth && token) {
        try {
          const a = this.f.accounts.authenticate(token, null);
          ctxObj.user = a.user;
          ctxObj.session = a.session;
        } catch {
          // Invalid or expired optional token on public route -> proceed unauthenticated
        }
      }
      const deviceGeo = ctxObj.session?.token_hash ? this.f.accounts.getSessionGeo(ctxObj.session.token_hash) : null;
      ctxObj.geo = { edgeGeo, deviceGeo };
      const data = await route.handler(ctxObj);
      return reply(200, { success: true, ...data });
    } catch (e) {
      // A dead/stolen refresh token must not linger in the browser.
      if (route?.opts?.refresh && e instanceof AppError && e.status === 401) cookieOut = this._refreshCookie(null);
      if (e instanceof AppError) {
        return {
          status: e.status,
          headers: withCookie(outHeaders),
          body: { success: false, error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } },
        };
      }
      console.error(`[API ERROR] ${method} ${path}:`, e?.stack || e);
      return { status: 500, headers: outHeaders, body: { success: false, error: { code: 'INTERNAL', message: 'Internal error.' } } };
    }
  }

  _define() {
    const P = { auth: true };
    const S = { auth: true, role: 'SUPPORT' };
    const F = { auth: true, role: 'FINANCE' };
    const FS = { auth: true, role: 'FINANCE', stepUp: true };
    const AS = { auth: true, role: 'ADMIN', stepUp: true };

    /** Issues the persistent refresh cookie for players who chose "keep me signed in" (the default). */
    const finishLogin = (c, out) => {
      let result = { ...out, geo: c.f.accounts.getJurisdictionStatus(out.user, c.geo) };
      if (out?.token && out.user?.role === 'PLAYER' && c.body.remember !== false) {
        result = c.deliverRefresh(c.f.accounts.issueRefreshToken(out.user.id, { ip: c.ip, userAgent: c.userAgent }), result);
      }
      return result;
    };
    /** Verifies a Google credential server-side and burns its single-use nonce. */
    const verifyGoogle = async (c) => {
      const claims = await c.f.google.verify(c.body.credential);
      if (!c.f.accounts.consumeAuthNonce(claims.nonce, 'google')) {
        throw new AppError(401, 'GOOGLE_NONCE_INVALID', 'Google sign-in expired. Please try again.');
      }
      return claims;
    };

    this._r('GET', '/api/health', {}, () => ({ status: 'healthy', version: '4.1.0-ledger' }));

    // Geo sensors (Cloudflare Edge GeoIP + GPS Coordinate Verification)
    this._r('GET', '/api/geo/status', { optionalAuth: true }, ({ f, user, geo }) => ({
      geo: f.accounts.getJurisdictionStatus(user || null, geo),
      blockedStates: f.config.compliance.blockedStates,
    }));
    this._r('POST', '/api/geo/verify', { optionalAuth: true }, ({ f, session, user, body, geo, ip }) =>
      f.accounts.verifyGeoCoordinates({
        session: session || null,
        user: user || null,
        lat: body.lat,
        lng: body.lng,
        accuracy: body.accuracy ?? null,
        edgeGeo: geo?.edgeGeo || null,
        ip,
      })
    );

    // Auth
    this._r('POST', '/api/auth/register', { limit: 'auth' }, (c) => finishLogin(c, c.f.accounts.register(c.body, c.ip)));
    this._r('POST', '/api/auth/login', { limit: 'auth' }, (c) => finishLogin(c, c.f.accounts.login(c.body, c.ip)));
    this._r('POST', '/api/auth/logout', { optionalAuth: true }, ({ f, token, presentedRefreshToken, clearRefreshCookie }) => {
      if (token) f.accounts.logout(token);
      if (presentedRefreshToken) f.accounts.revokeRefreshToken(presentedRefreshToken);
      clearRefreshCookie();
      return {};
    });
    this._r('POST', '/api/auth/step-up', { ...P, limit: 'auth' }, ({ f, token, body }) => f.accounts.stepUp(token, body.password));

    // Persistent sessions: rotate the refresh token (HttpOnly cookie on web, Keychain/Keystore on native) -> fresh access session.
    this._r('POST', '/api/auth/refresh', { limit: 'refresh', requireJson: true, refresh: true }, (c) => {
      if (!c.presentedRefreshToken) throw new AppError(401, 'REFRESH_MISSING', 'No saved sign-in on this device.');
      const out = c.f.accounts.rotateRefreshToken(c.presentedRefreshToken, { ip: c.ip, userAgent: c.userAgent });
      const { refresh, ...rest } = out;
      return c.deliverRefresh(refresh, { ...rest, geo: c.f.accounts.getJurisdictionStatus(out.user, c.geo) });
    });

    // Sign in with Google (Google Identity Services button + One Tap) & WebAuthn Passkeys
    this._r('GET', '/api/auth/providers', {}, ({ f }) => ({
      providers: {
        google: f.google.publicConfig(),
        passkeys: { enabled: true },
      },
      persistentSessions: true,
    }));
    this._r('POST', '/api/auth/google/nonce', { limit: 'refresh' }, ({ f }) => {
      if (!f.google.enabled) throw new AppError(503, 'GOOGLE_DISABLED', 'Google sign-in is not configured.');
      return f.accounts.issueAuthNonce('google');
    });
    this._r('POST', '/api/auth/google', { limit: 'auth' }, async (c) => {
      const claims = await verifyGoogle(c);
      const out = c.f.accounts.googleSignIn(claims, c.ip);
      return out.token ? finishLogin(c, out) : out;
    });
    this._r('POST', '/api/auth/google/complete', { limit: 'auth' }, (c) => finishLogin(c, c.f.accounts.completeGoogleSignup(c.body, c.ip)));
    this._r('POST', '/api/auth/step-up/google', { ...P, limit: 'auth' }, async (c) => c.f.accounts.stepUpWithGoogle(c.session, c.user, await verifyGoogle(c)));

    // WebAuthn Passkeys (Immediate Quick Sign-In, Conditional Autofill, Explicit Sign-In & Conditional Create)
    this._r('POST', '/api/auth/passkey/login/options', { limit: 'refresh' }, ({ f, headers }) => ({
      options: f.passkeys.createLoginOptions({ origin: headers.origin || null, host: headers.host || null }),
    }));
    this._r('POST', '/api/auth/passkey/login/verify', { limit: 'auth' }, async (c) =>
      finishLogin(c, await c.f.passkeys.verifyLoginAssertion(c.body || {}, { ip: c.ip }))
    );
    this._r('POST', '/api/auth/passkey/register/options', P, ({ f, user, body, headers }) => ({
      options: f.passkeys.createRegisterOptions(user, {
        origin: headers.origin || null,
        host: headers.host || null,
        conditional: Boolean(body?.conditional),
      }),
    }));
    this._r('POST', '/api/auth/passkey/register/verify', P, async ({ f, user, body, ip }) =>
      f.passkeys.verifyRegisterAttestation(user, body || {}, { ip })
    );
    this._r('GET', '/api/auth/passkeys', P, ({ f, user }) => ({ passkeys: f.passkeys.listPasskeys(user.id) }));
    this._r('DELETE', '/api/auth/passkeys/:id', P, ({ f, user, params }) => f.passkeys.deletePasskey(user, params.id));
    this._r('GET', '/api/me', P, ({ f, user, geo }) => {
      const geoStatus = f.accounts.getJurisdictionStatus(user, geo);
      return {
        user: f.accounts.publicUser(user),
        balance: f.accounts.balance(user.id),
        canClaimDaily: f.accounts.canClaimDaily(user.id),
        dailyReward: f.accounts.dailyRewardInfo(user, geo),
        scPlayEnabled: Boolean(f.config.game.scPlayEnabled),
        scAllowed: Boolean(geoStatus.scAllowed),
        geo: geoStatus,
        storeMode: f.config.store.mode,
        entertainmentOnly: f.config.store.entertainmentOnly,
        redemptionsEnabled: Boolean(f.config.redemptions.enabled),
        blockedStates: f.config.compliance.blockedStates,
      };
    });
    this._r('GET', '/api/balance', P, ({ f, user }) => ({ balance: f.accounts.balance(user.id) }));
    this._r('GET', '/api/ledger', P, ({ f, user }) => ({ history: f.ledger.history(user.id, 100) }));
    this._r('POST', '/api/promo/daily', P, ({ f, user, geo }) => ({ granted: f.accounts.claimDaily(user, { geo }), balance: f.accounts.balance(user.id) }));
    this._r('POST', '/api/account/self-exclude', P, ({ f, user, body }) => f.accounts.selfExclude(user.id, Number(body.days)));
    this._r('POST', '/api/account/state', P, ({ f, user, body, ip }) => f.accounts.updateState(user, body.state, ip));

    // Cashier
    this._r('GET', '/api/payments/packages', { optionalAuth: true }, ({ f, user, geo }) => {
      const geoStatus = f.accounts.getJurisdictionStatus(user || null, geo);
      return {
        packages: f.payments.listPackages(),
        firstPurchaseOffer: f.payments.getFirstPurchaseOffer(user?.id || null),
        storeMode: f.config.store.mode,
        entertainmentOnly: f.config.store.entertainmentOnly,
        scPlayEnabled: Boolean(f.config.game.scPlayEnabled),
        scAllowed: Boolean(geoStatus.scAllowed),
        geo: geoStatus,
        redemptionsEnabled: Boolean(f.config.redemptions.enabled),
        blockedStates: f.config.compliance.blockedStates,
      };
    });
    this._r('GET', '/api/payments/methods', {}, ({ f }) => ({
      providers: f.payments.listMethods(),
      expressCheckout: f.payments.getExpressConfig(),
      crypto: f.gateway.options(),
      storeMode: f.config.store.mode,
      entertainmentOnly: f.config.store.entertainmentOnly,
    }));
    this._r('GET', '/api/payments/saved-cards', P, ({ f, user }) => ({
      cards: f.payments.listSavedCards(user.id),
    }));
    this._r('POST', '/api/payments/saved-cards/:id/default', P, ({ f, user, params }) =>
      f.payments.setDefaultSavedCard(user, params.id)
    );
    this._r('DELETE', '/api/payments/saved-cards/:id', P, async ({ f, user, params }) =>
      f.payments.removeSavedCard(user, params.id)
    );
    this._r('POST', '/api/create-checkout-session', { optionalAuth: true }, async ({ f, user, body, idem, geo }) => {
      const prov = f.payments.providers.get('stripe');
      if (!prov?.createCheckoutSession) {
        throw new AppError(503, 'PROVIDER_DISABLED', 'Stripe Checkout is not configured.');
      }
      if (user && body?.packageId) {
        const res = await f.payments.createIntent(
          user,
          {
            packageId: body.packageId,
            provider: 'stripe',
            method: body.method || 'payment_element',
            idempotencyKey: idem || `cs_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
          },
          { geo }
        );
        return {
          client_secret: res.clientAction?.clientSecret,
          sessionId: res.clientAction?.sessionId,
          intent: res.intent,
        };
      }
      const session = await prov.createCheckoutSession({
        user: user || null,
        mode: body?.mode || 'payment',
        method: body?.method || 'payment_element',
      });
      return { client_secret: session.client_secret };
    });
    this._r('POST', '/api/payments/intents', P, ({ f, user, body, idem, geo }) => f.payments.createIntent(user, { ...body, idempotencyKey: idem }, { geo }));
    this._r('GET', '/api/payments/intents', P, ({ f, user }) => ({ payments: f.payments.listForUser(user.id) }));
    this._r('GET', '/api/payments/intents/:id', P, ({ f, user, params }) => ({ payment: f.payments.publicIntent(f.payments.getIntentForUser(user.id, params.id)) }));
    this._r('POST', '/api/payments/intents/:id/cancel', P, ({ f, user, params }) => f.payments.cancelIntent(user, params.id));
    this._r('POST', '/api/payments/intents/:id/sync', { ...P, limit: 'refresh' }, async ({ f, user, params }) => f.payments.syncNowPaymentsIntentForUser(user, params.id));
    this._r('POST', '/api/payments/intents/:id/charge', P, async ({ f, user, params, body, ip }) => {
      if (body.paymentToken !== undefined || body.savedCardId !== undefined) {
        return f.payments.chargeCardIntent(user, params.id, {
          paymentToken: body.paymentToken ?? null,
          savedCardId: body.savedCardId ?? null,
          saveCard: Boolean(body.saveCard),
          cardMeta: body.cardMeta && typeof body.cardMeta === 'object' ? body.cardMeta : {},
          billing: body.billing && typeof body.billing === 'object' ? body.billing : {},
          ip,
        });
      }
      return f.payments.chargeWithSource(user, params.id, body.sourceId, body.verificationToken ?? null);
    });
    this._r('POST', '/api/payments/webhook/:provider', { raw: true, limit: 'webhook' }, async ({ f, params, rawBody, headers }) => f.payments.handleWebhook(params.provider, rawBody, headers));
    // Alias matching existing live Stripe Dashboard webhook endpoint (we_1UbKASLIneUSWpRrCHoezDmE)
    this._r('POST', '/api/webhooks/stripe', { raw: true, limit: 'webhook' }, async ({ f, rawBody, headers }) => f.payments.handleWebhook('stripe', rawBody, headers));

    // Embedded Crypto Wallet + Frictionless 2-Tap Checkout + On-Ramp / Off-Ramp
    this._r('GET', '/api/crypto-wallet', P, async ({ f, user, ip }) => ({ wallet: await f.embeddedWallet.getSummary(user, { autoProvision: true, ip }) }));
    this._r('POST', '/api/crypto-wallet/provision', P, async ({ f, user, ip }) => {
      await f.embeddedWallet.ensureWallet(user, { ip });
      return { wallet: await f.embeddedWallet.getSummary(user, { autoProvision: false }) };
    });
    this._r('POST', '/api/crypto-wallet/preference', P, ({ f, user, body }) => f.embeddedWallet.setPreferredAsset(user, body.asset));
    this._r('GET', '/api/crypto-wallet/recovery', { ...P, stepUp: true }, ({ f, user }) => ({ recovery: f.embeddedWallet.getRecoveryInfo(user) }));
    this._r('POST', '/api/crypto-wallet/quote', P, async ({ f, user, body, geo, ip }) => ({
      quote: await f.cryptoCheckout.quotePackage(user, body || {}, { geo, ip }),
    }));
    this._r('POST', '/api/crypto-wallet/checkout', P, async ({ f, user, body, idem, geo, ip }) =>
      f.cryptoCheckout.purchaseWithWallet(user, { ...body, idempotencyKey: idem }, { geo, ip })
    );

    // Fiat-to-Crypto On-Ramp (Buy Crypto inside the casino) & Crypto-to-Fiat Off-Ramp (Cash Out to Bank/Card)
    this._r('GET', '/api/onramp/options', {}, ({ f }) => ({ options: f.onOffRamp.getOptions() }));
    this._r('POST', '/api/onramp/moonpay/sign', P, ({ f, user, body }) => f.onOffRamp.signMoonPayOverlayUrl(user, body || {}));
    this._r('POST', '/api/onramp/quote', P, ({ f, body }) => ({ quote: f.onOffRamp.quoteBuy(body || {}) }));
    this._r('POST', '/api/onramp/orders', P, async ({ f, user, body, idem, geo, ip }) =>
      f.onOffRamp.createOnRampOrder(user, { ...body, idempotencyKey: idem }, { geo, ip })
    );
    this._r('GET', '/api/onramp/orders', P, ({ f, user }) => ({ orders: f.onOffRamp.listOnRampOrders(user.id) }));
    this._r('GET', '/api/onramp/orders/:id', P, ({ f, user, params }) => ({ order: f.onOffRamp.getOnRampOrderForUser(user.id, params.id) }));
    this._r('POST', '/api/onramp/orders/:id/sync', { ...P, limit: 'refresh' }, async ({ f, user, params }) => f.onOffRamp.syncOnRampOrder(user, params.id));
    this._r('POST', '/api/onramp/webhook/:provider', { raw: true, limit: 'webhook' }, async ({ f, params, rawBody, headers }) =>
      f.onOffRamp.handleOnRampWebhook(params.provider, rawBody, headers)
    );
    this._r('POST', '/api/offramp/orders', { ...P, stepUp: true }, async ({ f, user, body, idem, ip }) =>
      f.onOffRamp.createOffRampOrder(user, { ...body, idempotencyKey: idem }, { ip })
    );
    this._r('GET', '/api/offramp/orders', P, ({ f, user }) => ({ orders: f.onOffRamp.listOffRampOrders(user.id) }));
    this._r('POST', '/api/offramp/webhook/:provider', { raw: true, limit: 'webhook' }, async ({ f, params, rawBody, headers }) =>
      f.onOffRamp.handleOffRampWebhook(params.provider, rawBody, headers)
    );

    // Game (100% server-authoritative spins, progression, provably fair seeds & bonus sessions)
    this._r('GET', '/api/game/state', P, ({ f, user, geo }) => ({ state: f.spins.getGameState(user.id, { geo }) }));
    this._r('POST', '/api/game/reset-guardians', P, ({ f, user }) => ({ guardians: f.spins.resetGuardians(user.id) }));
    this._r('POST', '/api/game/spin', { ...P, limit: 'spin' }, ({ f, user, body, idem, geo }) => ({ spin: f.spins.spin(user, { ...body, idempotencyKey: idem }, { geo }) }));
    this._r('POST', '/api/game/last50-boost', P, ({ f, user, geo }) => f.spins.claimLast50Boost(user, { geo }));
    this._r('POST', '/api/game/bonus/:id/resolve', P, ({ f, user, params, body, geo }) => ({ bonus: f.spins.resolveBonus(user, params.id, body || {}, { geo }) }));
    this._r('POST', '/api/game/bonus/:id/step', P, ({ f, user, params, body, geo }) => ({ bonus: f.spins.stepBonus(user, params.id, body || {}, { geo }) }));
    this._r('GET', '/api/game/seed', P, ({ f, user }) => ({ commitment: f.spins.commitment(user.id) }));
    this._r('POST', '/api/game/seed/rotate', P, ({ f, user }) => f.spins.rotateSeed(user.id));
    this._r('GET', '/api/game/history', P, ({ f, user }) => ({ spins: f.spins.history(user.id) }));
    this._r('GET', '/api/game/verify/:id', P, ({ f, user, params }) => {
      const verification = f.spins.verifySpin(user.id, params.id);
      f.progression?.recordAchievementMetric(user.id, 'fairness_checks', 1, { mode: 'inc' });
      return { verification };
    });

    // Server-Authoritative 4-Tier Jackpots (Live Progressive Pools, Transparent Math & Winner History)
    this._r('GET', '/api/jackpots/state', { optionalAuth: true }, ({ f, query }) => ({
      jackpots: f.jackpots.getPublicState({
        betUnitsGC: query.betGC ? Number(query.betGC) : null,
        betUnitsSC: query.betSC ? Math.round(Number(query.betSC) * 100) : null,
      }),
    }));
    this._r('GET', '/api/jackpots/history', { optionalAuth: true }, ({ f, user, query }) => ({
      ...f.jackpots.getHistory({ userId: user?.id || null, limit: query.limit ? Number(query.limit) : 25 }),
    }));

    // Daily Missions, Story Trials, Weekly Grand Decrees, Royal Pass & Dynasty Boutique
    this._r('GET', '/api/missions', P, ({ f, user, geo }) => f.missions.getState(user, { geo }));
    this._r('POST', '/api/missions/claim', P, ({ f, user, body, geo }) => f.missions.claim(user, body || {}, { geo }));
    this._r('POST', '/api/missions/royal-pass/upgrade', P, ({ f, user, geo }) => f.missions.upgradeRoyalPass(user, { geo }));
    this._r('POST', '/api/missions/buy-shield', P, ({ f, user, geo }) => f.missions.buyAnkhShield(user, { geo }));
    this._r('POST', '/api/missions/cosmetics/unlock', P, ({ f, user, body, geo }) => f.missions.unlockCosmetic(user, body?.cosmeticId, { geo }));
    this._r('POST', '/api/missions/relic-prestige', P, ({ f, user, geo }) => f.missions.ascendRelicPrestige(user, { geo }));
    this._r('POST', '/api/missions/overflow-chest', P, ({ f, user, geo }) => f.missions.claimOverflowChest(user, { geo }));

    // Redemption center
    this._r('GET', '/api/redemptions/methods', {}, ({ f }) => ({ methods: f.redemptions.methods() }));
    this._r('GET', '/api/redemptions/destinations', P, ({ f, user }) => ({ destinations: f.redemptions.listDestinations(user.id) }));
    this._r('POST', '/api/redemptions/destinations', { ...P, stepUp: true }, ({ f, user, body, geo }) => f.redemptions.addDestination(user, body, { geo }));
    this._r('DELETE', '/api/redemptions/destinations/:id', P, ({ f, user, params }) => f.redemptions.removeDestination(user.id, params.id));
    this._r('POST', '/api/redemptions', P, ({ f, user, body, idem, geo }) => f.redemptions.request(user, { ...body, idempotencyKey: idem }, { geo }));
    this._r('POST', '/api/redemptions/embedded', P, async ({ f, user, body, idem, geo, ip }) =>
      f.redemptions.requestToEmbeddedWallet(user, { ...body, idempotencyKey: idem }, { geo, ip })
    );
    this._r('GET', '/api/redemptions', P, ({ f, user }) => ({ redemptions: f.redemptions.listForUser(user.id) }));
    this._r('POST', '/api/redemptions/:id/cancel', P, ({ f, user, params }) => ({ redemption: f.redemptions.cancel(user, params.id) }));
    this._r('GET', '/api/redemptions/mail-profile', P, ({ f, user }) => ({ profile: f.redemptions.getMailProfile(user.id) }));
    this._r('POST', '/api/redemptions/mail-profile', P, ({ f, user, body, geo }) => f.redemptions.saveMailProfile(user, body || {}, { geo }));
    this._r('GET', '/api/redemptions/mail-requests', P, ({ f, user }) => ({ requests: f.redemptions.listMailPayoutsForUser(user.id), profile: f.redemptions.getMailProfile(user.id) }));
    this._r('POST', '/api/redemptions/mail-requests', P, ({ f, user, body, idem, geo }) => f.redemptions.requestMailPayout(user, { ...(body || {}), idempotencyKey: idem }, { geo }));
    this._r('POST', '/api/redemptions/mail-requests/:id/cancel', P, ({ f, user, params }) => ({ request: f.redemptions.cancelMailPayout(user, params.id) }));
    this._r('POST', '/api/redemptions/webhook/nowpayments', { raw: true, limit: 'webhook' }, async ({ f, rawBody, headers }) => f.redemptions.handleNowPaymentsPayoutWebhook(rawBody, headers));

    // Responsible Gambling (server-enforced deposit/loss limits & session reminders)
    this._r('GET', '/api/rg/limits', P, ({ f, user }) => ({ limits: f.accounts.getRgLimits(user.id) }));
    this._r('POST', '/api/rg/limits', P, ({ f, user, body, ip }) => {
      const limits = f.accounts.setRgLimits(user.id, body || {}, ip);
      f.progression?.recordAchievementMetric(user.id, 'rg_configured', 1, { mode: 'max' });
      return { limits };
    });

    // Unified Progression, Player Profiles, Cosmetics, Onboarding & Achievements
    this._r('GET', '/api/progression/profile', P, ({ f, user }) => {
      f.lifecycle.touchPlayerActivity(user);
      return { profile: f.progression.getUnifiedProfileView(user) };
    });
    this._r('POST', '/api/progression/profile', P, ({ f, user, body }) => f.progression.updateProfile(user, body || {}));
    this._r('POST', '/api/progression/onboarding', P, ({ f, user, body, geo }) => {
      const res = f.progression.completeOnboardingStep(user, body || {}, { geo });
      if (res.onboardingCompleted) {
        f.analytics.trackEvent({
          eventId: `onboard_complete:${user.id}`,
          userId: user.id,
          eventName: 'tutorial_completed',
          category: 'onboarding',
          props: { stepsCount: res.stepsCompleted.length },
          essential: true,
        });
      }
      return res;
    });
    this._r('POST', '/api/progression/cosmetics/unlock', P, ({ f, user, body }) =>
      f.progression.unlockCosmeticWithGc(user, body?.cosmeticId)
    );
    this._r('GET', '/api/achievements', P, ({ f, user }) => f.progression.getAchievementsView(user.id));
    this._r('POST', '/api/achievements/:id/claim', P, ({ f, user, params, geo }) =>
      f.progression.claimAchievement(user, params.id, { geo })
    );

    // Server-Synced Collections (Sacred Relic Album)
    this._r('GET', '/api/collections', P, ({ f, user }) => ({ collections: f.progression.getCollectionsView(user.id) }));
    this._r('POST', '/api/collections/forge', P, ({ f, user, body }) => f.progression.forgeRelic(user, body?.relicId));
    this._r('POST', '/api/collections/:id/claim', P, ({ f, user, params, geo }) =>
      f.progression.claimCollectionReward(user, params.id, { geo })
    );

    // Centralized Reward Management Center
    this._r('GET', '/api/rewards', P, ({ f, user, geo }) => ({ rewards: f.rewards.getRewardCenterSummary(user, { geo }) }));
    this._r('POST', '/api/rewards/daily', P, ({ f, user, geo }) => f.rewards.claimDailyActivityReward(user, { geo }));
    this._r('POST', '/api/rewards/weekly', P, ({ f, user, geo }) => f.rewards.claimWeeklyActivityReward(user, { geo }));
    this._r('POST', '/api/rewards/welcome-back', P, ({ f, user, geo }) => f.rewards.claimWelcomeBackReward(user, { geo }));
    this._r('POST', '/api/rewards/promo', P, ({ f, user, body, geo }) => f.rewards.redeemPromoCode(user, body?.code, { geo }));

    // Modular Events & Community Challenges
    this._r('GET', '/api/events', { optionalAuth: true }, ({ f, user }) => ({ events: f.events.listEventsForUser(user || null) }));
    this._r('POST', '/api/events/:id/join', P, ({ f, user, params }) => {
      const res = f.events.joinEvent(user, params.id);
      f.analytics.trackEvent({
        eventId: `evt_join:${user.id}:${params.id}`,
        userId: user.id,
        eventName: 'event_joined',
        category: 'events',
        props: { eventId: params.id, eventType: res.event.type },
        essential: true,
      });
      return res;
    });
    this._r('POST', '/api/events/:id/contribute', P, ({ f, user, params }) => f.events.contributeCommunityCheckin(user, params.id));
    this._r('POST', '/api/events/:id/milestones/:milestoneId/claim', P, ({ f, user, params, geo }) =>
      f.events.claimMilestone(user, params.id, params.milestoneId, { geo })
    );
    this._r('POST', '/api/events/:id/community/claim', P, ({ f, user, params, geo }) =>
      f.events.claimCommunityReward(user, params.id, { geo })
    );
    this._r('GET', '/api/events/:id/leaderboard', { optionalAuth: true }, ({ f, user, params, query }) =>
      f.events.getEventLeaderboard(params.id, user?.id || null, query.limit)
    );

    // Social System (Friends, Cosmetic Gifting, Opt-In Leaderboards, Moderated Community Lounge)
    this._r('GET', '/api/social/friends', P, ({ f, user }) => f.social.getFriendsOverview(user));
    this._r('GET', '/api/social/search', P, ({ f, user, query }) => ({ players: f.social.findPlayerByCodeOrAlias(user, query.q) }));
    this._r('POST', '/api/social/friends/request', P, ({ f, user, body }) => f.social.sendFriendRequest(user, body?.target));
    this._r('POST', '/api/social/friends/:id/respond', P, ({ f, user, params, body }) =>
      f.social.respondFriendRequest(user, params.id, body?.action)
    );
    this._r('DELETE', '/api/social/friends/:id', P, ({ f, user, params }) => f.social.removeFriend(user, params.id));
    this._r('POST', '/api/social/gifts', P, ({ f, user, body }) => f.social.sendCosmeticGift(user, body || {}));
    this._r('GET', '/api/social/leaderboard', { optionalAuth: true }, ({ f, user, query }) => ({
      standings: f.social.getCommunityLeaderboard(user?.id || null, query.limit),
    }));
    this._r('GET', '/api/social/messages', { optionalAuth: true }, ({ f, query }) =>
      f.social.listCommunityMessages(query.channel || 'temple_lounge', query.limit)
    );
    this._r('POST', '/api/social/messages', P, ({ f, user, body }) => f.social.postCommunityMessage(user, body || {}));
    this._r('POST', '/api/social/messages/:id/report', P, ({ f, user, params }) => f.social.reportCommunityMessage(user, params.id));

    // Ethical Player Lifecycle & User-Controlled Notification Preferences
    this._r('GET', '/api/lifecycle', P, ({ f, user }) => ({ lifecycle: f.lifecycle.touchPlayerActivity(user) }));
    this._r('POST', '/api/lifecycle/notifications/prefs', P, ({ f, user, body }) =>
      f.lifecycle.updateNotificationPrefs(user, body || {})
    );
    this._r('POST', '/api/lifecycle/notifications/:id/dismiss', P, ({ f, user, params }) =>
      f.lifecycle.dismissNotification(user, params.id)
    );

    // Privacy-Conscious Retention Analytics & Explicit Player Satisfaction Feedback
    this._r('POST', '/api/analytics/event', { optionalAuth: true }, ({ f, user, body }) =>
      f.analytics.trackEvent({
        eventId: body?.eventId || null,
        userId: user?.id || null,
        eventName: body?.eventName,
        category: body?.category || 'gameplay',
        props: body?.props || {},
        sessionId: body?.sessionId || null,
        platform: body?.platform || 'web',
        essential: false,
      })
    );
    this._r('POST', '/api/feedback', P, ({ f, user, body }) => ({ feedback: f.analytics.submitFeedback(user, body || {}) }));

    // Tax Reporting (IRS Form W-9) & OFAC Compliance Status
    this._r('GET', '/api/compliance/status', P, ({ f, user }) => ({ compliance: f.accounts.getComplianceStatus(user.id) }));
    this._r('POST', '/api/compliance/w9', P, ({ f, user, body, ip }) => ({ compliance: f.accounts.submitW9(user, body || {}, ip) }));

    // Data Privacy Rights (CCPA/CPRA & Virginia CDPA)
    this._r('GET', '/api/privacy/export', P, ({ f, user, ip }) => ({ export: f.accounts.exportPlayerData(user, ip) }));
    this._r('POST', '/api/privacy/request', P, ({ f, user, body, ip }) => ({ request: f.accounts.submitPrivacyRequest(user, body || {}, ip) }));
    this._r('GET', '/api/privacy/requests', P, ({ f, user }) => ({ requests: f.accounts.listPrivacyRequests(user.id) }));

    // Staff / admin
    this._r('POST', '/api/admin/players/:id/w9', FS, ({ f, user, params, body, ip }) => ({ compliance: f.accounts.setW9Status(user, params.id, body || {}, ip) }));
    this._r('POST', '/api/admin/players/:id/ofac', FS, ({ f, user, params, body, ip }) => ({ compliance: f.accounts.setOfacStatus(user, params.id, body || {}, ip) }));
    this._r('GET', '/api/admin/tax/1099-report', F, ({ f, query }) => ({ report: f.accounts.generate1099Report(query.year) }));
    this._r('GET', '/api/admin/privacy-requests', S, ({ f }) => ({
      requests: f.db.all('SELECT id, user_id, jurisdiction, request_type, status, details, created_at, resolved_at FROM privacy_requests ORDER BY created_at DESC LIMIT 200'),
    }));
    this._r('GET', '/api/admin/purchases', S, ({ f, query }) => ({ purchases: f.admin.purchases({ status: query.status, q: query.q, provider: query.provider, limit: query.limit }) }));
    this._r('GET', '/api/admin/export/transactions', F, ({ f, user, query }) => f.admin.exportTransactionsCsv({ actor: user, type: query.type, q: query.q, status: query.status, limit: query.limit }));
    this._r('GET', '/api/admin/payments/summary', S, ({ f }) => ({ summary: f.admin.paymentsSummary() }));
    this._r('GET', '/api/admin/providers/status', S, ({ f }) => ({ providers: f.admin.providerStatus() }));
    this._r('GET', '/api/admin/webhook-errors', S, ({ f }) => f.admin.webhookErrors());
    this._r('GET', '/api/admin/failed-payments', S, ({ f }) => ({ payments: f.admin.failedPayments() }));
    this._r('GET', '/api/admin/redemptions', F, ({ f, query }) => ({ redemptions: f.admin.redemptionList({ status: query.status }) }));
    this._r('GET', '/api/admin/crypto-transfers', F, ({ f }) => ({ transfers: f.admin.cryptoTransfers() }));
    this._r('GET', '/api/admin/players/:id', S, ({ f, params }) => f.admin.playerOverview(params.id));
    this._r('GET', '/api/admin/players/:id/ledger', S, ({ f, params }) => ({ ledger: f.admin.playerLedger(params.id) }));
    this._r('GET', '/api/admin/reconciliation', F, ({ f }) => ({ report: f.admin.reconciliation() }));
    this._r('GET', '/api/admin/jackpots/health', F, ({ f }) => ({ jackpots: f.jackpots.getAdminHealth() }));
    this._r('POST', '/api/admin/payments/:id/refund', FS, async ({ f, user, params, body }) => ({ refund: await f.payments.refundIntent(params.id, { reason: body.reason, actor: user.id }) }));
    this._r('POST', '/api/admin/payments/:id/stripe/sync', FS, async ({ f, user, params }) => f.payments.syncStripeIntent(params.id, { actor: user.id }));
    this._r('POST', '/api/admin/payments/:id/nowpayments/sync', FS, async ({ f, user, params }) => f.payments.syncNowPaymentsIntent(params.id, { actor: user.id }));
    this._r('GET', '/api/admin/nowpayments/balance', F, async ({ f }) => ({ balances: await f.nowpaymentsPayouts.getBalance() }));
    this._r('GET', '/api/admin/audit', F, ({ f }) => ({ audit: f.admin.auditTrail(200) }));
    this._r('POST', '/api/admin/redemptions/:id/approve', FS, ({ f, user, params }) => ({ redemption: f.redemptions.approve(user, params.id) }));
    this._r('POST', '/api/admin/redemptions/:id/reject', FS, ({ f, user, params, body }) => ({ redemption: f.redemptions.reject(user, params.id, body.reason) }));
    this._r('POST', '/api/admin/redemptions/:id/processing', FS, ({ f, user, params, body }) => ({ redemption: f.redemptions.markProcessing(user, params.id, body.txHash) }));
    this._r('POST', '/api/admin/redemptions/:id/verify', FS, async ({ f, user, params }) => f.redemptions.verifyAndComplete(user, params.id));
    this._r('POST', '/api/admin/redemptions/:id/fail', FS, ({ f, user, params, body }) => ({ redemption: f.redemptions.fail(user, params.id, body.reason) }));
    this._r('POST', '/api/admin/redemptions/:id/nowpayments/dispatch', FS, async ({ f, user, params }) => f.redemptions.dispatchNowPayments(user, params.id));
    this._r('POST', '/api/admin/redemptions/:id/nowpayments/verify-2fa', FS, async ({ f, user, params, body }) => f.redemptions.verifyNowPayments2fa(user, params.id, body.verificationCode));
    this._r('POST', '/api/admin/redemptions/:id/nowpayments/sync', FS, async ({ f, user, params }) => f.redemptions.syncNowPaymentsStatus(user, params.id));
    this._r('POST', '/api/admin/redemptions/:id/embedded/settle', FS, ({ f, user, params }) => f.redemptions.settleEmbeddedWallet(user, params.id));
    this._r('GET', '/api/admin/mail-payouts', F, ({ f, query }) => ({ mailPayouts: f.redemptions.listAllMailPayouts({ status: query.status, limit: query.limit }) }));
    this._r('POST', '/api/admin/mail-payouts/:id/approve', FS, ({ f, user, params, body }) => ({ request: f.redemptions.approveMailPayout(user, params.id, body || {}) }));
    this._r('POST', '/api/admin/mail-payouts/:id/mailed', FS, ({ f, user, params, body }) => ({ request: f.redemptions.markMailPayoutMailed(user, params.id, body || {}) }));
    this._r('POST', '/api/admin/mail-payouts/:id/complete', FS, ({ f, user, params, body }) => ({ request: f.redemptions.completeMailPayout(user, params.id, body || {}) }));
    this._r('POST', '/api/admin/mail-payouts/:id/reject', FS, ({ f, user, params, body }) => ({ request: f.redemptions.rejectMailPayout(user, params.id, body?.reason) }));
    this._r('GET', '/api/admin/crypto-wallets', S, ({ f, query }) => ({ wallets: f.admin.embeddedWallets(query.limit) }));
    this._r('GET', '/api/admin/onramp-orders', S, ({ f, query }) => ({ orders: f.admin.onRampOrders(query.limit) }));
    this._r('GET', '/api/admin/offramp-orders', S, ({ f, query }) => ({ orders: f.admin.offRampOrders(query.limit) }));
    this._r('POST', '/api/admin/crypto-wallets/:userId/status', FS, ({ f, user, params, body }) =>
      f.embeddedWallet.setWalletStatus(user, params.userId, body.status, body.reason)
    );
    this._r('POST', '/api/admin/players/:id/kyc', FS, ({ f, user, params, body }) => f.admin.setKyc(user, params.id, body.status, body.note));
    this._r('POST', '/api/admin/players/:id/status', AS, ({ f, user, params, body }) => f.admin.setAccountStatus(user, params.id, body.status, body.reason));
    this._r('POST', '/api/admin/players/:id/adjust', AS, ({ f, user, params, body }) => f.admin.adjustBalance(user, { ...body, userId: params.id }));
    this._r('POST', '/api/admin/crypto-transfers/:id/resolve', FS, ({ f, user, params, body }) => f.admin.resolveCryptoTransfer(user, params.id, body));
    this._r('POST', '/api/admin/crypto/scan', FS, async ({ f, body }) => {
      const out = {};
      for (const n of Object.keys(f.gateway.networks)) if (!body.network || body.network === n) out[n] = await f.gateway.scanNetwork(n);
      return { scanned: out };
    });

    // Admin Retention Analytics, Game/Reward/Achievement/Cosmetic Config, Event Scheduling, Promos & Moderation
    this._r('GET', '/api/admin/analytics/retention', S, ({ f }) => ({ analytics: f.analytics.getAdminDashboardMetrics() }));
    this._r('GET', '/api/admin/config', S, ({ f }) => ({
      config: f.admin.listConfig(),
      cosmeticsCatalog: f.progression.getCosmeticsCatalog(),
      achievementsCatalog: f.progression.getAchievementsCatalog(),
    }));
    this._r('POST', '/api/admin/config', AS, ({ f, user, body }) => ({ config: f.admin.setConfig(user, body || {}) }));
    this._r('GET', '/api/admin/events', S, ({ f }) => ({ events: f.events.adminListEvents() }));
    this._r('POST', '/api/admin/events', AS, ({ f, user, body }) => ({ event: f.events.adminUpsertEvent(user, body || {}) }));
    this._r('GET', '/api/admin/promos', S, ({ f }) => ({ promos: f.rewards.listPromoCampaigns() }));
    this._r('POST', '/api/admin/promos', AS, ({ f, user, body }) => ({ promo: f.rewards.upsertPromoCampaign(user, body || {}) }));
    this._r('GET', '/api/admin/community/flagged', S, ({ f }) => ({ messages: f.admin.listFlaggedCommunityMessages() }));
    this._r('POST', '/api/admin/community/:id/moderate', FS, ({ f, user, params, body }) =>
      f.admin.moderateCommunityMessage(user, params.id, body?.status)
    );
  }
}
