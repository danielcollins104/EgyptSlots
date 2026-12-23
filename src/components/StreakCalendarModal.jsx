import React from 'react';
import { Shield, Calendar, Sparkles, Check, Crown, X } from 'lucide-react';

/**
 * StreakCalendarModal — 7-Day Escalating Solar Streak Calendar + Ankh Streak Shield.
 * Rewards consecutive daily visits with escalating Sacred Shards (for Relic Album forging)
 * and Ankh Streak Shields that automatically protect a 1-day missed visit.
 */
export default function StreakCalendarModal({ streak, onClose }) {
  if (!streak) return null;
  const { view, claimToday } = streak;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="7-Day Pharaoh's Solar Streak Calendar"
      className="meta-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="meta-modal-shell streak-cal-shell">
        <div className="meta-modal-header">
          <div>
            <div className="meta-modal-kicker" style={{ color: '#fbbf24' }}>
              <Calendar size={13} />
              <span>
                DAY {Math.max(1, view.streakDay)} STREAK • {view.completedCycles} FULL CYCLE
                {view.completedCycles === 1 ? '' : 'S'} COMPLETED
              </span>
            </div>
            <h2 className="meta-modal-title">7-DAY SOLAR STREAK CALENDAR</h2>
          </div>

          <button
            type="button"
            className="relic-album-close-btn"
            onClick={onClose}
            aria-label="Close Streak Calendar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Ankh Streak Shield Status Strip */}
        <div className="streak-shield-bar">
          <div className="streak-shield-info">
            <Shield size={16} color="#00f0ff" />
            <div>
              <strong>
                ANKH STREAK SHIELDS: {view.shields} / {view.maxShields}
              </strong>
              <span>
                48h Solar Grace + Ankh Shields protect your streak automatically — missing a few days only steps back 1 day, never a harsh reset!
              </span>
            </div>
          </div>
        </div>

        {view.shieldSavedBanner && (
          <div className="streak-shield-saved-banner">
            🛡️ <strong>ANKH SHIELD ACTIVATED!</strong> Your streak survived a missed day — claim today&apos;s
            milestone to keep climbing!
          </div>
        )}

        {view.gentleStepBackBanner && (
          <div className="streak-shield-saved-banner">
            🌅 <strong>WELCOME BACK, PHARAOH!</strong> Your progress stayed protected with a gentle 1-day step-back instead of resetting to Day 1!
          </div>
        )}

        {/* 7-Day Escalating Milestone Cards */}
        <div className="streak-days-grid">
          {view.days.map((d) => (
            <div
              key={d.day}
              className={`streak-day-card ${d.claimed ? 'claimed' : ''} ${
                d.claimable ? 'claimable' : ''
              } ${d.day === 7 ? 'day-seven-grand' : ''}`}
            >
              <div className="streak-day-top">
                <span className="streak-day-num">DAY {d.day}</span>
                {d.claimed && (
                  <span className="streak-claimed-pill">
                    <Check size={11} /> CLAIMED
                  </span>
                )}
                {d.claimable && <span className="streak-ready-pill">TODAY!</span>}
              </div>

              <div className="streak-day-icon" aria-hidden="true">
                {d.icon}
              </div>
              <div className="streak-day-title">{d.title}</div>

              <div className="streak-day-reward">
                <Sparkles size={12} /> +{d.shards} Shards
              </div>
              {d.shields > 0 && (
                <div className="streak-day-bonus">
                  <Shield size={11} /> +{d.shields} Ankh Shield
                </div>
              )}

              {d.claimable && (
                <button
                  type="button"
                  className="streak-claim-btn"
                  onClick={claimToday}
                >
                  {d.day === 7 ? (
                    <>
                      <Crown size={13} /> CLAIM DAY 7
                    </>
                  ) : (
                    `CLAIM DAY ${d.day}`
                  )}
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="streak-cal-footer">
          {view.canClaimToday ? (
            <button
              type="button"
              className="streak-primary-cta"
              onClick={claimToday}
            >
              <Sparkles size={15} /> CLAIM DAY {view.nextClaimDay} SOLAR REWARD NOW
            </button>
          ) : (
            <div className="streak-done-note">
              ✓ Today&apos;s streak reward is claimed! Return tomorrow for{' '}
              <strong>Day {(view.streakDay % 7) + 1}</strong> (+
              {view.days[view.streakDay % 7]?.shards} Sacred Shards).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
