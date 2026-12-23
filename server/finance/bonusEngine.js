import { FREE_SPINS_CONFIG, BLACKLIGHT_FREE_SPINS_CONFIG, BONUS_CONFIG, PAYLINES } from '../../src/config/slotConfig.js';
import { ServerRNG } from '../engine/ServerRNG.js';

const COLS = 5;
const ROWS = 3;
const MAX_FREE_SPINS_TOTAL = 35;
const MAX_BONUS_PAYOUT_MULT = 1500; // hard safety cap relative to triggering bet

function makeDeterministicRng(seed, tag, startCursor = 0) {
  let cursor = startCursor;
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

function shuffleWithRng(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Server-authoritative Celestial Solar Free Spins resolution.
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

// ============================================================================
// INTERACTIVE TACTICAL BONUS ENGINES (100% SERVER-AUTHORITATIVE CSPRNG)
// ============================================================================

export const VAULT_FLOOR_SPECS = [
  { floor: 1, name: 'OUTER CRYPT',        tileCount: 12, trapCount: 3, floorMult: 1,   trapLabel: 'MUMMY CURSE',  keyLabel: 'GOLDEN SKELETON KEY' },
  { floor: 2, name: "PHARAOH'S TREASURY", tileCount: 9,  trapCount: 3, floorMult: 2.5, trapLabel: 'SCARAB CURSE', keyLabel: 'APEX CROWN KEY' },
  { floor: 3, name: 'SOVEREIGN SANCTUM',  tileCount: 6,  trapCount: 3, floorMult: 5,   trapLabel: 'DUAT CURSE',   keyLabel: null },
];

function buildVaultFloorBoard(spec, betUnits, rng) {
  const tiles = [];
  for (let t = 0; t < spec.trapCount; t++) {
    tiles.push({ kind: 'trap', label: spec.trapLabel, betMult: 0, units: 0, jackpotId: null });
  }
  if (spec.keyLabel) {
    const keyUnits = Math.max(1, Math.round(betUnits * 1.5 * spec.floorMult));
    tiles.push({ kind: 'key', label: spec.keyLabel, betMult: 1.5 * spec.floorMult, units: keyUnits, jackpotId: null });
  }
  if (spec.floor === 3) {
    // Floor 3 Sovereign Sanctum (Harsh 50/50 Finale): 3 Traps + 2 Major/Grand Relics + 1 Sovereign 150x Chest
    tiles.push({ kind: 'jackpot', label: 'SOVEREIGN 150× CHEST', betMult: 150, units: Math.max(1, Math.round(betUnits * 48)), jackpotId: 'major' });
    const sanctumRelics = [
      { kind: 'jackpot', label: 'MINOR CROWN RELIC', betMult: 30, units: Math.max(1, Math.round(betUnits * 14)), jackpotId: 'minor' },
      { kind: 'multiplier', label: '+2× SANCTUM SURGE', betMult: 12, multAdd: 2, units: Math.max(1, Math.round(betUnits * 8)), jackpotId: null },
    ];
    for (const r of sanctumRelics) tiles.push(r);
  } else {
    const relicPool = [
      { kind: 'coins', label: `${spec.floorMult * 2}× SCARAB GOLD`, betMult: spec.floorMult * 2, units: Math.max(1, Math.round(betUnits * 0.75 * spec.floorMult)) },
      { kind: 'coins', label: `${spec.floorMult * 3}× CANOPIC GEM`, betMult: spec.floorMult * 3, units: Math.max(1, Math.round(betUnits * 1.1 * spec.floorMult)) },
      { kind: 'coins', label: `${spec.floorMult * 5}× PHARAOH IDOL`, betMult: spec.floorMult * 5, units: Math.max(1, Math.round(betUnits * 1.65 * spec.floorMult)) },
      { kind: 'multiplier', label: '+1× CHAKRA SURGE', betMult: spec.floorMult * 2, multAdd: 1, units: Math.max(1, Math.round(betUnits * 0.9 * spec.floorMult)) },
      { kind: 'jackpot', label: spec.floor === 2 ? 'MINOR TREASURY' : 'MINI RELIC', betMult: spec.floor === 2 ? 12 : 6, units: Math.max(1, Math.round(betUnits * (spec.floor === 2 ? 4.5 : 2.5))), jackpotId: spec.floor === 2 ? 'minor' : 'mini' },
    ];
    let i = 0;
    while (tiles.length < spec.tileCount) {
      const tpl = relicPool[i % relicPool.length];
      tiles.push({ ...tpl, jackpotId: tpl.jackpotId || null });
      i++;
    }
  }
  return shuffleWithRng(tiles.slice(0, spec.tileCount), rng).map((t, idx) => ({
    idx,
    ...t,
    picked: false,
  }));
}

export function initTacticalVault({ betUnits, seed = ServerRNG.generateSeed() }) {
  const rng = makeDeterministicRng(seed, 'tactical_vault_v2');
  const floors = VAULT_FLOOR_SPECS.map((spec) => ({
    ...spec,
    tiles: buildVaultFloorBoard(spec, betUnits, rng),
  }));
  return {
    mode: 'vault',
    betUnits,
    capUnits: Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT)),
    floorIndex: 0,
    multiplier: 1,
    bankedUnits: 0,
    unbankedFloorUnits: 0,
    keyFoundOnFloor: false,
    awaitingFloorDecision: false,
    trapPendingShield: false,
    lastTrapTileIdx: null,
    shieldsUsed: 0,
    maxFloorReached: 1,
    completed: false,
    hardClear: false,
    vaultFloor3Cleared: false,
    lastEvent: 'OUTER CRYPT UNSEALED — 3 MUMMY CURSES WIPE 100% OF UNBANKED FLOOR LOOT! FIND THE KEY OR BANK EARLY!',
    floors,
  };
}

