import { CRYPTO_NETWORKS, US_STATES } from './config.js';
import { AppError, bad, conflict, forbidden, newId, nowIso, notFound, parseScToCents } from './ledger.js';
import { isValidEvmAddress } from './keccak.js';
import { WebhookSignatureError } from './providers.js';
import { getNowPaymentsAsset, isValidNowPaymentsAddress, normalizeNowPaymentsAddress } from './nowpayments.js';
import { createPayoutAdapterRegistry } from './payoutAdapters.js';
import { getEmbeddedAsset, usdCentsToAtomic } from './embeddedWallet.js';

const TERMINAL = ['completed', 'rejected', 'failed', 'cancelled'];
const ACTIVE = ['pending', 'under_review', 'approved', 'processing'];
const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Redemption (prize payout) workflow.
 *   pending -> under_review -> approved -> processing -> completed
 *   any non-terminal -> rejected | cancelled(player, before approval) ; approved/processing -> failed
 * Funds are RESERVED (AVAILABLE -> HOLD) at request time and only leave the HOLD bucket when the payout is
 * verified on-chain or confirmed FINISHED by NOWPayments. Rejections/failures/cancellations return the hold to AVAILABLE through new ledger rows.
 */
export class RedemptionService {
  constructor({ db, ledger, audit, accounts, config, gateway, nowpaymentsPayouts = null, embeddedWallet = null }) {
    Object.assign(this, { db, ledger, audit, accounts, config, gateway, nowpaymentsPayouts, embeddedWallet });
    this.adapters = createPayoutAdapterRegistry({ config, nowpaymentsPayouts, gateway, embeddedWallet });
  }

  methods() {
    const r = this.config.redemptions;
    if (this.config.store?.entertainmentOnly) {
      return {
        enabled: false,
        enabledMethods: [],
        crypto: [],
        nowpayments: [],
        embeddedWallet: [],
        embeddedWalletEnabled: false,
        nowpaymentsEnabled: false,
        cashAppBitcoinEnabled: false,
        mailPayoutEnabled: false,
        adapters: [...this.adapters.values()].map((a) => ({ id: a.id, label: a.label, enabled: false, configured: a.configured })),
        coolingHours: r.destinationCoolingHours,
        minSc: r.minScCents / 100,
        maxSc: r.maxScCentsPerRequest / 100,
        dailyLimitSc: r.dailyLimitScCents / 100,
        notes: 'Entertainment-only Gold Coins mode: Gold Coins have no cash value and cannot be redeemed.',
      };
    }
    const npList = this.adapters.get('nowpayments')?.options() || [];
    const cryptoList = this.adapters.get('crypto')?.options() || [];
    const ewList = this.adapters.get('embedded_wallet')?.options() || [];
    return {
      enabled: true,
      enabledMethods: r.enabledMethods,
      crypto: cryptoList,
      nowpayments: npList,
      embeddedWallet: ewList,
      embeddedWalletEnabled: Boolean(this.adapters.get('embedded_wallet')?.enabled),
      nowpaymentsEnabled: Boolean(this.adapters.get('nowpayments')?.enabled),
      cashAppBitcoinEnabled: Boolean(this.adapters.get('nowpayments')?.enabled && npList.some((x) => x.currency === 'btc')),
      mailPayoutEnabled: true,
      adapters: [...this.adapters.values()].map((a) => ({ id: a.id, label: a.label, enabled: a.enabled, configured: a.configured })),
      coolingHours: r.destinationCoolingHours, minSc: r.minScCents / 100, maxSc: r.maxScCentsPerRequest / 100, dailyLimitSc: r.dailyLimitScCents / 100,
      notes: 'Only Sweeps Coins are redeemable after 1x play-through. During our initial launch period, all eligible prize payouts are prepared and issued by mail.',
    };
  }

  // ---- payout destinations -------------------------------------------------
  addDestination(user, { method = 'crypto', network, token, currency, address, label }, { geo = null } = {}) {
    if (this.config.store?.entertainmentOnly) {
      throw forbidden('REDEMPTIONS_DISABLED', 'Redemptions are disabled in entertainment-only Gold Coins mode.');
    }
    this.accounts.assertCanRedeem(user, geo);
    const chosenMethod = String(method || 'crypto').toLowerCase();
    let storedNetwork, storedToken, storedAddress;

    if (chosenMethod === 'nowpayments') {
      if (!this.config.redemptions.enabledMethods.includes('nowpayments')) throw bad('METHOD_DISABLED', 'NOWPayments payouts are not enabled.');
      const validated = this.adapters.get('nowpayments').validateDestination({ currency, token, address });
      storedNetwork = validated.network;
      storedToken = validated.token;
      storedAddress = validated.address;
    } else if (chosenMethod === 'crypto') {
      if (!this.config.redemptions.enabledMethods.includes('crypto')) throw bad('METHOD_DISABLED', 'Crypto payouts are not enabled.');
      const validated = this.adapters.get('crypto').validateDestination({ network, token, address });
      storedNetwork = validated.network;
      storedToken = validated.token;
      storedAddress = validated.address;
    } else if (this.adapters.has(chosenMethod)) {
      const adapter = this.adapters.get(chosenMethod);
      const validated = adapter.validateDestination({ network, token, currency, address });
      storedNetwork = validated.network;
      storedToken = validated.token;
      storedAddress = validated.address;
    } else {
      throw bad('METHOD_DISABLED', 'Unsupported payout method.');
    }

    const id = newId('dst');
    const usable = new Date(Date.now() + this.config.redemptions.destinationCoolingHours * 3600e3).toISOString();
    try {
      this.db.run(
        'INSERT INTO payout_destinations (id,user_id,method,network,token,address,label,created_at,usable_after) VALUES (?,?,?,?,?,?,?,?,?)',
        id, user.id, chosenMethod, storedNetwork, storedToken, storedAddress, String(label || '').slice(0, 40), nowIso(), usable
      );
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw conflict('DUPLICATE_DESTINATION', 'Address already saved.');
      throw e;
    }
    this.audit.record({ actorId: user.id, actorRole: user.role, action: 'DESTINATION_ADDED', targetType: 'destination', targetId: id, details: { method: chosenMethod, network: storedNetwork, token: storedToken, address: storedAddress } });
    return { id, usableAfter: usable };
  }

  listDestinations(userId) {
    return this.db.all('SELECT id,method,network,token,address,label,created_at,usable_after FROM payout_destinations WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC', userId);
  }

  removeDestination(userId, id) {
    const r = this.db.run('UPDATE payout_destinations SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', nowIso(), id, userId);
    if (r.changes !== 1) throw notFound('NOT_FOUND', 'Destination not found.');
    return { removed: true };
  }

