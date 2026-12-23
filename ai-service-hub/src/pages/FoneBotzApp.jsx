import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Loader2,
  PhoneCall,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import NetworkBar from '../components/NetworkBar';
import LegalDialog from '../components/LegalDialog';
import { SITE_CONFIG, getSiteUrl } from '../config/siteConfig';

const INDUSTRIES = [
  {
    id: 'hvac',
    name: 'HVAC & Plumbing',
    business: 'Local HVAC & Plumbing Line',
    callerName: 'Homeowner',
    intent: 'Urgent AC Repair',
    slot: 'Next Morning · 8:30 AM Window',
    smsSent: 'Confirmed: Dispatch window 8:30–10:00 AM + instant technician ETA text.',
    lines: [
      {
        who: 'FoneBotz',
        text: 'Thanks for calling! Our 24/7 assistant is here to help — do you need to book a service visit or check pricing?',
      },
      {
        who: 'Caller',
        text: 'Our AC stopped blowing cold air this evening. Do you have any opening tomorrow morning?',
      },
      {
        who: 'FoneBotz',
        text: 'We have an 8:30 AM arrival window tomorrow morning, with the diagnostic fee credited toward any approved repair. Would you like me to reserve that slot?',
      },
      {
        who: 'Caller',
        text: 'Yes, please lock in 8:30 AM and text me the confirmation.',
      },
      {
        who: 'FoneBotz',
        text: "You're booked for 8:30 AM tomorrow. I just sent your SMS confirmation and alerted our morning dispatch lead.",
      },
    ],
  },
  {
    id: 'dental',
    name: 'Dental Clinic',
    business: 'Family Dental Reception',
    callerName: 'New Patient',
    intent: 'Exam & Cleaning Appointment',
    slot: 'Thursday · 2:15 PM',
    smsSent: 'Booked: New patient exam & cleaning Thu 2:15 PM + digital intake link.',
    lines: [
      {
        who: 'FoneBotz',
        text: 'Thanks for calling our dental office! Are you calling to schedule an appointment or check accepted insurance plans?',
      },
      {
        who: 'Caller',
        text: 'Do you accept PPO dental plans, and do you have an afternoon cleaning open this week?',
      },
      {
        who: 'FoneBotz',
        text: 'Yes, we work with major PPO plans and verify benefits before your visit. We have a cleaning open Thursday at 2:15 PM — shall I reserve it?',
      },
      {
        who: 'Caller',
        text: 'Thursday at 2:15 PM works great.',
      },
      {
        who: 'FoneBotz',
        text: "You're confirmed for Thursday at 2:15 PM. I've texted your calendar invite and quick mobile intake form.",
      },
    ],
  },
  {
    id: 'auto',
    name: 'Auto Repair',
    business: 'Independent Auto & Brake Shop',
    callerName: 'Vehicle Owner',
    intent: 'Brake Inspection & Estimate',
    slot: 'Friday · 9:00 AM Drop-Off',
    smsSent: 'Confirmed: Brake inspection bay reserved Fri 9:00 AM with upfront written estimate.',
    lines: [
      {
        who: 'FoneBotz',
        text: 'Thanks for calling the shop! How can we help get your vehicle taken care of today?',
      },
      {
        who: 'Caller',
        text: 'My brakes started squealing this morning. Can I drop my SUV off Friday morning?',
      },
      {
        who: 'FoneBotz',
        text: 'Yes — we have a 9:00 AM inspection bay open Friday and always give an upfront written estimate before starting work. Want me to put you on the schedule?',
      },
      {
        who: 'Caller',
        text: 'Yes, Friday at 9:00 AM is perfect.',
      },
      {
        who: 'FoneBotz',
        text: 'Booked for Friday at 9:00 AM. Your confirmation text with our shop address is on the way.',
      },
    ],
  },
  {
    id: 'law',
    name: 'Law Office',
    business: 'Estate & Family Law Intake',
    callerName: 'Prospective Client',
    intent: 'Initial Consultation Intake',
    slot: 'Tuesday · 11:00 AM Phone Consult',
    smsSent: 'Scheduled: 20-minute intake consultation Tue 11:00 AM + preparation checklist.',
    lines: [
      {
        who: 'FoneBotz',
        text: 'Thank you for calling our law office. How may I route your call or schedule an initial consultation?',
      },
      {
        who: 'Caller',
        text: 'We need help setting up a family will and trust. How do consultations work?',
      },
      {
        who: 'FoneBotz',
        text: 'We offer a structured 20-minute intake call to review your goals and flat-fee options. Tuesday at 11:00 AM is available — would you like to reserve it?',
      },
      {
        who: 'Caller',
        text: 'Yes, Tuesday at 11 works for us.',
      },
      {
        who: 'FoneBotz',
        text: "You're confirmed for Tuesday at 11:00 AM, and we've texted a short preparation checklist.",
      },
    ],
  },
  {
    id: 'restaurant',
    name: 'Local Restaurant',
    business: 'Neighborhood Bistro Host Line',
    callerName: 'Dining Guest',
    intent: 'Group Table Reservation',
    slot: 'Saturday · 6:30 PM (Party of 8)',
    smsSent: 'Confirmed: Table for 8 reserved Saturday at 6:30 PM.',
    lines: [
      {
        who: 'FoneBotz',
        text: 'Thanks for calling! Would you like to reserve a table, hear tonight’s specials, or check hours and directions?',
      },
      {
        who: 'Caller',
        text: 'Do you have room for 8 guests this Saturday around 6:30 PM for a family dinner?',
      },
      {
        who: 'FoneBotz',
        text: 'We have a large table open at 6:30 PM Saturday for 8 guests. Shall I lock that reservation under your name?',
      },
      {
        who: 'Caller',
        text: 'Yes please, thank you!',
      },
      {
        who: 'FoneBotz',
        text: "All set for 8 guests at 6:30 PM Saturday! We'll text you a quick reminder Saturday afternoon.",
      },
    ],
  },
];

