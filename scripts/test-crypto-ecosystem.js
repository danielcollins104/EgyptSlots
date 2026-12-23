// Automated end-to-end & security test suite for Embedded Crypto Wallets, On-Ramp,
// 2-Tap Auto-Top-Up Checkout, 1-Click Embedded Redemptions, Licensed Off-Ramp,
// Crypto Ledger Integrity, Turnkey/Privy/Coinbase/MoonPay Adapters & Cloudflare DO compatibility.
// Run: node scripts/test-crypto-ecosystem.js
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createFinance } from '../server/finance/index.js';
import { createFinanceWithDb } from '../server/finance/core.js';
import { DurableObjectDb } from '../server/finance/doDb.js';
import { FinanceApiRouter } from '../server/finance/router.js';
import { ApiRouter } from '../server/apiRouter.js';
import {
  signOnRampSandboxWebhook,
  signMoonPayWebhook,
  signCoinbaseRampWebhook,
  signMoonPayUrl,
} from '../server/finance/onOffRamp.js';
import { isValidEvmAddress } from '../server/finance/keccak.js';

process.env.DC_SERVER_NO_LISTEN = '1';
const { buildCsp } = await import('../server/server.js');

let passed = 0;
let failed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const PW = 'correct horse battery';
let seq = 0;
const fresh = (config = {}, extra = {}) =>
  createFinance({ dbFile: ':memory:', config: { game: { minSpinIntervalMs: 0 }, ...config }, ...extra });

const mkUser = (f, over = {}) => {
  const email = `cw${++seq}_${crypto.randomBytes(3).toString('hex')}@example.com`;
  const r = f.accounts.register({ email, password: PW, name: 'Player', dob: '1990-01-01', state: 'TX', ...over });
  return { ...r, id: r.user.id, email };
};
const user = (f, id) => f.accounts.getUser(id);
const mkStaff = (f, role = 'FINANCE') => {
  const email = `staff${++seq}@example.com`;
  f.accounts.createStaff({ email, password: 'staff-password-14plus', name: role, role });
  const l = f.accounts.login({ email, password: 'staff-password-14plus' }, '127.0.0.1');
  f.accounts.stepUp(l.token, 'staff-password-14plus');
  return { ...l, user: user(f, l.user.id) };
};

// In-memory mock of Cloudflare DurableObject ctx.storage.sql
function createMockDoStorage() {
  const { DatabaseSync } = await_sqlite;
  const raw = new DatabaseSync(':memory:');
  return {
    transactionSync(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; }
      catch (e) { try { raw.exec('ROLLBACK'); } catch {} throw e; }
    },
    sql: {
      exec(sql, ...params) {
        if (params.length === 0 && !/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) {
          raw.exec(sql);
          return { toArray: () => [], rowsWritten: 0 };
        }
        const stmt = raw.prepare(sql);
        if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) {
          const rows = stmt.all(...params);
          return { toArray: () => rows, rowsWritten: 0 };
        }
        const res = stmt.run(...params);
        return { toArray: () => [], rowsWritten: res.changes || 0 };
      },
    },
  };
}
const await_sqlite = await import('node:sqlite');

test('1. Auto-provisioning creates idempotent embedded wallet with zero private keys stored or leaked', async () => {
  const f = fresh();
  const u = mkUser(f);
  const w1 = await f.embeddedWallet.ensureWallet(user(f, u.id));
  const w2 = await f.embeddedWallet.ensureWallet(user(f, u.id));
  assert.equal(w1.id, w2.id);
  assert.ok(isValidEvmAddress(w1.evm_address), 'valid EIP-55 EVM address');
  assert.ok(w1.sol_address.length >= 32, 'valid Solana address');
  assert.ok(w1.btc_address.startsWith('bc1q'), 'valid native segwit BTC address');
  assert.equal(w1.preferred_asset, 'usdc_base', 'USDC Base preselected by default');

  const summary = await f.embeddedWallet.getSummary(user(f, u.id));
  assert.equal(summary.provisioned, true);
  assert.equal(summary.totalUsd, 0);
  const serialized = JSON.stringify({ w1, summary });
  assert.ok(!/private_key|privateKey|mnemonic|seedPhrase/i.test(serialized), 'zero private key fields');
});

