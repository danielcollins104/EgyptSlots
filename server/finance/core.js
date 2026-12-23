import { loadConfig } from './config.js';
import { Ledger, AuditLog } from './ledger.js';
import { Accounts } from './accounts.js';
import { PaymentService } from './payments.js';
import { CryptoGateway } from './crypto.js';
import { RedemptionService } from './redemptions.js';
import { SpinService } from './spin.js';
import { JackpotService } from './jackpotService.js';
import { MissionsService } from './missionsService.js';
import { AdminService } from './admin.js';
import { createNowPaymentsPayouts } from './nowpayments.js';
import { GoogleIdTokenVerifier } from './googleAuth.js';
import { PasskeyAuthService } from './passkeyAuth.js';
import { EmbeddedWalletService } from './embeddedWallet.js';
import { OnOffRampService } from './onOffRamp.js';
import { CryptoCheckoutService } from './cryptoCheckout.js';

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
  const embeddedWallet = new EmbeddedWalletService({ db, audit, accounts, config, fetchImpl });
  const onOffRamp = new OnOffRampService({ db, audit, accounts, embeddedWallet, config, fetchImpl });
  const cryptoCheckout = new CryptoCheckoutService({ db, ledger, audit, accounts, payments, embeddedWallet, onOffRamp, config });
  const nowpaymentsPayouts = createNowPaymentsPayouts({ config, fetchImpl });
  const redemptions = new RedemptionService({ db, ledger, audit, accounts, config, gateway, nowpaymentsPayouts, embeddedWallet });
  const missions = new MissionsService({ db, ledger, accounts, audit, config });
  const jackpots = new JackpotService({ db, ledger, audit, config });
  const spins = new SpinService({ db, ledger, accounts, audit, missions, jackpots, config });
  const admin = new AdminService({ db, ledger, audit, accounts, payments, redemptions, gateway, config, nowpaymentsPayouts, embeddedWallet, onOffRamp });
  const google = new GoogleIdTokenVerifier({
    clientIds: [...(config.google?.clientIds || []), ...(config.google?.iosClientId ? [config.google.iosClientId] : [])],
    iosClientId: config.google?.iosClientId || null,
    fetchImpl,
  });
  const passkeys = new PasskeyAuthService({ db, accounts, audit, config });
  return {
    config, db, ledger, audit, accounts, payments, gateway, embeddedWallet, onOffRamp, cryptoCheckout,
    redemptions, missions, jackpots, spins, admin, nowpaymentsPayouts, google, passkeys,
  };
}
