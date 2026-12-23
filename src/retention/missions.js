// ============================================================================
// DEEP MISSIONS, STORY TRIALS, WEEKLY GRAND DECREES & PHARAOH'S ROYAL PASS
// Pure configuration + client-safe helpers (zero DOM/framework dependencies).
// Server-authoritative persistence & ledger crediting live in
// server/finance/missionsService.js.
//
// Research-backed retention & monetization architecture:
//   - Goal-Gradient + Self-Efficacy (IJIM 2022): Tier I (Bronze) -> Tier II
//     (Gold) -> Tier III (Apex) escalation keeps goals proximal yet challenging.
//   - Zeigarnik Effect: Persistent 3-step sequential Story Quests ("Pharaoh's
//     Trials") & 7-day Weekly Grand Decrees drive cross-session return loops.
//   - Season Pass Economics (Playio / NextAppInc / MarketIntelo 2026):
//     10-tier Free + Premium Royal Pass funded cleanly in GC (zero SC sales,
//     100% sweepstakes compliant under MISSIONS_CONFIG.scDailyCap).
// ============================================================================

export const ROYAL_PASS_CONFIG = {
  seasonId: 'season_1_pharaohs_awakening',
  seasonName: "PHARAOH'S AWAKENING — SEASON I",
  seasonLengthDays: 30,
  premiumCostGc: 15000,
  ankhShieldCostGc: 2500,
  maxAnkhShields: 10,
  startingAnkhShields: 2,
  // 15-Tier 30-Day Seasonal Track (100 XP -> 18,000 XP) calibrated via Monte Carlo simulation
  // so Casuals reach Tiers 7-10, Regulars complete Tier 15 around Day 24-28, and Frequent
  // players unlock repeatable Seasonal Overflow Chests after Tier 15!
  tiers: [
    { tier: 1,  xpRequired: 100,   free: { gc: 1500, shards: 15, shields: 0 }, premium: { gc: 4000, shards: 30,  shields: 1, aura: null } },
    { tier: 2,  xpRequired: 400,   free: { gc: 1500, shards: 20, shields: 0 }, premium: { gc: 2000, shards: 35,  shields: 0, aura: null } },
    { tier: 3,  xpRequired: 900,   free: { gc: 1800, shards: 25, shields: 1 }, premium: { gc: 2000, shards: 45,  shields: 1, aura: 'sovereign_obsidian' } },
    { tier: 4,  xpRequired: 1600,  free: { gc: 2000, shards: 25, shields: 0 }, premium: { gc: 2000, shards: 50,  shields: 0, aura: null } },
    { tier: 5,  xpRequired: 2500,  free: { gc: 2200, shards: 30, shields: 1 }, premium: { gc: 2500, shards: 60,  shields: 1, aura: 'pharaoh_solar_crown' } },
    { tier: 6,  xpRequired: 3600,  free: { gc: 2400, shards: 35, shields: 0 }, premium: { gc: 2500, shards: 65,  shields: 0, aura: null } },
    { tier: 7,  xpRequired: 4900,  free: { gc: 2500, shards: 40, shields: 1 }, premium: { gc: 2500, shards: 75,  shields: 1, aura: null } },
    { tier: 8,  xpRequired: 6300,  free: { gc: 2600, shards: 45, shields: 0 }, premium: { gc: 2500, shards: 80,  shields: 0, aura: null } },
    { tier: 9,  xpRequired: 7800,  free: { gc: 2800, shards: 50, shields: 1 }, premium: { gc: 2500, shards: 90,  shields: 1, aura: null } },
    { tier: 10, xpRequired: 9400,  free: { gc: 3000, shards: 55, shields: 0 }, premium: { gc: 2500, shards: 100, shields: 1, aura: 'solar_horizon' } },
    { tier: 11, xpRequired: 11000, free: { gc: 3200, shards: 60, shields: 1 }, premium: { gc: 2500, shards: 110, shields: 0, aura: null } },
    { tier: 12, xpRequired: 12700, free: { gc: 3400, shards: 65, shields: 0 }, premium: { gc: 2500, shards: 120, shields: 1, aura: null } },
    { tier: 13, xpRequired: 14400, free: { gc: 3600, shards: 70, shields: 1 }, premium: { gc: 2500, shards: 130, shields: 0, aura: null } },
    { tier: 14, xpRequired: 16200, free: { gc: 3800, shards: 80, shields: 0 }, premium: { gc: 2500, shards: 150, shields: 1, aura: null } },
    { tier: 15, xpRequired: 18000, free: { gc: 4500, shards: 120, shields: 1 }, premium: { gc: 4000, shards: 220, shields: 2, aura: 'celestial_eclipse' } },
  ],
};

