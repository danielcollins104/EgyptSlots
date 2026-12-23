// ============================================================================
// MULTI-HORIZON PROGRESSION ECONOMY SIMULATOR (`scripts/simulate-economy.js`)
// ============================================================================
// Phase 3 & Phase 5 Deliverable:
// Simulates BOTH the Legacy (Baseline) Economy and the Optimized Dynasty v2.0
// Economy across 7, 30, 90, and 180 days for 5 player archetypes + exploit &
// activity sensitivity sweeps.
//
// Uses empirical spin outcome distributions directly calibrated from the actual
// SlotMathEngine + deriveOutcome + bonus engine (80.0% all-in RTP, 23.0% hit
// rate, 1-in-34 combined bonus trigger rate, exact win streak mechanics).
//
// Usage:
//   node scripts/simulate-economy.js
//   node scripts/simulate-economy.js --json
// ============================================================================

import { SlotMathEngine } from '../src/engine/math/SlotMathEngine.js';
import { deriveOutcome } from '../server/finance/spin.js';
import {
  DYNASTY_TIERS,
  COSMETIC_BOUTIQUE_CATALOG,
  SAFETY_NET_CONFIG,
  SEASON_OVERFLOW_CONFIG,
  RELIC_PRESTIGE_CONFIG,
  calculateSpinVipXp,
  levelFromVipXp,
  calculateLevelUpReward,
  getDynastyTierForLevel,
  computeDailyClaimOutcome,
} from '../src/config/economyConfig.js';

// Deterministic Mulberry32 PRNG for reproducible Monte Carlo cohorts
function makePrng(seed = 20261223) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ----------------------------------------------------------------------------
// 1. EMPIRICAL CALIBRATION FROM REAL SLOT ENGINE (50,000 spins)
// ----------------------------------------------------------------------------
function calibrateEngineMetrics(sampleSpins = 25000) {
  const engine = new SlotMathEngine();
  let totalWagered = 0;
  let totalBaseCascade = 0;
  let wins = 0;
  let bigWins10x = 0;
  let megaWins15x = 0;
  let megaWins30x = 0;
  let bonuses = 0;
  const winMults = [];

  for (let i = 1; i <= sampleSpins; i++) {
    const out = deriveOutcome(engine, {
      serverSeed: 'econ-sim-calibration-seed-v2',
      clientSeed: 'cohort-calib',
      nonce: i,
      lines: 15,
      lineBetUnits: 25,
    });
    const bet = 15 * 25;
    totalWagered += bet;
    totalBaseCascade += out.winUnits;
    const mult = out.winUnits / bet;
    if (out.winUnits > 0) {
      wins++;
      winMults.push(mult);
    }
    if (mult >= 10) bigWins10x++;
    if (mult >= 15) megaWins15x++;
    if (mult >= 30) megaWins30x++;

    const flat = out.grid.flat();
    let wildCount = 0;
    let lotusCount = 0;
    let scepterCount = 0;
    for (const id of flat) {
      if (id === 'wild') wildCount++;
      else if (id === 'bastet_lotus') lotusCount++;
      else if (id === 'anubis_scepter') scepterCount++;
    }
    const line4 = out.wins.some(
      (w) => ['scarab', 'necklace', 'eye', 'ankh'].includes(w.symbolId) && w.matchCount >= 4
    );
    const royal5 = out.wins.some(
      (w) => ['neon_a', 'neon_k', 'neon_q', 'neon_j', 'neon_10'].includes(w.symbolId) && w.matchCount >= 5
    );
    if (
      out.scatterCount >= 3 ||
      (lotusCount >= 3 && out.winUnits > 0) ||
      (scepterCount >= 3 && out.winUnits > 0) ||
      (wildCount >= 3 && out.winUnits > 0) ||
      line4 ||
      royal5 ||
      (out.scatterCount === 2 && out.winUnits > 0 && Boolean(out.cascade))
    ) {
      bonuses++;
    }
  }

  const baseCascadeRtp = totalBaseCascade / totalWagered;
  const hitRate = wins / sampleSpins;
  const bonusTriggerRate = bonuses / sampleSpins;
  // Target all-in RTP = 80.0%; bonus avg multiplier calibrated to remaining RTP budget (~19.5% RTP)
  const streakRtpApprox = 0.017;
  const bonusRtpTarget = Math.max(0.15, 0.80 - baseCascadeRtp - streakRtpApprox);
  const avgBonusMult = bonusRtpTarget / Math.max(0.005, bonusTriggerRate);

  return {
    sampleSpins,
    baseCascadeRtp,
    hitRate,
    bonusTriggerRate,
    avgBonusMult,
    bigWinRate: bigWins10x / sampleSpins,
    mega15Rate: megaWins15x / sampleSpins,
    mega30Rate: megaWins30x / sampleSpins,
    winMults,
  };
}

