import React from 'react';
import { Sparkles, X, ChevronRight } from 'lucide-react';

export const FTUE_STEPS = [
  {
    id: 'spin',
    stepNum: 1,
    icon: '🎰',
    title: 'SPIN & WIN NET-POSITIVE',
    body: 'Press SPIN (or Spacebar) to spin the 5×3 reels. Any 3+ adjacent matching symbols on a payline always wins MORE than your bet!',
    cta: 'Next Tip',
  },
  {
    id: 'guardian',
    stepNum: 2,
    icon: '⚡',
    title: 'AWAKEN GUARDIANS & 8 BONUSES',
    body: 'Land Bonus Chests, Lotus, Scepters, or Wilds to awaken Anubis & Bastet and trigger 8 interactive bonus games.',
    cta: 'Next Tip',
  },
  {
    id: 'meta',
    stepNum: 3,
    icon: '🪙',
    title: 'FREE DAILY COINS & EASY CHECKOUT',
    body: 'Tap GET COINS anytime for a guided 1-step-per-page coin checkout, or open VIP ⚡ for Missions, Relics, Solar Cup & 7-Day Streak.',
    cta: 'Got It — Play!',
  },
];

/**
 * FirstTimeCoach — Zero-friction 60-second contextual FTUE spotlight pill.
 * Non-blocking (never hijacks clicks or forces sign-up), auto-advances when
 * the player spins, taps a guardian, or opens a meta panel, and skippable anytime.
 */
export default function FirstTimeCoach({
  stepIndex = 0,
  onAdvance,
  onSkip,
}) {
  const step = FTUE_STEPS[stepIndex];
  if (!step) return null;

  return (
    <aside
      className="ftue-coach-pill"
      role="status"
      aria-live="polite"
      aria-label={`Quick Guide Step ${step.stepNum} of ${FTUE_STEPS.length}`}
    >
      <div className="ftue-coach-icon" aria-hidden="true">
        {step.icon}
      </div>
      <div className="ftue-coach-copy">
        <div className="ftue-coach-kicker">
          <Sparkles size={11} />
          <span>
            QUICK GUIDE • STEP {step.stepNum}/{FTUE_STEPS.length}
          </span>
        </div>
        <strong className="ftue-coach-title">{step.title}</strong>
        <p className="ftue-coach-body">{step.body}</p>
      </div>
      <div className="ftue-coach-actions">
        <button
          type="button"
          className="ftue-coach-next-btn"
          onClick={onAdvance}
        >
          <span>{step.cta}</span>
          <ChevronRight size={13} />
        </button>
        <button
          type="button"
          className="ftue-coach-skip-btn"
          onClick={onSkip}
          aria-label="Skip quick guide"
          title="Dismiss guide"
        >
          <X size={14} />
        </button>
      </div>
    </aside>
  );
}
