// Loads the official Square Web Payments SDK from Square's CDN (never bundled, never self-hosted).
const SDK_URLS = {
  production: 'https://web.squarecdn.com/v1/square.js',
  sandbox: 'https://sandbox.web.squarecdn.com/v1/square.js',
};

let loading = null;
let loadedEnv = null;

export function loadSquareSdk(environment = 'sandbox') {
  const env = environment === 'production' ? 'production' : 'sandbox';
  if (typeof window !== 'undefined' && window.Square && loadedEnv === env) {
    return Promise.resolve(window.Square);
  }
  if (loading && loadedEnv === env) return loading;
  loadedEnv = env;
  const src = SDK_URLS[env];
  loading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () =>
      window.Square
        ? resolve(window.Square)
        : reject(new Error('Square Web Payments SDK did not initialize.'));
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load the secure Square payment form. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}
