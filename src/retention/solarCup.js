// ============================================================================
// PHARAOH'S SOLAR CUP — WEEKLY LIVE TOURNAMENT & LEADERBOARD ENGINE
// (`src/retention/solarCup.js`)
// ============================================================================
// Pure, deterministic weekly tournament logic (zero DOM dependencies):
//  - ISO-week rolling 7-day bracket (`YYYY-Www`) so players compete all week
//  - Points earned from spin activity, win multipliers, expanding wilds, bonuses & 10x+ hits
//  - 4 Divisions: Bronze Sand -> Silver Scarab -> Gold Pharaoh -> Apex Sovereign
//  - Deterministic seeded temple rivals paced by elapsed week progress so brackets
//    always feel active and climbable, with optional real server entries mergeable.
// ============================================================================

export const SOLAR_CUP_CONFIG = {
  storagePrefix: 'egyptslots_solar_cup_v1',
  bracketSize: 20,
  promotionCutoff: 5,
  divisions: [
    { id: 'bronze', name: 'BRONZE SAND', color: '#d97706', minPoints: 0, rivalScale: 1.0, rewardShards: 40 },
    { id: 'silver', name: 'SILVER SCARAB', color: '#94a3b8', minPoints: 1200, rivalScale: 1.75, rewardShards: 70 },
    { id: 'gold', name: 'GOLD PHARAOH', color: '#fbbf24', minPoints: 3200, rivalScale: 2.75, rewardShards: 110 },
    { id: 'apex', name: 'APEX SOVEREIGN', color: '#00f0ff', minPoints: 7000, rivalScale: 4.2, rewardShards: 180 },
  ],
  scoring: {
    baseSpinPts: 10,
    multiplierScale: 25, // +25 pts per 1x bet won (only on net wins >= bet, or 10 pts partial)
    expandingWildBonus: 120,
    bonusTriggerBonus: 250,
    bigWinBonus: 500, // 10x+ bet
    streakBonuses: {
      2: 75,
      3: 150,
      4: 250,
      5: 400, // 5+ wins in a row
    },
  },
};

const RIVAL_ROSTER = [
  { id: 'r1', name: 'LuxorKing88', avatar: '👑', basePts: 1480 },
  { id: 'r2', name: 'NileQueen_V', avatar: '🌸', basePts: 1320 },
  { id: 'r3', name: 'AnubisStrike', avatar: '⚡', basePts: 1190 },
  { id: 'r4', name: 'ScarabSovereign', avatar: '🪲', basePts: 1060 },
  { id: 'r5', name: 'SolarChariot', avatar: '☀️', basePts: 940 },
  { id: 'r6', name: 'CairoHighRoller', avatar: '💎', basePts: 830 },
  { id: 'r7', name: 'BastetFlame', avatar: '🔥', basePts: 720 },
  { id: 'r8', name: 'ChakraSpinner', avatar: '🌀', basePts: 615 },
  { id: 'r9', name: 'GizaGoldRush', avatar: '🏺', basePts: 525 },
  { id: 'r10', name: 'RaAscendant', avatar: '🌟', basePts: 450 },
  { id: 'r11', name: 'DuatVoyager', avatar: '🦅', basePts: 380 },
  { id: 'r12', name: 'SphinxRiddle', avatar: '🦁', basePts: 315 },
  { id: 'r13', name: 'LotusEmperor', avatar: '🪷', basePts: 260 },
  { id: 'r14', name: 'PharaohVortex', avatar: '⚔️', basePts: 210 },
  { id: 'r15', name: 'ObeliskAce', avatar: '🏛️', basePts: 165 },
  { id: 'r16', name: 'CrownMystic', avatar: '🔮', basePts: 125 },
  { id: 'r17', name: 'EmeraldAnkh', avatar: '☥', basePts: 90 },
  { id: 'r18', name: 'DesertSpark', avatar: '✨', basePts: 55 },
  { id: 'r19', name: 'TempleInitiate', avatar: '🪙', basePts: 25 },
];

/* ----------------------------- week utilities ----------------------------- */

