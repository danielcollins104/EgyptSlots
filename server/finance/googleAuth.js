import { AppError } from './ledger.js';

/**
 * Server-side verification of Google Identity Services ("Sign in with Google" / One Tap) ID tokens.
 *
 * Follows Google's published guidance (https://developers.google.com/identity/gsi/web/guides/verify-google-id-token):
 *   - RS256 signature checked against Google's rotating JWKS (cached per its Cache-Control max-age,
 *     re-fetched once on an unknown `kid` to survive key rotation)
 *   - `iss` must be accounts.google.com, `aud` must be one of OUR OAuth client IDs, `exp`/`iat` checked with
 *     a small clock-skew allowance, `sub` required, `email_verified` required
 *   - the `nonce` claim is returned so the caller can match it against a single-use server-issued nonce
 *
 * Uses WebCrypto only (`crypto.subtle`), so the same code runs in Node 20+ and Cloudflare Workers / Durable Objects.
 * The browser never decides whether a Google login is valid; it only forwards the opaque credential.
 */

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const CLOCK_SKEW_S = 60;
const MAX_TOKEN_LENGTH = 8192;
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000;
const MAX_JWKS_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_JWKS_REFETCH_MS = 30 * 1000;

const invalid = (message = 'Google sign-in could not be verified. Please try again.') =>
  new AppError(401, 'INVALID_GOOGLE_TOKEN', message);

function b64urlToBytes(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw invalid();
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToJson(s) {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v;
  } catch {
    throw invalid();
  }
}

function maxAgeMs(cacheControl) {
  const m = /max-age=(\d+)/i.exec(String(cacheControl || ''));
  if (!m) return DEFAULT_JWKS_TTL_MS;
  return Math.min(MAX_JWKS_TTL_MS, Math.max(60e3, Number(m[1]) * 1000));
}

export class GoogleIdTokenVerifier {
  constructor({ clientIds = [], iosClientId = null, fetchImpl, jwksUrl = GOOGLE_JWKS_URL, now = () => Date.now() } = {}) {
    this.clientIds = [...new Set((clientIds || []).map((c) => String(c).trim()).filter(Boolean))];
    this.iosClientId = iosClientId ? String(iosClientId).trim() : null;
    this.fetchImpl = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.jwksUrl = jwksUrl;
    this.now = now;
    this.cache = { keys: new Map(), expiresAt: 0, fetchedAt: 0 };
    this.inflight = null;
  }

  get enabled() {
    return this.clientIds.length > 0;
  }

  /** Public, non-secret configuration for the browser / native apps (OAuth client IDs are designed to be public). */
  publicConfig() {
    return {
      enabled: this.enabled,
      clientId: this.enabled ? this.clientIds[0] : null,
      iosClientId: this.enabled ? this.iosClientId : null,
    };
  }

  async _loadKeys(force = false) {
    const t = this.now();
    if (!force && this.cache.keys.size && t < this.cache.expiresAt) return this.cache.keys;
    if (force && t - this.cache.fetchedAt < MIN_JWKS_REFETCH_MS && this.cache.keys.size) return this.cache.keys;
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      if (!this.fetchImpl) throw new AppError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is temporarily unavailable.');
      let res;
      try {
        res = await this.fetchImpl(this.jwksUrl, { headers: { Accept: 'application/json' } });
      } catch {
        throw new AppError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is temporarily unavailable.');
      }
      if (!res || !res.ok) throw new AppError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is temporarily unavailable.');
      const body = await res.json();
      const keys = new Map();
      for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
        if (jwk?.kty !== 'RSA' || !jwk.kid || !jwk.n || !jwk.e) continue;
        if (jwk.use && jwk.use !== 'sig') continue;
        try {
          const key = await crypto.subtle.importKey(
            'jwk',
            { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
            { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
            false,
            ['verify']
          );
          keys.set(jwk.kid, key);
        } catch {
          /* skip malformed key */
        }
      }
      if (!keys.size) throw new AppError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is temporarily unavailable.');
      const headerCc = typeof res.headers?.get === 'function' ? res.headers.get('cache-control') : null;
      this.cache = { keys, expiresAt: this.now() + maxAgeMs(headerCc), fetchedAt: this.now() };
      return keys;
    })();
    try {
      return await this.inflight;
    } finally {
      this.inflight = null;
    }
  }

  /**
   * Verifies a Google ID token and returns its claims.
   * @returns {Promise<{sub:string,email:string,email_verified:boolean,name?:string,picture?:string,hd?:string,nonce?:string,iat:number,exp:number}>}
   */
  async verify(idToken) {
    if (!this.enabled) throw new AppError(503, 'GOOGLE_DISABLED', 'Google sign-in is not configured.');
    if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > MAX_TOKEN_LENGTH) throw invalid();
    const parts = idToken.split('.');
    if (parts.length !== 3) throw invalid();
    const [h, p, s] = parts;
    const header = b64urlToJson(h);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) throw invalid();

    let keys = await this._loadKeys(false);
    let key = keys.get(header.kid);
    if (!key) {
      keys = await this._loadKeys(true); // Google rotated keys since our cache was filled
      key = keys.get(header.kid);
    }
    if (!key) throw invalid();

    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64urlToBytes(s),
      new TextEncoder().encode(`${h}.${p}`)
    );
    if (!ok) throw invalid();

    const claims = b64urlToJson(p);
    const nowS = Math.floor(this.now() / 1000);
    if (!GOOGLE_ISSUERS.has(claims.iss)) throw invalid();
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.some((a) => this.clientIds.includes(a))) throw invalid();
    if (Array.isArray(claims.aud) && claims.aud.length > 1 && !this.clientIds.includes(claims.azp)) throw invalid();
    if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_S < nowS) throw invalid('Google sign-in expired. Please try again.');
    if (typeof claims.iat !== 'number' || claims.iat - CLOCK_SKEW_S > nowS) throw invalid();
    if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw invalid();
    if (typeof claims.email !== 'string' || !claims.email) throw invalid('Your Google account must have an email address.');
    const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
    if (!emailVerified) {
      throw new AppError(403, 'GOOGLE_EMAIL_UNVERIFIED', 'Please verify your Google account email address first.');
    }
    return { ...claims, email: claims.email.trim().toLowerCase(), email_verified: true };
  }
}
