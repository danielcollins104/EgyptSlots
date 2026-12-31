import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { loadStripe } from '../services/stripeSdk';

const STRIPE_APPEARANCE = {
  theme: 'stripe',
  labels: 'auto',
  inputs: 'spaced',
  variables: {
    borderRadius: '4px',
    colorBackground: '#ffffff',
    colorDanger: '#df1b41',
    colorPrimary: '#0570de',
    colorSuccess: '#00c853',
    colorText: '#30313d',
    fontFamily: 'default',
    fontSizeBase: '16px',
    spacingUnit: '4px',
  },
};

/**
 * Embedded Stripe Checkout Form SDK (`stripe.initCheckoutFormSdk`, Dahlia).
 * Renders inside Stripe's PCI-hosted iframe via Checkout Session `client_secret`;
 * Gold Coins (and any promotional SC) are credited strictly after our backend
 * verifies the signed Stripe webhook or independently re-fetches the session.
 */
export default function StripeCheckout({ intent, clientAction, onSubmitted, onError }) {
  const [ready, setReady] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [err, setErr] = useState('');
  const formRef = useRef(null);

  const fail = (e) => {
    const msg = e?.message || 'Payment could not be completed.';
    setErr(msg);
    onError?.(e);
  };

  useEffect(() => {
    let dead = false;
    setReady(false);
    setSubmitted(false);
    setErr('');

    (async () => {
      try {
        const publishableKey =
          clientAction?.publishableKey ||
          (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY) ||
          '';
        const stripe = await loadStripe(publishableKey);
        if (dead) return;
        if (typeof stripe.initCheckoutFormSdk !== 'function') {
          throw new Error('Stripe Checkout Form SDK requires https://js.stripe.com/dahlia/stripe.js.');
        }

        const clientSecret = clientAction?.clientSecret
          ? Promise.resolve(clientAction.clientSecret)
          : fetch('/api/create-checkout-session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(intent?.packageId ? { packageId: intent.packageId } : {}),
            })
              .then((response) => response.json())
              .then((json) => json.client_secret);

        const checkout = stripe.initCheckoutFormSdk({
          clientSecret,
          appearance: STRIPE_APPEARANCE,
        });

        const form = checkout.createForm({ layout: 'expanded' });
        formRef.current = form;
        form.mount('#checkout-form');

        const loadActionsResult = await checkout.loadActions();
        if (dead) return;
        setReady(true);

        if (loadActionsResult.type === 'success') {
          form.on('confirm', async (event) => {
            setErr('');
            try {
              const confirmResult = await loadActionsResult.actions.confirm({ formConfirmEvent: event });
              if (dead) return;
              if (confirmResult?.type === 'error') {
                fail(confirmResult.error || new Error('Payment confirmation failed.'));
                return;
              }
              setSubmitted(true);
              onSubmitted?.(confirmResult || null);
            } catch (error) {
              console.error('Payment confirmation error:', error);
              if (!dead) fail(error);
            }
          });
        } else if (loadActionsResult.type === 'error') {
          fail(loadActionsResult.error || new Error('Could not initialize Stripe checkout form.'));
        }
      } catch (e) {
        if (!dead) fail(e);
      }
    })();

    return () => {
      dead = true;
      const cur = formRef.current;
      formRef.current = null;
      try {
        cur?.destroy?.();
      } catch {
        try {
          cur?.unmount?.();
        } catch {
          /* ignore cleanup errors */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientAction?.clientSecret, clientAction?.publishableKey]);

  if (submitted) {
    return (
      <div className="cx-ok" role="status" style={{ margin: '12px 0' }}>
        Payment submitted — confirming with Stripe and crediting your Gold Coins automatically…
      </div>
    );
  }

  return (
    <div style={{ margin: '12px 0' }}>
      {!ready && !err && (
        <div className="cx-note" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Loader2 size={14} className="sc-spin" /> Loading secure Stripe checkout…
        </div>
      )}
      <div
        className="cx-note"
        style={{
          margin: '0 0 8px',
          padding: '8px 10px',
          borderRadius: 8,
          background: 'rgba(255,217,120,.08)',
          border: '1px solid rgba(255,217,120,.28)',
          color: '#fde68a',
          fontSize: '.82rem',
        }}
      >
        Using Google Pay, Apple Pay, or Cash App? <b>Once you click Pay</b>, a secure wallet step will open to finish your payment.
      </div>
      <div
        id="checkout-form"
        style={{
          minHeight: 160,
          background: '#ffffff',
          borderRadius: 10,
          padding: 12,
          border: '1px solid rgba(212,169,74,.45)',
        }}
      />
      {err && <div className="cx-err" style={{ marginTop: 10 }}>{err}</div>}
      <p className="cx-note" style={{ marginTop: 10 }}>
        <Lock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
        Card, Apple Pay, Google Pay, Cash App Pay &amp; Link details are encrypted by Stripe and never touch our servers. Coins credit automatically once Stripe confirms payment.
      </p>
    </div>
  );
}
