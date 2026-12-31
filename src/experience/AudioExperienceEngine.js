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
import { audioManager } from '../audio/AudioManager.js';
import { playerPreferenceManager } from './PlayerPreferenceManager.js';

class AudioExperienceEngine {
  constructor() {
    this._unsubscribePrefs = null;
    this._unsubscribeAudioVol = null;
    this._syncing = false;
  }

  init() {
    const prefs = playerPreferenceManager.getPrefs();
    this._applyPrefs(prefs);
    if (!this._unsubscribePrefs) {
      this._unsubscribePrefs = playerPreferenceManager.subscribe((next) => {
        this._applyPrefs(next);
      });
    }
    // Keep ExperienceSettingsModal sliders aligned when user adjusts AudioSettingsPanel
    if (!this._unsubscribeAudioVol) {
      this._unsubscribeAudioVol = audioManager.volume.subscribe((volState) => {
        if (this._syncing) return;
        this._syncing = true;
        try {
          const cur = playerPreferenceManager.getPrefs();
          const mappedMusic = Math.min(0.6, Number((volState.musicVolume * 0.6).toFixed(2)));
          if (
            Math.abs(cur.sfxVolume - volState.sfxVolume) > 0.02 ||
            cur.sfxMuted !== (volState.masterMuted || volState.sfxMuted) ||
            cur.musicMuted !== (volState.masterMuted || volState.musicMuted) ||
            Math.abs(cur.musicVolume - mappedMusic) > 0.03
          ) {
            playerPreferenceManager.update({
              sfxVolume: volState.sfxVolume,
              sfxMuted: Boolean(volState.masterMuted || volState.sfxMuted),
              musicVolume: mappedMusic,
              musicMuted: Boolean(volState.masterMuted || volState.musicMuted),
            });
          }
        } catch (_) {}
        this._syncing = false;
      });
    }
  }

  _applyPrefs(prefs) {
    if (this._syncing) return;
    this._syncing = true;
    try {
      // Bridge unified Experience preferences into centralized AudioManager.volume
      const curVol = audioManager.volume.getState();
      if (Math.abs(curVol.sfxVolume - prefs.sfxVolume) > 0.01) {
        audioManager.volume.setSfxVolume(prefs.sfxVolume);
      }
      if (curVol.sfxMuted !== Boolean(prefs.sfxMuted)) {
        audioManager.volume.setSfxMuted(Boolean(prefs.sfxMuted));
      }
      const normMusic = Math.max(0, Math.min(1, Number((prefs.musicVolume / 0.6).toFixed(3))));
      if (Math.abs(curVol.musicVolume - normMusic) > 0.02) {
        audioManager.volume.setMusicVolume(normMusic);
      }
      if (curVol.musicMuted !== Boolean(prefs.musicMuted)) {
        audioManager.volume.setMusicMuted(Boolean(prefs.musicMuted));
      }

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
    } finally {
      this._syncing = false;
    }
  }

  onSpinStart() {
    // Primary spin audio is handled cleanly by AudioManager.spin (avoid duplicate synth clashes)
  }

  onOutcome(outcomeType, { isBig = false } = {}) {
    // Primary outcome & anti-LDW audio is handled once by AudioManager.rewards.playOutcome();
    // only coordinate ambient music ducking here to prevent double-triggered high-pitched synths.
    if (outcomeType === 'net_win' && isBig) {
      ambientMusicEngine.duck?.(true);
    } else if (outcomeType === 'bonus') {
      ambientMusicEngine.duck?.(true);
    }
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
