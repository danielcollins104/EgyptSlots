// ============================================================================
// CALIBRATED CASINO REEL STRIP TOPOLOGIES (`src/engine/math/ReelStripModel.js`)
// ============================================================================
// Phase 1 — Math Core (80.0% Realized All-In RTP Economy):
// Calibrated 108-stop physical strips engineered via 3-group asymmetric reel
// partitioning for maximum session engagement, enjoyment, and sustainable
// coin-store economy:
// - Adjacent 3-in-a-row payline evaluation (Reels 1-2-3, 2-3-4, or 3-4-5)
// - Every 3-of-a-kind pays >= 16x lineBet (strictly net-positive on 15 lines, 0% LDWs)
// - ~23.0% Hit Frequency (~1 in 4.3 spins) + ~1 in 34 combined bonus trigger rate
// - Stacked outer wild pairs so all 8 bonus games (incl. 3x Wild Wheel) unlock cleanly
// - Target All-In Realized RTP: ~80.0% (Base ~51.5% + Cascades ~7.1% + Streaks ~1.7% + 8 Bonuses ~19.7%)
// ============================================================================

export const REEL_STRIPS = [
  // REEL 1 (108 stops — includes stacked double-wild pair)
  [
    'necklace', 'necklace', 'neon_10', 'necklace', 'neon_j', 'neon_10', 'necklace', 'bastet_lotus',
    'neon_j', 'eye', 'neon_a', 'necklace', 'neon_k', 'ankh', 'neon_j', 'neon_10',
    'neon_a', 'scarab', 'ankh', 'neon_j', 'wild', 'wild', 'neon_j', 'neon_10',
    'necklace', 'ankh', 'neon_j', 'anubis_scepter', 'necklace', 'neon_j', 'neon_a', 'neon_10',
    'neon_a', 'necklace', 'bastet_lotus', 'necklace', 'neon_j', 'bastet_lotus', 'necklace', 'neon_a',
    'neon_10', 'necklace', 'bonus_crest', 'neon_a', 'neon_j', 'neon_10', 'necklace', 'neon_j',
    'neon_10', 'eye', 'neon_a', 'neon_10', 'necklace', 'neon_10', 'neon_a', 'neon_q',
    'neon_10', 'neon_a', 'neon_j', 'necklace', 'eye', 'neon_10', 'ankh', 'neon_j',
    'neon_10', 'neon_j', 'bonus_crest', 'neon_a', 'neon_k', 'neon_j', 'necklace', 'neon_10',
    'neon_j', 'necklace', 'eye', 'anubis_scepter', 'neon_10', 'neon_j', 'necklace', 'eye',
    'neon_j', 'neon_a', 'neon_j', 'neon_10', 'eye', 'ankh', 'necklace', 'neon_j',
    'neon_10', 'necklace', 'ankh', 'neon_10', 'neon_j', 'eye', 'anubis_scepter', 'neon_10',
    'bonus_crest', 'neon_q', 'neon_j', 'neon_10', 'ankh', 'neon_10', 'scarab', 'neon_j',
    'neon_10', 'necklace', 'neon_10', 'neon_j',
  ],

  // REEL 2 (108 stops)
  [
    'scarab', 'neon_k', 'necklace', 'neon_q', 'bonus_crest', 'neon_k', 'scarab', 'neon_a',
    'neon_k', 'neon_q', 'scarab', 'bastet_lotus', 'neon_q', 'neon_k', 'neon_a', 'scarab',
    'neon_k', 'neon_q', 'neon_a', 'eye', 'bastet_lotus', 'neon_k', 'ankh', 'eye',
    'neon_q', 'scarab', 'neon_k', 'ankh', 'neon_10', 'neon_q', 'scarab', 'anubis_scepter',
    'neon_k', 'neon_q', 'scarab', 'ankh', 'neon_k', 'neon_j', 'ankh', 'bonus_crest',
    'neon_q', 'neon_k', 'scarab', 'ankh', 'anubis_scepter', 'eye', 'scarab', 'neon_k',
    'eye', 'wild', 'neon_10', 'scarab', 'neon_q', 'neon_a', 'neon_k', 'neon_q',
    'neon_a', 'anubis_scepter', 'eye', 'neon_a', 'neon_q', 'neon_k', 'neon_a', 'neon_q',
    'scarab', 'neon_k', 'neon_q', 'ankh', 'scarab', 'neon_a', 'neon_k', 'neon_q',
    'eye', 'scarab', 'neon_k', 'bastet_lotus', 'neon_q', 'scarab', 'neon_k', 'neon_q',
    'scarab', 'neon_a', 'neon_k', 'neon_q', 'scarab', 'neon_k', 'neon_q', 'scarab',
    'neon_k', 'neon_q', 'neon_a', 'eye', 'neon_q', 'scarab', 'neon_k', 'neon_a',
    'neon_q', 'necklace', 'neon_k', 'bonus_crest', 'neon_j', 'scarab', 'neon_q', 'eye',
    'scarab', 'ankh', 'neon_k', 'neon_q',
  ],

  // REEL 3 (108 stops — center regulator strip)
  [
    'eye', 'neon_q', 'necklace', 'scarab', 'neon_q', 'neon_a', 'ankh', 'anubis_scepter',
    'necklace', 'neon_a', 'anubis_scepter', 'scarab', 'neon_k', 'neon_a', 'necklace', 'eye',
    'scarab', 'neon_k', 'neon_j', 'ankh', 'neon_q', 'scarab', 'neon_k', 'neon_10',
    'neon_j', 'necklace', 'ankh', 'scarab', 'neon_k', 'neon_a', 'neon_10', 'scarab',
    'neon_j', 'necklace', 'neon_10', 'eye', 'neon_k', 'neon_j', 'bastet_lotus', 'neon_k',
    'eye', 'neon_j', 'scarab', 'neon_q', 'neon_a', 'neon_j', 'ankh', 'neon_10',
    'scarab', 'necklace', 'neon_q', 'neon_10', 'ankh', 'neon_k', 'neon_q', 'eye',
    'ankh', 'neon_k', 'eye', 'neon_a', 'neon_k', 'eye', 'neon_10', 'neon_q',
    'neon_a', 'ankh', 'scarab', 'neon_10', 'neon_a', 'neon_j', 'bonus_crest', 'anubis_scepter',
    'neon_j', 'necklace', 'neon_k', 'ankh', 'bonus_crest', 'neon_j', 'neon_q', 'neon_10',
    'eye', 'scarab', 'neon_10', 'neon_j', 'neon_k', 'bastet_lotus', 'necklace', 'neon_10',
    'neon_q', 'necklace', 'neon_a', 'neon_10', 'bonus_crest', 'necklace', 'neon_q', 'neon_a',
    'scarab', 'eye', 'neon_j', 'neon_q', 'eye', 'neon_10', 'necklace', 'neon_k',
    'neon_j', 'neon_a', 'neon_q', 'ankh',
  ],

  // REEL 4 (108 stops)
  [
    'neon_q', 'neon_j', 'neon_10', 'necklace', 'ankh', 'neon_j', 'neon_10', 'necklace',
    'neon_j', 'neon_10', 'necklace', 'eye', 'neon_10', 'neon_a', 'necklace', 'neon_10',
    'neon_j', 'necklace', 'neon_a', 'neon_j', 'necklace', 'neon_10', 'neon_k', 'necklace',
    'neon_10', 'bastet_lotus', 'ankh', 'anubis_scepter', 'neon_10', 'neon_a', 'necklace', 'neon_j',
    'neon_10', 'eye', 'neon_j', 'ankh', 'neon_a', 'necklace', 'neon_j', 'bonus_crest',
    'necklace', 'neon_10', 'ankh', 'eye', 'neon_10', 'neon_j', 'necklace', 'neon_a',
    'neon_j', 'scarab', 'neon_10', 'wild', 'neon_k', 'neon_j', 'neon_10', 'necklace',
    'bastet_lotus', 'neon_10', 'ankh', 'bonus_crest', 'neon_10', 'necklace', 'ankh', 'neon_j',
    'bonus_crest', 'neon_10', 'neon_j', 'eye', 'necklace', 'neon_j', 'neon_a', 'necklace',
    'neon_j', 'neon_a', 'anubis_scepter', 'neon_10', 'necklace', 'neon_j', 'neon_10', 'necklace',
    'neon_a', 'neon_j', 'neon_10', 'neon_a', 'necklace', 'ankh', 'neon_a', 'neon_j',
    'ankh', 'neon_10', 'neon_j', 'neon_a', 'scarab', 'neon_j', 'eye', 'necklace',
    'neon_j', 'bastet_lotus', 'neon_10', 'neon_j', 'eye', 'neon_q', 'anubis_scepter', 'neon_10',
    'neon_j', 'necklace', 'neon_10', 'eye',
  ],

  // REEL 5 (108 stops — includes stacked double-wild pair)
  [
    'scarab', 'neon_k', 'eye', 'anubis_scepter', 'neon_q', 'bonus_crest', 'neon_k', 'scarab',
    'neon_q', 'ankh', 'scarab', 'neon_k', 'ankh', 'neon_q', 'scarab', 'neon_k',
    'ankh', 'neon_q', 'neon_k', 'scarab', 'eye', 'neon_j', 'neon_q', 'neon_k',
    'wild', 'wild', 'neon_a', 'neon_k', 'neon_j', 'scarab', 'neon_q', 'neon_k',
    'necklace', 'eye', 'neon_a', 'scarab', 'neon_k', 'neon_q', 'ankh', 'eye',
    'neon_q', 'neon_k', 'scarab', 'neon_q', 'bonus_crest', 'scarab', 'neon_q', 'neon_k',
    'scarab', 'neon_10', 'neon_q', 'neon_k', 'bastet_lotus', 'ankh', 'neon_k', 'neon_q',
    'scarab', 'neon_a', 'wild', 'scarab', 'neon_q', 'eye', 'neon_k', 'neon_q',
    'neon_a', 'scarab', 'neon_q', 'neon_10', 'neon_k', 'neon_q', 'neon_a', 'neon_k',
    'neon_q', 'scarab', 'neon_k', 'ankh', 'anubis_scepter', 'scarab', 'neon_k', 'neon_q',
    'neon_a', 'eye', 'neon_q', 'neon_k', 'neon_a', 'neon_q', 'eye', 'neon_a',
    'necklace', 'scarab', 'neon_q', 'neon_a', 'neon_k', 'scarab', 'neon_a', 'ankh',
    'neon_q', 'neon_k', 'scarab', 'neon_a', 'neon_k', 'scarab', 'bastet_lotus', 'bonus_crest',
    'neon_k', 'scarab', 'neon_q', 'bastet_lotus',
  ],
];

