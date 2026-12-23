import { useCallback, useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.js';
import {
  loadStreakCalendarState,
  saveStreakCalendarState,
  claimStreakDay,
  buildStreakCalendarView,
} from './streakCalendar.js';

export function useStreakCalendar({
  userId = 'guest',
  onShardsAwarded = null,
} = {}) {
  const resolvedId = userId || 'guest';
  const [state, setState] = useState(() => loadStreakCalendarState(resolvedId).state);

  useEffect(() => {
    setState(loadStreakCalendarState(resolvedId).state);
  }, [resolvedId]);

  const claimToday = useCallback(() => {
    let result = { ok: false };
    setState((prev) => {
      const res = claimStreakDay(prev);
      result = res;
      if (!res.ok) return prev;
      saveStreakCalendarState(resolvedId, res.state);
      try {
        if (res.completedCycle) soundEngine.playWinCelebration?.('super');
        else soundEngine.playBonusTrigger?.();
      } catch {}
      if (res.reward?.shards > 0) {
        setTimeout(
          () => onShardsAwarded?.(res.reward.shards, `Day ${res.dayClaimed} Solar Streak`),
          0
        );
      }
      return res.state;
    });
    return result;
  }, [resolvedId, onShardsAwarded]);

  const view = useMemo(() => buildStreakCalendarView(state), [state]);

  return {
    view,
    claimToday,
  };
}

export default useStreakCalendar;
