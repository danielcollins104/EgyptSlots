import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.js';
import { api } from '../services/cashierApi.js';
import {
  MISSIONS_CONFIG,
  ROYAL_PASS_CONFIG,
  STORY_QUESTLINES,
  WEEKLY_GRAND_DECREES,
} from './missions.js';
import {
  COSMETIC_BOUTIQUE_CATALOG,
  DYNASTY_TIERS,
  RELIC_PRESTIGE_CONFIG,
  SEASON_OVERFLOW_CONFIG,
} from '../config/economyConfig.js';

function emptyView(entertainmentOnly = true) {
  return {
    list: MISSIONS_CONFIG.missions.map((m) => {
      const tiers = (m.tiers || []).map((t, idx) => ({
        ...t,
        reward: { ...t.reward, sc: entertainmentOnly ? 0 : (t.reward.sc || 0) },
        progress: 0,
        complete: false,
        claimed: false,
        unlocked: idx === 0,
        claimable: false,
      }));
      const t1 = tiers[0] || m;
      return {
        ...m,
        reward: { ...m.reward, sc: entertainmentOnly ? 0 : (m.reward.sc || 0) },
        activeTierId: t1.id,
        tier: 1,
        maxTier: tiers.length || 3,
        badge: t1.badge || 'BRONZE',
        activeTitle: t1.title,
        activeDesc: t1.desc,
        activeReward: t1.reward,
        progress: 0,
        complete: false,
        claimed: false,
        claimable: false,
        tier1Complete: false,
        tier1Claimed: false,
        tiers,
      };
    }),
    trioReady: false,
    trioClaimed: false,
    trioReward: {
      ...MISSIONS_CONFIG.trioReward,
      sc: entertainmentOnly ? 0 : MISSIONS_CONFIG.trioReward.sc,
    },
    weekly: WEEKLY_GRAND_DECREES.map((w) => ({
      ...w,
      progress: 0,
      complete: false,
      claimed: false,
      claimable: false,
    })),
    story: STORY_QUESTLINES.map((q) => ({
      ...q,
      completedCount: 0,
      allCompleted: false,
      steps: q.steps.map((s, idx) => ({
        ...s,
        progress: 0,
        unlocked: idx === 0,
        complete: false,
        claimed: false,
        claimable: false,
      })),
    })),
    royalPass: {
      seasonId: ROYAL_PASS_CONFIG.seasonId,
      seasonName: ROYAL_PASS_CONFIG.seasonName,
      passXp: 0,
      currentTier: 0,
      maxTier: ROYAL_PASS_CONFIG.tiers.length,
      nextTierXp: ROYAL_PASS_CONFIG.tiers[0].xpRequired,
      isPremium: false,
      premiumCostGc: ROYAL_PASS_CONFIG.premiumCostGc,
      ankhShields: ROYAL_PASS_CONFIG.startingAnkhShields,
      ankhShieldCostGc: ROYAL_PASS_CONFIG.ankhShieldCostGc,
      maxAnkhShields: ROYAL_PASS_CONFIG.maxAnkhShields,
      totalHardClears: 0,
      unlockedAuras: [],
      overflowClaimed: 0,
      overflowClaimable: 0,
      overflowXpStep: SEASON_OVERFLOW_CONFIG.xpPerOverflowChest,
      overflowReward: SEASON_OVERFLOW_CONFIG.overflowReward,
      tiers: ROYAL_PASS_CONFIG.tiers.map((t) => ({
        ...t,
        unlocked: false,
        freeClaimed: false,
        freeClaimable: false,
        premiumClaimed: false,
        premiumClaimable: false,
      })),
    },
    dynasty: {
      currentTier: DYNASTY_TIERS[0],
      tiers: DYNASTY_TIERS,
      relicPrestigeRank: 0,
      relicPrestigeConfig: RELIC_PRESTIGE_CONFIG,
      cosmetics: COSMETIC_BOUTIQUE_CATALOG.map((c) => ({
        ...c,
        owned: false,
        tierUnlocked: c.minDynastyTier <= 1,
      })),
    },
    claimableCount: 0,
    scRemainingToday: entertainmentOnly ? 0 : MISSIONS_CONFIG.scDailyCap,
    entertainmentOnly,
  };
}

