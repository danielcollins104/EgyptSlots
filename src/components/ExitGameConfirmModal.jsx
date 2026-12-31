import React, { useEffect, useId } from 'react';
import { Crown, LogOut, Play, X } from 'lucide-react';

const EXIT_CSS = `
.exit-confirm-backdrop{position:fixed;inset:0;z-index:10100;background:rgba(5,2,14,.86);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;animation:exitFade .16s ease}
@keyframes exitFade{from{opacity:0}to{opacity:1}}
.exit-confirm-card{width:100%;max-width:380px;border-radius:20px;background:radial-gradient(110% 75% at 50% 0%,rgba(245,200,91,.18) 0%,rgba(26,15,50,.98) 48%,rgba(11,6,22,.99) 100%);border:1.5px solid rgba(245,200,91,.62);box-shadow:0 22px 54px rgba(0,0,0,.82),0 0 28px rgba(245,200,91,.16);color:#f7f1e3;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);padding:20px 20px 18px;text-align:center;position:relative;animation:exitPop .18s cubic-bezier(.2,.9,.3,1)}
@keyframes exitPop{from{opacity:0;transform:scale(.96) translateY(8px)}to{opacity:1;transform:scale(1) translateY(0)}}
.exit-confirm-close{position:absolute;top:12px;right:12px;width:36px;height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#dcd2be;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.exit-confirm-close:hover{background:rgba(255,255,255,.14);color:#fff}
.exit-confirm-crest{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:radial-gradient(circle at 35% 30%,#fff0b8,#e5b53b 56%,#8f5b10 100%);color:#1a0f2e;box-shadow:0 0 24px rgba(245,200,91,.4)}
.exit-confirm-title{margin:0 0 6px;font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:1.18rem;font-weight:800;color:#ffe69b}
.exit-confirm-desc{margin:0 0 18px;font-size:.88rem;line-height:1.5;color:#dfd4be}
.exit-confirm-actions{display:flex;flex-direction:column;gap:10px}
.exit-stay-btn{min-height:48px;padding:10px 16px;border-radius:13px;border:1.5px solid #fef08a;background:linear-gradient(180deg,#fde68a 0%,#f59e0b 60%,#d97706 100%);color:#1a0e05;font-weight:900;font-size:.94rem;letter-spacing:.03em;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 6px 20px rgba(245,158,11,.36)}
.exit-stay-btn:hover{filter:brightness(1.06)}
.exit-leave-btn{min-height:44px;padding:9px 14px;border-radius:12px;border:1px solid rgba(248,113,113,.38);background:rgba(239,68,68,.12);color:#fca5a5;font-weight:800;font-size:.84rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px}
.exit-leave-btn:hover{background:rgba(239,68,68,.22);color:#fecaca}
`;

export default function ExitGameConfirmModal({ isOpen, onStay, onConfirmExit }) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onStay?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onStay]);

  if (!isOpen) return null;

  return (
    <div
      className="exit-confirm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onStay?.();
      }}
    >
      <style>{EXIT_CSS}</style>
      <div className="exit-confirm-card">
        <button
          type="button"
          className="exit-confirm-close"
          onClick={() => onStay?.()}
          aria-label="Stay in game"
        >
          <X size={18} aria-hidden="true" />
        </button>

        <div className="exit-confirm-crest" aria-hidden="true">
          <Crown size={26} />
        </div>

        <h2 id={titleId} className="exit-confirm-title">
          Leave Egypt Slots?
        </h2>
        <p className="exit-confirm-desc">
          Your balances, streak progress, and rewards are safely saved to your wallet. Are you sure
          you want to exit the game?
        </p>

        <div className="exit-confirm-actions">
          <button type="button" className="exit-stay-btn" onClick={() => onStay?.()} autoFocus>
            <Play size={17} aria-hidden="true" />
            <span>Stay &amp; Keep Playing</span>
          </button>
          <button type="button" className="exit-leave-btn" onClick={() => onConfirmExit?.()}>
            <LogOut size={16} aria-hidden="true" />
            <span>Yes, Exit Game</span>
          </button>
        </div>
      </div>
    </div>
  );
}
