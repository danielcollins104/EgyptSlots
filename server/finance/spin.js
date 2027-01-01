import crypto from 'node:crypto';
import { SlotMathEngine } from '../../src/engine/math/SlotMathEngine.js';
import { spinPhysicalReels } from '../../src/engine/math/ReelStripModel.js';
import {
  SYMBOLS,
  LINE_OPTIONS,
  LINE_BET_TIERS_GC,
  LINE_BET_TIERS_SC,
} from '../../src/config/slotConfig.js';
import { ServerRNG } from '../engine/ServerRNG.js';
import { AppError, bad, conflict, forbidden, newId, nowIso, notFound } from './ledger.js';
import {
  resolveFreeSpins,
  resolveBonusChamber,
  resolveCelestialOverload,
  initTacticalVault,
  publicVaultView,
  stepTacticalVault,
  initTacticalAscension,
  publicAscensionView,
  stepTacticalAscension,
  initTacticalOverload,
  publicOverloadView,
  stepTacticalOverload,
} from './bonusEngine.js';
import {
  SAFETY_NET_CONFIG,
  calculateSpinVipXp,
  levelFromVipXp,
  calculateLevelUpReward,
  buildDynastyVipView,
  getDynastyTierForLevel,
} from '../../src/config/economyConfig.js';

const CLIENT_SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;
const COLS = 5;
const ROWS = 3;
const BONUS_METER_GOAL = 36;

export const LAST_50_BOOST_CONFIG = {
  thresholdGc: SAFETY_NET_CONFIG.thresholdGc,
  bonusGc: SAFETY_NET_CONFIG.baseBonusGc,
  cooldownMs: SAFETY_NET_CONFIG.cooldownMs,
  maxBoostsPerDay: SAFETY_NET_CONFIG.maxBoostsPerDay,
};

export const WIN_STREAK_BONUS_TIERS = [
  { minStreak: 5, label: 'PHARAOH GODLIKE 5×+', gcPct: 0.35, bonusVipXp: 150, cupBonusPoints: 400, bonusShards: 45 },
  { minStreak: 4, label: 'UNSTOPPABLE 4×',      gcPct: 0.28, bonusVipXp: 100, cupBonusPoints: 250, bonusShards: 30 },
  { minStreak: 3, label: 'ON FIRE 3×',          gcPct: 0.18, bonusVipXp: 60,  cupBonusPoints: 150, bonusShards: 20 },
  { minStreak: 2, label: 'HOT ROLL 2×',         gcPct: 0.10, bonusVipXp: 35,  cupBonusPoints: 75,  bonusShards: 12 },
];

export function getWinStreakTier(streak = 0) {
  const n = Math.max(0, Number(streak) | 0);
  if (n < 2) return null;
  for (const tier of WIN_STREAK_BONUS_TIERS) {
    if (n >= tier.minStreak) return tier;
  }
  return null;
}
const VIP_TIERS = [
  'BRONZE INITIATE',
  'SILVER SCARAB',
  'GOLD PHARAOH',
  'EMERALD ANKH',
  'SAPPHIRE GUARDIAN',
  'AMETHYST SOVEREIGN',
  'CELESTIAL EMPEROR',
];

const CASCADE_DROP_POOL = SYMBOLS.filter(
  (s) => s && !s.isExpanding && !s.isBonus && !s.isWild && !s.isGuardianAwakener
);
const CASCADE_DROP_TOTAL_WEIGHT = CASCADE_DROP_POOL.reduce((acc, s) => acc + (s.weight || 1), 0);

function pickCascadeDropId(rng) {
  let r = rng() * CASCADE_DROP_TOTAL_WEIGHT;
  for (const sym of CASCADE_DROP_POOL) {
    r -= sym.weight || 1;
    if (r <= 0) return sym.id;
  }
  return (CASCADE_DROP_POOL[CASCADE_DROP_POOL.length - 1] || { id: 'neon_10' }).id;
}

function normalizeGridIds(grid) {
  return grid.map((col) => col.map((c) => (typeof c === 'string' ? c : c.id)));
}

function vipView(xp, level, leveledUp = false, rewardGc = 0, rewardSc = 0) {
  return buildDynastyVipView(xp, level, leveledUp, rewardGc, rewardSc);
}

/**
 * Pure, deterministic, provably-fair outcome derivation (base spin + expanding wilds + Candy-Crush cascade).
 * Shared by the live spin and the public verifier — zero non-deterministic Math.random().
 */