export function publicVaultView(state, ankhShieldsAvailable = 0) {
  const cur = state.floors[state.floorIndex];
  return {
    mode: 'vault',
    floor: cur.floor,
    floorName: cur.name,
    floorMult: cur.floorMult,
    tileCount: cur.tileCount,
    trapCount: cur.trapCount,
    multiplier: state.multiplier,
    bankedUnits: state.bankedUnits,
    unbankedFloorUnits: state.unbankedFloorUnits,
    totalWinUnits: clampUnits(state.bankedUnits + state.unbankedFloorUnits, state.capUnits),
    keyFoundOnFloor: state.keyFoundOnFloor,
    awaitingFloorDecision: state.awaitingFloorDecision,
    trapPendingShield: state.trapPendingShield,
    ankhShieldsAvailable,
    shieldsUsed: state.shieldsUsed,
    maxFloorReached: state.maxFloorReached,
    completed: state.completed,
    hardClear: state.hardClear,
    vaultFloor3Cleared: state.vaultFloor3Cleared,
    lastEvent: state.lastEvent,
    tiles: cur.tiles.map((t) =>
      t.picked || state.completed
        ? { idx: t.idx, picked: t.picked, kind: t.kind, label: t.label, units: t.awardedUnits ?? t.units, jackpotId: t.jackpotId || null }
        : { idx: t.idx, picked: false, hidden: true }
    ),
  };
}

export function stepTacticalVault(state, { action, tileIndex = null }, { hasAnkhShield = false } = {}) {
  if (state.completed) return { state, consumedShield: false };
  const cur = state.floors[state.floorIndex];
  let consumedShield = false;

  if (state.trapPendingShield) {
    if (action === 'use_shield') {
      if (!hasAnkhShield) return { state, error: 'NO_ANKH_SHIELD', consumedShield: false };
      consumedShield = true;
      state.shieldsUsed += 1;
      state.trapPendingShield = false;
      state.lastEvent = `🛡️ ANKH SHIELD DEFLECTED THE ${cur.trapLabel}! 100% OF FLOOR ${cur.floor} LOOT PROTECTED — KEEP EXPLORING!`;
      return { state, consumedShield };
    }
    if (action === 'accept_curse' || action === 'bank') {
      state.trapPendingShield = false;
      // Harsher trap penalty: 100% wipeout of unbanked current-floor loot (previously banked floors remain 100% safe!)
      const floorDust = state.bankedUnits === 0 && state.unbankedFloorUnits > 0 ? Math.max(1, Math.floor(state.unbankedFloorUnits * 0.1)) : 0;
      state.bankedUnits = clampUnits(state.bankedUnits + floorDust, state.capUnits);
      state.unbankedFloorUnits = 0;
      state.completed = true;
      state.hardClear = state.maxFloorReached >= 2;
      state.lastEvent = `💀 ${cur.trapLabel} WIPED 100% OF UNBANKED FLOOR ${cur.floor} LOOT! (PRIOR BANKED FLOORS KEPT SAFE)`;
      return { state, consumedShield: false };
    }
    return { state, error: 'SHIELD_DECISION_REQUIRED', consumedShield: false };
  }

  if (action === 'bank') {
    state.bankedUnits = clampUnits(state.bankedUnits + state.unbankedFloorUnits, state.capUnits);
    state.unbankedFloorUnits = 0;
    state.awaitingFloorDecision = false;
    state.completed = true;
    state.hardClear = state.maxFloorReached >= 2 || state.keyFoundOnFloor;
    state.vaultFloor3Cleared = state.floorIndex === 2 && state.bankedUnits > 0;
    state.lastEvent = `👑 SMART BANK! SECURED ALL LOOT FROM FLOOR ${cur.floor} (${cur.name})!`;
    return { state, consumedShield: false };
  }

  if (action === 'descend') {
    if (!state.awaitingFloorDecision || state.floorIndex >= state.floors.length - 1) {
      return { state, error: 'CANNOT_DESCEND', consumedShield: false };
    }
    // Zero-loss-of-banked-loot rule: previous floor loot is 100% locked into bankedUnits!
    state.bankedUnits = clampUnits(state.bankedUnits + state.unbankedFloorUnits, state.capUnits);
    state.unbankedFloorUnits = 0;
    state.floorIndex += 1;
    state.maxFloorReached = Math.max(state.maxFloorReached, state.floorIndex + 1);
    state.keyFoundOnFloor = false;
    state.awaitingFloorDecision = false;
    const nextFloor = state.floors[state.floorIndex];
    state.lastEvent = `🗝️ DESCENDED TO FLOOR ${nextFloor.floor}: ${nextFloor.name} (${nextFloor.floorMult}× REWARDS • ${nextFloor.trapCount} TRAPS)!`;
    return { state, consumedShield: false };
  }

  if (action === 'pick') {
    const idx = Number(tileIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= cur.tiles.length) {
      return { state, error: 'INVALID_TILE', consumedShield: false };
    }
    const tile = cur.tiles[idx];
    if (tile.picked) return { state, error: 'TILE_ALREADY_PICKED', consumedShield: false };
    tile.picked = true;

    if (tile.kind === 'trap') {
      state.lastTrapTileIdx = idx;
      if (hasAnkhShield) {
        state.trapPendingShield = true;
        state.lastEvent = `⚠️ ${cur.trapLabel} SPRUNG! USE AN ANKH SHIELD TO PROTECT 100% OF YOUR FLOOR LOOT — OTHERWISE ALL UNBANKED FLOOR ${cur.floor} LOOT IS WIPED!`;
        return { state, consumedShield: false };
      }
      // Harsher trap penalty: 100% wipeout of unbanked current-floor loot (banked floors remain 100% protected)
      const floorDust = state.bankedUnits === 0 && state.unbankedFloorUnits > 0 ? Math.max(1, Math.floor(state.unbankedFloorUnits * 0.1)) : 0;
      state.bankedUnits = clampUnits(state.bankedUnits + floorDust, state.capUnits);
      state.unbankedFloorUnits = 0;
      state.completed = true;
      state.hardClear = state.maxFloorReached >= 2;
      state.lastEvent = `💀 ${cur.trapLabel} WIPED 100% OF UNBANKED FLOOR ${cur.floor} LOOT! (PREVIOUSLY BANKED FLOORS SAFE)`;
      return { state, consumedShield: false };
    }

    if (tile.kind === 'multiplier') {
      state.multiplier = Math.min(5, state.multiplier + (tile.multAdd || 1));
    }
    const awarded = Math.max(1, Math.round(tile.units * state.multiplier));
    tile.awardedUnits = awarded;
    state.unbankedFloorUnits = clampUnits(state.unbankedFloorUnits + awarded, state.capUnits);

    if (tile.kind === 'key') {
      state.keyFoundOnFloor = true;
      state.awaitingFloorDecision = true;
      state.lastEvent = `🗝️ ${tile.label} FOUND! BANK ALL LOOT SAFELY OR DESCEND TO FLOOR ${cur.floor + 1} FOR HUGE MULTIPLIERS!`;
      return { state, consumedShield: false };
    }

    // Check if all safe tiles on Floor 3 (or any floor) are cleared
    const remainingSafe = cur.tiles.filter((t) => !t.picked && t.kind !== 'trap').length;
    if (remainingSafe === 0 || (cur.floor === 3 && tile.kind === 'jackpot' && tile.jackpotId === 'major')) {
      state.bankedUnits = clampUnits(state.bankedUnits + state.unbankedFloorUnits, state.capUnits);
      state.unbankedFloorUnits = 0;
      if (cur.floor === 3) {
        state.completed = true;
        state.hardClear = true;
        state.vaultFloor3Cleared = true;
        state.lastEvent = `👑 SOVEREIGN SANCTUM CONQUERED! FLOOR 3 GRAND VAULT CLEARED!`;
      } else {
        state.awaitingFloorDecision = true;
        state.lastEvent = `✨ ALL SAFE RELICS CLEARED ON FLOOR ${cur.floor}! BANK OR DESCEND!`;
      }
    } else {
      state.lastEvent = `✨ ${tile.label} UNCOVERED! (${state.multiplier}× MULT)`;
    }
    return { state, consumedShield: false };
  }

  return { state, error: 'INVALID_ACTION', consumedShield: false };
}

