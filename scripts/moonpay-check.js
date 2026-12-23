// Read-only MoonPay production readiness diagnostic.
// Usage: npm run moonpay:check
// NEVER prints API keys or webhook secrets, and NEVER initiates real payments.
import { loadConfig } from '../server/finance/config.js';
import { signMoonPayUrl } from '../server/finance/onOffRamp.js';

const cfg = loadConfig(process.env);
const mp = cfg.onOffRamp.moonpay;
const buyEnabled = cfg.onOffRamp.enabledProviders.includes('moonpay');
const sellEnabled = cfg.onOffRamp.enabledOffRampProviders.includes('moonpay');
const configured = Boolean(mp.publishableKey && mp.secretKey && mp.webhookSecret);

console.log('=== MoonPay Readiness Check ===');
console.log(`Environment:           ${mp.environment}`);
console.log(`On-Ramp enabled:       ${buyEnabled} (configured: ${configured})`);
console.log(`Off-Ramp enabled:      ${sellEnabled} (configured: ${configured})`);
console.log(`Min On-Ramp USD:       $${(cfg.onOffRamp.minUsdCents / 100).toFixed(2)}`);
console.log(`Publishable Key set:   ${Boolean(mp.publishableKey)}`);
console.log(`Secret Key set:        ${Boolean(mp.secretKey)}`);
console.log(`Webhook Secret set:    ${Boolean(mp.webhookSecret)}`);
console.log(`Redirect URL:          ${mp.redirectUrl || '(unset)'}`);
console.log(`On-Ramp Webhook URL:   https://oopsiwon.com/api/onramp/webhook/moonpay`);
console.log(`Off-Ramp Webhook URL:  https://oopsiwon.com/api/offramp/webhook/moonpay`);

if (!configured) {
  console.log('\nMissing MoonPay credentials. Set MOONPAY_PUBLISHABLE_KEY, MOONPAY_SECRET_KEY, and MOONPAY_WEBHOOK_SECRET.');
  process.exit(0);
}

// Verify URL signing locally (zero secret output)
const buyBase = mp.environment === 'production' ? 'https://buy.moonpay.com' : 'https://buy-sandbox.moonpay.com';
const sample = signMoonPayUrl(`${buyBase}?apiKey=${encodeURIComponent(mp.publishableKey)}&currencyCode=usdc_base`, mp.secretKey);
console.log(`\nURL Signing Check:     ${sample.includes('&signature=') ? 'OK' : 'FAILED'}`);

// Read-only live currency quote check against MoonPay public API
const quoteCode = mp.environment === 'production' ? 'usdc_base' : 'usdc';
const quoteLabel = mp.environment === 'production' ? 'USDC on Base' : 'USDC (Sandbox)';
try {
  const res = await fetch(`https://api.moonpay.com/v3/currencies/${quoteCode}/buy_quote?apiKey=${encodeURIComponent(mp.publishableKey)}&baseCurrencyCode=usd&baseCurrencyAmount=25`);
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.quoteCurrencyAmount) {
    console.log(`GET /v3/buy_quote:     OK ($25 USD -> ${body.quoteCurrencyAmount} ${quoteLabel})`);
  } else {
    console.error(`GET /v3/buy_quote:     FAILED (HTTP ${res.status}: ${body?.message || 'check publishable key'})`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`GET /v3/buy_quote:     ERROR (${e.message})`);
  process.exitCode = 1;
}
