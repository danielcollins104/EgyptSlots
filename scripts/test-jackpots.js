// ============================================================================
// JACKPOT PACING, PROBABILITY & FUNDING VERIFICATION SUITE (`scripts/test-jackpots.js`)
// ============================================================================
// Verifies all mathematical, cryptographic, accounting, API, and UI truthfulness
// invariants of the 4-tier hybrid jackpot system.
// ============================================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  JACKPOT_TIERS,
  JACKPOT_RNG_CURSOR,
  SUB_UNIT_SCALE,
  analyzeJackpotConfig,
  analyzeJackpotTier,
  evaluateJackpotDraw,
  getTierCapUnits,
  getTierSeedUnits,
  probWithinSpins,
} from '../src/config/jackpotConfig.js';
import { ServerRNG } from '../server/engine/ServerRNG.js';
import { createFinance } from '../server/finance/index.js';
import { FinanceApiRouter } from '../server/finance/router.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✘ ${name}\n    ${e.stack || e.message}`);
  }
}

function fresh(overrides = {}) {
  return createFinance({
    dbFile: ':memory:',
    config: {
      ledgerSecret: 'test-jackpots-secret-1234567890',
      game: { minSpinIntervalMs: 0, scPlayEnabled: true, ...(overrides.game || {}) },
      store: { entertainmentOnly: false, ...(overrides.store || {}) },
      compliance: { ...(overrides.compliance || {}) },
    },
  });
}

function registerPlayer(f, email = 'jp_player@example.com', name = 'Alex Pharaoh') {
  return f.accounts.register(
    { email, password: 'Password123!', name, dob: '1990-05-15', state: 'TX', acceptTerms: true },
    '127.0.0.1'
  );
}

console.log('\n================================================================');
console.log('👑 EGYPT SLOTS — JACKPOT MATHEMATICS & ENGINE VERIFICATION SUITE');
console.log('================================================================');

await test('4-tier hierarchy is strictly ordered and sums to exact 4.0000% Jackpot RTP', () => {
  assert.equal(JACKPOT_TIERS.length, 4);
  assert.deepEqual(JACKPOT_TIERS.map((t) => t.id), ['mini', 'minor', 'major', 'grand']);

  const gc = analyzeJackpotConfig(JACKPOT_TIERS, { currency: 'GC', betUnits: 375 });
  const sc = analyzeJackpotConfig(JACKPOT_TIERS, { currency: 'SC', betUnits: 375 });
  assert.ok(Math.abs(gc.totalJackpotRtp - 0.04) < 1e-9, `GC JP RTP expected 4.0000%, got ${(gc.totalJackpotRtp * 100).toFixed(6)}%`);
  assert.ok(Math.abs(sc.totalJackpotRtp - 0.04) < 1e-9, `SC JP RTP expected 4.0000%, got ${(sc.totalJackpotRtp * 100).toFixed(6)}%`);

  for (let i = 1; i < gc.tiers.length; i++) {
    assert.ok(gc.tiers[i].seedUnits > gc.tiers[i - 1].seedUnits, 'Seeds must strictly increase across tiers');
    assert.ok(gc.tiers[i].probabilityPerSpin < gc.tiers[i - 1].probabilityPerSpin, 'Probabilities must strictly decrease across tiers');
  }
});

await test('Exact bet-size RTP invariance holds across entire wager ladder (25 to 75,000 units)', () => {
  for (const currency of ['GC', 'SC']) {
    for (const betUnits of [25, 100, 375, 1_500, 7_500, 37_500, 75_000]) {
      const an = analyzeJackpotConfig(JACKPOT_TIERS, { currency, betUnits });
      assert.ok(
        Math.abs(an.totalJackpotRtp - 0.04) < 1e-9,
        `${currency} bet=${betUnits}: expected 4.0000% RTP, got ${(an.totalJackpotRtp * 100).toFixed(6)}%`
      );
      assert.ok(an.anyJackpotProbability < 0.02, 'Mutually-exclusive probability sum stays well below 1.0 even at max bet');
    }
  }
});

