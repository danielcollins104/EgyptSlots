# Jackpot Pacing, Probability & Payout Mathematics Report

**Game:** DC Enterprises Casino — *Pharaoh's Chakra Dynasty* (`EgyptSlots`)  
*(Note: Workspace audited is `/home/diego/EgyptSlots`; all probabilities, reel weights, bonus tables, and ledger mechanics below are derived strictly from this live production codebase — zero estimates or assumed parameters.)*

**Config Version:** `2.1.0-hybrid-proportional` (`src/config/jackpotConfig.js`)  
**Authoritative Engine:** `server/finance/jackpotService.js` + `server/finance/spin.js`  
**Verification Suite:** `npm run test:jackpots`, `npm run simulate:jackpots`

---

## Executive Summary

A full mathematical, architectural, and compliance audit of the pre-existing jackpot implementation uncovered **six critical internal inconsistencies**:
1. **Fabricated Client-Side Progressive Ticks (`JackpotMarqueeBar.jsx`)**: Displayed "Progressive Jackpots" ticking upward in browser memory via `setInterval` (`+0.02 / +0.045 / +0.10 / +0.28` every 650 ms) with **zero server pool, zero database state, zero wager contribution, and zero payout linkage**.
2. **Fabricated `$1,254,892.45` Promo Ticker (`VipPromoAdModal.jsx`)**: Displayed a fictional seven-figure progressive pool ticking every 150 ms that did not exist on the server and could never be won.
3. **Five-Way Multiplier Mismatch**: The marquee advertised `20× / 50× / 150× / 500×`, while `bonusEngine.js` silently applied scaling haircuts (`0.11×`–`0.42×`) inside Relic Vault (`3.3×–36×`), Crown Chakra Wheel (`3×–105×`), and Hold & Win (`2.2×–25.5×`), never paying the advertised marquee multipliers.
4. **Effectively Unwinnable Hold & Win Grand**: `slotConfig.js` declared `landChance: 0.24`, but `bonusEngine.js` overrode it to `0.068` with a 5-cell stone-locked top row and Cursed Sand hazards, pushing 15/15 full-board Grand probability below $10^{-8}$ per session.
5. **Deceptive Non-Jackpot Labeling (`BigWinPopup.jsx`)**: Regular Mega Wins ($\ge 30\times$ bet) were labeled `"⚡ CELESTIAL MEGA WIN JACKPOT ⚡"` even when no jackpot tier was awarded.
6. **Paytable / Engine Rule Drift (`PaytableModal.jsx`)**: Listed outdated 2-symbol bonus triggers while `server/finance/spin.js` enforced 3-symbol winning triggers, and omitted all jackpot rules and odds disclosures.

To resolve every defect while preserving 100% of the existing `ReelStripModel.js` / `SlotMathEngine.js` RNG and base-game payouts, we designed, simulated (100,000 and 2,000,000 spins across three candidate configurations), and implemented **Config A — Hybrid 4-Tier Bet-Proportional Jackpot Architecture** (`4.0000%` exact Jackpot RTP; `~84.0%` combined all-in RTP).

---

## Phase 1: Existing Jackpot Audit

### 1.1 Pre-Existing Jackpot Inventory & Trigger Derivation

All base-game outcomes are driven by 5 physical 108-stop virtual reel strips (`src/engine/math/ReelStripModel.js`, 3 visible rows per reel, evaluated across 15 paylines in `SlotMathEngine.js` + expanding wilds/cascades in `server/finance/spin.js`).

Exact analytical window probabilities derived from the 108-stop reel strips:
- `bonus_crest` (3 stops on each of Reels 1–5): $P(\ge 3) = 0.50878\%$ (`1 in 196.5` spins)
- `wild` (2, 1, 0, 1, 3 stops on Reels 1–5): $P(\ge 3) = 0.35636\%$ (`1 in 280.6` spins)
- `bastet_lotus` (3, 3, 2, 3, 3 stops): $P(\ge 3) = 0.41152\%$ (`1 in 243.0` spins)
- `anubis_scepter` (3, 3, 3, 3, 2 stops): $P(\ge 3) = 0.41152\%$ (`1 in 243.0` spins)

