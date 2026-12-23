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

import { SFX_POOLS, MIX_BUS_GAINS } from './audioManifest.js';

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
    this.buses = {};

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

      // Warm luxury silk filter (5.2 kHz roll-off keeps all chimes & cues smooth, zero harshness or twang)
      if (typeof this.ctx.createBiquadFilter === 'function') {
        this.warmthFilter = this.ctx.createBiquadFilter();
        this.warmthFilter.type = 'lowpass';
        this.warmthFilter.frequency.setValueAtTime(5200, now);
        this.warmthFilter.Q.setValueAtTime(0.65, now);
        this.warmthFilter.connect(headNode);
        headNode = this.warmthFilter;
      }

      // Create calibrated sub-buses matching Phase 8 relative mixing targets
      const busNames = ['button', 'reel', 'win', 'bonus', 'celebration'];
      this.buses = {};
      busNames.forEach((busName) => {
        const g = this.ctx.createGain();
        // Relative gain normalized against celebration (-6 dB -> 1.0 reference so full headroom is used cleanly)
        const relativeScale = Math.min(1.0, (MIX_BUS_GAINS[busName] || 0.3) / MIX_BUS_GAINS.celebration);
        g.gain.setValueAtTime(relativeScale, now);
        g.connect(headNode);
        this.buses[busName] = g;
      });
    } catch (_) {
      this.buses = {};
    }
  }

  syncVolumes() {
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

      if (Math.abs(pan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startAt);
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
   * Starts a named seamlessly-looping SFX layer (e.g. continuous reel spin audio).
   */
  startLoop(loopKey, poolName, { volume = 1.0, fadeInSec = 0.08, playbackRate = 1.0 } = {}) {
    if (this.volumeController.getEffectiveSfxGain() <= 0.0001) return false;
    const pool = SFX_POOLS[poolName];
    if (!pool || !pool.files?.[0]) return false;

    this.stopLoop(loopKey, 0.025);

    const url = pool.files[0];
    if (!this.ctx || this.ctx.state === 'closed') return false;

    const buffer = this.assetLoader.getBuffer(url);
    if (!buffer) {
      this.assetLoader.load(url).catch(() => {});
      return false;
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
