// Loads the official Stripe.js (Dahlia) SDK directly from Stripe's CDN (never bundled, never self-hosted — PCI requirement).
export const STRIPE_JS_URL = 'https://js.stripe.com/dahlia/stripe.js';

let scriptPromise = null;

function loadStripeScript() {
  if (typeof window !== 'undefined' && typeof window.Stripe === 'function') {
    return Promise.resolve(window.Stripe);
  }
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${STRIPE_JS_URL}"]`);
    if (existing) {
      if (typeof window.Stripe === 'function') {
        resolve(window.Stripe);
        return;
      }
      existing.addEventListener('load', () =>
        typeof window.Stripe === 'function'
          ? resolve(window.Stripe)
          : reject(new Error('Stripe.js failed to initialise.'))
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
  const key =
    publishableKey ||
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY) ||
    '';
  if (!key || typeof key !== 'string') {
    throw new Error('Stripe publishable key is missing.');
  }
  const StripeCtor = await loadStripeScript();
  return StripeCtor(key);
}
