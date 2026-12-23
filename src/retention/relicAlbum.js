// ============================================================================
// SACRED RELIC ALBUM & GUARDIAN MASTERY ENGINE (`src/retention/relicAlbum.js`)
// ============================================================================
// Persistent multi-day meta-progression loop grounded in social-casino D7/D28
// retention research:
//  - 12 collectible Egyptian relics across 3 themed Royal Sets (never reset daily)
//  - Duplicate Protection via Sacred Shards (100 shards -> Forge any locked relic)
//  - Set Mastery unlocks exclusive Guardian Martial Arts Moves (wired into
//    `guardianAcrobaticsPlugin.js`) and equippable Guardian Pedestal Auras
//  - Pure logic, zero DOM/framework dependencies, 100% unit-testable.
// ============================================================================

export const RELIC_ALBUM_CONFIG = {
  storagePrefix: 'egyptslots_relic_album_v1',
  forgeCost: 100,
  spinShardBase: 6,
  duplicateShardReward: {
    common: 18,
    rare: 26,
    legendary: 38,
  },
  sets: [
    {
      id: 'sands_of_dynasty',
      title: 'SET I • SANDS OF THE DYNASTY',
      subtitle: 'Awaken the Four Sacred Royal Emblems',
      accent: '#10b981',
      auraId: 'emerald_dynasty',
      auraLabel: 'Emerald Dynasty Aura',
      unlockedMoveId: null,
      rewardLabel: 'Unlocks Emerald Dynasty Guardian Aura',
    },
    {
      id: 'trials_of_guardians',
      title: 'SET II • TRIALS OF THE GUARDIANS',
      subtitle: 'Master Anubis & Bastet Combat Trials',
      accent: '#00f0ff',
      auraId: 'solar_master',
      auraLabel: 'Plasma-Solar Master Aura',
      unlockedMoveId: 'meteorCorkscrew',
      unlockedMoveLabel: '1080° METEOR FLIP',
      rewardLabel: 'Unlocks 1080° Meteor Flip + Master Aura',
    },
    {
      id: 'crown_sovereign',
      title: 'SET III • CROWN CHAKRA SOVEREIGN',
      subtitle: 'Ascend Across Days & Bonus Vaults',
      accent: '#fbbf24',
      auraId: 'celestial_sovereign',
      auraLabel: 'Sovereign Crown Aura',
      unlockedMoveId: 'celestialTwinSlash',
      unlockedMoveLabel: 'CELESTIAL HELIX KICK',
      rewardLabel: 'Unlocks Celestial Helix Kick + Crown Aura',
    },
  ],
  relics: [
    // SET I — Sands of the Dynasty
    {
      id: 'emerald_scarab',
      setId: 'sands_of_dynasty',
      name: 'Emerald Scarab Seal',
      rarity: 'common',
      art: '/assets/symbols/high/high_scarab_no_frame.png',
      hint: 'Win with Scarabs or complete 5 lifetime spins',
      lore: 'Carved from Nile jade, signaling eternal renewal across every spin.',
    },
    {
      id: 'ruby_eye',
      setId: 'sands_of_dynasty',
      name: 'Ruby Eye of Horus',
      rarity: 'common',
      art: '/assets/symbols/high/high_eye_no_frame.png',
      hint: 'Win with Eye of Horus or reach a 3× win streak',
      lore: 'Grants royal perception through the mists of the Duat.',
    },
    {
      id: 'amethyst_ankh',
      setId: 'sands_of_dynasty',
      name: 'Amethyst Ankh of Life',
      rarity: 'common',
      art: '/assets/symbols/high/high_ankh_no_frame.png',
      hint: 'Win with Ankhs or complete 15 lifetime spins',
      lore: 'Channeling the Crown Chakra to sustain temple vitality.',
    },
    {
      id: 'sapphire_collar',
      setId: 'sands_of_dynasty',
      name: 'Sapphire Royal Collar',
      rarity: 'rare',
      art: '/assets/symbols/high/high_necklace_no_frame.png',
      hint: 'Win with Royal Necklaces or land a 5×+ bet win',
      lore: 'Worn by sovereign pharaohs during solar equinox festivals.',
    },

    // SET II — Trials of the Guardians
    {
      id: 'anubis_plasma_scepter',
      setId: 'trials_of_guardians',
      name: "Anubis's Plasma Scepter",
      rarity: 'rare',
      art: '/assets/symbols/high/anubis_scepter.jpg',
      hint: 'Power up Lord Anubis or land an Anubis Scepter relic',
      lore: 'Crackles with high-voltage obsidian lightning from the left pedestal.',
    },
    {
      id: 'bastet_solar_lotus',
      setId: 'trials_of_guardians',
      name: "Bastet's Solar Lotus",
      rarity: 'rare',
      art: '/assets/symbols/high/bastet_lotus.jpg',
      hint: 'Power up Queen Bastet or land a Bastet Lotus relic',
      lore: 'Blooms in golden sunfire whenever Queen Bastet awakens.',
    },
    {
      id: 'twin_column_obelisk',
      setId: 'trials_of_guardians',
      name: 'Twin-Column Obelisk',
      rarity: 'rare',
      art: '/assets/characters/anubis_frame.png',
      hint: 'Trigger a 1×3 Expanding Wild column on the reels',
      lore: 'Commemorates the moment a Guardian towers across all three rows.',
    },
    {
      id: 'guardian_dojo_crest',
      setId: 'trials_of_guardians',
      name: "Guardian's Dojo Crest",
      rarity: 'common',
      art: '/assets/characters/anubis.png',
      hint: 'Tap Anubis or Bastet 5 times to practice martial flips & kicks',
      lore: 'Awarded to masters of the temple kick-flip and roundhouse forms.',
    },

    // SET III — Crown Chakra Sovereign
    {
      id: 'sacred_chest_keystone',
      setId: 'crown_sovereign',
      name: 'Sacred Chest Keystone',
      rarity: 'rare',
      art: '/assets/symbols/high/high_scarab.png',
      hint: 'Enter any Bonus Vault, Hold & Win, or Free Spins round',
      lore: 'Unlocks the hidden vaults beneath the golden reels.',
    },
    {
      id: 'solar_apex_medallion',
      setId: 'crown_sovereign',
      name: 'Solar Apex Medallion',
      rarity: 'legendary',
      art: '/assets/characters/anubis_apex_overcharged.webp',
      hint: 'Reach Stage 4 Apex Overcharge on either Guardian',
      lore: 'Forged at the peak of full 4/4 elemental convergence.',
    },
    {
      id: 'sovereign_10x_coin',
      setId: 'crown_sovereign',
      name: "Pharaoh's 10× Coin",
      rarity: 'legendary',
      art: '/assets/symbols/wild/wild.png',
      hint: 'Land a Big Win of 10× your bet or higher',
      lore: 'Minted in solid royal bullion for legendary high-multiplier strikes.',
    },
    {
      id: 'crown_eternal_return',
      setId: 'crown_sovereign',
      name: 'Crown of Eternal Return',
      rarity: 'legendary',
      art: '/assets/characters/bastet_apex_overcharged.webp',
      hint: 'Play across 2+ distinct calendar days OR reach 40 lifetime spins',
      lore: 'Honors dedicated sovereigns who return across multiple solar cycles.',
    },
  ],
};

