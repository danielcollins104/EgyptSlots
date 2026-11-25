// ============================================================================
// UNIVERSAL SLOT THEME CONFIGURATION ENGINE (`src/config/slotConfig.js`)
// ============================================================================
// HOW TO CHANGE THE ENTIRE GAME THEME (FOR CODERS & AI AGENTS):
// Every visual asset, character guardian, background, symbol, payline name,
// bonus game title/tile/wheel wedge, and UI string in the game is driven by
// `ACTIVE_THEME` in this single file.
//
// To switch themes (for example, to a "Motorcycle Biker" theme, "Cyberpunk" theme,
// "Pirate" theme, etc.), simply update `ACTIVE_THEME` below:
//   1. `brand`      -> Game title, subtitle, browser tab title, logo & mega win banner paths
//   2. `assets`     -> Main background, splash images, reel frame, tall column bg, bonus icon
//   3. `guardians`  -> Left & Right stage characters + their 1×3 expanding reel column sprites/titles
//   4. `splash`     -> All text & callouts on the promotional welcome screen
//   5. `uiCopy`     -> All HUD ticker messages, button labels, collector meter labels, & modals
//   6. `bonus`      -> Vault Pick-and-Win relic tiles, prize names, Fortune Wheel wedges, & Jackpots
//   7. `symbols`    -> Complete symbol suite (Wild, 1×3 Expanding, Bonus Scatter, 4 High, 4 Low 3D Royals)
//   8. `paylines`   -> 15 payline names and laser colors
// ============================================================================

export const BET_TIERS_GC = [
  15, 30, 45, 60, 75, 150, 300, 450, 750, 1500, 3000, 7500, 15000, 30000, 75000, 150000,
];

export const BET_TIERS_SC = [
  0.15, 0.30, 0.45, 0.60, 0.75, 1.50, 3.00, 4.50, 7.50, 15.00, 30.00, 45.00, 75.00, 150.00,
];

// Configurable Multi-Line Wagering System (1, 2, 5, 10, or 15 lines)
export const LINE_OPTIONS = [1, 2, 5, 10, 15];

// Per-Line Bet Tiers (User selectable from 0.25 to 50.00)
export const LINE_BET_TIERS_SC = [
  0.25, 0.50, 1.00, 2.00, 5.00, 10.00, 25.00, 50.00,
];

export const LINE_BET_TIERS_GC = [
  25, 50, 100, 200, 500, 1000, 2500, 5000,
];