export const STORY_QUESTLINES = [
  {
    id: 'trial_anubis',
    title: 'TRIAL OF ANUBIS',
    subtitle: 'Lord of the Duat • Sequential 3-Step Campaign',
    guardian: 'anubis',
    steps: [
      {
        step: 1,
        id: 'anubis_s1',
        title: 'Break the Stone Seal',
        desc: 'Awaken Anubis from Dormant Stone (Stage 0 → 1+)',
        metric: 'anubisAwakened',
        target: 1,
        reward: { gc: 3000, shards: 25, passXp: 140, shields: 0 },
      },
      {
        step: 2,
        id: 'anubis_s2',
        title: 'Wrath of the Expanding Wild',
        desc: 'Land 5 Expanding Anubis Wild columns on the reels',
        metric: 'expandingWilds',
        target: 5,
        reward: { gc: 6000, shards: 50, passXp: 240, shields: 1 },
      },
      {
        step: 3,
        id: 'anubis_s3',
        title: 'Judgement of the Scales',
        desc: 'Score 2 single-spin or cascade wins of 25× your bet or higher',
        metric: 'wins25x',
        target: 2,
        reward: { gc: 10000, shards: 95, passXp: 400, shields: 1 },
      },
    ],
  },
  {
    id: 'trial_bastet',
    title: 'TRIAL OF BASTET',
    subtitle: 'Solar Empress • Sequential 3-Step Campaign',
    guardian: 'bastet',
    steps: [
      {
        step: 1,
        id: 'bastet_s1',
        title: 'Ignite the Solar Statue',
        desc: 'Awaken Bastet from Dormant Stone (Stage 0 → 1+)',
        metric: 'bastetAwakened',
        target: 1,
        reward: { gc: 3000, shards: 25, passXp: 140, shields: 0 },
      },
      {
        step: 2,
        id: 'bastet_s2',
        title: 'Blazing Hot-Roll Mastery',
        desc: 'Hit a 3-in-a-row Hot-Roll Win Streak 3 times',
        metric: 'streaks3xCount',
        target: 3,
        reward: { gc: 6500, shards: 55, passXp: 260, shields: 1 },
      },
      {
        step: 3,
        id: 'bastet_s3',
        title: 'Vanquish the Temple Bosses',
        desc: 'Defeat Wave 3 (or Wave 4 Apex Overdrive) in Celestial Overload twice',
        metric: 'overloadBossClears',
        target: 2,
        reward: { gc: 12000, shards: 110, passXp: 420, shields: 2 },
      },
    ],
  },
  {
    id: 'trial_sovereign',
    title: 'TRIAL OF THE SOVEREIGN',
    subtitle: 'Apex Pharaoh Mastery • High-Difficulty Campaign',
    guardian: 'both',
    steps: [
      {
        step: 1,
        id: 'sovereign_s1',
        title: 'Decree Disciplined',
        desc: 'Claim 6 Daily Decree tiers across your sessions',
        metric: 'dailyTiersClaimed',
        target: 6,
        reward: { gc: 5000, shards: 45, passXp: 200, shields: 1 },
      },
      {
        step: 2,
        id: 'sovereign_s2',
        title: 'Tactical Chamber Conqueror',
        desc: 'Clear 3 Hard-Mode Bonus Chambers (Vault Floor 2+, 6-Orb Stone Shatter, Storm Gate 5+, Inner Ring, or Boss Wave 4)',
        metric: 'hardBonusClears',
        target: 3,
        reward: { gc: 10000, shards: 80, passXp: 340, shields: 1 },
      },
      {
        step: 3,
        id: 'sovereign_s3',
        title: 'Crown of the Immortal',
        desc: 'Complete 2 Sovereign Feats (Clear Vault Floor 3, Ascension Gate 6+, OR 50×+ Ultra Win)',
        metric: 'sovereignFeats',
        target: 2,
        reward: { gc: 18000, shards: 180, passXp: 560, shields: 2 },
      },
    ],
  },
];

