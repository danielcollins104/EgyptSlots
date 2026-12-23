import React, { useEffect, useId, useRef } from 'react';
import { SITE_CONFIG } from '../config/siteConfig';

/**
 * Native <dialog closedby="any"> modal with mandatory light-dismiss fallback
 * for browsers that do not yet implement closedBy (e.g. Safari).
 */
export default function LegalDialog({ openTopic, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (openTopic) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [openTopic]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss for browsers without closedBy support
    const handleBackdropClick = (event) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [onClose]);

  const title =
    openTopic === 'privacy'
      ? 'Privacy Policy — AI Service Hub LLC'
      : openTopic === 'terms'
      ? 'Terms of Use & Research Funding Disclosures'
      : 'AI Transparency & Ethical Consent Standard';

  return (
    <dialog
      ref={dialogRef}
      className="site-dialog"
      closedby="any"
      aria-labelledby={titleId}
    >
      <div className="site-dialog__header">
        <h2 id={titleId}>{title}</h2>
        <form method="dialog">
          <button type="submit" className="site-dialog__close">
            Close
          </button>
        </form>
      </div>

      <div className="site-dialog__body">
        {openTopic === 'privacy' && (
          <>
            <p>
              <strong>AI Service Hub LLC</strong> collects only the information you
              voluntarily submit through our forms (AI invention tips, FoneBotz setup
              inquiries, and Legacy vault reservations). We do not sell personal data to
              third-party brokers.
            </p>
            <h3>Payment Processing</h3>
            <p>
              Research support payments and subscriptions are processed directly by
              Stripe. AI Service Hub LLC never sees or stores your full payment card
              number.
            </p>
            <h3>Data Requests &amp; Deletion</h3>
            <p>
              To request export or deletion of any inquiry or Legacy reservation submitted
              through this site, email{' '}
              <a
                href={`mailto:${SITE_CONFIG.owner.email}`}
                style={{ color: '#f8d483', textDecoration: 'underline' }}
              >
                {SITE_CONFIG.owner.email}
              </a>
              .
            </p>
          </>
        )}

        {openTopic === 'terms' && (
          <>
            <p>
              AI Service Hub LLC operates this web network covering AI inventions
              reporting, applied research, FoneBotz small-business voice automation,
              Legacy family keepsakes, and sweepstakes gaming via{' '}
              <a
                href={SITE_CONFIG.externalLinks.oopsiwon}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#f8d483', textDecoration: 'underline' }}
              >
                oopsiwon.com
              </a>
              .
            </p>
            <h3>Research Funding &amp; Contributions</h3>
            <p>
              AI Service Hub LLC is a private LLC rather than a 501(c)(3) charity;
              contributions are research sponsorships and community access grants and are
              not tax-deductible charitable donations. Monthly patronage can be canceled
              at any time via your Stripe receipt link.
            </p>
            <h3>Sweepstakes Eligibility</h3>
            <p>
              Participation in sweepstakes games on oopsiwon.com is governed by the
              official rules, age requirements, and state eligibility disclosures hosted
              on oopsiwon.com.
            </p>
          </>
        )}

        {openTopic === 'ethics' && (
          <>
            <p>
              Every AI product built by AI Service Hub LLC adheres to three non-negotiable
              commitments:
            </p>
            <h3>1. Verified Living Consent (Legacy)</h3>
            <p>
              Personal voice and video clones on Legacy are created exclusively with
              explicit, verified consent from the living individual — never posthumously
              without authorization.
            </p>
            <h3>2. Clear AI Disclosure</h3>
            <p>
              AI-generated likenesses, phone assistants, and keepsake videos are clearly
              disclosed so callers and family members always know when AI is involved.
            </p>
            <h3>3. Source-Grounded AI Reporting</h3>
            <p>
              Our AI Inventions Dispatch links directly to primary papers, benchmarks, and
              verifiable releases without fabricated claims or hype.
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}
