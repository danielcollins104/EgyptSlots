# Payments, Redemptions & Security — Implementation Report

Status date: 2026-11-16. Companion to the Phase 1 audit (kept in the project conversation artifacts).

## 1. What changed (architecture)

```
browser (React/Pixi)  ──HTTPS/JSON, Bearer session──▶  server/apiRouter.js  (validation, authz, rate limits, CORS)
                                                          │
                                  server/finance/  ───────┤  Accounts · PaymentService · CryptoGateway
                                                          │  RedemptionService · SpinService · AdminService
                                                          ▼
                                       SQLite (node:sqlite, WAL, BEGIN IMMEDIATE)  — append-only ledger + audit log
```

* `server/finance/db.js` + `server/finance/doDb.js` + `server/finance/schema.js` – shared SQLite schema + atomic `tx()` for both local Node (`node:sqlite` WAL, `BEGIN IMMEDIATE`) and Cloudflare Durable Objects SQLite (`ctx.storage.sql` + `ctx.storage.transactionSync()`); all money code is synchronous inside a transaction (network I/O happens before/after).
* `server/finance/ledger.js` – integer minor units (GC int, SC cents), per-bucket (AVAILABLE/HOLD) before/after balances, unique idempotency key per entry, HMAC hash chain, `reconcile()` (Σledger = wallet), immutable via DB triggers. `AuditLog` is a second hash chain for staff/security events.
* `accounts.js` – scrypt passwords, hashed server-side sessions, RBAC (PLAYER/SUPPORT/FINANCE/ADMIN), password step-up for sensitive actions, age/state/KYC/self-exclusion gates, free daily AMOE claim.
* `payments.js` + `providers.js` + `nowpayments.js` – server-priced intents, idempotent creation, provider interface, signature-verified + deduplicated + independently re-verified webhooks, refund/dispute clawback.
* `crypto.js` – self-hosted receive-only USDC/USDT gateway (no keys in the app) + on-chain payout verification.
* `redemptions.js` – the redemption state machine (pending → under_review → approved → processing → completed / rejected / failed / cancelled).
* `spin.js` – server-authoritative base-game spin, per-player commit/reveal seeds.
* `admin.js` – staff operations; every mutation audited.
* `server/finance/router.js` + `server/apiRouter.js` – validation, authz, rate limits, CORS; `server/server.js` hardened (body cap, CSP with exact inline-script hashes, HSTS in prod, path-traversal guard); `server/worker.js` serves both static assets (`env.ASSETS`) and `/api/*` via a strongly consistent, single-writer SQLite-backed Cloudflare Durable Object (`FinanceLedgerDO`, configured in `wrangler.json` with `new_sqlite_classes` and `assets.run_worker_first: ["/api/*"]`).
* Client: `src/components/CashierModal.jsx` (store, payment status, redemption center, history, free daily entry, self-exclusion) and `AdminFinanceConsole.jsx` replace the old `PaymentModal`/`AdminPayoutCenter` in `App.jsx`; both talk only to the API through `src/services/cashierApi.js`.

## 2. Vulnerabilities

### Found (see Phase 1 audit for detail)
Client-authoritative game & balances · demo forced-win buttons live in SC mode · unauthenticated redemption/order/seed-rotate endpoints · session minting for any `userId` + free coins per id · hard-coded ledger/spin secrets · server spin never paid wins (`totalPayout` typo) and trusted client bet · personal-`$Cashtag` P2P + user-pasted tx hashes · single shared admin secret, uncapped balance minting · in-memory state on Workers · open CORS, no rate limits · weak ledger (no idempotency, not DB-enforced).

