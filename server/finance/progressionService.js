import crypto from 'node:crypto';
import {
  ACHIEVEMENT_BY_ID,
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENTS_CATALOG,
  AVATAR_OPTIONS,
  COSMETIC_BY_ID,
  COSMETICS_CATALOG,
  ONBOARDING_MODULES,
} from '../../src/config/retentionEcosystemConfig.js';
import {
  RELIC_ALBUM_CONFIG,
  RELIC_BY_ID,
} from '../../src/retention/relicAlbum.js';
import {
  buildDynastyVipView,
  getDynastyTierForLevel,
} from '../../src/config/economyConfig.js';
import { bad, conflict, notFound, nowIso } from './ledger.js';

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function makeFriendCode(userId) {
  const hash = crypto.createHash('sha256').update(`friend:${userId}`).digest('hex').slice(0, 6).toUpperCase();
  return `RWD-${hash}`;
}

function sanitizeAlias(raw, fallback = 'TempleGuest') {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : fallback;
}

const COLLECTION_SET_REWARDS = {
  sands_of_dynasty: { gc: 1500, xp: 250, shards: 30, cosmeticId: 'frame_scarab_gilded' },
  trials_of_guardians: { gc: 2500, xp: 400, shards: 50, cosmeticId: 'theme_sapphire_duat' },
  crown_sovereign: { gc: 4000, xp: 600, shards: 80, cosmeticId: 'theme_solar_eclipse' },
  full_album: { gc: 6000, xp: 1000, shards: 150, cosmeticId: 'theme_amethyst_velvet' },
};

/**
 * Unified Server-Authoritative Player Progression, Achievements,
 * Equippable Cosmetics, Profile & Collection Album Service (`ProgressionService`).
 *
 * - Supports progression through BOTH wagering gameplay AND non-wagering participation
 *   (onboarding, profile customization, daily visits, provably-fair checks, RG limits,
 *   friends, cosmetic gifts, community cheers, and feedback).
 * - All reward payouts route strictly through `RewardService` -> double-entry `Ledger`.
 */
export class ProgressionService {
  constructor({ db, ledger, accounts, rewards, audit, config }) {
    Object.assign(this, { db, ledger, accounts, rewards, audit, config });
  }

  _getAdminAchievementOverrides() {
    const row = this.db.get("SELECT value_json FROM admin_config WHERE key = 'achievements.overrides'");
    return safeJson(row?.value_json, {});
  }

  _getAdminCosmeticOverrides() {
    const row = this.db.get("SELECT value_json FROM admin_config WHERE key = 'cosmetics.overrides'");
    return safeJson(row?.value_json, {});
  }

  getCosmeticsCatalog() {
    const overrides = this._getAdminCosmeticOverrides();
    return COSMETICS_CATALOG.map((c) => {
      const ov = overrides[c.id];
      if (!ov) return { ...c, enabled: true };
      return {
        ...c,
        costGc: ov.costGc !== undefined ? Math.max(0, Math.floor(Number(ov.costGc) || 0)) : c.costGc,
        enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : true,
      };
    });
  }

  getAchievementsCatalog() {
    const overrides = this._getAdminAchievementOverrides();
    return ACHIEVEMENTS_CATALOG.map((a) => {
      const ov = overrides[a.id];
      if (!ov) return { ...a, enabled: true };
      return {
        ...a,
        target: ov.target !== undefined ? Math.max(1, Math.floor(Number(ov.target) || a.target)) : a.target,
        reward: {
          ...a.reward,
          gc: ov.rewardGc !== undefined ? Math.max(0, Math.floor(Number(ov.rewardGc) || 0)) : a.reward.gc,
          xp: ov.rewardXp !== undefined ? Math.max(0, Math.floor(Number(ov.rewardXp) || 0)) : a.reward.xp,
        },
        enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : true,
      };
    });
  }