export function getIsoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getWeekTimeInfo(now = new Date()) {
  const utcDay = now.getUTCDay() || 7; // 1 (Mon) .. 7 (Sun)
  const elapsedMs =
    (utcDay - 1) * 86400000 +
    now.getUTCHours() * 3600000 +
    now.getUTCMinutes() * 60000 +
    now.getUTCSeconds() * 1000;
  const totalWeekMs = 7 * 86400000;
  const remainingMs = Math.max(0, totalWeekMs - elapsedMs);
  const progress = Math.max(0.18, Math.min(1.0, elapsedMs / totalWeekMs));
  const daysLeft = Math.floor(remainingMs / 86400000);
  const hoursLeft = Math.floor((remainingMs % 86400000) / 3600000);
  return {
    weekKey: getIsoWeekKey(now),
    progress,
    remainingMs,
    countdownLabel: `${daysLeft}d ${hoursLeft}h left`,
  };
}

function getStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {}
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export function getDivisionForPoints(points = 0) {
  const divs = SOLAR_CUP_CONFIG.divisions;
  let active = divs[0];
  for (const d of divs) {
    if (points >= d.minPoints) active = d;
  }
  return active;
}

export function createFreshCupState(weekKey) {
  return {
    version: 1,
    weekKey,
    points: 0,
    spinsThisWeek: 0,
    bestMultiplier: 0,
    claimedPriorWeekKey: null,
    pendingWeeklyReward: null, // { weekKey, rank, divisionId, rewardShards }
  };
}

export function loadSolarCupState(userId = 'guest', storage = null, now = new Date()) {
  const store = getStorage(storage);
  const key = `${SOLAR_CUP_CONFIG.storagePrefix}:${userId || 'guest'}`;
  const currentWeek = getIsoWeekKey(now);
  let state = null;
  try {
    const raw = store.getItem(key);
    if (raw) state = JSON.parse(raw);
  } catch {}

  if (!state || typeof state !== 'object' || !state.weekKey) {
    state = createFreshCupState(currentWeek);
  } else if (state.weekKey !== currentWeek) {
    // Roll over to new ISO week & issue weekly placement reward if player participated last week
    const priorDiv = getDivisionForPoints(state.points || 0);
    const pendingWeeklyReward =
      (state.points || 0) >= 50
        ? {
            weekKey: state.weekKey,
            points: state.points,
            divisionId: priorDiv.id,
            divisionName: priorDiv.name,
            rewardShards: priorDiv.rewardShards,
          }
        : state.pendingWeeklyReward || null;
    state = {
      ...createFreshCupState(currentWeek),
      pendingWeeklyReward,
    };
  }

  saveSolarCupState(userId, state, storage);
  return state;
}

export function saveSolarCupState(userId = 'guest', state, storage = null) {
  const store = getStorage(storage);
  const key = `${SOLAR_CUP_CONFIG.storagePrefix}:${userId || 'guest'}`;
  try {
    store.setItem(key, JSON.stringify(state));
  } catch {}
}

/**
 * Computes Tournament Points earned from a single evaluated spin.
 */
export function calculateSpinCupPoints({
  winAmount = 0,
  betAmount = 1,
  didExpand = false,
  bonusTriggered = false,
  winStreak = 0,
} = {}) {
  const cfg = SOLAR_CUP_CONFIG.scoring;
  const safeBet = betAmount > 0 ? betAmount : 1;
  const mult = winAmount > 0 ? winAmount / safeBet : 0;

  let pts = cfg.baseSpinPts;
  if (mult >= 1) {
    pts += Math.round(mult * cfg.multiplierScale);
  } else if (winAmount > 0) {
    pts += 8; // Modest participation bump on partial return
  }
  if (didExpand) pts += cfg.expandingWildBonus;
  if (bonusTriggered) pts += cfg.bonusTriggerBonus;
  if (mult >= 10) pts += cfg.bigWinBonus;

  let streakBonusPts = 0;
  const safeStreak = Math.max(0, Number(winStreak) | 0);
  if (winAmount > 0 && safeStreak >= 2) {
    streakBonusPts =
      safeStreak >= 5
        ? cfg.streakBonuses[5]
        : cfg.streakBonuses[safeStreak] || cfg.streakBonuses[2];
    pts += streakBonusPts;
  }

  return { pointsEarned: pts, streakBonusPts, multiplier: Number(mult.toFixed(2)) };
}

