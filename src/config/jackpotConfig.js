// ============================================================================
// UNIFIED JACKPOT MATHEMATICS, PACING & FUNDING CONFIG (`src/config/jackpotConfig.js`)
// ============================================================================
// Single source of truth shared across:
//   - Server-authoritative jackpot engine (`server/finance/jackpotService.js`, `server/finance/spin.js`)
//   - Client marquee, celebration & transparent rules UI (`JackpotMarqueeBar.jsx`, `PaytableModal.jsx`, `BigWinPopup.jsx`)
//   - Multi-configuration Monte Carlo & volume simulator (`scripts/simulate-jackpots.js`)
//   - Jackpot verification & regression test suite (`scripts/test-jackpots.js`)
//
// Mathematical & Integrity Invariants:
//   1. Memoryless, independent Bernoulli draws per spin using committed HMAC-SHA256
//      entropy (`ServerRNG.provablyFairFloat(serverSeed, clientSeed, nonce, 9001)`).
//      Jackpots NEVER become "due" and individual player probabilities are NEVER adjusted.
//   2. Strictly bet-invariant theoretical RTP across ALL valid wager tiers (1–15 lines):
//      - Fixed tiers (Mini, Minor) pay `multiplier * betUnits` at constant per-spin probability.
//      - Progressive tiers (Major, Grand) contribute exact basis points `c_i * betUnits` in
//        integer sub-units (`SUB_UNIT_SCALE = 10_000`) and scale trigger probability strictly
//        proportionally to wager: `p_i(B) = p_i_ref * (B / B_ref)`.
//        Thus for EVERY bet size B:
//          RTP_i(B) = (p_i(B) * E[Payout_i]) / B = (p_i_ref * S_i) / B_ref + c_i = CONSTANT.
//   3. Zero floating-point drift & zero rounding loss: progressive balances, contributions,
//      overflow reservoirs, and seed reserves use integer basis-point sub-units (1 unit = 10,000 sub-units).
//   4. Any progressive contribution above a tier's hard exposure cap flows 100% into that tier's
//      overflow reservoir and rolls forward ON TOP OF the fresh house-funded seed after the next hit
//      (100% player-conserving; never recaptured to offset house seed funding).
//   5. Preserves 100% of existing base-game ReelStripModel & SlotMathEngine RNG and paytable integrity.
// ============================================================================

export const JACKPOT_CONFIG_VERSION = '2.1.0-hybrid-proportional';

/** Integer sub-unit scale (10,000 sub-units = 1 GC or 1 SC cent). Eliminates rounding loss on small bets. */
export const SUB_UNIT_SCALE = 10_000;

/** Dedicated deterministic HMAC-SHA256 cursor for provably-fair jackpot evaluation (isolated from reel stops). */
export const JACKPOT_RNG_CURSOR = 9001;

/** Reference qualifying bet in base integer units (375 GC = 15x25 GC; 375 SC cents = $3.75 = 15x$0.25 SC). */
export const JACKPOT_REFERENCE_BET_UNITS = {
  GC: 375,
  SC: 375,
};

/** Maximum valid bet in base integer units (15 lines × 5,000 GC = 75,000 GC; 15 × $50.00 = 75,000 SC cents). */
export const JACKPOT_MAX_BET_UNITS = {
  GC: 75_000,
  SC: 75_000,
};

/** Minimum qualifying bet in base integer units (any valid 1-line minimum spin qualifies fairly!). */
export const JACKPOT_MIN_BET_UNITS = {
  GC: 25,
  SC: 25,
};

/**
 * Approved Production Configuration (Config A — Hybrid 4-Tier Balanced, 4.00% Jackpot RTP):
 *   - MINI  (Fixed 20x bet)       : p = 1 / 1,600    | RTP = 1.2500% | No progressive drift
 *   - MINOR (Fixed 50x bet)       : p = 1 / 5,000    | RTP = 1.0000% | No progressive drift
 *   - MAJOR (Progressive 150x S)  : p_ref = 1/30,000 | c = 0.40% (40 bps) | Seed RTP 0.50% + Inc 0.40% = 0.9000%
 *   - GRAND (Progressive 500x S)  : p_ref = 1/125,000| c = 0.45% (45 bps) | Seed RTP 0.40% + Inc 0.45% = 0.8500%
 *   TOTAL JACKPOT RTP = 4.0000% (Fixed 2.25% + Progressive Seed 0.90% + Progressive Increment 0.85%)
 *   Combined with Base (~51.8%) + Cascades (~7.2%) + Bonuses (~19.7%) + Streaks (~1.3%) => ~84.0% All-In RTP.
 */
