import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Zap, Flame, Sparkles, Trophy, Shield, Swords } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { audioManager } from '../audio/AudioManager';
import { api } from '../services/cashierApi';
import PsdGoldNumber from './PsdGoldNumber';

/**
 * WRATH OF THE GODS: CELESTIAL OVERLOAD — ELEMENTAL BOSS WAVES
 * 100% Server-Authoritative via POST /api/game/bonus/:id/step (`game: 'celestial_overload'`).
 * - 3 Ancient Temple Bosses (Obsidian Colossus, Sandstorm Chimera, Eclipse Serpent)
 *   + Unlockable Sudden-Death Wave 4 Overdrive (Solar Apophis Apex for up to 2x Surge!)
 * - Player commands Anubis (Lightning ⚡) or Bastet (Solar Fire 🔥) each turn.
 * - Matching the Boss's Elemental Weakness deals 2× CRITICAL DAMAGE & escalates Combo Multiplier!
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

  const [bossState, setBossState] = useState(null);
  const [striking, setStriking] = useState(false);
  const [strikeAnim, setStrikeAnim] = useState(null); // { guardian, isCrit, damage, win }
  const [autoStrike, setAutoStrike] = useState(false);
  const [floatingToasts, setFloatingToasts] = useState([]);
  const [errorMsg, setErrorMsg] = useState(null);

  const isSC = currencyMode === 'SC';
  const unitsToDisplay = useCallback(
    (u) => (isSC ? Number(((Number(u) || 0) / 100).toFixed(2)) : Math.round(Number(u) || 0)),
    [isSC]
  );
  const formatPrize = useCallback(
    (val) => (isSC ? `$${Number(val || 0).toFixed(2)}` : Math.round(Number(val || 0)).toLocaleString()),
    [isSC]
  );

  // Initialize Boss-Wave session via server-authoritative /step endpoint
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    serverMetaRef.current = null;
    setBossState(null);
    setStriking(false);
    setStrikeAnim(null);
    setAutoStrike(false);
    setFloatingToasts([]);
    setErrorMsg(null);
    soundEngine.playBonusTrigger?.();

    (async () => {
      if (!bonusSessionId || !api.hasSession()) {
        onComplete?.({ totalWin: 0, balance: null, error: 'Bonus session requires server verification.' });
        return;
      }
      try {
        const res = await api.stepBonus(bonusSessionId, {
          game: 'celestial_overload',
          action: 'init',
        });
        if (cancelled) return;
        const b = res?.bonus;
        if (!b?.state) throw new Error('Invalid boss arena state.');
        setBossState(b.state);
        serverMetaRef.current = {
          totalWin: b.totalWin ?? 0,
          balance: b.balance ?? null,
          missions: b.missions ?? null,
          currency: b.currency || currencyMode,
        };
      } catch (e) {
        if (!cancelled) {
          setErrorMsg(e?.message || 'Unable to connect to Boss Arena.');
          onComplete?.({ totalWin: 0, balance: null, error: e?.message || 'Unable to verify bonus round.' });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, bonusSessionId, currencyMode]);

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

    const particles = Array.from({ length: 80 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 2.1,
      vy: -Math.random() * 2.4 - 0.7,
      radius: Math.random() * 3.2 + 1.2,
      color: Math.random() > 0.45 ? '#f59e0b' : '#00e5ff',
      alpha: Math.random() * 0.8 + 0.2,
      decay: Math.random() * 0.012 + 0.005,
    }));

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const grad = ctx.createRadialGradient(width * 0.5, height * 0.45, width * 0.08, width * 0.5, height * 0.5, width * 0.85);
      grad.addColorStop(0, 'rgba(59, 130, 246, 0.16)');
      grad.addColorStop(0.35, 'rgba(217, 119, 6, 0.14)');
      grad.addColorStop(0.7, 'rgba(124, 58, 237, 0.12)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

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

  const handleGuardianStrike = useCallback(
    async (guardian) => {
      if (!bonusSessionId || striking || !bossState || bossState.completed) return;
      setStriking(true);
      setErrorMsg(null);
      if (guardian === 'anubis') soundEngine.playThunderStrike?.();
      else soundEngine.playSolarFireball?.();

      try {
        const res = await api.stepBonus(bonusSessionId, {
          game: 'celestial_overload',
          action: 'strike',
          guardian,
        });
        const b = res?.bonus;
        if (!b?.state) return;
        const st = b.state;
        const strike = st.lastStrike;
        setBossState(st);
        serverMetaRef.current = {
          totalWin: b.totalWin ?? unitsToDisplay(st.totalWinUnits),
          balance: b.balance ?? serverMetaRef.current?.balance ?? null,
          missions: b.missions ?? serverMetaRef.current?.missions ?? null,
          currency: b.currency || currencyMode,
        };

        if (strike) {
          const wonAmt = unitsToDisplay((strike.strikeUnits || 0) + (strike.bossDefeatedBonus || 0));
          setStrikeAnim({
            id: Date.now(),
            guardian: strike.guardian,
            isCrit: strike.isCrit,
            damage: strike.damage,
            win: wonAmt,
          });
          setTimeout(() => setStrikeAnim(null), 700);
          if (strike.isCrit) {
            soundEngine.playBonusTrigger?.();
            audioManager.rewards.playMultiplierActivated(2);
          } else {
            soundEngine.playCoinTick?.(1);
            audioManager.rewards.playCoinCollect(0.7);
          }

          const tid = Date.now() + Math.random();
          setFloatingToasts((prev) => [
            ...prev.slice(-4),
            {
              id: tid,
              text: `${strike.isCrit ? '⚡ 2× CRIT!' : 'HIT'} -${strike.damage} HP`,
              sub: `+${formatPrize(wonAmt)} ${isSC ? 'SC' : 'GC'}`,
              isCrit: strike.isCrit,
            },
          ]);
          setTimeout(() => setFloatingToasts((prev) => prev.filter((x) => x.id !== tid)), 1400);
        }

        if (st.completed) {
          soundEngine.playWinCelebration?.('epic');
          audioManager.bonus.playFeatureCue('boss_defeat');
        }
      } catch (e) {
        setErrorMsg(e?.message || 'Strike failed.');
      } finally {
        setStriking(false);
      }
    },
    [bonusSessionId, striking, bossState, currencyMode, unitsToDisplay, formatPrize, isSC]
  );

  // Optional Auto-Strike mode (automatically strikes matching weakness every 780ms)
  useEffect(() => {
    if (!isOpen || !autoStrike || striking || !bossState || bossState.completed) return;
    const weakness = bossState.activeWave?.weakness || 'lightning';
    const bestGuardian = weakness === 'solar' ? 'bastet' : 'anubis';
    const tm = setTimeout(() => {
      handleGuardianStrike(bestGuardian);
    }, 780);
    return () => clearTimeout(tm);
  }, [isOpen, autoStrike, striking, bossState, handleGuardianStrike]);

  const handleCollect = () => {
    soundEngine.playButtonClick?.(660);
    const meta = serverMetaRef.current;
    onComplete?.({
      totalWin: meta?.totalWin ?? unitsToDisplay(bossState?.totalWinUnits || 0),
      balance: meta?.balance ?? null,
      missions: meta?.missions ?? null,
      currency: meta?.currency || currencyMode,
      mode: 'celestial_overload',
    });
  };

  if (!isOpen) return null;

  const activeWave = bossState?.activeWave || null;
  const totalDisplayWin = unitsToDisplay(bossState?.totalWinUnits || 0);
  const hpPct = activeWave ? Math.max(0, Math.round((activeWave.hp / Math.max(1, activeWave.maxHp)) * 100)) : 100;
  const weakIsLightning = activeWave?.weakness === 'lightning';

  return (
    <div className="celestial-overload-overlay" role="dialog" aria-modal="true">
      <canvas ref={canvasRef} className="celestial-storm-canvas" />

      <div className="celestial-overload-chamber">
        <header className="celestial-header">
          <div className="celestial-brand-badge">
            <Sparkles size={16} className="celestial-spark-icon" />
            <span>⚔️ ELEMENTAL BOSS WAVES • MATCH WEAKNESS FOR 2× CRIT &amp; WAVE 4 OVERDRIVE!</span>
            <button
              type="button"
              className={`bonus-autoplay-toggle-pill ${autoStrike ? 'autoplay-on' : 'autoplay-off'}`}
              onClick={() => {
                soundEngine.playButtonClick?.(580);
                setAutoStrike((p) => !p);
              }}
            >
              <Zap size={13} />
              <span>{autoStrike ? 'AUTO-BATTLE: ON' : 'MANUAL TACTICAL'}</span>
            </button>
          </div>

          <h2 className="celestial-title">
            <span className="celestial-lightning-text">WRATH OF THE GODS</span>
            <span className="celestial-fire-text">BOSS OVERLOAD</span>
          </h2>

          {/* Wave Progress Stepper */}
          {bossState?.waves && (
            <div className="overload-wave-stepper">
              {bossState.waves.map((w, idx) => {
                const isCurrent = idx === bossState.waveIndex && !bossState.completed;
                return (
                  <div
                    key={w.wave}
                    className={`overload-wave-pill ${w.defeated ? 'wave-defeated' : ''} ${
                      isCurrent ? 'wave-active' : ''
                    } ${w.isOverdrive ? 'wave-overdrive' : ''}`}
                  >
                    <span>{w.icon} W{w.wave}</span>
                    <small>{w.defeated ? '✓ SLAIN' : w.isOverdrive ? (w.unlocked ? '2× APEX' : '🔒 APEX') : w.name.split(' ')[0]}</small>
                  </div>
                );
              })}
            </div>
          )}

          <div className="celestial-hud-bar">
            <div className="celestial-hud-item">
              <span className="hud-label">TURNS LEFT</span>
              <span className="hud-val picks-count">{activeWave?.turnsLeft ?? 0}</span>
            </div>
            <div className="celestial-hud-item multiplier-item">
              <span className="hud-label">COMBO MULT</span>
              <span className="hud-val multiplier-val">{bossState?.comboMultiplier || 1}×</span>
            </div>
            <div className="celestial-hud-item win-total-item">
              <span className="hud-label">EARNED BANK (SAFE)</span>
              <div className="celestial-hud-digits">
                <PsdGoldNumber
                  value={isSC ? Number(totalDisplayWin).toFixed(2) : totalDisplayWin}
                  height={24}
                  gap={-2}
                />
              </div>
            </div>
          </div>

          <div className="celestial-status-banner">
            <Zap size={16} className="banner-zap-icon" />
            <span>{errorMsg || bossState?.lastEvent || 'UNSEALING ANCIENT TEMPLE BOSSES...'}</span>
            <Flame size={16} className="banner-flame-icon" />
          </div>
        </header>

        {/* Active Elemental Boss Combat Stage */}
        {bossState && !bossState.completed && activeWave && (
          <div className={`overload-boss-arena ${strikeAnim ? `boss-hit-${strikeAnim.guardian}` : ''}`}>
            <div className="overload-boss-card">
              <div className="overload-boss-top">
                <span className="overload-boss-wave-tag">
                  {activeWave.isOverdrive ? '👑 SUDDEN-DEATH WAVE 4 OVERDRIVE!' : `WAVE ${activeWave.wave} OF 3`}
                </span>
                <span className={`overload-weakness-badge ${weakIsLightning ? 'weak-lightning' : 'weak-solar'}`}>
                  {weakIsLightning ? '⚡ WEAK TO ANUBIS LIGHTNING (2× CRIT)' : '🔥 WEAK TO BASTET SOLAR FIRE (2× CRIT)'}
                </span>
              </div>

              <div className="overload-boss-emblem">
                <span className="overload-boss-icon">{activeWave.icon}</span>
                <div className="overload-boss-info">
                  <h3>{activeWave.name}</h3>
                  <div className="overload-hp-bar-outer">
                    <div className="overload-hp-bar-fill" style={{ width: `${hpPct}%` }} />
                    <span className="overload-hp-label">
                      <Shield size={13} /> SHIELD HP: {activeWave.hp} / {activeWave.maxHp}
                    </span>
                  </div>
                </div>
              </div>

              {floatingToasts.map((t) => (
                <div key={t.id} className={`overload-damage-float ${t.isCrit ? 'crit-float' : ''}`}>
                  <strong>{t.text}</strong>
                  <span>{t.sub}</span>
                </div>
              ))}
            </div>

            {/* Dual Guardian Command Buttons (48px+ touch targets) */}
            <div className="overload-command-grid">
              <button
                type="button"
                disabled={striking}
                onClick={() => handleGuardianStrike('anubis')}
                className={`overload-guardian-btn btn-anubis ${weakIsLightning ? 'weakness-match-glow' : ''}`}
              >
                <Zap size={22} />
                <div className="ogb-text">
                  <strong>COMMAND ANUBIS</strong>
                  <span>LIGHTNING KICK-FLIP {weakIsLightning ? '• 2.2× CRIT!' : '• 0.55× GLANCE (RESETS COMBO)'}</span>
                </div>
              </button>

              <button
                type="button"
                disabled={striking}
                onClick={() => handleGuardianStrike('bastet')}
                className={`overload-guardian-btn btn-bastet ${!weakIsLightning ? 'weakness-match-glow' : ''}`}
              >
                <Flame size={22} />
                <div className="ogb-text">
                  <strong>COMMAND BASTET</strong>
                  <span>SOLAR ROUNDHOUSE {!weakIsLightning ? '• 2.2× CRIT!' : '• 0.55× GLANCE (RESETS COMBO)'}</span>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Completion Overlay */}
        {bossState?.completed && (
          <div className="celestial-completion-card">
            <div className="completion-ribbon">
              <Trophy size={20} className="trophy-icon" />
              <span>
                {bossState.overdriveDoubled
                  ? '👑 WAVE 4 APEX OVERDRIVE CONQUERED!'
                  : `⚔️ ${bossState.bossesDefeated} TEMPLE BOSS${bossState.bossesDefeated === 1 ? '' : 'ES'} VANQUISHED!`}
              </span>
              <Trophy size={20} className="trophy-icon" />
            </div>

            <div className="completion-gold-total">
              <span className="gold-label">SERVER-VERIFIED BOSS BOUNTY</span>
              <div className="completion-gold-digits">
                <PsdGoldNumber
                  value={isSC ? Number(totalDisplayWin).toFixed(2) : totalDisplayWin}
                  height={48}
                  gap={-2}
                />
              </div>
              <span className="completion-usd-sub">
                {isSC
                  ? `+$${Number(totalDisplayWin).toFixed(2)} USD PRIZE VALUE`
                  : `+${totalDisplayWin.toLocaleString()} GOLD COINS CREDITED`}
              </span>
            </div>

            <button type="button" className="celestial-collect-btn" onClick={handleCollect}>
              <Swords size={18} />
              <span>COLLECT BOSS BOUNTY &amp; RETURN</span>
              <Sparkles size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
