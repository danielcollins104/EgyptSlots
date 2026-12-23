// ============================================================================
// ETHICAL NET-WIN CLASSIFIER ("ANTI-LDW" CALIBRATION ENGINE)
// (`src/retention/netWinClassifier.js`)
// ============================================================================
// Grounded in University of Waterloo Gambling Research Lab & Dixon et al.
// (International Gambling Studies, DOI: 10.1080/14459795.2017.1355404):
//
// In multiline slots, payouts smaller than the spin wager (`0 < win < bet`) are
// "Losses Disguised as Wins" (LDWs). When celebrated with full win fanfare,
// players misclassify ~80% of LDWs as net wins.
//
// This classifier separates outcomes cleanly so audio, visual intensity, and
// HUD ticker messaging remain transparent, trustworthy, and aligned with
// responsible gaming best practices:
//  - 'no_win'         : win <= 0
//  - 'partial_return' : 0 < win < bet  (LDW -> gentle chime + honest net label)
//  - 'break_even'     : win === bet    (neutral return chime)
//  - 'net_win'        : bet < win < 10*bet (full win fanfare & guardian celebration)
//  - 'big_win'        : win >= 10*bet  (Mega/Ultra fanfare & apex guardian combo)
// ============================================================================

export function classifySpinOutcome(winAmount = 0, betAmount = 0) {
  const win = Math.max(0, Number(winAmount) || 0);
  const bet = Math.max(0, Number(betAmount) || 0);
  const net = Number((win - bet).toFixed(4));
  const multiplier = bet > 0 ? Number((win / bet).toFixed(2)) : 0;

  if (win <= 0) {
    return {
      category: 'no_win',
      isPartialReturn: false,
      isNetPositive: false,
      isBigWin: false,
      win,
      bet,
      net,
      multiplier: 0,
    };
  }

  if (bet > 0 && win < bet - 1e-6) {
    return {
      category: 'partial_return',
      isPartialReturn: true,
      isNetPositive: false,
      isBigWin: false,
      win,
      bet,
      net,
      multiplier,
    };
  }

  if (bet > 0 && Math.abs(win - bet) <= 1e-6) {
    return {
      category: 'break_even',
      isPartialReturn: false,
      isNetPositive: false,
      isBigWin: false,
      win,
      bet,
      net: 0,
      multiplier: 1,
    };
  }

  const isBigWin = bet > 0 && win >= bet * 10;
  return {
    category: isBigWin ? 'big_win' : 'net_win',
    isPartialReturn: false,
    isNetPositive: true,
    isBigWin,
    win,
    bet,
    net,
    multiplier,
  };
}

export function formatNetOutcomeLabel(outcome, isSC = false) {
  const fmt = (v) =>
    isSC
      ? `$${Math.abs(v).toFixed(2)} SC`
      : `${Math.round(Math.abs(v)).toLocaleString()} GC`;

  if (outcome.category === 'partial_return') {
    return `PARTIAL RETURN • PAID ${fmt(outcome.win)} OF ${fmt(outcome.bet)} BET (NET -${fmt(outcome.net)})`;
  }
  if (outcome.category === 'break_even') {
    return `EVEN RETURN • ${fmt(outcome.win)} MATCHED YOUR ${fmt(outcome.bet)} BET`;
  }
  if (outcome.category === 'big_win') {
    return `BIG NET WIN • +${fmt(outcome.net)} PROFIT (${outcome.multiplier.toFixed(1)}× BET)!`;
  }
  if (outcome.category === 'net_win') {
    return `NET WIN • +${fmt(outcome.net)} PROFIT (PAID ${fmt(outcome.win)})`;
  }
  return '';
}
