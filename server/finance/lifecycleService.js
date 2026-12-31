import {
  DEFAULT_NOTIFICATION_PREFS,
  LIFECYCLE_STAGES,
  isEthicalCopy,
} from '../../src/config/retentionEcosystemConfig.js';
import { bad, newId, nowIso } from './ledger.js';

function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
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
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Ethical Player Lifecycle & User-Controlled Notification Service (`LifecycleService`).
 *
 * Lifecycle Stages:
 *  - new         (Day 0–2, early onboarding or < 15 spins)
 *  - exploring   (Active days 2–6 or discovering collections/events)
 *  - established (Active 7+ days or Level 5+)
 *  - long_term   (Active 30+ days or Level 18+)
 *  - returning   (Returned after 3+ days away — receives warm Welcome Back gift, zero punishment)
 *
 * Ethical Guardrail Invariant:
 *  Every notification is validated against `isEthicalCopy()` — deceptive urgency, guilt,
 *  loss-recovery messaging, or compulsive-play targeting is rejected in code.
 */
export class LifecycleService {
  constructor({ db, progression, audit }) {
    Object.assign(this, { db, progression, audit });
  }

  _classifyStage({ activeDaysCount, level, totalSpins, onboardingCompleted, gapDays, welcomeBackEligible }) {
    if (welcomeBackEligible || gapDays >= 3) return 'returning';
    if (activeDaysCount >= 30 || level >= 18) return 'long_term';
    if (activeDaysCount >= 7 || level >= 5) return 'established';
    if (activeDaysCount >= 2 || totalSpins >= 15 || onboardingCompleted) return 'exploring';
    return 'new';
  }

  /**
   * Records a player visit, updates their lifecycle stage, detects returning breaks
   * without punishing earned progress, and syncs non-wagering `active_days` achievement.
   */
  touchPlayerActivity(user, now = new Date()) {
    const userId = typeof user === 'string' ? user : user.id;
    const today = utcDateKey(now);
    const nowStr = now.toISOString();

    return this.db.tx(() => {
      const profile = this.progression?.ensureProfile(user);
      const gs = this.db.get('SELECT vip_level, total_spins FROM player_game_state WHERE user_id = ?', userId);
      let row = this.db.get('SELECT * FROM player_lifecycle WHERE user_id = ?', userId);

      let gapDays = 0;
      let distinctDates = [];
      let welcomeBackEligible = 0;

      if (!row) {
        distinctDates = [today];
        this.db.run(
          `INSERT INTO player_lifecycle
            (user_id, stage, first_active_date, last_active_date, active_days_count, distinct_dates_json, welcome_back_eligible, last_welcome_back_date, notification_prefs_json, updated_at)
           VALUES (?,?,?,?,1,?,0,NULL,?,?)`,
          userId, 'new', today, today, JSON.stringify(distinctDates), JSON.stringify(DEFAULT_NOTIFICATION_PREFS), nowStr
        );
        row = this.db.get('SELECT * FROM player_lifecycle WHERE user_id = ?', userId);
      } else {
        distinctDates = safeJson(row.distinct_dates_json, [row.first_active_date || today]);
        if (!Array.isArray(distinctDates)) distinctDates = [today];
        gapDays = daysBetweenUtc(row.last_active_date, today);
        welcomeBackEligible = row.welcome_back_eligible ? 1 : 0;

        if (!distinctDates.includes(today)) {
          distinctDates.push(today);
          if (distinctDates.length > 90) distinctDates = distinctDates.slice(-90);
        }

        if (gapDays >= 3 && row.last_welcome_back_date !== today) {
          welcomeBackEligible = 1;
          this.enqueueNotificationInTx(userId, {
            category: 'milestoneRecaps',
            title: 'Welcome back to Rolling with the Dough',
            body: 'Your earned levels, Sacred Relics, and cosmetics stayed right where you left them. Claim your complimentary Welcome Back gift whenever you like.',
            actionTab: 'rewards',
          });
        }
      }

      const activeDaysCount = Math.max(row.active_days_count || 1, distinctDates.length);
      const stage = this._classifyStage({
        activeDaysCount,
        level: gs?.vip_level || 1,
        totalSpins: gs?.total_spins || 0,
        onboardingCompleted: Boolean(profile?.onboarding_completed),
        gapDays,
        welcomeBackEligible: Boolean(welcomeBackEligible),
      });

      this.db.run(
        `UPDATE player_lifecycle
         SET stage = ?, last_active_date = ?, active_days_count = ?, distinct_dates_json = ?,
             welcome_back_eligible = ?, updated_at = ?
         WHERE user_id = ?`,
        stage, today, activeDaysCount, JSON.stringify(distinctDates), welcomeBackEligible, nowStr, userId
      );

      this.progression?.recordAchievementMetric(userId, 'active_days', activeDaysCount, { mode: 'max' });

      return this.getLifecycleView(user);
    });
  }

