import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ShieldCheck,
  Wallet,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  LogOut,
  Lock,
  Sparkles,
  ArrowLeft,
  CreditCard,
  Coins,
  Smartphone,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { checkoutAnalytics } from '../services/checkoutAnalytics';
import Readable from './Readable';

/**
 * Cashier & Redemption Center (Remade Checkout).
 * Server-authoritative: prices, coin bundles, and payment verification are enforced by the backend.
 * Coins are credited ONLY after verified webhook / on-chain confirmation, then synced to the game via onPurchaseSuccess.
 */

const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const LAST_METHOD_KEY = 'dc_last_payment_method';

const CSS = `
dialog.cx-dialog{border:0;padding:0;margin:auto;width:min(920px,calc(100vw - 16px));max-height:calc(100dvh - 16px);background:transparent;color:#f4ead2;overflow:visible}
dialog.cx-dialog::backdrop{background:rgba(4,2,10,.86);backdrop-filter:blur(6px);overflow:hidden;overscroll-behavior:contain}
dialog.cx-dialog:modal{overscroll-behavior:contain;display:flex;align-items:center;justify-content:center}
.cx-panel{width:100%;max-height:calc(100dvh - 16px);display:flex;flex-direction:column;background:linear-gradient(180deg,#131d36 0%,#0a0f1e 100%);border:2px solid rgba(251,191,36,.55);border-radius:20px;box-shadow:0 16px 48px rgba(0,0,0,.8),0 0 40px rgba(245,158,11,.25);color:#f4ead2;font-family:'Cinzel',serif;overflow:hidden;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
.cx-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid rgba(251,191,36,.28);background:rgba(8,12,24,.55)}
.cx-title{margin:0;font-size:1.08rem;font-weight:800;letter-spacing:.08em;color:#ffd978;display:flex;gap:10px;align-items:center}
.cx-logo-badge{width:36px;height:36px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#fbbf24,#d97706);color:#0a0f1e;box-shadow:0 0 14px rgba(251,191,36,.4)}
.cx-x{min-width:52px;min-height:52px;background:none;border:0;color:#f4ead2;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;border-radius:10px}
.cx-x:hover{background:rgba(255,255,255,.08)}
.cx-wallet{display:flex;flex-wrap:wrap;gap:8px;padding:10px 18px;background:rgba(0,0,0,.3);font-size:.82rem;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
.cx-chip{padding:5px 11px;border-radius:999px;border:1px solid rgba(212,169,74,.4);background:rgba(212,169,74,.08)}
.cx-chip b{color:#ffd978}
.cx-tabs{display:flex;gap:4px;padding:8px 18px 0;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid rgba(212,169,74,.25)}
.cx-tabs::-webkit-scrollbar{display:none}
.cx-tab{position:relative;flex:none;min-height:52px;padding:0 16px;border:0;background:transparent;color:#cdbf9f;cursor:pointer;font-family:inherit;font-weight:700;font-size:.9rem;white-space:nowrap}
.cx-tab[aria-selected="true"]{color:#ffd978}
.cx-tab[aria-selected="true"]::after{content:"";position:absolute;inset:auto 8px 0;border-block-end:3px solid #ffd978}
.cx-body{padding:16px 18px 20px;overflow:auto;flex:1;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
.cx-stepper{display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:.82rem;color:#cdbf9f}
.cx-step{padding:4px 10px;border-radius:999px;border:1px solid rgba(212,169,74,.3)}
.cx-step.on{background:rgba(212,169,74,.2);border-color:#ffd978;color:#ffd978;font-weight:700}
.cx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.cx-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:14px;border-radius:14px;border:1px solid rgba(212,169,74,.35);background:rgba(255,255,255,.04);cursor:pointer;text-align:left;color:inherit;font:inherit;min-height:52px;transition:transform .12s ease,border-color .12s ease,background .12s ease}
.cx-card:hover{border-color:rgba(255,217,120,.75);background:rgba(212,169,74,.09)}
.cx-card.on{border-color:#ffd978;box-shadow:0 0 0 2px rgba(255,217,120,.5) inset;background:rgba(212,169,74,.14)}
.cx-card.popular{border-color:#ffd978;background:linear-gradient(180deg,rgba(212,169,74,.16),rgba(255,255,255,.04))}
.cx-badge{display:inline-flex;align-items:center;gap:4px;align-self:flex-start;padding:3px 8px;border-radius:999px;font-size:.7rem;font-weight:800;letter-spacing:.04em;background:linear-gradient(90deg,#ffd978,#d4a94a);color:#1a1030}
.cx-gc{font-size:1.25rem;font-weight:800;color:#fff;display:flex;align-items:center;gap:6px}
.cx-sc-pill{display:inline-flex;align-items:center;gap:4px;align-self:flex-start;padding:3px 9px;border-radius:8px;font-size:.78rem;font-weight:700;background:rgba(60,200,120,.16);border:1px solid rgba(80,220,140,.4);color:#9af0c0}
.cx-price-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:auto;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
.cx-price{font-size:1.35rem;font-weight:800;color:#ffd978}
.cx-strike{font-size:.82rem;color:#9b8ea8;text-decoration:line-through;margin-left:6px}
.cx-rate{font-size:.74rem;color:#cdbf9f}
.cx-summary{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:12px;border:1px solid rgba(212,169,74,.45);background:rgba(212,169,74,.1);margin-bottom:14px}
.cx-btn{min-height:52px;padding:0 20px;border-radius:12px;border:0;cursor:pointer;font-weight:800;letter-spacing:.03em;background:linear-gradient(180deg,#ffd978,#c8932c);color:#1a1030;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:.95rem}
.cx-btn.sec{background:rgba(255,255,255,.08);color:#f4ead2;border:1px solid rgba(212,169,74,.4)}
.cx-btn:disabled{opacity:.5;cursor:not-allowed}
.cx-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
.cx-field{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.cx-hint{font-size:.8rem;font-weight:600;color:#d6cba8}
.cx-in,.cx-sel{width:100%;height:52px;min-height:52px;box-sizing:border-box;padding:0 14px;border-radius:12px;border:1px solid rgba(251,191,36,.38);background:rgba(10,15,30,.92);color:#f8fafc;font:inherit;font-size:.95rem;min-width:0;flex:0 0 auto;transition:border-color .15s ease,box-shadow .15s ease}
.cx-in:focus,.cx-sel:focus{outline:none;border-color:#fbbf24;box-shadow:0 0 0 3px rgba(251,191,36,.2)}
.cx-row > .cx-in,.cx-row > .cx-sel{flex:1 1 180px;width:auto}
.cx-in:user-invalid,.cx-sel:user-invalid{border-color:#ff6b6b;background:#24101c}
.cx-in:user-valid{border-color:#38d399}
.cx-auth-card{max-width:440px;margin:4px auto;padding:18px;border-radius:16px;border:1px solid rgba(251,191,36,.28);background:rgba(15,23,42,.65)}
.cx-divider{display:flex;align-items:center;gap:10px;margin:12px 0;font-size:.74rem;letter-spacing:.08em;color:#94a3b8;text-transform:uppercase}
.cx-divider::before,.cx-divider::after{content:"";flex:1;height:1px;background:rgba(251,191,36,.2)}
.cx-note{font-size:.86rem;color:#d3c8aa;line-height:1.55}
.cx-err{padding:11px 13px;border-radius:10px;background:rgba(255,70,70,.12);border:1px solid rgba(255,90,90,.5);color:#ffb3b3;margin:10px 0;display:flex;align-items:flex-start;gap:8px}
.cx-ok{padding:11px 13px;border-radius:10px;background:rgba(60,200,120,.14);border:1px solid rgba(80,220,140,.5);color:#b5f2cf;margin:10px 0;display:flex;align-items:flex-start;gap:8px}
.cx-table{width:100%;border-collapse:collapse;font-size:.82rem}
.cx-table th,.cx-table td{padding:8px 6px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left;vertical-align:top}
.cx-status{padding:3px 9px;border-radius:999px;font-size:.72rem;font-weight:700;text-transform:uppercase;background:rgba(255,255,255,.1)}
.cx-status.succeeded,.cx-status.completed{background:rgba(60,200,120,.25);color:#9af0c0}
.cx-status.failed,.cx-status.rejected,.cx-status.cancelled,.cx-status.expired{background:rgba(255,80,80,.22);color:#ffb0b0}
.cx-status.pending,.cx-status.under_review,.cx-status.processing,.cx-status.approved{background:rgba(255,200,60,.22);color:#ffe08a}
.cx-mono{font-family:ui-monospace,Menlo,monospace;word-break:break-all;background:rgba(0,0,0,.38);padding:8px 10px;border-radius:8px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.cx-trust{display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:.8rem;color:#cdbf9f;margin-top:8px}
.cx-legal{font-size:.8rem;color:#b8ad92;margin-top:14px;line-height:1.6}
.cx-sq-box{padding:12px;border-radius:12px;border:1px solid rgba(212,169,74,.35);background:rgba(0,0,0,.28);margin:10px 0}
.cx-express-row{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}
.cx-express-slot:empty{display:none}
.cx-sticky-cta{margin-top:16px}
@media (max-width:640px){
  dialog.cx-dialog{width:100vw;max-width:100vw;max-height:100dvh;margin:0}
  .cx-panel{border-radius:16px 16px 0 0;max-height:100dvh}
  .cx-grid{grid-template-columns:1fr}
  .cx-btn.full-mobile{width:100%}
  .cx-sticky-cta{position:sticky;bottom:0;z-index:5;padding:10px 0 calc(4px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,rgba(12,7,24,0),#0c0718 28%)}
}
`;

