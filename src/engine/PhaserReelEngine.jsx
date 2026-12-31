import React, { useEffect, useRef, useImperativeHandle, forwardRef, memo } from 'react';
import gsap from 'gsap';
import { SYMBOLS, THEME_ASSETS, GUARDIANS, PAYLINES } from '../config/slotConfig';
import { REEL_STRIPS } from './math/ReelStripModel';
import { anticipationDirector, ANTICIPATION_TIERS } from './anticipation/AnticipationDirector';
import { soundEngine } from '../audio/soundEngine';
import { ambientMusicEngine } from '../audio/ambientMusicEngine';
import { audioManager } from '../audio/AudioManager';
import {
  smoothPerformance,
  yieldToMain,
  yieldAfterFrame,
  keyImageToCanvasAsync,
} from '../plugins/smoothPerformancePlugin';
import { tactileImpact } from '../plugins/tactileImpactPlugin';
import { visualClarity } from '../plugins/visualClarityPlugin';
import { getCachedImage } from '../services/assetPreloader';
import { experienceEventManager } from '../experience/ExperienceEventManager';
import { visualFeedbackEngine } from '../experience/VisualFeedbackEngine';
import { playerPreferenceManager } from '../experience/PlayerPreferenceManager';
import { applyReducedMotionSpinCurve } from './spinLifecycle';

// Native internal resolution (exact 5:3 aspect ratio matching 1315x789 PSD reel_net)
const GAME_W = 850;
const GAME_H = 510;
const COLS = 5;
const ROWS = 3;
const COL_W = GAME_W / COLS; // 170
const ROW_H = GAME_H / ROWS; // 170
const STRIP_SIZE = 7;

// Lookup table mapping symbol ID -> symbol config, plus calibrated 72-stop physical strips per column
const SYMBOL_BY_ID = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));
const NON_EXPANDING_SYMBOLS = SYMBOLS.filter((s) => !s.isExpanding);
const COLUMN_STRIPS = REEL_STRIPS.map((stripIds) =>
  stripIds.map((id) => SYMBOL_BY_ID[id] || NON_EXPANDING_SYMBOLS[0])
);

/**
 * Returns the target HiDPI / Retina backing-store scale factor.
 * Sharpness follows the display's devicePixelRatio, capped by the active
 * performance profile so 2x/3x phones and Retina desktops stay crisp.
 */
function getCanvasDpr() {
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cap = smoothPerformance.getProfile()?.maxCanvasDpr || 2;
  return Math.min(cap, Math.max(1, rawDpr));
}

/**
 * Finds the authentic physical strip neighbors (peekAbove & peekBelow) for a 3-row target window
 * on column `colIndex`, falling back gracefully when bonus/special overrides synthesize symbols.
 */
function findStripNeighbors(colIndex, targetSymbols, fallbackIdx = 0) {
  const strip = COLUMN_STRIPS[colIndex] || NON_EXPANDING_SYMBOLS;
  const len = strip.length;
  if (targetSymbols && targetSymbols.length >= 3) {
    const id0 = targetSymbols[0]?.id;
    const id1 = targetSymbols[1]?.id;
    const id2 = targetSymbols[2]?.id;
    for (let i = 0; i < len; i++) {
      if (
        strip[i].id === id0 &&
        strip[(i + 1) % len].id === id1 &&
        strip[(i + 2) % len].id === id2
      ) {
        return {
          peekAbove: strip[(i - 1 + len) % len],
          peekBelow: strip[(i + 3) % len],
          stripIndex: i,
        };
      }
    }
  }
  const safeIdx = ((fallbackIdx % len) + len) % len;
  return {
    peekAbove: strip[(safeIdx - 1 + len) % len],
    peekBelow: strip[(safeIdx + 3) % len],
    stripIndex: safeIdx,
  };
}

/**
 * Pre-bakes a cinema-grade 180-degree shutter directional vertical motion-blur sprite
 * using a fast 2-pass premultiplied-alpha 1D vertical box convolution (<0.5ms per symbol at startup,
 * 0.00ms runtime filter overhead at 60/120Hz!). Eliminates 60Hz stroboscopic aliasing during fast spins.
 */
