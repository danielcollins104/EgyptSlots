import { api } from './cashierApi';

/**
 * Client Geo Sensor Service
 * - Uses browser/WebView Geolocation API when granted (or requested on SC mode toggle).
 * - Sends raw coordinates (lat, lng, accuracy) to POST /api/geo/verify so the server
 *   authoritatively evaluates US state polygon boundaries (client never decides eligibility).
 */
function readCurrentPosition(opts = {}) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ available: false, reason: 'UNSUPPORTED' });
  }
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            available: true,
            granted: true,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
        },
        (err) => {
          resolve({
            available: true,
            granted: false,
            code: err?.code,
            reason: err?.code === 1 ? 'DENIED' : err?.code === 3 ? 'TIMEOUT' : 'UNAVAILABLE',
          });
        },
        {
          enableHighAccuracy: Boolean(opts.highAccuracy),
          timeout: opts.timeout ?? 6000,
          maximumAge: opts.maximumAge ?? 300000,
        }
      );
    } catch {
      resolve({ available: false, reason: 'ERROR' });
    }
  });
}

/** Silently probes device coordinates ONLY if location permission is already granted (zero prompt). */
export async function probeSilentDeviceGeo() {
  try {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
    if (navigator.permissions?.query) {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state !== 'granted') return null;
    } else {
      return null;
    }
    const pos = await readCurrentPosition({ highAccuracy: false, timeout: 5000 });
    if (!pos?.granted) return null;
    return await api.verifyGeo({ lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy });
  } catch {
    return null;
  }
}

/** Interactive geo sensor check run when a player switches to Sweeps Coins (SC) mode. */
export async function verifyDeviceGeoInteractive() {
  try {
    const pos = await readCurrentPosition({ highAccuracy: false, timeout: 6500 });
    if (pos?.granted) {
      const res = await api.verifyGeo({ lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy });
      return { verified: true, ...res };
    }
    const fallback = await api.geoStatus();
    return { verified: false, permissionReason: pos?.reason || 'UNAVAILABLE', ...fallback };
  } catch {
    return null;
  }
}