export const ACTIVE_THEME = {
  id: 'pharaohs_chakra_dynasty',

  // 1. Core Brand & Casino Economy Settings
  brand: {
    casinoName: 'DC ENTERPRISES',
    casinoFullTitle: 'DC ENTERPRISES CASINO',
    creatorName: 'Daniel',
    gameTitle: "DC ENTERPRISES: PHARAOH'S CHAKRA DYNASTY",
    shortTitle: "PHARAOH'S CHAKRA DYNASTY",
    pageTitle: "DC Enterprises Casino — Pharaoh's Chakra Dynasty (By Daniel)",
    edition: 'DANIEL 3D ROYAL CHAKRA & PHARAOH EDITION',
    logoImage: '/assets/psd/logo_long_frame.webp',
    logoFrameImage: '/assets/psd/logo_long_frame.webp',
    megaWinNeonImage: '/assets/neon/mega_win_royal_gold.webp',
    megaWinVideo: null,
    baseLines: 15,
    defaultCoins: 1000,
    coinValues: [
      0.01,
      0.05,
      0.10,
      0.25,
      0.50,
      1.00,
      3.00,
      5.00,
      10.00,
      25.00,
      50.00,
      100.00,
      500.00,
      1000.00,
      10000.00,
    ],
    defaultCoinValueIndex: 5, // Starts at 1.00
    maxLevel: 10,
    betTiersGC: BET_TIERS_GC,
    betTiersSC: BET_TIERS_SC,
  },

  // 2. Stage, Cabinet & Environment Image Assets
  assets: {
    mainBackground: '/assets/background/background.webp',
    mainBackgroundLowRes: '/assets/background/background_lowres.jpg',
    // Splash now shows the DC Enterprises key art. Set splashVideo back to
    // '/assets/neon/splash_video.mp4' to restore the intro video.
    splashVideo: null,
    splashVideoEndFrame: '/assets/neon/splash_video_end_frame.jpg',
    splashHeroImage: '/assets/neon/dc_enterprises_splash_hd.webp',
    splashHeroFallback: '/assets/neon/dc_enterprises_splash_hd.jpg',
    splashCreativeImage: '/assets/neon/daniel_creative_ad_splash.webp',
    splashOriginalImage: '/assets/neon/daniel_welcome_treasure.webp',
    megaWinVideo: null,
    reelFrameImage: '/assets/reel/reel_frame_filled.webp',
    reelGlowImage: '/assets/psd/reel_glow.webp',
    reelShadowImage: '/assets/psd/reel_shadow.png',
    reelNetImage: '/assets/psd/reel_net.png',
    wildGlowImage1: '/assets/psd/wild_glow_01.png',
    wildGlowImage2: '/assets/psd/wild_glow_02.png',
    tallColumnBgImage: '/assets/psd/anubis_tall_bg.png',
    ambientSparksImage: '/assets/psd/fx_sparks.png',
    bonusCrestOverlayImage: '/assets/symbols/high/high_scarab_no_frame.png',
    tileElectricFireAuraImage: '/assets/psd/tile_electric_fire_aura.webp',
    bonusSupernovaBurstImage: '/assets/psd/bonus_supernova_burst.webp',
  },

  // 3. Left & Right Flanking Characters + 1×3 Expanding Reel Column Guardians
  guardians: {
    plaqueFrameImage: '/assets/psd/logo_short_frame.png',
    left: {
      name: 'Neon Anubis Guardian',
      plaqueTop: 'NEON GUARDIAN',
      plaqueBottom: 'DANIEL VIP',
      tallBannerText: 'ANUBIS 1×3 WILD',
      bodyImage: '/assets/characters/anubis.png',
      chargedBodyImage: '/assets/characters/anubis_charged_fire.webp',
      apexBodyImage: '/assets/characters/anubis_apex_overcharged.webp',
      tallColumnImage: '/assets/characters/anubis_frame.png',
      eyesClosedImage: '/assets/psd/anubis_eyes_closed.png',
      auraImage: '/assets/psd/anubis_blue_light.png',
      handFxImage: '/assets/psd/anubis_hand_fire.png',
      keyedBackground: false,
      chargedKeyedBackground: true,
      apexKeyedBackground: true,
    },
    right: {
      name: 'Queen Bastet Guardian',
      plaqueTop: 'QUEEN BASTET',
      plaqueBottom: 'DC ENTERPRISES',
      tallBannerText: 'BASTET 1×3 WILD',
      bodyImage: '/assets/neon/character_bastet_neon.jpg',
      chargedBodyImage: '/assets/characters/bastet_charged_fire.webp',
      apexBodyImage: '/assets/characters/bastet_apex_overcharged.webp',
      tallColumnImage: '/assets/neon/character_bastet_neon.jpg',
      eyesClosedImage: null,
      auraImage: null,
      handFxImage: null,
      keyedBackground: true,
      chargedKeyedBackground: true,
      apexKeyedBackground: true,
    },
  },

  // 4. Promotional Splash Screen Copywriting & Callouts
  splash: {
    topLeftKicker: 'OFFICIAL FOUNDER EDITION',
    topLeftTitle: "DANIEL'S VIP HIGH-ROLLER EDITION",
    brandTitle: 'DC ENTERPRISES CASINO',
    trustRating: '★★★★★ 4.9/5 RATED CASINO',
    trustSubtitle: '100% PROVABLY FAIR RNG • CERTIFIED MATH',
    leftCalloutHeader: 'WELCOME BONUS',
    leftCalloutMetric: '100,000 FREE GC',
    leftCalloutSub: '+ $10.00 FREE Sweeps Coins',
    leftCalloutFine: 'Automatic On VIP Registration',
    rightCalloutHeader: 'CERTIFIED FAIR PLAY',
    rightCalloutMetric: '90.0% RTP',
    rightCalloutSub: 'Certified Vegas Mathematics',
    rightCalloutFine: 'High-Payout Dual Currency',
    headlineEyebrow: 'DC ENTERPRISES CASINO • WORLD PREMIERE SLOT EVENT',
    headlineMain: 'CLAIM 100,000 FREE GC',
    headlineAccent: '+ $10.00 FREE SWEEPS COINS',
    perkPills: [
      '100,000 FREE GC + $10 SC',
      '15 LASER PAYLINES',
      '100× EXPANDING WILDS',
      'DAILY FORTUNE WHEEL',
      '90.0% CERTIFIED RTP',
    ],
    ctaPrimary: 'CLAIM 100,000 FREE GC & PLAY NOW',
    ctaSecondary: 'INSTANT PLAY • 100,000 FREE GC + $10.00 SWEEPS COINS',
  },

  // 5. Cabinet HUD, Ticker, & Modal Copywriting
  uiCopy: {
    welcomeTicker:
      'WELCOME DANIEL TO DC ENTERPRISES CASINO — PHASER 3 WEBGL REEL ENGINE READY!',
    spinningTicker: 'PHASER 3 REELS SPINNING — DC ENTERPRISES CASINO!',
    noWinTicker: 'NO WINNING PAYLINES ON THIS SPIN — SPIN AGAIN AT DC ENTERPRISES CASINO!',
    megaWinTickerPrefix: 'MEGA ROYAL JACKPOT! DANIEL WON',
    resetBankrollTicker: 'BANKROLL RESET TO 1,000 COINS BY DANIEL!',
    insufficientCoinsTicker:
      'INSUFFICIENT COINS! CLICK RESET BANKROLL OR LOWER BET LEVEL.',
    bonusSpinButtonLabel: 'Force 3× Bonus Spin',
    bonusSpinButtonTooltip:
      'Spin & Land 3× 3D Bonus Symbols on the Reels to Trigger the Bonus Vault!',
    bonusOpenButtonLabel: 'Play 3D Bonus Games',
    bonusOpenButtonTooltip: 'Open the 3D Pick Vault & 3D Fortune Wheel Bonus Games!',
    expandDemoButtonLabel: 'Dual 1×3 Expand',
    expandDemoButtonTooltip: 'Demo Dual 1×3 Expanding Guardians!',
    megaWinDemoButtonLabel: 'Force Mega Win',
    megaWinDemoButtonTooltip: 'Demo a Multi-Line High Symbol + Wild Mega Win!',
    collectorMeterTitle: '3D ROYAL BONUS COLLECTOR',
    collectorMeterUnit: 'JEWELS',
    collectorMeterIcon: '/assets/symbols/high/high_scarab_no_frame.png',
    idleBreakdownHint:
      'LAND 3+ MATCHING SYMBOLS LEFT-TO-RIGHT OR 3+ BONUS CHESTS ANYWHERE FOR 3D BONUS GAMES!',
    bigWinRibbon: 'DC ENTERPRISES CASINO • DANIEL VIP MEGA JACKPOT',
    bigWinCollectButton: 'COLLECT VIP WINNINGS',
    paytableHeading: 'DC ENTERPRISES — OFFICIAL PAYTABLE & RULES',
    paytableAssetIntro:
      'Custom 3D Pop-Out Jewel-Toned Symbol Suite, Winged DC Enterprises Logo, Dual 1×3 Guardians, and 3D Engraved PSD Numbers:',
  },

  // 6. Color Palette Switcher Themes
  palettes: [
    { id: 'ultraviolet', label: 'Palette: Crown Chakra Amethyst & Sapphire' },
    { id: 'chakra_emerald', label: 'Palette: Heart & Solar Chakra Gold-Emerald' },
    { id: 'laser', label: 'Palette: Third-Eye Royal Dynasty Gold' },
  ],

  // 7. Interactive 3D Bonus Games Configuration (Game 1: Pick Vault + Game 2: Fortune Wheel + Game 3: Hold & Win + Game 4: Ascension of Ra + Game 5: Celestial Overload)
  bonus: {
    modalTitle: 'DC ENTERPRISES ROYAL CHAKRA & PHARAOH BONUS VAULT',
    doorsTabLabel: 'Royal Chakra Portals',
    game1TabLabel: 'Heart Chakra Relic Vault',
    game2TabLabel: '3D Crown Chakra Wheel',
    game3TabLabel: 'Solar Plexus Hold & Win',
    game4TabLabel: 'Kundalini Ascension of Ra',
    game5TabLabel: 'Third-Eye Celestial Overload',
    scatterTriggerName: '3D ROYAL CHAKRA CHEST SCATTERS',
    meterTriggerName: '36/36 CHAKRA COLLECTOR METER FULL',
    vipDirectTriggerName: 'DANIEL VIP ROYAL CHAKRA CHAMBER ACCESS',
    doorsTitle: 'THE ROYAL CHAKRA PORTALS OF EGYPT',
    doorsSubtitle: 'AWAKEN THE 7 SACRED CHAKRAS & CLAIM THE PHARAOH’S SOVEREIGN TREASURE',
    doors: [
      {
        id: 'holdspin',
        name: 'SOLAR PLEXUS HOLD & WIN',
        icon: '🪙',
        subtitle: '15-Cell Manipura Lock & Spin Chamber',
        tagline: 'Lock Golden Chakra Orbs & Reset to 3 Respins · 500× Full Board Grand Jackpot',
        badge: 'MOST POPULAR',
        color: '#fbbf24',
      },
      {
        id: 'vault',
        name: 'HEART CHAKRA RELIC VAULT',
        icon: '🏺',
        subtitle: '3D Anahata Royal Relic Chamber',
        tagline: 'Pick Sacred Dynasty Relics, Multipliers & Instant Progressive Jackpots',
        badge: 'CLASSIC PICK',
        color: '#10b981',
      },
      {
        id: 'wheel',
        name: 'CROWN CHAKRA WHEEL',
        icon: '🎡',
        subtitle: '3D Sahasrara Pharaoh Wheel',
        tagline: 'Spin for 500× Sovereign Pharaoh Jackpots & 2× Chakra Upgrades',
        badge: 'HIGH MULTIPLIER',
        color: '#38bdf8',
      },
      {
        id: 'ascension',
        name: 'KUNDALINI ASCENSION OF RA',
        icon: '☀️',
        subtitle: '8 Sacred Chakra Gates Multiplier',
        tagline: 'Ascend through all 8 Chakra Gates from 2× to 100× — Cash out at peak energy!',
        badge: 'HIGH ROLLER RISK',
        color: '#f43f5e',
      },
    ],
    celestialDoor: {
      id: 'celestial',
      name: 'WRATH OF THE GODS',
      icon: '⚡',
      subtitle: 'Celestial Overload 3-Wave Temple',
      tagline: 'Command Anubis & Bastet in 3 Divine Waves of Relics, Lightning & Sunfire!',
      badge: 'DIVINE CLIMAX',
      color: '#c084fc',
    },
    holdSpin: {
      title: "PHARAOH'S 15-CELL HOLD & WIN RESPINS",
      gridCols: 5,
      gridRows: 3,
      initialCoins: 3,
      spins: 3,
      landChance: 0.24,
      roundDelay: 900,
      fullBoardBonusMult: 500, // Grand Jackpot 500x on filling all 15 cells!
      coinTable: [
        { type: 'coins', mult: 1, chance: 0.45, label: '1× BET', icon: '/assets/symbols/high/high_scarab_no_frame.png', color: '#10b981' },
        { type: 'coins', mult: 2, chance: 0.28, label: '2× BET', icon: '/assets/symbols/high/high_scarab_no_frame.png', color: '#10b981' },
        { type: 'coins', mult: 3, chance: 0.13, label: '3× BET', icon: '/assets/symbols/high/high_necklace_no_frame.png', color: '#38bdf8' },
        { type: 'coins', mult: 5, chance: 0.06, label: '5× BET', icon: '/assets/symbols/high/high_ankh_no_frame.png', color: '#c084fc' },
        { type: 'coins', mult: 8, chance: 0.035, label: '8× BET', icon: '/assets/symbols/high/high_eye_no_frame.png', color: '#ef4444' },
        { type: 'coins', mult: 12, chance: 0.02, label: '12× BET', icon: '/assets/symbols/wild/wild.png', color: '#ffd700' },
        { type: 'jackpot', jackpotId: 'mini', mult: 20, chance: 0.015, label: 'MINI (20×)', icon: '/assets/symbols/high/high_scarab_no_frame.png', color: '#10b981' },
        { type: 'jackpot', jackpotId: 'minor', mult: 50, chance: 0.008, label: 'MINOR (50×)', icon: '/assets/symbols/high/high_necklace_no_frame.png', color: '#38bdf8' },
        { type: 'jackpot', jackpotId: 'major', mult: 150, chance: 0.002, label: 'MAJOR (150×)', icon: '/assets/symbols/high/high_ankh_no_frame.png', color: '#c084fc' },
      ],
    },
    ascension: {
      title: "ASCENSION OF RA'S SOLAR CHARIOT",
      sub: 'Fly through 8 celestial gates of the Duat — cash out your multiplier before the divine storm breaks!',
      nodes: [2, 3, 5, 8, 15, 30, 50, 100],
      crashProb: [0.04, 0.08, 0.14, 0.22, 0.32, 0.45, 0.58, 0.72],
      stepDelay: 1200,
      startDelay: 1050,
      consolationMult: 1,
      chariotIcon: '☀️',
    },
    vaultDefaultBanner: 'SELECT ANY 3D POP-OUT RELIC TO REVEAL YOUR TREASURE!',
    vaultExtraPicksBlessing: 'GUARDIAN BLESSING!',
    wheelTitle: "PHARAOH'S 3D CROWN CHAKRA WHEEL",
    wheelDescription:
      'Every wedge is forged in brushed 24k gold and aligned with the 7 Sacred Chakras — Root Ruby, Heart Emerald, Crown Amethyst, and Throat Sapphire cabochon gems. Land on 2× UPGRADE to double all wedges and earn an extra spin!',
    wheelDefaultBanner:
      'SPIN THE 3D CROWN CHAKRA WHEEL OF THE PHARAOHS FOR MULTIPLIERS & JACKPOTS!',
    wheelCenterIcon: '/assets/symbols/high/high_scarab_no_frame.png',
    wheelUpgradeBannerPrefix: 'CHAKRA AWAKENING! ALL WHEEL WEDGES DOUBLED TO',
    wheelJackpotBannerPrefix: 'SOVEREIGN PHARAOH JACKPOT!',
    vaultTileStyles: [
      {
        title: 'Root Chakra Ruby Eye of Horus',
        art: '/assets/symbols/high/high_eye_no_frame.png',
        tileClass: 'vault-tile-ruby',
        accent: '#ef4444',
        tilt: '-6deg',
      },
      {
        title: 'Heart Chakra Emerald Scarab',
        art: '/assets/symbols/high/high_scarab_no_frame.png',
        tileClass: 'vault-tile-emerald',
        accent: '#10b981',
        tilt: '6deg',
      },
      {
        title: 'Crown Chakra Amethyst Ankh',
        art: '/assets/symbols/high/high_ankh_no_frame.png',
        tileClass: 'vault-tile-amethyst',
        accent: '#c084fc',
        tilt: '-5deg',
      },
      {
        title: 'Throat Chakra Lapis Royal Collar',
        art: '/assets/symbols/high/high_necklace_no_frame.png',
        tileClass: 'vault-tile-sapphire',
        accent: '#38bdf8',
        tilt: '5deg',
      },
      {
        title: 'Third-Eye Chakra Pyramid Wild',
        art: '/assets/symbols/wild/wild.png',
        tileClass: 'vault-tile-cyan',
        accent: '#00e5ff',
        tilt: '-4deg',
      },
      {
        title: 'Solar Plexus Golden Pharaoh Eye',
        art: '/assets/symbols/high/high_eye_no_frame.png',
        tileClass: 'vault-tile-gold',
        accent: '#fbbf24',
        tilt: '7deg',
      },
    ],
    vaultPrizeTemplates: [
      { kind: 'coins', betMult: 1, label: 'ROYAL TREASURE' },
      { kind: 'coins', betMult: 1.5, label: 'RUBY OFFERING' },
      { kind: 'coins', betMult: 2, label: 'EMERALD HOARD' },
      { kind: 'coins', betMult: 2.5, label: 'SAPPHIRE CHEST' },
      { kind: 'coins', betMult: 3, label: 'GOLDEN VAULT' },
      {
        kind: 'multiplier',
        multAdd: 1,
        extraPicks: 2,
        betMult: 1,
        label: '+1× MULT & +2 PICKS!',
      },
      {
        kind: 'multiplier',
        multAdd: 1,
        extraPicks: 1,
        betMult: 1.5,
        label: '+1× MULT & +1 PICK!',
      },
      {
        kind: 'extra_picks',
        extraPicks: 2,
        betMult: 1.5,
        label: '+2 EXTRA PICKS!',
      },
      {
        kind: 'extra_picks',
        extraPicks: 1,
        betMult: 2,
        label: '+1 EXTRA PICK!',
      },
      {
        kind: 'jackpot',
        jackpotId: 'mini',
        betMult: 15,
        label: 'MINI EMERALD JACKPOT!',
      },
      {
        kind: 'jackpot',
        jackpotId: 'minor',
        betMult: 35,
        label: 'MINOR SAPPHIRE JACKPOT!',
      },
      {
        kind: 'jackpot',
        jackpotId: 'major',
        betMult: 100,
        label: 'MAJOR AMETHYST JACKPOT!',
      },
    ],
    wheelWedges: [
      {
        label: '5× BET',
        type: 'coins',
        mult: 5,
        bgStart: '#881337',
        bgEnd: '#4c0519',
        gemColor: '#f43f5e',
        gemHi: '#fecdd3',
      },
      {
        label: '2× UPGRADE',
        sub: '+ FREE SPIN',
        type: 'upgrade',
        mult: 2,
        bgStart: '#78350f',
        bgEnd: '#451a03',
        gemColor: '#fbbf24',
        gemHi: '#fef08a',
      },
      {
        label: '3× BET',
        type: 'coins',
        mult: 3,
        bgStart: '#064e3b',
        bgEnd: '#022c22',
        gemColor: '#10b981',
        gemHi: '#a7f3d0',
      },
      {
        label: 'MINI JACKPOT',
        type: 'jackpot',
        jackpotId: 'mini',
        mult: 15,
        bgStart: '#0f766e',
        bgEnd: '#042f2e',
        gemColor: '#2dd4bf',
        gemHi: '#99f6e4',
      },
      {
        label: '8× BET',
        type: 'coins',
        mult: 8,
        bgStart: '#581c87',
        bgEnd: '#2e1065',
        gemColor: '#c084fc',
        gemHi: '#f3e8ff',
      },
      {
        label: '4× BET',
        type: 'coins',
        mult: 4,
        bgStart: '#1e3a8a',
        bgEnd: '#0f172a',
        gemColor: '#38bdf8',
        gemHi: '#bae6fd',
      },
      {
        label: 'MINOR JACKPOT',
        type: 'jackpot',
        jackpotId: 'minor',
        mult: 35,
        bgStart: '#0c4a6e',
        bgEnd: '#082f49',
        gemColor: '#00e5ff',
        gemHi: '#e0f2fe',
      },
      {
        label: '6× BET',
        type: 'coins',
        mult: 6,
        bgStart: '#701a75',
        bgEnd: '#3b0764',
        gemColor: '#e879f9',
        gemHi: '#fae8ff',
      },
      {
        label: '12× BET',
        type: 'coins',
        mult: 12,
        bgStart: '#7c2d12',
        bgEnd: '#431407',
        gemColor: '#f97316',
        gemHi: '#ffedd5',
      },
      {
        label: 'MAJOR JACKPOT',
        type: 'jackpot',
        jackpotId: 'major',
        mult: 100,
        bgStart: '#4c1d95',
        bgEnd: '#1e1b4b',
        gemColor: '#a855f7',
        gemHi: '#f3e8ff',
      },
      {
        label: '10× BET',
        type: 'coins',
        mult: 10,
        bgStart: '#065f46',
        bgEnd: '#022c22',
        gemColor: '#34d399',
        gemHi: '#d1fae5',
      },
      {
        label: 'GRAND CROWN',
        type: 'jackpot',
        jackpotId: 'grand',
        mult: 250,
        bgStart: '#991b1b',
        bgEnd: '#450a0a',
        gemColor: '#ffd700',
        gemHi: '#ffffff',
      },
    ],
    jackpotTiers: [
      {
        id: 'mini',
        label: 'MINI EMERALD',
        baseMultiplier: 20,
        color: '#10b981',
        gemHighlight: '#6ee7b7',
        tileBgStart: '#064e3b',
        tileBgEnd: '#022c22',
        icon: '/assets/symbols/high/high_scarab_no_frame.png',
      },
      {
        id: 'minor',
        label: 'MINOR SAPPHIRE',
        baseMultiplier: 50,
        color: '#38bdf8',
        gemHighlight: '#bae6fd',
        tileBgStart: '#0c4a6e',
        tileBgEnd: '#082f49',
        icon: '/assets/symbols/high/high_necklace_no_frame.png',
      },
      {
        id: 'major',
        label: 'MAJOR AMETHYST',
        baseMultiplier: 150,
        color: '#c084fc',
        gemHighlight: '#f3e8ff',
        tileBgStart: '#581c87',
        tileBgEnd: '#2e1065',
        icon: '/assets/symbols/high/high_ankh_no_frame.png',
      },
      {
        id: 'grand',
        label: 'GRAND RUBY CROWN',
        baseMultiplier: 500,
        color: '#f43f5e',
        gemHighlight: '#fecdd3',
        tileBgStart: '#881337',
        tileBgEnd: '#4c0519',
        icon: '/assets/symbols/high/high_eye_no_frame.png',
      },
    ],
  },

  // 8. Complete Symbol Suite (Role flags `isWild`, `isExpanding`, `isBonus`, `isTopHigh` drive all game logic!)
  symbols: [
    {
      id: 'wild',
      name: '3D Jeweled Pyramid Wild',
      tier: 'special',
      isWild: true,
      doublesLineWin: true,
      weight: 3.8,
      weightSC: 4.0,
      image: '/assets/symbols/wild/wild.png',
      noFrameImage: '/assets/symbols/wild/wild.png',
      frameImage: null,
      glowImage1: '/assets/psd/wild_glow_01.png',
      glowImage2: '/assets/psd/wild_glow_02.png',
      neonFilter: 'saturate(1.22) brightness(1.06) contrast(1.06)',
      payouts: { 3: 30, 4: 90, 5: 300 },
      payoutsSC: { 3: 30, 4: 90, 5: 300 },
      accentColor: '#00e5ff',
      description:
        '3D Gold & Multi-Gem Pyramid with glowing crystal apex. Doubles (2×) any payline win!',
    },
    {
      id: 'anubis',
      name: 'Anubis & Bastet 1×3 Expanding Wild',
      tier: 'special',
      isWild: true,
      isExpanding: true,
      weight: 2.2,
      weightSC: 2.3,
      image: '/assets/characters/anubis_frame.png',
      noFrameImage: '/assets/characters/anubis.png',
      frameImage: '/assets/psd/anubis_tall_frame.png',
      bgImage: '/assets/psd/anubis_tall_bg.png',
      neonFilter: 'saturate(1.2) brightness(1.05) contrast(1.06)',
      payouts: { 3: 30, 4: 90, 5: 300 },
      payoutsSC: { 3: 30, 4: 90, 5: 300 },
      accentColor: '#ffd700',
      description:
        'Expands to cover the entire 3-row reel column (1×3 Tall Guardian Wild) when landing!',
    },
    {
      id: 'bonus_chest',
      name: "Pharaoh's 3D Royal Bonus Chest",
      tier: 'special',
      isBonus: true,
      is3DBonus: true,
      bonusBadgeText: 'BONUS',
      weight: 5.5,
      weightSC: 5.6,
      tileBgStart: '#7c2d12',
      tileBgEnd: '#2a0a04',
      gemPrimary: '#fbbf24',
      gemHighlight: '#fef08a',
      gemSecondary: '#ef4444',
      tiltDeg: -6,
      image: '/assets/symbols/high/high_scarab.png',
      noFrameImage: '/assets/symbols/high/high_scarab_no_frame.png',
      frameImage: '/assets/psd/symbol_frame_gold.png',
      payouts: { 3: 15, 4: 45, 5: 150 },
      payoutsSC: { 3: 15, 4: 45, 5: 150 },
      accentColor: '#fbbf24',
      description:
        'SCATTER BONUS: Land 3, 4, or 5 anywhere on the reels to win an instant Scatter Payout + unlock the 3D Bonus Games!',
    },
    {
      id: 'bastet_lotus',
      name: "Bastet's Sacred Solar Lotus",
      tier: 'high',
      isGuardianAwakener: true,
      awakensGuardian: 'bastet',
      weight: 7.5,
      weightSC: 7.5,
      image: '/assets/symbols/high/bastet_lotus.jpg',
      noFrameImage: '/assets/symbols/high/bastet_lotus.jpg',
      frameImage: '/assets/psd/symbol_frame_gold.png',
      neonFilter: 'saturate(1.2) brightness(1.05) contrast(1.05)',
      payouts: { 3: 20, 4: 55, 5: 180 },
      payoutsSC: { 3: 20, 4: 55, 5: 180 },
      accentColor: '#ec4899',
      description:
        "Sacred Solar Lotus of Queen Bastet. Awakes and energizes Bastet towards the Grand Celestial Strike!",
    },
    {
      id: 'anubis_scepter',
      name: "Anubis's Celestial Jackal Scepter",
      tier: 'high',
      isGuardianAwakener: true,
      awakensGuardian: 'anubis',
      weight: 7.5,
      weightSC: 7.5,
      image: '/assets/symbols/high/anubis_scepter.jpg',
      noFrameImage: '/assets/symbols/high/anubis_scepter.jpg',
      frameImage: '/assets/psd/symbol_frame_gold.png',
      neonFilter: 'saturate(1.2) brightness(1.05) contrast(1.05)',
      payouts: { 3: 20, 4: 55, 5: 180 },
      payoutsSC: { 3: 20, 4: 55, 5: 180 },
      accentColor: '#00e5ff',
      description:
        "Sacred Was Scepter of Anubis. Unleashes celestial lightning arcs to awaken and charge Anubis!",
    },
    {
      id: 'eye',
      name: 'Crimson Ruby Eye of Horus',
      tier: 'high',
      isTopHigh: true,
      weight: 10.5,
      weightSC: 10.7,
      image: '/assets/symbols/high/high_eye.png',
      noFrameImage: '/assets/symbols/high/high_eye_no_frame.png',
      frameImage: '/assets/psd/symbol_frame_gold.png',
      neonFilter: 'saturate(1.22) brightness(1.05) contrast(1.06)',
      payouts: { 3: 16, 4: 45, 5: 150 },
      payoutsSC: { 3: 16, 4: 45, 5: 150 },
      accentColor: '#ef4444',
      description:
        '3D Gold & Cabochon Ruby Wedjat Eye bursting out of a Crimson Ruby velvet tile.',
    },
    {
      id: 'ankh',
      name: 'Royal Amethyst Ankh Cuff',
      tier: 'high',
      weight: 12.5,
      weightSC: 12.7,
      image: '/assets/symbols/high/high_ankh.png',
      noFrameImage: '/assets/symbols/high/high_ankh_no_frame.png',
      frameImage: '/assets/psd/symbol_frame_ankh.png',
      neonFilter: 'saturate(1.22) brightness(1.05) contrast(1.06)',
      payouts: { 3: 12, 4: 34, 5: 110 },
      payoutsSC: { 3: 12, 4: 34, 5: 110 },
      accentColor: '#c084fc',
      description:
        '3D Gold & Amethyst Gem Ankh Cuff bursting out of a Royal Purple velvet tile.',
    },
    {
      id: 'scarab',
      name: 'Emerald Jade Winged Scarab',
      tier: 'high',
      weight: 14.5,
      weightSC: 14.7,
      image: '/assets/symbols/high/high_scarab.png',
      noFrameImage: '/assets/symbols/high/high_scarab_no_frame.png',
      frameImage: '/assets/psd/symbol_frame_scarab.png',
      neonFilter: 'saturate(1.22) brightness(1.05) contrast(1.06)',
      payouts: { 3: 10, 4: 26, 5: 85 },
      payoutsSC: { 3: 10, 4: 26, 5: 85 },
      accentColor: '#10b981',
      description:
        '3D Winged Gold & Translucent Emerald Scarab bursting at a 45° angle off a Jade tile.',
    },
    {
      id: 'necklace',
      name: 'Lapis Sapphire Lotus Collar',
      tier: 'high',
      weight: 16.5,
      weightSC: 16.7,
      image: '/assets/symbols/high/high_necklace.png',
      noFrameImage: '/assets/symbols/high/high_necklace_no_frame.png',
      frameImage: '/assets/psd/symbol_frame_necklace.png',
      neonFilter: 'saturate(1.22) brightness(1.05) contrast(1.06)',
      payouts: { 3: 8, 4: 20, 5: 65 },
      payoutsSC: { 3: 8, 4: 20, 5: 65 },
      accentColor: '#3b82f6',
      description:
        '3D Gold & Amber-Sapphire Lotus Necklace bursting off a Royal Lapis Blue tile.',
    },
    {
      id: 'neon_a',
      name: '3D Ruby-Rose Royal Ace (A)',
      tier: 'low',
      weight: 23.8,
      weightSC: 23.6,
      is3DRoyal: true,
      letter: 'A',
      tileBgStart: '#6b0f2b',
      tileBgEnd: '#2d0412',
      gemPrimary: '#ff1e56',
      gemHighlight: '#ff8da1',
      gemSecondary: '#00e5ff',
      tiltDeg: -7,
      image: '/assets/psd/symbol_frame_gold.png',
      payouts: { 3: 5, 4: 14, 5: 40 },
      payoutsSC: { 3: 5, 4: 14, 5: 40 },
      accentColor: '#f43f5e',
      description:
        '3D Beveled Gold & Cabochon Ruby Ace ("A") popping off a Crimson-Rose velvet tile.',
    },
    {
      id: 'neon_k',
      name: '3D Turquoise-Cyan Royal King (K)',
      tier: 'low',
      weight: 25.8,
      weightSC: 25.6,
      is3DRoyal: true,
      letter: 'K',
      tileBgStart: '#064e5b',
      tileBgEnd: '#022229',
      gemPrimary: '#00e5ff',
      gemHighlight: '#a5f3fc',
      gemSecondary: '#f59e0b',
      tiltDeg: 6,
      image: '/assets/psd/symbol_frame_necklace.png',
      payouts: { 3: 4, 4: 11, 5: 30 },
      payoutsSC: { 3: 4, 4: 11, 5: 30 },
      accentColor: '#00e5ff',
      description:
        '3D Beveled Gold & Turquoise-Sapphire King ("K") popping off a Deep Teal velvet tile.',
    },
    {
      id: 'neon_q',
      name: '3D Amethyst-Orchid Royal Queen (Q)',
      tier: 'low',
      weight: 27.8,
      weightSC: 27.6,
      is3DRoyal: true,
      letter: 'Q',
      tileBgStart: '#4c116b',
      tileBgEnd: '#1e042e',
      gemPrimary: '#d946ef',
      gemHighlight: '#f5d0fe',
      gemSecondary: '#38bdf8',
      tiltDeg: -6,
      image: '/assets/psd/symbol_frame_ankh.png',
      payouts: { 3: 3, 4: 8, 5: 22 },
      payoutsSC: { 3: 3, 4: 8, 5: 22 },
      accentColor: '#d946ef',
      description:
        '3D Beveled Gold & Cabochon Amethyst Queen ("Q") popping off a Royal Orchid tile.',
    },
    {
      id: 'neon_j',
      name: '3D Amber-Emerald Royal Jack (J)',
      tier: 'low',
      weight: 30.8,
      weightSC: 30.6,
      is3DRoyal: true,
      letter: 'J',
      tileBgStart: '#0d4a26',
      tileBgEnd: '#031f0f',
      gemPrimary: '#10b981',
      gemHighlight: '#6ee7b7',
      gemSecondary: '#fbbf24',
      tiltDeg: 7,
      image: '/assets/psd/symbol_frame_scarab.png',
      payouts: { 3: 2, 4: 6, 5: 16 },
      payoutsSC: { 3: 2, 4: 6, 5: 16 },
      accentColor: '#fbbf24',
      description:
        '3D Beveled Gold & Cabochon Emerald-Amber Jack ("J") popping off a Forest Jade tile.',
    },
    {
      id: 'neon_10',
      name: '3D Cobalt-Sapphire Royal Ten (10)',
      tier: 'low',
      weight: 34.8,
      weightSC: 34.6,
      is3DRoyal: true,
      letter: '10',
      tileBgStart: '#0f172a',
      tileBgEnd: '#020617',
      gemPrimary: '#38bdf8',
      gemHighlight: '#e0f2fe',
      gemSecondary: '#f59e0b',
      tiltDeg: -5,
      image: '/assets/psd/symbol_frame_necklace.png',
      payouts: { 3: 2, 4: 5, 5: 12 },
      payoutsSC: { 3: 2, 4: 5, 5: 12 },
      accentColor: '#38bdf8',
      description:
        '3D Beveled Gold & Cobalt-Sapphire Ten ("10") popping off a Deep Midnight velvet tile.',
    },
  ],

  // 9. 15 Paylines (Aligned with Egyptian Royalty & the 7 Sacred Chakras)
  paylines: [
    { id: 1, name: 'Solar Plexus Sovereign Gold', rows: [1, 1, 1, 1, 1], color: '#ffd700' },
    { id: 2, name: 'Throat Chakra Sapphire Beam', rows: [0, 0, 0, 0, 0], color: '#00e5ff' },
    { id: 3, name: 'Heart Chakra Emerald Dynasty', rows: [2, 2, 2, 2, 2], color: '#10b981' },
    { id: 4, name: 'Root Chakra Ruby Throne', rows: [0, 1, 2, 1, 0], color: '#f43f5e' },
    { id: 5, name: 'Crown Chakra Amethyst Lotus', rows: [2, 1, 0, 1, 2], color: '#c084fc' },
    { id: 6, name: 'Sacral Chakra Amber Diadem', rows: [0, 0, 1, 0, 0], color: '#f59e0b' },
    { id: 7, name: 'Third-Eye Turquoise Horizon', rows: [2, 2, 1, 2, 2], color: '#38bdf8' },
    { id: 8, name: 'Queen Nefertiti Rose Lotus', rows: [1, 2, 2, 2, 1], color: '#ec4899' },
    { id: 9, name: 'Pharaoh Ramesses Ridge', rows: [1, 0, 0, 0, 1], color: '#fde047' },
    { id: 10, name: 'Kundalini Ascending Wave', rows: [1, 0, 1, 0, 1], color: '#2dd4bf' },
    { id: 11, name: 'Cleopatra Descending Wave', rows: [1, 2, 1, 2, 1], color: '#a855f7' },
    { id: 12, name: 'Manipura Solar Topaz Step', rows: [0, 1, 0, 1, 0], color: '#fbbf24' },
    { id: 13, name: 'Ajna Third-Eye Sapphire Step', rows: [2, 1, 2, 1, 2], color: '#60a5fa' },
    { id: 14, name: 'Anahata Sacred Jade Crest', rows: [1, 1, 0, 1, 1], color: '#34d399' },
    { id: 15, name: 'Muladhara Royal Ruby Sanctuary', rows: [1, 1, 2, 1, 1], color: '#fb7185' },
  ],
};