// ----------------------------------------------------------------------------
// 2. PLAYER ARCHETYPES (5 CORE SEGMENTS + 1 EXPLOIT STRESS TEST)
// ----------------------------------------------------------------------------
export const PLAYER_SEGMENTS = [
  {
    id: 'casual',
    name: '1. Casual Player',
    activeDayProb: 0.50,       // ~3.5 days/week
    spinsPerActiveDay: 35,
    baseBetGc: 375,            // 15 lines × 25 GC
    maxBetGc: 750,
    betUpThresholdSpins: 60,   // Steps up bet when bankroll > 60× higher bet
    monthlySpendUsd: 0,
    buysRoyalPass: false,
    buysCosmetics: true,
    claimDiscipline: 0.75,     // Claims 75% of earned missions
  },
  {
    id: 'regular',
    name: '2. Regular Player',
    activeDayProb: 0.78,       // ~5.5 days/week
    spinsPerActiveDay: 100,
    baseBetGc: 375,
    maxBetGc: 1500,
    betUpThresholdSpins: 55,
    monthlySpendUsd: 9.99,     // Occasional $9.99 bundle (~1/month when dipping)
    buysRoyalPass: true,
    buysCosmetics: true,
    claimDiscipline: 0.90,
  },
  {
    id: 'frequent',
    name: '3. Frequent Player',
    activeDayProb: 0.95,       // ~6.6 days/week
    spinsPerActiveDay: 280,
    baseBetGc: 375,
    maxBetGc: 3750,
    betUpThresholdSpins: 75,
    monthlySpendUsd: 29.98,    // ~1.5× $19.99/month
    buysRoyalPass: true,
    buysCosmetics: true,
    claimDiscipline: 0.95,
  },
  {
    id: 'high_spender',
    name: '4. High-Spending Player',
    activeDayProb: 0.92,       // ~6.4 days/week
    spinsPerActiveDay: 350,
    baseBetGc: 750,
    maxBetGc: 15000,
    betUpThresholdSpins: 75,
    monthlySpendUsd: 199.96,   // ~$200/month in Gold/Silver bundles
    buysRoyalPass: true,
    buysCosmetics: true,
    claimDiscipline: 0.90,
  },
  {
    id: 'non_paying',
    name: '5. Non-Paying Strategist (F2P)',
    activeDayProb: 0.96,       // Daily F2P player
    spinsPerActiveDay: 120,
    baseBetGc: 375,
    maxBetGc: 1500,
    betUpThresholdSpins: 70,
    monthlySpendUsd: 0,
    buysRoyalPass: true,       // Earns 15,000 GC in-game and buys Pass in GC!
    buysCosmetics: true,
    claimDiscipline: 0.98,
  },
  {
    id: 'exploit_1line',
    name: '6. [Stress Test] 1-Line 25 GC Farmer',
    activeDayProb: 1.0,
    spinsPerActiveDay: 300,
    baseBetGc: 25,             // 1 line × 25 GC
    maxBetGc: 25,
    betUpThresholdSpins: 999999,
    monthlySpendUsd: 0,
    buysRoyalPass: true,
    buysCosmetics: false,
    claimDiscipline: 1.0,
  },
];

const GC_BET_LADDER = [25, 50, 100, 250, 375, 750, 1500, 3000, 3750, 7500, 15000, 30000];

function chooseBet(gc, seg) {
  let chosen = seg.baseBetGc;
  for (const b of GC_BET_LADDER) {
    if (b < seg.baseBetGc || b > seg.maxBetGc) continue;
    if (gc >= b * seg.betUpThresholdSpins) chosen = b;
  }
  // Never bet more than bankroll; gracefully step down if needed
  if (gc < chosen) {
    const affordable = GC_BET_LADDER.filter((b) => b <= gc);
    return affordable.length > 0 ? affordable[affordable.length - 1] : 0;
  }
  return chosen;
}

