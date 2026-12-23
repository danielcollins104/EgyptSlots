/**
 * Guardian Acrobatics & Martial Arts GSAP Plugin (v2 — Zero-Glitch 2D Fighting-Game Engine)
 *
 * Powers crisp, glitch-free, unmistakable in-place martial arts & acrobatics for
 * Lord Anubis (left) and Queen Bastet (right) across Desktop, Mobile, Foldables & Big Win.
 *
 * Why pure 2D GPU transforms (`x`, `y`, `rotation`, `scaleX`, `scaleY`, `skewX`)?
 *  - Eliminates WebKit/Chromium GPU layer tearing, `mix-blend-mode` flashing, and
 *    flat paper-sliver distortion caused by `preserve-3d` + `rotationY` on layered portraits.
 *  - Every martial move has a clear, readable silhouette (crouch anticipation -> unmistakable
 *    roundhouse kick lean / 360° tucked flip / low sweep / overhead crescent -> apex hold
 *    synced with glowing kick-arc FX -> elastic hero landing).
 *
 * Stage Progression Gating:
 *  - Stage 0 (Dormant Stone Statue): Completely still; tapping triggers `stoneTremor` only.
 *  - Stage 1 (Awakened): Unlocks `kickFlip`, `roundhouseKick`, `dragonSweep`.
 *  - Stage 2 (Divine Armor): Adds `backflip`, `spinningHeelKick`.
 *  - Stage 3 (Plasma / Solar Orb): Adds `tornadoKick`, `flashUppercut`.
 *  - Stage 4 (Apex Overcharge): Adds `aerialDoubleFlip`.
 *  - Relic Album Mastery Unlocks: `meteorCorkscrew` (Set II), `celestialTwinSlash` (Set III).
 */

import gsap from 'gsap';
import { smoothPerformance } from './smoothPerformancePlugin.js';
import { tactileImpact } from './tactileImpactPlugin.js';

export const ACROBATICS_MOVES = {
  stoneTremor: {
    id: 'stoneTremor',
    label: 'STONE SEALED (0/4)',
    arcType: 'stone-crack',
    minStage: 0,
    stoneOnly: true,
    durationSec: 0.42,
    weight: 0,
    impactDelaySec: 0.14,
    sfx: 'stone',
  },
  kickFlip: {
    id: 'kickFlip',
    label: '360° KICK FLIP',
    arcType: 'flip-ring',
    minStage: 1,
    durationSec: 0.96,
    weight: 30,
    impactDelaySec: 0.36,
    sfx: 'flip',
  },
  roundhouseKick: {
    id: 'roundhouseKick',
    label: 'ROUNDHOUSE KICK',
    arcType: 'roundhouse-slash',
    minStage: 1,
    durationSec: 0.92,
    weight: 34,
    impactDelaySec: 0.28,
    sfx: 'roundhouse',
  },
  dragonSweep: {
    id: 'dragonSweep',
    label: 'DRAGON LOW SWEEP',
    arcType: 'low-sweep',
    minStage: 1,
    durationSec: 0.88,
    weight: 18,
    impactDelaySec: 0.28,
    sfx: 'sweep',
  },
  backflip: {
    id: 'backflip',
    label: 'TUCK BACKFLIP',
    arcType: 'backflip-arc',
    minStage: 2,
    durationSec: 0.98,
    weight: 20,
    impactDelaySec: 0.42,
    sfx: 'flip',
  },
  spinningHeelKick: {
    id: 'spinningHeelKick',
    label: 'SPINNING HEEL KICK',
    arcType: 'high-crescent',
    minStage: 2,
    durationSec: 0.94,
    weight: 22,
    impactDelaySec: 0.32,
    sfx: 'roundhouse',
  },
  tornadoKick: {
    id: 'tornadoKick',
    label: '540° TORNADO KICK',
    arcType: 'tornado-spiral',
    minStage: 3,
    durationSec: 1.12,
    weight: 22,
    impactDelaySec: 0.44,
    sfx: 'tornado',
  },
  flashUppercut: {
    id: 'flashUppercut',
    label: 'RISING SKY KICK',
    arcType: 'sky-slash',
    minStage: 3,
    durationSec: 0.96,
    weight: 18,
    impactDelaySec: 0.32,
    sfx: 'flip',
  },
  aerialDoubleFlip: {
    id: 'aerialDoubleFlip',
    label: '720° APEX DOUBLE FLIP',
    arcType: 'apex-double',
    minStage: 4,
    durationSec: 1.24,
    weight: 16,
    impactDelaySec: 0.48,
    sfx: 'tornado',
  },
  meteorCorkscrew: {
    id: 'meteorCorkscrew',
    label: '1080° METEOR FLIP',
    arcType: 'apex-double',
    minStage: 1,
    requiresMastery: true,
    durationSec: 1.28,
    weight: 22,
    impactDelaySec: 0.48,
    sfx: 'tornado',
  },
  celestialTwinSlash: {
    id: 'celestialTwinSlash',
    label: 'CELESTIAL HELIX KICK',
    arcType: 'tornado-spiral',
    minStage: 1,
    requiresMastery: true,
    durationSec: 1.18,
    weight: 24,
    impactDelaySec: 0.42,
    sfx: 'tornado',
  },
};

