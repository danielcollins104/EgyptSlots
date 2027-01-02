import React, { useEffect, useId } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  DollarSign,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

const MODAL_CSS = `
.co-elig-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(6,3,16,.84);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;animation:coFadeIn .18s ease}
@keyframes coFadeIn{from{opacity:0}to{opacity:1}}
.co-elig-card{width:100%;max-width:440px;border-radius:20px;background:radial-gradient(120% 75% at 50% 0%,rgba(16,185,129,.2) 0%,rgba(28,16,54,.97) 48%,rgba(12,7,24,.99) 100%);border:1.5px solid rgba(110,231,183,.62);box-shadow:0 22px 54px rgba(0,0,0,.78),0 0 34px rgba(16,185,129,.16);color:#f7f1e3;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);overflow:hidden;position:relative;animation:coPopIn .2s cubic-bezier(.2,.9,.3,1)}
@keyframes coPopIn{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
.co-elig-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px 10px;border-bottom:1px solid rgba(255,255,255,.08)}
.co-elig-eyebrow{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(16,185,129,.16);border:1px solid rgba(110,231,183,.45);color:#86efac;font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.co-elig-close{width:38px;height:38px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#e2d9c8;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}
.co-elig-close:hover{background:rgba(255,255,255,.14);color:#fff}
.co-elig-body{padding:18px 18px 20px;display:flex;flex-direction:column;gap:14px}
.co-elig-hero{display:flex;align-items:flex-start;gap:12px}
.co-elig-medallion{width:46px;height:46px;border-radius:14px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#6ee7b7,#059669);color:#042f2e;box-shadow:0 6px 18px rgba(16,185,129,.38)}
.co-elig-medallion.gold{background:linear-gradient(145deg,#fde68a,#d97706);color:#1a0e05;box-shadow:0 6px 18px rgba(245,158,11,.36)}
.co-elig-title{margin:0;font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:1.12rem;font-weight:800;line-height:1.25;color:#ffe69b}
.co-elig-sub{margin:6px 0 0;font-size:.9rem;line-height:1.55;color:#efe6d2}
.co-elig-sub b{color:#86efac}
.co-elig-sub .gold-num{color:#fde68a;font-weight:800}

.co-elig-meter-box{padding:13px 14px;border-radius:14px;background:rgba(8,5,20,.72);border:1px solid rgba(245,200,91,.3);display:flex;flex-direction:column;gap:8px}
.co-elig-meter-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:.82rem}
.co-elig-meter-label{color:#d5c9b0;font-weight:700;min-width:0}
.co-elig-meter-val{font-weight:900;color:#6ee7b7;font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0}
.co-elig-track{width:100%;height:12px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;border:1px solid rgba(255,255,255,.08)}
.co-elig-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#f59e0b 0%,#fde047 45%,#34d399 100%);transition:width .4s cubic-bezier(.2,.9,.3,1);box-shadow:0 0 12px rgba(52,211,153,.55)}
.co-elig-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:2px}
.co-elig-stat{padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;gap:2px}
.co-elig-stat span{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:#bfb298;font-weight:700}
.co-elig-stat strong{font-size:.94rem;color:#fff6dc;font-variant-numeric:tabular-nums}
.co-elig-stat strong.emerald{color:#6ee7b7}

.co-elig-tip{padding:10px 12px;border-radius:11px;background:rgba(245,200,91,.11);border:1px solid rgba(245,200,91,.36);color:#fde68a;font-size:.8rem;line-height:1.45;display:flex;align-items:flex-start;gap:8px}
.co-elig-tip svg{flex-shrink:0;margin-top:2px}

.co-elig-actions{display:flex;flex-direction:column;gap:9px;margin-top:2px}
.co-elig-primary{min-height:48px;padding:10px 16px;border-radius:13px;border:1.5px solid #fef08a;background:linear-gradient(180deg,#fde68a 0%,#f59e0b 60%,#d97706 100%);color:#1a0e05;font-weight:900;font-size:.94rem;letter-spacing:.03em;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 6px 20px rgba(245,158,11,.36)}
.co-elig-primary:hover{filter:brightness(1.06)}
.co-elig-primary.emerald{border-color:#a7f3d0;background:linear-gradient(180deg,#6ee7b7 0%,#10b981 60%,#059669 100%);color:#042f2e;box-shadow:0 6px 20px rgba(16,185,129,.38)}
.co-elig-secondary{min-height:46px;padding:10px 14px;border-radius:12px;border:1px solid rgba(110,231,183,.5);background:rgba(16,185,129,.14);color:#ecfdf5;font-weight:800;font-size:.86rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.co-elig-secondary:hover{background:rgba(16,185,129,.24)}
.co-elig-link{background:none;border:none;color:#d6c9ae;font-size:.8rem;font-weight:700;cursor:pointer;padding:6px 4px;display:inline-flex;align-items:center;justify-content:center;gap:5px;text-decoration:underline;text-underline-offset:3px}
.co-elig-link:hover{color:#ffe69b}
.co-elig-trust{display:flex;align-items:center;justify-content:center;gap:6px;font-size:.73rem;color:#b8ab92;text-align:center}
`;

