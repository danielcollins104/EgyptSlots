// ============================================================================
// CENTRALIZED CASINO AUDIO MANIFEST & MIXING TARGETS
// ============================================================================
// Defines every mastered audio asset, anti-fatigue variation pool, preload
// priority tier, bus assignment, and initial relative mixing levels in dB.
// ============================================================================

export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

// Phase 8: Relative Mixing Targets (dB)
export const MIX_LEVELS_DB = Object.freeze({
  music: -20,        // Background music bed
  ambience: -24,     // Subtle luxury casino lounge ambience
  reel: -15,         // Continuous reel movement & stops
  button: -12,       // UI, spin button, bet & settings interactions
  win: -10,          // Ordinary net wins & coin collection
  bonus: -8,         // Bonus activations, multipliers & feature SFX
  celebration: -6,   // Large wins, jackpots & major celebrations
});

export const MIX_BUS_GAINS = Object.freeze({
  music: dbToGain(MIX_LEVELS_DB.music),
  ambience: dbToGain(MIX_LEVELS_DB.ambience),
  reel: dbToGain(MIX_LEVELS_DB.reel),
  button: dbToGain(MIX_LEVELS_DB.button),
  win: dbToGain(MIX_LEVELS_DB.win),
  bonus: dbToGain(MIX_LEVELS_DB.bonus),
  celebration: dbToGain(MIX_LEVELS_DB.celebration),
});

// Phase 4: Calibrated Salon Convolution Reverb Send Levels per Bus
export const REVERB_SEND_LEVELS = Object.freeze({
  button: 0.0,       // Tactile UI stays dry & immediate
  reel: 0.06,        // Subtle cabinet body resonance
  win: 0.16,         // Warm velvet lounge bloom on genuine net wins
  bonus: 0.24,       // Expansive chamber acoustics on bonus events
  celebration: 0.30, // Luxurious Las Vegas hall tail on major wins & jackpots
});

// Phase 2 & 6: Testable Audio Arrangement Profiles (A/B/C Player Testing & Personalization)
export const AUDIO_PROFILES = Object.freeze({
  grand_vegas: {
    id: 'grand_vegas',
    label: 'Grand Vegas Studio',
    subtitle: 'Balanced luxury clarity, subtle salon reverb & stereo stage',
    warmthLowpassHz: 2600,
    warmthQ: 0.65,
    reverbWetScale: 1.0,
    compressorThreshold: -16.0,
    compressorKnee: 16.0,
    compressorRatio: 3.8,
    limiterThreshold: -1.8,
    stereoWidth: 1.0,
  },
  velvet_lounge: {
    id: 'velvet_lounge',
    label: 'Velvet Lounge',
    subtitle: 'Ultra-warm low-fatigue 1.45 kHz silk roll-off for marathon play',
    warmthLowpassHz: 1450,
    warmthQ: 0.6,
    reverbWetScale: 0.68,
    compressorThreshold: -17.5,
    compressorKnee: 18.0,
    compressorRatio: 3.5,
    limiterThreshold: -2.0,
    stereoWidth: 0.85,
  },
  night_clarity: {
    id: 'night_clarity',
    label: 'Night / Clarity',
    subtitle: 'Compressed dynamic range & dry signal clarity for mobile/quiet play',
    warmthLowpassHz: 2100,
    warmthQ: 0.55,
    reverbWetScale: 0.25,
    compressorThreshold: -22.0,
    compressorKnee: 12.0,
    compressorRatio: 6.0,
    limiterThreshold: -3.2,
    stereoWidth: 0.5,
  },
});

// Phase 4 & 5: Dynamic Range Management Overrides
export const DYNAMIC_RANGE_MODES = Object.freeze({
  standard: {
    id: 'standard',
    label: 'Standard',
    thresholdOffsetDb: 0,
    ratioScale: 1.0,
    limiterOffsetDb: 0,
  },
  night: {
    id: 'night',
    label: 'Night / Quiet',
    thresholdOffsetDb: -6.0,
    ratioScale: 1.55,
    limiterOffsetDb: -1.5,
  },
  wide: {
    id: 'wide',
    label: 'Wide Cinema',
    thresholdOffsetDb: 3.0,
    ratioScale: 0.72,
    limiterOffsetDb: 0.4,
  },
});

