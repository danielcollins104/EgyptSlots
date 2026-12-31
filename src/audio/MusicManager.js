// ============================================================================
// MUSIC MANAGER (SEAMLESS MULTI-CONTEXT CROSSFADES & SIDECHAIN DUCKING)
// ============================================================================
// Coordinates 5+ musical contexts:
//  - 'main'       : Main casino background music (via adaptive ambientMusicEngine)
//  - 'alt'        : Alternative flow variation (via adaptive ambientMusicEngine)
//  - 'vip'        : High-roller VIP variation (via adaptive ambientMusicEngine)
//  - 'bonus'      : Bonus-round background music (bonus_chamber_loop.mp3)
//  - 'free_spins' : High-energy free-spins music (free_spins_energy_loop.mp3)
//  - 'jackpot'    : Jackpot celebration music (jackpot_celebration_loop.mp3)
//
// Smoothly crossfades between main adaptive music and dedicated bonus/free-spins/
// jackpot loops, applies sidechain-style temporary ducking for major reward cues,
// never forces playback when muted, and cleanly restores main music on exit.
// ============================================================================

import { MUSIC_TRACKS, MIX_BUS_GAINS } from './audioManifest.js';
import { ambientMusicEngine } from './ambientMusicEngine.js';

const SPECIAL_MODES = new Set(['bonus', 'bonus_celestial', 'free_spins', 'jackpot']);

export class MusicManager {
  constructor({ volumeController, assetLoader }) {
    this.volumeController = volumeController;
    this.assetLoader = assetLoader;
    this.ctx = null;

    this.mode = 'main';
    this.previousBaseMode = 'main';
    this.isSpecialActive = false;
    this.isDucked = false;
    this.duckDepth = 0.35;
    this._sidechainTimer = null;

    // Web Audio looping playback for special modes (bonus / free_spins / jackpot)
    this.specialBusGain = null;
    this.activeSpecialSource = null;
    this.activeSpecialGain = null;
    this.activeSpecialMode = null;

    // HTMLAudio fallback for special mode if Web Audio buffer is not decoded yet
    this.fallbackAudio = null;
    this._pendingLoadToken = 0;

    // Respect user intent: only auto-start if not muted and user has interacted
    this.hasStarted = false;
    this.listeners = new Set();
  }

  attachContext(ctx) {
    if (!ctx || this.ctx === ctx) return;
    this.ctx = ctx;
    try {
      const now = ctx.currentTime || 0;
      this.specialBusGain = ctx.createGain();
      this.specialBusGain.gain.setValueAtTime(this._getSpecialTargetGain(), now);
      this.specialBusGain.connect(ctx.destination);
    } catch (_) {
      this.specialBusGain = null;
    }
    this.syncVolumes();
  }

  subscribe(cb) {
    if (typeof cb !== 'function') return () => {};
    this.listeners.add(cb);
    cb(this.getState());
    return () => this.listeners.delete(cb);
  }

