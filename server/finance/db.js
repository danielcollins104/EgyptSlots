import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './schema.js';

/**
 * Thin synchronous SQLite wrapper for Node.js.
 *
 * All money-moving code runs inside `tx()` (BEGIN IMMEDIATE) and must be
 * synchronous: network calls happen BEFORE or AFTER a transaction, never inside.
 * That makes every wallet mutation atomic and serialised, even across processes.
 */
export class Db {
  constructor(file = ':memory:') {
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    }
    this.sql = new DatabaseSync(file);
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.depth = 0;
    this.sql.exec(SCHEMA);
    if (file !== ':memory:') {
      try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
    }
  }

  run(sql, ...params) {
    return this.sql.prepare(sql).run(...params);
  }
  get(sql, ...params) {
    return this.sql.prepare(sql).get(...params);
  }
  all(sql, ...params) {
    return this.sql.prepare(sql).all(...params);
  }
  get inTx() {
    return this.depth > 0;
  }

  /** Runs fn atomically. Nested calls use savepoints. Throwing rolls back. */
  tx(fn) {
    if (this.depth === 0) {
      this.sql.exec('BEGIN IMMEDIATE');
      this.depth = 1;
      try {
        const out = fn();
        this.sql.exec('COMMIT');
        return out;
      } catch (e) {
        try { this.sql.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw e;
      } finally {
        this.depth = 0;
      }
    }
    const sp = `sp_${this.depth++}`;
    this.sql.exec(`SAVEPOINT ${sp}`);
    try {
      const out = fn();
      this.sql.exec(`RELEASE ${sp}`);
      return out;
    } catch (e) {
      this.sql.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw e;
    } finally {
      this.depth--;
    }
  }

  close() {
    this.sql.close();
  }
}
