// ============================================================================
// REWARD AUDIO CONTROLLER (STRICT NET-RESULT CLASSIFICATION & ANTI-LDW)
// ============================================================================
// Classifies every spin outcome using actual wager, actual payout, and actual
// net result (payout - wager), aligned with src/retention/netWinClassifier.js.
//
// Invariants (Phase 6):
//  - Net < 0 (loss)          -> subtle neutral settle (NEVER win audio)
//  - Net < 0 (0 < pay < bet) -> understated partial-return pluck (NEVER win audio)
//  - Net === 0 (break-even)  -> clean neutral break-even chime
//  - Net > 0 (small / medium / large) -> proportional genuine net-win fanfare
//  - Major Jackpot           -> ONLY plays when `isJackpot === true` from game logic
// ============================================================================

import { classifySpinOutcome } from '../retention/netWinClassifier.js';
import { audioCaptionBus, CAPTION_CATEGORIES } from './AudioCaptionBus.js';

export const REWARD_TIERS = Object.freeze({
  LOSS: 'loss',
  PARTIAL_RETURN: 'partial_return',
  BREAK_EVEN: 'break_even',
  SMALL_WIN: 'small_win',
  MEDIUM_WIN: 'medium_win',
  LARGE_WIN: 'large_win',
  MAJOR_JACKPOT: 'major_jackpot',
});

/**
 * Pure deterministic reward classification function.
 * Never classifies a net loss or partial return (payout < wager) as a net win.
 * Never triggers 'major_jackpot' unless confirmed by actual game jackpot logic.
 */
export function classifyRewardTier({
  wager = 0,
  payout = 0,
  isJackpot = false,
  jackpotTier = null,
} = {}) {
  const safeWager = Math.max(0, Number(wager) || 0);
  const safePayout = Math.max(0, Number(payout) || 0);
  const net = Number((safePayout - safeWager).toFixed(4));
  const base = classifySpinOutcome(safePayout, safeWager);
  const multiplier = safeWager > 0 ? Number((safePayout / safeWager).toFixed(2)) : (safePayout > 0 ? 1 : 0);

  // 1. Complete loss (payout <= 0)
  if (safePayout <= 0) {
    return {
      tier: REWARD_TIERS.LOSS,
      wager: safeWager,
      payout: 0,
      net,
      multiplier: 0,
      isNetWin: false,
      isJackpot: false,
      baseCategory: base.category,
    };
  }

  // 2. Partial return / LDW (0 < payout < wager -> negative net result!)
  if (safeWager > 0 && net < -1e-6) {
    return {
      tier: REWARD_TIERS.PARTIAL_RETURN,
      wager: safeWager,
      payout: safePayout,
      net,
      multiplier,
      isNetWin: false,
      isJackpot: false,
      baseCategory: base.category,
    };
  }

  // 3. Break-even (payout === wager -> net === 0)
  if (safeWager > 0 && Math.abs(net) <= 1e-6) {
    return {
      tier: REWARD_TIERS.BREAK_EVEN,
      wager: safeWager,
      payout: safePayout,
      net: 0,
      multiplier: 1,
      isNetWin: false,
      isJackpot: false,
      baseCategory: base.category,
    };
  }

  // 4. Genuine Net Win (net > 0): confirm jackpot ONLY from actual game logic
  if (Boolean(isJackpot) && net > 0) {
    return {
      tier: REWARD_TIERS.MAJOR_JACKPOT,
      wager: safeWager,
      payout: safePayout,
      net,
      multiplier,
      isNetWin: true,
      isJackpot: true,
      jackpotTier: jackpotTier || 'major',
      baseCategory: base.category,
    };
  }

  // 5. Tiered Genuine Net Wins (Small < 4x, Medium 4x..14.99x, Large >= 15x)
  let tier = REWARD_TIERS.SMALL_WIN;
  if (safeWager > 0 && multiplier >= 15) {
    tier = REWARD_TIERS.LARGE_WIN;
  } else if (safeWager > 0 && multiplier >= 4) {
    tier = REWARD_TIERS.MEDIUM_WIN;
  }

  return {
    tier,
    wager: safeWager,
    payout: safePayout,
    net,
    multiplier,
    isNetWin: true,
    isJackpot: false,
    baseCategory: base.category,
  };
}