export default function FoneBotzApp() {
  const [selectedIndustry, setSelectedIndustry] = useState(INDUSTRIES[0]);
  const [visibleLines, setVisibleLines] = useState(INDUSTRIES[0].lines.length);
  const [isPlaying, setIsPlaying] = useState(false);

  // Missed-call ROI calculator
  const [missedPerWeek, setMissedPerWeek] = useState(7);
  const [avgJobValue, setAvgJobValue] = useState(320);
  const [closeRate, setCloseRate] = useState(40);

  // Direct setup request for Daniel Collins (persisted in Cloudflare KV)
  const [leadName, setLeadName] = useState('');
  const [leadBusiness, setLeadBusiness] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadNotes, setLeadNotes] = useState('');
  const [leadWebsite, setLeadWebsite] = useState('');
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadResult, setLeadResult] = useState(null);
  const [legalTopic, setLegalTopic] = useState(null);

  const monthlyRecovered = Math.round(missedPerWeek * 4.33 * (closeRate / 100) * avgJobValue);
  const annualRecovered = monthlyRecovered * 12;

  const handleSelectIndustry = (ind) => {
    setSelectedIndustry(ind);
    setVisibleLines(ind.lines.length);
    setIsPlaying(false);
  };

  const replaySimulation = () => {
    setIsPlaying(true);
    setVisibleLines(1);
    let step = 1;
    const total = selectedIndustry.lines.length;
    const timer = setInterval(() => {
      step += 1;
      setVisibleLines(step);
      if (step >= total) {
        clearInterval(timer);
        setIsPlaying(false);
      }
    }, 600);
  };

  const handleLeadSubmit = async (e) => {
    e.preventDefault();
    if (!leadName.trim() || !leadBusiness.trim() || !leadPhone.trim()) return;
    setLeadSubmitting(true);
    setLeadResult(null);

    try {
      const res = await fetch('/api/fonebotz-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: leadName.trim(),
          businessName: leadBusiness.trim(),
          contact: leadPhone.trim(),
          notes: leadNotes.trim(),
          website: leadWebsite,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setLeadResult({
          ok: true,
          refId: data.id,
          business: leadBusiness.trim(),
          name: leadName.trim(),
          contact: leadPhone.trim(),
        });
        setLeadName('');
        setLeadBusiness('');
        setLeadPhone('');
        setLeadNotes('');
      } else {
        setLeadResult({
          ok: false,
          message: data?.message || 'Please check your details and try again.',
        });
      }
    } catch {
      setLeadResult({
        ok: false,
        message: `Network issue saving your request. You can email Daniel Collins directly at ${SITE_CONFIG.owner.email}.`,
      });
    } finally {
      setLeadSubmitting(false);
    }
  };

  return (
    <div className="fb-app">
      <NetworkBar activeSite="fonebotz" variant="light" />

      <header className="fb-header">
        <div className="fb-container fb-header__inner">
          <a href={getSiteUrl('fonebotz')} className="fb-brand">
            <span className="fb-brand__icon" aria-hidden="true">
              <PhoneCall size={18} />
            </span>
            <span>
              FoneBotz
              <span className="fb-brand__sub">by Daniel Collins · AI Service Hub LLC</span>
            </span>
          </a>

          <nav className="fb-nav" aria-label="FoneBotz">
            <a href="#call-flow">Call Flow</a>
            <a href="#roi">ROI Calculator</a>
            <a href="#daniel-collins">Owner Daniel Collins</a>
            <a href="#pricing">Pricing</a>
          </nav>

          <a href="#book-dan" className="fb-btn fb-btn--orange fb-btn--sm">
            Request Setup with Dan
          </a>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {/* Hero */}
        <section className="fb-hero">
          <div className="fb-container">
            <div className="fb-hero__grid">
              <div>
                <span className="fb-live-pill">
                  <span className="fb-live-dot" aria-hidden="true" />
                  FONEBOTZ · 24/7 SMALL-BUSINESS AI RECEPTIONIST
                </span>
                <h1 className="fb-hero__title">
                  Never miss another customer call — <span>even at the dinner table.</span>
                </h1>
                <p className="fb-hero__lead">
                  FoneBotz builds practical, natural-sounding AI phone bots for small
                  businesses. Your bot picks up on the first ring, answers questions, books
                  appointments, and texts you the summary — so you never lose a lead while
                  you&apos;re on a job or spending time with family.
                </p>

                <div className="fb-hero__actions">
                  <a href="#book-dan" className="fb-btn fb-btn--orange">
                    Get Your Custom FoneBot
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                  <a href="#call-flow" className="fb-btn fb-btn--outline">
                    <Play size={16} aria-hidden="true" />
                    Preview Call Workflows
                  </a>
                </div>

                <div className="fb-hero__owner-strip">
                  <span className="fb-owner-badge" aria-hidden="true">DC</span>
                  <div>
                    <strong>Owned &amp; Operated by Daniel Collins</strong>
                    <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                      Direct Small-Business Onboarding · A Division of AI Service Hub LLC
                    </div>
                  </div>
                </div>
              </div>

              <div className="fb-hero__visual">
                <div className="fb-hero__photo">
                  <img
                    src="/images/fonebotz-hero.jpg"
                    alt="Small business counter with smartphone running active FoneBotz AI voice receptionist"
                    width={1344}
                    height={756}
                    fetchPriority="high"
                    decoding="async"
                  />
                </div>
                <div className="fb-floating-call">
                  <div>
                    <div
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: '0.7rem',
                        color: '#34d399',
                        textTransform: 'uppercase',
                      }}
                    >
                      ● First-Ring Answer · Job Booked
                    </div>
                    <strong style={{ fontSize: '0.96rem' }}>
                      &ldquo;Morning slot confirmed + SMS sent to caller&rdquo;
                    </strong>
                  </div>
                  <span
                    style={{
                      padding: '0.35rem 0.7rem',
                      borderRadius: '8px',
                      background: 'rgba(234, 88, 12, 0.22)',
                      color: '#fdba74',
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '0.76rem',
                    }}
                  >
                    24/7 Coverage
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Call Flow Preview */}
        <section id="call-flow" className="fb-section fb-section--white">
          <div className="fb-container">
            <span className="fb-eyebrow">Live Call Workflows by Trade</span>
            <h2 className="fb-h2">How FoneBotz Handles Real Small-Business Calls</h2>
            <p className="fb-lead">
              Select your industry to inspect how FoneBotz greets callers, answers common
              questions, books onto your schedule, and sends an instant SMS confirmation.
            </p>

            <div className="fb-sim-shell">
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '1rem',
                  marginBottom: '1rem',
                }}
              >
                <div className="fb-industry-tabs" role="group" aria-label="Select business type" style={{ marginBottom: 0 }}>
                  {INDUSTRIES.map((ind) => (
                    <button
                      key={ind.id}
                      type="button"
                      aria-pressed={selectedIndustry.id === ind.id}
                      className={`fb-industry-tab ${selectedIndustry.id === ind.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectIndustry(ind)}
                    >
                      {ind.name}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="fb-btn fb-btn--outline fb-btn--sm"
                  onClick={replaySimulation}
                  disabled={isPlaying}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {isPlaying ? 'Playing Call Flow...' : 'Replay Call Flow'}
                </button>
              </div>

              <div className="fb-sim-grid">
                <div className="fb-transcript" aria-live="polite">
                  {selectedIndustry.lines.slice(0, visibleLines).map((line, idx) => (
                    <div
                      key={idx}
                      className={`fb-bubble ${
                        line.who === 'FoneBotz' ? 'fb-bubble--bot' : 'fb-bubble--caller'
                      }`}
                    >
                      <span className="fb-bubble__who">
                        {line.who === 'FoneBotz'
                          ? `FoneBotz · ${selectedIndustry.business}`
                          : `Incoming Caller · ${selectedIndustry.callerName}`}
                      </span>
                      {line.text}
                    </div>
                  ))}
                </div>

                <div className="fb-outcome-card">
                  <div>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        color: '#34d399',
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        marginBottom: '0.85rem',
                      }}
                    >
                      <CalendarCheck2 size={15} aria-hidden="true" />
                      INSTANT OWNER SUMMARY
                    </div>
                    <div className="fb-outcome-row">
                      <span>Line</span>
                      <strong>{selectedIndustry.business}</strong>
                    </div>
                    <div className="fb-outcome-row">
                      <span>Caller</span>
                      <strong>{selectedIndustry.callerName}</strong>
                    </div>
                    <div className="fb-outcome-row">
                      <span>Request</span>
                      <strong>{selectedIndustry.intent}</strong>
                    </div>
                    <div className="fb-outcome-row">
                      <span>Booked Slot</span>
                      <strong style={{ color: '#fdba74' }}>{selectedIndustry.slot}</strong>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '0.85rem',
                      borderRadius: '10px',
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(16, 185, 129, 0.25)',
                      fontSize: '0.84rem',
                      color: '#d1fae5',
                    }}
                  >
                    <strong style={{ display: 'block', marginBottom: '0.25rem' }}>
                      Auto-SMS Sent to Customer:
                    </strong>
                    {selectedIndustry.smsSent}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Missed Call ROI Calculator */}
        <section id="roi" className="fb-section">
          <div className="fb-container">
            <span className="fb-eyebrow">Missed-Call Revenue Calculator</span>
            <h2 className="fb-h2">What Are Unanswered Calls Costing Your Business?</h2>
            <p className="fb-lead">
              Most callers who hit voicemail call the next local business on Google. Adjust
              the sliders to estimate what FoneBotz can recover each month.
            </p>

            <div className="fb-calc-grid">
              <div className="fb-calc-controls">
                <div>
                  <div className="fb-slider-head">
                    <label htmlFor="calc-missed">Missed calls per week</label>
                    <strong>{missedPerWeek} calls / wk</strong>
                  </div>
                  <input
                    id="calc-missed"
                    type="range"
                    min="1"
                    max="40"
                    value={missedPerWeek}
                    onChange={(e) => setMissedPerWeek(Number(e.target.value))}
                    className="fb-range"
                  />
                </div>

                <div>
                  <div className="fb-slider-head">
                    <label htmlFor="calc-value">Average job or customer value</label>
                    <strong>${avgJobValue.toLocaleString()}</strong>
                  </div>
                  <input
                    id="calc-value"
                    type="range"
                    min="50"
                    max="2500"
                    step="25"
                    value={avgJobValue}
                    onChange={(e) => setAvgJobValue(Number(e.target.value))}
                    className="fb-range"
                  />
                </div>

                <div>
                  <div className="fb-slider-head">
                    <label htmlFor="calc-rate">Percent of answered callers who book</label>
                    <strong>{closeRate}%</strong>
                  </div>
                  <input
                    id="calc-rate"
                    type="range"
                    min="10"
                    max="80"
                    step="5"
                    value={closeRate}
                    onChange={(e) => setCloseRate(Number(e.target.value))}
                    className="fb-range"
                  />
                </div>
              </div>

              <div className="fb-calc-result">
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: '0.74rem',
                    color: '#94a3b8',
                    textTransform: 'uppercase',
                  }}
                >
                  Estimated Monthly Revenue Recovered
                </span>
                <div className="fb-calc-big">${monthlyRecovered.toLocaleString()}</div>
                <p style={{ margin: '0 0 1.25rem', color: '#cbd5e1', fontSize: '0.95rem' }}>
                  That&apos;s roughly{' '}
                  <strong style={{ color: '#ffffff' }}>
                    ${annualRecovered.toLocaleString()}/year
                  </strong>{' '}
                  in jobs you already earned through word-of-mouth and local search —
                  without hiring an after-hours call center.
                </p>
                <a href="#book-dan" className="fb-btn fb-btn--orange" style={{ width: '100%' }}>
                  Build My Custom FoneBot with Daniel Collins
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Meet Owner Daniel Collins + Direct Booking (Persisted to Cloudflare KV) */}
        <section id="daniel-collins" className="fb-section fb-section--white">
          <div className="fb-container">
            <div className="fb-owner-grid">
              <div className="fb-owner-card">
                <span className="fb-eyebrow">Meet the Owner</span>
                <h2 className="fb-h2">Daniel Collins</h2>
                <p style={{ margin: '0 0 1rem', fontWeight: 600, color: '#334155' }}>
                  Owner, FoneBotz · Founder, AI Service Hub LLC
                </p>
                <p style={{ margin: 0, color: '#475569' }}>
                  Daniel built FoneBotz around a straightforward belief: AI shouldn&apos;t
                  only serve Fortune 500 enterprises — it should liberate independent small
                  business owners from pointless busywork and give them hours of life back
                  for their families.
                </p>

                <blockquote className="fb-quote">
                  &ldquo;Technology should work for you, not chain you to a ringing phone at
                  7 PM. When FoneBotz handles routine calls, you keep your customers happy
                  and still make it to dinner.&rdquo;
                  <footer style={{ marginTop: '0.5rem', fontSize: '0.84rem', fontWeight: 700, color: '#ea580c' }}>
                    — Daniel Collins, Owner of FoneBotz
                  </footer>
                </blockquote>

                <div style={{ display: 'grid', gap: '0.65rem', marginTop: '1.25rem', fontSize: '0.9rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <UserCheck size={17} color="#ea580c" aria-hidden="true" />
                    <span>Hands-on onboarding directly with Daniel Collins&apos; team</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <Clock size={17} color="#ea580c" aria-hidden="true" />
                    <span>Live on your existing business phone number in days, not months</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <ShieldCheck size={17} color="#ea580c" aria-hidden="true" />
                    <span>No long-term lock-in — transparent monthly small-business plans</span>
                  </div>
                </div>
              </div>

              <div id="book-dan" className="fb-form-card">
                <span className="fb-eyebrow">Direct Setup Request</span>
                <h3
                  id="fonebotz-form-heading"
                  style={{
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontSize: '1.55rem',
                    margin: '0 0 0.4rem',
                  }}
                >
                  Request Your Custom FoneBotz Setup
                </h3>
                <p style={{ margin: '0 0 1.25rem', fontSize: '0.92rem', color: '#475569' }}>
                  Tell Daniel Collins about your business and we&apos;ll configure a custom
                  phone line trained on your services so you can test it directly.
                </p>

                <form aria-labelledby="fonebotz-form-heading" onSubmit={handleLeadSubmit}>
                  <div className="hp-field" aria-hidden="true">
                    <label htmlFor="fb-website">Leave blank</label>
                    <input
                      id="fb-website"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={leadWebsite}
                      onChange={(e) => setLeadWebsite(e.target.value)}
                    />
                  </div>

                  <label className="fb-label" htmlFor="fb-name">
                    Your Full Name *
                  </label>
                  <input
                    id="fb-name"
                    name="name"
                    type="text"
                    required
                    autoComplete="name"
                    className="fb-input"
                    placeholder="Your full name"
                    value={leadName}
                    onChange={(e) => {
                      setLeadName(e.target.value);
                      setLeadResult(null);
                    }}
                  />
                  <div className="field-error">Please enter your name.</div>

                  <label className="fb-label" htmlFor="fb-biz">
                    Business Name &amp; Industry *
                  </label>
                  <input
                    id="fb-biz"
                    name="organization"
                    type="text"
                    required
                    autoComplete="organization"
                    className="fb-input"
                    placeholder="Business name and trade or industry"
                    value={leadBusiness}
                    onChange={(e) => setLeadBusiness(e.target.value)}
                  />
                  <div className="field-error">Please enter your business name.</div>

                  <label className="fb-label" htmlFor="fb-phone">
                    Best Phone Number or Email *
                  </label>
                  <input
                    id="fb-phone"
                    name="contact"
                    type="text"
                    required
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="fb-input"
                    placeholder="Phone number or email address"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                  />
                  <div className="field-error">Please enter a phone number or email we can reach you at.</div>

                  <label className="fb-label" htmlFor="fb-notes">
                    What calls should FoneBotz handle first? (optional)
                  </label>
                  <textarea
                    id="fb-notes"
                    name="notes"
                    rows={3}
                    className="fb-input"
                    placeholder="After-hours calls, appointment scheduling, pricing FAQs, urgent forwarding..."
                    value={leadNotes}
                    onChange={(e) => setLeadNotes(e.target.value)}
                  />

                  <button
                    type="submit"
                    disabled={leadSubmitting}
                    className="fb-btn fb-btn--orange"
                    style={{ width: '100%', marginTop: '1.15rem', padding: '0.88rem' }}
                  >
                    {leadSubmitting ? <Loader2 size={16} aria-hidden="true" /> : <Smartphone size={16} aria-hidden="true" />}
                    {leadSubmitting ? 'Sending Request...' : 'Send Request to Daniel Collins'}
                  </button>
                </form>

                {leadResult && (
                  <div
                    role="status"
                    aria-live="polite"
                    style={{
                      marginTop: '1rem',
                      padding: '1rem',
                      borderRadius: '12px',
                      background: leadResult.ok ? '#ecfdf5' : '#fef2f2',
                      border: `1px solid ${leadResult.ok ? '#6ee7b7' : '#fecaca'}`,
                      color: leadResult.ok ? '#065f46' : '#991b1b',
                      fontSize: '0.9rem',
                    }}
                  >
                    {leadResult.ok ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}>
                          <CheckCircle2 size={17} aria-hidden="true" />
                          <span>Setup Request Saved · Ref #{leadResult.refId}</span>
                        </div>
                        <p style={{ margin: '0.35rem 0 0' }}>
                          Thank you, {leadResult.name}. Your FoneBotz request for{' '}
                          <strong>{leadResult.business}</strong> has been logged for Daniel
                          Collins&apos; team. We will follow up at{' '}
                          <strong>{leadResult.contact}</strong>.
                        </p>
                      </>
                    ) : (
                      <p style={{ margin: 0 }}>{leadResult.message}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="fb-section">
          <div className="fb-container">
            <span className="fb-eyebrow">Simple Small-Business Plans</span>
            <h2 className="fb-h2">Cheaper Than Missing One Job a Month</h2>
            <p className="fb-lead">
              Every plan includes custom voice training, instant call summaries, and zero
              long-term contracts.
            </p>

            <div className="fb-pricing-grid">
              <div className="fb-plan">
                <div>
                  <strong style={{ color: '#ea580c', fontSize: '0.85rem' }}>STARTER</strong>
                  <div className="fb-plan__price">
                    $149<span style={{ fontSize: '0.95rem', fontWeight: 500 }}>/mo</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569' }}>
                    Ideal for solo operators and after-hours overflow coverage.
                  </p>
                  <ul>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>24/7 AI answering &amp; call screening</span>
                    </li>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Instant SMS + email lead transcripts</span>
                    </li>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Custom business FAQ knowledge base</span>
                    </li>
                  </ul>
                </div>
                <a href="#book-dan" className="fb-btn fb-btn--outline">
                  Request Starter Setup
                </a>
              </div>

              <div className="fb-plan fb-plan--featured">
                <div>
                  <strong style={{ color: '#fb923c', fontSize: '0.85rem' }}>
                    GROWTH &amp; BOOKING PRO · MOST POPULAR
                  </strong>
                  <div className="fb-plan__price">
                    $299<span style={{ fontSize: '0.95rem', fontWeight: 500 }}>/mo</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: '#cbd5e1' }}>
                    Full AI front desk that books directly onto your calendar.
                  </p>
                  <ul>
                    <li>
                      <Check size={16} color="#34d399" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Live appointment booking &amp; calendar sync</span>
                    </li>
                    <li>
                      <Check size={16} color="#34d399" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Urgent call warm-transfer to your cell</span>
                    </li>
                    <li>
                      <Check size={16} color="#34d399" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Automated customer SMS confirmations</span>
                    </li>
                    <li>
                      <Check size={16} color="#34d399" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>1-on-1 tuning with Daniel Collins&apos; team</span>
                    </li>
                  </ul>
                </div>
                <a href="#book-dan" className="fb-btn fb-btn--orange">
                  Request Growth Setup
                </a>
              </div>

              <div className="fb-plan">
                <div>
                  <strong style={{ color: '#ea580c', fontSize: '0.85rem' }}>MULTI-LOCATION</strong>
                  <div className="fb-plan__price">Custom</div>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569' }}>
                    For multi-truck fleets, clinics, and franchise locations.
                  </p>
                  <ul>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Dedicated phone numbers per branch</span>
                    </li>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>CRM / ServiceTitan / Housecall Pro webhooks</span>
                    </li>
                    <li>
                      <Check size={16} color="#10b981" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Bilingual English + Spanish voice agents</span>
                    </li>
                  </ul>
                </div>
                <a href="#book-dan" className="fb-btn fb-btn--navy">
                  Contact Daniel Collins
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="fb-footer">
        <div className="fb-container fb-footer__inner">
          <div>
            <strong style={{ color: '#ffffff', fontFamily: "'Space Grotesk', sans-serif" }}>
              FoneBotz · Owner: Daniel Collins
            </strong>
            <div style={{ marginTop: '0.25rem' }}>
              A division of AI Service Hub LLC ·{' '}
              <a href={`mailto:${SITE_CONFIG.owner.email}`} style={{ textDecoration: 'underline' }}>
                {SITE_CONFIG.owner.email}
              </a>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.15rem', alignItems: 'center' }}>
            <a href={getSiteUrl('main')}>AI Service Hub LLC</a>
            <a href={getSiteUrl('legacy')}>Legacy</a>
            <a
              href={SITE_CONFIG.externalLinks.oopsiwon}
              target="_blank"
              rel="noopener noreferrer"
            >
              oopsiwon.com ↗
            </a>
            <a
              href={SITE_CONFIG.externalLinks.instagram}
              target="_blank"
              rel="noopener noreferrer"
            >
              Instagram ({SITE_CONFIG.externalLinks.instagramHandle}) ↗
            </a>
            <button type="button" className="footer-legal-btn" onClick={() => setLegalTopic('privacy')}>
              Privacy
            </button>
            <button type="button" className="footer-legal-btn" onClick={() => setLegalTopic('terms')}>
              Terms
            </button>
            <a
              href={getSiteUrl('main', '#fund-research')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#fb923c' }}
            >
              <HeartHandshake size={14} aria-hidden="true" />
              Fund Research
            </a>
          </div>
        </div>
      </footer>

      <LegalDialog openTopic={legalTopic} onClose={() => setLegalTopic(null)} />
    </div>
  );
}
