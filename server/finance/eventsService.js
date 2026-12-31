import {
  DEFAULT_EVENTS_SEED,
  isEthicalCopy,
} from '../../src/config/retentionEcosystemConfig.js';
import { bad, conflict, newId, notFound, nowIso } from './ledger.js';

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

const VALID_EVENT_TYPES = new Set([
  'weekend',
  'seasonal',
  'themed_machine',
  'collection',
  'achievement_challenge',
  'community',
  'tournament',
]);

const VALID_EVENT_STATUSES = new Set(['scheduled', 'active', 'paused', 'ended']);

/**
 * Modular Events & Community Challenges Service (`EventsService`).
 * Supports weekend events, seasonal festivals, themed machine showcases,
 * collection sprints, achievement challenges, shared community goals,
 * and optional opt-in tournaments — all server-authoritative and fair-play.
 */
export class EventsService {
  constructor({ db, accounts, rewards, progression, audit, config }) {
    Object.assign(this, { db, accounts, rewards, progression, audit, config });
    this._seeded = false;
  }

  ensureDefaultEvents() {
    if (this._seeded) return;
    this._seeded = true;
    const now = nowIso();
    for (const ev of DEFAULT_EVENTS_SEED) {
      this.db.run(
        `INSERT OR IGNORE INTO events
          (id, type, title, subtitle, description, theme_id, status, starts_at, ends_at, config_json, community_goal, community_progress, reward_json, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,NULL,NULL,?,?,0,?,'system',?,?)`,
        ev.id,
        ev.type,
        ev.title,
        ev.subtitle || '',
        ev.description || '',
        ev.themeId || null,
        ev.status || 'active',
        JSON.stringify(ev.config || {}),
        ev.communityGoal || 0,
        JSON.stringify(ev.reward || {}),
        now,
        now
      );
    }
  }

  _formatEventRow(row, participation = null) {
    const cfg = safeJson(row.config_json, {});
    const reward = safeJson(row.reward_json, {});
    const claimedMilestones = safeJson(participation?.milestones_claimed_json, {});
    const score = participation?.score || 0;
    const contribution = participation?.contribution || 0;
    const joined = Boolean(participation);

    const milestones = Array.isArray(cfg.milestones)
      ? cfg.milestones.map((m) => {
          const claimed = Boolean(claimedMilestones[m.id]);
          const complete = joined && score >= m.target;
          return {
            ...m,
            progress: Math.min(m.target, score),
            complete,
            claimed,
            claimable: complete && !claimed,
          };
        })
      : [];

    const communityGoal = row.community_goal || 0;
    const communityProgress = row.community_progress || 0;
    const communityGoalMet = communityGoal > 0 && communityProgress >= communityGoal;
    const minContrib = Number(cfg.minContributionToClaim || 10);
    const communityClaimed = Boolean(participation?.community_claimed);

    return {
      id: row.id,
      type: row.type,
      title: row.title,
      subtitle: row.subtitle,
      description: row.description,
      themeId: row.theme_id,
      status: row.status,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      config: cfg,
      reward,
      communityGoal,
      communityProgress,
      communityPct: communityGoal > 0 ? Math.min(100, Math.round((communityProgress / communityGoal) * 100)) : 0,
      communityGoalMet,
      joined,
      score,
      contribution,
      milestones,
      communityClaimed,
      communityClaimable: joined && communityGoalMet && contribution >= minContrib && !communityClaimed,
    };
  }

  listEventsForUser(user = null) {
    this.ensureDefaultEvents();
    const rows = this.db.all(
      "SELECT * FROM events WHERE status IN ('active','scheduled') ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, created_at ASC"
    );
    const partMap = new Map();
    if (user?.id) {
      const parts = this.db.all('SELECT * FROM event_participation WHERE user_id = ?', user.id);
      for (const p of parts) partMap.set(p.event_id, p);
    }
    return rows.map((r) => this._formatEventRow(r, partMap.get(r.id) || null));
  }

  joinEvent(user, eventId) {
    this.ensureDefaultEvents();
    const id = String(eventId || '').trim();
    const ev = this.db.get('SELECT * FROM events WHERE id = ?', id);
    if (!ev) throw notFound('EVENT_NOT_FOUND', 'Event not found.');
    if (ev.status !== 'active') throw bad('EVENT_NOT_ACTIVE', 'This event is not currently active.');

    return this.db.tx(() => {
      this.progression?.ensureProfile(user);
      const now = nowIso();
      const existing = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', id, user.id);
      if (!existing) {
        this.db.run(
          `INSERT INTO event_participation (event_id, user_id, joined_at, score, contribution, milestones_claimed_json, community_claimed, updated_at)
           VALUES (?,?,?,0,0,'{}',0,?)`,
          id, user.id, now, now
        );
        this.progression?.recordAchievementMetric(user.id, 'events_joined', 1, { mode: 'inc' });
        this.audit.record({
          actorId: user.id,
          actorRole: user.role || 'PLAYER',
          action: 'EVENT_JOINED',
          targetType: 'event',
          targetId: id,
          details: { type: ev.type },
        });
      }
      const part = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', id, user.id);
      return { event: this._formatEventRow(ev, part) };
    });
  }