  enqueueNotificationInTx(userId, { category = 'milestoneRecaps', title, body, actionTab = null }) {
    const cleanTitle = String(title || '').trim().slice(0, 90);
    const cleanBody = String(body || '').trim().slice(0, 280);
    if (!cleanTitle || !cleanBody) throw bad('INVALID_NOTIFICATION', 'Notification title and body are required.');

    if (!isEthicalCopy(`${cleanTitle} ${cleanBody}`)) {
      throw bad(
        'ETHICAL_POLICY_VIOLATION',
        'Blocked unethical communication: deceptive urgency, guilt, loss-recovery, or compulsive-play copy is strictly prohibited.'
      );
    }

    const row = this.db.get('SELECT notification_prefs_json FROM player_lifecycle WHERE user_id = ?', userId);
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...safeJson(row?.notification_prefs_json, {}) };
    if (prefs.allPaused) return { delivered: false, reason: 'all_paused' };
    if (category in prefs && prefs[category] === false) {
      return { delivered: false, reason: 'category_opted_out' };
    }

    const id = newId('ntf');
    this.db.run(
      `INSERT INTO player_notifications (id, user_id, category, title, body, action_tab, read_at, dismissed_at, created_at)
       VALUES (?,?,?,?,?,?,NULL,NULL,?)`,
      id, userId, category, cleanTitle, cleanBody, actionTab, nowIso()
    );
    return { delivered: true, id };
  }

  enqueueNotification(userId, payload) {
    return this.db.tx(() => this.enqueueNotificationInTx(userId, payload));
  }

  updateNotificationPrefs(user, patch = {}) {
    return this.db.tx(() => {
      const today = utcDateKey();
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO player_lifecycle
          (user_id, stage, first_active_date, last_active_date, active_days_count, distinct_dates_json, welcome_back_eligible, last_welcome_back_date, notification_prefs_json, updated_at)
         VALUES (?,'new',?,?,1,?,0,NULL,?,?)`,
        user.id, today, today, JSON.stringify([today]), JSON.stringify(DEFAULT_NOTIFICATION_PREFS), now
      );
      const row = this.db.get('SELECT notification_prefs_json FROM player_lifecycle WHERE user_id = ?', user.id);
      const cur = { ...DEFAULT_NOTIFICATION_PREFS, ...safeJson(row?.notification_prefs_json, {}) };

      const boolFields = ['allPaused', 'dailyReminders', 'eventAlerts', 'socialAlerts', 'achievementAlerts', 'milestoneRecaps'];
      for (const k of boolFields) {
        if (patch[k] !== undefined) cur[k] = Boolean(patch[k]);
      }
      if (patch.quietHoursStart !== undefined) {
        cur.quietHoursStart = Math.max(0, Math.min(23, Math.floor(Number(patch.quietHoursStart) || 22)));
      }
      if (patch.quietHoursEnd !== undefined) {
        cur.quietHoursEnd = Math.max(0, Math.min(23, Math.floor(Number(patch.quietHoursEnd) || 8)));
      }

      this.db.run(
        'UPDATE player_lifecycle SET notification_prefs_json = ?, updated_at = ? WHERE user_id = ?',
        JSON.stringify(cur), now, user.id
      );
      return { notificationPrefs: cur };
    });
  }

  dismissNotification(user, notifId) {
    this.db.run(
      'UPDATE player_notifications SET read_at = COALESCE(read_at, ?), dismissed_at = ? WHERE id = ? AND user_id = ?',
      nowIso(), nowIso(), String(notifId || ''), user.id
    );
    return { dismissed: true };
  }

  getLifecycleView(user) {
    const userId = typeof user === 'string' ? user : user.id;
    const row = this.db.get('SELECT * FROM player_lifecycle WHERE user_id = ?', userId);
    const stageId = row?.stage || 'new';
    const stageMeta = LIFECYCLE_STAGES[stageId] || LIFECYCLE_STAGES.new;
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...safeJson(row?.notification_prefs_json, {}) };

    const notifications = this.db.all(
      `SELECT id, category, title, body, action_tab, read_at, created_at
       FROM player_notifications
       WHERE user_id = ? AND dismissed_at IS NULL
       ORDER BY created_at DESC LIMIT 20`,
      userId
    );

    return {
      stage: stageId,
      stageMeta,
      firstActiveDate: row?.first_active_date || utcDateKey(),
      lastActiveDate: row?.last_active_date || utcDateKey(),
      activeDaysCount: row?.active_days_count || 1,
      welcomeBackEligible: Boolean(row?.welcome_back_eligible),
      notificationPrefs: prefs,
      notifications,
      unreadCount: notifications.filter((n) => !n.read_at).length,
    };
  }
}