test('2. Turnkey Nitro Enclave adapter signs P-256 X-Stamp and provisions sub-organization wallet', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pemPriv = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pubHex = publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        activity: {
          id: 'act_tk_1',
          result: {
            createSubOrganizationResultV7: {
              subOrganizationId: 'suborg_123',
              wallet: {
                walletId: 'tk_wal_99',
                addresses: [
                  '0x6258e488F97617cc103838746955CB81a1d3E3af',
                  'Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f',
                  'bc1qwhnp4ylpv2h2q5x0rr9zm3zpwfcw3rtdmz4q4q',
                ],
              },
            },
          },
        },
      }),
    };
  };
  const f = fresh(
    {
      embeddedWallet: {
        provider: 'turnkey',
        turnkey: { organizationId: 'org_root', apiPublicKey: pubHex, apiPrivateKey: pemPriv },
      },
    },
    { fetchImpl: mockFetch }
  );
  const u = mkUser(f);
  const w = await f.embeddedWallet.ensureWallet(user(f, u.id));
  assert.equal(w.provider, 'turnkey');
  assert.equal(w.provider_sub_org_id, 'suborg_123');
  assert.equal(w.provider_wallet_id, 'tk_wal_99');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/public/v1/submit/create_sub_organization'));
  assert.ok(calls[0].headers['X-Stamp'], 'Turnkey P-256 X-Stamp header sent');
  const decodedStamp = JSON.parse(Buffer.from(calls[0].headers['X-Stamp'], 'base64url').toString('utf8'));
  assert.equal(decodedStamp.scheme, 'SIGNATURE_SCHEME_TK_API_P256');
  assert.ok(decodedStamp.signature.length > 64);

  // Also verify Turnkey dashboard raw 64-char hex P-256 private key format produces a verifiable ECDSA signature
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const rawHexPriv = ecdh.getPrivateKey('hex').padStart(64, '0');
  const rawCompressedPub = ecdh.getPublicKey('hex', 'compressed');
  const rawUncompressedPub = ecdh.getPublicKey();
  const verifyPubKey = crypto.createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: rawUncompressedPub.subarray(1, 33).toString('base64url'),
      y: rawUncompressedPub.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  let rawCaptured = null;
  const fRaw = fresh(
    {
      embeddedWallet: {
        provider: 'turnkey',
        turnkey: { organizationId: 'org_root', apiPublicKey: rawCompressedPub, apiPrivateKey: rawHexPriv },
      },
    },
    {
      fetchImpl: async (url, init) => {
        rawCaptured = { headers: init.headers, body: init.body };
        return mockFetch(url, init);
      },
    }
  );
  const uRaw = mkUser(fRaw);
  await fRaw.embeddedWallet.ensureWallet(user(fRaw, uRaw.id));
  const rawStamp = JSON.parse(Buffer.from(rawCaptured.headers['X-Stamp'], 'base64url').toString('utf8'));
  const verifier = crypto.createVerify('SHA256');
  verifier.update(rawCaptured.body, 'utf8');
  verifier.end();
  assert.equal(verifier.verify(verifyPubKey, Buffer.from(rawStamp.signature, 'hex')), true, 'raw 64-char hex Turnkey key signs valid P-256 X-Stamp');
});

test('3. Privy Server Wallets REST v1 adapter provisions EVM + Solana wallets with Basic Auth', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });
    if (body.chain_type === 'ethereum') {
      return { ok: true, status: 200, json: async () => ({ id: 'pv_evm_1', address: '0x6258e488F97617cc103838746955CB81a1d3E3af' }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'pv_sol_1', address: 'Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f' }) };
  };
  const f = fresh(
    { embeddedWallet: { provider: 'privy', privy: { appId: 'app_test', appSecret: 'sec_test' } } },
    { fetchImpl: mockFetch }
  );
  const u = mkUser(f);
  const w = await f.embeddedWallet.ensureWallet(user(f, u.id));
  assert.equal(w.provider, 'privy');
  assert.equal(w.provider_wallet_id, 'pv_evm_1');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers['privy-app-id'], 'app_test');
  assert.ok(calls[0].headers.Authorization.startsWith('Basic '));
});

