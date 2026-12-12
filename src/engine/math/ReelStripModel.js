// ============================================================================
// CALIBRATED CASINO REEL STRIP TOPOLOGIES (`src/engine/math/ReelStripModel.js`)
// ============================================================================
// Phase 1 — Math Core:
// Calibrated 72-stop physical strips engineered for:
// - Calibrated Combined Target RTP: 88.0% (12.0% house hold; ~53% base + ~2.5% cascades + ~32.5% all 8 bonuses)
// - Research-optimal Medium-Low Volatility (Lucas & Singh UNLV / Harrigan & Dixon): ~31.0% hit frequency
// - Maximizes median pulls per player (time-on-device) & long-run operator revenue
// - Scatter Bonus Trigger Frequency: ~1 in 180 spins (authentic casino cadence)
// - Realistic physical near-misses on Scatters and 5-of-a-kind
// ============================================================================

export const REEL_STRIPS = [
  // REEL 1 (72 stops)
  [
    'neon_k', 'scarab', 'neon_10', 'scarab', 'neon_10', 'neon_a', 'necklace', 'neon_a',
    'neon_j', 'neon_10', 'neon_j', 'eye', 'neon_q', 'neon_a', 'eye', 'neon_k',
    'neon_10', 'anubis_scepter', 'scarab', 'bastet_lotus', 'eye', 'ankh', 'scarab', 'ankh',
    'neon_10', 'neon_q', 'neon_j', 'necklace', 'neon_10', 'neon_k', 'neon_a', 'neon_q',
    'neon_a', 'bonus_crest', 'neon_10', 'neon_q', 'neon_k', 'necklace', 'neon_q', 'neon_j',
    'wild', 'neon_q', 'scarab', 'neon_10', 'neon_k', 'necklace', 'neon_j', 'neon_10',
    'neon_j', 'neon_10', 'neon_k', 'neon_j', 'neon_a', 'eye', 'neon_j', 'necklace',
    'neon_j', 'ankh', 'neon_q', 'neon_k', 'neon_10', 'neon_j', 'neon_q', 'neon_10',
    'neon_k', 'neon_j', 'bonus_crest', 'neon_q', 'ankh', 'necklace', 'neon_q', 'neon_a',
  ],

  // REEL 2 (72 stops)
  [
    'neon_q', 'neon_j', 'necklace', 'neon_j', 'necklace', 'bonus_crest', 'neon_a', 'neon_k',
    'wild', 'neon_q', 'neon_j', 'necklace', 'ankh', 'necklace', 'neon_10', 'neon_q',
    'neon_a', 'neon_10', 'neon_j', 'neon_10', 'neon_a', 'neon_k', 'wild', 'neon_10',
    'eye', 'neon_j', 'scarab', 'eye', 'neon_10', 'scarab', 'neon_q', 'neon_a',
    'neon_q', 'bastet_lotus', 'neon_j', 'eye', 'neon_q', 'neon_k', 'scarab', 'neon_k',
    'neon_10', 'scarab', 'neon_k', 'neon_j', 'wild', 'neon_q', 'neon_10', 'wild',
    'neon_a', 'neon_q', 'neon_10', 'ankh', 'neon_q', 'neon_k', 'ankh', 'scarab',
    'neon_j', 'necklace', 'neon_a', 'neon_j', 'ankh', 'anubis_scepter', 'neon_10', 'neon_k',
    'neon_10', 'neon_a', 'neon_10', 'neon_k', 'necklace', 'eye', 'bonus_crest', 'neon_j',
  ],

  // REEL 3 (72 stops)
  [
    'neon_j', 'neon_a', 'neon_j', 'neon_a', 'neon_10', 'scarab', 'neon_q', 'neon_j',
    'neon_q', 'bonus_crest', 'necklace', 'neon_a', 'neon_k', 'scarab', 'neon_a', 'neon_k',
    'neon_q', 'neon_j', 'neon_k', 'ankh', 'necklace', 'wild', 'neon_10', 'neon_q',
    'ankh', 'neon_j', 'neon_q', 'neon_k', 'wild', 'neon_10', 'neon_k', 'ankh',
    'scarab', 'eye', 'neon_j', 'neon_a', 'eye', 'neon_q', 'neon_j', 'neon_10',
    'neon_q', 'neon_10', 'ankh', 'neon_10', 'bastet_lotus', 'necklace', 'neon_a', 'eye',
    'neon_10', 'neon_k', 'scarab', 'neon_q', 'scarab', 'bonus_crest', 'neon_a', 'necklace',
    'neon_j', 'neon_10', 'neon_j', 'neon_10', 'neon_k', 'wild', 'necklace', 'neon_10',
    'anubis_scepter', 'wild', 'neon_q', 'neon_k', 'neon_10', 'neon_j', 'eye', 'necklace',
  ],

  // REEL 4 (72 stops)
  [
    'neon_q', 'necklace', 'neon_q', 'neon_j', 'neon_10', 'neon_k', 'neon_10', 'neon_q',
    'neon_k', 'bonus_crest', 'wild', 'neon_k', 'scarab', 'neon_10', 'neon_j', 'neon_q',
    'neon_k', 'neon_a', 'neon_q', 'necklace', 'bonus_crest', 'ankh', 'bastet_lotus', 'eye',
    'neon_j', 'neon_q', 'neon_j', 'neon_10', 'neon_a', 'eye', 'neon_j', 'neon_10',
    'wild', 'ankh', 'neon_a', 'neon_10', 'ankh', 'neon_10', 'wild', 'neon_q',
    'neon_k', 'neon_j', 'ankh', 'necklace', 'neon_10', 'neon_j', 'eye', 'neon_a',
    'necklace', 'scarab', 'neon_j', 'neon_k', 'necklace', 'neon_10', 'scarab', 'neon_k',
    'neon_10', 'scarab', 'neon_a', 'neon_q', 'wild', 'neon_a', 'eye', 'neon_a',
    'neon_q', 'neon_j', 'scarab', 'neon_k', 'neon_10', 'anubis_scepter', 'neon_j', 'necklace',
  ],

  // REEL 5 (72 stops)
  [
    'neon_a', 'neon_k', 'necklace', 'neon_10', 'neon_q', 'neon_10', 'neon_q', 'neon_10',
    'necklace', 'neon_q', 'neon_j', 'scarab', 'ankh', 'neon_k', 'neon_q', 'neon_10',
    'bonus_crest', 'eye', 'neon_q', 'scarab', 'neon_j', 'neon_a', 'necklace', 'neon_q',
    'eye', 'necklace', 'neon_q', 'neon_j', 'neon_10', 'neon_j', 'necklace', 'neon_q',
    'neon_k', 'neon_10', 'bonus_crest', 'neon_a', 'ankh', 'neon_10', 'neon_j', 'scarab',
    'eye', 'neon_10', 'neon_j', 'neon_a', 'neon_j', 'neon_q', 'neon_j', 'necklace',
    'neon_10', 'anubis_scepter', 'ankh', 'neon_k', 'neon_10', 'scarab', 'neon_a', 'neon_j',
    'neon_a', 'neon_k', 'neon_10', 'neon_j', 'scarab', 'neon_q', 'neon_10', 'neon_k',
    'wild', 'bastet_lotus', 'neon_k', 'ankh', 'eye', 'neon_a', 'neon_j', 'neon_k',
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
