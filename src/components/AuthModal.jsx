import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mail,
  CheckCircle2,
  AlertCircle,
  Crown,
  Gift,
  ShieldCheck,
  Info,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { soundEngine } from '../audio/soundEngine';
import GoogleSignInButton from './GoogleSignInButton';

const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );
const DEFAULT_BLOCKED_STATES = ['CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MN', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV'];

/**
 * Real server-backed Player Authentication Modal.
 * Authenticates strictly against the server (/api/auth/login, /api/auth/register, /api/auth/google*).
 * "Continue with Google" forwards Google's signed ID token to the server, which verifies it before any session exists.
 * Never mints localStorage identities, balances, or guest tokens.
 */
export default function AuthModal({
  isOpen,
  onClose,
  onLoginSuccess,
  reason = 'spin_required',
  entertainmentOnly = true,
}) {
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' | 'google_complete'
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [stateInput, setStateInput] = useState('');
  const [blockedStates, setBlockedStates] = useState(DEFAULT_BLOCKED_STATES);
  const [stateRestricted, setStateRestricted] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [successUser, setSuccessUser] = useState(null);
  const [googleSignup, setGoogleSignup] = useState(null); // { ticket, email }
  const [linkTicket, setLinkTicket] = useState(null);
  const [googleResetKey, setGoogleResetKey] = useState(0);
  const stateSelectRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setInfoMsg('');
    setStateRestricted(false);
    setSuccessUser(null);
    let live = true;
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
  }, [isOpen]);

  if (!isOpen) return null;

  const handleClose = () => {
    soundEngine.playButtonClick(480);
    setErrorMsg('');
    onClose?.();
  };

  const switchMode = (mode) => {
    setAuthMode(mode);
    setErrorMsg('');
    setInfoMsg('');
    if (mode !== 'google_complete') setGoogleSignup(null);
  };

  const finishSuccess = async (authRes) => {
    // Hydrate authoritative user + server wallet balance immediately
    const me = await api.me();
    setSuccessUser(me.user || authRes.user);
    soundEngine.playBigWinCelebration?.('mini');
    setTimeout(() => {
      onLoginSuccess?.(me);
      onClose?.();
      setSuccessUser(null);
    }, 650);
  };

  const handleGoogleCredential = async (credential) => {
    soundEngine.playButtonClick(700);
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
        setInfoMsg('Google verified your email. Add your date of birth and state to finish creating your free account.');
        return;
      }
      if (res.needsLink) {
        setLinkTicket(res.linkTicket);
        setEmailInput(res.email || '');
        setPasswordInput('');
        setAuthMode('login');
        setInfoMsg(
          `An account already exists for ${res.email}. Enter its password once to link Google - after that it's one click.`
        );
        return;
      }
      await finishSuccess(res);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : err?.message || 'Google sign-in failed. Please try again.');
    } finally {
      setLoading(false);
      setGoogleResetKey((k) => k + 1); // fresh single-use nonce for any further attempt
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    soundEngine.playButtonClick(700);
    setLoading(true);
    setErrorMsg('');

    try {
      let authRes;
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
        authRes = await api.googleComplete({
          signupTicket: googleSignup?.ticket,
          name: nameInput.trim() || undefined,
          dob: dobInput,
          state: stateInput,
          acceptTerms: true,
          remember: rememberMe,
        });
      } else if (authMode === 'register') {
        authRes = await api.register({
          email: emailInput.trim(),
          password: passwordInput,
          name: nameInput.trim() || undefined,
          dob: dobInput,
          state: stateInput,
          remember: rememberMe,
        });
      } else {
        authRes = await api.login({
          email: emailInput.trim(),
          password: passwordInput,
          remember: rememberMe,
          ...(linkTicket ? { linkTicket } : {}),
        });
        setLinkTicket(null);
      }
      await finishSuccess(authRes);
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
          err instanceof ApiError
            ? err.message
            : err?.message || 'Unable to authenticate with the server.'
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
        ? 'Sign in to access your server-verified Gold Coins wallet'
        : 'Sign in or create a free account for server-verified play'
      : reason === 'spin_required'
      ? 'Sign in or create a free account to spin with your server-verified wallet'
      : 'Sign in or create your secure server-backed account';

  const needsProfileFields = authMode === 'register' || authMode === 'google_complete';
  const showGoogle = authMode !== 'google_complete';

  return (
    <div
      className="sc-cashier-backdrop"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Account Sign In"
    >
      <div className="sc-auth-modal" onClick={(e) => e.stopPropagation()}>
        <header className="sc-cashier-header">
          <div className="sc-cashier-title-wrap">
            <div className="sc-cashier-logo-badge">
              <Crown size={20} />
            </div>
            <div>
              <h2 className="sc-cashier-title">
                {authMode === 'register'
                  ? 'CREATE FREE ACCOUNT'
                  : authMode === 'google_complete'
                  ? 'FINISH SIGN-UP'
                  : 'PLAYER SIGN IN'}
              </h2>
              <p className="sc-cashier-subtitle">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            className="sc-cashier-close-btn"
            onClick={handleClose}
            aria-label="Close Login"
          >
            <X size={20} />
          </button>
        </header>

        <div className="sc-auth-body">
          {successUser ? (
            <div className="sc-cashier-success-box">
              <CheckCircle2 size={48} className="sc-success-icon" />
              <h3>Welcome, {String(successUser.name || successUser.email)}!</h3>
              <p>Your server-verified wallet and provably fair session are active.</p>
            </div>
          ) : (
            <>
              {authMode !== 'google_complete' && (
                <div className="sc-auth-bonus-banner">
                  <Gift size={18} className="sc-emerald-icon" />
                  <div>
                    <strong>FREE SERVER-VERIFIED WELCOME BONUS</strong>
                    <span>
                      New accounts receive 10,000 Gold Coins in the secure ledger + daily free coins
                    </span>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="sc-error-banner" role="alert">
                  <AlertCircle size={16} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && !errorMsg && (
                <div
                  role="status"
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'flex-start',
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(52, 211, 153, 0.12)',
                    border: '1px solid rgba(52, 211, 153, 0.45)',
                    color: '#d1fae5',
                    fontSize: '0.8rem',
                    lineHeight: 1.4,
                  }}
                >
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

              {showGoogle && (
                <GoogleSignInButton
                  oneTap
                  resetKey={googleResetKey}
                  onCredential={handleGoogleCredential}
                  dividerLabel={authMode === 'register' ? 'or sign up with email' : 'or sign in with email'}
                />
              )}

              <form onSubmit={handleSubmit} className="sc-auth-form">
                {authMode === 'google_complete' && googleSignup?.email && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(240, 200, 105, 0.3)',
                      color: '#e8ddc4',
                      fontSize: '0.82rem',
                    }}
                  >
                    Google account: <strong>{googleSignup.email}</strong>
                  </div>
                )}
                {needsProfileFields && (
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Display Name (optional)"
                    maxLength={60}
                    autoComplete="name"
                    className="sc-input"
                  />
                )}
                {authMode !== 'google_complete' && (
                  <>
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="Email address"
                      autoComplete="email"
                      required
                      className="sc-input"
                    />
                    <input
                      type="password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={
                        authMode === 'register' ? 'Password (10+ characters)' : 'Password'
                      }
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      minLength={authMode === 'register' ? 10 : 1}
                      required
                      className="sc-input"
                    />
                  </>
                )}

                {needsProfileFields && (
                  <>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        type="date"
                        aria-label="Date of birth"
                        value={dobInput}
                        onChange={(e) => setDobInput(e.target.value)}
                        required
                        className="sc-input"
                        style={{ flex: '1 1 150px' }}
                      />
                      <select
                        ref={stateSelectRef}
                        aria-label="State of residence"
                        value={stateInput}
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
                          flex: '1 1 150px',
                          borderColor:
                            stateRestricted || (stateInput && blockedStates.includes(stateInput))
                              ? '#f59e0b'
                              : undefined,
                        }}
                      >
                        <option value="">State of residence</option>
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

                    {(stateRestricted || (stateInput && blockedStates.includes(stateInput))) && (
                      <div
                        role="status"
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: 'rgba(245, 158, 11, 0.14)',
                          border: '1px solid rgba(245, 158, 11, 0.55)',
                          color: '#fde68a',
                          fontSize: '0.8rem',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span>
                          <strong>{stateInput}</strong> restricts promotional Sweeps Coins (SC). You can still create an account and play <strong>Social Gold Coins (GC)</strong> freely!
                        </span>
                      </div>
                    )}

                    <label
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'flex-start',
                        fontSize: '0.78rem',
                        color: '#e8ddc4',
                        lineHeight: 1.4,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={agreeTerms}
                        onChange={(e) => setAgreeTerms(e.target.checked)}
                        style={{ width: 18, height: 18, flexShrink: 0, marginTop: 2 }}
                      />
                      <span>
                        I am at least 18, I reside in the selected US state, and I accept the Terms
                        of Service and Privacy Policy.
                      </span>
                    </label>
                  </>
                )}

                <label
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    fontSize: '0.78rem',
                    color: '#e8ddc4',
                    lineHeight: 1.4,
                    minHeight: 32,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    style={{ width: 18, height: 18, flexShrink: 0 }}
                  />
                  <span>Keep me signed in on this device (uncheck on shared computers)</span>
                </label>

                <button type="submit" className="sc-submit-redeem-btn" disabled={loading}>
                  {loading
                    ? 'Verifying with server…'
                    : authMode === 'google_complete'
                    ? 'Finish & Play'
                    : authMode === 'register'
                    ? 'Create Account & Play'
                    : linkTicket
                    ? 'Sign In & Link Google'
                    : 'Sign In & Sync Wallet'}
                </button>

                {authMode === 'google_complete' && (
                  <button
                    type="button"
                    className="sc-auth-mode-tab"
                    onClick={() => switchMode('login')}
                    style={{ alignSelf: 'center', minHeight: 44 }}
                  >
                    Cancel
                  </button>
                )}
              </form>

              <p
                style={{
                  marginTop: 12,
                  fontSize: '0.74rem',
                  color: '#c9bfa8',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <ShieldCheck size={14} color="#34d399" />
                <span>
                  All spins, balances, bonuses, and purchases are verified and recorded on our
                  server ledger.
                </span>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