// Phase 3A: Background Music Context Tracks
export const MUSIC_TRACKS = Object.freeze({
  main: {
    id: 'main',
    title: 'Enchanted Pulse',
    subtitle: 'Main Casino Luxury Flow',
    src: '/assets/audio/track1_enchanted_pulse.mp3',
    loop: true,
    usesAdaptiveBed: true,
  },
  alt: {
    id: 'alt',
    title: 'Enchanted Pulse (Deep)',
    subtitle: 'Alternative Luxury Flow Variation',
    src: '/assets/audio/track2_enchanted_pulse_extended.mp3',
    loop: true,
    usesAdaptiveBed: true,
  },
  vip: {
    id: 'vip',
    title: 'Jagged High Pressure',
    subtitle: 'VIP High-Roller Atmosphere',
    src: '/assets/audio/track3_jagged_high_pressure.mp3',
    loop: true,
    usesAdaptiveBed: true,
  },
  bonus: {
    id: 'bonus',
    title: 'Royal Bonus Chamber',
    subtitle: 'Bonus Round Luxury Groove (D Minor)',
    src: '/assets/audio/music/bonus_chamber_loop.mp3',
    loop: true,
    usesAdaptiveBed: false,
  },
  bonus_celestial: {
    id: 'bonus_celestial',
    title: 'Celestial Temple Overdrive',
    subtitle: 'Guardian & Boss Bonus Suite (E Minor)',
    src: '/assets/audio/music/bonus_celestial_overdrive_loop.mp3',
    loop: true,
    usesAdaptiveBed: false,
  },
  free_spins: {
    id: 'free_spins',
    title: 'Solar Free Spins Overdrive',
    subtitle: 'High-Energy Free Spins Suite',
    src: '/assets/audio/music/free_spins_energy_loop.mp3',
    loop: true,
    usesAdaptiveBed: false,
  },
  jackpot: {
    id: 'jackpot',
    title: 'Pharaoh Jackpot Celebration',
    subtitle: 'Royal Jackpot Victory Fanfare',
    src: '/assets/audio/music/jackpot_celebration_loop.mp3',
    loop: true,
    usesAdaptiveBed: false,
  },
});

export const AMBIENCE_TRACK = Object.freeze({
  id: 'casino_lounge_ambience',
  title: 'Luxury Casino Lounge Ambience',
  src: '/assets/audio/ambience/casino_lounge_ambience.mp3',
  loop: true,
});

