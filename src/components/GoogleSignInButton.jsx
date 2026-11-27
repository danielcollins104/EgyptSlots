import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/cashierApi';
import {
  isGoogleSignInSupported,
  getGoogleClientId,
  initGoogleIdentity,
  renderGoogleButton,
  promptGoogleOneTap,
  cancelGoogleOneTap,
} from '../services/googleIdentity';

/**
 * Official "Sign in with Google" button (+ optional One Tap prompt).
 * Renders nothing when Google sign-in is not configured on the server or not supported in this runtime,
 * so there is never a dead/placeholder button.
 *
 * `onCredential(credential)` receives Google's raw ID token; the parent sends it to the server for verification.
 * Bump `resetKey` after each attempt so a fresh single-use nonce is bound to the next credential.
 */
export default function GoogleSignInButton({
  onCredential,
  oneTap = false,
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
  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!isGoogleSignInSupported()) return undefined;
    let live = true;
    (async () => {
      try {
        const clientId = await getGoogleClientId();
        if (!live || !clientId) return;
        setAvailable(true);
        const { nonce } = await api.googleNonce();
        if (!live) return;
        const gsi = await initGoogleIdentity({
          clientId,
          nonce,
          onCredential: (credential) => {
            if (credential) onCredentialRef.current?.(credential);
          },
        });
        if (!live) return;
        const width = containerRef.current?.parentElement?.clientWidth || 320;
        renderGoogleButton(gsi, containerRef.current, { width, text });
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
      cancelGoogleOneTap();
    };
  }, [resetKey, oneTap, text]);

  if (!available) return null;

  return (
    <div className="sc-google-signin" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 10, margin: '4px 0 2px' }}>
      <div ref={containerRef} style={{ display: 'flex', justifyContent: 'center', minHeight: 44 }} />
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
