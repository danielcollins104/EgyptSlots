import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Heart,
  HeartHandshake,
  Loader2,
  Microscope,
  Newspaper,
  PhoneCall,
  Send,
  Sparkles,
} from 'lucide-react';
import NetworkBar from '../components/NetworkBar';
import ResearchFundingSection from '../components/ResearchFundingSection';
import LegalDialog from '../components/LegalDialog';
import { SITE_CONFIG, getSiteUrl } from '../config/siteConfig';

const DISPATCH_ITEMS = [
  {
    id: 'voice-sub-400',
    category: 'Small Business AI',
    sourceLabel: 'arXiv cs.SD · Speech AI',
    sourceUrl: 'https://arxiv.org/list/cs.SD/recent',
    title: 'Low-Latency Full-Duplex Voice Models for Everyday Business Telephony',
    summary:
      'Streaming turn-detection and real-time voice synthesis now handle natural interruptions and background noise on ordinary phone lines.',
    impact: 'Powers 24/7 small-business call coverage inside FoneBotz so owners keep their evenings with family.',
  },
  {
    id: 'consent-avatars',
    category: 'Digital Continuity',
    sourceLabel: 'C2PA · Content Credentials',
    sourceUrl: 'https://c2pa.org/',
    title: 'Cryptographic Provenance & Consent Standards for Personal Media',
    summary:
      'Open content-credential standards let voice and video keepsakes carry verifiable authorship and transparent AI disclosure.',
    impact: 'Forms the living-consent and ethical disclosure standard we follow for Legacy.',
  },
  {
    id: 'stanford-hai',
    category: 'Robotics & Research',
    sourceLabel: 'Stanford HAI · AI Index',
    sourceUrl: 'https://hai.stanford.edu/ai-index',
    title: 'Falling Inference Costs Bring Frontier Reasoning to Independent Builders',
    summary:
      'Open-weight models and rapid inference cost drops mean independent teams can build specialized automation without enterprise lock-in.',
    impact: 'Lets small businesses and solo founders deploy tools previously reserved for large corporations.',
  },
  {
    id: 'multimodal-tools',
    category: 'Small Business AI',
    sourceLabel: 'arXiv cs.AI · Agentic Tools',
    sourceUrl: 'https://arxiv.org/list/cs.AI/recent',
    title: 'Tool-Using Phone Agents Connecting Voice Calls to Live Calendars & SMS',
    summary:
      'Structured function calling turns spoken customer requests into confirmed appointments and text summaries in seconds.',
    impact: 'Eliminates missed leads for plumbers, clinics, auto shops, and local service companies.',
  },
  {
    id: 'fair-play-rng',
    category: 'Robotics & Research',
    sourceLabel: 'Live Platform · oopsiwon.com',
    sourceUrl: 'https://oopsiwon.com',
    title: 'Durable Edge State Ledgers for Transparent Sweepstakes Play',
    summary:
      'Edge-backed durable ledgers keep game state, bonus triggers, and cross-platform accounts synchronized across web, iOS, Android, and desktop.',
    impact: 'Running live today in our flagship sweepstakes platform at oopsiwon.com.',
  },
  {
    id: 'memory-alignment',
    category: 'Digital Continuity',
    sourceLabel: 'arXiv cs.CL · Persona Alignment',
    sourceUrl: 'https://arxiv.org/list/cs.CL/recent',
    title: 'Value-Anchored Personal Personas with Strict Non-Fabrication Guardrails',
    summary:
      'Structured value profiles constrain generative models to a creator’s stated convictions, scriptures, and real memories.',
    impact: 'Ensures Legacy family videos stay faithful to who you are without inventing false stories.',
  },
];

const CATEGORIES = ['All', 'Small Business AI', 'Digital Continuity', 'Robotics & Research'];

