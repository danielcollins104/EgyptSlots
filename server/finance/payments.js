import { SWEEPSTAKES_CONFIG, calculateCustomPackage } from '../../src/config/sweepstakesConfig.js';
import { AppError, bad, conflict, forbidden, notFound, newId, nowIso } from './ledger.js';
import { WebhookSignatureError, sandboxProvider, squareProvider } from './providers.js';
import { nowPaymentsProvider } from './nowpayments.js';
import { stripeProvider } from './stripe.js';
import { nmiProvider, assertOpaquePaymentToken, normalizeCardBrand } from './nmi.js';

const STOREFRONT_PACKAGES = () => [
  ...(SWEEPSTAKES_CONFIG.storePackages || []),
  ...(SWEEPSTAKES_CONFIG.featuredRoyalPackage ? [SWEEPSTAKES_CONFIG.featuredRoyalPackage] : []),
  ...(SWEEPSTAKES_CONFIG.highRollerPackages || []),
];

export const FIRST_PURCHASE_WELCOME_PACKAGE = {
  id: 'pkg_welcome',
  tierTitle: 'Welcome',
  tagline: 'First-Purchase Welcome Offer · 2x Gold Coins',
  priceUsd: 9.99,
  originalPriceUsd: 19.99,
  goldCoins: 50000,
  regularGoldCoins: 25000,
  badge: 'FIRST PURCHASE · 2X GOLD COINS',
  image: '/assets/store/pkg_welcome.jpg',
  firstPurchaseOnly: true,
};

const ALL_PACKAGES = () => [
  FIRST_PURCHASE_WELCOME_PACKAGE,
  ...STOREFRONT_PACKAGES(),
  ...(SWEEPSTAKES_CONFIG.rescuePackages || []),
];

function singleWordTitle(raw, fallback = 'Bundle') {
  const word = String(raw || '').trim().split(/\s+/)[0] || '';
  return word.replace(/[^A-Za-z0-9]/g, '') || fallback;
}

