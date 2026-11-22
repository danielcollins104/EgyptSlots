import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mail,
  CheckCircle2,
  AlertCircle,
  Crown,
  Gift,
  ShieldCheck,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { soundEngine } from '../audio/soundEngine';

const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );
const DEFAULT_BLOCKED_STATES = ['MN', 'WA', 'ID', 'MI', 'NV', 'MT', 'CT', 'NY', 'NJ', 'DE', 'LA', 'CA', 'MD', 'WV'];

/**
 * Real server-backed Player Authentication Modal.
 * Authenticates strictly against POST /api/auth/login and POST /api/auth/register.
 * Never mints localStorage identities, balances, or guest tokens.
 */
export default function AuthModal({
  isOpen,
  onClose,
  onLoginSuccess,
  reason = 'spin_required',
  entertainmentOnly = true,
}) {
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [stateInput, setStateInput] = useState('');
  const [blockedStates, setBlockedStates] = useState(DEFAULT_BLOCKED_STATES);
  const [stateRestricted, setStateRestricted] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successUser, setSuccessUser] = useState(null);
  const stateSelectRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    soundEngine.playButtonClick(700);
    setLoading(true);
    setErrorMsg('');

    try {
      let authRes;
      if (authMode === 'register') {
        if (!agreeTerms) {
          throw new ApiError(
            400,
            'TERMS',
            entertainmentOnly
              ? 'Please confirm you are 18+ and accept the Terms of Service and Privacy Policy.'
              : 'Please confirm you are 18+ and accept the Terms, Privacy Policy, and Official Rules.'
          );
        }
        authRes = await api.register({
          email: emailInput.trim(),
          password: passwordInput,
          name: nameInput.trim() || undefined,
          dob: dobInput,
          state: stateInput,
        });
      } else {
        authRes = await api.login({
          email: emailInput.trim(),
          password: passwordInput,
        });
      }

      // Hydrate authoritative user + server wallet balance immediately
      const me = await api.me();
      setSuccessUser(me.user || authRes.user);
      soundEngine.playBigWinCelebration?.('mini');

      setTimeout(() => {
        onLoginSuccess?.(me);
        onClose?.();
        setSuccessUser(null);
      }, 650);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTRICTED_JURISDICTION') {
        setStateRestricted(true);
        setErrorMsg(
          `${stateInput || 'That state'} is not currently supported. Please pick a different eligible US state below.`
        );
        setTimeout(() => stateSelectRef.current?.focus(), 0);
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
    reason === 'sc_spin' || reason === 'sc_toggle'
      ? entertainmentOnly
        ? 'Sign in to access your server-verified Gold Coins wallet'
        : 'Sign in or create a free account for server-verified play'
      : reason === 'spin_required'
      ? 'Sign in or create a free account to spin with your server-verified wallet'
      : 'Sign in or create your secure server-backed account';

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
                {authMode === 'register' ? 'CREATE FREE ACCOUNT' : 'PLAYER SIGN IN'}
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
              <div className="sc-auth-bonus-banner">
                <Gift size={18} className="sc-emerald-icon" />
                <div>
                  <strong>FREE SERVER-VERIFIED WELCOME BONUS</strong>
                  <span>
                    New accounts receive 10,000 Gold Coins in the secure ledger + daily free coins
                  </span>
                </div>
              </div>

              {errorMsg && (
                <div className="sc-error-banner" role="alert">
                  <AlertCircle size={16} />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="sc-auth-mode-tabs">
                <button
                  type="button"
                  className={`sc-auth-mode-tab ${authMode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('login');
                    setErrorMsg('');
                  }}
                >
                  <Mail size={14} />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  className={`sc-auth-mode-tab ${authMode === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('register');
                    setErrorMsg('');
                  }}
                >
                  <Crown size={14} />
                  <span>Create Free Account</span>
                </button>
              </div>

              <form onSubmit={handleSubmit} className="sc-auth-form">
                {authMode === 'register' && (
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

                {authMode === 'register' && (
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
                              {blocked ? `${s} (Not available)` : s}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {(stateRestricted || (stateInput && blockedStates.includes(stateInput))) && (
                      <div
                        role="alert"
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
                          <strong>{stateInput || 'This state'}</strong> is not currently eligible.
                          Please choose a different state from the list.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setStateInput('');
                            setStateRestricted(false);
                            setErrorMsg('');
                            stateSelectRef.current?.focus();
                          }}
                          style={{
                            padding: '6px 10px',
                            borderRadius: 8,
                            border: '1px solid rgba(253, 230, 138, 0.5)',
                            background: 'rgba(245, 158, 11, 0.22)',
                            color: '#fffbeb',
                            fontWeight: 700,
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                          }}
                        >
                          Pick a different state
                        </button>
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

                <button type="submit" className="sc-submit-redeem-btn" disabled={loading}>
                  {loading
                    ? 'Verifying with server…'
                    : authMode === 'register'
                    ? 'Create Account & Play'
                    : 'Sign In & Sync Wallet'}
                </button>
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