test('4. Sandbox wallet & sandbox on/off-ramp are strictly disabled in NODE_ENV=production', async () => {
  const f = createFinance({
    dbFile: ':memory:',
    env: {
      NODE_ENV: 'production',
      DC_LEDGER_SECRET: 'a'.repeat(64),
      DC_WALLET_PROVIDER: 'sandbox',
      DC_ONRAMP_PROVIDERS: 'sandbox',
      DC_OFFRAMP_PROVIDERS: 'sandbox',
    },
  });
  assert.equal(f.embeddedWallet.enabled, false, 'sandbox wallet blocked in prod');
  assert.equal(f.onOffRamp.getOptions().onRampEnabled, false, 'sandbox on-ramp blocked in prod');
  assert.equal(f.onOffRamp.getOptions().offRampEnabled, false, 'sandbox off-ramp blocked in prod');
});

test('5. Coinbase Onramp session token + signed webhook credits ONLY crypto wallet (never GC or SC)', async () => {
  const cbSecret = 'cb_wh_secret_test';
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ token: 'cb_session_tok_xyz' }) };
  };
  const f = fresh(
    {
      onOffRamp: {
        enabledProviders: ['coinbase'],
        coinbase: { apiKeyName: 'organizations/1/apiKeys/2', apiPrivateKey: 'cb_priv', webhookSecret: cbSecret, redirectUrl: 'https://oopsiwon.com/' },
      },
    },
    { fetchImpl: mockFetch }
  );
  const u = mkUser(f);
  const balBefore = f.accounts.balance(u.id);
  const { order } = await f.onOffRamp.createOnRampOrder(
    user(f, u.id),
    { asset: 'usdc_base', fiatUsdCents: 2500, provider: 'coinbase', paymentMethod: 'apple_pay', targetPackageId: 'pkg_silver', idempotencyKey: 'cb-onr-12345' },
    { ip: '198.51.100.10' }
  );
  assert.ok(order.sessionUrl.startsWith('https://pay.coinbase.com/buy/select-asset?'));
  assert.ok(order.sessionUrl.includes('sessionToken=cb_session_tok_xyz'));
  assert.ok(order.sessionUrl.includes('defaultAsset=USDC'));
  assert.equal(order.feeUsd, 0, '0% Coinbase fee on USDC Base');

  // Forged signature rejected
  const payload = JSON.stringify({ eventId: 'evt_cb_1', partnerUserRef: order.id, transactionId: 'tx_cb_1', status: 'ONRAMP_TRANSACTION_STATUS_SUCCESS', fiatUsdCents: 2500, txHash: '0xabc123' });
  await assert.rejects(
    () => f.onOffRamp.handleOnRampWebhook('coinbase', payload, { 'x-coinbase-signature': 't=100,v1=deadbeef' }),
    (e) => e.code === 'INVALID_SIGNATURE'
  );

  // Valid signed webhook credits crypto wallet exactly once
  const sig = signCoinbaseRampWebhook(cbSecret, payload);
  const w1 = await f.onOffRamp.handleOnRampWebhook('coinbase', payload, { 'x-coinbase-signature': sig });
  assert.equal(w1.outcome, 'credited');
  const w2 = await f.onOffRamp.handleOnRampWebhook('coinbase', payload, { 'x-coinbase-signature': sig });
  assert.equal(w2.duplicate, true, 'duplicate webhook ignored');

  const wal = await f.embeddedWallet.getSummary(user(f, u.id));
  assert.equal(wal.totalUsd, 25);
  assert.equal(f.accounts.balance(u.id).gc, balBefore.gc, 'on-ramp NEVER credits GC');
  assert.equal(f.accounts.balance(u.id).sc, balBefore.sc, 'on-ramp NEVER mints SC');
});

