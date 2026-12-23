import React, { useState, useEffect, useRef, useId } from 'react';
import {
  X,
  Mail,
  CheckCircle2,
  AlertCircle,
  Crown,
  Gift,
  ShieldCheck,
  Info,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { soundEngine } from '../audio/soundEngine';
import {
  getPasskeyCapabilities,
  startConditionalPasskeyAutofill,
  authenticateWithPasskeyButton,
  triggerConditionalPasskeyCreate,
} from '../services/passkeyAuth';
import GoogleSignInButton from './GoogleSignInButton';

const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );
const DEFAULT_BLOCKED_STATES = [
  'CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV',
];

/**
 * Modern, server-authoritative Player Sign-In & Registration Dialog.
 * - Uses native `<dialog closedby="any">` + `showModal()` (with Safari light-dismiss fallback).
 * - Passwordless-first: Google Identity Services (FedCM + One Tap + Native Credential Manager)
 *   and WebAuthn Passkeys (Conditional Autofill + Explicit Button + Silent Post-Login Promotion).
 * - Accessible autofill-ready HTML forms (`autocomplete="username webauthn"`, `current-password` / `new-password`,
 *   visible `<label>`s, Show Password toggle, mobile `enterKeyHint`, auto-prefilled geo state).
 */
export default function AuthModal({
  isOpen,
  onClose,
  onLoginSuccess,
  reason = 'spin_required',
  entertainmentOnly = true,
  detectedState = null,
  initialGoogleResult = null,
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const stateSelectRef = useRef(null);
  const conditionalAbortRef = useRef(null);

  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' | 'google_complete'
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [dobInput, setDobInput] = useState('');
  const [stateInput, setStateInput] = useState('');
  const [blockedStates, setBlockedStates] = useState(DEFAULT_BLOCKED_STATES);
  const [stateRestricted, setStateRestricted] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [successUser, setSuccessUser] = useState(null);
  const [googleSignup, setGoogleSignup] = useState(null); // { ticket, email }
  const [linkTicket, setLinkTicket] = useState(null);
  const [googleResetKey, setGoogleResetKey] = useState(0);

  // Open/close native <dialog> top-layer modal cleanly via showModal() / close()
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) {
        try {
          dlg.showModal();
        } catch {
          /* already open or unsupported test env */
        }
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  // Sync native close (Esc, back gesture, or closedby="any" light dismiss) back to React state
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return undefined;

    const onNativeClose = () => {
      conditionalAbortRef.current?.abort();
      dlg.returnValue = '';
      if (isOpen) onClose?.();
    };
    dlg.addEventListener('close', onNativeClose);

    // Safari fallback for `closedby="any"` (requires BOTH press & release outside dialog bounds)
    let cleanupSafariFallback = null;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e) => { pressedOutside = isOutside(e); };
      const onUp = (e) => {
        if (pressedOutside && isOutside(e) && dlg.open) {
          dlg.close();
        }
        pressedOutside = false;
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupSafariFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', onNativeClose);
      cleanupSafariFallback?.();
    };
  }, [isOpen, onClose]);

  // Reset state, detect passkey capabilities, hydrate blocked states & auto-prefill geo US state
  useEffect(() => {
    if (!isOpen) return undefined;
    setErrorMsg('');
    setInfoMsg('');
    setStateRestricted(false);
    setSuccessUser(null);
    setShowPassword(false);

    const upperGeo = detectedState ? String(detectedState).trim().toUpperCase() : '';
    if (upperGeo && US_STATES.includes(upperGeo)) {
      setStateInput((prev) => prev || upperGeo);
    }

    if (initialGoogleResult?.needsProfile) {
      setGoogleSignup({
        ticket: initialGoogleResult.signupTicket,
        email: initialGoogleResult.profile?.email || '',
      });
      setNameInput(initialGoogleResult.profile?.name || '');
      setAgreeTerms(false);
      setAuthMode('google_complete');
      setInfoMsg('Google verified your email. Confirm your date of birth and state to finish creating your free account.');
    } else if (initialGoogleResult?.needsLink) {
      setLinkTicket(initialGoogleResult.linkTicket);
      setEmailInput(initialGoogleResult.email || '');
      setPasswordInput('');
      setAuthMode('login');
      setInfoMsg(
        `An account already exists for ${initialGoogleResult.email}. Enter its password once to link Google — after that it's one tap.`
      );
    }

    let live = true;
    getPasskeyCapabilities().then((caps) => {
      if (live) setPasskeySupported(Boolean(caps.available));
    });
    api
      .packages()
      .then((d) => {
        if (live && Array.isArray(d?.blockedStates)) {
          setBlockedStates(d.blockedStates.map((s) => String(s).toUpperCase()));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isOpen, detectedState, initialGoogleResult]);

  // Arm WebAuthn Conditional UI form autofill (`mediation: 'conditional'`) while in login mode
  useEffect(() => {
    conditionalAbortRef.current?.abort();
    if (!isOpen || authMode !== 'login' || successUser) return undefined;

    const ctrl = startConditionalPasskeyAutofill({
      onSuccess: async (authRes) => {
        setLoading(true);
        try {
          await finishSuccess(authRes, { authMethod: 'passkey' });
        } catch (err) {
          setErrorMsg(err instanceof ApiError ? err.message : err?.message || 'Passkey sign-in failed.');
        } finally {
          setLoading(false);
        }
      },
      onError: (err) => {
        if (err instanceof ApiError && err.status === 404) {
          setInfoMsg('That saved passkey was removed from your account. Sign in with Google or email below.');
        }
      },
    });
    conditionalAbortRef.current = ctrl;
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, authMode, successUser]);

  const handleClose = () => {
    soundEngine.playButtonClick(480);
    setErrorMsg('');
    conditionalAbortRef.current?.abort();
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    } else {
      onClose?.();
    }
  };

  const switchMode = (mode) => {
    setAuthMode(mode);
    setErrorMsg('');
    setInfoMsg('');
    if (mode !== 'google_complete') setGoogleSignup(null);
  };

  const finishSuccess = async (authRes, { authMethod = 'password' } = {}) => {
    const me = await api.me();
    setSuccessUser(me.user || authRes.user);
    soundEngine.playBigWinCelebration?.('mini');

    // Modern Web Guidance: Silently promote to a passkey ONLY immediately after a successful password sign-in
    if (authMethod === 'password') {
      triggerConditionalPasskeyCreate({ abortController: conditionalAbortRef.current }).catch(() => {});
    }

    setTimeout(() => {
      onLoginSuccess?.(me);
      if (dialogRef.current?.open) dialogRef.current.close();
      else onClose?.();
      setSuccessUser(null);
    }, 600);
  };

  const handleGoogleCredential = async (credential) => {
    soundEngine.playButtonClick(700);
    conditionalAbortRef.current?.abort();
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const res = await api.googleSignIn({ credential, remember: rememberMe });
      if (res.needsProfile) {
        setGoogleSignup({ ticket: res.signupTicket, email: res.profile?.email || '' });
        setNameInput(res.profile?.name || '');
        setAgreeTerms(false);
        setAuthMode('google_complete');
        setInfoMsg('Google verified your email. Confirm your date of birth and state to finish creating your free account.');
        return;
      }
      if (res.needsLink) {
        setLinkTicket(res.linkTicket);
        setEmailInput(res.email || '');
        setPasswordInput('');
        setAuthMode('login');
        setInfoMsg(
          `An account already exists for ${res.email}. Enter its password once to link Google — after that it's one tap.`
        );
        return;
      }
      await finishSuccess(res, { authMethod: 'google' });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : err?.message || 'Google sign-in failed. Please try again.');
    } finally {
      setLoading(false);
      setGoogleResetKey((k) => k + 1);
    }
  };

  const handlePasskeyButtonClick = async () => {
    soundEngine.playButtonClick(700);
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const result = await authenticateWithPasskeyButton({ abortController: conditionalAbortRef.current });
      if (result.cancelled) {
        // Re-arm Conditional UI autofill after user cancels explicit passkey modal
        conditionalAbortRef.current = startConditionalPasskeyAutofill({
          onSuccess: (authRes) => finishSuccess(authRes, { authMethod: 'passkey' }),
        });
        return;
      }
      await finishSuccess(result.authRes, { authMethod: 'passkey' });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err?.message || 'No passkey found for this account yet. Sign in with Google or email first.'
      );
      conditionalAbortRef.current = startConditionalPasskeyAutofill({
        onSuccess: (authRes) => finishSuccess(authRes, { authMethod: 'passkey' }),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    soundEngine.playButtonClick(700);
    setLoading(true);
    setErrorMsg('');

    try {
      let authRes;
      let authMethod = 'password';
      if (authMode === 'register' || authMode === 'google_complete') {
        if (!agreeTerms) {
          throw new ApiError(
            400,
            'TERMS',
            entertainmentOnly
              ? 'Please confirm you are 18+ and accept the Terms of Service and Privacy Policy.'
              : 'Please confirm you are 18+ and accept the Terms, Privacy Policy, and Official Rules.'
          );
        }
      }
      if (authMode === 'google_complete') {
        authMethod = 'google';
        authRes = await api.googleComplete({
          signupTicket: googleSignup?.ticket,
          name: nameInput.trim() || undefined,
          dob: dobInput,
          state: stateInput,
          acceptTerms: true,
          remember: rememberMe,
        });
      } else if (authMode === 'register') {
        authMethod = 'password';
        authRes = await api.register({
          email: emailInput.trim(),
          password: passwordInput,
          name: nameInput.trim() || undefined,
          dob: dobInput,
          state: stateInput,
          remember: rememberMe,
        });
      } else {
        authMethod = 'password';
        authRes = await api.login({
          email: emailInput.trim(),
          password: passwordInput,
          remember: rememberMe,
          ...(linkTicket ? { linkTicket } : {}),
        });
        setLinkTicket(null);
      }
      await finishSuccess(authRes, { authMethod });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTRICTED_JURISDICTION') {
        setStateRestricted(true);
        setErrorMsg(
          `${stateInput || 'That state'} is not currently supported. Please pick a different eligible US state below.`
        );
        setTimeout(() => stateSelectRef.current?.focus(), 0);
      } else if (err instanceof ApiError && err.code === 'SIGNUP_TICKET_INVALID') {
        switchMode('login');
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof ApiError ? err.message : err?.message || 'Unable to authenticate with the server.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const subtitle =
    authMode === 'google_complete'
      ? 'One last step to finish your Google sign-up'
      : reason === 'sc_spin' || reason === 'sc_toggle'
      ? entertainmentOnly
        ? 'Sign in in 1 tap with Google, Passkey, or email'
        : 'Sign in or create a free account for server-verified play'
      : reason === 'spin_required'
      ? 'One-tap Google, Passkey, or email sign-in to spin'
      : 'Sign in with Google, Passkey, or your secure email account';

  const needsProfileFields = authMode === 'register' || authMode === 'google_complete';
  const showPasswordless = authMode !== 'google_complete';

  return (
    <dialog
      ref={dialogRef}
      {...{ closedby: 'any' }}
      aria-labelledby={titleId}
      className="sc-native-auth-dialog"
    >
      {isOpen && (
        <div className="sc-auth-modal">
          <header className="sc-cashier-header">
            <div className="sc-cashier-title-wrap">
              <div className="sc-cashier-logo-badge">
                <Crown size={20} />
              </div>
              <div>
                <h1 id={titleId} className="sc-cashier-title">
                  {authMode === 'register'
                    ? 'CREATE FREE ACCOUNT'
                    : authMode === 'google_complete'
                    ? 'FINISH GOOGLE SIGN-UP'
                    : 'PLAYER SIGN IN'}
                </h1>
                <p className="sc-cashier-subtitle">{subtitle}</p>
              </div>
            </div>

            <button
              type="button"
              className="sc-cashier-close-btn"
              onClick={handleClose}
              aria-label="Close Sign In Dialog"
            >
              <X size={20} />
            </button>
          </header>

          <div className="sc-auth-body">
            {successUser ? (
              <div className="sc-cashier-success-box" role="status">
                <CheckCircle2 size={48} className="sc-success-icon" />
                <h2>Welcome, {String(successUser.name || successUser.email)}!</h2>
                <p>Your server-verified wallet and provably fair session are active.</p>
              </div>
            ) : (
              <>
                {errorMsg && (
                  <div className="sc-error-banner" role="alert">
                    <AlertCircle size={16} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {infoMsg && !errorMsg && (
                  <div role="status" className="sc-info-status-banner">
                    <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{infoMsg}</span>
                  </div>
                )}

                {authMode !== 'google_complete' && (
                  <div className="sc-auth-mode-tabs">
                    <button
                      type="button"
                      className={`sc-auth-mode-tab ${authMode === 'login' ? 'active' : ''}`}
                      onClick={() => switchMode('login')}
                    >
                      <Mail size={14} />
                      <span>Sign In</span>
                    </button>
                    <button
                      type="button"
                      className={`sc-auth-mode-tab ${authMode === 'register' ? 'active' : ''}`}
                      onClick={() => switchMode('register')}
                    >
                      <Crown size={14} />
                      <span>Create Free Account</span>
                    </button>
                  </div>
                )}

                {/* Passwordless Fast-Track: Google (FedCM / Native) + Passkey */}
                {showPasswordless && (
                  <div className="sc-passwordless-stack">
                    <GoogleSignInButton
                      oneTap
                      autoSelect
                      text={authMode === 'register' ? 'signup_with' : 'continue_with'}
                      resetKey={googleResetKey}
                      onCredential={handleGoogleCredential}
                      divider={!passkeySupported || authMode === 'register'}
                      dividerLabel={authMode === 'register' ? 'or create with email' : 'or use email'}
                    />

                    {passkeySupported && authMode === 'login' && (
                      <>
                        <button
                          type="button"
                          className="sc-passkey-signin-btn"
                          onClick={handlePasskeyButtonClick}
                          disabled={loading}
                        >
                          <KeyRound size={18} aria-hidden="true" />
                          <span>Sign in with Passkey (Face ID / Touch ID)</span>
                        </button>
                        <div className="sc-auth-divider" aria-hidden="true">
                          <span />
                          <span>or sign in with email</span>
                          <span />
                        </div>
                      </>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="sc-auth-form">
                  {authMode === 'google_complete' && googleSignup?.email && (
                    <div className="sc-google-verified-chip">
                      <span>✓ Google verified:</span>
                      <strong>{googleSignup.email}</strong>
                    </div>
                  )}

                  {authMode !== 'google_complete' && (
                    <>
                      <div className="sc-field-group">
                        <label htmlFor="auth-email" className="sc-field-label">
                          Email address
                        </label>
                        <input
                          id="auth-email"
                          name="email"
                          type="email"
                          inputMode="email"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="you@example.com"
                          autoComplete={authMode === 'login' ? 'username webauthn' : 'username'}
                          spellCheck={false}
                          autoCapitalize="none"
                          autoCorrect="off"
                          enterKeyHint="next"
                          autoFocus={authMode === 'login'}
                          aria-describedby={titleId}
                          required
                          className="sc-input"
                        />
                      </div>

                      <div className="sc-field-group">
                        <label htmlFor="auth-password" className="sc-field-label">
                          {authMode === 'register' ? 'Password (10+ characters)' : 'Password'}
                        </label>
                        <div className="sc-password-input-wrap">
                          <input
                            id="auth-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            value={passwordInput}
                            onChange={(e) => setPasswordInput(e.target.value)}
                            placeholder={authMode === 'register' ? 'Create a strong password' : 'Enter your password'}
                            autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                            minLength={authMode === 'register' ? 10 : 1}
                            enterKeyHint={authMode === 'login' ? 'done' : 'next'}
                            required
                            className="sc-input sc-password-input"
                          />
                          <button
                            type="button"
                            className="sc-password-toggle-btn"
                            onClick={() => setShowPassword((p) => !p)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            aria-pressed={showPassword}
                          >
                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {needsProfileFields && (
                    <>
                      <div className="sc-field-group">
                        <label htmlFor="auth-fullname" className="sc-field-label">
                          Display Name (optional)
                        </label>
                        <input
                          id="auth-fullname"
                          name="name"
                          type="text"
                          value={nameInput}
                          onChange={(e) => setNameInput(e.target.value)}
                          placeholder="Pharaoh Player"
                          maxLength={60}
                          autoComplete="name"
                          enterKeyHint="next"
                          className="sc-input"
                        />
                      </div>

                      <div className="sc-profile-row">
                        <div className="sc-field-group" style={{ flex: '1 1 150px' }}>
                          <label htmlFor="auth-dob" className="sc-field-label">
                            Date of birth (18+)
                          </label>
                          <input
                            id="auth-dob"
                            name="dob"
                            type="date"
                            value={dobInput}
                            onChange={(e) => setDobInput(e.target.value)}
                            autoComplete="bday"
                            autoFocus={authMode === 'google_complete'}
                            aria-describedby={authMode === 'google_complete' ? titleId : undefined}
                            required
                            className="sc-input"
                          />
                        </div>

                        <div className="sc-field-group" style={{ flex: '1 1 150px' }}>
                          <label htmlFor="auth-state" className="sc-field-label">
                            US State {detectedState && stateInput === detectedState ? '(Auto-detected)' : ''}
                          </label>
                          <select
                            id="auth-state"
                            name="state"
                            ref={stateSelectRef}
                            value={stateInput}
                            autoComplete="address-level1"
                            onChange={(e) => {
                              const next = e.target.value;
                              setStateInput(next);
                              const isBlocked = blockedStates.includes(next);
                              setStateRestricted(isBlocked);
                              if (!isBlocked) setErrorMsg('');
                            }}
                            required
                            className="sc-input"
                            style={{
                              borderColor:
                                stateRestricted || (stateInput && blockedStates.includes(stateInput))
                                  ? '#f59e0b'
                                  : undefined,
                            }}
                          >
                            <option value="">Select US state</option>
                            {US_STATES.map((s) => {
                              const blocked = blockedStates.includes(s);
                              return (
                                <option key={s} value={s}>
                                  {blocked ? `${s} (GC Only · SC Restricted)` : s}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>

                      {(stateRestricted || (stateInput && blockedStates.includes(stateInput))) && (
                        <div role="status" className="sc-state-warn-banner">
                          <span>
                            <strong>{stateInput}</strong> restricts promotional Sweeps Coins (SC). You can still play{' '}
                            <strong>Social Gold Coins (GC)</strong> freely!
                          </span>
                        </div>
                      )}

                      <label htmlFor="auth-terms" className="sc-checkbox-row">
                        <input
                          id="auth-terms"
                          name="acceptTerms"
                          type="checkbox"
                          checked={agreeTerms}
                          onChange={(e) => setAgreeTerms(e.target.checked)}
                        />
                        <span>
                          I am at least 18, reside in the selected US state, and accept the Terms of Service and Privacy
                          Policy.
                        </span>
                      </label>
                    </>
                  )}

                  <label htmlFor="auth-remember" className="sc-checkbox-row">
                    <input
                      id="auth-remember"
                      name="remember"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Keep me signed in on this device</span>
                  </label>

                  <button type="submit" className="sc-submit-redeem-btn" disabled={loading}>
                    {loading
                      ? 'Signing in…'
                      : authMode === 'google_complete'
                      ? 'Finish Sign-Up & Play'
                      : authMode === 'register'
                      ? 'Create Account & Play'
                      : linkTicket
                      ? 'Sign In & Link Google'
                      : 'Sign In'}
                  </button>

                  {authMode === 'google_complete' && (
                    <button
                      type="button"
                      className="sc-auth-mode-tab"
                      onClick={() => switchMode('login')}
                      style={{ alignSelf: 'center', minHeight: 44 }}
                    >
                      Back to Sign In
                    </button>
                  )}
                </form>

                {/* Bonus & Security Footer below fold so mobile keyboard never covers Sign In button */}
                {authMode !== 'google_complete' && (
                  <div className="sc-auth-bonus-banner" style={{ marginTop: 10 }}>
                    <Gift size={18} className="sc-emerald-icon" />
                    <div>
                      <strong>FREE 10,000 GC WELCOME BONUS</strong>
                      <span>Credited automatically to your server-verified wallet + daily free coins</span>
                    </div>
                  </div>
                )}

                <p className="sc-auth-security-foot">
                  <ShieldCheck size={14} color="#34d399" />
                  <span>Server-verified balances, provably fair spins, and passkey/Google protection.</span>
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
