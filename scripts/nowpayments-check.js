// Read-only NOWPayments production readiness diagnostic.
// Usage: npm run nowpayments:check
// NEVER prints API keys, IPN secrets, or passwords, and NEVER initiates real payments or payouts.
import { loadConfig } from '../server/finance/config.js';
import { nowPaymentsProvider, createNowPaymentsPayouts } from '../server/finance/nowpayments.js';

const cfg = loadConfig(process.env);
const np = cfg.providers.nowpayments;
const depositProv = nowPaymentsProvider(cfg);
const payoutsClient = createNowPaymentsPayouts({ config: cfg });

console.log('=== NOWPayments Readiness Check ===');
console.log(`Environment:       ${np.environment}`);
console.log(`Deposits enabled:  ${cfg.providers.enabled.includes('nowpayments')} (configured: ${depositProv.configured})`);
console.log(`  API Key set:     ${Boolean(np.apiKey)}`);
console.log(`  IPN Secret set:  ${Boolean(np.ipnSecret)}`);
console.log(`  IPN URL set:     ${Boolean(np.ipnUrl)}`);
console.log(`  Pay currencies:  ${depositProv.methods.join(', ') || 'none'}`);
console.log(`Payouts enabled:   ${cfg.redemptions.enabledMethods.includes('nowpayments')} (armed: ${payoutsClient.enabled})`);
console.log(`  Auth creds set:  ${Boolean(np.email && np.password)}`);
console.log(`  Payout IPN set:  ${Boolean(np.payoutIpnUrl)}`);
console.log(`  Payout coins:    ${payoutsClient.currencies.join(', ') || 'none'}`);

if (!np.apiKey) {
  console.log('\nMissing NOWPAYMENTS_API_KEY — skipping live API connectivity checks.');
  process.exit(0);
}

try {
  const st = await depositProv.getApiStatus();
  console.log(`\nGET /v1/status:    ${st.ok ? 'OK' : `FAILED (HTTP ${st.status})`}`);
} catch (e) {
  console.error(`\nGET /v1/status error: ${e.message}`);
  process.exitCode = 1;
}

if (np.email && np.password) {
  try {
    const bal = await payoutsClient.getBalance();
    const keys = Object.keys(bal || {});
    console.log(`GET /v1/balance:   OK (${keys.length} currency entries returned)`);
  } catch (e) {
    console.error(`GET /v1/balance error: ${e.message}`);
    process.exitCode = 1;
  }
}
