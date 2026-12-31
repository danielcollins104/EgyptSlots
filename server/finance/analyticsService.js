import { bad, newId, nowIso } from './ledger.js';

const PII_KEYS = new Set([
  'email', 'password', 'password_hash', 'ip', 'ssn', 'tin', 'phone', 'address', 'dob', 'card', 'pan', 'cvv',
]);

function stripPii(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (PII_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 120);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
  }
  return clean;
}

function safeJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || '');
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Privacy-Conscious Retention & Satisfaction Analytics Service (`AnalyticsService`).
 *
 * Principles:
 *  - Deduplicated via `analytics_events.event_id` UNIQUE index (zero analytics duplication).
 *  - Zero raw PII stored in event properties.
 *  - Respects user `analytics_opt_in = 0` for optional client telemetry events.
 *  - Measures Player Satisfaction explicitly via voluntary rating & feedback — NEVER
 *    equating longer play sessions or greater spending with player satisfaction.
 */
export class AnalyticsService {
  constructor({ db, progression, audit }) {
    Object.assign(this, { db, progression, audit });
  }

  trackEvent({
    eventId = null,
    userId = null,
    eventName,
    category = 'gameplay',
    props = {},
    sessionId = null,
    platform = 'web',
    essential = false,
  }) {
    const name = String(eventName || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 64);
    if (!name) throw bad('INVALID_EVENT_NAME', 'Analytics eventName is required.');

    // Honor privacy opt-out for non-essential behavioral telemetry
    if (userId && !essential) {
      const pref = this.db.get('SELECT analytics_opt_in FROM player_profiles WHERE user_id = ?', userId);
      if (pref && pref.analytics_opt_in === 0) {
        return { recorded: false, optedOut: true };
      }
    }

    const eid = eventId ? String(eventId).slice(0, 96) : newId('ev');
    const cleanProps = stripPii(props);
    const plat = ['web', 'ios', 'android', 'desktop'].includes(String(platform)) ? String(platform) : 'web';
    const cat = String(category || 'gameplay').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'gameplay';

    const res = this.db.run(
      `INSERT OR IGNORE INTO analytics_events (event_id, user_id, event_name, category, props_json, session_id, platform, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      eid, userId || null, name, cat, JSON.stringify(cleanProps), sessionId ? String(sessionId).slice(0, 64) : null, plat, nowIso()
    );
    return { recorded: res.changes === 1, duplicate: res.changes === 0, eventId: eid };
  }

  submitFeedback(user, { rating, category = 'overall', comment = '' } = {}) {
    const r = Math.floor(Number(rating));
    if (!Number.isFinite(r) || r < 1 || r > 5) {
      throw bad('INVALID_RATING', 'Satisfaction rating must be an integer from 1 to 5.');
    }
    const cat = ['overall', 'gameplay', 'audio_visual', 'rewards', 'social', 'fairness', 'mobile_ux'].includes(category)
      ? category
      : 'overall';
    const cleanComment = String(comment || '').replace(/[<>]/g, '').trim().slice(0, 500);

    return this.db.tx(() => {
      const lc = this.db.get('SELECT stage FROM player_lifecycle WHERE user_id = ?', user.id);
      const id = newId('fbk');
      const now = nowIso();
      this.db.run(
        `INSERT INTO player_feedback (id, user_id, rating, category, comment, lifecycle_stage, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        id, user.id, r, cat, cleanComment, lc?.stage || 'new', now
      );

      this.progression?.recordAchievementMetric(user.id, 'feedback_submitted', 1, { mode: 'inc' });
      this.trackEvent({
        eventId: `fbk:${id}`,
        userId: user.id,
        eventName: 'player_feedback_submitted',
        category: 'satisfaction',
        props: { rating: r, feedbackCategory: cat },
        essential: true,
      });

      return { id, rating: r, category: cat, comment: cleanComment, createdAt: now };
    });
  }

  /**
   * Computes aggregate D1, D7, D30 cohort retention, funnel, feature adoption,
   * purchase conversion/refund rates, and explicit player satisfaction metrics.
   */
  getAdminDashboardMetrics() {
    const totalPlayers = this.db.get("SELECT COUNT(*) n FROM users WHERE role = 'PLAYER'")?.n || 0;
    const profilesCount = this.db.get('SELECT COUNT(*) n FROM player_profiles')?.n || 0;
    const tutorialsCompleted = this.db.get('SELECT COUNT(*) n FROM player_profiles WHERE onboarding_completed = 1')?.n || 0;

    // Funnel & feature adoption counts
    const eventCountsRows = this.db.all(
      'SELECT event_name, COUNT(*) count, COUNT(DISTINCT user_id) unique_users FROM analytics_events GROUP BY event_name ORDER BY count DESC LIMIT 40'
    );
    const eventCounts = Object.fromEntries(eventCountsRows.map((r) => [r.event_name, { count: r.count, uniqueUsers: r.unique_users }]));

    const achievementsCompleted = this.db.get('SELECT COUNT(*) n FROM player_achievements WHERE completed_at IS NOT NULL')?.n || 0;
    const achievementsClaimed = this.db.get('SELECT COUNT(*) n FROM player_achievements WHERE claimed_at IS NOT NULL')?.n || 0;
    const collectionItemsEarned = this.db.get('SELECT COUNT(*) n FROM player_collections')?.n || 0;
    const collectionSetsCompleted = this.db.get("SELECT COUNT(*) n FROM reward_grants WHERE reward_type = 'collection'")?.n || 0;
    const eventParticipants = this.db.get('SELECT COUNT(DISTINCT user_id) n FROM event_participation')?.n || 0;
    const totalEventJoins = this.db.get('SELECT COUNT(*) n FROM event_participation')?.n || 0;
    const activeFriendships = this.db.get("SELECT COUNT(*) n FROM friendships WHERE status = 'accepted'")?.n || 0;
    const cosmeticGiftsSent = this.db.get('SELECT COUNT(*) n FROM cosmetic_gifts')?.n || 0;
    const rgLimitsConfigured = this.db.get('SELECT COUNT(*) n FROM user_rg_limits')?.n || 0;

    // Cohort D1, D7, D30 retention calculation
    const players = this.db.all("SELECT id, created_at FROM users WHERE role = 'PLAYER'");
    const lcRows = this.db.all('SELECT user_id, distinct_dates_json FROM player_lifecycle');
    const lcMap = new Map(lcRows.map((r) => [r.user_id, safeJson(r.distinct_dates_json, [])]));

    const nowMs = Date.now();
    const cohorts = {
      d1: { eligible: 0, retained: 0 },
      d7: { eligible: 0, retained: 0 },
      d30: { eligible: 0, retained: 0 },
    };

    for (const u of players) {
      const regMs = Date.parse(u.created_at);
      if (!Number.isFinite(regMs)) continue;
      const ageDays = (nowMs - regMs) / 86400000;
      const dates = lcMap.get(u.id) || [];
      const regDayMs = Date.parse(`${u.created_at.slice(0, 10)}T00:00:00Z`);
      const dayOffsets = new Set(
        dates
          .map((d) => Math.round((Date.parse(`${d}T00:00:00Z`) - regDayMs) / 86400000))
          .filter((o) => Number.isFinite(o) && o >= 0)
      );

      if (ageDays >= 1) {
        cohorts.d1.eligible++;
        if ([...dayOffsets].some((d) => d >= 1)) cohorts.d1.retained++;
      }
      if (ageDays >= 7) {
        cohorts.d7.eligible++;
        if ([...dayOffsets].some((d) => d >= 7)) cohorts.d7.retained++;
      }
      if (ageDays >= 30) {
        cohorts.d30.eligible++;
        if ([...dayOffsets].some((d) => d >= 30)) cohorts.d30.retained++;
      }
    }

    const pct = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

    // Monetization conversion & refund/dispute rates
    const payingPlayers = this.db.get("SELECT COUNT(DISTINCT user_id) n FROM payment_intents WHERE status = 'succeeded'")?.n || 0;
    const succeededPurchases = this.db.get("SELECT COUNT(*) n FROM payment_intents WHERE status = 'succeeded'")?.n || 0;
    const refundedOrDisputed = this.db.get("SELECT COUNT(*) n FROM payment_intents WHERE status IN ('refunded','disputed')")?.n || 0;
    const totalSettled = succeededPurchases + refundedOrDisputed;

    // Lifecycle distribution
    const lifecycleRows = this.db.all('SELECT stage, COUNT(*) count FROM player_lifecycle GROUP BY stage');
    const lifecycleDistribution = Object.fromEntries(lifecycleRows.map((r) => [r.stage, r.count]));

    // Explicit Player Satisfaction (decoupled from spend & session duration!)
    const fbStats = this.db.get('SELECT COUNT(*) count, AVG(rating) avg_rating FROM player_feedback');
    const fbDistRows = this.db.all('SELECT rating, COUNT(*) count FROM player_feedback GROUP BY rating ORDER BY rating DESC');
    const recentFeedback = this.db.all(
      `SELECT f.id, f.rating, f.category, f.comment, f.lifecycle_stage, f.created_at,
              COALESCE(p.display_alias, 'Anonymous') alias
       FROM player_feedback f
       LEFT JOIN player_profiles p ON p.user_id = f.user_id
       ORDER BY f.created_at DESC LIMIT 25`
    );

    return {
      methodologyNote: 'Aggregate privacy-conscious telemetry. Player satisfaction is measured exclusively via voluntary ratings/feedback — never inferred from session length or spending.',
      totals: {
        registeredPlayers: totalPlayers,
        profilesInitialized: profilesCount,
        tutorialsCompleted,
        tutorialCompletionRatePct: pct(tutorialsCompleted, Math.max(totalPlayers, profilesCount)),
        gameLaunches: eventCounts.game_launch?.count || 0,
        uniqueLaunchers: eventCounts.game_launch?.uniqueUsers || 0,
      },
      retention: {
        d1: { ...cohorts.d1, ratePct: pct(cohorts.d1.retained, cohorts.d1.eligible) },
        d7: { ...cohorts.d7, ratePct: pct(cohorts.d7.retained, cohorts.d7.eligible) },
        d30: { ...cohorts.d30, ratePct: pct(cohorts.d30.retained, cohorts.d30.eligible) },
      },
      featureAdoption: {
        achievementsCompleted,
        achievementsClaimed,
        collectionItemsEarned,
        collectionSetsCompleted,
        eventParticipants,
        totalEventJoins,
        activeFriendships,
        cosmeticGiftsSent,
        rgLimitsConfigured,
      },
      monetizationHealth: {
        payingPlayers,
        purchaseConversionRatePct: pct(payingPlayers, totalPlayers),
        succeededPurchases,
        refundedOrDisputed,
        refundDisputeRatePct: pct(refundedOrDisputed, totalSettled),
      },
      lifecycleDistribution,
      satisfaction: {
        responses: fbStats?.count || 0,
        averageRating: fbStats?.avg_rating ? Number(Number(fbStats.avg_rating).toFixed(2)) : null,
        distribution: Object.fromEntries(fbDistRows.map((r) => [r.rating, r.count])),
        recentFeedback,
      },
      eventBreakdown: eventCounts,
      generatedAt: nowIso(),
    };
  }
}