export const WEEKLY_GRAND_DECREES = [
  {
    id: 'weekly_spins_250',
    title: 'TEMPLE PILGRIMAGE',
    desc: 'Complete 250 spins during this 7-day cycle (Casual-friendly milestone!)',
    metric: 'weeklySpins',
    target: 250,
    reward: { gc: 8000, sc: 0, shards: 55, passXp: 220, shields: 1 },
  },
  {
    id: 'weekly_spins_750',
    title: 'GRAND MARATHON',
    desc: 'Complete 750 spins during this 7-day cycle',
    metric: 'weeklySpins',
    target: 750,
    reward: { gc: 16000, sc: 0, shards: 100, passXp: 380, shields: 1 },
  },
  {
    id: 'weekly_bonuses_10',
    title: 'CHAMBER WARLORD',
    desc: 'Trigger or clear 10 Bonus Chambers this week',
    metric: 'weeklyBonuses',
    target: 10,
    reward: { gc: 20000, sc: 0, shards: 125, passXp: 420, shields: 2 },
  },
  {
    id: 'weekly_hard_3',
    title: 'APEX SOVEREIGN TRIAL',
    desc: 'Beat 3 Hard-Mode Bonus Chambers OR land 50×+ Ultra Wins',
    metric: 'weeklyApexFeats',
    target: 3,
    reward: { gc: 28000, sc: 0, shards: 185, passXp: 560, shields: 2 },
  },
];

