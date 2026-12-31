/**
 * Authoritative SQLite schema shared by both Node (`Db`) and Cloudflare Durable Objects (`DurableObjectDb`).
 * Keep additive (`CREATE ... IF NOT EXISTS`) and compatible with both `node:sqlite` and Cloudflare SQLite DO storage.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'PLAYER' CHECK (role IN ('PLAYER','SUPPORT','FINANCE','ADMIN')),
  dob TEXT,
  state TEXT,
  kyc_status TEXT NOT NULL DEFAULT 'none' CHECK (kyc_status IN ('none','pending','verified','rejected')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','frozen','closed')),
  self_excluded_until TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_step_up_at TEXT,
  ip TEXT
);

CREATE TABLE IF NOT EXISTS auth_throttle (
  key TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  gc INTEGER NOT NULL DEFAULT 0 CHECK (gc >= 0),
  sc INTEGER NOT NULL DEFAULT 0 CHECK (sc >= 0),
  sc_hold INTEGER NOT NULL DEFAULT 0 CHECK (sc_hold >= 0),
  sc_unplayed INTEGER NOT NULL DEFAULT 0 CHECK (sc_unplayed >= 0),
  version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ledger (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('GC','SC')),
  bucket TEXT NOT NULL CHECK (bucket IN ('AVAILABLE','HOLD')),
  amount INTEGER NOT NULL,
  balance_before INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  status TEXT NOT NULL DEFAULT 'posted',
  ref_type TEXT,
  ref_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, seq);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;

-- Double-entry counterpart: every ledger row has exactly one contra row on a named system account,
-- so for each currency SUM(ledger.amount) + SUM(journal.amount) = 0 at all times.
CREATE TABLE IF NOT EXISTS journal (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ledger_id TEXT NOT NULL UNIQUE REFERENCES ledger(id),
  account TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('GC','SC')),
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_account ON journal(account, currency);
CREATE TRIGGER IF NOT EXISTS journal_no_update BEFORE UPDATE ON journal
BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;
CREATE TRIGGER IF NOT EXISTS journal_no_delete BEFORE DELETE ON journal
BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;

CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  actor_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;

CREATE TABLE IF NOT EXISTS payment_intents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  method TEXT NOT NULL,
  package_id TEXT NOT NULL,
  amount_usd_cents INTEGER NOT NULL CHECK (amount_usd_cents > 0),
  gc INTEGER NOT NULL CHECK (gc > 0),
  sc_bonus_cents INTEGER NOT NULL CHECK (sc_bonus_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('created','pending','succeeded','failed','expired','refunded','disputed','review')),
  provider_ref TEXT,
  idempotency_key TEXT NOT NULL,
  failure_reason TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  credited_at TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_intent_provider_ref ON payment_intents(provider, provider_ref) WHERE provider_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  intent_id TEXT,
  type TEXT NOT NULL,
  outcome TEXT NOT NULL,
  raw TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);
CREATE TRIGGER IF NOT EXISTS pevents_no_delete BEFORE DELETE ON payment_events
BEGIN SELECT RAISE(ABORT, 'payment events are append-only'); END;

CREATE TABLE IF NOT EXISTS crypto_intents (
  intent_id TEXT PRIMARY KEY REFERENCES payment_intents(id),
  network TEXT NOT NULL,
  chain_id INTEGER NOT NULL,
  token TEXT NOT NULL,
  token_contract TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  treasury_address TEXT NOT NULL,
  expected_atomic TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crypto_intent_amt ON crypto_intents(network, token, expected_atomic);

CREATE TABLE IF NOT EXISTS crypto_transfers (
  id TEXT PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  token_contract TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  amount_atomic TEXT NOT NULL,
  intent_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('credited','unmatched','resolved','rejected')),
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (chain_id, tx_hash, log_index)
);

CREATE TABLE IF NOT EXISTS chain_cursors (
  network TEXT PRIMARY KEY,
  last_block INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payout_destinations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  method TEXT NOT NULL,
  network TEXT NOT NULL,
  token TEXT NOT NULL,
  address TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL,
  usable_after TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE (user_id, network, token, address)
);

CREATE TABLE IF NOT EXISTS redemptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount_sc_cents INTEGER NOT NULL CHECK (amount_sc_cents > 0),
  method TEXT NOT NULL,
  network TEXT NOT NULL,
  token TEXT NOT NULL,
  token_contract TEXT NOT NULL,
  destination_id TEXT NOT NULL REFERENCES payout_destinations(id),
  destination_address TEXT NOT NULL,
  amount_atomic TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','under_review','approved','processing','completed','rejected','failed','cancelled')),
  risk_flags TEXT NOT NULL DEFAULT '[]',
  first_approver TEXT,
  approved_by TEXT,
  tx_hash TEXT UNIQUE,
  reason TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
-- At most one non-terminal redemption per player (duplicate redemption protection).
CREATE UNIQUE INDEX IF NOT EXISTS idx_redemption_one_active ON redemptions(user_id)
  WHERE status IN ('pending','under_review','approved','processing');

CREATE TABLE IF NOT EXISTS redemption_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  redemption_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS revents_no_update BEFORE UPDATE ON redemption_events
BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER IF NOT EXISTS revents_no_delete BEFORE DELETE ON redemption_events
BEGIN SELECT RAISE(ABORT, 'append-only'); END;

CREATE TABLE IF NOT EXISTS mail_payout_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL,
  address_line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  delivery_notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mail_payout_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  amount_sc_cents INTEGER NOT NULL CHECK (amount_sc_cents > 0),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL,
  address_line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  delivery_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending_review','approved','mailed','completed','rejected','cancelled')),
  carrier TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  admin_notes TEXT NOT NULL DEFAULT '',
  reason TEXT,
  reviewed_by TEXT,
  mailed_at TEXT,
  completed_at TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_payout_one_active ON mail_payout_requests(user_id)
  WHERE status IN ('pending_review','approved','mailed');
CREATE INDEX IF NOT EXISTS idx_mail_payout_user_created ON mail_payout_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mail_payout_status_created ON mail_payout_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS seeds (
  user_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  server_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  nonce INTEGER NOT NULL DEFAULT 0,
  revealed_at TEXT,
  PRIMARY KEY (user_id, epoch)
);

CREATE TABLE IF NOT EXISTS spins (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  lines INTEGER NOT NULL,
  line_bet TEXT NOT NULL,
  bet INTEGER NOT NULL,
  win INTEGER NOT NULL,
  epoch INTEGER NOT NULL,
  nonce INTEGER NOT NULL,
  client_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  stops TEXT NOT NULL,
  result TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
CREATE TRIGGER IF NOT EXISTS spins_no_update BEFORE UPDATE ON spins
BEGIN SELECT RAISE(ABORT, 'spins are append-only'); END;
CREATE TRIGGER IF NOT EXISTS spins_no_delete BEFORE DELETE ON spins
BEGIN SELECT RAISE(ABORT, 'spins are append-only'); END;
CREATE INDEX IF NOT EXISTS idx_spins_user_created ON spins(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS promo_claims (
  user_id TEXT NOT NULL,
  promo_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, promo_id, period_key)
);

CREATE TABLE IF NOT EXISTS nowpayments_payouts (
  redemption_id TEXT PRIMARY KEY REFERENCES redemptions(id),
  withdrawal_id TEXT UNIQUE,
  batch_withdrawal_id TEXT,
  currency TEXT NOT NULL,
  crypto_amount TEXT,
  np_status TEXT NOT NULL,
  tx_hash TEXT,
  verified_at TEXT,
  raw TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payout_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  redemption_id TEXT,
  withdrawal_id TEXT,
  status TEXT NOT NULL,
  outcome TEXT NOT NULL,
  raw TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);
CREATE TRIGGER IF NOT EXISTS payoutevents_no_delete BEFORE DELETE ON payout_events
BEGIN SELECT RAISE(ABORT, 'payout events are append-only'); END;

CREATE TABLE IF NOT EXISTS player_game_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  bonus_meter INTEGER NOT NULL DEFAULT 0 CHECK (bonus_meter >= 0),
  anubis_charge INTEGER NOT NULL DEFAULT 0 CHECK (anubis_charge >= 0 AND anubis_charge <= 4),
  bastet_charge INTEGER NOT NULL DEFAULT 0 CHECK (bastet_charge >= 0 AND bastet_charge <= 4),
  next_guardian TEXT NOT NULL DEFAULT 'anubis' CHECK (next_guardian IN ('anubis','bastet')),
  vip_xp INTEGER NOT NULL DEFAULT 0 CHECK (vip_xp >= 0),
  vip_level INTEGER NOT NULL DEFAULT 1 CHECK (vip_level >= 1),
  total_spins INTEGER NOT NULL DEFAULT 0 CHECK (total_spins >= 0),
  total_wins INTEGER NOT NULL DEFAULT 0 CHECK (total_wins >= 0),
  daily_streak INTEGER NOT NULL DEFAULT 0 CHECK (daily_streak >= 0),
  last_daily_date TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bonus_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  spin_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('GC','SC')),
  type TEXT NOT NULL CHECK (type IN ('free_spins','bonus_chamber','guardian_climax')),
  chosen_mode TEXT,
  lines INTEGER NOT NULL,
  line_bet TEXT NOT NULL,
  bet_units INTEGER NOT NULL CHECK (bet_units > 0),
  status TEXT NOT NULL CHECK (status IN ('open','completed')),
  payout_units INTEGER NOT NULL DEFAULT 0 CHECK (payout_units >= 0),
  config_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bonus_sessions_user ON bonus_sessions(user_id, status, created_at);

CREATE TABLE IF NOT EXISTS daily_missions (
  user_id TEXT NOT NULL REFERENCES users(id),
  date_key TEXT NOT NULL,
  spins INTEGER NOT NULL DEFAULT 0 CHECK (spins >= 0),
  bonuses INTEGER NOT NULL DEFAULT 0 CHECK (bonuses >= 0),
  big_wins INTEGER NOT NULL DEFAULT 0 CHECK (big_wins >= 0),
  modes_json TEXT NOT NULL DEFAULT '{}',
  claimed_json TEXT NOT NULL DEFAULT '{}',
  trio_claimed INTEGER NOT NULL DEFAULT 0 CHECK (trio_claimed IN (0,1)),
  sc_awarded_cents INTEGER NOT NULL DEFAULT 0 CHECK (sc_awarded_cents >= 0),
  last_visit TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date_key)
);

CREATE TABLE IF NOT EXISTS daily_mission_metrics (
  user_id TEXT NOT NULL REFERENCES users(id),
  date_key TEXT NOT NULL,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date_key)
);

CREATE TABLE IF NOT EXISTS weekly_missions (
  user_id TEXT NOT NULL REFERENCES users(id),
  week_key TEXT NOT NULL,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  claimed_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, week_key)
);

CREATE TABLE IF NOT EXISTS player_progression (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  season_key TEXT NOT NULL,
  pass_xp INTEGER NOT NULL DEFAULT 0 CHECK (pass_xp >= 0),
  pass_premium INTEGER NOT NULL DEFAULT 0 CHECK (pass_premium IN (0,1)),
  pass_free_claimed_json TEXT NOT NULL DEFAULT '{}',
  pass_premium_claimed_json TEXT NOT NULL DEFAULT '{}',
  story_state_json TEXT NOT NULL DEFAULT '{}',
  ankh_shields INTEGER NOT NULL DEFAULT 2 CHECK (ankh_shields >= 0),
  total_hard_clears INTEGER NOT NULL DEFAULT 0 CHECK (total_hard_clears >= 0),
  unlocked_auras_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geo_checks (
  session_token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  country TEXT,
  state TEXT,
  in_us INTEGER NOT NULL DEFAULT 1 CHECK (in_us IN (0,1)),
  source TEXT NOT NULL,
  lat REAL,
  lng REAL,
  accuracy REAL,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0,1)),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_geo_checks_user ON geo_checks(user_id, updated_at);

-- Federated identities (Sign in with Google). Keyed by the provider's stable subject ID, never by email.
CREATE TABLE IF NOT EXISTS user_identities (
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  email TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  PRIMARY KEY (provider, subject)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_identities_user_provider ON user_identities(user_id, provider);

-- Single-use, short-lived nonces bound into Google ID tokens (replay protection).
CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Single-use tickets that carry a VERIFIED Google identity into profile completion (age/state) or password linking.
CREATE TABLE IF NOT EXISTS oauth_tickets (
  ticket_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('signup','link')),
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Persistent "keep me signed in" refresh tokens (hashed, rotated on every use, reuse-detected per family).
CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  family_created_at TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  rotated_at TEXT,
  replaced_by_hash TEXT,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens(family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- WebAuthn Passkeys (discoverable credentials for Conditional UI, Immediate Quick Sign-In & Silent Post-Login Promotion)
CREATE TABLE IF NOT EXISTS user_passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key_spki TEXT NOT NULL,
  alg INTEGER NOT NULL DEFAULT -7,
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  transports_json TEXT NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT 'Device Passkey',
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  challenge TEXT PRIMARY KEY,
  user_id TEXT,
  purpose TEXT NOT NULL CHECK (purpose IN ('login','register')),
  rp_id TEXT NOT NULL,
  expected_uv TEXT NOT NULL DEFAULT 'preferred',
  conditional INTEGER NOT NULL DEFAULT 0 CHECK (conditional IN (0,1)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- ============================================================================
-- Embedded Non-Custodial Crypto Wallet, On-Ramp, Checkout & Off-Ramp Tables
-- Private keys NEVER enter this database; only enclave/provider public IDs and
-- public addresses are stored here.
-- ============================================================================
CREATE TABLE IF NOT EXISTS embedded_wallets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  provider TEXT NOT NULL CHECK (provider IN ('turnkey','privy','sandbox')),
  provider_sub_org_id TEXT,
  provider_wallet_id TEXT NOT NULL,
  evm_address TEXT NOT NULL,
  sol_address TEXT NOT NULL,
  btc_address TEXT NOT NULL,
  preferred_asset TEXT NOT NULL DEFAULT 'usdc_base',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','frozen')),
  recovery_configured INTEGER NOT NULL DEFAULT 1 CHECK (recovery_configured IN (0,1)),
  freeze_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_embedded_wallets_evm ON embedded_wallets(evm_address);

-- Per-user, per-asset embedded crypto balances in exact BigInt atomic units (stored as decimal text to exceed 53-bit JS floats).
CREATE TABLE IF NOT EXISTS crypto_wallet_balances (
  user_id TEXT NOT NULL REFERENCES users(id),
  asset TEXT NOT NULL,
  amount_atomic TEXT NOT NULL DEFAULT '0',
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, asset)
);

-- Append-only, HMAC hash-chained ledger for every embedded crypto balance movement.
CREATE TABLE IF NOT EXISTS crypto_ledger (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  asset TEXT NOT NULL,
  type TEXT NOT NULL,
  delta_atomic TEXT NOT NULL,
  before_atomic TEXT NOT NULL,
  after_atomic TEXT NOT NULL,
  usd_cents INTEGER NOT NULL DEFAULT 0,
  fee_usd_cents INTEGER NOT NULL DEFAULT 0,
  exchange_rate TEXT NOT NULL DEFAULT '1',
  ref_type TEXT,
  ref_id TEXT,
  tx_hash TEXT,
  provider_ref TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crypto_ledger_user ON crypto_ledger(user_id, seq);
CREATE INDEX IF NOT EXISTS idx_crypto_ledger_asset ON crypto_ledger(user_id, asset, seq);
CREATE TRIGGER IF NOT EXISTS crypto_ledger_no_update BEFORE UPDATE ON crypto_ledger
BEGIN SELECT RAISE(ABORT, 'crypto ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS crypto_ledger_no_delete BEFORE DELETE ON crypto_ledger
BEGIN SELECT RAISE(ABORT, 'crypto ledger is append-only'); END;

CREATE TABLE IF NOT EXISTS onramp_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  wallet_id TEXT NOT NULL REFERENCES embedded_wallets(id),
  provider TEXT NOT NULL,
  asset TEXT NOT NULL,
  network TEXT NOT NULL,
  fiat_usd_cents INTEGER NOT NULL CHECK (fiat_usd_cents > 0),
  fee_usd_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_usd_cents >= 0),
  expected_crypto_atomic TEXT NOT NULL,
  settled_crypto_atomic TEXT,
  exchange_rate TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','pending','completed','failed','expired','review')),
  provider_order_id TEXT,
  target_package_id TEXT,
  idempotency_key TEXT NOT NULL,
  session_url TEXT,
  tx_hash TEXT,
  failure_reason TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_onramp_provider_order ON onramp_orders(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_onramp_user ON onramp_orders(user_id, created_at);

CREATE TABLE IF NOT EXISTS offramp_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  wallet_id TEXT NOT NULL REFERENCES embedded_wallets(id),
  redemption_id TEXT REFERENCES redemptions(id),
  provider TEXT NOT NULL,
  asset TEXT NOT NULL,
  network TEXT NOT NULL,
  crypto_atomic TEXT NOT NULL,
  fiat_usd_cents INTEGER NOT NULL CHECK (fiat_usd_cents > 0),
  fee_usd_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_usd_cents >= 0),
  exchange_rate TEXT NOT NULL,
  payout_method TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','pending','processing','completed','failed','cancelled')),
  provider_order_id TEXT,
  session_url TEXT,
  tx_hash TEXT,
  failure_reason TEXT,
  idempotency_key TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_offramp_provider_order ON offramp_orders(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_offramp_user ON offramp_orders(user_id, created_at);

CREATE TABLE IF NOT EXISTS crypto_webhook_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('onramp','offramp','wallet')),
  order_id TEXT,
  status TEXT NOT NULL,
  outcome TEXT NOT NULL,
  raw TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (provider, event_id)
);
CREATE TRIGGER IF NOT EXISTS cwebhooks_no_delete BEFORE DELETE ON crypto_webhook_events
BEGIN SELECT RAISE(ABORT, 'crypto webhook events are append-only'); END;

-- Server-enforced Responsible Gambling limits (deposit/loss limits, session reminders, 24h cooling-off on increases)
CREATE TABLE IF NOT EXISTS user_rg_limits (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  daily_deposit_limit_cents INTEGER CHECK (daily_deposit_limit_cents IS NULL OR daily_deposit_limit_cents >= 0),
  weekly_deposit_limit_cents INTEGER CHECK (weekly_deposit_limit_cents IS NULL OR weekly_deposit_limit_cents >= 0),
  daily_loss_limit_gc INTEGER CHECK (daily_loss_limit_gc IS NULL OR daily_loss_limit_gc >= 0),
  daily_loss_limit_sc_cents INTEGER CHECK (daily_loss_limit_sc_cents IS NULL OR daily_loss_limit_sc_cents >= 0),
  session_reminder_mins INTEGER NOT NULL DEFAULT 60 CHECK (session_reminder_mins >= 10 AND session_reminder_mins <= 240),
  pending_increase_json TEXT,
  pending_increase_effective_at TEXT,
  updated_at TEXT NOT NULL
);

-- Tax (IRS Form W-9 / 1099-MISC $600+ / Backup Withholding) & OFAC Sanctions Screening records
-- Security invariant: NEVER store plaintext SSN/TIN; only masked last-4 digits and salted SHA-256 hash.
CREATE TABLE IF NOT EXISTS user_compliance_tax (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  w9_status TEXT NOT NULL DEFAULT 'none' CHECK (w9_status IN ('none','submitted','verified','rejected')),
  w9_legal_name TEXT,
  w9_tax_classification TEXT,
  w9_tin_last4 TEXT,
  w9_tin_hash TEXT,
  w9_address TEXT,
  w9_state TEXT,
  w9_backup_withholding INTEGER NOT NULL DEFAULT 0 CHECK (w9_backup_withholding IN (0,1)),
  w9_submitted_at TEXT,
  w9_verified_at TEXT,
  w9_verified_by TEXT,
  ofac_status TEXT NOT NULL DEFAULT 'pending' CHECK (ofac_status IN ('pending','cleared','flagged')),
  ofac_checked_at TEXT,
  ofac_checked_by TEXT,
  ofac_notes TEXT,
  updated_at TEXT NOT NULL
);

-- CCPA/CPRA (California) and VCDPA (Virginia) verifiable consumer privacy rights requests
CREATE TABLE IF NOT EXISTS privacy_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  jurisdiction TEXT NOT NULL DEFAULT 'US',
  request_type TEXT NOT NULL CHECK (request_type IN ('export','delete','correct','opt_out')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','completed','denied')),
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_user ON privacy_requests(user_id, created_at);

-- Tokenized Saved Card-on-File vault (PCI SAQ-A: stores ONLY opaque gateway vault_id + masked brand/last4/exp; NEVER PAN or CVV)
CREATE TABLE IF NOT EXISTS saved_payment_methods (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'card',
  last4 TEXT NOT NULL,
  exp_month INTEGER,
  exp_year INTEGER,
  label TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  UNIQUE (user_id, provider, vault_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_pm_user ON saved_payment_methods(user_id, revoked_at, is_default DESC);

-- ============================================================================
-- Server-Authoritative 4-Tier Jackpot Pools & Immutable Winner Receipts
-- Progressive balances, contributions, reserves, and cap overflows are stored
-- in exact integer sub-units (1 base unit = 10,000 sub-units) to guarantee
-- zero floating-point drift and zero rounding loss on low-bet spins.
-- ============================================================================
CREATE TABLE IF NOT EXISTS jackpot_pools (
  currency TEXT NOT NULL CHECK (currency IN ('GC','SC')),
  tier_id TEXT NOT NULL CHECK (tier_id IN ('mini','minor','major','grand')),
  tier_type TEXT NOT NULL CHECK (tier_type IN ('fixed','progressive')),
  seed_sub_units INTEGER NOT NULL CHECK (seed_sub_units >= 0),
  pool_sub_units INTEGER NOT NULL CHECK (pool_sub_units >= 0),
  reserve_sub_units INTEGER NOT NULL DEFAULT 0,
  overflow_sub_units INTEGER NOT NULL DEFAULT 0 CHECK (overflow_sub_units >= 0),
  cap_sub_units INTEGER,
  total_wagered_units INTEGER NOT NULL DEFAULT 0 CHECK (total_wagered_units >= 0),
  total_contributed_sub_units INTEGER NOT NULL DEFAULT 0 CHECK (total_contributed_sub_units >= 0),
  total_paid_units INTEGER NOT NULL DEFAULT 0 CHECK (total_paid_units >= 0),
  hit_count INTEGER NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  last_hit_at TEXT,
  last_winner_alias TEXT,
  last_win_units INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (currency, tier_id)
);

CREATE TABLE IF NOT EXISTS jackpot_wins (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  confirmation_code TEXT NOT NULL UNIQUE,
  spin_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  winner_alias TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('GC','SC')),
  tier_id TEXT NOT NULL CHECK (tier_id IN ('mini','minor','major','grand')),
  tier_label TEXT NOT NULL,
  jackpot_type TEXT NOT NULL CHECK (jackpot_type IN ('fixed','progressive')),
  bet_units INTEGER NOT NULL CHECK (bet_units > 0),
  seed_units INTEGER NOT NULL CHECK (seed_units >= 0),
  progressive_units INTEGER NOT NULL DEFAULT 0 CHECK (progressive_units >= 0),
  payout_units INTEGER NOT NULL CHECK (payout_units > 0),
  pool_before_units INTEGER NOT NULL CHECK (pool_before_units >= 0),
  pool_after_units INTEGER NOT NULL CHECK (pool_after_units >= 0),
  hit_probability REAL NOT NULL,
  rng_draw REAL NOT NULL,
  epoch INTEGER NOT NULL,
  nonce INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jackpot_wins_created ON jackpot_wins(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jackpot_wins_user ON jackpot_wins(user_id, created_at DESC);
CREATE TRIGGER IF NOT EXISTS jackpot_wins_no_update BEFORE UPDATE ON jackpot_wins
BEGIN SELECT RAISE(ABORT, 'jackpot_wins is append-only'); END;
CREATE TRIGGER IF NOT EXISTS jackpot_wins_no_delete BEFORE DELETE ON jackpot_wins
BEGIN SELECT RAISE(ABORT, 'jackpot_wins is append-only'); END;

-- ============================================================================
-- Unified Retention, Progression, Achievements, Collections, Centralized
-- Rewards, Modular Events, Social, Lifecycle, Privacy-Conscious Analytics &
-- Admin Configuration Tables (Additive, Node SQLite & Cloudflare DO Compatible)
-- ============================================================================

CREATE TABLE IF NOT EXISTS player_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  display_alias TEXT NOT NULL,
  friend_code TEXT NOT NULL UNIQUE,
  avatar TEXT NOT NULL DEFAULT '👑',
  motto TEXT NOT NULL DEFAULT '',
  equipped_theme TEXT NOT NULL DEFAULT 'theme_royal_gold',
  equipped_aura TEXT NOT NULL DEFAULT 'default',
  equipped_frame TEXT NOT NULL DEFAULT 'frame_classic',
  owned_cosmetics_json TEXT NOT NULL DEFAULT '["theme_royal_gold","frame_classic"]',
  profile_visibility TEXT NOT NULL DEFAULT 'public' CHECK (profile_visibility IN ('public','friends','private')),
  show_on_leaderboards INTEGER NOT NULL DEFAULT 1 CHECK (show_on_leaderboards IN (0,1)),
  allow_friend_requests INTEGER NOT NULL DEFAULT 1 CHECK (allow_friend_requests IN (0,1)),
  allow_cosmetic_gifts INTEGER NOT NULL DEFAULT 1 CHECK (allow_cosmetic_gifts IN (0,1)),
  analytics_opt_in INTEGER NOT NULL DEFAULT 1 CHECK (analytics_opt_in IN (0,1)),
  onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0,1)),
  tutorial_steps_json TEXT NOT NULL DEFAULT '{}',
  participation_xp INTEGER NOT NULL DEFAULT 0 CHECK (participation_xp >= 0),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_alias ON player_profiles(display_alias);

CREATE TABLE IF NOT EXISTS player_achievements (
  user_id TEXT NOT NULL REFERENCES users(id),
  achievement_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
  completed_at TEXT,
  claimed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, achievement_id)
);
CREATE INDEX IF NOT EXISTS idx_player_achievements_user ON player_achievements(user_id, completed_at);

CREATE TABLE IF NOT EXISTS player_collections (
  user_id TEXT NOT NULL REFERENCES users(id),
  collection_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1 CHECK (count >= 1),
  first_acquired_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, collection_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_player_collections_user ON player_collections(user_id, collection_id);

CREATE TABLE IF NOT EXISTS player_collection_wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  shards INTEGER NOT NULL DEFAULT 0 CHECK (shards >= 0),
  completed_sets_json TEXT NOT NULL DEFAULT '[]',
  claimed_sets_json TEXT NOT NULL DEFAULT '[]',
  album_claimed INTEGER NOT NULL DEFAULT 0 CHECK (album_claimed IN (0,1)),
  updated_at TEXT NOT NULL
);

-- Centralized, append-only reward ledger preventing any duplicate grant across all reward types.
CREATE TABLE IF NOT EXISTS reward_grants (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  reward_type TEXT NOT NULL CHECK (reward_type IN ('daily','weekly','achievement','collection','event','cosmetic','promo','welcome_back')),
  reward_key TEXT NOT NULL,
  period_key TEXT NOT NULL DEFAULT 'once',
  gc_amount INTEGER NOT NULL DEFAULT 0 CHECK (gc_amount >= 0),
  sc_cents INTEGER NOT NULL DEFAULT 0 CHECK (sc_cents >= 0),
  xp_amount INTEGER NOT NULL DEFAULT 0 CHECK (xp_amount >= 0),
  shards_amount INTEGER NOT NULL DEFAULT 0 CHECK (shards_amount >= 0),
  cosmetic_id TEXT,
  ledger_gc_id TEXT,
  ledger_sc_id TEXT,
  rule_summary TEXT NOT NULL DEFAULT '',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, reward_type, reward_key, period_key)
);
CREATE INDEX IF NOT EXISTS idx_reward_grants_user ON reward_grants(user_id, created_at DESC);
CREATE TRIGGER IF NOT EXISTS reward_grants_no_update BEFORE UPDATE ON reward_grants
BEGIN SELECT RAISE(ABORT, 'reward_grants is append-only'); END;
CREATE TRIGGER IF NOT EXISTS reward_grants_no_delete BEFORE DELETE ON reward_grants
BEGIN SELECT RAISE(ABORT, 'reward_grants is append-only'); END;

CREATE TABLE IF NOT EXISTS promo_campaigns (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  gc_amount INTEGER NOT NULL DEFAULT 0 CHECK (gc_amount >= 0),
  sc_cents INTEGER NOT NULL DEFAULT 0 CHECK (sc_cents >= 0),
  xp_amount INTEGER NOT NULL DEFAULT 0 CHECK (xp_amount >= 0),
  cosmetic_id TEXT,
  max_redemptions INTEGER NOT NULL DEFAULT 1000 CHECK (max_redemptions >= 1),
  redemption_count INTEGER NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  min_level INTEGER NOT NULL DEFAULT 1 CHECK (min_level >= 1),
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('weekend','seasonal','themed_machine','collection','achievement_challenge','community','tournament')),
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  theme_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('scheduled','active','paused','ended')),
  starts_at TEXT,
  ends_at TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  community_goal INTEGER NOT NULL DEFAULT 0 CHECK (community_goal >= 0),
  community_progress INTEGER NOT NULL DEFAULT 0 CHECK (community_progress >= 0),
  reward_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status, type);

CREATE TABLE IF NOT EXISTS event_participation (
  event_id TEXT NOT NULL REFERENCES events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0),
  contribution INTEGER NOT NULL DEFAULT 0 CHECK (contribution >= 0),
  milestones_claimed_json TEXT NOT NULL DEFAULT '{}',
  community_claimed INTEGER NOT NULL DEFAULT 0 CHECK (community_claimed IN (0,1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_event_part_board ON event_participation(event_id, score DESC);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id),
  addressee_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('pending','accepted','declined','blocked')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id, status);

CREATE TABLE IF NOT EXISTS cosmetic_gifts (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id),
  recipient_id TEXT NOT NULL REFERENCES users(id),
  cosmetic_id TEXT NOT NULL,
  gc_cost INTEGER NOT NULL DEFAULT 0 CHECK (gc_cost >= 0),
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','accepted')),
  created_at TEXT NOT NULL,
  accepted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cosmetic_gifts_recipient ON cosmetic_gifts(recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_messages (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL DEFAULT 'temple_lounge',
  user_id TEXT NOT NULL REFERENCES users(id),
  author_alias TEXT NOT NULL,
  author_avatar TEXT NOT NULL DEFAULT '👑',
  message_type TEXT NOT NULL DEFAULT 'cheer' CHECK (message_type IN ('emote','cheer','text')),
  body TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved','flagged','removed')),
  reports_count INTEGER NOT NULL DEFAULT 0 CHECK (reports_count >= 0),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comm_messages_channel ON community_messages(channel, created_at DESC);

CREATE TABLE IF NOT EXISTS player_lifecycle (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','exploring','established','long_term','returning')),
  first_active_date TEXT NOT NULL,
  last_active_date TEXT NOT NULL,
  active_days_count INTEGER NOT NULL DEFAULT 1 CHECK (active_days_count >= 1),
  distinct_dates_json TEXT NOT NULL DEFAULT '[]',
  welcome_back_eligible INTEGER NOT NULL DEFAULT 0 CHECK (welcome_back_eligible IN (0,1)),
  last_welcome_back_date TEXT,
  notification_prefs_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS player_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_tab TEXT,
  read_at TEXT,
  dismissed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_player_notifs_user ON player_notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS analytics_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  user_id TEXT,
  event_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'gameplay',
  props_json TEXT NOT NULL DEFAULT '{}',
  session_id TEXT,
  platform TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_event_name ON analytics_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_user_created ON analytics_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS player_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  category TEXT NOT NULL DEFAULT 'overall',
  comment TEXT NOT NULL DEFAULT '',
  lifecycle_stage TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON player_feedback(created_at DESC);

CREATE TABLE IF NOT EXISTS admin_config (
  key TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'game',
  value_json TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
`;
