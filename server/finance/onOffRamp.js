import crypto from 'node:crypto';
import { AppError, bad, conflict, forbidden, notFound, newId, nowIso } from './ledger.js';
import { WebhookSignatureError } from './providers.js';
import { EMBEDDED_CRYPTO_ASSETS, getEmbeddedAsset, usdCentsToAtomic, atomicToUsdCents, formatAtomic } from './embeddedWallet.js';

function safeEq(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Official MoonPay widget URL HMAC-SHA256 signer (signs new URL(url).search starting with `?`). */
export function signMoonPayUrl(urlWithQuery, secretKey) {
  const key = String(secretKey || '').trim().replace(/^['"]|['"]$/g, '');
  let queryWithQuestion = '';
  try {
    queryWithQuestion = new URL(urlWithQuery).search;
  } catch {
    const qIdx = urlWithQuery.indexOf('?');
    queryWithQuestion = qIdx >= 0 ? urlWithQuery.slice(qIdx) : '';
  }
  const sig = crypto.createHmac('sha256', key).update(queryWithQuestion, 'utf8').digest('base64');
  return `${urlWithQuery}&signature=${encodeURIComponent(sig)}`;
}

/** MoonPay `allowedIpAddress` HMAC-SHA256 base64 hash of the player's public IP (required by MoonPay IP matching). */
export function hashMoonPayAllowedIp(clientIp, secretKey) {
  const ip = String(clientIp || '').trim();
  if (!ip || ip === 'unknown' || ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('::ffff:127.')) {
    return null;
  }
  const key = String(secretKey || '').trim().replace(/^['"]|['"]$/g, '');
  if (!key) return null;
  return crypto.createHmac('sha256', key).update(ip, 'utf8').digest('base64');
}

/** Official MoonPay webhook verification (`Moonpay-Signature-V2: t=<unix>,s=<hex>`). */
export function verifyMoonPayWebhook(rawBody, signatureHeader, webhookSecret, { maxSkewSec = 300 } = {}) {
  if (!webhookSecret) throw new WebhookSignatureError('MoonPay webhook secret is not configured.');
  const parts = String(signatureHeader || '').split(',').map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith('t='));
  const sPart = parts.find((p) => p.startsWith('s='));
  if (!tPart || !sPart) throw new WebhookSignatureError('Missing Moonpay-Signature-V2 timestamp or signature.');
  const ts = Number(tPart.slice(2));
  const sig = sPart.slice(2).toLowerCase();
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSec) {
    throw new WebhookSignatureError('Stale MoonPay webhook timestamp.');
  }
  const expected = crypto.createHmac('sha256', String(webhookSecret)).update(`${tPart.slice(2)}.${rawBody}`, 'utf8').digest('hex');
  if (!safeEq(expected, sig)) throw new WebhookSignatureError('Invalid MoonPay webhook signature.');
  return JSON.parse(rawBody);
}

/** Signs a MoonPay webhook payload (used by automated tests). */
export function signMoonPayWebhook(webhookSecret, rawBody, ts = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', String(webhookSecret)).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
  return `t=${ts},s=${sig}`;
}

/** Signs a Coinbase Onramp/Offramp webhook payload (`x-coinbase-signature: t=<unix>,v1=<hex>`). */
export function signCoinbaseRampWebhook(secret, rawBody, ts = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', String(secret)).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
  return `t=${ts},v1=${sig}`;
}

/** Verifies Coinbase Onramp/Offramp webhook HMAC-SHA256 signature with replay-window timestamp check. */
export function verifyCoinbaseRampWebhook(rawBody, signatureHeader, secret, { maxSkewSec = 300 } = {}) {
  if (!secret) throw new WebhookSignatureError('Coinbase Onramp webhook secret is not configured.');
  const parts = String(signatureHeader || '').split(',').map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith('t='));
  const vPart = parts.find((p) => p.startsWith('v1='));
  if (!tPart || !vPart) throw new WebhookSignatureError('Missing Coinbase webhook signature header.');
  const ts = Number(tPart.slice(2));
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSec) {
    throw new WebhookSignatureError('Stale Coinbase webhook timestamp.');
  }
  const expected = crypto.createHmac('sha256', String(secret)).update(`${tPart.slice(2)}.${rawBody}`, 'utf8').digest('hex');
  if (!safeEq(expected, vPart.slice(3).toLowerCase())) throw new WebhookSignatureError('Invalid Coinbase webhook signature.');
  return JSON.parse(rawBody);
}

/** Signs dev-only sandbox on/off-ramp webhook payloads. */
export function signOnRampSandboxWebhook(secret, rawBody) {
  return crypto.createHmac('sha256', String(secret)).update(String(rawBody), 'utf8').digest('hex');
}

// ============================================================================
// Fee Schedules (Transparent, Upfront — Zero Hidden Spreads)
// ============================================================================
const PROVIDER_FEE_BPS = {
  coinbase: { usdc_base: { apple_pay: 0, google_pay: 0, debit_card: 0, bank_ach: 0 }, default: { apple_pay: 199, google_pay: 199, debit_card: 249, bank_ach: 50 } },
  moonpay:  { default: { apple_pay: 350, google_pay: 350, debit_card: 350, bank_ach: 100 } },
  transak:  { default: { apple_pay: 350, google_pay: 350, debit_card: 350, bank_ach: 100 } },
  sandbox:  { usdc_base: { apple_pay: 0, google_pay: 0, debit_card: 0, bank_ach: 0 }, default: { apple_pay: 100, google_pay: 100, debit_card: 100, bank_ach: 0 } },
};

const OFFRAMP_FEE_BPS = {
  coinbase: { bank_ach: 0, instant_debit: 150, paypal: 100 },
  moonpay:  { bank_ach: 100, instant_debit: 250, paypal: 250 },
  sandbox:  { bank_ach: 0, instant_debit: 100, paypal: 100 },
};

export function estimateOnRampFeeCents(provider, assetId, paymentMethod, fiatUsdCents) {
  const p = PROVIDER_FEE_BPS[provider] || PROVIDER_FEE_BPS.moonpay;
  const table = p[assetId] || p.default;
  const bps = table[paymentMethod] ?? table.debit_card ?? 250;
  return Math.round((Number(fiatUsdCents) * bps) / 10000);
}

export function estimateOffRampFeeCents(provider, payoutMethod, fiatUsdCents) {
  const p = OFFRAMP_FEE_BPS[provider] || OFFRAMP_FEE_BPS.moonpay;
  const bps = p[payoutMethod] ?? 100;
  return Math.round((Number(fiatUsdCents) * bps) / 10000);
}

// ============================================================================
// Provider Adapters (Coinbase CDP | MoonPay | Dev-Only Sandbox)
// ============================================================================

function coinbaseRampAdapter(config, fetchImpl = globalThis.fetch) {
  const c = config.onOffRamp?.coinbase || {};
  const apiBase = String(c.apiBase || 'https://api.developer.coinbase.com').replace(/\/+$/, '');
  const configured = Boolean(c.apiKeyName && c.apiPrivateKey && c.webhookSecret);

  const buildCdpJwt = () => {
    const rawSecret = String(c.apiPrivateKey || '').trim().replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);
    const nonce = crypto.randomBytes(16).toString('hex');
    const host = apiBase.replace(/^https?:\/\//i, '');
    const payloadObj = {
      sub: c.apiKeyName,
      iss: 'cdp',
      nbf: now,
      exp: now + 120,
      uri: `POST ${host}/onramp/v1/token`,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');

    // 1. Coinbase CDP ECDSA P-256 PEM key -> ES256 (IEEE-P1363 raw 64-byte R||S signature per RFC 7515)
    if (rawSecret.includes('BEGIN ')) {
      const keyObj = crypto.createPrivateKey(rawSecret);
      const alg = keyObj.asymmetricKeyType === 'ed25519' ? 'EdDSA' : 'ES256';
      const headerB64 = Buffer.from(JSON.stringify({ alg, kid: c.apiKeyName, typ: 'JWT', nonce })).toString('base64url');
      const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
      const sig =
        alg === 'EdDSA'
          ? crypto.sign(null, signingInput, keyObj)
          : crypto.sign('sha256', signingInput, { key: keyObj, dsaEncoding: 'ieee-p1363' });
      return `${headerB64}.${payloadB64}.${sig.toString('base64url')}`;
    }

    // 2. Coinbase CDP Ed25519 base64 key (64-byte seed+pub or 32-byte seed) -> EdDSA
    const rawBuf = Buffer.from(rawSecret, 'base64');
    if (rawBuf.length === 64 || rawBuf.length === 32) {
      const seed = rawBuf.subarray(0, 32);
      const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
      const keyObj = crypto.createPrivateKey({ key: Buffer.concat([pkcs8Prefix, seed]), format: 'der', type: 'pkcs8' });
      const headerB64 = Buffer.from(JSON.stringify({ alg: 'EdDSA', kid: c.apiKeyName, typ: 'JWT', nonce })).toString('base64url');
      const sig = crypto.sign(null, Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'), keyObj);
      return `${headerB64}.${payloadB64}.${sig.toString('base64url')}`;
    }

    // 3. Fallback HS256 for mock/sandbox test strings
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: c.apiKeyName, nonce })).toString('base64url');
    const sig = crypto.createHmac('sha256', rawSecret).update(`${headerB64}.${payloadB64}`).digest('base64url');
    return `${headerB64}.${payloadB64}.${sig}`;
  };

  const createSessionToken = async ({ address, blockchain, clientIp }) => {
    const res = await fetchImpl(`${apiBase}/onramp/v1/token`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${buildCdpJwt()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        addresses: [{ address, blockchains: [blockchain] }],
        ...(clientIp && clientIp !== 'unknown' ? { clientIp } : {}),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.token) {
      throw new AppError(502, 'ONRAMP_PROVIDER_ERROR', body?.message || `Coinbase session token failed (HTTP ${res.status})`);
    }
    return String(body.token);
  };

  return {
    id: 'coinbase',
    label: 'Coinbase Onramp & Offramp',
    embedMode: 'popup_or_redirect',
    paymentMethods: ['apple_pay', 'debit_card', 'bank_ach'],
    payoutMethods: ['bank_ach', 'instant_debit', 'paypal'],
    configured,
    async createBuySession({ order, wallet, asset, clientIp }) {
      const token = await createSessionToken({ address: wallet[asset.addressField], blockchain: asset.coinbaseNetwork, clientIp });
      const qs = new URLSearchParams({
        sessionToken: token,
        partnerUserRef: order.id,
        defaultAsset: asset.coinbaseAsset,
        defaultNetwork: asset.coinbaseNetwork,
        presetFiatAmount: (order.fiat_usd_cents / 100).toFixed(2),
        fiatCurrency: 'USD',
        ...(c.redirectUrl ? { redirectUrl: `${c.redirectUrl}?onramp_order=${encodeURIComponent(order.id)}` } : {}),
      });
      return {
        providerOrderId: order.id,
        sessionUrl: `https://pay.coinbase.com/buy/select-asset?${qs.toString()}`,
        embedType: 'coinbase_onramp',
      };
    },
    async createSellSession({ order, wallet, asset, clientIp }) {
      const token = await createSessionToken({ address: wallet[asset.addressField], blockchain: asset.coinbaseNetwork, clientIp });
      const qs = new URLSearchParams({
        sessionToken: token,
        partnerUserRef: order.id,
        defaultAsset: asset.coinbaseAsset,
        defaultNetwork: asset.coinbaseNetwork,
        presetFiatAmount: (order.fiat_usd_cents / 100).toFixed(2),
        ...(c.redirectUrl ? { redirectUrl: `${c.redirectUrl}?offramp_order=${encodeURIComponent(order.id)}` } : {}),
      });
      return {
        providerOrderId: order.id,
        sessionUrl: `https://pay.coinbase.com/v3/sell/input?${qs.toString()}`,
        embedType: 'coinbase_offramp',
      };
    },
    parseWebhook({ rawBody, headers }) {
      const data = verifyCoinbaseRampWebhook(rawBody, headers['x-coinbase-signature'] || headers['x-hook0-signature'], c.webhookSecret);
      const statusMap = {
        ONRAMP_TRANSACTION_STATUS_SUCCESS: 'completed',
        OFFRAMP_TRANSACTION_STATUS_SUCCESS: 'completed',
        completed: 'completed',
        ONRAMP_TRANSACTION_STATUS_FAILED: 'failed',
        OFFRAMP_TRANSACTION_STATUS_FAILED: 'failed',
        failed: 'failed',
      };
      return {
        eventId: String(data.eventId || data.id || `${data.orderId}:${data.status}`),
        orderId: String(data.partnerUserRef || data.orderId || ''),
        providerOrderId: String(data.transactionId || data.providerOrderId || data.orderId || ''),
        status: statusMap[data.status] || 'pending',
        settledCryptoAtomic: data.cryptoAmountAtomic ? String(data.cryptoAmountAtomic) : null,
        fiatUsdCents: data.fiatUsdCents ? Number(data.fiatUsdCents) : null,
        txHash: data.txHash ? String(data.txHash) : null,
      };
    },
  };
}

/** Exact string-to-BigInt decimal converter (zero IEEE-754 precision loss for webhook amounts). */
function decimalToAtomic(val, decimals) {
  const s = String(val ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  const atomic = BigInt(whole) * (10n ** BigInt(decimals)) + BigInt(padded || '0');
  return atomic > 0n ? atomic.toString() : null;
}

const MOONPAY_PAYMENT_METHOD_MAP = {
  apple_pay: 'apple_pay',
  google_pay: 'google_pay',
  debit_card: 'credit_debit_card',
  bank_ach: 'ach_bank_transfer',
};

// MoonPay Sandbox only supports a subset of live currency codes (e.g. usdc_base, eth_base,
// usdt_polygon have supportsTestMode=false on MoonPay's API). Map them to their same-address
// sandbox-supported equivalents when MOONPAY_ENVIRONMENT=sandbox so test checkout works smoothly.
const MOONPAY_SANDBOX_CODE_MAP = {
  usdc_base: 'usdc',
  eth_base: 'eth',
  usdt_polygon: 'usdc',
};

function moonPayRampAdapter(config, fetchImpl = globalThis.fetch) {
  const c = config.onOffRamp?.moonpay || {};
  const isProd = c.environment === 'production';
  const resolveCurrencyCode = (asset) => (isProd ? asset.moonpayCode : (MOONPAY_SANDBOX_CODE_MAP[asset.moonpayCode] || asset.moonpayCode));
  const buyBase = isProd ? 'https://buy.moonpay.com' : 'https://buy-sandbox.moonpay.com';
  const sellBase = isProd ? 'https://sell.moonpay.com' : 'https://sell-sandbox.moonpay.com';
  const apiBase = 'https://api.moonpay.com';
  const pubKey = String(c.publishableKey || '').trim().replace(/^['"]|['"]$/g, '');
  const secKey = String(c.secretKey || '').trim().replace(/^['"]|['"]$/g, '');
  const whKey = String(c.webhookSecret || '').trim().replace(/^['"]|['"]$/g, '');
  const configured = Boolean(pubKey && secKey && whKey);

  const assertKeyPrefixes = () => {
    const expectedPub = isProd ? 'pk_live_' : 'pk_test_';
    const expectedSec = isProd ? 'sk_live_' : 'sk_test_';
    if (!pubKey.startsWith(expectedPub)) {
      throw new AppError(
        502,
        'MOONPAY_KEY_MISMATCH',
        `MoonPay configuration mismatch: MOONPAY_PUBLISHABLE_KEY must start with ${expectedPub} for ${isProd ? 'production' : 'sandbox'} mode.`
      );
    }
    if (!secKey.startsWith(expectedSec)) {
      throw new AppError(
        502,
        'MOONPAY_KEY_MISMATCH',
        `MoonPay configuration mismatch: MOONPAY_SECRET_KEY must start with ${expectedSec} for ${isProd ? 'production' : 'sandbox'} mode (do not use the webhook key or live/test key from the other environment).`
      );
    }
  };

  return {
    id: 'moonpay',
    label: 'MoonPay (Apple Pay · Google Pay · Card)',
    embedMode: 'iframe',
    paymentMethods: ['apple_pay', 'google_pay', 'debit_card', 'bank_ach'],
    payoutMethods: ['bank_ach', 'instant_debit'],
    configured,
    async createBuySession({ order, wallet, asset, user, clientIp }) {
      assertKeyPrefixes();
      const mpMethod = MOONPAY_PAYMENT_METHOD_MAP[order.payment_method] || null;
      const allowedIpHash = hashMoonPayAllowedIp(clientIp, secKey);
      const qs = new URLSearchParams({
        apiKey: pubKey,
        currencyCode: resolveCurrencyCode(asset),
        walletAddress: wallet[asset.addressField],
        baseCurrencyCode: 'usd',
        baseCurrencyAmount: (order.fiat_usd_cents / 100).toFixed(2),
        lockAmount: 'true',
        externalTransactionId: order.id,
        theme: 'dark',
        colorCode: '#d4a94a',
        ...(mpMethod ? { paymentMethod: mpMethod } : {}),
        ...(user?.email ? { email: user.email } : {}),
        ...(c.redirectUrl ? { redirectURL: `${c.redirectUrl}${c.redirectUrl.includes('?') ? '&' : '?'}onramp_order=${encodeURIComponent(order.id)}` } : {}),
        ...(allowedIpHash ? { allowedIpAddress: allowedIpHash } : {}),
      });
      return {
        providerOrderId: order.id,
        sessionUrl: signMoonPayUrl(`${buyBase}?${qs.toString()}`, secKey),
        embedType: 'moonpay_iframe',
      };
    },
    async createSellSession({ order, wallet, asset, user, clientIp }) {
      assertKeyPrefixes();
      const allowedIpHash = hashMoonPayAllowedIp(clientIp, secKey);
      const qs = new URLSearchParams({
        apiKey: pubKey,
        baseCurrencyCode: resolveCurrencyCode(asset),
        refundWalletAddress: wallet[asset.addressField],
        quoteCurrencyCode: 'usd',
        quoteCurrencyAmount: (order.fiat_usd_cents / 100).toFixed(2),
        externalTransactionId: order.id,
        theme: 'dark',
        colorCode: '#d4a94a',
        ...(user?.email ? { email: user.email } : {}),
        ...(c.redirectUrl ? { redirectURL: `${c.redirectUrl}${c.redirectUrl.includes('?') ? '&' : '?'}offramp_order=${encodeURIComponent(order.id)}` } : {}),
        ...(allowedIpHash ? { allowedIpAddress: allowedIpHash } : {}),
      });
      return {
        providerOrderId: order.id,
        sessionUrl: signMoonPayUrl(`${sellBase}?${qs.toString()}`, secKey),
        embedType: 'moonpay_iframe',
      };
    },
    parseWebhook({ rawBody, headers }) {
      const data = verifyMoonPayWebhook(rawBody, headers['moonpay-signature-v2'], whKey);
      const tx = data.data || data;
      const st = String(tx.status || '').toLowerCase();
      return {
        eventId: String(data.id || `${tx.id}:${st}`),
        orderId: String(tx.externalTransactionId || ''),
        providerOrderId: String(tx.id || ''),
        status: st === 'completed' ? 'completed' : st === 'failed' ? 'failed' : 'pending',
        settledCryptoAtomic: tx.cryptoAmountAtomic ? String(tx.cryptoAmountAtomic) : null,
        settledCryptoDecimal: tx.quoteCurrencyAmount != null ? String(tx.quoteCurrencyAmount) : null,
        fiatUsdCents: tx.baseCurrencyAmount != null ? Math.round(Number(tx.baseCurrencyAmount) * 100) : null,
        txHash: tx.cryptoTransactionId ? String(tx.cryptoTransactionId) : null,
      };
    },
    async verifyTransaction(providerOrderId) {
      if (!configured || !providerOrderId) return { ok: true };
      const res = await fetchImpl(`${apiBase}/v1/transactions/${encodeURIComponent(providerOrderId)}?apiKey=${encodeURIComponent(pubKey)}`);
      if (!res.ok) return { ok: false, reason: `MoonPay re-fetch HTTP ${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: String(body.status || '').toLowerCase() === 'completed', status: body.status };
    },
    async fetchTransactionByExternalId(externalTransactionId) {
      if (!configured || !externalTransactionId) return null;
      const res = await fetchImpl(`${apiBase}/v1/transactions/ext/${encodeURIComponent(externalTransactionId)}?apiKey=${encodeURIComponent(pubKey)}`);
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      const list = Array.isArray(body) ? body : (body && typeof body === 'object' ? [body] : []);
      if (list.length === 0) return null;
      const tx = list.find((t) => String(t?.status || '').toLowerCase() === 'completed') || list[0];
      const st = String(tx?.status || '').toLowerCase();
      return {
        providerOrderId: tx?.id ? String(tx.id) : null,
        status: st === 'completed' ? 'completed' : st === 'failed' ? 'failed' : 'pending',
        rawStatus: st,
        settledCryptoDecimal: tx?.quoteCurrencyAmount != null ? String(tx.quoteCurrencyAmount) : null,
        fiatUsdCents: tx?.baseCurrencyAmount != null ? Math.round(Number(tx.baseCurrencyAmount) * 100) : null,
        txHash: tx?.cryptoTransactionId ? String(tx.cryptoTransactionId) : null,
      };
    },
  };
}

function sandboxRampAdapter(config) {
  return {
    id: 'sandbox',
    label: 'Instant Sandbox Ramp (Development Only)',
    embedMode: 'inline',
    paymentMethods: ['apple_pay', 'google_pay', 'debit_card', 'bank_ach'],
    payoutMethods: ['bank_ach', 'instant_debit'],
    configured: !config.isProd && Boolean(config.onOffRamp?.sandboxWebhookSecret),
    async createBuySession({ order }) {
      if (config.isProd) throw forbidden('SANDBOX_BLOCKED', 'Sandbox on-ramp is disabled in production.');
      return {
        providerOrderId: `sbx_on_${order.id}`,
        sessionUrl: null,
        embedType: 'sandbox_inline',
      };
    },
    async createSellSession({ order }) {
      if (config.isProd) throw forbidden('SANDBOX_BLOCKED', 'Sandbox off-ramp is disabled in production.');
      return {
        providerOrderId: `sbx_off_${order.id}`,
        sessionUrl: null,
        embedType: 'sandbox_inline',
      };
    },
    parseWebhook({ rawBody, headers }) {
      if (config.isProd) throw forbidden('SANDBOX_BLOCKED', 'Sandbox webhooks are disabled in production.');
      const sig = String(headers['x-onramp-sandbox-signature'] || '');
      const expected = signOnRampSandboxWebhook(config.onOffRamp.sandboxWebhookSecret, rawBody);
      if (!sig || !safeEq(sig, expected)) throw new WebhookSignatureError('Invalid sandbox on-ramp webhook signature.');
      const data = JSON.parse(rawBody);
      return {
        eventId: String(data.eventId || `${data.orderId}:${data.status}`),
        orderId: String(data.orderId || ''),
        providerOrderId: String(data.providerOrderId || ''),
        status: String(data.status || 'pending'),
        settledCryptoAtomic: data.settledCryptoAtomic ? String(data.settledCryptoAtomic) : null,
        fiatUsdCents: data.fiatUsdCents ? Number(data.fiatUsdCents) : null,
        txHash: data.txHash ? String(data.txHash) : null,
      };
    },
  };
}

// ============================================================================
// OnOffRampService — Embedded Buy Crypto + Cash Out to Bank/Debit Card
// ============================================================================

export class OnOffRampService {
  constructor({ db, audit, accounts, embeddedWallet, config, fetchImpl = globalThis.fetch }) {
    Object.assign(this, { db, audit, accounts, embeddedWallet, config });
    this.buyProviders = new Map();
    this.sellProviders = new Map();
    const all = {
      coinbase: coinbaseRampAdapter(config, fetchImpl),
      moonpay: moonPayRampAdapter(config, fetchImpl),
      ...(!config.isProd ? { sandbox: sandboxRampAdapter(config) } : {}),
    };
    for (const id of config.onOffRamp?.enabledProviders || []) {
      if (all[id]?.configured) this.buyProviders.set(id, all[id]);
    }
    for (const id of config.onOffRamp?.enabledOffRampProviders || []) {
      if (all[id]?.configured) this.sellProviders.set(id, all[id]);
    }
  }

  getOptions() {
    const c = this.config.onOffRamp;
    const mpCfg = c.moonpay || {};
    const mpPubKey = String(mpCfg.publishableKey || '').trim().replace(/^['"]|['"]$/g, '');
    const buyList = [...this.buyProviders.values()].map((p) => ({
      id: p.id,
      label: p.label,
      embedMode: p.embedMode,
      paymentMethods: p.paymentMethods,
    }));
    const sellList = [...this.sellProviders.values()].map((p) => ({
      id: p.id,
      label: p.label,
      embedMode: p.embedMode,
      payoutMethods: p.payoutMethods,
    }));
    return {
      onRampEnabled: buyList.length > 0 && this.embeddedWallet.enabled,
      offRampEnabled: sellList.length > 0 && this.embeddedWallet.enabled,
      defaultAsset: this.embeddedWallet.defaultAsset,
      minUsd: c.minUsdCents / 100,
      maxUsd: c.maxUsdCents / 100,
      dailyLimitUsd: c.dailyLimitUsdCents / 100,
      providers: buyList,
      offRampProviders: sellList,
      assets: this.embeddedWallet.listSupportedAssets(),
      moonpaySdk: mpPubKey
        ? {
            apiKey: mpPubKey,
            environment: mpCfg.environment === 'production' ? 'production' : 'sandbox',
            defaultCurrencyCode: mpCfg.environment === 'production' ? 'usdc_base' : 'eth',
          }
        : null,
    };
  }

  /**
   * Signs a MoonPay Web SDK overlay URL (`moonPaySdk.generateUrlForSigning()`)
   * using the server's `MOONPAY_SECRET_KEY` after verifying origin, key prefix,
   * publishable key, and (when provided) server-side order parameters.
   */
  signMoonPayOverlayUrl(user, { url, orderId = null } = {}) {
    if (!user || user.status !== 'active') throw forbidden('ACCOUNT_INACTIVE', 'Account is not active.');
    const mpCfg = this.config.onOffRamp?.moonpay || {};
    const isProd = mpCfg.environment === 'production';
    const pubKey = String(mpCfg.publishableKey || '').trim().replace(/^['"]|['"]$/g, '');
    const secKey = String(mpCfg.secretKey || '').trim().replace(/^['"]|['"]$/g, '');
    if (!secKey) throw bad('MOONPAY_NOT_CONFIGURED', 'MoonPay signing secret is not configured.');
    const expectedSec = isProd ? 'sk_live_' : 'sk_test_';
    if (!secKey.startsWith(expectedSec)) {
      throw new AppError(
        502,
        'MOONPAY_KEY_MISMATCH',
        `MoonPay configuration mismatch: MOONPAY_SECRET_KEY must start with ${expectedSec} for ${isProd ? 'production' : 'sandbox'} mode.`
      );
    }
    const rawUrl = String(url || '').trim();
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw bad('INVALID_URL', 'Invalid MoonPay widget URL.');
    }
    const allowedHosts = isProd
      ? new Set(['buy.moonpay.com', 'sell.moonpay.com'])
      : new Set(['buy-sandbox.moonpay.com', 'sell-sandbox.moonpay.com']);
    if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) {
      throw bad('INVALID_ORIGIN', 'URL origin is not an allowed MoonPay host for this environment.');
    }
    if (!parsed.search || parsed.search.length <= 1) {
      throw bad('INVALID_URL', 'MoonPay widget URL must include query parameters.');
    }
    if (parsed.searchParams.has('signature')) {
      throw bad('ALREADY_SIGNED', 'MoonPay widget URL must not already contain a signature parameter.');
    }
    if (pubKey && parsed.searchParams.get('apiKey') !== pubKey) {
      throw bad('INVALID_API_KEY', 'MoonPay widget URL apiKey does not match server configuration.');
    }
    if (orderId) {
      const existing = this.db.get('SELECT id, user_id, provider, metadata FROM onramp_orders WHERE id = ?', String(orderId));
      if (!existing || existing.user_id !== user.id || existing.provider !== 'moonpay') {
        throw notFound('ORDER_NOT_FOUND', 'On-ramp order not found.');
      }
      const extId = parsed.searchParams.get('externalTransactionId');
      if (extId && extId !== existing.id) {
        throw bad('ORDER_MISMATCH', 'Widget externalTransactionId does not match order.');
      }
      let meta = {};
      try { meta = JSON.parse(existing.metadata || '{}'); } catch {}
      const reqAddr = parsed.searchParams.get('walletAddress');
      if (meta.walletAddress && reqAddr && reqAddr !== meta.walletAddress) {
        throw bad('WALLET_MISMATCH', 'Widget walletAddress does not match player embedded wallet.');
      }
    }
    const signature = crypto.createHmac('sha256', secKey).update(parsed.search, 'utf8').digest('base64');
    return { signature };
  }

  quoteBuy({ asset, fiatUsdCents, provider = null, paymentMethod = 'apple_pay' }) {
    const a = getEmbeddedAsset(asset || this.embeddedWallet.defaultAsset);
    if (!a || !this.embeddedWallet.enabledAssets.includes(a.id)) throw bad('UNSUPPORTED_ASSET', 'Unsupported cryptocurrency.');
    const cents = Math.round(Number(fiatUsdCents));
    const c = this.config.onOffRamp;
    if (!Number.isSafeInteger(cents) || cents < c.minUsdCents || cents > c.maxUsdCents) {
      throw bad('INVALID_AMOUNT', `Buy amount must be between $${(c.minUsdCents / 100).toFixed(2)} and $${(c.maxUsdCents / 100).toFixed(2)}.`);
    }
    const chosenProv = provider ? this.buyProviders.get(provider) : [...this.buyProviders.values()][0];
    const provId = chosenProv?.id || 'coinbase';
    const feeCents = estimateOnRampFeeCents(provId, a.id, paymentMethod, cents);
    const totalChargeCents = cents + feeCents;
    const expectedAtomic = usdCentsToAtomic(cents, a);
    return {
      provider: provId,
      asset: a.id,
      symbol: a.symbol,
      network: a.network,
      networkLabel: a.networkLabel,
      paymentMethod,
      fiatUsdCents: cents,
      fiatUsd: Number((cents / 100).toFixed(2)),
      feeUsdCents: feeCents,
      feeUsd: Number((feeCents / 100).toFixed(2)),
      totalChargeUsd: Number((totalChargeCents / 100).toFixed(2)),
      exchangeRate: a.defaultUsdRate,
      expectedCryptoAtomic: expectedAtomic.toString(),
      expectedCryptoDisplay: formatAtomic(expectedAtomic.toString(), a.decimals),
    };
  }

  /**
   * Creates an embedded Buy Crypto on-ramp order.
   * Strict separation: settling this order credits ONLY the player's embedded crypto wallet (NEVER GC or SC).
   */
  async createOnRampOrder(user, { asset, fiatUsd, fiatUsdCents, provider, paymentMethod = 'apple_pay', targetPackageId = null, idempotencyKey }, { geo = null, ip = null } = {}) {
    if (user.status !== 'active') throw forbidden('ACCOUNT_INACTIVE', 'Account is not active.');
    if (user.self_excluded_until && user.self_excluded_until > nowIso()) throw forbidden('SELF_EXCLUDED', 'Account is currently self-excluded.');
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey))) {
      throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    }
    const prov = provider ? this.buyProviders.get(String(provider).toLowerCase()) : [...this.buyProviders.values()][0];
    if (!prov) throw bad('ONRAMP_DISABLED', 'No fiat-to-crypto on-ramp provider is currently enabled.');
    if (!prov.paymentMethods.includes(paymentMethod)) throw bad('METHOD_UNSUPPORTED', 'Selected payment method is not supported by this provider.');

    const cents = fiatUsdCents !== undefined ? Math.round(Number(fiatUsdCents)) : Math.round(Number(fiatUsd) * 100);
    const q = this.quoteBuy({ asset: asset || this.embeddedWallet.defaultAsset, fiatUsdCents: cents, provider: prov.id, paymentMethod });
    this.accounts?.assertWithinDepositLimits?.(user.id, q.fiatUsdCents);
    const assetObj = getEmbeddedAsset(q.asset);

    // Ensure the player has a provisioned embedded wallet BEFORE db.tx()
    const wallet = await this.embeddedWallet.ensureWallet(user, { ip });
    if (wallet.status !== 'active') throw forbidden('WALLET_FROZEN', 'Your crypto wallet is currently frozen. Please contact support.');

    const created = this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM onramp_orders WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.asset !== q.asset || dup.fiat_usd_cents !== q.fiatUsdCents || dup.provider !== prov.id) {
          throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different parameters.');
        }
        return { order: this.publicOnRampOrder(dup), replayed: true };
      }
      const since = new Date(Date.now() - 86400e3).toISOString();
      const daily = this.db.get(
        "SELECT COALESCE(SUM(fiat_usd_cents),0) s FROM onramp_orders WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','completed')",
        user.id, since
      ).s;
      if (daily + q.fiatUsdCents > this.config.onOffRamp.dailyLimitUsdCents) {
        throw forbidden('DAILY_LIMIT', 'Daily crypto purchase limit reached.');
      }

      const id = newId('onr');
      const now = nowIso();
      const expiresAt = new Date(Date.now() + this.config.onOffRamp.orderTtlMinutes * 60e3).toISOString();
      this.db.run(
        `INSERT INTO onramp_orders
          (id,user_id,wallet_id,provider,asset,network,fiat_usd_cents,fee_usd_cents,expected_crypto_atomic,exchange_rate,payment_method,status,target_package_id,idempotency_key,metadata,created_at,updated_at,expires_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?,?,?)`,
        id, user.id, wallet.id, prov.id, q.asset, q.network, q.fiatUsdCents, q.feeUsdCents, q.expectedCryptoAtomic,
        String(q.exchangeRate), paymentMethod, targetPackageId ? String(targetPackageId).slice(0, 64) : null,
        idempotencyKey, JSON.stringify({ geoBlockedSc: geo?.scAllowed === false }), now, now, expiresAt
      );
      return { _row: this.db.get('SELECT * FROM onramp_orders WHERE id = ?', id), replayed: false };
    });

    if (created.replayed) return created;

    try {
      const session = await prov.createBuySession({ order: created._row, wallet, asset: assetObj, user, clientIp: ip });
      this.db.tx(() => {
        this.db.run(
          'UPDATE onramp_orders SET provider_order_id = ?, session_url = ?, metadata = ?, updated_at = ? WHERE id = ?',
          session.providerOrderId || null,
          session.sessionUrl || null,
          JSON.stringify({ embedType: session.embedType, walletAddress: wallet[assetObj.addressField] }),
          nowIso(),
          created._row.id
        );
      });
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'ONRAMP_ORDER_CREATED',
        targetType: 'onramp_order',
        targetId: created._row.id,
        details: { provider: prov.id, asset: q.asset, fiatUsdCents: q.fiatUsdCents, paymentMethod, targetPackageId },
        ip,
      });
      return { order: this.publicOnRampOrder(this.db.get('SELECT * FROM onramp_orders WHERE id = ?', created._row.id)), replayed: false };
    } catch (e) {
      this.db.run("UPDATE onramp_orders SET status = 'failed', failure_reason = 'provider_session_error', updated_at = ? WHERE id = ?", nowIso(), created._row.id);
      this.audit.record({ action: 'ONRAMP_SESSION_FAILED', targetType: 'onramp_order', targetId: created._row.id, details: { provider: prov.id, message: e.message } });
      throw e instanceof AppError ? e : new AppError(502, 'ONRAMP_PROVIDER_ERROR', 'Unable to launch Buy Crypto provider. Please try again.');
    }
  }

  /**
   * Signed webhook handler for fiat-to-crypto on-ramp settlement.
   * Verifies signature, deduplicates replays, re-verifies with provider when supported,
   * and atomically credits ONLY the player's embedded crypto wallet.
   */
  async handleOnRampWebhook(providerId, rawBody, headers) {
    const prov = this.buyProviders.get(String(providerId || '').toLowerCase());
    if (!prov) throw notFound('PROVIDER_DISABLED', 'Unknown or disabled on-ramp provider.');
    let evt;
    try {
      evt = prov.parseWebhook({ rawBody, headers });
    } catch (e) {
      if (e instanceof WebhookSignatureError) {
        this.audit.record({ action: 'ONRAMP_WEBHOOK_REJECTED', targetType: 'onramp_provider', targetId: prov.id, details: { reason: e.message } });
        throw new AppError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed.');
      }
      throw e;
    }

    const dup = this.db.get('SELECT 1 x FROM crypto_webhook_events WHERE provider = ? AND event_id = ?', prov.id, evt.eventId);
    if (dup) return { received: true, duplicate: true };

    if (evt.status === 'completed' && prov.verifyTransaction && evt.providerOrderId) {
      const check = await prov.verifyTransaction(evt.providerOrderId);
      if (!check.ok) {
        this.db.run(
          'INSERT INTO crypto_webhook_events (provider,event_id,direction,order_id,status,outcome,raw,received_at) VALUES (?,?,?,?,?,?,?,?)',
          prov.id, evt.eventId, 'onramp', evt.orderId || null, evt.status, 'verification_failed', rawBody, nowIso()
        );
        return { received: true, outcome: 'verification_failed' };
      }
    }

    return this.db.tx(() => {
      if (this.db.get('SELECT 1 x FROM crypto_webhook_events WHERE provider = ? AND event_id = ?', prov.id, evt.eventId)) {
        return { received: true, duplicate: true };
      }
      const order =
        (evt.orderId && this.db.get('SELECT * FROM onramp_orders WHERE id = ? AND provider = ?', evt.orderId, prov.id)) ||
        (evt.providerOrderId && this.db.get('SELECT * FROM onramp_orders WHERE provider = ? AND provider_order_id = ?', prov.id, evt.providerOrderId));

      let outcome = 'ignored';
      if (!order) {
        outcome = 'unknown_order';
      } else if (evt.status === 'completed') {
        if (order.status === 'completed') {
          outcome = 'already_completed';
        } else if (evt.fiatUsdCents && Math.abs(evt.fiatUsdCents - order.fiat_usd_cents) > 2) {
          this.db.run("UPDATE onramp_orders SET status = 'review', failure_reason = 'amount_mismatch', updated_at = ? WHERE id = ?", nowIso(), order.id);
          outcome = 'amount_mismatch';
        } else {
          const orderAsset = getEmbeddedAsset(order.asset);
          const settledAtomic =
            evt.settledCryptoAtomic ||
            (evt.settledCryptoDecimal && orderAsset ? decimalToAtomic(evt.settledCryptoDecimal, orderAsset.decimals) : null) ||
            order.expected_crypto_atomic;
          this.embeddedWallet.postCryptoLedger({
            userId: order.user_id,
            asset: order.asset,
            type: 'ONRAMP_CREDIT',
            deltaAtomic: settledAtomic,
            usdCents: order.fiat_usd_cents,
            feeUsdCents: order.fee_usd_cents,
            exchangeRate: order.exchange_rate,
            refType: 'onramp_order',
            refId: order.id,
            txHash: evt.txHash,
            providerRef: evt.providerOrderId || order.provider_order_id,
            idempotencyKey: `onramp:${order.id}:credit`,
            metadata: { provider: prov.id, paymentMethod: order.payment_method },
          });
          this.db.run(
            "UPDATE onramp_orders SET status = 'completed', settled_crypto_atomic = ?, tx_hash = COALESCE(?, tx_hash), completed_at = ?, updated_at = ? WHERE id = ?",
            settledAtomic, evt.txHash, nowIso(), nowIso(), order.id
          );
          outcome = 'credited';
        }
      } else if (evt.status === 'failed' || evt.status === 'expired') {
        if (['created', 'pending'].includes(order.status)) {
          this.db.run("UPDATE onramp_orders SET status = ?, failure_reason = ?, updated_at = ? WHERE id = ?", evt.status, `provider_${evt.status}`, nowIso(), order.id);
        }
        outcome = evt.status;
      }

      this.db.run(
        'INSERT INTO crypto_webhook_events (provider,event_id,direction,order_id,status,outcome,raw,received_at) VALUES (?,?,?,?,?,?,?,?)',
        prov.id, evt.eventId, 'onramp', order?.id || evt.orderId || null, evt.status, outcome, rawBody, nowIso()
      );
      return { received: true, outcome, orderId: order?.id || null };
    });
  }

  /**
   * Owner-scoped direct provider sync for a pending/expired MoonPay on-ramp order.
   * Queries MoonPay GET /v1/transactions/ext/:orderId directly on the server and atomically
   * credits the player's embedded crypto wallet (idempotent with webhook via `onramp:<id>:credit`).
   */
  async syncOnRampOrder(user, orderId) {
    const order = this.db.get('SELECT * FROM onramp_orders WHERE id = ? AND user_id = ?', orderId, user.id);
    if (!order) throw notFound('NOT_FOUND', 'On-ramp order not found.');
    if (order.status === 'completed') {
      return { order: this.publicOnRampOrder(order), synced: true, alreadyCompleted: true, providerStatus: 'completed' };
    }
    const prov = this.buyProviders.get(String(order.provider || '').toLowerCase());
    if (!prov?.fetchTransactionByExternalId) {
      return { order: this.publicOnRampOrder(order), synced: false, providerStatus: order.status };
    }
    const remote = await prov.fetchTransactionByExternalId(order.id);
    if (!remote) {
      return { order: this.publicOnRampOrder(order), synced: true, providerStatus: 'waiting' };
    }
    if (remote.status === 'completed') {
      const settled = this.db.tx(() => {
        const cur = this.db.get('SELECT * FROM onramp_orders WHERE id = ? AND user_id = ?', order.id, user.id);
        if (!cur) throw notFound('NOT_FOUND', 'On-ramp order not found.');
        if (cur.status === 'completed') return { alreadyCompleted: true };
        const orderAsset = getEmbeddedAsset(cur.asset);
        const settledAtomic =
          (remote.settledCryptoDecimal && orderAsset ? decimalToAtomic(remote.settledCryptoDecimal, orderAsset.decimals) : null) ||
          cur.expected_crypto_atomic;
        this.embeddedWallet.postCryptoLedger({
          userId: cur.user_id,
          asset: cur.asset,
          type: 'ONRAMP_CREDIT',
          deltaAtomic: settledAtomic,
          usdCents: remote.fiatUsdCents || cur.fiat_usd_cents,
          feeUsdCents: cur.fee_usd_cents,
          exchangeRate: cur.exchange_rate,
          refType: 'onramp_order',
          refId: cur.id,
          txHash: remote.txHash,
          providerRef: remote.providerOrderId || cur.provider_order_id,
          idempotencyKey: `onramp:${cur.id}:credit`,
          metadata: { provider: prov.id, paymentMethod: cur.payment_method, source: 'api_sync' },
        });
        this.db.run(
          "UPDATE onramp_orders SET status = 'completed', provider_order_id = COALESCE(?, provider_order_id), settled_crypto_atomic = ?, tx_hash = COALESCE(?, tx_hash), completed_at = ?, updated_at = ? WHERE id = ?",
          remote.providerOrderId, settledAtomic, remote.txHash, nowIso(), nowIso(), cur.id
        );
        return { alreadyCompleted: false };
      });
      return {
        order: this.publicOnRampOrder(this.db.get('SELECT * FROM onramp_orders WHERE id = ?', order.id)),
        synced: true,
        alreadyCompleted: settled.alreadyCompleted,
        providerStatus: remote.rawStatus,
      };
    }
    if (remote.status === 'failed' && ['created', 'pending'].includes(order.status)) {
      this.db.run("UPDATE onramp_orders SET status = 'failed', failure_reason = 'provider_failed', updated_at = ? WHERE id = ?", nowIso(), order.id);
    }
    return {
      order: this.publicOnRampOrder(this.db.get('SELECT * FROM onramp_orders WHERE id = ?', order.id)),
      synced: true,
      providerStatus: remote.rawStatus,
    };
  }

  /**
   * Creates a licensed Off-Ramp order (Cash Out from the player's embedded crypto wallet to Bank ACH / Debit Card).
   * Requires KYC verified + active unfrozen wallet + step-up auth (enforced by router).
   */
  async createOffRampOrder(user, { asset, fiatUsd, fiatUsdCents, provider, payoutMethod = 'bank_ach', redemptionId = null, idempotencyKey }, { ip = null } = {}) {
    if (user.status !== 'active') throw forbidden('ACCOUNT_INACTIVE', 'Account is not active.');
    if (user.kyc_status !== 'verified') throw forbidden('KYC_REQUIRED', 'Identity verification is required before cashing out to a bank or card.');
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey))) {
      throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    }
    const prov = provider ? this.sellProviders.get(String(provider).toLowerCase()) : [...this.sellProviders.values()][0];
    if (!prov) throw bad('OFFRAMP_DISABLED', 'No crypto-to-fiat off-ramp provider is currently enabled.');
    if (!prov.payoutMethods.includes(payoutMethod)) throw bad('METHOD_UNSUPPORTED', 'Unsupported cash-out payout method.');

    const assetObj = getEmbeddedAsset(asset || this.embeddedWallet.defaultAsset);
    if (!assetObj || !this.embeddedWallet.enabledAssets.includes(assetObj.id)) throw bad('UNSUPPORTED_ASSET', 'Unsupported cryptocurrency.');
    const wallet = this.embeddedWallet.getWalletRow(user.id);
    if (!wallet) throw notFound('WALLET_NOT_FOUND', 'No embedded wallet found.');
    if (wallet.status !== 'active') throw forbidden('WALLET_FROZEN', 'Your crypto wallet is frozen.');

    const cents = fiatUsdCents !== undefined ? Math.round(Number(fiatUsdCents)) : Math.round(Number(fiatUsd) * 100);
    if (!Number.isSafeInteger(cents) || cents < 1000 || cents > this.config.onOffRamp.maxUsdCents) {
      throw bad('INVALID_AMOUNT', `Cash-out amount must be between $10.00 and $${(this.config.onOffRamp.maxUsdCents / 100).toFixed(2)}.`);
    }
    const feeCents = estimateOffRampFeeCents(prov.id, payoutMethod, cents);
    const cryptoAtomic = usdCentsToAtomic(cents, assetObj);

    const created = this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM offramp_orders WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.asset !== assetObj.id || dup.fiat_usd_cents !== cents || dup.provider !== prov.id) {
          throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different parameters.');
        }
        return { order: this.publicOffRampOrder(dup), replayed: true };
      }

      const id = newId('off');
      const now = nowIso();
      // Atomically debit the embedded wallet balance (reverted via OFFRAMP_REFUND if provider fails)
      this.embeddedWallet.postCryptoLedger({
        userId: user.id,
        asset: assetObj.id,
        type: 'OFFRAMP_DEBIT',
        deltaAtomic: (-cryptoAtomic).toString(),
        usdCents: -cents,
        feeUsdCents: feeCents,
        exchangeRate: assetObj.defaultUsdRate,
        refType: 'offramp_order',
        refId: id,
        idempotencyKey: `offramp:${id}:debit`,
        metadata: { provider: prov.id, payoutMethod, redemptionId },
      });

      this.db.run(
        `INSERT INTO offramp_orders
          (id,user_id,wallet_id,redemption_id,provider,asset,network,crypto_atomic,fiat_usd_cents,fee_usd_cents,exchange_rate,payout_method,status,idempotency_key,metadata,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?)`,
        id, user.id, wallet.id, redemptionId || null, prov.id, assetObj.id, assetObj.network, cryptoAtomic.toString(),
        cents, feeCents, String(assetObj.defaultUsdRate), payoutMethod, idempotencyKey, '{}', now, now
      );
      return { _row: this.db.get('SELECT * FROM offramp_orders WHERE id = ?', id), replayed: false };
    });

    if (created.replayed) return created;

    try {
      const session = await prov.createSellSession({ order: created._row, wallet, asset: assetObj, user, clientIp: ip });
      this.db.tx(() => {
        this.db.run(
          "UPDATE offramp_orders SET provider_order_id = ?, session_url = ?, status = 'processing', metadata = ?, updated_at = ? WHERE id = ?",
          session.providerOrderId || null,
          session.sessionUrl || null,
          JSON.stringify({ embedType: session.embedType }),
          nowIso(),
          created._row.id
        );
      });
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'OFFRAMP_ORDER_CREATED',
        targetType: 'offramp_order',
        targetId: created._row.id,
        details: { provider: prov.id, asset: assetObj.id, fiatUsdCents: cents, payoutMethod },
        ip,
      });
      return { order: this.publicOffRampOrder(this.db.get('SELECT * FROM offramp_orders WHERE id = ?', created._row.id)), replayed: false };
    } catch (e) {
      // Automatic atomic refund on provider session failure
      this.db.tx(() => {
        const cur = this.db.get('SELECT * FROM offramp_orders WHERE id = ?', created._row.id);
        if (cur && ['created', 'pending'].includes(cur.status)) {
          this.embeddedWallet.postCryptoLedger({
            userId: cur.user_id,
            asset: cur.asset,
            type: 'OFFRAMP_REFUND',
            deltaAtomic: cur.crypto_atomic,
            usdCents: cur.fiat_usd_cents,
            exchangeRate: cur.exchange_rate,
            refType: 'offramp_order',
            refId: cur.id,
            idempotencyKey: `offramp:${cur.id}:refund`,
            metadata: { reason: 'provider_session_error' },
          });
          this.db.run("UPDATE offramp_orders SET status = 'failed', failure_reason = 'provider_session_error', updated_at = ? WHERE id = ?", nowIso(), cur.id);
        }
      });
      throw e instanceof AppError ? e : new AppError(502, 'OFFRAMP_PROVIDER_ERROR', 'Unable to start cash-out session. Your crypto balance was not deducted.');
    }
  }

  /** Signed webhook handler for off-ramp completion or failure (releases crypto back on failure). */
  async handleOffRampWebhook(providerId, rawBody, headers) {
    const prov = this.sellProviders.get(String(providerId || '').toLowerCase());
    if (!prov) throw notFound('PROVIDER_DISABLED', 'Unknown or disabled off-ramp provider.');
    let evt;
    try {
      evt = prov.parseWebhook({ rawBody, headers });
    } catch (e) {
      if (e instanceof WebhookSignatureError) {
        this.audit.record({ action: 'OFFRAMP_WEBHOOK_REJECTED', targetType: 'offramp_provider', targetId: prov.id, details: { reason: e.message } });
        throw new AppError(401, 'INVALID_SIGNATURE', 'Off-ramp webhook signature verification failed.');
      }
      throw e;
    }

    return this.db.tx(() => {
      if (this.db.get('SELECT 1 x FROM crypto_webhook_events WHERE provider = ? AND event_id = ?', prov.id, evt.eventId)) {
        return { received: true, duplicate: true };
      }
      const order =
        (evt.orderId && this.db.get('SELECT * FROM offramp_orders WHERE id = ? AND provider = ?', evt.orderId, prov.id)) ||
        (evt.providerOrderId && this.db.get('SELECT * FROM offramp_orders WHERE provider = ? AND provider_order_id = ?', prov.id, evt.providerOrderId));

      let outcome = 'ignored';
      if (!order) {
        outcome = 'unknown_order';
      } else if (evt.status === 'completed') {
        if (order.status === 'completed') outcome = 'already_completed';
        else {
          this.db.run(
            "UPDATE offramp_orders SET status = 'completed', tx_hash = COALESCE(?, tx_hash), completed_at = ?, updated_at = ? WHERE id = ?",
            evt.txHash, nowIso(), nowIso(), order.id
          );
          outcome = 'completed';
        }
      } else if (evt.status === 'failed' || evt.status === 'cancelled') {
        if (['created', 'pending', 'processing'].includes(order.status)) {
          this.embeddedWallet.postCryptoLedger({
            userId: order.user_id,
            asset: order.asset,
            type: 'OFFRAMP_REFUND',
            deltaAtomic: order.crypto_atomic,
            usdCents: order.fiat_usd_cents,
            exchangeRate: order.exchange_rate,
            refType: 'offramp_order',
            refId: order.id,
            idempotencyKey: `offramp:${order.id}:refund`,
            metadata: { reason: `provider_${evt.status}` },
          });
          this.db.run("UPDATE offramp_orders SET status = ?, failure_reason = ?, updated_at = ? WHERE id = ?", evt.status, `provider_${evt.status}`, nowIso(), order.id);
          outcome = 'refunded';
        }
      }

      this.db.run(
        'INSERT INTO crypto_webhook_events (provider,event_id,direction,order_id,status,outcome,raw,received_at) VALUES (?,?,?,?,?,?,?,?)',
        prov.id, evt.eventId, 'offramp', order?.id || evt.orderId || null, evt.status, outcome, rawBody, nowIso()
      );
      return { received: true, outcome, orderId: order?.id || null };
    });
  }

  publicOnRampOrder(r) {
    if (!r) return null;
    const a = EMBEDDED_CRYPTO_ASSETS[r.asset];
    const meta = JSON.parse(r.metadata || '{}');
    return {
      id: r.id,
      provider: r.provider,
      asset: r.asset,
      symbol: a?.symbol || r.asset.toUpperCase(),
      network: r.network,
      fiatUsd: Number((r.fiat_usd_cents / 100).toFixed(2)),
      feeUsd: Number((r.fee_usd_cents / 100).toFixed(2)),
      expectedCryptoDisplay: a ? formatAtomic(r.expected_crypto_atomic, a.decimals) : r.expected_crypto_atomic,
      settledCryptoDisplay: r.settled_crypto_atomic && a ? formatAtomic(r.settled_crypto_atomic, a.decimals) : null,
      paymentMethod: r.payment_method,
      status: r.status,
      targetPackageId: r.target_package_id || null,
      sessionUrl: r.session_url || null,
      embedType: meta.embedType || null,
      txHash: r.tx_hash || null,
      failureReason: r.failure_reason || null,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      completedAt: r.completed_at || null,
    };
  }

  publicOffRampOrder(r) {
    if (!r) return null;
    const a = EMBEDDED_CRYPTO_ASSETS[r.asset];
    const meta = JSON.parse(r.metadata || '{}');
    return {
      id: r.id,
      provider: r.provider,
      asset: r.asset,
      symbol: a?.symbol || r.asset.toUpperCase(),
      network: r.network,
      cryptoDisplay: a ? formatAtomic(r.crypto_atomic, a.decimals) : r.crypto_atomic,
      fiatUsd: Number((r.fiat_usd_cents / 100).toFixed(2)),
      feeUsd: Number((r.fee_usd_cents / 100).toFixed(2)),
      netPayoutUsd: Number(((r.fiat_usd_cents - r.fee_usd_cents) / 100).toFixed(2)),
      payoutMethod: r.payout_method,
      status: r.status,
      sessionUrl: r.session_url || null,
      embedType: meta.embedType || null,
      txHash: r.tx_hash || null,
      failureReason: r.failure_reason || null,
      createdAt: r.created_at,
      completedAt: r.completed_at || null,
    };
  }

  listOnRampOrders(userId, limit = 50) {
    return this.db.all('SELECT * FROM onramp_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, Math.min(100, limit)).map((r) => this.publicOnRampOrder(r));
  }

  getOnRampOrderForUser(userId, orderId) {
    const r = this.db.get('SELECT * FROM onramp_orders WHERE id = ? AND user_id = ?', orderId, userId);
    if (!r) throw notFound('NOT_FOUND', 'On-ramp order not found.');
    return this.publicOnRampOrder(r);
  }

  listOffRampOrders(userId, limit = 50) {
    return this.db.all('SELECT * FROM offramp_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, Math.min(100, limit)).map((r) => this.publicOffRampOrder(r));
  }

  expireStaleOnRamps() {
    const now = nowIso();
    return this.db.run("UPDATE onramp_orders SET status = 'expired', updated_at = ? WHERE status IN ('created','pending') AND expires_at < ?", now, now).changes;
  }
}
