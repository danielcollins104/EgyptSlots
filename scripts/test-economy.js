// ============================================================================
// PROGRESSION ECONOMY & DYNASTY REGRESSION SUITE (`scripts/test-economy.js`)
// ============================================================================
// Verifies all Phase 2-6 economy guarantees:
//  1. 7-Tier Dynasty progression & convex wager-normalized XP (anti-exploit)
//  2. Milestone-gated SC level-up rewards (no infinite SC farming)
//  3. Non-punitive daily login streak (Day 1 baseline, 48h grace, gentle step-back, Welcome Back)
//  4. Daily cap & tier scaling on Last-50 Safety-Net Boost
//  5. 15-tier Royal Pass, Seasonal Overflow Chests, Cosmetic Boutique & Relic Prestige GC sinks
//  6. Double-entry ledger balance & reconciliation across all new economy endpoints
// ============================================================================

import assert from 'node:assert/strict';
import {
  DYNASTY_TIERS,
  COSMETIC_BOUTIQUE_CATALOG,
  SAFETY_NET_CONFIG,
  RELIC_PRESTIGE_CONFIG,
  SEASON_OVERFLOW_CONFIG,
  cumulativeXpForLevel,
  levelFromVipXp,
  calculateSpinVipXp,
  calculateLevelUpReward,
  getDynastyTierForLevel,
  computeDailyClaimOutcome,
} from '../src/config/economyConfig.js';
import { ROYAL_PASS_CONFIG, WEEKLY_GRAND_DECREES } from '../src/retention/missions.js';
import { evaluateStreakContinuity, createFreshStreakState } from '../src/retention/streakCalendar.js';
import { createFreshAlbumState, RELIC_ALBUM_CONFIG, ascendAlbumPrestige } from '../src/retention/relicAlbum.js';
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
      ledgerSecret: 'test-economy-secret-1234567890',
      game: { minSpinIntervalMs: 0, scPlayEnabled: true, ...(overrides.game || {}) },
      store: { entertainmentOnly: false, ...(overrides.store || {}) },
      compliance: { ...(overrides.compliance || {}) },
    },
  });
}

console.log('\n================================================================');
console.log('🏦 EGYPT SLOTS — PROGRESSION ECONOMY & DYNASTY TEST SUITE');
console.log('================================================================');

await test('7 Dynasty Tiers are contiguous, monotonically escalating, and complete', () => {
  assert.equal(DYNASTY_TIERS.length, 7);
  for (let i = 0; i < DYNASTY_TIERS.length; i++) {
    const t = DYNASTY_TIERS[i];
    assert.equal(t.tier, i + 1);
    assert.ok(t.entryRequirement && t.milestones.length >= 2 && t.unlockableFeatures.length >= 2);
    assert.ok(t.cosmeticRewards.length >= 2 && t.gameplayChallenge);
    if (i > 0) {
      assert.ok(t.minLevel > DYNASTY_TIERS[i - 1].minLevel);
      assert.ok(t.dailyGcMultiplier > DYNASTY_TIERS[i - 1].dailyGcMultiplier);
      assert.ok(t.relicForgeCost <= DYNASTY_TIERS[i - 1].relicForgeCost);
    }
  }
});

await test('Convex XP curve & wager-normalized spin XP close the 1-line 25 GC inflation exploit', () => {
  const xp1 = cumulativeXpForLevel(2) - cumulativeXpForLevel(1);
  const xp10 = cumulativeXpForLevel(11) - cumulativeXpForLevel(10);
  const xp40 = cumulativeXpForLevel(41) - cumulativeXpForLevel(40);
  assert.ok(xp10 > xp1 && xp40 > xp10, 'XP per level must grow strictly convexly');

  const xp1Line = calculateSpinVipXp({ currency: 'GC', betUnits: 25, isWin: false });
  const xpDefault = calculateSpinVipXp({ currency: 'GC', betUnits: 375, isWin: false });
  const xpHigh = calculateSpinVipXp({ currency: 'GC', betUnits: 3750, isWin: false });
  assert.ok(xp1Line < xpDefault && xpDefault < xpHigh, 'XP must scale fairly with wager size');

  // Verify roundtrip levelFromVipXp
  for (const lv of [1, 2, 5, 10, 18, 28, 40, 55, 80]) {
    assert.equal(levelFromVipXp(cumulativeXpForLevel(lv)), lv);
    assert.equal(levelFromVipXp(cumulativeXpForLevel(lv + 1) - 1), lv);
  }
});