export const ACROBATICS_MOVE_IDS = Object.keys(ACROBATICS_MOVES);

// Maps Guardian power-up stages (1..4) to signature martial acrobatics moves
export const STAGE_SIGNATURE_MOVES = {
  1: 'kickFlip',
  2: 'roundhouseKick',
  3: 'tornadoKick',
  4: 'aerialDoubleFlip',
};

// Synchronized dual-guardian choreography presets
export const DUAL_COMBO_PRESETS = {
  standardWin: [
    ['roundhouseKick', 'roundhouseKick'],
    ['kickFlip', 'kickFlip'],
    ['spinningHeelKick', 'roundhouseKick'],
    ['dragonSweep', 'kickFlip'],
  ],
  bigWin: [
    ['tornadoKick', 'tornadoKick'],
    ['aerialDoubleFlip', 'aerialDoubleFlip'],
    ['flashUppercut', 'tornadoKick'],
  ],
  climax: [['aerialDoubleFlip', 'aerialDoubleFlip']],
  ambientSync: [
    ['kickFlip', 'roundhouseKick'],
    ['roundhouseKick', 'kickFlip'],
    ['dragonSweep', 'dragonSweep'],
  ],
};

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function getTierScale(compact = false) {
  const tier = smoothPerformance?.getTier?.() || 'high';
  const base = compact ? 0.38 : 1.0;
  if (tier === 'lite') return base * 0.78;
  if (tier === 'balanced') return base * 0.92;
  return base;
}

/**
 * Builds a pure 2D GPU-composited GSAP Timeline for a specific in-place martial move.
 * Uses zero `rotationX`/`rotationY` so layered character rigs NEVER tear or flatten to a sliver.
 */
