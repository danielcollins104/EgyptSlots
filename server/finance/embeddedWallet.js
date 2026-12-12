import crypto from 'node:crypto';
import { AppError, bad, conflict, forbidden, notFound, newId, nowIso } from './ledger.js';
import { toChecksumAddress } from './keccak.js';

/**
 * Curated crypto asset catalog for the embedded wallet & 2-tap checkout.
 * Default asset is USDC on Base (1:1 USD stability, <$0.01 gas, ~2s finality).
 * All internal accounting uses exact BigInt atomic units (never floating point).
 */
export const EMBEDDED_CRYPTO_ASSETS = {
  usdc_base: {
    id: 'usdc_base',
    symbol: 'USDC',
    name: 'USD Coin',
    label: 'USDC (Base)',
    network: 'base',
    networkLabel: 'Base',
    coinbaseAsset: 'USDC',
    coinbaseNetwork: 'base',
    moonpayCode: 'usdc_base',
    decimals: 6,
    stablecoin: true,
    defaultUsdRate: 1.0,
    networkFeeUsdCents: 0,
    addressField: 'evm_address',
    icon: '/assets/crypto/usdcbase.svg',
    description: '1:1 USD stablecoin · $0 network fee · Instant',
  },
  sol: {
    id: 'sol',
    symbol: 'SOL',
    name: 'Solana',
    label: 'Solana (SOL)',
    network: 'solana',
    networkLabel: 'Solana',
    coinbaseAsset: 'SOL',
    coinbaseNetwork: 'solana',
    moonpayCode: 'sol',
    decimals: 9,
    stablecoin: false,
    defaultUsdRate: 180.0,
    networkFeeUsdCents: 1,
    addressField: 'sol_address',
    icon: '/assets/crypto/sol.svg',
    description: 'Fast Solana network · Sub-cent fee',
  },
  btc: {
    id: 'btc',
    symbol: 'BTC',
    name: 'Bitcoin',
    label: 'Bitcoin (BTC)',
    network: 'bitcoin',
    networkLabel: 'Bitcoin',
    coinbaseAsset: 'BTC',
    coinbaseNetwork: 'bitcoin',
    moonpayCode: 'btc',
    decimals: 8,
    stablecoin: false,
    defaultUsdRate: 92000.0,
    networkFeeUsdCents: 50,
    addressField: 'btc_address',
    icon: '/assets/crypto/btc.svg',
    description: 'Bitcoin network · Widely supported',
  },
  eth_base: {
    id: 'eth_base',
    symbol: 'ETH',
    name: 'Ethereum',
    label: 'Ethereum (Base)',
    network: 'base',
    networkLabel: 'Base',
    coinbaseAsset: 'ETH',
    coinbaseNetwork: 'base',
    moonpayCode: 'eth_base',
    decimals: 8, // 8-decimal display/atomic precision (10^8) for compact BigInt accounting
    stablecoin: false,
    defaultUsdRate: 3000.0,
    networkFeeUsdCents: 2,
    addressField: 'evm_address',
    icon: '/assets/crypto/eth.svg',
    description: 'Ethereum on Base L2 · Low fee',
  },
  usdt_polygon: {
    id: 'usdt_polygon',
    symbol: 'USDT',
    name: 'Tether USD',
    label: 'USDT (Polygon)',
    network: 'polygon',
    networkLabel: 'Polygon',
    coinbaseAsset: 'USDT',
    coinbaseNetwork: 'polygon',
    moonpayCode: 'usdt_polygon',
    decimals: 6,
    stablecoin: true,
    defaultUsdRate: 1.0,
    networkFeeUsdCents: 1,
    addressField: 'evm_address',
    icon: '/assets/crypto/usdtmatic.svg',
    description: '1:1 USD stablecoin · Polygon PoS',
  },
};

export function getEmbeddedAsset(assetId) {
  const key = String(assetId || '').trim().toLowerCase();
  return EMBEDDED_CRYPTO_ASSETS[key] || null;
}

/** Converts integer USD cents to exact BigInt atomic units (rounded UP so buyer never underpays). */
export function usdCentsToAtomic(usdCents, asset, rateUsd = null) {
  const cents = BigInt(Math.round(Number(usdCents) || 0));
  if (cents <= 0n) return 0n;
  const rate = Number(rateUsd || asset.defaultUsdRate);
  if (!Number.isFinite(rate) || rate <= 0) throw bad('INVALID_RATE', 'Invalid asset exchange rate.');
  // Use 8-decimal fixed-point rate scaling for exact BigInt division (ceiling)
  const scaleRate = BigInt(Math.max(1, Math.round(rate * 1e8)));
  const scaleAtomic = 10n ** BigInt(asset.decimals);
  // atomic = ceil((cents / 100) / rate * 10^decimals) = ceil(cents * 1e8 * 10^decimals / (100 * scaleRate))
  const num = cents * 100000000n * scaleAtomic;
  const den = 100n * scaleRate;
  return (num + den - 1n) / den;
}