export const JACKPOT_TIERS = [
  {
    id: 'mini',
    rank: 1,
    name: 'MINI',
    label: 'MINI EMERALD',
    type: 'fixed',
    baseMultiplier: 20,
    seedMultRef: 20,
    refHitOneIn: 1_600,
    refProb: 1 / 1_600,
    contributionBps: 0, // Fixed multiplier — 0% progressive pool contribution
    seedReserveBps: 125, // 1.25% fixed RTP reserve allocation
    capMultRef: null, // Fixed at 20x triggering wager
    minBetUnits: 25,
    color: '#10b981',
    gemHighlight: '#6ee7b7',
    tileBgStart: '#064e3b',
    tileBgEnd: '#022c22',
    icon: '/assets/symbols/high/high_scarab_no_frame.png',
    audioCue: 'jackpot_mini',
    celebrationDurationMs: 2400,
    description: 'Fixed 20× wager instant jackpot awarded on any qualifying spin.',
  },
  {
    id: 'minor',
    rank: 2,
    name: 'MINOR',
    label: 'MINOR SAPPHIRE',
    type: 'fixed',
    baseMultiplier: 50,
    seedMultRef: 50,
    refHitOneIn: 5_000,
    refProb: 1 / 5_000,
    contributionBps: 0,
    seedReserveBps: 100, // 1.00% fixed RTP reserve allocation
    capMultRef: null, // Fixed at 50x triggering wager
    minBetUnits: 25,
    color: '#38bdf8',
    gemHighlight: '#bae6fd',
    tileBgStart: '#0c4a6e',
    tileBgEnd: '#082f49',
    icon: '/assets/symbols/high/high_necklace_no_frame.png',
    audioCue: 'jackpot_minor',
    celebrationDurationMs: 3200,
    description: 'Fixed 50× wager mid-tier jackpot awarded on any qualifying spin.',
  },
  {
    id: 'major',
    rank: 3,
    name: 'MAJOR',
    label: 'MAJOR AMETHYST',
    type: 'progressive',
    baseMultiplier: 150,
    seedMultRef: 150, // 56,250 GC or $562.50 SC (56,250 SC cents)
    refHitOneIn: 30_000,
    refProb: 1 / 30_000,
    contributionBps: 40, // 0.40% of every qualifying wager funds the live Major pool
    seedReserveBps: 50, // 0.50% house seed accrual rate (exact seed RTP = 150 / 30,000)
    capMultRef: 1_500, // Hard max exposure: 562,500 GC / $5,625.00 SC (overflow -> reserve)
    minBetUnits: 25,
    color: '#c084fc',
    gemHighlight: '#f3e8ff',
    tileBgStart: '#581c87',
    tileBgEnd: '#2e1065',
    icon: '/assets/symbols/high/high_ankh_no_frame.png',
    audioCue: 'jackpot_major',
    celebrationDurationMs: 4800,
    description: 'Live progressive pool seeded at 150× ref bet (+0.40% of every spin; odds scale strictly with wager).',
  },
  {
    id: 'grand',
    rank: 4,
    name: 'GRAND',
    label: 'GRAND RUBY CROWN',
    type: 'progressive',
    baseMultiplier: 500,
    seedMultRef: 500, // 187,500 GC or $1,875.00 SC (187,500 SC cents)
    refHitOneIn: 125_000,
    refProb: 1 / 125_000,
    contributionBps: 45, // 0.45% of every qualifying wager funds the live Grand pool
    seedReserveBps: 40, // 0.40% house seed accrual rate (exact seed RTP = 500 / 125,000)
    capMultRef: 5_000, // Hard max exposure: 1,875,000 GC / $18,750.00 SC (overflow -> reserve)
    minBetUnits: 25,
    color: '#f43f5e',
    gemHighlight: '#fecdd3',
    tileBgStart: '#881337',
    tileBgEnd: '#4c0519',
    icon: '/assets/symbols/high/high_eye_no_frame.png',
    audioCue: 'jackpot_grand',
    celebrationDurationMs: 6500,
    description: 'Flagship progressive pool seeded at 500× ref bet (+0.45% of every spin; odds scale strictly with wager).',
  },
];

