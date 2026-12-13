/**
 * Server-side multi-layer geolocation & jurisdiction compliance engine.
 * - Reads Cloudflare Edge GeoIP (`request.cf` / trusted proxy headers)
 * - Resolves raw GPS/device coordinates `(lat, lng)` against US & restricted-state polygons
 * - Stops restricted jurisdictions from playing SC mode while always allowing GC social play
 */

export const RESTRICTED_STATE_NAMES = {
  CA: 'California',
  CT: 'Connecticut',
  DE: 'Delaware',
  ID: 'Idaho',
  IN: 'Indiana',
  LA: 'Louisiana',
  MD: 'Maryland',
  ME: 'Maine',
  MI: 'Michigan',
  MN: 'Minnesota',
  MT: 'Montana',
  NJ: 'New Jersey',
  NV: 'Nevada',
  NY: 'New York',
  OK: 'Oklahoma',
  TN: 'Tennessee',
  WA: 'Washington',
  WV: 'West Virginia',
};

// Polygons in [lng, lat] order for US boundary & each restricted jurisdiction
const US_MAINLAND_RING = [
  [-124.78, 48.39], [-124.75, 49.00], [-104.05, 49.00], [-95.15, 49.38], [-94.88, 49.00],
  [-92.00, 48.12], [-89.50, 48.02], [-84.50, 46.50], [-83.55, 45.95], [-82.42, 43.00],
  [-82.88, 42.33], [-83.12, 42.10], [-83.45, 41.73], [-80.50, 42.30], [-79.05, 43.26],
  [-76.15, 43.95], [-74.72, 45.01], [-71.50, 45.01], [-69.20, 47.45], [-67.80, 47.00],
  [-66.92, 44.80], [-70.00, 41.60], [-71.85, 41.08], [-73.95, 40.54], [-74.12, 39.80],
  [-74.92, 38.93], [-75.50, 37.00], [-75.46, 35.22], [-78.50, 33.85], [-81.00, 31.00],
  [-80.02, 26.50], [-80.12, 25.10], [-81.82, 24.50], [-82.90, 27.50], [-85.30, 29.60],
  [-89.00, 29.00], [-93.95, 29.69], [-97.14, 25.95], [-99.50, 27.50], [-101.60, 29.75],
  [-103.50, 28.95], [-106.50, 31.78], [-111.10, 31.33], [-114.72, 32.72], [-117.13, 32.53],
  [-120.60, 34.45], [-122.55, 37.80], [-124.42, 40.44], [-124.18, 46.25], [-124.78, 48.39],
];