await test('SC level-up rewards are strictly milestone-gated (every 5th level) and GC-only mode gives 0 SC', () => {
  assert.equal(calculateLevelUpReward(2, { scEligible: true }).scCents, 0);
  assert.equal(calculateLevelUpReward(4, { scEligible: true }).scCents, 0);
  assert.equal(calculateLevelUpReward(5, { scEligible: true }).scCents, 25);
  assert.equal(calculateLevelUpReward(10, { scEligible: true }).scCents, 25);
  assert.equal(calculateLevelUpReward(10, { scEligible: false }).scCents, 0);
});

await test('Non-punitive daily streak: Day 1 = exact base, 48h grace preserves streak, 3-6d gently steps back + Welcome Back GC', () => {
  const d1 = computeDailyClaimOutcome({ baseGc: 2000, prevStreak: 0, gapDays: null, vipLevel: 1 });
  assert.equal(d1.gc, 2000, 'Day 1 must preserve exact 2,000 GC baseline');
  assert.equal(d1.nextStreak, 1);

  // Day 2 consecutive
  const d2 = computeDailyClaimOutcome({ baseGc: 2000, prevStreak: 1, gapDays: 1, vipLevel: 1 });
  assert.equal(d2.nextStreak, 2);
  assert.equal(d2.gc, 2300);

  // Missed 1 day (gapDays === 2): automatic 48h Solar Grace!
  const grace = computeDailyClaimOutcome({ baseGc: 2000, prevStreak: 4, gapDays: 2, vipLevel: 1 });
  assert.equal(grace.graceApplied, true);
  assert.equal(grace.nextStreak, 5, '48h grace must preserve and advance streak');

  // Missed 4 days (gapDays === 5): gentle 1-day step-back + Welcome Back GC (NOT reset to Day 1!)
  const stepBack = computeDailyClaimOutcome({ baseGc: 2000, prevStreak: 5, gapDays: 5, vipLevel: 1 });
  assert.equal(stepBack.gentleStepBack, true);
  assert.equal(stepBack.nextStreak, 4);
  assert.equal(stepBack.welcomeBackGc, 1500);

  // Client StreakCalendar also applies gentle step-back on gap 4
  const st = { ...createFreshStreakState(), streakDay: 5, shields: 0, lastClaimDate: '2026-12-10' };
  const ev = evaluateStreakContinuity(st, new Date(2026, 11, 14)); // 4 days later
  assert.equal(ev.state.streakDay, 4, 'Client streak calendar gently steps back 1 day instead of wiping to 0');
  assert.equal(ev.gentleStepBackBanner, true);
});

await test('Royal Pass spans 15 tiers for 30-day pacing & Weekly Decrees include Casual-friendly 250-spin tier', () => {
  assert.equal(ROYAL_PASS_CONFIG.tiers.length, 15);
  assert.equal(ROYAL_PASS_CONFIG.tiers[0].xpRequired, 100);
  assert.equal(ROYAL_PASS_CONFIG.tiers[0].free.gc, 1500);
  assert.equal(ROYAL_PASS_CONFIG.tiers[0].premium.gc, 4000);
  assert.equal(ROYAL_PASS_CONFIG.tiers[14].xpRequired, 18000);
  assert.ok(WEEKLY_GRAND_DECREES.some((w) => w.id === 'weekly_spins_250' && w.target === 250));
});

await test('Relic Album Prestige Ascension works once all 12 relics are unlocked', () => {
  const st = createFreshAlbumState('2026-12-23');
  for (const r of RELIC_ALBUM_CONFIG.relics) {
    st.unlocked[r.id] = { unlockedAt: new Date().toISOString(), count: 1 };
  }
  st.shards = 450;
  const res = ascendAlbumPrestige(st, 400);
  assert.equal(res.ok, true);
  assert.equal(res.prestigeRank, 1);
  assert.equal(res.state.shards, 50);
});

