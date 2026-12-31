import React, { useState } from 'react';
import { X, ChevronRight, ChevronLeft, ShieldCheck, Sparkles, CheckCircle2 } from 'lucide-react';
import { ONBOARDING_MODULES } from '../config/retentionEcosystemConfig';
import { api } from '../services/cashierApi';
import { audioManager } from '../audio/AudioManager';

const CSS = `
.ob-overlay{position:fixed;inset:0;z-index:9300;background:rgba(4,2,14,.9);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom))}
.ob-card{width:min(560px,100%);background:linear-gradient(165deg,#170f2e,#0b071a);color:#f4f0e6;border:1px solid rgba(255,210,74,.45);border-radius:20px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.78);font-family:system-ui,-apple-system,sans-serif}
.ob-head{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid rgba(255,210,74,.18)}
.ob-dots{display:flex;gap:6px;align-items:center}
.ob-dot{width:10px;height:10px;border-radius:999px;background:rgba(255,255,255,.2)}
.ob-dot.on{width:26px;background:#ffd24a}
.ob-body{padding:20px 18px;display:flex;flex-direction:column;gap:12px;text-align:center;align-items:center}
.ob-icon{font-size:2.4rem;line-height:1}
.ob-title{margin:0;font-size:1.22rem;color:#ffd24a}
.ob-sub{font-size:.82rem;color:#93c5fd;font-weight:700}
.ob-copy{margin:0;font-size:.9rem;line-height:1.52;color:#ded7ec}
.ob-foot{display:flex;justify-content:space-between;gap:8px;padding:14px 16px;border-top:1px solid rgba(255,255,255,.1);flex-wrap:wrap}
.ob-btn{min-height:48px;padding:0 16px;border-radius:12px;border:none;background:linear-gradient(180deg,#ffe08a,#d4a017);color:#1d1202;font-weight:800;font-size:.88rem;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.ob-btn.sec{background:rgba(255,255,255,.08);color:#f3efe6;border:1px solid rgba(255,255,255,.18)}
`;

/**
 * Mobile-First Interactive Onboarding Experience (`OnboardingHubModal`).
 * Always optional, skippable, and re-accessible anytime from the menu/hub.
 * Awards non-wagering completion bonus (+500 GC + 100 XP + 25 Shards) for signed-in accounts.
 */
export default function OnboardingHubModal({
  isOpen,
  onClose,
  onBalanceSync,
  onOpenResponsibleGaming,
  onOpenExperienceSettings,
  onOpenDestinationHub,
}) {
  const [idx, setIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  if (!isOpen) return null;
  const mod = ONBOARDING_MODULES[idx] || ONBOARDING_MODULES[0];
  const isLast = idx === ONBOARDING_MODULES.length - 1;

  const handleNext = async () => {
    audioManager.sfx?.play?.('uiClick');
    if (api.hasSession()) {
      api.completeOnboarding({ stepId: mod.id, completed: isLast }).then((res) => {
        if (res?.balance && onBalanceSync) onBalanceSync(res.balance);
      }).catch(() => {});
    }
    if (!isLast) {
      setIdx(idx + 1);
      return;
    }
    setSaving(true);
    try {
      if (api.hasSession()) {
        const res = await api.completeOnboarding({ stepId: mod.id, completed: true });
        if (res?.balance && onBalanceSync) onBalanceSync(res.balance);
      }
      setStatus('Tour complete! You can revisit this guide anytime from the Menu or Player Hub.');
      setTimeout(() => {
        setSaving(false);
        setStatus('');
        setIdx(0);
        onClose();
      }, 650);
    } catch {
      setSaving(false);
      onClose();
    }
  };

  return (
    <div className="ob-overlay" role="dialog" aria-modal="true" aria-label="Interactive Player Guide" onClick={onClose}>
      <style>{CSS}</style>
      <div className="ob-card" onClick={(e) => e.stopPropagation()}>
        <div className="ob-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '.78rem', color: '#c9bfd9', fontWeight: 700 }}>
            <Sparkles size={14} color="#ffd24a" />
            STEP {mod.step} OF {ONBOARDING_MODULES.length}
          </div>
          <div className="ob-dots" aria-hidden="true">
            {ONBOARDING_MODULES.map((m, i) => (
              <span key={m.id} className={`ob-dot ${i === idx ? 'on' : ''}`} />
            ))}
          </div>
          <button type="button" className="ob-btn sec" style={{ minWidth: 44, padding: '0 10px' }} aria-label="Skip tour" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="ob-body">
          <div className="ob-icon" aria-hidden="true">{mod.icon}</div>
          <h2 className="ob-title">{mod.title}</h2>
          <div className="ob-sub">{mod.subtitle}</div>
          <p className="ob-copy">{mod.body}</p>

          {mod.id === 'controls_rg' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
              {onOpenResponsibleGaming && (
                <button type="button" className="ob-btn sec" onClick={() => { onClose(); onOpenResponsibleGaming(); }}>
                  <ShieldCheck size={15} /> Play Limits
                </button>
              )}
              {onOpenExperienceSettings && (
                <button type="button" className="ob-btn sec" onClick={() => { onClose(); onOpenExperienceSettings(); }}>
                  🎛️ Audio &amp; Motion
                </button>
              )}
              {onOpenDestinationHub && (
                <button type="button" className="ob-btn sec" onClick={() => { onClose(); onOpenDestinationHub('profile'); }}>
                  🎨 Profile &amp; Privacy
                </button>
              )}
            </div>
          )}

          {status && (
            <div style={{ color: '#6ee7b7', fontSize: '.84rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> {status}
            </div>
          )}
        </div>

        <div className="ob-foot">
          <button
            type="button"
            className="ob-btn sec"
            onClick={() => (idx > 0 ? setIdx(idx - 1) : onClose())}
          >
            {idx > 0 ? <><ChevronLeft size={16} /> Back</> : 'Skip for Now'}
          </button>
          <button type="button" className="ob-btn" disabled={saving} onClick={handleNext}>
            <span>{mod.actionLabel}</span>
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
