import React, { useEffect, useRef } from 'react';
import './CelestialSkyCycle.css';

/**
 * CelestialSkyCycle
 * -----------------
 * Real-time GPU-composited Egyptian Day & Night Sky Cycle:
 * Dawn -> Morning -> High Noon -> Afternoon -> Golden Sunset -> Dusk -> Starlit Moonlit Night -> Dawn.
 *
 * Zero React re-renders per frame: animates orbital positions, atmospheric sky tints,
 * twinkling stars, sunbeams, and moonlit glow directly via CSS custom properties on the
 * container node at a gentle ~30fps tick (pauses automatically when tab is hidden).
 */

const FULL_CYCLE_SECONDS = 96; // 96s per full 24h Egyptian day (noticeable & relaxing while playing)
const INITIAL_PHASE = 0.22; // Start at bright golden morning rising toward High Noon

// Static deterministic star coordinates across the upper sky dome
const STARS = [
  { x: 6, y: 8, s: 2.2, d: 0.0 },
  { x: 11, y: 18, s: 1.6, d: 1.1 },
  { x: 15, y: 6, s: 2.5, d: 0.4 },
  { x: 19, y: 14, s: 1.8, d: 2.0 },
  { x: 24, y: 9, s: 1.5, d: 0.8 },
  { x: 28, y: 21, s: 2.0, d: 1.6 },
  { x: 33, y: 7, s: 1.7, d: 2.4 },
  { x: 38, y: 15, s: 2.3, d: 0.2 },
  { x: 43, y: 5, s: 1.6, d: 1.9 },
  { x: 47, y: 12, s: 1.9, d: 0.7 },
  { x: 53, y: 6, s: 2.4, d: 1.3 },
  { x: 58, y: 14, s: 1.5, d: 2.7 },
  { x: 62, y: 8, s: 2.1, d: 0.5 },
  { x: 67, y: 19, s: 1.7, d: 1.8 },
  { x: 72, y: 7, s: 2.2, d: 0.9 },
  { x: 76, y: 15, s: 1.6, d: 2.2 },
  { x: 81, y: 10, s: 2.5, d: 0.3 },
  { x: 85, y: 20, s: 1.8, d: 1.5 },
  { x: 89, y: 7, s: 2.0, d: 2.6 },
  { x: 94, y: 14, s: 1.7, d: 1.0 },
  { x: 9, y: 27, s: 1.4, d: 1.7 },
  { x: 22, y: 29, s: 1.5, d: 0.6 },
  { x: 78, y: 26, s: 1.6, d: 2.1 },
  { x: 91, y: 25, s: 1.5, d: 0.8 },
];

// Keyframes across normalized phase t in [0, 1):
// 0.00 Midnight, 0.14 Dawn, 0.25 Morning, 0.38 High Noon, 0.52 Afternoon, 0.64 Golden Sunset, 0.76 Twilight, 0.88 Deep Night
const SKY_KEYFRAMES = [
  { t: 0.0, top: [8, 12, 34], mid: [18, 22, 58], horizon: [30, 32, 74], tintOp: 0.52, bgBright: 0.72, bgSat: 1.15, bgHue: -8, stars: 0.95 },
  { t: 0.14, top: [34, 28, 72], mid: [128, 62, 108], horizon: [255, 138, 76], tintOp: 0.44, bgBright: 0.86, bgSat: 1.32, bgHue: 4, stars: 0.28 },
  { t: 0.25, top: [34, 98, 184], mid: [96, 162, 228], horizon: [255, 206, 128], tintOp: 0.38, bgBright: 1.02, bgSat: 1.28, bgHue: 6, stars: 0.0 },
  { t: 0.38, top: [24, 118, 224], mid: [92, 184, 248], horizon: [255, 236, 176], tintOp: 0.40, bgBright: 1.12, bgSat: 1.24, bgHue: 4, stars: 0.0 },
  { t: 0.52, top: [46, 102, 188], mid: [152, 150, 204], horizon: [255, 186, 106], tintOp: 0.38, bgBright: 1.00, bgSat: 1.30, bgHue: 6, stars: 0.0 },
  { t: 0.64, top: [42, 24, 78], mid: [164, 58, 92], horizon: [255, 112, 48], tintOp: 0.48, bgBright: 0.88, bgSat: 1.40, bgHue: 8, stars: 0.22 },
  { t: 0.76, top: [14, 16, 48], mid: [44, 28, 86], horizon: [86, 46, 112], tintOp: 0.52, bgBright: 0.76, bgSat: 1.22, bgHue: -6, stars: 0.78 },
  { t: 0.88, top: [7, 11, 32], mid: [16, 20, 56], horizon: [28, 30, 72], tintOp: 0.54, bgBright: 0.70, bgSat: 1.14, bgHue: -10, stars: 1.0 },
  { t: 1.0, top: [8, 12, 34], mid: [18, 22, 58], horizon: [30, 32, 74], tintOp: 0.52, bgBright: 0.72, bgSat: 1.15, bgHue: -8, stars: 0.95 },
];

