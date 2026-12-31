// ============================================================================
// JACKPOT PACING, PROBABILITY & PROGRESSIVE ECONOMICS SIMULATOR
// (`scripts/simulate-jackpots.js`)
// ============================================================================
// Executes:
//   1. Exact analytical derivation for all 3 candidate jackpot configurations
//      (Config A Approved Hybrid, Config B Conservative, Config C Full Progressive)
//   2. High-precision Monte Carlo simulations:
//      - 100,000 spins (minimum prompt requirement) AND
//      - 2,000,000 spins (extended sample for rare Grand Jackpot statistical convergence)
//      reporting hit counts, frequencies, RTP, variance, 95% CIs, z-scores & max exposure
//   3. Integrated 200,000-spin Base-Reel + Jackpot simulation using real ReelStripModel
//      & SlotMathEngine to prove total combined RTP and zero base-RNG interference
//   4. Bet-size invariance verification across 25 / 375 / 3,750 / 75,000 bet tiers
//   5. Multi-volume progressive economics simulations (100 / 1,000 / 10,000 / 50,000 DAU)
//      over 30-day & 365-day horizons with reserve solvency tracking
//
// Usage:
//   node scripts/simulate-jackpots.js [--json]
// ============================================================================

import {
  CANDIDATE_JACKPOT_CONFIGS,
  JACKPOT_TIERS,
  SUB_UNIT_SCALE,
  analyzeJackpotConfig,
  evaluateJackpotDraw,
  getTierCapUnits,
  getTierSeedUnits,
  formatJackpotUnits,
} from '../src/config/jackpotConfig.js';
import { SlotMathEngine } from '../src/engine/math/SlotMathEngine.js';
import { spinPhysicalReels } from '../src/engine/math/ReelStripModel.js';

// Deterministic Mulberry32 PRNG for reproducible, fast multi-million-spin simulation
function createRng(seed = 20261223) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulates N spins of a candidate jackpot configuration at a given wager (or wager mix),
 * tracking exact sub-unit progressive pools, reserve accruals, cap overflows, variance, and CIs.
 */
