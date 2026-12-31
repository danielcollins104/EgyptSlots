import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crown,
  HeartHandshake,
  Mail,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import Readable from './Readable';
import { registerBackHandler } from '../utils/backNavigationManager';

const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const DEFAULT_BLOCKED_STATES = ['CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV'];

const fmtSc = (n) => Number(n || 0).toFixed(2);
const errText = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const STATUS_META = {
  pending_review: { label: 'Preparing · In Review', tone: 'pending' },
  approved: { label: 'Approved · Preparing Mail', tone: 'approved' },
  mailed: { label: 'Dispatched by Mail', tone: 'mailed' },
  completed: { label: 'Completed', tone: 'completed' },
  rejected: { label: 'Declined · SC Returned', tone: 'rejected' },
  cancelled: { label: 'Cancelled · SC Returned', tone: 'cancelled' },
};

const LUXURY_CSS = `
.vip-mail-wrap{display:flex;flex-direction:column;gap:14px}
.vip-stepper{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:2px}
.vip-step{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:6px 10px;border-radius:999px;border:1px solid rgba(229,181,59,.24);background:rgba(13,8,28,.65);color:#b7abc8;font-size:.76rem;font-weight:700;letter-spacing:.03em;cursor:pointer;transition:all .16s ease}
.vip-step:disabled{opacity:.5;cursor:default}
.vip-step.active{border-color:#f5c85b;background:linear-gradient(135deg,rgba(245,200,91,.22),rgba(180,122,24,.14));color:#ffe9a8;box-shadow:0 0 18px rgba(245,200,91,.18)}
.vip-step.done{border-color:rgba(110,231,183,.55);background:rgba(16,185,129,.12);color:#86efac}
.vip-step-num{width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:.7rem;font-weight:900;background:rgba(255,255,255,.1);flex-shrink:0}
.vip-step.active .vip-step-num{background:#f5c85b;color:#160c29}
.vip-step.done .vip-step-num{background:#10b981;color:#052e1e}

.vip-letter-card{position:relative;padding:26px 26px 24px;border-radius:20px;background:radial-gradient(110% 70% at 50% 0%,rgba(245,200,91,.17) 0%,rgba(36,20,68,.94) 44%,rgba(14,8,28,.98) 100%);border:1.5px solid rgba(245,200,91,.72);box-shadow:0 18px 46px rgba(4,2,12,.72),0 0 34px rgba(229,181,59,.14),inset 0 0 0 1px rgba(255,235,168,.18);overflow:hidden}
.vip-letter-card::before{content:'';position:absolute;inset:8px;border-radius:14px;border:1px solid rgba(245,200,91,.22);pointer-events:none}
.vip-crest-wrap{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;position:relative;z-index:1}
.vip-crest-medallion{width:58px;height:58px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:radial-gradient(circle at 35% 30%,#fff0b8,#e5b53b 52%,#8f5b10 100%);color:#1a0f2e;box-shadow:0 0 28px rgba(245,200,91,.45),0 6px 18px rgba(0,0,0,.55);border:2px solid rgba(255,246,214,.85)}
.vip-eyebrow{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;background:rgba(245,200,91,.14);border:1px solid rgba(245,200,91,.46);color:#fde68a;font-size:.7rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.vip-letter-subject{margin:2px 0 0;font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:1.3rem;font-weight:800;line-height:1.3;letter-spacing:.03em;color:#ffe69b;text-shadow:0 2px 14px rgba(0,0,0,.65);text-wrap:balance}
.vip-letter-subline{margin:0;font-size:.86rem;color:#d9ccb1;letter-spacing:.02em}
.vip-ornament{display:flex;align-items:center;justify-content:center;gap:12px;margin:16px 0 18px;color:#f5c85b}
.vip-ornament::before,.vip-ornament::after{content:'';height:1px;flex:1;max-width:140px;background:linear-gradient(90deg,transparent,rgba(245,200,91,.65),transparent)}

.vip-letter-body{position:relative;z-index:1;display:flex;flex-direction:column;gap:13px;color:#f6efe0;font-size:.94rem;line-height:1.72}
.vip-letter-body p{margin:0}
.vip-salutation{font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:1.06rem;font-weight:700;color:#ffe8a3;letter-spacing:.02em}
.vip-letter-body strong{color:#ffe69b}

.vip-promise-ribbon{margin:6px 0;padding:15px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(245,200,91,.18),rgba(16,185,129,.12) 65%,rgba(245,200,91,.1));border:1.5px solid rgba(245,200,91,.62);box-shadow:0 6px 24px rgba(0,0,0,.32),inset 0 0 24px rgba(245,200,91,.06);display:flex;gap:12px;align-items:flex-start}
.vip-promise-icon{width:38px;height:38px;border-radius:11px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#ffe494,#c98d24);color:#170d2c;box-shadow:0 4px 12px rgba(245,200,91,.35)}
.vip-promise-title{font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:.86rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#ffe69b;margin-bottom:4px}
.vip-promise-text{font-size:.88rem;line-height:1.58;color:#f7f1e3}

.vip-signature{margin-top:6px;padding-top:14px;border-top:1px solid rgba(245,200,91,.24);display:flex;flex-direction:column;gap:3px}
.vip-sig-closing{font-style:italic;color:#dfd2b5;font-size:.9rem}
.vip-sig-team{font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:.98rem;font-weight:800;color:#ffe69b;letter-spacing:.04em;margin-top:4px}
.vip-sig-brand{font-size:.84rem;font-weight:700;color:#6ee7b7;letter-spacing:.03em}
.vip-sig-note{font-size:.82rem;color:#d3c6aa;margin-top:2px}

.vip-cta-area{position:relative;z-index:1;margin-top:20px;display:flex;flex-direction:column;align-items:stretch;gap:10px}
.vip-gold-btn{min-height:54px;padding:12px 22px;border-radius:14px;border:1px solid rgba(255,245,205,.7);background:linear-gradient(180deg,#ffea9f 0%,#e5b23a 55%,#bf851b 100%);color:#170c2c;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);font-size:.98rem;font-weight:900;letter-spacing:.04em;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:9px;box-shadow:0 8px 28px rgba(229,181,59,.35),inset 0 1px 0 rgba(255,255,255,.55);transition:transform .14s ease,filter .14s ease,box-shadow .14s ease}
.vip-gold-btn:hover:not(:disabled){filter:brightness(1.06);transform:translateY(-1px);box-shadow:0 12px 32px rgba(229,181,59,.45)}
.vip-gold-btn:disabled{opacity:.52;cursor:not-allowed;transform:none}
.vip-trust-caption{display:flex;align-items:center;justify-content:center;gap:6px;text-align:center;font-size:.76rem;color:#cbbda0}

.vip-form-card{padding:20px 20px 22px;border-radius:18px;background:linear-gradient(180deg,rgba(28,17,52,.94),rgba(13,8,26,.98));border:1.5px solid rgba(245,200,91,.58);box-shadow:0 14px 36px rgba(4,2,12,.62)}
.vip-form-topbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.vip-pill-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;background:rgba(245,200,91,.13);border:1px solid rgba(245,200,91,.38);color:#fde68a;font-size:.74rem;font-weight:700}
.vip-balance-banner{padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(16,185,129,.14),rgba(18,12,38,.9));border:1px solid rgba(110,231,183,.42);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
.vip-balance-num{font-size:1.45rem;font-weight:900;color:#6ee7b7;line-height:1.1;font-variant-numeric:tabular-nums}
.vip-form-heading{margin:0 0 4px;font-family:var(--font-royal,'Cinzel',Georgia,serif);font-size:1.08rem;font-weight:800;color:#ffe69b;letter-spacing:.03em;display:flex;align-items:center;gap:8px}
.vip-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}
.vip-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.vip-field.full{grid-column:1 / -1}
.vip-label{font-size:.78rem;font-weight:700;color:#e9dec4;letter-spacing:.02em}
.vip-label span{color:#f5c85b}
.vip-input,.vip-select,.vip-textarea{min-height:52px;padding:0 14px;border-radius:11px;border:1px solid rgba(212,169,74,.45);background:#100820;color:#faf4e6;font-family:inherit;font-size:16px;box-sizing:border-box;width:100%;transition:border-color .14s ease,box-shadow .14s ease}
.vip-textarea{min-height:80px;padding:12px 14px;resize:vertical;line-height:1.45}
.vip-input:focus,.vip-select:focus,.vip-textarea:focus{outline:none;border-color:#ffd978;box-shadow:0 0 0 3px rgba(245,200,91,.18)}
.vip-presets{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.vip-preset-btn{min-height:44px;padding:0 14px;border-radius:10px;border:1px solid rgba(245,200,91,.45);background:rgba(245,200,91,.1);color:#ffe69b;font-weight:800;font-size:.84rem;cursor:pointer}
.vip-preset-btn:hover,.vip-preset-btn.on{background:#f5c85b;color:#170c2c;border-color:#ffe69b}
.vip-check-row{display:flex;align-items:flex-start;gap:10px;margin-top:14px;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(245,200,91,.28);font-size:.84rem;line-height:1.5;color:#efe5cc;cursor:pointer}
.vip-check-row input{width:20px;height:20px;margin-top:2px;accent-color:#f5c85b;flex-shrink:0}
.vip-soft-notice{padding:12px 14px;border-radius:12px;background:rgba(245,200,91,.11);border:1px solid rgba(245,200,91,.42);color:#f7e9c4;font-size:.84rem;line-height:1.55;margin-bottom:12px}

.vip-confirm-card{padding:24px 22px;border-radius:20px;background:radial-gradient(100% 70% at 50% 0%,rgba(16,185,129,.22),rgba(19,12,38,.96) 55%,rgba(12,7,24,.99) 100%);border:1.5px solid rgba(110,231,183,.72);box-shadow:0 16px 40px rgba(4,2,12,.68),0 0 28px rgba(16,185,129,.16);text-align:center}
.vip-confirm-summary{margin:16px auto 0;text-align:left;max-width:520px;padding:14px 16px;border-radius:14px;background:rgba(8,5,18,.72);border:1px solid rgba(245,200,91,.35);display:flex;flex-direction:column;gap:8px;font-size:.88rem}
.vip-confirm-row{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid rgba(255,255,255,.07);padding-bottom:7px}
.vip-confirm-row:last-child{border-bottom:0;padding-bottom:0}

.vip-history-list{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.vip-history-item{padding:13px 14px;border-radius:14px;background:rgba(12,7,24,.78);border:1px solid rgba(212,169,74,.32);display:flex;flex-direction:column;gap:6px}
.vip-history-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.vip-status-pill{padding:3px 10px;border-radius:999px;font-size:.7rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase}
.vip-status-pill.pending,.vip-status-pill.approved{background:rgba(245,200,91,.2);color:#ffe28f;border:1px solid rgba(245,200,91,.45)}
.vip-status-pill.mailed,.vip-status-pill.completed{background:rgba(16,185,129,.22);color:#86efac;border:1px solid rgba(110,231,183,.5)}
.vip-status-pill.rejected,.vip-status-pill.cancelled{background:rgba(248,113,113,.18);color:#fca5a5;border:1px solid rgba(248,113,113,.45)}

@media (max-width:640px){
  .vip-letter-card{padding:18px 15px 18px}
  .vip-letter-subject{font-size:1.08rem}
  .vip-letter-body{font-size:.89rem;line-height:1.65}
  .vip-form-card{padding:15px 13px 16px}
  .vip-form-grid{grid-template-columns:1fr}
  .vip-stepper{gap:5px}
  .vip-step{font-size:.68rem;padding:5px 6px}
  .vip-promise-ribbon{flex-direction:column;gap:8px}
}
`;