test('6. MoonPay HMAC-SHA256 signed widget URL + Moonpay-Signature-V2 verification + amount mismatch review', async () => {
  const mpWebhookSecret = 'wk_test_secret_moonpay';
  const mockFetch = async () => ({ ok: true, status: 200, json: async () => ({ status: 'completed' }) });
  const f = fresh(
    {
      onOffRamp: {
        enabledProviders: ['moonpay'],
        moonpay: { environment: 'sandbox', publishableKey: 'pk_test_mp', secretKey: 'sk_test_mp', webhookSecret: mpWebhookSecret },
      },
    },
    { fetchImpl: mockFetch }
  );
  const u = mkUser(f);
  const { order } = await f.onOffRamp.createOnRampOrder(
    user(f, u.id),
    { asset: 'sol', fiatUsdCents: 3000, provider: 'moonpay', paymentMethod: 'debit_card', idempotencyKey: 'mp-onr-12345' },
    { ip: '203.0.113.42' }
  );
  assert.ok(order.sessionUrl.startsWith('https://buy-sandbox.moonpay.com?'));
  assert.ok(order.sessionUrl.includes('&signature='), 'MoonPay URL HMAC-SHA256 signed');
  assert.ok(order.sessionUrl.includes('allowedIpAddress='), 'MoonPay URL includes HMAC-SHA256 allowedIpAddress for public IP');
  assert.ok(order.sessionUrl.indexOf('allowedIpAddress=') < order.sessionUrl.indexOf('&signature='), 'allowedIpAddress precedes signature');
  assert.ok(order.sessionUrl.includes('paymentMethod=credit_debit_card'), 'MoonPay URL passes mapped paymentMethod');
  assert.ok(order.sessionUrl.includes('lockAmount=true'), 'MoonPay URL locks order amount');
  assert.ok(order.sessionUrl.includes('email='), 'MoonPay URL pre-fills player email');
  assert.equal(order.embedType, 'moonpay_iframe');
  assert.ok(signMoonPayUrl('https://buy.moonpay.com?apiKey=test', 'sec').includes('&signature='));

  // Hardened overlay signer: signs valid MoonPay SDK URL and rejects tampered origin / apiKey / walletAddress
  const unsignedOverlayUrl = order.sessionUrl.replace(/&signature=[^&]+$/, '');
  const overlaySig = f.onOffRamp.signMoonPayOverlayUrl(user(f, u.id), { url: unsignedOverlayUrl, orderId: order.id });
  assert.ok(overlaySig.signature && overlaySig.signature.length > 20, 'Overlay signer returns base64 HMAC-SHA256 signature');
  assert.equal(
    encodeURIComponent(overlaySig.signature),
    new URL(order.sessionUrl).searchParams.get('signature') ? encodeURIComponent(new URL(order.sessionUrl).searchParams.get('signature')) : '',
    'Overlay signer matches signMoonPayUrl signature byte-for-byte'
  );
  assert.throws(
    () => f.onOffRamp.signMoonPayOverlayUrl(user(f, u.id), { url: order.sessionUrl, orderId: order.id }),
    /ALREADY_SIGNED|already contain a signature/i
  );
  assert.throws(
    () => f.onOffRamp.signMoonPayOverlayUrl(user(f, u.id), { url: 'https://evil.example.com?apiKey=pk_test_mp', orderId: order.id }),
    /not an allowed MoonPay host/i
  );
  assert.throws(
    () => f.onOffRamp.signMoonPayOverlayUrl(user(f, u.id), { url: unsignedOverlayUrl.replace(/walletAddress=[^&]+/, 'walletAddress=0xdeadbeef'), orderId: order.id }),
    /walletAddress does not match/i
  );
  assert.throws(
    () => f.onOffRamp.signMoonPayOverlayUrl(user(f, u.id), { url: 'https://buy-sandbox.moonpay.com?apiKey=pk_test_other' }),
    /apiKey does not match/i
  );

  // Amount mismatch webhook -> parked in review, never credited
  const mismatchRaw = JSON.stringify({ id: 'evt_mp_bad', data: { id: 'mp_tx_bad', externalTransactionId: order.id, status: 'completed', baseCurrencyAmount: 10.0 } });
  const res = await f.onOffRamp.handleOnRampWebhook('moonpay', mismatchRaw, { 'moonpay-signature-v2': signMoonPayWebhook(mpWebhookSecret, mismatchRaw) });
  assert.equal(res.outcome, 'amount_mismatch');
  assert.equal((await f.embeddedWallet.getSummary(user(f, u.id))).totalUsd, 0);

  // Real MoonPay webhook with decimal quoteCurrencyAmount (no cryptoAmountAtomic) settles exact atomic units
  const { order: order2 } = await f.onOffRamp.createOnRampOrder(
    user(f, u.id),
    { asset: 'usdc_base', fiatUsdCents: 2500, provider: 'moonpay', paymentMethod: 'apple_pay', idempotencyKey: 'mp-onr-67890' }
  );
  assert.ok(order2.sessionUrl.includes('paymentMethod=apple_pay'), 'MoonPay URL passes apple_pay');
  const okRaw = JSON.stringify({
    id: 'evt_mp_ok',
    data: { id: 'mp_tx_ok', externalTransactionId: order2.id, status: 'completed', baseCurrencyAmount: 25.0, quoteCurrencyAmount: 25.0, cryptoTransactionId: '0xmpbase1' },
  });
  const okRes = await f.onOffRamp.handleOnRampWebhook('moonpay', okRaw, { 'moonpay-signature-v2': signMoonPayWebhook(mpWebhookSecret, okRaw) });
  assert.equal(okRes.outcome, 'credited');
  const wal = await f.embeddedWallet.getSummary(user(f, u.id));
  assert.equal(wal.totalUsd, 25);
  assert.equal(wal.balances.find((b) => b.id === 'usdc_base').amountAtomic, '25000000');

  // Direct API sync via GET /v1/transactions/ext/:id settles completed order once and is idempotent
  let extOrderId = null;
  const fSync = fresh(
    {
      onOffRamp: {
        enabledProviders: ['moonpay'],
        moonpay: { environment: 'sandbox', publishableKey: 'pk_test_mp', secretKey: 'sk_test_mp', webhookSecret: mpWebhookSecret },
      },
    },
    {
      fetchImpl: async (url) => {
        if (url.includes('/v1/transactions/ext/')) {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: 'mp_ext_tx_1', externalTransactionId: extOrderId, status: 'completed', baseCurrencyAmount: 20, quoteCurrencyAmount: 16.5, cryptoTransactionId: '0xext1' }],
          };
        }
        return { ok: true, status: 200, json: async () => ({ status: 'completed' }) };
      },
    }
  );
  const uSync = mkUser(fSync);
  const { order: orderSync } = await fSync.onOffRamp.createOnRampOrder(
    user(fSync, uSync.id),
    { asset: 'usdc_base', fiatUsdCents: 2000, provider: 'moonpay', paymentMethod: 'debit_card', idempotencyKey: 'mp-sync-12345' }
  );
  extOrderId = orderSync.id;
  const s1 = await fSync.onOffRamp.syncOnRampOrder(user(fSync, uSync.id), orderSync.id);
  assert.equal(s1.order.status, 'completed');
  assert.equal(s1.alreadyCompleted, false);
  const s2 = await fSync.onOffRamp.syncOnRampOrder(user(fSync, uSync.id), orderSync.id);
  assert.equal(s2.alreadyCompleted, true);
  const walSync = await fSync.embeddedWallet.getSummary(user(fSync, uSync.id));
  assert.equal(walSync.balances.find((b) => b.id === 'usdc_base').amountAtomic, '16500000');
});

