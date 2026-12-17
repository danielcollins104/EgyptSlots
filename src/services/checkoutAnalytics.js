import { api } from './cashierApi';

const getSessionId = () => {
  try {
    let id = sessionStorage.getItem('dc_checkout_sid');
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sid_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('dc_checkout_sid', id);
    }
    return id;
  } catch {
    return `sid_${Date.now()}`;
  }
};

let openedAtMs = null;

export const checkoutAnalytics = {
  markOpened(source = 'hud', packageId = null) {
    openedAtMs = Date.now();
    api.trackCheckout({
      sessionId: getSessionId(),
      event: 'store_opened',
      source,
      packageId,
    });
  },

  track(event, { packageId = null, method = null, source = null } = {}) {
    const elapsedMs = openedAtMs ? Math.max(0, Date.now() - openedAtMs) : null;
    api.trackCheckout({
      sessionId: getSessionId(),
      event,
      packageId,
      method,
      source,
      elapsedMs,
    });
  },
};