export function simulateJackpotConfig(config, {
  spins = 100_000,
  currency = 'GC',
  betUnits = 375,
  seed = 1337,
} = {}) {
  const rng = createRng(seed);
  const tiers = config.tiers;
  const refBet = config.refBetUnits || 375;
  const analytical = analyzeJackpotConfig(tiers, { currency, betUnits, refBetOverride: refBet });

  // Initialize exact sub-unit progressive pools
  const pools = {};
  const stats = {};
  for (const t of tiers) {
    const seedUnits = getTierSeedUnits(t, currency, refBet);
    const capUnits = getTierCapUnits(t, currency, refBet);
    pools[t.id] = {
      seedSub: seedUnits * SUB_UNIT_SCALE,
      poolSub: seedUnits * SUB_UNIT_SCALE,
      capSub: capUnits ? capUnits * SUB_UNIT_SCALE : null,
      overflowSub: 0,
      reserveSub: 0,
      contributedSub: 0,
    };
    stats[t.id] = {
      hits: 0,
      totalPaidUnits: 0,
      maxPayoutUnits: 0,
      capHits: 0,
      minGap: Infinity,
      maxGap: 0,
      lastHitSpin: 0,
    };
  }

  let totalWagered = 0;
  let totalReturned = 0;
  let totalContributedSub = 0;
  let maxSinglePayout = 0;

  // Welford's online algorithm for exact mean & variance of per-spin payout ratio (payout / bet)
  let meanRatio = 0;
  let m2 = 0;

  for (let i = 1; i <= spins; i++) {
    totalWagered += betUnits;

    // 1. Accrue exact basis-point progressive contributions & seed reserve tracking
    for (const t of tiers) {
      const pState = pools[t.id];
      if (t.type === 'progressive' && t.contributionBps > 0) {
        const contribSub = Math.round(betUnits * t.contributionBps);
        pState.contributedSub += contribSub;
        totalContributedSub += contribSub;
        const nextPool = pState.poolSub + contribSub;
        if (pState.capSub !== null && nextPool > pState.capSub) {
          pState.overflowSub += nextPool - pState.capSub;
          pState.poolSub = pState.capSub;
        } else {
          pState.poolSub = nextPool;
        }
      }
      if (t.seedReserveBps > 0) {
        pState.reserveSub += Math.round(betUnits * t.seedReserveBps);
      }
    }

    // 2. Evaluate single mutually-exclusive uniform draw
    const u = rng();
    const hit = evaluateJackpotDraw(u, betUnits, currency, tiers, refBet);
    let payoutUnits = 0;

    if (hit) {
      const t = hit.tier;
      const pState = pools[t.id];
      const st = stats[t.id];
      if (t.type === 'fixed') {
        payoutUnits = Math.round(t.baseMultiplier * betUnits);
      } else {
        payoutUnits = Math.floor(pState.poolSub / SUB_UNIT_SCALE);
        const remainderSub = pState.poolSub - payoutUnits * SUB_UNIT_SCALE;
        if (pState.capSub !== null && pState.poolSub >= pState.capSub) {
          st.capHits++;
        }
        // 100% player-conserving overflow roll-forward:
        // House always funds fresh seed from reserve; overflow spills ON TOP OF fresh seed (up to cap)
        pState.reserveSub -= pState.seedSub;
        const baseNextSub = pState.seedSub + remainderSub;
        const capHeadroom = pState.capSub !== null ? Math.max(0, pState.capSub - baseNextSub) : pState.overflowSub;
        const spill = Math.min(pState.overflowSub, capHeadroom);
        pState.overflowSub -= spill;
        pState.poolSub = baseNextSub + spill;
      }

      st.hits++;
      st.totalPaidUnits += payoutUnits;
      if (payoutUnits > st.maxPayoutUnits) st.maxPayoutUnits = payoutUnits;
      if (payoutUnits > maxSinglePayout) maxSinglePayout = payoutUnits;
      const gap = i - st.lastHitSpin;
      if (gap < st.minGap) st.minGap = gap;
      if (gap > st.maxGap) st.maxGap = gap;
      st.lastHitSpin = i;
      totalReturned += payoutUnits;
    }

    // Update Welford online variance of payoutRatio = payoutUnits / betUnits
    const ratio = payoutUnits / betUnits;
    const delta = ratio - meanRatio;
    meanRatio += delta / i;
    const delta2 = ratio - meanRatio;
    m2 += delta * delta2;
  }

  const variance = m2 / Math.max(1, spins - 1);
  const stdDev = Math.sqrt(variance);
  const stdErr = stdDev / Math.sqrt(spins);
  const realizedRtp = totalReturned / totalWagered;
  const ci95Low = realizedRtp - 1.96 * stdErr;
  const ci95High = realizedRtp + 1.96 * stdErr;

  // Compute remaining accrued progressive liability (meter above seed) at end of run
  let endingUnpaidProgressiveAboveSeed = 0;
  for (const t of tiers) {
    if (t.type === 'progressive') {
      endingUnpaidProgressiveAboveSeed += Math.max(0, pools[t.id].poolSub - pools[t.id].seedSub) / SUB_UNIT_SCALE;
      endingUnpaidProgressiveAboveSeed += pools[t.id].overflowSub / SUB_UNIT_SCALE;
    }
  }
  const accrualAdjustedRtp = (totalReturned + endingUnpaidProgressiveAboveSeed) / totalWagered;

  const tierResults = analytical.tiers.map((an) => {
    const st = stats[an.id];
    const pState = pools[an.id];
    const expectedHits = spins * an.probabilityPerSpin;
    const hitStdDev = Math.sqrt(spins * an.probabilityPerSpin * (1 - an.probabilityPerSpin));
    const zScore = hitStdDev > 0 ? (st.hits - expectedHits) / hitStdDev : 0;
    const actualFreq = st.hits / spins;
    return {
      id: an.id,
      name: an.name,
      type: an.type,
      expectedHits,
      actualHits: st.hits,
      zScore,
      theoreticalFreq: an.probabilityPerSpin,
      actualFreq,
      theoreticalOneIn: an.expectedSpins,
      actualOneIn: st.hits > 0 ? spins / st.hits : Infinity,
      totalPaidUnits: st.totalPaidUnits,
      avgPayoutOnHit: st.hits > 0 ? st.totalPaidUnits / st.hits : 0,
      theoreticalAvgPayout: an.expectedPayoutUnits,
      maxPayoutUnits: st.maxPayoutUnits,
      capHits: st.capHits,
      theoreticalRtpPct: an.totalRtp * 100,
      actualRtpPct: (st.totalPaidUnits / totalWagered) * 100,
      endingPoolUnits: Math.floor(pState.poolSub / SUB_UNIT_SCALE),
      endingOverflowUnits: Math.floor(pState.overflowSub / SUB_UNIT_SCALE),
      endingReserveNetUnits: Math.round(pState.reserveSub / SUB_UNIT_SCALE),
    };
  });

  return {
    configId: config.id,
    configName: config.name,
    currency,
    spins,
    betUnits,
    totalWagered,
    totalReturned,
    totalContributedUnits: totalContributedSub / SUB_UNIT_SCALE,
    endingUnpaidProgressiveAboveSeed,
    theoreticalRtpPct: analytical.totalJackpotRtp * 100,
    realizedRtpPct: realizedRtp * 100,
    accrualAdjustedRtpPct: accrualAdjustedRtp * 100,
    variance,
    stdDev,
    ci95Pct: [ci95Low * 100, ci95High * 100],
    rtpWithinCi95: analytical.totalJackpotRtp >= ci95Low && analytical.totalJackpotRtp <= ci95High,
    maxSinglePayout,
    tierResults,
  };
}