test('7. Frictionless 2-Tap Checkout: insufficient coin triggers auto-top-up quote, then funded 1-click purchase credits GC + SC atomically', async () => {
  const f = fresh();
  const u = mkUser(f);
  const initGc = f.accounts.balance(u.id).gc;

  // Step 1: Quote Silver ($19.99) with $0 USDC -> needsTopUp = true
  const q1 = await f.cryptoCheckout.quotePackage(user(f, u.id), { packageId: 'pkg_silver', asset: 'usdc_base' });
  assert.equal(q1.hasSufficientBalance, false);
  assert.equal(q1.needsTopUp, true);
  assert.equal(q1.shortfallUsd, 19.99);
  assert.equal(q1.recommendedTopUpUsd, 20);

  // Attempting checkout before funding returns 402 with structured top-up quote and mutates nothing
  await assert.rejects(
    () => f.cryptoCheckout.purchaseWithWallet(user(f, u.id), { packageId: 'pkg_silver', asset: 'usdc_base', idempotencyKey: 'chk-short-1' }),
    (e) => e.status === 402 && e.code === 'INSUFFICIENT_CRYPTO_BALANCE' && e.details?.needsTopUp === true
  );
  assert.equal(f.accounts.balance(u.id).gc, initGc);

  // Step 2: Auto-opened Buy More USDC ($20.00) settles via signed sandbox webhook
  const { order } = await f.onOffRamp.createOnRampOrder(user(f, u.id), {
    asset: 'usdc_base', fiatUsdCents: 2000, provider: 'sandbox', paymentMethod: 'apple_pay', targetPackageId: 'pkg_silver', idempotencyKey: 'topup-12345',
  });
  const whRaw = JSON.stringify({ eventId: 'evt_sbx_1', orderId: order.id, status: 'completed', txHash: '0xtopup1' });
  await f.onOffRamp.handleOnRampWebhook('sandbox', whRaw, {
    'x-onramp-sandbox-signature': signOnRampSandboxWebhook(f.config.onOffRamp.sandboxWebhookSecret, whRaw),
  });

  // Step 3: Quote now reports sufficient balance!
  const q2 = await f.cryptoCheckout.quotePackage(user(f, u.id), { packageId: 'pkg_silver', asset: 'usdc_base' });
  assert.equal(q2.hasSufficientBalance, true);
  assert.equal(q2.needsTopUp, false);

  // Step 4: 1-Click Confirm Purchase -> atomic debit + GC/SC credit + idempotency replay protection
  const p1 = await f.cryptoCheckout.purchaseWithWallet(user(f, u.id), { packageId: 'pkg_silver', asset: 'usdc_base', idempotencyKey: 'chk-ok-12345' });
  assert.equal(p1.replayed, false);
  assert.equal(p1.intent.status, 'succeeded');
  assert.equal(p1.balance.gc, initGc + 60000);
  assert.equal(p1.balance.sc, 20);
  assert.equal(p1.wallet.totalUsd, 0.01, '$20.00 - $19.99 = $0.01 remaining USDC');

  // Replay with same key returns identical result without double-debiting
  const p2 = await f.cryptoCheckout.purchaseWithWallet(user(f, u.id), { packageId: 'pkg_silver', asset: 'usdc_base', idempotencyKey: 'chk-ok-12345' });
  assert.equal(p2.replayed, true);
  assert.equal(p2.balance.gc, initGc + 60000);

  // Reusing key with different package conflicts (409)
  await assert.rejects(
    () => f.cryptoCheckout.purchaseWithWallet(user(f, u.id), { packageId: 'pkg_starter', asset: 'usdc_base', idempotencyKey: 'chk-ok-12345' }),
    (e) => e.code === 'IDEMPOTENCY_MISMATCH'
  );

  // Full reconciliation (GC/SC ledger + embedded crypto ledger) passes
  assert.equal(f.admin.reconciliation().ok, true);
});

