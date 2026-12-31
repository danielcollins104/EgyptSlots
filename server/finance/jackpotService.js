import crypto from 'node:crypto';
import {
  JACKPOT_CONFIG_VERSION,
  JACKPOT_TIERS,
  JACKPOT_RNG_CURSOR,
  JACKPOT_REFERENCE_BET_UNITS,
  SUB_UNIT_SCALE,
  analyzeJackpotConfig,
  analyzeJackpotTier,
  evaluateJackpotDraw,
  getTierCapUnits,
  getTierSeedUnits,
  getTierSpinProbability,
  maskWinnerAlias,
} from '../../src/config/jackpotConfig.js';
import { ServerRNG } from '../engine/ServerRNG.js';
import { newId, nowIso } from './ledger.js';

function makeConfirmationCode() {
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `JP-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function unitsToDisplay(units, currency) {
  return currency === 'SC' ? Number((units / 100).toFixed(2)) : Math.round(units);
}

/**
 * Server-Authoritative 4-Tier Jackpot Engine (`JackpotService`).
 *
 * Manages live progressive pools (Major, Grand) and fixed bet-multiplier jackpots (Mini, Minor)
 * inside the same atomic SQLite transaction as `SpinService.spin()`.
 *
 * Guarantees:
 *   1. Strictly memoryless, provably-fair RNG via HMAC-SHA256 cursor 9001 (isolated from reel stops).
 *   2. Exact integer basis-point sub-unit accounting (`SUB_UNIT_SCALE = 10,000`) — zero rounding drift.
 *   3. Bet-invariant theoretical RTP (4.00%) across every valid wager level via proportional progressive odds.
 *   4. Immutable append-only `jackpot_wins` confirmation receipts + double-entry `JACKPOT_WIN` ledgering.
 *   5. Overflow above hard exposure caps routes 100% into the tier's player overflow reservoir and rolls
 *      forward ON TOP OF the fresh house-funded seed on the next hit (zero house recapture; exact 4.0000% RTP).
 */
export class JackpotService {
  constructor({ db, ledger, audit = null, config }) {
    Object.assign(this, { db, ledger, audit, config });
    this.tiers = JACKPOT_TIERS;
  }

  /** Ensures all 4 tier rows exist for the given currency (`GC` or `SC`). Must run inside a transaction. */
  ensurePoolsInTx(currency) {
    const now = nowIso();
    for (const tier of this.tiers) {
      const seedUnits = getTierSeedUnits(tier, currency);
      const capUnits = getTierCapUnits(tier, currency);
      const seedSub = seedUnits * SUB_UNIT_SCALE;
      const capSub = capUnits !== null ? capUnits * SUB_UNIT_SCALE : null;
      this.db.run(
        `INSERT OR IGNORE INTO jackpot_pools
          (currency, tier_id, tier_type, seed_sub_units, pool_sub_units, reserve_sub_units, overflow_sub_units, cap_sub_units,
           total_wagered_units, total_contributed_sub_units, total_paid_units, hit_count, last_hit_at, last_winner_alias, last_win_units, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, 0, 0, 0, 0, NULL, NULL, 0, ?)`,
        currency,
        tier.id,
        tier.type,
        seedSub,
        seedSub,
        capSub,
        now
      );
    }
  }

  /**
   * Atomically accrues progressive contributions and evaluates a provably-fair jackpot draw
   * inside the active spin transaction.
   *
   * Returns `{ jackpotWin: object|null, pools: object[] }`.
   */
  processSpinInTx({ user, currency, betUnits, spinId, serverSeed, clientSeed, nonce, epoch }) {
    this.ensurePoolsInTx(currency);
    const now = nowIso();

    // 1. Accrue exact basis-point progressive contributions & seed reserve tracking BEFORE evaluating hit
    for (const tier of this.tiers) {
      const row = this.db.get(
        'SELECT * FROM jackpot_pools WHERE currency = ? AND tier_id = ?',
        currency,
        tier.id
      );
      const contribSub = tier.type === 'progressive' && tier.contributionBps > 0
        ? Math.round(betUnits * tier.contributionBps)
        : 0;
      const reserveDeltaSub = tier.seedReserveBps > 0 ? Math.round(betUnits * tier.seedReserveBps) : 0;

      let nextPoolSub = row.pool_sub_units + contribSub;
      let nextOverflowSub = row.overflow_sub_units;
      if (tier.type === 'progressive' && row.cap_sub_units !== null && nextPoolSub > row.cap_sub_units) {
        nextOverflowSub += nextPoolSub - row.cap_sub_units;
        nextPoolSub = row.cap_sub_units;
      }

      this.db.run(
        `UPDATE jackpot_pools
         SET pool_sub_units = ?, reserve_sub_units = reserve_sub_units + ?, overflow_sub_units = ?,
             total_wagered_units = total_wagered_units + ?, total_contributed_sub_units = total_contributed_sub_units + ?,
             updated_at = ?
         WHERE currency = ? AND tier_id = ?`,
        nextPoolSub,
        reserveDeltaSub,
        nextOverflowSub,
        betUnits,
        contribSub,
        now,
        currency,
        tier.id
      );
    }

    // 2. Memoryless, independent provably-fair draw isolated from base reel stops (cursor 9001)
    const rngDraw = ServerRNG.provablyFairFloat(serverSeed, clientSeed, nonce, JACKPOT_RNG_CURSOR);
    const hit = evaluateJackpotDraw(rngDraw, betUnits, currency, this.tiers);
    let jackpotWin = null;

    if (hit) {
      const tier = hit.tier;
      const poolRow = this.db.get(
        'SELECT * FROM jackpot_pools WHERE currency = ? AND tier_id = ?',
        currency,
        tier.id
      );

      let payoutUnits = 0;
      let seedUnits = 0;
      let progressiveUnits = 0;
      let poolBeforeUnits = 0;
      let poolAfterUnits = 0;

      if (tier.type === 'fixed') {
        payoutUnits = Math.max(1, Math.round(tier.baseMultiplier * betUnits));
        seedUnits = payoutUnits;
        progressiveUnits = 0;
        poolBeforeUnits = payoutUnits;
        poolAfterUnits = payoutUnits;

        this.db.run(
          `UPDATE jackpot_pools
           SET reserve_sub_units = reserve_sub_units - ?, total_paid_units = total_paid_units + ?,
               hit_count = hit_count + 1, last_hit_at = ?, last_winner_alias = ?, last_win_units = ?, updated_at = ?
           WHERE currency = ? AND tier_id = ?`,
          payoutUnits * SUB_UNIT_SCALE,
          payoutUnits,
          now,
          maskWinnerAlias(user?.name, user?.id),
          payoutUnits,
          now,
          currency,
          tier.id
        );
      } else {
        // Progressive tier: award full floor(pool) and reset immediately to seed + fractional sub-unit remainder
        payoutUnits = Math.max(1, Math.floor(poolRow.pool_sub_units / SUB_UNIT_SCALE));
        const remainderSub = poolRow.pool_sub_units - payoutUnits * SUB_UNIT_SCALE;
        const baseSeedUnits = Math.floor(poolRow.seed_sub_units / SUB_UNIT_SCALE);
        seedUnits = Math.min(payoutUnits, baseSeedUnits);
        progressiveUnits = Math.max(0, payoutUnits - seedUnits);
        poolBeforeUnits = payoutUnits;

        // 100% player-conserving overflow roll-forward:
        // House ALWAYS funds the fresh seed from tracked seed reserve; any accrued overflow
        // above cap spills immediately ON TOP OF the fresh seed (clamped at cap) so zero
        // player progressive contributions are ever recaptured by the house.
        const fromReserve = poolRow.seed_sub_units;
        const baseNextPoolSub = poolRow.seed_sub_units + remainderSub;
        const capHeadroomSub = poolRow.cap_sub_units !== null
          ? Math.max(0, poolRow.cap_sub_units - baseNextPoolSub)
          : poolRow.overflow_sub_units;
        const spillFromOverflow = Math.min(poolRow.overflow_sub_units, capHeadroomSub);
        const remainingOverflow = poolRow.overflow_sub_units - spillFromOverflow;
        const nextPoolSub = baseNextPoolSub + spillFromOverflow;
        poolAfterUnits = Math.floor(nextPoolSub / SUB_UNIT_SCALE);

        this.db.run(
          `UPDATE jackpot_pools
           SET pool_sub_units = ?, overflow_sub_units = ?, reserve_sub_units = reserve_sub_units - ?,
               total_paid_units = total_paid_units + ?, hit_count = hit_count + 1,
               last_hit_at = ?, last_winner_alias = ?, last_win_units = ?, updated_at = ?
           WHERE currency = ? AND tier_id = ?`,
          nextPoolSub,
          remainingOverflow,
          fromReserve,
          payoutUnits,
          now,
          maskWinnerAlias(user?.name, user?.id),
          payoutUnits,
          now,
          currency,
          tier.id
        );
      }

      const winId = newId('jpw');
      const confirmationCode = makeConfirmationCode();
      const winnerAlias = maskWinnerAlias(user?.name, user?.id);

      // Atomic double-entry ledger credit
      this.ledger.post({
        userId: user.id,
        type: 'JACKPOT_WIN',
        currency,
        amount: payoutUnits,
        idempotencyKey: `jackpot:${spinId}:${tier.id}`,
        refType: 'jackpot_win',
        refId: winId,
        metadata: {
          spinId,
          confirmationCode,
          tierId: tier.id,
          jackpotType: tier.type,
          seedUnits,
          progressiveUnits,
          hitProbability: hit.probability,
        },
      });

      // Immutable confirmation receipt
      this.db.run(
        `INSERT INTO jackpot_wins
          (id, confirmation_code, spin_id, user_id, winner_alias, currency, tier_id, tier_label, jackpot_type,
           bet_units, seed_units, progressive_units, payout_units, pool_before_units, pool_after_units,
           hit_probability, rng_draw, epoch, nonce, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        winId,
        confirmationCode,
        spinId,
        user.id,
        winnerAlias,
        currency,
        tier.id,
        tier.label,
        tier.type,
        betUnits,
        seedUnits,
        progressiveUnits,
        payoutUnits,
        poolBeforeUnits,
        poolAfterUnits,
        hit.probability,
        rngDraw,
        epoch,
        nonce,
        now
      );

      this.audit?.record({
        actorId: user.id,
        actorRole: user.role || 'PLAYER',
        action: 'JACKPOT_AWARDED',
        targetType: 'jackpot_win',
        targetId: winId,
        details: {
          confirmationCode,
          spinId,
          currency,
          tierId: tier.id,
          jackpotType: tier.type,
          payoutUnits,
          seedUnits,
          progressiveUnits,
        },
      });

      jackpotWin = {
        id: winId,
        confirmationCode,
        spinId,
        currency,
        tierId: tier.id,
        tierName: tier.name,
        tierLabel: tier.label,
        type: tier.type,
        payoutUnits,
        payout: unitsToDisplay(payoutUnits, currency),
        seedUnits,
        seedAmount: unitsToDisplay(seedUnits, currency),
        progressiveUnits,
        progressiveAmount: unitsToDisplay(progressiveUnits, currency),
        hitProbability: hit.probability,
        expectedOneIn: Math.round(1 / hit.probability),
        winnerAlias,
        color: tier.color,
        audioCue: tier.audioCue,
        celebrationDurationMs: tier.celebrationDurationMs,
        createdAt: now,
      };
    }

    return {
      jackpotWin,
      pools: this._snapshotPoolsInTx(currency, betUnits),
    };
  }

  /** Reads current live pool snapshots for a currency (and optionally bet-scales fixed tiers). */
  _snapshotPoolsInTx(currency, betUnits = null) {
    this.ensurePoolsInTx(currency);
    const refBet = JACKPOT_REFERENCE_BET_UNITS[currency] || 375;
    const activeBet = betUnits && betUnits > 0 ? betUnits : refBet;
    const rows = this.db.all('SELECT * FROM jackpot_pools WHERE currency = ?', currency);
    const byId = new Map(rows.map((r) => [r.tier_id, r]));

    return this.tiers.map((tier) => {
      const r = byId.get(tier.id);
      const currentPoolUnits = tier.type === 'fixed'
        ? Math.round(tier.baseMultiplier * activeBet)
        : Math.floor((r?.pool_sub_units ?? getTierSeedUnits(tier, currency) * SUB_UNIT_SCALE) / SUB_UNIT_SCALE);
      const seedUnits = tier.type === 'fixed'
        ? Math.round(tier.baseMultiplier * activeBet)
        : Math.floor((r?.seed_sub_units ?? getTierSeedUnits(tier, currency) * SUB_UNIT_SCALE) / SUB_UNIT_SCALE);
      const capUnits = r?.cap_sub_units != null ? Math.floor(r.cap_sub_units / SUB_UNIT_SCALE) : null;
      const probAtBet = getTierSpinProbability(tier, activeBet, currency);

      return {
        id: tier.id,
        rank: tier.rank,
        name: tier.name,
        label: tier.label,
        type: tier.type,
        currency,
        baseMultiplier: tier.baseMultiplier,
        seedUnits,
        seedAmount: unitsToDisplay(seedUnits, currency),
        currentUnits: currentPoolUnits,
        currentAmount: unitsToDisplay(currentPoolUnits, currency),
        capUnits,
        capAmount: capUnits !== null ? unitsToDisplay(capUnits, currency) : null,
        contributionBps: tier.contributionBps,
        contributionPct: Number((tier.contributionBps / 100).toFixed(2)),
        probabilityAtBet: probAtBet,
        expectedOneInAtBet: probAtBet > 0 ? Math.round(1 / probAtBet) : null,
        hitCount: r?.hit_count || 0,
        lastHitAt: r?.last_hit_at || null,
        lastWinnerAlias: r?.last_winner_alias || null,
        lastWinAmount: r?.last_win_units ? unitsToDisplay(r.last_win_units, currency) : 0,
        color: tier.color,
        gemHighlight: tier.gemHighlight,
        icon: tier.icon,
        description: tier.description,
      };
    });
  }

  /** Public jackpot state endpoint payload: live GC & SC pools, analytical specs, and recent masked winners. */
  getPublicState({ betUnitsGC = null, betUnitsSC = null, recentLimit = 12 } = {}) {
    return this.db.tx(() => {
      const gcPools = this._snapshotPoolsInTx('GC', betUnitsGC);
      const scPools = this._snapshotPoolsInTx('SC', betUnitsSC);
      const recentWinners = this._recentAnnouncements(recentLimit);
      const mathSummary = {
        version: JACKPOT_CONFIG_VERSION,
        rngAlgorithm: 'HMAC-SHA256(serverSeed, clientSeed:nonce:9001)',
        memoryless: true,
        noDueMechanism: true,
        gc: analyzeJackpotConfig(this.tiers, { currency: 'GC', betUnits: betUnitsGC || JACKPOT_REFERENCE_BET_UNITS.GC }),
        sc: analyzeJackpotConfig(this.tiers, { currency: 'SC', betUnits: betUnitsSC || JACKPOT_REFERENCE_BET_UNITS.SC }),
      };
      return {
        version: JACKPOT_CONFIG_VERSION,
        pools: { GC: gcPools, SC: scPools },
        recentWinners,
        mathSummary,
      };
    });
  }

  _recentAnnouncements(limit = 20) {
    const lim = Math.min(Math.max(1, Number(limit) || 20), 100);
    return this.db.all(
      `SELECT id, confirmation_code, winner_alias, currency, tier_id, tier_label, jackpot_type,
              payout_units, seed_units, progressive_units, created_at
       FROM jackpot_wins ORDER BY seq DESC LIMIT ?`,
      lim
    ).map((r) => ({
      id: r.id,
      confirmationCode: r.confirmation_code,
      winnerAlias: r.winner_alias,
      currency: r.currency,
      tierId: r.tier_id,
      tierLabel: r.tier_label,
      type: r.jackpot_type,
      payoutUnits: r.payout_units,
      payout: unitsToDisplay(r.payout_units, r.currency),
      seedAmount: unitsToDisplay(r.seed_units, r.currency),
      progressiveAmount: unitsToDisplay(r.progressive_units, r.currency),
      createdAt: r.created_at,
    }));
  }

  /** Public winner feed + (if authenticated) the caller's own full jackpot prize confirmations. */
  getHistory({ userId = null, limit = 25 } = {}) {
    const lim = Math.min(Math.max(1, Number(limit) || 25), 100);
    const announcements = this._recentAnnouncements(lim);
    const myWins = userId
      ? this.db.all(
          `SELECT * FROM jackpot_wins WHERE user_id = ? ORDER BY seq DESC LIMIT ?`,
          userId,
          lim
        ).map((r) => ({
          id: r.id,
          confirmationCode: r.confirmation_code,
          spinId: r.spin_id,
          currency: r.currency,
          tierId: r.tier_id,
          tierLabel: r.tier_label,
          type: r.jackpot_type,
          bet: unitsToDisplay(r.bet_units, r.currency),
          payout: unitsToDisplay(r.payout_units, r.currency),
          seedAmount: unitsToDisplay(r.seed_units, r.currency),
          progressiveAmount: unitsToDisplay(r.progressive_units, r.currency),
          poolBefore: unitsToDisplay(r.pool_before_units, r.currency),
          poolAfter: unitsToDisplay(r.pool_after_units, r.currency),
          hitProbability: r.hit_probability,
          epoch: r.epoch,
          nonce: r.nonce,
          createdAt: r.created_at,
        }))
      : [];
    return { announcements, myWins };
  }

  /** Independent provably-fair verifier for a single spin's jackpot draw (once server seed is revealed). */
  verifyJackpotDraw({ serverSeed, clientSeed, nonce, currency, betUnits }) {
    const rngDraw = ServerRNG.provablyFairFloat(serverSeed, clientSeed, nonce, JACKPOT_RNG_CURSOR);
    const hit = evaluateJackpotDraw(rngDraw, betUnits, currency, this.tiers);
    return {
      cursor: JACKPOT_RNG_CURSOR,
      rngDraw,
      hit: Boolean(hit),
      tierId: hit?.tier?.id || null,
      probability: hit?.probability || 0,
    };
  }

  /** Staff / Finance health telemetry: live liabilities, reserve accruals, and realized vs. theoretical RTP. */
  getAdminHealth() {
    return this.db.tx(() => {
      this.ensurePoolsInTx('GC');
      this.ensurePoolsInTx('SC');
      const byCurrency = {};
      for (const cur of ['GC', 'SC']) {
        const rows = this.db.all('SELECT * FROM jackpot_pools WHERE currency = ?', cur);
        const tiers = rows.map((r) => {
          const cfg = this.tiers.find((t) => t.id === r.tier_id);
          const an = analyzeJackpotTier(cfg, { currency: cur });
          const currentPoolUnits = Math.floor(r.pool_sub_units / SUB_UNIT_SCALE);
          const seedUnits = Math.floor(r.seed_sub_units / SUB_UNIT_SCALE);
          const accruedLiabilityUnits = cfg.type === 'progressive' ? Math.max(0, currentPoolUnits - seedUnits) : 0;
          const overflowUnits = Math.floor(r.overflow_sub_units / SUB_UNIT_SCALE);
          const reserveNetUnits = Math.round(r.reserve_sub_units / SUB_UNIT_SCALE);
          const realizedRtp = r.total_wagered_units > 0 ? r.total_paid_units / r.total_wagered_units : 0;
          return {
            tierId: r.tier_id,
            type: r.tier_type,
            currentPool: unitsToDisplay(currentPoolUnits, cur),
            seed: unitsToDisplay(seedUnits, cur),
            accruedProgressiveLiability: unitsToDisplay(accruedLiabilityUnits, cur),
            overflowReservoir: unitsToDisplay(overflowUnits, cur),
            reserveAccrualNet: unitsToDisplay(reserveNetUnits, cur),
            recommendedLaunchReserve: unitsToDisplay(an.recommendedReserveUnits, cur),
            totalWagered: unitsToDisplay(r.total_wagered_units, cur),
            totalContributed: unitsToDisplay(Math.floor(r.total_contributed_sub_units / SUB_UNIT_SCALE), cur),
            totalPaid: unitsToDisplay(r.total_paid_units, cur),
            hitCount: r.hit_count,
            theoreticalRtpPct: Number((an.totalRtp * 100).toFixed(4)),
            realizedRtpPct: Number((realizedRtp * 100).toFixed(4)),
            lastHitAt: r.last_hit_at,
          };
        });
        const totalAccruedLiability = tiers.reduce((s, t) => s + t.accruedProgressiveLiability, 0);
        const totalRecommendedReserve = tiers.reduce((s, t) => s + t.recommendedLaunchReserve, 0);
        byCurrency[cur] = {
          tiers,
          totalAccruedProgressiveLiability: cur === 'SC' ? Number(totalAccruedLiability.toFixed(2)) : Math.round(totalAccruedLiability),
          totalRecommendedLaunchReserve: cur === 'SC' ? Number(totalRecommendedReserve.toFixed(2)) : Math.round(totalRecommendedReserve),
        };
      }
      return {
        version: JACKPOT_CONFIG_VERSION,
        currencies: byCurrency,
        recentWinners: this._recentAnnouncements(10),
        generatedAt: nowIso(),
      };
    });
  }
}