// ============================================================================
// INTERACTIVE TACTICAL FORKED ASCENSION OF RA (NILE vs. STORM DUAT + SHIELD)
// ============================================================================

export const ASCENSION_GATES = [
  { gate: 1, nileMult: 2,  nileCrash: 0.06, duatMult: 5,   duatCrash: 0.18, duatShards: 12 },
  { gate: 2, nileMult: 3,  nileCrash: 0.10, duatMult: 9,   duatCrash: 0.26, duatShards: 16 },
  { gate: 3, nileMult: 5,  nileCrash: 0.15, duatMult: 16,  duatCrash: 0.35, duatShards: 20 },
  { gate: 4, nileMult: 8,  nileCrash: 0.21, duatMult: 28,  duatCrash: 0.45, duatShards: 25 },
  { gate: 5, nileMult: 13, nileCrash: 0.28, duatMult: 48,  duatCrash: 0.56, duatShards: 32 },
  { gate: 6, nileMult: 20, nileCrash: 0.36, duatMult: 75,  duatCrash: 0.66, duatShards: 40 },
  { gate: 7, nileMult: 32, nileCrash: 0.45, duatMult: 115, duatCrash: 0.76, duatShards: 50 },
  { gate: 8, nileMult: 50, nileCrash: 0.54, duatMult: 180, duatCrash: 0.84, duatShards: 70 },
];

export function initTacticalAscension({ betUnits, seed = ServerRNG.generateSeed() }) {
  return {
    mode: 'ascension',
    betUnits,
    seed,
    cursor: 0,
    capUnits: Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT)),
    gateIndex: -1, // -1 before Gate 1
    currentMult: 1,
    currentUnits: 0,
    solarShieldAvailable: true,
    shieldsUsed: 0,
    shardBonus: 0,
    crashed: false,
    completed: false,
    hardClear: false,
    ascensionGate6Cleared: false,
    history: [],
    lastEvent: 'CHOOSE YOUR LANE FOR GATE 1: SAFE NILE PATH OR HIGH-RISK STORM DUAT!',
  };
}

export function publicAscensionView(state, ankhShieldsAvailable = 0) {
  return {
    mode: 'ascension',
    gates: ASCENSION_GATES,
    gateIndex: state.gateIndex,
    nextGate: state.gateIndex + 1 < ASCENSION_GATES.length ? ASCENSION_GATES[state.gateIndex + 1] : null,
    currentMult: state.currentMult,
    totalWinUnits: state.currentUnits,
    solarShieldAvailable: state.solarShieldAvailable,
    ankhShieldsAvailable,
    shieldsUsed: state.shieldsUsed,
    shardBonus: state.shardBonus,
    crashed: state.crashed,
    completed: state.completed,
    hardClear: state.hardClear,
    ascensionGate6Cleared: state.ascensionGate6Cleared,
    canCashOut: !state.completed && state.gateIndex >= 0,
    history: state.history,
    lastEvent: state.lastEvent,
  };
}