/**
 * Candidate configurations evaluated in Phase 6 Monte Carlo comparison:
 *   - config_a_hybrid_approved   : Production Hybrid 4-Tier (4.00% Jackpot RTP)
 *   - config_b_conservative_lowv : Lower-RTP / Lower-Exposure Hybrid (2.50% Jackpot RTP)
 *   - config_c_full_progressive  : All-4-Tier Progressive Model (4.50% Jackpot RTP)
 */
export const CANDIDATE_JACKPOT_CONFIGS = {
  config_a_hybrid_approved: {
    id: 'config_a_hybrid_approved',
    name: 'Config A — Approved Hybrid 4-Tier (4.00% JP RTP)',
    refBetUnits: 375,
    tiers: JACKPOT_TIERS,
  },
  config_b_conservative_lowv: {
    id: 'config_b_conservative_lowv',
    name: 'Config B — Conservative Low-Exposure Hybrid (2.50% JP RTP)',
    refBetUnits: 375,
    tiers: [
      { id: 'mini',  name: 'MINI',  type: 'fixed',       seedMultRef: 15,  baseMultiplier: 15,  refHitOneIn: 2_000,   refProb: 1 / 2_000,   contributionBps: 0,  seedReserveBps: 75, capMultRef: null },
      { id: 'minor', name: 'MINOR', type: 'fixed',       seedMultRef: 40,  baseMultiplier: 40,  refHitOneIn: 6_400,   refProb: 1 / 6_400,   contributionBps: 0,  seedReserveBps: 62.5, capMultRef: null },
      { id: 'major', name: 'MAJOR', type: 'progressive', seedMultRef: 100, baseMultiplier: 100, refHitOneIn: 33_333,  refProb: 3 / 100_000, contributionBps: 25, seedReserveBps: 30, capMultRef: 1_000 },
      { id: 'grand', name: 'GRAND', type: 'progressive', seedMultRef: 300, baseMultiplier: 300, refHitOneIn: 120_000, refProb: 1 / 120_000, contributionBps: 32.5, seedReserveBps: 25, capMultRef: 3_000 },
    ],
  },
  config_c_full_progressive: {
    id: 'config_c_full_progressive',
    name: 'Config C — Full 4-Tier Progressive (4.50% JP RTP)',
    refBetUnits: 375,
    tiers: [
      { id: 'mini',  name: 'MINI',  type: 'progressive', seedMultRef: 15,  baseMultiplier: 15,  refHitOneIn: 2_000,   refProb: 1 / 2_000,   contributionBps: 50, seedReserveBps: 75, capMultRef: 250 },
      { id: 'minor', name: 'MINOR', type: 'progressive', seedMultRef: 40,  baseMultiplier: 40,  refHitOneIn: 6_250,   refProb: 1 / 6_250,   contributionBps: 46, seedReserveBps: 64, capMultRef: 600 },
      { id: 'major', name: 'MAJOR', type: 'progressive', seedMultRef: 150, baseMultiplier: 150, refHitOneIn: 30_000,  refProb: 1 / 30_000,  contributionBps: 55, seedReserveBps: 50, capMultRef: 1_500 },
      { id: 'grand', name: 'GRAND', type: 'progressive', seedMultRef: 500, baseMultiplier: 500, refHitOneIn: 125_000, refProb: 1 / 125_000, contributionBps: 70, seedReserveBps: 40, capMultRef: 5_000 },
    ],
  },
};

export function getJackpotTierById(id, tiers = JACKPOT_TIERS) {
  return tiers.find((t) => t.id === id) || null;
}

/** Returns seed amount in base integer units (GC or SC cents) for a tier and currency. */
export function getTierSeedUnits(tier, currency = 'GC', refBetOverride = null) {
  const refBet = refBetOverride ?? (JACKPOT_REFERENCE_BET_UNITS[currency] || 375);
  return Math.round(tier.seedMultRef * refBet);
}

/** Returns hard exposure cap in base integer units (or null for fixed bet-multiplier tiers). */
export function getTierCapUnits(tier, currency = 'GC', refBetOverride = null) {
  if (!tier.capMultRef) return null;
  const refBet = refBetOverride ?? (JACKPOT_REFERENCE_BET_UNITS[currency] || 375);
  return Math.round(tier.capMultRef * refBet);
}

/**
 * Exact per-spin trigger probability for a tier at wager `betUnits`.
 * - Fixed tiers: constant `tier.refProb` for any qualifying bet.
 * - Progressive tiers: strictly wager-proportional `tier.refProb * (betUnits / refBetUnits)`
 *   so expected progressive RTP is 100% invariant across all wager levels.
 */
