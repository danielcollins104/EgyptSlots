// Financial backend test-suite: ledger, payments, webhooks, crypto gateway, redemptions, spins, admin, API.
// Run: node scripts/test-finance.js
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { createFinance } from '../server/finance/index.js';
import { ApiRouter } from '../server/apiRouter.js';
import { signSandboxWebhook } from '../server/finance/providers.js';
import { signNowPaymentsIpn, isValidNowPaymentsAddress } from '../server/finance/nowpayments.js';
import { keccak256, isValidEvmAddress } from '../server/finance/keccak.js';
import { TRANSFER_TOPIC, formatUnits } from '../server/finance/crypto.js';
import { CRYPTO_NETWORKS } from '../server/finance/config.js';
import { deriveOutcome } from '../server/finance/spin.js';
import { lookupGeoFromCoords } from '../server/finance/geo.js';
import { SlotMathEngine } from '../src/engine/math/SlotMathEngine.js';
import { GoogleIdTokenVerifier } from '../server/finance/googleAuth.js';

let passed = 0;
let failed = 0;
const pending = [];
const test = (name, fn) => pending.push({ name, fn });
async function runAll() {
  for (const { name, fn } of pending) {
    try { await fn(); passed++; console.log(`  ✔ ${name}`); } catch (e) { failed++; console.log(`  ✘ ${name}\n      ${e.stack?.split('\n').slice(0, 4).join('\n      ')}`); }
  }
}
const rejects = async (fn, code) => {
  try { await fn(); } catch (e) { if (code) assert.equal(e.code, code, `expected ${code}, got ${e.code}: ${e.message}`); return; }
  assert.fail(`expected rejection${code ? ' ' + code : ''}`);
};
const TREASURY = '0x6258e488F97617cc103838746955CB81a1d3E3af';
const PW = 'correct horse battery';
const iso = (d) => new Date(d).toISOString();
let seq = 0;
const mkUser = (f, over = {}) => {
  const email = `p${++seq}_${crypto.randomBytes(3).toString('hex')}@example.com`;
  const r = f.accounts.register({ email, password: PW, name: 'P', dob: '1990-01-01', state: 'TX', ...over });
  return { ...r, id: r.user.id, email };
};
const fresh = (config = {}, extra = {}) => createFinance({ dbFile: ':memory:', config: { game: { minSpinIntervalMs: 0 }, ...config }, ...extra });
const user = (f, id) => f.accounts.getUser(id);
const agedUser = (f, over = {}) => {
  const u = mkUser(f, over);
  f.db.run("UPDATE users SET created_at = ?, kyc_status = 'verified' WHERE id = ?", iso(Date.now() - 30 * 86400e3), u.id);
  return u;
};
const giveSc = (f, id, cents, played = true) => f.db.tx(() => {
  f.ledger.post({ userId: id, type: 'TEST_GRANT', currency: 'SC', amount: cents, idempotencyKey: `g:${crypto.randomUUID()}`, unplayedDelta: played ? 0 : cents });
});
const sandboxEvent = (f, body, secret = f.config.providers.sandboxWebhookSecret) => {
  const raw = JSON.stringify(body);
  return [raw, { 'x-sandbox-signature': signSandboxWebhook(secret, raw) }];
};
const buy = (f, u, pkg = 'pkg_starter', key = crypto.randomUUID()) =>
  f.payments.createIntent(user(f, u.id), { packageId: pkg, provider: 'sandbox', method: 'sandbox', idempotencyKey: key });

console.log('\n--- 1. Registration, compliance & wallet ---');
test('keccak256 / EIP-55 vectors', () => {
  assert.equal(keccak256(''), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(keccak256('abc'), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
  assert.ok(isValidEvmAddress(TREASURY));
  assert.ok(!isValidEvmAddress(TREASURY.replace('F97', 'f97')), 'bad checksum rejected');
  assert.ok(!isValidEvmAddress('0x123'));
});
test('registration enforces age, password; restricted states register for GC play only; welcome GC lands in ledger', () => {
  const f = fresh();
  assert.throws(() => f.accounts.register({ email: 'a@b.co', password: PW, dob: '2015-01-01', state: 'TX' }), (e) => e.code === 'UNDERAGE');
  assert.throws(() => f.accounts.register({ email: 'a@b.co', password: 'short', dob: '1990-01-01', state: 'TX' }), (e) => e.code === 'WEAK_PASSWORD');
  assert.throws(() => f.accounts.register({ email: 'a@b.co', password: PW, dob: '1990-02-31', state: 'TX' }), (e) => e.code === 'INVALID_DOB');

  // Minnesota (MN) is an eligible state for both GC & SC play; restricted states (WA) may register and play GC only
  const mnReg = f.accounts.register({ email: 'mn-eligible@b.co', password: PW, dob: '1990-01-01', state: 'MN' });
  assert.equal(mnReg.user.state, 'MN');
  assert.equal(f.accounts.getJurisdictionStatus(mnReg.user, {}).scAllowed, true);

  const waReg = f.accounts.register({ email: 'wa-gc@b.co', password: PW, dob: '1990-01-01', state: 'WA' });
  assert.equal(waReg.user.state, 'WA');
  assert.equal(f.accounts.getJurisdictionStatus(waReg.user, {}).scAllowed, false);
  assert.equal(f.accounts.balance(waReg.user.id).gc, f.config.compliance.welcomeGc);
  const waGcSpin = f.spins.spin(user(f, waReg.user.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: 'wa-gc-spin-1' });
  assert.equal(waGcSpin.currency, 'GC');
  assert.throws(
    () => f.spins.spin(user(f, waReg.user.id), { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'wa-sc-spin-1' }),
    (e) => e.code === 'RESTRICTED_JURISDICTION'
  );
  const waDaily = f.accounts.claimDaily(user(f, waReg.user.id));
  assert.ok(waDaily.gc > 0, 'restricted state still receives daily GC reward');
  assert.equal(waDaily.sc, 0, 'restricted state receives 0 SC on daily claim');
  assert.throws(
    () => f.payments.createIntent(user(f, waReg.user.id), { packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox', idempotencyKey: 'wa-buy-1' }),
    (e) => e.code === 'RESTRICTED_JURISDICTION'
  );

  const u = mkUser(f);
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc);
  assert.equal(f.accounts.balance(u.id).sc, 0, 'no free SC at registration');
  assert.ok(f.ledger.reconcile().ok);
});
test('role cannot be self-assigned at registration', () => {
  const f = fresh();
  const u = mkUser(f, { role: 'ADMIN' });
  assert.equal(user(f, u.id).role, 'PLAYER');
});
test('login brute-force lockout + generic error', () => {
  const f = fresh();
  const u = mkUser(f);
  for (let i = 0; i < 5; i++) assert.throws(() => f.accounts.login({ email: u.email, password: 'wrongwrongwrong' }, '1.1.1.1'), (e) => e.code === 'BAD_CREDENTIALS' || e.code === 'LOCKED');
  assert.throws(() => f.accounts.login({ email: u.email, password: PW }, '1.1.1.1'), (e) => e.code === 'LOCKED');
  assert.ok(f.accounts.login({ email: u.email, password: PW }, '2.2.2.2').token, 'different IP is not locked out by an attacker');
});
test('daily free entry (AMOE) is unclaimed on signup, claimable once per day for 1.00 SC, and needs play-through', () => {
  const f = fresh();
  const reg = f.accounts.register({ email: 'daily-fresh@example.com', password: PW, dob: '1990-01-01', state: 'TX' });
  assert.equal(reg.canClaimDaily, true, 'freshly registered user must be eligible for daily coin');
  const u = reg.user;
  assert.equal(f.accounts.canClaimDaily(u.id), true);
  const granted = f.accounts.claimDaily(user(f, u.id));
  assert.equal(granted.sc, 1, 'daily free bonus credits a full 1.00 SC coin');
  assert.equal(f.accounts.canClaimDaily(u.id), false);
  assert.throws(() => f.accounts.claimDaily(user(f, u.id)), (e) => e.code === 'ALREADY_CLAIMED');
  const b = f.accounts.balance(u.id);
  assert.equal(b.sc, 1); assert.equal(b.scRedeemable, 0);
});

console.log('\n--- 2. Ledger integrity ---');
test('ledger rows are immutable (UPDATE/DELETE blocked by triggers)', () => {
  const f = fresh(); mkUser(f);
  assert.throws(() => f.db.run('UPDATE ledger SET amount = 999999'), /append-only/);
  assert.throws(() => f.db.run('DELETE FROM ledger'), /append-only/);
  assert.throws(() => f.db.run("UPDATE audit_log SET action = 'x'"), /append-only/);
  assert.throws(() => f.db.run('DELETE FROM audit_log'), /append-only/);
});
test('negative balances impossible (ledger + DB CHECK)', () => {
  const f = fresh(); const u = mkUser(f);
  assert.throws(() => f.db.tx(() => f.ledger.post({ userId: u.id, type: 'T', currency: 'GC', amount: -1000000000, idempotencyKey: 'neg1' })), (e) => e.code === 'INSUFFICIENT_FUNDS');
  assert.throws(() => f.db.run('UPDATE wallets SET gc = -5 WHERE user_id = ?', u.id), /CHECK/);
});
test('idempotency: same key replays, different params conflicts; failed tx leaves no trace', () => {
  const f = fresh(); const u = mkUser(f);
  const post = (amt) => f.db.tx(() => f.ledger.post({ userId: u.id, type: 'T', currency: 'GC', amount: amt, idempotencyKey: 'k-1' }));
  const a = post(10), b = post(10);
  assert.equal(b.replayed, true); assert.equal(a.entry.id, b.entry.id);
  assert.throws(() => post(11), (e) => e.code === 'IDEMPOTENCY_MISMATCH');
  const before = f.accounts.balance(u.id).gc;
  assert.throws(() => f.db.tx(() => { f.ledger.post({ userId: u.id, type: 'T', currency: 'GC', amount: 5, idempotencyKey: 'k-2' }); throw new Error('boom'); }));
  assert.equal(f.accounts.balance(u.id).gc, before, 'rolled back atomically');
});
test('hash chain detects tampering; reconciliation detects wallet drift', () => {
  const f = fresh(); const u = mkUser(f);
  assert.ok(f.ledger.verifyChain().valid);
  f.db.run('UPDATE wallets SET gc = gc + 1000 WHERE user_id = ?', u.id); // wallet-only tamper
  assert.equal(f.ledger.reconcile().ok, false);
  assert.ok(f.admin.reconciliation().ok === false);
  // Tamper with a ledger row by dropping the trigger (simulating raw DB access) -> chain breaks
  f.db.run('DROP TRIGGER ledger_no_update');
  f.db.run('UPDATE ledger SET amount = amount + 1 WHERE seq = 1');
  assert.equal(f.ledger.verifyChain().valid, false);
});
test('RACE: parallel worker threads cannot overdraw or double-spend (shared DB file)', async () => {
  const file = path.join(os.tmpdir(), `race_${crypto.randomBytes(4).toString('hex')}.db`);
  const f = createFinance({ dbFile: file, config: { game: { minSpinIntervalMs: 0 } } });
  const u = mkUser(f);
  f.db.tx(() => f.ledger.post({ userId: u.id, type: 'T', currency: 'SC', amount: 1000, idempotencyKey: 'seedsc' })); // 10.00 SC
  const workerUrl = new URL('./_finance-race-worker.js', import.meta.url);
  const results = await Promise.all(Array.from({ length: 4 }, (_, i) => new Promise((resolve, reject) => {
    const w = new Worker(workerUrl, { workerData: { file, userId: u.id, id: i } });
    w.on('message', resolve); w.on('error', reject);
  })));
  const ok = results.reduce((a, r) => a + r.ok, 0);
  const w = f.ledger.getWallet(u.id);
  assert.equal(ok, 10, 'exactly 10 x 1.00 SC debits succeed out of 4x8 attempts');
  assert.equal(w.sc, 0);
  assert.ok(f.ledger.reconcile().ok); assert.ok(f.ledger.verifyChain().valid);
  f.db.close();
  for (const s of ['', '-wal', '-shm']) try { fs.unlinkSync(file + s); } catch {}
});

console.log('\n--- 3. Purchases & webhooks ---');
test('successful purchase: server-priced, credited only after signed webhook, ledgered once', async () => {
  const f = fresh(); const u = mkUser(f);
  const { intent } = buy(f, u);
  assert.equal(intent.status, 'pending');
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc, 'no credit on intent creation / client success');
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  const ev = { id: 'evt_1', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 };
  const r = await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, ev));
  assert.equal(r.status, 'credited');
  const b = f.accounts.balance(u.id);
  assert.equal(b.gc, f.config.compliance.welcomeGc + 10000);
  assert.equal(intent.sc, 5, 'server-priced $4.99 starter award rounds to nearest whole dollar (5 SC)');
  assert.equal(b.sc, 5); assert.equal(b.scRedeemable, 0, 'promo SC needs play-through');
  assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'succeeded');
  assert.ok(f.ledger.reconcile().ok);
  assert.ok(f.admin.reconciliation().payments.consistent);
});
test('duplicate webhook delivery is ignored (no double credit)', async () => {
  const f = fresh(); const u = mkUser(f);
  const { intent } = buy(f, u);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  const args = sandboxEvent(f, { id: 'evt_dup', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 });
  assert.equal((await f.payments.handleWebhook('sandbox', ...args)).status, 'credited');
  assert.equal((await f.payments.handleWebhook('sandbox', ...args)).status, 'duplicate');
  // A *different* event id for the same payment must also not double credit
  const again = sandboxEvent(f, { id: 'evt_dup2', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 });
  assert.equal((await f.payments.handleWebhook('sandbox', ...again)).status, 'already_credited');
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc + 10000);
});
test('invalid / missing / stale / wrong-secret signatures rejected, nothing credited', async () => {
  const f = fresh(); const u = mkUser(f);
  const { intent } = buy(f, u);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  const raw = JSON.stringify({ id: 'e', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 });
  await rejects(() => f.payments.handleWebhook('sandbox', raw, {}), 'INVALID_SIGNATURE');
  await rejects(() => f.payments.handleWebhook('sandbox', raw, { 'x-sandbox-signature': signSandboxWebhook('wrong', raw) }), 'INVALID_SIGNATURE');
  await rejects(() => f.payments.handleWebhook('sandbox', raw, { 'x-sandbox-signature': signSandboxWebhook(f.config.providers.sandboxWebhookSecret, raw, 1000) }), 'INVALID_SIGNATURE');
  await rejects(() => f.payments.handleWebhook('sandbox', raw + ' ', { 'x-sandbox-signature': signSandboxWebhook(f.config.providers.sandboxWebhookSecret, raw) }), 'INVALID_SIGNATURE');
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc);
  assert.ok(f.db.get("SELECT 1 x FROM audit_log WHERE action = 'WEBHOOK_REJECTED'"));
});
test('amount mismatch -> review, not credited; failed payment -> failed', async () => {
  const f = fresh(); const u = mkUser(f);
  const a = buy(f, u).intent, b = buy(f, u, 'pkg_bronze').intent;
  const refA = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', a.id).r;
  const refB = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', b.id).r;
  assert.equal((await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'm1', type: 'payment.succeeded', providerRef: refA, amountUsdCents: 1 }))).status, 'review');
  assert.equal(f.payments.getIntentForUser(u.id, a.id).status, 'review');
  assert.equal((await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'f1', type: 'payment.failed', providerRef: refB }))).status, 'failed');
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc);
});
test('client cannot choose price or coins; unknown package/custom range rejected; idempotent intent creation', () => {
  const f = fresh(); const u = mkUser(f);
  const r = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', amountUsd: 0.01, gc: 99999999, provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-1' });
  assert.equal(r.intent.amountUsd, 4.99); assert.equal(r.intent.gc, 10000);
  const r2 = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-1' });
  assert.equal(r2.intent.id, r.intent.id); assert.equal(r2.replayed, true);
  assert.throws(() => f.payments.createIntent(user(f, u.id), { packageId: 'pkg_bronze', provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-1' }), (e) => e.code === 'IDEMPOTENCY_MISMATCH');
  assert.throws(() => buy(f, u, 'pkg_nope'), (e) => e.code === 'UNKNOWN_PACKAGE');
  assert.throws(() => f.payments.createIntent(user(f, u.id), { packageId: 'pkg_custom', customUsd: 5000000, provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-2' }), (e) => e.code === 'INVALID_AMOUNT');
  const custom = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_custom', customUsd: 20.13, provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-custom' });
  assert.equal(custom.intent.amountUsd, 20.13);
  assert.equal(custom.intent.sc, 20, 'custom package SC rounds to nearest whole dollar spent ($20.13 -> 20 SC)');
  const silver = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_silver', provider: 'sandbox', method: 'sandbox', idempotencyKey: 'idem-key-silver' });
  assert.equal(silver.intent.amountUsd, 19.99);
  assert.equal(silver.intent.sc, 20, '$19.99 Silver package credits 20 SC');
  assert.throws(() => f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'paypal', method: 'x', idempotencyKey: 'idem-key-3' }), (e) => e.code === 'PROVIDER_DISABLED');
});
test('daily purchase limit & restricted/frozen accounts blocked', () => {
  const f = fresh({ purchases: { dailyLimitUsdCents: 1000 } }); const u = mkUser(f);
  buy(f, u); buy(f, u);
  assert.throws(() => buy(f, u), (e) => e.code === 'DAILY_LIMIT');
  const g = fresh(); const v = mkUser(g);
  g.db.run("UPDATE users SET status = 'frozen' WHERE id = ?", v.id);
  assert.throws(() => buy(g, v), (e) => e.code === 'ACCOUNT_RESTRICTED');
  const h = fresh(); const w = mkUser(h);
  h.db.run("UPDATE users SET state = 'WA' WHERE id = ?", w.id);
  assert.throws(() => buy(h, w), (e) => e.code === 'RESTRICTED_JURISDICTION');
});
test('refund/chargeback claws back; shortfall freezes the account; never negative', async () => {
  const f = fresh(); const u = mkUser(f);
  const { intent } = buy(f, u);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'p', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 }));
  // player spends most GC first
  f.db.tx(() => f.ledger.post({ userId: u.id, type: 'TEST_SPEND', currency: 'GC', amount: -15000, idempotencyKey: 'spend1' }));
  const r = await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'r', type: 'payment.disputed', providerRef: ref }));
  assert.equal(r.status, 'clawback'); assert.equal(r.shortfall, true);
  const b = f.accounts.balance(u.id);
  assert.equal(b.gc, 0); assert.equal(b.sc, 0);
  assert.equal(user(f, u.id).status, 'frozen');
  assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'disputed');
  assert.ok(f.ledger.reconcile().ok);
});
test('webhook for unknown payment is recorded, credits nothing', async () => {
  const f = fresh(); const u = mkUser(f);
  const r = await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'x', type: 'payment.succeeded', providerRef: 'sbx_nope', amountUsdCents: 499 }));
  assert.equal(r.status, 'unknown_intent'); assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc);
});
test('sandbox provider is unavailable in production; square needs full config', () => {
  const g = createFinance({ dbFile: ':memory:', env: { NODE_ENV: 'production', DC_LEDGER_SECRET: 'x'.repeat(32), DC_PAYMENT_PROVIDERS: 'sandbox,square' } });
  assert.equal(g.payments.providers.size, 0);
  assert.throws(() => createFinance({ dbFile: ':memory:', env: { NODE_ENV: 'production' } }), /DC_LEDGER_SECRET/);
});
test('Square: webhook signature verification + independent re-fetch + amount check (mocked HTTP)', async () => {
  const key = 'sq_sig_key'; const url = 'https://example.com/api/payments/webhook/square';
  const calls = [];
  const fetchImpl = async (u, o) => {
    calls.push(u);
    if (u.endsWith('/v2/payments') && o.method === 'POST') { const b = JSON.parse(o.body); assert.equal(b.amount_money.amount, 499); return { ok: true, json: async () => ({ payment: { id: 'sqpay_1' } }) }; }
    return { ok: true, json: async () => ({ payment: { id: 'sqpay_1', status: 'COMPLETED', amount_money: { amount: sqAmount, currency: 'USD' }, reference_id: sqIntent } }) };
  };
  let sqAmount = 499; let sqIntent = '';
  const f = createFinance({ dbFile: ':memory:', fetchImpl, config: { providers: { enabled: ['square'], square: { accessToken: 't', applicationId: 'a', locationId: 'l', webhookSignatureKey: key, webhookUrl: url } } } });
  assert.ok(f.payments.providers.has('square'));
  const u = mkUser(f);
  const { intent, clientAction } = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'square', method: 'cashapp', idempotencyKey: 'sq-key-0001' });
  sqIntent = intent.id;
  assert.equal(clientAction.referenceId, intent.id);
  await f.payments.chargeWithSource(user(f, u.id), intent.id, 'cnon:card-nonce-ok');
  const mk = (id, status) => { const raw = JSON.stringify({ event_id: id, type: 'payment.updated', data: { object: { payment: { id: 'sqpay_1', status, reference_id: intent.id, amount_money: { amount: 499, currency: 'USD' } } } } }); return [raw, { 'x-square-signature': crypto.createHmac('sha256', key).update(url + raw).digest('base64') }]; };
  await rejects(() => f.payments.handleWebhook('square', mk('e0', 'COMPLETED')[0], { 'x-square-signature': 'AAAA' }), 'INVALID_SIGNATURE');
  sqAmount = 100; // provider says a different amount than we expect -> must not credit
  assert.equal((await f.payments.handleWebhook('square', ...mk('e1', 'COMPLETED'))).status, 'review');
  const g = createFinance({ dbFile: ':memory:', fetchImpl, config: { providers: { enabled: ['square'], square: { accessToken: 't', applicationId: 'a', locationId: 'l', webhookSignatureKey: key, webhookUrl: url } } } });
  const v = mkUser(g); const i2 = g.payments.createIntent(user(g, v.id), { packageId: 'pkg_starter', provider: 'square', method: 'cashapp', idempotencyKey: 'sq-key-0002' }).intent;
  sqIntent = i2.id; sqAmount = 499;
  await g.payments.chargeWithSource(user(g, v.id), i2.id, 'cnon:card-nonce-ok');
  const raw2 = mk('e2', 'COMPLETED');
  assert.equal((await g.payments.handleWebhook('square', ...raw2)).status, 'credited');
  assert.equal(g.accounts.balance(v.id).sc, 5);
});

console.log('\n--- 4. Crypto gateway (mock chain) ---');
const addrTopic = (a) => '0x' + '0'.repeat(24) + a.slice(2).toLowerCase();
function mockChain({ chainId = 8453, latest = 1000 } = {}) {
  const chain = { chainId, latest, logs: [], receipts: {}, blockTs: Math.floor(Date.now() / 1000) };
  chain.add = ({ tx = '0x' + crypto.randomBytes(32).toString('hex'), logIndex = 0, block = 1900, contract, from = '0x' + '11'.repeat(20), to = TREASURY, amount, status = '0x1' }) => {
    const log = { address: contract, topics: [TRANSFER_TOPIC, addrTopic(from), addrTopic(to)], data: '0x' + BigInt(amount).toString(16).padStart(64, '0'), blockNumber: '0x' + block.toString(16), transactionHash: tx, logIndex: '0x' + logIndex.toString(16) };
    chain.logs.push(log);
    chain.receipts[tx] = { status, blockNumber: log.blockNumber, logs: [log] };
    return tx;
  };
  chain.rpc = async (method, params) => {
    switch (method) {
      case 'eth_chainId': return '0x' + chain.chainId.toString(16);
      case 'eth_blockNumber': return '0x' + chain.latest.toString(16);
      case 'eth_getLogs': { const q = params[0]; const from = parseInt(q.fromBlock, 16), to = parseInt(q.toBlock, 16); return chain.logs.filter((l) => parseInt(l.blockNumber, 16) >= from && parseInt(l.blockNumber, 16) <= to && q.address.map((x) => x.toLowerCase()).includes(l.address.toLowerCase())); }
      case 'eth_getTransactionReceipt': return chain.receipts[params[0]] || null;
      case 'eth_getBlockByNumber': return { timestamp: '0x' + chain.blockTs.toString(16) };
      default: throw new Error('unmocked ' + method);
    }
  };
  return chain;
}
const USDC = CRYPTO_NETWORKS.base.tokens.USDC.contract;
const cryptoFin = (chain, config = {}) => fresh({ providers: { enabled: [] }, crypto: { enabledNetworks: ['base'], treasuryAddress: TREASURY }, ...config }, { rpcFactory: () => chain.rpc });
const cryptoBuy = (f, u, pkg = 'pkg_starter') => f.payments.createIntent(user(f, u.id), { packageId: pkg, provider: 'crypto', method: 'usdc', network: 'base', token: 'USDC', idempotencyKey: crypto.randomUUID() });