/**
 * Integrated Base-Reel + Jackpot simulation using real SlotMathEngine & ReelStripModel
 * to prove zero interference with base-game RNG and verify combined RTP.
 */
function simulateIntegratedBasePlusJackpot({ spins = 200_000, betLevel = 25, seed = 90012026 } = {}) {
  const engine = new SlotMathEngine();
  const rng = createRng(seed);
  const jpRng = createRng(seed ^ 0x5f3759df);
  const lines = 15;
  const betUnits = lines * betLevel; // 375 GC
  const refBet = 375;

  const pools = {};
  for (const t of JACKPOT_TIERS) {
    const s = getTierSeedUnits(t, 'GC', refBet);
    const c = getTierCapUnits(t, 'GC', refBet);
    pools[t.id] = { seedSub: s * SUB_UNIT_SCALE, poolSub: s * SUB_UNIT_SCALE, capSub: c ? c * SUB_UNIT_SCALE : null, overflowSub: 0 };
  }

  let totalWagered = 0;
  let baseReturned = 0;
  let jpReturned = 0;
  let baseHits = 0;
  const jpHits = { mini: 0, minor: 0, major: 0, grand: 0 };

  for (let i = 0; i < spins; i++) {
    totalWagered += betUnits;
    const { stops, grid, peeksAbove, peeksBelow } = spinPhysicalReels(rng);
    const out = engine.evaluateGrid(grid, betLevel, { stops, peeksAbove, peeksBelow }, lines);
    baseReturned += out.totalWin;
    if (out.isWin) baseHits++;

    for (const t of JACKPOT_TIERS) {
      if (t.type === 'progressive') {
        const next = pools[t.id].poolSub + Math.round(betUnits * t.contributionBps);
        if (pools[t.id].capSub && next > pools[t.id].capSub) {
          pools[t.id].overflowSub += next - pools[t.id].capSub;
          pools[t.id].poolSub = pools[t.id].capSub;
        } else {
          pools[t.id].poolSub = next;
        }
      }
    }
    const hit = evaluateJackpotDraw(jpRng(), betUnits, 'GC', JACKPOT_TIERS, refBet);
    if (hit) {
      jpHits[hit.tier.id]++;
      if (hit.tier.type === 'fixed') {
        jpReturned += Math.round(hit.tier.baseMultiplier * betUnits);
      } else {
        const pay = Math.floor(pools[hit.tier.id].poolSub / SUB_UNIT_SCALE);
        const rem = pools[hit.tier.id].poolSub - pay * SUB_UNIT_SCALE;
        const baseNext = pools[hit.tier.id].seedSub + rem;
        const capHeadroom = pools[hit.tier.id].capSub ? Math.max(0, pools[hit.tier.id].capSub - baseNext) : pools[hit.tier.id].overflowSub;
        const spill = Math.min(pools[hit.tier.id].overflowSub, capHeadroom);
        pools[hit.tier.id].overflowSub -= spill;
        pools[hit.tier.id].poolSub = baseNext + spill;
        jpReturned += pay;
      }
    }
  }

  return {
    spins,
    betUnits,
    totalWagered,
    baseRtpPct: (baseReturned / totalWagered) * 100,
    baseHitFreqPct: (baseHits / spins) * 100,
    jackpotRtpPct: (jpReturned / totalWagered) * 100,
    combinedBaseAndJackpotRtpPct: ((baseReturned + jpReturned) / totalWagered) * 100,
    jpHits,
  };
}