  /**
   * Non-wagering community event contribution (once per UTC day per community event).
   * Allows non-wagering players to actively help achieve shared Community Challenges.
   */
  contributeCommunityCheckin(user, eventId) {
    this.ensureDefaultEvents();
    const id = String(eventId || '').trim();
    const ev = this.db.get('SELECT * FROM events WHERE id = ?', id);
    if (!ev || ev.type !== 'community') throw notFound('EVENT_NOT_FOUND', 'Community event not found.');
    if (ev.status !== 'active') throw bad('EVENT_NOT_ACTIVE', 'This community event is not active.');

    const today = utcDateKey();
    return this.db.tx(() => {
      this.progression?.ensureProfile(user);
      const cfg = safeJson(ev.config_json, {});
      const contribAmt = Math.max(5, Math.floor(Number(cfg.contributionPerCheckin) || 25));
      const now = nowIso();

      this.db.run(
        `INSERT OR IGNORE INTO event_participation (event_id, user_id, joined_at, score, contribution, milestones_claimed_json, community_claimed, updated_at)
         VALUES (?,?,?,0,0,'{}',0,?)`,
        id, user.id, now, now
      );

      // Deduplicate daily community check-in via promo_claims table (clean reuse of existing PK table)
      const dup = this.db.get(
        'SELECT 1 FROM promo_claims WHERE user_id = ? AND promo_id = ? AND period_key = ?',
        user.id, `community_checkin:${id}`, today
      );
      if (dup) throw conflict('ALREADY_CONTRIBUTED_TODAY', 'You already contributed your daily check-in energy today!');

      this.db.run(
        'INSERT INTO promo_claims (user_id, promo_id, period_key, created_at) VALUES (?,?,?,?)',
        user.id, `community_checkin:${id}`, today, now
      );

      this.db.run(
        'UPDATE event_participation SET score = score + ?, contribution = contribution + ?, updated_at = ? WHERE event_id = ? AND user_id = ?',
        contribAmt, contribAmt, now, id, user.id
      );
      this.db.run(
        'UPDATE events SET community_progress = community_progress + ?, updated_at = ? WHERE id = ?',
        contribAmt, now, id
      );

      this.progression?.recordAchievementMetric(user.id, 'events_joined', 1, { mode: 'max' });
      this.progression?.recordAchievementMetric(user.id, 'community_contributions', 1, { mode: 'inc' });

      const updatedEv = this.db.get('SELECT * FROM events WHERE id = ?', id);
      const updatedPart = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', id, user.id);
      return {
        contributed: contribAmt,
        event: this._formatEventRow(updatedEv, updatedPart),
      };
    });
  }

  /**
   * Called atomically inside SpinService.spin() to advance any joined active events.
   * Fair-play scoring rewards activity & win multipliers rather than raw spend.
   */
  recordSpinProgressInTx(userId, spinMeta = {}) {
    this.ensureDefaultEvents();
    const joined = this.db.all(
      `SELECT ep.event_id, e.type, e.config_json
       FROM event_participation ep
       JOIN events e ON e.id = ep.event_id
       WHERE ep.user_id = ? AND e.status = 'active'`,
      userId
    );
    if (!joined.length) return;

    const now = nowIso();
    const mult = Number(spinMeta.winMultiplier || 0);
    const basePts = 10 + (mult >= 1 ? Math.min(200, Math.round(mult * 15)) : 0) + (spinMeta.bonusTriggered ? 75 : 0);

    for (const row of joined) {
      const cfg = safeJson(row.config_json, {});
      const contrib = row.type === 'community' ? Math.max(5, Math.floor(Number(cfg.contributionPerSpin) || 10)) : basePts;
      this.db.run(
        'UPDATE event_participation SET score = score + ?, contribution = contribution + ?, updated_at = ? WHERE event_id = ? AND user_id = ?',
        basePts, contrib, now, row.event_id, userId
      );
      if (row.type === 'community') {
        this.db.run(
          'UPDATE events SET community_progress = community_progress + ?, updated_at = ? WHERE id = ?',
          contrib, now, row.event_id
        );
        this.progression?.recordAchievementMetric(userId, 'community_contributions', 1, { mode: 'max' });
      }
    }
  }