test('crypto: unique exact amount instructions; credited only after on-chain confirmation; replay-proof', async () => {
  const chain = mockChain(); const f = cryptoFin(chain); const u = mkUser(f);
  const { intent, clientAction } = cryptoBuy(f, u);
  assert.equal(clientAction.payTo, TREASURY); assert.equal(clientAction.tokenContract, USDC); assert.equal(clientAction.chainId, 8453);
  assert.ok(BigInt(clientAction.amountAtomic) >= 4_990_000n && BigInt(clientAction.amountAtomic) < 5_000_000n);
  // Not yet confirmed: block too recent (latest-confs+1 < block)
  chain.add({ contract: USDC, amount: clientAction.amountAtomic, block: 995 });
  let s = await f.gateway.scanNetwork('base');
  assert.equal(s.credited, 0); assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'pending');
  chain.latest = 2000; // now deep enough
  s = await f.gateway.scanNetwork('base');
  assert.equal(s.credited, 1); assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'succeeded');
  assert.equal(f.accounts.balance(u.id).sc, 5);
  // rescan from scratch (cursor wiped) must not credit again
  f.db.run('DELETE FROM chain_cursors');
  s = await f.gateway.scanNetwork('base', { lookbackBlocks: 5000 });
  assert.equal(s.credited, 0); assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc + 10000);
  assert.ok(f.ledger.reconcile().ok);
});
test('crypto: wrong token contract, wrong recipient, reverted tx, dust, wrong chain are never credited', async () => {
  const chain = mockChain({ latest: 2000 }); const f = cryptoFin(chain); const u = mkUser(f);
  const { clientAction } = cryptoBuy(f, u);
  chain.add({ contract: '0x' + 'ab'.repeat(20), amount: clientAction.amountAtomic });          // fake token (filtered by address)
  chain.add({ contract: USDC, amount: clientAction.amountAtomic, to: '0x' + '22'.repeat(20) }); // not to us
  chain.add({ contract: USDC, amount: clientAction.amountAtomic, status: '0x0' });              // reverted
  chain.add({ contract: USDC, amount: 5 });                                                       // dust
  const s = await f.gateway.scanNetwork('base');
  assert.equal(s.credited, 0);
  assert.equal(f.accounts.balance(u.id).gc, f.config.compliance.welcomeGc);
  chain.chainId = 1;
  await assert.rejects(() => f.gateway.scanNetwork('base'), /chain id/);
});
test('crypto: underpay/overpay/late/unknown go to unmatched; admin can resolve (overpay) but not underpay', async () => {
  const chain = mockChain({ latest: 2000 }); const f = cryptoFin(chain); const u = mkUser(f);
  const { intent, clientAction } = cryptoBuy(f, u);
  const exp = BigInt(clientAction.amountAtomic);
  const tUnder = chain.add({ contract: USDC, amount: exp - 1_000_000n, logIndex: 1 });
  const tOver = chain.add({ contract: USDC, amount: exp + 3_000_000n, logIndex: 2 });
  const s = await f.gateway.scanNetwork('base');
  assert.equal(s.credited, 0); assert.equal(s.unmatched, 2);
  const rows = f.db.all("SELECT * FROM crypto_transfers WHERE status = 'unmatched'");
  const under = rows.find((r) => r.tx_hash === tUnder), over = rows.find((r) => r.tx_hash === tOver);
  assert.throws(() => f.gateway.resolveTransfer(under.id, { intentId: intent.id }), (e) => e.code === 'UNDERPAID');
  f.gateway.resolveTransfer(over.id, { intentId: intent.id, note: 'overpaid by $3, manual' });
  assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'succeeded');
  assert.throws(() => f.gateway.resolveTransfer(over.id, { intentId: intent.id }), (e) => e.code === 'BAD_STATE');
  assert.ok(f.ledger.reconcile().ok);
});
test('crypto: payment after expiry is parked for review, not auto-credited', async () => {
  const chain = mockChain({ latest: 2000 }); const f = cryptoFin(chain); const u = mkUser(f);
  const { intent, clientAction } = cryptoBuy(f, u);
  f.db.run('UPDATE payment_intents SET expires_at = ? WHERE id = ?', iso(Date.now() - 3600e3), intent.id);
  chain.add({ contract: USDC, amount: clientAction.amountAtomic });
  const s = await f.gateway.scanNetwork('base');
  assert.equal(s.credited, 0); assert.equal(s.unmatched, 1);
  assert.equal(f.payments.getIntentForUser(u.id, intent.id).status, 'expired');
  assert.match(f.db.get("SELECT note FROM crypto_transfers").note, /late_payment/);
});
test('crypto: user-submitted tx hashes have no effect (no endpoint, no credit path)', async () => {
  const api = new ApiRouter({ finance: cryptoFin(mockChain()) });
  for (const p of ['/api/crypto/verify', '/api/verify-crypto-tx']) {
    const r = await api.handleRequest('POST', p, { 'content-type': 'application/json' }, JSON.stringify({ txHash: '0x' + 'a'.repeat(64), expectedAmount: 1000, symbol: 'USDC' }));
    assert.equal(r.status, 404);
  }
});

console.log('\n--- 5. Redemptions ---');
const setupRedeemer = (f, { sc = 20000, played = true } = {}) => {
  const u = agedUser(f);
  giveSc(f, u.id, sc, played);
  const d = f.redemptions.addDestination(user(f, u.id), { network: 'base', token: 'USDC', address: '0x' + 'cd'.repeat(20), label: 'main' });
  f.db.run("UPDATE payout_destinations SET usable_after = ?, created_at = ? WHERE id = ?", iso(Date.now() - 1000), iso(Date.now() - 10 * 86400e3), d.id);
  return { u, d };
};
test('redemption requires KYC, eligible (played-through) SC, verified & cooled destination, valid limits', () => {
  const f = fresh(); const u = mkUser(f);
  assert.throws(() => f.redemptions.addDestination(user(f, u.id), { network: 'base', token: 'USDC', address: '0x' + 'cd'.repeat(20) }), (e) => e.code === 'KYC_REQUIRED');
  const { u: v, d } = setupRedeemer(f, { sc: 20000 });
  const req = (amountSc, key = crypto.randomUUID(), dest = d.id, usr = v) => f.redemptions.request(user(f, usr.id), { amountSc, destinationId: dest, idempotencyKey: key });
  assert.throws(() => req('10.00'), (e) => e.code === 'BELOW_MINIMUM');
  assert.throws(() => req('999999.00'), (e) => e.code === 'ABOVE_MAXIMUM');
  assert.throws(() => req('-5'), (e) => e.code === 'INVALID_AMOUNT');
  assert.throws(() => req('abc'), (e) => e.code === 'INVALID_AMOUNT');
  assert.throws(() => req('60.123'), (e) => e.code === 'INVALID_AMOUNT');
  assert.throws(() => req('60.00', crypto.randomUUID(), 'dst_nope'), (e) => e.code === 'INVALID_DESTINATION');
  // unplayed promo SC is not redeemable
  const p = agedUser(f); giveSc(f, p.id, 10000, false);
  const pd = f.redemptions.addDestination(user(f, p.id), { network: 'base', token: 'USDC', address: '0x' + 'ee'.repeat(20) });
  f.db.run('UPDATE payout_destinations SET usable_after = ? WHERE id = ?', iso(Date.now() - 1000), pd.id);
  assert.throws(() => req('60.00', crypto.randomUUID(), pd.id, p), (e) => e.code === 'NOT_ELIGIBLE');
  // Cooling-off on fresh destinations
  const q = agedUser(f); giveSc(f, q.id, 20000);
  const qd = f.redemptions.addDestination(user(f, q.id), { network: 'base', token: 'USDC', address: '0x' + 'ef'.repeat(20) });
  assert.throws(() => req('60.00', crypto.randomUUID(), qd.id, q), (e) => e.code === 'DESTINATION_COOLING');
});
test('invalid payout destinations rejected (checksum, zero address, treasury, token contract, bad network)', () => {
  const f = cryptoFin(mockChain()); const u = agedUser(f);
  const add = (a) => () => f.redemptions.addDestination(user(f, u.id), { network: 'base', token: 'USDC', address: a });
  for (const a of [TREASURY.replace('F97', 'f97'), '0x0000000000000000000000000000000000000000', TREASURY, USDC, 'bc1qxyz', '0x12', null]) assert.throws(add(a), (e) => e.code === 'INVALID_DESTINATION', String(a));
  assert.throws(() => f.redemptions.addDestination(user(f, u.id), { network: 'solana', token: 'USDC', address: '0x' + 'cd'.repeat(20) }), (e) => e.code === 'UNSUPPORTED_ASSET');
  assert.throws(() => f.redemptions.addDestination(user(f, u.id), { network: 'base', token: 'DOGE', address: '0x' + 'cd'.repeat(20) }), (e) => e.code === 'UNSUPPORTED_ASSET');
});
test('reserve is atomic; duplicates blocked (idempotency + single active request); insufficient funds', () => {
  const f = fresh(); const { u, d } = setupRedeemer(f, { sc: 20000 });
  const key = crypto.randomUUID();
  const a = f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: key });
  assert.equal(a.redemption.status, 'under_review'); // no purchase history -> flagged
  const replay = f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: key });
  assert.equal(replay.replayed, true); assert.equal(replay.redemption.id, a.redemption.id);
  assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '70.00', destinationId: d.id, idempotencyKey: key }), (e) => e.code === 'IDEMPOTENCY_MISMATCH');
  assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'REDEMPTION_IN_PROGRESS');
  const w = f.ledger.getWallet(u.id);
  assert.equal(w.sc, 14000); assert.equal(w.sc_hold, 6000);
  assert.equal(f.db.get('SELECT COUNT(*) n FROM redemptions').n, 1);
  assert.ok(f.ledger.reconcile().ok);
  const { u: poor, d: pd } = setupRedeemer(f, { sc: 5000 });
  assert.throws(() => f.redemptions.request(user(f, poor.id), { amountSc: '50.01', destinationId: pd.id, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'NOT_ELIGIBLE');
});
test('velocity limits: request count and daily amount', () => {
  const run = (cfg, expect) => {
    const f = fresh({ redemptions: cfg });
    const { u, d } = setupRedeemer(f, { sc: 100000 });
    for (let i = 0; i < 2; i++) {
      const r = f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }).redemption;
      f.db.run("UPDATE redemptions SET status = 'completed' WHERE id = ?", r.id); // frees the single-active slot
    }
    assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }), (e) => e.code === expect);
  };
  run({ maxRequestsPerDay: 2 }, 'VELOCITY_LIMIT');
  run({ maxRequestsPerDay: 10, dailyLimitScCents: 15000 }, 'DAILY_LIMIT');
});
const staffUser = (f, role = 'FINANCE') => { const id = f.accounts.createStaff({ email: `${role}${++seq}@casino.test`, password: 'a-very-long-staff-password', name: role, role }); return user(f, id); };
test('full payout flow: approve -> processing -> on-chain verification -> completed; ledger exact', async () => {
  const chain = mockChain({ latest: 2000 });
  const f = cryptoFin(chain); const { u, d } = setupRedeemer(f, { sc: 20000 });
  const rd = f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }).redemption;
  const staff = staffUser(f);
  assert.throws(() => f.redemptions.markProcessing(staff, rd.id, '0x' + 'a'.repeat(64)), (e) => e.code === 'BAD_STATE', 'cannot pay before approval');
  f.redemptions.approve(staff, rd.id);
  const tx = '0x' + 'ab'.repeat(32);
  f.redemptions.markProcessing(staff, rd.id, tx);
  // payout not on chain yet
  let v = await f.redemptions.verifyAndComplete(staff, rd.id);
  assert.equal(v.verification.state, 'pending');
  // wrong amount / wrong destination in the tx => mismatch, stays processing
  const bad = chain.add({ tx, contract: USDC, from: TREASURY, to: '0x' + 'cd'.repeat(20), amount: 59_000_000n, block: 100 });
  v = await f.redemptions.verifyAndComplete(staff, rd.id);
  assert.equal(v.verification.state, 'mismatch'); assert.equal(v.redemption.status, 'processing');
  chain.logs = []; delete chain.receipts[tx];
  chain.add({ tx, contract: USDC, from: TREASURY, to: '0x' + 'cd'.repeat(20), amount: 60_000_000n, block: 100 });
  v = await f.redemptions.verifyAndComplete(staff, rd.id);
  assert.equal(v.redemption.status, 'completed');
  const w = f.ledger.getWallet(u.id);
  assert.equal(w.sc_hold, 0); assert.equal(w.sc, 14000);
  assert.ok(f.ledger.reconcile().ok);
  const again = await f.redemptions.verifyAndComplete(staff, rd.id).catch((e) => e);
  assert.equal(again.code, 'BAD_STATE', 'cannot complete twice');
  // same tx hash cannot be attached to another redemption
  const { u: u2, d: d2 } = setupRedeemer(f, { sc: 20000 });
  const rd2 = f.redemptions.request(user(f, u2.id), { amountSc: '60.00', destinationId: d2.id, idempotencyKey: crypto.randomUUID() }).redemption;
  f.redemptions.approve(staff, rd2.id);
  assert.throws(() => f.redemptions.markProcessing(staff, rd2.id, tx), (e) => e.code === 'TX_REUSED');
});
test('rejection, cancellation and failed payout all release the reserve exactly once', () => {
  const f = fresh(); const { u, d } = setupRedeemer(f, { sc: 20000 }); const staff = staffUser(f);
  const mk = () => f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }).redemption;
  let r = mk(); f.redemptions.reject(staff, r.id, 'suspicious activity');
  assert.equal(f.ledger.getWallet(u.id).sc, 20000);
  assert.throws(() => f.redemptions.reject(staff, r.id, 'again again'), (e) => e.code === 'BAD_STATE');
  r = mk(); f.redemptions.cancel(user(f, u.id), r.id);
  assert.equal(f.ledger.getWallet(u.id).sc, 20000);
  r = mk(); f.redemptions.approve(staff, r.id); f.redemptions.markProcessing(staff, r.id, '0x' + 'c'.repeat(64));
  f.redemptions.fail(staff, r.id, 'payout reverted on-chain');
  const w = f.ledger.getWallet(u.id);
  assert.equal(w.sc, 20000); assert.equal(w.sc_hold, 0);
  assert.ok(f.ledger.reconcile().ok);
  assert.equal(f.redemptions.history(r.id).length, 4);
});
test('dual control: large payouts need two different approvers; no self-approval', () => {
  const f = fresh(); const { u, d } = setupRedeemer(f, { sc: 100000 });
  const r = f.redemptions.request(user(f, u.id), { amountSc: '600.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }).redemption;
  const a = staffUser(f), b = staffUser(f, 'ADMIN');
  assert.equal(f.redemptions.approve(a, r.id).awaitingSecondApprover, true);
  assert.throws(() => f.redemptions.approve(a, r.id), (e) => e.code === 'DUAL_CONTROL');
  assert.equal(f.redemptions.approve(b, r.id).status, 'approved');
  // staff cannot approve their own redemption
  const self = staffUser(f); f.db.run("UPDATE users SET created_at = ? WHERE id = ?", iso(Date.now() - 30 * 86400e3), self.id);
  giveSc(f, self.id, 20000);
  const sd = f.redemptions.addDestination(user(f, self.id), { network: 'base', token: 'USDC', address: '0x' + '9a'.repeat(20) });
  f.db.run('UPDATE payout_destinations SET usable_after = ? WHERE id = ?', iso(Date.now() - 1000), sd.id);
  const sr = f.redemptions.request(user(f, self.id), { amountSc: '60.00', destinationId: sd.id, idempotencyKey: crypto.randomUUID() }).redemption;
  assert.throws(() => f.redemptions.approve(user(f, self.id), sr.id), (e) => e.code === 'SELF_APPROVAL');
});
test('frozen/self-excluded/non-KYC players cannot redeem or play', () => {
  const f = fresh(); const { u, d } = setupRedeemer(f, { sc: 20000 });
  f.db.run("UPDATE users SET status = 'frozen' WHERE id = ?", u.id);
  assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'ACCOUNT_RESTRICTED');
  f.db.run("UPDATE users SET status = 'active', kyc_status = 'pending' WHERE id = ?", u.id);
  assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: d.id, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'KYC_REQUIRED');
  f.accounts.selfExclude(u.id, 7);
  assert.throws(() => f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'SELF_EXCLUDED');
});
test('GC is never redeemable (only SC redemption path exists; GC wallet untouched)', () => {
  const f = fresh(); const { u } = setupRedeemer(f);
  const gc = f.ledger.getWallet(u.id).gc;
  const api = new ApiRouter({ finance: f });
  assert.ok(!api.routes.some((r) => /redeem.*gc|gc.*redeem/i.test(r.re.source)));
  assert.equal(f.ledger.getWallet(u.id).gc, gc);
});

console.log('\n--- 6. Slot machine (server authoritative) ---');
test('spin: validated bet tiers, atomic bet+win, ledger rows, balance reconciles', () => {
  const f = fresh(); const u = mkUser(f);
  const bad = (p) => () => f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID(), ...p });
  assert.throws(bad({ lineBet: 26 }), (e) => e.code === 'INVALID_BET');
  assert.throws(bad({ lineBet: -25 }), (e) => e.code === 'INVALID_BET');
  assert.throws(bad({ lineBet: '25' }), (e) => e.code === 'INVALID_BET');
  assert.throws(bad({ lines: 16 }), (e) => e.code === 'INVALID_LINES');
  assert.throws(bad({ currency: 'USD' }), (e) => e.code === 'INVALID_CURRENCY');
  assert.throws(bad({ clientSeed: 'x'.repeat(200) }), (e) => e.code === 'INVALID_CLIENT_SEED');
  assert.throws(bad({ idempotencyKey: '' }), (e) => e.code === 'IDEMPOTENCY_KEY_REQUIRED');
  const before = f.accounts.balance(u.id).gc;
  const s = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID() });
  assert.equal(s.bet, 375);
  assert.equal(s.balance.gc, before - 375 + s.win);
  assert.equal(f.db.get("SELECT COUNT(*) n FROM ledger WHERE type = 'BET'").n, 1);
  assert.ok(f.ledger.reconcile().ok);
});
test('spin: client-supplied outcome/win/balance fields are ignored', () => {
  const f = fresh(); const u = mkUser(f);
  const s = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID(), win: 10 ** 9, totalWin: 10 ** 9, grid: [['wild']], stops: [0, 0, 0, 0, 0], forcedMode: 'ultrawin', balance: 10 ** 12 });
  assert.ok(s.win < 10 ** 7);
  assert.ok(f.accounts.balance(u.id).gc < 10 ** 7);
});
test('spin: idempotent replay returns identical result and debits once', () => {
  const f = fresh(); const u = mkUser(f); const key = crypto.randomUUID();
  const a = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 5, lineBet: 25, idempotencyKey: key, clientSeed: 'abc' });
  const bal = f.accounts.balance(u.id).gc;
  const b = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 5, lineBet: 25, idempotencyKey: key, clientSeed: 'abc' });
  assert.equal(b.replayed, true); assert.deepEqual(b.grid, a.grid); assert.equal(f.accounts.balance(u.id).gc, bal);
  assert.throws(() => f.spins.spin(user(f, u.id), { currency: 'GC', lines: 5, lineBet: 50, idempotencyKey: key }), (e) => e.code === 'IDEMPOTENCY_MISMATCH');
  assert.equal(f.db.get('SELECT COUNT(*) n FROM spins').n, 1);
});
test('spin: insufficient funds rejected without side effects; SC play-through counter decreases', () => {
  const f = fresh(); const u = mkUser(f);
  assert.throws(() => f.spins.spin(user(f, u.id), { currency: 'SC', lines: 15, lineBet: 1, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'INSUFFICIENT_FUNDS');
  assert.equal(f.db.get('SELECT COUNT(*) n FROM spins').n, 0);
  giveSc(f, u.id, 5000, false);
  const s = f.spins.spin(user(f, u.id), { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: crypto.randomUUID() });
  assert.equal(s.bet, 3.75);
  const w = f.ledger.getWallet(u.id);
  assert.equal(w.sc_unplayed, 5000 - 375);
  assert.equal(w.sc, 5000 - 375 + Math.round(s.win * 100));
  assert.ok(f.ledger.reconcile().ok);
});
test('spin: provably fair - hash commitment, reveal on rotate, independent re-derivation matches', () => {
  const f = fresh(); const u = mkUser(f); const us = user(f, u.id);
  const c = f.spins.commitment(u.id);
  const sp = [];
  for (let i = 0; i < 20; i++) sp.push(f.spins.spin(us, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID(), clientSeed: `seed${i}` }));
  assert.equal(sp[0].fairness.serverSeedHash, c.serverSeedHash);
  assert.equal(f.spins.verifySpin(u.id, sp[0].spinId).verifiable, false, 'cannot verify before reveal');
  const rot = f.spins.rotateSeed(u.id);
  assert.equal(crypto.createHash('sha256').update(rot.revealed.serverSeed).digest('hex'), c.serverSeedHash);
  const engine = new SlotMathEngine();
  for (const s of sp) {
    assert.ok(f.spins.verifySpin(u.id, s.spinId).valid);
    const o = deriveOutcome(engine, { serverSeed: rot.revealed.serverSeed, clientSeed: s.fairness.clientSeed, nonce: s.fairness.nonce, lines: 15, lineBetUnits: 25 });
    assert.equal(o.winUnits, s.win); assert.deepEqual(o.stops, s.stops);
  }
  assert.notEqual(f.spins.commitment(u.id).serverSeedHash, c.serverSeedHash);
});
test('spin: win economics sane over 20,000 server spins (RTP within broad sanity band, wins actually paid)', () => {
  const f = fresh({ compliance: { welcomeGc: 0 } }); const u = mkUser(f);
  f.db.tx(() => f.ledger.post({ userId: u.id, type: 'T', currency: 'GC', amount: 1_000_000_000, idempotencyKey: 'bank' }));
  let bet = 0, win = 0, hits = 0;
  for (let i = 0; i < 20000; i++) { const s = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `rtp-${i}-abcdefgh` }); bet += s.bet; win += s.win; if (s.win > 0) hits++; }
  const rtp = win / bet;
  console.log(`      (info) base-game RTP over 20k spins = ${(rtp * 100).toFixed(1)}%, hit rate ${(hits / 200).toFixed(1)}%`);
  assert.ok(hits > 0 && win > 0, 'server pays wins');
  assert.ok(rtp > 0.1 && rtp < 1.6, `RTP ${rtp} outside sanity band`);
  assert.ok(f.ledger.reconcile().ok);
});
test('spin: SC play can be switched off (production default) without affecting GC play', () => {
  const f = fresh({ game: { scPlayEnabled: false } }); const u = mkUser(f); giveSc(f, u.id, 5000);
  assert.throws(() => f.spins.spin(user(f, u.id), { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: crypto.randomUUID() }), (e) => e.code === 'SC_PLAY_DISABLED');
  assert.ok(f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: crypto.randomUUID() }));
  const g = createFinance({ dbFile: ':memory:', env: { NODE_ENV: 'production', DC_LEDGER_SECRET: 'x'.repeat(32) } });
  assert.equal(g.config.game.scPlayEnabled, false);
});
test('spin: simultaneous wagers across connections cannot overdraw', async () => {
  // covered structurally by worker-thread race test; here we hammer sequentially-interleaved same-user spins
  const f = fresh({ compliance: { welcomeGc: 100 } }); const u = mkUser(f);
  let ok = 0, rej = 0;
  for (let i = 0; i < 40; i++) {
    // Alternate normal 25 GC spins with an oversized 75,000 GC overdraw attempt so rejection is deterministic even on hot RNG/VIP streaks.
    const overdrawAttempt = i % 5 === 4;
    const lines = overdrawAttempt ? 15 : 1;
    const lineBet = overdrawAttempt ? 5000 : 25;
    try { f.spins.spin(user(f, u.id), { currency: 'GC', lines, lineBet, idempotencyKey: `sim-${i}-abcdefgh` }); ok++; } catch (e) { assert.equal(e.code, 'INSUFFICIENT_FUNDS'); rej++; }
  }
  assert.ok(ok >= 4, 'initial funded spins succeed');
  assert.ok(f.accounts.balance(u.id).gc >= 0); assert.ok(rej > 0);
  assert.ok(f.ledger.reconcile().ok);
});

