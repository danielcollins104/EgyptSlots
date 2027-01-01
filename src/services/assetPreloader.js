// ============================================================================
// HIGH-EFFICIENCY ASSET PRELOADER & TELEMETRY ENGINE
// ============================================================================
// Preloads & GPU-decodes all critical textures, 3D symbols, reel frames,
// guardian artwork, and pre-warms off-thread chroma-keyed Blob URLs so Spin #1
// and Guardian stage transitions run with zero texture upload or CPU stutter.
// ============================================================================

import { THEME_ASSETS, GUARDIANS } from '../config/slotConfig';
import { prewarmKeyedTextures } from '../plugins/smoothPerformancePlugin';

export const CRITICAL_ASSET_MANIFEST = [
  // 1. Stage Environment & High-DPI Frame
  { id: 'bg_lowres', src: THEME_ASSETS.mainBackgroundLowRes || '/assets/background/background_lowres.jpg', category: 'env' },
  { id: 'bg_main', src: THEME_ASSETS.mainBackground || '/assets/background/background.webp', category: 'env' },
  { id: 'reel_frame', src: THEME_ASSETS.reelFrameImage || '/assets/reel/reel_frame_filled.webp', category: 'reel' },
  { id: 'reel_glow', src: THEME_ASSETS.reelGlowImage || '/assets/psd/reel_glow.webp', category: 'reel' },
  { id: 'reel_net', src: THEME_ASSETS.reelNetImage || '/assets/psd/reel_net.png', category: 'reel' },
  { id: 'wild_glow', src: THEME_ASSETS.wildGlowImage1 || '/assets/psd/wild_glow_01.png', category: 'fx' },
  { id: 'anubis_tall_bg', src: THEME_ASSETS.tallColumnBgImage || '/assets/psd/anubis_tall_bg.png', category: 'fx' },

  // 2. Neon Guardians (Dormant Stone Statues + Base, Charged Tier 2, and Apex Tier 3)
  { id: 'char_anubis_stone', src: GUARDIANS.left.stoneStatueImage, category: 'guardian' },
  { id: 'char_bastet_stone', src: GUARDIANS.right.stoneStatueImage, category: 'guardian' },
  { id: 'char_anubis_base', src: GUARDIANS.left.bodyImage, category: 'guardian' },
  { id: 'char_bastet_base', src: GUARDIANS.right.bodyImage, category: 'guardian' },
  { id: 'char_anubis_charged', src: GUARDIANS.left.chargedBodyImage, category: 'guardian' },
  { id: 'char_bastet_charged', src: GUARDIANS.right.chargedBodyImage, category: 'guardian' },
  { id: 'char_anubis_apex', src: GUARDIANS.left.apexBodyImage, category: 'guardian' },
  { id: 'char_bastet_apex', src: GUARDIANS.right.apexBodyImage, category: 'guardian' },

  // 3. High-Tier Egyptian Relic Symbols (Full & Pop-Out Art)
  { id: 'sym_wild', src: '/assets/symbols/wild/wild.png', category: 'symbol' },
  { id: 'sym_scarab', src: '/assets/symbols/high/high_scarab.png', category: 'symbol' },
  { id: 'sym_scarab_pop', src: '/assets/symbols/high/high_scarab_no_frame.png', category: 'symbol' },
  { id: 'sym_eye', src: '/assets/symbols/high/high_eye.png', category: 'symbol' },
  { id: 'sym_eye_pop', src: '/assets/symbols/high/high_eye_no_frame.png', category: 'symbol' },
  { id: 'sym_ankh', src: '/assets/symbols/high/high_ankh.png', category: 'symbol' },
  { id: 'sym_ankh_pop', src: '/assets/symbols/high/high_ankh_no_frame.png', category: 'symbol' },
  { id: 'sym_necklace', src: '/assets/symbols/high/high_necklace.png', category: 'symbol' },
  { id: 'sym_necklace_pop', src: '/assets/symbols/high/high_necklace_no_frame.png', category: 'symbol' },

  // 4. UI Chrome, Controls & Branding
  { id: 'brand_logo', src: '/assets/psd/logo_long_frame.webp', category: 'ui' },
  { id: 'cabinet_logo', src: '/assets/neon/dc_enterprises_wide_logo.webp', category: 'ui' },
  { id: 'gold_numbers', src: '/assets/psd/numbers_beauty_01.webp', category: 'ui' },
  { id: 'btn_spin_glow', src: '/assets/psd/btn_spin_glow.png', category: 'ui' },
  { id: 'btn_spin_base', src: '/assets/psd/btn_spin_base.png', category: 'ui' },
];