export const RELIC_BY_ID = Object.fromEntries(
  RELIC_ALBUM_CONFIG.relics.map((r) => [r.id, r])
);

export const GUARDIAN_AURA_THEMES = {
  default: {
    id: 'default',
    label: 'Classic Temple Aura',
    accent: '#94a3b8',
    requiredSetId: null,
  },
  emerald_dynasty: {
    id: 'emerald_dynasty',
    label: 'Emerald Dynasty Aura',
    accent: '#10b981',
    requiredSetId: 'sands_of_dynasty',
  },
  solar_master: {
    id: 'solar_master',
    label: 'Plasma-Solar Master Aura',
    accent: '#00f0ff',
    requiredSetId: 'trials_of_guardians',
  },
  celestial_sovereign: {
    id: 'celestial_sovereign',
    label: 'Sovereign Crown Aura',
    accent: '#fbbf24',
    requiredSetId: 'crown_sovereign',
  },
  solar_horizon: {
    id: 'solar_horizon',
    label: 'Solar Horizon Aura',
    accent: '#fbbf24',
    requiredSetId: 'boutique',
  },
  sapphire_storm: {
    id: 'sapphire_storm',
    label: 'Duat Sapphire Lightning Aura',
    accent: '#38bdf8',
    requiredSetId: 'boutique',
  },
  obsidian_throne: {
    id: 'obsidian_throne',
    label: 'Obsidian Sovereign Aura',
    accent: '#c084fc',
    requiredSetId: 'boutique',
  },
  celestial_emperor: {
    id: 'celestial_emperor',
    label: 'Celestial Emperor Halo',
    accent: '#f43f5e',
    requiredSetId: 'boutique',
  },
};

