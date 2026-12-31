// Lightweight PWA Service Worker for Egypt Slots (ChromeOS, iOS Safari, Android, Windows/macOS)
// Strategy: Never intercept /api/ calls; network-first for HTML navigations; validated cache-first for immutable assets.
const CACHE_NAME = 'egypt-slots-pwa-v2';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

function isValidAssetResponse(pathname, response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const ct = String(response.headers.get('content-type') || '').toLowerCase();
  // Never cache SPA HTML fallback under a JS/CSS asset URL (causes "Failed to fetch dynamically imported module")
  if (/\.(?:m?js)$/i.test(pathname)) return ct.includes('javascript');
  if (/\.css$/i.test(pathname)) return ct.includes('text/css');
  return !ct.includes('text/html');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for HTML navigations so deployments and compliance updates always take effect immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/') || Response.error())
    );
    return;
  }

  // Validated cache-first for immutable hashed assets & icons
  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/assets/')
  ) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        if (cached && isValidAssetResponse(url.pathname, cached)) {
          return cached;
        }
        if (cached) {
          caches.open(CACHE_NAME).then((cache) => cache.delete(request)).catch(() => {});
        }
        let response;
        try {
          response = await fetch(request);
        } catch {
          response = await fetch(request, { cache: 'reload' });
        }
        if (isValidAssetResponse(url.pathname, response)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
    );
  }
});
