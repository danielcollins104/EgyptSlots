// ============================================================================
// PRIORITY-TIERED WEB AUDIO ASSET LOADER (OFFLINE & MOBILE RESILIENT)
// ============================================================================
// Decodes compressed MP3 assets into in-memory Web Audio AudioBuffers with:
// - Tiered lazy preloading ('critical' -> 'gameplay' -> 'bonus' on demand)
// - Bounded concurrency (never saturates mobile radio or main thread)
// - Deduplicated in-flight requests + timeout & offline retry cooldowns
// - Zero unhandled rejections when offline or when AudioContext is unavailable
// ============================================================================

import { getFilesByPreloadTier } from './audioManifest.js';

export class AudioAssetLoader {
  constructor({ maxConcurrent = 4, fetchTimeoutMs = 7000, retryCooldownMs = 15000 } = {}) {
    this.maxConcurrent = maxConcurrent;
    this.fetchTimeoutMs = fetchTimeoutMs;
    this.retryCooldownMs = retryCooldownMs;
    this.buffers = new Map();
    this.inFlight = new Map();
    this.failedAt = new Map();
    this.queue = [];
    this.activeCount = 0;
    this.ctx = null;
    this.preloadedTiers = new Set();
  }

  setAudioContext(ctx) {
    this.ctx = ctx || null;
  }

  has(url) {
    return this.buffers.has(url);
  }

  getBuffer(url) {
    return this.buffers.get(url) || null;
  }

  getStats() {
    return {
      cachedCount: this.buffers.size,
      inFlightCount: this.inFlight.size,
      queuedCount: this.queue.length,
      failedCount: this.failedAt.size,
      preloadedTiers: Array.from(this.preloadedTiers),
    };
  }

  /**
   * Loads and decodes a single audio file into an AudioBuffer.
   * Returns null gracefully on network loss, offline mode, or missing AudioContext.
   */
  load(url) {
    if (!url || !this.ctx || typeof fetch !== 'function' || typeof this.ctx.decodeAudioData !== 'function') {
      return Promise.resolve(null);
    }
    if (this.buffers.has(url)) {
      return Promise.resolve(this.buffers.get(url));
    }
    if (this.inFlight.has(url)) {
      return this.inFlight.get(url);
    }

    // Back off briefly if a previous network attempt failed (e.g. offline tunnel)
    const lastFail = this.failedAt.get(url);
    if (lastFail && Date.now() - lastFail < this.retryCooldownMs) {
      return Promise.resolve(null);
    }

    const promise = new Promise((resolve) => {
      this.queue.push({ url, resolve });
      this._drainQueue();
    });
    this.inFlight.set(url, promise);
    return promise;
  }

  _drainQueue() {
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const task = this.queue.shift();
      this.activeCount++;
      this._fetchAndDecode(task.url)
        .then((buf) => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.inFlight.delete(task.url);
          if (buf) {
            this.buffers.set(task.url, buf);
            this.failedAt.delete(task.url);
          } else {
            this.failedAt.set(task.url, Date.now());
          }
          task.resolve(buf);
          this._drainQueue();
        })
        .catch(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.inFlight.delete(task.url);
          this.failedAt.set(task.url, Date.now());
          task.resolve(null);
          this._drainQueue();
        });
    }
  }

  async _fetchAndDecode(url) {
    if (!this.ctx || this.ctx.state === 'closed') return null;

    let controller = null;
    let timer = null;
    try {
      const opts = { cache: 'force-cache' };
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        opts.signal = controller.signal;
        timer = setTimeout(() => {
          try {
            controller.abort();
          } catch (_) {}
        }, this.fetchTimeoutMs);
      }

      const res = await fetch(url, opts);
      if (!res || !res.ok) return null;
      const arrayBuf = await res.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength === 0) return null;
      if (!this.ctx || this.ctx.state === 'closed') return null;

      // Support both promise and callback-based decodeAudioData (older Safari)
      const decoded = await new Promise((resolve) => {
        try {
          const maybePromise = this.ctx.decodeAudioData(
            arrayBuf.slice(0),
            (audioBuf) => resolve(audioBuf || null),
            () => resolve(null)
          );
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then((buf) => resolve(buf || null), () => resolve(null));
          }
        } catch (_) {
          resolve(null);
        }
      });

      return decoded || null;
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Non-blocking preload of a named priority tier ('critical' | 'gameplay' | 'bonus').
   */
  preloadTier(tier = 'critical') {
    if (this.preloadedTiers.has(tier)) return Promise.resolve([]);
    if (!this.ctx) return Promise.resolve([]);
    this.preloadedTiers.add(tier);
    const urls = getFilesByPreloadTier(tier);
    return Promise.all(urls.map((u) => this.load(u)));
  }

  /**
   * Preloads a specific list of URLs on demand (e.g. when entering a bonus round).
   */
  preloadUrls(urls = []) {
    if (!Array.isArray(urls) || !this.ctx) return Promise.resolve([]);
    return Promise.all(urls.map((u) => this.load(u)));
  }

  clearCache() {
    this.buffers.clear();
    this.failedAt.clear();
    this.preloadedTiers.clear();
    this.queue.length = 0;
  }
}