const BLOCKED_STATE_POLYGONS = {
  WA: [[
    [-124.75, 48.40], [-124.70, 49.00], [-117.03, 49.00], [-117.04, 46.00],
    [-116.92, 46.00], [-118.95, 45.99], [-121.20, 45.65], [-122.65, 45.54],
    [-123.95, 46.24], [-124.75, 48.40],
  ]],
  ID: [[
    [-117.03, 49.00], [-116.05, 49.00], [-116.05, 47.50], [-114.50, 46.50],
    [-113.00, 44.50], [-111.05, 44.48], [-111.05, 42.00], [-117.03, 42.00],
    [-117.03, 44.20], [-116.92, 45.95], [-117.03, 49.00],
  ]],
  MT: [[
    [-116.05, 49.00], [-104.05, 49.00], [-104.05, 45.00], [-111.05, 45.00],
    [-111.05, 44.48], [-113.00, 44.50], [-114.50, 46.50], [-116.05, 47.50],
    [-116.05, 49.00],
  ]],
  CA: [[
    [-124.21, 42.00], [-120.00, 42.00], [-120.00, 39.00], [-114.63, 35.00],
    [-114.13, 34.25], [-114.72, 32.72], [-117.13, 32.53], [-118.50, 33.75],
    [-120.60, 34.45], [-121.90, 36.60], [-122.52, 37.78], [-124.42, 40.44],
    [-124.21, 42.00],
  ]],
  NV: [[
    [-120.00, 42.00], [-114.05, 42.00], [-114.05, 36.15], [-114.63, 35.00],
    [-120.00, 39.00], [-120.00, 42.00],
  ]],
  LA: [[
    [-94.04, 33.02], [-91.17, 33.02], [-91.10, 32.35], [-91.50, 31.00],
    [-89.84, 31.00], [-89.52, 30.18], [-88.85, 29.00], [-90.20, 29.05],
    [-93.93, 29.69], [-93.70, 30.10], [-94.04, 31.99], [-94.04, 33.02],
  ]],
  MI: [
    // Lower Peninsula
    [
      [-86.80, 41.76], [-84.80, 41.70], [-83.45, 41.73], [-82.88, 42.33],
      [-82.42, 42.98], [-82.65, 44.00], [-83.50, 45.65], [-84.72, 45.78],
      [-85.80, 45.20], [-86.45, 44.00], [-86.50, 42.10], [-86.80, 41.76],
    ],
    // Upper Peninsula
    [
      [-90.42, 46.57], [-88.40, 47.45], [-87.20, 46.50], [-84.15, 46.50],
      [-83.55, 45.95], [-85.50, 46.08], [-87.60, 45.10], [-89.10, 46.05],
      [-90.15, 46.30], [-90.42, 46.57],
    ],
  ],
  CT: [[
    [-73.49, 42.03], [-71.80, 42.03], [-71.86, 41.32], [-73.65, 40.98],
    [-73.73, 41.10], [-73.49, 42.03],
  ]],
  NY: [[
    [-79.76, 42.00], [-79.76, 42.26], [-78.90, 42.90], [-79.06, 43.26],
    [-76.15, 43.95], [-74.72, 45.01], [-73.34, 45.01], [-73.25, 43.55],
    [-73.50, 42.05], [-73.73, 41.00], [-71.85, 41.08], [-73.95, 40.54],
    [-74.25, 40.50], [-74.02, 40.70], [-73.90, 40.99], [-74.69, 41.36],
    [-75.36, 42.00], [-79.76, 42.00],
  ]],
  NJ: [[
    [-74.69, 41.36], [-73.90, 40.99], [-74.02, 40.70], [-74.26, 40.48],
    [-73.98, 40.45], [-74.12, 39.80], [-74.92, 38.93], [-75.56, 39.65],
    [-75.13, 39.88], [-75.125, 39.95], [-74.98, 40.06], [-74.76, 40.22],
    [-75.15, 40.70], [-74.88, 41.35], [-74.69, 41.36],
  ]],
  DE: [[
    [-75.79, 39.72], [-75.45, 39.84], [-75.56, 39.65], [-75.05, 38.45],
    [-75.70, 38.45], [-75.79, 39.72],
  ]],
  MD: [[
    [-79.48, 39.72], [-75.79, 39.72], [-75.70, 38.45], [-75.05, 38.45],
    [-75.24, 38.02], [-75.65, 37.98], [-76.33, 38.04], [-77.04, 38.80],
    [-77.25, 39.00], [-77.74, 39.32], [-78.40, 39.65], [-79.48, 39.20],
    [-79.48, 39.72],
  ]],
  WV: [[
    [-80.52, 40.64], [-80.52, 39.72], [-79.48, 39.72], [-79.48, 39.20],
    [-77.74, 39.32], [-78.45, 38.90], [-79.80, 37.95], [-81.20, 37.23],
    [-82.62, 37.55], [-82.58, 38.42], [-82.10, 38.98], [-81.55, 39.28],
    [-80.80, 39.72], [-80.52, 40.64],
  ]],
  MN: [[
    [-97.23, 49.00], [-95.15, 49.38], [-94.88, 48.80], [-92.00, 48.12],
    [-89.50, 48.02], [-92.10, 46.78], [-92.29, 46.07], [-92.88, 45.40],
    [-92.76, 44.75], [-91.22, 43.50], [-96.45, 43.50], [-96.45, 45.29],
    [-96.60, 46.28], [-96.76, 46.88], [-97.13, 48.00], [-97.23, 49.00],
  ]],
  IN: [[
    [-87.53, 41.76], [-84.80, 41.76], [-84.82, 39.10], [-85.42, 38.73],
    [-85.85, 38.28], [-86.60, 37.93], [-87.52, 37.90], [-88.09, 37.79],
    [-87.64, 38.75], [-87.53, 39.50], [-87.53, 41.76],
  ]],
  ME: [[
    [-71.08, 45.30], [-70.25, 45.80], [-69.22, 47.45], [-67.80, 47.00],
    [-66.95, 44.82], [-68.20, 44.30], [-69.85, 43.75], [-70.70, 43.07],
    [-70.98, 43.70], [-71.08, 45.30],
  ]],
  OK: [[
    [-103.00, 37.00], [-94.62, 37.00], [-94.43, 33.64], [-95.95, 33.88],
    [-97.15, 33.74], [-98.55, 34.15], [-100.00, 34.56], [-100.00, 36.50],
    [-103.00, 36.50], [-103.00, 37.00],
  ]],
  TN: [[
    [-90.31, 35.00], [-89.40, 36.50], [-88.06, 36.68], [-81.65, 36.61],
    [-83.10, 35.75], [-84.32, 34.99], [-88.20, 34.99], [-90.31, 35.00],
  ]],
};

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function isInUnitedStatesCoords(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  // Alaska
  if (lat >= 51.2 && lat <= 71.5 && lng >= -179.9 && lng <= -130.0) return true;
  // Hawaii
  if (lat >= 18.8 && lat <= 22.4 && lng >= -160.5 && lng <= -154.7) return true;
  // Continental US
  return pointInRing(lng, lat, US_MAINLAND_RING);
}

