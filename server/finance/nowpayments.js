import crypto from 'node:crypto';
import { isValidEvmAddress } from './keccak.js';
import { WebhookSignatureError } from './providers.js';

const ZERO_EVM = '0x0000000000000000000000000000000000000000';

/**
 * Supported NOWPayments crypto asset catalog (deposits & payouts).
 * Ticker codes follow NOWPayments' official currency identifiers.
 */
export const NOWPAYMENTS_ASSETS = {
  btc:       { ticker: 'btc',       label: 'Bitcoin (BTC)',           network: 'bitcoin',  networkLabel: 'Bitcoin',           uriScheme: 'bitcoin',  kind: 'btc',  icon: '/assets/crypto/btc.svg' },
  eth:       { ticker: 'eth',       label: 'Ethereum (ETH)',          network: 'ethereum', networkLabel: 'Ethereum',          uriScheme: 'ethereum', kind: 'evm',  icon: '/assets/crypto/eth.svg' },
  sol:       { ticker: 'sol',       label: 'Solana (SOL)',            network: 'solana',   networkLabel: 'Solana',            uriScheme: 'solana',   kind: 'sol',  icon: '/assets/crypto/sol.svg' },
  usdcbase:  { ticker: 'usdcbase',  label: 'USDC (Base)',             network: 'base',     networkLabel: 'Base',              uriScheme: null,       kind: 'evm',  icon: '/assets/crypto/usdcbase.svg' },
  usdterc20: { ticker: 'usdterc20', label: 'USDT (Ethereum ERC-20)',  network: 'ethereum', networkLabel: 'Ethereum ERC-20',   uriScheme: null,       kind: 'evm',  icon: '/assets/crypto/usdterc20.svg' },
  usdttrc20: { ticker: 'usdttrc20', label: 'USDT (Tron TRC-20)',      network: 'tron',     networkLabel: 'Tron TRC-20',       uriScheme: null,       kind: 'tron', icon: '/assets/crypto/usdttrc20.svg' },
  usdtmatic: { ticker: 'usdtmatic', label: 'USDT (Polygon)',          network: 'polygon',  networkLabel: 'Polygon PoS',       uriScheme: null,       kind: 'evm',  icon: '/assets/crypto/usdtmatic.svg' },
  usdtbsc:   { ticker: 'usdtbsc',   label: 'USDT (BNB Smart Chain)',  network: 'bsc',      networkLabel: 'BNB Smart Chain',   uriScheme: null,       kind: 'evm',  icon: '/assets/crypto/usdtbsc.svg' },
  usdcsol:   { ticker: 'usdcsol',   label: 'USDC (Solana)',           network: 'solana',   networkLabel: 'Solana',            uriScheme: null,       kind: 'sol',  icon: '/assets/crypto/usdcsol.svg' },
  usdtsol:   { ticker: 'usdtsol',   label: 'USDT (Solana)',           network: 'solana',   networkLabel: 'Solana',            uriScheme: null,       kind: 'sol',  icon: '/assets/crypto/usdtsol.svg' },
};

const BTC_RE = /^(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

export function getNowPaymentsAsset(ticker) {
  const key = String(ticker || '').trim().toLowerCase();
  return NOWPAYMENTS_ASSETS[key] || null;
}

/**
 * Validates a payout wallet address for a NOWPayments ticker.
 * Enforces EIP-55 checksums on EVM assets and blocks zero/treasury addresses.
 */
export function isValidNowPaymentsAddress(ticker, address, { treasuryAddress = null } = {}) {
  const asset = getNowPaymentsAsset(ticker);
  if (!asset) return false;
  const addr = String(address || '').trim();
  if (!addr) return false;
  if (treasuryAddress && addr.toLowerCase() === String(treasuryAddress).toLowerCase()) return false;
  if (asset.kind === 'evm') {
    return isValidEvmAddress(addr) && addr.toLowerCase() !== ZERO_EVM;
  }
  if (asset.kind === 'btc') return BTC_RE.test(addr);
  if (asset.kind === 'sol') return SOL_RE.test(addr);
  if (asset.kind === 'tron') return TRON_RE.test(addr);
  return false;
}

/** Canonical storage format: lowercase for EVM, exact case for base58/bech32 chains. */
export function normalizeNowPaymentsAddress(ticker, address) {
  const asset = getNowPaymentsAsset(ticker);
  const addr = String(address || '').trim();
  return asset?.kind === 'evm' ? addr.toLowerCase() : addr;
}

// ---- Official NOWPayments sorted-JSON HMAC-SHA512 IPN signing/verification ----

function sortObject(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sortObject);
  return Object.keys(value)
    .sort()
    .reduce((acc, k) => {
      acc[k] = sortObject(value[k]);
      return acc;
    }, {});
}

