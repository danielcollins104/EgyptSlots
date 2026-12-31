/**
 * Unified Step-by-Step Back Navigation Manager (Android Soft Back Key, Gestures & Browser Back)
 *
 * Ensures pressing the Android Back button during checkout or inside any modal/drawer
 * steps back ONE screen at a time instead of abruptly exiting the game. Once the player
 * reaches the root game screen, Back triggers the "Leave Egypt Slots?" confirmation popup.
 */

const handlers = new Map();
let sequence = 0;
let listenersInitialized = false;
let historyGuardArmed = false;
let isConfirmedExiting = false;

export function isNativeAndroidBackBridgeAvailable() {
  return (
    typeof window !== 'undefined' &&
    typeof window.EgyptSlotsAndroid !== 'undefined' &&
    typeof window.EgyptSlotsAndroid?.exitApp === 'function'
  );
}

/**
 * Register a back handler. Higher priority runs first; ties break LIFO (most recently registered first).
 * Handler should return `true` if it handled the back press, or `false` to fall through.
 */
export function registerBackHandler(id, priority, handler) {
  const key = `${id}::${++sequence}`;
  handlers.set(key, {
    id,
    priority: Number(priority) || 0,
    order: sequence,
    handler,
  });
  return () => {
    handlers.delete(key);
  };
}

/**
 * Dispatch a back navigation event through the priority-ordered stack.
 * Returns `true` if any handler consumed the event.
 */
export function dispatchBackNavigation() {
  const ordered = Array.from(handlers.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.order - a.order;
  });

  for (const entry of ordered) {
    try {
      if (entry.handler && entry.handler() === true) {
        return true;
      }
    } catch {
      // Continue down the stack if a handler throws
    }
  }
  return false;
}

function armBrowserHistoryGuard() {
  if (typeof window === 'undefined' || isNativeAndroidBackBridgeAvailable() || isConfirmedExiting) {
    return;
  }
  try {
    const curState = window.history.state;
    if (!curState || !curState.__egyptSlotsBackGuard) {
      window.history.pushState(
        { ...(curState && typeof curState === 'object' ? curState : {}), __egyptSlotsBackGuard: true },
        '',
        window.location.href
      );
    }
    historyGuardArmed = true;
  } catch {
    // Sandboxed iframes or restricted history APIs
  }
}

/**
 * Initialize global Android native + mobile web back listeners.
 * Safe to call multiple times; returns a cleanup function.
 */
export function initBackNavigationListeners() {
  if (typeof window === 'undefined') return () => {};
  if (listenersInitialized) return () => {};
  listenersInitialized = true;

  const onNativeAndroidBack = () => {
    if (isConfirmedExiting) return;
    dispatchBackNavigation();
  };

  const onPopState = () => {
    if (isConfirmedExiting || isNativeAndroidBackBridgeAvailable()) return;
    // Immediately re-arm guard so the browser does not exit the page before we handle it
    try {
      window.history.pushState({ __egyptSlotsBackGuard: true }, '', window.location.href);
      historyGuardArmed = true;
    } catch {
      // Ignore history restrictions
    }
    dispatchBackNavigation();
  };

  // Re-arm after first user gesture (satisfies Chrome's back-button user-activation rule)
  const onFirstGesture = () => {
    if (!historyGuardArmed && !isNativeAndroidBackBridgeAvailable()) {
      armBrowserHistoryGuard();
    }
  };

  window.addEventListener('egyptslots:android-back', onNativeAndroidBack);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });

  armBrowserHistoryGuard();

  return () => {
    window.removeEventListener('egyptslots:android-back', onNativeAndroidBack);
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    listenersInitialized = false;
  };
}

/**
 * Called ONLY when the player explicitly confirms "Exit Game" in the exit confirmation modal.
 */
export function confirmExitGame() {
  isConfirmedExiting = true;
  if (isNativeAndroidBackBridgeAvailable()) {
    try {
      window.EgyptSlotsAndroid.exitApp();
      return;
    } catch {
      // Fall through to web fallback
    }
  }
  if (typeof window !== 'undefined') {
    try {
      // Step past both the re-armed guard state and the initial guard state
      if (window.history.length > 2) {
        window.history.go(-2);
      } else {
        window.history.back();
      }
    } catch {
      // Last-resort no-op
    }
  }
}

export function resetExitState() {
  isConfirmedExiting = false;
}
