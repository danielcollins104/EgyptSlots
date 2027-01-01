// ============================================================================
// PSYCHOACOUSTIC FLOW & DOPAMINE REWARD PREDICTION ERROR (RPE) SOUND ENGINE
// ============================================================================
// Grounded in empirical neuroscience and behavioral gaming studies:
// 1. University of Waterloo Slot Acoustic Studies (Dixon, Harrigan et al., 2010-2019):
//    Consonant major-scale intervals (5:4 Major 3rds, 3:2 Perfect 5ths, 2:1 Octaves)
//    increase psychological arousal and enjoyment while dissonant/sawtooth waveforms
//    cause rapid listener fatigue and session termination.
// 2. "The Machine Zone" & Extended Flow State (Natasha Dow Schüll, MIT Press):
//    Repetitive core actions (Spin Start, Reel Landings, Instant Slam-Stop) must be
//    warm, dampened, low-frequency (< 450 Hz) tactile velvet/marimba pulses with zero
//    harsh high-frequency transients or pitch-bent screeches so players enter effortless
//    cognitive flow across hundreds of desktop or mobile spins.
// 3. Dopamine & Reward Prediction Error (Schultz, 2016; Salimpoor et al., McGill):
//    Dopamine release in the nucleus accumbens peaks when auditory cues cleanly
//    distinguish neutral spins (quiet velvet landings) from true anticipation (warm
//    harmonic chord swells) and proportional C-Major Pentatonic / Solfeggio (528 Hz)
//    harp-celesta reward resolutions.
// 4. Master Acoustic Protection & Zero-Leak Architecture:
//    Every synthesized voice passes through a Master Warmth Low-Pass Filter (3.2 kHz)
//    and Soft-Knee Dynamics Limiter, with per-cue cooldowns to prevent overlapping
//    audio collisions, and automatic node disconnection on completion.
// ============================================================================

import { tactileImpact } from '../plugins/tactileImpactPlugin.js';

// Pure C-Major / Solfeggio Harmonic Pentatonic Frequencies (Hz)
const HARMONIC_SCALE = {
  C2: 65.41,
  G2: 98.00,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  G3: 196.00,
  A3: 220.00,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.00,
  A4: 440.00,
  B4: 493.88,
  C5: 523.25,
  SOLFEGGIO_528: 528.00,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.00,
  B5: 987.77,
  C6: 1046.50,
  D6: 1174.66,
  E6: 1318.51,
  G6: 1567.98,
};

// Ascending velvet marimba reel-landing pitches (C3 Pentatonic)
const REEL_STOP_BASS = [
  HARMONIC_SCALE.C3,
  HARMONIC_SCALE.D3,
  HARMONIC_SCALE.E3,
  HARMONIC_SCALE.G3,
  HARMONIC_SCALE.A3,
];

