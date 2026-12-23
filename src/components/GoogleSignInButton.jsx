import React, { useEffect, useRef, useState } from 'react';
import { api, isNativeCapacitor } from '../services/cashierApi';
import {
  getCapacitorPlatform,
  isGoogleSignInSupported,
  getGoogleProviderConfig,
  initGoogleIdentity,
  renderGoogleButton,
  promptGoogleOneTap,
  cancelGoogleOneTap,
  triggerNativeGoogleSignIn,
} from '../services/googleIdentity';

/**
 * Official "Continue with Google" button:
 * - On Web: renders Google Identity Services' official pill button (FedCM-enabled) + optional One Tap prompt,
 *   with a zero-CLS placeholder while the button initializes.
 * - On Native Android & iOS (Capacitor): renders a 52px minimum touch-target pill button invoking native
 *   Android Credential Manager / iOS GoogleSignIn SDK via `@capgo/capacitor-social-login`.
 * - Renders nothing when Google sign-in is not configured on the server or unsupported in the runtime.
 */
export default function GoogleSignInButton({
  onCredential,
  oneTap = false,
  autoSelect = true,
  text = 'continue_with',
  resetKey = 0,
  divider = true,
  dividerLabel = 'or use email',
  onError,
}) {
  const containerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const oneTapShownRef = useRef(false);
  const [available, setAvailable] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const [nativeBusy, setNativeBusy] = useState(false);
  const isNative = isNativeCapacitor();
  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!isGoogleSignInSupported()) return undefined;
    let live = true;
    setGsiReady(false);
    (async () => {
      try {
        const cfg = await getGoogleProviderConfig();
        if (!live || !cfg?.clientId) return;
        if (isNative) {
          if (getCapacitorPlatform() === 'ios' && !cfg.iosClientId) return;
          setAvailable(true);
          setGsiReady(true);
          return;
        }
        setAvailable(true);
        const { nonce } = await api.googleNonce();
        if (!live) return;
        const gsi = await initGoogleIdentity({
          clientId: cfg.clientId,
          nonce,
          autoSelect,
          context: text === 'signup_with' ? 'signup' : 'signin',
          onCredential: (credential) => {
            if (credential) onCredentialRef.current?.(credential);
          },
        });
        if (!live) return;
        const width = containerRef.current?.parentElement?.clientWidth || 340;
        renderGoogleButton(gsi, containerRef.current, { width, text });
        setGsiReady(true);
        if (oneTap && !oneTapShownRef.current) {
          oneTapShownRef.current = true;
          promptGoogleOneTap(gsi);
        }
      } catch (err) {
        if (live) onErrorRef.current?.(err);
      }
    })();
    return () => {
      live = false;
      if (!isNative) cancelGoogleOneTap();
    };
  }, [resetKey, oneTap, autoSelect, text, isNative]);

  if (!available) return null;

  const handleNativePress = async () => {
    if (nativeBusy) return;
    setNativeBusy(true);
    try {
      const idToken = await triggerNativeGoogleSignIn();
      if (idToken) onCredentialRef.current?.(idToken);
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (!/cancel/i.test(msg)) {
        onErrorRef.current?.(err);
      }
    } finally {
      setNativeBusy(false);
    }
  };

  const buttonLabel =
    text === 'signin_with' ? 'Sign in with Google' : text === 'signup_with' ? 'Sign up with Google' : 'Continue with Google';

  return (
    <div className="sc-google-signin" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 10, margin: '2px 0' }}>
      {isNative ? (
        <button
          type="button"
          onClick={handleNativePress}
          disabled={nativeBusy}
          aria-label={buttonLabel}
          className="sc-google-pill-btn"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          <span>{nativeBusy ? 'Connecting to Google…' : buttonLabel}</span>
        </button>
      ) : (
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', minHeight: 46 }}>
          {!gsiReady && (
            <div className="sc-google-pill-skeleton" aria-hidden="true">
              Loading Google Sign-In…
            </div>
          )}
          <div ref={containerRef} style={{ display: 'flex', justifyContent: 'center', width: '100%' }} />
        </div>
      )}
      {divider && (
        <div
          aria-hidden="true"
          style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#c9bfa8', fontSize: '0.72rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}
        >
          <span style={{ flex: 1, height: 1, background: 'rgba(240, 200, 105, 0.28)' }} />
          <span>{dividerLabel}</span>
          <span style={{ flex: 1, height: 1, background: 'rgba(240, 200, 105, 0.28)' }} />
        </div>
      )}
    </div>
  );
}
