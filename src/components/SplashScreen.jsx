import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Play, Sparkles, Gift, ShieldCheck, Loader2 } from 'lucide-react';
import { THEME_ASSETS, SPLASH_CONFIG } from '../config/slotConfig';
import { soundEngine } from '../audio/soundEngine';
import { ambientMusicEngine } from '../audio/ambientMusicEngine';
import { audioManager } from '../audio/AudioManager';
import { assetPreloader } from '../services/assetPreloader';

function shouldRequestBrowserFullscreen() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    // Native Capacitor & Android System WebView apps are already full-viewport;
    // calling requestFullscreen() inside Android WebView can stall/recreate the Activity.
    if (window.Capacitor?.isNativePlatform?.()) return false;
    const ua = window.navigator?.userAgent || '';
    if (/;\s*wv\)/i.test(ua)) return false;
    if (document.fullscreenElement || document.webkitFullscreenElement) return false;
    return true;
  } catch {
    return false;
  }
}

export default function SplashScreen({ onEnterCasino }) {
  const [exiting, setExiting] = useState(false);
  const [preloadState, setPreloadState] = useState(() => assetPreloader.getState());
  const hasEnteredRef = useRef(false);
  const tapStartRef = useRef({ active: false, x: 0, y: 0 });

  useEffect(() => {
    const unsubscribe = assetPreloader.subscribe((state) => {
      setPreloadState(state);
    });
    return unsubscribe;
  }, []);

  const isReady = preloadState.isComplete;

  const handleEnter = useCallback(() => {
    if (hasEnteredRef.current) return;
    hasEnteredRef.current = true;

    // 1. Mark dismissed immediately BEFORE any side-effects (fullscreen/audio/scroll) so
    //    configuration changes or WebView activity recreations never bounce back to the splash.
    try {
      if (typeof window !== 'undefined') window.__dcSplashDismissed = true;
      sessionStorage.setItem('dc_session_splash_dismissed', 'true');
    } catch {}

    const pre = typeof document !== 'undefined' ? document.getElementById('preboot-splash') : null;
    if (pre) {
      pre.classList.remove('splash-exit');
      pre.style.display = 'none';
      pre.style.pointerEvents = 'none';
    }

    setExiting(true);

    // 2. Unlock Web Audio on the direct user gesture (required by iOS Safari & Android Chrome)
    //    Respects saved mute preferences — never forces audio when muted.
    try {
      soundEngine.init?.();
      ambientMusicEngine.unlock?.();
      audioManager.unlock?.();
      const audioState = audioManager.volume.getState();
      if (!audioState.masterMuted && !audioState.sfxMuted) {
        audioManager.rewards.playRewardReveal();
      }
    } catch {}

    // 3. Immediately hand control to the casino stage so touch/stylus entry never stalls on timers
    onEnterCasino?.();

    // 4. Optional browser fullscreen & address-bar collapse on web browsers only (never Android WebView)
    if (shouldRequestBrowserFullscreen()) {
      try {
        const docEl = document.documentElement;
        const requestFs =
          docEl.requestFullscreen ||
          docEl.webkitRequestFullscreen ||
          docEl.mozRequestFullScreen ||
          docEl.msRequestFullscreen;
        if (requestFs) {
          const fsResult = requestFs.call(docEl);
          if (fsResult && typeof fsResult.catch === 'function') {
            fsResult.catch(() => {});
          }
        }
      } catch {}

      try {
        window.scrollTo(0, 1);
        setTimeout(() => window.scrollTo(0, 0), 50);
      } catch {}
    }
  }, [onEnterCasino]);

  // Synchronize with persistent Frame-0 #preboot-splash shell so the LCP <img> node
  // painted by the HTML parser is never destroyed or re-decoded during React hydration.
  const prebootSplash = typeof document !== 'undefined' ? document.getElementById('preboot-splash') : null;
  const prebootDeck = typeof document !== 'undefined' ? document.getElementById('preboot-splash-deck') : null;

  useEffect(() => {
    if (!prebootSplash) return undefined;
    if (typeof window !== 'undefined' && window.__dcSplashDismissed) {
      prebootSplash.classList.remove('splash-exit');
      prebootSplash.style.display = 'none';
      prebootSplash.style.pointerEvents = 'none';
      onEnterCasino?.();
      return undefined;
    }
    prebootSplash.style.display = '';
    prebootSplash.style.pointerEvents = 'auto';
    prebootSplash.setAttribute('role', 'button');
    prebootSplash.setAttribute('tabindex', '0');

    return () => {
      prebootSplash.classList.remove('splash-exit');
      prebootSplash.style.display = 'none';
      prebootSplash.style.pointerEvents = 'none';
    };
  }, [prebootSplash, onEnterCasino]);

  // Keep aria-label fresh without detaching/re-attaching touch/click listeners on every preload tick
  useEffect(() => {
    if (!prebootSplash) return;
    prebootSplash.setAttribute(
      'aria-label',
      isReady ? 'Click anywhere to enter casino' : 'Click to enter casino'
    );
  }, [prebootSplash, isReady]);

  // Reliable cross-input dismissal (mouse click, finger touch, and Moto G Stylus pen taps)
  useEffect(() => {
    if (!prebootSplash) return undefined;

    const onSplashClick = () => {
      handleEnter();
    };
    const onSplashKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleEnter();
      }
    };
    const onPointerDown = (e) => {
      tapStartRef.current = { active: true, x: e.clientX || 0, y: e.clientY || 0 };
    };
    const onPointerUp = (e) => {
      const st = tapStartRef.current;
      if (!st.active) return;
      st.active = false;
      if (Math.abs((e.clientX || 0) - st.x) <= 28 && Math.abs((e.clientY || 0) - st.y) <= 28) {
        handleEnter();
      }
    };
    const onTouchStart = (e) => {
      const t = e.changedTouches?.[0];
      if (t) tapStartRef.current = { active: true, x: t.clientX || 0, y: t.clientY || 0 };
    };
    const onTouchEnd = (e) => {
      const st = tapStartRef.current;
      const t = e.changedTouches?.[0];
      if (!st.active || !t) return;
      st.active = false;
      if (Math.abs((t.clientX || 0) - st.x) <= 28 && Math.abs((t.clientY || 0) - st.y) <= 28) {
        handleEnter();
      }
    };

    prebootSplash.addEventListener('click', onSplashClick);
    prebootSplash.addEventListener('keydown', onSplashKeyDown);
    if (typeof window !== 'undefined' && window.PointerEvent) {
      prebootSplash.addEventListener('pointerdown', onPointerDown, { passive: true });
      prebootSplash.addEventListener('pointerup', onPointerUp, { passive: true });
    } else {
      prebootSplash.addEventListener('touchstart', onTouchStart, { passive: true });
      prebootSplash.addEventListener('touchend', onTouchEnd, { passive: true });
    }

    return () => {
      prebootSplash.removeEventListener('click', onSplashClick);
      prebootSplash.removeEventListener('keydown', onSplashKeyDown);
      if (typeof window !== 'undefined' && window.PointerEvent) {
        prebootSplash.removeEventListener('pointerdown', onPointerDown);
        prebootSplash.removeEventListener('pointerup', onPointerUp);
      } else {
        prebootSplash.removeEventListener('touchstart', onTouchStart);
        prebootSplash.removeEventListener('touchend', onTouchEnd);
      }
    };
  }, [prebootSplash, handleEnter]);

  // Clear static preboot deck placeholders before React portals interactive controls into it
  useEffect(() => {
    if (!prebootDeck) return;
    Array.from(prebootDeck.children).forEach((child) => {
      if (!child.hasAttribute('data-react-splash-deck')) {
        child.style.display = 'none';
      }
    });
  }, [prebootDeck]);

  const heroImageUrl =
    THEME_ASSETS.splashHeroImage ||
    '/assets/neon/dc_enterprises_splash_hd.webp';
  const heroFallbackUrl =
    THEME_ASSETS.splashHeroFallback ||
    '/assets/neon/dc_enterprises_splash_hd.jpg';

  const deckContent = (
    <>
      <aside
        data-react-splash-deck="true"
        className="ad-side-callout left-callout"
        onClick={handleEnter}
        role="button"
        tabIndex={0}
        aria-label="Welcome Bonus Perk"
      >
        <div className="callout-badge-header">
          <Gift size={13} /> {SPLASH_CONFIG.leftCalloutHeader}
        </div>
        <div className="callout-big-metric">{SPLASH_CONFIG.leftCalloutMetric}</div>
        <div className="callout-sub-label">{SPLASH_CONFIG.leftCalloutSub}</div>
        <div className="callout-fine-print">{SPLASH_CONFIG.leftCalloutFine}</div>
      </aside>

      {/* Sleek Bottom Enter CTA with Integrated Asset Loading Progress */}
      <div data-react-splash-deck="true" className="ad-hero-cta-bar">
        {/* Visual Gold & Sapphire Progress Bar */}
        <div className={`splash-preloader-panel ${isReady ? 'preloader-ready' : 'preloader-loading'}`}>
          <div className="splash-preloader-header">
            <span className="splash-preloader-stage">
              {!isReady ? (
                <>
                  <Loader2 size={13} className="preloader-spinner-icon" />
                  {preloadState.stage}
                </>
              ) : (
                <>
                  <Sparkles size={13} className="preloader-sparkle-gold" />
                  ALL 3D ASSETS LOADED
                </>
              )}
            </span>
            <span className="splash-preloader-pct">{preloadState.percent}%</span>
          </div>
          <div
            className="splash-preloader-track"
            role="progressbar"
            aria-valuenow={preloadState.percent}
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              className="splash-preloader-fill"
              style={{ width: `${preloadState.percent}%` }}
            >
              <div className="splash-preloader-shimmer" />
            </div>
          </div>
        </div>

        <button
          type="button"
          className="ad-enter-casino-btn ready-pulse"
          onClick={(e) => {
            e.stopPropagation();
            handleEnter();
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            handleEnter();
          }}
          aria-label="Enter Casino"
        >
          <span className="cta-shimmer-layer" />
          <Sparkles size={20} className="cta-sparkle-icon" />
          <span className="cta-enter-text">ENTER CASINO</span>
          <div className="cta-play-badge">
            <Play size={18} fill="#FDE68A" color="#FDE68A" />
          </div>
        </button>
        <span className="cta-tap-hint">
          {isReady ? 'TAP ANYWHERE TO PLAY' : `TAP TO ENTER CASINO (${preloadState.percent}% PRE-CACHED)`}
        </span>
      </div>

      <aside
        data-react-splash-deck="true"
        className="ad-side-callout right-callout"
        onClick={handleEnter}
        role="button"
        tabIndex={0}
        aria-label="Certified RTP Perk"
      >
        <div className="callout-badge-header">
          <ShieldCheck size={13} /> {SPLASH_CONFIG.rightCalloutHeader}
        </div>
        <div className="callout-big-metric">{SPLASH_CONFIG.rightCalloutMetric}</div>
        <div className="callout-sub-label">{SPLASH_CONFIG.rightCalloutSub}</div>
        <div className="callout-fine-print">{SPLASH_CONFIG.rightCalloutFine}</div>
      </aside>
    </>
  );

  if (prebootSplash && prebootDeck) {
    return createPortal(deckContent, prebootDeck);
  }

  return (
    <div
      className={`ad-creative-splash-root ${exiting ? 'splash-exit' : ''}`}
      onClick={handleEnter}
      onPointerUp={handleEnter}
      role="button"
      tabIndex={0}
      aria-label="Click anywhere to enter casino"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleEnter();
        }
      }}
    >
      {/* Ambient Blurred Backdrop */}
      <div
        className="ad-splash-ambient-bg"
        style={{ backgroundImage: `url('${heroImageUrl}')` }}
      />
      <div className="ad-splash-laser-grid" />
      <img
        ref={(el) => {
          if (el) el.setAttribute('fetchpriority', 'low');
        }}
        src={THEME_ASSETS.ambientSparksImage}
        alt=""
        className="splash-fx-sparks neon-fx-shift"
        draggable={false}
        loading="eager"
        fetchPriority="low"
        decoding="async"
      />

      {/* Hero Artwork Stage — Clean & Unobstructed */}
      <div className="ad-hero-artwork-stage">
        <div className="ad-hero-image-wrapper">
          <picture className="ad-hero-picture">
            <source srcSet={heroImageUrl} type="image/webp" />
            <img
              ref={(el) => {
                if (el) el.setAttribute('fetchpriority', 'high');
              }}
              src={heroFallbackUrl}
              alt="DC Enterprises Casino"
              className="ad-hero-artwork-img"
              width="1024"
              height="576"
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              draggable={false}
            />
          </picture>
        </div>

        {/* Bottom Promotional Deck: Welcome Bonus (Left) • ENTER CASINO (Center) • 90.0% RTP (Right) */}
        <div className="ad-splash-bottom-deck">
          {deckContent}
        </div>
      </div>
    </div>
  );
}