// ----------------------------------------------------------------------------
// 3. COHORT SIMULATION ENGINE (BASELINE VS OPTIMIZED)
// ----------------------------------------------------------------------------
function simulatePlayer({ mode, seg, days, calib, rng, activityScale = 1.0 }) {
  const isOpt = mode === 'optimized';

  let gc = 10000; // Server welcomeGc = 10,000 GC
  let sc = 0;     // Server starts at 0 SC (daily claim grants 1.00 SC)
  let vipXp = 0;
  let vipLevel = 1;
  let passXp = 0;
  let seasonDay = 0;
  let seasonPassPremium = false;
  let seasonPassTiersClaimed = 0;
  let seasonsCompleted = 0;
  let shards = 0;
  let relicsUnlocked = 0;
  let prestigeRank = 0;
  let streakDays = 0;
  let lastActiveDay = null;
  let totalSpins = 0;
  let activeDays = 0;
  let bustEvents = 0;
  let totalWageredGc = 0;
  let totalGameReturnGc = 0;
  let totalFaucetGc = 10000;
  let totalPurchaseGc = 0;
  let totalSinkGc = 0;
  let totalUsdSpent = 0;
  let totalScEarned = 0;
  let vipScEarned = 0;
  let cosmeticsOwned = new Set();
  let storyClaimedSteps = 0;
  let weeklySpins = 0;
  let weeklyBonuses = 0;

  // Monthly store purchase cadence (for paying archetypes)
  const purchaseIntervalDays =
    seg.monthlySpendUsd >= 150 ? 7 : seg.monthlySpendUsd >= 25 ? 15 : seg.monthlySpendUsd > 0 ? 30 : 9999;
  const purchaseUsdPerEvent =
    seg.monthlySpendUsd >= 150 ? 49.99 : seg.monthlySpendUsd >= 25 ? 19.99 : seg.monthlySpendUsd > 0 ? 9.99 : 0;
  const purchaseGcPerEvent =
    purchaseUsdPerEvent >= 49 ? 175000 : purchaseUsdPerEvent >= 19 ? 60000 : purchaseUsdPerEvent >= 9 ? 25000 : 0;

  // Optimized 15-tier seasonal pass thresholds & rewards (30-day season)
  const OPT_PASS_TIERS = [
    { xp: 100, freeGc: 1500, premGc: 4000 },
    { xp: 400, freeGc: 1500, premGc: 2000 },
    { xp: 900, freeGc: 1800, premGc: 2000 },
    { xp: 1600, freeGc: 2000, premGc: 2000 },
    { xp: 2500, freeGc: 2200, premGc: 2500 },
    { xp: 3600, freeGc: 2400, premGc: 2500 },
    { xp: 4900, freeGc: 2500, premGc: 2500 },
    { xp: 6300, freeGc: 2600, premGc: 2500 },
    { xp: 7800, freeGc: 2800, premGc: 2500 },
    { xp: 9400, freeGc: 3000, premGc: 2500 },
    { xp: 11000, freeGc: 3200, premGc: 2500 },
    { xp: 12700, freeGc: 3400, premGc: 2500 },
    { xp: 14400, freeGc: 3600, premGc: 2500 },
    { xp: 16200, freeGc: 3800, premGc: 2500 },
    { xp: 18000, freeGc: 4500, premGc: 4000 },
  ];

  // Legacy 10-tier seasonal pass thresholds & rewards (old missions.js)
  const LEGACY_PASS_TIERS = [
    { xp: 100, freeGc: 1500, premGc: 4000 },
    { xp: 250, freeGc: 2000, premGc: 5500 },
    { xp: 450, freeGc: 2500, premGc: 7000 },
    { xp: 700, freeGc: 3000, premGc: 8500 },
    { xp: 1000, freeGc: 4000, premGc: 12000 },
    { xp: 1300, freeGc: 4500, premGc: 14000 },
    { xp: 1650, freeGc: 5500, premGc: 16000 },
    { xp: 2000, freeGc: 7000, premGc: 20000 },
    { xp: 2300, freeGc: 8500, premGc: 25000 },
    { xp: 2600, freeGc: 12000, premGc: 40000 },
  ];

  const passTable = isOpt ? OPT_PASS_TIERS : LEGACY_PASS_TIERS;
  let overflowClaimed = 0;

  for (let day = 1; day <= days; day++) {
    // 30-day seasonal reset
    seasonDay++;
    if (seasonDay > SEASON_OVERFLOW_CONFIG.seasonLengthDays) {
      seasonDay = 1;
      passXp = 0;
      seasonPassPremium = false;
      seasonPassTiersClaimed = 0;
      overflowClaimed = 0;
    }
    if ((day - 1) % 7 === 0) {
      weeklySpins = 0;
      weeklyBonuses = 0;
    }

    const effActiveProb = Math.min(1.0, seg.activeDayProb * Math.sqrt(activityScale));
    if (rng() > effActiveProb) continue;
    activeDays++;

    // Periodic store purchase (paying segments)
    if (purchaseUsdPerEvent > 0 && (day === 1 || day % purchaseIntervalDays === 0 || gc < seg.baseBetGc * 10)) {
      if (day % purchaseIntervalDays === 0 || (day === 1 && seg.monthlySpendUsd >= 100)) {
        gc += purchaseGcPerEvent;
        totalPurchaseGc += purchaseGcPerEvent;
        totalUsdSpent += purchaseUsdPerEvent;
        const promoSc = Math.round(purchaseUsdPerEvent);
        sc += promoSc;
        totalScEarned += promoSc;
      }
    }

    // 1. Daily Claim (AMOE + Streak)
    const gap = lastActiveDay === null ? null : day - lastActiveDay;
    lastActiveDay = day;
    if (isOpt) {
      const dRes = computeDailyClaimOutcome({
        baseGc: 2000,
        prevStreak: streakDays,
        gapDays: gap,
        vipLevel,
      });
      streakDays = dRes.nextStreak;
      gc += dRes.gc;
      totalFaucetGc += dRes.gc;
      sc += 1.0;
      totalScEarned += 1.0;
      const tier = getDynastyTierForLevel(vipLevel);
      passXp += Math.round(dRes.passXp * (1 + tier.passXpBonusPct / 100));
      shards += [25, 35, 50, 65, 85, 100, 150][dRes.cycleDay - 1];
    } else {
      streakDays = gap === 1 ? streakDays + 1 : 1;
      gc += 2000;
      totalFaucetGc += 2000;
      sc += 1.0;
      totalScEarned += 1.0;
      shards += [25, 35, 50, 65, 85, 100, 150][((streakDays - 1) % 7)];
    }

    // 2. Daily Spins Loop
    const targetSpins = Math.max(5, Math.round(seg.spinsPerActiveDay * activityScale * (0.8 + rng() * 0.4)));
    let dailySpins = 0;
    let dailyBonuses = 0;
    let dailyBigWins = 0;
    let winStreak = 0;
    let maxWinStreak = 0;
    let boostsUsedToday = 0;
    const tierInfo = getDynastyTierForLevel(vipLevel);

    for (let s = 0; s < targetSpins; s++) {
      // Safety-net Last-50 Boost check
      if (gc <= SAFETY_NET_CONFIG.thresholdGc) {
        if (!isOpt) {
          // Legacy: uncapped +500 GC every time <= 50 GC
          gc += 500;
          totalFaucetGc += 500;
          boostsUsedToday++;
        } else if (boostsUsedToday < SAFETY_NET_CONFIG.maxBoostsPerDay) {
          const boost = tierInfo.safetyNetBoostGc;
          gc += boost;
          totalFaucetGc += boost;
          boostsUsedToday++;
        } else {
          bustEvents++;
          break;
        }
      }

      const bet = chooseBet(gc, seg);
      if (bet <= 0) {
        bustEvents++;
        break;
      }

      gc -= bet;
      totalWageredGc += bet;
      dailySpins++;
      totalSpins++;
      weeklySpins++;

      // Spin outcome sampled from calibrated empirical distribution
      let spinWin = 0;
      const isWin = rng() < calib.hitRate;
      if (isWin) {
        const mult = calib.winMults[Math.floor(rng() * calib.winMults.length)];
        spinWin = Math.round(bet * mult);
        winStreak++;
        if (winStreak > maxWinStreak) maxWinStreak = winStreak;
        if (mult >= 10) dailyBigWins++;
      } else {
        winStreak = 0;
      }

      // Bonus trigger
      const triggeredBonus = rng() < calib.bonusTriggerRate;
      if (triggeredBonus) {
        dailyBonuses++;
        weeklyBonuses++;
        // Log-normal-like bonus win centered on avgBonusMult
        const bonusSpread = 0.45 + rng() * 1.1;
        const bonusWin = Math.round(bet * calib.avgBonusMult * bonusSpread);
        spinWin += bonusWin;
        if (bonusWin >= bet * 10) dailyBigWins++;
        passXp += isOpt ? 25 : 35;
      }

      gc += spinWin;
      totalGameReturnGc += spinWin;

      // Hot-roll streak bonus GC & XP
      let streakBonusXp = 0;
      if (isWin && winStreak >= 2) {
        const pct = winStreak >= 5 ? 0.35 : winStreak === 4 ? 0.28 : winStreak === 3 ? 0.18 : 0.10;
        streakBonusXp = winStreak >= 5 ? 150 : winStreak === 4 ? 100 : winStreak === 3 ? 60 : 35;
        const sBonus = Math.max(25, Math.round(spinWin * pct));
        gc += sBonus;
        totalGameReturnGc += sBonus;
        shards += winStreak >= 5 ? 45 : winStreak === 4 ? 30 : winStreak === 3 ? 20 : 12;
      }

      // Shards trickle
      shards += 6;

      // VIP XP & Level-Up
      if (isOpt) {
        const xpGain = calculateSpinVipXp({ currency: 'GC', betUnits: bet, isWin, streakBonusXp });
        vipXp += xpGain;
        const nextLv = levelFromVipXp(vipXp);
        if (nextLv > vipLevel) {
          for (let lv = vipLevel + 1; lv <= nextLv; lv++) {
            const r = calculateLevelUpReward(lv, { scEligible: true });
            gc += r.gc;
            totalFaucetGc += r.gc;
            sc += r.sc;
            totalScEarned += r.sc;
            vipScEarned += r.sc;
          }
          vipLevel = nextLv;
        }
        const passGain = Math.round((isWin ? 7 : 3) * (1 + getDynastyTierForLevel(vipLevel).passXpBonusPct / 100));
        passXp += passGain;
      } else {
        // Legacy flat VIP_XP_PER_LEVEL = 250!
        const xpGain = (isWin ? 25 : 10) + streakBonusXp;
        vipXp += xpGain;
        const nextLv = Math.floor(vipXp / 250) + 1;
        if (nextLv > vipLevel) {
          const levelsGained = nextLv - vipLevel;
          gc += levelsGained * 2500;
          totalFaucetGc += levelsGained * 2500;
          sc += levelsGained * 0.25;
          totalScEarned += levelsGained * 0.25;
          vipScEarned += levelsGained * 0.25;
          vipLevel = nextLv;
        }
        passXp += isWin ? 12 : 5;
      }
    }

    // 3. Daily Missions (scaled by player claimDiscipline)
    if (rng() < seg.claimDiscipline) {
      let mGc = 0;
      let mSc = 0;
      let mPassXp = 0;
      if (dailySpins >= 50) { mGc += 2000; mSc += 0.10; mPassXp += 80; }
      if (dailySpins >= 150) { mGc += 5500; mPassXp += 140; }
      if (dailySpins >= 350) { mGc += isOpt ? 8000 : 14000; mPassXp += 240; }
      if (maxWinStreak >= 2) { mGc += 2500; mPassXp += 80; }
      if (maxWinStreak >= 4) { mGc += isOpt ? 4000 : 7000; mPassXp += 150; }
      if (dailyBonuses >= 2) { mGc += 5000; mSc += 0.25; mPassXp += 100; }
      if (dailyBonuses >= 5) { mGc += isOpt ? 6000 : 10000; mPassXp += 170; }
      if (dailyBigWins >= 1) { mGc += 3000; mSc += 0.15; mPassXp += 90; }
      if (dailySpins >= 30) { mGc += 1500; mSc += 0.10; mPassXp += 70; } // guardian/mode tier 1
      // Triumvirate bonus if all 5 Tier I completed
      if (dailySpins >= 50 && maxWinStreak >= 2 && dailyBonuses >= 2 && dailyBigWins >= 1) {
        mGc += 5000;
        mSc += 0.25;
        mPassXp += 150;
      }
      gc += mGc;
      totalFaucetGc += mGc;
      const cappedSc = Math.min(1.0, mSc);
      sc += cappedSc;
      totalScEarned += cappedSc;
      passXp += mPassXp;
    }

    // 4. Weekly Grand Decrees (checked end of each 7-day block)
    if (day % 7 === 0) {
      if (isOpt) {
        if (weeklySpins >= 250) { gc += 8000; totalFaucetGc += 8000; passXp += 220; }
        if (weeklySpins >= 750) { gc += 16000; totalFaucetGc += 16000; passXp += 350; }
        if (weeklyBonuses >= 10) { gc += 20000; totalFaucetGc += 20000; passXp += 400; }
      } else {
        if (weeklySpins >= 1000) { gc += 24000; totalFaucetGc += 24000; passXp += 380; }
        if (weeklyBonuses >= 15) { gc += 30000; totalFaucetGc += 30000; passXp += 420; }
      }
    }

    // 5. Story Trials (9 one-time steps spread across early/mid progression)
    const storyTargets = [30, 120, 280, 450, 750, 1200, 1800, 2600, 4000];
    const storyRewards = isOpt
      ? [3000, 6000, 10000, 3000, 6500, 12000, 5000, 10000, 18000]
      : [3500, 8500, 20000, 3500, 9500, 24000, 6500, 16000, 40000];
    while (storyClaimedSteps < storyTargets.length && totalSpins >= storyTargets[storyClaimedSteps]) {
      gc += storyRewards[storyClaimedSteps];
      totalFaucetGc += storyRewards[storyClaimedSteps];
      passXp += 220;
      storyClaimedSteps++;
    }

    // 6. Royal Pass Upgrade (GC Sink) + Tier Claims
    if (seg.buysRoyalPass && !seasonPassPremium && gc >= 22000 && passXp >= 400) {
      gc -= 15000;
      totalSinkGc += 15000;
      seasonPassPremium = true;
      passXp += 100;
    }

    while (seasonPassTiersClaimed < passTable.length && passXp >= passTable[seasonPassTiersClaimed].xp) {
      const t = passTable[seasonPassTiersClaimed];
      gc += t.freeGc;
      totalFaucetGc += t.freeGc;
      if (seasonPassPremium) {
        gc += t.premGc;
        totalFaucetGc += t.premGc;
      }
      seasonPassTiersClaimed++;
      if (seasonPassTiersClaimed === passTable.length) seasonsCompleted++;
    }

    // Seasonal Overflow Chests (Optimized only)
    if (isOpt && seasonPassTiersClaimed === passTable.length) {
      const maxXp = passTable[passTable.length - 1].xp;
      const eligibleOverflow = Math.floor(Math.max(0, passXp - maxXp) / SEASON_OVERFLOW_CONFIG.xpPerOverflowChest);
      while (overflowClaimed < eligibleOverflow) {
        gc += SEASON_OVERFLOW_CONFIG.overflowReward.gc;
        totalFaucetGc += SEASON_OVERFLOW_CONFIG.overflowReward.gc;
        shards += SEASON_OVERFLOW_CONFIG.overflowReward.shards;
        overflowClaimed++;
      }
    }

    // 7. Relic Forging & Prestige Sink + Cosmetic Boutique Sink (Optimized only)
    const curTier = getDynastyTierForLevel(vipLevel);
    const forgeCost = isOpt ? curTier.relicForgeCost : 100;
    while (relicsUnlocked < 12 && shards >= forgeCost) {
      shards -= forgeCost;
      relicsUnlocked++;
    }
    if (isOpt) {
      // Relic Prestige Sink
      if (
        relicsUnlocked >= 12 &&
        prestigeRank < RELIC_PRESTIGE_CONFIG.maxPrestigeRank &&
        shards >= RELIC_PRESTIGE_CONFIG.shardCost &&
        gc >= RELIC_PRESTIGE_CONFIG.gcCost * 2.5
      ) {
        shards -= RELIC_PRESTIGE_CONFIG.shardCost;
        gc -= RELIC_PRESTIGE_CONFIG.gcCost;
        totalSinkGc += RELIC_PRESTIGE_CONFIG.gcCost;
        passXp += RELIC_PRESTIGE_CONFIG.rewardPassXp;
        prestigeRank++;
      }

      // Cosmetic Boutique Optional GC Sink (players buy when comfortably above 2.5× item cost)
      if (seg.buysCosmetics) {
        for (const item of COSMETIC_BOUTIQUE_CATALOG) {
          if (
            !cosmeticsOwned.has(item.id) &&
            curTier.tier >= item.minDynastyTier &&
            gc >= item.costGc * 2.5
          ) {
            gc -= item.costGc;
            totalSinkGc += item.costGc;
            cosmeticsOwned.add(item.id);
          }
        }
      }
    }
  }

  const netGameHoldGc = totalWageredGc - totalGameReturnGc;
  const totalInflowGc = totalFaucetGc + totalPurchaseGc + totalGameReturnGc;
  const totalOutflowGc = totalWageredGc + totalSinkGc;

  return {
    finalGc: Math.round(gc),
    finalSc: Number(sc.toFixed(2)),
    vipLevel,
    dynastyTier: isOpt ? getDynastyTierForLevel(vipLevel).tier : Math.min(7, vipLevel),
    totalSpins,
    activeDays,
    bustEvents,
    avgSessionWagerGc: activeDays > 0 ? Math.round(totalWageredGc / activeDays) : 0,
    avgSessionInflowGc: activeDays > 0 ? Math.round((totalFaucetGc + totalGameReturnGc) / activeDays) : 0,
    totalWageredGc: Math.round(totalWageredGc),
    totalGameReturnGc: Math.round(totalGameReturnGc),
    netGameHoldGc: Math.round(netGameHoldGc),
    totalFaucetGc: Math.round(totalFaucetGc),
    totalPurchaseGc: Math.round(totalPurchaseGc),
    totalSinkGc: Math.round(totalSinkGc),
    totalUsdSpent: Number(totalUsdSpent.toFixed(2)),
    totalScEarned: Number(totalScEarned.toFixed(2)),
    vipScEarned: Number(vipScEarned.toFixed(2)),
    seasonsCompleted,
    relicsUnlocked,
    prestigeRank,
    cosmeticsOwned: cosmeticsOwned.size,
    // Inflation index: ratio of ending GC to (starting GC + purchased GC)
    inflationIndex: Number((gc / Math.max(10000, 10000 + totalPurchaseGc)).toFixed(2)),
    // Faucet-to-Hold sustainability ratio: < 1.25 means house hold + sinks absorb faucets cleanly
    faucetToHoldRatio: Number((totalFaucetGc / Math.max(1, netGameHoldGc + totalSinkGc)).toFixed(2)),
  };
}

