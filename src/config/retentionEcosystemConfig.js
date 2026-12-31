// ============================================================================
// UNIFIED RETENTION, PROGRESSION, EVENTS, SOCIAL, LIFECYCLE & MONETIZATION
// CONFIGURATION (`src/config/retentionEcosystemConfig.js`)
// ============================================================================
// Single source of truth shared by server-authoritative SQLite/DO services
// (`server/finance/*`) and React/Capacitor/Electron UI components (`src/*`).
//
// Core Invariants:
//   1. Zero RNG or payout manipulation — all progression/events/social/VIP
//      mechanics operate cleanly outside the authoritative SlotMathEngine.
//   2. Non-wagering participation paths earn meaningful XP, achievements, and
//      cosmetics so non-paying & casual players enjoy full progression.
//   3. Sweepstakes compliance: cosmetic themes, frames, gifts, and passes
//      transact strictly in Gold Coins (GC) and never mint or sell SC.
//   4. Ethical player lifecycle: zero deceptive urgency, guilt, streak-shaming,
//      loss-recovery copy, or compulsive-play triggers.
// ============================================================================

export const RETENTION_ECOSYSTEM_VERSION = '3.0.0-unified-retention';

// ----------------------------------------------------------------------------
// 1. ACHIEVEMENT CATEGORIES & CATALOG (Wagering + Non-Wagering Participation)
// ----------------------------------------------------------------------------
export const ACHIEVEMENT_CATEGORIES = [
  { id: 'onboarding', label: 'Getting Started', icon: '🧭', description: 'Learn the ropes through guided exploration — no wagering required.' },
  { id: 'gameplay', label: 'Slot Mastery', icon: '🎰', description: 'Celebrate spins, bonus triggers, expanding wilds, and transparent outcomes.' },
  { id: 'collections', label: 'Relic Collector', icon: '🏺', description: 'Assemble Sacred Relic sets and unlock Guardian mastery.' },
  { id: 'social', label: 'Community & Friends', icon: '🤝', description: 'Connect with friends, send cosmetic gifts, and share temple cheers.' },
  { id: 'events', label: 'Events & Challenges', icon: '🏆', description: 'Join weekend surges, community goals, and optional tournaments.' },
  { id: 'responsible_play', label: 'Healthy Play', icon: '🛡️', description: 'Explore fairness tools, accessibility settings, and voluntary play limits.' },
];

