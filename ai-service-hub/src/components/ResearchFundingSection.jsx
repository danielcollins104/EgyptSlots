import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HeartHandshake,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';

const MONTHLY_PRESETS = [25, 50, 100];
const ONETIME_PRESETS = [25, 50, 100, 250, 500];

const RESEARCH_TRACKS = [
  {
    id: 'general-ai',
    label: 'General AI Research & Open Prototyping',
    desc: 'Supports compute, independent model evaluations, and practical open tools.',
  },
  {
    id: 'fonebotz-grants',
    label: 'Small-Business AI Access Grants (FoneBotz)',
    desc: 'Helps mom-and-pop shops afford 24/7 AI phone coverage without enterprise budgets.',
  },
  {
    id: 'legacy-ethics',
    label: 'Legacy Ethics & Family Preservation Lab',
    desc: 'Funds consent-first voice/video safety, encryption, and sponsored vaults for grieving families.',
  },
  {
    id: 'ai-reporting',
    label: 'Independent AI Inventions Reporting',
    desc: 'Keeps our AI breakthroughs dispatch ad-light, transparent, and grounded in real sources.',
  },
];

const STORAGE_KEY = 'ai_service_hub_research_pledges_v1';

export default function ResearchFundingSection() {
  // Default to recurring monthly support
  const [cadence, setCadence] = useState('monthly');
  const [amount, setAmount] = useState(50);
  const [customAmount, setCustomAmount] = useState('');
  const [track, setTrack] = useState(RESEARCH_TRACKS[0].id);
  const [supporterName, setSupporterName] = useState('');
  const [supporterEmail, setSupporterEmail] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [pledges, setPledges] = useState([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(saved)) setPledges(saved);
    } catch {
      // Ignore storage errors
    }

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const status = params.get('donation');
      if (status === 'success') {
        setCheckoutBanner({
          type: 'success',
          message:
            'Thank you! Your Stripe contribution to AI Service Hub LLC Research has been received. Stripe has sent your receipt by email.',
        });
      } else if (status === 'canceled') {
        setCheckoutBanner({
          type: 'info',
          message: 'Checkout was canceled — no charge was made. You can adjust your amount anytime below.',
        });
      }
    }
  }, []);

  const presets = cadence === 'monthly' ? MONTHLY_PRESETS : ONETIME_PRESETS;
  const activeAmount = customAmount ? Number(customAmount) : amount;
  const numericPreviewAmt = Math.max(5, Math.min(10000, Math.round(activeAmount || 50)));
  const selectedTrackObj =
    RESEARCH_TRACKS.find((t) => t.id === track) || RESEARCH_TRACKS[0];

  const getDirectPaymentLink = (numericAmt) => {
    const links = SITE_CONFIG.stripe.paymentLinks;
    if (cadence === 'monthly') {
      if (!customAmount && numericAmt === 25 && links.monthly25) return links.monthly25;
      if (!customAmount && numericAmt === 50 && links.monthly50) return links.monthly50;
      if (!customAmount && numericAmt === 100 && links.monthly100) return links.monthly100;
      if (links.monthlyCustom) return links.monthlyCustom;
    } else if (links.oneTimeCustom) {
      return links.oneTimeCustom;
    }
    return '';
  };

  const directCheckoutBase = getDirectPaymentLink(numericPreviewAmt);
  const directCheckoutHref = (() => {
    if (!directCheckoutBase) return '';
    try {
      const url = new URL(directCheckoutBase);
      if (supporterEmail.trim()) {
        url.searchParams.set('prefilled_email', supporterEmail.trim());
      }
      return url.toString();
    } catch {
      return directCheckoutBase;
    }
  })();

  const saveLocalRecord = (numericAmt) => {
    const record = {
      id: `ASH-${Date.now().toString(36).toUpperCase()}`,
      amount: numericAmt,
      cadence,
      trackLabel: selectedTrackObj.label,
      supporterName: supporterName.trim() || 'Supporter',
      supporterEmail: supporterEmail.trim(),
      note: note.trim(),
      createdAt: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    };

    const updated = [record, ...pledges].slice(0, 5);
    setPledges(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
    return record;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const numericAmt = Math.max(5, Math.min(10000, Math.round(activeAmount || 50)));
    const record = saveLocalRecord(numericAmt);

    if (directCheckoutHref) {
      window.open(directCheckoutHref, '_blank', 'noopener,noreferrer');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: numericAmt,
          cadence,
          track,
          trackLabel: selectedTrackObj.label,
          name: supporterName.trim(),
          email: supporterEmail.trim(),
          note: note.trim(),
          referenceId: record.id,
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.url) {
        window.location.href = data.url;
        return;
      }

      setReceipt({
        ...record,
        statusNote:
          data?.message ||
          'Unable to launch Stripe Checkout right now. Please try again or email us directly.',
      });
    } catch {
      setReceipt({
        ...record,
        statusNote: 'Network issue launching Stripe Checkout. Please try again shortly.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="fund-research" className="hub-section hub-section--paper">
      <div className="hub-container">
        <div className="funding-grid">
          <div>
            <span className="hub-eyebrow hub-eyebrow--ink">
              <HeartHandshake size={14} aria-hidden="true" />
              Donate &amp; Fund Independent AI Research
            </span>
            <h2 id="funding-heading" className="hub-section__title">
              Back AI built for real families &amp; small businesses — not big-tech lock-in.
            </h2>
            <p className="hub-section__desc">
              Every contribution directly fuels AI Service Hub LLC&apos;s independent AI
              inventions reporting, low-latency small-business voice research, and
              consent-first Legacy preservation work. Become a recurring monthly research
              patron or make a custom one-time contribution via Stripe.
            </p>

            <div className="funding-breakdown">
              <div className="funding-bar-row">
                <div className="funding-bar-row__top">
                  <span>Applied AI Prototyping &amp; Compute</span>
                  <span>55%</span>
                </div>
                <div className="funding-bar-track">
                  <div className="funding-bar-fill" style={{ width: '55%' }} />
                </div>
              </div>

              <div className="funding-bar-row">
                <div className="funding-bar-row__top">
                  <span>Independent AI Inventions Reporting</span>
                  <span>25%</span>
                </div>
                <div className="funding-bar-track">
                  <div className="funding-bar-fill" style={{ width: '25%' }} />
                </div>
              </div>

              <div className="funding-bar-row">
                <div className="funding-bar-row__top">
                  <span>Family Legacy Vault &amp; Small-Business Grants</span>
                  <span>20%</span>
                </div>
                <div className="funding-bar-track">
                  <div className="funding-bar-fill" style={{ width: '20%' }} />
                </div>
              </div>
            </div>

            <p
              style={{
                marginTop: '1.35rem',
                fontSize: '0.84rem',
                color: '#4b5568',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem',
              }}
            >
              <ShieldCheck size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px', color: '#0f766e' }} />
              <span>
                AI Service Hub LLC is a private LLC funding independent research and
                community grants; contributions are research sponsorships rather than
                501(c)(3) tax-deductible charitable donations. For institutional grants or
                direct inquiries, email{' '}
                <a
                  href={`mailto:${SITE_CONFIG.owner.researchEmail}`}
                  style={{ textDecoration: 'underline', fontWeight: 600 }}
                >
                  {SITE_CONFIG.owner.researchEmail}
                </a>
                .
              </span>
            </p>
          </div>

          <div className="funding-card">
            {checkoutBanner && (
              <div
                className="funding-receipt"
                role="status"
                aria-live="polite"
                style={{ marginTop: 0, marginBottom: '1.1rem' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}>
                  <CheckCircle2 size={17} aria-hidden="true" />
                  <span>{checkoutBanner.type === 'success' ? 'Payment Confirmed' : 'Checkout Notice'}</span>
                </div>
                <p style={{ margin: '0.35rem 0 0' }}>{checkoutBanner.message}</p>
              </div>
            )}

            <form aria-labelledby="funding-heading" onSubmit={handleSubmit} noValidate>
              <div className="funding-toggle" role="group" aria-label="Contribution frequency">
                <button
                  type="button"
                  aria-pressed={cadence === 'monthly'}
                  className={cadence === 'monthly' ? 'is-active' : ''}
                  onClick={() => {
                    setCadence('monthly');
                    if (!MONTHLY_PRESETS.includes(amount) && !customAmount) setAmount(50);
                  }}
                >
                  Monthly Research Patron
                </button>
                <button
                  type="button"
                  aria-pressed={cadence === 'one-time'}
                  className={cadence === 'one-time' ? 'is-active' : ''}
                  onClick={() => setCadence('one-time')}
                >
                  One-Time Support
                </button>
              </div>

              <label className="funding-label" htmlFor="funding-track">
                Direct your contribution to
              </label>
              <select
                id="funding-track"
                name="research_track"
                className="hub-input hub-input--light"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
              >
                {RESEARCH_TRACKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <p style={{ margin: '0.45rem 0 1rem', fontSize: '0.82rem', color: '#4b5568' }}>
                {selectedTrackObj.desc}
              </p>

              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="funding-label">
                  {cadence === 'monthly'
                    ? 'Choose a monthly recurring amount (USD)'
                    : 'Choose a one-time amount (USD)'}
                </legend>
                <div className="funding-amounts">
                  {presets.map((val) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={!customAmount && amount === val}
                      className={`funding-amt ${!customAmount && amount === val ? 'is-selected' : ''}`}
                      onClick={() => {
                        setAmount(val);
                        setCustomAmount('');
                      }}
                    >
                      ${val}
                      {cadence === 'monthly' ? '/mo' : ''}
                    </button>
                  ))}
                </div>
              </fieldset>

              <label className="funding-label" htmlFor="custom-amount">
                Custom amount in USD (optional, $5–$10,000)
              </label>
              <input
                id="custom-amount"
                name="custom_amount"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={cadence === 'monthly' ? 'Enter custom monthly USD amount' : 'Enter custom one-time USD amount'}
                className="hub-input hub-input--light"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value.replace(/[^0-9]/g, ''))}
              />

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '0.75rem',
                  marginTop: '0.75rem',
                }}
              >
                <div>
                  <label className="funding-label" htmlFor="supporter-name" style={{ marginTop: 0 }}>
                    Your Name (optional)
                  </label>
                  <input
                    id="supporter-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    className="hub-input hub-input--light"
                    placeholder="Full name"
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="funding-label" htmlFor="supporter-email" style={{ marginTop: 0 }}>
                    Email (optional — or enter on Stripe)
                  </label>
                  <input
                    id="supporter-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="hub-input hub-input--light"
                    placeholder="name@domain.com"
                    value={supporterEmail}
                    onChange={(e) => setSupporterEmail(e.target.value)}
                  />
                </div>
              </div>

              <label className="funding-label" htmlFor="supporter-note">
                Research suggestion or dedication note (optional)
              </label>
              <input
                id="supporter-note"
                name="note"
                type="text"
                className="hub-input hub-input--light"
                placeholder="Dedication or research topic request"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />

              {directCheckoutHref ? (
                <a
                  href={directCheckoutHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => saveLocalRecord(numericPreviewAmt)}
                  className="hub-btn hub-btn--primary"
                  style={{ width: '100%', marginTop: '1.25rem', padding: '0.92rem 1.25rem' }}
                >
                  <CreditCard size={16} aria-hidden="true" />
                  {cadence === 'monthly'
                    ? customAmount
                      ? `Support $${numericPreviewAmt}/month (Custom) via Stripe`
                      : `Support $${numericPreviewAmt}/month via Stripe`
                    : `Donate $${numericPreviewAmt} One-Time via Stripe`}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="hub-btn hub-btn--primary"
                  style={{ width: '100%', marginTop: '1.25rem', padding: '0.92rem 1.25rem' }}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} aria-hidden="true" />
                      Opening Secure Stripe Checkout...
                    </>
                  ) : (
                    <>
                      <CreditCard size={16} aria-hidden="true" />
                      {cadence === 'monthly'
                        ? `Support $${numericPreviewAmt}/month via Stripe`
                        : `Donate $${numericPreviewAmt} One-Time via Stripe`}
                      <ExternalLink size={14} aria-hidden="true" />
                    </>
                  )}
                </button>
              )}

              <div
                style={{
                  marginTop: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  fontSize: '0.78rem',
                  color: '#4b5568',
                }}
              >
                <Lock size={13} color="#0f766e" aria-hidden="true" />
                <span>
                  Secured by Stripe Checkout · Cards, Apple Pay &amp; Google Pay · Cancel monthly anytime
                </span>
              </div>
            </form>

            {receipt && (
              <div className="funding-receipt" role="status" aria-live="polite">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}>
                  <Sparkles size={17} aria-hidden="true" />
                  <span>Reference #{receipt.id}</span>
                </div>
                <p style={{ margin: '0.45rem 0 0' }}>{receipt.statusNote}</p>
              </div>
            )}

            {pledges.length > 0 && (
              <div className="funding-history">
                <strong>Recent checkout history on this browser:</strong>
                <ul style={{ margin: '0.45rem 0 0', paddingLeft: '1.1rem' }}>
                  {pledges.map((p) => (
                    <li key={p.id}>
                      #{p.id} — ${p.amount} ({p.cadence}) · {p.trackLabel} ({p.createdAt})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
