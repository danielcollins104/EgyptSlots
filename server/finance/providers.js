import crypto from 'node:crypto';

/**
 * Payment provider adapters.
 *
 * Contract:
 *   id, label, methods[]
 *   createSession({intent}) -> { providerRef|null, clientAction }
 *   parseWebhook({rawBody, headers}) -> normalized event (throws on bad signature)
 *   verifyPayment?(event) -> async independent confirmation straight from the provider API
 *
 * Normalized event: { eventId, type: 'payment.succeeded'|'payment.failed'|'payment.refunded'|'payment.disputed',
 *                     providerRef, intentId?, amountUsdCents?, currency }
 *
 * Nothing here ever credits a wallet: only PaymentService does, and only for verified events.
 */

export class WebhookSignatureError extends Error {}

const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Development/CI provider. Signed webhooks only; hard-disabled in production. */
export function sandboxProvider(config) {
  const secret = config.providers.sandboxWebhookSecret;
  return {
    id: 'sandbox',
    label: 'Sandbox (development only)',
    methods: ['sandbox'],
    createSession({ intent }) {
      return { providerRef: `sbx_${crypto.randomBytes(10).toString('hex')}`, clientAction: { type: 'sandbox', note: `Awaiting signed webhook for intent ${intent.id}` } };
    },
    parseWebhook({ rawBody, headers }) {
      const sig = String(headers['x-sandbox-signature'] || '');
      const t = /(?:^|,)t=(\d+)/.exec(sig)?.[1];
      const v1 = /(?:^|,)v1=([0-9a-f]+)/.exec(sig)?.[1];
      if (!secret || !t || !v1) throw new WebhookSignatureError('Missing or malformed signature');
      if (Math.abs(Date.now() / 1000 - Number(t)) > 300) throw new WebhookSignatureError('Signature timestamp outside tolerance');
      const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
      if (!safeEq(expected, v1)) throw new WebhookSignatureError('Signature mismatch');
      const b = JSON.parse(rawBody);
      return { eventId: String(b.id), type: b.type, providerRef: b.providerRef, amountUsdCents: b.amountUsdCents, currency: 'USD' };
    },
  };
}

/** Helper for tests / local tooling to produce a valid sandbox signature. */
export function signSandboxWebhook(secret, rawBody, t = Math.floor(Date.now() / 1000)) {
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

// Square and Stripe card/fiat adapters have been permanently removed and disabled
// because their seller agreements prohibit dual-currency sweepstakes casinos.
// Supported payment rails: Embedded Crypto Wallet (Coinbase/MoonPay On-Ramp + Turnkey/Privy MPC),
// NOWPayments (external crypto deposits), self-hosted receive-only EVM USDC/USDT, and dev-only Sandbox.
