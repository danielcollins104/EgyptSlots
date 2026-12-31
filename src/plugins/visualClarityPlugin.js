/**
 * Visual Clarity, Edge-Preserving Sharpening & Specular Highlight Plugin
 *
 * Elevates perceived visual fidelity across the entire Egypt Slots experience
 * with ZERO per-frame FPS cost:
 *  1. One-time Edge-Preserving Unsharp Mask (`sharpenCanvasInPlace`) applied
 *     to offscreen baked symbol canvases, 3D pop-out royals, expanding wild
 *     columns, and fluted gold reel pillars inside PhaserReelEngine.
 *  2. Subtle Jewel Specular Rim-Highlight (`applySpecularSheen`) baked into
 *     symbol sprites so 24k gold bezels and gemstones catch studio light.
 *  3. Tier-aware `data-visual-clarity` attribute synchronized live with
 *     `smoothPerformance` ('ultra' | 'balanced' | 'lite'), plus optional
 *     GPU-composited SVG micro-sharpen filter (`#dc-crisp-sharpen`) and
 *     runtime preset control (`window.__dcVisualClarity`).
 *
 * Safe to import and execute in Node.js unit-test environments without DOM.
 */

import { smoothPerformance } from './smoothPerformancePlugin.js';

const STORAGE_KEY = 'dc_visual_clarity_preset';
const SVG_FILTER_HOST_ID = 'dc-visual-clarity-svg-defs';

const CLARITY_PROFILES = Object.freeze({
  ultra: {
    id: 'ultra',
    sharpenStrength: 0.44,
    edgeThreshold: 4,
    specularAlpha: 0.22,
    contrastBoost: 1.05,
    saturationBoost: 1.08,
  },
  balanced: {
    id: 'balanced',
    sharpenStrength: 0.34,
    edgeThreshold: 5,
    specularAlpha: 0.18,
    contrastBoost: 1.04,
    saturationBoost: 1.06,
  },
  lite: {
    id: 'lite',
    sharpenStrength: 0.22,
    edgeThreshold: 6,
    specularAlpha: 0.14,
    contrastBoost: 1.02,
    saturationBoost: 1.04,
  },
  off: {
    id: 'off',
    sharpenStrength: 0,
    edgeThreshold: 255,
    specularAlpha: 0,
    contrastBoost: 1.0,
    saturationBoost: 1.0,
  },
});

class VisualClarityManager {
  constructor() {
    this.overridePreset = 'auto'; // 'auto' | 'ultra' | 'balanced' | 'lite' | 'off'
    this.activePreset = 'ultra';
    this.installed = false;
    this.sharpenedCount = 0;
    this.unsubscribePerf = null;
  }

  _resolvePresetFromPerfTier(perfTier) {
    if (this.overridePreset !== 'auto' && CLARITY_PROFILES[this.overridePreset]) {
      return this.overridePreset;
    }
    if (perfTier === 'lite') return 'lite';
    if (perfTier === 'balanced') return 'balanced';
    return 'ultra';
  }

  getProfile() {
    const resolved = this._resolvePresetFromPerfTier(smoothPerformance.getTier());
    this.activePreset = resolved;
    return CLARITY_PROFILES[resolved] || CLARITY_PROFILES.balanced;
  }

