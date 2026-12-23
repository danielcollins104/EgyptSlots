import { useEffect, useRef } from 'react';

/**
 * Event-driven Gamepad API hook for handhelds (Steam Deck, ROG Ally), Smart TVs
 * (Android TV / Fire TV), Chromebooks, iPads, and desktop controllers (Xbox/PS/Switch).
 *
 * Zero CPU overhead when no controller is connected: rAF polling only runs while at least
 * one standard gamepad is attached and the tab is visible.
 */
export function useGamepadControls({
  onSpin,
  onCancel,
  onToggleAuto,
  onToggleTurbo,
  onBetChange,
  onLinesChange,
  enabled = true,
}) {
  const callbacksRef = useRef({
    onSpin,
    onCancel,
    onToggleAuto,
    onToggleTurbo,
    onBetChange,
    onLinesChange,
    enabled,
  });

  useEffect(() => {
    callbacksRef.current = {
      onSpin,
      onCancel,
      onToggleAuto,
      onToggleTurbo,
      onBetChange,
      onLinesChange,
      enabled,
    };
  }, [onSpin, onCancel, onToggleAuto, onToggleTurbo, onBetChange, onLinesChange, enabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.getGamepads) {
      return;
    }

    let rafId = 0;
    let activeCount = 0;
    const prevPressed = new Map();

    const isPressed = (btn) => Boolean(btn && (typeof btn === 'object' ? btn.pressed || btn.value > 0.5 : btn > 0.5));

    const poll = () => {
      rafId = 0;
      if (document.hidden || activeCount <= 0) return;

      const cb = callbacksRef.current;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let foundAny = false;

      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || !pad.connected) continue;
        foundAny = true;

        let prev = prevPressed.get(pad.index);
        if (!prev) {
          prev = new Array(20).fill(false);
          prevPressed.set(pad.index, prev);
        }

        const btns = pad.buttons || [];
        const justPressed = (idx) => {
          const now = isPressed(btns[idx]);
          const was = prev[idx];
          prev[idx] = now;
          return now && !was;
        };

        // Always update edge state so buttons never fire stale presses when re-enabled
        const aHit = justPressed(0);       // A / Cross: Spin / Slam-Stop
        const bHit = justPressed(1);       // B / Circle: Cancel / Stop Autoplay
        const xHit = justPressed(2);       // X / Square: Autoplay Toggle
        const yHit = justPressed(3);       // Y / Triangle: Turbo Toggle
        const lbHit = justPressed(4);      // LB / L1: Bet Down
        const rbHit = justPressed(5);      // RB / R1: Bet Up
        const dUpHit = justPressed(12);    // D-Pad Up: Bet Up
        const dDownHit = justPressed(13);  // D-Pad Down: Bet Down
        const dLeftHit = justPressed(14);  // D-Pad Left: Lines Down
        const dRightHit = justPressed(15); // D-Pad Right: Lines Up

        if (!cb.enabled) continue;

        if (aHit) cb.onSpin?.();
        else if (bHit) cb.onCancel?.();
        else if (xHit) cb.onToggleAuto?.();
        else if (yHit) cb.onToggleTurbo?.();
        else if (rbHit || dUpHit) cb.onBetChange?.(1);
        else if (lbHit || dDownHit) cb.onBetChange?.(-1);
        else if (dRightHit) cb.onLinesChange?.(1);
        else if (dLeftHit) cb.onLinesChange?.(-1);
      }

      if (foundAny) {
        rafId = window.requestAnimationFrame(poll);
      } else {
        activeCount = 0;
      }
    };

    const startPolling = () => {
      if (!rafId && activeCount > 0 && !document.hidden) {
        rafId = window.requestAnimationFrame(poll);
      }
    };

    const stopPolling = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const syncConnectedCount = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let count = 0;
      for (let i = 0; i < pads.length; i++) {
        if (pads[i] && pads[i].connected) count++;
      }
      activeCount = count;
      if (count > 0) startPolling();
      else stopPolling();
    };

    const onConnected = () => syncConnectedCount();
    const onDisconnected = (e) => {
      if (e?.gamepad) prevPressed.delete(e.gamepad.index);
      syncConnectedCount();
    };
    const onVisibility = () => {
      if (document.hidden) stopPolling();
      else startPolling();
    };

    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    document.addEventListener('visibilitychange', onVisibility);
    syncConnectedCount();

    return () => {
      stopPolling();
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
