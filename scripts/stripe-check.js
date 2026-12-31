// Read-only Stripe Embedded Checkout Form readiness diagnostic.
// Usage: npm run stripe:check
// NEVER prints API keys or webhook secrets, and NEVER initiates real charges.
import { loadConfig } from '../server/finance/config.js';
import { stripeProvider, signStripeWebhook, verifyStripeSignature } from '../server/finance/stripe.js';

const cfg = loadConfig(process.env);
const st = cfg.providers.stripe;
const enabled = cfg.providers.enabled.includes('stripe');
const prov = stripeProvider(cfg);

const hasSecret = /^(sk|rk)_(live|test)_/.test(st.secretKey || '');
const hasPub = /^pk_(live|test)_/.test(st.publishableKey || '');
const hasWhsec = /^whsec_/.test(st.webhookSecret || '');
const modeMatches = hasSecret && hasPub && /^(sk|rk)_live_/.test(st.secretKey || '') === st.publishableKey.startsWith('pk_live_');

console.log('=== Stripe Readiness Check ===');
console.log(`Enabled in providers:  ${enabled}`);
console.log(`Fully configured:      ${prov.configured} (mode: ${prov.mode})`);
console.log(`Store mode:            ${cfg.store.mode} (entertainmentOnly: ${cfg.store.entertainmentOnly})`);
console.log(`Secret Key valid:      ${hasSecret}`);
console.log(`Publishable Key valid: ${hasPub}`);
console.log(`Key mode match:        ${modeMatches}`);
console.log(`Webhook Secret valid:  ${hasWhsec}`);
console.log(`API Version:           ${st.apiVersion}`);
console.log(`Return Domain:         ${st.domain}`);
console.log(`Statement Suffix:      ${st.statementDescriptorSuffix}`);
console.log(`Checkout Endpoint:     POST /api/create-checkout-session`);
console.log(`Webhook Endpoint URL:  ${st.domain}/api/payments/webhook/stripe`);
console.log(`Required Events:       checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, charge.refunded, charge.dispute.created`);

if (!prov.configured) {
  console.log('\nStripe is NOT yet active (fails closed). To activate:');
  console.log('  1. Set VITE_STRIPE_PUBLISHABLE_KEY (pk_test_... or pk_live_...)');
  console.log('  2. Set STRIPE_SECRET_KEY (sk_test_... or sk_live_..., matching mode)');
  console.log('  3. Set STRIPE_WEBHOOK_SECRET (whsec_...)');
  console.log('  4. Set DOMAIN (e.g. http://localhost:3001 or https://oopsiwon.com)');
  console.log('  5. Ensure "stripe" is included in DC_PAYMENT_PROVIDERS');
  process.exit(0);
}

// Verify local HMAC-SHA256 webhook signature verification (zero secret output)
const sampleBody = '{"id":"evt_check","type":"checkout.session.completed"}';
const sampleSig = signStripeWebhook(st.webhookSecret, sampleBody);
verifyStripeSignature(sampleBody, sampleSig, st.webhookSecret);
console.log('\nWebhook HMAC Check:    OK');

// Read-only live credential check against Stripe Balance endpoint
try {
  const res = await fetch(`${st.apiBase}/v1/balance`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${st.secretKey}`,
      'Stripe-Version': st.apiVersion,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.object === 'balance') {
    console.log(`GET /v1/balance:       OK (livemode=${Boolean(body.livemode)})`);
  } else {
    console.error(`GET /v1/balance:       FAILED (HTTP ${res.status}: ${body?.error?.message || 'check STRIPE_SECRET_KEY'})`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`GET /v1/balance:       ERROR (${e.message})`);
  process.exitCode = 1;
}