  _syncDom() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const profile = this.getProfile();
    document.documentElement.setAttribute('data-visual-clarity', profile.id);
    this._ensureSvgFilter();
  }

  _ensureSvgFilter() {
    if (typeof document === 'undefined' || !document.body) return;
    if (document.getElementById(SVG_FILTER_HOST_ID)) return;
    try {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('id', SVG_FILTER_HOST_ID);
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText =
        'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;opacity:0;';

      const defs = document.createElementNS(ns, 'defs');

      // Gentle 3x3 luminance-preserving crispness kernel (sum = 1.0, zero brightening shift)
      const filter = document.createElementNS(ns, 'filter');
      filter.setAttribute('id', 'dc-crisp-sharpen');
      filter.setAttribute('color-interpolation-filters', 'sRGB');

      const conv = document.createElementNS(ns, 'feConvolveMatrix');
      conv.setAttribute('order', '3');
      conv.setAttribute('kernelMatrix', '0 -0.14 0 -0.14 1.56 -0.14 0 -0.14 0');
      conv.setAttribute('preserveAlpha', 'true');
      conv.setAttribute('edgeMode', 'duplicate');

      filter.appendChild(conv);
      defs.appendChild(filter);
      svg.appendChild(defs);
      document.body.appendChild(svg);
    } catch {
      /* SVG filter injection is strictly progressive */
    }
  }

  install() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return this;
    if (this.installed) {
      this._syncDom();
      return this;
    }
    this.installed = true;

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && (saved === 'auto' || CLARITY_PROFILES[saved])) {
        this.overridePreset = saved;
      }
    } catch {
      /* storage unavailable */
    }

    this._syncDom();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this._ensureSvgFilter(), { once: true });
    }

    this.unsubscribePerf = smoothPerformance.subscribe(() => {
      this._syncDom();
    });

    try {
      window.__dcVisualClarity = {
        getStats: () => ({
          preset: this.activePreset,
          override: this.overridePreset,
          perfTier: smoothPerformance.getTier(),
          sharpenedSprites: this.sharpenedCount,
          profile: this.getProfile(),
        }),
        setPreset: (preset) => this.setPreset(preset),
      };
    } catch {
      /* read-only window */
    }

    return this;
  }

  setPreset(preset) {
    if (preset === 'auto' || CLARITY_PROFILES[preset]) {
      this.overridePreset = preset;
      try {
        localStorage.setItem(STORAGE_KEY, preset);
      } catch {
        /* ignore */
      }
      this._syncDom();
    }
    return this.getProfile();
  }

  /**
   * Edge-preserving 3x3 Unsharp Mask convolution applied once to an offscreen
   * canvas during sprite baking. Preserves alpha edges cleanly (never rings
   * transparent pixels) and uses a luminance threshold to avoid amplifying
   * flat-gradient noise.
   *
   * @param {HTMLCanvasElement} canvas
   * @param {{ strength?: number, threshold?: number, microContrast?: number }} [opts]
   */
  sharpenCanvasInPlace(canvas, opts = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') return canvas;
    const profile = this.getProfile();
    const strength =
      typeof opts.strength === 'number' ? opts.strength : profile.sharpenStrength;
    if (strength <= 0.01) return canvas;

    const w = canvas.width | 0;
    const h = canvas.height | 0;
    // Skip tiny canvases or excessively huge canvases (> 900k px) to guarantee fast boot
    if (w < 8 || h < 8 || w * h > 900000) return canvas;

    const ctx = canvas.getContext('2d', { willReadFrequently: true }) || canvas.getContext('2d');
    if (!ctx) return canvas;

    let imgData;
    try {
      imgData = ctx.getImageData(0, 0, w, h);
    } catch {
      // Cross-origin tainted canvas: fail safely without touching pixels
      return canvas;
    }

    const src = imgData.data;
    const out = new Uint8ClampedArray(src);
    const threshold =
      typeof opts.threshold === 'number' ? opts.threshold : profile.edgeThreshold;
    const contrast =
      typeof opts.microContrast === 'number' ? opts.microContrast : profile.contrastBoost;
    const sat = profile.saturationBoost;
    const rowStride = w * 4;

    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * rowStride;
      for (let x = 1; x < w - 1; x++) {
        const idx = rowOff + x * 4;
        const a = src[idx + 3];
        if (a < 24) continue;

        // Avoid ringing against fully transparent neighbors
        const aL = src[idx - 1];
        const aR = src[idx + 7];
        const aU = src[idx - rowStride + 3];
        const aD = src[idx + rowStride + 3];
        const edgeWeight = aL > 24 && aR > 24 && aU > 24 && aD > 24 ? 1.0 : 0.45;
        const k = strength * edgeWeight;

        const r = src[idx];
        const g = src[idx + 1];
        const b = src[idx + 2];

        // 4-neighbor average for crisp, halo-free unsharp delta
        const avgR =
          (src[idx - 4] + src[idx + 4] + src[idx - rowStride] + src[idx + rowStride]) * 0.25;
        const avgG =
          (src[idx - 3] + src[idx + 5] + src[idx - rowStride + 1] + src[idx + rowStride + 1]) *
          0.25;
        const avgB =
          (src[idx - 2] + src[idx + 6] + src[idx - rowStride + 2] + src[idx + rowStride + 2]) *
          0.25;

        const dR = r - avgR;
        const dG = g - avgG;
        const dB = b - avgB;
        const lumaDelta = Math.abs(0.299 * dR + 0.587 * dG + 0.114 * dB);

        let nr = r;
        let ng = g;
        let nb = b;

        if (lumaDelta >= threshold) {
          nr = r + dR * k;
          ng = g + dG * k;
          nb = b + dB * k;
        }

        // Gentle studio micro-contrast & jewel saturation pop
        if (contrast !== 1.0 || sat !== 1.0) {
          nr = (nr - 128) * contrast + 128;
          ng = (ng - 128) * contrast + 128;
          nb = (nb - 128) * contrast + 128;
          const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          nr = lum + (nr - lum) * sat;
          ng = lum + (ng - lum) * sat;
          nb = lum + (nb - lum) * sat;
        }

        out[idx] = nr;
        out[idx + 1] = ng;
        out[idx + 2] = nb;
      }
    }

    imgData.data.set(out);
    ctx.putImageData(imgData, 0, 0);
    this.sharpenedCount += 1;
    return canvas;
  }

  /**
   * Paints a subtle diagonal studio specular highlight across a baked tile canvas
   * (masked strictly to existing opaque pixels via `source-atop` so transparent
   * silhouettes stay razor-clean).
   *
   * @param {HTMLCanvasElement} canvas
   * @param {number} [alphaOverride]
   */
  applySpecularSheen(canvas, alphaOverride) {
    if (!canvas || typeof canvas.getContext !== 'function') return canvas;
    const profile = this.getProfile();
    const alpha =
      typeof alphaOverride === 'number' ? alphaOverride : profile.specularAlpha;
    if (alpha <= 0.01) return canvas;

    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const w = canvas.width;
    const h = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';

    // Crisp upper-left golden studio key light catch
    const sheen = ctx.createLinearGradient(0, 0, w * 0.72, h * 0.68);
    sheen.addColorStop(0, `rgba(255, 250, 224, ${alpha.toFixed(3)})`);
    sheen.addColorStop(0.28, `rgba(255, 236, 168, ${(alpha * 0.42).toFixed(3)})`);
    sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return canvas;
  }
}

export const visualClarity = new VisualClarityManager();

export function installVisualClarityPlugin() {
  return visualClarity.install();
}

export default visualClarity;