/* ----------------------------- date & storage ----------------------------- */

function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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

export function createFreshAlbumState(todayKey = localDateKey()) {
  return {
    version: 1,
    unlocked: {}, // { [relicId]: { unlockedAt: ISO, count: number } }
    shards: 0,
    prestigeRank: 0,
    bonusUnlockedAuras: [],
    equippedAura: 'default',
    claimedSets: {}, // { [setId]: true }
    grandMasterClaimed: false,
    stats: {
      lifetimeSpins: 0,
      lifetimeWins: 0,
      lifetimeBonuses: 0,
      guardianTaps: 0,
      expandingWilds: 0,
      distinctDays: [todayKey],
    },
  };
}

export function loadRelicAlbumState(userId = 'guest', storage = null, nowDate = new Date()) {
  const store = getStorage(storage);
  const key = `${RELIC_ALBUM_CONFIG.storagePrefix}:${userId || 'guest'}`;
  const today = localDateKey(nowDate);
  let state = null;
  try {
    const raw = store.getItem(key);
    if (raw) state = JSON.parse(raw);
  } catch {}

  if (!state || typeof state !== 'object' || !state.unlocked) {
    state = createFreshAlbumState(today);
  } else {
    state = {
      ...createFreshAlbumState(today),
      ...state,
      unlocked: { ...(state.unlocked || {}) },
      claimedSets: { ...(state.claimedSets || {}) },
      stats: {
        ...createFreshAlbumState(today).stats,
        ...(state.stats || {}),
        distinctDays: Array.isArray(state.stats?.distinctDays)
          ? [...state.stats.distinctDays]
          : [today],
      },
    };
    if (!state.stats.distinctDays.includes(today)) {
      state.stats.distinctDays.push(today);
    }
  }

  // Automatic Day-2+ retention relic check on return visit!
  const newlyUnlocked = [];
  if (state.stats.distinctDays.length >= 2 && !state.unlocked.crown_eternal_return) {
    state.unlocked.crown_eternal_return = {
      unlockedAt: nowDate.toISOString(),
      count: 1,
    };
    newlyUnlocked.push(RELIC_BY_ID.crown_eternal_return);
  }

  saveRelicAlbumState(userId, state, storage);
  return { state, newlyUnlocked };
}

export function saveRelicAlbumState(userId = 'guest', state, storage = null) {
  const store = getStorage(storage);
  const key = `${RELIC_ALBUM_CONFIG.storagePrefix}:${userId || 'guest'}`;
  try {
    store.setItem(key, JSON.stringify(state));
  } catch {}
}

