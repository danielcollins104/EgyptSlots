import { loadMoonPay } from '@moonpay/moonpay-js';
import { api } from './cashierApi';

const DEFAULT_SANDBOX_API_KEY = 'pk_test_XfTcIFQNmtEVRsXIg5ztpyx0aKy0PMmD';

/**
 * Extracts MoonPay query parameters from a server-generated session URL
 * (omitting the server URL's `signature` because the Web SDK generates its own
 * canonical query string via `generateUrlForSigning()`).
 */
function extractParamsFromSessionUrl(sessionUrl) {
  if (!sessionUrl) return { environment: null, params: {} };
  try {
    const parsed = new URL(sessionUrl);
    const environment = parsed.hostname.includes('sandbox') ? 'sandbox' : 'production';
    const params = {};
    for (const [k, v] of parsed.searchParams.entries()) {
      if (k === 'signature') continue;
      params[k] = v;
    }
    return { environment, params };
  } catch {
    return { environment: null, params: {} };
  }
}

/**
 * Launches the official MoonPay Web SDK Overlay (`variant: 'overlay'`) for checkout.
 *
 * - Loads `@moonpay/moonpay-js` via `loadMoonPay()`
 * - Uses server-issued order params (walletAddress, exact USD amount, externalTransactionId,
 *   paymentMethod, apiKey, environment) with safe sandbox defaults (`defaultCurrencyCode: 'eth'`)
 * - Signs `moonPaySdk.generateUrlForSigning()` server-side via `/api/onramp/moonpay/sign`
 *   when signing is required (walletAddress / externalTransactionId present)
 * - Opens the overlay with `moonPaySdk.show()` and forwards completion/close callbacks.
 */
export async function launchMoonPayOverlay({
  order = null,
  moonpaySdkConfig = null,
  paymentMethod = null,
  onTransactionCompleted = null,
  onClose = null,
} = {}) {
  const moonPay = await loadMoonPay();
  if (typeof moonPay !== 'function') {
    throw new Error('MoonPay SDK failed to initialize.');
  }

  const fromUrl = extractParamsFromSessionUrl(order?.sessionUrl);
  const environment =
    fromUrl.environment ||
    (moonpaySdkConfig?.environment === 'production' ? 'production' : 'sandbox');

  const apiKey =
    fromUrl.params.apiKey ||
    moonpaySdkConfig?.apiKey ||
    DEFAULT_SANDBOX_API_KEY;

  const defaultCurrencyCode =
    fromUrl.params.currencyCode ||
    fromUrl.params.defaultCurrencyCode ||
    moonpaySdkConfig?.defaultCurrencyCode ||
    'eth';

  const params = {
    apiKey,
    defaultCurrencyCode,
    theme: 'dark',
    colorCode: '#d4a94a',
    ...fromUrl.params,
  };

  if (paymentMethod && !params.paymentMethod) {
    const methodMap = {
      apple_pay: 'apple_pay',
      google_pay: 'google_pay',
      debit_card: 'credit_debit_card',
      bank_ach: 'ach_bank_transfer',
    };
    if (methodMap[paymentMethod]) params.paymentMethod = methodMap[paymentMethod];
  }

  const moonPaySdk = moonPay({
    flow: 'buy',
    environment,
    variant: 'overlay',
    params,
    handlers: {
      async onTransactionCompleted(props) {
        try {
          await onTransactionCompleted?.(props);
        } catch {}
      },
      onCloseOverlay() {
        try {
          onClose?.();
        } catch {}
      },
    },
  });

  if (!moonPaySdk) {
    throw new Error('MoonPay overlay widget could not be created.');
  }

  // Fail-closed: always sign the SDK-generated widget URL on the server before showing the overlay
  if (
    typeof moonPaySdk.generateUrlForSigning !== 'function' ||
    typeof moonPaySdk.updateSignature !== 'function'
  ) {
    throw new Error('MoonPay SDK signing interface is unavailable.');
  }
  const urlForSigning = moonPaySdk.generateUrlForSigning();
  if (!urlForSigning) {
    throw new Error('MoonPay SDK returned an empty URL for signing.');
  }
  const signed = await api.signMoonPayUrl({
    url: urlForSigning,
    orderId: order?.id || null,
  });
  if (!signed?.signature) {
    throw new Error('Server did not return a MoonPay widget signature.');
  }
  moonPaySdk.updateSignature(signed.signature);

  moonPaySdk.show();
  return moonPaySdk;
}

export default launchMoonPayOverlay;
