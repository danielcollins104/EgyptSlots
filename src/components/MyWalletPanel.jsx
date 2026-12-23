import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Copy, ExternalLink, Lock, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import BuyCryptoDrawer from './BuyCryptoDrawer';
import GoogleSignInButton from './GoogleSignInButton';

const errMsg = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/**
 * Embedded Non-Custodial Wallet Panel ("My Wallet").
 * Shows live crypto balances, 1-click Buy Crypto, 1-click Cash Out to Bank/Debit Card (Off-Ramp),
 * step-up-gated recovery metadata (never exposing private keys), and complete transaction history.
 */
export default function MyWalletPanel({ user, flash, onWalletUpdated, onGoToStore }) {
  const [wallet, setWallet] = useState(null);
  const [rampOpts, setRampOpts] = useState(null);
  const [onRampList, setOnRampList] = useState([]);
  const [offRampList, setOffRampList] = useState([]);
  const [mode, setMode] = useState('overview'); // 'overview' | 'buy' | 'cashout'
  const [selectedAsset, setSelectedAsset] = useState('usdc_base');
  const [cashoutUsd, setCashoutUsd] = useState('25');
  const [payoutMethod, setPayoutMethod] = useState('bank_ach');
  const [password, setPassword] = useState('');
  const [googleKey, setGoogleKey] = useState(0);
  const [activeOffRamp, setActiveOffRamp] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [copiedAddr, setCopiedAddr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async ({ syncPending = true } = {}) => {
    const [w, opts, onr, off] = await Promise.all([
      api.cryptoWallet(),
      api.onRampOptions(),
      api.onRampOrders().catch(() => ({ orders: [] })),
      api.offRampOrders().catch(() => ({ orders: [] })),
    ]);
    let orders = onr.orders || [];
    let walletData = w.wallet;
    if (syncPending) {
      const pendingMp = orders.filter((o) => o.provider === 'moonpay' && o.status !== 'completed' && o.status !== 'failed').slice(0, 3);
      if (pendingMp.length > 0) {
        const synced = await Promise.all(pendingMp.map((o) => api.syncOnRampOrder(o.id).catch(() => null)));
        if (synced.some((s) => s?.order?.status === 'completed')) {
          const [w2, onr2] = await Promise.all([
            api.cryptoWallet(),
            api.onRampOrders().catch(() => ({ orders })),
          ]);
          walletData = w2.wallet;
          orders = onr2.orders || orders;
        }
      }
    }
    setWallet(walletData);
    setRampOpts(opts.options);
    setOnRampList(orders);
    setOffRampList(off.orders || []);
    if (walletData?.preferredAsset) setSelectedAsset(walletData.preferredAsset);
    onWalletUpdated?.(walletData);
  }, [onWalletUpdated]);

  useEffect(() => {
    load().catch((e) => flash?.('err', errMsg(e)));
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyAddr = (addr, key) => {
    navigator.clipboard?.writeText(String(addr)).catch(() => {});
    setCopiedAddr(key);
    setTimeout(() => setCopiedAddr((c) => (c === key ? '' : c)), 1600);
  };

  if (!wallet) return <p className="cx-note">Setting up your secure casino wallet…</p>;

  if (mode === 'buy') {
    return (
      <BuyCryptoDrawer
        assets={wallet.balances || []}
        options={rampOpts}
        initialAsset={selectedAsset}
        initialAmountUsd={25}
        onBack={() => setMode('overview')}
        onFunded={async () => {
          flash?.('ok', 'Crypto added to your casino wallet!');
          await load();
          setMode('overview');
        }}
      />
    );
  }

  const submitCashOut = async (stepUpFn) => {
    setBusy(true);
    try {
      await stepUpFn();
      const usdNum = Number(cashoutUsd);
      if (!Number.isFinite(usdNum) || usdNum < 10) {
        throw new ApiError(400, 'INVALID_AMOUNT', 'Minimum cash-out is $10.00.');
      }
      const d = await api.createOffRampOrder({
        asset: selectedAsset,
        fiatUsdCents: Math.round(usdNum * 100),
        payoutMethod,
      });
      setActiveOffRamp(d.order);
      setPassword('');
      flash?.('ok', 'Cash-out initiated! Follow the partner prompt if shown.');
      await load();
    } catch (e) {
      flash?.('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'cashout') {
    const assetBal = (wallet.balances || []).find((b) => b.id === selectedAsset);
    return (
      <div>
        <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
          <button type="button" className="cx-btn sec" style={{ minHeight: 44 }} onClick={() => { setMode('overview'); setActiveOffRamp(null); }}>
            ← Back to Wallet
          </button>
          <span className="cx-chip">Available: <b>${(assetBal?.usdValue || 0).toFixed(2)}</b></span>
        </div>

        <h3 style={{ color: '#ffd978', margin: '10px 0 6px' }}>Cash Out to Bank or Debit Card</h3>
        <p className="cx-note">
          Convert crypto in your casino wallet directly to USD via our licensed payout partner (Bank ACH or Instant Debit Card).
        </p>

        {user?.kycStatus !== 'verified' && (
          <div className="cx-err">Identity verification (KYC) is required before cashing out to a bank account or card.</div>
        )}

        {activeOffRamp ? (
          <div className="cx-quote-card" style={{ marginTop: 12 }}>
            <div className="cx-quote-row"><span>Cash-Out Order</span><span className="cx-mono">{activeOffRamp.id}</span></div>
            <div className="cx-quote-row"><span>Amount</span><b>${activeOffRamp.fiatUsd.toFixed(2)} ({activeOffRamp.cryptoDisplay} {activeOffRamp.symbol})</b></div>
            <div className="cx-quote-row"><span>Fee</span><b>${activeOffRamp.feeUsd.toFixed(2)}</b></div>
            <div className="cx-quote-row"><span>Estimated Payout</span><b style={{ color: '#6ee7b7' }}>${activeOffRamp.netPayoutUsd.toFixed(2)} USD</b></div>
            <div className="cx-quote-row"><span>Status</span><span className={`cx-status ${activeOffRamp.status}`}>{activeOffRamp.status}</span></div>
            {activeOffRamp.sessionUrl && (
              <div className="cx-row" style={{ marginTop: 12 }}>
                <a className="cx-btn" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', width: '100%' }} href={activeOffRamp.sessionUrl} target="_blank" rel="noopener noreferrer">
                  Complete Bank / Card Payout <ExternalLink size={16} />
                </a>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="cx-row">
              <select className="cx-sel" aria-label="Coin to cash out" value={selectedAsset} onChange={(e) => setSelectedAsset(e.target.value)}>
                {(wallet.balances || []).map((b) => (
                  <option key={b.id} value={b.id}>{b.label} — {b.amountDisplay} {b.symbol} (${b.usdValue.toFixed(2)})</option>
                ))}
              </select>
              <select className="cx-sel" aria-label="Payout rail" value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value)}>
                <option value="bank_ach">Bank Account (ACH · Lowest Fee)</option>
                <option value="instant_debit">Instant Debit Card Push</option>
              </select>
            </div>
            <div className="cx-row">
              <input
                className="cx-in"
                style={{ fontSize: 16 }}
                inputMode="decimal"
                placeholder="USD amount (min $10)"
                value={cashoutUsd}
                onChange={(e) => setCashoutUsd(e.target.value)}
              />
            </div>

            {user?.hasPassword === false ? (
              <div style={{ marginTop: 10 }}>
                <p className="cx-note">Confirm with Google to authorize this cash-out:</p>
                <GoogleSignInButton
                  text="signin_with"
                  divider={false}
                  resetKey={googleKey}
                  onCredential={(cred) => submitCashOut(async () => {
                    try { await api.stepUpGoogle(cred); } finally { setGoogleKey((k) => k + 1); }
                  })}
                />
              </div>
            ) : (
              <div className="cx-row">
                <input
                  className="cx-in"
                  type="password"
                  style={{ fontSize: 16 }}
                  placeholder="Re-enter password to authorize"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="cx-btn"
                  disabled={busy || !password || user?.kycStatus !== 'verified' || !rampOpts?.offRampEnabled}
                  onClick={() => submitCashOut(() => api.stepUp(password))}
                >
                  {busy ? 'Authorizing…' : `Cash Out $${Number(cashoutUsd || 0).toFixed(2)}`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div>
      {/* Hero Portfolio Card */}
      <div className="cx-wallet-hero">
        <div>
          <div className="cx-note" style={{ textTransform: 'uppercase', letterSpacing: '.08em', fontSize: '.74rem' }}>
            My Casino Crypto Wallet · {wallet.provider === 'turnkey' ? 'Enclave Protected' : wallet.provider === 'privy' ? 'TEE Protected' : 'Active'}
          </div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: '#fff6dc', lineHeight: 1.15, marginTop: 4 }}>
            ${Number(wallet.totalUsd || 0).toFixed(2)} <span style={{ fontSize: '.9rem', color: '#ffd978' }}>USD</span>
          </div>
          <div className="cx-note" style={{ marginTop: 4 }}>
            Ready for 1-click Gold Coin purchases or cash-out to your bank.
          </div>
        </div>
        <div className="cx-row" style={{ margin: 0 }}>
          {rampOpts?.onRampEnabled ? (
            <button type="button" className="cx-btn" onClick={() => setMode('buy')}>
              <Plus size={16} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Buy Crypto
            </button>
          ) : (
            <button type="button" className="cx-btn" onClick={() => onGoToStore?.()}>
              <Plus size={16} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Buy Gold Coins (Cash App / Crypto)
            </button>
          )}
          {rampOpts?.offRampEnabled && (
            <button type="button" className="cx-btn sec" onClick={() => setMode('cashout')}>
              <ArrowUpRight size={16} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Cash Out
            </button>
          )}
          <button type="button" className="cx-btn sec" style={{ minWidth: 52 }} onClick={() => load()} aria-label="Refresh wallet">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {Number(wallet.totalUsd || 0) > 0 && (
        <div className="cx-ok" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span>
            You have <b>${Number(wallet.totalUsd).toFixed(2)}</b> in your Casino Crypto Wallet! Convert it to Gold Coins &amp; bonus SC in 1 click in the Store.
          </span>
          {onGoToStore && (
            <button type="button" className="cx-btn" style={{ minHeight: 42, padding: '0 14px' }} onClick={() => onGoToStore()}>
              Buy Gold Coins Now →
            </button>
          )}
        </div>
      )}

      {wallet.status === 'frozen' && (
        <div className="cx-err">Your wallet is currently frozen ({wallet.freezeReason || 'security review'}). Please contact support.</div>
      )}

      {/* Supported Coins Grid */}
      <h4 style={{ color: '#ffd978', margin: '16px 0 8px' }}>Your Coins</h4>
      <div className="cx-method-grid">
        {(wallet.balances || []).map((b) => (
          <div key={b.id} className={`cx-card cx-method-card ${wallet.preferredAsset === b.id ? 'on' : ''}`} style={{ cursor: 'default', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <img src={b.icon} alt={b.symbol} className="cx-coin-icon" />
              <div className="cx-method-info">
                <div className="cx-method-name">{b.label}</div>
                <div className="cx-method-sub"><b>{b.amountDisplay} {b.symbol}</b> · ${b.usdValue.toFixed(2)}</div>
              </div>
            </div>
            {rampOpts?.onRampEnabled ? (
              <button
                type="button"
                className="cx-btn sec"
                style={{ minHeight: 40, padding: '0 12px', fontSize: '.78rem' }}
                onClick={() => { setSelectedAsset(b.id); setMode('buy'); }}
              >
                + Buy
              </button>
            ) : b.address ? (
              <button
                type="button"
                className="cx-btn sec"
                style={{ minHeight: 40, padding: '0 12px', fontSize: '.78rem' }}
                onClick={() => copyAddr(b.address, `coin_${b.id}`)}
              >
                <Copy size={13} /> {copiedAddr === `coin_${b.id}` ? 'Copied' : 'Address'}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      {/* Optional Receive Address & Recovery Details (auto-open when on-ramp is off so users can still copy addresses) */}
      <details open={!rampOpts?.onRampEnabled} style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', color: '#ffd978', fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Lock size={15} /> Deposit Addresses &amp; Wallet Recovery (Advanced)
        </summary>
        <div className="cx-quote-card" style={{ marginTop: 8 }}>
          <p className="cx-note" style={{ marginTop: 0 }}>
            <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Your keys are secured inside hardware enclaves — EgyptSlots never stores private keys.
          </p>
          {wallet.addresses && Object.entries(wallet.addresses).map(([k, addr]) => (
            <div key={k} className="cx-row" style={{ margin: '6px 0' }}>
              <span style={{ minWidth: 64, textTransform: 'uppercase', fontSize: '.76rem', color: '#ffd978' }}>{k}</span>
              <span className="cx-mono" style={{ flex: 1, fontSize: '.75rem' }}>{addr}</span>
              <button type="button" className="cx-btn sec" style={{ minHeight: 40 }} onClick={() => copyAddr(addr, k)}>
                <Copy size={14} /> {copiedAddr === k ? 'Copied' : 'Copy'}
              </button>
            </div>
          ))}
          {!recovery && user?.hasPassword !== false && (
            <div className="cx-row" style={{ marginTop: 10 }}>
              <input className="cx-in" type="password" style={{ fontSize: 16 }} placeholder="Re-enter password to view recovery details" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button
                type="button"
                className="cx-btn sec"
                disabled={busy || !password}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.stepUp(password);
                    const d = await api.walletRecovery();
                    setRecovery(d.recovery);
                    setPassword('');
                  } catch (e) { flash?.('err', errMsg(e)); } finally { setBusy(false); }
                }}
              >
                View Recovery Status
              </button>
            </div>
          )}
          {recovery && (
            <div className="cx-ok" style={{ marginTop: 10 }}>
              <b>{recovery.custodyModel}</b><br />
              {recovery.recoveryProcedure}
            </div>
          )}
        </div>
      </details>

      {/* Crypto Activity Timeline */}
      <h4 style={{ color: '#ffd978', margin: '18px 0 8px' }}>Wallet Activity</h4>
      {wallet.transactions?.length === 0 && onRampList.length === 0 && offRampList.length === 0 ? (
        <p className="cx-note">
          {rampOpts?.onRampEnabled
            ? <>No crypto wallet activity yet. Click <b>Buy Crypto</b> above to get started in seconds.</>
            : <>No embedded wallet activity yet. Use <b>Buy Gold Coins (Cash App / Crypto)</b> above for instant checkout.</>}
        </p>
      ) : (
        <table className="cx-table">
          <thead><tr><th>Date</th><th>Activity</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {onRampList.filter((o) => o.status !== 'completed').map((o) => (
              <tr key={o.id}>
                <td>{new Date(o.createdAt).toLocaleString()}</td>
                <td><ArrowDownToLine size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />Buy {o.symbol} (${o.fiatUsd.toFixed(2)})</td>
                <td>+{o.expectedCryptoDisplay} {o.symbol}</td>
                <td><span className={`cx-status ${o.status}`}>{o.status}</span></td>
              </tr>
            ))}
            {offRampList.map((o) => (
              <tr key={o.id}>
                <td>{new Date(o.createdAt).toLocaleString()}</td>
                <td><ArrowUpRight size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />Cash Out to {o.payoutMethod.replace('_', ' ')}</td>
                <td>-${o.fiatUsd.toFixed(2)} ({o.cryptoDisplay} {o.symbol})</td>
                <td><span className={`cx-status ${o.status}`}>{o.status}</span></td>
              </tr>
            ))}
            {(wallet.transactions || []).map((t) => (
              <tr key={t.id}>
                <td>{new Date(t.createdAt).toLocaleString()}</td>
                <td>{t.type.replace(/_/g, ' ')}</td>
                <td style={{ color: String(t.amountDisplay).startsWith('-') ? '#ffb3b3' : '#9af0c0', fontWeight: 700 }}>
                  {String(t.amountDisplay).startsWith('-') ? '' : '+'}{t.amountDisplay} {t.symbol}
                </td>
                <td><span className="cx-status completed">completed</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