// ============================================================================
// DERIVED EXPORTS & ROLE-BASED SYMBOL HELPERS
// (Components import these so they never hardcode any theme-specific IDs!)
// ============================================================================

export const CASINO_BRAND = ACTIVE_THEME.brand;
export const THEME_ASSETS = ACTIVE_THEME.assets;
export const GUARDIANS = ACTIVE_THEME.guardians;
export const SPLASH_CONFIG = ACTIVE_THEME.splash;
export const THEME_COPY = ACTIVE_THEME.uiCopy;
export const COLOR_PALETTES = ACTIVE_THEME.palettes;
export const BONUS_CONFIG = ACTIVE_THEME.bonus;
export const BONUS_JACKPOT_TIERS = ACTIVE_THEME.bonus.jackpotTiers;
export const SYMBOLS = ACTIVE_THEME.symbols;
export const PAYLINES = ACTIVE_THEME.paylines;

/**
 * Returns the active symbol suite calibrated for the given currency mode:
 * - 'GC' Mode (Social Play): Calibrated for ~90% RTP (10% house hold)
 * - 'SC' Mode (Sweepstakes / Cash Prizes): Calibrated for ~93.2% RTP (6.8% house hold)
 */
export function getSymbols(currencyMode = 'GC') {
  if (currencyMode === 'SC') {
    return ACTIVE_THEME.symbols.map((s) => ({
      ...s,
      weight: s.weightSC ?? s.weight,
      payouts: s.payoutsSC ?? s.payouts,
    }));
  }
  return ACTIVE_THEME.symbols;
}