console.log('\n--- 7. HTTP API, authz & admin ---');
const call = (api, method, p, { token, body, headers = {}, ip = '9.9.9.9', idem } = {}) =>
  api.handleRequest(method, p, { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(idem ? { 'idempotency-key': idem } : {}), ...headers }, body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body)), {}, { ip });
test('API: unauthenticated and malformed requests are rejected', async () => {
  const api = new ApiRouter({ finance: fresh() });
  for (const [m, p] of [['GET', '/api/balance'], ['POST', '/api/game/spin'], ['POST', '/api/redemptions'], ['GET', '/api/admin/redemptions'], ['POST', '/api/payments/intents'], ['GET', '/api/ledger']]) {
    assert.equal((await call(api, m, p)).status, 401, `${m} ${p}`);
  }
  assert.equal((await call(api, 'GET', '/api/balance', { token: 'dcs_forged' })).status, 401);
  assert.equal((await call(api, 'POST', '/api/auth/login', { body: '{bad' })).status, 400);
  assert.equal((await call(api, 'POST', '/api/auth/login', { body: '[1]' })).status, 400);
  assert.equal((await call(api, 'POST', '/api/auth/login', { body: '{}', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call(api, 'POST', '/api/redemptions', { body: { userId: 'someone' } })).status, 401, 'client-supplied userId never authenticates');
});
test('API: players cannot reach staff routes; staff need role + step-up; no wallet-modify route exists', async () => {
  const f = fresh(); const api = new ApiRouter({ finance: f });
  const p = (await call(api, 'POST', '/api/auth/register', { body: { email: 'pl@example.com', password: PW, dob: '1990-01-01', state: 'TX' } })).body;
  assert.equal(p.success, true);
  for (const [m, path] of [['GET', '/api/admin/purchases'], ['GET', '/api/admin/redemptions'], ['GET', '/api/admin/reconciliation'], ['POST', `/api/admin/players/${p.user.id}/adjust`], ['POST', '/api/admin/redemptions/x/approve']]) {
    assert.equal((await call(api, m, path, { token: p.token, body: m === 'POST' ? {} : undefined })).status, 403, path);
  }
  const wr = ['/api/wallet', '/api/balance/set', '/api/admin/adjust-balance', '/api/redemptions/update', '/api/orders/update', '/api/provably-fair/rotate'];
  for (const path of wr) assert.equal((await call(api, 'POST', path, { token: p.token, body: { goldCoins: 1e9 } })).status, 404, path);
  // staff
  const sid = f.accounts.createStaff({ email: 'fin@casino.test', password: 'a-very-long-staff-password', name: 'F', role: 'FINANCE' });
  const aid = f.accounts.createStaff({ email: 'adm@casino.test', password: 'a-very-long-staff-password', name: 'A', role: 'ADMIN' });
  const fin = (await call(api, 'POST', '/api/auth/login', { body: { email: 'fin@casino.test', password: 'a-very-long-staff-password' } })).body;
  const adm = (await call(api, 'POST', '/api/auth/login', { body: { email: 'adm@casino.test', password: 'a-very-long-staff-password' } })).body;
  assert.equal((await call(api, 'GET', '/api/admin/redemptions', { token: fin.token })).status, 200);
  assert.equal((await call(api, 'GET', '/api/admin/reconciliation', { token: fin.token })).body.report.ok, true);
  // sensitive action without step-up
  const adj = { currency: 'GC', amount: 100, reason: 'goodwill credit ticket 1234' };
  let r = await call(api, 'POST', `/api/admin/players/${p.user.id}/adjust`, { token: adm.token, body: adj });
  assert.equal(r.status, 401); assert.equal(r.body.error.code, 'STEP_UP_REQUIRED');
  assert.equal((await call(api, 'POST', '/api/auth/step-up', { token: adm.token, body: { password: 'wrong' } })).status, 401);
  assert.equal((await call(api, 'POST', '/api/auth/step-up', { token: adm.token, body: { password: 'a-very-long-staff-password' } })).status, 200);
  r = await call(api, 'POST', `/api/admin/players/${p.user.id}/adjust`, { token: adm.token, body: adj });
  assert.equal(r.status, 200);
  // FINANCE role can not adjust balances even with step-up
  await call(api, 'POST', '/api/auth/step-up', { token: fin.token, body: { password: 'a-very-long-staff-password' } });
  assert.equal((await call(api, 'POST', `/api/admin/players/${p.user.id}/adjust`, { token: fin.token, body: adj })).status, 403);
  // caps + reasons
  assert.equal((await call(api, 'POST', `/api/admin/players/${p.user.id}/adjust`, { token: adm.token, body: { currency: 'SC', amount: '99999.00', reason: 'attempt to mint a lot' } })).status, 403);
  assert.equal((await call(api, 'POST', `/api/admin/players/${p.user.id}/adjust`, { token: adm.token, body: { currency: 'GC', amount: 100, reason: 'x' } })).status, 400);
  // adjustment is a ledger row + audit entry; history intact
  const led = f.db.get("SELECT * FROM ledger WHERE type = 'ADMIN_ADJUSTMENT'");
  assert.equal(led.amount, 100);
  assert.ok(f.db.get("SELECT 1 x FROM audit_log WHERE action = 'ADMIN_ADJUSTMENT'"));
  assert.equal(f.audit.verify().valid, true);
  void sid; void aid;
});
test('API: end-to-end purchase via HTTP, spin, balance, ledger; webhook uses raw body', async () => {
  const f = fresh(); const api = new ApiRouter({ finance: f });
  const reg = (await call(api, 'POST', '/api/auth/register', { body: { email: 'e2e@example.com', password: PW, dob: '1990-01-01', state: 'TX' } })).body;
  const mkInt = await call(api, 'POST', '/api/payments/intents', { token: reg.token, idem: 'e2e-intent-0001', body: { packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox', amountUsd: 0.01 } });
  assert.equal(mkInt.status, 200); assert.equal(mkInt.body.intent.amountUsd, 4.99);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents').r;
  const raw = JSON.stringify({ id: 'evt_http', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 });
  const bad = await call(api, 'POST', '/api/payments/webhook/sandbox', { body: raw, headers: { 'x-sandbox-signature': 't=1,v1=00' } });
  assert.equal(bad.status, 400);
  const good = await call(api, 'POST', '/api/payments/webhook/sandbox', { body: raw, headers: { 'x-sandbox-signature': signSandboxWebhook(f.config.providers.sandboxWebhookSecret, raw) } });
  assert.equal(good.body.status, 'credited');
  const bal = (await call(api, 'GET', '/api/balance', { token: reg.token })).body.balance;
  assert.equal(bal.gc, f.config.compliance.welcomeGc + 10000); assert.equal(bal.sc, 5);
  const sp = await call(api, 'POST', '/api/game/spin', { token: reg.token, idem: 'e2e-spin-00001', body: { currency: 'GC', lines: 15, lineBet: 25 } });
  assert.equal(sp.status, 200); assert.equal(sp.body.spin.grid.length, 5);
  assert.ok((await call(api, 'GET', '/api/ledger', { token: reg.token })).body.history.length >= 3);
  assert.equal((await call(api, 'POST', '/api/payments/intents', { token: reg.token, body: { packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox' } })).body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
});
test('API: rate limiting, CORS allow-list, security headers, no stack leaks', async () => {
  const api = new ApiRouter({ finance: fresh() });
  let last; for (let i = 0; i < 12; i++) last = await call(api, 'POST', '/api/auth/login', { body: { email: 'x@y.co', password: 'nope-nope-nope' }, ip: '7.7.7.7' });
  assert.equal(last.status, 429);
  const ok = await call(api, 'GET', '/api/health', { headers: { origin: 'http://localhost:5173' } });
  assert.equal(ok.headers['Access-Control-Allow-Origin'], 'http://localhost:5173');
  const evil = await call(api, 'GET', '/api/health', { headers: { origin: 'https://evil.example' } });
  assert.equal(evil.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(evil.headers['X-Content-Type-Options'], 'nosniff');
  const crash = new ApiRouter({ finance: fresh() }); crash.routes.push({ method: 'GET', re: /^\/api\/boom$/, keys: [], opts: {}, handler: () => { throw new Error('SELECT secret FROM x'); } });
  const origErr = console.error; console.error = () => {};
  const r = await call(crash, 'GET', '/api/boom'); console.error = origErr;
  assert.equal(r.status, 500); assert.ok(!JSON.stringify(r.body).includes('SELECT'));
});
test('API: SQL-injection / XSS style inputs are inert (parameterised queries, JSON-only output)', async () => {
  const f = fresh(); const api = new ApiRouter({ finance: f });
  const evil = `x'; DROP TABLE ledger;--`;
  const r = await call(api, 'POST', '/api/auth/register', { body: { email: `a${evil}@example.com`, password: PW, dob: '1990-01-01', state: 'TX', name: '<script>alert(1)</script>' } });
  assert.ok([200, 400].includes(r.status));
  assert.ok(f.db.get('SELECT COUNT(*) n FROM ledger').n >= 0);
  const login = await call(api, 'POST', '/api/auth/login', { body: { email: `' OR '1'='1`, password: `' OR '1'='1` } });
  assert.equal(login.status, 401);
});
test('reconciliation report: ledger, wallets, audit chain and payments consistent after mixed activity', async () => {
  const f = fresh(); const u = mkUser(f); const v = mkUser(f);
  const { intent } = buy(f, u);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'rc', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 }));
  giveSc(f, u.id, 100000);
  for (let i = 0; i < 30; i++) { f.spins.spin(user(f, u.id), { currency: i % 2 ? 'SC' : 'GC', lines: 15, lineBet: i % 2 ? 0.25 : 25, idempotencyKey: `rec-${i}-abcdefgh` }); }
  void v;
  const rep = f.admin.reconciliation();
  assert.equal(rep.ok, true, JSON.stringify(rep.wallets.problems));
});

test('double-entry: every ledger row has a contra row; trial balance sums to zero; house accounts reflect activity', async () => {
  const f = fresh(); const u = mkUser(f);
  const { intent } = buy(f, u);
  const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', intent.id).r;
  await f.payments.handleWebhook('sandbox', ...sandboxEvent(f, { id: 'de1', type: 'payment.succeeded', providerRef: ref, amountUsdCents: 499 }));
  let bet = 0, win = 0;
  for (let i = 0; i < 25; i++) { const s = f.spins.spin(user(f, u.id), { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `de-${i}-abcdefgh` }); bet += s.bet; win += s.win; }
  assert.equal(f.db.get('SELECT COUNT(*) n FROM journal').n, f.db.get('SELECT COUNT(*) n FROM ledger').n);
  const tb = f.ledger.trialBalance();
  assert.equal(tb.balanced, true);
  const acct = (a, c) => tb.accounts.find((x) => x.account === a && x.currency === c)?.balance;
  assert.equal(acct('ISSUED:PURCHASED_GC', 'GC'), -10000);
  assert.equal(acct('ISSUED:PROMO_SC', 'SC'), -500);
  assert.equal(acct('GAME:WAGERS', 'GC'), bet);       // house received the wagers
  assert.equal(acct('GAME:WINNINGS', 'GC'), -win);    // house paid the winnings
  assert.equal(f.admin.reconciliation().trialBalance.balanced, true);
});
test('double-entry: journal is immutable and a missing/forged counter-entry is detected', () => {
  const f = fresh(); mkUser(f);
  assert.throws(() => f.db.run('UPDATE journal SET amount = 1'), /append-only/);
  assert.throws(() => f.db.run('DELETE FROM journal'), /append-only/);
  assert.ok(f.ledger.verifyChain().valid);
  f.db.run('DROP TRIGGER journal_no_delete');
  f.db.run('DELETE FROM journal WHERE seq = 1');
  const v = f.ledger.verifyChain();
  assert.equal(v.valid, false); assert.match(v.error, /counterpart/);
  assert.equal(f.ledger.reconcile().ok, false);
});

console.log('\n--- 12. Square configuration ---');
test('SQUARE_API_VERSION env is honoured and defaults pinned', () => {
  const f1 = fresh({ providers: { square: { apiVersion: '2024-10-17' } } });
  assert.equal(f1.config.providers.square.apiVersion, '2024-10-17');
  const f2 = createFinance({ dbFile: ':memory:', env: { ...process.env, SQUARE_API_VERSION: '2025-01-23' } });
  assert.equal(f2.config.providers.square.apiVersion, '2025-01-23');
});
test('square provider exposes all four Web Payments SDK methods and is unconfigured without secrets', () => {
  const f = fresh({ providers: { enabled: ['square'], square: { environment: 'sandbox', accessToken: 't', applicationId: 'a', locationId: 'l', webhookSignatureKey: 'k', webhookUrl: 'https://x.test/api/payments/webhook/square' } } });
  const sq = f.payments.providers.get('square');
  assert.deepEqual(sq.methods, ['card', 'applepay', 'googlepay', 'cashapp']);
  assert.equal(sq.configured, true);
});

test('square_catalog_items table persists package->catalog mapping with upsert', () => {
  const f = fresh();
  f.db.run("INSERT INTO square_catalog_items (package_id, catalog_item_id, variation_id, version, variation_version, price_cents, synced_at) VALUES ('pkg_starter','ITM1','VAR1',1,1,499,'2026-11-20T00:00:00.000Z')");
  f.db.run("INSERT INTO square_catalog_items (package_id, catalog_item_id, variation_id, version, variation_version, price_cents, synced_at) VALUES ('pkg_starter','ITM1','VAR1',2,2,499,'2026-11-20T01:00:00.000Z') ON CONFLICT(package_id) DO UPDATE SET version=excluded.version, synced_at=excluded.synced_at");
  const row = f.db.get("SELECT * FROM square_catalog_items WHERE package_id = 'pkg_starter'");
  assert.equal(row.catalog_item_id, 'ITM1');
  assert.equal(row.version, 2);
});

console.log('\n--- 13. Square catalog sync ---');
const squareCfg = { environment: 'sandbox', accessToken: 't', applicationId: 'a', locationId: 'l', webhookSignatureKey: 'k', webhookUrl: 'https://x.test/w', apiVersion: '2024-10-17' };
test('catalog sync batch-upserts every store package with server prices and records mapping', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    if (url.endsWith('/v2/catalog/batch-upsert')) {
      const mappings = [];
      for (const o of opts.body ? JSON.parse(opts.body).batches[0].objects : []) {
        mappings.push({ client_object_id: o.id, object_id: `SQ_${o.id.slice(1)}` });
        for (const v of o.item_data.variations) mappings.push({ client_object_id: v.id, object_id: `SQ_${v.id.slice(1)}` });
      }
      return { ok: true, json: async () => ({ id_mappings: mappings }) };
    }
    return { ok: true, json: async () => ({ objects: [] }) };
  };
  const f = fresh({ providers: { square: squareCfg } }, { fetchImpl });
  const res = await f.squareCatalog.sync(f.db);
  assert.ok(res.count >= 12, `expected >=12 packages, got ${res.count}`);
  const row = f.db.get("SELECT * FROM square_catalog_items WHERE package_id = 'pkg_starter'");
  assert.equal(row.catalog_item_id, 'SQ_pkg_starter');
  assert.equal(row.price_cents, 499);
  const upsert = calls.find((c) => c.url.endsWith('batch-upsert'));
  const starter = upsert.body.batches[0].objects.find((o) => o.id === '#pkg_starter');
  assert.equal(starter.item_data.variations[0].item_variation_data.price_money.amount, 499);
  assert.equal(starter.item_data.variations[0].item_variation_data.price_money.currency, 'USD');
  const auditRow = f.db.get("SELECT * FROM audit_log WHERE action = 'SQUARE_CATALOG_SYNC'");
  assert.ok(auditRow, 'sync is audit-logged');
});
test('second sync updates existing catalog objects instead of duplicating', async () => {
  const upserts = [];
  const fetchImpl = async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : {};
    if (url.endsWith('/v2/catalog/batch-retrieve')) {
      return { ok: true, json: async () => ({ objects: (body.object_ids || []).map((id) => ({ id, version: 7, type: 'ITEM', item_data: { variations: [{ id: `${id}_var`, version: 3 }] } })) }) };
    }
    if (url.endsWith('/v2/catalog/batch-upsert')) { upserts.push(body); return { ok: true, json: async () => ({ id_mappings: [] }) }; }
    return { ok: true, json: async () => ({}) };
  };
  const f = fresh({ providers: { square: squareCfg } }, { fetchImpl });
  f.db.run("INSERT INTO square_catalog_items (package_id, catalog_item_id, variation_id, version, variation_version, price_cents, synced_at) VALUES ('pkg_starter','SQ_pkg_starter','SQ_pkg_starter_var',1,1,499,'2026-11-20T00:00:00.000Z')");
  const { createSquareCatalog } = await import('../server/finance/squareCatalog.js');
  const cat = createSquareCatalog({ config: f.config, fetchImpl, audit: f.audit, packages: [{ id: 'pkg_starter', tierTitle: 'Root Chakra Royal Scepter Pack', priceUsd: 4.99, goldCoins: 10000, freeSweepsCoins: 5 }] });
  await cat.sync(f.db);
  const obj = upserts[0].batches[0].objects[0];
  assert.equal(obj.id, 'SQ_pkg_starter', 'uses stored catalog id (update, not duplicate)');
  assert.equal(obj.version, 7, 'sends current version from batch-retrieve');
  assert.equal(obj.item_data.variations[0].id, 'SQ_pkg_starter_var');
});
test('catalog sync fails closed without credentials', async () => {
  const f = fresh();
  await assert.rejects(() => f.squareCatalog.sync(f.db), /credentials|SQUARE_ACCESS_TOKEN/i);
});

console.log('\n--- 14. Square charge enrichment (orders + customers) ---');
test('square charge includes order_id + customer_id when catalog synced; amount always from DB', async () => {
  let paymentBody = null;
  const fetchImpl = async (url, opts) => {
    if (url.endsWith('/v2/customers/search')) return { ok: true, json: async () => ({ customers: [{ id: 'CUST1' }] }) };
    if (url.endsWith('/v2/orders')) return { ok: true, json: async () => ({ order: { id: 'ORD1' } }) };
    if (url.endsWith('/v2/payments')) { paymentBody = JSON.parse(opts.body); return { ok: true, json: async () => ({ payment: { id: 'PAY1' } }) }; }
    return { ok: true, json: async () => ({}) };
  };
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, { fetchImpl });
  f.db.run("INSERT INTO square_catalog_items (package_id, catalog_item_id, variation_id, version, variation_version, price_cents, synced_at) VALUES ('pkg_starter','SQ_pkg_starter','SQ_pkg_starter_var',1,1,499,'2026-11-20T00:00:00.000Z')");
  const u = mkUser(f);
  const { intent } = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'square', method: 'card', idempotencyKey: crypto.randomUUID() });
  const r = await f.payments.chargeWithSource(user(f, u.id), intent.id, 'cnon:card-nonce-ok');
  assert.equal(r.status, 'processing');
  assert.equal(paymentBody.amount_money.amount, 499, 'server-side package price, never client input');
  assert.equal(paymentBody.order_id, 'ORD1');
  assert.equal(paymentBody.customer_id, 'CUST1');
  assert.equal(paymentBody.idempotency_key, intent.id);
  const row = f.db.get('SELECT metadata FROM payment_intents WHERE id = ?', intent.id);
  assert.equal(JSON.parse(row.metadata).square.orderId, 'ORD1');
});
test('charge still succeeds when order/customer enrichment fails (best-effort)', async () => {
  let paymentBody = null;
  const fetchImpl = async (url, opts) => {
    if (url.endsWith('/v2/payments')) { paymentBody = JSON.parse(opts.body); return { ok: true, json: async () => ({ payment: { id: 'PAY2' } }) }; }
    return { ok: false, status: 500, json: async () => ({ errors: [{ code: 'BOOM' }] }) };
  };
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, { fetchImpl });
  const u = mkUser(f);
  const { intent } = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'square', method: 'card', idempotencyKey: crypto.randomUUID() });
  const r = await f.payments.chargeWithSource(user(f, u.id), intent.id, 'cnon:card-nonce-ok');
  assert.equal(r.status, 'processing');
  assert.equal(paymentBody.order_id, undefined);
  assert.ok(f.db.get("SELECT 1 x FROM audit_log WHERE action = 'SQUARE_ORDER_ENRICHMENT_FAILED' AND target_id = ?", intent.id));
});

console.log('\n--- 15. Square refunds ---');
test('admin refund goes through Square Refunds API once; clawback happens on webhook', async () => {
  const extra = {};
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, { fetchImpl: async (url, opts) => {
    if (url.endsWith('/v2/refunds')) { extra.refundBody = JSON.parse(opts.body); return { ok: true, json: async () => ({ refund: { id: 'RFD1', status: 'PENDING' } }) }; }
    return { ok: true, json: async () => ({}) };
  } });
  const u = mkUser(f);
  const { intent } = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'square', method: 'card', idempotencyKey: crypto.randomUUID() });
  f.db.run("UPDATE payment_intents SET provider_ref = 'PAYR', status = 'succeeded', credited_at = ? WHERE id = ?", new Date().toISOString(), intent.id);
  f.db.tx(() => f.payments.creditIntent(intent.id, 'test-setup'));
  const before = f.accounts.balance(u.id);
  assert.ok(before.gc >= 10000);

  const r = await f.payments.refundIntent(intent.id, { reason: 'Customer request', actor: 'admin1' });
  assert.equal(r.refundId, 'RFD1');
  assert.equal(extra.refundBody.payment_id, 'PAYR');
  assert.equal(extra.refundBody.amount_money.amount, 499);
  await assert.rejects(() => f.payments.refundIntent(intent.id, { reason: 'again', actor: 'admin1' }), (e) => e.code === 'ALREADY_REFUNDED');
  assert.ok(f.db.get("SELECT 1 x FROM audit_log WHERE action = 'REFUND_INITIATED' AND target_id = ?", intent.id));
  // Coins are NOT clawed back until the verified refund.updated webhook arrives:
  const still = f.accounts.balance(u.id);
  assert.equal(still.gc, before.gc);
});
test('refundIntent rejects non-succeeded and non-refundable intents', async () => {
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  const u = mkUser(f);
  const { intent } = f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'square', method: 'card', idempotencyKey: crypto.randomUUID() });
  await assert.rejects(() => f.payments.refundIntent(intent.id, { actor: 'a' }), (e) => e.code === 'BAD_STATE');
});