export function getTierSpinProbability(tier, betUnits, currency = 'GC', refBetOverride = null) {
  const minBet = tier.minBetUnits ?? (JACKPOT_MIN_BET_UNITS[currency] || 25);
  if (!Number.isFinite(betUnits) || betUnits < minBet) return 0;
  if (tier.type === 'fixed') return tier.refProb;
  const refBet = refBetOverride ?? (JACKPOT_REFERENCE_BET_UNITS[currency] || 375);
  return Math.min(0.25, tier.refProb * (betUnits / refBet));
}

/**
 * Evaluates a single uniform RNG draw `u` in [0, 1) against mutually-exclusive cumulative
 * tier intervals ordered rarest-first (Grand -> Major -> Minor -> Mini).
 * Guarantees at most one jackpot tier hits per spin with exact marginal probabilities `p_i`.
 */
export function evaluateJackpotDraw(u, betUnits, currency = 'GC', tiers = JACKPOT_TIERS, refBetOverride = null) {
  if (!Number.isFinite(u) || u < 0 || u >= 1) return null;
  // Sort rarest-first so top tiers have unambiguous non-overlapping prefixes of [0, 1)
  const ordered = [...tiers].sort((a, b) => (b.rank ?? b.seedMultRef) - (a.rank ?? a.seedMultRef));
  let cursor = 0;
  for (const tier of ordered) {
    const p = getTierSpinProbability(tier, betUnits, currency, refBetOverride);
    if (p <= 0) continue;
    cursor += p;
    if (u < cursor) {
      return { tier, probability: p };
    }
  }
  return null;
}

/**
 * Probability of at least one occurrence within N independent spins:
 *   P(X >= 1 in N spins) = 1 - (1 - p)^N
 * Uses `-Math.expm1(N * Math.log1p(-p))` for full IEEE-754 precision even for tiny p.
 */
export function probWithinSpins(p, nSpins) {
  if (p <= 0 || nSpins <= 0) return 0;
  if (p >= 1) return 1;
  return -Math.expm1(nSpins * Math.log1p(-p));
}

/**
 * Exact theoretical analytical summary for a single jackpot tier at a given bet size.
 * Returns probability, expected spins, expected payout, seed/increment/total RTP,
 * multi-horizon occurrence probabilities, and recommended reserve funding.
 */
