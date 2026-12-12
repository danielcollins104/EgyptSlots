import { FREE_SPINS_CONFIG, BLACKLIGHT_FREE_SPINS_CONFIG, BONUS_CONFIG, PAYLINES } from '../../src/config/slotConfig.js';
import { ServerRNG } from '../engine/ServerRNG.js';

const COLS = 5;
const ROWS = 3;
const MAX_FREE_SPINS_TOTAL = 35;
const MAX_BONUS_PAYOUT_MULT = 1500; // hard safety cap relative to triggering bet

function makeDeterministicRng(seed, tag) {
  let cursor = 0;
  return () => ServerRNG.provablyFairFloat(seed, tag, 1, ++cursor);
}

function pickWeighted(pool, rng) {
  const total = pool.reduce((sum, item) => sum + (item.weight ?? item.chance ?? 1), 0);
  let r = rng() * total;
  for (const item of pool) {
    r -= item.weight ?? item.chance ?? 1;
    if (r <= 0) return item;
  }
  return pool[pool.length - 1];
}

function clampUnits(val, capUnits) {
  const n = Math.max(0, Math.round(Number(val) || 0));
  return capUnits > 0 ? Math.min(n, capUnits) : n;
}

/**
 * Server-authoritative Celestial Solar Free Spins resolution.
 * Computes every spin grid, payline win, retrigger, sub-bonus, and final payout
 * in integer minor units (GC coins or SC cents).
 */
