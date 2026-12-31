import React, { memo, useEffect, useRef } from 'react';
import { PixiSpinFxEngine } from './pixiSpinFx.js';

/**
 * Transparent PixiJS 8 overlay sitting above the reel canvas.
 * Pointer events stay on the existing tap-to-spin viewport.
 */
const PixiSpinFxOverlay = memo(function PixiSpinFxOverlay({
  isSpinning = false,
  winningCells = null,
}) {
  const hostRef = useRef(null);
  const engineRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const engine = new PixiSpinFxEngine();
    engineRef.current = engine;
    let cancelled = false;

    engine.mount(host).catch(() => {
      // WebGL / Pixi init failure degrades silently; canvas reels remain authoritative.
    });

    return () => {
      cancelled = true;
      engine.destroy();
      if (engineRef.current === engine) engineRef.current = null;
      void cancelled;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setSpinning?.(isSpinning);
  }, [isSpinning]);

  useEffect(() => {
    engineRef.current?.setWinningCells?.(winningCells || new Set());
  }, [winningCells]);

  return (
    <div
      ref={hostRef}
      className="pixi-spin-fx-overlay"
      aria-hidden="true"
    />
  );
});

export default PixiSpinFxOverlay;
