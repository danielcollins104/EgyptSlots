// ============================================================================
// AMBIENT CASINO AUDIO CONTROLLER (LUXURY LOUNGE ROOM TONE)
// ============================================================================
// Plays the subtle seamless luxury casino floor ambience bed on an independent
// gain bus governed by VolumeController's ambienceVolume & ambienceMuted.
// Never forces playback when muted, ducks gently during major celebrations,
// and suspends cleanly on background tab hide.
// ============================================================================

import { AMBIENCE_TRACK, MIX_BUS_GAINS } from './audioManifest.js';

export class AmbientAudioController {
  constructor({ volumeController, assetLoader }) {
    this.volumeController = volumeController;
    this.assetLoader = assetLoader;
    this.ctx = null;
    this.busGain = null;
    this.source = null;
    this.isRunning = false;
    this.isDucked = false;
    this._loadPending = false;
  }

  attachContext(ctx) {
    if (!ctx || this.ctx === ctx) return;
    this.ctx = ctx;
    try {
      const now = ctx.currentTime || 0;
      this.busGain = ctx.createGain();
      this.busGain.gain.setValueAtTime(0.0001, now);
      this.busGain.connect(ctx.destination);
    } catch (_) {
      this.busGain = null;
    }
    this.syncVolumes();
  }

  _getTargetGain() {
    const eff = this.volumeController.getEffectiveAmbienceGain();
    if (eff <= 0.0001) return 0;
    // Calibrated around -24 dB relative luxury lounge room tone
    const base = eff * (MIX_BUS_GAINS.ambience * 2.2);
    return this.isDucked ? base * 0.25 : base;
  }

  start() {
    const target = this._getTargetGain();
    if (target <= 0.0001 || this.isRunning || !this.ctx || !this.busGain) return;

    const cached = this.assetLoader?.getBuffer(AMBIENCE_TRACK.src);
    if (cached) {
      this._startBuffer(cached);
    } else if (!this._loadPending && this.assetLoader) {
      this._loadPending = true;
      this.assetLoader.load(AMBIENCE_TRACK.src).then((buf) => {
        this._loadPending = false;
        if (buf && !this.isRunning && this._getTargetGain() > 0.0001) {
          this._startBuffer(buf);
        }
      });
    }
  }

  _startBuffer(buffer) {
    if (!this.ctx || !this.busGain || this.isRunning) return;
    try {
      const now = this.ctx.currentTime || 0;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(this.busGain);
      src.start(now);
      this.source = src;
      this.isRunning = true;

      this.busGain.gain.cancelScheduledValues?.(now);
      this.busGain.gain.setValueAtTime(0.0001, now);
      this.busGain.gain.linearRampToValueAtTime(Math.max(0.0001, this._getTargetGain()), now + 1.2);
    } catch (_) {
      this.isRunning = false;
    }
  }

  stop(fadeSec = 0.25) {
    if (!this.isRunning || !this.source) return;
    const src = this.source;
    this.source = null;
    this.isRunning = false;
    try {
      const now = this.ctx?.currentTime || 0;
      const dur = Math.max(0.03, fadeSec);
      if (this.busGain && this.ctx) {
        this.busGain.gain.cancelScheduledValues?.(now);
        this.busGain.gain.setValueAtTime(Math.max(0.0001, this.busGain.gain.value || 0.05), now);
        this.busGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      }
      src.stop(now + dur + 0.015);
    } catch (_) {}
    setTimeout(() => {
      try {
        src.disconnect?.();
      } catch (_) {}
    }, Math.ceil(fadeSec * 1000) + 50);
  }

  setDucked(ducked) {
    this.isDucked = Boolean(ducked);
    this.syncVolumes();
  }

  syncVolumes() {
    const target = this._getTargetGain();
    if (target <= 0.0001) {
      this.stop(0.12);
      return;
    }
    if (!this.isRunning && this.ctx && this.ctx.state === 'running') {
      this.start();
    }
    if (this.busGain && this.ctx) {
      const now = this.ctx.currentTime || 0;
      try {
        if (typeof this.busGain.gain.setTargetAtTime === 'function') {
          this.busGain.gain.setTargetAtTime(target, now, 0.12);
        } else {
          this.busGain.gain.setValueAtTime(target, now);
        }
      } catch (_) {}
    }
  }

  destroy() {
    this.stop(0.05);
    try {
      this.busGain?.disconnect?.();
    } catch (_) {}
    this.busGain = null;
  }
}
