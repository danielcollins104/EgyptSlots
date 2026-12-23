import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import gsap from 'gsap';
import {
  Sparkles,
  Flame,
  Compass,
  Gem,
  CheckCircle2,
  RotateCw,
  Crown,
  Zap,
  Star,
  Coins,
  Sun,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { BONUS_CONFIG, BONUS_JACKPOT_TIERS } from '../config/slotConfig';
import { soundEngine } from '../audio/soundEngine';
import { audioManager } from '../audio/AudioManager';
import { api } from '../services/cashierApi';
import PsdGoldNumber from './PsdGoldNumber';

function roundCurrencyVal(val, isSC) {
  return isSC ? Number(Number(val).toFixed(2)) : Math.round(val);
}

function buildVaultBoard(currentBet, isSC = false) {
  const styles = BONUS_CONFIG.vaultTileStyles;
  const templates = BONUS_CONFIG.vaultPrizeTemplates;
  const regularTemplates = templates.filter((t) => t.kind !== 'jackpot');
  const miniJp = templates.find((t) => t.jackpotId === 'mini') || regularTemplates[0];
  const minorJp = templates.find((t) => t.jackpotId === 'minor') || regularTemplates[0];
  const majorJp = templates.find((t) => t.jackpotId === 'major') || regularTemplates[0];

  // Build a weighted 12-tile board so Major/Minor jackpots only appear on the board occasionally
  const selectedTemplates = [...regularTemplates];
  while (selectedTemplates.length < 11) {
    selectedTemplates.push(regularTemplates[selectedTemplates.length % regularTemplates.length]);
  }
  const jpRoll = Math.random();
  if (jpRoll < 0.04) {
    selectedTemplates.push(majorJp);
  } else if (jpRoll < 0.18) {
    selectedTemplates.push(minorJp);
  } else {
    selectedTemplates.push(miniJp);
  }

  const pool = selectedTemplates.map((tpl) => ({
    ...tpl,
    baseCoins: roundCurrencyVal(currentBet * tpl.betMult, isSC),
  }));

  // Shuffle Fisher-Yates
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.map((prize, idx) => {
    const style = styles[idx % styles.length];
    return {
      id: idx,
      ...style,
      prize,
      picked: false,
      awardedCoins: 0,
    };
  });
}

function buildHoldSpinBoard(currentBet, isSC = false) {
  const table = BONUS_CONFIG.holdSpin?.coinTable || [];
  const pickRandomCoin = () => {
    let r = Math.random();
    for (const c of table) {
      r -= c.chance;
      if (r <= 0) return { ...c, coins: roundCurrencyVal(c.mult * currentBet, isSC) };
    }
    const last = table[table.length - 1] || { mult: 1, label: '1× BET', icon: '/assets/symbols/high/high_scarab_no_frame.png', color: '#10b981' };
    return { ...last, coins: roundCurrencyVal(last.mult * currentBet, isSC) };
  };

  const cells = Array.from({ length: 15 }, (_, id) => ({
    id,
    locked: false,
    coin: null,
    isNew: false,
  }));

  // Pick 3 initial random unique cell indexes
  const initialIdxs = [];
  const targetInitial = BONUS_CONFIG.holdSpin?.initialCoins || 3;
  while (initialIdxs.length < targetInitial) {
    const rand = Math.floor(Math.random() * 15);
    if (!initialIdxs.includes(rand)) initialIdxs.push(rand);
  }

  let initialWin = 0;
  initialIdxs.forEach((idx) => {
    const coin = pickRandomCoin();
    cells[idx] = { id: idx, locked: true, coin, isNew: true };
    initialWin = roundCurrencyVal(initialWin + coin.coins, isSC);
  });

  return { cells, initialWin };
}

export default function BonusGameModal({
  bonusSession,
  currentBet,
  coinValue,
  currencyMode = 'GC',
  onCompleteBonus,
  onLaunchCelestialOverload,
}) {
  // Navigation: 'doors' | 'holdspin' | 'vault' | 'wheel' | 'ascension'
  const [activeTab, setActiveTab] = useState('doors');

  // Game 1: 3D Pick Vault State
  const [picksLeft, setPicksLeft] = useState(bonusSession?.initialPicks || 5);
  const [vaultMultiplier, setVaultMultiplier] = useState(bonusSession?.startingMultiplier || 1);
  const [vaultTiles, setVaultTiles] = useState([]);
  const [vaultWinCoins, setVaultWinCoins] = useState(0);
  const [wonJackpots, setWonJackpots] = useState([]);
  const [vaultBanner, setVaultBanner] = useState(BONUS_CONFIG.vaultDefaultBanner);
  const [burstTiles, setBurstTiles] = useState(new Set());
  const [floatingPrizes, setFloatingPrizes] = useState([]);
  const [multiplierBlaze, setMultiplierBlaze] = useState(false);
  const [jackpotCelebration, setJackpotCelebration] = useState(null);

  // Game 2: 3-Ring Concentric Fortune Wheel State
  const [wheelSpinsLeft, setWheelSpinsLeft] = useState(bonusSession?.wheelSpins || 3);
  const [wheelMultiplier, setWheelMultiplier] = useState(bonusSession?.startingMultiplier || 1);
  const [wheelRing, setWheelRing] = useState(1);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [wheelWinCoins, setWheelWinCoins] = useState(0);
  const [wheelBanner, setWheelBanner] = useState(BONUS_CONFIG.wheelDefaultBanner);
  const [activeWedgeIdx, setActiveWedgeIdx] = useState(null);
  const [wheelWinPop, setWheelWinPop] = useState(null);

  // Interactive Server-Authoritative Tactical States (Standalone 3-Floor Vault & Forked Ascension)
  const [tacticalVault, setTacticalVault] = useState(null);
  const [tacticalAscension, setTacticalAscension] = useState(null);
  const [tacticalBusy, setTacticalBusy] = useState(false);
  const [armSolarShield, setArmSolarShield] = useState(false);
  const [armAnkhShield, setArmAnkhShield] = useState(false);
  const tacticalMissionsRef = useRef(null);
  const isStandaloneTacticalVault = bonusSession?.defaultGame === 'vault';
  const isStandaloneTacticalAscension = bonusSession?.defaultGame === 'ascension';

  const effectiveCurrency = bonusSession?.currency || currencyMode;
  const isSC = effectiveCurrency === 'SC';
  const effectiveBet = Number(bonusSession?.bet || currentBet || (isSC ? 0.15 : 15));
  const roundWin = useCallback(
    (val) => roundCurrencyVal(val, isSC),
    [isSC]
  );
  const formatAmt = useCallback(
    (val) => (isSC ? Number(val || 0).toFixed(2) : Math.round(Number(val || 0)).toLocaleString()),
    [isSC]
  );
  const unitLabel = isSC ? 'SC' : 'COINS';

  // Game 3: Pharaoh's Stone-Locked Hold & Win Respins State (5x3 = 15 cells)
  const [hwCells, setHwCells] = useState([]);
  const [hwStoneSealed, setHwStoneSealed] = useState([true, true, true, true, true, false, false, false, false, false, false, false, false, false, false]);
  const [hwCursedCell, setHwCursedCell] = useState(null);
  const [hwModifierBanner, setHwModifierBanner] = useState(null);
  const [hwSpinsLeft, setHwSpinsLeft] = useState(3);
  const [hwTotalWin, setHwTotalWin] = useState(0);
  const [hwIsSpinning, setHwIsSpinning] = useState(false);
  const [hwCompleted, setHwCompleted] = useState(false);
  const [hwEntered, setHwEntered] = useState(false);
  const [hwBanner, setHwBanner] = useState(
    '⚡ AUTOMATIC HOLD & WIN ACTIVE — ORBS LOCK & RESET RESPINS TO 3!'
  );
  const [hwRespinResetPop, setHwRespinResetPop] = useState(false);
  const [hwRoundNum, setHwRoundNum] = useState(0);

  // Refs for Hold & Win Automatic Sequence Loop
  const hwCellsRef = useRef([]);
  const hwSpinsLeftRef = useRef(3);
  const hwTotalWinRef = useRef(0);
  const hwIsSpinningRef = useRef(false);
  const hwCompletedRef = useRef(false);
  const hwRescuesUsedRef = useRef(0);
  const hwAutoTimerRef = useRef(null);
  const hwStepFnRef = useRef(null);

  // Game 4: Ascension of Ra (Crash Multiplier Run)
  const [raStep, setRaStep] = useState(-1);
  const [raFlying, setRaFlying] = useState(false);
  const [raCrashed, setRaCrashed] = useState(false);
  const [raCashedOut, setRaCashedOut] = useState(false);
  const [raWinCoins, setRaWinCoins] = useState(0);
  const [raFlightsLeft, setRaFlightsLeft] = useState(2);
  const [raShieldActive, setRaShieldActive] = useState(true);
  const raShieldActiveRef = useRef(true);
  const [raBanner, setRaBanner] = useState("THE SUN CHARIOT OF RA IS READY TO ASCEND THROUGH THE 8 CELESTIAL GATES!");
  const [raGateBurstStep, setRaGateBurstStep] = useState(null);
  const [raCashoutShower, setRaCashoutShower] = useState(false);

  // Universal Footer Total Pulse & Delta Micro-Animation
  const [footerWinPulse, setFooterWinPulse] = useState(null);
  const [bonusStageShake, setBonusStageShake] = useState(false);

  // Hands-Free Automatic Celebration Mode (Default: ON so bonus rounds play out automatically like a Free Money Party!)
  const [autoPlayBonus, setAutoPlayBonus] = useState(true);
  const autoPlayBonusRef = useRef(true);
  const [doorsCountdown, setDoorsCountdown] = useState(1);
  const [tourFinishedCountdown, setTourFinishedCountdown] = useState(null);

  const pickTileFnRef = useRef(null);
  const spinWheelFnRef = useRef(null);
  const startAscensionFnRef = useRef(null);
  const completeBonusFnRef = useRef(null);
  const vaultRefillingRef = useRef(false);
  const vaultDynamiteUsedRef = useRef(false);
  const hwOverchargeUsedRef = useRef(false);
  const serverBonusRef = useRef(null);
  const serverWheelIdxRef = useRef(0);
  const serverVaultPickIdxRef = useRef(0);
  const serverHwRoundIdxRef = useRef(0);
  const serverRaFlightIdxRef = useRef(0);
  const activeRaFlightRef = useRef(null);
  const [serverTotalWin, setServerTotalWin] = useState(null);
  const [serverBonusReady, setServerBonusReady] = useState(false);

  const unitsToCoins = useCallback(
    (u) => (isSC ? Number(((Number(u) || 0) / 100).toFixed(2)) : Math.round(Number(u) || 0)),
    [isSC]
  );

  const decorateHoldCoin = useCallback(
    (srvCoin) => {
      const table = BONUS_CONFIG.holdSpin?.coinTable || [];
      const match =
        table.find((c) => srvCoin.jackpotId && c.jackpotId === srvCoin.jackpotId) ||
        table.find((c) => c.label === srvCoin.label) ||
        table.find((c) => c.mult === srvCoin.mult) ||
        table[0] || {
          icon: '/assets/symbols/high/high_scarab_no_frame.png',
          color: '#10b981',
        };
      return {
        ...match,
        type: srvCoin.type || match.type || 'coins',
        modifier: srvCoin.modifier || null,
        mult: srvCoin.mult ?? match.mult ?? 1,
        label: srvCoin.label || match.label || 'COIN',
        jackpotId: srvCoin.jackpotId || match.jackpotId || null,
        coins: unitsToCoins(srvCoin.units),
        boosted: Boolean(srvCoin.boosted),
      };
    },
    [unitsToCoins]
  );

  const triggerBonusShake = useCallback(() => {
    setBonusStageShake(false);
    requestAnimationFrame(() => setBonusStageShake(true));
    setTimeout(() => setBonusStageShake(false), 420);
  }, []);

  useEffect(() => {
    autoPlayBonusRef.current = autoPlayBonus;
  }, [autoPlayBonus]);

  const spawnFloatingWinBurst = useCallback((text, subtitle = 'BONUS WIN!', opts = {}) => {
    const id = Date.now() + Math.random();
    const x = opts.x ?? window.innerWidth * (0.42 + Math.random() * 0.16);
    const y = opts.y ?? window.innerHeight * (0.42 + Math.random() * 0.12);
    setFloatingPrizes((prev) => [
      ...prev.slice(-8),
      {
        id,
        text,
        subtitle,
        x,
        y,
        isJackpot: Boolean(opts.isJackpot),
        variant: opts.variant || 'gold',
      },
    ]);
    if (opts.deltaCoins && opts.deltaCoins > 0) {
      setFooterWinPulse({
        id,
        delta: opts.deltaCoins,
        label: subtitle,
      });
      setTimeout(() => {
        setFooterWinPulse((curr) => (curr?.id === id ? null : curr));
      }, 1500);
    }
    setTimeout(() => {
      setFloatingPrizes((prev) => prev.filter((item) => item.id !== id));
    }, 1850);
  }, []);

  const wheelCanvasRef = useRef(null);
  const wheelRotationRef = useRef({ deg: 0 });
  const raTimerRef = useRef(null);
  const wedges = BONUS_CONFIG.wheelWedges;
  const ascensionNodes = BONUS_CONFIG.ascension?.nodes || [2, 3, 5, 8, 15, 30, 50, 100];
  const ascensionCrashProbs = BONUS_CONFIG.ascension?.crashProb || [0.08, 0.12, 0.15, 0.20, 0.28, 0.38, 0.50, 0.65];

  useEffect(() => {
    if (!bonusSession) {
      if (raTimerRef.current) clearTimeout(raTimerRef.current);
      if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);
      hwIsSpinningRef.current = false;
      hwCompletedRef.current = true;
      return;
    }
    const initialTab = bonusSession.defaultGame || 'doors';
    const isInteractiveStand = initialTab === 'vault' || initialTab === 'ascension';
    setActiveTab(initialTab);
    setHwEntered(initialTab === 'holdspin');
    // Default standalone tactical Vault & Ascension to manual choice mode so players make real risk decisions!
    setAutoPlayBonus(!isInteractiveStand);
    autoPlayBonusRef.current = !isInteractiveStand;
    setTacticalVault(null);
    setTacticalAscension(null);
    setTacticalBusy(false);
    setArmSolarShield(false);
    setArmAnkhShield(false);
    tacticalMissionsRef.current = null;
    setWheelRing(1);
    setHwStoneSealed([true, true, true, true, true, false, false, false, false, false, false, false, false, false, false]);
    setHwCursedCell(null);
    setHwModifierBanner(null);
    setDoorsCountdown(3);
    setTourFinishedCountdown(null);
    vaultRefillingRef.current = false;
    vaultDynamiteUsedRef.current = false;
    hwOverchargeUsedRef.current = false;
    setPicksLeft(bonusSession.initialPicks || 5);
    setVaultMultiplier(bonusSession.startingMultiplier || 1);
    setVaultTiles(buildVaultBoard(effectiveBet, isSC));
    setVaultWinCoins(0);
    setWonJackpots([]);
    setVaultBanner(
      `UNLOCKED VIA ${bonusSession.triggerReason}! PICK ${
        bonusSession.initialPicks || 5
      } 3D TILES OR SPIN THE 3D WHEEL!`
    );

    setWheelSpinsLeft(bonusSession.wheelSpins || 3);
    setWheelMultiplier(bonusSession.startingMultiplier || 1);
    setWheelSpinning(false);
    setWheelWinCoins(0);
    setActiveWedgeIdx(null);
    wheelRotationRef.current.deg = 0;

    // Initialize Hold & Win
    if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);
    const hwInit = buildHoldSpinBoard(effectiveBet, isSC);
    hwCellsRef.current = hwInit.cells;
    hwSpinsLeftRef.current = 3;
    hwTotalWinRef.current = hwInit.initialWin;
    hwIsSpinningRef.current = false;
    hwCompletedRef.current = false;
    hwRescuesUsedRef.current = 0;
    setHwCells(hwInit.cells);
    setHwSpinsLeft(3);
    setHwTotalWin(hwInit.initialWin);
    setHwIsSpinning(false);
    setHwCompleted(false);
    setHwRoundNum(0);
    setHwBanner(
      '⚡ AUTOMATIC HOLD & WIN COMMENCING — EVERY NEW ORB RESETS RESPINS TO 3!'
    );

    // Initialize Ascension of Ra
    setRaStep(-1);
    setRaFlying(false);
    setRaCrashed(false);
    setRaCashedOut(false);
    setRaWinCoins(0);
    setRaFlightsLeft(bonusSession.flightsCount || 2);
    setRaShieldActive(true);
    raShieldActiveRef.current = true;
    // Resolve authoritative 3D Bonus Chamber payout on the server immediately
    let cancelled = false;
    serverBonusRef.current = null;
    serverWheelIdxRef.current = 0;
    serverVaultPickIdxRef.current = 0;
    serverHwRoundIdxRef.current = 0;
    serverRaFlightIdxRef.current = 0;
    activeRaFlightRef.current = null;
    setServerTotalWin(null);
    setServerBonusReady(false);
    if (bonusSession.sessionId && api.hasSession()) {
      // Standalone Vault & Ascension use interactive multi-step server API (`/step`)!
      if (bonusSession.defaultGame === 'vault' || bonusSession.defaultGame === 'ascension') {
        api
          .stepBonus(bonusSession.sessionId, {
            game: bonusSession.defaultGame,
            action: 'init',
          })
          .then((res) => {
            if (cancelled) return;
            const b = res?.bonus;
            if (!b?.state) return;
            serverBonusRef.current = b;
            if (b.missions) tacticalMissionsRef.current = b.missions;
            if (bonusSession.defaultGame === 'vault') {
              setTacticalVault(b.state);
              setVaultBanner(b.state.lastEvent || '3-FLOOR RELIC VAULT UNSEALED!');
              if (b.completed) setServerTotalWin(b.totalWin ?? 0);
            } else {
              setTacticalAscension(b.state);
              setRaBanner(b.state.lastEvent || 'CHOOSE SAFE NILE OR STORM DUAT!');
              if (b.completed) setServerTotalWin(b.totalWin ?? 0);
            }
            setServerBonusReady(true);
          })
          .catch(() => {
            if (!cancelled) {
              onCompleteBonus?.({ totalWin: 0, balance: null, error: 'Unable to initialize tactical bonus session.' });
            }
          });
      } else {
      api
        .resolveBonus(bonusSession.sessionId, {
          mode: 'bonus_chamber',
          game: bonusSession.defaultGame || 'doors',
        })
        .then((res) => {
          if (cancelled) return;
          const b = res?.bonus;
          if (!b) return;
          serverBonusRef.current = b;
          if (b.missions) tacticalMissionsRef.current = b.missions;
          setServerTotalWin(b.totalWin ?? 0);

          // 1. Hydrate Vault tiles & exact server pick count
          const srvVault = b.result?.vault;
          const srvBoard = srvVault?.board;
          if (Array.isArray(srvBoard) && srvBoard.length > 0) {
            const styles = BONUS_CONFIG.vaultTileStyles;
            setVaultTiles(
              srvBoard.map((item, idx) => ({
                id: idx,
                ...styles[idx % styles.length],
                prize: {
                  kind: item.kind,
                  betMult: item.betMult || 1,
                  label: item.label,
                  jackpotId: item.jackpotId || undefined,
                  baseCoins: roundCurrencyVal(effectiveBet * (item.betMult || 1), isSC),
                },
                picked: false,
                awardedCoins: 0,
              }))
            );
          }
          if (Array.isArray(srvVault?.picks) && srvVault.picks.length > 0) {
            setPicksLeft(srvVault.picks.length);
          }

          // 2. Hydrate Fortune Wheel spin count & ring 1
          const srvWheelSpins = b.result?.wheel?.spins;
          if (Array.isArray(srvWheelSpins) && srvWheelSpins.length > 0) {
            setWheelSpinsLeft(srvWheelSpins.length);
          }
          setWheelRing(1);

          // 3. Hydrate Stone-Locked Hold & Win 5x3 initial locked orbs from server
          const srvHs = b.result?.holdspin;
          if (srvHs && Array.isArray(srvHs.initialLocked)) {
            const initialSealed = srvHs.stoneRowInitiallySealed
              ? [true, true, true, true, true, false, false, false, false, false, false, false, false, false, false]
              : Array(15).fill(false);
            setHwStoneSealed(initialSealed);
            const cells = Array.from({ length: 15 }, (_, id) => ({
              id,
              locked: false,
              coin: null,
              isNew: false,
            }));
            let initWin = 0;
            for (const orb of srvHs.initialLocked) {
              const idx = Math.max(0, Math.min(14, Number(orb.cellIndex) || 0));
              const coin = decorateHoldCoin(orb);
              cells[idx] = { id: idx, locked: true, coin, isNew: true };
              initWin = roundCurrencyVal(initWin + coin.coins, isSC);
            }
            hwCellsRef.current = cells;
            hwSpinsLeftRef.current = 3;
            hwTotalWinRef.current = initWin;
            hwIsSpinningRef.current = false;
            hwCompletedRef.current = false;
            setHwCells(cells);
            setHwSpinsLeft(3);
            setHwTotalWin(initWin);
            setHwCompleted(false);
          }

          // 4. Hydrate Ascension of Ra flight count from server
          const srvFlights = b.result?.ascension?.flights;
          if (Array.isArray(srvFlights) && srvFlights.length > 0) {
            setRaFlightsLeft(srvFlights.length);
          }

          setServerBonusReady(true);
        })
        .catch(() => {
          if (!cancelled) {
            onCompleteBonus?.({ totalWin: 0, balance: null, error: 'Unable to verify bonus session.' });
          }
        });
      }
    } else {
      onCompleteBonus?.({ totalWin: 0, balance: null, error: 'Bonus session requires server verification.' });
    }
    return () => {
      cancelled = true;
    };
  }, [bonusSession, effectiveBet, isSC, decorateHoldCoin]);

  useEffect(() => {
    if (activeTab === 'holdspin') {
      setHwEntered(true);
    }
  }, [activeTab]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (raTimerRef.current) clearTimeout(raTimerRef.current);
      if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);
    };
  }, []);

  // Draw the 3D Brushed-Gold & Cabochon-Gemstone Fortune Wheel onto Canvas
  const drawWheelCanvas = useCallback(() => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = size * 0.45;
    const sliceRad = (Math.PI * 2) / wedges.length;

    ctx.clearRect(0, 0, size, size);

    // Outer 3D Gold Bezel Rim
    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;

    const rimGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
    rimGrad.addColorStop(0, '#fffbeb');
    rimGrad.addColorStop(0.25, '#fde047');
    rimGrad.addColorStop(0.55, '#d97706');
    rimGrad.addColorStop(0.85, '#78350f');
    rimGrad.addColorStop(1, '#fef08a');

    ctx.beginPath();
    ctx.arc(0, 0, outerR + 14, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();
    ctx.restore();

    // Draw the 12 Jewel-Toned Velvet Wedges
    wedges.forEach((w, i) => {
      const startAngle = -Math.PI / 2 - sliceRad / 2 + i * sliceRad;
      const endAngle = startAngle + sliceRad;
      const midAngle = (startAngle + endAngle) / 2;

      ctx.save();
      ctx.translate(cx, cy);

      const wGrad = ctx.createRadialGradient(0, 0, outerR * 0.15, 0, 0, outerR);
      wGrad.addColorStop(0, w.bgEnd);
      wGrad.addColorStop(0.7, w.bgStart);
      wGrad.addColorStop(1, '#090214');

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, outerR, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = wGrad;
      ctx.fill();

      // Brushed 24k Gold Rib Divider
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fde047';
      ctx.stroke();

      // Highlight active winning wedge
      if (activeWedgeIdx === i) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }

      // Draw Perimeter Cabochon Gemstone on the outer gold bezel for this wedge
      const gx = Math.cos(midAngle) * (outerR + 7);
      const gy = Math.sin(midAngle) * (outerR + 7);
      ctx.save();
      ctx.translate(gx, gy);
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = w.gemColor;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#fffbeb';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-2, -2, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = w.gemHi;
      ctx.fill();
      ctx.restore();

      // Draw Wedge Text & Multiplier
      ctx.rotate(midAngle);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const displayMult =
        w.type === 'coins' ? `${w.mult * wheelMultiplier}× BET` : w.label;

      ctx.font = "900 13.5px 'Cinzel Decorative', 'Amarante', 'Cinzel', serif";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#090214';
      ctx.strokeText(displayMult, outerR - 18, 0);
      ctx.fillStyle = w.type === 'jackpot' || w.type === 'upgrade' ? '#fde047' : '#ffffff';
      ctx.fillText(displayMult, outerR - 18, 0);

      ctx.restore();
    });

    // Concentric Ring 2 (Middle Sapphire) & Ring 3 (Inner Sovereign Gold) Visual Tracks
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.64, 0, Math.PI * 2);
    ctx.lineWidth = wheelRing >= 2 ? 4 : 2;
    ctx.strokeStyle = wheelRing >= 2 ? '#38bdf8' : 'rgba(56, 189, 248, 0.35)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.38, 0, Math.PI * 2);
    ctx.lineWidth = wheelRing >= 3 ? 4.5 : 2;
    ctx.strokeStyle = wheelRing >= 3 ? '#fde047' : 'rgba(253, 224, 71, 0.35)';
    ctx.stroke();

    // Inner Gold Hub
    ctx.beginPath();
    ctx.arc(0, 0, 50, 0, Math.PI * 2);
    ctx.fillStyle = wheelRing >= 3 ? '#78350f' : wheelRing === 2 ? '#1e3a8a' : '#451a03';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = wheelRing >= 3 ? '#fef08a' : wheelRing === 2 ? '#38bdf8' : '#fde047';
    ctx.stroke();
    ctx.restore();

    // Preserve rotation state
    if (wheelCanvasRef.current) {
      wheelCanvasRef.current.style.transform = `rotate(${wheelRotationRef.current.deg}deg)`;
    }
  }, [wedges, wheelMultiplier, activeWedgeIdx, wheelRing]);

  useEffect(() => {
    drawWheelCanvas();
    const raf = requestAnimationFrame(drawWheelCanvas);
    const tm = setTimeout(drawWheelCanvas, 60);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(tm);
    };
  }, [drawWheelCanvas, activeTab]);

  const jackpotsWithValues = useMemo(() => {
    return BONUS_JACKPOT_TIERS.map((tier) => ({
      ...tier,
      coins: roundWin(tier.baseMultiplier * effectiveBet),
    }));
  }, [effectiveBet, roundWin]);

  // Automatic Hold & Win Respin Sequence Loop when entering the Hold & Win tab
  useEffect(() => {
    if (!bonusSession || !serverBonusReady || activeTab !== 'holdspin') {
      if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);
      return;
    }
    if (hwCompletedRef.current || hwIsSpinningRef.current || hwSpinsLeftRef.current <= 0) {
      return;
    }
    hwAutoTimerRef.current = setTimeout(() => {
      if (hwStepFnRef.current) {
        hwStepFnRef.current();
      }
    }, 380);
    return () => {
      if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);
    };
  }, [bonusSession, serverBonusReady, activeTab, hwCompleted]);

  // Auto-claim Jackpot Celebration Popup after 1.3s so hands-free celebration never stalls
  useEffect(() => {
    if (!jackpotCelebration || !autoPlayBonus) return;
    const tm = setTimeout(() => {
      setJackpotCelebration(null);
    }, 1300);
    return () => clearTimeout(tm);
  }, [jackpotCelebration, autoPlayBonus]);

  // Helper: Next unplayed chamber in the Royal Chakra Portals
  const nextChamberId = useMemo(() => {
    const order = [
      !hwCompleted ? 'holdspin' : null,
      picksLeft > 0 ? 'vault' : null,
      wheelSpinsLeft > 0 ? 'wheel' : null,
      raFlightsLeft > 0 ? 'ascension' : null,
    ].filter(Boolean);
    return order.find((id) => id !== activeTab) || order[0] || null;
  }, [hwCompleted, picksLeft, wheelSpinsLeft, raFlightsLeft, activeTab]);

  // 1. ROYAL CHAKRA PORTALS: Clear 3-second Auto-Start Countdown so player sees all 4 Egyptian doors before entering
  useEffect(() => {
    if (!bonusSession || !serverBonusReady || activeTab !== 'doors' || !autoPlayBonus || !nextChamberId) {
      setDoorsCountdown(3);
      return;
    }
    setDoorsCountdown(3);
    const interval = setInterval(() => {
      setDoorsCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimeout(() => {
            soundEngine.playButtonClick?.(620);
            setActiveTab(nextChamberId);
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [bonusSession, serverBonusReady, activeTab, autoPlayBonus, nextChamberId]);

  // 2. SACRED RELIC VAULT: Auto-pick only in non-tactical / doors mode (standalone tactical vault puts player in control!)
  useEffect(() => {
    if (!bonusSession || !serverBonusReady || activeTab !== 'vault' || !autoPlayBonus || jackpotCelebration || isStandaloneTacticalVault) {
      return;
    }
    if (picksLeft > 0) {
      const tm = setTimeout(() => {
        if (vaultRefillingRef.current) return;
        const unpicked = vaultTiles.filter((t) => !t.picked);
        if (unpicked.length > 0 && pickTileFnRef.current) {
          const chosen = unpicked[Math.floor(Math.random() * unpicked.length)];
          pickTileFnRef.current(chosen.id, null);
        }
      }, 520);
      return () => clearTimeout(tm);
    }
  }, [bonusSession, serverBonusReady, activeTab, autoPlayBonus, jackpotCelebration, picksLeft, vaultTiles, isStandaloneTacticalVault]);

  // 3. 3D FORTUNE WHEEL: Rapid auto-spin wheel while wheel spins remain
  useEffect(() => {
    if (!bonusSession || !serverBonusReady || activeTab !== 'wheel' || !autoPlayBonus || jackpotCelebration || wheelSpinning) {
      return;
    }
    if (wheelSpinsLeft > 0) {
      const delay = wheelWinPop ? 850 : 420;
      const tm = setTimeout(() => {
        if (spinWheelFnRef.current) {
          spinWheelFnRef.current();
        }
      }, delay);
      return () => clearTimeout(tm);
    }
  }, [bonusSession, serverBonusReady, activeTab, autoPlayBonus, jackpotCelebration, wheelSpinning, wheelSpinsLeft, wheelWinPop]);

  // 4. ASCENSION OF RA: Auto-launch only in 4-chamber doors tour (standalone tactical ascension lets player pick Nile vs. Duat!)
  useEffect(() => {
    if (!bonusSession || !serverBonusReady || activeTab !== 'ascension' || !autoPlayBonus || jackpotCelebration || raFlying || isStandaloneTacticalAscension) {
      return;
    }
    if (raFlightsLeft > 0) {
      const delay = raCashedOut || raCrashed ? 850 : 420;
      const tm = setTimeout(() => {
        if (startAscensionFnRef.current) {
          startAscensionFnRef.current();
        }
      }, delay);
      return () => clearTimeout(tm);
    }
  }, [bonusSession, serverBonusReady, activeTab, autoPlayBonus, jackpotCelebration, raFlying, raFlightsLeft, raCashedOut, raCrashed, isStandaloneTacticalAscension]);

  // 5. BONUS CHAMBER PROGRESSION & COMPLETION: Advance 4-Chamber Tour automatically, then bank winnings in 2s
  const isMultiChamberTour = !bonusSession?.defaultGame || bonusSession.defaultGame === 'doors';
  const currentChamberDone =
    (activeTab === 'holdspin' && hwCompleted) ||
    (activeTab === 'vault' && (isStandaloneTacticalVault ? Boolean(tacticalVault?.completed) : picksLeft <= 0)) ||
    (activeTab === 'wheel' && !wheelSpinning && wheelSpinsLeft <= 0) ||
    (activeTab === 'ascension' && (isStandaloneTacticalAscension ? Boolean(tacticalAscension?.completed) : !raFlying && raFlightsLeft <= 0));
  const allChambersFinished =
    Boolean(bonusSession) &&
    !jackpotCelebration &&
    (isMultiChamberTour
      ? hwCompleted && picksLeft <= 0 && !wheelSpinning && wheelSpinsLeft <= 0 && !raFlying && raFlightsLeft <= 0
      : currentChamberDone);

  useEffect(() => {
    if (!bonusSession || !isMultiChamberTour || !autoPlayBonus || jackpotCelebration) return;
    if (!currentChamberDone || !nextChamberId || activeTab === 'doors') return;
    const tm = setTimeout(() => {
      soundEngine.playButtonClick?.(620);
      setActiveTab(nextChamberId);
    }, 1200);
    return () => clearTimeout(tm);
  }, [bonusSession, isMultiChamberTour, autoPlayBonus, jackpotCelebration, currentChamberDone, nextChamberId, activeTab]);

  useEffect(() => {
    if (!allChambersFinished || !autoPlayBonus) {
      setTourFinishedCountdown(null);
      return;
    }
    setTourFinishedCountdown(2);
    const interval = setInterval(() => {
      setTourFinishedCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          setTimeout(() => {
            if (completeBonusFnRef.current) {
              completeBonusFnRef.current();
            }
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 850);
    return () => clearInterval(interval);
  }, [allChambersFinished, autoPlayBonus]);

  if (!bonusSession) return null;

  const tacticalLiveWin = isStandaloneTacticalVault
    ? unitsToCoins(tacticalVault?.totalWinUnits || 0)
    : isStandaloneTacticalAscension
    ? unitsToCoins(tacticalAscension?.totalWinUnits || 0)
    : null;

  const localDisplayWin =
    tacticalLiveWin !== null
      ? tacticalLiveWin
      : roundWin(
          (bonusSession.scatterWinCoins || 0) +
            vaultWinCoins +
            wheelWinCoins +
            (hwEntered ? hwTotalWin : 0) +
            raWinCoins
        );
  // Display the server-verified payout as authoritative whenever resolved
  const totalCombinedBonusWin =
    tacticalLiveWin !== null
      ? serverTotalWin !== null
        ? serverTotalWin
        : tacticalLiveWin
      : serverTotalWin !== null
      ? allChambersFinished
        ? serverTotalWin
        : Math.min(localDisplayWin, serverTotalWin)
      : 0;

  // --- INTERACTIVE SERVER-AUTHORITATIVE TACTICAL VAULT HANDLER ---
  const handleTacticalVaultAction = async (action, tileIndex = null, e = null) => {
    if (!bonusSession?.sessionId || tacticalBusy || !tacticalVault || tacticalVault.completed) return;
    setTacticalBusy(true);
    try {
      const res = await api.stepBonus(bonusSession.sessionId, {
        game: 'vault',
        action,
        ...(tileIndex !== null ? { tileIndex } : {}),
      });
      const b = res?.bonus;
      if (!b?.state) return;
      serverBonusRef.current = b;
      if (b.missions) tacticalMissionsRef.current = b.missions;
      const prevTotal = unitsToCoins(tacticalVault.totalWinUnits || 0);
      const nextTotal = unitsToCoins(b.state.totalWinUnits || 0);
      const delta = roundWin(Math.max(0, nextTotal - prevTotal));

      setTacticalVault(b.state);
      setVaultMultiplier(b.state.multiplier || 1);
      setVaultWinCoins(nextTotal);
      setVaultBanner(b.state.lastEvent || 'VAULT UPDATED!');
      triggerBonusShake();

      if (action === 'pick' && tileIndex !== null) {
        const pickedTile = b.state.tiles?.find((t) => t.idx === tileIndex);
        if (pickedTile?.kind === 'trap') {
          soundEngine.playAscensionCrash?.();
        } else if (pickedTile?.kind === 'key') {
          soundEngine.playBonusTrigger?.();
          audioManager.bonus.playFeatureCue('vault_pick_special');
          spawnFloatingWinBurst(`🗝️ ${pickedTile.label}!`, 'BANK OR DESCEND DEEPER!', { variant: 'emerald', deltaCoins: delta });
        } else if (pickedTile?.kind === 'jackpot') {
          soundEngine.playWin(true);
          soundEngine.playThunderStrike?.();
          audioManager.bonus.playFeatureCue('jackpot_hit', {
            wager: effectiveBet,
            payout: delta,
            jackpotTier: pickedTile.jackpotId || 'major',
          });
          spawnFloatingWinBurst(`+${formatAmt(delta)}`, `${pickedTile.label}!`, { isJackpot: true, variant: 'royal', deltaCoins: delta });
        } else {
          soundEngine.playBonusPick?.(false);
          audioManager.bonus.playFeatureCue('vault_pick_safe');
          if (delta > 0) spawnFloatingWinBurst(`+${formatAmt(delta)}`, pickedTile?.label || 'RELIC!', { variant: 'gold', deltaCoins: delta });
        }
      } else if (action === 'use_shield') {
        soundEngine.playBonusPick?.(true);
        spawnFloatingWinBurst('🛡️ CURSE BLOCKED!', 'ANKH SHIELD SAVED 100% LOOT!', { variant: 'emerald' });
      } else if (action === 'descend') {
        soundEngine.playBonusTrigger?.();
        spawnFloatingWinBurst(`FLOOR ${b.state.floor}!`, 'PRIOR FLOOR 100% SAFELY BANKED!', { variant: 'royal' });
      } else if (action === 'bank') {
        soundEngine.playAscensionCashOut?.();
      }

      if (b.completed) {
        setServerTotalWin(b.totalWin ?? nextTotal);
        soundEngine.playWinCelebration?.('epic');
      }
    } catch (err) {
      setVaultBanner(err?.message || 'Unable to process vault action.');
    } finally {
      setTacticalBusy(false);
    }
  };

  // --- INTERACTIVE SERVER-AUTHORITATIVE FORKED ASCENSION HANDLER ---
  const handleTacticalAscensionAction = async (action, lane = 'nile') => {
    if (!bonusSession?.sessionId || tacticalBusy || !tacticalAscension || tacticalAscension.completed) return;
    setTacticalBusy(true);
    try {
      const res = await api.stepBonus(bonusSession.sessionId, {
        game: 'ascension',
        action,
        lane,
        useShield: armSolarShield,
        useAnkhShield: armAnkhShield,
      });
      const b = res?.bonus;
      if (!b?.state) return;
      serverBonusRef.current = b;
      if (b.missions) tacticalMissionsRef.current = b.missions;
      const nextTotal = unitsToCoins(b.state.totalWinUnits || 0);
      setTacticalAscension(b.state);
      setRaStep(b.state.gateIndex ?? -1);
      setRaCrashed(Boolean(b.state.crashed));
      setRaCashedOut(Boolean(b.state.completed && !b.state.crashed));
      setRaWinCoins(nextTotal);
      setRaShieldActive(Boolean(b.state.solarShieldAvailable));
      setRaBanner(b.state.lastEvent || 'SUN CHARIOT UPDATED!');
      setArmSolarShield(false);
      setArmAnkhShield(false);
      triggerBonusShake();

      if (b.state.crashed) {
        soundEngine.playAscensionCrash?.();
      } else if (action === 'cashout') {
        soundEngine.playAscensionCashOut?.();
        setRaCashoutShower(true);
      } else {
        soundEngine.playAscensionStep?.(Math.max(0, b.state.gateIndex || 0));
        audioManager.bonus.playFeatureCue('ascension_step', { step: b.state.gateIndex || 0 });
        setRaGateBurstStep(b.state.gateIndex);
        spawnFloatingWinBurst(
          `${b.state.currentMult}× GATE #${(b.state.gateIndex || 0) + 1}!`,
          lane === 'duat' ? '⚡ STORM DUAT CONQUERED (+SHARDS)!' : '🌊 SAFE NILE CLEARED!',
          { variant: lane === 'duat' ? 'royal' : 'emerald', deltaCoins: nextTotal }
        );
      }

      if (b.completed) {
        setServerTotalWin(b.totalWin ?? nextTotal);
        if (!b.state.crashed) soundEngine.playWinCelebration?.('epic');
      }
    } catch (err) {
      setRaBanner(err?.message || 'Unable to process ascension step.');
    } finally {
      setTacticalBusy(false);
    }
  };

  // --- 1. PICK VAULT HANDLER (100% SERVER-AUTHORITATIVE PICK REPLAY) ---
  const handlePickTile = (tileId, e) => {
    if (!serverBonusReady || picksLeft <= 0) return;
    const target = vaultTiles.find((t) => t.id === tileId);
    if (!target || target.picked) return;

    const srvPicks = serverBonusRef.current?.result?.vault?.picks || [];
    const srvPick =
      serverVaultPickIdxRef.current < srvPicks.length
        ? srvPicks[serverVaultPickIdxRef.current]
        : null;
    if (srvPick) serverVaultPickIdxRef.current += 1;

    triggerBonusShake();

    setBurstTiles((prev) => new Set([...prev, tileId]));
    setTimeout(() => {
      setBurstTiles((prev) => {
        const next = new Set(prev);
        next.delete(tileId);
        return next;
      });
    }, 900);

    const prize = srvPick
      ? {
          ...target.prize,
          kind: srvPick.kind || 'coins',
          label: srvPick.label || target.prize?.label || 'TREASURE',
          jackpotId: srvPick.jackpotId || undefined,
          baseCoins: unitsToCoins(srvPick.awardedUnits),
        }
      : target.prize;
    const nextMult = srvPick?.multiplier || vaultMultiplier;
    const nextPicks = srvPick
      ? Math.max(0, srvPicks.length - serverVaultPickIdxRef.current)
      : Math.max(0, picksLeft - 1);

    const rect = e?.currentTarget?.getBoundingClientRect();
    const spawnX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const spawnY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;

    if (prize.kind === 'multiplier') {
      soundEngine.playBonusPick(true);
      audioManager.rewards.playMultiplierActivated(nextMult);
      setMultiplierBlaze(true);
      setTimeout(() => setMultiplierBlaze(false), 1400);
    } else if (prize.kind === 'extra_picks') {
      soundEngine.playBonusPick(true);
      audioManager.bonus.playFeatureCue('vault_pick_special');
    } else if (prize.kind === 'jackpot') {
      soundEngine.playWin(true);
      soundEngine.playThunderStrike?.();
      audioManager.bonus.playFeatureCue('jackpot_hit', {
        wager: effectiveBet,
        payout: unitsToCoins(srvPick?.awardedUnits ?? prize.baseCoins),
        jackpotTier: prize.jackpotId || 'major',
      });
      setWonJackpots((prev) => [...prev, prize.jackpotId]);
      setJackpotCelebration({
        label: prize.label,
        amount: unitsToCoins(srvPick?.awardedUnits ?? prize.baseCoins),
      });
    } else {
      soundEngine.playBonusPick(false);
    }

    const wonCoins = srvPick ? unitsToCoins(srvPick.awardedUnits) : roundWin(prize.baseCoins * nextMult);

    const pickSubtitle =
      prize.kind === 'jackpot'
        ? `${prize.label} UNLOCKED!`
        : prize.kind === 'multiplier'
        ? `${nextMult}× VAULT MULTIPLIER!`
        : prize.kind === 'extra_picks'
        ? `+1 EXTRA PICK UNLOCKED!`
        : `${String(target?.title || 'SACRED RELIC').toUpperCase()} WIN!`;

    spawnFloatingWinBurst(`+${formatAmt(wonCoins)}`, pickSubtitle, {
      x: spawnX,
      y: spawnY,
      isJackpot: prize.kind === 'jackpot',
      variant:
        prize.kind === 'jackpot'
          ? 'royal'
          : prize.kind === 'multiplier'
          ? 'emerald'
          : 'gold',
      deltaCoins: wonCoins,
    });

    setVaultMultiplier(nextMult);
    setPicksLeft(nextPicks);
    setVaultWinCoins((prev) => roundWin(prev + wonCoins));

    const updatedTiles = vaultTiles.map((t) =>
      t.id === tileId ? { ...t, prize, picked: true, awardedCoins: wonCoins } : t
    );
    setVaultTiles(updatedTiles);

    if (prize.kind === 'multiplier') {
      setVaultBanner(
        `⚡ ${prize.label} VAULT MULTIPLIER UPGRADED TO ${nextMult}× + ${formatAmt(wonCoins)} ${unitLabel}!`
      );
    } else if (prize.kind === 'extra_picks') {
      setVaultBanner(
        `✨ ${BONUS_CONFIG.vaultExtraPicksBlessing} ${prize.label} + ${formatAmt(wonCoins)} ${unitLabel}!`
      );
    } else if (prize.kind === 'jackpot') {
      setVaultBanner(
        `👑 JACKPOT UNLOCKED! ${prize.label} PAID ${formatAmt(wonCoins)} ${unitLabel}!`
      );
    } else {
      setVaultBanner(
        `✨ REVEALED ${String(target?.title || 'RELIC').toUpperCase()}: +${formatAmt(wonCoins)} ${unitLabel} (${nextMult}× MULT)!`
      );
    }
  };

  // --- 2. FORTUNE WHEEL HANDLER ---
  const handleSpinWheel = () => {
    if (wheelSpinning || wheelSpinsLeft <= 0) return;
    setWheelSpinning(true);
    setActiveWedgeIdx(null);
    setWheelWinPop(null);
    setWheelSpinsLeft((prev) => Math.max(0, prev - 1));
    soundEngine.playSpinStart();

    // Use server-determined wedge index & exact server spin record when available
    const srvWheelSpins = serverBonusRef.current?.result?.wheel?.spins || [];
    const hasServerWheel = srvWheelSpins.length > 0;
    const srvSpin = serverWheelIdxRef.current < srvWheelSpins.length ? srvWheelSpins[serverWheelIdxRef.current] : null;
    let chosenIdx = srvSpin ? (srvSpin.wedgeIndex % wedges.length) : 0;
    if (srvSpin) serverWheelIdxRef.current += 1;
    const sliceDeg = 360 / wedges.length;
    const currentDeg = wheelRotationRef.current.deg;
    const targetMod = (360 - chosenIdx * sliceDeg) % 360;
    const currentMod = ((currentDeg % 360) + 360) % 360;
    let deltaDeg = targetMod - currentMod;
    if (deltaDeg <= 0) deltaDeg += 360;

    const fullSpins = (3 + Math.floor(Math.random() * 2)) * 360;
    const finalDeg = currentDeg + fullSpins + deltaDeg;

    let lastTickStep = Math.floor(currentDeg / sliceDeg);

    gsap.to(wheelRotationRef.current, {
      deg: finalDeg,
      duration: 1.75,
      ease: 'power3.out',
      onUpdate: () => {
        const degNow = wheelRotationRef.current.deg;
        if (wheelCanvasRef.current) {
          wheelCanvasRef.current.style.transform = `rotate(${degNow}deg)`;
        }
        const stepNow = Math.floor(degNow / sliceDeg);
        if (stepNow !== lastTickStep) {
          lastTickStep = stepNow;
          soundEngine.playWheelTick(stepNow % 6);
        }
      },
      onComplete: () => {
        setWheelSpinning(false);
        setActiveWedgeIdx(chosenIdx);
        triggerBonusShake();
        const wedge = wedges[chosenIdx];
        const wRect = wheelCanvasRef.current?.getBoundingClientRect();
        const wCenterX = wRect ? wRect.left + wRect.width / 2 : window.innerWidth * 0.4;
        const wCenterY = wRect ? wRect.top + wRect.height / 2 : window.innerHeight * 0.5;
        const srvWinAmt = srvSpin
          ? (isSC ? Number(((srvSpin.awardedUnits || 0) / 100).toFixed(2)) : Math.round(srvSpin.awardedUnits || 0))
          : null;
        if (srvSpin?.ring && srvSpin.ring > wheelRing) {
          setWheelRing(srvSpin.ring);
        }

        if (wedge.type === 'upgrade' || srvSpin?.ascended) {
          const nextWMult = srvSpin?.multiplier || wheelMultiplier * 2;
          const nextRingNum = srvSpin?.ring || Math.min(3, wheelRing + 1);
          setWheelRing(nextRingNum);
          setWheelMultiplier(nextWMult);
          if (!hasServerWheel) {
            setWheelSpinsLeft((prev) => prev + 1);
          }
          soundEngine.playBonusTrigger();
          setWheelWinPop({
            id: Date.now(),
            title: srvSpin?.ringName ? `ASCENDED TO ${srvSpin.ringName}!` : `WHEEL UPGRADED TO ${nextWMult}×!`,
            subtitle: `RING ${nextRingNum}/3 UNLOCKED • ${nextWMult}× MULTIPLIER ACTIVE!`,
            coins: 0,
            color: nextRingNum >= 3 ? '#fde047' : '#38bdf8',
            type: 'upgrade',
          });
          spawnFloatingWinBurst(`RING ${nextRingNum} (${nextWMult}×)!`, 'CONCENTRIC WHEEL ASCENSION!', {
            x: wCenterX,
            y: wCenterY,
            variant: 'emerald',
          });
          setWheelBanner(
            `👑 ASCENDED TO RING ${nextRingNum}/3 (${srvSpin?.ringName || 'INNER RING'}) • ${nextWMult}× MULTIPLIER!`
          );
        } else if (wedge.type === 'jackpot') {
          const jpCoins = srvWinAmt !== null ? srvWinAmt : roundWin(wedge.mult * effectiveBet);
          setWheelWinCoins((prev) => roundWin(prev + jpCoins));
          setWonJackpots((prev) => [...prev, wedge.jackpotId]);
          const awardsBonusSpin = !hasServerWheel && (wedge.jackpotId === 'mini' || wedge.jackpotId === 'minor');
          if (awardsBonusSpin) {
            setWheelSpinsLeft((prev) => prev + 1);
          }
          soundEngine.playWin(true);
          soundEngine.playThunderStrike?.();
          setWheelWinPop({
            id: Date.now(),
            title: `${wedge.label} STRUCK!`,
            subtitle: awardsBonusSpin
              ? 'ROYAL JACKPOT + 1 FREE BONUS RESPIN!'
              : 'ROYAL FORTUNE WHEEL JACKPOT',
            coins: jpCoins,
            color: wedge.gemColor || '#fde047',
            type: 'jackpot',
          });
          spawnFloatingWinBurst(
            `+${formatAmt(jpCoins)}`,
            awardsBonusSpin ? `${wedge.label} + 1 FREE SPIN!` : `${wedge.label} HIT!`,
            {
              x: wCenterX,
              y: wCenterY,
              isJackpot: true,
              variant: 'royal',
              deltaCoins: jpCoins,
            }
          );
          setJackpotCelebration({
            label: wedge.label,
            amount: jpCoins,
          });
          setWheelBanner(
            `${BONUS_CONFIG.wheelJackpotBannerPrefix} ${wedge.label} AWARDED +${formatAmt(jpCoins)} ${unitLabel}${
              awardsBonusSpin ? ' + 1 FREE RESPIN!' : '!'
            }`
          );
        } else {
          const winAmt = srvWinAmt !== null ? srvWinAmt : roundWin(wedge.mult * wheelMultiplier * effectiveBet);
          const awardsMomentumSpin = !hasServerWheel && wedge.mult >= 8;
          if (awardsMomentumSpin) {
            setWheelSpinsLeft((prev) => prev + 1);
          }
          setWheelWinCoins((prev) => roundWin(prev + winAmt));
          soundEngine.playWin(winAmt >= effectiveBet * 40);
          setWheelWinPop({
            id: Date.now(),
            title: `${wedge.mult * wheelMultiplier}× BET WEDGE WIN!`,
            subtitle: awardsMomentumSpin
              ? 'SOLAR MOMENTUM: +1 FREE BONUS RESPIN!'
              : 'FORTUNE WHEEL PAYOUT',
            coins: winAmt,
            color: wedge.gemColor || '#fde047',
            type: 'coins',
          });
          spawnFloatingWinBurst(
            `+${formatAmt(winAmt)}`,
            awardsMomentumSpin
              ? `WHEEL ${wedge.mult * wheelMultiplier}× + 1 FREE SPIN!`
              : `WHEEL ${wedge.mult * wheelMultiplier}× WIN!`,
            {
              x: wCenterX,
              y: wCenterY,
              variant: awardsMomentumSpin ? 'emerald' : 'gold',
              deltaCoins: winAmt,
            }
          );
          setWheelBanner(
            `WHEEL LANDED ON ${wedge.mult * wheelMultiplier}× BET: +${formatAmt(winAmt)} ${unitLabel}${
              awardsMomentumSpin ? ' + 1 FREE SOLAR RESPIN!' : '!'
            }`
          );
        }
        setTimeout(() => {
          setWheelWinPop(null);
        }, 2800);
      },
    });
  };

  // --- 3. PHARAOH'S HOLD & WIN AUTOMATIC RESPIN HANDLER (100% SERVER-AUTHORITATIVE REPLAY) ---
  const handleHoldSpinRespin = () => {
    if (
      !serverBonusReady ||
      hwIsSpinningRef.current ||
      hwSpinsLeftRef.current <= 0 ||
      hwCompletedRef.current
    ) {
      return;
    }
    if (hwAutoTimerRef.current) clearTimeout(hwAutoTimerRef.current);

    const srvHs = serverBonusRef.current?.result?.holdspin;
    const srvRounds = Array.isArray(srvHs?.rounds) ? srvHs.rounds : [];

    hwIsSpinningRef.current = true;
    setHwIsSpinning(true);
    setHwRespinResetPop(false);
    setHwRoundNum((prev) => prev + 1);
    soundEngine.playSpinStart();

    hwAutoTimerRef.current = setTimeout(() => {
      if (!bonusSession || hwCompletedRef.current) return;
      const srvRound =
        serverHwRoundIdxRef.current < srvRounds.length
          ? srvRounds[serverHwRoundIdxRef.current]
          : null;
      serverHwRoundIdxRef.current += 1;

      const landedList = Array.isArray(srvRound?.landed) ? srvRound.landed : [];
      const landedByIdx = new Map();
      let newWonCoins = 0;
      for (const orb of landedList) {
        const idx = Math.max(0, Math.min(14, Number(orb.cellIndex) || 0));
        const coin = decorateHoldCoin(orb);
        landedByIdx.set(idx, coin);
        newWonCoins = roundWin(newWonCoins + coin.coins);
      }

      const updatedBoardUnits = Array.isArray(srvRound?.updatedBoardUnits) ? srvRound.updatedBoardUnits : null;
      const updatedCells = hwCellsRef.current.map((cell) => {
        if (landedByIdx.has(cell.id)) {
          return { ...cell, locked: true, coin: landedByIdx.get(cell.id), isNew: true };
        }
        if (cell.locked && cell.coin && updatedBoardUnits && updatedBoardUnits[cell.id] > 0) {
          const nextCoins = unitsToCoins(updatedBoardUnits[cell.id]);
          const boosted = nextCoins > cell.coin.coins;
          return {
            ...cell,
            isNew: boosted,
            coin: boosted ? { ...cell.coin, coins: nextCoins, boosted: true } : cell.coin,
          };
        }
        return cell.locked ? { ...cell, isNew: false } : cell;
      });

      if (Array.isArray(srvRound?.stoneSealedAfter)) {
        setHwStoneSealed(srvRound.stoneSealedAfter);
      }
      setHwCursedCell(srvRound?.cursedSandCell ?? null);
      if (Array.isArray(srvRound?.modifierEvents) && srvRound.modifierEvents.length > 0) {
        setHwModifierBanner(srvRound.modifierEvents.map((ev) => ev.message).join(' • '));
      } else {
        setHwModifierBanner(null);
      }

      const totalLocked = updatedCells.filter((c) => c.locked).length;
      const computedBoardSum = updatedCells.reduce((acc, c) => acc + (c.locked && c.coin ? c.coin.coins : 0), 0);
      const nextTotalWin = roundWin(Math.max(hwTotalWinRef.current + newWonCoins, computedBoardSum));

      hwCellsRef.current = updatedCells;
      hwTotalWinRef.current = nextTotalWin;
      hwIsSpinningRef.current = false;

      setHwCells(updatedCells);
      setHwIsSpinning(false);
      setHwTotalWin(nextTotalWin);

      const isFinalServerRound = serverHwRoundIdxRef.current >= srvRounds.length;
      const srvFinalWin = srvHs ? unitsToCoins(srvHs.winUnits) : nextTotalWin;

      if (srvHs?.fullBoardGrand && (totalLocked >= 15 || isFinalServerRound)) {
        const grandBonus = roundWin(Math.max(0, srvFinalWin - nextTotalWin));
        hwTotalWinRef.current = srvFinalWin;
        hwCompletedRef.current = true;
        setHwTotalWin(srvFinalWin);
        setHwCompleted(true);
        soundEngine.playThunderStrike?.();
        soundEngine.playWinCelebration('epic');
        audioManager.bonus.playFeatureCue('jackpot_hit', {
          wager: effectiveBet,
          payout: srvFinalWin,
          jackpotTier: 'grand',
        });
        setWonJackpots((prev) => [...prev, 'grand']);
        spawnFloatingWinBurst(`+${formatAmt(grandBonus || srvFinalWin)}`, '15/15 GRAND JACKPOT!', {
          isJackpot: true,
          variant: 'royal',
          deltaCoins: grandBonus || srvFinalWin,
        });
        setJackpotCelebration({
          label: 'FULL BOARD 15/15 GRAND JACKPOT!',
          amount: grandBonus || srvFinalWin,
        });
        setHwBanner(
          `👑 FULL BOARD 15/15 ACHIEVED! GRAND JACKPOT +${formatAmt(srvFinalWin)} ${unitLabel} AWARDED!`
        );
        return;
      }

      if (landedList.length > 0 && !isFinalServerRound) {
        triggerBonusShake();
        const resetSpins = srvRound?.respinsAfter ?? 3;
        hwSpinsLeftRef.current = resetSpins;
        setHwSpinsLeft(resetSpins);
        setHwRespinResetPop(true);
        setTimeout(() => setHwRespinResetPop(false), 950);
        soundEngine.playRespinReset();
        audioManager.bonus.playFeatureCue('respin_reset');
        spawnFloatingWinBurst(
          `+${formatAmt(newWonCoins)}`,
          `${landedList.length} NEW ORB${landedList.length > 1 ? 'S' : ''} LOCKED! RESPINS → ${resetSpins}`,
          {
            variant: landedList.length >= 2 ? 'royal' : 'emerald',
            deltaCoins: newWonCoins,
          }
        );
        setHwBanner(
          `🌈 ${landedList.length} NEW JEWEL ORB${landedList.length > 1 ? 'S' : ''} LOCKED! RESPINS RESET TO ${resetSpins}!`
        );
        hwAutoTimerRef.current = setTimeout(() => {
          if (hwStepFnRef.current) hwStepFnRef.current();
        }, 620);
      } else if (isFinalServerRound || (srvRound?.respinsAfter ?? 0) <= 0) {
        hwSpinsLeftRef.current = 0;
        setHwSpinsLeft(0);
        hwTotalWinRef.current = srvFinalWin;
        setHwTotalWin(srvFinalWin);
        hwCompletedRef.current = true;
        setHwCompleted(true);
        triggerBonusShake();
        soundEngine.playWinCelebration('epic');
        spawnFloatingWinBurst(
          `+${formatAmt(srvFinalWin)}`,
          `HOLD & WIN HARVEST COMPLETE! (${totalLocked}/15 ORBS)`,
          { isJackpot: true, variant: 'royal' }
        );
        setHwBanner(
          `👑 HOLD & WIN COMPLETED! VAULT HARVESTED +${formatAmt(srvFinalWin)} ${unitLabel}!`
        );
      } else {
        const nextSpins = srvRound?.respinsAfter ?? Math.max(0, hwSpinsLeftRef.current - 1);
        hwSpinsLeftRef.current = nextSpins;
        setHwSpinsLeft(nextSpins);
        soundEngine.playHoldAndWinLock();
        audioManager.bonus.playFeatureCue('hold_lock');
        setHwBanner(
          `⚡ AUTO-SPINNING NEXT RESPIN... (${nextSpins} RESPIN${nextSpins === 1 ? '' : 'S'} REMAINING)`
        );
        hwAutoTimerRef.current = setTimeout(() => {
          if (hwStepFnRef.current) hwStepFnRef.current();
        }, 480);
      }
    }, 380);
  };

  hwStepFnRef.current = handleHoldSpinRespin;

  // --- 4. ASCENSION OF RA (100% SERVER-AUTHORITATIVE FLIGHT REPLAY) ---
  const handleStartAscension = () => {
    if (!serverBonusReady || raFlying || raFlightsLeft <= 0) return;
    const srvFlights = serverBonusRef.current?.result?.ascension?.flights || [];
    const srvFlight =
      serverRaFlightIdxRef.current < srvFlights.length
        ? srvFlights[serverRaFlightIdxRef.current]
        : null;
    if (srvFlight) serverRaFlightIdxRef.current += 1;
    activeRaFlightRef.current = srvFlight;

    setRaFlying(true);
    setRaStep(-1);
    setRaCrashed(false);
    setRaCashedOut(false);
    setRaCashoutShower(false);
    setRaGateBurstStep(null);
    setRaShieldActive(true);
    raShieldActiveRef.current = true;
    setRaFlightsLeft(
      srvFlight
        ? Math.max(0, srvFlights.length - serverRaFlightIdxRef.current)
        : Math.max(0, raFlightsLeft - 1)
    );
    setRaBanner(
      "☀️ SUN CHARIOT LIFTING OFF WITH RA'S SOLAR AEGIS SHIELD! CLIMBING THE 8 CELESTIAL GATES!"
    );
    soundEngine.playBonusTrigger();

    const targetStep = srvFlight ? Math.max(0, Math.min(ascensionNodes.length - 1, Number(srvFlight.highestStep ?? 0))) : 0;
    const srvFlightCoins = srvFlight ? unitsToCoins(srvFlight.units) : roundWin(effectiveBet);
    const srvMultLabel = srvFlight?.mult || ascensionNodes[targetStep] || 1;
    const shieldedAt = srvFlight?.shieldedAt ?? null;
    const didCrash = Boolean(srvFlight?.crashed);

    let step = 0;
    const runNextStep = () => {
      if (didCrash && step > targetStep) {
        setRaStep(Math.min(ascensionNodes.length - 1, step));
        setRaFlying(false);
        setRaCrashed(true);
        triggerBonusShake();
        soundEngine.playAscensionCrash();
        setRaWinCoins((prev) => roundWin(prev + srvFlightCoins));
        setRaCashoutShower(true);
        spawnFloatingWinBurst(`+${formatAmt(srvFlightCoins)}`, `SOLAR CONSOLATION (×${srvMultLabel})!`, {
          variant: 'gold',
          deltaCoins: srvFlightCoins,
        });
        setRaBanner(
          `⚡ SOLAR STORM STRUCK! GUARANTEED CONSOLATION +${formatAmt(srvFlightCoins)} ${unitLabel} (×${srvMultLabel}) BANKED!`
        );
        return;
      }

      if (shieldedAt !== null && step === shieldedAt) {
        raShieldActiveRef.current = false;
        setRaShieldActive(false);
        setRaStep(step);
        setRaGateBurstStep(step);
        setRaFlying(false);
        setRaCashedOut(true);
        setRaWinCoins((prev) => roundWin(prev + srvFlightCoins));
        setRaCashoutShower(true);
        soundEngine.playBonusPick(true);
        soundEngine.playAscensionCashOut();
        spawnFloatingWinBurst(
          `+${formatAmt(srvFlightCoins)}`,
          `🛡️ AEGIS SHIELD LOCKED ×${srvMultLabel}!`,
          { isJackpot: srvMultLabel >= 15, variant: 'emerald', deltaCoins: srvFlightCoins }
        );
        setRaBanner(
          `🛡️ RA'S SOLAR AEGIS DEFLECTED THE STORM AT GATE #${step + 1} (×${srvMultLabel}) — +${formatAmt(srvFlightCoins)} ${unitLabel} BANKED!`
        );
        return;
      }

      setRaStep(step);
      setRaGateBurstStep(step);
      triggerBonusShake();
      soundEngine.playAscensionStep(step);

      if (!didCrash && step >= targetStep) {
        setRaFlying(false);
        setRaCashedOut(true);
        setRaWinCoins((prev) => roundWin(prev + srvFlightCoins));
        setRaCashoutShower(true);
        soundEngine.playAscensionCashOut();
        spawnFloatingWinBurst(`+${formatAmt(srvFlightCoins)}`, `👑 GATE #${step + 1} (×${srvMultLabel}) BANKED!`, {
          isJackpot: srvMultLabel >= 15,
          variant: srvMultLabel >= 15 ? 'royal' : 'emerald',
          deltaCoins: srvFlightCoins,
        });
        setRaBanner(
          `👑 SUN CHARIOT SECURED GATE #${step + 1} (×${srvMultLabel})! +${formatAmt(srvFlightCoins)} ${unitLabel} CREDITED!`
        );
        return;
      }

      setRaBanner(`☀️ REACHED GATE #${step + 1} (×${ascensionNodes[step]})! ASCENDING HIGHER!`);
      step++;
      raTimerRef.current = setTimeout(runNextStep, 440);
    };

    raTimerRef.current = setTimeout(runNextStep, 360);
  };

  const handleCashOutAscension = () => {
    if (!raFlying || raCrashed || raCashedOut || raStep < 0) return;
    if (raTimerRef.current) clearTimeout(raTimerRef.current);
    const srvFlight = activeRaFlightRef.current;
    const lockedMult = srvFlight?.mult || ascensionNodes[raStep];
    const wonAmt = srvFlight ? unitsToCoins(srvFlight.units) : roundWin(lockedMult * effectiveBet);
    setRaFlying(false);
    setRaCashedOut(true);
    setRaWinCoins((prev) => roundWin(prev + wonAmt));
    setRaCashoutShower(true);
    soundEngine.playAscensionCashOut();
    spawnFloatingWinBurst(`+${formatAmt(wonAmt)}`, `BANKED AT ×${lockedMult}!`, {
      isJackpot: lockedMult >= 15,
      variant: lockedMult >= 15 ? 'royal' : 'emerald',
      deltaCoins: wonAmt,
    });
    setRaBanner(`👑 BANKED SERVER-VERIFIED FLIGHT AT ×${lockedMult}! +${formatAmt(wonAmt)} ${unitLabel}!`);
  };

  const activeRaMultiplier = raStep >= 0 ? ascensionNodes[raStep] : 1;
  const currentCashOutCoins = roundWin(activeRaMultiplier * effectiveBet);
  const hwLockedCount = hwCells.filter((c) => c.locked).length;

  pickTileFnRef.current = handlePickTile;
  spinWheelFnRef.current = handleSpinWheel;
  startAscensionFnRef.current = handleStartAscension;
  completeBonusFnRef.current = () => {
    soundEngine.playWin(true);
    const srv = serverBonusRef.current;
    onCompleteBonus({
      totalWin: srv?.totalWin ?? totalCombinedBonusWin ?? 0,
      balance: srv?.balance ?? null,
      missions: tacticalMissionsRef.current || srv?.missions || null,
      currency: srv?.currency || effectiveCurrency,
      mode: 'bonus_chamber',
    });
  };

  const chamberGuideText =
    activeTab === 'doors'
      ? nextChamberId
        ? `🎉 ROYAL BONUS UNLOCKED! Auto-starting your 4-Chamber Celebration Tour in ${doorsCountdown}s (or tap any chamber)!`
        : `🎉 ALL 4 BONUS CHAMBERS COMPLETED! Total Bonus Won: +${formatAmt(totalCombinedBonusWin)} ${unitLabel}!`
      : activeTab === 'holdspin'
      ? `🪙 CHAMBER 1/4 (HOLD & WIN): Golden Orbs lock in & pay instant ${unitLabel}! Every new orb resets Respins back to 3.`
      : activeTab === 'vault'
      ? `🏺 CHAMBER 2/4 (RELIC VAULT): Every chest reveals ${unitLabel}, Multipliers, or Royal Jackpots! Auto-opening chests now.`
      : activeTab === 'wheel'
      ? `🎡 CHAMBER 3/4 (CROWN CHAKRA WHEEL): Every spin awards ${unitLabel}, 2× Upgrades, or Royal Pharaoh Jackpots!`
      : `☀️ CHAMBER 4/4 (ASCENSION OF RA): The Sun Chariot climbs up to 100× Multiplier, protected by Ra’s Shield!`;

  // Next Available Chamber helper to encourage multi-chamber bonus tour (excluding current tab)
  const availableChambers = [
    !hwCompleted ? { id: 'holdspin', label: 'Hold & Win Respins' } : null,
    picksLeft > 0 ? { id: 'vault', label: `Relic Vault (${picksLeft} Picks)` } : null,
    wheelSpinsLeft > 0 ? { id: 'wheel', label: `Fortune Wheel (${wheelSpinsLeft} Spins)` } : null,
    raFlightsLeft > 0 ? { id: 'ascension', label: `Ascension of Ra (${raFlightsLeft} Flights)` } : null,
  ].filter(Boolean);
  const nextAvailableChamber = availableChambers.find((c) => c.id !== activeTab) || null;

  return (
    <div className="bonus-modal-backdrop">
      <div className={`bonus-modal-cabinet ${bonusStageShake ? 'fs-stage-impact-shake' : ''}`}>
        {/* Top Header & 4 Progressive 3D Cabochon Jackpot Meters */}
        <div className="bonus-modal-header">
          {/* Centered Title & Hands-Free Auto-Play Toggle */}
          <div className="bonus-title-center-row">
            <div className="bonus-title-badge">
              <Sparkles size={16} />
              <span>✨ {BONUS_CONFIG.modalTitle} • ROYAL BONUS CELEBRATION!</span>
            </div>
            <button
              type="button"
              className={`bonus-autoplay-toggle-pill ${autoPlayBonus ? 'autoplay-on' : 'autoplay-off'}`}
              onClick={() => {
                soundEngine.playButtonClick(580);
                setAutoPlayBonus((prev) => !prev);
              }}
              title="Toggle Hands-Free Automatic Bonus Play"
            >
              <Zap size={14} />
              <span>{autoPlayBonus ? 'AUTO-PLAY: ON (HANDS-FREE)' : 'AUTO-PLAY: PAUSED (MANUAL)'}</span>
            </button>
          </div>

          {/* Crystal-Clear 1-Sentence Plain-English Celebration Guide */}
          <div className="bonus-celebration-guide-bar">
            <span className="guide-free-money-tag">ROYAL BONUS REWARDS</span>
            <span className="guide-plain-text">{chamberGuideText}</span>
          </div>

          {/* Centered Game Selection Tabs (shown when Full 4-Chamber Tour is unlocked) */}
          {(!bonusSession.defaultGame || bonusSession.defaultGame === 'doors') && (
          <div className="bonus-tabs-center-row">
            <div className="bonus-game-tabs">
              <button
                className={`bonus-tab-btn ${activeTab === 'doors' ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(520);
                  setActiveTab('doors');
                }}
              >
                <Crown size={15} />
                <span>{BONUS_CONFIG.doorsTabLabel || 'Royal Chakra Portals'}</span>
              </button>

              <button
                className={`bonus-tab-btn ${activeTab === 'holdspin' ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(540);
                  setActiveTab('holdspin');
                }}
              >
                <Coins size={15} />
                <span>Hold &amp; Win ({hwCompleted ? 'Done' : `${hwSpinsLeft} Respins`})</span>
              </button>

              <button
                className={`bonus-tab-btn ${activeTab === 'vault' ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(560);
                  setActiveTab('vault');
                }}
              >
                <Gem size={15} />
                <span>Vault ({picksLeft} Picks)</span>
              </button>

              <button
                className={`bonus-tab-btn ${activeTab === 'wheel' ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(600);
                  setActiveTab('wheel');
                }}
              >
                <Compass size={15} />
                <span>Wheel ({wheelSpinsLeft} Spins)</span>
              </button>

              <button
                className={`bonus-tab-btn ${activeTab === 'ascension' ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(640);
                  setActiveTab('ascension');
                }}
              >
                <Sun size={15} />
                <span>Ascension of Ra</span>
              </button>

              {onLaunchCelestialOverload && (
                <button
                  className="bonus-tab-btn"
                  onClick={() => {
                    soundEngine.playButtonClick(680);
                    onLaunchCelestialOverload(totalCombinedBonusWin);
                  }}
                >
                  <Flame size={15} />
                  <span>Wrath of Gods ⚡</span>
                </button>
              )}
            </div>
          </div>
          )}

          <div className="bonus-jackpot-bar">
            {jackpotsWithValues.map((jp) => {
              const isHit = wonJackpots.includes(jp.id);
              return (
                <div
                  key={jp.id}
                  className={`bonus-jackpot-card jp-${jp.id} ${isHit ? 'jp-hit-glow' : ''}`}
                >
                  <img
                    src={jp.icon}
                    alt={jp.label}
                    className="jp-floating-3d-icon"
                    draggable={false}
                  />
                  <div className="jp-card-info">
                    <span className="jp-tier-label">{jp.label}</span>
                    <span className="jp-tier-coins">{formatAmt(jp.coins)} {unitLabel}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SCREEN 1: ROYAL CHAKRA PORTALS HUB */}
        {activeTab === 'doors' && (
          <div className="bonus-doors-stage">
            <div className="doors-hero-header">
              <h2 className="doors-hero-title">✨ ROYAL CHAKRA BONUS PORTALS ✨</h2>
              <p className="doors-hero-sub">
                CHOOSE ANY SACRED CHAMBER OR SIT BACK FOR YOUR AUTOMATIC 4-CHAMBER BONUS TOUR!
              </p>
              {nextChamberId && (
                <button
                  type="button"
                  className="doors-autostart-banner-btn"
                  onClick={() => {
                    soundEngine.playButtonClick(640);
                    setActiveTab(nextChamberId);
                  }}
                >
                  <Zap size={18} />
                  <span>
                    {autoPlayBonus
                      ? `🚀 AUTO-STARTING FULL BONUS TOUR IN ${doorsCountdown}s... (TAP TO START NOW!)`
                      : '🚀 START FULL ROYAL BONUS TOUR NOW!'}
                  </span>
                  <ArrowRight size={18} />
                </button>
              )}
            </div>

            <div className="doors-grid-container">
              {[
                ...(BONUS_CONFIG.doors || []),
                ...(onLaunchCelestialOverload && BONUS_CONFIG.celestialDoor
                  ? [BONUS_CONFIG.celestialDoor]
                  : []),
              ].map((door) => (
                <div
                  key={door.id}
                  className="door-gateway-card"
                  onClick={() => {
                    soundEngine.playButtonClick(620);
                    if (door.id === 'celestial' && onLaunchCelestialOverload) {
                      onLaunchCelestialOverload(totalCombinedBonusWin);
                    } else {
                      setActiveTab(door.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                >
                  <div className="door-badge-pill" style={{ color: door.color }}>
                    {door.badge}
                  </div>
                  <div className="door-icon-orb">
                    <span className="door-emoji-symbol">{door.icon}</span>
                  </div>
                  <h3 className="door-card-name">{door.name}</h3>
                  <div className="door-card-subtitle">{door.subtitle}</div>
                  <p className="door-card-tagline">{door.tagline}</p>
                  <button
                    type="button"
                    className="door-enter-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      soundEngine.playButtonClick(640);
                      if (door.id === 'celestial' && onLaunchCelestialOverload) {
                        onLaunchCelestialOverload(totalCombinedBonusWin);
                      } else {
                        setActiveTab(door.id);
                      }
                    }}
                  >
                    <span>ENTER CHAMBER</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SCREEN 2: PHARAOH'S 15-CELL HOLD & WIN RESPINS (BRIGHT PRISMATIC AUTO-PLAY ARENA) */}
        {activeTab === 'holdspin' && (
          <div className={`bonus-holdspin-stage ${hwIsSpinning ? 'hw-stage-spinning' : ''} ${hwCompleted ? 'hw-stage-completed' : ''}`}>
            {/* Radiant Prismatic Background Rays */}
            <div className="hw-prismatic-aura-backdrop" aria-hidden="true">
              <span className="hw-prism-beam b1" />
              <span className="hw-prism-beam b2" />
              <span className="hw-prism-beam b3" />
            </div>

            <div className="bonus-stats-ribbon">
              <div className={`bonus-stat-pill hw-bright-pill ${hwRespinResetPop ? 'hw-reset-celebration-pill' : ''}`}>
                <span>AUTO RESPINS LEFT</span>
                <div className="hw-respins-pips">
                  {[1, 2, 3].map((pip) => (
                    <span
                      key={pip}
                      className={`hw-respin-pip ${pip <= hwSpinsLeft ? 'pip-lit' : ''}`}
                    />
                  ))}
                  <strong>{hwSpinsLeft}</strong>
                </div>
                {hwRespinResetPop && (
                  <span className="hw-reset-pop-badge">🌈 RESET TO 3!</span>
                )}
              </div>
              <div className="bonus-stat-pill mult-pill hw-bright-pill">
                <span>LOCKED JEWEL ORBS</span>
                <strong>{hwLockedCount} / 15</strong>
              </div>
              <div className="bonus-stat-pill hw-bright-pill hw-reward-pill">
                <span>HOLD &amp; WIN REWARD</span>
                <strong>+{formatAmt(hwTotalWin)} {unitLabel}</strong>
              </div>
            </div>

            <div className={`bonus-live-banner hw-rainbow-banner ${hwIsSpinning ? 'banner-pulsing' : ''}`}>
              <Sparkles size={16} className="hw-banner-spark" />
              <span>{hwModifierBanner || hwBanner}</span>
              <Sparkles size={16} className="hw-banner-spark" />
            </div>

            {hwStoneSealed.some(Boolean) && (
              <div className="hw-stone-seal-callout">
                🪨 TOP ROW SEALED IN ANCIENT STONE ({hwStoneSealed.filter(Boolean).length}/5 LOCKED) — LAND 6+ ORBS OR A 🔨 HAMMER ORB TO SHATTER &amp; UNLOCK 500× GRAND!
              </div>
            )}

            <div className={`hw-grid-board ${hwIsSpinning ? 'board-cascading' : ''}`}>
              {hwCells.map((cell) => {
                const isStoneSealed = Boolean(hwStoneSealed[cell.id]);
                const isCursedSand = hwCursedCell === cell.id && !cell.locked;
                const cMult = cell.coin?.mult || 1;
                const isJpOrb = cell.coin?.type === 'jackpot';
                const modType = cell.coin?.modifier || null;
                const orbTierClass = isJpOrb
                  ? 'orb-tier-jackpot'
                  : modType === 'collector'
                  ? 'orb-tier-collector'
                  : modType === 'multiplier'
                  ? 'orb-tier-multiplier'
                  : modType === 'hammer'
                  ? 'orb-tier-hammer'
                  : cMult >= 12
                  ? 'orb-tier-solar'
                  : cMult >= 8
                  ? 'orb-tier-ruby'
                  : cMult >= 5
                  ? 'orb-tier-amethyst'
                  : cMult >= 3
                  ? 'orb-tier-sapphire'
                  : 'orb-tier-emerald';
                const orbAccent =
                  modType === 'collector'
                    ? '#06b6d4'
                    : modType === 'multiplier'
                    ? '#f59e0b'
                    : modType === 'hammer'
                    ? '#10b981'
                    : cell.coin?.color || '#fde047';

                return (
                  <div
                    key={cell.id}
                    className={`hw-cell-tile ${
                      isStoneSealed
                        ? 'cell-stone-sealed'
                        : isCursedSand
                        ? 'cell-cursed-sand'
                        : cell.locked
                        ? `cell-locked ${orbTierClass}`
                        : 'cell-empty'
                    } ${cell.isNew ? 'cell-new-land' : ''} ${
                      !cell.locked && !isStoneSealed && !isCursedSand && hwIsSpinning ? 'cell-spinning-active' : ''
                    }`}
                    style={cell.locked ? { '--orb-accent': orbAccent } : undefined}
                  >
                    <div className="hw-cell-bg-carving" />
                    {isStoneSealed ? (
                      <div className="hw-stone-lock-overlay">
                        <span className="hw-stone-lock-icon">🪨</span>
                        <span className="hw-stone-lock-label">SEALED STONE</span>
                      </div>
                    ) : isCursedSand ? (
                      <div className="hw-cursed-sand-overlay">
                        <span className="hw-cursed-icon">⏳</span>
                        <span className="hw-cursed-label">CURSED SAND</span>
                      </div>
                    ) : (
                      <>
                    {cell.isNew && cell.coin && (
                      <div className="hw-cell-win-micro-burst" aria-hidden="true">
                        <span className="hw-cell-shockwave" />
                        <span className="hw-cell-shockwave ring-2" />
                        <span className="hw-cell-floating-delta">
                          +{formatAmt(cell.coin.coins)}
                        </span>
                        <span className="hw-mini-coin c1">🪙</span>
                        <span className="hw-mini-coin c2">🌈</span>
                        <span className="hw-mini-coin c3">💎</span>
                        <span className="hw-mini-coin c4">✨</span>
                      </div>
                    )}
                    {cell.locked && cell.coin ? (
                      <div className="hw-orb-content">
                        <span className="hw-orb-prismatic-ring" aria-hidden="true" />
                        <span className="hw-orb-shimmer-sweep" aria-hidden="true" />
                        <img
                          src={cell.coin.icon}
                          alt=""
                          className="hw-orb-icon"
                          draggable={false}
                        />
                        <span
                          className="hw-orb-badge"
                          style={{
                            color: '#ffffff',
                            background: orbAccent,
                          }}
                        >
                          {modType === 'collector'
                            ? '⚡ COLLECTOR'
                            : modType === 'multiplier'
                            ? '🔥 2× SURGE'
                            : modType === 'hammer'
                            ? '🔨 HAMMER'
                            : cell.coin.label}
                        </span>
                        <div className="hw-orb-coins">
                          <PsdGoldNumber value={isSC ? Number(cell.coin.coins).toFixed(2) : cell.coin.coins} height={18} gap={-2} />
                        </div>
                      </div>
                    ) : hwIsSpinning ? (
                      <div className="hw-cell-spinning-vortex" aria-hidden="true">
                        <span className="hw-vortex-ring" />
                        <div className="hw-spinning-icons-strip">
                          <span>🪙</span>
                          <span>💎</span>
                          <span>👑</span>
                          <span>☀️</span>
                          <span>⚡</span>
                        </div>
                      </div>
                    ) : (
                      <div className="hw-empty-placeholder">
                        <span className="hw-empty-ring" />
                        <span className="hw-empty-dot" />
                      </div>
                    )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Grand Harvest Celebration Banner when Auto-Play Completes */}
            {hwCompleted && (
              <div className="hw-harvest-complete-banner" aria-live="polite">
                <div className="hw-harvest-coin-shower" aria-hidden="true">
                  <span className="hh-coin c1">🪙</span>
                  <span className="hh-coin c2">💎</span>
                  <span className="hh-coin c3">🌈</span>
                  <span className="hh-coin c4">👑</span>
                  <span className="hh-coin c5">🪙</span>
                  <span className="hh-coin c6">✨</span>
                </div>
                <span className="hw-harvest-eyebrow">
                  ✨ AUTOMATIC HOLD &amp; WIN COMPLETED ({hwLockedCount}/15 JEWEL ORBS LOCKED) ✨
                </span>
                <strong className="hw-harvest-total-text">
                  VAULT HARVESTED: +{formatAmt(hwTotalWin)} {unitLabel}!
                </strong>
              </div>
            )}

            <div className="hw-controls-panel">
              {hwCompleted ? (
                <div className="ra-banner" style={{ textAlign: 'center', fontWeight: 700 }}>
                  👑 HOLD &amp; WIN COMPLETED — {nextChamberId && isMultiChamberTour ? 'ADVANCING TO NEXT CHAMBER...' : `TOTAL HARVEST: +${formatAmt(hwTotalWin)} ${unitLabel}`}
                </div>
              ) : (
                <button
                  type="button"
                  className="hw-respin-btn hw-auto-active-btn"
                  onClick={handleHoldSpinRespin}
                  disabled={hwIsSpinning || hwSpinsLeft <= 0}
                >
                  <RotateCw size={18} className="spin-icon-anim" />
                  <span>
                    {hwIsSpinning
                      ? `🌈 AUTO-SPINNING RESPIN #${hwRoundNum}... ORBS CASCADING!`
                      : `⚡ AUTO-PLAYING RESPINS (${hwSpinsLeft} LEFT · RESETS TO 3 ON HIT)`}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* SCREEN 3: 3-FLOOR PUSH-YOUR-LUCK "CURSE OR CROWN" RELIC VAULT */}
        {activeTab === 'vault' && (
          <div className="bonus-vault-stage">
            {isStandaloneTacticalVault && tacticalVault ? (
              <>
                {/* 3-Floor Descent Stepper */}
                <div className="tactical-floor-ladder">
                  {[
                    { f: 1, label: 'FLOOR 1: OUTER CRYPT (1× • 3 TRAPS)' },
                    { f: 2, label: "FLOOR 2: PHARAOH'S TREASURY (2.5× • 3 TRAPS)" },
                    { f: 3, label: 'FLOOR 3: SOVEREIGN SANCTUM (5× • 50/50 TRAPS)' },
                  ].map((item) => (
                    <div
                      key={item.f}
                      className={`tactical-floor-pip ${
                        tacticalVault.floor === item.f
                          ? 'floor-current'
                          : tacticalVault.floor > item.f
                          ? 'floor-cleared'
                          : 'floor-locked'
                      }`}
                    >
                      {tacticalVault.floor > item.f ? '✓ ' : ''}
                      {item.label}
                    </div>
                  ))}
                </div>

                {/* Banked (100% Safe) vs Unbanked (50% At Risk on Trap) HUD */}
                <div className="bonus-stats-ribbon bonus-stats-ribbon-4">
                  <div className="bonus-stat-pill">
                    <span>🔒 BANKED (100% SAFE)</span>
                    <strong>+{formatAmt(unitsToCoins(tacticalVault.bankedUnits))} {unitLabel}</strong>
                  </div>
                  <div className="bonus-stat-pill mult-pill">
                    <span>⚡ UNBANKED FLOOR {tacticalVault.floor}</span>
                    <strong>+{formatAmt(unitsToCoins(tacticalVault.unbankedFloorUnits))} {unitLabel}</strong>
                  </div>
                  <div className="bonus-stat-pill">
                    <span>MULTIPLIER / TRAPS</span>
                    <strong>{tacticalVault.multiplier}× • {tacticalVault.trapCount} 💀</strong>
                  </div>
                  <div className="bonus-stat-pill">
                    <span>🛡️ ANKH SHIELDS</span>
                    <strong>{tacticalVault.ankhShieldsAvailable} READY</strong>
                  </div>
                </div>

                <div className="bonus-live-banner">
                  <Flame size={16} />
                  <span>{vaultBanner}</span>
                </div>

                {/* Trap Hit -> Ankh Shield Save Prompt (Prospect Theory calibrated) */}
                {tacticalVault.trapPendingShield && (
                  <div className="tactical-decision-card trap-alert-card">
                    <div className="tdc-title">⚠️ BRUTAL CURSE TRAP SPRUNG ON FLOOR {tacticalVault.floor}!</div>
                    <p className="tdc-desc">
                      Your previously banked floors are <strong>100% SAFE</strong>, but this curse will <strong>WIPE 100% of unbanked Floor {tacticalVault.floor} loot</strong> unless you deflect it with an <strong>Ankh Shield</strong>!
                    </p>
                    <div className="tdc-actions">
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="tdc-btn btn-shield-save"
                        onClick={() => handleTacticalVaultAction('use_shield')}
                      >
                        🛡️ USE ANKH SHIELD (BLOCK WIPEOUT &amp; KEEP 100% LOOT • {tacticalVault.ankhShieldsAvailable} LEFT)
                      </button>
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="tdc-btn btn-accept-curse"
                        onClick={() => handleTacticalVaultAction('accept_curse')}
                      >
                        💀 ACCEPT CURSE (WIPE UNBANKED FLOOR &amp; KEEP BANKED FLOORS)
                      </button>
                    </div>
                  </div>
                )}

                {/* Floor Key Found -> Bank vs Descend Decision Card */}
                {tacticalVault.awaitingFloorDecision && !tacticalVault.completed && !tacticalVault.trapPendingShield && (
                  <div className="tactical-decision-card descend-choice-card">
                    <div className="tdc-title">🗝️ KEY UNLOCKED! BANK SAFELY OR DESCEND DEEPER?</div>
                    <p className="tdc-desc">
                      Descending locks all current Floor {tacticalVault.floor} winnings into your <strong>100% PROTECTED BANK</strong> and opens Floor {tacticalVault.floor + 1} with massive multipliers!
                    </p>
                    <div className="tdc-actions">
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="tdc-btn btn-bank-safe"
                        onClick={() => handleTacticalVaultAction('bank')}
                      >
                        🔒 BANK +{formatAmt(unitsToCoins(tacticalVault.totalWinUnits))} {unitLabel} &amp; EXIT
                      </button>
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="tdc-btn btn-descend-deeper"
                        onClick={() => handleTacticalVaultAction('descend')}
                      >
                        🗝️ DESCEND TO FLOOR {tacticalVault.floor + 1} (LOCK FLOOR {tacticalVault.floor} SAFE!)
                      </button>
                    </div>
                  </div>
                )}

                {/* Interactive Vault Grid for Current Floor (12 / 9 / 6 tiles) */}
                <div className={`vault-3d-grid vault-floor-count-${tacticalVault.tileCount}`}>
                  {(tacticalVault.tiles || []).map((t) => {
                    const style = BONUS_CONFIG.vaultTileStyles[t.idx % BONUS_CONFIG.vaultTileStyles.length];
                    const isRev = Boolean(t.picked || tacticalVault.completed);
                    const isTrap = t.kind === 'trap';
                    const isKey = t.kind === 'key';
                    return (
                      <button
                        key={t.idx}
                        type="button"
                        disabled={tacticalBusy || t.picked || tacticalVault.completed || tacticalVault.trapPendingShield}
                        className={`vault-3d-tile ${style.tileClass} ${t.picked ? 'tile-picked-win' : ''} ${
                          isRev && isTrap ? 'tile-trap-revealed' : ''
                        } ${isRev && isKey ? 'tile-key-revealed' : ''}`}
                        onClick={(e) => handleTacticalVaultAction('pick', t.idx, e)}
                      >
                        <div className="vault-tile-velvet-cushion">
                          <span className="corner-gem tl" />
                          <span className="corner-gem tr" />
                          <span className="corner-gem bl" />
                          <span className="corner-gem br" />
                        </div>
                        <div className="vault-tile-pop-artifact" style={{ '--tile-tilt': style.tilt }}>
                          <img src={style.art} alt={style.title} className="vault-pop-img" draggable={false} />
                        </div>
                        {isRev ? (
                          <div className={`vault-prize-overlay ${t.picked ? 'picked-win-shimmer' : ''}`}>
                            <span className="vault-prize-tag">
                              {isTrap ? `💀 ${t.label}` : isKey ? `🗝️ ${t.label}` : t.label}
                            </span>
                            {!isTrap && (
                              <div className="vault-prize-digits">
                                <PsdGoldNumber
                                  value={isSC ? Number(unitsToCoins(t.units)).toFixed(2) : unitsToCoins(t.units)}
                                  height={20}
                                  gap={-2}
                                />
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="vault-tile-caption">
                            <span>FLOOR {tacticalVault.floor} SEAL #{t.idx + 1}</span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Anytime Voluntary Bank Button (once player has earned anything on the current floor) */}
                {!tacticalVault.completed && !tacticalVault.trapPendingShield && tacticalVault.totalWinUnits > 0 && (
                  <div className="hw-controls-panel" style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      disabled={tacticalBusy}
                      className="tdc-btn btn-bank-safe"
                      onClick={() => handleTacticalVaultAction('bank')}
                    >
                      🔒 WALK AWAY &amp; BANK ALL +{formatAmt(unitsToCoins(tacticalVault.totalWinUnits))} {unitLabel} SAFELY
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
            <div className="bonus-stats-ribbon">
              <div className="bonus-stat-pill">
                <span>VAULT PICKS LEFT</span>
                <strong>{picksLeft}</strong>
              </div>
              <div className={`bonus-stat-pill mult-pill ${multiplierBlaze ? 'mult-blazing' : ''}`}>
                <span>ACTIVE VAULT MULTIPLIER</span>
                <strong>{vaultMultiplier}×</strong>
              </div>
              <div className="bonus-stat-pill">
                <span>SCATTER TRIGGER BONUS</span>
                <strong>+{formatAmt(bonusSession.scatterWinCoins || 0)}</strong>
              </div>
            </div>

            <div className="bonus-live-banner">
              <Flame size={16} />
              <span>{vaultBanner}</span>
            </div>

            <div className="vault-3d-grid">
              {vaultTiles.map((tile) => {
                const isRevealed = tile.picked || picksLeft === 0;
                const isUnpickedReveal = !tile.picked && picksLeft === 0;
                const isBursting = burstTiles.has(tile.id);

                return (
                  <button
                    key={tile.id}
                    className={`vault-3d-tile ${tile.tileClass} ${
                      tile.picked ? 'tile-picked-win' : ''
                    } ${isUnpickedReveal ? 'tile-unpicked-dim' : ''}`}
                    onClick={(e) => handlePickTile(tile.id, e)}
                    disabled={tile.picked || picksLeft <= 0}
                  >
                    {isBursting && (
                      <div className="vault-tile-burst-effect" aria-hidden="true">
                        <div className="burst-shockwave-ring" />
                        <div className="burst-shockwave-ring secondary-ring" />
                        <div className="burst-spark-glow" />
                        <span className="vault-burst-coin vc-1">🪙</span>
                        <span className="vault-burst-coin vc-2">💎</span>
                        <span className="vault-burst-coin vc-3">🪙</span>
                        <span className="vault-burst-coin vc-4">✨</span>
                        <span className="vault-burst-coin vc-5">🪙</span>
                        <span className="vault-burst-coin vc-6">👑</span>
                      </div>
                    )}

                    <div className="vault-tile-velvet-cushion">
                      <span className="corner-gem tl" />
                      <span className="corner-gem tr" />
                      <span className="corner-gem bl" />
                      <span className="corner-gem br" />
                    </div>

                    <div
                      className="vault-tile-pop-artifact"
                      style={{ '--tile-tilt': tile.tilt }}
                    >
                      <img
                        src={tile.art}
                        alt={tile.title}
                        className="vault-pop-img"
                        draggable={false}
                      />
                    </div>

                    {isRevealed ? (
                      <div className={`vault-prize-overlay ${tile.picked ? 'picked-win-shimmer' : ''}`}>
                        {tile.picked && (
                          <span className="vault-picked-crown-badge" aria-hidden="true">
                            ✨ WON!
                          </span>
                        )}
                        <span className="vault-prize-tag">{tile.prize.label}</span>
                        <div className="vault-prize-digits">
                          <PsdGoldNumber
                            value={
                              isSC
                                ? Number(
                                    tile.picked
                                      ? tile.awardedCoins
                                      : roundWin(tile.prize.baseCoins * vaultMultiplier)
                                  ).toFixed(2)
                                : tile.picked
                                ? tile.awardedCoins
                                : Math.round(tile.prize.baseCoins * vaultMultiplier)
                            }
                            height={22}
                            gap={-2}
                          />
                        </div>
                        <span className="vault-coins-unit">{unitLabel}</span>
                      </div>
                    ) : (
                      <div className="vault-tile-caption">
                        <span>{tile.title}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {picksLeft <= 0 && (
              <div className="hw-controls-panel" style={{ marginTop: '8px' }}>
                <div className="ra-banner" style={{ textAlign: 'center', fontWeight: 700 }}>
                  🏺 ALL VAULT RELICS UNSEALED — {nextChamberId && isMultiChamberTour ? 'ADVANCING TO NEXT CHAMBER...' : `TOTAL VAULT WIN: +${formatAmt(vaultWinCoins)} ${unitLabel}`}
                </div>
              </div>
            )}
              </>
            )}
          </div>
        )}

        {/* SCREEN 4: 3-RING CONCENTRIC CABOCHON FORTUNE WHEEL */}
        {activeTab === 'wheel' && (
          <div className="bonus-wheel-stage">
            <div className="tactical-floor-ladder">
              {[
                { r: 1, label: 'RING 1: OUTER BRONZE (1×)' },
                { r: 2, label: 'RING 2: MIDDLE SAPPHIRE (2×)' },
                { r: 3, label: 'RING 3: INNER SOVEREIGN (5× • 500×)' },
              ].map((item) => (
                <div
                  key={item.r}
                  className={`tactical-floor-pip ${
                    wheelRing === item.r ? 'floor-current' : wheelRing > item.r ? 'floor-cleared' : 'floor-locked'
                  }`}
                >
                  {wheelRing > item.r ? '✓ ' : ''}
                  {item.label}
                </div>
              ))}
            </div>

            <div className="bonus-stats-ribbon">
              <div className="bonus-stat-pill">
                <span>ACTIVE RING</span>
                <strong>RING {wheelRing} / 3</strong>
              </div>
              <div className="bonus-stat-pill">
                <span>WHEEL SPINS LEFT</span>
                <strong>{wheelSpinsLeft}</strong>
              </div>
              <div className="bonus-stat-pill mult-pill">
                <span>WHEEL WEDGE MULTIPLIER</span>
                <strong>{wheelMultiplier}×</strong>
              </div>
              <div className="bonus-stat-pill">
                <span>WHEEL WINNINGS</span>
                <strong>+{formatAmt(wheelWinCoins)} {unitLabel}</strong>
              </div>
            </div>

            <div className="bonus-live-banner">
              <Sparkles size={16} />
              <span>{wheelBanner}</span>
            </div>

            <div className="wheel-chamber-layout">
              <div className="wheel-canvas-container">
                <div className={`wheel-top-pointer ${wheelSpinning ? 'flapper-vibrating' : ''}`}>
                  ▼
                  {wheelSpinning && <span className="wheel-pointer-spark" />}
                </div>

                <canvas
                  ref={wheelCanvasRef}
                  width={420}
                  height={420}
                  className="chakra-wheel-canvas"
                />

                <button
                  className="wheel-center-scarab-btn"
                  onClick={handleSpinWheel}
                  disabled={wheelSpinning || wheelSpinsLeft <= 0}
                  title="Click to Spin the 3D Fortune Wheel!"
                >
                  <img
                    src={BONUS_CONFIG.wheelCenterIcon}
                    alt="Spin Wheel"
                    className="wheel-center-scarab-img"
                    draggable={false}
                  />
                  <span>{wheelSpinning ? 'SPINNING' : 'SPIN'}</span>
                </button>

                {/* Celebratory Fortune Wheel Wedge Win Pop-Up */}
                {wheelWinPop && (
                  <div
                    key={wheelWinPop.id}
                    className={`wheel-win-celebration-pop pop-${wheelWinPop.type}`}
                    onClick={() => setWheelWinPop(null)}
                  >
                    <div className="wheel-pop-coins-ring" aria-hidden="true">
                      <span className="wp-coin c1">🪙</span>
                      <span className="wp-coin c2">✨</span>
                      <span className="wp-coin c3">💎</span>
                      <span className="wp-coin c4">🪙</span>
                      <span className="wp-coin c5">👑</span>
                      <span className="wp-coin c6">🪙</span>
                    </div>
                    <span className="wheel-pop-subtitle">{wheelWinPop.subtitle}</span>
                    <strong className="wheel-pop-title" style={{ color: wheelWinPop.color }}>
                      {wheelWinPop.title}
                    </strong>
                    {wheelWinPop.coins > 0 && (
                      <div className="wheel-pop-digits">
                        <PsdGoldNumber
                          value={isSC ? Number(wheelWinPop.coins).toFixed(2) : wheelWinPop.coins}
                          height={28}
                          gap={-2}
                        />
                        <span className="wheel-pop-unit">{unitLabel}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="wheel-controls-panel">
                <h3>{BONUS_CONFIG.wheelTitle}</h3>
                <p>{BONUS_CONFIG.wheelDescription}</p>

                {wheelSpinsLeft > 0 || wheelSpinning ? (
                  <button
                    className="wheel-spin-cta-btn"
                    onClick={handleSpinWheel}
                    disabled={wheelSpinning || wheelSpinsLeft <= 0}
                  >
                    <RotateCw size={18} className={wheelSpinning ? 'spin-icon-anim' : ''} />
                    <span>
                      {wheelSpinning
                        ? '3D FORTUNE WHEEL SPINNING...'
                        : `SPIN 3D FORTUNE WHEEL (${wheelSpinsLeft} LEFT)`}
                    </span>
                  </button>
                ) : (
                  <div className="ra-banner" style={{ textAlign: 'center', fontWeight: 700 }}>
                    🎡 ALL FORTUNE WHEEL SPINS COMPLETED — {nextChamberId && isMultiChamberTour ? 'ADVANCING TO NEXT CHAMBER...' : `TOTAL WHEEL WIN: +${formatAmt(wheelWinCoins)} ${unitLabel}`}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 5: FORKED ASCENSION OF RA (NILE vs. STORM DUAT + TACTICAL SHIELD) */}
        {activeTab === 'ascension' && (
          <div className="bonus-ascension-stage">
            {isStandaloneTacticalAscension && tacticalAscension ? (
              <>
                <div className="bonus-stats-ribbon bonus-stats-ribbon-4">
                  <div className="bonus-stat-pill">
                    <span>CURRENT GATE</span>
                    <strong>
                      {tacticalAscension.gateIndex >= 0
                        ? `GATE #${tacticalAscension.gateIndex + 1} (${tacticalAscension.currentMult}×)`
                        : 'GATE #1 READY'}
                    </strong>
                  </div>
                  <div className="bonus-stat-pill mult-pill">
                    <span>BANKABLE WIN</span>
                    <strong>+{formatAmt(unitsToCoins(tacticalAscension.totalWinUnits))} {unitLabel}</strong>
                  </div>
                  <div className="bonus-stat-pill">
                    <span>SOLAR / ANKH SHIELDS</span>
                    <strong>
                      {tacticalAscension.solarShieldAvailable ? '☀️ 1 SOLAR' : '☀️ USED'} • 🛡️ {tacticalAscension.ankhShieldsAvailable}
                    </strong>
                  </div>
                  <div className="bonus-stat-pill">
                    <span>DUAT SHARDS EARNED</span>
                    <strong>+{tacticalAscension.shardBonus || 0} SHARDS</strong>
                  </div>
                </div>

                <div className="bonus-live-banner">
                  <Sun size={16} />
                  <span>{raBanner}</span>
                </div>

                {/* 8 Celestial Gates Dual-Lane Ladder */}
                <div className="ra-gates-track">
                  {(tacticalAscension.gates || []).map((g, idx) => {
                    const isPassed = tacticalAscension.gateIndex > idx;
                    const isCurrent = tacticalAscension.gateIndex === idx;
                    const isDead = tacticalAscension.crashed && isCurrent;
                    const hist = (tacticalAscension.history || []).find((h) => h.gate === g.gate);
                    return (
                      <div
                        key={g.gate}
                        className={`ra-gate-node ${isPassed ? 'gate-passed' : ''} ${
                          isCurrent ? 'gate-current' : ''
                        } ${isDead ? 'gate-dead' : ''}`}
                      >
                        <div className="gate-number-tag">GATE #{g.gate}</div>
                        <div className="gate-sun-disk">
                          {isCurrent && <div className="ra-solar-chariot-avatar">☀️</div>}
                          <span className="gate-mult-val">
                            {hist ? `${hist.mult}×` : `${g.nileMult}× / ${g.duatMult}×`}
                          </span>
                        </div>
                        <div className="gate-lane-mini">
                          {hist ? (hist.lane === 'duat' ? '⚡ DUAT' : '🌊 NILE') : `🌊${Math.round((1 - g.nileCrash) * 100)}% ⚡${Math.round((1 - g.duatCrash) * 100)}%`}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Interactive Lane Choice + Shield Toggles */}
                {!tacticalAscension.completed && tacticalAscension.nextGate ? (
                  <div className="tactical-ascension-controls">
                    <div className="tactical-shield-toggles">
                      <button
                        type="button"
                        disabled={!tacticalAscension.solarShieldAvailable || tacticalBusy}
                        onClick={() => {
                          setArmSolarShield((p) => !p);
                          if (!armSolarShield) setArmAnkhShield(false);
                        }}
                        className={`shield-toggle-pill ${armSolarShield ? 'shield-armed' : ''}`}
                      >
                        🛡️ {armSolarShield ? 'SOLAR SHIELD ARMED FOR THIS GATE!' : tacticalAscension.solarShieldAvailable ? 'ARM FREE SOLAR SHIELD (1 USE)' : 'SOLAR SHIELD EXPENDED'}
                      </button>

                      {tacticalAscension.ankhShieldsAvailable > 0 && (
                        <button
                          type="button"
                          disabled={tacticalBusy}
                          onClick={() => {
                            setArmAnkhShield((p) => !p);
                            if (!armAnkhShield) setArmSolarShield(false);
                          }}
                          className={`shield-toggle-pill ${armAnkhShield ? 'shield-armed' : ''}`}
                        >
                          🛡️ {armAnkhShield ? 'ANKH SHIELD ARMED!' : `ARM ANKH SHIELD (${tacticalAscension.ankhShieldsAvailable} AVAIL)`}
                        </button>
                      )}
                    </div>

                    <div className="ascension-fork-grid">
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="ascension-lane-btn lane-nile"
                        onClick={() => handleTacticalAscensionAction('climb', 'nile')}
                      >
                        <strong>🌊 SAFE NILE PATH — GATE #{tacticalAscension.nextGate.gate}</strong>
                        <span>
                          {tacticalAscension.nextGate.nileMult}× MULTIPLIER • {Math.round(tacticalAscension.nextGate.nileCrash * 100)}% STORM RISK
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="ascension-lane-btn lane-duat"
                        onClick={() => handleTacticalAscensionAction('climb', 'duat')}
                      >
                        <strong>⚡ STORM DUAT PATH — GATE #{tacticalAscension.nextGate.gate}</strong>
                        <span>
                          {tacticalAscension.nextGate.duatMult}× MULTIPLIER + {tacticalAscension.nextGate.duatShards} SHARDS • {Math.round(tacticalAscension.nextGate.duatCrash * 100)}% RISK
                        </span>
                      </button>
                    </div>

                    {tacticalAscension.canCashOut && (
                      <button
                        type="button"
                        disabled={tacticalBusy}
                        className="ra-cashout-btn cashout-pulsing"
                        onClick={() => handleTacticalAscensionAction('cashout')}
                      >
                        <TrendingUp size={20} />
                        <span>
                          🔒 CASH OUT SAFELY NOW: +{formatAmt(unitsToCoins(tacticalAscension.totalWinUnits))} {unitLabel} ({tacticalAscension.currentMult}×)
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="ra-banner" style={{ textAlign: 'center', fontWeight: 800, marginTop: 10 }}>
                    {tacticalAscension.crashed
                      ? `⚡ STORM STRUCK — CONSOLATION SAFETY FLOOR +${formatAmt(unitsToCoins(tacticalAscension.totalWinUnits))} ${unitLabel} BANKED!`
                      : `👑 ASCENSION SECURED! +${formatAmt(unitsToCoins(tacticalAscension.totalWinUnits))} ${unitLabel} (${tacticalAscension.currentMult}×) CREDITED!`}
                  </div>
                )}
              </>
            ) : (
              <>
            <div className="bonus-stats-ribbon bonus-stats-ribbon-4">
              <div className="bonus-stat-pill">
                <span>ACTIVE GATE</span>
                <strong>{raStep >= 0 ? `${ascensionNodes[raStep]}×` : 'GATE #1 READY'}</strong>
              </div>
              <div className="bonus-stat-pill mult-pill">
                <span>BANKABLE WIN</span>
                <strong>+{formatAmt(currentCashOutCoins)} {unitLabel}</strong>
              </div>
              <div className="bonus-stat-pill">
                <span>SOLAR AEGIS SHIELD</span>
                <strong>{raShieldActive ? '🛡️ READY (1 HIT)' : '⚡ EXPENDED'}</strong>
              </div>
              <div className="bonus-stat-pill">
                <span>CHARIOT FLIGHTS</span>
                <strong>
                  {raFlying
                    ? 'ASCENDING SKY...'
                    : `${raFlightsLeft} ${raFlightsLeft === 1 ? 'FLIGHT' : 'FLIGHTS'} LEFT`}
                </strong>
              </div>
            </div>

            <div className="bonus-live-banner">
              <Sun size={16} />
              <span>{raBanner}</span>
            </div>

            {/* Visual 8 Celestial Gates Multiplier Ladder Track */}
            <div className="ra-gates-track">
              {ascensionNodes.map((mult, idx) => {
                const isPassed = raStep > idx;
                const isCurrent = raStep === idx;
                const isDead = raCrashed && isCurrent;
                const isBurstGate = raGateBurstStep === idx && !isDead;

                return (
                  <div
                    key={idx}
                    className={`ra-gate-node ${isPassed ? 'gate-passed' : ''} ${
                      isCurrent ? 'gate-current' : ''
                    } ${isDead ? 'gate-dead' : ''} ${isBurstGate ? 'gate-win-burst-active' : ''}`}
                  >
                    {isBurstGate && (
                      <div className="ra-gate-win-micro-burst" aria-hidden="true">
                        <span className="ra-gate-halo-ring" />
                        <span className="ra-gate-floating-coins">
                          +{formatAmt(roundWin(mult * effectiveBet))}
                        </span>
                        <span className="ra-gate-spark s1">☀️</span>
                        <span className="ra-gate-spark s2">🪙</span>
                        <span className="ra-gate-spark s3">✨</span>
                      </div>
                    )}
                    <div className="gate-number-tag">GATE #{idx + 1}</div>
                    <div className="gate-sun-disk">
                      {isCurrent && (
                        <div className="ra-solar-chariot-avatar" aria-hidden="true">
                          ☀️
                        </div>
                      )}
                      <span className="gate-mult-val">{mult}×</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Golden Chariot Cashout Celebration Banner & Coin Shower */}
            {raCashoutShower && (
              <div className="ra-cashout-celebration-banner" aria-live="polite">
                <div className="ra-cashout-coin-fountain" aria-hidden="true">
                  <span className="rc-coin c1">🪙</span>
                  <span className="rc-coin c2">☀️</span>
                  <span className="rc-coin c3">💎</span>
                  <span className="rc-coin c4">🪙</span>
                  <span className="rc-coin c5">👑</span>
                  <span className="rc-coin c6">🪙</span>
                </div>
                <span className="ra-cashout-tag">SOLAR CHARIOT TREASURY SECURED!</span>
                <strong className="ra-cashout-amount">
                  +{formatAmt(raWinCoins)} {unitLabel} (×{activeRaMultiplier})
                </strong>
              </div>
            )}

            {/* Interactive Flight Controls */}
            <div className="ra-controls-panel">
              {!raFlying && raFlightsLeft > 0 ? (
                <button
                  type="button"
                  className="ra-launch-btn"
                  onClick={handleStartAscension}
                >
                  <Sun size={20} className="launch-sun-icon" />
                  <span>
                    {raCashedOut || raCrashed
                      ? `LAUNCH SUN CHARIOT FLIGHT #2 (${raFlightsLeft} LEFT)`
                      : `LAUNCH SUN CHARIOT (${raFlightsLeft} FLIGHTS • 8 GATES)`}
                  </span>
                </button>
              ) : !raFlying && raFlightsLeft <= 0 ? (
                <div className="ra-banner" style={{ textAlign: 'center', fontWeight: 700 }}>
                  ☀️ ALL CHARIOT FLIGHTS COMPLETED — COLLECT YOUR SERVER-VERIFIED BONUS!
                </div>
              ) : (
                <button
                  type="button"
                  className={`ra-cashout-btn ${raFlying && raStep >= 0 ? 'cashout-pulsing' : ''}`}
                  onClick={handleCashOutAscension}
                  disabled={!raFlying || raStep < 0}
                >
                  <TrendingUp size={20} />
                  <span>
                    {`CASH OUT NOW: +${formatAmt(currentCashOutCoins)} ${unitLabel} (×${activeRaMultiplier})`}
                  </span>
                </button>
              )}
            </div>
              </>
            )}
          </div>
        )}

        {/* Footer: Total Bonus Payout & Collect Button */}
        <div className="bonus-modal-footer">
          <div className={`bonus-total-summary ${footerWinPulse ? 'bonus-total-pulse-active' : ''}`}>
            <span className="bonus-total-label">
              TOTAL BONUS FEATURE WINNINGS ({isSC ? 'SWEEPS COINS' : 'GOLD COINS'}):
            </span>
            <div className="bonus-total-digits">
              <PsdGoldNumber
                value={isSC ? Number(totalCombinedBonusWin).toFixed(2) : Math.round(totalCombinedBonusWin)}
                height={32}
                gap={-2}
              />
              {footerWinPulse && (
                <span key={footerWinPulse.id} className="bonus-footer-delta-pop">
                  +{formatAmt(footerWinPulse.delta)}!
                </span>
              )}
            </div>
            <span className="bonus-total-usd">
              ({isSC
                ? `$${Number(totalCombinedBonusWin).toFixed(2)} USD PRIZE VALUE`
                : 'SOCIAL GOLD COINS • ENTERTAINMENT PLAY'}
              )
            </span>
          </div>

          <div className="bonus-footer-actions">
            {(!bonusSession.defaultGame || bonusSession.defaultGame === 'doors') && activeTab !== 'doors' && (
              <button
                className="bonus-switch-game-btn"
                onClick={() => setActiveTab('doors')}
                disabled={wheelSpinning || hwIsSpinning || raFlying}
              >
                <Crown size={16} />
                <span>Doors Portal</span>
              </button>
            )}

            {(!bonusSession.defaultGame || bonusSession.defaultGame === 'doors') && activeTab !== 'doors' && nextAvailableChamber && (
              <button
                type="button"
                className="bonus-switch-game-btn next-chamber-cta-btn"
                onClick={() => {
                  soundEngine.playButtonClick();
                  setActiveTab(nextAvailableChamber.id);
                }}
                disabled={wheelSpinning || hwIsSpinning || raFlying}
                title="Continue your bonus adventure in the next chamber!"
              >
                <Sparkles size={16} />
                <span>NEXT: {nextAvailableChamber.label}</span>
              </button>
            )}

            <button
              className="bonus-collect-btn"
              onClick={() => {
                if (isStandaloneTacticalVault && tacticalVault && !tacticalVault.completed) {
                  handleTacticalVaultAction('bank');
                  return;
                }
                if (isStandaloneTacticalAscension && tacticalAscension && !tacticalAscension.completed && tacticalAscension.canCashOut) {
                  handleTacticalAscensionAction('cashout');
                  return;
                }
                soundEngine.playWin(true);
                const srv = serverBonusRef.current;
                onCompleteBonus({
                  totalWin: srv?.totalWin ?? totalCombinedBonusWin ?? 0,
                  balance: srv?.balance ?? null,
                  missions: tacticalMissionsRef.current || srv?.missions || null,
                  currency: srv?.currency || effectiveCurrency,
                  mode: 'bonus_chamber',
                });
              }}
              disabled={
                wheelSpinning ||
                hwIsSpinning ||
                raFlying ||
                tacticalBusy ||
                (isStandaloneTacticalAscension && tacticalAscension && !tacticalAscension.completed && !tacticalAscension.canCashOut)
              }
            >
              <CheckCircle2 size={18} />
              <span>
                {isStandaloneTacticalVault && tacticalVault && !tacticalVault.completed
                  ? `🔒 BANK & COLLECT ${formatAmt(totalCombinedBonusWin)} ${unitLabel}`
                  : isStandaloneTacticalAscension && tacticalAscension && !tacticalAscension.completed
                  ? tacticalAscension.canCashOut
                    ? `🔒 CASH OUT ${formatAmt(totalCombinedBonusWin)} ${unitLabel}`
                    : 'CHOOSE A LANE FOR GATE #1'
                  : tourFinishedCountdown !== null
                  ? `🎉 AUTO-COLLECTING ${formatAmt(totalCombinedBonusWin)} ${unitLabel} IN ${tourFinishedCountdown}s!`
                  : `COLLECT ${formatAmt(totalCombinedBonusWin)} ${unitLabel}`}
              </span>
            </button>
          </div>
        </div>

        {/* Ambient floating hieroglyphic particles */}
        <div className="vault-ambient-particles" aria-hidden="true">
          <span className="vault-hieroglyph-float p1">𓋹</span>
          <span className="vault-hieroglyph-float p2">𓊹</span>
          <span className="vault-hieroglyph-float p3">𓆣</span>
          <span className="vault-hieroglyph-float p4">𓂀</span>
          <span className="vault-hieroglyph-float p5">𓇳</span>
        </div>

        {/* Floating Flying Coin Prize Toasts with 3D Coin & Gem Particle Eruption */}
        {floatingPrizes.map((toast) => (
          <div
            key={toast.id}
            className={`bonus-flying-prize-toast ${toast.isJackpot ? 'jackpot-toast' : ''} toast-variant-${
              toast.variant || 'gold'
            }`}
            style={{ left: toast.x, top: toast.y }}
          >
            <div className="toast-coin-fountain" aria-hidden="true">
              <span className="toast-coin-p p1">🪙</span>
              <span className="toast-coin-p p2">✨</span>
              <span className="toast-coin-p p3">💎</span>
              <span className="toast-coin-p p4">🪙</span>
              <span className="toast-coin-p p5">✨</span>
              <span className="toast-coin-p p6">🪙</span>
            </div>
            {toast.subtitle && (
              <span className="toast-prize-subtitle">{toast.subtitle}</span>
            )}
            <span className="toast-prize-main">{toast.text}</span>
          </div>
        ))}

        {/* Royal Jackpot Celebration Popup Splash */}
        {jackpotCelebration && (
          <div
            className="vault-jackpot-splash-overlay"
            onClick={() => setJackpotCelebration(null)}
          >
            <div
              className="vault-jackpot-splash-card"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="jp-crown-halo">
                <Crown size={56} className="jp-crown-spin" />
              </div>
              <h2 className="jp-splash-title">ROYAL JACKPOT STRUCK!</h2>
              <div className="jp-splash-tier">{jackpotCelebration.label}</div>
              <div className="jp-splash-amount">
                <PsdGoldNumber
                  value={isSC ? Number(jackpotCelebration.amount).toFixed(2) : jackpotCelebration.amount}
                  height={46}
                  gap={-2}
                />
              </div>
              <p className="jp-splash-sub">
                THE ROYAL PHARAOHS &amp; SACRED CHAKRAS BESTOW THEIR SUPREME TREASURE UPON YOU!
              </p>
              <button
                type="button"
                className="jp-splash-claim-btn"
                onClick={() => setJackpotCelebration(null)}
              >
                CLAIM JACKPOT REWARD
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
