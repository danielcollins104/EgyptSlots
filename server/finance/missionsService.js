import {
  MISSIONS_CONFIG,
  ROYAL_PASS_CONFIG,
  STORY_QUESTLINES,
  WEEKLY_GRAND_DECREES,
  findTierById,
} from '../../src/retention/missions.js';
import {
  COSMETIC_BOUTIQUE_CATALOG,
  DYNASTY_TIERS,
  RELIC_PRESTIGE_CONFIG,
  SEASON_OVERFLOW_CONFIG,
  getDynastyTierForLevel,
} from '../../src/config/economyConfig.js';
import { AppError, bad, nowIso } from './ledger.js';

function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

/** ISO-8601 UTC week key, e.g. '2026-W51'. */
function utcWeekKey(d = new Date()) {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function daysBetweenUtc(aKey, bKey) {
  if (!aKey || !bKey) return 0;
  const a = Date.parse(`${aKey}T00:00:00Z`);
  const b = Date.parse(`${bKey}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86400000);
}

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

const SC_DAILY_CAP_CENTS = Math.round((MISSIONS_CONFIG.scDailyCap || 1.0) * 100);

/**
 * Server-authoritative Multi-Tier Daily Decrees, Persistent 3-Step Story Trials,
 * Weekly Hardcore Grand Decrees, Pharaoh's Royal Pass & Ankh Shield Vault.
 *
 * - Progress is updated atomically inside SpinService.spin() and bonus resolution transactions.
 * - Claims are validated server-side against SQLite and credited exclusively via
 *   the double-entry Ledger (MISSION_GC / MISSION_SC / ROYAL_PASS_GC / ANKH_SHIELD_GC).
 * - Sweepstakes Compliance Invariant: Royal Pass upgrades and Ankh Shield refills
 *   transact strictly in Gold Coins (GC) and never mint or sell Sweeps Coins (SC).
 *   In gc_only (entertainment-only) or geo-blocked modes, mission SC rewards are strictly 0.
 */
export class MissionsService {
  constructor({ db, ledger, accounts, audit, config }) {
    Object.assign(this, { db, ledger, accounts, audit, config });
  }

  _ensureRow(userId, today = utcDateKey()) {
    let row = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', userId, today);
    let comebackDue = false;
    if (!row) {
      const prev = this.db.get(
        'SELECT last_visit FROM daily_missions WHERE user_id = ? ORDER BY date_key DESC LIMIT 1',
        userId
      );
      if (prev && daysBetweenUtc(prev.last_visit, today) >= MISSIONS_CONFIG.comebackAfterDays) {
        comebackDue = true;
      }
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO daily_missions (user_id, date_key, spins, bonuses, big_wins, modes_json, claimed_json, trio_claimed, sc_awarded_cents, last_visit, updated_at)
         VALUES (?,?,0,0,0,'{}','{}',0,0,?,?)`,
        userId, today, today, now
      );
      row = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', userId, today);
    }
    return { row, comebackDue };
  }

  _ensureDailyMetrics(userId, today = utcDateKey()) {
    let mRow = this.db.get('SELECT * FROM daily_mission_metrics WHERE user_id = ? AND date_key = ?', userId, today);
    if (!mRow) {
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO daily_mission_metrics (user_id, date_key, metrics_json, updated_at)
         VALUES (?,?,'{}',?)`,
        userId, today, now
      );
      mRow = this.db.get('SELECT * FROM daily_mission_metrics WHERE user_id = ? AND date_key = ?', userId, today);
    }
    return safeJson(mRow?.metrics_json, {});
  }

  _saveDailyMetrics(userId, today, metrics) {
    this.db.run(
      `INSERT INTO daily_mission_metrics (user_id, date_key, metrics_json, updated_at)
       VALUES (?,?,?,?)
       ON CONFLICT(user_id, date_key) DO UPDATE SET metrics_json = excluded.metrics_json, updated_at = excluded.updated_at`,
      userId, today, JSON.stringify(metrics), nowIso()
    );
  }

  _ensureWeeklyRow(userId, weekKey = utcWeekKey()) {
    let wRow = this.db.get('SELECT * FROM weekly_missions WHERE user_id = ? AND week_key = ?', userId, weekKey);
    if (!wRow) {
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO weekly_missions (user_id, week_key, metrics_json, claimed_json, updated_at)
         VALUES (?,?,'{}','{}',?)`,
        userId, weekKey, now
      );
      wRow = this.db.get('SELECT * FROM weekly_missions WHERE user_id = ? AND week_key = ?', userId, weekKey);
    }
    return {
      weekKey,
      metrics: safeJson(wRow?.metrics_json, {}),
      claimed: safeJson(wRow?.claimed_json, {}),
    };
  }

  _saveWeeklyRow(userId, weekKey, metrics, claimed) {
    this.db.run(
      `INSERT INTO weekly_missions (user_id, week_key, metrics_json, claimed_json, updated_at)
       VALUES (?,?,?,?,?)
       ON CONFLICT(user_id, week_key) DO UPDATE SET metrics_json = excluded.metrics_json, claimed_json = excluded.claimed_json, updated_at = excluded.updated_at`,
      userId, weekKey, JSON.stringify(metrics), JSON.stringify(claimed), nowIso()
    );
  }

  _ensureProgression(userId) {
    let p = this.db.get('SELECT * FROM player_progression WHERE user_id = ?', userId);
    if (!p) {
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO player_progression
          (user_id, season_key, pass_xp, pass_premium, pass_free_claimed_json, pass_premium_claimed_json, story_state_json, ankh_shields, total_hard_clears, unlocked_auras_json, updated_at)
         VALUES (?,?,0,0,'{}','{}','{}',?,0,'[]',?)`,
        userId, ROYAL_PASS_CONFIG.seasonId, ROYAL_PASS_CONFIG.startingAnkhShields, now
      );
      p = this.db.get('SELECT * FROM player_progression WHERE user_id = ?', userId);
    }
    return p;
  }

  _metricValueFromRow(row, extraMetrics, metric) {
    const modes = safeJson(row.modes_json, {});
    if (metric === 'modes') return Object.keys(modes).length;
    if (metric === 'modesOrGuardian') {
      return Math.max(Object.keys(modes).length, Number(extraMetrics.guardianStages || 0));
    }
    if (metric === 'spins') return row.spins || 0;
    if (metric === 'bonuses') return row.bonuses || 0;
    if (metric === 'bigWins') return row.big_wins || 0;
    return Number(extraMetrics[metric] || 0);
  }

  _buildView(userId, row, scAllowed = true, preloaded = null) {
    const today = row.date_key;
    const weekKey = preloaded?.weekKey || utcWeekKey();
    const claimed = safeJson(row.claimed_json, {});
    const extraMetrics = preloaded?.extraMetrics || this._ensureDailyMetrics(userId, today);
    const weekly = preloaded?.weekly || this._ensureWeeklyRow(userId, weekKey);
    const prog = preloaded?.prog || this._ensureProgression(userId);
    const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
    const storyMetrics = storyState.metrics || {};
    const storyClaimed = storyState.claimed || {};
    const passFreeClaimed = safeJson(prog.pass_free_claimed_json, {});
    const passPremClaimed = safeJson(prog.pass_premium_claimed_json, {});
    const unlockedAuras = safeJson(prog.unlocked_auras_json, []);
    const gcOnly = Boolean(this.config.store?.entertainmentOnly || !scAllowed);
    const gsRow = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', userId);
    const dynastyTier = getDynastyTierForLevel(gsRow?.vip_level || 1);
    const ownedCosmetics = Array.isArray(storyState.cosmetics) ? storyState.cosmetics : [];
    const relicPrestigeRank = Number(storyState.relicPrestigeRank || 0);
    const overflowClaimed = Number(storyState.overflowClaimed || 0);

    // 1. Escalating 3-Tier Daily Decrees (preserving backward-compatible Tier I fields)
    const list = MISSIONS_CONFIG.missions.map((m) => {
      const tiers = (m.tiers || [
        { tier: 1, id: m.id, badge: 'BRONZE', title: m.title, desc: m.desc, metric: m.metric, target: m.target, reward: m.reward },
      ]).map((t, idx, arr) => {
        const prevClaimed = idx === 0 ? true : Boolean(claimed[arr[idx - 1].id]);
        const val = this._metricValueFromRow(row, extraMetrics, t.metric);
        return {
          ...t,
          reward: {
            gc: t.reward.gc || 0,
            sc: gcOnly ? 0 : (t.reward.sc || 0),
            passXp: t.reward.passXp || 0,
            shards: t.reward.shards || 0,
            shields: t.reward.shields || 0,
          },
          progress: Math.min(val, t.target),
          complete: val >= t.target,
          claimed: Boolean(claimed[t.id]),
          unlocked: prevClaimed,
          claimable: prevClaimed && val >= t.target && !claimed[t.id],
        };
      });

      const activeTier = tiers.find((t) => !t.claimed) || tiers[tiers.length - 1];
      const tier1 = tiers[0];
      return {
        ...m,
        // Keep Tier I top-level contract intact for existing tests & badges
        reward: tier1.reward,
        progress: activeTier.progress,
        target: activeTier.target,
        complete: activeTier.complete,
        claimed: tiers.every((t) => t.claimed),
        // Extended 3-tier fields
        activeTierId: activeTier.id,
        tier: activeTier.tier,
        maxTier: tiers.length,
        badge: activeTier.badge,
        activeTitle: activeTier.title,
        activeDesc: activeTier.desc,
        activeReward: activeTier.reward,
        claimable: activeTier.claimable,
        tier1Complete: tier1.complete,
        tier1Claimed: tier1.claimed,
        tiers,
      };
    });

    const allTier1Claimed = list.every((m) => m.tier1Claimed);
    const trioClaimed = Boolean(row.trio_claimed);

    // 2. Weekly Hardcore Grand Decrees (7-Day Reset)
    const weeklyList = WEEKLY_GRAND_DECREES.map((w) => {
      const val = Number(weekly.metrics[w.metric] || 0);
      const isClaimed = Boolean(weekly.claimed[w.id]);
      return {
        ...w,
        weekKey,
        reward: { ...w.reward, sc: gcOnly ? 0 : (w.reward.sc || 0) },
        progress: Math.min(val, w.target),
        complete: val >= w.target,
        claimed: isClaimed,
        claimable: val >= w.target && !isClaimed,
      };
    });

    // 3. Persistent Sequential 3-Step Story Questlines ("Pharaoh's Trials")
    const storyList = STORY_QUESTLINES.map((q) => {
      let currentStepIdx = 0;
      const steps = q.steps.map((s, idx) => {
        const prevDone = idx === 0 ? true : Boolean(storyClaimed[q.steps[idx - 1].id]);
        const isClaimed = Boolean(storyClaimed[s.id]);
        const rawVal = Number(storyMetrics[s.metric] || 0);
        const progress = Math.min(rawVal, s.target);
        const complete = prevDone && rawVal >= s.target;
        if (isClaimed) currentStepIdx = Math.min(q.steps.length - 1, idx + 1);
        return {
          ...s,
          progress,
          unlocked: prevDone,
          complete,
          claimed: isClaimed,
          claimable: prevDone && rawVal >= s.target && !isClaimed,
        };
      });
      const completedCount = steps.filter((s) => s.claimed).length;
      return {
        ...q,
        completedCount,
        allCompleted: completedCount === steps.length,
        activeStep: steps[currentStepIdx],
        steps,
      };
    });

    // 4. Pharaoh's Royal Pass (10-Tier Free + Premium Track)
    const passXp = Number(prog.pass_xp || 0);
    const isPremium = Boolean(prog.pass_premium);
    let currentPassTier = 0;
    const passTiers = ROYAL_PASS_CONFIG.tiers.map((t) => {
      const unlocked = passXp >= t.xpRequired;
      if (unlocked) currentPassTier = t.tier;
      const freeClaimed = Boolean(passFreeClaimed[String(t.tier)]);
      const premClaimed = Boolean(passPremClaimed[String(t.tier)]);
      return {
        ...t,
        unlocked,
        freeClaimed,
        freeClaimable: unlocked && !freeClaimed,
        premiumClaimed: premClaimed,
        premiumClaimable: unlocked && isPremium && !premClaimed,
      };
    });
    const nextTier = ROYAL_PASS_CONFIG.tiers.find((t) => passXp < t.xpRequired) || ROYAL_PASS_CONFIG.tiers[ROYAL_PASS_CONFIG.tiers.length - 1];

    const maxTierXp = ROYAL_PASS_CONFIG.tiers[ROYAL_PASS_CONFIG.tiers.length - 1].xpRequired;
    const overflowTotalEarned =
      passXp > maxTierXp
        ? Math.floor((passXp - maxTierXp) / SEASON_OVERFLOW_CONFIG.xpPerOverflowChest)
        : 0;
    const overflowClaimable = Math.max(0, overflowTotalEarned - overflowClaimed);

    const cosmeticsCatalog = COSMETIC_BOUTIQUE_CATALOG.map((item) => ({
      ...item,
      owned: ownedCosmetics.includes(item.id),
      tierUnlocked: dynastyTier.tier >= item.minDynastyTier,
    }));

    // Badge counter: total immediately claimable rewards across all tabs
    const claimableCount =
      list.filter((m) => m.claimable).length +
      (allTier1Claimed && !trioClaimed ? 1 : 0) +
      weeklyList.filter((w) => w.claimable).length +
      storyList.reduce((acc, q) => acc + q.steps.filter((s) => s.claimable).length, 0) +
      passTiers.reduce((acc, t) => acc + (t.freeClaimable ? 1 : 0) + (t.premiumClaimable ? 1 : 0), 0) +
      overflowClaimable;

    return {
      date: today,
      weekKey,
      list,
      trioReady: allTier1Claimed && !trioClaimed,
      trioClaimed,
      trioReward: {
        ...MISSIONS_CONFIG.trioReward,
        sc: gcOnly ? 0 : MISSIONS_CONFIG.trioReward.sc,
      },
      weekly: weeklyList,
      story: storyList,
      royalPass: {
        seasonId: prog.season_key || ROYAL_PASS_CONFIG.seasonId,
        seasonName: ROYAL_PASS_CONFIG.seasonName,
        passXp,
        currentTier: currentPassTier,
        maxTier: ROYAL_PASS_CONFIG.tiers.length,
        nextTierXp: nextTier.xpRequired,
        maxTierXp,
        isPremium,
        premiumCostGc: ROYAL_PASS_CONFIG.premiumCostGc,
        ankhShields: Number(prog.ankh_shields ?? ROYAL_PASS_CONFIG.startingAnkhShields),
        ankhShieldCostGc: ROYAL_PASS_CONFIG.ankhShieldCostGc,
        maxAnkhShields: ROYAL_PASS_CONFIG.maxAnkhShields,
        totalHardClears: Number(prog.total_hard_clears || 0),
        unlockedAuras: Array.isArray(unlockedAuras) ? unlockedAuras : [],
        overflowClaimed,
        overflowClaimable,
        overflowXpStep: SEASON_OVERFLOW_CONFIG.xpPerOverflowChest,
        overflowReward: SEASON_OVERFLOW_CONFIG.overflowReward,
        tiers: passTiers,
      },
      dynasty: {
        currentTier: dynastyTier,
        tiers: DYNASTY_TIERS,
        relicPrestigeRank,
        relicPrestigeConfig: RELIC_PRESTIGE_CONFIG,
        cosmetics: cosmeticsCatalog,
      },
      claimableCount,
      scRemainingToday: gcOnly ? 0 : Math.max(0, (SC_DAILY_CAP_CENTS - (row.sc_awarded_cents || 0)) / 100),
      entertainmentOnly: Boolean(this.config.store?.entertainmentOnly),
      scAllowed: Boolean(scAllowed),
    };
  }

  getState(userOrId, { geo = null } = {}) {
    const user = typeof userOrId === 'string' ? this.accounts.getUser(userOrId) : userOrId;
    const userId = user?.id || userOrId;
    const scAllowed = user ? this.accounts.getJurisdictionStatus(user, geo).scAllowed : !this.config.store?.entertainmentOnly;
    return this.db.tx(() => {
      const { row, comebackDue } = this._ensureRow(userId);
      return { view: this._buildView(userId, row, scAllowed), comebackDue };
    });
  }

  getAnkhShields(userId) {
    const prog = this._ensureProgression(userId);
    return Number(prog.ankh_shields || 0);
  }

  consumeAnkhShieldInTx(userId) {
    const prog = this._ensureProgression(userId);
    const current = Number(prog.ankh_shields || 0);
    if (current <= 0) return false;
    this.db.run(
      'UPDATE player_progression SET ankh_shields = ankh_shields - 1, updated_at = ? WHERE user_id = ? AND ankh_shields > 0',
      nowIso(), userId
    );
    return true;
  }

  _awardProgressionInTx(userId, { passXp = 0, shields = 0, aura = null, storyMetricUpdates = null } = {}) {
    const prog = this._ensureProgression(userId);
    const nextXp = Number(prog.pass_xp || 0) + Math.max(0, Math.round(passXp || 0));
    const nextShields = Math.min(
      ROYAL_PASS_CONFIG.maxAnkhShields,
      Number(prog.ankh_shields || 0) + Math.max(0, Math.round(shields || 0))
    );
    const auras = safeJson(prog.unlocked_auras_json, []);
    if (aura && !auras.includes(aura)) auras.push(aura);

    const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
    storyState.metrics = storyState.metrics || {};
    storyState.claimed = storyState.claimed || {};
    if (storyMetricUpdates) {
      for (const [k, delta] of Object.entries(storyMetricUpdates)) {
        storyState.metrics[k] = Number(storyState.metrics[k] || 0) + delta;
      }
    }

    this.db.run(
      `UPDATE player_progression
       SET pass_xp = ?, ankh_shields = ?, unlocked_auras_json = ?, story_state_json = ?, updated_at = ?
       WHERE user_id = ?`,
      nextXp, nextShields, JSON.stringify(auras), JSON.stringify(storyState), nowIso(), userId
    );
  }

  /** Called INSIDE SpinService.spin()'s atomic transaction. */
  recordSpinInTx(
    userId,
    {
      currency,
      winUnits = 0,
      betUnits = 0,
      bonusTriggered = false,
      scAllowed = true,
      winStreak = 0,
      expandedWildCount = 0,
      guardianStageAdvanced = false,
      anubisCharge = 0,
      bastetCharge = 0,
      dualApex = false,
      passXpBonusPct = 0,
    }
  ) {
    const today = utcDateKey();
    const weekKey = utcWeekKey();
    const { row } = this._ensureRow(userId, today);
    const modes = safeJson(row.modes_json, {});
    if (currency === 'GC' || currency === 'SC') modes[currency] = true;

    const spins = (row.spins || 0) + 1;
    const bonuses = (row.bonuses || 0) + (bonusTriggered ? 1 : 0);
    const winRatio = betUnits > 0 ? winUnits / betUnits : 0;
    const bigWins = (row.big_wins || 0) + (winRatio >= 10 ? 1 : 0);
    const now = nowIso();

    this.db.run(
      `UPDATE daily_missions SET spins = ?, bonuses = ?, big_wins = ?, modes_json = ?, last_visit = ?, updated_at = ?
       WHERE user_id = ? AND date_key = ?`,
      spins, bonuses, bigWins, JSON.stringify(modes), today, now, userId, today
    );

    // Extended daily metrics (tiers II & III) — only write when changed
    const extra = this._ensureDailyMetrics(userId, today);
    let extraDirty = false;
    if (winStreak > (extra.maxWinStreak || 0)) { extra.maxWinStreak = winStreak; extraDirty = true; }
    if (winRatio >= 15) { extra.megaWins15 = (extra.megaWins15 || 0) + 1; extraDirty = true; }
    if (winRatio >= 30) { extra.megaWins30 = (extra.megaWins30 || 0) + 1; extraDirty = true; }
    if (guardianStageAdvanced) { extra.guardianStages = (extra.guardianStages || 0) + 1; extraDirty = true; }
    if ((dualApex || (anubisCharge >= 4 && bastetCharge >= 4)) && !extra.dualApexReached) { extra.dualApexReached = 1; extraDirty = true; }
    if (extraDirty) this._saveDailyMetrics(userId, today, extra);

    // Weekly Grand Decrees
    const weekly = this._ensureWeeklyRow(userId, weekKey);
    weekly.metrics.weeklySpins = (weekly.metrics.weeklySpins || 0) + 1;
    if (bonusTriggered) weekly.metrics.weeklyBonuses = (weekly.metrics.weeklyBonuses || 0) + 1;
    if (winRatio >= 50) weekly.metrics.weeklyApexFeats = (weekly.metrics.weeklyApexFeats || 0) + 1;
    this._saveWeeklyRow(userId, weekKey, weekly.metrics, weekly.claimed);

    // Persistent 3-Step Story Quests + passive Pass XP on wins
    const prog = this._ensureProgression(userId);
    const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
    const sm = (storyState.metrics = storyState.metrics || {});
    if (anubisCharge >= 1) sm.anubisAwakened = Math.max(sm.anubisAwakened || 0, 1);
    if (bastetCharge >= 1) sm.bastetAwakened = Math.max(sm.bastetAwakened || 0, 1);
    if (expandedWildCount > 0) sm.expandingWilds = (sm.expandingWilds || 0) + expandedWildCount;
    if (winRatio >= 25) sm.wins25x = (sm.wins25x || 0) + 1;
    if (winStreak === 3) sm.streaks3xCount = (sm.streaks3xCount || 0) + 1;
    if (winRatio >= 50) sm.sovereignFeats = (sm.sovereignFeats || 0) + 1;

    // Calibrated 30-day seasonal Pass XP trickle (+3 spin / +7 win, boosted by Dynasty Tier synergy)
    const baseSpinPassXp = winUnits > 0 ? 7 : 3;
    const spinPassXp = Math.max(1, Math.round(baseSpinPassXp * (1 + Math.max(0, passXpBonusPct) / 100)));
    const nextPassXp = Number(prog.pass_xp || 0) + spinPassXp;
    const storyJsonStr = JSON.stringify(storyState);
    this.db.run(
      'UPDATE player_progression SET pass_xp = ?, story_state_json = ?, updated_at = ? WHERE user_id = ?',
      nextPassXp, storyJsonStr, now, userId
    );

    const updatedRow = { ...row, spins, bonuses, big_wins: bigWins, modes_json: JSON.stringify(modes), last_visit: today, updated_at: now };
    const updatedProg = { ...prog, pass_xp: nextPassXp, story_state_json: storyJsonStr, updated_at: now };
    return this._buildView(userId, updatedRow, scAllowed, {
      weekKey,
      extraMetrics: extra,
      weekly,
      prog: updatedProg,
    });
  }

  /** Called INSIDE SpinService bonus completion transactions to record tactical hard-mode mastery. */
  recordBonusCompletionInTx(
    userId,
    {
      hardClear = false,
      overloadBossCleared = false,
      vaultFloor3Cleared = false,
      ascensionGate6Cleared = false,
      winRatio = 0,
      scAllowed = true,
    } = {}
  ) {
    const today = utcDateKey();
    const weekKey = utcWeekKey();
    const { row } = this._ensureRow(userId, today);
    const extra = this._ensureDailyMetrics(userId, today);
    const weekly = this._ensureWeeklyRow(userId, weekKey);
    const prog = this._ensureProgression(userId);
    const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
    const sm = (storyState.metrics = storyState.metrics || {});

    let bonusPassXp = 35;
    if (hardClear) {
      extra.hardBonusClears = (extra.hardBonusClears || 0) + 1;
      weekly.metrics.weeklyApexFeats = (weekly.metrics.weeklyApexFeats || 0) + 1;
      sm.hardBonusClears = (sm.hardBonusClears || 0) + 1;
      bonusPassXp += 90;
    }
    if (overloadBossCleared) {
      sm.overloadBossClears = (sm.overloadBossClears || 0) + 1;
    }
    if (vaultFloor3Cleared || ascensionGate6Cleared || winRatio >= 50) {
      sm.sovereignFeats = (sm.sovereignFeats || 0) + 1;
    }

    this._saveDailyMetrics(userId, today, extra);
    this._saveWeeklyRow(userId, weekKey, weekly.metrics, weekly.claimed);
    this.db.run(
      `UPDATE player_progression
       SET pass_xp = pass_xp + ?, total_hard_clears = total_hard_clears + ?, story_state_json = ?, updated_at = ?
       WHERE user_id = ?`,
      bonusPassXp, hardClear ? 1 : 0, JSON.stringify(storyState), nowIso(), userId
    );

    const updated = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', userId, today);
    return this._buildView(userId, updated, scAllowed);
  }

  /**
   * Unified server-authoritative claim endpoint supporting:
   *  - Daily Decree tiers (`{ missionId }`) — supports Tier I (`spin_50`), Tier II (`spin_50_t2`), Tier III (`spin_50_t3`)
   *  - Daily Triumvirate bonus (`{ trio: true }`)
   *  - Weekly Grand Decrees (`{ weeklyId }`)
   *  - Story Quest steps (`{ storyStepId }`)
   *  - Royal Pass Free / Premium tiers (`{ passTier, track: 'free' | 'premium' }`)
   */
  claim(
    user,
    { missionId = null, trio = false, weeklyId = null, storyStepId = null, passTier = null, track = 'free' } = {},
    { geo = null } = {}
  ) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const today = utcDateKey();
    const weekKey = utcWeekKey();
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
    const gcOnly = Boolean(this.config.store?.entertainmentOnly || !scAllowed);

    return this.db.tx(() => {
      const { row } = this._ensureRow(user.id, today);
      const claimed = safeJson(row.claimed_json, {});
      const view = this._buildView(user.id, row, scAllowed);
      const now = nowIso();

      let rewardGc = 0;
      let rewardScCents = 0;
      let rewardShards = 0;
      let rewardPassXp = 0;
      let rewardShields = 0;
      let rewardAura = null;
      let claimKey = '';
      let refId = '';
      let storyMetricUpdates = null;

      if (trio) {
        if (view.trioClaimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Triumvirate bonus already claimed today.');
        if (!view.trioReady) throw bad('NOT_COMPLETE', 'Complete and claim all Tier I daily decrees first.');
        rewardGc = Math.round(MISSIONS_CONFIG.trioReward.gc || 0);
        rewardScCents = gcOnly ? 0 : Math.round((MISSIONS_CONFIG.trioReward.sc || 0) * 100);
        rewardShards = MISSIONS_CONFIG.trioReward.shards || 0;
        rewardPassXp = MISSIONS_CONFIG.trioReward.passXp || 0;
        rewardShields = MISSIONS_CONFIG.trioReward.shields || 0;
        if (rewardScCents > 0 && (row.sc_awarded_cents || 0) + rewardScCents > SC_DAILY_CAP_CENTS) {
          throw new AppError(409, 'SC_CAP_REACHED', 'Daily mission SC limit reached.');
        }
        claimKey = `mission:${user.id}:${today}:trio`;
        refId = 'trio';
        this.db.run(
          'UPDATE daily_missions SET trio_claimed = 1, sc_awarded_cents = sc_awarded_cents + ?, updated_at = ? WHERE user_id = ? AND date_key = ?',
          rewardScCents, now, user.id, today
        );
      } else if (weeklyId) {
        const w = view.weekly.find((x) => x.id === weeklyId);
        if (!w) throw bad('UNKNOWN_MISSION', 'Unknown weekly grand decree.');
        if (w.claimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Weekly grand decree already claimed.');
        if (!w.complete) throw bad('NOT_COMPLETE', 'Weekly grand decree is not complete yet.');
        rewardGc = Math.round(w.reward.gc || 0);
        rewardShards = w.reward.shards || 0;
        rewardPassXp = w.reward.passXp || 0;
        rewardShields = w.reward.shields || 0;
        const wkRow = this._ensureWeeklyRow(user.id, weekKey);
        wkRow.claimed[w.id] = true;
        this._saveWeeklyRow(user.id, weekKey, wkRow.metrics, wkRow.claimed);
        claimKey = `weekly:${user.id}:${weekKey}:${w.id}`;
        refId = w.id;
      } else if (storyStepId) {
        let foundStep = null;
        for (const q of view.story) {
          const hit = q.steps.find((s) => s.id === storyStepId);
          if (hit) { foundStep = hit; break; }
        }
        if (!foundStep) throw bad('UNKNOWN_MISSION', 'Unknown Pharaoh Trial step.');
        if (foundStep.claimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Trial step already claimed.');
        if (!foundStep.unlocked) throw bad('STEP_LOCKED', 'Complete and claim the previous Trial step first.');
        if (!foundStep.complete) throw bad('NOT_COMPLETE', 'Trial step objective is not complete yet.');
        rewardGc = Math.round(foundStep.reward.gc || 0);
        rewardShards = foundStep.reward.shards || 0;
        rewardPassXp = foundStep.reward.passXp || 0;
        rewardShields = foundStep.reward.shields || 0;
        const prog = this._ensureProgression(user.id);
        const st = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
        st.claimed = { ...(st.claimed || {}), [foundStep.id]: true };
        this.db.run(
          'UPDATE player_progression SET story_state_json = ?, updated_at = ? WHERE user_id = ?',
          JSON.stringify(st), now, user.id
        );
        claimKey = `story:${user.id}:${foundStep.id}`;
        refId = foundStep.id;
      } else if (passTier !== null && passTier !== undefined) {
        const tNum = Number(passTier) | 0;
        const t = view.royalPass.tiers.find((x) => x.tier === tNum);
        if (!t) throw bad('UNKNOWN_TIER', 'Unknown Royal Pass tier.');
        if (!t.unlocked) throw bad('NOT_COMPLETE', 'Earn more Pass XP to unlock this tier.');
        const isPremTrack = track === 'premium';
        if (isPremTrack) {
          if (!view.royalPass.isPremium) throw new AppError(403, 'ROYAL_PASS_REQUIRED', 'Unlock Pharaoh Royal Pass first.');
          if (t.premiumClaimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Premium Royal Pass tier already claimed.');
          rewardGc = Math.round(t.premium.gc || 0);
          rewardShards = t.premium.shards || 0;
          rewardShields = t.premium.shields || 0;
          rewardAura = t.premium.aura || null;
          const prog = this._ensureProgression(user.id);
          const pc = safeJson(prog.pass_premium_claimed_json, {});
          pc[String(tNum)] = true;
          this.db.run(
            'UPDATE player_progression SET pass_premium_claimed_json = ?, updated_at = ? WHERE user_id = ?',
            JSON.stringify(pc), now, user.id
          );
          claimKey = `pass:${user.id}:${view.royalPass.seasonId}:prem:${tNum}`;
          refId = `pass_prem_${tNum}`;
        } else {
          if (t.freeClaimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Free Royal Pass tier already claimed.');
          rewardGc = Math.round(t.free.gc || 0);
          rewardShards = t.free.shards || 0;
          rewardShields = t.free.shields || 0;
          const prog = this._ensureProgression(user.id);
          const fc = safeJson(prog.pass_free_claimed_json, {});
          fc[String(tNum)] = true;
          this.db.run(
            'UPDATE player_progression SET pass_free_claimed_json = ?, updated_at = ? WHERE user_id = ?',
            JSON.stringify(fc), now, user.id
          );
          claimKey = `pass:${user.id}:${view.royalPass.seasonId}:free:${tNum}`;
          refId = `pass_free_${tNum}`;
        }
      } else {
        const hit = findTierById(missionId);
        if (!hit) throw bad('UNKNOWN_MISSION', 'Unknown mission.');
        const parentView = view.list.find((x) => x.id === hit.mission.id);
        const tierView = parentView?.tiers?.find((t) => t.id === hit.tier.id);
        if (!tierView) throw bad('UNKNOWN_MISSION', 'Unknown mission tier.');
        if (tierView.claimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Mission already claimed today.');
        if (!tierView.unlocked) throw bad('TIER_LOCKED', 'Claim the previous tier of this decree first.');
        if (!tierView.complete) throw bad('NOT_COMPLETE', 'Mission is not complete yet.');

        rewardGc = Math.round(tierView.reward.gc || 0);
        rewardScCents = gcOnly ? 0 : Math.round((tierView.reward.sc || 0) * 100);
        rewardShards = tierView.reward.shards || 0;
        rewardPassXp = tierView.reward.passXp || 0;
        rewardShields = tierView.reward.shields || 0;
        if (rewardScCents > 0 && (row.sc_awarded_cents || 0) + rewardScCents > SC_DAILY_CAP_CENTS) {
          throw new AppError(409, 'SC_CAP_REACHED', 'Daily mission SC limit reached.');
        }
        claimed[tierView.id] = true;
        claimKey = `mission:${user.id}:${today}:${tierView.id}`;
        refId = tierView.id;
        storyMetricUpdates = { dailyTiersClaimed: 1 };
        this.db.run(
          'UPDATE daily_missions SET claimed_json = ?, sc_awarded_cents = sc_awarded_cents + ?, updated_at = ? WHERE user_id = ? AND date_key = ?',
          JSON.stringify(claimed), rewardScCents, now, user.id, today
        );
      }

      if (rewardGc > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'MISSION_GC',
          currency: 'GC',
          amount: rewardGc,
          idempotencyKey: `${claimKey}:GC`,
          refType: 'mission',
          refId,
        });
      }
      if (rewardScCents > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'MISSION_SC',
          currency: 'SC',
          amount: rewardScCents,
          unplayedDelta: rewardScCents,
          idempotencyKey: `${claimKey}:SC`,
          refType: 'mission',
          refId,
        });
      }

      if (rewardPassXp > 0 || rewardShields > 0 || rewardAura || storyMetricUpdates) {
        this._awardProgressionInTx(user.id, {
          passXp: rewardPassXp,
          shields: rewardShields,
          aura: rewardAura,
          storyMetricUpdates,
        });
      }

      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'MISSION_CLAIMED',
        targetType: 'mission',
        targetId: refId,
        details: { date: today, gc: rewardGc, sc: rewardScCents / 100, shards: rewardShards, passXp: rewardPassXp, shields: rewardShields, aura: rewardAura },
      });

      const updated = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', user.id, today);
      return {
        reward: {
          gc: rewardGc,
          sc: rewardScCents / 100,
          shards: rewardShards,
          passXp: rewardPassXp,
          shields: rewardShields,
          aura: rewardAura,
        },
        view: this._buildView(user.id, updated, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Sweepstakes-compliant Royal Pass Premium unlock (strictly Gold Coins GC — never touches SC).
   * Unlocks the 10-tier Premium Track (exclusive Guardian Auras, bonus GC, Sacred Shards, and Ankh Shields).
   */
  upgradeRoyalPass(user, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;

    return this.db.tx(() => {
      const prog = this._ensureProgression(user.id);
      if (prog.pass_premium) {
        throw new AppError(409, 'ALREADY_UNLOCKED', "Pharaoh's Royal Pass is already unlocked for this season.");
      }
      const costGc = ROYAL_PASS_CONFIG.premiumCostGc;
      const seasonId = prog.season_key || ROYAL_PASS_CONFIG.seasonId;
      this.ledger.post({
        userId: user.id,
        type: 'ROYAL_PASS_GC',
        currency: 'GC',
        amount: -costGc,
        idempotencyKey: `royalpass:${user.id}:${seasonId}`,
        refType: 'royal_pass',
        refId: seasonId,
        metadata: { seasonName: ROYAL_PASS_CONFIG.seasonName },
      });
      // Instant welcome perk: +2 Ankh Shields + 100 bonus Pass XP
      const nextShields = Math.min(ROYAL_PASS_CONFIG.maxAnkhShields, Number(prog.ankh_shields || 0) + 2);
      this.db.run(
        'UPDATE player_progression SET pass_premium = 1, pass_xp = pass_xp + 100, ankh_shields = ?, updated_at = ? WHERE user_id = ?',
        nextShields, nowIso(), user.id
      );
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'ROYAL_PASS_UNLOCKED',
        targetType: 'royal_pass',
        targetId: seasonId,
        details: { costGc, bonusShields: 2, bonusPassXp: 100 },
      });
      const { row } = this._ensureRow(user.id);
      return {
        unlocked: true,
        costGc,
        view: this._buildView(user.id, row, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Sweepstakes-compliant tactical utility refill: buy +1 Ankh Shield using Gold Coins (GC only).
   * Used inside 3-Floor Relic Vault or Ascension of Ra to block traps/storms.
   */
  buyAnkhShield(user, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;

    return this.db.tx(() => {
      const prog = this._ensureProgression(user.id);
      const current = Number(prog.ankh_shields || 0);
      if (current >= ROYAL_PASS_CONFIG.maxAnkhShields) {
        throw new AppError(409, 'MAX_SHIELDS', `You already hold the maximum ${ROYAL_PASS_CONFIG.maxAnkhShields} Ankh Shields.`);
      }
      const costGc = ROYAL_PASS_CONFIG.ankhShieldCostGc;
      const now = nowIso();
      this.ledger.post({
        userId: user.id,
        type: 'ANKH_SHIELD_GC',
        currency: 'GC',
        amount: -costGc,
        idempotencyKey: `shield:${user.id}:${now}:${current}`,
        refType: 'ankh_shield',
        refId: `count_${current + 1}`,
      });
      this.db.run(
        'UPDATE player_progression SET ankh_shields = ankh_shields + 1, updated_at = ? WHERE user_id = ?',
        now, user.id
      );
      const { row } = this._ensureRow(user.id);
      return {
        purchased: true,
        costGc,
        ankhShields: current + 1,
        view: this._buildView(user.id, row, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Sweepstakes-compliant Optional Cosmetic & Prestige Boutique unlock (GC only — never alters odds or SC).
   * Absorbs excess late-game GC cleanly while granting permanent Auras, Frames & Dynasty Titles.
   */
  unlockCosmetic(user, cosmeticId, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
    const item = COSMETIC_BOUTIQUE_CATALOG.find((c) => c.id === cosmeticId);
    if (!item) throw bad('UNKNOWN_COSMETIC', 'Unknown Royal Boutique cosmetic.');

    return this.db.tx(() => {
      const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', user.id);
      const tier = getDynastyTierForLevel(gs?.vip_level || 1);
      if (tier.tier < item.minDynastyTier) {
        throw new AppError(
          403,
          'TIER_REQUIRED',
          `Reach Dynasty Tier ${item.minDynastyTier} (${DYNASTY_TIERS[item.minDynastyTier - 1]?.name}) to unlock ${item.name}.`
        );
      }
      const prog = this._ensureProgression(user.id);
      const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
      const owned = Array.isArray(storyState.cosmetics) ? [...storyState.cosmetics] : [];
      if (owned.includes(item.id)) {
        throw new AppError(409, 'ALREADY_OWNED', `${item.name} is already unlocked.`);
      }

      const now = nowIso();
      this.ledger.post({
        userId: user.id,
        type: 'COSMETIC_GC',
        currency: 'GC',
        amount: -item.costGc,
        idempotencyKey: `cosmetic:${user.id}:${item.id}`,
        refType: 'cosmetic',
        refId: item.id,
        metadata: { name: item.name, category: item.category, minDynastyTier: item.minDynastyTier },
      });

      owned.push(item.id);
      storyState.cosmetics = owned;
      const auras = safeJson(prog.unlocked_auras_json, []);
      if (item.auraId && !auras.includes(item.auraId)) auras.push(item.auraId);

      this.db.run(
        'UPDATE player_progression SET story_state_json = ?, unlocked_auras_json = ?, updated_at = ? WHERE user_id = ?',
        JSON.stringify(storyState), JSON.stringify(auras), now, user.id
      );
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'COSMETIC_UNLOCKED',
        targetType: 'cosmetic',
        targetId: item.id,
        details: { costGc: item.costGc, auraId: item.auraId || null },
      });

      const { row } = this._ensureRow(user.id);
      return {
        unlocked: true,
        cosmetic: item,
        costGc: item.costGc,
        view: this._buildView(user.id, row, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Sweepstakes-compliant Relic Album Prestige Ascension (GC-only prestige sink after completing Relic Album).
   * Awards permanent Prestige Star (★1..★10) and +250 Seasonal Pass XP.
   */
  ascendRelicPrestige(user, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;

    return this.db.tx(() => {
      const prog = this._ensureProgression(user.id);
      const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
      const currentRank = Number(storyState.relicPrestigeRank || 0);
      if (currentRank >= RELIC_PRESTIGE_CONFIG.maxPrestigeRank) {
        throw new AppError(409, 'MAX_PRESTIGE', `Maximum Relic Prestige ★${RELIC_PRESTIGE_CONFIG.maxPrestigeRank} already reached.`);
      }
      const nextRank = currentRank + 1;
      const costGc = RELIC_PRESTIGE_CONFIG.gcCost;
      const now = nowIso();

      this.ledger.post({
        userId: user.id,
        type: 'RELIC_PRESTIGE_GC',
        currency: 'GC',
        amount: -costGc,
        idempotencyKey: `relic_prestige:${user.id}:rank_${nextRank}`,
        refType: 'relic_prestige',
        refId: `rank_${nextRank}`,
        metadata: { prestigeRank: nextRank },
      });

      storyState.relicPrestigeRank = nextRank;
      this.db.run(
        'UPDATE player_progression SET pass_xp = pass_xp + ?, story_state_json = ?, updated_at = ? WHERE user_id = ?',
        RELIC_PRESTIGE_CONFIG.rewardPassXp, JSON.stringify(storyState), now, user.id
      );
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'RELIC_PRESTIGE_ASCENDED',
        targetType: 'relic_prestige',
        targetId: `rank_${nextRank}`,
        details: { costGc, nextRank, rewardPassXp: RELIC_PRESTIGE_CONFIG.rewardPassXp },
      });

      const { row } = this._ensureRow(user.id);
      return {
        ascended: true,
        prestigeRank: nextRank,
        costGc,
        rewardPassXp: RELIC_PRESTIGE_CONFIG.rewardPassXp,
        view: this._buildView(user.id, row, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Claims a repeatable Seasonal Overflow Chest once the player surpasses Tier 15 of Pharaoh's Royal Pass.
   */
  claimOverflowChest(user, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;

    return this.db.tx(() => {
      const { row } = this._ensureRow(user.id);
      const view = this._buildView(user.id, row, scAllowed);
      if ((view.royalPass.overflowClaimable || 0) <= 0) {
        throw bad('NO_OVERFLOW_CHEST', 'Earn more Pass XP beyond Tier 15 to unlock an Overflow Chest.');
      }
      const prog = this._ensureProgression(user.id);
      const storyState = safeJson(prog.story_state_json, { metrics: {}, claimed: {} });
      const nextClaimIdx = Number(storyState.overflowClaimed || 0) + 1;
      const reward = SEASON_OVERFLOW_CONFIG.overflowReward;
      const seasonId = prog.season_key || ROYAL_PASS_CONFIG.seasonId;
      const now = nowIso();

      if (reward.gc > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'OVERFLOW_CHEST_GC',
          currency: 'GC',
          amount: reward.gc,
          idempotencyKey: `overflow:${user.id}:${seasonId}:${nextClaimIdx}:GC`,
          refType: 'overflow_chest',
          refId: `${seasonId}_${nextClaimIdx}`,
        });
      }

      storyState.overflowClaimed = nextClaimIdx;
      this.db.run(
        'UPDATE player_progression SET story_state_json = ?, updated_at = ? WHERE user_id = ?',
        JSON.stringify(storyState), now, user.id
      );
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'OVERFLOW_CHEST_CLAIMED',
        targetType: 'overflow_chest',
        targetId: `${seasonId}_${nextClaimIdx}`,
        details: { gc: reward.gc, shards: reward.shards, claimIndex: nextClaimIdx },
      });

      return {
        claimed: true,
        claimIndex: nextClaimIdx,
        reward: { gc: reward.gc, sc: 0, shards: reward.shards, shields: reward.shields || 0 },
        view: this._buildView(user.id, row, scAllowed),
        balance: this.accounts.balance(user.id),
      };
    });
  }
}
