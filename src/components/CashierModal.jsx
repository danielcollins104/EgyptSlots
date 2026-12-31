import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { X, ShieldCheck, Wallet, Clock, CheckCircle2, AlertTriangle, Copy, LogOut, RefreshCw, CreditCard, Smartphone, Landmark, Zap, ArrowLeft, ArrowRight, BookOpen, Check, Eye, EyeOff, KeyRound, ExternalLink, Crown } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';
import { getPasskeyCapabilities, authenticateWithPasskeyButton } from '../services/passkeyAuth';
import Readable from './Readable';
import GoogleSignInButton from './GoogleSignInButton';
import BuyCryptoDrawer from './BuyCryptoDrawer';
import ExpressWalletCheckout from './ExpressWalletCheckout';
import SquareCheckout from './SquareCheckout';
import StripeCheckout from './StripeCheckout';
import MyWalletPanel from './MyWalletPanel';
import EarlyPlayerMailCashout from './EarlyPlayerMailCashout';
import { registerBackHandler } from '../utils/backNavigationManager';
import QrCodeSvg from './QrCodeSvg';
import CoinBuyingGuideModal from './CoinBuyingGuideModal';

/**
 * Cashier / Gold Coins Store Modal.
 * Everything shown here is server-authoritative: prices and coin amounts come from the server's package list,
 * coins are credited ONLY after the backend verifies the payment (signed webhook / on-chain), and redemptions
 * (when enabled in sweepstakes mode) are validated, reserved and approved server-side.
 */

const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const DEFAULT_BLOCKED_STATES = ['CA', 'CT', 'DE', 'ID', 'IN', 'LA', 'MD', 'ME', 'MI', 'MT', 'NJ', 'NV', 'NY', 'OK', 'TN', 'WA', 'WV'];

const CSS = `
.cx-backdrop{position:fixed;inset:0;z-index:9500;display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom));background:rgba(4,2,10,.86);backdrop-filter:blur(6px);overscroll-behavior:contain;box-sizing:border-box}
.cx-dialog{padding:0;margin:0;border:0;background:transparent;max-width:min(820px,100%);width:100%;max-height:100%;color:#f4ead2;display:flex;align-items:center;justify-content:center}
.cx-panel{width:100%;max-height:calc(100dvh - max(24px,env(safe-area-inset-top)) - max(24px,env(safe-area-inset-bottom)));display:flex;flex-direction:column;background:linear-gradient(180deg,var(--bg-surface-2,#1D1536),var(--bg-void,#090612));border:1.5px solid var(--border-strong,rgba(245,200,91,.78));border-radius:18px;box-shadow:var(--shadow-lg,0 20px 52px rgba(4,2,10,.85)),var(--shadow-gold-glow,0 0 22px rgba(229,181,59,.32));color:var(--text-primary,#F8F4EC);font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);overflow:hidden}
.cx-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--border-subtle,rgba(229,181,59,.22));background:linear-gradient(90deg,rgba(9,6,18,.97) 0%,rgba(19,13,36,.92) 58%,rgba(19,13,36,.42) 100%),url('/assets/store/checkout_vault_hero.jpg') right center/cover no-repeat}
.cx-title{margin:0;font-family:var(--font-royal,'Cinzel',serif);font-size:1.1rem;font-weight:800;letter-spacing:.08em;color:var(--gold-400,#F5C85B);display:flex;gap:8px;align-items:center;text-shadow:0 2px 10px rgba(0,0,0,.7);text-wrap:balance}
.cx-x{min-width:44px;min-height:44px;background:var(--bg-surface-1,#130D24);border:1px solid var(--border-default,rgba(229,181,59,.42));border-radius:10px;color:var(--text-primary,#F8F4EC);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.cx-x:hover{border-color:var(--gold-300,#FDE68A);color:var(--gold-300,#FDE68A)}
.cx-wallet{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 18px;background:rgba(9,6,18,.6);font-size:.82rem;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);font-variant-numeric:tabular-nums}
.cx-chip{padding:4px 10px;border-radius:999px;border:1px solid var(--border-default,rgba(229,181,59,.42));background:rgba(229,181,59,.08);color:var(--text-secondary,#D6CCBD)}
.cx-chip b{color:var(--gold-300,#FDE68A)}
.cx-tabs{display:flex;gap:4px;padding:0 18px;background:rgba(9,6,18,.42);border-bottom:1px solid var(--border-subtle,rgba(229,181,59,.22));overflow-x:auto}
.cx-tab{min-height:44px;padding:0 14px;border:0;border-bottom:2.5px solid transparent;background:transparent;color:var(--text-muted,#A89DB8);cursor:pointer;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);font-size:.86rem;font-weight:700;white-space:nowrap;transition:color .14s ease,border-color .14s ease}
.cx-tab:hover{color:var(--text-primary,#F8F4EC)}
.cx-tab.on{color:var(--gold-400,#F5C85B);border-bottom-color:var(--gold-400,#F5C85B)}
.cx-body{padding:16px 18px 20px;overflow:auto;flex:1;font-family:var(--font-ui,system-ui,-apple-system,Segoe UI,sans-serif);scroll-padding-bottom:calc(4.5rem + env(safe-area-inset-bottom,0px))}
.cx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}
.cx-pkg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.cx-method-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(225px,1fr));gap:10px}
.cx-card{padding:14px;border-radius:14px;border:1px solid rgba(212,169,74,.4);background:rgba(255,255,255,.04);cursor:pointer;text-align:left;color:inherit;font:inherit;min-height:52px;transition:transform .14s ease,border-color .14s ease,background .14s ease,box-shadow .14s ease}
.cx-card:hover{border-color:rgba(255,217,120,.8);background:rgba(212,169,74,.09);transform:translateY(-1px)}
.cx-card.on{border-color:#ffd978;box-shadow:0 0 0 2px rgba(255,217,120,.5) inset,0 0 22px rgba(255,217,120,.18);background:rgba(212,169,74,.14)}
.cx-card h4{margin:0 0 6px;font-size:.9rem;color:#ffd978}
.cx-pkg-card{display:flex;flex-direction:column;align-items:center;text-align:center;padding:14px 12px 16px;background:linear-gradient(180deg,rgba(28,17,52,.92),rgba(14,8,28,.96))}
.cx-pkg-title{margin:0 0 8px;font-family:'Cinzel',serif;font-size:1.05rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#ffd978}
.cx-pkg-art-wrap{width:112px;height:112px;border-radius:16px;overflow:hidden;border:1px solid rgba(255,217,120,.38);background:#140b26;box-shadow:0 8px 22px rgba(0,0,0,.55);margin:0 auto 10px;display:flex;align-items:center;justify-content:center}
.cx-card.on .cx-pkg-art-wrap{border-color:#ffd978;box-shadow:0 0 18px rgba(255,217,120,.35)}
.cx-pkg-art{width:100%;height:100%;object-fit:cover;display:block}
.cx-price{font-size:1.45rem;font-weight:800;color:var(--text-primary,#F8F4EC);line-height:1.15;font-variant-numeric:tabular-nums}
.cx-gc-line{margin-top:4px;font-size:.92rem;font-weight:700;color:var(--gold-400,#F5C85B);font-variant-numeric:tabular-nums}
.cx-method-card{display:flex;align-items:center;gap:12px;padding:12px 14px;text-align:left}
.cx-coin-icon{width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:block;filter:drop-shadow(0 3px 8px rgba(0,0,0,.55))}
.cx-coin-icon-sm{width:28px;height:28px;flex:0 0 28px;border-radius:50%;display:inline-block;vertical-align:middle}
.cx-method-info{min-width:0;display:flex;flex-direction:column;gap:2px}
.cx-method-name{margin:0;font-size:.92rem;font-weight:700;color:#ffd978;line-height:1.25}
.cx-method-sub{font-size:.78rem;color:#c9be9e;line-height:1.3}
.cx-btn{min-height:52px;padding:0 22px;border-radius:12px;border:0;cursor:pointer;font-weight:800;letter-spacing:.04em;background:linear-gradient(180deg,#ffd978,#c8932c);color:#1a1030}
.cx-btn.sec{background:rgba(255,255,255,.08);color:#f4ead2;border:1px solid rgba(212,169,74,.4)}
.cx-btn:disabled{opacity:.5;cursor:not-allowed}
.cx-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
.cx-in,.cx-sel{min-height:52px;padding:0 12px;border-radius:10px;border:1px solid rgba(212,169,74,.45);background:#120a22;color:#f4ead2;font:inherit;min-width:0;flex:1 1 180px}
.cx-err{padding:10px 12px;border-radius:10px;background:rgba(255,70,70,.12);border:1px solid rgba(255,90,90,.5);color:#ffb3b3;margin:10px 0}
.cx-ok{padding:10px 12px;border-radius:10px;background:rgba(60,200,120,.12);border:1px solid rgba(80,220,140,.5);color:#b5f2cf;margin:10px 0}
.cx-table{width:100%;border-collapse:collapse;font-size:.82rem}
.cx-table th,.cx-table td{padding:8px 6px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left;vertical-align:top}
.cx-status{padding:3px 9px;border-radius:999px;font-size:.72rem;font-weight:700;text-transform:uppercase;background:rgba(255,255,255,.1)}
.cx-status.succeeded,.cx-status.completed{background:rgba(60,200,120,.25);color:#9af0c0}
.cx-status.failed,.cx-status.rejected,.cx-status.cancelled,.cx-status.expired{background:rgba(255,80,80,.22);color:#ffb0b0}
.cx-status.pending,.cx-status.under_review,.cx-status.processing,.cx-status.approved{background:rgba(255,200,60,.22);color:#ffe08a}
.cx-mono{font-family:ui-monospace,Menlo,monospace;word-break:break-all;background:rgba(0,0,0,.35);padding:6px 8px;border-radius:8px}
.cx-legal{font-size:.85rem;color:#d3c8aa;margin-top:14px;line-height:1.7}
.cx-wallet-hero{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;padding:16px 18px;border-radius:16px;background:linear-gradient(145deg,rgba(32,19,60,.95),rgba(14,8,28,.96));border:1px solid rgba(255,217,120,.45)}
.cx-coin-pills{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.cx-coin-pill{display:flex;align-items:center;gap:8px;padding:10px 12px;min-height:52px}
.cx-quote-card{padding:12px 14px;border-radius:12px;background:rgba(12,7,24,.75);border:1px solid rgba(212,169,74,.35);display:flex;flex-direction:column;gap:6px;margin:10px 0}
.cx-quote-row{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:.88rem}
.cx-ramp-box{padding:4px 0}
.cx-pay-layout{display:grid;grid-template-columns:204px minmax(0,1fr);gap:16px;align-items:start;margin:12px 0;padding:14px;border-radius:14px;background:rgba(12,7,24,.72);border:1px solid rgba(212,169,74,.4)}
.cx-qr-box{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center}
.cx-pkg-card.popular{border-color:rgba(255,217,120,.8);background:linear-gradient(180deg,rgba(44,26,82,.95),rgba(18,10,36,.98));box-shadow:0 8px 26px rgba(255,217,120,.16)}
.cx-pkg-pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.68rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px;background:rgba(255,217,120,.16);color:#ffd978;border:1px solid rgba(255,217,120,.38)}
.cx-pkg-card.popular .cx-pkg-pill,.cx-pkg-card.on .cx-pkg-pill{background:#ffd978;color:#140b24;border-color:#ffd978}
.cx-more-toggle{margin:12px auto 4px;display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid rgba(212,169,74,.38);background:rgba(255,255,255,.04);color:#d3c8aa;font-size:.84rem;font-weight:600;cursor:pointer;transition:border-color .15s ease,color .15s ease}
.cx-more-toggle:hover{border-color:#ffd978;color:#fff6dc}
.cx-order-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:14px;background:linear-gradient(135deg,rgba(42,26,74,.92),rgba(20,12,38,.95));border:1px solid rgba(255,217,120,.55);margin-bottom:14px}
.cx-pkg-cta{margin-top:10px;width:100%;min-height:44px;border-radius:10px;background:linear-gradient(180deg,#ffd978,#c8932c);color:#140b24;font-weight:800;font-size:.9rem;display:flex;align-items:center;justify-content:center;letter-spacing:.02em;box-shadow:0 4px 12px rgba(212,169,74,.25)}
.cx-pkg-card:hover .cx-pkg-cta{filter:brightness(1.08)}
.cx-pkg-meta{display:flex;flex-direction:column;align-items:center;gap:4px;width:100%}
.cx-sc-pill{margin-top:4px;display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:4px 10px;border-radius:999px;background:rgba(16,185,129,.18);border:1px solid rgba(110,231,183,.55);color:#6ee7b7;font-size:.78rem;font-weight:800;letter-spacing:.02em;white-space:nowrap}
.cx-gc-bonus{margin-top:2px;font-size:.72rem;font-weight:800;color:#ffd978;letter-spacing:.04em;text-transform:uppercase}
.cx-trust-strip{margin-top:12px;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.28);border:1px solid rgba(212,169,74,.22);display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 14px;font-size:.76rem;color:#c9be9e}
.cx-trust-badge{display:inline-flex;align-items:center;gap:5px;font-weight:700;color:#e7ddc1}
.cx-quick-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:8px}
.cx-quick-btn{min-height:60px;padding:12px 14px;border-radius:14px;border:1px solid rgba(212,169,74,.45);background:linear-gradient(180deg,rgba(34,21,64,.95),rgba(17,10,34,.98));color:#fff6dc;cursor:pointer;display:flex;align-items:center;gap:12px;text-align:left;font:inherit;transition:transform .12s ease,border-color .14s ease,box-shadow .14s ease}
.cx-quick-btn:hover:not(:disabled){border-color:#ffd978;transform:translateY(-1px);box-shadow:0 6px 18px rgba(255,217,120,.16)}
.cx-quick-btn:disabled{opacity:.55;cursor:wait}
.cx-quick-btn.instant{width:100%;background:linear-gradient(135deg,#10b981,#059669);border-color:#6ee7b7;color:#052e1e;font-weight:800;justify-content:center;font-size:1rem;min-height:58px;box-shadow:0 6px 24px rgba(16,185,129,.32)}
.cx-quick-icon{width:38px;height:38px;flex:0 0 38px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;background:rgba(255,217,120,.12);border:1px solid rgba(255,217,120,.32);color:#ffd978}
.cx-section-lbl{margin:16px 0 6px;font-size:.78rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#c8bc9d}
.cx-step-heading{margin:0 0 12px;font-size:1.05rem;font-weight:800;color:#fff6dc;text-wrap:balance}
.cx-note{font-size:.86rem;color:#d3c8aa;line-height:1.55;text-wrap:pretty}
.cx-guide-btn{min-height:40px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,217,120,.6);background:rgba(255,217,120,.14);color:#ffd978;font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:.78rem;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.cx-guide-btn:hover{background:rgba(255,217,120,.24);color:#fff6dc}
.cx-stepper{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:0 0 12px}
.cx-step-seg{display:flex;flex-direction:column;gap:4px}
.cx-step-bar{height:6px;border-radius:999px;background:rgba(255,255,255,.12);transition:background .2s ease}
.cx-step-seg.done .cx-step-bar{background:#10b981}
.cx-step-seg.active .cx-step-bar{background:linear-gradient(90deg,#ffe08a,#f59e0b);box-shadow:0 0 10px rgba(255,217,120,.55)}
.cx-step-lbl{font-size:.72rem;font-weight:700;color:var(--text-muted,#A89DB8);text-align:center;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cx-step-seg.done .cx-step-lbl{color:var(--success-300,#6EE7B7)}
.cx-step-seg.active .cx-step-lbl{color:var(--gold-400,#F5C85B)}
.cx-guide-box{padding:12px 14px;border-radius:14px;background:linear-gradient(135deg,rgba(255,217,120,.16),rgba(245,158,11,.08));border:1.5px solid rgba(255,217,120,.72);box-shadow:0 0 22px rgba(255,217,120,.14);margin:0 0 14px}
.cx-guide-box.done{background:linear-gradient(135deg,rgba(16,185,129,.2),rgba(5,150,105,.1));border-color:rgba(110,231,183,.75);box-shadow:0 0 22px rgba(16,185,129,.18)}
.cx-guide-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:rgba(255,217,120,.2);color:#ffe292;font-size:.7rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px}
.cx-guide-box.done .cx-guide-badge{background:rgba(16,185,129,.25);color:#6ee7b7}
.cx-guide-text{margin:0;font-size:.9rem;line-height:1.5;color:#fff6dc;font-weight:500}
.cx-focus-frame{padding:14px;border-radius:16px;background:rgba(12,7,24,.78);border:1.5px solid rgba(255,217,120,.62);box-shadow:0 0 26px rgba(255,217,120,.12);margin:0 0 14px}
.cx-selected-tag{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;background:#10b981;color:#052e1e;font-size:.7rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
.cx-btn-glow{background:linear-gradient(180deg,#ffe494,#d19528);color:#140b24;box-shadow:0 6px 26px rgba(255,217,120,.38);font-size:.98rem;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:54px}
.cx-btn-glow:hover:not(:disabled){filter:brightness(1.06);transform:translateY(-1px)}
.cx-sticky-cta{margin-top:16px;padding-top:12px;border-top:1px solid rgba(212,169,74,.25);display:flex;flex-direction:column;gap:8px}
.cx-link-back{background:transparent;border:0;padding:6px 4px;color:#d3c8aa;font-size:.82rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.cx-link-back:hover{color:#ffd978}
.cx-review-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:.9rem}
.cx-review-row:last-child{border-bottom:0;padding-bottom:0}
.cx-review-total{font-size:1.15rem;font-weight:800;color:#ffd978}
.cx-table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:10px;border:1px solid rgba(212,169,74,.2)}
.cx-table-wrap .cx-table{min-width:520px}
.cx-express-shell{margin-bottom:10px}
.cx-express-box,.cx-saved-box{padding:12px 14px;border-radius:14px;background:linear-gradient(160deg,rgba(36,22,68,.92),rgba(14,8,28,.96));border:1px solid rgba(255,217,120,.45);margin-bottom:10px}
.cx-express-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.cx-express-title{display:inline-flex;align-items:center;gap:6px;font-size:.8rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#ffd978}
.cx-express-tag{display:inline-flex;align-items:center;gap:4px;font-size:.72rem;font-weight:700;color:#6ee7b7;background:rgba(16,185,129,.14);border:1px solid rgba(110,231,183,.4);padding:2px 8px;border-radius:999px}
.cx-express-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.cx-express-grid.single{grid-template-columns:1fr}
.cx-express-btn{min-height:52px;padding:0 16px;border-radius:12px;border:1px solid rgba(255,255,255,.22);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:.96rem;font-weight:800;letter-spacing:.01em;transition:transform .12s ease,filter .14s ease,box-shadow .14s ease}
.cx-express-btn:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.08);box-shadow:0 6px 18px rgba(0,0,0,.35)}
.cx-express-btn:disabled{opacity:.55;cursor:wait}
.cx-express-btn.apple{background:#050507;color:#ffffff;border-color:rgba(255,255,255,.32)}
.cx-express-btn.google{background:#1b1d24;color:#ffffff;border-color:rgba(255,255,255,.26)}
.cx-express-price{margin-left:auto;font-size:.82rem;font-weight:700;opacity:.85;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.12)}
.cx-nmi-wallet-slot{min-height:52px;display:flex;align-items:center;justify-content:center}
.cx-saved-list{display:flex;flex-direction:column;gap:8px}
.cx-saved-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(212,169,74,.32);flex-wrap:wrap}
.cx-saved-row.default{border-color:#ffd978;background:rgba(255,217,120,.08)}
.cx-saved-left{display:flex;align-items:center;gap:10px;min-width:0}
.cx-brand-pill{padding:4px 8px;border-radius:7px;font-size:.68rem;font-weight:900;letter-spacing:.06em;background:rgba(255,255,255,.12);color:#fff6dc;border:1px solid rgba(255,255,255,.22)}
.cx-brand-pill.visa{background:#1434cb;border-color:#5b7cff;color:#fff}
.cx-brand-pill.mastercard{background:#b91c1c;border-color:#f59e0b;color:#fff}
.cx-brand-pill.amex{background:#0284c7;border-color:#7dd3fc;color:#fff}
.cx-brand-pill.discover{background:#c2410c;border-color:#fdba74;color:#fff}
.cx-brand-badges{display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;vertical-align:middle}
.cx-card-logo{display:inline-flex;align-items:center;justify-content:center;height:20px;padding:0 6px;border-radius:4px;font-weight:900;line-height:1;flex-shrink:0}
.cx-card-logo.visa{background:#ffffff;color:#1434cb;border:1px solid rgba(20,52,203,.35);font-style:italic;font-size:.66rem;letter-spacing:.04em;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.cx-card-logo.mc{background:#18181b;border:1px solid rgba(255,255,255,.22);padding:0 5px;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.cx-card-logo.crypto{background:linear-gradient(135deg,#f7931a 0%,#627eea 55%,#2775ca 100%);color:#ffffff;border:1px solid rgba(255,255,255,.3);font-size:.62rem;letter-spacing:.05em;gap:3px;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.cx-saved-meta{display:flex;flex-direction:column;gap:2px}
.cx-saved-num{font-size:.9rem;font-weight:800;color:#fff6dc;display:flex;align-items:center;gap:6px}
.cx-saved-exp{font-size:.74rem;color:#c9be9e}
.cx-default-pill{font-size:.62rem;font-weight:800;padding:2px 6px;border-radius:999px;background:#ffd978;color:#140b24}
.cx-saved-actions{display:flex;align-items:center;gap:6px;margin-left:auto}
.cx-saved-pay-btn{min-height:44px;padding:0 14px;font-size:.84rem;display:inline-flex;align-items:center;gap:5px}
.cx-icon-mini{min-width:40px;min-height:40px;border-radius:10px;border:1px solid rgba(212,169,74,.34);background:rgba(255,255,255,.06);color:#e7ddc1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.cx-icon-mini:hover:not(:disabled){border-color:#ffd978;color:#ffd978}
.cx-icon-mini.danger:hover:not(:disabled){border-color:#f87171;color:#fca5a5}
.cx-nmi-form{margin-top:10px;display:flex;flex-direction:column;gap:8px}
.cx-nmi-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.cx-nmi-lbl{font-size:.74rem;font-weight:700;color:#d3c8aa}
.cx-nmi-iframe-slot{min-height:46px;border-radius:10px;overflow:hidden;background:rgba(11,6,22,.82)}
.cx-nmi-iframe-slot iframe{width:100% !important;height:46px !important;border:0 !important}
.cx-nmi-split{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.cx-nmi-field-err{font-size:.72rem;color:#fca5a5}
.cx-save-check{display:flex;align-items:flex-start;gap:8px;font-size:.8rem;color:#e7ddc1;cursor:pointer;margin-top:4px;line-height:1.4}
.cx-save-check input{width:18px;height:18px;margin-top:2px;accent-color:#ffd978;flex-shrink:0}
.cx-nmi-trust{display:flex;align-items:center;justify-content:center;gap:6px;font-size:.74rem;color:var(--text-muted,#A89DB8);margin-top:2px}
.cx-express-divider{display:flex;align-items:center;gap:10px;margin:14px 0 8px;color:var(--text-muted,#A89DB8);font-size:.74rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
.cx-express-divider::before,.cx-express-divider::after{content:'';flex:1;height:1px;background:rgba(212,169,74,.24)}
.cx-welcome-hero{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;border-radius:16px;border:1.5px solid #ffd978;background:linear-gradient(135deg,rgba(62,34,110,.96),rgba(24,13,48,.98) 65%,rgba(212,169,74,.22));box-shadow:0 10px 30px rgba(255,217,120,.22);margin-bottom:14px;cursor:pointer;width:100%;text-align:left;color:inherit;font:inherit;transition:transform .14s ease,box-shadow .14s ease}
.cx-welcome-hero:hover{transform:translateY(-1px);box-shadow:0 14px 36px rgba(255,217,120,.3)}
.cx-welcome-strike{text-decoration:line-through;opacity:.6;font-size:.82rem;font-weight:600;margin-right:6px}
.cx-recovery-card{padding:12px 14px;border-radius:14px;background:linear-gradient(155deg,rgba(16,185,129,.16),rgba(11,26,24,.94));border:1.5px solid rgba(110,231,183,.65);box-shadow:0 0 24px rgba(16,185,129,.16);margin:10px 0 12px}
.cx-recovery-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-top:10px}
.cx-recovery-btn{min-height:48px;padding:8px 12px;border-radius:11px;border:1px solid rgba(110,231,183,.55);background:rgba(16,185,129,.16);color:#ecfdf5;font-weight:800;font-size:.82rem;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;transition:transform .12s ease,background .14s ease}
.cx-recovery-btn:hover:not(:disabled){background:rgba(16,185,129,.28);transform:translateY(-1px)}
.cx-order-pill-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:14px;background:linear-gradient(135deg,rgba(42,26,74,.92),rgba(18,10,36,.96));border:1px solid rgba(255,217,120,.55);margin-bottom:12px}
.cx-auth-tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px}
.cx-auth-tab{min-height:46px;border-radius:11px;border:1px solid rgba(212,169,74,.35);background:rgba(255,255,255,.04);color:#d3c8aa;font:inherit;font-size:.88rem;font-weight:700;cursor:pointer;transition:all .14s ease}
.cx-auth-tab.on{background:linear-gradient(180deg,rgba(255,217,120,.22),rgba(212,169,74,.1));border-color:#ffd978;color:#fff6dc;box-shadow:0 0 14px rgba(255,217,120,.16)}
.cx-field-group{display:flex;flex-direction:column;gap:5px;flex:1 1 180px;min-width:0}
.cx-field-lbl{font-size:.78rem;font-weight:700;color:#e7ddc1;letter-spacing:.02em}
.cx-pw-wrap{position:relative;display:flex;align-items:center}
.cx-pw-wrap .cx-in{padding-right:48px;width:100%}
.cx-pw-toggle{position:absolute;right:4px;min-width:40px;min-height:40px;border:0;background:transparent;color:#d3c8aa;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;border-radius:8px}
.cx-pw-toggle:hover{color:#ffd978}
.cx-passkey-btn{width:100%;min-height:48px;padding:0 16px;border-radius:11px;border:1px solid rgba(212,169,74,.5);background:rgba(255,217,120,.1);color:#fff6dc;font:inherit;font-size:.9rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;margin-bottom:10px}
.cx-passkey-btn:hover:not(:disabled){border-color:#ffd978;background:rgba(255,217,120,.18)}
.cx-wallet-open-btn{width:100%;min-height:46px;padding:0 14px;border-radius:11px;border:1px solid rgba(110,231,183,.55);background:rgba(16,185,129,.16);color:#ecfdf5;font-weight:800;font-size:.86rem;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;margin-top:8px;box-sizing:border-box}
.cx-wallet-open-btn:hover{background:rgba(16,185,129,.28)}
.cx-sandbox-pill{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:.64rem;font-weight:800;letter-spacing:.05em;background:rgba(245,158,11,.2);border:1px solid rgba(251,191,36,.6);color:#fde68a}
@media (max-width:640px){.cx-head{padding:10px 12px;gap:6px}.cx-title{font-size:.88rem;letter-spacing:.04em;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cx-guide-btn{padding:0 9px;font-size:.74rem;min-height:40px}.cx-x{min-width:40px;min-height:40px}.cx-tab{padding:0 10px;font-size:.8rem}.cx-btn{width:100%}.cx-pkg-grid{grid-template-columns:1fr;gap:10px}.cx-pkg-card{flex-direction:row;align-items:center;text-align:left;gap:12px;padding:12px}.cx-pkg-art-wrap{width:64px;height:64px;margin:0;flex-shrink:0;border-radius:12px}.cx-pkg-meta{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:3px}.cx-price{font-size:1.2rem}.cx-gc-line{font-size:.84rem}.cx-pkg-title{font-size:.92rem;margin-bottom:0}.cx-sc-pill{font-size:.76rem;white-space:normal}.cx-quick-grid{grid-template-columns:1fr}.cx-method-grid{grid-template-columns:1fr}.cx-coin-pills{grid-template-columns:repeat(2,minmax(0,1fr))}.cx-pay-layout{grid-template-columns:1fr}.cx-qr-box{margin:0 auto}.cx-step-lbl{font-size:.62rem}.cx-express-grid{grid-template-columns:1fr}.cx-nmi-split{grid-template-columns:1fr 1fr}.cx-saved-pay-btn{width:auto}}
@media (pointer:coarse){.cx-tab,.cx-pkg-cta,.cx-quick-btn,.cx-more-toggle,.cx-express-btn,.cx-saved-pay-btn{min-height:48px}}
`;

