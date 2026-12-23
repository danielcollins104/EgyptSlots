import React from 'react';
import { Trophy, Crown, Flame, Clock, Sparkles, X, ArrowUpRight } from 'lucide-react';
import { SOLAR_CUP_CONFIG } from '../retention/solarCup.js';

/**
 * SolarCupModal — Weekly Pharaoh's Solar Cup Tournament & Live Leaderboard.
 * Shows current ISO-week countdown, division badge, player's live rank,
 * top-5 promotion zone, weekly reward claim, and full 20-player bracket.
 */
export default function SolarCupModal({ cup, onClose }) {
  if (!cup) return null;
  const { view, claimWeeklyReward } = cup;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pharaoh's Solar Cup Weekly Leaderboard"
      className="meta-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="meta-modal-shell solar-cup-shell">
        <div className="meta-modal-header">
          <div>
            <div className="meta-modal-kicker" style={{ color: view.division.color }}>
              <Trophy size={13} />
              <span>
                WEEK {view.weekKey} • {view.division.name} DIVISION
              </span>
            </div>
            <h2 className="meta-modal-title">PHARAOH&apos;S SOLAR CUP</h2>
          </div>

          <div className="solar-cup-header-right">
            <span className="solar-cup-timer">
              <Clock size={12} /> {view.countdownLabel}
            </span>
            <button
              type="button"
              className="relic-album-close-btn"
              onClick={onClose}
              aria-label="Close Solar Cup Leaderboard"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Prior Week Reward Claim Banner */}
        {view.pendingWeeklyReward && (
          <div className="solar-cup-reward-banner">
            <div>
              <strong>
                🏆 WEEK {view.pendingWeeklyReward.weekKey} REWARD READY ({view.pendingWeeklyReward.divisionName})!
              </strong>
              <span>
                Claim +{view.pendingWeeklyReward.rewardShards} Sacred Shards for your Relic Album
              </span>
            </div>
            <button
              type="button"
              className="relic-set-claim-btn"
              onClick={claimWeeklyReward}
            >
              <Sparkles size={13} /> CLAIM +{view.pendingWeeklyReward.rewardShards}
            </button>
          </div>
        )}

        {/* Player Standing Summary */}
        <div className="solar-cup-stats-grid">
          <div className="solar-cup-stat">
            <span>YOUR RANK</span>
            <strong>
              #{view.playerRank} <small>/ {view.bracketSize}</small>
            </strong>
            <em className={view.inPromotionZone ? 'promo-yes' : ''}>
              {view.inPromotionZone ? '▲ PROMOTION ZONE (TOP 5)' : `TOP ${SOLAR_CUP_CONFIG.promotionCutoff} PROMOTE`}
            </em>
          </div>
          <div className="solar-cup-stat">
            <span>CUP POINTS</span>
            <strong className="gold">{view.points.toLocaleString()}</strong>
            <em>
              {view.playerRank === 1
                ? '👑 LEADING THE BRACKET!'
                : `${view.pointsToNextRank.toLocaleString()} pts to pass ${view.nextRankTargetName}`}
            </em>
          </div>
          <div className="solar-cup-stat">
            <span>BEST HIT THIS WEEK</span>
            <strong className="cyan">{view.bestMultiplier.toFixed(1)}×</strong>
            <em>{view.spinsThisWeek.toLocaleString()} Spins • Prize: +{view.division.rewardShards} Shards</em>
          </div>
        </div>

        {/* Scoring Rules Strip */}
        <div className="solar-cup-rules-bar">
          <span><Flame size={12} /> Spin: +{SOLAR_CUP_CONFIG.scoring.baseSpinPts}</span>
          <span>Net Win: +{SOLAR_CUP_CONFIG.scoring.multiplierScale}/×</span>
          <span>2×/3×/5×+ Streak: +75/+150/+400</span>
          <span>1×3 Wild: +{SOLAR_CUP_CONFIG.scoring.expandingWildBonus}</span>
          <span>Bonus: +{SOLAR_CUP_CONFIG.scoring.bonusTriggerBonus}</span>
          <span>10×+ Hit: +{SOLAR_CUP_CONFIG.scoring.bigWinBonus}</span>
        </div>

        {/* Full 20-Player Ranked Bracket */}
        <div className="solar-cup-list">
          {view.leaderboard.map((row) => (
            <div
              key={row.id}
              className={`solar-cup-row ${row.isPlayer ? 'is-player' : ''} ${
                row.inPromotionZone ? 'in-promo' : ''
              }`}
            >
              <div className="solar-cup-rank">
                {row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`}
              </div>
              <div className="solar-cup-avatar" aria-hidden="true">
                {row.avatar}
              </div>
              <div className="solar-cup-name">
                <strong>{row.name}</strong>
                {row.isPlayer && <span className="solar-cup-you-pill">YOU</span>}
                {row.inPromotionZone && (
                  <span className="solar-cup-promo-tag">
                    <ArrowUpRight size={11} /> TOP 5
                  </span>
                )}
              </div>
              <div className="solar-cup-pts">
                {row.points.toLocaleString()} <span>PTS</span>
              </div>
            </div>
          ))}
        </div>

        {view.nextDivision && (
          <div className="solar-cup-footer-note">
            <Crown size={13} /> Reach <strong>{view.nextDivision.minPoints.toLocaleString()} pts</strong> to ascend to{' '}
            <strong style={{ color: view.nextDivision.color }}>{view.nextDivision.name}</strong> (+
            {view.nextDivision.rewardShards} weekly Sacred Shards).
          </div>
        )}
      </div>
    </div>
  );
}
