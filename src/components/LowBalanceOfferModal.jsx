import React from 'react';
import {
  X,
  Sparkles,
  Coins,
  Gem,
  Crown,
  Flame,
  ArrowRight,
  Gift,
  Gamepad2,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { computeBonusSc } from '../config/sweepstakesConfig';
import { JACKPOT_TIERS, getTierSeedUnits } from '../config/jackpotConfig';

export const REFILL_PACKAGES = [
  {
    id: 'pkg_starter',
    tierTitle: 'Starter',
    priceUsd: 4.99,
    originalPriceUsd: 9.99,
    goldCoins: 10000,
    freeSweepsCoins: computeBonusSc(4.99),
    badge: '50% OFF',
    tagline: '10,000 GC + 5 Free Promotional SC',
    image: '/assets/store/pkg_starter.jpg',
    relicArt: '/assets/store/pkg_starter.jpg',
    savings: 'Includes 5 Free SC',
  },
  {
    id: 'pkg_bronze',
    tierTitle: 'Bronze',
    priceUsd: 9.99,
    originalPriceUsd: 16.99,
    goldCoins: 25000,
    freeSweepsCoins: computeBonusSc(9.99),
    badge: 'POPULAR REFILL',
    tagline: '25,000 GC + 10 Free Promotional SC',
    image: '/assets/store/pkg_bronze.jpg',
    relicArt: '/assets/store/pkg_bronze.jpg',
    savings: 'Includes 10 Free SC',
  },
  {
    id: 'pkg_silver',
    tierTitle: 'Silver',
    priceUsd: 19.99,
    originalPriceUsd: 34.99,
    goldCoins: 60000,
    freeSweepsCoins: computeBonusSc(19.99),
    badge: '🔥 BEST VALUE',
    tagline: '60,000 GC + 20 Free Promotional SC',
    image: '/assets/store/pkg_silver.jpg',
    relicArt: '/assets/store/pkg_silver.jpg',
    savings: 'Includes 20 Free SC',
    recommended: true,
  },
  {
    id: 'pkg_gold',
    tierTitle: 'Gold',
    priceUsd: 49.99,
    originalPriceUsd: 79.99,
    goldCoins: 175000,
    freeSweepsCoins: computeBonusSc(49.99),
    badge: '👑 VIP VALUE',
    tagline: '175,000 GC + 50 Free Promotional SC',
    image: '/assets/store/pkg_gold.jpg',
    relicArt: '/assets/store/pkg_gold.jpg',
    savings: 'Includes 50 Free SC',
  },
];

export default function LowBalanceOfferModal({
  isOpen,
  onClose,
  currencyMode = 'SC',
  balance = 0,
  goldCoins = 0,
  onSelectPackage,
  onOpenStore,
  onSwitchToGC,
  onClaimDailyBonus,
  onClaimLast50Boost = null,
  claimingLast50Boost = false,
  canClaimDaily = false,
  dailyReward = { gc: 2000, sc: 1 },
  claimingDaily = false,
  scAllowed = true,
  grandPoolAmount = null,
}) {
  if (!isOpen) return null;

  // Honest server-synced Grand Progressive Pool (never fabricated client-side ticks!)
  const grandTier = JACKPOT_TIERS.find((t) => t.id === 'grand');
  const fallbackGrandSc = (grandTier ? getTierSeedUnits(grandTier, 'SC') : 187500) / 100;
  const liveRescueJackpot =
    Number.isFinite(grandPoolAmount) && grandPoolAmount > 0 ? grandPoolAmount : fallbackGrandSc;

  const isSC = currencyMode === 'SC';
  const packages = REFILL_PACKAGES;

  const handleClaim = (pkg) => {
    soundEngine.playButtonClick(620);
    if (onSelectPackage) {
      onSelectPackage(pkg);
    } else if (onOpenStore) {
      onOpenStore();
    }
  };

  const handleDismiss = () => {
    soundEngine.playButtonClick(400);
    onClose();
  };

  const handleSwitchToGC = () => {
    soundEngine.playButtonClick(660);
    if (onSwitchToGC) {
      onSwitchToGC();
    }
    onClose();
  };

  const handleDailyClaim = () => {
    soundEngine.playWin(false);
    if (onClaimDailyBonus) {
      onClaimDailyBonus();
    }
  };

  return (
    <div className="low-balance-modal-backdrop" onClick={handleDismiss}>
      <div
        className="low-balance-modal-dialog rescue-compact-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="low-balance-title"
      >
        <button
          className="low-balance-close-btn"
          onClick={handleDismiss}
          aria-label="Close offer"
        >
          <X size={18} />
        </button>

        {/* Compact Header */}
        <div className="low-balance-modal-header">
          <div className="rescue-urgent-pill">
            <Flame size={12} className="flame-icon" />
            <span>QUICK COIN REFILL</span>
          </div>

          <h2 id="low-balance-title" className="rescue-modal-title">
            GET COINS &amp; FREE SC
          </h2>

          <div className="rescue-live-jackpot-strip">
            <span>Balance: {isSC ? `$${Number(balance).toFixed(2)} SC` : `${Number(balance).toLocaleString()} GC`}</span>
            <span>•</span>
            <span>Jackpot: ${liveRescueJackpot.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
          </div>
        </div>

        {/* Daily Reward Banner (if eligible) */}
        {canClaimDaily && (
          <div className="rescue-daily-claim-bar">
            <div className="daily-claim-left">
              <Gift size={16} className="gift-bounce-icon" />
              <span className="daily-claim-title">
                {scAllowed && Number(dailyReward?.sc || 0) > 0
                  ? `FREE DAILY BONUS COIN: +${Number(dailyReward.sc).toFixed(2)} SC (+${Number(dailyReward.gc || 2000).toLocaleString()} GC)`
                  : `FREE DAILY BONUS COIN: +${Number(dailyReward?.gc || 2000).toLocaleString()} GC`}
              </span>
            </div>
            <button
              type="button"
              className="daily-claim-btn"
              disabled={claimingDaily}
              onClick={handleDailyClaim}
            >
              <span>{claimingDaily ? 'CLAIMING...' : 'CLAIM COIN'}</span>
              <Sparkles size={12} />
            </button>
          </div>
        )}

        {/* Free Safety-Net Boost Banner (when GC <= 50) */}
        {!isSC && goldCoins <= 50 && onClaimLast50Boost && (
          <div className="rescue-daily-claim-bar">
            <div className="daily-claim-left">
              <Sparkles size={16} className="gift-bounce-icon" />
              <span className="daily-claim-title">
                FREE SAFETY-NET BOOST: INSTANT GOLD COINS TO KEEP SPINNING!
              </span>
            </div>
            <button
              type="button"
              className="daily-claim-btn"
              disabled={claimingLast50Boost}
              onClick={async () => {
                await onClaimLast50Boost();
                onClose?.();
              }}
            >
              <span>{claimingLast50Boost ? 'BOOSTING...' : 'CLAIM FREE GC'}</span>
              <Sparkles size={12} />
            </button>
          </div>
        )}

        {/* 2x2 Compact Package Grid */}
        <div className="rescue-packages-grid rescue-compact-grid">
          {packages.map((pkg) => {
            const isRec = pkg.recommended;
            return (
              <div
                key={pkg.id}
                className={`rescue-package-card ${isRec ? 'recommended' : ''}`}
                onClick={() => handleClaim(pkg)}
              >
                {pkg.badge && (
                  <div className={`rescue-badge-tag ${isRec ? 'rec-badge' : ''}`}>
                    {pkg.badge}
                  </div>
                )}

                <img
                  src={pkg.relicArt}
                  alt=""
                  className="rescue-relic-emblem"
                  draggable={false}
                />

                <div className="rescue-gc-row">
                  <Coins size={14} className="gc-icon-gold" />
                  <span className="rescue-gc-val">{pkg.goldCoins.toLocaleString()}</span>
                  <span className="rescue-gc-unit">GC</span>
                </div>

                <div className="rescue-sc-pill">
                  <Gem size={11} className="sc-icon-gem" />
                  <span>+{computeBonusSc(pkg.priceUsd)} SC FREE</span>
                </div>

                <button
                  type="button"
                  className={`rescue-cta-btn ${isRec ? 'primary-glow' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClaim(pkg);
                  }}
                >
                  {pkg.originalPriceUsd && (
                    <span className="rescue-old-price">${pkg.originalPriceUsd.toFixed(0)}</span>
                  )}
                  <span>${pkg.priceUsd.toFixed(2)}</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            );
          })}
        </div>

        {/* Minimal Footer Actions */}
        <div className="rescue-modal-footer">
          {isSC && goldCoins >= 15 && (
            <button
              type="button"
              className="rescue-switch-gc-btn"
              onClick={handleSwitchToGC}
            >
              <Gamepad2 size={14} />
              <span>Play Free with Gold Coins ({goldCoins.toLocaleString()} GC)</span>
            </button>
          )}

          <div className="rescue-footer-links-row">
            <button
              type="button"
              className="rescue-all-packages-link"
              onClick={() => {
                soundEngine.playButtonClick(520);
                onOpenStore?.();
              }}
            >
              <Crown size={13} />
              <span>All Packages</span>
            </button>
            <button
              type="button"
              className="rescue-dismiss-text-btn"
              onClick={handleDismiss}
            >
              No Thanks
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
