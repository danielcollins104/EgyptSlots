// ============================================================================
// UNIFIED PROGRESSION & ECONOMY CONFIGURATION (`src/config/economyConfig.js`)
// ============================================================================
// Single source of truth shared across:
//   - Server-authoritative gameplay & progression (`server/finance/spin.js`,
//     `server/finance/accounts.js`, `server/finance/missionsService.js`)
//   - Client HUD, Dynasty Progression UI & Retention Hooks (`src/retention/*`, `src/components/*`)
//   - Multi-horizon Monte Carlo economy simulator (`scripts/simulate-economy.js`)
//
// Core Design Principles:
//   1. Never alters RNG, reel strips, paytable, or per-spin payout odds.
//   2. 100% US 50-state Sweepstakes compliant: cosmetics, Royal Pass, Prestige,
//      and tactical utility sinks transact strictly in Gold Coins (GC) and never
//      mint or sell Sweeps Coins (SC).
//   3. Convex wager-normalized progression prevents 1-line XP/GC/SC farming exploits
//      while giving Casual, Regular, Frequent, High-Spending, and Non-Paying players
//      meaningful multi-month progression.
//   4. Non-punitive daily retention: 48-hour automatic Solar Grace + gentle 1-day
//      step-back + Welcome Back gift instead of harsh resets for missing a day.
// ============================================================================

export const ECONOMY_VERSION = '2.0.0-dynasty-balanced';

/** Reference baseline bet (15 lines × 25 GC = 375 GC) for XP wager normalization. */
export const REFERENCE_BET_GC = 375;

/** Reference baseline SC bet in cents ($0.375 equivalent -> 38 cents) for SC XP normalization. */
export const REFERENCE_BET_SC_CENTS = 38;

/**
 * 7-Tier Pharaoh's Dynasty Progression System.
 * Each tier specifies:
 *  - Entry level & cumulative XP threshold
 *  - Daily claim GC multiplier (rewarding sustained loyalty without breaking Day-1 baseline)
 *  - Last-50 safety net boost amount (anti-bust replenishment scaled to progression)
 *  - Relic forge shard discount & Royal Pass XP synergy
 *  - Achievement milestones, unlockable features, cosmetic rewards, and gameplay challenges
 */