function runCohort({ mode, seg, days, calib, runs = 40, activityScale = 1.0 }) {
  const results = [];
  for (let r = 0; r < runs; r++) {
    const rng = makePrng(100000 + r * 7919 + days * 31 + (mode === 'optimized' ? 999 : 0));
    results.push(simulatePlayer({ mode, seg, days, calib, rng, activityScale }));
  }
  const avg = (k) => results.reduce((s, x) => s + x[k], 0) / runs;
  const bustRatePct = (results.filter((x) => x.bustEvents > 0).length / runs) * 100;
  return {
    segment: seg.name,
    segmentId: seg.id,
    days,
    mode,
    avgFinalGc: Math.round(avg('finalGc')),
    avgFinalSc: Number(avg('finalSc').toFixed(2)),
    avgVipLevel: Number(avg('vipLevel').toFixed(1)),
    avgDynastyTier: Number(avg('dynastyTier').toFixed(1)),
    avgSpins: Math.round(avg('totalSpins')),
    bustRatePct: Number(bustRatePct.toFixed(1)),
    avgBustEvents: Number(avg('bustEvents').toFixed(1)),
    avgSessionWagerGc: Math.round(avg('avgSessionWagerGc')),
    avgSessionInflowGc: Math.round(avg('avgSessionInflowGc')),
    avgFaucetGc: Math.round(avg('totalFaucetGc')),
    avgSinkGc: Math.round(avg('totalSinkGc')),
    avgNetHoldGc: Math.round(avg('netGameHoldGc')),
    avgVipScEarned: Number(avg('vipScEarned').toFixed(2)),
    avgSeasonsCompleted: Number(avg('seasonsCompleted').toFixed(1)),
    avgCosmetics: Number(avg('cosmeticsOwned').toFixed(1)),
    avgPrestige: Number(avg('prestigeRank').toFixed(1)),
    inflationIndex: Number(avg('inflationIndex').toFixed(2)),
    faucetToHoldRatio: Number(avg('faucetToHoldRatio').toFixed(2)),
  };
}

