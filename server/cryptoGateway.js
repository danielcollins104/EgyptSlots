// ============================================================================
// LIVE CRYPTO GATEWAY — NOWPayments-compatible processor API client (ESM)
// ============================================================================
// Server-side only. NEVER import this file from client code — it reads secret
// keys from environment variables dynamically at call time:
//
//   NOWPAYMENTS_API_KEY / CRYPTO_GATEWAY_API_KEY
//   NOWPAYMENTS_IPN_SECRET / CRYPTO_GATEWAY_IPN_SECRET
//   NOWPAYMENTS_BASE_URL / CRYPTO_GATEWAY_BASE_URL (default https://api.nowpayments.io/v1)
//   NOWPAYMENTS_PAYOUTS_ENABLED / CRYPTO_GATEWAY_PAYOUTS_ENABLED
//   NOWPAYMENTS_EMAIL & NOWPAYMENTS_PASSWORD (for POST /v1/auth JWT payouts)
// ============================================================================
import crypto from 'node:crypto';
import {
  isValidNowPaymentsAddress,
  verifyNowPaymentsIpn,
  sortedJsonStringify,
} from './finance/nowpayments.js';

function readEnv() {
  const e = (typeof process !== 'undefined' && process.env) || {};
  const apiKey = e.NOWPAYMENTS_API_KEY || e.CRYPTO_GATEWAY_API_KEY || '';
  const ipnSecret = e.NOWPAYMENTS_IPN_SECRET || e.CRYPTO_GATEWAY_IPN_SECRET || '';
  const baseUrl = (e.NOWPAYMENTS_BASE_URL || e.CRYPTO_GATEWAY_BASE_URL ||
    (e.NOWPAYMENTS_ENVIRONMENT === 'sandbox' ? 'https://api-sandbox.nowpayments.io/v1' : 'https://api.nowpayments.io/v1')).replace(/\/+$/, '');
  const payoutsEnabled = String(e.NOWPAYMENTS_PAYOUTS_ENABLED || e.CRYPTO_GATEWAY_PAYOUTS_ENABLED || '').toLowerCase() === 'true';
  return { apiKey, ipnSecret, baseUrl, payoutsEnabled, email: e.NOWPAYMENTS_EMAIL || '', password: e.NOWPAYMENTS_PASSWORD || '' };
}

function env() {
  const c = readEnv();
  return {
    configured: Boolean(c.apiKey && c.ipnSecret),
    payoutsEnabled: Boolean(c.payoutsEnabled && c.apiKey && c.email && c.password),
  };
}

// Legacy ticker alias map -> NOWPayments canonical tickers
const LEGACY_TICKER_MAP = {
  BTC: 'btc',
  ETH: 'eth',
  USDT_ERC20: 'usdterc20',
  USDT_TRC20: 'usdttrc20',
  USDT_SOL: 'usdtsol',
  USDC_BASE: 'usdcbase',
  SOL: 'sol',
};

export function isValidCryptoAddress(currency, address) {
  const key = String(currency || '').trim().toUpperCase();
  const ticker = LEGACY_TICKER_MAP[key] || key.toLowerCase();
  return isValidNowPaymentsAddress(ticker, address);
}

export function verifyGatewayIpn(rawBody, signatureHeader) {
  const { ipnSecret } = readEnv();
  return verifyNowPaymentsIpn(rawBody, signatureHeader, ipnSecret);
}

async function gatewayRequest(apiPath, { method = 'GET', body = null, headers = {} } = {}) {
  const { apiKey, baseUrl } = readEnv();
  if (!apiKey) throw new Error('NOWPAYMENTS_API_KEY / CRYPTO_GATEWAY_API_KEY is not configured');
  const res = await fetch(`${baseUrl}${apiPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Gateway ${method} ${apiPath} failed: HTTP ${res.status} — ${data?.message || 'unknown error'}`);
  }
  return data;
}

async function getPayoutJwt() {
  const { email, password, baseUrl } = readEnv();
  if (!email || !password) throw new Error('NOWPAYMENTS_EMAIL and NOWPAYMENTS_PASSWORD are required for payouts');
  const res = await fetch(`${baseUrl}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.token) throw new Error(data?.message || `NOWPayments auth failed (HTTP ${res.status})`);
  return String(data.token);
}

export async function createDepositInvoice({ priceUsd, packageId, orderRef, payCurrency = 'usdterc20', userId, ipnUrl = '' }) {
  const ticker = LEGACY_TICKER_MAP[String(payCurrency).toUpperCase()] || String(payCurrency).toLowerCase();
  const data = await gatewayRequest('/payment', {
    method: 'POST',
    body: {
      price_amount: Number(priceUsd),
      price_currency: 'usd',
      pay_currency: ticker,
      order_id: String(orderRef),
      order_description: `Gold Coin package ${packageId} for social play — player ${userId}`,
      ipn_callback_url: ipnUrl,
    },
  });
  return {
    paymentId: String(data.payment_id),
    orderRef: String(orderRef),
    payAddress: data.pay_address,
    payAmount: data.pay_amount,
    payCurrency: data.pay_currency,
    status: data.payment_status,
    expiresAt: data.expiration_estimate_date || data.valid_until || null,
    raw: data,
  };
}

export async function getInvoiceStatus(paymentId) {
  const data = await gatewayRequest(`/payment/${encodeURIComponent(paymentId)}`);
  return { paymentId: String(data.payment_id), status: data.payment_status, actuallyPaid: data.actually_paid };
}

export async function createPayout({ address, currency, amountUsd, idempotencyKey, ipnUrl = '' }) {
  const jwt = await getPayoutJwt();
  const ticker = LEGACY_TICKER_MAP[String(currency).toUpperCase()] || String(currency).toLowerCase();
  const data = await gatewayRequest('/payout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: {
      ...(ipnUrl ? { ipn_callback_url: ipnUrl } : {}),
      withdrawals: [
        {
          address: String(address),
          currency: ticker,
          fiat_amount: Number(amountUsd),
          fiat_currency: 'usd',
          unique_external_id: String(idempotencyKey),
          ...(ipnUrl ? { ipn_callback_url: ipnUrl } : {}),
        },
      ],
    },
  });
  const w = Array.isArray(data?.withdrawals) ? data.withdrawals[0] : (Array.isArray(data) ? data[0] : data);
  return {
    withdrawalId: String(w.id || w.withdrawal_id),
    batchWithdrawalId: String(w.batch_withdrawal_id || data?.id || w.id || ''),
    status: String(w.status || 'CREATING').toUpperCase(),
    raw: data,
  };
}

export async function verifyPayout({ batchWithdrawalId, verificationCode }) {
  const jwt = await getPayoutJwt();
  return gatewayRequest(`/payout/${encodeURIComponent(batchWithdrawalId)}/verify`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: { verification_code: String(verificationCode).trim() },
  });
}

export { sortedJsonStringify };
export const cryptoGateway = { env, createDepositInvoice, getInvoiceStatus, createPayout, verifyPayout, verifyGatewayIpn };