  // ---- player requests -----------------------------------------------------
  request(user, { amountSc, destinationId, idempotencyKey }, { geo = null } = {}) {
    if (this.config.store?.entertainmentOnly) {
      throw forbidden('REDEMPTIONS_DISABLED', 'Redemptions are disabled in entertainment-only Gold Coins mode.');
    }
    const rc = this.config.redemptions;
    this.accounts.assertCanRedeem(user, geo);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey || ''))) throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    const cents = parseScToCents(amountSc);
    if (cents < rc.minScCents) throw bad('BELOW_MINIMUM', `Minimum redemption is ${rc.minScCents / 100} SC.`);
    if (cents > rc.maxScCentsPerRequest) throw bad('ABOVE_MAXIMUM', `Maximum per request is ${rc.maxScCentsPerRequest / 100} SC.`);

    return this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM redemptions WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.amount_sc_cents !== cents || dup.destination_id !== destinationId) throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different parameters.');
        return { redemption: this.publicRedemption(dup), replayed: true };
      }
      const dest = this.db.get('SELECT * FROM payout_destinations WHERE id = ? AND user_id = ? AND revoked_at IS NULL', destinationId, user.id);
      if (!dest) throw bad('INVALID_DESTINATION', 'Select a saved payout address.');
      if (dest.usable_after > nowIso()) throw forbidden('DESTINATION_COOLING', `New payout addresses can be used after ${dest.usable_after}.`);
      if (this.db.get(`SELECT 1 x FROM redemptions WHERE user_id = ? AND status IN ('pending','under_review','approved','processing')`, user.id)) {
        throw conflict('REDEMPTION_IN_PROGRESS', 'You already have a redemption in progress.');
      }
      const since = new Date(Date.now() - 86400e3).toISOString();
      const recent = this.db.get(
        "SELECT COUNT(*) n, COALESCE(SUM(amount_sc_cents),0) s FROM redemptions WHERE user_id = ? AND created_at >= ? AND status NOT IN ('rejected','failed','cancelled')",
        user.id, since
      );
      if (recent.n >= rc.maxRequestsPerDay) throw forbidden('VELOCITY_LIMIT', 'Daily redemption request limit reached.');
      if (recent.s + cents > rc.dailyLimitScCents) throw forbidden('DAILY_LIMIT', 'Daily redemption limit reached.');

      const w = this.ledger.getWallet(user.id);
      const redeemable = Math.max(0, w.sc - w.sc_unplayed);
      if (cents > redeemable) throw new AppError(402, 'NOT_ELIGIBLE', `Only ${redeemable / 100} SC is eligible (1x play-through required on promotional SC).`);

      const flags = [];
      if (cents >= rc.reviewScCents) flags.push('large_amount');
      if (Date.now() - Date.parse(user.created_at) < 7 * 86400e3) flags.push('new_account');
      if (Date.now() - Date.parse(dest.created_at) < 72 * 3600e3) flags.push('new_destination');
      if (this.db.get('SELECT 1 x FROM payout_destinations WHERE address = ? AND user_id != ?', dest.address, user.id)) flags.push('address_shared_with_other_user');
      if (!this.db.get("SELECT 1 x FROM payment_intents WHERE user_id = ? AND status = 'succeeded'", user.id)) flags.push('no_purchase_history');

      let tokenContract = '';
      let amountAtomic = String(cents);
      if (dest.method === 'crypto') {
        const tok = CRYPTO_NETWORKS[dest.network]?.tokens?.[dest.token];
        if (!tok) throw bad('UNSUPPORTED_ASSET', 'Destination asset is no longer supported.');
        tokenContract = tok.contract.toLowerCase();
        amountAtomic = (BigInt(cents) * 10n ** BigInt(tok.decimals - 2)).toString();
      } else if (dest.method === 'nowpayments') {
        if (!this.config.redemptions.enabledMethods.includes('nowpayments')) throw bad('METHOD_DISABLED', 'NOWPayments payouts are not enabled.');
      } else if (dest.method === 'embedded_wallet') {
        const ewAsset = getEmbeddedAsset(dest.token);
        if (!ewAsset || !this.adapters.get('embedded_wallet')?.enabled) throw bad('METHOD_DISABLED', 'Embedded wallet payouts are not enabled.');
        amountAtomic = usdCentsToAtomic(cents, ewAsset).toString();
      }
      const id = newId('rd');
      const now = nowIso();
      const status = flags.length ? 'under_review' : 'pending';
      this.db.run(
        `INSERT INTO redemptions (id,user_id,amount_sc_cents,method,network,token,token_contract,destination_id,destination_address,amount_atomic,status,risk_flags,idempotency_key,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, user.id, cents, dest.method, dest.network, dest.token, tokenContract, dest.id, dest.address,
        amountAtomic, status, JSON.stringify(flags), idempotencyKey, now, now
      );
      this.ledger.post({ userId: user.id, type: 'REDEMPTION_RESERVE', currency: 'SC', bucket: 'AVAILABLE', amount: -cents, idempotencyKey: `redeem:${id}:reserve:out`, refType: 'redemption', refId: id });
      this.ledger.post({ userId: user.id, type: 'REDEMPTION_RESERVE', currency: 'SC', bucket: 'HOLD', amount: cents, idempotencyKey: `redeem:${id}:reserve:in`, refType: 'redemption', refId: id });
      this._event(id, null, status, user.id, flags.join(',') || 'auto_checks_passed');
      return { redemption: this.publicRedemption(this.db.get('SELECT * FROM redemptions WHERE id = ?', id)), replayed: false };
    });
  }

  cancel(user, id) {
    return this.db.tx(() => {
      const r = this._own(user.id, id);
      if (!['pending', 'under_review'].includes(r.status)) throw conflict('BAD_STATE', 'Only unapproved requests can be cancelled.');
      this._transition(r, 'cancelled', user.id, 'cancelled_by_player');
      this._release(r, 'cancel');
      return this.publicRedemption(this.db.get('SELECT * FROM redemptions WHERE id = ?', id));
    });
  }

  listForUser(userId) {
    return this.db.all('SELECT * FROM redemptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', userId).map((r) => this.publicRedemption(r));
  }

  publicRedemption(r) {
    const np = r.method === 'nowpayments'
      ? this.db.get('SELECT withdrawal_id,batch_withdrawal_id,currency,crypto_amount,np_status,verified_at FROM nowpayments_payouts WHERE redemption_id = ?', r.id)
      : null;
    return {
      id: r.id, amountSc: r.amount_sc_cents / 100, method: r.method, network: r.network, token: r.token,
      destination: `${r.destination_address.slice(0, 6)}…${r.destination_address.slice(-4)}`, status: r.status,
      txHash: r.tx_hash, reason: r.status === 'rejected' || r.status === 'failed' ? r.reason : null,
      ...(np ? { nowpayments: { withdrawalId: np.withdrawal_id, batchWithdrawalId: np.batch_withdrawal_id, status: np.np_status, cryptoAmount: np.crypto_amount, verifiedAt: np.verified_at } } : {}),
      createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }

  // ---- staff actions (callers enforce role + step-up) ----------------------
  queue(statuses = ['pending', 'under_review', 'approved', 'processing']) {
    const marks = statuses.map(() => '?').join(',');
    return this.db.all(
      `SELECT r.*, u.email, u.kyc_status,
              np.withdrawal_id np_withdrawal_id, np.batch_withdrawal_id np_batch_id, np.np_status, np.crypto_amount np_crypto_amount, np.verified_at np_verified_at
       FROM redemptions r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN nowpayments_payouts np ON np.redemption_id = r.id
       WHERE r.status IN (${marks}) ORDER BY r.created_at`,
      ...statuses
    ).map((r) => ({ ...r, risk_flags: JSON.parse(r.risk_flags) }));
  }

  approve(staff, id) {
    const rc = this.config.redemptions;
    return this.db.tx(() => {
      const r = this._get(id);
      if (!['pending', 'under_review'].includes(r.status)) throw conflict('BAD_STATE', `Cannot approve from ${r.status}.`);
      if (r.user_id === staff.id) throw forbidden('SELF_APPROVAL', 'You cannot approve your own redemption.');
      const user = this.accounts.getUser(r.user_id);
      if (user.kyc_status !== 'verified' || user.status !== 'active') throw forbidden('USER_NOT_ELIGIBLE', 'Player is not eligible for payout.');
      if (r.amount_sc_cents >= rc.dualControlScCents && !r.first_approver) {
        this.db.run('UPDATE redemptions SET first_approver = ?, updated_at = ? WHERE id = ?', staff.id, nowIso(), id);
        this._event(id, r.status, r.status, staff.id, 'first_approval (dual control)');
        this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_FIRST_APPROVAL', targetType: 'redemption', targetId: id });
        return { ...this.publicRedemption(this._get(id)), awaitingSecondApprover: true };
      }
      if (r.first_approver && r.first_approver === staff.id) throw forbidden('DUAL_CONTROL', 'A different administrator must give the second approval.');
      this._transition(r, 'approved', staff.id, 'approved');
      this.db.run('UPDATE redemptions SET approved_by = ? WHERE id = ?', staff.id, id);
      this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_APPROVED', targetType: 'redemption', targetId: id, details: { amountScCents: r.amount_sc_cents } });
      return this.publicRedemption(this._get(id));
    });
  }

  reject(staff, id, reason) {
    if (!reason || String(reason).length < 5) throw bad('REASON_REQUIRED', 'A reason is required.');
    return this.db.tx(() => {
      const r = this._get(id);
      if (!['pending', 'under_review', 'approved'].includes(r.status)) throw conflict('BAD_STATE', `Cannot reject from ${r.status}.`);
      this._transition(r, 'rejected', staff.id, reason);
      this.db.run('UPDATE redemptions SET reason = ? WHERE id = ?', String(reason).slice(0, 300), id);
      this._release(r, 'reject');
      this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_REJECTED', targetType: 'redemption', targetId: id, details: { reason } });
      return this.publicRedemption(this._get(id));
    });
  }

  /** Staff record the tx hash of a payout signed OUTSIDE this app. It is not trusted until verified on-chain. */
  markProcessing(staff, id, txHash) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash || ''))) throw bad('INVALID_TX_HASH', 'Invalid transaction hash.');
    return this.db.tx(() => {
      const r = this._get(id);
      if (r.status !== 'approved') throw conflict('BAD_STATE', 'Redemption must be approved first.');
      try {
        this.db.run('UPDATE redemptions SET tx_hash = ? WHERE id = ?', txHash.toLowerCase(), id);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw conflict('TX_REUSED', 'This transaction hash is already attached to another redemption.');
        throw e;
      }
      this._transition(r, 'processing', staff.id, `payout tx recorded ${txHash}`);
      this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_PROCESSING', targetType: 'redemption', targetId: id, details: { txHash } });
      return this.publicRedemption(this._get(id));
    });
  }

  /** Verifies the payout on-chain, then completes (ledger) or reports state. */
  async verifyAndComplete(staff, id) {
    const r = this._get(id);
    if (r.status !== 'processing') throw conflict('BAD_STATE', 'Redemption is not processing.');
    const v = await this.gateway.verifyPayout(r, r.tx_hash);
    if (v.state === 'confirmed') {
      this.db.tx(() => {
        const cur = this._get(id);
        if (cur.status !== 'processing') return;
        this.ledger.post({ userId: r.user_id, type: 'REDEMPTION_PAID', currency: 'SC', bucket: 'HOLD', amount: -r.amount_sc_cents, idempotencyKey: `redeem:${id}:paid`, refType: 'redemption', refId: id, metadata: { txHash: r.tx_hash } });
        this._transition(cur, 'completed', staff?.id || 'system', `verified on-chain (${v.confirmations} confirmations)`);
      });
      this.audit.record({ actorId: staff?.id || 'system', actorRole: staff?.role || 'SYSTEM', action: 'REDEMPTION_COMPLETED', targetType: 'redemption', targetId: id, details: { txHash: r.tx_hash } });
    }
    return { verification: v, redemption: this.publicRedemption(this._get(id)) };
  }

  /** Failed payout recovery: release the reserve back to the player after the failure is confirmed. */
  fail(staff, id, reason) {
    if (!reason || String(reason).length < 5) throw bad('REASON_REQUIRED', 'A reason is required.');
    return this.db.tx(() => {
      const r = this._get(id);
      if (!['approved', 'processing'].includes(r.status)) throw conflict('BAD_STATE', `Cannot fail from ${r.status}.`);
      this._transition(r, 'failed', staff.id, reason);
      this.db.run('UPDATE redemptions SET reason = ? WHERE id = ?', String(reason).slice(0, 300), id);
      this._release(r, 'fail');
      this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_FAILED', targetType: 'redemption', targetId: id, details: { reason } });
      return this.publicRedemption(this._get(id));
    });
  }

  // ---- NOWPayments automated payouts (authenticated JWT + 2FA + signed IPN) ----

  /** Dispatches an approved NOWPayments redemption via POST /v1/payout (idempotent per redemption id). */
  async dispatchNowPayments(staff, id) {
    if (!this.nowpaymentsPayouts?.enabled) throw bad('PROVIDER_DISABLED', 'NOWPayments automated payouts are not enabled.');
    const r = this._get(id);
    if (r.method !== 'nowpayments') throw bad('INVALID_METHOD', 'Redemption is not a NOWPayments payout.');
    if (r.status !== 'approved') throw conflict('BAD_STATE', 'Redemption must be approved before dispatch.');
    const existing = this.db.get('SELECT * FROM nowpayments_payouts WHERE redemption_id = ?', id);
    if (existing) throw conflict('ALREADY_DISPATCHED', 'Payout was already dispatched to NOWPayments.');

    const res = await this.nowpaymentsPayouts.createPayout({ redemption: r });
    return this.db.tx(() => {
      const cur = this._get(id);
      if (cur.status !== 'approved') throw conflict('BAD_STATE', 'Redemption changed concurrently.');
      const now = nowIso();
      this.db.run(
        `INSERT INTO nowpayments_payouts (redemption_id,withdrawal_id,batch_withdrawal_id,currency,crypto_amount,np_status,tx_hash,raw,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        id, res.withdrawalId, res.batchWithdrawalId, res.currency, res.cryptoAmount, res.status, res.hash, JSON.stringify(res.raw || {}), now, now
      );
      if (res.hash) {
        this.db.run('UPDATE redemptions SET tx_hash = ? WHERE id = ?', res.hash, id);
      }
      this._transition(cur, 'processing', staff.id, `dispatched via NOWPayments (withdrawal ${res.withdrawalId}, batch ${res.batchWithdrawalId})`);
      this.audit.record({
        actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_NOWPAYMENTS_DISPATCHED',
        targetType: 'redemption', targetId: id,
        details: { withdrawalId: res.withdrawalId, batchWithdrawalId: res.batchWithdrawalId, currency: res.currency, cryptoAmount: res.cryptoAmount, status: res.status },
      });
      return { payout: res, redemption: this.publicRedemption(this._get(id)) };
    });
  }

  /** Submits the operator's 2FA verification code to authorize a pending NOWPayments payout batch. */
  async verifyNowPayments2fa(staff, id, verificationCode) {
    if (!this.nowpaymentsPayouts?.enabled) throw bad('PROVIDER_DISABLED', 'NOWPayments automated payouts are not enabled.');
    const r = this._get(id);
    if (r.status !== 'processing') throw conflict('BAD_STATE', 'Redemption is not processing.');
    const np = this.db.get('SELECT * FROM nowpayments_payouts WHERE redemption_id = ?', id);
    if (!np || !np.batch_withdrawal_id) throw notFound('NOT_FOUND', 'No NOWPayments payout batch found for this redemption.');

    const res = await this.nowpaymentsPayouts.verifyPayout({ batchWithdrawalId: np.batch_withdrawal_id, verificationCode });
    const now = nowIso();
    this.db.tx(() => {
      this.db.run(
        "UPDATE nowpayments_payouts SET verified_at = ?, np_status = CASE WHEN np_status = 'CREATING' THEN 'WAITING' ELSE np_status END, updated_at = ? WHERE redemption_id = ?",
        now, now, id
      );
      this._event(id, 'processing', 'processing', staff.id, `NOWPayments batch ${np.batch_withdrawal_id} verified via 2FA`);
    });
    this.audit.record({
      actorId: staff.id, actorRole: staff.role, action: 'REDEMPTION_NOWPAYMENTS_2FA_VERIFIED',
      targetType: 'redemption', targetId: id, details: { batchWithdrawalId: np.batch_withdrawal_id },
    });
    return { verified: res.verified, redemption: this.publicRedemption(this._get(id)) };
  }

  /** Polls NOWPayments GET /v1/payout/:id and applies verified terminal transitions atomically. */
  async syncNowPaymentsStatus(staff, id) {
    if (!this.nowpaymentsPayouts?.enabled) throw bad('PROVIDER_DISABLED', 'NOWPayments automated payouts are not enabled.');
    const r = this._get(id);
    if (r.status !== 'processing') throw conflict('BAD_STATE', 'Redemption is not processing.');
    const np = this.db.get('SELECT * FROM nowpayments_payouts WHERE redemption_id = ?', id);
    if (!np?.withdrawal_id) throw notFound('NOT_FOUND', 'No NOWPayments payout withdrawal found.');
    const verified = await this.nowpaymentsPayouts.getPayoutStatus(np.withdrawal_id);
    return this._applyVerifiedNowPaymentsStatus(id, verified, { actorId: staff?.id || 'system', actorRole: staff?.role || 'SYSTEM', source: 'sync' });
  }

  /**
   * Signed NOWPayments payout IPN webhook entry point.
   * 1. Verify sorted-JSON HMAC-SHA512 signature  2. Dedupe event id
   * 3. Independently re-fetch GET /v1/payout/:id 4. Atomically settle or release HOLD
   */
  async handleNowPaymentsPayoutWebhook(rawBody, headers) {
    if (!this.nowpaymentsPayouts) throw notFound('NOT_FOUND', 'NOWPayments payouts not configured.');
    let event;
    try {
      event = this.nowpaymentsPayouts.parsePayoutWebhook({ rawBody, headers });
    } catch (e) {
      this.audit.record({
        action: 'PAYOUT_WEBHOOK_REJECTED', targetType: 'provider', targetId: 'nowpayments',
        details: { reason: e instanceof WebhookSignatureError ? e.message : 'malformed' },
      });
      throw new AppError(400, 'INVALID_SIGNATURE', 'Payout webhook rejected.');
    }

    if (this.db.get("SELECT 1 x FROM payout_events WHERE provider = 'nowpayments' AND event_id = ?", event.eventId)) {
      return { status: 'duplicate' };
    }

    let npRow = this.db.get('SELECT * FROM nowpayments_payouts WHERE withdrawal_id = ?', event.withdrawalId);
    if (!npRow && event.redemptionId) {
      npRow = this.db.get('SELECT * FROM nowpayments_payouts WHERE redemption_id = ?', event.redemptionId);
    }
    if (!npRow) {
      this._recordPayoutEvent(event, null, 'unknown_redemption', rawBody);
      return { status: 'unknown_redemption' };
    }

    // Independent confirmation from NOWPayments API before touching any funds.
    const verified = await this.nowpaymentsPayouts.getPayoutStatus(npRow.withdrawal_id);
    const r = this._get(npRow.redemption_id);
    if (verified.address) {
      const expected = normalizeNowPaymentsAddress(r.token, r.destination_address);
      const actual = normalizeNowPaymentsAddress(r.token, verified.address);
      if (expected !== actual) {
        this._recordPayoutEvent(event, r.id, 'address_mismatch', rawBody);
        this.audit.record({
          action: 'PAYOUT_ADDRESS_MISMATCH', targetType: 'redemption', targetId: r.id,
          details: { expected, actual, withdrawalId: npRow.withdrawal_id },
        });
        return { status: 'address_mismatch' };
      }
    }

    const res = this._applyVerifiedNowPaymentsStatus(r.id, verified, { actorId: 'system', actorRole: 'SYSTEM', source: `ipn:${event.eventId}` });
    this._recordPayoutEvent(event, r.id, res.outcome || verified.status.toLowerCase(), rawBody);
    return res;
  }

  _applyVerifiedNowPaymentsStatus(redemptionId, verified, { actorId, actorRole, source }) {
    return this.db.tx(() => {
      const cur = this._get(redemptionId);
      const now = nowIso();
      this.db.run(
        'UPDATE nowpayments_payouts SET np_status = ?, tx_hash = COALESCE(?, tx_hash), crypto_amount = COALESCE(?, crypto_amount), raw = ?, updated_at = ? WHERE redemption_id = ?',
        verified.status, verified.hash, verified.amount, JSON.stringify(verified.raw || {}), now, redemptionId
      );
      if (cur.status !== 'processing') {
        return { status: cur.status, outcome: 'already_terminal', providerStatus: verified.status, redemption: this.publicRedemption(cur) };
      }

      if (verified.status === 'FINISHED') {
        if (verified.hash) {
          this.db.run('UPDATE redemptions SET tx_hash = ? WHERE id = ? AND tx_hash IS NULL', verified.hash, redemptionId);
        }
        this.ledger.post({
          userId: cur.user_id, type: 'REDEMPTION_PAID', currency: 'SC', bucket: 'HOLD', amount: -cur.amount_sc_cents,
          idempotencyKey: `redeem:${redemptionId}:paid`, refType: 'redemption', refId: redemptionId,
          metadata: { provider: 'nowpayments', withdrawalId: verified.withdrawalId, txHash: verified.hash, source },
        });
        this._transition(cur, 'completed', actorId, `NOWPayments payout FINISHED (${verified.hash || verified.withdrawalId})`);
        this.audit.record({
          actorId, actorRole, action: 'REDEMPTION_COMPLETED', targetType: 'redemption', targetId: redemptionId,
          details: { provider: 'nowpayments', withdrawalId: verified.withdrawalId, txHash: verified.hash, source },
        });
        return { status: 'completed', outcome: 'completed', providerStatus: verified.status, redemption: this.publicRedemption(this._get(redemptionId)) };
      }

      if (verified.status === 'FAILED' || verified.status === 'REJECTED') {
        const reason = `NOWPayments payout ${verified.status}${verified.error ? `: ${verified.error}` : ''}`.slice(0, 300);
        this._transition(cur, 'failed', actorId, reason);
        this.db.run('UPDATE redemptions SET reason = ? WHERE id = ?', reason, redemptionId);
        this._release(cur, 'fail');
        this.audit.record({
          actorId, actorRole, action: 'REDEMPTION_FAILED', targetType: 'redemption', targetId: redemptionId,
          details: { provider: 'nowpayments', withdrawalId: verified.withdrawalId, reason, source },
        });
        return { status: 'failed', outcome: 'released', providerStatus: verified.status, redemption: this.publicRedemption(this._get(redemptionId)) };
      }

      this._event(redemptionId, 'processing', 'processing', actorId, `NOWPayments status: ${verified.status}`);
      return { status: 'processing', outcome: 'pending', providerStatus: verified.status, redemption: this.publicRedemption(this._get(redemptionId)) };
    });
  }

  _recordPayoutEvent(event, redemptionId, outcome, raw) {
    this.db.run(
      'INSERT OR IGNORE INTO payout_events (provider,event_id,redemption_id,withdrawal_id,status,outcome,raw,received_at) VALUES (?,?,?,?,?,?,?,?)',
      'nowpayments', event.eventId, redemptionId, event.withdrawalId, event.status, outcome, String(raw || '').slice(0, 20000), nowIso()
    );
  }

  /**
   * 1-Click Redemption to the player's own embedded casino wallet (no address copy-paste).
   * Automatically registers the player's platform-provisioned wallet address (already bound to their
   * authenticated account) and runs the full KYC, 1x playthrough, velocity, and risk-review pipeline.
   */
  async requestToEmbeddedWallet(user, { amountSc, asset, idempotencyKey }, { geo = null, ip = null } = {}) {
    if (this.config.store?.entertainmentOnly) {
      throw forbidden('REDEMPTIONS_DISABLED', 'Redemptions are disabled in entertainment-only Gold Coins mode.');
    }
    if (!this.adapters.get('embedded_wallet')?.enabled) {
      throw bad('METHOD_DISABLED', 'Embedded wallet redemptions are not enabled.');
    }
    this.accounts.assertCanRedeem(user, geo);
    const wallet = await this.embeddedWallet.ensureWallet(user, { ip });
    if (wallet.status !== 'active') throw forbidden('WALLET_FROZEN', 'Your crypto wallet is currently frozen.');
    const assetObj = getEmbeddedAsset(asset || wallet.preferred_asset || this.embeddedWallet.defaultAsset);
    if (!assetObj || !this.embeddedWallet.enabledAssets.includes(assetObj.id)) {
      throw bad('UNSUPPORTED_ASSET', 'Unsupported payout cryptocurrency.');
    }
    const addr = wallet[assetObj.addressField];
    // Upsert player's own embedded wallet destination with immediate usability (bound to authenticated enclave sub-org)
    let dest = this.db.get(
      "SELECT * FROM payout_destinations WHERE user_id = ? AND method = 'embedded_wallet' AND network = ? AND token = ? AND address = ? AND revoked_at IS NULL",
      user.id, assetObj.network, assetObj.id, addr
    );
    if (!dest) {
      const dstId = newId('dst');
      const now = nowIso();
      this.db.run(
        'INSERT INTO payout_destinations (id,user_id,method,network,token,address,label,created_at,usable_after) VALUES (?,?,?,?,?,?,?,?,?)',
        dstId, user.id, 'embedded_wallet', assetObj.network, assetObj.id, addr, `My Casino Wallet (${assetObj.symbol})`, now, now
      );
      dest = this.db.get('SELECT * FROM payout_destinations WHERE id = ?', dstId);
    }
    return this.request(user, { amountSc, destinationId: dest.id, idempotencyKey }, { geo });
  }

  /**
   * Staff action: atomically settles an approved `embedded_wallet` SC redemption into the player's
   * embedded crypto wallet (debits SC HOLD via REDEMPTION_PAID + credits PRIZE_PAYOUT_CREDIT in crypto_ledger).
   */
  settleEmbeddedWallet(staff, id) {
    if (!this.embeddedWallet?.enabled) throw bad('METHOD_DISABLED', 'Embedded wallet payouts are not enabled.');
    return this.db.tx(() => {
      const r = this._get(id);
      if (r.method !== 'embedded_wallet') throw bad('INVALID_METHOD', 'Redemption is not an embedded wallet payout.');
      if (r.status !== 'approved') throw conflict('BAD_STATE', 'Redemption must be approved before settlement.');
      const wallet = this.embeddedWallet.getWalletRow(r.user_id);
      if (!wallet || wallet.status !== 'active') throw forbidden('WALLET_FROZEN', 'Player embedded wallet is unavailable or frozen.');
      const assetObj = getEmbeddedAsset(r.token);
      if (!assetObj) throw bad('UNSUPPORTED_ASSET', 'Unsupported payout asset.');

      this.ledger.post({
        userId: r.user_id,
        type: 'REDEMPTION_PAID',
        currency: 'SC',
        bucket: 'HOLD',
        amount: -r.amount_sc_cents,
        idempotencyKey: `redeem:${id}:paid`,
        refType: 'redemption',
        refId: id,
        metadata: { method: 'embedded_wallet', asset: assetObj.id, amountAtomic: r.amount_atomic },
      });

      const { entry: cryptoEntry } = this.embeddedWallet.postCryptoLedger({
        userId: r.user_id,
        asset: assetObj.id,
        type: 'PRIZE_PAYOUT_CREDIT',
        deltaAtomic: r.amount_atomic,
        usdCents: r.amount_sc_cents,
        exchangeRate: assetObj.defaultUsdRate,
        refType: 'redemption',
        refId: id,
        idempotencyKey: `redeem:${id}:ew_credit`,
        metadata: { settledBy: staff.id },
      });

      this._transition(r, 'completed', staff.id, `settled to embedded wallet (${cryptoEntry.id})`);
      this.audit.record({
        actorId: staff.id,
        actorRole: staff.role,
        action: 'REDEMPTION_EMBEDDED_SETTLED',
        targetType: 'redemption',
        targetId: id,
        details: { asset: assetObj.id, amountScCents: r.amount_sc_cents, amountAtomic: r.amount_atomic, cryptoLedgerId: cryptoEntry.id },
      });
      return { cryptoLedgerId: cryptoEntry.id, redemption: this.publicRedemption(this._get(id)) };
    });
  }

  // ---- Launch-Period Mailed Prize Payouts ----------------------------------

  _validateMailDetails(user, payload = {}) {
    const fullName = String(payload.fullName || '').trim().replace(/\s+/g, ' ');
    if (fullName.length < 2 || fullName.length > 120) {
      throw bad('INVALID_NAME', 'Please enter your full legal name (2–120 characters).');
    }
    const email = String(payload.email || user?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
      throw bad('INVALID_EMAIL', 'Please enter a valid email address for payout status updates.');
    }
    const phone = String(payload.phone || '').trim().slice(0, 32);
    if (phone && !/^[0-9+().\-\s]{7,32}$/.test(phone)) {
      throw bad('INVALID_PHONE', 'Please enter a valid phone number or leave it blank.');
    }
    const addressLine1 = String(payload.addressLine1 || '').trim().replace(/\s+/g, ' ');
    if (addressLine1.length < 4 || addressLine1.length > 160) {
      throw bad('INVALID_ADDRESS', 'Please enter your street mailing address.');
    }
    const addressLine2 = String(payload.addressLine2 || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    const city = String(payload.city || '').trim().replace(/\s+/g, ' ');
    if (city.length < 2 || city.length > 80) {
      throw bad('INVALID_CITY', 'Please enter a valid city.');
    }
    const state = String(payload.state || user?.state || '').trim().toUpperCase();
    if (!US_STATES.includes(state)) {
      throw bad('INVALID_STATE', 'Please select a valid U.S. state.');
    }
    if ((this.config.compliance?.blockedStates || []).includes(state)) {
      throw forbidden('RESTRICTED_JURISDICTION', `Prize payouts by mail are not available in ${state}.`);
    }
    const postalCode = String(payload.postalCode || '').trim().toUpperCase();
    if (!/^\d{5}(-\d{4})?$/.test(postalCode)) {
      throw bad('INVALID_POSTAL_CODE', 'Please enter a valid 5-digit U.S. ZIP code (e.g., 55110 or 55110-2669).');
    }
    const deliveryNotes = String(payload.deliveryNotes || '').trim().slice(0, 300);
    return { fullName, email, phone, addressLine1, addressLine2, city, state, postalCode, deliveryNotes };
  }

  _publicMailProfile(row) {
    if (!row) return null;
    return {
      fullName: row.full_name,
      email: row.email,
      phone: row.phone || '',
      addressLine1: row.address_line1,
      addressLine2: row.address_line2 || '',
      city: row.city,
      state: row.state,
      postalCode: row.postal_code,
      deliveryNotes: row.delivery_notes || '',
      updatedAt: row.updated_at,
    };
  }

  _publicMailPayout(row) {
    if (!row) return null;
    return {
      id: row.id,
      amountSc: row.amount_sc_cents / 100,
      amountUsd: row.amount_sc_cents / 100,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone || '',
      addressLine1: row.address_line1,
      addressLine2: row.address_line2 || '',
      city: row.city,
      state: row.state,
      postalCode: row.postal_code,
      deliveryNotes: row.delivery_notes || '',
      status: row.status,
      carrier: row.carrier || '',
      trackingNumber: row.tracking_number || '',
      reason: row.status === 'rejected' ? row.reason : null,
      mailedAt: row.mailed_at || null,
      completedAt: row.completed_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getMailProfile(userId) {
    const row = this.db.get('SELECT * FROM mail_payout_profiles WHERE user_id = ?', userId);
    return this._publicMailProfile(row);
  }

  saveMailProfile(user, payload = {}, { geo = null } = {}) {
    if (this.config.store?.entertainmentOnly) {
      throw forbidden('REDEMPTIONS_DISABLED', 'Redemptions are disabled in entertainment-only Gold Coins mode.');
    }
    this.accounts.assertCanPlaySc(user, geo);
    const clean = this._validateMailDetails(user, payload);
    const now = nowIso();
    this.db.run(
      `INSERT INTO mail_payout_profiles
         (user_id,full_name,email,phone,address_line1,address_line2,city,state,postal_code,delivery_notes,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         full_name = excluded.full_name,
         email = excluded.email,
         phone = excluded.phone,
         address_line1 = excluded.address_line1,
         address_line2 = excluded.address_line2,
         city = excluded.city,
         state = excluded.state,
         postal_code = excluded.postal_code,
         delivery_notes = excluded.delivery_notes,
         updated_at = excluded.updated_at`,
      user.id, clean.fullName, clean.email, clean.phone, clean.addressLine1, clean.addressLine2,
      clean.city, clean.state, clean.postalCode, clean.deliveryNotes, now
    );
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'MAIL_PROFILE_SAVED',
      targetType: 'mail_profile',
      targetId: user.id,
      details: { city: clean.city, state: clean.state, postalCode: clean.postalCode },
    });
    return { profile: this.getMailProfile(user.id) };
  }

  requestMailPayout(user, payload = {}, { geo = null } = {}) {
    if (this.config.store?.entertainmentOnly) {
      throw forbidden('REDEMPTIONS_DISABLED', 'Redemptions are disabled in entertainment-only Gold Coins mode.');
    }
    this.accounts.assertCanPlaySc(user, geo);
    const rc = this.config.redemptions;
    const idempotencyKey = String(payload.idempotencyKey || '').trim();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey)) {
      throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    }
    const cents = parseScToCents(payload.amountSc);
    if (cents < rc.minScCents) throw bad('BELOW_MINIMUM', `Minimum mailed payout is ${(rc.minScCents / 100).toFixed(2)} SC.`);
    if (cents > rc.maxScCentsPerRequest) throw bad('ABOVE_MAXIMUM', `Maximum per request is ${(rc.maxScCentsPerRequest / 100).toFixed(2)} SC.`);
    const clean = this._validateMailDetails(user, payload);

    return this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM mail_payout_requests WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.amount_sc_cents !== cents || dup.address_line1 !== clean.addressLine1 || dup.postal_code !== clean.postalCode) {
          throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different payout parameters.');
        }
        return { request: this._publicMailPayout(dup), profile: this.getMailProfile(user.id), replayed: true };
      }

      if (this.db.get("SELECT 1 x FROM mail_payout_requests WHERE user_id = ? AND status IN ('pending_review','approved','mailed')", user.id)) {
        throw conflict('MAIL_PAYOUT_IN_PROGRESS', 'You already have a mailed payout request being prepared. You will be notified as soon as it is dispatched.');
      }
      if (this.db.get("SELECT 1 x FROM redemptions WHERE user_id = ? AND status IN ('pending','under_review','approved','processing')", user.id)) {
        throw conflict('REDEMPTION_IN_PROGRESS', 'You already have a redemption in progress.');
      }

      const since = new Date(Date.now() - 86400e3).toISOString();
      const recentMail = this.db.get(
        "SELECT COUNT(*) n, COALESCE(SUM(amount_sc_cents),0) s FROM mail_payout_requests WHERE user_id = ? AND created_at >= ? AND status NOT IN ('rejected','cancelled')",
        user.id, since
      );
      const recentStd = this.db.get(
        "SELECT COUNT(*) n, COALESCE(SUM(amount_sc_cents),0) s FROM redemptions WHERE user_id = ? AND created_at >= ? AND status NOT IN ('rejected','failed','cancelled')",
        user.id, since
      );
      if ((recentMail.n + recentStd.n) >= rc.maxRequestsPerDay) {
        throw forbidden('VELOCITY_LIMIT', 'Daily payout request limit reached.');
      }
      if ((recentMail.s + recentStd.s + cents) > rc.dailyLimitScCents) {
        throw forbidden('DAILY_LIMIT', 'Daily payout limit reached.');
      }

      const w = this.ledger.getWallet(user.id);
      const redeemable = Math.max(0, w.sc - w.sc_unplayed);
      if (cents > redeemable) {
        throw new AppError(402, 'NOT_ELIGIBLE', `Only ${(redeemable / 100).toFixed(2)} SC is eligible to cash out right now (1× play-through applies to promotional SC).`);
      }

      const id = newId('mp');
      const now = nowIso();
      this.db.run(
        `INSERT INTO mail_payout_profiles
           (user_id,full_name,email,phone,address_line1,address_line2,city,state,postal_code,delivery_notes,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET
           full_name = excluded.full_name,
           email = excluded.email,
           phone = excluded.phone,
           address_line1 = excluded.address_line1,
           address_line2 = excluded.address_line2,
           city = excluded.city,
           state = excluded.state,
           postal_code = excluded.postal_code,
           delivery_notes = excluded.delivery_notes,
           updated_at = excluded.updated_at`,
        user.id, clean.fullName, clean.email, clean.phone, clean.addressLine1, clean.addressLine2,
        clean.city, clean.state, clean.postalCode, clean.deliveryNotes, now
      );

      this.db.run(
        `INSERT INTO mail_payout_requests
           (id,user_id,amount_sc_cents,full_name,email,phone,address_line1,address_line2,city,state,postal_code,delivery_notes,status,idempotency_key,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, user.id, cents, clean.fullName, clean.email, clean.phone, clean.addressLine1, clean.addressLine2,
        clean.city, clean.state, clean.postalCode, clean.deliveryNotes, 'pending_review', idempotencyKey, now, now
      );

      this.ledger.post({
        userId: user.id, type: 'REDEMPTION_RESERVE', currency: 'SC', bucket: 'AVAILABLE', amount: -cents,
        idempotencyKey: `mail_payout:${id}:reserve:out`, refType: 'mail_payout', refId: id,
        metadata: { channel: 'mail', city: clean.city, state: clean.state },
      });
      this.ledger.post({
        userId: user.id, type: 'REDEMPTION_RESERVE', currency: 'SC', bucket: 'HOLD', amount: cents,
        idempotencyKey: `mail_payout:${id}:reserve:in`, refType: 'mail_payout', refId: id,
        metadata: { channel: 'mail', city: clean.city, state: clean.state },
      });

      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'MAIL_PAYOUT_REQUESTED',
        targetType: 'mail_payout',
        targetId: id,
        details: { amountScCents: cents, city: clean.city, state: clean.state, postalCode: clean.postalCode },
      });

      return {
        request: this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id)),
        profile: this.getMailProfile(user.id),
        replayed: false,
      };
    });
  }

  listMailPayoutsForUser(userId) {
    return this.db
      .all('SELECT * FROM mail_payout_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', userId)
      .map((row) => this._publicMailPayout(row));
  }

  cancelMailPayout(user, id) {
    return this.db.tx(() => {
      const r = this.db.get('SELECT * FROM mail_payout_requests WHERE id = ? AND user_id = ?', id, user.id);
      if (!r) throw notFound('NOT_FOUND', 'Mailed payout request not found.');
      if (r.status !== 'pending_review') {
        throw conflict('BAD_STATE', 'Only requests awaiting review can be cancelled.');
      }
      const now = nowIso();
      const upd = this.db.run(
        "UPDATE mail_payout_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending_review'",
        now, id
      );
      if (upd.changes !== 1) throw conflict('BAD_STATE', 'Request changed concurrently.');
      this.ledger.post({
        userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'HOLD', amount: -r.amount_sc_cents,
        idempotencyKey: `mail_payout:${id}:cancel:out`, refType: 'mail_payout', refId: id,
      });
      this.ledger.post({
        userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'AVAILABLE', amount: r.amount_sc_cents,
        idempotencyKey: `mail_payout:${id}:cancel:in`, refType: 'mail_payout', refId: id,
      });
      this.audit.record({
        actorId: user.id, actorRole: user.role, action: 'MAIL_PAYOUT_CANCELLED', targetType: 'mail_payout', targetId: id,
        details: { amountScCents: r.amount_sc_cents },
      });
      return this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id));
    });
  }

  listAllMailPayouts({ status = null, limit = 200 } = {}) {
    const lim = Math.min(250, Math.max(1, Number(limit) || 200));
    if (status) {
      return this.db.all(
        `SELECT m.*, u.email account_email, u.kyc_status
         FROM mail_payout_requests m
         LEFT JOIN users u ON u.id = m.user_id
         WHERE m.status = ?
         ORDER BY m.created_at DESC LIMIT ?`,
        String(status), lim
      );
    }
    return this.db.all(
      `SELECT m.*, u.email account_email, u.kyc_status
       FROM mail_payout_requests m
       LEFT JOIN users u ON u.id = m.user_id
       ORDER BY m.created_at DESC LIMIT ?`,
      lim
    );
  }

  approveMailPayout(staff, id, { notes = '' } = {}) {
    return this.db.tx(() => {
      const r = this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id);
      if (!r) throw notFound('NOT_FOUND', 'Mailed payout request not found.');
      if (r.user_id === staff.id) throw forbidden('SELF_APPROVAL', 'You cannot approve your own payout.');
      if (r.status !== 'pending_review') throw conflict('BAD_STATE', `Cannot approve from ${r.status}.`);
      const now = nowIso();
      this.db.run(
        "UPDATE mail_payout_requests SET status = 'approved', reviewed_by = ?, admin_notes = ?, updated_at = ? WHERE id = ? AND status = 'pending_review'",
        staff.id, String(notes || r.admin_notes || '').slice(0, 300), now, id
      );
      this.audit.record({
        actorId: staff.id, actorRole: staff.role, action: 'MAIL_PAYOUT_APPROVED', targetType: 'mail_payout', targetId: id,
        details: { amountScCents: r.amount_sc_cents },
      });
      return this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id));
    });
  }

  markMailPayoutMailed(staff, id, { carrier = 'USPS', trackingNumber = '', notes = '' } = {}) {
    return this.db.tx(() => {
      const r = this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id);
      if (!r) throw notFound('NOT_FOUND', 'Mailed payout request not found.');
      if (r.user_id === staff.id) throw forbidden('SELF_APPROVAL', 'You cannot dispatch your own payout.');
      if (!['pending_review', 'approved'].includes(r.status)) throw conflict('BAD_STATE', `Cannot mark mailed from ${r.status}.`);
      const cleanCarrier = String(carrier || 'USPS').trim().slice(0, 40) || 'USPS';
      const cleanTracking = String(trackingNumber || '').trim().slice(0, 80);
      const now = nowIso();
      this.db.run(
        "UPDATE mail_payout_requests SET status = 'mailed', carrier = ?, tracking_number = ?, admin_notes = ?, reviewed_by = COALESCE(reviewed_by, ?), mailed_at = ?, updated_at = ? WHERE id = ?",
        cleanCarrier, cleanTracking, String(notes || r.admin_notes || '').slice(0, 300), staff.id, now, now, id
      );
      this.audit.record({
        actorId: staff.id, actorRole: staff.role, action: 'MAIL_PAYOUT_MAILED', targetType: 'mail_payout', targetId: id,
        details: { carrier: cleanCarrier, trackingNumber: cleanTracking || null },
      });
      return this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id));
    });
  }

  completeMailPayout(staff, id, { notes = '' } = {}) {
    return this.db.tx(() => {
      const r = this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id);
      if (!r) throw notFound('NOT_FOUND', 'Mailed payout request not found.');
      if (!['approved', 'mailed'].includes(r.status)) throw conflict('BAD_STATE', `Cannot complete from ${r.status}.`);
      const now = nowIso();
      this.ledger.post({
        userId: r.user_id, type: 'REDEMPTION_PAID', currency: 'SC', bucket: 'HOLD', amount: -r.amount_sc_cents,
        idempotencyKey: `mail_payout:${id}:paid`, refType: 'mail_payout', refId: id,
        metadata: { channel: 'mail', carrier: r.carrier || 'USPS', trackingNumber: r.tracking_number || null },
      });
      this.db.run(
        "UPDATE mail_payout_requests SET status = 'completed', admin_notes = ?, completed_at = ?, updated_at = ? WHERE id = ?",
        String(notes || r.admin_notes || '').slice(0, 300), now, now, id
      );
      this.audit.record({
        actorId: staff.id, actorRole: staff.role, action: 'MAIL_PAYOUT_COMPLETED', targetType: 'mail_payout', targetId: id,
        details: { amountScCents: r.amount_sc_cents, trackingNumber: r.tracking_number || null },
      });
      return this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id));
    });
  }

  rejectMailPayout(staff, id, reason) {
    if (!reason || String(reason).trim().length < 5) throw bad('REASON_REQUIRED', 'A reason (5+ characters) is required.');
    return this.db.tx(() => {
      const r = this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id);
      if (!r) throw notFound('NOT_FOUND', 'Mailed payout request not found.');
      if (!['pending_review', 'approved'].includes(r.status)) throw conflict('BAD_STATE', `Cannot reject from ${r.status}.`);
      const cleanReason = String(reason).trim().slice(0, 300);
      const now = nowIso();
      this.db.run(
        "UPDATE mail_payout_requests SET status = 'rejected', reason = ?, reviewed_by = ?, updated_at = ? WHERE id = ?",
        cleanReason, staff.id, now, id
      );
      this.ledger.post({
        userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'HOLD', amount: -r.amount_sc_cents,
        idempotencyKey: `mail_payout:${id}:reject:out`, refType: 'mail_payout', refId: id,
      });
      this.ledger.post({
        userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'AVAILABLE', amount: r.amount_sc_cents,
        idempotencyKey: `mail_payout:${id}:reject:in`, refType: 'mail_payout', refId: id,
      });
      this.audit.record({
        actorId: staff.id, actorRole: staff.role, action: 'MAIL_PAYOUT_REJECTED', targetType: 'mail_payout', targetId: id,
        details: { reason: cleanReason, amountScCents: r.amount_sc_cents },
      });
      return this._publicMailPayout(this.db.get('SELECT * FROM mail_payout_requests WHERE id = ?', id));
    });
  }

  // ---- internals -----------------------------------------------------------
  _get(id) {
    const r = this.db.get('SELECT * FROM redemptions WHERE id = ?', id);
    if (!r) throw notFound('NOT_FOUND', 'Redemption not found.');
    return r;
  }
  _own(userId, id) {
    const r = this._get(id);
    if (r.user_id !== userId) throw notFound('NOT_FOUND', 'Redemption not found.');
    return r;
  }
  _transition(r, to, actor, note) {
    const res = this.db.run('UPDATE redemptions SET status = ?, updated_at = ? WHERE id = ? AND status = ?', to, nowIso(), r.id, r.status);
    if (res.changes !== 1) throw conflict('BAD_STATE', 'Redemption changed concurrently.');
    this._event(r.id, r.status, to, actor, note);
  }
  _event(id, from, to, actor, note) {
    this.db.run('INSERT INTO redemption_events (redemption_id,from_status,to_status,actor_id,note,created_at) VALUES (?,?,?,?,?,?)', id, from, to, actor, note ?? null, nowIso());
  }
  _release(r, why) {
    this.ledger.post({ userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'HOLD', amount: -r.amount_sc_cents, idempotencyKey: `redeem:${r.id}:${why}:out`, refType: 'redemption', refId: r.id });
    this.ledger.post({ userId: r.user_id, type: 'REDEMPTION_RELEASE', currency: 'SC', bucket: 'AVAILABLE', amount: r.amount_sc_cents, idempotencyKey: `redeem:${r.id}:${why}:in`, refType: 'redemption', refId: r.id });
  }

  history(id) {
    return this.db.all('SELECT * FROM redemption_events WHERE redemption_id = ? ORDER BY seq', id);
  }
}

export { TERMINAL, ACTIVE };