export const ACHIEVEMENTS_CATALOG = [
  // Non-wagering Getting Started & Onboarding
  {
    id: 'ach_welcome_tour',
    category: 'onboarding',
    title: 'Temple Explorer',
    description: 'Complete the interactive welcome guide or explore 3 onboarding topics.',
    icon: '🧭',
    metric: 'onboarding_completed',
    target: 1,
    nonWagering: true,
    reward: { gc: 500, xp: 120, shards: 25, cosmeticId: null },
  },
  {
    id: 'ach_profile_styled',
    category: 'onboarding',
    title: 'Royal Identity',
    description: 'Customize your player profile alias, avatar, or equipped cabinet theme.',
    icon: '🎭',
    metric: 'profile_customized',
    target: 1,
    nonWagering: true,
    reward: { gc: 400, xp: 100, shards: 20, cosmeticId: 'frame_sandstone_crest' },
  },
  {
    id: 'ach_daily_visitor_3',
    category: 'onboarding',
    title: 'Returning Sun',
    description: 'Visit the destination on 3 separate calendar days (breaks never reset this counter).',
    icon: '🌅',
    metric: 'active_days',
    target: 3,
    nonWagering: true,
    reward: { gc: 1000, xp: 200, shards: 40, cosmeticId: null },
  },
  {
    id: 'ach_daily_visitor_14',
    category: 'onboarding',
    title: 'Seasoned Patron',
    description: 'Visit on 14 lifetime calendar days at your own pace.',
    icon: '☀️',
    metric: 'active_days',
    target: 14,
    nonWagering: true,
    reward: { gc: 2500, xp: 450, shards: 80, cosmeticId: 'theme_emerald_oasis' },
  },

  // Responsible Play & Transparency (Non-wagering!)
  {
    id: 'ach_fairness_verifier',
    category: 'responsible_play',
    title: 'Provably Fair Auditor',
    description: 'Inspect or verify a spin commitment via the Provably Fair tools.',
    icon: '🔍',
    metric: 'fairness_checks',
    target: 1,
    nonWagering: true,
    reward: { gc: 400, xp: 120, shards: 25, cosmeticId: null },
  },
  {
    id: 'ach_rg_steward',
    category: 'responsible_play',
    title: 'Balanced Sovereign',
    description: 'Configure your voluntary Responsible Play settings or session reminder.',
    icon: '🛡️',
    metric: 'rg_configured',
    target: 1,
    nonWagering: true,
    reward: { gc: 600, xp: 150, shards: 30, cosmeticId: 'frame_balanced_ankh' },
  },
  {
    id: 'ach_feedback_voice',
    category: 'responsible_play',
    title: 'Voice of the Temple',
    description: 'Share optional satisfaction feedback to help improve the experience.',
    icon: '💬',
    metric: 'feedback_submitted',
    target: 1,
    nonWagering: true,
    reward: { gc: 500, xp: 120, shards: 20, cosmeticId: null },
  },

  // Gameplay & Slot Mastery
  {
    id: 'ach_first_spin',
    category: 'gameplay',
    title: 'First Roll of the Reels',
    description: 'Complete your very first server-verified spin.',
    icon: '🎰',
    metric: 'lifetime_spins',
    target: 1,
    nonWagering: false,
    reward: { gc: 300, xp: 80, shards: 15, cosmeticId: null },
  },
  {
    id: 'ach_spins_50',
    category: 'gameplay',
    title: 'Rhythm of the Sands',
    description: 'Complete 50 lifetime spins in any currency mode.',
    icon: '⚡',
    metric: 'lifetime_spins',
    target: 50,
    nonWagering: false,
    reward: { gc: 1200, xp: 240, shards: 40, cosmeticId: null },
  },
  {
    id: 'ach_spins_250',
    category: 'gameplay',
    title: 'Dynasty Roller',
    description: 'Complete 250 lifetime spins across any sessions.',
    icon: '👑',
    metric: 'lifetime_spins',
    target: 250,
    nonWagering: false,
    reward: { gc: 3000, xp: 600, shards: 90, cosmeticId: 'theme_sapphire_duat' },
  },
  {
    id: 'ach_bonus_explorer',
    category: 'gameplay',
    title: 'Chamber Seeker',
    description: 'Complete 3 bonus rounds across any sessions.',
    icon: '🏛️',
    metric: 'lifetime_bonuses',
    target: 3,
    nonWagering: false,
    reward: { gc: 1500, xp: 320, shards: 50, cosmeticId: null },
  },
  {
    id: 'ach_net_win_10',
    category: 'gameplay',
    title: 'Golden Fortune',
    description: 'Land 10 net-positive winning spins (payout > wager).',
    icon: '🪙',
    metric: 'lifetime_net_wins',
    target: 10,
    nonWagering: false,
    reward: { gc: 1000, xp: 220, shards: 35, cosmeticId: null },
  },

  // Collections
  {
    id: 'ach_first_relic',
    category: 'collections',
    title: 'Curator’s Discovery',
    description: 'Collect your first Sacred Relic in the server-synced Relic Album.',
    icon: '🏺',
    metric: 'relics_collected',
    target: 1,
    nonWagering: false,
    reward: { gc: 500, xp: 120, shards: 25, cosmeticId: null },
  },
  {
    id: 'ach_relic_set_1',
    category: 'collections',
    title: 'Set Archivist',
    description: 'Complete any full 4-relic Collection Set.',
    icon: '💎',
    metric: 'collection_sets_completed',
    target: 1,
    nonWagering: false,
    reward: { gc: 2000, xp: 400, shards: 60, cosmeticId: 'frame_scarab_gilded' },
  },
  {
    id: 'ach_relic_album_master',
    category: 'collections',
    title: 'Grand Relic Curator',
    description: 'Complete all 12 Sacred Relics in the Collection Album.',
    icon: '🌟',
    metric: 'relics_collected',
    target: 12,
    nonWagering: false,
    reward: { gc: 5000, xp: 900, shards: 150, cosmeticId: 'theme_solar_eclipse' },
  },

  // Social & Community (Non-wagering!)
  {
    id: 'ach_first_friend',
    category: 'social',
    title: 'Fellow Traveler',
    description: 'Connect with your first friend in the Social Hub.',
    icon: '🤝',
    metric: 'friends_count',
    target: 1,
    nonWagering: true,
    reward: { gc: 600, xp: 150, shards: 30, cosmeticId: null },
  },
  {
    id: 'ach_cosmetic_gifter',
    category: 'social',
    title: 'Generous Patron',
    description: 'Send a non-monetary cosmetic gift to a friend.',
    icon: '🎁',
    metric: 'gifts_sent',
    target: 1,
    nonWagering: true,
    reward: { gc: 800, xp: 200, shards: 35, cosmeticId: 'frame_lotus_patron' },
  },
  {
    id: 'ach_community_cheer',
    category: 'social',
    title: 'Temple Herald',
    description: 'Post a moderated cheer or emote in the Community Lounge.',
    icon: '📣',
    metric: 'community_cheers',
    target: 1,
    nonWagering: true,
    reward: { gc: 350, xp: 100, shards: 20, cosmeticId: null },
  },

  // Events
  {
    id: 'ach_event_participant',
    category: 'events',
    title: 'Festival Guest',
    description: 'Join any live Weekend, Seasonal, Community, or Collection event.',
    icon: '🎉',
    metric: 'events_joined',
    target: 1,
    nonWagering: true,
    reward: { gc: 750, xp: 180, shards: 30, cosmeticId: null },
  },
  {
    id: 'ach_community_contributor',
    category: 'events',
    title: 'Pillar of the Community',
    description: 'Contribute to a shared Community Challenge goal.',
    icon: '🏛️',
    metric: 'community_contributions',
    target: 1,
    nonWagering: true,
    reward: { gc: 1000, xp: 250, shards: 45, cosmeticId: null },
  },
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS_CATALOG.map((a) => [a.id, a]));

