// ============================================================================
// SPIN AUDIO CONTROLLER (EVENT-SYNCHRONIZED REEL AUDIO SEQUENCING)
// ============================================================================
// Synchronizes every spin stage directly with actual PhaserReelEngine events:
//  1. Spin button press -> spinClick variation
//  2. Spin initiation -> spinInit + reelAccel + looping silky reelSpinLoop
//  3. Reel 0..4 stops -> stereo-panned pentatonic reelStop (0..4) + special symbol accent
//  4. Slam stop / Final reel settles -> immediately fades out reelSpinLoop
// ============================================================================

const REEL_STEREO_PAN = [-0.42, -0.21, 0, 0.21, 0.42];

export class SpinAudioController {
  constructor({ sfxManager }) {
    this.sfxManager = sfxManager;
    this.isSpinLoopActive = false;
    this.stoppedReelsCount = 0;
    this.spinSequenceLog = [];
  }

  _record(event, detail = {}) {
    this.spinSequenceLog.push({ event, ...detail, ts: Date.now() });
    if (this.spinSequenceLog.length > 32) {
      this.spinSequenceLog.shift();
    }
  }

  /** Step 1: Player clicks SPIN button. */
  onSpinPressed() {
    this._record('spin_pressed');
    return this.sfxManager.play('spinClick', { volume: 0.92 });
  }

  /** Step 2-4: Spin confirmed & reels begin moving. */
  onSpinInitiated({ isTurbo = false } = {}) {
    this.stoppedReelsCount = 0;
    this._record('spin_initiated', { isTurbo });

    this.sfxManager.play('spinInit', { volume: 0.95 });
    if (!isTurbo) {
      this.sfxManager.play('reelAccel', { volume: 0.72, delaySec: 0.04 });
    }

    // Start silky continuous reel spin loop
    const started = this.sfxManager.startLoop('reel_spin', 'reelSpinLoop', {
      volume: isTurbo ? 0.55 : 0.72,
      fadeInSec: isTurbo ? 0.04 : 0.09,
      playbackRate: isTurbo ? 1.18 : 1.0,
    });
    this.isSpinLoopActive = started;
  }

  /** Step 5-9: Individual reel locks into final position. */
  onReelStopped(colIndex = 0, { hasSpecial = false, hasSpecialSlam = false, hitOrder = 1 } = {}) {
    const safeCol = Math.max(0, Math.min(4, Number(colIndex) || 0));
    const pan = REEL_STEREO_PAN[safeCol] ?? 0;
    this.stoppedReelsCount++;
    this._record('reel_stopped', { colIndex: safeCol, hasSpecial, hasSpecialSlam });

    // Column-aligned pentatonic reel-stop variation with subtle stereo positioning
    this.sfxManager.play('reelStop', {
      variationIndex: safeCol,
      pan,
      volume: 0.95,
      cooldownMs: 18,
      cooldownKey: `reelStop_col_${safeCol}`,
    });

    // Crystalline gold bell accent for Scatter / Wild / Guardian Awakener symbols
    if (hasSpecial || hasSpecialSlam) {
      const specialIdx = Math.max(0, Math.min(2, (hitOrder || 1) - 1));
      this.sfxManager.play('symbolLandSpecial', {
        variationIndex: specialIdx,
        pan: pan * 0.75,
        volume: hasSpecialSlam ? 1.0 : 0.78,
        cooldownMs: 30,
      });
    }

    // Final reel (index 4) immediately fades out continuous reel movement bed
    if (safeCol >= 4) {
      this.stopSpinLoop(0.04);
    }
  }

  /** Slam stop (Spacebar / tap while spinning): immediately halts spin loop. */
  onSlamStop() {
    this._record('slam_stop');
    this.stopSpinLoop(0.02);
    return this.sfxManager.play('reelStop', { variationIndex: 2, volume: 1.0, cooldownMs: 40 });
  }

  /** Step 10-11: All reels settled; guarantees reel movement loop is stopped before outcome reveal. */
  onAllReelsStopped() {
    this._record('all_reels_stopped');
    this.stopSpinLoop(0.035);
  }

  stopSpinLoop(fadeOutSec = 0.035) {
    this.isSpinLoopActive = false;
    this.sfxManager.stopLoop('reel_spin', fadeOutSec);
  }

  stopAll() {
    this.stopSpinLoop(0.02);
  }
}
