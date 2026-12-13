import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, Scale, FileText, AlertTriangle, CheckCircle, Lock, Coins, Gem, ChevronRight } from 'lucide-react';
import { CASINO_BRAND } from '../config/slotConfig';
import { SWEEPSTAKES_CONFIG } from '../config/sweepstakesConfig';
import { api } from '../services/cashierApi';
import Readable from './Readable';

export default function PrivacyTermsModal({ isOpen, onClose, onAccept, initialSection = 'liquidity' }) {
  const [activeSection, setActiveSection] = useState(initialSection); // 'liquidity' | 'privacy' | 'terms' | 'sweeps'
  const [privacyStatus, setPrivacyStatus] = useState('');
  const [privacyBusy, setPrivacyBusy] = useState(false);

  const handleExportMyData = async () => {
    if (!api.hasSession()) {
      setPrivacyStatus('Please sign in first to download your CCPA/CPRA & Virginia CDPA data export, or email ceo@oopsiwon.com.');
      return;
    }
    setPrivacyBusy(true);
    setPrivacyStatus('');
    try {
      const res = await api.exportPrivacyData();
      const blob = new Blob([JSON.stringify(res.export, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ai-service-hub-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setPrivacyStatus(`Data export downloaded (Request ID: ${res.export?.requestId || 'logged'}).`);
    } catch (e) {
      setPrivacyStatus(e?.message || 'Unable to generate data export right now.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handlePrivacyRequest = async (requestType) => {
    if (!api.hasSession()) {
      setPrivacyStatus('Please sign in first to submit a verifiable privacy request, or email ceo@oopsiwon.com.');
      return;
    }
    setPrivacyBusy(true);
    setPrivacyStatus('');
    try {
      const res = await api.submitPrivacyRequest({
        requestType,
        details: `Player-submitted ${requestType} request via CCPA/CPRA & Virginia CDPA portal`,
      });
      setPrivacyStatus(
        `Verifiable ${requestType.toUpperCase()} request recorded (ID: ${res.request?.id || 'logged'}). Our Compliance Officer responds within statutory CCPA/CPRA & VCDPA timelines.`
      );
    } catch (e) {
      setPrivacyStatus(e?.message || 'Unable to record privacy request.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  useEffect(() => {
    if (isOpen) setActiveSection(initialSection);
  }, [isOpen, initialSection]);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="privacy-terms-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-terms-title"
      >
        {/* Modal Header */}
        <div className="privacy-terms-header">
          <div className="header-left">
            <div className="brand-badge">
              <Scale size={14} className="scale-icon" />
              <span>{CASINO_BRAND?.casinoFullTitle || 'DC ENTERPRISES CASINO'} &bull; OPERATED BY AI SERVICE HUB LLC (MN FILE #1552298200027)</span>
            </div>
            <h2 id="privacy-terms-title" className="modal-title">
              Privacy Policy, Terms of Service &amp; Sweeps Rules
            </h2>
          </div>
          <button
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close legal modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* Section Navigation Tabs */}
        <div className="privacy-terms-nav">
          <button
            type="button"
            className={`nav-tab ${activeSection === 'liquidity' ? 'active' : ''}`}
            onClick={() => setActiveSection('liquidity')}
          >
            <AlertTriangle size={15} />
            <span>Redemption, Billing &amp; Refund Policy</span>
            <span className="tab-pill-highlight">IMPORTANT</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeSection === 'privacy' ? 'active' : ''}`}
            onClick={() => setActiveSection('privacy')}
          >
            <Lock size={15} />
            <span>Privacy Policy</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeSection === 'terms' ? 'active' : ''}`}
            onClick={() => setActiveSection('terms')}
          >
            <FileText size={15} />
            <span>Terms of Service</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeSection === 'sweeps' ? 'active' : ''}`}
            onClick={() => setActiveSection('sweeps')}
          >
            <ShieldCheck size={15} />
            <span>Sweepstakes Rules</span>
          </button>
        </div>

        {/* Modal Body / Scrollable Content */}
        <div className="privacy-terms-body">
          {/* SECTION 1: PRIZE REDEMPTION, BILLING & REFUND POLICY */}
          {activeSection === 'liquidity' && (
            <div className="legal-section-content">
              <div className="compliance-hero-callout">
                <AlertTriangle size={24} className="callout-alert-icon" />
                <div>
                  <h3 className="callout-title">Prize Redemption SLA, Billing Descriptor &amp; Refund Policy</h3>
                  <p className="callout-sub">
                    Clear, transparent terms for Gold Coin virtual purchases, KYC verification, and Sweeps Coin prize redemptions operated by ai service hub LLC.
                  </p>
                </div>
              </div>

              <Readable className="legal-text-block highlight-block">
                <h4>1. Standard Redemption Processing Window (3&ndash;10 Business Days)</h4>
                <p>
                  <strong>ai service hub LLC</strong> (Minnesota LLC, File #1552298200027, DBA &ldquo;DC Enterprises Casino&rdquo; / &ldquo;Pharaoh&rsquo;s Chakra Dynasty&rdquo;, 5011 Lake Ave, Apt 207, Saint Paul, MN 55110-2669) processes approved, KYC-verified promotional Sweeps Coin prize redemptions within a standard window of <strong>3 to 10 business days</strong> following identity, address, and OFAC compliance verification.
                </p>
                <p>
                  Every approved redemption is immutably recorded in our double-entry financial ledger and tracked transparently in your account transaction history.
                </p>
              </Readable>

              <Readable className="legal-text-block">
                <h4>2. Redemption Limits, KYC &amp; Enhanced Compliance Review</h4>
                <ul>
                  <li>
                    <strong>Minimum &amp; Daily Limits:</strong> Minimum prize redemption is <strong>50.00 Redeemable SC ($50.00 USD)</strong>. Maximum single and daily redemption is <strong>2,500.00 SC ($2,500.00 USD)</strong> per UTC day (max 3 requests/day), following a 24-hour minimum account age and 24-hour payout destination cooling period.
                  </li>
                  <li>
                    <strong>Dual-Control &amp; High-Value Review:</strong> Redemptions of <strong>$500.00 USD or more</strong> undergo mandatory dual-officer compliance approval. Cumulative redemptions exceeding $2,500.00 USD may undergo enhanced compliance review and staged payout tranches under the Official Sweepstakes Rules.
                  </li>
                  <li>
                    <strong>Tax Reporting (IRS Form W-9 &amp; 1099-MISC):</strong> IRS Form W-9 must be submitted and verified prior to your first Sweeps Coin prize redemption. IRS Form 1099-MISC is issued for cumulative annual reportable prizes of <strong>$600.00 USD or more</strong>, with backup withholding applied where required and state prize-tax rules reviewed prior to payout.
                  </li>
                </ul>
              </Readable>

              <Readable className="legal-text-block">
                <h4>3. Billing Descriptor, Refund Policy &amp; 1&times; Playthrough</h4>
                <p>
                  Optional Gold Coin purchases appear on card statements as <strong>DC ENTERPRISES OOPS</strong> (https://oopsiwon.com). Because Gold Coins are virtual entertainment goods delivered immediately upon verified settlement, all completed purchases are final. Verified duplicate charges, non-delivery, or confirmed unauthorized billing errors reported to <strong>ceo@oopsiwon.com</strong> are investigated and refunded within <strong>5 business days</strong>.
                </p>
                <p>
                  In accordance with U.S. promotional sweepstakes laws, promotional Sweeps Coins received for free with Gold Coin bundles, via daily login rewards, or through mail-in AMOE requests carry a <strong>1&times; playthrough (rollover) requirement</strong> before becoming eligible for redemption.
                </p>
              </Readable>
            </div>
          )}

          {/* SECTION 2: PRIVACY POLICY */}
          {activeSection === 'privacy' && (
            <div className="legal-section-content">
              <h3>ai service hub LLC &mdash; Player Privacy Policy</h3>
              <p className="legal-text-block" style={{ marginTop: '-6px' }}>Operator: <strong>ai service hub LLC</strong> (MN File #1552298200027 &bull; DBA DC Enterprises Casino &bull; 5011 Lake Ave, Apt 207, Saint Paul, MN 55110-2669)</p>
              <p className="effective-date">Effective Date: December 12, 2026 &bull; CCPA/CPRA &amp; Virginia CDPA Compliant</p>

              <Readable className="legal-text-block">
                <h4>1. Information We Collect</h4>
                <p>
                  We collect only the minimal information necessary to provide a secure social gaming and sweepstakes experience (card payment data is tokenized exclusively by PCI-DSS compliant processors):
                </p>
                <ul>
                  <li><strong>Account &amp; Identity Data:</strong> Legal name, email address, date of birth, residential state, and OAuth profile details.</li>
                  <li><strong>Verification, OFAC &amp; Tax Records:</strong> Government-issued photo identification, proof of address, OFAC sanctions screening results, and IRS Form W-9 (collected and verified before first SC redemption; TIN stored only as masked last-4 digits and salted cryptographic hash).</li>
                  <li><strong>Transaction &amp; Gameplay History:</strong> Spin logs, coin balances, purchases, and redemption records stored in hash-chained, encrypted ledgers.</li>
                  <li><strong>Device &amp; Geolocation Telemetry:</strong> IP address, Cloudflare Edge GeoIP region, device GPS verification coordinates, and session tokens to enforce state exclusions and prevent fraud.</li>
                </ul>
              </Readable>

              <Readable className="legal-text-block">
                <h4>2. How We Use and Protect Your Data</h4>
                <p>
                  Your personal information is protected under TLS encryption in transit, scrypt password hashing, and strict role-based access controls. We never sell, rent, or trade player information to third-party data brokers. Data is shared exclusively with compliance vendors, non-custodial wallet infrastructure (Turnkey), and regulated payment processors solely to execute requested transactions and satisfy legal obligations.
                </p>
              </Readable>

              <Readable className="legal-text-block">
                <h4>3. Your Privacy Rights (CCPA/CPRA &amp; Virginia CDPA) &amp; Record Retention</h4>
                <p>
                  Under the California Consumer Privacy Act / CPRA and the Virginia Consumer Data Protection Act (VCDPA), eligible residents have the right to know/access, export, correct, opt out of targeted sharing, or request deletion of personal data (subject to mandatory 5-year AML, KYC, and IRS tax record retention laws). Use the self-service controls below or email <strong>ceo@oopsiwon.com</strong>:
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                  <button
                    type="button"
                    className="legal-secondary-btn"
                    disabled={privacyBusy}
                    onClick={handleExportMyData}
                  >
                    Download My Data (JSON)
                  </button>
                  <button
                    type="button"
                    className="legal-secondary-btn"
                    disabled={privacyBusy}
                    onClick={() => handlePrivacyRequest('correct')}
                  >
                    Request Data Correction
                  </button>
                  <button
                    type="button"
                    className="legal-secondary-btn"
                    disabled={privacyBusy}
                    onClick={() => handlePrivacyRequest('delete')}
                  >
                    Request Account Deletion
                  </button>
                </div>
                {privacyStatus && (
                  <p style={{ marginTop: '8px', color: '#fde047', fontSize: '0.85rem' }}>{privacyStatus}</p>
                )}
              </Readable>
            </div>
          )}

          {/* SECTION 3: TERMS OF SERVICE */}
          {activeSection === 'terms' && (
            <div className="legal-section-content">
              <h3>Terms of Service &amp; Social Gaming Agreement</h3>
              <p className="effective-date">Effective Date: December 12, 2026</p>

              <Readable className="legal-text-block">
                <h4>1. Eligibility, Age Restriction &amp; 18 Excluded States</h4>
                <p>
                  Pharaoh&rsquo;s Chakra Dynasty is open exclusively to legal U.S. residents of eligible jurisdictions who are at least <strong>18 years of age</strong> (or the age of majority in their jurisdiction of residence, whichever is greater: <strong>19+ in Alabama and Nebraska; 21+ in Mississippi</strong>). Residents of, and individuals physically located within, <strong>California (CA), Connecticut (CT), Delaware (DE), Idaho (ID), Indiana (IN), Louisiana (LA), Maryland (MD), Maine (ME), Michigan (MI), Minnesota (MN), Montana (MT), New Jersey (NJ), Nevada (NV), New York (NY), Oklahoma (OK), Tennessee (TN), Washington (WA), and West Virginia (WV)</strong>, U.S. territories, and locations outside the United States are strictly excluded from promotional Sweeps Coins play and prize redemptions.
                </p>
              </Readable>

              <Readable className="legal-text-block">
                <h4>2. Nature of Social Virtual Currencies</h4>
                <p>
                  <strong>Gold Coins (GC):</strong> Virtual tokens designed exclusively for social, recreational play. Gold Coins carry zero real-world monetary value ($0.00) and cannot be transferred, sold, or redeemed for prizes under any circumstances.
                </p>
                <p>
                  <strong>Sweeps Coins (SC):</strong> Promotional tokens granted free of charge as sweepstakes entries. Sweeps Coins cannot be purchased directly. Eligible, played-through Sweeps Coins may be redeemed for prizes at the rate of 1.00 SC = $1.00 USD, subject to identity verification and the Official Sweepstakes Rules.
                </p>
              </Readable>

              <Readable className="legal-text-block">
                <h4>3. Account Integrity, Anti-Fraud &amp; Governing Law</h4>
                <p>
                  Each individual is permitted strictly one (1) registered account. Any use of VPNs/proxies to bypass geolocation, automated scripts, botting, chargeback abuse, or multi-accounting results in immediate disqualification, account closure, and forfeiture of ineligible balances. Governed by the laws of the State of Minnesota. Official contact: <strong>ceo@oopsiwon.com</strong>.
                </p>
              </Readable>
            </div>
          )}

          {/* SECTION 4: SWEEPSTAKES RULES */}
          {activeSection === 'sweeps' && (
            <div className="legal-section-content">
              <h3>Official Promotional Sweepstakes Rules</h3>
              <p className="effective-date">Document ID: AISH-RULES-2026-02 &bull; Effective Date: December 12, 2026 &bull; No Purchase Necessary to Enter or Win &bull; Void in CA, CT, DE, ID, IN, LA, MD, ME, MI, MN, MT, NJ, NV, NY, OK, TN, WA, WV</p>

              <Readable className="legal-text-block">
                <h4>1. Free Alternative Method of Entry (AMOE)</h4>
                <p>
                  Sponsored by <strong>ai service hub LLC</strong> (5011 Lake Ave, Apt 207, Saint Paul, MN 55110-2669). Eligible participants may obtain free promotional Sweeps Coins without making any purchase through:
                </p>
                <ul>
                  <li><strong>Daily Login Rewards:</strong> Claim 1.00 free promotional SC and 2,000 GC every 24 hours (per UTC day) directly in-game.</li>
                  <li><strong>Promotional Social Giveaways:</strong> No-cost contests on official DC Enterprises channels and email promotions.</li>
                  <li><strong>Standard Mail-In Request (AMOE &mdash; 5.00 Free SC):</strong> Hand-write your full legal name, registered https://oopsiwon.com email, eligible residential address, date of birth, and eligibility request statement on a 3&Prime;&times;5&Prime; or 4&Prime;&times;6&Prime; index card inside a stamped #10 envelope mailed to <strong>ai service hub LLC &mdash; Sweepstakes Department, 5011 Lake Ave, Apt 207, Saint Paul, MN 55110-2669, USA</strong> (1 qualifying envelope per week; credited within 14 business days).</li>
                </ul>
              </Readable>

              <Readable className="legal-text-block">
                <h4>2. Random Number Generator (RNG) Integrity &amp; Equal Odds</h4>
                <p>
                  All spin outcomes are computed exclusively server-side using a cryptographically secure random number generator (CSPRNG) and Provably Fair HMAC-SHA256 seed commitments across five 72-stop physical reel strips. Win odds are strictly identical for free AMOE and bonus entries and are completely independent of player purchase history.
                </p>
              </Readable>
            </div>
          )}
        </div>

        {/* Modal Footer / Acceptance Console */}
        <div className="privacy-terms-footer">
          <div className="footer-compliance-text">
            <CheckCircle size={15} className="check-icon-gold" />
            <span>By accepting, you confirm you have reviewed the Redemption &amp; Refund Policy, Privacy Policy, Terms &amp; Sweepstakes Rules.</span>
          </div>

          <div className="footer-actions">
            <button
              type="button"
              className="legal-secondary-btn"
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              className="legal-accept-btn"
              onClick={() => {
                if (onAccept) onAccept();
                onClose();
              }}
            >
              <span>I Understand &amp; Agree to Terms</span>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