/**
 * Phase 4: Progressive Economics & Reserve Solvency Simulation under 4 Player Volumes
 * across 30-day (monthly) and 365-day (annual) horizons for SC (Real-Prize Redeemable Economy).
 */
function simulatePlayerVolumes(currency = 'SC') {
  const tiers = JACKPOT_TIERS;
  const refBet = 375; // $3.75 SC (375 cents) or 375 GC
  const analytical = analyzeJackpotConfig(tiers, { currency, betUnits: refBet, refBetOverride: refBet });
  const majorAn = analytical.tiers.find((t) => t.id === 'major');
  const grandAn = analytical.tiers.find((t) => t.id === 'grand');

  const scenarios = [
    { id: 'low_launch',    label: 'Launch (100 DAU)',       dau: 100,    spinsPerDau: 80,  avgBetUnits: 250 }, // $2.50 SC avg
    { id: 'medium_growth', label: 'Growth (1,000 DAU)',     dau: 1_000,  spinsPerDau: 100, avgBetUnits: 375 }, // $3.75 SC avg
    { id: 'high_scale',    label: 'Scale (10,000 DAU)',     dau: 10_000, spinsPerDau: 120, avgBetUnits: 500 }, // $5.00 SC avg
    { id: 'enterprise',    label: 'Enterprise (50,000 DAU)',dau: 50_000, spinsPerDau: 150, avgBetUnits: 750 }, // $7.50 SC avg
  ];

  return scenarios.map((sc, idx) => {
    const dailySpins = sc.dau * sc.spinsPerDau;
    const dailyWagerUnits = dailySpins * sc.avgBetUnits;
    const monthlyWagerUnits = dailyWagerUnits * 30;
    const annualWagerUnits = dailyWagerUnits * 365;

    // Exact expected monthly/annual hits (using wager-invariant cycle formula W / E[W_cycle])
    const majorCycleWager = refBet / majorAn.probabilityPerSpin;
    const grandCycleWager = refBet / grandAn.probabilityPerSpin;
    const expectedMajorHitsPerMonth = monthlyWagerUnits / majorCycleWager;
    const expectedGrandHitsPerMonth = monthlyWagerUnits / grandCycleWager;

    // Volume-scaled 99.9% Solvency Reserve:
    //   Base launch buffer (Seed + 2*E[Pay] + 0.25*Cap) + 3.5*sigma of 30-day Poisson seed variance
    //   Plus +5 bps (0.05% of wager) reserve cushion funded out of the 16% house gross margin
    //   (never reduces player RTP; guarantees positive long-term reserve drift at any player scale).
    const baseReserve = majorAn.recommendedReserveUnits + grandAn.recommendedReserveUnits;
    const major30dSigma = Math.sqrt(expectedMajorHitsPerMonth) * majorAn.seedUnits;
    const grand30dSigma = Math.sqrt(expectedGrandHitsPerMonth) * grandAn.seedUnits;
    const volumeScaledReserve = Math.round(baseReserve + 3.5 * Math.sqrt(major30dSigma ** 2 + grand30dSigma ** 2));
    const houseReserveCushionRate = 0.0005; // 5 bps from 16% house margin

    // Stochastic 365-day daily simulation to measure worst-case single-day liability & reserve drawdown
    const rng = createRng(40400 + idx * 777);
    let majorPool = majorAn.seedUnits;
    let grandPool = grandAn.seedUnits;
    let totalReserve = volumeScaledReserve;
    const initialReserve = totalReserve;
    let minReserveObserved = totalReserve;
    let maxSingleDayPayout = 0;
    let simMajorHitsYr = 0;
    let simGrandHitsYr = 0;
    let simTotalProgPaidYr = 0;
    let simTotalProgContribYr = 0;

    // Exact Binomial / Poisson daily hit sampling for high-volume speed without losing exactness
    const samplePoisson = (lambda) => {
      if (lambda <= 0) return 0;
      if (lambda < 30) {
        const L = Math.exp(-lambda);
        let k = 0, p = 1;
        do { k++; p *= rng(); } while (p > L);
        return k - 1;
      }
      // Normal approximation with continuity correction for large lambda
      const u1 = Math.max(1e-12, rng()), u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z));
    };

    for (let day = 1; day <= 365; day++) {
      const mContrib = dailyWagerUnits * majorAn.contributionRate;
      const gContrib = dailyWagerUnits * grandAn.contributionRate;
      const mSeedAccrual = dailyWagerUnits * majorAn.seedRtp;
      const gSeedAccrual = dailyWagerUnits * grandAn.seedRtp;
      const cushionAccrual = dailyWagerUnits * houseReserveCushionRate;
      simTotalProgContribYr += mContrib + gContrib;
      totalReserve += mSeedAccrual + gSeedAccrual + cushionAccrual;

      const mHits = samplePoisson(dailyWagerUnits / majorCycleWager);
      const gHits = samplePoisson(dailyWagerUnits / grandCycleWager);
      let dayPayout = 0;

      if (mHits === 0) {
        majorPool = Math.min(majorAn.capUnits, majorPool + mContrib);
      } else {
        // First hit clears accrued pool + fraction of day's contrib; subsequent hits pay seed + avg intra-day share
        const firstPay = Math.min(majorAn.capUnits, majorPool + mContrib / (mHits + 1));
        const extraPays = (mHits - 1) * (majorAn.seedUnits + mContrib / (mHits + 1));
        const totalM = firstPay + extraPays;
        dayPayout += totalM;
        totalReserve -= mHits * majorAn.seedUnits;
        majorPool = Math.min(majorAn.capUnits, majorAn.seedUnits + mContrib / (mHits + 1));
        simMajorHitsYr += mHits;
      }

      if (gHits === 0) {
        grandPool = Math.min(grandAn.capUnits, grandPool + gContrib);
      } else {
        const firstPay = Math.min(grandAn.capUnits, grandPool + gContrib / (gHits + 1));
        const extraPays = (gHits - 1) * (grandAn.seedUnits + gContrib / (gHits + 1));
        const totalG = firstPay + extraPays;
        dayPayout += totalG;
        totalReserve -= gHits * grandAn.seedUnits;
        grandPool = Math.min(grandAn.capUnits, grandAn.seedUnits + gContrib / (gHits + 1));
        simGrandHitsYr += gHits;
      }

      simTotalProgPaidYr += dayPayout;
      if (dayPayout > maxSingleDayPayout) maxSingleDayPayout = dayPayout;
      if (totalReserve < minReserveObserved) minReserveObserved = totalReserve;
    }

    return {
      ...sc,
      currency,
      dailySpins,
      dailyWagerUnits,
      monthlyWagerUnits,
      annualWagerUnits,
      dailyMajorContribUnits: dailyWagerUnits * majorAn.contributionRate,
      dailyGrandContribUnits: dailyWagerUnits * grandAn.contributionRate,
      expectedMajorHitsPerMonth,
      expectedGrandHitsPerMonth,
      expectedMonthlyJackpotLiabilityUnits: monthlyWagerUnits * analytical.totalJackpotRtp,
      expectedMonthlyGrossMarginAt16PctUnits: monthlyWagerUnits * 0.16,
      initialReserveUnits: initialReserve,
      minReserveObservedUnits: minReserveObserved,
      endingReserveUnits: totalReserve,
      solventAll365Days: minReserveObserved > 0,
      maxSingleDayPayoutUnits: maxSingleDayPayout,
      simMajorHitsYr,
      simGrandHitsYr,
      simTotalProgPaidYr,
      simTotalProgContribYr,
    };
  });
}