Empirical trigger rates across 200,000 base spins via `deriveOutcome` (15 lines, 25 GC/line):
- **Base Game RTP**: `51.77%` | **Cascade RTP**: `7.25%` | **Base Hit Frequency**: `22.96%` (`1 in 4.35` spins)
- **Bonus Trigger Rates**: Free Spins `0.512%` (`1/195`), Hold & Win `0.359%` (`1/279`), Wheel `0.281%` (`1/356`), Guardian Climax `0.253%` (`1/395`), Doors/Collector `0.234%` (`1/427`), Ascension `0.231%` (`1/434`), Blacklight `0.226%` (`1/443`), Vault `0.132%` (`1/758`), Celestial Overload `0.121%` (`1/830`).

| Pre-Existing Location | Declared Type | Advertised Award | Actual Server Payout (`bonusEngine.js`) | Funding Mechanism | Internal Consistency Verdict |
|---|---|---|---|---|---|
| `JackpotMarqueeBar.jsx` | "Progressive" | `20× / 50× / 150× / 500×` + local ticks | **Never paid** (UI-only state) | **None** | **INCONSISTENT (Critical)** |
| `VipPromoAdModal.jsx` | "Live Pool" | `$1,254,892+` ticking every 150 ms | **Never paid** (hardcoded fake state) | **None** | **INCONSISTENT (Critical)** |
| Relic Vault (Classic) | Fixed sub-prize | `15× / 35× / 100×` | `3.3×–5.4×` / `7.7×–12.6×` / `22×–36×` ($\times$ mult) | Unsegregated bonus RTP | **INCONSISTENT** |
| Relic Vault (Tactical) | Fixed sub-prize | `6× / 12× / 150×` | `2.5×` / `4.5×` / `48×` ($\times$ mult) | Unsegregated bonus RTP | **INCONSISTENT** |
| Crown Chakra Wheel | Fixed sub-prize | `15× / 35× / 100× / 250×` | `3×–6.3×` / `7×–14.7×` / `20×–42×` / `50×–105×` | Unsegregated bonus RTP | **INCONSISTENT** |
| Hold & Win Orbs | Fixed sub-prize | `20× / 50× / 150×` + `500×` 15/15 | `2.2×–3.4×` / `5.5×–8.5×` / `16.5×–25.5×` + `500×` ($p<10^{-8}$) | Unsegregated bonus RTP | **INCONSISTENT** |
| Base Game Spins | None | None | No standalone jackpot draw | None | **MISSING** |

**Phase 1 Conclusion:** The pre-existing jackpot system was **mathematically inconsistent** and posed immediate compliance/truth-in-advertising risks.

---

## Phase 2: Approved 4-Tier Jackpot Classification

We implement **Config A (Hybrid 4-Tier Bet-Proportional Model)** defined in [`src/config/jackpotConfig.js`](../src/config/jackpotConfig.js).

- **Reference Qualifying Bet ($B_{\text{ref}}$):** `375 GC` (`15 lines × 25 GC`) or `$3.75 SC` (`375 SC cents = 15 lines × $0.25 SC`).
- **Minimum Qualifying Bet:** `25 GC` or `$0.25 SC` (1 line minimum — **every valid spin qualifies**, ensuring equal-RTP parity for free AMOE players!).
- **Trigger Mechanism:** Single independent, memoryless uniform draw $U \sim \text{Uniform}[0, 1)$ per spin derived from committed `HMAC-SHA256(serverSeed, clientSeed:nonce:9001)` evaluated against non-overlapping cumulative intervals ordered rarest-first (`Grand → Major → Minor → Mini`).

### 2.1 Master Tier Specification (at Reference Bet $B_{\text{ref}} = 375$ units = `375 GC` / `$3.75 SC`)

| Tier | Type | Seed / Multiplier | Seed (GC) | Seed (SC) | Prob / Spin ($p_{i,\text{ref}}$) | Expected Frequency ($1/p$) | Prog. Contrib. ($c_i$) | Expected Payout ($E[\text{Pay}]$) | Seed RTP | Inc. RTP | **Total Tier RTP** | Hard Cap (Max Exposure) | Recommended Launch Reserve (SC) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **MINI** (Emerald) | Fixed | `20× B` | `7,500 GC` | `$75.00` | `0.06250%` | `1 in 1,600` | `0.00%` | `$75.00` (`20.0×`) | `1.250%` | `0.000%` | **`1.250%`** | `20× maxBet` | `$750.00` |
| **MINOR** (Sapphire) | Fixed | `50× B` | `18,750 GC` | `$187.50` | `0.02000%` | `1 in 5,000` | `0.00%` | `$187.50` (`50.0×`) | `1.000%` | `0.000%` | **`1.000%`** | `50× maxBet` | `$1,875.00` |
| **MAJOR** (Amethyst) | **Progressive** | `150× B_ref` | `56,250 GC` | `$562.50` | `0.00333%` | `1 in 30,000` | `0.40%` | `$1,012.50` (`270.0×`) | `0.500%` | `0.400%` | **`0.900%`** | `$5,625.00` (`1,500×`) | `$3,993.75` |
| **GRAND** (Ruby Crown) | **Progressive** | `500× B_ref` | `187,500 GC` | `$1,875.00` | `0.00080%` | `1 in 125,000` | `0.45%` | `$3,984.38` (`1,062.5×`) | `0.400%` | `0.450%` | **`0.850%`** | `$18,750.00` (`5,000×`) | `$14,531.25` |
| **TOTAL** | **Hybrid** | — | — | — | **`0.08663%`** | **`1 in 1,154.3`** | **`0.85%`** | — | **`3.150%`** | **`0.850%`** | **`4.000%`** | **Capped** | **`$21,150.00`** |

