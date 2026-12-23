import React, { memo } from 'react';
import { JACKPOT_TIERS, getTierSeedUnits } from '../config/jackpotConfig';

const SC_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const GC_FORMATTER = new Intl.NumberFormat('en-US');

/**
 * Server-Authoritative 4-Tier Jackpot Display Marquee (`JackpotMarqueeBar`):
 * - Fixed tiers (MINI 20x, MINOR 50x) display exact bet-scaled values (`currentBet * baseMultiplier`).
 * - Progressive tiers (MAJOR, GRAND) display exact server-synced pool balances from `/api/jackpots/state`
 *   and live `spin.jackpotPools` responses — ZERO fabricated client-side ticks!
 * - Clicking the marquee opens the transparent Jackpots & Rules disclosure panel.
 */
const JackpotMarqueeBar = memo(function JackpotMarqueeBar({
  currencyMode = 'GC',
  currentBet = 375,
  isSpinning = false,
  hasWin = false,
  livePools = null,
  activeJackpotTier = null,
  onOpenRules = null,
}) {
  const poolById = new Map(
    Array.isArray(livePools) ? livePools.map((p) => [p.id, p]) : []
  );

  const formatAmount = (tier) => {
    const live = poolById.get(tier.id);
    if (tier.type === 'fixed') {
      const val = currentBet * tier.baseMultiplier;
      return currencyMode === 'SC'
        ? `$${SC_FORMATTER.format(val)}`
        : `${GC_FORMATTER.format(Math.round(val))} GC`;
    }
    // Progressive tier: always authoritative server value (or exact official seed before first fetch)
    let amount = live?.currentAmount;
    if (!Number.isFinite(amount)) {
      const seedUnits = getTierSeedUnits(tier, currencyMode);
      amount = currencyMode === 'SC' ? seedUnits / 100 : seedUnits;
    }
    return currencyMode === 'SC'
      ? `$${SC_FORMATTER.format(amount)}`
      : `${GC_FORMATTER.format(Math.round(amount))} GC`;
  };

  return (
    <div
      className={`jackpot-marquee-bar ${isSpinning ? 'spinning' : ''} ${hasWin ? 'winning' : ''} ${activeJackpotTier ? 'jackpot-hit-active' : ''}`}
      onClick={onOpenRules || undefined}
      role={onOpenRules ? 'button' : undefined}
      tabIndex={onOpenRules ? 0 : undefined}
      onKeyDown={
        onOpenRules
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenRules();
              }
            }
          : undefined
      }
      title="Tap to view transparent Jackpot odds, progressive rules & recent verified winners"
      style={onOpenRules ? { cursor: 'pointer' } : undefined}
    >
      <div className="jackpot-marquee-glass-back" />
      <div className="jackpot-marquee-items">
        {JACKPOT_TIERS.map((tier) => {
          const isHit = activeJackpotTier === tier.id;
          const badge = tier.type === 'progressive' ? 'PROG' : `${tier.baseMultiplier}×`;
          return (
            <div
              key={tier.id}
              className={`jackpot-tier-card tier-${tier.id} ${isHit ? 'tier-hit-pulse' : ''}`}
              style={{ '--tier-color': tier.color, '--tier-highlight': tier.gemHighlight }}
            >
              <div className="jackpot-gem-crest">
                <span className="gem-dot" />
              </div>
              <div className="jackpot-content">
                <span className="jackpot-tier-name">
                  {tier.name}{' '}
                  <small style={{ opacity: 0.72, fontSize: '0.68em', letterSpacing: '0.04em' }}>
                    {badge}
                  </small>
                </span>
                <span className="jackpot-tier-amount" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {formatAmount(tier)}
                </span>
              </div>
              <div className="jackpot-shimmer-sweep" />
            </div>
          );
        })}
      </div>
    </div>
  );
});

export default JackpotMarqueeBar;
