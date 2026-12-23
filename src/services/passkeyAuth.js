// Modern WebAuthn / Passkey client helper following Modern Web Guidance:
// - Imports `webauthn-polyfills` so getClientCapabilities(), parseRequestOptionsFromJSON(),
//   parseCreationOptionsFromJSON(), and credential.toJSON() work across browsers.
// - Immediate UI Quick Sign-In (`uiMode: 'immediate'` with `password: true` + `publicKey`, NO signal, NO allowCredentials)
// - Conditional UI Autofill (`mediation: 'conditional'` on `<input autocomplete="username webauthn">`)
// - Explicit modal passkey sign-in button (for cross-device phone QR / security keys)
// - Silent Conditional Create (`mediation: 'conditional'` immediately after password login)
// - Signal API synchronization (`PublicKeyCredential.signalUnknownCredential`) on HTTP 404 or verify failure,
//   strictly passing the server-provided `rpId` (never `window.location.hostname`).

import 'webauthn-polyfills';
import { api, ApiError } from './cashierApi';

function hasWebAuthn() {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(window.PublicKeyCredential) &&
    Boolean(navigator.credentials?.get)
  );
}

export async function getPasskeyCapabilities() {
  if (!hasWebAuthn()) {
    return {
      available: false,
      conditionalGet: false,
      conditionalCreate: false,
      immediateGet: false,
      signalApi: false,
    };
  }
  let caps = {};
  try {
    if (typeof window.PublicKeyCredential.getClientCapabilities === 'function') {
      caps = (await window.PublicKeyCredential.getClientCapabilities()) || {};
    }
  } catch {
    caps = {};
  }
  return {
    available: true,
    conditionalGet: Boolean(caps.conditionalGet),
    conditionalCreate: Boolean(caps.conditionalCreate),
    immediateGet: Boolean(caps.immediateGet),
    signalApi: typeof window.PublicKeyCredential.signalUnknownCredential === 'function',
  };
}

async function signalUnknownIfSupported(rpId, credentialId) {
  if (
    !rpId ||
    !credentialId ||
    typeof window === 'undefined' ||
    typeof window.PublicKeyCredential?.signalUnknownCredential !== 'function'
  ) {
    return;
  }
  try {
    await window.PublicKeyCredential.signalUnknownCredential({
      rpId: String(rpId),
      credentialId: String(credentialId),
    });
  } catch {
    /* progressive enhancement: ignore signal failure */
  }
}

/**
 * Quick Sign-In with Immediate UI mode (`uiMode: 'immediate'`).
 * MUST be invoked inside a user-initiated click handler.
 * Throws `NotAllowedError` immediately if unsupported or if no local credentials exist,
 * allowing callers to seamlessly open AuthModal without ever showing a dead-end QR modal.
 */
export async function authenticateWithImmediateUi() {
  const caps = await getPasskeyCapabilities();
  if (!caps.immediateGet) {
    throw new DOMException('Immediate UI mode is not supported', 'NotAllowedError');
  }

  const { options } = await api.passkeyLoginOptions();
  const publicKey = window.PublicKeyCredential.parseRequestOptionsFromJSON(options);

  // MANDATORY per Modern Web Guidance: request both password & publicKey with uiMode:'immediate' and NO signal
  const cred = await navigator.credentials.get({
    password: true,
    publicKey,
    uiMode: 'immediate',
  });

  if (!cred) {
    throw new DOMException('No credential returned', 'NotAllowedError');
  }

  if (cred.type === 'public-key') {
    const encoded = cred.toJSON();
    try {
      return await api.passkeyLoginVerify(encoded);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await signalUnknownIfSupported(publicKey.rpId, encoded.id);
      }
      throw err;
    }
  }

  if (cred.type === 'password') {
    return api.login({
      email: cred.id,
      password: cred.password,
      remember: true,
    });
  }

  throw new DOMException(`Unsupported credential type: ${cred.type}`, 'NotAllowedError');
}

/**
 * Arms Conditional UI form autofill (`mediation: 'conditional'`) for the sign-in dialog.
 * Returns an AbortController so explicit passkey clicks or dialog unmount can cleanly cancel it.
 */