/**
 * Selects 5 pseudo-random or seeded reel stops and extracts the visible 5×3 grid
 * plus adjacent peek symbols for near-miss analysis.
 *
 * @param {Function} [randomFn=Math.random] - RNG function returning [0, 1)
 * @returns {{
 *   stops: number[],
 *   grid: string[][],
 *   peeksAbove: string[],
 *   peeksBelow: string[]
 * }}
 */
export function spinPhysicalReels(randomFn = Math.random) {
  const stops = [];
  const grid = [];
  const peeksAbove = [];
  const peeksBelow = [];

  for (let c = 0; c < 5; c++) {
    const strip = REEL_STRIPS[c];
    const len = strip.length;
    const stopIndex = Math.floor(randomFn() * len);
    stops.push(stopIndex);

    // Visible 3 rows on screen (row 0: top, row 1: middle, row 2: bottom)
    const colSymbols = [
      strip[stopIndex % len],
      strip[(stopIndex + 1) % len],
      strip[(stopIndex + 2) % len],
    ];
    grid.push(colSymbols);

    // 1 position above visible row 0 and 1 position below visible row 2
    peeksAbove.push(strip[(stopIndex - 1 + len) % len]);
    peeksBelow.push(strip[(stopIndex + 3) % len]);
  }

  return { stops, grid, peeksAbove, peeksBelow };
}

export function getReelHeights() {
  return REEL_STRIPS.map((s) => s.length);
}
