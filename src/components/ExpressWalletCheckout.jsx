import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, Lock, ShieldCheck, Star, Trash2, Zap, AlertTriangle, RefreshCw, Plus } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { detectExpressWalletSupport, loadNmiCollectJs, configureNmiCollect } from '../services/nmiCollectSdk';

const BRAND_LABELS = {
  visa: 'VISA',
  mastercard: 'MASTERCARD',
  amex: 'AMEX',
  discover: 'DISCOVER',
  card: 'CARD',
};

function AppleGlyph() {
  return (
    <svg width="15" height="18" viewBox="0 0 17 20" fill="currentColor" aria-hidden="true">
      <path d="M13.56 10.6c-.02-2.16 1.77-3.21 1.85-3.26-1.01-1.48-2.58-1.68-3.14-1.7-1.33-.14-2.61.79-3.29.79-.68 0-1.72-.77-2.83-.75-1.45.02-2.8.85-3.55 2.15-1.52 2.63-.39 6.53 1.09 8.66.72 1.04 1.58 2.21 2.71 2.17 1.09-.04 1.5-.7 2.82-.7 1.31 0 1.69.7 2.84.68 1.17-.02 1.92-1.06 2.64-2.11.83-1.21 1.17-2.38 1.19-2.44-.03-.01-2.31-.89-2.33-3.49zM11.4 4.18c.6-.73 1.01-1.74.9-2.75-.87.04-1.92.58-2.54 1.3-.56.64-1.04 1.67-.91 2.66.97.07 1.95-.49 2.55-1.21z" />
    </svg>
  );
}

function GoogleGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.48-1.12 2.74-2.38 3.58v2.98h3.85c2.25-2.07 3.57-5.13 3.57-8.59z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-2.98c-1.07.72-2.44 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.27v3.08C3.25 21.29 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.25 14.28A7.22 7.22 0 0 1 4.88 12c0-.79.14-1.56.37-2.28V6.64H1.27A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.27 5.36l3.98-3.08z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.71 1.27 6.64l3.98 3.08C6.2 6.87 8.86 4.75 12 4.75z" />
    </svg>
  );
}

/**
 * Top-of-Checkout Express Wallets (Apple Pay / Google Pay 1-Tap) + Tokenized Saved Card-on-File Vault.
 *
 * Dual-mode architecture:
 * - When NMI Collect.js + Customer Vault is configured on the server (`expressConfig.enabled === true`):
 *   * Native 1-tap Apple Pay & Google Pay at exact pack price (zero $20 minimum)
 *   * 1-tap Saved Card-on-File repeat microtransactions via opaque NMI Customer Vault tokens
 *   * PCI SAQ-A hosted Visa/Mastercard iframe form with opt-in "Save card for 1-tap repeat purchases"
 * - When NMI keys are not yet configured, and MoonPay is active (`canMoonPay === true`):
 *   * Express Apple Pay & Google Pay buttons at the top still work immediately in 1 tap via MoonPay!
 */