### 2.2 All-In Game Return Budget
- Base Reels (`ReelStripModel` + `SlotMathEngine`): `~51.8%`
- Guardian Cascades: `~7.2%`
- 8 Interactive Bonus Chambers: `~19.7%`
- Hot-Roll Win Streaks: `~1.3%`
- **4-Tier Jackpot System (New):** **`4.00%`** (`2.25%` fixed + `0.90%` progressive seed + `0.85%` progressive increment)
- **Total Combined All-In Theoretical RTP:** **`~84.0%`** (**`~16.0%` Gross Margin** — sustainable after AMOE daily rewards, VIP milestones, payment rails, and reserve cushion).

---

## Phase 3: Probability Modeling & Mathematical Formulas

### 3.1 Core Mathematical Equations

1. **Per-Spin Trigger Probability at Wager $B$:**
   $$p_i(B) = \begin{cases} p_{i,\text{ref}} & \text{if tier } i \text{ is Fixed (Mini, Minor)} \\ p_{i,\text{ref}} \cdot \dfrac{B}{B_{\text{ref}}} & \text{if tier } i \text{ is Progressive (Major, Grand)} \end{cases}$$

2. **Bet-Size RTP Invariance Theorem:**
   For any progressive tier $i$ with seed $S_i$, contribution rate $c_i$, and expected cycle wager $E[W_{\text{cycle},i}] = B_{\text{ref}} / p_{i,\text{ref}}$:
   $$E[\text{Payout}_i] = S_i + c_i \cdot \frac{B_{\text{ref}}}{p_{i,\text{ref}}}$$
   $$\text{RTP}_i(B) = \frac{p_i(B) \cdot E[\text{Payout}_i]}{B} = \frac{\left(p_{i,\text{ref}} \cdot \frac{B}{B_{\text{ref}}}\right)\left(S_i + c_i \frac{B_{\text{ref}}}{p_{i,\text{ref}}}\right)}{B} = \frac{p_{i,\text{ref}} S_i}{B_{\text{ref}}} + c_i = \text{const. } \forall\, B \in [B_{\min}, B_{\max}]$$
   **Verified numerically across the entire wager ladder:** `$0.25 SC`, `$3.75 SC`, `$37.50 SC`, and `$750.00 SC` all yield **`4.0000%`** exact jackpot RTP.

3. **Hard Cap Exposure & 100% Player-Conserving Overflow Roll-Forward:**
   With cap headroom $H_i = C_i - S_i$ and expected uncapped cycle growth $\mu_{G,i} = c_i E[W_{\text{cycle},i}]$:
   $$P(\text{cap reached in a single cycle}) \approx e^{-H_i / \mu_{G,i}}, \qquad E[\min(S_i + G_i, C_i)] \approx S_i + \mu_{G,i}\left(1 - e^{-H_i / \mu_{G,i}}\right)$$
   - Major ($H = 1{,}350 B_{\text{ref}}, \mu_G = 120 B_{\text{ref}}$): $P(\text{cap}) = e^{-11.25} = 0.00130\%$ (`1 in 76,880` cycles).
   - Grand ($H = 4{,}500 B_{\text{ref}}, \mu_G = 562.5 B_{\text{ref}}$): $P(\text{cap}) = e^{-8.0} = 0.0335\%$ (`1 in 2,981` cycles).
   - **Zero House Recapture (v2.1.0):** Any contribution above $C_i$ routes **100%** into `overflow_sub_units`. On a progressive hit, the house **always** funds the full fresh seed $S_i$ from `reserve_sub_units`, and accrued `overflow_sub_units` spills immediately **on top of the fresh seed** into the next progressive pool (up to $C_i$). Therefore steady-state expected payout per cycle is strictly $S_i + \mu_{G,i}$ (`$1,012.50` Major / `$3,984.38` Grand) and total Jackpot RTP is **exact `4.0000%`**.