export function buildAcrobaticTimeline(target, moveId = 'kickFlip', opts = {}) {
  const side = opts.side === 'right' ? 'right' : 'left';
  // Left guardian (Anubis) strikes inward to the right (+1); Right guardian (Bastet) strikes left (-1)
  const dir = side === 'left' ? 1 : -1;
  const compact = Boolean(opts.compact);
  const scale = getTierScale(compact) * Math.max(0.55, Math.min(1.25, Number(opts.intensity) || 1));
  const reduced = prefersReducedMotion();
  const move = ACROBATICS_MOVES[moveId] || ACROBATICS_MOVES.kickFlip;

  const tl = gsap.timeline({
    defaults: { force3D: true },
    onComplete: () => {
      try {
        gsap.set(target, {
          x: 0,
          y: 0,
          rotation: 0,
          skewX: 0,
          skewY: 0,
          scaleX: 1,
          scaleY: 1,
          clearProps: 'transform,transformOrigin',
        });
      } catch {}
      opts.onComplete?.(move);
    },
  });

  const fireImpact = () => {
    try {
      tactileImpact.onGuardianAcrobaticEvent?.(move.id, 'impact', {
        side,
        isAmbient: Boolean(opts.isAmbient),
      });
    } catch {}
    opts.onImpact?.(move);
  };
  const fireLand = () => {
    try {
      tactileImpact.onGuardianAcrobaticEvent?.(move.id, 'land', {
        side,
        isAmbient: Boolean(opts.isAmbient),
      });
    } catch {}
    opts.onLand?.(move);
  };

  // Dormant stone statue subtle seismic crack tremor (Stage 0, tap-only)
  if (move.id === 'stoneTremor') {
    tl.set(target, { transformOrigin: '50% 85%' })
      .to(target, { x: -2 * scale, rotation: -0.7, duration: 0.09, ease: 'sine.inOut' })
      .call(fireImpact)
      .to(target, { x: 2.2 * scale, rotation: 0.7, duration: 0.09, ease: 'sine.inOut' })
      .to(target, { x: -1.4 * scale, rotation: -0.4, duration: 0.09, ease: 'sine.inOut' })
      .to(target, { x: 1 * scale, rotation: 0.3, duration: 0.09, ease: 'sine.inOut' })
      .to(target, { x: 0, rotation: 0, duration: 0.14, ease: 'power2.out' });
    return tl;
  }

  // Accessible reduced-motion fallback
  if (reduced) {
    tl.to(target, { y: -6 * scale, scaleX: 1.03, scaleY: 1.03, duration: 0.22, ease: 'sine.inOut' })
      .call(fireImpact)
      .to(target, { y: 0, scaleX: 1, scaleY: 1, duration: 0.26, ease: 'sine.inOut' });
    return tl;
  }

  // Smooth, dignified divine-poise & levitation presets (zero jarring 2D cardboard tilts,
  // zero skewX distortion, zero sudden cutout flips — natural fluid rise, breathe, and settle).
  const poiseProfiles = {
    kickFlip: { lift: -8, driftX: 4, sway: 1.4, peakScale: 1.045, rise: 0.32, hold: 0.22, settle: 0.36 },
    roundhouseKick: { lift: -10, driftX: 6, sway: -1.8, peakScale: 1.055, rise: 0.34, hold: 0.24, settle: 0.36 },
    dragonSweep: { lift: -6, driftX: 5, sway: 1.5, peakScale: 1.045, rise: 0.30, hold: 0.22, settle: 0.36 },
    backflip: { lift: -11, driftX: -4, sway: -1.4, peakScale: 1.05, rise: 0.36, hold: 0.22, settle: 0.38 },
    spinningHeelKick: { lift: -10, driftX: 6, sway: -1.6, peakScale: 1.055, rise: 0.34, hold: 0.22, settle: 0.36 },
    tornadoKick: { lift: -12, driftX: 5, sway: 1.8, peakScale: 1.06, rise: 0.36, hold: 0.26, settle: 0.40 },
    flashUppercut: { lift: -13, driftX: 4, sway: -1.5, peakScale: 1.06, rise: 0.36, hold: 0.24, settle: 0.38 },
    aerialDoubleFlip: { lift: -14, driftX: 6, sway: 2.0, peakScale: 1.07, rise: 0.40, hold: 0.28, settle: 0.42 },
    meteorCorkscrew: { lift: -14, driftX: 5, sway: -2.0, peakScale: 1.07, rise: 0.40, hold: 0.28, settle: 0.42 },
    celestialTwinSlash: { lift: -13, driftX: 6, sway: 1.8, peakScale: 1.065, rise: 0.38, hold: 0.26, settle: 0.40 },
  };

  const p = poiseProfiles[move.id] || poiseProfiles.kickFlip;

  tl.set(target, { transformOrigin: '50% 82%' })
    // Gentle inhale & grounded poise preparation
    .to(target, {
      y: 2 * scale,
      scaleX: 1.015,
      scaleY: 0.99,
      duration: 0.16,
      ease: 'sine.inOut',
    })
    // Smooth, fluid celestial levitation & aura expansion
    .to(target, {
      y: p.lift * scale,
      x: dir * p.driftX * scale,
      rotation: dir * p.sway,
      scaleX: p.peakScale,
      scaleY: p.peakScale,
      duration: p.rise,
      ease: 'sine.out',
    })
    .call(fireImpact)
    // Calm floating apex hover
    .to(target, {
      y: (p.lift - 2) * scale,
      x: dir * (p.driftX * 0.75) * scale,
      rotation: dir * (p.sway * 0.5),
      scaleX: p.peakScale + 0.01,
      scaleY: p.peakScale + 0.01,
      duration: p.hold,
      ease: 'sine.inOut',
    })
    .call(fireLand)
    // Graceful, unhurried return to neutral upright stance
    .to(target, {
      y: 0,
      x: 0,
      rotation: 0,
      skewX: 0,
      scaleX: 1,
      scaleY: 1,
      duration: p.settle,
      ease: 'sine.inOut',
    });

  return tl;
}

// ============================================================================
// OFFICIAL GSAP 3 PLUGIN & REGISTERED EFFECTS
// ============================================================================

let pluginRegistered = false;

export const GuardianAcrobaticsGsapPlugin = {
  name: 'guardianAcrobatics',
  version: '2.0.0',
  init(target, value) {
    const cfg = typeof value === 'string' ? { move: value } : value || {};
    this._target = target;
    this._tl = buildAcrobaticTimeline(target, cfg.move || 'kickFlip', cfg);
    return true;
  },
  render() {},
  kill() {
    if (this._tl) {
      this._tl.kill();
      this._tl = null;
    }
  },
};

