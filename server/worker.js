import { DurableObject } from 'cloudflare:workers';
import { DurableObjectDb } from './finance/doDb.js';
import { createFinanceWithDb } from './finance/core.js';
import { FinanceApiRouter } from './finance/router.js';

const MAX_BODY = 256 * 1024;
const LEDGER_OBJECT_NAME = 'primary-ledger';
const ALARM_INTERVAL_MS = 5 * 60 * 1000;

/** Extracts plain string bindings/secrets from Cloudflare Worker `env`. */
function extractEnvStrings(env) {
  const out = { NODE_ENV: 'production' };
  if (!env || typeof env !== 'object') return out;
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = String(v);
    }
  }
  return out;
}

/**
 * Durable Object backed by Cloudflare SQLite storage (`new_sqlite_classes`).
 * Provides single-writer, strongly consistent, atomic SQLite transactions for
 * accounts, double-entry ledger, wallets, embedded crypto & NOWPayments payments,
 * redemptions, provably fair spins, and the staff finance console.
 */
export class FinanceLedgerDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.finance = null;
    this.router = null;

    ctx.blockConcurrencyWhile(async () => {
      const envMap = extractEnvStrings(env);
      const db = new DurableObjectDb(ctx.storage);
      this.finance = createFinanceWithDb({ db, env: envMap });
      this.router = new FinanceApiRouter({ finance: this.finance });

      // Optional one-time staff ADMIN bootstrap via Worker secrets (never exposed over HTTP).
      const bootEmail = envMap.DC_BOOTSTRAP_ADMIN_EMAIL;
      const bootPassword = envMap.DC_BOOTSTRAP_ADMIN_PASSWORD;
      if (bootEmail && bootPassword && bootPassword.length >= 14) {
        const existingAdmin = db.get("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1");
        if (!existingAdmin) {
          try {
            this.finance.accounts.createStaff({
              email: bootEmail,
              password: bootPassword,
              name: envMap.DC_BOOTSTRAP_ADMIN_NAME || 'Operator Admin',
              role: 'ADMIN',
            });
          } catch (e) {
            console.error('[DO bootstrap admin]', e?.message || e);
          }
        }
      }

      // Ensure background expiry alarm is scheduled.
      try {
        const currentAlarm = await ctx.storage.getAlarm();
        if (!currentAlarm) {
          await ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
        }
      } catch (e) {
        console.error('[DO alarm init]', e?.message || e);
      }
    });
  }

  /** RPC entrypoint called by the edge Worker for all `/api/*` requests. */
  async handleApi({ method, pathWithQuery, headers, rawBody, ip, geo }) {
    return this.router.handleRequest(method, pathWithQuery, headers || {}, rawBody || '', {}, { ip: ip || 'unknown', geo: geo || null });
  }

  /** Periodic background cleanup for expired payment intents. */
  async alarm() {
    try {
      this.finance?.payments?.expireStale();
    } catch (e) {
      console.error('[DO alarm expireStale]', e?.message || e);
    }
    try {
      this.finance?.onOffRamp?.expireStaleOnRamps();
    } catch (e) {
      console.error('[DO alarm expireOnRamps]', e?.message || e);
    }
    try {
      this.finance?.accounts?.purgeExpiredAuthArtifacts();
    } catch (e) {
      console.error('[DO alarm purgeAuth]', e?.message || e);
    }
    try {
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    } catch (e) {
      console.error('[DO alarm reschedule]', e?.message || e);
    }
  }
}

/**
 * Cloudflare Worker edge entrypoint:
 * - Routes `/api/*` over RPC into the SQLite-backed `FinanceLedgerDO` Durable Object
 * - Serves built static assets (`dist/`) from `env.ASSETS` with strict security headers
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (!env?.FINANCE_DO) {
        return new Response(
          JSON.stringify({ success: false, error: { code: 'API_UNAVAILABLE', message: 'Finance Durable Object binding is not configured.' } }),
          { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }

      const contentLen = Number(request.headers.get('content-length') || 0);
      if (contentLen > MAX_BODY) {
        return new Response(
          JSON.stringify({ success: false, error: { code: 'TOO_LARGE', message: 'Payload too large.' } }),
          { status: 413, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }

      let rawBody = '';
      if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
        rawBody = await request.text();
        if (rawBody.length > MAX_BODY) {
          return new Response(
            JSON.stringify({ success: false, error: { code: 'TOO_LARGE', message: 'Payload too large.' } }),
            { status: 413, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
          );
        }
      }

      const headers = {};
      for (const [k, v] of request.headers.entries()) headers[k.toLowerCase()] = v;
      const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const cf = request.cf || null;
      const geo = cf
        ? {
            source: 'cloudflare_edge',
            country: cf.country ? String(cf.country).toUpperCase() : null,
            state: cf.regionCode ? String(cf.regionCode).toUpperCase() : null,
            region: cf.region ? String(cf.region) : null,
            city: cf.city ? String(cf.city) : null,
          }
        : null;

      try {
        const stub = env.FINANCE_DO.getByName(LEDGER_OBJECT_NAME);
        const res = await stub.handleApi({
          method: request.method,
          pathWithQuery: url.pathname + url.search,
          headers,
          rawBody,
          ip,
          geo,
        });
        return new Response(res.body !== null ? JSON.stringify(res.body) : null, {
          status: res.status,
          headers: res.headers,
        });
      } catch (e) {
        console.error('[Worker -> FinanceLedgerDO]', e?.stack || e);
        return new Response(
          JSON.stringify({ success: false, error: { code: 'INTERNAL', message: 'Internal error.' } }),
          { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
    }

    if (env && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      const newHeaders = new Headers(assetRes.headers);
      newHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
      newHeaders.set('X-Content-Type-Options', 'nosniff');
      newHeaders.set('X-Frame-Options', 'SAMEORIGIN');
      newHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      newHeaders.set(
        'Permissions-Policy',
        'camera=(self "https://buy.moonpay.com" "https://buy-sandbox.moonpay.com" "https://sell.moonpay.com" "https://sell-sandbox.moonpay.com"), microphone=(), geolocation=(self), payment=(self "https://js.stripe.com" "https://secure.nmi.com" "https://web.squarecdn.com" "https://sandbox.web.squarecdn.com" "https://pay.google.com" "https://buy.moonpay.com" "https://buy-sandbox.moonpay.com")'
      );
      return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers: newHeaders });
    }

    return new Response('Not Found', { status: 404 });
  },
};
