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

// CSP: scripts are same-origin plus Google Identity Services (when configured) plus the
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
  // Google Identity Services (Sign in with Google button + One Tap), only when a client ID is configured.
  const hasGoogle = Boolean(cfg.google?.clientIds?.length);
  const gsi = hasGoogle ? 'https://accounts.google.com/gsi/' : '';
  // Crypto On-Ramp / Off-Ramp embedded widgets (Coinbase Onramp/Offramp & MoonPay), NMI Collect.js,
  // Stripe Payment Element, and Square Web Payments SDK (Cash App Pay + Card / Apple Pay / Google Pay),
  // ONLY when enabled and configured.
  const rampProviders = [...(cfg.onOffRamp?.enabledProviders || []), ...(cfg.onOffRamp?.enabledOffRampProviders || [])];
  const hasCoinbaseRamp = rampProviders.includes('coinbase') && Boolean(cfg.onOffRamp?.coinbase?.apiKeyName);
  const hasMoonPayRamp = rampProviders.includes('moonpay') && Boolean(cfg.onOffRamp?.moonpay?.publishableKey);
  const mpProd = cfg.onOffRamp?.moonpay?.environment === 'production';
  const hasNmi = (cfg.providers?.enabled || []).includes('nmi') && Boolean(cfg.providers?.nmi?.securityKey && cfg.providers?.nmi?.tokenizationKey);
  const stCfg = cfg.providers?.stripe || {};
  const hasStripe =
    (cfg.providers?.enabled || []).includes('stripe') &&
    /^(sk|rk)_(live|test)_/.test(String(stCfg.secretKey || '').trim()) &&
    /^pk_(live|test)_/.test(String(stCfg.publishableKey || '').trim()) &&
    /^whsec_/.test(String(stCfg.webhookSecret || '').trim()) &&
    /^(sk|rk)_live_/.test(String(stCfg.secretKey || '').trim()) === String(stCfg.publishableKey || '').trim().startsWith('pk_live_');
  const stripeScriptHosts = hasStripe ? ['https://js.stripe.com', 'https://*.js.stripe.com'] : [];
  const stripeConnectHosts = hasStripe
    ? ['https://api.stripe.com', 'https://r.stripe.com', 'https://q.stripe.com', 'https://m.stripe.network', 'https://link.com', 'https://*.link.com', 'https://api.cash.app', 'https://sandbox.api.cash.app']
    : [];
  const stripeFrameHosts = hasStripe
    ? ['https://js.stripe.com', 'https://*.js.stripe.com', 'https://hooks.stripe.com', 'https://m.stripe.network', 'https://link.com', 'https://*.link.com', 'https://cash.app', 'https://*.cash.app']
    : [];
  const stripeImgHosts = hasStripe ? ['https://*.stripe.com', 'https://*.link.com', 'https://*.cash.app'] : [];
  const sqCfg = cfg.providers?.square || {};
  const hasSquare =
    (cfg.providers?.enabled || []).includes('square') &&
    Boolean(sqCfg.accessToken && sqCfg.applicationId && sqCfg.locationId && sqCfg.webhookSignatureKey && sqCfg.webhookUrl);
  const sqProd = sqCfg.environment === 'production';
  const sqScriptHosts = hasSquare
    ? sqProd
      ? ['https://web.squarecdn.com', 'https://pay.google.com', 'https://applepay.cdn-apple.com', 'https://kit.cash.app']
      : ['https://sandbox.web.squarecdn.com', 'https://pay.google.com', 'https://applepay.cdn-apple.com', 'https://sandbox.kit.cash.app']
    : [];
  const sqConnectHosts = hasSquare
    ? sqProd
      ? ['https://pci-connect.squareup.com', 'https://connect.squareup.com', 'https://api.cash.app', 'https://pay.cash.app', 'https://pay.google.com']
      : ['https://pci-connect.squareupsandbox.com', 'https://connect.squareupsandbox.com', 'https://sandbox.api.cash.app', 'https://sandbox.pay.cash.app', 'https://pay.google.com']
    : [];
  const sqFrameHosts = hasSquare
    ? sqProd
      ? ['https://web.squarecdn.com', 'https://connect.squareup.com', 'https://pay.cash.app', 'https://pay.google.com']
      : ['https://sandbox.web.squarecdn.com', 'https://connect.squareupsandbox.com', 'https://sandbox.pay.cash.app', 'https://pay.google.com']
    : [];
  let nmiOrigin = '';
  if (hasNmi) {
    try { nmiOrigin = new URL(cfg.providers.nmi.apiBase || 'https://secure.nmi.com').origin; } catch { nmiOrigin = 'https://secure.nmi.com'; }
  }
  const nmiWalletHosts = hasNmi ? [nmiOrigin, 'https://pay.google.com', 'https://applepay.cdn-apple.com'] : [];
  const rampFrames = [
    ...(hasCoinbaseRamp ? ['https://pay.coinbase.com'] : []),
    ...(hasMoonPayRamp ? (mpProd ? ['https://buy.moonpay.com', 'https://sell.moonpay.com'] : ['https://buy-sandbox.moonpay.com', 'https://sell-sandbox.moonpay.com', 'https://buy.moonpay.com', 'https://sell.moonpay.com']) : []),
    ...nmiWalletHosts,
    ...stripeFrameHosts,
    ...sqFrameHosts,
  ].join(' ');
  const scriptSrc = [
    "'self'",
    "'wasm-unsafe-eval'",
    ...(hasGoogle ? ['https://accounts.google.com/gsi/client'] : []),
    ...(hasMoonPayRamp ? ['https://static.moonpay.com'] : []),
    ...nmiWalletHosts,
    ...stripeScriptHosts,
    ...sqScriptHosts,
    ...hashes,
    ...(handlerHashes.length ? ["'unsafe-hashes'", ...handlerHashes] : []),
  ].join(' ');
  const imgSrc = ["'self'", 'data:', 'blob:', ...(hasGoogle ? ['https://*.googleusercontent.com'] : []), ...stripeImgHosts, ...(hasSquare ? ['https://*.cash.app', 'https://*.squarecdn.com'] : [])].join(' ');
  const mpConnect = hasMoonPayRamp ? 'https://api.moonpay.com https://static.moonpay.com' : '';
  const stConnect = stripeConnectHosts.join(' ');
  const sqConnect = sqConnectHosts.join(' ');
  return [
    "default-src 'self'", `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${gsi ? 'https://accounts.google.com/gsi/style' : ''}`.trim(), `font-src 'self' data: https://fonts.gstatic.com${hasSquare ? ' https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net' : ''}`,
    `img-src ${imgSrc}`, "media-src 'self' data: blob:", "worker-src 'self' blob:",
    `connect-src 'self' ${cfg.corsOrigins.filter((o) => o.startsWith('https://')).join(' ')} ${gsi} ${rampFrames} ${mpConnect} ${stConnect} ${sqConnect}`.replace(/\s+/g, ' ').trim(),
    `frame-src 'self' ${gsi} ${rampFrames}`.replace(/\s+/g, ' ').trim(),
    "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join('; ');
}