export function stepTacticalAscension(
  state,
  { action, lane = 'nile', useShield = false, useAnkhShield = false },
  { hasAnkhShield = false } = {}
) {
  if (state.completed) return { state, consumedShield: false };

  if (action === 'cashout') {
    if (state.gateIndex < 0) return { state, error: 'MUST_CLEAR_GATE_1', consumedShield: false };
    state.completed = true;
    state.hardClear = state.gateIndex >= 4;
    state.ascensionGate6Cleared = state.gateIndex >= 5;
    state.lastEvent = `👑 BANKED SUN CHARIOT AT GATE ${state.gateIndex + 1} (${state.currentMult}×)!`;
    return { state, consumedShield: false };
  }

  if (action !== 'climb') return { state, error: 'INVALID_ACTION', consumedShield: false };
  const nextIdx = state.gateIndex + 1;
  if (nextIdx >= ASCENSION_GATES.length) {
    state.completed = true;
    return { state, consumedShield: false };
  }

  const chosenLane = lane === 'duat' ? 'duat' : 'nile';
  const gateCfg = ASCENSION_GATES[nextIdx];
  state.cursor += 1;
  const roll = ServerRNG.provablyFairFloat(state.seed, 'tactical_ascension', 1, state.cursor);
  const crashProb = chosenLane === 'duat' ? gateCfg.duatCrash : gateCfg.nileCrash;
  const targetMult = chosenLane === 'duat' ? gateCfg.duatMult : gateCfg.nileMult;
  const scale = 0.65;

  let consumedShield = false;
  let shieldedBy = null;
  let hitStorm = roll < crashProb;

  if (hitStorm) {
    if (useShield && state.solarShieldAvailable) {
      state.solarShieldAvailable = false;
      state.shieldsUsed += 1;
      shieldedBy = 'solar';
      hitStorm = false;
    } else if (useAnkhShield && hasAnkhShield) {
      consumedShield = true;
      state.shieldsUsed += 1;
      shieldedBy = 'ankh';
      hitStorm = false;
    }
  } else if (useShield && state.solarShieldAvailable) {
    // Shield was armed proactively; only consume if storm actually struck!
  }

  if (hitStorm) {
    // Harsher crash penalty: drops payout to 20% salvage (or 0.4x bet floor) — arm Shields or Cash Out in time!
    const consolation = Math.max(Math.round(state.betUnits * 0.4), Math.round(state.currentUnits * 0.2));
    state.gateIndex = nextIdx;
    state.crashed = true;
    state.completed = true;
    state.currentUnits = clampUnits(consolation, state.capUnits);
    state.history.push({ gate: gateCfg.gate, lane: chosenLane, mult: state.currentMult, crashed: true, shieldedBy: null });
    state.lastEvent = `💥 ${chosenLane === 'duat' ? 'BRUTAL DUAT STORM' : 'NILE SQUALL'} CRUSHED THE CHARIOT AT GATE ${gateCfg.gate}! ONLY 20% SALVAGE RECOVERED!`;
    return { state, consumedShield: false };
  }

  state.gateIndex = nextIdx;
  state.currentMult = targetMult;
  state.currentUnits = clampUnits(Math.round(state.betUnits * targetMult * scale), state.capUnits);
  if (chosenLane === 'duat') {
    state.shardBonus += gateCfg.duatShards;
  }
  state.history.push({
    gate: gateCfg.gate,
    lane: chosenLane,
    mult: targetMult,
    crashed: false,
    shieldedBy,
    shardsEarned: chosenLane === 'duat' ? gateCfg.duatShards : 0,
  });

  if (nextIdx >= ASCENSION_GATES.length - 1) {
    state.completed = true;
    state.hardClear = true;
    state.ascensionGate6Cleared = true;
    state.lastEvent = `👑 APEX ASCENSION! CONQUERED GATE 8 (${targetMult}×) ON THE ${chosenLane.toUpperCase()} PATH!`;
  } else if (shieldedBy) {
    state.lastEvent = `🛡️ ${shieldedBy === 'solar' ? 'SOLAR SHIELD' : 'ANKH SHIELD'} ABSORBED THE STORM AT GATE ${gateCfg.gate} (${targetMult}×)! CASH OUT OR PUSH HIGHER!`;
  } else {
    state.lastEvent = `☀️ CLEARED GATE ${gateCfg.gate} VIA ${chosenLane === 'duat' ? 'STORM DUAT ⚡' : 'SAFE NILE 🌊'} — ${targetMult}× LOCKED!`;
  }

  return { state, consumedShield };
}

// ============================================================================
// INTERACTIVE BOSS-WAVE CELESTIAL OVERLOAD (3 WAVES + WAVE 4 APEX OVERDRIVE)
// ============================================================================

export const OVERLOAD_BOSS_WAVES = [
  { wave: 1, name: 'OBSIDIAN COLOSSUS',  maxHp: 120, turns: 3, rewardMult: 2.6,  icon: '🗿' },
  { wave: 2, name: 'SANDSTORM CHIMERA',  maxHp: 165, turns: 3, rewardMult: 4.0,  icon: '🦁' },
  { wave: 3, name: 'ECLIPSE SERPENT',    maxHp: 215, turns: 3, rewardMult: 5.8,  icon: '🐍' },
  { wave: 4, name: 'SOLAR APOPHIS APEX', maxHp: 270, turns: 3, rewardMult: 11.5, icon: '👑', isOverdrive: true },
];