### Fixed (implemented **and** covered by tests in `scripts/test-finance.js`)
| Issue | Fix |
|---|---|
| Unauthenticated money endpoints, guest/userId session minting | Removed; every route authenticated, role-gated; unknown legacy paths 404 (tested) |
| Hard-coded secrets | `DC_LEDGER_SECRET` required in production (boot fails otherwise); dev-only defaults labelled non-secret |
| Client-side wallet | Server wallet + ledger; no route can set a balance; client fields (`win`, `grid`, `balance`, `forcedMode`…) ignored (tested) |
| Double credit / replay | Unique idempotency keys at ledger, intent, webhook-event, spin and redemption level; `UNIQUE(chain_id,tx_hash,log_index)` for chain transfers |
| Race conditions / overdraft | `BEGIN IMMEDIATE` + optimistic wallet version + `CHECK (>= 0)`; **worker-thread race test**: 4 connections × 8 debits on 10 SC → exactly 10 succeed |
| Webhook forgery | HMAC verification (timing-safe, timestamp tolerance), raw-body signing, dedupe, independent provider re-fetch, amount match |
| Fake crypto proof | No endpoint accepts a tx hash; server scans chain logs at confirmation depth, re-checks receipt, chain id, contract, recipient, exact unique amount, expiry |
| Underpay/overpay/late/unknown | Parked as `unmatched` for admin review; underpay can never be credited |
| Payout fraud | KYC gate, play-through, min/max, daily + count velocity, one active request, cooled-down EIP-55-validated destinations (password step-up to add), risk flags → review, dual control above threshold, no self-approval, payout tx verified on-chain (treasury→destination, exact token & amount, confirmations), tx-hash reuse blocked, failure recovery releases reserve |
| Admin abuse | DB-backed staff accounts (CLI-created only), 2h sessions, step-up, ADMIN-only capped adjustments as new ledger rows, immutable hash-chained audit log, no self-targeted actions |
| Demo forced wins | Disabled in SC mode and in production builds unless `VITE_ENABLE_DEMO_FORCED_OUTCOMES=true` (GC only) |
| Brute force | Per-(email,IP) and per-IP persisted lockouts; generic errors; uniform timing |
| CORS/CSRF/XSS/SQLi | Origin allow-list, Bearer tokens (no cookie ⇒ no CSRF surface), JSON-only + content-type enforcement, parameterised SQL everywhere, strict CSP, `nosniff`, no HTML output |
| Worker data loss | Replaced ephemeral in-memory Worker state with persistent SQLite-backed Durable Object (`FinanceLedgerDO`, `new_sqlite_classes`) using `ctx.storage.transactionSync()` |
| Broken test gates | Repaired `test-all-aspects.js` (syntax error from Stripe removal), `test-security-audit.js`, rewrote `test-api-router.js` |

### Remaining / NOT fixed
1. **The shipped game loop (`App.jsx`) is still client-authoritative.** Spins, free spins, cascades, bonus vault/wheel and play balances still run in the browser against `localStorage`. Cashier payment status is server-confirmed; verified GC is mirrored into the local entertainment game, but later local play is not debited from the server wallet. SC remains server-ledger-only and is not playable/redeemable from the client. Porting the game and bonus features into `SpinService` and driving the UI from server results is still required before SC play; until then keep `DC_SC_PLAY_ENABLED=false` and do not advertise redemption.
2. **RTP discrepancy.** The repo's own simulator (`node src/engine/math/simulate.js`) reports **≈19.6 % base-game RTP**, while the UI and docs advertise "90.0 % certified RTP". Either the missing return comes from features not in the base evaluator, or the claim is wrong. I did not alter odds. This must be reconciled and certified (e.g. by an independent lab) before SC play is enabled; advertising an uncertified RTP is a consumer-protection risk. Server spins currently reproduce the base evaluator exactly (expanding-wild override and features are not ported).
3. Single-node SQLite (no HA; use Postgres + managed backups for scale; the `Db` wrapper is the only seam to change). In-memory rate limiter (use an edge/WAF limiter for multi-instance).
4. No TOTP/WebAuthn MFA for staff (password step-up only). No email verification / password reset flow. KYC is a manual staff flag; integrate an IDV vendor (Persona, Veriff, …) for production.
5. No sanctions/OFAC or blockchain-analytics screening of payout addresses; no 1099/W-9 workflow.
6. Seed-reveal fairness is per player and verifiable, but there is no third-party RNG certification (GLI-19-style) — the previous "complies with GLI-19" comment was not a certification.
7. Legacy files (`server/SecurityServer.js`, `server/engine/*`, `server/auth/*`, `server/ledger/*`, old `PaymentModal`, `AdminPayoutCenter`, `src/payments/*`, `cryptoVerifierService`, personal `$Cashtag`/wallet constants in `sweepstakesConfig.js`) are **unused by production routes** but still in the repo/tests. Delete after sign-off. The Cash App `$Cashtag` P2P rail is gone from the UI and has no server path.
8. `npm audit` reports 3 moderate advisories in dev dependencies (not reviewed).
9. No automated browser/UI tests for the new modals (build-verified only).