  ensureProfile(user) {
    const userId = typeof user === 'string' ? user : user.id;
    let row = this.db.get('SELECT * FROM player_profiles WHERE user_id = ?', userId);
    if (!row) {
      const userObj = typeof user === 'string' ? this.accounts.getUser(userId) : user;
      const alias = sanitizeAlias(userObj?.name || 'PharaohGuest', `Player_${userId.slice(-4)}`);
      const friendCode = makeFriendCode(userId);
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO player_profiles
          (user_id, display_alias, friend_code, avatar, motto, equipped_theme, equipped_aura, equipped_frame, owned_cosmetics_json,
           profile_visibility, show_on_leaderboards, allow_friend_requests, allow_cosmetic_gifts, analytics_opt_in,
           onboarding_completed, tutorial_steps_json, participation_xp, updated_at)
         VALUES (?,?,?,'👑','','theme_royal_gold','default','frame_classic','["theme_royal_gold","frame_classic"]',
                 'public',1,1,1,1,0,'{}',0,?)`,
        userId, alias, friendCode, now
      );
      row = this.db.get('SELECT * FROM player_profiles WHERE user_id = ?', userId);
    }
    const now = nowIso();
    this.db.run(
      `INSERT OR IGNORE INTO player_game_state
        (user_id, bonus_meter, anubis_charge, bastet_charge, next_guardian, vip_xp, vip_level, total_spins, total_wins, daily_streak, last_daily_date, updated_at)
       VALUES (?,0,0,0,'anubis',0,1,0,0,0,NULL,?)`,
      userId, now
    );
    this.db.run(
      `INSERT OR IGNORE INTO player_collection_wallets
        (user_id, shards, completed_sets_json, claimed_sets_json, album_claimed, updated_at)
       VALUES (?,0,'[]','[]',0,?)`,
      userId, now
    );
    return row;
  }

  /**
   * Advances every achievement bound to `metric` inside the current or new transaction.
   * mode='inc' increments progress; mode='max' sets progress = max(progress, value).
   */
  recordAchievementMetric(userId, metric, value = 1, { mode = 'inc' } = {}) {
    const num = Math.max(0, Math.floor(Number(value) || 0));
    if (num <= 0) return [];
    const catalog = this.getAchievementsCatalog().filter((a) => a.enabled && a.metric === metric);
    if (!catalog.length) return [];

    const now = nowIso();
    const newlyCompleted = [];
    for (const ach of catalog) {
      const existing = this.db.get(
        'SELECT progress, completed_at, claimed_at FROM player_achievements WHERE user_id = ? AND achievement_id = ?',
        userId, ach.id
      );
      const prev = existing?.progress || 0;
      const next = mode === 'max' ? Math.max(prev, num) : prev + num;
      const capped = Math.min(next, ach.target);
      const alreadyDone = Boolean(existing?.completed_at);
      const completedAt = alreadyDone ? existing.completed_at : capped >= ach.target ? now : null;

      this.db.run(
        `INSERT INTO player_achievements (user_id, achievement_id, progress, completed_at, claimed_at, updated_at)
         VALUES (?,?,?,?,NULL,?)
         ON CONFLICT(user_id, achievement_id) DO UPDATE SET
          progress = excluded.progress,
          completed_at = COALESCE(player_achievements.completed_at, excluded.completed_at),
          updated_at = excluded.updated_at`,
        userId, ach.id, capped, completedAt, now
      );
      if (!alreadyDone && completedAt) {
        newlyCompleted.push({ id: ach.id, title: ach.title, category: ach.category, reward: ach.reward });
      }
    }
    return newlyCompleted;
  }

  getAchievementsView(userId) {
    const rows = this.db.all('SELECT * FROM player_achievements WHERE user_id = ?', userId);
    const byId = new Map(rows.map((r) => [r.achievement_id, r]));
    const catalog = this.getAchievementsCatalog().filter((a) => a.enabled);

    const list = catalog.map((a) => {
      const r = byId.get(a.id);
      const progress = Math.min(a.target, r?.progress || 0);
      const completed = Boolean(r?.completed_at) || progress >= a.target;
      const claimed = Boolean(r?.claimed_at);
      return {
        ...a,
        progress,
        completed,
        claimed,
        claimable: completed && !claimed,
        completedAt: r?.completed_at || null,
        claimedAt: r?.claimed_at || null,
      };
    });

    return {
      categories: ACHIEVEMENT_CATEGORIES,
      achievements: list,
      summary: {
        total: list.length,
        completed: list.filter((a) => a.completed).length,
        claimed: list.filter((a) => a.claimed).length,
        claimable: list.filter((a) => a.claimable).length,
        nonWageringCount: list.filter((a) => a.nonWagering).length,
      },
    };
  }

  claimAchievement(user, achievementId, { geo = null } = {}) {
    const id = String(achievementId || '').trim();
    const catalog = this.getAchievementsCatalog();
    const ach = catalog.find((a) => a.id === id);
    if (!ach || !ach.enabled) throw notFound('UNKNOWN_ACHIEVEMENT', 'Achievement not found.');

    return this.db.tx(() => {
      this.ensureProfile(user);
      const row = this.db.get(
        'SELECT * FROM player_achievements WHERE user_id = ? AND achievement_id = ?',
        user.id, id
      );
      if (!row || (!row.completed_at && row.progress < ach.target)) {
        throw bad('ACHIEVEMENT_INCOMPLETE', 'Achievement requirements have not been reached yet.');
      }
      if (row.claimed_at) {
        throw conflict('REWARD_ALREADY_CLAIMED', 'Achievement reward already claimed.');
      }

      const grantRes = this.rewards.grantRewardInTx(
        user,
        {
          rewardType: 'achievement',
          rewardKey: ach.id,
          periodKey: 'once',
          gcAmount: ach.reward.gc || 0,
          scCents: 0,
          xpAmount: ach.reward.xp || 0,
          shardsAmount: ach.reward.shards || 0,
          cosmeticId: ach.reward.cosmeticId || null,
          nonWagering: Boolean(ach.nonWagering),
          ruleSummary: `Achievement Completed: ${ach.title} (${ach.category})`,
          metadata: { achievementId: ach.id, category: ach.category },
        },
        { geo, throwOnDuplicate: true }
      );

      this.db.run(
        'UPDATE player_achievements SET claimed_at = ?, updated_at = ? WHERE user_id = ? AND achievement_id = ?',
        nowIso(), nowIso(), user.id, id
      );

      return {
        ...grantRes,
        achievement: ach,
        achievements: this.getAchievementsView(user.id),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Server-synced Relic Collection Album (replaces client-only vulnerability & enables
   * cross-device persistence + authoritative set completion rewards).
   */
  recordSpinCollectionInTx(userId, spinMeta = {}) {
    this.ensureProfile(userId);
    const now = nowIso();
    const wallet = this.db.get('SELECT * FROM player_collection_wallets WHERE user_id = ?', userId);
    const existingRows = this.db.all(
      "SELECT item_id, count FROM player_collections WHERE user_id = ? AND collection_id = 'relic_album'",
      userId
    );
    const ownedMap = new Map(existingRows.map((r) => [r.item_id, r.count]));
    const gs = this.db.get('SELECT total_spins, vip_level FROM player_game_state WHERE user_id = ?', userId);
    const totalSpins = gs?.total_spins || 0;

    // Base shard participation gain on every spin
    let shardsGain = RELIC_ALBUM_CONFIG.spinShardBase || 6;
    if (spinMeta.isNetWin) shardsGain += 4;
    if (spinMeta.bonusTriggered) shardsGain += 15;

    // Deterministic milestone relic discovery (transparent, never alters spin RNG)
    const candidates = [];
    if (totalSpins >= 5 && !ownedMap.has('emerald_scarab')) candidates.push('emerald_scarab');
    if (totalSpins >= 15 && !ownedMap.has('amethyst_ankh')) candidates.push('amethyst_ankh');
    if (spinMeta.winMultiplier >= 5 && !ownedMap.has('sapphire_collar')) candidates.push('sapphire_collar');
    if (spinMeta.winMultiplier >= 10 && !ownedMap.has('sovereign_10x_coin')) candidates.push('sovereign_10x_coin');
    if (spinMeta.didExpand && !ownedMap.has('twin_column_obelisk')) candidates.push('twin_column_obelisk');
    if (spinMeta.bonusTriggered && !ownedMap.has('sacred_chest_keystone')) candidates.push('sacred_chest_keystone');
    if (spinMeta.winStreak >= 3 && !ownedMap.has('ruby_eye')) candidates.push('ruby_eye');
    if (spinMeta.guardianStageMax >= 4 && !ownedMap.has('solar_apex_medallion')) candidates.push('solar_apex_medallion');
    if (totalSpins >= 40 && !ownedMap.has('crown_eternal_return')) candidates.push('crown_eternal_return');

    const newlyUnlocked = [];
    for (const relicId of candidates) {
      this.db.run(
        `INSERT INTO player_collections (user_id, collection_id, item_id, count, first_acquired_at, updated_at)
         VALUES (?,'relic_album',?,1,?,?)
         ON CONFLICT(user_id, collection_id, item_id) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`,
        userId, relicId, now, now
      );
      ownedMap.set(relicId, (ownedMap.get(relicId) || 0) + 1);
      newlyUnlocked.push(relicId);
    }

    // Recompute completed sets
    const completedSets = RELIC_ALBUM_CONFIG.sets
      .filter((s) => RELIC_ALBUM_CONFIG.relics.filter((r) => r.setId === s.id).every((r) => ownedMap.has(r.id)))
      .map((s) => s.id);

    this.db.run(
      `UPDATE player_collection_wallets
       SET shards = shards + ?, completed_sets_json = ?, updated_at = ?
       WHERE user_id = ?`,
      shardsGain, JSON.stringify(completedSets), now, userId
    );

    if (ownedMap.size > 0) {
      this.recordAchievementMetric(userId, 'relics_collected', ownedMap.size, { mode: 'max' });
    }
    if (completedSets.length > 0) {
      this.recordAchievementMetric(userId, 'collection_sets_completed', completedSets.length, { mode: 'max' });
    }

    return {
      shardsGained: shardsGain,
      totalShards: (wallet?.shards || 0) + shardsGain,
      newlyUnlocked,
      ownedCount: ownedMap.size,
      completedSets,
    };
  }

  getCollectionsView(userId) {
    this.ensureProfile(userId);
    const wallet = this.db.get('SELECT * FROM player_collection_wallets WHERE user_id = ?', userId);
    const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', userId);
    const tier = getDynastyTierForLevel(gs?.vip_level || 1);
    const forgeCost = tier.relicForgeCost || RELIC_ALBUM_CONFIG.forgeCost || 100;
    const rows = this.db.all(
      "SELECT item_id, count, first_acquired_at FROM player_collections WHERE user_id = ? AND collection_id = 'relic_album'",
      userId
    );
    const ownedMap = new Map(rows.map((r) => [r.item_id, r]));
    const claimedSets = new Set(safeJson(wallet?.claimed_sets_json, []));

    const sets = RELIC_ALBUM_CONFIG.sets.map((s) => {
      const items = RELIC_ALBUM_CONFIG.relics
        .filter((r) => r.setId === s.id)
        .map((r) => {
          const own = ownedMap.get(r.id);
          return {
            ...r,
            owned: Boolean(own),
            count: own?.count || 0,
            firstAcquiredAt: own?.first_acquired_at || null,
          };
        });
      const ownedCount = items.filter((i) => i.owned).length;
      const complete = ownedCount === items.length;
      const claimed = claimedSets.has(s.id);
      return {
        ...s,
        items,
        ownedCount,
        totalCount: items.length,
        complete,
        claimed,
        claimable: complete && !claimed,
        reward: COLLECTION_SET_REWARDS[s.id] || { gc: 1500, xp: 250, shards: 30 },
      };
    });

    const totalOwned = rows.length;
    const totalRelics = RELIC_ALBUM_CONFIG.relics.length;
    const albumComplete = totalOwned >= totalRelics;
    const albumClaimed = Boolean(wallet?.album_claimed);

    return {
      collectionId: 'relic_album',
      title: 'Sacred Relic Album',
      shards: wallet?.shards || 0,
      forgeCost,
      totalOwned,
      totalRelics,
      albumComplete,
      albumClaimed,
      albumClaimable: albumComplete && !albumClaimed,
      albumReward: COLLECTION_SET_REWARDS.full_album,
      sets,
    };
  }

  forgeRelic(user, relicId) {
    const id = String(relicId || '').trim();
    const relic = RELIC_BY_ID[id];
    if (!relic) throw notFound('UNKNOWN_RELIC', 'Relic not found.');

    return this.db.tx(() => {
      this.ensureProfile(user);
      const already = this.db.get(
        "SELECT 1 FROM player_collections WHERE user_id = ? AND collection_id = 'relic_album' AND item_id = ?",
        user.id, id
      );
      if (already) throw conflict('RELIC_ALREADY_OWNED', 'You already own this Sacred Relic.');

      const wallet = this.db.get('SELECT * FROM player_collection_wallets WHERE user_id = ?', user.id);
      const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', user.id);
      const tier = getDynastyTierForLevel(gs?.vip_level || 1);
      const forgeCost = tier.relicForgeCost || RELIC_ALBUM_CONFIG.forgeCost || 100;

      if ((wallet?.shards || 0) < forgeCost) {
        throw bad('INSUFFICIENT_SHARDS', `Need ${forgeCost} Sacred Shards to forge this relic (have ${wallet?.shards || 0}).`);
      }

      const now = nowIso();
      this.db.run(
        'UPDATE player_collection_wallets SET shards = shards - ?, updated_at = ? WHERE user_id = ?',
        forgeCost, now, user.id
      );
      this.db.run(
        `INSERT INTO player_collections (user_id, collection_id, item_id, count, first_acquired_at, updated_at)
         VALUES (?,'relic_album',?,1,?,?)`,
        user.id, id, now, now
      );

      const view = this.getCollectionsView(user.id);
      const completedSets = view.sets.filter((s) => s.complete).map((s) => s.id);
      this.db.run(
        'UPDATE player_collection_wallets SET completed_sets_json = ?, updated_at = ? WHERE user_id = ?',
        JSON.stringify(completedSets), now, user.id
      );

      this.recordAchievementMetric(user.id, 'relics_collected', view.totalOwned, { mode: 'max' });
      if (completedSets.length > 0) {
        this.recordAchievementMetric(user.id, 'collection_sets_completed', completedSets.length, { mode: 'max' });
      }

      this.audit.record({
        actorId: user.id,
        actorRole: user.role || 'PLAYER',
        action: 'COLLECTION_RELIC_FORGED',
        targetType: 'relic',
        targetId: id,
        details: { forgeCost, totalOwned: view.totalOwned },
      });

      return { forged: relic, collections: this.getCollectionsView(user.id) };
    });
  }

  claimCollectionReward(user, targetId, { geo = null } = {}) {
    const id = String(targetId || '').trim();
    const rewardSpec = COLLECTION_SET_REWARDS[id];
    if (!rewardSpec) throw notFound('UNKNOWN_COLLECTION_REWARD', 'Collection reward not found.');

    return this.db.tx(() => {
      const view = this.getCollectionsView(user.id);
      const wallet = this.db.get('SELECT * FROM player_collection_wallets WHERE user_id = ?', user.id);
      const claimedSets = safeJson(wallet?.claimed_sets_json, []);

      if (id === 'full_album') {
        if (!view.albumComplete) throw bad('COLLECTION_INCOMPLETE', 'Collect all 12 Sacred Relics to claim the Album Mastery reward.');
        if (view.albumClaimed) throw conflict('REWARD_ALREADY_CLAIMED', 'Album Mastery reward already claimed.');
      } else {
        const set = view.sets.find((s) => s.id === id);
        if (!set || !set.complete) throw bad('COLLECTION_INCOMPLETE', 'Complete all relics in this set before claiming.');
        if (set.claimed) throw conflict('REWARD_ALREADY_CLAIMED', 'Collection set reward already claimed.');
      }

      const grantRes = this.rewards.grantRewardInTx(
        user,
        {
          rewardType: 'collection',
          rewardKey: `relic_album:${id}`,
          periodKey: 'once',
          gcAmount: rewardSpec.gc || 0,
          scCents: 0,
          xpAmount: rewardSpec.xp || 0,
          shardsAmount: rewardSpec.shards || 0,
          cosmeticId: rewardSpec.cosmeticId || null,
          nonWagering: true,
          ruleSummary: `Collection Completion Reward (${id})`,
          metadata: { collectionId: 'relic_album', targetId: id },
        },
        { geo, throwOnDuplicate: true }
      );

      if (id === 'full_album') {
        this.db.run(
          'UPDATE player_collection_wallets SET album_claimed = 1, updated_at = ? WHERE user_id = ?',
          nowIso(), user.id
        );
      } else {
        if (!claimedSets.includes(id)) claimedSets.push(id);
        this.db.run(
          'UPDATE player_collection_wallets SET claimed_sets_json = ?, updated_at = ? WHERE user_id = ?',
          JSON.stringify(claimedSets), nowIso(), user.id
        );
      }

      return {
        ...grantRes,
        collections: this.getCollectionsView(user.id),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Unlock a Cosmetic Theme, Profile Frame, or Social Emblem strictly in Gold Coins (GC).
   * Sweepstakes compliance invariant: never mints or sells SC.
   */
  unlockCosmeticWithGc(user, cosmeticId) {
    const id = String(cosmeticId || '').trim();
    const item = this.getCosmeticsCatalog().find((c) => c.id === id);
    if (!item || !item.enabled) throw notFound('UNKNOWN_COSMETIC', 'Cosmetic item not found or unavailable.');

    return this.db.tx(() => {
      const profile = this.ensureProfile(user);
      const owned = safeJson(profile.owned_cosmetics_json, ['theme_royal_gold', 'frame_classic']);
      if (owned.includes(id)) throw conflict('COSMETIC_ALREADY_OWNED', 'You already own this cosmetic.');

      if (item.costGc > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'COSMETIC_GC',
          currency: 'GC',
          amount: -item.costGc,
          idempotencyKey: `cosmetic_unlock:${user.id}:${id}`,
          refType: 'cosmetic',
          refId: id,
          metadata: { cosmeticId: id, slot: item.slot, name: item.name },
        });
      }

      owned.push(id);
      this.db.run(
        'UPDATE player_profiles SET owned_cosmetics_json = ?, updated_at = ? WHERE user_id = ?',
        JSON.stringify(owned), nowIso(), user.id
      );

      this.audit.record({
        actorId: user.id,
        actorRole: user.role || 'PLAYER',
        action: 'COSMETIC_UNLOCKED',
        targetType: 'cosmetic',
        targetId: id,
        details: { costGc: item.costGc, slot: item.slot },
      });

      return {
        cosmetic: item,
        profile: this.getUnifiedProfileView(user),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  updateProfile(user, patch = {}) {
    return this.db.tx(() => {
      const profile = this.ensureProfile(user);
      const owned = safeJson(profile.owned_cosmetics_json, ['theme_royal_gold', 'frame_classic']);
      let nextAlias = profile.display_alias;
      let nextAvatar = profile.avatar;
      let nextMotto = profile.motto;
      let nextTheme = profile.equipped_theme;
      let nextAura = profile.equipped_aura;
      let nextFrame = profile.equipped_frame;
      let nextVisibility = profile.profile_visibility;
      let nextLeaderboard = profile.show_on_leaderboards;
      let nextFriendReq = profile.allow_friend_requests;
      let nextGifts = profile.allow_cosmetic_gifts;
      let nextAnalytics = profile.analytics_opt_in;
      let customized = false;

      if (patch.displayAlias !== undefined) {
        const cleaned = sanitizeAlias(patch.displayAlias, '');
        if (cleaned.length < 2) throw bad('INVALID_ALIAS', 'Display alias must be 2–24 characters.');
        nextAlias = cleaned;
        customized = true;
      }
      if (patch.avatar !== undefined) {
        if (!AVATAR_OPTIONS.includes(patch.avatar)) throw bad('INVALID_AVATAR', 'Please choose a valid avatar icon.');
        nextAvatar = patch.avatar;
        customized = true;
      }
      if (patch.motto !== undefined) {
        nextMotto = String(patch.motto || '').replace(/[<>]/g, '').trim().slice(0, 80);
        customized = true;
      }
      if (patch.equippedTheme !== undefined) {
        const item = COSMETIC_BY_ID[patch.equippedTheme];
        if (!item || item.slot !== 'theme') throw bad('INVALID_THEME', 'Invalid cabinet theme.');
        if (!item.freeUnlock && !owned.includes(item.id)) throw bad('THEME_LOCKED', 'Unlock this cabinet theme before equipping it.');
        nextTheme = item.id;
        customized = true;
      }
      if (patch.equippedFrame !== undefined) {
        const item = COSMETIC_BY_ID[patch.equippedFrame];
        if (!item || item.slot !== 'frame') throw bad('INVALID_FRAME', 'Invalid profile frame.');
        if (!item.freeUnlock && !owned.includes(item.id)) throw bad('FRAME_LOCKED', 'Unlock this frame before equipping it.');
        nextFrame = item.id;
        customized = true;
      }
      if (patch.equippedAura !== undefined) {
        nextAura = String(patch.equippedAura || 'default').slice(0, 48);
        customized = true;
      }
      if (patch.profileVisibility !== undefined) {
        if (!['public', 'friends', 'private'].includes(patch.profileVisibility)) {
          throw bad('INVALID_VISIBILITY', 'Visibility must be public, friends, or private.');
        }
        nextVisibility = patch.profileVisibility;
      }
      if (patch.showOnLeaderboards !== undefined) nextLeaderboard = patch.showOnLeaderboards ? 1 : 0;
      if (patch.allowFriendRequests !== undefined) nextFriendReq = patch.allowFriendRequests ? 1 : 0;
      if (patch.allowCosmeticGifts !== undefined) nextGifts = patch.allowCosmeticGifts ? 1 : 0;
      if (patch.analyticsOptIn !== undefined) nextAnalytics = patch.analyticsOptIn ? 1 : 0;

      this.db.run(
        `UPDATE player_profiles
         SET display_alias = ?, avatar = ?, motto = ?, equipped_theme = ?, equipped_aura = ?, equipped_frame = ?,
             profile_visibility = ?, show_on_leaderboards = ?, allow_friend_requests = ?, allow_cosmetic_gifts = ?,
             analytics_opt_in = ?, updated_at = ?
         WHERE user_id = ?`,
        nextAlias, nextAvatar, nextMotto, nextTheme, nextAura, nextFrame,
        nextVisibility, nextLeaderboard, nextFriendReq, nextGifts, nextAnalytics,
        nowIso(), user.id
      );

      if (customized) {
        this.recordAchievementMetric(user.id, 'profile_customized', 1, { mode: 'max' });
      }

      return { profile: this.getUnifiedProfileView(user) };
    });
  }

  completeOnboardingStep(user, { stepId = null, completed = false } = {}, { geo = null } = {}) {
    return this.db.tx(() => {
      const profile = this.ensureProfile(user);
      const steps = safeJson(profile.tutorial_steps_json, {});
      const now = nowIso();
      if (stepId) {
        const valid = ONBOARDING_MODULES.some((m) => m.id === stepId);
        if (!valid) throw bad('INVALID_STEP', 'Unknown onboarding module.');
        steps[stepId] = now;
      }
      if (completed) {
        for (const m of ONBOARDING_MODULES) {
          if (!steps[m.id]) steps[m.id] = now;
        }
      }
      const isDone = Boolean(profile.onboarding_completed || completed || Object.keys(steps).length >= 3);
      this.db.run(
        'UPDATE player_profiles SET onboarding_completed = ?, tutorial_steps_json = ?, updated_at = ? WHERE user_id = ?',
        isDone ? 1 : 0, JSON.stringify(steps), now, user.id
      );

      let newlyCompleted = [];
      let welcomeGrant = null;
      if (isDone) {
        newlyCompleted = this.recordAchievementMetric(user.id, 'onboarding_completed', 1, { mode: 'max' });
        // Automatically grant non-wagering onboarding welcome XP if not already claimed via reward_grants
        welcomeGrant = this.rewards.grantRewardInTx(
          user,
          {
            rewardType: 'cosmetic',
            rewardKey: 'onboarding_completion_bonus',
            periodKey: 'once',
            gcAmount: 500,
            scCents: 0,
            xpAmount: 100,
            shardsAmount: 25,
            nonWagering: true,
            ruleSummary: 'Interactive Onboarding Tour Completion Bonus (1× per account, zero wagering required).',
          },
          { geo, throwOnDuplicate: false }
        );
      }

      return {
        onboardingCompleted: isDone,
        stepsCompleted: Object.keys(steps),
        newlyCompleted,
        welcomeGrant,
        profile: this.getUnifiedProfileView(user),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  getUnifiedProfileView(user) {
    const profile = this.ensureProfile(user);
    const gs = this.db.get('SELECT * FROM player_game_state WHERE user_id = ?', profile.user_id);
    const prog = this.db.get('SELECT season_key, pass_xp, pass_premium FROM player_progression WHERE user_id = ?', profile.user_id);
    const vip = buildDynastyVipView(gs?.vip_xp || 0, gs?.vip_level || 1, false, 0, 0);
    const ownedCosmetics = safeJson(profile.owned_cosmetics_json, ['theme_royal_gold', 'frame_classic']);
    const tutorialSteps = safeJson(profile.tutorial_steps_json, {});
    const ach = this.getAchievementsView(profile.user_id);
    const collections = this.getCollectionsView(profile.user_id);
    const themeObj = COSMETIC_BY_ID[profile.equipped_theme] || COSMETIC_BY_ID.theme_royal_gold;

    return {
      userId: profile.user_id,
      displayAlias: profile.display_alias,
      friendCode: profile.friend_code,
      avatar: profile.avatar,
      motto: profile.motto,
      equippedTheme: profile.equipped_theme,
      equippedThemePalette: themeObj?.palette || null,
      equippedAura: profile.equipped_aura,
      equippedFrame: profile.equipped_frame,
      ownedCosmetics,
      privacy: {
        profileVisibility: profile.profile_visibility,
        showOnLeaderboards: Boolean(profile.show_on_leaderboards),
        allowFriendRequests: Boolean(profile.allow_friend_requests),
        allowCosmeticGifts: Boolean(profile.allow_cosmetic_gifts),
        analyticsOptIn: Boolean(profile.analytics_opt_in),
      },
      onboarding: {
        completed: Boolean(profile.onboarding_completed),
        completedSteps: Object.keys(tutorialSteps),
        totalModules: ONBOARDING_MODULES.length,
      },
      progression: {
        ...vip,
        participationXp: profile.participation_xp || 0,
        lifetimeSpins: gs?.total_spins || 0,
        lifetimeWins: gs?.total_wins || 0,
        seasonKey: prog?.season_key || 'S1_PHARAOH_AWAKENING',
        seasonPassXp: prog?.pass_xp || 0,
        seasonPassPremium: Boolean(prog?.pass_premium),
      },
      achievementsSummary: ach.summary,
      collectionsSummary: {
        owned: collections.totalOwned,
        total: collections.totalRelics,
        shards: collections.shards,
      },
      cosmeticsCatalog: this.getCosmeticsCatalog(),
      avatarOptions: AVATAR_OPTIONS,
    };
  }
}