export function recordSolarCupSpin(state, spinMeta = {}, now = new Date()) {
  const currentWeek = getIsoWeekKey(now);
  const base = state.weekKey === currentWeek ? state : createFreshCupState(currentWeek);
  const { pointsEarned, multiplier } = calculateSpinCupPoints(spinMeta);

  const prevDiv = getDivisionForPoints(base.points);
  const nextPoints = base.points + pointsEarned;
  const nextDiv = getDivisionForPoints(nextPoints);

  const next = {
    ...base,
    points: nextPoints,
    spinsThisWeek: (base.spinsThisWeek || 0) + 1,
    bestMultiplier: Math.max(base.bestMultiplier || 0, multiplier),
  };

  return {
    state: next,
    pointsEarned,
    promotedDivision: nextDiv.id !== prevDiv.id ? nextDiv : null,
  };
}

export function claimWeeklyCupReward(state) {
  if (!state?.pendingWeeklyReward) {
    return { state, ok: false, rewardShards: 0 };
  }
  const reward = state.pendingWeeklyReward;
  return {
    state: {
      ...state,
      claimedPriorWeekKey: reward.weekKey,
      pendingWeeklyReward: null,
    },
    ok: true,
    rewardShards: reward.rewardShards || 40,
    reward,
  };
}

/**
 * Builds the live ranked 20-player Solar Cup bracket combining deterministic weekly rivals
 * (and optional server entries) with the current player's live score.
 */
export function buildSolarCupView(
  state,
  { playerName = 'You (Pharaoh)', now = new Date(), extraServerEntries = [] } = {}
) {
  const timeInfo = getWeekTimeInfo(now);
  const division = getDivisionForPoints(state?.points || 0);
  const divIdx = SOLAR_CUP_CONFIG.divisions.findIndex((d) => d.id === division.id);
  const nextDivision = SOLAR_CUP_CONFIG.divisions[divIdx + 1] || null;

  const seededRivals = RIVAL_ROSTER.map((r) => {
    const jitter = 0.86 + hashSeed(`${timeInfo.weekKey}:${division.id}:${r.id}`) * 0.28;
    const pts = Math.max(
      15,
      Math.round(r.basePts * division.rivalScale * timeInfo.progress * jitter)
    );
    return {
      id: r.id,
      name: r.name,
      avatar: r.avatar,
      points: pts,
      isPlayer: false,
    };
  });

  const mergedRivals = [
    ...seededRivals,
    ...(Array.isArray(extraServerEntries) ? extraServerEntries : []),
  ].slice(0, SOLAR_CUP_CONFIG.bracketSize - 1);

  const playerEntry = {
    id: 'player_self',
    name: playerName || 'You (Pharaoh)',
    avatar: '⚡',
    points: state?.points || 0,
    isPlayer: true,
  };

  const leaderboard = [...mergedRivals, playerEntry]
    .sort((a, b) => b.points - a.points || (a.isPlayer ? -1 : 1))
    .map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
      inPromotionZone: idx + 1 <= SOLAR_CUP_CONFIG.promotionCutoff,
    }));

  const playerRow = leaderboard.find((e) => e.isPlayer) || leaderboard[leaderboard.length - 1];
  const playerRank = playerRow?.rank || leaderboard.length;
  const aboveRow = playerRank > 1 ? leaderboard[playerRank - 2] : null;
  const pointsToNextRank = aboveRow ? Math.max(1, aboveRow.points - playerEntry.points + 1) : 0;

  return {
    weekKey: timeInfo.weekKey,
    countdownLabel: timeInfo.countdownLabel,
    division,
    nextDivision,
    points: playerEntry.points,
    spinsThisWeek: state?.spinsThisWeek || 0,
    bestMultiplier: state?.bestMultiplier || 0,
    playerRank,
    bracketSize: leaderboard.length,
    inPromotionZone: playerRank <= SOLAR_CUP_CONFIG.promotionCutoff,
    pointsToNextRank,
    nextRankTargetName: aboveRow?.name || null,
    pendingWeeklyReward: state?.pendingWeeklyReward || null,
    leaderboard,
  };
}
