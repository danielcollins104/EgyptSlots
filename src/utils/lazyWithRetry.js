import { lazy } from 'react';

const RELOAD_GUARD_KEY = 'dc_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    err?.name === 'ChunkLoadError'
  );
}

/**
 * Clears any stale SW asset caches and triggers a single guarded page reload
 * when a browser tab tries to load an outdated hashed JS/CSS chunk after a deploy.
 * Returns true if a reload was initiated.
 */
export function triggerChunkRecoveryReload() {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
    if (last && Date.now() - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // sessionStorage unavailable (private mode); still allow reload
  }

  const doReload = () => {
    try {
      window.location.reload();
    } catch {
      /* ignore */
    }
  };

  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .catch(() => {})
      .finally(doReload);
  } else {
    doReload();
  }
  return true;
}

/**
 * Resilient React.lazy wrapper:
 * - Retries transient dynamic import fetch failures (2 retries with short backoff)
 * - Falls back to a safe, cooldown-guarded page reload when a tab holds a stale deploy manifest
 */
export function lazyWithRetry(importer) {
  return lazy(async () => {
    const delays = [300, 900];
    let lastError = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err)) throw err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }
    if (triggerChunkRecoveryReload()) {
      // Keep Suspense fallback visible while browser reloads cleanly instead of flashing ErrorBoundary
      return new Promise(() => {});
    }
    throw lastError;
  });
}
