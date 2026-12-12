# EgyptSlots — Embedded Crypto Wallet, On-Ramp, 2-Tap Checkout & Off-Ramp Architecture

**Status Date:** 2026-12-08  
**Scope:** Complete Production Architecture, Provider Research, CRO Benchmarks, Regulatory Compliance Matrix, Security Review, Deployment Guide & Pre-Launch Blockers.

---

## 1. Phase 1 — Audit of Existing Casino

| Layer | Implementation | Key Files |
|---|---|---|
| **Frontend** | React 18.3, Vite 6.4, Pixi.js 8, GSAP, Lucide React | `src/components/CashierModal.jsx`, `BuyCryptoDrawer.jsx`, `MyWalletPanel.jsx`, `AdminFinanceConsole.jsx`, `src/services/cashierApi.js` |
| **Cross-Platform** | Capacitor 8 (Android + iOS via `npm run build` → `cap sync`), Electron 45 (Desktop), Cloudflare Workers SPA | `capacitor.config.json`, `electron/main.cjs`, `wrangler.json` |
| **Backend Dual-Runtime** | Pure ES modules running identically on **Node.js (`node:sqlite` WAL)** and **Cloudflare Workers + Durable Object SQLite (`FinanceLedgerDO`)** | `server/server.js`, `server/worker.js`, `server/finance/core.js`, `server/finance/router.js` |
| **Financial Ledger** | Append-only, HMAC-SHA256 hash-chained double-entry SQLite ledger (`wallets`, `ledger`, `journal`, `audit_log`) + append-only `crypto_ledger` & `crypto_wallet_balances` | `server/finance/schema.js`, `server/finance/ledger.js`, `server/finance/embeddedWallet.js` |
| **Preserved Payments** | NOWPayments crypto deposits & Mass Payouts, self-hosted receive-only EVM USDC/USDT gateway (**Square & Stripe are permanently disabled** due to seller-agreement prohibitions on sweepstakes casinos) | `server/finance/payments.js`, `nowpayments.js`, `providers.js`, `crypto.js`, `redemptions.js` |

---

## 2. Phase 2 — Provider Research, Fees & Selection Rationale

### 2.1 Embedded Wallets (Decision #1)
| Provider | Architecture & Security | Pricing | Verdict |
|---|---|---|---|
| **Turnkey** | Non-custodial per-user Sub-Organizations inside **AWS Nitro Enclaves** with hardware attestation & enclave-enforced cryptographic spending policies | Per-signature: Free (100 wallets, 25 sigs/mo); PAYG $0.10/sig; Pro $99/mo + $0.05/sig; Enterprise ~$0.0015/sig | **Selected Primary** (`DC_WALLET_PROVIDER=turnkey`): preserves existing scrypt/Google/GeoIP auth, lowest cost for large dormant player base, pure REST + P-256 `X-Stamp` works on Node & Cloudflare Workers |
| **Privy** | Shamir's Secret Sharing (SSS) + TEEs (Stripe-backed); REST Server Wallets v1 | Per-MAU: ~$299+/mo scaling with MAU & signature overages | **Supported Secondary Adapter** (`DC_WALLET_PROVIDER=privy`): implemented via official `/v1/wallets` & `/v1/wallets/{id}/rpc` |
| **Coinbase CDP Wallets** | CS2 enclave isolation, Base/Solana native | 5,000 ops/mo free, $0.005/op | Viable alternative if standardizing entirely on Coinbase CDP |
| **Sandbox** | Deterministic dev-only non-secret addresses | Free (Dev only) | **Hard-blocked in `NODE_ENV=production`** |

### 2.2 Fiat-to-Crypto On-Ramp (Decision #2)
| Provider | US Rails | Fees (USDC Base) | Integration | Sweepstakes AUP |
|---|---|---|---|---|
| **Coinbase Onramp (CDP)** | Apple Pay (guest checkout), Debit Card, ACH Bank, Coinbase Balance | **0% Coinbase fee on USDC on Base**; ~1.5–3.5% other assets/cards | Backend `POST /onramp/v1/token` (5-min TTL) → `buy/select-asset` + signed webhooks | **Requires written enterprise AUP approval** |
| **MoonPay** | Apple Pay, Google Pay, Debit/Credit Card, ACH | ~3.5–4.5% card/Apple Pay + network; ~1% ACH | HMAC-SHA256 signed embedded iframe URL + `Moonpay-Signature-V2` webhook + API re-fetch | **Requires written enterprise AUP approval** |
| **Transak / Ramp** | Apple Pay, Google Pay, Card, ACH | ~1% ACH, ~2.9–4.5% card | Embedded widget | **Requires B2B compliance clearance** |

