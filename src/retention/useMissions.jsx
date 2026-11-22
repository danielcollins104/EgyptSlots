import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.js';
import { api } from '../services/cashierApi.js';
import { MISSIONS_CONFIG } from './missions.js';

function emptyView(entertainmentOnly = true) {
  return {
    list: MISSIONS_CONFIG.missions.map((m) => ({
      ...m,
      reward: { gc: m.reward.gc, sc: entertainmentOnly ? 0 : m.reward.sc },
      progress: 0,
      complete: false,
      claimed: false,
    })),
    trioReady: false,
    trioClaimed: false,
    trioReward: { gc: MISSIONS_CONFIG.trioReward.gc, sc: entertainmentOnly ? 0 : MISSIONS_CONFIG.trioReward.sc },
    scRemainingToday: entertainmentOnly ? 0 : MISSIONS_CONFIG.scDailyCap,
    entertainmentOnly,
  };
}

/**
 * Server-authoritative Daily Missions hook.
 * Progress is tracked in SQLite on every server spin and claims are validated
 * and credited strictly via POST /api/missions/claim.
 */
export function useMissions({
  userId = null,
  entertainmentOnly = true,
  onAward = null,
  onAuthRequired = null,
} = {}) {
  const [view, setView] = useState(() => emptyView(entertainmentOnly));
  const [comebackDue, setComebackDue] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const onAwardRef = useRef(onAward);
  onAwardRef.current = onAward;
  const onAuthRequiredRef = useRef(onAuthRequired);
  onAuthRequiredRef.current = onAuthRequired;

  const refresh = useCallback(async () => {
    if (!userId || !api.hasSession()) {
      setView(emptyView(entertainmentOnly));
      setComebackDue(false);
      return;
    }
    try {
      const res = await api.missions();
      if (res?.view) setView(res.view);
      if (typeof res?.comebackDue === 'boolean') setComebackDue(res.comebackDue);
    } catch {
      // Keep last known server view on transient network error
    }
  }, [userId, entertainmentOnly]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  /** Applies an authoritative mission view pushed inside a POST /api/game/spin response. */
  const applyServerView = useCallback((nextView) => {
    if (!nextView || !Array.isArray(nextView.list)) return;
    setView((prev) => {
      const newlyCompleted = nextView.list.some((m, idx) => {
        const old = prev?.list?.[idx];
        return m.complete && !m.claimed && (!old || !old.complete);
      });
      if (newlyCompleted) {
        try { soundEngine.playFlowStreak?.(3); } catch {}
      }
      return nextView;
    });
  }, []);

  /** Kept for compatibility — spin progress is recorded server-side inside POST /api/game/spin. */
  const recordSpin = useCallback((serverMissionsView) => {
    if (serverMissionsView && Array.isArray(serverMissionsView.list)) {
      applyServerView(serverMissionsView);
    }
  }, [applyServerView]);

  const claim = useCallback(async (missionId) => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    try {
      const res = await api.claimMission({ missionId });
      if (res?.view) setView(res.view);
      try { soundEngine.playBonusTrigger?.(); } catch {}
      onAwardRef.current?.({ gc: res.reward?.gc || 0, sc: res.reward?.sc || 0, balance: res.balance });
      return res;
    } catch (e) {
      return { error: e?.code || 'claim_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const claimTrio = useCallback(async () => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    try {
      const res = await api.claimMission({ trio: true });
      if (res?.view) setView(res.view);
      try { soundEngine.playWinCelebration?.('super'); } catch {}
      onAwardRef.current?.({ gc: res.reward?.gc || 0, sc: res.reward?.sc || 0, balance: res.balance });
      return res;
    } catch (e) {
      return { error: e?.code || 'claim_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const dismissComeback = useCallback(() => setComebackDue(false), []);

  const config = useMemo(() => MISSIONS_CONFIG, []);

  return {
    view,
    recordSpin,
    applyServerView,
    refresh,
    claim,
    claimTrio,
    claiming,
    comebackDue,
    dismissComeback,
    config,
  };
}

export default useMissions;
