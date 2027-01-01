/**
 * Native "Juicy Haptics" + Micro-Hitstop & Desktop Pseudo-Haptics Plugin
 *
 * Bridges the tactile fidelity gap across iOS (Taptic Engine via @capacitor/haptics),
 * Android (native ImpactStyle / NotificationType haptic waveforms), Web (calibrated
 * navigator.vibrate fallback), and Desktop/Electron (Lécuyer pseudo-haptic visual
 * recoil + 45–65ms micro-hitstop freeze-frames).
 *
 * Empirical Foundations:
 *  1. ACM CHI 2021 — "Juicy Haptic Design: Vibrotactile Embellishments Can Improve
 *     Player Experience in Games" (DOI: 10.1145/3411764.3445463):
 *     Synchronized, calibrated tactile pulses tied to anticipation and follow-through
 *     significantly boost Enjoyability & Aesthetic Appeal while outperforming constant
 *     buzzing (enforced here via per-channel anti-clash cooldowns & semantic presets).
 *  2. ACM CHI 2026 — "Quantifying Hit Feedback Preferences in 2D Action Games"
 *     (DOI: 10.1145/3772363.3798911) & Lécuyer's Pseudo-Haptics:
 *     3–6 frame micro-hitstop freeze-frames (~45–65ms) paired with peak-compression
 *     scale punch and damped GPU-composited recoil impart illusory physical weight
 *     even on Desktop/Electron platforms without vibration hardware.
 *
 * Platform & Performance Invariants:
 *  - Animates GPU-composited `transform` ONLY (`force3D: true`, zero layout thrash).
 *  - Zero-allocation hitstop sampler for the 60/120Hz canvas loop in PhaserReelEngine.
 *  - Respects `prefers-reduced-motion`, `smoothPerformance` tiers, mute state, and
 *    turbo mode (compresses/skips hitstop in Turbo Flow so fast play stays snappy).
 *  - Safe to import and unit-test in Node.js environments without DOM/window globals.
 */

import gsap from 'gsap';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { smoothPerformance } from './smoothPerformancePlugin.js';

export { ImpactStyle, NotificationType };

const STORAGE_KEY = 'dc_tactile_haptics_enabled';

export const HITSTOP_BOUNDS = Object.freeze({
  minMs: 40,
  maxMs: 75,
  defaultMs: 52,
  minCooldownMs: 110,
});