class AssetPreloader {
  constructor() {
    this.cache = new Map();
    this.total = CRITICAL_ASSET_MANIFEST.length;
    this.loaded = 0;
    this.isComplete = false;
    this.subscribers = new Set();
    this.promise = null;
    this.currentAsset = '';
    this.lowResLoaded = false;
    this.highResLoaded = false;
  }

  getStage(pct) {
    if (pct < 25) return 'Awakening Neon Guardians...';
    if (pct < 55) return 'Forging 3D Relic Reels...';
    if (pct < 80) return 'Tuning Temple Soundstage & Jackpots...';
    if (pct < 100) return 'Harmonizing Solfeggio Frequencies...';
    return 'Royal Vault Unlocked • Ready to Spin!';
  }

  getState() {
    const pct = this.total > 0 ? Math.min(100, Math.round((this.loaded / this.total) * 100)) : 100;
    return {
      loaded: this.loaded,
      total: this.total,
      percent: this.isComplete ? 100 : pct,
      stage: this.getStage(this.isComplete ? 100 : pct),
      currentAsset: this.currentAsset,
      isComplete: this.isComplete,
      lowResLoaded: this.lowResLoaded,
      highResLoaded: this.highResLoaded,
    };
  }

  subscribe(callback) {
    this.subscribers.add(callback);
    callback(this.getState());
    return () => {
      this.subscribers.delete(callback);
    };
  }

  _notify() {
    const state = this.getState();
    this.subscribers.forEach((fn) => {
      try {
        fn(state);
      } catch (err) {
        console.error('[AssetPreloader] Listener error:', err);
      }
    });
  }

  getCachedImage(src) {
    return src ? this.cache.get(src) || null : null;
  }

