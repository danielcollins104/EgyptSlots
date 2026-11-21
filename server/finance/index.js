import { loadConfig } from './config.js';
import { Db } from './db.js';
import { createFinanceWithDb } from './core.js';

/**
 * Node.js composition root for the server-authoritative finance backend.
 * @param {object} [opts] { env, config (overrides), dbFile, fetchImpl, rpcFactory }
 */
export function createFinance(opts = {}) {
  const env = opts.env || process.env;
  const overrides = opts.config || {};
  const preview = loadConfig(env, overrides);
  const db = new Db(opts.dbFile ?? preview.dbPath);
  return createFinanceWithDb({ db, env, config: overrides, fetchImpl: opts.fetchImpl, rpcFactory: opts.rpcFactory });
}