export const TACTILE_PRESETS = Object.freeze({
  uiTap: {
    id: 'uiTap',
    haptic: { kind: 'selection' },
    webPattern: [8],
    hitstopMs: 0,
    cooldownMs: 38,
    priority: 1,
    recoil: null,
  },
  spinStart: {
    id: 'spinStart',
    haptic: { kind: 'impact', style: ImpactStyle.Light },
    webPattern: [12],
    hitstopMs: 0,
    cooldownMs: 80,
    priority: 2,
    recoil: { y: 1.8, scaleX: 1.003, scaleY: 0.996, holdMs: 0, recoverSec: 0.14 },
  },
  reelStop: {
    id: 'reelStop',
    haptic: { kind: 'impact', style: ImpactStyle.Light },
    webPattern: [10],
    hitstopMs: 0,
    cooldownMs: 28,
    priority: 2,
    recoil: { y: 1.4, scaleX: 1.002, scaleY: 0.998, holdMs: 0, recoverSec: 0.11 },
  },
  suspenseTick: {
    id: 'suspenseTick',
    haptic: { kind: 'selection' },
    webPattern: [12],
    hitstopMs: 0,
    cooldownMs: 70,
    priority: 2,
    recoil: { y: 0.9, scaleX: 1.001, scaleY: 0.999, holdMs: 0, recoverSec: 0.08 },
  },
  anticipationRiser: {
    id: 'anticipationRiser',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Light },
        { delayMs: 140, kind: 'impact', style: ImpactStyle.Medium },
      ],
    },
    webPattern: [16, 40, 26],
    hitstopMs: 0,
    cooldownMs: 700,
    priority: 3,
    recoil: { y: -1.5, scaleX: 1.004, scaleY: 1.004, holdMs: 0, recoverSec: 0.22 },
  },
  slamStop: {
    id: 'slamStop',
    haptic: { kind: 'impact', style: ImpactStyle.Medium },
    webPattern: [22, 26],
    hitstopMs: 0,
    cooldownMs: 90,
    priority: 4,
    recoil: { y: 4.5, scaleX: 1.007, scaleY: 0.992, holdMs: 18, recoverSec: 0.18 },
  },
  specialTileSlam: {
    id: 'specialTileSlam',
    haptic: { kind: 'impact', style: ImpactStyle.Heavy },
    webPattern: [30, 22, 42],
    hitstopMs: 48,
    cooldownMs: 65,
    priority: 6,
    recoil: {
      y: 5.5,
      scaleX: 1.011,
      scaleY: 0.989,
      holdMs: 48,
      recoverSec: 0.22,
      scalePunch: 1.018,
      flashColor: '#00f0ff',
      flashAlpha: 0.16,
    },
  },
  scatter3Slam: {
    id: 'scatter3Slam',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 75, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 165, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [45, 28, 60, 28, 82],
    hitstopMs: 64,
    cooldownMs: 160,
    priority: 9,
    recoil: {
      y: 8.0,
      scaleX: 1.018,
      scaleY: 0.983,
      rotation: 0.32,
      holdMs: 64,
      recoverSec: 0.30,
      scalePunch: 1.028,
      flashColor: '#ffd700',
      flashAlpha: 0.26,
    },
  },
  expandingWildLock: {
    id: 'expandingWildLock',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 95, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [36, 26, 54],
    hitstopMs: 56,
    cooldownMs: 120,
    priority: 8,
    recoil: {
      y: 6.2,
      scaleX: 0.991,
      scaleY: 1.017,
      holdMs: 56,
      recoverSec: 0.26,
      scalePunch: 1.024,
      flashColor: '#fde047',
      flashAlpha: 0.22,
    },
  },
  guardianStrike: {
    id: 'guardianStrike',
    haptic: { kind: 'impact', style: ImpactStyle.Medium },
    webPattern: [22],
    hitstopMs: 46,
    cooldownMs: 75,
    priority: 5,
    recoil: {
      x: 4.2,
      y: -1.8,
      scaleX: 1.008,
      scaleY: 0.995,
      rotation: 0.22,
      holdMs: 46,
      recoverSec: 0.20,
      scalePunch: 1.014,
      flashColor: '#38bdf8',
      flashAlpha: 0.14,
    },
  },
  guardianLand: {
    id: 'guardianLand',
    haptic: { kind: 'impact', style: ImpactStyle.Heavy },
    webPattern: [28],
    hitstopMs: 50,
    cooldownMs: 75,
    priority: 6,
    recoil: {
      y: 5.2,
      scaleX: 1.011,
      scaleY: 0.989,
      holdMs: 50,
      recoverSec: 0.22,
      scalePunch: 1.016,
      flashColor: '#fbbf24',
      flashAlpha: 0.14,
    },
  },
  stoneBreakout: {
    id: 'stoneBreakout',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 60, kind: 'impact', style: ImpactStyle.Light },
        { delayMs: 220, kind: 'impact', style: ImpactStyle.Medium },
        { delayMs: 420, kind: 'impact', style: ImpactStyle.Medium },
        { delayMs: 580, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 760, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 860, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [18, 120, 26, 140, 34, 140, 48, 120, 88, 40, 52],
    hitstopMs: 60,
    cooldownMs: 500,
    priority: 9,
    recoil: {
      y: 7.2,
      scaleX: 1.016,
      scaleY: 0.986,
      rotation: 0.28,
      holdMs: 60,
      recoverSec: 0.32,
      scalePunch: 1.024,
      flashColor: '#00f0ff',
      flashAlpha: 0.24,
    },
  },
  bigWinLineLock: {
    id: 'bigWinLineLock',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 105, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [46, 32, 74],
    hitstopMs: 56,
    cooldownMs: 140,
    priority: 8,
    recoil: {
      y: 5.5,
      scaleX: 1.015,
      scaleY: 1.015,
      holdMs: 56,
      recoverSec: 0.28,
      scalePunch: 1.024,
      flashColor: '#ffd700',
      flashAlpha: 0.22,
    },
  },
  megaWinLineLock: {
    id: 'megaWinLineLock',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 90, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 185, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [58, 34, 88, 36, 118],
    hitstopMs: 62,
    cooldownMs: 160,
    priority: 9,
    recoil: {
      y: 7.5,
      scaleX: 1.02,
      scaleY: 1.02,
      rotation: 0.35,
      holdMs: 62,
      recoverSec: 0.32,
      scalePunch: 1.03,
      flashColor: '#ffd700',
      flashAlpha: 0.28,
    },
  },
  ultraWinLineLock: {
    id: 'ultraWinLineLock',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 85, kind: 'impact', style: ImpactStyle.Medium },
        { delayMs: 165, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 260, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [68, 38, 96, 38, 138],
    hitstopMs: 65,
    cooldownMs: 180,
    priority: 10,
    recoil: {
      y: 8.5,
      scaleX: 1.024,
      scaleY: 1.024,
      rotation: 0.42,
      holdMs: 65,
      recoverSec: 0.36,
      scalePunch: 1.034,
      flashColor: '#fef08a',
      flashAlpha: 0.32,
    },
  },
  winSuccess: {
    id: 'winSuccess',
    haptic: { kind: 'notification', type: NotificationType.Success },
    webPattern: [24, 28],
    hitstopMs: 0,
    cooldownMs: 120,
    priority: 4,
    recoil: { y: -2.2, scaleX: 1.008, scaleY: 1.008, holdMs: 0, recoverSec: 0.2 },
  },
  bonusTrigger: {
    id: 'bonusTrigger',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 110, kind: 'notification', type: NotificationType.Success },
      ],
    },
    webPattern: [42, 28, 72],
    hitstopMs: 58,
    cooldownMs: 250,
    priority: 9,
    recoil: {
      y: 6.5,
      scaleX: 1.016,
      scaleY: 1.016,
      holdMs: 58,
      recoverSec: 0.28,
      scalePunch: 1.024,
      flashColor: '#ffd700',
      flashAlpha: 0.24,
    },
  },
  flowStreak: {
    id: 'flowStreak',
    haptic: { kind: 'notification', type: NotificationType.Success },
    webPattern: [14, 24],
    hitstopMs: 0,
    cooldownMs: 500,
    priority: 3,
    recoil: { y: -1.6, scaleX: 1.005, scaleY: 1.005, holdMs: 0, recoverSec: 0.16 },
  },
  coinTick: {
    id: 'coinTick',
    haptic: { kind: 'selection' },
    webPattern: [6],
    hitstopMs: 0,
    cooldownMs: 85,
    priority: 1,
    recoil: null,
  },
  thunderStrike: {
    id: 'thunderStrike',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
        { delayMs: 85, kind: 'impact', style: ImpactStyle.Medium },
      ],
    },
    webPattern: [30, 24, 52],
    hitstopMs: 46,
    cooldownMs: 180,
    priority: 6,
    recoil: {
      x: 3.5,
      y: 4.0,
      scaleX: 1.009,
      scaleY: 0.992,
      holdMs: 46,
      recoverSec: 0.22,
      scalePunch: 1.016,
      flashColor: '#00f0ff',
      flashAlpha: 0.18,
    },
  },
  solarFireball: {
    id: 'solarFireball',
    haptic: {
      kind: 'sequence',
      steps: [
        { delayMs: 0, kind: 'impact', style: ImpactStyle.Medium },
        { delayMs: 80, kind: 'impact', style: ImpactStyle.Heavy },
      ],
    },
    webPattern: [24, 20, 44],
    hitstopMs: 46,
    cooldownMs: 180,
    priority: 6,
    recoil: {
      x: -3.5,
      y: 3.8,
      scaleX: 1.009,
      scaleY: 0.992,
      holdMs: 46,
      recoverSec: 0.22,
      scalePunch: 1.016,
      flashColor: '#f59e0b',
      flashAlpha: 0.18,
    },
  },
});