export function analyzeJackpotTier(tier, { currency = 'GC', betUnits = null, refBetOverride = null } = {}) {
  const refBet = refBetOverride ?? (JACKPOT_REFERENCE_BET_UNITS[currency] || 375);
  const bet = betUnits ?? refBet;
  const p = getTierSpinProbability(tier, bet, currency, refBet);
  const expectedSpins = p > 0 ? 1 / p : Infinity;
  const cRate = (tier.contributionBps || 0) / 10_000;
  const seedUnits = tier.type === 'fixed' ? Math.round(tier.baseMultiplier * bet) : getTierSeedUnits(tier, currency, refBet);
  const capUnits = tier.type === 'fixed' ? Math.round(tier.baseMultiplier * (JACKPOT_MAX_BET_UNITS[currency] || bet)) : getTierCapUnits(tier, currency, refBet);

  // Expected total wager across all players between progressive hits = refBet / refProb
  const expectedCycleWagerUnits = tier.refProb > 0 ? refBet / tier.refProb : Infinity;
  const expectedGrowthUnits = tier.type === 'progressive' ? cRate * expectedCycleWagerUnits : 0;
  const uncappedExpectedPayoutUnits = seedUnits + expectedGrowthUnits;

  // Exact cap-hit risk & steady-state cycle expectation:
  //   - Single-cycle truncated expectation before overflow roll-forward:
  //       E[min(S + G, C)] = S + E[G] * (1 - exp(-(C - S) / E[G]))
  //   - Because overflow above cap C rolls forward 100% onto the next cycle ON TOP OF the fresh house-funded seed,
  //     the long-run steady-state expected payout per cycle equals S + E[G], making totalRtp = seedRtp + incrementRtp EXACT.
  let singleCycleCappedPayoutUnits = uncappedExpectedPayoutUnits;
  let capHitProbPerCycle = 0;
  if (tier.type === 'progressive' && capUnits && expectedGrowthUnits > 0) {
    const headroom = Math.max(0, capUnits - seedUnits);
    capHitProbPerCycle = Math.exp(-headroom / expectedGrowthUnits);
    singleCycleCappedPayoutUnits = seedUnits + expectedGrowthUnits * (1 - capHitProbPerCycle);
  }
  const expectedPayoutUnits = uncappedExpectedPayoutUnits;

  const seedRtp = tier.type === 'fixed'
    ? p * tier.baseMultiplier
    : (tier.refProb * seedUnits) / refBet;
  const incrementRtp = tier.type === 'progressive' ? cRate : 0;
  // Exact total RTP under 100% player-conserving overflow roll-forward:
  const totalRtp = seedRtp + incrementRtp;

  // Recommended liquidity reserve:
  //   - Progressive tiers: Initial Seed + 2.0x Expected Payout + 25% of Cap tail buffer (covers back-to-back variance hits)
  //   - Fixed tiers: 10x single-hit max-bet liability buffer (or 30x ref-bet hit buffer)
  const recommendedReserveUnits = tier.type === 'progressive'
    ? Math.round(seedUnits + 2 * expectedPayoutUnits + 0.25 * (capUnits || expectedPayoutUnits))
    : Math.round(10 * tier.baseMultiplier * refBet);

  const horizons = [100, 500, 1_000, 5_000, 10_000];
  const hitProbabilities = Object.fromEntries(
    horizons.map((h) => [h, probWithinSpins(p, h)])
  );

  return {
    id: tier.id,
    name: tier.name,
    label: tier.label || tier.name,
    type: tier.type,
    currency,
    betUnits: bet,
    refBetUnits: refBet,
    probabilityPerSpin: p,
    expectedSpins,
    contributionRate: cRate,
    contributionBps: tier.contributionBps || 0,
    contributionPerSpinUnits: bet * cRate,
    seedUnits,
    expectedGrowthUnits,
    expectedPayoutUnits,
    singleCycleCappedPayoutUnits,
    expectedPayoutMultOfRef: expectedPayoutUnits / refBet,
    capUnits,
    capHitProbPerCycle,
    seedRtp,
    incrementRtp,
    totalRtp,
    recommendedReserveUnits,
    hitProbabilities,
  };
}

/** Analyzes an entire 4-tier jackpot configuration (sums RTP, contribution, reserve, any-hit probability). */
export function analyzeJackpotConfig(tiers = JACKPOT_TIERS, { currency = 'GC', betUnits = null, refBetOverride = null } = {}) {
  const analyses = tiers.map((t) => analyzeJackpotTier(t, { currency, betUnits, refBetOverride }));
  const totalProb = analyses.reduce((s, a) => s + a.probabilityPerSpin, 0);
  const totalContributionRate = analyses.reduce((s, a) => s + a.contributionRate, 0);
  const totalSeedRtp = analyses.reduce((s, a) => s + a.seedRtp, 0);
  const totalIncrementRtp = analyses.reduce((s, a) => s + a.incrementRtp, 0);
  const totalJackpotRtp = analyses.reduce((s, a) => s + a.totalRtp, 0);
  const totalRecommendedReserveUnits = analyses.reduce((s, a) => s + a.recommendedReserveUnits, 0);

  return {
    currency,
    betUnits: betUnits ?? (refBetOverride ?? (JACKPOT_REFERENCE_BET_UNITS[currency] || 375)),
    tiers: analyses,
    anyJackpotProbability: totalProb,
    anyJackpotExpectedSpins: totalProb > 0 ? 1 / totalProb : Infinity,
    totalContributionRate,
    totalSeedRtp,
    totalIncrementRtp,
    totalJackpotRtp,
    totalRecommendedReserveUnits,
  };
}

/** Formats base integer units (`GC` coins or `SC` integer cents) into display string. */
export function formatJackpotUnits(units, currency = 'GC') {
  const n = Math.max(0, Number(units) || 0);
  if (currency === 'SC') {
    return `$${(n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} SC`;
  }
  return `${Math.round(n).toLocaleString('en-US')} GC`;
}

/** Masks a player's display name for public winner announcements (privacy-safe). */
export function maskWinnerAlias(name, userId = '') {
  const clean = String(name || '').trim();
  if (clean.length >= 3) {
    return `${clean.slice(0, 2)}***${clean.slice(-1)}`;
  }
  const suffix = String(userId || '').slice(-4).toUpperCase() || 'VIP';
  return `Player***${suffix}`;
}
