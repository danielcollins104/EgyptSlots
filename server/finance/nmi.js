import crypto from 'node:crypto';
import { WebhookSignatureError } from './providers.js';

/**
 * NMI Direct Card + Apple Pay + Google Pay + Customer Vault adapter (PCI SAQ-A).
 *
 * Runtime-agnostic (pure Web Fetch + node:crypto): runs identically on Node.js and
 * Cloudflare Workers Durable Objects.
 *
 * Security / PCI SAQ-A invariants:
 * - Browser loads NMI Collect.js with ONLY the public `tokenizationKey`.
 * - Card PAN / CVV / Apple Pay / Google Pay payloads are tokenized inside NMI-hosted
 *   fields or native wallet sheets into a single-use `payment_token`.
 * - Only that single-use `payment_token` (or an opaque `customer_vault_id` for saved
 *   repeat microtransactions) ever touches our server.
 * - `NMI_SECURITY_KEY` and `NMI_WEBHOOK_SECRET` stay strictly server-side.
 * - Rail stays fail-closed until both `NMI_SECURITY_KEY` and `NMI_TOKENIZATION_KEY` are set.
 */

const safeEq = (a, b) => {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function encodeForm(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

export function normalizeCardBrand(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'card';
  if (s.includes('visa') || s === 'vi') return 'visa';
  if (s.includes('master') || s === 'mc') return 'mastercard';
  if (s.includes('amex') || s.includes('american') || s === 'ax') return 'amex';
  if (s.includes('disc') || s === 'ds') return 'discover';
  return 'card';
}

export function parseMaskedLast4(maskedNumber, fallbackLast4 = null) {
  const digits = String(maskedNumber || '').replace(/\D/g, '');
  if (digits.length >= 4) return digits.slice(-4);
  const fb = String(fallbackLast4 || '').replace(/\D/g, '');
  if (fb.length === 4) return fb;
  return '••••';
}

export function parseCardExp(rawExp, fallbackMonth = null, fallbackYear = null) {
  const clean = String(rawExp || '').replace(/\D/g, '');
  let expMonth = Number(fallbackMonth) || null;
  let expYear = Number(fallbackYear) || null;
  if (clean.length === 4) {
    expMonth = Number(clean.slice(0, 2));
    expYear = 2000 + Number(clean.slice(2, 4));
  } else if (clean.length === 6) {
    expMonth = Number(clean.slice(0, 2));
    expYear = Number(clean.slice(2, 6));
  }
  if (!Number.isInteger(expMonth) || expMonth < 1 || expMonth > 12) expMonth = null;
  if (!Number.isInteger(expYear) || expYear < 2020 || expYear > 2100) expYear = null;
  return { expMonth, expYear };
}

/** Rejects anything that looks like a raw 13-19 digit PAN so PCI SAQ-A is mechanically enforced. */
export function assertOpaquePaymentToken(token) {
  const t = String(token || '').trim();
  if (t.length < 8 || t.length > 256) return false;
  const compact = t.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(compact)) return false;
  return true;
}

/** Signs an NMI webhook payload (`webhook-signature: t=<unix>,s=<hex>`) for tests/tooling. */
export function signNmiWebhook(secret, rawBody, ts = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', String(secret)).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
  return `t=${ts},s=${sig}`;
}

export function nmiProvider(config, fetchImpl = globalThis.fetch) {
  const cfg = config?.providers?.nmi || {};
  const apiBase = String(cfg.apiBase || 'https://secure.nmi.com').replace(/\/+$/, '');
  const securityKey = cfg.securityKey || null;
  const tokenizationKey = cfg.tokenizationKey || null;
  const webhookSecret = cfg.webhookSecret || null;
  const configured = Boolean(securityKey && tokenizationKey);
  const applePayEnabled = cfg.applePayEnabled !== false;
  const googlePayEnabled = cfg.googlePayEnabled !== false;
  const allowSavedCards = cfg.allowSavedCards !== false;

  const methods = [
    ...(applePayEnabled ? ['apple_pay'] : []),
    ...(googlePayEnabled ? ['google_pay'] : []),
    'card',
  ];

  const methodMeta = {
    apple_pay: { label: 'Apple Pay', subtitle: '1-Tap Express · Exact price', express: true },
    google_pay: { label: 'Google Pay', subtitle: '1-Tap Express · Exact price', express: true },
    card: { label: 'Visa / Mastercard', subtitle: 'Instant card checkout · Save for 1-tap', express: false },
  };

  function publicConfig() {
    return {
      enabled: configured,
      provider: 'nmi',
      tokenizationKey: configured ? tokenizationKey : null,
      collectJsUrl: configured ? `${apiBase}/token/Collect.js` : null,
      applePayEnabled: configured && applePayEnabled,
      googlePayEnabled: configured && googlePayEnabled,
      googleMerchantId: configured && googlePayEnabled ? (cfg.googleMerchantId || null) : null,
      allowSavedCards: configured && allowSavedCards,
    };
  }

  async function postGateway(endpoint, payload, timeoutMs = 25000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: encodeForm(payload),
        signal: controller.signal,
      });
      const text = await res.text();
      return { ok: res.ok, httpStatus: res.status, text };
    } finally {
      clearTimeout(timer);
    }
  }

  function parseSaleResponse(text, fallbackCardMeta = {}) {
    const p = new URLSearchParams(text);
    const code = p.get('response');
    const exp = parseCardExp(p.get('cc_exp'), fallbackCardMeta.expMonth, fallbackCardMeta.expYear);
    const out = {
      transactionId: p.get('transactionid') || null,
      authCode: p.get('authcode') || null,
      responseText: p.get('responsetext') || '',
      responseCode: p.get('response_code') || null,
      avs: p.get('avsresponse') || null,
      cvv: p.get('cvvresponse') || null,
      customerVaultId: p.get('customer_vault_id') || null,
      cardBrand: normalizeCardBrand(p.get('cc_type') || p.get('card_type') || fallbackCardMeta.brand),
      last4: parseMaskedLast4(p.get('cc_number') || p.get('cc_last4'), fallbackCardMeta.last4),
      expMonth: exp.expMonth,
      expYear: exp.expYear,
    };
    if (code === '1') return { status: 'approved', ...out };
    if (code === '2') return { status: 'declined', ...out };
    if (code === '3') return { status: 'error', ...out };
    return { status: 'unknown', ...out };
  }

  return {
    id: 'nmi',
    label: 'Express Wallets & Cards',
    configured,
    methods,
    methodMeta,
    publicConfig,

    createSession({ intent }) {
      return {
        providerRef: null,
        clientAction: {
          type: 'nmi_collect',
          method: intent.method,
          amountUsd: intent.amount_usd_cents / 100,
          ...publicConfig(),
        },
      };
    },

    /** Charge a Collect.js single-use payment_token (card, Apple Pay, or Google Pay). */
    async chargeToken({ intent, paymentToken, saveCard = false, cardMeta = {}, billing = {}, email = '', ip = null }) {
      if (!configured) throw new Error('NMI card gateway is not configured.');
      if (!assertOpaquePaymentToken(paymentToken)) throw new Error('Invalid payment token.');
      const payload = {
        security_key: securityKey,
        type: 'sale',
        amount: (Number(intent.amount_usd_cents) / 100).toFixed(2),
        currency: 'USD',
        payment_token: paymentToken,
        orderid: intent.id,
        order_description: 'Gold Coin package',
        first_name: billing.firstName,
        last_name: billing.lastName,
        address1: billing.address1,
        city: billing.city,
        state: billing.state,
        zip: billing.zip,
        country: billing.country || 'US',
        email,
        ipaddress: ip && ip !== 'unknown' ? ip : undefined,
      };
      if (saveCard && allowSavedCards) {
        payload.customer_vault = 'add_customer';
        payload.stored_credential_indicator = 'stored';
      }
      try {
        const res = await postGateway('/api/transact.php', payload);
        if (!res.ok) return { status: 'unknown', responseText: `Gateway HTTP ${res.httpStatus}` };
        return parseSaleResponse(res.text, cardMeta);
      } catch (err) {
        return { status: 'unknown', responseText: `Gateway unreachable: ${err?.message || 'timeout'}` };
      }
    },

    /** Charge a previously tokenized NMI Customer Vault card-on-file in 1 tap. */
    async chargeVault({ intent, vaultId, email = '', ip = null }) {
      if (!configured) throw new Error('NMI card gateway is not configured.');
      if (!vaultId || String(vaultId).length < 4) throw new Error('Missing vault id.');
      const payload = {
        security_key: securityKey,
        type: 'sale',
        amount: (Number(intent.amount_usd_cents) / 100).toFixed(2),
        currency: 'USD',
        customer_vault_id: vaultId,
        stored_credential_indicator: 'used',
        orderid: intent.id,
        order_description: 'Gold Coin package',
        email,
        ipaddress: ip && ip !== 'unknown' ? ip : undefined,
      };
      try {
        const res = await postGateway('/api/transact.php', payload);
        if (!res.ok) return { status: 'unknown', responseText: `Gateway HTTP ${res.httpStatus}` };
        return parseSaleResponse(res.text);
      } catch (err) {
        return { status: 'unknown', responseText: `Gateway unreachable: ${err?.message || 'timeout'}` };
      }
    },

    /** Best-effort delete of a customer vault record when a player removes their saved card. */
    async deleteVaultCustomer(vaultId) {
      if (!configured || !vaultId) return { ok: false };
      try {
        const res = await postGateway('/api/transact.php', {
          security_key: securityKey,
          customer_vault: 'delete_customer',
          customer_vault_id: vaultId,
        });
        const p = new URLSearchParams(res.text);
        return { ok: res.ok && p.get('response') === '1', responseText: p.get('responsetext') || '' };
      } catch {
        return { ok: false };
      }
    },

    /** Reconcile an ambiguous ('unknown') charge by orderid via NMI Query API. */
    async queryByOrderId(orderId) {
      if (!configured) throw new Error('NMI card gateway is not configured.');
      const res = await postGateway('/api/query.php', {
        security_key: securityKey,
        order_id: orderId,
      });
      if (!res.ok) return { status: 'unknown' };
      const xml = res.text || '';
      const txBlocks = xml.match(/<transaction>[\s\S]*?<\/transaction>/g) || [];
      for (const block of txBlocks) {
        const get = (tag) => (block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || null;
        const condition = get('condition');
        const transactionId = get('transaction_id');
        const amountStr = get('amount');
        const saleOk = /<action>[\s\S]*?<action_type>sale<\/action_type>[\s\S]*?<success>1<\/success>[\s\S]*?<\/action>/.test(block);
        if (saleOk && condition !== 'failed' && condition !== 'canceled') {
          return {
            status: 'approved',
            transactionId,
            condition,
            amountUsdCents: amountStr ? Math.round(Number(amountStr) * 100) : null,
          };
        }
      }
      return { status: txBlocks.length ? 'declined' : 'not_found' };
    },

    /** Staff-initiated refund via NMI Transaction API. */
    async refundPayment({ providerRef, amountUsdCents }) {
      if (!configured) throw new Error('NMI card gateway is not configured.');
      const res = await postGateway('/api/transact.php', {
        security_key: securityKey,
        type: 'refund',
        transactionid: providerRef,
        amount: amountUsdCents ? (Number(amountUsdCents) / 100).toFixed(2) : undefined,
      });
      const p = new URLSearchParams(res.text);
      if (!res.ok || p.get('response') !== '1') {
        throw new Error(p.get('responsetext') || 'NMI refund failed.');
      }
      return { refundId: p.get('transactionid') || `nmi_ref_${providerRef}`, status: 'COMPLETED' };
    },

    /** Verify NMI webhook (`webhook-signature: t=<unix>,s=<hex>`) for async settlement/refund/chargeback events. */
    parseWebhook({ rawBody, headers }) {
      if (!webhookSecret) throw new WebhookSignatureError('NMI webhook secret is not configured.');
      const sigHeader = String(headers['webhook-signature'] || headers['x-nmi-signature'] || '');
      const parts = sigHeader.split(',').map((p) => p.trim());
      const tPart = parts.find((p) => p.startsWith('t='));
      const sPart = parts.find((p) => p.startsWith('s='));
      if (!tPart || !sPart) throw new WebhookSignatureError('Missing NMI webhook signature.');
      const ts = Number(tPart.slice(2));
      const sig = sPart.slice(2).toLowerCase();
      if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
        throw new WebhookSignatureError('Stale NMI webhook timestamp.');
      }
      const expected = crypto.createHmac('sha256', String(webhookSecret)).update(`${tPart.slice(2)}.${rawBody}`, 'utf8').digest('hex');
      if (!safeEq(expected, sig)) throw new WebhookSignatureError('Invalid NMI webhook signature.');

      const body = JSON.parse(rawBody);
      const evtType = String(body.event_type || body.type || '').toLowerCase();
      const eb = body.event_body || body;
      const eventId = String(body.event_id || body.id || `${evtType}:${eb.transaction_id || eb.order_id || ts}`);
      const providerRef = eb.transaction_id ? String(eb.transaction_id) : null;
      const intentId = eb.order_id ? String(eb.order_id) : null;
      const amountUsdCents = eb.amount !== undefined && eb.amount !== null ? Math.round(Number(eb.amount) * 100) : undefined;
      const currency = String(eb.currency || 'USD').toUpperCase();

      if (evtType.includes('chargeback') || evtType.includes('dispute')) {
        return { eventId, type: 'payment.disputed', providerRef, intentId, amountUsdCents, currency };
      }
      if (evtType.includes('refund') || evtType.includes('void')) {
        return { eventId, type: 'payment.refunded', providerRef, intentId, amountUsdCents, currency };
      }
      if (evtType === 'transaction.sale.success') {
        return { eventId, type: 'payment.succeeded', providerRef, intentId, amountUsdCents, currency };
      }
      if (evtType === 'transaction.sale.failure') {
        return { eventId, type: 'payment.failed', providerRef, intentId, amountUsdCents, currency };
      }
      return { eventId, type: 'ignored', providerRef, intentId, currency };
    },
  };
}
