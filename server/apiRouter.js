import { createFinance } from './finance/index.js';
import { FinanceApiRouter, RateLimiter } from './finance/router.js';
import { CryptoApiRouter } from './cryptoApiRouter.js';

export { RateLimiter };

/**
 * Node.js HTTP API router wrapping the shared FinanceApiRouter with a lazy fallback
 * to the legacy SecurityServer-backed router for non-finance paths.
 */
export class ApiRouter extends FinanceApiRouter {
  constructor(options = {}) {
    const finance = options.finance || createFinance(options);
    let legacyRouter = null;
    const legacyOptions = options.legacyOptions || {};
    const fallback = (method, rawPath, headers, body, env, ctx) => {
      if (!legacyRouter) legacyRouter = new CryptoApiRouter(legacyOptions);
      return legacyRouter.handleRequest(method, rawPath, headers, body, env, ctx);
    };
    super({ finance, fallback });
  }
}
