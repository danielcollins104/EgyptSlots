// ============================================================================
// SPIN LIFECYCLE HELPERS (`src/engine/spinLifecycle.js`)
// ============================================================================
// Pure presentation helpers for the synchronized spin lifecycle.
// These functions NEVER inspect, mutate, or substitute RNG / server outcomes.
// They only compute timing, honesty gates, and player-facing copy.
// ============================================================================

export const SPIN_LIFECYCLE_PHASES = Object.freeze({
  IDLE: 'idle',
  PENDING_SERVER: 'pending_server',
  SPINNING: 'spinning',
  SETTLING: 'settling',
  REVEAL: 'reveal',
});

/**
 * Left-to-right cruise durations used after a pending (pre-server) spin commits
 * the authoritative grid. Presentation only — stop order stays strictly LTR.
 */
export function computeCommitCruiseDurations({
  isTurbo = false,
  elapsedSec = 0,
  cols = 5,
} = {}) {
  const safeCols = Math.max(1, Math.min(8, Number(cols) || 5));
  const elapsed = Math.max(0, Number(elapsedSec) || 0);
  const minLead = isTurbo ? 0.06 : 0.16;
  const stagger = isTurbo ? 0.07 : 0.20;
  const durations = [];
  for (let c = 0; c < safeCols; c++) {
    const target = elapsed + minLead + c * stagger;
    durations.push(Number(Math.max(elapsed + 0.04, target).toFixed(3)));
  }
  return durations;
}

/**
 * Honest celebration gate: only net wins (payout >= wager, payout > 0) may
 * trigger celebratory fanfare, splash plaques, or heavy particle bursts.
 */
export function shouldCelebrateNetWin(payout, wager) {
  const win = Math.max(0, Number(payout) || 0);
  const bet = Math.max(0, Number(wager) || 0);
  return win > 0 && (bet <= 0 || win >= bet);
}

export function honestNoWinStatus() {
  return 'NO WIN THIS SPIN • RANDOMLY DETERMINED (INDEPENDENT REELS)';
}

export function honestPartialReturnStatus(payout, wager, isSC = false) {
  const win = Math.max(0, Number(payout) || 0);
  const bet = Math.max(0, Number(wager) || 0);
  const net = win - bet;
  if (isSC) {
    return `PARTIAL RETURN: ${win.toFixed(2)} OF ${bet.toFixed(2)} BET (NET ${net.toFixed(2)})`;
  }
  return `PARTIAL RETURN: ${Math.round(win)} OF ${Math.round(bet)} BET (NET ${Math.round(net)})`;
}

/**
 * Reduced-motion presentation curve. Timing only — never outcome data.
 */
export function applyReducedMotionSpinCurve(reelTiming = {}, reducedMotion = false) {
  if (!reducedMotion) return { ...reelTiming };
  return {
    ...reelTiming,
    windupDur: 0,
    pullbackPx: 0,
    overshootPx: Math.min(3, Number(reelTiming.overshootPx) || 0),
    settleDur: Math.min(0.06, Number(reelTiming.settleDur) || 0.06),
  };
}