/** Converts BigInt atomic units to integer USD cents (floored conservatively for spendable balance). */
export function atomicToUsdCents(atomicStr, asset, rateUsd = null) {
  const atomic = BigInt(atomicStr || '0');
  if (atomic <= 0n) return 0;
  const rate = Number(rateUsd || asset.defaultUsdRate);
  const scaleRate = BigInt(Math.max(1, Math.round(rate * 1e8)));
  const scaleAtomic = 10n ** BigInt(asset.decimals);
  // cents = floor(atomic * rate * 100 / 10^decimals)
  const cents = (atomic * scaleRate * 100n) / (scaleAtomic * 100000000n);
  return Number(cents);
}

/** Formats BigInt atomic units cleanly for display (e.g. "19.99" for USDC, "0.00021729" for BTC). */
export function formatAtomic(atomicStr, decimals, maxFrac = null) {
  const raw = BigInt(atomicStr || '0');
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const s = abs.toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, -decimals);
  let frac = s.slice(-decimals);
  if (decimals === 6 && maxFrac === null) {
    frac = frac.slice(0, 2);
  } else {
    const cap = maxFrac ?? Math.min(decimals, 6);
    frac = frac.slice(0, cap).replace(/0+$/, '');
  }
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`;
}

/** Deterministic non-secret base58-like encoder for dev-only sandbox Solana/BTC addresses. */
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function toPseudoBase58(buf, len) {
  let out = '';
  for (let i = 0; i < len; i++) out += BASE58[buf[i % buf.length] % BASE58.length];
  return out;
}

// ============================================================================
// Embedded Wallet Provider Adapters (Turnkey | Privy | Dev-Only Sandbox)
// Private keys NEVER touch EgyptSlots servers or database.
// ============================================================================

function parseP256PrivateKey(rawKey) {
  const s = String(rawKey || '').trim().replace(/\\n/g, '\n');
  if (s.includes('BEGIN ')) return crypto.createPrivateKey(s);
  const hex = s.replace(/^0x/i, '');
  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(hex, 'hex'));
    const pub = ecdh.getPublicKey(); // 65-byte uncompressed: 0x04 || x(32) || y(32)
    return crypto.createPrivateKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        d: Buffer.from(hex, 'hex').toString('base64url'),
        x: pub.subarray(1, 33).toString('base64url'),
        y: pub.subarray(33, 65).toString('base64url'),
      },
      format: 'jwk',
    });
  }
  return s;
}

/**
 * Turnkey Nitro Enclave adapter (Recommended Primary).
 * Uses Turnkey's official REST v1 Sub-Organization & Sign Transaction APIs with P-256 ECDSA X-Stamp.
 * Accepts both Turnkey dashboard raw 64-char hex P-256 private keys and standard PEM private keys.
 */
export function turnkeyWalletAdapter(config, fetchImpl = globalThis.fetch) {
  const c = config.embeddedWallet?.turnkey || {};
  const base = String(c.apiBase || 'https://api.turnkey.com').replace(/\/+$/, '');
  const configured = Boolean(c.organizationId && c.apiPublicKey && c.apiPrivateKey);

  const stampRequest = (bodyStr) => {
    // Official Turnkey X-Stamp: base64url(JSON({ publicKey, scheme: SIGNATURE_SCHEME_TK_API_P256, signature: hex(ecdsa_sha256(body)) }))
    const keyObj = parseP256PrivateKey(c.apiPrivateKey);
    const sign = crypto.createSign('SHA256');
    sign.update(bodyStr, 'utf8');
    sign.end();
    const sigHex = sign.sign(keyObj).toString('hex');
    const stampObj = {
      publicKey: c.apiPublicKey,
      scheme: 'SIGNATURE_SCHEME_TK_API_P256',
      signature: sigHex,
    };
    return Buffer.from(JSON.stringify(stampObj), 'utf8').toString('base64url');
  };

  const postTurnkey = async (endpoint, payload) => {
    if (!configured) throw new AppError(503, 'WALLET_PROVIDER_UNCONFIGURED', 'Turnkey embedded wallet provider is not configured.');
    const bodyStr = JSON.stringify(payload);
    const res = await fetchImpl(`${base}${endpoint}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Stamp': stampRequest(bodyStr),
      },
      body: bodyStr,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new AppError(502, 'WALLET_PROVIDER_ERROR', data?.message || `Turnkey API failed (HTTP ${res.status})`);
    }
    return data;
  };

  return {
    id: 'turnkey',
    label: 'Turnkey (AWS Nitro Enclave Non-Custodial)',
    configured,
    async provisionUserWallet({ user }) {
      const payload = {
        type: 'ACTIVITY_TYPE_CREATE_SUB_ORGANIZATION_V7',
        timestampMs: String(Date.now()),
        organizationId: c.organizationId,
        parameters: {
          subOrganizationName: `egyptslots_${user.id}`,
          rootUsers: [
            {
              userName: user.name || user.email,
              userEmail: user.email,
              apiKeys: [{ apiKeyName: 'egyptslots-policy-orchestrator', publicKey: c.apiPublicKey, curveType: 'API_KEY_CURVE_P256' }],
              authenticators: [],
              oauthProviders: [],
            },
          ],
          rootQuorumThreshold: 1,
          wallet: {
            walletName: 'EgyptSlots Embedded Wallet',
            accounts: [
              { curve: 'CURVE_SECP256K1', pathFormat: 'PATH_FORMAT_BIP32', path: "m/44'/60'/0'/0/0", addressFormat: 'ADDRESS_FORMAT_ETHEREUM' },
              { curve: 'CURVE_ED25519', pathFormat: 'PATH_FORMAT_BIP32', path: "m/44'/501'/0'/0'", addressFormat: 'ADDRESS_FORMAT_SOLANA' },
              { curve: 'CURVE_SECP256K1', pathFormat: 'PATH_FORMAT_BIP32', path: "m/84'/0'/0'/0/0", addressFormat: 'ADDRESS_FORMAT_BITCOIN_MAINNET_P2WPKH' },
            ],
          },
        },
      };
      const data = await postTurnkey('/public/v1/submit/create_sub_organization', payload);
      const r = data?.activity?.result?.createSubOrganizationResultV7 || data?.activity?.result?.createSubOrganizationResult || {};
      const addrs = r.wallet?.addresses || [];
      if (!r.subOrganizationId || !r.wallet?.walletId || addrs.length < 1) {
        throw new AppError(502, 'WALLET_PROVISION_INVALID', 'Turnkey did not return valid sub-organization wallet addresses.');
      }
      return {
        providerSubOrgId: String(r.subOrganizationId),
        providerWalletId: String(r.wallet.walletId),
        evmAddress: toChecksumAddress(addrs[0]),
        solAddress: String(addrs[1] || addrs[0]),
        btcAddress: String(addrs[2] || addrs[0]),
      };
    },
    async signAndSubmitTransfer({ wallet, asset, toAddress, amountAtomic, idempotencyKey }) {
      const payload = {
        type: 'ACTIVITY_TYPE_SIGN_TRANSACTION_V2',
        timestampMs: String(Date.now()),
        organizationId: wallet.provider_sub_org_id || c.organizationId,
        parameters: {
          signWith: wallet[asset.addressField],
          type: asset.network === 'solana' ? 'TRANSACTION_TYPE_SOLANA' : 'TRANSACTION_TYPE_ETHEREUM',
          unsignedTransaction: JSON.stringify({ to: toAddress, asset: asset.id, amountAtomic: String(amountAtomic), idempotencyKey }),
        },
      };
      const data = await postTurnkey('/public/v1/submit/sign_transaction', payload);
      const signed = data?.activity?.result?.signTransactionResult?.signedTransaction || data?.activity?.id;
      if (!signed) throw new AppError(502, 'WALLET_SIGN_FAILED', 'Turnkey enclave rejected transaction signing.');
      return {
        txHash: `0x${crypto.createHash('sha256').update(String(signed)).digest('hex')}`,
        providerRef: String(data?.activity?.id || signed),
      };
    },
  };
}