await test('Multi-horizon CDF matches 1-(1-p)^N and demonstrates ~63.21% at expected frequency (not 100%)', () => {
  for (const tier of JACKPOT_TIERS) {
    const an = analyzeJackpotTier(tier, { currency: 'SC', betUnits: 375 });
    const pAtExpected = probWithinSpins(an.probabilityPerSpin, an.expectedSpins);
    assert.ok(pAtExpected > 0.632 && pAtExpected < 0.633, `Expected ~63.21% at 1/p spins, got ${(pAtExpected * 100).toFixed(4)}%`);
    assert.ok(an.hitProbabilities[100] < an.hitProbabilities[500]);
    assert.ok(an.hitProbabilities[500] < an.hitProbabilities[1000]);
    assert.ok(an.hitProbabilities[1000] < an.hitProbabilities[5000]);
    assert.ok(an.hitProbabilities[5000] < an.hitProbabilities[10000]);
    assert.ok(an.hitProbabilities[10000] < 1.0, 'No finite horizon ever reaches 100% certainty');
  }
});

await test('Sub-unit basis-point accrual preserves exact precision even on 1-line 25 GC spins', () => {
  const f = fresh();
  const { user } = registerPlayer(f);
  const fullUser = f.accounts.getUser(user.id);
  const before = f.jackpots.getPublicState().pools.GC;
  const majorSeed = before.find((p) => p.id === 'major').currentUnits;

  // 10 spins × 25 GC = 250 GC wagered => Major +0.40% = +1.00 GC exact (10,000 sub-units)
  for (let i = 1; i <= 10; i++) {
    f.spins.spin(fullUser, { currency: 'GC', lines: 1, lineBet: 25, clientSeed: 'sub_unit_test', idempotencyKey: `su_spin_${i}_12345` });
  }
  const majorRow = f.db.get("SELECT * FROM jackpot_pools WHERE currency = 'GC' AND tier_id = 'major'");
  const grandRow = f.db.get("SELECT * FROM jackpot_pools WHERE currency = 'GC' AND tier_id = 'grand'");
  assert.equal(majorRow.total_wagered_units, 250);
  assert.equal(majorRow.total_contributed_sub_units, 250 * 40);
  assert.equal(grandRow.total_contributed_sub_units, 250 * 45);
  assert.ok(Math.floor(majorRow.pool_sub_units / SUB_UNIT_SCALE) >= majorSeed + 1 || majorRow.hit_count > 0);
  assert.equal(f.ledger.reconcile().ok, true);
  assert.equal(f.ledger.verifyChain().valid, true);
});

await test('Progressive cap routes 100% of excess contributions into overflow reservoir (never lost)', () => {
  const f = fresh();
  const { user } = registerPlayer(f);
  const fullUser = f.accounts.getUser(user.id);
  f.db.tx(() => {
    f.jackpots.ensurePoolsInTx('GC');
    // Park Major pool 500 sub-units below cap so a 375 GC spin (+15,000 sub-units) overflows by 14,500 sub-units
    const capUnits = getTierCapUnits(JACKPOT_TIERS.find((t) => t.id === 'major'), 'GC');
    f.db.run(
      "UPDATE jackpot_pools SET pool_sub_units = ? WHERE currency = 'GC' AND tier_id = 'major'",
      capUnits * SUB_UNIT_SCALE - 500
    );
  });

  f.spins.spin(fullUser, { currency: 'GC', lines: 15, lineBet: 25, clientSeed: 'cap_overflow_seed', idempotencyKey: 'cap_spin_0001_abc' });
  const row = f.db.get("SELECT * FROM jackpot_pools WHERE currency = 'GC' AND tier_id = 'major'");
  if (row.hit_count === 0) {
    assert.equal(row.pool_sub_units, row.cap_sub_units, 'Pool clamps cleanly at cap');
    assert.equal(row.overflow_sub_units, 14_500, 'Excess 14,500 sub-units route into overflow reservoir');
  }
});

