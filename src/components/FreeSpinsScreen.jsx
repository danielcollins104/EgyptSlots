import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Sparkles,
  Flame,
  Crown,
  Trophy,
  CheckCircle2,
  Zap,
  RotateCw,
  FastForward,
} from 'lucide-react';
import {
  FREE_SPINS_CONFIG,
  BLACKLIGHT_FREE_SPINS_CONFIG,
  PAYLINES,
  THEME_ASSETS,
} from '../config/slotConfig';
import { soundEngine } from '../audio/soundEngine';
import { audioManager } from '../audio/AudioManager';
import { api } from '../services/cashierApi';
import PsdGoldNumber from './PsdGoldNumber';
import WinCelebrationSplash from './WinCelebrationSplash';

const COLS = 5;
const ROWS = 3;

function pickWeightedSymbol(pool) {
  const totalWeight = pool.reduce((acc, s) => acc + s.weight, 0);
  let r = Math.random() * totalWeight;
  for (const sym of pool) {
    r -= sym.weight;
    if (r <= 0) return sym;
  }
  return pool[pool.length - 1];
}

function generateFreeSpinsGrid() {
  const symbols = FREE_SPINS_CONFIG.symbols;
  return Array.from({ length: COLS }, () =>
    Array.from({ length: ROWS }, () => pickWeightedSymbol(symbols))
  );
}

