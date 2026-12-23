import { AppError, bad, conflict, forbidden, newId, nowIso } from './ledger.js';
import { resolvePackage } from './payments.js';
import { getEmbeddedAsset, usdCentsToAtomic, atomicToUsdCents, formatAtomic } from './embeddedWallet.js';

/**
 * Frictionless 2-Tap Gold Coin Checkout powered by the player's Embedded Crypto Wallet:
 *   1. Select Package
 *   2. Select Coin (default preselected, live balance shown)
 *      - Sufficient balance  -> 1-Click Confirm Purchase (atomic debit + GC/promo SC credit)
 *      - Insufficient balance -> returns exact shortfall & recommended top-up so the UI
 *                                automatically opens the embedded "Buy More [Coin]" screen.
 */
export class CryptoCheckoutService {
  constructor({ db, ledger, audit, accounts, payments, embeddedWallet, onOffRamp, config }) {
    Object.assign(this, { db, ledger, audit, accounts, payments, embeddedWallet, onOffRamp, config });
  }

  /**
   * Computes a transparent server-side quote for purchasing a Gold Coin package with an embedded wallet coin.
   * Tells the UI immediately whether the player can pay in 1 click or needs to auto-open "Buy More [Coin]".
   */
  async quotePackage(user, { packageId, customUsd, asset }, { geo = null, ip = null } = {}) {
    const gcOnly = Boolean(this.config.store?.entertainmentOnly);
    const pkg = resolvePackage(packageId, customUsd, this.config.purchases.maxUsdCents, { entertainmentOnly: gcOnly });
    if (pkg.firstPurchaseOnly && !this.payments.isFirstPurchaseEligible(user.id)) {
      throw conflict('WELCOME_OFFER_CLAIMED', 'Your one-time First-Purchase Welcome Offer has already been claimed.');
    }
    const wallet = await this.embeddedWallet.ensureWallet(user, { ip });
    const chosenAssetId = String(asset || wallet.preferred_asset || this.embeddedWallet.defaultAsset).toLowerCase();
    const assetObj = getEmbeddedAsset(chosenAssetId);
    if (!assetObj || !this.embeddedWallet.enabledAssets.includes(assetObj.id)) {
      throw bad('UNSUPPORTED_ASSET', 'Selected cryptocurrency is not supported.');
    }

    const totalUsdCents = pkg.amountUsdCents + assetObj.networkFeeUsdCents;
    const requiredAtomic = usdCentsToAtomic(totalUsdCents, assetObj);
    const availableAtomic = this.embeddedWallet.getAssetBalanceAtomic(user.id, assetObj.id);
    const availableUsdCents = atomicToUsdCents(availableAtomic.toString(), assetObj);
    const hasSufficientBalance = availableAtomic >= requiredAtomic;
    const shortfallAtomic = hasSufficientBalance ? 0n : requiredAtomic - availableAtomic;
    const shortfallUsdCents = hasSufficientBalance ? 0 : Math.max(1, totalUsdCents - availableUsdCents);

    // Recommend a clean rounded-up USD top-up amount meeting the on-ramp minimum ($5 default)
    const minOnRamp = this.config.onOffRamp?.minUsdCents || 500;
    const rawNeeded = Math.max(shortfallUsdCents, minOnRamp);
    const recommendedTopUpUsdCents = Math.ceil(rawNeeded / 100) * 100;

    return {
      package: {
        id: pkg.id,
        title: pkg.title,
        priceUsdCents: pkg.amountUsdCents,
        priceUsd: Number((pkg.amountUsdCents / 100).toFixed(2)),
        gc: pkg.gc,
        sc: pkg.scBonusCents / 100,
      },
      asset: {
        id: assetObj.id,
        symbol: assetObj.symbol,
        label: assetObj.label,
        network: assetObj.network,
        networkLabel: assetObj.networkLabel,
        icon: assetObj.icon,
        usdRate: assetObj.defaultUsdRate,
      },
      networkFeeUsdCents: assetObj.networkFeeUsdCents,
      networkFeeUsd: Number((assetObj.networkFeeUsdCents / 100).toFixed(2)),
      totalUsdCents,
      totalUsd: Number((totalUsdCents / 100).toFixed(2)),
      requiredAtomic: requiredAtomic.toString(),
      requiredDisplay: formatAtomic(requiredAtomic.toString(), assetObj.decimals),
      availableAtomic: availableAtomic.toString(),
      availableDisplay: formatAtomic(availableAtomic.toString(), assetObj.decimals),
      availableUsd: Number((availableUsdCents / 100).toFixed(2)),
      hasSufficientBalance,
      needsTopUp: !hasSufficientBalance,
      shortfallAtomic: shortfallAtomic.toString(),
      shortfallDisplay: formatAtomic(shortfallAtomic.toString(), assetObj.decimals),
      shortfallUsd: Number((shortfallUsdCents / 100).toFixed(2)),
      recommendedTopUpUsdCents,
      recommendedTopUpUsd: Number((recommendedTopUpUsdCents / 100).toFixed(2)),
      scAllowed: geo?.scAllowed !== false && !gcOnly,
      walletStatus: wallet.status,
    };
  }