/**
 * Resolves GPS/device coordinates to restricted-state polygon match + US extent check.
 * Only restricted-state polygons are enumerated; coordinates inside other US bounds resolve as eligible US.
 */
export function lookupGeoFromCoords(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) {
    return { valid: false, inUs: null, state: null, country: null };
  }
  for (const [code, rings] of Object.entries(BLOCKED_STATE_POLYGONS)) {
    for (const ring of rings) {
      if (pointInRing(nLng, nLat, ring)) {
        return { valid: true, inUs: true, state: code, country: 'US' };
      }
    }
  }
  const inUs = isInUnitedStatesCoords(nLat, nLng);
  return { valid: true, inUs, state: null, country: inUs ? 'US' : 'NON_US' };
}

/**
 * Extracts normalized edge geo data from Worker `request.cf` (`ctxGeo`) or trusted proxy headers.
 * Untrusted client headers are ignored unless `trustProxy` is enabled.
 */
export function extractEdgeGeo({ ctxGeo = null, headers = {}, trustProxy = false } = {}) {
  if (ctxGeo && typeof ctxGeo === 'object') {
    const country = ctxGeo.country ? String(ctxGeo.country).trim().toUpperCase() : null;
    const state = ctxGeo.state || ctxGeo.regionCode ? String(ctxGeo.state || ctxGeo.regionCode).trim().toUpperCase() : null;
    return {
      source: ctxGeo.source || 'cloudflare_edge',
      country,
      state,
      region: ctxGeo.region ? String(ctxGeo.region) : null,
      city: ctxGeo.city ? String(ctxGeo.city) : null,
    };
  }
  if (trustProxy && headers && typeof headers === 'object') {
    const hCountry = headers['cf-ipcountry'];
    const hState = headers['cf-region-code'] || headers['x-vercel-ip-country-region'];
    if (hCountry || hState) {
      return {
        source: 'proxy_edge',
        country: hCountry ? String(hCountry).trim().toUpperCase() : null,
        state: hState ? String(hState).trim().toUpperCase() : null,
        region: headers['cf-region'] ? String(headers['cf-region']) : null,
        city: headers['cf-ipcity'] ? String(headers['cf-ipcity']) : null,
      };
    }
  }
  return { source: 'none', country: null, state: null, region: null, city: null };
}

export function formatJurisdictionLabel(state, country) {
  if (state) {
    const name = RESTRICTED_STATE_NAMES[state];
    return name ? `${name} (${state})` : state;
  }
  if (country && country !== 'US') return `outside the United States (${country})`;
  return 'a restricted jurisdiction';
}

/**
 * Evaluates whether promotional SC mode is permitted for the combination of:
 *   1. Account state of residence (`user.state`)
 *   2. Network / Cloudflare Edge GeoIP (`edgeGeo`)
 *   3. Device GPS sensor (`deviceGeo`, if provided and verified for the session)
 *
 * Gold Coins (GC) social play remains permitted regardless of jurisdiction.
 */
