// ============================================================================
// VOLUME & MUTE SETTINGS CONTROLLER (PERSISTENT ACROSS SESSIONS)
// ============================================================================
// Manages Master, Background Music, Sound Effects, and Casino Ambience gains
// plus independent Mute All, Music Mute, SFX Mute, and Ambience Mute states.
// Persists cleanly to localStorage and syncs legacy sessionStorage keys so
// muted settings NEVER reset across reloads or navigation.
// ============================================================================

export const AUDIO_SETTINGS_STORAGE_KEY = 'dc_casino_audio_settings_v1';

const VALID_PROFILES = new Set(['grand_vegas', 'velvet_lounge', 'night_clarity']);
const VALID_DR_MODES = new Set(['standard', 'night', 'wide']);

export const DEFAULT_AUDIO_SETTINGS = Object.freeze({
  masterVolume: 0.85,
  musicVolume: 0.55,
  sfxVolume: 0.85,
  ambienceVolume: 0.35,
  masterMuted: false,
  musicMuted: false,
  sfxMuted: false,
  ambienceMuted: false,
  // Phase 4, 5 & 6: Audio Arrangement Profile & Accessibility Settings
  audioProfile: 'grand_vegas',
  dynamicRangeMode: 'standard',
  monoMix: false,
  visualCaptions: false,
  respectSystemSettings: true,
});

function clamp01(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, Number(n.toFixed(3))));
}

export class VolumeController {
  constructor(initialOverrides = null) {
    this.state = { ...DEFAULT_AUDIO_SETTINGS };
    this.listeners = new Set();
    this._loadFromStorage();
    if (initialOverrides && typeof initialOverrides === 'object') {
      this.state = { ...this.state, ...initialOverrides };
    }
  }

  _loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage?.getItem(AUDIO_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state = {
          masterVolume: clamp01(parsed.masterVolume, DEFAULT_AUDIO_SETTINGS.masterVolume),
          musicVolume: clamp01(parsed.musicVolume, DEFAULT_AUDIO_SETTINGS.musicVolume),
          sfxVolume: clamp01(parsed.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
          ambienceVolume: clamp01(parsed.ambienceVolume, DEFAULT_AUDIO_SETTINGS.ambienceVolume),
          masterMuted: Boolean(parsed.masterMuted),
          musicMuted: Boolean(parsed.musicMuted),
          sfxMuted: Boolean(parsed.sfxMuted),
          ambienceMuted: Boolean(parsed.ambienceMuted),
          audioProfile: VALID_PROFILES.has(parsed.audioProfile)
            ? parsed.audioProfile
            : DEFAULT_AUDIO_SETTINGS.audioProfile,
          dynamicRangeMode: VALID_DR_MODES.has(parsed.dynamicRangeMode)
            ? parsed.dynamicRangeMode
            : DEFAULT_AUDIO_SETTINGS.dynamicRangeMode,
          monoMix: Boolean(parsed.monoMix),
          visualCaptions: Boolean(parsed.visualCaptions),
          respectSystemSettings:
            parsed.respectSystemSettings === undefined
              ? DEFAULT_AUDIO_SETTINGS.respectSystemSettings
              : Boolean(parsed.respectSystemSettings),
        };
        return;
      }
    } catch (_) {}