function createMotionBlurSprite(sourceCan, r1 = 12, r2 = 9) {
  if (!sourceCan || !sourceCan.width || !sourceCan.height) return sourceCan;
  const logicalW = sourceCan.__lw || sourceCan.width;
  const logicalH = sourceCan.__lh || sourceCan.height;
  const dprScale = Math.max(1, sourceCan.width / logicalW);
  const sr1 = Math.max(1, Math.round(r1 * dprScale));
  const sr2 = Math.max(1, Math.round(r2 * dprScale));
  const padY = sr1 + sr2 + Math.ceil(2 * dprScale);
  const cw = sourceCan.width;
  const ch = sourceCan.height + padY * 2;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  canvas.__lw = logicalW;
  canvas.__lh = ch / dprScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return sourceCan;

  // On 'lite' mobile GPUs (e.g. Moto G Stylus Adreno 610 / Mali-G52), avoid synchronous
  // getImageData() GPU readbacks during boot; use a zero-readback multi-tap smear instead.
  if (smoothPerformance.getTier() === 'lite') {
    const taps = 5;
    const span = sr1 + sr2;
    for (let i = 0; i < taps; i++) {
      const u = (i / (taps - 1)) * 2 - 1;
      ctx.globalAlpha = 0.34 * Math.exp(-1.2 * u * u);
      ctx.drawImage(sourceCan, 0, padY + u * span);
    }
    ctx.globalAlpha = 1;
    return canvas;
  }

  ctx.drawImage(sourceCan, 0, padY);

  try {
    const imgData = ctx.getImageData(0, 0, cw, ch);
    const data = imgData.data;

    const pr = new Float32Array(ch);
    const pg = new Float32Array(ch);
    const pb = new Float32Array(ch);
    const pa = new Float32Array(ch);
    const tr = new Float32Array(ch);
    const tg = new Float32Array(ch);
    const tb = new Float32Array(ch);
    const ta = new Float32Array(ch);
    const prefix = new Float32Array(ch + 1);

    const blur1D = (src, dst, radius) => {
      prefix[0] = 0;
      for (let y = 0; y < ch; y++) {
        prefix[y + 1] = prefix[y] + src[y];
      }
      const win = radius * 2 + 1;
      for (let y = 0; y < ch; y++) {
        const y0 = y - radius < 0 ? 0 : y - radius;
        const y1 = y + radius >= ch ? ch - 1 : y + radius;
        dst[y] = (prefix[y1 + 1] - prefix[y0]) / win;
      }
    };

    for (let x = 0; x < cw; x++) {
      // 1. Read column & premultiply alpha to prevent dark fringe bleeding
      for (let y = 0; y < ch; y++) {
        const off = (y * cw + x) * 4;
        const a = data[off + 3];
        const af = a / 255;
        pr[y] = data[off] * af;
        pg[y] = data[off + 1] * af;
        pb[y] = data[off + 2] * af;
        pa[y] = a;
      }

      // 2. Two-pass vertical box blur -> smooth tent/Gaussian directional motion streak
      blur1D(pr, tr, sr1);
      blur1D(pg, tg, sr1);
      blur1D(pb, tb, sr1);
      blur1D(pa, ta, sr1);

      blur1D(tr, pr, sr2);
      blur1D(tg, pg, sr2);
      blur1D(tb, pb, sr2);
      blur1D(ta, pa, sr2);

      // 3. Unpremultiply & write back
      for (let y = 0; y < ch; y++) {
        const off = (y * cw + x) * 4;
        const a = pa[y];
        if (a > 0.5) {
          const invA = 255 / a;
          data[off] = Math.min(255, Math.round(pr[y] * invA));
          data[off + 1] = Math.min(255, Math.round(pg[y] * invA));
          data[off + 2] = Math.min(255, Math.round(pb[y] * invA));
          data[off + 3] = Math.min(255, Math.round(a));
        } else {
          data[off] = 0;
          data[off + 1] = 0;
          data[off + 2] = 0;
          data[off + 3] = 0;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } catch (_) {
    // Fallback multi-tap vertical smear if getImageData is unavailable in a mocked canvas
    ctx.clearRect(0, 0, cw, ch);
    const taps = 9;
    const span = sr1 + sr2;
    for (let i = 0; i < taps; i++) {
      const u = (i / (taps - 1)) * 2 - 1;
      ctx.globalAlpha = 0.24 * Math.exp(-1.5 * u * u);
      ctx.drawImage(sourceCan, 0, padY + u * span);
    }
    ctx.globalAlpha = 1;
    return canvas;
  }
}

// Precomputed zero-allocation cell coordinate lookup tables (eliminates per-frame string GC in 60/120Hz loop)
const CELL_DASH_KEYS = Array.from({ length: COLS }, (_, c) =>
  Array.from({ length: ROWS }, (__, r) => `${c}-${r}`)
);
const CELL_COMMA_KEYS = Array.from({ length: COLS }, (_, c) =>
  Array.from({ length: ROWS }, (__, r) => `${c},${r}`)
);

// Module-level baked sprite cache so remounts or posture transitions cost 0ms
const GLOBAL_SPRITE_CACHE = {};

/**
 * Draws a glossy 3D cabochon gemstone at (cx, cy) with gold bezel setting.
 */
function drawCabochonGem(ctx, cx, cy, rx, ry, primaryColor, highlightColor) {
  ctx.save();
  ctx.translate(cx, cy);

  // Gold bezel rim
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 3, ry + 3, 0, 0, Math.PI * 2);
  const goldGrad = ctx.createLinearGradient(-rx, -ry, rx, ry);
  goldGrad.addColorStop(0, '#fff3b0');
  goldGrad.addColorStop(0.5, '#d97706');
  goldGrad.addColorStop(1, '#78350f');
  ctx.fillStyle = goldGrad;
  ctx.fill();

  // Translucent cabochon gem body
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  const gemGrad = ctx.createRadialGradient(-rx * 0.3, -ry * 0.3, rx * 0.1, 0, 0, Math.max(rx, ry));
  gemGrad.addColorStop(0, highlightColor);
  gemGrad.addColorStop(0.55, primaryColor);
  gemGrad.addColorStop(1, '#090214');
  ctx.fillStyle = gemGrad;
  ctx.fill();

  // Specular glass highlight (warm golden luster, no harsh white)
  ctx.beginPath();
  ctx.ellipse(-rx * 0.28, -ry * 0.32, rx * 0.42, ry * 0.25, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
  ctx.fill();

  ctx.restore();
}

/**
 * Synthesizes a 3D Pop-Out Royal Symbol (A, K, Q, J) matching the exact art style of
 * the reference folder (`high_scarab.png`, `high_eye.png`, `high_ankh.png`, `high_necklace.png`):
 *  1. Recessed rounded-square tile frame with a thin brushed 24k gold rim and a rich
 *     velvet jewel-toned inner cushion (`74%` of cell size).
 *  2. A chunky, multi-layer 3D extruded gold & cabochon-gemstone letter tilted at a dynamic
 *     angle that physically bursts OUT past the edges of the gold tile frame (`112%` of cell size)
 *     and casts a deep drop shadow onto the tile below!
 */
function create3DPopOutRoyalSprites(sym, size) {
  const dpr = getCanvasDpr();
  const pxSize = Math.round(size * dpr);

  // 1. Create the recessed velvet & brushed-gold tile frame canvas (Retina supersampled)
  const frameCan = document.createElement('canvas');
  frameCan.width = pxSize;
  frameCan.height = pxSize;
  frameCan.__lw = size;
  frameCan.__lh = size;
  const fCtx = frameCan.getContext('2d');
  fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Larger tiles with less space between each other
  const tileSize = Math.round(size * 0.85);
  const tileX = Math.round((size - tileSize) / 2);
  const tileY = Math.round((size - tileSize) / 2);
  const radius = Math.round(tileSize * 0.16);

  // Outer drop shadow of the tile itself
  const isLiteRoyal = smoothPerformance.getTier() === 'lite';
  fCtx.save();
  if (!isLiteRoyal) {
    fCtx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    fCtx.shadowBlur = 10;
    fCtx.shadowOffsetY = 5;
  } else {
    fCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    fCtx.beginPath();
    fCtx.roundRect(tileX, tileY + 4, tileSize, tileSize, radius);
    fCtx.fill();
  }

  // Brushed 24k Gold Bezel Rim
  const rimGrad = fCtx.createLinearGradient(tileX, tileY, tileX + tileSize, tileY + tileSize);
  rimGrad.addColorStop(0, '#fef08a');
  rimGrad.addColorStop(0.3, '#f59e0b');
  rimGrad.addColorStop(0.7, '#b45309');
  rimGrad.addColorStop(1, '#fde047');

  fCtx.fillStyle = rimGrad;
  fCtx.beginPath();
  fCtx.roundRect(tileX, tileY, tileSize, tileSize, radius);
  fCtx.fill();
  fCtx.restore();

  // Inner dark gold bevel groove
  const pad = 6;
  fCtx.strokeStyle = '#451a03';
  fCtx.lineWidth = 2;
  fCtx.beginPath();
  fCtx.roundRect(tileX + pad, tileY + pad, tileSize - pad * 2, tileSize - pad * 2, radius - 3);
  fCtx.stroke();

  // Rich Velvet Jewel-Toned Cushion Interior
  const cushionGrad = fCtx.createRadialGradient(
    size * 0.45,
    size * 0.42,
    tileSize * 0.08,
    size * 0.5,
    size * 0.5,
    tileSize * 0.65
  );
  cushionGrad.addColorStop(0, sym.tileBgStart);
  cushionGrad.addColorStop(1, sym.tileBgEnd);

  fCtx.fillStyle = cushionGrad;
  fCtx.beginPath();
  fCtx.roundRect(tileX + pad, tileY + pad, tileSize - pad * 2, tileSize - pad * 2, radius - 3);
  fCtx.fill();

  // Subtle inner vignette shadow inside the tile frame
  fCtx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  fCtx.lineWidth = 4;
  fCtx.beginPath();
  fCtx.roundRect(
    tileX + pad + 2,
    tileY + pad + 2,
    tileSize - (pad + 2) * 2,
    tileSize - (pad + 2) * 2,
    radius - 4
  );
  fCtx.stroke();

  // 2. Create the 3D Pop-Out Tilted Gold & Gemstone Letter Artifact Canvas (Retina supersampled)
  const artCan = document.createElement('canvas');
  artCan.width = pxSize;
  artCan.height = pxSize;
  artCan.__lw = size;
  artCan.__lh = size;
  const aCtx = artCan.getContext('2d');
  aCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = size / 2;
  const cy = size / 2 + 6;
  const tiltRad = ((sym.tiltDeg || -6) * Math.PI) / 180;

  aCtx.save();
  aCtx.translate(cx, cy);
  aCtx.rotate(tiltRad);

  const isTen = sym.letter === '10';
  const fSize = isTen ? 100 : 132;
  const fontStr = `900 ${fSize}px 'Cinzel Decorative', 'Amarante', 'Cinzel', serif`;
  aCtx.font = fontStr;
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';

  // Cast deep 3D shadow onto the tile underneath so the letter floats above the frame!
  aCtx.save();
  aCtx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  if (!isLiteRoyal) {
    aCtx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    aCtx.shadowBlur = 12;
    aCtx.shadowOffsetX = 6;
    aCtx.shadowOffsetY = 12;
  }
  aCtx.fillText(sym.letter, 4, 10);
  aCtx.restore();

  // 3D Solid Gold Extrusion Stack (12 layers from deep bronze to warm gold)
  for (let depth = 11; depth >= 1; depth--) {
    const ratio = depth / 11;
    aCtx.fillStyle = ratio > 0.5 ? '#5c2404' : '#92400e';
    aCtx.strokeStyle = '#451a03';
    aCtx.lineWidth = 6;
    aCtx.lineJoin = 'round';
    aCtx.strokeText(sym.letter, depth * 0.7, depth * 1.15);
    aCtx.fillText(sym.letter, depth * 0.7, depth * 1.15);
  }

  // Outer Crisp Obsidian Shadow / Contrast Rim (replaces blurry white stroke with sharp dark outline)
  aCtx.lineJoin = 'round';
  aCtx.lineWidth = 14;
  aCtx.strokeStyle = '#270c02';
  aCtx.strokeText(sym.letter, 0, 0);

  // Outer 24k Gold Beveled Rim of the Letter (pure gold palette: NO white)
  const outerGold = aCtx.createLinearGradient(-55, -65, 55, 65);
  outerGold.addColorStop(0, '#fef08a');
  outerGold.addColorStop(0.3, '#fbbf24');
  outerGold.addColorStop(0.65, '#d97706');
  outerGold.addColorStop(1, '#92400e');

  aCtx.lineJoin = 'round';
  aCtx.lineWidth = 10;
  aCtx.strokeStyle = outerGold;
  aCtx.strokeText(sym.letter, 0, 0);

  // Inner Recessed Jewel Channel inside the 3D Gold Letter
  const innerJewel = aCtx.createLinearGradient(-40, -60, 40, 60);
  innerJewel.addColorStop(0, sym.gemHighlight);
  innerJewel.addColorStop(0.45, sym.gemPrimary);
  innerJewel.addColorStop(1, sym.tileBgEnd);

  aCtx.fillStyle = innerJewel;
  aCtx.fillText(sym.letter, 0, 0);

  // Warm 24k Gold Inner Bevel Accent (NO white stroke!)
  aCtx.lineWidth = 1.6;
  aCtx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
  aCtx.strokeText(sym.letter, 0, 0);

  // Add 3D Cabochon Gemstones & Pharaonic Crown/Wings (warm gold highlights, NO harsh white)
  // Top Crown / Emblem
  drawCabochonGem(aCtx, 0, -54, 14, 10, sym.gemPrimary, sym.gemHighlight);
  drawCabochonGem(aCtx, -22, -48, 7, 5, sym.gemSecondary, '#fde047');
  drawCabochonGem(aCtx, 22, -48, 7, 5, sym.gemSecondary, '#fde047');

  // Center / Base Cabochon Gems
  drawCabochonGem(aCtx, -24, 18, 8, 8, sym.gemPrimary, sym.gemHighlight);
  drawCabochonGem(aCtx, 24, 18, 8, 8, sym.gemPrimary, sym.gemHighlight);
  drawCabochonGem(aCtx, 0, 46, 11, 8, sym.gemSecondary, '#fde047');

  aCtx.restore();

  // 3. Composite Normal Sprite (Frame + Pop-Out Artifact at native HiDPI)
  const normalCan = document.createElement('canvas');
  normalCan.width = pxSize;
  normalCan.height = pxSize;
  normalCan.__lw = size;
  normalCan.__lh = size;
  const nCtx = normalCan.getContext('2d');
  nCtx.drawImage(frameCan, 0, 0);
  nCtx.drawImage(artCan, 0, 0);
  visualClarity.applySpecularSheen(normalCan, 0.16);
  visualClarity.sharpenCanvasInPlace(normalCan);

  // 4. Pre-bake Glowing Win Frame & Glowing Win Pop-Out Artifact
  const winFrameCan = createBakedSprite(frameCan, size, size, '', sym.accentColor);
  const winArtCan = createBakedSprite(artCan, size, size, '', '#ffd700');

  return {
    normalCan,
    frameCan: winFrameCan,
    artCan: winArtCan,
  };
}

/**
 * Synthesizes the 3D Pop-Out Pharaoh's Royal Bonus Chest Scatter Symbol (`bonus_chest`):
 *  1. Recessed 24k Gold & Imperial Ruby-Amber Velvet Tile Frame with 4 corner cabochon gems.
 *  2. 3D Angled Golden Treasure Vault Chest + Winged Jewel Scarab Crest + 3D Extruded "BONUS"
 *     plaque that physically bursts out past the edges of the tile frame!
 */
function create3DPopOutBonusSprites(sym, size, scarabNoFrameImg) {
  const dpr = getCanvasDpr();
  const pxSize = Math.round(size * dpr);

  const frameCan = document.createElement('canvas');
  frameCan.width = pxSize;
  frameCan.height = pxSize;
  frameCan.__lw = size;
  frameCan.__lh = size;
  const fCtx = frameCan.getContext('2d');
  fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Larger tiles with less space between each other
  const tileSize = Math.round(size * 0.86);
  const tileX = Math.round((size - tileSize) / 2);
  const tileY = Math.round((size - tileSize) / 2);
  const radius = Math.round(tileSize * 0.16);

  // Outer drop shadow of the tile
  const isLiteBonus = smoothPerformance.getTier() === 'lite';
  fCtx.save();
  if (!isLiteBonus) {
    fCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    fCtx.shadowBlur = 11;
    fCtx.shadowOffsetY = 5;
  } else {
    fCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    fCtx.beginPath();
    fCtx.roundRect(tileX, tileY + 4, tileSize, tileSize, radius);
    fCtx.fill();
  }

  const rimGrad = fCtx.createLinearGradient(tileX, tileY, tileX + tileSize, tileY + tileSize);
  rimGrad.addColorStop(0, '#fffbeb');
  rimGrad.addColorStop(0.28, '#fde047');
  rimGrad.addColorStop(0.65, '#d97706');
  rimGrad.addColorStop(1, '#fef08a');

  fCtx.fillStyle = rimGrad;
  fCtx.beginPath();
  fCtx.roundRect(tileX, tileY, tileSize, tileSize, radius);
  fCtx.fill();
  fCtx.restore();

  const pad = 6;
  const cushionGrad = fCtx.createRadialGradient(
    size * 0.46,
    size * 0.42,
    tileSize * 0.06,
    size * 0.5,
    size * 0.5,
    tileSize * 0.65
  );
  cushionGrad.addColorStop(0, '#9a3412');
  cushionGrad.addColorStop(0.55, '#4c0519');
  cushionGrad.addColorStop(1, '#1c040c');

  fCtx.fillStyle = cushionGrad;
  fCtx.beginPath();
  fCtx.roundRect(tileX + pad, tileY + pad, tileSize - pad * 2, tileSize - pad * 2, radius - 3);
  fCtx.fill();

  // Corner Cabochon Gems on the Bonus Tile Frame
  const cOff = tileSize * 0.38;
  drawCabochonGem(fCtx, size / 2 - cOff, size / 2 - cOff, 6, 6, '#ef4444', '#fecdd3');
  drawCabochonGem(fCtx, size / 2 + cOff, size / 2 - cOff, 6, 6, '#00e5ff', '#bae6fd');
  drawCabochonGem(fCtx, size / 2 - cOff, size / 2 + cOff, 6, 6, '#10b981', '#a7f3d0');
  drawCabochonGem(fCtx, size / 2 + cOff, size / 2 + cOff, 6, 6, '#c084fc', '#f3e8ff');

  // 2. 3D Pop-Out Treasure Chest + Scarab Crest + 3D "BONUS" Banner (Retina supersampled)
  const artCan = document.createElement('canvas');
  artCan.width = pxSize;
  artCan.height = pxSize;
  artCan.__lw = size;
  artCan.__lh = size;
  const aCtx = artCan.getContext('2d');
  aCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = size / 2;
  const cy = size / 2;

  aCtx.save();
  aCtx.translate(cx, cy - 6);
  aCtx.rotate((-5 * Math.PI) / 180);

  // Deep 3D Chest Base & Vault Lid
  const chestW = size * 0.58;
  const chestH = size * 0.42;
  const chestX = -chestW / 2;
  const chestY = -chestH / 2 + 2;

  aCtx.save();
  if (!isLiteBonus) {
    aCtx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    aCtx.shadowBlur = 14;
    aCtx.shadowOffsetY = 9;
  }

  const chestGrad = aCtx.createLinearGradient(chestX, chestY, chestX + chestW, chestY + chestH);
  chestGrad.addColorStop(0, '#fde047');
  chestGrad.addColorStop(0.4, '#d97706');
  chestGrad.addColorStop(0.8, '#78350f');
  chestGrad.addColorStop(1, '#f59e0b');

  aCtx.fillStyle = chestGrad;
  aCtx.beginPath();
  aCtx.roundRect(chestX, chestY, chestW, chestH, 14);
  aCtx.fill();
  aCtx.restore();

  // Royal Crimson & Lapis Enamel Panels on the Chest
  aCtx.fillStyle = '#7f1d1d';
  aCtx.strokeStyle = '#fef08a';
  aCtx.lineWidth = 3;
  aCtx.beginPath();
  aCtx.roundRect(chestX + 8, chestY + 8, chestW - 16, chestH - 16, 9);
  aCtx.fill();
  aCtx.stroke();

  // Draw the 3D Winged Scarab Crest bursting out of the top of the Treasure Chest!
  if (scarabNoFrameImg) {
    const sW = size * 0.78;
    const sH = size * 0.78;
    aCtx.drawImage(scarabNoFrameImg, -sW / 2, -sH / 2 - 12, sW, sH);
  }

  // Central Ruby & Emerald Jewels on the Chest Lock
  drawCabochonGem(aCtx, 0, 14, 14, 10, '#ef4444', '#fecdd3');
  drawCabochonGem(aCtx, -28, 12, 8, 6, '#00e5ff', '#e0f2fe');
  drawCabochonGem(aCtx, 28, 12, 8, 6, '#10b981', '#d1fae5');

  aCtx.restore();

  // 3D Extruded Gold "BONUS" Plaque across the bottom-front bursting past the frame!
  aCtx.save();
  aCtx.translate(cx, cy + size * 0.27);
  const pW = size * 0.76;
  const pH = 34;
  const pGrad = aCtx.createLinearGradient(-pW / 2, -pH / 2, pW / 2, pH / 2);
  pGrad.addColorStop(0, '#78350f');
  pGrad.addColorStop(0.2, '#f59e0b');
  pGrad.addColorStop(0.5, '#fef08a');
  pGrad.addColorStop(0.8, '#d97706');
  pGrad.addColorStop(1, '#78350f');

  aCtx.fillStyle = pGrad;
  aCtx.strokeStyle = '#fde047';
  aCtx.lineWidth = 2.5;
  aCtx.beginPath();
  aCtx.roundRect(-pW / 2, -pH / 2, pW, pH, 9);
  aCtx.fill();
  aCtx.stroke();

  // Inner dark ruby plate
  aCtx.fillStyle = '#450a0a';
  aCtx.beginPath();
  aCtx.roundRect(-pW / 2 + 4, -pH / 2 + 4, pW - 8, pH - 8, 6);
  aCtx.fill();

  const badgeText = sym.bonusBadgeText || 'BONUS';
  aCtx.font = "900 22px 'Cinzel Decorative', 'Amarante', 'Cinzel', serif";
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.lineWidth = 4;
  aCtx.strokeStyle = '#451a03';
  aCtx.strokeText(badgeText, 0, 1);
  aCtx.fillStyle = '#fde047';
  aCtx.fillText(badgeText, 0, 0);
  aCtx.restore();

  const normalCan = document.createElement('canvas');
  normalCan.width = pxSize;
  normalCan.height = pxSize;
  normalCan.__lw = size;
  normalCan.__lh = size;
  const nCtx = normalCan.getContext('2d');
  nCtx.drawImage(frameCan, 0, 0);
  nCtx.drawImage(artCan, 0, 0);
  visualClarity.applySpecularSheen(normalCan, 0.18);
  visualClarity.sharpenCanvasInPlace(normalCan);

  const winFrameCan = createBakedSprite(frameCan, size, size, '', '#fbbf24');
  const winArtCan = createBakedSprite(artCan, size, size, '', '#00e5ff');

  return {
    normalCan,
    frameCan: winFrameCan,
    artCan: winArtCan,
  };
}

/**
 * Pre-renders a symbol onto a fixed-size offscreen canvas at startup, optionally
 * with a baked-in neon glow halo so the 60fps loop NEVER uses ctx.shadowBlur!
 */
function createBakedSprite(sourceImgOrCanvas, targetW, targetH, filterStr = '', glowColor = '') {
  const tier = smoothPerformance.getTier();
  const isHigh = tier === 'high';
  const dpr = getCanvasDpr();
  const pad = glowColor ? (isHigh ? 18 : 12) : 0;
  const cw = Math.round(targetW + pad * 2);
  const ch = Math.round(targetH + pad * 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.__lw = cw;
  canvas.__lh = ch;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // On balanced/lite tiers, use a 0.1ms radial gradient halo instead of 25ms CPU Gaussian shadowBlur!
  if (glowColor && !isHigh) {
    ctx.save();
    ctx.globalAlpha = 0.42;
    const r = Math.max(cw, ch) * 0.5;
    const grad = ctx.createRadialGradient(cw * 0.5, ch * 0.5, r * 0.25, cw * 0.5, ch * 0.5, r);
    grad.addColorStop(0, glowColor);
    grad.addColorStop(0.65, glowColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }

  if (filterStr && tier !== 'lite') {
    ctx.filter = filterStr;
  }
  if (glowColor && isHigh) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 14;
  }
  ctx.drawImage(sourceImgOrCanvas, pad, pad, targetW, targetH);
  visualClarity.applySpecularSheen(canvas, glowColor ? 0.14 : undefined);
  visualClarity.sharpenCanvasInPlace(canvas);
  return canvas;
}

/**
 * Pre-renders the 1x3 Tall Expanding Guardian Column (Left or Right Guardian from `GUARDIANS`)
 * into a single static sprite at startup so expanding columns cost only 1 drawImage call per frame!
 */
function createBakedTallColumnSprite(bgImg, charImg, fireImg, isRightGuardian, bannerText) {
  // Allow canvas width to accommodate full natural guardian shoulder/staff/aura width
  const spriteW = Math.round(COL_W * 1.55);
  const spriteH = GAME_H;
  const dpr = getCanvasDpr();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(spriteW * dpr);
  canvas.height = Math.round(spriteH * dpr);
  canvas.__lw = spriteW;
  canvas.__lh = spriteH;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const cx = spriteW / 2;
  const cy = spriteH / 2;

  if (bgImg) {
    ctx.drawImage(
      bgImg,
      cx - (COL_W * 0.95) / 2,
      cy - (GAME_H * 0.96) / 2,
      COL_W * 0.95,
      GAME_H * 0.96
    );
  }

  if (charImg) {
    const naturalW = charImg.naturalWidth || charImg.width || 380;
    const naturalH = charImg.naturalHeight || charImg.height || 680;
    const aspect = naturalW / naturalH; // Exact aspect ratio preserving true physique

    // Scale height to fit the 1x3 column frame gracefully
    const ch = Math.round(GAME_H * (isRightGuardian ? 0.97 : 1.05));
    // Calculate width strictly preserving natural aspect ratio so character is never squished
    const cw = Math.round(ch * aspect);
    const cyOff = isRightGuardian ? -2 : 12;

    ctx.drawImage(charImg, cx - cw / 2, cy - ch / 2 + cyOff, cw, ch);
  }

  if (fireImg) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(fireImg, cx + COL_W * 0.28 - 25, cy - GAME_H * 0.26 - 50, 50, 100);
    ctx.restore();
  }

  const bw = COL_W * 0.9;
  const bh = 28;
  const bx = cx - bw / 2;
  const by = cy + GAME_H * 0.36;
  const plaqueGrad = ctx.createLinearGradient(bx, by, bx + bw, by);
  plaqueGrad.addColorStop(0, '#0c1938');
  plaqueGrad.addColorStop(0.5, '#1e1b4b');
  plaqueGrad.addColorStop(1, '#0c1938');
  ctx.fillStyle = plaqueGrad;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.font = "900 11.5px 'Amarante', 'Cinzel', serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bannerText || '1×3 EXPANDING WILD', cx, by + bh / 2);

  visualClarity.applySpecularSheen(canvas, 0.14);
  visualClarity.sharpenCanvasInPlace(canvas);
  return canvas;
}

function loadImage(src) {
  if (!src) return Promise.resolve(null);
  const preloaded = getCachedImage(src);
  if (preloaded) return Promise.resolve(preloaded);
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => done(null), 3500);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}

const PhaserReelEngine = memo(forwardRef(function PhaserReelEngine({
  initialGrid,
  initialExpandedCols,
  spinTrigger,
  onColumnStop,
  onSpinComplete,
  onSlamStop,
  winningLines,
  winningCells,
  activeWinLineIdx,
  selectedLines = 15,
  linesPreviewTrigger = 0,
  isSplashActive = false,
}, ref) {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const isSplashActiveRef = useRef(isSplashActive);
  const callbacksRef = useRef({ onColumnStop, onSpinComplete, onSlamStop });
  const winStateRef = useRef({
    winningLines: [],
    winningCells: new Set(),
    activeWinLineIdx: 0,
  });
  const linesPreviewRef = useRef({
    selectedLines: 15,
    bornAt: 0,
  });

  useImperativeHandle(ref, () => ({
    instantStop: () => {
      return Boolean(engineRef.current?.instantStop?.());
    },
    isSpinning: () => {
      return Boolean(engineRef.current?.isSpinning?.());
    },
    startSpin: (targetGrid, targetExpanded, isTurbo = false, spinMeta = null) => {
      engineRef.current?.startSpin?.(targetGrid, targetExpanded, isTurbo, spinMeta);
    },
    beginPendingSpin: (isTurbo = false) => {
      engineRef.current?.beginPendingSpin?.(isTurbo);
    },
    abortPendingSpin: () => {
      engineRef.current?.abortPendingSpin?.();
    },
    triggerTileCascade: (cellsToExplode, newGrid, rowDropFromByCol, onCascadeComplete) => {
      engineRef.current?.triggerTileCascade?.(
        cellsToExplode,
        newGrid,
        rowDropFromByCol,
        onCascadeComplete
      );
    },
    fastForwardCascade: () => {
      return engineRef.current?.fastForwardCascade?.();
    },
  }), []);

  useEffect(() => {
    isSplashActiveRef.current = isSplashActive;
    if (!isSplashActive) {
      engineRef.current?.markDirty?.();
    }
  }, [isSplashActive]);

  useEffect(() => {
    callbacksRef.current = { onColumnStop, onSpinComplete, onSlamStop };
  }, [onColumnStop, onSpinComplete, onSlamStop]);

  useEffect(() => {
    winStateRef.current = {
      winningLines: winningLines || [],
      winningCells: winningCells || new Set(),
      activeWinLineIdx: activeWinLineIdx || 0,
    };
    engineRef.current?.markDirty?.();
  }, [winningLines, winningCells, activeWinLineIdx]);

  useEffect(() => {
    linesPreviewRef.current.selectedLines = selectedLines || 15;
    if (linesPreviewTrigger > 0) {
      linesPreviewRef.current.bornAt = performance.now();
    } else {
      linesPreviewRef.current.bornAt = 0;
    }
    engineRef.current?.markDirty?.();
  }, [selectedLines, linesPreviewTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Opaque 2D context (`alpha: false`) eliminates per-frame alpha premultiplication/blending on GPU
    const ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    let activeDpr = 1;
    const syncCanvasResolution = () => {
      const nextDpr = getCanvasDpr();
      const targetW = Math.round(GAME_W * nextDpr);
      const targetH = Math.round(GAME_H * nextDpr);
      if (canvas.width !== targetW || canvas.height !== targetH || activeDpr !== nextDpr) {
        activeDpr = nextDpr;
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        isDirty = true;
        forceImmediateRedraw = true;
      }
    };

    const nonExpandingSymbols = NON_EXPANDING_SYMBOLS;
    const randomSymbol = () =>
      nonExpandingSymbols[Math.floor(Math.random() * nonExpandingSymbols.length)];

    /**
     * Synchronizes a reel's resting virtual drum tape (k = -1..3) and legacy strip[4..6]
     * to a 3-row symbol array at pos = 0 so IDLE, windup, and cascades stay 100% aligned.
     */
    const syncRestingTape = (reel, colSyms, peekAbove = null, peekBelow = null) => {
      const safeSyms =
        colSyms && colSyms.length >= 3
          ? [colSyms[0], colSyms[1], colSyms[2]]
          : [randomSymbol(), randomSymbol(), randomSymbol()];
      const neighbors = findStripNeighbors(reel.colIndex, safeSyms, reel.stripCursor || 0);
      const topPeek = peekAbove || neighbors.peekAbove;
      const botPeek = peekBelow || neighbors.peekBelow;

      reel.strip[3] = topPeek;
      reel.strip[4] = safeSyms[0];
      reel.strip[5] = safeSyms[1];
      reel.strip[6] = safeSyms[2];
      reel.targetSymbols = safeSyms;
      reel.peekAboveSym = topPeek;
      reel.peekBelowSym = botPeek;
      reel.stripCursor = neighbors.stripIndex;

      reel.tape.clear();
      reel.tape.set(-1, botPeek);
      reel.tape.set(0, safeSyms[2]); // Row 2 (bottom)
      reel.tape.set(1, safeSyms[1]); // Row 1 (middle)
      reel.tape.set(2, safeSyms[0]); // Row 0 (top)
      reel.tape.set(3, topPeek);     // Just above top bezel
      reel.pos = 0;
      reel.stopIdx = 0;
      reel.stopPos = 0;
    };

    /**
     * Reads the symbol at continuous virtual tape index `k` (k increases upward along the drum).
     * Uses explicit resting/landing overrides in `reel.tape` when present, otherwise feeds directly
     * from the calibrated 72-stop physical casino strip `COLUMN_STRIPS[c]` with zero allocation.
     */
    const getTapeSymbol = (reel, k) => {
      const override = reel.tape.get(k);
      if (override) return override;
      const colStrip = COLUMN_STRIPS[reel.colIndex] || nonExpandingSymbols;
      const len = colStrip.length;
      // k = 2 aligns with stripCursor (top row), so moving upward (larger k) walks backward along the physical strip
      const idx = (((reel.stripCursor - (k - 2)) % len) + len) % len;
      return colStrip[idx];
    };

    const reels = Array.from({ length: COLS }, (_, c) => {
      const initCol =
        initialGrid?.[c]?.length >= 3
          ? [initialGrid[c][0], initialGrid[c][1], initialGrid[c][2]]
          : [randomSymbol(), randomSymbol(), randomSymbol()];

      const strip = Array.from({ length: STRIP_SIZE }, (__, idx) => {
        const visibleRow = idx - (STRIP_SIZE - ROWS);
        if (visibleRow >= 0 && initCol[visibleRow]) {
          return initCol[visibleRow];
        }
        return randomSymbol();
      });

      const isExp = Boolean(initialExpandedCols?.[c]);

      const reelObj = {
        colIndex: c,
        x: c * COL_W,
        centerX: c * COL_W + COL_W / 2,
        strip,
        tape: new Map(),
        stripCursor: c * 11,
        pos: 0,
        velocity: 0,
        state: 'IDLE',
        phaseTime: 0,
        delayDur: 0,
        windupDur: 0.11,
        pullbackPx: 18,
        accelDur: 0.18,
        cruiseDur: 0.6,
        cruiseVel: 2380,
        suspenseDur: 0,
        suspensePeakVel: 2850,
        decelSymbols: 4,
        brakeStartPos: 0,
        brakeDist: 0,
        brakeDur: 0.5,
        brakePow: 1.65,
        stopIdx: 0,
        stopPos: 0,
        overshootPx: 18,
        settleDur: 0.16,
        anticipation: false,
        suspenseTickStep: 0,
        suspenseRiserPlayed: false,
        hasSpecialSlam: false,
        hasSpecial: false,
        didNotifyStop: true,
        isTurbo: false,
        targetSymbols: initCol,
        peekAboveSym: null,
        peekBelowSym: null,
        willExpand: isExp,
        expandedVisible: isExp,
        tallScaleX: isExp ? 1 : 0,
        tallScaleY: isExp ? 1 : 0,
        tallAlpha: isExp ? 1 : 0,
        slamCell: null,
        tweens: [],
      };
      syncRestingTape(reelObj, initCol);
      return reelObj;
    });

    const particles = [];
    const particlePool = [];
    const illuminatedTiles = [];
    const pendingSpin = {
      active: false,
      slamQueued: false,
      startedAt: 0,
      originalGrid: null,
      originalExpanded: null,
    };
    let plannedRareCellsByCol = [null, null, null, null, null];
    let totalPlannedRareCount = 0;
    let activeCascade = null;
    const sprites = GLOBAL_SPRITE_CACHE;
    let isDisposed = false;

    // Strictly causal live anticipation visuals (ONLY activated after prerequisite left columns land)
    const activeAnticipation = {
      tier: ANTICIPATION_TIERS.FLOW,
      spotlightCol: -1,
      spotlightColor: '#ffd700',
      dimAlpha: 0,
      targetBreathScale: 1.0,
      currentBreathScale: 1.0,
      shouldPlayTicks: false,
      focusCellKeys: new Set(),
      reason: null,
    };

    const clearActiveAnticipation = () => {
      activeAnticipation.tier = ANTICIPATION_TIERS.FLOW;
      activeAnticipation.spotlightCol = -1;
      activeAnticipation.dimAlpha = 0;
      activeAnticipation.targetBreathScale = 1.0;
      activeAnticipation.shouldPlayTicks = false;
      activeAnticipation.focusCellKeys.clear();
      activeAnticipation.reason = null;
    };

    const acquireParticle = () => particlePool.pop() || {
      x: 0, y: 0, vx: 0, vy: 0, radius: 3, alpha: 1, color: '#ffd700', decay: 1.4,
    };
    const releaseParticle = (p) => {
      if (!p) return;
      if (particlePool.length < 96) particlePool.push(p);
    };

    const spawnParticles = (x, y, count = 18, colorHex = '#ffd700') => {
      const mult = visualFeedbackEngine.getParticleMultiplier();
      const scaledCount = Math.round(count * mult);
      if (scaledCount <= 0) return;
      const maxPerBurst = smoothPerformance.getProfile().maxParticles || 18;
      const cappedCount = Math.min(scaledCount, maxPerBurst);
      const hardPoolCap = maxPerBurst * 3;
      const palette = [colorHex, '#ffd700', '#00e5ff', '#10b981', '#f43f5e', '#c084fc'];
      for (let i = 0; i < cappedCount; i++) {
        if (particles.length >= hardPoolCap) break;
        const angle = Math.random() * Math.PI * 2;
        const speed = 90 + Math.random() * 230;
        const p = acquireParticle();
        p.x = x;
        p.y = y;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 30;
        p.radius = 3 + Math.random() * 4.5;
        p.alpha = 1;
        p.color = palette[i % palette.length];
        p.decay = 1.35 + Math.random() * 0.8;
        particles.push(p);
      }
    };

    const buildStaticBackdrop = (netImg) => {
      const bgDpr = getCanvasDpr();
      const bgCan = document.createElement('canvas');
      bgCan.width = Math.round(GAME_W * bgDpr);
      bgCan.height = Math.round(GAME_H * bgDpr);
      const bCtx = bgCan.getContext('2d');
      bCtx.setTransform(bgDpr, 0, 0, bgDpr, 0, 0);

      // 1. Deep Basalt / Obsidian Base Stone with Micro-Grain Texture
      const stoneGrad = bCtx.createLinearGradient(0, 0, GAME_W, GAME_H);
      stoneGrad.addColorStop(0, '#060710');
      stoneGrad.addColorStop(0.35, '#0c0f1c');
      stoneGrad.addColorStop(0.7, '#070814');
      stoneGrad.addColorStop(1, '#03040a');
      bCtx.fillStyle = stoneGrad;
      bCtx.fillRect(0, 0, GAME_W, GAME_H);

      // Micro-texture grain
      bCtx.fillStyle = 'rgba(255, 230, 160, 0.02)';
      for (let i = 0; i < 400; i++) {
        bCtx.fillRect(Math.random() * GAME_W, Math.random() * GAME_H, 1.5, 1.5);
      }

      // 2. 5x3 Recessed Cell Tablets with Carved Egyptian Sun Cartouche
      for (let c = 0; c < COLS; c++) {
        for (let r = 0; r < ROWS; r++) {
          const cx = c * COL_W;
          const cy = r * ROW_H;
          const pad = 2;

          // Tablet background (deepened obsidian contrast so sharpened symbols pop)
          bCtx.fillStyle = 'rgba(2, 3, 9, 0.88)';
          bCtx.beginPath();
          bCtx.roundRect(cx + pad, cy + pad, COL_W - pad * 2, ROW_H - pad * 2, 8);
          bCtx.fill();

          // Crisp gilded beveled border
          bCtx.strokeStyle = 'rgba(255, 215, 96, 0.28)';
          bCtx.lineWidth = 1.15;
          bCtx.stroke();

          // Inner carved hieroglyphic disc
          bCtx.save();
          bCtx.translate(cx + COL_W / 2, cy + ROW_H / 2);
          bCtx.strokeStyle = 'rgba(251, 191, 36, 0.07)';
          bCtx.lineWidth = 1.2;
          bCtx.beginPath();
          bCtx.arc(0, 0, 48, 0, Math.PI * 2);
          bCtx.stroke();

          // 8 decorative solar radial rays
          for (let ray = 0; ray < 8; ray++) {
            const ang = (ray * Math.PI) / 4;
            bCtx.beginPath();
            bCtx.moveTo(Math.cos(ang) * 36, Math.sin(ang) * 36);
            bCtx.lineTo(Math.cos(ang) * 46, Math.sin(ang) * 46);
            bCtx.stroke();
          }
          bCtx.restore();
        }
      }

      if (netImg) {
        bCtx.save();
        bCtx.globalAlpha = 0.55;
        bCtx.drawImage(netImg, 0, 0, GAME_W, GAME_H);
        bCtx.restore();
      }
      sprites.staticBg = bgCan;

      // 3. Pre-render 2026 High-Def Fluted Gold & Lapis Reel Divider Pillars (Retina supersampled)
      const pillarCan = document.createElement('canvas');
      pillarCan.width = Math.round(GAME_W * bgDpr);
      pillarCan.height = Math.round(GAME_H * bgDpr);
      const pCtx = pillarCan.getContext('2d');
      pCtx.setTransform(bgDpr, 0, 0, bgDpr, 0, 0);

      for (let c = 1; c < COLS; c++) {
        const px = c * COL_W;

        // Soft drop shadow cast left and right onto spinning reel strips
        const shGrad = pCtx.createLinearGradient(px - 12, 0, px + 12, 0);
        shGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        shGrad.addColorStop(0.35, 'rgba(0, 0, 0, 0.65)');
        shGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.9)');
        shGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.65)');
        shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        pCtx.fillStyle = shGrad;
        pCtx.fillRect(px - 12, 0, 24, GAME_H);

        // Fluted 24k Gold Pillar Shaft (6px wide)
        const goldGrad = pCtx.createLinearGradient(px - 3, 0, px + 3, 0);
        goldGrad.addColorStop(0, '#78350f');
        goldGrad.addColorStop(0.3, '#d97706');
        goldGrad.addColorStop(0.5, '#fef08a');
        goldGrad.addColorStop(0.7, '#b45309');
        goldGrad.addColorStop(1, '#451a03');
        pCtx.fillStyle = goldGrad;
        pCtx.fillRect(px - 3, 0, 6, GAME_H);

        // Center specular line
        pCtx.fillStyle = 'rgba(255, 255, 230, 0.6)';
        pCtx.fillRect(px - 0.5, 0, 1, GAME_H);

        // Micro-relief Egyptian notches down the pillar
        pCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        for (let y = 15; y < GAME_H; y += 22) {
          pCtx.fillRect(px - 2, y, 4, 1.5);
        }

        // 3D Jeweled Cabochon Nodes at Row Junctions (y = 0, 170, 340, 510)
        [0, ROW_H, ROW_H * 2, GAME_H].forEach((nodeY) => {
          drawCabochonGem(pCtx, px, nodeY, 6, 6, '#0284c7', '#38bdf8');
        });
      }
      visualClarity.sharpenCanvasInPlace(pillarCan, { strength: 0.36, threshold: 4 });
      sprites.reelDividerPillars = pillarCan;

      // Cylindrical drum roll-off shadows (top/bottom curvature into cabinet bezel) + subtle crown glass highlight
      const shadeCan = document.createElement('canvas');
      shadeCan.width = Math.round(GAME_W * bgDpr);
      shadeCan.height = Math.round(GAME_H * bgDpr);
      const sCtx = shadeCan.getContext('2d');
      sCtx.setTransform(bgDpr, 0, 0, bgDpr, 0, 0);

      const shadeTop = sCtx.createLinearGradient(0, 0, 0, 74);
      shadeTop.addColorStop(0, 'rgba(4, 1, 12, 0.78)');
      shadeTop.addColorStop(0.28, 'rgba(5, 1, 14, 0.36)');
      shadeTop.addColorStop(0.62, 'rgba(6, 1, 15, 0.10)');
      shadeTop.addColorStop(1, 'rgba(6, 1, 15, 0)');
      sCtx.fillStyle = shadeTop;
      sCtx.fillRect(0, 0, GAME_W, 74);

      const shadeBot = sCtx.createLinearGradient(0, GAME_H - 74, 0, GAME_H);
      shadeBot.addColorStop(0, 'rgba(6, 1, 15, 0)');
      shadeBot.addColorStop(0.38, 'rgba(6, 1, 15, 0.10)');
      shadeBot.addColorStop(0.72, 'rgba(5, 1, 14, 0.36)');
      shadeBot.addColorStop(1, 'rgba(4, 1, 12, 0.78)');
      sCtx.fillStyle = shadeBot;
      sCtx.fillRect(0, GAME_H - 74, GAME_W, 74);

      const crownSheen = sCtx.createLinearGradient(0, GAME_H * 0.2, 0, GAME_H * 0.56);
      crownSheen.addColorStop(0, 'rgba(255, 245, 210, 0)');
      crownSheen.addColorStop(0.45, 'rgba(255, 245, 210, 0.032)');
      crownSheen.addColorStop(1, 'rgba(255, 245, 210, 0)');
      sCtx.fillStyle = crownSheen;
      sCtx.fillRect(0, GAME_H * 0.2, GAME_W, GAME_H * 0.36);

      sprites.staticShade = shadeCan;
    };

    if (!sprites.staticBg) {
      buildStaticBackdrop(null);
    }

    // Ultra-smooth 60/120 FPS Render Loop with Delta Smoothing & Intelligent Idle Throttling
    let lastTime = performance.now();
    let lastIdlePulseDraw = 0;
    let isDirty = true;
    let forceImmediateRedraw = true;
    const markDirty = () => {
      isDirty = true;
      forceImmediateRedraw = true;
    };
    syncCanvasResolution();

    // Cooperative Time-Sliced Sprite Baker (yields after paint frames so ZERO >50ms Long Tasks ever occur!)
    if (!sprites.__ready) {
      (async () => {
        try {
        let sliceStart = performance.now();
        // On lite/mobile devices, give the Frame-0 splash screen brief CPU/GPU priority before baking
        if (isSplashActiveRef.current && smoothPerformance.getTier() === 'lite') {
          await new Promise((r) => setTimeout(r, 250));
          if (isDisposed) return;
          sliceStart = performance.now();
        }
        const yieldIfNeeded = async (forceFrame = false) => {
          const spinningNow = reels.some((r) => r.state !== 'IDLE');
          if (forceFrame || spinningNow || performance.now() - sliceStart >= 3.5) {
            if (spinningNow || forceFrame) {
              await yieldAfterFrame();
            } else {
              await yieldToMain();
            }
            sliceStart = performance.now();
          }
        };

        // Ensure webfonts are ready (with fast 350ms non-blocking fallback)
        try {
          if (typeof document !== 'undefined' && document.fonts) {
            await Promise.race([
              document.fonts.ready,
              new Promise((r) => setTimeout(r, 350)),
            ]);
          }
        } catch (_) {}
        sliceStart = performance.now();

        const [wildGlowImg, bonusCrestOverlay] = await Promise.all([
          loadImage(THEME_ASSETS.wildGlowImage1),
          loadImage(THEME_ASSETS.bonusCrestOverlayImage),
        ]);
        if (isDisposed) return;
        await yieldIfNeeded();

        // PRIORITY 1: Bake visible 5x3 reel symbols first so Spin #1 is immediately sharp & lag-free
        for (const sym of SYMBOLS) {
          if (isDisposed) return;

          if (sym.is3DBonus) {
            const bonusSize = Math.round(ROW_H * 0.98);
            const customOverlay = sym.noFrameImage
              ? await loadImage(sym.noFrameImage)
              : bonusCrestOverlay;
            sliceStart = performance.now();
            const { normalCan, frameCan, artCan } = create3DPopOutBonusSprites(
              sym,
              bonusSize,
              customOverlay || bonusCrestOverlay
            );
            sprites[`sym_${sym.id}`] = normalCan;
            sprites[`blur_${sym.id}`] = createMotionBlurSprite(normalCan);
            sprites[`frame_${sym.id}`] = frameCan;
            sprites[`pop_${sym.id}`] = artCan;
            isDirty = true;
            await yieldIfNeeded();
            continue;
          }

          if (sym.is3DRoyal) {
            const royalSize = Math.round(ROW_H * 0.96);
            const { normalCan, frameCan, artCan } = create3DPopOutRoyalSprites(sym, royalSize);
            sprites[`sym_${sym.id}`] = normalCan;
            sprites[`blur_${sym.id}`] = createMotionBlurSprite(normalCan);
            sprites[`frame_${sym.id}`] = frameCan;
            sprites[`pop_${sym.id}`] = artCan;
            isDirty = true;
            await yieldIfNeeded();
            continue;
          }

          const rawImg = await loadImage(sym.image);
          sliceStart = performance.now();
          if (!rawImg || isDisposed) continue;

          const baseSize = Math.round(ROW_H * 0.96);

          if (sym.isWild && !sym.isExpanding && wildGlowImg) {
            const wildDpr = getCanvasDpr();
            const comp = document.createElement('canvas');
            comp.width = Math.round(baseSize * wildDpr);
            comp.height = Math.round(baseSize * wildDpr);
            comp.__lw = baseSize;
            comp.__lh = baseSize;
            const cCtx = comp.getContext('2d');
            cCtx.setTransform(wildDpr, 0, 0, wildDpr, 0, 0);
            cCtx.imageSmoothingEnabled = true;
            cCtx.imageSmoothingQuality = 'high';
            cCtx.drawImage(wildGlowImg, 0, 0, baseSize, baseSize);
            if (sym.neonFilter && smoothPerformance.getTier() !== 'lite') {
              cCtx.filter = sym.neonFilter;
            }
            cCtx.drawImage(rawImg, 0, 0, baseSize, baseSize);
            sprites[`sym_${sym.id}`] = comp;
            sprites[`blur_${sym.id}`] = createMotionBlurSprite(comp);
            await yieldIfNeeded();
            sprites[`win_${sym.id}`] = createBakedSprite(
              comp,
              baseSize,
              baseSize,
              '',
              sym.accentColor || '#00e5ff'
            );
          } else {
            const normalSprite = createBakedSprite(
              rawImg,
              baseSize,
              baseSize,
              sym.neonFilter || '',
              ''
            );
            sprites[`sym_${sym.id}`] = normalSprite;
            sprites[`blur_${sym.id}`] = createMotionBlurSprite(normalSprite);
            await yieldIfNeeded();
            sprites[`win_${sym.id}`] = createBakedSprite(
              normalSprite,
              baseSize,
              baseSize,
              '',
              sym.accentColor || '#ffd700'
            );
          }
          isDirty = true;
          await yieldIfNeeded();
        }

        // Wait until active spins settle before running secondary background sprite bakes
        const waitWhileSpinning = async () => {
          while (!isDisposed && reels.some((r) => r.state !== 'IDLE')) {
            await yieldAfterFrame();
          }
          sliceStart = performance.now();
        };

        // PRIORITY 2: Upgrade static stone backdrop with reel net overlay + bake 3D win pop-out layers
        const netImg = await loadImage(THEME_ASSETS.reelNetImage);
        await waitWhileSpinning();
        if (isDisposed) return;
        if (netImg) {
          buildStaticBackdrop(netImg);
          isDirty = true;
          await yieldIfNeeded();
        }

        for (const sym of SYMBOLS) {
          if (isDisposed) return;
          if (sym.frameImage && sym.noFrameImage && sym.noFrameImage !== sym.image) {
            const [fImg, nfImg] = await Promise.all([
              loadImage(sym.frameImage),
              loadImage(sym.noFrameImage),
            ]);
            await waitWhileSpinning();
            if (fImg && nfImg && !isDisposed) {
              const frameSz = Math.round(ROW_H * 0.90);
              const popSz = Math.round(ROW_H * 1.18);
              sprites[`frame_${sym.id}`] = createBakedSprite(
                fImg,
                frameSz,
                frameSz,
                sym.neonFilter || '',
                sym.accentColor || '#ffd700'
              );
              await yieldIfNeeded();
              sprites[`pop_${sym.id}`] = createBakedSprite(
                nfImg,
                popSz,
                popSz,
                sym.neonFilter || '',
                '#ffd700'
              );
              isDirty = true;
              await yieldIfNeeded();
            }
          }
        }

        // PRIORITY 3: Bake Tall Expanding Guardian Columns & Electric/Supernova FX off-thread in Worker!
        const [
          tallBgImg,
          leftHandFxImg,
          rightHandFxImg,
          rawLeftTallImg,
          rawRightTallImg,
          rawTileAuraImg,
          rawSupernovaImg,
        ] = await Promise.all([
          loadImage(THEME_ASSETS.tallColumnBgImage),
          GUARDIANS.left.handFxImage ? loadImage(GUARDIANS.left.handFxImage) : Promise.resolve(null),
          GUARDIANS.right.handFxImage ? loadImage(GUARDIANS.right.handFxImage) : Promise.resolve(null),
          loadImage(GUARDIANS.left.tallColumnImage),
          loadImage(GUARDIANS.right.tallColumnImage),
          THEME_ASSETS.tileElectricFireAuraImage
            ? loadImage(THEME_ASSETS.tileElectricFireAuraImage)
            : Promise.resolve(null),
          THEME_ASSETS.bonusSupernovaBurstImage
            ? loadImage(THEME_ASSETS.bonusSupernovaBurstImage)
            : Promise.resolve(null),
        ]);
        if (isDisposed) return;

        const isLiteBake = smoothPerformance.getTier() === 'lite';
        const bakeDpr = getCanvasDpr();
        const fxMaxDim = Math.round((isLiteBake ? 256 : 384) * bakeDpr);
        const tallMaxDim = Math.round((isLiteBake ? 400 : 640) * bakeDpr);

        const leftNeedsKey =
          GUARDIANS.left.keyedBackground && !/\.png(\?|$)/i.test(GUARDIANS.left.tallColumnImage || '');
        const preparedLeftGuardian = rawLeftTallImg
          ? leftNeedsKey
            ? await keyImageToCanvasAsync(rawLeftTallImg, 26, 44, tallMaxDim)
            : createBakedSprite(
                rawLeftTallImg,
                Math.min(rawLeftTallImg.width, 300),
                Math.min(rawLeftTallImg.height, 510),
                'saturate(1.22) brightness(1.06) contrast(1.06)'
              )
          : null;
        await yieldIfNeeded(true);

        const rightNeedsKey =
          GUARDIANS.right.keyedBackground && !/\.png(\?|$)/i.test(GUARDIANS.right.tallColumnImage || '');
        const preparedRightGuardian = rawRightTallImg
          ? rightNeedsKey
            ? await keyImageToCanvasAsync(rawRightTallImg, 26, 44, tallMaxDim)
            : createBakedSprite(
                rawRightTallImg,
                Math.min(rawRightTallImg.width, 300),
                Math.min(rawRightTallImg.height, 510),
                'saturate(1.22) brightness(1.06) contrast(1.06)'
              )
          : null;
        await yieldIfNeeded(true);

        if (isDisposed) return;
        sprites.tallAnubisCol = createBakedTallColumnSprite(
          tallBgImg,
          preparedLeftGuardian,
          leftHandFxImg,
          false,
          GUARDIANS.left.tallBannerText
        );
        await yieldIfNeeded();

        sprites.tallBastetCol = createBakedTallColumnSprite(
          tallBgImg,
          preparedRightGuardian,
          rightHandFxImg,
          true,
          GUARDIANS.right.tallBannerText
        );
        isDirty = true;
        await yieldIfNeeded(true);

        if (rawTileAuraImg && !isDisposed) {
          await waitWhileSpinning();
          sprites.tileElectricFireAura = await keyImageToCanvasAsync(rawTileAuraImg, 22, 42, fxMaxDim);
          await yieldIfNeeded(true);
        }
        if (rawSupernovaImg && !isDisposed) {
          await waitWhileSpinning();
          sprites.bonusSupernovaBurst = await keyImageToCanvasAsync(rawSupernovaImg, 22, 42, fxMaxDim);
          await yieldIfNeeded(true);
        }
        sprites.__ready = true;
        isDirty = true;
        } catch (err) {
          console.warn('[PhaserReelEngine] Non-fatal sprite bake warning:', err);
          sprites.__ready = true;
          isDirty = true;
        }
      })();
    }

    // =========================================================================
    // PHYSICAL VEGAS DRUM SPIN CONTROLLER (C1-Continuous Windup -> Cruise -> Brake -> Detent Settle)
    // =========================================================================
    const enterBrakePhase = (reel) => {
      reel.state = 'BRAKE';
      reel.phaseTime = 0;

      // Pick stop index strictly above the visible viewport (with motion-blur clearance) so target symbols
      // ALWAYS enter cleanly from above the top bezel and roll smoothly into rows 0, 1, 2 (ZERO teleport!)
      const minSafeStop = Math.ceil((reel.pos + 26) / ROW_H) + 3;
      const desiredStop = Math.round(reel.pos / ROW_H) + reel.decelSymbols;
      const stopIdx = Math.max(minSafeStop, desiredStop);
      const stopPos = stopIdx * ROW_H;

      reel.stopIdx = stopIdx;
      reel.stopPos = stopPos;

      // Splice authentic target window + strip neighbor peek symbols cleanly into the offscreen upcoming tape
      const neighbors = findStripNeighbors(reel.colIndex, reel.targetSymbols, reel.stripCursor);
      const colStrip = COLUMN_STRIPS[reel.colIndex] || nonExpandingSymbols;
      const peekAbove2 =
        colStrip[(((neighbors.stripIndex - 2) % colStrip.length) + colStrip.length) % colStrip.length] ||
        neighbors.peekAbove;

      reel.peekAboveSym = neighbors.peekAbove;
      reel.peekBelowSym = neighbors.peekBelow;
      reel.stripCursor = neighbors.stripIndex;

      reel.tape.set(stopIdx, reel.targetSymbols[2]);     // Row 2 (bottom)
      reel.tape.set(stopIdx + 1, reel.targetSymbols[1]); // Row 1 (middle)
      reel.tape.set(stopIdx + 2, reel.targetSymbols[0]); // Row 0 (top)
      reel.tape.set(stopIdx + 3, neighbors.peekAbove);   // Peeks in from top bezel during overshoot
      reel.tape.set(stopIdx + 4, peekAbove2);

      // Exact C1-continuous power braking curve:
      //   pos(u) = brakeStartPos + brakeDist * (1 - (1 - u)^p)
      //   Setting brakeDur = (p * brakeDist) / v0 guarantees EXACT velocity continuity at u=0 and v=0 at u=1!
      reel.brakeStartPos = reel.pos;
      reel.brakeDist = stopPos + reel.overshootPx - reel.pos;
      const entryVel = Math.max(600, reel.velocity);
      reel.brakeDur = Math.max(0.18, (reel.brakePow * reel.brakeDist) / entryVel);
    };

    const fireColumnImpact = (reel) => {
      if (reel.didNotifyStop) return;
      reel.didNotifyStop = true;

      // Keep legacy strip[4..6] aligned with target symbols at impact
      reel.strip[3] = reel.peekAboveSym || reel.strip[3];
      reel.strip[4] = reel.targetSymbols[0];
      reel.strip[5] = reel.targetSymbols[1];
      reel.strip[6] = reel.targetSymbols[2];

      const plannedRare = plannedRareCellsByCol[reel.colIndex];
      const hasSpecialSlam = reel.hasSpecialSlam;
      const hasSpecial = reel.hasSpecial;
      const hasHighSymbol =
        !hasSpecial &&
        !hasSpecialSlam &&
        Array.isArray(reel.targetSymbols) &&
        reel.targetSymbols.some(
          (s) => s && (s.isWild || s.tier === 'high' || s.id === 'pharaoh' || s.id === 'cleopatra' || s.id === 'scarab')
        );

      if (hasSpecialSlam) {
        const hitOrder = illuminatedTiles.length + 1;
        const slamRow =
          plannedRare?.row ??
          reel.targetSymbols.findIndex((s) => s?.isBonus || s?.isGuardianAwakener || s?.isExpanding);
        tactileImpact.onSpecialTileSlam(reel.colIndex, hitOrder, {
          isTurbo: reel.isTurbo,
          row: slamRow >= 0 ? slamRow : 1,
        });
        audioManager.spin.onReelStopped(reel.colIndex, { hasSpecial: true, hasSpecialSlam: true, hitOrder });
      } else {
        tactileImpact.onReelStop(reel.colIndex, hasSpecial, { isTurbo: reel.isTurbo });
        audioManager.spin.onReelStopped(reel.colIndex, {
          hasSpecial,
          hasSpecialSlam: false,
          hasHighSymbol,
          hitOrder: 1,
        });
      }
      experienceEventManager.emit('exp:reel_stop', {
        col: reel.colIndex,
        isSpecial: Boolean(hasSpecial || hasSpecialSlam),
      });
      if (hasSpecial) {
        spawnParticles(
          reel.centerX,
          GAME_H / 2,
          hasSpecialSlam ? 26 : 14,
          reel.colIndex >= 3 ? '#c084fc' : '#00e5ff'
        );
      }

      // Check if this column landed a Rare Illumination Tile!
      let rareTileHit = null;
      if (plannedRare) {
        const nowHit = performance.now();
        const hitOrder = illuminatedTiles.length + 1;
        const tileEntry = {
          col: plannedRare.col,
          row: plannedRare.row,
          sym: plannedRare.sym,
          kind: plannedRare.kind,
          order: hitOrder,
          bornAt: nowHit,
          slamBornAt: nowHit,
          explodeAt: 0,
        };
        illuminatedTiles.push(tileEntry);

        const cellCenterX = plannedRare.col * COL_W + COL_W / 2;
        const cellCenterY = plannedRare.row * ROW_H + ROW_H / 2;
        spawnParticles(cellCenterX, cellCenterY, 28, hitOrder % 2 === 1 ? '#00f0ff' : '#fbbf24');

        // If 3rd illuminated tile just hit -> trigger 3-Tile Supernova Detonation across all illuminated tiles!
        const didExplode3 = illuminatedTiles.length >= 3;
        if (didExplode3) {
          illuminatedTiles.forEach((it) => {
            if (!it.explodeAt) {
              it.explodeAt = nowHit + 220;
            }
            const ix = it.col * COL_W + COL_W / 2;
            const iy = it.row * ROW_H + ROW_H / 2;
            spawnParticles(ix, iy, 32, '#ffd700');
          });
        }

        rareTileHit = {
          col: plannedRare.col,
          row: plannedRare.row,
          sym: plannedRare.sym,
          kind: plannedRare.kind,
          count: illuminatedTiles.length,
          totalPlanned: totalPlannedRareCount,
          exploded: didExplode3,
          allIlluminatedCells: illuminatedTiles.map((it) => [it.col, it.row]),
        };
        isDirty = true;
      } else if (hasSpecialSlam) {
        // Even if only 1 bonus scatter landed on the whole spin, record a local slam shockwave for that cell
        const specialRow = reel.targetSymbols.findIndex(
          (s) => s?.isBonus || s?.isGuardianAwakener || s?.isExpanding
        );
        if (specialRow !== -1) {
          reel.slamCell = { row: specialRow, bornAt: performance.now() };
          const cellCenterX = reel.colIndex * COL_W + COL_W / 2;
          const cellCenterY = specialRow * ROW_H + ROW_H / 2;
          spawnParticles(cellCenterX, cellCenterY, 22, '#fbbf24');
          isDirty = true;
        }
      }

      // Strictly Causal Anticipation Evaluation (GLI-11 / UKGC safe):
      // Evaluates ONLY the already-landed columns 0..colIndex + public pre-spin meta state.
      const directive = anticipationDirector.onColumnLanded(reel.colIndex, reel.targetSymbols);

      if (directive.resolution === 'hit') {
        soundEngine.stopAnticipationRiser({ resolve: 'hit' });
        clearActiveAnticipation();
        isDirty = true;
      } else if (directive.resolution === 'miss') {
        soundEngine.stopAnticipationRiser({ resolve: 'miss' });
        ambientMusicEngine.clearSuspense?.();
        clearActiveAnticipation();
        isDirty = true;
      } else if (directive.tier > ANTICIPATION_TIERS.FLOW && directive.nextCol !== null) {
        const nextReel = reels[directive.nextCol];
        const canArmNext =
          nextReel &&
          (nextReel.state === 'DELAY' ||
            nextReel.state === 'WINDUP' ||
            nextReel.state === 'ACCEL' ||
            nextReel.state === 'CRUISE');

        if (canArmNext && directive.reelPhysics) {
          const prevBrakeEst =
            (nextReel.brakePow * ((nextReel.decelSymbols + 0.5) * ROW_H + nextReel.overshootPx)) /
            Math.max(800, nextReel.cruiseVel);
          const phys = directive.reelPhysics;
          nextReel.anticipation = true;
          nextReel.suspenseDur = phys.suspenseDur;
          nextReel.suspensePeakVel = phys.suspensePeakVel;
          nextReel.decelSymbols = phys.decelSymbols;
          nextReel.brakePow = phys.brakePow;

          const newBrakeEst =
            (nextReel.brakePow * ((nextReel.decelSymbols + 0.5) * ROW_H + nextReel.overshootPx)) /
            Math.max(800, nextReel.suspensePeakVel);

          // Ensure smooth entry into SUSPENSE_CRUISE if nextReel was about to brake
          if (nextReel.state === 'CRUISE') {
            const remCruise = nextReel.cruiseDur - nextReel.phaseTime;
            if (remCruise < 0.05) {
              nextReel.cruiseDur = nextReel.phaseTime + 0.05;
            }
          }

          // Preserve strict left-to-right stop ordering for all subsequent columns
          const extraOrderSec = Math.max(0.16, phys.suspenseDur + Math.max(0, newBrakeEst - prevBrakeEst));
          for (let k = directive.nextCol + 1; k < COLS; k++) {
            const laterReel = reels[k];
            if (
              laterReel &&
              (laterReel.state === 'DELAY' ||
                laterReel.state === 'WINDUP' ||
                laterReel.state === 'ACCEL' ||
                laterReel.state === 'CRUISE')
            ) {
              laterReel.cruiseDur += extraOrderSec;
            }
          }

          // Fire single authoritative, cancellable audio cue synchronized to the actual reel duration
          const totalSuspenseSec = phys.suspenseDur + newBrakeEst;
          if (directive.audio.shouldPlayRiser) {
            nextReel.suspenseRiserPlayed = true;
            soundEngine.playAnticipationRiser(totalSuspenseSec + 0.1, directive.audio.riserStage);
            experienceEventManager.emit('exp:anticipation_start', { col: directive.nextCol });
            ambientMusicEngine.setSuspense?.(
              directive.audio.ambientSuspenseLevel,
              Math.round(totalSuspenseSec * 1000 + 350)
            );
          } else if (directive.audio.shouldPlayMicroShimmer) {
            soundEngine.playMicroAnticipationShimmer();
            ambientMusicEngine.setSuspense?.(directive.audio.ambientSuspenseLevel, 950);
          }
        }

        activeAnticipation.tier = directive.tier;
        activeAnticipation.spotlightCol = directive.visuals.spotlightCol;
        activeAnticipation.spotlightColor = directive.visuals.spotlightColor;
        activeAnticipation.dimAlpha = directive.visuals.dimAlpha;
        activeAnticipation.targetBreathScale = directive.visuals.breathScale;
        activeAnticipation.shouldPlayTicks = directive.audio.shouldPlayTicks;
        activeAnticipation.reason = directive.reason;
        activeAnticipation.focusCellKeys.clear();
        directive.focusCells.forEach(([fc, fr]) => {
          activeAnticipation.focusCellKeys.add(`${fc}-${fr}`);
        });
        isDirty = true;
      } else if (reel.colIndex === COLS - 1) {
        clearActiveAnticipation();
      }

      if (callbacksRef.current.onColumnStop) {
        callbacksRef.current.onColumnStop(
          reel.colIndex,
          reel.willExpand,
          reel.targetSymbols,
          rareTileHit,
          hasSpecialSlam,
          directive
        );
      }
    };

    const finishReelSettle = (reel) => {
      // Normalize reel back to pos = 0 with exact target symbols locked into resting tape
      syncRestingTape(reel, reel.targetSymbols, reel.peekAboveSym, reel.peekBelowSym);
      reel.velocity = 0;
      reel.phaseTime = 0;
      reel.state = 'IDLE';

      if (reel.willExpand) {
        reel.expandedVisible = true;
        reel.tallScaleX = 0.3;
        reel.tallScaleY = 0.1;
        reel.tallAlpha = 0.01;
        isDirty = true;

        spawnParticles(reel.centerX, GAME_H * 0.3, 14, '#ffd700');
        spawnParticles(reel.centerX, GAME_H * 0.7, 14, '#00e5ff');

        tactileImpact.onExpandingWildLock(reel.colIndex, { isTurbo: reel.isTurbo });

        const expTween = gsap.to(reel, {
          tallScaleX: 1,
          tallScaleY: 1,
          tallAlpha: 1,
          duration: 0.36,
          ease: 'back.out(1.8)',
          onUpdate: () => {
            isDirty = true;
          },
          onComplete: () => {
            isDirty = true;
          },
        });
        reel.tweens.push(expTween);
      }

      if (reels.every((r) => r.state === 'IDLE')) {
        clearActiveAnticipation();
        activeAnticipation.currentBreathScale = 1.0;
        try {
          audioManager.spin.onAllReelsStopped();
        } catch {}
        if (callbacksRef.current.onSpinComplete) {
          callbacksRef.current.onSpinComplete();
        }
      }
    };

    const planRareIllumination = (targetGrid) => {
      plannedRareCellsByCol = [null, null, null, null, null];
      totalPlannedRareCount = 0;
      const scatterCols = [];
      const awakenerCols = [];

      for (let c = 0; c < COLS; c++) {
        const colSyms = targetGrid[c] || [];
        const bonusRow = colSyms.findIndex((s) => s?.isBonus);
        if (bonusRow !== -1) {
          scatterCols.push({ col: c, row: bonusRow, sym: colSyms[bonusRow], kind: 'bonus' });
        }
        const awakenerRow = colSyms.findIndex(
          (s) => s?.isGuardianAwakener || s?.id === 'bastet_lotus' || s?.id === 'anubis_scepter'
        );
        if (awakenerRow !== -1) {
          awakenerCols.push({ col: c, row: awakenerRow, sym: colSyms[awakenerRow], kind: 'awakener' });
        }
      }

      const chosenRareList =
        scatterCols.length >= 2
          ? scatterCols
          : awakenerCols.length >= 2
          ? awakenerCols
          : [];

      chosenRareList.forEach((item) => {
        plannedRareCellsByCol[item.col] = item;
      });
      totalPlannedRareCount = chosenRareList.length;
    };

    const applyReelLaunchTiming = (reel, c, isTurbo, hasSpecialSlam) => {
      const reducedMotion = playerPreferenceManager.isReducedMotion();
      const curve = applyReducedMotionSpinCurve({
        delayDur: isTurbo ? c * 0.015 : c * 0.032,
        windupDur: isTurbo ? 0.035 : 0.065,
        pullbackPx: isTurbo ? 6 : 11,
        accelDur: isTurbo ? 0.055 : 0.095,
        cruiseVel: isTurbo ? 4100 : 3150,
        overshootPx: hasSpecialSlam ? (isTurbo ? 14 : 22) : (isTurbo ? 7 : 12),
        settleDur: hasSpecialSlam ? (isTurbo ? 0.11 : 0.16) : (isTurbo ? 0.08 : 0.11),
      }, reducedMotion);

      reel.delayDur = curve.delayDur;
      reel.windupDur = curve.windupDur;
      reel.pullbackPx = curve.pullbackPx;
      reel.accelDur = curve.accelDur;
      reel.cruiseVel = curve.cruiseVel;
      reel.overshootPx = curve.overshootPx;
      reel.settleDur = curve.settleDur;
      reel.suspensePeakVel = reel.cruiseVel;
      reel.decelSymbols = 3;
      reel.brakePow = isTurbo ? 1.25 : (hasSpecialSlam ? 1.28 : 1.32);
      reel.suspenseDur = 0;
    };

    const assignAuthoritativeTargets = (reel, c, targetGrid, targetExpanded) => {
      const targetCol = targetGrid[c] || [randomSymbol(), randomSymbol(), randomSymbol()];
      const plannedRare = plannedRareCellsByCol[c];
      const willExpand = Boolean(targetExpanded?.[c]);
      const hasSpecialSlam =
        Boolean(plannedRare) ||
        willExpand ||
        targetCol.some((s) => s?.isBonus || s?.isGuardianAwakener || s?.isExpanding);
      const hasSpecial = hasSpecialSlam || targetCol.some((s) => s?.isWild);

      reel.targetSymbols = targetCol;
      reel.willExpand = willExpand;
      reel.hasSpecialSlam = hasSpecialSlam;
      reel.hasSpecial = hasSpecial;
      reel.holdUntilCommit = false;
      return { targetCol, hasSpecialSlam };
    };

    // Immediate presentation spin used while the server ledger is still verifying.
    // Visual cycling only — authoritative symbols are applied later by startSpin().
    const beginPendingSpin = (isTurbo = false) => {
      pendingSpin.active = true;
      pendingSpin.slamQueued = false;
      pendingSpin.startedAt = performance.now();
      pendingSpin.originalGrid = reels.map((reel) => [reel.strip[4], reel.strip[5], reel.strip[6]]);
      pendingSpin.originalExpanded = reels.map((reel) => Boolean(reel.expandedVisible));
      startSpin(pendingSpin.originalGrid, pendingSpin.originalExpanded, isTurbo, null, { holdUntilCommit: true });
    };

    const abortPendingSpin = () => {
      if (!pendingSpin.active) return;
      pendingSpin.active = false;
      pendingSpin.slamQueued = false;
      audioManager.spin.stopAll();
      soundEngine.stopAnticipationRiser({ resolve: 'abort' });
      ambientMusicEngine.clearSuspense?.();
      clearActiveAnticipation();
      reels.forEach((reel, c) => {
        reel.tweens.forEach((t) => t.kill());
        reel.tweens = [];
        reel.holdUntilCommit = false;
        reel.state = 'IDLE';
        reel.velocity = 0;
        reel.phaseTime = 0;
        reel.didNotifyStop = true;
        const restoreCol = pendingSpin.originalGrid?.[c] || [reel.strip[4], reel.strip[5], reel.strip[6]];
        syncRestingTape(reel, restoreCol);
        reel.expandedVisible = Boolean(pendingSpin.originalExpanded?.[c]);
        reel.tallAlpha = reel.expandedVisible ? 1 : 0;
      });
      pendingSpin.originalGrid = null;
      pendingSpin.originalExpanded = null;
      isDirty = true;
    };

    // Spin Controller with Turbo Flow Mode & Strictly Causal Anticipation Director
    const startSpin = (targetGrid, targetExpanded, isTurbo = false, spinMeta = null, opts = {}) => {
      const holdUntilCommit = Boolean(opts.holdUntilCommit);
      const committingPending = pendingSpin.active && !holdUntilCommit;
      isDirty = true;
      lastTime = performance.now();
      linesPreviewRef.current.bornAt = 0;
      illuminatedTiles.length = 0;
      soundEngine.stopAnticipationRiser({ resolve: 'abort' });
      if (!committingPending) {
        audioManager.spin.onSpinInitiated({ isTurbo });
      }
      clearActiveAnticipation();
      activeAnticipation.currentBreathScale = 1.0;
      anticipationDirector.beginSpin({
        isTurbo,
        activeLinesCount: linesPreviewRef.current.selectedLines || 15,
        metaContext: spinMeta || {},
      });
      if (activeCascade) {
        activeCascade.tweens?.forEach((t) => t.kill());
        activeCascade.timers?.forEach((id) => clearTimeout(id));
        activeCascade = null;
      }

      planRareIllumination(targetGrid);

      reels.forEach((reel) => {
        reel.tweens.forEach((t) => t.kill());
        reel.tweens = [];
      });

      let prevPlannedStopSec = 0;
      const elapsedPendingSec = committingPending
        ? Math.max(0, (performance.now() - pendingSpin.startedAt) / 1000)
        : 0;

      reels.forEach((reel, c) => {
        if (!committingPending && (reel.state !== 'IDLE' || reel.pos !== 0)) {
          syncRestingTape(reel, [reel.strip[4], reel.strip[5], reel.strip[6]]);
        }

        const { hasSpecialSlam } = assignAuthoritativeTargets(reel, c, targetGrid, targetExpanded);
        reel.expandedVisible = committingPending ? reel.expandedVisible : false;
        reel.tallAlpha = committingPending ? reel.tallAlpha : 0;
        reel.slamCell = null;
        reel.isTurbo = isTurbo;
        reel.didNotifyStop = false;
        reel.suspenseTickStep = 0;
        reel.suspenseRiserPlayed = false;
        reel.anticipation = false;
        reel.holdUntilCommit = holdUntilCommit;

        applyReelLaunchTiming(reel, c, isTurbo, hasSpecialSlam);

        const baseCruiseDur = isTurbo ? 0.22 + c * 0.065 : 0.62 + c * 0.20;
        const estBrakeDur =
          (reel.brakePow * ((reel.decelSymbols + 0.5) * ROW_H + reel.overshootPx)) /
          Math.max(800, reel.cruiseVel);

        const minImpactSec =
          c === 0 ? 0 : prevPlannedStopSec + (isTurbo ? 0.08 : 0.21);
        const baseImpactSec =
          reel.delayDur + reel.windupDur + reel.accelDur + baseCruiseDur + estBrakeDur;
        const extraToKeepOrder = Math.max(0, minImpactSec - baseImpactSec);

        if (holdUntilCommit) {
          reel.cruiseDur = 45;
        } else if (committingPending) {
          const remaining = Math.max(0.05, (isTurbo ? 0.08 : 0.18) + c * (isTurbo ? 0.07 : 0.20));
          reel.cruiseDur = (reel.state === 'CRUISE' || reel.state === 'ACCEL' || reel.state === 'SUSPENSE_CRUISE')
            ? reel.phaseTime + remaining
            : Math.max(baseCruiseDur + extraToKeepOrder, remaining);
        } else {
          reel.cruiseDur = baseCruiseDur + extraToKeepOrder;
        }
        prevPlannedStopSec = committingPending
          ? elapsedPendingSec + (reel.cruiseDur - (reel.phaseTime || 0)) + estBrakeDur
          : baseImpactSec + extraToKeepOrder;

        if (!committingPending) {
          reel.velocity = 0;
          reel.phaseTime = 0;
          reel.state = reel.delayDur > 0 ? 'DELAY' : 'WINDUP';
        } else if (reel.state === 'IDLE') {
          reel.velocity = reel.cruiseVel;
          reel.state = 'CRUISE';
          reel.phaseTime = 0;
        }
      });

      if (committingPending) {
        const slamQueued = pendingSpin.slamQueued;
        pendingSpin.active = false;
        pendingSpin.slamQueued = false;
        pendingSpin.originalGrid = null;
        pendingSpin.originalExpanded = null;
        if (slamQueued) {
          instantStop();
        }
      }
    };

    // Instant Slam Stop: immediately stops all spinning reels with zero delay
    const instantStop = () => {
      if (pendingSpin.active) {
        pendingSpin.slamQueued = true;
        return true;
      }
      const isAnySpinning = reels.some((r) => r.state !== 'IDLE');
      if (!isAnySpinning) return false;
      anticipationDirector.onSlamStop();
      soundEngine.stopAnticipationRiser({ resolve: 'abort' });
      ambientMusicEngine.clearSuspense?.();
      clearActiveAnticipation();
      activeAnticipation.currentBreathScale = 1.0;
      tactileImpact.clearHitstop();
      isDirty = true;

      reels.forEach((reel) => {
        reel.tweens.forEach((t) => t.kill());
        reel.tweens = [];
        const wasPendingNotify = !reel.didNotifyStop;
        reel.didNotifyStop = true;
        reel.state = 'IDLE';
        reel.velocity = 0;
        reel.phaseTime = 0;

        // Immediately place target symbols directly into resting tape & visible strip[4..6]
        if (reel.targetSymbols && reel.targetSymbols.length >= 3) {
          syncRestingTape(reel, reel.targetSymbols);
        }

        if (reel.willExpand) {
          reel.expandedVisible = true;
          reel.tallScaleX = 1;
          reel.tallScaleY = 1;
          reel.tallAlpha = 1;
        }

        if (wasPendingNotify && callbacksRef.current.onColumnStop) {
          callbacksRef.current.onColumnStop(reel.colIndex, reel.willExpand, reel.targetSymbols);
        }
      });

      tactileImpact.onSlamStop({ isTurbo: true });
      audioManager.spin.onSlamStop();

      if (callbacksRef.current.onSlamStop) {
        callbacksRef.current.onSlamStop();
      }

      if (callbacksRef.current.onSpinComplete) {
        callbacksRef.current.onSpinComplete();
      }
      return true;
    };

    // =========================================================================
    // 2026 GUARDIAN ZAP PAUSE -> LIT-UP TILE EXPLOSION -> CANDY-CRUSH CASCADE
    // =========================================================================
    const triggerTileCascade = (
      cellsToExplode = [],
      newGrid = null,
      rowDropFromByCol = null,
      onCascadeComplete = null
    ) => {
      if (!Array.isArray(cellsToExplode) || cellsToExplode.length === 0 || !newGrid) {
        onCascadeComplete?.();
        return;
      }

      if (activeCascade) {
        activeCascade.tweens?.forEach((t) => t.kill());
        activeCascade.timers?.forEach((id) => clearTimeout(id));
        activeCascade = null;
      }

      const nowStart = performance.now();
      const explodedSet = new Set(cellsToExplode.map(([c, r]) => `${c},${r}`));
      const dropOffsets = Array.from({ length: COLS }, () => [0, 0, 0]);

      // Ensure all zapped cells also appear in illuminatedTiles so the electric/solar aura renders during ZAP_PAUSE
      cellsToExplode.forEach(([c, r], idx) => {
        const exists = illuminatedTiles.some((it) => it.col === c && it.row === r);
        if (!exists) {
          illuminatedTiles.push({
            col: c,
            row: r,
            sym: reels[c]?.strip?.[4 + r],
            kind: 'zap',
            order: idx + 1,
            bornAt: nowStart,
            slamBornAt: nowStart,
            explodeAt: 0,
          });
        }
      });

      activeCascade = {
        phase: 'ZAP_PAUSE',
        phaseStart: nowStart,
        cellsToExplode,
        explodedSet,
        newGrid,
        rowDropFromByCol,
        dropOffsets,
        onCascadeComplete,
        tweens: [],
        timers: [],
      };
      isDirty = true;

      // Phase 1 -> Phase 2: After 640ms of the board getting zapped by Guardian power, EXPLODE the lit-up tiles!
      const tExplode = setTimeout(() => {
        if (!activeCascade || isDisposed) return;
        const nowExp = performance.now();
        activeCascade.phase = 'EXPLODING';
        activeCascade.phaseStart = nowExp;
        tactileImpact.onSpecialTileSlam(2, 3, { row: 1 });
        soundEngine.playSpecialTileSlam?.(2, 3);
        soundEngine.playThunderStrike?.();

        cellsToExplode.forEach(([c, r], idx) => {
          const cx = c * COL_W + COL_W / 2;
          const cy = r * ROW_H + ROW_H / 2;
          spawnParticles(cx, cy, 34, idx % 2 === 0 ? '#00f0ff' : '#fbbf24');
          const illum = illuminatedTiles.find((it) => it.col === c && it.row === r);
          if (illum) {
            illum.explodeAt = nowExp;
          }
        });
        isDirty = true;
      }, 640);

      // Phase 2 -> Phase 3: After 420ms of tile explosion leaving empty spaces, drop tiles down (Candy-Crush cascade!)
      const tCascade = setTimeout(() => {
        if (!activeCascade || isDisposed) return;
        const nowCas = performance.now();
        activeCascade.phase = 'CASCADING';
        activeCascade.phaseStart = nowCas;
        illuminatedTiles.length = 0;

        for (let c = 0; c < COLS; c++) {
          const reel = reels[c];
          if (newGrid[c] && newGrid[c].length >= 3) {
            syncRestingTape(reel, newGrid[c]);
          }

          for (let r = 0; r < ROWS; r++) {
            const fromRow =
              rowDropFromByCol && rowDropFromByCol[c] && typeof rowDropFromByCol[c][r] === 'number'
                ? rowDropFromByCol[c][r]
                : r;
            const rowDelta = r - fromRow;
            if (rowDelta > 0) {
              const startOff = -rowDelta * ROW_H;
              activeCascade.dropOffsets[c][r] = startOff;
              const proxy = { y: startOff };
              const tw = gsap.to(proxy, {
                y: 0,
                duration: 0.38 + Math.min(0.14, rowDelta * 0.05),
                delay: (ROWS - 1 - r) * 0.045 + c * 0.025,
                ease: 'back.out(1.65)',
                onUpdate: () => {
                  if (activeCascade && activeCascade.dropOffsets[c]) {
                    activeCascade.dropOffsets[c][r] = proxy.y;
                    isDirty = true;
                  }
                },
                onComplete: () => {
                  if (activeCascade && activeCascade.dropOffsets[c]) {
                    activeCascade.dropOffsets[c][r] = 0;
                    const cx = c * COL_W + COL_W / 2;
                    const cy = r * ROW_H + ROW_H / 2;
                    spawnParticles(cx, cy, 12, '#fde047');
                    soundEngine.playReelStop?.(c, true);
                    isDirty = true;
                  }
                },
              });
              activeCascade.tweens.push(tw);
            } else {
              activeCascade.dropOffsets[c][r] = 0;
            }
          }
        }
        isDirty = true;
      }, 640 + 420);

      // Phase 3 -> Phase 4: Cascade complete! Evaluate new board for second-chance win!
      const tFinish = setTimeout(() => {
        if (!activeCascade || isDisposed) return;
        const doneCb = activeCascade.onCascadeComplete;
        activeCascade.tweens?.forEach((t) => t.kill());
        activeCascade = null;
        illuminatedTiles.length = 0;
        isDirty = true;
        doneCb?.();
      }, 640 + 420 + 540);

      activeCascade.timers.push(tExplode, tCascade, tFinish);
    };

    const fastForwardCascade = () => {
      if (!activeCascade) return false;
      const { cellsToExplode, newGrid, onCascadeComplete, tweens, timers } = activeCascade;
      tweens?.forEach((t) => t.kill());
      timers?.forEach((id) => clearTimeout(id));

      for (let c = 0; c < COLS; c++) {
        const reel = reels[c];
        if (newGrid?.[c] && newGrid[c].length >= 3) {
          syncRestingTape(reel, newGrid[c]);
        }
      }

      cellsToExplode?.forEach(([c, r]) => {
        const cx = c * COL_W + COL_W / 2;
        const cy = r * ROW_H + ROW_H / 2;
        spawnParticles(cx, cy, 18, '#ffd700');
      });

      soundEngine.playSlamStop?.();
      illuminatedTiles.length = 0;
      activeCascade = null;
      isDirty = true;
      onCascadeComplete?.();
      return true;
    };

    // Zero-allocation reusable buffer for 45–65ms micro-hitstop freeze-frame sampling
    const hitstopSample = {
      active: false,
      progress: 1,
      scalePunch: 1,
      flashAlpha: 0,
      flashColor: '#ffd700',
      focalX: 0.5,
      focalY: 0.5,
    };
    let wasHitstopActive = false;

    const tick = () => {
      if (isDisposed) return;
      // Pause canvas drawing while covered by the full-screen splash overlay to keep mobile touch/stylus 100% responsive
      if (isSplashActiveRef.current) return;
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      // High-precision frame delta bounded to [1ms, 45ms] to prevent stutter or physics lag
      const dt = Math.min(0.045, Math.max(0.001, rawDt));

      tactileImpact.sampleHitstop(now, hitstopSample);
      const isHitstopFrozen = hitstopSample.active;
      if (wasHitstopActive && !isHitstopFrozen) {
        isDirty = true;
      }
      wasHitstopActive = isHitstopFrozen;

      const {
        winningLines: wins,
        winningCells: winSet,
        activeWinLineIdx: winIdx,
      } = winStateRef.current;
      const anySpinning = reels.some((r) => r.state !== 'IDLE');
      const hasActiveWins = !anySpinning && wins && wins.length > 0;
      const previewElapsed =
        linesPreviewRef.current.bornAt > 0 ? now - linesPreviewRef.current.bornAt : 99999;
      const hasLinesPreview = !anySpinning && previewElapsed >= 0 && previewElapsed < 3600;
      const hasParticles = particles.length > 0;
      const hasIlluminated =
        illuminatedTiles.length > 0 &&
        (anySpinning ||
          Boolean(activeCascade) ||
          now - illuminatedTiles[illuminatedTiles.length - 1].bornAt < 3400);
      const hasTransitions = reels.some(
        (r) =>
          r.pos !== 0 ||
          (r.tallAlpha > 0.001 && r.tallAlpha < 0.999) ||
          (r.slamCell && now - r.slamCell.bornAt < 300)
      );
      const isActivelyAnimating =
        anySpinning ||
        hasActiveWins ||
        hasLinesPreview ||
        hasParticles ||
        hasTransitions ||
        hasIlluminated ||
        isHitstopFrozen ||
        Boolean(activeCascade);

      // Feed Live Frame-Time Watchdog during active spins so choppy devices auto-adapt immediately
      if (anySpinning) {
        smoothPerformance.recordFrameDelta(rawDt * 1000, true);
      }

      // Intelligent Idle Throttling: If no reels are spinning and no animations/wins/particles are active,
      // draw the resting grid once and suspend drawing to yield 0% GPU load and eliminate thermal heat
      if (!isActivelyAnimating) {
        if (!isDirty) {
          return;
        }
        isDirty = false;
        forceImmediateRedraw = false;
      } else {
        // Post-spin idle win-line pulsing throttle on balanced/lite tiers (keeps spins/bounces/cascades at 60/120Hz!)
        if (!anySpinning && !hasTransitions && !activeCascade && !hasParticles) {
          const perfTier = smoothPerformance.getTier();
          const minIdleFrameMs = perfTier === 'lite' ? 32 : perfTier === 'balanced' ? 22 : 0;
          if (minIdleFrameMs > 0 && !forceImmediateRedraw && now - lastIdlePulseDraw < minIdleFrameMs) {
            return;
          }
          lastIdlePulseDraw = now;
        }
        isDirty = true;
        forceImmediateRedraw = false;
      }

      ctx.setTransform(activeDpr, 0, 0, activeDpr, 0, 0);

      // Smooth subtle breathing zoom toward the active causal spotlight reel (Cinema mode, non-lite GPU)
      const breathLerp = Math.min(1, dt * 6.5);
      const perfTierNow = smoothPerformance.getTier();
      const desiredBreath =
        perfTierNow === 'lite' || isHitstopFrozen ? 1.0 : activeAnticipation.targetBreathScale;
      activeAnticipation.currentBreathScale +=
        (desiredBreath - activeAnticipation.currentBreathScale) * breathLerp;
      const useBreathZoom = !isHitstopFrozen && activeAnticipation.currentBreathScale > 1.0008;

      // Apply micro-hitstop focal scale-punch OR subtle anticipation breathing zoom
      if (isHitstopFrozen && hitstopSample.scalePunch > 1.001) {
        const fx = hitstopSample.focalX * GAME_W;
        const fy = hitstopSample.focalY * GAME_H;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.scale(hitstopSample.scalePunch, hitstopSample.scalePunch);
        ctx.translate(-fx, -fy);
      } else if (useBreathZoom) {
        const spotCol = activeAnticipation.spotlightCol >= 0 ? activeAnticipation.spotlightCol : 2;
        const fx = spotCol * COL_W + COL_W / 2;
        const fy = GAME_H * 0.5;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.scale(activeAnticipation.currentBreathScale, activeAnticipation.currentBreathScale);
        ctx.translate(-fx, -fy);
      }

      if (sprites.staticBg) {
        ctx.drawImage(sprites.staticBg, 0, 0, GAME_W, GAME_H);
      } else {
        ctx.fillStyle = '#060710';
        ctx.fillRect(0, 0, GAME_W, GAME_H);
      }

      // Independent 3D pop-out scale for winning artifacts vs their recessed tile frame!
      const framePulse = 1 + 0.03 * Math.sin(now * 0.0085);
      const popOutPulse = 1.12 + 0.09 * Math.sin(now * 0.011);
      const popLiftY = -4 - 4 * Math.sin(now * 0.011);

      reels.forEach((reel, c) => {
        // 1. Advance continuous C1-smooth physical drum state machine (paused during 45–65ms micro-hitstop!)
        if (reel.state !== 'IDLE' && !isHitstopFrozen) {
          const prevPos = reel.pos;
          let stepDt = dt;
          reel.phaseTime += dt;

          if (reel.state === 'DELAY') {
            if (reel.phaseTime >= reel.delayDur) {
              const carry = reel.phaseTime - reel.delayDur;
              reel.state = 'WINDUP';
              reel.phaseTime = carry;
              stepDt = carry;
            }
          }

          if (reel.state === 'WINDUP') {
            const u = Math.min(1, reel.phaseTime / reel.windupDur);
            // Smooth zero-jerk upward pullback: pos goes 0 -> -pullbackPx, ending at exact v = 0
            reel.pos = -reel.pullbackPx * (0.5 - 0.5 * Math.cos(Math.PI * u));
            reel.velocity =
              -((reel.pullbackPx * Math.PI) / (2 * reel.windupDur)) * Math.sin(Math.PI * u);
            if (u >= 1) {
              const carry = reel.phaseTime - reel.windupDur;
              reel.pos = -reel.pullbackPx;
              reel.velocity = 0;
              reel.state = 'ACCEL';
              reel.phaseTime = carry;
              stepDt = carry;
            }
          }

          if (reel.state === 'ACCEL') {
            const u = Math.min(1, reel.phaseTime / reel.accelDur);
            // Smooth S-curve motor ramp from v=0 -> cruiseVel with zero acceleration discontinuity
            reel.velocity = reel.cruiseVel * (0.5 - 0.5 * Math.cos(Math.PI * u));
            reel.pos += reel.velocity * stepDt;
            if (u >= 1) {
              const carry = reel.phaseTime - reel.accelDur;
              reel.velocity = reel.cruiseVel;
              reel.state = 'CRUISE';
              reel.phaseTime = carry;
            }
          } else if (reel.state === 'CRUISE') {
            reel.velocity = reel.cruiseVel;
            reel.pos += reel.velocity * dt;
            if (!reel.holdUntilCommit && reel.phaseTime >= reel.cruiseDur) {
              if (reel.anticipation && reel.suspenseDur > 0) {
                const carry = reel.phaseTime - reel.cruiseDur;
                reel.state = 'SUSPENSE_CRUISE';
                reel.phaseTime = carry;
              } else {
                enterBrakePhase(reel);
              }
            }
          } else if (reel.state === 'SUSPENSE_CRUISE') {
            const u = Math.min(1, reel.phaseTime / reel.suspenseDur);
            const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
            reel.velocity = reel.cruiseVel + (reel.suspensePeakVel - reel.cruiseVel) * ease;
            reel.pos += reel.velocity * dt;
            if (u >= 1) {
              reel.velocity = reel.suspensePeakVel;
              enterBrakePhase(reel);
            }
          } else if (reel.state === 'BRAKE') {
            const u = Math.min(1, reel.phaseTime / reel.brakeDur);
            const oneMinusU = 1 - u;
            reel.pos = reel.brakeStartPos + reel.brakeDist * (1 - Math.pow(oneMinusU, reel.brakePow));
            reel.velocity =
              u >= 1
                ? 0
                : ((reel.brakePow * reel.brakeDist) / reel.brakeDur) *
                  Math.pow(oneMinusU, reel.brakePow - 1);

            if (u >= 1) {
              reel.pos = reel.stopPos + reel.overshootPx;
              reel.velocity = 0;
              fireColumnImpact(reel);
              reel.state = 'SETTLE';
              reel.phaseTime = 0;
            }
          } else if (reel.state === 'SETTLE') {
            const w = Math.min(1, reel.phaseTime / reel.settleDur);
            const zeta = reel.hasSpecialSlam ? 0.54 : reel.isTurbo ? 0.78 : 0.64;
            const wd = Math.PI * (reel.hasSpecialSlam ? 1.45 : 1.25);
            const sqrtTerm = Math.sqrt(1 - zeta * zeta);
            const env = Math.exp((-zeta * wd * w) / sqrtTerm);
            const rawSpring = env * (Math.cos(wd * w) + (zeta / sqrtTerm) * Math.sin(wd * w));
            const tailFade = w > 0.85 ? 1 - Math.pow((w - 0.85) / 0.15, 2) : 1;
            const springOffset = reel.overshootPx * rawSpring * tailFade;
            reel.pos = reel.stopPos + springOffset;
            reel.velocity = (reel.pos - prevPos) / dt;

            if (w >= 1) {
              finishReelSettle(reel);
            }
          }

          // Detect symbol boundary crossings for reel tick / slow-mo suspense tick audio
          if (
            reel.state === 'ACCEL' ||
            reel.state === 'CRUISE' ||
            reel.state === 'SUSPENSE_CRUISE' ||
            reel.state === 'BRAKE'
          ) {
            const prevStep = Math.floor(prevPos / ROW_H);
            const currStep = Math.floor(reel.pos / ROW_H);
            if (currStep > prevStep) {
              soundEngine.playReelTick(c);
              if (
                reel.state === 'BRAKE' &&
                reel.anticipation &&
                activeAnticipation.shouldPlayTicks &&
                !reel.isTurbo &&
                reel.velocity > 10 &&
                reel.velocity < 1150
              ) {
                reel.suspenseTickStep += 1;
                soundEngine.playSuspenseTick?.(reel.suspenseTickStep, c);
              }
            }
          }
        }

        const isActiveSpinPhase =
          reel.state === 'ACCEL' ||
          reel.state === 'CRUISE' ||
          reel.state === 'SUSPENSE_CRUISE' ||
          reel.state === 'BRAKE';

        // Strictly Causal Spotlight: ONLY highlights the single deciding column AFTER prerequisite reels land
        if (isActiveSpinPhase && c === activeAnticipation.spotlightCol) {
          const isApex = activeAnticipation.tier >= ANTICIPATION_TIERS.APEX;
          const isTier1 = activeAnticipation.tier === ANTICIPATION_TIERS.AMBIENT_TEASE;
          const pulseA = isTier1
            ? 0.08 + 0.04 * Math.sin(now * 0.012)
            : (isApex ? 0.17 : 0.13) + 0.08 * Math.sin(now * (isApex ? 0.022 : 0.016));
          const spotHex = activeAnticipation.spotlightColor || '#ffd700';
          ctx.save();
          ctx.fillStyle = spotHex;
          ctx.globalAlpha = pulseA;
          ctx.fillRect(reel.x, 0, COL_W, GAME_H);
          ctx.globalAlpha = isTier1 ? 0.58 : 0.92;
          ctx.strokeStyle = spotHex;
          ctx.lineWidth = isTier1 ? 2.2 : isApex ? 4.2 : 3.4;
          ctx.strokeRect(reel.x + 2, 2, COL_W - 4, GAME_H - 4);
          ctx.restore();
        }

        // Draw 1x3 Tall Guardian OR Continuous Physical Symbol Drum
        if (reel.expandedVisible && reel.tallAlpha > 0.01) {
          const tallSprite = c >= 3 ? sprites.tallBastetCol : sprites.tallAnubisCol;
          if (tallSprite) {
            ctx.save();
            ctx.translate(reel.centerX, GAME_H / 2);
            ctx.scale(reel.tallScaleX, reel.tallScaleY);
            ctx.globalAlpha = reel.tallAlpha;
            const tallW = tallSprite.__lw || tallSprite.width;
            const tallH = tallSprite.__lh || tallSprite.height;
            ctx.drawImage(tallSprite, -tallW / 2, -tallH / 2, tallW, tallH);
            ctx.restore();
          }
        } else {
          const absVel = Math.abs(reel.velocity);
          const speedRatio = Math.min(1, absVel / 3150);
          // Smooth cinema-shutter motion blur crossfade: sharp below 750 px/s, full directional streak above 2350 px/s
          const blurMix =
            reel.state === 'IDLE' || reel.state === 'DELAY'
              ? 0
              : Math.max(0, Math.min(1, (absVel - 750) / 1600));
          const motionBlend =
            reel.state === 'IDLE' || reel.state === 'DELAY'
              ? 0
              : Math.min(1, absVel / 1200);
          const velStretchY = 1 + speedRatio * 0.055;
          const velSquashX = 1 - speedRatio * 0.02;
          const isIdle = reel.state === 'IDLE';

          const baseIdx = Math.floor(reel.pos / ROW_H);
          const minK = baseIdx - 1;
          const maxK = baseIdx + 4;
          const logicalStopIdx = reel.state === 'SETTLE' ? reel.stopIdx : 0;

          for (let k = minK; k <= maxK; k++) {
            const sym = getTapeSymbol(reel, k);
            if (!sym) continue;

            // Logical row (0, 1, 2) only applies cleanly when IDLE or SETTLING on the final landing window
            const logicalRow =
              isIdle || reel.state === 'SETTLE' ? logicalStopIdx + 2 - k : -99;
            const cascadeDropY =
              isIdle &&
              logicalRow >= 0 &&
              logicalRow < ROWS &&
              activeCascade?.phase === 'CASCADING' &&
              activeCascade.dropOffsets?.[c]
                ? activeCascade.dropOffsets[c][logicalRow] || 0
                : 0;

            const centerY = (2 - k) * ROW_H + ROW_H / 2 + reel.pos + cascadeDropY;
            if (centerY < -ROW_H || centerY > GAME_H + ROW_H) continue;

            const cellCommaKey =
              logicalRow >= 0 && logicalRow < ROWS ? CELL_COMMA_KEYS[c][logicalRow] : null;
            const cellDashKey =
              logicalRow >= 0 && logicalRow < ROWS ? CELL_DASH_KEYS[c][logicalRow] : null;

            const isCascadeTargetCell =
              cellCommaKey !== null &&
              Boolean(activeCascade?.explodedSet?.has(cellCommaKey));

            // During EXPLODING phase, zapped tiles burst outward and vanish into empty space!
            if (isCascadeTargetCell && activeCascade?.phase === 'EXPLODING') {
              const expElapsed = Math.max(0, now - activeCascade.phaseStart);
              const expProg = Math.min(1, expElapsed / 400);
              const sprite = sprites[`win_${sym.id}`] || sprites[`sym_${sym.id}`];
              if (sprite && expProg < 0.65) {
                const scaleOut = 1 + 0.42 * Math.sin((expProg / 0.65) * Math.PI * 0.5);
                const alphaOut = Math.max(0, 1 - expProg / 0.62);
                const baseW = sprite.__lw || sprite.width;
                const baseH = sprite.__lh || sprite.height;
                const dw = Math.round(baseW * scaleOut);
                const dh = Math.round(baseH * scaleOut);
                ctx.save();
                ctx.globalAlpha = alphaOut;
                ctx.drawImage(
                  sprite,
                  Math.round(reel.centerX - dw / 2),
                  Math.round(centerY - dh / 2),
                  dw,
                  dh
                );
                ctx.restore();
              }
              // Draw supernova shockwave ring & burst over the exploding cell
              ctx.save();
              ctx.globalCompositeOperation = 'screen';
              if (sprites.bonusSupernovaBurst) {
                const bScale = 0.45 + Math.sin(expProg * Math.PI) * 1.45;
                const bSz = Math.round(ROW_H * 1.38 * bScale);
                ctx.globalAlpha = Math.max(0, 1 - expProg * 0.85);
                ctx.translate(reel.centerX, centerY);
                ctx.rotate(expProg * 2.1);
                ctx.drawImage(sprites.bonusSupernovaBurst, -bSz / 2, -bSz / 2, bSz, bSz);
              }
              ctx.restore();
              continue;
            }

            // During ZAP_PAUSE phase, zapped tiles vibrate with electric/solar overcharge before exploding!
            const zapJitterX =
              isCascadeTargetCell && activeCascade?.phase === 'ZAP_PAUSE'
                ? (Math.random() - 0.5) * 9
                : 0;
            const zapJitterY =
              isCascadeTargetCell && activeCascade?.phase === 'ZAP_PAUSE'
                ? (Math.random() - 0.5) * 9
                : 0;

            const isWinningCell =
              !anySpinning &&
              !activeCascade &&
              cellDashKey !== null &&
              (winSet.has(cellDashKey) || winSet.has(cellCommaKey));

            const frameSprite = sprites[`frame_${sym.id}`];
            const popSprite = sprites[`pop_${sym.id}`];

            // If this symbol is a winning cell and has separate 3D Frame + Pop-Out Artifact layers,
            // animate the 3D object lifting up and bursting out off its tile frame!
            if (isWinningCell && frameSprite && popSprite) {
              const fw = Math.round((frameSprite.__lw || frameSprite.width) * framePulse);
              const fh = Math.round((frameSprite.__lh || frameSprite.height) * framePulse);
              const fx = Math.round(reel.centerX - fw / 2);
              const fy = Math.round(centerY - fh / 2);
              ctx.drawImage(frameSprite, fx, fy, fw, fh);

              const pw = Math.round((popSprite.__lw || popSprite.width) * popOutPulse);
              const ph = Math.round((popSprite.__lh || popSprite.height) * popOutPulse);
              const px = Math.round(reel.centerX - pw / 2);
              const py = Math.round(centerY - ph / 2 + popLiftY);
              ctx.drawImage(popSprite, px, py, pw, ph);
            } else {
              const sprite =
                isWinningCell || isCascadeTargetCell
                  ? sprites[`win_${sym.id}`] || sprites[`sym_${sym.id}`]
                  : sprites[`sym_${sym.id}`];

              if (!sprite) continue;

              const sw = sprite.__lw || sprite.width;
              const sh = sprite.__lh || sprite.height;

              // Check if this specific visible cell just slammed into place (within 260ms)
              let slamBornAt = 0;
              if (logicalRow >= 0 && logicalRow < ROWS && (isIdle || reel.state === 'SETTLE')) {
                const illumEntry = illuminatedTiles.find(
                  (it) => it.col === c && it.row === logicalRow
                );
                if (illumEntry && illumEntry.slamBornAt) {
                  slamBornAt = illumEntry.slamBornAt;
                } else if (reel.slamCell && reel.slamCell.row === logicalRow) {
                  slamBornAt = reel.slamCell.bornAt;
                }
              }
              const slamElapsed = slamBornAt > 0 ? now - slamBornAt : 9999;

              if (slamElapsed >= 0 && slamElapsed < 280) {
                // Heavy Physical Slam-Crush Scale (1.36x -> 1.0x impact crush + seismic shockwave ring!)
                const slamProg = slamElapsed / 280;
                const slamScale = 1 + 0.36 * Math.pow(1 - slamProg, 1.6);
                const dw = sw * slamScale;
                const dh = sh * slamScale;
                const dx = reel.centerX - dw / 2 + zapJitterX;
                const dy = centerY - dh / 2 + zapJitterY;
                ctx.drawImage(sprite, dx, dy, dw, dh);

                // Expanding gold-cyan seismic shockwave ring on slam impact
                ctx.save();
                ctx.strokeStyle = `rgba(251, 191, 36, ${(0.92 * (1 - slamProg)).toFixed(2)})`;
                ctx.lineWidth = 4.5 * (1 - slamProg * 0.6);
                ctx.beginPath();
                ctx.arc(reel.centerX, centerY, 26 + slamProg * 72, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
              } else if (isWinningCell || (isCascadeTargetCell && activeCascade?.phase === 'ZAP_PAUSE')) {
                const zapScale =
                  isCascadeTargetCell && activeCascade?.phase === 'ZAP_PAUSE'
                    ? 1.08 + 0.08 * Math.sin(now * 0.045)
                    : popOutPulse;
                const dw = Math.round(sw * zapScale);
                const dh = Math.round(sh * zapScale);
                const dx = Math.round(reel.centerX - dw / 2 + zapJitterX);
                const dy = Math.round(centerY - dh / 2 + zapJitterY);
                ctx.drawImage(sprite, dx, dy, dw, dh);
              } else if (isIdle) {
                // Resting state: 1:1 native-pixel hardware blit (HiDPI-sharp on Retina/4K)
                const dx = Math.round(reel.centerX - sw / 2 + zapJitterX);
                const dy = Math.round(centerY - sh / 2 + zapJitterY);
                ctx.drawImage(sprite, dx, dy, sw, sh);
              } else {
                // Active physical reel motion: subtle cylindrical drum curvature + cinema directional motion blur
                const normY = (centerY - GAME_H * 0.5) / (GAME_H * 0.5);
                const edgeCurve = Math.min(1, normY * normY);
                const cylScaleY = 1 - 0.06 * motionBlend * edgeCurve;
                const cylScaleX = 1 - 0.02 * motionBlend * edgeCurve;
                const scaleX = velSquashX * cylScaleX;
                const scaleY = velStretchY * cylScaleY;

                const blurSprite = sprites[`blur_${sym.id}`];
                const blurLW = blurSprite ? blurSprite.__lw || blurSprite.width : sw;
                const blurLH = blurSprite ? blurSprite.__lh || blurSprite.height : sh;

                if (blurSprite && blurMix >= 0.92) {
                  // Full cruise motion streak (single draw call!)
                  const bw = blurLW * scaleX;
                  const bh = blurLH * scaleY;
                  ctx.drawImage(blurSprite, reel.centerX - bw / 2, centerY - bh / 2, bw, bh);
                } else if (blurSprite && blurMix > 0.03) {
                  // Constant-luminance crossfade between sharp tile and directional motion-blur streak
                  const dw = sw * scaleX;
                  const dh = sh * scaleY;
                  const bw = blurLW * scaleX;
                  const bh = blurLH * scaleY;
                  if (blurMix <= 0.65) {
                    ctx.drawImage(sprite, reel.centerX - dw / 2, centerY - dh / 2, dw, dh);
                    ctx.globalAlpha = blurMix;
                    ctx.drawImage(blurSprite, reel.centerX - bw / 2, centerY - bh / 2, bw, bh);
                  } else {
                    const fadeT = (blurMix - 0.65) / 0.27;
                    ctx.globalAlpha = 1 - fadeT;
                    ctx.drawImage(sprite, reel.centerX - dw / 2, centerY - dh / 2, dw, dh);
                    ctx.globalAlpha = 0.65 + fadeT * 0.35;
                    ctx.drawImage(blurSprite, reel.centerX - bw / 2, centerY - bh / 2, bw, bh);
                  }
                  ctx.globalAlpha = 1;
                } else {
                  // Sub-pixel floating-point positioning eliminates 1px judder during windup, slow-mo & settle!
                  const dw = sw * scaleX;
                  const dh = sh * scaleY;
                  ctx.drawImage(sprite, reel.centerX - dw / 2, centerY - dh / 2, dw, dh);
                }
              }
            }

            if (isWinningCell) {
              // Sparkling 4-point star glint that rotates and twinkles on winning symbols
              const glintTime = now * 0.006 + c * 1.6 + logicalRow * 2.3;
              const glintAlpha = 0.4 + 0.6 * Math.sin(glintTime);
              if (glintAlpha > 0.1) {
                const glintX = reel.centerX + 36;
                const glintY = centerY - 36 + popLiftY;
                const starSize = 7 + 5 * Math.sin(glintTime);
                ctx.save();
                ctx.translate(glintX, glintY);
                ctx.rotate(glintTime * 0.4);
                ctx.fillStyle = `rgba(255, 240, 160, ${glintAlpha.toFixed(2)})`;
                ctx.beginPath();
                ctx.moveTo(0, -starSize);
                ctx.quadraticCurveTo(0, 0, starSize, 0);
                ctx.quadraticCurveTo(0, 0, 0, starSize);
                ctx.quadraticCurveTo(0, 0, -starSize, 0);
                ctx.quadraticCurveTo(0, 0, 0, -starSize);
                ctx.fill();
                ctx.restore();
              }
            }
          }
        }

        // Attentional Tunneling: softly dim already-landed non-trigger cells during Tier 2/3 suspense
        // so the landed trigger tiles (e.g. 2 Scatters or 4-of-a-Kind) visually link to the spotlight reel
        if (
          activeAnticipation.dimAlpha > 0.01 &&
          activeAnticipation.spotlightCol > c &&
          (reel.state === 'IDLE' || reel.state === 'SETTLE')
        ) {
          ctx.save();
          for (let r = 0; r < ROWS; r++) {
            const cellKey = CELL_DASH_KEYS[c][r];
            const isFocus = activeAnticipation.focusCellKeys.has(cellKey);
            if (!isFocus) {
              ctx.fillStyle = `rgba(6, 4, 16, ${activeAnticipation.dimAlpha.toFixed(2)})`;
              ctx.fillRect(reel.x, r * ROW_H, COL_W, ROW_H);
            } else {
              const rimAlpha = 0.65 + 0.25 * Math.sin(now * 0.018 + c);
              ctx.strokeStyle = activeAnticipation.spotlightColor || '#ffd700';
              ctx.globalAlpha = rimAlpha;
              ctx.lineWidth = 3;
              ctx.strokeRect(reel.x + 6, r * ROW_H + 6, COL_W - 12, ROW_H - 12);
              ctx.globalAlpha = 1;
            }
          }
          ctx.restore();
        }
      });

      // 2026 Architectural Fluted Gold & Lapis Reel Divider Pillars
      if (sprites.reelDividerPillars) {
        ctx.drawImage(sprites.reelDividerPillars, 0, 0, GAME_W, GAME_H);
      }

      if (sprites.staticShade) {
        ctx.drawImage(sprites.staticShade, 0, 0, GAME_W, GAME_H);
      }

      // =========================================================================
      // 2026 GUARDIAN LIGHTNING & SOLAR FIRE TILE ILLUMINATION + 3-TILE SUPERNOVA
      // =========================================================================
      if (hasIlluminated) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // 1. If 2+ tiles are illuminated, draw crackling electric & solar tether arcs connecting them!
        if (illuminatedTiles.length >= 2) {
          for (let i = 0; i < illuminatedTiles.length - 1; i++) {
            const a = illuminatedTiles[i];
            const b = illuminatedTiles[i + 1];
            const ax = a.col * COL_W + COL_W / 2;
            const ay = a.row * ROW_H + ROW_H / 2;
            const bx = b.col * COL_W + COL_W / 2;
            const by = b.row * ROW_H + ROW_H / 2;

            // Outer golden-cyan plasma beam
            ctx.strokeStyle =
              illuminatedTiles.length >= 3
                ? 'rgba(251, 191, 36, 0.65)'
                : 'rgba(0, 240, 255, 0.55)';
            ctx.lineWidth = 10 + 3 * Math.sin(now * 0.025);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            const steps = 6;
            for (let s = 1; s < steps; s++) {
              const t = s / steps;
              const jx = ax + (bx - ax) * t + (Math.random() - 0.5) * 18;
              const jy = ay + (by - ay) * t + (Math.random() - 0.5) * 18;
              ctx.lineTo(jx, jy);
            }
            ctx.lineTo(bx, by);
            ctx.stroke();

            // Hot white-gold core filament
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.5;
            ctx.stroke();
          }
        }

        // 2. Draw Electric & Fire Aura Sprite + Supernova Detonation around each Illuminated Tile
        illuminatedTiles.forEach((it) => {
          const cx = it.col * COL_W + COL_W / 2;
          const cy = it.row * ROW_H + ROW_H / 2;
          const ageMs = now - it.bornAt;
          const entryScale = Math.min(1, ageMs / 140);
          const pulse = 1 + 0.06 * Math.sin(now * 0.018 + it.order);

          if (sprites.tileElectricFireAura) {
            const auraSz = Math.round(ROW_H * 1.16 * entryScale * pulse);
            ctx.drawImage(
              sprites.tileElectricFireAura,
              Math.round(cx - auraSz / 2),
              Math.round(cy - auraSz / 2),
              auraSz,
              auraSz
            );
          } else {
            ctx.strokeStyle = it.order % 2 === 1 ? '#00f0ff' : '#fbbf24';
            ctx.lineWidth = 4;
            ctx.strokeRect(cx - COL_W * 0.44, cy - ROW_H * 0.44, COL_W * 0.88, ROW_H * 0.88);
          }

          // If 3rd tile hit -> Supernova Explosion Burst on all 3 tiles!
          if (it.explodeAt > 0 && now >= it.explodeAt) {
            const expElapsed = now - it.explodeAt;
            if (expElapsed < 1650) {
              const expProg = expElapsed / 1650;
              const burstScale = 0.55 + Math.sin(expProg * Math.PI) * 1.35;
              const burstAlpha = Math.max(0, 1 - expProg * 0.85);
              ctx.save();
              ctx.globalAlpha = burstAlpha;
              ctx.translate(cx, cy);
              ctx.rotate(expProg * 1.8);
              if (sprites.bonusSupernovaBurst) {
                const bSz = Math.round(ROW_H * 1.45 * burstScale);
                ctx.drawImage(sprites.bonusSupernovaBurst, -bSz / 2, -bSz / 2, bSz, bSz);
              }
              ctx.restore();
            }
          }
        });

        ctx.restore();

        // 3. Draw Crisp Charge Counter Badges on Illuminated Tiles ("⚡ 1/3", "⚡🔥 2/3 SUSPENSE!", "💥 3/3 BONUS!")
        ctx.save();
        illuminatedTiles.forEach((it) => {
          const cx = it.col * COL_W + COL_W / 2;
          const cy = it.row * ROW_H + ROW_H - 20;
          const isZapPause = activeCascade?.phase === 'ZAP_PAUSE';
          const isExploding = activeCascade?.phase === 'EXPLODING';
          const isTriple = illuminatedTiles.length >= 3;
          const badgeText = isExploding
            ? '💥 EXPLODING!'
            : isZapPause
            ? '⚡ ZAPPED!'
            : isTriple
            ? `💥 ${it.order}/3 BONUS!`
            : `⚡ ${it.order}/3 CHARGED`;
          const bw = isTriple || isExploding ? 114 : 104;
          const bh = 22;

          ctx.fillStyle =
            isTriple || isExploding || isZapPause
              ? 'rgba(180, 83, 9, 0.94)'
              : 'rgba(8, 25, 56, 0.92)';
          ctx.strokeStyle = isTriple || isExploding || isZapPause ? '#fde047' : '#00f0ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = "900 11px 'Cinzel', sans-serif";
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, cx, cy);
        });
        ctx.restore();
      }

      // =========================================================================
      // 2026 INTERACTIVE ACTIVE PAYLINES PREVIEW OVERLAY (1, 2, 5, 10, OR 15 LINES)
      // Whenever the player adjusts or taps the LINES selector, render all active
      // payline laser paths (1..selectedLines) directly across the 5x3 reel board
      // with numbered edge badges so they immediately see what the adjustment does!
      // =========================================================================
      if (hasLinesPreview) {
        const activeCount = Math.min(
          PAYLINES.length,
          Math.max(1, linesPreviewRef.current.selectedLines || 15)
        );
        const activePaylines = PAYLINES.slice(0, activeCount);
        const fadeAlpha =
          previewElapsed < 140
            ? previewElapsed / 140
            : previewElapsed > 2900
            ? Math.max(0, 1 - (previewElapsed - 2900) / 700)
            : 1;
        const pulse = 0.88 + 0.12 * Math.sin(now * 0.009);

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Slightly dim the underlying symbol tiles so the payline paths pop with razor clarity
        ctx.fillStyle = `rgba(3, 7, 18, ${(0.34 * fadeAlpha).toFixed(3)})`;
        ctx.fillRect(0, 0, GAME_W, GAME_H);

        // Precompute vertical lane offsets per (col, row) cell so overlapping paylines fan out cleanly
        const cellLineMap = new Map();
        activePaylines.forEach((pl, idx) => {
          pl.rows.forEach((r, c) => {
            const key = `${c},${r}`;
            if (!cellLineMap.has(key)) cellLineMap.set(key, []);
            cellLineMap.get(key).push(idx);
          });
        });

        const getPointForLineCell = (lineIdx, c, r) => {
          const list = cellLineMap.get(`${c},${r}`) || [lineIdx];
          const posInCell = list.indexOf(lineIdx);
          const totalInCell = list.length;
          // Spread up to ±26px vertically inside the 170px row height when multiple lines share a tile
          const stepPx = totalInCell <= 1 ? 0 : Math.min(8.5, 52 / (totalInCell - 1));
          const offsetY = (posInCell - (totalInCell - 1) / 2) * stepPx;
          return {
            x: c * COL_W + COL_W / 2,
            y: r * ROW_H + ROW_H / 2 + offsetY,
          };
        };

        // 1. Draw each active payline path (from #1 up to #selectedLines)
        activePaylines.forEach((pl, idx) => {
          const isNewestLine = idx === activeCount - 1;
          const pts = pl.rows.map((r, c) => getPointForLineCell(idx, c, r));
          const startEdge = { x: 24, y: pts[0].y };
          const endEdge = { x: GAME_W - 24, y: pts[pts.length - 1].y };
          const fullPts = [startEdge, ...pts, endEdge];

          // Outer neon laser aura
          ctx.beginPath();
          fullPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = pl.color;
          ctx.lineWidth = isNewestLine ? 12 : activeCount <= 5 ? 10 : 7.5;
          ctx.globalAlpha = (isNewestLine ? 0.42 : 0.26) * fadeAlpha * pulse;
          ctx.stroke();

          // Crisp colored core beam
          ctx.beginPath();
          fullPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = pl.color;
          ctx.lineWidth = isNewestLine ? 5.2 : activeCount <= 5 ? 4.2 : 3.1;
          ctx.globalAlpha = (isNewestLine ? 0.98 : 0.88) * fadeAlpha;
          ctx.stroke();

          // Hot white inner filament
          ctx.beginPath();
          fullPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = isNewestLine ? 1.8 : 1.1;
          ctx.globalAlpha = (isNewestLine ? 0.92 : 0.65) * fadeAlpha;
          ctx.stroke();

          // Anchor nodes at each reel column center
          pts.forEach((p) => {
            ctx.beginPath();
            ctx.arc(p.x, p.y, isNewestLine ? 6.2 : 4.5, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = 0.95 * fadeAlpha;
            ctx.fill();
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = pl.color;
            ctx.stroke();
          });
        });

        // 2. Draw numbered payline badges (#1 .. #N) on Left (odd lines) and Right (even lines) edges
        activePaylines.forEach((pl, idx) => {
          const isLeftBadge = idx % 2 === 0;
          const anchorPt = isLeftBadge
            ? getPointForLineCell(idx, 0, pl.rows[0])
            : getPointForLineCell(idx, COLS - 1, pl.rows[COLS - 1]);
          const bx = isLeftBadge ? 22 : GAME_W - 22;
          const by = Math.max(18, Math.min(GAME_H - 18, anchorPt.y));
          const bw = 32;
          const bh = 20;

          ctx.globalAlpha = 0.96 * fadeAlpha;
          ctx.fillStyle = '#090d16';
          ctx.strokeStyle = pl.color;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.roundRect(bx - bw / 2, by - bh / 2, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = "900 11px 'Cinzel', sans-serif";
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`#${pl.id}`, bx, by + 0.5);
        });

        // 3. Top-center HUD pill banner on the reel canvas confirming active payline count
        const bannerText = `${activeCount} ACTIVE PAYLINE${activeCount > 1 ? 'S' : ''} SELECTED`;
        const pillW = 290;
        const pillH = 30;
        const pillX = GAME_W / 2 - pillW / 2;
        const pillY = 10;

        ctx.globalAlpha = 0.95 * fadeAlpha;
        ctx.fillStyle = 'rgba(8, 15, 32, 0.92)';
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 15);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fde047';
        ctx.font = "900 13px 'Cinzel', sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bannerText, GAME_W / 2, pillY + pillH / 2 + 0.5);

        ctx.restore();
      }

      // Draw Multi-Layered Payline & Scatter Win Lasers
      if (!anySpinning && wins && wins.length > 0) {
        const activeWin = wins[winIdx % wins.length];
        if (activeWin) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          if (activeWin.isScatter) {
            const rawScatterCells = activeWin.cells || [];
            const sPts = rawScatterCells.map(([c, r]) => ({
              x: c * COL_W + COL_W / 2,
              y: r * ROW_H + ROW_H / 2,
            }));

            if (sPts.length > 0) {
              ctx.beginPath();
              sPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 14;
              ctx.globalAlpha = 0.35;
              ctx.stroke();

              ctx.beginPath();
              sPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = 4.5;
              ctx.globalAlpha = 0.95;
              ctx.stroke();

              sPts.forEach((p) => {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
                ctx.fillStyle = '#fbbf24';
                ctx.fill();
                ctx.lineWidth = 3.5;
                ctx.strokeStyle = '#ffffff';
                ctx.stroke();
              });
            }
          } else if (activeWin.line) {
            const allPts = activeWin.line.rows.map((r, c) => ({
              x: c * COL_W + COL_W / 2,
              y: r * ROW_H + ROW_H / 2,
            }));
            const winPts =
              Array.isArray(activeWin.cells) && activeWin.cells.length > 0
                ? activeWin.cells.map(([c, r]) => ({
                    x: c * COL_W + COL_W / 2,
                    y: r * ROW_H + ROW_H / 2,
                  }))
                : allPts.slice(0, activeWin.matchCount);
            const activeLineColor = visualFeedbackEngine.getPaylineColor(activeWin.line.color, winIdx);

            // Subtle dashed path for the full 5-reel payline template
            if (activeWin.matchCount < COLS) {
              ctx.save();
              ctx.setLineDash([7, 7]);
              ctx.beginPath();
              allPts.forEach((p, idx) =>
                idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)
              );
              ctx.strokeStyle = activeLineColor;
              ctx.lineWidth = 3;
              ctx.globalAlpha = 0.28;
              ctx.stroke();
              ctx.restore();
            }

            // Bright solid laser strictly across the actual winning combination (0 .. matchCount - 1)
            ctx.beginPath();
            winPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.strokeStyle = activeLineColor;
            ctx.lineWidth = 15;
            ctx.globalAlpha = 0.34;
            ctx.stroke();

            ctx.beginPath();
            winPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.strokeStyle = activeLineColor;
            ctx.lineWidth = 6.5;
            ctx.globalAlpha = 0.96;
            ctx.stroke();

            ctx.beginPath();
            winPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.4;
            ctx.globalAlpha = 0.96;
            ctx.stroke();

            const winCells =
              activeWin.cells ||
              (activeWin.line
                ? Array.from({ length: activeWin.matchCount || 0 }, (_, c) => [c, activeWin.line.rows[c]])
                : []);

            winCells.forEach(([c, r]) => {
              const cx = c * COL_W + COL_W / 2;
              const cy = r * ROW_H + ROW_H / 2;
              ctx.beginPath();
              ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();
              ctx.lineWidth = 3.5;
              ctx.strokeStyle = activeWin.line.color;
              ctx.stroke();
            });
          }

          ctx.restore();
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        if (!isHitstopFrozen) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 200 * dt;
          p.alpha -= p.decay * dt;

          if (p.alpha <= 0) {
            particles[i] = particles[particles.length - 1];
            particles.pop();
            releaseParticle(p);
            continue;
          }
        }

        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if ((isHitstopFrozen && hitstopSample.scalePunch > 1.001) || useBreathZoom) {
        ctx.restore();
      }

      // Subtle radial impact flash during micro-hitstop freeze-frame for crisp visual weight
      if (isHitstopFrozen && hitstopSample.flashAlpha > 0.005) {
        const fx = hitstopSample.focalX * GAME_W;
        const fy = hitstopSample.focalY * GAME_H;
        const grad = ctx.createRadialGradient(fx, fy, 12, fx, fy, GAME_W * 0.58);
        grad.addColorStop(0, hitstopSample.flashColor || '#ffd700');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.28, hitstopSample.flashAlpha);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, GAME_W, GAME_H);
        ctx.restore();
      }
    };

    gsap.ticker.add(tick);
    engineRef.current = {
      startSpin,
      beginPendingSpin,
      abortPendingSpin,
      instantStop,
      isSpinning: () => reels.some((r) => r.state !== 'IDLE'),
      markDirty,
      triggerTileCascade,
      fastForwardCascade,
    };

    const handleVisibility = () => {
      if (document.hidden) {
        gsap.ticker.remove(tick);
      } else {
        lastTime = performance.now();
        isDirty = true;
        gsap.ticker.add(tick);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('resize', syncCanvasResolution, { passive: true });

    return () => {
      isDisposed = true;
      gsap.ticker.remove(tick);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', syncCanvasResolution);
      reels.forEach((r) => r.tweens.forEach((t) => t.kill()));
    };
  }, []);

  useEffect(() => {
    if (!spinTrigger || !engineRef.current) return;
    engineRef.current.startSpin(
      spinTrigger.targetGrid,
      spinTrigger.targetExpanded,
      Boolean(spinTrigger.isTurbo),
      spinTrigger.spinMeta || null
    );
  }, [spinTrigger]);

  return (
    <div className="phaser-reel-canvas-host" style={{ width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        width={GAME_W}
        height={GAME_H}
        style={{ width: '100%', height: '100%', display: 'block' }}
      />
    </div>
  );
}));

export default PhaserReelEngine;