  loadImage(item) {
    if (!item.src) {
      this._onAssetDone(item.id);
      return Promise.resolve(null);
    }

    if (this.cache.has(item.src)) {
      this._onAssetDone(item.id);
      return Promise.resolve(this.cache.get(item.src));
    }

    const isLite =
      typeof document !== 'undefined' &&
      document.documentElement?.getAttribute('data-perf-tier') === 'lite';

    return new Promise((resolve) => {
      let settled = false;
      const done = (imgOrNull) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        this._onAssetDone(item.id);
        resolve(imgOrNull);
      };

      // Hard per-image timeout so a stalled mobile WebView / network fetch never freezes the splash
      const timeoutId = setTimeout(() => {
        done(null);
      }, 3000);

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        const finalize = () => {
          this.cache.set(item.src, img);
          if (item.id === 'bg_lowres') this.lowResLoaded = true;
          if (item.id === 'bg_main') this.highResLoaded = true;
          done(img);
        };
        // Pre-decode reel & symbol textures off-thread on capable hardware, bounded by a 600ms timeout
        // so slow/low-RAM Android GPUs (e.g. Moto G Stylus) never stall in img.decode()
        if (!isLite && item.category === 'symbol' && typeof img.decode === 'function') {
          let decodeTimer = null;
          const finishDecode = () => {
            if (decodeTimer) {
              clearTimeout(decodeTimer);
              decodeTimer = null;
            }
            finalize();
          };
          decodeTimer = setTimeout(finishDecode, 600);
          img.decode().then(finishDecode, finishDecode);
        } else {
          finalize();
        }
      };
      img.onerror = () => {
        console.warn(`[AssetPreloader] Warning: could not load ${item.src}, continuing.`);
        done(null);
      };
      img.src = item.src;
    });
  }

  _onAssetDone(id) {
    this.loaded++;
    this.currentAsset = id;
    if (this.loaded >= this.total) {
      this.isComplete = true;
    }
    this._notify();
  }

  preloadAll() {
    if (this.promise) return this.promise;

    this.promise = new Promise(async (resolve) => {
      let resolved = false;
      const finishAll = () => {
        if (resolved) return;
        resolved = true;
        clearTimeout(safetyTimer);
        this.isComplete = true;
        this.loaded = this.total;
        this._notify();
        resolve(true);
      };

      // 0a. Real overall safety timeout started UP FRONT (before any await) so poor mobile networks
      //     or Android WebView quirks can NEVER hang the splash preloader bar.
      const safetyTimer = setTimeout(() => {
        finishAll();
      }, 5000);

      // 0b. Yield bandwidth to the primary LCP Hero Image (#lcp-hero-img) first so secondary
      //     game textures never compete with Largest Contentful Paint on 3G/mobile networks.
      try {
        if (typeof document !== 'undefined') {
          const lcpImg = document.getElementById('lcp-hero-img');
          if (lcpImg && !lcpImg.complete) {
            await new Promise((r) => {
              const done = () => r();
              lcpImg.addEventListener('load', done, { once: true });
              lcpImg.addEventListener('error', done, { once: true });
              setTimeout(done, 1200);
            });
          }
          if (typeof requestAnimationFrame === 'function') {
            await new Promise((r) => {
              const done = () => r();
              const rafFallback = setTimeout(done, 120);
              requestAnimationFrame(() => {
                clearTimeout(rafFallback);
                done();
              });
            });
          }
        }
      } catch (_) {}

      // 1. Load fonts readiness if available (non-blocking)
      try {
        if (typeof document !== 'undefined' && document.fonts) {
          document.fonts.ready.catch(() => {});
        }
      } catch (_) {}

      // 2. Load low-res background first for instant visual feedback on mobile
      const lowResItem = CRITICAL_ASSET_MANIFEST.find((a) => a.id === 'bg_lowres');
      if (lowResItem) {
        await this.loadImage(lowResItem);
      }

      // 3. On mobile/lite hardware, keep concurrency gentle (batchSize=2) and skip hidden
      //    desktop-only high-tier guardian images during boot so 4GB phones never spike RAM/CPU.
      const isMobileOrLite =
        typeof window !== 'undefined' &&
        (window.innerWidth <= 920 ||
          document.documentElement?.getAttribute('data-perf-tier') === 'lite');

      const remaining = CRITICAL_ASSET_MANIFEST.filter((a) => {
        if (a.id === 'bg_lowres') return false;
        if (
          isMobileOrLite &&
          (a.id === 'char_anubis_charged' ||
            a.id === 'char_bastet_charged' ||
            a.id === 'char_anubis_apex' ||
            a.id === 'char_bastet_apex')
        ) {
          this._onAssetDone(a.id);
          return false;
        }
        return true;
      });

      const batchSize = isMobileOrLite ? 2 : 6;
      for (let i = 0; i < remaining.length; i += batchSize) {
        if (resolved) break;
        const batch = remaining.slice(i, i + batchSize);
        await Promise.all(batch.map((item) => this.loadImage(item)));
      }

      finishAll();

      // 4. Quietly pre-warm chroma-keyed Guardian Blob URLs off-thread
      //    only after splash/boot settles so mobile splash screens stay 100% responsive.
      prewarmKeyedTextures([
        { src: GUARDIANS.left.bodyImage, threshold: 26, feather: 44 },
        { src: GUARDIANS.right.bodyImage, threshold: 26, feather: 44 },
        { src: GUARDIANS.left.chargedBodyImage, threshold: 26, feather: 44 },
        { src: GUARDIANS.right.chargedBodyImage, threshold: 26, feather: 44 },
        { src: GUARDIANS.left.apexBodyImage, threshold: 26, feather: 44 },
        { src: GUARDIANS.right.apexBodyImage, threshold: 26, feather: 44 },
      ]);
    });

    return this.promise;
  }
}

export const assetPreloader = new AssetPreloader();
export const getCachedImage = (src) => assetPreloader.getCachedImage(src);

// Automatically begin preloading immediately on browser execution
if (typeof window !== 'undefined') {
  assetPreloader.preloadAll();
}