export const TACTILE_PRESET_IDS = Object.freeze(Object.keys(TACTILE_PRESETS));

// Heavy martial moves get ImpactStyle.Heavy + deeper landing weight
const HEAVY_GUARDIAN_MOVES = new Set([
  'roundhouseKick',
  'tornadoKick',
  'flashUppercut',
  'aerialDoubleFlip',
]);

function getNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function isCapacitorNativeHapticsAvailable() {
  try {
    return Boolean(
      Capacitor &&
        typeof Capacitor.isNativePlatform === 'function' &&
        Capacitor.isNativePlatform() &&
        typeof Capacitor.isPluginAvailable === 'function' &&
        Capacitor.isPluginAvailable('Haptics')
    );
  } catch {
    return false;
  }
}

function canUseWebVibrate() {
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    if (typeof navigator.vibrate !== 'function') return false;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
    return true;
  } catch {
    return false;
  }
}

function clampHitstopMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(HITSTOP_BOUNDS.minMs, Math.min(HITSTOP_BOUNDS.maxMs, Math.round(n)));
}

const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;
function sanitizeCanvasColor(color, fallback = '#ffd700') {
  if (typeof color === 'string' && SAFE_COLOR_RE.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function getTierRecoilScale() {
  const tier = smoothPerformance?.getTier?.() || 'high';
  if (tier === 'lite') return 0.55;
  if (tier === 'balanced') return 0.85;
  return 1.0;
}

class TactileImpactManager {
  constructor() {
    this.enabled = true;
    this.hapticsEnabled = true;
    this.hitstopEnabled = true;
    this.pseudoHapticsEnabled = true;
    this.muted = false;

    // Optional mock/custom adapter for deterministic tests or custom bridges
    this._hapticsAdapter = null;
    this._forceNativeMode = null;

    // Cooldown & active scheduled sequence timers
    this._cooldowns = Object.create(null);
    this._sequenceTimers = new Set();

    // Hitstop state (zero-GC fields sampled every frame by PhaserReelEngine)
    this._hitstopStartMs = 0;
    this._hitstopUntilMs = 0;
    this._hitstopDurationMs = 0;
    this._hitstopPriority = 0;
    this._lastHitstopAtMs = -9999;
    this._hitstopMeta = {
      reason: '',
      focalX: 0.5,
      focalY: 0.5,
      scalePunch: 1,
      flashColor: '#ffd700',
      flashAlpha: 0,
    };
    this._hitstopListeners = new Set();
    this._timelineFreezeTimers = new WeakMap();

    // Registered DOM elements for GPU-composited Desktop/Electron pseudo-haptic recoil
    this._targets = new Map(); // role -> HTMLElement
    this._activeRecoilTweens = new WeakMap();

    // Telemetry / diagnostics (bounded ring buffer, zero memory leak)
    this._stats = {
      nativePulses: 0,
      webFallbackPulses: 0,
      hitstopsFired: 0,
      pseudoRecoilsFired: 0,
      throttledCount: 0,
    };
    this._recentEvents = [];

    if (typeof window !== 'undefined') {
      this._hydratePreference();
    }
  }

  _hydratePreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'false' || saved === '0') {
        this.hapticsEnabled = false;
      } else if (saved === 'true' || saved === '1') {
        this.hapticsEnabled = true;
      }
    } catch {
      // Safe when storage is blocked
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.cancelPendingSequences();
    }
  }

  isEnabled() {
    return this.enabled;
  }

  setHapticsEnabled(enabled) {
    this.hapticsEnabled = Boolean(enabled);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, this.hapticsEnabled ? 'true' : 'false');
      }
    } catch {}
    if (!this.hapticsEnabled) {
      this.cancelPendingSequences();
    }
  }

  isHapticsEnabled() {
    return this.enabled && this.hapticsEnabled;
  }

  setHitstopEnabled(enabled) {
    this.hitstopEnabled = Boolean(enabled);
  }

  setPseudoHapticsEnabled(enabled) {
    this.pseudoHapticsEnabled = Boolean(enabled);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  /**
   * Injects a custom Haptics adapter (useful in Node unit tests or custom native bridges).
   * Pass `null` to restore the default @capacitor/haptics bridge.
   */
  setHapticsAdapter(adapter, forceNative = null) {
    this._hapticsAdapter = adapter || null;
    this._forceNativeMode = typeof forceNative === 'boolean' ? forceNative : null;
  }

  getPlatformInfo() {
    const isNative =
      this._forceNativeMode !== null
        ? this._forceNativeMode
        : isCapacitorNativeHapticsAvailable();
    const hasWebVibrate = canUseWebVibrate();
    let platform = 'web';
    try {
      platform = Capacitor?.getPlatform?.() || 'web';
    } catch {}

    const mode = isNative
      ? 'capacitor-native'
      : hasWebVibrate
      ? 'web-vibrate'
      : 'desktop-pseudo';

    return {
      platform,
      mode,
      isNativeHaptics: isNative,
      hasWebVibrate,
      reducedMotion: prefersReducedMotion(),
      tier: smoothPerformance?.getTier?.() || 'high',
    };
  }

  _canFireChannel(channelKey, cooldownMs = 50, priority = 1) {
    if (cooldownMs <= 0) return true;
    const now = getNowMs();
    const prev = this._cooldowns[channelKey];
    if (prev && now - prev.at < cooldownMs && priority <= prev.priority) {
      this._stats.throttledCount += 1;
      return false;
    }
    const keys = Object.keys(this._cooldowns);
    if (keys.length > 64) {
      this._cooldowns = Object.create(null);
    }
    this._cooldowns[channelKey] = { at: now, priority };
    return true;
  }

  _recordEvent(kind, detail) {
    this._recentEvents.push({ kind, detail, at: Math.round(getNowMs()) });
    if (this._recentEvents.length > 16) {
      this._recentEvents.shift();
    }
  }

  cancelPendingSequences() {
    this._sequenceTimers.forEach((id) => clearTimeout(id));
    this._sequenceTimers.clear();
  }

  // ==========================================================================
  // 1. NATIVE CAPACITOR HAPTICS + WEB VIBRATE FALLBACK DISPATCHER
  // ==========================================================================

  _getNativeBridge() {
    if (this._hapticsAdapter) return this._hapticsAdapter;
    return Haptics;
  }

  _isNativeActive() {
    if (this._forceNativeMode !== null) return this._forceNativeMode;
    return isCapacitorNativeHapticsAvailable();
  }

  _dispatchSingleNativePulse(step) {
    if (!this.isHapticsEnabled() || this.muted) return false;
    const bridge = this._getNativeBridge();
    if (!bridge) return false;

    try {
      if (step.kind === 'selection') {
        if (typeof bridge.selectionChanged === 'function') {
          Promise.resolve(bridge.selectionChanged()).catch(() => {});
        } else if (typeof bridge.impact === 'function') {
          Promise.resolve(bridge.impact({ style: ImpactStyle.Light })).catch(() => {});
        }
      } else if (step.kind === 'notification') {
        const type = step.type || NotificationType.Success;
        if (typeof bridge.notification === 'function') {
          Promise.resolve(bridge.notification({ type })).catch(() => {});
        }
      } else if (step.kind === 'vibrate') {
        if (typeof bridge.vibrate === 'function') {
          Promise.resolve(bridge.vibrate({ duration: Math.max(10, Math.min(300, step.duration || 40)) })).catch(
            () => {}
          );
        }
      } else {
        const style = step.style || ImpactStyle.Medium;
        if (typeof bridge.impact === 'function') {
          Promise.resolve(bridge.impact({ style })).catch(() => {});
        }
      }
      this._stats.nativePulses += 1;
      return true;
    } catch {
      return false;
    }
  }

  _dispatchWebFallback(pattern) {
    if (!this.isHapticsEnabled() || this.muted) return false;
    if (!canUseWebVibrate()) return false;
    try {
      navigator.vibrate(pattern);
      this._stats.webFallbackPulses += 1;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Dispatches a calibrated haptic descriptor via Capacitor native Taptic/Android
   * Haptics when available, falling back cleanly to `navigator.vibrate` on web.
   */
  fireHaptic(hapticSpec, webPattern = [14], opts = {}) {
    if (!this.isHapticsEnabled() || this.muted) return false;

    const channel = opts.channel || hapticSpec?.kind || 'generic';
    const cooldownMs = opts.cooldownMs ?? 0;
    const priority = opts.priority ?? 1;
    if (cooldownMs > 0 && !this._canFireChannel(`h:${channel}`, cooldownMs, priority)) {
      return false;
    }

    if (this._isNativeActive()) {
      if (hapticSpec?.kind === 'sequence' && Array.isArray(hapticSpec.steps)) {
        if (opts.replaceSequence !== false && priority >= 6) {
          this.cancelPendingSequences();
        }
        let firedImmediate = false;
        hapticSpec.steps.forEach((step) => {
          const delay = Math.max(0, Number(step.delayMs) || 0);
          if (delay === 0) {
            firedImmediate = this._dispatchSingleNativePulse(step) || firedImmediate;
          } else if (typeof setTimeout === 'function') {
            const tid = setTimeout(() => {
              this._sequenceTimers.delete(tid);
              this._dispatchSingleNativePulse(step);
            }, delay);
            this._sequenceTimers.add(tid);
          }
        });
        return firedImmediate || hapticSpec.steps.length > 0;
      }
      return this._dispatchSingleNativePulse(hapticSpec || { kind: 'impact', style: ImpactStyle.Light });
    }

    if (webPattern && (Array.isArray(webPattern) ? webPattern.length > 0 : webPattern > 0)) {
      return this._dispatchWebFallback(webPattern);
    }
    return false;
  }

  /**
   * Drop-in native-upgraded replacement for raw `navigator.vibrate(pattern)` calls.
   * Maps vibration duration patterns into calibrated iOS Taptic / Android ImpactStyle
   * and NotificationType pulses on native builds, and falls back to `navigator.vibrate` on web.
   */
  triggerPattern(pattern = [24]) {
    if (!this.isHapticsEnabled() || this.muted) return false;
    const raw = Array.isArray(pattern) ? pattern : [Number(pattern) || 16];
    const arr = raw
      .slice(0, 16)
      .map((v) => Math.max(0, Math.min(250, Math.round(Number(v) || 0))));
    const pulseDurations = arr.filter((_, idx) => idx % 2 === 0);
    const maxPulse = pulseDurations.reduce((m, v) => Math.max(m, Number(v) || 0), 0);
    const numPulses = pulseDurations.length;

    let hapticSpec;
    if (numPulses >= 3 && maxPulse >= 70) {
      hapticSpec = {
        kind: 'sequence',
        steps: [
          { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
          { delayMs: 95, kind: 'notification', type: NotificationType.Success },
        ],
      };
    } else if (numPulses >= 2 && maxPulse >= 45) {
      hapticSpec = { kind: 'notification', type: NotificationType.Success };
    } else if (maxPulse >= 36) {
      hapticSpec = { kind: 'impact', style: ImpactStyle.Heavy };
    } else if (maxPulse >= 18) {
      hapticSpec = { kind: 'impact', style: ImpactStyle.Medium };
    } else if (maxPulse >= 10) {
      hapticSpec = { kind: 'impact', style: ImpactStyle.Light };
    } else {
      hapticSpec = { kind: 'selection' };
    }

    return this.fireHaptic(hapticSpec, arr, { channel: 'pattern', cooldownMs: 24, priority: 2 });
  }

  // ==========================================================================
  // 2. MICRO-HITSTOP FREEZE-FRAME ENGINE (45–65ms IMPACT PAUSE)
  // ==========================================================================

  /**
   * Triggers a calibrated 45–65ms impact freeze-frame (hitstop).
   * - `PhaserReelEngine` queries `isHitstopActive(now)` / `sampleHitstop(now, out)` in its
   *   render loop to hold physics for 3–4 frames while rendering crisp focal scale-punch.
   * - If `meta.timeline` (a GSAP Timeline) is supplied, that timeline also pauses cleanly
   *   via `timeScale(0)` for the exact hitstop window and resumes smoothly.
   */
  triggerHitstop(durationMs = HITSTOP_BOUNDS.defaultMs, meta = {}) {
    if (!this.enabled || !this.hitstopEnabled || prefersReducedMotion()) return false;
    if (meta.isTurbo) return false;

    const clamped = clampHitstopMs(durationMs);
    if (clamped <= 0) return false;

    const now = getNowMs();
    const priority = Number(meta.priority) || 5;

    // Prevent back-to-back hitstop chaining that could feel like FPS stutter
    if (now - this._lastHitstopAtMs < HITSTOP_BOUNDS.minCooldownMs && priority <= this._hitstopPriority) {
      this._stats.throttledCount += 1;
      return false;
    }

    this._hitstopStartMs = now;
    this._hitstopDurationMs = clamped;
    this._hitstopUntilMs = now + clamped;
    this._hitstopPriority = priority;
    this._lastHitstopAtMs = now;

    this._hitstopMeta.reason = meta.reason || 'impact';
    this._hitstopMeta.focalX = Number.isFinite(meta.focalX) ? meta.focalX : 0.5;
    this._hitstopMeta.focalY = Number.isFinite(meta.focalY) ? meta.focalY : 0.5;
    this._hitstopMeta.scalePunch = Number.isFinite(meta.scalePunch) ? meta.scalePunch : 1.018;
    this._hitstopMeta.flashColor = sanitizeCanvasColor(meta.flashColor, '#ffd700');
    this._hitstopMeta.flashAlpha = Number.isFinite(meta.flashAlpha) ? meta.flashAlpha : 0.16;

    this._stats.hitstopsFired += 1;
    this._recordEvent('hitstop', { durationMs: clamped, reason: this._hitstopMeta.reason });

    // Optional synchronized freeze on a specific GSAP timeline (e.g. Guardian martial strike)
    if (meta.timeline && typeof meta.timeline.timeScale === 'function') {
      this.freezeTimelineBriefly(meta.timeline, clamped);
    }

    if (this._hitstopListeners.size > 0) {
      const payload = {
        durationMs: clamped,
        startedAt: now,
        untilMs: this._hitstopUntilMs,
        ...this._hitstopMeta,
      };
      this._hitstopListeners.forEach((fn) => {
        try {
          fn(payload);
        } catch {}
      });
    }

    return true;
  }

  /**
   * Pauses a GSAP timeline for `durationMs` (typically 45–60ms) at peak impact and
   * automatically restores its prior `timeScale` cleanly without leaving frozen rigs.
   */
  freezeTimelineBriefly(timeline, durationMs = 48) {
    if (!timeline || typeof timeline.timeScale !== 'function') return false;
    if (!this.enabled || !this.hitstopEnabled || prefersReducedMotion()) return false;
    const clamped = clampHitstopMs(durationMs);
    if (clamped <= 0) return false;

    const prevTimer = this._timelineFreezeTimers.get(timeline);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this._timelineFreezeTimers.delete(timeline);
    }

    const prevScale = typeof timeline.timeScale === 'function' ? timeline.timeScale() || 1 : 1;
    const restoreScale = prevScale > 0.05 ? prevScale : 1;
    try {
      timeline.timeScale(0);
    } catch {
      return false;
    }

    if (typeof setTimeout === 'function') {
      const tid = setTimeout(() => {
        this._timelineFreezeTimers.delete(timeline);
        try {
          if (typeof timeline.isActive === 'function' ? timeline.isActive() || !timeline.paused() : true) {
            timeline.timeScale(restoreScale);
          }
        } catch {}
      }, clamped);
      this._timelineFreezeTimers.set(timeline, tid);
    }
    return true;
  }

  isHitstopActive(now = getNowMs()) {
    return this._hitstopUntilMs > 0 && now < this._hitstopUntilMs;
  }

  getHitstopRemainingMs(now = getNowMs()) {
    if (this._hitstopUntilMs <= 0 || now >= this._hitstopUntilMs) return 0;
    return this._hitstopUntilMs - now;
  }

  /**
   * Zero-allocation per-frame sampler for the 60/120Hz reel canvas loop.
   * Populates `out` with `{ active, progress, scalePunch, flashAlpha, flashColor, focalX, focalY }`.
   */
  sampleHitstop(now = getNowMs(), out = {}) {
    if (this._hitstopUntilMs > 0 && now < this._hitstopUntilMs && this._hitstopDurationMs > 0) {
      const progress = Math.max(0, Math.min(1, (now - this._hitstopStartMs) / this._hitstopDurationMs));
      // Smooth hold at peak impact punch, gently tapering at release
      const envelope = Math.sin(progress * Math.PI * 0.85 + 0.25);
      out.active = true;
      out.progress = progress;
      out.scalePunch = 1 + (this._hitstopMeta.scalePunch - 1) * envelope;
      out.flashAlpha = this._hitstopMeta.flashAlpha * (1 - progress * 0.65);
      out.flashColor = this._hitstopMeta.flashColor;
      out.focalX = this._hitstopMeta.focalX;
      out.focalY = this._hitstopMeta.focalY;
      return out;
    }
    out.active = false;
    out.progress = 1;
    out.scalePunch = 1;
    out.flashAlpha = 0;
    return out;
  }

  onHitstop(listener) {
    if (typeof listener !== 'function') return () => {};
    this._hitstopListeners.add(listener);
    return () => {
      this._hitstopListeners.delete(listener);
    };
  }

  clearHitstop() {
    this._hitstopUntilMs = 0;
    this._hitstopDurationMs = 0;
    this._hitstopPriority = 0;
  }

  // ==========================================================================
  // 3. DESKTOP / ELECTRON PSEUDO-HAPTICS VISUAL RECOIL ENGINE
  // ==========================================================================

  /**
   * Registers a DOM element (e.g. reel viewport or cabinet stage wrapper) to receive
   * GPU-composited pseudo-haptic recoil impulses. Returns an unregister cleanup function.
   */
  registerPseudoHapticTarget(el, role = 'viewport') {
    if (!el) return () => {};
    this._targets.set(role, el);
    return () => {
      if (this._targets.get(role) === el) {
        this._targets.delete(role);
      }
    };
  }

  /**
   * Fires a short, physically damped GPU-composited recoil impulse on a registered
   * (or explicit) DOM element so Desktop & Electron players feel crisp tactile weight
   * synchronized with sound and micro-hitstop freeze-frames.
   */
  triggerPseudoHaptic(recoil, opts = {}) {
    if (!this.enabled || !this.pseudoHapticsEnabled || !recoil || prefersReducedMotion()) {
      return false;
    }

    const role = opts.role || 'viewport';
    const target = opts.target || this._targets.get(role) || this._targets.get('cabinet');
    if (!target) return false;

    const amp = getTierRecoilScale() * Math.max(0.35, Math.min(1.5, Number(opts.intensity) || 1));
    const dir = Number(opts.direction) || 1; // +1 for left guardian kicking right, -1 for right kicking left
    const x = (Number(recoil.x) || 0) * dir * amp;
    const y = (Number(recoil.y) || 0) * amp;
    const rot = (Number(recoil.rotation) || 0) * dir * amp;
    const sx = 1 + ((Number(recoil.scaleX) || 1) - 1) * amp;
    const sy = 1 + ((Number(recoil.scaleY) || 1) - 1) * amp;
    const holdSec = opts.isTurbo ? 0 : Math.max(0, (Number(recoil.holdMs) || 0) / 1000);
    const recoverSec = Math.max(0.08, (Number(recoil.recoverSec) || 0.18) * (opts.isTurbo ? 0.65 : 1));

    const prevTween = this._activeRecoilTweens.get(target);
    if (prevTween) {
      prevTween.kill();
    }

    try {
      const tl = gsap.timeline({
        defaults: { force3D: true },
        onComplete: () => {
          if (this._activeRecoilTweens.get(target) === tl) {
            this._activeRecoilTweens.delete(target);
          }
          try {
            gsap.set(target, {
              x: 0,
              y: 0,
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              clearProps: 'transform',
            });
          } catch {}
        },
      });

      // 1. Snappy impact compression (1–2 frames into peak load)
      tl.to(target, {
        x,
        y,
        rotation: rot,
        scaleX: sx,
        scaleY: sy,
        duration: 0.028,
        ease: 'power3.out',
      });

      // 2. Micro-hitstop compression hold (lets visual cortex register impact mass!)
      if (holdSec > 0.005) {
        tl.to(target, {
          x: x * 0.94,
          y: y * 0.94,
          duration: holdSec,
          ease: 'none',
        });
      }

      // 3. Crisp damped elastic recovery back to resting zero
      tl.to(target, {
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        duration: recoverSec,
        ease: recoverSec >= 0.2 ? 'elastic.out(1, 0.55)' : 'power2.out',
      });

      this._activeRecoilTweens.set(target, tl);
      this._stats.pseudoRecoilsFired += 1;
      return true;
    } catch {
      return false;
    }
  }

  // ==========================================================================
  // 4. HIGH-LEVEL SEMANTIC GAMEPLAY IMPACT TRIGGERS
  // ==========================================================================

  /**
   * Generic preset dispatcher tying native haptics + micro-hitstop + pseudo-haptics together.
   */
  triggerPreset(presetId, opts = {}) {
    if (!this.enabled) return false;
    if (typeof presetId !== 'string' || !Object.prototype.hasOwnProperty.call(TACTILE_PRESETS, presetId)) {
      return false;
    }
    const preset = TACTILE_PRESETS[presetId];

    const channel = opts.channel || preset.id;
    const cooldownMs = opts.cooldownMs ?? preset.cooldownMs;
    const priority = opts.priority ?? preset.priority;
    if (!this._canFireChannel(channel, cooldownMs, priority)) {
      return false;
    }

    const hapticFired = this.fireHaptic(opts.haptic || preset.haptic, opts.webPattern || preset.webPattern, {
      channel,
      cooldownMs: 0,
      priority,
    });

    const hitstopMs = opts.hitstopMs ?? preset.hitstopMs ?? 0;
    const hitstopFired =
      hitstopMs > 0
        ? this.triggerHitstop(hitstopMs, {
            reason: preset.id,
            priority,
            isTurbo: Boolean(opts.isTurbo),
            focalX: opts.focalX ?? 0.5,
            focalY: opts.focalY ?? 0.5,
            scalePunch: preset.recoil?.scalePunch ?? 1.018,
            flashColor: opts.flashColor || preset.recoil?.flashColor || '#ffd700',
            flashAlpha: opts.flashAlpha ?? preset.recoil?.flashAlpha ?? 0.16,
            timeline: opts.timeline,
          })
        : false;

    const recoilCfg = opts.recoil !== undefined ? opts.recoil : preset.recoil;
    const recoilFired = recoilCfg
      ? this.triggerPseudoHaptic(recoilCfg, {
          role: opts.role || 'viewport',
          target: opts.target,
          direction: opts.direction ?? 1,
          intensity: opts.intensity ?? 1,
          isTurbo: Boolean(opts.isTurbo),
        })
      : false;

    this._recordEvent(preset.id, { hapticFired, hitstopFired, recoilFired });
    return hapticFired || hitstopFired || recoilFired;
  }

  /**
   * 1. REEL-STOP CADENCE: subtle ascending light ticks across columns 0..4,
   *    stepping cleanly up to Medium on column 4 or when a special symbol locks.
   */
  onReelStop(colIndex = 0, hasSpecial = false, opts = {}) {
    const safeCol = Math.max(0, Math.min(4, Number(colIndex) || 0));
    const isFinalCol = safeCol === 4;

    const haptic = hasSpecial
      ? { kind: 'impact', style: ImpactStyle.Medium }
      : safeCol === 0
      ? { kind: 'selection' }
      : isFinalCol
      ? { kind: 'impact', style: ImpactStyle.Medium }
      : { kind: 'impact', style: ImpactStyle.Light };

    const webPattern = hasSpecial ? [16, 22] : [8 + safeCol * 3];
    // Ascending tactile weight from col 0 (0.85px) -> col 4 (1.9px)
    const recoilY = hasSpecial ? 2.4 : 0.85 + safeCol * 0.26;

    return this.triggerPreset('reelStop', {
      ...opts,
      channel: opts.channel || `reelStop:${safeCol}`,
      haptic,
      webPattern,
      cooldownMs: opts.cooldownMs ?? 35,
      recoil: {
        y: recoilY,
        scaleX: 1 + (hasSpecial ? 0.004 : 0.0015 + safeCol * 0.0004),
        scaleY: 1 - (hasSpecial ? 0.003 : 0.0012 + safeCol * 0.0003),
        holdMs: 0,
        recoverSec: 0.10 + safeCol * 0.01,
      },
    });
  }

  /**
   * 2. SPECIAL TILE SLAMS & 3-SCATTER DETONATIONS:
   *    Escalates from Heavy impact + 48ms hitstop (1st/2nd scatter/relic) to a
   *    full 3-scatter double-heavy + Success pulse + 64ms micro-hitstop freeze-frame.
   */
  onSpecialTileSlam(colIndex = 0, hitOrder = 1, opts = {}) {
    const safeCol = Math.max(0, Math.min(4, Number(colIndex) || 0));
    const safeOrder = Math.max(1, Math.min(4, Number(hitOrder) || 1));
    const focalX = (safeCol + 0.5) / 5;
    const focalY = Number.isFinite(opts.row) ? (opts.row + 0.5) / 3 : 0.5;

    if (safeOrder >= 3) {
      return this.triggerPreset('scatter3Slam', {
        ...opts,
        focalX,
        focalY,
        intensity: opts.intensity ?? 1.15,
      });
    }

    const hitstopMs = safeOrder === 2 ? 54 : 46;
    const haptic =
      safeOrder === 2
        ? {
            kind: 'sequence',
            steps: [
              { delayMs: 0, kind: 'impact', style: ImpactStyle.Heavy },
              { delayMs: 85, kind: 'impact', style: ImpactStyle.Medium },
            ],
          }
        : { kind: 'impact', style: ImpactStyle.Heavy };

    return this.triggerPreset('specialTileSlam', {
      ...opts,
      haptic,
      webPattern: safeOrder === 2 ? [34, 24, 46] : [28, 20, 36],
      hitstopMs,
      focalX,
      focalY,
      flashColor: safeOrder === 2 ? '#fbbf24' : '#00f0ff',
      intensity: safeOrder === 2 ? 1.12 : 0.95,
    });
  }

  /**
   * 3. 1×3 EXPANDING GUARDIAN WILD LOCK:
   *    Heavy native Taptic/Android pulse + NotificationType.Success follow-through,
   *    56ms micro-hitstop lock, and vertical pseudo-haptic pillar slam.
   */
  onExpandingWildLock(colIndex = 2, opts = {}) {
    const safeCol = Math.max(0, Math.min(4, Number(colIndex) || 0));
    return this.triggerPreset('expandingWildLock', {
      ...opts,
      focalX: (safeCol + 0.5) / 5,
      focalY: 0.5,
      flashColor: safeCol >= 3 ? '#fbbf24' : '#00f0ff',
    });
  }

  /**
   * 4. ANUBIS & BASTET ACROBATICS (wired directly into guardianAcrobaticsPlugin.js):
   *    - phase === 'impact': peak aerial strike / roundhouse whip / tornado snap
   *    - phase === 'land'  : hero pedestal stomp landing
   *    Ambient idle tricks stay lightweight (no intrusive hitstop or phone buzz during idle),
   *    while active hero / win / scatter / climax combos fire full calibrated haptics +
   *    45–56ms hitstop + directional pseudo-haptic recoil.
   */
  onGuardianAcrobaticEvent(phase = 'land', move = null, opts = {}) {
    if (!this.enabled) return false;
    const moveId = typeof move === 'string' ? move : move?.id || 'kickFlip';
    const side = opts.side === 'right' ? 'right' : 'left';
    const dir = side === 'left' ? 1 : -1;
    const isHeavyMove = HEAVY_GUARDIAN_MOVES.has(moveId);
    const isAmbient = Boolean(opts.isAmbient);
    const allowHitstop = opts.hitstop !== undefined ? Boolean(opts.hitstop) : !isAmbient;

    // Ambient idle acrobatics should never spam vibration motors or freeze reels
    if (isAmbient) {
      return false;
    }

    const intensity = Math.max(0.6, Math.min(1.35, Number(opts.intensity) || 1));

    if (phase === 'impact') {
      const haptic = isHeavyMove
        ? { kind: 'impact', style: ImpactStyle.Heavy }
        : { kind: 'impact', style: ImpactStyle.Medium };
      return this.triggerPreset('guardianStrike', {
        ...opts,
        haptic,
        webPattern: isHeavyMove ? [26, 18] : [18],
        hitstopMs: allowHitstop ? (isHeavyMove ? 52 : 45) : 0,
        direction: dir,
        intensity: intensity * (isHeavyMove ? 1.08 : 0.9),
        flashColor: side === 'left' ? '#00f0ff' : '#f59e0b',
        focalX: side === 'left' ? 0.16 : 0.84,
        focalY: 0.45,
      });
    }

    // phase === 'land' (stomp / hero foot-plant)
    const isStompMove =
      moveId === 'kickFlip' ||
      moveId === 'backflip' ||
      moveId === 'tornadoKick' ||
      moveId === 'aerialDoubleFlip';
    const haptic =
      isStompMove || isHeavyMove
        ? { kind: 'impact', style: ImpactStyle.Heavy }
        : { kind: 'impact', style: ImpactStyle.Medium };

    return this.triggerPreset('guardianLand', {
      ...opts,
      haptic,
      webPattern: isStompMove ? [32] : [22],
      hitstopMs: allowHitstop && (isStompMove || isHeavyMove) ? (moveId === 'aerialDoubleFlip' ? 56 : 46) : 0,
      direction: dir,
      intensity: intensity * (isStompMove ? 1.05 : 0.85),
      flashColor: side === 'left' ? '#38bdf8' : '#fbbf24',
      focalX: side === 'left' ? 0.15 : 0.85,
      focalY: 0.78,
    });
  }

  /**
   * 5. WIN & BIG-WIN LINE LOCKS:
   *    Scales cleanly from gentle NotificationType.Success on micro/standard wins
   *    to heavy rhythmic pulse + 56–65ms micro-hitstop + scale punch on Big/Mega/Ultra wins.
   */
  onWinCelebration(tier = 'standard', opts = {}) {
    const normalized = String(tier || 'standard').toLowerCase();
    if (normalized === 'ultra' || normalized === 'colossal') {
      return this.triggerPreset('ultraWinLineLock', opts);
    }
    if (normalized === 'mega' || normalized === 'epic') {
      return this.triggerPreset('megaWinLineLock', opts);
    }
    if (normalized === 'big') {
      return this.triggerPreset('bigWinLineLock', opts);
    }
    if (normalized === 'nice' || normalized === 'super') {
      return this.triggerPreset('winSuccess', {
        ...opts,
        haptic: {
          kind: 'sequence',
          steps: [
            { delayMs: 0, kind: 'impact', style: ImpactStyle.Medium },
            { delayMs: 90, kind: 'notification', type: NotificationType.Success },
          ],
        },
        webPattern: [32, 26, 48],
      });
    }
    if (normalized === 'micro') {
      return this.triggerPreset('winSuccess', {
        ...opts,
        haptic: { kind: 'impact', style: ImpactStyle.Light },
        webPattern: [14],
        recoil: { y: -1.2, scaleX: 1.004, scaleY: 1.004, holdMs: 0, recoverSec: 0.14 },
      });
    }
    return this.triggerPreset('winSuccess', opts);
  }

  /**
   * 6. SLOW-MO SUSPENSE TICK (escalates progressively from Selection -> Light -> Medium)
   */
  onSuspenseTick(step = 1, colIndex = 4, opts = {}) {
    const safeStep = Math.max(1, Math.min(14, Number(step) || 1));
    const progress = (safeStep - 1) / 13;
    const haptic =
      progress >= 0.72
        ? { kind: 'impact', style: ImpactStyle.Medium }
        : progress >= 0.32
        ? { kind: 'impact', style: ImpactStyle.Light }
        : { kind: 'selection' };
    return this.triggerPreset('suspenseTick', {
      ...opts,
      haptic,
      webPattern: [Math.round(10 + progress * 22)],
      recoil: {
        y: 0.7 + progress * 1.4,
        scaleX: 1 + 0.001 + progress * 0.003,
        scaleY: 1 - (0.001 + progress * 0.002),
        holdMs: 0,
        recoverSec: 0.08,
      },
    });
  }

  onButtonClick(opts = {}) {
    return this.triggerPreset('uiTap', opts);
  }

  onSpinStart(opts = {}) {
    return this.triggerPreset('spinStart', opts);
  }

  onSlamStop(opts = {}) {
    return this.triggerPreset('slamStop', opts);
  }

  onAnticipationRiser(opts = {}) {
    return this.triggerPreset('anticipationRiser', opts);
  }

  onBonusTrigger(opts = {}) {
    return this.triggerPreset('bonusTrigger', opts);
  }

  onFlowStreak(opts = {}) {
    return this.triggerPreset('flowStreak', opts);
  }

  onCoinTick(opts = {}) {
    return this.triggerPreset('coinTick', opts);
  }

  onThunderStrike(opts = {}) {
    return this.triggerPreset('thunderStrike', opts);
  }

  onSolarFireball(opts = {}) {
    return this.triggerPreset('solarFireball', opts);
  }

  onStoneBreakout(guardian = 'anubis', opts = {}) {
    const isAnubis = guardian !== 'bastet';
    return this.triggerPreset('stoneBreakout', {
      ...opts,
      flashColor: isAnubis ? '#00f0ff' : '#fbbf24',
      focalX: isAnubis ? 0.15 : 0.85,
      focalY: 0.48,
    });
  }

  getStats() {
    return {
      ...this._stats,
      enabled: this.enabled,
      hapticsEnabled: this.hapticsEnabled,
      hitstopEnabled: this.hitstopEnabled,
      pseudoHapticsEnabled: this.pseudoHapticsEnabled,
      muted: this.muted,
      hitstopActive: this.isHitstopActive(),
      registeredTargets: Array.from(this._targets.keys()),
      platform: this.getPlatformInfo(),
      recentEvents: this._recentEvents.slice(-8),
    };
  }

  resetStats() {
    this._stats.nativePulses = 0;
    this._stats.webFallbackPulses = 0;
    this._stats.hitstopsFired = 0;
    this._stats.pseudoRecoilsFired = 0;
    this._stats.throttledCount = 0;
    this._recentEvents = [];
    this._cooldowns = Object.create(null);
    this._lastHitstopAtMs = -9999;
    this.clearHitstop();
    this.cancelPendingSequences();
  }
}

export const tactileImpact = new TactileImpactManager();
export default tactileImpact;