await test('Server endpoints: Cosmetic Boutique, Relic Prestige, Seasonal Overflow & Safety-Net Daily Cap reconcile 100%', async () => {
  const f = fresh({ compliance: { welcomeGc: 100000 }, game: { minSpinIntervalMs: 0, last50BoostCooldownMs: 0 } });
  const router = new FinanceApiRouter({ finance: f });
  const reg = await router.handleRequest(
    'POST',
    '/api/auth/register',
    { 'content-type': 'application/json' },
    JSON.stringify({ email: 'econ-dynasty@example.com', password: 'StrongPassword123!', dob: '1990-01-01', state: 'TX' }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(reg.status, 200);
  const auth = { authorization: `Bearer ${reg.body.token}`, 'content-type': 'application/json' };
  const uid = reg.body.user.id;

  // 1. Tier-gated cosmetic must block Tier 1 player cleanly (403 TIER_REQUIRED)
  const blockedCos = await router.handleRequest(
    'POST',
    '/api/missions/cosmetics/unlock',
    auth,
    JSON.stringify({ cosmeticId: 'cos_scarab_crest' }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(blockedCos.status, 403);
  assert.equal(blockedCos.body.error.code, 'TIER_REQUIRED');

  // Advance player to Dynasty Level 5 (Tier 2 Silver Scarab) & Pass XP 20,500 (eligible for 1 Overflow Chest)
  f.db.run('INSERT OR REPLACE INTO player_game_state (user_id, vip_xp, vip_level, updated_at) VALUES (?, ?, 5, ?)', uid, cumulativeXpForLevel(5), new Date().toISOString());
  f.missions._ensureProgression(uid);
  f.db.run('UPDATE player_progression SET pass_xp = 20500 WHERE user_id = ?', uid);

  // 2. Unlock Tier 2 Cosmetic strictly via GC (12,000 GC) -> SC untouched!
  const scBefore = f.accounts.balance(uid).sc;
  const gcBefore = f.accounts.balance(uid).gc;
  const cosOk = await router.handleRequest(
    'POST',
    '/api/missions/cosmetics/unlock',
    auth,
    JSON.stringify({ cosmeticId: 'cos_scarab_crest' }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(cosOk.status, 200);
  assert.equal(cosOk.body.costGc, 12000);
  assert.equal(f.accounts.balance(uid).gc, gcBefore - 12000);
  assert.equal(f.accounts.balance(uid).sc, scBefore);

  // Duplicate cosmetic purchase blocked (409 ALREADY_OWNED)
  const cosDup = await router.handleRequest(
    'POST',
    '/api/missions/cosmetics/unlock',
    auth,
    JSON.stringify({ cosmeticId: 'cos_scarab_crest' }),
    {},
    { ip: '8.8.8.1' }
  );
  assert.equal(cosDup.status, 409);

  // 3. Relic Prestige Ascension (20,000 GC sink -> +250 Pass XP, Rank ★1)
  const prest = await router.handleRequest('POST', '/api/missions/relic-prestige', auth, '{}', {}, { ip: '8.8.8.1' });
  assert.equal(prest.status, 200);
  assert.equal(prest.body.prestigeRank, 1);
  assert.equal(prest.body.costGc, RELIC_PRESTIGE_CONFIG.gcCost);

  // 4. Seasonal Overflow Chest (pass_xp 20,750 -> 1 chest claimable = +6,000 GC)
  const ovf = await router.handleRequest('POST', '/api/missions/overflow-chest', auth, '{}', {}, { ip: '8.8.8.1' });
  assert.equal(ovf.status, 200);
  assert.equal(ovf.body.reward.gc, SEASON_OVERFLOW_CONFIG.overflowReward.gc);
  const ovf2 = await router.handleRequest('POST', '/api/missions/overflow-chest', auth, '{}', {}, { ip: '8.8.8.1' });
  assert.equal(ovf2.status, 400); // No second chest yet

  // 5. Safety-Net Last-50 Boost daily cap enforcement (max 6 boosts/UTC day)
  const curGc = f.accounts.balance(uid).gc;
  f.db.tx(() => f.ledger.post({ userId: uid, type: 'ADMIN_ADJUSTMENT', currency: 'GC', amount: -(curGc - 20), idempotencyKey: 'drain-for-boost-test' }));
  for (let i = 0; i < SAFETY_NET_CONFIG.maxBoostsPerDay; i++) {
    const b = await router.handleRequest('POST', '/api/game/last50-boost', auth, '{}', {}, { ip: '8.8.8.1' });
    assert.equal(b.status, 200, `boost #${i + 1} should succeed`);
    const bal = f.accounts.balance(uid).gc;
    f.db.tx(() => f.ledger.post({ userId: uid, type: 'ADMIN_ADJUSTMENT', currency: 'GC', amount: -(bal - 20), idempotencyKey: `drain-after-boost-${i}` }));
  }
  const blockedBoost = await router.handleRequest('POST', '/api/game/last50-boost', auth, '{}', {}, { ip: '8.8.8.1' });
  assert.equal(blockedBoost.status, 429);
  assert.equal(blockedBoost.body.error.code, 'BOOST_DAILY_LIMIT');

  // 6. Full double-entry ledger & trial balance reconciliation!
  const rec = f.admin.reconciliation();
  assert.equal(rec.ok, true, 'Ledger reconciliation must be 100% clean');
  assert.equal(rec.trialBalance.balanced, true, 'Double-entry trial balance must sum to zero');
});

console.log(`\nECONOMY TESTS: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