**Default Coin:** **`USDC` on Base** (`$1.00 = 1.00 USDC`, $0.00 network fee, ~2s finality) is preselected so non-crypto users never deal with price volatility or gas jargon, while **SOL**, **BTC**, **ETH (Base)**, and **USDT (Polygon)** remain selectable in 1 tap.

### 2.3 Automated Redemptions & Off-Ramp (Decision #3)
- **1-Click Redeem to My Casino Wallet (`embedded_wallet` adapter):** KYC-verified players redeem eligible played-through SC directly into their embedded wallet (zero manual address copying), then click **Cash Out to Bank / Debit Card** via **Coinbase Offramp v3 (`v3/sell/input`)** or **MoonPay Sell**.
- **Preserved Rails:** NOWPayments Mass Payouts (including Cash App BTC) and Direct On-Chain USDC/USDT remain fully operational.

---

## 3. Evidence-Based CRO Research Summary
- **Baymard Institute:** Average cart abandonment is **70.22%** (~**80%** on mobile); **17–18%** abandon specifically due to checkout complexity; checkout UX simplification yields up to **+35.26%** conversion lift.
- **Accelerated Wallets:** Prominent top-of-form Apple Pay / Google Pay buttons drive **10–25% mobile conversion lift**; missing preferred payment methods cause **9–13%** abandonment.
- **Auto-Top-Up Shortfall Flow:** Replacing "insufficient balance" dead-ends with an automatic in-modal **Buy More [Coin]** drawer pre-filled with the exact shortfall eliminates crypto checkout abandonment and returns seamlessly to 1-Click Confirm Purchase upon settlement.

---

## 4. Legal & Regulatory Compliance Matrix

| Requirement | Jurisdiction | Business Obligation | Technical Implementation | Provider Responsibility |
|---|---|---|---|---|
| **GC vs SC Separation** | US Federal / 50 States | GC has $0 cash value and is never redeemable; crypto deposits never mint SC; SC requires 1x playthrough | Separate `wallets` vs `crypto_wallet_balances`; separate ledger types (`ONRAMP_CREDIT` never touches `wallets.gc`/`wallets.sc`); `gc_only` vs `sweepstakes` mode | Operator |
| **State Restrictions** | WA, ID, MI, NV, MT, CT, NY, NJ, DE, LA, CA, MD, WV, MN, IN, ME, TN, OK | Block SC play, SC-bundled purchases & redemptions in restricted jurisdictions | Edge GeoIP + GPS `/api/geo/verify` + declared state (`DC_BLOCKED_STATES`) | Independent on-ramp geofencing |
| **FinCEN MSB / State MTLs** | US BSA / State DFIs | Avoid unlicensed custody/money transmission | Non-custodial Turnkey/Privy enclave keys (zero private keys in app); licensed Coinbase/MoonPay partners handle fiat↔crypto | Coinbase / MoonPay hold FinCEN MSB + state MTLs |
| **AML / KYC / OFAC** | US Treasury / FinCEN | Verify 18+ identity, screen sanctions, enforce velocity & fraud limits | KYC gate, step-up auth for off-ramps & recovery, daily limits, dual-control approval (≥$500 SC), wallet freeze/unfreeze, immutable `audit_log` | IDV + OFAC + KYT screening |
| **Provider AUP Approval** | Commercial Contracts | Written underwriting sign-off before production launch | All providers opt-in & fail-closed; sandbox hard-blocked in production | Provider underwriting |
| **IRS Tax Reporting** | US Federal (IRS) | W-9 & 1099-MISC for cumulative prize redemptions ≥ $600/yr | Immutable redemption ledger + CSV export; W-9 gate flagged in pre-launch checklist | 1099-DA for crypto dispositions where applicable |