const fmtSc = (n) => Number(n || 0).toFixed(2);
const errText = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const Status = ({ s }) => <span className={`cx-status ${s}`}>{String(s).replace('_', ' ')}</span>;

function formatCountdown(expiresAt) {
  const diff = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function CashierModal({
  isOpen,
  onClose,
  initialTab = 'store',
  initialPackage = null,
  onPurchaseSuccess,
  onRedeemSuccess,
}) {
  const dialogRef = useRef(null);
  const [tab, setTab] = useState(initialTab === 'history' ? 'history' : initialTab === 'redeem' ? 'redeem' : 'store');
  const [user, setUser] = useState(null);
  const [balance, setBalance] = useState(null);
  const [booting, setBooting] = useState(true);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const flash = useCallback((type, text) => setMsg({ type, text }), []);

  useEffect(() => {
    setTab(initialTab === 'history' ? 'history' : initialTab === 'redeem' ? 'redeem' : 'store');
  }, [initialTab, isOpen]);

  const refresh = useCallback(async () => {
    if (!api.hasSession()) { setUser(null); setBalance(null); return; }
    try {
      const d = await api.me();
      setUser(d.user);
      setBalance(d.balance);
    } catch { setUser(null); setBalance(null); }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    setBooting(true);
    refresh().finally(() => live && setBooting(false));
    return () => { live = false; };
  }, [isOpen, refresh]);

  // Sync native <dialog> modal open/close state
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen && !dlg.open) {
      dlg.showModal();
    } else if (!isOpen && dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  // Safari fallback for closedby="any" light dismiss
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return undefined;
    const outside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e) => { pressedOutside = outside(e); };
    const onUp = (e) => { if (pressedOutside && outside(e)) onClose?.(); };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [onClose]);

  if (!isOpen) return null;

  const tabs = [
    ['store', 'Buy Gold Coins'],
    ['redeem', 'Redeem SC'],
    ['history', 'History'],
    ['account', 'Account'],
  ];

  return (
    <dialog
      ref={dialogRef}
      className="cx-dialog"
      closedby="any"
      aria-labelledby="cx-modal-title"
      onClose={() => onClose?.()}
    >
      <style>{CSS}</style>
      <div className="cx-panel">
        <div className="cx-head">
          <h1 id="cx-modal-title" className="cx-title">
            <span className="cx-logo-badge"><Wallet size={18} /></span>
            <span>GOLD COIN STORE &amp; CASHIER</span>
          </h1>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {user && (
              <button
                type="button"
                className="cx-btn sec"
                style={{ minHeight: 52, padding: '0 14px' }}
                onClick={async () => { await api.logout(); setUser(null); setBalance(null); flash('', ''); }}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={16} />
              </button>
            )}
            <button type="button" className="cx-x" onClick={onClose} aria-label="Close cashier">
              <X size={22} />
            </button>
          </div>
        </div>

        {user && balance && (
          <div className="cx-wallet">
            <span className="cx-chip">Account: <b>{user.email}</b></span>
            <span className="cx-chip">GC: <b>{balance.gc.toLocaleString()}</b></span>
            <span className="cx-chip">SC: <b>{fmtSc(balance.sc)}</b></span>
            <span className="cx-chip">Redeemable: <b>{fmtSc(balance.scRedeemable)} SC</b></span>
            {balance.scOnHold > 0 && <span className="cx-chip">On hold: <b>{fmtSc(balance.scOnHold)}</b></span>}
          </div>
        )}

        <div className="cx-tabs" role="tablist" aria-label="Cashier sections">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className="cx-tab"
              onClick={() => { setTab(k); flash('', ''); }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="cx-body">
          {msg.text && (
            <div className={msg.type === 'ok' ? 'cx-ok' : 'cx-err'} role="status">
              {msg.type === 'ok' ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} /> : <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />}
              <span>{msg.text}</span>
            </div>
          )}

          {booting ? (
            <p className="cx-note">Loading secure cashier…</p>
          ) : tab === 'store' ? (
            <StorePanel
              user={user}
              initialPackage={initialPackage}
              onAuthed={refresh}
              flash={flash}
              refresh={refresh}
              onPurchaseSuccess={onPurchaseSuccess}
              onClose={onClose}
            />
          ) : !user ? (
            <AuthPanel onAuthed={refresh} flash={flash} heading="Sign in to access your wallet" />
          ) : tab === 'redeem' ? (
            <RedeemPanel user={user} balance={balance} flash={flash} refresh={refresh} onRedeemSuccess={onRedeemSuccess} />
          ) : tab === 'history' ? (
            <HistoryPanel />
          ) : (
            <AccountPanel flash={flash} refresh={refresh} />
          )}

          <Readable as="p" className="cx-legal" label="the legal notice">
            NO PURCHASE NECESSARY. Gold Coins have no cash value. Sweeps Coins are promotional entries, awarded free with Gold Coin
            purchases and via the free daily entry, and can only be redeemed after 1x play-through, identity verification, and approval.
            Void where prohibited. 18+. Please play responsibly.
          </Readable>
        </div>
      </div>
    </dialog>
  );
}

