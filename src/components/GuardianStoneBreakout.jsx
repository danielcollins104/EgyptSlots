import React, { memo, useEffect, useRef } from 'react';
import { Sparkles, Zap, Flame } from 'lucide-react';
import NeonKeyedImage from './NeonKeyedImage';
import GuardianMotionVideo from './GuardianMotionVideo';
import { GUARDIANS } from '../config/slotConfig';
import { smoothPerformance } from '../plugins/smoothPerformancePlugin';
import { playerPreferenceManager } from '../experience/PlayerPreferenceManager';

/**
 * 6 radial Voronoi-like polygonal stone-shell slabs that physically blow apart
 * from the statue silhouette at the exact instant of shatter, unveiling the
 * living animated deity underneath.
 */
const SHATTER_SLABS = [
  {
    id: 'crown',
    clip: 'polygon(14% 0%, 86% 0%, 74% 28%, 50% 22%, 26% 29%)',
    tx: '-12px',
    ty: '-78px',
    rot: '-19deg',
    scale: 1.08,
    delay: '0ms',
  },
  {
    id: 'shoulder-l',
    clip: 'polygon(0% 18%, 48% 22%, 44% 52%, 6% 48%)',
    tx: '-88px',
    ty: '-36px',
    rot: '-34deg',
    scale: 0.96,
    delay: '20ms',
  },
  {
    id: 'shoulder-r',
    clip: 'polygon(50% 22%, 100% 16%, 94% 50%, 54% 54%)',
    tx: '88px',
    ty: '-42px',
    rot: '31deg',
    scale: 0.96,
    delay: '15ms',
  },
  {
    id: 'torso',
    clip: 'polygon(22% 46%, 78% 46%, 82% 76%, 18% 76%)',
    tx: '6px',
    ty: '18px',
    rot: '14deg',
    scale: 1.18,
    delay: '0ms',
  },
  {
    id: 'leg-l',
    clip: 'polygon(0% 66%, 50% 72%, 46% 100%, 4% 100%)',
    tx: '-74px',
    ty: '62px',
    rot: '-26deg',
    scale: 0.9,
    delay: '35ms',
  },
  {
    id: 'leg-r',
    clip: 'polygon(50% 72%, 100% 66%, 96% 100%, 54% 100%)',
    tx: '76px',
    ty: '58px',
    rot: '28deg',
    scale: 0.9,
    delay: '30ms',
  },
];

