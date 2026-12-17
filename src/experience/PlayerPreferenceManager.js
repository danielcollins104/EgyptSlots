// ============================================================================
// PLAYER PREFERENCE MANAGER (`src/experience/PlayerPreferenceManager.js`)
// ============================================================================
// Central, persistent store for sensory, accessibility, and session-goal
// preferences. Respects OS `prefers-reduced-motion` when motionMode === 'auto'
// and applies root DOM classes/attributes so CSS, audio, haptics, and canvas
// stay synchronized.
// ============================================================================

const STORAGE_KEY = 'dc_experience_prefs_v1';

export const DEFAULT_EXPERIENCE_PREFS = Object.freeze({
  sfxVolume: 0.82,
  musicVolume: 0.15,
  sfxMuted: false,
  musicMuted: false,
  hapticIntensity: 'balanced', // 'off' | 'subtle' | 'balanced' | 'strong'
  visualIntensity: 'balanced', // 'minimal' | 'balanced' | 'vivid'
  motionMode: 'auto',          // 'auto' | 'full' | 'reduced'
  colorPalette: 'royal_gold',  // 'royal_gold' | 'colorblind_safe'
  sessionGoalSpins: 0,         // 0 (off) | 25 | 50 | 100
});

const VALID_HAPTIC = new Set(['off', 'subtle', 'balanced', 'strong']);
const VALID_VISUAL = new Set(['minimal', 'balanced', 'vivid']);
const VALID_MOTION = new Set(['auto', 'full', 'reduced']);
const VALID_PALETTE = new Set(['royal_gold', 'colorblind_safe']);

function clamp01(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function sanitizePrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    sfxVolume: clamp01(src.sfxVolume, DEFAULT_EXPERIENCE_PREFS.sfxVolume),
    musicVolume: clamp01(src.musicVolume, DEFAULT_EXPERIENCE_PREFS.musicVolume),
    sfxMuted: Boolean(src.sfxMuted),
    musicMuted: Boolean(src.musicMuted),
    hapticIntensity: VALID_HAPTIC.has(src.hapticIntensity)
      ? src.hapticIntensity
      : DEFAULT_EXPERIENCE_PREFS.hapticIntensity,
    visualIntensity: VALID_VISUAL.has(src.visualIntensity)
      ? src.visualIntensity
      : DEFAULT_EXPERIENCE_PREFS.visualIntensity,
    motionMode: VALID_MOTION.has(src.motionMode)
      ? src.motionMode
      : DEFAULT_EXPERIENCE_PREFS.motionMode,
    colorPalette: VALID_PALETTE.has(src.colorPalette)
      ? src.colorPalette
      : DEFAULT_EXPERIENCE_PREFS.colorPalette,
    sessionGoalSpins: Math.max(0, Math.min(500, Math.round(Number(src.sessionGoalSpins) || 0))),
  };
}

class PlayerPreferenceManager {
  constructor() {
    this.prefs = { ...DEFAULT_EXPERIENCE_PREFS };
    this.listeners = new Set();
    this.osReducedMotion = false;
    this._initialized = false;
  }

  init() {
    if (this._initialized) return this.prefs;
    this._initialized = true;

    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          this.prefs = sanitizePrefs(JSON.parse(saved));
        }
      } catch {
        // Ignore corrupted storage
      }

      try {
        const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        if (mq) {
          this.osReducedMotion = Boolean(mq.matches);
          const onChange = (e) => {
            this.osReducedMotion = Boolean(e.matches);
            this._applyDomClasses();
            this._notify();
          };
          if (mq.addEventListener) mq.addEventListener('change', onChange);
        }
      } catch {
        // Ignore matchMedia errors in headless environments
      }
    }

    this._applyDomClasses();
    return this.prefs;
  }

  getPrefs() {
    if (!this._initialized) this.init();
    return { ...this.prefs };
  }

  isReducedMotion() {
    if (!this._initialized) this.init();
    if (this.prefs.motionMode === 'reduced') return true;
    if (this.prefs.motionMode === 'full') return false;
    return this.osReducedMotion;
  }

  update(patch) {
    if (!this._initialized) this.init();
    this.prefs = sanitizePrefs({ ...this.prefs, ...(patch || {}) });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
      } catch {
        // Ignore storage quota errors
      }
    }
    this._applyDomClasses();
    this._notify();
    return this.getPrefs();
  }

  reset() {
    return this.update({ ...DEFAULT_EXPERIENCE_PREFS });
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    const snap = this.getPrefs();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch (err) {
        console.error('[PlayerPreferenceManager] listener error:', err);
      }
    }
  }

  _applyDomClasses() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const root = document.documentElement;
    root.classList.toggle('dc-reduced-motion', this.isReducedMotion());
    root.classList.toggle('dc-palette-cb', this.prefs.colorPalette === 'colorblind_safe');
    root.dataset.visualIntensity = this.prefs.visualIntensity;
    root.dataset.colorPalette = this.prefs.colorPalette;
  }
}

export const playerPreferenceManager = new PlayerPreferenceManager();
