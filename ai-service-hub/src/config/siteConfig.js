export const SITE_CONFIG = {
  companyName: 'AI Service Hub LLC',
  rootDomain: 'aiservicehub.com',
  subdomains: {
    main: 'aiservicehub.com',
    fonebotz: 'fonebotz.aiservicehub.com',
    daniel: 'daniel.aiservicehub.com',
    legacy: 'legacy.aiservicehub.com',
  },
  pagesDomains: {
    main: 'aiservicehub.pages.dev',
    fonebotz: 'fonebotz.pages.dev',
    legacy: 'legacykeepsake.pages.dev',
  },
  workerNames: {
    main: 'ai-service-hub',
    fonebotz: 'fonebotz',
    legacy: 'legacy',
  },
  externalLinks: {
    oopsiwon: 'https://oopsiwon.com',
    instagram: 'https://www.instagram.com/ai_hub_llc/',
    instagramHandle: '@ai_hub_llc',
  },
  owner: {
    name: 'Daniel Collins',
    title: 'Founder & Owner, FoneBotz · AI Service Hub LLC',
    email: 'danielcollins104@gmail.com',
    supportEmail: 'danielcollins104@gmail.com',
    researchEmail: 'danielcollins104@gmail.com',
    legacyEmail: 'danielcollins104@gmail.com',
  },
  // Stripe Checkout configuration (currently connected to Sandbox testmode: acct_1UmbTg9yXKuW51EF)
  // Swap paymentLinks to live URLs once live Stripe business verification is complete.
  stripe: {
    mode: 'sandbox',
    accountId: 'acct_1UmbTg9yXKuW51EF',
    productId: 'prod_VoEAlxPdyYpBg0',
    prices: {
      monthly25: 'price_1Umbid9yXKuW51EFWqBCG40u',
      monthly50: 'price_1Umbie9yXKuW51EF7ZI9cGGO',
      monthly100: 'price_1Umbie9yXKuW51EFmdxldVzf',
      monthlyCustomUnit: 'price_1Umbif9yXKuW51EFbPsu85u5',
      oneTimeCustom: 'price_1Umbig9yXKuW51EFwpwNxZHN',
    },
    paymentLinks: {
      monthly25: 'https://buy.stripe.com/test_bJe6oBgskaGZ5yy1tT9Ve00',
      monthly50: 'https://buy.stripe.com/test_14A5kx0tmdTb3qqdcB9Ve01',
      monthly100: 'https://buy.stripe.com/test_fZu00d5NG8yRe547Sh9Ve02',
      monthlyCustom: 'https://buy.stripe.com/test_dRmdR37VO16p4uufkJ9Ve03',
      oneTimeCustom: 'https://donate.stripe.com/test_28E6oBb80cP7bWW6Od9Ve04',
    },
  },
};

/**
 * Resolves a link to one of the three sites ("main" | "fonebotz" | "legacy").
 * - On production custom domains (aiservicehub.com), routes across *.aiservicehub.com.
 * - On Cloudflare Workers free subdomains (*.workers.dev), routes directly across the 3 live Worker subdomains!
 * - On localhost / local IP previews, routes cleanly via /, /fonebotz/, /legacy/.
 */
export function getSiteUrl(target, hash = '') {
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';

  if (typeof window === 'undefined') {
    if (target === 'fonebotz') return `/fonebotz/${cleanHash}`;
    if (target === 'legacy') return `/legacy/${cleanHash}`;
    return `/${cleanHash}`;
  }

  const host = window.location.hostname.toLowerCase();
  const root = SITE_CONFIG.rootDomain.toLowerCase();

  // 1. Custom domain (aiservicehub.com)
  if (host === root || host.endsWith(`.${root}`)) {
    if (target === 'fonebotz') return `https://${SITE_CONFIG.subdomains.fonebotz}/${cleanHash}`;
    if (target === 'legacy') return `https://${SITE_CONFIG.subdomains.legacy}/${cleanHash}`;
    return `https://${SITE_CONFIG.subdomains.main}/${cleanHash}`;
  }

  // 2. Three short Cloudflare Pages domains (aiservicehub.pages.dev, fonebotz.pages.dev, legacykeepsake.pages.dev)
  if (host.endsWith('.pages.dev')) {
    const domain = SITE_CONFIG.pagesDomains[target] || SITE_CONFIG.pagesDomains.main;
    return `https://${domain}/${cleanHash}`;
  }

  // 3. Three separate Cloudflare Workers subdomains (<worker>.<account>.workers.dev)
  if (host.endsWith('.workers.dev')) {
    const parts = host.split('.');
    if (parts.length >= 4) {
      const accountSuffix = parts.slice(1).join('.');
      const workerName = SITE_CONFIG.workerNames[target] || SITE_CONFIG.workerNames.main;
      return `https://${workerName}.${accountSuffix}/${cleanHash}`;
    }
  }

  // 3. Local subdomain testing (*.localhost)
  if (host.endsWith('.localhost')) {
    const port = window.location.port ? `:${window.location.port}` : '';
    const proto = window.location.protocol;
    if (target === 'fonebotz') return `${proto}//fonebotz.localhost${port}/${cleanHash}`;
    if (target === 'legacy') return `${proto}//legacy.localhost${port}/${cleanHash}`;
    return `${proto}//localhost${port}/${cleanHash}`;
  }

  // 4. Local path fallback
  if (target === 'fonebotz') return `/fonebotz/${cleanHash}`;
  if (target === 'legacy') return `/legacy/${cleanHash}`;
  return `/${cleanHash}`;
}
