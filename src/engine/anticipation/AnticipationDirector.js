// ============================================================================
// CAUSAL EVIDENCE-BASED ANTICIPATION DIRECTOR
// (`src/engine/anticipation/AnticipationDirector.js`)
// ============================================================================
// Grounded in empirical neuroscience, psychophysiology & regulatory standards:
//   1. Uncertainty Dopamine Ramp (Fiorillo, Tobler & Schultz, Science 2003):
//      Sustained anticipation fires ONLY while a high-value trigger remains
//      mathematically live across unrevealed reels.
//   2. Dual-Phase Tension -> Resolution (Salimpoor et al., Nat. Neurosci. 2011;
//      Huron, Sweet Anticipation ITPRA 2006):
//      Escalating pre-resolution tension resolves cleanly into harmonic bloom
//      on hit or a grounded neutral exhale on miss (never post-spin hype).
//   3. Strict Causality / GLI-11 & UKGC Compliance:
//      This module NEVER inspects unrevealed right-hand columns. Decisions at
//      column `c` depend strictly on already-landed columns `0..c` plus public
//      pre-spin meta state. Outcomes are never altered or leaked ahead of time.
//   4. Anti-Habituation Calibration (Schultz 2016):
//      Tracks consecutive missed full-suspense teases and compresses tease
//      duration by 25% after 3 consecutive misses to avoid cry-wolf fatigue.
//   5. Goal-Gradient Pull (Kivetz, Urminsky & Zheng, JMR 2006):
//      Meta-state proximity (Guardian 3/4, Collector 34-35/36, Relic/Mission
//      1-away) elevates subtle Tier-1 finish-line cues without rigging math.
// ============================================================================

import { MATH_PAYLINES } from '../math/paytableConfig.js';

export const ANTICIPATION_STORAGE_KEY = 'egyptslots_anticipation_comfort_v1';

export const ANTICIPATION_TIERS = Object.freeze({
  FLOW: 0,
  AMBIENT_TEASE: 1,
  SUSPENSE: 2,
  APEX: 3,
});

export const COMFORT_PROFILES = Object.freeze({
  cinema: Object.freeze({
    id: 'cinema',
    label: 'Cinema',
    description: 'Full Tier 1–3 slow-mo suspense, spotlight tunneling, harmonic risers & haptics',
    durationScale: 1.0,
    dimAlpha: 0.38,
    breathScale: 1.015,
    enableSpotlight: true,
    enableDimming: true,
    enableRiser: true,
    enableTicks: true,
    enableBreathZoom: true,
    maxTier: 3,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced',
    description: 'Crisper suspense timing, softer spotlight dimming & no cabinet zoom',
    durationScale: 0.65,
    dimAlpha: 0.22,
    breathScale: 1.0,
    enableSpotlight: true,
    enableDimming: true,
    enableRiser: true,
    enableTicks: true,
    enableBreathZoom: false,
    maxTier: 3,
  }),
  calm: Object.freeze({
    id: 'calm',
    label: 'Calm Flow',
    description: 'Instant smooth reel stops with zero suspense slow-mo or risers (Reduced Motion)',
    durationScale: 0,
    dimAlpha: 0,
    breathScale: 1.0,
    enableSpotlight: false,
    enableDimming: false,
    enableRiser: false,
    enableTicks: false,
    enableBreathZoom: false,
    maxTier: 0,
  }),
});

const HIGH_VALUE_IDS = new Set([
  'high_scarab',
  'high_eye',
  'high_ankh',
  'high_necklace',
  'wild',
  'anubis',
  'wild_expand',
]);

const APEX_HIGH_IDS = new Set(['high_scarab', 'high_eye', 'wild', 'anubis', 'wild_expand']);

function normalizeCell(cell) {
  if (!cell) {
    return {
      id: 'unknown',
      isBonus: false,
      isWild: false,
      isGuardianAwakener: false,
      isExpanding: false,
      isHigh: false,
    };
  }
  const id = typeof cell === 'string' ? cell : cell.id || 'unknown';
  const isBonus = Boolean(
    cell.isBonus || id === 'bonus_chest' || id === 'bonus_crest'
  );
  const isExpanding = Boolean(
    cell.isExpanding || id === 'anubis' || id === 'wild_expand'
  );
  const isWild = Boolean(cell.isWild || isExpanding || id === 'wild');
  const isGuardianAwakener = Boolean(
    cell.isGuardianAwakener || id === 'anubis_scepter' || id === 'bastet_lotus'
  );
  const isHigh = Boolean(
    isWild || cell.tier === 'high' || HIGH_VALUE_IDS.has(id)
  );
  return {
    id,
    isBonus,
    isWild,
    isGuardianAwakener,
    isExpanding,
    isHigh,
  };
}