export default function ExpressWalletCheckout({
  pkg,
  expressConfig = null,
  savedCards = [],
  onSavedCardsChange,
  canMoonPay = false,
  moonpaySandbox = false,
  moonPayTargetUsd = 20,
  isUnderCardMin = false,
  leftoverUsd = 0,
  supportedMpMethods = [],
  onLaunchMoonPayExpress,
  onPaymentSucceeded,
  onRestrictedState,
  onSelectFallback,
  onDeclineRecovery,
  flash,
}) {
  const [busyKey, setBusyKey] = useState('');
  const [showNewCardForm, setShowNewCardForm] = useState(false);
  const [saveCardChecked, setSaveCardChecked] = useState(true);
  const [billingZip, setBillingZip] = useState('');
  const [collectReady, setCollectReady] = useState(false);
  const [collectError, setCollectError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [declineInfo, setDeclineInfo] = useState(null); // { message, unknownIntentId? }
  const pendingMethodRef = useRef('card');
  const saveCardRef = useRef(true);
  const zipRef = useRef('');
  const pkgRef = useRef(pkg);

  saveCardRef.current = saveCardChecked;
  zipRef.current = billingZip;
  pkgRef.current = pkg;

  const device = useMemo(() => detectExpressWalletSupport(), []);
  const nmiEnabled = Boolean(expressConfig?.enabled && expressConfig?.tokenizationKey && expressConfig?.collectJsUrl);

  const showApplePay = nmiEnabled
    ? Boolean(expressConfig?.applePayEnabled)
    : Boolean(canMoonPay && supportedMpMethods.includes('apple_pay'));
  const showGooglePay = nmiEnabled
    ? Boolean(expressConfig?.googlePayEnabled)
    : Boolean(canMoonPay && supportedMpMethods.includes('google_pay'));
  const showExpressBar = showApplePay || showGooglePay;
  const showSavedCardSection = nmiEnabled || savedCards.length > 0;

  // Order Apple Pay first on Apple devices, Google Pay first on Android/Chrome
  const expressOrder = useMemo(() => {
    const items = [];
    if (showApplePay) items.push('apple_pay');
    if (showGooglePay) items.push('google_pay');
    if (device.isAndroid && !device.isAppleDevice) items.reverse();
    return items;
  }, [showApplePay, showGooglePay, device.isAndroid, device.isAppleDevice]);

  // Auto-open the hosted card fields when NMI is enabled and player has no saved cards yet
  useEffect(() => {
    if (nmiEnabled && savedCards.length === 0) {
      setShowNewCardForm(true);
    }
  }, [nmiEnabled, savedCards.length]);

  // Execute server-side charge after receiving a single-use Collect.js token
  const submitCollectToken = async (response) => {
    const activePkg = pkgRef.current;
    if (!activePkg) return;
    if (!response?.token) {
      setBusyKey('');
      setCollectError('Card tokenization did not return a token. Please check your card details.');
      return;
    }
    const walletType = String(response?.wallet?.type || '').toLowerCase();
    const method = walletType.includes('apple')
      ? 'apple_pay'
      : walletType.includes('google')
      ? 'google_pay'
      : pendingMethodRef.current || 'card';

    setBusyKey(`nmi:${method}`);
    setDeclineInfo(null);
    setCollectError('');
    try {
      const created = await api.createPayment({
        packageId: activePkg.id,
        provider: 'nmi',
        method,
      });
      const cardInfo = response.card || {};
      const expStr = String(cardInfo.exp || '').replace(/\D/g, '');
      const charged = await api.chargeCardIntent(created.intent.id, {
        paymentToken: response.token,
        saveCard: method === 'card' && Boolean(saveCardRef.current && expressConfig?.allowSavedCards),
        cardMeta: {
          brand: cardInfo.type || undefined,
          last4: cardInfo.number ? String(cardInfo.number).slice(-4) : undefined,
          expMonth: expStr.length >= 2 ? Number(expStr.slice(0, 2)) : undefined,
          expYear: expStr.length === 4 ? 2000 + Number(expStr.slice(2, 4)) : undefined,
        },
        billing: zipRef.current.trim() ? { zip: zipRef.current.trim() } : {},
      });
      if (Array.isArray(charged?.cards)) onSavedCardsChange?.(charged.cards);
      if (charged?.intent?.status === 'succeeded') {
        onPaymentSucceeded?.(charged.intent);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') {
        onRestrictedState?.();
      } else if (e instanceof ApiError && e.code === 'PAYMENT_STATUS_UNKNOWN') {
        setDeclineInfo({
          message: e.message,
          unknownIntentId: e.details?.intentId || null,
        });
      } else if (e instanceof ApiError && e.code === 'PAYMENT_DECLINED') {
        setDeclineInfo({ message: e.message });
        onDeclineRecovery?.(e.message);
      } else {
        flash?.('err', e instanceof ApiError ? e.message : 'Unable to complete card checkout. Please try again.');
      }
    } finally {
      setBusyKey('');
    }
  };

  // Mount NMI Collect.js hosted PCI iframes + native Apple Pay / Google Pay buttons when NMI is active
  useEffect(() => {
    if (!nmiEnabled || !pkg) return undefined;
    let alive = true;
    setCollectReady(false);
    setCollectError('');

    loadNmiCollectJs({
      collectJsUrl: expressConfig.collectJsUrl,
      tokenizationKey: expressConfig.tokenizationKey,
    })
      .then((CollectJS) => {
        if (!alive) return;
        configureNmiCollect({
          CollectJS,
          amountUsd: pkg.priceUsd,
          ccNumberSelector: showNewCardForm ? '#cx-nmi-ccnumber' : null,
          ccExpSelector: showNewCardForm ? '#cx-nmi-ccexp' : null,
          ccCvvSelector: showNewCardForm ? '#cx-nmi-cvv' : null,
          applePaySelector: expressConfig.applePayEnabled && device.canApplePay ? '#cx-nmi-applepay-slot' : null,
          googlePaySelector: expressConfig.googlePayEnabled && device.canGooglePay ? '#cx-nmi-googlepay-slot' : null,
          googleMerchantId: expressConfig.googleMerchantId || null,
          onValidation: ({ field, status, message }) => {
            if (!alive) return;
            setFieldErrors((prev) => {
              const next = { ...prev };
              if (status) delete next[field];
              else if (message) next[field] = message;
              return next;
            });
          },
          onToken: (resp) => {
            if (!alive) return;
            submitCollectToken(resp);
          },
        });
        setCollectReady(true);
      })
      .catch((e) => {
        if (alive) setCollectError(e?.message || 'Unable to load secure card fields.');
      });

    return () => { alive = false; };
  }, [nmiEnabled, pkg?.id, pkg?.priceUsd, showNewCardForm, expressConfig?.tokenizationKey, expressConfig?.collectJsUrl, device.canApplePay, device.canGooglePay]); // eslint-disable-line react-hooks/exhaustive-deps

  // 1-Tap charge using an already tokenized Visa/Mastercard from NMI Customer Vault
  const payWithSavedCard = async (card) => {
    if (!pkg || !card || busyKey) return;
    setBusyKey(`saved:${card.id}`);
    setDeclineInfo(null);
    flash?.('', '');
    try {
      const created = await api.createPayment({
        packageId: pkg.id,
        provider: card.provider || 'nmi',
        method: 'card',
      });
      const charged = await api.chargeCardIntent(created.intent.id, {
        savedCardId: card.id,
      });
      if (Array.isArray(charged?.cards)) onSavedCardsChange?.(charged.cards);
      if (charged?.intent?.status === 'succeeded') {
        onPaymentSucceeded?.(charged.intent);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') {
        onRestrictedState?.();
      } else if (e instanceof ApiError && e.code === 'PAYMENT_STATUS_UNKNOWN') {
        setDeclineInfo({ message: e.message, unknownIntentId: e.details?.intentId || null });
      } else if (e instanceof ApiError && e.code === 'PAYMENT_DECLINED') {
        setDeclineInfo({ message: e.message });
        onDeclineRecovery?.(e.message);
      } else {
        flash?.('err', e instanceof ApiError ? e.message : 'Unable to charge saved card. Please try another method.');
      }
    } finally {
      setBusyKey('');
    }
  };

  const handleSetDefault = async (cardId) => {
    if (busyKey) return;
    setBusyKey(`default:${cardId}`);
    try {
      const res = await api.setDefaultSavedCard(cardId);
      if (Array.isArray(res?.cards)) onSavedCardsChange?.(res.cards);
      flash?.('ok', 'Default card updated for 1-tap purchases.');
    } catch (e) {
      flash?.('err', e instanceof ApiError ? e.message : 'Could not update default card.');
    } finally {
      setBusyKey('');
    }
  };

  const handleRemoveCard = async (cardId) => {
    if (busyKey) return;
    setBusyKey(`remove:${cardId}`);
    try {
      const res = await api.removeSavedCard(cardId);
      if (Array.isArray(res?.cards)) onSavedCardsChange?.(res.cards);
      flash?.('ok', 'Saved card removed from your account.');
    } catch (e) {
      flash?.('err', e instanceof ApiError ? e.message : 'Could not remove saved card.');
    } finally {
      setBusyKey('');
    }
  };

  const handleReconcileUnknown = async () => {
    if (!declineInfo?.unknownIntentId || busyKey) return;
    setBusyKey('reconcile');
    try {
      const res = await api.syncPayment(declineInfo.unknownIntentId);
      if (res?.intent?.status === 'succeeded') {
        setDeclineInfo(null);
        onPaymentSucceeded?.(res.intent);
      } else {
        setDeclineInfo({
          message: `Processor status: ${res?.providerStatus || res?.status || 'pending'}. No duplicate charge was made.`,
          unknownIntentId: res?.status === 'review' ? declineInfo.unknownIntentId : null,
        });
      }
    } catch (e) {
      flash?.('err', e instanceof ApiError ? e.message : 'Could not reconcile order yet.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSubmitNewCard = (e) => {
    e.preventDefault();
    if (!collectReady || !window.CollectJS || busyKey) return;
    pendingMethodRef.current = 'card';
    setBusyKey('nmi:card');
    setCollectError('');
    setDeclineInfo(null);
    try {
      window.CollectJS.startPaymentRequest();
    } catch (err) {
      setBusyKey('');
      setCollectError(err?.message || 'Unable to submit card details. Please try again.');
    }
  };

  const handleExpressButtonClick = (walletId) => {
    if (busyKey) return;
    if (nmiEnabled) {
      // When NMI Collect.js mounts native Apple/Google Pay buttons, users tap those directly;
      // if this device/browser does not expose native ApplePaySession / PaymentRequest, fall back to MoonPay if active or open the card form.
      if (canMoonPay && supportedMpMethods.includes(walletId)) {
        onLaunchMoonPayExpress?.(walletId);
      } else {
        setShowNewCardForm(true);
        flash?.('ok', `${walletId === 'apple_pay' ? 'Apple Pay' : 'Google Pay'} isn't available in this browser — enter your Visa or Mastercard below for instant checkout.`);
      }
      return;
    }
    onLaunchMoonPayExpress?.(walletId);
  };

  if (!showExpressBar && !showSavedCardSection) return null;

  const expressAmount = nmiEnabled ? pkg.priceUsd : moonPayTargetUsd;

  return (
    <div className="cx-express-shell" aria-label="Express Wallets and Saved Cards">
      {/* ================================================================= */}
      {/* 1. EXPRESS WALLETS BAR AT TOP (APPLE PAY / GOOGLE PAY 1-TAP)      */}
      {/* ================================================================= */}
      {showExpressBar && (
        <div className="cx-express-box">
          <div className="cx-express-hdr">
            <span className="cx-express-title">
              <Zap size={14} aria-hidden="true" /> Express 1-Tap Checkout
              {!nmiEnabled && moonpaySandbox && <span className="cx-sandbox-pill">TEST MODE</span>}
            </span>
            <span className="cx-express-tag">
              {nmiEnabled
                ? `Exact $${pkg.priceUsd.toFixed(2)} · Instant`
                : isUnderCardMin
                ? `$${expressAmount.toFixed(2)} min · +$${leftoverUsd.toFixed(2)} saved to Wallet`
                : `$${expressAmount.toFixed(2)} · 1-Tap Mobile`}
            </span>
          </div>

          <div className={`cx-express-grid ${expressOrder.length === 1 ? 'single' : ''}`}>
            {expressOrder.map((walletId) => {
              const isApple = walletId === 'apple_pay';
              const useNativeNmiSlot =
                nmiEnabled && ((isApple && device.canApplePay) || (!isApple && device.canGooglePay));
              if (useNativeNmiSlot) {
                return (
                  <div
                    key={walletId}
                    id={isApple ? 'cx-nmi-applepay-slot' : 'cx-nmi-googlepay-slot'}
                    className="cx-nmi-wallet-slot"
                    aria-label={isApple ? 'Pay with Apple Pay' : 'Pay with Google Pay'}
                  />
                );
              }
              return (
                <button
                  key={walletId}
                  type="button"
                  disabled={Boolean(busyKey)}
                  className={`cx-express-btn ${isApple ? 'apple' : 'google'}`}
                  onClick={() => handleExpressButtonClick(walletId)}
                >
                  {isApple ? <AppleGlyph /> : <GoogleGlyph />}
                  <span>{isApple ? 'Apple Pay' : 'Google Pay'}</span>
                  <span className="cx-express-price">${expressAmount.toFixed(2)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. SAVED CARDS-ON-FILE (1-TAP REPEAT MICROTRANSACTIONS)           */}
      {/* ================================================================= */}
      {showSavedCardSection && (
        <div className="cx-saved-box">
          <div className="cx-express-hdr" style={{ marginBottom: 8 }}>
            <span className="cx-express-title">
              <CreditCard size={14} aria-hidden="true" />
              <span>{savedCards.length > 0 ? 'Saved Cards · 1-Tap Repeat Checkout' : 'Debit / Credit Card · Instant Checkout'}</span>
              <span className="cx-brand-badges" aria-label="Visa and Mastercard">
                <span className="cx-card-logo visa">VISA</span>
                <span className="cx-card-logo mc" title="Mastercard" aria-label="Mastercard">
                  <svg width="20" height="12" viewBox="0 0 24 14" aria-hidden="true">
                    <circle cx="9" cy="7" r="6" fill="#eb001b" />
                    <circle cx="15" cy="7" r="6" fill="#f79e1b" fillOpacity="0.9" />
                  </svg>
                </span>
              </span>
            </span>
            <span className="cx-express-tag">
              <Lock size={11} aria-hidden="true" /> Tokenized · PCI SAQ-A
            </span>
          </div>

          {savedCards.length > 0 && (
            <div className="cx-saved-list">
              {savedCards.map((c) => {
                const brandText = BRAND_LABELS[c.brand] || 'CARD';
                const expText =
                  c.expMonth && c.expYear
                    ? `Exp ${String(c.expMonth).padStart(2, '0')}/${String(c.expYear).slice(-2)}`
                    : 'Tokenized';
                const isCharging = busyKey === `saved:${c.id}`;
                return (
                  <div key={c.id} className={`cx-saved-row ${c.isDefault ? 'default' : ''}`}>
                    <div className="cx-saved-left">
                      <span className={`cx-brand-pill ${c.brand || 'card'}`}>{brandText}</span>
                      <div className="cx-saved-meta">
                        <div className="cx-saved-num">
                          •••• {c.last4}
                          {c.isDefault && <span className="cx-default-pill">DEFAULT</span>}
                        </div>
                        <div className="cx-saved-exp">{expText}</div>
                      </div>
                    </div>

                    <div className="cx-saved-actions">
                      <button
                        type="button"
                        className="cx-btn cx-saved-pay-btn"
                        disabled={Boolean(busyKey)}
                        onClick={() => payWithSavedCard(c)}
                      >
                        <Zap size={14} aria-hidden="true" />
                        <span>{isCharging ? 'Paying…' : `Pay $${pkg.priceUsd.toFixed(2)}`}</span>
                      </button>
                      {!c.isDefault && (
                        <button
                          type="button"
                          className="cx-icon-mini"
                          title="Set as default card"
                          aria-label={`Set ${brandText} ending in ${c.last4} as default`}
                          disabled={Boolean(busyKey)}
                          onClick={() => handleSetDefault(c.id)}
                        >
                          <Star size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="cx-icon-mini danger"
                        title="Remove saved card"
                        aria-label={`Remove ${brandText} ending in ${c.last4}`}
                        disabled={Boolean(busyKey)}
                        onClick={() => handleRemoveCard(c.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {nmiEnabled && savedCards.length > 0 && (
            <button
              type="button"
              className="cx-more-toggle"
              style={{ margin: '10px 0 0', width: '100%' }}
              onClick={() => setShowNewCardForm((v) => !v)}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{showNewCardForm ? 'Hide new card form' : 'Use a different Visa / Mastercard'}</span>
            </button>
          )}

          {nmiEnabled && showNewCardForm && (
            <form className="cx-nmi-form" onSubmit={handleSubmitNewCard}>
              <div className="cx-nmi-field">
                <label className="cx-nmi-lbl" htmlFor="cx-nmi-ccnumber">Card Number (Visa / Mastercard / Amex / Discover)</label>
                <div id="cx-nmi-ccnumber" className="cx-nmi-iframe-slot" />
                {fieldErrors.ccnumber && <div className="cx-nmi-field-err">{fieldErrors.ccnumber}</div>}
              </div>

              <div className="cx-nmi-split">
                <div className="cx-nmi-field">
                  <label className="cx-nmi-lbl" htmlFor="cx-nmi-ccexp">Expiration</label>
                  <div id="cx-nmi-ccexp" className="cx-nmi-iframe-slot" />
                  {fieldErrors.ccexp && <div className="cx-nmi-field-err">{fieldErrors.ccexp}</div>}
                </div>
                <div className="cx-nmi-field">
                  <label className="cx-nmi-lbl" htmlFor="cx-nmi-cvv">CVV</label>
                  <div id="cx-nmi-cvv" className="cx-nmi-iframe-slot" />
                  {fieldErrors.cvv && <div className="cx-nmi-field-err">{fieldErrors.cvv}</div>}
                </div>
                <div className="cx-nmi-field">
                  <label className="cx-nmi-lbl" htmlFor="cx-nmi-zip">ZIP Code</label>
                  <input
                    id="cx-nmi-zip"
                    type="text"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={10}
                    placeholder="10001"
                    className="cx-in"
                    style={{ minHeight: 46, flex: 'none', width: '100%', boxSizing: 'border-box' }}
                    value={billingZip}
                    onChange={(e) => setBillingZip(e.target.value)}
                  />
                </div>
              </div>

              {expressConfig?.allowSavedCards && (
                <label className="cx-save-check">
                  <input
                    type="checkbox"
                    checked={saveCardChecked}
                    onChange={(e) => setSaveCardChecked(e.target.checked)}
                  />
                  <span>
                    Save tokenized card for <b>1-tap repeat purchases</b> (card number never stored on our servers)
                  </span>
                </label>
              )}

              {collectError && <div className="cx-err" style={{ margin: '8px 0 0' }}>{collectError}</div>}

              <button
                type="submit"
                className="cx-btn cx-btn-glow"
                style={{ width: '100%', marginTop: 10 }}
                disabled={!collectReady || Boolean(busyKey)}
              >
                <Lock size={15} aria-hidden="true" />
                <span>
                  {busyKey === 'nmi:card'
                    ? 'Authorizing card…'
                    : !collectReady
                    ? 'Loading secure card fields…'
                    : `Pay $${pkg.priceUsd.toFixed(2)} Now`}
                </span>
              </button>
              <div className="cx-nmi-trust">
                <ShieldCheck size={13} aria-hidden="true" />
                <span>256-bit encrypted · Hosted PCI SAQ-A fields · Instant coin delivery</span>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. INLINE DECLINE-RECOVERY / RECONCILE BANNER                     */}
      {/* ================================================================= */}
      {declineInfo && (
        <div className="cx-err" style={{ margin: '10px 0 0' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{declineInfo.message}</div>
              {declineInfo.unknownIntentId ? (
                <button
                  type="button"
                  className="cx-btn sec"
                  style={{ minHeight: 40, padding: '0 14px', marginTop: 4 }}
                  disabled={Boolean(busyKey)}
                  onClick={handleReconcileUnknown}
                >
                  <RefreshCw size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                  {busyKey === 'reconcile' ? 'Checking processor…' : 'Check Order Status'}
                </button>
              ) : (
                <button
                  type="button"
                  className="cx-btn sec"
                  style={{ minHeight: 40, padding: '0 14px', marginTop: 4 }}
                  onClick={() => { setDeclineInfo(null); onSelectFallback?.(); }}
                >
                  Switch to Backup Payment Method ↓
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="cx-express-divider">
        <span>or choose another payment method</span>
      </div>
    </div>
  );
}
