// ============================================================================
// ADAPTIVE MULTI-LAYER AMBIENT SOUNDTRACK & FLOW CONSCIOUSNESS ENGINE
// ============================================================================
// Grounded in empirical psychoacoustic & adaptive-game-audio research:
// 1. Audiokinetic Player Audio Survey: Static looped music leads ~50% of players
//    to mute audio, whereas ~80% report adaptive music improves immersion.
// 2. University of Birmingham / UCL (IEEE VR 2026 — Adaptive Generative Music)
//    & Yerkes–Dodson inverted-U arousal calibration (perceived immersion lift
//    eta^2 = 0.042): Event-synced, smoothly saturated escalation boosts focus
//    and engagement without tipping into listener fatigue.
// 3. University of Waterloo & University of Queensland Slot Audio Studies:
//    Consonant C-Major harmonic layers and synchronized audio tension cues
//    amplify player arousal and session enjoyment in multiline slots.
//
// Architecture:
// - Routes HTMLAudioElement MP3 tracks through a Web Audio BiquadFilterNode
//   (dynamic low-pass warmth -> crystalline opening) + low-shelf warmth EQ.
// - Synthesizes two ultra-lightweight, zero-leak C-Major adaptive tension stems:
//   (a) C-Major Shimmer Pad (C4, G4, E5 + Solfeggio 528Hz / G5 suspense sparkle)
//   (b) Subtle Velvet Percussion Pulse (92 -> 124 BPM lookahead scheduler)
// - Smoothly reacts to flowStreak, winStreak, Guardian Charge (Stage 0 -> 4),
//   and 2/3 scatter / final-reel suspense — then gently exhales back to the
//   calm flow bed between streaks.
// - Fully backwards-compatible with graceful fallback when AudioContext is
//   unavailable (headless / test environments) and safe iOS/Android unlock.
// ============================================================================

export const AMBIENT_PLAYLIST = [
  {
    id: 'track1',
    title: 'Enchanted Pulse',
    subtitle: 'Hypnotic Flow • Ambient Solfeggio',
    src: '/assets/audio/track1_enchanted_pulse.mp3',
  },
  {
    id: 'track2',
    title: 'Enchanted Pulse (Deep)',
    subtitle: 'Transcendental Focus • Extended Suite',
    src: '/assets/audio/track2_enchanted_pulse_extended.mp3',
  },
  {
    id: 'track3',
    title: 'Jagged High Pressure',
    subtitle: 'Kinetic Drive • VIP Atmosphere',
    src: '/assets/audio/track3_jagged_high_pressure.mp3',
  },
];

// Consonant C-Major / Solfeggio harmonic frequencies aligned with soundEngine.js
export const ADAPTIVE_HARMONIC_FREQS = {
  C3: 130.81,
  C4: 261.63,
  G4: 392.00,
  C5: 523.25,
  SOLFEGGIO_528: 528.00,
  E5: 659.25,
  G5: 783.99,
};

export const ADAPTIVE_MUSIC_CONFIG = {
  minFilterHz: 1150,
  maxFilterHz: 16500,
  minQ: 0.7,
  maxQ: 1.85,
  minBpm: 92,
  maxBpm: 118,
  suspenseBpm: 124,
  maxPlaybackRateBoost: 0.03,
  idleRelaxDelayMs: 10000,
  defaultSuspenseDurationMs: 2600,
  guardianStageWeights: [0, 0.14, 0.29, 0.47, 0.66],
};

function clamp(val, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, num));
}

/**
 * Computes calibrated Yerkes–Dodson adaptive soundtrack parameters from
 * live slot gameplay signals. Pure function for deterministic behavior & tests.
 */