// ----------------------------------------------------------------------------
// 2. COSMETICS CATALOG (Cabinet Themes, Profile Frames, Giftable Emblems)
//    100% GC-only or Free Progression Unlocks — Never sells or mints SC.
// ----------------------------------------------------------------------------
export const COSMETICS_CATALOG = [
  // Cabinet Themes (live CSS visual theme tokens)
  {
    id: 'theme_royal_gold',
    slot: 'theme',
    name: 'Royal Pharaoh Gold',
    description: 'Signature gilded obsidian and warm solar amber cabinet finish.',
    rarity: 'starter',
    costGc: 0,
    giftable: false,
    freeUnlock: true,
    palette: { accent: '#ffd24a', secondary: '#00f0ff', surface: '#120b24', border: 'rgba(255, 210, 74, 0.42)' },
  },
  {
    id: 'theme_emerald_oasis',
    slot: 'theme',
    name: 'Emerald Nile Oasis',
    description: 'Lush Nile jade cabinet trim with serene turquoise shimmer.',
    rarity: 'rare',
    costGc: 4500,
    giftable: true,
    freeUnlock: false,
    palette: { accent: '#10b981', secondary: '#34d399', surface: '#071c19', border: 'rgba(16, 185, 129, 0.48)' },
  },
  {
    id: 'theme_sapphire_duat',
    slot: 'theme',
    name: 'Sapphire Duat Midnight',
    description: 'Deep starlit sapphire trim inspired by Anubis’s cosmic temple.',
    rarity: 'rare',
    costGc: 6500,
    giftable: true,
    freeUnlock: false,
    palette: { accent: '#38bdf8', secondary: '#818cf8', surface: '#081229', border: 'rgba(56, 189, 248, 0.50)' },
  },
  {
    id: 'theme_amethyst_velvet',
    slot: 'theme',
    name: 'Amethyst Velvet Lounge',
    description: 'Plush royal violet velvet cabinet framing with rose-gold highlights.',
    rarity: 'epic',
    costGc: 9000,
    giftable: true,
    freeUnlock: false,
    palette: { accent: '#c084fc', secondary: '#f472b6', surface: '#180a29', border: 'rgba(192, 132, 252, 0.52)' },
  },
  {
    id: 'theme_solar_eclipse',
    slot: 'theme',
    name: 'Solar Eclipse Sovereign',
    description: 'Crimson corona and burnished gold prestige theme.',
    rarity: 'legendary',
    costGc: 14000,
    giftable: true,
    freeUnlock: false,
    palette: { accent: '#fb7185', secondary: '#fbbf24', surface: '#1f0814', border: 'rgba(251, 113, 133, 0.54)' },
  },

  // Profile Frames
  {
    id: 'frame_classic',
    slot: 'frame',
    name: 'Classic Sandstone',
    description: 'Clean default temple border.',
    rarity: 'starter',
    costGc: 0,
    giftable: false,
    freeUnlock: true,
    accent: '#94a3b8',
  },
  {
    id: 'frame_sandstone_crest',
    slot: 'frame',
    name: 'Initiate’s Crest',
    description: 'Earned free by customizing your player profile.',
    rarity: 'common',
    costGc: 1500,
    giftable: true,
    freeUnlock: false,
    accent: '#f59e0b',
  },
  {
    id: 'frame_balanced_ankh',
    slot: 'frame',
    name: 'Balanced Ankh Seal',
    description: 'Earned free by configuring Responsible Play tools.',
    rarity: 'rare',
    costGc: 2000,
    giftable: true,
    freeUnlock: false,
    accent: '#10b981',
  },
  {
    id: 'frame_scarab_gilded',
    slot: 'frame',
    name: 'Gilded Scarab Frame',
    description: 'Ornate gold scarab emblem for Relic Album collectors.',
    rarity: 'epic',
    costGc: 5000,
    giftable: true,
    freeUnlock: false,
    accent: '#fbbf24',
  },
  {
    id: 'frame_lotus_patron',
    slot: 'frame',
    name: 'Solar Lotus Patron',
    description: 'Warm lotus halo celebrating generous community gifting.',
    rarity: 'epic',
    costGc: 3500,
    giftable: true,
    freeUnlock: false,
    accent: '#f472b6',
  },

  // Giftable Social Emblems (affordable GC cosmetic gifts between friends)
  {
    id: 'gift_golden_scarab_charm',
    slot: 'emblem',
    name: 'Golden Scarab Charm',
    description: 'A ceremonial charm you can gift to celebrate a friend’s milestone.',
    rarity: 'common',
    costGc: 500,
    giftable: true,
    freeUnlock: false,
    accent: '#fbbf24',
  },
  {
    id: 'gift_solar_bouquet',
    slot: 'emblem',
    name: 'Solar Lotus Bouquet',
    description: 'Radiant temple blossoms gifted between friends.',
    rarity: 'rare',
    costGc: 1000,
    giftable: true,
    freeUnlock: false,
    accent: '#fb7185',
  },
  {
    id: 'gift_celestial_lantern',
    slot: 'emblem',
    name: 'Celestial Duat Lantern',
    description: 'Shimmering sapphire keepsake for long-time friends.',
    rarity: 'epic',
    costGc: 2000,
    giftable: true,
    freeUnlock: false,
    accent: '#38bdf8',
  },
];

