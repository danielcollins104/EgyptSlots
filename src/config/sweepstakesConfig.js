// ============================================================================
// SWEEPSTAKES CASINO DUAL-CURRENCY ECONOMY MODEL (GC / SC)
// ============================================================================
// Legal & Operational Structure:
// 1. Gold Coins (GC):
//    - Purely for fun / social play.
//    - Cannot be redeemed for real money or prizes.
//    - Can be purchased in bundles or awarded via Daily Login bonuses / Faucet.
//
// 2. Sweeps Coins / Sweepstakes Coins (SC):
//    - Sweepstakes promotional currency (1 SC = $1.00 USD prize value upon redemption).
//    - CANNOT BE PURCHASED DIRECTLY (Standard US 50-State Sweepstakes Law compliant).
//    - Awarded as FREE BONUS promotional entries when purchasing GC bundles,
//      or via Alternative Method of Entry (AMOE / Daily Login Free SC / Mail-in).
//    - Once played through (1x rollover requirement), eligible SC can be redeemed
//      for cash via crypto wallet, Cash App $Cashtag, bank transfer, or digital gift cards.
// ============================================================================

export const CASHTAG_HANDLE =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CHIME_HANDLE)
    ? import.meta.env.VITE_CHIME_HANDLE
    : '$Daniel-Collins-168';

export const CRYPTO_WALLET_ADDRESSES = {
  BTC:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CRYPTO_WALLET_BTC) ||
    'bc1qwhnp4ylpv2h2q5x0rr9zm3zpwfcw3rtdmz4q4q',
  ETH:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CRYPTO_WALLET_ETH) ||
    '0x6258e488F97617cc103838746955CB81a1d3E3af',
  SOL:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CRYPTO_WALLET_SOL) ||
    'Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f',
  USDT_SOL:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CRYPTO_WALLET_USDT_SOL) ||
    'Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f',
  USDT_ERC20:
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CRYPTO_WALLET_USDT_ERC20) ||
    '0x6258e488F97617cc103838746955CB81a1d3E3af',
};

export function getCashAppPaymentLink(priceUsd, orderRef = '') {
  const cleanHandle = CASHTAG_HANDLE.startsWith('$') ? CASHTAG_HANDLE : `$${CASHTAG_HANDLE}`;
  const num = Number(priceUsd) || 0;
  const formatted = num % 1 === 0 ? num.toString() : num.toFixed(2);
  const base = `https://cash.app/${cleanHandle}/${formatted}`;
  // Cash App pre-fills the note from the `note` param when supported; the UI
  // always shows the order code separately since not all clients honor it.
  return orderRef ? `${base}?note=${encodeURIComponent(orderRef)}` : base;
}

export function getPaymentReturnUrl(pkgId) {
  if (typeof window !== 'undefined' && window.location) {
    return `${window.location.origin}${window.location.pathname}?payment_success=true&pkg=${encodeURIComponent(pkgId || '')}`;
  }
  return `https://oopsiwon.com/?payment_success=true&pkg=${encodeURIComponent(pkgId || '')}`;
}