export function computeAdaptiveMix({
  flowStreak = 0,
  winStreak = 0,
  guardianCharge = 0,
  dualGuardianCharge = 0,
  suspense = 0,
  isIdle = false,
} = {}) {
  const safeFlow = clamp(flowStreak, 0, 12);
  const safeWin = clamp(winStreak, 0, 10);
  const safeStage = Math.round(clamp(guardianCharge, 0, 4));
  const safeDual = clamp(dualGuardianCharge, 0, 8);
  const safeSuspense = clamp(suspense, 0, 1);

  // Flow chain momentum contribution (kicks in smoothly from 2x streak)
  const flowPart = isIdle
    ? 0
    : safeFlow <= 1
      ? 0
      : Math.min(0.36, (safeFlow - 1) * 0.055);

  // Consecutive win streak warmth & excitement
  const winPart = isIdle
    ? 0
    : safeWin <= 0
      ? 0
      : Math.min(0.34, safeWin * 0.085);

  // Guardian Charge (Stage 0 -> 4) + dual-guardian apex resonance
  const stageBase = ADAPTIVE_MUSIC_CONFIG.guardianStageWeights[safeStage] || 0;
  const dualBonus = safeDual >= 8 ? 0.12 : safeDual >= 6 ? 0.06 : 0;
  const guardianRaw = stageBase + dualBonus;
  const guardianPart = isIdle ? guardianRaw * 0.48 : guardianRaw;

  // 2/3 Scatter & Final-Reel Suspense burst
  const suspensePart = safeSuspense * 0.68;

  // Yerkes–Dodson inverted-U soft saturation: noticeable escalation across
  // moderate states while preventing noisy overload when all signals peak.
  const rawExcitation = flowPart + winPart + guardianPart + suspensePart;
  const energy =
    rawExcitation <= 0
      ? 0
      : clamp(1 - Math.exp(-1.55 * rawExcitation), 0, 1);

  // Perceptually logarithmic BiquadFilterNode cutoff sweep (1.15 kHz -> 16.5 kHz)
  const { minFilterHz, maxFilterHz, minQ, maxQ, minBpm, maxBpm, suspenseBpm } =
    ADAPTIVE_MUSIC_CONFIG;
  const filterCurve = clamp(Math.pow(energy, 0.92) + safeSuspense * 0.14, 0, 1);
  const filterHz = Math.round(
    minFilterHz * Math.pow(maxFilterHz / minFilterHz, filterCurve)
  );
  const filterQ = Number(
    clamp(minQ + energy * 0.55 + safeSuspense * 0.6, minQ, maxQ).toFixed(3)
  );

  // Subtle low-shelf warmth (+1.8 dB when calm, tighter +0.4 dB at peak clarity)
  const warmthDb = Number((1.8 - energy * 1.4).toFixed(2));

  // C-Major Shimmer Pad level (0 at calm, blooms softly from energy >= 0.12)
  const padLevel =
    energy < 0.12 && safeSuspense < 0.25
      ? 0
      : Number(
          clamp(
            Math.max((energy - 0.12) / 0.72, safeSuspense * 0.85),
            0,
            1
          ).toFixed(3)
        );

  // Upper Solfeggio / G5 harmonic sparkle (Stage 3+, hot streaks, or suspense)
  const sparkleLevel =
    energy < 0.44 && safeSuspense < 0.3
      ? 0
      : Number(
          clamp(
            Math.max((energy - 0.44) / 0.46, safeSuspense),
            0,
            1
          ).toFixed(3)
        );

  // Subtle Percussion Pulse level (activates at Stage 2+, flow >= 3, or suspense)
  const pulseLevel =
    energy < 0.20 && safeSuspense < 0.3
      ? 0
      : Number(
          clamp(
            Math.max((energy - 0.20) / 0.64, safeSuspense * 0.95),
            0,
            1
          ).toFixed(3)
        );

  // Adaptive tempo for percussion pulse (92 -> 118 BPM, up to 124 BPM in suspense)
  const baseBpm = minBpm + energy * (maxBpm - minBpm);
  const bpm = Math.round(
    clamp(
      safeSuspense > 0.3
        ? Math.max(baseBpm, maxBpm + (suspenseBpm - maxBpm) * safeSuspense)
        : baseBpm,
      minBpm,
      suspenseBpm
    )
  );

  // Ultra-subtle pitch-preserved playbackRate lift on the MP3 bed (1.00 -> 1.03)
  const playbackRate = Number(
    (
      1 +
      clamp(
        energy * 0.024 + safeSuspense * 0.006,
        0,
        ADAPTIVE_MUSIC_CONFIG.maxPlaybackRateBoost
      )
    ).toFixed(4)
  );

  // Human-readable adaptive tier for subtle UI telemetry
  let tier = 'calm';
  let tierLabel = 'CALM FLOW';
  if (safeSuspense >= 0.35) {
    tier = 'suspense';
    tierLabel = 'SUSPENSE';
  } else if (energy >= 0.6) {
    tier = 'apex';
    tierLabel = 'APEX DRIVE';
  } else if (energy >= 0.34) {
    tier = 'charged';
    tierLabel = 'CHARGED';
  } else if (energy >= 0.14) {
    tier = 'flow';
    tierLabel = 'FLOW LIFT';
  }

  return {
    energy: Number(energy.toFixed(3)),
    tier,
    tierLabel,
    filterHz,
    filterQ,
    warmthDb,
    padLevel,
    sparkleLevel,
    pulseLevel,
    bpm,
    playbackRate,
    flowStreak: safeFlow,
    winStreak: safeWin,
    guardianCharge: safeStage,
    dualGuardianCharge: safeDual,
    suspense: Number(safeSuspense.toFixed(3)),
    isIdle: Boolean(isIdle),
  };
}

class AmbientMusicEngine {
  constructor() {
    this.playlist = AMBIENT_PLAYLIST;
    this.currentTrackIdx = 0;
    this.audio = null;
    this.isPlaying = false;
    this.isMuted = false;
    this.isDucked = false;
    this.fadeTimer = null;
    this.flowBoost = 0;

    // Default calm background volume (15% for optimal flow state mixing)
    this.userVolume = 0.15;
    this.duckVolume = 0.035;
    this.hasUserInteracted = false;
    this.wasPlayingBeforeHidden = false;
    this.consecutiveErrors = 0;

    // Adaptive gameplay state
    this.flowStreak = 0;
    this.winStreak = 0;
    this.guardianCharge = 0;
    this.dualGuardianCharge = 0;
    this.suspenseLevel = 0;
    this.isIdle = true;
    this.adaptiveMix = computeAdaptiveMix({ isIdle: true });
    this._lastNotifiedTier = this.adaptiveMix.tier;

    // Timers for suspense auto-release & idle relaxation
    this._suspenseTimer = null;
    this._idleRelaxTimer = null;

    // Web Audio API graph nodes (lazily created in browser environments)
    this.ctx = null;
    this.webAudioConnected = false;
    this.mediaSource = null;
    this.bedFilter = null;
    this.warmthShelf = null;
    this.bedGain = null;
    this.stemMasterGain = null;
    this.padFilter = null;
    this.padGain = null;
    this.sparkleGain = null;
    this.pulseGain = null;
    this.compressor = null;
    this.masterGain = null;

    // Active shimmer pad oscillators & breathing LFO
    this._shimmerNodes = null;
    this._sparkleOsc = null;

    // Percussion pulse lookahead scheduler
    this._pulseTimer = null;
    this._nextStepTime = 0;
    this._pulseStep = 0;
    this._noiseBuffer = null;

    // Bound visibility handler for clean teardown
    this._onVisibilityChange = null;

    if (typeof window !== 'undefined') {
      try {
        const savedVol = localStorage.getItem('dc_casino_music_volume');
        if (savedVol !== null) {
          const parsed = parseFloat(savedVol);
          if (!isNaN(parsed) && parsed >= 0 && parsed <= 1) {
            this.userVolume = parsed;
          }
        }
      } catch (_) {}

      if (typeof document !== 'undefined') {
        this._onVisibilityChange = () => {
          if (document.hidden) {
            if (this.audio && !this.audio.paused) {
              this.wasPlayingBeforeHidden = true;
              this.audio.pause();
            }
            this._stopAdaptiveStems();
            if (this.ctx && this.ctx.state === 'running') {
              this.ctx.suspend().catch(() => {});
            }
          } else {
            if (this.ctx && this.ctx.state === 'suspended' && !this.isMuted) {
              this.ctx.resume().catch(() => {});
            }
            if (this.wasPlayingBeforeHidden && !this.isMuted && this.audio) {
              this.wasPlayingBeforeHidden = false;
              this.audio.play().catch(() => {});
              this._syncAdaptiveAudio(false);
            }
          }
        };
        document.addEventListener('visibilitychange', this._onVisibilityChange);
      }
    }
  }

