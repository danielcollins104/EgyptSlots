// ============================================================================
// PHARAOH'S MOMENTUM & ETHICAL CONVERSION ORCHESTRATOR
// (`src/experience/EngagementOrchestrator.js`)
// ============================================================================
// Single cohesive retention, anticipation, pacing & ethical conversion engine
// unifying all 13 evidence-based slot engagement pillars into one live loop:
//   1. Variable-Ratio Emotional Arc      (onboarding -> flow -> heating_up -> peak)
//   2. Authentic Near-Miss Awareness     (reads causal AnticipationDirector + server nearMiss)
//   3. Honest Anti-LDW Accounting        (uses netWinClassifier; partial returns never fake wins)
//   4. Rapid Play Cycle Support          (zero-blocking inline progress; never stalls spin #1-5)
//   5. Ethical "Zone" + Breather Prompts (honest session accounting & voluntary pause prompts)
//   6. Sensory & Tactile Sync            (aligns with AnticipationDirector comfort & tactileImpact)
//   7. Intermittent "Big Events"         (tracks peaks, Guardian 3/4 & Collector proximity)
//   8. Genuine Player Agency             (live Cinema / Balanced / Calm play-mood switcher)
//   9. Multi-Channel Progression Radar   (Daily/Story/Weekly/Royal Pass/Relic Sets/Dynasty/Cup)
//  10. Social & Return Triggers          (Solar Cup division climbs, 7-Day Streak, Comeback)
//  11. Honest Early Onboarding Momentum  (starter achievements & welcome streak without rigged RTP)
//  12. Continuous Visual Momentum        (single live "Next Unlock Tease" bar, zero dead air)
//  13. Goal-Gradient Anticipation Feed   (feeds `relicsNearSet` & `missionNearComplete` to reels)
//
// Conversion Ethics & Guardrails:
//   - NEVER alters RNG, odds, RTP, or near-miss math (100% server-authoritative).
//   - NEVER triggers proactive paid popups on losses, dry streaks, or spins #1-#5.
//   - Enforces strict anti-nag cooldown (4 min) and session cap (max 2 proactive modals).
//   - Prioritizes sustainable monetization (Royal Pass unlocked value, Cosmetics, matched bundles)
//     and ALWAYS surfaces Free Daily / Last-50 Rescue ahead of paid refills.
// ============================================================================

import { classifySpinOutcome } from '../retention/netWinClassifier.js';

export const ENGAGEMENT_PHASES = Object.freeze({
  ONBOARDING: 'onboarding',
  FLOW: 'flow',
  HEATING_UP: 'heating_up',
  PEAK: 'peak',
  RECOVERY: 'recovery',
});

export const CONVERSION_POLICY = Object.freeze({
  minSpinsBeforeProactiveOffer: 6,
  proactiveCooldownMs: 4 * 60 * 1000, // 4 minutes between proactive modals
  maxProactiveOffersPerSession: 2,
  breatherSuggestionMinutes: 45,
  cashoutBridgeMinRatio: 0.68, // >= $34 SC toward $50 SC threshold
  cashoutBridgeTargetSc: 50,
});

function clampPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Evaluates all live progression, collection, social, streak, guardian, and
 * sustainable-conversion signals and produces ONE cohesive stage snapshot.
 * Pure & deterministic — safe for React `useMemo` and Node.js unit tests.
 */