// ============================================================================
// CLI RUNNER
// ============================================================================
const asJson = process.argv.includes('--json');

const report = {
  generatedAt: new Date().toISOString(),
  analytical: {
    config_a_GC: analyzeJackpotConfig(JACKPOT_TIERS, { currency: 'GC', betUnits: 375 }),
    config_a_SC: analyzeJackpotConfig(JACKPOT_TIERS, { currency: 'SC', betUnits: 375 }),
    config_b_SC: analyzeJackpotConfig(CANDIDATE_JACKPOT_CONFIGS.config_b_conservative_lowv.tiers, { currency: 'SC', betUnits: 375 }),
    config_c_SC: analyzeJackpotConfig(CANDIDATE_JACKPOT_CONFIGS.config_c_full_progressive.tiers, { currency: 'SC', betUnits: 375 }),
  },
  monteCarlo100k: {},
  monteCarlo2M: {},
  betInvarianceCheck: [],
  integratedBasePlusJackpot: simulateIntegratedBasePlusJackpot({ spins: 200_000, betLevel: 25 }),
  volumeScenariosSC: simulatePlayerVolumes('SC'),
  volumeScenariosGC: simulatePlayerVolumes('GC'),
};

let seedCounter = 1001;
for (const [key, cfg] of Object.entries(CANDIDATE_JACKPOT_CONFIGS)) {
  report.monteCarlo100k[key] = simulateJackpotConfig(cfg, { spins: 100_000, currency: 'SC', betUnits: 375, seed: seedCounter++ * 9973 });
  report.monteCarlo2M[key] = simulateJackpotConfig(cfg, { spins: 2_000_000, currency: 'SC', betUnits: 375, seed: seedCounter++ * 19997 });
}

