import crypto from 'node:crypto';
import { WebhookSignatureError } from './providers.js';

const safeEq = (a, b) => {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Recursively encodes an object or array into Stripe's `application/x-www-form-urlencoded` syntax
 * (e.g. `{ automatic_payment_methods: { enabled: true } }` -> `automatic_payment_methods[enabled]=true`).
 */
export function encodeStripeForm(obj, prefix = '') {
  const parts = [];
  if (obj === null || obj === undefined) return '';
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const key = `${prefix}[${i}]`;
      if (typeof v === 'object') {
        const nested = encodeStripeForm(v, key);
        if (nested) parts.push(nested);
      } else {
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
      }
    });
    return parts.join('&');
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined) continue;
      const key = prefix ? `${prefix}[${k}]` : k;
      if (typeof v === 'object') {
        const nested = encodeStripeForm(v, key);
        if (nested) parts.push(nested);
      } else {
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
      }
    }
    return parts.join('&');
  }
  return prefix ? `${encodeURIComponent(prefix)}=${encodeURIComponent(String(obj))}` : '';
}

/** Test helper: produces a valid `Stripe-Signature` header (`t=...,v1=...`). */
export function signStripeWebhook(secret, rawBody, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', String(secret)).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

/**
 * Verifies Stripe's `Stripe-Signature` header manually (HMAC-SHA256 over `${t}.${rawBody}`).
 * Accepts multiple `v1` signatures (during secret rotation) and ignores `v0` and debug metadata.
 */
export function verifyStripeSignature(rawBody, sigHeader, webhookSecret, toleranceSec = 300) {
  if (!webhookSecret) throw new WebhookSignatureError('Stripe webhook secret is not configured');
  const header = String(sigHeader || '').trim();
  if (!header) throw new WebhookSignatureError('Missing Stripe-Signature header');

  let t = null;
  const v1List = [];
  for (const part of header.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 't') t = val;
    else if (key === 'v1' && /^[0-9a-fA-F]{64}$/.test(val)) v1List.push(val.toLowerCase());
    // Ignore v0 and debug metadata (secret, destination, payload, unknown keys)
  }

  if (!t || !/^\d+$/.test(t) || v1List.length === 0) {
    throw new WebhookSignatureError('Missing or malformed Stripe-Signature entries');
  }
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(t));
  if (age > toleranceSec) {
    throw new WebhookSignatureError('Stripe-Signature timestamp outside tolerance');
  }

  const expected = crypto
    .createHmac('sha256', String(webhookSecret))
    .update(`${t}.${String(rawBody || '')}`, 'utf8')
    .digest('hex')
    .toLowerCase();

  if (!v1List.some((sig) => safeEq(expected, sig))) {
    throw new WebhookSignatureError('Stripe webhook signature mismatch');
  }
  return { timestamp: Number(t) };
}

function sanitizeDescriptorSuffix(raw) {
  const clean = String(raw || '')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 22)
    .trim();
  return clean || 'EGYPTSLOTS';
}

function mapRefundReason(reason) {
  const r = String(reason || '').trim().toLowerCase();
  if (r === 'duplicate' || r.includes('duplicate')) return 'duplicate';
  if (r === 'fraudulent' || r.includes('fraud')) return 'fraudulent';
  return 'requested_by_customer';
}

/**
 * Stripe Payment Element adapter (Entertainment-only Gold Coins store).
 * Uses Stripe PaymentIntents API + automatic_payment_methods + signed webhook verification + independent re-fetch.
 */