export default function CashOutEligibilityModal({
  isOpen,
  isSignedIn,
  totalSc = 0,
  redeemableSc = 0,
  minSc = 50,
  currencyMode = 'GC',
  onClose,
  onPlayNow,
  onGetCoins,
  onSignIn,
  onOpenRedeemDetails,
}) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const goal = Math.max(1, Number(minSc || 50));
  const total = Math.max(0, Number(totalSc || 0));
  const redeemable = Math.max(0, Number(redeemableSc || 0));
  const unplayed = Math.max(0, Number((total - redeemable).toFixed(2)));
  const needsPlaythroughOnly = isSignedIn && total >= goal && redeemable < goal;
  const playMoreForUnlock = Math.max(0.01, Number((goal - redeemable).toFixed(2)));
  const shortfallBalance = Math.max(0.01, Number((goal - total).toFixed(2)));

  const progressCurrent = needsPlaythroughOnly ? redeemable : total;
  const progressPct = Math.max(0, Math.min(99, Math.round((progressCurrent / goal) * 100)));

  return (
    <div
      className="co-elig-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <style>{MODAL_CSS}</style>
      <div className="co-elig-card">
        <div className="co-elig-head">
          <span className="co-elig-eyebrow">
            <Sparkles size={12} aria-hidden="true" />
            {!isSignedIn
              ? 'Cash Out · 1 SC = $1.00 USD'
              : needsPlaythroughOnly
              ? `Almost There · ${progressPct}% Ready`
              : `Cash Out Progress · ${progressPct}%`}
          </span>
          <button
            type="button"
            className="co-elig-close"
            onClick={() => onClose?.()}
            aria-label="Close Cash Out progress"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="co-elig-body">
          {!isSignedIn ? (
            <>
              <div className="co-elig-hero">
                <div className="co-elig-medallion gold" aria-hidden="true">
                  <Lock size={22} />
                </div>
                <div>
                  <h2 id={titleId} className="co-elig-title">
                    Sign In to Unlock Cash Outs
                  </h2>
                  <p className="co-elig-sub">
                    Players need a free verified account and at least{' '}
                    <span className="gold-num">${goal.toFixed(2)} SC</span> in played-through Sweeps
                    Coins to cash out (<b>1 SC = $1.00 USD</b>). Sign in now so every Sweeps Coin
                    spin counts toward your cashout!
                  </p>
                </div>
              </div>

              <div className="co-elig-actions">
                <button
                  type="button"
                  className="co-elig-primary"
                  onClick={() => onSignIn?.()}
                >
                  <DollarSign size={17} aria-hidden="true" />
                  <span>Sign In / Create Free Account</span>
                </button>
                <button
                  type="button"
                  className="co-elig-secondary"
                  onClick={() => onClose?.()}
                >
                  <Play size={16} aria-hidden="true" />
                  <span>Keep Spinning</span>
                </button>
              </div>
            </>
          ) : needsPlaythroughOnly ? (
            <>
              <div className="co-elig-hero">
                <div className="co-elig-medallion" aria-hidden="true">
                  <CheckCircle2 size={24} />
                </div>
                <div>
                  <h2 id={titleId} className="co-elig-title">
                    Almost There! Play ${playMoreForUnlock.toFixed(2)} SC More to Cash Out
                  </h2>
                  <p className="co-elig-sub">
                    You already have <span className="gold-num">${total.toFixed(2)} SC</span> in
                    your wallet, and <b>${redeemable.toFixed(2)} SC</b> is ready to redeem. Sweeps
                    Coins need a quick <b>1× playthrough</b> before cashing out — just play{' '}
                    <b>${playMoreForUnlock.toFixed(2)} SC</b> more on the reels and you&apos;ll be
                    able to cash out no problem!
                  </p>
                </div>
              </div>

              <div className="co-elig-meter-box">
                <div className="co-elig-meter-row">
                  <span className="co-elig-meter-label">1× Playthrough Progress</span>
                  <span className="co-elig-meter-val">
                    ${redeemable.toFixed(2)} / ${goal.toFixed(2)} SC
                  </span>
                </div>
                <div className="co-elig-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="co-elig-fill" style={{ width: `${Math.max(6, progressPct)}%` }} />
                </div>
                <div className="co-elig-stats">
                  <div className="co-elig-stat">
                    <span>Ready to Cash Out</span>
                    <strong className="emerald">${redeemable.toFixed(2)} SC</strong>
                  </div>
                  <div className="co-elig-stat">
                    <span>Play Remaining</span>
                    <strong>${playMoreForUnlock.toFixed(2)} SC</strong>
                  </div>
                </div>
              </div>

              <div className="co-elig-actions">
                <button
                  type="button"
                  className="co-elig-primary emerald"
                  onClick={() => onPlayNow?.(true)}
                >
                  <Play size={17} aria-hidden="true" />
                  <span>{currencyMode === 'SC' ? 'Keep Spinning SC Reels' : 'Switch to SC & Play Now'}</span>
                </button>
                <button
                  type="button"
                  className="co-elig-link"
                  onClick={() => onOpenRedeemDetails?.()}
                >
                  <span>View Cashout Info &amp; Save Mailing Address</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="co-elig-hero">
                <div className="co-elig-medallion gold" aria-hidden="true">
                  <DollarSign size={24} />
                </div>
                <div>
                  <h2 id={titleId} className="co-elig-title">
                    {total > 0
                      ? `Almost There! $${shortfallBalance.toFixed(2)} SC Away from Cash Out`
                      : `Reach $${goal.toFixed(2)} SC to Cash Out`}
                  </h2>
                  <p className="co-elig-sub">
                    Players need at least <span className="gold-num">${goal.toFixed(2)} SC</span>{' '}
                    in played-through Sweeps Coins to cash out (<b>1 SC = $1.00 USD</b>). You
                    currently have <b>${total.toFixed(2)} SC</b> — build{' '}
                    <span className="gold-num">${shortfallBalance.toFixed(2)} SC</span> more and
                    finish your 1× playthrough, and you can cash out no problem!
                  </p>
                </div>
              </div>

              <div className="co-elig-meter-box">
                <div className="co-elig-meter-row">
                  <span className="co-elig-meter-label">Progress to ${goal.toFixed(2)} SC Minimum</span>
                  <span className="co-elig-meter-val">
                    ${total.toFixed(2)} / ${goal.toFixed(2)} SC
                  </span>
                </div>
                <div className="co-elig-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="co-elig-fill" style={{ width: `${total > 0 ? Math.max(6, progressPct) : 0}%` }} />
                </div>
                <div className="co-elig-stats">
                  <div className="co-elig-stat">
                    <span>Your SC Balance</span>
                    <strong>${total.toFixed(2)} SC</strong>
                  </div>
                  <div className="co-elig-stat">
                    <span>Played-Through SC</span>
                    <strong className="emerald">${redeemable.toFixed(2)} SC</strong>
                  </div>
                </div>
              </div>

              {unplayed > 0 && (
                <div className="co-elig-tip">
                  <Sparkles size={15} aria-hidden="true" />
                  <span>
                    Tip: You have <b>${unplayed.toFixed(2)} SC</b> ready to spin so it counts
                    toward your 1× playthrough!
                  </span>
                </div>
              )}

              <div className="co-elig-actions">
                <button
                  type="button"
                  className="co-elig-primary"
                  onClick={() => onPlayNow?.(total >= 0.15)}
                >
                  <Play size={17} aria-hidden="true" />
                  <span>
                    {total >= 0.15 && currencyMode !== 'SC' ? 'Play SC Reels Now' : 'Keep Spinning'}
                  </span>
                </button>
                <button
                  type="button"
                  className="co-elig-secondary"
                  onClick={() => onGetCoins?.()}
                >
                  <Coins size={16} aria-hidden="true" />
                  <span>Get Gold Coins (+Free Bonus SC)</span>
                </button>
                <button
                  type="button"
                  className="co-elig-link"
                  onClick={() => onOpenRedeemDetails?.()}
                >
                  <span>View Cashout Info &amp; Save Mailing Address</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </>
          )}

          <div className="co-elig-trust">
            <ShieldCheck size={14} color="#6ee7b7" aria-hidden="true" />
            <span>1 SC = $1.00 USD · Minimum ${goal.toFixed(2)} SC after 1× playthrough</span>
          </div>
        </div>
      </div>
    </div>
  );
}
