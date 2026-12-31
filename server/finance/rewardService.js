import {
  COSMETIC_BY_ID,
  DEFAULT_PROMO_CAMPAIGNS,
} from '../../src/config/retentionEcosystemConfig.js';
import {
  getDynastyTierForLevel,
  levelFromVipXp,
} from '../../src/config/economyConfig.js';
import { AppError, bad, conflict, newId, notFound, nowIso } from './ledger.js';

function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function utcWeekKey(d = new Date()) {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

const LEDGER_TYPE_BY_REWARD = {
  daily: 'REWARD_GC',
  weekly: 'REWARD_GC',
  achievement: 'ACHIEVEMENT_GC',
  collection: 'COLLECTION_GC',
  event: 'EVENT_GC',
  cosmetic: 'COSMETIC_GC',
  promo: 'PROMO_GC',
  welcome_back: 'WELCOME_BACK_GC',
};

/**
 * Centralized, Server-Authoritative Reward Management System (`RewardService`).
 *
 * Invariants:
 *  - Single authoritative funnel for daily, weekly, achievement, collection,
 *    event, cosmetic, promotional, and welcome-back rewards.
 *  - Strict UNIQUE(user_id, reward_type, reward_key, period_key) inside append-only
 *    `reward_grants` table guarantees zero duplicate rewards even under concurrency.
 *  - Every GC/SC currency credit goes exclusively through the single double-entry
 *    Ledger inside an atomic SQLite transaction.
 *  - Sweepstakes invariant: SC rewards are strictly 0 in gc_only or geo-blocked states.
 *  - Non-punitive policy: players can take breaks without losing earned progress.
 */
export class RewardService {
  constructor({ db, ledger, accounts, audit, config }) {
    Object.assign(this, { db, ledger, accounts, audit, config });
    this._seeded = false;
  }

  _ensureDefaultPromos() {
    if (this._seeded) return;
    this._seeded = true;
    const now = nowIso();
    for (const p of DEFAULT_PROMO_CAMPAIGNS) {
      this.db.run(
        `INSERT OR IGNORE INTO promo_campaigns
          (code, title, description, gc_amount, sc_cents, xp_amount, cosmetic_id, max_redemptions, redemption_count, min_level, starts_at, ends_at, active, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,0,?,NULL,NULL,?,'system',?,?)`,
        p.code.toUpperCase(),
        p.title,
        p.description,
        p.gcAmount,
        p.scCents || 0,
        p.xpAmount || 0,
        p.cosmeticId || null,
        p.maxRedemptions || 10000,
        p.minLevel || 1,
        p.active ? 1 : 0,
        now,
        now
      );
    }
  }

  _getAdminOverride(key, fallback) {
    const row = this.db.get('SELECT value_json FROM admin_config WHERE key = ?', key);
    if (!row) return fallback;
    return safeJson(row.value_json, fallback);
  }

  _ensureGameStateAndWallet(userId) {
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
  }

  _addXpInTx(userId, xpAmount, isNonWagering = true) {
    const add = Math.max(0, Math.floor(Number(xpAmount) || 0));
    if (add <= 0) return { xpAdded: 0, newLevel: null };
    this._ensureGameStateAndWallet(userId);
    const gs = this.db.get('SELECT vip_xp, vip_level FROM player_game_state WHERE user_id = ?', userId);
    const nextXp = (gs?.vip_xp || 0) + add;
    const nextLevel = levelFromVipXp(nextXp);
    const now = nowIso();
    this.db.run(
      'UPDATE player_game_state SET vip_xp = ?, vip_level = ?, updated_at = ? WHERE user_id = ?',
      nextXp, nextLevel, now, userId
    );
    if (isNonWagering) {
      this.db.run(
        'UPDATE player_profiles SET participation_xp = participation_xp + ?, updated_at = ? WHERE user_id = ?',
        add, now, userId
      );
    }
    return { xpAdded: add, totalXp: nextXp, previousLevel: gs?.vip_level || 1, newLevel: nextLevel };
  }

  _addCosmeticInTx(userId, cosmeticId) {
    if (!cosmeticId) return false;
    const row = this.db.get('SELECT owned_cosmetics_json FROM player_profiles WHERE user_id = ?', userId);
    if (!row) return false;
    const owned = safeJson(row.owned_cosmetics_json, ['theme_royal_gold', 'frame_classic']);
    if (!Array.isArray(owned)) return false;
    if (owned.includes(cosmeticId)) return false;
    owned.push(cosmeticId);
    this.db.run(
      'UPDATE player_profiles SET owned_cosmetics_json = ?, updated_at = ? WHERE user_id = ?',
      JSON.stringify(owned), nowIso(), userId
    );
    return true;
  }

  /**
   * Core atomic reward grant inside an active transaction.
   * Guarantees zero duplicate grants and exact double-entry ledger reconciliation.
   */
  grantRewardInTx(user, spec, { geo = null, throwOnDuplicate = true } = {}) {
    if (!this.db.inTx) throw new Error('grantRewardInTx must run inside a transaction');
    const userId = typeof user === 'string' ? user : user.id;
    const userRow = typeof user === 'string' ? this.accounts.getUser(userId) : user;
    if (!userRow) throw notFound('NOT_FOUND', 'Player not found.');
    if (userRow.status !== 'active') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');

    const rewardType = String(spec.rewardType || '');
    const rewardKey = String(spec.rewardKey || '');
    const periodKey = String(spec.periodKey || 'once');
    if (!rewardType || !rewardKey) throw bad('INVALID_REWARD', 'rewardType and rewardKey are required.');

    const existing = this.db.get(
      'SELECT * FROM reward_grants WHERE user_id = ? AND reward_type = ? AND reward_key = ? AND period_key = ?',
      userId, rewardType, rewardKey, periodKey
    );
    if (existing) {
      if (throwOnDuplicate) throw conflict('REWARD_ALREADY_CLAIMED', 'This reward has already been claimed.');
      return { granted: false, duplicate: true, grant: existing };
    }

    const geoStatus = this.accounts.getJurisdictionStatus(userRow, geo);
    const scEligible = Boolean(
      this.config.game?.scPlayEnabled &&
      !this.config.store?.entertainmentOnly &&
      geoStatus.scAllowed
    );

    const gcAmount = Math.max(0, Math.floor(Number(spec.gcAmount) || 0));
    const requestedScCents = Math.max(0, Math.floor(Number(spec.scCents) || 0));
    const scCents = scEligible ? requestedScCents : 0;
    const xpAmount = Math.max(0, Math.floor(Number(spec.xpAmount) || 0));
    const shardsAmount = Math.max(0, Math.floor(Number(spec.shardsAmount) || 0));
    const cosmeticId = spec.cosmeticId ? String(spec.cosmeticId) : null;
    const ruleSummary = String(spec.ruleSummary || `${rewardType}:${rewardKey}`).slice(0, 240);
    const metadata = spec.metadata && typeof spec.metadata === 'object' ? spec.metadata : {};

    const grantId = newId('rwd');
    const now = nowIso();
    let ledgerGcId = null;
    let ledgerScId = null;

    if (gcAmount > 0) {
      const ledgerType = LEDGER_TYPE_BY_REWARD[rewardType] || 'REWARD_GC';
      const posted = this.ledger.post({
        userId,
        type: ledgerType,
        currency: 'GC',
        amount: gcAmount,
        idempotencyKey: `rwd:${userId}:${rewardType}:${rewardKey}:${periodKey}:gc`,
        refType: `reward_${rewardType}`,
        refId: grantId,
        metadata: { rewardKey, periodKey, ruleSummary, ...metadata },
      });
      ledgerGcId = posted.entry.id;
    }

    if (scCents > 0) {
      const postedSc = this.ledger.post({
        userId,
        type: 'REWARD_SC',
        currency: 'SC',
        amount: scCents,
        unplayedDelta: scCents,
        idempotencyKey: `rwd:${userId}:${rewardType}:${rewardKey}:${periodKey}:sc`,
        refType: `reward_${rewardType}`,
        refId: grantId,
        metadata: { rewardKey, periodKey, ruleSummary, ...metadata },
      });
      ledgerScId = postedSc.entry.id;
    }

    let xpResult = { xpAdded: 0, newLevel: null };
    if (xpAmount > 0) {
      xpResult = this._addXpInTx(userId, xpAmount, spec.nonWagering !== false);
    }

    if (shardsAmount > 0) {
      this._ensureGameStateAndWallet(userId);
      this.db.run(
        'UPDATE player_collection_wallets SET shards = shards + ?, updated_at = ? WHERE user_id = ?',
        shardsAmount, now, userId
      );
    }

    let cosmeticUnlocked = false;
    if (cosmeticId) {
      cosmeticUnlocked = this._addCosmeticInTx(userId, cosmeticId);
    }

    this.db.run(
      `INSERT INTO reward_grants
        (id, user_id, reward_type, reward_key, period_key, gc_amount, sc_cents, xp_amount, shards_amount, cosmetic_id, ledger_gc_id, ledger_sc_id, rule_summary, metadata, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      grantId, userId, rewardType, rewardKey, periodKey,
      gcAmount, scCents, xpAmount, shardsAmount, cosmeticId,
      ledgerGcId, ledgerScId, ruleSummary, JSON.stringify(metadata), now
    );

    this.audit.record({
      actorId: userId,
      actorRole: userRow.role || 'PLAYER',
      action: 'REWARD_GRANTED',
      targetType: rewardType,
      targetId: `${rewardKey}:${periodKey}`,
      details: { grantId, gcAmount, scCents, xpAmount, shardsAmount, cosmeticId, cosmeticUnlocked },
    });

    const grant = this.db.get('SELECT * FROM reward_grants WHERE id = ?', grantId);
    return {
      granted: true,
      duplicate: false,
      grant,
      xpResult,
      cosmeticUnlocked,
    };
  }

  grantReward(user, spec, opts = {}) {
    return this.db.tx(() => this.grantRewardInTx(user, spec, opts));
  }

  /**
   * Daily Activity Check-In Reward (non-punitive — taking days off never resets lifetime visits!).
   * Distinct from Daily Free AMOE SC claim (which stays in `accounts.claimDaily`), this grants
   * transparent daily GC + non-wagering Participation XP + Collection Shards.
   */
  claimDailyActivityReward(user, { geo = null } = {}) {
    const today = utcDateKey();
    const rewardCfg = this._getAdminOverride('rewards.daily', { baseGc: 750, baseXp: 60, baseShards: 25 });
    return this.db.tx(() => {
      this._ensureGameStateAndWallet(user.id);
      const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', user.id);
      const tier = getDynastyTierForLevel(gs?.vip_level || 1);
      const gcAmount = Math.round((Number(rewardCfg.baseGc) || 750) * (tier.dailyGcMultiplier || 1));
      const xpAmount = Math.max(10, Math.floor(Number(rewardCfg.baseXp) || 60));
      const shardsAmount = Math.max(5, Math.floor(Number(rewardCfg.baseShards) || 25));

      const res = this.grantRewardInTx(
        user,
        {
          rewardType: 'daily',
          rewardKey: 'daily_checkin',
          periodKey: today,
          gcAmount,
          scCents: 0,
          xpAmount,
          shardsAmount,
          nonWagering: true,
          ruleSummary: `Daily Temple Check-In (${tier.name} ${tier.dailyGcMultiplier}x GC multiplier). Limit 1 per UTC day. Taking breaks never erases earned levels or items.`,
          metadata: { tierId: tier.id, multiplier: tier.dailyGcMultiplier },
        },
        { geo, throwOnDuplicate: true }
      );
      return {
        ...res,
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Weekly Participation Reward — earned by visiting 3+ distinct days OR completing 15+ spins OR
   * joining any event/social activity in the current ISO week. Rewards participation, not just wagering.
   */
  getWeeklyEligibility(userId, weekKey = utcWeekKey()) {
    const claimed = this.db.get(
      "SELECT id, created_at FROM reward_grants WHERE user_id = ? AND reward_type = 'weekly' AND reward_key = 'weekly_participation' AND period_key = ?",
      userId, weekKey
    );
    const weekStart = new Date(Date.now() - 7 * 86400000).toISOString();
    const spinsThisWeek = this.db.get(
      'SELECT COUNT(*) n FROM spins WHERE user_id = ? AND created_at >= ?',
      userId, weekStart
    )?.n || 0;
    const dailyClaimsThisWeek = this.db.get(
      "SELECT COUNT(*) n FROM reward_grants WHERE user_id = ? AND reward_type = 'daily' AND created_at >= ?",
      userId, weekStart
    )?.n || 0;
    const eventsThisWeek = this.db.get(
      'SELECT COUNT(*) n FROM event_participation WHERE user_id = ? AND updated_at >= ?',
      userId, weekStart
    )?.n || 0;
    const socialThisWeek = this.db.get(
      'SELECT COUNT(*) n FROM community_messages WHERE user_id = ? AND created_at >= ?',
      userId, weekStart
    )?.n || 0;

    // Participation points: 1 daily check-in = 35 pts, 1 event = 40 pts, 1 cheer = 20 pts, 1 spin = 5 pts. Target = 100 pts.
    const participationPoints = Math.min(
      100,
      dailyClaimsThisWeek * 35 + eventsThisWeek * 40 + socialThisWeek * 20 + spinsThisWeek * 5
    );
    return {
      weekKey,
      participationPoints,
      targetPoints: 100,
      eligible: participationPoints >= 100 && !claimed,
      claimed: Boolean(claimed),
      claimedAt: claimed?.created_at || null,
      breakdown: { spinsThisWeek, dailyClaimsThisWeek, eventsThisWeek, socialThisWeek },
      ruleSummary: 'Reach 100 Weekly Participation Points via daily visits (+35), events (+40), community cheers (+20), or spins (+5). Limit 1 per ISO week.',
    };
  }

  claimWeeklyActivityReward(user, { geo = null } = {}) {
    const weekKey = utcWeekKey();
    const rewardCfg = this._getAdminOverride('rewards.weekly', { gcAmount: 2500, xpAmount: 220, shardsAmount: 65 });
    return this.db.tx(() => {
      const status = this.getWeeklyEligibility(user.id, weekKey);
      if (status.claimed) throw conflict('REWARD_ALREADY_CLAIMED', 'Weekly participation reward already claimed this week.');
      if (!status.eligible) {
        throw bad('NOT_ELIGIBLE', `Need ${status.targetPoints - status.participationPoints} more Weekly Participation Points to claim.`);
      }
      const res = this.grantRewardInTx(
        user,
        {
          rewardType: 'weekly',
          rewardKey: 'weekly_participation',
          periodKey: weekKey,
          gcAmount: Math.max(100, Math.floor(Number(rewardCfg.gcAmount) || 2500)),
          scCents: 0,
          xpAmount: Math.max(20, Math.floor(Number(rewardCfg.xpAmount) || 220)),
          shardsAmount: Math.max(10, Math.floor(Number(rewardCfg.shardsAmount) || 65)),
          nonWagering: true,
          ruleSummary: status.ruleSummary,
          metadata: status.breakdown,
        },
        { geo, throwOnDuplicate: true }
      );
      return {
        ...res,
        weekly: this.getWeeklyEligibility(user.id, weekKey),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Non-punitive Welcome Back reward for returning players (after 3+ days away).
   * Celebrates their return and affirms all earned progress stayed safe.
   */
  claimWelcomeBackReward(user, { geo = null } = {}) {
    const today = utcDateKey();
    return this.db.tx(() => {
      const lc = this.db.get('SELECT * FROM player_lifecycle WHERE user_id = ?', user.id);
      if (!lc || !lc.welcome_back_eligible) {
        throw bad('NOT_ELIGIBLE', 'Welcome Back gift is granted automatically when returning after 3+ days away.');
      }
      const res = this.grantRewardInTx(
        user,
        {
          rewardType: 'welcome_back',
          rewardKey: 'returning_gift',
          periodKey: today,
          gcAmount: 1500,
          scCents: 0,
          xpAmount: 120,
          shardsAmount: 45,
          nonWagering: true,
          ruleSummary: 'Welcome Back gift for returning after a break. All prior progress remained intact.',
        },
        { geo, throwOnDuplicate: true }
      );
      this.db.run(
        'UPDATE player_lifecycle SET welcome_back_eligible = 0, last_welcome_back_date = ?, updated_at = ? WHERE user_id = ?',
        today, nowIso(), user.id
      );
      return {
        ...res,
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Server-validated Promotional Code Redemption with transparent eligibility rules,
   * window checks, redemption cap, and strict 1× per-account enforcement.
   */
  redeemPromoCode(user, rawCode, { geo = null } = {}) {
    this._ensureDefaultPromos();
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      throw bad('INVALID_PROMO_CODE', 'Please enter a valid promotional code (letters and numbers).');
    }

    return this.db.tx(() => {
      const camp = this.db.get('SELECT * FROM promo_campaigns WHERE code = ?', code);
      if (!camp || !camp.active) throw notFound('PROMO_NOT_FOUND', 'This promotional code is invalid or no longer active.');
      const nowMs = Date.now();
      if (camp.starts_at && Date.parse(camp.starts_at) > nowMs) {
        throw bad('PROMO_NOT_STARTED', 'This promotional code is not active yet.');
      }
      if (camp.ends_at && Date.parse(camp.ends_at) < nowMs) {
        throw bad('PROMO_EXPIRED', 'This promotional code has expired.');
      }
      if (camp.redemption_count >= camp.max_redemptions) {
        throw conflict('PROMO_EXHAUSTED', 'This promotional code has reached its redemption limit.');
      }
      const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', user.id);
      const level = gs?.vip_level || 1;
      if (level < (camp.min_level || 1)) {
        throw bad('PROMO_LEVEL_REQUIRED', `Requires Dynasty Level ${camp.min_level} to redeem this code.`);
      }

      const res = this.grantRewardInTx(
        user,
        {
          rewardType: 'promo',
          rewardKey: code,
          periodKey: 'once',
          gcAmount: camp.gc_amount,
          scCents: camp.sc_cents,
          xpAmount: camp.xp_amount,
          cosmeticId: camp.cosmetic_id,
          nonWagering: true,
          ruleSummary: `Promo Code ${code}: ${camp.title}. Limit 1 per account.`,
          metadata: { promoCode: code, title: camp.title },
        },
        { geo, throwOnDuplicate: true }
      );

      this.db.run(
        'UPDATE promo_campaigns SET redemption_count = redemption_count + 1, updated_at = ? WHERE code = ?',
        nowIso(), code
      );

      return {
        ...res,
        campaign: { code: camp.code, title: camp.title, description: camp.description },
        balance: this.accounts.balance(user.id),
      };
    });
  }

  getRewardCenterSummary(user, { geo = null } = {}) {
    this._ensureDefaultPromos();
    const today = utcDateKey();
    const weekKey = utcWeekKey();
    const dailyClaimed = Boolean(
      this.db.get(
        "SELECT 1 FROM reward_grants WHERE user_id = ? AND reward_type = 'daily' AND reward_key = 'daily_checkin' AND period_key = ?",
        user.id, today
      )
    );
    const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', user.id);
    const tier = getDynastyTierForLevel(gs?.vip_level || 1);
    const dailyCfg = this._getAdminOverride('rewards.daily', { baseGc: 750, baseXp: 60, baseShards: 25 });
    const weeklyCfg = this._getAdminOverride('rewards.weekly', { gcAmount: 2500, xpAmount: 220, shardsAmount: 65 });
    const weekly = this.getWeeklyEligibility(user.id, weekKey);
    const lc = this.db.get('SELECT welcome_back_eligible FROM player_lifecycle WHERE user_id = ?', user.id);

    const recentGrants = this.db.all(
      `SELECT id, reward_type, reward_key, period_key, gc_amount, sc_cents, xp_amount, shards_amount, cosmetic_id, rule_summary, created_at
       FROM reward_grants WHERE user_id = ? ORDER BY seq DESC LIMIT 30`,
      user.id
    );

    const activePromos = this.db.all(
      'SELECT code, title, description, gc_amount, xp_amount, cosmetic_id, min_level, ends_at FROM promo_campaigns WHERE active = 1 ORDER BY created_at DESC LIMIT 10'
    ).map((p) => {
      const used = Boolean(
        this.db.get(
          "SELECT 1 FROM reward_grants WHERE user_id = ? AND reward_type = 'promo' AND reward_key = ?",
          user.id, p.code
        )
      );
      return { ...p, redeemed: used };
    });

    return {
      daily: {
        dateKey: today,
        claimed: dailyClaimed,
        claimable: !dailyClaimed,
        gcAmount: Math.round((Number(dailyCfg.baseGc) || 750) * (tier.dailyGcMultiplier || 1)),
        xpAmount: Math.floor(Number(dailyCfg.baseXp) || 60),
        shardsAmount: Math.floor(Number(dailyCfg.baseShards) || 25),
        tierName: tier.name,
        tierMultiplier: tier.dailyGcMultiplier,
        ruleSummary: '1 free daily Temple Check-In per UTC day. Scales gently with your earned Dynasty Tier. Taking breaks never erases earned progress.',
      },
      weekly: {
        ...weekly,
        gcAmount: Math.floor(Number(weeklyCfg.gcAmount) || 2500),
        xpAmount: Math.floor(Number(weeklyCfg.xpAmount) || 220),
        shardsAmount: Math.floor(Number(weeklyCfg.shardsAmount) || 65),
      },
      welcomeBack: {
        eligible: Boolean(lc?.welcome_back_eligible),
        gcAmount: 1500,
        xpAmount: 120,
        shardsAmount: 45,
        ruleSummary: 'Granted when returning after 3+ days away — zero penalties for taking a break.',
      },
      amoeDaily: this.accounts.dailyRewardInfo(user, geo),
      activePromos,
      recentGrants,
    };
  }

  // ---- Admin Controls ----
  listPromoCampaigns() {
    this._ensureDefaultPromos();
    return this.db.all('SELECT * FROM promo_campaigns ORDER BY created_at DESC LIMIT 100');
  }

  upsertPromoCampaign(actor, payload = {}) {
    this._ensureDefaultPromos();
    const code = String(payload.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw bad('INVALID_CODE', 'Promo code must be 3–32 alphanumeric characters.');
    const title = String(payload.title || '').trim();
    if (title.length < 2 || title.length > 80) throw bad('INVALID_TITLE', 'Promo title must be 2–80 characters.');
    const gcAmount = Math.max(0, Math.min(250000, Math.floor(Number(payload.gcAmount) || 0)));
    const scCents = Math.max(0, Math.min(500, Math.floor(Number(payload.scCents) || 0)));
    const xpAmount = Math.max(0, Math.min(5000, Math.floor(Number(payload.xpAmount) || 0)));
    const cosmeticId = payload.cosmeticId ? String(payload.cosmeticId).trim() : null;
    if (cosmeticId && !COSMETIC_BY_ID[cosmeticId]) throw bad('UNKNOWN_COSMETIC', 'Unknown cosmetic ID.');
    const maxRedemptions = Math.max(1, Math.min(1000000, Math.floor(Number(payload.maxRedemptions) || 1000)));
    const minLevel = Math.max(1, Math.min(100, Math.floor(Number(payload.minLevel) || 1)));
    const active = payload.active === false || payload.active === 0 ? 0 : 1;
    const now = nowIso();

    this.db.run(
      `INSERT INTO promo_campaigns
        (code, title, description, gc_amount, sc_cents, xp_amount, cosmetic_id, max_redemptions, redemption_count, min_level, starts_at, ends_at, active, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?)
       ON CONFLICT(code) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        gc_amount = excluded.gc_amount,
        sc_cents = excluded.sc_cents,
        xp_amount = excluded.xp_amount,
        cosmetic_id = excluded.cosmetic_id,
        max_redemptions = excluded.max_redemptions,
        min_level = excluded.min_level,
        starts_at = excluded.starts_at,
        ends_at = excluded.ends_at,
        active = excluded.active,
        updated_at = excluded.updated_at`,
      code, title, String(payload.description || '').slice(0, 240),
      gcAmount, scCents, xpAmount, cosmeticId, maxRedemptions, minLevel,
      payload.startsAt || null, payload.endsAt || null, active, actor?.id || 'admin', now, now
    );

    this.audit.record({
      actorId: actor?.id || 'admin',
      actorRole: actor?.role || 'ADMIN',
      action: 'ADMIN_PROMO_UPSERT',
      targetType: 'promo',
      targetId: code,
      details: { title, gcAmount, scCents, xpAmount, cosmeticId, maxRedemptions, active },
    });

    return this.db.get('SELECT * FROM promo_campaigns WHERE code = ?', code);
  }
}