export function stripeProvider(config, fetchImpl = globalThis.fetch) {
  const c = config.providers?.stripe || {};
  const secretKey = typeof c.secretKey === 'string' ? c.secretKey.trim() : '';
  const publishableKey = typeof c.publishableKey === 'string' ? c.publishableKey.trim() : '';
  const webhookSecret = typeof c.webhookSecret === 'string' ? c.webhookSecret.trim() : '';
  const apiBase = String(c.apiBase || 'https://api.stripe.com').replace(/\/+$/, '');

  const hasValidSecret = /^sk_(live|test)_/.test(secretKey);
  const hasValidPub = /^pk_(live|test)_/.test(publishableKey);
  const hasValidWhsec = /^whsec_/.test(webhookSecret);
  const modeMatches = hasValidSecret && hasValidPub && (secretKey.startsWith('sk_live_') === publishableKey.startsWith('pk_live_'));
  const configured = Boolean(hasValidSecret && hasValidPub && hasValidWhsec && modeMatches);
  const mode = configured ? (secretKey.startsWith('sk_live_') ? 'live' : 'test') : 'unconfigured';
  const isGcOnly = Boolean(config.store?.entertainmentOnly);
  const storeMode = config.store?.mode || (isGcOnly ? 'gc_only' : 'sweepstakes');

  const authHeaders = (extra = {}) => ({
    Authorization: `Bearer ${secretKey}`,
    ...(c.apiVersion ? { 'Stripe-Version': String(c.apiVersion) } : {}),
    ...extra,
  });

  return {
    id: 'stripe',
    label: 'Card, Apple Pay, Google Pay, Cash App Pay & Link (Stripe)',
    methods: ['payment_element', 'cashapp'],
    mode,
    configured,

    async createSessionAsync({ intent, user, method = 'payment_element' }) {
      const isCashAppDirect = String(method || '').toLowerCase() === 'cashapp';
      const form = encodeStripeForm({
        amount: intent.amount_usd_cents,
        currency: 'usd',
        ...(isCashAppDirect
          ? { payment_method_types: ['cashapp'] }
          : { automatic_payment_methods: { enabled: true } }),
        description: isGcOnly
          ? `Egypt Slots Gold Coins (${Number(intent.gc).toLocaleString('en-US')} GC — Entertainment Only)`
          : `Egypt Slots Gold Coins (${Number(intent.gc).toLocaleString('en-US')} GC)`,
        statement_descriptor_suffix: sanitizeDescriptorSuffix(c.statementDescriptorSuffix),
        ...(user?.email ? { receipt_email: String(user.email).trim() } : {}),
        metadata: {
          intent_id: intent.id,
          user_id: intent.user_id,
          package_id: intent.package_id,
          gold_coins: String(intent.gc),
          store_mode: storeMode,
          requested_method: method,
          ...(!isGcOnly && intent.sc_bonus_cents > 0 ? { sc_bonus_cents: String(intent.sc_bonus_cents) } : {}),
        },
      });

      const res = await fetchImpl(`${apiBase}/v1/payment_intents`, {
        method: 'POST',
        headers: authHeaders({
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `intent:${intent.id}`,
        }),
        body: form,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id || !body?.client_secret) {
        const msg = body?.error?.message || `Stripe PaymentIntent creation failed (HTTP ${res.status})`;
        const err = new Error(msg);
        err.code = 'PROVIDER_ERROR';
        err.details = body?.error;
        throw err;
      }

      return {
        providerRef: String(body.id),
        clientAction: {
          type: 'stripe_payment_element',
          preferredMethod: isCashAppDirect ? 'cashapp' : 'payment_element',
          publishableKey,
          clientSecret: String(body.client_secret),
          paymentIntentId: String(body.id),
          amountUsdCents: intent.amount_usd_cents,
          currency: 'usd',
          mode,
        },
      };
    },

    async cancelPayment({ providerRef }) {
      if (!providerRef) return { canceled: false };
      const res = await fetchImpl(`${apiBase}/v1/payment_intents/${encodeURIComponent(providerRef)}/cancel`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' }),
        body: 'cancellation_reason=requested_by_customer',
      });
      return { canceled: res.ok };
    },

    parseWebhook({ rawBody, headers }) {
      const sigHeader = headers['stripe-signature'] || '';
      verifyStripeSignature(rawBody, sigHeader, webhookSecret);
      let event;
      try {
        event = JSON.parse(String(rawBody || ''));
      } catch {
        throw new WebhookSignatureError('Malformed Stripe webhook JSON');
      }
      if (!event || typeof event !== 'object' || !event.id || !event.type) {
        throw new WebhookSignatureError('Invalid Stripe event object');
      }

      const eventId = String(event.id);
      const obj = event.data?.object || {};

      if (event.type === 'payment_intent.succeeded') {
        return {
          eventId,
          type: 'payment.succeeded',
          providerRef: obj.id ? String(obj.id) : null,
          intentId: obj.metadata?.intent_id ? String(obj.metadata.intent_id) : null,
          amountUsdCents: Number(obj.amount_received ?? obj.amount),
          currency: String(obj.currency || '').toUpperCase(),
        };
      }
      if (event.type === 'payment_intent.payment_failed' || event.type === 'payment_intent.canceled') {
        return {
          eventId,
          type: 'payment.failed',
          providerRef: obj.id ? String(obj.id) : null,
          intentId: obj.metadata?.intent_id ? String(obj.metadata.intent_id) : null,
          amountUsdCents: Number(obj.amount),
          currency: String(obj.currency || '').toUpperCase(),
        };
      }
      if (event.type === 'charge.refunded') {
        return {
          eventId,
          type: 'payment.refunded',
          providerRef: obj.payment_intent ? String(obj.payment_intent) : null,
          intentId: obj.metadata?.intent_id ? String(obj.metadata.intent_id) : null,
          refundId: obj.refunds?.data?.[0]?.id ? String(obj.refunds.data[0].id) : String(obj.id || ''),
          currency: String(obj.currency || 'usd').toUpperCase(),
        };
      }
      if (event.type === 'charge.dispute.created') {
        return {
          eventId,
          type: 'payment.disputed',
          providerRef: obj.payment_intent ? String(obj.payment_intent) : null,
          intentId: obj.metadata?.intent_id ? String(obj.metadata.intent_id) : null,
          disputeId: obj.id ? String(obj.id) : null,
          currency: String(obj.currency || 'usd').toUpperCase(),
        };
      }

      return {
        eventId,
        type: 'ignored',
        providerRef: obj.id ? String(obj.id) : null,
        currency: 'USD',
      };
    },

    async verifyPayment(event) {
      if (event.type !== 'payment.succeeded') return { ok: true };
      if (!event.providerRef) return { ok: false, reason: 'missing_payment_intent_id' };

      const res = await fetchImpl(`${apiBase}/v1/payment_intents/${encodeURIComponent(event.providerRef)}`, {
        method: 'GET',
        headers: authHeaders(),
      });
      const pi = await res.json().catch(() => ({}));
      const amountReceived = Number(pi?.amount_received ?? pi?.amount);
      const currencyOk = String(pi?.currency || '').toLowerCase() === 'usd';
      const fullCapture = Number.isFinite(amountReceived) && amountReceived === Number(pi?.amount);
      const ok = Boolean(
        res.ok &&
        pi?.object === 'payment_intent' &&
        pi?.status === 'succeeded' &&
        currencyOk &&
        fullCapture
      );
      const reason = !res.ok
        ? `http_${res.status}`
        : pi?.object !== 'payment_intent'
        ? 'invalid_object'
        : pi?.status !== 'succeeded'
        ? `status_${pi?.status || 'unknown'}`
        : !currencyOk
        ? 'wrong_currency'
        : !fullCapture
        ? 'partial_capture'
        : null;

      return {
        ok,
        amountUsdCents: Number.isFinite(amountReceived) ? amountReceived : null,
        intentId: pi?.metadata?.intent_id ? String(pi.metadata.intent_id) : null,
        reason,
      };
    },

    async getPaymentStatus(providerRef) {
      const res = await fetchImpl(`${apiBase}/v1/payment_intents/${encodeURIComponent(providerRef)}`, {
        method: 'GET',
        headers: authHeaders(),
      });
      const pi = await res.json().catch(() => ({}));
      if (!res.ok || !pi?.id) {
        const err = new Error(pi?.error?.message || `Stripe status fetch failed (HTTP ${res.status})`);
        err.code = 'PROVIDER_ERROR';
        throw err;
      }
      return {
        id: String(pi.id),
        status: String(pi.status || 'unknown'),
        amountUsdCents: Number(pi.amount_received ?? pi.amount),
        currency: String(pi.currency || '').toUpperCase(),
        intentId: pi.metadata?.intent_id ? String(pi.metadata.intent_id) : null,
      };
    },

    async refundPayment({ providerRef, amountUsdCents, reason }) {
      const form = encodeStripeForm({
        payment_intent: providerRef,
        amount: amountUsdCents,
        reason: mapRefundReason(reason),
        metadata: {
          note: String(reason || 'Customer refund').slice(0, 500),
        },
      });
      const res = await fetchImpl(`${apiBase}/v1/refunds`, {
        method: 'POST',
        headers: authHeaders({
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `refund:${providerRef}`,
        }),
        body: form,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id) {
        const e = new Error(body?.error?.message || 'Stripe refund failed');
        e.details = body?.error;
        throw e;
      }
      return {
        refundId: String(body.id),
        status: body.status === 'succeeded' ? 'COMPLETED' : String(body.status || 'pending').toUpperCase(),
      };
    },
  };
}