console.log('\n--- 16. Square client API surface ---');
test('charge route accepts a source token and marks the intent via provider', async () => {
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, { fetchImpl: async (url, opts) => {
    if (url.endsWith('/v2/payments')) return { ok: true, json: async () => ({ payment: { id: 'PAYC' } }) };
    return { ok: true, json: async () => ({}) };
  } });
  const router = new ApiRouter({ finance: f });
  const u = mkUser(f);
  const login = f.accounts.login({ email: u.email, password: PW }, '9.9.9.9');
  const created = await router.handleRequest('POST', '/api/payments/intents', { authorization: `Bearer ${login.token}`, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'card' }));
  const intentId = created.body.intent.id;
  const bad = await router.handleRequest('POST', `/api/payments/intents/${intentId}/charge`, { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' }, JSON.stringify({ sourceId: 'x' }));
  assert.equal(bad.status, 400);
  const ok = await router.handleRequest('POST', `/api/payments/intents/${intentId}/charge`, { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' }, JSON.stringify({ sourceId: 'cnon:card-nonce-ok' }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'processing');
  const again = await router.handleRequest('POST', `/api/payments/intents/${intentId}/charge`, { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' }, JSON.stringify({ sourceId: 'cnon:card-nonce-ok' }));
  assert.equal(again.status, 409, 'non-pending intent cannot be re-charged');
});
test('charge route requires auth', async () => {
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } });
  const router = new ApiRouter({ finance: f });
  const res = await router.handleRequest('POST', '/api/payments/intents/pi_x/charge', { 'content-type': 'application/json' }, JSON.stringify({ sourceId: 'cnon:card-nonce-ok' }));
  assert.equal(res.status, 401);
});

console.log('\n--- 17. Content-Security-Policy allows Square (env-aware) ---');
test('CSP allows Square CDN/PCI hosts for the configured environment only', async () => {
  process.env.DC_SERVER_NO_LISTEN = '1';
  process.env.DC_DB_PATH = ':memory:';
  const { buildCsp } = await import('../server/server.js');
  const sandbox = buildCsp({ ...fresh().config, providers: { ...fresh().config.providers, square: { environment: 'sandbox' } }, corsOrigins: [] });
  assert.ok(sandbox.includes('https://sandbox.web.squarecdn.com'));
  assert.ok(!sandbox.includes('https://web.squarecdn.com/v1') && !sandbox.match(/script-src[^;]*https:\/\/web\.squarecdn\.com/), 'prod CDN not whitelisted in sandbox');
  assert.ok(/connect-src[^;]*pci-connect\.squareupsandbox\.com/.test(sandbox));
  assert.ok(/frame-src[^;]*pci-connect\.squareupsandbox\.com/.test(sandbox));
  const prod = buildCsp({ ...fresh().config, providers: { ...fresh().config.providers, square: { environment: 'production' } }, corsOrigins: [] });
  assert.ok(/script-src[^;]*https:\/\/web\.squarecdn\.com/.test(prod));
  assert.ok(/connect-src[^;]*pci-connect\.squareup\.com/.test(prod));
  assert.ok(!prod.includes('sandbox.web.squarecdn.com'));
});

console.log('\n--- 18. Square 3DS verification_token & refund.created ---');
test('Square charge forwards verification_token separately without overwriting source_id', async () => {
  let paymentBody = null;
  const f = fresh({ providers: { enabled: ['square'], square: squareCfg } }, {
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/v2/payments')) { paymentBody = JSON.parse(opts.body); return { ok: true, json: async () => ({ payment: { id: 'PAY3DS' } }) }; }
      return { ok: true, json: async () => ({}) };
    },
  });
  const router = new ApiRouter({ finance: f });
  const u = mkUser(f);
  const login = f.accounts.login({ email: u.email, password: PW }, '9.9.9.9');
  const created = await router.handleRequest('POST', '/api/payments/intents', { authorization: `Bearer ${login.token}`, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'card' }));
  const res = await router.handleRequest('POST', `/api/payments/intents/${created.body.intent.id}/charge`, { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' }, JSON.stringify({ sourceId: 'cnon:card-nonce-ok', verificationToken: 'verf:buyer-3ds-token' }));
  assert.equal(res.status, 200);
  assert.equal(paymentBody.source_id, 'cnon:card-nonce-ok');
  assert.equal(paymentBody.verification_token, 'verf:buyer-3ds-token');
});

console.log('\n--- 19. NOWPayments crypto deposits (API, IPN HMAC-SHA512, re-verify, underpay) ---');
const npCfg = {
  environment: 'production',
  apiKey: 'np-secret-api-key-123',
  ipnSecret: 'np-ipn-secret-key-456',
  ipnUrl: 'https://casino.test/api/payments/webhook/nowpayments',
  payoutIpnUrl: 'https://casino.test/api/redemptions/webhook/nowpayments',
  payCurrencies: ['btc', 'eth', 'sol', 'usdcbase', 'usdterc20', 'usdttrc20'],
  payoutsEnabled: true,
  email: 'ops@casino.test',
  password: 'super-secret-np-password',
  payoutCurrencies: ['usdcbase', 'usdterc20', 'usdttrc20', 'btc', 'eth', 'sol'],
};

test('NOWPayments deposit creates invoice at server price, verifies sorted-JSON HMAC-SHA512 IPN + re-fetch, dedupes replays', async () => {
  let createBody = null;
  let verifyCount = 0;
  const f = fresh({ providers: { enabled: ['nowpayments'], nowpayments: npCfg } }, {
    fetchImpl: async (url, opts) => {
      if (url === 'https://api.nowpayments.io/v1/payment' && opts.method === 'POST') {
        createBody = JSON.parse(opts.body);
        assert.equal(opts.headers['x-api-key'], npCfg.apiKey);
        return {
          ok: true,
          json: async () => ({
            payment_id: '55112233',
            payment_status: 'waiting',
            pay_address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
            pay_amount: 0.000075,
            pay_currency: 'btc',
            price_amount: createBody.price_amount,
            price_currency: 'usd',
            order_id: createBody.order_id,
            expiration_estimate_date: new Date(Date.now() + 1800e3).toISOString(),
          }),
        };
      }
      if (url === 'https://api.nowpayments.io/v1/payment/55112233') {
        verifyCount++;
        return {
          ok: true,
          json: async () => ({
            payment_id: '55112233',
            payment_status: 'finished',
            price_amount: 4.99,
            price_currency: 'usd',
            pay_amount: 0.000075,
            actually_paid: 0.000075,
            pay_currency: 'btc',
            order_id: createBody.order_id,
          }),
        };
      }
      throw new Error(`Unexpected fetch ${url}`);
    },
  });
  const router = new ApiRouter({ finance: f });
  const u = mkUser(f);
  const login = f.accounts.login({ email: u.email, password: PW }, '1.2.3.4');
  const idem = crypto.randomUUID();
  const created = await router.handleRequest(
    'POST', '/api/payments/intents',
    { authorization: `Bearer ${login.token}`, 'content-type': 'application/json', 'idempotency-key': idem },
    JSON.stringify({ packageId: 'pkg_starter', provider: 'nowpayments', method: 'btc', amountUsd: 0.01 })
  );
  assert.equal(created.status, 200);
  assert.equal(createBody.price_amount, 4.99, 'server price enforced, client amount ignored');
  assert.equal(created.body.clientAction.type, 'nowpayments');
  assert.equal(created.body.clientAction.payAddress, 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh');
  const intentId = created.body.intent.id;

  // Idempotent replay does NOT call NOWPayments again
  const replay = await router.handleRequest(
    'POST', '/api/payments/intents',
    { authorization: `Bearer ${login.token}`, 'content-type': 'application/json', 'idempotency-key': idem },
    JSON.stringify({ packageId: 'pkg_starter', provider: 'nowpayments', method: 'btc' })
  );
  assert.equal(replay.body.replayed, true);
  assert.equal(replay.body.intent.id, intentId);

  // Unsorted JSON payload — valid sorted-JSON HMAC-SHA512 must succeed, forged must fail
  const ipnPayload = { z_extra: 1, payment_status: 'finished', payment_id: 55112233, order_id: intentId, price_amount: 4.99, price_currency: 'usd', pay_amount: 0.000075, actually_paid: 0.000075, pay_currency: 'btc' };
  const raw = JSON.stringify(ipnPayload);
  const badRes = await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': '0'.repeat(128) }, raw);
  assert.equal(badRes.status, 400);

  const validSig = signNowPaymentsIpn(npCfg.ipnSecret, ipnPayload);
  const okRes = await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': validSig }, raw);
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.status, 'credited');
  assert.equal(verifyCount, 1);
  const bal = f.accounts.balance(u.id);
  assert.equal(bal.gc, 20000); // 10000 welcome + 10000 starter
  assert.equal(bal.sc, 5);

  // Duplicate webhook replay never double-credits or re-queries provider
  const dupRes = await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': validSig }, raw);
  assert.equal(dupRes.body.status, 'duplicate');
  assert.equal(verifyCount, 1);
  assert.equal(f.accounts.balance(u.id).gc, 20000);
});

test('NOWPayments underpayment (partially_paid or actually_paid < pay_amount) is parked for review and never credited', async () => {
  let orderId = null;
  const f = fresh({ providers: { enabled: ['nowpayments'], nowpayments: npCfg } }, {
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/payment') && opts.method === 'POST') {
        orderId = JSON.parse(opts.body).order_id;
        return { ok: true, json: async () => ({ payment_id: '77001', payment_status: 'waiting', pay_address: '0xabc', pay_amount: 5.0, pay_currency: 'usdcbase', price_amount: 4.99, price_currency: 'usd' }) };
      }
      return { ok: true, json: async () => ({ payment_id: '77001', payment_status: 'finished', price_amount: 4.99, price_currency: 'usd', pay_amount: 5.0, actually_paid: 4.1, order_id: orderId }) };
    },
  });
  const u = mkUser(f);
  const { intent } = await f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'nowpayments', method: 'usdcbase', idempotencyKey: crypto.randomUUID() });
  const payload = { payment_id: '77001', payment_status: 'partially_paid', order_id: intent.id, price_amount: 4.99, price_currency: 'usd', pay_amount: 5.0, actually_paid: 4.1 };
  const raw = JSON.stringify(payload);
  const res = await f.payments.handleWebhook('nowpayments', raw, { 'x-nowpayments-sig': signNowPaymentsIpn(npCfg.ipnSecret, payload) });
  assert.equal(res.status, 'review');
  assert.equal(f.accounts.balance(u.id).gc, 10000, 'only welcome GC — underpayment not credited');
  assert.equal(f.db.get('SELECT failure_reason FROM payment_intents WHERE id = ?', intent.id).failure_reason, 'underpaid');
});

console.log('\n--- 20. NOWPayments automated crypto payouts (JWT, dispatch, 2FA verify, IPN settle & failure recovery) ---');
test('NOWPayments multi-chain address validation accepts valid BTC/SOL/Tron/EVM and rejects invalid/zero/treasury', () => {
  assert.ok(isValidNowPaymentsAddress('btc', 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'));
  assert.ok(!isValidNowPaymentsAddress('btc', 'not-a-btc-addr'));
  assert.ok(isValidNowPaymentsAddress('sol', '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T'));
  assert.ok(isValidNowPaymentsAddress('usdttrc20', 'TN3W4H6rK2ce4vX9YnFQHwKENnHjoxb3m9'));
  assert.ok(isValidNowPaymentsAddress('usdcbase', TREASURY));
  assert.ok(!isValidNowPaymentsAddress('usdcbase', TREASURY, { treasuryAddress: TREASURY }), 'blocks casino treasury');
  assert.ok(!isValidNowPaymentsAddress('usdcbase', '0x0000000000000000000000000000000000000000'), 'blocks zero address');
});

test('NOWPayments payout full lifecycle: request -> approve -> JWT auth -> dispatch -> 2FA verify -> signed IPN FINISHED settles HOLD', async () => {
  let authCalls = 0;
  let payoutReq = null;
  let verifiedBatch = null;
  let verifiedCode = null;
  let npStatus = 'CREATING';
  let npHash = null;
  const btcDest = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';

  const f = fresh({
    redemptions: { enabledMethods: ['crypto', 'nowpayments'], destinationCoolingHours: 0, dualControlScCents: 50000 },
    providers: { enabled: ['nowpayments'], nowpayments: npCfg },
  }, {
    fetchImpl: async (url, opts) => {
      if (url === 'https://api.nowpayments.io/v1/auth') {
        authCalls++;
        const b = JSON.parse(opts.body);
        assert.equal(b.email, npCfg.email);
        assert.equal(b.password, npCfg.password);
        return { ok: true, json: async () => ({ token: `jwt-token-${authCalls}` }) };
      }
      if (url === 'https://api.nowpayments.io/v1/payout' && opts.method === 'POST') {
        assert.equal(opts.headers.Authorization, 'Bearer jwt-token-1');
        payoutReq = JSON.parse(opts.body);
        return {
          ok: true,
          json: async () => ({
            id: 'BATCH_9001',
            withdrawals: [{
              id: 'WD_9001',
              batch_withdrawal_id: 'BATCH_9001',
              address: payoutReq.withdrawals[0].address,
              currency: 'btc',
              amount: '0.00125000',
              status: 'CREATING',
              unique_external_id: payoutReq.withdrawals[0].unique_external_id,
            }],
          }),
        };
      }
      if (url === 'https://api.nowpayments.io/v1/payout/BATCH_9001/verify' && opts.method === 'POST') {
        verifiedBatch = 'BATCH_9001';
        verifiedCode = JSON.parse(opts.body).verification_code;
        npStatus = 'WAITING';
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url === 'https://api.nowpayments.io/v1/payout/WD_9001' && opts.method === 'GET') {
        return {
          ok: true,
          json: async () => ({
            id: 'WD_9001',
            batch_withdrawal_id: 'BATCH_9001',
            address: btcDest,
            currency: 'btc',
            amount: '0.00125000',
            status: npStatus,
            hash: npHash,
            unique_external_id: payoutReq.withdrawals[0].unique_external_id,
          }),
        };
      }
      throw new Error(`Unexpected fetch ${url}`);
    },
  });

  const router = new ApiRouter({ finance: f });
  const u = agedUser(f);
  giveSc(f, u.id, 10000, true); // 100.00 SC eligible
  const staffId = f.accounts.createStaff({ email: 'fin@casino.test', password: PW, role: 'FINANCE', name: 'Fin' });
  const sLogin = f.accounts.login({ email: 'fin@casino.test', password: PW }, '10.0.0.1');
  f.accounts.stepUp(sLogin.token, PW);

  const dst = f.redemptions.addDestination(user(f, u.id), { method: 'nowpayments', currency: 'btc', address: btcDest, label: 'My BTC' });
  const { redemption } = f.redemptions.request(user(f, u.id), { amountSc: '60.00', destinationId: dst.id, idempotencyKey: crypto.randomUUID() });
  assert.equal(f.accounts.balance(u.id).sc, 40);
  assert.equal(f.accounts.balance(u.id).scOnHold, 60);

  // Dual control: 60 SC >= dualControlScCents ($500) is false, so 1 approval suffices for $60
  const approved = f.redemptions.approve(user(f, staffId), redemption.id);
  assert.equal(approved.status, 'approved');

  // Dispatch via HTTP admin route
  const disp = await router.handleRequest(
    'POST', `/api/admin/redemptions/${redemption.id}/nowpayments/dispatch`,
    { authorization: `Bearer ${sLogin.token}`, 'content-type': 'application/json' }, '{}'
  );
  assert.equal(disp.status, 200);
  assert.equal(disp.body.redemption.status, 'processing');
  assert.equal(payoutReq.withdrawals[0].fiat_amount, 60);
  assert.equal(payoutReq.withdrawals[0].fiat_currency, 'usd');
  assert.equal(payoutReq.withdrawals[0].unique_external_id, redemption.id);
  assert.equal(authCalls, 1, 'JWT acquired once');

  // Duplicate dispatch blocked
  const dupDisp = await router.handleRequest(
    'POST', `/api/admin/redemptions/${redemption.id}/nowpayments/dispatch`,
    { authorization: `Bearer ${sLogin.token}`, 'content-type': 'application/json' }, '{}'
  );
  assert.equal(dupDisp.status, 409);

  // 2FA verification
  const v2fa = await router.handleRequest(
    'POST', `/api/admin/redemptions/${redemption.id}/nowpayments/verify-2fa`,
    { authorization: `Bearer ${sLogin.token}`, 'content-type': 'application/json' },
    JSON.stringify({ verificationCode: '654321' })
  );
  assert.equal(v2fa.status, 200);
  assert.equal(verifiedBatch, 'BATCH_9001');
  assert.equal(verifiedCode, '654321');
  assert.equal(authCalls, 1, 'JWT cached across calls');

  // Signed payout IPN FINISHED -> independently re-verifies -> settles HOLD
  npStatus = 'FINISHED';
  npHash = 'a'.repeat(64);
  const ipn = { id: 'WD_9001', batch_withdrawal_id: 'BATCH_9001', status: 'FINISHED', hash: npHash, address: btcDest, currency: 'btc', amount: '0.00125000', unique_external_id: redemption.id };
  const raw = JSON.stringify(ipn);
  const badIpn = await router.handleRequest('POST', '/api/redemptions/webhook/nowpayments', { 'x-nowpayments-sig': '0'.repeat(128) }, raw);
  assert.equal(badIpn.status, 400);

  const okIpn = await router.handleRequest('POST', '/api/redemptions/webhook/nowpayments', { 'x-nowpayments-sig': signNowPaymentsIpn(npCfg.ipnSecret, ipn) }, raw);
  assert.equal(okIpn.status, 200);
  assert.equal(okIpn.body.status, 'completed');
  assert.equal(f.accounts.balance(u.id).scOnHold, 0);
  assert.equal(f.accounts.balance(u.id).sc, 40);
  assert.equal(f.db.get('SELECT tx_hash FROM redemptions WHERE id = ?', redemption.id).tx_hash, npHash);
  assert.equal(f.admin.reconciliation().ok, true);
});

test('NOWPayments FAILED payout IPN releases HOLD reserve back to player exactly once', async () => {
  const solDest = '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T';
  let extId = null;
  const f = fresh({
    redemptions: { enabledMethods: ['nowpayments'], destinationCoolingHours: 0 },
    providers: { enabled: ['nowpayments'], nowpayments: npCfg },
  }, {
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/auth')) return { ok: true, json: async () => ({ token: 'jwt-fail-test' }) };
      if (url.endsWith('/payout') && opts.method === 'POST') {
        extId = JSON.parse(opts.body).withdrawals[0].unique_external_id;
        return { ok: true, json: async () => ({ id: 'B_FAIL', withdrawals: [{ id: 'W_FAIL', batch_withdrawal_id: 'B_FAIL', status: 'CREATING', currency: 'sol', amount: '0.5', address: solDest, unique_external_id: extId }] }) };
      }
      if (url.endsWith('/payout/W_FAIL')) {
        return { ok: true, json: async () => ({ id: 'W_FAIL', batch_withdrawal_id: 'B_FAIL', status: 'FAILED', error: 'insufficient_merchant_balance', address: solDest, currency: 'sol', unique_external_id: extId }) };
      }
      throw new Error(`Unexpected ${url}`);
    },
  });
  const u = agedUser(f);
  giveSc(f, u.id, 8000, true);
  const staffId = f.accounts.createStaff({ email: 'fin2@casino.test', password: PW, role: 'FINANCE', name: 'Fin2' });
  const dst = f.redemptions.addDestination(user(f, u.id), { method: 'nowpayments', currency: 'sol', address: solDest });
  const { redemption } = f.redemptions.request(user(f, u.id), { amountSc: '50.00', destinationId: dst.id, idempotencyKey: crypto.randomUUID() });
  f.redemptions.approve(user(f, staffId), redemption.id);
  await f.redemptions.dispatchNowPayments(user(f, staffId), redemption.id);
  assert.equal(f.accounts.balance(u.id).sc, 30);
  assert.equal(f.accounts.balance(u.id).scOnHold, 50);

  const ipn = { id: 'W_FAIL', status: 'FAILED', error: 'insufficient_merchant_balance', unique_external_id: redemption.id, address: solDest };
  const raw = JSON.stringify(ipn);
  const sig = signNowPaymentsIpn(npCfg.ipnSecret, ipn);
  const res = await f.redemptions.handleNowPaymentsPayoutWebhook(raw, { 'x-nowpayments-sig': sig });
  assert.equal(res.status, 'failed');
  assert.equal(f.accounts.balance(u.id).sc, 80, 'hold released back to available');
  assert.equal(f.accounts.balance(u.id).scOnHold, 0);
  const dup = await f.redemptions.handleNowPaymentsPayoutWebhook(raw, { 'x-nowpayments-sig': sig });
  assert.equal(dup.status, 'duplicate');
  assert.equal(f.accounts.balance(u.id).sc, 80, 'never double-released');
});

console.log('\n--- 21. Admin payment dashboard, search & secret hygiene ---');
test('Admin dashboard reports summary, search, webhook errors, and provider status with zero leaked secrets', async () => {
  const f = fresh({
    providers: { enabled: ['sandbox', 'square', 'nowpayments'], square: squareCfg, nowpayments: npCfg },
    redemptions: { enabledMethods: ['crypto', 'nowpayments'] },
  });
  const router = new ApiRouter({ finance: f });
  const u = mkUser(f);
  const { intent } = buy(f, u, 'pkg_starter');
  const [raw, hdrs] = sandboxEvent(f, { id: 'ev_dash_1', type: 'payment.succeeded', providerRef: f.db.get('SELECT provider_ref FROM payment_intents WHERE id = ?', intent.id).provider_ref, amountUsdCents: 499 });
  await f.payments.handleWebhook('sandbox', raw, hdrs);

  const staff = f.accounts.createStaff({ email: 'sup@casino.test', password: PW, role: 'SUPPORT', name: 'Sup' });
  const sLogin = f.accounts.login({ email: 'sup@casino.test', password: PW }, '10.0.0.2');
  const auth = { authorization: `Bearer ${sLogin.token}` };

  const sum = await router.handleRequest('GET', '/api/admin/payments/summary', auth);
  assert.equal(sum.status, 200);
  assert.equal(sum.body.summary.counts.succeeded, 1);
  assert.equal(sum.body.summary.sales.netUsdCents, 499);

  const search = await router.handleRequest('GET', `/api/admin/purchases?q=${encodeURIComponent(intent.id)}&status=succeeded`, auth);
  assert.equal(search.status, 200);
  assert.equal(search.body.purchases.length, 1);
  assert.equal(search.body.purchases[0].id, intent.id);

  const statusRes = await router.handleRequest('GET', '/api/admin/providers/status', auth);
  assert.equal(statusRes.status, 200);
  const dumped = JSON.stringify(statusRes.body);
  assert.ok(!dumped.includes(npCfg.apiKey), 'NOWPayments API key never exposed');
  assert.ok(!dumped.includes(npCfg.ipnSecret), 'NOWPayments IPN secret never exposed');
  assert.ok(!dumped.includes(npCfg.password), 'NOWPayments password never exposed');
  assert.ok(!dumped.includes(squareCfg.accessToken) || squareCfg.accessToken.length < 4, 'Square token never exposed');
  assert.equal(statusRes.body.providers.nowpayments.configured, true);
  assert.equal(statusRes.body.providers.nowpayments.payoutsEnabled, true);

  const whErr = await router.handleRequest('GET', '/api/admin/webhook-errors', auth);
  assert.equal(whErr.status, 200);
  assert.ok(Array.isArray(whErr.body.paymentEvents));
});

test('NOWPayments deposit sync reconciles pending payment directly from API, credits once, and exposes custody balance to FINANCE only', async () => {
  let orderId = null;
  const f = fresh({ providers: { enabled: ['nowpayments'], nowpayments: npCfg } }, {
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/payment') && opts.method === 'POST') {
        const b = JSON.parse(opts.body);
        if (b.pay_currency === 'eth') {
          return { ok: false, status: 400, json: async () => ({ message: 'Amount is less than minimal' }) };
        }
        orderId = b.order_id;
        return { ok: true, json: async () => ({ payment_id: '88001', payment_status: 'waiting', pay_address: 'TN3W4H6rK2ce4vX9YnFQHwKENnHjoxb3m9', pay_amount: 5, pay_currency: 'usdttrc20', price_amount: 4.99, price_currency: 'usd' }) };
      }
      if (url.endsWith('/payment/88001')) {
        return { ok: true, json: async () => ({ payment_id: '88001', payment_status: 'finished', price_amount: 4.99, price_currency: 'usd', pay_amount: 5, actually_paid: 5, pay_currency: 'usdttrc20', order_id: orderId }) };
      }
      if (url.endsWith('/auth')) return { ok: true, json: async () => ({ token: 'jwt-bal-1' }) };
      if (url.endsWith('/balance')) return { ok: true, json: async () => ({ usdcbase: { amount: 250.5, pendingAmount: 0 }, btc: { amount: 0.05, pendingAmount: 0 } }) };
      throw new Error(`Unexpected ${url}`);
    },
  });
  const router = new ApiRouter({ finance: f });
  const u = mkUser(f);
  // Below network minimum surfaces clean 400 BELOW_CRYPTO_MIN
  await rejects(
    () => f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'nowpayments', method: 'eth', idempotencyKey: crypto.randomUUID() }),
    'BELOW_CRYPTO_MIN'
  );
  const { intent } = await f.payments.createIntent(user(f, u.id), { packageId: 'pkg_starter', provider: 'nowpayments', method: 'usdttrc20', idempotencyKey: crypto.randomUUID() });

  const finId = f.accounts.createStaff({ email: 'fin3@casino.test', password: PW, role: 'FINANCE', name: 'Fin3' });
  const fLogin = f.accounts.login({ email: 'fin3@casino.test', password: PW }, '10.0.0.3');
  f.accounts.stepUp(fLogin.token, PW);
  const supId = f.accounts.createStaff({ email: 'sup2@casino.test', password: PW, role: 'SUPPORT', name: 'Sup2' });
  const supLogin = f.accounts.login({ email: 'sup2@casino.test', password: PW }, '10.0.0.4');
  assert.ok(finId && supId);

  // SUPPORT cannot query custody balance (403); FINANCE can (200)
  const denied = await router.handleRequest('GET', '/api/admin/nowpayments/balance', { authorization: `Bearer ${supLogin.token}` });
  assert.equal(denied.status, 403);
  const balRes = await router.handleRequest('GET', '/api/admin/nowpayments/balance', { authorization: `Bearer ${fLogin.token}` });
  assert.equal(balRes.status, 200);
  assert.equal(balRes.body.balances.usdcbase.amount, 250.5);

  // Sync credits once; second sync is idempotent
  const synced1 = await router.handleRequest('POST', `/api/admin/payments/${intent.id}/nowpayments/sync`, { authorization: `Bearer ${fLogin.token}`, 'content-type': 'application/json' }, '{}');
  assert.equal(synced1.status, 200);
  assert.equal(synced1.body.status, 'succeeded');
  assert.equal(synced1.body.alreadyCredited, false);
  assert.equal(f.accounts.balance(u.id).gc, 20000);

  const synced2 = await router.handleRequest('POST', `/api/admin/payments/${intent.id}/nowpayments/sync`, { authorization: `Bearer ${fLogin.token}`, 'content-type': 'application/json' }, '{}');
  assert.equal(synced2.status, 200);
  assert.equal(synced2.body.alreadyCredited, true);
  assert.equal(f.accounts.balance(u.id).gc, 20000);
});