/* ----------------------------- helpers & view ----------------------------- */

function cloneState(state) {
  return {
    ...state,
    unlocked: { ...state.unlocked },
    claimedSets: { ...state.claimedSets },
    stats: {
      ...state.stats,
      distinctDays: [...(state.stats?.distinctDays || [])],
    },
  };
}

function grantRelicOrShards(next, relicId, events, nowIso) {
  const relic = RELIC_BY_ID[relicId];
  if (!relic) return;

  if (!next.unlocked[relicId]) {
    next.unlocked[relicId] = { unlockedAt: nowIso, count: 1 };
    events.push({ type: 'relic_unlocked', relic });
  } else {
    const prevCount = next.unlocked[relicId].count || 1;
    next.unlocked[relicId] = { ...next.unlocked[relicId], count: prevCount + 1 };
    const shardBonus = RELIC_ALBUM_CONFIG.duplicateShardReward[relic.rarity] || 18;
    next.shards += shardBonus;
    events.push({ type: 'duplicate_shards', relic, shards: shardBonus });
  }
}

export function getSetProgress(state, setId) {
  const setRelics = RELIC_ALBUM_CONFIG.relics.filter((r) => r.setId === setId);
  const unlockedCount = setRelics.filter((r) => Boolean(state?.unlocked?.[r.id])).length;
  return {
    unlockedCount,
    total: setRelics.length,
    complete: setRelics.length > 0 && unlockedCount >= setRelics.length,
  };
}

export function getUnlockedMasteryMoves(state) {
  const moves = [];
  for (const set of RELIC_ALBUM_CONFIG.sets) {
    if (set.unlockedMoveId && getSetProgress(state, set.id).complete) {
      moves.push(set.unlockedMoveId);
    }
  }
  return moves;
}

export function getUnlockedAuras(state) {
  const auras = ['default'];
  for (const set of RELIC_ALBUM_CONFIG.sets) {
    if (set.auraId && getSetProgress(state, set.id).complete) {
      auras.push(set.auraId);
    }
  }
  for (const extra of state?.bonusUnlockedAuras || []) {
    if (extra && !auras.includes(extra)) auras.push(extra);
  }
  return auras;
}

export function buildAlbumView(state, { forgeCostOverride = null } = {}) {
  const effectiveForgeCost = Math.max(
    50,
    Math.round(Number(forgeCostOverride) || RELIC_ALBUM_CONFIG.forgeCost)
  );
  const totalRelics = RELIC_ALBUM_CONFIG.relics.length;
  const unlockedCount = RELIC_ALBUM_CONFIG.relics.filter((r) => Boolean(state?.unlocked?.[r.id])).length;
  const sets = RELIC_ALBUM_CONFIG.sets.map((s) => {
    const prog = getSetProgress(state, s.id);
    return {
      ...s,
      ...prog,
      claimed: Boolean(state?.claimedSets?.[s.id]),
      relics: RELIC_ALBUM_CONFIG.relics
        .filter((r) => r.setId === s.id)
        .map((r) => ({
          ...r,
          unlocked: Boolean(state?.unlocked?.[r.id]),
          count: state?.unlocked?.[r.id]?.count || 0,
          unlockedAt: state?.unlocked?.[r.id]?.unlockedAt || null,
        })),
    };
  });

  const unlockedAuras = getUnlockedAuras(state);
  const unlockedMoves = getUnlockedMasteryMoves(state);
  const canForge =
    (state?.shards || 0) >= effectiveForgeCost && unlockedCount < totalRelics;
  const prestigeRank = Number(state?.prestigeRank || 0);
  const prestigeShardCost = 400;
  const canPrestige = unlockedCount >= totalRelics && (state?.shards || 0) >= prestigeShardCost && prestigeRank < 10;
  const claimableSetCount = sets.filter((s) => s.complete && !s.claimed).length;
  const isGrandMaster = unlockedCount >= totalRelics;
  const masteryRank =
    prestigeRank > 0
      ? `SOVEREIGN PRESTIGE ★${prestigeRank}`
      : unlockedCount >= 12
      ? 'SOVEREIGN GRANDMASTER'
      : unlockedCount >= 8
      ? 'CHAKRA TEMPLE MASTER'
      : unlockedCount >= 4
      ? 'DYNASTY RELIC KEEPER'
      : 'TEMPLE INITIATE';

  return {
    unlockedCount,
    totalRelics,
    completionPct: Math.round((unlockedCount / totalRelics) * 100),
    shards: state?.shards || 0,
    forgeCost: effectiveForgeCost,
    canForge,
    prestigeRank,
    prestigeShardCost,
    canPrestige,
    claimableSetCount,
    actionBadgeCount: claimableSetCount + (canForge ? 1 : 0) + (canPrestige ? 1 : 0),
    equippedAura: unlockedAuras.includes(state?.equippedAura) ? state.equippedAura : 'default',
    unlockedAuras,
    unlockedMoves,
    isGrandMaster,
    masteryRank,
    sets,
    stats: state?.stats || createFreshAlbumState().stats,
  };
}

