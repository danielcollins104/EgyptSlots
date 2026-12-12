import { CRYPTO_NETWORKS } from './config.js';
import { isValidEvmAddress } from './keccak.js';
import { bad, conflict } from './ledger.js';
import { getNowPaymentsAsset, isValidNowPaymentsAddress, normalizeNowPaymentsAddress } from './nowpayments.js';
import { EMBEDDED_CRYPTO_ASSETS, getEmbeddedAsset } from './embeddedWallet.js';

const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Provider-independent payout adapter registry.
 * Any disbursement provider (NOWPayments, direct on-chain EVM, embedded wallet + licensed off-ramp,
 * or a future approved fiat disbursement partner) plugs into this contract without touching wallet,
 * ledger, or risk-review logic. Unconfigured adapters report `configured: false` and fail closed.
 */
export function createPayoutAdapterRegistry({ config, nowpaymentsPayouts = null, gateway = null, embeddedWallet = null }) {
  const adapters = new Map();

  adapters.set('embedded_wallet', {
    id: 'embedded_wallet',
    label: 'My Casino Wallet (1-Click + Bank/Card Off-Ramp)',
    get enabled() {
      return Boolean(
        embeddedWallet?.enabled &&
        (config.redemptions.enabledMethods.includes('embedded_wallet') || config.redemptions.enabledMethods.includes('crypto'))
      );
    },
    get configured() {
      return Boolean(embeddedWallet?.enabled);
    },
    validateDestination({ asset, token, address }) {
      const a = getEmbeddedAsset(asset || token || embeddedWallet?.defaultAsset || 'usdc_base');
      if (!a || !embeddedWallet?.enabledAssets?.includes(a.id)) {
        throw bad('UNSUPPORTED_ASSET', 'Unsupported embedded wallet payout asset.');
      }
      if (!address || String(address).trim().length < 16) {
        throw bad('INVALID_DESTINATION', 'Invalid embedded wallet address.');
      }
      return {
        network: a.network,
        token: a.id,
        address: String(address).trim(),
        tokenContract: '',
      };
    },
    options() {
      return this.enabled && embeddedWallet
        ? embeddedWallet.enabledAssets.map((id) => {
            const a = EMBEDDED_CRYPTO_ASSETS[id];
            return { asset: a.id, symbol: a.symbol, label: a.label, network: a.network, networkLabel: a.networkLabel, icon: a.icon };
          })
        : [];
    },
  });

  adapters.set('nowpayments', {
    id: 'nowpayments',
    label: 'Cryptocurrency / Cash App Bitcoin (NOWPayments)',
    get enabled() {
      return Boolean(
        config.redemptions.enabledMethods.includes('nowpayments') &&
        nowpaymentsPayouts?.enabled
      );
    },
    get configured() {
      return Boolean(nowpaymentsPayouts?.configured);
    },
    validateDestination({ currency, token, address }) {
      const ticker = String(currency || token || '').trim().toLowerCase();
      const asset = getNowPaymentsAsset(ticker);
      if (!asset || !nowpaymentsPayouts?.currencies?.includes(ticker)) {
        throw bad('UNSUPPORTED_ASSET', 'Unsupported payout cryptocurrency.');
      }
      if (!isValidNowPaymentsAddress(ticker, address, { treasuryAddress: config.crypto.treasuryAddress })) {
        throw bad('INVALID_DESTINATION', 'Invalid wallet address for selected cryptocurrency.');
      }
      return {
        network: asset.network,
        token: ticker.toUpperCase(),
        address: normalizeNowPaymentsAddress(ticker, address),
        tokenContract: '',
      };
    },
    options() {
      return this.enabled && nowpaymentsPayouts ? nowpaymentsPayouts.currencyOptions() : [];
    },
  });

  adapters.set('crypto', {
    id: 'crypto',
    label: 'Direct On-Chain Stablecoin (USDC / USDT)',
    get enabled() {
      return Boolean(config.redemptions.enabledMethods.includes('crypto'));
    },
    get configured() {
      return Boolean(gateway?.enabled);
    },
    validateDestination({ network, token, address }) {
      const net = CRYPTO_NETWORKS[network];
      const tokUpper = String(token || '').toUpperCase();
      if (!net || !net.tokens[tokUpper]) throw bad('UNSUPPORTED_ASSET', 'Unsupported network or token.');
      if (!isValidEvmAddress(address) || String(address).toLowerCase() === ZERO) {
        throw bad('INVALID_DESTINATION', 'Invalid wallet address (checksum or format error).');
      }
      const treasury = config.crypto.treasuryAddress;
      if (treasury && String(address).toLowerCase() === treasury.toLowerCase()) {
        throw bad('INVALID_DESTINATION', 'Destination cannot be the casino wallet.');
      }
      if (Object.values(net.tokens).some((t) => t.contract.toLowerCase() === String(address).toLowerCase())) {
        throw bad('INVALID_DESTINATION', 'Destination cannot be a token contract.');
      }
      return {
        network,
        token: tokUpper,
        address: String(address).toLowerCase(),
        tokenContract: net.tokens[tokUpper].contract.toLowerCase(),
      };
    },
    options() {
      return this.enabled
        ? Object.entries(CRYPTO_NETWORKS).flatMap(([n, v]) => Object.keys(v.tokens).map((t) => ({ network: n, token: t })))
        : [];
    },
  });

  // Fail-closed placeholder interface for future licensed fiat/ACH/Cash App disbursement partners
  // (e.g., PayNearMe Push-to-Debit, Trustly, or an authorized licensed gaming disbursement partner).
  // Cash App Pay does NOT support outgoing merchant prize disbursements directly.
  adapters.set('direct_disbursement', {
    id: 'direct_disbursement',
    label: 'Direct Bank / Authorized Cash App Disbursement (Requires Licensed Partner)',
    enabled: false,
    configured: false,
    validateDestination() {
      throw bad(
        'METHOD_DISABLED',
        'Direct fiat/Cash App disbursements require a contracted licensed gaming payout provider. Use Cash App Bitcoin (BTC via NOWPayments) when enabled.'
      );
    },
    async dispatch() {
      throw conflict('PROVIDER_UNAVAILABLE', 'No direct fiat disbursement provider is configured.');
    },
    options() {
      return [];
    },
  });

  return adapters;
}
