import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, CreditCard, ExternalLink, Lock, ShieldCheck, Smartphone, Landmark } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { launchMoonPayOverlay } from '../services/moonpayOverlay';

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
  initialPaymentMethod = 'apple_pay',
  initialOrder = null,
  shortfallContext = null, // { packageTitle, packageId, packagePriceUsd, shortfallUsd, symbol }
  onBack,
  onFunded,
}) {
  const minUsd = Number(options?.minUsd || 5);
  const [asset, setAsset] = useState(initialAsset);
  const [amountUsd, setAmountUsd] = useState(() => String(Math.max(minUsd, Math.ceil(Number(initialAmountUsd) || 20))));
  const [paymentMethod, setPaymentMethod] = useState(initialPaymentMethod || 'apple_pay');
  const [provider, setProvider] = useState(() => options?.providers?.[0]?.id || '');
  const [quote, setQuote] = useState(null);
  const [order, setOrder] = useState(initialOrder);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayFallbackIframe, setOverlayFallbackIframe] = useState(false);
  const [deliveringCoins, setDeliveringCoins] = useState(false);
  const pollRef = useRef(null);
  const moonpaySdkRef = useRef(null);
  const autoOpenedOrderIdRef = useRef(null);
  const fundedOrderIdRef = useRef(null);

  const notifyFundedOnce = useCallback(async (completedOrder) => {
    if (!completedOrder || fundedOrderIdRef.current === completedOrder.id) return;
    fundedOrderIdRef.current = completedOrder.id;
    setDeliveringCoins(true);
    try {
      await onFunded?.(completedOrder);
    } finally {
      setDeliveringCoins(false);
    }
  }, [onFunded]);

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

  // Clean up active MoonPay overlay on unmount
  useEffect(() => {
    return () => {
      try {
        moonpaySdkRef.current?.close?.();
      } catch {}
      moonpaySdkRef.current = null;
    };
  }, []);

  const openMoonPayOverlay = useCallback(async (targetOrder) => {
    if (!targetOrder || targetOrder.provider !== 'moonpay') return;
    setErr('');
    setOverlayFallbackIframe(false);
    try {
      try {
        moonpaySdkRef.current?.close?.();
      } catch {}
      const sdk = await launchMoonPayOverlay({
        order: targetOrder,
        moonpaySdkConfig: options?.moonpaySdk || null,
        paymentMethod: targetOrder.paymentMethod || paymentMethod,
        onTransactionCompleted: async () => {
          setOverlayOpen(false);
          try {
            const d = await api.syncOnRampOrder(targetOrder.id);
            if (d?.order) {
              setOrder(d.order);
              if (d.order.status === 'completed') await notifyFundedOnce(d.order);
            }
          } catch {}
        },
        onClose: () => {
          setOverlayOpen(false);
        },
      });
      moonpaySdkRef.current = sdk;
      setOverlayOpen(true);
    } catch {
      // Graceful fallback to embedded iframe if MoonPay Web SDK script is blocked
      setOverlayOpen(false);
      setOverlayFallbackIframe(true);
    }
  }, [options?.moonpaySdk, paymentMethod, notifyFundedOnce]);

  // Auto-open the official MoonPay Overlay modal when a MoonPay checkout order becomes pending
  useEffect(() => {
    if (
      order &&
      order.provider === 'moonpay' &&
      order.status === 'pending' &&
      autoOpenedOrderIdRef.current !== order.id
    ) {
      autoOpenedOrderIdRef.current = order.id;
      openMoonPayOverlay(order);
    }
  }, [order, openMoonPayOverlay]);

  // Poll active on-ramp order until webhook or direct MoonPay API sync credits the embedded wallet
  useEffect(() => {
    if (!order || !['created', 'pending'].includes(order.status)) return;
    let ticks = 0;
    pollRef.current = setInterval(async () => {
      try {
        ticks += 1;
        const d =
          order.provider === 'moonpay' && ticks % 2 === 0
            ? await api.syncOnRampOrder(order.id)
            : await api.onRampOrder(order.id);
        if (d?.order) {
          setOrder(d.order);
          if (d.order.status === 'completed') {
            clearInterval(pollRef.current);
            await notifyFundedOnce(d.order);
          } else if (['failed', 'expired'].includes(d.order.status)) {
            clearInterval(pollRef.current);
          }
        }
      } catch { /* transient network */ }
    }, 4000);
    return () => clearInterval(pollRef.current);
  }, [order, notifyFundedOnce]);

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

  useEffect(() => {
    const n = Number(amountUsd);
    if (!Number.isFinite(n) || n < minUsd) {
      setAmountUsd(String(Math.ceil(minUsd)));
    }
  }, [minUsd]); // eslint-disable-line react-hooks/exhaustive-deps

  const presets = Array.from(
    new Set([
      ...(shortfallContext?.shortfallUsd ? [Math.max(Math.ceil(minUsd), Math.ceil(shortfallContext.shortfallUsd))] : []),
      Math.ceil(minUsd), 25, 50, 100, 250,
    ].filter((v) => v >= minUsd))
  ).sort((a, b) => a - b).slice(0, 5);

  if (order) {
    const isMoonPay = order.provider === 'moonpay' && Boolean(order.sessionUrl);
    const isMoonPaySandbox = isMoonPay && (options?.moonpaySdk?.environment === 'sandbox' || String(order.sessionUrl || '').includes('sandbox.moonpay.com'));
    const isIframe = order.embedType === 'moonpay_iframe' && order.sessionUrl && overlayFallbackIframe;
    const isCompleted = order.status === 'completed';
    const isFailed = order.status === 'failed' || order.status === 'expired';
    return (
      <div className="cx-ramp-box">
        <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
          <button
            type="button"
            className="cx-link-back"
            onClick={() => {
              try {
                moonpaySdkRef.current?.close?.();
              } catch {}
              setOverlayOpen(false);
              if (initialOrder && onBack) onBack();
              else setOrder(null);
            }}
          >
            <ArrowLeft size={15} /> Change payment method
          </button>
          <span className={`cx-status ${order.status}`}>{order.status}</span>
        </div>

        {isMoonPaySandbox && !isCompleted && (
          <div className="cx-err" style={{ marginTop: 4, marginBottom: 10 }}>
            <b>MoonPay Sandbox Mode Active:</b> This server is currently pointing to MoonPay&apos;s test environment, so real cards and Apple/Google Pay will be declined until live production keys are enabled.
          </div>
        )}

        <div className={`cx-guide-box ${isCompleted ? 'done' : ''}`}>
          <div className="cx-guide-badge">
            {isCompleted
              ? deliveringCoins
                ? 'PAYMENT COMPLETE · DELIVERING COINS…'
                : 'PAYMENT COMPLETE · READY TO FINISH'
              : 'FINAL STEP · COMPLETE PAYMENT'}
          </div>
          <p className="cx-guide-text">
            {isCompleted
              ? deliveringCoins
                ? `Payment confirmed! Automatically delivering your ${shortfallContext?.packageTitle || 'Gold Coin'} pack right now…`
                : `Your $${order.fiatUsd.toFixed(2)} ${order.symbol} top-up arrived in your Casino Wallet! Tap the button below to claim your coins.`
              : isMoonPay && !overlayFallbackIframe
              ? overlayOpen
                ? `Complete your $${order.fiatUsd.toFixed(2)} payment in the MoonPay popup. Your Gold Coins will be delivered automatically as soon as it finishes.`
                : `Tap "Open MoonPay Checkout" below (or switch to Embedded Checkout) to complete your $${order.fiatUsd.toFixed(2)} payment. Your Gold Coins deliver automatically once confirmed.`
              : isIframe
              ? `Complete your $${order.fiatUsd.toFixed(2)} payment inside the box below. Your Gold Coins deliver automatically once confirmed.`
              : order.sessionUrl
              ? `Tap the gold button below to finish your $${order.fiatUsd.toFixed(2)} payment with ${activeProv?.label || 'our payment partner'}.`
              : `This ${order.provider} order is waiting for verified payment confirmation. Tap the gold button below to check status once payment settles.`}
          </p>
        </div>

        <div className="cx-focus-frame">
          <h3 style={{ color: '#ffd978', margin: '0 0 6px', fontSize: '1.02rem' }}>
            {isCompleted
              ? `${order.symbol} Added to Your Wallet!`
              : `Complete Your $${order.fiatUsd.toFixed(2)} ${order.symbol} Payment`}
          </h3>
          <p className="cx-note" style={{ margin: '0 0 10px' }}>
            Order <span className="cx-mono">{order.id}</span> · <b>{order.expectedCryptoDisplay} {order.symbol}</b>
            {order.feeUsd > 0 ? ` (Provider fee: $${order.feeUsd.toFixed(2)})` : ' ($0.00 provider fee)'}.
          </p>

          {isCompleted && (
            <div className="cx-ok" style={{ margin: '8px 0 0' }}>
              <CheckCircle2 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {deliveringCoins
                ? `Funds arrived! Finishing your ${shortfallContext?.packageTitle || 'Gold Coin'} pack automatically…`
                : shortfallContext?.packageTitle
                ? `Funds arrived in your casino wallet! Tap below to finish your ${shortfallContext.packageTitle} coin pack.`
                : 'Funds have arrived in your casino wallet!'}
            </div>
          )}

          {isMoonPay && !overlayFallbackIframe && order.status === 'pending' && (
            <div style={{ margin: '10px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="cx-btn cx-btn-glow"
                style={{ width: '100%' }}
                onClick={() => openMoonPayOverlay(order)}
              >
                {overlayOpen ? 'Reopen MoonPay Checkout' : 'Open MoonPay Checkout'}
              </button>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cx-link-back"
                  onClick={() => {
                    try { moonpaySdkRef.current?.close?.(); } catch {}
                    setOverlayOpen(false);
                    setOverlayFallbackIframe(true);
                  }}
                >
                  Show Embedded Checkout Here
                </button>
                <a
                  className="cx-link-back"
                  style={{ display: 'inline-flex', textDecoration: 'none' }}
                  href={order.sessionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in New Tab <ExternalLink size={14} />
                </a>
              </div>
            </div>
          )}

          {isIframe && order.status === 'pending' && (
            <div style={{ margin: '10px 0 0' }}>
              <div style={{ borderRadius: 14, overflow: 'hidden', border: '1.5px solid rgba(255,217,120,.7)', background: '#0c0718' }}>
                <iframe
                  title="Embedded Crypto Checkout"
                  src={order.sessionUrl}
                  style={{ width: '100%', height: 520, border: 0, display: 'block' }}
                  allow="accelerometer; autoplay; camera; gyroscope; payment"
                />
              </div>
              <div style={{ marginTop: 8, textAlign: 'center' }}>
                <a
                  className="cx-link-back"
                  style={{ display: 'inline-flex', textDecoration: 'none' }}
                  href={order.sessionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Trouble loading or using Apple Pay? Open checkout in new tab <ExternalLink size={14} />
                </a>
              </div>
            </div>
          )}

          {!order.sessionUrl && order.status === 'pending' && (
            <div className="cx-note" style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,.04)', border: '1px solid rgba(212,169,74,.28)' }}>
              Waiting for verified payment confirmation from <b>{order.provider}</b>. Your wallet updates automatically as soon as settlement completes.
            </div>
          )}

          {isFailed && (
            <div className="cx-err" style={{ marginBottom: 0 }}>
              This payment could not be completed. You were not charged by the casino. Tap back above to pick another payment method.
            </div>
          )}
        </div>

        {err && <div className="cx-err">{err}</div>}

        <div className="cx-sticky-cta">
          {isCompleted ? (
            <button type="button" className="cx-btn cx-btn-glow" style={{ width: '100%' }} disabled={deliveringCoins} onClick={() => onFunded?.(order)}>
              {deliveringCoins
                ? 'Delivering Coins…'
                : shortfallContext?.packageTitle
                ? `Claim ${shortfallContext.packageTitle} Coins Now →`
                : 'Return to Wallet →'}
            </button>
          ) : !isMoonPay && !isIframe && order.sessionUrl && order.status === 'pending' ? (
            <a
              className="cx-btn cx-btn-glow"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', width: '100%' }}
              href={order.sessionUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Continue with {activeProv?.label || 'Payment Partner'} <ExternalLink size={16} />
            </a>
          ) : (
            <button
              type="button"
              className="cx-btn cx-btn-glow"
              style={{ width: '100%' }}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErr('');
                try {
                  const d = order.provider === 'moonpay'
                    ? await api.syncOnRampOrder(order.id)
                    : await api.onRampOrder(order.id);
                  if (d?.order) {
                    setOrder(d.order);
                    if (d.order.status === 'completed') await notifyFundedOnce(d.order);
                  }
                } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
              }}
            >
              {busy ? 'Checking status…' : 'Check Payment Status'}
            </button>
          )}
        </div>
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
          ? `You need $${shortfallContext.shortfallUsd.toFixed(2)} more in ${assetObj?.symbol || 'crypto'} for the $${shortfallContext.packagePriceUsd.toFixed(2)} ${shortfallContext.packageTitle} bundle. Buy right here with Apple Pay, Google Pay, card, or bank — no external wallet needed.${shortfallContext.shortfallUsd < minUsd ? ` (Provider minimum is $${minUsd.toFixed(2)}; any extra balance stays in your casino wallet for instant 1-tap purchases.)` : ''}`
          : 'Purchase cryptocurrency directly into your secure casino wallet using Apple Pay, Google Pay, debit card, or bank transfer. Use it anytime to buy Gold Coin packages in 1 click.'}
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