function lerp(a, b, f) {
  return a + (b - a) * f;
}

function lerpRgb(c1, c2, f) {
  return `rgb(${Math.round(lerp(c1[0], c2[0], f))}, ${Math.round(lerp(c1[1], c2[1], f))}, ${Math.round(
    lerp(c1[2], c2[2], f)
  )})`;
}

function sampleSky(phase) {
  const p = ((phase % 1) + 1) % 1;
  let k0 = SKY_KEYFRAMES[0];
  let k1 = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
    if (p >= SKY_KEYFRAMES[i].t && p <= SKY_KEYFRAMES[i + 1].t) {
      k0 = SKY_KEYFRAMES[i];
      k1 = SKY_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, k1.t - k0.t);
  const raw = (p - k0.t) / span;
  // Smoothstep for gentle, natural transitions
  const f = raw * raw * (3 - 2 * raw);

  return {
    top: lerpRgb(k0.top, k1.top, f),
    mid: lerpRgb(k0.mid, k1.mid, f),
    horizon: lerpRgb(k0.horizon, k1.horizon, f),
    tintOp: lerp(k0.tintOp, k1.tintOp, f),
    bgBright: lerp(k0.bgBright, k1.bgBright, f),
    bgSat: lerp(k0.bgSat, k1.bgSat, f),
    bgHue: lerp(k0.bgHue, k1.bgHue, f),
    stars: lerp(k0.stars, k1.stars, f),
  };
}

function computeBodyArc(progress) {
  // progress in [0, 1]: 0 = rising on left horizon, 0.5 = zenith overhead, 1 = setting on right horizon
  const clamped = Math.max(-0.15, Math.min(1.15, progress));
  const xPct = 7 + clamped * 86; // 7% -> 93% across viewport width
  // Parabolic sky arc peaking at 7% from top (above pyramid capstone) and dipping to 38% at horizon
  const arc = Math.sin(Math.max(0, Math.min(1, clamped)) * Math.PI);
  const yPct = 37 - arc * 30;
  // Smooth fade in/out near horizons
  let opacity = 0;
  if (progress >= -0.05 && progress <= 1.05) {
    const edgeIn = Math.min(1, Math.max(0, (progress + 0.05) / 0.14));
    const edgeOut = Math.min(1, Math.max(0, (1.05 - progress) / 0.14));
    opacity = Math.min(edgeIn, edgeOut);
  }
  return { xPct, yPct, arc, opacity };
}