---

## 5. Production Deployment & Rollback Runbook

### Environment Variables & Secrets Checklist (Server-Side / Cloudflare Worker Secrets ONLY — NEVER `VITE_`-prefixed)
1. **Core Required:** `NODE_ENV=production`, `DC_LEDGER_SECRET` (`openssl rand -hex 32`), `DC_CORS_ORIGINS`.
2. **Embedded Wallet (choose `turnkey` or `privy`):**
   - `DC_WALLET_PROVIDER=turnkey`, `DC_DEFAULT_CRYPTO_ASSET=usdc_base`, `DC_EMBEDDED_CRYPTO_ASSETS=usdc_base,sol,btc,eth_base,usdt_polygon`
   - Turnkey: `TURNKEY_ORGANIZATION_ID`, `TURNKEY_API_PUBLIC_KEY`, `TURNKEY_API_PRIVATE_KEY`
   - Privy (if chosen): `PRIVY_APP_ID`, `PRIVY_APP_SECRET`, `PRIVY_AUTHORIZATION_KEY`
3. **On-Ramp & Off-Ramp (opt-in only after written approval):**
   - `DC_ONRAMP_PROVIDERS=coinbase,moonpay`, `DC_OFFRAMP_PROVIDERS=coinbase,moonpay`
   - Coinbase CDP: `COINBASE_CDP_APP_ID`, `COINBASE_CDP_API_KEY_NAME`, `COINBASE_CDP_API_PRIVATE_KEY`, `COINBASE_ONRAMP_WEBHOOK_SECRET`, `COINBASE_ONRAMP_REDIRECT_URL`
   - MoonPay: `MOONPAY_ENVIRONMENT=production`, `MOONPAY_PUBLISHABLE_KEY`, `MOONPAY_SECRET_KEY`, `MOONPAY_WEBHOOK_SECRET`, `MOONPAY_REDIRECT_URL`
   - Configure provider webhooks:
     - `POST https://YOUR_DOMAIN/api/onramp/webhook/coinbase` & `/api/offramp/webhook/coinbase`
     - `POST https://YOUR_DOMAIN/api/onramp/webhook/moonpay` & `/api/offramp/webhook/moonpay`
4. **Redemptions:** `DC_REDEMPTION_METHODS=embedded_wallet,nowpayments,crypto`

### Monitoring, Alerts & Rollback
- **Reconciliation Health Check:** Poll `GET /api/admin/reconciliation` continuously; alert immediately if `ok !== true`, `ledgerChain.valid !== true`, `cryptoLedgerChain.valid !== true`, or `cryptoWallets.ok !== true`.
- **Instant Feature-Flag Rollback (Zero-Downtime):** Clear `DC_ONRAMP_PROVIDERS=""`, `DC_OFFRAMP_PROVIDERS=""`, or `DC_WALLET_PROVIDER=""` in Cloudflare Worker vars/env and redeploy — all new crypto endpoints fail closed cleanly while preserving existing NOWPayments, accounts, games, and balances.
- **Database Safety:** All new tables are strictly additive (`CREATE TABLE IF NOT EXISTS`); existing tables and ledger hash chains are untouched.

### Remaining Pre-Launch Blockers (Non-Code / Commercial)
1. **Written Merchant AUP Approval:** Obtain written commercial approval for dual-currency sweepstakes from Turnkey/Privy and Coinbase CDP / MoonPay before flipping production credentials live.
2. **Production Secrets & Sandbox Dry-Run:** Supply live credentials via `wrangler secret put` (never in `wrangler.json` or git) and run a $5 end-to-end test transaction on Base Mainnet.
3. **Counsel Review:** Confirm `DC_BLOCKED_STATES` (including recent 2025–2026 state enactments: CA, NY, NJ, CT, MT, NV, WA, ID, MI, LA, DE, MD, WV, IN, ME, TN, OK, MN), Official Rules / AMOE parity (see `docs/PENDING_DECISIONS.md`), W-9/1099-MISC threshold workflow, and certified combined slot RTP before enabling real-prize SC redemptions.