/* ----------------------------- event recorders ----------------------------- */

/**
 * Evaluates a completed spin and updates lifetime milestones, relic discoveries, and shards.
 * Pure function — returns `{ state, events }`.
 */
export function recordAlbumSpin(
  state,
  {
    winAmount = 0,
    betAmount = 1,
    winningSymbolIds = [],
    flowStreak = 0,
    bonusTriggered = false,
    didExpand = false,
    anubisCharge = 0,
    bastetCharge = 0,
    landedSymbolIds = [],
  } = {},
  nowDate = new Date()
) {
  const next = cloneState(state);
  const events = [];
  const nowIso = nowDate.toISOString();

  next.stats.lifetimeSpins += 1;
  if (winAmount > 0) next.stats.lifetimeWins += 1;
  if (bonusTriggered) next.stats.lifetimeBonuses += 1;
  if (didExpand) next.stats.expandingWilds += 1;

  // Steady progress on every spin + Hot-Roll streak bonus shards (2, 3, 4, 5+ wins in a row!)
  const streakBonusShards =
    winAmount > 0 && flowStreak >= 5
      ? 45
      : winAmount > 0 && flowStreak === 4
      ? 30
      : winAmount > 0 && flowStreak === 3
      ? 20
      : winAmount > 0 && flowStreak === 2
      ? 12
      : 0;
  next.shards += RELIC_ALBUM_CONFIG.spinShardBase + streakBonusShards;

  const symSet = new Set(
    [...winningSymbolIds, ...landedSymbolIds].filter(Boolean).map((id) => String(id).toLowerCase())
  );
  const winSymSet = new Set(winningSymbolIds.filter(Boolean).map((id) => String(id).toLowerCase()));
  const mult = betAmount > 0 ? winAmount / betAmount : 0;

  // Deterministic milestone unlocks (awarded once, or converts to duplicate shards on repeat big hits)
  if (winSymSet.has('scarab') || next.stats.lifetimeSpins >= 5) {
    if (!next.unlocked.emerald_scarab || winSymSet.has('scarab')) {
      grantRelicOrShards(next, 'emerald_scarab', events, nowIso);
    }
  }
  if (winSymSet.has('eye') || flowStreak >= 3) {
    if (!next.unlocked.ruby_eye || winSymSet.has('eye')) {
      grantRelicOrShards(next, 'ruby_eye', events, nowIso);
    }
  }
  if (winSymSet.has('ankh') || next.stats.lifetimeSpins >= 15) {
    if (!next.unlocked.amethyst_ankh || winSymSet.has('ankh')) {
      grantRelicOrShards(next, 'amethyst_ankh', events, nowIso);
    }
  }
  if (winSymSet.has('necklace') || mult >= 5) {
    if (!next.unlocked.sapphire_collar || winSymSet.has('necklace')) {
      grantRelicOrShards(next, 'sapphire_collar', events, nowIso);
    }
  }
  if (symSet.has('anubis_scepter') || anubisCharge >= 2) {
    if (!next.unlocked.anubis_plasma_scepter || symSet.has('anubis_scepter')) {
      grantRelicOrShards(next, 'anubis_plasma_scepter', events, nowIso);
    }
  }
  if (symSet.has('bastet_lotus') || bastetCharge >= 2) {
    if (!next.unlocked.bastet_solar_lotus || symSet.has('bastet_lotus')) {
      grantRelicOrShards(next, 'bastet_solar_lotus', events, nowIso);
    }
  }
  if (didExpand) {
    grantRelicOrShards(next, 'twin_column_obelisk', events, nowIso);
  }
  if (bonusTriggered) {
    grantRelicOrShards(next, 'sacred_chest_keystone', events, nowIso);
  }
  if (anubisCharge >= 4 || bastetCharge >= 4) {
    if (!next.unlocked.solar_apex_medallion) {
      grantRelicOrShards(next, 'solar_apex_medallion', events, nowIso);
    }
  }
  if (mult >= 10) {
    grantRelicOrShards(next, 'sovereign_10x_coin', events, nowIso);
  }
  if (next.stats.distinctDays.length >= 2 || next.stats.lifetimeSpins >= 40) {
    if (!next.unlocked.crown_eternal_return) {
      grantRelicOrShards(next, 'crown_eternal_return', events, nowIso);
    }
  }

  // Detect any newly completed set
  for (const set of RELIC_ALBUM_CONFIG.sets) {
    const prevComplete = getSetProgress(state, set.id).complete;
    const nowComplete = getSetProgress(next, set.id).complete;
    if (!prevComplete && nowComplete) {
      events.push({ type: 'set_completed', set });
    }
  }

  return { state: next, events };
}

