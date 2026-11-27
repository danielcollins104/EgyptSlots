import { loadConfig } from './config.js';
import { Ledger, AuditLog } from './ledger.js';
import { Accounts } from './accounts.js';
import { PaymentService } from './payments.js';
import { CryptoGateway } from './crypto.js';
import { RedemptionService } from './redemptions.js';
import { SpinService } from './spin.js';
import { MissionsService } from './missionsService.js';
import { AdminService } from './admin.js';
import { createSquareCatalog } from './squareCatalog.js';
import { createNowPaymentsPayouts } from './nowpayments.js';
import { GoogleIdTokenVerifier } from './googleAuth.js';

/**
 * Runtime-agnostic composition root for the server-authoritative finance backend.
 * Works identically on Node (`Db` from `node:sqlite`) and Cloudflare Durable Objects (`DurableObjectDb`).
 * Zero `node:sqlite` or `node:fs` imports so Workers bundles stay pure and small.
 */
export function createFinanceWithDb({ db, env = {}, config: configOverrides = {}, fetchImpl, rpcFactory }) {
  const config = loadConfig(env, configOverrides);
  const ledger = new Ledger(db, config.ledgerSecret);
  const audit = new AuditLog(db, config.ledgerSecret);
  const accounts = new Accounts({ db, ledger, audit, config });
  const payments = new PaymentService({ db, ledger, audit, accounts, config, fetchImpl });
  const gateway = new CryptoGateway({ db, payments, audit, config, rpcFactory });
  const nowpaymentsPayouts = createNowPaymentsPayouts({ config, fetchImpl });
  const redemptions = new RedemptionService({ db, ledger, audit, accounts, config, gateway, nowpaymentsPayouts });
  const missions = new MissionsService({ db, ledger, accounts, audit, config });
  const spins = new SpinService({ db, ledger, accounts, audit, missions, config });
  const squareCatalog = createSquareCatalog({ config, fetchImpl, audit });
  const admin = new AdminService({ db, ledger, audit, accounts, payments, redemptions, gateway, config, squareCatalog, nowpaymentsPayouts });
  const google = new GoogleIdTokenVerifier({
    clientIds: [...(config.google?.clientIds || []), ...(config.google?.iosClientId ? [config.google.iosClientId] : [])],
    iosClientId: config.google?.iosClientId || null,
    fetchImpl,
  });
  return { config, db, ledger, audit, accounts, payments, gateway, redemptions, missions, spins, admin, squareCatalog, nowpaymentsPayouts, google };
}
