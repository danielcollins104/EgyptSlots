// Sync all Egypt Slots Gold Coin packages into your Square Catalog.
// Usage:
//   npm run square:sync             # live/sandbox upsert using SQUARE_* vars in .env
//   npm run square:sync -- --dry-run # preview all 13 packages without calling Square
import { createFinance } from '../server/finance/index.js';
import { createSquareCatalog } from '../server/finance/squareCatalog.js';

const dryRun = process.argv.includes('--dry-run');
const f = createFinance();
try {
  const catalog = createSquareCatalog({ config: f.config, audit: f.audit });
  const res = await catalog.sync(f.db, { dryRun });
  if (dryRun) {
    console.log(`[square:sync] DRY RUN — ${res.count} packages ready (${res.environment}):`);
    for (const p of res.packages) {
      console.log(`  • ${p.id.padEnd(18)} $${p.priceUsd.toFixed(2).padStart(8)}  ${p.name}`);
    }
  } else {
    console.log(
      `[square:sync] ${res.count} packages synced to Square (${f.config.providers.square.environment}) at ${res.at}`
    );
    for (const p of res.synced) {
      console.log(`  ✔ ${p.id.padEnd(18)} $${p.priceUsd.toFixed(2).padStart(8)}  item=${p.itemId}`);
    }
  }
} finally {
  f.db.close();
}
