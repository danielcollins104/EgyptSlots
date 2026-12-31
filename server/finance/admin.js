import { bad, forbidden, notFound, parseScToCents } from './ledger.js';

/**
 * Staff-facing financial operations. Callers (the router) enforce role + password step-up;
 * every mutation below writes to the hash-chained audit log, and ALL balance changes go through the ledger
 * as new rows - historical records can never be edited or deleted (enforced by DB triggers).
 */
export class AdminService {
  constructor({ db, ledger, audit, accounts, payments, redemptions, gateway, config, nowpaymentsPayouts = null, embeddedWallet = null, onOffRamp = null, rewards = null, progression = null, events = null, analytics = null }) {
    Object.assign(this, { db, ledger, audit, accounts, payments, redemptions, gateway, config, nowpaymentsPayouts, embeddedWallet, onOffRamp, rewards, progression, events, analytics });
  }

  purchases({ status, q, provider, limit = 100 } = {}) {
    const where = [];
    const params = [];
    if (status) { where.push('status = ?'); params.push(String(status)); }
    if (provider) { where.push('provider = ?'); params.push(String(provider)); }
    if (q) {
      const like = `%${String(q).trim()}%`;
      where.push('(id LIKE ? OR user_id LIKE ? OR COALESCE(provider_ref, \'\') LIKE ? OR package_id LIKE ?)');
      params.push(like, like, like, like);
    }
    const lim = Math.min(250, Math.max(1, Number(limit) || 100));
    const sql = `SELECT * FROM payment_intents ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
    return this.db.all(sql, ...params, lim).map((r) => ({ ...r, metadata: undefined }));
  }

  redemptionList({ status, limit = 200 } = {}) {
    if (status) return this.redemptions.queue([status]);
    return this.db.all(
      `SELECT r.*, u.email, u.kyc_status,
              np.withdrawal_id np_withdrawal_id, np.batch_withdrawal_id np_batch_id, np.np_status, np.crypto_amount np_crypto_amount, np.verified_at np_verified_at
       FROM redemptions r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN nowpayments_payouts np ON np.redemption_id = r.id
       ORDER BY r.created_at DESC LIMIT ?`,
      limit
    ).map((r) => ({ ...r, risk_flags: JSON.parse(r.risk_flags || '[]') }));
  }

  paymentsSummary() {
    const byStatus = this.db.all(
      'SELECT status, COUNT(*) count, COALESCE(SUM(amount_usd_cents),0) usd_cents FROM payment_intents GROUP BY status'
    );
    const statusMap = Object.fromEntries(byStatus.map((r) => [r.status, { count: r.count, usdCents: r.usd_cents }]));
    const byMethod = this.db.all(
      "SELECT provider, method, COUNT(*) count, COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_usd_cents ELSE 0 END),0) succeeded_usd_cents, SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) succeeded_count FROM payment_intents GROUP BY provider, method ORDER BY succeeded_usd_cents DESC, count DESC"
    );
    const cryptoStatuses = this.db.all(
      "SELECT provider, method, status, COUNT(*) count, COALESCE(SUM(amount_usd_cents),0) usd_cents FROM payment_intents WHERE provider IN ('nowpayments','crypto','embedded_wallet') GROUP BY provider, method, status ORDER BY count DESC"
    );
    const webhookErrCount =
      this.db.get("SELECT COUNT(*) n FROM payment_events WHERE outcome IN ('verification_failed','amount_mismatch','underpaid','unknown_intent')").n +
      this.db.get("SELECT COUNT(*) n FROM payout_events WHERE outcome IN ('unknown_redemption','address_mismatch','released')").n +
      this.db.get("SELECT COUNT(*) n FROM audit_log WHERE action IN ('WEBHOOK_REJECTED','PAYOUT_WEBHOOK_REJECTED')").n;

    const grossSalesCents = (statusMap.succeeded?.usdCents || 0) + (statusMap.refunded?.usdCents || 0) + (statusMap.disputed?.usdCents || 0);
    const refundedCents = statusMap.refunded?.usdCents || 0;
    const netSalesCents = statusMap.succeeded?.usdCents || 0;

    return {
      counts: {
        succeeded: statusMap.succeeded?.count || 0,
        pending: (statusMap.pending?.count || 0) + (statusMap.created?.count || 0),
        failed: statusMap.failed?.count || 0,
        expired: statusMap.expired?.count || 0,
        review: statusMap.review?.count || 0,
        refunded: statusMap.refunded?.count || 0,
        disputed: statusMap.disputed?.count || 0,
      },
      sales: {
        grossUsdCents: grossSalesCents,
        refundedUsdCents: refundedCents,
        netUsdCents: netSalesCents,
      },
      methodBreakdown: byMethod,
      cryptoPayments: cryptoStatuses,
      webhookErrorCount: webhookErrCount,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Safe non-secret provider configuration status for the admin dashboard. NEVER exposes tokens/keys/passwords. */
  providerStatus() {
    const st = this.config.providers.stripe || {};
    const np = this.config.providers.nowpayments || {};
    const enabled = this.config.providers.enabled || [];
    const redMethods = this.config.redemptions.enabledMethods || [];
    const stripeProv = this.payments.providers.get('stripe');
    return {
      environment: this.config.nodeEnv,
      storeMode: this.config.store?.mode || 'sweepstakes',
      entertainmentOnly: Boolean(this.config.store?.entertainmentOnly),
      enabledPaymentProviders: enabled,
      enabledRedemptionMethods: redMethods,
      stripe: {
        enabled: enabled.includes('stripe'),
        configured: Boolean(stripeProv?.configured),
        mode:
          stripeProv?.mode ||
          (/^(sk|rk)_live_/.test(st.secretKey || '') ? 'live' : /^(sk|rk)_test_/.test(st.secretKey || '') ? 'test' : 'unconfigured'),
        apiVersion: st.apiVersion || 'account_default',
        hasSecretKey: Boolean(st.secretKey && /^(sk|rk)_(live|test)_/.test(st.secretKey)),
        hasPublishableKey: Boolean(st.publishableKey && /^pk_(live|test)_/.test(st.publishableKey)),
        hasWebhookSecret: Boolean(st.webhookSecret && /^whsec_/.test(st.webhookSecret)),
        methods: stripeProv?.methods || [],
      },
      nowpayments: {
        enabled: enabled.includes('nowpayments'),
        configured: this.payments.providers.has('nowpayments'),
        environment: np.environment || 'production',
        hasApiKey: Boolean(np.apiKey),
        hasIpnSecret: Boolean(np.ipnSecret),
        ipnUrlConfigured: Boolean(np.ipnUrl),
        payCurrencies: this.payments.providers.get('nowpayments')?.methods || [],
        payoutsEnabled: Boolean(this.nowpaymentsPayouts?.enabled),
        payoutsMethodEnabled: redMethods.includes('nowpayments'),
        hasPayoutCredentials: Boolean(np.email && np.password),
        payoutIpnUrlConfigured: Boolean(np.payoutIpnUrl),
        payoutCurrencies: this.nowpaymentsPayouts?.currencies || [],
      },
      selfHostedCrypto: {
        enabled: Boolean(this.gateway?.enabled),
        networks: Object.keys(this.gateway?.networks || {}),
        hasTreasuryAddress: Boolean(this.config.crypto?.treasuryAddress),
      },
      payoutAdapters: this.redemptions.methods().adapters || [],
      embeddedWallet: {
        enabled: Boolean(this.embeddedWallet?.enabled),
        provider: this.embeddedWallet?.adapter?.id || null,
        defaultAsset: this.embeddedWallet?.defaultAsset || 'usdc_base',
        enabledAssets: this.embeddedWallet?.enabledAssets || [],
        turnkeyConfigured: Boolean(this.embeddedWallet?.adapters?.get('turnkey')?.configured),
        privyConfigured: Boolean(this.embeddedWallet?.adapters?.get('privy')?.configured),
      },
      onOffRamp: {
        onRampEnabled: Boolean(this.onOffRamp?.buyProviders?.size > 0),
        offRampEnabled: Boolean(this.onOffRamp?.sellProviders?.size > 0),
        buyProviders: [...(this.onOffRamp?.buyProviders?.keys() || [])],
        sellProviders: [...(this.onOffRamp?.sellProviders?.keys() || [])],
        coinbaseConfigured: Boolean(this.config.onOffRamp?.coinbase?.apiKeyName && this.config.onOffRamp?.coinbase?.apiPrivateKey),
        moonpayConfigured: Boolean(this.config.onOffRamp?.moonpay?.publishableKey && this.config.onOffRamp?.moonpay?.secretKey),
      },
      sandbox: {
        enabled: this.payments.providers.has('sandbox'),
        blockedInProduction: true,
      },
    };
  }

  /** Safe CSV cell escaping against spreadsheet formula injection (`=`, `+`, `-`, `@`). */
  _csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  exportTransactionsCsv({ actor, type = 'purchases', q = '', status = '', limit = 500 } = {}) {
    const lim = Math.min(1000, Math.max(1, Number(limit) || 500));
    const kind = String(type || 'purchases').toLowerCase();
    let cols, rows;
    if (kind === 'redemptions') {
      cols = ['id', 'user_id', 'email', 'amount_sc_cents', 'method', 'network', 'token', 'destination_address', 'status', 'tx_hash', 'reason', 'created_at', 'updated_at'];
      rows = this.redemptionList({ status: status || undefined, limit: lim });
    } else if (kind === 'mail_payouts') {
      cols = ['id', 'user_id', 'full_name', 'email', 'phone', 'amount_sc_cents', 'address_line1', 'address_line2', 'city', 'state', 'postal_code', 'delivery_notes', 'status', 'carrier', 'tracking_number', 'reason', 'mailed_at', 'completed_at', 'created_at'];
      rows = this.redemptions.listAllMailPayouts({ status: status || undefined, limit: lim });
    } else if (kind === 'ledger') {
      cols = ['id', 'user_id', 'type', 'currency', 'bucket', 'amount', 'balance_before', 'balance_after', 'status', 'ref_type', 'ref_id', 'created_at'];
      rows = q
        ? this.db.all('SELECT * FROM ledger WHERE user_id = ? ORDER BY seq DESC LIMIT ?', String(q).trim(), lim)
        : this.db.all('SELECT * FROM ledger ORDER BY seq DESC LIMIT ?', lim);
    } else {
      cols = ['id', 'user_id', 'provider', 'method', 'package_id', 'amount_usd_cents', 'gc', 'sc_bonus_cents', 'status', 'provider_ref', 'failure_reason', 'created_at', 'credited_at'];
      rows = this.purchases({ status: status || undefined, q: q || undefined, limit: lim });
    }
    const header = cols.join(',');
    const lines = rows.map((r) => cols.map((c) => this._csvCell(r[c])).join(','));
    const csv = [header, ...lines].join('\r\n');
    this.audit.record({
      actorId: actor?.id || 'system',
      actorRole: actor?.role || 'FINANCE',
      action: 'ADMIN_EXPORT_TRANSACTIONS',
      targetType: 'export',
      targetId: kind,
      details: { count: rows.length, status: status || null, query: q ? String(q).slice(0, 64) : null },
    });
    return { type: kind, count: rows.length, filename: `egyptslots_${kind}_${new Date().toISOString().slice(0, 10)}.csv`, csv };
  }

  webhookErrors(limit = 100) {
    const lim = Math.min(200, Math.max(1, Number(limit) || 100));
    const paymentEvents = this.db.all(
      "SELECT seq, provider, event_id, intent_id, type, outcome, received_at FROM payment_events WHERE outcome IN ('verification_failed','amount_mismatch','underpaid','unknown_intent') ORDER BY seq DESC LIMIT ?",
      lim
    );
    const payoutEvents = this.db.all(
      "SELECT seq, provider, event_id, redemption_id, withdrawal_id, status, outcome, received_at FROM payout_events WHERE outcome IN ('unknown_redemption','address_mismatch','released') ORDER BY seq DESC LIMIT ?",
      lim
    );
    const rejected = this.db.all(
      "SELECT seq, action, target_id provider, details, created_at FROM audit_log WHERE action IN ('WEBHOOK_REJECTED','PAYOUT_WEBHOOK_REJECTED','PAYMENT_VERIFICATION_FAILED','PAYMENT_UNDERPAID','PAYMENT_AMOUNT_MISMATCH','PAYOUT_ADDRESS_MISMATCH') ORDER BY seq DESC LIMIT ?",
      lim
    );
    return { paymentEvents, payoutEvents, rejected };
  }

  failedPayments() {
    return this.db
      .all("SELECT * FROM payment_intents WHERE status IN ('failed','expired','review','disputed','refunded') ORDER BY updated_at DESC LIMIT 200")
      .map((r) => ({ ...r, metadata: undefined }));
  }

  cryptoTransfers(status) {
    return this.db.all(`SELECT * FROM crypto_transfers ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT 200`, ...(status ? [status] : []));
  }

  playerLedger(userId, limit = 200) {
    if (!this.accounts.getUser(userId)) throw notFound('NOT_FOUND', 'Player not found.');
    return this.ledger.history(userId, limit);
  }

  playerOverview(userId) {
    const u = this.accounts.getUser(userId);
    if (!u) throw notFound('NOT_FOUND', 'Player not found.');
    return {
      user: { ...this.accounts.publicUser(u), createdAt: u.created_at },
      balance: this.accounts.balance(userId),
      purchases: this.payments.listForUser(userId),
      redemptions: this.redemptions.listForUser(userId),
      recentAudit: this.db.all("SELECT action, created_at, actor_id FROM audit_log WHERE target_id = ? OR actor_id = ? ORDER BY seq DESC LIMIT 50", userId, userId),
    };
  }

  reconciliation() {
    const ledgerChain = this.ledger.verifyChain();
    const wallets = this.ledger.reconcile();
    const auditChain = this.audit.verify();
    const payments = this.payments.reconciliationReport();
    const cryptoLedgerChain = this.embeddedWallet ? this.embeddedWallet.verifyCryptoChain() : { valid: true };
    const cryptoWallets = this.embeddedWallet ? this.embeddedWallet.reconcileCryptoBalances() : { ok: true, problems: [] };
    const unmatched = this.db.get("SELECT COUNT(*) n FROM crypto_transfers WHERE status = 'unmatched'").n;
    const liabilities = this.db.get('SELECT COALESCE(SUM(sc),0) sc, COALESCE(SUM(sc_hold),0) hold, COALESCE(SUM(gc),0) gc FROM wallets');
    return {
      ok: ledgerChain.valid && wallets.ok && auditChain.valid && payments.consistent && cryptoLedgerChain.valid && cryptoWallets.ok,
      ledgerChain, wallets, auditChain, payments, cryptoLedgerChain, cryptoWallets,
      trialBalance: this.ledger.trialBalance(), unmatchedCryptoTransfers: unmatched,
      scLiabilityUsd: (liabilities.sc + liabilities.hold) / 100, gcOutstanding: liabilities.gc,
      generatedAt: new Date().toISOString(),
    };
  }

  embeddedWallets(limit = 100) {
    const lim = Math.min(250, Math.max(1, Number(limit) || 100));
    const rows = this.db.all(
      `SELECT w.id, w.user_id, u.email, w.provider, w.evm_address, w.sol_address, w.btc_address, w.preferred_asset, w.status, w.freeze_reason, w.created_at
       FROM embedded_wallets w
       LEFT JOIN users u ON u.id = w.user_id
       ORDER BY w.created_at DESC LIMIT ?`,
      lim
    );
    const bals = this.db.all('SELECT user_id, asset, amount_atomic FROM crypto_wallet_balances');
    const byUser = new Map();
    for (const b of bals) {
      if (!byUser.has(b.user_id)) byUser.set(b.user_id, {});
      byUser.get(b.user_id)[b.asset] = b.amount_atomic;
    }
    return rows.map((r) => ({ ...r, balancesAtomic: byUser.get(r.user_id) || {} }));
  }

  onRampOrders(limit = 100) {
    const lim = Math.min(250, Math.max(1, Number(limit) || 100));
    return this.db.all(
      `SELECT o.id, o.user_id, u.email, o.provider, o.asset, o.network, o.fiat_usd_cents, o.fee_usd_cents, o.payment_method, o.status, o.target_package_id, o.tx_hash, o.failure_reason, o.created_at, o.completed_at
       FROM onramp_orders o
       LEFT JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC LIMIT ?`,
      lim
    );
  }

  offRampOrders(limit = 100) {
    const lim = Math.min(250, Math.max(1, Number(limit) || 100));
    return this.db.all(
      `SELECT o.id, o.user_id, u.email, o.provider, o.asset, o.network, o.fiat_usd_cents, o.fee_usd_cents, o.payout_method, o.status, o.tx_hash, o.failure_reason, o.created_at, o.completed_at
       FROM offramp_orders o
       LEFT JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC LIMIT ?`,
      lim
    );
  }

  setKyc(staff, userId, status, note) {
    if (!['none', 'pending', 'verified', 'rejected'].includes(status)) throw bad('INVALID_STATUS', 'Invalid KYC status.');
    const u = this.accounts.getUser(userId);
    if (!u) throw notFound('NOT_FOUND', 'Player not found.');
    if (u.id === staff.id) throw forbidden('SELF_ACTION', 'Staff cannot change their own verification.');
    this.db.run('UPDATE users SET kyc_status = ? WHERE id = ?', status, userId);
    this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'KYC_SET', targetType: 'user', targetId: userId, details: { from: u.kyc_status, to: status, note } });
    return { userId, kycStatus: status };
  }

  setAccountStatus(staff, userId, status, reason) {
    if (!['active', 'frozen', 'closed'].includes(status)) throw bad('INVALID_STATUS', 'Invalid status.');
    if (!reason || String(reason).length < 5) throw bad('REASON_REQUIRED', 'A reason is required.');
    const u = this.accounts.getUser(userId);
    if (!u || u.role !== 'PLAYER') throw notFound('NOT_FOUND', 'Player not found.');
    this.db.run('UPDATE users SET status = ? WHERE id = ?', status, userId);
    this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'ACCOUNT_STATUS', targetType: 'user', targetId: userId, details: { from: u.status, to: status, reason } });
    return { userId, status };
  }

  /** Corrections are NEW ledger rows (never edits), capped, reasoned, and audited. ADMIN role only. */
  adjustBalance(staff, { userId, currency, amount, reason }) {
    if (staff.role !== 'ADMIN') throw forbidden('FORBIDDEN', 'Administrator role required.');
    if (!reason || String(reason).length < 10) throw bad('REASON_REQUIRED', 'A detailed reason (10+ chars) is required.');
    if (userId === staff.id) throw forbidden('SELF_ACTION', 'You cannot adjust your own wallet.');
    const u = this.accounts.getUser(userId);
    if (!u) throw notFound('NOT_FOUND', 'Player not found.');
    let units;
    if (currency === 'SC') {
      const neg = typeof amount === 'string' ? amount.startsWith('-') : Number(amount) < 0;
      units = parseScToCents(String(amount).replace('-', '')) * (neg ? -1 : 1);
      if (Math.abs(units) > this.config.admin.adjustMaxScCents) throw forbidden('LIMIT_EXCEEDED', 'Adjustment exceeds the per-action cap.');
    } else if (currency === 'GC') {
      units = Number(amount);
      if (!Number.isSafeInteger(units)) throw bad('INVALID_AMOUNT', 'GC amount must be an integer.');
      if (Math.abs(units) > this.config.admin.adjustMaxGc) throw forbidden('LIMIT_EXCEEDED', 'Adjustment exceeds the per-action cap.');
    } else throw bad('INVALID_CURRENCY', 'Invalid currency.');
    if (units === 0) throw bad('INVALID_AMOUNT', 'Amount cannot be zero.');

    return this.db.tx(() => {
      const key = `admin-adjust:${Date.now()}:${Math.random().toString(36).slice(2)}`;
      const { entry } = this.ledger.post({ userId, type: 'ADMIN_ADJUSTMENT', currency, amount: units, idempotencyKey: key, refType: 'admin', refId: staff.id, metadata: { reason, adminId: staff.id } });
      this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'ADMIN_ADJUSTMENT', targetType: 'user', targetId: userId, details: { currency, units, reason, ledgerId: entry.id } });
      return { ledgerId: entry.id, balanceAfter: entry.balance_after };
    });
  }

  resolveCryptoTransfer(staff, transferId, body) {
    const res = this.gateway.resolveTransfer(transferId, body || {});
    this.audit.record({ actorId: staff.id, actorRole: staff.role, action: 'CRYPTO_TRANSFER_RESOLVED', targetType: 'crypto_transfer', targetId: transferId, details: { ...body, result: res.status } });
    return res;
  }

  auditTrail(limit) { return this.audit.list(limit); }

  /**
   * Non-RNG Game, Reward, Cosmetic & Achievement Configuration Store.
   * Strictly forbids any key referencing RNG, odds, RTP, or payout manipulation.
   */
  listConfig() {
    const rows = this.db.all('SELECT key, category, value_json, updated_by, updated_at FROM admin_config ORDER BY category, key');
    return rows.map((r) => {
      let value = {};
      try { value = JSON.parse(r.value_json || '{}'); } catch {}
      return { key: r.key, category: r.category, value, updatedBy: r.updated_by, updatedAt: r.updated_at };
    });
  }

  setConfig(staff, { key, category = 'game', value }) {
    if (staff.role !== 'ADMIN') throw forbidden('FORBIDDEN', 'Administrator role required.');
    const k = String(key || '').trim();
    if (!/^[a-z0-9_.-]{3,64}$/i.test(k)) throw bad('INVALID_KEY', 'Config key must be 3–64 characters.');
    if (/(rng|odds|rtp|payout|win_rate|seed)/i.test(k)) {
      throw forbidden('RNG_CONFIG_PROHIBITED', 'RNG, odds, RTP, and payout parameters are immutable and cannot be modified via admin config.');
    }
    const cat = ['game', 'rewards', 'cosmetics', 'achievements', 'social', 'promo'].includes(category) ? category : 'game';
    if (value === undefined || typeof value !== 'object' || value === null) {
      throw bad('INVALID_VALUE', 'Configuration value must be a JSON object.');
    }
    const now = new Date().toISOString();
    const serialized = JSON.stringify(value);
    this.db.run(
      `INSERT INTO admin_config (key, category, value_json, updated_by, updated_at)
       VALUES (?,?,?,?,?)
       ON CONFLICT(key) DO UPDATE SET category = excluded.category, value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      k, cat, serialized, staff.id, now
    );
    this.audit.record({
      actorId: staff.id,
      actorRole: staff.role,
      action: 'ADMIN_CONFIG_UPDATED',
      targetType: 'admin_config',
      targetId: k,
      details: { category: cat, value },
    });
    return { key: k, category: cat, value, updatedBy: staff.id, updatedAt: now };
  }

  listFlaggedCommunityMessages(limit = 50) {
    return this.db.all(
      `SELECT id, channel, user_id, author_alias, message_type, body, moderation_status, reports_count, created_at
       FROM community_messages
       WHERE moderation_status = 'flagged' OR reports_count > 0
       ORDER BY reports_count DESC, created_at DESC LIMIT ?`,
      Math.min(100, Math.max(1, Number(limit) || 50))
    );
  }

  moderateCommunityMessage(staff, messageId, status) {
    if (!['approved', 'flagged', 'removed'].includes(status)) {
      throw bad('INVALID_STATUS', 'Status must be approved, flagged, or removed.');
    }
    const row = this.db.get('SELECT * FROM community_messages WHERE id = ?', String(messageId || ''));
    if (!row) throw notFound('MESSAGE_NOT_FOUND', 'Message not found.');
    this.db.run('UPDATE community_messages SET moderation_status = ? WHERE id = ?', status, row.id);
    this.audit.record({
      actorId: staff.id,
      actorRole: staff.role,
      action: 'ADMIN_MODERATE_MESSAGE',
      targetType: 'community_message',
      targetId: row.id,
      details: { from: row.moderation_status, to: status },
    });
    return { id: row.id, moderationStatus: status };
  }
}
