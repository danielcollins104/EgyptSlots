import { MISSIONS_CONFIG } from '../../src/retention/missions.js';
import { AppError, bad, nowIso } from './ledger.js';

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

const SC_DAILY_CAP_CENTS = Math.round((MISSIONS_CONFIG.scDailyCap || 1.0) * 100);

/**
 * Server-authoritative Daily Missions & Retention Engine.
 * - Progress is updated atomically inside SpinService.spin() transactions.
 * - Claims are validated server-side against SQLite daily_missions rows and
 *   credited exclusively via the double-entry Ledger (MISSION_GC / MISSION_SC).
 * - In gc_only (entertainment-only) mode, SC rewards are strictly suppressed (0).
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

  _buildView(row, scAllowed = true) {
    const modes = JSON.parse(row.modes_json || '{}');
    const claimed = JSON.parse(row.claimed_json || '{}');
    const gcOnly = Boolean(this.config.store?.entertainmentOnly || !scAllowed);
    const list = MISSIONS_CONFIG.missions.map((m) => {
      let progress = 0;
      if (m.metric === 'modes') progress = Object.keys(modes).length;
      else if (m.metric === 'spins') progress = row.spins || 0;
      else if (m.metric === 'bonuses') progress = row.bonuses || 0;
      else if (m.metric === 'bigWins') progress = row.big_wins || 0;
      return {
        ...m,
        reward: { gc: m.reward.gc, sc: gcOnly ? 0 : m.reward.sc },
        progress: Math.min(progress, m.target),
        complete: progress >= m.target,
        claimed: Boolean(claimed[m.id]),
      };
    });
    const allClaimed = list.every((m) => m.claimed);
    const trioClaimed = Boolean(row.trio_claimed);
    return {
      date: row.date_key,
      list,
      trioReady: allClaimed && !trioClaimed,
      trioClaimed,
      trioReward: { gc: MISSIONS_CONFIG.trioReward.gc, sc: gcOnly ? 0 : MISSIONS_CONFIG.trioReward.sc },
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
      return { view: this._buildView(row, scAllowed), comebackDue };
    });
  }

  /** Called INSIDE SpinService.spin()'s atomic transaction. */
  recordSpinInTx(userId, { currency, winUnits = 0, betUnits = 0, bonusTriggered = false, scAllowed = true }) {
    const today = utcDateKey();
    const { row } = this._ensureRow(userId, today);
    const modes = JSON.parse(row.modes_json || '{}');
    if (currency === 'GC' || currency === 'SC') modes[currency] = true;
    const spins = (row.spins || 0) + 1;
    const bonuses = (row.bonuses || 0) + (bonusTriggered ? 1 : 0);
    const bigWins = (row.big_wins || 0) + (betUnits > 0 && winUnits >= betUnits * 10 ? 1 : 0);
    const now = nowIso();
    this.db.run(
      `UPDATE daily_missions SET spins = ?, bonuses = ?, big_wins = ?, modes_json = ?, last_visit = ?, updated_at = ?
       WHERE user_id = ? AND date_key = ?`,
      spins, bonuses, bigWins, JSON.stringify(modes), today, now, userId, today
    );
    const updated = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', userId, today);
    return this._buildView(updated, scAllowed);
  }

  claim(user, { missionId = null, trio = false } = {}, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    const today = utcDateKey();
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
    const gcOnly = Boolean(this.config.store?.entertainmentOnly || !scAllowed);

    return this.db.tx(() => {
      const { row } = this._ensureRow(user.id, today);
      const claimed = JSON.parse(row.claimed_json || '{}');
      const view = this._buildView(row, scAllowed);
      const now = nowIso();

      let rewardGc = 0;
      let rewardScCents = 0;
      let claimKey = '';

      if (trio) {
        if (view.trioClaimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Triumvirate bonus already claimed today.');
        if (!view.trioReady) throw bad('NOT_COMPLETE', 'Complete and claim all daily decrees first.');
        rewardGc = Math.round(MISSIONS_CONFIG.trioReward.gc || 0);
        rewardScCents = gcOnly ? 0 : Math.round((MISSIONS_CONFIG.trioReward.sc || 0) * 100);
        if (rewardScCents > 0 && (row.sc_awarded_cents || 0) + rewardScCents > SC_DAILY_CAP_CENTS) {
          throw new AppError(409, 'SC_CAP_REACHED', 'Daily mission SC limit reached.');
        }
        claimKey = `mission:${user.id}:${today}:trio`;
        this.db.run(
          'UPDATE daily_missions SET trio_claimed = 1, sc_awarded_cents = sc_awarded_cents + ?, updated_at = ? WHERE user_id = ? AND date_key = ?',
          rewardScCents, now, user.id, today
        );
      } else {
        const m = view.list.find((x) => x.id === missionId);
        if (!m) throw bad('UNKNOWN_MISSION', 'Unknown mission.');
        if (m.claimed) throw new AppError(409, 'ALREADY_CLAIMED', 'Mission already claimed today.');
        if (!m.complete) throw bad('NOT_COMPLETE', 'Mission is not complete yet.');
        rewardGc = Math.round(m.reward.gc || 0);
        rewardScCents = gcOnly ? 0 : Math.round((m.reward.sc || 0) * 100);
        if (rewardScCents > 0 && (row.sc_awarded_cents || 0) + rewardScCents > SC_DAILY_CAP_CENTS) {
          throw new AppError(409, 'SC_CAP_REACHED', 'Daily mission SC limit reached.');
        }
        claimed[m.id] = true;
        claimKey = `mission:${user.id}:${today}:${m.id}`;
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
          refId: trio ? 'trio' : missionId,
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
          refId: trio ? 'trio' : missionId,
        });
      }

      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'MISSION_CLAIMED',
        targetType: 'mission',
        targetId: trio ? 'trio' : missionId,
        details: { date: today, gc: rewardGc, sc: rewardScCents / 100 },
      });

      const updated = this.db.get('SELECT * FROM daily_missions WHERE user_id = ? AND date_key = ?', user.id, today);
      return {
        reward: { gc: rewardGc, sc: rewardScCents / 100 },
        view: this._buildView(updated),
        balance: this.accounts.balance(user.id),
      };
    });
  }
}