  _getEffectiveVolume() {
    if (this.isMuted) return 0;
    if (this.isDucked) return Math.min(this.userVolume * 0.25, this.duckVolume);
    return Math.max(0, Math.min(1, this.userVolume + this.flowBoost));
  }

  _getAudio() {
    if (!this.audio && typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      this.audio = new Audio();
      this.audio.crossOrigin = 'anonymous';
      this.audio.preload = 'metadata';
      this.audio.loop = false;
      try {
        if ('preservesPitch' in this.audio) this.audio.preservesPitch = true;
        if ('webkitPreservesPitch' in this.audio) this.audio.webkitPreservesPitch = true;
      } catch (_) {}

      // When track finishes, smoothly advance to the next track in the playlist
      this.audio.addEventListener('ended', () => {
        this.nextTrack(true);
      });

      this.audio.addEventListener('play', () => {
        this.consecutiveErrors = 0;
        this.isPlaying = true;
        this._syncAdaptiveAudio(false);
        this._notify();
      });

      this.audio.addEventListener('pause', () => {
        this.isPlaying = false;
        this._stopAdaptiveStems();
        this._notify();
      });

      this.audio.addEventListener('error', (e) => {
        this.consecutiveErrors = (this.consecutiveErrors || 0) + 1;
        if (this.consecutiveErrors >= this.playlist.length) {
          this.isPlaying = false;
          this._stopAdaptiveStems();
          this._notify();
          return;
        }
        console.warn('Ambient music load error, skipping to next track:', e);
        this.nextTrack(true);
      });
    }
    return this.audio;
  }

  /**
   * Lazily constructs the Web Audio filtering & adaptive stem graph.
   * Gracefully falls back to standard HTMLAudioElement volume if AudioContext
   * or MediaElementAudioSourceNode is unavailable.
   */
  _ensureAudioGraph() {
    if (typeof window === 'undefined') return false;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      try {
        this.ctx = new AudioCtx();
      } catch (_) {
        return false;
      }
    }

    if (this.webAudioConnected && this.bedFilter && this.bedGain) {
      return true;
    }

    const audio = this._getAudio();
    if (!audio || typeof this.ctx.createMediaElementSource !== 'function') {
      return false;
    }

    try {
      const now = this.ctx.currentTime || 0;

      // 1. Soft-knee compressor + master output bus
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0 : 1, now);
      this.masterGain.connect(this.ctx.destination);