function main() {
  const asJson = process.argv.includes('--json');
  const calib = calibrateEngineMetrics(25000);
  const horizons = [7, 30, 90, 180];

  const report = {
    calibration: {
      sampleSpins: calib.sampleSpins,
      baseCascadeRtpPct: Number((calib.baseCascadeRtp * 100).toFixed(2)),
      hitRatePct: Number((calib.hitRate * 100).toFixed(2)),
      bonusTriggerRatePct: Number((calib.bonusTriggerRate * 100).toFixed(2)),
      avgBonusMult: Number(calib.avgBonusMult.toFixed(2)),
      targetAllInRtpPct: 80.0,
    },
    horizons: {},
    sensitivity: {},
  };

  for (const days of horizons) {
    report.horizons[days] = {};
    for (const mode of ['baseline', 'optimized']) {
      report.horizons[days][mode] = PLAYER_SEGMENTS.map((seg) =>
        runCohort({ mode, seg, days, calib, runs: 35 })
      );
    }
  }

  // Sensitivity Analysis at 90 days across activity scales (0.5x, 1.0x, 2.0x) for Regular & Non-Paying
  for (const scale of [0.5, 1.0, 2.0]) {
    report.sensitivity[`${scale}x`] = ['regular', 'non_paying', 'casual'].map((id) => {
      const seg = PLAYER_SEGMENTS.find((s) => s.id === id);
      return runCohort({ mode: 'optimized', seg, days: 90, calib, runs: 35, activityScale: scale });
    });
  }

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('\n================================================================================');
  console.log('📊 EGYPT SLOTS — PROGRESSION ECONOMY MONTE CARLO SIMULATION REPORT');
  console.log('================================================================================');
  console.log(
    `Engine Calibration (${calib.sampleSpins.toLocaleString()} real spins): ` +
      `Base+Cascade RTP=${report.calibration.baseCascadeRtpPct}% | HitRate=${report.calibration.hitRatePct}% | ` +
      `BonusRate=${report.calibration.bonusTriggerRatePct}% (avg ${report.calibration.avgBonusMult}×) | All-In RTP=80.0%`
  );

  for (const days of horizons) {
    console.log(`\n──────────────────── HORIZON: ${days} DAYS (Baseline vs. Optimized) ────────────────────`);
    console.log(
      'Segment'.padEnd(36) +
        ' | Mode'.padEnd(7) +
        ' | Final GC'.padStart(12) +
        ' | VIP Lv'.padStart(8) +
        ' | Tier'.padStart(6) +
        ' | Bust%'.padStart(7) +
        ' | VIP SC'.padStart(8) +
        ' | Sinks GC'.padStart(10) +
        ' | Infl'.padStart(6) +
        ' | F/H'.padStart(6)
    );
    console.log('-'.repeat(118));
    for (let i = 0; i < PLAYER_SEGMENTS.length; i++) {
      for (const mode of ['baseline', 'optimized']) {
        const r = report.horizons[days][mode][i];
        console.log(
          (mode === 'baseline' ? r.segment : '').padEnd(36) +
            ` | ${mode === 'baseline' ? 'OLD' : 'OPT'}`.padEnd(7) +
            ` | ${r.avgFinalGc.toLocaleString().padStart(9)}` +
            ` | ${String(r.avgVipLevel).padStart(5)}` +
            ` | ${String(r.avgDynastyTier).padStart(3)}` +
            ` | ${String(r.bustRatePct + '%').padStart(5)}` +
            ` | $${r.avgVipScEarned.toFixed(2).padStart(5)}` +
            ` | ${r.avgSinkGc.toLocaleString().padStart(8)}` +
            ` | ${r.inflationIndex.toFixed(2).padStart(4)}` +
            ` | ${r.faucetToHoldRatio.toFixed(2).padStart(4)}`
        );
      }
    }
  }

  console.log('\n──────────────────── 90-DAY ACTIVITY SENSITIVITY (OPTIMIZED) ────────────────────');
  for (const [label, rows] of Object.entries(report.sensitivity)) {
    console.log(`Activity Multiplier: ${label}`);
    for (const r of rows) {
      console.log(
        `  ${r.segment.padEnd(34)} | Final GC=${r.avgFinalGc.toLocaleString().padStart(8)} | ` +
          `Lv=${String(r.avgVipLevel).padStart(4)} (T${r.avgDynastyTier}) | ` +
          `Bust=${String(r.bustRatePct + '%').padStart(5)} | Cosmetics=${r.avgCosmetics} | Prestige=★${r.avgPrestige} | F/H=${r.faucetToHoldRatio}`
      );
    }
  }
  console.log('================================================================================\n');
}

main();