## 3. Payment & payout integrations — status

| Capability | Status |
|---|---|
| Ledger, wallets, idempotent purchases, webhook engine, refunds/chargebacks | **Fully implemented and tested** (double-entry append-only SQLite ledger, signed webhooks) |
| Self-hosted USDC/USDT receive gateway (Base, Polygon, Ethereum) | **Implemented and tested against a mock chain** — not tested on a live RPC; needs `DC_RPC_*`, treasury address, and a real-network dry run with tiny amounts |
| Crypto payout (admin-approved, externally signed, on-chain verified) | **Implemented and tested** (mock chain); the signing/sending step is deliberately outside the app (HSM/multisig/Fireblocks-type signer) |
| Stripe Payment Element (Cards, Apple Pay, Google Pay, Cash App Pay, Link; GC-only) | **Implemented end-to-end (`server/finance/stripe.js`, `src/services/stripeSdk.js`, `src/components/StripeCheckout.jsx`, `CashierModal.jsx`, `DC_STORE_MODE=gc_only`)** — server-authoritative PaymentIntents with `automatic_payment_methods`, manual HMAC-SHA256 `Stripe-Signature` verification + independent `GET /v1/payment_intents/{id}` re-fetch, Refunds API + dispute clawbacks, tested with mocked HTTP; requires `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, and `STRIPE_WEBHOOK_SECRET` Worker secrets. |
| Square (Cards, Apple Pay, Google Pay, Cash App Pay + Catalog Sync + Orders/Customers + Refunds) | **Implemented end-to-end (`SquareCheckout.jsx`, `squareCatalog.js`, `providers.js`, env-aware CSP, `verification_token` 3DS support) and tested with mocked HTTP; awaiting production credentials AND written merchant approval.** Square's seller policies restrict gambling-type businesses; do not enable without approval. Product descriptions are honest and transparent. |
| NOWPayments crypto deposits (BTC, ETH, SOL, USDC Base, USDT ERC-20/TRC-20/Polygon/BSC) | **Implemented end-to-end (`server/finance/nowpayments.js`, `CashierModal.jsx`, sorted-JSON HMAC-SHA512 IPN verification + independent `GET /v1/payment/{id}` re-fetch + underpayment review gate) and tested with mocked HTTP; awaiting production `NOWPAYMENTS_*` credentials & live dry run.** |
| NOWPayments automated crypto payouts (BTC, ETH, SOL, USDC/USDT) | **Implemented end-to-end (`POST /v1/auth` JWT caching, `POST /v1/payout` with USD `fiat_amount`, `POST /v1/payout/{batch}/verify` 2FA from `AdminFinanceConsole.jsx`, signed payout IPN + independent `GET /v1/payout/{id}` re-fetch, atomic HOLD settle/release) and tested with mocked HTTP; awaiting production `NOWPAYMENTS_*` payout credentials + live dry run.** |
| Cash App payouts | **Not implemented** — no official business payout API for this category; personal-$Cashtag transfers are prohibited by design |
| Gift-card / debit / ACH payouts (old config entries) | **Not implemented**; `crypto` and `nowpayments` are supported in `DC_REDEMPTION_METHODS` |
| Skrill / Apple-Google Pay stubs (`src/payments`) | Unchanged legacy stubs, not wired |

## 4. Database

Schema is created idempotently by `Db` (`server/finance/db.js`); tables: `users, sessions, auth_throttle, wallets, ledger*, journal*, audit_log*, payment_intents, payment_events*, crypto_intents, crypto_transfers, chain_cursors, payout_destinations, redemptions, redemption_events*, seeds, spins*, promo_claims, square_catalog_items, nowpayments_payouts, payout_events*` (`*` = append-only via triggers). Permissions: the DB file is created `0600`; run the server as a dedicated OS user; no DB credentials exist in client bundles. There is no Supabase/RLS in this project — the equivalent controls are: all DB access only through server code, parameterised queries, role checks in the API, triggers for immutability, `CHECK` constraints for non-negative balances. Migrations are additive `CREATE ... IF NOT EXISTS`; introduce a versioned migration runner before the first schema change.

## 5. Environment variables
See `.env.example` (all server-side; never `VITE_`-prefixed). Required in production: `DC_LEDGER_SECRET`, `DC_CORS_ORIGINS` (if API on another origin), `DC_DB_PATH`. Optional: `DC_STORE_MODE` (`gc_only` or `sweepstakes`), Stripe (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_API_VERSION`, `STRIPE_STATEMENT_DESCRIPTOR_SUFFIX`), Square (`SQUARE_ENVIRONMENT`, `SQUARE_ACCESS_TOKEN`, `SQUARE_APPLICATION_ID`, `SQUARE_LOCATION_ID`, `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_WEBHOOK_URL`, `SQUARE_API_VERSION`), NOWPayments (`NOWPAYMENTS_ENVIRONMENT`, `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`, `NOWPAYMENTS_IPN_URL`, `NOWPAYMENTS_PAY_CURRENCIES`, `NOWPAYMENTS_PAYOUTS_ENABLED`, `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`, `NOWPAYMENTS_PAYOUT_IPN_URL`, `NOWPAYMENTS_PAYOUT_CURRENCIES`), self-hosted crypto (`DC_CRYPTO_NETWORKS`, `DC_CRYPTO_TREASURY_ADDRESS`, `DC_RPC_*`), policy knobs (`DC_REDEEM_*`, `DC_BLOCKED_STATES`, …), `DC_SC_PLAY_ENABLED`. Client-only: `VITE_API_BASE` (split hosting), `VITE_ENABLE_DEMO_FORCED_OUTCOMES`.