export default function CelestialSkyCycle({ active = true }) {
  const rootRef = useRef(null);
  const phaseRef = useRef(INITIAL_PHASE);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const applyPhase = (phase) => {
      const p = ((phase % 1) + 1) % 1;
      const sky = sampleSky(p);

      // Sun is above horizon roughly from t = 0.10 (dawn) through 0.38 (noon) to 0.68 (sunset)
      const sunProgress = (p - 0.10) / 0.58;
      const sun = computeBodyArc(sunProgress);

      // Moon is above horizon roughly from t = 0.66 (dusk) across 0.00 (midnight) to 0.18 (pre-dawn)
      const moonPhaseShifted = p >= 0.66 ? p - 0.66 : p + (1 - 0.66);
      const moonProgress = moonPhaseShifted / 0.52;
      const moon = computeBodyArc(moonProgress);

      // Sun color shifts from fiery orange-gold near horizon to brilliant white-gold at High Noon
      const sunCoreR = 255;
      const sunCoreG = Math.round(lerp(186, 250, sun.arc));
      const sunCoreB = Math.round(lerp(88, 224, sun.arc));
      const sunHaloG = Math.round(lerp(122, 212, sun.arc));
      const sunHaloB = Math.round(lerp(36, 98, sun.arc));

      el.style.setProperty('--sky-top', sky.top);
      el.style.setProperty('--sky-mid', sky.mid);
      el.style.setProperty('--sky-horizon', sky.horizon);
      el.style.setProperty('--sky-tint-opacity', sky.tintOp.toFixed(3));
      el.style.setProperty('--sky-stars-opacity', sky.stars.toFixed(3));

      el.style.setProperty('--sun-x', `${sun.xPct.toFixed(2)}%`);
      el.style.setProperty('--sun-y', `${sun.yPct.toFixed(2)}%`);
      el.style.setProperty('--sun-opacity', sun.opacity.toFixed(3));
      el.style.setProperty('--sun-scale', (0.86 + sun.arc * 0.22).toFixed(3));
      el.style.setProperty('--sun-core', `rgb(${sunCoreR}, ${sunCoreG}, ${sunCoreB})`);
      el.style.setProperty('--sun-halo', `rgba(255, ${sunHaloG}, ${sunHaloB}, 0.68)`);
      el.style.setProperty('--sun-rays-opacity', (sun.opacity * (0.28 + sun.arc * 0.52)).toFixed(3));

      el.style.setProperty('--moon-x', `${moon.xPct.toFixed(2)}%`);
      el.style.setProperty('--moon-y', `${moon.yPct.toFixed(2)}%`);
      el.style.setProperty('--moon-opacity', moon.opacity.toFixed(3));
      el.style.setProperty('--moon-scale', (0.88 + moon.arc * 0.16).toFixed(3));

      // Also expose dynamic lighting vars on document root so the temple backdrop shifts harmoniously
      if (typeof document !== 'undefined' && document.documentElement) {
        const root = document.documentElement.style;
        root.setProperty('--celestial-bg-brightness', sky.bgBright.toFixed(3));
        root.setProperty('--celestial-bg-saturate', sky.bgSat.toFixed(3));
        root.setProperty('--celestial-bg-hue', `${sky.bgHue.toFixed(1)}deg`);
      }
    };

    applyPhase(phaseRef.current);
    if (!active || reducedMotion) return undefined;

    let rafId = 0;
    let lastTs = performance.now();
    let accumMs = 0;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) {
        lastTs = now;
        return;
      }
      const dtMs = Math.min(250, Math.max(0, now - lastTs));
      lastTs = now;
      accumMs += dtMs;
      // 30fps sky updates are completely smooth for slow orbital motion and gentle on battery/GPU
      if (accumMs < 33) return;
      phaseRef.current = (phaseRef.current + accumMs / 1000 / FULL_CYCLE_SECONDS) % 1;
      accumMs = 0;
      applyPhase(phaseRef.current);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [active]);

  return (
    <div ref={rootRef} className="celestial-sky-cycle" aria-hidden="true">
      {/* Dynamic Atmospheric Sky Wash (Dawn / Morning / High Noon / Sunset / Starlit Night) */}
      <div className="celestial-sky-atmosphere" />

      {/* Twinkling Night Starfield */}
      <div className="celestial-starfield">
        {STARS.map((st, idx) => (
          <span
            key={idx}
            className="celestial-star"
            style={{
              left: `${st.x}%`,
              top: `${st.y}%`,
              width: `${st.s}px`,
              height: `${st.s}px`,
              animationDelay: `${st.d}s`,
            }}
          />
        ))}
      </div>

      {/* Orbiting Sun of Ra */}
      <div className="celestial-body celestial-sun-wrap">
        <div className="celestial-sun-rays" />
        <div className="celestial-sun-halo" />
        <div className="celestial-sun-disk" />
      </div>

      {/* Orbiting Crescent Moon of Khonsu */}
      <div className="celestial-body celestial-moon-wrap">
        <div className="celestial-moon-halo" />
        <svg className="celestial-moon-svg" viewBox="0 0 64 64" fill="none">
          <defs>
            <radialGradient id="khonsuMoonGrad" cx="35%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#fffef5" />
              <stop offset="60%" stopColor="#fdecc8" />
              <stop offset="100%" stopColor="#c4b5fd" />
            </radialGradient>
          </defs>
          <path
            d="M41.5 10.5C30.4 12.1 22 21.6 22 33.1C22 45.7 32.2 56 44.8 56C47.7 56 50.5 55.4 53 54.4C48.8 57.9 43.4 60 37.5 60C24 60 13 49 13 35.5C13 22 24 11 37.5 11C38.9 11 40.2 11.1 41.5 10.5Z"
            fill="url(#khonsuMoonGrad)"
          />
        </svg>
      </div>
    </div>
  );
}