// Pre-rendered radial glow & limestone dust sprites for zero-allocation 60fps Canvas rendering
let cachedBreakoutSprites = null;
function getBreakoutSprites() {
  if (cachedBreakoutSprites || typeof document === 'undefined') return cachedBreakoutSprites;

  const makeRadial = (size, stops) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 1, half, half, half);
    stops.forEach(([pos, col]) => g.addColorStop(pos, col));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
    return c;
  };

  cachedBreakoutSprites = {
    dustWarm: makeRadial(96, [
      [0, 'rgba(226, 212, 186, 0.52)'],
      [0.42, 'rgba(168, 155, 134, 0.28)'],
      [0.78, 'rgba(110, 102, 92, 0.08)'],
      [1, 'rgba(80, 74, 68, 0)'],
    ]),
    dustCool: makeRadial(96, [
      [0, 'rgba(203, 216, 230, 0.50)'],
      [0.42, 'rgba(138, 156, 174, 0.28)'],
      [0.78, 'rgba(92, 104, 118, 0.08)'],
      [1, 'rgba(64, 74, 88, 0)'],
    ]),
    flashCyan: makeRadial(160, [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.28, 'rgba(186, 250, 255, 0.92)'],
      [0.58, 'rgba(0, 240, 255, 0.42)'],
      [1, 'rgba(0, 140, 255, 0)'],
    ]),
    flashSolar: makeRadial(160, [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.28, 'rgba(254, 240, 138, 0.94)'],
      [0.58, 'rgba(249, 115, 22, 0.45)'],
      [1, 'rgba(220, 38, 38, 0)'],
    ]),
    sparkCyan: makeRadial(48, [
      [0, '#ffffff'],
      [0.32, '#67e8f9'],
      [0.72, 'rgba(0, 240, 255, 0.35)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]),
    sparkSolar: makeRadial(48, [
      [0, '#ffffff'],
      [0.32, '#fde047'],
      [0.72, 'rgba(249, 115, 22, 0.38)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]),
  };
  return cachedBreakoutSprites;
}

/**
 * Helper: renders the carved stone statue artwork for a given guardian
 * (uses bespoke stone statue image when available, with graceful fallback).
 */
export const GuardianStoneStatueImage = memo(function GuardianStoneStatueImage({
  guardian = 'anubis',
  className = 'guardian-body-img',
  alt = '',
}) {
  const isAnubis = guardian === 'anubis';
  const cfg = isAnubis ? GUARDIANS.left : GUARDIANS.right;
  const stoneSrc = cfg.stoneStatueImage || cfg.bodyImage;
  const useKeyed = Boolean(cfg.stoneStatueImage ? cfg.stoneStatueKeyed !== false : cfg.keyedBackground);
  const needsFallbackStoneFilter = !cfg.stoneStatueImage;

  const fullClass = `${className} guardian-stone-statue-art ${
    needsFallbackStoneFilter ? 'guardian-stone-filter-fallback' : 'guardian-stone-bespoke-art'
  }`;

  if (useKeyed) {
    return (
      <NeonKeyedImage
        src={stoneSrc}
        alt={alt || `${cfg.name} Stone Statue`}
        className={fullClass}
        threshold={24}
        feather={36}
      />
    );
  }

  return (
    <img
      src={stoneSrc}
      alt={alt || `${cfg.name} Stone Statue`}
      className={fullClass}
      draggable={false}
      decoding="async"
    />
  );
});

/**
 * GuardianStoneBreakoutShell
 * --------------------------
 * Overlays directly on top of a guardian's figure rig:
 *  - Stage 0 dormant: subtle ancient stone dust motes & dormant pedestal rune seal
 *  - Phase 'cracking': violent seismic shudder + glowing animated SVG fracture network
 *    spreading across the statue + piercing divine eye ignition before detonation
 *  - Phase 'shattering': 6 beveled polygonal stone slabs physically exploding radially
 *    outward off the silhouette + blinding core flash + 12 volumetric god-ray beams
 *    revealing the living animated deity underneath!
 */
export const GuardianStoneBreakoutShell = memo(function GuardianStoneBreakoutShell({
  guardian = 'anubis',
  phase = 'dormant', // 'dormant' | 'cracking' | 'shattering' | 'revealed'
  alt = '',
}) {
  const isAnubis = guardian === 'anubis';
  const primary = isAnubis ? '#00f0ff' : '#fbbf24';
  const secondary = isAnubis ? '#38bdf8' : '#f97316';
  const core = '#ffffff';
  const eyePositions = isAnubis
    ? [
        { cx: 92, cy: 56 },
        { cx: 112, cy: 56 },
      ]
    : [
        { cx: 94, cy: 76 },
        { cx: 118, cy: 76 },
      ];

  if (phase === 'dormant') {
    return (
      <div className={`guardian-stone-shell is-dormant is-${guardian}`} aria-hidden="true">
        {/* Ambient dormant desert dust specks drifting off the ancient stone */}
        <span className="stone-dust-mote mote-1" />
        <span className="stone-dust-mote mote-2" />
        <span className="stone-dust-mote mote-3" />
        <span className="stone-dust-mote mote-4" />
        {/* Faint carved stone stress lines (unlit until awakening) */}
        <svg className="stone-dormant-veins" viewBox="0 0 210 380" fill="none">
          <path
            d="M104 92 L92 126 L108 158 L95 196 L112 242"
            stroke="rgba(18, 16, 14, 0.55)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M92 126 L68 144 M108 158 L138 170 M95 196 L64 218"
            stroke="rgba(18, 16, 14, 0.45)"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`guardian-stone-shell is-breaking phase-${phase} is-${guardian}`}
      aria-hidden="true"
    >
      {/* Volumetric 12-beam God-Rays erupting from behind the freed deity */}
      {(phase === 'shattering' || phase === 'revealed') && (
        <div className={`stone-breakout-godrays is-${guardian}`} />
      )}

      {/* Blinding Core Energy Detonation Flash */}
      {(phase === 'cracking' || phase === 'shattering') && (
        <div className={`stone-breakout-core-flash phase-${phase} is-${guardian}`} />
      )}

      {/* Phase 1 ('cracking'): Intact trembling stone sculpture with blazing molten fissures tearing open */}
      {phase === 'cracking' && (
        <div className="stone-breakout-cracking-layer">
          <GuardianStoneStatueImage
            guardian={guardian}
            className={`guardian-body-img ${isAnubis ? 'neon-char-filter' : 'bastet-guardian-img'} stone-tremble-img`}
            alt={alt}
          />
          {/* Animated SVG Glowing Energy Cracks spreading across the stone body */}
          <svg
            className="stone-fracture-svg"
            viewBox="0 0 210 380"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Outer molten plasma/fire glow strokes */}
            <g className="fracture-glow-group" stroke={primary} strokeLinecap="round" strokeLinejoin="round">
              <path className="fracture-path fp-main" d="M105 148 L96 112 L109 82 L102 44" strokeWidth="5.5" />
              <path className="fracture-path fp-main" d="M105 148 L116 186 L94 228 L108 278 L98 336" strokeWidth="5.5" />
              <path className="fracture-path fp-branch-a" d="M105 148 L72 132 L42 150 L26 178" strokeWidth="4.4" />
              <path className="fracture-path fp-branch-b" d="M105 148 L140 130 L168 148 L184 176" strokeWidth="4.4" />
              <path className="fracture-path fp-branch-c" d="M96 112 L68 92 L50 102" strokeWidth="3.6" />
              <path className="fracture-path fp-branch-d" d="M109 82 L144 74 L162 94" strokeWidth="3.6" />
              <path className="fracture-path fp-branch-e" d="M94 228 L60 250 L44 294" strokeWidth="4.0" />
              <path className="fracture-path fp-branch-f" d="M108 278 L144 258 L166 302" strokeWidth="4.0" />
              <path className="fracture-path fp-branch-g" d="M116 186 L154 202 L172 232" strokeWidth="3.4" />
              <path className="fracture-path fp-branch-h" d="M98 186 L56 196 L38 224" strokeWidth="3.4" />
            </g>
            {/* Razor-hot white-hot core fissures */}
            <g className="fracture-core-group" stroke={core} strokeLinecap="round" strokeLinejoin="round">
              <path className="fracture-path fp-main" d="M105 148 L96 112 L109 82 L102 44" strokeWidth="2.1" />
              <path className="fracture-path fp-main" d="M105 148 L116 186 L94 228 L108 278 L98 336" strokeWidth="2.1" />
              <path className="fracture-path fp-branch-a" d="M105 148 L72 132 L42 150 L26 178" strokeWidth="1.7" />
              <path className="fracture-path fp-branch-b" d="M105 148 L140 130 L168 148 L184 176" strokeWidth="1.7" />
              <path className="fracture-path fp-branch-c" d="M96 112 L68 92 L50 102" strokeWidth="1.4" />
              <path className="fracture-path fp-branch-d" d="M109 82 L144 74 L162 94" strokeWidth="1.4" />
              <path className="fracture-path fp-branch-e" d="M94 228 L60 250 L44 294" strokeWidth="1.5" />
              <path className="fracture-path fp-branch-f" d="M108 278 L144 258 L166 302" strokeWidth="1.5" />
              <path className="fracture-path fp-branch-g" d="M116 186 L154 202 L172 232" strokeWidth="1.3" />
              <path className="fracture-path fp-branch-h" d="M98 186 L56 196 L38 224" strokeWidth="1.3" />
            </g>

            {/* Twin Divine Eyes igniting straight through the carved stone sockets */}
            {eyePositions.map((eye, idx) => (
              <g key={idx} className="stone-eye-ignite" transform={`translate(${eye.cx}, ${eye.cy})`}>
                <line x1="-22" y1="0" x2="22" y2="0" stroke={primary} strokeWidth="2.8" opacity="0.85" />
                <line x1="-14" y1="0" x2="14" y2="0" stroke={core} strokeWidth="1.4" />
                <circle r="7" fill={secondary} opacity="0.65" />
                <circle r="3.4" fill={core} />
              </g>
            ))}

            {/* Molten Heart / Chakra Core Ignition */}
            <g className="stone-heart-ignite" transform="translate(105, 148)">
              <circle r="22" fill={primary} opacity="0.34" />
              <circle r="11" fill={secondary} opacity="0.65" />
              <circle r="5" fill={core} />
            </g>
          </svg>
        </div>
      )}

      {/* Phase 2 ('shattering'): 6 beveled polygonal stone shell slabs blasting apart radially */}
      {phase === 'shattering' && (
        <div className="stone-breakout-slabs-layer">
          {SHATTER_SLABS.map((slab) => (
            <div
              key={slab.id}
              className="stone-shatter-slab"
              style={{
                clipPath: slab.clip,
                WebkitClipPath: slab.clip,
                '--slab-tx': slab.tx,
                '--slab-ty': slab.ty,
                '--slab-rot': slab.rot,
                '--slab-scale': slab.scale,
                animationDelay: slab.delay,
              }}
            >
              <GuardianStoneStatueImage
                guardian={guardian}
                className={`guardian-body-img ${isAnubis ? 'neon-char-filter' : 'bastet-guardian-img'}`}
                alt=""
              />
            </div>
          ))}
        </div>
      )}

      {/* Theatrical Awakening Banner Ribbon */}
      {(phase === 'shattering' || phase === 'revealed') && (
        <div className={`stone-breakout-banner is-${guardian}`}>
          <div className="stone-breakout-banner-kicker">
            {isAnubis ? <Zap size={12} /> : <Flame size={12} />}
            <span>FREED FROM ANCIENT STONE</span>
            <Sparkles size={12} />
          </div>
          <strong className="stone-breakout-banner-title">
            {isAnubis ? 'LORD ANUBIS AWAKENS!' : 'QUEEN BASTET AWAKENS!'}
          </strong>
        </div>
      )}
    </div>
  );
});

/**
 * GuardianStoneBreakoutCanvas
 * ---------------------------
 * High-DPI 60fps Canvas 2D Physics Engine for the Theatrical Stone Shatter Explosion!
 * Mounts ONLY while an awakening breakout is actively playing (0 MB VRAM & 0% CPU idle).
 * Renders:
 *  - Pre-shatter cracking stone chips & glowing plasma/solar spark vents (0..760ms)
 *  - Cataclysmic 3D-tumbling faceted carved granite boulders & rock shards with bevel
 *    lighting and glowing molten fractured rims + floor bounce physics (760ms..2600ms)
 *  - Billowing volumetric limestone dust clouds backlit by the deity's aura
 *  - Triple concentric energy shockwaves + radial god-ray burst flash
 */
export const GuardianStoneBreakoutCanvas = memo(function GuardianStoneBreakoutCanvas({
  breakoutEvents = [], // Array of { id, guardian: 'anubis'|'bastet', startedAt, mode: 'pedestal'|'theater' }
}) {
  const canvasRef = useRef(null);
  const particlesRef = useRef([]);
  const wavesRef = useRef([]);
  const flashesRef = useRef([]);
  const emittersRef = useRef([]);
  const triggeredIdsRef = useRef(new Set());
  const rafRef = useRef(null);

  const isActive = breakoutEvents.length > 0;

  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion =
      playerPreferenceManager.isReducedMotion?.() ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    const tier = smoothPerformance.getTier?.() || 'high';
    const isLite = tier === 'lite';
    const dpr = Math.min(window.devicePixelRatio || 1, isLite ? 1.0 : 1.5);
    const sprites = getBreakoutSprites();

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const resolveOrigin = (evt) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (evt.mode === 'theater') {
        return {
          cx: w * 0.5,
          cy: h * 0.48,
          spreadX: Math.min(130, w * 0.22),
          spreadY: Math.min(190, h * 0.24),
          floorY: Math.min(h - 24, h * 0.78),
        };
      }
      const selector =
        evt.guardian === 'anubis'
          ? '.anubis-guardian-column.left-col .anubis-guardian-figure'
          : '.anubis-guardian-column.right-col .anubis-guardian-figure';
      const el = document.querySelector(selector);
      const rect = el?.getBoundingClientRect();
      if (rect && rect.width > 20 && rect.height > 20) {
        return {
          cx: rect.left + rect.width * 0.5,
          cy: rect.top + rect.height * 0.48,
          spreadX: rect.width * 0.46,
          spreadY: rect.height * 0.42,
          floorY: Math.min(h - 14, rect.bottom + 26),
        };
      }
      // Fallback for compact portrait companion pill
      const pillSel = evt.guardian === 'anubis' ? '.mpg-anubis' : '.mpg-bastet';
      const pillRect = document.querySelector(pillSel)?.getBoundingClientRect();
      if (pillRect && pillRect.width > 10) {
        return {
          cx: pillRect.left + pillRect.width * 0.5,
          cy: pillRect.top + pillRect.height * 0.5,
          spreadX: 48,
          spreadY: 48,
          floorY: h * 0.75,
        };
      }
      return {
        cx: evt.guardian === 'anubis' ? w * 0.12 : w * 0.88,
        cy: h * 0.48,
        spreadX: 85,
        spreadY: 145,
        floorY: h * 0.82,
      };
    };

    const makeRockPolygon = (radius) => {
      const verts = 5 + Math.floor(Math.random() * 3);
      const pts = [];
      for (let i = 0; i < verts; i++) {
        const angle = (i / verts) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
        const r = radius * (0.62 + Math.random() * 0.52);
        pts.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
      }
      return pts;
    };

    const spawnExplosion = (em) => {
      const isAnubis = em.guardian === 'anubis';
      const origin = resolveOrigin(em);
      const shardCount = reducedMotion ? 12 : isLite ? 26 : 48;
      const sparkCount = reducedMotion ? 16 : isLite ? 42 : 84;
      const dustCount = reducedMotion ? 6 : isLite ? 10 : 18;

      const glowColor = isAnubis ? '#00f0ff' : '#fbbf24';
      const hotColor = isAnubis ? '#e0ffff' : '#fef08a';
      const accentColor = isAnubis ? '#38bdf8' : '#f97316';

      // 1. Blinding Core Detonation Flash + 12-Ray Starburst
      flashesRef.current.push({
        x: origin.cx,
        y: origin.cy,
        radius: Math.max(origin.spreadX, origin.spreadY) * 1.45,
        age: 0,
        life: 0.52,
        isAnubis,
      });

      // 2. Triple Concentric Shockwave Rings
      [0, 0.06, 0.13].forEach((delay, idx) => {
        wavesRef.current.push({
          x: origin.cx,
          y: origin.cy,
          r: 18 + idx * 8,
          maxR: Math.max(origin.spreadX, origin.spreadY) * (idx === 0 ? 1.85 : idx === 1 ? 2.45 : 2.95),
          color: idx === 0 ? '#ffffff' : idx === 1 ? glowColor : accentColor,
          lineWidth: idx === 0 ? 6 : idx === 1 ? 4 : 2.5,
          age: -delay,
          life: 0.56 + idx * 0.14,
        });
      });

      // 3. 3D-Tumbling Carved Faceted Stone Chunks & Boulders
      for (let i = 0; i < shardCount; i++) {
        const rx = (Math.random() - 0.5) * 2;
        const ry = (Math.random() - 0.5) * 2;
        const sx = origin.cx + rx * origin.spreadX * 0.82;
        const sy = origin.cy + ry * origin.spreadY * 0.88;
        const angle = Math.atan2(sy - origin.cy, sx - origin.cx) + (Math.random() - 0.5) * 0.55;
        const speed = (isLite ? 4.2 : 5.2) + Math.random() * 9.5;
        const isLargeBoulder = i < shardCount * 0.34;
        const size = isLargeBoulder ? 11 + Math.random() * 14 : 4.5 + Math.random() * 7.5;

        // Weathered Egyptian sandstone & dark temple basalt palette
        const stoneShade = 84 + Math.floor(Math.random() * 68);
        const warmTint = isAnubis ? -4 : 10;
        const baseColor = `rgb(${stoneShade + warmTint}, ${stoneShade + Math.floor(warmTint * 0.5)}, ${stoneShade - 6})`;
        const hiColor = `rgb(${Math.min(235, stoneShade + 56 + warmTint)}, ${Math.min(230, stoneShade + 48)}, ${Math.min(218, stoneShade + 34)})`;
        const shadowColor = `rgb(${Math.max(24, stoneShade - 44)}, ${Math.max(22, stoneShade - 46)}, ${Math.max(24, stoneShade - 42)})`;

        particlesRef.current.push({
          kind: 'rock',
          x: sx,
          y: sy,
          vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 2.5,
          vy: Math.sin(angle) * speed - (2.8 + Math.random() * 5.2),
          gravity: 0.36 + Math.random() * 0.14,
          drag: 0.986,
          poly: makeRockPolygon(size),
          size,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.28,
          tumble: Math.random() * Math.PI * 2,
          vTumble: 0.12 + Math.random() * 0.24,
          baseColor,
          hiColor,
          shadowColor,
          moltenColor: glowColor,
          moltenHot: hotColor,
          floorY: origin.floorY + (Math.random() - 0.5) * 22,
          bounces: 0,
          age: 0,
          life: 1.35 + Math.random() * 0.75,
        });
      }

      // 4. Incandescent Plasma / Solar Sparks & Kinetic Energy Ribbons
      for (let i = 0; i < sparkCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 3.2 + Math.random() * 12.5;
        particlesRef.current.push({
          kind: 'spark',
          x: origin.cx + (Math.random() - 0.5) * origin.spreadX * 0.7,
          y: origin.cy + (Math.random() - 0.5) * origin.spreadY * 0.8,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.6,
          gravity: -0.06 + Math.random() * 0.14,
          drag: 0.955,
          size: 2.2 + Math.random() * 4.2,
          isAnubis,
          color: Math.random() > 0.35 ? glowColor : hotColor,
          age: 0,
          life: 0.75 + Math.random() * 0.95,
        });
      }

      // 5. Volumetric Limestone Dust Clouds (Pre-baked radial sprites)
      for (let i = 0; i < dustCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.1 + Math.random() * 3.4;
        particlesRef.current.push({
          kind: 'dust',
          x: origin.cx + (Math.random() - 0.5) * origin.spreadX * 0.85,
          y: origin.cy + (Math.random() - 0.5) * origin.spreadY * 0.85,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.9,
          drag: 0.96,
          radius: 36 + Math.random() * 52,
          grow: 24 + Math.random() * 36,
          isAnubis,
          age: 0,
          life: 1.15 + Math.random() * 0.75,
        });
      }
    };

    // Register any new breakout events
    const nowPerf = performance.now();
    breakoutEvents.forEach((evt) => {
      if (triggeredIdsRef.current.has(evt.id)) return;
      triggeredIdsRef.current.add(evt.id);
      emittersRef.current.push({
        id: evt.id,
        guardian: evt.guardian,
        mode: evt.mode || 'pedestal',
        startedAt: nowPerf,
        shatterAt: nowPerf + 760,
        shattered: false,
        lastCrackChipAt: nowPerf,
      });
    });

    let lastFrame = performance.now();

    const render = (now) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastFrame) / 1000));
      const dt60 = dt * 60;
      lastFrame = now;

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      // Process active emitters (Phase 1 cracking flakes -> Phase 2 explosion)
      const emList = emittersRef.current;
      let emWrite = 0;
      for (let i = 0; i < emList.length; i++) {
        const em = emList[i];
        if (!em.shattered) {
          if (now >= em.shatterAt) {
            em.shattered = true;
            spawnExplosion(em);
            continue;
          }
          // Pre-shatter cracking grit & venting sparks
          if (!reducedMotion && now - em.lastCrackChipAt >= (isLite ? 85 : 46)) {
            em.lastCrackChipAt = now;
            const origin = resolveOrigin(em);
            const progress = Math.max(0, Math.min(1, (now - em.startedAt) / 760));
            const isAnubis = em.guardian === 'anubis';
            const glowColor = isAnubis ? '#00f0ff' : '#fbbf24';

            // 1-2 flaking sandstone grit chips tumbling down
            const chipCount = progress > 0.55 ? 2 : 1;
            for (let c = 0; c < chipCount; c++) {
              const sz = 2.6 + Math.random() * 4.2;
              particlesRef.current.push({
                kind: 'rock',
                x: origin.cx + (Math.random() - 0.5) * origin.spreadX * 0.9,
                y: origin.cy + (Math.random() - 0.5) * origin.spreadY * 0.9,
                vx: (Math.random() - 0.5) * (2.2 + progress * 3.5),
                vy: -0.6 - Math.random() * 2.2,
                gravity: 0.28,
                drag: 0.99,
                poly: makeRockPolygon(sz),
                size: sz,
                rot: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 0.22,
                tumble: Math.random() * Math.PI,
                vTumble: 0.14,
                baseColor: '#8d8578',
                hiColor: '#c9c1b2',
                shadowColor: '#4c4740',
                moltenColor: glowColor,
                moltenHot: '#ffffff',
                floorY: origin.floorY,
                bounces: 1,
                age: 0,
                life: 0.72,
              });
            }

            // Venting fissure spark jets
            for (let s = 0; s < (progress > 0.5 ? 3 : 2); s++) {
              const a = Math.random() * Math.PI * 2;
              const spd = 2.0 + Math.random() * (4.5 + progress * 5.0);
              particlesRef.current.push({
                kind: 'spark',
                x: origin.cx + (Math.random() - 0.5) * origin.spreadX * 0.55,
                y: origin.cy + (Math.random() - 0.5) * origin.spreadY * 0.65,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd - 1.4,
                gravity: -0.04,
                drag: 0.94,
                size: 1.8 + Math.random() * 2.6,
                isAnubis,
                color: glowColor,
                age: 0,
                life: 0.44 + Math.random() * 0.28,
              });
            }
          }
          emList[emWrite++] = em;
        }
      }
      emList.length = emWrite;

      // Render Limestone Dust Clouds (underneath rock shards)
      const list = particlesRef.current;
      let writeIdx = 0;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.life) continue;
        list[writeIdx++] = p;

        if (p.kind === 'dust') {
          p.vx *= Math.pow(p.drag, dt60);
          p.vy = p.vy * Math.pow(p.drag, dt60) - 0.025 * dt60;
          p.x += p.vx * dt60;
          p.y += p.vy * dt60;
          const t = p.age / p.life;
          const alpha = t < 0.16 ? (t / 0.16) * 0.72 : (1 - (t - 0.16) / 0.84) * 0.72;
          const rad = p.radius + p.grow * t;
          const sprite = p.isAnubis ? sprites?.dustCool : sprites?.dustWarm;
          if (sprite && alpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, alpha);
            ctx.drawImage(sprite, p.x - rad, p.y - rad, rad * 2, rad * 2);
            ctx.restore();
          }
        }
      }
      list.length = writeIdx;

      // Render Concentric Energy Shockwaves
      const wList = wavesRef.current;
      let wWrite = 0;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < wList.length; i++) {
        const wv = wList[i];
        wv.age += dt;
        if (wv.age < 0) {
          wList[wWrite++] = wv;
          continue;
        }
        if (wv.age >= wv.life) continue;
        wList[wWrite++] = wv;
        const t = wv.age / wv.life;
        const eased = 1 - Math.pow(1 - t, 3);
        const rad = wv.r + (wv.maxR - wv.r) * eased;
        const alpha = Math.max(0, 1 - t);
        ctx.globalAlpha = alpha * 0.88;
        ctx.strokeStyle = wv.color;
        ctx.lineWidth = Math.max(1, wv.lineWidth * (1 - t * 0.65));
        ctx.beginPath();
        ctx.arc(wv.x, wv.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      wList.length = wWrite;
      ctx.restore();

      // Render Core Detonation Flashes + Unclipped Full-Viewport Volumetric God-Ray Shafts
      const fList = flashesRef.current;
      let fWrite = 0;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < fList.length; i++) {
        const fl = fList[i];
        fl.age += dt;
        if (fl.age >= fl.life) continue;
        fList[fWrite++] = fl;
        const t = fl.age / fl.life;
        const alpha = t < 0.18 ? t / 0.18 : Math.pow(1 - (t - 0.18) / 0.82, 1.8);
        const rad = fl.radius * (0.45 + 0.85 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5));
        const sp = fl.isAnubis ? sprites?.flashCyan : sprites?.flashSolar;
        if (sp && alpha > 0.01) {
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.drawImage(sp, fl.x - rad, fl.y - rad, rad * 2, rad * 2);

          // 12 Unclipped Volumetric Light Shafts rotating outward from the shattered stone
          const rayCount = 12;
          const rayLen = rad * 1.55;
          const baseRot = t * 0.85 * (fl.isAnubis ? 1 : -1);
          ctx.save();
          ctx.translate(fl.x, fl.y);
          ctx.rotate(baseRot);
          ctx.fillStyle = fl.isAnubis ? 'rgba(103, 232, 249, 0.32)' : 'rgba(253, 224, 71, 0.34)';
          ctx.globalAlpha = Math.max(0, alpha * 0.65);
          for (let rIdx = 0; rIdx < rayCount; rIdx++) {
            const a = (rIdx / rayCount) * Math.PI * 2;
            const spread = 0.065;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - spread) * rayLen, Math.sin(a - spread) * rayLen);
            ctx.lineTo(Math.cos(a + spread) * rayLen, Math.sin(a + spread) * rayLen);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }
      fList.length = fWrite;
      ctx.restore();

      // Render 3D-Tumbling Faceted Carved Stone Chunks
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.kind !== 'rock') continue;

        p.vx *= Math.pow(p.drag, dt60);
        p.vy = p.vy * Math.pow(p.drag, dt60) + p.gravity * dt60;
        p.x += p.vx * dt60;
        p.y += p.vy * dt60;
        p.rot += p.vRot * dt60;
        p.tumble += p.vTumble * dt60;

        // Pedestal / floor bounce with physical damping
        if (p.y > p.floorY && p.vy > 0 && p.bounces < 2) {
          p.y = p.floorY;
          p.vy *= -0.42;
          p.vx *= 0.76;
          p.vRot *= 0.8;
          p.bounces += 1;
        }

        const t = p.age / p.life;
        const alpha = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
        const tumbleScale = 0.34 + 0.66 * Math.abs(Math.cos(p.tumble));
        const moltenFade = Math.max(0, 1 - p.age / 0.85);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, tumbleScale);

        const pts = p.poly;
        // Main faceted granite body
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.closePath();
        ctx.fillStyle = p.baseColor;
        ctx.fill();

        // Shadowed bottom-right facet for 3D sculptural depth
        if (pts.length >= 4) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(pts[2].x, pts[2].y);
          ctx.lineTo(pts[3].x, pts[3].y);
          ctx.closePath();
          ctx.fillStyle = p.shadowColor;
          ctx.fill();

          // Lit upper-left chiseled bevel facet
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[1].x, pts[1].y);
          ctx.closePath();
          ctx.fillStyle = p.hiColor;
          ctx.fill();
        }

        // Crisp rock outline + glowing molten inner fracture edge cooling down
        ctx.strokeStyle = 'rgba(15, 14, 18, 0.78)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        if (moltenFade > 0.05 && pts.length >= 3) {
          ctx.strokeStyle = p.moltenColor;
          ctx.globalAlpha = alpha * moltenFade * 0.95;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[1].x, pts[1].y);
          ctx.lineTo(pts[2].x, pts[2].y);
          ctx.stroke();

          ctx.strokeStyle = p.moltenHot;
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }

        ctx.restore();
      }

      // Render Incandescent Energy Sparks & Velocity Trails (additive screen blend)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.kind !== 'spark') continue;
        const prevX = p.x;
        const prevY = p.y;
        p.vx *= Math.pow(p.drag, dt60);
        p.vy = p.vy * Math.pow(p.drag, dt60) + p.gravity * dt60;
        p.x += p.vx * dt60;
        p.y += p.vy * dt60;

        const t = p.age / p.life;
        const alpha = Math.max(0, 1 - t);
        if (alpha <= 0.01) continue;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * (1 - t * 0.5));
        ctx.beginPath();
        ctx.moveTo(prevX - p.vx * 1.4, prevY - p.vy * 1.4);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        const sp = p.isAnubis ? sprites?.sparkCyan : sprites?.sparkSolar;
        if (sp) {
          const glowSz = p.size * 5.2;
          ctx.drawImage(sp, p.x - glowSz * 0.5, p.y - glowSz * 0.5, glowSz, glowSz);
        }
      }
      ctx.restore();

      const hasWork =
        emittersRef.current.length > 0 ||
        particlesRef.current.length > 0 ||
        wavesRef.current.length > 0 ||
        flashesRef.current.length > 0;

      if (hasWork) {
        rafRef.current = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, w, h);
        rafRef.current = null;
      }
    };

    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(render);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isActive, breakoutEvents]);

  if (!isActive) return null;

  return (
    <canvas
      ref={canvasRef}
      className="guardian-stone-breakout-canvas"
      aria-hidden="true"
    />
  );
});

