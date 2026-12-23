import React, { useState } from 'react';
import {
  X,
  ArrowRight,
  ArrowLeft,
  Coins,
  CreditCard,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';

const GUIDE_CSS = `
.cbg-backdrop{position:fixed;inset:0;z-index:100200;background:rgba(4,2,12,.88);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:max(14px,env(safe-area-inset-top)) 14px max(14px,env(safe-area-inset-bottom))}
.cbg-modal{width:100%;max-width:560px;max-height:calc(100dvh - 28px);display:flex;flex-direction:column;background:linear-gradient(180deg,#1c1136,#0c071a);border:1.5px solid rgba(255,217,120,.82);border-radius:20px;box-shadow:0 0 60px rgba(212,169,74,.28);color:#f4ead2;font-family:system-ui,-apple-system,Segoe UI,sans-serif;overflow:hidden}
.cbg-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border-bottom:1px solid rgba(212,169,74,.32);background:rgba(0,0,0,.35)}
.cbg-title{margin:0;font-family:'Cinzel',serif;font-size:1.05rem;font-weight:800;letter-spacing:.06em;color:#ffd978;display:flex;align-items:center;gap:8px}
.cbg-close{min-width:44px;min-height:44px;border-radius:10px;border:1px solid rgba(212,169,74,.4);background:rgba(12,7,24,.7);color:#f4ead2;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.cbg-close:hover{border-color:#ffd978;color:#ffd978}
.cbg-progress{display:flex;gap:6px;padding:12px 18px 0}
.cbg-seg{flex:1;height:6px;border-radius:999px;background:rgba(255,255,255,.12);transition:background .2s ease}
.cbg-seg.done{background:#10b981}
.cbg-seg.active{background:linear-gradient(90deg,#ffd978,#f59e0b);box-shadow:0 0 10px rgba(255,217,120,.5)}
.cbg-body{padding:18px;overflow-y:auto;flex:1}
.cbg-step-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:rgba(255,217,120,.16);border:1px solid rgba(255,217,120,.55);color:#ffd978;font-size:.74rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px}
.cbg-step-heading{margin:0 0 10px;font-size:1.25rem;font-weight:800;color:#fff6dc;line-height:1.25}
.cbg-highlight-box{padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(255,217,120,.14),rgba(16,185,129,.1));border:1.5px solid rgba(255,217,120,.65);margin:12px 0;box-shadow:0 0 24px rgba(255,217,120,.12)}
.cbg-highlight-box p{margin:0;font-size:.94rem;line-height:1.6;color:#fff6dc}
.cbg-list{margin:12px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.cbg-list li{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(212,169,74,.24);font-size:.88rem;line-height:1.45;color:#e7ddc1}
.cbg-list li strong{color:#ffd978}
.cbg-foot{padding:14px 18px;border-top:1px solid rgba(212,169,74,.28);background:rgba(0,0,0,.35);display:flex;flex-direction:column;gap:8px}
.cbg-primary-btn{width:100%;min-height:54px;border-radius:14px;border:0;cursor:pointer;font-weight:800;font-size:.98rem;letter-spacing:.03em;background:linear-gradient(180deg,#ffe08a,#d4982a);color:#170d2c;display:inline-flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 6px 24px rgba(255,217,120,.32)}
.cbg-primary-btn:hover{filter:brightness(1.06)}
.cbg-back-link{align-self:center;background:transparent;border:0;color:#c9be9e;font-size:.84rem;font-weight:600;cursor:pointer;padding:6px 10px;display:inline-flex;align-items:center;gap:5px}
.cbg-back-link:hover{color:#ffd978}
`;

const GUIDE_PAGES = [
  {
    badge: 'STEP 1 OF 3 · PICK A COIN PACK',
    title: 'Choose How Many Coins You Want',
    icon: Coins,
    highlight:
      'Tap "GET COINS" at the top of the screen to browse Gold Coin packs starting at $4.99 — no sign-in required just to browse.',
    bullets: [
      {
        label: 'Gold Coins (GC)',
        text: 'Used for social slot play, climbing the Solar Cup, unlocking relics, and triggering all 8 bonus games.',
      },
      {
        label: 'Free Bonus Sweeps Coins (SC)',
        text: 'Included FREE with Gold Coin packages where eligible (1 SC = $1.00 promotional value after 1× play-through).',
      },
      {
        label: '1-Tap Selection',
        text: 'Tap any pack card to jump straight to checkout (or create your free account in seconds if you are new).',
      },
    ],
    nextLabel: 'Next: Express Checkout',
  },
  {
    badge: 'STEP 2 OF 3 · EXPRESS CHECKOUT',
    title: 'Pick Your Favorite Way to Pay',
    icon: CreditCard,
    highlight:
      'All payment options live on one screen with your selected pack pinned at the top and zero extra confirmation pages.',
    bullets: [
      {
        label: 'Apple Pay, Google Pay & Card',
        text: 'Pay directly with Visa, Mastercard, Apple Pay, Google Pay, or Bank Transfer. With direct card checkout enabled, you pay the exact pack price with no minimum.',
      },
      {
        label: 'Fast Crypto (USDC Base / Solana)',
        text: 'Pay the exact pack price (even $4.99) in ~1 minute. On mobile, tap "Open in Wallet App" or copy the exact amount and address.',
      },
      {
        label: 'Bitcoin & Cash App BTC',
        text: 'Best for $19.99+ packs due to Bitcoin network minimums. Send the exact amount shown (include network fees separately).',
      },
    ],
    nextLabel: 'Next: Instant Coin Delivery',
  },
  {
    badge: 'STEP 3 OF 3 · INSTANT DELIVERY',
    title: 'Coins Credit Automatically & Spin!',
    icon: CheckCircle2,
    highlight:
      'As soon as your payment confirms, your Gold Coins (and eligible free bonus SC) are added automatically — no extra claim step.',
    bullets: [
      {
        label: 'Automatic Delivery',
        text: 'Card and mobile wallet purchases deliver immediately; on-ramp wallet top-ups automatically finish buying your selected pack once settled.',
      },
      {
        label: 'Live Status Refresh',
        text: 'Tap "Check Payment Status" anytime for an instant live refresh, or check GET COINS → History for receipts.',
      },
      {
        label: 'Ready to Spin?',
        text: 'Tap the gold button below to open the Coin Store right now!',
      },
    ],
    nextLabel: 'Start Buying Coins Now',
  },
];

/**
 * Interactive 1-Step-Per-Page Coin Buying Guide Modal.
 * Teaches players clearly how to buy Gold Coin packages step by step,
 * with exactly one logical next action on every page.
 */
export default function CoinBuyingGuideModal({
  isOpen,
  onClose,
  onStartBuying,
}) {
  const [page, setPage] = useState(0);

  if (!isOpen) return null;

  const current = GUIDE_PAGES[page] || GUIDE_PAGES[0];
  const Icon = current.icon;
  const isLast = page === GUIDE_PAGES.length - 1;

  const handleNext = () => {
    if (isLast) {
      setPage(0);
      onClose?.();
      onStartBuying?.();
    } else {
      setPage((p) => Math.min(GUIDE_PAGES.length - 1, p + 1));
    }
  };

  return (
    <div
      className="cbg-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="How to Buy Coins Guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <style>{GUIDE_CSS}</style>
      <div className="cbg-modal">
        <div className="cbg-head">
          <h2 className="cbg-title">
            <BookOpen size={19} aria-hidden="true" />
            HOW TO BUY COINS
          </h2>
          <button
            type="button"
            className="cbg-close"
            onClick={onClose}
            aria-label="Close coin buying guide"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="cbg-progress" aria-label={`Guide step ${page + 1} of ${GUIDE_PAGES.length}`}>
          {GUIDE_PAGES.map((_, idx) => (
            <div
              key={idx}
              className={`cbg-seg ${idx < page ? 'done' : idx === page ? 'active' : ''}`}
            />
          ))}
        </div>

        <div className="cbg-body">
          <div className="cbg-step-pill">
            <Icon size={14} aria-hidden="true" />
            <span>{current.badge}</span>
          </div>
          <h3 className="cbg-step-heading">{current.title}</h3>

          <div className="cbg-highlight-box">
            <p>{current.highlight}</p>
          </div>

          <ul className="cbg-list">
            {current.bullets.map((b) => (
              <li key={b.label}>
                <Sparkles size={16} color="#ffd978" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <span>
                  <strong>{b.label}:</strong> {b.text}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="cbg-foot">
          <button type="button" className="cbg-primary-btn" onClick={handleNext}>
            <span>{current.nextLabel}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          {page > 0 && (
            <button
              type="button"
              className="cbg-back-link"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Previous step
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
