// ============================================================================
// CENTRALIZED CASINO AUDIO MANAGER (MASTER FACADE & BROWSER LIFECYCLE)
// ============================================================================
// Unified entry point coordinating:
//   - VolumeController       (Master / Music / SFX / Ambience + Mute toggles)
//   - AudioAssetLoader       (Tiered Web Audio buffer preloading & offline safety)
//   - SoundEffectsManager    (Multi-bus mixing, variation pools, limiter, panning)
//   - MusicManager           (Main / Alt / VIP / Bonus / Free Spins / Jackpot)
//   - AmbientAudioController (Subtle luxury casino lounge room tone)
//   - SpinAudioController    (Event-synced reel spin/stop sequencing)
//   - RewardAudioController  (Strict net-result classification & anti-LDW)
//   - BonusAudioController   (Bonus environments & smooth music restoration)
//
// Also synchronizes seamlessly with legacy `soundEngine` and `ambientMusicEngine`
// so zero existing components or tests break.
// ============================================================================

import { VolumeController } from './VolumeController.js';
import { AudioAssetLoader } from './AudioAssetLoader.js';
import { SoundEffectsManager } from './SoundEffectsManager.js';
import { MusicManager } from './MusicManager.js';
import { AmbientAudioController } from './AmbientAudioController.js';
import { SpinAudioController } from './SpinAudioController.js';
import { RewardAudioController } from './RewardAudioController.js';
import { BonusAudioController } from './BonusAudioController.js';
import { audioCaptionBus } from './AudioCaptionBus.js';
import { soundEngine } from './soundEngine.js';
import { ambientMusicEngine } from './ambientMusicEngine.js';
import { tactileImpact } from '../plugins/tactileImpactPlugin.js';

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.isUnlocked = false;
    this._onVisibilityChange = null;
    this._onFirstGesture = null;

    this.volume = new VolumeController();
    this.captions = audioCaptionBus;
    this.loader = new AudioAssetLoader({ maxConcurrent: 4, fetchTimeoutMs: 7000 });
    this.music = new MusicManager({
      volumeController: this.volume,
      assetLoader: this.loader,
    });
    this.ambience = new AmbientAudioController({
      volumeController: this.volume,
      assetLoader: this.loader,
    });
    this.sfx = new SoundEffectsManager({
      assetLoader: this.loader,
      volumeController: this.volume,
      onDuckRequest: (ms, depth) => this.music.duckFor(ms, depth),
    });
    this.spin = new SpinAudioController({ sfxManager: this.sfx });
    this.rewards = new RewardAudioController({
      sfxManager: this.sfx,
      musicManager: this.music,
    });
    this.bonus = new BonusAudioController({
      sfxManager: this.sfx,
      musicManager: this.music,
      rewardController: this.rewards,
      ambientController: this.ambience,
      assetLoader: this.loader,
    });

    // Wire crisp synthesized fallback when an audio file is still decoding or offline
    this.sfx.setSynthFallback((poolName, opts = {}) => {
      try {
        if (poolName === 'uiClick' || poolName === 'settingsToggle' || poolName === 'menuNav') {
          soundEngine.playButtonClick?.(420);
        } else if (poolName === 'betUp') {
          soundEngine.playButtonClick?.(520);
        } else if (poolName === 'betDown') {
          soundEngine.playButtonClick?.(360);
        } else if (poolName === 'spinInit' || poolName === 'spinClick') {
          soundEngine.playSpinStart?.();
        } else if (poolName === 'reelStop') {
          soundEngine.playReelStop?.(opts.variationIndex ?? 0, false);
        } else if (poolName === 'symbolLandHigh') {
          soundEngine.playReelStop?.(opts.variationIndex ?? 2, false);
        } else if (poolName === 'symbolLandSpecial') {
          soundEngine.playSpecialTileSlam?.(opts.variationIndex ?? 0, 1);
        } else if (poolName === 'outcomePartialReturn' || poolName === 'outcomeBreakEven') {
          soundEngine.playPartialReturnChime?.();
        } else if (poolName === 'winSmall') {
          soundEngine.playWinCelebration?.('mini');
        } else if (poolName === 'winMedium') {
          soundEngine.playWinCelebration?.('super');
        } else if (poolName === 'winLarge') {
          soundEngine.playWinCelebration?.('big');
        } else if (
          poolName === 'jackpotMini' ||
          poolName === 'jackpotMinor' ||
          poolName === 'jackpotMajor' ||
          poolName === 'jackpotGrand'
        ) {
          soundEngine.playWinCelebration?.('ultra');
        } else if (poolName === 'bonusActivate' || poolName === 'freeSpinsActivate') {
          soundEngine.playBonusTrigger?.();
        } else if (poolName === 'collectionCompleted') {
          soundEngine.playCollectorFullFanfare?.();
        } else if (poolName === 'coinCollect') {
          soundEngine.playCoinTick?.(0.5);
        }
      } catch (_) {}
    });

    // Apply initial volume/mute state immediately to legacy engines & haptics
    this.volume.subscribe((settings) => {
      this._applyVolumeSettings(settings);
    });

    this._bindBrowserLifecycle();
  }

  _applyVolumeSettings(settings) {
    const sfxAudible = !settings.masterMuted && !settings.sfxMuted && settings.masterVolume > 0 && settings.sfxVolume > 0;
    const sfxGain = this.volume.getEffectiveSfxGain();

    // Sync legacy soundEngine mute & master output gain seamlessly
    try {
      soundEngine.setMuted(!sfxAudible);
      if (soundEngine.masterGain && soundEngine.ctx) {
        const now = soundEngine.ctx.currentTime || 0;
        const scaled = Math.max(0, Math.min(1, sfxGain * 0.85));
        if (typeof soundEngine.masterGain.gain.setTargetAtTime === 'function') {
          soundEngine.masterGain.gain.setTargetAtTime(scaled, now, 0.025);
        } else {
          soundEngine.masterGain.gain.setValueAtTime(scaled, now);
        }
      }
      tactileImpact.setMuted(settings.masterMuted || settings.sfxMuted);
    } catch (_) {}

    this.sfx.syncVolumes();
    this.music.syncVolumes();
    this.ambience.syncVolumes();
    this.captions.setEnabled(Boolean(settings.visualCaptions));

    // Immediately silence spin loop if muted mid-spin
    if (!sfxAudible) {
      this.spin.stopAll();
    }
  }

  _bindBrowserLifecycle() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    this._onVisibilityChange = () => {
      const hidden = Boolean(document.hidden);
      this.music.handleVisibilityChange(hidden);
      if (hidden) {
        this.spin.stopAll();
        if (this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else {
        const st = this.volume.getState();
        if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') && !st.masterMuted) {
          this.ctx.resume().catch(() => {});
        }
        this.ambience.syncVolumes();
      }
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);

    // Respect OS / browser page lifecycle (mobile app switch / lock screen / Bluetooth route drop)
    this._onPageHide = () => {
      this.spin.stopAll();
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    };
    window.addEventListener('pagehide', this._onPageHide);

    // Respect OS prefers-reduced-motion when respectSystemSettings is enabled
    try {
      const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (mq && mq.matches && this.volume.getState().respectSystemSettings) {
        if (this.volume.getState().dynamicRangeMode === 'wide') {
          this.volume.setDynamicRangeMode('standard');
        }
      }
    } catch (_) {}

    // Passive first-gesture unlock listener (respects browser autoplay policies)
    this._onFirstGesture = () => {
      this.unlock();
      window.removeEventListener('pointerdown', this._onFirstGesture);
      window.removeEventListener('keydown', this._onFirstGesture);
      window.removeEventListener('touchstart', this._onFirstGesture);
    };
    window.addEventListener('pointerdown', this._onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', this._onFirstGesture, { once: true, passive: true });
    window.addEventListener('touchstart', this._onFirstGesture, { once: true, passive: true });
  }

  _ensureContext() {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    if (typeof window === 'undefined') return null;

    // Reuse soundEngine's AudioContext when available to avoid creating duplicate hardware contexts on iOS Safari!
    try {
      soundEngine.init?.();
      if (soundEngine.ctx && soundEngine.ctx.state !== 'closed') {
        this.ctx = soundEngine.ctx;
      }
    } catch (_) {}

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch (_) {
        return null;
      }
    }

    // Recover from iOS Safari / Bluetooth audio route 'interrupted' state
    try {
      if (typeof this.ctx.addEventListener === 'function') {
        this.ctx.addEventListener('statechange', () => {
          if (this.ctx?.state === 'running') {
            this.ambience.syncVolumes();
          }
        });
      }
    } catch (_) {}

    this.loader.setAudioContext(this.ctx);
    this.sfx.attachContext(this.ctx);
    this.music.attachContext(this.ctx);
    this.ambience.attachContext(this.ctx);
    return this.ctx;
  }

  /**
   * Unlocks Web Audio on player's first gesture, preloads critical SFX lazily,
   * and starts ambient lounge + music ONLY if user settings allow playback.
   */
  unlock() {
    const ctx = this._ensureContext();
    if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted')) {
      ctx.resume().catch(() => {});
    }

    const firstTime = !this.isUnlocked;
    this.isUnlocked = true;

    // Non-blocking staged preloading: critical SFX first, gameplay SFX slightly later
    if (firstTime && ctx) {
      this.loader.preloadTier('critical').catch(() => {});
      setTimeout(() => {
        this.loader.preloadTier('gameplay').catch(() => {});
      }, 1400);
    }

    // Respect user mute preferences strictly
    this.music.unlockAndStartIfAllowed();
    this.ambience.syncVolumes();
    this._applyVolumeSettings(this.volume.getState());
  }

  // Convenience UI interaction helpers
  playUiClick() {
    this._ensureContext();
    return this.sfx.play('uiClick');
  }

  playBetIncrease() {
    this._ensureContext();
    return this.sfx.play('betUp');
  }

  playBetDecrease() {
    this._ensureContext();
    return this.sfx.play('betDown');
  }

  playMenuNav() {
    this._ensureContext();
    return this.sfx.play('menuNav');
  }

  playSettingsToggle() {
    this._ensureContext();
    return this.sfx.play('settingsToggle');
  }

  getDiagnostics() {
    return {
      isUnlocked: this.isUnlocked,
      contextState: this.ctx?.state || 'uninitialized',
      settings: this.volume.getState(),
      music: this.music.getState(),
      loader: this.loader.getStats(),
      activeVoices: this.sfx.activeVoices.size,
      activeLoops: this.sfx.activeLoops.size,
      activeBonusType: this.bonus.activeBonusType,
      reverbActive: Boolean(this.sfx.reverbConvolver),
      monoMix: Boolean(this.sfx.monoMix),
      captionsEnabled: this.captions.isEnabled(),
    };
  }

  destroy() {
    this.spin.stopAll();
    this.sfx.stopAll();
    this.music.destroy();
    this.ambience.destroy();
    if (this._onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this._onPageHide && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this._onPageHide);
      this._onPageHide = null;
    }
    if (this._onFirstGesture && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._onFirstGesture);
      window.removeEventListener('keydown', this._onFirstGesture);
      window.removeEventListener('touchstart', this._onFirstGesture);
      this._onFirstGesture = null;
    }
  }
}

export const audioManager = new AudioManager();
export { ambientMusicEngine, soundEngine, audioCaptionBus };
