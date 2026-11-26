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
import { resolveFreeSpins, resolveBonusChamber, resolveCelestialOverload } from './bonusEngine.js';

const CLIENT_SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;
const COLS = 5;
const ROWS = 3;
const BONUS_METER_GOAL = 36;
const VIP_XP_PER_LEVEL = 250;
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
  const safeLv = Math.max(1, level | 0);
  const safeXp = Math.max(0, xp | 0);
  const tierName = VIP_TIERS[Math.min(VIP_TIERS.length - 1, safeLv - 1)];
  const inLevel = safeXp % VIP_XP_PER_LEVEL;
  const progressPct = Math.min(100, Math.round((inLevel / VIP_XP_PER_LEVEL) * 100));
  return {
    xp: safeXp,
    level: safeLv,
    tierName,
    nextLevelXp: safeLv * VIP_XP_PER_LEVEL,
    progressPct,
    leveledUp,
    rewardGc,
    rewardSc,
  };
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
  constructor({ db, ledger, accounts, audit = null, missions = null, config }) {
    Object.assign(this, { db, ledger, accounts, audit, missions, config });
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
         VALUES (?,0,1,1,'anubis',0,1,0,0,0,NULL,?)`,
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
        scPlayEnabled: Boolean(this.config.game.scPlayEnabled),
        scAllowed: Boolean(jurisdiction.scAllowed),
        scRestrictedReason: jurisdiction.reason,
        geo: jurisdiction,
        entertainmentOnly: Boolean(this.config.store?.entertainmentOnly),
        balance: this.accounts.balance(userId),
      };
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

      // Server-authoritative progression: Collector Meter, Guardian Charges & VIP XP
      const gs = this._ensureGameState(user.id);
      let nextMeter = Math.min(BONUS_METER_GOAL, (gs.bonus_meter || 0) + (out.meterChargesEarned || 0));
      let nextAnubis = gs.anubis_charge ?? 1;
      let nextBastet = gs.bastet_charge ?? 1;
      let nextGuardian = gs.next_guardian || 'anubis';
      let guardianSide = null;
      let guardianClimax = false;
      let bonusTrigger = null;

      // 1. Guardian charge progression on cascade
      if (out.cascade) {
        if (nextAnubis >= 4 && nextBastet >= 4) {
          guardianClimax = true;
          guardianSide = 'both';
          nextAnubis = 0;
          nextBastet = 0;
          nextGuardian = 'anubis';
        } else {
          let chosen = nextGuardian;
          if (out.cascade.hasAnubisRelic && !out.cascade.hasBastetRelic && nextAnubis < 4) chosen = 'anubis';
          else if (out.cascade.hasBastetRelic && !out.cascade.hasAnubisRelic && nextBastet < 4) chosen = 'bastet';
          else if (chosen === 'anubis' && nextAnubis >= 4) chosen = 'bastet';
          else if (chosen === 'bastet' && nextBastet >= 4) chosen = 'anubis';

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

      const flatGrid = out.grid.flat();
      let wildCount = 0;
      let scepterCount = 0;
      let lotusCount = 0;
      let scarabCount = 0;
      let necklaceCount = 0;
      let eyeCount = 0;
      let ankhCount = 0;
      for (const symId of flatGrid) {
        if (symId === 'wild') wildCount++;
        else if (symId === 'anubis_scepter') scepterCount++;
        else if (symId === 'bastet_lotus') lotusCount++;
        else if (symId === 'scarab') scarabCount++;
        else if (symId === 'necklace') necklaceCount++;
        else if (symId === 'eye') eyeCount++;
        else if (symId === 'ankh') ankhCount++;
      }
      const scarabOrNecklace4Line = out.wins.some((w) => ['scarab', 'necklace'].includes(w.symbolId) && w.matchCount >= 4);
      const eyeOrAnkh4Line = out.wins.some((w) => ['eye', 'ankh'].includes(w.symbolId) && w.matchCount >= 4);
      const neonRoyalWin4 = out.wins.some((w) => ['neon_a', 'neon_k', 'neon_q', 'neon_j', 'neon_10'].includes(w.symbolId) && w.matchCount >= 4);
      const neonRoyalWin5 = out.wins.some((w) => ['neon_a', 'neon_k', 'neon_q', 'neon_j', 'neon_10'].includes(w.symbolId) && w.matchCount >= 5);

      let meterTriggered = false;
      if (out.scatterCount >= 3 || (out.scatterCount >= 2 && wildCount >= 1)) {
        const awardedSpins = out.scatterCount >= 5 ? 15 : out.scatterCount === 4 ? 12 : 10;
        bonusTrigger = createBonus('free_spins', {
          triggerReason:
            out.scatterCount >= 3
              ? `${out.scatterCount}× Solar Bonus Scatters`
              : '2× Solar Bonus Scatters + Royal Wild',
          initialSpins: awardedSpins,
          startingMultiplier: 2,
        });
      } else if (guardianClimax) {
        bonusTrigger = createBonus('guardian_climax', {
          triggerReason: 'Guardian Apex Overcharge Climax',
          initialSpins: 8,
          blacklightSpins: 10,
          initialPicks: 4,
          wheelSpins: 2,
          flightsCount: 2,
          startingMultiplier: 2,
          defaultGame: 'doors',
        });
      } else if (nextMeter >= BONUS_METER_GOAL) {
        meterTriggered = true;
        nextMeter = 0;
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: '36/36 Chakra Collector Full — 4-Chamber Tour',
          initialPicks: 4,
          wheelSpins: 2,
          flightsCount: 2,
          startingMultiplier: 1,
          defaultGame: 'doors',
        });
      } else if (lotusCount >= 2) {
        // Stored under guardian_climax with directMode so existing SQLite CHECK constraints stay 100% compatible
        bonusTrigger = createBonus('guardian_climax', {
          directMode: 'celestial_overload',
          triggerReason: `${lotusCount}× Bastet Lotus Relics — Wrath of the Gods`,
        });
      } else if (scepterCount >= 2) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: `${scepterCount}× Anubis Scepter Relics — 3D Royal Vault`,
          initialPicks: 3,
          wheelSpins: 2,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'vault',
        });
      } else if (wildCount >= 2) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: `${wildCount}× Royal Wilds — 3D Fortune Wheel`,
          initialPicks: 3,
          wheelSpins: 1,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'wheel',
        });
      } else if (scarabOrNecklace4Line || scarabCount >= 5 || necklaceCount >= 5) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: scarabOrNecklace4Line
            ? '4+ Scarab / Collar Payline — Hold & Win Respins'
            : `${Math.max(scarabCount, necklaceCount)}× Sacred Scarab / Collar — Hold & Win Respins`,
          initialPicks: 3,
          wheelSpins: 2,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'holdspin',
        });
      } else if (eyeOrAnkh4Line || eyeCount >= 5 || ankhCount >= 5) {
        bonusTrigger = createBonus('bonus_chamber', {
          triggerReason: eyeOrAnkh4Line
            ? '4+ Eye of Horus / Ankh Payline — Ascension of Ra'
            : '5× Sacred Eye / Ankh — Ascension of Ra',
          initialPicks: 3,
          wheelSpins: 2,
          flightsCount: 1,
          startingMultiplier: 1,
          defaultGame: 'ascension',
        });
      } else if (out.scatterCount === 2 || neonRoyalWin4) {
        // Blacklight Turbo Free Spins (5 or 10 hyper-turbo spins stored safely under `free_spins` row)
        const blacklightSpins = neonRoyalWin5 || (out.scatterCount === 2 && Boolean(out.cascade)) ? 10 : 5;
        bonusTrigger = createBonus('free_spins', {
          directMode: 'blacklight_turbo',
          variant: 'blacklight_turbo',
          turboLocked: true,
          blacklightTheme: true,
          triggerReason:
            out.scatterCount === 2
              ? `2× Solar Scatters — ${blacklightSpins} Blacklight Turbo Free Spins`
              : `${neonRoyalWin5 ? '5' : '4'}× Neon Royal Alignment — ${blacklightSpins} Blacklight Turbo Free Spins`,
          initialSpins: blacklightSpins,
          startingMultiplier: 3,
        });
      }

      // 3. Server-authoritative VIP XP & milestone rewards
      const xpGain = out.winUnits > 0 ? 25 : 10;
      const newXp = (gs.vip_xp || 0) + xpGain;
      const newLevel = Math.floor(newXp / VIP_XP_PER_LEVEL) + 1;
      const leveledUp = newLevel > (gs.vip_level || 1);
      let vipRewardGc = 0;
      let vipRewardScCents = 0;
      if (leveledUp) {
        vipRewardGc = 2500;
        this.ledger.post({
          userId: user.id,
          type: 'VIP_GC',
          currency: 'GC',
          amount: vipRewardGc,
          idempotencyKey: `vip:${user.id}:lv${newLevel}:GC`,
          refType: 'vip',
          refId: `lv${newLevel}`,
        });
        if (!this.config.store?.entertainmentOnly && this.config.game.scPlayEnabled && scAllowed) {
          vipRewardScCents = 25;
          this.ledger.post({
            userId: user.id,
            type: 'VIP_SC',
            currency: 'SC',
            amount: vipRewardScCents,
            unplayedDelta: vipRewardScCents,
            idempotencyKey: `vip:${user.id}:lv${newLevel}:SC`,
            refType: 'vip',
            refId: `lv${newLevel}`,
          });
        }
      }

      this.db.run(
        `UPDATE player_game_state
         SET bonus_meter = ?, anubis_charge = ?, bastet_charge = ?, next_guardian = ?,
             vip_xp = ?, vip_level = ?, total_spins = total_spins + 1, total_wins = total_wins + ?, updated_at = ?
         WHERE user_id = ?`,
        nextMeter, nextAnubis, nextBastet, nextGuardian, newXp, newLevel, out.winUnits > 0 ? 1 : 0, now, user.id
      );

      // 4. Server-authoritative Daily Missions update inside the same transaction
      const missionsView = this.missions
        ? this.missions.recordSpinInTx(user.id, {
            currency,
            winUnits: out.winUnits,
            betUnits: bet,
            bonusTriggered: Boolean(bonusTrigger),
            scAllowed,
          })
        : null;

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

      return {
        sessionId: b.id,
        mode: effectiveMode,
        currency: b.currency,
        totalWin: fmt(payoutUnits),
        result: { ...rawResult, totalWin: fmt(payoutUnits) },
        balance: this.accounts.balance(user.id),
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
    return {
      verifiable: true,
      valid: out.winUnits === r.win && out.stops.every((s, i) => s === stored[i]),
      recomputed: { stops: out.stops, win: out.winUnits },
      serverSeedHash: r.server_seed_hash,
    };
  }
}