export const COSMETIC_BY_ID = Object.fromEntries(COSMETICS_CATALOG.map((c) => [c.id, c]));

export const AVATAR_OPTIONS = ['👑', '🏺', '🪲', '☀️', '🪷', '⚡', '💎', '🦅', '🦁', '🌟', '☥', '🎰'];

// ----------------------------------------------------------------------------
// 3. MODULAR EVENTS DEFAULT SEED CATALOG
// ----------------------------------------------------------------------------
export const DEFAULT_EVENTS_SEED = [
  {
    id: 'evt_weekend_solar_surge',
    type: 'weekend',
    title: 'Weekend Solar Surge',
    subtitle: 'Bonus Progression XP & Collection Shards all weekend',
    description: 'Enjoy casual or extended play with transparent milestone rewards at 5, 15, and 35 spins — no minimum bet required.',
    themeId: 'theme_royal_gold',
    status: 'active',
    communityGoal: 0,
    config: {
      xpBoostPct: 20,
      milestones: [
        { id: 'm1', label: 'Warm-Up (5 pts)', target: 50, rewardGc: 500, rewardXp: 80, rewardShards: 20 },
        { id: 'm2', label: 'Solar Momentum (150 pts)', target: 150, rewardGc: 1200, rewardXp: 160, rewardShards: 40 },
        { id: 'm3', label: 'Weekend Crown (400 pts)', target: 400, rewardGc: 2500, rewardXp: 300, rewardShards: 75 },
      ],
    },
    reward: { gc: 1000, xp: 150, shards: 35 },
  },
  {
    id: 'evt_community_obelisk',
    type: 'community',
    title: 'Community Obelisk Restoration',
    subtitle: 'Everyone contributes together toward a shared Temple reward',
    description: 'Every player spin, daily check-in, or community cheer adds +10 Obelisk Energy. When the community hits the goal, every participant claims the shared chest!',
    themeId: 'theme_emerald_oasis',
    status: 'active',
    communityGoal: 500,
    config: {
      contributionPerSpin: 10,
      contributionPerCheckin: 25,
      minContributionToClaim: 10,
    },
    reward: { gc: 2000, xp: 300, shards: 60, cosmeticId: 'frame_scarab_gilded' },
  },
  {
    id: 'evt_seasonal_dynasty_festival',
    type: 'seasonal',
    title: 'Season I: Rolling with the Dough Festival',
    subtitle: 'Multi-week seasonal showcase with free & cosmetic milestones',
    description: 'Earn Festival Points via spins, achievements, and Relic discoveries across the entire season at your own pace.',
    themeId: 'theme_amethyst_velvet',
    status: 'active',
    communityGoal: 0,
    config: {
      seasonKey: 'S1_ROLLING_DYNASTY',
      milestones: [
        { id: 's1', label: 'Festival Arrival', target: 100, rewardGc: 800, rewardXp: 120, rewardShards: 25 },
        { id: 's2', label: 'Golden Caravan', target: 500, rewardGc: 2000, rewardXp: 300, rewardShards: 60 },
        { id: 's3', label: 'Grand Sovereign', target: 1500, rewardGc: 4500, rewardXp: 650, rewardShards: 120 },
      ],
    },
    reward: { gc: 3000, xp: 400, shards: 100 },
  },
  {
    id: 'evt_relic_hunter_collection',
    type: 'collection',
    title: 'Relic Hunter Sprint',
    subtitle: 'Extra Sacred Shards & bonus GC for Album discoveries',
    description: 'Discover or forge relics in your permanent Collection Album to unlock curator milestones.',
    themeId: 'theme_sapphire_duat',
    status: 'active',
    communityGoal: 0,
    config: {
      shardBonusPct: 25,
      milestones: [
        { id: 'c1', label: 'First Discovery', target: 25, rewardGc: 600, rewardXp: 100, rewardShards: 30 },
        { id: 'c2', label: 'Curator’s Vault', target: 120, rewardGc: 1800, rewardXp: 250, rewardShards: 65 },
      ],
    },
    reward: { gc: 1500, xp: 200, shards: 50 },
  },
  {
    id: 'evt_weekly_solar_tournament',
    type: 'tournament',
    title: 'Weekly Solar Cup (Opt-In)',
    subtitle: 'Fair-play, opt-in weekly leaderboard — 100% optional',
    description: 'Opt in to compete on the Weekly Solar Cup leaderboard. Points reward activity and win multipliers rather than raw spend, and you can hide from leaderboards anytime in Privacy Controls.',
    themeId: 'theme_solar_eclipse',
    status: 'active',
    communityGoal: 0,
    config: {
      optInRequired: true,
      maxDisplayedRank: 50,
      milestones: [
        { id: 't1', label: 'Cup Qualifier', target: 100, rewardGc: 750, rewardXp: 120, rewardShards: 25 },
        { id: 't2', label: 'Top Contender', target: 600, rewardGc: 2200, rewardXp: 320, rewardShards: 70 },
      ],
    },
    reward: { gc: 2000, xp: 250, shards: 75 },
  },
];