export class RewardAudioController {
  constructor({ sfxManager, musicManager }) {
    this.sfxManager = sfxManager;
    this.musicManager = musicManager;
    this.lastClassification = null;
  }

  /**
   * Evaluates actual wager & payout and triggers the exact honest audio cue.
   */
  playOutcome({ wager = 0, payout = 0, isJackpot = false, jackpotTier = null, playLossCue = false } = {}) {
    const result = classifyRewardTier({ wager, payout, isJackpot, jackpotTier });
    this.lastClassification = result;

    switch (result.tier) {
      case REWARD_TIERS.LOSS:
        if (playLossCue) {
          this.sfxManager.play('outcomeLoss', { volume: 0.65 });
        }
        return result;

      case REWARD_TIERS.PARTIAL_RETURN:
        // Honest Anti-LDW: understated neutral pluck, NEVER celebratory win fanfare
        this.sfxManager.play('outcomePartialReturn', { volume: 0.72 });
        audioCaptionBus.emit({
          label: 'Partial Return (Below Wager)',
          detail: 'Neutral settle chime',
          category: CAPTION_CATEGORIES.NEUTRAL,
          soundId: 'outcomePartialReturn',
          ttlMs: 2000,
          priority: 1,
        });
        return result;

      case REWARD_TIERS.BREAK_EVEN:
        this.sfxManager.play('outcomeBreakEven', { volume: 0.8 });
        audioCaptionBus.emit({
          label: 'Break Even (Wager Returned)',
          detail: 'Balanced chime',
          category: CAPTION_CATEGORIES.NEUTRAL,
          soundId: 'outcomeBreakEven',
          ttlMs: 2000,
          priority: 1,
        });
        return result;

      case REWARD_TIERS.SMALL_WIN:
        this.sfxManager.play('winSmall', { volume: 0.92 });
        audioCaptionBus.emit({
          label: `Net Win (${result.multiplier}×)`,
          detail: 'Warm harmonic chime',
          category: CAPTION_CATEGORIES.WIN,
          soundId: 'winSmall',
          ttlMs: 2200,
          priority: 2,
        });
        return result;

      case REWARD_TIERS.MEDIUM_WIN:
        this.sfxManager.playLayered(
          [
            { poolName: 'winMedium', volume: 0.98 },
            { poolName: 'goldSparkle', volume: 0.55, delaySec: 0.25 },
          ],
          { duckMusicMs: 1700, duckDepth: 0.48 }
        );
        audioCaptionBus.emit({
          label: `Medium Net Win (${result.multiplier}×)`,
          detail: 'Layered Rhodes fanfare + shimmer',
          category: CAPTION_CATEGORIES.WIN,
          soundId: 'winMedium',
          ttlMs: 2600,
          priority: 3,
        });
        return result;

      case REWARD_TIERS.LARGE_WIN:
        this.sfxManager.playLayered(
          [
            { poolName: 'winLarge', volume: 1.0 },
            { poolName: 'celebrationBurst', volume: 0.72, delaySec: 0.12 },
            { poolName: 'goldSparkle', volume: 0.65, delaySec: 0.45 },
          ],
          { duckMusicMs: 3200, duckDepth: 0.28 }
        );
        audioCaptionBus.emit({
          label: `Large Net Win (${result.multiplier}×)`,
          detail: 'Full celebration fanfare',
          category: CAPTION_CATEGORIES.WIN,
          soundId: 'winLarge',
          ttlMs: 3200,
          priority: 4,
        });
        return result;

      case REWARD_TIERS.MAJOR_JACKPOT: {
        const tierKey = String(result.jackpotTier || 'major').toLowerCase();
        const jpPoolMap = {
          mini: 'jackpotMini',
          minor: 'jackpotMinor',
          major: 'jackpotMajor',
          grand: 'jackpotGrand',
        };
        const jpPool = jpPoolMap[tierKey] || 'jackpotMajor';
        const isTopTier = tierKey === 'major' || tierKey === 'grand';

        if (isTopTier) {
          this.musicManager?.setMode('jackpot', { fadeSec: 0.45 });
        } else {
          this.musicManager?.duckFor(2600, 0.25);
        }

        const layers = [{ poolName: jpPool, volume: 1.0 }];
        if (tierKey === 'minor' || isTopTier) {
          layers.push({ poolName: 'celebrationBurst', volume: tierKey === 'grand' ? 0.85 : 0.72, delaySec: 0.3 });
        }
        layers.push({ poolName: 'goldSparkle', volume: 0.72, delaySec: isTopTier ? 0.8 : 0.45 });
        this.sfxManager.playLayered(layers);

        audioCaptionBus.emit({
          label: `${tierKey.toUpperCase()} JACKPOT CONFIRMED`,
          detail: isTopTier ? 'Royal orchestral jackpot suite' : 'Tiered jackpot fanfare',
          category: CAPTION_CATEGORIES.JACKPOT,
          soundId: jpPool,
          ttlMs: 4200,
          priority: 5,
        });
        return result;
      }

      default:
        return result;
    }
  }