const CRYPTO_ICON_MAP = {
  cashapp: '/assets/crypto/cashapp.svg',
  btc: '/assets/crypto/btc.svg',
  eth: '/assets/crypto/eth.svg',
  sol: '/assets/crypto/sol.svg',
  usdcbase: '/assets/crypto/usdcbase.svg',
  usdterc20: '/assets/crypto/usdterc20.svg',
  usdttrc20: '/assets/crypto/usdttrc20.svg',
  usdtmatic: '/assets/crypto/usdtmatic.svg',
  usdtbsc: '/assets/crypto/usdtbsc.svg',
  usdcsol: '/assets/crypto/usdcsol.svg',
  usdtsol: '/assets/crypto/usdtsol.svg',
  usdc: '/assets/crypto/usdc.svg',
  usdt: '/assets/crypto/usdt.svg',
};

const resolveMethodIcon = (provider, method, metaIcon) => {
  if (metaIcon) return metaIcon;
  const key = String(method || '').toLowerCase();
  if (key === 'cashapp') return '/assets/crypto/cashapp.svg';
  if (CRYPTO_ICON_MAP[key]) return CRYPTO_ICON_MAP[key];
  if (key.startsWith('usdc')) return '/assets/crypto/usdc.svg';
  if (key.startsWith('usdt')) return '/assets/crypto/usdt.svg';
  return '/assets/crypto/card.svg';
};

const singleWordPackageTitle = (pkg) => {
  const raw = String(pkg?.title || pkg?.id || 'Bundle').trim();
  return raw.split(/\s+/)[0] || 'Bundle';
};

const resolvePackageImage = (pkg) => {
  if (pkg?.image) return pkg.image;
  const id = String(pkg?.id || '').toLowerCase();
  if (id === 'pkg_welcome') return '/assets/store/pkg_welcome.jpg';
  if (id === 'pkg_starter') return '/assets/store/pkg_starter.jpg';
  if (id === 'pkg_bronze' || id === 'pkg_rescue_bronze') return '/assets/store/pkg_bronze.jpg';
  if (id === 'pkg_silver' || id === 'pkg_rescue_silver') return '/assets/store/pkg_silver.jpg';
  if (id === 'pkg_gold' || id === 'pkg_rescue_gold') return '/assets/store/pkg_gold.jpg';
  if (id === 'pkg_diamond') return '/assets/store/pkg_diamond.jpg';
  if (id === 'pkg_custom_250') return '/assets/store/pkg_imperial.jpg';
  if (id === 'pkg_hr_5000') return '/assets/store/pkg_sovereign.jpg';
  if (id === 'pkg_hr_10000') return '/assets/store/pkg_pharaoh.jpg';
  if (id === 'pkg_hr_50000') return '/assets/store/pkg_emperor.jpg';
  const price = Number(pkg?.priceUsd || 0);
  if (price >= 50000) return '/assets/store/pkg_emperor.jpg';
  if (price >= 10000) return '/assets/store/pkg_pharaoh.jpg';
  if (price >= 5000) return '/assets/store/pkg_sovereign.jpg';
  if (price >= 249) return '/assets/store/pkg_imperial.jpg';
  if (price >= 99) return '/assets/store/pkg_diamond.jpg';
  if (price >= 49) return '/assets/store/pkg_gold.jpg';
  if (price >= 19) return '/assets/store/pkg_silver.jpg';
  if (price >= 9) return '/assets/store/pkg_bronze.jpg';
  return '/assets/store/pkg_starter.jpg';
};

const fmtSc = (n) => Number(n || 0).toFixed(2);
const errText = (e) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
const Status = ({ s }) => <span className={`cx-status ${s}`}>{String(s).replace('_', ' ')}</span>;

