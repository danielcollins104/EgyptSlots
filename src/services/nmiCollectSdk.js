/**
 * Browser loader & capability helper for NMI Collect.js (PCI SAQ-A).
 *
 * Security guarantees:
 * - Only receives the public `tokenizationKey` from `/api/payments/methods`.
 * - Card number, expiration, CVV, Apple Pay, and Google Pay payloads are captured inside
 *   NMI-hosted iframes / native wallet sheets and returned exclusively as a single-use token.
 * - Raw PAN / CVV never enter React state or touch our API.
 */

let loadedKey = null;
let loadedUrl = null;
let loadPromise = null;

export function detectExpressWalletSupport() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isAppleDevice: false, canApplePay: false, isAndroid: false, canGooglePay: false };
  }
  const ua = String(navigator.userAgent || '');
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMacSafari = /Macintosh/i.test(ua) && /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);
  const isAppleDevice = isIOS || isMacSafari;
  let canApplePay = false;
  try {
    canApplePay = Boolean(window.ApplePaySession && typeof window.ApplePaySession.canMakePayments === 'function' && window.ApplePaySession.canMakePayments());
  } catch {
    canApplePay = false;
  }
  const isAndroid = /Android/i.test(ua);
  const canGooglePay = Boolean(typeof window.PaymentRequest === 'function' && !isIOS);
  return { isAppleDevice, canApplePay, isAndroid, canGooglePay };
}

/** Loads NMI Collect.js once with the public tokenization key. */
export function loadNmiCollectJs({ collectJsUrl, tokenizationKey }) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.reject(new Error('Collect.js requires a browser environment.'));
  }
  if (!collectJsUrl || !tokenizationKey) {
    return Promise.reject(new Error('NMI Collect.js configuration is missing.'));
  }
  if (window.CollectJS && loadedKey === tokenizationKey && loadedUrl === collectJsUrl) {
    return Promise.resolve(window.CollectJS);
  }
  if (loadPromise && loadedKey === tokenizationKey && loadedUrl === collectJsUrl) {
    return loadPromise;
  }

  loadedKey = tokenizationKey;
  loadedUrl = collectJsUrl;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-nmi-collect="true"]');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.src = collectJsUrl;
    script.async = true;
    script.dataset.nmiCollect = 'true';
    script.setAttribute('data-tokenization-key', tokenizationKey);
    script.setAttribute('data-variant', 'inline');
    script.onload = () => {
      if (window.CollectJS) resolve(window.CollectJS);
      else {
        loadPromise = null;
        reject(new Error('Payment tokenizer failed to initialize.'));
      }
    };
    script.onerror = () => {
      loadPromise = null;
      reject(new Error('Unable to load secure payment fields. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return loadPromise;
}

/** Configures inline Collect.js hosted fields + optional Apple Pay / Google Pay buttons. */
export function configureNmiCollect({
  CollectJS,
  amountUsd,
  ccNumberSelector,
  ccExpSelector,
  ccCvvSelector,
  applePaySelector = null,
  googlePaySelector = null,
  googleMerchantId = null,
  onValidation,
  onToken,
}) {
  const fields = {};
  if (ccNumberSelector) {
    fields.ccnumber = { selector: ccNumberSelector, title: 'Card Number', placeholder: '0000 0000 0000 0000' };
  }
  if (ccExpSelector) {
    fields.ccexp = { selector: ccExpSelector, title: 'Expiration', placeholder: 'MM / YY' };
  }
  if (ccCvvSelector) {
    fields.cvv = { selector: ccCvvSelector, title: 'CVV', placeholder: '123' };
  }
  if (applePaySelector) {
    fields.applePay = {
      selector: applePaySelector,
      totalLabel: 'Egypt Slots Gold Coins',
      type: 'buy',
      style: { 'button-style': 'black', height: '48px', 'border-radius': '12px' },
    };
  }
  if (googlePaySelector) {
    fields.googlePay = {
      selector: googlePaySelector,
      ...(googleMerchantId ? { merchantId: googleMerchantId } : {}),
      buttonType: 'buy',
      buttonColor: 'black',
    };
  }

  CollectJS.configure({
    variant: 'inline',
    price: Number(amountUsd || 0).toFixed(2),
    currency: 'USD',
    country: 'US',
    styleSniffer: false,
    customCss: {
      color: '#fff6dc',
      'background-color': 'rgba(11, 6, 22, 0.92)',
      'font-family': 'system-ui, -apple-system, Segoe UI, sans-serif',
      'font-size': '15px',
      'font-weight': '600',
      padding: '12px 14px',
      'border-radius': '10px',
      border: '1px solid rgba(212, 169, 74, 0.48)',
      height: '46px',
      'box-sizing': 'border-box',
    },
    focusCss: {
      border: '1px solid #ffd978',
      'box-shadow': '0 0 0 2px rgba(255, 217, 120, 0.25)',
    },
    invalidCss: {
      border: '1px solid #f87171',
    },
    validCss: {
      border: '1px solid rgba(110, 231, 183, 0.7)',
    },
    placeholderCss: {
      color: 'rgba(201, 190, 158, 0.55)',
    },
    fields,
    validationCallback: (field, status, message) => {
      onValidation?.({ field, status, message });
    },
    callback: (response) => {
      onToken?.(response);
    },
  });
}