/**
 * Records an interactive tap on Anubis or Bastet (unlocks Guardian's Dojo Crest at 5 taps).
 */
export function recordGuardianTap(state, nowDate = new Date()) {
  const next = cloneState(state);
  const events = [];
  next.stats.guardianTaps += 1;

  if (next.stats.guardianTaps >= 5 && !next.unlocked.guardian_dojo_crest) {
    grantRelicOrShards(next, 'guardian_dojo_crest', events, nowDate.toISOString());
    for (const set of RELIC_ALBUM_CONFIG.sets) {
      const prevComplete = getSetProgress(state, set.id).complete;
      const nowComplete = getSetProgress(next, set.id).complete;
      if (!prevComplete && nowComplete) {
        events.push({ type: 'set_completed', set });
      }
    }
  }

  return { state: next, events };
}

/**
 * Records a Guardian power-up event (can immediately unlock Anubis Scepter, Bastet Lotus, or Apex Medallion).
 */
export function recordGuardianPowerUp(state, side = 'left', level = 1, nowDate = new Date()) {
  const next = cloneState(state);
  const events = [];
  const nowIso = nowDate.toISOString();

  if (side === 'left' && level >= 2 && !next.unlocked.anubis_plasma_scepter) {
    grantRelicOrShards(next, 'anubis_plasma_scepter', events, nowIso);
  }
  if (side === 'right' && level >= 2 && !next.unlocked.bastet_solar_lotus) {
    grantRelicOrShards(next, 'bastet_solar_lotus', events, nowIso);
  }
  if (level >= 4 && !next.unlocked.solar_apex_medallion) {
    grantRelicOrShards(next, 'solar_apex_medallion', events, nowIso);
  }

  for (const set of RELIC_ALBUM_CONFIG.sets) {
    const prevComplete = getSetProgress(state, set.id).complete;
    const nowComplete = getSetProgress(next, set.id).complete;
    if (!prevComplete && nowComplete) {
      events.push({ type: 'set_completed', set });
    }
  }

  return { state: next, events };
}

