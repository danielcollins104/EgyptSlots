import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, CreditCard, ExternalLink, Lock, ShieldCheck, Smartphone, Landmark } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';

const METHOD_META = {
  apple_pay:  { label: 'Apple Pay',      sub: 'Instant · Biometric',      icon: Smartphone },
  google_pay: { label: 'Google Pay',     sub: 'Instant · 1-Tap',          icon: Smartphone },
  debit_card: { label: 'Debit / Card',   sub: 'Instant Settlement',       icon: CreditCard },
  bank_ach:   { label: 'Bank Transfer',  sub: 'Lowest Fee · US ACH',      icon: Landmark },
};

const errMsg = (e) => (e instanceof ApiError ? e.message : 'Unable to start crypto purchase. Please try again.');

/**
 * Embedded "Buy More [Coin]" On-Ramp Screen.
 * Automatically opened when a player chooses a package + coin with insufficient balance,
 * or launched directly from "My Wallet". Keeps the experience inside the casino modal
 * with zero blockchain jargon, clear fees, and automatic return to 1-click checkout once funded.
 */
export default function BuyCryptoDrawer({
  assets = [],
  options = null,
  initialAsset = 'usdc_base',
  initialAmountUsd = 20,
  shortfallContext = null, // { packageTitle, packageId, packagePriceUsd, shortfallUsd, symbol }
  onBack,
  onFunded,
}) {
  const [asset, setAsset] = useState(initialAsset);
  const [amountUsd, setAmountUsd] = useState(() => String(Math.max(5, Math.ceil(Number(initialAmountUsd) || 20))));
  const [paymentMethod, setPaymentMethod] = useState('apple_pay');
  const [provider, setProvider] = useState(() => options?.providers?.[0]?.id || '');
  const [quote, setQuote] = useState(null);
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pollRef = useRef(null);

  const providers = options?.providers || [];
  const activeProv = providers.find((p) => p.id === provider) || providers[0] || null;
  const availableMethods = activeProv?.paymentMethods || ['apple_pay', 'google_pay', 'debit_card', 'bank_ach'];
  const assetObj = assets.find((a) => a.id === asset) || assets[0];

  useEffect(() => {
    if (!provider && providers[0]?.id) setProvider(providers[0].id);
  }, [provider, providers]);

  useEffect(() => {
    if (!availableMethods.includes(paymentMethod) && availableMethods[0]) {
      setPaymentMethod(availableMethods[0]);
    }
  }, [availableMethods, paymentMethod]);

  // Live transparent fee & coin quote
  useEffect(() => {
    const n = Number(amountUsd);
    if (!Number.isFinite(n) || n < (options?.minUsd || 5)) {
      setQuote(null);
      return;
    }
    let alive = true;
    api.quoteOnRamp({
      asset,
      fiatUsdCents: Math.round(n * 100),
      provider: activeProv?.id || undefined,
      paymentMethod,
    })
      .then((d) => { if (alive) setQuote(d.quote); })
      .catch(() => { if (alive) setQuote(null); });
    return () => { alive = false; };
  }, [asset, amountUsd, activeProv?.id, paymentMethod, options?.minUsd]);

  // Poll active on-ramp order until webhook credits the embedded wallet
  useEffect(() => {
    if (!order || !['created', 'pending'].includes(order.status)) return;
    pollRef.current = setInterval(async () => {
      try {
        const d = await api.onRampOrder(order.id);
        if (d?.order) {
          setOrder(d.order);
          if (d.order.status === 'completed') {
            clearInterval(pollRef.current);
            onFunded?.(d.order);
          } else if (['failed', 'expired'].includes(d.order.status)) {
            clearInterval(pollRef.current);
          }
        }
      } catch { /* transient network */ }
    }, 3500);
    return () => clearInterval(pollRef.current);
  }, [order, onFunded]);

  const startBuy = async () => {
    setErr('');
    setBusy(true);
    try {
      const n = Number(amountUsd);
      if (!Number.isFinite(n) || n < (options?.minUsd || 5)) {
        throw new ApiError(400, 'INVALID_AMOUNT', `Minimum purchase is $${(options?.minUsd || 5).toFixed(2)}.`);
      }
      const d = await api.createOnRampOrder({
        asset,
        fiatUsdCents: Math.round(n * 100),
        provider: activeProv?.id || undefined,
        paymentMethod,
        targetPackageId: shortfallContext?.packageId || null,
      });
      setOrder(d.order);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const presets = Array.from(
    new Set([
      ...(shortfallContext?.shortfallUsd ? [Math.max(5, Math.ceil(shortfallContext.shortfallUsd))] : []),
      10, 25, 50, 100,
    ])
  ).sort((a, b) => a - b).slice(0, 5);

  if (order) {
    const isIframe = order.embedType === 'moonpay_iframe' && order.sessionUrl;
    return (
      <div className="cx-ramp-box">
        <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
          <button type="button" className="cx-btn sec" style={{ minHeight: 44 }} onClick={() => setOrder(null)}>
            <ArrowLeft size={16} /> Back
          </button>
          <span className={`cx-status ${order.status}`}>{order.status}</span>
        </div>

        <h3 style={{ color: '#ffd978', margin: '8px 0 6px' }}>
          {order.status === 'completed'
            ? `${order.symbol} Added to Your Wallet!`
            : `Complete Your $${order.fiatUsd.toFixed(2)} ${order.symbol} Purchase`}
        </h3>
        <p className="cx-note">
          Order <span className="cx-mono">{order.id}</span> · Buying <b>{order.expectedCryptoDisplay} {order.symbol}</b>
          {order.feeUsd > 0 ? ` (Provider fee: $${order.feeUsd.toFixed(2)})` : ' ($0.00 provider fee)'}.
        </p>

        {order.status === 'completed' && (
          <div className="cx-ok">
            <CheckCircle2 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Funds have arrived in your casino wallet!
            {shortfallContext?.packageTitle
              ? ` You can now finish buying ${shortfallContext.packageTitle} in 1 click.`
              : ''}
          </div>
        )}

        {isIframe && order.status === 'pending' && (
          <div style={{ margin: '12px 0', borderRadius: 14, overflow: 'hidden', border: '1px solid rgba(212,169,74,.45)', background: '#0c0718' }}>
            <iframe
              title="Embedded Crypto Checkout"
              src={order.sessionUrl}
              style={{ width: '100%', height: 540, border: 0, display: 'block' }}
              allow="accelerometer; autoplay; camera; gyroscope; payment"
            />
          </div>
        )}

        {!isIframe && order.sessionUrl && order.status === 'pending' && (
          <div className="cx-row" style={{ marginTop: 14 }}>
            <a
              className="cx-btn"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', flex: 1 }}
              href={order.sessionUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Continue with {activeProv?.label || 'Payment Partner'} <ExternalLink size={16} />
            </a>
          </div>
        )}

        {!order.sessionUrl && order.status === 'pending' && (
          <div className="cx-note" style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,.04)', border: '1px solid rgba(212,169,74,.25)' }}>
            Waiting for verified payment confirmation from <b>{order.provider}</b>. Your wallet balance updates automatically as soon as settlement completes.
          </div>
        )}

        {order.status === 'failed' && (
          <div className="cx-err">This purchase could not be completed. You were not charged by the casino. Please try another payment method.</div>
        )}

        <div className="cx-row" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="cx-btn sec"
            onClick={async () => {
              try {
                const d = await api.onRampOrder(order.id);
                if (d?.order) {
                  setOrder(d.order);
                  if (d.order.status === 'completed') onFunded?.(d.order);
                }
              } catch (e) { setErr(errMsg(e)); }
            }}
          >
            Refresh status
          </button>
          {order.status === 'completed' && (
            <button type="button" className="cx-btn" onClick={() => onFunded?.(order)}>
              {shortfallContext?.packageTitle ? `Finish ${shortfallContext.packageTitle} Purchase` : 'Return to Wallet'}
            </button>
          )}
        </div>
        {err && <div className="cx-err">{err}</div>}
      </div>
    );
  }

  return (
    <div className="cx-ramp-box">
      <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
        {onBack && (
          <button type="button" className="cx-btn sec" style={{ minHeight: 44 }} onClick={onBack}>
            <ArrowLeft size={16} /> Back
          </button>
        )}
        <span className="cx-chip"><Lock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Instant Wallet Top-Up</span>
      </div>

      <h3 style={{ color: '#ffd978', margin: '10px 0 4px' }}>
        {shortfallContext
          ? `Add ${assetObj?.symbol || 'Crypto'} to Complete ${shortfallContext.packageTitle}`
          : `Buy ${assetObj?.symbol || 'Crypto'} Into Your Casino Wallet`}
      </h3>
      <p className="cx-note" style={{ marginBottom: 12 }}>
        {shortfallContext
          ? `You need $${shortfallContext.shortfallUsd.toFixed(2)} more in ${assetObj?.symbol || 'crypto'} for the $${shortfallContext.packagePriceUsd.toFixed(2)} ${shortfallContext.packageTitle} bundle. Buy right here with Apple Pay, Google Pay, card, or bank — no external wallet needed.`
          : 'Purchase cryptocurrency directly into your secure casino wallet using a familiar payment method. Use it anytime to buy Gold Coin packages.'}
      </p>

      {!options?.onRampEnabled && (
        <div className="cx-err">
          Fiat-to-crypto purchases are not enabled on this server yet. Contact support or use an enabled payment method.
        </div>
      )}

      {/* 1. Coin Selector (default preselected) */}
      <div style={{ marginBottom: 12 }}>
        <div className="cx-note" style={{ fontWeight: 700, color: '#ffd978', marginBottom: 6 }}>1. Coin</div>
        <div className="cx-coin-pills">
          {assets.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`cx-card cx-coin-pill ${asset === a.id ? 'on' : ''}`}
              onClick={() => setAsset(a.id)}
            >
              <img src={a.icon} alt={a.symbol} className="cx-coin-icon-sm" />
              <span><b>{a.symbol}</b> <small style={{ opacity: 0.78 }}>{a.networkLabel}</small></span>
            </button>
          ))}
        </div>
      </div>

      {/* 2. Amount Selector */}
      <div style={{ marginBottom: 12 }}>
        <div className="cx-note" style={{ fontWeight: 700, color: '#ffd978', marginBottom: 6 }}>2. Amount (USD)</div>
        <div className="cx-row" style={{ margin: '0 0 8px' }}>
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              className={`cx-btn ${Number(amountUsd) === p ? '' : 'sec'}`}
              style={{ minHeight: 46, padding: '0 14px' }}
              onClick={() => setAmountUsd(String(p))}
            >
              ${p}
            </button>
          ))}
        </div>
        <input
          className="cx-in"
          style={{ width: '100%', fontSize: 16 }}
          inputMode="decimal"
          aria-label="Purchase amount in USD"
          placeholder={`Enter USD amount (min $${options?.minUsd || 5})`}
          value={amountUsd}
          onChange={(e) => setAmountUsd(e.target.value)}
        />
      </div>

      {/* 3. Familiar Payment Method (Apple Pay / Google Pay prioritized per Baymard UX guidelines) */}
      <div style={{ marginBottom: 14 }}>
        <div className="cx-note" style={{ fontWeight: 700, color: '#ffd978', marginBottom: 6 }}>3. Payment Method</div>
        <div className="cx-method-grid">
          {availableMethods.map((m) => {
            const meta = METHOD_META[m] || { label: m, sub: 'Fast Checkout', icon: CreditCard };
            const Icon = meta.icon;
            return (
              <button
                key={m}
                type="button"
                className={`cx-card cx-method-card ${paymentMethod === m ? 'on' : ''}`}
                onClick={() => setPaymentMethod(m)}
              >
                <Icon size={22} color="#ffd978" />
                <div className="cx-method-info">
                  <div className="cx-method-name">{meta.label}</div>
                  <div className="cx-method-sub">{meta.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Transparent Quote Summary */}
      {quote && (
        <div className="cx-quote-card">
          <div className="cx-quote-row"><span>You receive</span><b>{quote.expectedCryptoDisplay} {quote.symbol}</b></div>
          <div className="cx-quote-row"><span>Provider fee</span><b style={{ color: quote.feeUsd === 0 ? '#6ee7b7' : '#f4ead2' }}>{quote.feeUsd === 0 ? '$0.00 (Free)' : `$${quote.feeUsd.toFixed(2)}`}</b></div>
          <div className="cx-quote-row"><span>Total charge</span><b>${quote.totalChargeUsd.toFixed(2)} USD</b></div>
        </div>
      )}

      {err && <div className="cx-err">{err}</div>}

      <div className="cx-row" style={{ marginTop: 14 }}>
        <button
          type="button"
          className="cx-btn"
          style={{ width: '100%' }}
          disabled={busy || !options?.onRampEnabled || !quote}
          onClick={startBuy}
        >
          {busy
            ? 'Opening secure checkout…'
            : quote
            ? `Buy ${quote.expectedCryptoDisplay} ${quote.symbol} · $${quote.totalChargeUsd.toFixed(2)}`
            : 'Enter amount to continue'}
        </button>
      </div>
      <p className="cx-note" style={{ marginTop: 8 }}>
        <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
        Processed by licensed partner ({activeProv?.label || 'On-Ramp'}). Crypto is delivered directly to your private casino wallet and does not purchase Sweeps Coins.
      </p>
    </div>
  );
}
