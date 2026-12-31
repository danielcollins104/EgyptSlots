import React, { useEffect, useRef, useState } from 'react';
import { Shield, Calendar, Sparkles, Check, Crown, X, Lock, ArrowRight, Gem } from 'lucide-react';

/**
 * StreakCalendarModal — 7-Day Escalating Solar Streak Calendar + Ankh Streak Shield.
 * Clearly communicates:
 *  - Linear 1-per-day free daily check-in (no guessing or choosing between days)
 *  - Exact status of every day (Claimed / Tap to Claim Today / Unlocks Tomorrow / Locked)
 *  - What Sacred Shards & Ankh Shields do
 *  - Clear forward actions ("Back to Reels" and "Open Relic Album")
 */
export default function StreakCalendarModal({
  streak,
  onClose,
  onOpenRelicAlbum = null,
  totalShards = null,
}) {
  const [justClaimed, setJustClaimed] = useState(null);
  const [lockedHint, setLockedHint] = useState(null);
  const hintTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    };
  }, []);

  if (!streak) return null;
  const { view, claimToday } = streak;

  const nextUpcomingDay = view.canClaimToday
    ? view.nextClaimDay
    : (view.streakDay % 7) + 1;
  const nextUpcomingReward = view.days[(nextUpcomingDay || 1) - 1] || view.days[0];
  const claimableDayObj = view.canClaimToday
    ? view.days.find((d) => d.claimable) || nextUpcomingReward
    : null;
  const tomorrowDayNum = (view.streakDay % 7) + 1;
  const tomorrowReward = view.days[tomorrowDayNum - 1];

  const handleClaim = () => {
    if (!view.canClaimToday) return;
    const claimedDay = claimableDayObj;
    const res = claimToday();
    setLockedHint(null);
    if (res?.ok !== false && claimedDay) {
      setJustClaimed({
        day: claimedDay.day,
        title: claimedDay.title,
        shards: claimedDay.shards,
        shields: claimedDay.shields || 0,
      });
    }
  };

  const handleLockedDayClick = (d) => {
    const msg = view.canClaimToday
      ? `Rewards unlock in order (1 per day). Tap Day ${view.nextClaimDay} to claim today's reward first — Day ${d.day} unlocks on a future visit.`
      : `Today's check-in is already claimed! Day ${d.day} unlocks automatically on a future daily visit (Day ${tomorrowDayNum} is next tomorrow).`;
    setLockedHint(msg);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => {
      setLockedHint(null);
      hintTimerRef.current = null;
    }, 4500);
  };

  const progressCompleted = view.days.filter((d) => d.claimed).length;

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
                {progressCompleted} OF 7 DAYS CLAIMED
                {view.completedCycles > 0
                  ? ` • ${view.completedCycles} FULL CYCLE${view.completedCycles === 1 ? '' : 'S'} COMPLETED`
                  : ' • FREE DAILY CHECK-IN'}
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

        {/* Clear "What To Do Now" Status & How-It-Works Banner */}
        <div
          className={`streak-guide-banner ${
            view.canClaimToday ? 'ready' : justClaimed ? 'celebrating' : 'complete'
          }`}
        >
          {view.canClaimToday && claimableDayObj ? (
            <>
              <div className="streak-guide-headline">
                <Sparkles size={16} color="#ffd24a" />
                <strong>
                  YOUR ACTION TODAY: Tap Day {claimableDayObj.day} below to collect +{claimableDayObj.shards} free Sacred Shards
                  {claimableDayObj.shields > 0 ? ` + ${claimableDayObj.shields} Ankh Shield` : ''}
                </strong>
              </div>
              <p className="streak-guide-sub">
                No picking or strategy needed — rewards unlock automatically in order, 1 per day you visit.
                Spend Sacred Shards in the <strong>Relic Album</strong> to forge missing relics.
              </p>
            </>
          ) : justClaimed ? (
            <>
              <div className="streak-guide-headline">
                <Check size={16} color="#34d399" />
                <strong>
                  DAY {justClaimed.day} CLAIMED! +{justClaimed.shards} Sacred Shards
                  {justClaimed.shields > 0 ? ` & +${justClaimed.shields} Ankh Shield` : ''} added to your account.
                </strong>
              </div>
              <p className="streak-guide-sub">
                You&apos;re all done here for today! Tap <strong>Back to Reels</strong> to keep spinning, or return
                tomorrow to unlock <strong>Day {tomorrowDayNum}</strong> (+{tomorrowReward?.shards} Shards).
              </p>
            </>
          ) : (
            <>
              <div className="streak-guide-headline">
                <Check size={16} color="#34d399" />
                <strong>TODAY&apos;S CHECK-IN COMPLETE — NOTHING ELSE TO CLICK TODAY</strong>
              </div>
              <p className="streak-guide-sub">
                Rewards unlock 1 per day in order (no picking needed). Come back tomorrow to claim{' '}
                <strong>Day {tomorrowDayNum}</strong> (+{tomorrowReward?.shards} Sacred Shards), or head back to the reels now.
              </p>
            </>
          )}
        </div>

        {/* Ankh Streak Shield Status Strip */}
        <div className="streak-shield-bar">
          <div className="streak-shield-info">
            <Shield size={16} color="#00f0ff" />
            <div>
              <strong>
                ANKH STREAK SHIELDS: {view.shields} / {view.maxShields} (AUTO-ACTIVE)
              </strong>
              <span>
                No activation needed — 48h Solar Grace &amp; Ankh Shields protect your streak automatically if you miss a day.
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

        {lockedHint && (
          <div className="streak-locked-hint" role="status" aria-live="polite">
            <Lock size={13} />
            <span>{lockedHint}</span>
          </div>
        )}

        {/* 7-Day Escalating Milestone Cards */}
        <div className="streak-days-grid">
          {view.days.map((d) => {
            const isTomorrow = !view.canClaimToday && !d.claimed && d.day === tomorrowDayNum;
            const isLocked = !d.claimed && !d.claimable;

            if (d.claimable) {
              return (
                <button
                  key={d.day}
                  type="button"
                  onClick={handleClaim}
                  className={`streak-day-card claimable is-interactive ${
                    d.day === 7 ? 'day-seven-grand' : ''
                  }`}
                  aria-label={`Claim Day ${d.day}: ${d.title}, +${d.shards} Sacred Shards`}
                >
                  <div className="streak-day-top">
                    <span className="streak-day-num">DAY {d.day}</span>
                    <span className="streak-ready-pill">TAP TO CLAIM</span>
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

                  <span className="streak-claim-btn" aria-hidden="true">
                    {d.day === 7 ? (
                      <>
                        <Crown size={13} /> CLAIM DAY 7
                      </>
                    ) : (
                      `CLAIM DAY ${d.day}`
                    )}
                  </span>
                </button>
              );
            }

            return (
              <div
                key={d.day}
                role={isLocked ? 'button' : undefined}
                tabIndex={isLocked ? 0 : undefined}
                onClick={isLocked ? () => handleLockedDayClick(d) : undefined}
                onKeyDown={
                  isLocked
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleLockedDayClick(d);
                        }
                      }
                    : undefined
                }
                aria-disabled={isLocked ? 'true' : undefined}
                className={`streak-day-card ${d.claimed ? 'claimed' : ''} ${
                  isTomorrow ? 'upcoming-next' : ''
                } ${isLocked && !isTomorrow ? 'locked' : ''} ${
                  d.day === 7 ? 'day-seven-grand' : ''
                }`}
              >
                <div className="streak-day-top">
                  <span className="streak-day-num">DAY {d.day}</span>
                  {d.claimed && (
                    <span className="streak-claimed-pill">
                      <Check size={11} /> CLAIMED
                    </span>
                  )}
                  {isTomorrow && (
                    <span className="streak-tomorrow-pill">
                      <Lock size={10} /> TOMORROW
                    </span>
                  )}
                  {isLocked && !isTomorrow && (
                    <span className="streak-locked-pill">
                      <Lock size={10} /> LOCKED
                    </span>
                  )}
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

                {isLocked && (
                  <div className="streak-day-status-note">
                    {isTomorrow ? 'Unlocks tomorrow' : `Unlocks on Day ${d.day}`}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Clear Forward Actions Footer */}
        <div className="streak-cal-footer">
          {view.canClaimToday && claimableDayObj ? (
            <div className="streak-footer-actions">
              <button
                type="button"
                className="streak-primary-cta"
                onClick={handleClaim}
              >
                <Sparkles size={15} /> CLAIM DAY {claimableDayObj.day} REWARD (+{claimableDayObj.shards} SHARDS)
              </button>
              <button
                type="button"
                className="streak-secondary-cta"
                onClick={onClose}
              >
                Back to Reels
              </button>
            </div>
          ) : (
            <div className="streak-footer-actions">
              <button
                type="button"
                className="streak-primary-cta back-to-reels"
                onClick={onClose}
              >
                <span>Back to Reels &amp; Spin</span>
                <ArrowRight size={16} />
              </button>
              {onOpenRelicAlbum && (
                <button
                  type="button"
                  className="streak-secondary-cta"
                  onClick={onOpenRelicAlbum}
                >
                  <Gem size={14} />
                  <span>
                    Spend Shards in Relic Album
                    {typeof totalShards === 'number' ? ` (${totalShards.toLocaleString()})` : ''}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