export function getWildSymbol(currencyMode = 'GC') {
  const syms = getSymbols(currencyMode);
  return syms.find((s) => s.isWild && !s.isExpanding) || syms[0];
}

export function getExpandingSymbol(currencyMode = 'GC') {
  const syms = getSymbols(currencyMode);
  return syms.find((s) => s.isExpanding) || syms[1];
}

export function getBonusSymbol(currencyMode = 'GC') {
  const syms = getSymbols(currencyMode);
  return syms.find((s) => s.isBonus) || syms[2];
}

export function getTopHighSymbol(currencyMode = 'GC') {
  const syms = getSymbols(currencyMode);
  return (
    syms.find((s) => s.isTopHigh) ||
    syms.find((s) => s.tier === 'high') ||
    syms[3]
  );
}

export function getRegularSymbols(currencyMode = 'GC') {
  return getSymbols(currencyMode).filter((s) => !s.isWild && !s.isExpanding && !s.isBonus);
}

export const PSD_DIGIT_SPRITES = {
  '0': '/assets/psd/num_0.png',
  '1': '/assets/psd/num_1.png',
  '2': '/assets/psd/num_2.png',
  '3': '/assets/psd/num_3.png',
  '4': '/assets/psd/num_4.png',
  '5': '/assets/psd/num_5.png',
  '6': '/assets/psd/num_6.png',
  '7': '/assets/psd/num_7.png',
  '8': '/assets/psd/num_8.png',
  '9': '/assets/psd/num_9.png',
  '.': '/assets/psd/num_dot.png',
  ',': '/assets/psd/num_comma.png',
};