// ----------------------------------------------------------------------------
// 4. DEFAULT PROMOTIONAL CAMPAIGNS (Transparent Rules, Server-Validated)
// ----------------------------------------------------------------------------
export const DEFAULT_PROMO_CAMPAIGNS = [
  {
    code: 'WELCOME2026',
    title: 'Welcome Temple Gift',
    description: 'One-time complimentary Gold Coins & XP welcome code for any registered player.',
    gcAmount: 1500,
    scCents: 0,
    xpAmount: 100,
    cosmeticId: null,
    maxRedemptions: 100000,
    minLevel: 1,
    active: 1,
  },
  {
    code: 'ROLLINGDOUGH',
    title: 'Rolling with the Dough Launch Pack',
    description: 'Celebratory Gold Coins + Emerald Nile Oasis preview bonus. Transparent 1× per account.',
    gcAmount: 2500,
    scCents: 0,
    xpAmount: 150,
    cosmeticId: 'frame_sandstone_crest',
    maxRedemptions: 100000,
    minLevel: 1,
    active: 1,
  },
];

// ----------------------------------------------------------------------------
// 5. MODERATED COMMUNITY EMOTES & ETHICAL GUARDRAILS
// ----------------------------------------------------------------------------
export const SAFE_COMMUNITY_CHEERS = [
  { id: 'cheer_gl', icon: '🍀', label: 'Good luck everyone!' },
  { id: 'cheer_gg', icon: '👏', label: 'Awesome bonus round!' },
  { id: 'cheer_obelisk', icon: '🏛️', label: 'Let’s restore the Community Obelisk!' },
  { id: 'cheer_relic', icon: '🏺', label: 'Just unlocked a new Sacred Relic!' },
  { id: 'cheer_break', icon: '☕', label: 'Taking a breather — see you next time!' },
  { id: 'cheer_welcome', icon: '👋', label: 'Welcome to the Temple!' },
];