export function evaluateGeoEligibility({
  user = null,
  edgeGeo = null,
  deviceGeo = null,
  blockedStates = [],
  entertainmentOnly = false,
  scPlayEnabled = true,
} = {}) {
  const blocked = Array.isArray(blockedStates) ? blockedStates.map((s) => String(s).toUpperCase()) : [];

  const acctState = user?.state ? String(user.state).toUpperCase() : null;
  const edgeCountry = edgeGeo?.country ? String(edgeGeo.country).toUpperCase() : null;
  const edgeState = edgeGeo?.state ? String(edgeGeo.state).toUpperCase() : null;
  const gpsState = deviceGeo?.state ? String(deviceGeo.state).toUpperCase() : null;
  const gpsCountry = deviceGeo?.country ? String(deviceGeo.country).toUpperCase() : null;
  const gpsInUs = typeof deviceGeo?.inUs === 'boolean' ? deviceGeo.inUs : null;

  const detectedState = gpsState || edgeState || acctState || null;
  const detectedCountry = gpsCountry || edgeCountry || (acctState ? 'US' : null);

  if (entertainmentOnly) {
    return {
      scAllowed: false,
      gcAllowed: true,
      blocked: true,
      reason: 'ENTERTAINMENT_ONLY',
      source: 'policy',
      state: detectedState,
      country: detectedCountry,
      edgeState,
      edgeCountry,
      deviceState: gpsState,
      deviceInUs: gpsInUs,
      accountState: acctState,
      message: 'Entertainment-only Gold Coins mode is active.',
    };
  }
  if (!scPlayEnabled) {
    return {
      scAllowed: false,
      gcAllowed: true,
      blocked: true,
      reason: 'SC_PLAY_DISABLED',
      source: 'policy',
      state: detectedState,
      country: detectedCountry,
      edgeState,
      edgeCountry,
      deviceState: gpsState,
      deviceInUs: gpsInUs,
      accountState: acctState,
      message: 'Sweeps Coin play is currently disabled by server policy.',
    };
  }

  // 1. Device GPS sensor check (strongest physical-location signal)
  if (deviceGeo) {
    if (gpsState && blocked.includes(gpsState)) {
      const label = formatJurisdictionLabel(gpsState, 'US');
      return {
        scAllowed: false,
        gcAllowed: true,
        blocked: true,
        reason: 'GEO_SENSOR_RESTRICTED',
        source: 'device_gps',
        state: gpsState,
        country: 'US',
        edgeState,
        edgeCountry,
        deviceState: gpsState,
        deviceInUs: true,
        accountState: acctState,
        message: `Sweeps Coin (SC) mode is unavailable in ${label} (GPS sensor). Social Gold Coins (GC) play remains open!`,
      };
    }
    if (gpsInUs === false || (gpsCountry && gpsCountry !== 'US')) {
      return {
        scAllowed: false,
        gcAllowed: true,
        blocked: true,
        reason: 'GEO_SENSOR_RESTRICTED',
        source: 'device_gps',
        state: null,
        country: gpsCountry || 'NON_US',
        edgeState,
        edgeCountry,
        deviceState: null,
        deviceInUs: false,
        accountState: acctState,
        message: 'Sweeps Coin (SC) mode is available in eligible US states only. Social Gold Coins (GC) play remains open!',
      };
    }
  }

  // 2. Cloudflare Edge GeoIP check (automatic on every network request)
  if (edgeCountry && edgeCountry !== 'US' && edgeCountry !== 'XX' && edgeCountry !== 'T1') {
    const label = formatJurisdictionLabel(null, edgeCountry);
    return {
      scAllowed: false,
      gcAllowed: true,
      blocked: true,
      reason: 'GEO_EDGE_RESTRICTED',
      source: edgeGeo?.source || 'cloudflare_edge',
      state: null,
      country: edgeCountry,
      edgeState,
      edgeCountry,
      deviceState: gpsState,
      deviceInUs: gpsInUs,
      accountState: acctState,
      message: `Sweeps Coin (SC) mode is restricted ${label}. Social Gold Coins (GC) play remains open!`,
    };
  }
  if (edgeState && blocked.includes(edgeState) && (!edgeCountry || edgeCountry === 'US')) {
    const label = formatJurisdictionLabel(edgeState, 'US');
    return {
      scAllowed: false,
      gcAllowed: true,
      blocked: true,
      reason: 'GEO_EDGE_RESTRICTED',
      source: edgeGeo?.source || 'cloudflare_edge',
      state: edgeState,
      country: 'US',
      edgeState,
      edgeCountry,
      deviceState: gpsState,
      deviceInUs: gpsInUs,
      accountState: acctState,
      message: `Sweeps Coin (SC) mode is unavailable in ${label}. Social Gold Coins (GC) play remains open!`,
    };
  }

  // 3. Account residence state check (only applies to PLAYER role)
  if (user?.role === 'PLAYER' && acctState && blocked.includes(acctState)) {
    const label = formatJurisdictionLabel(acctState, 'US');
    return {
      scAllowed: false,
      gcAllowed: true,
      blocked: true,
      reason: 'ACCOUNT_STATE_RESTRICTED',
      source: 'account_state',
      state: acctState,
      country: 'US',
      edgeState,
      edgeCountry,
      deviceState: gpsState,
      deviceInUs: gpsInUs,
      accountState: acctState,
      message: `Sweeps Coin (SC) mode is unavailable for accounts registered in ${label}. Social Gold Coins (GC) play remains open!`,
    };
  }

  return {
    scAllowed: true,
    gcAllowed: true,
    blocked: false,
    reason: null,
    source: deviceGeo ? 'device_gps' : edgeState || edgeCountry ? (edgeGeo?.source || 'cloudflare_edge') : 'account_state',
    state: detectedState,
    country: detectedCountry,
    edgeState,
    edgeCountry,
    deviceState: gpsState,
    deviceInUs: gpsInUs,
    accountState: acctState,
    message: null,
  };
}
