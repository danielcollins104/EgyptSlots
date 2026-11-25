import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ApiRouter } from './apiRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = process.env.PORT || 3001;
const MAX_BODY = 256 * 1024;

const router = new ApiRouter();
const { config, gateway, payments } = router.f;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

// CSP: scripts are same-origin plus Square/Stripe official SDK CDNs (when configured) plus the
// exact hashes of the inline scripts/handlers found in the built index.html.
export function buildCsp(cfg = config) {
  const hashes = [];
  const handlerHashes = [];
  try {
    const html = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
    const h = (t) => `'sha256-${crypto.createHash('sha256').update(t, 'utf8').digest('base64')}'`;
    for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) if (m[1].trim()) hashes.push(h(m[1]));
    for (const m of html.matchAll(/\son(?:load|error|click)="([^"]*)"/gi)) handlerHashes.push(h(m[1]));
  } catch { /* dist not built yet */ }
  const prod = cfg.providers?.square?.environment === 'production';
  const hasSquare = Boolean(cfg.providers?.enabled?.includes('square') || cfg.providers?.square?.applicationId);
  const sqJs = prod ? 'https://web.squarecdn.com' : 'https://sandbox.web.squarecdn.com';
  const sqApi = prod ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com';
  const sqPci = prod ? 'https://pci-connect.squareup.com' : 'https://pci-connect.squareupsandbox.com';
  const hasStripe = Boolean(cfg.providers?.enabled?.includes('stripe') || cfg.providers?.stripe?.publishableKey);
  const hasCashAppPay = hasSquare || hasStripe;
  const cashAppConnect = hasCashAppPay ? 'https://api.cash.app https://sandbox.api.cash.app' : '';
  const cashAppFrames = hasCashAppPay ? 'https://cash.app https://*.cash.app' : '';
  const stripeJs = hasStripe ? 'https://js.stripe.com https://*.js.stripe.com' : '';
  const stripeConnect = hasStripe ? 'https://api.stripe.com https://r.stripe.com https://q.stripe.com https://link.com https://*.link.com' : '';
  const stripeFrames = hasStripe ? 'https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com' : '';
  const stripeImgs = hasStripe ? 'https://*.stripe.com https://*.link.com' : '';
  const scriptSrc = ["'self'", "'wasm-unsafe-eval'", sqJs, ...(hasStripe ? [stripeJs] : []), ...hashes, ...(handlerHashes.length ? ["'unsafe-hashes'", ...handlerHashes] : [])].join(' ');
  const imgSrc = ["'self'", 'data:', 'blob:', ...(hasStripe ? [stripeImgs] : []), ...(hasCashAppPay ? [cashAppFrames] : [])].join(' ');
  return [
    "default-src 'self'", `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com",
    `img-src ${imgSrc}`, "media-src 'self' data: blob:", "worker-src 'self' blob:",
    // The browser talks to this origin, optional split API origins, and Square/Stripe/Cash App Pay tokenisation endpoints.
    `connect-src 'self' ${cfg.corsOrigins.filter((o) => o.startsWith('https://')).join(' ')} ${sqApi} ${sqPci} ${stripeConnect} ${cashAppConnect}`.replace(/\s+/g, ' ').trim(),
    // Square, Stripe Payment Element & Cash App Pay run inside provider-hosted iframes.
    `frame-src 'self' ${sqJs} ${sqPci} ${stripeFrames} ${cashAppFrames}`.replace(/\s+/g, ' ').trim(),
    "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join('; ');
}

const STATIC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Content-Security-Policy': buildCsp(),
};
if (config.isProd) STATIC_HEADERS['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';

function clientIp(req) {
  if (config.trustProxy) {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xf) return xf;
  }
  return req.socket.remoteAddress || 'unknown';
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname.startsWith('/api/')) {
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end('{"success":false,"error":{"code":"TOO_LARGE","message":"Payload too large."}}');
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', async () => {
      if (aborted) return;
      const response = await router.handleRequest(req.method, pathname + urlObj.search, req.headers, Buffer.concat(chunks).toString('utf8'), {}, { ip: clientIp(req) });
      res.writeHead(response.status, response.headers);
      res.end(response.body !== null ? JSON.stringify(response.body) : undefined);
    });
    return;
  }

  // Static assets (production SPA fallback). Path traversal guarded by resolve + prefix check.
  let filePath = path.resolve(DIST_DIR, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (fs.existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream', ...STATIC_HEADERS });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found - run npm run build first.');
  }
});

// Background jobs: on-chain deposit scanning + intent expiry. Failures are logged, never fatal.
if (gateway.enabled) {
  setInterval(async () => {
    for (const n of Object.keys(gateway.networks)) {
      try { await gateway.scanNetwork(n); } catch (e) { console.error(`[crypto-scan:${n}]`, e.message); }
    }
  }, 30000).unref();
}
setInterval(() => { try { payments.expireStale(); } catch (e) { console.error('[expire]', e.message); } }, 60000).unref();

// Tests import this module for buildCsp without booting the HTTP listener.
if (process.env.DC_SERVER_NO_LISTEN !== '1') {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Casino server on http://localhost:${PORT} (${config.nodeEnv})`);
    console.log(`Providers: ${[...payments.providers.keys()].join(', ') || 'none'} | Crypto: ${Object.keys(gateway.networks).join(', ') || 'disabled'}`);
  });
}

export default server;
