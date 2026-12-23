# AI Service Hub LLC — Multi-Subdomain Web Platform

Production multi-subdomain website suite for **AI Service Hub LLC**, built with Vite + React (Multi-Page App) and a Cloudflare Worker subdomain router.

## Included Sites & Subdomains

| Site | Production Subdomain | Local / Preview Route |
|---|---|---|
| **AI Service Hub LLC** (Main Site: AI Inventions Dispatch, Research, `oopsiwon.com` Showcase, Donate & Fund Research) | `aiservicehub.com` / `www.aiservicehub.com` | `/` |
| **FoneBotz** (AI Phone Bots for Small Businesses — Owner **Daniel Collins**) | `fonebotz.aiservicehub.com` & `daniel.aiservicehub.com` | `/fonebotz/` (or `http://fonebotz.localhost:5175`) |
| **Legacy** (Consent-Verified Personal Clones & Yearly/Holiday Keepsake Videos) | `legacy.aiservicehub.com` | `/legacy/` (or `http://legacy.localhost:5175`) |

## Quick Start (Local Development)

```bash
cd ai-service-hub
npm install
npm run dev
```

Open:
- Main site: `http://localhost:5175/`
- FoneBotz (Daniel Collins): `http://localhost:5175/fonebotz/` (or `http://fonebotz.localhost:5175/`)
- Legacy: `http://localhost:5175/legacy/` (or `http://legacy.localhost:5175/`)

## Production Build & Cloudflare Subdomain Deployment

```bash
npm run build
```

1. Point `aiservicehub.com`, `www.aiservicehub.com`, `fonebotz.aiservicehub.com`, `daniel.aiservicehub.com`, and `legacy.aiservicehub.com` to Cloudflare DNS.
2. Uncomment the `routes` block in `wrangler.jsonc`.
3. Deploy with `npm run deploy` (`npx wrangler deploy`).
4. `worker/index.js` automatically inspects the incoming `Host` header and serves the matching site at `/` for each subdomain.

## Connecting Live Donations / Research Funding

Edit `src/config/siteConfig.js` and paste your live Stripe Payment Link, PayPal URL, or crypto donation address under `SITE_CONFIG.funding`.