/**
 * Early Player Hospitality Letter & Mailed Payout Request Flow.
 * Presents a luxurious, deeply hospitable founding-player notification explaining our
 * December 30 launch-period mailed payout process & 30-day Instant Cashout roadmap,
 * followed by a full mailing address & payout submission form backed by server persistence.
 */
export default function EarlyPlayerMailCashout({
  user,
  balance,
  methods,
  blockedStates = DEFAULT_BLOCKED_STATES,
  flash,
  refresh,
  onCloseModal,
}) {
  const [step, setStep] = useState('letter'); // 'letter' | 'form' | 'confirmed'
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState([]);
  const [submittedRecord, setSubmittedRecord] = useState(null); // { mode: 'payout' | 'profile', request?, profile? }
  const [confirmedAccurate, setConfirmedAccurate] = useState(false);
  const [amountSc, setAmountSc] = useState('');
  const [form, setForm] = useState({
    fullName: user?.name || '',
    email: user?.email || '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: user?.state || '',
    postalCode: '',
    deliveryNotes: '',
  });

  const minSc = Number(methods?.minSc || 50);
  const maxSc = Number(methods?.maxSc || 2500);
  const redeemableSc = Number(balance?.scRedeemable || 0);
  const totalSc = Number(balance?.sc || 0);
  const unplayedSc = Math.max(0, Number((totalSc - redeemableSc).toFixed(2)));
  const eligibleStates = useMemo(
    () => US_STATES.filter((s) => !blockedStates.includes(s)),
    [blockedStates]
  );

  const loadMailData = useCallback(async () => {
    try {
      const data = await api.mailPayoutRequests();
      setRequests(data.requests || []);
      if (data.profile) {
        setForm((prev) => ({
          fullName: data.profile.fullName || prev.fullName || user?.name || '',
          email: data.profile.email || prev.email || user?.email || '',
          phone: data.profile.phone || prev.phone || '',
          addressLine1: data.profile.addressLine1 || prev.addressLine1 || '',
          addressLine2: data.profile.addressLine2 || prev.addressLine2 || '',
          city: data.profile.city || prev.city || '',
          state: data.profile.state || prev.state || user?.state || '',
          postalCode: data.profile.postalCode || prev.postalCode || '',
          deliveryNotes: data.profile.deliveryNotes || prev.deliveryNotes || '',
        }));
      }
    } catch {
      // Non-fatal; player can still read the hospitality letter and fill the form
    } finally {
      setLoading(false);
    }
  }, [user?.name, user?.email, user?.state]);

  useEffect(() => {
    loadMailData();
  }, [loadMailData]);

  // Step-by-step Android/Browser Back inside the 3-step Mailed Payout flow
  useEffect(() => {
    return registerBackHandler('mail-cashout-step', 112, () => {
      if (step === 'confirmed') {
        setStep('form');
        return true;
      }
      if (step === 'form') {
        setStep('letter');
        return true;
      }
      return false;
    });
  }, [step]);

  useEffect(() => {
    if (!amountSc && redeemableSc >= minSc) {
      setAmountSc(String(Math.min(maxSc, Math.floor(redeemableSc * 100) / 100)));
    }
  }, [amountSc, redeemableSc, minSc, maxSc]);

  const activeRequest = useMemo(
    () => requests.find((r) => ['pending_review', 'approved', 'mailed'].includes(r.status)) || null,
    [requests]
  );
  const canSubmitPayoutNow = redeemableSc >= minSc && !activeRequest;

  const displayName = useMemo(() => {
    const candidate = String(form.fullName || user?.name || '').trim();
    return candidate || 'Valued Founding Player';
  }, [form.fullName, user?.name]);

  const presetAmounts = useMemo(() => {
    const cap = Math.min(maxSc, Math.floor(redeemableSc));
    return [minSc, 100, 250, cap]
      .filter((v, idx, arr) => v >= minSc && v <= cap && arr.indexOf(v) === idx)
      .slice(0, 4);
  }, [minSc, maxSc, redeemableSc]);

  const updateField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const isFormFilled =
    form.fullName.trim().length >= 2 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()) &&
    form.addressLine1.trim().length >= 4 &&
    form.city.trim().length >= 2 &&
    Boolean(form.state) &&
    /^\d{5}(-\d{4})?$/.test(form.postalCode.trim()) &&
    confirmedAccurate;

  const handleSubmitPayout = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.requestMailPayout({
        amountSc: String(amountSc).trim(),
        ...form,
      });
      setSubmittedRecord({ mode: 'payout', request: res.request, profile: res.profile });
      setStep('confirmed');
      flash?.('ok', 'Your mailed payout request has been graciously received! We will keep you updated on processing and dispatch.');
      await Promise.all([loadMailData(), refresh?.()]);
    } catch (err) {
      flash?.('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfileOnly = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.saveMailPayoutProfile(form);
      setSubmittedRecord({ mode: 'profile', profile: res.profile });
      setStep('confirmed');
      flash?.('ok', 'Your mailing details have been warmly saved on file for your prize payouts.');
      await loadMailData();
    } catch (err) {
      flash?.('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async (id) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.cancelMailPayout(id);
      flash?.('ok', 'Your mailed payout request was cancelled and your Sweeps Coins have been returned to your balance.');
      await Promise.all([loadMailData(), refresh?.()]);
    } catch (err) {
      flash?.('err', errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vip-mail-wrap">
      <style>{LUXURY_CSS}</style>

      {/* 3-Step Royal Concierge Stepper */}
      <div className="vip-stepper" role="tablist" aria-label="Cash out steps">
        <button
          type="button"
          className={`vip-step ${step === 'letter' ? 'active' : 'done'}`}
          onClick={() => setStep('letter')}
        >
          <span className="vip-step-num">1</span>
          <span>Founding Note</span>
        </button>
        <button
          type="button"
          className={`vip-step ${step === 'form' ? 'active' : step === 'confirmed' ? 'done' : ''}`}
          onClick={() => setStep('form')}
        >
          <span className="vip-step-num">2</span>
          <span>Mailing Details</span>
        </button>
        <button
          type="button"
          className={`vip-step ${step === 'confirmed' ? 'active' : ''}`}
          disabled={!submittedRecord}
          onClick={() => submittedRecord && setStep('confirmed')}
        >
          <span className="vip-step-num">3</span>
          <span>Confirmation</span>
        </button>
      </div>

      {/* STEP 1: LUXURIOUS HOSPITALITY LETTER */}
      {step === 'letter' && (
        <section className="vip-letter-card" aria-label="Founding Player Payment Notification">
          <div className="vip-crest-wrap">
            <div className="vip-crest-medallion" aria-hidden="true">
              <Crown size={28} strokeWidth={2.2} />
            </div>
            <span className="vip-eyebrow">
              <Sparkles size={12} aria-hidden="true" />
              Founding Player Concierge · Official Launch December 30
              <Sparkles size={12} aria-hidden="true" />
            </span>
            <h2 className="vip-letter-subject">
              Important Payment Notification &mdash; Thank You for Being One of Our Founding Players!
            </h2>
            <p className="vip-letter-subline">
              A personal note of gratitude &amp; hospitality from our house to yours
            </p>
          </div>

          <div className="vip-ornament" aria-hidden="true">
            <span style={{ fontSize: '.78rem', letterSpacing: '.25em' }}>✦ ◆ ✦</span>
          </div>

          <Readable as="div" className="vip-letter-body" label="our founding player payout message">
            <p className="vip-salutation">Dear {displayName},</p>

            <p>
              First and foremost, <strong>warmest congratulations on your win</strong> &mdash; and please accept our
              deepest, most heartfelt gratitude for being one of our very first founding guests! Welcoming early
              players like you through our doors is truly the greatest honor we could ask for.
            </p>

            <p>
              We wanted to pause and speak with you personally so you feel completely cared for, informed, and right
              at home regarding our current payout process.
            </p>

            <p>
              As we officially launched our platform today, <strong>December 30</strong>, we are beginning our journey
              as a small, newly established company dedicated to giving every guest genuine, white-glove hospitality.
              During this initial launch period, all eligible player winnings are being{' '}
              <strong>personally prepared and issued by mail</strong>. Your payout will be carefully prepared and
              mailed directly to the address you provide on the next step, and our team will attentively keep you
              informed at every stage of its processing and dispatch.
            </p>

            <div className="vip-promise-ribbon">
              <div className="vip-promise-icon" aria-hidden="true">
                <Zap size={20} strokeWidth={2.4} />
              </div>
              <div>
                <div className="vip-promise-title">Our 30-Day Promise: Instant Cashouts Coming Soon</div>
                <div className="vip-promise-text">
                  We are working diligently every day to grow our player community and build the payment
                  infrastructure you deserve. Our goal is to introduce{' '}
                  <strong>INSTANT CASHOUTS within the next 30 days</strong>, allowing eligible winners to enjoy their
                  winnings right away &mdash; with zero wait for a mailed payment.
                </div>
              </div>
            </div>

            <p>
              We sincerely appreciate your gracious patience, kindness, and understanding as we celebrate these
              exciting opening days together. Most importantly, thank you from the bottom of our hearts for choosing to
              play with us and for becoming one of the founding members of our growing community. Your presence means
              the world to our company, and we are committed to making every visit warmer, smoother, and more
              rewarding than the last.
            </p>

            <p>
              Should you ever have a question, need assistance with your mailing details, or simply want a personal
              update on your payout, our doors are always open at <strong>ceo@oopsiwon.com</strong>. We are truly
              delighted to serve you &mdash; congratulations once again on your win!
            </p>

            <div className="vip-signature">
              <span className="vip-sig-closing">With our warmest hospitality and deepest respect,</span>
              <span className="vip-sig-team">VIP Guest Services &amp; Customer Support Team</span>
              <span className="vip-sig-brand">DC Enterprises Casino &bull; Pharaoh&rsquo;s Chakra Dynasty</span>
              <span className="vip-sig-note">Thank you for playing with us &mdash; it is an honor to celebrate your win!</span>
            </div>
          </Readable>

          <div className="vip-cta-area">
            <button
              type="button"
              className="vip-gold-btn"
              onClick={() => setStep('form')}
            >
              <Mail size={19} aria-hidden="true" />
              <span>Continue to Mailing &amp; Payout Form</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <div className="vip-trust-caption">
              <ShieldCheck size={14} color="#6ee7b7" aria-hidden="true" />
              <span>Your name &amp; mailing address are encrypted and used exclusively to prepare and deliver your payout.</span>
            </div>
          </div>
        </section>
      )}

      {/* STEP 2: MAILING ADDRESS & PAYOUT DETAILS FORM */}
      {step === 'form' && (
        <section className="vip-form-card" aria-label="Mailed Payout Details Form">
          <div className="vip-form-topbar">
            <button
              type="button"
              className="cx-link-back"
              style={{ minHeight: 44 }}
              onClick={() => setStep('letter')}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Re-read Founding Player Letter
            </button>
            <span className="vip-pill-badge">
              <HeartHandshake size={14} aria-hidden="true" />
              Issued by Mail · Instant Cashouts in ~30 Days
            </span>
          </div>

          {/* Live Prize Balance Summary */}
          <div className="vip-balance-banner">
            <div>
              <div style={{ fontSize: '.74rem', textTransform: 'uppercase', letterSpacing: '.08em', color: '#a7f3d0', fontWeight: 800 }}>
                Eligible to Cash Out Now (1 SC = $1.00 USD)
              </div>
              <div className="vip-balance-num">
                {fmtSc(redeemableSc)} SC <span style={{ fontSize: '.9rem', color: '#ffe69b' }}>(${fmtSc(redeemableSc)} USD)</span>
              </div>
              <div className="cx-note" style={{ margin: '4px 0 0', fontSize: '.78rem' }}>
                Total Balance: <b>{fmtSc(totalSc)} SC</b>
                {unplayedSc > 0 ? ` · ${fmtSc(unplayedSc)} SC remaining 1× playthrough` : ''}
                {Number(balance?.scOnHold || 0) > 0 ? ` · ${fmtSc(balance.scOnHold)} SC reserved in active payout` : ''}
              </div>
            </div>
            <div style={{ fontSize: '.78rem', color: '#e6d9bc', textAlign: 'right' }}>
              <div>Min payout: <b>{minSc.toFixed(2)} SC</b></div>
              <div>Max per request: <b>{maxSc.toFixed(2)} SC</b></div>
            </div>
          </div>

          {activeRequest && (
            <div className="vip-soft-notice">
              <b>You already have an active mailed payout in progress ({activeRequest.id}):</b>{' '}
              ${fmtSc(activeRequest.amountSc)} USD is reserved and currently{' '}
              <b>{STATUS_META[activeRequest.status]?.label || activeRequest.status}</b>. You may update your saved
              mailing address below for future payouts, or check your request status beneath the form.
            </div>
          )}

          {!activeRequest && redeemableSc < minSc && (
            <div className="vip-soft-notice">
              <b>Almost there, {displayName}!</b> Mailed prize payouts start at <b>{minSc.toFixed(2)} SC</b> after 1×
              playthrough (you currently have <b>{fmtSc(redeemableSc)} SC</b> eligible). Feel free to save your name
              and mailing address below right now so our concierge team has everything ready the moment you qualify!
            </div>
          )}

          <h3 className="vip-form-heading">
            <MapPin size={18} color="#f5c85b" aria-hidden="true" />
            <span>Where Should We Mail Your Winnings?</span>
          </h3>
          <p className="cx-note" style={{ margin: '0 0 8px' }}>
            Please enter your full legal name and U.S. mailing address carefully. We will send confirmation and
            dispatch updates straight to your email.
          </p>

          <form onSubmit={canSubmitPayoutNow ? handleSubmitPayout : handleSaveProfileOnly}>
            {canSubmitPayoutNow && (
              <div className="vip-field full" style={{ marginTop: 10 }}>
                <label className="vip-label" htmlFor="vip-mail-amount">
                  Payout Amount in SC / USD <span>*</span>
                </label>
                <input
                  id="vip-mail-amount"
                  className="vip-input"
                  inputMode="decimal"
                  placeholder={`Enter amount (${minSc.toFixed(2)} – ${Math.min(maxSc, redeemableSc).toFixed(2)} SC)`}
                  value={amountSc}
                  onChange={(e) => setAmountSc(e.target.value)}
                  required
                />
                {presetAmounts.length > 0 && (
                  <div className="vip-presets">
                    {presetAmounts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className={`vip-preset-btn ${Number(amountSc) === p ? 'on' : ''}`}
                        onClick={() => setAmountSc(String(p))}
                      >
                        ${p} ({p} SC)
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="vip-form-grid">
              <div className="vip-field full">
                <label className="vip-label" htmlFor="vip-mail-name">
                  Full Legal Name (Payee on Mailed Payment) <span>*</span>
                </label>
                <input
                  id="vip-mail-name"
                  className="vip-input"
                  autoComplete="name"
                  placeholder="e.g., Jordan A. Taylor"
                  value={form.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  required
                />
              </div>

              <div className="vip-field">
                <label className="vip-label" htmlFor="vip-mail-email">
                  Email for Processing &amp; Dispatch Updates <span>*</span>
                </label>
                <input
                  id="vip-mail-email"
                  type="email"
                  className="vip-input"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  required
                />
              </div>

              <div className="vip-field">
                <label className="vip-label" htmlFor="vip-mail-phone">
                  Phone Number (Optional · Delivery Coordination)
                </label>
                <input
                  id="vip-mail-phone"
                  type="tel"
                  className="vip-input"
                  autoComplete="tel"
                  placeholder="(555) 234-5678"
                  value={form.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                />
              </div>

              <div className="vip-field full">
                <label className="vip-label" htmlFor="vip-mail-addr1">
                  Street Mailing Address <span>*</span>
                </label>
                <input
                  id="vip-mail-addr1"
                  className="vip-input"
                  autoComplete="address-line1"
                  placeholder="Street number and name"
                  value={form.addressLine1}
                  onChange={(e) => updateField('addressLine1', e.target.value)}
                  required
                />
              </div>

              <div className="vip-field full">
                <label className="vip-label" htmlFor="vip-mail-addr2">
                  Apartment, Suite, Unit, or Building (Optional)
                </label>
                <input
                  id="vip-mail-addr2"
                  className="vip-input"
                  autoComplete="address-line2"
                  placeholder="Apt, Suite, Unit, Floor"
                  value={form.addressLine2}
                  onChange={(e) => updateField('addressLine2', e.target.value)}
                />
              </div>

              <div className="vip-field">
                <label className="vip-label" htmlFor="vip-mail-city">
                  City <span>*</span>
                </label>
                <input
                  id="vip-mail-city"
                  className="vip-input"
                  autoComplete="address-level2"
                  placeholder="City"
                  value={form.city}
                  onChange={(e) => updateField('city', e.target.value)}
                  required
                />
              </div>

              <div className="vip-field">
                <label className="vip-label" htmlFor="vip-mail-state">
                  State <span>*</span>
                </label>
                <select
                  id="vip-mail-state"
                  className="vip-select"
                  autoComplete="address-level1"
                  value={form.state}
                  onChange={(e) => updateField('state', e.target.value)}
                  required
                >
                  <option value="">Select eligible U.S. state</option>
                  {eligibleStates.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div className="vip-field">
                <label className="vip-label" htmlFor="vip-mail-zip">
                  ZIP / Postal Code <span>*</span>
                </label>
                <input
                  id="vip-mail-zip"
                  className="vip-input"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="e.g., 55110 or 55110-2669"
                  value={form.postalCode}
                  onChange={(e) => updateField('postalCode', e.target.value)}
                  required
                />
              </div>

              <div className="vip-field full">
                <label className="vip-label" htmlFor="vip-mail-notes">
                  Special Mailing Notes or Preferred Contact Time (Optional)
                </label>
                <textarea
                  id="vip-mail-notes"
                  className="vip-textarea"
                  placeholder="Any helpful details for our concierge team (e.g., Care-of name, preferred hours to reach you)"
                  maxLength={300}
                  value={form.deliveryNotes}
                  onChange={(e) => updateField('deliveryNotes', e.target.value)}
                />
              </div>
            </div>

            <label className="vip-check-row">
              <input
                type="checkbox"
                checked={confirmedAccurate}
                onChange={(e) => setConfirmedAccurate(e.target.checked)}
              />
              <span>
                I confirm that my full legal name and mailing address above are accurate so{' '}
                <b>DC Enterprises Casino</b> can carefully prepare, mail, and provide dispatch updates for my prize
                payout.
              </span>
            </label>

            <div className="vip-cta-area">
              {canSubmitPayoutNow ? (
                <>
                  <button
                    type="submit"
                    className="vip-gold-btn"
                    disabled={busy || !isFormFilled || !amountSc || Number(amountSc) < minSc}
                  >
                    <PackageCheck size={20} aria-hidden="true" />
                    <span>
                      {busy
                        ? 'Submitting Your Payout Request…'
                        : `Submit Mailed Payout Request ($${fmtSc(amountSc)} USD)`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="cx-btn sec"
                    disabled={busy || !isFormFilled}
                    onClick={handleSaveProfileOnly}
                  >
                    Save Mailing Details Only
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  className="vip-gold-btn"
                  disabled={busy || !isFormFilled}
                >
                  <CheckCircle2 size={20} aria-hidden="true" />
                  <span>{busy ? 'Saving Your Details…' : 'Save My Mailing Details for Payout'}</span>
                </button>
              )}
            </div>
          </form>

          {/* Existing Mailed Payout Requests */}
          {!loading && requests.length > 0 && (
            <div style={{ marginTop: 22, paddingTop: 16, borderTop: '1px solid rgba(245,200,91,.24)' }}>
              <h4 style={{ margin: '0 0 8px', color: '#ffe69b', fontFamily: "var(--font-royal,'Cinzel',serif)", letterSpacing: '.04em' }}>
                Your Mailed Payout Requests
              </h4>
              <div className="vip-history-list">
                {requests.map((r) => {
                  const meta = STATUS_META[r.status] || { label: r.status, tone: 'pending' };
                  return (
                    <div key={r.id} className="vip-history-item">
                      <div className="vip-history-top">
                        <div>
                          <b style={{ color: '#ffe69b', fontSize: '1rem' }}>${fmtSc(r.amountSc)} USD</b>{' '}
                          <span className="cx-note" style={{ fontSize: '.78rem' }}>({fmtSc(r.amountSc)} SC)</span>
                        </div>
                        <span className={`vip-status-pill ${meta.tone}`}>{meta.label}</span>
                      </div>
                      <div className="cx-note" style={{ margin: 0, fontSize: '.82rem' }}>
                        <b>{r.fullName}</b> &middot; {r.addressLine1}{r.addressLine2 ? `, ${r.addressLine2}` : ''}, {r.city}, {r.state} {r.postalCode}
                      </div>
                      <div className="cx-note" style={{ margin: 0, fontSize: '.76rem' }}>
                        Ref: <span className="cx-mono" style={{ padding: '2px 6px' }}>{r.id}</span> &middot; Submitted {new Date(r.createdAt).toLocaleString()}
                      </div>
                      {r.trackingNumber && (
                        <div className="cx-ok" style={{ margin: '4px 0 0', fontSize: '.82rem' }}>
                          <b>{r.carrier || 'USPS'} Tracking:</b> <span className="cx-mono">{r.trackingNumber}</span>
                        </div>
                      )}
                      {r.reason && (
                        <div className="cx-err" style={{ margin: '4px 0 0', fontSize: '.82rem' }}>
                          Note: {r.reason}
                        </div>
                      )}
                      {r.status === 'pending_review' && (
                        <div style={{ marginTop: 4 }}>
                          <button
                            type="button"
                            className="cx-btn sec"
                            style={{ minHeight: 44, padding: '0 14px', fontSize: '.8rem' }}
                            disabled={busy}
                            onClick={() => handleCancelRequest(r.id)}
                          >
                            Cancel Request &amp; Return SC
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEP 3: GRACIOUS CONFIRMATION RECEIPT */}
      {step === 'confirmed' && submittedRecord && (
        <section className="vip-confirm-card" aria-live="polite">
          <div className="vip-crest-medallion" style={{ margin: '0 auto 12px' }} aria-hidden="true">
            <CheckCircle2 size={30} strokeWidth={2.4} />
          </div>
          <span className="vip-eyebrow">
            <Sparkles size={12} aria-hidden="true" />
            {submittedRecord.mode === 'payout' ? 'Mailed Payout Request Received' : 'Founding Player Mailing Profile Saved'}
          </span>
          <h2 className="vip-letter-subject" style={{ marginTop: 10 }}>
            {submittedRecord.mode === 'payout'
              ? `Thank You, ${displayName} — Your Payout Is in Caring Hands!`
              : `Thank You, ${displayName} — Your Mailing Details Are Safely On File!`}
          </h2>
          <p className="cx-note" style={{ maxWidth: 520, margin: '8px auto 0', color: '#f2e8d2' }}>
            {submittedRecord.mode === 'payout'
              ? 'Congratulations once again on your win! Our guest services team has received your request, reserved your Sweeps Coins, and will personally notify you by email as your mailed payout is prepared and dispatched.'
              : `Your mailing address has been securely saved for your account. As soon as you have ${minSc.toFixed(2)} SC eligible after 1× playthrough, your details will be pre-filled and ready for 1-tap mailed payout submission!`}
          </p>

          <div className="vip-confirm-summary">
            {submittedRecord.mode === 'payout' && submittedRecord.request && (
              <>
                <div className="vip-confirm-row">
                  <span style={{ color: '#cbbda0' }}>Reference ID</span>
                  <span className="cx-mono" style={{ padding: '2px 7px' }}>{submittedRecord.request.id}</span>
                </div>
                <div className="vip-confirm-row">
                  <span style={{ color: '#cbbda0' }}>Payout Amount</span>
                  <b style={{ color: '#6ee7b7' }}>${fmtSc(submittedRecord.request.amountSc)} USD ({fmtSc(submittedRecord.request.amountSc)} SC)</b>
                </div>
                <div className="vip-confirm-row">
                  <span style={{ color: '#cbbda0' }}>Status</span>
                  <b style={{ color: '#ffe69b' }}>Preparing · Personal Review</b>
                </div>
              </>
            )}
            <div className="vip-confirm-row">
              <span style={{ color: '#cbbda0' }}>Recipient</span>
              <b>{(submittedRecord.request || submittedRecord.profile)?.fullName}</b>
            </div>
            <div className="vip-confirm-row">
              <span style={{ color: '#cbbda0' }}>Mailing Address</span>
              <span style={{ textAlign: 'right' }}>
                {(submittedRecord.request || submittedRecord.profile)?.addressLine1}
                {(submittedRecord.request || submittedRecord.profile)?.addressLine2
                  ? `, ${(submittedRecord.request || submittedRecord.profile).addressLine2}`
                  : ''}
                <br />
                {(submittedRecord.request || submittedRecord.profile)?.city},{' '}
                {(submittedRecord.request || submittedRecord.profile)?.state}{' '}
                {(submittedRecord.request || submittedRecord.profile)?.postalCode}
              </span>
            </div>
            <div className="vip-confirm-row">
              <span style={{ color: '#cbbda0' }}>Status Updates Email</span>
              <span>{(submittedRecord.request || submittedRecord.profile)?.email}</span>
            </div>
          </div>

          <p className="cx-note" style={{ marginTop: 14, fontSize: '.82rem', color: '#d7cab0' }}>
            Remember: we are working to launch <b>INSTANT CASHOUTS within the next 30 days</b> as our community
            grows. Need anything at all? Reach our concierge team anytime at <b>ceo@oopsiwon.com</b>.
          </p>

          <div className="cx-row" style={{ justifyContent: 'center', marginTop: 16 }}>
            <button type="button" className="cx-btn sec" onClick={() => setStep('form')}>
              View Mailing Details &amp; Requests
            </button>
            {onCloseModal && (
              <button type="button" className="vip-gold-btn" style={{ minHeight: 52 }} onClick={onCloseModal}>
                Return to the Reels
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