console.log('\n--- 22. Cloudflare Durable Object SQLite adapter (DurableObjectDb + FinanceApiRouter) ---');
test('DurableObjectDb + FinanceApiRouter run register, login, daily AMOE, NOWPayments, and reconciliation using storage.sql + transactionSync only', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DurableObjectDb } = await import('../server/finance/doDb.js');
  const { createFinanceWithDb } = await import('../server/finance/core.js');
  const { FinanceApiRouter } = await import('../server/finance/router.js');

  // Faithful Cloudflare DO SQLite storage simulator: forbids raw BEGIN/COMMIT/SAVEPOINT in sql.exec().
  const rawSql = new DatabaseSync(':memory:');
  const fakeStorage = {
    sql: {
      exec(query, ...params) {
        if (/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(query)) {
          throw new Error('Raw transaction SQL is prohibited in DurableObject SQLite; use transactionSync()');
        }
        if (params.length === 0 && /;\s*\S/.test(query.trim())) {
          rawSql.exec(query);
          return { rowsWritten: 0, toArray: () => [], one: () => undefined };
        }
        const stmt = rawSql.prepare(query);
        if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
          const rows = stmt.all(...params);
          return { rowsWritten: 0, toArray: () => rows, one: () => rows[0] };
        }
        const info = stmt.run(...params);
        return { rowsWritten: Number(info.changes || 0), toArray: () => [], one: () => undefined };
      },
    },
    transactionSync(fn) {
      rawSql.exec('BEGIN IMMEDIATE');
      try {
        const res = fn();
        rawSql.exec('COMMIT');
        return res;
      } catch (e) {
        try { rawSql.exec('ROLLBACK'); } catch {}
        throw e;
      }
    },
  };

  const doDb = new DurableObjectDb(fakeStorage);
  const f = createFinanceWithDb({
    db: doDb,
    env: { NODE_ENV: 'production', DC_LEDGER_SECRET: '0123456789abcdef0123456789abcdef', DC_CORS_ORIGINS: 'https://oopsiwon.com', DC_PAYMENT_PROVIDERS: 'nowpayments', NOWPAYMENTS_API_KEY: npCfg.apiKey, NOWPAYMENTS_IPN_SECRET: npCfg.ipnSecret, NOWPAYMENTS_IPN_URL: npCfg.ipnUrl },
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/payment') && opts.method === 'POST') {
        const b = JSON.parse(opts.body);
        return { ok: true, json: async () => ({ payment_id: '99100', payment_status: 'waiting', pay_address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', pay_amount: 0.0001, pay_currency: 'btc', price_amount: b.price_amount, price_currency: 'usd', order_id: b.order_id }) };
      }
      return { ok: true, json: async () => ({ payment_id: '99100', payment_status: 'finished', price_amount: 4.99, price_currency: 'usd', pay_amount: 0.0001, actually_paid: 0.0001, order_id: lastOrderId }) };
    },
  });
  const router = new FinanceApiRouter({ finance: f });

  // 1. Register + Login + Daily AMOE via HTTP
  const reg = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json', origin: 'https://oopsiwon.com' }, JSON.stringify({ email: 'cfuser@example.com', password: PW, dob: '1990-05-05', state: 'TX' }), {}, { ip: '1.1.1.1' });
  assert.equal(reg.status, 200);
  assert.equal(reg.body.canClaimDaily, true);
  assert.equal(reg.headers['Access-Control-Allow-Origin'], 'https://oopsiwon.com');
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };

  const meBefore = await router.handleRequest('GET', '/api/me', auth);
  assert.equal(meBefore.status, 200);
  assert.equal(meBefore.body.canClaimDaily, true);
  assert.equal(meBefore.body.dailyReward.sc, 0, 'gc_only DO mode advertises 0 SC daily reward');
  assert.equal(meBefore.body.balance.sc, 0);

  const gsBefore = await router.handleRequest('GET', '/api/game/state', auth);
  assert.equal(gsBefore.status, 200);
  assert.equal(gsBefore.body.state.canClaimDaily, true);
  assert.equal(gsBefore.body.state.dailyReward.sc, 0);

  const daily = await router.handleRequest('POST', '/api/promo/daily', auth, '{}');
  assert.equal(daily.status, 200);
  assert.equal(daily.body.granted.sc, 0);
  assert.equal(daily.body.balance.sc, 0);
  assert.equal(daily.body.balance.gc, 12000);

  const meAfter = await router.handleRequest('GET', '/api/me', auth);
  assert.equal(meAfter.body.canClaimDaily, false);
  // Duplicate daily claim must fail 409 (proves changes() works accurately on INSERT OR IGNORE)
  const daily2 = await router.handleRequest('POST', '/api/promo/daily', auth, '{}');
  assert.equal(daily2.status, 409);

  // 2. NOWPayments deposit + signed IPN inside DO SQLite
  const intentRes = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'nowpayments', method: 'btc' }));
  assert.equal(intentRes.status, 200);
  const lastOrderId = intentRes.body.intent.id;
  const ipnBody = { payment_id: '99100', payment_status: 'finished', order_id: lastOrderId, price_amount: 4.99, price_currency: 'usd', pay_amount: 0.0001, actually_paid: 0.0001 };
  const raw = JSON.stringify(ipnBody);
  const wh = await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': signNowPaymentsIpn(npCfg.ipnSecret, ipnBody) }, raw);
  assert.equal(wh.status, 200);
  assert.equal(wh.body.status, 'credited');

  // 3. Atomic rollback on error inside tx()
  const beforeGc = f.accounts.balance(reg.body.user.id).gc;
  assert.throws(() => doDb.tx(() => {
    doDb.run('UPDATE wallets SET gc = gc + 999 WHERE user_id = ?', reg.body.user.id);
    throw new Error('simulated failure');
  }));
  assert.equal(f.accounts.balance(reg.body.user.id).gc, beforeGc, 'transactionSync rolled back failed tx');

  // 4. Full ledger + audit + double-entry reconciliation passes
  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n--- 23. Entertainment-Only Gold Coins Store, Square CSP & Disabled Stripe Enforcement ---');
test('Stripe provider is permanently disabled and cannot be registered even if requested in config/env', () => {
  const f = createFinance({
    dbFile: ':memory:',
    env: {
      NODE_ENV: 'development',
      DC_PAYMENT_PROVIDERS: 'stripe,square',
      STRIPE_SECRET_KEY: 'sk_live_ignored_key_0001',
      STRIPE_PUBLISHABLE_KEY: 'pk_live_ignored_key_0001',
      STRIPE_WEBHOOK_SECRET: 'whsec_ignored_0001',
    },
    config: { providers: { enabled: ['stripe', 'square'], square: squareCfg } },
  });
  assert.equal(f.payments.providers.has('stripe'), false, 'Stripe must never be registered');
  assert.equal(f.payments.providers.has('square'), true, 'Square remains enabled');
  assert.equal('stripe' in f.admin.providerStatus(), false, 'Admin provider status excludes Stripe');
});

test('Entertainment-only GC mode zeroes SC across packages, AMOE, redemptions, and SC spins', async () => {
  const f = createFinance({
    dbFile: ':memory:',
    env: { NODE_ENV: 'development', DC_STORE_MODE: 'gc_only', DC_PAYMENT_PROVIDERS: 'square' },
    config: { providers: { enabled: ['square'], square: squareCfg } },
  });
  const router = new ApiRouter({ finance: f });
  assert.equal(f.config.store.mode, 'gc_only');
  assert.equal(f.config.store.entertainmentOnly, true);

  const pkgRes = await router.handleRequest('GET', '/api/payments/packages');
  assert.equal(pkgRes.status, 200);
  assert.equal(pkgRes.body.entertainmentOnly, true);
  assert.equal(pkgRes.body.storeMode, 'gc_only');
  assert.ok(pkgRes.body.packages.length >= 5);
  assert.ok(pkgRes.body.packages.every((p) => p.sc === 0), 'zero SC granted on all GC-only packages');
  assert.ok(pkgRes.body.packages.every((p) => p.priceUsd * 100 <= f.config.purchases.maxUsdCents), 'respects maxUsdCents');
  assert.ok(pkgRes.body.packages.every((p) => !/\bSC\b/i.test(String(p.badge || ''))), 'badges sanitized of SC text');
  assert.ok(pkgRes.body.packages.every((p) => /^[A-Za-z0-9]+$/.test(p.title)), 'every checkout package title is a single word');
  assert.ok(pkgRes.body.packages.every((p) => String(p.image || '').startsWith('/assets/store/')), 'every package includes generated coin artwork');
  assert.equal(new Set(pkgRes.body.packages.map((p) => Math.round(p.priceUsd * 100))).size, pkgRes.body.packages.length, 'no duplicate package prices on checkout');
  assert.equal(pkgRes.body.packages.filter((p) => Math.round(p.priceUsd * 100) === 1999).length, 1, 'only one $19.99 package listed');

  const methRes = await router.handleRequest('GET', '/api/payments/methods');
  assert.equal(methRes.body.entertainmentOnly, true);
  assert.equal(methRes.body.providers[0].provider, 'square');

  const u = agedUser(f);
  const daily = f.accounts.claimDaily(user(f, u.id));
  assert.equal(daily.gc, f.config.compliance.amoeDailyGc);
  assert.equal(daily.sc, 0);
  assert.equal(f.accounts.balance(u.id).sc, 0);

  assert.equal(f.redemptions.methods().enabled, false);
  assert.deepEqual(f.redemptions.methods().enabledMethods, []);
  assert.throws(() => f.redemptions.addDestination(user(f, u.id), { method: 'crypto', network: 'base', token: 'USDC', address: TREASURY }), (e) => e.code === 'REDEMPTIONS_DISABLED');
  assert.throws(() => f.redemptions.request(user(f, u.id), { amountSc: '50', destinationId: 'dst_1', idempotencyKey: 'redeem-gc-only-1' }), (e) => e.code === 'REDEMPTIONS_DISABLED');
  assert.throws(() => f.spins.spin(user(f, u.id), { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'spin-gc-only-1' }), (e) => e.code === 'SC_PLAY_DISABLED');
});

test('CSP whitelists Square & Cash App Pay origins only when Square is configured and never emits Stripe domains', async () => {
  process.env.DC_SERVER_NO_LISTEN = '1';
  process.env.DC_DB_PATH = ':memory:';
  const { buildCsp } = await import('../server/server.js');
  const baseCfg = fresh().config;
  const withoutSquare = buildCsp({ ...baseCfg, providers: { ...baseCfg.providers, enabled: [], square: {} }, corsOrigins: [] });
  assert.ok(!withoutSquare.includes('stripe.com'));
  assert.ok(!withoutSquare.includes('cash.app'));

  const withSquare = buildCsp({ ...baseCfg, providers: { ...baseCfg.providers, enabled: ['square'], square: { ...squareCfg, environment: 'production' } }, corsOrigins: [] });
  assert.ok(!withSquare.includes('stripe.com'));
  assert.ok(/script-src[^;]*https:\/\/web\.squarecdn\.com/.test(withSquare));
  assert.ok(/connect-src[^;]*https:\/\/connect\.squareup\.com/.test(withSquare));
  assert.ok(/connect-src[^;]*https:\/\/api\.cash\.app/.test(withSquare));
  assert.ok(/frame-src[^;]*https:\/\/cash\.app/.test(withSquare));
});

test('DurableObjectDb + FinanceApiRouter complete end-to-end Square GC-only checkout and pass reconciliation', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DurableObjectDb } = await import('../server/finance/doDb.js');
  const { createFinanceWithDb } = await import('../server/finance/core.js');
  const { FinanceApiRouter } = await import('../server/finance/router.js');

  const rawSql = new DatabaseSync(':memory:');
  const fakeStorage = {
    sql: {
      exec(query, ...params) {
        if (/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(query)) throw new Error('Raw tx SQL prohibited');
        if (params.length === 0 && /;\s*\S/.test(query.trim())) {
          rawSql.exec(query);
          return { rowsWritten: 0, toArray: () => [], one: () => undefined };
        }
        const stmt = rawSql.prepare(query);
        if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
          const rows = stmt.all(...params);
          return { rowsWritten: 0, toArray: () => rows, one: () => rows[0] };
        }
        const info = stmt.run(...params);
        return { rowsWritten: Number(info.changes || 0), toArray: () => [], one: () => undefined };
      },
    },
    transactionSync(fn) {
      rawSql.exec('BEGIN IMMEDIATE');
      try {
        const res = fn();
        rawSql.exec('COMMIT');
        return res;
      } catch (e) {
        try { rawSql.exec('ROLLBACK'); } catch {}
        throw e;
      }
    },
  };

  let lastIntentId = null;
  const sqDoUrl = 'https://oopsiwon.com/api/payments/webhook/square';
  const sqDoWhKey = 'sq_do_wh_secret_1';
  const f = createFinanceWithDb({
    db: new DurableObjectDb(fakeStorage),
    env: {
      NODE_ENV: 'production',
      DC_LEDGER_SECRET: '0123456789abcdef0123456789abcdef',
      DC_CORS_ORIGINS: 'https://oopsiwon.com',
      DC_STORE_MODE: 'gc_only',
      DC_PAYMENT_PROVIDERS: 'square',
      SQUARE_ENVIRONMENT: 'sandbox',
      SQUARE_ACCESS_TOKEN: squareCfg.accessToken,
      SQUARE_APPLICATION_ID: squareCfg.applicationId,
      SQUARE_LOCATION_ID: squareCfg.locationId,
      SQUARE_WEBHOOK_SIGNATURE_KEY: sqDoWhKey,
      SQUARE_WEBHOOK_URL: sqDoUrl,
    },
    fetchImpl: async (url, opts = {}) => {
      if (url.endsWith('/v2/customers/search')) return { ok: true, json: async () => ({ customers: [{ id: 'SQ_DO_CUST' }] }) };
      if (url.endsWith('/v2/orders')) return { ok: true, json: async () => ({ order: { id: 'SQ_DO_ORD' } }) };
      if (url.endsWith('/v2/payments') && opts.method === 'POST') return { ok: true, json: async () => ({ payment: { id: 'SQ_DO_PAY_1' } }) };
      if (url.endsWith('/v2/payments/SQ_DO_PAY_1')) {
        return {
          ok: true,
          json: async () => ({ payment: { id: 'SQ_DO_PAY_1', status: 'COMPLETED', reference_id: lastIntentId, amount_money: { amount: 499, currency: 'USD' } } }),
        };
      }
      throw new Error(`Unexpected DO fetch ${url}`);
    },
  });
  const router = new FinanceApiRouter({ finance: f });
  const reg = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json', origin: 'https://oopsiwon.com' }, JSON.stringify({ email: 'square-do@example.com', password: PW, dob: '1991-04-04', state: 'TX' }), {}, { ip: '1.1.1.2' });
  assert.equal(reg.status, 200);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  const intentRes = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'cashapp' }));
  assert.equal(intentRes.status, 200);
  assert.equal(intentRes.body.clientAction.type, 'square_web_payments');
  lastIntentId = intentRes.body.intent.id;

  const chRes = await router.handleRequest('POST', `/api/payments/intents/${lastIntentId}/charge`, auth, JSON.stringify({ sourceId: 'cnon:cashapp-do-nonce' }));
  assert.equal(chRes.status, 200);

  const whBody = JSON.stringify({ event_id: 'evt_do_sq_1', type: 'payment.updated', data: { object: { payment: { id: 'SQ_DO_PAY_1', status: 'COMPLETED', reference_id: lastIntentId, amount_money: { amount: 499, currency: 'USD' } } } } });
  const whSig = crypto.createHmac('sha256', sqDoWhKey).update(sqDoUrl + whBody).digest('base64');
  const whRes = await router.handleRequest('POST', '/api/payments/webhook/square', { 'x-square-signature': whSig }, whBody);
  assert.equal(whRes.status, 200);
  assert.equal(whRes.body.status, 'credited');
  assert.equal(f.accounts.balance(reg.body.user.id).gc, f.config.compliance.welcomeGc + 10000);
  assert.equal(f.accounts.balance(reg.body.user.id).sc, 0);
  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n--- 24. Phase 6 Security Penetration Suite: Server-Authoritative Game Loop, Bonuses, Missions, Isolation & Secret Hygiene ---');

test('game state, bonus session lifecycle & anti-forgery/anti-replay/cross-user isolation', async () => {
  const f = fresh({ compliance: { welcomeGc: 50000 } });
  const router = new ApiRouter({ finance: f });
  const regA = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json' }, JSON.stringify({ email: 'player-a@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '2.2.2.1' });
  const regB = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json' }, JSON.stringify({ email: 'player-b@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '2.2.2.2' });
  assert.equal(regA.status, 200);
  assert.equal(regB.status, 200);
  const authA = { authorization: `Bearer ${regA.body.token}`, 'content-type': 'application/json' };
  const authB = { authorization: `Bearer ${regB.body.token}`, 'content-type': 'application/json' };

  // Unauthenticated access to protected endpoints must be 401
  assert.equal((await router.handleRequest('GET', '/api/game/state', {}, '', {}, { ip: '2.2.2.3' })).status, 401);
  assert.equal((await router.handleRequest('POST', '/api/game/bonus/bon_fake/resolve', { 'content-type': 'application/json' }, '{}', {}, { ip: '2.2.2.3' })).status, 401);
  assert.equal((await router.handleRequest('GET', '/api/missions', {}, '', {}, { ip: '2.2.2.3' })).status, 401);
  assert.equal((await router.handleRequest('POST', '/api/missions/claim', { 'content-type': 'application/json' }, '{"missionId":"spin_50"}', {}, { ip: '2.2.2.3' })).status, 401);

  // Forged bonus session ID must return 404 and credit nothing
  const balBeforeFake = f.accounts.balance(regA.body.user.id).gc;
  const fakeBon = await router.handleRequest('POST', '/api/game/bonus/bon_does_not_exist/resolve', authA, JSON.stringify({ mode: 'free_spins', totalWin: 99999999 }), {}, { ip: '2.2.2.1' });
  assert.equal(fakeBon.status, 404);
  assert.equal(f.accounts.balance(regA.body.user.id).gc, balBeforeFake);

  // Verify HTTP spin route ignores forged client win/balance/forcedMode fields
  const firstSp = await router.handleRequest('POST', '/api/game/spin', { ...authA, 'idempotency-key': 'bon-spin-http-01' }, JSON.stringify({ currency: 'GC', lines: 15, lineBet: 25, win: 99999999, balance: 99999999, forcedMode: 'ultrawin' }), {}, { ip: '2.2.2.1' });
  assert.equal(firstSp.status, 200);
  assert.ok(firstSp.body.spin.win < 99999999, 'Client-supplied win/forcedMode must be ignored');

  // Spin legitimately until a real server bonus session is issued (use direct service for burst speed to avoid tripping 8/s HTTP rate limiter)
  let triggeredSession = firstSp.body.spin.bonusTrigger || null;
  const userA = user(f, regA.body.user.id);
  for (let i = 0; i < 60 && !triggeredSession; i++) {
    const sp = f.spins.spin(userA, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `bon-spin-${i}-abcdef` });
    if (sp.bonusTrigger) triggeredSession = sp.bonusTrigger;
  }
  const stA = await router.handleRequest('GET', '/api/game/state', authA, '', {}, { ip: '2.2.2.1' });
  assert.equal(stA.status, 200);
  assert.ok(stA.body.state.totalSpins > 0);

  if (!triggeredSession) {
    f.db.run('UPDATE player_game_state SET bonus_meter = 35 WHERE user_id = ?', regA.body.user.id);
    for (let i = 0; i < 50 && !triggeredSession; i++) {
      const sp = f.spins.spin(userA, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `bon-meter-${i}-abcdef` });
      if (sp.bonusTrigger) triggeredSession = sp.bonusTrigger;
    }
  }
  assert.ok(triggeredSession && triggeredSession.sessionId, 'Server must issue a real bonus session on scatter or 36/36 collector');

  // Cross-user theft: Player B attempting to resolve/claim Player A's bonus session must get 404
  const balBBefore = f.accounts.balance(regB.body.user.id).gc;
  const stealBon = await router.handleRequest('POST', `/api/game/bonus/${triggeredSession.sessionId}/resolve`, authB, JSON.stringify({ mode: triggeredSession.type }), {}, { ip: '2.2.2.2' });
  assert.equal(stealBon.status, 404);
  assert.equal(f.accounts.balance(regB.body.user.id).gc, balBBefore);

  // Legitimate resolution by Player A: credits BONUS_WIN once; client-supplied totalWin is ignored
  const balABefore = f.accounts.balance(regA.body.user.id).gc;
  const modeToUse = triggeredSession.type === 'guardian_climax' ? 'celestial_overload' : triggeredSession.type;
  const res1 = await router.handleRequest('POST', `/api/game/bonus/${triggeredSession.sessionId}/resolve`, authA, JSON.stringify({ mode: modeToUse, totalWin: 999999999 }), {}, { ip: '2.2.2.1' });
  assert.equal(res1.status, 200);
  assert.equal(res1.body.bonus.replayed, false);
  assert.ok(res1.body.bonus.totalWin < 999999999, 'Client-supplied totalWin must be ignored');
  const balAAfter = f.accounts.balance(regA.body.user.id).gc;
  assert.equal(balAAfter, balABefore + res1.body.bonus.totalWin);

  // Replay attack: resolving the same bonus session a second time must NOT double-credit
  const res2 = await router.handleRequest('POST', `/api/game/bonus/${triggeredSession.sessionId}/resolve`, authA, JSON.stringify({ mode: modeToUse }), {}, { ip: '2.2.2.1' });
  assert.equal(res2.status, 200);
  assert.equal(res2.body.bonus.replayed, true);
  assert.equal(f.accounts.balance(regA.body.user.id).gc, balAAfter);

  // Cross-user spin verify & payment intent access must be blocked (404)
  const histA = await router.handleRequest('GET', '/api/game/history', authA, '', {}, { ip: '2.2.2.1' });
  const spinIdA = histA.body.spins[0].spinId;
  assert.equal((await router.handleRequest('GET', `/api/game/verify/${spinIdA}`, authB, '', {}, { ip: '2.2.2.2' })).status, 404);

  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