4. **Multi-Horizon Cumulative Occurrence Probability ($N$ Independent Spins):**
   $$P(X \ge 1 \text{ in } N \text{ spins}) = 1 - (1 - p)^N = -\text{expm1}\!\left(N \cdot \ln(1 - p)\right)$$

### 3.2 Multi-Horizon Occurrence Probability Table (at Reference Bet $B_{\text{ref}}$)

| Tier | $p$ / Spin | Expected Spins ($1/p$) | Within 100 Spins | Within 500 Spins | Within 1,000 Spins | Within 5,000 Spins | Within 10,000 Spins |
|---|---:|---:|---:|---:|---:|---:|---:|
| **MINI** | `0.06250%` | `1,600` | `6.061%` | `26.846%` | `46.484%` | `95.611%` | `99.807%` |
| **MINOR** | `0.02000%` | `5,000` | `1.980%` | `9.517%` | `18.129%` | `63.216%` | `86.469%` |
| **MAJOR** | `0.00333%` | `30,000` | `0.333%` | `1.653%` | `3.278%` | `15.352%` | `28.347%` |
| **GRAND** | `0.00080%` | `125,000` | `0.080%` | `0.399%` | `0.797%` | `3.921%` | `7.688%` |
| **ANY JACKPOT** | `0.08663%` | `1,154.3` | `8.302%` | `35.161%` | `57.959%` | `98.688%` | `99.983%` |

### 3.3 Expected Frequency vs. Guaranteed Frequency (Memoryless Property)

- Because every spin draws independently from `HMAC-SHA256`, the waiting time $T$ until a jackpot hit follows a **Geometric($p$) distribution**, which is strictly **memoryless**:
  $$P(T > n + k \mid T > n) = P(T > k)$$
- **Expected frequency ($E[T] = 1/p$) is NOT a guarantee.** After playing exactly $N = 1/p$ spins (e.g., 5,000 spins for Minor), the probability of having hit at least once is:
  $$1 - \left(1 - \frac{1}{N}\right)^N \xrightarrow{N \to \infty} 1 - e^{-1} \approx \mathbf{63.21\%}$$
  meaning **36.79%** of players will still have 0 hits after $1/p$ spins, and **13.53%** ($e^{-2}$) will still have 0 hits after $2/p$ spins.
- **No "Due" Mechanism:** This game implements **zero** hidden pity timers, **zero** must-hit-by caps, and **zero** player-specific odds adjustments. Past spin history never increases or decreases the probability of the next spin.

---

## Phase 4: Progressive Jackpot Economics & Volume Simulations

### 4.1 Funding & Sub-Unit Precision Model
- **Sub-Unit Accounting (`SUB_UNIT_SCALE = 10,000`)**: Every wager `betUnits` credits exact integer sub-units (`betUnits * 40` for Major `0.40%`, `betUnits * 45` for Grand `0.45%`), preventing rounding loss on small `$0.25 SC` or `25 GC` spins.
- **Contribution per Reference Spin (`$3.75 SC` / `375 GC`)**:
  - Major: `$0.0150 SC` (`1.50 GC`) per spin → grows `$450.00 SC` (`45,000 GC`) per expected 30,000-spin cycle.
  - Grand: `$0.016875 SC` (`1.6875 GC`) per spin → grows `$2,109.38 SC` (`210,938 GC`) per expected 125,000-spin cycle.
- **Volume-Scaled Solvency Reserve Formula**:
  During simulation testing, a static launch reserve (`$18.5k SC`) was sufficient up to 1,000 DAU but exposed to Poisson seed-hit variance at 10,000+ DAU. We derived the **99.95% Volume-Scaled Reserve Formula** (with a `+5 bps` reserve cushion funded from the 16% house gross margin — never reducing player RTP):
  $$R_{\text{solvency}}(W_{30}) = \sum_{i \in \{\text{maj,grd}\}}\!\left(S_i + 2 E[\text{Pay}_i] + 0.25\,C_i\right) + 3.5\sqrt{\sum_{i \in \{\text{maj,grd}\}} \frac{W_{30}}{E[W_{\text{cycle},i}]} S_i^2}$$