export function deriveOutcome(engine, { serverSeed, clientSeed, nonce, lines, lineBetUnits }) {
  let cursor = 0;
  const rng = () => ServerRNG.provablyFairFloat(serverSeed, clientSeed, nonce, ++cursor);
  const { stops, grid, peeksAbove, peeksBelow } = spinPhysicalReels(rng);

  const gridIds = normalizeGridIds(grid);
  const expandedCols = [false, false, false, false, false];
  let expandedCount = 0;
  for (let c = 1; c <= 3; c++) {
    const hasPhysicalExpand = gridIds[c].some((id) => id === 'anubis' || id === 'wild_expand');
    if ((hasPhysicalExpand && expandedCount < 2) || (!hasPhysicalExpand && expandedCount === 0 && rng() < 0.0015)) {
      expandedCols[c] = true;
      gridIds[c] = ['anubis', 'anubis', 'anubis'];
      expandedCount++;
    }
  }

  const outcome = engine.evaluateGrid(gridIds, 1, { stops, peeksAbove, peeksBelow }, lines);
  const wins = outcome.winningLines.map((w) => ({
    lineId: w.line?.id,
    lineName: w.line?.name,
    symbolId: w.symbolId,
    symbolName: w.symbolName,
    matchCount: w.matchCount,
    lineWin: w.lineWin,
    lineWinUnits: Math.round(w.lineWin * lineBetUnits),
    multiplier: w.multiplier || 1,
    rows: w.line?.rows,
    cells: w.cells || Array.from({ length: w.matchCount }, (_, c) => [c, w.line.rows[c]]),
    isScatter: false,
  }));

  const scatterWinUnits = outcome.scatterCount >= 3 ? Math.round(outcome.scatterWin * lineBetUnits) : 0;
  const scatterCells = (outcome.scatterPositions || []).map((p) => [p.col, p.row]);
  const lineWinSumUnits = wins.reduce((sum, w) => sum + w.lineWinUnits, 0);
  const baseWinUnits = lineWinSumUnits + scatterWinUnits;

  // Determine whether a Guardian Power-Up + Board Zap + Candy-Crush Cascade occurs
  const awakenerCells = [];
  for (let c = 0; c < COLS; c++) {
    if (expandedCols[c]) continue;
    for (let r = 0; r < ROWS; r++) {
      const id = gridIds[c][r];
      if (id === 'anubis_scepter' || id === 'bastet_lotus') {
        awakenerCells.push([c, r]);
      }
    }
  }

  const hasExpandingWild = expandedCols.some(Boolean);
  const hasLotusMatch = wins.some((w) => w.symbolId === 'bastet_lotus');
  const hasScepterMatch = wins.some((w) => w.symbolId === 'anubis_scepter');
  const hasGuardianAwakener = hasLotusMatch || hasScepterMatch;
  const hasFiveOfAKind = wins.some((w) => w.matchCount >= 5);
  const effectiveBaselineUnits = Math.max(lines * lineBetUnits, 15 * lineBetUnits);
  const isBigBase = baseWinUnits >= effectiveBaselineUnits * 15;
  const isSelectCombination = isBigBase || hasExpandingWild || hasFiveOfAKind || hasGuardianAwakener;
  const shouldCascade = outcome.scatterCount < 3 && (isSelectCombination || awakenerCells.length >= 2);

  let cascade = null;
  let cascadeWinUnits = 0;

  if (shouldCascade) {
    const zapMap = new Map();
    const addZap = ([c, r]) => {
      if (c >= 0 && c < COLS && r >= 0 && r < ROWS && !expandedCols[c]) {
        zapMap.set(`${c},${r}`, [c, r]);
      }
    };
    awakenerCells.forEach(addZap);
    if (isSelectCombination || zapMap.size === 0) {
      for (const key of outcome.winningCells || []) {
        const [c, r] = String(key).split(',').map(Number);
        addZap([c, r]);
      }
    }
    if (zapMap.size === 0) {
      addZap([1, 1]);
      addZap([2, 1]);
      addZap([3, 1]);
    }
    const cellsToZap = Array.from(zapMap.values());
    const explodeSet = new Set(cellsToZap.map(([c, r]) => `${c},${r}`));

    const cascadedGrid = [];
    const rowDropFromByCol = [];
    for (let c = 0; c < COLS; c++) {
      const col = gridIds[c];
      if (expandedCols[c]) {
        cascadedGrid[c] = [...col];
        rowDropFromByCol[c] = [0, 1, 2];
        continue;
      }
      const survivors = [];
      let explodedCount = 0;
      for (let r = 0; r < ROWS; r++) {
        if (explodeSet.has(`${c},${r}`)) explodedCount++;
        else survivors.push({ id: col[r], origRow: r });
      }
      if (explodedCount === 0) {
        cascadedGrid[c] = [...col];
        rowDropFromByCol[c] = [0, 1, 2];
        continue;
      }
      const newTop = [];
      for (let i = 0; i < explodedCount; i++) {
        newTop.push({ id: pickCascadeDropId(rng), origRow: -explodedCount + i });
      }
      const combined = [...newTop, ...survivors];
      cascadedGrid[c] = combined.map((x) => x.id);
      rowDropFromByCol[c] = combined.map((x) => x.origRow);
    }

    const cascadedColsSet = new Set(cellsToZap.map(([c]) => c));
    const initialPaidByLineId = new Map(
      wins.map((w) => [w.lineId, { lineWinUnits: w.lineWinUnits, symbolId: w.symbolId, matchCount: w.matchCount }])
    );
    const cascadeEval = engine.evaluateGrid(cascadedGrid, 1, {}, lines);
    const cascadeWins = [];
    for (const cw of cascadeEval.winningLines || []) {
      const cwCells = cw.cells || Array.from({ length: cw.matchCount }, (_, c) => [c, cw.line.rows[c]]);
      const touchesCascaded = cwCells.some(([c]) => cascadedColsSet.has(c));
      if (!touchesCascaded) continue;
      const prev = initialPaidByLineId.get(cw.line?.id);
      if (prev && cw.symbolId === prev.symbolId && cw.matchCount <= prev.matchCount) continue;
      const grossUnits = Math.round(cw.lineWin * lineBetUnits);
      const deduct = prev && prev.symbolId === cw.symbolId ? prev.lineWinUnits : 0;
      const deltaUnits = Math.max(0, grossUnits - deduct);
      if (deltaUnits <= 0) continue;
      cascadeWinUnits += deltaUnits;
      cascadeWins.push({
        lineId: cw.line?.id,
        lineName: cw.line?.name,
        symbolId: cw.symbolId,
        symbolName: cw.symbolName,
        matchCount: cw.matchCount,
        lineWin: cw.lineWin,
        lineWinUnits: deltaUnits,
        multiplier: cw.multiplier || 1,
        rows: cw.line?.rows,
        cells: cwCells,
        isScatter: false,
      });
    }

    cascade = {
      cellsToZap,
      cascadedGrid,
      rowDropFromByCol,
      wins: cascadeWins,
      winUnits: cascadeWinUnits,
      hasAnubisRelic: hasScepterMatch || cellsToZap.some(([c, r]) => gridIds[c]?.[r] === 'anubis_scepter'),
      hasBastetRelic: hasLotusMatch || cellsToZap.some(([c, r]) => gridIds[c]?.[r] === 'bastet_lotus'),
    };
  }

  const winUnits = baseWinUnits + cascadeWinUnits;

  return {
    stops,
    peeksAbove,
    peeksBelow,
    grid: gridIds,
    expandedCols,
    baseWinUnits,
    cascadeWinUnits,
    winUnits,
    scatterCount: outcome.scatterCount,
    scatterWinUnits,
    scatterCells,
    meterChargesEarned: outcome.meterChargesEarned || 0,
    winCategory: outcome.winCategory || 'none',
    isLDW: Boolean(outcome.isLDW),
    nearMiss: outcome.nearMiss || null,
    wins,
    cascade,
  };
}

/**
 * Server-authoritative slot engine (base game, expanding wilds, cascades, guardian charges,
 * collector meter, VIP XP, provably-fair seeds, and server-issued bonus sessions).
 * Every spin & bonus payout runs atomically inside one SQLite transaction with double-entry ledgering.
 */
export class SpinService {
  constructor({ db, ledger, accounts, audit = null, missions = null, jackpots = null, progression = null, events = null, config }) {
    Object.assign(this, { db, ledger, accounts, audit, missions, jackpots, progression, events, config });
    this.engine = new SlotMathEngine();
    this.lastSpin = new Map();
  }

  _ensureGameState(userId) {
    let gs = this.db.get('SELECT * FROM player_game_state WHERE user_id = ?', userId);
    if (!gs) {
      const now = nowIso();
      this.db.run(
        `INSERT OR IGNORE INTO player_game_state
          (user_id, bonus_meter, anubis_charge, bastet_charge, next_guardian, vip_xp, vip_level, total_spins, total_wins, daily_streak, last_daily_date, updated_at)
         VALUES (?,0,0,0,'anubis',0,1,0,0,0,NULL,?)`,
        userId, now
      );
      gs = this.db.get('SELECT * FROM player_game_state WHERE user_id = ?', userId);
    }
    return gs;
  }

  _activeSeed(userId) {
    let s = this.db.get('SELECT * FROM seeds WHERE user_id = ? AND revealed_at IS NULL ORDER BY epoch DESC LIMIT 1', userId);
    if (!s) {
      const prev = this.db.get('SELECT MAX(epoch) e FROM seeds WHERE user_id = ?', userId).e ?? 0;
      const seed = ServerRNG.generateSeed();
      this.db.run('INSERT INTO seeds (user_id,epoch,server_seed,server_seed_hash) VALUES (?,?,?,?)', userId, prev + 1, seed, ServerRNG.hashSeed(seed));
      s = this.db.get('SELECT * FROM seeds WHERE user_id = ? AND epoch = ?', userId, prev + 1);
    }
    return s;
  }

  commitment(userId) {
    const s = this.db.tx(() => this._activeSeed(userId));
    return { epoch: s.epoch, serverSeedHash: s.server_seed_hash, nextNonce: s.nonce + 1, algorithm: 'HMAC-SHA256(serverSeed, clientSeed:nonce:cursor)' };
  }

  /** Reveals the active server seed (so all its spins become verifiable) and starts a fresh committed seed. */
  rotateSeed(userId) {
    return this.db.tx(() => {
      const s = this._activeSeed(userId);
      this.db.run('UPDATE seeds SET revealed_at = ? WHERE user_id = ? AND epoch = ?', nowIso(), userId, s.epoch);
      const next = this._activeSeed(userId);
      return { revealed: { epoch: s.epoch, serverSeed: s.server_seed, serverSeedHash: s.server_seed_hash, spins: s.nonce }, next: { epoch: next.epoch, serverSeedHash: next.server_seed_hash } };
    });
  }

