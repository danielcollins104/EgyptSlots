/**
 * Production Cloudflare Worker for AI Service Hub LLC
 * - Multi-subdomain static routing (ai-service-hub, fonebotz, legacy + custom domains)
 * - Real Cloudflare KV submission persistence (AI Invention Tips, FoneBotz Leads, Legacy Vault Reservations)
 * - Dynamic Stripe Checkout API (/api/create-checkout-session)
 * - Modern Web Guidance security headers, Fetch Metadata CSRF isolation, bfcache-safe caching, SEO robots/sitemap
 */

const STRIPE_PRODUCT_ID = 'prod_VoCy8XXVdTbGhv';
const STRIPE_PRICES = {
  monthly25: 'price_1UmaYa7YB8knImfe1FnaNnhq',
  monthly50: 'price_1UmaYa7YB8knImfebWjXqnpe',
  monthly100: 'price_1UmaYb7YB8knImfeioOnGcer',
  monthlyCustomUnit: 'price_1UmaYb7YB8knImfegwsyruWr',
};

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://buy.stripe.com https://donate.stripe.com https://checkout.stripe.com",
].join('; ');

function applySecurityHeaders(response, { isHtml = false, isApi = false } = {}) {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', CSP_HEADER);
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Strict-Transport-Security', 'max-age=300; includeSubDomains');
  headers.set('Vary', 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site');

  if (isHtml) {
    // Use no-cache (not no-store) so browsers keep bfcache enabled while checking freshness
    headers.set('Cache-Control', 'no-cache');
  } else if (isApi) {
    headers.set('Cache-Control', 'no-store');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(payload, status = 200) {
  return applySecurityHeaders(
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
    { isApi: true }
  );
}

function checkFetchMetadata(request) {
  const site = request.headers.get('Sec-Fetch-Site');
  if (!site) return true; // Fallback for older/non-browser clients
  return site === 'same-origin' || site === 'none';
}

function makeRefId(prefix) {
  const rand = crypto.randomUUID().split('-')[0].toUpperCase();
  return `${prefix}-${rand}`;
}

function sanitizeText(val, maxLen = 200) {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function storeSubmission(env, keyPrefix, record) {
  if (!env.SUBMISSIONS_KV) return false;
  const key = `${keyPrefix}:${Date.now()}:${record.id}`;
  await env.SUBMISSIONS_KV.put(key, JSON.stringify(record));
  return true;
}

async function handleTipSubmission(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_JSON', message: 'Invalid request body.' }, 400);
  }

  // Honeypot spam trap
  if (body.website && String(body.website).trim() !== '') {
    return jsonResponse({ ok: true, id: makeRefId('TIP'), stored: false });
  }

  const title = sanitizeText(body.title, 180);
  const sourceUrl = sanitizeText(body.sourceUrl, 300);
  if (title.length < 3) {
    return jsonResponse(
      { error: 'INVALID_TITLE', message: 'Please enter a descriptive invention or paper title.' },
      400
    );
  }
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
    return jsonResponse(
      { error: 'INVALID_URL', message: 'Source URL must start with https:// or http://.' },
      400
    );
  }

  const record = {
    id: makeRefId('TIP'),
    type: 'ai-invention-tip',
    title,
    sourceUrl,
    submittedAt: new Date().toISOString(),
  };

  const stored = await storeSubmission(env, 'tip', record);
  return jsonResponse({ ok: true, id: record.id, stored });
}

async function handleFoneBotzLead(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_JSON', message: 'Invalid request body.' }, 400);
  }

  if (body.website && String(body.website).trim() !== '') {
    return jsonResponse({ ok: true, id: makeRefId('FBZ'), stored: false });
  }

  const name = sanitizeText(body.name, 100);
  const businessName = sanitizeText(body.businessName, 140);
  const contact = sanitizeText(body.contact, 140);
  const notes = sanitizeText(body.notes, 600);

  if (!name || !businessName || !contact) {
    return jsonResponse(
      {
        error: 'MISSING_FIELDS',
        message: 'Please provide your name, business name, and best phone or email.',
      },
      400
    );
  }

  const record = {
    id: makeRefId('FBZ'),
    type: 'fonebotz-setup-request',
    owner: 'Daniel Collins',
    name,
    businessName,
    contact,
    notes,
    submittedAt: new Date().toISOString(),
  };

  const stored = await storeSubmission(env, 'fonebotz_lead', record);
  return jsonResponse({ ok: true, id: record.id, stored });
}

async function handleLegacyReservation(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_JSON', message: 'Invalid request body.' }, 400);
  }

  if (body.website && String(body.website).trim() !== '') {
    return jsonResponse({ ok: true, id: makeRefId('LGC'), stored: false });
  }

  const name = sanitizeText(body.name, 100);
  const email = sanitizeText(body.email, 140);
  const steward = sanitizeText(body.steward, 140);

  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse(
      {
        error: 'INVALID_INPUT',
        message: 'Please enter your full name and a valid email address.',
      },
      400
    );
  }

  const record = {
    id: makeRefId('LGC'),
    type: 'legacy-vault-reservation',
    name,
    email,
    steward,
    submittedAt: new Date().toISOString(),
  };

  const stored = await storeSubmission(env, 'legacy_reservation', record);
  return jsonResponse({ ok: true, id: record.id, stored });
}

