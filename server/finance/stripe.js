import crypto from 'node:crypto';
import { WebhookSignatureError } from './providers.js';

export const STRIPE_DEFAULT_API_VERSION = '2026-03-25.dahlia';

// Live-mode Stripe Price IDs on account ROLLING (acct_1Rb4u0LIneUSWpRr).
// Used automatically when STRIPE_SECRET_KEY is a live key (sk_live_...);
// test mode, pkg_welcome, and custom packages fall back to server-priced price_data.
export const STRIPE_LIVE_PRICE_IDS = {
  pkg_starter: 'price_1UbKAhLIneUSWpRr5k5MJUDP',
  pkg_bronze: 'price_1UbKC8LIneUSWpRrxFLNgNhE',
  pkg_silver: 'price_1UbKCFLIneUSWpRrr2uDDBya',
  pkg_gold: 'price_1UbKCOLIneUSWpRrmBxWKkC1',
  pkg_diamond: 'price_1UbKCWLIneUSWpRrZYZvFFNj',
  pkg_custom_250: 'price_1UbKCiLIneUSWpRr3PSDb6wP',
  pkg_rescue_bronze: 'price_1UbKEkLIneUSWpRrEBecPVbp',
  pkg_rescue_silver: 'price_1UbKEvLIneUSWpRryTfFMmwl',
  pkg_rescue_gold: 'price_1UbKF2LIneUSWpRrOMS54BSv',
  pkg_hr_5000: 'price_1UbKG9LIneUSWpRrEvdn1etS',
  pkg_hr_10000: 'price_1UbKGNLIneUSWpRrLlF24Jbn',
  pkg_hr_50000: 'price_1UbKGVLIneUSWpRrtERPT5rm',
};