test('8. Crypto ledger immutability, wallet freeze control, and tamper detection', async () => {
  const f = fresh();
  const u = mkUser(f);
  const staff = mkStaff(f, 'FINANCE');
  const { order } = await f.onOffRamp.createOnRampOrder(user(f, u.id), {
    asset: 'usdc_base', fiatUsdCents: 1000, provider: 'sandbox', paymentMethod: 'apple_pay', idempotencyKey: 'frz-onr-12345',
  });
  const whRaw = JSON.stringify({ eventId: 'evt_frz_1', orderId: order.id, status: 'completed' });
  await f.onOffRamp.handleOnRampWebhook('sandbox', whRaw, {
    'x-onramp-sandbox-signature': signOnRampSandboxWebhook(f.config.onOffRamp.sandboxWebhookSecret, whRaw),
  });

  // Append-only triggers block UPDATE/DELETE on crypto_ledger and DELETE on crypto_webhook_events
  assert.throws(() => f.db.run("UPDATE crypto_ledger SET delta_atomic = '999999999'"), /append-only/);
  assert.throws(() => f.db.run('DELETE FROM crypto_ledger'), /append-only/);
  assert.throws(() => f.db.run('DELETE FROM crypto_webhook_events'), /append-only/);

  // Freeze wallet blocks checkout
  f.embeddedWallet.setWalletStatus(staff.user, u.id, 'frozen', 'Suspicious velocity review');
  await assert.rejects(
    () => f.cryptoCheckout.purchaseWithWallet(user(f, u.id), { packageId: 'pkg_starter', asset: 'usdc_base', idempotencyKey: 'frz-chk-12345' }),
    (e) => e.code === 'WALLET_FROZEN'
  );

  // Direct balance tamper detected by reconciliation
  f.db.run("UPDATE crypto_wallet_balances SET amount_atomic = '999999999' WHERE user_id = ?", u.id);
  const rec = f.admin.reconciliation();
  assert.equal(rec.ok, false);
  assert.equal(rec.cryptoWallets.ok, false);
});

