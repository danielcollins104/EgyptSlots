// ============================================================================
// BONUS AUDIO CONTROLLER (DEDICATED BONUS ENVIRONMENTS & TRANSITIONS)
// ============================================================================
// Orchestrates the complete bonus audio lifecycle (Phase 7):
//  1. Smoothly lowers main background music
//  2. Plays distinctive bonus or free-spins activation fanfare
//  3. Crossfades into feature-specific bonus or high-energy free-spins music
//  4. Provides unique feature sound identities (Doors, Vault, Wheel, Hold&Win,
//     Ascension of Ra, Celestial Overload, Guardian Climax, Free Spins)
//  5. Restores main background music smoothly when the bonus concludes
// ============================================================================

import { audioCaptionBus, CAPTION_CATEGORIES } from './AudioCaptionBus.js';

export class BonusAudioController {
  constructor({ sfxManager, musicManager, rewardController, ambientController, assetLoader }) {
    this.sfxManager = sfxManager;
    this.musicManager = musicManager;
    this.rewardController = rewardController;
    this.ambientController = ambientController;
    this.assetLoader = assetLoader;

    this.activeBonusType = null;
  }

  enterBonus(bonusType = 'bonus_chamber') {
    const type = String(bonusType || 'bonus_chamber').toLowerCase();
    const isFreeSpins = type === 'free_spins' || type === 'blacklight_turbo';
    const isCelestial =
      type === 'celestial_overload' || type === 'guardian_climax' || type === 'ascension';
    const musicMode = isFreeSpins
      ? 'free_spins'
      : isCelestial
      ? 'bonus_celestial'
      : 'bonus';

    this.activeBonusType = type;

    // Preload bonus SFX tier lazily on demand
    this.assetLoader?.preloadTier?.('bonus')?.catch?.(() => {});

    // 1. Duck ambience & smoothly transition main music -> feature-specific bonus music
    this.ambientController?.setDucked(true);
    this.musicManager?.setMode(musicMode, { fadeSec: 0.65 });

    // 2. Play distinctive activation sound
    if (isFreeSpins) {
      this.sfxManager.playLayered([
        { poolName: 'freeSpinsActivate', volume: 1.0 },
        { poolName: 'musicTransition', volume: 0.68, delaySec: 0.1 },
      ]);
      audioCaptionBus.emit({
        label: type === 'blacklight_turbo' ? 'Blacklight Turbo Spins Activated' : 'Free Spins Mode Activated',
        detail: 'High-energy soundtrack transition',
        category: CAPTION_CATEGORIES.BONUS,
        soundId: 'freeSpinsActivate',
        ttlMs: 3200,
        priority: 4,
      });
    } else if (isCelestial) {
      this.sfxManager.playLayered([
        { poolName: 'bonusActivate', variationIndex: 1, volume: 1.0 },
        { poolName: 'musicTransition', volume: 0.7, delaySec: 0.1 },
      ]);
      audioCaptionBus.emit({
        label: 'Celestial Temple Bonus Entered',
        detail: 'E-Minor orchestral overdrive soundtrack',
        category: CAPTION_CATEGORIES.BONUS,
        soundId: 'bonusActivate',
        ttlMs: 3200,
        priority: 4,
      });
    } else {
      this.sfxManager.playLayered([
        { poolName: 'bonusActivate', volume: 1.0 },
        { poolName: 'musicTransition', volume: 0.68, delaySec: 0.1 },
      ]);
      audioCaptionBus.emit({
        label: 'Bonus Chamber Entered',
        detail: 'Royal bonus soundtrack transition',
        category: CAPTION_CATEGORIES.BONUS,
        soundId: 'bonusActivate',
        ttlMs: 3200,
        priority: 4,
      });
    }
  }

  playFeatureCue(cueType, meta = {}) {
    switch (cueType) {
      case 'vault_pick_safe':
        return this.sfxManager.play('rewardReveal', { volume: 0.92 });
      case 'vault_pick_special':
        this.sfxManager.play('multiplierActivate', { volume: 0.95 });
        return this.sfxManager.play('goldSparkle', { volume: 0.72, delaySec: 0.08 });
      case 'hold_lock':
        return this.sfxManager.play('metallicChime', { volume: 0.88, playbackRate: 1.05 });
      case 'respin_reset':
        return this.sfxManager.play('multiplierActivate', { volume: 0.95, playbackRate: 1.08 });
      case 'wheel_win':
        return this.sfxManager.play('celebrationBurst', { volume: 0.92 });
      case 'ascension_step': {
        const step = Math.max(0, Math.min(8, Number(meta.step) || 0));
        return this.sfxManager.play('metallicChime', {
          volume: 0.86,
          playbackRate: 0.92 + step * 0.05,
        });
      }
      case 'boss_defeat':
        return this.sfxManager.play('specialEventCompleted', { volume: 1.0 });
      case 'jackpot_hit':
        return this.rewardController?.playOutcome({
          wager: meta.wager || 1,
          payout: meta.payout || 100,
          isJackpot: true,
          jackpotTier: meta.jackpotTier || 'major',
        });
      default:
        return this.sfxManager.play('rewardReveal', { volume: 0.85 });
    }
  }

  exitBonus({ wonAmount = 0, betAmount = 0, isJackpot = false } = {}) {
    if (!this.activeBonusType && this.musicManager?.mode === 'main') {
      return;
    }
    this.activeBonusType = null;

    if (wonAmount > 0 && isJackpot) {
      this.rewardController?.playOutcome({ wager: betAmount, payout: wonAmount, isJackpot: true });
    } else if (wonAmount > 0) {
      this.rewardController?.playSpecialEventCompleted();
    } else {
      this.sfxManager.play('musicTransition', { volume: 0.65 });
    }

    // Restore main background music & ambience smoothly
    this.ambientController?.setDucked(false);
    this.musicManager?.restoreMainMusic(0.8);
  }
}