    // Migrate legacy mute/volume keys if present on first boot
    try {
      const legacyMuted = window.sessionStorage?.getItem('dc_session_muted');
      if (legacyMuted === 'true') {
        this.state.masterMuted = true;
      }
      const legacyMusic = window.localStorage?.getItem('dc_casino_music_volume');
      if (legacyMusic !== null && legacyMusic !== undefined) {
        const parsedVol = parseFloat(legacyMusic);
        if (Number.isFinite(parsedVol) && parsedVol >= 0 && parsedVol <= 1) {
          // Legacy slider ran 0..0.5 (default 0.15); map proportionally to 0..1
          this.state.musicVolume = clamp01(parsedVol / 0.3, DEFAULT_AUDIO_SETTINGS.musicVolume);
        }
      }
    } catch (_) {}
  }

  _persist() {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage?.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(this.state));
    } catch (_) {}
    try {
      window.sessionStorage?.setItem('dc_session_muted', this.state.masterMuted ? 'true' : 'false');
    } catch (_) {}
    try {
      // Keep legacy ambient music volume key aligned for backward compatibility
      const legacyScaled = Math.min(0.5, Number((this.state.musicVolume * 0.28).toFixed(3)));
      window.localStorage?.setItem('dc_casino_music_volume', String(legacyScaled));
    } catch (_) {}
  }

  _emit() {
    const snap = this.getState();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch (_) {}
    });
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent('dc-audio-settings-changed', { detail: snap }));
      } catch (_) {}
    }
  }

  getState() {
    return {
      ...this.state,
      effectiveMusicGain: this.getEffectiveMusicGain(),
      effectiveSfxGain: this.getEffectiveSfxGain(),
      effectiveAmbienceGain: this.getEffectiveAmbienceGain(),
      isAnyAudible: !this.state.masterMuted && this.state.masterVolume > 0,
    };
  }

  subscribe(callback) {
    if (typeof callback !== 'function') return () => {};
    this.listeners.add(callback);
    callback(this.getState());
    return () => {
      this.listeners.delete(callback);
    };
  }

  // Perceptually smooth quadratic volume taper for sliders
  _taper(v) {
    const c = clamp01(v, 0);
    return c * c * 0.65 + c * 0.35;
  }

  getEffectiveMasterGain() {
    if (this.state.masterMuted) return 0;
    return this._taper(this.state.masterVolume);
  }

  getEffectiveMusicGain() {
    if (this.state.masterMuted || this.state.musicMuted) return 0;
    return this.getEffectiveMasterGain() * this._taper(this.state.musicVolume);
  }

  getEffectiveSfxGain() {
    if (this.state.masterMuted || this.state.sfxMuted) return 0;
    return this.getEffectiveMasterGain() * this._taper(this.state.sfxVolume);
  }

  getEffectiveAmbienceGain() {
    if (this.state.masterMuted || this.state.ambienceMuted) return 0;
    return this.getEffectiveMasterGain() * this._taper(this.state.ambienceVolume);
  }

  setMasterVolume(vol) {
    this.state.masterVolume = clamp01(vol, this.state.masterVolume);
    this._persist();
    this._emit();
  }

  setMusicVolume(vol) {
    this.state.musicVolume = clamp01(vol, this.state.musicVolume);
    this._persist();
    this._emit();
  }

  setSfxVolume(vol) {
    this.state.sfxVolume = clamp01(vol, this.state.sfxVolume);
    this._persist();
    this._emit();
  }

  setAmbienceVolume(vol) {
    this.state.ambienceVolume = clamp01(vol, this.state.ambienceVolume);
    this._persist();
    this._emit();
  }

  setMasterMuted(muted) {
    const next = Boolean(muted);
    if (this.state.masterMuted === next) return;
    this.state.masterMuted = next;
    this._persist();
    this._emit();
  }

  toggleMasterMute() {
    this.setMasterMuted(!this.state.masterMuted);
    return this.state.masterMuted;
  }

  setMusicMuted(muted) {
    const next = Boolean(muted);
    if (this.state.musicMuted === next) return;
    this.state.musicMuted = next;
    this._persist();
    this._emit();
  }

  toggleMusicMute() {
    this.setMusicMuted(!this.state.musicMuted);
    return this.state.musicMuted;
  }

  setSfxMuted(muted) {
    const next = Boolean(muted);
    if (this.state.sfxMuted === next) return;
    this.state.sfxMuted = next;
    this._persist();
    this._emit();
  }

  toggleSfxMute() {
    this.setSfxMuted(!this.state.sfxMuted);
    return this.state.sfxMuted;
  }

  setAmbienceMuted(muted) {
    const next = Boolean(muted);
    if (this.state.ambienceMuted === next) return;
    this.state.ambienceMuted = next;
    this._persist();
    this._emit();
  }

  toggleAmbienceMute() {
    this.setAmbienceMuted(!this.state.ambienceMuted);
    return this.state.ambienceMuted;
  }

  setAudioProfile(profileId) {
    if (!VALID_PROFILES.has(profileId) || this.state.audioProfile === profileId) return;
    this.state.audioProfile = profileId;
    this._persist();
    this._emit();
  }

  setDynamicRangeMode(mode) {
    if (!VALID_DR_MODES.has(mode) || this.state.dynamicRangeMode === mode) return;
    this.state.dynamicRangeMode = mode;
    this._persist();
    this._emit();
  }

  setMonoMix(enabled) {
    const next = Boolean(enabled);
    if (this.state.monoMix === next) return;
    this.state.monoMix = next;
    this._persist();
    this._emit();
  }

  toggleMonoMix() {
    this.setMonoMix(!this.state.monoMix);
    return this.state.monoMix;
  }

  setVisualCaptions(enabled) {
    const next = Boolean(enabled);
    if (this.state.visualCaptions === next) return;
    this.state.visualCaptions = next;
    this._persist();
    this._emit();
  }

  toggleVisualCaptions() {
    this.setVisualCaptions(!this.state.visualCaptions);
    return this.state.visualCaptions;
  }

  setRespectSystemSettings(enabled) {
    const next = Boolean(enabled);
    if (this.state.respectSystemSettings === next) return;
    this.state.respectSystemSettings = next;
    this._persist();
    this._emit();
  }

  resetDefaults() {
    this.state = { ...DEFAULT_AUDIO_SETTINGS };
    this._persist();
    this._emit();
  }
}
