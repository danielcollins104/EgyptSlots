// ============================================================================
// AUDIO EXPERIENCE ENGINE (`src/experience/AudioExperienceEngine.js`)
// ============================================================================
// Coordinates Web Audio SFX (`soundEngine`) and background flow music
// (`ambientMusicEngine`) from unified experience events, enforcing:
// 1. Acoustic honesty on Losses Disguised as Wins (LDW): partial returns
//    (0 < win < bet) play a calm neutral chime, never celebratory win fanfare.
// 2. Zero post-spin near-miss riser hype.
// 3. Automatic ambient music ducking during Big Wins and Bonus celebrations.
// ============================================================================

import { soundEngine } from '../audio/soundEngine.js';
import { ambientMusicEngine } from '../audio/ambientMusicEngine.js';
import { playerPreferenceManager } from './PlayerPreferenceManager.js';

class AudioExperienceEngine {
  constructor() {
    this._unsubscribePrefs = null;
  }

  init() {
    const prefs = playerPreferenceManager.getPrefs();
    this._applyPrefs(prefs);
    if (!this._unsubscribePrefs) {
      this._unsubscribePrefs = playerPreferenceManager.subscribe((next) => {
        this._applyPrefs(next);
      });
    }
  }

  _applyPrefs(prefs) {
    soundEngine.setMuted(Boolean(prefs.sfxMuted));
    if (soundEngine.masterGain && soundEngine.ctx) {
      try {
        soundEngine.masterGain.gain.setTargetAtTime(
          prefs.sfxMuted ? 0 : prefs.sfxVolume,
          soundEngine.ctx.currentTime,
          0.03
        );
      } catch {
        // Ignore in headless tests
      }
    }
    ambientMusicEngine.setVolume?.(prefs.musicVolume);
    if (prefs.musicMuted !== ambientMusicEngine.isMuted) {
      ambientMusicEngine.setMuted?.(Boolean(prefs.musicMuted));
    }
  }

  onSpinStart() {
    soundEngine.playSpinStart?.();
  }

  onOutcome(outcomeType, { isBig = false } = {}) {
    if (outcomeType === 'partial_return') {
      // Dixon et al. (2013): Do NOT play celebratory win audio for a net loss!
      soundEngine.playButtonClick?.(380);
      return;
    }
    if (outcomeType === 'net_win') {
      if (isBig) {
        ambientMusicEngine.duck?.(true);
        soundEngine.playWinCelebration?.(true);
      } else {
        soundEngine.playWin?.(false);
      }
      return;
    }
    if (outcomeType === 'bonus') {
      ambientMusicEngine.duck?.(true);
      soundEngine.playBonusTrigger?.();
      return;
    }
    // outcomeType === 'no_win': intentionally calm, no deceptive near-miss riser
  }

  onCelebrationEnd() {
    ambientMusicEngine.duck?.(false);
  }

  onGoalReached() {
    // Gentle, consonant milestone chime
    soundEngine.playFlowStreak?.(3);
  }
}

export const audioExperienceEngine = new AudioExperienceEngine();