export default function FreeSpinsScreen({
  isOpen,
  bonusSessionId = null,
  bonusMode = 'free_spins',
  blacklightLocked = false,
  initialSpins = 10,
  betAmount = 1,
  coinValue = 1.0,
  currencyMode = 'GC',
  linesCount = 15,
  lineBet = null,
  onComplete,
  onTriggerNestedBonus,
  onBlacklightChange,
}) {
  const isBlacklightSession = bonusMode === 'blacklight_turbo' || Boolean(blacklightLocked);
  const initialMultValue = isBlacklightSession
    ? (BLACKLIGHT_FREE_SPINS_CONFIG.winMultiplier || 3)
    : (FREE_SPINS_CONFIG.winMultiplier || 2);
  const [spinsRemaining, setSpinsRemaining] = useState(initialSpins);
  const [totalSpinsAwarded, setTotalSpinsAwarded] = useState(initialSpins);
  const [totalAccumulatedWin, setTotalAccumulatedWin] = useState(0);
  const [lastSpinWin, setLastSpinWin] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [spinningCols, setSpinningCols] = useState([false, false, false, false, false]);
  const [landedCols, setLandedCols] = useState([false, false, false, false, false]);
  const [currentGrid, setCurrentGrid] = useState(() => generateFreeSpinsGrid());
  const [winningLines, setWinningLines] = useState([]);
  const [winningCells, setWinningCells] = useState(new Set());
  const [explodingCells, setExplodingCells] = useState(new Set());
  const [cascadedCells, setCascadedCells] = useState(new Set());
  const [retriggerBanner, setRetriggerBanner] = useState(null);
  const [subBonusEvent, setSubBonusEvent] = useState(null);
  const [nestedPortalUnlocked, setNestedPortalUnlocked] = useState(false);
  const nestedPortalUnlockedRef = useRef(false);
  const [sessionMultiplier, setSessionMultiplier] = useState(initialMultValue);
  const sessionMultiplierRef = useRef(initialMultValue);
  const [stageShake, setStageShake] = useState(false);
  const [turboBonus, setTurboBonus] = useState(() => isBlacklightSession);
  const turboBonusRef = useRef(isBlacklightSession);
  const isBlacklightActive = Boolean(isBlacklightSession || turboBonus);
  const [isCompleted, setIsCompleted] = useState(false);
  const [countdown, setCountdown] = useState(1); // Snappy 1-sec intro countdown
  const [winStreak, setWinStreak] = useState(0);
  const [spinWinPop, setSpinWinPop] = useState(null);
  const [totalCardPulse, setTotalCardPulse] = useState(false);
  const [collectCountdown, setCollectCountdown] = useState(2);
  const totalWinRef = useRef(0);
  const subBonusesTriggeredRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onTriggerNestedBonusRef = useRef(onTriggerNestedBonus);
  onTriggerNestedBonusRef.current = onTriggerNestedBonus;
  const onBlacklightChangeRef = useRef(onBlacklightChange);
  onBlacklightChangeRef.current = onBlacklightChange;

  const isSC = currencyMode === 'SC';
  const autoLoopTimerRef = useRef(null);
  const multiplier = sessionMultiplier;

  useEffect(() => {
    const activeTurbo = isBlacklightSession ? true : turboBonus;
    turboBonusRef.current = activeTurbo;
    if (isBlacklightSession && !turboBonus) {
      setTurboBonus(true);
    }
  }, [turboBonus, isBlacklightSession]);

  useEffect(() => {
    const enabled = Boolean(isOpen && (isBlacklightSession || turboBonus));
    onBlacklightChangeRef.current?.(enabled);
    return () => {
      onBlacklightChangeRef.current?.(false);
    };
  }, [isOpen, isBlacklightSession, turboBonus]);

  const rollTape = useMemo(() => {
    const list = FREE_SPINS_CONFIG.symbols;
    return [...list, ...list];
  }, []);

  const triggerStageImpact = useCallback(() => {
    setStageShake(false);
    requestAnimationFrame(() => setStageShake(true));
    setTimeout(() => setStageShake(false), 480);
  }, []);

  // Evaluate Free Spins 15-Payline wins with active Solar Multiplier
  const evaluateFreeSpinsWins = useCallback(
    (grid, activeMult = sessionMultiplierRef.current) => {
      const wins = [];
      const winCoordSet = new Set();
      let totalCoinsWon = 0;
      const mult = activeMult || FREE_SPINS_CONFIG.winMultiplier || 2;

      // 1. Evaluate Active Paylines
      const activePaylines = PAYLINES.slice(0, linesCount || 15);
      for (const line of activePaylines) {
        const lineSymbols = line.rows.map((r, c) => grid[c][r]);
        if (!lineSymbols[0] || lineSymbols[0].isScatter) continue;

        // Find first regular or wild symbol
        let firstSym = null;
        for (let c = 0; c < COLS; c++) {
          const s = lineSymbols[c];
          if (!s || s.isScatter) break;
          if (!s.isWild) {
            firstSym = s;
            break;
          }
        }

        // Count contiguous matches from Reel 1
        let matchCount = 0;
        let hasWild = false;
        if (firstSym) {
          for (let c = 0; c < COLS; c++) {
            const s = lineSymbols[c];
            if (!s || s.isScatter) break;
            if (s.id === firstSym.id || s.isWild) {
              matchCount++;
              if (s.isWild) hasWild = true;
            } else {
              break;
            }
          }
        } else if (lineSymbols[0]?.isWild) {
          // Pure Wild chain
          for (let c = 0; c < COLS; c++) {
            if (lineSymbols[c]?.isWild) matchCount++;
            else break;
          }
          firstSym = lineSymbols[0];
        }

        if (firstSym && matchCount >= 3) {
          const basePayout = firstSym.payouts?.[matchCount] || 0;
          if (basePayout > 0) {
            const lineWin = basePayout * mult;
            totalCoinsWon += lineWin;
            const winCells = [];
            for (let c = 0; c < matchCount; c++) {
              winCoordSet.add(`${c}-${line.rows[c]}`);
              winCells.push([c, line.rows[c]]);
            }
            wins.push({
              line,
              symbol: firstSym,
              matchCount,
              lineWin,
              hasWild,
              cells: winCells,
            });
          }
        }
      }

      // 2. Evaluate Sun God Ra Retrigger Scatters (3+ Scatters required for extra free spins)
      const scatterCells = [];
      for (let c = 0; c < COLS; c++) {
        for (let r = 0; r < ROWS; r++) {
          if (grid[c][r]?.isScatter) {
            scatterCells.push([c, r]);
          }
        }
      }

      let scatterWinCoins = 0;
      let retriggeredSpins = 0;
      if (scatterCells.length >= 3) {
        retriggeredSpins = scatterCells.length >= 4 ? 5 : 3;
        scatterWinCoins = (scatterCells.length >= 4 ? 40 : 15) * mult;
        totalCoinsWon += scatterWinCoins;
        scatterCells.forEach(([c, r]) => winCoordSet.add(`${c}-${r}`));
        wins.unshift({
          line: {
            id: 'SCATTER',
            name: `${scatterCells.length}× Sun God Ra`,
            rows: [1, 1, 1, 1, 1],
            color: '#fbbf24',
          },
          symbol: { id: 'fs_retrigger', name: 'Sun God Ra Aureole' },
          matchCount: scatterCells.length,
          lineWin: scatterWinCoins,
          hasWild: false,
          isScatter: true,
          cells: scatterCells,
        });
      }

      return {
        wins,
        winCoordSet,
        totalCoinsWon,
        retriggeredSpins,
        scatterCount: scatterCells.length,
      };
    },
    [linesCount]
  );

  const spinsLeftRef = useRef(initialSpins);
  const totalAwardedRef = useRef(initialSpins);
  const isSpinningRef = useRef(false);
  const isCompletedRef = useRef(false);
  const winStreakRef = useRef(0);
  const executeAutoSpinRef = useRef();
  const hasStartedRef = useRef(false);
  const spinTimeoutsRef = useRef([]);
  const serverSpinsRef = useRef([]);
  const serverSpinIdxRef = useRef(0);
  const serverBonusMetaRef = useRef(null);
  const MAX_SESSION_SPINS = 35; // Safety cap to prevent runaway loops

  const symbolById = useMemo(() => {
    const m = new Map();
    for (const s of FREE_SPINS_CONFIG.symbols) m.set(s.id, s);
    return m;
  }, []);

  const clearAllSpinTimeouts = useCallback(() => {
    if (autoLoopTimerRef.current) {
      clearTimeout(autoLoopTimerRef.current);
      autoLoopTimerRef.current = null;
    }
    if (spinTimeoutsRef.current.length > 0) {
      spinTimeoutsRef.current.forEach((id) => clearTimeout(id));
      spinTimeoutsRef.current = [];
    }
  }, []);

  // Automated Spin Step: animates ONLY server-authoritative Free Spins frames returned by POST /api/game/bonus/:id/resolve.
  const executeAutoSpin = useCallback(() => {
    if (isCompletedRef.current || isSpinningRef.current) {
      return;
    }
    const serverSpins = serverSpinsRef.current || [];
    const frameIdx = serverSpinIdxRef.current;
    if (frameIdx >= serverSpins.length) {
      isCompletedRef.current = true;
      setIsSpinning(false);
      isSpinningRef.current = false;
      setIsCompleted(true);
      return;
    }
    const frame = serverSpins[frameIdx];
    serverSpinIdxRef.current = frameIdx + 1;

    isSpinningRef.current = true;
    setIsSpinning(true);
    setSpinningCols([true, true, true, true, true]);
    setLandedCols([false, false, false, false, false]);
    setRetriggerBanner(null);
    setSubBonusEvent(null);
    setWinningLines([]);
    setWinningCells(new Set());
    setExplodingCells(new Set());
    setCascadedCells(new Set());
    soundEngine.playSpinStart();
    audioManager.spin.onSpinInitiated({ isTurbo: turboBonusRef.current || isBlacklightSession });

    spinsLeftRef.current = Math.max(0, serverSpins.length - (frameIdx + 1));
    setSpinsRemaining(spinsLeftRef.current);

    const isFast = turboBonusRef.current || isBlacklightSession;
    const fallbackSym = FREE_SPINS_CONFIG.symbols[FREE_SPINS_CONFIG.symbols.length - 1];
    const nextGrid = (frame.grid || []).map((col) =>
      col.map((id) => symbolById.get(id) || fallbackSym)
    );
    const triggeredSubBonus = frame.subBonus || null;
    if (frame.multiplier) {
      sessionMultiplierRef.current = frame.multiplier;
      setSessionMultiplier(frame.multiplier);
    }

    const stopDelays = isFast ? [320, 420, 520, 620, 720] : [480, 660, 840, 1020, 1200];
    const evalDelay = isFast ? 780 : 1280;

    stopDelays.forEach((delay, colIdx) => {
      const stopTm = setTimeout(() => {
        if (isCompletedRef.current) return;
      audioManager.spin.onAllReelsStopped();
        setCurrentGrid((prev) => {
          const updated = [...prev];
          updated[colIdx] = nextGrid[colIdx];
          return updated;
        });

        setSpinningCols((prev) => {
          const n = [...prev];
          n[colIdx] = false;
          return n;
        });

        setLandedCols((prev) => {
          const n = [...prev];
          n[colIdx] = true;
          return n;
        });

        const hasSpecial = nextGrid[colIdx]?.some((s) => s.isWild || s.isScatter);
        try {
          soundEngine.playReelStop(colIdx, hasSpecial);
          audioManager.spin.onReelStopped(colIdx, { hasSpecial });
        } catch (_) {}

        const bounceTm = setTimeout(() => {
          setLandedCols((prev) => {
            const n = [...prev];
            n[colIdx] = false;
            return n;
          });
        }, 200);
        spinTimeoutsRef.current.push(bounceTm);
      }, delay);
      spinTimeoutsRef.current.push(stopTm);
    });

    // Display the server-verified wins after all 5 reels have landed
    const evalTm = setTimeout(() => {
      if (isCompletedRef.current) return;
      audioManager.spin.onAllReelsStopped();

      if (triggeredSubBonus) {
        setSubBonusEvent(triggeredSubBonus);
        if (triggeredSubBonus.type === 'blacklight_spin_upgrade') {
          totalAwardedRef.current = serverSpins.length;
          setTotalSpinsAwarded(serverSpins.length);
          spinsLeftRef.current = Math.max(0, serverSpins.length - serverSpinIdxRef.current);
          setSpinsRemaining(spinsLeftRef.current);
        }
        triggerStageImpact();
        try {
          soundEngine.playThunderStrike?.();
          soundEngine.playBonusTrigger?.();
        } catch (_) {}
      }

      const wins = (frame.wins || []).map((w) => {
        const paylineObj = PAYLINES.find((p) => p.id === w.lineId) || {
          id: w.lineId || 'SCATTER',
          name: w.isScatter ? `${w.matchCount}× Sun God Ra` : `Line ${w.lineId}`,
          rows: [1, 1, 1, 1, 1],
          color: '#fbbf24',
        };
        return {
          line: paylineObj,
          symbol: symbolById.get(w.symbolId) || { id: w.symbolId, name: w.symbolId },
          matchCount: w.matchCount,
          lineWin: isSC ? Number(((w.lineWinUnits || 0) / 100).toFixed(2)) : (w.lineWinUnits || 0),
          hasWild: Boolean(w.hasWild),
          isScatter: Boolean(w.isScatter),
          cells: w.cells || [],
        };
      });
      const winCoordSet = new Set();
      wins.forEach((w) => (w.cells || []).forEach(([c, r]) => winCoordSet.add(`${c}-${r}`)));

      const wonAmount = isSC
        ? Number(((frame.winUnits || 0) / 100).toFixed(2))
        : Math.round(frame.winUnits || 0);
      const retriggeredSpins = frame.retriggeredSpins || 0;
      const scatterCount = frame.scatterCount || 0;

      if (wonAmount > 0) {
        const nextStreak = winStreakRef.current + 1;
        winStreakRef.current = nextStreak;
        setWinStreak(nextStreak);

        setLastSpinWin(wonAmount);
        setTotalAccumulatedWin((prev) => {
          const next = isSC ? Number((prev + wonAmount).toFixed(2)) : prev + wonAmount;
          totalWinRef.current = next;
          return next;
        });
        setSpinWinPop(null);
        setWinningLines(wins);
        setWinningCells(winCoordSet);
        setTotalCardPulse(true);
        triggerStageImpact();
        soundEngine.playWin(false);

        const popId = Date.now();
        const winPopRevealTm = setTimeout(() => {
          if (isCompletedRef.current) return;
      audioManager.spin.onAllReelsStopped();
          setSpinWinPop({
            id: popId,
            amount: wonAmount,
            linesHit: wins.length,
            isBig: wonAmount >= betAmount * 5,
          });
          soundEngine.playWinCelebration(wonAmount >= betAmount * 5 ? 'big' : 'standard');
          audioManager.rewards.playOutcome({
            wager: 0,
            payout: wonAmount,
            isJackpot: false,
          });
        }, isFast ? 320 : 480);
        spinTimeoutsRef.current.push(winPopRevealTm);

        const explodeTm = setTimeout(() => {
          if (isCompletedRef.current) return;
      audioManager.spin.onAllReelsStopped();
          setExplodingCells(new Set(winCoordSet));
          try {
            soundEngine.playSolarFireball?.();
          } catch (_) {}
          const clearExTm = setTimeout(() => {
            if (isCompletedRef.current) return;
      audioManager.spin.onAllReelsStopped();
            setExplodingCells(new Set());
            setCascadedCells(new Set(winCoordSet));
          }, isFast ? 180 : 260);
          spinTimeoutsRef.current.push(clearExTm);
        }, isFast ? 220 : 340);
        spinTimeoutsRef.current.push(explodeTm);

        const pulseTm = setTimeout(() => setTotalCardPulse(false), 850);
        const popClearTm = setTimeout(() => setSpinWinPop((curr) => (curr?.id === popId ? null : curr)), isFast ? 1100 : 1350);
        spinTimeoutsRef.current.push(pulseTm, popClearTm);
      } else {
        winStreakRef.current = 0;
        setWinStreak(0);
        setLastSpinWin(0);
        setSpinWinPop(null);
      }

      if (retriggeredSpins > 0) {
        totalAwardedRef.current = serverSpins.length;
        setTotalSpinsAwarded(serverSpins.length);
        soundEngine.playBonusTrigger();
        audioManager.rewards.playMultiplierActivated(retriggeredSpins);
        setRetriggerBanner(`☀️ ${scatterCount}× SUN GOD RA SCATTERS! +${retriggeredSpins} EXTRA FREE SPINS!`);
      }

      if (serverSpinIdxRef.current >= serverSpins.length) {
        // Snap displayed total to exact server totalWin
        if (serverBonusMetaRef.current) {
          totalWinRef.current = serverBonusMetaRef.current.totalWin;
          setTotalAccumulatedWin(serverBonusMetaRef.current.totalWin);
        }
        isCompletedRef.current = true;
        setIsSpinning(false);
        isSpinningRef.current = false;
        const doneTm = setTimeout(() => {
          setIsCompleted(true);
          soundEngine.playWin(true);
          audioManager.rewards.playSpecialEventCompleted();
        }, isFast ? 700 : 950);
        spinTimeoutsRef.current.push(doneTm);
      } else {
        setIsSpinning(false);
        isSpinningRef.current = false;
        const nextSpinWait = isFast ? (wonAmount > 0 ? 1150 : 520) : (wonAmount > 0 ? 1400 : 650);
        autoLoopTimerRef.current = setTimeout(() => {
          if (!isCompletedRef.current && executeAutoSpinRef.current) {
            executeAutoSpinRef.current();
          }
        }, nextSpinWait);
      }
    }, evalDelay);
    spinTimeoutsRef.current.push(evalTm);
  }, [isSC, betAmount, symbolById, triggerStageImpact, isBlacklightSession]);

  executeAutoSpinRef.current = executeAutoSpin;

  const handleFinishAndCollect = useCallback(() => {
    soundEngine.playWin(true);
    const meta = serverBonusMetaRef.current;
    onCompleteRef.current?.({
      totalWin: meta?.totalWin ?? 0,
      balance: meta?.balance ?? null,
      currency: meta?.currency || currencyMode,
      mode: isBlacklightSession ? 'blacklight_turbo' : 'free_spins',
      totalSpinsPlayed: totalAwardedRef.current,
    });
  }, [currencyMode, isBlacklightSession]);

  // Resolve server-authoritative Free Spins payload once on open, then animate each server spin frame.
  useEffect(() => {
    if (!isOpen) {
      hasStartedRef.current = false;
      isCompletedRef.current = true;
      isSpinningRef.current = false;
      serverSpinsRef.current = [];
      serverSpinIdxRef.current = 0;
      serverBonusMetaRef.current = null;
      clearAllSpinTimeouts();
      return;
    }

    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    let cancelled = false;
    const resolveMode = isBlacklightSession ? 'blacklight_turbo' : 'free_spins';
    const baseMult = isBlacklightSession
      ? (BLACKLIGHT_FREE_SPINS_CONFIG.winMultiplier || 3)
      : (FREE_SPINS_CONFIG.winMultiplier || 2);
    spinsLeftRef.current = initialSpins;
    totalAwardedRef.current = initialSpins;
    isSpinningRef.current = false;
    isCompletedRef.current = false;
    winStreakRef.current = 0;
    subBonusesTriggeredRef.current = 0;
    nestedPortalUnlockedRef.current = false;
    sessionMultiplierRef.current = baseMult;
    serverSpinsRef.current = [];
    serverSpinIdxRef.current = 0;
    serverBonusMetaRef.current = null;

    if (isBlacklightSession) {
      turboBonusRef.current = true;
      setTurboBonus(true);
    }
    setSpinsRemaining(initialSpins);
    setTotalSpinsAwarded(initialSpins);
    setTotalAccumulatedWin(0);
    totalWinRef.current = 0;
    setLastSpinWin(0);
    setWinStreak(0);
    setSubBonusEvent(null);
    setNestedPortalUnlocked(false);
    setSessionMultiplier(baseMult);
    setIsCompleted(false);
    setCollectCountdown(2);
    setCountdown(1);

    let launchTm = null;
    (async () => {
      if (!bonusSessionId || !api.hasSession()) {
        onCompleteRef.current?.({ totalWin: 0, balance: null, error: 'Bonus session requires server verification.' });
        return;
      }
      try {
        const res = await api.resolveBonus(bonusSessionId, { mode: resolveMode });
        if (cancelled) return;
        const b = res?.bonus;
        const frames = b?.result?.spins || [];
        const firstMult = frames[0]?.multiplier || baseMult;
        serverBonusMetaRef.current = {
          totalWin: b?.totalWin ?? 0,
          balance: b?.balance ?? null,
          currency: b?.currency || currencyMode,
        };
        serverSpinsRef.current = frames;
        serverSpinIdxRef.current = 0;
        spinsLeftRef.current = frames.length;
        totalAwardedRef.current = frames.length;
        sessionMultiplierRef.current = firstMult;
        setSessionMultiplier(firstMult);
        setSpinsRemaining(frames.length);
        setTotalSpinsAwarded(frames.length);

        launchTm = setTimeout(() => {
          if (cancelled) return;
          setCountdown(0);
          executeAutoSpinRef.current?.();
        }, isBlacklightSession ? 850 : 950);
      } catch (e) {
        if (!cancelled) {
          onCompleteRef.current?.({ totalWin: 0, balance: null, error: e?.message || 'Unable to verify bonus round.' });
        }
      }
    })();

    return () => {
      cancelled = true;
      hasStartedRef.current = false;
      if (launchTm) clearTimeout(launchTm);
      clearAllSpinTimeouts();
    };
  }, [isOpen, bonusSessionId, initialSpins, isBlacklightSession, currencyMode, clearAllSpinTimeouts]);

  // Automatic Collect Countdown when Free Spins Complete (Snappy 2s countdown)
  useEffect(() => {
    if (!isOpen || !isCompleted) {
      setCollectCountdown(2);
      return;
    }
    setCollectCountdown(2);
    const interval = setInterval(() => {
      setCollectCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimeout(() => handleFinishAndCollect(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 900);
    return () => clearInterval(interval);
  }, [isOpen, isCompleted, handleFinishAndCollect]);

  if (!isOpen) return null;

  const hasWinningHighlight = winningCells.size > 0;

  return (
    <div
      className={`free-spins-stage-container ${stageShake ? 'fs-stage-impact-shake' : ''} ${
        isBlacklightActive ? 'fs-blacklight-active' : ''
      }`}
    >
      {/* Blacklight UV Neon Dripping Curtain & Cosmic Glow Field */}
      {isBlacklightActive && (
        <div className="fs-blacklight-field" aria-hidden="true">
          <div className="fs-blacklight-drip-bar">
            {Array.from({ length: 14 }, (_, i) => (
              <span key={i} className={`fs-blacklight-drip drip-${(i % 6) + 1}`} />
            ))}
          </div>
          <div className="fs-blacklight-orb orb-uv-1" />
          <div className="fs-blacklight-orb orb-uv-2" />
          <div className="fs-blacklight-orb orb-uv-3" />
        </div>
      )}

      {/* Background Animated Rays & Stars */}
      <img
        src="/assets/psd/fx_rays.png"
        alt=""
        className="fs-cosmic-rays"
        draggable={false}
      />
      <img
        src="/assets/psd/fx_sparks.png"
        alt=""
        className="fs-cosmic-sparks"
        draggable={false}
      />

      {/* Floating Solar Embers */}
      <div className="fs-embers-wrap">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={`fs-ember fs-ember-${i + 1}`} />
        ))}
      </div>

      {/* Free Spins Stage Header HUD */}
      <header className="fs-hud-header">
        <div className="fs-brand-tag">
          <Flame size={20} className="fs-flame-icon" />
          <div className="fs-title-group">
            <h2 className="fs-title">
              {isBlacklightActive ? BLACKLIGHT_FREE_SPINS_CONFIG.title : FREE_SPINS_CONFIG.title}
            </h2>
            <p className="fs-subtitle">
              {isBlacklightActive ? BLACKLIGHT_FREE_SPINS_CONFIG.subTitle : FREE_SPINS_CONFIG.subTitle}
            </p>
          </div>
          <button
            type="button"
            className={`bonus-autoplay-toggle-pill ${isBlacklightActive ? 'autoplay-on' : 'autoplay-off'}`}
            onClick={() => {
              soundEngine.playButtonClick?.(isBlacklightActive ? 880 : 680);
              if (isBlacklightSession) return;
              setTurboBonus((prev) => !prev);
            }}
            title={
              isBlacklightSession
                ? 'UV Blacklight Turbo Speed Locked ON for this bonus!'
                : 'Toggle Turbo Speed + Blacklight UV Mode'
            }
          >
            <FastForward size={14} />
            <span>
              {isBlacklightSession
                ? '⚡ UV BLACKLIGHT TURBO: LOCKED'
                : turboBonus
                ? '⚡ TURBO + BLACKLIGHT: ON'
                : '⚡ TURBO BLACKLIGHT'}
            </span>
          </button>
        </div>

        {/* Free Spins Metrics Bar */}
        <div className="fs-metrics-bar">
          {/* Spins Remaining Badge */}
          <div className="fs-metric-card spins-left-card">
            <div className="fs-metric-label">FREE SPINS LEFT</div>
            <div className="fs-spins-counter">
              <span className="fs-counter-num">{spinsRemaining}</span>
              <span className="fs-counter-total">/ {totalSpinsAwarded}</span>
            </div>
            <div className="fs-spin-progress-bar">
              <div
                className="fs-progress-fill"
                style={{
                  width: `${(spinsRemaining / totalSpinsAwarded) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Active Solar Multiplier Pill */}
          <div className={`fs-multiplier-badge ${multiplier > 2 ? 'fs-mult-overcharged' : ''}`}>
            <Zap size={16} className="zap-icon" />
            <span>{multiplier}× MULTIPLIER</span>
          </div>

          {/* Nested Portal Key Indicator if unlocked */}
          {nestedPortalUnlocked && (
            <div className="fs-multiplier-badge fs-portal-key-pill">
              <Crown size={16} className="zap-icon" />
              <span>🗝️ 3D BONUS VAULT QUEUED!</span>
            </div>
          )}

          {/* Running Total Won Counter */}
          <div className={`fs-metric-card total-won-card ${totalCardPulse ? 'fs-total-card-pulse' : ''}`}>
            <div className="fs-metric-label">RUNNING BONUS TOTAL</div>
            <div className="fs-running-digits">
              <PsdGoldNumber
                value={isSC ? totalAccumulatedWin.toFixed(2) : totalAccumulatedWin}
                height={34}
                gap={-2}
              />
              {spinWinPop && (
                <span key={spinWinPop.id} className="fs-running-delta-pill">
                  +{isSC ? `$${spinWinPop.amount.toFixed(2)}` : spinWinPop.amount.toLocaleString()}!
                </span>
              )}
            </div>
            <div className="fs-running-usd">
              {isSC
                ? `+$${totalAccumulatedWin.toFixed(2)} USD PRIZE`
                : `+${totalAccumulatedWin.toLocaleString()} GC`}
            </div>
          </div>
        </div>

        {/* Bonus-Within-A-Bonus Eruption Banner */}
        {subBonusEvent && (
          <div className="fs-sub-bonus-eruption-banner" role="status">
            <Zap size={18} className="frenzy-flame" />
            <div className="fs-sub-bonus-txt">
              <strong>{subBonusEvent.title}</strong>
              <span>{subBonusEvent.subtitle}</span>
            </div>
            <Flame size={18} className="frenzy-flame" />
          </div>
        )}

        {/* Retrigger Callout Banner */}
        {retriggerBanner && (
          <div className="fs-retrigger-banner">
            <Sparkles size={16} />
            <span>{retriggerBanner}</span>
            <Sparkles size={16} />
          </div>
        )}

        {/* Solar Frenzy Streak Callout Banner */}
        {winStreak >= 2 && (
          <div className="fs-solar-frenzy-badge">
            <Flame size={18} className="frenzy-flame" />
            <span>SOLAR FRENZY STREAK: {winStreak} CONSECUTIVE WINS!</span>
            <Flame size={18} className="frenzy-flame" />
          </div>
        )}
      </header>

      {/* Center Reel Cabinet Stage */}
      <main className="fs-cabinet-stage">
        <div className="fs-cabinet-frame-wrap">
          {/* Top Arch Solar Plaque */}
          <div className="fs-top-arch-badge">
            <Sparkles size={14} />
            <span>
              DC ENTERPRISES • {multiplier}× SOLAR ARENA{' '}
              {hasWinningHighlight ? `• ${winningLines.length} WINNING PAYLINE${winningLines.length > 1 ? 'S' : ''} LIT!` : ''}
            </span>
            <Sparkles size={14} />
          </div>

          {/* Celebratory Solar Spin Win Pop-Up Banner */}
          {spinWinPop && (
            <div
              key={spinWinPop.id}
              className={`fs-spin-win-celebration-pop ${spinWinPop.isBig ? 'is-big-solar-win' : ''}`}
              aria-live="polite"
            >
              <div className="fs-spin-pop-coins" aria-hidden="true">
                <span className="fsp-coin c1">🪙</span>
                <span className="fsp-coin c2">☀️</span>
                <span className="fsp-coin c3">💎</span>
                <span className="fsp-coin c4">🪙</span>
                <span className="fsp-coin c5">✨</span>
                <span className="fsp-coin c6">🪙</span>
              </div>
              <span className="fs-spin-pop-tag">
                {spinWinPop.isBig ? '💥 SUPERNOVA SOLAR HIT!' : '⚡ WINNING SPIN DETONATION!'} ({spinWinPop.linesHit}{' '}
                {spinWinPop.linesHit === 1 ? 'LINE' : 'LINES'} • {multiplier}× MULT)
              </span>
              <strong className="fs-spin-pop-amount">
                +{isSC ? `$${spinWinPop.amount.toFixed(2)} USD` : `${spinWinPop.amount.toLocaleString()} COINS`}
              </strong>
            </div>
          )}

          {/* 5×3 Free Spins Grid Window with SVG Laser Payline Overlay & Explosive Tile FX */}
          <div
            className={`fs-reel-window ${hasWinningHighlight ? 'fs-window-win-lit' : ''}`}
            onClick={() => {
              // Tapping the reels toggles 2x hyper speed or slams the next spin immediately
              if (!isSpinning && spinsRemaining > 0 && executeAutoSpinRef.current) {
                clearAllSpinTimeouts();
                executeAutoSpinRef.current();
              }
            }}
            title="Tap reels to fast-forward to next spin"
          >
            <div className="fs-grid-layout">
              {currentGrid.map((col, colIdx) => {
                const isColSpinning = spinningCols[colIdx];
                const isColLanded = landedCols[colIdx];

                if (isColSpinning) {
                  return (
                    <div
                      key={colIdx}
                      className="fs-reel-column is-column-spinning"
                    >
                      <div className="fs-reel-strip-scroller">
                        {rollTape.map((sym, rIdx) => (
                          <div
                            key={rIdx}
                            className="fs-symbol-tile strip-tile"
                            style={{
                              background: `radial-gradient(circle at 50% 45%, ${sym.tileBgStart} 0%, ${sym.tileBgEnd} 100%)`,
                              borderColor: sym.accentColor || '#fbbf24',
                            }}
                          >
                            <div className="fs-tile-gold-bezel" />
                            {sym.image ? (
                              <img
                                src={sym.image}
                                alt={sym.name}
                                className="fs-tile-3d-art"
                                draggable={false}
                              />
                            ) : (
                              <div className="fs-royal-letter-wrap">
                                <span
                                  className="fs-royal-letter-3d"
                                  style={{
                                    color: sym.gemHighlight || '#fef08a',
                                    textShadow: `0 2px 6px rgba(0,0,0,0.95), 0 0 12px ${sym.gemColor || '#f59e0b'}`,
                                  }}
                                >
                                  {sym.letter}
                                </span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={colIdx}
                    className={`fs-reel-column ${isColLanded ? 'col-landed-bounce' : ''}`}
                  >
                    {col.map((sym, rowIdx) => {
                      const cellKey = `${colIdx}-${rowIdx}`;
                      const isWinning = winningCells.has(cellKey);
                      const isExploding = explodingCells.has(cellKey);
                      const isCascaded = cascadedCells.has(cellKey);
                      const isSubBonusCell = subBonusEvent?.cells?.includes(cellKey);
                      const isDimmed = hasWinningHighlight && !isWinning && !isSubBonusCell;

                      return (
                        <div
                          key={rowIdx}
                          className={`fs-symbol-tile ${
                            sym.isWild ? 'wild-tile' : sym.isScatter ? 'scatter-tile' : ''
                          } ${isWinning ? 'winning-tile' : ''} ${
                            isExploding ? 'fs-tile-exploding' : ''
                          } ${isCascaded ? 'fs-tile-cascaded-in' : ''} ${
                            isSubBonusCell ? 'fs-tile-subbonus-hit' : ''
                          } ${isDimmed ? 'fs-tile-dimmed' : ''}`}
                          style={{
                            background: `radial-gradient(circle at 50% 45%, ${sym.tileBgStart} 0%, ${sym.tileBgEnd} 100%)`,
                            borderColor: isWinning
                              ? '#ffd700'
                              : sym.accentColor || '#fbbf24',
                          }}
                        >
                          {/* 3D Gold Extruded Bezel Frame */}
                          <div className="fs-tile-gold-bezel" />

                          {/* Blazing Phoenix Wild Flame Wings Aura */}
                          {sym.isWild && (
                            <div className="fs-phoenix-wild-auras" aria-hidden="true">
                              <div className="phoenix-wing-left" />
                              <div className="phoenix-wing-right" />
                              <div className="phoenix-core-flare" />
                            </div>
                          )}

                          {/* 3D Graphic Asset or Sculpted Royal Letter */}
                          {sym.image ? (
                            <img
                              src={sym.image}
                              alt={sym.name}
                              className="fs-tile-3d-art"
                              draggable={false}
                            />
                          ) : (
                            <div className="fs-royal-letter-wrap">
                              <span
                                className="fs-royal-letter-3d"
                                style={{
                                  color: sym.gemHighlight || '#fef08a',
                                  textShadow: `0 3px 8px rgba(0, 0, 0, 0.95), 0 0 14px ${sym.gemColor || '#f59e0b'}`,
                                }}
                              >
                                {sym.letter}
                              </span>
                            </div>
                          )}

                          {/* Minimal Corner Tag ONLY for Wild or Scatter */}
                          {(sym.isWild || sym.isScatter) && sym.badge && (
                            <div
                              className="fs-tile-badge"
                              style={{
                                background: sym.gemColor || '#fbbf24',
                                color: '#1a0e05',
                              }}
                            >
                              {sym.badge}
                            </div>
                          )}

                          {/* Winning Highlight Border Glow, Supernova Explosion & 8-Particle Shrapnel Burst */}
                          {(isWinning || isSubBonusCell) && (
                            <>
                              <div className="fs-winning-border-glow" />
                              <div className="fs-tile-win-micro-burst" aria-hidden="true">
                                <span className="fs-cell-burst-ring" />
                                <span className="fs-cell-burst-ring ring-2" />
                                <span className="fs-cell-spark s1">🪙</span>
                                <span className="fs-cell-spark s2">💥</span>
                                <span className="fs-cell-spark s3">🪙</span>
                                <span className="fs-cell-spark s4">💎</span>
                                <span className="fs-cell-spark s5">⚡</span>
                                <span className="fs-cell-spark s6">🔥</span>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Glowing SVG Laser Payline Highlight Overlay for Winning Free Spins */}
            {winningLines.length > 0 && (
              <svg
                className="fs-paylines-svg-overlay"
                viewBox="0 0 500 300"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <filter id="fsLaserGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                {winningLines.map((w, idx) => {
                  const rows = w.line?.rows || [1, 1, 1, 1, 1];
                  const lineColor = w.line?.color || '#ffd700';
                  const pts = rows
                    .map((r, c) => `${c * 100 + 50},${r * 100 + 50}`)
                    .join(' ');
                  const matchedPts = rows
                    .slice(0, w.matchCount || 3)
                    .map((r, c) => [c * 100 + 50, r * 100 + 50]);

                  return (
                    <g key={`${w.line?.id || idx}`} filter="url(#fsLaserGlow)">
                      {/* Outer neon laser beam */}
                      <polyline
                        points={pts}
                        fill="none"
                        stroke={lineColor}
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.88"
                      />
                      {/* Hot white core laser */}
                      <polyline
                        points={pts}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Glowing node rings on winning cells */}
                      {matchedPts.map(([cx, cy], nIdx) => (
                        <g key={nIdx}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r="11"
                            fill="#ffffff"
                            stroke={lineColor}
                            strokeWidth="4"
                          />
                        </g>
                      ))}
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Winning Payline Callout Pills */}
            {winningLines.length > 0 && (
              <div className="fs-winning-lines-strip" aria-live="polite">
                {winningLines.slice(0, 4).map((w, idx) => (
                  <span
                    key={`${w.line?.id || idx}`}
                    className="fs-win-line-chip"
                    style={{ borderColor: w.line?.color || '#ffd700' }}
                  >
                    <strong style={{ color: w.line?.color || '#ffd700' }}>
                      {w.isScatter ? '☀️ SCATTER' : `LINE #${w.line?.id}`}
                    </strong>
                    <span>
                      {w.matchCount}× {w.symbol?.letter || w.symbol?.name} (+{w.lineWin})
                    </span>
                  </span>
                ))}
              </div>
            )}

            {/* Snappy Initial Countdown Splash */}
            {countdown > 0 && (
              <div
                className="fs-intro-countdown-overlay"
                onClick={() => {
                  setCountdown(0);
                  if (executeAutoSpinRef.current) executeAutoSpinRef.current();
                }}
              >
                <div className="fs-intro-content">
                  <Flame size={48} className="intro-flame-icon" />
                  <h3 className="intro-title">
                    {isBlacklightActive
                      ? 'ENTERING UV BLACKLIGHT TURBO MODE!'
                      : 'LAUNCHING SOLAR FREE SPINS!'}
                  </h3>
                  <div className="intro-countdown-num">{countdown}</div>
                  <p className="intro-sub">
                    {isBlacklightActive
                      ? `${initialSpins} TURBO BLACKLIGHT SPINS • ${multiplier}× UV MULTIPLIER • NEON OVERDRIVE!`
                      : `${initialSpins} FAST FREE SPINS • ${multiplier}× MULTIPLIER • EXPLODING WINS!`}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Running Auto-Status Bar Below Reel Grid */}
          <div className="fs-running-status-bar">
            <div className="fs-status-left">
              <span className="status-dot-pulse" />
              <span>
                {isSpinning
                  ? `SPINNING FREE SPIN #${totalSpinsAwarded - spinsRemaining}...`
                  : spinsRemaining > 0
                  ? `FAST AUTO-SPIN ACTIVE (${spinsRemaining} LEFT • TAP REELS TO SLAM)`
                  : 'ALL FREE SPINS COMPLETED!'}
              </span>
            </div>
            <div className="fs-status-right">
              {lastSpinWin > 0 ? (
                <span className="last-win-text">
                  💥 WINNING SPIN: +{isSC ? `$${lastSpinWin.toFixed(2)}` : lastSpinWin.toLocaleString()}{' '}
                  ({winningLines.length} {winningLines.length === 1 ? 'LINE' : 'LINES'} • {multiplier}× MULT)
                </span>
              ) : (
                <span className="auto-running-tag">⚡ RAPID BONUS PLAY ACTIVE</span>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Completion Celebration Overlay */}
      {isCompleted && (
        <div className="fs-completed-overlay">
          <div className="fs-completed-modal">
            <div className="completed-crown-wrap">
              <Crown size={52} className="completed-crown-icon" />
            </div>
            <h2 className="completed-title">FREE SPINS COMPLETED!</h2>
            <p className="completed-desc">
              {nestedPortalUnlocked
                ? `All ${totalSpinsAwarded} Free Spins finished — AND your Golden Portal Key unlocks the 3D Bonus Chamber next!`
                : `All ${totalSpinsAwarded} Celestial Free Spins have finished.`}
            </p>

            <div className="completed-total-box">
              <span className="total-box-label">TOTAL ACCUMULATED WINNINGS:</span>
              <div className="total-box-digits">
                <PsdGoldNumber
                  value={
                    isSC
                      ? totalAccumulatedWin.toFixed(2)
                      : totalAccumulatedWin
                  }
                  height={56}
                  gap={-3}
                />
              </div>
              <span className="total-box-usd">
                {isSC
                  ? `+$${totalAccumulatedWin.toFixed(2)} USD REAL PRIZE`
                  : `+${totalAccumulatedWin.toLocaleString()} GOLD COINS`}
              </span>
            </div>

            <button
              className="fs-collect-bonus-btn"
              onClick={handleFinishAndCollect}
            >
              <CheckCircle2 size={20} />
              <span>
                {nestedPortalUnlocked
                  ? `👑 COLLECT & ENTER 3D BONUS CHAMBER IN ${collectCountdown}s!`
                  : `🎉 COLLECTING ${
                      isSC
                        ? `$${totalAccumulatedWin.toFixed(2)} USD`
                        : `${totalAccumulatedWin.toLocaleString()} COINS`
                    } IN ${collectCountdown}s (TAP NOW)`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