## 6. Deployment
### Option A — Single-platform Cloudflare Workers + Durable Object SQLite (default for `oopsiwon.com`)
1. `npm ci && npm run build` (also syncs Android/iOS via `cap sync`; Electron consumes `dist/`).
2. Set `DC_LEDGER_SECRET` (32+ byte random hex) as an encrypted Cloudflare Worker secret on `egyptslots2` (never commit it or put it in `wrangler.json`).
3. Deploy via `wrangler deploy` (`wrangler.json` configures `FinanceLedgerDO` with `new_sqlite_classes: ["FinanceLedgerDO"]`, `assets.run_worker_first: ["/api/*"]`, `DC_STORE_MODE: "gc_only"`, `DC_SC_PLAY_ENABLED: "false"`, `DC_PAYMENT_PROVIDERS: "nowpayments"`, and `compatibility_date: "2026-08-04"`). In GC-only mode purchases do not award SC; do not switch to sweepstakes mode until the documented legal, provider, RTP and server-authoritative game gates are cleared.
4. Optional first-time Admin bootstrap: temporarily set `DC_BOOTSTRAP_ADMIN_EMAIL` + `DC_BOOTSTRAP_ADMIN_PASSWORD` (14+ chars) secrets, hit `/api/health` once to initialize, then remove the bootstrap password secret.
5. NOWPayments is the selected non-Square provider. Only after written merchant approval and the other go-live gates, configure `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`, and `NOWPAYMENTS_IPN_URL` as encrypted Worker secrets. Keep payouts disabled unless separately approved and configured; never place credentials in `wrangler.json`, `.env.example`, or client code.