async function handleCreateCheckoutSession(request, env, url) {
  if (!env.STRIPE_SECRET_KEY) {
    return jsonResponse(
      {
        error: 'STRIPE_NOT_ACTIVATED',
        message:
          'Stripe checkout sessions require STRIPE_SECRET_KEY in Worker secrets or direct Stripe Payment Links.',
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_JSON', message: 'Invalid request body.' }, 400);
  }

  const amount = Math.round(Number(body.amount || 0));
  if (!Number.isFinite(amount) || amount < 5 || amount > 10000) {
    return jsonResponse(
      { error: 'INVALID_AMOUNT', message: 'Amount must be between $5 and $10,000 USD.' },
      400
    );
  }

  const cadence = body.cadence === 'one-time' ? 'one-time' : 'monthly';
  const track = sanitizeText(body.track || 'general-ai', 64);
  const trackLabel = sanitizeText(body.trackLabel || 'General AI Research', 120);
  const donorName = sanitizeText(body.name, 100);
  const email = sanitizeText(body.email, 120);
  const note = sanitizeText(body.note, 250);
  const referenceId = sanitizeText(body.referenceId, 64);

  const origin = url.origin;
  const params = new URLSearchParams();
  params.set('success_url', `${origin}/?donation=success#fund-research`);
  params.set('cancel_url', `${origin}/?donation=canceled#fund-research`);
  if (email) params.set('customer_email', email);
  if (referenceId) params.set('client_reference_id', referenceId);

  params.set('metadata[company]', 'AI Service Hub LLC');
  params.set('metadata[research_track]', track);
  params.set('metadata[research_track_label]', trackLabel);
  if (donorName) params.set('metadata[donor_name]', donorName);
  if (note) params.set('metadata[research_note]', note);

  if (cadence === 'monthly') {
    params.set('mode', 'subscription');
    if (amount === 25) {
      params.set('line_items[0][price]', STRIPE_PRICES.monthly25);
      params.set('line_items[0][quantity]', '1');
    } else if (amount === 50) {
      params.set('line_items[0][price]', STRIPE_PRICES.monthly50);
      params.set('line_items[0][quantity]', '1');
    } else if (amount === 100) {
      params.set('line_items[0][price]', STRIPE_PRICES.monthly100);
      params.set('line_items[0][quantity]', '1');
    } else {
      params.set('line_items[0][price]', STRIPE_PRICES.monthlyCustomUnit);
      params.set('line_items[0][quantity]', String(amount));
    }
    params.set('subscription_data[metadata][research_track]', track);
    params.set('subscription_data[metadata][research_track_label]', trackLabel);
    if (note) params.set('subscription_data[metadata][research_note]', note);
  } else {
    params.set('mode', 'payment');
    params.set('submit_type', 'donate');
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', 'usd');
    params.set('line_items[0][price_data][product]', STRIPE_PRODUCT_ID);
    params.set('line_items[0][price_data][unit_amount]', String(amount * 100));
    params.set('payment_intent_data[metadata][research_track]', track);
    params.set('payment_intent_data[metadata][research_track_label]', trackLabel);
    if (note) params.set('payment_intent_data[metadata][research_note]', note);
  }

  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  const stripeData = await stripeRes.json();
  if (!stripeRes.ok || !stripeData?.url) {
    return jsonResponse(
      {
        error: 'STRIPE_CHECKOUT_ERROR',
        message: stripeData?.error?.message || 'Unable to start Stripe Checkout session.',
      },
      stripeRes.status || 502
    );
  }

  return jsonResponse({ id: stripeData.id, url: stripeData.url });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();
    const pathname = url.pathname;

    // SEO: robots.txt & sitemap.xml tailored to active origin
    if (pathname === '/robots.txt') {
      const body = `User-agent: *\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`;
      return applySecurityHeaders(
        new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      );
    }

    if (pathname === '/sitemap.xml') {
      const now = new Date().toISOString().split('T')[0];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${url.origin}/</loc><lastmod>${now}</lastmod><priority>1.0</priority></url>
</urlset>`;
      return applySecurityHeaders(
        new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
      );
    }

    // API endpoints
    if (pathname === '/api/payment-status' && request.method === 'GET') {
      return jsonResponse({
        stripeReady: Boolean(env.STRIPE_SECRET_KEY),
        kvReady: Boolean(env.SUBMISSIONS_KV),
        productId: STRIPE_PRODUCT_ID,
      });
    }

    if (pathname.startsWith('/api/') && request.method === 'POST') {
      if (!checkFetchMetadata(request)) {
        return jsonResponse({ error: 'FORBIDDEN', message: 'Cross-site request blocked.' }, 403);
      }

      if (pathname === '/api/tips') return handleTipSubmission(request, env);
      if (pathname === '/api/fonebotz-leads') return handleFoneBotzLead(request, env);
      if (pathname === '/api/legacy-reservations') return handleLegacyReservation(request, env);
      if (pathname === '/api/create-checkout-session') {
        return handleCreateCheckoutSession(request, env, url);
      }
      return jsonResponse({ error: 'NOT_FOUND', message: 'Endpoint not found.' }, 404);
    }

    // Static assets (JS, CSS, images, favicon)
    if (
      pathname.startsWith('/assets/') ||
      pathname.startsWith('/images/') ||
      pathname === '/favicon.svg'
    ) {
      return env.ASSETS.fetch(request);
    }

    // Subdomain & Pages hostname routing
    const siteMode = (env.SITE_MODE || '').toLowerCase();
    const isFoneBotzHost =
      siteMode === 'fonebotz' ||
      hostname.startsWith('fonebotz.') ||
      hostname.startsWith('daniel.') ||
      hostname.includes('.fonebotz.');
    const isLegacyHost =
      siteMode === 'legacy' ||
      hostname.startsWith('legacy.') ||
      hostname.startsWith('legacykeepsake.') ||
      hostname.includes('.legacykeepsake.');

    let targetPath = '/';
    if (isFoneBotzHost || pathname === '/fonebotz' || pathname.startsWith('/fonebotz/')) {
      targetPath = '/fonebotz/';
    } else if (isLegacyHost || pathname === '/legacy' || pathname.startsWith('/legacy/')) {
      targetPath = '/legacy/';
    }

    const assetRes = await env.ASSETS.fetch(new Request(new URL(targetPath, url.origin), request));
    return applySecurityHeaders(assetRes, { isHtml: true });
  },
};