await test('Deterministic provably-fair jackpot hit settles atomically, resets progressive pool, verifies & reconciles', () => {
  const f = fresh();
  const { user } = registerPlayer(f, 'winner@example.com', 'Daniel Winner');
  const fullUser = f.accounts.getUser(user.id);

  // Give player ample GC for spin and inspect their committed serverSeed to find a nonce that hits Major (progressive)
  f.db.tx(() => {
    f.ledger.post({
      userId: user.id,
      type: 'ADMIN_ADJUSTMENT',
      currency: 'GC',
      amount: 500_000,
      idempotencyKey: 'seed_test_gc_1',
    });
  });

  const seedRow = f.db.tx(() => f.spins._activeSeed(user.id));
  const betUnits = 75_000; // 15 lines × 5,000 GC => P(Major) = 1/150, P(Grand) = 1/625
  let hittingClientSeed = null;
  let expectedTier = null;
  for (let k = 1; k <= 5000; k++) {
    const cs = `find_hit_${k}`;
    const u = ServerRNG.provablyFairFloat(seedRow.server_seed, cs, 1, JACKPOT_RNG_CURSOR);
    const hit = evaluateJackpotDraw(u, betUnits, 'GC');
    if (hit && hit.tier.id === 'major') {
      hittingClientSeed = cs;
      expectedTier = hit.tier.id;
      break;
    }
  }
  assert.ok(hittingClientSeed, 'Should locate a deterministic Major-hitting clientSeed within 5000 trials');

  // Pre-accrue +10,000 GC into Major progressive pool so we test progressive payout + reset!
  const majorSeedUnits = getTierSeedUnits(JACKPOT_TIERS.find((t) => t.id === 'major'), 'GC');
  f.db.tx(() => {
    f.jackpots.ensurePoolsInTx('GC');
    f.db.run(
      "UPDATE jackpot_pools SET pool_sub_units = pool_sub_units + ? WHERE currency = 'GC' AND tier_id = 'major'",
      10_000 * SUB_UNIT_SCALE
    );
  });

  const spinRes = f.spins.spin(fullUser, {
    currency: 'GC',
    lines: 15,
    lineBet: 5000,
    clientSeed: hittingClientSeed,
    idempotencyKey: 'jp_hit_spin_123456',
  });

  assert.equal(spinRes.isJackpot, true);
  assert.equal(spinRes.jackpotTier, expectedTier);
  assert.ok(spinRes.jackpotWin, 'jackpotWin payload must be returned');
  assert.match(spinRes.jackpotWin.confirmationCode, /^JP-[0-9A-F]{4}-[0-9A-F]{4}$/);
  // Expected payout = seed (56,250) + pre-accrued (10,000) + spin's own 0.40% of 75,000 (300) = 66,550 GC!
  assert.equal(spinRes.jackpotWin.payoutUnits, majorSeedUnits + 10_000 + 300);
  assert.equal(spinRes.jackpotWin.seedUnits, majorSeedUnits);
  assert.equal(spinRes.jackpotWin.progressiveUnits, 10_300);

  // Pool must have reset to exact seed
  const afterRow = f.db.get("SELECT * FROM jackpot_pools WHERE currency = 'GC' AND tier_id = 'major'");
  assert.equal(Math.floor(afterRow.pool_sub_units / SUB_UNIT_SCALE), majorSeedUnits);
  assert.equal(afterRow.hit_count, 1);

  // Ledger & double-entry trial balance must be 100% reconciled
  assert.equal(f.ledger.reconcile().ok, true);
  assert.equal(f.ledger.verifyChain().valid, true);
  assert.equal(f.audit.verify().valid, true);

  // Rotate seed & independently verify both base stops AND jackpot draw
  f.spins.rotateSeed(user.id);
  const v = f.spins.verifySpin(user.id, spinRes.spinId);
  assert.equal(v.verifiable, true);
  assert.equal(v.valid, true);
  assert.equal(v.recomputed.jackpot.hit, true);
  assert.equal(v.recomputed.jackpot.tierId, 'major');

  // Append-only trigger prevents tampering with jackpot_wins
  assert.throws(() => {
    f.db.run('UPDATE jackpot_wins SET payout_units = 1 WHERE id = ?', spinRes.jackpotWin.id);
  }, /append-only/);
  assert.throws(() => {
    f.db.run('DELETE FROM jackpot_wins WHERE id = ?', spinRes.jackpotWin.id);
  }, /append-only/);
});

