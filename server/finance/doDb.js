import { SCHEMA } from './schema.js';

/**
 * Cloudflare Durable Objects SQLite adapter implementing the exact synchronous `Db`
 * interface (`run`, `get`, `all`, `tx`, `inTx`) expected by `server/finance/*`.
 *
 * Uses `ctx.storage.sql` and `ctx.storage.transactionSync()` — never issues raw
 * `BEGIN`/`COMMIT`/`SAVEPOINT` SQL (prohibited by Durable Objects SQLite).
 */
export class DurableObjectDb {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.depth = 0;
    try {
      this.sql.exec('PRAGMA foreign_keys = ON;');
    } catch {
      // Some runtimes enforce foreign keys automatically or disallow toggling PRAGMA.
    }
    this.sql.exec(SCHEMA);
  }

  run(query, ...params) {
    const cursor = this.sql.exec(query, ...params);
    // Drain cursor if needed, then query SQLite's exact row-change count (rowsWritten includes index writes).
    let changes = null;
    try {
      const cRow = this.sql.exec('SELECT changes() AS c').toArray()[0];
      if (cRow && typeof cRow.c === 'number') changes = cRow.c;
    } catch {
      // Fallback to cursor rowsWritten if changes() is unavailable
    }
    if (changes === null) {
      changes = cursor.rowsWritten > 0 ? 1 : 0;
    }
    return { changes };
  }

  get(query, ...params) {
    const rows = this.sql.exec(query, ...params).toArray();
    return rows.length > 0 ? rows[0] : undefined;
  }

  all(query, ...params) {
    return this.sql.exec(query, ...params).toArray();
  }

  get inTx() {
    return this.depth > 0;
  }

  /** Runs fn synchronously inside an atomic Durable Object SQLite transaction. */
  tx(fn) {
    if (this.depth === 0) {
      return this.storage.transactionSync(() => {
        this.depth = 1;
        try {
          return fn();
        } finally {
          this.depth = 0;
        }
      });
    }
    // Nested tx() joins the enclosing transactionSync; throwing rolls back the entire transaction.
    this.depth++;
    try {
      return fn();
    } finally {
      this.depth--;
    }
  }

  close() {
    // Lifecycle managed by Cloudflare Durable Objects runtime.
  }
}