  /**
   * 1-Click Gold Coin package purchase from the player's embedded crypto wallet.
   * Server-authoritative pricing, idempotent, atomic balance debit + GC/promo SC credit.
   * If balance is insufficient, returns a structured 402 with top-up guidance (zero state mutated).
   */
  async purchaseWithWallet(user, { packageId, customUsd, asset, idempotencyKey }, { geo = null, ip = null } = {}) {
    this.accounts.assertCanPurchase(user, geo);
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(String(idempotencyKey))) {
      throw bad('IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key is required.');
    }

    const wallet = await this.embeddedWallet.ensureWallet(user, { ip });
    if (wallet.status !== 'active') {
      throw forbidden('WALLET_FROZEN', 'Your embedded wallet is currently frozen. Please contact support.');
    }

    const chosenAssetId = String(asset || wallet.preferred_asset || this.embeddedWallet.defaultAsset).toLowerCase();
    const assetObj = getEmbeddedAsset(chosenAssetId);
    if (!assetObj || !this.embeddedWallet.enabledAssets.includes(assetObj.id)) {
      throw bad('UNSUPPORTED_ASSET', 'Selected cryptocurrency is not supported.');
    }

    const gcOnly = Boolean(this.config.store?.entertainmentOnly);
    const pkg = resolvePackage(packageId, customUsd, this.config.purchases.maxUsdCents, { entertainmentOnly: gcOnly });
    if (pkg.firstPurchaseOnly && !this.payments.isFirstPurchaseEligible(user.id)) {
      throw conflict('WELCOME_OFFER_CLAIMED', 'Your one-time First-Purchase Welcome Offer has already been claimed.');
    }
    const p = this.config.purchases;
    if (pkg.amountUsdCents < p.minUsdCents || pkg.amountUsdCents > p.maxUsdCents) {
      throw bad('INVALID_AMOUNT', 'Package amount outside allowed range.');
    }
    const singleLimit = this.config.embeddedWallet?.singleSpendLimitUsdCents || p.maxUsdCents;
    if (pkg.amountUsdCents > singleLimit) {
      throw forbidden('SPEND_LIMIT_EXCEEDED', `Single wallet purchase exceeds the $${(singleLimit / 100).toFixed(2)} limit.`);
    }