/**
 * Forges any locked relic using Sacred Shards (100 shards -> guaranteed unlock!).
 */
export function forgeRelic(state, relicId, nowDate = new Date(), { forgeCostOverride = null } = {}) {
  const relic = RELIC_BY_ID[relicId];
  if (!relic) return { state, ok: false, error: 'unknown_relic', events: [] };
  if (state.unlocked[relicId]) return { state, ok: false, error: 'already_unlocked', events: [] };
  const cost = Math.max(50, Math.round(Number(forgeCostOverride) || RELIC_ALBUM_CONFIG.forgeCost));
  if ((state.shards || 0) < cost) {
    return { state, ok: false, error: 'insufficient_shards', events: [] };
  }

  const next = cloneState(state);
  const events = [];
  next.shards -= cost;
  grantRelicOrShards(next, relicId, events, nowDate.toISOString());

  for (const set of RELIC_ALBUM_CONFIG.sets) {
    const prevComplete = getSetProgress(state, set.id).complete;
    const nowComplete = getSetProgress(next, set.id).complete;
    if (!prevComplete && nowComplete) {
      events.push({ type: 'set_completed', set });
    }
  }

  return { state: next, ok: true, events };
}

/**
 * Ascends Relic Album Prestige once all 12 relics are unlocked (consumes 400 Sacred Shards).
 * Gives long-term players a rewarding endgame sink for surplus Sacred Shards.
 */
export function ascendAlbumPrestige(state, shardCost = 400) {
  const totalRelics = RELIC_ALBUM_CONFIG.relics.length;
  const unlockedCount = RELIC_ALBUM_CONFIG.relics.filter((r) => Boolean(state?.unlocked?.[r.id])).length;
  if (unlockedCount < totalRelics) {
    return { state, ok: false, error: 'album_incomplete' };
  }
  const currentRank = Number(state?.prestigeRank || 0);
  if (currentRank >= 10) {
    return { state, ok: false, error: 'max_prestige' };
  }
  if ((state?.shards || 0) < shardCost) {
    return { state, ok: false, error: 'insufficient_shards' };
  }
  const next = cloneState(state);
  next.shards -= shardCost;
  next.prestigeRank = currentRank + 1;
  return { state: next, ok: true, prestigeRank: next.prestigeRank };
}

/**
 * Claims a completed Set Mastery reward (auto-equips its unlocked Guardian Aura).
 */
export function claimSetMastery(state, setId) {
  const set = RELIC_ALBUM_CONFIG.sets.find((s) => s.id === setId);
  if (!set) return { state, ok: false, error: 'unknown_set' };
  if (!getSetProgress(state, setId).complete) return { state, ok: false, error: 'set_incomplete' };
  if (state.claimedSets?.[setId]) return { state, ok: false, error: 'already_claimed' };

  const next = cloneState(state);
  next.claimedSets[setId] = true;
  if (set.auraId) {
    next.equippedAura = set.auraId;
  }
  return { state: next, ok: true, set };
}

/**
 * Equips an unlocked Guardian Pedestal Aura theme.
 */
export function equipGuardianAura(state, auraId) {
  const unlocked = getUnlockedAuras(state);
  if (!unlocked.includes(auraId)) {
    return { state, ok: false, error: 'aura_locked' };
  }
  const next = cloneState(state);
  next.equippedAura = auraId;
  return { state: next, ok: true };
}

/**
 * Credits bonus Sacred Shards from linked meta-systems (7-Day Streak Calendar, Solar Cup).
 */
export function grantBonusShards(state, amount = 0) {
  const add = Math.max(0, Math.round(Number(amount) || 0));
  if (add <= 0) return state;
  const next = cloneState(state);
  next.shards = (next.shards || 0) + add;
  return next;
}
