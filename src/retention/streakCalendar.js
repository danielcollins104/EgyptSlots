// ============================================================================
// 7-DAY PHARAOH'S SOLAR STREAK CALENDAR + ANKH STREAK SHIELD
// (`src/retention/streakCalendar.js`)
// ============================================================================
// Grounded in the endowment effect & 2026 mobile retention benchmarks:
//  - Visual 7-day escalating milestone track (Sacred Shards + Ankh Shields + Crown)
//  - Automatic Ankh Streak Shield saves a player's streak if they miss 1 day
//  - Awards feed Sacred Shards directly into the Relic Album (zero unverified SC/GC minting)
//  - Pure logic, zero DOM dependencies, 100% unit-testable.
// ============================================================================

export const STREAK_CALENDAR_CONFIG = {
  storagePrefix: 'egyptslots_streak_cal_v1',
  startingShields: 1,
  maxShields: 3,
  days: [
    { day: 1, title: 'Temple Awakening', shards: 25, shields: 0, icon: '🌅', highlight: false },
    { day: 2, title: 'Nile Momentum', shards: 35, shields: 0, icon: '🏺', highlight: false },
    { day: 3, title: "Guardian's Blessing", shards: 50, shields: 1, icon: '🛡️', highlight: true },
    { day: 4, title: 'Solar Alignment', shards: 65, shields: 0, icon: '☀️', highlight: false },
    { day: 5, title: 'Lotus Ascent', shards: 85, shields: 0, icon: '🪷', highlight: false },
    { day: 6, title: 'Relic Forge Surge', shards: 100, shields: 0, icon: '💎', highlight: true },
    { day: 7, title: 'Sovereign 7-Day Climax', shards: 150, shields: 1, icon: '👑', highlight: true },
  ],
};