test('9. 1-Click Embedded SC Redemption -> Staff Settle -> Licensed Bank Off-Ramp + Failure Refund', async () => {
  const f = fresh({ redemptions: { enabledMethods: ['embedded_wallet', 'crypto'] } });
  const u = mkUser(f);
  const staff = mkStaff(f, 'FINANCE');
  // Age account & verify KYC + grant 100 played-through SC
  f.db.run("UPDATE users SET created_at = ?, kyc_status = 'verified' WHERE id = ?", new Date(Date.now() - 10 * 86400e3).toISOString(), u.id);
  f.db.tx(() => {
    f.ledger.post({ userId: u.id, type: 'TEST_GRANT', currency: 'SC', amount: 10000, idempotencyKey: `sc:${crypto.randomUUID()}`, unplayedDelta: 0 });
  });

  // 1-Click Redeem 50 SC to embedded wallet (no address copy-paste)
  const { redemption } = await f.redemptions.requestToEmbeddedWallet(user(f, u.id), {
    amountSc: '50.00', asset: 'usdc_base', idempotencyKey: 'rd-ew-12345',
  });
  assert.equal(redemption.method, 'embedded_wallet');
  assert.equal(f.accounts.balance(u.id).scOnHold, 50);

  // Staff approves & settles directly to player's embedded wallet
  f.redemptions.approve(staff.user, redemption.id);
  const settled = f.redemptions.settleEmbeddedWallet(staff.user, redemption.id);
  assert.equal(settled.redemption.status, 'completed');
  assert.equal(f.accounts.balance(u.id).scOnHold, 0);
  assert.equal((await f.embeddedWallet.getSummary(user(f, u.id))).totalUsd, 50);

  // Player initiates Bank ACH Off-Ramp for $30 -> debits embedded wallet to $20
  const { order: off1 } = await f.onOffRamp.createOffRampOrder(user(f, u.id), {
    asset: 'usdc_base', fiatUsdCents: 3000, provider: 'sandbox', payoutMethod: 'bank_ach', idempotencyKey: 'off-12345',
  });
  assert.equal(off1.status, 'processing');
  assert.equal((await f.embeddedWallet.getSummary(user(f, u.id))).totalUsd, 20);

  // Signed webhook marks off-ramp failed -> atomically refunds $30 back to $50
  const failRaw = JSON.stringify({ eventId: 'evt_off_fail_1', orderId: off1.id, status: 'failed' });
  const failRes = await f.onOffRamp.handleOffRampWebhook('sandbox', failRaw, {
    'x-onramp-sandbox-signature': signOnRampSandboxWebhook(f.config.onOffRamp.sandboxWebhookSecret, failRaw),
  });
  assert.equal(failRes.outcome, 'refunded');
  assert.equal((await f.embeddedWallet.getSummary(user(f, u.id))).totalUsd, 50);

  // Re-try off-ramp & complete via signed webhook
  const { order: off2 } = await f.onOffRamp.createOffRampOrder(user(f, u.id), {
    asset: 'usdc_base', fiatUsdCents: 5000, provider: 'sandbox', payoutMethod: 'bank_ach', idempotencyKey: 'off-67890',
  });
  const okRaw = JSON.stringify({ eventId: 'evt_off_ok_1', orderId: off2.id, status: 'completed', txHash: '0xach999' });
  const okRes = await f.onOffRamp.handleOffRampWebhook('sandbox', okRaw, {
    'x-onramp-sandbox-signature': signOnRampSandboxWebhook(f.config.onOffRamp.sandboxWebhookSecret, okRaw),
  });
  assert.equal(okRes.outcome, 'completed');
  assert.equal((await f.embeddedWallet.getSummary(user(f, u.id))).totalUsd, 0);
  assert.equal(f.admin.reconciliation().ok, true);
});