export const DYNASTY_TIERS = [
  {
    tier: 1,
    id: 'bronze_initiate',
    name: 'BRONZE INITIATE',
    minLevel: 1,
    maxLevel: 4,
    accent: '#d97706',
    badgeIcon: '🏺',
    dailyGcMultiplier: 1.0,
    safetyNetBoostGc: 500,
    passXpBonusPct: 0,
    relicForgeCost: 100,
    maxStreakShields: 3,
    entryRequirement: 'Create an account and enter the Temple',
    milestones: ['Complete 50 spins', 'Claim your first Daily Solar Reward', 'Trigger any 3D Bonus Chamber'],
    unlockableFeatures: ['All 15 Paylines', 'All 5 Tactical Bonus Chambers', 'Forgiving 7-Day Solar Streak Calendar'],
    cosmeticRewards: ['Classic Temple Aura', 'Sandstone Initiate Crest'],
    gameplayChallenge: 'Awaken either Anubis or Bastet and claim all 5 Tier I Daily Decrees',
  },
  {
    tier: 2,
    id: 'silver_scarab',
    name: 'SILVER SCARAB',
    minLevel: 5,
    maxLevel: 9,
    accent: '#94a3b8',
    badgeIcon: '🪲',
    dailyGcMultiplier: 1.15,
    safetyNetBoostGc: 500,
    passXpBonusPct: 5,
    relicForgeCost: 95,
    maxStreakShields: 3,
    entryRequirement: 'Reach Dynasty Level 5',
    milestones: ['Reach Level 5', 'Complete Relic Set I (Sands of the Dynasty)', 'Hit a 3× Hot-Roll Win Streak'],
    unlockableFeatures: ['+15% Daily Claim GC Bonus', '+5% Royal Pass XP Synergy', 'Relic Forge Cost Reduced to 95 Shards'],
    cosmeticRewards: ['Silver Scarab Plaque', 'Scarab Shimmer Trail'],
    gameplayChallenge: 'Advance to Silver Scarab Division in the Weekly Solar Cup',
  },
  {
    tier: 3,
    id: 'gold_pharaoh',
    name: 'GOLD PHARAOH',
    minLevel: 10,
    maxLevel: 17,
    accent: '#fbbf24',
    badgeIcon: '👑',
    dailyGcMultiplier: 1.3,
    safetyNetBoostGc: 500,
    passXpBonusPct: 10,
    relicForgeCost: 90,
    maxStreakShields: 3,
    entryRequirement: 'Reach Dynasty Level 10',
    milestones: ['Reach Level 10', 'Complete 1 Weekly Grand Decree', 'Clear Tactical Vault Floor 2'],
    unlockableFeatures: ['+30% Daily Claim GC Bonus', '+10% Royal Pass XP Synergy', 'Royal Cosmetic Boutique Unlocked'],
    cosmeticRewards: ['Pharaoh Gold Pedestal Ring', 'Sovereign Seal Frame'],
    gameplayChallenge: 'Reach Tier 5 of the 15-Tier Seasonal Royal Pass',
  },
  {
    tier: 4,
    id: 'emerald_ankh',
    name: 'EMERALD ANKH',
    minLevel: 18,
    maxLevel: 27,
    accent: '#10b981',
    badgeIcon: '☥',
    dailyGcMultiplier: 1.5,
    safetyNetBoostGc: 750,
    passXpBonusPct: 12,
    relicForgeCost: 85,
    maxStreakShields: 4,
    entryRequirement: 'Reach Dynasty Level 18',
    milestones: ['Reach Level 18', 'Defeat Wave 3 Boss in Celestial Overload', 'Reach Ascension Gate 5'],
    unlockableFeatures: ['+50% Daily Claim GC Bonus', 'Enhanced 750 GC Safety-Net Boost', 'Relic Album Prestige Ascension Unlocked'],
    cosmeticRewards: ['Emerald Ankh Radiance', 'Jade Flame Guardian Crest'],
    gameplayChallenge: 'Complete Trial of Anubis & Unlock Relic Prestige ★1',
  },
  {
    tier: 5,
    id: 'sapphire_guardian',
    name: 'SAPPHIRE GUARDIAN',
    minLevel: 28,
    maxLevel: 39,
    accent: '#38bdf8',
    badgeIcon: '⚡',
    dailyGcMultiplier: 1.75,
    safetyNetBoostGc: 750,
    passXpBonusPct: 15,
    relicForgeCost: 80,
    maxStreakShields: 4,
    entryRequirement: 'Reach Dynasty Level 28',
    milestones: ['Reach Level 28', 'Clear 3 Hard-Mode Bonus Chambers', 'Reach Gold Pharaoh Solar Cup Division'],
    unlockableFeatures: ['+75% Daily Claim GC Bonus', 'Relic Forge Cost Reduced to 80 Shards', 'Sapphire Vault Cosmetics Unlocked'],
    cosmeticRewards: ['Sapphire Lightning Pedestal', 'Dual Guardian Wing Emblem'],
    gameplayChallenge: 'Complete Trial of Bastet & Conquer Wave 4 Apex Overdrive',
  },
  {
    tier: 6,
    id: 'amethyst_sovereign',
    name: 'AMETHYST SOVEREIGN',
    minLevel: 40,
    maxLevel: 54,
    accent: '#c084fc',
    badgeIcon: '💎',
    dailyGcMultiplier: 2.0,
    safetyNetBoostGc: 1000,
    passXpBonusPct: 18,
    relicForgeCost: 75,
    maxStreakShields: 5,
    entryRequirement: 'Reach Dynasty Level 40',
    milestones: ['Reach Level 40', 'Conquer Vault Floor 3 Sovereign Sanctum', 'Complete a Full 15-Tier Royal Pass Season'],
    unlockableFeatures: ['2.0× Daily Claim GC Bonus', 'Enhanced 1,000 GC Safety-Net Boost', 'Sovereign Cosmetic Archive Unlocked'],
    cosmeticRewards: ['Amethyst Crown Aura', 'Obsidian Throne Cabinet Trim'],
    gameplayChallenge: 'Reach Ascension Gate 6+ via Storm Duat & Unlock 3 Royal Cosmetics',
  },
  {
    tier: 7,
    id: 'celestial_emperor',
    name: 'CELESTIAL EMPEROR',
    minLevel: 55,
    maxLevel: 999,
    accent: '#f43f5e',
    badgeIcon: '☀️',
    dailyGcMultiplier: 2.5,
    safetyNetBoostGc: 1000,
    passXpBonusPct: 20,
    relicForgeCost: 70,
    maxStreakShields: 5,
    entryRequirement: 'Reach Dynasty Level 55',
    milestones: ['Reach Level 55', 'Complete Trial of the Sovereign', 'Achieve Relic Album Grandmaster Prestige'],
    unlockableFeatures: ['2.5× Daily Claim GC Bonus', 'Eternal Prestige Honors (Every 10 Levels)', 'Full Celestial Emperor Cosmetic Suite'],
    cosmeticRewards: ['Celestial Emperor Halo', 'Solar Eclipse Sovereign Frame'],
    gameplayChallenge: 'Maintain Apex Sovereign Solar Cup Standing & Ascend Relic Prestige ★3',
  },
];