export const SWEEPSTAKES_CONFIG = {
  // Cashtag operator configuration for real payments
  cashtagHandle: CASHTAG_HANDLE,

  // Initial / Default Balances for New Players
  defaultGoldCoins: 1000, // 1,000 GC free starting bankroll
  defaultSweepsCoins: 10.0, // 10.00 free SC promotional bonus ($10.00 USD prize value)
  minRedemptionSC: 50.0, // Minimum $50 SC to request cash/crypto prize redemption
  minGiftCardRedemptionSC: 25.0, // Lower $25 SC minimum for Instant Digital Gift Cards
  giftCardBonusRate: 0.05, // +5% Bonus USD value when redeeming for Digital Gift Cards
  playthroughRequirementMultiplier: 1.0, // 1x anti-fraud playthrough requirement on bonus SC
  scUsdRate: 1.0, // 1 SC = $1.00 USD

  // Supported Redemption / Payout Methods
  redemptionMethods: [
    {
      id: 'giftcard',
      label: '🎁 Instant Digital Gift Card (+5% BONUS)',
      shortLabel: '🎁 Gift Card (+5%)',
      minSC: 25.0,
      bonusRate: 0.05,
      eta: 'Instant Email Delivery (5–15 Mins)',
      badge: '+5% EXTRA PAYOUT • $25 MIN',
    },
    {
      id: 'crypto',
      label: '⚡ On-Chain Crypto Payout (USDT / SOL / ETH / BTC)',
      shortLabel: '⚡ Crypto Wallet',
      minSC: 50.0,
      bonusRate: 0,
      eta: 'Near-Instant On-Chain Settlement (0% Casino Fee)',
      badge: 'FASTEST • 0% FEE',
    },
    {
      id: 'chime',
      label: '💸 Cash App ($Cashtag) / Chime Instant',
      shortLabel: '💸 Cash App / Chime',
      minSC: 50.0,
      bonusRate: 0,
      eta: 'Same-Day Direct P2P Transfer',
      badge: '1-CLICK P2P',
    },
    {
      id: 'debit',
      label: '💳 Instant Visa / Mastercard Debit Push',
      shortLabel: '💳 Instant Debit',
      minSC: 50.0,
      bonusRate: 0,
      eta: '15–60 Minutes (Fast Funds / OCT)',
      badge: 'INSTANT CARD PUSH',
    },
    {
      id: 'ach',
      label: '🏦 Direct Bank Transfer (ACH Routing & Account)',
      shortLabel: '🏦 Bank ACH',
      minSC: 50.0,
      bonusRate: 0,
      eta: '1–2 Business Days',
      badge: 'HIGH LIMIT BANK WIRE',
    },
  ],

  giftCardBrands: [
    { id: 'visa_virtual', name: 'Visa® Virtual Prepaid Card', icon: '💳', bonusPct: 5 },
    { id: 'amazon', name: 'Amazon.com eGift Card', icon: '📦', bonusPct: 5 },
    { id: 'apple', name: 'Apple / App Store Gift Card', icon: '🍎', bonusPct: 5 },
    { id: 'walmart', name: 'Walmart Digital Gift Card', icon: '🛒', bonusPct: 5 },
  ],

  cryptoPayoutAssets: [
    { id: 'USDT_SOL', symbol: 'USDT (Solana SPL)', network: 'Solana Mainnet', placeholder: 'Enter your Solana Wallet Address (e.g. Phantom / Solflare)...', rateUsd: 1.0 },
    { id: 'SOL', symbol: 'SOL (Solana)', network: 'Solana Mainnet', placeholder: 'Enter your Solana (SOL) Wallet Address...', rateUsd: 185.0 },
    { id: 'ETH', symbol: 'ETH / USDT (ERC-20)', network: 'Ethereum / Base / Arbitrum', placeholder: 'Enter your 0x... Ethereum Wallet Address...', rateUsd: 2950.0 },
    { id: 'BTC', symbol: 'BTC (Bitcoin)', network: 'Bitcoin Mainnet', placeholder: 'Enter your bc1q... or 1... Bitcoin Wallet Address...', rateUsd: 92000.0 },
  ],

  // Available Store Bundles (Buy Gold Coins -> Receive free promotional SC equal to nearest whole dollar spent)
  storePackages: [
    {
      id: 'pkg_starter',
      tierTitle: 'Starter',
      priceUsd: 4.99,
      originalPriceUsd: 9.99,
      goldCoins: 10000,
      freeSweepsCoins: 5,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/4.99',
      popular: false,
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 5 free promotional SC',
      vipPerk: '⚡ Instant VIP Guest Status',
      image: '/assets/store/pkg_starter.jpg',
      relicArt: '/assets/store/pkg_starter.jpg',
      auraClass: 'tier-sapphire',
      savings: 'Includes 5 free SC',
    },
    {
      id: 'pkg_bronze',
      tierTitle: 'Bronze',
      priceUsd: 9.99,
      originalPriceUsd: 16.99,
      goldCoins: 25000,
      freeSweepsCoins: 10,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/9.99',
      popular: false,
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 10 free promotional SC',
      vipPerk: '🔥 2× Scarab Meter Boost',
      image: '/assets/store/pkg_bronze.jpg',
      relicArt: '/assets/store/pkg_bronze.jpg',
      auraClass: 'tier-emerald',
      savings: 'Includes 10 free SC',
    },
    {
      id: 'pkg_silver',
      tierTitle: 'Silver',
      priceUsd: 19.99,
      originalPriceUsd: 34.99,
      goldCoins: 60000,
      freeSweepsCoins: 20,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/19.99',
      popular: true,
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 20 free promotional SC',
      vipPerk: '👑 Priority Fast-Track Payouts',
      image: '/assets/store/pkg_silver.jpg',
      relicArt: '/assets/store/pkg_silver.jpg',
      auraClass: 'tier-gold-popular',
      savings: 'Includes 20 free SC',
    },
    {
      id: 'pkg_gold',
      tierTitle: 'Gold',
      priceUsd: 49.99,
      originalPriceUsd: 79.99,
      goldCoins: 175000,
      freeSweepsCoins: 50,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/49.99',
      popular: false,
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 50 free promotional SC',
      vipPerk: '💎 Instant Cashout Threshold Ready',
      image: '/assets/store/pkg_gold.jpg',
      relicArt: '/assets/store/pkg_gold.jpg',
      auraClass: 'tier-amethyst',
      savings: 'Includes 50 free SC',
    },
    {
      id: 'pkg_diamond',
      tierTitle: 'Diamond',
      priceUsd: 99.99,
      originalPriceUsd: 149.99,
      goldCoins: 400000,
      freeSweepsCoins: 100,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/99.99',
      popular: false,
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 100 free promotional SC',
      vipPerk: '🌟 Dedicated VIP Host & Max Limits',
      image: '/assets/store/pkg_diamond.jpg',
      relicArt: '/assets/store/pkg_diamond.jpg',
      auraClass: 'tier-ruby-whale',
      savings: 'Includes 100 free SC',
    },
  ],

  // 6th Spotlight Package for balanced 3x2 Luxury Store Grid
  featuredRoyalPackage: {
    id: 'pkg_custom_250',
    tierTitle: 'Imperial',
    priceUsd: 249.99,
    originalPriceUsd: 375.0,
    goldCoins: 1100000,
    freeSweepsCoins: 250,
    cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/249.99',
    popular: false,
    featuredSpotlight: true,
    badge: 'FREE PROMOTIONAL SC',
    tagline: 'Includes 250 free promotional SC',
    vipPerk: '☀️ 1-Hour Express Prize Redemptions',
    image: '/assets/store/pkg_imperial.jpg',
    relicArt: '/assets/store/pkg_imperial.jpg',
    auraClass: 'tier-imperial-sun',
    savings: 'Includes 250 free SC',
  },

  // High Roller Exclusive VIP Vault Packages ($5,000, $10,000, and $50,000)
  highRollerPackages: [
    {
      id: 'pkg_hr_5000',
      tierTitle: 'Sovereign',
      priceUsd: 5000.0,
      originalPriceUsd: 6500.0,
      goldCoins: 65000000,
      freeSweepsCoins: 5000.00,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/5000',
      popular: false,
      badge: '1:1 FREE PROMOTIONAL SC',
      tagline: 'Free promotional SC equal to package price',
      vipPerk: '⚡ VIP concierge access',
      image: '/assets/store/pkg_sovereign.jpg',
      relicArt: '/assets/store/pkg_sovereign.jpg',
      auraClass: 'tier-amethyst',
      savings: 'Free SC equal to package price',
      tierName: 'Sovereign',
    },
    {
      id: 'pkg_hr_10000',
      tierTitle: 'Pharaoh',
      priceUsd: 10000.0,
      originalPriceUsd: 13500.0,
      goldCoins: 140000000,
      freeSweepsCoins: 10000.00,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/10000',
      popular: true,
      badge: '1:1 FREE PROMOTIONAL SC',
      tagline: 'Free promotional SC equal to package price',
      vipPerk: '⚡ VIP concierge access',
      image: '/assets/store/pkg_pharaoh.jpg',
      relicArt: '/assets/store/pkg_pharaoh.jpg',
      auraClass: 'tier-gold-popular',
      savings: 'Free SC equal to package price',
      tierName: 'Pharaoh',
    },
    {
      id: 'pkg_hr_50000',
      tierTitle: 'Emperor',
      priceUsd: 50000.0,
      originalPriceUsd: 70000.0,
      goldCoins: 800000000,
      freeSweepsCoins: 50000.00,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/50000',
      popular: false,
      badge: '1:1 FREE PROMOTIONAL SC',
      tagline: 'Free promotional SC equal to package price',
      vipPerk: '⚡ VIP concierge access',
      image: '/assets/store/pkg_emperor.jpg',
      relicArt: '/assets/store/pkg_emperor.jpg',
      auraClass: 'tier-ruby-whale',
      savings: 'Free SC equal to package price',
      tierName: 'Emperor',
    },
  ],

  // Special Low-Balance Rescue Packages (only shown in Low-Balance modal, excluded from main store grid)
  rescuePackages: [
    {
      id: 'pkg_rescue_bronze',
      tierTitle: 'Refill',
      priceUsd: 9.99,
      goldCoins: 30000,
      freeSweepsCoins: 10,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/9.99',
      image: '/assets/store/pkg_bronze.jpg',
      relicArt: '/assets/store/pkg_bronze.jpg',
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 10 free promotional SC',
      savings: 'Includes 10 free SC',
    },
    {
      id: 'pkg_rescue_silver',
      tierTitle: 'Booster',
      priceUsd: 19.99,
      goldCoins: 75000,
      freeSweepsCoins: 20,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/19.99',
      image: '/assets/store/pkg_silver.jpg',
      relicArt: '/assets/store/pkg_silver.jpg',
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 20 free promotional SC',
      savings: 'Includes 20 free SC',
      recommended: true,
    },
    {
      id: 'pkg_rescue_gold',
      tierTitle: 'Vault',
      priceUsd: 49.99,
      goldCoins: 210000,
      freeSweepsCoins: 50,
      cashAppPaymentLink: 'https://cash.app/$Daniel-Collins-168/49.99',
      image: '/assets/store/pkg_gold.jpg',
      relicArt: '/assets/store/pkg_gold.jpg',
      badge: 'FREE PROMOTIONAL SC',
      tagline: 'Includes 50 free promotional SC',
      savings: 'Includes 50 free SC',
    },
  ],

  // Free Daily Claim / Faucet Rewards
  dailyReward: {
    goldCoins: 2000,
    sweepsCoins: 1.0,
    cooldownHours: 24,
  },

  // Payment Providers
  paymentProviders: [
    {
      id: 'cashapp',
      name: 'Cash App / Apple Pay',
      badge: 'INSTANT LIVE PAY',
      handle: CASHTAG_HANDLE,
      supported: true,
      icon: 'DollarSign',
      description: `Instant mobile checkout via Cash App, Apple Pay, or debit card to ${CASHTAG_HANDLE}`,
    },
    {
      id: 'skrill',
      name: 'Credit / Debit Card (Skrill Gateway)',
      badge: 'COMING SOON',
      supported: false,
      icon: 'CreditCard',
      description: 'Visa, MasterCard, Apple Pay & Google Pay via Skrill — gaming-approved gateway (launching soon)',
    },
    {
      id: 'crypto',
      name: 'Cryptocurrency (USDT / BTC / ETH)',
      badge: '0% GAS BONUS',
      supported: true,
      icon: 'Bitcoin',
      description: 'Direct blockchain transfer with instant confirmation',
    },
    {
      id: 'chime',
      name: 'Chime / Bank Transfer (Chime Pay / Direct)',
      badge: 'FEE FREE',
      supported: true,
      requiresApiKey: true,
      envKey: 'VITE_CHIME_API_KEY',
      icon: 'Building2',
      description: 'Chime mobile direct deposit, Chime Checkbook & SpotMe instant cash',
    },
  ],
};