### 4.2 365-Day Multi-Volume Solvency Simulation Results (SC Redeemable Economy)

| Volume Scenario | Daily Spins | Avg Bet (SC) | Monthly Wager Volume | Exp. Major Hits / Mo | Exp. Grand Hits / Mo | Initial Scaled Reserve | Min Observed Reserve (365d) | Max Single-Day Payout | 365-Day Solvent? |
|---|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| **Launch (100 DAU)** | `8,000` | `$2.50` | `$600,000 SC` | `5.3` | `1.3` | `$27,231.14` | `$17,703.64` | `$8,175.00` | **YES** |
| **Growth (1,000 DAU)** | `100,000` | `$3.75` | `$11,250,000 SC` | `100.0` | `24.0` | `$56,223.69` | `$52,098.69` | `$21,437.50` | **YES** |
| **Scale (10,000 DAU)** | `1,200,000` | `$5.00` | `$180,000,000 SC` | `1,600.0` | `384.0` | `$169,319.77` | `$168,757.27` | `$126,181.50` | **YES** |
| **Enterprise (50,000 DAU)** | `7,500,000` | `$7.50` | `$1,687,500,000 SC` | `15,000.0` | `3,600.0` | `$480,237.80` | `$480,237.80` | `$1,044,958.93` | **YES** |

---

## Phase 5: Jackpot Presentation & Honest UX Controls

1. **Server-Synced Jackpot Marquee ([`JackpotMarqueeBar.jsx`](../src/components/JackpotMarqueeBar.jsx))**: Eliminated client-side fake `setInterval` ticks. Fixed tiers display exact `currentBet × multiplier` (`20×`, `50×`) with clear multiplier badges; progressive tiers display exact server balances synced on load, every 30s, and after every spin (`spin.jackpotPools`), labeled `PROG`. Clicking the marquee opens the transparent Jackpots & Rules tab.
2. **Truthful Promotional Banner ([`VipPromoAdModal.jsx`](../src/components/VipPromoAdModal.jsx))**: Removed the fabricated `$1,254,892.45` fake ticker and replaced it with the live server-synced SC Grand Progressive Pool.
3. **Accurate Celebration & Audio Hierarchy ([`BigWinPopup.jsx`](../src/components/BigWinPopup.jsx), [`App.jsx`](../src/App.jsx), [`RewardAudioController.js`](../src/audio/RewardAudioController.js))**:
   - Standard non-jackpot Mega Wins display `"⚡ CELESTIAL MEGA WIN ⚡"` (removing misleading `"JACKPOT"` copy).
   - Confirmed server jackpot hits trigger `REWARD_TIERS.MAJOR_JACKPOT` audio cues once (preventing double-play with `BigWinPopup`), render a dedicated 4-tier jackpot stepper (`MINI ▸ MINOR ▸ MAJOR ▸ GRAND`), scale roll-up duration to the actual tier won (`2.4s / 3.2s / 4.8s / 6.5s`), display seed + progressive award breakdown with immutable confirmation code (`JP-XXXX-XXXX`), remain protected against concurrent base-win reveal clobbering, and transition music cleanly back to `'main'` on close.
   - Welcome splash RTP callout ([`slotConfig.js`](../src/config/slotConfig.js)) synced to **`84.0% RTP`** to match the Paytable & Math disclosure.
4. **History, Winner Announcements, Prize Confirmation & Admin Reserve Health**:
   - Append-only `jackpot_wins` SQLite table with `NO UPDATE` / `NO DELETE` triggers stores full cryptographic & financial receipts.
   - Public announcements mask player identities (`Da***r` / `Player***XXXX`) via `maskWinnerAlias()`.
   - Authenticated players view both the **Multi-Horizon Probability Table** (100–10,000 spins at current bet) and their own **My Verified Jackpot Prize Confirmations** (confirmation code, spin ID, epoch/nonce, seed + progressive breakdown) inside the **Jackpots & Rules** tab of [`PaytableModal.jsx`](../src/components/PaytableModal.jsx).
   - Finance & Admin staff monitor live GC/SC pools, accrued progressive liability, overflow reservoirs, reserve accruals, recommended reserves, and realized vs. theoretical RTP via the **Jackpot Reserves** tab of [`AdminFinanceConsole.jsx`](../src/components/AdminFinanceConsole.jsx) (`GET /api/admin/jackpots/health`).

---

## Phase 6: Monte Carlo Simulation Results (100,000 & 2,000,000 Spins)

