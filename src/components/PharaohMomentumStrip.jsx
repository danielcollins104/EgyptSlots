import React, { memo } from 'react';
import { ChevronRight } from 'lucide-react';
import { tactileImpact } from '../plugins/tactileImpactPlugin';
import { soundEngine } from '../audio/soundEngine';

const COMFORT_META = {
  cinema: { icon: '🎬', label: 'Cinema', title: 'Anticipation Mode: Cinema (Full suspense & spotlight). Tap to switch.' },
  balanced: { icon: '⚖️', label: 'Balanced', title: 'Anticipation Mode: Balanced (Crisp suspense, no zoom). Tap to switch.' },
  calm: { icon: '🌿', label: 'Calm', title: 'Anticipation Mode: Calm Flow (Instant stops, reduced motion). Tap to switch.' },
};

/**
 * PharaohMomentumStrip — One cohesive, zero-clutter live stage bar uniting:
 *  - Emotional Pacing Phase (Welcome / Flow / Heating Up / Peak)
 *  - Goal-Gradient & Zeigarnik "Next Unlock / Claimable Reward" progress bar
 *  - 1-Tap Ethical Player Agency (Cinema / Balanced / Calm suspense mode)
 *  - Non-Intrusive Value Conversion Cue (Royal Pass / Cashout Bridge / VIP Chest)
 *  - Optional Ethical Breather Check-In after extended play
 */
const PharaohMomentumStrip = memo(function PharaohMomentumStrip({
  momentum,
  comfortProfileId = 'cinema',
  onCycleComfortProfile,
  onNavigate,
  onOpenSessionSummary,
  isSpinning = false,
}) {
  if (!momentum || !momentum.primaryGoal) return null;

  const {
    phase,
    phaseLabel,
    phaseIcon,
    phaseAccent,
    primaryGoal,
    conversionCue,
    honestSession,
  } = momentum;

  const comfort = COMFORT_META[comfortProfileId] || COMFORT_META.cinema;

  const handleGoalClick = () => {
    tactileImpact.onButtonClick();
    soundEngine.playButtonClick(primaryGoal.isClaimable ? 680 : 540);
    onNavigate?.(primaryGoal.targetPanel, primaryGoal);
  };

  const handleCueClick = () => {
    if (!conversionCue) return;
    tactileImpact.onButtonClick();
    soundEngine.playButtonClick(620);
    onNavigate?.(conversionCue.targetPanel, conversionCue);
  };

  const handleComfortClick = () => {
    tactileImpact.onButtonClick();
    soundEngine.playButtonClick(500);
    onCycleComfortProfile?.();
  };

  const handleBreatherClick = () => {
    tactileImpact.onButtonClick();
    soundEngine.playButtonClick(460);
    onOpenSessionSummary?.();
  };

  return (
    <div
      className={`pharaoh-momentum-strip phase-${phase} ${primaryGoal.isClaimable ? 'has-claimable' : ''} ${
        isSpinning ? 'is-spinning' : ''
      }`}
      role="region"
      aria-label="Temple Momentum and Next Reward Progress"
      style={{ '--pms-accent': primaryGoal.accent || phaseAccent || '#ffd24a' }}
    >
      {/* 1. Emotional Pacing Pill */}
      <div
        className="pms-phase-pill"
        style={{ borderColor: phaseAccent, color: phaseAccent }}
        title={`Current temple rhythm: ${phaseLabel}`}
      >
        <span className="pms-phase-icon" aria-hidden="true">
          {phaseIcon}
        </span>
        <span className="pms-phase-text">{phaseLabel}</span>
      </div>

      {/* 2. Primary Goal-Gradient / Zeigarnik Next Milestone Pill */}
      <button
        type="button"
        className={`pms-goal-btn ${primaryGoal.isClaimable ? 'claimable' : ''}`}
        onClick={handleGoalClick}
        title={`${primaryGoal.title} — ${primaryGoal.detail}`}
      >
        <span className="pms-goal-icon" aria-hidden="true">
          {primaryGoal.icon}
        </span>
        <span className="pms-goal-body">
          <span className="pms-goal-top">
            <strong className="pms-goal-title">{primaryGoal.title}</strong>
            <span className="pms-goal-detail">{primaryGoal.detail}</span>
          </span>
          <span className="pms-goal-bar-track" aria-hidden="true">
            <span
              className="pms-goal-bar-fill"
              style={{
                width: `${Math.max(4, Math.min(100, primaryGoal.progressPct || 0))}%`,
                background: primaryGoal.isClaimable
                  ? 'linear-gradient(90deg, #10b981, #34d399, #fde047)'
                  : `linear-gradient(90deg, ${primaryGoal.accent || '#f59e0b'}, #fde047)`,
              }}
            />
          </span>
        </span>
        <span className="pms-goal-cta">
          <span>{primaryGoal.actionLabel}</span>
          <ChevronRight size={13} />
        </span>
      </button>

      {/* 3. Right Cluster: Contextual Value Cue + 1-Tap Ethical Agency + Breather */}
      <div className="pms-right-actions">
        {conversionCue && !primaryGoal.isClaimable && (
          <button
            type="button"
            className={`pms-cue-btn cue-${conversionCue.kind}`}
            onClick={handleCueClick}
            title={conversionCue.title}
          >
            <span>{conversionCue.label}</span>
          </button>
        )}

        <button
          type="button"
          className={`pms-comfort-btn mode-${comfortProfileId}`}
          onClick={handleComfortClick}
          title={comfort.title}
          aria-label={`Play pace mode: ${comfort.label}. Tap to change.`}
        >
          <span aria-hidden="true">{comfort.icon}</span>
          <span className="pms-comfort-label">{comfort.label}</span>
        </button>

        {honestSession?.suggestBreather && (
          <button
            type="button"
            className="pms-breather-btn"
            onClick={handleBreatherClick}
            title="View your honest session summary or take a quick breather"
            aria-label="Session check-in and summary"
          >
            ☕ {honestSession.elapsedMin > 0 ? `${honestSession.elapsedMin}m` : 'Goal'}
          </button>
        )}
      </div>
    </div>
  );
});

export default PharaohMomentumStrip;