function prefersReducedMotion() {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch (_) {}
  return false;
}

export function loadComfortProfileId(storage = null) {
  try {
    const store =
      storage ||
      (typeof localStorage !== 'undefined' ? localStorage : null);
    const saved = store?.getItem?.(ANTICIPATION_STORAGE_KEY);
    if (saved && COMFORT_PROFILES[saved]) {
      return saved;
    }
  } catch (_) {}
  return prefersReducedMotion() ? 'calm' : 'cinema';
}

export function saveComfortProfileId(profileId, storage = null) {
  const safe = COMFORT_PROFILES[profileId] ? profileId : 'cinema';
  try {
    const store =
      storage ||
      (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem?.(ANTICIPATION_STORAGE_KEY, safe);
  } catch (_) {}
  return safe;
}

/**
 * Evaluates contiguous high-value symbol threats starting from Column 0 across
 * ONLY the already-landed columns `0..colIndex`.
 */
function evaluateHighLinePrefix(revealedCols, colIndex, activePaylines) {
  if (colIndex < 2) {
    return { bestMatchLen: 0, isApexSymbol: false, threatCells: [] };
  }

  let bestMatchLen = 0;
  let bestIsApex = false;
  let bestCells = [];

  const targetLen = colIndex + 1; // 3 when colIndex=2, 4 when colIndex=3, 5 when colIndex=4
  for (let p = 0; p < activePaylines.length; p++) {
    const line = activePaylines[p];
    const rows = line.rows;
    let baseId = null;
    let allValid = true;
    const cells = [];

    for (let c = 0; c < targetLen; c++) {
      const col = revealedCols[c];
      if (!col || !col[rows[c]]) {
        allValid = false;
        break;
      }
      const cell = col[rows[c]];
      if (cell.isBonus || !cell.isHigh) {
        allValid = false;
        break;
      }
      if (!cell.isWild) {
        if (baseId === null) {
          baseId = cell.id;
        } else if (cell.id !== baseId) {
          allValid = false;
          break;
        }
      }
      cells.push([c, rows[c]]);
    }

    if (allValid && targetLen >= bestMatchLen) {
      const isApex = baseId === null || APEX_HIGH_IDS.has(baseId);
      if (targetLen > bestMatchLen || (isApex && !bestIsApex)) {
        bestMatchLen = targetLen;
        bestIsApex = isApex;
        bestCells = cells;
      }
    }
  }

  return {
    bestMatchLen,
    isApexSymbol: bestIsApex,
    threatCells: bestCells,
  };
}

export class AnticipationDirector {
  constructor(options = {}) {
    this.storage = options.storage || null;
    this.comfortProfileId = options.comfortProfileId
      ? (COMFORT_PROFILES[options.comfortProfileId] ? options.comfortProfileId : 'cinema')
      : loadComfortProfileId(this.storage);
    this.paylines = options.paylines || MATH_PAYLINES;
    this.cols = options.cols || 5;

    // Anti-habituation session memory
    this.consecutiveMissedFullTeases = 0;
    this.stats = {
      spins: 0,
      tier1Count: 0,
      tier2Count: 0,
      tier3Count: 0,
      teaseHits: 0,
      teaseMisses: 0,
      slamAborts: 0,
    };

    // Per-spin causal state (reset on beginSpin)
    this.resetSpinState();
  }

  resetSpinState() {
    this.activeSpin = {
      isTurbo: false,
      activeLinesCount: this.paylines.length,
      meta: {
        anubisCharge: 0,
        bastetCharge: 0,
        bonusMeter: 0,
        bonusMeterTarget: 36,
        relicsNearSet: false,
        missionNearComplete: false,
      },
      revealedCols: new Array(this.cols).fill(null),
      scatterCells: [],
      awakenerCells: [],
      wildCount: 0,
      currentTier: ANTICIPATION_TIERS.FLOW,
      peakTier: ANTICIPATION_TIERS.FLOW,
      activeReason: null,
      activeFocusCells: [],
      hadFullSuspense: false,
      resolved: false,
      resolution: null, // 'hit' | 'miss' | 'abort' | null
    };
  }

  getComfortProfile() {
    return COMFORT_PROFILES[this.comfortProfileId] || COMFORT_PROFILES.cinema;
  }

  setComfortProfile(profileId) {
    this.comfortProfileId = saveComfortProfileId(profileId, this.storage);
    return this.getComfortProfile();
  }

  /**
   * Anti-habituation compression factor:
   * After 3 consecutive missed Tier 2/3 teases, shorten suspense duration by 25%
   * until a hit resets the counter (prevents conditioned-cue fatigue).
   */
  getCooldownDurationScale() {
    return this.consecutiveMissedFullTeases >= 3 ? 0.75 : 1.0;
  }

  /**
   * Starts a fresh spin. Accepts ONLY public pre-spin state (NEVER future reels).
   */
  beginSpin({
    isTurbo = false,
    activeLinesCount = this.paylines.length,
    metaContext = {},
  } = {}) {
    this.resetSpinState();
    this.stats.spins += 1;
    this.activeSpin.isTurbo = Boolean(isTurbo);
    this.activeSpin.activeLinesCount = Math.max(
      1,
      Math.min(this.paylines.length, Number(activeLinesCount) || this.paylines.length)
    );
    this.activeSpin.meta = {
      anubisCharge: Number(metaContext.anubisCharge) || 0,
      bastetCharge: Number(metaContext.bastetCharge) || 0,
      bonusMeter: Number(metaContext.bonusMeter) || 0,
      bonusMeterTarget: Math.max(1, Number(metaContext.bonusMeterTarget) || 36),
      relicsNearSet: Boolean(metaContext.relicsNearSet),
      missionNearComplete: Boolean(metaContext.missionNearComplete),
    };
    return this.getSnapshot();
  }

  /**
   * Strictly causal evaluation called ONLY when column `colIndex` has landed.
   * Returns exact directives for remaining unlanded reels (`colIndex + 1 .. 4`).
   */
  onColumnLanded(colIndex, rawColSymbols = []) {
    const spin = this.activeSpin;
    if (colIndex < 0 || colIndex >= this.cols) {
      return this._buildDirective(colIndex, ANTICIPATION_TIERS.FLOW, null, [], null);
    }

    const normalizedCol = rawColSymbols.map(normalizeCell);
    spin.revealedCols[colIndex] = normalizedCol;

    // Update strictly causal prefix tallies from column `colIndex` only
    for (let r = 0; r < normalizedCol.length; r++) {
      const cell = normalizedCol[r];
      if (cell.isBonus) {
        spin.scatterCells.push([colIndex, r]);
      }
      if (cell.isGuardianAwakener) {
        spin.awakenerCells.push([colIndex, r]);
      }
      if (cell.isWild) {
        spin.wildCount += 1;
      }
    }

    const profile = this.getComfortProfile();
    const hasRemainingReels = colIndex < this.cols - 1;
    const activePaylines = this.paylines.slice(0, spin.activeLinesCount);
    const highLine = evaluateHighLinePrefix(spin.revealedCols, colIndex, activePaylines);

    const scatterCount = spin.scatterCells.length;
    const awakenerCount = spin.awakenerCells.length;

    // 1. Check if an active anticipation target just RESOLVED AS A HIT on this column!
    let resolution = null;
    if (spin.hadFullSuspense && !spin.resolved) {
      const hitScatter3 =
        spin.activeReason === 'bonus_scatters' && scatterCount >= 3;
      const hitAwakener3 =
        spin.activeReason === 'guardian_awakeners' && awakenerCount >= 3;
      const hitFiveOfAKind =
        spin.activeReason === 'high_line_4oak' && colIndex === this.cols - 1 && highLine.bestMatchLen >= 5;

      if (hitScatter3 || hitAwakener3 || hitFiveOfAKind) {
        resolution = 'hit';
        spin.resolved = true;
        spin.resolution = 'hit';
        this.consecutiveMissedFullTeases = 0;
        this.stats.teaseHits += 1;
      } else if (!hasRemainingReels) {
        resolution = 'miss';
        spin.resolved = true;
        spin.resolution = 'miss';
        this.consecutiveMissedFullTeases += 1;
        this.stats.teaseMisses += 1;
      }
    }

    // Turbo or Calm Flow suppresses suspense extensions while still tracking causal resolution
    if (spin.isTurbo || profile.maxTier === 0 || !hasRemainingReels || resolution === 'hit') {
      spin.currentTier = ANTICIPATION_TIERS.FLOW;
      return this._buildDirective(
        colIndex,
        ANTICIPATION_TIERS.FLOW,
        resolution === 'hit' ? spin.activeReason : null,
        spin.activeFocusCells,
        resolution
      );
    }

    // 2. Evaluate strictly causal threat tiers for remaining reels `colIndex + 1 .. 4`
    let nextTier = ANTICIPATION_TIERS.FLOW;
    let reason = null;
    let focusCells = [];

    // Priority A: 2 Bonus Scatters already landed (deciding 3rd Scatter for Bonus Trigger!)
    if (scatterCount === 2) {
      nextTier = colIndex >= 3 ? ANTICIPATION_TIERS.APEX : ANTICIPATION_TIERS.SUSPENSE;
      reason = 'bonus_scatters';
      focusCells = spin.scatterCells.slice();
    }
    // Priority B: 2 Guardian Awakeners landed (deciding 3rd Supernova Relic!)
    else if (awakenerCount === 2) {
      nextTier = colIndex >= 3 ? ANTICIPATION_TIERS.APEX : ANTICIPATION_TIERS.SUSPENSE;
      reason = 'guardian_awakeners';
      focusCells = spin.awakenerCells.slice();
    }
    // Priority C: 4-of-a-Kind High Symbol aligned across Reels 1–4 (Reel 5 decides 5-of-a-Kind!)
    else if (colIndex === 3 && highLine.bestMatchLen >= 4) {
      nextTier = highLine.isApexSymbol
        ? ANTICIPATION_TIERS.APEX
        : ANTICIPATION_TIERS.SUSPENSE;
      reason = 'high_line_4oak';
      focusCells = highLine.threatCells.slice();
    }
    // Priority D: Tier-1 Ambient Tease — 3-of-a-Kind High Symbol on Reels 1–3
    else if (colIndex === 2 && highLine.bestMatchLen >= 3) {
      nextTier = ANTICIPATION_TIERS.AMBIENT_TEASE;
      reason = 'high_line_3oak';
      focusCells = highLine.threatCells.slice();
    }
    // Priority E: Tier-1 Goal-Gradient Finish-Line Proximity (Kivetz et al. 2006)
    else if (colIndex >= 1) {
      const guardianOneAway =
        (spin.meta.anubisCharge >= 3 || spin.meta.bastetCharge >= 3) &&
        (awakenerCount >= 1 || spin.wildCount >= 1);
      const meterOneAway =
        spin.meta.bonusMeter >= spin.meta.bonusMeterTarget - 2 &&
        (scatterCount >= 1 || spin.wildCount >= 1);

      if (guardianOneAway || meterOneAway) {
        nextTier = ANTICIPATION_TIERS.AMBIENT_TEASE;
        reason = guardianOneAway ? 'guardian_apex_proximity' : 'collector_meter_proximity';
        focusCells = scatterCount > 0 ? spin.scatterCells.slice() : spin.awakenerCells.slice();
      }
    }

    // Clamp to user's selected sensory comfort profile
    nextTier = Math.min(nextTier, profile.maxTier);

    const escalated = nextTier > spin.currentTier;
    spin.currentTier = nextTier;
    if (nextTier > spin.peakTier) {
      spin.peakTier = nextTier;
      if (nextTier === ANTICIPATION_TIERS.AMBIENT_TEASE) this.stats.tier1Count += 1;
      if (nextTier === ANTICIPATION_TIERS.SUSPENSE) this.stats.tier2Count += 1;
      if (nextTier === ANTICIPATION_TIERS.APEX) this.stats.tier3Count += 1;
    }

    if (nextTier >= ANTICIPATION_TIERS.SUSPENSE) {
      spin.hadFullSuspense = true;
      spin.activeReason = reason;
      spin.activeFocusCells = focusCells;
    } else if (nextTier === ANTICIPATION_TIERS.AMBIENT_TEASE) {
      spin.activeReason = reason;
      spin.activeFocusCells = focusCells;
    }

    return this._buildDirective(colIndex, nextTier, reason, focusCells, resolution, escalated);
  }

  /**
   * Called immediately when the player invokes Slam Stop (Spacebar or Tap-to-Stop).
   * Cleanly aborts active tension without counting as a frustrated slow-mo miss.
   */
  onSlamStop() {
    const spin = this.activeSpin;
    const wasSuspense = spin.currentTier >= ANTICIPATION_TIERS.SUSPENSE || spin.hadFullSuspense;
    if (wasSuspense && !spin.resolved) {
      spin.resolved = true;
      spin.resolution = 'abort';
      spin.currentTier = ANTICIPATION_TIERS.FLOW;
      this.stats.slamAborts += 1;
    }
    return {
      wasSuspense,
      resolution: wasSuspense ? 'abort' : null,
    };
  }

  _buildDirective(colIndex, tier, reason, focusCells, resolution, escalated = false) {
    const profile = this.getComfortProfile();
    const cooldownScale = this.getCooldownDurationScale();
    const effectiveDurScale = profile.durationScale * cooldownScale;
    const nextCol = colIndex + 1;
    const isFinalCol = nextCol === this.cols - 1;

    let reelPhysics = null;
    if (nextCol < this.cols && tier > ANTICIPATION_TIERS.FLOW && effectiveDurScale > 0) {
      if (tier === ANTICIPATION_TIERS.AMBIENT_TEASE) {
        reelPhysics = {
          suspenseDur: Number((0.18 * effectiveDurScale).toFixed(3)),
          suspensePeakVel: 3300,
          decelSymbols: 4,
          brakePow: 1.48,
        };
      } else if (tier === ANTICIPATION_TIERS.SUSPENSE) {
        reelPhysics = {
          suspenseDur: Number(((isFinalCol ? 0.68 : 0.42) * effectiveDurScale).toFixed(3)),
          suspensePeakVel: isFinalCol ? 3680 : 3480,
          decelSymbols: isFinalCol ? 6 : 5,
          brakePow: isFinalCol ? 2.4 : 1.85,
        };
      } else if (tier === ANTICIPATION_TIERS.APEX) {
        reelPhysics = {
          suspenseDur: Number((0.76 * effectiveDurScale).toFixed(3)),
          suspensePeakVel: 3780,
          decelSymbols: 6,
          brakePow: 2.65,
        };
      }
    }

    const spotlightColor =
      tier === ANTICIPATION_TIERS.APEX
        ? '#00f0ff'
        : tier === ANTICIPATION_TIERS.SUSPENSE
        ? reason === 'bonus_scatters'
          ? '#ffd700'
          : '#38bdf8'
        : '#fbbf24';

    return {
      colIndex,
      nextCol: nextCol < this.cols ? nextCol : null,
      tier,
      escalated,
      reason,
      focusCells: focusCells.slice(),
      resolution, // 'hit' | 'miss' | 'abort' | null
      hadFullSuspense: this.activeSpin.hadFullSuspense,
      cooldownScale,
      profileId: profile.id,
      reelPhysics,
      visuals: {
        spotlightCol: nextCol < this.cols && tier >= ANTICIPATION_TIERS.AMBIENT_TEASE && profile.enableSpotlight ? nextCol : -1,
        spotlightColor,
        dimAlpha: tier >= ANTICIPATION_TIERS.SUSPENSE && profile.enableDimming ? profile.dimAlpha : 0,
        breathScale: tier >= ANTICIPATION_TIERS.SUSPENSE && profile.enableBreathZoom
          ? (tier === ANTICIPATION_TIERS.APEX ? profile.breathScale : 1 + (profile.breathScale - 1) * 0.65)
          : 1.0,
      },
      audio: {
        shouldPlayRiser: tier >= ANTICIPATION_TIERS.SUSPENSE && profile.enableRiser,
        shouldPlayMicroShimmer: tier === ANTICIPATION_TIERS.AMBIENT_TEASE && profile.enableRiser,
        shouldPlayTicks: tier >= ANTICIPATION_TIERS.SUSPENSE && profile.enableTicks,
        riserStage: tier === ANTICIPATION_TIERS.APEX ? 2 : tier === ANTICIPATION_TIERS.SUSPENSE ? 1 : 0,
        ambientSuspenseLevel:
          tier === ANTICIPATION_TIERS.APEX
            ? 1.0
            : tier === ANTICIPATION_TIERS.SUSPENSE
            ? 0.82
            : tier === ANTICIPATION_TIERS.AMBIENT_TEASE
            ? 0.42
            : 0,
      },
    };
  }

  getSnapshot() {
    return {
      comfortProfile: this.getComfortProfile(),
      consecutiveMissedFullTeases: this.consecutiveMissedFullTeases,
      cooldownScale: this.getCooldownDurationScale(),
      currentTier: this.activeSpin.currentTier,
      peakTier: this.activeSpin.peakTier,
      activeReason: this.activeSpin.activeReason,
      hadFullSuspense: this.activeSpin.hadFullSuspense,
      resolution: this.activeSpin.resolution,
      stats: { ...this.stats },
    };
  }
}

export const anticipationDirector = new AnticipationDirector();
export default anticipationDirector;