await test('Overflow roll-forward spills 100% onto next progressive pool above fresh house-funded seed', () => {
  const f = fresh();
  const { user } = registerPlayer(f, 'overflow_hit@example.com', 'Nefertiti Roll');
  const fullUser = f.accounts.getUser(user.id);
  f.db.tx(() => {
    f.ledger.post({
      userId: user.id,
      type: 'ADMIN_ADJUSTMENT',
      currency: 'GC',
      amount: 500_000,
      idempotencyKey: 'seed_overflow_gc_1',
    });
  });

  const seedRow = f.db.tx(() => f.spins._activeSeed(user.id));
  const betUnits = 75_000;
  let hittingClientSeed = null;
  for (let k = 1; k <= 5000; k++) {
    const cs = `ovf_hit_${k}`;
    const u = ServerRNG.provablyFairFloat(seedRow.server_seed, cs, 1, JACKPOT_RNG_CURSOR);
    const hit = evaluateJackpotDraw(u, betUnits, 'GC');
    if (hit && hit.tier.id === 'major') {
      hittingClientSeed = cs;
      break;
    }
  }
  assert.ok(hittingClientSeed, 'Should locate a deterministic Major-hitting clientSeed');

  const majorTier = JACKPOT_TIERS.find((t) => t.id === 'major');
  const majorSeedUnits = getTierSeedUnits(majorTier, 'GC');
  const majorCapUnits = getTierCapUnits(majorTier, 'GC');
  const preOverflowUnits = 2_500;
  f.db.tx(() => {
    f.jackpots.ensurePoolsInTx('GC');
    f.db.run(
      "UPDATE jackpot_pools SET pool_sub_units = ?, overflow_sub_units = ?, reserve_sub_units = ? WHERE currency = 'GC' AND tier_id = 'major'",
      majorCapUnits * SUB_UNIT_SCALE,
      preOverflowUnits * SUB_UNIT_SCALE,
      100_000 * SUB_UNIT_SCALE
    );
  });

  const spinRes = f.spins.spin(fullUser, {
    currency: 'GC',
    lines: 15,
    lineBet: 5000,
    clientSeed: hittingClientSeed,
    idempotencyKey: 'ovf_hit_spin_12345',
  });

  assert.equal(spinRes.jackpotWin.payoutUnits, majorCapUnits, 'Hit at cap pays exact hard cap');
  const afterRow = f.db.get("SELECT * FROM jackpot_pools WHERE currency = 'GC' AND tier_id = 'major'");
  // Contribution on hitting spin (300 GC = 3,000,000 sub-units) also overflowed above cap => total overflow = 2,500 + 300 = 2,800 GC
  // That 2,800 GC MUST roll forward ON TOP OF the fresh 56,250 GC seed => next pool = 59,050 GC!
  assert.equal(Math.floor(afterRow.pool_sub_units / SUB_UNIT_SCALE), majorSeedUnits + preOverflowUnits + 300);
  assert.equal(afterRow.overflow_sub_units, 0, 'All overflow rolled forward cleanly into post-hit pool');
  // House seed reserve must have accrued 50 bps of 75,000 (375 GC) and paid the FULL 56,250 GC seed (zero house recapture)
  assert.equal(afterRow.reserve_sub_units, (100_000 + 375 - majorSeedUnits) * SUB_UNIT_SCALE);
  assert.equal(f.ledger.reconcile().ok, true);
});

