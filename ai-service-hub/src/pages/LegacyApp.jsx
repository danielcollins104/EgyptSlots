import React, { useState, useEffect } from 'react';
import {
  CalendarHeart,
  CheckCircle2,
  Download,
  Feather,
  Heart,
  HeartHandshake,
  Loader2,
  Lock,
  PlayCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import NetworkBar from '../components/NetworkBar';
import LegalDialog from '../components/LegalDialog';
import { SITE_CONFIG, getSiteUrl } from '../config/siteConfig';

const VALUE_OPTIONS = [
  'Family Above All',
  'Faith & Grace',
  'Forgiveness & Kindness',
  'Warm Humor',
  'Gratitude',
  'Courage in Hard Times',
  'Keep Your Word',
];

const OCCASIONS = [
  {
    id: 'christmas',
    label: 'Christmas Morning ("Wish I Were There")',
    dateLabel: 'Every December 25 · 8:00 AM',
    badge: 'Annual Holiday Keepsake',
  },
  {
    id: 'yearly',
    label: 'Yearly Family Check-In',
    dateLabel: 'Every Year · Family Anniversary',
    badge: 'Annual Reflection',
  },
  {
    id: 'birthday',
    label: 'Birthday Blessing',
    dateLabel: 'Every Birthday Morning',
    badge: 'Birthday Keepsake',
  },
  {
    id: 'wedding',
    label: 'Wedding Day Message',
    dateLabel: 'Unlocked by Family Steward on Wedding Day',
    badge: 'Milestone Keepsake',
  },
  {
    id: 'hard-day',
    label: 'When Life Feels Heavy (Encouragement & Forgiveness)',
    dateLabel: 'On-Demand Whenever Needed',
    badge: 'Comfort Vault',
  },
];

const CADENCES = [
  'Every Year on Christmas Morning (Dec 25)',
  'Every Year for 25 Years',
  'Every Year on Their Birthday',
  'Unlock on a Specific Future Milestone',
];

const VAULT_STORAGE_KEY = 'legacy_keepsake_schedule_v1';

function composeLegacyPreview({ fromName, recipients, occasionId, values, memory, motto }) {
  const speaker = fromName.trim() || 'Dad';
  const audience = recipients.trim() || 'my family';
  const pickedValues = values.length > 0 ? values : ['Family Above All', 'Forgiveness & Kindness'];
  const memoryLine = memory.trim()
    ? `I still smile thinking about ${memory.trim()}. `
    : '';
  const mottoLine = motto.trim()
    ? `Always remember what I used to tell you: "${motto.trim()}." `
    : '';

  if (occasionId === 'christmas') {
    return `Merry Christmas, ${audience}. It's ${speaker}. I know I can't sit beside the tree with you this morning, and I wish more than anything I were there holding a mug of coffee and watching everyone laugh. ${memoryLine}Even though I'm gone, my love for every single one of you hasn't faded one bit. Hold onto ${pickedValues
      .slice(0, 2)
      .join(' and ')
      .toLowerCase()}, forgive quickly, and hug each other tight for me today. ${mottoLine}I love you all — always.`;
  }

  if (occasionId === 'birthday') {
    return `Happy birthday, ${audience}! It's ${speaker} checking in to celebrate another year of your life. I wish I could be there to give you a big hug in person today. ${memoryLine}I am so proud of the person you are becoming. Keep walking in ${pickedValues
      .slice(0, 2)
      .join(' and ')
      .toLowerCase()}, and never doubt how deeply you are loved. ${mottoLine}Have the happiest birthday.`;
  }

  if (occasionId === 'wedding') {
    return `My dearest ${audience}, if you're watching this, today is your wedding day — and I wish I had a front-row seat to see you smiling. ${memoryLine}Build your home on ${pickedValues
      .slice(0, 2)
      .join(' and ')
      .toLowerCase()}. Be quick to listen, quick to forgive, and never let the sun go down on anger. ${mottoLine}You carry my blessing and all my love today and always. — ${speaker}`;
  }

  if (occasionId === 'hard-day') {
    return `Hey ${audience}, it's ${speaker}. If you opened this video, I know today feels heavy. Take a deep breath — you don't have to carry the whole world tonight. ${memoryLine}Remember our anchors: ${pickedValues
      .slice(0, 2)
      .join(' and ')
      .toLowerCase()}. Give yourself grace, let go of old grudges, and know that brighter mornings are ahead. ${mottoLine}I'm still cheering for you.`;
  }

  return `Hey ${audience}, it's ${speaker} stopping by for our yearly check-in. I wish I could be in the room hearing every story from this past year. ${memoryLine}Take a moment tonight to put the phones down, eat together, and remember what matters most: ${pickedValues
    .slice(0, 2)
    .join(' and ')
    .toLowerCase()}. ${mottoLine}I love you all more than words can hold — see you next year.`;
}

export default function LegacyApp() {
  const [selectedValues, setSelectedValues] = useState([
    'Family Above All',
    'Faith & Grace',
    'Forgiveness & Kindness',
  ]);
  const [occasionId, setOccasionId] = useState('christmas');
  const [fromName, setFromName] = useState('Dad');
  const [recipients, setRecipients] = useState('my kids and family');
  const [memory, setMemory] = useState('all of us laughing in the kitchen on Christmas morning');
  const [motto, setMotto] = useState('Love one another, forgive quickly, and never take a single day for granted');
  const [cadence, setCadence] = useState(CADENCES[0]);
  const [vaultQueue, setVaultQueue] = useState([]);

  // Founding vault reservation (persisted to Cloudflare KV)
  const [reserveName, setReserveName] = useState('');
  const [reserveEmail, setReserveEmail] = useState('');
  const [reserveSteward, setReserveSteward] = useState('');
  const [reserveWebsite, setReserveWebsite] = useState('');
  const [reserveSubmitting, setReserveSubmitting] = useState(false);
  const [reserveResult, setReserveResult] = useState(null);
  const [legalTopic, setLegalTopic] = useState(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(VAULT_STORAGE_KEY) || '[]');
      if (Array.isArray(saved)) setVaultQueue(saved);
    } catch {
      // ignore
    }
  }, []);

  const toggleValue = (val) => {
    setSelectedValues((prev) =>
      prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]
    );
  };

  const selectedOccasion = OCCASIONS.find((o) => o.id === occasionId) || OCCASIONS[0];
  const previewScript = composeLegacyPreview({
    fromName,
    recipients,
    occasionId,
    values: selectedValues,
    memory,
    motto,
  });

  const handleSaveToVault = () => {
    const entry = {
      id: `LG-${Date.now().toString(36).toUpperCase()}`,
      occasion: selectedOccasion.label,
      fromName: fromName.trim() || 'You',
      recipients: recipients.trim() || 'Family',
      cadence,
      values: selectedValues,
      script: previewScript,
    };
    const next = [entry, ...vaultQueue].slice(0, 8);
    setVaultQueue(next);
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleDownloadPlan = () => {
    const lines = [
      'LEGACY KEEPSAKE PLAN — AI SERVICE HUB LLC',
      '==========================================',
      `Created: ${new Date().toLocaleDateString('en-US')}`,
      `From: ${fromName.trim() || 'You'}`,
      `For: ${recipients.trim() || 'Family'}`,
      `Anchored Values: ${selectedValues.join(', ')}`,
      '',
      `CURRENT KEEPSAKE: ${selectedOccasion.label}`,
      `Schedule: ${cadence}`,
      '',
      previewScript,
    ];

    if (vaultQueue.length > 0) {
      lines.push('', 'SAVED DELIVERY SCHEDULE:', '------------------------');
      vaultQueue.forEach((item, idx) => {
        lines.push(`${idx + 1}. ${item.occasion} (${item.cadence})`);
        lines.push(`   From ${item.fromName} -> ${item.recipients}`);
        if (item.script) lines.push(`   "${item.script}"`);
      });
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'legacy-keepsake-plan.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRemoveFromVault = (id) => {
    const next = vaultQueue.filter((item) => item.id !== id);
    setVaultQueue(next);
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleReserveSubmit = async (e) => {
    e.preventDefault();
    if (!reserveName.trim() || !reserveEmail.trim()) return;
    setReserveSubmitting(true);
    setReserveResult(null);

    try {
      const res = await fetch('/api/legacy-reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: reserveName.trim(),
          email: reserveEmail.trim(),
          steward: reserveSteward.trim(),
          website: reserveWebsite,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setReserveResult({
          ok: true,
          refId: data.id,
          name: reserveName.trim(),
          email: reserveEmail.trim(),
        });
        setReserveName('');
        setReserveEmail('');
        setReserveSteward('');
      } else {
        setReserveResult({
          ok: false,
          message: data?.message || 'Please enter your name and a valid email address.',
        });
      }
    } catch {
      setReserveResult({
        ok: false,
        message: `Network issue saving your reservation. You can also email us at ${SITE_CONFIG.owner.legacyEmail}.`,
      });
    } finally {
      setReserveSubmitting(false);
    }
  };

  return (
    <div className="lg-app">
      <NetworkBar activeSite="legacy" variant="warm" />

      <header className="lg-header">
        <div className="lg-container lg-header__inner">
          <a href={getSiteUrl('legacy')} className="lg-logo">
            <span className="lg-logo__mark" aria-hidden="true">
              <Feather size={16} />
            </span>
            <span className="lg-logo__word">LEGACY</span>
          </a>

          <nav className="lg-nav" aria-label="Legacy">
            <a href="#how-it-works">How It Works</a>
            <a href="#studio">Keepsake Studio</a>
            <a href="#ethics">Consent &amp; Ethics</a>
            <a href="#reserve">Reserve Vault</a>
          </nav>

          <a href="#studio" className="lg-btn lg-btn--hearth lg-btn--sm">
            Draft Your Message
          </a>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {/* Hero */}
        <section className="lg-hero">
          <div className="lg-container">
            <div className="lg-hero__grid">
              <div>
                <span className="lg-eyebrow">
                  <Sparkles size={13} aria-hidden="true" />
                  LEGACY · AI SERVICE HUB LLC · ENDURING FAMILY KEEPSAKES
                </span>
                <h1 className="lg-hero__title">
                  Long after you&apos;re gone, they&apos;ll still hear you say{' '}
                  <em>&ldquo;I love you.&rdquo;</em>
                </h1>
                <p className="lg-hero__lead">
                  Legacy creates a private, consent-verified AI clone of your voice and
                  likeness, learns your deepest values, asks what you want your videos to be
                  about, and schedules them to arrive for your family year after year — like
                  a heartfelt Christmas morning video saying you wish you were there and how
                  much you love them.
                </p>

                <div className="lg-hero__actions">
                  <a href="#studio" className="lg-btn lg-btn--gold">
                    <Video size={16} aria-hidden="true" />
                    Open Legacy Keepsake Studio
                  </a>
                  <a href="#how-it-works" className="lg-btn lg-btn--outline">
                    How Legacy Works
                  </a>
                </div>

                <div className="lg-trust-note">
                  <span>
                    <ShieldCheck size={15} color="#4d6254" aria-hidden="true" />
                    Verified living consent only
                  </span>
                  <span>
                    <Lock size={15} color="#4d6254" aria-hidden="true" />
                    Encrypted family vault
                  </span>
                  <span>
                    <Heart size={15} color="#b8863b" aria-hidden="true" />
                    Clear AI keepsake disclosure
                  </span>
                </div>
              </div>

              {/* Keepsake Video Frame Preview */}
              <div className="lg-keepsake-card">
                <div className="lg-keepsake-media">
                  <img
                    src="/images/legacy-christmas.jpg"
                    alt="Warm Christmas morning living room table with handwritten letter and fireplace glow"
                    width={1344}
                    height={756}
                    fetchPriority="high"
                    decoding="async"
                  />
                  <div className="lg-keepsake-overlay">
                    <div className="lg-keepsake-top">
                      <span className="lg-keepsake-pill">SCHEDULED · DEC 25 · YEARLY</span>
                      <span className="lg-keepsake-pill">VERIFIED LIVING CONSENT</span>
                    </div>

                    <div>
                      <div className="lg-keepsake-caption">
                        &ldquo;Merry Christmas, everyone. I wish more than anything I were
                        there by the tree with you this morning — I love this family more
                        than words can say.&rdquo;
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg-keepsake-meta">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <PlayCircle size={18} color="#e2bd78" aria-hidden="true" />
                    <span>
                      <strong style={{ color: '#fffaf0' }}>Christmas Morning Keepsake</strong> ·
                      Auto-delivered every Dec 25
                    </span>
                  </div>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.72rem' }}>
                    AI KEEPSAKE · FAMILY OPT-IN
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How Legacy Works */}
        <section id="how-it-works" className="lg-section lg-section--cream-2">
          <div className="lg-container">
            <span className="lg-eyebrow">Four Thoughtful Steps</span>
            <h2 className="lg-h2">Your Voice. Your Values. On Your Schedule.</h2>
            <p className="lg-lead">
              You set everything up while you are here — in your own words, on your own
              terms — so your clone reflects who you truly are and never strays from what
              you believe.
            </p>

            <div className="lg-steps-grid">
              <article className="lg-step-card">
                <span className="lg-step-num">STEP 01 · YOUR CLONE</span>
                <h3>Capture Your Voice &amp; Likeness</h3>
                <p>
                  Record a short, guided voice and video session with cryptographic living
                  consent. Only you can authorize your Legacy clone.
                </p>
              </article>

              <article className="lg-step-card">
                <span className="lg-step-num">STEP 02 · YOUR VALUES</span>
                <h3>Teach It What You Stand For</h3>
                <p>
                  Complete our personal values interview — your faith, life lessons, humor,
                  and strict boundaries on what your clone should never say or invent.
                </p>
              </article>

              <article className="lg-step-card">
                <span className="lg-step-num">STEP 03 · YOUR TOPICS</span>
                <h3>Decide What Your Videos Are About</h3>
                <p>
                  Tell Legacy what matters: Christmas mornings, birthdays, graduations,
                  weddings, forgiveness, marriage wisdom, or a simple yearly &ldquo;I love
                  you.&rdquo;
                </p>
              </article>

              <article className="lg-step-card">
                <span className="lg-step-num">STEP 04 · FOREVER SCHEDULE</span>
                <h3>Set Your Yearly &amp; Holiday Delivery</h3>
                <p>
                  Schedule recurring annual videos or future milestones and appoint trusted
                  family stewards so every message arrives gently, right on time.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Interactive Legacy Keepsake Studio */}
        <section id="studio" className="lg-section">
          <div className="lg-container">
            <span className="lg-eyebrow">
              <CalendarHeart size={13} aria-hidden="true" />
              Legacy Keepsake Studio
            </span>
            <h2 className="lg-h2">Draft Your Scheduled Legacy Videos</h2>
            <p className="lg-lead">
              Select your core values, tell Legacy what each video should be about, build
              your family delivery schedule, and export your personal keepsake plan.
            </p>

            <div className="lg-studio-grid">
              {/* Builder Controls */}
              <div className="lg-panel">
                <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="lg-label" style={{ marginTop: 0 }}>
                    1. Teach Legacy your core values (select all that fit)
                  </legend>
                  <div className="lg-values-wrap">
                    {VALUE_OPTIONS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={selectedValues.includes(val)}
                        className={`lg-value-chip ${
                          selectedValues.includes(val) ? 'is-active' : ''
                        }`}
                        onClick={() => toggleValue(val)}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <label className="lg-label" htmlFor="lg-occasion">
                  2. What should this video be about?
                </label>
                <select
                  id="lg-occasion"
                  name="occasion"
                  className="lg-input"
                  value={occasionId}
                  onChange={(e) => setOccasionId(e.target.value)}
                >
                  {OCCASIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: '0.75rem',
                  }}
                >
                  <div>
                    <label className="lg-label" htmlFor="lg-from">
                      How your family calls you
                    </label>
                    <input
                      id="lg-from"
                      name="from_name"
                      type="text"
                      className="lg-input"
                      value={fromName}
                      onChange={(e) => setFromName(e.target.value)}
                      placeholder="Dad, Mom, Grandpa, etc."
                    />
                  </div>
                  <div>
                    <label className="lg-label" htmlFor="lg-to">
                      Who is this video for?
                    </label>
                    <input
                      id="lg-to"
                      name="recipients"
                      type="text"
                      className="lg-input"
                      value={recipients}
                      onChange={(e) => setRecipients(e.target.value)}
                      placeholder="My kids and grandkids"
                    />
                  </div>
                </div>

                <label className="lg-label" htmlFor="lg-memory">
                  3. A real memory or detail you want woven in
                </label>
                <input
                  id="lg-memory"
                  name="memory"
                  type="text"
                  className="lg-input"
                  value={memory}
                  onChange={(e) => setMemory(e.target.value)}
                  placeholder="Share a favorite family memory"
                />

                <label className="lg-label" htmlFor="lg-motto">
                  Personal blessing or life motto
                </label>
                <input
                  id="lg-motto"
                  name="motto"
                  type="text"
                  className="lg-input"
                  value={motto}
                  onChange={(e) => setMotto(e.target.value)}
                  placeholder="Words of wisdom you want remembered"
                />

                <label className="lg-label" htmlFor="lg-cadence">
                  4. Forever delivery schedule
                </label>
                <select
                  id="lg-cadence"
                  name="cadence"
                  className="lg-input"
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value)}
                >
                  {CADENCES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <div style={{ display: 'grid', gap: '0.65rem', marginTop: '1.25rem' }}>
                  <button
                    type="button"
                    className="lg-btn lg-btn--gold"
                    style={{ width: '100%' }}
                    onClick={handleSaveToVault}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add to My Legacy Delivery Schedule
                  </button>

                  <button
                    type="button"
                    className="lg-btn lg-btn--outline"
                    style={{ width: '100%' }}
                    onClick={handleDownloadPlan}
                  >
                    <Download size={16} aria-hidden="true" />
                    Download Keepsake Plan (.txt)
                  </button>
                </div>
              </div>

              {/* Live Keepsake Output + Schedule Vault */}
              <div className="lg-preview-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}
                >
                  <span
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '0.72rem',
                      color: '#e2bd78',
                      textTransform: 'uppercase',
                    }}
                  >
                    ● KEEPSAKE SCRIPT COMPOSER
                  </span>
                  <span
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '0.72rem',
                      color: '#cbbda6',
                    }}
                  >
                    {selectedOccasion.badge}
                  </span>
                </div>

                <h3
                  className="lg-serif"
                  style={{ fontSize: '1.75rem', margin: '0.55rem 0 0', color: '#fffaf0' }}
                >
                  {selectedOccasion.label}
                </h3>
                <div style={{ fontSize: '0.84rem', color: '#cbbda6' }}>
                  From <strong>{fromName || 'You'}</strong> to{' '}
                  <strong>{recipients || 'Family'}</strong> · {cadence}
                </div>

                <div className="lg-script-box">&ldquo;{previewScript}&rdquo;</div>

                <div
                  style={{
                    fontSize: '0.8rem',
                    color: '#cbbda6',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}
                >
                  <span>Anchored Values:</span>
                  {selectedValues.map((v) => (
                    <span
                      key={v}
                      style={{
                        padding: '0.15rem 0.55rem',
                        borderRadius: '999px',
                        background: 'rgba(226, 189, 120, 0.14)',
                        color: '#f3d79e',
                      }}
                    >
                      {v}
                    </span>
                  ))}
                </div>

                <div className="lg-timeline">
                  <div className="lg-timeline-item">
                    <strong>YEAR 1</strong>
                    First scheduled keepsake arrives with gentle notice
                  </div>
                  <div className="lg-timeline-item">
                    <strong>YEAR 5</strong>
                    Fresh annual video faithful to your values &amp; tone
                  </div>
                  <div className="lg-timeline-item">
                    <strong>YEAR 10+</strong>
                    Preserved for children &amp; grandchildren
                  </div>
                </div>

                <div className="lg-vault-list">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '0.85rem',
                    }}
                  >
                    <strong style={{ color: '#fffaf0' }}>
                      Your Scheduled Legacy Vault ({vaultQueue.length})
                    </strong>
                    <span style={{ fontSize: '0.76rem', color: '#cbbda6' }}>
                      Saved locally on this device
                    </span>
                  </div>

                  {vaultQueue.length === 0 ? (
                    <p style={{ margin: '0.6rem 0 0', fontSize: '0.84rem', color: '#cbbda6' }}>
                      Click &ldquo;Add to My Legacy Delivery Schedule&rdquo; to queue your
                      Christmas, birthday, or yearly keepsake messages.
                    </p>
                  ) : (
                    vaultQueue.map((item) => (
                      <div key={item.id} className="lg-vault-item">
                        <div>
                          <strong style={{ color: '#fffaf0', display: 'block' }}>
                            {item.occasion}
                          </strong>
                          <span style={{ color: '#cbbda6', fontSize: '0.78rem' }}>
                            From {item.fromName} → {item.recipients} · {item.cadence}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFromVault(item.id)}
                          aria-label={`Remove ${item.occasion} from schedule`}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#cbbda6',
                            cursor: 'pointer',
                            padding: '0.45rem',
                          }}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Sacred Trust & Ethics */}
        <section id="ethics" className="lg-section lg-section--hearth">
          <div className="lg-container">
            <span className="lg-eyebrow">Consent, Honesty &amp; Dignity</span>
            <h2 className="lg-h2" style={{ color: '#fffaf0' }}>
              Our Sacred Trust Covenant
            </h2>
            <p className="lg-lead">
              A platform this personal demands the highest ethical standards. Legacy is
              built to comfort and bless families — never to deceive or exploit grief.
            </p>

            <div className="lg-ethics-grid">
              <div className="lg-ethics-card">
                <ShieldCheck size={20} color="#e2bd78" aria-hidden="true" />
                <h3>Verified Living Consent Only</h3>
                <p>
                  Legacy clones can only be created by the living person themselves with
                  recorded consent. We never clone anyone without explicit authorization.
                </p>
              </div>

              <div className="lg-ethics-card">
                <Heart size={20} color="#e2bd78" aria-hidden="true" />
                <h3>Transparent Keepsake Disclosure</h3>
                <p>
                  Every video clearly notes that it is a pre-authorized Legacy keepsake
                  generated in accordance with your recorded values — honest, warm, and
                  grounded in reality.
                </p>
              </div>

              <div className="lg-ethics-card">
                <Lock size={20} color="#e2bd78" aria-hidden="true" />
                <h3>Family Agency &amp; Pause Controls</h3>
                <p>
                  Grief moves at its own pace. Designated family stewards and recipients can
                  pause, delay, archive, or opt out of scheduled deliveries at any time with
                  a single click.
                </p>
              </div>

              <div className="lg-ethics-card">
                <Feather size={20} color="#e2bd78" aria-hidden="true" />
                <h3>Strict Guardrails — Zero Fabricated Memories</h3>
                <p>
                  Your clone is anchored strictly to the real memories, scriptures, values,
                  and blessings you approve — it never invents fake stories or contradicts
                  your convictions.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Reserve Founding Vault (Persisted to Cloudflare KV) */}
        <section id="reserve" className="lg-section lg-section--cream-2">
          <div className="lg-container">
            <div className="lg-studio-grid" style={{ marginTop: 0, alignItems: 'center' }}>
              <div>
                <span className="lg-eyebrow">Founding Families Access</span>
                <h2 id="legacy-reserve-heading" className="lg-h2">
                  Reserve Your Personal Legacy Vault
                </h2>
                <p className="lg-lead">
                  Join our founding cohort to record your voice &amp; likeness, complete
                  your guided values interview, and set up your family&apos;s annual
                  Christmas and milestone video schedule.
                </p>

                <div
                  style={{
                    marginTop: '1.5rem',
                    padding: '1.15rem 1.25rem',
                    borderRadius: '14px',
                    background: '#ffffff',
                    border: '1px solid rgba(38, 33, 29, 0.12)',
                  }}
                >
                  <strong style={{ display: 'block', marginBottom: '0.3rem' }}>
                    Want to help sponsor Legacy vaults for families facing terminal illness?
                  </strong>
                  <p style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', color: '#5c534a' }}>
                    Support our Legacy Ethics &amp; Family Preservation Research Fund at AI
                    Service Hub LLC.
                  </p>
                  <a
                    href={getSiteUrl('main', '#fund-research')}
                    className="lg-btn lg-btn--outline lg-btn--sm"
                  >
                    <HeartHandshake size={15} aria-hidden="true" />
                    Fund Legacy Research &amp; Family Grants
                  </a>
                </div>
              </div>

              <div className="lg-panel">
                <form aria-labelledby="legacy-reserve-heading" onSubmit={handleReserveSubmit}>
                  <div className="hp-field" aria-hidden="true">
                    <label htmlFor="res-website">Leave blank</label>
                    <input
                      id="res-website"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={reserveWebsite}
                      onChange={(e) => setReserveWebsite(e.target.value)}
                    />
                  </div>

                  <label className="lg-label" htmlFor="res-name" style={{ marginTop: 0 }}>
                    Your Full Name *
                  </label>
                  <input
                    id="res-name"
                    name="name"
                    type="text"
                    required
                    autoComplete="name"
                    className="lg-input"
                    placeholder="Your full name"
                    value={reserveName}
                    onChange={(e) => {
                      setReserveName(e.target.value);
                      setReserveResult(null);
                    }}
                  />
                  <div className="field-error">Please enter your full name.</div>

                  <label className="lg-label" htmlFor="res-email">
                    Email Address *
                  </label>
                  <input
                    id="res-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="lg-input"
                    placeholder="name@domain.com"
                    value={reserveEmail}
                    onChange={(e) => setReserveEmail(e.target.value)}
                  />
                  <div className="field-error">Please enter a valid email address.</div>

                  <label className="lg-label" htmlFor="res-steward">
                    Trusted Family Steward / Executor (optional)
                  </label>
                  <input
                    id="res-steward"
                    name="steward"
                    type="text"
                    className="lg-input"
                    placeholder="Spouse, adult child, or trusted friend"
                    value={reserveSteward}
                    onChange={(e) => setReserveSteward(e.target.value)}
                  />

                  <button
                    type="submit"
                    disabled={reserveSubmitting}
                    className="lg-btn lg-btn--hearth"
                    style={{ width: '100%', marginTop: '1.25rem' }}
                  >
                    {reserveSubmitting && <Loader2 size={16} aria-hidden="true" />}
                    {reserveSubmitting ? 'Reserving Vault...' : 'Reserve My Legacy Vault Spot'}
                  </button>
                </form>

                {reserveResult && (
                  <div
                    role="status"
                    aria-live="polite"
                    style={{
                      marginTop: '1rem',
                      padding: '1rem',
                      borderRadius: '12px',
                      background: reserveResult.ok ? '#f2f7f4' : '#fef2f2',
                      border: `1px solid ${reserveResult.ok ? '#9ab7a4' : '#fecaca'}`,
                      color: reserveResult.ok ? '#253b2d' : '#991b1b',
                      fontSize: '0.9rem',
                    }}
                  >
                    {reserveResult.ok ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}>
                          <CheckCircle2 size={17} aria-hidden="true" />
                          <span>Founding Vault Spot Reserved · Ref #{reserveResult.refId}</span>
                        </div>
                        <p style={{ margin: '0.35rem 0 0' }}>
                          Thank you, {reserveResult.name}. Your reservation for{' '}
                          <strong>{reserveResult.email}</strong> has been saved. You&apos;ll
                          receive your private Legacy values-interview guide directly from
                          AI Service Hub LLC.
                        </p>
                      </>
                    ) : (
                      <p style={{ margin: 0 }}>{reserveResult.message}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lg-footer">
        <div className="lg-container lg-footer__inner">
          <div>
            <strong className="lg-serif" style={{ fontSize: '1.35rem', color: '#fffaf0' }}>
              LEGACY · AI Service Hub LLC
            </strong>
            <div style={{ marginTop: '0.2rem' }}>
              Consent-First Family Keepsake Platform ·{' '}
              <a href={`mailto:${SITE_CONFIG.owner.legacyEmail}`} style={{ textDecoration: 'underline' }}>
                {SITE_CONFIG.owner.legacyEmail}
              </a>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.15rem', alignItems: 'center' }}>
            <a href={getSiteUrl('main')}>AI Service Hub LLC</a>
            <a href={getSiteUrl('fonebotz')}>FoneBotz (Daniel Collins)</a>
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
            <button type="button" className="footer-legal-btn" onClick={() => setLegalTopic('ethics')}>
              Consent Standard
            </button>
            <a
              href={getSiteUrl('main', '#fund-research')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#e2bd78' }}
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