function AuthPanel({ onAuthed, flash, heading = 'Sign in to complete purchase', onCancel }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', dob: '', state: '', agree: false });
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState({ googleClientId: null, devQuickLogin: false });
  const [pendingGoogle, setPendingGoogle] = useState(null); // { idToken, email, name }
  const googleBtnRef = useRef(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  useEffect(() => {
    api.authProviders().then(setProviders).catch(() => {});
  }, []);

  // Load Google Identity Services button when GOOGLE_CLIENT_ID is configured on the server
  useEffect(() => {
    if (!providers.googleClientId || pendingGoogle || !googleBtnRef.current) return undefined;
    let cancelled = false;
    const initGsi = async () => {
      try {
        if (!window.google?.accounts?.id) {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://accounts.google.com/gsi/client';
            s.async = true;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Google Sign-In unavailable.'));
            document.head.appendChild(s);
          });
        }
        if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
        window.google.accounts.id.initialize({
          client_id: providers.googleClientId,
          callback: async (resp) => {
            if (!resp?.credential) return;
            setBusy(true);
            try {
              const res = await api.loginGoogle({ idToken: resp.credential });
              if (res.needsCompliance) {
                setPendingGoogle({ idToken: resp.credential, email: res.email, name: res.name });
                flash('', '');
              } else {
                flash('', '');
                await onAuthed();
              }
            } catch (err) {
              flash('err', errText(err));
            } finally {
              setBusy(false);
            }
          },
        });
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 320,
        });
      } catch { /* GSI script blocked or offline */ }
    };
    initGsi();
    return () => { cancelled = true; };
  }, [providers.googleClientId, pendingGoogle, flash, onAuthed]);

  const submitGoogleCompliance = async (e) => {
    e.preventDefault();
    if (!pendingGoogle) return;
    setBusy(true);
    try {
      if (!f.agree) throw new ApiError(400, 'TERMS', 'Please confirm you are 18+ and accept the Terms and Sweepstakes Rules.');
      await api.loginGoogle({ idToken: pendingGoogle.idToken, dob: f.dob, state: f.state });
      setPendingGoogle(null);
      flash('', '');
      await onAuthed();
    } catch (err) {
      flash('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDevQuick = async () => {
    setBusy(true);
    try {
      await api.devQuickLogin();
      flash('', '');
      await onAuthed();
    } catch (err) {
      flash('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'register') {
        if (!f.agree) throw new ApiError(400, 'TERMS', 'Please confirm you are 18+ and accept the Terms and Sweepstakes Rules.');
        await api.register({ email: f.email, password: f.password, dob: f.dob, state: f.state });
      } else {
        await api.login({ email: f.email, password: f.password });
      }
      flash('', '');
      await onAuthed();
    } catch (err) {
      flash('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  if (pendingGoogle) {
    return (
      <form onSubmit={submitGoogleCompliance} style={{ maxWidth: 460 }}>
        <h2 style={{ color: '#ffd978', margin: '0 0 8px', fontSize: '1.05rem' }}>Almost done, {pendingGoogle.name}</h2>
        <p className="cx-note">Signed in with <b>{pendingGoogle.email}</b>. Confirm your 18+ sweepstakes eligibility once to finish:</p>
        <div className="cx-row">
          <div className="cx-field" style={{ flex: 1 }}>
            <span className="cx-hint">Date of birth (18+)</span>
            <input className="cx-in" type="date" aria-label="Date of birth" value={f.dob} onChange={set('dob')} required />
          </div>
          <div className="cx-field" style={{ flex: 1 }}>
            <span className="cx-hint">State of residence</span>
            <select className="cx-sel" aria-label="State of residence" value={f.state} onChange={set('state')} required>
              <option value="">Select state</option>
              {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <label className="cx-note" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '8px 0' }}>
          <input type="checkbox" checked={f.agree} onChange={set('agree')} style={{ width: 24, height: 24, flexShrink: 0 }} />
          <span>I am at least 18, live in the selected state, and accept the Terms, Privacy Policy, and Sweepstakes Official Rules.</span>
        </label>
        <div className="cx-row">
          <button type="submit" className="cx-btn full-mobile" disabled={busy}>
            <CheckCircle2 size={16} /> {busy ? 'Creating wallet…' : 'Complete Google Sign-In'}
          </button>
          <button type="button" className="cx-btn sec" onClick={() => setPendingGoogle(null)}>Back</button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="cx-auth-card">
      <h2 style={{ color: '#ffd978', margin: '0 0 12px', fontSize: '1.08rem', fontFamily: "'Cinzel', serif" }}>{heading}</h2>

      {(providers.googleClientId || providers.devQuickLogin) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 6 }}>
          {providers.googleClientId && (
            <div ref={googleBtnRef} style={{ minHeight: 44 }} />
          )}
          {providers.devQuickLogin && (
            <button type="button" className="cx-btn full-mobile" disabled={busy} onClick={handleDevQuick}>
              <Sparkles size={16} /> 1-Click Instant Player Sign-In (Dev)
            </button>
          )}
          <div className="cx-divider"><span>or sign in with email</span></div>
        </div>
      )}

      <div className="cx-field">
        <span className="cx-hint">Email address (e.g. you@example.com)</span>
        <input
          className="cx-in"
          type="email"
          name="email"
          placeholder="you@example.com"
          autoComplete="username"
          value={f.email}
          onChange={set('email')}
          required
        />
      </div>
      <div className="cx-field">
        <span className="cx-hint">Password (10+ characters)</span>
        <input
          className="cx-in"
          type="password"
          name="password"
          placeholder="Enter password"
          minLength={10}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={f.password}
          onChange={set('password')}
          required
        />
      </div>
      {mode === 'register' && (
        <>
          <div className="cx-row">
            <div className="cx-field" style={{ flex: 1 }}>
              <span className="cx-hint">Date of birth (18+)</span>
              <input className="cx-in" type="date" aria-label="Date of birth" value={f.dob} onChange={set('dob')} required />
            </div>
            <div className="cx-field" style={{ flex: 1 }}>
              <span className="cx-hint">State of residence</span>
              <select className="cx-sel" aria-label="State of residence" value={f.state} onChange={set('state')} required>
                <option value="">Select state</option>
                {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <label className="cx-note" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '8px 0' }}>
            <input type="checkbox" checked={f.agree} onChange={set('agree')} style={{ width: 24, height: 24, flexShrink: 0 }} />
            <span>I am at least 18, live in the selected state, and accept the Terms, Privacy Policy, and Sweepstakes Official Rules.</span>
          </label>
        </>
      )}
      <div className="cx-row">
        <button type="submit" className="cx-btn full-mobile" disabled={busy}>
          <Lock size={16} /> {busy ? 'Please wait…' : mode === 'login' ? 'Sign in & Continue' : 'Create Account & Continue'}
        </button>
        <button
          type="button"
          className="cx-btn sec"
          onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); flash('', ''); }}
        >
          {mode === 'login' ? 'New player? Register' : 'Already have an account? Sign in'}
        </button>
        {onCancel && (
          <button type="button" className="cx-btn sec" onClick={onCancel}>
            Back
          </button>
        )}
      </div>
    </form>
  );
}

