// ============================================================================
// VISUAL FEEDBACK ENGINE (`src/experience/VisualFeedbackEngine.js`)
// ============================================================================
// Coordinates visual state attributes, colorblind-safe payline overrides,
// and proportional glow/impact cues without excessive flashing or misleading
// celebration on partial returns (LDWs).
// ============================================================================

import { playerPreferenceManager } from './PlayerPreferenceManager.js';

// Okabe-Ito-inspired high-contrast colorblind-safe palette for paylines
const CB_PAYLINE_COLORS = [
  '#E69F00', // Orange
  '#56B4E9', // Sky Blue
  '#009E73', // Bluish Green
  '#F0E442', // Yellow
  '#0072B2', // Deep Blue
  '#D55E00', // Vermilion
  '#CC79A7', // Reddish Purple
  '#FFFFFF', // Pure White
];

class VisualFeedbackEngine {
  constructor() {
    this.currentState = 'idle';
  }

  setState(state) {
    this.currentState = state || 'idle';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.expState = this.currentState;
    }
  }

  getPaylineColor(defaultColor, lineIndex = 0) {
    const prefs = playerPreferenceManager.getPrefs();
    if (prefs.colorPalette === 'colorblind_safe') {
      return CB_PAYLINE_COLORS[Math.abs(lineIndex) % CB_PAYLINE_COLORS.length];
    }
    return defaultColor;
  }

  shouldAllowHeavyParticles() {
    if (playerPreferenceManager.isReducedMotion()) return false;
    const prefs = playerPreferenceManager.getPrefs();
    return prefs.visualIntensity !== 'minimal';
  }

  getParticleMultiplier() {
    if (playerPreferenceManager.isReducedMotion()) return 0.15;
    const prefs = playerPreferenceManager.getPrefs();
    if (prefs.visualIntensity === 'minimal') return 0.35;
    if (prefs.visualIntensity === 'vivid') return 1.25;
    return 1.0;
  }
}

export const visualFeedbackEngine = new VisualFeedbackEngine();