export function registerGuardianAcrobaticsPlugin() {
  if (pluginRegistered) return true;
  try {
    gsap.registerPlugin(GuardianAcrobaticsGsapPlugin);

    const effectNames = {
      kickFlip: 'guardianKickFlip',
      roundhouseKick: 'guardianRoundhouse',
      tornadoKick: 'guardianTornadoKick',
      backflip: 'guardianBackflip',
      spinningHeelKick: 'guardianSpinningHeel',
      dragonSweep: 'guardianDragonSweep',
      flashUppercut: 'guardianFlashKick',
      aerialDoubleFlip: 'guardianDoubleFlip',
      meteorCorkscrew: 'guardianMeteorFlip',
      celestialTwinSlash: 'guardianCelestialHelix',
    };

    Object.entries(effectNames).forEach(([moveId, effectName]) => {
      if (!gsap.effects?.[effectName]) {
        gsap.registerEffect({
          name: effectName,
          extendTimeline: true,
          defaults: { side: 'left', compact: false, intensity: 1 },
          effect: (targets, config) => {
            const master = gsap.timeline();
            targets.forEach((el) => {
              master.add(buildAcrobaticTimeline(el, moveId, config), 0);
            });
            return master;
          },
        });
      }
    });

    pluginRegistered = true;
    return true;
  } catch {
    return false;
  }
}

registerGuardianAcrobaticsPlugin();

// ============================================================================
// HIGH-LEVEL GUARDIAN ACROBATICS PLUGIN MANAGER
// ============================================================================

class GuardianAcrobaticsManager {
  constructor() {
    this.enabled = true;
    this.activeTimelines = new WeakMap();
    this.lastMoveBySide = { left: null, right: null };
    this.moveCount = 0;
    this.unlockedMasteryMoves = new Set();
  }

  setUnlockedMasteryMoves(moveIds = []) {
    this.unlockedMasteryMoves = new Set(Array.isArray(moveIds) ? moveIds : []);
  }

  getUnlockedMasteryMoves() {
    return Array.from(this.unlockedMasteryMoves);
  }