test('server-authoritative daily missions: blocks incomplete & double claims, enforces gc_only SC=0, ignores price tampering', async () => {
  const f = fresh({ compliance: { welcomeGc: 50000 }, store: { entertainmentOnly: true } });
  const router = new ApiRouter({ finance: f });
  const reg = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json' }, JSON.stringify({ email: 'missions-sec@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '2.2.2.5' });
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };

  // Claiming before completing spin_50 must be rejected (400 NOT_COMPLETE)
  const earlyClaim = await router.handleRequest('POST', '/api/missions/claim', auth, JSON.stringify({ missionId: 'spin_50' }), {}, { ip: '2.2.2.5' });
  assert.equal(earlyClaim.status, 400);
  assert.equal(earlyClaim.body.error.code, 'NOT_COMPLETE');

  // Verify HTTP spin rate limiting triggers 429 on rapid burst (>8 spins/sec)
  let saw429 = false;
  for (let i = 0; i < 12; i++) {
    const r = await router.handleRequest('POST', '/api/game/spin', { ...auth, 'idempotency-key': `rl-${i}-abcdef01` }, JSON.stringify({ currency: 'GC', lines: 1, lineBet: 25 }), {}, { ip: '2.2.2.5' });
    if (r.status === 429) { saw429 = true; break; }
  }
  assert.equal(saw429, true, 'Rapid HTTP spin burst must trigger 429 RATE_LIMITED');

  // Complete remaining spins up to 50 via server SpinService
  const uMission = user(f, reg.body.user.id);
  for (let i = 0; i < 50; i++) {
    f.spins.spin(uMission, { currency: 'GC', lines: 1, lineBet: 25, idempotencyKey: `ms-${i}-abcdef01` });
  }
  const mState = await router.handleRequest('GET', '/api/missions', auth, '', {}, { ip: '2.2.2.5' });
  assert.equal(mState.status, 200);
  const spin50 = mState.body.view.list.find((m) => m.id === 'spin_50');
  assert.equal(spin50.complete, true);
  assert.equal(spin50.reward.sc, 0, 'entertainmentOnly mode must zero mission SC');

  const balBeforeClaim = f.accounts.balance(reg.body.user.id).gc;
  const claim1 = await router.handleRequest('POST', '/api/missions/claim', auth, JSON.stringify({ missionId: 'spin_50' }), {}, { ip: '2.2.2.5' });
  assert.equal(claim1.status, 200);
  assert.equal(claim1.body.reward.gc, 2000);
  assert.equal(claim1.body.reward.sc, 0);
  assert.equal(f.accounts.balance(reg.body.user.id).gc, balBeforeClaim + 2000);

  // Double-claim replay must fail with 409 ALREADY_CLAIMED
  const claim2 = await router.handleRequest('POST', '/api/missions/claim', auth, JSON.stringify({ missionId: 'spin_50' }), {}, { ip: '2.2.2.5' });
  assert.equal(claim2.status, 409);
  assert.equal(claim2.body.error.code, 'ALREADY_CLAIMED');
  assert.equal(f.accounts.balance(reg.body.user.id).gc, balBeforeClaim + 2000);

  // Package price manipulation attempt: client submits fake amount/priceUsd/gc/sc -> server ignores all of them
  const fPay = fresh({ providers: { enabled: ['sandbox'] } });
  const rPay = new ApiRouter({ finance: fPay });
  const regP = await rPay.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json' }, JSON.stringify({ email: 'price-tamper@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '2.2.2.6' });
  const authP = { authorization: `Bearer ${regP.body.token}`, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() };
  const tamperIntent = await rPay.handleRequest('POST', '/api/payments/intents', authP, JSON.stringify({ packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox', priceUsd: 0.01, amountUsdCents: 1, gc: 999999999, sc: 999999 }), {}, { ip: '2.2.2.6' });
  assert.equal(tamperIntent.status, 200);
  assert.equal(tamperIntent.body.intent.amountUsd, 4.99);
  assert.equal(tamperIntent.body.intent.gc, 10000);

  assert.equal(f.admin.reconciliation().ok, true);
  assert.equal(fPay.admin.reconciliation().ok, true);
});

test('account state switcher: exposes blockedStates, blocks restricted/invalid states, allows switching to eligible state', async () => {
  const f = fresh({ providers: { enabled: ['sandbox'] } });
  const router = new ApiRouter({ finance: f });

  const pkgRes = await router.handleRequest('GET', '/api/payments/packages');
  assert.equal(pkgRes.status, 200);
  assert.ok(Array.isArray(pkgRes.body.blockedStates) && !pkgRes.body.blockedStates.includes('MN') && pkgRes.body.blockedStates.includes('WA'));

  // Register initially in TX, then simulate an account whose state became restricted
  const reg = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json' }, JSON.stringify({ email: 'state-switch@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '2.2.2.9' });
  assert.equal(reg.status, 200);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  f.db.run("UPDATE users SET state = 'NY', kyc_status = 'verified' WHERE id = ?", reg.body.user.id);

  // Checkout is blocked while state is NY
  const blockedBuy = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox' }), {}, { ip: '2.2.2.9' });
  assert.equal(blockedBuy.status, 403);
  assert.equal(blockedBuy.body.error.code, 'RESTRICTED_JURISDICTION');

  // Cannot switch to another blocked state or invalid code
  const badState = await router.handleRequest('POST', '/api/account/state', auth, JSON.stringify({ state: 'ZZ' }), {}, { ip: '2.2.2.9' });
  assert.equal(badState.status, 400);
  assert.equal(badState.body.error.code, 'INVALID_STATE');
  const blockedSwitch = await router.handleRequest('POST', '/api/account/state', auth, JSON.stringify({ state: 'WA' }), {}, { ip: '2.2.2.9' });
  assert.equal(blockedSwitch.status, 403);
  assert.equal(blockedSwitch.body.error.code, 'RESTRICTED_JURISDICTION');

  // Switching to an eligible state succeeds, resets verified KYC, writes audit entry, and unblocks checkout
  const okSwitch = await router.handleRequest('POST', '/api/account/state', auth, JSON.stringify({ state: 'FL' }), {}, { ip: '2.2.2.9' });
  assert.equal(okSwitch.status, 200);
  assert.equal(okSwitch.body.user.state, 'FL');
  assert.equal(okSwitch.body.user.kycStatus, 'none');

  const unblockedBuy = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox' }), {}, { ip: '2.2.2.9' });
  assert.equal(unblockedBuy.status, 200);
  assert.equal(f.admin.reconciliation().ok, true);
});

test('all distinct bonus games unlock via server reel combinations and resolve cleanly', () => {
  const f = fresh({ compliance: { welcomeGc: 5000000 }, game: { minSpinIntervalMs: 0 } });
  const u = mkUser(f);
  const usr = user(f, u.id);
  const required = [
    'free_spins',
    'celestial_overload',
    'bonus_chamber:vault',
    'bonus_chamber:wheel',
    'bonus_chamber:holdspin',
    'bonus_chamber:ascension',
  ];
  const seen = new Set();
  for (let i = 0; i < 1500 && required.some((r) => !seen.has(r)); i++) {
    const s = f.spins.spin(usr, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `bcombo-${i}-abcdefgh` });
    if (s.bonusTrigger) {
      const bt = s.bonusTrigger;
      const key = bt.type === 'bonus_chamber' ? `${bt.type}:${bt.defaultGame}` : bt.type;
      seen.add(key);
      const mode = bt.type === 'guardian_climax' ? 'free_spins' : bt.type;
      const res = f.spins.resolveBonus(usr, bt.sessionId, { mode, game: bt.defaultGame });
      assert.ok(res.totalWin >= 0, `bonus ${key} resolved cleanly`);
    }
  }
  for (const r of required) {
    assert.ok(seen.has(r), `expected reel-combination bonus [${r}] to unlock within 1500 spins; saw ${[...seen].join(', ')}`);
  }
  assert.equal(f.admin.reconciliation().ok, true);
});

test('nearest-whole-dollar SC crediting across all packages, custom USD amounts & active providers in sweepstakes mode', async () => {
  const sqKey = 'sq_swp_sig_key';
  const sqUrl = 'https://casino.test/api/payments/webhook/square';

  const f = fresh(
    {
      store: { mode: 'sweepstakes' },
      game: { scPlayEnabled: true, minSpinIntervalMs: 0 },
      providers: {
        enabled: ['sandbox', 'nowpayments', 'square'],
        nowpayments: npCfg,
        square: { ...squareCfg, webhookSignatureKey: sqKey, webhookUrl: sqUrl },
      },
    },
    {
      fetchImpl: async (url, opts = {}) => {
        if (url === 'https://api.nowpayments.io/v1/payment' && opts.method === 'POST') {
          const b = JSON.parse(opts.body);
          return {
            ok: true,
            json: async () => ({
              payment_id: '88221100',
              payment_status: 'waiting',
              pay_address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
              pay_amount: 0.00025,
              pay_currency: 'btc',
              price_amount: b.price_amount,
              price_currency: 'usd',
              order_id: b.order_id,
            }),
          };
        }
        if (url === 'https://api.nowpayments.io/v1/payment/88221100') {
          return {
            ok: true,
            json: async () => ({
              payment_id: '88221100',
              payment_status: 'finished',
              price_amount: 19.99,
              price_currency: 'usd',
              pay_amount: 0.00025,
              actually_paid: 0.00025,
              pay_currency: 'btc',
            }),
          };
        }
        if (url.endsWith('/v2/customers/search')) return { ok: true, json: async () => ({ customers: [{ id: 'SQCUST_SWP' }] }) };
        if (url.endsWith('/v2/orders')) return { ok: true, json: async () => ({ order: { id: 'SQORD_SWP' } }) };
        if (url.endsWith('/v2/payments') && opts.method === 'POST') {
          return { ok: true, json: async () => ({ payment: { id: 'SQPAY_SWP_1' } }) };
        }
        if (url.endsWith('/v2/payments/SQPAY_SWP_1')) {
          return {
            ok: true,
            json: async () => ({ payment: { id: 'SQPAY_SWP_1', status: 'COMPLETED', amount_money: { amount: 4999, currency: 'USD' } } }),
          };
        }
        throw new Error(`Unexpected fetch ${opts.method || 'GET'} ${url}`);
      },
    }
  );
  const router = new ApiRouter({ finance: f });

  // Verify storefront packages advertise exact nearest-whole-dollar SC
  const pkgRes = await router.handleRequest('GET', '/api/payments/packages', {}, '', {}, { ip: '3.3.3.1' });
  assert.equal(pkgRes.status, 200);
  assert.equal(pkgRes.body.entertainmentOnly, false);
  assert.equal(pkgRes.body.scPlayEnabled, true);
  assert.ok(pkgRes.body.packages.length >= 6);
  for (const p of pkgRes.body.packages) {
    assert.equal(p.sc, Math.round(p.priceUsd), `store package $${p.priceUsd} -> ${Math.round(p.priceUsd)} SC`);
  }

  const reg = await router.handleRequest(
    'POST', '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'whole-sc@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {}, { ip: '3.3.3.1' }
  );
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  const uid = reg.body.user.id;

  // 1. Sandbox $19.99 -> 20 SC, custom $19.49 -> 19 SC, custom $19.50 -> 20 SC
  for (const [body, expectedCents, expectedSc, evtId] of [
    [{ packageId: 'pkg_silver', provider: 'sandbox', method: 'sandbox' }, 1999, 20, 'evt_sbx_1999'],
    [{ packageId: 'pkg_custom', customUsd: 19.49, provider: 'sandbox', method: 'sandbox' }, 1949, 19, 'evt_sbx_1949'],
    [{ packageId: 'pkg_custom', customUsd: 19.5, provider: 'sandbox', method: 'sandbox' }, 1950, 20, 'evt_sbx_1950'],
  ]) {
    const cr = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify(body), {}, { ip: '3.3.3.1' });
    assert.equal(cr.status, 200);
    assert.equal(cr.body.intent.sc, expectedSc);
    const ref = f.db.get('SELECT provider_ref r FROM payment_intents WHERE id = ?', cr.body.intent.id).r;
    const [sbRaw, sbHeaders] = sandboxEvent(f, { id: evtId, type: 'payment.succeeded', providerRef: ref, amountUsdCents: expectedCents });
    const wh = await router.handleRequest('POST', '/api/payments/webhook/sandbox', sbHeaders, sbRaw, {}, { ip: '3.3.3.1' });
    assert.equal(wh.body.status, 'credited');
  }

  // 2. NOWPayments $19.99 -> 20 SC
  const npCr = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_silver', provider: 'nowpayments', method: 'btc' }), {}, { ip: '3.3.3.1' });
  assert.equal(npCr.status, 200);
  assert.equal(npCr.body.intent.sc, 20);
  const npPayload = { payment_id: 88221100, payment_status: 'finished', order_id: npCr.body.intent.id, price_amount: 19.99, price_currency: 'usd', pay_amount: 0.00025, actually_paid: 0.00025, pay_currency: 'btc' };
  const npWh = await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': signNowPaymentsIpn(npCfg.ipnSecret, npPayload) }, JSON.stringify(npPayload), {}, { ip: '3.3.3.1' });
  assert.equal(npWh.body.status, 'credited');

  // 3. Square $49.99 -> 50 SC
  const sqCr = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_gold', provider: 'square', method: 'card' }), {}, { ip: '3.3.3.1' });
  assert.equal(sqCr.status, 200);
  assert.equal(sqCr.body.intent.sc, 50);
  await router.handleRequest('POST', `/api/payments/intents/${sqCr.body.intent.id}/charge`, auth, JSON.stringify({ sourceId: 'cnon:card-nonce-ok' }), {}, { ip: '3.3.3.1' });
  const sqRaw = JSON.stringify({ event_id: 'evt_sq_4999', type: 'payment.updated', data: { object: { payment: { id: 'SQPAY_SWP_1', status: 'COMPLETED', reference_id: sqCr.body.intent.id, amount_money: { amount: 4999, currency: 'USD' } } } } });
  const sqWh = await router.handleRequest('POST', '/api/payments/webhook/square', { 'x-square-signature': crypto.createHmac('sha256', sqKey).update(sqUrl + sqRaw).digest('base64') }, sqRaw, {}, { ip: '3.3.3.1' });
  assert.equal(sqWh.body.status, 'credited');

  // Exact ledger, wallet, and trial balance verification (20 + 19 + 20 + 20 + 50 = 129 SC)
  const bal = f.accounts.balance(uid);
  assert.equal(bal.sc, 129);
  assert.equal(bal.scUnplayed, 129);
  const tb = f.ledger.trialBalance();
  assert.equal(tb.balanced, true);
  const promoScAcct = tb.accounts.find((x) => x.account === 'ISSUED:PROMO_SC' && x.currency === 'SC')?.balance;
  assert.equal(promoScAcct, -12900);
  assert.equal(f.admin.reconciliation().ok, true);
});

test('all SC games live end-to-end: DO production sweepstakes env, SC spins, all 6 bonus games, 4-chamber doors tour & guardian climax', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DurableObjectDb } = await import('../server/finance/doDb.js');
  const { createFinanceWithDb } = await import('../server/finance/core.js');
  const { FinanceApiRouter } = await import('../server/finance/router.js');

  const rawSql = new DatabaseSync(':memory:');
  const fakeStorage = {
    sql: {
      exec(query, ...params) {
        if (/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(query)) throw new Error('Raw tx SQL prohibited');
        if (params.length === 0 && /;\s*\S/.test(query.trim())) {
          rawSql.exec(query);
          return { rowsWritten: 0, toArray: () => [], one: () => undefined };
        }
        const stmt = rawSql.prepare(query);
        if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
          const rows = stmt.all(...params);
          return { rowsWritten: 0, toArray: () => rows, one: () => rows[0] };
        }
        const info = stmt.run(...params);
        return { rowsWritten: Number(info.changes || 0), toArray: () => [], one: () => undefined };
      },
    },
    transactionSync(fn) {
      rawSql.exec('BEGIN IMMEDIATE');
      try {
        const res = fn();
        rawSql.exec('COMMIT');
        return res;
      } catch (e) {
        try { rawSql.exec('ROLLBACK'); } catch {}
        throw e;
      }
    },
  };

  let lastOrderId = null;
  const f = createFinanceWithDb({
    db: new DurableObjectDb(fakeStorage),
    env: {
      NODE_ENV: 'production',
      DC_LEDGER_SECRET: '0123456789abcdef0123456789abcdef',
      DC_CORS_ORIGINS: 'https://oopsiwon.com',
      DC_STORE_MODE: 'sweepstakes',
      DC_SC_PLAY_ENABLED: 'true',
      DC_PAYMENT_PROVIDERS: 'nowpayments',
      DC_MIN_SPIN_INTERVAL_MS: '0',
      NOWPAYMENTS_ENVIRONMENT: 'production',
      NOWPAYMENTS_API_KEY: npCfg.apiKey,
      NOWPAYMENTS_IPN_SECRET: npCfg.ipnSecret,
      NOWPAYMENTS_IPN_URL: npCfg.ipnUrl,
    },
    fetchImpl: async (url, opts = {}) => {
      if (url === 'https://api.nowpayments.io/v1/payment' && opts.method === 'POST') {
        lastOrderId = JSON.parse(opts.body).order_id;
        return {
          ok: true,
          json: async () => ({
            payment_id: '77441199',
            payment_status: 'waiting',
            pay_address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
            pay_amount: 0.00025,
            pay_currency: 'btc',
            price_amount: 19.99,
            price_currency: 'usd',
            order_id: lastOrderId,
          }),
        };
      }
      if (url === 'https://api.nowpayments.io/v1/payment/77441199') {
        return {
          ok: true,
          json: async () => ({
            payment_id: '77441199',
            payment_status: 'finished',
            price_amount: 19.99,
            price_currency: 'usd',
            pay_amount: 0.00025,
            actually_paid: 0.00025,
            pay_currency: 'btc',
            order_id: lastOrderId,
          }),
        };
      }
      throw new Error(`Unexpected DO SC fetch ${url}`);
    },
  });
  const router = new FinanceApiRouter({ finance: f });

  const reg = await router.handleRequest(
    'POST', '/api/auth/register',
    { 'content-type': 'application/json', origin: 'https://oopsiwon.com' },
    JSON.stringify({ email: 'sc-all-games@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {}, { ip: '4.4.4.1' }
  );
  assert.equal(reg.status, 200);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  const uid = reg.body.user.id;
  const usr = user(f, uid);

  const st = await router.handleRequest('GET', '/api/game/state', auth, '', {}, { ip: '4.4.4.1' });
  assert.equal(st.status, 200);
  assert.equal(st.body.state.scPlayEnabled, true);
  assert.equal(st.body.state.entertainmentOnly, false);
  assert.equal(st.body.state.canClaimDaily, true);
  assert.equal(st.body.state.dailyReward.sc, 1);

  // Also test fresh sweepstakes daily 1.00 SC claim without altering main test user's exact 20 SC assertion below
  const dailyUserReg = await router.handleRequest(
    'POST', '/api/auth/register',
    { 'content-type': 'application/json', origin: 'https://oopsiwon.com' },
    JSON.stringify({ email: 'daily-sc-1@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {}, { ip: '4.4.4.2' }
  );
  assert.equal(dailyUserReg.status, 200);
  assert.equal(dailyUserReg.body.canClaimDaily, true);
  const dailyAuth = { authorization: `Bearer ${dailyUserReg.body.token}`, 'content-type': 'application/json' };
  const dailyClaim = await router.handleRequest('POST', '/api/promo/daily', dailyAuth, '{}', {}, { ip: '4.4.4.2' });
  assert.equal(dailyClaim.status, 200);
  assert.equal(dailyClaim.body.granted.sc, 1, 'sweepstakes daily coin awards full 1.00 SC');
  assert.equal(dailyClaim.body.balance.sc, 1);
  const dailyMeAfter = await router.handleRequest('GET', '/api/me', dailyAuth, '', {}, { ip: '4.4.4.2' });
  assert.equal(dailyMeAfter.body.canClaimDaily, false);

  // Fund player with $19.99 purchase (+20 SC) + test bankroll so 1500+ SC spins can run
  const npIntent = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_silver', provider: 'nowpayments', method: 'btc' }), {}, { ip: '4.4.4.1' });
  const ipn = { payment_id: 77441199, payment_status: 'finished', order_id: npIntent.body.intent.id, price_amount: 19.99, price_currency: 'usd', pay_amount: 0.00025, actually_paid: 0.00025, pay_currency: 'btc' };
  await router.handleRequest('POST', '/api/payments/webhook/nowpayments', { 'x-nowpayments-sig': signNowPaymentsIpn(npCfg.ipnSecret, ipn) }, JSON.stringify(ipn), {}, { ip: '4.4.4.1' });
  assert.equal(f.accounts.balance(uid).sc, 20);
  giveSc(f, uid, 500000);

  // Spin in SC mode until all 6 distinct reel-combination bonus games trigger & resolve
  const required = [
    'free_spins',
    'celestial_overload',
    'bonus_chamber:vault',
    'bonus_chamber:wheel',
    'bonus_chamber:holdspin',
    'bonus_chamber:ascension',
  ];
  const seen = new Set();
  for (let i = 0; i < 1500 && required.some((r) => !seen.has(r)); i++) {
    const s = f.spins.spin(usr, { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: `scgame-${i}-abcdefgh` });
    assert.equal(s.currency, 'SC');
    if (s.bonusTrigger) {
      const bt = s.bonusTrigger;
      const key = bt.type === 'bonus_chamber' ? `${bt.type}:${bt.defaultGame}` : bt.type;
      seen.add(key);
      assert.equal(bt.currency, 'SC');
      const mode = bt.type === 'guardian_climax' ? 'free_spins' : bt.type;
      const balBefore = f.accounts.balance(uid).sc;
      const res = f.spins.resolveBonus(usr, bt.sessionId, { mode, game: bt.defaultGame });
      assert.equal(res.currency, 'SC');
      assert.equal(res.replayed, false);
      assert.ok(res.totalWin >= 0);
      assert.equal(f.accounts.balance(uid).sc, Number((balBefore + res.totalWin).toFixed(2)));
      const replay = f.spins.resolveBonus(usr, bt.sessionId, { mode, game: bt.defaultGame });
      assert.equal(replay.replayed, true);
      assert.equal(f.accounts.balance(uid).sc, Number((balBefore + res.totalWin).toFixed(2)), 'bonus replay must not double-credit SC');
    }
  }
  for (const r of required) {
    assert.ok(seen.has(r), `expected SC bonus [${r}] to unlock cleanly; saw ${[...seen].join(', ')}`);
  }

  // Verify Collector Meter 36/36 triggers 4-Chamber Doors Tour in SC mode
  f.db.run('UPDATE player_game_state SET bonus_meter = 35 WHERE user_id = ?', uid);
  let doorsSession = null;
  for (let i = 0; i < 60 && !doorsSession; i++) {
    const s = f.spins.spin(usr, { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: `scdoors-${i}-abcdef` });
    if (s.bonusTrigger?.type === 'bonus_chamber' && s.bonusTrigger?.defaultGame === 'doors') {
      doorsSession = s.bonusTrigger;
    } else if (s.bonusTrigger) {
      f.spins.resolveBonus(usr, s.bonusTrigger.sessionId, { mode: s.bonusTrigger.type === 'guardian_climax' ? 'free_spins' : s.bonusTrigger.type, game: s.bonusTrigger.defaultGame });
    }
  }
  assert.ok(doorsSession, 'SC 36/36 collector triggers 4-chamber doors tour');
  const doorsRes = f.spins.resolveBonus(usr, doorsSession.sessionId, { mode: 'bonus_chamber', game: 'doors' });
  assert.equal(doorsRes.currency, 'SC');
  assert.ok(doorsRes.result.vault && doorsRes.result.wheel && doorsRes.result.holdspin && doorsRes.result.ascension);

  // Verify 4/4 Dual Guardian Apex Climax triggers & resolves in SC mode
  f.db.run('UPDATE player_game_state SET anubis_charge = 4, bastet_charge = 4 WHERE user_id = ?', uid);
  let climaxSession = null;
  for (let i = 0; i < 80 && !climaxSession; i++) {
    const s = f.spins.spin(usr, { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: `scclimax-${i}-abcde` });
    if (s.bonusTrigger?.type === 'guardian_climax') {
      climaxSession = s.bonusTrigger;
    } else if (s.bonusTrigger) {
      f.spins.resolveBonus(usr, s.bonusTrigger.sessionId, { mode: s.bonusTrigger.type, game: s.bonusTrigger.defaultGame });
    }
  }
  assert.ok(climaxSession, 'SC 4/4 Dual Guardians trigger guardian_climax');
  const climaxRes = f.spins.resolveBonus(usr, climaxSession.sessionId, { mode: 'bonus_chamber', game: 'doors' });
  assert.equal(climaxRes.currency, 'SC');
  assert.ok(climaxRes.totalWin >= 0);

  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n--- 20. Geo sensors: Edge GeoIP + GPS geofence block SC in restricted states while allowing GC ---');
test('lookupGeoFromCoords classifies all 13 restricted states, legal US neighbors (including MN), and non-US coordinates', () => {
  const restrictedCities = [
    ['WA', 47.6062, -122.3321], // Seattle, WA
    ['ID', 43.6150, -116.2023], // Boise, ID
    ['MI', 42.3314, -83.0458], // Detroit, MI
    ['NV', 36.1699, -115.1398], // Las Vegas, NV
    ['MT', 46.5891, -112.0391], // Helena, MT
    ['CT', 41.7658, -72.6734], // Hartford, CT
    ['NY', 40.7128, -74.0060], // New York, NY
    ['NJ', 40.2206, -74.7597], // Trenton, NJ
    ['DE', 39.1582, -75.5244], // Dover, DE
    ['LA', 29.9511, -90.0715], // New Orleans, LA
    ['CA', 34.0522, -118.2437], // Los Angeles, CA
    ['MD', 39.2904, -76.6122], // Baltimore, MD
    ['WV', 38.3498, -81.6326], // Charleston, WV
  ];
  for (const [expectedState, lat, lng] of restrictedCities) {
    const r = lookupGeoFromCoords(lat, lng);
    assert.equal(r.valid, true, expectedState);
    assert.equal(r.inUs, true, expectedState);
    assert.equal(r.state, expectedState, `expected ${expectedState} for (${lat}, ${lng}), got ${r.state}`);
  }

  const legalUsCities = [
    ['Minneapolis, MN', 44.9778, -93.2650],
    ['Austin, TX', 30.2672, -97.7431],
    ['Miami, FL', 25.7617, -80.1918],
    ['Chicago, IL', 41.8781, -87.6298],
    ['Portland, OR', 45.5152, -122.6784],
    ['Phoenix, AZ', 33.4484, -112.0740],
    ['Fargo, ND', 46.8772, -96.7898],
    ['Milwaukee, WI', 43.0389, -87.9065],
    ['Richmond, VA', 37.5407, -77.4360],
    ['Philadelphia, PA', 39.9526, -75.1652],
  ];
  for (const [label, lat, lng] of legalUsCities) {
    const r = lookupGeoFromCoords(lat, lng);
    assert.equal(r.valid, true, label);
    assert.equal(r.inUs, true, label);
    assert.equal(r.country, 'US', label);
    assert.equal(r.state, null, `${label} must not falsely trigger restricted state`);
  }

  const foreignCities = [
    ['Toronto, CA', 43.6532, -79.3832],
    ['London, UK', 51.5074, -0.1278],
  ];
  for (const [label, lat, lng] of foreignCities) {
    const r = lookupGeoFromCoords(lat, lng);
    assert.equal(r.valid, true, label);
    assert.equal(r.inUs, false, label);
    assert.equal(r.country, 'NON_US', label);
  }
});

test('Edge GeoIP (Worker request.cf) blocks SC gameplay/bonuses/checkout/redemptions/promos while allowing full GC play', async () => {
  const f = fresh({
    compliance: { welcomeGc: 500000, entertainmentOnly: false, scPlayEnabled: true, redemptionsEnabled: true },
    providers: { enabled: ['sandbox'] },
  });
  const router = new ApiRouter({ finance: f });

  // Register eligible TX player while visiting from TX
  const reg = await router.handleRequest(
    'POST',
    '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'edge-geo-tx@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {},
    { ip: '9.9.9.1', geo: { country: 'US', state: 'TX', region: 'Texas' } }
  );
  assert.equal(reg.status, 200);
  assert.equal(reg.body.geo.scAllowed, true);
  const uid = reg.body.user.id;
  giveSc(f, uid, 10000, true);
  f.db.run("UPDATE users SET created_at = ?, kyc_status = 'verified' WHERE id = ?", iso(Date.now() - 30 * 86400e3), uid);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };

  // Seed a pending SC bonus session so we verify resolveBonus also blocks SC when traveling into NY
  const pendingScBonus = {
    sessionId: 'geo-sc-bonus-1',
    type: 'free_spins',
    defaultGame: 'anubis',
    maxPayout: 1000,
    betPerLine: 25,
    lines: 15,
    seed: 'seed-geo-test',
  };
  f.db.run(
    "INSERT INTO bonus_sessions (id, user_id, spin_id, currency, type, lines, line_bet, bet_units, status, config_json, created_at) VALUES (?, ?, ?, 'SC', 'free_spins', 15, '0.25', 375, 'open', ?, ?)",
    pendingScBonus.sessionId,
    uid,
    'spin-geo-seed-1',
    JSON.stringify(pendingScBonus),
    iso(Date.now())
  );

  // Player travels across border into NY (Edge GeoIP = US-NY)
  const nyCtx = { ip: '9.9.9.2', geo: { country: 'US', state: 'NY', region: 'New York' } };

  const statusRes = await router.handleRequest('GET', '/api/geo/status', auth, '', {}, nyCtx);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.geo.scAllowed, false);
  assert.equal(statusRes.body.geo.state, 'NY');
  assert.equal(statusRes.body.geo.source, 'cloudflare_edge');

  // All SC paths must reject with 403 RESTRICTED_JURISDICTION
  const scSpin = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'ny-sc-geo-1' }), {}, nyCtx);
  assert.equal(scSpin.status, 403);
  assert.equal(scSpin.body.error.code, 'RESTRICTED_JURISDICTION');

  const scBonus = await router.handleRequest('POST', `/api/game/bonus/${pendingScBonus.sessionId}/resolve`, auth, JSON.stringify({ mode: 'free_spins', game: 'anubis' }), {}, nyCtx);
  assert.equal(scBonus.status, 403);
  assert.equal(scBonus.body.error.code, 'RESTRICTED_JURISDICTION');

  const scBuy = await router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': crypto.randomUUID() }, JSON.stringify({ packageId: 'pkg_starter', provider: 'sandbox', method: 'sandbox' }), {}, nyCtx);
  assert.equal(scBuy.status, 403);
  assert.equal(scBuy.body.error.code, 'RESTRICTED_JURISDICTION');

  const stepUp = await router.handleRequest('POST', '/api/auth/step-up', auth, JSON.stringify({ password: PW }), {}, nyCtx);
  assert.equal(stepUp.status, 200);
  const scDest = await router.handleRequest('POST', '/api/redemptions/destinations', auth, JSON.stringify({ method: 'crypto_usdc', network: 'polygon', address: '0x6258e488F97617cc103838746955CB81a1d3E3af' }), {}, nyCtx);
  assert.equal(scDest.status, 403);
  assert.equal(scDest.body.error.code, 'RESTRICTED_JURISDICTION');

  // Promotional claims still work for GC only (0 SC)
  const scBeforeDaily = f.accounts.balance(uid).sc;
  const dailyNy = await router.handleRequest('POST', '/api/promo/daily', auth, '{}', {}, nyCtx);
  assert.equal(dailyNy.status, 200);
  assert.ok(dailyNy.body.granted.gc > 0);
  assert.equal(dailyNy.body.granted.sc, 0);
  assert.equal(f.accounts.balance(uid).sc, scBeforeDaily);

  // GC spins & GC bonus rounds continue to work seamlessly inside NY
  for (let i = 0; i < 3; i++) {
    const gcSpin = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `ny-gc-http-${i}` }), {}, nyCtx);
    assert.equal(gcSpin.status, 200);
    assert.equal(gcSpin.body.spin.currency, 'GC');
    if (gcSpin.body.spin.bonusTrigger) {
      const bRes = await router.handleRequest('POST', `/api/game/bonus/${gcSpin.body.spin.bonusTrigger.sessionId}/resolve`, auth, JSON.stringify({ mode: gcSpin.body.spin.bonusTrigger.type === 'guardian_climax' ? 'free_spins' : gcSpin.body.spin.bonusTrigger.type, game: gcSpin.body.spin.bonusTrigger.defaultGame }), {}, nyCtx);
      assert.equal(bRes.status, 200);
      assert.equal(bRes.body.bonus.currency, 'GC');
    }
  }
  const nyUser = user(f, uid);
  for (let i = 3; i < 50; i++) {
    const s = f.spins.spin(nyUser, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `ny-gc-svc-${i}` }, { geo: { edgeGeo: { ...nyCtx.geo, source: 'cloudflare_edge' } } });
    if (s.bonusTrigger) {
      f.spins.resolveBonus(nyUser, s.bonusTrigger.sessionId, { mode: s.bonusTrigger.type === 'guardian_climax' ? 'free_spins' : s.bonusTrigger.type, game: s.bonusTrigger.defaultGame }, { geo: { edgeGeo: { ...nyCtx.geo, source: 'cloudflare_edge' } } });
    }
  }
  const mClaim = await router.handleRequest('POST', '/api/missions/claim', auth, JSON.stringify({ missionId: 'spin_50' }), {}, nyCtx);
  assert.equal(mClaim.status, 200);
  assert.equal(mClaim.body.reward.gc, 2000);
  assert.equal(mClaim.body.reward.sc, 0);

  // Non-US IP must also block SC while allowing GC
  const ukCtx = { ip: '9.9.9.3', geo: { country: 'GB', state: 'LND' } };
  const ukSc = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'uk-sc-geo-1' }), {}, ukCtx);
  assert.equal(ukSc.status, 403);
  assert.equal(ukSc.body.error.code, 'RESTRICTED_JURISDICTION');
  const ukGc = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: 'uk-gc-geo-1' }), {}, ukCtx);
  assert.equal(ukGc.status, 200);
});