export const MISSIONS_CONFIG = {
  storagePrefix: 'egyptslots_missions_v2',
  /** Max free SC earnable from missions per local day (daily reward is separate). */
  scDailyCap: 1.0,
  /** Win-back threshold: player gone this many days gets comeback flag. */
  comebackAfterDays: 2,
  /** "Complete all Tier I decrees today" bonus. */
  trioReward: { gc: 5000, sc: 0.25, shards: 30, passXp: 150, shields: 1 },
  /**
   * 5 Escalating Daily Decrees (Tier I Bronze -> Tier II Gold -> Tier III Apex).
   * Top-level `id`, `target`, and `reward` preserve 100% compatibility with Tier I
   * contracts (`spin_50`, `bonus_2`, `bigwin_1`, `both_modes`) while chaining into
   * harder Tier II & Tier III milestones!
   */
  missions: [
    {
      id: 'spin_50',
      title: 'SPIN MASTER',
      desc: 'Spin 50 times today',
      metric: 'spins',
      target: 50,
      reward: { gc: 2000, sc: 0.10, passXp: 80, shards: 10, shields: 0 },
      tiers: [
        { tier: 1, id: 'spin_50',    badge: 'BRONZE', title: 'SPIN MASTER I',   desc: 'Spin 50 times today',   metric: 'spins', target: 50,  reward: { gc: 2000,  sc: 0.10, passXp: 80,  shards: 10, shields: 0 } },
        { tier: 2, id: 'spin_50_t2', badge: 'GOLD',   title: 'SPIN MASTER II',  desc: 'Spin 150 times today',  metric: 'spins', target: 150, reward: { gc: 5500,  sc: 0,    passXp: 160, shards: 30, shields: 0 } },
        { tier: 3, id: 'spin_50_t3', badge: 'APEX',   title: 'SPIN MASTER III', desc: 'Spin 350 times today',  metric: 'spins', target: 350, reward: { gc: 8000,  sc: 0,    passXp: 280, shards: 75, shields: 1 } },
      ],
    },
    {
      id: 'hot_roll',
      title: 'HOT-ROLL MASTER',
      desc: 'Hit a 2× Win Streak in a row',
      metric: 'maxWinStreak',
      target: 2,
      reward: { gc: 2500, sc: 0, passXp: 80, shards: 15, shields: 0 },
      tiers: [
        { tier: 1, id: 'hot_roll',    badge: 'BRONZE', title: 'HOT-ROLL I',   desc: 'Hit a 2× Win Streak in a row', metric: 'maxWinStreak', target: 2, reward: { gc: 2500,  sc: 0, passXp: 80,  shards: 15, shields: 0 } },
        { tier: 2, id: 'hot_roll_t2', badge: 'GOLD',   title: 'HOT-ROLL II',  desc: 'Hit a 4× Unstoppable Streak',  metric: 'maxWinStreak', target: 4, reward: { gc: 4000,  sc: 0, passXp: 175, shards: 45, shields: 0 } },
        { tier: 3, id: 'hot_roll_t3', badge: 'APEX',   title: 'HOT-ROLL III', desc: 'Hit a 6× Immortal Win Streak', metric: 'maxWinStreak', target: 6, reward: { gc: 9000,  sc: 0, passXp: 310, shards: 90, shields: 1 } },
      ],
    },
    {
      id: 'bonus_2',
      title: 'BONUS HUNTER',
      desc: 'Trigger 2 bonus games today',
      metric: 'bonuses',
      target: 2,
      reward: { gc: 5000, sc: 0.25, passXp: 100, shards: 20, shields: 0 },
      tiers: [
        { tier: 1, id: 'bonus_2',    badge: 'BRONZE', title: 'BONUS HUNTER I',    desc: 'Trigger 2 bonus games today',      metric: 'bonuses',         target: 2, reward: { gc: 5000,  sc: 0.25, passXp: 100, shards: 20, shields: 0 } },
        { tier: 2, id: 'bonus_2_t2', badge: 'GOLD',   title: 'BONUS CONQUEROR II', desc: 'Trigger 5 bonus games today',     metric: 'bonuses',         target: 5, reward: { gc: 6000,  sc: 0,    passXp: 190, shards: 50, shields: 0 } },
        { tier: 3, id: 'bonus_2_t3', badge: 'APEX',   title: 'CHAMBER APEX III',  desc: 'Clear 2 Hard-Mode Bonus Chambers', metric: 'hardBonusClears', target: 2, reward: { gc: 10000, sc: 0,    passXp: 330, shards: 100, shields: 1 } },
      ],
    },
    {
      id: 'bigwin_1',
      title: 'HIGH ROLLER',
      desc: 'Land a win of 10× your bet or more',
      metric: 'bigWins',
      target: 1,
      reward: { gc: 3000, sc: 0.15, passXp: 90, shards: 15, shields: 0 },
      tiers: [
        { tier: 1, id: 'bigwin_1',    badge: 'BRONZE', title: 'HIGH ROLLER I',   desc: 'Land 1 win of 10× your bet or more',  metric: 'bigWins',    target: 1, reward: { gc: 3000,  sc: 0.15, passXp: 90,  shards: 15, shields: 0 } },
        { tier: 2, id: 'bigwin_1_t2', badge: 'GOLD',   title: 'HIGH ROLLER II',  desc: 'Land 3 wins of 15× your bet or more', metric: 'megaWins15', target: 3, reward: { gc: 5000,  sc: 0,    passXp: 185, shards: 50, shields: 0 } },
        { tier: 3, id: 'bigwin_1_t3', badge: 'APEX',   title: 'MEGA HUNTER III', desc: 'Land 2 wins of 30×+ Mega Win',        metric: 'megaWins30', target: 2, reward: { gc: 9000,  sc: 0,    passXp: 320, shards: 95, shields: 1 } },
      ],
    },
    {
      id: 'both_modes',
      title: 'GUARDIAN AWAKENER',
      desc: 'Spin in both GC & SC OR advance 2 Guardian stages',
      metric: 'modesOrGuardian',
      target: 2,
      reward: { gc: 1500, sc: 0.10, passXp: 70, shards: 15, shields: 0 },
      tiers: [
        { tier: 1, id: 'both_modes',    badge: 'BRONZE', title: 'GUARDIAN AWAKENER I',  desc: 'Spin both GC & SC OR advance 2 Guardian stages', metric: 'modesOrGuardian', target: 2, reward: { gc: 1500,  sc: 0.10, passXp: 70,  shards: 15, shields: 0 } },
        { tier: 2, id: 'both_modes_t2', badge: 'GOLD',   title: 'GUARDIAN AWAKENER II', desc: 'Advance Guardians 6 total stages today',         metric: 'guardianStages',  target: 6, reward: { gc: 4000,  sc: 0,    passXp: 170, shards: 45, shields: 0 } },
        { tier: 3, id: 'both_modes_t3', badge: 'APEX',   title: 'DUAL APEX OVERCHARGE', desc: 'Reach 4/4 Apex Charge on BOTH Guardians',        metric: 'dualApexReached', target: 1, reward: { gc: 8000,  sc: 0,    passXp: 300, shards: 90, shields: 1 } },
      ],
    },
  ],
  royalPass: ROYAL_PASS_CONFIG,
  storyQuestlines: STORY_QUESTLINES,
  weeklyDecrees: WEEKLY_GRAND_DECREES,
};