export function sortedJsonStringify(obj) {
  return JSON.stringify(sortObject(obj));
}

export function signNowPaymentsIpn(secret, payload) {
  const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
  return crypto.createHmac('sha512', String(secret)).update(sortedJsonStringify(parsed), 'utf8').digest('hex');
}

function safeEq(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Verifies a NOWPayments IPN webhook using official sorted-JSON HMAC-SHA512.
 * Throws WebhookSignatureError on missing secret, missing header, bad JSON, or mismatch.
 */
export function verifyNowPaymentsIpn(rawBody, signatureHeader, ipnSecret) {
  if (!ipnSecret) throw new WebhookSignatureError('NOWPayments IPN secret is not configured');
  const sig = String(signatureHeader || '').trim().toLowerCase();
  if (!sig || !/^[0-9a-f]{128}$/.test(sig)) throw new WebhookSignatureError('Missing or malformed x-nowpayments-sig header');
  let parsed;
  try {
    parsed = JSON.parse(String(rawBody || ''));
  } catch {
    throw new WebhookSignatureError('Malformed IPN JSON payload');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new WebhookSignatureError('IPN payload must be a JSON object');
  }
  const expected = crypto.createHmac('sha512', String(ipnSecret)).update(sortedJsonStringify(parsed), 'utf8').digest('hex');
  if (!safeEq(expected, sig)) {
    throw new WebhookSignatureError('NOWPayments IPN signature mismatch');
  }
  return parsed;
}

function resolveBaseUrl(c) {
  if (c.baseUrl) return String(c.baseUrl).replace(/\/+$/, '');
  return c.environment === 'sandbox' ? 'https://api-sandbox.nowpayments.io/v1' : 'https://api.nowpayments.io/v1';
}

// ============================================================================
// 1. NOWPAYMENTS DEPOSITS ADAPTER (PaymentService provider)
// ============================================================================

export function nowPaymentsProvider(config, fetchImpl = globalThis.fetch) {
  const c = config.providers.nowpayments || {};
  const base = resolveBaseUrl(c);
  const methods = (c.payCurrencies || []).map((t) => String(t).trim().toLowerCase()).filter((t) => Boolean(NOWPAYMENTS_ASSETS[t]));

  const apiHeaders = () => ({
    'x-api-key': c.apiKey,
    'Content-Type': 'application/json',
  });

  return {
    id: 'nowpayments',
    label: 'Cryptocurrency (NOWPayments)',
    methods,
    methodMeta: Object.fromEntries(
      methods.map((t) => {
        const a = NOWPAYMENTS_ASSETS[t];
        return [t, { label: a.label, network: a.network, networkLabel: a.networkLabel, uriScheme: a.uriScheme, icon: a.icon }];
      })
    ),
    configured: Boolean(c.apiKey && c.ipnSecret && c.ipnUrl && methods.length > 0),

    /** Async session creation: creates a unique NOWPayments payment request for OUR server-stored USD amount. */
    async createSessionAsync({ intent, method }) {
      const ticker = String(method || '').toLowerCase();
      const asset = getNowPaymentsAsset(ticker);
      if (!asset) throw new Error(`Unsupported NOWPayments currency: ${ticker}`);
      const priceUsd = Number((intent.amount_usd_cents / 100).toFixed(2));
      const res = await fetchImpl(`${base}/payment`, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          price_amount: priceUsd,
          price_currency: 'usd',
          pay_currency: ticker,
          order_id: intent.id,
          order_description: `Gold Coin package ${intent.package_id} (${Number(intent.gc).toLocaleString('en-US')} Gold Coins for social play)`,
          ipn_callback_url: c.ipnUrl,
          is_fixed_rate: false,
          is_fee_paid_by_user: false,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.payment_id || !body?.pay_address) {
        const rawMsg = String(body?.message || '');
        const isMin = /min(imal|imum)|less than|too small/i.test(rawMsg);
        const err = new Error(
          isMin
            ? `This package is below the network minimum for ${asset.label}. Please choose USDC (Base), SOL, USDT (TRC-20), or a larger package.`
            : rawMsg || `NOWPayments payment creation failed (HTTP ${res.status})`
        );
        err.code = isMin ? 'BELOW_CRYPTO_MIN' : 'PROVIDER_ERROR';
        err.details = body;
        throw err;
      }
      const expiresAt = body.expiration_estimate_date || body.valid_until || intent.expires_at;
      return {
        providerRef: String(body.payment_id),
        expiresAt,
        clientAction: {
          type: 'nowpayments',
          paymentId: String(body.payment_id),
          payAddress: String(body.pay_address),
          payAmount: String(body.pay_amount),
          payCurrency: String(body.pay_currency || ticker).toLowerCase(),
          payCurrencyLabel: asset.label,
          networkLabel: asset.networkLabel,
          uriScheme: asset.uriScheme,
          icon: asset.icon,
          priceAmount: priceUsd,
          priceCurrency: 'USD',
          status: String(body.payment_status || 'waiting'),
          expiresAt,
          validUntil: body.valid_until || expiresAt,
          warning: `Send ONLY ${asset.label} on ${asset.networkLabel}. Sending the wrong asset, wrong network, or less than the exact amount may cause delays or loss of funds.`,
        },
      };
    },

    /** Verifies signed IPN callback from NOWPayments and normalizes it for PaymentService. */
    parseWebhook({ rawBody, headers }) {
      const sig = headers['x-nowpayments-sig'] || '';
      const b = verifyNowPaymentsIpn(rawBody, sig, c.ipnSecret);
      const paymentId = b.payment_id != null ? String(b.payment_id) : null;
      const status = String(b.payment_status || '').toLowerCase();
      const eventId = `np:${paymentId || 'unknown'}:${status || 'unknown'}`;
      const priceCurrency = String(b.price_currency || 'usd').toUpperCase();
      const amountUsdCents = b.price_amount != null ? Math.round(Number(b.price_amount) * 100) : null;
      const baseEvent = {
        eventId,
        providerRef: paymentId,
        intentId: b.order_id ? String(b.order_id) : null,
        amountUsdCents,
        currency: priceCurrency,
        payCurrency: b.pay_currency ? String(b.pay_currency).toLowerCase() : null,
        payAmount: b.pay_amount != null ? Number(b.pay_amount) : null,
        actuallyPaid: b.actually_paid != null ? Number(b.actually_paid) : null,
        rawStatus: status,
      };
      if (status === 'finished') return { ...baseEvent, type: 'payment.succeeded' };
      if (status === 'partially_paid') return { ...baseEvent, type: 'payment.underpaid' };
      if (status === 'failed' || status === 'expired') return { ...baseEvent, type: 'payment.failed' };
      if (status === 'refunded') return { ...baseEvent, type: 'payment.refunded' };
      // waiting, confirming, confirmed, sending -> wait until merchant settlement ('finished')
      return { ...baseEvent, type: 'ignored' };
    },

    /**
     * Independent confirmation: re-fetches payment directly from NOWPayments API before crediting.
     * Guards against forged/replayed IPNs, underpayments, wrong currency, and mismatched order_id.
     */
    async verifyPayment(event) {
      if (event.type !== 'payment.succeeded') return { ok: true };
      if (!event.providerRef) return { ok: false, reason: 'missing_payment_id' };
      const res = await fetchImpl(`${base}/payment/${encodeURIComponent(event.providerRef)}`, {
        method: 'GET',
        headers: { 'x-api-key': c.apiKey },
      });
      const p = await res.json().catch(() => ({}));
      const status = String(p?.payment_status || '').toLowerCase();
      const currencyOk = String(p?.price_currency || '').toLowerCase() === 'usd';
      const payAmount = Number(p?.pay_amount || 0);
      const actuallyPaid = Number(p?.actually_paid || 0);
      const underpaid = payAmount > 0 && actuallyPaid < payAmount * 0.999;
      const overpaid = payAmount > 0 && actuallyPaid > payAmount * 1.005;
      if (!res.ok || status !== 'finished' || !currencyOk || underpaid) {
        return {
          ok: false,
          underpaid,
          reason: !res.ok ? `http_${res.status}` : underpaid ? 'underpaid' : !currencyOk ? 'wrong_currency' : `status_${status}`,
          amountUsdCents: p?.price_amount != null ? Math.round(Number(p.price_amount) * 100) : null,
          intentId: p?.order_id ? String(p.order_id) : null,
          actuallyPaid,
          payAmount,
        };
      }
      return {
        ok: true,
        overpaid,
        amountUsdCents: Math.round(Number(p.price_amount) * 100),
        intentId: p.order_id ? String(p.order_id) : null,
        actuallyPaid,
        payAmount,
        payCurrency: p.pay_currency ? String(p.pay_currency).toLowerCase() : null,
      };
    },

    async getPaymentStatus(paymentId) {
      const res = await fetchImpl(`${base}/payment/${encodeURIComponent(paymentId)}`, {
        method: 'GET',
        headers: { 'x-api-key': c.apiKey },
      });
      const p = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(p?.message || `NOWPayments status query failed (HTTP ${res.status})`);
      return {
        paymentId: String(p.payment_id || paymentId),
        status: String(p.payment_status || 'unknown').toLowerCase(),
        priceAmount: p.price_amount != null ? Number(p.price_amount) : null,
        priceCurrency: p.price_currency ? String(p.price_currency).toUpperCase() : 'USD',
        payAmount: p.pay_amount != null ? Number(p.pay_amount) : null,
        actuallyPaid: p.actually_paid != null ? Number(p.actually_paid) : null,
        payCurrency: p.pay_currency ? String(p.pay_currency).toLowerCase() : null,
        orderId: p.order_id ? String(p.order_id) : null,
      };
    },

    async getApiStatus() {
      const res = await fetchImpl(`${base}/status`, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok && String(data?.message || '').toUpperCase() === 'OK', status: res.status, message: data?.message || null };
    },
  };
}

// ============================================================================
// 2. NOWPAYMENTS MASS PAYOUTS CLIENT (RedemptionService automated payouts)
// ============================================================================

export function createNowPaymentsPayouts({ config, fetchImpl = globalThis.fetch }) {
  const c = config.providers.nowpayments || {};
  const base = resolveBaseUrl(c);
  const currencies = (c.payoutCurrencies || [])
    .map((t) => String(t).trim().toLowerCase())
    .filter((t) => Boolean(NOWPAYMENTS_ASSETS[t]));

  let cachedJwt = null;
  let jwtExpiresAt = 0;

  async function getJwt(forceRefresh = false) {
    if (!forceRefresh && cachedJwt && Date.now() < jwtExpiresAt) return cachedJwt;
    if (!c.email || !c.password) {
      throw new Error('NOWPayments payouts require NOWPAYMENTS_EMAIL and NOWPAYMENTS_PASSWORD');
    }
    const res = await fetchImpl(`${base}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: c.email, password: c.password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.token) {
      throw new Error(body?.message || `NOWPayments auth failed (HTTP ${res.status})`);
    }
    cachedJwt = String(body.token);
    // NOWPayments JWT tokens expire in 5 minutes; cache conservatively for 4 minutes.
    jwtExpiresAt = Date.now() + 4 * 60 * 1000;
    return cachedJwt;
  }

  async function authedRequest(method, apiPath, payload = null, retried = false) {
    if (!c.apiKey) throw new Error('NOWPAYMENTS_API_KEY is not configured');
    const jwt = await getJwt(retried);
    const res = await fetchImpl(`${base}${apiPath}`, {
      method,
      headers: {
        'x-api-key': c.apiKey,
        Authorization: `Bearer ${jwt}`,
        'Content-Type': 'application/json',
      },
      body: payload !== null ? JSON.stringify(payload) : undefined,
    });
    if (res.status === 401 && !retried) {
      cachedJwt = null;
      jwtExpiresAt = 0;
      return authedRequest(method, apiPath, payload, true);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body?.message || `NOWPayments ${method} ${apiPath} failed (HTTP ${res.status})`);
      err.status = res.status;
      err.details = body;
      throw err;
    }
    return body;
  }

  return {
    enabled: Boolean(c.payoutsEnabled && c.apiKey && c.email && c.password && c.ipnSecret && currencies.length > 0),
    configured: Boolean(c.apiKey && c.email && c.password && c.ipnSecret),
    environment: c.environment || 'production',
    currencies,
    currencyOptions() {
      return currencies.map((t) => {
        const a = NOWPAYMENTS_ASSETS[t];
        return { currency: a.ticker, label: a.label, network: a.network, networkLabel: a.networkLabel, kind: a.kind };
      });
    },

    /** Queries NOWPayments merchant custody balance across currencies (GET /v1/balance). */
    async getBalance() {
      if (!c.apiKey) throw new Error('NOWPAYMENTS_API_KEY is not configured');
      const hdrs = { 'x-api-key': c.apiKey, 'Content-Type': 'application/json' };
      if (c.email && c.password) {
        const jwt = await getJwt(false);
        hdrs.Authorization = `Bearer ${jwt}`;
      }
      const res = await fetchImpl(`${base}/balance`, { method: 'GET', headers: hdrs });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || `NOWPayments balance query failed (HTTP ${res.status})`);
      return data;
    },

    /** Initiates a single-withdrawal NOWPayments payout batch using USD fiat_amount + unique_external_id. */
    async createPayout({ redemption }) {
      if (!this.enabled) throw new Error('NOWPayments automated payouts are not enabled');
      const ticker = String(redemption.token || '').toLowerCase();
      if (!currencies.includes(ticker)) throw new Error(`Unsupported NOWPayments payout currency: ${ticker}`);
      if (!isValidNowPaymentsAddress(ticker, redemption.destination_address, { treasuryAddress: config.crypto?.treasuryAddress })) {
        throw new Error('Invalid destination address for payout currency');
      }
      const fiatAmount = Number((redemption.amount_sc_cents / 100).toFixed(2));
      const withdrawal = {
        address: redemption.destination_address,
        currency: ticker,
        fiat_amount: fiatAmount,
        fiat_currency: 'usd',
        unique_external_id: redemption.id,
        ...(c.payoutIpnUrl ? { ipn_callback_url: c.payoutIpnUrl } : {}),
      };
      const data = await authedRequest('POST', '/payout', {
        ...(c.payoutIpnUrl ? { ipn_callback_url: c.payoutIpnUrl } : {}),
        withdrawals: [withdrawal],
      });
      const w = Array.isArray(data?.withdrawals) ? data.withdrawals[0] : (Array.isArray(data) ? data[0] : data);
      const withdrawalId = w?.id != null ? String(w.id) : null;
      const batchWithdrawalId = String(w?.batch_withdrawal_id || data?.id || withdrawalId || '');
      if (!withdrawalId) throw new Error('NOWPayments payout response missing withdrawal id');
      return {
        withdrawalId,
        batchWithdrawalId: batchWithdrawalId || withdrawalId,
        status: String(w?.status || w?.payout_status || 'CREATING').toUpperCase(),
        cryptoAmount: w?.amount != null ? String(w.amount) : null,
        currency: String(w?.currency || ticker).toLowerCase(),
        hash: w?.hash ? String(w.hash) : null,
        raw: data,
      };
    },

    /** Authorizes a pending NOWPayments payout batch with the operator's 2FA verification code. */
    async verifyPayout({ batchWithdrawalId, verificationCode }) {
      if (!this.enabled) throw new Error('NOWPayments automated payouts are not enabled');
      const code = String(verificationCode || '').trim();
      if (!/^[0-9]{6,8}$/.test(code)) throw new Error('A valid 6-digit 2FA verification code is required');
      const data = await authedRequest('POST', `/payout/${encodeURIComponent(batchWithdrawalId)}/verify`, {
        verification_code: code,
      });
      return { verified: true, raw: data };
    },

    /** Independently fetches the authoritative status of a NOWPayments payout by withdrawal id. */
    async getPayoutStatus(withdrawalId) {
      const data = await authedRequest('GET', `/payout/${encodeURIComponent(withdrawalId)}`, null);
      const w = Array.isArray(data?.withdrawals) ? data.withdrawals[0] : (Array.isArray(data) ? data[0] : data);
      return {
        withdrawalId: String(w?.id || withdrawalId),
        batchWithdrawalId: w?.batch_withdrawal_id ? String(w.batch_withdrawal_id) : null,
        uniqueExternalId: w?.unique_external_id ? String(w.unique_external_id) : null,
        status: String(w?.status || w?.payout_status || 'UNKNOWN').toUpperCase(),
        hash: w?.hash ? String(w.hash) : null,
        address: w?.address ? String(w.address) : null,
        currency: w?.currency ? String(w.currency).toLowerCase() : null,
        amount: w?.amount != null ? String(w.amount) : null,
        error: w?.error ? String(w.error) : null,
        raw: w,
      };
    },

    /** Verifies signed NOWPayments payout IPN webhook (x-nowpayments-sig, sorted-JSON HMAC-SHA512). */
    parsePayoutWebhook({ rawBody, headers }) {
      const sig = headers['x-nowpayments-sig'] || '';
      const b = verifyNowPaymentsIpn(rawBody, sig, c.ipnSecret);
      const withdrawalId = b.id != null ? String(b.id) : (b.withdrawal_id != null ? String(b.withdrawal_id) : null);
      const status = String(b.status || b.payout_status || '').toUpperCase();
      if (!withdrawalId || !status) throw new WebhookSignatureError('Malformed payout IPN payload');
      return {
        eventId: `np_payout:${withdrawalId}:${status}`,
        withdrawalId,
        batchWithdrawalId: b.batch_withdrawal_id ? String(b.batch_withdrawal_id) : null,
        redemptionId: b.unique_external_id ? String(b.unique_external_id) : null,
        status,
        hash: b.hash ? String(b.hash) : null,
        address: b.address ? String(b.address) : null,
        currency: b.currency ? String(b.currency).toLowerCase() : null,
        amount: b.amount != null ? String(b.amount) : null,
        error: b.error ? String(b.error) : null,
      };
    },
  };
}