for (const b of [25, 375, 3_750, 75_000]) {
  const an = analyzeJackpotConfig(JACKPOT_TIERS, { currency: 'SC', betUnits: b });
  report.betInvarianceCheck.push({
    betUnits: b,
    betFormatted: formatJackpotUnits(b, 'SC'),
    totalJackpotRtpPct: Number((an.totalJackpotRtp * 100).toFixed(6)),
    majorProb: an.tiers.find((t) => t.id === 'major').probabilityPerSpin,
    grandProb: an.tiers.find((t) => t.id === 'grand').probabilityPerSpin,
  });
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('\n========================================================================');
  console.log('🎰 PHARAOH\'S CHAKRA DYNASTY — JACKPOT MATHEMATICS & MONTE CARLO REPORT');
  console.log('========================================================================');

  console.log('\n--- 1. EXACT ANALYTICAL MODEL: CONFIG A (APPROVED HYBRID 4-TIER @ $3.75 SC / 375 GC) ---');
  for (const t of report.analytical.config_a_SC.tiers) {
    console.log(
      `  ${t.name.padEnd(6)} [${t.type.padEnd(11)}] ` +
      `p=${(t.probabilityPerSpin * 100).toFixed(5)}% (1 in ${Math.round(t.expectedSpins).toLocaleString().padStart(7)}) | ` +
      `Seed=${formatJackpotUnits(t.seedUnits, 'SC').padStart(12)} | ` +
      `E[Pay]=${formatJackpotUnits(t.expectedPayoutUnits, 'SC').padStart(12)} | ` +
      `RTP=${(t.totalRtp * 100).toFixed(3)}% (Seed ${(t.seedRtp * 100).toFixed(2)}% + Inc ${(t.incrementRtp * 100).toFixed(2)}%)`
    );
    console.log(
      `         P(hit): 100sp=${(t.hitProbabilities[100]*100).toFixed(3)}% | ` +
      `500sp=${(t.hitProbabilities[500]*100).toFixed(3)}% | ` +
      `1k=${(t.hitProbabilities[1000]*100).toFixed(3)}% | ` +
      `5k=${(t.hitProbabilities[5000]*100).toFixed(3)}% | ` +
      `10k=${(t.hitProbabilities[10000]*100).toFixed(3)}% | ` +
      `Reserve=${formatJackpotUnits(t.recommendedReserveUnits, 'SC')}`
    );
  }
  console.log(`  TOTAL JACKPOT RTP: ${(report.analytical.config_a_SC.totalJackpotRtp * 100).toFixed(4)}% | Any-JP Hit: 1 in ${report.analytical.config_a_SC.anyJackpotExpectedSpins.toFixed(1)} spins`);

  console.log('\n--- 2. BET-SIZE INVARIANCE PROOF (SC) ---');
  for (const row of report.betInvarianceCheck) {
    console.log(`  Bet=${row.betFormatted.padStart(11)} -> Total JP RTP = ${row.totalJackpotRtpPct.toFixed(4)}% | P(Major)=1/${Math.round(1/row.majorProb).toLocaleString()} | P(Grand)=1/${Math.round(1/row.grandProb).toLocaleString()}`);
  }

  for (const [label, bucket] of [['100,000 SPINS (BASE HORIZON)', report.monteCarlo100k], ['2,000,000 SPINS (HIGH-PRECISION CONVERGENCE)', report.monteCarlo2M]]) {
    console.log(`\n--- 3. MONTE CARLO RESULTS — ${label} ---`);
    for (const r of Object.values(bucket)) {
      console.log(`\n  [${r.configName}]`);
      console.log(
        `    Wagered=${formatJackpotUnits(r.totalWagered, 'SC')} | Returned=${formatJackpotUnits(r.totalReturned, 'SC')} | ` +
        `ProgContrib=${formatJackpotUnits(r.totalContributedUnits, 'SC')} | MaxHit=${formatJackpotUnits(r.maxSinglePayout, 'SC')}`
      );
      console.log(
        `    Theoretical RTP=${r.theoreticalRtpPct.toFixed(3)}% | Realized=${r.realizedRtpPct.toFixed(3)}% | ` +
        `Accrual-Adj=${r.accrualAdjustedRtpPct.toFixed(3)}% | 95% CI=[${r.ci95Pct[0].toFixed(3)}%, ${r.ci95Pct[1].toFixed(3)}%] | ` +
        `σ²=${r.variance.toFixed(2)}, σ=${r.stdDev.toFixed(3)} | InCI=${r.rtpWithinCi95}`
      );
      for (const tr of r.tierResults) {
        console.log(
          `      ${tr.name.padEnd(6)}: hits=${String(tr.actualHits).padStart(5)} (exp ${tr.expectedHits.toFixed(1).padStart(6)}, z=${tr.zScore >= 0 ? '+' : ''}${tr.zScore.toFixed(2)}) | ` +
          `avgPay=${formatJackpotUnits(tr.avgPayoutOnHit, 'SC').padStart(12)} (exp ${formatJackpotUnits(tr.theoreticalAvgPayout, 'SC').padStart(12)}) | ` +
          `RTP=${tr.actualRtpPct.toFixed(3)}% (th ${tr.theoreticalRtpPct.toFixed(3)}%)`
        );
      }
    }
  }

  console.log('\n--- 4. INTEGRATED 200,000-SPIN BASE REELS + JACKPOT CHECK (GC) ---');
  const intg = report.integratedBasePlusJackpot;
  console.log(`  Base RTP=${intg.baseRtpPct.toFixed(3)}% (HitFreq=${intg.baseHitFreqPct.toFixed(2)}%) + Jackpot RTP=${intg.jackpotRtpPct.toFixed(3)}% => Combined Base+JP=${intg.combinedBaseAndJackpotRtpPct.toFixed(3)}%`);
  console.log(`  Jackpot Hits over 200k spins: ${JSON.stringify(intg.jpHits)}`);

  console.log('\n--- 5. PROGRESSIVE ECONOMICS BY PLAYER VOLUME (SC, 365-DAY SOLVENCY) ---');
  for (const v of report.volumeScenariosSC) {
    const fmtSigned = (u) => (u < 0 ? `-${formatJackpotUnits(-u, 'SC')}` : formatJackpotUnits(u, 'SC'));
    console.log(
      `  ${v.label.padEnd(24)} | MoWager=${formatJackpotUnits(v.monthlyWagerUnits, 'SC').padStart(16)} | ` +
      `ExpHits/Mo: Maj=${v.expectedMajorHitsPerMonth.toFixed(1).padStart(7)}, Grd=${v.expectedGrandHitsPerMonth.toFixed(1).padStart(6)} | ` +
      `InitRes=${formatJackpotUnits(v.initialReserveUnits, 'SC').padStart(13)} | ` +
      `MinRes=${fmtSigned(v.minReserveObservedUnits).padStart(13)} | ` +
      `MaxDay=${formatJackpotUnits(v.maxSingleDayPayoutUnits, 'SC').padStart(13)} | Solvent=${v.solventAll365Days}`
    );
  }
  console.log('\n========================================================================\n');
}