  /** Dedicated cues for non-spin reward categories (Phase 3C & 3D). */
  playMultiplierActivated(multiplier = 2) {
    const rate = Math.min(1.25, 0.96 + Math.min(10, multiplier) * 0.025);
    audioCaptionBus.emit({
      label: `Multiplier Active (${multiplier}×)`,
      detail: 'Ascending harmonic accent',
      category: CAPTION_CATEGORIES.BONUS,
      soundId: 'multiplierActivate',
      ttlMs: 2200,
      priority: 3,
    });
    return this.sfxManager.play('multiplierActivate', { volume: 0.92, playbackRate: rate });
  }

  playAchievementUnlocked() {
    audioCaptionBus.emit({
      label: 'Achievement Unlocked',
      detail: 'Milestone chord fanfare',
      category: CAPTION_CATEGORIES.ACHIEVEMENT,
      soundId: 'achievementUnlocked',
      ttlMs: 2800,
      priority: 3,
    });
    return this.sfxManager.play('achievementUnlocked', {
      volume: 0.95,
      duckMusicMs: 1500,
      duckDepth: 0.52,
    });
  }

  playCollectionCompleted() {
    this.sfxManager.playLayered(
      [
        { poolName: 'collectionCompleted', volume: 1.0 },
        { poolName: 'goldSparkle', volume: 0.65, delaySec: 0.35 },
      ],
      { duckMusicMs: 2200, duckDepth: 0.38 }
    );
    audioCaptionBus.emit({
      label: 'Collection Completed',
      detail: 'Royal completion fanfare',
      category: CAPTION_CATEGORIES.ACHIEVEMENT,
      soundId: 'collectionCompleted',
      ttlMs: 3000,
      priority: 4,
    });
  }

  playSpecialEventCompleted() {
    this.sfxManager.playLayered(
      [
        { poolName: 'specialEventCompleted', volume: 1.0 },
        { poolName: 'metallicChime', volume: 0.6, delaySec: 0.28 },
      ],
      { duckMusicMs: 2200, duckDepth: 0.35 }
    );
    audioCaptionBus.emit({
      label: 'Bonus Round Complete',
      detail: 'Closing horn & chime resolution',
      category: CAPTION_CATEGORIES.BONUS,
      soundId: 'specialEventCompleted',
      ttlMs: 2800,
      priority: 3,
    });
  }

  playCoinCollect(progress = 0) {
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
    const playbackRate = 0.92 + clamped * 0.28;
    return this.sfxManager.play('coinCollect', {
      volume: 0.75,
      playbackRate,
      cooldownMs: 46,
    });
  }

  playRewardReveal() {
    return this.sfxManager.play('rewardReveal', { volume: 0.9 });
  }

  playGoldSparkle() {
    return this.sfxManager.play('goldSparkle', { volume: 0.78 });
  }

  playMetallicChime() {
    return this.sfxManager.play('metallicChime', { volume: 0.82 });
  }
}