export function resolveFreeSpins({
  betUnits,
  lines = 15,
  lineBetUnits,
  initialSpins = 10,
  startingMultiplier = FREE_SPINS_CONFIG.winMultiplier || 2,
  variant = 'solar',
  turboLocked = variant === 'blacklight_turbo',
  blacklightTheme = variant === 'blacklight_turbo',
  seed = ServerRNG.generateSeed(),
}) {
  const isBlacklight = variant === 'blacklight_turbo';
  const rng = makeDeterministicRng(seed, isBlacklight ? 'blacklight_turbo' : 'free_spins');
  const pool = FREE_SPINS_CONFIG.symbols;
  const activePaylines = PAYLINES.slice(0, Math.min(Math.max(1, lines), PAYLINES.length));
  const unitBet = Math.max(1, Math.round(lineBetUnits || Math.max(1, Math.round(betUnits / Math.max(1, lines)))));
  const capUnits = Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT));

  let spinsRemaining = Math.min(Math.max(1, initialSpins | 0), MAX_FREE_SPINS_TOTAL);
  let totalAwarded = spinsRemaining;
  let multiplier = Math.max(1, Math.min(6, startingMultiplier | 0));
  const maxMult = isBlacklight ? 6 : 4;
  let totalWinUnits = 0;
  let subBonusesTriggered = 0;
  const spins = [];

  while (spinsRemaining > 0 && spins.length < MAX_FREE_SPINS_TOTAL) {
    spinsRemaining -= 1;

    const grid = Array.from({ length: COLS }, () =>
      Array.from({ length: ROWS }, () => pickWeighted(pool, rng))
    );

    // Modest consolation 3-of-a-kind floor on the very last spin if session won 0 so far
    if (spinsRemaining === 0 && totalWinUnits === 0) {
      const consolation =
        pool.find((s) => s.id === 'fs_royal_q') ||
        pool.find((s) => s.isRoyal) ||
        pool[pool.length - 1];
      if (consolation) {
        grid[0][1] = consolation;
        grid[1][1] = consolation;
        grid[2][1] = consolation;
      }
    }

    // Rare sub-bonus (max 1 per session)
    let subBonus = null;
    if (subBonusesTriggered < 1 && spinsRemaining >= 1 && rng() < (isBlacklight ? 0.22 : 0.13)) {
      subBonusesTriggered += 1;
      const roll = rng();
      const wildSym = pool.find((s) => s.isWild) || pool[0];
      const highSym = pool.find((s) => s.isHigh) || pool[2];
      if (isBlacklight && totalAwarded === 5 && roll < 0.35) {
        const upgradeAdd = Math.min(5, MAX_FREE_SPINS_TOTAL - totalAwarded);
        spinsRemaining += upgradeAdd;
        totalAwarded += upgradeAdd;
        subBonus = {
          type: 'blacklight_spin_upgrade',
          title: `UV BLACKLIGHT OVERDRIVE: +${upgradeAdd} TURBO SPINS!`,
          subtitle: `BLACKLIGHT RADIATION UPGRADED YOUR SESSION TO ${totalAwarded} TURBO SPINS!`,
          cells: ['0-1', '1-1', '2-1', '3-1', '4-1'],
        };
      } else if (roll < 0.5 && wildSym && highSym) {
        grid[0][1] = highSym;
        grid[1][1] = wildSym;
        grid[2][1] = wildSym;
        subBonus = {
          type: 'wild_bomb',
          title: isBlacklight
            ? 'UV BLACKLIGHT SURGE: NEON PHOENIX WILD BOMB!'
            : 'BONUS WITHIN A BONUS: PHOENIX WILD BOMB!',
          subtitle: isBlacklight
            ? 'ULTRAVIOLET CHARGE BLASTED 2× WILD SYMBOLS ONTO THE TURBO REELS!'
            : 'ANUBIS & BASTET BLASTED 2x PHOENIX WILDS ONTO THE REELS!',
          cells: ['0-1', '1-1', '2-1'],
        };
      } else {
        multiplier = Math.min(maxMult, multiplier + 1);
        if (totalAwarded < MAX_FREE_SPINS_TOTAL) {
          spinsRemaining += 1;
          totalAwarded += 1;
        }
        subBonus = {
          type: 'mult_surge',
          title: isBlacklight
            ? `BLACKLIGHT REACTOR: ${multiplier}× UV OVERDRIVE!`
            : `BONUS WITHIN A BONUS: ${multiplier}x SOLAR OVERDRIVE!`,
          subtitle: isBlacklight
            ? `UV TURBO MULTIPLIER BOOSTED TO ${multiplier}× + 1 EXTRA TURBO SPIN!`
            : `ALL WINS UPGRADED TO ${multiplier}x MULTIPLIER + 1 EXTRA FREE SPIN!`,
          cells: ['1-1', '2-1', '3-1'],
        };
      }
    }

    // Evaluate active paylines
    const wins = [];
    let spinWinUnits = 0;

    for (const line of activePaylines) {
      const lineSymbols = line.rows.map((r, c) => grid[c][r]);
      if (!lineSymbols[0] || lineSymbols[0].isScatter) continue;

      let firstSym = null;
      for (let c = 0; c < COLS; c++) {
        const s = lineSymbols[c];
        if (!s || s.isScatter) break;
        if (!s.isWild) {
          firstSym = s;
          break;
        }
      }

      let matchCount = 0;
      let hasWild = false;
      if (firstSym) {
        for (let c = 0; c < COLS; c++) {
          const s = lineSymbols[c];
          if (!s || s.isScatter) break;
          if (s.id === firstSym.id || s.isWild) {
            matchCount++;
            if (s.isWild) hasWild = true;
          } else {
            break;
          }
        }
      } else if (lineSymbols[0]?.isWild) {
        for (let c = 0; c < COLS; c++) {
          if (lineSymbols[c]?.isWild) matchCount++;
          else break;
        }
        firstSym = lineSymbols[0];
      }

      if (firstSym && matchCount >= 3) {
        const basePayout = firstSym.payouts?.[matchCount] || 0;
        if (basePayout > 0) {
          const fsBoost = isBlacklight ? 1.45 : 2.3;
          const lineWinUnits = Math.round(basePayout * multiplier * fsBoost * unitBet);
          spinWinUnits += lineWinUnits;
          wins.push({
            lineId: line.id,
            symbolId: firstSym.id,
            matchCount,
            lineWinUnits,
            hasWild,
            isScatter: false,
            cells: Array.from({ length: matchCount }, (_, c) => [c, line.rows[c]]),
          });
        }
      }
    }

    // Retrigger scatters
    const scatterCells = [];
    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r < ROWS; r++) {
        if (grid[c][r]?.isScatter) scatterCells.push([c, r]);
      }
    }

    let retriggeredSpins = 0;
    if (scatterCells.length >= 3) {
      const add = scatterCells.length >= 4 ? 5 : 3;
      const allowedAdd = Math.max(0, Math.min(add, MAX_FREE_SPINS_TOTAL - totalAwarded));
      retriggeredSpins = allowedAdd;
      spinsRemaining += allowedAdd;
      totalAwarded += allowedAdd;
      const scatterWinUnits = Math.round((scatterCells.length >= 4 ? 40 : 15) * multiplier * unitBet);
      spinWinUnits += scatterWinUnits;
      wins.unshift({
        lineId: 'SCATTER',
        symbolId: 'fs_retrigger',
        matchCount: scatterCells.length,
        lineWinUnits: scatterWinUnits,
        hasWild: false,
        isScatter: true,
        cells: scatterCells,
      });
    }

    const cappedSpinWin = clampUnits(totalWinUnits + spinWinUnits, capUnits) - totalWinUnits;
    totalWinUnits += cappedSpinWin;

    spins.push({
      spinNumber: spins.length + 1,
      grid: grid.map((col) => col.map((s) => s.id)),
      wins,
      winUnits: cappedSpinWin,
      multiplier,
      retriggeredSpins,
      scatterCount: scatterCells.length,
      spinsRemainingAfter: spinsRemaining,
      subBonus,
    });
  }

  return {
    type: isBlacklight ? 'blacklight_turbo' : 'free_spins',
    variant: isBlacklight ? 'blacklight_turbo' : 'solar',
    turboLocked: Boolean(turboLocked),
    blacklightTheme: Boolean(blacklightTheme),
    initialSpins,
    totalSpinsPlayed: spins.length,
    finalMultiplier: multiplier,
    totalWinUnits,
    spins,
  };
}