Generated deterministically via `node scripts/simulate-jackpots.js` at `$3.75 SC` reference bet across three candidate architectures:
- **Config A (Approved Hybrid)**: Fixed Mini (`20×`) / Minor (`50×`) + Progressive Major (`150×` seed, `0.40%`) / Grand (`500×` seed, `0.45%`) → **`4.000%` Theoretical JP RTP**
- **Config B (Conservative Low-Variance)**: Fixed Mini (`15×`) / Minor (`40×`) + Progressive Major (`100×`, `0.25%`) / Grand (`300×`, `0.325%`) → **`2.500%` Theoretical JP RTP**
- **Config C (Full 4-Tier Progressive)**: All 4 tiers progressive (`0.50% / 0.46% / 0.55% / 0.70%` contrib.) → **`4.500%` Theoretical JP RTP**

### 6.1 Summary Comparison Table — 100,000 Spins (`$375,000 SC` Wagered)

| Configuration | Theoretical RTP | Realized RTP | Accrual-Adj RTP | Prog. Contrib. | 95% Confidence Interval | Variance ($\sigma^2$) | Std Dev ($\sigma$) | Max Hit | In 95% CI? |
|---|---:|---:|---:|---:|---|---:|---:|---:|:---:|
| **Config A (Approved)** | `4.000%` | `3.994%` | `4.490%` | `$3,187.50` | `[2.472%, 5.515%]` | `6.02` | `2.454` | `$1,926.80` | **YES** |
| **Config B (Conservative)** | `2.500%` | `2.367%` | `2.595%` | `$2,156.30` | `[1.130%, 3.604%]` | `3.98` | `1.996` | `$1,422.46` | **YES** |
| **Config C (Full Prog.)** | `4.500%` | `3.444%` | `4.130%` | `$8,287.50` | `[1.520%, 5.368%]` | `9.64` | `3.105` | `$2,667.04` | **YES** |

### 6.2 Extended High-Precision Convergence — 2,000,000 Spins (`$7,500,000 SC` Wagered)

*(Sample size expanded 20× to `2,000,000` spins because Grand Jackpot has $p = 1/125{,}000$, expecting only `0.8` hits in 100k spins vs. `16.0` hits in 2M spins.)*

| Configuration | Theoretical RTP | Realized RTP | Accrual-Adj RTP | Prog. Contrib. | 95% Confidence Interval | Variance ($\sigma^2$) | Std Dev ($\sigma$) | Max Hit | In 95% CI? |
|---|---:|---:|---:|---:|---|---:|---:|---:|:---:|
| **Config A (Approved)** | `4.000%` | `4.108%` | `4.131%` | `$63,750.00` | `[3.601%, 4.616%]` | `13.39` | `3.659` | `$6,358.10` | **YES** |
| **Config B (Conservative)** | `2.500%` | `2.425%` | `2.449%` | `$43,126.00` | `[2.084%, 2.765%]` | `6.04` | `2.458` | `$6,004.93` | **YES** |
| **Config C (Full Prog.)** | `4.500%` | `4.632%` | `4.649%` | `$165,750.00` | `[3.975%, 5.289%]` | `22.49` | `4.742` | `$10,608.13` | **YES** |

### 6.3 Config A Per-Tier Breakdown (2,000,000 Spins)

| Tier | Actual Hits | Expected Hits | z-Score | Simulated Freq. | Theoretical Freq. | Avg Hit Payout | Expected Payout | Realized RTP | Theoretical RTP |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **MINI** | `1,248` | `1,250.0` | `-0.06` | `1 in 1,602.6` | `1 in 1,600.0` | `$75.00` | `$75.00` | `1.248%` | `1.250%` |
| **MINOR** | `382` | `400.0` | `-0.90` | `1 in 5,235.6` | `1 in 5,000.0` | `$187.50` | `$187.50` | `0.955%` | `1.000%` |
| **MAJOR** | `77` | `66.7` | `+1.27` | `1 in 25,974.0` | `1 in 30,000.0` | `$946.84` | `$1,012.50` | `0.972%` | `0.900%` |
| **GRAND** | `20` | `16.0` | `+1.00` | `1 in 100,000.0` | `1 in 125,000.0` | `$3,499.97` | `$3,984.38` | `0.933%` | `0.850%` |