const STATIC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(self "https://buy.moonpay.com" "https://buy-sandbox.moonpay.com" "https://sell.moonpay.com" "https://sell-sandbox.moonpay.com"), microphone=(), geolocation=(self), payment=(self "https://js.stripe.com" "https://secure.nmi.com" "https://web.squarecdn.com" "https://sandbox.web.squarecdn.com" "https://pay.google.com" "https://buy.moonpay.com" "https://buy-sandbox.moonpay.com")',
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

  // Static assets (production SPA fallback). Strict path traversal & sibling-prefix guard.
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(pathname || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain', ...STATIC_HEADERS });
    res.end('400 Bad Request');
    return;
  }
  if (decodedPath.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain', ...STATIC_HEADERS });
    res.end('400 Bad Request');
    return;
  }
  const relRequest = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, relRequest);
  const relResolved = path.relative(DIST_DIR, filePath);
  const isInsideDist = relResolved !== '' && !relResolved.startsWith('..') && !path.isAbsolute(relResolved);
  if (isInsideDist && fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    const dirIndex = path.join(filePath, 'index.html');
    if (fs.existsSync(dirIndex)) filePath = dirIndex;
  }
  if (!isInsideDist || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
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
setInterval(() => {
  try { payments.expireStale(); } catch (e) { console.error('[expire]', e.message); }
  try { router.f.onOffRamp?.expireStaleOnRamps(); } catch (e) { console.error('[expire-onramp]', e.message); }
}, 60000).unref();

// Tests import this module for buildCsp without booting the HTTP listener.
if (process.env.DC_SERVER_NO_LISTEN !== '1') {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Casino server on http://localhost:${PORT} (${config.nodeEnv})`);
    console.log(`Providers: ${[...payments.providers.keys()].join(', ') || 'none'} | Crypto: ${Object.keys(gateway.networks).join(', ') || 'disabled'}`);
  });
}

export default server;