  /** Returns the player's authoritative game state, active open bonus session (if any), VIP progress, and balance. */
  getGameState(userId, { geo = null } = {}) {
    return this.db.tx(() => {
      const gs = this._ensureGameState(userId);
      const u = this.accounts.getUser(userId);
      const jurisdiction = this.accounts.getJurisdictionStatus(u, geo);
      const openBonus = this.db.get(
        "SELECT * FROM bonus_sessions WHERE user_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1",
        userId
      );
      return {
        bonusMeter: gs.bonus_meter,
        bonusMeterGoal: BONUS_METER_GOAL,
        anubisCharge: gs.anubis_charge,
        bastetCharge: gs.bastet_charge,
        nextGuardian: gs.next_guardian,
        totalSpins: gs.total_spins,
        totalWins: gs.total_wins,
        dailyStreak: gs.daily_streak || 0,
        canClaimDaily: this.accounts.canClaimDaily(userId),
        dailyReward: this.accounts.dailyRewardInfo(u, geo),
        vip: vipView(gs.vip_xp, gs.vip_level),
        activeBonusSession: openBonus ? this._presentBonusSession(openBonus) : null,
        jackpotPools: this.jackpots ? this.jackpots.getPublicState().pools : null,
        scPlayEnabled: Boolean(this.config.game.scPlayEnabled),
        scAllowed: Boolean(jurisdiction.scAllowed),
        scRestrictedReason: jurisdiction.reason,
        geo: jurisdiction,
        entertainmentOnly: Boolean(this.config.store?.entertainmentOnly),
        balance: this.accounts.balance(userId),
      };
    });
  }

  /**
   * Seals both guardians back to Stage 0 (Dormant Stone Statues) when starting a brand new game session.
   * Never alters wallet balances, VIP XP, collector meter, missions, or open bonus sessions.
   */
  resetGuardians(userId) {
    return this.db.tx(() => {
      this._ensureGameState(userId);
      const now = nowIso();
      this.db.run(
        `UPDATE player_game_state
         SET anubis_charge = 0, bastet_charge = 0, next_guardian = 'anubis', updated_at = ?
         WHERE user_id = ?`,
        now,
        userId
      );
      return { anubisCharge: 0, bastetCharge: 0, nextGuardian: 'anubis' };
    });
  }

  _presentBonusSession(b) {
    const isSC = b.currency === 'SC';
    const f = (u) => (isSC ? u / 100 : u);
    const cfg = JSON.parse(b.config_json || '{}');
    return {
      sessionId: b.id,
      spinId: b.spin_id,
      currency: b.currency,
      type: cfg.directMode || b.type,
      chosenMode: b.chosen_mode || null,
      lines: b.lines,
      lineBet: Number(b.line_bet),
      bet: f(b.bet_units),
      status: b.status,
      payout: f(b.payout_units),
      ...cfg,
      createdAt: b.created_at,
      completedAt: b.completed_at || null,
    };
  }