/**
 * Patterns strictly blocked in moderated community messages (profanity, scams,
 * external payment solicitation, or PII sharing).
 */
export const MODERATION_BLOCKED_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|cunt|slur|kill yourself|kys)\b/i,
  /\b(send me money|cashapp me|venmo me|free hack|cheat code|rigged rng|guaranteed win)\b/i,
  /\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b/, // SSN-like pattern
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, // Email PII in public chat
];

/**
 * Ethical Lifecycle Communication Guardrails:
 * Rejects deceptive urgency, guilt, loss-recovery, or compulsive-play copy.
 */
export const ETHICAL_FORBIDDEN_COPY_PATTERNS = [
  /\b(last chance|act now or lose|expires in \d+ min|hurry before)\b/i,
  /\b(you missed out|don'?t break your streak|don'?t lose your streak|we miss your money|ashamed)\b/i,
  /\b(win it back|chase your loss|recover your losses|due for a win|hot machine|guaranteed jackpot)\b/i,
  /\b(keep spinning|don'?t stop now|bet bigger to win)\b/i,
];

export function isEthicalCopy(text) {
  const str = String(text || '');
  return !ETHICAL_FORBIDDEN_COPY_PATTERNS.some((re) => re.test(str));
}

// ----------------------------------------------------------------------------
// 6. PLAYER LIFECYCLE STAGES & DEFAULT NOTIFICATION PREFERENCES
// ----------------------------------------------------------------------------
export const LIFECYCLE_STAGES = {
  new: {
    id: 'new',
    label: 'New Explorer',
    badge: '🌱',
    summary: 'Welcome! Take the optional tour, test free Gold Coins, and customize your settings at your own pace.',
    recommendedActions: [
      { id: 'onboarding', label: 'Explore Quick Tour', tab: 'onboarding' },
      { id: 'daily', label: 'Claim Free Daily Gift', tab: 'rewards' },
      { id: 'rg', label: 'Review Play Tools', tab: 'responsible_play' },
    ],
  },
  exploring: {
    id: 'exploring',
    label: 'Exploring Player',
    badge: '🧭',
    summary: 'Discover bonus rounds, start your permanent Relic Album, and check out active weekend events.',
    recommendedActions: [
      { id: 'achievements', label: 'View Achievements', tab: 'achievements' },
      { id: 'collections', label: 'Open Relic Album', tab: 'collections' },
      { id: 'events', label: 'Browse Live Events', tab: 'events' },
    ],
  },
  established: {
    id: 'established',
    label: 'Established Patron',
    badge: '👑',
    summary: 'Build your Dynasty tier, unlock custom cabinet themes, and contribute to shared community challenges.',
    recommendedActions: [
      { id: 'events', label: 'Community Obelisk Goal', tab: 'events' },
      { id: 'social', label: 'Friends & Cosmetic Gifts', tab: 'social' },
      { id: 'pass', label: 'Seasonal Royal Pass', tab: 'missions' },
    ],
  },
  long_term: {
    id: 'long_term',
    label: 'Dynasty Veteran',
    badge: '☀️',
    summary: 'Thank you for being a long-term member of the community. Enjoy Prestige cosmetics, seasonal passes, and sharing feedback.',
    recommendedActions: [
      { id: 'prestige', label: 'Dynasty Cosmetics & Prestige', tab: 'profile' },
      { id: 'feedback', label: 'Share Product Feedback', tab: 'feedback' },
      { id: 'events', label: 'Seasonal Showcase', tab: 'events' },
    ],
  },
  returning: {
    id: 'returning',
    label: 'Welcome Back',
    badge: '🌅',
    summary: 'Glad to see you again! All of your earned levels, relics, and achievements stayed safely right where you left them.',
    recommendedActions: [
      { id: 'welcome_back', label: 'Claim Welcome Back Gift', tab: 'rewards' },
      { id: 'events', label: 'See What’s New', tab: 'events' },
      { id: 'profile', label: 'View Saved Progress', tab: 'profile' },
    ],
  },
};

export const DEFAULT_NOTIFICATION_PREFS = {
  allPaused: false,
  dailyReminders: false, // Opt-in by default!
  eventAlerts: true,
  socialAlerts: true,
  achievementAlerts: true,
  milestoneRecaps: true,
  quietHoursStart: 22, // 10 PM local
  quietHoursEnd: 8,    // 8 AM local
};

// ----------------------------------------------------------------------------
// 7. MOBILE-FIRST INTERACTIVE ONBOARDING MODULES
// ----------------------------------------------------------------------------
export const ONBOARDING_MODULES = [
  {
    id: 'welcome',
    step: 1,
    icon: '🏛️',
    title: 'Welcome to Rolling with the Dough',
    subtitle: 'Pharaoh’s Chakra Dynasty • Fair, Transparent Entertainment',
    body: 'Play on mobile, tablet, or desktop with synchronized server progress. Every outcome is driven by a single provably-fair server RNG — never altered per player.',
    actionLabel: 'Continue',
  },
  {
    id: 'currencies',
    step: 2,
    icon: '🪙',
    title: 'Two Clear Currencies (No Confusion)',
    subtitle: 'Gold Coins (GC) vs. Promotional Sweeps Coins (SC)',
    body: 'Gold Coins (GC) are for free-to-play entertainment, cosmetics, and progression. Sweeps Coins (SC) are never sold — they are promotional entries awarded free via Daily AMOE, mail-in entry, or complimentary bonuses where eligible. No purchase is ever necessary to play or progress.',
    actionLabel: 'Got the Currencies',
  },
  {
    id: 'gameplay',
    step: 3,
    icon: '🎰',
    title: 'Honest Reels & 8 Interactive Bonuses',
    subtitle: 'Transparent Outcomes & Net-Win Clarity',
    body: 'Spin the 5×3 reels across 15 paylines. Partial returns below your wager are labeled clearly as partial returns — never disguised as wins. Charge Anubis & Bastet to enter interactive Bonus Vaults and Free Spins.',
    actionLabel: 'Understand Gameplay',
  },
  {
    id: 'progression',
    step: 4,
    icon: '🏆',
    title: 'Progress Your Way (Even Without Wagering)',
    subtitle: 'Levels, Achievements, Relics, Events & Friends',
    body: 'Earn XP and unlock Cabinet Themes through daily visits, completing achievements, collecting permanent Sacred Relics, joining Community Challenges, and gifting non-monetary cosmetics to friends. Taking breaks never wipes your earned progress.',
    actionLabel: 'Explore Features',
  },
  {
    id: 'controls_rg',
    step: 5,
    icon: '🛡️',
    title: 'Your Controls & Responsible Play',
    subtitle: 'Audio, Reduced Motion, Privacy & Voluntary Limits',
    body: 'Customize sound sliders, captions, colorblind-safe mode, reduced motion, privacy visibility, notification quiet hours, and voluntary deposit/session limits anytime from the top bar. This guide is always available later in the menu.',
    actionLabel: 'Finish Tour & Claim +500 GC',
  },
];

// ----------------------------------------------------------------------------
// 8. SUSTAINABLE MONETIZATION & REGULATORY COMPLIANCE MATRIX
// ----------------------------------------------------------------------------
export const MONETIZATION_PILLARS = [
  {
    id: 'vc_packages',
    name: 'Virtual Gold Coin (GC) Packages',
    pricingModel: 'Transparent fixed tiers ($1.99 – $99.99 USD)',
    scPolicy: 'SC is never purchased; complimentary promotional SC bonus is clearly separated and disabled in restricted states.',
    nonPayingParity: 'Daily free GC, Safety-Net Boost, Achievement GC, and Event GC ensure continuous free play.',
    legalReviewFlag: 'HIGH — Verify US sweepstakes AMOE parity, state exclusion list (18 states), and clear marketing copy separating GC purchase from free promotional SC.',
  },
  {
    id: 'cosmetic_themes',
    name: 'Cosmetic Cabinet Themes, Frames & Auras',
    pricingModel: 'GC-only unlocks (1,500 – 14,000 GC) + free Achievement/Album unlock tracks',
    scPolicy: 'Strictly zero SC minted or awarded. Zero gameplay or RTP advantage.',
    nonPayingParity: 'Every major rarity tier includes free paths via Achievements, Collections, and Community Events.',
    legalReviewFlag: 'LOW — Purely cosmetic virtual goods; verify platform store rules (Apple IAP / Google Play Billing) if ever sold directly for fiat on native mobile.',
  },
  {
    id: 'seasonal_pass',
    name: 'Seasonal Royal Pass',
    pricingModel: 'Free track for all players + optional Premium track unlocked via GC (15,000 GC)',
    scPolicy: 'Premium track awards cosmetic auras, GC, Shards, and Ankh Shields — never sells SC or odds boosts.',
    nonPayingParity: '100% achievable by non-paying players through daily, weekly, and non-wagering participation XP.',
    legalReviewFlag: 'MEDIUM — Confirm non-monetary GC sink does not constitute consideration for sweepstakes entry; keep SC off the paid/upgraded track.',
  },
  {
    id: 'vip_club',
    name: 'Dynasty VIP Progression (Earned, Never Pay-to-Win)',
    pricingModel: '7 earned Dynasty Tiers via play & participation XP (zero paid tier skipping)',
    scPolicy: 'Improves daily GC multipliers, forge shard discounts, and cosmetic prestige — never alters RNG or RTP.',
    nonPayingParity: 'Available to 100% of players regardless of spend.',
    legalReviewFlag: 'LOW — Earned loyalty program; ensure no preferential odds or undisclosed wagering requirements.',
  },
  {
    id: 'optional_subscriptions',
    name: 'Optional Supporter Club (Evaluated — Disabled Until Legal Sign-Off)',
    pricingModel: 'Proposed $4.99/mo cosmetic-only club (custom cabinet themes + profile badge + ad-free lounge)',
    scPolicy: 'Must NEVER include SC or sweepstakes entries to avoid pay-to-enter classification.',
    nonPayingParity: 'Cosmetic convenience only; zero gameplay locks.',
    legalReviewFlag: 'HIGH — Requires FTC Negative Option Rule / Apple & Google auto-renewal disclosures, 1-click cancellation, and sweepstakes counsel review before activation.',
  },
  {
    id: 'promo_partnerships',
    name: 'Promotional Codes & Brand Partnerships',
    pricingModel: 'Server-validated promo codes with transparent eligibility, expiry, and 1× per-user cap',
    scPolicy: 'Promo grants default to GC/XP/Cosmetics; any promotional SC requires AMOE-equivalent official rules.',
    nonPayingParity: 'Open equally to paying and non-paying players.',
    legalReviewFlag: 'MEDIUM — Co-branded promotions require FTC endorsement disclosures and sweepstakes sponsor filing review where prizes exceed state bonding thresholds (e.g., FL/NY $5,000).',
  },
];