/* ----------------------------- date helpers ----------------------------- */

function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(aKey, bKey) {
  const [ay, am, ad] = aKey.split('-').map(Number);
  const [by, bm, bd] = bKey.split('-').map(Number);
  const a = new Date(ay, am - 1, ad);
  const b = new Date(by, bm - 1, bd);
  return Math.floor((b - a) / 86400000);
}

/* ------------------------------ state core ------------------------------ */

function freshState(dateKey) {
  return {
    date: dateKey,
    lastVisit: dateKey,
    spins: 0,
    bonuses: 0,
    bigWins: 0,
    megaWins15: 0,
    megaWins30: 0,
    maxWinStreak: 0,
    guardianStages: 0,
    dualApexReached: 0,
    hardBonusClears: 0,
    modes: {},          // { GC: true, SC: true }
    claimed: {},        // { tierMissionId: true }
    scAwardedToday: 0,
    trioClaimed: false,
  };
}

function storageOrMemory(storage) {
  if (storage) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch (_) {}
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
}

export function loadMissionsState(userId, storage) {
  const store = storageOrMemory(storage);
  const key = `${MISSIONS_CONFIG.storagePrefix}:${userId || 'guest'}`;
  const today = localDateKey();
  let comebackDue = false;

  let state = null;
  try {
    const raw = store.getItem(key);
    if (raw) state = JSON.parse(raw);
  } catch (_) { /* corrupted entry -> start fresh */ }

  if (!state || typeof state !== 'object') {
    state = freshState(today);
  } else {
    if (state.lastVisit && daysBetween(state.lastVisit, today) >= MISSIONS_CONFIG.comebackAfterDays) {
      comebackDue = true;
    }
    if (state.date !== today) {
      state = { ...freshState(today), lastVisit: today };
    }
  }
  state.lastVisit = today;
  saveMissionsState(userId, state, storage);
  return { state, comebackDue };
}

export function saveMissionsState(userId, state, storage) {
  const store = storageOrMemory(storage);
  const key = `${MISSIONS_CONFIG.storagePrefix}:${userId || 'guest'}`;
  try {
    store.setItem(key, JSON.stringify(state));
  } catch (_) {}
}

/* ------------------------------ progression ------------------------------ */

export function readMetricValue(state, metric) {
  if (metric === 'modes') return Object.keys(state.modes || {}).length;
  if (metric === 'modesOrGuardian') {
    return Math.max(Object.keys(state.modes || {}).length, state.guardianStages || 0);
  }
  return state[metric] || 0;
}

export function recordSpin(
  state,
  {
    mode = 'GC',
    winAmount = 0,
    betAmount = 0,
    bonusTriggered = false,
    winStreak = 0,
    guardianStageAdvanced = false,
    dualApex = false,
    hardBonusCleared = false,
  } = {}
) {
  const next = { ...state, modes: { ...(state.modes || {}) }, claimed: { ...(state.claimed || {}) } };
  const events = [];
  const prevProgress = missionProgress(next);

  next.spins = (next.spins || 0) + 1;
  if (bonusTriggered) next.bonuses = (next.bonuses || 0) + 1;
  if (betAmount > 0 && winAmount >= betAmount * 10) next.bigWins = (next.bigWins || 0) + 1;
  if (betAmount > 0 && winAmount >= betAmount * 15) next.megaWins15 = (next.megaWins15 || 0) + 1;
  if (betAmount > 0 && winAmount >= betAmount * 30) next.megaWins30 = (next.megaWins30 || 0) + 1;
  if (winStreak > (next.maxWinStreak || 0)) next.maxWinStreak = winStreak;
  if (guardianStageAdvanced) next.guardianStages = (next.guardianStages || 0) + 1;
  if (dualApex) next.dualApexReached = 1;
  if (hardBonusCleared) next.hardBonusClears = (next.hardBonusClears || 0) + 1;
  if (mode === 'GC' || mode === 'SC') next.modes[mode] = true;

  const afterProgress = missionProgress(next);
  MISSIONS_CONFIG.missions.forEach((m, i) => {
    if (!next.claimed[m.id] && prevProgress[i] < m.target && afterProgress[i] >= m.target) {
      events.push({ type: 'mission_completed', mission: m });
    }
  });

  return { state: next, events };
}

function missionProgress(state) {
  return MISSIONS_CONFIG.missions.map((m) => readMetricValue(state, m.metric));
}

