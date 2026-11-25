# Payment-provider research notes

- Project `docs/payments-and-security.md` states NOWPayments checkout is implemented but awaits production `NOWPAYMENTS_*` credentials and a live dry run; provider written approval and counsel sign-off are go-live gates.
- NOWPayments currently advertises a crypto payment gateway accepting Bitcoin, stablecoins, and 300+ cryptocurrencies. Source: [NOWPayments](https://nowpayments.io/).
- LeisurePay publicly markets sweepstakes payment processing but says its underwriting reviews the sweepstakes model and requires owner ID, business formation records, official rules/compliance material, bank statements, and site description. Source: [LeisurePay sweepstakes processing](https://leisurepay.io/sweepstakes-payment-processing/). This is a possible card-processor lead, not verified approval or API integration.
- Stripe's current restricted-business page explicitly includes casino games, sweepstakes, and contests with monetary/material prizes in its gambling restrictions. Source: [Stripe restricted businesses](https://stripe.com/legal/restricted-businesses).
- No Square integration or activation is part of this task. NOWPayments is selected because this repository already has a server-side adapter, status-verifying webhook path, and checkout UI; it is crypto-only, not a card checkout.

These sources are informational, not legal advice or proof of processor approval. Do not enable production payments until the merchant and counsel approvals, production secrets, sandbox validation, and owner-authorized small live test documented in the project are complete.