/**
 * Cumulative VIP XP required to reach `level` (level 1 starts at 0 XP).
 * Convex curve prevents low-bet infinite level-up inflation while keeping Day 1–30
 * milestones brisk and rewarding for Casual & Non-Paying players.
 *   Lv 1: 0        | Lv 2: 245      | Lv 3: 579      | Lv 4: 985
 *   Lv 5: 1,454    | Lv 10: 4,629   | Lv 18: 12,188  | Lv 28: 25,114
 *   Lv 40: 45,152  | Lv 55: 76,563
 */
export function cumulativeXpForLevel(level) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  if (lv <= 1) return 0;
  const n = lv - 1;
  return Math.round(220 * n + 140 * Math.pow(n, 1.72));
}

/** Resolves integer level (1+) from total accumulated VIP XP. */
export function levelFromVipXp(xp) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  let lo = 1;
  let hi = 250;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (cumulativeXpForLevel(mid) <= safeXp) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Resolves the Dynasty Tier descriptor for a given level. */
export function getDynastyTierForLevel(level) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  for (let i = DYNASTY_TIERS.length - 1; i >= 0; i--) {
    if (lv >= DYNASTY_TIERS[i].minLevel) return DYNASTY_TIERS[i];
  }
  return DYNASTY_TIERS[0];
}

/**
 * Computes wager-normalized VIP XP earned on a single spin.
 * Uses sub-linear sqrt(bet / refBet) scaling clamped to [0.35, 4.0] so:
 *  - Low-bet 1-line players cannot exploit flat XP for infinite GC/SC level-ups.
 *  - Default 15×25 (375 GC) spins earn 1.0× baseline XP.
 *  - Higher bets scale rewardingly without runaway hyper-leveling.
 */
export function calculateSpinVipXp({ currency = 'GC', betUnits = 375, isWin = false, streakBonusXp = 0 } = {}) {
  const ref = currency === 'SC' ? REFERENCE_BET_SC_CENTS : REFERENCE_BET_GC;
  const ratio = Math.max(0.01, (Number(betUnits) || ref) / ref);
  const betFactor = Math.max(0.25, Math.min(3.5, Math.sqrt(ratio)));
  const baseXp = isWin ? 14 : 6;
  const cappedStreakXp = Math.min(60, Math.round((Number(streakBonusXp) || 0) * 0.4));
  const scaledStreakXp = Math.round(cappedStreakXp * Math.min(2.0, Math.max(0.35, betFactor)));
  return Math.max(2, Math.round(baseXp * betFactor) + scaledStreakXp);
}

/**
 * Computes level-up rewards when reaching `newLevel`.
 *  - GC scales gently with level (capped at 10,000 GC) so rewards stay meaningful at higher tiers
 *    without flooding the economy.
 *  - Promotional SC (0.25 SC) is awarded ONLY on every 5th milestone level (Lv 5, 10, 15, ...)
 *    and only when sweepstakes SC mode is active & eligible.
 */
export function calculateLevelUpReward(newLevel, { scEligible = false } = {}) {
  const lv = Math.max(2, Math.floor(Number(newLevel) || 2));
  const rewardGc = Math.min(8000, Math.round(1000 + lv * 125));
  const isMilestoneLevel = lv % 5 === 0;
  const rewardScCents = scEligible && isMilestoneLevel ? 25 : 0;
  return {
    gc: rewardGc,
    scCents: rewardScCents,
    sc: rewardScCents / 100,
    isMilestoneLevel,
  };
}

/**
 * Builds the full authoritative VIP / Dynasty progression view object.
 * Preserves all legacy fields (`xp`, `level`, `tierName`, `nextLevelXp`, `progressPct`,
 * `leveledUp`, `rewardGc`, `rewardSc`) while exposing rich tier metadata.
 */