/** Free promotional SC equals the nearest whole dollar spent (e.g. $19.99 -> 20 SC). */
export function computeBonusSc(amountUsd) {
  const n = Number(amountUsd);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Calculates dynamic Gold Coins and free promotional Sweeps Coins for a custom USD amount.
 */
export function calculateCustomPackage(amountUsd) {
  const raw = Number(amountUsd);
  const num = Number(Math.max(1, Math.min(1000000, isNaN(raw) ? 25 : raw)).toFixed(2));

  // Promotional SC rounds to the nearest whole dollar spent (e.g. $19.99 -> 20 SC).
  const freeSweepsCoins = computeBonusSc(num);
  const gcPerDollar =
    num >= 100 ? 4000 : num >= 50 ? 3500 : num >= 20 ? 3000 : num >= 10 ? 2500 : 2000;
  const goldCoins = Math.round(num * gcPerDollar);

  const tierImage =
    num >= 50000
      ? '/assets/store/pkg_emperor.jpg'
      : num >= 10000
      ? '/assets/store/pkg_pharaoh.jpg'
      : num >= 5000
      ? '/assets/store/pkg_sovereign.jpg'
      : num >= 249
      ? '/assets/store/pkg_imperial.jpg'
      : num >= 99
      ? '/assets/store/pkg_diamond.jpg'
      : num >= 49
      ? '/assets/store/pkg_gold.jpg'
      : num >= 19
      ? '/assets/store/pkg_silver.jpg'
      : num >= 9
      ? '/assets/store/pkg_bronze.jpg'
      : '/assets/store/pkg_starter.jpg';

  return {
    id: `pkg_custom_${num}`,
    priceUsd: num,
    goldCoins,
    freeSweepsCoins,
    popular: false,
    badge: `CUSTOM AMOUNT • ${freeSweepsCoins} FREE SC`,
    tagline: `Includes ${freeSweepsCoins} free promotional SC`,
    savings: null,
    isCustom: true,
    image: tierImage,
    relicArt: tierImage,
    cashAppPaymentLink: getCashAppPaymentLink(num),
  };
}