export function initTacticalOverload({ betUnits, seed = ServerRNG.generateSeed() }) {
  const rng = makeDeterministicRng(seed, 'tactical_overload_boss_v2');
  const waves = OVERLOAD_BOSS_WAVES.map((w, idx) => {
    const weakness = idx === 0 ? 'lightning' : idx === 1 ? 'solar' : (rng() < 0.5 ? 'lightning' : 'solar');
    return {
      ...w,
      hp: w.maxHp,
      turnsLeft: w.turns,
      weakness, // 'lightning' (Anubis) | 'solar' (Bastet)
      defeated: false,
      unlocked: idx === 0,
    };
  });
  return {
    mode: 'celestial_overload',
    betUnits,
    seed,
    cursor: 0,
    capUnits: Math.max(1, Math.round(betUnits * MAX_BONUS_PAYOUT_MULT)),
    waveIndex: 0,
    comboMultiplier: 1,
    totalWinUnits: 0,
    bossesDefeated: 0,
    wave4Unlocked: false,
    overdriveDoubled: false,
    completed: false,
    hardClear: false,
    overloadBossCleared: false,
    lastStrike: null,
    lastEvent: `WAVE 1 BOSS: ${waves[0].name} — WEAK TO ${waves[0].weakness === 'lightning' ? 'ANUBIS LIGHTNING ⚡' : 'BASTET SOLAR FIRE 🔥'}!`,
    waves,
  };
}

export function publicOverloadView(state) {
  const activeWave = state.waves[state.waveIndex] || state.waves[state.waves.length - 1];
  return {
    mode: 'celestial_overload',
    waveIndex: state.waveIndex,
    activeWave,
    waves: state.waves,
    comboMultiplier: state.comboMultiplier,
    totalWinUnits: clampUnits(state.totalWinUnits, state.capUnits),
    bossesDefeated: state.bossesDefeated,
    wave4Unlocked: state.wave4Unlocked,
    overdriveDoubled: state.overdriveDoubled,
    completed: state.completed,
    hardClear: state.hardClear,
    overloadBossCleared: state.overloadBossCleared,
    lastStrike: state.lastStrike,
    lastEvent: state.lastEvent,
  };
}

export function stepTacticalOverload(state, { action = 'strike', guardian = 'anubis' }) {
  if (state.completed) return { state };
  if (action !== 'strike') return { state, error: 'INVALID_ACTION' };

  const wave = state.waves[state.waveIndex];
  if (!wave || wave.defeated) return { state, error: 'WAVE_FINISHED' };

  const chosenGuardian = guardian === 'bastet' ? 'bastet' : 'anubis';
  const strikeElement = chosenGuardian === 'anubis' ? 'lightning' : 'solar';
  const isCrit = strikeElement === wave.weakness;

  state.cursor += 1;
  const r = ServerRNG.provablyFairFloat(state.seed, 'overload_strike', 1, state.cursor);
  const baseDmg = Math.round(38 + r * 11); // 38–49
  // Harsher combat rules: matching weakness hits for 2.2x CRIT (84–108), while wrong Guardian deals 0.55x GLANCE & RESETS combo to 1x!
  const damage = isCrit ? Math.round(baseDmg * 2.2) : Math.round(baseDmg * 0.55);

  wave.hp = Math.max(0, wave.hp - damage);
  wave.turnsLeft = Math.max(0, wave.turnsLeft - 1);

  if (isCrit) {
    state.comboMultiplier = Math.min(6, state.comboMultiplier + 1);
  } else {
    state.comboMultiplier = 1; // Mismatch resets combo!
  }

  const strikeUnits = Math.max(1, Math.round(state.betUnits * (isCrit ? 0.95 : 0.25) * state.comboMultiplier));
  state.totalWinUnits = clampUnits(state.totalWinUnits + strikeUnits, state.capUnits);

  // Rotate weakness on Wave 4 Overdrive after every hit for intense tactical switching!
  let bossDefeatedBonus = 0;
  if (wave.hp <= 0) {
    wave.defeated = true;
    state.bossesDefeated += 1;
    bossDefeatedBonus = Math.max(1, Math.round(state.betUnits * wave.rewardMult * Math.max(1, state.comboMultiplier * 0.6)));
    state.totalWinUnits = clampUnits(state.totalWinUnits + bossDefeatedBonus, state.capUnits);

    if (state.waveIndex === 2) {
      // Wave 3 defeated! Unlock Sudden-Death Wave 4 Overdrive if all 3 defeated!
      state.overloadBossCleared = true;
      if (state.bossesDefeated >= 3) {
        state.wave4Unlocked = true;
        state.waveIndex = 3;
        state.waves[3].unlocked = true;
        state.lastEvent = `🔥 ALL 3 TEMPLE BOSSES SHATTERED! WAVE 4 APEX OVERDRIVE UNLOCKED — DEFEAT SOLAR APOPHIS FOR 2× TOTAL PAYOUT!`;
      } else {
        state.completed = true;
        state.hardClear = state.bossesDefeated >= 2;
        state.lastEvent = `👑 TEMPLE SIEGE COMPLETE! ${state.bossesDefeated}/3 BOSSES VANQUISHED!`;
      }
    } else if (state.waveIndex === 3) {
      // Wave 4 APEX OVERDRIVE DEFEATED! Double total win (capped safely)!
      state.overdriveDoubled = true;
      state.totalWinUnits = clampUnits(Math.round(state.totalWinUnits * 1.65), state.capUnits);
      state.completed = true;
      state.hardClear = true;
      state.overloadBossCleared = true;
      state.lastEvent = `👑 SOLAR APOPHIS VANQUISHED! APEX OVERDRIVE SURGED TOTAL CELESTIAL PAYOUT!`;
    } else {
      state.waveIndex += 1;
      state.waves[state.waveIndex].unlocked = true;
      const nw = state.waves[state.waveIndex];
      state.lastEvent = `💥 ${wave.name} SHATTERED! WAVE ${nw.wave}: ${nw.name} ENTERS (WEAK TO ${nw.weakness === 'lightning' ? 'ANUBIS ⚡' : 'BASTET 🔥'})!`;
    }
  } else if (wave.turnsLeft <= 0) {
    // Boss survived this wave — zero-loss guarantee, advance to next base wave or finish
    if (state.waveIndex < 2) {
      state.waveIndex += 1;
      state.waves[state.waveIndex].unlocked = true;
      const nw = state.waves[state.waveIndex];
      state.lastEvent = `⏳ ${wave.name} ESCAPED! LOOT KEPT — WAVE ${nw.wave}: ${nw.name} APPROACHES (WEAK TO ${nw.weakness === 'lightning' ? 'ANUBIS ⚡' : 'BASTET 🔥'})!`;
    } else {
      state.completed = true;
      state.hardClear = state.bossesDefeated >= 2;
      state.overloadBossCleared = state.bossesDefeated >= 3;
      state.lastEvent = `👑 CELESTIAL OVERLOAD FINISHED! ALL EARNED BOSS LOOT BANKED!`;
    }
  } else {
    if (wave.isOverdrive) {
      wave.weakness = wave.weakness === 'lightning' ? 'solar' : 'lightning';
    }
    state.lastEvent = isCrit
      ? `⚡ CRITICAL ${chosenGuardian.toUpperCase()} STRIKE! -${damage} HP (${state.comboMultiplier}× COMBO)!`
      : `🛡️ RESISTED! ${chosenGuardian.toUpperCase()} GLANCED FOR -${damage} HP & RESET COMBO TO 1× — USE ${wave.weakness === 'lightning' ? 'ANUBIS ⚡' : 'BASTET 🔥'}!`;
  }

  state.lastStrike = {
    guardian: chosenGuardian,
    element: strikeElement,
    isCrit,
    damage,
    strikeUnits,
    bossDefeatedBonus,
    wave: wave.wave,
    bossHpAfter: wave.hp,
  };

  return { state };
}