### 6.4 Statistical Deviation Analysis
- **All z-scores fall squarely within `[-1.98, +1.75]`** across both 100k and 2M runs, confirming unbiased sampling and exact mathematical alignment.
- **Why 100k-spin realized RTP fluctuates widely (CI width `±1.52%`)**: Rare right-tail events (Grand = `~1,062×` bet, Major = `~270×` bet) dominate per-spin variance ($\sigma \approx 2.45\text{–}3.66$). Over 100,000 spins, hitting 0 vs. 2 Grands swings realized RTP by `±1.06%`. Increasing sample size 20× to 2,000,000 spins narrows the 95% CI width by $\sqrt{20} \approx 4.47\times$ (`±0.51%`), and accrual-adjusted RTP (`4.131%`) converges smoothly toward theoretical `4.000%`.
- **Negative correlation between hit count and average progressive payout**: Notice in Config A (2M spins), Grand hit 20 times (above expected 16) so its average payout (`$3,499.97`) was naturally below `$3,984.38` because shorter inter-hit intervals accumulate less progressive increment — an inherent **variance-dampening property** of progressive pools!
- **Integrated 200,000-Spin Base-Reel + Jackpot Verification**: `Base RTP = 50.09%` (`HitFreq = 20.49%`) + `Jackpot RTP = 3.68%` (`135 Mini, 34 Minor, 8 Major, 1 Grand`), confirming zero interference with `ReelStripModel` / `SlotMathEngine`.

---

## Phase 7: Implementation & Regulatory/Compliance Legal Review Flags

### 7.1 Implemented Files
- [`src/config/jackpotConfig.js`](../src/config/jackpotConfig.js) — Unified mathematical config, formulas, analytical suite, and Config A/B/C definitions.
- [`server/finance/schema.js`](../server/finance/schema.js) — Additive `jackpot_pools` and immutable append-only `jackpot_wins` tables (Node SQLite & Cloudflare DO compatible).
- [`server/finance/ledger.js`](../server/finance/ledger.js) — Double-entry contra account `JACKPOT_WIN -> GAME:JACKPOT_WINNINGS`.
- [`server/finance/jackpotService.js`](../server/finance/jackpotService.js) — Server-authoritative sub-unit progressive pool engine, memoryless HMAC-SHA256 cursor-9001 draw, atomic ledgering, confirmation receipts, and admin reserve health telemetry.
- [`server/finance/spin.js`](../server/finance/spin.js), [`server/finance/core.js`](../server/finance/core.js), [`server/finance/router.js`](../server/finance/router.js) — End-to-end atomic spin integration, provably-fair `verifySpin()` jackpot check, and REST endpoints (`/api/jackpots/state`, `/api/jackpots/history`, `/api/admin/jackpots/health`).
- [`src/services/cashierApi.js`](../src/services/cashierApi.js), [`src/components/JackpotMarqueeBar.jsx`](../src/components/JackpotMarqueeBar.jsx), [`src/components/VipPromoAdModal.jsx`](../src/components/VipPromoAdModal.jsx), [`src/components/BigWinPopup.jsx`](../src/components/BigWinPopup.jsx), [`src/components/PaytableModal.jsx`](../src/components/PaytableModal.jsx), [`src/components/AdminFinanceConsole.jsx`](../src/components/AdminFinanceConsole.jsx), [`src/config/slotConfig.js`](../src/config/slotConfig.js), [`src/App.jsx`](../src/App.jsx) — Server-synced marquee, honest promo copy, non-clobbered tier-scaled jackpot celebrations & receipts, multi-horizon rules & personal confirmations, live admin reserve health panel, and synced 84.0% splash RTP.
- [`scripts/simulate-jackpots.js`](../scripts/simulate-jackpots.js) & [`scripts/test-jackpots.js`](../scripts/test-jackpots.js) — Reproducible simulator and automated verification suite.

### 7.2 Mandatory Sweepstakes Regulatory & Legal Counsel Review Flags

Because **Pharaoh's Chakra Dynasty** operates a dual-currency **Sweepstakes** model (`GC` social play + `SC` redeemable promotional prizes at `1 SC = $1.00 USD`), legal counsel MUST review and sign off on the following items **before enabling SC progressive jackpots in production**:

