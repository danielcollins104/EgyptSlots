import { useCallback, useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.js';
import {
  loadSolarCupState,
  saveSolarCupState,
  recordSolarCupSpin,
  claimWeeklyCupReward,
  buildSolarCupView,
} from './solarCup.js';

export function useSolarCup({
  userId = 'guest',
  playerName = 'You (Pharaoh)',
  onShardsAwarded = null,
} = {}) {
  const resolvedId = userId || 'guest';
  const [state, setState] = useState(() => loadSolarCupState(resolvedId));

  useEffect(() => {
    setState(loadSolarCupState(resolvedId));
  }, [resolvedId]);

  const onSpinEvaluated = useCallback(
    (spinMeta) => {
      setState((prev) => {
        const res = recordSolarCupSpin(prev, spinMeta);
        saveSolarCupState(resolvedId, res.state);
        if (res.promotedDivision) {
          try {
            soundEngine.playFlowStreak?.(4);
          } catch {}
        }
        return res.state;
      });
    },
    [resolvedId]
  );

  const claimWeeklyReward = useCallback(() => {
    let result = { ok: false, rewardShards: 0 };
    setState((prev) => {
      const res = claimWeeklyCupReward(prev);
      result = res;
      if (!res.ok) return prev;
      saveSolarCupState(resolvedId, res.state);
      try {
        soundEngine.playWinCelebration?.('super');
      } catch {}
      if (res.rewardShards > 0) {
        setTimeout(() => onShardsAwarded?.(res.rewardShards, 'Solar Cup Weekly Reward'), 0);
      }
      return res.state;
    });
    return result;
  }, [resolvedId, onShardsAwarded]);

  const view = useMemo(
    () => buildSolarCupView(state, { playerName }),
    [state, playerName]
  );

  return {
    view,
    onSpinEvaluated,
    claimWeeklyReward,
  };
}

export default useSolarCup;
