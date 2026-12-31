// ============================================================================
// HAPTIC FEEDBACK ENGINE (`src/experience/HapticFeedbackEngine.js`)
// ============================================================================
// Context-sensitive tactile language scaled by user preference
// ('off' | 'subtle' | 'balanced' | 'strong') with per-cue cooldowns and
// strict honesty: partial returns (LDWs) never trigger celebratory vibrations.
// Native iOS / Android pulses route through @capacitor/haptics via tactileImpact.
// ============================================================================

import { playerPreferenceManager } from './PlayerPreferenceManager.js';
import { tactileImpact } from '../plugins/tactileImpactPlugin.js';

const INTENSITY_SCALE = Object.freeze({
  off: 0,
  subtle: 0.55,
  balanced: 1.0,
  strong: 1.35,
});

const HAPTIC_PATTERNS = Object.freeze({
  'ui:tap': [8],
  'spin:start': [14],
  'reel:stop': [10],
  'reel:special': [16, 24, 22],
  'spin:partial_return': [10], // Neutral single pulse — never celebratory for LDW
  'spin:net_win': [22, 34, 26],
  'spin:big_win': [34, 42, 48, 42, 68],
  'bonus:trigger': [28, 38, 28, 38, 56],
  'guardian:strike': [20, 28, 32],
  'goal:reached': [24, 34, 42],
});

class HapticFeedbackEngine {
  constructor() {
    this.lastCueMs = new Map();
  }

  trigger(cueId, cooldownMs = 45) {
    const prefs = playerPreferenceManager.getPrefs();
    const scale = INTENSITY_SCALE[prefs.hapticIntensity] ?? 1.0;
    if (scale <= 0) return false;

    const basePattern = HAPTIC_PATTERNS[cueId];
    if (!basePattern) return false;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.lastCueMs.get(cueId) || 0;
    if (now - last < cooldownMs) return false;
    this.lastCueMs.set(cueId, now);

    const scaled = basePattern.map((ms) => Math.max(5, Math.round(ms * scale)));

    try {
      if (tactileImpact?.triggerPattern) {
        return Boolean(tactileImpact.triggerPattern(scaled));
      }
    } catch {
      // Fall through to web vibrate
    }

    try {
      if (
        typeof window !== 'undefined' &&
        'navigator' in window &&
        typeof navigator.vibrate === 'function' &&
        (!navigator.userActivation || navigator.userActivation.hasBeenActive)
      ) {
        navigator.vibrate(scaled);
        return true;
      }
    } catch {
      // Unsupported on desktop / restricted webviews
    }
    return false;
  }
}

export const hapticFeedbackEngine = new HapticFeedbackEngine();