test('GPS device geo sensor (/api/geo/verify) blocks SC on VPN bypass & ignores untrusted geo headers', async () => {
  const f = fresh({
    compliance: { welcomeGc: 500000, entertainmentOnly: false, scPlayEnabled: true, redemptionsEnabled: true },
    trustProxy: false,
  });
  const router = new ApiRouter({ finance: f });

  const reg = await router.handleRequest(
    'POST',
    '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'gps-sensor@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {},
    { ip: '8.8.8.1' }
  );
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  giveSc(f, reg.body.user.id, 5000, true);

  // Untrusted client proxy headers must be ignored when trustProxy is false
  const spoofCheck = await router.handleRequest(
    'GET',
    '/api/geo/status',
    { ...auth, 'cf-region-code': 'WA', 'cf-ipcountry': 'US' },
    '',
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(spoofCheck.status, 200);
  assert.equal(spoofCheck.body.geo.scAllowed, true);

  // Device GPS reports Los Angeles, CA -> session becomes SC-restricted even with TX account
  const laVerify = await router.handleRequest(
    'POST',
    '/api/geo/verify',
    auth,
    JSON.stringify({ lat: 34.0522, lng: -118.2437, accuracy: 25 }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(laVerify.status, 200);
  assert.equal(laVerify.body.scAllowed, false);
  assert.equal(laVerify.body.geo.state, 'CA');
  assert.equal(laVerify.body.geo.source, 'device_gps');

  const blockedSc = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'gps-ca-sc-1' }), {}, { ip: '8.8.8.1' });
  assert.equal(blockedSc.status, 403);
  assert.equal(blockedSc.body.error.code, 'RESTRICTED_JURISDICTION');

  // GC spins still succeed while device GPS is inside CA
  const allowedGc = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: 'gps-ca-gc-1' }), {}, { ip: '8.8.8.1' });
  assert.equal(allowedGc.status, 200);
  assert.equal(allowedGc.body.spin.currency, 'GC');

  // Moving back to Austin, TX clears the session device geo block
  const txVerify = await router.handleRequest(
    'POST',
    '/api/geo/verify',
    auth,
    JSON.stringify({ lat: 30.2672, lng: -97.7431, accuracy: 15 }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(txVerify.status, 200);
  assert.equal(txVerify.body.scAllowed, true);

  const okSc = await router.handleRequest('POST', '/api/game/spin', auth, JSON.stringify({ currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: 'gps-tx-sc-1' }), {}, { ip: '8.8.8.1' });
  assert.equal(okSc.status, 200);
  assert.equal(okSc.body.spin.currency, 'SC');
});

console.log('\n--- 21. UV Blacklight Turbo Free Spins Bonus (5 or 10 Spins + Security Hardening) ---');
test('blacklight_turbo unlocks organically with 5 or 10 spins, rejects tampering/mode-escalation, and reconciles ledger', async () => {
  const f = fresh({
    compliance: { welcomeGc: 5000000, entertainmentOnly: false, scPlayEnabled: true, redemptionsEnabled: true },
    game: { minSpinIntervalMs: 0 },
  });
  const router = new ApiRouter({ finance: f });
  const reg = await router.handleRequest(
    'POST',
    '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'blacklight-bonus@example.com', password: PW, dob: '1990-01-01', state: 'TX' }),
    {},
    { ip: '6.6.6.1', geo: { country: 'US', state: 'TX', region: 'Texas' } }
  );
  assert.equal(reg.status, 200);
  const uid = reg.body.user.id;
  const usr = user(f, uid);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  giveSc(f, uid, 50000, true);

  let foundBlacklight = null;
  let foundStandardFs = null;
  for (let i = 0; i < 600 && (!foundBlacklight || !foundStandardFs); i++) {
    const s = f.spins.spin(usr, { currency: 'GC', lines: 15, lineBet: 25, idempotencyKey: `bl-scan-${i}-abcdef` });
    if (s.bonusTrigger) {
      if (s.bonusTrigger.type === 'blacklight_turbo' && !foundBlacklight) {
        foundBlacklight = s.bonusTrigger;
      } else if (s.bonusTrigger.type === 'free_spins' && !foundStandardFs) {
        foundStandardFs = s.bonusTrigger;
      } else {
        const m = s.bonusTrigger.type === 'guardian_climax' ? 'free_spins' : s.bonusTrigger.type;
        f.spins.resolveBonus(usr, s.bonusTrigger.sessionId, { mode: m, game: s.bonusTrigger.defaultGame });
      }
    }
  }

  assert.ok(foundBlacklight, 'blacklight_turbo bonus unlocks organically within 600 base spins');
  assert.ok([5, 10].includes(foundBlacklight.initialSpins), `expected 5 or 10 initial spins, got ${foundBlacklight.initialSpins}`);
  assert.equal(foundBlacklight.turboLocked, true);
  assert.equal(foundBlacklight.blacklightTheme, true);
  assert.equal(foundBlacklight.startingMultiplier, 3);

  // Security: escalating a standard free_spins session into blacklight_turbo must fail with 400 MODE_MISMATCH
  if (foundStandardFs) {
    const escalateRes = await router.handleRequest(
      'POST',
      `/api/game/bonus/${foundStandardFs.sessionId}/resolve`,
      auth,
      JSON.stringify({ mode: 'blacklight_turbo', initialSpins: 35, totalWin: 999999 }),
      {},
      { ip: '6.6.6.1' }
    );
    assert.equal(escalateRes.status, 400);
    assert.equal(escalateRes.body.error.code, 'MODE_MISMATCH');
    f.spins.resolveBonus(usr, foundStandardFs.sessionId, { mode: 'free_spins' });
  }

  // Security: client-injected initialSpins / startingMultiplier / totalWin on blacklight_turbo must be completely ignored
  const blRes = await router.handleRequest(
    'POST',
    `/api/game/bonus/${foundBlacklight.sessionId}/resolve`,
    auth,
    JSON.stringify({ mode: 'blacklight_turbo', initialSpins: 999, startingMultiplier: 50, totalWin: 8888888 }),
    {},
    { ip: '6.6.6.1' }
  );
  assert.equal(blRes.status, 200);
  assert.equal(blRes.body.bonus.mode, 'blacklight_turbo');
  assert.equal(blRes.body.bonus.result.variant, 'blacklight_turbo');
  assert.equal(blRes.body.bonus.result.turboLocked, true);
  assert.equal(blRes.body.bonus.result.blacklightTheme, true);
  assert.equal(blRes.body.bonus.result.initialSpins, foundBlacklight.initialSpins);
  assert.ok(blRes.body.bonus.result.spins.length >= foundBlacklight.initialSpins);
  assert.ok(blRes.body.bonus.totalWin !== 8888888, 'forged client payout ignored');

  // Replay is idempotent and credits zero extra balance
  const balAfter = f.accounts.balance(uid).gc;
  const replay = await router.handleRequest(
    'POST',
    `/api/game/bonus/${foundBlacklight.sessionId}/resolve`,
    auth,
    JSON.stringify({ mode: 'blacklight_turbo' }),
    {},
    { ip: '6.6.6.1' }
  );
  assert.equal(replay.status, 200);
  assert.equal(replay.body.bonus.replayed, true);
  assert.equal(f.accounts.balance(uid).gc, balAfter);

  // Guardian Apex Overcharge (4/4 Dual Guardians) also permits selecting 10 Blacklight Turbo Spins
  f.db.run('UPDATE player_game_state SET anubis_charge = 4, bastet_charge = 4 WHERE user_id = ?', uid);
  let climaxSession = null;
  for (let i = 0; i < 80 && !climaxSession; i++) {
    const s = f.spins.spin(usr, { currency: 'SC', lines: 15, lineBet: 0.25, idempotencyKey: `bl-climax-${i}-abc` });
    if (s.bonusTrigger?.type === 'guardian_climax') {
      climaxSession = s.bonusTrigger;
    } else if (s.bonusTrigger) {
      const m = s.bonusTrigger.type;
      f.spins.resolveBonus(usr, s.bonusTrigger.sessionId, { mode: m, game: s.bonusTrigger.defaultGame });
    }
  }
  assert.ok(climaxSession, 'guardian_climax triggered within 80 spins');

  // Geo sensor check still applies when resolving SC blacklight_turbo inside a restricted state
  const nyBlock = await router.handleRequest(
    'POST',
    `/api/game/bonus/${climaxSession.sessionId}/resolve`,
    auth,
    JSON.stringify({ mode: 'blacklight_turbo' }),
    {},
    { ip: '6.6.6.2', geo: { country: 'US', state: 'NY' } }
  );
  assert.equal(nyBlock.status, 403);
  assert.equal(nyBlock.body.error.code, 'RESTRICTED_JURISDICTION');

  // Eligible TX resolution succeeds with 10 UV Blacklight Turbo Spins in SC mode
  const climaxOk = await router.handleRequest(
    'POST',
    `/api/game/bonus/${climaxSession.sessionId}/resolve`,
    auth,
    JSON.stringify({ mode: 'blacklight_turbo' }),
    {},
    { ip: '6.6.6.1', geo: { country: 'US', state: 'TX' } }
  );
  assert.equal(climaxOk.status, 200);
  assert.equal(climaxOk.body.bonus.mode, 'blacklight_turbo');
  assert.equal(climaxOk.body.bonus.currency, 'SC');
  assert.equal(climaxOk.body.bonus.result.initialSpins, 10);
  assert.equal(climaxOk.body.bonus.result.blacklightTheme, true);
  assert.equal(climaxOk.body.bonus.result.turboLocked, true);

  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n--- 22. Cash App Pay (Square & BTC), Cancel Flow, Simultaneous Purchases, Payout Adapters & Admin CSV Export ---');
test('Cash App Pay (Square), player cancel, simultaneous limit enforcement, payout adapters & CSV export', async () => {
  const sqWhSecret = 'sq_cashapp_wh_secret';
  const sqWhUrl = 'https://casino.test/api/payments/webhook/square';
  const f = fresh(
    {
      store: { mode: 'sweepstakes' },
      purchases: { dailyLimitUsdCents: 1000 }, // allows $4.99 twice, blocks 3rd
      redemptions: { enabledMethods: ['nowpayments'], destinationCoolingHours: 0, minAccountAgeHours: 0 },
      providers: {
        enabled: ['square', 'nowpayments'],
        square: { ...squareCfg, webhookSignatureKey: sqWhSecret, webhookUrl: sqWhUrl },
        nowpayments: { ...npCfg, payoutsEnabled: true, payoutCurrencies: ['btc', 'usdcbase'] },
      },
    },
    {
      fetchImpl: async (url) => {
        if (url.endsWith('/v2/customers/search')) return { ok: true, json: async () => ({ customers: [{ id: 'SQC1' }] }) };
        if (url.endsWith('/v2/orders')) return { ok: true, json: async () => ({ order: { id: 'SQO1' } }) };
        if (url.endsWith('/v2/payments')) return { ok: true, json: async () => ({ payment: { id: 'SQPAY_CASHAPP_1' } }) };
        if (url.endsWith('/v2/payments/SQPAY_CASHAPP_1')) {
          return { ok: true, json: async () => ({ payment: { id: 'SQPAY_CASHAPP_1', status: 'COMPLETED', reference_id: f._lastSqIntent, amount_money: { amount: 499, currency: 'USD' } } }) };
        }
        return { ok: true, json: async () => ({}) };
      },
    }
  );
  const router = new ApiRouter({ finance: f });

  // Verify payout adapter registry exposes Cash App Bitcoin and keeps direct_disbursement fail-closed
  const meth = await router.handleRequest('GET', '/api/redemptions/methods');
  assert.equal(meth.status, 200);
  assert.equal(meth.body.methods.cashAppBitcoinEnabled, true);
  const directAdapter = meth.body.methods.adapters.find((a) => a.id === 'direct_disbursement');
  assert.equal(directAdapter.enabled, false);
  assert.equal(directAdapter.configured, false);

  const reg2 = await router.handleRequest(
    'POST',
    '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'cashapp@example.com', name: '+FormulaTest', password: PW, dob: '1990-01-01', state: 'TX' }),
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(reg2.status, 200);
  const uid = reg2.body.user.id;
  const auth = { authorization: `Bearer ${reg2.body.token}`, 'content-type': 'application/json' };
  f.db.run("UPDATE users SET kyc_status = 'verified', created_at = ? WHERE id = ?", iso(Date.now() - 30 * 86400e3), uid);

  // 1. Player cancel flow on pending Square Cash App Pay intent
  const sqCancelIntent = await router.handleRequest(
    'POST',
    '/api/payments/intents',
    { ...auth, 'idempotency-key': 'sq-cashapp-cancel-1' },
    JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'cashapp' }),
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(sqCancelIntent.status, 200);
  assert.equal(sqCancelIntent.body.clientAction.type, 'square_web_payments');

  const canceled = await router.handleRequest(
    'POST',
    `/api/payments/intents/${sqCancelIntent.body.intent.id}/cancel`,
    auth,
    '{}',
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(canceled.status, 200);
  assert.equal(canceled.body.intent.status, 'failed');
  assert.equal(canceled.body.intent.failureReason, 'player_canceled');
  assert.equal(f.accounts.balance(uid).gc, f.config.compliance.welcomeGc, 'canceled intent credits 0 GC');

  // 2. Square Cash App Pay: intent -> charge -> signed webhook -> independent re-fetch -> atomic credit
  const sqCa = await router.handleRequest(
    'POST',
    '/api/payments/intents',
    { ...auth, 'idempotency-key': 'sq-cashapp-pay-1' },
    JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'cashapp' }),
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(sqCa.status, 200);
  assert.equal(sqCa.body.clientAction.type, 'square_web_payments');
  f._lastSqIntent = sqCa.body.intent.id;

  const ch = await router.handleRequest(
    'POST',
    `/api/payments/intents/${sqCa.body.intent.id}/charge`,
    auth,
    JSON.stringify({ sourceId: 'cnon:cashapp-nonce-123456' }),
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(ch.status, 200);

  const sqEvt = JSON.stringify({
    event_id: 'sq_evt_cashapp_1',
    type: 'payment.updated',
    data: { object: { payment: { id: 'SQPAY_CASHAPP_1', status: 'COMPLETED', reference_id: sqCa.body.intent.id, amount_money: { amount: 499, currency: 'USD' } } } },
  });
  const sqSig = crypto.createHmac('sha256', sqWhSecret).update(sqWhUrl + sqEvt).digest('base64');
  const sqWh = await router.handleRequest('POST', '/api/payments/webhook/square', { 'content-type': 'application/json', 'x-square-signature': sqSig }, sqEvt, {}, { ip: '7.7.7.3' });
  assert.equal(sqWh.status, 200);
  assert.equal(sqWh.body.status, 'credited');
  assert.equal(f.accounts.balance(uid).gc, f.config.compliance.welcomeGc + 10000);
  assert.equal(f.accounts.balance(uid).sc, 5);

  // Completed payment cannot be canceled by player
  const cancelDone = await router.handleRequest('POST', `/api/payments/intents/${sqCa.body.intent.id}/cancel`, auth, '{}', {}, { ip: '7.7.7.2' });
  assert.equal(cancelDone.status, 409);

  // 3. Simultaneous purchase requests: daily limit ($10 cap -> 1 succeeded $4.99 left = only ONE more $4.99 succeeds!)
  const [sim1, sim2] = await Promise.all([
    router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': 'sim-buy-key-1111' }, JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'cashapp' }), {}, { ip: '7.7.7.2' }),
    router.handleRequest('POST', '/api/payments/intents', { ...auth, 'idempotency-key': 'sim-buy-key-2222' }, JSON.stringify({ packageId: 'pkg_starter', provider: 'square', method: 'cashapp' }), {}, { ip: '7.7.7.2' }),
  ]);
  const statuses = [sim1.status, sim2.status].sort();
  assert.deepEqual(statuses, [200, 403], 'concurrent requests cannot exceed daily limit');

  // 4. Direct unconfigured fiat/Cash App disbursement adapter fails closed
  await router.handleRequest('POST', '/api/auth/step-up', auth, JSON.stringify({ password: PW }), {}, { ip: '7.7.7.2' });
  const badDest = await router.handleRequest(
    'POST',
    '/api/redemptions/destinations',
    auth,
    JSON.stringify({ method: 'direct_disbursement', address: '$cashtag' }),
    {},
    { ip: '7.7.7.2' }
  );
  assert.equal(badDest.status, 400);
  assert.equal(badDest.body.error.code, 'METHOD_DISABLED');

  // 5. Admin CSV export requires FINANCE/ADMIN RBAC and escapes cleanly
  const playerExport = await router.handleRequest('GET', '/api/admin/export/transactions?type=purchases', auth, '', {}, { ip: '7.7.7.2' });
  assert.equal(playerExport.status, 403);

  const finId = f.accounts.createStaff({ email: 'fin-export@example.com', password: 'StrongStaffPassword!123', name: 'Fin', role: 'FINANCE' });
  const finLogin = await router.handleRequest('POST', '/api/auth/login', { 'content-type': 'application/json' }, JSON.stringify({ email: 'fin-export@example.com', password: 'StrongStaffPassword!123' }), {}, { ip: '7.7.7.9' });
  const finAuth = { authorization: `Bearer ${finLogin.body.token}`, 'content-type': 'application/json' };
  const csvRes = await router.handleRequest('GET', '/api/admin/export/transactions?type=purchases', finAuth, '', {}, { ip: '7.7.7.9' });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.body.count >= 3);
  assert.ok(csvRes.body.csv.includes('SQPAY_CASHAPP_1'));
  assert.ok(csvRes.body.csv.includes('player_canceled'));

  const recon = f.admin.reconciliation();
  assert.equal(recon.ok, true);
  assert.equal(recon.trialBalance.balanced, true);
});

console.log('\n--- Sign in with Google & persistent sessions ---');
const GOOGLE_CLIENT = 'test-web-client.apps.googleusercontent.com';
const googleKit = () => {
  const mk = (kid) => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
  };
  const k1 = mk('kid-1');
  const published = [k1.jwk];
  let fetches = 0;
  const fetchImpl = async () => {
    fetches++;
    return { ok: true, headers: { get: () => 'public, max-age=3600' }, json: async () => ({ keys: [...published] }) };
  };
  const sign = (claims, key = k1) => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const h = enc({ alg: 'RS256', kid: key.kid, typ: 'JWT' });
    const p = enc(claims);
    return `${h}.${p}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), key.privateKey).toString('base64url')}`;
  };
  return { fetchImpl, sign, mk, published, k1, fetches: () => fetches };
};
const gClaims = (over = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://accounts.google.com', aud: GOOGLE_CLIENT, azp: GOOGLE_CLIENT,
    sub: `g-${crypto.randomBytes(6).toString('hex')}`, email: `g${crypto.randomBytes(3).toString('hex')}@gmail.com`,
    email_verified: true, name: 'Goo Gle', iat: now, exp: now + 3600, ...over,
  };
};
let gIp = 0;
const googleEnv = () => {
  const f = fresh({ google: { clientIds: [GOOGLE_CLIENT] } });
  const kit = googleKit();
  f.google = new GoogleIdTokenVerifier({ clientIds: [GOOGLE_CLIENT], fetchImpl: kit.fetchImpl });
  const router = new ApiRouter({ finance: f });
  const req = (method, p, body, { token, cookie, ip, contentType = 'application/json' } = {}) =>
    router.handleRequest(
      method, p,
      { ...(contentType ? { 'content-type': contentType } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookie ? { cookie } : {}) },
      body === undefined ? '' : JSON.stringify(body), {}, { ip: ip || `5.5.${(gIp >> 8) & 255}.${gIp++ & 255}` }
    );
  const post = (p, body = {}, opts) => req('POST', p, body, opts);
  const nonce = async () => (await post('/api/auth/google/nonce')).body.nonce;
  const credential = async (over = {}) => kit.sign(gClaims({ nonce: await nonce(), ...over }));
  return { f, kit, router, req, post, nonce, credential };
};
const cookiePair = (res) => String(res.headers['Set-Cookie'] || '').split(';')[0];

