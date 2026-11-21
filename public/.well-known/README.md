# Apple Pay domain verification

To enable Apple Pay with Square in PRODUCTION:

1. In the Square Dashboard → your application → Apple Pay, register this site's domain.
2. Download Square's `apple-developer-merchantid-domain-association` file.
3. Place it in THIS directory (`public/.well-known/apple-developer-merchantid-domain-association`)
   and redeploy (`npm run build` copies `public/` into `dist/`, and the Node server serves it).
4. Verify it is publicly reachable at:
   `https://YOUR_DOMAIN/.well-known/apple-developer-merchantid-domain-association`

The file content comes from Square — never edit it, never commit a placeholder under that name.