await test('HTTP API routes (/api/jackpots/state, /api/jackpots/history, /api/admin/jackpots/health) enforce RBAC', async () => {
  const f = fresh();
  const router = new FinanceApiRouter({ finance: f });
  const { token: playerToken } = registerPlayer(f, 'api_jp@example.com', 'Cleo Test');

  // Public state endpoint works unauthenticated
  const sRes = await router.handleRequest('GET', '/api/jackpots/state?betGC=375&betSC=3.75', {});
  assert.equal(sRes.status, 200);
  assert.equal(sRes.body.jackpots.pools.GC.length, 4);
  assert.equal(sRes.body.jackpots.pools.SC.length, 4);
  assert.equal(sRes.body.jackpots.mathSummary.memoryless, true);
  assert.equal(sRes.body.jackpots.mathSummary.noDueMechanism, true);

  // History endpoint works with player token
  const hRes = await router.handleRequest('GET', '/api/jackpots/history', { authorization: `Bearer ${playerToken}` });
  assert.equal(hRes.status, 200);
  assert.ok(Array.isArray(hRes.body.announcements));
  assert.ok(Array.isArray(hRes.body.myWins));

  // Admin health endpoint rejects player token (403)
  const denyRes = await router.handleRequest('GET', '/api/admin/jackpots/health', { authorization: `Bearer ${playerToken}` });
  assert.equal(denyRes.status, 403);

  // Staff FINANCE token succeeds
  const staffEmail = 'fin_jp@example.com';
  f.accounts.createStaff({ email: staffEmail, password: 'StaffPassword1234!', name: 'CFO', role: 'FINANCE' });
  const loginRes = f.accounts.login({ email: staffEmail, password: 'StaffPassword1234!' }, '127.0.0.1');
  const okRes = await router.handleRequest('GET', '/api/admin/jackpots/health', { authorization: `Bearer ${loginRes.token}` });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.jackpots.currencies.SC.tiers.length, 4);
  assert.equal(okRes.body.jackpots.currencies.GC.tiers.length, 4);
});

await test('Presentation truthfulness audit: zero fabricated local ticks, synced 84.0% RTP, receipts & admin telemetry', () => {
  const marqueeSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/JackpotMarqueeBar.jsx'), 'utf8');
  assert.ok(!marqueeSrc.includes('setInterval'), 'JackpotMarqueeBar must NOT fabricate local setInterval ticks');

  const promoSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/VipPromoAdModal.jsx'), 'utf8');
  assert.ok(!promoSrc.includes('1254892'), 'VipPromoAdModal must NOT display a fabricated $1.25M fake jackpot');

  const bigWinSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/BigWinPopup.jsx'), 'utf8');
  assert.ok(!bigWinSrc.includes('CELESTIAL MEGA WIN JACKPOT'), 'Non-jackpot Mega Win banner must NOT mislabel itself as a JACKPOT');
  assert.ok(bigWinSrc.includes('jackpotWin?.celebrationDurationMs'), 'BigWinPopup must scale celebration duration to confirmed jackpot tier');

  const slotCfgSrc = fs.readFileSync(path.join(process.cwd(), 'src/config/slotConfig.js'), 'utf8');
  assert.ok(slotCfgSrc.includes("rightCalloutMetric: '84.0% RTP'"), 'Splash RTP disclosure must match 84.0% all-in RTP');

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes('hasConfirmedJackpot'), 'App.jsx must guard confirmed jackpot celebrations against base-win clobbering');

  const paytableSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PaytableModal.jsx'), 'utf8');
  assert.ok(paytableSrc.includes('My Verified Jackpot Prize Confirmations'), 'PaytableModal must render player personal jackpot confirmations');
  assert.ok(paytableSrc.includes('10,000 Spins'), 'PaytableModal must disclose multi-horizon occurrence probabilities');

  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AdminFinanceConsole.jsx'), 'utf8');
  assert.ok(adminSrc.includes("jackpots: 'jackpots/health'"), 'AdminFinanceConsole must wire live jackpot reserve health telemetry');
});

console.log('\n================================================================');
console.log(`JACKPOT TESTS: ${passed} passed, ${failed} failed`);
console.log('================================================================\n');

if (failed > 0) process.exit(1);