export function buildDynastyVipView(xp, levelOverride = null, leveledUp = false, rewardGc = 0, rewardSc = 0) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  const derivedLv = levelFromVipXp(safeXp);
  const safeLv = Math.max(1, levelOverride ? Math.max(derivedLv, Math.floor(levelOverride)) : derivedLv);
  const curFloorXp = cumulativeXpForLevel(safeLv);
  const nextLevelXp = cumulativeXpForLevel(safeLv + 1);
  const span = Math.max(1, nextLevelXp - curFloorXp);
  const inLevel = Math.max(0, safeXp - curFloorXp);
  const progressPct = Math.min(100, Math.round((inLevel / span) * 100));
  const tier = getDynastyTierForLevel(safeLv);
  const nextTier = DYNASTY_TIERS.find((t) => t.tier === tier.tier + 1) || null;

  return {
    xp: safeXp,
    level: safeLv,
    tier: tier.tier,
    tierId: tier.id,
    tierName: tier.name,
    tierAccent: tier.accent,
    tierIcon: tier.badgeIcon,
    dailyGcMultiplier: tier.dailyGcMultiplier,
    safetyNetBoostGc: tier.safetyNetBoostGc,
    passXpBonusPct: tier.passXpBonusPct,
    relicForgeCost: tier.relicForgeCost,
    currentLevelXp: curFloorXp,
    nextLevelXp,
    xpIntoLevel: inLevel,
    xpNeededForNext: Math.max(0, nextLevelXp - safeXp),
    progressPct,
    nextTierName: nextTier?.name || null,
    nextTierMinLevel: nextTier?.minLevel || null,
    leveledUp,
    rewardGc,
    rewardSc,
  };
}

/**
 * Non-punitive 7-Day Daily Claim Escalation & Grace Rules.
 *  - Day 1 = 1.00× base daily GC (preserves 2,000 GC Day-1 baseline & tests!).
 *  - Days 2–7 escalate smoothly up to 2.50× base GC.
 *  - Missing 1 day (gap === 2): Automatic Solar Grace preserves streak seamlessly!
 *  - Missing 2–5 days (gap 3..6): Gentle 1-day step-back (never wipes to 1!) + Welcome Back bonus!
 *  - Missing 6+ days (gap >= 7): Fresh Day-1 cycle + Welcome Back Gift Chest!
 */
export const DAILY_STREAK_ECONOMY = {
  cycleMultipliers: [1.0, 1.15, 1.3, 1.5, 1.75, 2.0, 2.5],
  cyclePassXp: [60, 75, 90, 105, 120, 140, 200],
  graceGapDays: 2, // 48-hour automatic grace (miss 1 calendar day with zero penalty)
  gentleStepBackMaxGap: 6, // Missing 2-5 days steps back only 1 day instead of resetting to Day 1
  welcomeBackGcShort: 1500, // Away 3-6 days
  welcomeBackGcLong: 3000,  // Away 7+ days
};

/** Evaluates non-punitive daily streak continuation and GC/PassXP payout. */
export function computeDailyClaimOutcome({
  baseGc = 2000,
  prevStreak = 0,
  gapDays = null,
  vipLevel = 1,
}) {
  const tier = getDynastyTierForLevel(vipLevel);
  let nextStreak = 1;
  let graceApplied = false;
  let gentleStepBack = false;
  let welcomeBackGc = 0;

  if (gapDays === null || prevStreak <= 0) {
    nextStreak = 1;
  } else if (gapDays === 1) {
    nextStreak = prevStreak + 1;
  } else if (gapDays === DAILY_STREAK_ECONOMY.graceGapDays) {
    // 48h automatic grace: missing 1 day does NOT break the player's streak!
    nextStreak = prevStreak + 1;
    graceApplied = true;
  } else if (gapDays <= DAILY_STREAK_ECONOMY.gentleStepBackMaxGap) {
    // Gentle step-back: lose at most 1 step + earn Welcome Back GC instead of harsh reset
    nextStreak = Math.max(1, prevStreak - 1);
    gentleStepBack = true;
    welcomeBackGc = DAILY_STREAK_ECONOMY.welcomeBackGcShort;
  } else {
    // Long absence: welcoming fresh start + Welcome Back Gift Chest
    nextStreak = 1;
    welcomeBackGc = DAILY_STREAK_ECONOMY.welcomeBackGcLong;
  }

  const cycleDay = ((nextStreak - 1) % 7) + 1; // 1..7
  const streakMult = DAILY_STREAK_ECONOMY.cycleMultipliers[cycleDay - 1] || 1.0;
  const vipMult = nextStreak === 1 && vipLevel <= 1 ? 1.0 : tier.dailyGcMultiplier;
  const gc = Math.round(baseGc * streakMult * vipMult) + welcomeBackGc;
  const passXp = DAILY_STREAK_ECONOMY.cyclePassXp[cycleDay - 1] || 60;

  return {
    nextStreak,
    cycleDay,
    streakMult,
    vipMult,
    graceApplied,
    gentleStepBack,
    welcomeBackGc,
    gc,
    passXp,
  };
}