### Option B — Self-hosted Node.js + SQLite
1. `npm ci && npm run build` (also syncs Android/iOS via `cap sync`; Electron consumes `dist/`).
2. Provision a persistent volume; `export NODE_ENV=production DC_LEDGER_SECRET=$(openssl rand -hex 32) DC_DB_PATH=/var/lib/casino/casino.db DC_CORS_ORIGINS=...`.
3. Create staff: `DC_STAFF_PASSWORD='…14+ chars…' npm run admin:create -- you@co.com ADMIN "Name"` (never over HTTP).
4. `npm run server` behind TLS (set `DC_TRUST_PROXY=true` only behind a trusted proxy). Back up the DB + secret separately; `GET /api/admin/reconciliation` must stay `ok:true`.

### Go-live checklist (both options)
Payments go live only after: provider approval in writing, sandbox end-to-end run, counsel sign-off (below), and a small real-money dry run you explicitly authorise. No real payments or payouts were made during development.

## 7. Legal / provider approvals outstanding (flagged, not resolved)
* **Minnesota:** AG cease-and-desist letters to dual-currency sweepstakes operators (2025-11-05); AGE position since June 2025; SF 4474 (explicit ban, reaching processors) passed the Senate and died in the House 2026-05-18. MN is blocked by default. Obtain a written legal opinion before serving MN or any other contested state; the default blocked-state list is provisional.
* **Sweepstakes mechanics:** published Official Rules, genuine AMOE (daily claim implemented; mail-in must be operated), "no purchase necessary" disclosures, and package economics review — packages now grant promotional SC exactly equal to package USD price (e.g. $4.99 → 4.99 SC), which regulators may still treat as purchasing SC.
* **Provider policies:** Square/Cash App, card processors and any crypto custodian/processor (including NOWPayments) must expressly approve this business model; no descriptor changes, personal accounts or re-routing to avoid restrictions.
* **AML/MSB:** receiving and paying out crypto prizes may require FinCEN MSB registration/state licences; KYC/OFAC programme; 1099-MISC/W-9 reporting for prizes ≥ $600; privacy policy/CCPA & data-retention for KYC data; age verification beyond self-declared DOB.

## 8. Tests
`npm run test:finance` (72), `npm run test:all` (262), `npm run test:bonuses` (185), `npm run test:missions` (13), `npm run security:audit` (6 pillars), `npm run test:api` — all passing at time of writing. `test-finance.js` covers: successful/failed purchases, duplicate webhooks, invalid/stale signatures, unauthorised wallet modification & staff routes, duplicate redemptions, insufficient balance, DB-level race (worker threads), simultaneous wagers, spin manipulation (tampered bets/outcomes, replay), invalid payout destinations, dual control, ledger/audit immutability & tamper detection, reconciliation, self-hosted crypto confirmation/replay/under/over/late/reverted/wrong-chain, Square catalog sync / orders / customers / 3DS `verification_token` / refunds / CSP, NOWPayments deposits (sorted-JSON HMAC-SHA512 IPN, independent re-verification, underpayment review), NOWPayments payouts (multi-chain validation, JWT auth, dispatch, 2FA verify, signed IPN settle & failure release), admin payment dashboard & secret hygiene, Cloudflare Durable Object SQLite (`DurableObjectDb` + `FinanceApiRouter` via `storage.sql` + `transactionSync`), SQLi-style inputs, CORS, rate limits, error-leak checks.
