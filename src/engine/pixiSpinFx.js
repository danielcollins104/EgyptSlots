// ============================================================================
// PIXIJS 8 SPIN FX LAYER (`src/engine/pixiSpinFx.js`)
// ============================================================================
// Additive GPU overlay for:
//   - subtle directional speed streaks during high-speed reel cruise
//   - golden scarab / chakra glow on winning cells
//   - pooled particle bursts for honest net-win celebrations
//
// The authoritative reel symbols remain on the existing canvas engine.
// This layer never reads unrevealed outcomes and never mutates RNG.
// All textures, particles, tickers, and the Application are destroyed on teardown.
// ============================================================================

import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { visualFeedbackEngine } from '../experience/VisualFeedbackEngine.js';
import { playerPreferenceManager } from '../experience/PlayerPreferenceManager.js';
import { smoothPerformance } from '../plugins/smoothPerformancePlugin.js';

const GAME_W = 850;
const GAME_H = 510;
const COLS = 5;
const ROWS = 3;
const COL_W = GAME_W / COLS;
const ROW_H = GAME_H / ROWS;
const MAX_POOL = 72;

function parseCellKey(key) {
  if (typeof key !== 'string') return null;
  const parts = key.includes(',') ? key.split(',') : key.split('-');
  const col = Number(parts[0]);
  const row = Number(parts[1]);
  if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return null;
  return { col, row };
}

function makeCircleTexture(app, radius, color) {
  const g = new Graphics();
  g.circle(radius, radius, radius);
  g.fill({ color, alpha: 1 });
  const texture = app.renderer.generateTexture({ target: g });
  g.destroy();
  return texture;
}

export class PixiSpinFxEngine {
  constructor() {
    this.app = null;
    this.host = null;
    this.root = null;
    this.streakLayer = null;
    this.glowLayer = null;
    this.particleLayer = null;
    this.particlePool = [];
    this.liveParticles = [];
    this.glowNodes = [];
    this.streaks = [];
    this.circleTexture = null;
    this.goldTexture = null;
    this.cyanTexture = null;
    this.ready = false;
    this.destroyed = false;
    this.isSpinning = false;
    this.winningCells = new Set();
    this._tick = this._tick.bind(this);
    this._resizeObserver = null;
  }

