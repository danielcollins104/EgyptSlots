// ============================================================================
// UNIFIED EXPERIENCE EVENT MANAGER (`src/experience/ExperienceEventManager.js`)
// ============================================================================
// Single event-driven coordinator subscribing to `slotEventBus`.
// Ensures every gameplay event triggers synchronized, proportional, honest
// Audio, Haptics, Visual State, Session Accounting, and Telemetry.
// ============================================================================

import { slotEventBus } from '../engine/math/EventBus.js';
import { playerPreferenceManager } from './PlayerPreferenceManager.js';
import { audioExperienceEngine } from './AudioExperienceEngine.js';
import { hapticFeedbackEngine } from './HapticFeedbackEngine.js';
import { visualFeedbackEngine } from './VisualFeedbackEngine.js';
import { sessionExperienceManager } from './SessionExperienceManager.js';
import { experienceAnalytics } from './ExperienceAnalytics.js';
import { tactileImpact } from '../plugins/tactileImpactPlugin.js';

/**
 * Classify a spin payout honestly per Dixon et al. (2013) & Barton et al. (2017):
 * - 'net_win': totalWin >= totalBet (and totalWin > 0)
 * - 'partial_return': 0 < totalWin < totalBet (formerly "Loss Disguised as Win")
 * - 'no_win': totalWin <= 0
 */
export function classifySpinOutcome(totalWin, totalBet) {
  const win = Math.max(0, Number(totalWin) || 0);
  const bet = Math.max(0, Number(totalBet) || 0);
  if (win <= 0) return 'no_win';
  if (bet > 0 && win < bet) return 'partial_return';
  return 'net_win';
}

class ExperienceEventManager {
  constructor() {
    this._initialized = false;
    this._unsubs = [];
  }

  init() {
    if (this._initialized) return;
    this._initialized = true;

    playerPreferenceManager.init();
    audioExperienceEngine.init();
    visualFeedbackEngine.setState('idle');

    this._unsubs.push(
      slotEventBus.on('exp:ui_tap', () => {
        hapticFeedbackEngine.trigger('ui:tap', 35);
        experienceAnalytics.increment('ui_tap');
      }),

      slotEventBus.on('exp:spin_start', () => {
        visualFeedbackEngine.setState('spinning');
        // Native press haptic is fired immediately by tactileImpact.onSpinStart()
        // so this coordinator only records telemetry and visual state.
        experienceAnalytics.markSpinRequested();
      }),

      slotEventBus.on('exp:reel_stop', ({ isSpecial = false } = {}) => {
        // Column-lock haptics are synchronized by tactileImpact.onReelStop /
        // onSpecialTileSlam in the reel engine; skip a second pulse here.
        void isSpecial;
      }),

      slotEventBus.on('exp:anticipation_start', () => {
        visualFeedbackEngine.setState('anticipation');
        experienceAnalytics.increment('anticipation_start');
      }),

      slotEventBus.on('exp:spin_outcome', (payload = {}) => {
        const {
          currency = 'GC',
          bet = 0,
          win = 0,
          isBig = false,
          bonusTriggered = false,
        } = payload;

        experienceAnalytics.markSpinResolved();
        const { outcomeKind, justReachedGoal } = sessionExperienceManager.recordSpinOutcome({
          currency,
          bet,
          win,
          bonusTriggered,
        });

        experienceAnalytics.increment(`outcome_${outcomeKind}`);

        if (bonusTriggered) {
          visualFeedbackEngine.setState('bonus');
          audioExperienceEngine.onOutcome('bonus', { isBig: true });
          hapticFeedbackEngine.trigger('bonus:trigger', 200);
          tactileImpact.onBonusTrigger();
        } else if (outcomeKind === 'net_win') {
          visualFeedbackEngine.setState(isBig ? 'big_win' : 'net_win');
          audioExperienceEngine.onOutcome('net_win', { isBig });
          hapticFeedbackEngine.trigger(isBig ? 'spin:big_win' : 'spin:net_win', 120);
          tactileImpact.onWinCelebration(isBig ? 'big' : 'standard');
        } else if (outcomeKind === 'partial_return') {
          visualFeedbackEngine.setState('partial_return');
          audioExperienceEngine.onOutcome('partial_return');
          hapticFeedbackEngine.trigger('spin:partial_return', 120);
          // Honest Anti-LDW tactile: gentle light tick, never full win celebration
          tactileImpact.onButtonClick();
        } else {
          visualFeedbackEngine.setState('idle');
          audioExperienceEngine.onOutcome('no_win');
        }

        if (justReachedGoal) {
          audioExperienceEngine.onGoalReached();
          hapticFeedbackEngine.trigger('goal:reached', 300);
          tactileImpact.onFlowStreak();
          experienceAnalytics.increment('session_goal_reached');
        }
      }),

      slotEventBus.on('exp:celebration_end', () => {
        visualFeedbackEngine.setState('idle');
        audioExperienceEngine.onCelebrationEnd();
      }),

      slotEventBus.on('exp:guardian_strike', () => {
        hapticFeedbackEngine.trigger('guardian:strike', 120);
        experienceAnalytics.increment('guardian_strike');
      })
    );
  }

  emit(event, payload) {
    if (!this._initialized) this.init();
    slotEventBus.emit(event, payload);
  }

  dispose() {
    for (const unsub of this._unsubs) {
      try { unsub(); } catch {}
    }
    this._unsubs = [];
    this._initialized = false;
  }
}

export const experienceEventManager = new ExperienceEventManager();