// Warm mid-register harmonic bell notes when a special symbol lands (never shrill/high-pitched)
const REEL_SPECIAL_BELL = [
  HARMONIC_SCALE.C4,
  HARMONIC_SCALE.D4,
  HARMONIC_SCALE.E4,
  HARMONIC_SCALE.G4,
  HARMONIC_SCALE.A4,
];

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterFilter = null;
    this.masterCompressor = null;
    this.muted = false;
    this.ambientGain = null;
    this.ambientOscs = [];
    this.ambientStarted = true; // Prevent synthetic continuous drone
    this.lastTickMs = 0;
    this.lastResumeAttemptMs = 0;

    // Anti-clash cooldown registry (prevents overlapping sound walls on desktop/mobile)
    this.cooldowns = {};
    this.sfxPool = new Map();

    // Dedicated cancellable anticipation voice bus (Huron ITPRA / Salimpoor dual-phase)
    // Allows instant 25ms crossfade abort on Slam-Stop, Mute, or Reel Resolution
    this.anticipationBusGain = null;
    this.activeAnticipationNodes = new Set();
    this.activeAnticipationStage = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        } else if (!document.hidden && this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  init() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this._setupMasterBus();
      }
    }
    if (this.ctx && !this.masterGain) {
      this._setupMasterBus();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastResumeAttemptMs > 400) {
        this.lastResumeAttemptMs = nowMs;
        this.ctx.resume().catch(() => {});
      }
    }
  }

  _setupMasterBus() {
    if (!this.ctx || this.masterGain) return;
    try {
      const now = this.ctx.currentTime;

      // 1. Master Deep Warmth Filter: Rolls off frequencies above 1.1 kHz
      //    so zero high-pitched or twangy transients ever reach speakers or headphones
      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.setValueAtTime(1100, now);
      this.masterFilter.Q.setValueAtTime(0.6, now);

      // 2. Soft-Knee Psychoacoustic Dynamics Limiter:
      //    Guarantees consistent, velvety loudness even during multi-line wins
      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.setValueAtTime(-16, now);
      this.masterCompressor.knee.setValueAtTime(18, now);
      this.masterCompressor.ratio.setValueAtTime(6, now);
      this.masterCompressor.attack.setValueAtTime(0.005, now);
      this.masterCompressor.release.setValueAtTime(0.18, now);

      // 3. Master Output Gain
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.82, now);

      this.masterFilter.connect(this.masterCompressor);
      this.masterCompressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    } catch (_) {
      // Fallback if mock AudioContext in tests lacks compressor/filter
      this.masterGain = null;
    }
  }

  _canPlay(cueId, minIntervalMs = 80) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.cooldowns[cueId] || 0;
    if (now - last < minIntervalMs) {
      return false;
    }
    const keys = Object.keys(this.cooldowns);
    if (keys.length > 64) {
      this.cooldowns = {};
    }
    this.cooldowns[cueId] = now;
    return true;
  }

  // Auto-disconnects audio nodes from the audio graph upon playback finish
  // to eliminate memory leaks and DSP overload during extended flow sessions
  playVoice(nodes, durationSeconds = 0.5) {
    if (!this.ctx) return;
    const terminalNode = nodes[nodes.length - 1];
    const targetBus = this.masterFilter || this.ctx.destination;
    if (terminalNode && typeof terminalNode.connect === 'function' && targetBus) {
      try {
        terminalNode.connect(targetBus);
      } catch (_) {}
    }
    let cleanedUp = false;
    let fallbackTimer = null;
    const disconnectAll = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      for (let i = 0; i < nodes.length; i++) {
        try {
          const n = nodes[i];
          if (!n) continue;
          if ('onended' in n) n.onended = null;
          if (typeof n.disconnect === 'function') n.disconnect();
        } catch (_) {}
      }
    };
    const osc = nodes.find((n) => n && typeof n.stop === 'function');
    if (osc && 'onended' in osc && this.ctx.state === 'running') {
      osc.onended = disconnectAll;
    } else {
      const fallbackMs = Math.max(60, Math.ceil(durationSeconds * 1000) + 100);
      fallbackTimer = setTimeout(disconnectAll, fallbackMs);
    }
  }

  // Helper to synthesize a warm, consonant marimba / harp / celesta note with soft attack
  _playWarmNote({
    freq = 440,
    startTime = 0,
    duration = 0.28,
    peakGain = 0.08,
    type = 'sine',
    endFreq = null,
    filterCutoff = 2200,
    attackSec = 0.01,
  }) {
    if (!this.ctx || this.ctx.state === 'closed') return;
    // Skip piling up WebAudio nodes if context is still suspended outside an active unlock gesture
    if (this.ctx.state === 'suspended') {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastResumeAttemptMs > 80) return;
    }
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    // Strictly pure sine waveform (eliminates triangle/sawtooth nasal twang)
    const effectiveType = 'sine';
    // Octave-fold any frequency above C5 (524 Hz) down into warm baritone/piano register
    let safeFreq = Number(freq) || 261.63;
    while (safeFreq > 524) safeFreq *= 0.5;
    let safeEndFreq = endFreq && endFreq > 20 ? Number(endFreq) : null;
    if (safeEndFreq) {
      while (safeEndFreq > 524) safeEndFreq *= 0.5;
    }
    const safeCutoff = Math.min(1150, filterCutoff);
    const maxFreq = safeEndFreq && safeEndFreq > safeFreq ? safeEndFreq : safeFreq;
    const needsFilter = safeCutoff < maxFreq * 1.4;

    // Strictly stationary frequency (zero pitch-gliding / exponentialRamp 'twang' or 'boing')
    osc.type = effectiveType;
    osc.frequency.setValueAtTime(safeFreq, startTime);

    // Soft linear attack eliminates digital speaker click transients
    gain.gain.setValueAtTime(0.0005, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attackSec, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    if (needsFilter) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(safeCutoff, startTime);
      osc.connect(filter);
      filter.connect(gain);
      this.playVoice([osc, filter, gain], (startTime - this.ctx.currentTime) + duration + 0.03);
    } else {
      osc.connect(gain);
      this.playVoice([osc, gain], (startTime - this.ctx.currentTime) + duration + 0.03);
    }

    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  stopAmbientDrone() {
    try {
      if (this.ambientOscs && this.ambientOscs.length > 0) {
        this.ambientOscs.forEach((osc) => {
          try {
            osc.stop();
            osc.disconnect();
          } catch (_) {}
        });
        this.ambientOscs = [];
      }
      if (this.ambientGain) {
        try {
          this.ambientGain.disconnect();
        } catch (_) {}
        this.ambientGain = null;
      }
    } catch (_) {}
  }

  startAmbientDrone() {
    this.stopAmbientDrone();
  }

  setMuted(muted) {
    this.muted = muted;
    tactileImpact.setMuted(muted);
    if (muted) {
      this.stopAnticipationRiser({ resolve: 'abort' });
      this.stopAmbientDrone();
    }
  }

  triggerHaptics(pattern = [40, 50, 60]) {
    tactileImpact.triggerPattern(pattern);
  }

  playButtonClick(pitch = 520) {
    if (this.muted || !this._canPlay('buttonClick', 40)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onButtonClick();
    const now = this.ctx.currentTime;

    // Soft warm low-register leather/wood tap (stationary pitch, zero high-pitch twang)
    const baseFreq = Math.min(220, Math.max(155, pitch * 0.34));
    this._playWarmNote({
      freq: baseFreq,
      startTime: now,
      duration: 0.036,
      peakGain: 0.04,
      type: 'sine',
      filterCutoff: 480,
      attackSec: 0.005,
    });
  }

  playButtonHover() {
    // Intentionally silent to preserve acoustic serenity when moving mouse on desktop
    return;
  }

  /**
   * SPIN INITIATION ("The Machine Zone" Entry Cue)
   * Designed specifically to eliminate desktop spin annoyance:
   * Uses a whisper-soft, cushioned low-end velvet pulse (72 Hz -> 40 Hz) paired
   * with a barely-audible C-Major harmonic breath (C4 261.63 Hz -> G4 392 Hz).
   * Zero clicks, zero buzz, zero high-frequency sharpness.
   */
  playSpinStart() {
    if (this.muted || !this._canPlay('spinStart', 90)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onSpinStart();
    const now = this.ctx.currentTime;

    // 1. Cushioned velvet sub-bass pulse (tactile, warm, non-intrusive)
    this._playWarmNote({
      freq: 74,
      endFreq: 41,
      startTime: now,
      duration: 0.085,
      peakGain: 0.09,
      type: 'sine',
      filterCutoff: 150,
      attackSec: 0.008,
    });

    // 2. Subtle C-Major harmonic silk breath (C4 -> G4 Perfect 5th whisper)
    this._playWarmNote({
      freq: HARMONIC_SCALE.C4,
      endFreq: HARMONIC_SCALE.G4,
      startTime: now + 0.005,
      duration: 0.09,
      peakGain: 0.022,
      type: 'sine',
      filterCutoff: 650,
      attackSec: 0.015,
    });
  }

  /**
   * FLOW STREAK HARMONIC REINFORCEMENT
   * Gentle Solfeggio / C-Major Maj9 chord whisper that subtly rewards rhythm
   * without interrupting concentration.
   */
  playFlowStreak(streak = 1) {
    if (this.muted || !this._canPlay('flowStreak', 600)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onFlowStreak();
    const now = this.ctx.currentTime;

    // Pure C-Major9 / Solfeggio intervals that step gently through octaves
    const chord = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      streak >= 5 ? HARMONIC_SCALE.D5 : HARMONIC_SCALE.C5,
    ];

    chord.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: now + idx * 0.038,
        duration: 0.28,
        peakGain: 0.038,
        type: 'sine',
        filterCutoff: 1200,
        attackSec: 0.014,
      });
    });
  }

  /**
   * INSTANT SLAM STOP (Spacebar / Quick-Stop on Desktop)
   * Replaced harsh 880 Hz sawtooth buzz with a warm, dampened low-frequency
   * velvet lock and a soft C5 harmonic bell.
   */
  playSlamStop() {
    this.stopAnticipationRiser({ resolve: 'abort' });
    if (this.muted || !this._canPlay('slamStop', 100)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onSlamStop();
    const now = this.ctx.currentTime;

    // 1. Warm cushioned low-end mechanical settle (no sawtooth buzz!)
    this._playWarmNote({
      freq: 98,
      endFreq: 42,
      startTime: now,
      duration: 0.14,
      peakGain: 0.12,
      type: 'sine',
      filterCutoff: 210,
      attackSec: 0.006,
    });

    // 2. Soft C-Major Pentatonic woodblock resonance (G3)
    this._playWarmNote({
      freq: HARMONIC_SCALE.G3,
      endFreq: HARMONIC_SCALE.C3,
      startTime: now + 0.005,
      duration: 0.08,
      peakGain: 0.055,
      type: 'triangle',
      filterCutoff: 420,
      attackSec: 0.006,
    });

    // 3. Gentle C5 crystal overtone
    this._playWarmNote({
      freq: HARMONIC_SCALE.C5,
      startTime: now + 0.012,
      duration: 0.20,
      peakGain: 0.035,
      type: 'sine',
      filterCutoff: 1400,
      attackSec: 0.01,
    });
  }

  /**
   * Routes a warm voice into the cancellable anticipation sub-bus so Slam-Stop,
   * Mute, or Reel Lock-In can smoothly ramp down & disconnect all scheduled tension
   * oscillators in ~25ms with zero phantom audio bleed.
   */
  _playAnticipationVoice({
    freq = 440,
    startTime = 0,
    duration = 0.28,
    peakGain = 0.08,
    type = 'sine',
    endFreq = null,
    filterCutoff = 2200,
    attackSec = 0.01,
    busGain = null,
  }) {
    if (!this.ctx || this.ctx.state === 'closed' || !busGain) return;
    if (this.ctx.state === 'suspended') {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastResumeAttemptMs > 80) return;
    }
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const effectiveType = 'sine';
    let safeFreq = Number(freq) || 261.63;
    while (safeFreq > 440) safeFreq *= 0.5;
    let safeEndFreq = endFreq && endFreq > 20 ? Number(endFreq) : null;
    if (safeEndFreq) {
      while (safeEndFreq > 440) safeEndFreq *= 0.5;
    }
    const safeCutoff = Math.min(900, filterCutoff);
    const maxFreq = safeEndFreq && safeEndFreq > safeFreq ? safeEndFreq : safeFreq;
    const needsFilter = safeCutoff < maxFreq * 1.4;

    // Strictly stationary frequency (zero pitch-gliding / exponentialRamp 'twang' or 'boing')
    osc.type = effectiveType;
    osc.frequency.setValueAtTime(safeFreq, startTime);

    gain.gain.setValueAtTime(0.0005, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attackSec, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    const nodes = needsFilter ? [osc, this.ctx.createBiquadFilter(), gain] : [osc, gain];
    if (needsFilter) {
      const filter = nodes[1];
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(safeCutoff, startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    try {
      gain.connect(busGain);
    } catch (_) {}

    const entry = { osc, nodes, cleaned: false };
    this.activeAnticipationNodes.add(entry);

    const cleanup = () => {
      if (entry.cleaned) return;
      entry.cleaned = true;
      this.activeAnticipationNodes.delete(entry);
      for (let i = 0; i < nodes.length; i++) {
        try {
          const n = nodes[i];
          if (!n) continue;
          if ('onended' in n) n.onended = null;
          if (typeof n.disconnect === 'function') n.disconnect();
        } catch (_) {}
      }
    };

    if ('onended' in osc && this.ctx.state === 'running') {
      osc.onended = cleanup;
    } else {
      const ms = Math.max(60, Math.ceil(((startTime - this.ctx.currentTime) + duration) * 1000) + 100);
      setTimeout(cleanup, ms);
    }

    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  /**
   * Immediately cancels any active anticipation riser voices with a click-free 25ms
   * fade and optionally plays the matching Huron/Salimpoor resolution cue:
   *  - 'hit'   : Consonant C-Major / Solfeggio 528Hz harmonic bloom
   *  - 'miss'  : Soft, grounded 220ms neutral exhale (zero fake hype / zero harsh buzzer)
   *  - 'abort' : Silent instant fade (e.g. Slam-Stop or Mute)
   */
  stopAnticipationRiser({ resolve = 'abort' } = {}) {
    const hadActive =
      Boolean(this.anticipationBusGain) ||
      this.activeAnticipationNodes.size > 0 ||
      this.activeAnticipationStage > 0;

    if (this.ctx && this.anticipationBusGain) {
      const bus = this.anticipationBusGain;
      this.anticipationBusGain = null;
      try {
        const now = this.ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0005, bus.gain.value || 1), now);
        bus.gain.exponentialRampToValueAtTime(0.0005, now + 0.025);
        setTimeout(() => {
          try {
            bus.disconnect();
          } catch (_) {}
        }, 45);
      } catch (_) {
        try {
          bus.disconnect();
        } catch (__) {}
      }
    }

    if (this.activeAnticipationNodes.size > 0) {
      const snapshot = Array.from(this.activeAnticipationNodes);
      this.activeAnticipationNodes.clear();
      const stopAt = this.ctx ? this.ctx.currentTime + 0.03 : 0;
      snapshot.forEach((entry) => {
        if (entry.cleaned) return;
        entry.cleaned = true;
        try {
          if (entry.osc && typeof entry.osc.stop === 'function') {
            entry.osc.stop(stopAt);
          }
        } catch (_) {}
        setTimeout(() => {
          for (let i = 0; i < entry.nodes.length; i++) {
            try {
              const n = entry.nodes[i];
              if (n && typeof n.disconnect === 'function') n.disconnect();
            } catch (_) {}
          }
        }, 45);
      });
    }

    this.activeAnticipationStage = 0;

    if (hadActive && !this.muted) {
      if (resolve === 'hit') {
        this.playAnticipationResolutionBloom();
      } else if (resolve === 'miss') {
        this.playAnticipationExhale();
      }
    }

    return hadActive;
  }

  /**
   * TIER-1 AMBIENT SHIMMER (Goal-Gradient / 3-of-a-Kind Micro-Cue)
   * Brief, whisper-soft C-Maj9 harmonic shimmer signaling proximity without loud drama.
   */
  playMicroAnticipationShimmer() {
    if (this.muted || !this._canPlay('microShimmer', 550)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [HARMONIC_SCALE.C5, HARMONIC_SCALE.G5, HARMONIC_SCALE.D6];
    notes.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: now + idx * 0.032,
        duration: 0.24,
        peakGain: 0.026 - idx * 0.004,
        type: 'sine',
        filterCutoff: 1900,
        attackSec: 0.018,
      });
    });
  }

  /**
   * POSITIVE RPE RESOLUTION BLOOM (Salimpoor NAcc Release)
   * Instant consonant C-Major / Solfeggio 528Hz harp-celesta release when a live
   * anticipation threat lands its target symbol.
   */
  playAnticipationResolutionBloom() {
    if (this.muted || !this._canPlay('anticipationBloom', 320)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const bloom = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.SOLFEGGIO_528,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.C6,
    ];
    bloom.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: now + idx * 0.024,
        duration: 0.42,
        peakGain: 0.052 + (idx === 3 ? 0.014 : 0),
        type: 'sine',
        filterCutoff: 2600,
        attackSec: 0.01,
      });
    });
  }

  /**
   * CLEAN NEUTRAL EXHALE (Honest Tension Release on Missed Tease)
   * Soft, grounded 220ms downward settle (G4 -> D4) that grants clean cognitive closure
   * when an organic anticipation reel misses — zero deceptive cheer, zero harsh buzzer.
   */
  playAnticipationExhale() {
    // Intentionally silent: avoids the two-pitched downward 'twang' sound on missed teases
    return;
  }

  /**
   * DOPAMINE ANTICIPATION & FINAL-TILE SUSPENSE RISER (Cancellable Bus)
   * Plays an unresolved sus4/dominant tension pad (yearning to resolve to C-Major)
   * + accelerating heartbeat pulse roll. Stage 2 (Apex Reel 5) transposes up a whole tone.
   */
  playAnticipationRiser(durationSec = 1.65, stage = 1) {
    const safeStage = stage >= 2 ? 2 : 1;
    // Allow immediate Stage 1 -> Stage 2 Apex escalation without cooldown block
    const isEscalation = safeStage > this.activeAnticipationStage && this.activeAnticipationStage > 0;
    if (this.muted || (!isEscalation && !this._canPlay('anticipationRiser', 450))) return;
    this.init();
    if (!this.ctx) return;

    // Cleanly fade any prior riser voice before starting the new/escalated stage
    if (this.anticipationBusGain || this.activeAnticipationNodes.size > 0) {
      this.stopAnticipationRiser({ resolve: 'abort' });
    }

    tactileImpact.onAnticipationRiser();
    const now = this.ctx.currentTime;
    const totalSec = Math.max(0.55, Math.min(4.4, Number(durationSec) || 1.65));

    // Create dedicated cancellable sub-bus for this anticipation sequence
    const busGain = this.ctx.createGain();
    busGain.gain.setValueAtTime(1.0, now);
    const targetBus = this.masterFilter || this.ctx.destination;
    if (targetBus && typeof busGain.connect === 'function') {
      try {
        busGain.connect(targetBus);
      } catch (_) {}
    }
    this.anticipationBusGain = busGain;
    this.activeAnticipationStage = safeStage;

    // Whole-tone upward shift on Stage 2 (Apex Reel 5) creates musical heightening
    const stagePitchMul = safeStage === 2 ? 1.12246 : 1.0;

    // 1. Suspended Dominant Tension Pad (G3-C4-F4-D5 -> tonal gravity toward C-Major!)
    const padNotes = [
      HARMONIC_SCALE.G3,
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.F4,
      HARMONIC_SCALE.D5,
    ];
    padNotes.forEach((freq, idx) => {
      this._playAnticipationVoice({
        freq: freq * stagePitchMul,
        endFreq: freq * stagePitchMul * 1.08,
        startTime: now + idx * 0.035,
        duration: totalSec,
        peakGain: (0.048 + idx * 0.01) * (safeStage === 2 ? 1.12 : 1.0),
        type: 'sine',
        filterCutoff: 1550 + safeStage * 220,
        attackSec: totalSec * 0.58,
        busGain,
      });
    });

    // 2. Accelerating Tempo Heartbeat / Drum Roll + Rising Volume & Pitch Crescendo
    const scaleLadder = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.D4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.A4,
      HARMONIC_SCALE.C5,
      HARMONIC_SCALE.D5,
      HARMONIC_SCALE.E5,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.A5,
      HARMONIC_SCALE.C6,
    ];
    let cursor = 0.04;
    let stepIdx = 0;
    while (cursor < totalSec - 0.04 && stepIdx < 48) {
      const progress = Math.min(1, cursor / totalSec);
      const stepInterval = (safeStage === 2 ? 0.118 : 0.135) - progress * 0.082;
      const pulseGain = (0.036 + Math.pow(progress, 1.35) * 0.105) * (safeStage === 2 ? 1.08 : 1.0);
      const noteFreq =
        scaleLadder[Math.min(scaleLadder.length - 1, Math.floor(progress * scaleLadder.length))] *
        stagePitchMul;

      this._playAnticipationVoice({
        freq: (72 + progress * 48) * (safeStage === 2 ? 1.06 : 1.0),
        endFreq: 38,
        startTime: now + cursor,
        duration: Math.max(0.038, stepInterval * 0.82),
        peakGain: pulseGain * 1.12,
        type: 'triangle',
        filterCutoff: 320 + progress * 480,
        attackSec: 0.005,
        busGain,
      });

      this._playAnticipationVoice({
        freq: Math.min(HARMONIC_SCALE.G6, noteFreq),
        startTime: now + cursor,
        duration: Math.max(0.045, stepInterval * 0.9),
        peakGain: pulseGain * 0.74,
        type: 'sine',
        filterCutoff: 1200 + progress * 1400,
        attackSec: 0.006,
        busGain,
      });

      cursor += stepInterval;
      stepIdx++;
    }
  }

  /**
   * HEAVY SPECIAL TILE SLAM IMPACT
   * Triggered when a Scatter, Guardian Awakener Relic, or Expanding Wild slams into place.
   * Delivers a seismic sub-bass stone thud + crisp mechanical lock + ascending harmonic bell.
   */
  playSpecialTileSlam(colIndex = 0, hitOrder = 1) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const safeOrder = Math.max(1, Math.min(4, hitOrder));
    tactileImpact.onSpecialTileSlam(colIndex, safeOrder);
    const now = this.ctx.currentTime;

    // 1. Seismic Sub-Bass Stone Tablet Slam (128 Hz -> 32 Hz punch)
    this._playWarmNote({
      freq: 128 + safeOrder * 10,
      endFreq: 32,
      startTime: now,
      duration: 0.22,
      peakGain: Math.min(0.22, 0.145 + safeOrder * 0.022),
      type: 'sine',
      filterCutoff: 280,
      attackSec: 0.004,
    });

    // 2. Crisp Stone Pillar Anvil Impact Body
    this._playWarmNote({
      freq: HARMONIC_SCALE.G3 * (1 + (safeOrder - 1) * 0.12),
      endFreq: HARMONIC_SCALE.C3,
      startTime: now + 0.004,
      duration: 0.13,
      peakGain: 0.095 + safeOrder * 0.015,
      type: 'triangle',
      filterCutoff: 680,
      attackSec: 0.004,
    });

    // 3. Ascending High-Voltage Harmonic Chime (climbs with hitOrder 1 -> 2 -> 3!)
    const slamBellByOrder = [
      HARMONIC_SCALE.C5,
      HARMONIC_SCALE.E5,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.C6,
    ];
    const bellFreq = slamBellByOrder[safeOrder - 1] || HARMONIC_SCALE.C5;
    this._playWarmNote({
      freq: bellFreq,
      startTime: now + 0.01,
      duration: 0.34,
      peakGain: 0.075 + safeOrder * 0.015,
      type: 'sine',
      filterCutoff: 2200,
      attackSec: 0.008,
    });
  }

  playReelTick(colIndex = 0) {
    // Continuous reel clicking stays silent to maintain hypnotic flow state
    return;
  }

  /**
   * SLOW-MO SUSPENSE TICK ("Watch Every Symbol" Reveal)
   * One audible wooden-clave "tock" per symbol that ticks past during the slow-motion
   * anticipation reveal. Pitch climbs exponentially with each successive tick while the
   * haptic pulse strengthens — mirroring the accelerating-heartbeat riser underneath.
   * Base pitch follows the C-Major pentatonic column ladder so later reels feel higher.
   */
  playSuspenseTick(step = 1, colIndex = 4) {
    if (this.muted || !this._canPlay('suspenseTick', 90)) return;
    this.init();
    if (!this.ctx) return;

    const safeStep = Math.max(1, Math.min(14, step));
    const safeCol = Math.max(0, Math.min(4, colIndex));
    const progress = (safeStep - 1) / 13;

    // Escalating calibrated haptic pulse per tick (Selection -> Light -> Medium)
    tactileImpact.onSuspenseTick(safeStep, safeCol);

    const now = this.ctx.currentTime;
    const baseFreq = REEL_STOP_BASS[safeCol] || HARMONIC_SCALE.C3;
    const tickFreq = Math.min(HARMONIC_SCALE.G4, baseFreq * (1 + progress * 0.45));
    const gain = 0.045 + progress * 0.045;

    // Warm low felt heartbeat pulse (stationary pitch, zero high-pitched twang or overtones)
    this._playWarmNote({
      freq: tickFreq,
      startTime: now,
      duration: 0.055,
      peakGain: gain,
      type: 'sine',
      filterCutoff: 620,
      attackSec: 0.006,
    });
  }

  initTickBuffers() {
    if (!this.ctx || this.tickBuffers) return;
    try {
      this.tickBuffers = [];
      const sampleRate = this.ctx.sampleRate || 44100;
      const numSamples = Math.round(sampleRate * 0.016);
      const buffer = this.ctx.createBuffer(1, numSamples, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const progress = i / numSamples;
        data[i] = Math.sin(2 * Math.PI * 90 * t) * (0.008 * (1 - progress));
      }
      this.tickBuffers.push(buffer);
    } catch (_) {}
  }

  /**
   * REEL LANDING CADENCE ("The Machine Zone" Musical Heartbeat)
   * Instead of 5 loud triangle thuds + pitch-sliding screeches, each reel column (0..4)
   * produces a soft, dampened wooden marimba tap ascending gently along the C-Major
   * pentatonic bass scale (C3, D3, E3, G3, A3).
   * When a Wild or Bonus Scatter lands (hasSpecial), a pure, stationary C-Major bell
   * note (C5..C6) shimmers softly—with zero pitch-bend screech!
   */
  playReelStop(colIndex = 0, hasSpecial = false) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const safeCol = Math.max(0, Math.min(4, colIndex));
    tactileImpact.onReelStop(safeCol, hasSpecial);

    const now = this.ctx.currentTime;
    const bassFreq = REEL_STOP_BASS[safeCol] || HARMONIC_SCALE.C3;

    // 1. Soft dampened marimba / velvet wood tap (gentle low-pass at 360 Hz)
    this._playWarmNote({
      freq: bassFreq,
      endFreq: bassFreq * 0.58,
      startTime: now,
      duration: 0.095,
      peakGain: 0.085,
      type: 'sine',
      filterCutoff: 360,
      attackSec: 0.006,
    });

    // 2. Subtle warm body overtone
    this._playWarmNote({
      freq: bassFreq * 2,
      endFreq: bassFreq * 1.4,
      startTime: now,
      duration: 0.055,
      peakGain: 0.025,
      type: 'triangle',
      filterCutoff: 480,
      attackSec: 0.005,
    });

    // 3. Pure stationary C-Major celesta bell when a special symbol lands (NO slide whistle!)
    if (hasSpecial) {
      const bellFreq = REEL_SPECIAL_BELL[safeCol] || HARMONIC_SCALE.C5;
      this._playWarmNote({
        freq: bellFreq,
        startTime: now + 0.012,
        duration: 0.26,
        peakGain: 0.052,
        type: 'sine',
        filterCutoff: 1650,
        attackSec: 0.012,
      });
    }
  }

  /**
   * EXPANDING GUARDIAN WILD HARMONIC BLOOM
   * Replaced harsh sawtooth brass with a warm, sacred C-Major9 / 528 Hz harp chord swell.
   */
  playAnubisExpand(colIndex = 2) {
    if (this.muted || !this._canPlay('anubisExpand', 450)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onExpandingWildLock(colIndex);
    const now = this.ctx.currentTime;
    const chord = [
      HARMONIC_SCALE.C3,
      HARMONIC_SCALE.G3,
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.C5,
    ];
    chord.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: now + idx * 0.032,
        duration: 0.55,
        peakGain: idx < 2 ? 0.055 : 0.042,
        type: idx < 2 ? 'triangle' : 'sine',
        filterCutoff: 1400,
        attackSec: 0.04,
      });
    });
  }

  /**
   * GUARDIAN CELESTIAL THUNDER
   * Replaced the 1400 Hz sawtooth snap with a deep, warm sub-bass temple gong
   * and consonant harmonic fifth resonance.
   */
  playThunderStrike() {
    if (this.muted || !this._canPlay('thunderStrike', 350)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // 1. Deep resonant temple sub-bass boom (C2 -> 36 Hz)
    this._playWarmNote({
      freq: 92,
      endFreq: 36,
      startTime: now,
      duration: 0.48,
      peakGain: 0.16,
      type: 'sine',
      filterCutoff: 220,
      attackSec: 0.01,
    });

    // 2. Warm harmonic chime shimmer (G4 + C5)
    this._playWarmNote({
      freq: HARMONIC_SCALE.G4,
      startTime: now + 0.015,
      duration: 0.34,
      peakGain: 0.055,
      type: 'triangle',
      filterCutoff: 1300,
      attackSec: 0.012,
    });
    this._playWarmNote({
      freq: HARMONIC_SCALE.C5,
      startTime: now + 0.045,
      duration: 0.38,
      peakGain: 0.05,
      type: 'sine',
      filterCutoff: 1500,
      attackSec: 0.015,
    });

    tactileImpact.onThunderStrike();
  }

  /**
   * BASTET SOLAR BLOOM
   * Smooth, warm harmonic sunrise arpeggio (no piercing frequency sweeps).
   */
  playSolarFireball() {
    if (this.muted || !this._canPlay('solarFireball', 350)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // Warm low-end cushion
    this._playWarmNote({
      freq: HARMONIC_SCALE.C3,
      endFreq: HARMONIC_SCALE.G2,
      startTime: now,
      duration: 0.38,
      peakGain: 0.11,
      type: 'sine',
      filterCutoff: 300,
      attackSec: 0.02,
    });

    // Golden C-Major triad shimmer
    [HARMONIC_SCALE.E4, HARMONIC_SCALE.G4, HARMONIC_SCALE.C5, HARMONIC_SCALE.E5].forEach((freq, i) => {
      this._playWarmNote({
        freq,
        startTime: now + i * 0.04,
        duration: 0.32,
        peakGain: 0.048,
        type: 'sine',
        filterCutoff: 1600,
        attackSec: 0.015,
      });
    });

    this.triggerHaptics([25, 20, 45]);
  }

  playMartialSwoosh(intensity = 1.0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    this.triggerHaptics([14, 20]);
    const now = this.ctx.currentTime;
    const clamped = Math.min(1.3, Math.max(0.7, intensity));

    this._playWarmNote({
      freq: 220 * clamped,
      endFreq: 110 * clamped,
      startTime: now,
      duration: 0.18,
      peakGain: 0.07,
      type: 'sine',
      filterCutoff: 520,
      attackSec: 0.02,
    });
  }

  playMartialImpact() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    this.triggerHaptics([25, 35]);
    const now = this.ctx.currentTime;
    this._playWarmNote({
      freq: 110,
      endFreq: 42,
      startTime: now,
      duration: 0.14,
      peakGain: 0.12,
      type: 'sine',
      filterCutoff: 240,
      attackSec: 0.008,
    });
  }

  playStaffFlourish() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    [0, 0.07, 0.14].forEach((offset, idx) => {
      setTimeout(() => {
        this.playMartialSwoosh(1.0 + idx * 0.1);
      }, offset * 1000);
    });
    setTimeout(() => {
      this.playMartialImpact();
    }, 220);
  }

  playQiGather() {
    if (this.muted || !this._canPlay('qiGather', 350)) return;
    this.init();
    if (!this.ctx) return;

    this.triggerHaptics([18, 25, 35]);
    const now = this.ctx.currentTime;
    const freqs = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.SOLFEGGIO_528,
    ];
    freqs.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: now + idx * 0.04,
        duration: 0.30,
        peakGain: 0.045,
        type: 'sine',
        filterCutoff: 1200,
        attackSec: 0.02,
      });
    });
  }

  playBigWinCelebration(tier = 'big') {
    this.playWinCelebration(tier);
  }

  /**
   * REWARD PREDICTION ERROR (RPE) DOPAMINE WIN CELEBRATION
   * Scales proportionally with win size using pure C-Major Pentatonic & Solfeggio
   * harp/celesta arpeggios and warm sub-bass harmonic foundation:
   * - Micro / Mini wins: Gentle 2-3 note C-Major celesta motif (preserves spin rhythm).
   * - Nice / Big / Mega / Ultra wins: Lush ascending C-Major9 harp cascade resolving
   *   to the tonic octave with warm golden bell sparkles (< 2.2 kHz).
   */
  playWinCelebration(tier = 'standard') {
    if (this.muted || !this._canPlay('winCelebration', 140)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onWinCelebration(tier);

    const now = this.ctx.currentTime;
    let frequencies;
    if (tier === 'ultra' || tier === 'colossal') {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.B4,
        HARMONIC_SCALE.C5,
        HARMONIC_SCALE.D5,
        HARMONIC_SCALE.E5,
        HARMONIC_SCALE.G5,
        HARMONIC_SCALE.A5,
        HARMONIC_SCALE.C6,
      ];
    } else if (tier === 'mega') {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
        HARMONIC_SCALE.D5,
        HARMONIC_SCALE.E5,
        HARMONIC_SCALE.G5,
        HARMONIC_SCALE.C6,
      ];
    } else if (tier === 'big') {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
        HARMONIC_SCALE.E5,
        HARMONIC_SCALE.G5,
        HARMONIC_SCALE.C6,
      ];
    } else if (tier === 'nice' || tier === 'super') {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
        HARMONIC_SCALE.E5,
      ];
    } else if (tier === 'mini') {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
      ];
    } else if (tier === 'micro') {
      frequencies = [
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
      ];
    } else {
      frequencies = [
        HARMONIC_SCALE.C4,
        HARMONIC_SCALE.E4,
        HARMONIC_SCALE.G4,
        HARMONIC_SCALE.C5,
      ];
    }

    // Warm root bass foundation on significant wins (grounds the chord in the chest/speakers)
    if (tier !== 'micro') {
      this._playWarmNote({
        freq: HARMONIC_SCALE.C3,
        startTime: now,
        duration: 0.45,
        peakGain: 0.08,
        type: 'sine',
        filterCutoff: 320,
        attackSec: 0.015,
      });
    }

    const stepInterval = tier === 'micro' ? 0.05 : tier === 'mini' ? 0.06 : 0.068;
    const isRichTier = tier === 'ultra' || tier === 'colossal' || tier === 'mega' || tier === 'big';

    frequencies.forEach((freq, i) => {
      const isFinalNote = i === frequencies.length - 1;
      this._playWarmNote({
        freq,
        startTime: now + i * stepInterval,
        duration: isFinalNote ? 0.52 : (tier === 'micro' ? 0.24 : 0.36),
        peakGain: tier === 'micro' ? 0.065 : (isFinalNote ? 0.105 : 0.085),
        type: isRichTier && i < 4 ? 'triangle' : 'sine',
        filterCutoff: 1900,
        attackSec: 0.012,
      });
    });

    // High-pitched shimmer loop intentionally disabled to keep reward audio warm and fatigue-free
  }

  playWin(isBigWin = false) {
    this.playWinCelebration(isBigWin ? 'big' : 'standard');
  }

  /**
   * ETHICAL ANTI-LDW PARTIAL RETURN CHIME
   * Soft, understated neutral acknowledgement when `0 < win < bet` (partial return),
   * avoiding full triumphant win fanfare on net-loss spins (University of Waterloo / Dixon et al.).
   */
  playPartialReturnChime() {
    if (this.muted || !this._canPlay('partialReturn', 260)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this._playWarmNote({
      freq: HARMONIC_SCALE.G4,
      startTime: now,
      duration: 0.14,
      peakGain: 0.04,
      type: 'sine',
      filterCutoff: 1100,
      attackSec: 0.012,
    });
    this._playWarmNote({
      freq: HARMONIC_SCALE.C5,
      startTime: now + 0.08,
      duration: 0.16,
      peakGain: 0.035,
      type: 'sine',
      filterCutoff: 1150,
      attackSec: 0.014,
    });
  }

  /**
   * DOPAMINE ROLLUP COUNTER TICK
   * Steps smoothly along the C-Major Pentatonic scale as the win counter climbs,
   * creating a musical harp glissando rather than harsh high-pitched coin clicks.
   */
  playCoinTick(progress = 0) {
    if (this.muted || !this._canPlay('coinTick', 48)) return;
    this.init();
    if (!this.ctx) return;

    if (Math.random() < 0.18) {
      tactileImpact.onCoinTick();
    }

    const now = this.ctx.currentTime;
    const scale = [
      HARMONIC_SCALE.C5,
      HARMONIC_SCALE.D5,
      HARMONIC_SCALE.E5,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.A5,
      HARMONIC_SCALE.C6,
      HARMONIC_SCALE.D6,
      HARMONIC_SCALE.E6,
    ];
    const clampedProgress = Math.min(1, Math.max(0, progress));
    const idx = Math.min(scale.length - 1, Math.floor(clampedProgress * scale.length));
    const freq = scale[idx];

    this._playWarmNote({
      freq,
      startTime: now,
      duration: 0.075,
      peakGain: 0.042,
      type: 'sine',
      filterCutoff: 1750,
      attackSec: 0.006,
    });
  }

  /**
   * BONUS FEATURE UNLOCK FANFARE
   * Rich C-Major9 royal harp & temple bell resolution.
   */
  playBonusTrigger() {
    if (this.muted || !this._canPlay('bonusTrigger', 500)) return;
    this.init();
    if (!this.ctx) return;

    tactileImpact.onBonusTrigger();
    const now = this.ctx.currentTime;
    const notes = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.B4,
      HARMONIC_SCALE.C5,
      HARMONIC_SCALE.E5,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.C6,
    ];

    // Warm C3 bass foundation
    this._playWarmNote({
      freq: HARMONIC_SCALE.C3,
      startTime: now,
      duration: 0.75,
      peakGain: 0.11,
      type: 'triangle',
      filterCutoff: 350,
      attackSec: 0.02,
    });

    notes.forEach((freq, i) => {
      this._playWarmNote({
        freq,
        startTime: now + i * 0.07,
        duration: i === notes.length - 1 ? 0.65 : 0.42,
        peakGain: 0.09,
        type: i < 3 ? 'triangle' : 'sine',
        filterCutoff: 1850,
        attackSec: 0.014,
      });
    });
  }

  playBonusPick(isSpecial = false) {
    if (this.muted || !this._canPlay('bonusPick', 70)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const freqs = isSpecial
      ? [HARMONIC_SCALE.C5, HARMONIC_SCALE.E5, HARMONIC_SCALE.G5, HARMONIC_SCALE.C6]
      : [HARMONIC_SCALE.G4, HARMONIC_SCALE.C5, HARMONIC_SCALE.E5];

    freqs.forEach((freq, i) => {
      this._playWarmNote({
        freq,
        startTime: now + i * 0.052,
        duration: 0.28,
        peakGain: 0.075,
        type: 'sine',
        filterCutoff: 1700,
        attackSec: 0.01,
      });
    });
  }

  playWheelTick(pitchBoost = 0) {
    if (this.muted || !this._canPlay('wheelTick', 35)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const f = Math.min(520, 240 + pitchBoost * 10);
    this._playWarmNote({
      freq: f,
      endFreq: 110,
      startTime: now,
      duration: 0.04,
      peakGain: 0.065,
      type: 'sine',
      filterCutoff: 600,
      attackSec: 0.004,
    });
  }

  playCollectorFullFanfare() {
    if (this.muted || !this._canPlay('collectorFanfare', 600)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const melody = [
      { freq: HARMONIC_SCALE.C4, time: 0.00, dur: 0.28 },
      { freq: HARMONIC_SCALE.E4, time: 0.09, dur: 0.28 },
      { freq: HARMONIC_SCALE.G4, time: 0.18, dur: 0.28 },
      { freq: HARMONIC_SCALE.C5, time: 0.27, dur: 0.36 },
      { freq: HARMONIC_SCALE.E5, time: 0.38, dur: 0.36 },
      { freq: HARMONIC_SCALE.G5, time: 0.49, dur: 0.45 },
      { freq: HARMONIC_SCALE.C6, time: 0.62, dur: 0.80 },
    ];

    melody.forEach((note) => {
      this._playWarmNote({
        freq: note.freq,
        startTime: now + note.time,
        duration: note.dur,
        peakGain: 0.095,
        type: 'sine',
        filterCutoff: 1900,
        attackSec: 0.014,
      });
    });
  }

  // Audio sample playback with pooled HTMLAudioElements (eliminates per-hit DOM & decode lag)
  playSfxSample(name, volume = 0.45) {
    if (this.muted || typeof Audio === 'undefined') return;
    try {
      let audio = this.sfxPool.get(name);
      if (!audio) {
        if (this.sfxPool.size >= 16) {
          const oldestKey = this.sfxPool.keys().next().value;
          this.sfxPool.delete(oldestKey);
        }
        audio = new Audio(`/assets/audio/sfx/${name}.ogg`);
        audio.preload = 'auto';
        this.sfxPool.set(name, audio);
      } else {
        try {
          audio.currentTime = 0;
        } catch (_) {}
      }
      audio.volume = Math.min(0.55, Math.max(0, volume * 0.65));
      audio.play().catch(() => {});
    } catch (_) {}
  }

  playHoldAndWinLock() {
    this.playSfxSample('stack', 0.45);
    this.playCoinTick(0.75);
  }

  playRespinReset() {
    this.playSfxSample('coins2', 0.45);
    this.playBonusPick(true);
  }

  playAscensionStep(step = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = [
      HARMONIC_SCALE.C4,
      HARMONIC_SCALE.D4,
      HARMONIC_SCALE.E4,
      HARMONIC_SCALE.G4,
      HARMONIC_SCALE.A4,
      HARMONIC_SCALE.C5,
      HARMONIC_SCALE.D5,
      HARMONIC_SCALE.E5,
      HARMONIC_SCALE.G5,
      HARMONIC_SCALE.C6,
    ];
    const baseFreq = scale[Math.min(scale.length - 1, Math.max(0, step))];
    this._playWarmNote({
      freq: baseFreq,
      endFreq: baseFreq * 1.12,
      startTime: now,
      duration: 0.24,
      peakGain: 0.085,
      type: 'sine',
      filterCutoff: 1600,
      attackSec: 0.012,
    });
  }

  playAscensionCrash() {
    this.playSfxSample('clunk', 0.45);
    this.playThunderStrike();
  }

  playAscensionCashOut() {
    this.playSfxSample('coins', 0.5);
    this.playWinCelebration('big');
  }

  /**
   * DORMANT STONE STATUE TREMOR (Stage 0 Tap)
   * Heavy ancient granite groan + crisp hairline crackle when tapping a sealed statue.
   */
  playStoneTremor() {
    if (this.muted || !this._canPlay('stoneTremor', 260)) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    // Deep granite groan
    this._playWarmNote({
      freq: 76,
      endFreq: 42,
      startTime: now,
      duration: 0.34,
      peakGain: 0.14,
      type: 'triangle',
      filterCutoff: 210,
      attackSec: 0.015,
    });
    // Mineral crack snap
    this._playStoneNoiseBurst(now + 0.04, 0.09, 1350, 2.2, 0.085);
    this._playStoneNoiseBurst(now + 0.14, 0.07, 920, 1.8, 0.055);
  }

  /**
   * Internal filtered noise burst helper for crisp granite cracks, crumbling rubble,
   * and limestone dust whoosh without harsh white-noise hiss.
   */
  _playStoneNoiseBurst(startTime, duration, centerFreq = 1100, q = 1.6, peakGain = 0.12) {
    if (!this.ctx || !this.masterGain) return;
    try {
      const sampleRate = this.ctx.sampleRate || 44100;
      const frames = Math.max(256, Math.round(sampleRate * duration));
      const buf = this.ctx.createBuffer(1, frames, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        const env = Math.pow(1 - i / frames, 1.7);
        data[i] = (Math.random() * 2 - 1) * env;
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(centerFreq, startTime);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, centerFreq * 0.48), startTime + duration);
      filter.Q.setValueAtTime(q, startTime);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.012, duration * 0.15));
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(startTime);
      src.stop(startTime + duration + 0.02);
    } catch (_) {}
  }

  /**
   * THEATRICAL STONE STATUE BREAKOUT SYMPHONY (Stage 0 -> Stage 1 Awakening)
   * Synchronized 1:1 with GuardianStoneBreakout visual timeline:
   *  - 0.00s..0.72s: Seismic temple rumble + escalating granite fissure cracks + energy pressure swell
   *  - 0.76s: Cataclysmic stone shatter detonation + tumbling rock rubble cascade
   *  - 0.84s..1.95s: Majestic divine awakening chord bloom (cyan plasma vs golden solar harmony)
   */
  playStoneBreakout(guardian = 'anubis') {
    if (this.muted || !this._canPlay(`stoneBreakout_${guardian}`, 900)) return;
    this.init();
    if (!this.ctx) return;

    const isAnubis = guardian !== 'bastet';
    tactileImpact.onStoneBreakout?.(isAnubis ? 'anubis' : 'bastet');

    const now = this.ctx.currentTime;

    // ACT 1 (0.00s - 0.72s): Seismic rumble & accelerating fissure snaps
    this._playWarmNote({
      freq: 58,
      endFreq: 34,
      startTime: now,
      duration: 0.76,
      peakGain: 0.18,
      type: 'sine',
      filterCutoff: 165,
      attackSec: 0.04,
    });

    // Four crisp escalating granite fissure cracks
    const crackTimes = [0.06, 0.22, 0.40, 0.57];
    crackTimes.forEach((offset, idx) => {
      this._playStoneNoiseBurst(
        now + offset,
        0.08 + idx * 0.015,
        1550 - idx * 140,
        2.6,
        0.09 + idx * 0.025
      );
      this._playWarmNote({
        freq: 148 + idx * 24,
        endFreq: 64,
        startTime: now + offset,
        duration: 0.11,
        peakGain: 0.065 + idx * 0.016,
        type: 'triangle',
        filterCutoff: 420,
        attackSec: 0.004,
      });
    });

    // Rising energy charge swell inside the cracking stone
    this._playWarmNote({
      freq: isAnubis ? HARMONIC_SCALE.C3 : HARMONIC_SCALE.D3,
      endFreq: isAnubis ? HARMONIC_SCALE.C5 : HARMONIC_SCALE.D5,
      startTime: now + 0.12,
      duration: 0.64,
      peakGain: 0.085,
      type: 'sine',
      filterCutoff: 1600,
      attackSec: 0.22,
    });

    // ACT 2 (0.76s): Cataclysmic Stone Shatter Detonation + Flying Rock Rubble Cascade
    const shatterAt = now + 0.76;
    this._playWarmNote({
      freq: 118,
      endFreq: 26,
      startTime: shatterAt,
      duration: 0.62,
      peakGain: 0.24,
      type: 'sine',
      filterCutoff: 240,
      attackSec: 0.006,
    });
    // Main explosive stone burst + lower limestone crumble
    this._playStoneNoiseBurst(shatterAt, 0.36, 860, 0.85, 0.22);
    this._playStoneNoiseBurst(shatterAt + 0.02, 0.44, 420, 0.9, 0.18);
    // Cascading tumbling rock shards bouncing off the pedestal
    [0.14, 0.26, 0.40, 0.56].forEach((dt, idx) => {
      this._playStoneNoiseBurst(shatterAt + dt, 0.09, 1280 - idx * 180, 2.0, 0.095 - idx * 0.016);
      this._playWarmNote({
        freq: 135 - idx * 16,
        endFreq: 52,
        startTime: shatterAt + dt,
        duration: 0.085,
        peakGain: 0.06 - idx * 0.01,
        type: 'triangle',
        filterCutoff: 360,
        attackSec: 0.004,
      });
    });

    // ACT 3 (0.82s - 1.95s): Theatrical Divine Awakening Chord Bloom
    const chord = isAnubis
      ? [
          HARMONIC_SCALE.C4,
          HARMONIC_SCALE.E4,
          HARMONIC_SCALE.G4,
          HARMONIC_SCALE.C5,
          HARMONIC_SCALE.E5,
          HARMONIC_SCALE.G5,
        ]
      : [
          HARMONIC_SCALE.D4,
          HARMONIC_SCALE.G4,
          HARMONIC_SCALE.A4,
          HARMONIC_SCALE.D5,
          HARMONIC_SCALE.G5,
          HARMONIC_SCALE.A5,
        ];

    chord.forEach((freq, idx) => {
      this._playWarmNote({
        freq,
        startTime: shatterAt + 0.06 + idx * 0.058,
        duration: idx === chord.length - 1 ? 0.95 : 0.65,
        peakGain: idx < 2 ? 0.085 : 0.072,
        type: idx < 2 ? 'triangle' : 'sine',
        filterCutoff: 2100,
        attackSec: 0.02,
      });
    });
  }
}

export const soundEngine = new SoundEngine();
