import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { loadSquareSdk } from '../services/squareSdk';
import { api, ApiError } from '../services/cashierApi';

/**
 * Square Web Payments SDK checkout for ONE payment intent and ONE method
 * (`cashapp`, `card`, `applepay`, or `googlepay`).
 *
 * Tokenizes inside Square's PCI iframes / Cash App Pay widget and posts only the
 * single-use source token (plus optional 3DS verificationToken) to our server-side
 * charge endpoint. Coins are credited strictly by the HMAC-verified Square webhook
 * after independent payment re-verification; the parent poller displays completion.
 */
export default function SquareCheckout({ intent, clientAction, method, onError }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [walletReady, setWalletReady] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const inst = useRef(null); // { payments, card|null, wallet|null }

  const fail = (e) => {
    const msg = e instanceof ApiError ? e.message : e?.message || 'Payment could not be completed.';
    setErr(msg);
    onError?.(e);
  };

  const charge = async (sourceId, verificationToken = null) => {
    setBusy(true);
    setErr('');
    try {
      await api.chargePayment(intent.id, sourceId, verificationToken);
      setSubmitted(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const Square = await loadSquareSdk(clientAction?.environment || 'sandbox');
        const payments = Square.payments(clientAction.applicationId, clientAction.locationId);
        const total = { amount: Number(intent.amountUsd).toFixed(2), label: 'Gold Coin Package' };
        const mkRequest = () => payments.paymentRequest({ countryCode: 'US', currencyCode: 'USD', total });
        const next = { payments, card: null, wallet: null };

        if (method === 'card') {
          next.card = await payments.card();
          await next.card.attach('#sq-card-container');
        } else if (method === 'applepay') {
          try {
            next.wallet = await payments.applePay(mkRequest());
            await next.wallet.attach('#sq-apple-pay', { buttonColor: 'white', buttonType: 'plain' });
            next.wallet.addEventListener('ontokenization', (e) => {
              if (e.detail?.tokenResult?.status === 'OK') charge(e.detail.tokenResult.token);
              else setErr('Apple Pay could not verify this card.');
            });
          } catch {
            if (!dead) setErr('Apple Pay is not available on this device/browser. Please choose another method.');
          }
        } else if (method === 'googlepay') {
          try {
            next.wallet = await payments.googlePay(mkRequest());
            await next.wallet.attach('#sq-google-pay', {
              buttonColor: 'white',
              buttonType: 'long',
              buttonSizeMode: 'fill',
            });
            next.wallet.addEventListener('ontokenization', (e) => {
              if (e.detail?.tokenResult?.status === 'OK') charge(e.detail.tokenResult.token);
              else setErr('Google Pay could not verify this card.');
            });
          } catch {
            if (!dead) setErr('Google Pay is not available in this browser. Please choose another method.');
          }
        } else if (method === 'cashapp') {
          next.wallet = await payments.cashAppPay(mkRequest(), {
            redirectURL: window.location.href,
            referenceId: intent.id,
          });
          await next.wallet.attach('#sq-cash-app-pay', { shape: 'semiround', width: 'full' });
          next.wallet.addEventListener('ontokenization', (e) => {
            if (e.detail?.tokenResult?.status === 'OK') {
              charge(e.detail.tokenResult.token);
            } else {
              setErr('Cash App Pay authorization did not complete. Please tap the Cash App Pay button again.');
            }
          });
        }

        if (!dead) {
          inst.current = next;
          setWalletReady(true);
        }
      } catch (e) {
        if (!dead) fail(e);
      }
    })();

    return () => {
      dead = true;
      const cur = inst.current;
      inst.current = null;
      (async () => {
        try { await cur?.card?.destroy?.(); } catch { /* best-effort */ }
        try { await cur?.wallet?.destroy?.(); } catch { /* best-effort */ }
      })();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent?.id, method]);

  const payWithCard = async () => {
    const { payments, card } = inst.current || {};
    if (!card) return;
    setBusy(true);
    setErr('');
    try {
      const tok = await card.tokenize();
      if (tok.status !== 'OK') throw new Error('Please check your card details.');
      const sourceId = tok.token;
      let verificationToken = null;
      // Strong Customer Authentication (3-D Secure) when Square requires it.
      if (payments.verifyBuyer) {
        try {
          const verified = await payments.verifyBuyer(sourceId, {
            amount: Number(intent.amountUsd).toFixed(2),
            currencyCode: 'USD',
            intent: 'CHARGE',
          });
          if (verified?.token) verificationToken = verified.token;
        } catch {
          // Proceed without 3DS token if buyer verification is not required for this card
        }
      }
      await charge(sourceId, verificationToken);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };

  return (
    <div style={{ margin: '12px 0' }}>
      {method === 'cashapp' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: '.84rem', color: '#a7f3d0', fontWeight: 700 }}>
            Tap the Cash App Pay button below (on desktop, scan the Cash App QR with your phone; on mobile, Cash App opens automatically):
          </div>
          <div id="sq-cash-app-pay" style={{ minHeight: 52 }} />
          {!walletReady && !err && (
            <div className="cx-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} className="sc-spin" /> Loading Cash App Pay…
            </div>
          )}
        </div>
      )}

      {method === 'card' && (
        <>
          <div id="sq-card-container" style={{ minHeight: 90, background: '#120a22', borderRadius: 10, padding: 8 }} />
          <button
            type="button"
            className="cx-btn cx-btn-glow"
            style={{ width: '100%', marginTop: 10 }}
            disabled={!walletReady || busy || submitted}
            onClick={payWithCard}
          >
            {busy ? (
              <><Loader2 size={16} className="sc-spin" /> Processing…</>
            ) : submitted ? (
              <>Payment submitted · Confirming…</>
            ) : (
              <><Lock size={14} /> Pay ${Number(intent.amountUsd).toFixed(2)} securely</>
            )}
          </button>
        </>
      )}

      {method === 'applepay' && <div id="sq-apple-pay" style={{ minHeight: 52 }} />}
      {method === 'googlepay' && <div id="sq-google-pay" style={{ minHeight: 52 }} />}

      {submitted && (
        <div className="cx-ok" style={{ marginTop: 10 }}>
          Authorization received! Waiting for Square confirmation to credit your coins automatically…
        </div>
      )}
      {err && <div className="cx-err" style={{ marginTop: 10 }}>{err}</div>}
      <p className="cx-note" style={{ marginTop: 10 }}>
        <Lock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
        Processed securely via Square Web Payments SDK — card &amp; Cash App credentials never touch our servers. Coins credit automatically once confirmed.
      </p>
    </div>
  );
}