/**
 * Server-authoritative 3D Bonus Chamber resolution.
 * Resolves the active sub-stage(s) (Vault, Fortune Wheel, Hold & Win, or Ascension of Ra)
 * using CSPRNG and returns exact visual replay frames + integer minor-unit payout.
 */
export function resolveBonusChamber({
  betUnits,
  initialPicks = 3,
  wheelSpins = 2,
  flightsCount = 1,
  startingMultiplier = 1,
  game = 'vault',
  seed = ServerRNG.generateSeed(),
}) {
  const rng = makeDeterministicRng(seed, `bonus_chamber:${game}`);
  const capUnits = Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT));

  // 1. Vault Pick Board (12 tiles, server-shuffled)
  const templates = BONUS_CONFIG.vaultPrizeTemplates || [];
  const regularTemplates = templates.filter((t) => t.kind !== 'jackpot');
  const coinOnlyTemplates = regularTemplates.filter((t) => t.kind === 'coins');
  const miniJp = templates.find((t) => t.jackpotId === 'mini') || regularTemplates[0];
  const minorJp = templates.find((t) => t.jackpotId === 'minor') || regularTemplates[0];
  const majorJp = templates.find((t) => t.jackpotId === 'major') || regularTemplates[0];

  const vaultPool = [...regularTemplates];
  while (vaultPool.length < 11) {
    const src = coinOnlyTemplates.length > 0 ? coinOnlyTemplates : regularTemplates;
    vaultPool.push(src[vaultPool.length % src.length]);
  }
  const jpRoll = rng();
  vaultPool.push(jpRoll < 0.015 ? majorJp : jpRoll < 0.08 ? minorJp : miniJp);
  for (let i = vaultPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [vaultPool[i], vaultPool[j]] = [vaultPool[j], vaultPool[i]];
  }

  const maxPicksCap = game === 'doors' ? 4 : 4;
  let picksLeft = Math.min(Math.max(1, initialPicks | 0), maxPicksCap);
  let vaultMult = Math.max(1, startingMultiplier | 0);
  let vaultWinUnits = 0;
  const vaultPicks = [];
  const pickedSet = new Set();
  const vaultPayoutScale = game === 'doors' ? 0.12 : 0.25;
  while (picksLeft > 0 && pickedSet.size < Math.min(vaultPool.length, maxPicksCap)) {
    let idx = Math.floor(rng() * vaultPool.length);
    while (pickedSet.has(idx)) idx = (idx + 1) % vaultPool.length;
    pickedSet.add(idx);
    picksLeft -= 1;
    const prize = vaultPool[idx];
    if (prize.multAdd) vaultMult = Math.min(3, vaultMult + prize.multAdd);
    if (prize.extraPicks) picksLeft = Math.min(maxPicksCap - pickedSet.size, picksLeft + 1);
    const multVal = prize.kind === 'jackpot' ? (prize.betMult || 10) * (game === 'doors' ? 0.22 : 0.36) : (prize.betMult || 1) * vaultPayoutScale;
    const awardedUnits = Math.max(1, Math.round(betUnits * multVal * vaultMult));
    vaultWinUnits += awardedUnits;
    vaultPicks.push({ tileIndex: idx, label: prize.label, kind: prize.kind, jackpotId: prize.jackpotId || null, multiplier: vaultMult, awardedUnits });
  }

  // 2. Crown Chakra Fortune Wheel (casino-weighted wedge selection so Grand/Major stay genuinely rare)
  const wedges = BONUS_CONFIG.wheelWedges || [];
  const weightedWedges = wedges.map((w, wedgeIndex) => {
    let weight = 18;
    if (w.type === 'upgrade') weight = 3.5;
    else if (w.type === 'jackpot') {
      if (w.jackpotId === 'mini') weight = 1.6;
      else if (w.jackpotId === 'minor') weight = 0.35;
      else if (w.jackpotId === 'major') weight = 0.06;
      else if (w.jackpotId === 'grand') weight = 0.01;
      else weight = 0.5;
    }
    return { w, wedgeIndex, weight };
  });
  let wSpinsLeft = Math.min(Math.max(1, wheelSpins | 0), 3);
  let wheelMult = Math.max(1, startingMultiplier | 0);
  let wheelWinUnits = 0;
  const wheelResults = [];
  while (wSpinsLeft > 0 && wheelResults.length < 4 && weightedWedges.length > 0) {
    wSpinsLeft -= 1;
    const chosen = pickWeighted(weightedWedges, rng);
    const { w, wedgeIndex } = chosen;
    let awardedUnits = 0;
    if (w.type === 'upgrade') {
      wheelMult = Math.min(4, wheelMult * (w.mult || 2));
      wSpinsLeft += 1;
    } else {
      const wheelScale = game === 'doors' ? 0.24 : 0.50;
      awardedUnits = Math.max(1, Math.round(betUnits * (w.mult || 2) * wheelMult * wheelScale));
      wheelWinUnits += awardedUnits;
    }
    wheelResults.push({ wedgeIndex, label: w.label, type: w.type, multiplier: wheelMult, awardedUnits });
  }

  // 3. Hold & Win 5x3 Respins (calibrated ~6% per-cell land rate so full-board Grand is a thrilling rare hit)
  const hs = BONUS_CONFIG.holdSpin || {};
  const coinTable = hs.coinTable || [{ type: 'coins', mult: 1, chance: 1, label: '1x BET' }];
  const locked = Array(15).fill(null);
  let lockedCount = 0;
  let hsWinUnits = 0;
  const initCount = Math.min(hs.initialCoins || 3, 6);
  const hsScale = game === 'doors' ? 0.11 : 0.17;
  while (lockedCount < initCount) {
    const idx = Math.floor(rng() * 15);
    if (locked[idx]) continue;
    const c = pickWeighted(coinTable, rng);
    const units = Math.max(1, Math.round(betUnits * (c.mult || 1) * hsScale));
    locked[idx] = { cellIndex: idx, label: c.label, mult: c.mult, type: c.type, jackpotId: c.jackpotId || null, units };
    hsWinUnits += units;
    lockedCount++;
  }
  const holdSpinRounds = [];
  let respins = hs.spins || 3;
  const landChance = 0.055;
  while (respins > 0 && lockedCount < 15 && holdSpinRounds.length < 30) {
    respins -= 1;
    const landed = [];
    for (let i = 0; i < 15; i++) {
      if (locked[i]) continue;
      if (rng() < landChance) {
        const c = pickWeighted(coinTable, rng);
        const units = Math.max(1, Math.round(betUnits * (c.mult || 1) * hsScale));
        locked[i] = { cellIndex: i, label: c.label, mult: c.mult, type: c.type, jackpotId: c.jackpotId || null, units };
        hsWinUnits += units;
        lockedCount++;
        landed.push(locked[i]);
      }
    }
    if (landed.length > 0) respins = hs.spins || 3;
    holdSpinRounds.push({ landed, respinsAfter: respins, lockedCount });
  }
  const fullBoardGrand = lockedCount === 15;
  if (fullBoardGrand) {
    hsWinUnits += Math.round(betUnits * (hs.fullBoardBonusMult || 500));
  }

  // 4. Ascension of Ra (Solar Chariot with Solar Aegis Shield)
  const asc = BONUS_CONFIG.ascension || {};
  const nodes = asc.nodes || [2, 3, 5, 8, 15, 30, 50, 100];
  const crashProb = [0.08, 0.14, 0.22, 0.34, 0.48, 0.62, 0.74, 0.85];
  let raWinUnits = 0;
  let shield = true;
  const flights = [];
  const totalFlights = Math.min(Math.max(1, flightsCount | 0), 2);
  for (let f = 0; f < totalFlights; f++) {
    let highestStep = -1;
    let crashed = false;
    let shieldedAt = null;
    for (let step = 0; step < nodes.length; step++) {
      if (rng() < (crashProb[step] ?? 0.6)) {
        if (shield) {
          shield = false;
          shieldedAt = step;
          highestStep = step;
          break;
        }
        crashed = true;
        break;
      }
      highestStep = step;
      if (step >= 1 && rng() < 0.55) break;
    }
    const flightMult = crashed ? (asc.consolationMult || 1) : (highestStep >= 0 ? nodes[highestStep] : 1);
    const raScale = game === 'doors' ? 0.38 : 0.80;
    const flightUnits = Math.max(1, Math.round(betUnits * flightMult * raScale));
    raWinUnits += flightUnits;
    flights.push({ flight: f + 1, highestStep, crashed, shieldedAt, mult: flightMult, units: flightUnits });
  }

  // Select payout for the requested sub-game (or combined tour when 'doors')
  let totalWinUnits;
  if (game === 'vault') totalWinUnits = vaultWinUnits;
  else if (game === 'wheel') totalWinUnits = wheelWinUnits;
  else if (game === 'holdspin') totalWinUnits = hsWinUnits;
  else if (game === 'ascension') totalWinUnits = raWinUnits;
  else totalWinUnits = vaultWinUnits + wheelWinUnits + hsWinUnits + raWinUnits;

  totalWinUnits = clampUnits(totalWinUnits, capUnits);

  return {
    type: 'bonus_chamber',
    game,
    totalWinUnits,
    vault: {
      board: vaultPool.map((p, idx) => ({ idx, kind: p.kind, label: p.label, betMult: p.betMult, jackpotId: p.jackpotId || null })),
      picks: vaultPicks,
      winUnits: vaultWinUnits,
    },
    wheel: {
      spins: wheelResults,
      winUnits: wheelWinUnits,
    },
    holdspin: {
      initialLocked: locked.filter(Boolean).slice(0, initCount),
      rounds: holdSpinRounds,
      fullBoardGrand,
      winUnits: hsWinUnits,
    },
    ascension: {
      flights,
      winUnits: raWinUnits,
    },
  };
}

