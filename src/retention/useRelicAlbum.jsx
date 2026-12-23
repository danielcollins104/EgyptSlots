import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.js';
import {
  RELIC_ALBUM_CONFIG,
  GUARDIAN_AURA_THEMES,
  buildAlbumView,
  loadRelicAlbumState,
  saveRelicAlbumState,
  recordAlbumSpin,
  recordGuardianTap,
  recordGuardianPowerUp,
  forgeRelic,
  claimSetMastery,
  equipGuardianAura,
  grantBonusShards,
} from './relicAlbum.js';

/**
 * Persistent Sacred Relic Album & Guardian Mastery React hook.
 * Carries player collection progress across sessions & days in localStorage
 * without minting unverified client currency, unlocking real Guardian Martial Moves
 * and equippable Guardian Pedestal Auras.
 */
export function useRelicAlbum({ userId = 'guest', onDiscovery = null } = {}) {
  const resolvedId = userId || 'guest';
  const [state, setState] = useState(() => loadRelicAlbumState(resolvedId).state);
  const [recentDiscovery, setRecentDiscovery] = useState(null);
  const discoveryTimerRef = useRef(null);
  const onDiscoveryRef = useRef(onDiscovery);
  onDiscoveryRef.current = onDiscovery;

  const announceEvents = useCallback((events = []) => {
    const setEvt = events.find((e) => e.type === 'set_completed');
    const relicEvt = events.find((e) => e.type === 'relic_unlocked');
    if (!setEvt && !relicEvt) return;

    const payload = setEvt
      ? {
          kind: 'set',
          title: `${setEvt.set.title} COMPLETE!`,
          subtitle: setEvt.set.rewardLabel,
          accent: setEvt.set.accent,
          art: RELIC_ALBUM_CONFIG.relics.find((r) => r.setId === setEvt.set.id)?.art,
          id: Date.now(),
        }
      : {
          kind: 'relic',
          title: `RELIC DISCOVERED: ${relicEvt.relic.name.toUpperCase()}`,
          subtitle: relicEvt.relic.lore,
          accent: '#ffd24a',
          art: relicEvt.relic.art,
          id: Date.now(),
        };

    try {
      if (setEvt) soundEngine.playWinCelebration?.('super');
      else soundEngine.playFlowStreak?.(3);
    } catch {}

    setRecentDiscovery(payload);
    if (discoveryTimerRef.current) clearTimeout(discoveryTimerRef.current);
    discoveryTimerRef.current = setTimeout(() => {
      setRecentDiscovery((curr) => (curr && curr.id === payload.id ? null : curr));
    }, 4400);

    onDiscoveryRef.current?.(payload, events);
  }, []);

  // Reload per-user persistent album when user switches / signs in
  useEffect(() => {
    const { state: loaded, newlyUnlocked } = loadRelicAlbumState(resolvedId);
    setState(loaded);
    if (newlyUnlocked.length > 0) {
      announceEvents(newlyUnlocked.map((relic) => ({ type: 'relic_unlocked', relic })));
    }
  }, [resolvedId, announceEvents]);

  useEffect(() => {
    return () => {
      if (discoveryTimerRef.current) clearTimeout(discoveryTimerRef.current);
    };
  }, []);

  const commitState = useCallback(
    (nextState, events = []) => {
      saveRelicAlbumState(resolvedId, nextState);
      setState(nextState);
      if (events.length > 0) announceEvents(events);
    },
    [resolvedId, announceEvents]
  );

  const onSpinEvaluated = useCallback(
    (spinMeta) => {
      setState((prev) => {
        const { state: next, events } = recordAlbumSpin(prev, spinMeta);
        saveRelicAlbumState(resolvedId, next);
        if (events.length > 0) {
          setTimeout(() => announceEvents(events), 0);
        }
        return next;
      });
    },
    [resolvedId, announceEvents]
  );

  const onGuardianTap = useCallback(() => {
    setState((prev) => {
      const { state: next, events } = recordGuardianTap(prev);
      saveRelicAlbumState(resolvedId, next);
      if (events.length > 0) {
        setTimeout(() => announceEvents(events), 0);
      }
      return next;
    });
  }, [resolvedId, announceEvents]);

  const onGuardianPowerUp = useCallback(
    (side, level) => {
      setState((prev) => {
        const { state: next, events } = recordGuardianPowerUp(prev, side, level);
        saveRelicAlbumState(resolvedId, next);
        if (events.length > 0) {
          setTimeout(() => announceEvents(events), 0);
        }
        return next;
      });
    },
    [resolvedId, announceEvents]
  );

  const forge = useCallback(
    (relicId) => {
      let result = { ok: false };
      setState((prev) => {
        const res = forgeRelic(prev, relicId);
        result = res;
        if (!res.ok) return prev;
        saveRelicAlbumState(resolvedId, res.state);
        try {
          soundEngine.playBonusTrigger?.();
        } catch {}
        if (res.events.length > 0) {
          setTimeout(() => announceEvents(res.events), 0);
        }
        return res.state;
      });
      return result;
    },
    [resolvedId, announceEvents]
  );

  const claimSet = useCallback(
    (setId) => {
      let result = { ok: false };
      setState((prev) => {
        const res = claimSetMastery(prev, setId);
        result = res;
        if (!res.ok) return prev;
        saveRelicAlbumState(resolvedId, res.state);
        try {
          soundEngine.playWinCelebration?.('super');
        } catch {}
        return res.state;
      });
      return result;
    },
    [resolvedId]
  );

  const equipAura = useCallback(
    (auraId) => {
      let result = { ok: false };
      setState((prev) => {
        const res = equipGuardianAura(prev, auraId);
        result = res;
        if (!res.ok) return prev;
        saveRelicAlbumState(resolvedId, res.state);
        try {
          soundEngine.playButtonClick?.(720);
        } catch {}
        return res.state;
      });
      return result;
    },
    [resolvedId]
  );

  const addBonusShards = useCallback(
    (amount) => {
      const add = Math.max(0, Math.round(Number(amount) || 0));
      if (add <= 0) return;
      setState((prev) => {
        const next = grantBonusShards(prev, add);
        saveRelicAlbumState(resolvedId, next);
        return next;
      });
    },
    [resolvedId]
  );

  const dismissDiscovery = useCallback(() => setRecentDiscovery(null), []);

  const view = useMemo(() => buildAlbumView(state), [state]);

  return {
    view,
    recentDiscovery,
    dismissDiscovery,
    onSpinEvaluated,
    onGuardianTap,
    onGuardianPowerUp,
    addBonusShards,
    forge,
    claimSet,
    equipAura,
    auraThemes: GUARDIAN_AURA_THEMES,
    config: RELIC_ALBUM_CONFIG,
  };
}

export default useRelicAlbum;