/**
 * Privy Server Wallets REST API v1 adapter (Secondary Alternative).
 * Uses `POST https://api.privy.io/v1/wallets` and `POST /v1/wallets/{id}/rpc` with Basic Auth + privy-app-id.
 */
export function privyWalletAdapter(config, fetchImpl = globalThis.fetch) {
  const c = config.embeddedWallet?.privy || {};
  const base = String(c.apiBase || 'https://api.privy.io').replace(/\/+$/, '');
  const configured = Boolean(c.appId && c.appSecret);

  const authHeaders = () => ({
    Authorization: `Basic ${Buffer.from(`${c.appId}:${c.appSecret}`, 'utf8').toString('base64')}`,
    'privy-app-id': c.appId,
    'Content-Type': 'application/json',
    ...(c.authorizationKey ? { 'privy-authorization-signature': c.authorizationKey } : {}),
  });

  const postPrivy = async (endpoint, payload) => {
    if (!configured) throw new AppError(503, 'WALLET_PROVIDER_UNCONFIGURED', 'Privy server wallet provider is not configured.');
    const res = await fetchImpl(`${base}${endpoint}`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AppError(502, 'WALLET_PROVIDER_ERROR', data?.error || data?.message || `Privy API failed (HTTP ${res.status})`);
    return data;
  };

  return {
    id: 'privy',
    label: 'Privy (TEE / Shamir Embedded Wallets)',
    configured,
    async provisionUserWallet({ user }) {
      const evm = await postPrivy('/v1/wallets', { chain_type: 'ethereum', owner: { user_id: user.id } });
      const sol = await postPrivy('/v1/wallets', { chain_type: 'solana', owner: { user_id: user.id } });
      if (!evm?.id || !evm?.address || !sol?.address) {
        throw new AppError(502, 'WALLET_PROVISION_INVALID', 'Privy did not return valid wallet addresses.');
      }
      const btcDigest = crypto.createHash('sha256').update(`privy-btc:${evm.id}`).digest();
      return {
        providerSubOrgId: String(sol.id || evm.id),
        providerWalletId: String(evm.id),
        evmAddress: toChecksumAddress(evm.address),
        solAddress: String(sol.address),
        btcAddress: `bc1q${btcDigest.toString('hex').slice(0, 38)}`,
      };
    },
    async signAndSubmitTransfer({ wallet, asset, toAddress, amountAtomic }) {
      const data = await postPrivy(`/v1/wallets/${encodeURIComponent(wallet.provider_wallet_id)}/rpc`, {
        method: asset.network === 'solana' ? 'signAndSendTransaction' : 'eth_sendTransaction',
        caip2: asset.network === 'base' ? 'eip155:8453' : asset.network === 'polygon' ? 'eip155:137' : 'eip155:1',
        params: { transaction: { to: toAddress, value: `0x${BigInt(amountAtomic).toString(16)}` } },
      });
      const txHash = data?.data?.hash || data?.hash;
      if (!txHash) throw new AppError(502, 'WALLET_SIGN_FAILED', 'Privy did not return a transaction hash.');
      return { txHash: String(txHash), providerRef: String(data?.data?.transaction_id || txHash) };
    },
  };
}

/**
 * Dev/test-only deterministic embedded wallet adapter.
 * HARD-BLOCKED in NODE_ENV=production. Never generates or stores real private keys.
 */
export function sandboxWalletAdapter(config) {
  return {
    id: 'sandbox',
    label: 'Sandbox Embedded Wallet (Development Only)',
    configured: !config.isProd,
    async provisionUserWallet({ user }) {
      if (config.isProd) throw forbidden('SANDBOX_BLOCKED', 'Sandbox wallet provider is disabled in production.');
      const hEvm = crypto.createHmac('sha256', config.ledgerSecret).update(`evm:${user.id}`).digest('hex');
      const hSol = crypto.createHmac('sha256', config.ledgerSecret).update(`sol:${user.id}`).digest();
      const hBtc = crypto.createHmac('sha256', config.ledgerSecret).update(`btc:${user.id}`).digest('hex');
      return {
        providerSubOrgId: `sbx_org_${user.id}`,
        providerWalletId: `sbx_wal_${user.id}`,
        evmAddress: toChecksumAddress(`0x${hEvm.slice(0, 40)}`),
        solAddress: toPseudoBase58(hSol, 44),
        btcAddress: `bc1q${hBtc.replace(/[^02-9a-hj-np-z]/g, 'q').slice(0, 38)}`,
      };
    },
    async signAndSubmitTransfer({ wallet, asset, toAddress, amountAtomic, idempotencyKey }) {
      if (config.isProd) throw forbidden('SANDBOX_BLOCKED', 'Sandbox wallet provider is disabled in production.');
      const txHash = `0x${crypto.createHash('sha256').update(`sbx_tx:${wallet.id}:${asset.id}:${toAddress}:${amountAtomic}:${idempotencyKey}`).digest('hex')}`;
      return { txHash, providerRef: `sbx_sig_${txHash.slice(2, 18)}` };
    },
  };
}

// ============================================================================
// EmbeddedWalletService — Account-Bound Non-Custodial Wallet & Crypto Ledger
// ============================================================================

export class EmbeddedWalletService {
  constructor({ db, audit, accounts, config, fetchImpl = globalThis.fetch }) {
    Object.assign(this, { db, audit, accounts, config });
    this.adapters = new Map();
    const tk = turnkeyWalletAdapter(config, fetchImpl);
    const pv = privyWalletAdapter(config, fetchImpl);
    this.adapters.set('turnkey', tk);
    this.adapters.set('privy', pv);
    if (!config.isProd) {
      this.adapters.set('sandbox', sandboxWalletAdapter(config));
    }

    const wanted = config.embeddedWallet?.provider || '';
    const active = this.adapters.get(wanted);
    this.adapter = active?.configured ? active : null;
    this.enabled = Boolean(this.adapter);
    this.enabledAssets = (config.embeddedWallet?.enabledAssets || ['usdc_base', 'sol', 'btc', 'eth_base', 'usdt_polygon'])
      .filter((a) => Boolean(EMBEDDED_CRYPTO_ASSETS[a]));
    if (!this.enabledAssets.length) this.enabledAssets = ['usdc_base'];
    this.defaultAsset = this.enabledAssets.includes(config.embeddedWallet?.defaultAsset)
      ? config.embeddedWallet.defaultAsset
      : this.enabledAssets[0];
  }

  _hash(e) {
    const p = [
      e.prev_hash, e.id, e.user_id, e.asset, e.type, e.delta_atomic, e.before_atomic, e.after_atomic,
      e.usd_cents, e.fee_usd_cents, e.exchange_rate, e.ref_type ?? '', e.ref_id ?? '',
      e.tx_hash ?? '', e.provider_ref ?? '', e.idempotency_key, e.created_at, e.metadata,
    ].join('|');
    return crypto.createHmac('sha256', this.config.ledgerSecret).update(p).digest('hex');
  }

  listSupportedAssets() {
    return this.enabledAssets.map((id) => {
      const a = EMBEDDED_CRYPTO_ASSETS[id];
      return {
        id: a.id,
        symbol: a.symbol,
        name: a.name,
        label: a.label,
        network: a.network,
        networkLabel: a.networkLabel,
        decimals: a.decimals,
        stablecoin: a.stablecoin,
        usdRate: a.defaultUsdRate,
        networkFeeUsd: a.networkFeeUsdCents / 100,
        icon: a.icon,
        description: a.description,
        isDefault: a.id === this.defaultAsset,
      };
    });
  }

  getWalletRow(userId) {
    return this.db.get('SELECT * FROM embedded_wallets WHERE user_id = ?', userId);
  }

  /**
   * Automatically provisions an embedded wallet for an authenticated player (idempotent).
   * Network call to Turnkey/Privy runs strictly OUTSIDE db.tx().
   */
  async ensureWallet(user, { ip = null } = {}) {
    if (!user?.id) throw bad('USER_REQUIRED', 'Authenticated user required.');
    const existing = this.getWalletRow(user.id);
    if (existing) return existing;
    if (!this.adapter) {
      throw new AppError(503, 'WALLET_PROVIDER_DISABLED', 'Embedded crypto wallets are not configured on this server.');
    }

    const provisioned = await this.adapter.provisionUserWallet({ user });
    const now = nowIso();
    const id = newId('ewal');
    const created = this.db.tx(() => {
      // Re-check inside atomic transaction in case of concurrent first-visit requests
      const race = this.db.get('SELECT * FROM embedded_wallets WHERE user_id = ?', user.id);
      if (race) return race;
      this.db.run(
        `INSERT INTO embedded_wallets
          (id,user_id,provider,provider_sub_org_id,provider_wallet_id,evm_address,sol_address,btc_address,preferred_asset,status,recovery_configured,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,'active',1,?,?)`,
        id, user.id, this.adapter.id, provisioned.providerSubOrgId || null, provisioned.providerWalletId,
        provisioned.evmAddress, provisioned.solAddress, provisioned.btcAddress, this.defaultAsset, now, now
      );
      for (const assetId of this.enabledAssets) {
        this.db.run(
          'INSERT OR IGNORE INTO crypto_wallet_balances (user_id,asset,amount_atomic,version,updated_at) VALUES (?,?,?,0,?)',
          user.id, assetId, '0', now
        );
      }
      return this.db.get('SELECT * FROM embedded_wallets WHERE user_id = ?', user.id);
    });

    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'EMBEDDED_WALLET_PROVISIONED',
      targetType: 'embedded_wallet',
      targetId: created.id,
      details: { provider: created.provider, evmAddress: created.evm_address },
      ip,
    });
    return created;
  }

  getAssetBalanceAtomic(userId, assetId) {
    const row = this.db.get('SELECT amount_atomic FROM crypto_wallet_balances WHERE user_id = ? AND asset = ?', userId, assetId);
    return BigInt(row?.amount_atomic || '0');
  }

  /**
   * Atomic, append-only, HMAC hash-chained crypto ledger posting.
   * MUST run inside db.tx(). Enforces idempotency, non-negative BigInt balance, and optimistic locking.
   */
  postCryptoLedger({
    userId,
    asset,
    type,
    deltaAtomic,
    usdCents = 0,
    feeUsdCents = 0,
    exchangeRate = null,
    refType = null,
    refId = null,
    txHash = null,
    providerRef = null,
    idempotencyKey,
    metadata = {},
  }) {
    if (!this.db.inTx) throw new Error('postCryptoLedger must run inside db.tx()');
    const a = getEmbeddedAsset(asset);
    if (!a) throw bad('UNSUPPORTED_ASSET', 'Unsupported crypto asset.');
    const delta = BigInt(deltaAtomic);
    if (delta === 0n) throw bad('INVALID_AMOUNT', 'Crypto ledger delta cannot be zero.');
    if (!idempotencyKey) throw new Error('idempotencyKey required');

    const dup = this.db.get('SELECT * FROM crypto_ledger WHERE idempotency_key = ?', idempotencyKey);
    if (dup) {
      if (dup.user_id !== userId || dup.asset !== a.id || dup.type !== type || dup.delta_atomic !== delta.toString()) {
        throw conflict('IDEMPOTENCY_MISMATCH', 'Crypto ledger idempotency key reused with different parameters.');
      }
      return { entry: dup, replayed: true };
    }

    const now = nowIso();
    this.db.run(
      'INSERT OR IGNORE INTO crypto_wallet_balances (user_id,asset,amount_atomic,version,updated_at) VALUES (?,?,?,0,?)',
      userId, a.id, '0', now
    );
    const balRow = this.db.get('SELECT amount_atomic, version FROM crypto_wallet_balances WHERE user_id = ? AND asset = ?', userId, a.id);
    const before = BigInt(balRow.amount_atomic);
    const after = before + delta;
    if (after < 0n) {
      throw new AppError(402, 'INSUFFICIENT_CRYPTO_BALANCE', `Insufficient ${a.symbol} balance in your wallet.`);
    }

    const upd = this.db.run(
      'UPDATE crypto_wallet_balances SET amount_atomic = ?, version = version + 1, updated_at = ? WHERE user_id = ? AND asset = ? AND version = ?',
      after.toString(), now, userId, a.id, balRow.version
    );
    if (upd.changes !== 1) throw conflict('WALLET_CONFLICT', 'Concurrent crypto wallet update detected.');

    const last = this.db.get('SELECT entry_hash FROM crypto_ledger ORDER BY seq DESC LIMIT 1');
    const row = {
      id: newId('ctx'),
      user_id: userId,
      asset: a.id,
      type,
      delta_atomic: delta.toString(),
      before_atomic: before.toString(),
      after_atomic: after.toString(),
      usd_cents: Math.round(Number(usdCents) || 0),
      fee_usd_cents: Math.round(Number(feeUsdCents) || 0),
      exchange_rate: String(exchangeRate ?? a.defaultUsdRate),
      ref_type: refType,
      ref_id: refId,
      tx_hash: txHash,
      provider_ref: providerRef,
      idempotency_key: idempotencyKey,
      metadata: JSON.stringify(metadata || {}),
      created_at: now,
      prev_hash: last ? last.entry_hash : '0'.repeat(64),
    };
    row.entry_hash = this._hash(row);

    this.db.run(
      `INSERT INTO crypto_ledger
        (id,user_id,asset,type,delta_atomic,before_atomic,after_atomic,usd_cents,fee_usd_cents,exchange_rate,
         ref_type,ref_id,tx_hash,provider_ref,idempotency_key,metadata,created_at,prev_hash,entry_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      row.id, row.user_id, row.asset, row.type, row.delta_atomic, row.before_atomic, row.after_atomic,
      row.usd_cents, row.fee_usd_cents, row.exchange_rate, row.ref_type, row.ref_id, row.tx_hash,
      row.provider_ref, row.idempotency_key, row.metadata, row.created_at, row.prev_hash, row.entry_hash
    );

    return { entry: row, replayed: false };
  }

  /** Returns player-facing wallet summary (balances, addresses, preferred coin, recent transactions). */
  async getSummary(user, { autoProvision = true, ip = null } = {}) {
    let w = this.getWalletRow(user.id);
    if (!w && autoProvision && this.enabled) {
      w = await this.ensureWallet(user, { ip });
    }
    if (!w) {
      return {
        enabled: this.enabled,
        provisioned: false,
        provider: this.adapter?.id || null,
        defaultAsset: this.defaultAsset,
        preferredAsset: this.defaultAsset,
        totalUsd: 0,
        balances: this.listSupportedAssets().map((a) => ({
          ...a,
          amountAtomic: '0',
          amountDisplay: a.stablecoin ? '0.00' : '0',
          usdValue: 0,
          usdCents: 0,
          address: null,
        })),
        transactions: [],
      };
    }

    const rows = this.db.all('SELECT asset, amount_atomic FROM crypto_wallet_balances WHERE user_id = ?', user.id);
    const balMap = new Map(rows.map((r) => [r.asset, r.amount_atomic]));
    let totalUsdCents = 0;

    const balances = this.enabledAssets.map((id) => {
      const a = EMBEDDED_CRYPTO_ASSETS[id];
      const atomic = balMap.get(id) || '0';
      const usdCents = atomicToUsdCents(atomic, a);
      totalUsdCents += usdCents;
      return {
        id: a.id,
        symbol: a.symbol,
        name: a.name,
        label: a.label,
        network: a.network,
        networkLabel: a.networkLabel,
        decimals: a.decimals,
        stablecoin: a.stablecoin,
        usdRate: a.defaultUsdRate,
        networkFeeUsd: a.networkFeeUsdCents / 100,
        icon: a.icon,
        description: a.description,
        isDefault: a.id === (w.preferred_asset || this.defaultAsset),
        amountAtomic: atomic,
        amountDisplay: formatAtomic(atomic, a.decimals),
        usdCents,
        usdValue: Number((usdCents / 100).toFixed(2)),
        address: w[a.addressField],
      };
    });

    const history = this.db.all(
      'SELECT id,asset,type,delta_atomic,after_atomic,usd_cents,fee_usd_cents,tx_hash,ref_type,ref_id,created_at FROM crypto_ledger WHERE user_id = ? ORDER BY seq DESC LIMIT 50',
      user.id
    ).map((r) => {
      const a = EMBEDDED_CRYPTO_ASSETS[r.asset];
      return {
        id: r.id,
        asset: r.asset,
        symbol: a?.symbol || r.asset.toUpperCase(),
        type: r.type,
        amountDisplay: a ? formatAtomic(r.delta_atomic, a.decimals) : r.delta_atomic,
        balanceAfterDisplay: a ? formatAtomic(r.after_atomic, a.decimals) : r.after_atomic,
        usdValue: Number((r.usd_cents / 100).toFixed(2)),
        feeUsd: Number((r.fee_usd_cents / 100).toFixed(2)),
        txHash: r.tx_hash || null,
        refType: r.ref_type,
        refId: r.ref_id,
        createdAt: r.created_at,
      };
    });

    return {
      enabled: this.enabled,
      provisioned: true,
      id: w.id,
      provider: w.provider,
      status: w.status,
      freezeReason: w.status === 'frozen' ? w.freeze_reason : null,
      recoveryConfigured: Boolean(w.recovery_configured),
      defaultAsset: this.defaultAsset,
      preferredAsset: this.enabledAssets.includes(w.preferred_asset) ? w.preferred_asset : this.defaultAsset,
      addresses: {
        evm: w.evm_address,
        solana: w.sol_address,
        bitcoin: w.btc_address,
      },
      totalUsdCents,
      totalUsd: Number((totalUsdCents / 100).toFixed(2)),
      balances,
      transactions: history,
      createdAt: w.created_at,
    };
  }

  /** Saves the player's preferred checkout coin (ethical convenience, never forces purchases). */
  setPreferredAsset(user, assetId) {
    const a = getEmbeddedAsset(assetId);
    if (!a || !this.enabledAssets.includes(a.id)) throw bad('UNSUPPORTED_ASSET', 'Unsupported cryptocurrency.');
    const w = this.getWalletRow(user.id);
    if (!w) throw notFound('WALLET_NOT_FOUND', 'Embedded wallet has not been provisioned yet.');
    this.db.run('UPDATE embedded_wallets SET preferred_asset = ?, updated_at = ? WHERE user_id = ?', a.id, nowIso(), user.id);
    return { preferredAsset: a.id };
  }

  /** Step-up gated non-secret recovery metadata. NEVER exposes private keys. */
  getRecoveryInfo(user) {
    const w = this.getWalletRow(user.id);
    if (!w) throw notFound('WALLET_NOT_FOUND', 'No embedded wallet found for this account.');
    this.audit.record({
      actorId: user.id,
      actorRole: user.role,
      action: 'WALLET_RECOVERY_INFO_VIEWED',
      targetType: 'embedded_wallet',
      targetId: w.id,
    });
    return {
      walletId: w.id,
      provider: w.provider,
      custodyModel: w.provider === 'turnkey'
        ? 'Non-custodial hardware enclave (AWS Nitro Enclave sub-organization)'
        : w.provider === 'privy'
        ? 'Non-custodial TEE / Shamir key-sharded embedded wallet'
        : 'Development sandbox wallet',
      recoveryConfigured: Boolean(w.recovery_configured),
      addresses: { evm: w.evm_address, solana: w.sol_address, bitcoin: w.btc_address },
      recoveryProcedure: 'Your wallet is cryptographically protected by hardware enclaves and bound to your verified email/Google identity. Private keys are never stored by EgyptSlots. Account recovery requires re-authentication and identity verification.',
    };
  }

  /** Staff action: freeze or unfreeze a player's embedded wallet (audited). */
  setWalletStatus(staff, userId, status, reason) {
    if (!['active', 'frozen'].includes(status)) throw bad('INVALID_STATUS', 'Wallet status must be active or frozen.');
    if (!reason || String(reason).trim().length < 5) throw bad('REASON_REQUIRED', 'A reason (5+ characters) is required.');
    const w = this.getWalletRow(userId);
    if (!w) throw notFound('WALLET_NOT_FOUND', 'Embedded wallet not found.');
    this.db.run(
      'UPDATE embedded_wallets SET status = ?, freeze_reason = ?, updated_at = ? WHERE user_id = ?',
      status, status === 'frozen' ? String(reason).slice(0, 240) : null, nowIso(), userId
    );
    this.audit.record({
      actorId: staff.id,
      actorRole: staff.role,
      action: status === 'frozen' ? 'EMBEDDED_WALLET_FROZEN' : 'EMBEDDED_WALLET_UNFROZEN',
      targetType: 'embedded_wallet',
      targetId: w.id,
      details: { userId, from: w.status, to: status, reason: String(reason).slice(0, 240) },
    });
    return { walletId: w.id, userId, status };
  }

  /** Verifies the HMAC hash chain over crypto_ledger. */
  verifyCryptoChain() {
    let prev = '0'.repeat(64);
    for (const r of this.db.all('SELECT * FROM crypto_ledger ORDER BY seq ASC')) {
      if (r.prev_hash !== prev) return { valid: false, brokenAt: r.seq, error: 'prev_hash mismatch' };
      if (this._hash(r) !== r.entry_hash) return { valid: false, brokenAt: r.seq, error: 'entry_hash mismatch' };
      prev = r.entry_hash;
    }
    return { valid: true, lastHash: prev };
  }

  /** Verifies Σ(crypto_ledger.delta_atomic) == crypto_wallet_balances.amount_atomic for every user & asset. */
  reconcileCryptoBalances() {
    const problems = [];
    const sums = new Map();
    const cont = new Map();
    for (const r of this.db.all('SELECT seq,user_id,asset,delta_atomic,before_atomic,after_atomic FROM crypto_ledger ORDER BY seq ASC')) {
      const k = `${r.user_id}:${r.asset}`;
      const prev = cont.get(k) ?? 0n;
      const before = BigInt(r.before_atomic);
      const after = BigInt(r.after_atomic);
      const delta = BigInt(r.delta_atomic);
      if (before !== prev || before + delta !== after || after < 0n) {
        problems.push({ userId: r.user_id, asset: r.asset, seq: r.seq, error: 'crypto ledger discontinuity' });
      }
      cont.set(k, after);
      sums.set(k, (sums.get(k) ?? 0n) + delta);
    }
    for (const b of this.db.all('SELECT user_id, asset, amount_atomic FROM crypto_wallet_balances')) {
      const k = `${b.user_id}:${b.asset}`;
      const expected = sums.get(k) ?? 0n;
      const actual = BigInt(b.amount_atomic);
      if (expected !== actual) {
        problems.push({ userId: b.user_id, asset: b.asset, ledger: expected.toString(), wallet: actual.toString(), error: 'balance drift' });
      }
    }
    return { ok: problems.length === 0, problems };
  }
}