// Phase 3B/C/D: Categorized SFX Variation Pools
export const SFX_POOLS = Object.freeze({
  // UI & Interaction Sounds
  uiClick: {
    bus: 'button',
    priority: 1,
    cooldownMs: 38,
    preload: 'critical',
    maxDetuneCents: 28,
    files: [
      '/assets/audio/sfx/ui_click_01.mp3',
      '/assets/audio/sfx/ui_click_02.mp3',
      '/assets/audio/sfx/ui_click_03.mp3',
      '/assets/audio/sfx/ui_click_04.mp3',
      '/assets/audio/sfx/ui_click_05.mp3',
    ],
  },
  spinClick: {
    bus: 'button',
    priority: 2,
    cooldownMs: 65,
    preload: 'critical',
    maxDetuneCents: 18,
    files: [
      '/assets/audio/sfx/spin_click_01.mp3',
      '/assets/audio/sfx/spin_click_02.mp3',
      '/assets/audio/sfx/spin_click_03.mp3',
    ],
  },
  betUp: {
    bus: 'button',
    priority: 2,
    cooldownMs: 45,
    preload: 'critical',
    maxDetuneCents: 12,
    files: [
      '/assets/audio/sfx/bet_up_01.mp3',
      '/assets/audio/sfx/bet_up_02.mp3',
    ],
  },
  betDown: {
    bus: 'button',
    priority: 2,
    cooldownMs: 45,
    preload: 'critical',
    maxDetuneCents: 12,
    files: [
      '/assets/audio/sfx/bet_down_01.mp3',
      '/assets/audio/sfx/bet_down_02.mp3',
    ],
  },
  menuNav: {
    bus: 'button',
    priority: 1,
    cooldownMs: 55,
    preload: 'gameplay',
    maxDetuneCents: 15,
    files: [
      '/assets/audio/sfx/menu_nav_01.mp3',
      '/assets/audio/sfx/menu_nav_02.mp3',
      '/assets/audio/sfx/menu_nav_03.mp3',
      '/assets/audio/sfx/menu_nav_04.mp3',
    ],
  },
  settingsToggle: {
    bus: 'button',
    priority: 2,
    cooldownMs: 40,
    preload: 'critical',
    maxDetuneCents: 10,
    files: [
      '/assets/audio/sfx/settings_toggle_01.mp3',
      '/assets/audio/sfx/settings_toggle_02.mp3',
    ],
  },

  // Slot Spin Mechanics
  spinInit: {
    bus: 'reel',
    priority: 3,
    cooldownMs: 85,
    preload: 'critical',
    maxDetuneCents: 15,
    files: [
      '/assets/audio/sfx/spin_init_01.mp3',
      '/assets/audio/sfx/spin_init_02.mp3',
      '/assets/audio/sfx/spin_init_03.mp3',
      '/assets/audio/sfx/spin_init_04.mp3',
    ],
  },
  reelAccel: {
    bus: 'reel',
    priority: 2,
    cooldownMs: 120,
    preload: 'critical',
    maxDetuneCents: 15,
    files: [
      '/assets/audio/sfx/reel_accel_01.mp3',
      '/assets/audio/sfx/reel_accel_02.mp3',
    ],
  },
  reelSpinLoop: {
    bus: 'reel',
    priority: 2,
    cooldownMs: 0,
    preload: 'critical',
    loop: true,
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/reel_spin_loop.mp3',
      '/assets/audio/sfx/reel_spin_loop_02.mp3',
      '/assets/audio/sfx/reel_spin_loop_03.mp3',
    ],
  },
  reelStop: {
    bus: 'reel',
    priority: 3,
    cooldownMs: 25,
    preload: 'critical',
    maxDetuneCents: 10,
    files: [
      '/assets/audio/sfx/reel_stop_01.mp3',
      '/assets/audio/sfx/reel_stop_02.mp3',
      '/assets/audio/sfx/reel_stop_03.mp3',
      '/assets/audio/sfx/reel_stop_04.mp3',
      '/assets/audio/sfx/reel_stop_05.mp3',
      '/assets/audio/sfx/reel_stop_06.mp3',
      '/assets/audio/sfx/reel_stop_07.mp3',
      '/assets/audio/sfx/reel_stop_08.mp3',
    ],
  },
  symbolLandHigh: {
    bus: 'reel',
    priority: 3,
    cooldownMs: 35,
    preload: 'critical',
    maxDetuneCents: 14,
    files: [
      '/assets/audio/sfx/symbol_land_high_01.mp3',
      '/assets/audio/sfx/symbol_land_high_02.mp3',
    ],
  },
  symbolLandSpecial: {
    bus: 'bonus',
    priority: 4,
    cooldownMs: 45,
    preload: 'critical',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/symbol_land_special_01.mp3',
      '/assets/audio/sfx/symbol_land_special_02.mp3',
      '/assets/audio/sfx/symbol_land_special_03.mp3',
    ],
  },

  // Honest Neutral Outcome Cues (Non-Reward)
  outcomeLoss: {
    bus: 'reel',
    priority: 1,
    cooldownMs: 140,
    preload: 'gameplay',
    maxDetuneCents: 15,
    files: ['/assets/audio/sfx/outcome_loss_neutral.mp3'],
  },
  outcomeBreakEven: {
    bus: 'win',
    priority: 2,
    cooldownMs: 180,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/outcome_breakeven.mp3'],
  },
  outcomePartialReturn: {
    bus: 'reel',
    priority: 2,
    cooldownMs: 180,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/outcome_partial_return.mp3'],
  },

  // Genuine Net-Win Rewards
  winSmall: {
    bus: 'win',
    priority: 4,
    cooldownMs: 150,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/win_small_01.mp3',
      '/assets/audio/sfx/win_small_02.mp3',
      '/assets/audio/sfx/win_small_03.mp3',
      '/assets/audio/sfx/win_small_04.mp3',
    ],
  },
  winMedium: {
    bus: 'win',
    priority: 5,
    cooldownMs: 220,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/win_medium_01.mp3',
      '/assets/audio/sfx/win_medium_02.mp3',
      '/assets/audio/sfx/win_medium_03.mp3',
      '/assets/audio/sfx/win_medium_04.mp3',
    ],
  },
  winLarge: {
    bus: 'celebration',
    priority: 6,
    cooldownMs: 320,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/win_large_01.mp3',
      '/assets/audio/sfx/win_large_02.mp3',
      '/assets/audio/sfx/win_large_03.mp3',
    ],
  },
  jackpotMini: {
    bus: 'celebration',
    priority: 8,
    cooldownMs: 400,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/jackpot_mini.mp3'],
  },
  jackpotMinor: {
    bus: 'celebration',
    priority: 9,
    cooldownMs: 450,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/jackpot_minor.mp3'],
  },
  jackpotMajor: {
    bus: 'celebration',
    priority: 10,
    cooldownMs: 500,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/jackpot_major.mp3'],
  },
  jackpotGrand: {
    bus: 'celebration',
    priority: 11,
    cooldownMs: 600,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/jackpot_grand.mp3'],
  },

  // Bonus, Free Spins, Multiplier, Achievement & Collection Events
  bonusActivate: {
    bus: 'bonus',
    priority: 7,
    cooldownMs: 350,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/bonus_activate.mp3',
      '/assets/audio/sfx/bonus_activate_02.mp3',
      '/assets/audio/sfx/bonus_activate_03.mp3',
    ],
  },
  freeSpinsActivate: {
    bus: 'bonus',
    priority: 7,
    cooldownMs: 350,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/free_spins_activate.mp3',
      '/assets/audio/sfx/free_spins_activate_02.mp3',
    ],
  },
  multiplierActivate: {
    bus: 'bonus',
    priority: 5,
    cooldownMs: 140,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/multiplier_activate.mp3'],
  },
  achievementUnlocked: {
    bus: 'bonus',
    priority: 6,
    cooldownMs: 300,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/achievement_unlocked.mp3',
      '/assets/audio/sfx/achievement_unlocked_02.mp3',
      '/assets/audio/sfx/achievement_unlocked_03.mp3',
    ],
  },
  collectionCompleted: {
    bus: 'celebration',
    priority: 7,
    cooldownMs: 400,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/collection_completed.mp3'],
  },
  specialEventCompleted: {
    bus: 'celebration',
    priority: 7,
    cooldownMs: 400,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/special_event_completed.mp3'],
  },

  // Additional Luxury Casino Effects
  coinCollect: {
    bus: 'win',
    priority: 2,
    cooldownMs: 45,
    preload: 'critical',
    maxDetuneCents: 24,
    files: [
      '/assets/audio/sfx/coin_collect_01.mp3',
      '/assets/audio/sfx/coin_collect_02.mp3',
      '/assets/audio/sfx/coin_collect_03.mp3',
      '/assets/audio/sfx/coin_collect_04.mp3',
      '/assets/audio/sfx/coin_collect_05.mp3',
      '/assets/audio/sfx/coin_collect_06.mp3',
      '/assets/audio/sfx/coin_collect_07.mp3',
      '/assets/audio/sfx/coin_collect_08.mp3',
    ],
  },
  metallicChime: {
    bus: 'win',
    priority: 3,
    cooldownMs: 120,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/metallic_chime_01.mp3',
      '/assets/audio/sfx/metallic_chime_02.mp3',
    ],
  },
  goldSparkle: {
    bus: 'win',
    priority: 3,
    cooldownMs: 140,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: [
      '/assets/audio/sfx/gold_sparkle_01.mp3',
      '/assets/audio/sfx/gold_sparkle_02.mp3',
    ],
  },
  celebrationBurst: {
    bus: 'celebration',
    priority: 6,
    cooldownMs: 260,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/celebration_burst.mp3'],
  },
  rewardReveal: {
    bus: 'bonus',
    priority: 4,
    cooldownMs: 160,
    preload: 'bonus',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/reward_reveal.mp3'],
  },
  musicTransition: {
    bus: 'bonus',
    priority: 4,
    cooldownMs: 280,
    preload: 'gameplay',
    maxDetuneCents: 0,
    files: ['/assets/audio/sfx/music_transition.mp3'],
  },
});

export function getFilesByPreloadTier(tier) {
  const urls = [];
  Object.values(SFX_POOLS).forEach((pool) => {
    if (pool.preload === tier) {
      pool.files.forEach((src) => urls.push(src));
    }
  });
  return urls;
}

export function getAllManifestAudioFiles() {
  const urls = new Set();
  Object.values(MUSIC_TRACKS).forEach((t) => urls.add(t.src));
  urls.add(AMBIENCE_TRACK.src);
  Object.values(SFX_POOLS).forEach((pool) => {
    pool.files.forEach((src) => urls.add(src));
  });
  return Array.from(urls);
}