export default function MainHubApp() {
  const [activeCategory, setActiveCategory] = useState('All');
  const [tipTitle, setTipTitle] = useState('');
  const [tipUrl, setTipUrl] = useState('');
  const [tipWebsite, setTipWebsite] = useState('');
  const [tipSubmitting, setTipSubmitting] = useState(false);
  const [tipResult, setTipResult] = useState(null);
  const [legalTopic, setLegalTopic] = useState(null);

  const visibleDispatches =
    activeCategory === 'All'
      ? DISPATCH_ITEMS
      : DISPATCH_ITEMS.filter((item) => item.category === activeCategory);

  const handleTipSubmit = async (e) => {
    e.preventDefault();
    if (!tipTitle.trim()) return;
    setTipSubmitting(true);
    setTipResult(null);

    try {
      const res = await fetch('/api/tips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: tipTitle.trim(),
          sourceUrl: tipUrl.trim(),
          website: tipWebsite,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setTipResult({
          ok: true,
          message: `Submitted to our reporting desk (Ref #${data.id}). Thank you for sharing a verified lead.`,
        });
        setTipTitle('');
        setTipUrl('');
      } else {
        setTipResult({
          ok: false,
          message: data?.message || 'Could not submit right now. Please check your link and try again.',
        });
      }
    } catch {
      setTipResult({
        ok: false,
        message: 'Network issue submitting your tip. You can also email it directly to our reporting desk.',
      });
    } finally {
      setTipSubmitting(false);
    }
  };

  return (
    <div className="hub-app">
      <NetworkBar activeSite="main" variant="dark" />

      <header className="hub-header">
        <div className="hub-container hub-header__inner">
          <a href={getSiteUrl('main')} className="hub-logo">
            <span className="hub-logo__mark" aria-hidden="true">
              <Cpu size={18} />
            </span>
            <span>AI Service Hub</span>
            <span className="hub-logo__llc">LLC</span>
          </a>

          <nav className="hub-nav" aria-label="Primary">
            <a href="#ventures">Ventures</a>
            <a href="#inventions">AI Inventions</a>
            <a href="#research">Research</a>
            <a href={getSiteUrl('fonebotz')}>FoneBotz</a>
            <a href={getSiteUrl('legacy')}>Legacy</a>
          </nav>

          <div className="hub-header__actions">
            <a href="#fund-research" className="hub-btn hub-btn--primary hub-btn--sm">
              <HeartHandshake size={15} aria-hidden="true" />
              Fund Research
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {/* Hero */}
        <section className="hub-hero">
          <div className="hub-container">
            <div className="hub-hero__grid">
              <div>
                <span className="hub-eyebrow">
                  <Sparkles size={14} aria-hidden="true" />
                  AI Service Hub LLC · Inventions · Ventures · Research
                </span>
                <h1 className="hub-hero__title">
                  All Things AI — built to give people their <span>time back</span>.
                </h1>
                <p className="hub-hero__lead">
                  We report real AI inventions without the hype, conduct independent AI
                  research, operate sweepstakes games at{' '}
                  <a
                    href={SITE_CONFIG.externalLinks.oopsiwon}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#f5cd7c', textDecoration: 'underline' }}
                  >
                    oopsiwon.com
                  </a>
                  , build 24/7 small-business phone bots with <strong>FoneBotz</strong>,
                  and craft enduring family keepsake clones through <strong>Legacy</strong>.
                </p>

                <div className="hub-hero__cta">
                  <a href="#ventures" className="hub-btn hub-btn--primary">
                    Explore Our Ventures
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                  <a href="#fund-research" className="hub-btn hub-btn--ghost">
                    <HeartHandshake size={16} aria-hidden="true" />
                    Donate / Fund Research
                  </a>
                </div>
              </div>

              <div className="hub-hero__media">
                <img
                  src="/images/hub-hero.jpg"
                  alt="AI Service Hub LLC architectural optical prism representing applied AI research"
                  width={1344}
                  height={756}
                  fetchPriority="high"
                  decoding="async"
                />
                <div className="hub-hero__caption">
                  <span>AI SERVICE HUB LLC · 4 ACTIVE DIVISIONS</span>
                  <strong>Inventions · Research · Products</strong>
                </div>
              </div>
            </div>

            {/* 4 Core Pillars Strip */}
            <div className="hub-pillars">
              <a href="#inventions" className="hub-pillar-card">
                <div className="hub-pillar-card__top">
                  <span>01 · Dispatch</span>
                  <Newspaper size={14} aria-hidden="true" />
                </div>
                <h3>AI Inventions Reporting</h3>
                <p>Primary-source coverage of AI breakthroughs that genuinely help everyday life.</p>
              </a>

              <a href={getSiteUrl('fonebotz')} className="hub-pillar-card">
                <div className="hub-pillar-card__top">
                  <span>02 · Subdomain</span>
                  <PhoneCall size={14} aria-hidden="true" />
                </div>
                <h3>FoneBotz (Daniel Collins)</h3>
                <p>24/7 AI phone receptionists answering calls &amp; booking jobs for small businesses.</p>
              </a>

              <a href={getSiteUrl('legacy')} className="hub-pillar-card">
                <div className="hub-pillar-card__top">
                  <span>03 · Subdomain</span>
                  <Heart size={14} aria-hidden="true" />
                </div>
                <h3>Legacy Keepsake Clones</h3>
                <p>Learn your values &amp; deliver yearly Christmas and family videos long after you&apos;re gone.</p>
              </a>

              <a
                href={SITE_CONFIG.externalLinks.oopsiwon}
                target="_blank"
                rel="noopener noreferrer"
                className="hub-pillar-card"
              >
                <div className="hub-pillar-card__top">
                  <span>04 · Live Platform</span>
                  <Gamepad2 size={14} aria-hidden="true" />
                </div>
                <h3>oopsiwon.com</h3>
                <p>Our live interactive sweepstakes gaming experience built on edge infrastructure.</p>
              </a>
            </div>
          </div>
        </section>

        {/* Ventures & Subdomains Showcase */}
        <section id="ventures" className="hub-section hub-section--paper">
          <div className="hub-container">
            <div className="hub-section__head">
              <div>
                <span className="hub-eyebrow hub-eyebrow--ink">
                  Ecosystem &amp; Dedicated Subdomains
                </span>
                <h2 className="hub-section__title">
                  Our Flagship Products, Subdomains &amp; Platforms
                </h2>
                <p className="hub-section__desc">
                  Each AI Service Hub LLC venture solves a concrete human problem — from
                  keeping small-business phones answered to keeping a loved one&apos;s voice
                  present across generations.
                </p>
              </div>
            </div>

            <div className="hub-ventures-grid">
              {/* FoneBotz Subdomain Card */}
              <article className="hub-venture">
                <div>
                  <span className="hub-venture__badge hub-venture__badge--orange">
                    <PhoneCall size={13} aria-hidden="true" />
                    Dedicated Subdomain · Owner: Daniel Collins
                  </span>
                  <h3>FoneBotz — AI Phone Bots for Small Businesses</h3>
                  <p>
                    Owned and led by <strong>Daniel Collins</strong>, FoneBotz answers
                    every incoming customer call 24/7 with natural voice AI — booking
                    appointments, answering FAQs, and texting leads immediately so owners
                    never have to choose between dinner with family and missing a job.
                  </p>
                  <ul className="hub-venture__list">
                    <li>
                      <Check size={16} color="#ea580c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Custom-trained on your services, hours, pricing &amp; booking calendar</span>
                    </li>
                    <li>
                      <Check size={16} color="#ea580c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Built for plumbers, HVAC, clinics, auto shops, law firms &amp; local shops</span>
                    </li>
                    <li>
                      <Check size={16} color="#ea580c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Direct setup &amp; personal support from owner Daniel Collins</span>
                    </li>
                  </ul>
                </div>

                <div className="hub-venture__footer">
                  <span className="hub-venture__url">FoneBotz · Small-Business Voice AI</span>
                  <a href={getSiteUrl('fonebotz')} className="hub-btn hub-btn--dark hub-btn--sm">
                    Open FoneBotz
                    <ArrowRight size={15} aria-hidden="true" />
                  </a>
                </div>
              </article>

              {/* Legacy Subdomain Card */}
              <article className="hub-venture hub-venture--warm">
                <div>
                  <span className="hub-venture__badge hub-venture__badge--gold">
                    <Heart size={13} aria-hidden="true" />
                    Dedicated Subdomain · Enduring Family Keepsakes
                  </span>
                  <h3>Legacy — Your Values &amp; Voice, Long After You&apos;re Gone</h3>
                  <p>
                    Legacy creates a consent-verified personal clone of you, learns your
                    core values, asks what you want your videos to be about, and schedules
                    them to keep arriving — like a yearly Christmas morning video saying you
                    wish you were there and how deeply you love your family.
                  </p>
                  <ul className="hub-venture__list">
                    <li>
                      <Check size={16} color="#e5a93c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Guided values interview &amp; strict ethical boundaries you control</span>
                    </li>
                    <li>
                      <Check size={16} color="#e5a93c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Annual holiday, birthday, wedding &amp; milestone video scheduling</span>
                    </li>
                    <li>
                      <Check size={16} color="#e5a93c" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Living consent only, transparent AI disclosure &amp; family opt-out</span>
                    </li>
                  </ul>
                </div>

                <div className="hub-venture__footer">
                  <span className="hub-venture__url">Legacy · Family Keepsake Platform</span>
                  <a href={getSiteUrl('legacy')} className="hub-btn hub-btn--primary hub-btn--sm">
                    Open Legacy
                    <ArrowRight size={15} aria-hidden="true" />
                  </a>
                </div>
              </article>

              {/* oopsiwon.com Sweepstakes Card */}
              <article className="hub-venture hub-venture--dark">
                <div>
                  <span className="hub-venture__badge hub-venture__badge--purple">
                    <Gamepad2 size={13} aria-hidden="true" />
                    Live Sweepstakes Gaming
                  </span>
                  <h3>oopsiwon.com — Sweepstakes Games</h3>
                  <p>
                    Our live sweepstakes gaming platform featuring cross-platform titles
                    including <em>Pharaoh&apos;s Chakra Dynasty</em>. Engineered for smooth
                    play across web, iOS, Android, and desktop with transparent ledgers and
                    responsible play controls.
                  </p>
                  <ul className="hub-venture__list">
                    <li>
                      <Check size={16} color="#c4b5fd" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Instant web play plus synchronized mobile &amp; desktop builds</span>
                    </li>
                    <li>
                      <Check size={16} color="#c4b5fd" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Edge-backed fair-play architecture &amp; sweepstakes compliance</span>
                    </li>
                  </ul>
                </div>

                <div className="hub-venture__footer">
                  <span className="hub-venture__url">https://oopsiwon.com</span>
                  <a
                    href={SITE_CONFIG.externalLinks.oopsiwon}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hub-btn hub-btn--primary hub-btn--sm"
                  >
                    Play at oopsiwon.com
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                </div>
              </article>

              {/* AI Inventions & Research Studio Card */}
              <article className="hub-venture">
                <div>
                  <span className="hub-venture__badge hub-venture__badge--teal">
                    <Microscope size={13} aria-hidden="true" />
                    Reporting &amp; Independent Lab
                  </span>
                  <h3>AI Inventions Reporting &amp; Research</h3>
                  <p>
                    We track emerging AI inventions, academic breakthroughs, and practical
                    new tools — distilling what actually matters into honest briefings while
                    running hands-on research into human-liberating automation.
                  </p>
                  <ul className="hub-venture__list">
                    <li>
                      <Check size={16} color="#0f766e" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Primary-source AI invention coverage with zero hype or clickbait</span>
                    </li>
                    <li>
                      <Check size={16} color="#0f766e" aria-hidden="true" style={{ flexShrink: 0, marginTop: '3px' }} />
                      <span>Community-supported research grants &amp; open evaluations</span>
                    </li>
                  </ul>
                </div>

                <div className="hub-venture__footer">
                  <span className="hub-venture__url">AI Inventions &amp; Applied Lab</span>
                  <a href="#inventions" className="hub-btn hub-btn--dark hub-btn--sm">
                    Read AI Briefings
                    <ArrowRight size={15} aria-hidden="true" />
                  </a>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* AI Inventions Dispatch */}
        <section id="inventions" className="hub-section">
          <div className="hub-container">
            <div className="hub-section__head">
              <div>
                <span className="hub-eyebrow hub-eyebrow--gold">
                  <Newspaper size={14} aria-hidden="true" />
                  AI Inventions Dispatch
                </span>
                <h2 className="hub-section__title">Reporting Real AI Inventions</h2>
                <p className="hub-section__desc">
                  Primary-source briefings translating real AI papers, voice breakthroughs,
                  and practical inventions into what they mean for your work and family life.
                </p>
              </div>

              <div className="hub-filters" role="group" aria-label="Filter AI briefings by topic">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={activeCategory === cat}
                    className={`hub-chip ${activeCategory === cat ? 'hub-chip--active' : ''}`}
                    onClick={() => setActiveCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="hub-dispatch-grid">
              {visibleDispatches.map((item) => (
                <article key={item.id} className="hub-dispatch-card">
                  <div>
                    <div className="hub-dispatch-card__meta">
                      <span>{item.category}</span>
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', textDecoration: 'underline' }}
                      >
                        {item.sourceLabel}
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.summary}</p>
                  </div>
                  <div className="hub-dispatch-card__impact">
                    <strong>Why it matters: </strong>
                    {item.impact}
                  </div>
                </article>
              ))}
            </div>

            {/* Submit an AI Invention Tip (Persisted in Cloudflare KV) */}
            <div className="hub-tip-box">
              <div>
                <h3
                  id="tip-form-heading"
                  style={{ margin: 0, fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.15rem' }}
                >
                  Spotted a noteworthy AI invention or research paper?
                </h3>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem', color: '#9aa4b8' }}>
                  Send it straight to our editorial inbox and we&apos;ll verify the primary source for coverage.
                </p>
              </div>

              <form
                className="hub-tip-form"
                aria-labelledby="tip-form-heading"
                onSubmit={handleTipSubmit}
              >
                <div className="hp-field" aria-hidden="true">
                  <label htmlFor="tip-website">Leave blank</label>
                  <input
                    id="tip-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={tipWebsite}
                    onChange={(e) => setTipWebsite(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="tip-title" className="visually-hidden">
                    Invention or research paper title
                  </label>
                  <input
                    id="tip-title"
                    name="title"
                    type="text"
                    required
                    minLength={3}
                    maxLength={180}
                    className="hub-input"
                    placeholder="Invention or paper title"
                    value={tipTitle}
                    onChange={(e) => {
                      setTipTitle(e.target.value);
                      setTipResult(null);
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="tip-url" className="visually-hidden">
                    Primary source URL (optional)
                  </label>
                  <input
                    id="tip-url"
                    name="sourceUrl"
                    type="url"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="hub-input"
                    placeholder="https://arxiv.org/... (optional source link)"
                    value={tipUrl}
                    onChange={(e) => setTipUrl(e.target.value)}
                  />
                </div>

                <button type="submit" disabled={tipSubmitting} className="hub-btn hub-btn--primary">
                  {tipSubmitting ? <Loader2 size={15} aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
                  {tipSubmitting ? 'Submitting...' : 'Submit Tip'}
                </button>
              </form>

              {tipResult && (
                <p
                  role="status"
                  aria-live="polite"
                  style={{
                    margin: '0.85rem 0 0',
                    color: tipResult.ok ? '#2dd4bf' : '#fca5a5',
                    fontSize: '0.88rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  {tipResult.ok && <CheckCircle2 size={16} aria-hidden="true" />}
                  <span>{tipResult.message}</span>
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Research Lab */}
        <section id="research" className="hub-section">
          <div className="hub-container">
            <div className="hub-section__head">
              <div>
                <span className="hub-eyebrow">
                  <Microscope size={14} aria-hidden="true" />
                  Applied Research Lab
                </span>
                <h2 className="hub-section__title">Three Active Research Frontiers</h2>
                <p className="hub-section__desc">
                  Our thesis is simple: technology should liberate people, never enslave
                  them. Every research track focuses on returning hours of life to families
                  and independent owners.
                </p>
              </div>
            </div>

            <div className="hub-research-grid">
              <div className="hub-research-card">
                <span className="hub-research-card__num">TRACK 01 · VOICE &amp; TELEPHONY</span>
                <h3>Low-Latency Small-Business Phone Intelligence</h3>
                <p>
                  Benchmarking barge-in handling, noisy job-site audio, and accurate
                  appointment scheduling so local tradespeople and clinics get enterprise
                  responsiveness at small-business prices.
                </p>
              </div>

              <div className="hub-research-card">
                <span className="hub-research-card__num">TRACK 02 · DIGITAL CONTINUITY</span>
                <h3>Value-Aligned, Consent-Verified Personal Clones</h3>
                <p>
                  Designing guardrail architectures for Legacy so personal avatars honor a
                  creator&apos;s real values, clearly disclose AI generation, and give
                  families full agency over scheduled keepsake videos.
                </p>
              </div>

              <div className="hub-research-card">
                <span className="hub-research-card__num">TRACK 03 · OPEN EVALUATION</span>
                <h3>Honest Benchmarks &amp; Plain-English AI Reporting</h3>
                <p>
                  Testing real-world AI tools against everyday tasks — separating genuine
                  inventions from marketing hype and publishing clear takeaways anyone can
                  use.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Donate & Fund Research */}
        <ResearchFundingSection />
      </main>

      <footer className="hub-footer">
        <div className="hub-container">
          <div className="hub-footer__grid">
            <div>
              <div className="hub-logo" style={{ marginBottom: '0.8rem' }}>
                <span className="hub-logo__mark" aria-hidden="true">
                  <Cpu size={16} />
                </span>
                <span>AI Service Hub</span>
                <span className="hub-logo__llc">LLC</span>
              </div>
              <p style={{ margin: 0, maxWidth: '38ch' }}>
                Specializing in all things AI: reporting real AI inventions, applied
                research, sweepstakes gaming (oopsiwon.com), FoneBotz phone bots for small
                businesses, and Legacy family keepsake clones.
              </p>
            </div>

            <div>
              <h4>Network Sites</h4>
              <ul>
                <li>
                  <a href={getSiteUrl('main')}>AI Service Hub LLC (Main)</a>
                </li>
                <li>
                  <a href={getSiteUrl('fonebotz')}>FoneBotz (Owner: Daniel Collins)</a>
                </li>
                <li>
                  <a href={getSiteUrl('legacy')}>Legacy Keepsakes</a>
                </li>
              </ul>
            </div>

            <div>
              <h4>Ventures &amp; Governance</h4>
              <ul>
                <li>
                  <a
                    href={SITE_CONFIG.externalLinks.oopsiwon}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    oopsiwon.com (Sweepstakes) ↗
                  </a>
                </li>
                <li>
                  <a href="#fund-research">Donate &amp; Fund Research</a>
                </li>
                <li>
                  <button
                    type="button"
                    className="footer-legal-btn"
                    onClick={() => setLegalTopic('privacy')}
                  >
                    Privacy Policy
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="footer-legal-btn"
                    onClick={() => setLegalTopic('terms')}
                  >
                    Terms &amp; Funding Disclosures
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="footer-legal-btn"
                    onClick={() => setLegalTopic('ethics')}
                  >
                    AI Ethics Standard
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4>Direct Contact &amp; Social</h4>
              <ul>
                <li>
                  <a
                    href={SITE_CONFIG.externalLinks.instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Instagram ({SITE_CONFIG.externalLinks.instagramHandle}) ↗
                  </a>
                </li>
                <li>
                  <a href={`mailto:${SITE_CONFIG.owner.email}`}>
                    Daniel Collins ({SITE_CONFIG.owner.email})
                  </a>
                </li>
                <li>
                  <a href="#inventions">Submit an AI Invention Tip</a>
                </li>
                <li>
                  <a href={getSiteUrl('fonebotz', '#book-dan')}>Request FoneBotz Setup</a>
                </li>
              </ul>
            </div>
          </div>

          <div className="hub-footer__bottom">
            <span>© {new Date().getFullYear()} AI Service Hub LLC. All rights reserved.</span>
            <span>Technology that liberates people &amp; protects family time.</span>
          </div>
        </div>
      </footer>

      <LegalDialog openTopic={legalTopic} onClose={() => setLegalTopic(null)} />
    </div>
  );
}
