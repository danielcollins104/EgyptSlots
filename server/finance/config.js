/**
 * Finance backend configuration.
 *
 * Every secret comes from the server environment (never from the Vite bundle,
 * never from the repository). Anything not explicitly enabled stays disabled:
 * the payment/payout rails are opt-in so unsupported methods cannot affect the
 * rest of the application.
 */

// Jurisdictions where the dual-currency (GC/SC) model is excluded (17 U.S. states).
// Override with DC_BLOCKED_STATES="CA,CT,..." (comma separated USPS codes).
export const DEFAULT_BLOCKED_STATES = [
  'CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV',
];

// State-specific age of majority / sweepstakes minimum age overrides (18+ baseline; 19+ AL/NE; 21+ MS).
export const STATE_MIN_AGES = {
  AL: 19,
  NE: 19,
  MS: 21,
};

export function minAgeForState(state, baseMinAge = 18) {
  const st = String(state || '').trim().toUpperCase();
  return Math.max(Number(baseMinAge) || 18, STATE_MIN_AGES[st] || 18);
}

export const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
  'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD',
  'TN','TX','UT','VT','VA','WA','WV','WI','WY',
];

// Public token contract addresses. VERIFY against the issuer's documentation
// before enabling any network in production.
export const CRYPTO_NETWORKS = {
  base: {
    chainId: 8453,
    label: 'Base',
    confirmations: 20,
    tokens: {
      USDC: { contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
    },
  },
  polygon: {
    chainId: 137,
    label: 'Polygon PoS',
    confirmations: 64,
    tokens: {
      USDC: { contract: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', decimals: 6 },
    },
  },
  ethereum: {
    chainId: 1,
    label: 'Ethereum',
    confirmations: 12,
    tokens: {
      USDC: { contract: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
      USDT: { contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },
    },
  },
};

const list = (v, fallback = []) =>
  v === undefined || v === '' ? fallback : String(v).split(',').map((s) => s.trim()).filter(Boolean);
const num = (v, fallback) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v));

export function loadConfig(env = process.env, overrides = {}) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const cfg = {
    nodeEnv,
    isProd,
    dbPath: env.DC_DB_PATH || './data/casino.db',
    ledgerSecret: env.DC_LEDGER_SECRET || (isProd ? null : 'dev-only-ledger-secret-not-for-production'),
    corsOrigins: list(env.DC_CORS_ORIGINS, isProd ? [] : ['http://localhost:5173', 'http://localhost:3001']),
    trustProxy: env.DC_TRUST_PROXY === 'true',

    compliance: {
      minAge: num(env.DC_MIN_AGE, 18),
      blockedStates: list(env.DC_BLOCKED_STATES, DEFAULT_BLOCKED_STATES).map((s) => s.toUpperCase()),
      welcomeGc: num(env.DC_WELCOME_GC, 10000),
      // Free Alternative Method of Entry (no purchase necessary) - one claim per UTC day.
      amoeDailyGc: num(env.DC_AMOE_DAILY_GC, 2000),
      amoeDailySc: num(env.DC_AMOE_DAILY_SC_CENTS, 100), // cents (1.00 SC = 1 full SC coin)
      // Section 6 & 7 compliance gates: enforced strictly in production (override via env for tests).
      requireW9ForRedemption:
        env.DC_REQUIRE_W9_FOR_REDEMPTION !== undefined
          ? String(env.DC_REQUIRE_W9_FOR_REDEMPTION).toLowerCase() === 'true'
          : isProd,
      requireOfacForRedemption:
        env.DC_REQUIRE_OFAC_FOR_REDEMPTION !== undefined
          ? String(env.DC_REQUIRE_OFAC_FOR_REDEMPTION).toLowerCase() === 'true'
          : isProd,
      taxReportThresholdUsdCents: num(env.DC_TAX_1099_THRESHOLD_CENTS, 60000), // $600.00 IRS Form 1099-MISC
    },

    game: {
      minSpinIntervalMs: num(env.DC_MIN_SPIN_INTERVAL_MS, 250),
      // Real-prize (SC) spins stay OFF in production until the certified RTP is verified and disclosed.
      scPlayEnabled: env.DC_SC_PLAY_ENABLED ? env.DC_SC_PLAY_ENABLED === 'true' : !isProd,
    },

    purchases: {
      minUsdCents: 100,
      maxUsdCents: num(env.DC_MAX_PURCHASE_USD_CENTS, 100000),
      dailyLimitUsdCents: num(env.DC_DAILY_PURCHASE_LIMIT_USD_CENTS, 100000),
      intentTtlMinutes: num(env.DC_INTENT_TTL_MINUTES, 60),
    },

    redemptions: {
      enabledMethods:
        env.DC_REDEMPTION_METHODS === undefined
          ? ['crypto']
          : String(env.DC_REDEMPTION_METHODS).trim() === '' || String(env.DC_REDEMPTION_METHODS).trim().toLowerCase() === 'none'
          ? []
          : list(env.DC_REDEMPTION_METHODS, []),
      minScCents: num(env.DC_REDEEM_MIN_SC_CENTS, 5000),
      maxScCentsPerRequest: num(env.DC_REDEEM_MAX_SC_CENTS, 250000),
      dailyLimitScCents: num(env.DC_REDEEM_DAILY_SC_CENTS, 250000),
      maxRequestsPerDay: num(env.DC_REDEEM_MAX_PER_DAY, 3),
      destinationCoolingHours: num(env.DC_DESTINATION_COOLING_HOURS, 24),
      minAccountAgeHours: num(env.DC_REDEEM_MIN_ACCOUNT_AGE_HOURS, 24),
      // Requests at/above this amount need a SECOND, different admin to approve (dual control).
      dualControlScCents: num(env.DC_DUAL_CONTROL_SC_CENTS, 50000),
      reviewScCents: num(env.DC_REVIEW_SC_CENTS, 25000),
      payoutConfirmations: num(env.DC_PAYOUT_CONFIRMATIONS, 0), // 0 => use network default
    },

    admin: {
      stepUpWindowMinutes: 5,
      adjustMaxScCents: num(env.DC_ADMIN_ADJUST_MAX_SC_CENTS, 10000),
      adjustMaxGc: num(env.DC_ADMIN_ADJUST_MAX_GC, 1000000),
    },

    // Sign in with Google (Google Identity Services). Comma-separated OAuth client IDs accepted as ID-token `aud`;
    // the FIRST one is the Web client ID handed to the browser. Client IDs are public; no client secret is needed.
    google: {
      clientIds: list(env.GOOGLE_CLIENT_IDS || env.GOOGLE_CLIENT_ID, []),
      // iOS OAuth client used by the native Google Sign-In SDK in the iOS app (also accepted as an ID-token audience).
      iosClientId: env.GOOGLE_IOS_CLIENT_ID || null,
    },

    // Persistent sessions: short-lived bearer access sessions + a rotating HttpOnly refresh cookie ("keep me signed in").
    session: {
      refreshTtlDays: num(env.DC_REFRESH_TTL_DAYS, 30),
      refreshAbsoluteDays: num(env.DC_REFRESH_ABSOLUTE_DAYS, 90),
      refreshCookieName: isProd ? '__Host-dc_rt' : 'dc_rt',
      cookieSecure: isProd,
      // Capacitor app WebView origins (Android androidScheme=https, iOS capacitor://). Requests from these origins may
      // opt into receiving the refresh token in the response body so the app can keep it in Keychain/Keystore.
      nativeOrigins: list(env.DC_NATIVE_ORIGINS, ['capacitor://localhost', 'https://localhost']),
    },

    providers: {
      // 'sandbox' is hard-disabled in production.
      // 'stripe' (Card, Apple Pay, Google Pay, Cash App Pay & Link via Payment Element) and
      // 'square' (Cash App Pay + Card / Apple Pay / Google Pay) activate only when listed + configured.
      enabled: list(env.DC_PAYMENT_PROVIDERS, isProd ? [] : ['sandbox']).map((p) => p.toLowerCase()),
      sandboxWebhookSecret: env.DC_SANDBOX_WEBHOOK_SECRET || (isProd ? null : 'dev-only-sandbox-webhook-secret'),
      stripe: {
        secretKey: env.STRIPE_SECRET_KEY ? String(env.STRIPE_SECRET_KEY).trim() : null,
        publishableKey: (env.VITE_STRIPE_PUBLISHABLE_KEY || env.STRIPE_PUBLISHABLE_KEY)
          ? String(env.VITE_STRIPE_PUBLISHABLE_KEY || env.STRIPE_PUBLISHABLE_KEY).trim()
          : null,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET ? String(env.STRIPE_WEBHOOK_SECRET).trim() : null,
        apiVersion: env.STRIPE_API_VERSION ? String(env.STRIPE_API_VERSION).trim() : '2026-03-25.dahlia',
        apiBase: String(env.STRIPE_API_BASE || 'https://api.stripe.com').trim().replace(/\/+$/, ''),
        domain: String(env.DOMAIN || (isProd ? 'https://oopsiwon.com' : 'http://localhost:3001')).trim().replace(/\/+$/, ''),
        statementDescriptorSuffix: env.STRIPE_STATEMENT_DESCRIPTOR_SUFFIX || 'EGYPTSLOTS',
      },
      square: {
        environment: String(env.SQUARE_ENVIRONMENT || (isProd ? 'production' : 'sandbox')).trim().toLowerCase(),
        accessToken: env.SQUARE_ACCESS_TOKEN ? String(env.SQUARE_ACCESS_TOKEN).trim() : null,
        applicationId: env.SQUARE_APPLICATION_ID ? String(env.SQUARE_APPLICATION_ID).trim() : null,
        locationId: env.SQUARE_LOCATION_ID ? String(env.SQUARE_LOCATION_ID).trim() : null,
        webhookSignatureKey: env.SQUARE_WEBHOOK_SIGNATURE_KEY ? String(env.SQUARE_WEBHOOK_SIGNATURE_KEY).trim() : null,
        webhookUrl: env.SQUARE_WEBHOOK_URL ? String(env.SQUARE_WEBHOOK_URL).trim() : null,
        apiVersion: String(env.SQUARE_API_VERSION || '2025-01-23').trim(),
      },
      nowpayments: {
        environment: env.NOWPAYMENTS_ENVIRONMENT || (isProd ? 'production' : 'sandbox'),
        baseUrl: env.NOWPAYMENTS_BASE_URL || env.CRYPTO_GATEWAY_BASE_URL || null,
        apiKey: env.NOWPAYMENTS_API_KEY || env.CRYPTO_GATEWAY_API_KEY || null,
        ipnSecret: env.NOWPAYMENTS_IPN_SECRET || env.CRYPTO_GATEWAY_IPN_SECRET || null,
        ipnUrl: env.NOWPAYMENTS_IPN_URL || null,
        payoutIpnUrl: env.NOWPAYMENTS_PAYOUT_IPN_URL || null,
        payCurrencies: list(env.NOWPAYMENTS_PAY_CURRENCIES, ['btc', 'eth', 'sol', 'usdcbase', 'usdterc20', 'usdttrc20', 'usdtmatic']),
        payoutsEnabled: String(env.NOWPAYMENTS_PAYOUTS_ENABLED || env.CRYPTO_GATEWAY_PAYOUTS_ENABLED || '').toLowerCase() === 'true',
        email: env.NOWPAYMENTS_EMAIL || null,
        password: env.NOWPAYMENTS_PASSWORD || null,
        payoutCurrencies: list(env.NOWPAYMENTS_PAYOUT_CURRENCIES, ['usdcbase', 'usdterc20', 'usdttrc20', 'usdtmatic', 'btc', 'eth', 'sol']),
      },
      nmi: {
        apiBase: String(env.NMI_API_BASE || 'https://secure.nmi.com').trim().replace(/\/+$/, ''),
        securityKey: env.NMI_SECURITY_KEY ? String(env.NMI_SECURITY_KEY).trim() : null,
        tokenizationKey: env.NMI_TOKENIZATION_KEY ? String(env.NMI_TOKENIZATION_KEY).trim() : null,
        webhookSecret: env.NMI_WEBHOOK_SECRET ? String(env.NMI_WEBHOOK_SECRET).trim() : null,
        applePayEnabled:
          env.NMI_APPLE_PAY_ENABLED !== undefined
            ? String(env.NMI_APPLE_PAY_ENABLED).toLowerCase() === 'true'
            : true,
        googlePayEnabled:
          env.NMI_GOOGLE_PAY_ENABLED !== undefined
            ? String(env.NMI_GOOGLE_PAY_ENABLED).toLowerCase() === 'true'
            : true,
        googleMerchantId: env.NMI_GOOGLE_MERCHANT_ID ? String(env.NMI_GOOGLE_MERCHANT_ID).trim() : null,
        allowSavedCards:
          env.NMI_ALLOW_SAVED_CARDS !== undefined
            ? String(env.NMI_ALLOW_SAVED_CARDS).toLowerCase() === 'true'
            : true,
      },
    },

    crypto: {
      enabledNetworks: list(env.DC_CRYPTO_NETWORKS, []),
      // Receive-only address. Private keys NEVER live in this application.
      treasuryAddress: env.DC_CRYPTO_TREASURY_ADDRESS || null,
      rpcUrls: {
        base: env.DC_RPC_BASE || null,
        polygon: env.DC_RPC_POLYGON || null,
        ethereum: env.DC_RPC_ETHEREUM || null,
      },
    },

    // Non-custodial embedded wallet infrastructure (Turnkey primary, Privy REST secondary, dev-only sandbox).
    embeddedWallet: {
      provider: String(env.DC_WALLET_PROVIDER || (isProd ? '' : 'sandbox')).trim().toLowerCase(),
      defaultAsset: String(env.DC_DEFAULT_CRYPTO_ASSET || 'usdc_base').trim().toLowerCase(),
      enabledAssets: list(env.DC_EMBEDDED_CRYPTO_ASSETS, ['usdc_base', 'sol', 'btc', 'eth_base', 'usdt_polygon']).map((a) => a.toLowerCase()),
      singleSpendLimitUsdCents: num(env.DC_WALLET_SINGLE_SPEND_LIMIT_USD_CENTS, 100000),
      dailySpendLimitUsdCents: num(env.DC_WALLET_DAILY_SPEND_LIMIT_USD_CENTS, 250000),
      turnkey: {
        apiBase: env.TURNKEY_API_BASE || 'https://api.turnkey.com',
        organizationId: env.TURNKEY_ORGANIZATION_ID || null,
        apiPublicKey: env.TURNKEY_API_PUBLIC_KEY || null,
        apiPrivateKey: env.TURNKEY_API_PRIVATE_KEY || null,
      },
      privy: {
        apiBase: env.PRIVY_API_BASE || 'https://api.privy.io',
        appId: env.PRIVY_APP_ID || null,
        appSecret: env.PRIVY_APP_SECRET || null,
        authorizationKey: env.PRIVY_AUTHORIZATION_KEY || null,
      },
    },

    // Fiat-to-crypto on-ramp & crypto-to-fiat off-ramp partners (all opt-in & fail-closed in production).
    onOffRamp: {
      enabledProviders: list(env.DC_ONRAMP_PROVIDERS, isProd ? [] : ['sandbox']).map((p) => p.toLowerCase()),
      enabledOffRampProviders: list(env.DC_OFFRAMP_PROVIDERS, isProd ? [] : ['sandbox']).map((p) => p.toLowerCase()),
      minUsdCents: num(env.DC_ONRAMP_MIN_USD_CENTS, 500),
      maxUsdCents: num(env.DC_ONRAMP_MAX_USD_CENTS, 250000),
      dailyLimitUsdCents: num(env.DC_ONRAMP_DAILY_LIMIT_USD_CENTS, 250000),
      orderTtlMinutes: num(env.DC_ONRAMP_TTL_MINUTES, 30),
      sandboxWebhookSecret: env.DC_ONRAMP_SANDBOX_SECRET || (isProd ? null : 'dev-only-onramp-webhook-secret'),
      coinbase: {
        apiBase: env.COINBASE_ONRAMP_API_BASE || 'https://api.developer.coinbase.com',
        appId: env.COINBASE_CDP_APP_ID || null,
        apiKeyName: env.COINBASE_CDP_API_KEY_NAME || null,
        apiPrivateKey: env.COINBASE_CDP_API_PRIVATE_KEY || null,
        webhookSecret: env.COINBASE_ONRAMP_WEBHOOK_SECRET || null,
        redirectUrl: env.COINBASE_ONRAMP_REDIRECT_URL || null,
      },
      moonpay: {
        environment: String(env.MOONPAY_ENVIRONMENT || (isProd ? 'production' : 'sandbox')).trim().toLowerCase(),
        publishableKey: env.MOONPAY_PUBLISHABLE_KEY ? String(env.MOONPAY_PUBLISHABLE_KEY).trim().replace(/^['"]|['"]$/g, '') : null,
        secretKey: env.MOONPAY_SECRET_KEY ? String(env.MOONPAY_SECRET_KEY).trim().replace(/^['"]|['"]$/g, '') : null,
        webhookSecret: env.MOONPAY_WEBHOOK_SECRET ? String(env.MOONPAY_WEBHOOK_SECRET).trim().replace(/^['"]|['"]$/g, '') : null,
        redirectUrl: env.MOONPAY_REDIRECT_URL ? String(env.MOONPAY_REDIRECT_URL).trim() : null,
      },
      transak: {
        environment: env.TRANSAK_ENVIRONMENT || (isProd ? 'production' : 'sandbox'),
        apiKey: env.TRANSAK_API_KEY || null,
        apiSecret: env.TRANSAK_API_SECRET || null,
        redirectUrl: env.TRANSAK_REDIRECT_URL || null,
      },
    },
  };

  const merged = deepMerge(cfg, overrides);
  if (isProd && !merged.ledgerSecret) {
    throw new Error('DC_LEDGER_SECRET must be set in production');
  }

  let entertainmentOnly;
  const rawMode = String(overrides?.store?.mode ?? env.DC_STORE_MODE ?? '').trim().toLowerCase();
  if (typeof overrides?.store?.entertainmentOnly === 'boolean') {
    entertainmentOnly = overrides.store.entertainmentOnly;
  } else if (rawMode === 'gc_only' || rawMode === 'entertainment') {
    entertainmentOnly = true;
  } else if (rawMode === 'sweepstakes' || rawMode === 'dual') {
    entertainmentOnly = false;
  } else {
    entertainmentOnly = isProd;
  }

  merged.store = {
    mode: entertainmentOnly ? 'gc_only' : 'sweepstakes',
    entertainmentOnly,
  };
  if (entertainmentOnly) {
    merged.compliance.amoeDailySc = 0;
    merged.game.scPlayEnabled = false;
    merged.redemptions.enabledMethods = [];
    merged.redemptions.enabled = false;
  } else {
    merged.redemptions.enabled = merged.redemptions.enabledMethods.length > 0;
  }

  return merged;
}

function deepMerge(a, b) {
  if (!b || typeof b !== 'object') return a;
  const out = Array.isArray(a) ? [...a] : { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof a?.[k] === 'object' ? deepMerge(a[k], v) : v;
  }
  return out;
}
