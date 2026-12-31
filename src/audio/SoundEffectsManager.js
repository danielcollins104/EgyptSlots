// ============================================================================
// SOUND EFFECTS MANAGER (ANTI-FATIGUE VARIATIONS, MIXING & POLYPHONY CONTROL)
// ============================================================================
// Plays decoded Web Audio buffers through calibrated sub-buses:
//   button (-12 dB), reel (-15 dB), win (-10 dB), bonus (-8 dB), celebration (-6 dB)
// routed into a Master Warmth Filter -> Soft-Knee Compressor -> Output Limiter.
// Features:
// - Anti-fatigue shuffle-bag variation selection (never repeats back-to-back)
// - Priority-aware voice capping (prevents mud & clipping)
// - Stereo panning (e.g. left-to-right reel landing spatialization)
// - Automatic zero-leak node disconnection on voice end
// - Sidechain ducking callback hook for major win / bonus cues
// ============================================================================

import {
  SFX_POOLS,
  MIX_BUS_GAINS,
  REVERB_SEND_LEVELS,
  AUDIO_PROFILES,
  DYNAMIC_RANGE_MODES,
} from './audioManifest.js';

export class SoundEffectsManager {
  constructor({ assetLoader, volumeController, onDuckRequest = null }) {
    this.assetLoader = assetLoader;
    this.volumeController = volumeController;
    this.onDuckRequest = onDuckRequest;

    this.ctx = null;
    this.masterGain = null;
    this.limiter = null;
    this.compressor = null;
    this.warmthFilter = null;
    this.reverbConvolver = null;
    this.reverbReturnGain = null;
    this.reverbSends = {};
    this.buses = {};
    this.activeProfile = AUDIO_PROFILES.grand_vegas;
    this.monoMix = false;

    // Anti-fatigue history & cooldowns
    this.lastPlayedIdx = new Map();
    this.recentHistory = new Map();
    this.cooldowns = new Map();

    // Active one-shot voices & named looping voices (e.g. reelSpinLoop)
    this.activeVoices = new Set();
    this.activeLoops = new Map();
    this.maxPolyphony = 18;
    this.busPolyphonyLimit = {
      button: 4,
      reel: 6,
      win: 5,
      bonus: 5,
      celebration: 4,
    };

    // Optional fallback hook to legacy synthesized SoundEngine if buffer not yet decoded
    this.synthFallback = null;
  }

  attachContext(ctx) {
    if (!ctx || this.ctx === ctx) return;
    this.ctx = ctx;
    this._buildGraph();
    this.syncVolumes();
  }

  setSynthFallback(fn) {
    this.synthFallback = typeof fn === 'function' ? fn : null;
  }

  _buildGraph() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime || 0;

    try {
      // Master output bus: Warmth LPF -> Compressor -> True-Peak Limiter -> Master SFX Gain -> Destination
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volumeController.getEffectiveSfxGain(), now);
      this.masterGain.connect(this.ctx.destination);

      let headNode = this.masterGain;

      // Brickwall protection limiter (prevents clipping on layered celebrations)
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        this.limiter = this.ctx.createDynamicsCompressor();
        this.limiter.threshold.setValueAtTime(-2.0, now);
        this.limiter.knee.setValueAtTime(3.0, now);
        this.limiter.ratio.setValueAtTime(20.0, now);
        this.limiter.attack.setValueAtTime(0.002, now);
        this.limiter.release.setValueAtTime(0.08, now);
        this.limiter.connect(headNode);
        headNode = this.limiter;