  spin(user, { currency, lines, lineBet, clientSeed, idempotencyKey }, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    if (currency !== 'GC' && currency !== 'SC') throw bad('INVALID_CURRENCY', 'Invalid currency.');
    if (currency === 'SC' && !this.config.game.scPlayEnabled) throw new AppError(503, 'SC_PLAY_DISABLED', 'Sweeps Coin play is not enabled yet.');
    if (currency === 'SC') this.accounts.assertCanPlaySc(user, geo);
    const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey || ''))) throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    if (!LINE_OPTIONS.includes(lines)) throw bad('INVALID_LINES', 'Invalid line count.');
    const tiers = currency === 'SC' ? LINE_BET_TIERS_SC : LINE_BET_TIERS_GC;
    if (typeof lineBet !== 'number' || !tiers.includes(lineBet)) throw bad('INVALID_BET', 'Invalid bet level.');
    const cSeed = clientSeed === undefined || clientSeed === null ? crypto.randomBytes(8).toString('hex') : String(clientSeed);
    if (!CLIENT_SEED_RE.test(cSeed)) throw bad('INVALID_CLIENT_SEED', 'Invalid client seed.');

    const units = currency === 'SC' ? Math.round(lineBet * 100) : lineBet; // cents | coins
    const bet = units * lines;
    this.accounts.assertWithinLossLimits(user.id, currency, bet);
    const isSC = currency === 'SC';
    const fmt = (u) => (isSC ? Number((u / 100).toFixed(2)) : u);

    return this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM spins WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.currency !== currency || dup.lines !== lines || dup.line_bet !== String(lineBet)) throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different parameters.');
        return { ...this._present(dup), replayed: true };
      }
      const nowMs = Date.now();
      if (nowMs - (this.lastSpin.get(user.id) || 0) < this.config.game.minSpinIntervalMs) throw new AppError(429, 'TOO_FAST', 'Please slow down.');
      this.lastSpin.set(user.id, nowMs);

      const seed = this._activeSeed(user.id);
      const nonce = seed.nonce + 1;
      this.db.run('UPDATE seeds SET nonce = ? WHERE user_id = ? AND epoch = ?', nonce, user.id, seed.epoch);
      const spinId = newId('sp');
      const now = nowIso();

      this.ledger.post({
        userId: user.id, type: 'BET', currency, amount: -bet, idempotencyKey: `spin:${spinId}:bet`, refType: 'spin', refId: spinId,
        unplayedDelta: isSC ? -bet : 0, metadata: { lines, lineBet },
      });

      const out = deriveOutcome(this.engine, { serverSeed: seed.server_seed, clientSeed: cSeed, nonce, lines, lineBetUnits: units });
      if (out.winUnits > 0) {
        this.ledger.post({
          userId: user.id, type: 'WIN', currency, amount: out.winUnits, idempotencyKey: `spin:${spinId}:win`, refType: 'spin', refId: spinId,
          metadata: { scatterCount: out.scatterCount, baseWinUnits: out.baseWinUnits, cascadeWinUnits: out.cascadeWinUnits },
        });
      }

      // Server-authoritative 4-Tier Jackpot Engine (exact basis-point accrual + memoryless HMAC-SHA256 draw)
      const jpOutcome = this.jackpots
        ? this.jackpots.processSpinInTx({
            user,
            currency,
            betUnits: bet,
            spinId,
            serverSeed: seed.server_seed,
            clientSeed: cSeed,
            nonce,
            epoch: seed.epoch,
          })
        : { jackpotWin: null, pools: null };
      const jackpotWin = jpOutcome.jackpotWin || null;
      const jackpotPools = jpOutcome.pools || null;

      // Server-authoritative progression: Collector Meter, Guardian Charges & VIP XP
      const gs = this._ensureGameState(user.id);
      const flatGrid = out.grid.flat();
      let wildCount = 0;
      let scepterCount = 0;
      let lotusCount = 0;
      for (const symId of flatGrid) {
        if (symId === 'wild') wildCount++;
        else if (symId === 'anubis_scepter') scepterCount++;
        else if (symId === 'bastet_lotus') lotusCount++;
      }

      // Collector meter charges earned: +1 on 2+ scatters or 2+ wilds on a winning spin (~420 spins to fill 36/36)
      const tunedMeterCharges =
        out.scatterCount >= 2 || (wildCount >= 2 && out.winUnits > 0) ? 1 : 0;
      let nextMeter = Math.min(BONUS_METER_GOAL, (gs.bonus_meter || 0) + tunedMeterCharges);
      let nextAnubis = gs.anubis_charge ?? 0;
      let nextBastet = gs.bastet_charge ?? 0;
      let nextGuardian = gs.next_guardian || 'anubis';
      let guardianSide = null;
      let guardianClimax = false;
      let bonusTrigger = null;
      const nextTotalWins = (gs.total_wins || 0) + (out.winUnits > 0 ? 1 : 0);

      // 1. Guardian charge progression: starts as Dormant Stone Statues (0/4) on every brand new game.
      //    - Stage 0 -> 1 (Theatrical Stone Breakout): Winning spins awaken each dormant stone statue
      //      so players experience the dramatic stone-shatter reveal early in every new game.
      //    - Stage 1 -> 4: Escalates deliberately via high-impact cascades (>= 4x bet) OR every 20th winning spin.
      const hasDormantStatue = nextAnubis === 0 || nextBastet === 0;
      const shouldAwakenFromStone = out.winUnits > 0 && hasDormantStatue;
      const isStrongGuardianCascade = Boolean(out.cascade && out.winUnits >= bet * 4);
      const earnedMilestoneUnlock =
        !out.cascade && out.winUnits > 0 && nextTotalWins % 20 === 0 && (nextAnubis < 4 || nextBastet < 4);

      if (out.cascade && out.winUnits > 0 && nextAnubis >= 4 && nextBastet >= 4) {
        guardianClimax = true;
        guardianSide = 'both';
        nextAnubis = 0;
        nextBastet = 0;
        nextGuardian = 'anubis';
      } else if (shouldAwakenFromStone || isStrongGuardianCascade || earnedMilestoneUnlock) {
        if (nextAnubis < 4 || nextBastet < 4) {
          let chosen = nextGuardian;
          if (hasDormantStatue) {
            // Prioritize awakening sealed stone statues before escalating an already-awakened guardian
            if (nextAnubis === 0 && nextBastet === 0) {
              if ((out.cascade?.hasBastetRelic || lotusCount > 0) && !out.cascade?.hasAnubisRelic && scepterCount === 0) {
                chosen = 'bastet';
              } else if ((out.cascade?.hasAnubisRelic || scepterCount > 0) && !out.cascade?.hasBastetRelic && lotusCount === 0) {
                chosen = 'anubis';
              } else {
                chosen = nextGuardian;
              }
            } else {
              chosen = nextAnubis === 0 ? 'anubis' : 'bastet';
            }
          } else {
            if (out.cascade?.hasAnubisRelic && !out.cascade?.hasBastetRelic && nextAnubis < 4) chosen = 'anubis';
            else if (out.cascade?.hasBastetRelic && !out.cascade?.hasAnubisRelic && nextBastet < 4) chosen = 'bastet';
            else if (chosen === 'anubis' && nextAnubis >= 4) chosen = 'bastet';
            else if (chosen === 'bastet' && nextBastet >= 4) chosen = 'anubis';
          }

          if (chosen === 'anubis') {
            nextAnubis = Math.min(4, nextAnubis + 1);
            nextGuardian = 'bastet';
            guardianSide = 'left';
          } else {
            nextBastet = Math.min(4, nextBastet + 1);
            nextGuardian = 'anubis';
            guardianSide = 'right';
          }
        }
      }

      // 2. Server-issued Bonus Sessions — distinct reel symbol combinations unlock EVERY bonus game
      const createBonus = (type, cfg) => {
        const bId = newId('bon');
        this.db.run(
          `INSERT INTO bonus_sessions (id,user_id,spin_id,currency,type,lines,line_bet,bet_units,status,payout_units,config_json,created_at)
           VALUES (?,?,?,?,?,?,?,?,'open',0,?,?)`,
          bId, user.id, spinId, currency, type, lines, String(lineBet), bet, JSON.stringify(cfg), now
        );
        return this._presentBonusSession(this.db.get('SELECT * FROM bonus_sessions WHERE id = ?', bId));
      };

      const scarabOrNecklace4Line = out.wins.some((w) => ['scarab', 'necklace'].includes(w.symbolId) && w.matchCount >= 4);
      const eyeOrAnkh4Line = out.wins.some((w) => ['eye', 'ankh'].includes(w.symbolId) && w.matchCount >= 4);
      const neonRoyalWin5 = out.wins.some((w) => ['neon_a', 'neon_k', 'neon_q', 'neon_j', 'neon_10'].includes(w.symbolId) && w.matchCount >= 5);

      let meterTriggered = false;
      if (out.scatterCount >= 3) {
        const awardedSpins = out.scatterCount >= 5 ? 15 : out.scatterCount === 4 ? 12 : 10;
        bonusTrigger = createBonus('free_spins', {
          triggerReason: `${out.scatterCount}× Solar Bonus Scatters`,
          initialSpins: awardedSpins,
          startingMultiplier: 2,
        });
      } else if (guardianClimax) {
        bonusTrigger = createBonus('guardian_climax', {
          triggerReason: 'Guardian Apex Overcharge Climax',
          initialSpins: 10,
          blacklightSpins: 10,
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'doors',
        });
      } else if (nextMeter >= BONUS_METER_GOAL) {
        meterTriggered = true;
        nextMeter = 0;
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: '36/36 Chakra Collector Full — 4-Chamber Tour',
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'doors',
        });
      } else if (lotusCount >= 3 && out.winUnits > 0) {
        // Stored under guardian_climax with directMode so existing SQLite CHECK constraints stay 100% compatible
        bonusTrigger = createBonus('guardian_climax', {
          directMode: 'celestial_overload',
          triggerReason: `${lotusCount}× Bastet Lotus Relics — Wrath of the Gods`,
        });
      } else if (scepterCount >= 3 && out.winUnits > 0) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: `${scepterCount}× Anubis Scepter Relics — 3D Royal Vault`,
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'vault',
        });
      } else if (wildCount >= 3 && out.winUnits > 0) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: `${wildCount}× Royal Wilds — 3D Fortune Wheel`,
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'wheel',
        });
      } else if (scarabOrNecklace4Line) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: '4+ Scarab / Collar Payline — Hold & Win Respins',
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'holdspin',
        });
      } else if (eyeOrAnkh4Line) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: '4+ Eye of Horus / Ankh Payline — Ascension of Ra',
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'ascension',
        });
      } else if (neonRoyalWin5 || (out.scatterCount === 2 && out.winUnits > 0 && Boolean(out.cascade))) {
        // Blacklight Turbo Free Spins (5 or 10 hyper-turbo spins stored safely under `free_spins` row)
        const blacklightSpins = neonRoyalWin5 ? 10 : 5;
        bonusTrigger = createBonus('free_spins', {
          directMode: 'blacklight_turbo',
          variant: 'blacklight_turbo',
          turboLocked: true,
          blacklightTheme: true,
          triggerReason:
            out.scatterCount === 2
              ? `2× Solar Scatters — ${blacklightSpins} Blacklight Turbo Free Spins`
              : `5× Neon Royal Alignment — ${blacklightSpins} Blacklight Turbo Free Spins`,
          initialSpins: blacklightSpins,
          startingMultiplier: 3,
        });
      }

      // 3. Server-authoritative Hot-Roll Win Streak (2, 3, 4, 5+ wins in a row) & VIP XP
      let winStreak = 0;
      let streakBonus = null;
      if (out.winUnits > 0) {
        const recentSpins = this.db.all(
          'SELECT win FROM spins WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 6',
          user.id
        );
        let priorConsecutiveWins = 0;
        for (const r of recentSpins) {
          if ((r.win || 0) > 0) priorConsecutiveWins += 1;
          else break;
        }
        winStreak = priorConsecutiveWins + 1;
        const streakTier = getWinStreakTier(winStreak);
        if (streakTier) {
          const streakBonusGc =
            currency === 'GC'
              ? Math.max(25, Math.round(out.winUnits * streakTier.gcPct))
              : 0;
          if (streakBonusGc > 0) {
            this.ledger.post({
              userId: user.id,
              type: 'STREAK_BONUS_GC',
              currency: 'GC',
              amount: streakBonusGc,
              idempotencyKey: `streak:${spinId}:gc`,
              refType: 'win_streak',
              refId: spinId,
              metadata: { winStreak, label: streakTier.label, gcPct: streakTier.gcPct },
            });
          }
          streakBonus = {
            streak: winStreak,
            label: streakTier.label,
            gcBonus: streakBonusGc,
            bonusVipXp: streakTier.bonusVipXp,
            cupBonusPoints: streakTier.cupBonusPoints,
            bonusShards: streakTier.bonusShards,
          };
        }
      }

      // Convex, wager-normalized Dynasty VIP XP prevents 1-line infinite level-up inflation
      // while rewarding sustained play across all 7 Dynasty Tiers.
      const xpGain = calculateSpinVipXp({
        currency,
        betUnits: bet,
        isWin: out.winUnits > 0,
        streakBonusXp: streakBonus?.bonusVipXp || 0,
      });
      const newXp = (gs.vip_xp || 0) + xpGain;
      const derivedLevel = levelFromVipXp(newXp);
      const prevLevel = Math.max(1, gs.vip_level || 1);
      const newLevel = Math.max(prevLevel, derivedLevel);
      const leveledUp = newLevel > prevLevel;
      let vipRewardGc = 0;
      let vipRewardScCents = 0;
      if (leveledUp) {
        const scEligible = Boolean(!this.config.store?.entertainmentOnly && this.config.game.scPlayEnabled && scAllowed);
        for (let lv = prevLevel + 1; lv <= newLevel; lv++) {
          const lvReward = calculateLevelUpReward(lv, { scEligible });
          if (lvReward.gc > 0) {
            const gcKey = `vip:${user.id}:lv${lv}:GC`;
            const alreadyPaidGc = this.db.get('SELECT 1 x FROM ledger WHERE idempotency_key = ? LIMIT 1', gcKey);
            if (!alreadyPaidGc) {
              vipRewardGc += lvReward.gc;
              this.ledger.post({
                userId: user.id,
                type: 'VIP_GC',
                currency: 'GC',
                amount: lvReward.gc,
                idempotencyKey: gcKey,
                refType: 'vip',
                refId: `lv${lv}`,
              });
            }
          }
          if (lvReward.scCents > 0) {
            const scKey = `vip:${user.id}:lv${lv}:SC`;
            const alreadyPaidSc = this.db.get('SELECT 1 x FROM ledger WHERE idempotency_key = ? LIMIT 1', scKey);
            if (!alreadyPaidSc) {
              vipRewardScCents += lvReward.scCents;
              this.ledger.post({
                userId: user.id,
                type: 'VIP_SC',
                currency: 'SC',
                amount: lvReward.scCents,
                unplayedDelta: lvReward.scCents,
                idempotencyKey: scKey,
                refType: 'vip',
                refId: `lv${lv}`,
              });
            }
          }
        }
      }

      this.db.run(
        `UPDATE player_game_state
         SET bonus_meter = ?, anubis_charge = ?, bastet_charge = ?, next_guardian = ?,
             vip_xp = ?, vip_level = ?, total_spins = total_spins + 1, total_wins = total_wins + ?, updated_at = ?
         WHERE user_id = ?`,
        nextMeter, nextAnubis, nextBastet, nextGuardian, newXp, newLevel, out.winUnits > 0 ? 1 : 0, now, user.id
      );

      // 3b. Automatic Last-50 Bonus Boost: when GC balance drops to <= 50, credit +500 GC atomically
      let last50BonusBoost = null;
      if (currency === 'GC') {
        last50BonusBoost = this._applyLast50BonusBoostInTx(user.id, spinId, nowMs);
      }

      // 4. Server-authoritative Daily / Weekly / Story / Royal Pass update inside the same transaction
      const expandedWildCount = (out.expandedCols || []).filter(Boolean).length;
      const guardianStageAdvanced = Boolean(nextAnubis > (gs.anubis_charge ?? 0) || nextBastet > (gs.bastet_charge ?? 0));
      const dynastyTier = getDynastyTierForLevel(newLevel);
      const missionsView = this.missions
        ? this.missions.recordSpinInTx(user.id, {
            currency,
            winUnits: out.winUnits,
            betUnits: bet,
            bonusTriggered: Boolean(bonusTrigger),
            scAllowed,
            winStreak,
            expandedWildCount,
            guardianStageAdvanced,
            anubisCharge: nextAnubis,
            bastetCharge: nextBastet,
            dualApex: guardianClimax || (nextAnubis >= 4 && nextBastet >= 4),
            passXpBonusPct: dynastyTier.passXpBonusPct,
          })
        : null;

      // 4b. Unified Achievements, Server-Synced Relic Album & Active Events progress (zero RNG impact)
      if (this.progression) {
        this.progression.recordAchievementMetric(user.id, 'lifetime_spins', 1, { mode: 'inc' });
        if (out.winUnits > bet) {
          this.progression.recordAchievementMetric(user.id, 'lifetime_net_wins', 1, { mode: 'inc' });
        }
        this.progression.recordSpinCollectionInTx(user.id, {
          isNetWin: out.winUnits > bet,
          bonusTriggered: Boolean(bonusTrigger),
          winMultiplier: bet > 0 ? out.winUnits / bet : 0,
          didExpand: expandedWildCount > 0,
          winStreak,
          guardianStageMax: Math.max(nextAnubis, nextBastet),
        });
      }
      if (this.events) {
        this.events.recordSpinProgressInTx(user.id, {
          winMultiplier: bet > 0 ? out.winUnits / bet : 0,
          bonusTriggered: Boolean(bonusTrigger),
        });
      }

      const serializedCascade = out.cascade
        ? {
            cellsToZap: out.cascade.cellsToZap,
            cascadedGrid: out.cascade.cascadedGrid,
            rowDropFromByCol: out.cascade.rowDropFromByCol,
            wins: out.cascade.wins.map((w) => ({ ...w, win: fmt(w.lineWinUnits) })),
            win: fmt(out.cascade.winUnits),
            guardianSide,
            wasClimaxStrike: guardianClimax,
          }
        : null;

      const resultPayload = {
        grid: out.grid,
        expandedCols: out.expandedCols,
        wins: out.wins.map((w) => ({ ...w, win: fmt(w.lineWinUnits) })),
        baseWin: fmt(out.baseWinUnits),
        cascadeWin: fmt(out.cascadeWinUnits),
        scatterCount: out.scatterCount,
        scatterWin: fmt(out.scatterWinUnits),
        scatterCells: out.scatterCells,
        meterChargesEarned: out.meterChargesEarned,
        meterTriggered,
        winCategory: out.winCategory,
        isLDW: out.isLDW,
        nearMiss: out.nearMiss,
        cascade: serializedCascade,
        bonusTrigger,
        gameState: {
          bonusMeter: nextMeter,
          bonusMeterGoal: BONUS_METER_GOAL,
          anubisCharge: nextAnubis,
          bastetCharge: nextBastet,
          nextGuardian,
        },
        vip: vipView(newXp, newLevel, leveledUp, vipRewardGc, vipRewardScCents / 100),
        missions: missionsView,
        winStreak,
        streakBonus,
        last50BonusBoost,
        isJackpot: Boolean(jackpotWin),
        jackpotTier: jackpotWin?.tierId || null,
        jackpotWin,
        jackpotPools,
      };

      const row = {
        id: spinId, user_id: user.id, currency, lines, line_bet: String(lineBet), bet, win: out.winUnits, epoch: seed.epoch, nonce,
        client_seed: cSeed, server_seed_hash: seed.server_seed_hash, stops: JSON.stringify(out.stops),
        result: JSON.stringify(resultPayload), idempotency_key: idempotencyKey, created_at: now,
      };
      this.db.run(
        'INSERT INTO spins (id,user_id,currency,lines,line_bet,bet,win,epoch,nonce,client_seed,server_seed_hash,stops,result,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        ...Object.values(row)
      );
      return { ...this._present(row), replayed: false };
    });
  }

  /**
   * Internal helper executed inside a DB transaction: if the player's GC wallet is at or below
   * `LAST_50_BOOST_CONFIG.thresholdGc` (50 GC), outside cooldown, and within the daily safety-net
   * cap (`maxBoostsPerDay = 6`), atomically posts a free Dynasty-scaled GC boost to the ledger.
   */
  _applyLast50BonusBoostInTx(userId, triggerRefId, nowMs = Date.now()) {
    const thresholdGc = this.config?.game?.last50BoostThresholdGc ?? LAST_50_BOOST_CONFIG.thresholdGc;
    const gs = this.db.get('SELECT vip_level FROM player_game_state WHERE user_id = ?', userId);
    const tierBoost = getDynastyTierForLevel(gs?.vip_level || 1).safetyNetBoostGc;
    const bonusGc = this.config?.game?.last50BoostBonusGc ?? tierBoost ?? LAST_50_BOOST_CONFIG.bonusGc;
    const cooldownMs = this.config?.game?.last50BoostCooldownMs ?? LAST_50_BOOST_CONFIG.cooldownMs;
    const maxBoostsPerDay = this.config?.game?.last50BoostMaxPerDay ?? LAST_50_BOOST_CONFIG.maxBoostsPerDay;

    const currentGc = this.accounts.balance(userId).gc;
    if (currentGc > thresholdGc) return null;

    const todayPrefix = new Date(nowMs).toISOString().slice(0, 10);
    const usedTodayRow = this.db.get(
      "SELECT COUNT(*) n FROM ledger WHERE user_id = ? AND type = 'BONUS_BOOST_GC' AND created_at >= ?",
      userId,
      `${todayPrefix}T00:00:00.000Z`
    );
    const usedToday = Number(usedTodayRow?.n || 0);
    if (maxBoostsPerDay > 0 && usedToday >= maxBoostsPerDay) {
      return {
        triggered: false,
        dailyCapReached: true,
        boostsRemainingToday: 0,
        maxBoostsPerDay,
        thresholdGc,
      };
    }

    const lastRow = this.db.get(
      "SELECT created_at FROM ledger WHERE user_id = ? AND type = 'BONUS_BOOST_GC' ORDER BY seq DESC LIMIT 1",
      userId
    );
    if (lastRow?.created_at && cooldownMs > 0) {
      const elapsed = nowMs - Date.parse(lastRow.created_at);
      if (Number.isFinite(elapsed) && elapsed < cooldownMs) {
        return {
          triggered: false,
          cooldownRemainingMs: Math.max(0, cooldownMs - elapsed),
          boostsRemainingToday: Math.max(0, maxBoostsPerDay - usedToday),
          maxBoostsPerDay,
          thresholdGc,
        };
      }
    }

    this.ledger.post({
      userId,
      type: 'BONUS_BOOST_GC',
      currency: 'GC',
      amount: bonusGc,
      idempotencyKey: `last50boost:${triggerRefId}`,
      refType: 'last50_boost',
      refId: triggerRefId,
      metadata: { thresholdGc, balanceBefore: currentGc, usedToday: usedToday + 1, maxBoostsPerDay },
    });

    return {
      triggered: true,
      amountGc: bonusGc,
      thresholdGc,
      balanceBefore: currentGc,
      balanceAfter: currentGc + bonusGc,
      boostsRemainingToday: Math.max(0, maxBoostsPerDay - (usedToday + 1)),
      maxBoostsPerDay,
      label: `LAST-50 BONUS BOOST (+${bonusGc.toLocaleString()} GC)`,
    };
  }

  /**
   * Manual / pre-spin Last-50 Bonus Boost claim endpoint for players already sitting at <= 50 GC.
   */
  claimLast50Boost(user, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    return this.db.tx(() => {
      const currentGc = this.accounts.balance(user.id).gc;
      const thresholdGc = this.config?.game?.last50BoostThresholdGc ?? LAST_50_BOOST_CONFIG.thresholdGc;
      if (currentGc > thresholdGc) {
        throw bad(
          'NOT_ELIGIBLE',
          `Last-50 Bonus Boost activates when you are down to ${thresholdGc} Gold Coins or fewer.`
        );
      }
      const refId = newId('bst');
      const res = this._applyLast50BonusBoostInTx(user.id, refId, Date.now());
      if (!res?.triggered) {
        if (res?.dailyCapReached) {
          throw new AppError(
            429,
            'BOOST_DAILY_LIMIT',
            `Daily safety-net limit reached (${res.maxBoostsPerDay} boosts/day). Claim your Daily Bonus or return tomorrow!`
          );
        }
        const waitSec = Math.max(1, Math.ceil((res?.cooldownRemainingMs || 1000) / 1000));
        throw new AppError(429, 'BOOST_COOLDOWN', `Last-50 Bonus Boost recharges in ${waitSec}s.`);
      }
      return {
        boosted: true,
        boost: res,
        balance: this.accounts.balance(user.id),
      };
    });
  }

  /**
   * Resolves a server-issued bonus session atomically using CSPRNG and posts the verified
   * BONUS_WIN to the double-entry ledger. Idempotent: re-calling returns the already-computed
   * result without double-crediting. Never accepts win amounts or outcomes from the client.
   */
  resolveBonus(user, sessionId, { mode = null, game = 'doors' } = {}, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    if (!sessionId || typeof sessionId !== 'string') throw bad('INVALID_SESSION', 'Bonus session id is required.');

    return this.db.tx(() => {
      const b = this.db.get('SELECT * FROM bonus_sessions WHERE id = ? AND user_id = ?', sessionId, user.id);
      if (!b) throw notFound('NOT_FOUND', 'Bonus session not found.');
      if (b.currency === 'SC') {
        if (!this.config.game.scPlayEnabled) throw new AppError(503, 'SC_PLAY_DISABLED', 'Sweeps Coin play is not enabled yet.');
        this.accounts.assertCanPlaySc(user, geo);
      }
      const isSC = b.currency === 'SC';
      const fmt = (u) => (isSC ? Number((u / 100).toFixed(2)) : u);

      if (b.status === 'completed') {
        const stored = JSON.parse(b.result_json || '{}');
        return {
          sessionId: b.id,
          mode: b.chosen_mode || b.type,
          currency: b.currency,
          totalWin: fmt(b.payout_units),
          result: stored,
          balance: this.accounts.balance(user.id),
          replayed: true,
        };
      }

      const cfg = JSON.parse(b.config_json || '{}');
      let effectiveMode = b.type;
      if (b.type === 'guardian_climax') {
        if (cfg.directMode === 'celestial_overload') {
          if (mode && mode !== 'celestial_overload') {
            throw bad('MODE_MISMATCH', 'Requested bonus mode does not match this bonus session.');
          }
          effectiveMode = 'celestial_overload';
        } else {
          const allowed = ['free_spins', 'blacklight_turbo', 'bonus_chamber', 'celestial_overload'];
          effectiveMode = allowed.includes(mode) ? mode : 'free_spins';
        }
      } else if (b.type === 'free_spins' && cfg.directMode === 'blacklight_turbo') {
        if (mode && mode !== 'blacklight_turbo' && mode !== 'free_spins') {
          throw bad('MODE_MISMATCH', 'Requested bonus mode does not match this bonus session.');
        }
        effectiveMode = 'blacklight_turbo';
      } else if (mode && mode !== b.type) {
        throw bad('MODE_MISMATCH', 'Requested bonus mode does not match this bonus session.');
      }

      const lineBetNum = Number(b.line_bet);
      const lineBetUnits = isSC ? Math.round(lineBetNum * 100) : Math.round(lineBetNum);
      const seed = ServerRNG.generateSeed();
      let rawResult;

      if (effectiveMode === 'free_spins' || effectiveMode === 'blacklight_turbo') {
        const isBlacklight = effectiveMode === 'blacklight_turbo';
        rawResult = resolveFreeSpins({
          betUnits: b.bet_units,
          lines: b.lines,
          lineBetUnits,
          initialSpins: isBlacklight
            ? (b.type === 'guardian_climax' ? (cfg.blacklightSpins || 10) : (cfg.initialSpins || 5))
            : (cfg.initialSpins || 10),
          startingMultiplier: isBlacklight ? (cfg.startingMultiplier || 3) : (cfg.startingMultiplier || 2),
          variant: isBlacklight ? 'blacklight_turbo' : 'solar',
          turboLocked: isBlacklight,
          blacklightTheme: isBlacklight,
          seed,
        });
      } else if (effectiveMode === 'celestial_overload') {
        rawResult = resolveCelestialOverload({
          betUnits: b.bet_units,
          seed,
        });
      } else {
        const allowedGames = ['doors', 'vault', 'wheel', 'holdspin', 'ascension'];
        const chosenGame = allowedGames.includes(game) ? game : (cfg.defaultGame || 'doors');
        rawResult = resolveBonusChamber({
          betUnits: b.bet_units,
          initialPicks: cfg.initialPicks || 3,
          wheelSpins: cfg.wheelSpins || 2,
          flightsCount: cfg.flightsCount || (chosenGame === 'doors' ? 2 : 1),
          startingMultiplier: cfg.startingMultiplier || 1,
          game: chosenGame,
          seed,
        });
      }

      const payoutUnits = Math.max(0, Math.round(rawResult.totalWinUnits || 0));
      const now = nowIso();
      const upd = this.db.run(
        `UPDATE bonus_sessions SET status = 'completed', chosen_mode = ?, payout_units = ?, result_json = ?, completed_at = ?
         WHERE id = ? AND user_id = ? AND status = 'open'`,
        effectiveMode, payoutUnits, JSON.stringify({ ...rawResult, totalWin: fmt(payoutUnits) }), now, b.id, user.id
      );
      if (upd.changes !== 1) throw conflict('ALREADY_RESOLVED', 'Bonus session was already completed.');

      if (payoutUnits > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'BONUS_WIN',
          currency: b.currency,
          amount: payoutUnits,
          idempotencyKey: `bonus:${b.id}:win`,
          refType: 'bonus_session',
          refId: b.id,
          metadata: { spinId: b.spin_id, mode: effectiveMode },
        });
      }

      this.audit?.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'BONUS_RESOLVED',
        targetType: 'bonus_session',
        targetId: b.id,
        details: { mode: effectiveMode, currency: b.currency, payoutUnits },
      });

      const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
      const missionsView = this.missions
        ? this.missions.recordBonusCompletionInTx(user.id, {
            hardClear: Boolean(rawResult.hardClear),
            overloadBossCleared: effectiveMode === 'celestial_overload',
            winRatio: b.bet_units > 0 ? payoutUnits / b.bet_units : 0,
            scAllowed,
          })
        : null;
      this.progression?.recordAchievementMetric(user.id, 'lifetime_bonuses', 1, { mode: 'inc' });

      return {
        sessionId: b.id,
        mode: effectiveMode,
        currency: b.currency,
        totalWin: fmt(payoutUnits),
        result: { ...rawResult, totalWin: fmt(payoutUnits) },
        balance: this.accounts.balance(user.id),
        missions: missionsView,
        replayed: false,
      };
    });
  }

  /**
   * Server-authoritative interactive tactical bonus step handler.
   * Supports multi-step player agency for:
   *   - `vault`: 3-Floor Push-Your-Luck Relic Vault (pick / bank / descend / use_shield / accept_curse)
   *   - `ascension`: Forked Ascension of Ra (climb nile|duat + Solar/Ankh Shield / cashout)
   *   - `celestial_overload`: Elemental Boss Waves 1-3 + Wave 4 Apex Overdrive (strike anubis|bastet)
   *
   * Never leaks hidden tile/trap/RNG state to the client; settles atomically on completion
   * via double-entry `BONUS_WIN` ledgering.
   */
  stepBonus(user, sessionId, payload = {}, { geo = null } = {}) {
    this.accounts.assertCanPlay(user, { currency: 'GC', geo });
    if (!sessionId || typeof sessionId !== 'string') throw bad('INVALID_SESSION', 'Bonus session id is required.');

    return this.db.tx(() => {
      const b = this.db.get('SELECT * FROM bonus_sessions WHERE id = ? AND user_id = ?', sessionId, user.id);
      if (!b) throw notFound('NOT_FOUND', 'Bonus session not found.');
      if (b.currency === 'SC') {
        if (!this.config.game.scPlayEnabled) throw new AppError(503, 'SC_PLAY_DISABLED', 'Sweeps Coin play is not enabled yet.');
        this.accounts.assertCanPlaySc(user, geo);
      }
      const isSC = b.currency === 'SC';
      const fmt = (u) => (isSC ? Number((u / 100).toFixed(2)) : u);
      const scAllowed = this.accounts.getJurisdictionStatus(user, geo).scAllowed;
      const cfg = JSON.parse(b.config_json || '{}');

      const requestedGame = payload.game || cfg.tacticalState?.mode || cfg.directMode || cfg.defaultGame || (b.type === 'guardian_climax' ? 'celestial_overload' : 'vault');
      if (!['vault', 'ascension', 'celestial_overload'].includes(requestedGame)) {
        throw bad('UNSUPPORTED_TACTICAL_MODE', 'Interactive tactical mode is supported for vault, ascension, and celestial_overload.');
      }

      if (b.status === 'completed') {
        const stored = JSON.parse(b.result_json || '{}');
        const shields = this.missions ? this.missions.getAnkhShields(user.id) : 0;
        const pub = stored.tacticalPublic || (
          requestedGame === 'vault' && cfg.tacticalState ? publicVaultView(cfg.tacticalState, shields)
            : requestedGame === 'ascension' && cfg.tacticalState ? publicAscensionView(cfg.tacticalState, shields)
            : cfg.tacticalState ? publicOverloadView(cfg.tacticalState) : stored
        );
        return {
          sessionId: b.id,
          mode: b.chosen_mode || requestedGame,
          currency: b.currency,
          completed: true,
          totalWin: fmt(b.payout_units),
          state: pub,
          balance: this.accounts.balance(user.id),
          replayed: true,
        };
      }

      // Initialize hidden CSPRNG tactical state on first call
      if (!cfg.tacticalState) {
        const seed = ServerRNG.generateSeed();
        if (requestedGame === 'vault') {
          cfg.tacticalState = initTacticalVault({ betUnits: b.bet_units, seed });
        } else if (requestedGame === 'ascension') {
          cfg.tacticalState = initTacticalAscension({ betUnits: b.bet_units, seed });
        } else {
          cfg.tacticalState = initTacticalOverload({ betUnits: b.bet_units, seed });
        }
      }

      const tState = cfg.tacticalState;
      const action = payload.action || 'init';
      let shieldsBefore = this.missions ? this.missions.getAnkhShields(user.id) : 0;

      if (action !== 'init') {
        let stepRes;
        if (tState.mode === 'vault') {
          stepRes = stepTacticalVault(tState, payload, { hasAnkhShield: shieldsBefore > 0 });
        } else if (tState.mode === 'ascension') {
          stepRes = stepTacticalAscension(tState, payload, { hasAnkhShield: shieldsBefore > 0 });
        } else {
          stepRes = stepTacticalOverload(tState, payload);
        }
        if (stepRes?.error) {
          throw bad(stepRes.error, `Tactical bonus action rejected: ${stepRes.error}`);
        }
        if (stepRes?.consumedShield && this.missions) {
          this.missions.consumeAnkhShieldInTx(user.id);
          shieldsBefore = Math.max(0, shieldsBefore - 1);
        }
      }

      const publicView =
        tState.mode === 'vault'
          ? publicVaultView(tState, shieldsBefore)
          : tState.mode === 'ascension'
          ? publicAscensionView(tState, shieldsBefore)
          : publicOverloadView(tState);

      if (!tState.completed) {
        this.db.run(
          'UPDATE bonus_sessions SET config_json = ? WHERE id = ? AND user_id = ? AND status = \'open\'',
          JSON.stringify(cfg), b.id, user.id
        );
        return {
          sessionId: b.id,
          mode: tState.mode,
          currency: b.currency,
          completed: false,
          totalWin: fmt(publicView.totalWinUnits || 0),
          state: publicView,
          balance: this.accounts.balance(user.id),
          replayed: false,
        };
      }

      // Final settlement: atomically mark completed & credit BONUS_WIN via double-entry ledger
      const payoutUnits = Math.max(0, Math.round(publicView.totalWinUnits || 0));
      const now = nowIso();
      const chosenMode = tState.mode === 'celestial_overload' ? 'celestial_overload' : 'bonus_chamber';
      const finalResult = {
        type: chosenMode,
        game: tState.mode,
        tactical: true,
        tacticalPublic: publicView,
        totalWinUnits: payoutUnits,
        totalWin: fmt(payoutUnits),
        hardClear: Boolean(tState.hardClear),
      };
      const upd = this.db.run(
        `UPDATE bonus_sessions SET status = 'completed', chosen_mode = ?, payout_units = ?, config_json = ?, result_json = ?, completed_at = ?
         WHERE id = ? AND user_id = ? AND status = 'open'`,
        chosenMode, payoutUnits, JSON.stringify(cfg), JSON.stringify(finalResult), now, b.id, user.id
      );
      if (upd.changes !== 1) throw conflict('ALREADY_RESOLVED', 'Bonus session was already completed.');

      if (payoutUnits > 0) {
        this.ledger.post({
          userId: user.id,
          type: 'BONUS_WIN',
          currency: b.currency,
          amount: payoutUnits,
          idempotencyKey: `bonus:${b.id}:win`,
          refType: 'bonus_session',
          refId: b.id,
          metadata: { spinId: b.spin_id, mode: tState.mode, tactical: true },
        });
      }

      const missionsView = this.missions
        ? this.missions.recordBonusCompletionInTx(user.id, {
            hardClear: Boolean(tState.hardClear),
            overloadBossCleared: Boolean(tState.overloadBossCleared),
            vaultFloor3Cleared: Boolean(tState.vaultFloor3Cleared),
            ascensionGate6Cleared: Boolean(tState.ascensionGate6Cleared),
            winRatio: b.bet_units > 0 ? payoutUnits / b.bet_units : 0,
            scAllowed,
          })
        : null;
      this.progression?.recordAchievementMetric(user.id, 'lifetime_bonuses', 1, { mode: 'inc' });

      this.audit?.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'BONUS_RESOLVED',
        targetType: 'bonus_session',
        targetId: b.id,
        details: { mode: tState.mode, tactical: true, currency: b.currency, payoutUnits, hardClear: Boolean(tState.hardClear) },
      });

      return {
        sessionId: b.id,
        mode: tState.mode,
        currency: b.currency,
        completed: true,
        totalWin: fmt(payoutUnits),
        state: publicView,
        balance: this.accounts.balance(user.id),
        missions: missionsView,
        replayed: false,
      };
    });
  }

  _present(r) {
    const isSC = r.currency === 'SC';
    const f = (u) => (isSC ? Number((u / 100).toFixed(2)) : u);
    const w = this.ledger.getWallet(r.user_id);
    const result = JSON.parse(r.result);
    return {
      spinId: r.id,
      currency: r.currency,
      lines: r.lines,
      lineBet: Number(r.line_bet),
      bet: f(r.bet),
      win: f(r.win),
      baseWin: result.baseWin ?? f(r.win),
      cascadeWin: result.cascadeWin ?? 0,
      grid: result.grid,
      expandedCols: result.expandedCols || [false, false, false, false, false],
      wins: result.wins,
      scatterCount: result.scatterCount,
      scatterWin: result.scatterWin ?? 0,
      scatterCells: result.scatterCells || [],
      meterChargesEarned: result.meterChargesEarned ?? 0,
      meterTriggered: Boolean(result.meterTriggered),
      winCategory: result.winCategory || 'none',
      isLDW: Boolean(result.isLDW),
      nearMiss: result.nearMiss || null,
      cascade: result.cascade || null,
      bonusTrigger: result.bonusTrigger || null,
      gameState: result.gameState || null,
      vip: result.vip || null,
      missions: result.missions || null,
      winStreak: Number(result.winStreak || 0),
      streakBonus: result.streakBonus || null,
      last50BonusBoost: result.last50BonusBoost || null,
      isJackpot: Boolean(result.isJackpot || result.jackpotWin),
      jackpotTier: result.jackpotTier || result.jackpotWin?.tierId || null,
      jackpotWin: result.jackpotWin || null,
      jackpotPools: result.jackpotPools || null,
      stops: JSON.parse(r.stops),
      fairness: { epoch: r.epoch, nonce: r.nonce, clientSeed: r.client_seed, serverSeedHash: r.server_seed_hash },
      balance: {
        gc: w.gc,
        sc: w.sc / 100,
        scOnHold: w.sc_hold / 100,
        scUnplayed: w.sc_unplayed / 100,
        scRedeemable: Math.max(0, w.sc - w.sc_unplayed) / 100,
      },
      createdAt: r.created_at,
    };
  }

  history(userId, limit = 50) {
    return this.db.all('SELECT * FROM spins WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, Math.min(limit | 0 || 50, 200))
      .map((r) => ({
        spinId: r.id,
        currency: r.currency,
        lines: r.lines,
        lineBet: Number(r.line_bet),
        bet: r.currency === 'SC' ? r.bet / 100 : r.bet,
        win: r.currency === 'SC' ? r.win / 100 : r.win,
        stops: JSON.parse(r.stops),
        clientSeed: r.client_seed,
        serverSeedHash: r.server_seed_hash,
        nonce: r.nonce,
        epoch: r.epoch,
        createdAt: r.created_at,
      }));
  }

  /** Re-derives a past spin once its server seed has been revealed by rotation. */
  verifySpin(userId, spinId) {
    const r = this.db.get('SELECT * FROM spins WHERE id = ? AND user_id = ?', spinId, userId);
    if (!r) throw notFound('NOT_FOUND', 'Spin not found.');
    const seed = this.db.get('SELECT * FROM seeds WHERE user_id = ? AND epoch = ?', userId, r.epoch);
    if (!seed.revealed_at) return { verifiable: false, reason: 'Rotate your seed to reveal the server seed for this spin.' };
    if (ServerRNG.hashSeed(seed.server_seed) !== r.server_seed_hash) return { verifiable: true, valid: false, reason: 'seed hash mismatch' };
    const units = r.currency === 'SC' ? Math.round(Number(r.line_bet) * 100) : Number(r.line_bet);
    const out = deriveOutcome(this.engine, { serverSeed: seed.server_seed, clientSeed: r.client_seed, nonce: r.nonce, lines: r.lines, lineBetUnits: units });
    const stored = JSON.parse(r.stops);
    const storedResult = JSON.parse(r.result || '{}');
    const jackpotVerification = this.jackpots
      ? this.jackpots.verifyJackpotDraw({
          serverSeed: seed.server_seed,
          clientSeed: r.client_seed,
          nonce: r.nonce,
          currency: r.currency,
          betUnits: r.bet,
        })
      : null;
    const jackpotMatches = jackpotVerification
      ? (jackpotVerification.tierId || null) === (storedResult.jackpotTier || null)
      : true;
    return {
      verifiable: true,
      valid: out.winUnits === r.win && out.stops.every((s, i) => s === stored[i]) && jackpotMatches,
      recomputed: { stops: out.stops, win: out.winUnits, jackpot: jackpotVerification },
      serverSeedHash: r.server_seed_hash,
    };
  }
}