  isRegistered() {
    return pluginRegistered;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  isEnabled() {
    return this.enabled;
  }

  getCatalog() {
    return ACROBATICS_MOVES;
  }

  getMovesForStage(stage = 1) {
    const numStage = Number(stage) || 0;
    if (numStage <= 0) return [];
    const clampedStage = Math.max(1, Math.min(4, numStage));
    return ACROBATICS_MOVE_IDS.filter((id) => {
      const m = ACROBATICS_MOVES[id];
      if (m.stoneOnly) return false;
      if (m.requiresMastery && !this.unlockedMasteryMoves.has(id)) return false;
      return m.minStage <= clampedStage;
    });
  }

  pickNextMove(side = 'left', stage = 1, excludeId = null) {
    const candidates = this.getMovesForStage(stage);
    if (candidates.length === 0) return 'stoneTremor';
    const lastId = excludeId || this.lastMoveBySide[side];
    const pool = candidates.length > 1 ? candidates.filter((id) => id !== lastId) : candidates;

    let totalWeight = 0;
    for (let i = 0; i < pool.length; i++) {
      totalWeight += ACROBATICS_MOVES[pool[i]].weight || 10;
    }

    let roll = Math.random() * totalWeight;
    for (let i = 0; i < pool.length; i++) {
      roll -= ACROBATICS_MOVES[pool[i]].weight || 10;
      if (roll <= 0) return pool[i];
    }
    return pool[0] || 'kickFlip';
  }

  playMove(el, moveId = 'kickFlip', options = {}) {
    if (!this.enabled || !el) return null;
    const move = ACROBATICS_MOVES[moveId] || ACROBATICS_MOVES.kickFlip;
    const side = options.side === 'right' ? 'right' : 'left';

    const prev = this.activeTimelines.get(el);
    if (prev) {
      prev.kill();
      try {
        gsap.set(el, {
          x: 0,
          y: 0,
          rotation: 0,
          skewX: 0,
          skewY: 0,
          scaleX: 1,
          scaleY: 1,
        });
      } catch {}
    }

    if (!move.stoneOnly) {
      this.lastMoveBySide[side] = move.id;
      this.moveCount += 1;
    }

    options.onStart?.(move, side);

    const tl = buildAcrobaticTimeline(el, move.id, {
      ...options,
      side,
      onComplete: (completedMove) => {
        if (this.activeTimelines.get(el) === tl) {
          this.activeTimelines.delete(el);
        }
        options.onComplete?.(completedMove, side);
      },
    });

    this.activeTimelines.set(el, tl);
    return tl;
  }

  playRandomMove(el, options = {}) {
    const side = options.side === 'right' ? 'right' : 'left';
    const stage = options.stage ?? 1;
    const moveId = this.pickNextMove(side, stage, options.excludeId);
    return {
      moveId,
      move: ACROBATICS_MOVES[moveId],
      timeline: this.playMove(el, moveId, options),
    };
  }

  playDualCombo(leftEl, rightEl, preset = 'standardWin', options = {}) {
    const pairs = DUAL_COMBO_PRESETS[preset] || DUAL_COMBO_PRESETS.standardWin;
    const [leftMove, rightMove] = pairs[Math.floor(Math.random() * pairs.length)] || [
      'kickFlip',
      'roundhouseKick',
    ];
    const staggerMs = Number(options.staggerMs ?? 80);

    const leftTl = leftEl
      ? this.playMove(leftEl, leftMove, {
          ...options,
          side: 'left',
          onStart: (m) => options.onLeftStart?.(m),
          onImpact: (m) => options.onLeftImpact?.(m),
          onLand: (m) => options.onLeftLand?.(m),
          onComplete: (m) => options.onLeftComplete?.(m),
        })
      : null;

    let rightTl = null;
    if (rightEl) {
      if (staggerMs > 0 && typeof setTimeout === 'function') {
        const timerId = setTimeout(() => {
          this.playMove(rightEl, rightMove, {
            ...options,
            side: 'right',
            onStart: (m) => options.onRightStart?.(m),
            onImpact: (m) => options.onRightImpact?.(m),
            onLand: (m) => options.onRightLand?.(m),
            onComplete: (m) => options.onRightComplete?.(m),
          });
        }, staggerMs);
        rightTl = { delayedTimer: timerId, moveId: rightMove };
      } else {
        rightTl = this.playMove(rightEl, rightMove, {
          ...options,
          side: 'right',
          onStart: (m) => options.onRightStart?.(m),
          onImpact: (m) => options.onRightImpact?.(m),
          onLand: (m) => options.onRightLand?.(m),
          onComplete: (m) => options.onRightComplete?.(m),
        });
      }
    }

    return { leftMove, rightMove, leftTl, rightTl };
  }

  createIdleChoreographer({
    getTargets,
    getState,
    onMoveStart,
    onImpact,
    onLand,
    onMoveEnd,
    ambientEnabled = false,
  } = {}) {
    // Autonomous random idle moves are disabled by default (ambientEnabled = false) so
    // guardians stay calm and poised instead of abruptly tweaking out while standing idle.
    let timer = null;
    let disposed = false;

    const triggerAmbientPoise = (side, el, moveId, compact = false) => {
      if (!el || disposed) return;
      this.playMove(el, moveId, {
        side,
        compact,
        intensity: compact ? 0.85 : 0.96,
        isAmbient: true,
        onStart: (m) => onMoveStart?.(side, m),
        onImpact: (m) => onImpact?.(side, m),
        onLand: (m) => onLand?.(side, m),
        onComplete: (m) => onMoveEnd?.(side, m),
      });
    };

    const scheduleNext = (delayMs = 8000) => {
      if (!ambientEnabled || disposed || typeof setTimeout !== 'function') return;
      timer = setTimeout(() => {
        timer = null;
        if (disposed) return;
        const st = getState?.() || {};
        const targets = getTargets?.() || {};
        if (this.enabled && !st.paused && (st.anubisCharge ?? 0) >= 1 && targets.left) {
          triggerAmbientPoise('left', targets.left, this.pickNextMove('left', st.anubisCharge ?? 1));
        }
        scheduleNext(delayMs);
      }, delayMs);
    };

    return {
      start(initialDelayMs = 8000) {
        if (disposed || !ambientEnabled) return;
        if (timer) clearTimeout(timer);
        scheduleNext(initialDelayMs);
      },
      stop() {
        disposed = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
    };
  }

  getStats() {
    return {
      registered: pluginRegistered,
      enabled: this.enabled,
      moveCount: this.moveCount,
      availableMoves: ACROBATICS_MOVE_IDS.length,
      lastMoveBySide: { ...this.lastMoveBySide },
    };
  }
}

export const guardianAcrobatics = new GuardianAcrobaticsManager();
export default guardianAcrobatics;