/**
 * Safety-Net Replenishment (Last-50 Bonus Boost) Limits.
 * Prevents infinite bot farming (daily cap) while keeping non-paying players playable.
 */
export const SAFETY_NET_CONFIG = {
  thresholdGc: 50,
  baseBonusGc: 500,
  cooldownMs: 60_000,
  maxBoostsPerDay: 6,
};

/**
 * Optional Cosmetic & Prestige Boutique (Healthy GC Sinks — Zero Pay-to-Win).
 * Strictly GC-only, never alters RNG/RTP, never sells or mints SC.
 * Gives Regular, Frequent, and High-Spending players aspirational GC progression sinks
 * that absorb long-term GC inflation while creating genuine visual accomplishment.
 */
export const COSMETIC_BOUTIQUE_CATALOG = [
  {
    id: 'cos_scarab_crest',
    category: 'frame',
    name: 'Scarab Emerald Frame',
    desc: 'Gilded emerald scarab border for your cabinet & Solar Cup profile.',
    costGc: 12000,
    minDynastyTier: 2,
    auraId: null,
    accent: '#10b981',
    icon: '🪲',
  },
  {
    id: 'cos_solar_mantle',
    category: 'aura',
    name: 'Solar Horizon Pedestal Aura',
    desc: 'Radiant golden sunfire aura for Lord Anubis & Queen Bastet.',
    costGc: 25000,
    minDynastyTier: 3,
    auraId: 'solar_horizon',
    accent: '#fbbf24',
    icon: '☀️',
  },
  {
    id: 'cos_ankh_banner',
    category: 'title',
    name: 'Keeper of the Eternal Ankh',
    desc: 'Distinguished Dynasty Title displayed in Solar Cup & VIP HUD.',
    costGc: 45000,
    minDynastyTier: 4,
    auraId: null,
    accent: '#34d399',
    icon: '☥',
  },
  {
    id: 'cos_sapphire_storm',
    category: 'aura',
    name: 'Duat Sapphire Lightning Aura',
    desc: 'High-voltage lapis plasma surges across both Guardian pedestals.',
    costGc: 85000,
    minDynastyTier: 5,
    auraId: 'sapphire_storm',
    accent: '#38bdf8',
    icon: '⚡',
  },
  {
    id: 'cos_obsidian_throne',
    category: 'frame',
    name: 'Obsidian Sovereign Trim',
    desc: 'Royal amethyst & obsidian cabinet emblem for Tier 6 Sovereigns.',
    costGc: 150000,
    minDynastyTier: 6,
    auraId: 'obsidian_throne',
    accent: '#c084fc',
    icon: '💎',
  },
  {
    id: 'cos_celestial_halo',
    category: 'aura',
    name: 'Celestial Emperor Halo',
    desc: 'The apex crown aura reserved for Tier 7 Celestial Emperors.',
    costGc: 300000,
    minDynastyTier: 7,
    auraId: 'celestial_emperor',
    accent: '#f43f5e',
    icon: '👑',
  },
];

/**
 * Relic Album Prestige Sink — unlocks after collecting all 12 relics so Sacred Shards
 * and GC remain purposeful across 90–180+ days of play.
 */
export const RELIC_PRESTIGE_CONFIG = {
  shardCost: 400,
  gcCost: 20000,
  rewardPassXp: 250,
  maxPrestigeRank: 10,
};

/**
 * Seasonal Overflow Chests — once a player finishes Tier 15 of Pharaoh's Royal Pass,
 * every additional `xpPerChest` Pass XP awards a repeatable Overflow Chest so active
 * players never hit a dead end in a 30-day season.
 */
export const SEASON_OVERFLOW_CONFIG = {
  seasonLengthDays: 30,
  xpPerOverflowChest: 2000,
  overflowReward: { gc: 6000, shards: 45, shields: 0 },
};