      let outputTarget = this.masterGain;
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, now);
        this.compressor.knee.setValueAtTime(18, now);
        this.compressor.ratio.setValueAtTime(4, now);
        this.compressor.attack.setValueAtTime(0.01, now);
        this.compressor.release.setValueAtTime(0.22, now);
        this.compressor.connect(this.masterGain);
        outputTarget = this.compressor;
      }

      // 2. MP3 Bed Chain: MediaElementSource -> BiquadFilterNode (LPF) -> Warmth Shelf -> BedGain
      this.mediaSource = this.ctx.createMediaElementSource(audio);

      this.bedFilter = this.ctx.createBiquadFilter();
      this.bedFilter.type = 'lowpass';
      this.bedFilter.frequency.setValueAtTime(this.adaptiveMix.filterHz, now);
      this.bedFilter.Q.setValueAtTime(this.adaptiveMix.filterQ, now);

      this.warmthShelf = this.ctx.createBiquadFilter();
      this.warmthShelf.type = 'lowshelf';
      this.warmthShelf.frequency.setValueAtTime(160, now);
      this.warmthShelf.gain.setValueAtTime(this.adaptiveMix.warmthDb, now);

      this.bedGain = this.ctx.createGain();
      this.bedGain.gain.setValueAtTime(this._getEffectiveVolume(), now);

      this.mediaSource.connect(this.bedFilter);
      this.bedFilter.connect(this.warmthShelf);
      this.warmthShelf.connect(this.bedGain);
      this.bedGain.connect(outputTarget);

      // 3. Adaptive Tension Stem Bus (C-Major Shimmer Pads + Percussion Pulse)
      this.stemMasterGain = this.ctx.createGain();
      this.stemMasterGain.gain.setValueAtTime(this._getStemMasterTarget(), now);
      this.stemMasterGain.connect(outputTarget);

      this.padFilter = this.ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass';
      this.padFilter.frequency.setValueAtTime(1200, now);
      this.padFilter.Q.setValueAtTime(0.7, now);

      this.padGain = this.ctx.createGain();
      this.padGain.gain.setValueAtTime(0, now);

      this.sparkleGain = this.ctx.createGain();
      this.sparkleGain.gain.setValueAtTime(0, now);

      this.padFilter.connect(this.padGain);
      this.padGain.connect(this.stemMasterGain);
      this.sparkleGain.connect(this.stemMasterGain);

      this.pulseGain = this.ctx.createGain();
      this.pulseGain.gain.setValueAtTime(0, now);
      this.pulseGain.connect(this.stemMasterGain);

      this.webAudioConnected = true;

      // Hand volume control to Web Audio GainNode (also fixes iOS Safari read-only audio.volume)
      try {
        audio.volume = 1;
      } catch (_) {}

      return true;
    } catch (_) {
      this.webAudioConnected = false;
      return false;
    }
  }

  _resumeContext() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Unlocks Web Audio on the initial user gesture (e.g. SplashScreen Enter Casino
   * button on iOS Safari & Android Chrome) without forcing playback if muted.
   */
  unlock() {
    this._ensureAudioGraph();
    this._resumeContext();
  }

  _getStemMasterTarget() {
    if (this.isMuted || !this.isPlaying) return 0;
    if (this.isDucked) return 0;
    // Scale stem energy proportionally to user's chosen music volume
    return clamp(this.userVolume * 0.95, 0, 0.55);
  }

  _smoothParam(param, target, timeConstant = 0.45) {
    if (!param || !this.ctx) return;
    const now = this.ctx.currentTime || 0;
    const safeTarget = Number.isFinite(target) ? target : 0;
    if (typeof param.setTargetAtTime === 'function') {
      try {
        param.setTargetAtTime(safeTarget, now, Math.max(0.02, timeConstant));
        return;
      } catch (_) {}
    }
    if (typeof param.setValueAtTime === 'function') {
      try {
        param.setValueAtTime(safeTarget, now);
      } catch (_) {}
    }
  }

  /**
   * Starts the C-Major Shimmer Pad voices (C4 + G4 + E5 + Solfeggio/G5 sparkle)
   * with a slow breathing LFO. Zero-leak: cleanly stopped on pause or tab hide.
   */
  _startShimmerVoices() {
    if (!this.ctx || !this.webAudioConnected || !this.padFilter || this._shimmerNodes) {
      return;
    }
    if (typeof this.ctx.createOscillator !== 'function') return;

    try {
      const now = this.ctx.currentTime || 0;
      const voiceSpecs = [
        { freq: ADAPTIVE_HARMONIC_FREQS.C4, type: 'sine', detune: -3, gain: 0.44 },
        { freq: ADAPTIVE_HARMONIC_FREQS.G4, type: 'triangle', detune: 2.5, gain: 0.3 },
        { freq: ADAPTIVE_HARMONIC_FREQS.E5, type: 'sine', detune: -2, gain: 0.24 },
      ];

      const oscs = [];
      const gains = [];

      voiceSpecs.forEach((spec) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = spec.type;
        osc.frequency.setValueAtTime(spec.freq, now);
        if (osc.detune && typeof osc.detune.setValueAtTime === 'function') {
          osc.detune.setValueAtTime(spec.detune, now);
        }
        g.gain.setValueAtTime(spec.gain, now);
        osc.connect(g);
        g.connect(this.padFilter);
        osc.start(now);
        oscs.push(osc);
        gains.push(g);
      });

      // Gentle 0.18 Hz breathing LFO modulating pad filter warmth
      const lfo = this.ctx.createOscillator();
      const lfoDepth = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.18, now);
      lfoDepth.gain.setValueAtTime(190, now);
      lfo.connect(lfoDepth);
      lfoDepth.connect(this.padFilter.frequency);
      lfo.start(now);

      // Dedicated upper C-Major sparkle voice (528 Hz Solfeggio -> 783.99 Hz G5 on suspense)
      const sparkleOsc = this.ctx.createOscillator();
      const sparkleFilter = this.ctx.createBiquadFilter();
      sparkleOsc.type = 'sine';
      sparkleOsc.frequency.setValueAtTime(
        this.suspenseLevel >= 0.35
          ? ADAPTIVE_HARMONIC_FREQS.G5
          : ADAPTIVE_HARMONIC_FREQS.SOLFEGGIO_528,
        now
      );
      sparkleFilter.type = 'lowpass';
      sparkleFilter.frequency.setValueAtTime(2800, now);
      sparkleOsc.connect(sparkleFilter);
      sparkleFilter.connect(this.sparkleGain);
      sparkleOsc.start(now);

      this._sparkleOsc = sparkleOsc;
      this._shimmerNodes = { oscs, gains, lfo, lfoDepth, sparkleOsc, sparkleFilter };
    } catch (_) {
      this._shimmerNodes = null;
      this._sparkleOsc = null;
    }
  }

  _stopShimmerVoices() {
    if (!this._shimmerNodes) return;
    const { oscs, gains, lfo, lfoDepth, sparkleOsc, sparkleFilter } = this._shimmerNodes;
    const stopNode = (n) => {
      if (!n) return;
      try {
        if (typeof n.stop === 'function') n.stop();
      } catch (_) {}
      try {
        if (typeof n.disconnect === 'function') n.disconnect();
      } catch (_) {}
    };
    oscs.forEach(stopNode);
    gains.forEach(stopNode);
    stopNode(lfo);
    stopNode(lfoDepth);
    stopNode(sparkleOsc);
    stopNode(sparkleFilter);
    this._shimmerNodes = null;
    this._sparkleOsc = null;
  }

  _getNoiseBuffer() {
    if (this._noiseBuffer || !this.ctx || typeof this.ctx.createBuffer !== 'function') {
      return this._noiseBuffer;
    }
    try {
      const sampleRate = this.ctx.sampleRate || 44100;
      const length = Math.floor(sampleRate * 0.08);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
      }
      this._noiseBuffer = buffer;
    } catch (_) {
      this._noiseBuffer = null;
    }
    return this._noiseBuffer;
  }

  /**
   * Schedules a single self-disconnecting velvet percussion pulse step.
   * Uses low-fatigue dampened frame-drum and sand-shaker micro-pulses.
   */
  _schedulePulseStep(stepIdx, time) {
    if (!this.ctx || !this.pulseGain || !this.webAudioConnected) return;
    if (typeof this.ctx.createOscillator !== 'function') return;

    const mix = this.adaptiveMix;
    const inSuspense = mix.suspense >= 0.35;
    const stepInBar = stepIdx % 8;

    // 1. Warm velvet frame-drum heartbeat
    const isPrimaryBeat = stepInBar === 0 || (stepInBar === 4 && (mix.energy >= 0.35 || inSuspense));
    const isSuspenseEcho = inSuspense && (stepInBar === 1 || stepInBar === 5);
    const isSyncopated = !inSuspense && stepInBar === 3 && mix.energy >= 0.5;

    if (isPrimaryBeat || isSuspenseEcho || isSyncopated) {
      try {
        const osc = this.ctx.createOscillator();
        const lpf = this.ctx.createBiquadFilter();
        const env = this.ctx.createGain();

        const startHz = isPrimaryBeat ? 108 : isSuspenseEcho ? 130.81 : 96;
        const endHz = isPrimaryBeat ? 54 : 65.41;
        const peakGain = isPrimaryBeat ? 0.42 : isSuspenseEcho ? 0.24 : 0.22;
        const decaySec = isPrimaryBeat ? 0.13 : 0.085;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(startHz, time);
        if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
          osc.frequency.exponentialRampToValueAtTime(endHz, time + decaySec);
        }

        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(260, time);

        env.gain.setValueAtTime(0.0001, time);
        if (typeof env.gain.linearRampToValueAtTime === 'function') {
          env.gain.linearRampToValueAtTime(peakGain, time + 0.008);
        }
        if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
          env.gain.exponentialRampToValueAtTime(0.0001, time + decaySec);
        }

        osc.connect(lpf);
        lpf.connect(env);
        env.connect(this.pulseGain);

        osc.onended = () => {
          try { osc.disconnect(); } catch (_) {}
          try { lpf.disconnect(); } catch (_) {}
          try { env.disconnect(); } catch (_) {}
        };

        osc.start(time);
        osc.stop(time + decaySec + 0.02);
      } catch (_) {}
    }

    // 2. Whisper-soft desert sand shaker on off-beats at higher energy or suspense
    const isShakerStep = (stepInBar === 2 || stepInBar === 6) && (mix.energy >= 0.42 || inSuspense);
    if (isShakerStep && typeof this.ctx.createBufferSource === 'function') {
      const noiseBuf = this._getNoiseBuffer();
      if (noiseBuf) {
        try {
          const src = this.ctx.createBufferSource();
          const bpf = this.ctx.createBiquadFilter();
          const env = this.ctx.createGain();

          src.buffer = noiseBuf;
          bpf.type = 'bandpass';
          bpf.frequency.setValueAtTime(inSuspense ? 2600 : 2100, time);
          bpf.Q.setValueAtTime(2.2, time);

          const shakerPeak = inSuspense ? 0.11 : 0.075;
          env.gain.setValueAtTime(0.0001, time);
          if (typeof env.gain.linearRampToValueAtTime === 'function') {
            env.gain.linearRampToValueAtTime(shakerPeak, time + 0.005);
          }
          if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
            env.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
          }

          src.connect(bpf);
          bpf.connect(env);
          env.connect(this.pulseGain);

          src.onended = () => {
            try { src.disconnect(); } catch (_) {}
            try { bpf.disconnect(); } catch (_) {}
            try { env.disconnect(); } catch (_) {}
          };

          src.start(time);
          src.stop(time + 0.055);
        } catch (_) {}
      }
    }
  }

  _startPulseScheduler() {
    if (this._pulseTimer || !this.ctx || !this.webAudioConnected) return;
    const now = this.ctx.currentTime || 0;
    this._nextStepTime = now + 0.06;
    this._pulseStep = 0;

    this._pulseTimer = setInterval(() => {
      if (
        !this.ctx ||
        !this.isPlaying ||
        this.isMuted ||
        this.isDucked ||
        this.adaptiveMix.pulseLevel <= 0.01
      ) {
        this._stopPulseScheduler();
        return;
      }

      const lookaheadSec = 0.14;
      const currentTime = this.ctx.currentTime || 0;
      const eighthNoteSec = 60 / Math.max(60, this.adaptiveMix.bpm) / 2;

      // Guard against runaway catch-up if main thread paused briefly
      if (this._nextStepTime < currentTime - 0.35) {
        this._nextStepTime = currentTime + 0.05;
      }

      while (this._nextStepTime < currentTime + lookaheadSec) {
        this._schedulePulseStep(this._pulseStep, this._nextStepTime);
        this._pulseStep = (this._pulseStep + 1) % 8;
        this._nextStepTime += eighthNoteSec;
      }
    }, 65);
  }

  _stopPulseScheduler() {
    if (this._pulseTimer) {
      clearInterval(this._pulseTimer);
      this._pulseTimer = null;
    }
  }

  _stopAdaptiveStems() {
    this._stopPulseScheduler();
    this._stopShimmerVoices();
  }

  /**
   * Recomputes adaptive mix and smoothly glides Web Audio filter, shimmer pad,
   * percussion pulse, and subtle MP3 tempo to match live game tension.
   */
  _syncAdaptiveAudio(isRelaxing = false) {
    const prevTier = this.adaptiveMix?.tier;
    const prevEnergy = this.adaptiveMix?.energy ?? 0;

    this.adaptiveMix = computeAdaptiveMix({
      flowStreak: this.flowStreak,
      winStreak: this.winStreak,
      guardianCharge: this.guardianCharge,
      dualGuardianCharge: this.dualGuardianCharge,
      suspense: this.suspenseLevel,
      isIdle: this.isIdle,
    });

    const mix = this.adaptiveMix;
    const escalating = mix.energy > prevEnergy;
    const timeConstant =
      mix.suspense >= 0.35
        ? 0.18
        : isRelaxing || !escalating
          ? 1.45
          : 0.38;

    // Apply ultra-subtle pitch-preserved playbackRate lift when supported
    if (this.audio && this.isPlaying) {
      try {
        const supportsPitchPreserve =
          'preservesPitch' in this.audio || 'webkitPreservesPitch' in this.audio;
        if (supportsPitchPreserve) {
          this.audio.playbackRate = this.isDucked ? 1 : mix.playbackRate;
        }
      } catch (_) {}
    }

    if (this.webAudioConnected && this.ctx) {
      // 1. Dynamic BiquadFilterNode opening + warmth shelf
      this._smoothParam(this.bedFilter?.frequency, mix.filterHz, timeConstant);
      this._smoothParam(this.bedFilter?.Q, mix.filterQ, timeConstant);
      this._smoothParam(this.warmthShelf?.gain, mix.warmthDb, timeConstant);

      // 2. Bed & Stem Master Gain (handles volume, flowBoost, mute, ducking)
      const bedTimeConst = this.isDucked ? 0.08 : 0.32;
      this._smoothParam(this.bedGain?.gain, this._getEffectiveVolume(), bedTimeConst);
      this._smoothParam(this.masterGain?.gain, this.isMuted ? 0 : 1, 0.06);
      this._smoothParam(this.stemMasterGain?.gain, this._getStemMasterTarget(), bedTimeConst);

      // 3. C-Major Shimmer Pad Layer
      const shouldRunStems = this.isPlaying && !this.isMuted && !this.isDucked;
      const targetPadGain = shouldRunStems ? mix.padLevel * 0.22 : 0;
      const targetSparkleGain = shouldRunStems ? mix.sparkleLevel * 0.11 : 0;
      const targetPadCutoff = 1100 + mix.energy * 1600 + mix.suspense * 700;

      if (shouldRunStems && (mix.padLevel > 0.01 || mix.sparkleLevel > 0.01)) {
        this._startShimmerVoices();
      }

      this._smoothParam(this.padFilter?.frequency, targetPadCutoff, timeConstant);
      this._smoothParam(this.padGain?.gain, targetPadGain, timeConstant);
      this._smoothParam(this.sparkleGain?.gain, targetSparkleGain, timeConstant);

      if (this._sparkleOsc && this._sparkleOsc.frequency) {
        const sparkleHz =
          mix.suspense >= 0.35
            ? ADAPTIVE_HARMONIC_FREQS.G5
            : ADAPTIVE_HARMONIC_FREQS.SOLFEGGIO_528;
        this._smoothParam(this._sparkleOsc.frequency, sparkleHz, 0.25);
      }

      // 4. Subtle Percussion Pulse Layer
      const targetPulseGain = shouldRunStems ? mix.pulseLevel * 0.32 : 0;
      this._smoothParam(this.pulseGain?.gain, targetPulseGain, timeConstant);

      if (shouldRunStems && mix.pulseLevel > 0.01) {
        this._startPulseScheduler();
      } else if (!shouldRunStems || mix.pulseLevel <= 0.01) {
        this._stopPulseScheduler();
      }
    } else if (this.audio && !this.fadeTimer) {
      // Non-Web-Audio fallback
      try {
        this.audio.volume = this._getEffectiveVolume();
      } catch (_) {}
    }

    if (prevTier !== mix.tier) {
      this._lastNotifiedTier = mix.tier;
      this._notify();
    }
  }

  _scheduleIdleRelaxation() {
    if (this._idleRelaxTimer) {
      clearTimeout(this._idleRelaxTimer);
      this._idleRelaxTimer = null;
    }
    this._idleRelaxTimer = setTimeout(() => {
      this._idleRelaxTimer = null;
      this.isIdle = true;
      this.flowStreak = 0;
      this.winStreak = 0;
      this.flowBoost = 0;
      this.suspenseLevel = 0;
      this._syncAdaptiveAudio(true);
    }, ADAPTIVE_MUSIC_CONFIG.idleRelaxDelayMs);
  }

  initAutoStart() {
    if (this.hasUserInteracted) return;
    this.hasUserInteracted = true;
    if (typeof window === 'undefined') return;
    const startAudio = () => {
      window.removeEventListener('pointerdown', startAudio);
      window.removeEventListener('keydown', startAudio);
      this.play();
    };
    window.addEventListener('pointerdown', startAudio, { once: true });
    window.addEventListener('keydown', startAudio, { once: true });
  }

  getCurrentTrack() {
    return this.playlist[this.currentTrackIdx] || this.playlist[0];
  }

  getAdaptiveState() {
    return {
      ...this.adaptiveMix,
      isWebAudioActive: this.webAudioConnected,
      isPlaying: this.isPlaying,
      isDucked: this.isDucked,
      isMuted: this.isMuted,
    };
  }

  play() {
    const audio = this._getAudio();
    if (!audio) return;

    this._ensureAudioGraph();
    this._resumeContext();

    const track = this.getCurrentTrack();
    if (!audio.src || !audio.src.includes(track.src)) {
      audio.src = track.src;
    }

    if (this.webAudioConnected && this.bedGain) {
      this._smoothParam(this.bedGain.gain, this._getEffectiveVolume(), 0.08);
      try {
        audio.volume = 1;
      } catch (_) {}
    } else {
      audio.volume = this._getEffectiveVolume();
    }

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          this.isPlaying = true;
          this._syncAdaptiveAudio(false);
          this._notify();
        })
        .catch(() => {
          // Autoplay blocked by browser policy until user interacts
          this.isPlaying = false;
          this._stopAdaptiveStems();
          this._notify();
        });
    }
  }

  pause() {
    if (this.audio) {
      this.audio.pause();
      this.isPlaying = false;
      this._stopAdaptiveStems();
      this._notify();
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  nextTrack(autoPlay = true) {
    this.currentTrackIdx = (this.currentTrackIdx + 1) % this.playlist.length;
    if (this.audio) {
      this.audio.src = this.getCurrentTrack().src;
      if (autoPlay || this.isPlaying) {
        this.play();
      } else {
        this._notify();
      }
    }
  }

  prevTrack(autoPlay = true) {
    this.currentTrackIdx =
      (this.currentTrackIdx - 1 + this.playlist.length) % this.playlist.length;
    if (this.audio) {
      this.audio.src = this.getCurrentTrack().src;
      if (autoPlay || this.isPlaying) {
        this.play();
      } else {
        this._notify();
      }
    }
  }

  setVolume(vol) {
    const clamped = clamp(vol, 0, 1);
    this.userVolume = clamped;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('dc_casino_music_volume', String(clamped));
      }
    } catch (_) {}

    if (this.webAudioConnected && this.ctx) {
      if (!this.isMuted && !this.isDucked) {
        this._smoothParam(this.bedGain?.gain, this._getEffectiveVolume(), 0.08);
        this._smoothParam(this.stemMasterGain?.gain, this._getStemMasterTarget(), 0.08);
      }
    } else if (this.audio && !this.isMuted && !this.isDucked) {
      this.audio.volume = this._getEffectiveVolume();
    }
    this._notify();
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (this.webAudioConnected && this.ctx) {
      this._smoothParam(this.masterGain?.gain, this.isMuted ? 0 : 1, 0.05);
      this._smoothParam(this.bedGain?.gain, this._getEffectiveVolume(), 0.05);
      this._smoothParam(this.stemMasterGain?.gain, this._getStemMasterTarget(), 0.05);
      if (this.isMuted) {
        this._stopAdaptiveStems();
      } else if (this.isPlaying) {
        this._syncAdaptiveAudio(false);
      }
    } else if (this.audio) {
      this.audio.volume = this._getEffectiveVolume();
    }
    this._notify();
  }

  /**
   * Flow-State Momentum Modulation:
   * Gently warms the ambient bed (+1.5% to +3%) AND opens the Web Audio filter,
   * C-Major shimmer pad, and subtle rhythmic pulse during continuous spin chains.
   */
  setFlowMomentum(streak = 1) {
    const clampedStreak = Math.round(clamp(streak, 0, 12));
    this.flowStreak = clampedStreak;
    this.isIdle = clampedStreak <= 0;
    this.flowBoost = clampedStreak >= 3 ? Math.min(0.03, (clampedStreak - 2) * 0.005) : 0;

    if (!this.isIdle) {
      this._scheduleIdleRelaxation();
    }
    this._syncAdaptiveAudio(clampedStreak <= 1);
  }

  /**
   * Consecutive Win Streak Modulation:
   * Smoothly lifts harmonic shimmer and filter openness across back-to-back wins,
   * and gently exhales back when a streak ends.
   */
  setWinStreak(streak = 0) {
    const clampedWin = Math.round(clamp(streak, 0, 10));
    const isRelaxing = clampedWin < this.winStreak;
    this.winStreak = clampedWin;
    if (clampedWin > 0) {
      this.isIdle = false;
      this._scheduleIdleRelaxation();
    }
    this._syncAdaptiveAudio(isRelaxing);
  }

  /**
   * Guardian Charge Stage Modulation (Stage 0 -> 4):
   * Opens filter frequency, enriches C-Major shimmer pads, and brings in the
   * subtle velvet pulse as Anubis / Bastet ascend from dormant stone (0) to
   * Apex Overcharge (4).
   */
  setGuardianCharge(stage = 0, dualChargeSum = null) {
    const clampedStage = Math.round(clamp(stage, 0, 4));
    const clampedDual =
      dualChargeSum !== null && dualChargeSum !== undefined
        ? Math.round(clamp(dualChargeSum, 0, 8))
        : clampedStage;
    const isRelaxing = clampedStage < this.guardianCharge;

    this.guardianCharge = clampedStage;
    this.dualGuardianCharge = clampedDual;

    if (clampedStage > 0) {
      this.isIdle = false;
      this._scheduleIdleRelaxation();
    }
    this._syncAdaptiveAudio(isRelaxing);
  }

  /**
   * 2/3 Scatter & Final-Reel Suspense Surge:
   * Immediately opens the BiquadFilterNode, elevates harmonic shimmer to G5,
   * and engages a heartbeat percussion pulse, with an automatic safety release
   * timer so suspense never sticks if a spin ends abruptly.
   */
  setSuspense(activeOrLevel = 1, durationMs = ADAPTIVE_MUSIC_CONFIG.defaultSuspenseDurationMs) {
    const level =
      typeof activeOrLevel === 'boolean'
        ? activeOrLevel
          ? 1
          : 0
        : clamp(activeOrLevel, 0, 1);

    if (this._suspenseTimer) {
      clearTimeout(this._suspenseTimer);
      this._suspenseTimer = null;
    }

    this.suspenseLevel = level;
    if (level > 0) {
      this.isIdle = false;
      this._scheduleIdleRelaxation();
      if (durationMs > 0) {
        this._suspenseTimer = setTimeout(() => {
          this._suspenseTimer = null;
          this.suspenseLevel = 0;
          this._syncAdaptiveAudio(true);
        }, durationMs);
      }
    }

    this._syncAdaptiveAudio(level === 0);
  }

  clearSuspense() {
    if (this._suspenseTimer) {
      clearTimeout(this._suspenseTimer);
      this._suspenseTimer = null;
    }
    if (this.suspenseLevel !== 0) {
      this.suspenseLevel = 0;
      this._syncAdaptiveAudio(true);
    }
  }

  /**
   * Batch state updater for synchronized gameplay updates.
   */
  setAdaptiveState({
    flowStreak,
    winStreak,
    guardianCharge,
    dualGuardianCharge,
    suspense,
  } = {}) {
    if (flowStreak !== undefined) {
      this.flowStreak = Math.round(clamp(flowStreak, 0, 12));
      this.flowBoost =
        this.flowStreak >= 3 ? Math.min(0.03, (this.flowStreak - 2) * 0.005) : 0;
    }
    if (winStreak !== undefined) {
      this.winStreak = Math.round(clamp(winStreak, 0, 10));
    }
    if (guardianCharge !== undefined) {
      this.guardianCharge = Math.round(clamp(guardianCharge, 0, 4));
    }
    if (dualGuardianCharge !== undefined) {
      this.dualGuardianCharge = Math.round(clamp(dualGuardianCharge, 0, 8));
    }
    if (suspense !== undefined) {
      this.suspenseLevel = clamp(suspense, 0, 1);
    }

    const hasActivity =
      this.flowStreak > 0 ||
      this.winStreak > 0 ||
      this.guardianCharge > 0 ||
      this.suspenseLevel > 0;
    this.isIdle = !hasActivity;
    if (hasActivity) {
      this._scheduleIdleRelaxation();
    }
    this._syncAdaptiveAudio(!hasActivity);
  }

  /**
   * Auto-ducking: Gently drops both the MP3 ambient bed and adaptive tension stems
   * during Big Wins, Free Spins, or Bonus Game celebrations so C-Major reward
   * chimes remain front-and-center.
   */
  duck(isDucked) {
    this.isDucked = Boolean(isDucked);
    if (this.isMuted) return;

    if (this.webAudioConnected && this.ctx) {
      const timeConst = this.isDucked ? 0.07 : 0.28;
      this._smoothParam(this.bedGain?.gain, this._getEffectiveVolume(), timeConst);
      this._smoothParam(this.stemMasterGain?.gain, this._getStemMasterTarget(), timeConst);
      if (this.isDucked) {
        this._stopPulseScheduler();
        if (this.audio) {
          try {
            this.audio.playbackRate = 1;
          } catch (_) {}
        }
      } else if (this.isPlaying) {
        this._syncAdaptiveAudio(false);
      }
      return;
    }

    if (!this.audio) return;

    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }

    const startVol = this.audio.volume;
    const targetVol = this._getEffectiveVolume();
    const steps = 14;
    let step = 0;

    this.fadeTimer = setInterval(() => {
      step++;
      const current = startVol + (targetVol - startVol) * (step / steps);
      if (this.audio) {
        this.audio.volume = Math.max(0, Math.min(1, current));
      }
      if (step >= steps) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        if (this.audio) {
          this.audio.volume = Math.max(0, Math.min(1, targetVol));
        }
      }
    }, isDucked ? 20 : 65);
  }

  /**
   * Clean teardown for timers, oscillators, and listeners (zero leaks).
   */
  destroy() {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this._suspenseTimer) {
      clearTimeout(this._suspenseTimer);
      this._suspenseTimer = null;
    }
    if (this._idleRelaxTimer) {
      clearTimeout(this._idleRelaxTimer);
      this._idleRelaxTimer = null;
    }
    this._stopAdaptiveStems();
    if (this.audio) {
      try {
        this.audio.pause();
      } catch (_) {}
    }
    if (this._onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.webAudioConnected = false;
    this.isPlaying = false;
  }

  _notify() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('dc-ambient-music-state', {
          detail: {
            isPlaying: this.isPlaying,
            isMuted: this.isMuted,
            currentTrack: this.getCurrentTrack(),
            volume: this.userVolume,
            trackIndex: this.currentTrackIdx,
            adaptive: this.getAdaptiveState(),
          },
        })
      );
    }
  }

  onStateChange(cb) {
    const handler = (e) => cb(e.detail);
    if (typeof window !== 'undefined') {
      window.addEventListener('dc-ambient-music-state', handler);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('dc-ambient-music-state', handler);
      }
    };
  }
}

export const ambientMusicEngine = new AmbientMusicEngine();
export { AmbientMusicEngine };