function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(aKey, bKey) {
  if (!aKey || !bKey) return 0;
  const [ay, am, ad] = aKey.split('-').map(Number);
  const [by, bm, bd] = bKey.split('-').map(Number);
  const a = new Date(ay, am - 1, ad);
  const b = new Date(by, bm - 1, bd);
  return Math.round((b - a) / 86400000);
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

export function createFreshStreakState() {
  return {
    version: 1,
    streakDay: 0, // 0..7 completed in current cycle
    totalClaimedDays: 0,
    completedCycles: 0,
    shields: STREAK_CALENDAR_CONFIG.startingShields,
    lastClaimDate: null,
    shieldUsedOnDate: null,
  };
}

/**
 * Evaluates calendar continuity on load/check:
 *  - gap === 0: already claimed today
 *  - gap === 1: streak continues seamlessly!
 *  - gap === 2 && shields > 0: Ankh Streak Shield automatically saves the streak!
 *  - gap >= 2 (no shield) or gap >= 3: cycle resets gently to Day 1
 */
export function evaluateStreakContinuity(rawState, now = new Date()) {
  const state = {
    ...createFreshStreakState(),
    ...(rawState || {}),
  };
  const today = localDateKey(now);
  let shieldSavedBanner = false;

  if (!state.lastClaimDate) {
    return { state, canClaimToday: true, shieldSavedBanner: false };
  }

  const gap = daysBetween(state.lastClaimDate, today);
  if (gap <= 0) {
    return { state, canClaimToday: false, shieldSavedBanner: state.shieldUsedOnDate === today };
  }

  if (gap === 1) {
    return { state, canClaimToday: true, shieldSavedBanner: false };
  }

  if (gap === 2 && state.shieldUsedOnDate === today) {
    // Already protected earlier today by Ankh Streak Shield (idempotent across re-renders/claims)
    return { state, canClaimToday: true, shieldSavedBanner: true };
  }

  if (gap === 2 && state.shields > 0 && state.streakDay > 0) {
    // Ankh Streak Shield kicks in to save the player's streak!
    const protectedState = {
      ...state,
      shields: Math.max(0, state.shields - 1),
      shieldUsedOnDate: today,
    };
    shieldSavedBanner = true;
    return { state: protectedState, canClaimToday: true, shieldSavedBanner, gentleStepBackBanner: false };
  }

  // Non-punitive Dynasty Streak Policy:
  //  - Missing 1 day without a shield or 2-5 days (gap 2..6): gentle 1-day step-back instead of brutal Day-1 wipe!
  //  - Missing 6+ days (gap >= 7): fresh welcoming cycle (shields always preserved!)
  if (gap >= 2 && gap <= 6 && state.streakDay > 1) {
    return {
      state: {
        ...state,
        streakDay: Math.max(1, state.streakDay - 1),
        shieldUsedOnDate: null,
      },
      canClaimToday: true,
      shieldSavedBanner: false,
      gentleStepBackBanner: true,
    };
  }

  // Long absence -> fresh Day 1 cycle (shields remain!)
  return {
    state: {
      ...state,
      streakDay: 0,
      shieldUsedOnDate: null,
    },
    canClaimToday: true,
    shieldSavedBanner: false,
    gentleStepBackBanner: false,
  };
}

export function loadStreakCalendarState(userId = 'guest', storage = null, now = new Date()) {
  const store = getStorage(storage);
  const key = `${STREAK_CALENDAR_CONFIG.storagePrefix}:${userId || 'guest'}`;
  let parsed = null;
  try {
    const raw = store.getItem(key);
    if (raw) parsed = JSON.parse(raw);
  } catch {}

  const evaluated = evaluateStreakContinuity(parsed, now);
  saveStreakCalendarState(userId, evaluated.state, storage);
  return evaluated;
}

export function saveStreakCalendarState(userId = 'guest', state, storage = null) {
  const store = getStorage(storage);
  const key = `${STREAK_CALENDAR_CONFIG.storagePrefix}:${userId || 'guest'}`;
  try {
    store.setItem(key, JSON.stringify(state));
  } catch {}
}

export function claimStreakDay(state, now = new Date()) {
  const { state: checked, canClaimToday, shieldSavedBanner } = evaluateStreakContinuity(state, now);
  if (!canClaimToday) {
    return { state: checked, ok: false, error: 'already_claimed_today', reward: null, shieldSavedBanner };
  }

  const today = localDateKey(now);
  const nextDayIndex = (checked.streakDay % 7) + 1; // 1..7
  const reward = STREAK_CALENDAR_CONFIG.days[nextDayIndex - 1];
  const completedCycle = nextDayIndex === 7;

  const nextState = {
    ...checked,
    streakDay: nextDayIndex,
    totalClaimedDays: (checked.totalClaimedDays || 0) + 1,
    completedCycles: (checked.completedCycles || 0) + (completedCycle ? 1 : 0),
    shields: Math.min(
      STREAK_CALENDAR_CONFIG.maxShields,
      (checked.shields || 0) + (reward.shields || 0)
    ),
    lastClaimDate: today,
  };

  return {
    state: nextState,
    ok: true,
    dayClaimed: nextDayIndex,
    reward,
    completedCycle,
    shieldSavedBanner,
  };
}

export function buildStreakCalendarView(state, now = new Date()) {
  const { state: checked, canClaimToday, shieldSavedBanner, gentleStepBackBanner = false } =
    evaluateStreakContinuity(state, now);
  const nextClaimDay = canClaimToday ? (checked.streakDay % 7) + 1 : null;
  const completedInCycle = checked.streakDay === 7 && canClaimToday ? 0 : checked.streakDay;

  const days = STREAK_CALENDAR_CONFIG.days.map((d) => ({
    ...d,
    claimed: d.day <= completedInCycle,
    claimable: canClaimToday && d.day === nextClaimDay,
    locked: !canClaimToday ? d.day > completedInCycle : d.day > nextClaimDay,
  }));

  return {
    streakDay: checked.streakDay,
    totalClaimedDays: checked.totalClaimedDays || 0,
    completedCycles: checked.completedCycles || 0,
    shields: checked.shields || 0,
    maxShields: STREAK_CALENDAR_CONFIG.maxShields,
    canClaimToday,
    nextClaimDay,
    shieldSavedBanner,
    gentleStepBackBanner,
    days,
  };
}