// ============================================================================
// ALL-NEW CELESTIAL FREE SPINS BONUS ROUND SYMBOL SUITE & CONFIGURATION
// ============================================================================
export const FREE_SPINS_CONFIG = {
  title: 'CELESTIAL SOLAR FREE SPINS',
  subTitle: 'ALL WINS MULTIPLIED BY 2× • SOLAR RETRIGGERS ACTIVE!',
  defaultSpins: 10,
  winMultiplier: 2,
  retriggerSpins: 3,
  symbols: [
    {
      id: 'fs_wild',
      name: 'Solar Phoenix 3× Wild',
      letter: 'WILD',
      isWild: true,
      weight: 1.2,
      image: '/assets/symbols/wild/wild.png',
      payouts: { 3: 18, 4: 60, 5: 450 },
      gemColor: '#f59e0b',
      gemHighlight: '#fffbeb',
      tileBgStart: '#7c2d12',
      tileBgEnd: '#2a0a04',
      badge: '3× WILD',
      accentColor: '#f59e0b',
      icon: '🔥',
      description: 'Solar Phoenix 3D Wild. Multiplies line wins by 2×!',
    },
    {
      id: 'fs_retrigger',
      name: 'Sun God Ra Aureole',
      letter: '+3 SPINS',
      isScatter: true,
      weight: 1.1,
      image: '/assets/symbols/high/high_scarab_no_frame.png',
      payouts: { 3: 10, 4: 28, 5: 80 },
      gemColor: '#ffd700',
      gemHighlight: '#ffffff',
      tileBgStart: '#854d0e',
      tileBgEnd: '#3a1a02',
      badge: '+3 SPINS',
      accentColor: '#ffd700',
      icon: '☀️',
      description: 'Land 3 or more anywhere to retrigger +3 FREE SPINS!',
    },
    {
      id: 'fs_mask',
      name: 'Diamond Solar Pharaoh Mask',
      letter: 'MASK',
      isHigh: true,
      weight: 5.5,
      image: '/assets/symbols/high/high_eye_no_frame.png',
      payouts: { 3: 10, 4: 28, 5: 85 },
      gemColor: '#00e5ff',
      gemHighlight: '#e0f2fe',
      tileBgStart: '#0c4a6e',
      tileBgEnd: '#021e30',
      accentColor: '#00e5ff',
      icon: '👑',
      description: 'Diamond encrusted 3D Pharaoh death mask.',
    },
    {
      id: 'fs_falcon',
      name: 'Golden Solar Horus Falcon',
      letter: 'FALCON',
      isHigh: true,
      weight: 6.5,
      image: '/assets/symbols/high/high_necklace_no_frame.png',
      payouts: { 3: 7, 4: 20, 5: 60 },
      gemColor: '#10b981',
      gemHighlight: '#a7f3d0',
      tileBgStart: '#064e3b',
      tileBgEnd: '#022319',
      accentColor: '#10b981',
      icon: '🦅',
      description: 'Emerald-winged 3D Solar Falcon of Horus.',
    },
    {
      id: 'fs_scepter',
      name: 'Crimson Sun Scepter',
      letter: 'SCEPTER',
      isHigh: true,
      weight: 7.5,
      image: '/assets/symbols/high/high_ankh_no_frame.png',
      payouts: { 3: 6, 4: 16, 5: 45 },
      gemColor: '#ef4444',
      gemHighlight: '#fee2e2',
      tileBgStart: '#7f1d1d',
      tileBgEnd: '#310909',
      accentColor: '#ef4444',
      icon: '⚡',
      description: 'Ruby-studded flail and crook solar power scepter.',
    },
    {
      id: 'fs_scarab',
      name: 'Celestial Amethyst Scarab',
      letter: 'SCARAB',
      isHigh: true,
      weight: 8.5,
      image: '/assets/symbols/high/high_scarab_no_frame.png',
      payouts: { 3: 5, 4: 12, 5: 32 },
      gemColor: '#c084fc',
      gemHighlight: '#f3e8ff',
      tileBgStart: '#581c87',
      tileBgEnd: '#24083a',
      accentColor: '#c084fc',
      icon: '🪲',
      description: 'Deep violet amethyst celestial sun beetle.',
    },
    {
      id: 'fs_royal_a',
      name: 'Solar Prismatic Ace',
      letter: 'A',
      isRoyal: true,
      weight: 24,
      payouts: { 3: 3, 4: 7, 5: 18 },
      gemColor: '#f43f5e',
      gemHighlight: '#ffe4e6',
      tileBgStart: '#4c0519',
      tileBgEnd: '#1f020a',
      accentColor: '#f43f5e',
      icon: '💎',
      description: '3D Prismatic Ruby Ace in brushed gold.',
    },
    {
      id: 'fs_royal_k',
      name: 'Solar Prismatic King',
      letter: 'K',
      isRoyal: true,
      weight: 27,
      payouts: { 3: 2, 4: 6, 5: 14 },
      gemColor: '#38bdf8',
      gemHighlight: '#e0f2fe',
      tileBgStart: '#082f49',
      tileBgEnd: '#021420',
      accentColor: '#38bdf8',
      icon: '💠',
      description: '3D Prismatic Sapphire King in brushed gold.',
    },
    {
      id: 'fs_royal_q',
      name: 'Solar Prismatic Queen',
      letter: 'Q',
      isRoyal: true,
      weight: 30,
      payouts: { 3: 2, 4: 4, 5: 10 },
      gemColor: '#34d399',
      gemHighlight: '#ecfdf5',
      tileBgStart: '#022c22',
      tileBgEnd: '#01140f',
      accentColor: '#34d399',
      icon: '✨',
      description: '3D Prismatic Emerald Queen in brushed gold.',
    },
    {
      id: 'fs_royal_j',
      name: 'Solar Prismatic Jack',
      letter: 'J',
      isRoyal: true,
      weight: 34,
      payouts: { 3: 1, 4: 3, 5: 8 },
      gemColor: '#a855f7',
      gemHighlight: '#faf5ff',
      tileBgStart: '#3b0764',
      tileBgEnd: '#170329',
      accentColor: '#a855f7',
      icon: '🔮',
      description: '3D Prismatic Amethyst Jack in brushed gold.',
    },
    {
      id: 'fs_royal_10',
      name: 'Solar Prismatic Ten',
      letter: '10',
      isRoyal: true,
      weight: 38,
      payouts: { 3: 1, 4: 2, 5: 6 },
      gemColor: '#38bdf8',
      gemHighlight: '#e0f2fe',
      tileBgStart: '#0f172a',
      tileBgEnd: '#020617',
      accentColor: '#38bdf8',
      icon: '💠',
      description: '3D Prismatic Cobalt-Sapphire Ten in brushed gold.',
    },
  ],
};

// ============================================================================
// UV BLACKLIGHT TURBO FREE SPINS BONUS CONFIGURATION
// ============================================================================
export const BLACKLIGHT_FREE_SPINS_CONFIG = {
  id: 'blacklight_turbo',
  title: 'UV BLACKLIGHT TURBO FREE SPINS',
  subTitle: '5 OR 10 TURBO SPINS • 3× UV MULTIPLIER • BLACKLIGHT MODE ACTIVE!',
  spinOptions: [5, 10],
  winMultiplier: 3,
  turboLocked: true,
  blacklightTheme: true,
  palette: {
    backdrop: '#020008',
    ultraviolet: '#b026ff',
    magenta: '#ff00d4',
    cyan: '#00f5ff',
    lime: '#39ff14',
    yellow: '#ffe600',
  },
};