// ============================================================================
// CLASSIC / 4-CHAMBER TOUR RESOLVER (ENRICHED WITH ALL 5 TACTICAL SYSTEMS)
// Preserves 100% backward compatibility with POST /api/game/bonus/:id/resolve
// ============================================================================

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

  // 1. Multi-Floor Relic Vault (Backward-compatible Floor 1 board + picks + 3-floor metadata)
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

  const maxPicksCap = 4;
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

  // 2. 3-Ring Concentric Crown Chakra Wheel (Outer -> Middle 2x -> Inner Sovereign 5x)
  const wedges = BONUS_CONFIG.wheelWedges || [];
  const RING_META = [
    { ring: 1, name: 'OUTER BRONZE RING',    ringMult: 1, ascendChance: 0.20, curseRespinChance: 0.20 },
    { ring: 2, name: 'MIDDLE SAPPHIRE RING', ringMult: 2, ascendChance: 0.16, curseRespinChance: 0.14 },
    { ring: 3, name: 'INNER SOVEREIGN RING', ringMult: 5, ascendChance: 0.0,  curseRespinChance: 0.0  },
  ];
  const weightedWedges = wedges.map((w, wedgeIndex) => {
    let weight = 18;
    if (w.type === 'upgrade') weight = 4.2;
    else if (w.type === 'jackpot') {
      if (w.jackpotId === 'mini') weight = 1.6;
      else if (w.jackpotId === 'minor') weight = 0.45;
      else if (w.jackpotId === 'major') weight = 0.08;
      else if (w.jackpotId === 'grand') weight = 0.015;
      else weight = 0.5;
    }
    return { w, wedgeIndex, weight };
  });
  let wSpinsLeft = Math.min(Math.max(1, wheelSpins | 0), 3);
  let wheelMult = Math.max(1, startingMultiplier | 0);
  let currentRingIdx = 0;
  let maxRingReached = 1;
  let wheelWinUnits = 0;
  const wheelResults = [];
  while (wSpinsLeft > 0 && wheelResults.length < 5 && weightedWedges.length > 0) {
    wSpinsLeft -= 1;
    const ringInfo = RING_META[currentRingIdx];
    const specialRoll = rng();
    const upgradeWedge = weightedWedges.find((x) => x.w.type === 'upgrade') || weightedWedges[0];

    if (ringInfo.ascendChance > 0 && specialRoll < ringInfo.ascendChance && currentRingIdx < 2) {
      currentRingIdx += 1;
      maxRingReached = Math.max(maxRingReached, currentRingIdx + 1);
      const nextRing = RING_META[currentRingIdx];
      wheelMult = Math.min(6, Math.max(wheelMult, nextRing.ringMult));
      wSpinsLeft += 1;
      wheelResults.push({
        wedgeIndex: upgradeWedge.wedgeIndex,
        label: `ASCEND TO ${nextRing.name}!`,
        type: 'upgrade',
        ring: nextRing.ring,
        ringName: nextRing.name,
        ascended: true,
        curseRespin: false,
        multiplier: wheelMult,
        awardedUnits: 0,
      });
      continue;
    }

    if (ringInfo.curseRespinChance > 0 && specialRoll < ringInfo.ascendChance + ringInfo.curseRespinChance) {
      const chosen = pickWeighted(weightedWedges.filter((x) => x.w.type === 'coins'), rng) || weightedWedges[0];
      const wheelScale = game === 'doors' ? 0.14 : 0.25;
      const awardedUnits = Math.max(1, Math.round(betUnits * (chosen.w.mult || 2) * wheelMult * wheelScale));
      wheelWinUnits += awardedUnits;
      wSpinsLeft += 1;
      wheelResults.push({
        wedgeIndex: chosen.wedgeIndex,
        label: 'CURSE RESPIN SURVIVED!',
        type: 'coins',
        ring: ringInfo.ring,
        ringName: ringInfo.name,
        ascended: false,
        curseRespin: true,
        multiplier: wheelMult,
        awardedUnits,
      });
      continue;
    }

    const chosen = pickWeighted(weightedWedges, rng);
    const { w, wedgeIndex } = chosen;
    let awardedUnits = 0;
    if (w.type === 'upgrade') {
      if (currentRingIdx < 2) {
        currentRingIdx += 1;
        maxRingReached = Math.max(maxRingReached, currentRingIdx + 1);
      }
      wheelMult = Math.min(6, wheelMult * (w.mult || 2));
      wSpinsLeft += 1;
    } else {
      const wheelScale = game === 'doors' ? 0.20 : 0.42;
      awardedUnits = Math.max(1, Math.round(betUnits * (w.mult || 2) * wheelMult * wheelScale));
      wheelWinUnits += awardedUnits;
    }
    wheelResults.push({
      wedgeIndex,
      label: w.label,
      type: w.type,
      ring: RING_META[currentRingIdx].ring,
      ringName: RING_META[currentRingIdx].name,
      ascended: w.type === 'upgrade',
      curseRespin: false,
      multiplier: wheelMult,
      awardedUnits,
    });
  }

  // 3. Stone-Locked Solar Plexus Hold & Win + 4 Tactical Modifier Orbs
  const hs = BONUS_CONFIG.holdSpin || {};
  const coinTable = hs.coinTable || [{ type: 'coins', mult: 1, chance: 1, label: '1x BET' }];
  const locked = Array(15).fill(null);
  // Top row (cells 0..4) starts SEALED IN ANCIENT STONE!
  const stoneSealed = Array.from({ length: 15 }, (_, idx) => idx < 5);
  let lockedCount = 0;
  let hsWinUnits = 0;
  let stoneRowShattered = false;
  const initCount = Math.min(hs.initialCoins || 3, 5);
  const hsScale = game === 'doors' ? 0.11 : 0.17;
  const initialLocked = [];
  // Spawn initial orbs on unlocked Rows 1 & 2 (cells 5..14)
  while (lockedCount < initCount) {
    const idx = 5 + Math.floor(rng() * 10);
    if (locked[idx]) continue;
    const c = pickWeighted(coinTable, rng);
    const units = Math.max(1, Math.round(betUnits * (c.mult || 1) * hsScale));
    locked[idx] = { cellIndex: idx, label: c.label, mult: c.mult, type: c.type, modifier: null, jackpotId: c.jackpotId || null, units };
    initialLocked.push({ ...locked[idx] });
    hsWinUnits += units;
    lockedCount++;
  }

  const adjacentCells = (idx) => {
    const r = Math.floor(idx / 5);
    const col = idx % 5;
    const out = [];
    if (r > 0) out.push((r - 1) * 5 + col);
    if (r < 2) out.push((r + 1) * 5 + col);
    if (col > 0) out.push(r * 5 + (col - 1));
    if (col < 4) out.push(r * 5 + (col + 1));
    return out;
  };

  const holdSpinRounds = [];
  let respins = hs.spins || 3;
  const landChance = 0.068;
  let cursedSandCell = null;

  while (respins > 0 && lockedCount < 15 && holdSpinRounds.length < 30) {
    respins -= 1;
    const landed = [];
    const modifierEvents = [];

    // Clear previous Cursed Sand hazard automatically after 1 respin
    const activeCurse = cursedSandCell;
    cursedSandCell = null;

    for (let i = 0; i < 15; i++) {
      if (locked[i] || stoneSealed[i] || i === activeCurse) continue;
      if (rng() < landChance) {
        const modRoll = rng();
        const c = pickWeighted(coinTable, rng);
        let units = Math.max(1, Math.round(betUnits * (c.mult || 1) * hsScale));
        let modifier = null;
        let label = c.label;
        let type = c.type;

        const sealedLeft = stoneSealed.reduce((acc, s) => acc + (s ? 1 : 0), 0);
        if (sealedLeft > 0 && modRoll < 0.16) {
          modifier = 'hammer';
          label = 'HAMMER ORB';
          type = 'modifier';
          const shattered = [];
          for (let sIdx = 0; sIdx < 5 && shattered.length < 2; sIdx++) {
            if (stoneSealed[sIdx]) {
              stoneSealed[sIdx] = false;
              shattered.push(sIdx);
            }
          }
          if (stoneSealed.every((s) => !s)) stoneRowShattered = true;
          modifierEvents.push({
            type: 'hammer',
            cellIndex: i,
            affectedCells: shattered,
            bonusUnits: 0,
            message: `🔨 HAMMER ORB SHATTERED ${shattered.length} STONE LOCKS ON ROW 1!`,
          });
        } else if (modRoll < 0.28) {
          modifier = 'collector';
          label = 'ANUBIS COLLECTOR';
          type = 'modifier';
          const adj = adjacentCells(i).filter((a) => locked[a]);
          const absorbed = adj.reduce((sum, a) => sum + (locked[a]?.units || 0), 0);
          units += absorbed;
          if (absorbed > 0) {
            modifierEvents.push({
              type: 'collector',
              cellIndex: i,
              affectedCells: adj,
              bonusUnits: absorbed,
              message: `⚡ ANUBIS COLLECTOR ABSORBED ${adj.length} ADJACENT ORBS!`,
            });
          }
        } else if (modRoll < 0.38) {
          modifier = 'multiplier';
          label = 'BASTET 2× SURGE';
          type = 'modifier';
          const candidates = locked
            .map((cell, ci) => (cell && ci !== i ? ci : -1))
            .filter((ci) => ci >= 0);
          const targets = shuffleWithRng(candidates, rng).slice(0, 2);
          let doubledAdd = 0;
          for (const ti of targets) {
            const add = locked[ti].units;
            locked[ti] = { ...locked[ti], units: locked[ti].units + add, boosted: true };
            hsWinUnits += add;
            doubledAdd += add;
          }
          if (targets.length > 0) {
            modifierEvents.push({
              type: 'multiplier',
              cellIndex: i,
              affectedCells: targets,
              bonusUnits: doubledAdd,
              message: `🔥 BASTET MULTIPLIER DOUBLED ${targets.length} LOCKED ORBS!`,
            });
          }
        }

        locked[i] = { cellIndex: i, label, mult: c.mult, type, modifier, jackpotId: c.jackpotId || null, units };
        hsWinUnits += units;
        lockedCount++;
        landed.push({ ...locked[i] });
      }
    }

    // Harsher Stone Lock: shatter all remaining stone locks only once 6+ total orbs are locked (or via Hammer Orbs)!
    if (!stoneRowShattered && lockedCount >= 6) {
      const remaining = [];
      for (let sIdx = 0; sIdx < 5; sIdx++) {
        if (stoneSealed[sIdx]) {
          stoneSealed[sIdx] = false;
          remaining.push(sIdx);
        }
      }
      stoneRowShattered = true;
      if (remaining.length > 0) {
        modifierEvents.push({
          type: 'stone_unlock',
          cellIndex: remaining[0],
          affectedCells: remaining,
          bonusUnits: 0,
          message: '💥 6+ ORBS LOCKED — TOP STONE ROW COMPLETELY SHATTERED!',
        });
      }
    }

    // Harsher Cursed Sand hazard (40% chance on dry respin)
    if (landed.length === 0 && respins > 0 && rng() < 0.40) {
      const empties = [];
      for (let i = 0; i < 15; i++) {
        if (!locked[i] && !stoneSealed[i]) empties.push(i);
      }
      if (empties.length > 2) {
        cursedSandCell = empties[Math.floor(rng() * empties.length)];
        modifierEvents.push({
          type: 'cursed_sand',
          cellIndex: cursedSandCell,
          affectedCells: [cursedSandCell],
          bonusUnits: 0,
          message: '⏳ CURSED SAND SEALED 1 CELL FOR THE NEXT RESPIN!',
        });
      }
    }

    if (landed.length > 0) respins = hs.spins || 3;
    holdSpinRounds.push({
      landed,
      respinsAfter: respins,
      lockedCount,
      stoneSealedAfter: [...stoneSealed],
      stoneRowShattered,
      cursedSandCell,
      modifierEvents,
      updatedBoardUnits: locked.map((c) => (c ? c.units : 0)),
    });
  }

  const fullBoardGrand = lockedCount === 15;
  if (fullBoardGrand) {
    hsWinUnits += Math.round(betUnits * (hs.fullBoardBonusMult || 500));
  }

  // 4. Forked Ascension of Ra (Solar Chariot with Nile/Duat Lanes + Solar Shield)
  const asc = BONUS_CONFIG.ascension || {};
  const nodes = asc.nodes || [2, 3, 5, 8, 15, 30, 50, 100];
  let raWinUnits = 0;
  let shield = true;
  const flights = [];
  const totalFlights = Math.min(Math.max(1, flightsCount | 0), 2);
  for (let f = 0; f < totalFlights; f++) {
    let highestStep = -1;
    let crashed = false;
    let shieldedAt = null;
    const laneHistory = [];
    for (let step = 0; step < ASCENSION_GATES.length; step++) {
      const lane = rng() < 0.42 ? 'duat' : 'nile';
      const gCfg = ASCENSION_GATES[step];
      const cp = lane === 'duat' ? gCfg.duatCrash : gCfg.nileCrash;
      if (rng() < cp) {
        if (shield) {
          shield = false;
          shieldedAt = step;
          highestStep = step;
          laneHistory.push({ gate: step + 1, lane, shielded: true });
          break;
        }
        crashed = true;
        laneHistory.push({ gate: step + 1, lane, crashed: true });
        break;
      }
      highestStep = step;
      laneHistory.push({ gate: step + 1, lane, crashed: false });
      if (step >= 1 && rng() < 0.45) break;
    }
    const flightMult = crashed ? (asc.consolationMult || 1) : (highestStep >= 0 ? nodes[highestStep] : 1);
    const raScale = game === 'doors' ? 0.38 : 0.80;
    const flightUnits = Math.max(1, Math.round(betUnits * flightMult * raScale));
    raWinUnits += flightUnits;
    flights.push({
      flight: f + 1,
      highestStep,
      crashed,
      shieldedAt,
      mult: flightMult,
      units: flightUnits,
      lanes: laneHistory,
    });
  }

  let totalWinUnits;
  if (game === 'vault') totalWinUnits = vaultWinUnits;
  else if (game === 'wheel') totalWinUnits = wheelWinUnits;
  else if (game === 'holdspin') totalWinUnits = hsWinUnits;
  else if (game === 'ascension') totalWinUnits = raWinUnits;
  else totalWinUnits = vaultWinUnits + wheelWinUnits + hsWinUnits + raWinUnits;

  totalWinUnits = clampUnits(totalWinUnits, capUnits);

  const hardClear =
    (game === 'holdspin' && stoneRowShattered) ||
    (game === 'wheel' && maxRingReached >= 3) ||
    (game === 'ascension' && flights.some((fl) => fl.highestStep >= 4)) ||
    (game === 'doors' && (stoneRowShattered || maxRingReached >= 2));

  return {
    type: 'bonus_chamber',
    game,
    totalWinUnits,
    hardClear,
    vault: {
      board: vaultPool.map((p, idx) => ({ idx, kind: p.kind, label: p.label, betMult: p.betMult, jackpotId: p.jackpotId || null })),
      picks: vaultPicks,
      winUnits: vaultWinUnits,
      floorsMeta: VAULT_FLOOR_SPECS,
    },
    wheel: {
      spins: wheelResults,
      maxRingReached,
      winUnits: wheelWinUnits,
    },
    holdspin: {
      stoneRowInitiallySealed: true,
      stoneRowShattered,
      initialLocked,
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
 * Server-authoritative Wrath of the Gods: Celestial Overload (classic resolve + Boss Wave metadata).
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

  const altars = shuffleWithRng(templates.map((t) => ({ ...t })), rng);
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
    bossWaves: OVERLOAD_BOSS_WAVES,
  };
}