function StorePanel({ user, initialPackage, onAuthed, flash, refresh, onPurchaseSuccess, onClose }) {
  const [packages, setPackages] = useState([]);
  const [methods, setMethods] = useState({ providers: [], crypto: [] });
  const [sel, setSel] = useState(null);
  const [showVipVaults, setShowVipVaults] = useState(false);
  const [method, setMethod] = useState(() => {
    try { return localStorage.getItem(LAST_METHOD_KEY) || null; } catch { return null; }
  });
  const [needsAuth, setNeedsAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(null); // { intent, clientAction }
  const [status, setStatus] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [countdown, setCountdown] = useState('');
  const [sqReady, setSqReady] = useState(false);
  const [sqError, setSqError] = useState('');
  const sqCardRef = useRef(null);
  const pollRef = useRef(null);
  const creditedOnceRef = useRef(false);

  useEffect(() => {
    checkoutAnalytics.markOpened(initialPackage ? 'low_balance' : 'hud', initialPackage?.id || null);
  }, [initialPackage]);

  useEffect(() => {
    api.packages().then((d) => {
      const list = d.packages || [];
      setPackages(list);
      if (initialPackage?.id) {
        const matched = list.find((p) => p.id === initialPackage.id);
        if (matched) {
          setSel(matched);
          if (matched.category === 'highroller') setShowVipVaults(true);
        }
      }
    }).catch((e) => flash('err', errText(e)));
    api.methods().then(setMethods).catch(() => {});
    return () => clearInterval(pollRef.current);
  }, [initialPackage, flash]);

  const options = useMemo(() => {
    const out = [];
    for (const p of methods.providers || []) {
      if (p.provider === 'crypto') continue;
      for (const m of p.methods) {
        const label = p.provider === 'square'
          ? (m === 'cashapp' ? 'Cash App Pay' : 'Card / Apple Pay / Google Pay')
          : p.label;
        out.push({ key: `${p.provider}:${m}`, provider: p.provider, method: m, label });
      }
    }
    for (const c of methods.crypto || []) {
      for (const t of c.tokens) {
        out.push({ key: `crypto:${c.network}:${t}`, provider: 'crypto', method: t.toLowerCase(), network: c.network, token: t, label: `${t} (${c.label})` });
      }
    }
    return out;
  }, [methods]);

  // Default to last-used method or first available option
  useEffect(() => {
    if (options.length === 0) return;
    if (!method || !options.some((o) => o.key === method)) {
      setMethod(options[0].key);
    }
  }, [options, method]);

  // Live countdown timer for pending crypto/payment intents
  useEffect(() => {
    if (!active?.intent?.expiresAt || status?.status === 'succeeded') return undefined;
    setCountdown(formatCountdown(active.intent.expiresAt));
    const t = setInterval(() => setCountdown(formatCountdown(active.intent.expiresAt)), 1000);
    return () => clearInterval(t);
  }, [active, status?.status]);

  // Square Web Payments SDK loader when square_web_payments is active
  useEffect(() => {
    const a = active?.clientAction;
    if (!a || a.type !== 'square_web_payments' || status?.status === 'succeeded') return undefined;
    let cancelled = false;
    setSqReady(false);
    setSqError('');

    const src = a.environment === 'production'
      ? 'https://web.squarecdn.com/v1/square.js'
      : 'https://sandbox.web.squarecdn.com/v1/square.js';

    const initSquare = async () => {
      try {
        if (!window.Square) {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Could not load Square payment form.'));
            document.head.appendChild(s);
          });
        }
        if (cancelled) return;
        const payments = window.Square.payments(a.applicationId, a.locationId);
        const paymentRequest = payments.paymentRequest({
          countryCode: 'US',
          currencyCode: 'USD',
          total: { amount: active.intent.amountUsd.toFixed(2), label: 'Gold Coin Package' },
        });
        const attachExpress = async (factory, selector, methodLabel) => {
          try {
            const inst = await factory();
            await inst.attach(selector);
            inst.addEventListener('ontokenization', async (ev) => {
              const tokenRes = ev.detail?.tokenResult;
              if (tokenRes?.status === 'OK' && tokenRes.token) {
                setBusy(true);
                try {
                  checkoutAnalytics.track('payment_submitted', { packageId: active.intent.packageId, method: methodLabel });
                  await api.chargePayment(active.intent.id, tokenRes.token);
                  flash('ok', 'Express payment submitted — confirming with provider…');
                } catch (err) {
                  setSqError(err instanceof ApiError ? err.message : 'Express payment failed.');
                } finally {
                  setBusy(false);
                }
              }
            });
            return inst;
          } catch { return null; }
        };
        await Promise.all([
          attachExpress(() => payments.applePay(paymentRequest), '#cx-sq-apple-pay', 'applepay'),
          attachExpress(() => payments.googlePay(paymentRequest), '#cx-sq-google-pay', 'googlepay'),
          active.intent.method === 'cashapp'
            ? attachExpress(() => payments.cashAppPay(paymentRequest, { redirectURL: window.location.href, referenceId: active.intent.id }), '#cx-sq-cashapp-pay', 'cashapp')
            : Promise.resolve(null),
        ]);
        const card = await payments.card();
        await card.attach('#cx-sq-card-container');
        if (cancelled) { await card.destroy(); return; }
        sqCardRef.current = card;
        setSqReady(true);
      } catch (e) {
        if (!cancelled) setSqError(e?.message || 'Unable to initialize secure card form.');
      }
    };
    initSquare();
    return () => {
      cancelled = true;
      try { sqCardRef.current?.destroy?.(); } catch {}
      sqCardRef.current = null;
    };
  }, [active, status?.status]);

  const handleConfirmedSuccess = useCallback((intentObj) => {
    if (creditedOnceRef.current) return;
    creditedOnceRef.current = true;
    checkoutAnalytics.track('payment_succeeded', { packageId: intentObj.packageId, method: `${intentObj.provider}:${intentObj.method}` });
    flash('ok', `Credited ${intentObj.gc.toLocaleString()} GC + ${fmtSc(intentObj.sc)} free SC!`);
    refresh();
    if (onPurchaseSuccess) {
      onPurchaseSuccess({
        id: intentObj.packageId,
        priceUsd: intentObj.amountUsd,
        goldCoins: intentObj.gc,
        freeSweepsCoins: intentObj.sc,
      });
    }
  }, [flash, refresh, onPurchaseSuccess]);

  const startPolling = useCallback((id) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const d = await api.payment(id);
        setStatus(d.payment);
        if (['succeeded', 'failed', 'expired', 'refunded', 'disputed', 'review'].includes(d.payment.status)) {
          clearInterval(pollRef.current);
          if (d.payment.status === 'succeeded') {
            handleConfirmedSuccess(d.payment);
          } else if (d.payment.status === 'failed') {
            checkoutAnalytics.track('payment_failed', { packageId: d.payment.packageId, method: `${d.payment.provider}:${d.payment.method}` });
          } else if (d.payment.status === 'expired') {
            checkoutAnalytics.track('payment_expired', { packageId: d.payment.packageId, method: `${d.payment.provider}:${d.payment.method}` });
          }
        }
      } catch { /* transient network error — keep polling */ }
    }, 5000);
  }, [handleConfirmedSuccess]);

  const copyVal = async (key, value) => {
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {}
  };

  const confirmOrder = async () => {
    if (!sel) return;
    if (!user) {
      checkoutAnalytics.track('auth_prompted', { packageId: sel.id });
      setNeedsAuth(true);
      return;
    }
    const o = options.find((x) => x.key === method);
    if (!o) return;
    setBusy(true);
    creditedOnceRef.current = false;
    try {
      try { localStorage.setItem(LAST_METHOD_KEY, o.key); } catch {}
      const d = await api.createPayment({
        packageId: sel.id,
        provider: o.provider,
        method: o.method,
        network: o.network,
        token: o.token,
      });
      checkoutAnalytics.track('intent_created', { packageId: sel.id, method: o.key });
      setActive(d);
      setStatus(d.intent);
      startPolling(d.intent.id);
      flash('', '');
    } catch (e) {
      flash('err', errText(e));
    } finally {
      setBusy(false);
    }
  };

  const submitSquareCard = async () => {
    if (!sqCardRef.current || !active?.intent?.id) return;
    setBusy(true);
    setSqError('');
    try {
      const res = await sqCardRef.current.tokenize();
      if (res.status !== 'OK' || !res.token) {
        throw new Error(res.errors?.[0]?.message || 'Please check your card details and try again.');
      }
      checkoutAnalytics.track('payment_submitted', { packageId: active.intent.packageId, method: 'square:card' });
      await api.chargePayment(active.intent.id, res.token);
      flash('ok', 'Payment submitted — confirming with provider…');
    } catch (e) {
      setSqError(e instanceof ApiError ? e.message : (e?.message || 'Payment could not be completed.'));
    } finally {
      setBusy(false);
    }
  };

  const resetToStore = () => {
    clearInterval(pollRef.current);
    setActive(null);
    setStatus(null);
    setSqError('');
    flash('', '');
  };

  // Inline auth step triggered only when a guest clicks Pay
  if (needsAuth && !user) {
    return (
      <AuthPanel
        heading={`Sign in to buy ${sel?.title || 'Gold Coins'} ($${sel?.priceUsd?.toFixed(2) || ''})`}
        onAuthed={async () => { checkoutAnalytics.track('auth_completed', { packageId: sel?.id }); setNeedsAuth(false); await onAuthed(); }}
        onCancel={() => setNeedsAuth(false)}
        flash={flash}
      />
    );
  }

  // Active checkout / confirmation screen
  if (active) {
    const a = active.clientAction || {};
    const st = status?.status || 'pending';
    const isTerminalFail = ['failed', 'expired', 'review'].includes(st);

    if (st === 'succeeded') {
      return (
        <div style={{ padding: '12px 0' }}>
          <div className="cx-ok">
            <CheckCircle2 size={22} style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>Purchase Complete!</div>
              <div className="cx-note" style={{ color: '#d7f7e4' }}>
                Added <b>{active.intent.gc.toLocaleString()} GC</b> + <b>{fmtSc(active.intent.sc)} free SC</b> to your balance.
                Order #{active.intent.id}
              </div>
            </div>
          </div>
          <div className="cx-row" style={{ marginTop: 16 }}>
            <button type="button" className="cx-btn full-mobile" onClick={() => { resetToStore(); onClose?.(); }}>
              Return to Game
            </button>
            <button type="button" className="cx-btn sec" onClick={resetToStore}>
              Buy More Coins
            </button>
          </div>
        </div>
      );
    }

    return (
      <div>
        <div className="cx-summary">
          <div>
            <div style={{ fontWeight: 800, color: '#ffd978' }}>
              Order #{active.intent.id} · <Status s={st} />
            </div>
            <div className="cx-note">
              {active.intent.gc.toLocaleString()} GC + {fmtSc(active.intent.sc)} free SC · <b>${active.intent.amountUsd.toFixed(2)}</b>
            </div>
          </div>
          {countdown && !isTerminalFail && (
            <span className="cx-chip"><Clock size={13} style={{ verticalAlign: 'middle' }} /> Expires {countdown}</span>
          )}
        </div>

        {a.type === 'crypto' && !isTerminalFail && (
          <Readable label="the crypto payment instructions">
            <p className="cx-note">
              Send <b>exactly</b> the amount below on <b>{a.networkLabel}</b>. Your coins credit automatically after {a.confirmationsRequired} confirmations.
            </p>
            <div className="cx-field">
              <span className="cx-hint">1. Exact amount to send ({a.token})</span>
              <div className="cx-mono">
                <span>{a.amount} {a.token}</span>
                <button type="button" className="cx-btn sec" style={{ minHeight: 52, padding: '0 14px' }} onClick={() => copyVal('amt', a.amount)}>
                  {copiedKey === 'amt' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            </div>
            <div className="cx-field">
              <span className="cx-hint">2. Treasury address ({a.networkLabel})</span>
              <div className="cx-mono">
                <span>{a.payTo}</span>
                <button type="button" className="cx-btn sec" style={{ minHeight: 52, padding: '0 14px' }} onClick={() => copyVal('addr', a.payTo)}>
                  {copiedKey === 'addr' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            </div>
            {a.tokenContract && a.chainId && a.amountAtomic && (
              <div className="cx-row">
                <a
                  className="cx-btn sec full-mobile"
                  style={{ textDecoration: 'none' }}
                  href={`ethereum:${a.tokenContract}@${a.chainId}/transfer?address=${encodeURIComponent(a.payTo)}&uint256=${encodeURIComponent(a.amountAtomic)}`}
                >
                  <ExternalLink size={16} /> Open in Wallet App
                </a>
              </div>
            )}
            <p className="cx-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <RefreshCw size={14} /> Waiting for on-chain transfer… checking automatically every 5 seconds.
            </p>
          </Readable>
        )}

        {a.type === 'square_web_payments' && !isTerminalFail && (
          <div className="cx-sq-box">
            <div className="cx-express-row">
              <div id="cx-sq-apple-pay" className="cx-express-slot" />
              <div id="cx-sq-google-pay" className="cx-express-slot" />
              <div id="cx-sq-cashapp-pay" className="cx-express-slot" />
            </div>
            <p className="cx-note" style={{ marginTop: 0 }}>Pay with an express wallet above or enter card details below. Charges are verified server-side.</p>
            <div id="cx-sq-card-container" style={{ minHeight: 48 }} />
            {sqError && <div className="cx-err"><AlertTriangle size={16} /><span>{sqError}</span></div>}
            <div className="cx-row">
              <button type="button" className="cx-btn full-mobile" disabled={!sqReady || busy} onClick={submitSquareCard}>
                <Lock size={16} /> {busy ? 'Processing…' : `Pay $${active.intent.amountUsd.toFixed(2)}`}
              </button>
            </div>
          </div>
        )}

        {a.type === 'sandbox' && !isTerminalFail && (
          <p className="cx-note">Development sandbox order created — awaiting signed provider webhook for <b>{active.intent.id}</b>.</p>
        )}

        {st === 'failed' && (
          <div className="cx-err">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>This payment was declined. No coins were credited and you were not charged.</span>
          </div>
        )}
        {st === 'expired' && (
          <div className="cx-err">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>This payment request expired. Start a new order or contact support with order #{active.intent.id}.</span>
          </div>
        )}
        {st === 'review' && (
          <div className="cx-err">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>Your payment is under manual review by our team. Reference: #{active.intent.id}.</span>
          </div>
        )}

        <div className="cx-row">
          <button type="button" className={isTerminalFail ? 'cx-btn full-mobile' : 'cx-btn sec'} onClick={resetToStore}>
            <ArrowLeft size={16} /> {isTerminalFail ? 'Try Another Payment Method' : 'Change Package or Method'}
          </button>
        </div>
      </div>
    );
  }

  // Filter curated packages: default to 'store' (+ selected rescue pack if passed via initialPackage)
  const visiblePackages = packages.filter((p) => {
    if (showVipVaults) return p.category === 'highroller';
    return p.category === 'store' || (initialPackage?.id && p.id === initialPackage.id);
  });

  // Step 2: Package is selected -> show crisp summary + Payment Method + 1-tap Pay
  if (sel) {
    const selectedOption = options.find((o) => o.key === method);
    return (
      <div>
        <div className="cx-stepper" aria-label="Checkout progress">
          <span className="cx-step">1. Choose Pack</span>
          <span>→</span>
          <span className="cx-step on">2. Pay &amp; Play</span>
        </div>

        <div className="cx-summary">
          <div>
            <div style={{ fontWeight: 800, color: '#ffd978', fontSize: '1.05rem' }}>{sel.title}</div>
            <div className="cx-note">
              <b>{sel.gc.toLocaleString()} GC</b> + <b style={{ color: '#9af0c0' }}>{fmtSc(sel.sc)} free SC</b> · <b>${sel.priceUsd.toFixed(2)}</b>
            </div>
          </div>
          <button type="button" className="cx-btn sec" style={{ minHeight: 52, padding: '0 14px' }} onClick={() => setSel(null)}>
            Change Pack
          </button>
        </div>

        <h2 style={{ color: '#ffd978', fontSize: '1rem', margin: '0 0 8px' }}>Select payment method</h2>
        {options.length === 0 ? (
          <p className="cx-note">No payment methods are currently enabled. Please check back soon.</p>
        ) : (
          <div className="cx-grid">
            {options.map((o) => {
              const Icon = o.provider === 'crypto' ? Coins : o.method === 'cashapp' ? Smartphone : CreditCard;
              return (
                <button
                  key={o.key}
                  type="button"
                  className={`cx-card ${method === o.key ? 'on' : ''}`}
                  onClick={() => { setMethod(o.key); checkoutAnalytics.track('payment_method_selected', { packageId: sel.id, method: o.key }); }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#ffd978' }}>
                    <Icon size={18} />
                    <span>{o.label}</span>
                  </div>
                  <div className="cx-rate">
                    {o.provider === 'crypto' ? 'On-chain verified • 0% fee' : 'Instant server verification'}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="cx-row cx-sticky-cta">
          <button
            type="button"
            className="cx-btn full-mobile"
            disabled={!selectedOption || busy}
            onClick={confirmOrder}
          >
            <Lock size={16} />
            {busy ? 'Creating secure order…' : user ? `Pay $${sel.priceUsd.toFixed(2)} Now` : `Continue to Pay $${sel.priceUsd.toFixed(2)}`}
          </button>
        </div>

        <div className="cx-trust">
          <span><ShieldCheck size={14} style={{ verticalAlign: 'middle' }} /> Server-verified pricing</span>
          <span><Sparkles size={14} style={{ verticalAlign: 'middle' }} /> Instant credit on confirmation</span>
        </div>
      </div>
    );
  }

  // Step 1: Curated Package Grid
  return (
    <div>
      <div className="cx-stepper" aria-label="Checkout progress">
        <span className="cx-step on">1. Choose Pack</span>
        <span>→</span>
        <span className="cx-step">2. Pay &amp; Play</span>
      </div>

      <div className="cx-grid">
        {visiblePackages.map((p) => {
          const gcPerDollar = Math.round(p.gc / Math.max(0.01, p.priceUsd));
          return (
            <button
              key={p.id}
              type="button"
              className={`cx-card ${p.popular ? 'popular' : ''}`}
              onClick={() => { setSel(p); checkoutAnalytics.track('package_selected', { packageId: p.id }); }}
            >
              {(p.popular || p.badge) && (
                <span className="cx-badge">
                  {p.popular ? '★ BEST VALUE' : p.badge}
                </span>
              )}
              <div className="cx-gc">{p.gc.toLocaleString()} GC</div>
              <div className="cx-sc-pill">+ {fmtSc(p.sc)} Free SC</div>
              <div className="cx-note" style={{ fontSize: '.8rem' }}>{p.title}</div>
              <div className="cx-price-row">
                <div>
                  <span className="cx-price">${p.priceUsd.toFixed(2)}</span>
                  {p.originalPriceUsd && p.originalPriceUsd > p.priceUsd && (
                    <span className="cx-strike">${p.originalPriceUsd.toFixed(2)}</span>
                  )}
                </div>
                <span className="cx-rate">{gcPerDollar.toLocaleString()} GC/$1</span>
              </div>
            </button>
          );
        })}
      </div>

      {packages.some((p) => p.category === 'highroller') && (
        <div className="cx-row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
          <button
            type="button"
            className="cx-btn sec"
            style={{ minHeight: 52, fontSize: '.82rem' }}
            onClick={() => setShowVipVaults((v) => !v)}
          >
            {showVipVaults ? '← Back to Standard Packs' : 'High-Roller VIP Vaults ($5k+)'}
          </button>
          <span className="cx-trust" style={{ marginTop: 0 }}>
            <ShieldCheck size={14} /> Server-verified · No purchase necessary
          </span>
        </div>
      )}
    </div>
  );
}

function RedeemPanel({ user, balance, flash, refresh, onRedeemSuccess }) {
  const [methods, setMethods] = useState(null);
  const [dests, setDests] = useState([]);
  const [reds, setReds] = useState([]);
  const [amount, setAmount] = useState('');
  const [destId, setDestId] = useState('');
  const [nd, setNd] = useState({ network: 'base', token: 'USDC', address: '', password: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [m, d, r] = await Promise.all([api.redemptionMethods(), api.destinations(), api.redemptions()]);
    setMethods(m.methods); setDests(d.destinations); setReds(r.redemptions);
  }, []);
  useEffect(() => { load().catch((e) => flash('err', errText(e))); }, [load, flash]);

  const run = async (fn, okText) => {
    setBusy(true);
    try { await fn(); if (okText) flash('ok', okText); await Promise.all([load(), refresh()]); } catch (e) { flash('err', errText(e)); } finally { setBusy(false); }
  };

  if (!methods) return <p className="cx-note">Loading…</p>;
  const verified = user.kycStatus === 'verified';
  const nets = [...new Set((methods.crypto || []).map((c) => c.network))];
  const tokens = (methods.crypto || []).filter((c) => c.network === nd.network).map((c) => c.token);
  return (
    <div>
      <h2 style={{ color: '#ffd978', fontSize: '1.05rem', marginTop: 0 }}>Redeem Sweeps Coins</h2>
      <Readable as="p" className="cx-note" label="the redemption rules">Eligible to redeem now: <b>{fmtSc(balance.scRedeemable)} SC</b> (1 SC = $1.00). Promotional SC must be played through once. Minimum {methods.minSc} SC · maximum {methods.maxSc} SC per request · {methods.dailyLimitSc} SC per day. Gold Coins cannot be redeemed.</Readable>
      {!verified && <div className="cx-err">Identity verification is required before you can redeem. Status: {user.kycStatus}. Contact support to complete verification.</div>}

      <h4>1. Payout address (USDC / USDT)</h4>
      {dests.length === 0 && <p className="cx-note">No saved addresses yet.</p>}
      {dests.map((d) => (
        <div key={d.id} className="cx-row" style={{ margin: '4px 0' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
            <input type="radio" name="dest" checked={destId === d.id} onChange={() => setDestId(d.id)} style={{ width: 22, height: 22 }} />
            <span className="cx-mono">{d.token} · {d.network} · {d.address}</span>
          </label>
          {new Date(d.usable_after) > new Date() && <span className="cx-note">usable after {new Date(d.usable_after).toLocaleString()}</span>}
          <button type="button" className="cx-btn sec" style={{ minHeight: 52 }} disabled={busy} onClick={() => run(() => api.removeDestination(d.id))}>Remove</button>
        </div>
      ))}
      {verified && (
        <details style={{ margin: '10px 0' }}>
          <summary style={{ cursor: 'pointer', minHeight: 52 }}>Add a payout address</summary>
          <div className="cx-row">
            <select className="cx-sel" value={nd.network} onChange={(e) => setNd({ ...nd, network: e.target.value, token: 'USDC' })}>{nets.map((n) => <option key={n} value={n}>{n}</option>)}</select>
            <select className="cx-sel" value={nd.token} onChange={(e) => setNd({ ...nd, token: e.target.value })}>{tokens.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          </div>
          <div className="cx-row"><input className="cx-in" placeholder="0x… wallet address on the selected network" value={nd.address} onChange={(e) => setNd({ ...nd, address: e.target.value.trim() })} /></div>
          <div className="cx-row"><input className="cx-in" type="password" placeholder="Re-enter your password to confirm" autoComplete="current-password" value={nd.password} onChange={(e) => setNd({ ...nd, password: e.target.value })} />
            <button type="button" className="cx-btn" disabled={busy || !nd.address || !nd.password} onClick={() => run(async () => { await api.stepUp(nd.password); await api.addDestination({ network: nd.network, token: nd.token, address: nd.address }); setNd({ ...nd, address: '', password: '' }); }, `Address saved. For your security it can be used after a ${methods.coolingHours ?? 24}-hour cooling period.`)}>Save address</button></div>
          <p className="cx-note">Double-check the network: sending to a wallet on the wrong network can permanently lose funds. New addresses have a security cooling-off period.</p>
        </details>
      )}

      <h4>2. Amount</h4>
      <div className="cx-row">
        <input className="cx-in" inputMode="decimal" placeholder={`SC amount (min ${methods.minSc})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button type="button" className="cx-btn" disabled={busy || !verified || !destId || !amount} onClick={() => run(async () => { const res = await api.redeem({ amountSc: amount, destinationId: destId }); setAmount(''); onRedeemSuccess?.(res); }, 'Redemption request submitted. SC has been reserved while we review it.')}>Request redemption</button>
      </div>

      <h4>Your redemptions</h4>
      {reds.length === 0 ? <p className="cx-note">No redemptions yet.</p> : (
        <table className="cx-table"><thead><tr><th>Date</th><th>Amount</th><th>To</th><th>Status</th><th /></tr></thead><tbody>
          {reds.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleString()}</td><td>{fmtSc(r.amountSc)} SC</td><td>{r.token} {r.destination}</td>
              <td><Status s={r.status} />{r.reason && <div className="cx-note">{r.reason}</div>}{r.txHash && <div className="cx-note cx-mono">{r.txHash}</div>}</td>
              <td>{['pending', 'under_review'].includes(r.status) && <button type="button" className="cx-btn sec" style={{ minHeight: 52 }} disabled={busy} onClick={() => run(() => api.cancelRedemption(r.id), 'Request cancelled and SC returned.')}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}

function HistoryPanel() {
  const [payments, setPayments] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([api.payments(), api.ledger()]).then(([p, l]) => { setPayments(p.payments); setLedger(l.history); }).catch((e) => setErr(errText(e)));
  }, []);
  if (err) return <div className="cx-err">{err}</div>;
  if (!payments) return <p className="cx-note">Loading…</p>;
  return (
    <div>
      <h2 style={{ color: '#ffd978', fontSize: '1.05rem', marginTop: 0 }}>Purchase history</h2>
      {payments.length === 0 ? <p className="cx-note">No purchases yet.</p> : (
        <table className="cx-table"><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Coins</th><th>Status</th></tr></thead><tbody>
          {payments.map((p) => (
            <tr key={p.id}><td>{new Date(p.createdAt).toLocaleString()}</td><td>{p.provider}/{p.method}</td><td>${p.amountUsd.toFixed(2)}</td><td>{p.gc.toLocaleString()} GC + {fmtSc(p.sc)} SC</td><td><Status s={p.status} /></td></tr>
          ))}
        </tbody></table>
      )}
      <h3 style={{ color: '#ffd978', marginTop: 20 }}>Wallet ledger</h3>
      <table className="cx-table"><thead><tr><th>Time</th><th>Type</th><th>Change</th><th>Balance</th></tr></thead><tbody>
        {ledger.map((l) => {
          const sc = l.currency === 'SC';
          const f = (n) => (sc ? (n / 100).toFixed(2) : n.toLocaleString());
          return <tr key={l.id}><td>{new Date(l.created_at).toLocaleString()}</td><td>{l.type.replace(/_/g, ' ')}{l.bucket === 'HOLD' ? ' (hold)' : ''}</td><td>{l.amount > 0 ? '+' : ''}{f(l.amount)} {l.currency}</td><td>{f(l.balance_after)}</td></tr>;
        })}
      </tbody></table>
    </div>
  );
}

function AccountPanel({ flash, refresh }) {
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(30);
  return (
    <div>
      <h2 style={{ color: '#ffd978', fontSize: '1.05rem', marginTop: 0 }}>Free daily entry (no purchase necessary)</h2>
      <p className="cx-note">Claim your free Gold Coins and Sweeps Coins once per day — no purchase required.</p>
      <div className="cx-row"><button type="button" className="cx-btn" disabled={busy} onClick={async () => { setBusy(true); try { const d = await api.dailyFree(); flash('ok', `Claimed ${d.granted.gc.toLocaleString()} GC + ${d.granted.sc.toFixed(2)} SC.`); refresh(); } catch (e) { flash('err', errText(e)); } finally { setBusy(false); } }}><CheckCircle2 size={16} /> Claim free daily entry</button></div>
      <h3 style={{ color: '#ffd978' }}>Free entry request</h3>
      <p className="cx-note">Request the same Sweeps Coin amount included with our smallest Gold Coin package — free, no purchase necessary, once per week. A mail-in option is described in the Official Sweepstakes Rules.</p>
      <div className="cx-row"><button type="button" className="cx-btn sec" disabled={busy} onClick={async () => { setBusy(true); try { const d = await api.freeEntry(); flash('ok', `Free entry granted: ${d.granted.gc.toLocaleString()} GC + ${d.granted.sc.toFixed(2)} SC.`); refresh(); } catch (e) { flash('err', errText(e)); } finally { setBusy(false); } }}>Request free entry</button></div>
      <h3 style={{ color: '#ffd978', marginTop: 24 }}>Responsible play</h3>
      <div className="cx-row">
        <select className="cx-sel" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select>
        <button type="button" className="cx-btn sec" disabled={busy} onClick={async () => { if (!window.confirm(`Block play and purchases for ${days} day(s)? This cannot be undone.`)) return; try { await api.selfExclude(days); flash('ok', 'Self-exclusion is active.'); } catch (e) { flash('err', errText(e)); } }}><Clock size={16} /> Take a break</button>
      </div>
    </div>
  );
}
