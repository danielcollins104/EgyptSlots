import crypto from 'node:crypto';
import { SWEEPSTAKES_CONFIG } from '../../src/config/sweepstakesConfig.js';
import { FIRST_PURCHASE_WELCOME_PACKAGE } from './payments.js';

/** Every purchasable Gold Coin package from the single server-side source of truth. */
export const allPackages = () => [
  FIRST_PURCHASE_WELCOME_PACKAGE,
  ...(SWEEPSTAKES_CONFIG.storePackages || []),
  ...(SWEEPSTAKES_CONFIG.featuredRoyalPackage ? [SWEEPSTAKES_CONFIG.featuredRoyalPackage] : []),
  ...(SWEEPSTAKES_CONFIG.highRollerPackages || []),
  ...(SWEEPSTAKES_CONFIG.rescuePackages || []),
];

const ensureCatalogTable = (db) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS square_catalog_items (
      package_id TEXT PRIMARY KEY,
      catalog_item_id TEXT NOT NULL,
      variation_id TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 0,
      variation_version INTEGER NOT NULL DEFAULT 0,
      price_cents INTEGER NOT NULL,
      synced_at TEXT NOT NULL
    );
  `);
};

/**
 * Square Catalog sync. Creates or updates one Catalog ITEM (+ one FIXED-price ITEM_VARIATION)
 * per Gold Coin package. Mapping (package_id -> catalog ids) is persisted in square_catalog_items
 * so re-runs UPDATE in place and never create duplicates.
 */
export function createSquareCatalog({ config, fetchImpl = globalThis.fetch, audit = null, packages = null }) {
  const c = config.providers?.square || {};
  const base =
    c.environment === 'production'
      ? 'https://connect.squareup.com'
      : 'https://connect.squareupsandbox.com';
  const headers = () => ({
    Authorization: `Bearer ${c.accessToken}`,
    'Content-Type': 'application/json',
    'Square-Version': c.apiVersion || '2025-01-23',
  });
  const api = async (method, path, body) => {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: headers(),
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(`Square catalog request failed (${res.status}): ${json?.errors?.[0]?.detail || 'Unknown error'}`);
      e.details = json.errors;
      throw e;
    }
    return json;
  };

  return {
    configured: Boolean(c.accessToken && c.locationId),

    buildObjects(stored = new Map(), list = packages || allPackages()) {
      return list.map((pkg) => {
        const s = stored.get(pkg.id);
        const priceCents = Math.round(pkg.priceUsd * 100);
        const gcFormatted = Number(pkg.goldCoins).toLocaleString('en-US');
        const displayName = `${pkg.tierTitle || pkg.id} Gold Coin Pack (${gcFormatted} GC)`;
        return {
          type: 'ITEM',
          id: s ? s.catalog_item_id : `#${pkg.id}`,
          ...(s ? { version: s.version } : {}),
          present_at_all_locations: true,
          item_data: {
            name: displayName.slice(0, 255),
            product_type: 'DIGITAL',
            description: `${gcFormatted} Gold Coins for social play in Pharaoh's Chakra Dynasty. Gold Coins are virtual digital entertainment items with no cash value and cannot be redeemed.`.slice(
              0,
              1024
            ),
            variations: [
              {
                type: 'ITEM_VARIATION',
                id: s ? s.variation_id : `#${pkg.id}_var`,
                ...(s ? { version: s.variation_version } : {}),
                item_variation_data: {
                  ...(s ? {} : { item_id: `#${pkg.id}` }),
                  sku: pkg.id,
                  name: 'Standard',
                  pricing_type: 'FIXED_PRICING',
                  price_money: { amount: priceCents, currency: 'USD' },
                },
              },
            ],
          },
        };
      });
    },

    async sync(db, { dryRun = false } = {}) {
      const list = packages || allPackages();
      if (dryRun) {
        return {
          dryRun: true,
          environment: c.environment || 'sandbox',
          count: list.length,
          packages: list.map((p) => ({
            id: p.id,
            name: `${p.tierTitle || p.id} Gold Coin Pack (${Number(p.goldCoins).toLocaleString('en-US')} GC)`,
            priceUsd: p.priceUsd,
            goldCoins: p.goldCoins,
          })),
        };
      }
      if (!this.configured) {
        throw new Error('Square catalog sync requires SQUARE_ACCESS_TOKEN and SQUARE_LOCATION_ID in .env');
      }
      ensureCatalogTable(db);
      const stored = new Map(db.all('SELECT * FROM square_catalog_items').map((r) => [r.package_id, r]));

      // Refresh current versions for previously-synced items so updates never version-conflict.
      const known = list.filter((p) => stored.has(p.id));
      if (known.length) {
        const got = await api('POST', '/v2/catalog/batch-retrieve', {
          object_ids: known.map((p) => stored.get(p.id).catalog_item_id),
        });
        for (const obj of got.objects || []) {
          const pkg = known.find((p) => stored.get(p.id).catalog_item_id === obj.id);
          if (!pkg) continue;
          const variation = (obj.item_data?.variations || []).find(
            (v) => v.id === stored.get(pkg.id).variation_id
          );
          db.run(
            'UPDATE square_catalog_items SET version = ?, variation_version = ? WHERE package_id = ?',
            obj.version ?? 0,
            variation?.version ?? 0,
            pkg.id
          );
          stored.get(pkg.id).version = obj.version ?? 0;
          stored.get(pkg.id).variation_version = variation?.version ?? 0;
        }
      }

      const objects = this.buildObjects(stored, list);
      const res = await api('POST', '/v2/catalog/batch-upsert', {
        idempotency_key: crypto.randomUUID(),
        batches: [{ objects }],
      });
      const idMap = new Map((res.id_mappings || []).map((m) => [m.client_object_id, m.object_id]));
      const now = new Date().toISOString();
      const synced = [];
      for (const pkg of list) {
        const s = stored.get(pkg.id);
        const itemId = s ? s.catalog_item_id : idMap.get(`#${pkg.id}`);
        const varId = s ? s.variation_id : idMap.get(`#${pkg.id}_var`);
        if (!itemId || !varId) {
          throw new Error(`Square did not return catalog object ids for ${pkg.id}`);
        }
        db.run(
          `INSERT INTO square_catalog_items (package_id, catalog_item_id, variation_id, version, variation_version, price_cents, synced_at)
           VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(package_id) DO UPDATE SET catalog_item_id=excluded.catalog_item_id, variation_id=excluded.variation_id,
             price_cents=excluded.price_cents, synced_at=excluded.synced_at`,
          pkg.id,
          itemId,
          varId,
          s ? s.version : 0,
          s ? s.variation_version : 0,
          Math.round(pkg.priceUsd * 100),
          now
        );
        synced.push({ id: pkg.id, itemId, variationId: varId, priceUsd: pkg.priceUsd });
      }
      audit?.record({
        action: 'SQUARE_CATALOG_SYNC',
        targetType: 'provider',
        targetId: 'square',
        details: { count: synced.length, packages: synced.map((x) => x.id) },
      });
      return { synced, count: synced.length, at: now };
    },
  };
}
