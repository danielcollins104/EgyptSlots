import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, ShieldCheck, Wallet, Clock, CheckCircle2, AlertTriangle, Copy, LogOut } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import Readable from './Readable';
import GoogleSignInButton from './GoogleSignInButton';
import BuyCryptoDrawer from './BuyCryptoDrawer';
import MyWalletPanel from './MyWalletPanel';

/**
 * Cashier / Gold Coins Store Modal.
 * Everything shown here is server-authoritative: prices and coin amounts come from the server's package list,
 * coins are credited ONLY after the backend verifies the payment (signed webhook / on-chain), and redemptions
 * (when enabled in sweepstakes mode) are validated, reserved and approved server-side.
 */

const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const DEFAULT_BLOCKED_STATES = ['CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MN', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV'];

const CSS = `
.cx-overlay{position:fixed;inset:0;z-index:9000;background:rgba(4,2,10,.86);display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom));backdrop-filter:blur(6px)}
.cx-panel{width:min(980px,100%);max-height:100%;display:flex;flex-direction:column;background:linear-gradient(180deg,#1a1030,#0c0718);border:1px solid #d4a94a;border-radius:18px;box-shadow:0 0 60px rgba(212,169,74,.25);color:#f4ead2;font-family:'Cinzel',serif;overflow:hidden}
.cx-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid rgba(212,169,74,.35)}
.cx-title{font-size:1.15rem;font-weight:800;letter-spacing:.08em;color:#ffd978;display:flex;gap:8px;align-items:center}
.cx-x{min-width:52px;min-height:52px;background:none;border:0;color:#f4ead2;cursor:pointer}
.cx-wallet{display:flex;flex-wrap:wrap;gap:10px;padding:10px 18px;background:rgba(0,0,0,.28);font-size:.82rem}
.cx-chip{padding:6px 12px;border-radius:999px;border:1px solid rgba(212,169,74,.45);background:rgba(212,169,74,.08)}
.cx-chip b{color:#ffd978}
.cx-tabs{display:flex;gap:6px;padding:10px 18px 0;flex-wrap:wrap}
.cx-tab{min-height:52px;padding:0 18px;border-radius:12px 12px 0 0;border:1px solid rgba(212,169,74,.35);border-bottom:0;background:rgba(255,255,255,.04);color:#cdbf9f;cursor:pointer;font-family:inherit;font-weight:700}
.cx-tab.on{background:linear-gradient(180deg,#d4a94a,#9a7424);color:#1a1030}
.cx-body{padding:16px 18px 20px;overflow:auto;flex:1;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
.cx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}
.cx-pkg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.cx-method-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(225px,1fr));gap:10px}
.cx-card{padding:14px;border-radius:14px;border:1px solid rgba(212,169,74,.4);background:rgba(255,255,255,.04);cursor:pointer;text-align:left;color:inherit;font:inherit;min-height:52px;transition:transform .14s ease,border-color .14s ease,background .14s ease,box-shadow .14s ease}
.cx-card:hover{border-color:rgba(255,217,120,.8);background:rgba(212,169,74,.09);transform:translateY(-1px)}
.cx-card.on{border-color:#ffd978;box-shadow:0 0 0 2px rgba(255,217,120,.5) inset,0 0 22px rgba(255,217,120,.18);background:rgba(212,169,74,.14)}
.cx-card h4{margin:0 0 6px;font-size:.9rem;color:#ffd978}
.cx-pkg-card{display:flex;flex-direction:column;align-items:center;text-align:center;padding:14px 12px 16px;background:linear-gradient(180deg,rgba(28,17,52,.92),rgba(14,8,28,.96))}
.cx-pkg-title{margin:0 0 8px;font-family:'Cinzel',serif;font-size:1.05rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#ffd978}
.cx-pkg-art-wrap{width:112px;height:112px;border-radius:16px;overflow:hidden;border:1px solid rgba(255,217,120,.38);background:#140b26;box-shadow:0 8px 22px rgba(0,0,0,.55);margin:0 auto 10px;display:flex;align-items:center;justify-content:center}
.cx-card.on .cx-pkg-art-wrap{border-color:#ffd978;box-shadow:0 0 18px rgba(255,217,120,.35)}
.cx-pkg-art{width:100%;height:100%;object-fit:cover;display:block}
.cx-price{font-size:1.45rem;font-weight:800;color:#fff6dc;line-height:1.15}
.cx-gc-line{margin-top:4px;font-size:.92rem;font-weight:700;color:#f5c85b}
.cx-method-card{display:flex;align-items:center;gap:12px;padding:12px 14px;text-align:left}
.cx-coin-icon{width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:block;filter:drop-shadow(0 3px 8px rgba(0,0,0,.55))}
.cx-coin-icon-sm{width:28px;height:28px;flex:0 0 28px;border-radius:50%;display:inline-block;vertical-align:middle}
.cx-method-info{min-width:0;display:flex;flex-direction:column;gap:2px}
.cx-method-name{margin:0;font-size:.92rem;font-weight:700;color:#ffd978;line-height:1.25}
.cx-method-sub{font-size:.78rem;color:#c9be9e;line-height:1.3}
.cx-btn{min-height:52px;padding:0 22px;border-radius:12px;border:0;cursor:pointer;font-weight:800;letter-spacing:.04em;background:linear-gradient(180deg,#ffd978,#c8932c);color:#1a1030}
.cx-btn.sec{background:rgba(255,255,255,.08);color:#f4ead2;border:1px solid rgba(212,169,74,.4)}
.cx-btn:disabled{opacity:.5;cursor:not-allowed}
.cx-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
.cx-in,.cx-sel{min-height:52px;padding:0 12px;border-radius:10px;border:1px solid rgba(212,169,74,.45);background:#120a22;color:#f4ead2;font:inherit;min-width:0;flex:1 1 180px}
.cx-note{font-size:.88rem;color:#d3c8aa;line-height:1.65}
.cx-err{padding:10px 12px;border-radius:10px;background:rgba(255,70,70,.12);border:1px solid rgba(255,90,90,.5);color:#ffb3b3;margin:10px 0}
.cx-ok{padding:10px 12px;border-radius:10px;background:rgba(60,200,120,.12);border:1px solid rgba(80,220,140,.5);color:#b5f2cf;margin:10px 0}
.cx-table{width:100%;border-collapse:collapse;font-size:.82rem}
.cx-table th,.cx-table td{padding:8px 6px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left;vertical-align:top}
.cx-status{padding:3px 9px;border-radius:999px;font-size:.72rem;font-weight:700;text-transform:uppercase;background:rgba(255,255,255,.1)}
.cx-status.succeeded,.cx-status.completed{background:rgba(60,200,120,.25);color:#9af0c0}
.cx-status.failed,.cx-status.rejected,.cx-status.cancelled,.cx-status.expired{background:rgba(255,80,80,.22);color:#ffb0b0}
.cx-status.pending,.cx-status.under_review,.cx-status.processing,.cx-status.approved{background:rgba(255,200,60,.22);color:#ffe08a}
.cx-mono{font-family:ui-monospace,Menlo,monospace;word-break:break-all;background:rgba(0,0,0,.35);padding:6px 8px;border-radius:8px}
.cx-legal{font-size:.85rem;color:#d3c8aa;margin-top:14px;line-height:1.7}
.cx-wallet-hero{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;padding:16px 18px;border-radius:16px;background:linear-gradient(145deg,rgba(32,19,60,.95),rgba(14,8,28,.96));border:1px solid rgba(255,217,120,.45)}
.cx-coin-pills{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.cx-coin-pill{display:flex;align-items:center;gap:8px;padding:10px 12px;min-height:52px}
.cx-quote-card{padding:12px 14px;border-radius:12px;background:rgba(12,7,24,.75);border:1px solid rgba(212,169,74,.35);display:flex;flex-direction:column;gap:6px;margin:10px 0}
.cx-quote-row{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:.88rem}
.cx-ramp-box{padding:4px 0}
@media (max-width:640px){.cx-tab{padding:0 12px;flex:1}.cx-btn{width:100%}.cx-pkg-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.cx-pkg-art-wrap{width:88px;height:88px}.cx-method-grid{grid-template-columns:1fr}.cx-coin-pills{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

const CRYPTO_ICON_MAP = {
  cashapp: '/assets/crypto/cashapp.svg',
  btc: '/assets/crypto/btc.svg',
  eth: '/assets/crypto/eth.svg',
  sol: '/assets/crypto/sol.svg',
  usdcbase: '/assets/crypto/usdcbase.svg',
  usdterc20: '/assets/crypto/usdterc20.svg',
  usdttrc20: '/assets/crypto/usdttrc20.svg',
  usdtmatic: '/assets/crypto/usdtmatic.svg',
  usdtbsc: '/assets/crypto/usdtbsc.svg',
  usdcsol: '/assets/crypto/usdcsol.svg',
  usdtsol: '/assets/crypto/usdtsol.svg',
  usdc: '/assets/crypto/usdc.svg',
  usdt: '/assets/crypto/usdt.svg',
};

const resolveMethodIcon = (provider, method, metaIcon) => {
  if (metaIcon) return metaIcon;
  const key = String(method || '').toLowerCase();
  if (key === 'cashapp') return '/assets/crypto/cashapp.svg';
  if (CRYPTO_ICON_MAP[key]) return CRYPTO_ICON_MAP[key];
  if (key.startsWith('usdc')) return '/assets/crypto/usdc.svg';
  if (key.startsWith('usdt')) return '/assets/crypto/usdt.svg';
  return '/assets/crypto/card.svg';
};

const singleWordPackageTitle = (pkg) => {
  const raw = String(pkg?.title || pkg?.id || 'Bundle').trim();
  return raw.split(/\s+/)[0] || 'Bundle';
};

const resolvePackageImage = (pkg) => {
  if (pkg?.image) return pkg.image;
  const price = Number(pkg?.priceUsd || 0);
  if (price >= 99) return '/assets/store/pkg_coins_hoard.jpg';
  if (price >= 19) return '/assets/store/pkg_coins_pile.jpg';
  return '/assets/store/pkg_coins_stack.jpg';
};

const fmtSc = (n) => Number(n || 0).toFixed(2);
const errText = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const Status = ({ s }) => <span className={`cx-status ${s}`}>{String(s).replace('_', ' ')}</span>;

export default function CashierModal({
  isOpen,
  onClose,
  initialTab = 'store',
  initialPackage = null,
  initialIntentId = null,
  onPurchaseSuccess = null,
  onBalanceSync = null,
}) {
  const [entertainmentOnly, setEntertainmentOnly] = useState(true);
  const [redemptionsEnabled, setRedemptionsEnabled] = useState(false);
  const [blockedStates, setBlockedStates] = useState(DEFAULT_BLOCKED_STATES);
  const [geoStatus, setGeoStatus] = useState(null);
  const [loadedPackages, setLoadedPackages] = useState(null);
  const [tab, setTab] = useState(() => (initialTab === 'history' ? 'history' : 'store'));
  const [user, setUser] = useState(null);
  const [balance, setBalance] = useState(null);
  const [cryptoWallet, setCryptoWallet] = useState(null);
  const [canClaimDaily, setCanClaimDaily] = useState(false);
  const [dailyReward, setDailyReward] = useState({ gc: 2000, sc: 1 });
  const [booting, setBooting] = useState(true);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const flash = useCallback((type, text) => setMsg({ type, text }), []);
  const onBalanceSyncRef = useRef(onBalanceSync);
  onBalanceSyncRef.current = onBalanceSync;
  const refreshInFlightRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!api.hasSession()) {
      setUser(null);
      setBalance(null);
      onBalanceSyncRef.current?.(null);
      return null;
    }
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const p = (async () => {
      try {
        const d = await api.me();
        setUser(d.user);
        setBalance(d.balance);
        if (typeof d.canClaimDaily === 'boolean') setCanClaimDaily(d.canClaimDaily);
        if (d.dailyReward) setDailyReward(d.dailyReward);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
        if (typeof d.redemptionsEnabled === 'boolean') setRedemptionsEnabled(d.redemptionsEnabled);
        if (Array.isArray(d.blockedStates)) setBlockedStates(d.blockedStates.map((s) => String(s).toUpperCase()));
        if (d.geo) setGeoStatus(d.geo);
        onBalanceSyncRef.current?.(d);
        api.cryptoWallet().then((w) => setCryptoWallet(w.wallet || null)).catch(() => {});
        return d;
      } catch (err) {
        // Only clear the signed-in UI on a real 401/unauthenticated session;
        // never kick a signed-in user back to the sign-in screen on 429 or transient network errors.
        if (!api.hasSession() || (err instanceof ApiError && err.status === 401)) {
          setUser(null);
          setBalance(null);
          onBalanceSyncRef.current?.(null);
        } else {
          flash('err', errText(err));
        }
        return null;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = p;
    return p;
  }, [flash]);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    setBooting(true);
    const pkgReq = api.packages()
      .then((d) => {
        if (!live || !d) return;
        if (Array.isArray(d.packages)) setLoadedPackages(d.packages);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
        if (typeof d.redemptionsEnabled === 'boolean') setRedemptionsEnabled(d.redemptionsEnabled);
        if (Array.isArray(d.blockedStates)) setBlockedStates(d.blockedStates.map((s) => String(s).toUpperCase()));
        if (d.geo) setGeoStatus(d.geo);
      })
      .catch(() => {});
    Promise.allSettled([pkgReq, refresh()]).finally(() => {
      if (live) setBooting(false);
    });
    return () => { live = false; };
  }, [isOpen, refresh]);

  const scGeoAllowed = geoStatus?.scAllowed !== false;
  const canRedeemTab = !entertainmentOnly && redemptionsEnabled && scGeoAllowed;

  useEffect(() => {
    if (!isOpen) return;
    if (initialTab === 'history') setTab('history');
    else if (initialTab === 'redeem' && canRedeemTab) setTab('redeem');
    else if (initialTab === 'account') setTab('account');
    else setTab('store');
  }, [isOpen, initialTab, canRedeemTab]);

  useEffect(() => {
    if (!canRedeemTab && tab === 'redeem') setTab('store');
  }, [canRedeemTab, tab]);

  if (!isOpen) return null;

  const tabs = canRedeemTab
    ? [['store', 'Buy Gold Coins'], ['wallet', 'My Wallet'], ['redeem', 'Redeem SC'], ['history', 'History'], ['account', 'Account']]
    : [['store', 'Buy Gold Coins'], ['wallet', 'My Wallet'], ['history', 'History'], ['account', 'Account']];

  return (
    <div className="cx-overlay" role="dialog" aria-modal="true" aria-label={entertainmentOnly ? 'Gold Coins Store' : 'Cashier'} onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <style>{CSS}</style>
      <div className="cx-panel">
        <div className="cx-head">
          <div className="cx-title">
            <Wallet size={20} /> {entertainmentOnly ? 'GOLD COINS STORE' : 'CASHIER & REDEMPTION CENTER'}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {user && (
              <button className="cx-btn sec" style={{ minHeight: 52 }} onClick={async () => { await api.logout(); setUser(null); setBalance(null); onBalanceSyncRef.current?.(null); }} title="Sign out"><LogOut size={16} /></button>
            )}
            <button className="cx-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
          </div>
        </div>

        {user && balance && (
          <div className="cx-wallet">
            <span className="cx-chip">Account: <b>{user.email}</b></span>
            <span className="cx-chip">GC: <b>{balance.gc.toLocaleString()}</b></span>
            {cryptoWallet?.enabled && (
              <span className="cx-chip">Crypto Wallet: <b>${Number(cryptoWallet.totalUsd || 0).toFixed(2)}</b></span>
            )}
            {!entertainmentOnly && (
              <>
                <span className="cx-chip">SC: <b>{fmtSc(balance.sc)}</b></span>
                <span className="cx-chip">Redeemable SC: <b>{fmtSc(balance.scRedeemable)}</b></span>
                {balance.scOnHold > 0 && <span className="cx-chip">On hold: <b>{fmtSc(balance.scOnHold)}</b></span>}
                <span className="cx-chip">Identity: <b>{user.kycStatus}</b></span>
              </>
            )}
          </div>
        )}

        <div className="cx-tabs">
          {tabs.map(([k, label]) => (
            <button key={k} className={`cx-tab ${tab === k ? 'on' : ''}`} onClick={() => { setTab(k); setMsg({ type: '', text: '' }); }}>{label}</button>
          ))}
        </div>

        <div className="cx-body">
          {msg.text && <div className={msg.type === 'ok' ? 'cx-ok' : 'cx-err'}>{msg.text}</div>}
          {booting ? <p>Loading…</p> : !user ? (
            <AuthPanel onAuthed={async () => { await refresh(); }} flash={flash} entertainmentOnly={entertainmentOnly} blockedStates={blockedStates} />
          ) : tab === 'store' ? (
            <StorePanel
              user={user}
              flash={flash}
              refresh={refresh}
              entertainmentOnly={entertainmentOnly}
              setEntertainmentOnly={setEntertainmentOnly}
              blockedStates={blockedStates}
              geoStatus={geoStatus}
              initialPackages={loadedPackages}
              initialPackage={initialPackage}
              initialIntentId={initialIntentId}
              onPurchaseSuccess={onPurchaseSuccess}
              onWalletUpdated={setCryptoWallet}
            />
          ) : tab === 'wallet' ? (
            <MyWalletPanel user={user} flash={flash} onWalletUpdated={setCryptoWallet} />
          ) : tab === 'redeem' && canRedeemTab ? (
            <RedeemPanel user={user} balance={balance} flash={flash} refresh={refresh} onOpenWallet={() => setTab('wallet')} />
          ) : tab === 'history' ? (
            <HistoryPanel entertainmentOnly={entertainmentOnly} />
          ) : (
            <AccountPanel
              user={user}
              flash={flash}
              refresh={refresh}
              entertainmentOnly={entertainmentOnly}
              scAllowed={scGeoAllowed}
              canClaimDaily={canClaimDaily}
              dailyReward={dailyReward}
              blockedStates={blockedStates}
            />
          )}
          <Readable as="p" className="cx-legal" label="the legal notice">
            {entertainmentOnly
              ? 'Gold Coins are virtual tokens for entertainment play only. They have no cash value, cannot be redeemed or exchanged for cash or prizes, and all purchases are final. 18+. Please play responsibly.'
              : 'NO PURCHASE NECESSARY. Gold Coins have no cash value. Sweeps Coins are promotional entries, are awarded free with Gold Coin purchases and via the free daily entry, and can only be redeemed after 1x play-through, identity verification and approval. Void where prohibited. 18+. Please play responsibly.'}
          </Readable>
        </div>
      </div>
    </div>
  );
}

function AuthPanel({ onAuthed, flash, entertainmentOnly, blockedStates = DEFAULT_BLOCKED_STATES }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'google_complete'
  const [f, setF] = useState({ email: '', password: '', dob: '', state: '', agree: false, remember: true });
  const [stateRestricted, setStateRestricted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleSignup, setGoogleSignup] = useState(null);
  const [linkTicket, setLinkTicket] = useState(null);
  const [googleResetKey, setGoogleResetKey] = useState(0);
  const stateSelectRef = useRef(null);
  const set = (k) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((prev) => ({ ...prev, [k]: val }));
    if (k === 'state') {
      const blocked = blockedStates.includes(String(val).toUpperCase());
      setStateRestricted(blocked);
      if (!blocked) flash('', '');
    }
  };
  const onGoogleCredential = async (credential) => {
    setBusy(true);
    try {
      const res = await api.googleSignIn({ credential, remember: f.remember });
      if (res.needsProfile) {
        setGoogleSignup({ ticket: res.signupTicket, email: res.profile?.email || '' });
        setMode('google_complete');
        flash('ok', 'Google verified your email. Add your date of birth and state to finish.');
        return;
      }
      if (res.needsLink) {
        setLinkTicket(res.linkTicket);
        setF((prev) => ({ ...prev, email: res.email || prev.email, password: '' }));
        setMode('login');
        flash('ok', `An account already exists for ${res.email}. Enter its password once to link Google.`);
        return;
      }
      flash('', '');
      await onAuthed();
    } catch (err) {
      flash('err', errText(err));
    } finally {
      setBusy(false);
      setGoogleResetKey((k) => k + 1);
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'register' || mode === 'google_complete') {
        if (!f.agree) {
          throw new ApiError(
            400,
            'TERMS',
            entertainmentOnly
              ? 'Please confirm you are of legal age and accept the Terms and Privacy Policy.'
              : 'Please confirm you are of legal age and accept the Terms and Sweepstakes Rules.'
          );
        }
      }
      if (mode === 'google_complete') {
        await api.googleComplete({ signupTicket: googleSignup?.ticket, dob: f.dob, state: f.state, acceptTerms: true, remember: f.remember });
      } else if (mode === 'register') {
        await api.register({ email: f.email, password: f.password, dob: f.dob, state: f.state, remember: f.remember });
      } else {
        await api.login({ email: f.email, password: f.password, remember: f.remember, ...(linkTicket ? { linkTicket } : {}) });
        setLinkTicket(null);
      }
      setStateRestricted(false);
      flash('', '');
      await onAuthed();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTRICTED_JURISDICTION') {
        setStateRestricted(true);
        flash('err', `${f.state || 'That state'} is not currently eligible. Please pick a different state below.`);
        setTimeout(() => stateSelectRef.current?.focus(), 0);
      } else if (err instanceof ApiError && err.code === 'SIGNUP_TICKET_INVALID') {
        setMode('login');
        setGoogleSignup(null);
        flash('err', errText(err));
      } else {
        flash('err', errText(err));
      }
    } finally { setBusy(false); }
  };
  const isSelectedBlocked = stateRestricted || (Boolean(f.state) && blockedStates.includes(f.state));
  const needsProfile = mode === 'register' || mode === 'google_complete';
  return (
    <form onSubmit={submit} style={{ maxWidth: 460 }}>
      <h3 style={{ color: '#ffd978' }}>{mode === 'login' ? 'Sign in to your secure wallet' : mode === 'google_complete' ? 'Finish your Google sign-up' : 'Create your account'}</h3>
      {mode !== 'google_complete' && (
        <GoogleSignInButton resetKey={googleResetKey} onCredential={onGoogleCredential} dividerLabel="or use email" />
      )}
      {mode === 'google_complete' ? (
        <p className="cx-note">Google account: <b>{googleSignup?.email}</b></p>
      ) : (
        <>
          <div className="cx-row"><input className="cx-in" type="email" placeholder="Email" autoComplete="email" value={f.email} onChange={set('email')} required /></div>
          <div className="cx-row"><input className="cx-in" type="password" placeholder="Password (10+ characters)" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={f.password} onChange={set('password')} required /></div>
        </>
      )}
      {needsProfile && (
        <>
          <div className="cx-row">
            <input className="cx-in" type="date" aria-label="Date of birth" value={f.dob} onChange={set('dob')} required />
            <select
              ref={stateSelectRef}
              className="cx-sel"
              aria-label="State of residence"
              value={f.state}
              onChange={set('state')}
              style={isSelectedBlocked ? { borderColor: '#f59e0b' } : undefined}
              required
            >
              <option value="">State of residence</option>
              {US_STATES.map((s) => (
                <option key={s} value={s}>
                  {blockedStates.includes(s) ? `${s} (GC Only · SC Restricted)` : s}
                </option>
              ))}
            </select>
          </div>
          {isSelectedBlocked && (
            <div className="cx-note" style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: 'rgba(217, 155, 38, 0.14)', border: '1px solid rgba(240, 200, 105, 0.35)', color: '#fde68a' }}>
              <b>{f.state}</b> allows full <b>Gold Coins (GC)</b> social play. Sweeps Coin (SC) mode and promotional redemptions are restricted in this state.
            </div>
          )}
          <label className="cx-note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={f.agree} onChange={set('agree')} style={{ width: 24, height: 24 }} />
            {entertainmentOnly
              ? 'I am at least 18, I live in the state selected, and I accept the Terms of Service and Privacy Policy.'
              : 'I am at least 18, I live in the state selected, and I accept the Terms, Privacy Policy and Sweepstakes Official Rules.'}
          </label>
        </>
      )}
      <label className="cx-note" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" checked={f.remember} onChange={set('remember')} style={{ width: 24, height: 24 }} />
        Keep me signed in on this device
      </label>
      <div className="cx-row">
        <button className="cx-btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? (linkTicket ? 'Sign in & link Google' : 'Sign in') : mode === 'google_complete' ? 'Finish & play' : 'Create account'}</button>
        <button type="button" className="cx-btn sec" onClick={() => { setGoogleSignup(null); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'New here? Register' : 'Have an account? Sign in'}</button>
      </div>
    </form>
  );
}

function StorePanel({
  user,
  flash,
  refresh,
  entertainmentOnly,
  setEntertainmentOnly,
  blockedStates = DEFAULT_BLOCKED_STATES,
  geoStatus = null,
  initialPackages = null,
  initialPackage,
  initialIntentId,
  onPurchaseSuccess,
  onWalletUpdated,
}) {
  const [packages, setPackages] = useState(() => (Array.isArray(initialPackages) ? initialPackages : []));
  const [methods, setMethods] = useState({ providers: [], crypto: [] });
  const [wallet, setWallet] = useState(null);
  const [rampOpts, setRampOpts] = useState(null);
  const [selectedCoin, setSelectedCoin] = useState('usdc_base');
  const [coinQuote, setCoinQuote] = useState(null);
  const [autoBuyScreen, setAutoBuyScreen] = useState(null); // { asset, shortfallUsd, recommendedUsd, pkg }
  const [sel, setSel] = useState(null);
  const [method, setMethod] = useState(null);
  const [busy, setBusy] = useState(false);
  const [needsStateChange, setNeedsStateChange] = useState(false);
  const [newState, setNewState] = useState('');
  const [stateSaving, setStateSaving] = useState(false);
  const [active, setActive] = useState(null); // { intent, clientAction }
  const [status, setStatus] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [nowTs, setNowTs] = useState(() => Date.now());
  const poll = useRef(null);
  const creditedRef = useRef(new Set());

  const handleSucceeded = useCallback((payment) => {
    if (!payment || creditedRef.current.has(payment.id)) return;
    creditedRef.current.add(payment.id);
    const creditedSc = Number(payment.sc || 0);
    flash(
      'ok',
      `Payment verified — ${Number(payment.gc || 0).toLocaleString()} Gold Coins have been credited${creditedSc > 0 ? `, along with ${fmtSc(creditedSc)} promotional SC to your cashier wallet` : ''}.`
    );
    refresh();
    onPurchaseSuccess?.({
      goldCoins: payment.gc,
      sweepsCoins: creditedSc,
      amountUsd: payment.amountUsd,
      packageId: payment.packageId,
      intentId: payment.id,
    });
  }, [entertainmentOnly, flash, onPurchaseSuccess, refresh]);

  const pollNow = useCallback(async (id) => {
    try {
      const d = await api.payment(id);
      setStatus(d.payment);
      if (['succeeded', 'failed', 'expired', 'refunded', 'disputed', 'review'].includes(d.payment.status)) {
        clearInterval(poll.current);
        if (d.payment.status === 'succeeded') handleSucceeded(d.payment);
      }
    } catch { /* transient */ }
  }, [handleSucceeded]);

  const startPolling = useCallback((id, intervalMs = 6000) => {
    clearInterval(poll.current);
    poll.current = setInterval(() => { pollNow(id); }, intervalMs);
  }, [pollNow]);

  useEffect(() => {
    if (Array.isArray(initialPackages) && initialPackages.length > 0) {
      setPackages(initialPackages);
    } else {
      api.packages()
        .then((d) => {
          setPackages(d.packages || []);
          if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
        })
        .catch((e) => flash('err', errText(e)));
    }
    api.methods()
      .then((d) => {
        setMethods(d);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
      })
      .catch(() => {});
    Promise.all([
      api.cryptoWallet().catch(() => ({ wallet: null })),
      api.onRampOptions().catch(() => ({ options: null })),
    ]).then(([w, r]) => {
      if (w?.wallet) {
        setWallet(w.wallet);
        onWalletUpdated?.(w.wallet);
        if (w.wallet.preferredAsset) setSelectedCoin(w.wallet.preferredAsset);
      }
      if (r?.options) setRampOpts(r.options);
    });
    return () => clearInterval(poll.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (Array.isArray(initialPackages) && initialPackages.length > 0) {
      setPackages(initialPackages);
    }
  }, [initialPackages]);

  useEffect(() => {
    if (!initialPackage?.id || packages.length === 0) return;
    const match =
      packages.find((p) => p.id === initialPackage.id) ||
      packages.find((p) => Math.round(Number(p.priceUsd) * 100) === Math.round(Number(initialPackage.priceUsd) * 100));
    if (match) setSel(match);
  }, [initialPackage, packages]);

  useEffect(() => {
    if (!initialIntentId) return;
    let alive = true;
    api.payment(initialIntentId)
      .then((d) => {
        if (!alive || !d?.payment) return;
        setActive({ intent: d.payment, clientAction: { type: d.payment.provider } });
        setStatus(d.payment);
        if (d.payment.status === 'succeeded') {
          handleSucceeded(d.payment);
        } else if (d.payment.status === 'pending') {
          startPolling(d.payment.id, 6000);
        }
      })
      .catch((e) => { if (alive) flash('err', errText(e)); });
    return () => { alive = false; };
  }, [initialIntentId, handleSucceeded, startPolling]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || active.clientAction?.type !== 'nowpayments' || status?.status !== 'pending') return;
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, status?.status]);

  const copyText = (val, key) => {
    navigator.clipboard?.writeText(String(val)).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
  };

  const options = useMemo(() => {
    const out = [];
    let hasDirectCashApp = false;
    let hasNowPaymentsBtc = false;
    for (const p of methods.providers || []) {
      if (p.provider === 'crypto' || p.provider === 'square' || p.provider === 'stripe') continue;
      for (const m of p.methods) {
        const meta = p.methodMeta?.[m];
        if (p.provider === 'nowpayments' && m === 'btc') hasNowPaymentsBtc = true;
        const label =
          p.provider === 'nowpayments'
            ? (meta?.label || m.toUpperCase())
            : p.label;
        const subtitle =
          p.provider === 'nowpayments'
            ? (m === 'btc' ? 'Bitcoin (Works with Cash App BTC) · Instant' : `${meta?.networkLabel || 'Crypto'} · Instant`)
            : 'Instant Checkout';
        const icon = resolveMethodIcon(p.provider, m, meta?.icon);
        out.push({ key: `${p.provider}:${m}`, provider: p.provider, method: m, label, subtitle, icon });
      }
    }
    if (!hasDirectCashApp && hasNowPaymentsBtc) {
      out.unshift({
        key: 'cashapp_btc:btc',
        provider: 'nowpayments',
        method: 'btc',
        cashAppGuide: true,
        label: 'Cash App (via Bitcoin)',
        subtitle: 'Send from Cash App USD or BTC balance · Instant',
        icon: '/assets/crypto/cashapp.svg',
      });
    }
    for (const c of methods.crypto || []) {
      for (const t of c.tokens) {
        const tokenKey = `${String(t).toLowerCase()}${c.network === 'base' ? 'base' : c.network === 'polygon' ? 'matic' : c.network === 'ethereum' ? 'erc20' : ''}`;
        out.push({
          key: `crypto:${c.network}:${t}`,
          provider: 'crypto',
          method: t.toLowerCase(),
          network: c.network,
          token: t,
          label: `${t} (${c.label})`,
          subtitle: `Direct On-Chain · ${c.label}`,
          icon: resolveMethodIcon('crypto', tokenKey, null),
        });
      }
    }
    return out;
  }, [methods]);

  useEffect(() => {
    if (!method && options.length === 1) {
      setMethod(options[0].key);
    }
  }, [method, options]);

  const confirm = async () => {
    const o = options.find((x) => x.key === method);
    if (!sel || !o) return;
    setBusy(true);
    try {
      const d = await api.createPayment({ packageId: sel.id, provider: o.provider, method: o.method, network: o.network, token: o.token });
      setActive(d);
      setStatus(d.intent);
      setNeedsStateChange(false);
      startPolling(d.intent.id, 6000);
      flash('', '');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') {
        setNeedsStateChange(true);
      }
      flash('err', errText(e));
    } finally { setBusy(false); }
  };

  const userStateBlocked = Boolean(user?.state && blockedStates.includes(String(user.state).toUpperCase()));
  const geoRestricted = Boolean(geoStatus && geoStatus.scAllowed === false && geoStatus.reason !== 'ACCOUNT_STATE_RESTRICTED');
  const scBlocked = entertainmentOnly || geoRestricted || userStateBlocked;
  const showStatePicker = Boolean((needsStateChange || userStateBlocked) && !geoRestricted);
  const eligibleStates = useMemo(
    () => US_STATES.filter((s) => !blockedStates.includes(s)),
    [blockedStates]
  );

  const handleSaveNewState = async () => {
    if (!newState) return;
    setStateSaving(true);
    try {
      await api.updateState(newState);
      setNeedsStateChange(false);
      setNewState('');
      await refresh();
      flash('ok', `State updated to ${newState}. You can continue checkout now.`);
    } catch (e) {
      flash('err', errText(e));
    } finally {
      setStateSaving(false);
    }
  };

  // Refresh coin quote whenever the player picks a package or coin.
  const refreshWalletQuote = useCallback(async (pkgObj, coinId, { autoOpenIfShort = false } = {}) => {
    if (!pkgObj || !wallet?.enabled) return null;
    try {
      const d = await api.quoteWalletCheckout({ packageId: pkgObj.id, asset: coinId });
      setCoinQuote(d.quote);
      if (autoOpenIfShort && d.quote?.needsTopUp && rampOpts?.onRampEnabled) {
        setAutoBuyScreen({
          asset: coinId,
          shortfallUsd: d.quote.shortfallUsd,
          recommendedUsd: d.quote.recommendedTopUpUsd,
          pkg: pkgObj,
        });
      }
      return d.quote;
    } catch {
      setCoinQuote(null);
      return null;
    }
  }, [wallet?.enabled, rampOpts?.onRampEnabled]);

  useEffect(() => {
    if (sel && wallet?.enabled) {
      refreshWalletQuote(sel, selectedCoin, { autoOpenIfShort: false });
    }
  }, [sel, selectedCoin, wallet?.enabled, refreshWalletQuote]);

  const handleSelectPackage = (pkgObj) => {
    setSel(pkgObj);
    setAutoBuyScreen(null);
    if (wallet?.enabled) {
      refreshWalletQuote(pkgObj, selectedCoin, { autoOpenIfShort: false });
    }
  };

  const handleSelectCoin = async (coinId) => {
    setSelectedCoin(coinId);
    api.setPreferredCoin(coinId).catch(() => {});
    if (sel && wallet?.enabled) {
      await refreshWalletQuote(sel, coinId, { autoOpenIfShort: true });
    }
  };

  const confirmWalletPurchase = async () => {
    if (!sel || !wallet?.enabled) return;
    setBusy(true);
    try {
      const res = await api.checkoutWithWallet({ packageId: sel.id, asset: selectedCoin });
      if (res.wallet) {
        setWallet(res.wallet);
        onWalletUpdated?.(res.wallet);
      }
      handleSucceeded(res.intent);
      setSel(null);
      setCoinQuote(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INSUFFICIENT_CRYPTO_BALANCE' && e.details?.quote) {
        const q = e.details.quote;
        setCoinQuote(q);
        setAutoBuyScreen({
          asset: selectedCoin,
          shortfallUsd: q.shortfallUsd,
          recommendedUsd: q.recommendedTopUpUsd,
          pkg: sel,
        });
      } else {
        if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') setNeedsStateChange(true);
        flash('err', errText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  if (autoBuyScreen && wallet?.enabled) {
    return (
      <BuyCryptoDrawer
        assets={wallet.balances || []}
        options={rampOpts}
        initialAsset={autoBuyScreen.asset}
        initialAmountUsd={autoBuyScreen.recommendedUsd}
        shortfallContext={{
          packageId: autoBuyScreen.pkg.id,
          packageTitle: singleWordPackageTitle(autoBuyScreen.pkg),
          packagePriceUsd: autoBuyScreen.pkg.priceUsd,
          shortfallUsd: autoBuyScreen.shortfallUsd,
        }}
        onBack={() => setAutoBuyScreen(null)}
        onFunded={async () => {
          const w = await api.cryptoWallet().catch(() => null);
          if (w?.wallet) {
            setWallet(w.wallet);
            onWalletUpdated?.(w.wallet);
          }
          setAutoBuyScreen(null);
          flash('ok', `Funds received! Tap Confirm Purchase below to finish ${singleWordPackageTitle(autoBuyScreen.pkg)}.`);
          await refreshWalletQuote(autoBuyScreen.pkg, autoBuyScreen.asset, { autoOpenIfShort: false });
        }}
      />
    );
  }

  if (active) {
    const a = active.clientAction || {};
    const showScLine = !entertainmentOnly && Number(active.intent.sc || 0) > 0;
    return (
      <div>
        <h3 style={{ color: '#ffd978' }}>Payment <Status s={status?.status || 'pending'} /></h3>
        <p className="cx-note">
          Order {active.intent.id} · ${active.intent.amountUsd.toFixed(2)} · {active.intent.gc.toLocaleString()} GC
          {showScLine ? ` + ${fmtSc(active.intent.sc)} free promotional SC` : ''}
        </p>
        {a.type === 'crypto' && (
          <Readable label="the payment instructions">
            <p className="cx-note"><AlertTriangle size={14} /> {a.warning}</p>
            <div className="cx-row"><span>Network:</span> <b>{a.networkLabel}</b> <span>Token:</span> <b>{a.token}</b></div>
            <div>Send exactly:</div>
            <div className="cx-mono">{a.amount} {a.token} <button className="cx-btn sec" style={{ minHeight: 40, marginLeft: 8 }} onClick={() => navigator.clipboard?.writeText(a.amount)}><Copy size={14} /></button></div>
            <div style={{ marginTop: 8 }}>To address:</div>
            <div className="cx-mono">{a.payTo} <button className="cx-btn sec" style={{ minHeight: 40, marginLeft: 8 }} onClick={() => navigator.clipboard?.writeText(a.payTo)}><Copy size={14} /></button></div>
            <p className="cx-note">Token contract: <span className="cx-mono">{a.tokenContract}</span><br />Expires {new Date(a.expiresAt).toLocaleTimeString()} · needs {a.confirmationsRequired} confirmations. Your coins are credited automatically once the payment is verified on-chain — pasting a transaction hash is not required and cannot speed this up.</p>
          </Readable>
        )}
        {a.type === 'nowpayments' && (() => {
          const expMs = a.expiresAt ? Date.parse(a.expiresAt) : NaN;
          const secsLeft = Number.isFinite(expMs) ? Math.max(0, Math.floor((expMs - nowTs) / 1000)) : null;
          const countdown = secsLeft !== null ? `${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, '0')}` : null;
          return (
            <Readable label="the cryptocurrency payment instructions">
              <p className="cx-note"><AlertTriangle size={14} /> {a.warning}</p>
              <div className="cx-row">
                <img
                  src={resolveMethodIcon('nowpayments', a.payCurrency, a.icon)}
                  alt={a.payCurrencyLabel || String(a.payCurrency || '').toUpperCase()}
                  className="cx-coin-icon-sm"
                />
                <span>Asset:</span> <b>{a.payCurrencyLabel || String(a.payCurrency || '').toUpperCase()}</b>
                <span>Network:</span> <b>{a.networkLabel}</b>
                {countdown && status?.status === 'pending' && <span>Expires in: <b>{countdown}</b></span>}
              </div>
              <div>Send exactly:</div>
              <div className="cx-mono">
                {a.payAmount} {String(a.payCurrency || '').toUpperCase()}
                <button type="button" className="cx-btn sec" style={{ minHeight: 40, marginLeft: 8 }} onClick={() => copyText(a.payAmount, 'amt')}>
                  <Copy size={14} /> {copiedKey === 'amt' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div style={{ marginTop: 8 }}>To payment address:</div>
              <div className="cx-mono">
                {a.payAddress}
                <button type="button" className="cx-btn sec" style={{ minHeight: 40, marginLeft: 8 }} onClick={() => copyText(a.payAddress, 'addr')}>
                  <Copy size={14} /> {copiedKey === 'addr' ? 'Copied' : 'Copy'}
                </button>
              </div>
              {a.uriScheme && a.payAddress && (
                <div className="cx-row">
                  <a className="cx-btn sec" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', minHeight: 44 }} href={`${a.uriScheme}:${a.payAddress}?amount=${a.payAmount}`}>
                    Open in {String(a.payCurrency || '').toUpperCase()} wallet ↗
                  </a>
                </div>
              )}
              {String(a.payCurrency || '').toLowerCase() === 'btc' && (
                <div className="cx-ok">
                  <b>Paying with Cash App?</b> Open Cash App &rarr; <b>Money &rarr; Bitcoin &rarr; Send Bitcoin</b>, paste the exact BTC amount and address above (no screenshots needed — coins credit automatically after verified confirmation).
                </div>
              )}
              <p className="cx-note">
                Invoice #{a.paymentId} · {status?.status === 'succeeded' ? 'Verified & credited!' : 'Watching for NOWPayments settlement confirmation…'}
                {' '}Your coins are credited automatically once NOWPayments confirms network settlement — pasting a transaction hash is not required and cannot speed this up.
              </p>
              {(status?.status === 'expired' || secsLeft === 0) && (
                <div className="cx-row">
                  <button type="button" className="cx-btn" disabled={busy} onClick={confirm}>
                    {busy ? 'Generating fresh invoice…' : 'Generate fresh payment address'}
                  </button>
                </div>
              )}
            </Readable>
          );
        })()}
        {a.type === 'sandbox' && <p className="cx-note">Sandbox payment — waiting for a signed provider event. (Development only.)</p>}
        {status?.status === 'failed' && <div className="cx-err">{status?.failureReason === 'player_canceled' ? 'This payment order was canceled. No coins were credited and you were not charged.' : 'This payment failed. No coins were credited and you were not charged by us. You can try again.'}</div>}
        {status?.status === 'expired' && <div className="cx-err">This payment request expired. If you already paid, contact support with your order number.</div>}
        {status?.status === 'review' && <div className="cx-err">Your payment needs a manual check by our team. Your order number: {active.intent.id}.</div>}
        <div className="cx-row">
          {['pending', 'created'].includes(status?.status || 'pending') && (
            <button
              type="button"
              className="cx-btn sec"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await api.cancelPayment(active.intent.id);
                  clearInterval(poll.current);
                  setStatus(res.intent);
                } catch (e) {
                  flash('err', errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Cancel order
            </button>
          )}
          <button type="button" className="cx-btn sec" onClick={() => { clearInterval(poll.current); setActive(null); setStatus(null); }}>Back to store</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {geoRestricted && (
        <div className="cx-err" style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            Sweeps Coin (SC) checkout is unavailable in your detected location
          </div>
          <div style={{ fontSize: '.88rem' }}>
            {geoStatus?.message || 'Your current location is restricted from Sweeps Coin purchases. You can continue playing Gold Coins (GC) social mode.'}
          </div>
        </div>
      )}
      {showStatePicker && (
        <div className="cx-err" style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            {user?.state ? `${user.state} is not currently eligible for Sweeps Coin checkout.` : 'Your selected state is not currently eligible for Sweeps Coin checkout.'} Pick an eligible state to continue:
          </div>
          <div className="cx-row" style={{ margin: 0 }}>
            <select
              className="cx-sel"
              aria-label="Choose an eligible state"
              value={newState}
              onChange={(e) => setNewState(e.target.value)}
            >
              <option value="">Select a different eligible state</option>
              {eligibleStates.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              className="cx-btn"
              disabled={!newState || stateSaving}
              onClick={handleSaveNewState}
            >
              {stateSaving ? 'Updating…' : 'Update state'}
            </button>
          </div>
        </div>
      )}
      <div className="cx-pkg-grid">
        {packages.map((p) => {
          const title = singleWordPackageTitle(p);
          const artSrc = resolvePackageImage(p);
          return (
            <button key={p.id} type="button" className={`cx-card cx-pkg-card ${sel?.id === p.id ? 'on' : ''}`} onClick={() => handleSelectPackage(p)}>
              <h4 className="cx-pkg-title">{title}</h4>
              <div className="cx-pkg-art-wrap">
                <img src={artSrc} alt={`${title} gold and silver coins`} className="cx-pkg-art" loading="lazy" />
              </div>
              <div className="cx-price">${p.priceUsd.toFixed(2)}</div>
              <div className="cx-gc-line">{p.gc.toLocaleString()} GC</div>
              {!scBlocked && Number(p.sc || 0) > 0 && (
                <div style={{ marginTop: 4, fontSize: '.84rem', fontWeight: 700, color: '#6ee7b7' }}>
                  + {Number.isInteger(Number(p.sc)) ? Number(p.sc).toLocaleString() : fmtSc(p.sc)} SC free bonus
                </div>
              )}
              {p.badge && <div className="cx-note">{p.badge}</div>}
            </button>
          );
        })}
      </div>
      {sel && (
        <div style={{ marginTop: 18 }}>
          {wallet?.enabled && (
            <div style={{ marginBottom: 18 }}>
              <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
                <h4 style={{ color: '#ffd978', margin: 0 }}>2. Choose which coin to pay with</h4>
                <span className="cx-note">Default: <b>{(wallet.balances || []).find((b) => b.id === selectedCoin)?.symbol || 'USDC'}</b></span>
              </div>
              <div className="cx-coin-pills" style={{ marginTop: 8 }}>
                {(wallet.balances || []).map((b) => {
                  const enough = b.usdCents >= Math.round(sel.priceUsd * 100) + Math.round((b.networkFeeUsd || 0) * 100);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`cx-card cx-coin-pill ${selectedCoin === b.id ? 'on' : ''}`}
                      onClick={() => handleSelectCoin(b.id)}
                    >
                      <img src={b.icon} alt={b.symbol} className="cx-coin-icon-sm" />
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <span style={{ fontWeight: 700, color: '#ffd978', fontSize: '.9rem' }}>{b.symbol}</span>
                        <span style={{ fontSize: '.74rem', color: enough ? '#6ee7b7' : '#d3c8aa' }}>
                          {enough ? `$${b.usdValue.toFixed(2)} ✓` : `$${b.usdValue.toFixed(2)} · Top up`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {coinQuote && (
                <div className="cx-quote-card">
                  <div className="cx-quote-row">
                    <span>Package</span>
                    <b>{singleWordPackageTitle(sel)} · {sel.gc.toLocaleString()} GC{!scBlocked && Number(sel.sc || 0) > 0 ? ` + ${sel.sc} SC` : ''}</b>
                  </div>
                  <div className="cx-quote-row">
                    <span>Required ({coinQuote.asset.symbol})</span>
                    <b>{coinQuote.requiredDisplay} {coinQuote.asset.symbol} (${coinQuote.totalUsd.toFixed(2)})</b>
                  </div>
                  <div className="cx-quote-row">
                    <span>Network fee</span>
                    <b style={{ color: coinQuote.networkFeeUsd === 0 ? '#6ee7b7' : '#f4ead2' }}>
                      {coinQuote.networkFeeUsd === 0 ? '$0.00 (Free)' : `$${coinQuote.networkFeeUsd.toFixed(2)}`}
                    </b>
                  </div>
                  <div className="cx-quote-row">
                    <span>Your {coinQuote.asset.symbol} balance</span>
                    <b style={{ color: coinQuote.hasSufficientBalance ? '#6ee7b7' : '#fde047' }}>
                      {coinQuote.availableDisplay} {coinQuote.asset.symbol} (${coinQuote.availableUsd.toFixed(2)})
                    </b>
                  </div>
                </div>
              )}

              <div className="cx-row" style={{ marginTop: 12 }}>
                {coinQuote?.needsTopUp ? (
                  <button
                    type="button"
                    className="cx-btn"
                    style={{ width: '100%' }}
                    disabled={busy || !rampOpts?.onRampEnabled}
                    onClick={() => setAutoBuyScreen({
                      asset: selectedCoin,
                      shortfallUsd: coinQuote.shortfallUsd,
                      recommendedUsd: coinQuote.recommendedTopUpUsd,
                      pkg: sel,
                    })}
                  >
                    {rampOpts?.onRampEnabled
                      ? `Buy $${coinQuote.recommendedTopUpUsd.toFixed(2)} in ${coinQuote.asset.symbol} & Complete Purchase`
                      : `Insufficient ${coinQuote.asset.symbol} — Top up in My Wallet`}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cx-btn"
                    style={{ width: '100%' }}
                    disabled={busy || !coinQuote}
                    onClick={confirmWalletPurchase}
                  >
                    {busy
                      ? 'Confirming purchase…'
                      : coinQuote
                      ? `Confirm Purchase · $${coinQuote.totalUsd.toFixed(2)} (${coinQuote.requiredDisplay} ${coinQuote.asset.symbol})`
                      : `Confirm Purchase · $${sel.priceUsd.toFixed(2)}`}
                  </button>
                )}
              </div>
            </div>
          )}

          {options.length > 0 && (
            <details open={!wallet?.enabled} style={{ marginTop: 10 }}>
              <summary style={{ cursor: 'pointer', color: '#d3c8aa', fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center' }}>
                {wallet?.enabled ? 'Or pay from an external crypto wallet' : 'External crypto payment'}
              </summary>
              <div className="cx-method-grid" style={{ marginTop: 8 }}>
                {options.map((o) => (
                  <button key={o.key} type="button" className={`cx-card cx-method-card ${method === o.key ? 'on' : ''}`} onClick={() => setMethod(o.key)}>
                    <img src={o.icon} alt={o.label} className="cx-coin-icon" />
                    <div className="cx-method-info">
                      <div className="cx-method-name">{o.label}</div>
                      {o.subtitle && <div className="cx-method-sub">{o.subtitle}</div>}
                    </div>
                  </button>
                ))}
              </div>
              <div className="cx-row" style={{ marginTop: 14 }}>
                <button type="button" className="cx-btn sec" disabled={!method || busy} onClick={confirm}>
                  {busy ? 'Creating order…' : `Continue to $${sel.priceUsd.toFixed(2)} external checkout`}
                </button>
              </div>
            </details>
          )}
          <p className="cx-note"><ShieldCheck size={14} /> Prices and coin amounts are set by our server. Gold Coins are credited only after verified settlement.</p>
        </div>
      )}
    </div>
  );
}

function RedeemPanel({ user, balance, flash, refresh, onOpenWallet }) {
  const [methods, setMethods] = useState(null);
  const [dests, setDests] = useState([]);
  const [reds, setReds] = useState([]);
  const [compliance, setCompliance] = useState(null);
  const [w9Open, setW9Open] = useState(false);
  const [w9Form, setW9Form] = useState({ legalName: user?.name || '', taxClassification: 'individual', tin: '', address: '', state: user?.state || '', certify: false });
  const [amount, setAmount] = useState('');
  const [ewAsset, setEwAsset] = useState('usdc_base');
  const [destId, setDestId] = useState('');
  const [nd, setNd] = useState({ method: 'crypto', network: 'base', token: 'USDC', currency: 'usdcbase', address: '', password: '' });
  const [googleStepKey, setGoogleStepKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [m, d, r, comp] = await Promise.all([
      api.redemptionMethods(),
      api.destinations(),
      api.redemptions(),
      api.getComplianceStatus().catch(() => ({ compliance: null })),
    ]);
    setMethods(m.methods); setDests(d.destinations); setReds(r.redemptions);
    if (comp?.compliance) setCompliance(comp.compliance);
    const hasNp = (m.methods?.nowpayments || []).length > 0;
    const hasCrypto = (m.methods?.crypto || []).length > 0;
    if (hasNp && !hasCrypto) {
      setNd((prev) => ({ ...prev, method: 'nowpayments', currency: m.methods.nowpayments[0].currency }));
    }
  }, []);
  useEffect(() => { load().catch((e) => flash('err', errText(e))); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, okText) => {
    setBusy(true);
    try { await fn(); if (okText) flash('ok', okText); await Promise.all([load(), refresh()]); } catch (e) { flash('err', errText(e)); } finally { setBusy(false); }
  };

  if (!methods) return <p>Loading…</p>;
  const verified = user.kycStatus === 'verified';
  const npOptions = methods.nowpayments || [];
  const nets = [...new Set((methods.crypto || []).map((c) => c.network))];
  const tokens = (methods.crypto || []).filter((c) => c.network === nd.network).map((c) => c.token);
  const selectedNpAsset = npOptions.find((x) => x.currency === nd.currency) || npOptions[0];
  const addrPlaceholder =
    nd.method === 'nowpayments'
      ? selectedNpAsset?.kind === 'btc'
        ? 'bc1… or 1…/3… Bitcoin address'
        : selectedNpAsset?.kind === 'sol'
        ? 'Solana wallet address'
        : selectedNpAsset?.kind === 'tron'
        ? 'T… Tron TRC-20 address'
        : '0x… wallet address on selected network'
      : '0x… wallet address on the selected network';

  return (
    <div>
      <h3 style={{ color: '#ffd978' }}>Redeem Sweeps Coins</h3>
      <Readable as="p" className="cx-note" label="the redemption rules">Eligible to redeem now: <b>{fmtSc(balance.scRedeemable)} SC</b> (1 SC = $1.00). Promotional SC must be played through once. Minimum {methods.minSc} SC · maximum {methods.maxSc} SC per request · {methods.dailyLimitSc} SC per day. Gold Coins cannot be redeemed.</Readable>
      {methods.cashAppBitcoinEnabled && (
        <div className="cx-ok">
          <b>Redeeming to Cash App?</b> Choose <b>Bitcoin (BTC)</b> via NOWPayments below and paste your Cash App Bitcoin deposit address (found in Cash App under <b>Money &rarr; Bitcoin &rarr; Deposit</b>). Direct Cash App Pay P2P disbursements are not natively available for sweepstakes gaming.
        </div>
      )}
      {!methods.enabled && !methods.nowpaymentsEnabled && (
        <div className="cx-note">Prize redemptions require an approved payout provider configuration on the server.</div>
      )}
      {!verified && <div className="cx-err">Identity verification is required before you can redeem. Status: {user.kycStatus}. Contact support to complete verification.</div>}
      {compliance && (
        <div className="cx-quote-card" style={{ marginTop: 10, marginBottom: 12, borderColor: compliance.w9Status === 'verified' ? 'rgba(52,211,153,.5)' : 'rgba(255,217,120,.45)' }}>
          <div className="cx-row" style={{ justifyContent: 'space-between', margin: 0 }}>
            <div style={{ fontSize: '.84rem' }}>
              <b style={{ color: '#ffd978' }}>IRS Form W-9 &amp; Tax Compliance:</b>{' '}
              Status <b>{String(compliance.w9Status || 'none').toUpperCase()}</b>
              {compliance.w9TinLast4 ? ` (TIN ••••${compliance.w9TinLast4})` : ''}
              {' · '}OFAC: <b>{String(compliance.ofacStatus || 'pending').toUpperCase()}</b>
              {' · '}YTD Prizes: <b>${Number(compliance.ytdRedeemedUsd || 0).toFixed(2)}</b>
              {compliance.form1099Required ? ' (Form 1099-MISC reportable)' : ''}
            </div>
            {compliance.w9Status !== 'verified' && (
              <button type="button" className="cx-btn sec" style={{ minHeight: 38, padding: '0 12px', fontSize: '.78rem' }} onClick={() => setW9Open((v) => !v)}>
                {w9Open ? 'Hide W-9 Form' : 'Submit IRS Form W-9'}
              </button>
            )}
          </div>
          {w9Open && compliance.w9Status !== 'verified' && (
            <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
              <p className="cx-note" style={{ margin: 0 }}>
                IRS Form W-9 is collected and verified prior to your first SC prize redemption. Form 1099-MISC is issued for annual reportable prizes of $600+. Your TIN is hashed immediately (only last 4 digits are retained).
              </p>
              <div className="cx-row" style={{ margin: 0 }}>
                <input className="cx-in" placeholder="Full Legal Name" value={w9Form.legalName} onChange={(e) => setW9Form((p) => ({ ...p, legalName: e.target.value }))} />
                <select className="cx-sel" aria-label="Tax classification" value={w9Form.taxClassification} onChange={(e) => setW9Form((p) => ({ ...p, taxClassification: e.target.value }))}>
                  <option value="individual">Individual / Sole Proprietor</option>
                  <option value="llc">LLC</option>
                  <option value="c_corp">C Corporation</option>
                  <option value="s_corp">S Corporation</option>
                  <option value="partnership">Partnership</option>
                  <option value="trust">Trust / Estate</option>
                </select>
              </div>
              <div className="cx-row" style={{ margin: 0 }}>
                <input className="cx-in" placeholder="Current U.S. Mailing Address" value={w9Form.address} onChange={(e) => setW9Form((p) => ({ ...p, address: e.target.value }))} />
                <select className="cx-sel" aria-label="State" value={w9Form.state} onChange={(e) => setW9Form((p) => ({ ...p, state: e.target.value }))}>
                  <option value="">State</option>
                  {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input className="cx-in" type="password" inputMode="numeric" autoComplete="off" placeholder="9-Digit SSN / EIN" value={w9Form.tin} onChange={(e) => setW9Form((p) => ({ ...p, tin: e.target.value }))} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '.8rem', color: '#e5dcbf' }}>
                <input type="checkbox" checked={w9Form.certify} onChange={(e) => setW9Form((p) => ({ ...p, certify: e.target.checked }))} />
                Under penalties of perjury, I certify that the TIN and information provided are correct and I am a U.S. person.
              </label>
              <button
                type="button"
                className="cx-btn"
                disabled={busy || !w9Form.certify || !w9Form.legalName || !w9Form.tin || !w9Form.address}
                onClick={() => run(async () => {
                  await api.submitW9(w9Form);
                  setW9Form((p) => ({ ...p, tin: '' }));
                  setW9Open(false);
                }, 'IRS Form W-9 submitted securely for compliance verification.')}
              >
                Submit W-9 for Verification
              </button>
            </div>
          )}
        </div>
      )}

      {methods.embeddedWalletEnabled && (
        <div className="cx-quote-card" style={{ marginTop: 12, marginBottom: 16, borderColor: 'rgba(255,217,120,.55)' }}>
          <div className="cx-row" style={{ justifyContent: 'space-between', margin: 0 }}>
            <h4 style={{ color: '#ffd978', margin: 0 }}>⚡ 1-Click Redeem to My Casino Wallet (Fastest)</h4>
            {onOpenWallet && (
              <button type="button" className="cx-btn sec" style={{ minHeight: 40, padding: '0 12px', fontSize: '.78rem' }} onClick={onOpenWallet}>
                Cash Out to Bank →
              </button>
            )}
          </div>
          <p className="cx-note" style={{ margin: '4px 0' }}>
            No wallet addresses to copy or paste. Approved SC prizes settle straight to your casino wallet in USDC (or your chosen coin), where you can cash out directly to your bank account or debit card in 1 click.
          </p>
          <div className="cx-row" style={{ margin: '6px 0' }}>
            {[methods.minSc || 50, 100, Math.floor(Number(balance.scRedeemable || 0))].filter((v, idx, arr) => v >= (methods.minSc || 50) && arr.indexOf(v) === idx).map((preset) => (
              <button key={preset} type="button" className="cx-btn sec" style={{ minHeight: 42, padding: '0 14px' }} onClick={() => setAmount(String(preset))}>
                {preset} SC
              </button>
            ))}
          </div>
          <div className="cx-row" style={{ margin: '6px 0 0' }}>
            <select className="cx-sel" aria-label="Payout coin" value={ewAsset} onChange={(e) => setEwAsset(e.target.value)}>
              {(methods.embeddedWallet || []).map((o) => (
                <option key={o.asset} value={o.asset}>{o.label} ({o.networkLabel})</option>
              ))}
            </select>
            <input className="cx-in" style={{ fontSize: 16 }} inputMode="decimal" placeholder={`SC amount (min ${methods.minSc})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button
              type="button"
              className="cx-btn"
              disabled={busy || !verified || !amount}
              onClick={() => run(async () => {
                await api.redeemToEmbeddedWallet({ amountSc: amount, asset: ewAsset });
                setAmount('');
              }, '1-click redemption submitted! Once approved, prize settles directly into your casino wallet.')}
            >
              Redeem to My Wallet
            </button>
          </div>
        </div>
      )}

      <h4>External Payout Address (Optional)</h4>
      {dests.length === 0 && <p className="cx-note">No saved addresses yet.</p>}
      {dests.map((d) => (
        <div key={d.id} className="cx-row" style={{ margin: '4px 0' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
            <input type="radio" name="dest" checked={destId === d.id} onChange={() => setDestId(d.id)} style={{ width: 22, height: 22 }} />
            <span className="cx-mono">{d.method === 'nowpayments' ? 'NOWPayments · ' : ''}{d.token} · {d.network} · {d.address}</span>
          </label>
          {new Date(d.usable_after) > new Date() && <span className="cx-note">usable after {new Date(d.usable_after).toLocaleString()}</span>}
          <button className="cx-btn sec" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(() => api.removeDestination(d.id))}>Remove</button>
        </div>
      ))}
      {verified && (
        <details style={{ margin: '10px 0' }}>
          <summary style={{ cursor: 'pointer', minHeight: 44 }}>Add a payout address</summary>
          {npOptions.length > 0 && nets.length > 0 && (
            <div className="cx-row">
              <select className="cx-sel" value={nd.method} onChange={(e) => setNd({ ...nd, method: e.target.value })}>
                <option value="nowpayments">Cryptocurrency via NOWPayments (BTC / ETH / SOL / USDC / USDT)</option>
                <option value="crypto">Direct On-Chain Stablecoin (USDC / USDT)</option>
              </select>
            </div>
          )}
          {nd.method === 'nowpayments' && npOptions.length > 0 ? (
            <div className="cx-row">
              <select className="cx-sel" value={nd.currency} onChange={(e) => setNd({ ...nd, currency: e.target.value })}>
                {npOptions.map((o) => <option key={o.currency} value={o.currency}>{o.label} ({o.networkLabel})</option>)}
              </select>
            </div>
          ) : (
            <div className="cx-row">
              <select className="cx-sel" value={nd.network} onChange={(e) => setNd({ ...nd, network: e.target.value, token: 'USDC' })}>{nets.map((n) => <option key={n} value={n}>{n}</option>)}</select>
              <select className="cx-sel" value={nd.token} onChange={(e) => setNd({ ...nd, token: e.target.value })}>{tokens.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            </div>
          )}
          <div className="cx-row"><input className="cx-in" placeholder={addrPlaceholder} value={nd.address} onChange={(e) => setNd({ ...nd, address: e.target.value.trim() })} /></div>
          {user.hasPassword === false ? (
            <div className="cx-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <p className="cx-note">{nd.address ? 'Confirm it is you with Google to save this address:' : 'Enter an address, then confirm with Google.'}</p>
              {nd.address && (
                <GoogleSignInButton
                  text="signin_with"
                  divider={false}
                  resetKey={googleStepKey}
                  onCredential={(credential) => run(async () => {
                    try {
                      await api.stepUpGoogle(credential);
                      const payload = nd.method === 'nowpayments'
                        ? { method: 'nowpayments', currency: nd.currency, address: nd.address }
                        : { method: 'crypto', network: nd.network, token: nd.token, address: nd.address };
                      await api.addDestination(payload);
                      setNd({ ...nd, address: '', password: '' });
                    } finally {
                      setGoogleStepKey((k) => k + 1);
                    }
                  }, `Address saved. For your security it can be used after a ${methods.coolingHours ?? 24}-hour cooling period.`)}
                />
              )}
            </div>
          ) : (
          <div className="cx-row"><input className="cx-in" type="password" placeholder="Re-enter your password to confirm" autoComplete="current-password" value={nd.password} onChange={(e) => setNd({ ...nd, password: e.target.value })} />
            <button className="cx-btn" disabled={busy || !nd.address || !nd.password} onClick={() => run(async () => {
              await api.stepUp(nd.password);
              const payload = nd.method === 'nowpayments'
                ? { method: 'nowpayments', currency: nd.currency, address: nd.address }
                : { method: 'crypto', network: nd.network, token: nd.token, address: nd.address };
              await api.addDestination(payload);
              setNd({ ...nd, address: '', password: '' });
            }, `Address saved. For your security it can be used after a ${methods.coolingHours ?? 24}-hour cooling period.`)}>Save address</button></div>
          )}
          <p className="cx-note">Double-check the network: sending to a wallet on the wrong network can permanently lose funds. New addresses have a security cooling-off period.</p>
        </details>
      )}

      <h4>2. Amount</h4>
      <div className="cx-row">
        <input className="cx-in" inputMode="decimal" placeholder={`SC amount (min ${methods.minSc})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button className="cx-btn" disabled={busy || !verified || !destId || !amount} onClick={() => run(async () => { await api.redeem({ amountSc: amount, destinationId: destId }); setAmount(''); }, 'Redemption request submitted. SC has been reserved while we review it.')}>Request redemption</button>
      </div>

      <h4>Your redemptions</h4>
      {reds.length === 0 ? <p className="cx-note">No redemptions yet.</p> : (
        <table className="cx-table"><thead><tr><th>Date</th><th>Amount</th><th>To</th><th>Status</th><th /></tr></thead><tbody>
          {reds.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleString()}</td><td>{fmtSc(r.amountSc)} SC</td><td>{r.token} ({r.network}) {r.destination}</td>
              <td><Status s={r.status} />{r.nowpayments?.status && <div className="cx-note">NOWPayments: {r.nowpayments.status}</div>}{r.reason && <div className="cx-note">{r.reason}</div>}{r.txHash && <div className="cx-note cx-mono">{r.txHash}</div>}</td>
              <td>{['pending', 'under_review'].includes(r.status) && <button className="cx-btn sec" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(() => api.cancelRedemption(r.id), 'Request cancelled and SC returned.')}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}

function HistoryPanel({ entertainmentOnly }) {
  const [payments, setPayments] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([api.payments(), api.ledger()]).then(([p, l]) => { setPayments(p.payments); setLedger(l.history); }).catch((e) => setErr(errText(e)));
  }, []);
  if (err) return <div className="cx-err">{err}</div>;
  if (!payments) return <p>Loading…</p>;
  return (
    <div>
      <h3 style={{ color: '#ffd978' }}>Purchase history</h3>
      {payments.length === 0 ? <p className="cx-note">No purchases yet.</p> : (
        <table className="cx-table"><thead><tr><th>Order ID / Ref</th><th>Created / Completed</th><th>Method</th><th>Amount</th><th>Coins</th><th>Status</th></tr></thead><tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td className="cx-mono">{p.id}{p.providerRef ? <div className="cx-note">ref: {p.providerRef}</div> : null}</td>
              <td><div>{new Date(p.createdAt).toLocaleString()}</div>{p.creditedAt && <div className="cx-note">Settled: {new Date(p.creditedAt).toLocaleString()}</div>}</td>
              <td>{p.provider}/{p.method}</td>
              <td>${p.amountUsd.toFixed(2)}</td>
              <td>{p.gc.toLocaleString()} GC{!entertainmentOnly && Number(p.sc || 0) > 0 ? ` + ${fmtSc(p.sc)} SC` : ''}</td>
              <td><Status s={p.status} />{p.failureReason && <div className="cx-note">{p.failureReason}</div>}</td>
            </tr>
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

function AccountPanel({
  user,
  flash,
  refresh,
  entertainmentOnly,
  scAllowed = true,
  canClaimDaily = true,
  dailyReward = { gc: 2000, sc: 1 },
  blockedStates = DEFAULT_BLOCKED_STATES,
}) {
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(30);
  const [selectedState, setSelectedState] = useState(() => user?.state || '');
  useEffect(() => {
    if (user?.state) setSelectedState(user.state);
  }, [user?.state]);
  const eligibleStates = useMemo(
    () => US_STATES.filter((s) => !blockedStates.includes(s)),
    [blockedStates]
  );
  const showScReward = !entertainmentOnly && scAllowed && Number(dailyReward?.sc ?? 1) > 0;
  const rewardScAmt = showScReward ? Number(dailyReward?.sc ?? 1) : 0;
  const rewardGcAmt = Number(dailyReward?.gc ?? 2000);
  return (
    <div>
      <h3 style={{ color: '#ffd978' }}>
        {showScReward ? 'Free Daily Bonus Coin (no purchase necessary)' : 'Free Daily Gold Coins'}
      </h3>
      <p className="cx-note">
        {showScReward
          ? `Click to claim your free ${rewardScAmt.toFixed(2)} SC coin + ${rewardGcAmt.toLocaleString()} GC once per UTC day — no purchase required.`
          : `Click to claim your free ${rewardGcAmt.toLocaleString()} Gold Coins once per UTC day — no purchase required.`}
      </p>
      <div className="cx-row">
        {canClaimDaily ? (
          <button
            className="cx-btn"
            disabled={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              try {
                const d = await api.dailyFree();
                flash(
                  'ok',
                  d.granted.sc > 0
                    ? `Claimed your Free Daily Bonus Coin: +${d.granted.sc.toFixed(2)} SC & +${d.granted.gc.toLocaleString()} GC!`
                    : `Claimed +${d.granted.gc.toLocaleString()} GC!`
                );
                await refresh();
              } catch (e) {
                flash('err', errText(e));
                await refresh();
              } finally { setBusy(false); }
            }}
          >
            <CheckCircle2 size={16} />{' '}
            {busy
              ? 'Claiming…'
              : showScReward
              ? `Claim Free Daily Bonus Coin (+${rewardScAmt.toFixed(2)} SC)`
              : `Claim Free Daily Gold Coins (+${rewardGcAmt.toLocaleString()} GC)`}
          </button>
        ) : (
          <div className="cx-ok" style={{ margin: 0, width: '100%' }}>
            ✓ Today&apos;s Free Daily Bonus Coin has been claimed and credited to your wallet. Check back after 00:00 UTC tomorrow!
          </div>
        )}
      </div>
      {!entertainmentOnly && <p className="cx-note">Alternate mail-in entry: see the Official Sweepstakes Rules.</p>}

      <h3 style={{ color: '#ffd978', marginTop: 24 }}>State of residence</h3>
      <p className="cx-note">
        Current state: <b>{user?.state || 'Not set'}</b>. If your state is restricted or you selected the wrong one, you can choose another eligible US state below.
      </p>
      <div className="cx-row">
        <select
          className="cx-sel"
          aria-label="State of residence"
          value={selectedState}
          onChange={(e) => setSelectedState(e.target.value)}
        >
          <option value="">Select eligible US state</option>
          {eligibleStates.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button
          type="button"
          className="cx-btn sec"
          disabled={busy || !selectedState || selectedState === user?.state}
          onClick={async () => {
            setBusy(true);
            try {
              await api.updateState(selectedState);
              await refresh();
              flash('ok', `State updated to ${selectedState}.`);
            } catch (e) {
              flash('err', errText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Update state
        </button>
      </div>

      <h3 style={{ color: '#ffd978', marginTop: 24 }}>Responsible play</h3>
      <div className="cx-row">
        <select className="cx-sel" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select>
        <button className="cx-btn sec" disabled={busy} onClick={async () => { if (!window.confirm(`Block play and purchases for ${days} day(s)? This cannot be undone.`)) return; try { await api.selfExclude(days); flash('ok', 'Self-exclusion is active.'); } catch (e) { flash('err', errText(e)); } }}><Clock size={16} /> Take a break</button>
      </div>
    </div>
  );
}