export function getActiveTierForMission(mission, state) {
  const tiers = mission.tiers || [
    { tier: 1, id: mission.id, badge: 'BRONZE', title: mission.title, desc: mission.desc, metric: mission.metric, target: mission.target, reward: mission.reward },
  ];
  for (const t of tiers) {
    if (!state.claimed?.[t.id]) return t;
  }
  return tiers[tiers.length - 1];
}

export function getMissionsView(state) {
  const list = MISSIONS_CONFIG.missions.map((m) => {
    const tiers = m.tiers || [
      { tier: 1, id: m.id, badge: 'BRONZE', title: m.title, desc: m.desc, metric: m.metric, target: m.target, reward: m.reward },
    ];
    const activeTier = getActiveTierForMission(m, state);
    const val = readMetricValue(state, activeTier.metric);
    const allTiersClaimed = tiers.every((t) => Boolean(state.claimed?.[t.id]));
    const tier1 = tiers[0];
    const tier1Progress = readMetricValue(state, tier1.metric);
    return {
      ...m,
      activeTierId: activeTier.id,
      tier: activeTier.tier,
      maxTier: tiers.length,
      badge: activeTier.badge,
      activeTitle: activeTier.title,
      activeDesc: activeTier.desc,
      activeTarget: activeTier.target,
      activeReward: activeTier.reward,
      progress: Math.min(val, activeTier.target),
      complete: val >= activeTier.target,
      claimed: allTiersClaimed,
      tierClaimed: Boolean(state.claimed?.[activeTier.id]),
      tier1Complete: tier1Progress >= tier1.target,
      tier1Claimed: Boolean(state.claimed?.[tier1.id]),
      tiers: tiers.map((t) => {
        const tv = readMetricValue(state, t.metric);
        return {
          ...t,
          progress: Math.min(tv, t.target),
          complete: tv >= t.target,
          claimed: Boolean(state.claimed?.[t.id]),
        };
      }),
    };
  });
  const allTier1Claimed = list.every((m) => m.tier1Claimed);
  return {
    list,
    trioReady: allTier1Claimed && !state.trioClaimed,
    trioClaimed: Boolean(state.trioClaimed),
    scRemainingToday: Math.max(0, MISSIONS_CONFIG.scDailyCap - (state.scAwardedToday || 0)),
  };
}

/* -------------------------------- claiming ------------------------------- */

function tryClaim(state, reward) {
  if ((state.scAwardedToday || 0) + (reward.sc || 0) > MISSIONS_CONFIG.scDailyCap + 1e-9) {
    return { error: 'sc_cap_reached' };
  }
  return null;
}

export function findTierById(missionId) {
  for (const m of MISSIONS_CONFIG.missions) {
    const tiers = m.tiers || [
      { tier: 1, id: m.id, badge: 'BRONZE', title: m.title, desc: m.desc, metric: m.metric, target: m.target, reward: m.reward },
    ];
    const found = tiers.find((t) => t.id === missionId);
    if (found) return { mission: m, tier: found };
  }
  return null;
}

export function claimMission(state, missionId) {
  const hit = findTierById(missionId);
  if (!hit) return { state, error: 'unknown_mission' };
  const { tier } = hit;
  if (state.claimed?.[tier.id]) return { state, error: 'already_claimed' };
  const progress = readMetricValue(state, tier.metric);
  if (progress < tier.target) return { state, error: 'not_complete' };

  const blocked = tryClaim(state, tier.reward);
  if (blocked) return { state, ...blocked };

  const next = {
    ...state,
    claimed: { ...(state.claimed || {}), [tier.id]: true },
    scAwardedToday: (state.scAwardedToday || 0) + (tier.reward.sc || 0),
  };
  return { state: next, reward: tier.reward, mission: tier };
}

export function claimTrio(state) {
  const view = getMissionsView(state);
  if (view.trioClaimed) return { state, error: 'already_claimed' };
  if (!view.trioReady) return { state, error: 'not_complete' };

  const blocked = tryClaim(state, MISSIONS_CONFIG.trioReward);
  if (blocked) return { state, ...blocked };

  const next = {
    ...state,
    trioClaimed: true,
    scAwardedToday: (state.scAwardedToday || 0) + (MISSIONS_CONFIG.trioReward.sc || 0),
  };
  return { state: next, reward: MISSIONS_CONFIG.trioReward };
}