/**
 * Server-authoritative Wrath of the Gods: Celestial Overload (6 Sacred Altars, 3 Picks).
 */
export function resolveCelestialOverload({
  betUnits,
  seed = ServerRNG.generateSeed(),
}) {
  const rng = makeDeterministicRng(seed, 'celestial_overload');
  const capUnits = Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT));
  const templates = [
    { name: 'Eye of Ra', element: 'solar', mult: 0.6, bonusMult: 1, icon: '🔥', title: 'Solar Flare Altar' },
    { name: 'Anubis Scepter', element: 'lightning', mult: 0.85, bonusMult: 1, icon: '⚡', title: 'Thunderbolt Altar' },
    { name: 'Scarab of Eternity', element: 'solar', mult: 1.1, bonusMult: 1, icon: '🌟', title: 'Sunfire Scarab Altar' },
    { name: 'Bastet Claws', element: 'lightning', mult: 1.4, bonusMult: 1, icon: '⚡', title: 'Plasma Claw Altar' },
    { name: 'Ankh of Horus', element: 'solar', mult: 1.8, bonusMult: 1, icon: '✨', title: 'Celestial Ankh Altar' },
    { name: 'Apex Zenith Orb', element: 'cosmic', mult: 2.8, bonusMult: 2, icon: '👑', title: 'Zenith Grand Altar' },
  ];

  // Fisher-Yates shuffle with CSPRNG
  const altars = templates.map((t) => ({ ...t }));
  for (let i = altars.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [altars[i], altars[j]] = [altars[j], altars[i]];
  }
  const altarScale = 0.58;
  const board = altars.map((a, idx) => ({
    ...a,
    id: idx,
    winUnits: Math.max(1, Math.round(a.mult * altarScale * betUnits)),
  }));

  let activeMult = 1;
  let lastElement = null;
  let totalWinUnits = 0;
  const picks = [];
  const picked = new Set();

  for (let p = 0; p < 3; p++) {
    let idx = Math.floor(rng() * board.length);
    while (picked.has(idx)) idx = (idx + 1) % board.length;
    picked.add(idx);
    const altar = board[idx];
    const resonance = Boolean(lastElement && (altar.element === lastElement || altar.element === 'cosmic'));
    if (altar.bonusMult > 1) activeMult = Math.min(6, activeMult * altar.bonusMult);
    if (resonance) activeMult = Math.min(6, activeMult + 1);
    const awardedUnits = Math.round(altar.winUnits * activeMult);
    totalWinUnits += awardedUnits;
    lastElement = altar.element;
    picks.push({
      altarIndex: idx,
      name: altar.name,
      element: altar.element,
      resonance,
      multiplier: activeMult,
      awardedUnits,
    });
  }

  totalWinUnits = clampUnits(totalWinUnits, capUnits);

  return {
    type: 'celestial_overload',
    board,
    picks,
    finalMultiplier: activeMult,
    totalWinUnits,
  };
}
