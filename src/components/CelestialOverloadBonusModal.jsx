import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Zap, Flame, Sparkles, Trophy, Gem, ShieldAlert, Award, RotateCw } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { api } from '../services/cashierApi';
import PsdGoldNumber from './PsdGoldNumber';

/**
 * WRATH OF THE GODS: CELESTIAL OVERLOAD BONUS ROUND
 * Server-authoritative: resolves altar outcomes strictly via POST /api/game/bonus/:id/resolve.
 */
export default function CelestialOverloadBonusModal({
  isOpen,
  bonusSessionId = null,
  currentBet = 15,
  currencyMode = 'GC',
  onComplete,
}) {
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const serverMetaRef = useRef(null);
  const serverPicksRef = useRef([]);
  const pickIdxRef = useRef(0);

  // 6 Celestial Altars
  const [altars, setAltars] = useState([]);
  const [picksRemaining, setPicksRemaining] = useState(3);
  const [totalPicksGranted, setTotalPicksGranted] = useState(3);
  const [totalWinCoins, setTotalWinCoins] = useState(0);
  const [activeMultiplier, setActiveMultiplier] = useState(1);
  const [activeStrikeEffect, setActiveStrikeEffect] = useState(null);
  const [isCompleted, setIsCompleted] = useState(false);
  const [bannerMessage, setBannerMessage] = useState(
    '⚡ HARNESS THE DIVINE TEMPEST! CHOOSE A SACRED CELESTIAL ALTAR TO UNLEASH LIGHTNING & SOLAR FIRE!'
  );
  const [comboStreak, setComboStreak] = useState(0);
  const [lastElement, setLastElement] = useState(null);
  const [resonanceAlert, setResonanceAlert] = useState(null);
  const [floatingCoinToasts, setFloatingCoinToasts] = useState([]);
  const [hudWinPulse, setHudWinPulse] = useState(null);
  const [autoStrike, setAutoStrike] = useState(true);
  const [collectCountdown, setCollectCountdown] = useState(4);
  const collectFnRef = useRef(null);

  const isSC = currencyMode === 'SC';
  const roundPrize = useCallback(
    (val) => (isSC ? Number(Number(val).toFixed(2)) : Math.round(val)),
    [isSC]
  );
  const formatPrize = useCallback(
    (val) => (isSC ? `$${Number(val).toFixed(2)}` : Math.round(val).toLocaleString()),
    [isSC]
  );

  // Initialize from server-authoritative bonus session
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    serverMetaRef.current = null;
    serverPicksRef.current = [];
    pickIdxRef.current = 0;

    setAltars([]);
    setPicksRemaining(3);
    setTotalPicksGranted(3);
    setTotalWinCoins(0);
    setActiveMultiplier(1);
    setIsCompleted(false);
    setActiveStrikeEffect(null);
    setComboStreak(0);
    setLastElement(null);
    setResonanceAlert(null);
    setFloatingCoinToasts([]);
    setAutoStrike(true);
    setCollectCountdown(4);
    setBannerMessage('⚡ CONNECTING TO SERVER LEDGER TO UNSEAL SACRED ALTARS...');

    soundEngine.playBonusTrigger();

    (async () => {
      if (!bonusSessionId || !api.hasSession()) {
        onComplete?.({ totalWin: 0, balance: null, error: 'Bonus session requires server verification.' });
        return;
      }
      try {
        const res = await api.resolveBonus(bonusSessionId, { mode: 'celestial_overload' });
        if (cancelled) return;
        const b = res?.bonus;
        const board = b?.result?.board || [];
        const picks = b?.result?.picks || [];
        serverMetaRef.current = {
          totalWin: b?.totalWin ?? 0,
          balance: b?.balance ?? null,
          currency: b?.currency || currencyMode,
        };
        serverPicksRef.current = picks;
        pickIdxRef.current = 0;

        setAltars(
          board.map((item, idx) => ({
            ...item,
            id: idx,
            isRevealed: false,
            winAmount: isSC ? Number(((item.winUnits || 0) / 100).toFixed(2)) : Math.round(item.winUnits || 0),
            isStriking: false,
          }))
        );
        setPicksRemaining(picks.length);
        setTotalPicksGranted(picks.length);
        setBannerMessage('⚡ SACRED ALTARS UNSEALED! ANUBIS & BASTET ARE STRIKING FOR SERVER-VERIFIED REWARDS!');
      } catch (e) {
        if (!cancelled) {
          onComplete?.({ totalWin: 0, balance: null, error: e?.message || 'Unable to verify bonus round.' });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, bonusSessionId, isSC]);

  // Live Canvas Lightning & Fire Storm Particle System
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    // Particle pool for embers & electric sparks
    const particles = [];
    for (let i = 0; i < 90; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 2.2,
        vy: -Math.random() * 2.5 - 0.8,
        radius: Math.random() * 3.5 + 1.2,
        color: Math.random() > 0.45 ? '#f59e0b' : '#00e5ff',
        alpha: Math.random() * 0.8 + 0.2,
        decay: Math.random() * 0.012 + 0.005,
      });
    }

    // Branching Lightning Arc Generator
    const createLightningBolt = (x1, y1, x2, y2) => {
      const segments = [{ x1, y1, x2, y2 }];
      let currentDisplacement = 60;
      for (let iter = 0; iter < 4; iter++) {
        const nextSegs = [];
        for (let s = 0; s < segments.length; s++) {
          const seg = segments[s];
          const midX = (seg.x1 + seg.x2) / 2;
          const midY = (seg.y1 + seg.y2) / 2;
          const normalX = -(seg.y2 - seg.y1);
          const normalY = seg.x2 - seg.x1;
          const len = Math.hypot(normalX, normalY);
          const offset = (Math.random() - 0.5) * currentDisplacement;
          const px = midX + (len > 0 ? (normalX / len) * offset : 0);
          const py = midY + (len > 0 ? (normalY / len) * offset : 0);
          nextSegs.push({ x1: seg.x1, y1: seg.y1, x2: px, y2: py });
          nextSegs.push({ x1: px, y1: py, x2: seg.x2, y2: seg.y2 });
        }
        segments.splice(0, segments.length, ...nextSegs);
        currentDisplacement *= 0.52;
      }
      return segments;
    };

    let activeLightningBolts = [];
    let lightningCooldown = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      // 1. Billowing Cosmic Clouds & Nebulae
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        width * 0.08,
        width * 0.5,
        height * 0.5,
        width * 0.85
      );
      grad.addColorStop(0, 'rgba(59, 130, 246, 0.16)');
      grad.addColorStop(0.35, 'rgba(217, 119, 6, 0.14)');
      grad.addColorStop(0.7, 'rgba(124, 58, 237, 0.12)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // 2. Random Cascading Lightning Bolts
      lightningCooldown--;
      if (lightningCooldown <= 0) {
        if (Math.random() < 0.28) {
          const startX = Math.random() * width;
          const endX = startX + (Math.random() - 0.5) * 350;
          activeLightningBolts.push({
            segments: createLightningBolt(startX, 0, endX, height * (0.6 + Math.random() * 0.35)),
            life: 8,
            color: Math.random() > 0.3 ? '#00e5ff' : '#ffffff',
          });
        }
        lightningCooldown = Math.floor(Math.random() * 22 + 12);
      }

      // Draw active lightning bolts
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let b = activeLightningBolts.length - 1; b >= 0; b--) {
        const bolt = activeLightningBolts[b];
        ctx.strokeStyle = bolt.color;
        ctx.lineWidth = bolt.life > 4 ? 3 : 1.5;
        ctx.shadowColor = bolt.color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        bolt.segments.forEach((seg, i) => {
          if (i === 0) ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
        });
        ctx.stroke();
        bolt.life--;
        if (bolt.life <= 0) {
          activeLightningBolts.splice(b, 1);
        }
      }
      ctx.restore();

      // 3. Embers & Electric Sparks
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.alpha -= p.decay;

        if (p.alpha <= 0 || p.y < 0) {
          p.x = Math.random() * width;
          p.y = height + 10;
          p.alpha = Math.random() * 0.8 + 0.3;
          p.vx = (Math.random() - 0.5) * 2.2;
          p.vy = -Math.random() * 2.5 - 0.8;
        }

        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      animFrameRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isOpen]);

  // Altar Pick Handler — reveals the next server-determined altar outcome
  const handleAltarPick = useCallback(
    (altarId, e) => {
      if (isCompleted || picksRemaining <= 0) return;
      const serverPicks = serverPicksRef.current || [];
      const pIdx = pickIdxRef.current;
      if (pIdx >= serverPicks.length) return;
      const target = altars.find((a) => a.id === altarId);
      if (!target || target.isRevealed) return;

      const sPick = serverPicks[pIdx];
      pickIdxRef.current = pIdx + 1;

      soundEngine.playThunderStrike?.();
      setTimeout(() => soundEngine.playSolarFireball?.(), 140);
      setActiveStrikeEffect(altarId);
      setTimeout(() => setActiveStrikeEffect(null), 420);

      const isResonance = Boolean(sPick.resonance);
      if (isResonance) {
        setComboStreak((prev) => prev + 1);
        soundEngine.playBonusTrigger();
        setResonanceAlert(
          `⚡ ELEMENTAL RESONANCE! ${String(sPick.element).toUpperCase()} HARMONY AWARDS +1× MULTIPLIER SURGE!`
        );
        setTimeout(() => setResonanceAlert(null), 3500);
      } else {
        setComboStreak(1);
      }
      setLastElement(sPick.element);

      const nextPicks = Math.max(0, serverPicks.length - (pIdx + 1));
      setPicksRemaining(nextPicks);

      const winWithMultiplier = isSC
        ? Number(((sPick.awardedUnits || 0) / 100).toFixed(2))
        : Math.round(sPick.awardedUnits || 0);
      const nextMultiplier = sPick.multiplier || activeMultiplier;

      const rect = e?.currentTarget?.getBoundingClientRect();
      const spawnX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const spawnY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      const toastId = Date.now() + Math.random();

      setFloatingCoinToasts((prev) => [
        ...prev.slice(-6),
        {
          id: toastId,
          text: `+${formatPrize(winWithMultiplier)}`,
          subtitle: isResonance
            ? '⚡ ELEMENTAL HARMONY SURGE!'
            : `${String(sPick.name || target.name || 'ALTAR').toUpperCase()} WIN!`,
          x: spawnX,
          y: spawnY,
          isResonance,
        },
      ]);
      setHudWinPulse({ id: toastId, delta: winWithMultiplier, multBoost: 1 });
      setTimeout(() => setFloatingCoinToasts((prev) => prev.filter((item) => item.id !== toastId)), 1850);
      setTimeout(() => setHudWinPulse((curr) => (curr?.id === toastId ? null : curr)), 1500);

      setAltars((prev) =>
        prev.map((a) =>
          a.id === altarId
            ? { ...a, name: sPick.name || a.name, element: sPick.element || a.element, isRevealed: true, winAmount: winWithMultiplier }
            : a
        )
      );

      setTotalWinCoins((prev) =>
        nextPicks <= 0 && serverMetaRef.current
          ? serverMetaRef.current.totalWin
          : roundPrize(prev + winWithMultiplier)
      );
      setActiveMultiplier(nextMultiplier);
      setBannerMessage(
        `⚡ ${String(sPick.name || target?.title || 'DIVINE ALTAR').toUpperCase()} STRUCK! +${formatPrize(winWithMultiplier)} ${isSC ? 'SC' : 'COINS'} • ${nextMultiplier}× MULTIPLIER!`
      );
      soundEngine.playCoinTick(1);

      if (nextPicks <= 0) {
        setTimeout(() => {
          setIsCompleted(true);
          soundEngine.playWinCelebration('epic');
          setBannerMessage('👑 CELESTIAL OVERLOAD COMPLETED! SERVER-VERIFIED REWARD CREDITED!');
        }, 520);
      }
    },
    [altars, isCompleted, picksRemaining, activeMultiplier, isSC, roundPrize, formatPrize]
  );

  const handleCollectPrize = () => {
    soundEngine.playButtonClick(660);
    const meta = serverMetaRef.current;
    onComplete?.({
      totalWin: meta?.totalWin ?? 0,
      balance: meta?.balance ?? null,
      currency: meta?.currency || currencyMode,
      mode: 'celestial_overload',
    });
  };
  collectFnRef.current = handleCollectPrize;

  // Hands-Free Rapid Automatic Altar Strike Loop
  useEffect(() => {
    if (!isOpen || isCompleted || !autoStrike || picksRemaining <= 0 || activeStrikeEffect !== null) {
      return;
    }
    const unrevealed = altars.filter((a) => !a.isRevealed);
    if (unrevealed.length === 0) return;

    const tm = setTimeout(() => {
      const chosen = unrevealed[Math.floor(Math.random() * unrevealed.length)];
      if (chosen) {
        handleAltarPick(chosen.id, null);
      }
    }, 520);
    return () => clearTimeout(tm);
  }, [isOpen, isCompleted, autoStrike, picksRemaining, activeStrikeEffect, altars, handleAltarPick]);

  // Snappy 2s Automatic Collect Countdown when Celestial Overload Completes
  useEffect(() => {
    if (!isOpen || !isCompleted || !autoStrike) {
      setCollectCountdown(2);
      return;
    }
    setCollectCountdown(2);
    const interval = setInterval(() => {
      setCollectCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimeout(() => {
            if (collectFnRef.current) collectFnRef.current();
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 850);
    return () => clearInterval(interval);
  }, [isOpen, isCompleted, autoStrike]);

  if (!isOpen) return null;

  return (
    <div className="celestial-overload-overlay" role="dialog" aria-modal="true">
      {/* Background Animated Canvas (Cascading Lightning & Solar Embers) */}
      <canvas ref={canvasRef} className="celestial-storm-canvas" />

      {/* Main Modal Chamber Container */}
      <div className="celestial-overload-chamber">
        {/* Top Header & Divine Title */}
        <header className="celestial-header">
          <div className="celestial-brand-badge">
            <Sparkles size={16} className="celestial-spark-icon" />
            <span>✨ ROYAL BONUS CELEBRATION • 100% GUARANTEED PRIZES!</span>
            <button
              type="button"
              className={`bonus-autoplay-toggle-pill ${autoStrike ? 'autoplay-on' : 'autoplay-off'}`}
              onClick={() => {
                soundEngine.playButtonClick(580);
                setAutoStrike((prev) => !prev);
              }}
            >
              <Zap size={13} />
              <span>{autoStrike ? 'AUTO-STRIKE: ON' : 'AUTO-STRIKE: PAUSED'}</span>
            </button>
          </div>

          <h2 className="celestial-title">
            <span className="celestial-lightning-text">WRATH OF THE GODS</span>
            <span className="celestial-fire-text">CELESTIAL OVERLOAD</span>
          </h2>

          <div className="celestial-hud-bar">
            <div className="celestial-hud-item">
              <span className="hud-label">PICKS REMAINING</span>
              <span className="hud-val picks-count">{picksRemaining}</span>
            </div>

            <div className={`celestial-hud-item multiplier-item ${hudWinPulse ? 'celestial-hud-pulse' : ''}`}>
              <span className="hud-label">GOD MULTIPLIER</span>
              <span className="hud-val multiplier-val">{activeMultiplier}×</span>
              {hudWinPulse && (
                <span key={hudWinPulse.id} className="celestial-hud-delta-tag">
                  +{hudWinPulse.multBoost}× UP!
                </span>
              )}
            </div>

            <div className={`celestial-hud-item win-total-item ${hudWinPulse ? 'celestial-hud-pulse' : ''}`}>
              <span className="hud-label">TOTAL CELESTIAL WIN</span>
              <div className="celestial-hud-digits">
                <PsdGoldNumber
                  value={isSC ? Number(totalWinCoins).toFixed(2) : totalWinCoins}
                  height={24}
                  gap={-2}
                />
                {hudWinPulse && (
                  <span key={hudWinPulse.id} className="celestial-hud-delta-tag gold-delta">
                    +{formatPrize(hudWinPulse.delta)}!
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Elemental Resonance Callout Toast */}
          {resonanceAlert && (
            <div className="celestial-resonance-banner">
              <Zap size={18} className="zap-pulse-icon" />
              <span>{resonanceAlert}</span>
              <Flame size={18} className="flame-pulse-icon" />
            </div>
          )}

          {/* Dynamic Status / Lore Banner */}
          <div className="celestial-status-banner">
            <Zap size={16} className="banner-zap-icon" />
            <span>{bannerMessage}</span>
            <Flame size={16} className="banner-flame-icon" />
          </div>
        </header>

        {/* 6 Mystical 3D Interactive Celestial Altars */}
        <div className="celestial-altars-grid">
          {altars.map((altar) => {
            const isStrikingThis = activeStrikeEffect === altar.id;
            return (
              <div
                key={altar.id}
                className={`celestial-altar-card ${altar.isRevealed ? 'revealed' : ''} ${
                  isStrikingThis ? 'under-strike' : ''
                } altar-${altar.element}`}
                onClick={(e) => handleAltarPick(altar.id, e)}
                role="button"
                tabIndex={altar.isRevealed || isCompleted ? -1 : 0}
                aria-label={altar.isRevealed ? `${altar.title} revealed` : `Altar ${altar.id + 1}`}
              >
                {/* Electric Strike Flash & Dual Convergence FX */}
                {isStrikingThis && (
                  <div className="altar-strike-flash">
                    <div className="altar-convergence-beam-anubis" />
                    <div className="altar-convergence-beam-bastet" />
                    <div className="altar-lightning-blast" />
                    <div className="altar-solar-supernova" />
                  </div>
                )}

                {/* Floating Mystic Energy Shield / Cover */}
                {!altar.isRevealed ? (
                  <div className="altar-sealed-content">
                    <div className="altar-pedestal-ring" />
                    <div className="altar-sigil-orb">
                      <span className="altar-sigil-icon">{altar.icon}</span>
                    </div>
                    <span className="altar-callout">TAP TO STRIKE</span>
                  </div>
                ) : (
                  /* Revealed Cosmic Prize with Celebratory Coin & Sparkle Micro-Burst */
                  <div className="altar-revealed-content">
                    <div className="altar-revealed-coin-burst" aria-hidden="true">
                      <span className="arc-coin c1">🪙</span>
                      <span className="arc-coin c2">⚡</span>
                      <span className="arc-coin c3">💎</span>
                      <span className="arc-coin c4">🪙</span>
                      <span className="arc-coin c5">🔥</span>
                      <span className="arc-coin c6">🪙</span>
                    </div>
                    <div className="revealed-element-tag">{String(altar?.element || 'divine').toUpperCase()}</div>
                    <div className="revealed-icon">{altar.icon}</div>
                    <div className="revealed-title">{altar.name}</div>
                    <div className="revealed-win-amount">
                      <PsdGoldNumber
                        value={isSC ? Number(altar.winAmount).toFixed(2) : altar.winAmount}
                        height={20}
                        gap={-2}
                      />
                    </div>
                    <div className="revealed-multiplier-boost">
                      +{altar.bonusMult}× MULTIPLIER BOOST
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating Altar Coin Toasts with 3D Coin Fountain */}
        {floatingCoinToasts.map((toast) => (
          <div
            key={toast.id}
            className={`celestial-flying-coin-toast ${toast.isResonance ? 'resonance-toast' : ''}`}
            style={{ left: toast.x, top: toast.y }}
          >
            <div className="toast-coin-fountain" aria-hidden="true">
              <span className="toast-coin-p p1">🪙</span>
              <span className="toast-coin-p p2">⚡</span>
              <span className="toast-coin-p p3">💎</span>
              <span className="toast-coin-p p4">🪙</span>
              <span className="toast-coin-p p5">🔥</span>
              <span className="toast-coin-p p6">🪙</span>
            </div>
            {toast.subtitle && (
              <span className="celestial-toast-subtitle">{toast.subtitle}</span>
            )}
            <span className="celestial-toast-main">{toast.text}</span>
          </div>
        ))}

        {/* Completion Celebration Overlay & Collect Prize Button */}
        {isCompleted && (
          <div className="celestial-completion-card">
            <div className="completion-ribbon">
              <Trophy size={20} className="trophy-icon" />
              <span>DIVINE VICTORY ACHIEVED!</span>
              <Trophy size={20} className="trophy-icon" />
            </div>

            <h3 className="completion-headline">THE TEMPLE BLESSINGS HAVE BEEN BESTOWED</h3>

            <div className="completion-gold-total">
              <span className="gold-label">TOTAL ACCUMULATED REWARD</span>
              <div className="completion-gold-digits">
                <PsdGoldNumber
                  value={isSC ? Number(totalWinCoins).toFixed(2) : totalWinCoins}
                  height={48}
                  gap={-2}
                />
              </div>
              <span className="completion-usd-sub">
                {isSC
                  ? `+$${Number(totalWinCoins).toFixed(2)} USD REAL PRIZE VALUE`
                  : `+${totalWinCoins.toLocaleString()} GOLD COINS`}
              </span>
            </div>

            <button
              type="button"
              className="celestial-collect-btn"
              onClick={handleCollectPrize}
            >
              <Sparkles size={18} />
              <span>
                {autoStrike
                  ? `🎉 AUTO-COLLECTING WINNINGS IN ${collectCountdown}s (TAP TO CLAIM NOW)`
                  : 'COLLECT CELESTIAL WIN & RETURN'}
              </span>
              <Sparkles size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