  claimMilestone(user, eventId, milestoneId, { geo = null } = {}) {
    this.ensureDefaultEvents();
    const ev = this.db.get('SELECT * FROM events WHERE id = ?', String(eventId || '').trim());
    if (!ev) throw notFound('EVENT_NOT_FOUND', 'Event not found.');
    const cfg = safeJson(ev.config_json, {});
    const ms = (cfg.milestones || []).find((m) => m.id === String(milestoneId || '').trim());
    if (!ms) throw notFound('MILESTONE_NOT_FOUND', 'Event milestone not found.');

    return this.db.tx(() => {
      const part = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', ev.id, user.id);
      if (!part) throw bad('NOT_JOINED', 'Join this event first to claim milestone rewards.');
      if (part.score < ms.target) throw bad('MILESTONE_INCOMPLETE', `Reach ${ms.target} points to claim this milestone.`);
      const claimed = safeJson(part.milestones_claimed_json, {});
      if (claimed[ms.id]) throw conflict('REWARD_ALREADY_CLAIMED', 'Event milestone already claimed.');

      const grantRes = this.rewards.grantRewardInTx(
        user,
        {
          rewardType: 'event',
          rewardKey: `${ev.id}:milestone:${ms.id}`,
          periodKey: 'once',
          gcAmount: ms.rewardGc || 0,
          scCents: 0,
          xpAmount: ms.rewardXp || 0,
          shardsAmount: ms.rewardShards || 0,
          cosmeticId: ms.cosmeticId || null,
          nonWagering: false,
          ruleSummary: `Event Milestone: ${ev.title} — ${ms.label}`,
          metadata: { eventId: ev.id, milestoneId: ms.id },
        },
        { geo, throwOnDuplicate: true }
      );

      claimed[ms.id] = nowIso();
      this.db.run(
        'UPDATE event_participation SET milestones_claimed_json = ?, updated_at = ? WHERE event_id = ? AND user_id = ?',
        JSON.stringify(claimed), nowIso(), ev.id, user.id
      );

      const updatedPart = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', ev.id, user.id);
      return {
        ...grantRes,
        event: this._formatEventRow(ev, updatedPart),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  claimCommunityReward(user, eventId, { geo = null } = {}) {
    this.ensureDefaultEvents();
    const ev = this.db.get('SELECT * FROM events WHERE id = ?', String(eventId || '').trim());
    if (!ev || ev.type !== 'community') throw notFound('EVENT_NOT_FOUND', 'Community event not found.');

    return this.db.tx(() => {
      const part = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', ev.id, user.id);
      if (!part) throw bad('NOT_JOINED', 'Join and contribute to this community challenge to claim the reward.');
      const cfg = safeJson(ev.config_json, {});
      const minContrib = Number(cfg.minContributionToClaim || 10);
      if (ev.community_goal <= 0 || ev.community_progress < ev.community_goal) {
        throw bad('GOAL_NOT_REACHED', 'The shared community goal has not been reached yet.');
      }
      if (part.contribution < minContrib) {
        throw bad('INSUFFICIENT_CONTRIBUTION', `Contribute at least ${minContrib} energy to unlock the shared reward.`);
      }
      if (part.community_claimed) throw conflict('REWARD_ALREADY_CLAIMED', 'Community reward already claimed.');

      const reward = safeJson(ev.reward_json, {});
      const grantRes = this.rewards.grantRewardInTx(
        user,
        {
          rewardType: 'event',
          rewardKey: `${ev.id}:community_goal`,
          periodKey: 'once',
          gcAmount: reward.gc || 1500,
          scCents: 0,
          xpAmount: reward.xp || 250,
          shardsAmount: reward.shards || 50,
          cosmeticId: reward.cosmeticId || null,
          nonWagering: true,
          ruleSummary: `Community Challenge Completed: ${ev.title}`,
          metadata: { eventId: ev.id, communityGoal: ev.community_goal },
        },
        { geo, throwOnDuplicate: true }
      );

      this.db.run(
        'UPDATE event_participation SET community_claimed = 1, updated_at = ? WHERE event_id = ? AND user_id = ?',
        nowIso(), ev.id, user.id
      );

      const updatedPart = this.db.get('SELECT * FROM event_participation WHERE event_id = ? AND user_id = ?', ev.id, user.id);
      return {
        ...grantRes,
        event: this._formatEventRow(ev, updatedPart),
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Fair-play, privacy-respecting event leaderboard.
   * Only displays players who have `show_on_leaderboards = 1` (opt-in privacy respected!).
   */
  getEventLeaderboard(eventId, viewerUserId = null, limit = 25) {
    this.ensureDefaultEvents();
    const id = String(eventId || '').trim();
    const ev = this.db.get('SELECT id, title, type, status FROM events WHERE id = ?', id);
    if (!ev) throw notFound('EVENT_NOT_FOUND', 'Event not found.');
    const lim = Math.min(50, Math.max(1, Number(limit) || 25));

    const rows = this.db.all(
      `SELECT ep.user_id, ep.score, ep.contribution, ep.joined_at,
              COALESCE(p.display_alias, 'TemplePlayer') display_alias,
              COALESCE(p.avatar, '👑') avatar,
              COALESCE(p.equipped_frame, 'frame_classic') equipped_frame,
              COALESCE(p.show_on_leaderboards, 1) show_on_leaderboards
       FROM event_participation ep
       LEFT JOIN player_profiles p ON p.user_id = ep.user_id
       WHERE ep.event_id = ? AND COALESCE(p.show_on_leaderboards, 1) = 1
       ORDER BY ep.score DESC, ep.joined_at ASC
       LIMIT ?`,
      id, lim
    );

    const standings = rows.map((r, idx) => ({
      rank: idx + 1,
      alias: r.display_alias,
      avatar: r.avatar,
      frame: r.equipped_frame,
      score: r.score,
      contribution: r.contribution,
      isSelf: Boolean(viewerUserId && r.user_id === viewerUserId),
    }));

    return { event: ev, standings };
  }

  // ---- Admin Event Management ----
  adminListEvents() {
    this.ensureDefaultEvents();
    return this.db.all('SELECT * FROM events ORDER BY created_at DESC LIMIT 100').map((r) => ({
      ...r,
      config: safeJson(r.config_json, {}),
      reward: safeJson(r.reward_json, {}),
      participantsCount: this.db.get('SELECT COUNT(*) n FROM event_participation WHERE event_id = ?', r.id)?.n || 0,
    }));
  }

  adminUpsertEvent(actor, payload = {}) {
    this.ensureDefaultEvents();
    const type = String(payload.type || 'weekend').trim();
    if (!VALID_EVENT_TYPES.has(type)) throw bad('INVALID_EVENT_TYPE', 'Unsupported event type.');
    const status = String(payload.status || 'active').trim();
    if (!VALID_EVENT_STATUSES.has(status)) throw bad('INVALID_EVENT_STATUS', 'Invalid event status.');
    const title = String(payload.title || '').trim();
    if (title.length < 3 || title.length > 90) throw bad('INVALID_TITLE', 'Event title must be 3–90 characters.');
    const subtitle = String(payload.subtitle || '').trim().slice(0, 140);
    const description = String(payload.description || '').trim().slice(0, 400);

    if (!isEthicalCopy(`${title} ${subtitle} ${description}`)) {
      throw bad('ETHICAL_COPY_VIOLATION', 'Event copy cannot use deceptive urgency, guilt, or loss-recovery phrasing.');
    }

    const id = payload.id ? String(payload.id).trim().replace(/[^a-zA-Z0-9_-]/g, '') : newId('evt');
    const communityGoal = Math.max(0, Math.floor(Number(payload.communityGoal) || 0));
    const configObj = payload.config && typeof payload.config === 'object' ? payload.config : {};
    const rewardObj = payload.reward && typeof payload.reward === 'object' ? payload.reward : { gc: 1000, xp: 150, shards: 35 };
    const now = nowIso();

    this.db.run(
      `INSERT INTO events
        (id, type, title, subtitle, description, theme_id, status, starts_at, ends_at, config_json, community_goal, community_progress, reward_json, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
        type = excluded.type,
        title = excluded.title,
        subtitle = excluded.subtitle,
        description = excluded.description,
        theme_id = excluded.theme_id,
        status = excluded.status,
        starts_at = excluded.starts_at,
        ends_at = excluded.ends_at,
        config_json = excluded.config_json,
        community_goal = excluded.community_goal,
        reward_json = excluded.reward_json,
        updated_at = excluded.updated_at`,
      id, type, title, subtitle, description,
      payload.themeId || null, status, payload.startsAt || null, payload.endsAt || null,
      JSON.stringify(configObj), communityGoal, JSON.stringify(rewardObj),
      actor?.id || 'admin', now, now
    );

    this.audit.record({
      actorId: actor?.id || 'admin',
      actorRole: actor?.role || 'ADMIN',
      action: 'ADMIN_EVENT_UPSERT',
      targetType: 'event',
      targetId: id,
      details: { type, title, status, communityGoal },
    });

    return this.db.get('SELECT * FROM events WHERE id = ?', id);
  }
}