        // Soft-knee musical glue compressor
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-16.0, now);
        this.compressor.knee.setValueAtTime(16.0, now);
        this.compressor.ratio.setValueAtTime(4.0, now);
        this.compressor.attack.setValueAtTime(0.006, now);
        this.compressor.release.setValueAtTime(0.18, now);
        this.compressor.connect(headNode);
        headNode = this.compressor;
      }

      // Deep warm silk filter (profile-governed lowpass prevents 3–5 kHz harshness & ear fatigue)
      if (typeof this.ctx.createBiquadFilter === 'function') {
        this.warmthFilter = this.ctx.createBiquadFilter();
        this.warmthFilter.type = 'lowpass';
        this.warmthFilter.frequency.setValueAtTime(this.activeProfile.warmthLowpassHz || 2600, now);
        this.warmthFilter.Q.setValueAtTime(this.activeProfile.warmthQ || 0.65, now);
        this.warmthFilter.connect(headNode);
        headNode = this.warmthFilter;
      }

      // Procedural Luxury Salon Convolution Reverb bus (warm damped stereo IR, zero metallic ring)
      this.reverbConvolver = null;
      this.reverbReturnGain = null;
      this.reverbSends = {};
      if (typeof this.ctx.createConvolver === 'function' && typeof this.ctx.createBuffer === 'function') {
        try {
          const ir = this._createLuxurySalonImpulse(this.ctx, 1.05, 0.012);
          if (ir) {
            this.reverbConvolver = this.ctx.createConvolver();
            this.reverbConvolver.normalize = true;
            this.reverbConvolver.buffer = ir;

            this.reverbReturnGain = this.ctx.createGain();
            this.reverbReturnGain.gain.setValueAtTime(this.activeProfile.reverbWetScale ?? 1.0, now);

            this.reverbConvolver.connect(this.reverbReturnGain);
            this.reverbReturnGain.connect(this.compressor || this.limiter || this.masterGain);
          }
        } catch (_) {
          this.reverbConvolver = null;
          this.reverbReturnGain = null;
        }
      }

      // Create calibrated sub-buses matching Phase 8 relative mixing targets + reverb sends
      const busNames = ['button', 'reel', 'win', 'bonus', 'celebration'];
      this.buses = {};
      busNames.forEach((busName) => {
        const g = this.ctx.createGain();
        // Relative gain normalized against celebration (-6 dB -> 1.0 reference so full headroom is used cleanly)
        const relativeScale = Math.min(1.0, (MIX_BUS_GAINS[busName] || 0.3) / MIX_BUS_GAINS.celebration);
        g.gain.setValueAtTime(relativeScale, now);
        g.connect(headNode);
        this.buses[busName] = g;

        const sendLevel = REVERB_SEND_LEVELS[busName] || 0;
        if (this.reverbConvolver && sendLevel > 0) {
          const sendGain = this.ctx.createGain();
          sendGain.gain.setValueAtTime(sendLevel, now);
          g.connect(sendGain);
          sendGain.connect(this.reverbConvolver);
          this.reverbSends[busName] = sendGain;
        }
      });

      this.applyProfileAndAccessibility();
    } catch (_) {
      this.buses = {};
    }
  }

  /**
   * Generates a smooth stereo luxury-salon convolution impulse response:
   * 12 ms pre-delay, 1.05 s warm exponential decay, 2-pole low-pass damped
   * tail to avoid metallic flutter or high-frequency listener fatigue.
   */
  _createLuxurySalonImpulse(ctx, durationSec = 1.05, preDelaySec = 0.012) {
    try {
      const sr = ctx.sampleRate || 44100;
      const length = Math.max(1024, Math.floor(sr * durationSec));
      const preDelaySamples = Math.floor(sr * preDelaySec);
      const buffer = ctx.createBuffer(2, length, sr);
      if (!buffer || typeof buffer.getChannelData !== 'function') return null;

      // Deterministic PRNG for reproducible stereo decorrelation
      let seed = 0x51a7c0de;
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 0xffffffff) * 2 - 1;
      };

      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        let lp1 = 0;
        let lp2 = 0;
        const alpha = 0.16; // Warm velvet damping (~2.2 kHz equivalent)
        for (let i = 0; i < length; i++) {
          if (i < preDelaySamples) {
            data[i] = 0;
            continue;
          }
          const u = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
          const env = Math.pow(1 - u, 2.8) * Math.exp(-u * 3.6);
          const white = nextRand();
          lp1 += alpha * (white - lp1);
          lp2 += alpha * (lp1 - lp2);
          // Subtle early reflection clusters at 18 ms and 31 ms
          const erBoost = i === preDelaySamples + Math.floor(sr * 0.018) || i === preDelaySamples + Math.floor(sr * 0.031)
            ? 0.25
            : 0;
          data[i] = (lp2 * env * 0.65) + erBoost * (ch === 0 ? 1 : -0.85);
        }
      }
      return buffer;
    } catch (_) {
      return null;
    }
  }

  /**
   * Applies active audio arrangement profile, Dynamic Range Management mode,
   * and Mono Downmix accessibility routing without clicks or pops.
   */
  applyProfileAndAccessibility(settingsOverride = null) {
    const st = settingsOverride || this.volumeController?.getState?.() || {};
    const profile = AUDIO_PROFILES[st.audioProfile] || AUDIO_PROFILES.grand_vegas;
    const drMode = DYNAMIC_RANGE_MODES[st.dynamicRangeMode] || DYNAMIC_RANGE_MODES.standard;
    this.activeProfile = profile;
    this.monoMix = Boolean(st.monoMix);

    if (!this.ctx) return;
    const now = this.ctx.currentTime || 0;
    const smoothSet = (param, val, tc = 0.04) => {
      if (!param) return;
      try {
        if (typeof param.setTargetAtTime === 'function') {
          param.setTargetAtTime(val, now, tc);
        } else if (typeof param.setValueAtTime === 'function') {
          param.setValueAtTime(val, now);
        }
      } catch (_) {}
    };

    smoothSet(this.warmthFilter?.frequency, profile.warmthLowpassHz);
    smoothSet(this.warmthFilter?.Q, profile.warmthQ);

    const compThresh = Math.max(-36, Math.min(-6, profile.compressorThreshold + drMode.thresholdOffsetDb));
    const compRatio = Math.max(1.5, Math.min(12, profile.compressorRatio * drMode.ratioScale));
    const limThresh = Math.max(-8, Math.min(-0.8, profile.limiterThreshold + drMode.limiterOffsetDb));

    smoothSet(this.compressor?.threshold, compThresh);
    smoothSet(this.compressor?.knee, profile.compressorKnee);
    smoothSet(this.compressor?.ratio, compRatio);
    smoothSet(this.limiter?.threshold, limThresh);
    smoothSet(this.reverbReturnGain?.gain, profile.reverbWetScale);

    // Mono accessibility downmix on master output gain node
    if (this.masterGain) {
      try {
        this.masterGain.channelCount = this.monoMix ? 1 : 2;
        this.masterGain.channelCountMode = this.monoMix ? 'explicit' : 'max';
        this.masterGain.channelInterpretation = 'speakers';
      } catch (_) {}
    }
  }

  syncVolumes() {
    this.applyProfileAndAccessibility();
    if (!this.ctx || !this.masterGain) return;
    const target = this.volumeController.getEffectiveSfxGain();
    const now = this.ctx.currentTime || 0;
    try {
      if (typeof this.masterGain.gain.setTargetAtTime === 'function') {
        this.masterGain.gain.setTargetAtTime(target, now, 0.025);
      } else {
        this.masterGain.gain.setValueAtTime(target, now);
      }
    } catch (_) {}

    if (target <= 0.0001) {
      this.stopAllLoops(true);
    }
  }

  /**
   * Anti-fatigue intelligent variation selector.
   * Avoids repeating the most recent variation(s) unless forced by explicit index.
   */
  selectVariationIndex(poolName, explicitIndex = null) {
    const pool = SFX_POOLS[poolName];
    if (!pool || !pool.files || pool.files.length === 0) return -1;
    const count = pool.files.length;
    if (count === 1) return 0;

    if (explicitIndex !== null && explicitIndex !== undefined && Number.isInteger(explicitIndex)) {
      return ((explicitIndex % count) + count) % count;
    }

    const recent = this.recentHistory.get(poolName) || [];
    const blockSize = Math.min(count - 1, count >= 4 ? 2 : 1);
    const blocked = new Set(recent.slice(-blockSize));
    const candidates = [];
    for (let i = 0; i < count; i++) {
      if (!blocked.has(i)) candidates.push(i);
    }
    const chosen = candidates.length > 0
      ? candidates[Math.floor(Math.random() * candidates.length)]
      : (recent[recent.length - 1] + 1) % count;

    recent.push(chosen);
    if (recent.length > 6) recent.shift();
    this.recentHistory.set(poolName, recent);
    this.lastPlayedIdx.set(poolName, chosen);
    return chosen;
  }

  _canPlayCooldown(poolName, cooldownOverrideMs = null, cooldownKey = null) {
    const pool = SFX_POOLS[poolName];
    const minMs = cooldownOverrideMs !== null ? cooldownOverrideMs : (pool?.cooldownMs ?? 45);
    if (minMs <= 0) return true;
    const key = cooldownKey || poolName;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.cooldowns.get(key);
    if (last !== undefined && now - last < minMs) return false;
    this.cooldowns.set(key, now);
    return true;
  }

  _enforcePolyphony(busName, priority) {
    // Bus-specific cap
    const busLimit = this.busPolyphonyLimit[busName] || 5;
    const busVoices = [];
    this.activeVoices.forEach((v) => {
      if (v.busName === busName) busVoices.push(v);
    });
    if (busVoices.length >= busLimit) {
      busVoices.sort((a, b) => (a.priority - b.priority) || (a.startedAt - b.startedAt));
      const victim = busVoices[0];
      if (victim && victim.priority <= priority) {
        this._stopVoice(victim, 0.015);
      } else {
        return false;
      }
    }

    // Global cap
    if (this.activeVoices.size >= this.maxPolyphony) {
      const all = Array.from(this.activeVoices).sort(
        (a, b) => (a.priority - b.priority) || (a.startedAt - b.startedAt)
      );
      const victim = all[0];
      if (victim && victim.priority <= priority) {
        this._stopVoice(victim, 0.015);
      } else {
        return false;
      }
    }
    return true;
  }

  _stopVoice(voice, fadeSec = 0.025) {
    if (!voice || voice.stopped) return;
    voice.stopped = true;
    this.activeVoices.delete(voice);
    try {
      const now = this.ctx?.currentTime || 0;
      if (voice.gainNode && this.ctx) {
        voice.gainNode.gain.cancelScheduledValues?.(now);
        const cur = Math.max(0.0001, voice.gainNode.gain.value || 0.5);
        voice.gainNode.gain.setValueAtTime(cur, now);
        voice.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      }
      if (voice.source) {
        voice.source.stop(now + fadeSec + 0.008);
      }
    } catch (_) {}
    setTimeout(() => {
      voice.nodes?.forEach((n) => {
        try {
          if ('onended' in n) n.onended = null;
          n.disconnect?.();
        } catch (_) {}
      });
    }, Math.ceil(fadeSec * 1000) + 35);
  }

  /**
   * Plays a sound from a named manifest pool with variation, stereo panning,
   * priority management, and automatic buffer loading / synth fallback.
   */
  play(poolName, options = {}) {
    const pool = SFX_POOLS[poolName];
    if (!pool) return null;
    if (this.volumeController.getEffectiveSfxGain() <= 0.0001) return null;

    const {
      variationIndex = null,
      volume = 1.0,
      pan = 0,
      playbackRate = 1.0,
      delaySec = 0,
      cooldownMs = null,
      cooldownKey = null,
      duckMusicMs = 0,
      duckDepth = 0.45,
    } = options;

    if (!this._canPlayCooldown(poolName, cooldownMs, cooldownKey)) return null;

    const idx = this.selectVariationIndex(poolName, variationIndex);
    if (idx < 0) return null;
    const url = pool.files[idx];

    if (duckMusicMs > 0 && typeof this.onDuckRequest === 'function') {
      this.onDuckRequest(duckMusicMs, duckDepth);
    }

    if (!this.ctx || this.ctx.state === 'closed') {
      this.synthFallback?.(poolName, options);
      return { poolName, url, variationIndex: idx, mode: 'synth' };
    }

    const buffer = this.assetLoader.getBuffer(url);
    if (!buffer) {
      // Kick off non-blocking load for subsequent plays and use crisp synth fallback right now
      this.assetLoader.load(url).catch(() => {});
      this.synthFallback?.(poolName, options);
      return { poolName, url, variationIndex: idx, mode: 'loading_fallback' };
    }

    if (!this._enforcePolyphony(pool.bus, pool.priority)) {
      return null;
    }

    return this._playDecodedBuffer(poolName, pool, buffer, {
      url,
      variationIndex: idx,
      volume,
      pan,
      playbackRate,
      delaySec,
    });
  }

  _playDecodedBuffer(poolName, pool, buffer, { url, variationIndex, volume, pan, playbackRate, delaySec }) {
    if (!this.ctx || typeof this.ctx.createBufferSource !== 'function') return null;

    try {
      const now = this.ctx.currentTime || 0;
      const startAt = now + Math.max(0, delaySec);

      const source = this.ctx.createBufferSource();
      source.buffer = buffer;

      // Subtle anti-fatigue micro-detune for percussive / click / coin cues
      let rate = Math.max(0.5, Math.min(2.0, Number(playbackRate) || 1.0));
      if (pool.maxDetuneCents > 0 && playbackRate === 1.0) {
        const cents = (Math.random() * 2 - 1) * pool.maxDetuneCents;
        rate *= Math.pow(2, cents / 1200);
      }
      source.playbackRate.setValueAtTime(rate, startAt);

      const gainNode = this.ctx.createGain();
      const safeVol = Math.max(0.001, Math.min(1.5, Number(volume) || 1.0));
      gainNode.gain.setValueAtTime(safeVol, startAt);

      const nodes = [source, gainNode];
      const targetBus = this.buses[pool.bus] || this.masterGain || this.ctx.destination;

      const effectivePan = this.monoMix ? 0 : pan * (this.activeProfile?.stereoWidth ?? 1.0);
      if (Math.abs(effectivePan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, effectivePan)), startAt);
        source.connect(gainNode);
        gainNode.connect(panner);
        panner.connect(targetBus);
        nodes.push(panner);
      } else {
        source.connect(gainNode);
        gainNode.connect(targetBus);
      }

      const voice = {
        poolName,
        url,
        variationIndex,
        busName: pool.bus,
        priority: pool.priority,
        startedAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
        source,
        gainNode,
        nodes,
        stopped: false,
      };
      this.activeVoices.add(voice);

      const cleanup = () => {
        if (voice.stopped) return;
        voice.stopped = true;
        this.activeVoices.delete(voice);
        nodes.forEach((n) => {
          try {
            if ('onended' in n) n.onended = null;
            n.disconnect?.();
          } catch (_) {}
        });
      };

      if ('onended' in source && this.ctx.state === 'running') {
        source.onended = cleanup;
      } else {
        const ms = Math.ceil(((buffer.duration || 0.5) / rate + delaySec) * 1000) + 120;
        setTimeout(cleanup, Math.max(80, ms));
      }

      source.start(startAt);
      return { poolName, url, variationIndex, mode: 'buffer', voice };
    } catch (_) {
      return null;
    }
  }

  /**
   * Plays a coordinated, sample-accurate multi-layer composite sound event
   * (e.g., mechanical transient + tonal resonance + luxury shimmer tail).
   */
  playLayered(layers = [], { duckMusicMs = 0, duckDepth = 0.45 } = {}) {
    if (!Array.isArray(layers) || layers.length === 0) return [];
    if (this.volumeController.getEffectiveSfxGain() <= 0.0001) return [];
    if (duckMusicMs > 0 && typeof this.onDuckRequest === 'function') {
      this.onDuckRequest(duckMusicMs, duckDepth);
    }
    return layers.map((layer) => {
      if (!layer || !layer.poolName) return null;
      const { poolName, ...opts } = layer;
      return this.play(poolName, opts);
    });
  }

  /**
   * Starts a named seamlessly-looping SFX layer (e.g. continuous reel spin audio).
   * Selects from multi-variation loop pools via anti-fatigue shuffle-bag when available.
   */
  startLoop(loopKey, poolName, { volume = 1.0, fadeInSec = 0.08, playbackRate = 1.0, variationIndex = null } = {}) {
    if (this.volumeController.getEffectiveSfxGain() <= 0.0001) return false;
    const pool = SFX_POOLS[poolName];
    if (!pool || !pool.files?.length) return false;

    this.stopLoop(loopKey, 0.025);

    const idx = this.selectVariationIndex(poolName, variationIndex);
    const chosenUrl = pool.files[idx >= 0 ? idx : 0];
    if (!this.ctx || this.ctx.state === 'closed') return false;

    // Prefer chosen anti-fatigue variation; gracefully fall back to any cached variation if still decoding
    let buffer = this.assetLoader.getBuffer(chosenUrl);
    if (!buffer) {
      this.assetLoader.load(chosenUrl).catch(() => {});
      for (const fallbackUrl of pool.files) {
        const altBuf = this.assetLoader.getBuffer(fallbackUrl);
        if (altBuf) {
          buffer = altBuf;
          break;
        }
      }
      if (!buffer) return false;
    }

    try {
      const now = this.ctx.currentTime || 0;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.setValueAtTime(Math.max(0.5, Math.min(2.0, playbackRate)), now);

      const gainNode = this.ctx.createGain();
      gainNode.gain.setValueAtTime(0.0001, now);
      gainNode.gain.linearRampToValueAtTime(Math.max(0.001, volume), now + Math.max(0.015, fadeInSec));

      const targetBus = this.buses[pool.bus] || this.masterGain || this.ctx.destination;
      source.connect(gainNode);
      gainNode.connect(targetBus);
      source.start(now);

      this.activeLoops.set(loopKey, { source, gainNode, stopped: false });
      return true;
    } catch (_) {
      return false;
    }
  }

  stopLoop(loopKey, fadeOutSec = 0.04) {
    const entry = this.activeLoops.get(loopKey);
    if (!entry || entry.stopped) return false;
    entry.stopped = true;
    this.activeLoops.delete(loopKey);

    try {
      const now = this.ctx?.currentTime || 0;
      const dur = Math.max(0.015, fadeOutSec);
      if (entry.gainNode && this.ctx) {
        entry.gainNode.gain.cancelScheduledValues?.(now);
        const cur = Math.max(0.0001, entry.gainNode.gain.value || 0.3);
        entry.gainNode.gain.setValueAtTime(cur, now);
        entry.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      }
      entry.source?.stop(now + dur + 0.01);
    } catch (_) {}

    setTimeout(() => {
      try {
        entry.source?.disconnect?.();
        entry.gainNode?.disconnect?.();
      } catch (_) {}
    }, Math.ceil(fadeOutSec * 1000) + 45);
    return true;
  }

  stopAllLoops(immediate = false) {
    const keys = Array.from(this.activeLoops.keys());
    keys.forEach((k) => this.stopLoop(k, immediate ? 0.015 : 0.04));
  }

  stopAll() {
    this.stopAllLoops(true);
    Array.from(this.activeVoices).forEach((v) => this._stopVoice(v, 0.015));
  }
}
