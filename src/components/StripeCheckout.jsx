import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { loadStripe } from '../services/stripeSdk';

/**
 * Embedded Stripe Payment Element inline inside CashierModal.
 * Tokenises and confirms directly in Stripe's iframes via client_secret;
 * Gold Coins are credited ONLY after our backend verifies the signed Stripe webhook.
 */
export default function StripeCheckout({ intent, clientAction, userEmail = '', onSubmitted, onError }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [err, setErr] = useState('');
  const refs = useRef({ stripe: null, elements: null, paymentElement: null });

  const fail = (e) => {
    const msg = e?.message || 'Payment could not be completed.';
    setErr(msg);
    onError?.(e);
  };

  useEffect(() => {
    let dead = false;
    setReady(false);
    setErr('');
    (async () => {
      try {
        const stripe = await loadStripe(clientAction?.publishableKey);
        if (dead) return;
        const elements = stripe.elements({
          clientSecret: clientAction?.clientSecret,
          appearance: {
            theme: 'night',
            variables: {
              colorPrimary: '#ffd978',
              colorBackground: '#120a22',
              colorText: '#f4ead2',
              colorDanger: '#ff6b6b',
              borderRadius: '10px',
              fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
            },
          },
        });
        const paymentElement = elements.create('payment', {
          layout: 'tabs',
          ...(userEmail ? { defaultValues: { billingDetails: { email: userEmail } } } : {}),
        });
        paymentElement.on('ready', () => {
          if (!dead) setReady(true);
        });
        paymentElement.on('loaderror', (ev) => {
          if (!dead) fail(ev?.error || new Error('Unable to load payment form.'));
        });
        paymentElement.mount('#stripe-payment-element');
        refs.current = { stripe, elements, paymentElement };
        if (!dead) setReady(true);
      } catch (e) {
        if (!dead) fail(e);
      }
    })();

    return () => {
      dead = true;
      const cur = refs.current;
      refs.current = { stripe: null, elements: null, paymentElement: null };
      try {
        cur?.paymentElement?.destroy?.();
      } catch {
        /* ignore cleanup errors */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientAction?.clientSecret, clientAction?.publishableKey]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const { stripe, elements } = refs.current;
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setErr('');
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        fail(submitError);
        setBusy(false);
        return;
      }

      const isHttpOrigin =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');
      const baseReturn = isHttpOrigin
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://oopsiwon.com/';
      const returnUrl = `${baseReturn}?stripe_return=1&intent_id=${encodeURIComponent(intent.id)}`;

      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: returnUrl },
        redirect: 'if_required',
      });

      if (error) {
        fail(error);
        setBusy(false);
        return;
      }

      if (paymentIntent && ['succeeded', 'processing', 'requires_capture'].includes(paymentIntent.status)) {
        setSubmitted(true);
        onSubmitted?.(paymentIntent);
      } else {
        setSubmitted(true);
        onSubmitted?.(paymentIntent || null);
      }
    } catch (ex) {
      fail(ex);
    } finally {
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <div className="cx-ok" role="status">
        Payment submitted — confirming with Stripe and crediting your Gold Coins…
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} style={{ margin: '12px 0' }}>
      <div
        id="stripe-payment-element"
        style={{
          minHeight: 120,
          background: '#120a22',
          borderRadius: 10,
          padding: 12,
          border: '1px solid rgba(212,169,74,.35)',
        }}
      />
      {err && <div className="cx-err">{err}</div>}
      <button
        type="submit"
        className="cx-btn"
        style={{ width: '100%', minHeight: 52, marginTop: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
        disabled={!ready || busy}
      >
        {busy ? (
          <>
            <Loader2 size={16} /> Processing…
          </>
        ) : (
          <>
            <Lock size={14} /> Pay ${Number(intent.amountUsd).toFixed(2)} securely
          </>
        )}
      </button>
      <p className="cx-note">
        <Lock size={12} /> Card, Apple Pay, Google Pay, Cash App Pay &amp; Link details are encrypted by Stripe and never touch our servers. Gold Coins are credited as soon as Stripe confirms payment.
      </p>
    </form>
  );
}