  _emit() {
    const snap = this.getState();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch (_) {}
    });
  }

  getState() {
    const track = MUSIC_TRACKS[this.mode] || MUSIC_TRACKS.main;
    return {
      mode: this.mode,
      isSpecialActive: this.isSpecialActive,
      isDucked: this.isDucked,
      track,
      isPlaying: this.isSpecialActive
        ? Boolean(this.activeSpecialSource || (this.fallbackAudio && !this.fallbackAudio.paused))
        : Boolean(ambientMusicEngine.isPlaying),
    };
  }

  _getSpecialTargetGain() {
    const eff = this.volumeController.getEffectiveMusicGain();
    if (eff <= 0.0001) return 0;
    // Calibrated around -20 dB relative mixing level (scaled for rich presence in bonuses)
    const base = eff * (MIX_BUS_GAINS.music * 2.8);
    return this.isDucked ? base * this.duckDepth : base;
  }

  _getMainVolumeForAmbientEngine() {
    // Map VolumeController's 0..1 music slider & master volume into ambientMusicEngine's calm mix ceiling (0..0.32)
    const eff = this.volumeController.getEffectiveMusicGain();
    return Math.max(0, Math.min(0.35, Number((eff * 0.32).toFixed(4))));
  }

  syncVolumes() {
    const state = this.volumeController.getState();
    const musicAudible = !state.masterMuted && !state.musicMuted && state.masterVolume > 0 && state.musicVolume > 0;

    // Sync ambientMusicEngine (handles main / alt / vip adaptive soundtrack)
    try {
      ambientMusicEngine.setMuted(!musicAudible);
      if (musicAudible) {
        const mappedVol = this._getMainVolumeForAmbientEngine();
        // Set directly without re-triggering circular storage overwrite
        ambientMusicEngine.userVolume = mappedVol;
        if (ambientMusicEngine.webAudioConnected && ambientMusicEngine.ctx) {
          if (!ambientMusicEngine.isDucked) {
            ambientMusicEngine._smoothParam(
              ambientMusicEngine.bedGain?.gain,
              ambientMusicEngine._getEffectiveVolume(),
              0.08
            );
            ambientMusicEngine._smoothParam(
              ambientMusicEngine.stemMasterGain?.gain,
              ambientMusicEngine._getStemMasterTarget(),
              0.08
            );
          }
        } else if (ambientMusicEngine.audio && !ambientMusicEngine.isDucked) {
          ambientMusicEngine.audio.volume = ambientMusicEngine._getEffectiveVolume();
        }
      }
    } catch (_) {}

    // Sync special Web Audio bus (including mono accessibility downmix)
    if (this.specialBusGain && this.ctx) {
      const now = this.ctx.currentTime || 0;
      const target = this._getSpecialTargetGain();
      try {
        this.specialBusGain.channelCount = state.monoMix ? 1 : 2;
        this.specialBusGain.channelCountMode = state.monoMix ? 'explicit' : 'max';
        this.specialBusGain.channelInterpretation = 'speakers';
        if (typeof this.specialBusGain.gain.setTargetAtTime === 'function') {
          this.specialBusGain.gain.setTargetAtTime(target, now, 0.06);
        } else {
          this.specialBusGain.gain.setValueAtTime(target, now);
        }
      } catch (_) {}
    }

    if (this.fallbackAudio) {
      try {
        this.fallbackAudio.volume = Math.max(0, Math.min(1, this._getSpecialTargetGain()));
        if (!musicAudible && !this.fallbackAudio.paused) {
          this.fallbackAudio.pause();
        }
      } catch (_) {}
    }

    if (!musicAudible && this.activeSpecialSource) {
      this._stopSpecialPlayback(0.08);
    }

    this._emit();
  }

  /**
   * Unlocks music graph on first user gesture. Respects muted state — NEVER forces playback if muted.
   */
  unlockAndStartIfAllowed() {
    this.hasStarted = true;
    ambientMusicEngine.unlock?.();
    const state = this.volumeController.getState();
    if (state.masterMuted || state.musicMuted || state.masterVolume <= 0 || state.musicVolume <= 0) {
      this.syncVolumes();
      return;
    }
    this.syncVolumes();
    if (!this.isSpecialActive && !ambientMusicEngine.isPlaying) {
      ambientMusicEngine.play?.();
    }
  }

  /**
   * Switches active music mode smoothly:
   *  - 'main' | 'alt' | 'vip' -> restores/selects main adaptive casino bed
   *  - 'bonus' | 'free_spins' | 'jackpot' -> smoothly lowers main bed and crossfades into looping stem
   */
  setMode(nextMode = 'main', { fadeSec = 0.65 } = {}) {
    const normalized = MUSIC_TRACKS[nextMode] ? nextMode : 'main';
    const prevMode = this.mode;
    this.mode = normalized;

    if (!SPECIAL_MODES.has(normalized)) {
      this.previousBaseMode = normalized;
      this.isSpecialActive = false;
      this._stopSpecialPlayback(fadeSec);

      // Select corresponding track on ambientMusicEngine if switching base variations
      const idxMap = { main: 0, alt: 1, vip: 2 };
      const targetIdx = idxMap[normalized] ?? 0;
      if (ambientMusicEngine.currentTrackIdx !== targetIdx && prevMode !== normalized) {
        ambientMusicEngine.currentTrackIdx = targetIdx;
        if (ambientMusicEngine.audio) {
          ambientMusicEngine.audio.src = ambientMusicEngine.getCurrentTrack().src;
        }
      }

      // Restore main background music cleanly if not muted
      ambientMusicEngine.duck(false);
      const st = this.volumeController.getState();
      if (this.hasStarted && !st.masterMuted && !st.musicMuted && !ambientMusicEngine.isPlaying) {
        ambientMusicEngine.play?.();
      }
      this._emit();
      return;
    }

    // Special mode requested ('bonus' | 'free_spins' | 'jackpot')
    if (this.activeSpecialMode === normalized && (this.activeSpecialSource || (this.fallbackAudio && !this.fallbackAudio.paused))) {
      this._emit();
      return;
    }

    this.isSpecialActive = true;
    // Smoothly lower main background music
    ambientMusicEngine.duck(true);

    const st = this.volumeController.getState();
    if (st.masterMuted || st.musicMuted || st.masterVolume <= 0 || st.musicVolume <= 0) {
      this._emit();
      return;
    }

    this._startSpecialLoop(normalized, fadeSec);
    this._emit();
  }

  restoreMainMusic(fadeSec = 0.75) {
    this.setMode(this.previousBaseMode || 'main', { fadeSec });
  }

  _startSpecialLoop(mode, fadeSec = 0.6) {
    const track = MUSIC_TRACKS[mode];
    if (!track) return;
    const token = ++this._pendingLoadToken;

    this._stopSpecialPlayback(Math.min(0.35, fadeSec * 0.6));
    this.activeSpecialMode = mode;

    const startWithBuffer = (buffer) => {
      if (token !== this._pendingLoadToken || this.mode !== mode) return;
      const st = this.volumeController.getState();
      if (st.masterMuted || st.musicMuted) return;
      if (!this.ctx || !this.specialBusGain || !buffer) {
        this._startFallbackHtmlLoop(track.src);
        return;
      }
      try {
        const now = this.ctx.currentTime || 0;
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;

        const gain = this.ctx.createGain();
        const dur = Math.max(0.08, fadeSec);
        if (typeof gain.gain.setValueCurveAtTime === 'function') {
          // Equal-power sine fade-in curve avoids perceived volume dip during crossfades
          const curve = new Float32Array(17);
          for (let i = 0; i < curve.length; i++) {
            curve[i] = Math.max(0.0001, Math.sin((i / (curve.length - 1)) * Math.PI * 0.5));
          }
          gain.gain.setValueCurveAtTime(curve, now, dur);
        } else {
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(1.0, now + dur);
        }

        src.connect(gain);
        gain.connect(this.specialBusGain);
        src.start(now);

        this.activeSpecialSource = src;
        this.activeSpecialGain = gain;
        this._emit();
      } catch (_) {
        this._startFallbackHtmlLoop(track.src);
      }
    };

    const cached = this.assetLoader?.getBuffer(track.src);
    if (cached) {
      startWithBuffer(cached);
    } else if (this.ctx && this.assetLoader) {
      this.assetLoader.load(track.src).then((buf) => {
        if (buf) startWithBuffer(buf);
        else if (token === this._pendingLoadToken && this.mode === mode) {
          this._startFallbackHtmlLoop(track.src);
        }
      });
    } else {
      this._startFallbackHtmlLoop(track.src);
    }
  }

  _startFallbackHtmlLoop(src) {
    if (typeof Audio === 'undefined') return;
    const st = this.volumeController.getState();
    if (st.masterMuted || st.musicMuted) return;
    try {
      if (!this.fallbackAudio) {
        this.fallbackAudio = new Audio();
        this.fallbackAudio.loop = true;
        this.fallbackAudio.preload = 'auto';
      }
      this.fallbackAudio.src = src;
      this.fallbackAudio.volume = Math.max(0, Math.min(1, this._getSpecialTargetGain()));
      this.fallbackAudio.play().catch(() => {});
    } catch (_) {}
  }

  _stopSpecialPlayback(fadeSec = 0.4) {
    this.activeSpecialMode = null;
    if (this.activeSpecialSource) {
      const src = this.activeSpecialSource;
      const gain = this.activeSpecialGain;
      this.activeSpecialSource = null;
      this.activeSpecialGain = null;
      try {
        const now = this.ctx?.currentTime || 0;
        const dur = Math.max(0.05, fadeSec);
        if (gain && this.ctx) {
          gain.gain.cancelScheduledValues?.(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 1), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        }
        src.stop(now + dur + 0.02);
      } catch (_) {}
      setTimeout(() => {
        try {
          src.disconnect?.();
          gain?.disconnect?.();
        } catch (_) {}
      }, Math.ceil(fadeSec * 1000) + 60);
    }

    if (this.fallbackAudio) {
      try {
        this.fallbackAudio.pause();
        this.fallbackAudio.currentTime = 0;
      } catch (_) {}
    }
  }

  /**
   * Sidechain-style temporary music ducking for major wins & announcements.
   */
  duckFor(durationMs = 1800, depth = 0.35) {
    if (this._sidechainTimer) {
      clearTimeout(this._sidechainTimer);
      this._sidechainTimer = null;
    }
    this.isDucked = true;
    this.duckDepth = Math.max(0.1, Math.min(0.85, depth));

    if (!this.isSpecialActive) {
      ambientMusicEngine.duck(true);
    }
    this.syncVolumes();

    if (durationMs > 0) {
      this._sidechainTimer = setTimeout(() => {
        this._sidechainTimer = null;
        this.isDucked = false;
        if (!this.isSpecialActive) {
          ambientMusicEngine.duck(false);
        }
        this.syncVolumes();
      }, durationMs);
    }
  }

  setDucked(ducked, depth = 0.35) {
    if (this._sidechainTimer) {
      clearTimeout(this._sidechainTimer);
      this._sidechainTimer = null;
    }
    this.isDucked = Boolean(ducked);
    this.duckDepth = Math.max(0.1, Math.min(0.85, depth));
    if (!this.isSpecialActive) {
      ambientMusicEngine.duck(this.isDucked);
    }
    this.syncVolumes();
  }

  handleVisibilityChange(hidden) {
    if (hidden) {
      if (this.fallbackAudio && !this.fallbackAudio.paused) {
        this.fallbackAudio.pause();
      }
    } else if (this.isSpecialActive && this.fallbackAudio && !this.activeSpecialSource) {
      const st = this.volumeController.getState();
      if (!st.masterMuted && !st.musicMuted) {
        this.fallbackAudio.play().catch(() => {});
      }
    }
  }

  destroy() {
    if (this._sidechainTimer) {
      clearTimeout(this._sidechainTimer);
      this._sidechainTimer = null;
    }
    this._stopSpecialPlayback(0.05);
    this.listeners.clear();
  }
}