/**
 * GuardianStoneBreakoutTheater
 * ----------------------------
 * Full-screen theatrical spotlight used on compact mobile portrait screens (where
 * the side pedestals are hidden) so mobile players witness the complete cracking
 * stone statue -> shattering explosion -> living animated guardian reveal!
 */
export const GuardianStoneBreakoutTheater = memo(function GuardianStoneBreakoutTheater({
  event = null, // { id, guardian: 'anubis'|'bastet', phase: 'cracking'|'shattering'|'revealed', stage }
  onDismiss,
}) {
  if (!event) return null;

  const isAnubis = event.guardian === 'anubis';
  const cfg = isAnubis ? GUARDIANS.left : GUARDIANS.right;
  const showLive = event.phase === 'shattering' || event.phase === 'revealed';

  return (
    <div
      className={`stone-theater-overlay is-${event.guardian} phase-${event.phase}`}
      role="dialog"
      aria-label={`${isAnubis ? 'Lord Anubis' : 'Queen Bastet'} Breaking Free from Stone`}
      onClick={onDismiss}
    >
      <div className="stone-theater-stage" onClick={onDismiss}>
        <div className="stone-theater-kicker">
          {isAnubis ? <Zap size={14} /> : <Flame size={14} />}
          <span>ANCIENT STONE SEAL SHATTERED</span>
          <Sparkles size={14} />
        </div>

        <div className="stone-theater-figure-wrap">
          {showLive && (
            <div className={`stone-theater-live-wrap phase-${event.phase}`}>
              <div className={`guardian-living-aura ${isAnubis ? 'anubis-living-aura' : 'bastet-living-aura'}`} />
              <GuardianMotionVideo
                guardian={event.guardian}
                webmSrc={
                  isAnubis
                    ? '/assets/videos/anubis_martial_flow.webm'
                    : '/assets/videos/bastet_dance_flow.webm'
                }
                mp4Src={
                  isAnubis
                    ? '/assets/videos/anubis_martial_flow.mp4'
                    : '/assets/videos/bastet_dance_flow.mp4'
                }
                stage={Math.max(1, event.stage || 1)}
                alt={cfg.name}
                className="stone-theater-media"
                fallback={
                  cfg.keyedBackground ? (
                    <NeonKeyedImage
                      src={cfg.bodyImage}
                      alt={cfg.name}
                      className="stone-theater-media"
                      threshold={26}
                      feather={44}
                    />
                  ) : (
                    <img
                      src={cfg.bodyImage}
                      alt={cfg.name}
                      className="stone-theater-media"
                      draggable={false}
                    />
                  )
                }
              />
            </div>
          )}

          <GuardianStoneBreakoutShell
            guardian={event.guardian}
            phase={event.phase}
            alt={cfg.name}
          />
        </div>

        <div className="stone-theater-title">
          {event.phase === 'cracking'
            ? isAnubis
              ? 'STONE AWAKENING...'
              : 'STONE AWAKENING...'
            : isAnubis
            ? '⚡ LORD ANUBIS BREAKS FREE!'
            : '🌸 QUEEN BASTET BREAKS FREE!'}
        </div>
        <div className="stone-theater-hint">Tap anywhere to continue</div>
      </div>
    </div>
  );
});

export default GuardianStoneBreakoutShell;
