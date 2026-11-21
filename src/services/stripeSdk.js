// Loads the official Stripe.js SDK from Stripe's CDN (never bundled, never self-hosted).
const STRIPE_JS_URL = 'https://js.stripe.com/v3/';

let scriptPromise = null;

function loadStripeScript() {
  if (typeof window !== 'undefined' && typeof window.Stripe === 'function') {
    return Promise.resolve(window.Stripe);
  }
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${STRIPE_JS_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () =>
        typeof window.Stripe === 'function' ? resolve(window.Stripe) : reject(new Error('Stripe.js failed to initialise.'))
      );
      existing.addEventListener('error', () => {
        scriptPromise = null;
        reject(new Error('Could not load Stripe checkout. Check your connection and try again.'));
      });
      return;
    }
    const s = document.createElement('script');
    s.src = STRIPE_JS_URL;
    s.async = true;
    s.onload = () =>
      typeof window.Stripe === 'function'
        ? resolve(window.Stripe)
        : reject(new Error('Stripe.js did not initialise.'));
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Stripe checkout. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export async function loadStripe(publishableKey) {
  if (!publishableKey || typeof publishableKey !== 'string') {
    throw new Error('Stripe publishable key is missing.');
  }
  const StripeCtor = await loadStripeScript();
  return StripeCtor(publishableKey);
}