    // Check idempotency BEFORE any external enclave signing call
    const existingIntent = this.db.get('SELECT * FROM payment_intents WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
    if (existingIntent) {
      if (existingIntent.package_id !== pkg.id || existingIntent.provider !== 'embedded_wallet' || existingIntent.method !== assetObj.id) {
        throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different purchase parameters.');
      }
      return {
        intent: this.payments.publicIntent(existingIntent),
        balance: this.accounts.balance(user.id),
        wallet: await this.embeddedWallet.getSummary(user, { autoProvision: false }),
        replayed: true,
      };
    }

    const totalUsdCents = pkg.amountUsdCents + assetObj.networkFeeUsdCents;
    const requiredAtomic = usdCentsToAtomic(totalUsdCents, assetObj);
    const currentAtomic = this.embeddedWallet.getAssetBalanceAtomic(user.id, assetObj.id);
    if (currentAtomic < requiredAtomic) {
      const quote = await this.quotePackage(user, { packageId, customUsd, asset: assetObj.id }, { geo, ip });
      const err = new AppError(402, 'INSUFFICIENT_CRYPTO_BALANCE', `You need ${quote.shortfallDisplay} more ${assetObj.symbol} ($${quote.shortfallUsd.toFixed(2)}) to purchase ${pkg.title}.`);
      err.details = { needsTopUp: true, quote };
      throw err;
    }

    // If a live enclave wallet provider (Turnkey/Privy) AND treasury address are configured,
    // execute enclave-signed transfer strictly OUTSIDE db.tx().
    let txHash = null;
    let providerRef = null;
    if (this.embeddedWallet.adapter && this.config.crypto?.treasuryAddress && this.embeddedWallet.adapter.id !== 'sandbox') {
      const signed = await this.embeddedWallet.adapter.signAndSubmitTransfer({
        wallet,
        asset: assetObj,
        toAddress: this.config.crypto.treasuryAddress,
        amountAtomic: requiredAtomic.toString(),
        idempotencyKey,
      });
      txHash = signed.txHash;
      providerRef = signed.providerRef;
    }

    // Atomic settlement: debit crypto_wallet_balances + post crypto_ledger + insert payment_intent + credit GC (+ promo SC)
    const settled = this.db.tx(() => {
      const dup = this.db.get('SELECT * FROM payment_intents WHERE user_id = ? AND idempotency_key = ?', user.id, idempotencyKey);
      if (dup) {
        if (dup.package_id !== pkg.id || dup.provider !== 'embedded_wallet' || dup.method !== assetObj.id) {
          throw conflict('IDEMPOTENCY_MISMATCH', 'Idempotency key reused with different purchase parameters.');
        }
        return { intent: this.payments.publicIntent(dup), replayed: true };
      }

      const since = new Date(Date.now() - 86400e3).toISOString();
      const spent = this.db.get(
        "SELECT COALESCE(SUM(amount_usd_cents),0) s FROM payment_intents WHERE user_id = ? AND created_at >= ? AND status IN ('created','pending','succeeded')",
        user.id, since
      ).s;
      const dailyLimit = Math.min(p.dailyLimitUsdCents, this.config.embeddedWallet?.dailySpendLimitUsdCents || p.dailyLimitUsdCents);
      if (spent + pkg.amountUsdCents > dailyLimit) {
        throw forbidden('DAILY_LIMIT', 'Daily purchase limit reached.');
      }

      const intentId = newId('pi');
      const now = nowIso();
      const ref = providerRef || `ew_${intentId}`;

      // 1. Debit player's embedded crypto wallet atomically (re-verifies sufficient balance under lock)
      const { entry: cryptoEntry } = this.embeddedWallet.postCryptoLedger({
        userId: user.id,
        asset: assetObj.id,
        type: 'GC_PACKAGE_SPEND',
        deltaAtomic: (-requiredAtomic).toString(),
        usdCents: -totalUsdCents,
        feeUsdCents: assetObj.networkFeeUsdCents,
        exchangeRate: assetObj.defaultUsdRate,
        refType: 'payment_intent',
        refId: intentId,
        txHash,
        providerRef: ref,
        idempotencyKey: `ew_spend:${intentId}`,
        metadata: { packageId: pkg.id, gc: pkg.gc, scBonusCents: pkg.scBonusCents },
      });

      // 2. Record authoritative payment_intent
      this.db.run(
        `INSERT INTO payment_intents
          (id,user_id,provider,method,package_id,amount_usd_cents,gc,sc_bonus_cents,status,provider_ref,idempotency_key,metadata,created_at,updated_at,expires_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        intentId, user.id, 'embedded_wallet', assetObj.id, pkg.id, pkg.amountUsdCents, pkg.gc, pkg.scBonusCents,
        'pending', ref, idempotencyKey,
        JSON.stringify({ cryptoLedgerId: cryptoEntry.id, asset: assetObj.id, amountAtomic: requiredAtomic.toString(), txHash }),
        now, now, now
      );

      // 3. Credit Gold Coins (+ eligible free promotional SC) atomically via existing double-entry Ledger
      this.payments.creditIntent(intentId, `embedded_wallet:${assetObj.id}:${cryptoEntry.id}`);

      // 4. Remember preferred coin for frictionless repeat checkouts
      this.db.run('UPDATE embedded_wallets SET preferred_asset = ?, updated_at = ? WHERE user_id = ?', assetObj.id, now, user.id);

      return { intent: this.payments.publicIntent(this.db.get('SELECT * FROM payment_intents WHERE id = ?', intentId)), replayed: false };
    });

    if (!settled.replayed) {
      this.audit.record({
        actorId: user.id,
        actorRole: user.role,
        action: 'EMBEDDED_WALLET_PURCHASE',
        targetType: 'payment_intent',
        targetId: settled.intent.id,
        details: { asset: assetObj.id, packageId: pkg.id, amountUsdCents: pkg.amountUsdCents, gc: pkg.gc, scBonusCents: pkg.scBonusCents, txHash },
        ip,
      });
    }

    return {
      ...settled,
      balance: this.accounts.balance(user.id),
      wallet: await this.embeddedWallet.getSummary(user, { autoProvision: false }),
    };
  }
}