1. **No-Consideration / Promotional Prize Pool Framing (US 50-State Sweepstakes Law)**:
   - Under US sweepstakes law, a progressive SC pool **must NOT** be funded by "taking a rake from paid wagers" (which risks re-characterization as illegal gambling consideration). Legal counsel should verify that Official Sweepstakes Rules frame SC progressive increments strictly as **sponsor-allocated promotional prize pool escalations** proportional to promotional play activity, funded exclusively from the Sponsor's promotional budget.
   - **AMOE Equal-Dignity Parity**: Our bet-proportional formula guarantees identical `4.0000%` theoretical RTP from `$0.25 SC` (AMOE daily entry) to `$750.00 SC`, preventing any pay-to-win or consideration advantage. Counsel should confirm whether progressive odds scaling by SC entry size complies with their preferred legal opinion, or whether SC Grand/Major should instead be fixed-entry-parity drawings.
2. **State Sweepstakes Registration & Surety Bonding ($5,000 Aggregate Prize Threshold)**:
   - **Florida (Fla. Stat. § 849.094)** and **New York (N.Y. Gen. Bus. Law § 369-e)** require registration and surety bonding when aggregate sweepstakes prize value exceeds **$5,000**; **Rhode Island** requires registration for retail promotions > $500.
   - Currently NY is in `DEFAULT_BLOCKED_STATES`, while **FL and RI are NOT blocked**. Because SC Major Cap (`$5,625`) and SC Grand Seed/Cap (`$1,875`–`$18,750`) exceed `$5,000`, counsel must advise whether to (a) register & post a surety bond in FL (and review RI), (b) cap SC prizes below `$5,000`, or (c) add FL to `DC_BLOCKED_STATES`.
3. **IRS Tax Reporting (Form W-9 / Form 1099-MISC $600 Threshold) & OFAC Screening**:
   - Any SC Major hit (expected `$1,012.49`) or SC Grand hit (expected `$3,983.67`, cap `$18,750`) immediately exceeds the `$600` IRS 1099-MISC threshold. The codebase already enforces W-9 & OFAC gates prior to SC redemption (`config.compliance.requireW9ForRedemption`, `requireOfacForRedemption`), and dual-admin approval at `>= $500` (`dualControlScCents = 50000`). Counsel should verify whether single redemptions above `maxScCentsPerRequest` (`$2,500`) for a Grand Jackpot winner are explicitly addressed in Official Rules (e.g., staged daily/weekly payout schedule or lump-sum ACH/wire).
4. **FTC / State UDAP Truth-in-Advertising Compliance**:
   - Eliminating fake browser ticks (`JackpotMarqueeBar.jsx`) and the fabricated `$1.25M` promo ticker (`VipPromoAdModal.jsx`) removes acute deceptive-advertising exposure. Counsel should verify that the Official Sweepstakes Rules PDF (`docs/compliance-package/02_AI_Service_Hub_LLC_Official_Sweepstakes_Rules.pdf`) is updated to publish the exact 4-tier jackpot odds, caps, and overflow reservoir rules.
5. **RNG & Pool Integrity**:
   - Confirm production `DC_SC_PLAY_ENABLED` remains gated until independent gaming lab / legal counsel sign-off of the updated RNG & jackpot math verification dossier.

---

## Testing Documentation

| Suite | Command | Scope | Result |
|---|---|---|---|
| Jackpot Math, Engine & Truthfulness | `npm run test:jackpots` | 4-tier RTP (`4.0000%`), bet invariance, CDF horizons, sub-unit accrual, cap overflow & 100% player-conserving roll-forward, deterministic hit + ledger reconciliation + `verifySpin()`, RBAC API routes, UI truthfulness & celebration safety | **9/9 PASS** |
| Multi-Aspect Audit Suite | `npm run test:all` | Assets, paylines, math, anticipation, compliance, UI wiring | **419/419 PASS** |
| Bonus Verification Suite | `npm run test:bonuses` | All bonus games, wheel, vault, Hold & Win, Free Spins, Guardians | **199/199 PASS** |
| Audio Architecture Suite | `npm run test:audio` | Anti-LDW reward tiers, jackpot music mode & SFX isolation | **PASS** |
| Finance & Ledger Suite | `npm run test:finance` | Ledger trial balance, spin atomicity, compliance & admin endpoints | **PASS** |
| Progression Economy Suite | `npm run test:economy` | 7-tier Dynasty, XP, streaks, Royal Pass, ledger reconciliation | **PASS** |
| Monte Carlo & Volume Simulator | `npm run simulate:jackpots` | 100k & 2M spins across Configs A/B/C + 200k integrated base+JP + 4 DAU solvency models | **ALL IN 95% CI & 100% SOLVENT** |
| Cross-Platform Production Build | `npm run build` | Vite production bundle + automatic `cap sync` to Android, iOS, and Desktop (`dist/`) | **CLEAN BUILD** |