export default function CashierModal({
  isOpen,
  onClose,
  initialTab = 'store',
  initialPackage = null,
  initialIntentId = null,
  onPurchaseSuccess = null,
  onBalanceSync = null,
}) {
  const [entertainmentOnly, setEntertainmentOnly] = useState(true);
  const [redemptionsEnabled, setRedemptionsEnabled] = useState(false);
  const [blockedStates, setBlockedStates] = useState(DEFAULT_BLOCKED_STATES);
  const [geoStatus, setGeoStatus] = useState(null);
  const [loadedPackages, setLoadedPackages] = useState(null);
  const [loadedFirstOffer, setLoadedFirstOffer] = useState(null);
  const [pendingGuestPkg, setPendingGuestPkg] = useState(() => initialPackage || null);
  const [tab, setTab] = useState(() => (initialTab === 'history' ? 'history' : 'store'));
  const [user, setUser] = useState(null);
  const [balance, setBalance] = useState(null);
  const [cryptoWallet, setCryptoWallet] = useState(null);
  const [canClaimDaily, setCanClaimDaily] = useState(false);
  const [dailyReward, setDailyReward] = useState({ gc: 2000, sc: 1 });
  const [booting, setBooting] = useState(true);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [guideOpen, setGuideOpen] = useState(false);
  const [checkoutFocused, setCheckoutFocused] = useState(false);
  const flash = useCallback((type, text) => setMsg({ type, text }), []);
  const onBalanceSyncRef = useRef(onBalanceSync);
  onBalanceSyncRef.current = onBalanceSync;
  const refreshInFlightRef = useRef(null);
  const bodyRef = useRef(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const scrollBodyTop = useCallback(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Keep modal dismissible via Escape key without using `<dialog>.showModal()` Top Layer
  // (which traps third-party overlays like MoonPay SDK behind the cashier backdrop).
  useEffect(() => {
    if (!isOpen) return undefined;
    setPendingGuestPkg(initialPackage || null);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (guideOpen) setGuideOpen(false);
        else onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, initialPackage, guideOpen]);

  // Step-by-step Android/Browser Back navigation inside CashierModal
  useEffect(() => {
    if (!isOpen) return undefined;
    const unregGuide = registerBackHandler('cashier-guide', 120, () => {
      if (guideOpen) {
        setGuideOpen(false);
        return true;
      }
      return false;
    });
    const unregGuestBack = registerBackHandler('cashier-guest-pack', 105, () => {
      if (!user && pendingGuestPkg && Array.isArray(loadedPackages) && loadedPackages.length > 0) {
        setPendingGuestPkg(null);
        setTab('store');
        setMsg({ type: '', text: '' });
        scrollBodyTop();
        return true;
      }
      return false;
    });
    const unregModal = registerBackHandler('cashier-modal', 95, () => {
      onCloseRef.current?.();
      return true;
    });
    return () => {
      unregGuide();
      unregGuestBack();
      unregModal();
    };
  }, [isOpen, guideOpen, user, pendingGuestPkg, loadedPackages, scrollBodyTop]);

  const refresh = useCallback(async () => {
    if (!api.hasSession()) {
      setUser(null);
      setBalance(null);
      onBalanceSyncRef.current?.(null);
      return null;
    }
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const p = (async () => {
      try {
        const d = await api.me();
        setUser(d.user);
        setBalance(d.balance);
        if (typeof d.canClaimDaily === 'boolean') setCanClaimDaily(d.canClaimDaily);
        if (d.dailyReward) setDailyReward(d.dailyReward);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
        if (typeof d.redemptionsEnabled === 'boolean') setRedemptionsEnabled(d.redemptionsEnabled);
        if (Array.isArray(d.blockedStates)) setBlockedStates(d.blockedStates.map((s) => String(s).toUpperCase()));
        if (d.geo) setGeoStatus(d.geo);
        onBalanceSyncRef.current?.(d);
        api.cryptoWallet().then((w) => setCryptoWallet(w.wallet || null)).catch(() => {});
        return d;
      } catch (err) {
        // Only clear the signed-in UI on a real 401/unauthenticated session;
        // never kick a signed-in user back to the sign-in screen on 429 or transient network errors.
        if (!api.hasSession() || (err instanceof ApiError && err.status === 401)) {
          setUser(null);
          setBalance(null);
          onBalanceSyncRef.current?.(null);
        } else {
          flash('err', errText(err));
        }
        return null;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = p;
    return p;
  }, [flash]);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    setBooting(true);
    const pkgReq = api.packages()
      .then((d) => {
        if (!live || !d) return;
        if (Array.isArray(d.packages)) setLoadedPackages(d.packages);
        if (d.firstPurchaseOffer) setLoadedFirstOffer(d.firstPurchaseOffer);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
        if (typeof d.redemptionsEnabled === 'boolean') setRedemptionsEnabled(d.redemptionsEnabled);
        if (Array.isArray(d.blockedStates)) setBlockedStates(d.blockedStates.map((s) => String(s).toUpperCase()));
        if (d.geo) setGeoStatus(d.geo);
      })
      .catch(() => {});
    Promise.allSettled([pkgReq, refresh()]).finally(() => {
      if (live) setBooting(false);
    });
    return () => { live = false; };
  }, [isOpen, refresh]);

  const scGeoAllowed = geoStatus?.scAllowed !== false;
  const canRedeemTab = !entertainmentOnly && scGeoAllowed;

  useEffect(() => {
    if (!isOpen) return;
    if (initialTab === 'history') setTab('history');
    else if (initialTab === 'redeem' && canRedeemTab) setTab('redeem');
    else if (initialTab === 'account') setTab('account');
    else setTab('store');
  }, [isOpen, initialTab, canRedeemTab]);

  useEffect(() => {
    if (!canRedeemTab && tab === 'redeem') setTab('store');
  }, [canRedeemTab, tab]);

  if (!isOpen) return null;

  const tabs = user
    ? canRedeemTab
      ? [['store', 'Buy Coins'], ['wallet', 'Wallet'], ['redeem', 'Cash Out'], ['history', 'History'], ['account', 'Account']]
      : [['store', 'Buy Coins'], ['wallet', 'Wallet'], ['history', 'History'], ['account', 'Account']]
    : canRedeemTab
    ? [['store', 'Buy Coins'], ['redeem', 'Cash Out'], ['account', 'Sign In']]
    : [['store', 'Buy Coins'], ['account', 'Sign In']];

  const effectiveInitialPackage = pendingGuestPkg || initialPackage;

  return (
    <div
      className="cx-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <style>{CSS}</style>
      <div className="cx-dialog">
      <div className="cx-panel">
        <div className="cx-head">
          <h1 id={titleId} className="cx-title">
            {tab === 'redeem' ? (
              <><Crown size={20} aria-hidden="true" /> PRIZE CASHOUT &amp; REDEMPTION</>
            ) : (
              <><Wallet size={20} aria-hidden="true" /> BUY GOLD COINS</>
            )}
          </h1>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="cx-guide-btn"
              onClick={() => setGuideOpen(true)}
              aria-label="Open How to Buy Coins Guide"
            >
              <BookOpen size={15} aria-hidden="true" />
              <span>Guide</span>
            </button>
            {user && !checkoutFocused && (
              <button
                type="button"
                className="cx-x"
                onClick={async () => { await api.logout(); setUser(null); setBalance(null); onBalanceSyncRef.current?.(null); }}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={18} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="cx-x" onClick={() => onClose?.()} aria-label="Close">
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        {user && balance && (
          <div className="cx-wallet">
            <span className="cx-chip">GC: <b>{balance.gc.toLocaleString()}</b></span>
            {!entertainmentOnly && (
              <span className="cx-chip">SC: <b style={{ color: '#6ee7b7' }}>{fmtSc(balance.sc)}</b></span>
            )}
            {cryptoWallet?.enabled && Number(cryptoWallet.totalUsd || 0) > 0 && (
              <span className="cx-chip">Wallet: <b style={{ color: '#6ee7b7' }}>${Number(cryptoWallet.totalUsd).toFixed(2)} ready</b></span>
            )}
          </div>
        )}

        {!checkoutFocused && (
          <div className="cx-tabs" role="tablist">
            {tabs.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={`cx-tab ${tab === k ? 'on' : ''}`}
                onClick={() => {
                  setTab(k);
                  if (k !== 'store') setPendingGuestPkg(null);
                  setMsg({ type: '', text: '' });
                  scrollBodyTop();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="cx-body" ref={bodyRef}>
          {msg.text && <div className={msg.type === 'ok' ? 'cx-ok' : 'cx-err'}>{msg.text}</div>}
          {booting ? <p>Loading…</p> : !user ? (
            tab === 'store' && !pendingGuestPkg && Array.isArray(loadedPackages) && loadedPackages.length > 0 ? (
              <GuestStorePreview
                packages={loadedPackages}
                firstPurchaseOffer={loadedFirstOffer}
                scBlocked={entertainmentOnly || !scGeoAllowed}
                onSelectPackage={(pkg) => {
                  setPendingGuestPkg(pkg);
                  flash('', '');
                  scrollBodyTop();
                }}
                onSignInClick={() => {
                  setTab('account');
                  flash('', '');
                  scrollBodyTop();
                }}
              />
            ) : (
              <>
                {tab === 'redeem' && canRedeemTab && (
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      marginBottom: 14,
                      background: 'linear-gradient(135deg, rgba(245,200,91,.18), rgba(30,17,56,.95))',
                      border: '1.5px solid rgba(245,200,91,.68)',
                      color: '#f7efd9',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ffe69b', fontWeight: 800, fontFamily: "var(--font-royal,'Cinzel',serif)", fontSize: '.95rem', marginBottom: 6 }}>
                      <Crown size={18} aria-hidden="true" />
                      <span>Welcome, Honored Founding Player!</span>
                    </div>
                    <p className="cx-note" style={{ margin: 0, color: '#f2e8d2' }}>
                      Congratulations on your win! As we celebrate our official launch on <b>December 30</b>, all
                      founding player winnings are personally prepared and issued by mail (with{' '}
                      <b>INSTANT CASHOUTS</b> targeted within 30 days). Sign in below to view our personal thank-you
                      letter and enter your mailing address.
                    </p>
                  </div>
                )}
                <AuthPanel
                  onAuthed={async () => {
                    await refresh();
                    setTab((tab === 'redeem' || initialTab === 'redeem') && canRedeemTab ? 'redeem' : 'store');
                    scrollBodyTop();
                  }}
                  flash={flash}
                  entertainmentOnly={entertainmentOnly}
                  blockedStates={blockedStates}
                  detectedState={geoStatus?.edgeState || null}
                  selectedPackage={pendingGuestPkg}
                  defaultMode={pendingGuestPkg ? 'register' : 'login'}
                  onBackToPacks={
                    Array.isArray(loadedPackages) && loadedPackages.length > 0
                      ? () => {
                          setPendingGuestPkg(null);
                          setTab('store');
                          flash('', '');
                          scrollBodyTop();
                        }
                      : null
                  }
                />
              </>
            )
          ) : tab === 'store' ? (
            <StorePanel
              user={user}
              flash={flash}
              refresh={refresh}
              entertainmentOnly={entertainmentOnly}
              setEntertainmentOnly={setEntertainmentOnly}
              blockedStates={blockedStates}
              geoStatus={geoStatus}
              initialPackages={loadedPackages}
              initialPackage={effectiveInitialPackage}
              initialIntentId={initialIntentId}
              onPurchaseSuccess={onPurchaseSuccess}
              onWalletUpdated={setCryptoWallet}
              onCheckoutFocusChange={setCheckoutFocused}
              scrollBodyTop={scrollBodyTop}
              onCloseModal={() => onClose?.()}
            />
          ) : tab === 'wallet' ? (
            <MyWalletPanel user={user} flash={flash} onWalletUpdated={setCryptoWallet} onGoToStore={() => setTab('store')} />
          ) : tab === 'redeem' && canRedeemTab ? (
            <RedeemPanel
              user={user}
              balance={balance}
              blockedStates={blockedStates}
              flash={flash}
              refresh={refresh}
              onOpenWallet={() => setTab('wallet')}
              onCloseModal={() => onClose?.()}
            />
          ) : tab === 'history' ? (
            <HistoryPanel entertainmentOnly={entertainmentOnly} />
          ) : (
            <AccountPanel
              user={user}
              flash={flash}
              refresh={refresh}
              entertainmentOnly={entertainmentOnly}
              scAllowed={scGeoAllowed}
              canClaimDaily={canClaimDaily}
              dailyReward={dailyReward}
              blockedStates={blockedStates}
            />
          )}
          <Readable as="p" className="cx-legal" label="the legal notice">
            {entertainmentOnly
              ? 'Gold Coins are virtual tokens for entertainment play only. They have no cash value, cannot be redeemed or exchanged for cash or prizes, and all purchases are final. 18+. Please play responsibly.'
              : 'NO PURCHASE NECESSARY. Gold Coins have no cash value. Sweeps Coins are promotional entries, are awarded free with Gold Coin purchases and via the free daily entry, and can only be redeemed after 1x play-through, identity verification and approval. Void where prohibited. 18+. Please play responsibly.'}
          </Readable>
        </div>
      </div>
      </div>
      <CoinBuyingGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        onStartBuying={() => {
          setGuideOpen(false);
          setTab('store');
          scrollBodyTop();
        }}
      />
    </div>
  );
}

function GuestStorePreview({ packages = [], firstPurchaseOffer = null, scBlocked = false, onSelectPackage, onSignInClick }) {
  const [showAll, setShowAll] = useState(false);
  const featured = useMemo(() => {
    const pickIds = ['pkg_starter', 'pkg_silver', 'pkg_gold'];
    const picked = pickIds.map((id) => packages.find((p) => p.id === id)).filter(Boolean);
    return picked.length === 3 ? picked : packages.slice(0, 3);
  }, [packages]);
  const extra = useMemo(() => {
    const ids = new Set(featured.map((p) => p.id));
    return packages.filter((p) => !ids.has(p.id));
  }, [packages, featured]);
  const visible = showAll ? packages : featured;
  const starterPkg = packages.find((p) => p.id === 'pkg_starter') || packages[0];
  const baseGcPerUsd = starterPkg && starterPkg.priceUsd > 0 ? starterPkg.gc / starterPkg.priceUsd : 0;

  return (
    <div>
      <CheckoutProgress currentStep={1} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <p className="cx-note" style={{ margin: 0 }}>
          Pick a coin pack below — we&apos;ll create your free wallet (or sign you in) in one quick step before checkout.
        </p>
        <button type="button" className="cx-link-back" style={{ padding: '4px 8px', border: '1px solid rgba(212,169,74,.38)', borderRadius: 8, color: '#ffd978' }} onClick={onSignInClick}>
          Already have an account? Sign in
        </button>
      </div>

      {firstPurchaseOffer?.eligible && (
        <button type="button" className="cx-welcome-hero" onClick={() => onSelectPackage(firstPurchaseOffer)}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div className="cx-pkg-art-wrap" style={{ width: 68, height: 68, margin: 0, flexShrink: 0, borderColor: '#ffd978' }}>
              <img src={resolvePackageImage(firstPurchaseOffer)} alt="Welcome Offer Gold Coins" className="cx-pkg-art" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="cx-pkg-pill" style={{ background: '#ffd978', color: '#140b24', borderColor: '#ffd978', marginBottom: 4 }}>
                {firstPurchaseOffer.badge || 'FIRST PURCHASE · 2X GOLD COINS'}
              </div>
              <div style={{ fontWeight: 800, color: '#fff6dc', fontSize: '1.02rem', lineHeight: 1.25 }}>
                <span className="cx-welcome-strike">{Number(firstPurchaseOffer.regularGc || 25000).toLocaleString()} GC</span>
                {Number(firstPurchaseOffer.gc || 50000).toLocaleString()} Gold Coins
              </div>
              {!scBlocked && Number(firstPurchaseOffer.sc || 0) > 0 && (
                <span className="cx-sc-pill" style={{ marginTop: 4 }}>
                  + {Number(firstPurchaseOffer.sc).toLocaleString()} FREE BONUS SC
                </span>
              )}
            </div>
          </div>
          <div style={{ flexShrink: 0, textAlign: 'right' }}>
            <div className="cx-welcome-strike" style={{ marginRight: 0 }}>${Number(firstPurchaseOffer.originalPriceUsd || 19.99).toFixed(2)}</div>
            <div className="cx-price" style={{ fontSize: '1.35rem' }}>${Number(firstPurchaseOffer.priceUsd).toFixed(2)}</div>
            <div style={{ fontSize: '.74rem', fontWeight: 800, color: '#ffd978', marginTop: 2 }}>Select Pack →</div>
          </div>
        </button>
      )}

      <div className="cx-pkg-grid">
        {visible.map((p) => {
          const title = singleWordPackageTitle(p);
          const artSrc = resolvePackageImage(p);
          const isPopular = p.id === 'pkg_silver';
          const extraGcPct = baseGcPerUsd > 0 && p.priceUsd > 0 ? Math.round((((p.gc / p.priceUsd) / baseGcPerUsd) - 1) * 100) : 0;
          const pillLabel = isPopular ? 'MOST POPULAR' : p.id === 'pkg_gold' ? 'BEST VALUE' : p.id === 'pkg_starter' ? 'QUICK PLAY' : extraGcPct >= 80 ? `+${extraGcPct}% EXTRA GC` : null;
          return (
            <button key={p.id} type="button" className={`cx-card cx-pkg-card ${isPopular ? 'popular' : ''}`} onClick={() => onSelectPackage(p)}>
              <div className="cx-pkg-art-wrap">
                <img src={artSrc} alt={`${title} Gold Coins`} className="cx-pkg-art" loading="lazy" />
              </div>
              <div className="cx-pkg-meta">
                {pillLabel && <span className="cx-pkg-pill" style={{ marginBottom: 4 }}>{pillLabel}</span>}
                <h4 className="cx-pkg-title">{title}</h4>
                <div className="cx-price">${p.priceUsd.toFixed(2)}</div>
                <div className="cx-gc-line">{p.gc.toLocaleString()} GC</div>
                {extraGcPct >= 20 && <div className="cx-gc-bonus">+{extraGcPct}% extra GC/dollar</div>}
                {!scBlocked && Number(p.sc || 0) > 0 && (
                  <span className="cx-sc-pill">+ {Number.isInteger(Number(p.sc)) ? Number(p.sc).toLocaleString() : fmtSc(p.sc)} FREE SC</span>
                )}
                <div className="cx-pkg-cta">Buy ${p.priceUsd.toFixed(2)} &rarr;</div>
              </div>
            </button>
          );
        })}
      </div>

      {extra.length > 0 && (
        <button type="button" className="cx-more-toggle" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show top 3 packs ▴' : `View all ${packages.length} packs (${extra.map((x) => `$${x.priceUsd.toFixed(2)}`).join(' · ')}) ▾`}
        </button>
      )}
    </div>
  );
}

function AuthPanel({
  onAuthed,
  flash,
  entertainmentOnly,
  blockedStates = DEFAULT_BLOCKED_STATES,
  detectedState = null,
  selectedPackage = null,
  defaultMode = 'login',
  onBackToPacks = null,
}) {
  const [mode, setMode] = useState(defaultMode); // 'login' | 'register' | 'google_complete'
  const [f, setF] = useState(() => {
    const upper = detectedState ? String(detectedState).trim().toUpperCase() : '';
    return { email: '', password: '', dob: '', state: US_STATES.includes(upper) ? upper : '', agree: false, remember: true };
  });
  const [showPassword, setShowPassword] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [stateRestricted, setStateRestricted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleSignup, setGoogleSignup] = useState(null);
  const [linkTicket, setLinkTicket] = useState(null);
  const [googleResetKey, setGoogleResetKey] = useState(0);
  const stateSelectRef = useRef(null);

  useEffect(() => {
    let live = true;
    getPasskeyCapabilities().then((caps) => {
      if (live) setPasskeySupported(Boolean(caps?.available));
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const upper = detectedState ? String(detectedState).trim().toUpperCase() : '';
    if (upper && US_STATES.includes(upper)) {
      setF((prev) => (prev.state ? prev : { ...prev, state: upper }));
    }
  }, [detectedState]);

  const set = (k) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((prev) => ({ ...prev, [k]: val }));
    if (k === 'state') {
      const blocked = blockedStates.includes(String(val).toUpperCase());
      setStateRestricted(blocked);
      if (!blocked) flash('', '');
    }
  };
  const onPasskeyClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await authenticateWithPasskeyButton({});
      if (!result?.cancelled) {
        flash('', '');
        await onAuthed();
      }
    } catch (err) {
      flash('err', err instanceof ApiError ? err.message : 'No saved passkey found yet. Use Google or email below.');
    } finally {
      setBusy(false);
    }
  };
  const onGoogleCredential = async (credential) => {
    setBusy(true);
    try {
      const res = await api.googleSignIn({ credential, remember: f.remember });
      if (res.needsProfile) {
        setGoogleSignup({ ticket: res.signupTicket, email: res.profile?.email || '' });
        setMode('google_complete');
        flash('ok', 'Google verified your email. Confirm your date of birth and US state below to continue to checkout.');
        return;
      }
      if (res.needsLink) {
        setLinkTicket(res.linkTicket);
        setF((prev) => ({ ...prev, email: res.email || prev.email, password: '' }));
        setMode('login');
        flash('ok', `An account already exists for ${res.email}. Enter its password once to link Google.`);
        return;
      }
      flash('', '');
      await onAuthed();
    } catch (err) {
      flash('err', errText(err));
    } finally {
      setBusy(false);
      setGoogleResetKey((k) => k + 1);
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'register' || mode === 'google_complete') {
        if (!f.agree) {
          throw new ApiError(
            400,
            'TERMS',
            entertainmentOnly
              ? 'Please confirm you are of legal age and accept the Terms and Privacy Policy.'
              : 'Please confirm you are of legal age and accept the Terms and Sweepstakes Rules.'
          );
        }
      }
      if (mode === 'google_complete') {
        await api.googleComplete({ signupTicket: googleSignup?.ticket, dob: f.dob, state: f.state, acceptTerms: true, remember: f.remember });
      } else if (mode === 'register') {
        await api.register({ email: f.email, password: f.password, dob: f.dob, state: f.state, remember: f.remember });
      } else {
        await api.login({ email: f.email, password: f.password, remember: f.remember, ...(linkTicket ? { linkTicket } : {}) });
        setLinkTicket(null);
      }
      setStateRestricted(false);
      flash('', '');
      await onAuthed();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTRICTED_JURISDICTION') {
        setStateRestricted(true);
        flash('err', `${f.state || 'That state'} is not currently eligible. Please pick a different state below.`);
        setTimeout(() => stateSelectRef.current?.focus(), 0);
      } else if (err instanceof ApiError && err.code === 'SIGNUP_TICKET_INVALID') {
        setMode('login');
        setGoogleSignup(null);
        flash('err', errText(err));
      } else {
        flash('err', errText(err));
      }
    } finally { setBusy(false); }
  };
  const isSelectedBlocked = stateRestricted || (Boolean(f.state) && blockedStates.includes(f.state));
  const needsProfile = mode === 'register' || mode === 'google_complete';
  return (
    <form onSubmit={submit} style={{ maxWidth: 480, margin: '0 auto' }}>
      {onBackToPacks && (
        <button type="button" className="cx-link-back" style={{ marginBottom: 8 }} onClick={onBackToPacks}>
          <ArrowLeft size={15} /> Back to coin packs
        </button>
      )}
      {selectedPackage && (
        <div className="cx-order-pill-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <img src={resolvePackageImage(selectedPackage)} alt="" style={{ width: 42, height: 42, borderRadius: 9, objectFit: 'cover', border: '1px solid rgba(255,217,120,.5)' }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, color: '#ffd978', fontSize: '.9rem' }}>{singleWordPackageTitle(selectedPackage)} Pack · ${Number(selectedPackage.priceUsd).toFixed(2)}</div>
              <div style={{ fontSize: '.78rem', color: '#fff6dc' }}>
                {Number(selectedPackage.gc || selectedPackage.goldCoins || 0).toLocaleString()} GC
                {!entertainmentOnly && Number(selectedPackage.sc || selectedPackage.freeSweepsCoins || 0) > 0
                  ? ` + ${Number(selectedPackage.sc || selectedPackage.freeSweepsCoins)} FREE SC`
                  : ''}
              </div>
            </div>
          </div>
          <span className="cx-pkg-pill" style={{ marginBottom: 0 }}>SAVED</span>
        </div>
      )}

      {mode !== 'google_complete' ? (
        <div className="cx-auth-tabs" role="tablist" aria-label="Account sign in or create">
          <button type="button" role="tab" aria-selected={mode === 'register'} className={`cx-auth-tab ${mode === 'register' ? 'on' : ''}`} onClick={() => { setGoogleSignup(null); setMode('register'); flash('', ''); }}>
            Create Free Account
          </button>
          <button type="button" role="tab" aria-selected={mode === 'login'} className={`cx-auth-tab ${mode === 'login' ? 'on' : ''}`} onClick={() => { setGoogleSignup(null); setMode('login'); flash('', ''); }}>
            Sign In
          </button>
        </div>
      ) : (
        <h3 style={{ color: '#ffd978', marginTop: 0 }}>One last step to finish Google sign-up</h3>
      )}

      {mode !== 'google_complete' && (
        <>
          <GoogleSignInButton resetKey={googleResetKey} text={mode === 'register' ? 'signup_with' : 'continue_with'} onCredential={onGoogleCredential} divider={!passkeySupported || mode === 'register'} dividerLabel={mode === 'register' ? 'or sign up with email' : 'or use email'} />
          {passkeySupported && mode === 'login' && (
            <button type="button" className="cx-passkey-btn" disabled={busy} onClick={onPasskeyClick}>
              <KeyRound size={17} aria-hidden="true" />
              <span>Sign in with Passkey (Face ID / Touch ID)</span>
            </button>
          )}
        </>
      )}

      {mode === 'google_complete' ? (
        <p className="cx-note">Google account verified: <b>{googleSignup?.email}</b></p>
      ) : (
        <>
          <div className="cx-row">
            <div className="cx-field-group">
              <label className="cx-field-lbl" htmlFor="cx-auth-email">Email address</label>
              <input id="cx-auth-email" className="cx-in" type="email" inputMode="email" placeholder="you@example.com" autoComplete="email" value={f.email} onChange={set('email')} required />
            </div>
          </div>
          <div className="cx-row">
            <div className="cx-field-group">
              <label className="cx-field-lbl" htmlFor="cx-auth-pw">{mode === 'register' ? 'Create password (at least 10 characters)' : 'Password'}</label>
              <div className="cx-pw-wrap">
                <input
                  id="cx-auth-pw"
                  className="cx-in"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={mode === 'register' ? '10+ characters' : 'Enter your password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={mode === 'register' ? 10 : 1}
                  value={f.password}
                  onChange={set('password')}
                  required
                />
                <button type="button" className="cx-pw-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {needsProfile && (
        <>
          <div className="cx-row">
            <div className="cx-field-group">
              <label className="cx-field-lbl" htmlFor="cx-auth-dob">Date of birth (18+ required)</label>
              <input id="cx-auth-dob" className="cx-in" type="date" autoComplete="bday" value={f.dob} onChange={set('dob')} required />
            </div>
            <div className="cx-field-group">
              <label className="cx-field-lbl" htmlFor="cx-auth-state">
                US State {detectedState && f.state === String(detectedState).toUpperCase() ? '(Auto-detected)' : ''}
              </label>
              <select
                id="cx-auth-state"
                ref={stateSelectRef}
                className="cx-sel"
                autoComplete="address-level1"
                value={f.state}
                onChange={set('state')}
                style={isSelectedBlocked ? { borderColor: '#f59e0b' } : undefined}
                required
              >
                <option value="">Select your US state</option>
                {US_STATES.map((s) => (
                  <option key={s} value={s}>
                    {blockedStates.includes(s) ? `${s} (GC Free Play Only · SC Restricted)` : s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {isSelectedBlocked && (
            <div className="cx-note" style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: 'rgba(217, 155, 38, 0.14)', border: '1px solid rgba(240, 200, 105, 0.35)', color: '#fde68a' }}>
              <b>{f.state}</b> restricts Sweeps Coin (SC) purchases and redemptions. You can still register for free <b>Social Gold Coins (GC)</b> gameplay.
            </div>
          )}
          <label className="cx-note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 10 }}>
            <input type="checkbox" checked={f.agree} onChange={set('agree')} style={{ width: 22, height: 22, flexShrink: 0 }} />
            <span>
              {entertainmentOnly
                ? 'I am at least 18, I live in the state selected, and I accept the Terms of Service and Privacy Policy.'
                : 'I am at least 18, I live in the state selected, and I accept the Terms, Privacy Policy and Sweepstakes Official Rules.'}
            </span>
          </label>
        </>
      )}
      <label className="cx-note" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
        <input type="checkbox" checked={f.remember} onChange={set('remember')} style={{ width: 22, height: 22, flexShrink: 0 }} />
        <span>Keep me signed in on this device</span>
      </label>
      <div className="cx-row" style={{ marginTop: 14 }}>
        <button className="cx-btn cx-btn-glow" style={{ width: '100%' }} disabled={busy}>
          {busy
            ? 'Please wait…'
            : mode === 'login'
            ? (linkTicket ? 'Sign in & link Google' : selectedPackage ? 'Sign In & Continue to Payment →' : 'Sign In')
            : mode === 'google_complete'
            ? (selectedPackage ? 'Finish & Continue to Payment →' : 'Finish & Play')
            : (selectedPackage ? 'Create Account & Continue to Payment →' : 'Create Free Account')}
        </button>
      </div>
    </form>
  );
}

function CheckoutProgress({ currentStep, completed = false }) {
  const labels = ['1. Pick Pack', '2. Express Checkout', '3. Delivered'];
  return (
    <div className="cx-stepper" aria-label={completed ? 'Checkout complete' : `Checkout step ${currentStep} of 3`}>
      {labels.map((lbl, idx) => {
        const stepNum = idx + 1;
        const state = completed || stepNum < currentStep ? 'done' : stepNum === currentStep ? 'active' : '';
        return (
          <div key={lbl} className={`cx-step-seg ${state}`}>
            <div className="cx-step-bar" />
            <span className="cx-step-lbl">{lbl}</span>
          </div>
        );
      })}
    </div>
  );
}

function StorePanel({
  user,
  flash,
  refresh,
  entertainmentOnly,
  setEntertainmentOnly,
  blockedStates = DEFAULT_BLOCKED_STATES,
  geoStatus = null,
  initialPackages = null,
  initialPackage,
  initialIntentId,
  onPurchaseSuccess,
  onWalletUpdated,
  onCheckoutFocusChange,
  scrollBodyTop,
  onCloseModal,
}) {
  const [packages, setPackages] = useState(() => (Array.isArray(initialPackages) ? initialPackages : []));
  const [firstPurchaseOffer, setFirstPurchaseOffer] = useState(null);
  const [declineRecovery, setDeclineRecovery] = useState(null); // { reason } when card/payment declines
  const [methods, setMethods] = useState({ providers: [], crypto: [], expressCheckout: null });
  const [savedCards, setSavedCards] = useState([]);
  const [wallet, setWallet] = useState(null);
  const [walletLoadError, setWalletLoadError] = useState('');
  const [rampOpts, setRampOpts] = useState(null);
  const [selectedCoin, setSelectedCoin] = useState('usdc_base');
  const [coinQuote, setCoinQuote] = useState(null);
  const [autoBuyScreen, setAutoBuyScreen] = useState(null); // { asset, shortfallUsd, recommendedUsd, pkg, order, paymentMethod }
  const [sel, setSel] = useState(null);
  // Cohesive 2-stage embedded checkout flow:
  // 1 = Coin Store Grid (+ First-Purchase Offer) | 2 = Unified 1-Screen Express Checkout | 3 = Active Payment / Delivered
  const [step, setStep] = useState(() => (initialPackage?.id ? 2 : 1));
  const [selectedChoice, setSelectedChoice] = useState(null); // { kind: 'wallet' | 'moonpay' | 'direct', id, label, sub, chargeUsd, option? }
  const [completedPayment, setCompletedPayment] = useState(null);
  const [showAllPackages, setShowAllPackages] = useState(false);
  const [showMoreCrypto, setShowMoreCrypto] = useState(false);
  const [method, setMethod] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [needsStateChange, setNeedsStateChange] = useState(false);
  const [newState, setNewState] = useState('');
  const [stateSaving, setStateSaving] = useState(false);
  const [active, setActive] = useState(null); // { intent, clientAction }
  const [status, setStatus] = useState(null);
  const [providerStatus, setProviderStatus] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [nowTs, setNowTs] = useState(() => Date.now());
  const poll = useRef(null);
  const pollCountRef = useRef(0);
  const creditedRef = useRef(new Set());

  // Notify CashierModal to hide competing tabs whenever the player is past Step 1
  const inFocusedCheckout = Boolean(completedPayment || active || autoBuyScreen || step > 1);
  useEffect(() => {
    onCheckoutFocusChange?.(inFocusedCheckout);
    return () => onCheckoutFocusChange?.(false);
  }, [inFocusedCheckout, onCheckoutFocusChange]);

  // Auto-scroll to top on every single checkout page transition
  useEffect(() => {
    scrollBodyTop?.();
  }, [step, active, autoBuyScreen, completedPayment, scrollBodyTop]);

  // Step-by-step Android/Browser Back navigation through Checkout screens:
  // BuyCryptoDrawer -> Step 3 (Active Payment / Completed) -> Step 2 (Express Checkout) -> Step 1 (Coin Store Grid)
  useEffect(() => {
    return registerBackHandler('cashier-store-step', 112, () => {
      if (autoBuyScreen) {
        setAutoBuyScreen(null);
        setStep(2);
        return true;
      }
      if (completedPayment) {
        setCompletedPayment(null);
        setActive(null);
        setStatus(null);
        setProviderStatus(null);
        setStep(1);
        return true;
      }
      if (active || step === 3) {
        if (poll.current) clearInterval(poll.current);
        setActive(null);
        setStatus(null);
        setProviderStatus(null);
        setStep(2);
        return true;
      }
      if (step === 2) {
        setDeclineRecovery(null);
        setCheckoutError('');
        setStep(1);
        return true;
      }
      return false;
    });
  }, [autoBuyScreen, completedPayment, active, step]);

  const handleSucceeded = useCallback((payment) => {
    if (!payment || creditedRef.current.has(payment.id)) return;
    creditedRef.current.add(payment.id);
    const creditedSc = Number(payment.sc || 0);
    setCompletedPayment({
      id: payment.id,
      gc: Number(payment.gc || 0),
      sc: creditedSc,
      amountUsd: Number(payment.amountUsd || 0),
    });
    setFirstPurchaseOffer((cur) => (cur ? { ...cur, eligible: false } : cur));
    setDeclineRecovery(null);
    setActive(null);
    setAutoBuyScreen(null);
    flash('', '');
    refresh();
    onPurchaseSuccess?.({
      goldCoins: payment.gc,
      sweepsCoins: creditedSc,
      amountUsd: payment.amountUsd,
      packageId: payment.packageId,
      intentId: payment.id,
    });
  }, [flash, onPurchaseSuccess, refresh]);

  const syncPaymentStatus = useCallback(async (id, { manual = false } = {}) => {
    if (!id) return;
    if (manual) setSyncing(true);
    try {
      const d = await api.syncPayment(id);
      if (d?.providerStatus) setProviderStatus(d.providerStatus);
      if (d?.intent) {
        setStatus(d.intent);
        if (['succeeded', 'failed', 'expired', 'refunded', 'disputed', 'review'].includes(d.intent.status)) {
          clearInterval(poll.current);
          if (d.intent.status === 'succeeded') handleSucceeded(d.intent);
        } else if (manual) {
          const niceStatus = d.providerStatus
            ? `Current network status: ${String(d.providerStatus).replace(/_/g, ' ')}. Coins credit automatically as soon as confirmation completes.`
            : 'Still waiting for verified payment confirmation. Coins credit automatically once confirmed.';
          flash('ok', niceStatus);
        }
      }
    } catch (e) {
      if (manual) flash('err', errText(e));
    } finally {
      if (manual) setSyncing(false);
    }
  }, [flash, handleSucceeded]);

  const pollNow = useCallback(async (id, provider = null) => {
    try {
      pollCountRef.current += 1;
      if ((provider === 'nowpayments' && pollCountRef.current % 3 === 0) || (provider === 'stripe' && pollCountRef.current % 2 === 0)) {
        await syncPaymentStatus(id, { manual: false });
        return;
      }
      const d = await api.payment(id);
      setStatus(d.payment);
      if (['succeeded', 'failed', 'expired', 'refunded', 'disputed', 'review'].includes(d.payment.status)) {
        clearInterval(poll.current);
        if (d.payment.status === 'succeeded') handleSucceeded(d.payment);
      }
    } catch { /* transient */ }
  }, [handleSucceeded, syncPaymentStatus]);

  const startPolling = useCallback((id, intervalMs = 6000, provider = null) => {
    clearInterval(poll.current);
    pollCountRef.current = 0;
    poll.current = setInterval(() => { pollNow(id, provider); }, intervalMs);
  }, [pollNow]);

  useEffect(() => {
    if (Array.isArray(initialPackages) && initialPackages.length > 0) {
      setPackages(initialPackages);
    }
    api.packages()
      .then((d) => {
        if (Array.isArray(d.packages) && d.packages.length > 0) setPackages(d.packages);
        if (d.firstPurchaseOffer) setFirstPurchaseOffer(d.firstPurchaseOffer);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
      })
      .catch((e) => {
        if (!Array.isArray(initialPackages) || initialPackages.length === 0) flash('err', errText(e));
      });
    api.methods()
      .then((d) => {
        setMethods(d);
        if (typeof d.entertainmentOnly === 'boolean') setEntertainmentOnly(d.entertainmentOnly);
      })
      .catch(() => {});
    Promise.all([
      api.cryptoWallet().then((res) => ({ ok: true, wallet: res?.wallet || null })).catch((err) => ({ ok: false, wallet: null, error: errText(err) })),
      api.onRampOptions().catch(() => ({ options: null })),
      api.onRampOrders().catch(() => ({ orders: [] })),
      api.savedCards().catch(() => ({ cards: [] })),
    ]).then(async ([w, r, onr, sc]) => {
      if (Array.isArray(sc?.cards)) setSavedCards(sc.cards);
      if (r?.options) setRampOpts(r.options);
      if (!w?.ok && r?.options?.onRampEnabled) {
        setWalletLoadError(w?.error || 'Could not initialize card wallet rail. Tap retry below.');
      } else {
        setWalletLoadError('');
      }
      let walletData = w?.wallet || null;
      const pendingMp = (onr?.orders || []).filter((o) => o.provider === 'moonpay' && o.status !== 'completed' && o.status !== 'failed').slice(0, 3);
      if (pendingMp.length > 0) {
        const results = await Promise.all(pendingMp.map((o) => api.syncOnRampOrder(o.id).catch(() => null)));
        if (results.some((s) => s?.order?.status === 'completed')) {
          const w2 = await api.cryptoWallet().catch(() => null);
          if (w2?.wallet) walletData = w2.wallet;
          flash('ok', 'MoonPay funds arrived in your Casino Wallet! Select Casino Wallet below to finish getting your coins.');
        }
      }
      if (walletData) {
        setWallet(walletData);
        onWalletUpdated?.(walletData);
        if (walletData.preferredAsset) setSelectedCoin(walletData.preferredAsset);
      }
    });
    return () => clearInterval(poll.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (Array.isArray(initialPackages) && initialPackages.length > 0) {
      setPackages(initialPackages);
    }
  }, [initialPackages]);

  useEffect(() => {
    if (packages.length === 0) return;
    if (initialPackage?.id) {
      const match =
        packages.find((p) => p.id === initialPackage.id) ||
        packages.find((p) => Math.round(Number(p.priceUsd) * 100) === Math.round(Number(initialPackage.priceUsd) * 100));
      if (match) {
        setSel(match);
        setStep(2);
        return;
      }
    }
    setSel((cur) => cur || packages.find((p) => p.id === 'pkg_silver') || packages[0]);
  }, [initialPackage, packages]);

  useEffect(() => {
    if (!initialIntentId) return;
    let alive = true;
    api.payment(initialIntentId)
      .then((d) => {
        if (!alive || !d?.payment) return;
        const isStripe = d.payment.provider === 'stripe';
        setActive({ intent: d.payment, clientAction: { type: isStripe ? 'stripe_return' : d.payment.provider } });
        setStatus(d.payment);
        if (d.payment.status === 'succeeded') {
          handleSucceeded(d.payment);
        } else if (d.payment.status === 'pending') {
          if (isStripe) syncPaymentStatus(d.payment.id, { manual: false });
          startPolling(d.payment.id, isStripe ? 3000 : 6000, d.payment.provider);
        }
      })
      .catch((e) => { if (alive) flash('err', errText(e)); });
    return () => { alive = false; };
  }, [initialIntentId, handleSucceeded, startPolling]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || active.clientAction?.type !== 'nowpayments' || status?.status !== 'pending') return;
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, status?.status]);

  const copyText = (val, key) => {
    navigator.clipboard?.writeText(String(val)).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
  };

  const options = useMemo(() => {
    const out = [];
    // Rank fast, low-minimum networks first so small packs ($4.99/$9.99) never default to high-min BTC/ETH.
    const NP_PRIORITY = { usdcbase: 1, sol: 2, usdcsol: 3, usdtmatic: 4, usdttrc20: 5, usdtsol: 6, usdtbsc: 7, btc: 8, eth: 9, usdterc20: 10 };
    const HIGH_MIN_COINS = new Set(['btc', 'eth', 'usdterc20']);
    const ST_META = {
      payment_element: {
        label: 'Card, Apple Pay, Google Pay & Cash App',
        subtitle: 'Visa · Mastercard · Apple Pay · Google Pay · Cash App · Instant',
        icon: null,
        iconType: 'card',
        priority: 0,
      },
      cashapp: {
        label: 'Cash App Pay (Stripe)',
        subtitle: 'Instant Cash App QR / App Approval · Exact price',
        icon: '/assets/crypto/cashapp.svg',
        priority: 1,
      },
    };
    const SQ_META = {
      cashapp: {
        label: 'Cash App Pay',
        subtitle: 'Pay directly with Cash App · Instant · Exact price',
        icon: '/assets/crypto/cashapp.svg',
        priority: 0,
      },
      card: {
        label: 'Debit / Credit Card (Square)',
        subtitle: 'Visa & Mastercard · Exact price · Instant',
        icon: null,
        iconType: 'card',
        priority: 1,
      },
      applepay: {
        label: 'Apple Pay (Square)',
        subtitle: '1-Tap Apple Pay · Exact price',
        icon: null,
        iconType: 'phone',
        priority: 2,
      },
      googlepay: {
        label: 'Google Pay (Square)',
        subtitle: '1-Tap Google Pay · Exact price',
        icon: null,
        iconType: 'phone',
        priority: 3,
      },
    };
    const hasStripeProvider = (methods.providers || []).some((p) => p.provider === 'stripe');
    for (const p of methods.providers || []) {
      if (p.provider === 'crypto' || p.provider === 'nmi') continue;
      if (p.provider === 'stripe') {
        // Expose one unified Stripe Checkout Form option (Card, Apple Pay, Google Pay, Cash App Pay & Link)
        // so players are not confused by redundant payment buttons.
        const primaryMethod = (p.methods || []).includes('payment_element') ? 'payment_element' : p.methods?.[0];
        if (primaryMethod) {
          const sm = ST_META[primaryMethod] || {
            label: 'Card, Apple Pay, Google Pay & Cash App',
            subtitle: 'Exact price · Instant Checkout',
            icon: null,
            iconType: 'card',
          };
          out.push({
            key: `stripe:${primaryMethod}`,
            provider: 'stripe',
            method: primaryMethod,
            label: sm.label,
            subtitle: sm.subtitle,
            icon: sm.icon,
            iconType: sm.iconType || null,
            highMin: false,
            isStripe: true,
          });
        }
        continue;
      }
      if (p.provider === 'square') {
        // Never show both Stripe and Square simultaneously to avoid checkout confusion.
        if (hasStripeProvider) continue;
        const sqMethods = [...(p.methods || [])].sort(
          (a, b) => (SQ_META[a]?.priority ?? 10) - (SQ_META[b]?.priority ?? 10)
        );
        for (const m of sqMethods) {
          const sm = SQ_META[m] || {
            label: `${p.label} (${m})`,
            subtitle: 'Exact price · Instant Checkout',
            icon: null,
            iconType: 'card',
          };
          out.push({
            key: `square:${m}`,
            provider: 'square',
            method: m,
            label: sm.label,
            subtitle: sm.subtitle,
            icon: sm.icon,
            iconType: sm.iconType || null,
            highMin: false,
            isSquare: true,
          });
        }
        continue;
      }
      const sortedMethods = [...(p.methods || [])].sort(
        (a, b) => (NP_PRIORITY[a] ?? 50) - (NP_PRIORITY[b] ?? 50)
      );
      for (const m of sortedMethods) {
        const meta = p.methodMeta?.[m];
        const isHighMin = p.provider === 'nowpayments' && HIGH_MIN_COINS.has(m);
        const label =
          p.provider === 'nowpayments'
            ? m === 'btc'
              ? 'Bitcoin (BTC · Cash App / Wallet)'
              : (meta?.label || m.toUpperCase())
            : p.label;
        const subtitle =
          p.provider === 'nowpayments'
            ? m === 'btc'
              ? 'On-chain BTC (Cash App BTC or wallet) · ~$15+ min · 10–30 min'
              : m === 'eth' || m === 'usdterc20'
              ? `${meta?.networkLabel || 'Ethereum'} · ~$15+ network min`
              : ['usdcbase', 'sol', 'usdcsol', 'usdttrc20', 'usdtmatic', 'usdtsol'].includes(m)
              ? `${meta?.networkLabel || 'Crypto'} · Fast (~1 min) · Low min`
              : `${meta?.networkLabel || 'Crypto'} · Fast`
            : 'Exact price · Instant Checkout';
        const icon = resolveMethodIcon(p.provider, m, meta?.icon);
        out.push({ key: `${p.provider}:${m}`, provider: p.provider, method: m, label, subtitle, icon, highMin: isHighMin });
      }
    }
    for (const c of methods.crypto || []) {
      for (const t of c.tokens) {
        const tokenKey = `${String(t).toLowerCase()}${c.network === 'base' ? 'base' : c.network === 'polygon' ? 'matic' : c.network === 'ethereum' ? 'erc20' : ''}`;
        out.push({
          key: `crypto:${c.network}:${t}`,
          provider: 'crypto',
          method: t.toLowerCase(),
          network: c.network,
          token: t,
          label: `${t} (${c.label})`,
          subtitle: `Direct On-Chain · ${c.label}`,
          icon: resolveMethodIcon('crypto', tokenKey, null),
          highMin: c.network === 'ethereum',
        });
      }
    }
    return out;
  }, [methods]);

  useEffect(() => {
    if (options.length === 0) return;
    if (method && options.some((o) => o.key === method)) return;
    const preferred =
      options.find((o) => o.key === 'nowpayments:usdcbase') ||
      options.find((o) => o.key === 'nowpayments:sol') ||
      options.find((o) => !o.highMin) ||
      options[0];
    if (preferred) setMethod(preferred.key);
  }, [method, options]);

  const confirm = async (overrideOption = null) => {
    const o = overrideOption?.provider ? overrideOption : options.find((x) => x.key === method);
    if (!sel || !o) return;
    if (overrideOption?.key) setMethod(overrideOption.key);
    setBusy(true);
    setBusyAction(o.key);
    setCheckoutError('');
    try {
      const d = await api.createPayment({ packageId: sel.id, provider: o.provider, method: o.method, network: o.network, token: o.token });
      setActive(d);
      setStatus(d.intent);
      setProviderStatus(d.clientAction?.status || null);
      setNeedsStateChange(false);
      setCheckoutError('');
      startPolling(d.intent.id, o.provider === 'stripe' ? 3000 : o.provider === 'square' ? 4000 : 6000, o.provider);
      flash('', '');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') {
        setNeedsStateChange(true);
      }
      const message = errText(e);
      setCheckoutError(message);
      flash('err', message);
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  };

  const userStateBlocked = Boolean(user?.state && blockedStates.includes(String(user.state).toUpperCase()));
  const geoRestricted = Boolean(geoStatus && geoStatus.scAllowed === false && geoStatus.reason !== 'ACCOUNT_STATE_RESTRICTED');
  const scBlocked = entertainmentOnly || geoRestricted || userStateBlocked;
  const showStatePicker = Boolean((needsStateChange || userStateBlocked) && !geoRestricted);
  const eligibleStates = useMemo(
    () => US_STATES.filter((s) => !blockedStates.includes(s)),
    [blockedStates]
  );

  const handleSaveNewState = async () => {
    if (!newState) return;
    setStateSaving(true);
    try {
      await api.updateState(newState);
      setNeedsStateChange(false);
      setNewState('');
      await refresh();
      flash('ok', `State updated to ${newState}. You can continue checkout now.`);
    } catch (e) {
      flash('err', errText(e));
    } finally {
      setStateSaving(false);
    }
  };

  const refreshWalletQuote = useCallback(async (pkgObj, coinId) => {
    if (!pkgObj || !wallet?.enabled) return null;
    try {
      const d = await api.quoteWalletCheckout({ packageId: pkgObj.id, asset: coinId });
      setCoinQuote(d.quote);
      return d.quote;
    } catch {
      setCoinQuote(null);
      return null;
    }
  }, [wallet?.enabled]);

  useEffect(() => {
    if (sel && wallet?.enabled) {
      refreshWalletQuote(sel, selectedCoin);
    }
  }, [sel, selectedCoin, wallet?.enabled, refreshWalletQuote]);

  const featuredPackages = useMemo(() => {
    const pickIds = ['pkg_starter', 'pkg_silver', 'pkg_gold'];
    const picked = pickIds.map((id) => packages.find((p) => p.id === id)).filter(Boolean);
    return picked.length === 3 ? picked : packages.slice(0, 3);
  }, [packages]);

  const extraPackages = useMemo(() => {
    const featIds = new Set(featuredPackages.map((p) => p.id));
    return packages.filter((p) => !featIds.has(p.id));
  }, [packages, featuredPackages]);

  const visiblePackages = showAllPackages ? packages : featuredPackages;

  const canWalletPay = Boolean(wallet?.enabled && coinQuote?.hasSufficientBalance);
  const canMoonPay = Boolean(wallet?.enabled && rampOpts?.onRampEnabled);
  const canDirectPay = options.length > 0;

  // Build unified selectable payment choices for Step 2 so the user picks ONE and clicks Review Order
  const minMoonPay = Number(rampOpts?.minUsd || 20);
  const moonPayTargetUsd = sel ? (coinQuote?.recommendedTopUpUsd || Math.max(minMoonPay, Math.ceil(sel.priceUsd))) : minMoonPay;
  const isUnderCardMin = Boolean(sel && sel.priceUsd < minMoonPay - 0.05);
  const leftoverUsd = sel ? Math.max(0, moonPayTargetUsd - sel.priceUsd) : 0;

  const paymentChoices = useMemo(() => {
    if (!sel) return { primary: [], extra: [] };
    const list = [];
    if (canWalletPay) {
      const activeWalletBal = (wallet?.balances || []).find((b) => b.id === selectedCoin);
      list.push({
        key: 'wallet:instant',
        kind: 'wallet',
        label: 'Casino Wallet Balance (Instant 1-Tap)',
        sub: `$${Number(activeWalletBal?.usdValue || wallet?.totalUsd || 0).toFixed(2)} ready · Pays exact $${sel.priceUsd.toFixed(2)}`,
        chargeUsd: sel.priceUsd,
        extraWalletCredit: 0,
        badge: 'FASTEST',
        iconType: 'zap',
      });
    }

    const supportedMpMethods = rampOpts?.providers?.[0]?.paymentMethods || ['apple_pay', 'google_pay', 'debit_card', 'bank_ach'];
    const hasTopExpressBar = Boolean(
      methods?.expressCheckout?.enabled ||
      (canMoonPay && (supportedMpMethods.includes('apple_pay') || supportedMpMethods.includes('google_pay')))
    );
    const mpCatalog = [
      { id: 'apple_pay',  label: 'Apple Pay',           subBase: 'Fastest on iPhone',    iconType: 'phone' },
      { id: 'google_pay', label: 'Google Pay',          subBase: '1-Tap on Android',     iconType: 'phone' },
      { id: 'debit_card', label: 'Debit / Credit Card', subBase: 'Visa & Mastercard',    iconType: 'card' },
      { id: 'bank_ach',   label: 'Bank Transfer',       subBase: 'US Bank · Lowest fee', iconType: 'bank' },
    ].filter((m) => {
      if (!supportedMpMethods.includes(m.id)) return false;
      if (hasTopExpressBar && (m.id === 'apple_pay' || m.id === 'google_pay')) return false;
      return true;
    });

    const mpSandbox = rampOpts?.moonpaySdk?.environment === 'sandbox';
    const mpChoices = canMoonPay
      ? mpCatalog.map((m) => ({
          key: `moonpay:${m.id}`,
          kind: 'moonpay',
          paymentMethod: m.id,
          label: m.label,
          sandbox: mpSandbox,
          sub: isUnderCardMin
            ? `${m.subBase} · $${moonPayTargetUsd.toFixed(2)} min top-up ($${leftoverUsd.toFixed(2)} saved in Wallet)`
            : `${m.subBase} · $${moonPayTargetUsd.toFixed(2)} via ${rampOpts?.providers?.[0]?.label || 'MoonPay'}`,
          chargeUsd: moonPayTargetUsd,
          extraWalletCredit: leftoverUsd,
          badge: mpSandbox ? 'TEST MODE' : m.id === 'debit_card' ? 'POPULAR' : null,
          iconType: m.iconType,
        }))
      : [];

    const isSmallPackForHighMin = Number(sel.priceUsd || 0) < 18;
    const directChoices = canDirectPay
      ? options.map((o) => ({
          key: `direct:${o.key}`,
          kind: 'direct',
          option: o,
          label: o.label,
          sub: (o.isStripe || o.isSquare) ? `${o.subtitle} · $${sel.priceUsd.toFixed(2)}` : `${o.subtitle} · Exact $${sel.priceUsd.toFixed(2)}`,
          chargeUsd: sel.priceUsd,
          extraWalletCredit: 0,
          badge: o.key === 'stripe:payment_element' ? 'RECOMMENDED' : (o.key === 'stripe:cashapp' || o.key === 'square:cashapp') ? 'INSTANT' : !o.highMin && isUnderCardMin ? 'EXACT PRICE' : null,
          iconUrl: o.icon,
          iconType: o.iconType || undefined,
          deferToExtra: Boolean(isSmallPackForHighMin && o.highMin),
        }))
      : [];

    const stripeChoices = directChoices.filter((c) => c.option?.isStripe);
    const squareChoices = stripeChoices.length > 0 ? [] : directChoices.filter((c) => c.option?.isSquare);
    const fiatChoices = stripeChoices.length > 0 ? stripeChoices : squareChoices;
    const nonFiatDirect = directChoices.filter((c) => !c.option?.isSquare && !c.option?.isStripe);
    const primaryDirect = nonFiatDirect.filter((c) => !c.deferToExtra);
    const deferredDirect = nonFiatDirect.filter((c) => c.deferToExtra);

    // Keep checkout uncluttered: when Stripe or Square is active, show ONE primary fiat rail + 1 fast crypto rail,
    // tucking extra crypto coins under "More crypto options" and hiding redundant MoonPay card/bank duplicates.
    const visibleMpChoices = fiatChoices.length > 0 ? [] : mpChoices;
    const maxPrimaryCrypto = fiatChoices.length > 0 ? 1 : (isUnderCardMin ? 2 : 3);
    const ordered = [...list, ...fiatChoices, ...visibleMpChoices, ...primaryDirect.slice(0, maxPrimaryCrypto)];

    const extra = [
      ...primaryDirect.slice(maxPrimaryCrypto),
      ...deferredDirect,
    ];
    return { primary: ordered, extra };
  }, [sel, canWalletPay, canMoonPay, canDirectPay, wallet, selectedCoin, rampOpts, options, isUnderCardMin, moonPayTargetUsd, leftoverUsd, methods?.expressCheckout?.enabled]);

  // Keep a valid default payment choice highlighted when entering Step 2
  useEffect(() => {
    const all = [...paymentChoices.primary, ...paymentChoices.extra];
    if (all.length === 0) {
      setSelectedChoice(null);
      return;
    }
    setSelectedChoice((cur) => {
      if (cur && all.some((c) => c.key === cur.key)) {
        return all.find((c) => c.key === cur.key);
      }
      return all[0];
    });
  }, [paymentChoices]);

  const launchMoonPay = async (paymentMethod) => {
    if (!sel || !canMoonPay) return;
    const assetId = selectedCoin || 'usdc_base';
    const providerId = rampOpts?.providers?.[0]?.id || 'moonpay';
    setBusy(true);
    setBusyAction(`moonpay:${paymentMethod}`);
    flash('', '');
    try {
      const d = await api.createOnRampOrder({
        asset: assetId,
        fiatUsdCents: Math.round(moonPayTargetUsd * 100),
        provider: providerId,
        paymentMethod,
        targetPackageId: sel.id,
      });
      setAutoBuyScreen({
        asset: assetId,
        shortfallUsd: coinQuote?.shortfallUsd || sel.priceUsd,
        recommendedUsd: moonPayTargetUsd,
        paymentMethod,
        order: d.order,
        pkg: sel,
      });
    } catch (e) {
      flash('err', errText(e));
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  };

  const confirmWalletPurchase = async () => {
    if (!sel || !wallet?.enabled) return;
    setBusy(true);
    setBusyAction('wallet');
    try {
      const res = await api.checkoutWithWallet({ packageId: sel.id, asset: selectedCoin });
      if (res.wallet) {
        setWallet(res.wallet);
        onWalletUpdated?.(res.wallet);
      }
      handleSucceeded(res.intent);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INSUFFICIENT_CRYPTO_BALANCE' && e.details?.quote) {
        const q = e.details.quote;
        setCoinQuote(q);
        setAutoBuyScreen({
          asset: selectedCoin,
          shortfallUsd: q.shortfallUsd,
          recommendedUsd: q.recommendedTopUpUsd,
          pkg: sel,
        });
      } else {
        if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') setNeedsStateChange(true);
        flash('err', errText(e));
      }
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  };

  // Execute checkout for a specific choice (used by both 1-tap checkout CTA and Smart Decline-Recovery backups)
  const executeChoice = async (choice) => {
    if (!sel || !choice || busy) return;
    setSelectedChoice(choice);
    if (choice.kind === 'wallet') {
      await confirmWalletPurchase();
    } else if (choice.kind === 'moonpay') {
      await launchMoonPay(choice.paymentMethod);
    } else if (choice.kind === 'direct' && choice.option) {
      await confirm(choice.option);
    }
  };

  const executeConfirmedCheckout = async () => executeChoice(selectedChoice);

  // Instant 1-tap transition from Pack Grid -> Unified 1-Screen Express Checkout
  const openPackCheckout = (pkgObj) => {
    if (!pkgObj) return;
    setSel(pkgObj);
    setDeclineRecovery(null);
    setShowMoreCrypto(false);
    flash('', '');
    if (wallet?.enabled) refreshWalletQuote(pkgObj, selectedCoin);
    setStep(2);
  };

  // High-approval backup rails surfaced automatically if a card or payment declines
  const recoveryRails = useMemo(() => {
    const all = [...paymentChoices.primary, ...paymentChoices.extra];
    const score = (c) => {
      if (c.kind === 'wallet') return 100;
      if (c.key === 'direct:stripe:cashapp' || c.key === 'direct:square:cashapp') return 95;
      if (c.key === 'moonpay:bank_ach') return 90;
      if (c.key === 'direct:nowpayments:usdcbase' || c.key.includes('usdc')) return 85;
      if (c.key === 'direct:nowpayments:sol') return 80;
      if (c.key === 'direct:nowpayments:btc' && !c.deferToExtra) return 75;
      if (c.kind === 'direct' && !c.deferToExtra) return 70;
      return 0;
    };
    return all
      .filter((c) => score(c) > 0)
      .sort((a, b) => score(b) - score(a))
      .slice(0, 3);
  }, [paymentChoices]);

  const renderChoiceIcon = (c) => {
    if (c.iconUrl) return <img src={c.iconUrl} alt="" aria-hidden="true" className="cx-coin-icon-sm" />;
    const IconComp =
      c.iconType === 'zap' ? Zap :
      c.iconType === 'phone' ? Smartphone :
      c.iconType === 'bank' ? Landmark : CreditCard;
    return <span className="cx-quick-icon" aria-hidden="true"><IconComp size={19} /></span>;
  };

  // =========================================================================
  // PAGE 5 (FINAL): COINS DELIVERED CELEBRATION — ONE ACTION: RETURN TO GAME
  // =========================================================================
  if (completedPayment) {
    return (
      <div>
        <CheckoutProgress currentStep={3} completed />
        <div className="cx-guide-box done">
          <div className="cx-guide-badge">ALL DONE · COINS CREDITED</div>
          <p className="cx-guide-text">
            Your payment is verified and your new coins have been added to your game balance! Tap the button below to return straight to the slot reels.
          </p>
        </div>

        <div className="cx-focus-frame" style={{ textAlign: 'center', borderColor: 'rgba(110,231,183,.75)' }}>
          <CheckCircle2 size={44} color="#6ee7b7" style={{ marginBottom: 8 }} aria-hidden="true" />
          <h2 style={{ margin: '0 0 6px', color: '#fff6dc', fontSize: '1.3rem' }}>
            +{completedPayment.gc.toLocaleString()} Gold Coins Added!
          </h2>
          {!scBlocked && completedPayment.sc > 0 && (
            <div className="cx-sc-pill" style={{ fontSize: '.92rem', padding: '6px 14px', marginBottom: 8 }}>
              + {fmtSc(completedPayment.sc)} FREE Bonus Sweeps Coins
            </div>
          )}
          <p className="cx-note" style={{ margin: '8px 0 0' }}>
            Receipt <span className="cx-mono">{completedPayment.id}</span> · Paid ${completedPayment.amountUsd.toFixed(2)}
          </p>
        </div>

        <div className="cx-sticky-cta">
          <button
            type="button"
            className="cx-btn cx-btn-glow"
            style={{ width: '100%' }}
            onClick={() => {
              setCompletedPayment(null);
              setStep(1);
              onCloseModal?.();
            }}
          >
            <span>Return to Slot Machine &amp; Spin!</span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PAGE 4A: ON-RAMP / CARD / APPLE PAY COMPLETION
  // =========================================================================
  if (autoBuyScreen && wallet?.enabled) {
    return (
      <div>
        <CheckoutProgress currentStep={2} />
        <BuyCryptoDrawer
          assets={wallet.balances || []}
          options={rampOpts}
          initialAsset={autoBuyScreen.asset}
          initialAmountUsd={autoBuyScreen.recommendedUsd}
          initialPaymentMethod={autoBuyScreen.paymentMethod || 'apple_pay'}
          initialOrder={autoBuyScreen.order || null}
          shortfallContext={{
            packageId: autoBuyScreen.pkg.id,
            packageTitle: singleWordPackageTitle(autoBuyScreen.pkg),
            packagePriceUsd: autoBuyScreen.pkg.priceUsd,
            shortfallUsd: autoBuyScreen.shortfallUsd,
          }}
          onBack={() => { setAutoBuyScreen(null); setStep(2); }}
          onFunded={async () => {
            const targetPkg = autoBuyScreen.pkg;
            const targetAsset = autoBuyScreen.asset || selectedCoin || 'usdc_base';
            const w = await api.cryptoWallet().catch(() => null);
            if (w?.wallet) {
              setWallet(w.wallet);
              onWalletUpdated?.(w.wallet);
            }
            // Automatically deliver the selected coin pack right away so players never have to pay twice
            if (targetPkg?.id) {
              try {
                const res = await api.checkoutWithWallet({ packageId: targetPkg.id, asset: targetAsset });
                if (res?.wallet) {
                  setWallet(res.wallet);
                  onWalletUpdated?.(res.wallet);
                }
                if (res?.intent?.status === 'succeeded') {
                  handleSucceeded(res.intent);
                  return;
                }
              } catch (e) {
                if (e instanceof ApiError && e.code === 'RESTRICTED_JURISDICTION') {
                  setNeedsStateChange(true);
                }
                setAutoBuyScreen(null);
                await refreshWalletQuote(targetPkg, targetAsset);
                setStep(2);
                flash('ok', `Funds arrived in your Casino Wallet! ${e instanceof ApiError ? e.message : 'Tap Pay with Casino Wallet below to finish.'}`);
                return;
              }
            }
            setAutoBuyScreen(null);
            await refreshWalletQuote(targetPkg, targetAsset);
            setStep(2);
            flash('ok', 'Funds arrived in your Casino Wallet! Tap Pay with Casino Wallet below for instant coin delivery.');
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // PAGE 4B: DIRECT CRYPTO / CASH APP / SANDBOX PAYMENT COMPLETION
  // =========================================================================
  if (active) {
    const a = active.clientAction || {};
    const showScLine = !entertainmentOnly && Number(active.intent.sc || 0) > 0;
    const isPending = ['pending', 'created'].includes(status?.status || 'pending');
    const isExpiredOrFailed = ['failed', 'expired'].includes(status?.status || '');
    return (
      <div>
        <CheckoutProgress currentStep={2} />
        <div className="cx-row" style={{ justifyContent: 'space-between', marginTop: 0 }}>
          <button
            type="button"
            className="cx-link-back"
            onClick={() => { clearInterval(poll.current); setActive(null); setStatus(null); setProviderStatus(null); setStep(2); }}
          >
            <ArrowLeft size={15} /> Change payment method
          </button>
          <Status s={status?.status || 'pending'} />
        </div>

        <div className="cx-guide-box">
          <div className="cx-guide-badge">FINAL STEP · COMPLETE YOUR PAYMENT</div>
          <p className="cx-guide-text">
            {a.type === 'stripe_checkout_form' || a.type === 'stripe_payment_element'
              ? active.intent.method === 'cashapp'
                ? 'Once you click Pay below, Cash App will open a secure popup (or QR code on desktop) to confirm your payment. Coins credit automatically!'
                : 'Enter your card or choose Google Pay, Apple Pay, or Cash App below. Once you click Pay, a secure wallet popup will open to confirm — coins credit automatically!'
              : a.type === 'stripe_return'
              ? 'We received your return from Stripe checkout and are verifying your payment now. Your coins will credit automatically in just a moment!'
              : a.type === 'square_web_payments'
              ? active.intent.method === 'cashapp'
                ? 'Tap Cash App Pay below to authorize your purchase in Cash App (scan the QR code on desktop or confirm in the Cash App on mobile). Coins credit automatically once confirmed!'
                : 'Enter your card details or tap your express wallet below. Coins credit automatically once Square confirms the payment!'
              : a.type === 'nowpayments' || a.type === 'crypto'
              ? 'On mobile, tap "Open in Wallet App" or copy the exact amount and address. On desktop, scan the QR code with your phone. Coins credit automatically once confirmed!'
              : a.type === 'sandbox'
              ? 'This is a development sandbox order waiting for a signed provider confirmation webhook. Tap the gold button below to check status, or cancel to go back.'
              : 'Follow the highlighted payment instructions below, then tap Check Status to confirm.'}
          </p>
        </div>

        <div className="cx-focus-frame">
          <h3 style={{ color: '#ffd978', margin: '0 0 4px', fontSize: '1.02rem' }}>
            {a.type === 'stripe_checkout_form' || a.type === 'stripe_payment_element' || a.type === 'stripe_return' || a.type === 'square_web_payments'
              ? `Pay $${active.intent.amountUsd.toFixed(2)} for ${active.intent.gc.toLocaleString()} GC`
              : `Send $${active.intent.amountUsd.toFixed(2)} for ${active.intent.gc.toLocaleString()} GC`}
            {showScLine ? ` + ${fmtSc(active.intent.sc)} Free SC` : ''}
          </h3>
          <p className="cx-note" style={{ margin: '0 0 10px', fontSize: '.8rem' }}>
            Order <span className="cx-mono">{active.intent.id}</span>
          </p>

          {(a.type === 'stripe_checkout_form' || a.type === 'stripe_payment_element') && isPending && (
            <StripeCheckout
              intent={active.intent}
              clientAction={a}
              userEmail={user?.email || ''}
              onSubmitted={() => syncPaymentStatus(active.intent.id, { manual: false })}
              onError={(e) => flash('err', errText(e))}
            />
          )}

          {a.type === 'stripe_return' && isPending && (
            <div className="cx-ok" role="status" style={{ margin: '12px 0' }}>
              Confirming your Stripe payment and crediting your Gold Coins automatically…
            </div>
          )}

          {a.type === 'square_web_payments' && (
            <SquareCheckout
              intent={active.intent}
              clientAction={a}
              method={active.intent.method}
              onError={(e) => flash('err', errText(e))}
            />
          )}

          {a.type === 'crypto' && (
            <Readable label="the payment instructions">
              <div className="cx-pay-layout" style={{ margin: 0 }}>
                <div className="cx-qr-box">
                  <QrCodeSvg value={a.payTo} size={172} label={`QR code for ${a.token} address on ${a.networkLabel}`} />
                  <div className="cx-note" style={{ fontSize: '.76rem' }}>Scan in your {a.networkLabel} wallet</div>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="cx-row" style={{ marginTop: 0 }}><span>Network:</span> <b>{a.networkLabel}</b> <span>Token:</span> <b>{a.token}</b></div>
                  <div style={{ fontSize: '.82rem', color: '#ffd978', fontWeight: 700 }}>1. Copy &amp; send exact amount:</div>
                  <div className="cx-mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                    <span>{a.amount} {a.token}</span>
                    <button type="button" className="cx-btn sec" style={{ minHeight: 38, padding: '0 10px', flexShrink: 0, width: 'auto' }} onClick={() => copyText(a.amount, 'camt')}>
                      <Copy size={14} /> {copiedKey === 'camt' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div style={{ fontSize: '.82rem', color: '#ffd978', fontWeight: 700, marginTop: 10 }}>2. Paste destination address:</div>
                  <div className="cx-mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                    <span>{a.payTo}</span>
                    <button type="button" className="cx-btn sec" style={{ minHeight: 38, padding: '0 10px', flexShrink: 0, width: 'auto' }} onClick={() => copyText(a.payTo, 'caddr')}>
                      <Copy size={14} /> {copiedKey === 'caddr' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
              <p className="cx-note" style={{ marginTop: 10, marginBottom: 0 }}>
                <AlertTriangle size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> {a.warning}
              </p>
            </Readable>
          )}

          {a.type === 'nowpayments' && (() => {
            const expMs = a.expiresAt ? Date.parse(a.expiresAt) : NaN;
            const secsLeft = Number.isFinite(expMs) ? Math.max(0, Math.floor((expMs - nowTs) / 1000)) : null;
            const countdown = secsLeft !== null ? `${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, '0')}` : null;
            const currencyCode = String(a.payCurrency || '').toUpperCase();
            const isBtc = currencyCode === 'BTC';
            const deepLinkUri = a.uriScheme && a.payAddress
              ? a.uriScheme === 'bitcoin' && a.payAmount
                ? `bitcoin:${a.payAddress}?amount=${a.payAmount}`
                : a.uriScheme === 'solana' && a.payAmount
                ? `solana:${a.payAddress}?amount=${a.payAmount}`
                : `${a.uriScheme}:${a.payAddress}`
              : null;
            const qrValue = deepLinkUri || a.payAddress || '';
            const liveStage = providerStatus ? String(providerStatus).replace(/_/g, ' ') : 'waiting for transfer';
            return (
              <Readable label="the cryptocurrency payment instructions">
                <div className="cx-pay-layout" style={{ margin: 0 }}>
                  <div className="cx-qr-box">
                    <QrCodeSvg value={qrValue} size={172} label={`QR code to send ${a.payAmount} ${currencyCode}`} />
                    <div className="cx-note" style={{ fontSize: '.76rem' }}>
                      {isBtc ? 'Scan with Cash App or BTC wallet' : `Scan with your ${a.networkLabel || 'crypto'} wallet`}
                    </div>
                    {deepLinkUri && (
                      <a href={deepLinkUri} className="cx-wallet-open-btn">
                        <ExternalLink size={14} aria-hidden="true" />
                        <span>Open in Wallet App</span>
                      </a>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="cx-row" style={{ marginTop: 0 }}>
                      <img src={resolveMethodIcon('nowpayments', a.payCurrency, a.icon)} alt={a.payCurrencyLabel || currencyCode} className="cx-coin-icon-sm" />
                      <b>{a.payCurrencyLabel || currencyCode}</b>
                      {countdown && status?.status === 'pending' && (
                        <span className="cx-chip" style={{ padding: '3px 9px', fontSize: '.74rem' }}>
                          <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} /><b>{countdown}</b>
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '.82rem', color: '#ffd978', fontWeight: 700, marginTop: 6 }}>1. Send exact amount:</div>
                    <div className="cx-mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                      <span style={{ fontWeight: 700, color: '#fff6dc' }}>{a.payAmount} {currencyCode}</span>
                      <button type="button" className="cx-btn sec" style={{ minHeight: 38, padding: '0 10px', flexShrink: 0, width: 'auto' }} onClick={() => copyText(a.payAmount, 'amt')}>
                        <Copy size={14} /> {copiedKey === 'amt' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div style={{ fontSize: '.82rem', color: '#ffd978', fontWeight: 700, marginTop: 10 }}>2. To payment address:</div>
                    <div className="cx-mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                      <span style={{ fontSize: '.82rem' }}>{a.payAddress}</span>
                      <button type="button" className="cx-btn sec" style={{ minHeight: 38, padding: '0 10px', flexShrink: 0, width: 'auto' }} onClick={() => copyText(a.payAddress, 'addr')}>
                        <Copy size={14} /> {copiedKey === 'addr' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="cx-note" style={{ marginTop: 8, marginBottom: 0, fontSize: '.76rem', color: '#fde68a' }}>
                      <AlertTriangle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} aria-hidden="true" />
                      Send the full exact amount shown above (do not deduct your wallet&apos;s network fee from this amount).
                    </p>
                  </div>
                </div>
                {isBtc && (
                  <div className="cx-ok" style={{ marginTop: 10, marginBottom: 0 }}>
                    <b>Cash App tip:</b> Open Cash App &rarr; <b>Money &rarr; Bitcoin &rarr; Send Bitcoin</b>, paste the exact BTC amount and address (or scan the QR code). Bitcoin usually confirms in 10–30 minutes.
                  </div>
                )}
                <p className="cx-note" style={{ marginTop: 8, marginBottom: 0, fontSize: '.8rem' }}>
                  Invoice #{a.paymentId} · Status: <b>{liveStage}</b>
                </p>
              </Readable>
            );
          })()}

          {a.type === 'sandbox' && (
            <div className="cx-note" style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,.04)', border: '1px solid rgba(212,169,74,.28)' }}>
              <b>Development Sandbox Mode:</b> Order created on the server. Waiting for a signed provider webhook event to credit your coins automatically.
            </div>
          )}

          {status?.status === 'failed' && (
            <div className="cx-err" style={{ marginBottom: 0 }}>
              {status?.failureReason === 'player_canceled'
                ? 'Order canceled. No coins were credited and you were not charged.'
                : 'This payment failed. You were not charged. Tap below to try again.'}
            </div>
          )}
          {status?.status === 'expired' && (
            <div className="cx-err" style={{ marginBottom: 0 }}>
              This payment request expired. Tap below to start a fresh payment.
            </div>
          )}
          {status?.status === 'review' && (
            <div className="cx-err" style={{ marginBottom: 0 }}>
              Your payment needs a manual check by our team. Order number: {active.intent.id}.
            </div>
          )}
        </div>

        {/* ONE SINGLE LOGICAL NEXT STEP */}
        <div className="cx-sticky-cta">
          {isPending ? (
            <button
              type="button"
              className={a.type === 'stripe_checkout_form' || a.type === 'stripe_payment_element' || a.type === 'square_web_payments' ? 'cx-btn sec' : 'cx-btn cx-btn-glow'}
              style={{ width: '100%' }}
              disabled={syncing}
              onClick={() => syncPaymentStatus(active.intent.id, { manual: true })}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>
                {syncing
                  ? 'Checking payment status…'
                  : a.type === 'stripe_checkout_form' || a.type === 'stripe_payment_element' || a.type === 'stripe_return' || a.type === 'square_web_payments'
                  ? 'Check Payment Status'
                  : "I've Sent Payment — Check Status"}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="cx-btn cx-btn-glow"
              style={{ width: '100%' }}
              onClick={() => {
                clearInterval(poll.current);
                setActive(null);
                setStatus(null);
                setProviderStatus(null);
                if (isExpiredOrFailed) {
                  setDeclineRecovery({ reason: 'Previous payment did not complete. Pick a high-approval backup rail below:' });
                  setStep(2);
                } else {
                  setStep(1);
                }
              }}
            >
              <span>{isExpiredOrFailed ? 'Try a High-Approval Backup Method →' : 'Back to Coin Store →'}</span>
            </button>
          )}

          {isPending && (
            <button
              type="button"
              className="cx-link-back"
              style={{ alignSelf: 'center' }}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await api.cancelPayment(active.intent.id);
                  clearInterval(poll.current);
                  setStatus(res.intent);
                } catch (e) {
                  flash('err', errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Cancel this order
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      {geoRestricted && (
        <div className="cx-err" style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            Sweeps Coin (SC) checkout is unavailable in your detected location
          </div>
          <div style={{ fontSize: '.88rem' }}>
            {geoStatus?.message || 'Your current location is restricted from Sweeps Coin purchases. You can continue playing Gold Coins (GC) social mode.'}
          </div>
        </div>
      )}
      {showStatePicker && (
        <div className="cx-err" style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            {user?.state ? `${user.state} is not currently eligible for Sweeps Coin checkout.` : 'Your selected state is not currently eligible for Sweeps Coin checkout.'} Pick an eligible state to continue:
          </div>
          <div className="cx-row" style={{ margin: 0 }}>
            <select
              className="cx-sel"
              aria-label="Choose an eligible state"
              value={newState}
              onChange={(e) => setNewState(e.target.value)}
            >
              <option value="">Select a different eligible state</option>
              {eligibleStates.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              className="cx-btn"
              disabled={!newState || stateSaving}
              onClick={handleSaveNewState}
            >
              {stateSaving ? 'Updating…' : 'Update state'}
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STAGE 1 OF 3: COIN STORE GRID + FIRST-PURCHASE WELCOME OFFER        */}
      {/* =================================================================== */}
      {step === 1 && (() => {
        const starterPkg = packages.find((p) => p.id === 'pkg_starter') || packages[0];
        const baseGcPerUsd = starterPkg && starterPkg.priceUsd > 0 ? starterPkg.gc / starterPkg.priceUsd : 0;
        return (
          <div>
            <CheckoutProgress currentStep={1} />

            {/* FIRST-PURCHASE WELCOME OFFER SPOTLIGHT (SERVER-GATED 1-TIME) */}
            {firstPurchaseOffer?.eligible && (
              <button
                type="button"
                className="cx-welcome-hero"
                onClick={() => openPackCheckout(firstPurchaseOffer)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <div className="cx-pkg-art-wrap" style={{ width: 68, height: 68, margin: 0, flexShrink: 0, borderColor: '#ffd978' }}>
                    <img src={resolvePackageImage(firstPurchaseOffer)} alt="Welcome Offer Gold Coins" className="cx-pkg-art" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="cx-pkg-pill" style={{ background: '#ffd978', color: '#140b24', borderColor: '#ffd978', marginBottom: 4 }}>
                      {firstPurchaseOffer.badge || 'FIRST PURCHASE · 2X GOLD COINS'}
                    </div>
                    <div style={{ fontWeight: 800, color: '#fff6dc', fontSize: '1.02rem', lineHeight: 1.25 }}>
                      <span className="cx-welcome-strike">{Number(firstPurchaseOffer.regularGc || 25000).toLocaleString()} GC</span>
                      {Number(firstPurchaseOffer.gc || 50000).toLocaleString()} Gold Coins
                    </div>
                    {!scBlocked && Number(firstPurchaseOffer.sc || 0) > 0 && (
                      <span className="cx-sc-pill" style={{ marginTop: 4 }}>
                        + {Number(firstPurchaseOffer.sc).toLocaleString()} FREE BONUS SC
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ flexShrink: 0, textAlign: 'right' }}>
                  <div className="cx-welcome-strike" style={{ marginRight: 0 }}>${Number(firstPurchaseOffer.originalPriceUsd || 19.99).toFixed(2)}</div>
                  <div className="cx-price" style={{ fontSize: '1.35rem' }}>${Number(firstPurchaseOffer.priceUsd).toFixed(2)}</div>
                  <div style={{ fontSize: '.74rem', fontWeight: 800, color: '#ffd978', marginTop: 2 }}>Claim Now →</div>
                </div>
              </button>
            )}

            <div className="cx-pkg-grid">
              {visiblePackages.map((p) => {
                const title = singleWordPackageTitle(p);
                const artSrc = resolvePackageImage(p);
                const isSelected = sel?.id === p.id;
                const isPopular = p.id === 'pkg_silver';
                const extraGcPct =
                  baseGcPerUsd > 0 && p.priceUsd > 0
                    ? Math.round((((p.gc / p.priceUsd) / baseGcPerUsd) - 1) * 100)
                    : 0;
                const pillLabel = isPopular
                  ? 'MOST POPULAR'
                  : p.id === 'pkg_gold'
                  ? 'BEST VALUE'
                  : p.id === 'pkg_starter'
                  ? 'QUICK PLAY'
                  : extraGcPct >= 80
                  ? `+${extraGcPct}% EXTRA GC`
                  : null;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={`cx-card cx-pkg-card ${isPopular ? 'popular' : ''} ${isSelected ? 'on' : ''}`}
                    onClick={() => openPackCheckout(p)}
                  >
                    <div className="cx-pkg-art-wrap">
                      <img src={artSrc} alt={`${title} Gold Coins`} className="cx-pkg-art" loading="lazy" />
                    </div>
                    <div className="cx-pkg-meta">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}>
                        {pillLabel ? (
                          <span className="cx-pkg-pill" style={{ marginBottom: 0 }}>{pillLabel}</span>
                        ) : null}
                      </div>
                      <h4 className="cx-pkg-title">{title}</h4>
                      <div className="cx-price">${p.priceUsd.toFixed(2)}</div>
                      <div className="cx-gc-line">{p.gc.toLocaleString()} GC</div>
                      {extraGcPct >= 20 && (
                        <div className="cx-gc-bonus">+{extraGcPct}% extra GC/dollar</div>
                      )}
                      {!scBlocked && Number(p.sc || 0) > 0 && (
                        <span className="cx-sc-pill">
                          + {Number.isInteger(Number(p.sc)) ? Number(p.sc).toLocaleString() : fmtSc(p.sc)} FREE SC
                        </span>
                      )}
                      <div className="cx-pkg-cta">Buy ${p.priceUsd.toFixed(2)} &rarr;</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {extraPackages.length > 0 && (
              <button
                type="button"
                className="cx-more-toggle"
                onClick={() => setShowAllPackages((v) => !v)}
              >
                {showAllPackages
                  ? 'Show top 3 packs ▴'
                  : `View all ${packages.length} packs (${extraPackages.map((x) => `$${x.priceUsd.toFixed(2)}`).join(' · ')}) ▾`}
              </button>
            )}

            <div className="cx-trust-strip" style={{ marginTop: 12 }} aria-label="Accepted payment methods and instant delivery">
              <span className="cx-trust-badge"><Smartphone size={14} aria-hidden="true" /> Apple &amp; Google Pay</span>
              <span className="cx-trust-badge">
                <CreditCard size={14} aria-hidden="true" />
                <span>Debit / Credit</span>
                <span className="cx-brand-badges" aria-label="Visa and Mastercard">
                  <span className="cx-card-logo visa">VISA</span>
                  <span className="cx-card-logo mc" title="Mastercard" aria-label="Mastercard">
                    <svg width="20" height="12" viewBox="0 0 24 14" aria-hidden="true">
                      <circle cx="9" cy="7" r="6" fill="#eb001b" />
                      <circle cx="15" cy="7" r="6" fill="#f79e1b" fillOpacity="0.9" />
                    </svg>
                  </span>
                </span>
              </span>
              <span className="cx-trust-badge">
                <Zap size={14} aria-hidden="true" />
                <span>Cash App &amp;</span>
                <span className="cx-card-logo crypto" title="Bitcoin, Ethereum & USDC Crypto">₿ CRYPTO</span>
              </span>
              <span className="cx-trust-badge"><ShieldCheck size={14} aria-hidden="true" /> Instant · No ID to Buy GC</span>
            </div>
          </div>
        );
      })()}

      {/* =================================================================== */}
      {/* STAGE 2 OF 3: UNIFIED 1-SCREEN EMBEDDED CHECKOUT                    */}
      {/* (Order Bar + Express Wallets + Saved Cards + Decline Recovery)      */}
      {/* =================================================================== */}
      {step >= 2 && sel && (() => {
        const supportedMpMethods = rampOpts?.providers?.[0]?.paymentMethods || ['apple_pay', 'google_pay', 'debit_card', 'bank_ach'];
        const filteredPrimary = paymentChoices.primary;
        const visibleChoices = showMoreCrypto
          ? [...filteredPrimary, ...paymentChoices.extra]
          : filteredPrimary;
        return (
          <div>
            <CheckoutProgress currentStep={2} />

            {/* PINNED COMPACT ORDER SUMMARY BAR (REPLACES REDUNDANT REVIEW PAGE) */}
            <div className="cx-order-pill-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <img
                  src={resolvePackageImage(sel)}
                  alt={singleWordPackageTitle(sel)}
                  style={{ width: 46, height: 46, borderRadius: 10, objectFit: 'cover', border: '1px solid rgba(255,217,120,.55)', flexShrink: 0 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, color: '#ffd978', fontSize: '.94rem', lineHeight: 1.2 }}>
                    {sel.firstPurchaseOnly ? 'First-Purchase Welcome Pack' : `${singleWordPackageTitle(sel)} Gold Coin Pack`}
                  </div>
                  <div style={{ fontSize: '.82rem', color: '#fff6dc', fontWeight: 700 }}>
                    {Number(sel.gc).toLocaleString()} GC
                    {!scBlocked && Number(sel.sc || 0) > 0 && (
                      <span style={{ color: '#6ee7b7' }}> + {Number.isInteger(Number(sel.sc)) ? Number(sel.sc).toLocaleString() : fmtSc(sel.sc)} FREE SC</span>
                    )}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                <span style={{ fontWeight: 900, color: '#fff6dc', fontSize: '1.08rem' }}>${Number(sel.priceUsd).toFixed(2)}</span>
                <button type="button" className="cx-link-back" style={{ padding: '6px 8px', border: '1px solid rgba(212,169,74,.35)', borderRadius: 8 }} onClick={() => { setDeclineRecovery(null); setStep(1); }}>
                  Change
                </button>
              </div>
            </div>

            {/* SMART DECLINE-RECOVERY BACKUP RAIL PANEL */}
            {declineRecovery && recoveryRails.length > 0 && (
              <div className="cx-recovery-card" role="region" aria-label="High-approval backup payment options">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontWeight: 800, color: '#6ee7b7', fontSize: '.82rem', letterSpacing: '.04em', textTransform: 'uppercase' }}>
                    <Zap size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />
                    High-Approval Backup Rails (Skip Bank Card Blocks)
                  </div>
                  <button type="button" className="cx-link-back" style={{ padding: 2, fontSize: '.74rem' }} onClick={() => setDeclineRecovery(null)}>
                    Dismiss
                  </button>
                </div>
                <div style={{ fontSize: '.82rem', color: '#d1fae5', marginTop: 4 }}>
                  {declineRecovery.reason || 'Some U.S. banks block gaming cards. Switch to one of these instant backup rails:'}
                </div>
                <div className="cx-recovery-grid">
                  {recoveryRails.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className="cx-recovery-btn"
                      disabled={busy}
                      onClick={() => executeChoice(r)}
                    >
                      <span>{r.label.split(' (')[0]}</span>
                      <span style={{ opacity: .85 }}>${r.chargeUsd.toFixed(2)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {walletLoadError && !wallet?.enabled && rampOpts?.onRampEnabled && (
              <div className="cx-err" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span>Card &amp; Apple Pay setup paused: {walletLoadError}</span>
                <button
                  type="button"
                  className="cx-btn sec"
                  style={{ minHeight: 38, padding: '0 12px', width: 'auto' }}
                  onClick={async () => {
                    setWalletLoadError('');
                    try {
                      const w = await api.cryptoWallet();
                      if (w?.wallet) {
                        setWallet(w.wallet);
                        onWalletUpdated?.(w.wallet);
                      }
                    } catch (e) {
                      setWalletLoadError(errText(e));
                    }
                  }}
                >
                  <RefreshCw size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} /> Retry
                </button>
              </div>
            )}

            {/* TOP EXPRESS WALLETS (APPLE PAY / GOOGLE PAY 1-TAP) + SAVED CARDS-ON-FILE */}
            {!(methods.providers || []).some((p) => p.provider === 'stripe' || p.provider === 'square') && (
              <ExpressWalletCheckout
                pkg={sel}
                expressConfig={methods?.expressCheckout || null}
                savedCards={savedCards}
                onSavedCardsChange={setSavedCards}
                canMoonPay={canMoonPay}
                moonpaySandbox={rampOpts?.moonpaySdk?.environment === 'sandbox'}
                moonPayTargetUsd={moonPayTargetUsd}
                isUnderCardMin={isUnderCardMin}
                leftoverUsd={leftoverUsd}
                supportedMpMethods={supportedMpMethods}
                onLaunchMoonPayExpress={(walletMethod) => launchMoonPay(walletMethod)}
                onPaymentSucceeded={handleSucceeded}
                onRestrictedState={() => setNeedsStateChange(true)}
                onDeclineRecovery={(msg) => setDeclineRecovery({ reason: msg })}
                onSelectFallback={() => {
                  setDeclineRecovery({ reason: 'Try one of these instant high-approval backup methods:' });
                  const backup = recoveryRails[0] || filteredPrimary[0] || paymentChoices.extra[0];
                  if (backup) setSelectedChoice(backup);
                }}
                flash={flash}
              />
            )}

            {visibleChoices.length > 0 ? (
              <div className="cx-quick-grid" style={{ gridTemplateColumns: '1fr' }}>
                {visibleChoices.map((c) => {
                  const isSelected = selectedChoice?.key === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      aria-pressed={isSelected}
                      className={`cx-card cx-quick-btn ${isSelected ? 'on' : ''}`}
                      style={{ width: '100%', justifyContent: 'space-between' }}
                      onClick={() => { setSelectedChoice(c); setCheckoutError(''); flash('', ''); }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        {renderChoiceIcon(c)}
                        <div className="cx-method-info">
                          <div className="cx-method-name" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            <span>{c.label}</span>
                            {(c.paymentMethod === 'debit_card' || c.iconType === 'card') && (
                              <span className="cx-brand-badges" aria-label="Visa and Mastercard accepted">
                                <span className="cx-card-logo visa">VISA</span>
                                <span className="cx-card-logo mc" title="Mastercard" aria-label="Mastercard">
                                  <svg width="20" height="12" viewBox="0 0 24 14" aria-hidden="true">
                                    <circle cx="9" cy="7" r="6" fill="#eb001b" />
                                    <circle cx="15" cy="7" r="6" fill="#f79e1b" fillOpacity="0.9" />
                                  </svg>
                                </span>
                              </span>
                            )}
                            {c.sandbox && (
                              <span className="cx-sandbox-pill">TEST MODE</span>
                            )}
                            {c.kind === 'direct' && !c.option?.isSquare && !c.option?.isStripe && c.option?.provider !== 'cashapp' && c.option?.method !== 'cashapp' && (
                              <span className="cx-card-logo crypto" title="Crypto">₿ CRYPTO</span>
                            )}
                          </div>
                          <div className="cx-method-sub">{c.sub}</div>
                        </div>
                      </div>
                      <div style={{ flexShrink: 0, marginLeft: 8 }}>
                        {isSelected ? (
                          <span className="cx-selected-tag"><Check size={12} /> SELECTED</span>
                        ) : c.badge ? (
                          <span className="cx-pkg-pill" style={{ marginBottom: 0 }}>{c.badge}</span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="cx-err">
                No payment method is currently active on this server. Please check back shortly or contact support.
              </div>
            )}

            {paymentChoices.extra.length > 0 && (
              <button
                type="button"
                className="cx-more-toggle"
                onClick={() => setShowMoreCrypto((v) => !v)}
              >
                {showMoreCrypto
                  ? 'Show fewer payment options ▴'
                  : `More crypto options (+${paymentChoices.extra.length}) ▾`}
              </button>
            )}

            {/* DIRECT 1-TAP PAY CTA (ZERO EXTRA REVIEW PAGE) */}
            {selectedChoice && (
              <div className="cx-sticky-cta">
                {checkoutError && (
                  <div className="cx-err" role="alert" style={{ margin: '0 0 6px' }}>
                    {checkoutError}
                  </div>
                )}
                {selectedChoice.extraWalletCredit > 0.005 && (
                  <div className="cx-note" style={{ fontSize: '.78rem', textAlign: 'center', color: '#6ee7b7', margin: 0 }}>
                    Includes +${selectedChoice.extraWalletCredit.toFixed(2)} USD extra saved directly in your Casino Wallet for future 1-tap spins.
                  </div>
                )}
                <button
                  type="button"
                  className="cx-btn cx-btn-glow"
                  style={{ width: '100%' }}
                  disabled={busy}
                  onClick={executeConfirmedCheckout}
                >
                  <span>
                    {busy
                      ? 'Opening secure payment…'
                      : `Pay $${selectedChoice.chargeUsd.toFixed(2)} with ${selectedChoice.label}`}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span className="cx-note" style={{ margin: 0, fontSize: '.75rem' }}>
                    <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} aria-hidden="true" />
                    Server-verified pricing · Instant coin delivery
                  </span>
                  {!declineRecovery && recoveryRails.length > 0 && (
                    <button
                      type="button"
                      className="cx-link-back"
                      style={{ fontSize: '.75rem', padding: 0, color: '#6ee7b7' }}
                      onClick={() => setDeclineRecovery({ reason: 'Card blocked by your bank? Pick any high-approval backup rail below:' })}
                    >
                      Card declined? Use instant backup &rarr;
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

function RedeemPanel({ user, balance, blockedStates = DEFAULT_BLOCKED_STATES, flash, refresh, onOpenWallet, onCloseModal }) {
  const [methods, setMethods] = useState(null);
  const [dests, setDests] = useState([]);
  const [reds, setReds] = useState([]);
  const [compliance, setCompliance] = useState(null);
  const [w9Open, setW9Open] = useState(false);
  const [w9Form, setW9Form] = useState({ legalName: user?.name || '', taxClassification: 'individual', tin: '', address: '', state: user?.state || '', certify: false });
  const [amount, setAmount] = useState('');
  const [ewAsset, setEwAsset] = useState('usdc_base');
  const [destId, setDestId] = useState('');
  const [nd, setNd] = useState({ method: 'crypto', network: 'base', token: 'USDC', currency: 'usdcbase', address: '', password: '' });
  const [googleStepKey, setGoogleStepKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [m, d, r, comp] = await Promise.all([
      api.redemptionMethods(),
      api.destinations(),
      api.redemptions(),
      api.getComplianceStatus().catch(() => ({ compliance: null })),
    ]);
    setMethods(m.methods); setDests(d.destinations); setReds(r.redemptions);
    if (comp?.compliance) setCompliance(comp.compliance);
    const hasNp = (m.methods?.nowpayments || []).length > 0;
    const hasCrypto = (m.methods?.crypto || []).length > 0;
    if (hasNp && !hasCrypto) {
      setNd((prev) => ({ ...prev, method: 'nowpayments', currency: m.methods.nowpayments[0].currency }));
    }
  }, []);
  useEffect(() => { load().catch((e) => flash('err', errText(e))); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, okText) => {
    setBusy(true);
    try { await fn(); if (okText) flash('ok', okText); await Promise.all([load(), refresh()]); } catch (e) { flash('err', errText(e)); } finally { setBusy(false); }
  };

  if (!methods) return <p>Loading…</p>;
  const verified = user.kycStatus === 'verified';
  const npOptions = methods.nowpayments || [];
  const nets = [...new Set((methods.crypto || []).map((c) => c.network))];
  const tokens = (methods.crypto || []).filter((c) => c.network === nd.network).map((c) => c.token);
  const hasDigitalRails = Boolean(methods.embeddedWalletEnabled || methods.nowpaymentsEnabled || (methods.crypto || []).length > 0 || reds.length > 0);
  const selectedNpAsset = npOptions.find((x) => x.currency === nd.currency) || npOptions[0];
  const addrPlaceholder =
    nd.method === 'nowpayments'
      ? selectedNpAsset?.kind === 'btc'
        ? 'bc1… or 1…/3… Bitcoin address'
        : selectedNpAsset?.kind === 'sol'
        ? 'Solana wallet address'
        : selectedNpAsset?.kind === 'tron'
        ? 'T… Tron TRC-20 address'
        : '0x… wallet address on selected network'
      : '0x… wallet address on the selected network';

  return (
    <div>
      {/* Primary Launch-Period Experience: Luxurious Founding Player Hospitality Letter & Mailing Form */}
      <EarlyPlayerMailCashout
        user={user}
        balance={balance}
        methods={methods}
        blockedStates={blockedStates}
        flash={flash}
        refresh={refresh}
        onCloseModal={onCloseModal}
      />

      {compliance && (
        <div className="cx-quote-card" style={{ marginTop: 16, marginBottom: 12, borderColor: compliance.w9Status === 'verified' ? 'rgba(52,211,153,.5)' : 'rgba(255,217,120,.38)' }}>
          <div className="cx-row" style={{ justifyContent: 'space-between', margin: 0 }}>
            <div style={{ fontSize: '.82rem' }}>
              <b style={{ color: '#ffd978' }}>IRS Form W-9 &amp; Tax Compliance:</b>{' '}
              Status <b>{String(compliance.w9Status || 'none').toUpperCase()}</b>
              {compliance.w9TinLast4 ? ` (TIN ••••${compliance.w9TinLast4})` : ''}
              {' · '}YTD Prizes: <b>${Number(compliance.ytdRedeemedUsd || 0).toFixed(2)}</b>
              {compliance.form1099Required ? ' (Form 1099-MISC reportable)' : ''}
            </div>
            {compliance.w9Status !== 'verified' && (
              <button type="button" className="cx-btn sec" style={{ minHeight: 40, padding: '0 12px', fontSize: '.78rem' }} onClick={() => setW9Open((v) => !v)}>
                {w9Open ? 'Hide W-9 Form' : 'Submit IRS Form W-9'}
              </button>
            )}
          </div>
          {w9Open && compliance.w9Status !== 'verified' && (
            <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
              <p className="cx-note" style={{ margin: 0 }}>
                IRS Form W-9 is collected and verified for tax reporting. Form 1099-MISC is issued for annual reportable prizes of $600+. Your TIN is hashed immediately (only last 4 digits are retained).
              </p>
              <div className="cx-row" style={{ margin: 0 }}>
                <input className="cx-in" placeholder="Full Legal Name" value={w9Form.legalName} onChange={(e) => setW9Form((p) => ({ ...p, legalName: e.target.value }))} />
                <select className="cx-sel" aria-label="Tax classification" value={w9Form.taxClassification} onChange={(e) => setW9Form((p) => ({ ...p, taxClassification: e.target.value }))}>
                  <option value="individual">Individual / Sole Proprietor</option>
                  <option value="llc">LLC</option>
                  <option value="c_corp">C Corporation</option>
                  <option value="s_corp">S Corporation</option>
                  <option value="partnership">Partnership</option>
                  <option value="trust">Trust / Estate</option>
                </select>
              </div>
              <div className="cx-row" style={{ margin: 0 }}>
                <input className="cx-in" placeholder="Current U.S. Mailing Address" value={w9Form.address} onChange={(e) => setW9Form((p) => ({ ...p, address: e.target.value }))} />
                <select className="cx-sel" aria-label="State" value={w9Form.state} onChange={(e) => setW9Form((p) => ({ ...p, state: e.target.value }))}>
                  <option value="">State</option>
                  {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input className="cx-in" type="password" inputMode="numeric" autoComplete="off" placeholder="9-Digit SSN / EIN" value={w9Form.tin} onChange={(e) => setW9Form((p) => ({ ...p, tin: e.target.value }))} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '.8rem', color: '#e5dcbf' }}>
                <input type="checkbox" checked={w9Form.certify} onChange={(e) => setW9Form((p) => ({ ...p, certify: e.target.checked }))} />
                Under penalties of perjury, I certify that the TIN and information provided are correct and I am a U.S. person.
              </label>
              <button
                type="button"
                className="cx-btn"
                disabled={busy || !w9Form.certify || !w9Form.legalName || !w9Form.tin || !w9Form.address}
                onClick={() => run(async () => {
                  await api.submitW9(w9Form);
                  setW9Form((p) => ({ ...p, tin: '' }));
                  setW9Open(false);
                }, 'IRS Form W-9 submitted securely for compliance verification.')}
              >
                Submit W-9 for Verification
              </button>
            </div>
          )}
        </div>
      )}

      {hasDigitalRails && (
        <details style={{ marginTop: 16, padding: '12px 14px', borderRadius: 14, border: '1px solid rgba(212,169,74,.28)', background: 'rgba(10,6,22,.58)' }}>
          <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 700, color: '#d8caa9', fontSize: '.88rem' }}>
            Additional Digital Payout Options (Verified Accounts)
          </summary>

          <div style={{ marginTop: 10 }}>
            {methods.cashAppBitcoinEnabled && (
              <div className="cx-ok">
                <b>Redeeming to Cash App?</b> Choose <b>Bitcoin (BTC)</b> via NOWPayments below and paste your Cash App Bitcoin deposit address (found in Cash App under <b>Money &rarr; Bitcoin &rarr; Deposit</b>). Direct Cash App Pay P2P disbursements are not natively available for sweepstakes gaming.
              </div>
            )}
            {!verified && <div className="cx-err">Identity verification is required before using digital/crypto payout rails. Status: {user.kycStatus}.</div>}

            {methods.embeddedWalletEnabled && (
              <div className="cx-quote-card" style={{ marginTop: 12, marginBottom: 16, borderColor: 'rgba(255,217,120,.55)' }}>
                <div className="cx-row" style={{ justifyContent: 'space-between', margin: 0 }}>
                  <h4 style={{ color: '#ffd978', margin: 0 }}>⚡ 1-Click Redeem to My Casino Wallet</h4>
                  {onOpenWallet && (
                    <button type="button" className="cx-btn sec" style={{ minHeight: 40, padding: '0 12px', fontSize: '.78rem' }} onClick={onOpenWallet}>
                      Cash Out to Bank →
                    </button>
                  )}
                </div>
                <p className="cx-note" style={{ margin: '4px 0' }}>
                  No wallet addresses to copy or paste. Approved SC prizes settle straight to your casino wallet in USDC (or your chosen coin).
                </p>
                <div className="cx-row" style={{ margin: '6px 0' }}>
                  {[methods.minSc || 50, 100, Math.floor(Number(balance.scRedeemable || 0))].filter((v, idx, arr) => v >= (methods.minSc || 50) && arr.indexOf(v) === idx).map((preset) => (
                    <button key={preset} type="button" className="cx-btn sec" style={{ minHeight: 42, padding: '0 14px' }} onClick={() => setAmount(String(preset))}>
                      {preset} SC
                    </button>
                  ))}
                </div>
                <div className="cx-row" style={{ margin: '6px 0 0' }}>
                  <select className="cx-sel" aria-label="Payout coin" value={ewAsset} onChange={(e) => setEwAsset(e.target.value)}>
                    {(methods.embeddedWallet || []).map((o) => (
                      <option key={o.asset} value={o.asset}>{o.label} ({o.networkLabel})</option>
                    ))}
                  </select>
                  <input className="cx-in" style={{ fontSize: 16 }} inputMode="decimal" placeholder={`SC amount (min ${methods.minSc})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <button
                    type="button"
                    className="cx-btn"
                    disabled={busy || !verified || !amount}
                    onClick={() => run(async () => {
                      await api.redeemToEmbeddedWallet({ amountSc: amount, asset: ewAsset });
                      setAmount('');
                    }, '1-click redemption submitted! Once approved, prize settles directly into your casino wallet.')}
                  >
                    Redeem to My Wallet
                  </button>
                </div>
              </div>
            )}

            <h4>External Payout Address (Optional)</h4>
            {dests.length === 0 && <p className="cx-note">No saved addresses yet.</p>}
            {dests.map((d) => (
              <div key={d.id} className="cx-row" style={{ margin: '4px 0' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
                  <input type="radio" name="dest" checked={destId === d.id} onChange={() => setDestId(d.id)} style={{ width: 22, height: 22 }} />
                  <span className="cx-mono">{d.method === 'nowpayments' ? 'NOWPayments · ' : ''}{d.token} · {d.network} · {d.address}</span>
                </label>
                {new Date(d.usable_after) > new Date() && <span className="cx-note">usable after {new Date(d.usable_after).toLocaleString()}</span>}
                <button className="cx-btn sec" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(() => api.removeDestination(d.id))}>Remove</button>
              </div>
            ))}
            {verified && (
              <details style={{ margin: '10px 0' }}>
                <summary style={{ cursor: 'pointer', minHeight: 44 }}>Add a payout address</summary>
                {npOptions.length > 0 && nets.length > 0 && (
                  <div className="cx-row">
                    <select className="cx-sel" value={nd.method} onChange={(e) => setNd({ ...nd, method: e.target.value })}>
                      <option value="nowpayments">Cryptocurrency via NOWPayments (BTC / ETH / SOL / USDC / USDT)</option>
                      <option value="crypto">Direct On-Chain Stablecoin (USDC / USDT)</option>
                    </select>
                  </div>
                )}
                {nd.method === 'nowpayments' && npOptions.length > 0 ? (
                  <div className="cx-row">
                    <select className="cx-sel" value={nd.currency} onChange={(e) => setNd({ ...nd, currency: e.target.value })}>
                      {npOptions.map((o) => <option key={o.currency} value={o.currency}>{o.label} ({o.networkLabel})</option>)}
                    </select>
                  </div>
                ) : (
                  <div className="cx-row">
                    <select className="cx-sel" value={nd.network} onChange={(e) => setNd({ ...nd, network: e.target.value, token: 'USDC' })}>{nets.map((n) => <option key={n} value={n}>{n}</option>)}</select>
                    <select className="cx-sel" value={nd.token} onChange={(e) => setNd({ ...nd, token: e.target.value })}>{tokens.map((t) => <option key={t} value={t}>{t}</option>)}</select>
                  </div>
                )}
                <div className="cx-row"><input className="cx-in" placeholder={addrPlaceholder} value={nd.address} onChange={(e) => setNd({ ...nd, address: e.target.value.trim() })} /></div>
                {user.hasPassword === false ? (
                  <div className="cx-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <p className="cx-note">{nd.address ? 'Confirm it is you with Google to save this address:' : 'Enter an address, then confirm with Google.'}</p>
                    {nd.address && (
                      <GoogleSignInButton
                        text="signin_with"
                        divider={false}
                        resetKey={googleStepKey}
                        onCredential={(credential) => run(async () => {
                          try {
                            await api.stepUpGoogle(credential);
                            const payload = nd.method === 'nowpayments'
                              ? { method: 'nowpayments', currency: nd.currency, address: nd.address }
                              : { method: 'crypto', network: nd.network, token: nd.token, address: nd.address };
                            await api.addDestination(payload);
                            setNd({ ...nd, address: '', password: '' });
                          } finally {
                            setGoogleStepKey((k) => k + 1);
                          }
                        }, `Address saved. For your security it can be used after a ${methods.coolingHours ?? 24}-hour cooling period.`)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="cx-row"><input className="cx-in" type="password" placeholder="Re-enter your password to confirm" autoComplete="current-password" value={nd.password} onChange={(e) => setNd({ ...nd, password: e.target.value })} />
                    <button className="cx-btn" disabled={busy || !nd.address || !nd.password} onClick={() => run(async () => {
                      await api.stepUp(nd.password);
                      const payload = nd.method === 'nowpayments'
                        ? { method: 'nowpayments', currency: nd.currency, address: nd.address }
                        : { method: 'crypto', network: nd.network, token: nd.token, address: nd.address };
                      await api.addDestination(payload);
                      setNd({ ...nd, address: '', password: '' });
                    }, `Address saved. For your security it can be used after a ${methods.coolingHours ?? 24}-hour cooling period.`)}>Save address</button></div>
                )}
                <p className="cx-note">Double-check the network: sending to a wallet on the wrong network can permanently lose funds. New addresses have a security cooling-off period.</p>
              </details>
            )}

            <h4>2. Amount</h4>
            <div className="cx-row">
              <input className="cx-in" inputMode="decimal" placeholder={`SC amount (min ${methods.minSc})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button className="cx-btn" disabled={busy || !verified || !destId || !amount} onClick={() => run(async () => { await api.redeem({ amountSc: amount, destinationId: destId }); setAmount(''); }, 'Redemption request submitted. SC has been reserved while we review it.')}>Request redemption</button>
            </div>

            {reds.length > 0 && (
              <>
                <h4>Your digital redemptions</h4>
                <table className="cx-table"><thead><tr><th>Date</th><th>Amount</th><th>To</th><th>Status</th><th /></tr></thead><tbody>
                  {reds.map((r) => (
                    <tr key={r.id}>
                      <td>{new Date(r.createdAt).toLocaleString()}</td><td>{fmtSc(r.amountSc)} SC</td><td>{r.token} ({r.network}) {r.destination}</td>
                      <td><Status s={r.status} />{r.nowpayments?.status && <div className="cx-note">NOWPayments: {r.nowpayments.status}</div>}{r.reason && <div className="cx-note">{r.reason}</div>}{r.txHash && <div className="cx-note cx-mono">{r.txHash}</div>}</td>
                      <td>{['pending', 'under_review'].includes(r.status) && <button className="cx-btn sec" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(() => api.cancelRedemption(r.id), 'Request cancelled and SC returned.')}>Cancel</button>}</td>
                    </tr>
                  ))}
                </tbody></table>
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function HistoryPanel({ entertainmentOnly }) {
  const [payments, setPayments] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([api.payments(), api.ledger()]).then(([p, l]) => { setPayments(p.payments); setLedger(l.history); }).catch((e) => setErr(errText(e)));
  }, []);
  if (err) return <div className="cx-err">{err}</div>;
  if (!payments) return <p>Loading…</p>;
  return (
    <div>
      <h3 style={{ color: '#ffd978' }}>Purchase history</h3>
      {payments.length === 0 ? <p className="cx-note">No purchases yet.</p> : (
        <div className="cx-table-wrap">
          <table className="cx-table"><thead><tr><th>Order ID / Ref</th><th>Created / Completed</th><th>Method</th><th>Amount</th><th>Coins</th><th>Status</th></tr></thead><tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="cx-mono">{p.id}{p.providerRef ? <div className="cx-note">ref: {p.providerRef}</div> : null}</td>
                <td><div>{new Date(p.createdAt).toLocaleString()}</div>{p.creditedAt && <div className="cx-note">Settled: {new Date(p.creditedAt).toLocaleString()}</div>}</td>
                <td>{p.provider}/{p.method}</td>
                <td>${p.amountUsd.toFixed(2)}</td>
                <td>{p.gc.toLocaleString()} GC{!entertainmentOnly && Number(p.sc || 0) > 0 ? ` + ${fmtSc(p.sc)} SC` : ''}</td>
                <td><Status s={p.status} />{p.failureReason && <div className="cx-note">{p.failureReason}</div>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      <h3 style={{ color: '#ffd978', marginTop: 20 }}>Wallet ledger</h3>
      <div className="cx-table-wrap">
        <table className="cx-table"><thead><tr><th>Time</th><th>Type</th><th>Change</th><th>Balance</th></tr></thead><tbody>
          {ledger.map((l) => {
            const sc = l.currency === 'SC';
            const f = (n) => (sc ? (n / 100).toFixed(2) : n.toLocaleString());
            return <tr key={l.id}><td>{new Date(l.created_at).toLocaleString()}</td><td>{l.type.replace(/_/g, ' ')}{l.bucket === 'HOLD' ? ' (hold)' : ''}</td><td>{l.amount > 0 ? '+' : ''}{f(l.amount)} {l.currency}</td><td>{f(l.balance_after)}</td></tr>;
          })}
        </tbody></table>
      </div>
    </div>
  );
}

function AccountPanel({
  user,
  flash,
  refresh,
  entertainmentOnly,
  scAllowed = true,
  canClaimDaily = true,
  dailyReward = { gc: 2000, sc: 1 },
  blockedStates = DEFAULT_BLOCKED_STATES,
}) {
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(30);
  const [selectedState, setSelectedState] = useState(() => user?.state || '');
  useEffect(() => {
    if (user?.state) setSelectedState(user.state);
  }, [user?.state]);
  const eligibleStates = useMemo(
    () => US_STATES.filter((s) => !blockedStates.includes(s)),
    [blockedStates]
  );
  const showScReward = !entertainmentOnly && scAllowed && Number(dailyReward?.sc ?? 1) > 0;
  const rewardScAmt = showScReward ? Number(dailyReward?.sc ?? 1) : 0;
  const rewardGcAmt = Number(dailyReward?.gc ?? 2000);
  return (
    <div>
      <h3 style={{ color: '#ffd978' }}>
        {showScReward ? 'Free Daily Bonus Coin (no purchase necessary)' : 'Free Daily Gold Coins'}
      </h3>
      <p className="cx-note">
        {showScReward
          ? `Click to claim your free ${rewardScAmt.toFixed(2)} SC coin + ${rewardGcAmt.toLocaleString()} GC once per UTC day — no purchase required.`
          : `Click to claim your free ${rewardGcAmt.toLocaleString()} Gold Coins once per UTC day — no purchase required.`}
      </p>
      <div className="cx-row">
        {canClaimDaily ? (
          <button
            className="cx-btn"
            disabled={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              try {
                const d = await api.dailyFree();
                flash(
                  'ok',
                  d.granted.sc > 0
                    ? `Claimed your Free Daily Bonus Coin: +${d.granted.sc.toFixed(2)} SC & +${d.granted.gc.toLocaleString()} GC!`
                    : `Claimed +${d.granted.gc.toLocaleString()} GC!`
                );
                await refresh();
              } catch (e) {
                flash('err', errText(e));
                await refresh();
              } finally { setBusy(false); }
            }}
          >
            <CheckCircle2 size={16} />{' '}
            {busy
              ? 'Claiming…'
              : showScReward
              ? `Claim Free Daily Bonus Coin (+${rewardScAmt.toFixed(2)} SC)`
              : `Claim Free Daily Gold Coins (+${rewardGcAmt.toLocaleString()} GC)`}
          </button>
        ) : (
          <div className="cx-ok" style={{ margin: 0, width: '100%' }}>
            ✓ Today&apos;s Free Daily Bonus Coin has been claimed and credited to your wallet. Check back after 00:00 UTC tomorrow!
          </div>
        )}
      </div>
      {!entertainmentOnly && <p className="cx-note">Alternate mail-in entry: see the Official Sweepstakes Rules.</p>}

      <h3 style={{ color: '#ffd978', marginTop: 24 }}>State of residence</h3>
      <p className="cx-note">
        Current state: <b>{user?.state || 'Not set'}</b>. If your state is restricted or you selected the wrong one, you can choose another eligible US state below.
      </p>
      <div className="cx-row">
        <select
          className="cx-sel"
          aria-label="State of residence"
          value={selectedState}
          onChange={(e) => setSelectedState(e.target.value)}
        >
          <option value="">Select eligible US state</option>
          {eligibleStates.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button
          type="button"
          className="cx-btn sec"
          disabled={busy || !selectedState || selectedState === user?.state}
          onClick={async () => {
            setBusy(true);
            try {
              await api.updateState(selectedState);
              await refresh();
              flash('ok', `State updated to ${selectedState}.`);
            } catch (e) {
              flash('err', errText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Update state
        </button>
      </div>

      <h3 style={{ color: '#ffd978', marginTop: 24 }}>Responsible play</h3>
      <div className="cx-row">
        <select className="cx-sel" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select>
        <button className="cx-btn sec" disabled={busy} onClick={async () => { if (!window.confirm(`Block play and purchases for ${days} day(s)? This cannot be undone.`)) return; try { await api.selfExclude(days); flash('ok', 'Self-exclusion is active.'); } catch (e) { flash('err', errText(e)); } }}><Clock size={16} /> Take a break</button>
      </div>
    </div>
  );
}