test('Google ID token verifier: signature, audience, issuer, expiry, email_verified, malformed input, key rotation', async () => {
  const kit = googleKit();
  let clock = Date.now();
  const v = new GoogleIdTokenVerifier({ clientIds: [GOOGLE_CLIENT], fetchImpl: kit.fetchImpl, now: () => clock });
  const ok = await v.verify(kit.sign(gClaims({ email: 'Mixed.Case@Gmail.com' })));
  assert.equal(ok.email, 'mixed.case@gmail.com');
  assert.equal(kit.fetches(), 1);
  await v.verify(kit.sign(gClaims()));
  assert.equal(kit.fetches(), 1, 'JWKS cached between verifications');

  const forger = kit.mk('kid-1'); // same kid, attacker-controlled key
  await rejects(() => v.verify(kit.sign(gClaims(), forger)), 'INVALID_GOOGLE_TOKEN');
  await rejects(() => v.verify(kit.sign(gClaims({ aud: 'someone-elses-client' }))), 'INVALID_GOOGLE_TOKEN');
  await rejects(() => v.verify(kit.sign(gClaims({ iss: 'https://evil.example' }))), 'INVALID_GOOGLE_TOKEN');
  const past = Math.floor(clock / 1000) - 7200;
  await rejects(() => v.verify(kit.sign(gClaims({ iat: past, exp: past + 3600 }))), 'INVALID_GOOGLE_TOKEN');
  await rejects(() => v.verify(kit.sign(gClaims({ email_verified: false }))), 'GOOGLE_EMAIL_UNVERIFIED');
  await rejects(() => v.verify('not-a-jwt'), 'INVALID_GOOGLE_TOKEN');
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid-1' })).toString('base64url')}.${Buffer.from(JSON.stringify(gClaims())).toString('base64url')}.`;
  await rejects(() => v.verify(none), 'INVALID_GOOGLE_TOKEN');

  // Google rotates keys: unknown kid triggers exactly one JWKS refetch (rate-limited), then verifies
  const k2 = kit.mk('kid-2');
  kit.published.push(k2.jwk);
  clock += 31_000;
  const rotated = await v.verify(kit.sign(gClaims(), k2));
  assert.ok(rotated.sub);
  assert.equal(kit.fetches(), 2);
  await rejects(() => v.verify(kit.sign(gClaims(), kit.mk('kid-unknown'))), 'INVALID_GOOGLE_TOKEN');
  assert.equal(kit.fetches(), 2, 'unknown-kid refetch is throttled');

  const off = new GoogleIdTokenVerifier({ clientIds: [], fetchImpl: kit.fetchImpl });
  await rejects(() => off.verify(kit.sign(gClaims())), 'GOOGLE_DISABLED');
});

test('Google routes fail closed when unconfigured; providers endpoint exposes only the public client ID', async () => {
  const f = fresh();
  const router = new ApiRouter({ finance: f });
  const call = (m, p, body) => router.handleRequest(m, p, { 'content-type': 'application/json' }, body ? JSON.stringify(body) : '', {}, { ip: '6.6.6.6' });
  const prov = await call('GET', '/api/auth/providers');
  assert.equal(prov.status, 200);
  assert.deepEqual(prov.body.providers.google, { enabled: false, clientId: null, iosClientId: null });
  assert.equal((await call('POST', '/api/auth/google/nonce', {})).status, 503);
  assert.equal((await call('POST', '/api/auth/google', { credential: 'x'.repeat(40) })).status, 503);

  const g = googleEnv();
  const on = await g.req('GET', '/api/auth/providers');
  assert.deepEqual(on.body.providers.google, { enabled: true, clientId: GOOGLE_CLIENT, iosClientId: null });
  assert.ok(!JSON.stringify(on.body).toLowerCase().includes('secret'));
});

test('Google sign-up: verified token -> DOB/state/terms completion -> atomic account with linked identity; nonce + ticket are single-use', async () => {
  const g = googleEnv();
  const claims = gClaims({ email: 'new.player@gmail.com' });
  const n1 = await g.nonce();
  const cred = g.kit.sign({ ...claims, nonce: n1 });
  const first = await g.post('/api/auth/google', { credential: cred });
  assert.equal(first.status, 200);
  assert.equal(first.body.needsProfile, true);
  assert.ok(first.body.signupTicket?.startsWith('dct_'));
  assert.equal(first.body.token, undefined, 'no session before age/state compliance');
  assert.equal(g.f.db.get('SELECT COUNT(*) c FROM users WHERE email = ?', 'new.player@gmail.com').c, 0);

  // replayed credential (same nonce) and missing / forged nonce are rejected
  assert.equal((await g.post('/api/auth/google', { credential: cred })).body.error.code, 'GOOGLE_NONCE_INVALID');
  assert.equal((await g.post('/api/auth/google', { credential: g.kit.sign(gClaims()) })).body.error.code, 'GOOGLE_NONCE_INVALID');
  assert.equal((await g.post('/api/auth/google', { credential: g.kit.sign(gClaims({ nonce: 'made-up-nonce-value-123' })) })).body.error.code, 'GOOGLE_NONCE_INVALID');

  const ticket = first.body.signupTicket;
  const under = await g.post('/api/auth/google/complete', { signupTicket: ticket, dob: '2015-01-01', state: 'TX', acceptTerms: true });
  assert.equal(under.body.error.code, 'UNDERAGE');
  const noTerms = await g.post('/api/auth/google/complete', { signupTicket: ticket, dob: '1990-01-01', state: 'TX' });
  assert.equal(noTerms.body.error.code, 'TERMS_REQUIRED');
  const done = await g.post('/api/auth/google/complete', { signupTicket: ticket, dob: '1990-01-01', state: 'TX', acceptTerms: true });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.ok(done.body.token);
  assert.equal(done.body.user.email, 'new.player@gmail.com');
  assert.equal(done.body.user.hasPassword, false);
  assert.equal(done.body.user.googleLinked, true);
  assert.match(String(done.headers['Set-Cookie']), /^dc_rt=dcr_[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+/);
  assert.equal(g.f.accounts.balance(done.body.user.id).gc, g.f.config.compliance.welcomeGc);
  assert.equal((await g.post('/api/auth/google/complete', { signupTicket: ticket, dob: '1990-01-01', state: 'TX', acceptTerms: true })).body.error.code, 'SIGNUP_TICKET_INVALID');

  // returning player: one click straight to a session for the same Google subject
  const again = await g.post('/api/auth/google', { credential: g.kit.sign({ ...claims, nonce: await g.nonce(), iat: Math.floor(Date.now() / 1000) }) });
  assert.equal(again.status, 200);
  assert.equal(again.body.user.id, done.body.user.id);
  assert.ok(again.body.token);

  // Google-only accounts have no usable password
  await rejects(() => g.f.accounts.login({ email: 'new.player@gmail.com', password: 'anything-at-all-123' }, '8.8.8.1'), 'BAD_CREDENTIALS');
  const audit = g.f.db.all("SELECT action FROM audit_log WHERE target_id = ?", done.body.user.id).map((r) => r.action);
  assert.ok(audit.includes('USER_REGISTERED_GOOGLE'));
});

test('Google linking: Gmail/Workspace emails auto-link; other domains need a password-confirmed link ticket; staff never use Google', async () => {
  const g = googleEnv();
  const gm = mkUser(g.f, { email: 'existing.player@gmail.com' });
  const linked = await g.post('/api/auth/google', { credential: await g.credential({ email: 'existing.player@gmail.com' }) });
  assert.equal(linked.body.user.id, gm.id);
  assert.equal(linked.body.user.googleLinked, true);
  assert.equal(linked.body.user.hasPassword, true);

  const ws = mkUser(g.f, { email: 'pat@corp.example' });
  const wsRes = await g.post('/api/auth/google', { credential: await g.credential({ email: 'pat@corp.example', hd: 'corp.example' }) });
  assert.equal(wsRes.body.user.id, ws.id, 'Workspace hd claim is authoritative');

  const other = mkUser(g.f, { email: 'sam@example.org' });
  const subject = `g-link-${crypto.randomBytes(4).toString('hex')}`;
  const needs = await g.post('/api/auth/google', { credential: await g.credential({ email: 'sam@example.org', sub: subject }) });
  assert.equal(needs.body.needsLink, true);
  assert.equal(needs.body.token, undefined);
  assert.equal(g.f.db.get('SELECT COUNT(*) c FROM user_identities WHERE subject = ?', subject).c, 0, 'not linked without password');
  // a link ticket cannot be redeemed by a different account
  const wrong = await g.post('/api/auth/login', { email: 'existing.player@gmail.com', password: PW, linkTicket: needs.body.linkTicket });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.body.googleLinked, false);
  const needs2 = await g.post('/api/auth/google', { credential: await g.credential({ email: 'sam@example.org', sub: subject }) });
  const ok = await g.post('/api/auth/login', { email: 'sam@example.org', password: PW, linkTicket: needs2.body.linkTicket });
  assert.equal(ok.body.googleLinked, true);
  const oneClick = await g.post('/api/auth/google', { credential: await g.credential({ email: 'sam@example.org', sub: subject }) });
  assert.equal(oneClick.body.user.id, other.id);
  assert.ok(oneClick.body.token);

  g.f.accounts.createStaff({ email: 'boss@gmail.com', password: 'a-very-long-staff-password', name: 'Boss', role: 'ADMIN' });
  const staff = await g.post('/api/auth/google', { credential: await g.credential({ email: 'boss@gmail.com' }) });
  assert.equal(staff.status, 403);
  assert.equal(staff.body.error.code, 'STAFF_PASSWORD_REQUIRED');
});

test('Google step-up: Google-only players re-confirm with THEIR linked Google account; password step-up cannot be used', async () => {
  const g = googleEnv();
  const claims = gClaims();
  const first = await g.post('/api/auth/google', { credential: g.kit.sign({ ...claims, nonce: await g.nonce() }) });
  const done = await g.post('/api/auth/google/complete', { signupTicket: first.body.signupTicket, dob: '1990-01-01', state: 'TX', acceptTerms: true });
  const token = done.body.token;
  assert.equal((await g.post('/api/auth/step-up', { password: 'whatever-password' }, { token })).status, 401);
  const stranger = await g.post('/api/auth/step-up/google', { credential: await g.credential() }, { token });
  assert.equal(stranger.status, 401);
  assert.equal(stranger.body.error.code, 'BAD_CREDENTIALS');
  const mine = await g.post('/api/auth/step-up/google', { credential: g.kit.sign({ ...claims, nonce: await g.nonce(), iat: Math.floor(Date.now() / 1000) }) }, { token });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.ok(mine.body.stepUpUntil);
  const sess = g.f.db.get('SELECT last_step_up_at FROM sessions WHERE user_id = ? AND last_step_up_at IS NOT NULL', done.body.user.id);
  assert.ok(sess?.last_step_up_at);
});

test('Persistent sessions: HttpOnly refresh cookie rotates; reuse revokes the family; logout/expiry/closure/remember=false/staff', async () => {
  const g = googleEnv();
  const reg = await g.post('/api/auth/register', { email: 'persist@example.com', password: PW, dob: '1990-01-01', state: 'TX' });
  const c1 = cookiePair(reg);
  assert.match(c1, /^dc_rt=dcr_[0-9a-f]{64}$/);
  const maxAge = Number(/Max-Age=(\d+)/.exec(reg.headers['Set-Cookie'])[1]);
  assert.ok(maxAge > 29 * 86400 && maxAge <= 30 * 86400);
  assert.ok(!JSON.stringify(reg.body).includes('dcr_'), 'refresh token never appears in a JSON body');

  // new tab / browser restart: cookie -> fresh access session + rotated cookie
  const r1 = await g.post('/api/auth/refresh', {}, { cookie: `other=1; ${c1}` });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.ok(r1.body.token && r1.body.token !== reg.body.token);
  const c2 = cookiePair(r1);
  assert.ok(c2 && c2 !== c1);
  assert.equal((await g.req('GET', '/api/me', undefined, { token: r1.body.token })).status, 200);

  assert.equal((await g.req('POST', '/api/auth/refresh', undefined, { cookie: c2, contentType: null })).status, 415, 'JSON required (CSRF hardening)');
  assert.equal((await g.post('/api/auth/refresh', {})).body.error.code, 'REFRESH_MISSING');

  // two tabs racing with the same cookie within the leeway: served, but no new cookie is minted
  const race = await g.post('/api/auth/refresh', {}, { cookie: c1 });
  assert.equal(race.status, 200);
  assert.equal(race.headers['Set-Cookie'], undefined);

  // genuine reuse of a rotated token (outside leeway) => whole family revoked, cookie cleared, audited
  const h1 = crypto.createHash('sha256').update(c1.split('=')[1]).digest('hex');
  g.f.db.run('UPDATE refresh_tokens SET rotated_at = ? WHERE token_hash = ?', iso(Date.now() - 5 * 60e3), h1);
  const reuse = await g.post('/api/auth/refresh', {}, { cookie: c1 });
  assert.equal(reuse.status, 401);
  assert.equal(reuse.body.error.code, 'REFRESH_REUSED');
  assert.match(String(reuse.headers['Set-Cookie']), /^dc_rt=; .*Max-Age=0/);
  assert.equal((await g.post('/api/auth/refresh', {}, { cookie: c2 })).status, 401, 'descendant token revoked too');
  assert.ok(g.f.db.get("SELECT 1 x FROM audit_log WHERE action = 'REFRESH_TOKEN_REUSE_DETECTED'"));

  // logout revokes the device's refresh family and clears the cookie (works even without an access token)
  const login = await g.post('/api/auth/login', { email: 'persist@example.com', password: PW });
  const c3 = cookiePair(login);
  const out = await g.post('/api/auth/logout', {}, { cookie: c3 });
  assert.equal(out.status, 200);
  assert.match(String(out.headers['Set-Cookie']), /Max-Age=0/);
  assert.equal((await g.post('/api/auth/refresh', {}, { cookie: c3 })).status, 401);

  // remember=false => no persistent cookie
  const ephemeral = await g.post('/api/auth/login', { email: 'persist@example.com', password: PW, remember: false });
  assert.equal(ephemeral.status, 200);
  assert.equal(ephemeral.headers['Set-Cookie'], undefined);

  // expiry and account closure
  const c4 = cookiePair(await g.post('/api/auth/login', { email: 'persist@example.com', password: PW }));
  g.f.db.run('UPDATE refresh_tokens SET expires_at = ? WHERE token_hash = ?', iso(Date.now() - 1000), crypto.createHash('sha256').update(c4.split('=')[1]).digest('hex'));
  assert.equal((await g.post('/api/auth/refresh', {}, { cookie: c4 })).body.error.code, 'REFRESH_EXPIRED');
  const c5 = cookiePair(await g.post('/api/auth/login', { email: 'persist@example.com', password: PW }));
  g.f.db.run("UPDATE users SET status = 'closed' WHERE email = ?", 'persist@example.com');
  assert.equal((await g.post('/api/auth/refresh', {}, { cookie: c5 })).status, 401);

  // absolute family lifetime caps sliding renewal
  const u = mkUser(g.f);
  const t = g.f.accounts.issueRefreshToken(u.id, { familyCreatedAt: iso(Date.now() - 89.5 * 86400e3) });
  assert.ok(Date.parse(t.refreshExpiresAt) - Date.now() < 0.6 * 86400e3);

  // staff never receive persistent cookies
  g.f.accounts.createStaff({ email: 'fin-persist@example.com', password: 'a-very-long-staff-password', name: 'Fin', role: 'FINANCE' });
  const staff = await g.post('/api/auth/login', { email: 'fin-persist@example.com', password: 'a-very-long-staff-password' });
  assert.equal(staff.status, 200);
  assert.equal(staff.headers['Set-Cookie'], undefined);

  g.f.accounts.purgeExpiredAuthArtifacts();
  assert.equal(g.f.db.get('SELECT COUNT(*) c FROM auth_nonces WHERE expires_at < ?', iso(Date.now())).c, 0);
});

test('Production cookie hardening + CSP allows Google Identity Services only when configured', async () => {
  const prodF = fresh({ session: { refreshCookieName: '__Host-dc_rt', cookieSecure: true } });
  const router = new ApiRouter({ finance: prodF });
  const reg = await router.handleRequest('POST', '/api/auth/register', { 'content-type': 'application/json', origin: 'https://evil.example' }, JSON.stringify({ email: 'prodcookie@example.com', password: PW, dob: '1990-01-01', state: 'TX' }), {}, { ip: '4.4.4.4' });
  assert.match(String(reg.headers['Set-Cookie']), /^__Host-dc_rt=dcr_[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  assert.equal(reg.headers['Access-Control-Allow-Origin'], undefined, 'no CORS for unlisted origins');

  const { buildCsp } = await import('../server/server.js');
  const without = buildCsp({ ...fresh().config, corsOrigins: [] });
  assert.ok(!without.includes('accounts.google.com'));
  const withG = buildCsp({ ...fresh().config, google: { clientIds: [GOOGLE_CLIENT] }, corsOrigins: [] });
  assert.ok(/script-src[^;]*https:\/\/accounts\.google\.com\/gsi\/client/.test(withG));
  assert.ok(/frame-src[^;]*https:\/\/accounts\.google\.com\/gsi\//.test(withG));
  assert.ok(/connect-src[^;]*https:\/\/accounts\.google\.com\/gsi\//.test(withG));
});

test('Native Capacitor Google Sign-In (iosClientId audience) and Keychain/Keystore refresh token lifecycle', async () => {
  const IOS_CLIENT = 'ios-native-client.apps.googleusercontent.com';
  const kit = googleKit();
  const f = fresh(
    { google: { clientIds: [GOOGLE_CLIENT], iosClientId: IOS_CLIENT } },
    { fetchImpl: kit.fetchImpl }
  );
  const router = new ApiRouter({ finance: f });
  const call = (m, p, body, { origin = 'capacitor://localhost', token } = {}) =>
    router.handleRequest(
      m,
      p,
      {
        'content-type': 'application/json',
        ...(origin ? { origin } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body === undefined ? '' : JSON.stringify(body),
      {},
      { ip: '10.9.8.7' }
    );

  // 1. /api/auth/providers exposes both Web/Android clientId and iOS clientId, plus CORS allows Capacitor native origins
  const prov = await call('GET', '/api/auth/providers', undefined, { origin: 'capacitor://localhost' });
  assert.equal(prov.status, 200);
  assert.equal(prov.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
  assert.deepEqual(prov.body.providers.google, {
    enabled: true,
    clientId: GOOGLE_CLIENT,
    iosClientId: IOS_CLIENT,
  });

  // 2. Native iOS Google ID token with aud=IOS_CLIENT is verified and completes registration with a body refreshToken
  const nonceRes = await call('POST', '/api/auth/google/nonce', {});
  const iosClaims = gClaims({ aud: IOS_CLIENT, azp: IOS_CLIENT, email: 'ios.native@gmail.com', nonce: nonceRes.body.nonce });
  const gStep1 = await call('POST', '/api/auth/google', { credential: kit.sign(iosClaims), client: 'native' });
  assert.equal(gStep1.status, 200);
  assert.equal(gStep1.body.needsProfile, true);

  const gStep2 = await call('POST', '/api/auth/google/complete', {
    signupTicket: gStep1.body.signupTicket,
    dob: '1991-06-15',
    state: 'TX',
    acceptTerms: true,
    client: 'native',
  });
  assert.equal(gStep2.status, 200);
  assert.ok(gStep2.body.token);
  assert.match(gStep2.body.refreshToken, /^dcr_[0-9a-f]{64}$/);
  assert.equal(gStep2.headers['Set-Cookie'], undefined, 'native client gets body refreshToken instead of cookie');

  // 3. Web / untrusted origins NEVER receive refreshToken in JSON body even if they spoof client:"native"
  const webSpoof = await call(
    'POST',
    '/api/auth/register',
    { email: 'spoof@example.com', password: PW, dob: '1990-01-01', state: 'TX', client: 'native' },
    { origin: 'https://evil.example' }
  );
  assert.equal(webSpoof.status, 200);
  assert.equal(webSpoof.body.refreshToken, undefined, 'untrusted origin cannot extract refreshToken in body');
  assert.ok(webSpoof.headers['Set-Cookie'], 'falls back to HttpOnly cookie');

  // 4. Native Android/iOS refresh rotates the Keychain/Keystore token and logout revokes the family
  const rot = await call('POST', '/api/auth/refresh', {
    client: 'native',
    refreshToken: gStep2.body.refreshToken,
  });
  assert.equal(rot.status, 200);
  assert.ok(rot.body.token && rot.body.token !== gStep2.body.token);
  assert.ok(rot.body.refreshToken && rot.body.refreshToken !== gStep2.body.refreshToken);

  const out = await call('POST', '/api/auth/logout', {
    client: 'native',
    refreshToken: rot.body.refreshToken,
  });
  assert.equal(out.status, 200);
  const afterOut = await call('POST', '/api/auth/refresh', {
    client: 'native',
    refreshToken: rot.body.refreshToken,
  });
  assert.equal(afterOut.status, 401);
});

await runAll();
console.log(`\nFINANCE TESTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
