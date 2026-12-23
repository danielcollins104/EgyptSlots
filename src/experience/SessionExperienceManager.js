// ============================================================================
// SESSION EXPERIENCE MANAGER (`src/experience/SessionExperienceManager.js`)
// ============================================================================
// Tracks honest, transparent session accounting (wagered vs returned, net
// position, true net wins vs partial returns vs no-wins) and optional
// player-selected Session Spin Goals with natural stopping points.
// Never uses manipulative urgency or obscures cumulative spending.
// ============================================================================

import { playerPreferenceManager } from './PlayerPreferenceManager.js';

class SessionExperienceManager {
  constructor() {
    this.startedAt = Date.now();
    this.spins = 0;
    this.netWins = 0;
    this.partialReturns = 0;
    this.noWins = 0;
    this.bonuses = 0;
    this.totalWageredByCurrency = { GC: 0, SC: 0 };
    this.totalReturnedByCurrency = { GC: 0, SC: 0 };
    this.goalNotifiedForTarget = 0;
    this.goalReached = false;
    this.listeners = new Set();
  }

  recordSpinOutcome({ currency = 'GC', bet = 0, win = 0, bonusTriggered = false }) {
    const cur = currency === 'SC' ? 'SC' : 'GC';
    const betNum = Math.max(0, Number(bet) || 0);
    const winNum = Math.max(0, Number(win) || 0);

    this.spins += 1;
    this.totalWageredByCurrency[cur] = +(this.totalWageredByCurrency[cur] + betNum).toFixed(4);
    this.totalReturnedByCurrency[cur] = +(this.totalReturnedByCurrency[cur] + winNum).toFixed(4);

    if (bonusTriggered) this.bonuses += 1;

    let outcomeKind = 'no_win';
    if (winNum > 0 && winNum < betNum) {
      outcomeKind = 'partial_return';
      this.partialReturns += 1;
    } else if (winNum >= betNum && winNum > 0) {
      outcomeKind = 'net_win';
      this.netWins += 1;
    } else {
      this.noWins += 1;
    }

    const goal = playerPreferenceManager.getPrefs().sessionGoalSpins;
    let justReachedGoal = false;
    if (goal > 0 && this.spins >= goal && this.goalNotifiedForTarget !== goal) {
      this.goalNotifiedForTarget = goal;
      this.goalReached = true;
      justReachedGoal = true;
    }

    this._notify();
    return { outcomeKind, justReachedGoal, snapshot: this.getSnapshot() };
  }

  acknowledgeGoalAndContinue(newGoal = null) {
    this.goalReached = false;
    if (typeof newGoal === 'number') {
      playerPreferenceManager.update({ sessionGoalSpins: newGoal });
      this.goalNotifiedForTarget = 0;
    }
    this._notify();
  }

  resetSession() {
    this.startedAt = Date.now();
    this.spins = 0;
    this.netWins = 0;
    this.partialReturns = 0;
    this.noWins = 0;
    this.bonuses = 0;
    this.totalWageredByCurrency = { GC: 0, SC: 0 };
    this.totalReturnedByCurrency = { GC: 0, SC: 0 };
    this.goalNotifiedForTarget = 0;
    this.goalReached = false;
    this._notify();
  }

  getSnapshot() {
    const goal = playerPreferenceManager.getPrefs().sessionGoalSpins;
    const elapsedSec = Math.max(0, Math.round((Date.now() - this.startedAt) / 1000));
    return {
      startedAt: this.startedAt,
      elapsedSec,
      spins: this.spins,
      netWins: this.netWins,
      partialReturns: this.partialReturns,
      noWins: this.noWins,
      bonuses: this.bonuses,
      totalWageredByCurrency: { ...this.totalWageredByCurrency },
      totalReturnedByCurrency: { ...this.totalReturnedByCurrency },
      netByCurrency: {
        GC: +(this.totalReturnedByCurrency.GC - this.totalWageredByCurrency.GC).toFixed(2),
        SC: +(this.totalReturnedByCurrency.SC - this.totalWageredByCurrency.SC).toFixed(2),
      },
      sessionGoalSpins: goal,
      goalProgressPct: goal > 0 ? Math.min(100, Math.round((this.spins / goal) * 100)) : 0,
      goalReached: this.goalReached,
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch (err) {
        console.error('[SessionExperienceManager] listener error:', err);
      }
    }
  }
}

export const sessionExperienceManager = new SessionExperienceManager();