  async mount(hostEl) {
    if (!hostEl || this.destroyed) return false;
    this.host = hostEl;

    const app = new Application();
    const cap = smoothPerformance.getProfile()?.maxCanvasDpr || 2;
    const dpr = Math.min(cap, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    await app.init({
      width: GAME_W,
      height: GAME_H,
      backgroundAlpha: 0,
      antialias: smoothPerformance.getTier() !== 'lite',
      resolution: dpr,
      autoDensity: true,
      preference: 'webgl',
      powerPreference: 'high-performance',
    });

    if (this.destroyed) {
      app.destroy(true, { children: true, texture: true, textureSource: true });
      return false;
    }

    this.app = app;
    app.canvas.className = 'pixi-spin-fx-canvas';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.display = 'block';
    app.canvas.style.pointerEvents = 'none';
    hostEl.appendChild(app.canvas);

    this.root = new Container();
    this.streakLayer = new Container();
    this.glowLayer = new Container();
    this.particleLayer = new Container();
    this.root.addChild(this.streakLayer);
    this.root.addChild(this.glowLayer);
    this.root.addChild(this.particleLayer);
    app.stage.addChild(this.root);

    this.circleTexture = makeCircleTexture(app, 8, 0xffffff);
    this.goldTexture = makeCircleTexture(app, 10, 0xffd700);
    this.cyanTexture = makeCircleTexture(app, 10, 0x00e5ff);

    this._buildStreaks();
    this._buildParticlePool();
    app.ticker.add(this._tick);
    this.ready = true;
    this._syncSize();

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._syncSize());
      this._resizeObserver.observe(hostEl);
    }
    return true;
  }

  _syncSize() {
    if (!this.app || !this.host) return;
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    this.app.renderer.resize(w, h);
    this.root.scale.set(w / GAME_W, h / GAME_H);
  }

  _buildStreaks() {
    for (let c = 0; c < COLS; c++) {
      const streak = new Graphics();
      streak.rect(c * COL_W + 10, 0, COL_W - 20, GAME_H);
      streak.fill({ color: 0xfff4c2, alpha: 0.045 });
      streak.alpha = 0;
      this.streakLayer.addChild(streak);
      this.streaks.push(streak);
    }
  }

  _buildParticlePool() {
    for (let i = 0; i < MAX_POOL; i++) {
      const sprite = new Sprite(this.goldTexture);
      sprite.anchor.set(0.5);
      sprite.visible = false;
      sprite.alpha = 0;
      this.particleLayer.addChild(sprite);
      this.particlePool.push({
        sprite,
        vx: 0,
        vy: 0,
        life: 0,
        decay: 1,
      });
    }
  }

  _acquireParticle() {
    return this.particlePool.pop() || null;
  }

  _releaseParticle(p) {
    if (!p) return;
    p.sprite.visible = false;
    p.sprite.alpha = 0;
    p.life = 0;
    this.particlePool.push(p);
  }

  setSpinning(isSpinning) {
    this.isSpinning = Boolean(isSpinning);
    if (!this.isSpinning) {
      this.streaks.forEach((s) => {
        s.alpha = 0;
      });
    }
  }

  setWinningCells(cellSet) {
    const next = cellSet instanceof Set ? cellSet : new Set(cellSet || []);
    const changed =
      next.size !== this.winningCells.size ||
      [...next].some((k) => !this.winningCells.has(k));
    this.winningCells = next;
    this._rebuildGlows();
    if (changed && next.size > 0 && !this.isSpinning) {
      this.burstWins();
    }
  }

  _clearGlows() {
    this.glowNodes.forEach((node) => {
      this.glowLayer.removeChild(node);
      node.destroy();
    });
    this.glowNodes = [];
  }

  _rebuildGlows() {
    this._clearGlows();
    if (!this.ready || this.winningCells.size === 0) return;
    if (playerPreferenceManager.isReducedMotion()) return;

    this.winningCells.forEach((key) => {
      const cell = parseCellKey(key);
      if (!cell) return;
      const glow = new Graphics();
      const cx = cell.col * COL_W + COL_W / 2;
      const cy = cell.row * ROW_H + ROW_H / 2;
      const color = visualFeedbackEngine.getPaylineColor('#ffd700', cell.col);
      glow.circle(cx, cy, 58);
      glow.fill({ color, alpha: 0.16 });
      glow.circle(cx, cy, 34);
      glow.fill({ color: 0xfff1a8, alpha: 0.12 });
      this.glowLayer.addChild(glow);
      this.glowNodes.push(glow);
    });
  }

  burstWins() {
    if (!this.ready) return;
    if (!visualFeedbackEngine.shouldAllowHeavyParticles()) return;
    const mult = visualFeedbackEngine.getParticleMultiplier();
    const perCell = Math.max(2, Math.round(6 * mult));

    this.winningCells.forEach((key) => {
      const cell = parseCellKey(key);
      if (!cell) return;
      const cx = cell.col * COL_W + COL_W / 2;
      const cy = cell.row * ROW_H + ROW_H / 2;
      for (let i = 0; i < perCell; i++) {
        const p = this._acquireParticle();
        if (!p) break;
        const angle = Math.random() * Math.PI * 2;
        const speed = 70 + Math.random() * 160;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 24;
        p.life = 1;
        p.decay = 1.15 + Math.random() * 0.7;
        p.sprite.texture = i % 2 === 0 ? this.goldTexture : this.cyanTexture;
        p.sprite.position.set(cx, cy);
        p.sprite.scale.set(0.35 + Math.random() * 0.45);
        p.sprite.alpha = 0.95;
        p.sprite.visible = true;
        this.liveParticles.push(p);
      }
    });
  }

  _tick() {
    if (!this.ready || this.destroyed) return;
    const dt = Math.min(0.05, (this.app?.ticker?.deltaMS || 16.67) / 1000);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (this.isSpinning && !playerPreferenceManager.isReducedMotion()) {
      this.streaks.forEach((streak, idx) => {
        const pulse = 0.035 + 0.025 * Math.sin(now * 0.012 + idx);
        streak.alpha = pulse;
        streak.y = ((now * 0.18 + idx * 17) % 28) - 14;
      });
    }

    if (this.glowNodes.length > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(now * 0.006);
      this.glowNodes.forEach((node) => {
        node.alpha = pulse;
      });
    }

    for (let i = this.liveParticles.length - 1; i >= 0; i--) {
      const p = this.liveParticles[i];
      p.life -= p.decay * dt;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.vy += 180 * dt;
      p.sprite.alpha = Math.max(0, p.life);
      if (p.life <= 0) {
        this.liveParticles.splice(i, 1);
        this._releaseParticle(p);
      }
    }
  }

  destroy() {
    this.destroyed = true;
    this.ready = false;
    if (this._resizeObserver) {
      try { this._resizeObserver.disconnect(); } catch {}
      this._resizeObserver = null;
    }
    this.liveParticles.forEach((p) => this._releaseParticle(p));
    this.liveParticles = [];
    this._clearGlows();
    if (this.app) {
      try { this.app.ticker.remove(this._tick); } catch {}
      try {
        this.app.destroy(true, { children: true, texture: true, textureSource: true });
      } catch {}
      this.app = null;
    }
    this.circleTexture = null;
    this.goldTexture = null;
    this.cyanTexture = null;
    this.particlePool = [];
    this.streaks = [];
    if (this.host) {
      this.host.replaceChildren();
      this.host = null;
    }
  }
}

export default PixiSpinFxEngine;