export function startConditionalPasskeyAutofill({ onSuccess, onError } = {}) {
  const controller = new AbortController();

  (async () => {
    const caps = await getPasskeyCapabilities();
    if (!caps.conditionalGet || controller.signal.aborted) return;

    let publicKey;
    try {
      const { options } = await api.passkeyLoginOptions();
      if (controller.signal.aborted) return;
      publicKey = window.PublicKeyCredential.parseRequestOptionsFromJSON(options);
    } catch {
      return;
    }

    let credential;
    try {
      credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
        mediation: 'conditional',
      });
    } catch (err) {
      if (['NotAllowedError', 'AbortError'].includes(err?.name)) return;
      onError?.(err);
      return;
    }

    if (!credential || controller.signal.aborted) return;
    const encoded = credential.toJSON();
    try {
      const authRes = await api.passkeyLoginVerify(encoded);
      onSuccess?.(authRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await signalUnknownIfSupported(publicKey.rpId, encoded.id);
      }
      onError?.(err);
    }
  })();

  return controller;
}

/**
 * Explicit "Sign in with Passkey" button flow inside AuthModal.
 * Supports local passkeys, cross-device phone QR codes, and external hardware security keys.
 */
export async function authenticateWithPasskeyButton({ abortController = null } = {}) {
  if (!hasWebAuthn()) {
    throw new Error('Passkeys are not supported in this browser.');
  }
  abortController?.abort();

  const { options } = await api.passkeyLoginOptions();
  const publicKey = window.PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const reqController = new AbortController();

  let credential;
  try {
    credential = await navigator.credentials.get({
      publicKey,
      signal: reqController.signal,
    });
  } catch (err) {
    if (['NotAllowedError', 'AbortError'].includes(err?.name)) {
      return { cancelled: true };
    }
    throw err;
  }

  if (!credential) return { cancelled: true };
  const encoded = credential.toJSON();
  try {
    const authRes = await api.passkeyLoginVerify(encoded);
    return { cancelled: false, authRes };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      await signalUnknownIfSupported(publicKey.rpId, encoded.id);
    }
    throw err;
  }
}

/**
 * Silent Post-Login Passkey Promotion (`mediation: 'conditional'`).
 * MUST ONLY be called immediately after a successful password-based sign-in!
 * Silently ignores browser cancellation/state exceptions and cleans up via Signal API if server rejects.
 */
export async function triggerConditionalPasskeyCreate({ abortController = null } = {}) {
  const caps = await getPasskeyCapabilities();
  if (!caps.conditionalCreate) return false;

  abortController?.abort();

  let publicKey;
  try {
    const { options } = await api.passkeyRegisterOptions({ conditional: true });
    publicKey = window.PublicKeyCredential.parseCreationOptionsFromJSON(options);
  } catch {
    return false;
  }

  let credential;
  try {
    credential = await navigator.credentials.create({
      publicKey,
      mediation: 'conditional',
    });
  } catch (err) {
    if (['InvalidStateError', 'NotAllowedError', 'AbortError'].includes(err?.name)) {
      return false;
    }
    return false;
  }

  if (!credential) return false;
  const encoded = credential.toJSON();
  try {
    await api.passkeyRegisterVerify(encoded);
    return true;
  } catch {
    await signalUnknownIfSupported(publicKey.rp?.id, encoded.id);
    return false;
  }
}

/**
 * Explicit passkey registration for an already signed-in player.
 */
export async function registerPasskeyExplicit(label = 'Device Passkey') {
  if (!hasWebAuthn()) throw new Error('Passkeys are not supported in this browser.');
  const { options } = await api.passkeyRegisterOptions({ conditional: false });
  const publicKey = window.PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const credential = await navigator.credentials.create({ publicKey });
  if (!credential) throw new Error('Passkey creation was cancelled.');
  const encoded = credential.toJSON();
  try {
    return await api.passkeyRegisterVerify({ ...encoded, label });
  } catch (err) {
    await signalUnknownIfSupported(publicKey.rp?.id, encoded.id);
    throw err;
  }
}