export function computeMomentumState(inputs = {}) {
  const {
    missionsView = null,
    relicAlbumView = null,
    solarCupView = null,
    streakCalendarView = null,
    anubisCharge = 0,
    bastetCharge = 0,
    bonusMeter = 0,
    bonusMeterTarget = 36,
    flowStreak = 0,
    winStreak = 0,
    sessionSpins = 0,
    sessionElapsedSec = 0,
    sessionGoalReached = false,
    currencyMode = 'GC',
    goldCoins = 0,
    sweepsCoins = 0,
    scAllowed = true,
    canClaimDaily = false,
    dailyReward = { gc: 2000, sc: 1 },
    recentPeak = false,
    recentNearMiss = false,
    dryStreak = 0,
    comebackDue = false,
  } = inputs;

  const candidates = [];

  // --------------------------------------------------------------------------
  // A. READY-TO-CLAIM REWARDS (Highest Dopamine & Zero-Friction Gratification)
  // --------------------------------------------------------------------------
  const claimableMissions = Number(missionsView?.claimableCount) || 0;
  const royalPass = missionsView?.royalPass || null;
  const lockedPremiumRewardsReady = Array.isArray(royalPass?.tiers)
    ? royalPass.tiers.filter((t) => t.unlocked && !t.premiumClaimed && !royalPass.isPremium).length
    : 0;
  const freePassClaimable = Array.isArray(royalPass?.tiers)
    ? royalPass.tiers.filter((t) => t.freeClaimable || t.premiumClaimable).length +
      (Number(royalPass?.overflowClaimable) || 0)
    : 0;

  if (canClaimDaily) {
    candidates.push({
      id: 'daily_free_claim',
      kind: 'claim_daily',
      priority: 100,
      isClaimable: true,
      icon: '🎁',
      title: 'FREE DAILY BONUS READY',
      detail: scAllowed && dailyReward?.sc > 0
        ? `+${Number(dailyReward.gc || 2000).toLocaleString()} GC + $${Number(dailyReward.sc).toFixed(2)} SC`
        : `+${Number(dailyReward?.gc || 2000).toLocaleString()} Free GC`,
      progressPct: 100,
      actionLabel: 'CLAIM',
      targetPanel: 'daily_claim',
      accent: '#10b981',
    });
  }

  if (streakCalendarView?.canClaimToday) {
    const nextDay = streakCalendarView.currentDay || 1;
    candidates.push({
      id: 'streak_calendar_claim',
      kind: 'claim_streak',
      priority: 96,
      isClaimable: true,
      icon: '☀️',
      title: `DAY ${nextDay} SOLAR STREAK READY`,
      detail: 'Keep your 7-day temple streak alive & earn Sacred Shards',
      progressPct: 100,
      actionLabel: 'CLAIM',
      targetPanel: 'streak',
      accent: '#f59e0b',
    });
  }

  if (claimableMissions > 0) {
    const openToPass = freePassClaimable > 0 && freePassClaimable >= claimableMissions;
    candidates.push({
      id: 'missions_claimable',
      kind: 'claim_mission',
      priority: 95,
      isClaimable: true,
      icon: openToPass ? '👑' : '📜',
      title:
        claimableMissions === 1
          ? openToPass
            ? 'ROYAL PASS REWARD READY'
            : '1 ROYAL DECREE READY'
          : `${claimableMissions} ROYAL REWARDS READY`,
      detail: 'Tap to collect your server-verified GC, XP & Shards',
      progressPct: 100,
      actionLabel: `CLAIM (${claimableMissions})`,
      targetPanel: openToPass ? 'missions_pass' : 'missions',
      accent: '#ffd24a',
    });
  }

  // Completed Relic Set Mastery ready to claim
  const claimableRelicSet = Array.isArray(relicAlbumView?.sets)
    ? relicAlbumView.sets.find((s) => s.completed && !s.masteryClaimed)
    : null;
  if (claimableRelicSet) {
    candidates.push({
      id: `relic_set_claim_${claimableRelicSet.id}`,
      kind: 'claim_relic_set',
      priority: 94,
      isClaimable: true,
      icon: '🏺',
      title: `${String(claimableRelicSet.title || 'RELIC SET').toUpperCase()} COMPLETE!`,
      detail: claimableRelicSet.rewardLabel || 'Claim exclusive Guardian Mastery Move & Aura',
      progressPct: 100,
      actionLabel: 'CLAIM SET',
      targetPanel: 'relics',
      accent: claimableRelicSet.accent || '#c084fc',
    });
  }

  if (solarCupView?.canClaimWeeklyReward) {
    candidates.push({
      id: 'solar_cup_claim',
      kind: 'claim_cup',
      priority: 92,
      isClaimable: true,
      icon: '🏆',
      title: 'SOLAR CUP PRIZE READY',
      detail: 'Collect your weekly league Shards & climb divisions',
      progressPct: 100,
      actionLabel: 'CLAIM',
      targetPanel: 'cup',
      accent: '#38bdf8',
    });
  }

  // --------------------------------------------------------------------------
  // B. ZEIGARNIK INCOMPLETE SETS & FORGE-READY RELICS (Pillar 9)
  // --------------------------------------------------------------------------
  let relicsNearSet = false;
  if (Array.isArray(relicAlbumView?.sets)) {
    const nearSets = relicAlbumView.sets
      .filter((s) => !s.completed && s.totalCount > 0 && s.ownedCount > 0)
      .sort((a, b) => (a.totalCount - a.ownedCount) - (b.totalCount - b.ownedCount));

    const closestSet = nearSets[0];
    if (closestSet) {
      const remaining = closestSet.totalCount - closestSet.ownedCount;
      if (remaining === 1) {
        relicsNearSet = true;
      }
      const forgeReady = Number(relicAlbumView.shards || 0) >= Number(relicAlbumView.forgeCost || 100);
      if (forgeReady || remaining === 1) {
        candidates.push({
          id: `relic_near_${closestSet.id}`,
          kind: forgeReady ? 'relic_forge' : 'relic_near_set',
          priority: forgeReady ? 86 : 82,
          isClaimable: forgeReady,
          icon: '🏺',
          title: forgeReady
            ? `FORGE A RELIC (${relicAlbumView.shards} SHARDS)`
            : `1 RELIC AWAY: ${String(closestSet.title || 'SET').toUpperCase()}`,
          detail: `${closestSet.ownedCount}/${closestSet.totalCount} collected • Unlocks ${closestSet.rewardLabel || 'Guardian Mastery'}`,
          progressPct: clampPct((closestSet.ownedCount / closestSet.totalCount) * 100),
          actionLabel: forgeReady ? 'FORGE' : 'ALBUM',
          targetPanel: 'relics',
          accent: closestSet.accent || '#c084fc',
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // C. GUARDIAN APEX & COLLECTOR METER PROXIMITY (Pillars 7 & 13)
  // --------------------------------------------------------------------------
  const maxGuardianCharge = Math.max(Number(anubisCharge) || 0, Number(bastetCharge) || 0);
  if (maxGuardianCharge === 3) {
    const guardianName = anubisCharge === 3 ? 'ANUBIS' : 'BASTET';
    candidates.push({
      id: 'guardian_apex_near',
      kind: 'guardian_near_apex',
      priority: 81,
      isClaimable: false,
      icon: '⚡',
      title: `${guardianName} AT STAGE 3/4`,
      detail: '1 more Awakening unleashes Stage 4 Apex Overcharge!',
      progressPct: 75,
      actionLabel: 'INFO',
      targetPanel: 'paytable',
      accent: anubisCharge === 3 ? '#38bdf8' : '#f59e0b',
    });
  }

  const meterRatio = bonusMeterTarget > 0 ? bonusMeter / bonusMeterTarget : 0;
  if (meterRatio >= 0.78 && bonusMeter < bonusMeterTarget) {
    const left = Math.max(1, bonusMeterTarget - bonusMeter);
    candidates.push({
      id: 'collector_meter_near',
      kind: 'collector_near',
      priority: meterRatio >= 0.9 ? 85 : 77,
      isClaimable: false,
      icon: '🔥',
      title: `BONUS VAULT ${bonusMeter}/${bonusMeterTarget}`,
      detail: `Only ${left} pip${left === 1 ? '' : 's'} away from a guaranteed Bonus Chamber!`,
      progressPct: clampPct(meterRatio * 100),
      actionLabel: 'BONUSES',
      targetPanel: 'paytable',
      accent: '#fbbf24',
    });
  }

  // --------------------------------------------------------------------------
  // D. PROXIMAL DAILY DECREES, STORY TRIALS & ROYAL PASS (Pillars 9 & 13)
  // --------------------------------------------------------------------------
  let missionNearComplete = false;
  if (Array.isArray(missionsView?.list)) {
    const activeMissions = missionsView.list
      .filter((m) => !m.claimed && !m.complete && Number(m.activeTarget || m.target) > 0)
      .map((m) => {
        const target = Number(m.activeTarget || m.target) || 1;
        const progress = Math.min(target, Number(m.progress) || 0);
        const pct = clampPct((progress / target) * 100);
        const remaining = Math.max(1, target - progress);
        return { m, target, progress, pct, remaining };
      })
      .sort((a, b) => b.pct - a.pct);

    const closest = activeMissions[0];
    if (closest) {
      if (closest.pct >= 80 || closest.remaining <= 2) {
        missionNearComplete = true;
      }
      const rewardGc = Number(closest.m.activeReward?.gc || closest.m.reward?.gc || 0);
      candidates.push({
        id: `mission_prog_${closest.m.activeTierId || closest.m.id}`,
        kind: 'mission_progress',
        priority: closest.pct >= 75 ? 80 : 62,
        isClaimable: false,
        icon: '🎯',
        title: `${closest.m.activeTitle || closest.m.title} (${closest.progress}/${closest.target})`,
        detail: rewardGc > 0 ? `+${rewardGc.toLocaleString()} GC + Pass XP on completion` : closest.m.activeDesc || closest.m.desc,
        progressPct: closest.pct,
        actionLabel: 'DECREES',
        targetPanel: 'missions',
        accent: '#f59e0b',
      });
    }
  }

  if (royalPass && royalPass.nextTierXp > 0 && royalPass.currentTier < (royalPass.maxTier || 15)) {
    const passPct = clampPct((royalPass.passXp / royalPass.nextTierXp) * 100);
    if (lockedPremiumRewardsReady >= 2) {
      candidates.push({
        id: 'royal_pass_unlock_value',
        kind: 'pass_value',
        priority: 79,
        isClaimable: false,
        icon: '👑',
        title: `${lockedPremiumRewardsReady} ROYAL PASS REWARDS UNLOCKED`,
        detail: `Upgrade in GC (${Number(royalPass.premiumCostGc || 15000).toLocaleString()} GC) to claim instantly`,
        progressPct: passPct,
        actionLabel: 'ROYAL PASS',
        targetPanel: 'missions_pass',
        accent: '#ffd24a',
      });
    } else if (passPct >= 65) {
      candidates.push({
        id: 'royal_pass_tier_near',
        kind: 'pass_progress',
        priority: 72,
        isClaimable: false,
        icon: '👑',
        title: `ROYAL PASS TIER ${(royalPass.currentTier || 0) + 1} • ${passPct}%`,
        detail: `${royalPass.passXp}/${royalPass.nextTierXp} Pass XP earned`,
        progressPct: passPct,
        actionLabel: 'PASS',
        targetPanel: 'missions_pass',
        accent: '#c084fc',
      });
    }
  }

  // --------------------------------------------------------------------------
  // E. SOCIAL LEADERBOARD PROXIMITY (Pillar 10)
  // --------------------------------------------------------------------------
  if (solarCupView && !solarCupView.canClaimWeeklyReward && Number(solarCupView.pointsToNextRank) > 0) {
    const ptsLeft = Number(solarCupView.pointsToNextRank);
    if (ptsLeft <= 120) {
      candidates.push({
        id: 'solar_cup_climb',
        kind: 'cup_climb',
        priority: 70,
        isClaimable: false,
        icon: '🏆',
        title: `SOLAR CUP #${solarCupView.playerRank || '—'} • ${ptsLeft} PTS TO CLIMB`,
        detail: `${solarCupView.division?.name || 'Temple'} League weekly standings`,
        progressPct: clampPct(100 - Math.min(95, (ptsLeft / 120) * 100)),
        actionLabel: 'LEAGUE',
        targetPanel: 'cup',
        accent: '#38bdf8',
      });
    }
  }

  // --------------------------------------------------------------------------
  // F. HONEST EARLY ONBOARDING MOMENTUM (Pillar 11 — First 10 Spins)
  // --------------------------------------------------------------------------
  if (sessionSpins < 10 && candidates.every((c) => !c.isClaimable)) {
    const starterTarget = 5;
    const clampedSpins = Math.min(starterTarget, sessionSpins);
    candidates.push({
      id: 'onboarding_momentum',
      kind: 'onboarding',
      priority: sessionSpins < 5 ? 76 : 64,
      isClaimable: false,
      icon: '✨',
      title:
        sessionSpins === 0
          ? 'TAP SPIN TO AWAKEN THE TEMPLE'
          : sessionSpins < 5
          ? `WARM-UP MOMENTUM (${clampedSpins}/${starterTarget} SPINS)`
          : 'GUARDIANS AWAKENING — KEEP SPINNING!',
      detail: 'Every spin builds Daily Decrees, Royal Pass XP, Relic Shards & Bonus Vault',
      progressPct: clampPct((Math.min(10, sessionSpins) / 10) * 100),
      actionLabel: 'DECREES',
      targetPanel: 'missions',
      accent: '#38bdf8',
    });
  }

  // --------------------------------------------------------------------------
  // G. HONEST SC CASHOUT BRIDGE (Goal-Gradient — SC Mode Only)
  // --------------------------------------------------------------------------
  const scNum = Number(sweepsCoins) || 0;
  const scTarget = CONVERSION_POLICY.cashoutBridgeTargetSc;
  const scRatio = scTarget > 0 ? scNum / scTarget : 0;
  const isCashoutBridgeNear =
    scAllowed &&
    currencyMode === 'SC' &&
    scRatio >= CONVERSION_POLICY.cashoutBridgeMinRatio &&
    scNum < scTarget;

  if (isCashoutBridgeNear) {
    const remainingSc = Math.max(0.01, scTarget - scNum);
    candidates.push({
      id: 'sc_cashout_bridge',
      kind: 'cashout_bridge',
      priority: 74,
      isClaimable: false,
      icon: '💎',
      title: `$${scNum.toFixed(2)} / $${scTarget} SC TO CASHOUT`,
      detail: `$${remainingSc.toFixed(2)} SC away from Prize Redemption threshold`,
      progressPct: clampPct(scRatio * 100),
      actionLabel: 'BOOST',
      targetPanel: 'vip_cashout',
      accent: '#10b981',
    });
  }

  // Fallback so there is NEVER dead air on the Momentum Strip (Pillar 12)
  if (candidates.length === 0) {
    candidates.push({
      id: 'collector_default',
      kind: 'collector_progress',
      priority: 10,
      isClaimable: false,
      icon: '🏛️',
      title: `BONUS VAULT ${bonusMeter}/${bonusMeterTarget}`,
      detail: 'Fill the Temple Collector to unlock 4 Interactive Bonus Chambers',
      progressPct: clampPct(meterRatio * 100),
      actionLabel: 'DECREES',
      targetPanel: 'missions',
      accent: '#ffd24a',
    });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const primaryGoal = candidates[0];
  const secondaryBeats = candidates.slice(1, 3);

  // --------------------------------------------------------------------------
  // H. EMOTIONAL PACING PHASE (Pillars 1, 2, 5, 7, 11)
  // --------------------------------------------------------------------------
  let phase = ENGAGEMENT_PHASES.FLOW;
  let phaseLabel = 'IN THE FLOW';
  let phaseIcon = '⚡';
  let phaseAccent = '#38bdf8';

  if (recentPeak || winStreak >= 3) {
    phase = ENGAGEMENT_PHASES.PEAK;
    phaseLabel = winStreak >= 3 ? `HOT ROLL ×${winStreak}` : 'PEAK MOMENT';
    phaseIcon = '👑';
    phaseAccent = '#ffd24a';
  } else if (recentNearMiss || maxGuardianCharge >= 3 || meterRatio >= 0.85 || flowStreak >= 4) {
    phase = ENGAGEMENT_PHASES.HEATING_UP;
    phaseLabel = flowStreak >= 4 ? `FLOW ×${flowStreak}` : 'HEATING UP';
    phaseIcon = '🔥';
    phaseAccent = '#f59e0b';
  } else if (sessionSpins < 6) {
    phase = ENGAGEMENT_PHASES.ONBOARDING;
    phaseLabel = comebackDue ? 'WELCOME BACK' : 'WELCOME';
    phaseIcon = '✨';
    phaseAccent = '#a855f7';
  } else if (dryStreak >= 6) {
    phase = ENGAGEMENT_PHASES.RECOVERY;
    phaseLabel = 'STEADY PACE';
    phaseIcon = '🌙';
    phaseAccent = '#94a3b8';
  }

  // --------------------------------------------------------------------------
  // I. ETHICAL CONTEXTUAL CONVERSION CUE (Non-Intrusive Inline Value Chip)
  // --------------------------------------------------------------------------
  let conversionCue = null;
  if (lockedPremiumRewardsReady >= 2 && Number(goldCoins || 0) >= Number(royalPass?.premiumCostGc || 15000)) {
    conversionCue = {
      kind: 'royal_pass_value',
      label: `PASS (${lockedPremiumRewardsReady})`,
      title: `Unlock Royal Pass with GC to collect ${lockedPremiumRewardsReady} earned rewards`,
      targetPanel: 'missions_pass',
      accent: '#ffd24a',
    };
  } else if (isCashoutBridgeNear) {
    conversionCue = {
      kind: 'cashout_bridge',
      label: 'CASHOUT BOOST',
      title: 'View matched VIP packages with Free Promotional SC',
      targetPanel: 'vip_cashout',
      accent: '#10b981',
    };
  } else if (recentPeak) {
    conversionCue = {
      kind: 'post_big_win',
      label: 'VIP CHEST',
      title: 'Celebrate your big win with Pharaoh’s Chest VIP bundles',
      targetPanel: 'vip_peak',
      accent: '#f59e0b',
    };
  } else if (sessionSpins >= 5 && sessionSpins <= 25 && dryStreak < 4) {
    conversionCue = {
      kind: 'starter_chest',
      label: '50% OFF',
      title: 'Starter Chest — 10,000 GC + Free Promotional SC',
      targetPanel: 'vip_starter',
      accent: '#ffd24a',
    };
  }

  // --------------------------------------------------------------------------
  // J. ETHICAL BREATHER CHECK-IN (Pillars 4 & 5)
  // --------------------------------------------------------------------------
  const elapsedMin = Math.floor(Math.max(0, Number(sessionElapsedSec) || 0) / 60);
  const suggestBreather =
    Boolean(sessionGoalReached) || elapsedMin >= CONVERSION_POLICY.breatherSuggestionMinutes;

  return {
    phase,
    phaseLabel,
    phaseIcon,
    phaseAccent,
    primaryGoal,
    secondaryBeats,
    conversionCue,
    anticipationMeta: {
      relicsNearSet,
      missionNearComplete,
    },
    claimableTotal:
      claimableMissions +
      (canClaimDaily ? 1 : 0) +
      (streakCalendarView?.canClaimToday ? 1 : 0) +
      (claimableRelicSet ? 1 : 0) +
      (solarCupView?.canClaimWeeklyReward ? 1 : 0),
    honestSession: {
      spins: sessionSpins,
      elapsedMin,
      suggestBreather,
    },
  };
}

class EngagementOrchestrator {
  constructor() {
    this.reset();
  }

  reset() {
    this.spins = 0;
    this.netWins = 0;
    this.partialReturns = 0;
    this.noWins = 0;
    this.dryStreak = 0;
    this.winStreak = 0;
    this.nearMissCount = 0;
    this.recentNearMiss = false;
    this.recentPeakUntilMs = 0;
    this.peakEvents = 0;
    this.proactiveOffersShown = 0;
    this.lastProactiveOfferAtMs = 0;
    this.offerDismissals = 0;
    this.lastOutcomeCategory = 'no_win';
  }

  /**
   * Records a resolved spin outcome honestly (Anti-LDW compliant).
   * Partial returns (`0 < win < bet`) NEVER count as net-win streaks or peak wins.
   */
  recordSpinResolution({
    winAmount = 0,
    betAmount = 0,
    bonusTriggered = false,
    nearMiss = false,
    nowMs = Date.now(),
  } = {}) {
    const outcome = classifySpinOutcome(winAmount, betAmount);
    this.spins += 1;
    this.lastOutcomeCategory = outcome.category;
    this.recentNearMiss = Boolean(nearMiss);
    if (nearMiss) this.nearMissCount += 1;

    if (outcome.category === 'big_win' || outcome.category === 'net_win') {
      this.netWins += 1;
      this.winStreak += 1;
      this.dryStreak = 0;
    } else if (outcome.category === 'partial_return') {
      // Honest Anti-LDW: partial return resets win streak instead of inflating it
      this.partialReturns += 1;
      this.winStreak = 0;
      this.dryStreak += 1;
    } else if (outcome.category === 'break_even') {
      // Break-even preserves neutral pacing without inflating streaks
      this.dryStreak = Math.max(0, this.dryStreak - 1);
    } else {
      this.noWins += 1;
      this.winStreak = 0;
      this.dryStreak += 1;
    }

    if (outcome.isBigWin || bonusTriggered) {
      this.peakEvents += 1;
      this.recentPeakUntilMs = nowMs + 90_000; // 90s peak glow window
    }

    return {
      outcome,
      winStreak: this.winStreak,
      dryStreak: this.dryStreak,
      recentPeak: this.isRecentPeak(nowMs),
      recentNearMiss: this.recentNearMiss,
    };
  }

  isRecentPeak(nowMs = Date.now()) {
    return this.recentPeakUntilMs > 0 && nowMs < this.recentPeakUntilMs;
  }

  /**
   * Ethical Peak-Moment Conversion Gate:
   * Decides whether a proactive VIP offer modal is respectful and high-value right now.
   * Voluntary user taps ALWAYS bypass this gate.
   */
  canShowProactiveOffer(
    reason = 'hot_streak',
    {
      isSpinning = false,
      isHoldingSpin = false,
      autoPlayActive = false,
      anyModalOpen = false,
      flowStreak = 0,
      nowMs = Date.now(),
    } = {}
  ) {
    if (isSpinning || isHoldingSpin || autoPlayActive || anyModalOpen) {
      return { allowed: false, blockReason: 'active_play_protected' };
    }
    if (this.spins < CONVERSION_POLICY.minSpinsBeforeProactiveOffer) {
      return { allowed: false, blockReason: 'onboarding_protected' };
    }
    if (this.proactiveOffersShown >= CONVERSION_POLICY.maxProactiveOffersPerSession) {
      return { allowed: false, blockReason: 'session_cap_reached' };
    }
    if (
      this.lastProactiveOfferAtMs > 0 &&
      nowMs - this.lastProactiveOfferAtMs < CONVERSION_POLICY.proactiveCooldownMs
    ) {
      return { allowed: false, blockReason: 'cooldown_active' };
    }
    // Never interrupt an active hypnotic flow streak (>2 rapid spins)
    if (flowStreak >= 3 && reason === 'hot_streak') {
      return { allowed: false, blockReason: 'flow_zone_protected' };
    }
    // Never pitch paid offers during a losing / dry streak (anti-predatory guardrail!)
    if (
      reason !== 'post_big_win' &&
      reason !== 'post_bonus' &&
      (this.dryStreak >= 3 || this.lastOutcomeCategory === 'no_win' || this.lastOutcomeCategory === 'partial_return')
    ) {
      return { allowed: false, blockReason: 'anti_loss_chasing_guard' };
    }

    return { allowed: true, blockReason: null };
  }

  markProactiveOfferShown(nowMs = Date.now()) {
    this.proactiveOffersShown += 1;
    this.lastProactiveOfferAtMs = nowMs;
  }

  markOfferDismissed(nowMs = Date.now()) {
    this.offerDismissals += 1;
    this.lastProactiveOfferAtMs = nowMs;
  }

  getDiagnostics(nowMs = Date.now()) {
    return {
      spins: this.spins,
      netWins: this.netWins,
      partialReturns: this.partialReturns,
      noWins: this.noWins,
      winStreak: this.winStreak,
      dryStreak: this.dryStreak,
      nearMissCount: this.nearMissCount,
      peakEvents: this.peakEvents,
      recentPeak: this.isRecentPeak(nowMs),
      proactiveOffersShown: this.proactiveOffersShown,
      offerDismissals: this.offerDismissals,
    };
  }
}

export const engagementOrchestrator = new EngagementOrchestrator();
export default engagementOrchestrator;