function sanitizeGcBadge(badge) {
  if (!badge) return null;
  const cleaned = String(badge)
    .replace(/\s*[•·|-]?\s*\+\d+%\s*(?:(?:EXTRA|BONUS)\s*)*(?:SC|BONUS)?/gi, '')
    .replace(/\b(?:FREE\s+)?(?:REDEEMABLE\s+)?SC\b/gi, '')
    .replace(/^[\s•·|-]+|[\s•·|-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || null;
}

/** Free promotional SC equals the nearest whole dollar spent (e.g. $19.99 -> 20 SC = 2000 cents). */
export function computeBonusScWhole(priceUsd) {
  const n = Number(priceUsd);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** Prices/coin amounts are ALWAYS resolved here from server-side config - never from the request. */
export function resolvePackage(packageId, customUsd, maxUsdCents, { entertainmentOnly = false } = {}) {
  let pkg = ALL_PACKAGES().find((p) => p.id === packageId);
  if (!pkg && String(packageId || '').startsWith('pkg_custom')) {
    const usd = Number(customUsd);
    if (!Number.isFinite(usd) || usd < 1 || usd * 100 > maxUsdCents) throw bad('INVALID_AMOUNT', 'Custom amount out of range.');
    pkg = calculateCustomPackage(usd);
  }
  if (!pkg) throw bad('UNKNOWN_PACKAGE', 'Unknown package.');
  return {
    id: pkg.id,
    title: pkg.tierTitle || pkg.tagline || pkg.id,
    amountUsdCents: Math.round(pkg.priceUsd * 100),
    gc: Math.round(pkg.goldCoins),
    scBonusCents: entertainmentOnly ? 0 : computeBonusScWhole(pkg.priceUsd) * 100,
    firstPurchaseOnly: Boolean(pkg.firstPurchaseOnly),
  };
}

export class PaymentService {
  constructor({ db, ledger, audit, accounts, config, fetchImpl }) {
    Object.assign(this, { db, ledger, audit, accounts, config });
    this.providers = new Map();
    const enabled = config.providers.enabled || [];
    if (enabled.includes('sandbox') && !config.isProd) this.providers.set('sandbox', sandboxProvider(config));
    if (enabled.includes('stripe')) {
      const st = stripeProvider(config, fetchImpl);
      if (st.configured) this.providers.set('stripe', st);
    }
    if (enabled.includes('square')) {
      const sq = squareProvider(config, fetchImpl);
      if (sq.configured) this.providers.set('square', sq);
    }
    if (enabled.includes('nowpayments')) {
      const np = nowPaymentsProvider(config, fetchImpl);
      if (np.configured) this.providers.set('nowpayments', np);
    }
    if (enabled.includes('nmi')) {
      const nmi = nmiProvider(config, fetchImpl);
      if (nmi.configured) this.providers.set('nmi', nmi);
    }
    this.crypto = null; // set by CryptoGateway when enabled
  }

  registerProvider(p) {
    if (!p || !p.id) return;
    this.providers.set(p.id, p);
  }

  listPackages() {
    const gcOnly = Boolean(this.config.store?.entertainmentOnly);
    const maxCents = this.config.purchases.maxUsdCents;
    const seenPrices = new Set();
    return STOREFRONT_PACKAGES()
      .filter((p) => Math.round(p.priceUsd * 100) <= maxCents)
      .filter((p) => {
        const cents = Math.round(p.priceUsd * 100);
        if (seenPrices.has(cents)) return false;
        seenPrices.add(cents);
        return true;
      })
      .map((p) => ({
        id: p.id,
        title: singleWordTitle(p.tierTitle, p.id),
        priceUsd: p.priceUsd,
        gc: p.goldCoins,
        sc: gcOnly ? 0 : computeBonusScWhole(p.priceUsd),
        badge: gcOnly ? sanitizeGcBadge(p.badge) : p.badge,
        image: p.image || '/assets/store/pkg_starter.jpg',
      }));
  }

  isFirstPurchaseEligible(userId) {
    if (!userId) return true;
    const prior = this.db.get("SELECT 1 x FROM payment_intents WHERE user_id = ? AND status = 'succeeded' LIMIT 1", userId);
    return !prior;
  }

  getFirstPurchaseOffer(userId = null) {
    const gcOnly = Boolean(this.config.store?.entertainmentOnly);
    const maxCents = this.config.purchases.maxUsdCents;
    const p = FIRST_PURCHASE_WELCOME_PACKAGE;
    if (Math.round(p.priceUsd * 100) > maxCents) return null;
    const eligible = this.isFirstPurchaseEligible(userId);
    return {
      eligible,
      id: p.id,
      title: singleWordTitle(p.tierTitle, p.id),
      label: 'First-Purchase Welcome Offer',
      priceUsd: p.priceUsd,
      originalPriceUsd: p.originalPriceUsd,
      gc: p.goldCoins,
      regularGc: p.regularGoldCoins,
      sc: gcOnly ? 0 : computeBonusScWhole(p.priceUsd),
      badge: gcOnly ? sanitizeGcBadge(p.badge) : p.badge,
      image: p.image,
      firstPurchaseOnly: true,
    };
  }

  listMethods() {
    return [...this.providers.values()].map((p) => ({
      provider: p.id,
      label: p.label,
      methods: p.methods,
      ...(p.methodMeta ? { methodMeta: p.methodMeta } : {}),
    }));
  }

  getExpressConfig() {
    const nmi = this.providers.get('nmi');
    if (nmi?.publicConfig) return nmi.publicConfig();
    return {
      enabled: false,
      provider: 'nmi',
      tokenizationKey: null,
      collectJsUrl: null,
      applePayEnabled: false,
      googlePayEnabled: false,
      googleMerchantId: null,
      allowSavedCards: false,
    };
  }

  publicSavedCard(r) {
    return {
      id: r.id,
      provider: r.provider,
      brand: r.brand,
      last4: r.last4,
      expMonth: r.exp_month ?? null,
      expYear: r.exp_year ?? null,
      label: r.label || `${String(r.brand || 'Card').toUpperCase()} •••• ${r.last4}`,
      isDefault: Boolean(r.is_default),
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at || null,
    };
  }

  listSavedCards(userId) {
    return this.db
      .all(
        'SELECT * FROM saved_payment_methods WHERE user_id = ? AND revoked_at IS NULL ORDER BY is_default DESC, COALESCE(last_used_at, created_at) DESC LIMIT 10',
        userId
      )
      .map((r) => this.publicSavedCard(r));
  }

  setDefaultSavedCard(user, cardId) {
    const card = this.db.get(
      'SELECT * FROM saved_payment_methods WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      cardId,
      user.id
    );
    if (!card) throw notFound('CARD_NOT_FOUND', 'Saved card not found.');
    this.db.tx(() => {
      this.db.run('UPDATE saved_payment_methods SET is_default = 0 WHERE user_id = ? AND revoked_at IS NULL', user.id);
      this.db.run('UPDATE saved_payment_methods SET is_default = 1 WHERE id = ? AND user_id = ?', card.id, user.id);
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'SAVED_CARD_DEFAULT_UPDATED',
        targetType: 'saved_payment_method',
        targetId: card.id,
        details: { provider: card.provider, brand: card.brand, last4: card.last4 },
      });
    });
    return { cards: this.listSavedCards(user.id) };
  }

  async removeSavedCard(user, cardId) {
    const card = this.db.get(
      'SELECT * FROM saved_payment_methods WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      cardId,
      user.id
    );
    if (!card) throw notFound('CARD_NOT_FOUND', 'Saved card not found.');
    const now = nowIso();
    this.db.tx(() => {
      this.db.run(
        'UPDATE saved_payment_methods SET revoked_at = ?, is_default = 0 WHERE id = ? AND user_id = ?',
        now,
        card.id,
        user.id
      );
      if (card.is_default) {
        const next = this.db.get(
          'SELECT id FROM saved_payment_methods WHERE user_id = ? AND revoked_at IS NULL ORDER BY COALESCE(last_used_at, created_at) DESC LIMIT 1',
          user.id
        );
        if (next) this.db.run('UPDATE saved_payment_methods SET is_default = 1 WHERE id = ?', next.id);
      }
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'SAVED_CARD_REMOVED',
        targetType: 'saved_payment_method',
        targetId: card.id,
        details: { provider: card.provider, brand: card.brand, last4: card.last4 },
      });
    });
    const prov = this.providers.get(card.provider);
    if (prov?.deleteVaultCustomer && card.vault_id) {
      await prov.deleteVaultCustomer(card.vault_id).catch(() => {});
    }
    return { cards: this.listSavedCards(user.id) };
  }

  _upsertSavedCard(user, { provider, vaultId, brand, last4, expMonth = null, expYear = null }) {
    if (!vaultId || !last4) return null;
    const now = nowIso();
    const normBrand = normalizeCardBrand(brand);
    const cleanLast4 = String(last4).replace(/\D/g, '').slice(-4) || '••••';
    const label = `${normBrand === 'card' ? 'Card' : normBrand.toUpperCase()} •••• ${cleanLast4}`;
    const existing = this.db.get(
      'SELECT * FROM saved_payment_methods WHERE user_id = ? AND provider = ? AND vault_id = ?',
      user.id,
      provider,
      String(vaultId)
    );
    if (existing) {
      this.db.run(
        'UPDATE saved_payment_methods SET brand = ?, last4 = ?, exp_month = COALESCE(?, exp_month), exp_year = COALESCE(?, exp_year), label = ?, last_used_at = ?, revoked_at = NULL WHERE id = ?',
        normBrand,
        cleanLast4,
        expMonth,
        expYear,
        label,
        now,
        existing.id
      );
      return this.publicSavedCard(this.db.get('SELECT * FROM saved_payment_methods WHERE id = ?', existing.id));
    }
    const activeCount = this.db.get(
      'SELECT COUNT(*) n FROM saved_payment_methods WHERE user_id = ? AND revoked_at IS NULL',
      user.id
    ).n;
    const id = newId('pm');
    this.db.run(
      `INSERT INTO saved_payment_methods (id,user_id,provider,vault_id,brand,last4,exp_month,exp_year,label,is_default,created_at,last_used_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      user.id,
      provider,
      String(vaultId),
      normBrand,
      cleanLast4,
      expMonth,
      expYear,
      label,
      activeCount === 0 ? 1 : 0,
      now,
      now
    );
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'SAVED_CARD_VAULTED',
      targetType: 'saved_payment_method',
      targetId: id,
      details: { provider, brand: normBrand, last4: cleanLast4 },
    });
    return this.publicSavedCard(this.db.get('SELECT * FROM saved_payment_methods WHERE id = ?', id));
  }

  /**
   * Charges a pending NMI intent using EITHER a fresh Collect.js single-use `paymentToken`
   * (Apple Pay, Google Pay, or Visa/Mastercard iframe token) OR a previously vaulted `savedCardId`.
   *
   * Security invariants:
   * - Never accepts raw card numbers (PAN); `assertOpaquePaymentToken` rejects 13-19 digit strings.
   * - Always charges OUR server-stored `intent.amount_usd_cents`.
   * - Atomically credits GC + promo SC exactly once inside `db.tx()` only upon gateway approval.
   * - Ambiguous network timeouts park the intent in `review` (never auto-credits, never auto-retries).
   */
  async chargeCardIntent(
    user,
    intentId,
    { paymentToken = null, savedCardId = null, saveCard = false, cardMeta = {}, billing = {}, ip = null } = {}
  ) {
    const intent = this.getIntentForUser(user.id, intentId);
    const prov = this.providers.get(intent.provider);
    if (!prov?.chargeToken || !prov?.chargeVault) throw bad('NOT_CHARGEABLE', 'This intent does not support direct token charging.');
    if (intent.status === 'succeeded') {
      return { status: 'succeeded', alreadyCredited: true, intent: this.publicIntent(intent), cards: this.listSavedCards(user.id) };
    }
    if (intent.status !== 'pending') throw conflict('BAD_STATE', 'Payment is not pending.');
    if (intent.provider_ref) throw conflict('ALREADY_CHARGED', 'This payment was already submitted to the processor.');

    const hasToken = Boolean(paymentToken);
    const hasSaved = Boolean(savedCardId);
    if (hasToken === hasSaved) {
      throw bad('INVALID_PAYMENT_SOURCE', 'Provide either a paymentToken or a savedCardId.');
    }

    let savedRow = null;
    if (hasSaved) {
      savedRow = this.db.get(
        'SELECT * FROM saved_payment_methods WHERE id = ? AND user_id = ? AND provider = ? AND revoked_at IS NULL',
        String(savedCardId),
        user.id,
        intent.provider
      );
      if (!savedRow) throw notFound('CARD_NOT_FOUND', 'Saved card not found or was removed.');
    } else if (!assertOpaquePaymentToken(paymentToken)) {
      throw bad('INVALID_PAYMENT_TOKEN', 'Invalid or unsafe payment token.');
    }

    const canSave = Boolean(saveCard && hasToken && intent.method === 'card' && prov.publicConfig?.().allowSavedCards);
    const result = hasSaved
      ? await prov.chargeVault({ intent, vaultId: savedRow.vault_id, email: user.email, ip })
      : await prov.chargeToken({
          intent,
          paymentToken: String(paymentToken).trim(),
          saveCard: canSave,
          cardMeta: cardMeta || {},
          billing: billing || {},
          email: user.email,
          ip,
        });

    if (result.status === 'approved') {
      const txRef = result.transactionId || `nmi_${intent.id}`;
      let savedCard = null;
      const out = this.db.tx(() => {
        const fresh = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id);
        if (fresh.status === 'succeeded') return { alreadyCredited: true };
        this.db.run(
          'UPDATE payment_intents SET provider_ref = ?, updated_at = ? WHERE id = ? AND provider_ref IS NULL',
          txRef,
          nowIso(),
          intent.id
        );
        const credit = this.creditIntent(intent.id, `direct:${intent.provider}:${txRef}`);
        if (hasSaved && savedRow) {
          this.db.run('UPDATE saved_payment_methods SET last_used_at = ? WHERE id = ?', nowIso(), savedRow.id);
          savedCard = this.publicSavedCard(this.db.get('SELECT * FROM saved_payment_methods WHERE id = ?', savedRow.id));
        } else if (canSave && result.customerVaultId) {
          savedCard = this._upsertSavedCard(user, {
            provider: intent.provider,
            vaultId: result.customerVaultId,
            brand: result.cardBrand || cardMeta?.brand,
            last4: result.last4 || cardMeta?.last4,
            expMonth: result.expMonth ?? cardMeta?.expMonth ?? null,
            expYear: result.expYear ?? cardMeta?.expYear ?? null,
          });
        }
        this.audit.record({
          actorId: user.id,
          actorRole: user.role,
          action: 'CARD_PAYMENT_APPROVED',
          targetType: 'payment_intent',
          targetId: intent.id,
          details: {
            provider: intent.provider,
            method: intent.method,
            usedSavedCard: hasSaved,
            vaultedNewCard: Boolean(!hasSaved && savedCard),
            transactionId: txRef,
          },
        });
        return credit;
      });
      const updated = this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id));
      return {
        status: 'succeeded',
        alreadyCredited: out.alreadyCredited,
        intent: updated,
        savedCard,
        cards: this.listSavedCards(user.id),
      };
    }

    if (result.status === 'unknown') {
      this.db.run(
        "UPDATE payment_intents SET status = 'review', failure_reason = 'gateway_timeout_reconcile', updated_at = ? WHERE id = ? AND status = 'pending'",
        nowIso(),
        intent.id
      );
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'CARD_PAYMENT_AMBIGUOUS',
        targetType: 'payment_intent',
        targetId: intent.id,
        details: { provider: intent.provider, responseText: result.responseText || null },
      });
      throw new AppError(
        504,
        'PAYMENT_STATUS_UNKNOWN',
        'We could not confirm the processor response yet. Do not retry — tap Check Status to reconcile this order.',
        { intentId: intent.id, reconcile: true }
      );
    }

    const reason = result.status === 'declined' ? 'card_declined' : 'gateway_error';
    this.db.run(
      "UPDATE payment_intents SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
      reason,
      nowIso(),
      intent.id
    );
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'CARD_PAYMENT_DECLINED',
      targetType: 'payment_intent',
      targetId: intent.id,
      details: {
        provider: intent.provider,
        method: intent.method,
        responseCode: result.responseCode || null,
        responseText: result.responseText || null,
      },
    });
    throw new AppError(
      402,
      'PAYMENT_DECLINED',
      result.responseText
        ? `Card declined (${result.responseText}). Try Apple Pay, Google Pay, another card, or Cash App / Crypto.`
        : 'Your card was declined. Try Apple Pay, Google Pay, another card, or Cash App / Crypto.',
      { declineRecovery: true, responseCode: result.responseCode || null }
    );
  }

  /** Reconcile an ambiguous ('review') NMI card intent via the NMI Query API. */
  async syncNmiIntent(intentId, { actor = 'system' } = {}) {
    const intent = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!intent) throw notFound('NOT_FOUND', 'Intent not found.');
    if (intent.provider !== 'nmi') throw bad('INVALID_PROVIDER', 'Intent is not an NMI payment.');
    if (intent.status === 'succeeded') return { status: 'succeeded', alreadyCredited: true, intent: this.publicIntent(intent) };
    const prov = this.providers.get('nmi');
    if (!prov?.queryByOrderId) throw bad('PROVIDER_DISABLED', 'NMI provider is not enabled.');
    const q = await prov.queryByOrderId(intent.id);
    if (q.status === 'approved') {
      if (q.amountUsdCents !== null && q.amountUsdCents !== intent.amount_usd_cents) {
        this.audit.record({ actorId: actor, action: 'PAYMENT_AMOUNT_MISMATCH', targetType: 'payment_intent', targetId: intent.id, details: { source: 'nmi_query', expected: intent.amount_usd_cents, paid: q.amountUsdCents } });
        return { status: 'review', providerStatus: 'amount_mismatch', intent: this.publicIntent(intent) };
      }
      const r = this.db.tx(() => {
        if (q.transactionId) {
          this.db.run('UPDATE payment_intents SET provider_ref = ? WHERE id = ? AND provider_ref IS NULL', q.transactionId, intent.id);
        }
        return this.creditIntent(intent.id, `sync:nmi:${q.transactionId || intent.id}`);
      });
      this.audit.record({ actorId: actor, action: 'NMI_PAYMENT_RECONCILED', targetType: 'payment_intent', targetId: intent.id, details: { transactionId: q.transactionId, alreadyCredited: r.alreadyCredited } });
      return { status: 'succeeded', alreadyCredited: r.alreadyCredited, providerStatus: q.condition || 'approved', intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
    }
    if (q.status === 'declined' || q.status === 'not_found') {
      this.db.run("UPDATE payment_intents SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ? AND status IN ('pending','review')", `nmi_${q.status}`, nowIso(), intent.id);
    }
    return { status: this.db.get('SELECT status FROM payment_intents WHERE id = ?', intent.id).status, providerStatus: q.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
  }

  createIntent(user, { packageId, customUsd, provider, method, network, token, idempotencyKey }, { geo = null } = {}) {
    this.accounts.assertCanPurchase(user, geo);
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey))) throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    const prov = this.providers.get(provider);
    if (!prov) throw bad('PROVIDER_DISABLED', 'This payment method is not available.');
    if (!prov.methods.includes(method)) throw bad('METHOD_UNSUPPORTED', 'Unsupported payment method.');
    const gcOnly = Boolean(this.config.store?.entertainmentOnly);
    const pkg = resolvePackage(packageId, customUsd, this.config.purchases.maxUsdCents, { entertainmentOnly: gcOnly });
    this.accounts.assertWithinDepositLimits(user.id, pkg.amountUsdCents);
    const p = this.config.purchases;
    if (pkg.amountUsdCents < p.minUsdCents || pkg.amountUsdCents > p.maxUsdCents) throw bad('INVALID_AMOUNT', 'Amount outside allowed range.');

    const created = this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM payment_intents WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.package_id !== pkg.id || dup.provider !== provider) throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different parameters.');
        return { intent: this.publicIntent(dup), clientAction: JSON.parse(dup.metadata).clientAction, replayed: true };
      }
      if (pkg.firstPurchaseOnly && !this.isFirstPurchaseEligible(user.id)) {
        throw conflict('WELCOME_OFFER_CLAIMED', 'Your one-time First-Purchase Welcome Offer has already been claimed.');
      }
      const since = new Date(Date.now() - 86400e3).toISOString();
      const spent = this.db.get(
        "SELECT COALESCE(SUM(amount_usd_cents),0) s FROM payment_intents WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','succeeded')",
        user.id, since
      ).s;
      if (spent + pkg.amountUsdCents > p.dailyLimitUsdCents) throw forbidden('DAILY_LIMIT', 'Daily purchase limit reached.');

      const id = newId('pi');
      const now = nowIso();
      const row = {
        id, user_id: user.id, provider, method, package_id: pkg.id, amount_usd_cents: pkg.amountUsdCents, gc: pkg.gc,
        sc_bonus_cents: pkg.scBonusCents, status: 'pending', idempotency_key: idempotencyKey, created_at: now, updated_at: now,
        expires_at: new Date(Date.now() + p.intentTtlMinutes * 60e3).toISOString(),
      };
      let session;
      if (provider === 'crypto') {
        if (!this.crypto) throw bad('PROVIDER_DISABLED', 'Crypto payments are not enabled.');
        session = this.crypto.allocate(row, { network, token });
      } else if (prov.createSessionAsync) {
        session = { providerRef: null, clientAction: { type: provider, status: 'creating' } };
      } else {
        session = prov.createSession({ intent: row });
      }
      this.db.run(
        `INSERT INTO payment_intents (id,user_id,provider,method,package_id,amount_usd_cents,gc,sc_bonus_cents,status,provider_ref,idempotency_key,metadata,created_at,updated_at,expires_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        row.id, row.user_id, provider, method, row.package_id, row.amount_usd_cents, row.gc, row.sc_bonus_cents, 'pending',
        session.providerRef ?? null, idempotencyKey, JSON.stringify({ clientAction: session.clientAction }), now, now, row.expires_at
      );
      if (provider === 'crypto') this.crypto.persist(row.id, session);
      if (prov.createSessionAsync) return { _asyncRow: row };
      return { intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', id)), clientAction: session.clientAction, replayed: false };
    });

    if (created._asyncRow) {
      return this._finalizeAsyncSession(created._asyncRow, prov, { user, method });
    }
    return created;
  }

  /** Completes async provider session creation OUTSIDE db.tx() so SQLite locks never span network I/O. */
  async _finalizeAsyncSession(row, prov, { user, method }) {
    try {
      const session = await prov.createSessionAsync({ intent: row, user, method });
      const expiresAt = session.expiresAt || row.expires_at;
      this.db.tx(() => {
        this.db.run(
          'UPDATE payment_intents SET provider_ref = ?, metadata = ?, expires_at = ?, updated_at = ? WHERE id = ?',
          session.providerRef ?? null,
          JSON.stringify({ clientAction: session.clientAction }),
          expiresAt,
          nowIso(),
          row.id
        );
      });
      return {
        intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', row.id)),
        clientAction: session.clientAction,
        replayed: false,
      };
    } catch (e) {
      this.db.run(
        "UPDATE payment_intents SET status = 'failed', failure_reason = 'provider_session_error', updated_at = ? WHERE id = ? AND status = 'pending'",
        nowIso(),
        row.id
      );
      this.audit.record({ action: 'PROVIDER_SESSION_FAILED', targetType: 'payment_intent', targetId: row.id, details: { provider: row.provider, message: e.message } });
      if (e.code === 'BELOW_CRYPTO_MIN') {
        throw new AppError(400, 'BELOW_CRYPTO_MIN', e.message);
      }
      throw new AppError(502, 'PROVIDER_ERROR', 'Unable to initialize payment with provider. Please try again.');
    }
  }

  /**
   * Player-triggered status sync for their own NOWPayments intent.
   * Never trusts the client — queries NOWPayments GET /v1/payment/:id directly and
   * atomically credits only if independently verified as 'finished' with exact amount & order_id.
   */
  async syncNowPaymentsIntentForUser(user, intentId) {
    const intent = this.getIntentForUser(user.id, intentId);
    if (intent.provider === 'stripe') {
      if (intent.status === 'succeeded') {
        return { status: 'succeeded', alreadyCredited: true, providerStatus: 'succeeded', intent: this.publicIntent(intent) };
      }
      return this.syncStripeIntent(intent.id, { actor: user.id });
    }
    if (intent.provider === 'nmi') {
      return this.syncNmiIntent(intent.id, { actor: user.id });
    }
    if (intent.provider !== 'nowpayments') {
      return { status: intent.status, providerStatus: null, intent: this.publicIntent(intent) };
    }
    if (intent.status === 'succeeded') {
      return { status: 'succeeded', alreadyCredited: true, providerStatus: 'finished', intent: this.publicIntent(intent) };
    }
    return this.syncNowPaymentsIntent(intent.id, { actor: user.id });
  }

  /**
   * Independent reconciliation sync for a Stripe PaymentIntent:
   * directly queries GET /v1/payment_intents/:id and atomically credits if verified succeeded.
   */
  async syncStripeIntent(intentId, { actor = 'system' } = {}) {
    const intent = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!intent) throw notFound('NOT_FOUND', 'Intent not found.');
    if (intent.provider !== 'stripe') throw bad('INVALID_PROVIDER', 'Intent is not a Stripe payment.');
    if (!intent.provider_ref) throw conflict('BAD_STATE', 'Intent has no Stripe PaymentIntent id.');
    if (intent.status === 'succeeded') return { status: 'succeeded', alreadyCredited: true, providerStatus: 'succeeded', intent: this.publicIntent(intent) };
    const prov = this.providers.get('stripe');
    if (!prov?.getPaymentStatus || !prov?.verifyPayment) throw bad('PROVIDER_DISABLED', 'Stripe provider is not enabled.');

    const live = await prov.getPaymentStatus(intent.provider_ref);
    if (live.status === 'succeeded') {
      const verified = await prov.verifyPayment({ type: 'payment.succeeded', providerRef: intent.provider_ref });
      if (!verified.ok) {
        return { status: 'verification_failed', providerStatus: live.status, reason: verified.reason, intent: this.publicIntent(intent) };
      }
      if (verified.amountUsdCents !== intent.amount_usd_cents || (verified.intentId && verified.intentId !== intent.id)) {
        this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'amount_mismatch', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
        this.audit.record({ actorId: actor, action: 'PAYMENT_AMOUNT_MISMATCH', targetType: 'payment_intent', targetId: intent.id, details: { source: 'sync', provider: 'stripe', expected: intent.amount_usd_cents, paid: verified.amountUsdCents } });
        return { status: 'review', providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
      }
      const r = this.db.tx(() => this.creditIntent(intent.id, `sync:stripe:${intent.provider_ref}`));
      this.audit.record({ actorId: actor, action: 'STRIPE_PAYMENT_SYNCED', targetType: 'payment_intent', targetId: intent.id, details: { paymentIntentId: intent.provider_ref, alreadyCredited: r.alreadyCredited } });
      return { status: 'succeeded', alreadyCredited: r.alreadyCredited, providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
    }

    if (live.status === 'canceled') {
      this.db.run("UPDATE payment_intents SET status = 'failed', failure_reason = 'provider_canceled', updated_at = ? WHERE id = ? AND status IN ('created','pending')", nowIso(), intent.id);
    }
    const updated = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id);
    return { status: updated.status, providerStatus: live.status, intent: this.publicIntent(updated) };
  }

  /**
   * Staff reconciliation sync for a pending/expired/review NOWPayments deposit:
   * directly queries GET /v1/payment/:id and atomically credits if verified finished.
   */
  async syncNowPaymentsIntent(intentId, { actor = 'system' } = {}) {
    const intent = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!intent) throw notFound('NOT_FOUND', 'Intent not found.');
    if (intent.provider !== 'nowpayments') throw bad('INVALID_PROVIDER', 'Intent is not a NOWPayments deposit.');
    if (!intent.provider_ref) throw conflict('BAD_STATE', 'Intent has no NOWPayments payment id.');
    if (intent.status === 'succeeded') return { status: 'succeeded', alreadyCredited: true, intent: this.publicIntent(intent) };
    const prov = this.providers.get('nowpayments');
    if (!prov?.getPaymentStatus || !prov?.verifyPayment) throw bad('PROVIDER_DISABLED', 'NOWPayments provider is not enabled.');

    const live = await prov.getPaymentStatus(intent.provider_ref);
    if (live.status === 'finished') {
      const verified = await prov.verifyPayment({ type: 'payment.succeeded', providerRef: intent.provider_ref });
      if (!verified.ok) {
        if (verified.underpaid) {
          this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'underpaid', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
          this.audit.record({ actorId: actor, action: 'PAYMENT_UNDERPAID', targetType: 'payment_intent', targetId: intent.id, details: { source: 'sync', payAmount: verified.payAmount, actuallyPaid: verified.actuallyPaid } });
          return { status: 'review', providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
        }
        return { status: 'verification_failed', providerStatus: live.status, reason: verified.reason, intent: this.publicIntent(intent) };
      }
      if (verified.amountUsdCents !== intent.amount_usd_cents || (verified.intentId && verified.intentId !== intent.id)) {
        this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'amount_mismatch', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
        this.audit.record({ actorId: actor, action: 'PAYMENT_AMOUNT_MISMATCH', targetType: 'payment_intent', targetId: intent.id, details: { source: 'sync', expected: intent.amount_usd_cents, paid: verified.amountUsdCents } });
        return { status: 'review', providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
      }
      const r = this.db.tx(() => this.creditIntent(intent.id, `sync:nowpayments:${intent.provider_ref}`));
      this.audit.record({ actorId: actor, action: 'NOWPAYMENTS_DEPOSIT_SYNCED', targetType: 'payment_intent', targetId: intent.id, details: { paymentId: intent.provider_ref, alreadyCredited: r.alreadyCredited } });
      return { status: 'succeeded', alreadyCredited: r.alreadyCredited, providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
    }

    if (live.status === 'partially_paid') {
      this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'underpaid', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
    } else if (live.status === 'failed' || live.status === 'expired') {
      this.db.run("UPDATE payment_intents SET status = ?, failure_reason = ?, updated_at = ? WHERE id = ? AND status IN ('created','pending')", live.status, `provider_${live.status}`, nowIso(), intent.id);
    }
    return { status: this.db.get('SELECT status FROM payment_intents WHERE id = ?', intent.id).status, providerStatus: live.status, intent: this.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intent.id)) };
  }

  /** Exchange a single-use source token (and optional 3DS verificationToken) for a server-side charge of OUR stored amount. */
  async chargeWithSource(user, intentId, sourceId, verificationToken = null) {
    const intent = this.getIntentForUser(user.id, intentId);
    const prov = this.providers.get(intent.provider);
    if (!prov?.charge) throw bad('NOT_CHARGEABLE', 'This intent is not chargeable.');
    if (intent.status !== 'pending') throw conflict('BAD_STATE', 'Payment is not pending.');
    if (intent.provider_ref) throw conflict('ALREADY_CHARGED', 'This payment was already submitted to the provider.');
    if (typeof sourceId !== 'string' || sourceId.length < 8 || sourceId.length > 200) throw bad('INVALID_SOURCE', 'Invalid payment source.');
    if (verificationToken !== null && verificationToken !== undefined) {
      if (typeof verificationToken !== 'string' || verificationToken.length < 4 || verificationToken.length > 500) {
        throw bad('INVALID_VERIFICATION_TOKEN', 'Invalid buyer verification token.');
      }
    }

    try {
      const { providerRef } = await prov.charge({ intent, sourceId, verificationToken: verificationToken || null });
      this.db.run('UPDATE payment_intents SET provider_ref = ?, updated_at = ? WHERE id = ? AND provider_ref IS NULL', providerRef, nowIso(), intent.id);
    } catch {
      this.db.run("UPDATE payment_intents SET status = 'failed', failure_reason = 'charge_declined', updated_at = ? WHERE id = ? AND status = 'pending'", nowIso(), intent.id);
      throw new AppError(402, 'PAYMENT_FAILED', 'Payment could not be completed.');
    }
    // NOTE: coins are credited only when the verified provider webhook arrives.
    return { status: 'processing' };
  }

  publicIntent(r) {
    return {
      id: r.id, provider: r.provider, method: r.method, packageId: r.package_id, amountUsd: r.amount_usd_cents / 100,
      gc: r.gc, sc: r.sc_bonus_cents / 100, status: r.status, providerRef: r.provider_ref || null, failureReason: r.failure_reason, createdAt: r.created_at, expiresAt: r.expires_at, creditedAt: r.credited_at,
    };
  }

  async cancelIntent(user, intentId) {
    const intent = this.getIntentForUser(user.id, intentId);
    if (intent.status === 'succeeded') throw conflict('BAD_STATE', 'Completed payments cannot be canceled.');
    if (!['created', 'pending'].includes(intent.status)) {
      return { intent: this.publicIntent(intent), alreadyTerminal: true };
    }
    const prov = this.providers.get(intent.provider);
    if (prov?.cancelPayment && intent.provider_ref) {
      try { await prov.cancelPayment({ providerRef: intent.provider_ref }); } catch { /* best-effort provider cancel */ }
    }
    const now = nowIso();
    this.db.tx(() => {
      const upd = this.db.run(
        "UPDATE payment_intents SET status = 'failed', failure_reason = 'player_canceled', updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('created','pending')",
        now, intent.id, user.id
      );
      if (upd.changes === 1) {
        this.audit.record({
          actorId: user.id, actorRole: user.role, action: 'PAYMENT_CANCELED',
          targetType: 'payment_intent', targetId: intent.id,
          details: { provider: intent.provider, method: intent.method },
        });
      }
    });
    return { intent: this.publicIntent(this.getIntentForUser(user.id, intentId)), alreadyTerminal: false };
  }

  getIntentForUser(userId, id) {
    const r = this.db.get('SELECT * FROM payment_intents WHERE id = ? AND user_id = ?', id, userId);
    if (!r) throw notFound('NOT_FOUND', 'Payment not found.');
    return r;
  }

  listForUser(userId) {
    return this.db.all('SELECT * FROM payment_intents WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', userId).map((r) => this.publicIntent(r));
  }

  expireStale() {
    return this.db.run("UPDATE payment_intents SET status = 'expired', updated_at = ? WHERE status IN ('created','pending') AND expires_at < ?", nowIso(), nowIso()).changes;
  }

  /** Credits GC + promotional SC exactly once. Must be called inside a transaction. */
  creditIntent(intentId, source) {
    const i = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!i) throw notFound('NOT_FOUND', 'Intent not found.');
    if (i.status === 'succeeded') return { alreadyCredited: true };
    if (!['created', 'pending', 'expired', 'review'].includes(i.status)) throw conflict('BAD_STATE', `Cannot credit intent in state ${i.status}`);
    const meta = { intentId, packageId: i.package_id, provider: i.provider, source, amountUsdCents: i.amount_usd_cents };
    this.ledger.post({ userId: i.user_id, type: 'PURCHASE_GC', currency: 'GC', amount: i.gc, idempotencyKey: `purchase:${intentId}:GC`, refType: 'payment_intent', refId: intentId, metadata: meta });
    if (i.sc_bonus_cents > 0) {
      this.ledger.post({ userId: i.user_id, type: 'PROMO_SC', currency: 'SC', amount: i.sc_bonus_cents, unplayedDelta: i.sc_bonus_cents, idempotencyKey: `purchase:${intentId}:SC`, refType: 'payment_intent', refId: intentId, metadata: { ...meta, note: 'Promotional sweepstakes entries included with GC purchase' } });
    }
    this.db.run("UPDATE payment_intents SET status = 'succeeded', credited_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), intentId);
    return { alreadyCredited: false };
  }

  /** Reverses a purchase after refund/chargeback. Never drives balances negative; shortfall freezes the account. */
  clawback(intentId, reason) {
    const i = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!i || i.status !== 'succeeded') return { skipped: true };
    const w = this.ledger.getWallet(i.user_id);
    const gcTake = Math.min(i.gc, w.gc);
    const scTake = Math.min(i.sc_bonus_cents, w.sc);
    const k = `clawback:${intentId}`;
    if (gcTake > 0) this.ledger.post({ userId: i.user_id, type: 'CLAWBACK_GC', currency: 'GC', amount: -gcTake, idempotencyKey: `${k}:GC`, refType: 'payment_intent', refId: intentId, metadata: { reason } });
    if (scTake > 0) this.ledger.post({ userId: i.user_id, type: 'CLAWBACK_SC', currency: 'SC', amount: -scTake, unplayedDelta: -scTake, idempotencyKey: `${k}:SC`, refType: 'payment_intent', refId: intentId, metadata: { reason } });
    const shortfall = gcTake < i.gc || scTake < i.sc_bonus_cents;
    if (shortfall) {
      this.db.run("UPDATE users SET status = 'frozen' WHERE id = ? AND role = 'PLAYER'", i.user_id);
      this.audit.record({ action: 'CLAWBACK_SHORTFALL', targetType: 'user', targetId: i.user_id, details: { intentId, reason, gcShort: i.gc - gcTake, scShortCents: i.sc_bonus_cents - scTake } });
    }
    return { gcTake, scTake, shortfall };
  }

  /**
   * Initiate a provider-side refund. Does NOT claw back coins: the existing verified
   * refund.updated webhook handler performs the clawback exactly once. Nothing is deleted.
   */
  async refundIntent(intentId, { reason, actor } = {}) {
    const i = this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId);
    if (!i) throw notFound('NOT_FOUND', 'Intent not found.');
    if (i.status !== 'succeeded') throw conflict('BAD_STATE', 'Only succeeded payments can be refunded.');
    const prov = this.providers.get(i.provider);
    if (!prov?.refundPayment) throw bad('NOT_REFUNDABLE', 'This provider does not support API refunds.');
    if (!i.provider_ref) throw conflict('BAD_STATE', 'Payment has no provider reference.');
    const dup = this.db.get("SELECT 1 x FROM audit_log WHERE action = 'REFUND_INITIATED' AND target_type = 'payment_intent' AND target_id = ?", intentId);
    if (dup) throw conflict('ALREADY_REFUNDED', 'A refund was already initiated for this payment.');
    const { refundId, status } = await prov.refundPayment({ providerRef: i.provider_ref, amountUsdCents: i.amount_usd_cents, reason });
    this.audit.record({ action: 'REFUND_INITIATED', targetType: 'payment_intent', targetId: intentId, details: { refundId, provider: i.provider, reason: reason || null, actor: actor || null } });
    return { refundId, status: status === 'COMPLETED' ? 'completed' : 'processing' };
  }

  /**
   * Webhook entry point. Order of operations:
   *  1. verify provider signature   2. dedupe event id   3. independent provider confirmation
   *  4. match intent + amount       5. atomic credit + event record
   */
  async handleWebhook(providerId, rawBody, headers) {
    const prov = this.providers.get(providerId);
    if (!prov) throw notFound('NOT_FOUND', 'Unknown provider.');
    let event;
    try {
      event = prov.parseWebhook({ rawBody, headers });
    } catch (e) {
      this.audit.record({ action: 'WEBHOOK_REJECTED', targetType: 'provider', targetId: providerId, details: { reason: e instanceof WebhookSignatureError ? e.message : 'malformed' } });
      throw new AppError(400, 'INVALID_SIGNATURE', 'Webhook rejected.');
    }
    if (event.type === 'ignored') return { status: 'ignored' };

    // Cheap pre-check so duplicates never hit the provider API.
    if (this.db.get('SELECT 1 x FROM payment_events WHERE provider = ? AND event_id = ?', providerId, event.eventId)) {
      return { status: 'duplicate' };
    }

    let verified = null;
    if (event.type === 'payment.succeeded' && prov.verifyPayment) {
      verified = await prov.verifyPayment(event);
      if (!verified.ok) {
        if (verified.underpaid) {
          const target = (event.providerRef && this.db.get('SELECT * FROM payment_intents WHERE provider = ? AND provider_ref = ?', providerId, event.providerRef))
            || (event.intentId && this.db.get('SELECT * FROM payment_intents WHERE provider = ? AND id = ?', providerId, event.intentId));
          if (target) {
            this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'underpaid', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), target.id);
          }
          this._recordEvent(providerId, event, target?.id ?? null, 'underpaid', rawBody);
          this.audit.record({ action: 'PAYMENT_UNDERPAID', targetType: 'payment_intent', targetId: target?.id || event.providerRef, details: { provider: providerId, payAmount: verified.payAmount, actuallyPaid: verified.actuallyPaid } });
          return { status: 'review' };
        }
        this._recordEvent(providerId, event, null, 'verification_failed', rawBody);
        this.audit.record({ action: 'PAYMENT_VERIFICATION_FAILED', targetType: 'provider', targetId: providerId, details: { providerRef: event.providerRef, reason: verified.reason || null } });
        return { status: 'verification_failed' };
      }
    }

    return this.db.tx(() => {
      let intent = event.providerRef
        ? this.db.get('SELECT * FROM payment_intents WHERE provider = ? AND provider_ref = ?', providerId, event.providerRef)
        : null;
      if (!intent && (event.intentId || verified?.intentId)) {
        intent = this.db.get('SELECT * FROM payment_intents WHERE provider = ? AND id = ?', providerId, event.intentId || verified.intentId);
        if (intent && !intent.provider_ref && event.providerRef) {
          this.db.run('UPDATE payment_intents SET provider_ref = ? WHERE id = ?', event.providerRef, intent.id);
        }
      }
      const ins = (outcome) => this._recordEvent(providerId, event, intent?.id ?? null, outcome, rawBody);
      if (!intent) { ins('unknown_intent'); return { status: 'unknown_intent' }; }

      if (event.type === 'payment.underpaid') {
        this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'underpaid', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
        this.audit.record({ action: 'PAYMENT_UNDERPAID', targetType: 'payment_intent', targetId: intent.id, details: { provider: providerId, payAmount: event.payAmount, actuallyPaid: event.actuallyPaid } });
        ins('underpaid');
        return { status: 'review' };
      }
      if (event.type === 'payment.succeeded') {
        const paid = verified?.amountUsdCents ?? event.amountUsdCents;
        if (paid !== intent.amount_usd_cents || event.currency !== 'USD') {
          this.db.run("UPDATE payment_intents SET status = 'review', failure_reason = 'amount_mismatch', updated_at = ? WHERE id = ? AND status IN ('created','pending','expired')", nowIso(), intent.id);
          this.audit.record({ action: 'PAYMENT_AMOUNT_MISMATCH', targetType: 'payment_intent', targetId: intent.id, details: { expected: intent.amount_usd_cents, paid } });
          ins('amount_mismatch');
          return { status: 'review' };
        }
        if (verified?.overpaid) {
          this.audit.record({ action: 'PAYMENT_OVERPAID', targetType: 'payment_intent', targetId: intent.id, details: { provider: providerId, payAmount: verified.payAmount, actuallyPaid: verified.actuallyPaid } });
        }
        const r = this.creditIntent(intent.id, `webhook:${providerId}:${event.eventId}`);
        ins(r.alreadyCredited ? 'already_credited' : 'credited');
        return { status: r.alreadyCredited ? 'already_credited' : 'credited', intentId: intent.id };
      }
      if (event.type === 'payment.failed') {
        this.db.run("UPDATE payment_intents SET status = 'failed', failure_reason = 'provider_failed', updated_at = ? WHERE id = ? AND status IN ('created','pending')", nowIso(), intent.id);
        ins('failed');
        return { status: 'failed' };
      }
      if (event.type === 'payment.refunded' || event.type === 'payment.disputed') {
        const res = this.clawback(intent.id, event.type);
        if (!res.skipped) {
          this.db.run('UPDATE payment_intents SET status = ?, updated_at = ? WHERE id = ?', event.type === 'payment.refunded' ? 'refunded' : 'disputed', nowIso(), intent.id);
        }
        ins('clawback');
        return { status: 'clawback', ...res };
      }
      ins('ignored');
      return { status: 'ignored' };
    });
  }

  _recordEvent(provider, event, intentId, outcome, raw) {
    this.db.run(
      'INSERT OR IGNORE INTO payment_events (provider,event_id,intent_id,type,outcome,raw,received_at) VALUES (?,?,?,?,?,?,?)',
      provider, event.eventId, intentId, event.type, outcome, raw.slice(0, 20000), nowIso()
    );
  }

  /** Provider-side reconciliation: payments we think are pending vs. what happened. */
  reconciliationReport() {
    const stale = this.db.all("SELECT id,provider,amount_usd_cents,created_at,status FROM payment_intents WHERE status IN ('pending','created') AND expires_at < ?", nowIso());
    const review = this.db.all("SELECT id,provider,amount_usd_cents,failure_reason FROM payment_intents WHERE status = 'review'");
    const totals = this.db.all("SELECT provider, status, COUNT(*) n, SUM(amount_usd_cents) usd_cents FROM payment_intents GROUP BY provider, status");
    const credited = this.db.get("SELECT COUNT(*) n FROM payment_intents WHERE status IN ('succeeded','refunded','disputed')").n;
    const ledgerPurchases = this.db.get("SELECT COUNT(*) n FROM ledger WHERE type = 'PURCHASE_GC'").n;
    return { stale, review, totals, creditedIntents: credited, ledgerPurchaseEntries: ledgerPurchases, consistent: credited === ledgerPurchases };
  }
}