test('10. Full HTTP FinanceApiRouter + Cloudflare DurableObjectDb + CSP + Admin Secret Hygiene', async () => {
  const storage = createMockDoStorage();
  const db = new DurableObjectDb(storage);
  const f = createFinanceWithDb({ db, env: { NODE_ENV: 'development' } });
  const router = new FinanceApiRouter({ finance: f });

  const call = (method, path, body, token, extraHeaders = {}) =>
    router.handleRequest(
      method,
      path,
      {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body),
      {},
      { ip: '127.0.0.1' }
    );

  // Register player
  const reg = await call('POST', '/api/auth/register', { email: 'do_player@example.com', password: PW, name: 'DO', dob: '1990-01-01', state: 'TX' });
  assert.equal(reg.status, 200);
  const tok = reg.body.token;

  // Legacy /api/wallet stays 404 (security invariant preserved!)
  assert.equal((await call('GET', '/api/wallet', undefined, tok)).status, 404);

  // Auto-provision via GET /api/crypto-wallet
  const walRes = await call('GET', '/api/crypto-wallet', undefined, tok);
  assert.equal(walRes.status, 200);
  assert.equal(walRes.body.wallet.provisioned, true);

  // Quote Starter ($4.99) -> needsTopUp
  const qRes = await call('POST', '/api/crypto-wallet/quote', { packageId: 'pkg_starter', asset: 'usdc_base' }, tok);
  assert.equal(qRes.status, 200);
  assert.equal(qRes.body.quote.needsTopUp, true);

  // Create on-ramp order & settle via signed webhook over HTTP
  const onr = await call('POST', '/api/onramp/orders', { asset: 'usdc_base', fiatUsdCents: 1000, paymentMethod: 'apple_pay', targetPackageId: 'pkg_starter' }, tok, { 'idempotency-key': 'do-onr-key-1' });
  assert.equal(onr.status, 200);
  const whBody = JSON.stringify({ eventId: 'do_evt_1', orderId: onr.body.order.id, status: 'completed' });
  const whRes = await call('POST', '/api/onramp/webhook/sandbox', whBody, null, {
    'x-onramp-sandbox-signature': signOnRampSandboxWebhook(f.config.onOffRamp.sandboxWebhookSecret, whBody),
  });
  assert.equal(whRes.status, 200);
  assert.equal(whRes.body.outcome, 'credited');

  // 1-Click checkout over HTTP
  const chk = await call('POST', '/api/crypto-wallet/checkout', { packageId: 'pkg_starter', asset: 'usdc_base' }, tok, { 'idempotency-key': 'do-chk-key-1' });
  assert.equal(chk.status, 200);
  assert.equal(chk.body.intent.status, 'succeeded');
  assert.equal(chk.body.balance.sc, 5);

  // Step-up required for wallet recovery & off-ramp (401 STEP_UP_REQUIRED)
  const noStep = await call('GET', '/api/crypto-wallet/recovery', undefined, tok);
  assert.equal(noStep.status, 401);
  assert.equal(noStep.body.error.code, 'STEP_UP_REQUIRED');
  await call('POST', '/api/auth/step-up', { password: PW }, tok);
  const recov = await call('GET', '/api/crypto-wallet/recovery', undefined, tok);
  assert.equal(recov.status, 200);
  assert.ok(!JSON.stringify(recov.body).includes('privateKey'));

  // CSP includes Coinbase & MoonPay ONLY when configured
  const cspOff = buildCsp(f.config);
  assert.ok(!cspOff.includes('pay.coinbase.com') && !cspOff.includes('moonpay.com'));
  const cspOn = buildCsp({
    ...f.config,
    onOffRamp: {
      enabledProviders: ['coinbase', 'moonpay'],
      coinbase: { apiKeyName: 'k' },
      moonpay: { environment: 'production', publishableKey: 'pk' },
    },
  });
  assert.ok(cspOn.includes('https://pay.coinbase.com') && cspOn.includes('https://buy.moonpay.com'));
  for (const banned of ['squarecdn.com', 'squareup.com', 'squareupsandbox.com', 'cash.app', 'stripe.com']) {
    assert.ok(!cspOn.includes(banned), `CSP must never emit banned processor origin ${banned}`);
  }
  assert.equal(f.payments.providers.has('square'), false);
  assert.equal(f.payments.providers.has('stripe'), false);

  // Reconciliation on DO passes 100%
  assert.equal(f.admin.reconciliation().ok, true);
});

for (const { name, fn } of tests) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✘ ${name}\n      ${e.stack?.split('\n').slice(0, 5).join('\n      ')}`);
  }
}
console.log(`\nCRYPTO ECOSYSTEM TESTS: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