/**
 * Server-authoritative Daily Decrees (3-Tier), Story Trials, Weekly Grand Decrees
 * & Pharaoh's Royal Pass hook.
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
  const [statusMessage, setStatusMessage] = useState(null);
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

  /** Applies an authoritative mission view pushed inside spin or bonus responses. */
  const applyServerView = useCallback((nextView) => {
    if (!nextView || !Array.isArray(nextView.list)) return;
    setView((prev) => {
      const prevClaimable = prev?.claimableCount || 0;
      const nextClaimable = nextView?.claimableCount || 0;
      if (nextClaimable > prevClaimable) {
        try { soundEngine.playFlowStreak?.(3); } catch {}
      }
      return nextView;
    });
  }, []);

  const recordSpin = useCallback((serverMissionsView) => {
    if (serverMissionsView && Array.isArray(serverMissionsView.list)) {
      applyServerView(serverMissionsView);
    }
  }, [applyServerView]);

  const runClaim = useCallback(async (payload, celebration = 'bonus') => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.claimMission(payload);
      if (res?.view) setView(res.view);
      try {
        if (celebration === 'super') soundEngine.playWinCelebration?.('super');
        else soundEngine.playBonusTrigger?.();
      } catch {}
      onAwardRef.current?.({
        gc: res.reward?.gc || 0,
        sc: res.reward?.sc || 0,
        shards: res.reward?.shards || 0,
        passXp: res.reward?.passXp || 0,
        shields: res.reward?.shields || 0,
        aura: res.reward?.aura || null,
        balance: res.balance,
      });
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Unable to claim reward.');
      return { error: e?.code || 'claim_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const claim = useCallback((missionId) => runClaim({ missionId }, 'bonus'), [runClaim]);
  const claimTrio = useCallback(() => runClaim({ trio: true }, 'super'), [runClaim]);
  const claimWeekly = useCallback((weeklyId) => runClaim({ weeklyId }, 'super'), [runClaim]);
  const claimStoryStep = useCallback((storyStepId) => runClaim({ storyStepId }, 'super'), [runClaim]);
  const claimPassTier = useCallback((passTier, track = 'free') => runClaim({ passTier, track }, 'bonus'), [runClaim]);

  const upgradeRoyalPass = useCallback(async () => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.upgradeRoyalPass();
      if (res?.view) setView(res.view);
      try { soundEngine.playWinCelebration?.('super'); } catch {}
      onAwardRef.current?.({ gc: 0, sc: 0, shields: 2, passXp: 100, balance: res.balance, label: "PHARAOH'S ROYAL PASS UNLOCKED" });
      setStatusMessage("👑 Pharaoh's Royal Pass unlocked! +2 Ankh Shields & +100 Pass XP granted!");
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Insufficient Gold Coins for Royal Pass.');
      return { error: e?.code || 'upgrade_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const buyAnkhShield = useCallback(async () => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.buyAnkhShield();
      if (res?.view) setView(res.view);
      try { soundEngine.playBonusPick?.(true); } catch {}
      onAwardRef.current?.({ gc: 0, sc: 0, shields: 1, balance: res.balance, label: 'ANKH SHIELD FORGED' });
      setStatusMessage(`🛡️ +1 Ankh Shield forged! (${res.ankhShields} ready for Vault & Ascension)`);
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Unable to forge Ankh Shield.');
      return { error: e?.code || 'shield_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const unlockCosmetic = useCallback(async (cosmeticId) => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.unlockCosmetic(cosmeticId);
      if (res?.view) setView(res.view);
      try { soundEngine.playWinCelebration?.('super'); } catch {}
      onAwardRef.current?.({
        gc: 0,
        sc: 0,
        aura: res.cosmetic?.auraId || null,
        balance: res.balance,
        label: `COSMETIC UNLOCKED: ${res.cosmetic?.name || cosmeticId}`,
      });
      setStatusMessage(`✨ Unlocked ${res.cosmetic?.name || 'Royal Cosmetic'}!`);
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Unable to unlock cosmetic.');
      return { error: e?.code || 'cosmetic_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const ascendRelicPrestige = useCallback(async () => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.ascendRelicPrestige();
      if (res?.view) setView(res.view);
      try { soundEngine.playWinCelebration?.('super'); } catch {}
      onAwardRef.current?.({
        gc: 0,
        sc: 0,
        passXp: res.rewardPassXp || 0,
        balance: res.balance,
        label: `RELIC PRESTIGE ★${res.prestigeRank} ASCENDED`,
      });
      setStatusMessage(`👑 Ascended to Relic Prestige ★${res.prestigeRank}! (+${res.rewardPassXp} Pass XP)`);
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Unable to ascend Relic Prestige.');
      return { error: e?.code || 'prestige_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const claimOverflowChest = useCallback(async () => {
    if (!api.hasSession()) {
      onAuthRequiredRef.current?.();
      return { error: 'auth_required' };
    }
    if (claiming) return { error: 'busy' };
    setClaiming(true);
    setStatusMessage(null);
    try {
      const res = await api.claimOverflowChest();
      if (res?.view) setView(res.view);
      try { soundEngine.playWinCelebration?.('super'); } catch {}
      onAwardRef.current?.({
        gc: res.reward?.gc || 0,
        sc: 0,
        shards: res.reward?.shards || 0,
        balance: res.balance,
        label: 'SEASON OVERFLOW CHEST CLAIMED',
      });
      setStatusMessage(`🎁 Overflow Chest #${res.claimIndex} claimed: +${(res.reward?.gc || 0).toLocaleString()} GC & +${res.reward?.shards || 0} Shards!`);
      return res;
    } catch (e) {
      setStatusMessage(e?.message || 'Unable to claim Overflow Chest.');
      return { error: e?.code || 'overflow_failed', message: e?.message };
    } finally {
      setClaiming(false);
    }
  }, [claiming]);

  const dismissComeback = useCallback(() => setComebackDue(false), []);
  const clearStatus = useCallback(() => setStatusMessage(null), []);
  const config = useMemo(() => MISSIONS_CONFIG, []);

  return {
    view,
    recordSpin,
    applyServerView,
    refresh,
    claim,
    claimTrio,
    claimWeekly,
    claimStoryStep,
    claimPassTier,
    upgradeRoyalPass,
    buyAnkhShield,
    unlockCosmetic,
    ascendRelicPrestige,
    claimOverflowChest,
    claiming,
    statusMessage,
    clearStatus,
    comebackDue,
    dismissComeback,
    config,
  };
}

export default useMissions;