const safeEq = (a, b) => {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Recursively encodes an object or array into Stripe's `application/x-www-form-urlencoded` syntax
 * (e.g. `{ phone_number_collection: { enabled: false } }` -> `phone_number_collection[enabled]=false`).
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
 * Stripe Embedded Form Checkout adapter (`ui_mode: "form"`, API version `2026-03-25.dahlia`).
 * Uses Stripe Checkout Sessions API + Checkout Form SDK (`stripe.initCheckoutFormSdk`) +
 * signed webhook verification + independent server-side re-verification.
 * Zero external npm dependencies — runs identically on Node.js and Cloudflare Workers Durable Objects.
 */
export function stripeProvider(config, fetchImpl = globalThis.fetch) {
  const c = config.providers?.stripe || {};
  const secretKey = typeof c.secretKey === 'string' ? c.secretKey.trim() : '';
  const publishableKey = typeof c.publishableKey === 'string' ? c.publishableKey.trim() : '';
  const webhookSecret = typeof c.webhookSecret === 'string' ? c.webhookSecret.trim() : '';
  const apiBase = String(c.apiBase || 'https://api.stripe.com').replace(/\/+$/, '');
  const apiVersion = String(c.apiVersion || STRIPE_DEFAULT_API_VERSION).trim();
  const domain = String(c.domain || 'http://localhost:3001').trim().replace(/\/+$/, '');

  const hasValidSecret = /^(sk|rk)_(live|test)_/.test(secretKey);
  const hasValidPub = /^pk_(live|test)_/.test(publishableKey);
  const hasValidWhsec = /^whsec_/.test(webhookSecret);
  const secretIsLive = /^(sk|rk)_live_/.test(secretKey);
  const modeMatches = hasValidSecret && hasValidPub && secretIsLive === publishableKey.startsWith('pk_live_');
  const configured = Boolean(hasValidSecret && hasValidPub && hasValidWhsec && modeMatches);
  const mode = configured ? (secretIsLive ? 'live' : 'test') : 'unconfigured';
  const isGcOnly = Boolean(config.store?.entertainmentOnly);
  const storeMode = config.store?.mode || (isGcOnly ? 'gc_only' : 'sweepstakes');

  const authHeaders = (extra = {}) => ({
    Authorization: `Bearer ${secretKey}`,
    'Stripe-Version': apiVersion,
    ...extra,
  });

  async function createCheckoutSession({
    intent = null,
    user = null,
    method = 'payment_element',
    mode: checkoutMode = 'payment',
    returnUrl = null,
    lineItems = null,
  } = {}) {
    const isCashAppDirect = String(method || '').toLowerCase() === 'cashapp';
    // TODO: Set mode to "subscription" if selling recurring products.
    const sessionMode = checkoutMode === 'subscription' ? 'subscription' : 'payment';
    const resolvedReturnUrl =
      returnUrl ||
      (intent
        ? `${domain}/?stripe_return=1&intent_id=${encodeURIComponent(intent.id)}&session_id={CHECKOUT_SESSION_ID}`
        : `${domain}/return?session_id={CHECKOUT_SESSION_ID}`);

    const resolvedLineItems =
      lineItems ||
      (intent
        ? [
            {
              price_data: {
                currency: 'usd',
                unit_amount: intent.amount_usd_cents,
                product_data: {
                  name: isGcOnly
                    ? `Egypt Slots Gold Coins (${Number(intent.gc).toLocaleString('en-US')} GC — Entertainment Only)`
                    : `Egypt Slots Gold Coins (${Number(intent.gc).toLocaleString('en-US')} GC)`,
                },
              },
              quantity: 1,
            },
          ]
        : [
            {
              price_data: {
                currency: 'usd',
                unit_amount: 499,
                product_data: {
                  name: 'Egypt Slots Gold Coins (10,000 GC)',
                },
              },
              quantity: 1,
            },
          ]);

    const sessionParams = {
      ui_mode: 'form',
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: false },
      submit_type: 'auto',
      saved_payment_method_options: { payment_method_save: 'enabled' },
      integration_identifier: 'custom_embedded_web_0001',
      mode: sessionMode,
      ...(sessionMode === 'payment' ? { customer_creation: 'always' } : {}),
      return_url: resolvedReturnUrl,
      line_items: resolvedLineItems,
      ...(isCashAppDirect ? { payment_method_types: ['cashapp'] } : {}),
      ...(user?.email ? { customer_email: String(user.email).trim() } : {}),
      ...(intent
        ? {
            client_reference_id: intent.id,
            metadata: {
              intent_id: intent.id,
              user_id: intent.user_id,
              package_id: intent.package_id,
              gold_coins: String(intent.gc),
              store_mode: storeMode,
              requested_method: method,
              ...(!isGcOnly && intent.sc_bonus_cents > 0 ? { sc_bonus_cents: String(intent.sc_bonus_cents) } : {}),
            },
            ...(sessionMode === 'payment'
              ? {
                  payment_intent_data: {
                    statement_descriptor_suffix: sanitizeDescriptorSuffix(c.statementDescriptorSuffix),
                    metadata: {
                      intent_id: intent.id,
                      user_id: intent.user_id,
                      package_id: intent.package_id,
                    },
                  },
                }
              : {}),
          }
        : {}),
    };

    // Only include payment_method_collection when mode is "subscription".
    if (sessionMode === 'subscription') {
      sessionParams.payment_method_collection = 'always';
    }

    const form = encodeStripeForm(sessionParams);
    const res = await fetchImpl(`${apiBase}/v1/checkout/sessions`, {
      method: 'POST',
      headers: authHeaders({
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(intent ? { 'Idempotency-Key': `checkout:${intent.id}` } : {}),
      }),
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.id || !body?.client_secret) {
      const msg = body?.error?.message || `Stripe Checkout Session creation failed (HTTP ${res.status})`;
      const err = new Error(msg);
      err.code = 'PROVIDER_ERROR';
      err.details = body?.error;
      throw err;
    }

    return {
      id: String(body.id),
      client_secret: String(body.client_secret),
      providerRef: String(body.id),
      clientAction: {
        type: 'stripe_checkout_form',
        preferredMethod: isCashAppDirect ? 'cashapp' : 'payment_element',
        publishableKey,
        clientSecret: String(body.client_secret),
        sessionId: String(body.id),
        amountUsdCents: intent?.amount_usd_cents ?? null,
        currency: 'usd',
        mode,
      },
    };
  }

  return {
    id: 'stripe',
    label: 'Card, Apple Pay, Google Pay, Cash App Pay & Link (Stripe)',
    methods: ['payment_element', 'cashapp'],
    mode,
    apiVersion,
    configured,

    createCheckoutSession,

    async createSessionAsync({ intent, user, method = 'payment_element' }) {
      const session = await createCheckoutSession({ intent, user, method, mode: 'payment' });
      return {
        providerRef: session.providerRef,
        clientAction: session.clientAction,
      };
    },

    async cancelPayment({ providerRef }) {
      if (!providerRef) return { canceled: false };
      if (String(providerRef).startsWith('cs_')) {
        const res = await fetchImpl(`${apiBase}/v1/checkout/sessions/${encodeURIComponent(providerRef)}/expire`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' }),
          body: '',
        });
        return { canceled: res.ok };
      }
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

      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        if (obj.payment_status && obj.payment_status !== 'paid') {
          return {
            eventId,
            type: 'ignored',
            providerRef: obj.id ? String(obj.id) : null,
            currency: String(obj.currency || 'usd').toUpperCase(),
          };
        }
        return {
          eventId,
          type: 'payment.succeeded',
          providerRef: obj.id ? String(obj.id) : null,
          intentId: obj.metadata?.intent_id
            ? String(obj.metadata.intent_id)
            : obj.client_reference_id
            ? String(obj.client_reference_id)
            : null,
          amountUsdCents: Number(obj.amount_total ?? obj.amount_subtotal),
          currency: String(obj.currency || '').toUpperCase(),
          consent: obj.consent || null,
        };
      }
      if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
        return {
          eventId,
          type: 'payment.failed',
          providerRef: obj.id ? String(obj.id) : null,
          intentId: obj.metadata?.intent_id
            ? String(obj.metadata.intent_id)
            : obj.client_reference_id
            ? String(obj.client_reference_id)
            : null,
          amountUsdCents: Number(obj.amount_total ?? 0),
          currency: String(obj.currency || 'usd').toUpperCase(),
        };
      }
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
      if (!event.providerRef) return { ok: false, reason: 'missing_provider_ref' };

      if (String(event.providerRef).startsWith('cs_')) {
        const res = await fetchImpl(`${apiBase}/v1/checkout/sessions/${encodeURIComponent(event.providerRef)}`, {
          method: 'GET',
          headers: authHeaders(),
        });
        const cs = await res.json().catch(() => ({}));
        const amountTotal = Number(cs?.amount_total);
        const currencyOk = String(cs?.currency || '').toLowerCase() === 'usd';
        const paid = cs?.payment_status === 'paid';
        const ok = Boolean(
          res.ok &&
          cs?.object === 'checkout.session' &&
          paid &&
          currencyOk &&
          Number.isFinite(amountTotal)
        );
        const reason = !res.ok
          ? `http_${res.status}`
          : cs?.object !== 'checkout.session'
          ? 'invalid_object'
          : !paid
          ? `payment_status_${cs?.payment_status || 'unknown'}`
          : !currencyOk
          ? 'wrong_currency'
          : null;

        return {
          ok,
          amountUsdCents: Number.isFinite(amountTotal) ? amountTotal : null,
          intentId: cs?.metadata?.intent_id
            ? String(cs.metadata.intent_id)
            : cs?.client_reference_id
            ? String(cs.client_reference_id)
            : null,
          reason,
        };
      }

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
      if (String(providerRef).startsWith('cs_')) {
        const res = await fetchImpl(`${apiBase}/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, {
          method: 'GET',
          headers: authHeaders(),
        });
        const cs = await res.json().catch(() => ({}));
        if (!res.ok || !cs?.id) {
          const err = new Error(cs?.error?.message || `Stripe Checkout Session fetch failed (HTTP ${res.status})`);
          err.code = 'PROVIDER_ERROR';
          throw err;
        }
        const normalizedStatus =
          cs.payment_status === 'paid'
            ? 'succeeded'
            : cs.status === 'expired'
            ? 'canceled'
            : String(cs.status || 'open');
        return {
          id: String(cs.id),
          status: normalizedStatus,
          amountUsdCents: Number(cs.amount_total ?? cs.amount_subtotal),
          currency: String(cs.currency || '').toUpperCase(),
          intentId: cs.metadata?.intent_id
            ? String(cs.metadata.intent_id)
            : cs.client_reference_id
            ? String(cs.client_reference_id)
            : null,
        };
      }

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
      let paymentIntentId = providerRef;
      if (String(providerRef).startsWith('cs_')) {
        const sRes = await fetchImpl(`${apiBase}/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, {
          method: 'GET',
          headers: authHeaders(),
        });
        const cs = await sRes.json().catch(() => ({}));
        if (!sRes.ok || !cs?.payment_intent) {
          throw new Error(cs?.error?.message || 'Unable to resolve PaymentIntent from Stripe Checkout Session for refund');
        }
        paymentIntentId = typeof cs.payment_intent === 'string' ? cs.payment_intent : cs.payment_intent.id;
      }

      const form = encodeStripeForm({
        payment_intent: paymentIntentId,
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
