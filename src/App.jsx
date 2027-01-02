import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  Volume2,
  VolumeX,
  BookOpen,
  Sparkles,
  Flame,
  Trophy,
  RotateCcw,
  RotateCw,
  Crown,
  Palette,
  Gem,
  Gift,
  CheckCircle2,
  CreditCard,
  Coins,
  DollarSign,
  KeyRound,
  History,
  ShoppingCart,
  ShieldCheck,
  Menu,
  X,
  Zap,
  Maximize,
  Minimize,
  Lock,
  LogOut,
  User,
  Disc,
  Sliders,
  ChevronDown,
} from 'lucide-react';
import {
  CASINO_BRAND,
  THEME_ASSETS,
  GUARDIANS,
  THEME_COPY,
  COLOR_PALETTES,
  BONUS_CONFIG,
  SYMBOLS,
  PAYLINES,
  BET_TIERS_GC,
  BET_TIERS_SC,
  LINE_OPTIONS,
  LINE_BET_TIERS_SC,
  LINE_BET_TIERS_GC,
  getSymbols,
  getWildSymbol,
  getExpandingSymbol,
  getBonusSymbol,
  getTopHighSymbol,
  getRegularSymbols,
} from './config/slotConfig';
import { SWEEPSTAKES_CONFIG } from './config/sweepstakesConfig';
import { api, ApiError, sessionStore, isNativeCapacitor } from './services/cashierApi';
import {
  preloadGoogleIdentity,
  triggerLobbyGoogleOneTap,
  triggerNativeGoogleSignIn,
  cancelGoogleOneTap,
} from './services/googleIdentity';
import { authenticateWithImmediateUi } from './services/passkeyAuth';
import { probeSilentDeviceGeo, verifyDeviceGeoInteractive } from './services/geoSensor';
import { soundEngine } from './audio/soundEngine';
import SplashScreen from './components/SplashScreen';
import WinCelebrationSplash from './components/WinCelebrationSplash';
import MajorIlluminationEffect from './components/MajorIlluminationEffect';
import PsdGoldNumber from './components/PsdGoldNumber';
import NeonKeyedImage from './components/NeonKeyedImage';
import GuardianMotionVideo from './components/GuardianMotionVideo';
import DcLogoPlaque from './components/DcLogoPlaque';
import AmbientMusicBar from './components/AmbientMusicBar';
import AudioSettingsPanel from './components/AudioSettingsPanel';
import AudioAccessibilityCaptions from './components/AudioAccessibilityCaptions';
import { ambientMusicEngine } from './audio/ambientMusicEngine';
import { audioManager } from './audio/AudioManager';
import AmbientAtmosphere from './components/AmbientAtmosphere';
import CelestialSkyCycle from './components/CelestialSkyCycle';
import CabinetPillars from './components/CabinetPillars';
import JackpotMarqueeBar from './components/JackpotMarqueeBar';
import CabinetGlassOverlay from './components/CabinetGlassOverlay';
import GuardianLightningStrike from './components/GuardianLightningStrike';
import {
  GuardianStoneStatueImage,
  GuardianStoneBreakoutShell,
  GuardianStoneBreakoutCanvas,
  GuardianStoneBreakoutTheater,
} from './components/GuardianStoneBreakout';
import GuardianElementalFx from './components/GuardianElementalFx';
import GuardianAcrobaticsFx from './components/GuardianAcrobaticsFx';
import MissionsPanel from './components/MissionsPanel';
import PharaohMomentumStrip from './components/PharaohMomentumStrip';
import FirstTimeCoach, { FTUE_STEPS } from './components/FirstTimeCoach';
import CoinBuyingGuideModal from './components/CoinBuyingGuideModal';
import CashOutEligibilityModal from './components/CashOutEligibilityModal';
import ExitGameConfirmModal from './components/ExitGameConfirmModal';
import {
  initBackNavigationListeners,
  registerBackHandler,
  confirmExitGame,
} from './utils/backNavigationManager';
import { useMissions } from './retention/useMissions';
import { useRelicAlbum } from './retention/useRelicAlbum';
import { useSolarCup } from './retention/useSolarCup';
import { useStreakCalendar } from './retention/useStreakCalendar';
import { classifySpinOutcome, formatNetOutcomeLabel } from './retention/netWinClassifier';
import { useGamepadControls } from './hooks/useGamepadControls';
import PhaserReelEngine from './engine/PhaserReelEngine';
import PixiSpinFxOverlay from './engine/PixiSpinFxOverlay';
import { honestNoWinStatus } from './engine/spinLifecycle';
import { assetPreloader } from './services/assetPreloader';
import { smoothPerformance } from './plugins/smoothPerformancePlugin';
import {
  guardianAcrobatics,
  ACROBATICS_MOVES,
  STAGE_SIGNATURE_MOVES,
} from './plugins/guardianAcrobaticsPlugin';
import { tactileImpact } from './plugins/tactileImpactPlugin';
import {
  experienceEventManager,
  classifySpinOutcome as classifyExperienceOutcome,
} from './experience/ExperienceEventManager';
import { playerPreferenceManager } from './experience/PlayerPreferenceManager';
import { sessionExperienceManager } from './experience/SessionExperienceManager';
import { anticipationDirector } from './engine/anticipation/AnticipationDirector';
import {
  engagementOrchestrator,
  computeMomentumState,
} from './experience/EngagementOrchestrator';
import './App.css';

// Lazy-loaded secondary modals & bonus stages (cuts critical boot JS parse/eval time by >55% on mobile CPUs)
// Demo forced-outcome buttons: dev builds, or explicitly enabled via VITE_ENABLE_DEMO_FORCED_OUTCOMES=true (GC mode only).
const DEMO_FORCED_OUTCOMES_ENABLED = Boolean(
  import.meta.env?.DEV || import.meta.env?.VITE_ENABLE_DEMO_FORCED_OUTCOMES === 'true'
);
const loadPaymentModal = () => import('./components/CashierModal');
const loadPaytableModal = () => import('./components/PaytableModal');
const loadAuthModal = () => import('./components/AuthModal');
const PaymentModal = lazyWithRetry(loadPaymentModal);
const AdminPayoutCenter = lazyWithRetry(() => import('./components/AdminFinanceConsole'));
const LowBalanceOfferModal = lazyWithRetry(() => import('./components/LowBalanceOfferModal'));
const VipPromoAdModal = lazyWithRetry(() => import('./components/VipPromoAdModal'));
const ResponsibleGamingModal = lazyWithRetry(() => import('./components/ResponsibleGamingModal'));
const ExperienceSettingsModal = lazyWithRetry(() => import('./components/ExperienceSettingsModal'));
const PrivacyTermsModal = lazyWithRetry(() => import('./components/PrivacyTermsModal'));
const BigWinPopup = lazyWithRetry(() => import('./components/BigWinPopup'));
const RelicAlbumModal = lazyWithRetry(() => import('./components/RelicAlbumModal'));
const SolarCupModal = lazyWithRetry(() => import('./components/SolarCupModal'));
const StreakCalendarModal = lazyWithRetry(() => import('./components/StreakCalendarModal'));
const DestinationHubModal = lazyWithRetry(() => import('./components/DestinationHubModal'));
const OnboardingHubModal = lazyWithRetry(() => import('./components/OnboardingHubModal'));
const PaytableModal = lazyWithRetry(loadPaytableModal);
const BonusGameModal = lazyWithRetry(() => import('./components/BonusGameModal'));
const FreeSpinsScreen = lazyWithRetry(() => import('./components/FreeSpinsScreen'));
const CollectorCelebrationModal = lazyWithRetry(() => import('./components/CollectorCelebrationModal'));
const GuardianBonusCelebrationModal = lazyWithRetry(() => import('./components/GuardianBonusCelebrationModal'));
const CelestialOverloadBonusModal = lazyWithRetry(() => import('./components/CelestialOverloadBonusModal'));
const AuthModal = lazyWithRetry(loadAuthModal);

const COLS = 5;
const ROWS = 3;
const BONUS_METER_GOAL = 36;
const EMPTY_WIN_LINES = Object.freeze([]);
const EMPTY_WIN_CELLS = new Set();

function setLowFetchPriorityRef(el) {
  if (el && el.getAttribute('fetchpriority') !== 'low') {
    el.setAttribute('fetchpriority', 'low');
  }
}

function buildSymbolLookup(currencyMode) {
  const activeSymbols = getSymbols(currencyMode);
  const symbolMap = new Map();
  activeSymbols.forEach((s) => {
    symbolMap.set(s.id, s);
    if (s.isBonus) {
      symbolMap.set('bonus_chest', s);
      symbolMap.set('bonus_crest', s);
    }
    if (s.isExpanding) {
      symbolMap.set('anubis', s);
      symbolMap.set('wild_expand', s);
    }
  });
  return { symbolMap, fallback: symbolMap.get('neon_10') || activeSymbols[0] };
}

function mapServerGridToSymbols(gridIds, currencyMode) {
  const { symbolMap, fallback } = buildSymbolLookup(currencyMode);
  return (gridIds || []).map((col) => col.map((id) => symbolMap.get(id) || fallback));
}

function mapServerWinsToUi(serverWins, currencyMode, scatterCount = 0, scatterWin = 0, scatterCells = []) {
  const { symbolMap } = buildSymbolLookup(currencyMode);
  const isSC = currencyMode === 'SC';
  const wins = (serverWins || []).map((w) => {
    const lineObj = PAYLINES.find((p) => p.id === w.lineId) || {
      id: w.lineId || 1,
      name: w.lineName || `Line ${w.lineId || 1}`,
      rows: w.rows || [1, 1, 1, 1, 1],
      color: '#ffd700',
    };
    const symObj = symbolMap.get(w.symbolId) || { id: w.symbolId, name: w.symbolName || w.symbolId };
    const winAmt = w.win ?? 0;
    return {
      line: lineObj,
      symbol: symObj,
      matchCount: w.matchCount,
      lineWin: winAmt,
      lineWinSC: isSC ? winAmt : 0,
      lineWinGC: isSC ? 0 : winAmt,
      wildMultiplier: w.multiplier || 1,
      isScatter: Boolean(w.isScatter),
      cells: w.cells || [],
    };
  });
  if (scatterCount >= 3 && scatterWin > 0) {
    const bonusSym = getBonusSymbol(currencyMode);
    wins.unshift({
      line: {
        id: 'BONUS',
        name: `${scatterCount}× ${bonusSym?.name || 'Solar Scarab Scatters'}`,
        rows: [1, 1, 1, 1, 1],
        color: '#fbbf24',
      },
      symbol: bonusSym || { id: 'bonus_crest', name: '3D Solar Scarab Relic' },
      matchCount: scatterCount,
      lineWin: scatterWin,
      lineWinSC: isSC ? scatterWin : 0,
      lineWinGC: isSC ? 0 : scatterWin,
      wildMultiplier: 1,
      isScatter: true,
      cells: scatterCells || [],
    });
  }
  const winCoordSet = new Set();
  wins.forEach((w) => (w.cells || []).forEach(([c, r]) => winCoordSet.add(`${c},${r}`)));
  return { wins, winCoordSet };
}

function getActiveClientSeed() {
  try {
    const v = sessionStorage.getItem('dc_client_seed_v1');
    if (v && /^[A-Za-z0-9_-]{1,64}$/.test(v)) return v;
    const fresh = 'pharaoh_' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('dc_client_seed_v1', fresh);
    return fresh;
  } catch {
    return 'pharaoh_seed';
  }
}

function generateInitialGrid() {
  const wildSym = getWildSymbol();
  const expSym = getExpandingSymbol();
  const topHigh = getTopHighSymbol();
  const regs = getRegularSymbols();
  const r = (idx) => regs[idx % regs.length] || topHigh;

  return [
    [r(4), topHigh, r(6)],
    [expSym, expSym, expSym],
    [r(2), wildSym, r(5)],
    [topHigh, r(1), r(7)],
    [r(4), r(3), topHigh],
  ];
}

function formatCoinValue(val) {
  if (val === undefined || val === null || isNaN(val)) return '1.00';
  if (val >= 1000) {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return Number(val).toFixed(2);
}

export default function App() {
  const [showSplash, setShowSplash] = useState(() => {
    try {
      if (typeof window !== 'undefined' && window.__dcSplashDismissed === true) return false;
      return sessionStorage.getItem('dc_session_splash_dismissed') !== 'true';
    } catch {
      return !(typeof window !== 'undefined' && window.__dcSplashDismissed === true);
    }
  });
  const [muted, setMuted] = useState(() => {
    try {
      return Boolean(audioManager.volume.getState().masterMuted);
    } catch {
      return false;
    }
  });
  const [audioSettingsOpen, setAudioSettingsOpen] = useState(false);
  const [neonThemeIdx, setNeonThemeIdx] = useState(() => {
    try {
      const saved = parseInt(sessionStorage.getItem('dc_session_theme_idx') || '0', 10);
      return Number.isNaN(saved) ? 0 : saved;
    } catch {
      return 0;
    }
  });
  const [keyboardShortcutsOpen, setKeyboardShortcutsOpen] = useState(false);
  const [isTabletopPosture, setIsTabletopPosture] = useState(false);

  // Detect foldable tabletop posture (Viewport Segments / Device Posture API)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const checkPosture = () => {
      try {
        const postureType = window.navigator?.devicePosture?.type;
        const hasHorizSegments =
          window.matchMedia &&
          window.matchMedia('(horizontal-viewport-segments: 2)').matches;
        if (postureType === 'folded' || hasHorizSegments) {
          setIsTabletopPosture(true);
        }
      } catch {}
    };
    checkPosture();
    window.addEventListener('resize', checkPosture);
    try {
      window.navigator?.devicePosture?.addEventListener?.('change', checkPosture);
    } catch {}
    return () => {
      window.removeEventListener('resize', checkPosture);
      try {
        window.navigator?.devicePosture?.removeEventListener?.('change', checkPosture);
      } catch {}
    };
  }, []);

  // Asset Preloading & Instant Spin Lock Telemetry
  const [isAssetsLoaded, setIsAssetsLoaded] = useState(() => assetPreloader.isComplete || !showSplash);
  const [isHighResBgLoaded, setIsHighResBgLoaded] = useState(() => assetPreloader.highResLoaded);

  useEffect(() => {
    const unsubscribe = assetPreloader.subscribe((state) => {
      if (state.isComplete) setIsAssetsLoaded(true);
      if (state.highResLoaded) setIsHighResBgLoaded(true);
    });
    return unsubscribe;
  }, []);

  const handleEnterCasino = useCallback(() => {
    try {
      if (typeof window !== 'undefined') window.__dcSplashDismissed = true;
      sessionStorage.setItem('dc_session_splash_dismissed', 'true');
    } catch {}
    setShowSplash(false);
    setIsAssetsLoaded(true);
  }, []);

  // Synchronize Frame-0 #preboot-splash DOM shell with showSplash state so it never stays stuck on reload
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const prebootSplash = document.getElementById('preboot-splash');
    const alreadyDismissed =
      !showSplash || (typeof window !== 'undefined' && window.__dcSplashDismissed === true);
    if (alreadyDismissed && showSplash) {
      setShowSplash(false);
      setIsAssetsLoaded(true);
    }
    if (prebootSplash) {
      if (alreadyDismissed) {
        prebootSplash.classList.remove('splash-exit');
        prebootSplash.style.display = 'none';
        prebootSplash.style.pointerEvents = 'none';
      } else {
        prebootSplash.style.display = '';
        prebootSplash.style.pointerEvents = 'auto';
      }
    }
    const onPrebootEnter = () => {
      handleEnterCasino();
    };
    window.addEventListener('dc-enter-casino', onPrebootEnter);
    return () => {
      window.removeEventListener('dc-enter-casino', onPrebootEnter);
    };
  }, [showSplash, handleEnterCasino]);

  // Server-Authoritative Player Session, Wallet Balances & Store Mode
  // Balances are NEVER read from or written to localStorage; the backend SQLite ledger is the sole authority.
  const [currentUser, setCurrentUser] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState('spin_required');
  const [googleAuthAvailable, setGoogleAuthAvailable] = useState(false);
  const [pendingGoogleAuth, setPendingGoogleAuth] = useState(null);
  const [quickAuthBusy, setQuickAuthBusy] = useState(false);
  const lobbyOneTapTriedRef = useRef(false);
  const [entertainmentOnly, setEntertainmentOnly] = useState(true);
  const [storeModeResolved, setStoreModeResolved] = useState(false);
  const [scPlayEnabled, setScPlayEnabled] = useState(false);
  const [geoStatus, setGeoStatus] = useState({
    scAllowed: true,
    blocked: false,
    state: null,
    country: null,
    reason: null,
    source: null,
    message: null,
  });
  const [currencyMode, setCurrencyMode] = useState('GC');
  const [goldCoins, setGoldCoins] = useState(0);
  const [sweepsCoins, setSweepsCoins] = useState(0);
  const [redeemableSweepsCoins, setRedeemableSweepsCoins] = useState(0);
  const [cashoutEligibilityOpen, setCashoutEligibilityOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [pendingBonusTrigger, setPendingBonusTrigger] = useState(null);
  const [freeSpinsSessionId, setFreeSpinsSessionId] = useState(null);
  const [celestialSessionId, setCelestialSessionId] = useState(null);
  const isSpinRequestInFlightRef = useRef(false);
  const spinRequestStartedAtRef = useRef(0);
  const [spinAlertToast, setSpinAlertToast] = useState(null);
  const spinAlertTimerRef = useRef(null);
  const showSpinAlert = useCallback((msg) => {
    const text = String(msg || '').trim();
    if (!text) return;
    setSpinAlertToast(text);
    if (spinAlertTimerRef.current) clearTimeout(spinAlertTimerRef.current);
    spinAlertTimerRef.current = setTimeout(() => {
      setSpinAlertToast(null);
      spinAlertTimerRef.current = null;
    }, 4200);
  }, []);

  const goldCoinsRef = useRef(goldCoins);
  const sweepsCoinsRef = useRef(sweepsCoins);
  useEffect(() => {
    goldCoinsRef.current = goldCoins;
  }, [goldCoins]);
  useEffect(() => {
    sweepsCoinsRef.current = sweepsCoins;
  }, [sweepsCoins]);

  const applyServerBalance = useCallback((bal) => {
    if (!bal) return;
    if (typeof bal.gc === 'number') {
      setGoldCoins(bal.gc);
      goldCoinsRef.current = bal.gc;
    }
    if (typeof bal.sc === 'number') {
      const cleanSc = Number(bal.sc.toFixed(2));
      setSweepsCoins(cleanSc);
      sweepsCoinsRef.current = cleanSc;
    }
    if (typeof bal.scRedeemable === 'number') {
      setRedeemableSweepsCoins(Number(Math.max(0, bal.scRedeemable).toFixed(2)));
    }
  }, []);

  // Payment Modal State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentModalTab, setPaymentModalTab] = useState('store');
  const [selectedStorePackage, setSelectedStorePackage] = useState(null);
  const [paymentReturnIntentId, setPaymentReturnIntentId] = useState(null);

  // Operator-Only Admin Payout Center State (Ctrl+Shift+A or #admin hash)
  const [adminCenterOpen, setAdminCenterOpen] = useState(false);

  // Proactive & Insufficient Balance Smart Offer Modal State
  const [lowBalanceOfferOpen, setLowBalanceOfferOpen] = useState(false);
  const lastLowBalanceOfferTimeRef = useRef(0);

  // /casino-ad-architect High-Converting VIP Promo Ad Modal State
  const [vipPromoAdOpen, setVipPromoAdOpen] = useState(false);
  const [vipPromoAdReason, setVipPromoAdReason] = useState('vip_flash');
  const [vipPromoLastWin, setVipPromoLastWin] = useState(0);
  const sessionSpinCountRef = useRef(0);
  const hasShownHotStreakPromoRef = useRef(false);

  // Server-authoritative Daily Reward, Streak & VIP Loyalty Progression
  const [canClaimDaily, setCanClaimDaily] = useState(false);
  const [dailyReward, setDailyReward] = useState({ gc: 2000, sc: 1 });
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [dailyCoinDismissed, setDailyCoinDismissed] = useState(false);
  const claimingDailyRef = useRef(false);
  const [vipProg, setVipProg] = useState({
    level: 1,
    tierName: 'BRONZE INITIATE',
    xp: 0,
    progressPct: 0,
    dailyStreak: 0,
  });

  const handleClaimDailyBonus = async () => {
    if (!api.hasSession()) {
      setAuthModalReason('header_click');
      setAuthModalOpen(true);
      return;
    }
    if (claimingDailyRef.current) return;
    claimingDailyRef.current = true;
    setClaimingDaily(true);
    try {
      const res = await api.dailyFree();
      applyServerBalance(res.balance);
      setCanClaimDaily(false);
      setDailyCoinDismissed(true);
      const addedGC = res.granted?.gc || 0;
      const addedSC = res.granted?.sc || 0;
      const streakDays = res.granted?.streakDays || 1;
      const graceNote = res.granted?.graceApplied
        ? ' • 🛡️ SOLAR GRACE PROTECTED YOUR STREAK!'
        : res.granted?.welcomeBackGc > 0
        ? ` • 🌅 WELCOME BACK (+${Number(res.granted.welcomeBackGc).toLocaleString()} GC INCLUDED)!`
        : '';
      setVipProg((prev) => ({ ...prev, dailyStreak: streakDays }));
      const streakLabel = streakDays > 1 ? ` (🔥 DAY ${streakDays} STREAK!)` : '';
      const parts = [];
      if (addedSC > 0) parts.push(`+${addedSC.toFixed(2)} SC`);
      if (addedGC > 0) parts.push(`+${addedGC.toLocaleString()} GC`);
      setFloatingWinText(`🪙 ${parts.join(' & ')}!`);
      setFloatingWinKey((k) => k + 1);
      setStatusMessage(`FREE DAILY BONUS COIN CLAIMED${streakLabel}! ${parts.join(' & ')} CREDITED TO YOUR BALANCE!${graceNote}`);
      audioManager.rewards.playAchievementUnlocked();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_CLAIMED') {
        setCanClaimDaily(false);
        setDailyCoinDismissed(true);
        setStatusMessage('FREE DAILY BONUS COIN ALREADY CLAIMED TODAY. PLEASE CHECK BACK TOMORROW!');
      } else if (err instanceof ApiError && err.status === 401) {
        setAuthModalReason('header_click');
        setAuthModalOpen(true);
      } else {
        setStatusMessage(err?.message || 'Unable to claim daily bonus right now.');
      }
    } finally {
      claimingDailyRef.current = false;
      setClaimingDaily(false);
    }
  };

  // Server-authoritative Last-50 Bonus Boost (+500 GC when balance <= 50 GC)
  const [claimingLast50Boost, setClaimingLast50Boost] = useState(false);
  const claimingLast50Ref = useRef(false);
  const handleClaimLast50Boost = useCallback(async () => {
    if (claimingLast50Ref.current || !api.hasSession()) return false;
    claimingLast50Ref.current = true;
    setClaimingLast50Boost(true);
    try {
      const res = await api.claimLast50Boost();
      if (res?.balance) applyServerBalance(res.balance);
      const added = Number(res?.boost?.amountGc || 500);
      soundEngine.playWinCelebration?.('super');
      setFloatingWinText(`⚡ LAST-50 BONUS BOOST! +${added.toLocaleString()} GC!`);
      setFloatingWinKey((k) => k + 1);
      setStatusMessage(
        `⚡ DOWN TO YOUR LAST 50! PHARAOH'S BONUS BOOST ADDED +${added.toLocaleString()} FREE GC TO YOUR WALLET!`
      );
      return true;
    } catch (e) {
      if (e?.message) setStatusMessage(e.message);
      return false;
    } finally {
      claimingLast50Ref.current = false;
      setClaimingLast50Boost(false);
    }
  }, [applyServerBalance]);

  // Server-authoritative Daily Missions & Retention Engine
  const [missionsModalOpen, setMissionsModalOpen] = useState(false);
  const [missionsInitialTab, setMissionsInitialTab] = useState('daily');
  const handleMissionAward = useCallback(
    ({ gc = 0, sc = 0, shards = 0, passXp = 0, shields = 0, aura = null, label = null, balance = null } = {}) => {
      if (balance) applyServerBalance(balance);
      const addedGC = Math.max(0, Math.round(Number(gc) || 0));
      const addedSC = Number(Math.max(0, Number(sc) || 0).toFixed(2));
      const addedShards = Math.max(0, Math.round(Number(shards) || 0));
      const addedXp = Math.max(0, Math.round(Number(passXp) || 0));
      const addedShields = Math.max(0, Math.round(Number(shields) || 0));
      if (addedShards > 0) {
        relicAlbumRef.current?.grantBonusShards?.(addedShards);
      }
      const parts = [];
      if (addedGC > 0) parts.push(`+${addedGC.toLocaleString()} GC`);
      if (addedSC > 0) parts.push(`+$${addedSC.toFixed(2)} SC`);
      if (addedShards > 0) parts.push(`+${addedShards} Shards`);
      if (addedXp > 0) parts.push(`+${addedXp} Pass XP`);
      if (addedShields > 0) parts.push(`+${addedShields} 🛡️`);
      if (aura) parts.push(`✨ New Aura`);
      if (parts.length > 0 || label) {
        const headline = label || 'DECREE CLAIMED';
        setFloatingWinText(`📜 ${headline} ${parts.join(' • ')}!`);
        setFloatingWinKey((k) => k + 1);
        setStatusMessage(`📜 ${headline}! ${parts.join(' • ')} CREDITED TO YOUR SERVER LEDGER!`);
        audioManager.rewards.playAchievementUnlocked();
      }
    },
    [applyServerBalance]
  );
  const missions = useMissions({
    userId: currentUser?.id,
    entertainmentOnly,
    onAward: handleMissionAward,
    onAuthRequired: () => {
      setMissionsModalOpen(false);
      setAuthModalReason('header_click');
      setAuthModalOpen(true);
    },
  });
  const missionsRecordSpinRef = useRef(missions.applyServerView);
  missionsRecordSpinRef.current = missions.applyServerView;
  const claimableMissionsCount =
    typeof missions.view.claimableCount === 'number'
      ? missions.view.claimableCount
      : missions.view.list.filter((m) => m.complete && !m.claimed).length +
        (missions.view.trioReady ? 1 : 0);
  const completedMissionsCount = missions.view.list.filter((m) => m.tier1Complete || m.complete).length;

  // Persistent Multi-Day Sacred Relic Album & Guardian Mastery Meta-Loop
  const [relicAlbumOpen, setRelicAlbumOpen] = useState(false);
  const relicAlbum = useRelicAlbum({ userId: currentUser?.id });
  const relicAlbumRef = useRef(relicAlbum);
  relicAlbumRef.current = relicAlbum;

  // Sync unlocked Relic Set Mastery martial moves into the live GSAP Acrobatics Plugin pool
  useEffect(() => {
    guardianAcrobatics.setUnlockedMasteryMoves(relicAlbum.view.unlockedMoves);
  }, [relicAlbum.view.unlockedMoves]);

  // Weekly Pharaoh's Solar Cup Tournament + 7-Day Escalating Streak Calendar + 60s FTUE Coach
  const [solarCupOpen, setSolarCupOpen] = useState(false);
  const [streakCalendarOpen, setStreakCalendarOpen] = useState(false);
  const [destinationHubOpen, setDestinationHubOpen] = useState(false);
  const [destinationHubTab, setDestinationHubTab] = useState('rewards');
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);

  const openDestinationHub = useCallback((initialTab = 'rewards') => {
    setDestinationHubTab(initialTab);
    setDestinationHubOpen(true);
  }, []);

  const applyCabinetThemePalette = useCallback((themeId, palette) => {
    if (typeof document === 'undefined' || !palette) return;
    const root = document.documentElement;
    if (palette.accent) root.style.setProperty('--cabinet-theme-accent', palette.accent);
    if (palette.secondary) root.style.setProperty('--cabinet-theme-secondary', palette.secondary);
    if (palette.surface) root.style.setProperty('--cabinet-theme-surface', palette.surface);
    if (palette.border) root.style.setProperty('--cabinet-theme-border', palette.border);
    if (themeId) root.dataset.cabinetTheme = themeId;
  }, []);

  // Deduplicated privacy-conscious game_launch analytics & equipped cabinet theme sync
  useEffect(() => {
    const launchId = `launch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const platform = isNativeCapacitor()
      ? (/iPad|iPhone|iPod/i.test(navigator.userAgent || '') ? 'ios' : 'android')
      : (typeof window !== 'undefined' && window.electronAPI ? 'desktop' : 'web');
    api.trackAnalyticsEvent({
      eventId: launchId,
      eventName: 'game_launch',
      category: 'lifecycle',
      platform,
      props: { viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 0 },
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser?.id || !api.hasSession()) return;
    api.getProfile().then((res) => {
      if (res?.profile?.equippedThemePalette) {
        applyCabinetThemePalette(res.profile.equippedTheme, res.profile.equippedThemePalette);
      }
    }).catch(() => {});
  }, [currentUser?.id, applyCabinetThemePalette]);
  const handleMetaShardsAwarded = useCallback((shards, sourceLabel) => {
    if (!shards || shards <= 0) return;
    relicAlbumRef.current?.addBonusShards(shards);
    setStatusMessage(`✨ +${shards} SACRED SHARDS EARNED FROM ${String(sourceLabel || 'TEMPLE').toUpperCase()}!`);
  }, []);

  const solarCup = useSolarCup({
    userId: currentUser?.id,
    playerName: currentUser?.displayName || currentUser?.name || 'You (Pharaoh)',
    onShardsAwarded: handleMetaShardsAwarded,
  });
  const solarCupRef = useRef(solarCup);
  solarCupRef.current = solarCup;

  const streakCalendar = useStreakCalendar({
    userId: currentUser?.id,
    onShardsAwarded: handleMetaShardsAwarded,
  });

  // Zero-Friction 60-Second Contextual FTUE Coach (shown once per user, never blocks spin #1)
  const ftueStorageKey = `egyptslots_ftue_v1:${currentUser?.id || 'guest'}`;
  const [ftueStep, setFtueStep] = useState(() => {
    try {
      const saved = localStorage.getItem(`egyptslots_ftue_v1:guest`);
      return saved === 'done' ? -1 : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      const saved = localStorage.getItem(ftueStorageKey);
      setFtueStep(saved === 'done' ? -1 : 0);
    } catch {
      setFtueStep(0);
    }
  }, [ftueStorageKey]);

  const dismissFtue = useCallback(() => {
    setFtueStep(-1);
    try {
      localStorage.setItem(ftueStorageKey, 'done');
    } catch {}
  }, [ftueStorageKey]);

  const advanceFtue = useCallback(
    (expectedId = null) => {
      setFtueStep((curr) => {
        if (curr < 0) return -1;
        if (expectedId && FTUE_STEPS[curr]?.id !== expectedId) return curr;
        const next = curr + 1;
        if (next >= FTUE_STEPS.length) {
          try {
            localStorage.setItem(ftueStorageKey, 'done');
          } catch {}
          return -1;
        }
        return next;
      });
    },
    [ftueStorageKey]
  );
  const advanceFtueRef = useRef(advanceFtue);
  advanceFtueRef.current = advanceFtue;

  // Bottom UI State (Multi-Line Wagering & Per-Line Bet Selector) — Saved across foldable/rotation configuration changes
  const [selectedLines, setSelectedLines] = useState(() => {
    try {
      const saved = parseInt(sessionStorage.getItem('dc_session_selected_lines') || '15', 10);
      return LINE_OPTIONS.includes(saved) ? saved : 15;
    } catch {
      return 15;
    }
  });
  const [linesPreviewTrigger, setLinesPreviewTrigger] = useState(0);
  const [lineBetIndexSC, setLineBetIndexSC] = useState(() => {
    try {
      const saved = parseInt(sessionStorage.getItem('dc_session_line_bet_sc') || '0', 10);
      return saved >= 0 && saved < LINE_BET_TIERS_SC.length ? saved : 0;
    } catch {
      return 0;
    }
  }); // Default 0.25 SC ($3.75 total bet at 15 lines)
  const [lineBetIndexGC, setLineBetIndexGC] = useState(() => {
    try {
      const saved = parseInt(sessionStorage.getItem('dc_session_line_bet_gc') || '0', 10);
      return saved >= 0 && saved < LINE_BET_TIERS_GC.length ? saved : 0;
    } catch {
      return 0;
    }
  }); // Default 25 GC (375 GC total bet at 15 lines)
  const [betIndexGC, setBetIndexGC] = useState(4); // Backward-compatibility
  const [betIndexSC, setBetIndexSC] = useState(4); // Backward-compatibility

  // Initial Reel Grid & Spin Trigger
  const [initialGrid] = useState(() => generateInitialGrid());
  const [initialExpandedCols] = useState([false, true, false, false, false]);
  const [isSpinning, setIsSpinning] = useState(false);
  const isSpinningRef = useRef(false);
  const [perfState, setPerfState] = useState(() => smoothPerformance.getState());

  // Sync Adaptive Frame-Pacing Plugin with active spin state & prefetch common modal chunks ONLY when genuinely idle
  useEffect(() => {
    const unsub = smoothPerformance.subscribe(setPerfState);
    let timer = null;
    const tryPrefetch = () => {
      if (isSpinningRef.current) {
        timer = setTimeout(tryPrefetch, 4000);
        return;
      }
      const idleFn = () => {
        if (isSpinningRef.current) return;
        loadPaymentModal().catch(() => {});
        loadPaytableModal().catch(() => {});
      };
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(idleFn, { timeout: 4000 });
      } else {
        idleFn();
      }
    };
    timer = setTimeout(tryPrefetch, 11000);
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    smoothPerformance.setSpinActive(isSpinning);
  }, [isSpinning]);
  const phaserEngineRef = useRef(null);
  const [spinTrigger, setSpinTrigger] = useState(null);
  const [spinId, setSpinId] = useState(0);
  const pendingSpinRef = useRef(null);
  const triggerSpinRef = useRef(null);

  // Win state
  const [lastWinCoins, setLastWinCoins] = useState(0);
  const [winSplashAmount, setWinSplashAmount] = useState(0);
  const handleCloseWinSplash = useCallback(() => {
    setWinSplashAmount(0);
    experienceEventManager.emit('exp:celebration_end');
  }, []);
  const [winningLines, setWinningLines] = useState(EMPTY_WIN_LINES);
  const [winningCells, setWinningCells] = useState(EMPTY_WIN_CELLS);
  const [activeWinLineIdx, setActiveWinLineIdx] = useState(0);
  const [bigWinAmount, setBigWinAmount] = useState(0);
  const [activeJackpotWin, setActiveJackpotWin] = useState(null);
  const [liveJackpotPools, setLiveJackpotPools] = useState({ GC: null, SC: null });
  const [statusMessage, setStatusMessage] = useState(THEME_COPY.welcomeTicker);

  // Sync authoritative live jackpot pools from server (ZERO fabricated local ticks)
  useEffect(() => {
    let alive = true;
    const syncJackpots = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      api.jackpotState()
        .then((res) => {
          if (!alive || !res?.jackpots?.pools) return;
          setLiveJackpotPools((prev) => ({
            GC: res.jackpots.pools.GC || prev.GC,
            SC: res.jackpots.pools.SC || prev.SC,
          }));
        })
        .catch(() => {});
    };
    syncJackpots();
    const poll = setInterval(syncJackpots, 30_000);
    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, []);

  // Casino Game Juice & Physical Cabinet Feedback (direct DOM class toggle avoids 2x full-tree React re-renders per column slam)
  const cabinetBoxRef = useRef(null);
  const cabinetStageSlotRef = useRef(null);
  const reelViewportRef = useRef(null);
  const cabinetImpactTimerRef = useRef(null);
  const [floatingWinText, setFloatingWinText] = useState(null);
  const [floatingWinKey, setFloatingWinKey] = useState(0);

  // Register GPU-composited pseudo-haptic recoil targets for Desktop/Electron & mobile visual weight
  useEffect(() => {
    const unregViewport = tactileImpact.registerPseudoHapticTarget(reelViewportRef.current, 'viewport');
    const unregCabinet = tactileImpact.registerPseudoHapticTarget(cabinetStageSlotRef.current, 'cabinet');
    return () => {
      unregViewport();
      unregCabinet();
    };
  }, []);

  // Exact Aspect-Ratio Cabinet Fitter: measures the true live dimensions of `.reel-cabinet-stage-slot`
  // so `.reel-cabinet-box` NEVER gets squished when `max-height: 100%` clamps an overestimated CSS width,
  // and always preserves exact 5:3 square reel geometry across Desktop, Tablet, Foldable, and Mobile.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const slotEl = cabinetStageSlotRef.current;
    const boxEl = cabinetBoxRef.current;
    if (!slotEl || !boxEl) return undefined;

    const parseAspectRatio = (raw) => {
      if (!raw || raw === 'auto') return 2000 / 1350;
      const parts = String(raw).split('/').map((s) => parseFloat(s.trim()));
      if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1];
      const single = parseFloat(raw);
      return Number.isFinite(single) && single > 0.4 ? single : 2000 / 1350;
    };

    const syncCabinetDimensions = () => {
      const slotW = slotEl.clientWidth;
      const slotH = slotEl.clientHeight;
      // Guard against transient collapsed measurements during splash exit, keyboard focus,
      // or mid-rotation animation on iOS/Android so the cabinet NEVER locks to a tiny size.
      if (!slotW || !slotH || slotW < 180 || slotH < 120) {
        slotEl.style.removeProperty('--cabinet-fit-w');
        slotEl.style.removeProperty('--cabinet-fit-h');
        return;
      }
      const cs = window.getComputedStyle(boxEl);
      const ratio = parseAspectRatio(cs.aspectRatio);
      let fitW = Math.min(slotW, slotH * ratio);
      let fitH = fitW / ratio;
      if (fitH > slotH) {
        fitH = slotH;
        fitW = fitH * ratio;
      }
      const roundedW = Math.floor(fitW);
      const roundedH = Math.floor(fitH);
      slotEl.style.setProperty('--cabinet-fit-w', `${roundedW}px`);
      slotEl.style.setProperty('--cabinet-fit-h', `${roundedH}px`);
    };

    syncCabinetDimensions();
    let rafId = requestAnimationFrame(syncCabinetDimensions);
    let orientTimerA = null;
    let orientTimerB = null;
    const onOrientationOrViewport = () => {
      syncCabinetDimensions();
      if (orientTimerA) clearTimeout(orientTimerA);
      if (orientTimerB) clearTimeout(orientTimerB);
      orientTimerA = setTimeout(syncCabinetDimensions, 140);
      orientTimerB = setTimeout(syncCabinetDimensions, 380);
    };

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(syncCabinetDimensions);
      });
      ro.observe(slotEl);
    }
    window.addEventListener('resize', onOrientationOrViewport, { passive: true });
    window.addEventListener('orientationchange', onOrientationOrViewport, { passive: true });
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', onOrientationOrViewport, { passive: true });
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (orientTimerA) clearTimeout(orientTimerA);
      if (orientTimerB) clearTimeout(orientTimerB);
      ro?.disconnect();
      window.removeEventListener('resize', onOrientationOrViewport);
      window.removeEventListener('orientationchange', onOrientationOrViewport);
      if (vv) {
        vv.removeEventListener('resize', onOrientationOrViewport);
      }
    };
  }, [showSplash, isTabletopPosture]);

  const triggerCabinetImpact = useCallback((type) => {
    const el = cabinetBoxRef.current;
    if (!el) return;
    el.classList.remove('cabinet-impact-win', 'cabinet-impact-slam', 'cabinet-impact-mega');
    if (type) {
      el.classList.add(`cabinet-impact-${type}`);
    }
    if (cabinetImpactTimerRef.current) clearTimeout(cabinetImpactTimerRef.current);
    cabinetImpactTimerRef.current = setTimeout(() => {
      const box = cabinetBoxRef.current;
      if (box) {
        box.classList.remove('cabinet-impact-win', 'cabinet-impact-slam', 'cabinet-impact-mega');
      }
    }, type === 'mega' ? 700 : 380);
  }, []);

  const handleSlamStop = useCallback(() => {
    triggerCabinetImpact('slam');
  }, [triggerCabinetImpact]);

  const handleClearGuardianStrike = useCallback(() => {
    setGuardianStrikeEvent(null);
  }, []);

  // Autoplay, Bonus Mechanisms & Modals
  const [autoPlayCount, setAutoPlayCount] = useState(0);
  const [paytableOpen, setPaytableOpen] = useState(false);
  const [bonusMeter, setBonusMeter] = useState(() => {
    try {
      const saved = parseInt(sessionStorage.getItem('dc_session_bonus_meter') || '0', 10);
      return Number.isNaN(saved) ? 0 : saved;
    } catch {
      return 0;
    }
  });
  const [collectorCelebrationOpen, setCollectorCelebrationOpen] = useState(false);
  const [bonusSession, setBonusSession] = useState(null);
  const [celestialBonusOpen, setCelestialBonusOpen] = useState(false);
  const [celestialBonusBet, setCelestialBonusBet] = useState(15);
  const [freeSpinsOpen, setFreeSpinsOpen] = useState(false);
  const [freeSpinsMode, setFreeSpinsMode] = useState('free_spins');
  const [freeSpinsCount, setFreeSpinsCount] = useState(10);
  const [blacklightModeActive, setBlacklightModeActive] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('uv-blacklight-body', blacklightModeActive);
    return () => {
      document.body.classList.remove('uv-blacklight-body');
    };
  }, [blacklightModeActive]);
  const [guardianAction, setGuardianAction] = useState(false);
  // Guardian eye blink runs on a pure CSS animation cycle (no React state / re-renders).
  // Dynamic 5-Tier Guardian Progressive Escalation System:
  // 0 = Dormant Stone Statue (Still, Cold Granite, No Movement, No Glow)
  // 1 = Alive Living Entity (Color Restored, Living Breathing Starts, but NO Eyes Lit, NO Orbs)
  // 2 = Eyes of the Gods & Divine Corona Glow
  // 3 = Celestial Energy Orbs & Flames Manifest (Plasma & Solar Sunfire)
  // 4 = Incandescent Apex Overcharge (Maximum Scale, Blinding Glow, Crackling Lightning)
  // 5 = Grand Celestial Strike Laser
  // Always begin sealed in Stage 0 (Dormant Ancient Stone Statue) until a win awakens
  // a guardian or the authoritative server ledger hydrates an active signed-in session.
  const [anubisCharge, setAnubisCharge] = useState(0);
  const [bastetCharge, setBastetCharge] = useState(0);
  const anubisChargeRef = useRef(anubisCharge);
  const bastetChargeRef = useRef(bastetCharge);

  // Preserve interactive UI state across configuration changes (folding/unfolding, orientation rotation, window resize)
  useEffect(() => {
    try {
      sessionStorage.setItem('dc_session_splash_dismissed', showSplash ? 'false' : 'true');
      sessionStorage.setItem('dc_session_muted', muted ? 'true' : 'false');
      sessionStorage.setItem('dc_session_theme_idx', String(neonThemeIdx));
      sessionStorage.setItem('dc_session_selected_lines', String(selectedLines));
      sessionStorage.setItem('dc_session_line_bet_sc', String(lineBetIndexSC));
      sessionStorage.setItem('dc_session_line_bet_gc', String(lineBetIndexGC));
      sessionStorage.setItem('dc_session_bonus_meter', String(bonusMeter));
      sessionStorage.removeItem('dc_session_anubis_charge');
      sessionStorage.removeItem('dc_session_bastet_charge');
    } catch {}
  }, [
    showSplash,
    muted,
    neonThemeIdx,
    selectedLines,
    lineBetIndexSC,
    lineBetIndexGC,
    bonusMeter,
  ]);
  const [anubisPowerUp, setAnubisPowerUp] = useState(null);
  const [bastetPowerUp, setBastetPowerUp] = useState(null);
  const [anubisMartialMove, setAnubisMartialMove] = useState(null);
  const [bastetMartialMove, setBastetMartialMove] = useState(null);
  const [anubisAcroFx, setAnubisAcroFx] = useState(null);
  const [bastetAcroFx, setBastetAcroFx] = useState(null);
  const [guardianUnisonDance, setGuardianUnisonDance] = useState(null); // null | 'badtimes' | 'street' | 'taichi'
  const [guardianUnisonSyncEpoch, setGuardianUnisonSyncEpoch] = useState(0);
  const [anubisSeqTick, setAnubisSeqTick] = useState(0);
  const [bastetSeqTick, setBastetSeqTick] = useState(0);
  const [anubisActiveSeqLabel, setAnubisActiveSeqLabel] = useState('');
  const [bastetActiveSeqLabel, setBastetActiveSeqLabel] = useState('');
  const [guardianShowcase, setGuardianShowcase] = useState(null);
  const [anubisBreakout, setAnubisBreakout] = useState(null);
  const [bastetBreakout, setBastetBreakout] = useState(null);
  const [stoneBreakoutEvents, setStoneBreakoutEvents] = useState([]);
  const [stoneBreakoutTheater, setStoneBreakoutTheater] = useState(null);
  const [stageStoneQuake, setStageStoneQuake] = useState(false);
  const guardianShowcaseTimerRef = useRef(null);
  const anubisBreakoutTimersRef = useRef([]);
  const bastetBreakoutTimersRef = useRef([]);
  const stageQuakeTimerRef = useRef(null);
  const sessionGuardiansResetRef = useRef(false);
  const unisonTimerRef = useRef(null);
  const unisonWinCounterRef = useRef(0);
  const anubisTimerRef = useRef(null);
  const bastetTimerRef = useRef(null);
  const anubisMartialTimerRef = useRef(null);
  const bastetMartialTimerRef = useRef(null);
  const anubisAcrobaticsRef = useRef(null);
  const bastetAcrobaticsRef = useRef(null);
  const anubisCompactAcroRef = useRef(null);
  const bastetCompactAcroRef = useRef(null);
  const acroFxSeqRef = useRef(1);
  const spinAcroTurnRef = useRef('left');

  const triggerGuardianUnisonDance = useCallback((mode = 'badtimes', durationMs = 15000) => {
    setGuardianUnisonDance(mode);
    setGuardianUnisonSyncEpoch((ep) => ep + 1);
    if (unisonTimerRef.current) clearTimeout(unisonTimerRef.current);
    unisonTimerRef.current = setTimeout(() => {
      unisonTimerRef.current = null;
      setGuardianUnisonDance(null);
    }, durationMs);
  }, []);

  const closeGuardianShowcase = useCallback(() => {
    if (guardianShowcaseTimerRef.current) {
      clearTimeout(guardianShowcaseTimerRef.current);
      guardianShowcaseTimerRef.current = null;
    }
    setGuardianShowcase(null);
  }, []);

  const openGuardianShowcase = useCallback(
    (side, moveLabel = '') => {
      const isAnubis = side === 'left';
      const stage = isAnubis ? anubisCharge : bastetCharge;
      const nextTick = (isAnubis ? anubisSeqTick : bastetSeqTick) + 1;
      if (stage >= 2) {
        if (isAnubis) setAnubisSeqTick(nextTick);
        else setBastetSeqTick(nextTick);
      }
      if (guardianShowcaseTimerRef.current) {
        clearTimeout(guardianShowcaseTimerRef.current);
      }
      setGuardianShowcase({
        guardian: isAnubis ? 'anubis' : 'bastet',
        side,
        stage,
        moveLabel:
          moveLabel ||
          (stage === 0
            ? 'SEALED IN STONE'
            : isAnubis
            ? anubisActiveSeqLabel || 'TAI CHI FLOW'
            : bastetActiveSeqLabel || 'SOLAR DANCE'),
        seqTick: nextTick,
        openedAt: Date.now(),
      });
      guardianShowcaseTimerRef.current = setTimeout(() => {
        guardianShowcaseTimerRef.current = null;
        setGuardianShowcase(null);
      }, 3200);
    },
    [
      anubisCharge,
      bastetCharge,
      anubisSeqTick,
      bastetSeqTick,
      anubisActiveSeqLabel,
      bastetActiveSeqLabel,
    ]
  );

  useEffect(() => {
    return () => {
      if (unisonTimerRef.current) clearTimeout(unisonTimerRef.current);
      if (guardianShowcaseTimerRef.current) clearTimeout(guardianShowcaseTimerRef.current);
      anubisBreakoutTimersRef.current.forEach((t) => clearTimeout(t));
      bastetBreakoutTimersRef.current.forEach((t) => clearTimeout(t));
      if (stageQuakeTimerRef.current) clearTimeout(stageQuakeTimerRef.current);
    };
  }, []);

  const triggerGuardianStoneBreakout = useCallback((guardian = 'anubis', targetStage = 1) => {
    const isAnubis = guardian !== 'bastet';
    const timersRef = isAnubis ? anubisBreakoutTimersRef : bastetBreakoutTimersRef;
    const setBreakout = isAnubis ? setAnubisBreakout : setBastetBreakout;
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];

    const id = `breakout_${guardian}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const isCompactViewport =
      typeof window !== 'undefined' &&
      !document
        .querySelector(
          isAnubis
            ? '.anubis-guardian-column.left-col .anubis-guardian-figure'
            : '.anubis-guardian-column.right-col .anubis-guardian-figure'
        )
        ?.getBoundingClientRect?.()?.width;
    const mode = isCompactViewport ? 'theater' : 'pedestal';

    try {
      sessionStorage.setItem('dc_session_guardians_live', 'true');
    } catch {}

    setBreakout({ id, guardian, phase: 'cracking', stage: targetStage });
    if (isCompactViewport) {
      setStoneBreakoutTheater({ id, guardian, phase: 'cracking', stage: targetStage });
    }
    setStoneBreakoutEvents((prev) => [
      ...prev.filter((ev) => Date.now() - ev.startedAt < 3200),
      { id, guardian, mode, startedAt: Date.now() },
    ]);
    soundEngine.playStoneBreakout?.(guardian);

    const tShatter = setTimeout(() => {
      setBreakout((prev) => (prev && prev.id === id ? { ...prev, phase: 'shattering' } : prev));
      if (isCompactViewport) {
        setStoneBreakoutTheater((prev) => (prev && prev.id === id ? { ...prev, phase: 'shattering' } : prev));
      }
      setStageStoneQuake(true);
      if (stageQuakeTimerRef.current) clearTimeout(stageQuakeTimerRef.current);
      stageQuakeTimerRef.current = setTimeout(() => {
        setStageStoneQuake(false);
        stageQuakeTimerRef.current = null;
      }, 280);
    }, 760);

    const tReveal = setTimeout(() => {
      setBreakout((prev) => (prev && prev.id === id ? { ...prev, phase: 'revealed' } : prev));
      if (isCompactViewport) {
        setStoneBreakoutTheater((prev) => (prev && prev.id === id ? { ...prev, phase: 'revealed' } : prev));
      }
    }, 1420);

    const tCleanup = setTimeout(() => {
      setBreakout((prev) => (prev && prev.id === id ? null : prev));
      setStoneBreakoutTheater((prev) => (prev && prev.id === id ? null : prev));
      setStoneBreakoutEvents((prev) => prev.filter((ev) => ev.id !== id));
    }, 2850);

    timersRef.current = [tShatter, tReveal, tCleanup];
  }, []);

  // Occasional rhythmic unison dance showcase when both guardians are awakened (Stage 2+)
  useEffect(() => {
    if (anubisCharge < 2 || bastetCharge < 2 || guardianUnisonDance) return undefined;
    const modes = ['taichi', 'street', 'badtimes'];
    const timer = setTimeout(() => {
      if (document.hidden) return;
      const pick = modes[Math.floor(Math.random() * modes.length)];
      triggerGuardianUnisonDance(pick, pick === 'badtimes' ? 14500 : 12000);
    }, 44000);
    return () => clearTimeout(timer);
  }, [anubisCharge, bastetCharge, guardianUnisonDance, triggerGuardianUnisonDance]);

  const playAcroAudio = useCallback((move, phase) => {
    if (!move) return;
    if (phase === 'impact') {
      if (move.sfx === 'stone') {
        soundEngine.playStoneTremor?.();
      } else if (move.sfx === 'tornado') {
        soundEngine.playStaffFlourish?.();
      } else {
        soundEngine.playMartialSwoosh?.(move.sfx === 'roundhouse' ? 1.18 : 1.0);
      }
    } else if (phase === 'land') {
      soundEngine.playMartialImpact?.();
    }
  }, []);

  const triggerGuardianAcrobatics = useCallback(
    (side = 'left', explicitMoveId = null, opts = {}) => {
      const isLeft = side === 'left';
      const primaryEl = isLeft ? anubisAcrobaticsRef.current : bastetAcrobaticsRef.current;
      const compactEl = isLeft ? anubisCompactAcroRef.current : bastetCompactAcroRef.current;
      const rawStage = isLeft ? anubisChargeRef.current : bastetChargeRef.current;

      // Dormant Stage 0 Stone Statues stay still unless tapped (stone tremor) or explicitly unlocked
      if (rawStage <= 0 && !opts.allowStone) {
        if (!opts.interactiveTap) return null;
        explicitMoveId = 'stoneTremor';
      }

      const stage = Math.max(0, rawStage);
      const moveId = explicitMoveId || guardianAcrobatics.pickNextMove(side, Math.max(1, stage));
      const showBadge = opts.showBadge !== false;
      const playAudio = Boolean(opts.playAudio);
      const intensity = opts.intensity ?? 1.0;

      const setFx = isLeft ? setAnubisAcroFx : setBastetAcroFx;
      const fxKey = acroFxSeqRef.current++;

      if (primaryEl) {
        guardianAcrobatics.playMove(primaryEl, moveId, {
          side,
          intensity,
          onStart: (move) => {
            setFx({
              id: move.id,
              label: move.label,
              arcType: move.arcType,
              showBadge,
              key: fxKey,
            });
          },
          onImpact: (move) => {
            if (playAudio) playAcroAudio(move, 'impact');
          },
          onLand: (move) => {
            if (playAudio) playAcroAudio(move, 'land');
          },
          onComplete: () => {
            setFx((curr) => (curr && curr.key === fxKey ? null : curr));
          },
        });
      }

      if (compactEl) {
        guardianAcrobatics.playMove(compactEl, moveId, {
          side,
          compact: true,
          intensity: intensity * 0.92,
          onImpact: !primaryEl && playAudio ? (move) => playAcroAudio(move, 'impact') : undefined,
          onLand: !primaryEl && playAudio ? (move) => playAcroAudio(move, 'land') : undefined,
        });
      }

      return moveId;
    },
    [playAcroAudio]
  );

  const triggerDualGuardianAcrobatics = useCallback(
    (preset = 'standardWin', opts = {}) => {
      const { showBadge = true, playAudio = false, intensity = 1.0, forceBoth = false } = opts;
      const leftAwake = forceBoth || anubisChargeRef.current >= 1;
      const rightAwake = forceBoth || bastetChargeRef.current >= 1;
      if (!leftAwake && !rightAwake) return null;

      const leftEl = leftAwake ? anubisAcrobaticsRef.current : null;
      const rightEl = rightAwake ? bastetAcrobaticsRef.current : null;
      const leftCompactEl = leftAwake ? anubisCompactAcroRef.current : null;
      const rightCompactEl = rightAwake ? bastetCompactAcroRef.current : null;
      const leftKey = acroFxSeqRef.current++;
      const rightKey = acroFxSeqRef.current++;

      const res = guardianAcrobatics.playDualCombo(leftEl, rightEl, preset, {
        intensity,
        staggerMs: 85,
        onLeftStart: (m) =>
          setAnubisAcroFx({ id: m.id, label: m.label, arcType: m.arcType, showBadge, key: leftKey }),
        onLeftImpact: (m) => {
          if (playAudio) playAcroAudio(m, 'impact');
        },
        onLeftLand: (m) => {
          if (playAudio) playAcroAudio(m, 'land');
        },
        onLeftComplete: () => setAnubisAcroFx((curr) => (curr && curr.key === leftKey ? null : curr)),
        onRightStart: (m) =>
          setBastetAcroFx({ id: m.id, label: m.label, arcType: m.arcType, showBadge, key: rightKey }),
        onRightImpact: (m) => {
          if (playAudio) playAcroAudio(m, 'impact');
        },
        onRightComplete: () =>
          setBastetAcroFx((curr) => (curr && curr.key === rightKey ? null : curr)),
      });

      if (leftCompactEl) {
        guardianAcrobatics.playMove(leftCompactEl, res.leftMove, {
          side: 'left',
          compact: true,
          intensity: intensity * 0.9,
        });
      }
      if (rightCompactEl) {
        setTimeout(() => {
          guardianAcrobatics.playMove(rightCompactEl, res.rightMove, {
            side: 'right',
            compact: true,
            intensity: intensity * 0.9,
          });
        }, 85);
      }

      return res;
    },
    [playAcroAudio]
  );

  // Spin Lock & Fast-Forward State for Guardian Power-Up / Zap / Cascade / Win Line Highlight Sequences
  const [isGuardianSequenceActive, setIsGuardianSequenceActive] = useState(false);
  const isGuardianSequenceActiveRef = useRef(false);
  const spinIlluminatedCellsRef = useRef([]);
  const fastForwardGuardianSequenceRef = useRef(null);
  const winRevealTimerRef = useRef(null);

  const guardianChargeLevel = Math.max(anubisCharge, bastetCharge);
  const guardianChargeLevelRef = useRef(0);
  guardianChargeLevelRef.current = guardianChargeLevel;

  // 2026 Alternating Guardian Power-Up Engine:
  // First power-up goes to one character, next goes to the other, etc.
  const [nextPowerUpGuardian, setNextPowerUpGuardian] = useState('anubis'); // 'anubis' | 'bastet'
  const nextPowerUpGuardianRef = useRef('anubis');

  // Major Illumination & Guardian Bonus Celebration State
  const [majorIlluminationActive, setMajorIlluminationActive] = useState(false);
  const [majorIlluminationCells, setMajorIlluminationCells] = useState([]);
  const [guardianBonusCelebrationOpen, setGuardianBonusCelebrationOpen] = useState(false);
  const [coinGuideOpen, setCoinGuideOpen] = useState(false);
  const [devBonusInspectorOpen, setDevBonusInspectorOpen] = useState(false);
  const [devBonusBusy, setDevBonusBusy] = useState(false);
  const bonusLaunchTimerRef = useRef(null);
  const bonusLaunchPendingRef = useRef(false);
  const bonusLaunchPendingAtRef = useRef(0);

  const triggerAnubisPowerUp = useCallback((targetLevel) => {
    const prev = anubisChargeRef.current;
    const next = Math.max(0, Math.min(4, targetLevel));
    const isBreakingOutOfStone = prev === 0 && next >= 1;
    setAnubisCharge(next);
    anubisChargeRef.current = next;

    const titles = [
      'STONE STATUE (DORMANT)',
      'LIVING ENTITY AWAKENED',
      'DIVINE EYES IGNITED',
      'PLASMA ORB MANIFESTED',
      'APEX OVERCHARGE REACHED',
    ];
    const badges = [
      '🗿 DORMANT STONE',
      '⚡ ANUBIS FREED FROM STONE • LIVE!',
      '⚡ ANUBIS STAGE 2/4 • DIVINE ARMOR & EYES',
      '🌀 ANUBIS STAGE 3/4 • PLASMA ORB',
      '🔥 ANUBIS STAGE 4/4 • APEX OVERCHARGE',
    ];
    const martialMoves = [
      null,
      'iron-awaken',
      'dragon-palm',
      'shaolin-flourish',
      'apex-kai',
    ];

    if (isBreakingOutOfStone) {
      triggerGuardianStoneBreakout('anubis', next);
    } else if (next === 1 || next === 2) {
      soundEngine.playQiGather?.();
    } else if (next === 3 || next >= 4) {
      soundEngine.playThunderStrike?.();
    }

    setAnubisPowerUp({ level: next, badge: badges[next], title: titles[next], id: Date.now() });
    if (anubisTimerRef.current) clearTimeout(anubisTimerRef.current);
    anubisTimerRef.current = setTimeout(() => {
      setAnubisPowerUp(null);
    }, isBreakingOutOfStone ? 2600 : 1500);

    if (martialMoves[next]) {
      setAnubisMartialMove(martialMoves[next]);
      if (anubisMartialTimerRef.current) clearTimeout(anubisMartialTimerRef.current);
      anubisMartialTimerRef.current = setTimeout(() => {
        setAnubisMartialMove(null);
      }, isBreakingOutOfStone ? 2200 : 1450);
      const sigMove = STAGE_SIGNATURE_MOVES[next];
      if (sigMove) {
        const runMove = () => {
          triggerGuardianAcrobatics('left', sigMove, {
            showBadge: !isBreakingOutOfStone,
            playAudio: !isBreakingOutOfStone,
            allowStone: true,
            intensity: next >= 4 ? 1.15 : 1.08,
          });
        };
        if (isBreakingOutOfStone) setTimeout(runMove, 820);
        else runMove();
      }
      relicAlbumRef.current?.onGuardianPowerUp('left', next);
    } else {
      setAnubisMartialMove(null);
    }

    return next;
  }, [triggerGuardianAcrobatics, triggerGuardianStoneBreakout]);

  const triggerBastetPowerUp = useCallback((targetLevel) => {
    const prev = bastetChargeRef.current;
    const next = Math.max(0, Math.min(4, targetLevel));
    const isBreakingOutOfStone = prev === 0 && next >= 1;
    setBastetCharge(next);
    bastetChargeRef.current = next;

    const titles = [
      'STONE STATUE (DORMANT)',
      'LIVING ENTITY AWAKENED',
      'SOLAR EYES IGNITED',
      'SUNFIRE ORB MANIFESTED',
      'APEX OVERCHARGE REACHED',
    ];
    const badges = [
      '🗿 DORMANT STONE',
      '🌸 BASTET FREED FROM STONE • LIVE!',
      '🌸 BASTET STAGE 2/4 • SOLAR ARMOR & EYES',
      '🌟 BASTET STAGE 3/4 • SUNFIRE ORB',
      '🔥 BASTET STAGE 4/4 • APEX OVERCHARGE',
    ];
    const martialMoves = [
      null,
      'iron-awaken',
      'dragon-palm',
      'shaolin-flourish',
      'apex-kai',
    ];

    if (isBreakingOutOfStone) {
      triggerGuardianStoneBreakout('bastet', next);
    } else if (next === 1 || next === 2) {
      soundEngine.playQiGather?.();
    } else if (next === 3 || next >= 4) {
      soundEngine.playSolarFireball?.();
    }

    setBastetPowerUp({ level: next, badge: badges[next], title: titles[next], id: Date.now() });
    if (bastetTimerRef.current) clearTimeout(bastetTimerRef.current);
    bastetTimerRef.current = setTimeout(() => {
      setBastetPowerUp(null);
    }, isBreakingOutOfStone ? 2600 : 1500);

    if (martialMoves[next]) {
      setBastetMartialMove(martialMoves[next]);
      if (bastetMartialTimerRef.current) clearTimeout(bastetMartialTimerRef.current);
      bastetMartialTimerRef.current = setTimeout(() => {
        setBastetMartialMove(null);
      }, isBreakingOutOfStone ? 2200 : 1450);
      const sigMove = STAGE_SIGNATURE_MOVES[next];
      if (sigMove) {
        const runMove = () => {
          triggerGuardianAcrobatics('right', sigMove, {
            showBadge: !isBreakingOutOfStone,
            playAudio: !isBreakingOutOfStone,
            allowStone: true,
            intensity: next >= 4 ? 1.15 : 1.08,
          });
        };
        if (isBreakingOutOfStone) setTimeout(runMove, 820);
        else runMove();
      }
      relicAlbumRef.current?.onGuardianPowerUp('right', next);
    } else {
      setBastetMartialMove(null);
    }

    return next;
  }, [triggerGuardianAcrobatics, triggerGuardianStoneBreakout]);

  const updateGuardianCharge = useCallback((updater) => {
    const curr = Math.max(anubisChargeRef.current, bastetChargeRef.current);
    const next = typeof updater === 'function' ? updater(curr) : updater;
    triggerAnubisPowerUp(next);
    triggerBastetPowerUp(next);
  }, [triggerAnubisPowerUp, triggerBastetPowerUp]);

  // 2026 Guardian Apex Overcharge Climax:
  // Both characters shoot lightning & fire at the triggering combination, causing major illumination,
  // followed by a "BONUS!" celebration animation and entry into Free Automatic Spins or 3D Bonus Vault.
  const triggerGuardianClimax = useCallback((explicitWinCells = null) => {
    // Both guardians reach Apex Overcharge & lock into synchronized unison dance
    triggerAnubisPowerUp(4);
    triggerBastetPowerUp(4);
    triggerGuardianUnisonDance('badtimes', 16500);
    setGuardianAction(true);

    const targetCells =
      explicitWinCells && explicitWinCells.length > 0
        ? explicitWinCells
        : [[1, 1], [2, 1], [3, 1]];

    // 1. Shooting Animation: Anubis unleashes electric lightning, Bastet unleashes solar fire at combination
    setGuardianStrikeEvent({
      strikes: [
        {
          from: 'left',
          type: 'lightning',
          targetCells: targetCells,
          delay: 0,
        },
        {
          from: 'right',
          type: 'fire',
          targetCells: targetCells,
          delay: 150,
        },
      ],
    });

    soundEngine.playThunderStrike?.();
    setTimeout(() => soundEngine.playSolarFireball?.(), 160);

    // 2. Major Illumination occurs upon projectile impact
    setTimeout(() => {
      setMajorIlluminationCells(targetCells);
      setMajorIlluminationActive(true);
      soundEngine.playAnticipationRiser?.();
    }, 450);

    // 3. Celebration Animation saying "BONUS!"
    setTimeout(() => {
      setGuardianBonusCelebrationOpen(true);
      setGuardianAction(false);
    }, 1300);

    setStatusMessage(
      '⚡ APEX WRATH CONVERGENCE! GUARDIANS UNLEASH CELESTIAL STRIKE ON COMBINATION!'
    );
  }, [triggerAnubisPowerUp, triggerBastetPowerUp, triggerGuardianUnisonDance]);

  // Alternating power-up step helper: alternates between Anubis and Bastet
  const triggerAlternatingPowerUp = useCallback(() => {
    // If both are already fully powered up (4/4), unleash the Climax!
    if (anubisChargeRef.current >= 4 && bastetChargeRef.current >= 4) {
      triggerGuardianClimax();
      return;
    }

    const currentTarget = nextPowerUpGuardianRef.current;
    if (currentTarget === 'anubis') {
      const nextA = Math.min(4, anubisChargeRef.current + 1);
      triggerAnubisPowerUp(nextA);
      nextPowerUpGuardianRef.current = 'bastet';
      setNextPowerUpGuardian('bastet');
      setStatusMessage(`⚡ LORD ANUBIS POWERS UP (STAGE ${nextA}/4)! [NEXT POWER-UP -> QUEEN BASTET]`);
    } else {
      const nextB = Math.min(4, bastetChargeRef.current + 1);
      triggerBastetPowerUp(nextB);
      nextPowerUpGuardianRef.current = 'anubis';
      setNextPowerUpGuardian('anubis');
      setStatusMessage(`🌸 QUEEN BASTET POWERS UP (STAGE ${nextB}/4)! [NEXT POWER-UP -> LORD ANUBIS]`);
    }

    if (anubisChargeRef.current >= 4 && bastetChargeRef.current >= 4) {
      setStatusMessage('🔥⚡ BOTH GUARDIANS REACHED MAXIMUM APEX OVERCHARGE (4/4)! NEXT WIN UNLEASHES THE DIVINE BONUS!');
    }
  }, [triggerAnubisPowerUp, triggerBastetPowerUp, triggerGuardianClimax]);

  const [guardianMartialMove, setGuardianMartialMove] = useState(null);
  const [guardianStrikeEvent, setGuardianStrikeEvent] = useState(null);
  const landedSymbolsByColRef = useRef([null, null, null, null, null]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rewardsHubOpen, setRewardsHubOpen] = useState(false);
  const rewardsHubRef = useRef(null);
  useEffect(() => {
    if (!rewardsHubOpen) return undefined;
    const onPointerDown = (e) => {
      if (rewardsHubRef.current && !rewardsHubRef.current.contains(e.target)) {
        setRewardsHubOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setRewardsHubOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [rewardsHubOpen]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [responsibleGamingOpen, setResponsibleGamingOpen] = useState(false);
  const [experienceModalOpen, setExperienceModalOpen] = useState(false);
  const [sessionExpSnap, setSessionExpSnap] = useState(() => sessionExperienceManager.getSnapshot());
  useEffect(() => {
    experienceEventManager.init();
    const unsub = sessionExperienceManager.subscribe(setSessionExpSnap);
    return () => unsub();
  }, []);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalInitialSection, setLegalInitialSection] = useState('sweeps'); // 'sweeps' | 'privacy' | 'terms' | 'liquidity'
  const openLegalSection = useCallback((section) => {
    setLegalInitialSection(section);
    setLegalModalOpen(true);
    soundEngine.playButtonClick(600);
  }, []);
  const [paytableInitialTab, setPaytableInitialTab] = useState('symbols');

  const isAnyModalOrBonusActive = Boolean(
    showSplash ||
      paytableOpen ||
      paymentModalOpen ||
      adminCenterOpen ||
      authModalOpen ||
      lowBalanceOfferOpen ||
      vipPromoAdOpen ||
      responsibleGamingOpen ||
      experienceModalOpen ||
      missionsModalOpen ||
      destinationHubOpen ||
      onboardingModalOpen ||
      relicAlbumOpen ||
      solarCupOpen ||
      streakCalendarOpen ||
      keyboardShortcutsOpen ||
      cashoutEligibilityOpen ||
      exitConfirmOpen ||
      audioSettingsOpen ||
      bonusSession ||
      freeSpinsOpen ||
      celestialBonusOpen ||
      guardianBonusCelebrationOpen ||
      collectorCelebrationOpen
  );
  const isAnyModalOrBonusActiveRef = useRef(isAnyModalOrBonusActive);
  isAnyModalOrBonusActiveRef.current = isAnyModalOrBonusActive;
  const autoPlayCountRef = useRef(autoPlayCount);
  autoPlayCountRef.current = autoPlayCount;
  const bigWinAmountRef = useRef(bigWinAmount);
  bigWinAmountRef.current = bigWinAmount;

  // Autonomous GSAP Guardian Acrobatics Choreographer:
  // Periodically performs crisp in-place kick flips, roundhouse kicks, sweeps & backflips
  // whenever the stage is visible and the guardians are awakened (Stage 1+).
  useEffect(() => {
    const choreographer = guardianAcrobatics.createIdleChoreographer({
      getTargets: () => ({
        left: anubisAcrobaticsRef.current,
        right: bastetAcrobaticsRef.current,
        leftCompact: anubisCompactAcroRef.current,
        rightCompact: bastetCompactAcroRef.current,
      }),
      getState: () => ({
        anubisCharge: anubisChargeRef.current,
        bastetCharge: bastetChargeRef.current,
        isSpinning: isSpinningRef.current,
        paused: Boolean(
          isAnyModalOrBonusActiveRef.current ||
            bigWinAmountRef.current > 0 ||
            isGuardianSequenceActiveRef.current
        ),
      }),
      onMoveStart: (side, move) => {
        const fxKey = acroFxSeqRef.current++;
        const payload = {
          id: move.id,
          label: move.label,
          arcType: move.arcType,
          showBadge: true,
          key: fxKey,
        };
        if (side === 'left') setAnubisAcroFx(payload);
        else setBastetAcroFx(payload);
      },
      onMoveEnd: (side) => {
        if (side === 'left') setAnubisAcroFx(null);
        else setBastetAcroFx(null);
      },
    });

    choreographer.start(2100);
    return () => {
      choreographer.stop();
    };
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const toggleFullscreen = () => {
    soundEngine.playButtonClick(600);
    try {
      if (!document.fullscreenElement) {
        const docEl = document.documentElement;
        const requestFs =
          docEl.requestFullscreen ||
          docEl.webkitRequestFullscreen ||
          docEl.mozRequestFullScreen ||
          docEl.msRequestFullscreen;
        if (requestFs) {
          requestFs.call(docEl).catch(() => {});
        }
      } else {
        const exitFs =
          document.exitFullscreen ||
          document.webkitExitFullscreen ||
          document.mozCancelFullScreen ||
          document.msExitFullscreen;
        if (exitFs) {
          exitFs.call(document).catch(() => {});
        }
      }
    } catch {}
  };

  // Psychological Flow State & Rhythm Cadence Engine
  const [turboFlow, setTurboFlow] = useState(false);
  const [flowStreak, setFlowStreak] = useState(0);
  const [hotRollStreak, setHotRollStreak] = useState(0);
  const [streakBonusToast, setStreakBonusToast] = useState(null);
  const streakToastTimerRef = useRef(null);
  const winStreakRef = useRef(0);
  const isHoldingSpinRef = useRef(false);
  const lastSpinEndTimeRef = useRef(0);

  // Cohesive Pharaoh's Momentum & Ethical Conversion Engine (unifies all 13 retention/pacing pillars)
  const [comfortProfileId, setComfortProfileId] = useState(() => anticipationDirector.getComfortProfile().id);
  const [orchestratorTick, setOrchestratorTick] = useState(0);
  const momentumMetaRef = useRef({ relicsNearSet: false, missionNearComplete: false });

  const momentumState = useMemo(
    () =>
      computeMomentumState({
        missionsView: missions.view,
        relicAlbumView: relicAlbum.view,
        solarCupView: solarCup.view,
        streakCalendarView: streakCalendar.view,
        anubisCharge,
        bastetCharge,
        bonusMeter,
        bonusMeterTarget: BONUS_CONFIG?.meterTarget || 36,
        flowStreak,
        winStreak: hotRollStreak,
        sessionSpins: sessionExpSnap.spins,
        sessionElapsedSec: sessionExpSnap.elapsedSec,
        sessionGoalReached: sessionExpSnap.goalReached,
        currencyMode,
        goldCoins,
        sweepsCoins,
        scAllowed: !entertainmentOnly && geoStatus?.scAllowed !== false,
        canClaimDaily,
        dailyReward,
        recentPeak: engagementOrchestrator.isRecentPeak(),
        recentNearMiss: engagementOrchestrator.recentNearMiss,
        dryStreak: engagementOrchestrator.dryStreak,
        comebackDue: missions.comebackDue,
      }),
    [
      missions.view,
      missions.comebackDue,
      relicAlbum.view,
      solarCup.view,
      streakCalendar.view,
      anubisCharge,
      bastetCharge,
      bonusMeter,
      flowStreak,
      hotRollStreak,
      sessionExpSnap.spins,
      sessionExpSnap.elapsedSec,
      sessionExpSnap.goalReached,
      currencyMode,
      goldCoins,
      sweepsCoins,
      entertainmentOnly,
      geoStatus?.scAllowed,
      canClaimDaily,
      dailyReward,
      orchestratorTick,
    ]
  );
  momentumMetaRef.current = momentumState.anticipationMeta;

  const handleCycleComfortProfile = useCallback(() => {
    const order = ['cinema', 'balanced', 'calm'];
    const nextIdx = (order.indexOf(comfortProfileId) + 1) % order.length;
    const nextId = order[nextIdx];
    const applied = anticipationDirector.setComfortProfile(nextId);
    setComfortProfileId(applied.id);
    setStatusMessage(`🎬 PLAY PACE SET TO ${applied.label.toUpperCase()} — ${applied.description.toUpperCase()}`);
  }, [comfortProfileId]);

  const handleMomentumNavigate = useCallback(
    (targetPanel) => {
      switch (targetPanel) {
        case 'daily_claim':
          handleClaimDailyBonus();
          break;
        case 'streak':
          setStreakCalendarOpen(true);
          break;
        case 'missions_pass':
          setMissionsInitialTab('pass');
          setMissionsModalOpen(true);
          break;
        case 'missions_dynasty':
          setMissionsInitialTab('dynasty');
          setMissionsModalOpen(true);
          break;
        case 'missions':
          setMissionsInitialTab('daily');
          setMissionsModalOpen(true);
          break;
        case 'relics':
          setRelicAlbumOpen(true);
          break;
        case 'cup':
          setSolarCupOpen(true);
          break;
        case 'paytable':
          setPaytableInitialTab('symbols');
          setPaytableOpen(true);
          break;
        case 'vip_cashout':
          setVipPromoAdReason('cashout_bridge');
          setVipPromoAdOpen(true);
          break;
        case 'vip_peak':
          setVipPromoAdReason('post_big_win');
          setVipPromoAdOpen(true);
          break;
        case 'vip_starter':
          setVipPromoAdReason('vip_flash');
          setVipPromoAdOpen(true);
          break;
        default:
          setMissionsInitialTab('daily');
          setMissionsModalOpen(true);
      }
    },
    [handleClaimDailyBonus]
  );

  // Multi-Line Wagering and Per-Line Bet calculations for GC and SC
  const selectedLinesIdx = Math.max(0, LINE_OPTIONS.indexOf(selectedLines));
  const activeLineBetTiers = currencyMode === 'SC' ? LINE_BET_TIERS_SC : LINE_BET_TIERS_GC;
  const lineBetIdx = currencyMode === 'SC' ? lineBetIndexSC : lineBetIndexGC;
  const lineBetSC = LINE_BET_TIERS_SC[lineBetIndexSC] ?? 0.25;
  const lineBetGC = LINE_BET_TIERS_GC[lineBetIndexGC] ?? 25;
  const currentLineBet = currencyMode === 'SC' ? lineBetSC : lineBetGC;

  // The total bet is strictly calculated as: bet per line * selected lines
  const totalBetSC = Number((lineBetSC * selectedLines).toFixed(2));
  const totalBetGC = Math.round(lineBetGC * selectedLines);
  const currentBet = currencyMode === 'SC' ? totalBetSC : totalBetGC;
  const currentBetSC = totalBetSC;
  const currentBetGC = totalBetGC;
  const activeBetTiers = activeLineBetTiers;
  const currentBetIdx = lineBetIdx;
  const level = Math.max(1, Math.round(currencyMode === 'SC' ? totalBetSC / 0.25 : totalBetGC / 25));
  const coinValue = currencyMode === 'SC' ? lineBetSC : 1.0;
  const currentTheme = COLOR_PALETTES[neonThemeIdx % COLOR_PALETTES.length];

  const handleDevCloseAllBonuses = useCallback(() => {
    bonusLaunchPendingRef.current = false;
    if (bonusLaunchTimerRef.current) {
      clearTimeout(bonusLaunchTimerRef.current);
      bonusLaunchTimerRef.current = null;
    }
    setFreeSpinsOpen(false);
    setFreeSpinsSessionId(null);
    setBlacklightModeActive(false);
    setCelestialBonusOpen(false);
    setCelestialSessionId(null);
    setBonusSession(null);
    setGuardianBonusCelebrationOpen(false);
    setCollectorCelebrationOpen(false);
    setPendingBonusTrigger(null);
    setBigWinAmount(0);
    setWinSplashAmount(0);
  }, []);

  const handleDevPreviewBonus = useCallback(async (bonusType) => {
    if (!import.meta.env.DEV || devBonusBusy) return;
    setDevBonusBusy(true);
    handleDevCloseAllBonuses();
    try {
      const headers = { 'Content-Type': 'application/json' };
      const existingToken = sessionStore.get?.();
      if (existingToken) headers.Authorization = `Bearer ${existingToken}`;
      const res = await fetch('/api/dev/preview-bonus', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: bonusType === 'collector_intro' ? 'doors' : bonusType,
          currency: 'GC',
          bet: Math.max(15, currentBet || 15),
          lines: selectedLines || 15,
          lineBet: currentLineBet || 1,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setStatusMessage(data?.error || 'Dev bonus preview failed.');
        return;
      }
      if (data.token) sessionStore.set(data.token);
      if (data.user) setCurrentUser(data.user);
      if (data.balance) applyServerBalance(data.balance);
      const b = data.bonusSession;
      setPendingBonusTrigger(b);
      setDevBonusInspectorOpen(false);

      if (bonusType === 'free_spins' || bonusType === 'blacklight_turbo') {
        const isBl = bonusType === 'blacklight_turbo';
        setFreeSpinsSessionId(b.sessionId);
        setFreeSpinsMode(isBl ? 'blacklight_turbo' : 'free_spins');
        setFreeSpinsCount(b.initialSpins || (isBl ? 5 : 8));
        setBlacklightModeActive(isBl);
        setFreeSpinsOpen(true);
      } else if (bonusType === 'celestial_overload') {
        setCelestialSessionId(b.sessionId);
        setCelestialBonusBet(b.bet || 15);
        setCelestialBonusOpen(true);
      } else if (bonusType === 'guardian_climax') {
        setGuardianBonusCelebrationOpen(true);
      } else if (bonusType === 'collector_intro') {
        setCollectorCelebrationOpen(true);
      } else {
        setBonusSession({
          sessionId: b.sessionId,
          currency: b.currency || 'GC',
          bet: b.bet || 15,
          triggerReason: b.triggerReason || `DEV PREVIEW • ${String(bonusType).toUpperCase()}`,
          initialPicks: b.initialPicks || 3,
          wheelSpins: b.wheelSpins || 2,
          flightsCount: b.flightsCount || 2,
          startingMultiplier: b.startingMultiplier || 1,
          scatterWinCoins: 0,
          defaultGame: bonusType,
        });
      }
    } catch (err) {
      setStatusMessage(`Dev bonus preview error: ${err?.message || err}`);
    } finally {
      setDevBonusBusy(false);
    }
  }, [devBonusBusy, handleDevCloseAllBonuses, currentBet, selectedLines, currentLineBet, applyServerBalance]);

  const handleLaunchCelestialOverload = useCallback(() => {
    if (!pendingBonusTrigger?.sessionId) return;
    setBonusSession(null);
    setGuardianBonusCelebrationOpen(false);
    setMajorIlluminationActive(false);
    setAutoPlayCount(0);
    setCelestialSessionId(pendingBonusTrigger.sessionId);
    setCelestialBonusBet(pendingBonusTrigger.bet || currentBet || 15);
    setCelestialBonusOpen(true);
    soundEngine.playBonusTrigger?.();
  }, [pendingBonusTrigger, currentBet]);

  const handleStartFreeSpinsFromGuardians = useCallback(() => {
    setGuardianBonusCelebrationOpen(false);
    setMajorIlluminationActive(false);
    if (!pendingBonusTrigger?.sessionId) return;
    setAutoPlayCount(0);
    setFreeSpinsSessionId(pendingBonusTrigger.sessionId);
    setFreeSpinsMode('free_spins');
    setFreeSpinsCount(pendingBonusTrigger.initialSpins || 8);
    setBlacklightModeActive(false);
    setFreeSpinsOpen(true);
    soundEngine.playBonusTrigger?.();
  }, [pendingBonusTrigger]);

  const handleStartBlacklightFromGuardians = useCallback(() => {
    setGuardianBonusCelebrationOpen(false);
    setMajorIlluminationActive(false);
    if (!pendingBonusTrigger?.sessionId) return;
    setAutoPlayCount(0);
    setFreeSpinsSessionId(pendingBonusTrigger.sessionId);
    setFreeSpinsMode('blacklight_turbo');
    setFreeSpinsCount(pendingBonusTrigger.blacklightSpins || 10);
    setBlacklightModeActive(true);
    setFreeSpinsOpen(true);
    soundEngine.playBonusTrigger?.();
  }, [pendingBonusTrigger]);

  const handleEnterBonusVaultFromGuardians = useCallback(() => {
    setGuardianBonusCelebrationOpen(false);
    setMajorIlluminationActive(false);
    if (!pendingBonusTrigger?.sessionId) return;
    setAutoPlayCount(0);
    setBonusSession({
      sessionId: pendingBonusTrigger.sessionId,
      currency: pendingBonusTrigger.currency || currencyMode,
      bet: pendingBonusTrigger.bet || currentBet,
      triggerReason: pendingBonusTrigger.triggerReason || 'Guardian Apex Overcharge 3D Vault',
      initialPicks: pendingBonusTrigger.initialPicks || 5,
      wheelSpins: pendingBonusTrigger.wheelSpins || 3,
      startingMultiplier: pendingBonusTrigger.startingMultiplier || 2,
      scatterWinCoins: 0,
      defaultGame: pendingBonusTrigger.defaultGame || 'doors',
    });
    soundEngine.playBonusTrigger?.();
  }, [pendingBonusTrigger, currencyMode, currentBet]);

  // Authoritative Server Synchronization: loads user, wallet balance, progression, VIP & active bonus session.
  // Zero localStorage trust — server SQLite ledger is the single source of truth.
  const syncFromServer = useCallback(async () => {
    if (!api.hasSession()) {
      setCurrentUser(null);
      setGoldCoins(0);
      goldCoinsRef.current = 0;
      setSweepsCoins(0);
      sweepsCoinsRef.current = 0;
      setRedeemableSweepsCoins(0);
      setAnubisCharge(0);
      anubisChargeRef.current = 0;
      setBastetCharge(0);
      bastetChargeRef.current = 0;
      setNextPowerUpGuardian('anubis');
      nextPowerUpGuardianRef.current = 'anubis';
      setCanClaimDaily(false);
      setPendingBonusTrigger(null);
      setCurrencyMode('GC');
      return null;
    }
    try {
      const [meRes, stateRes] = await Promise.all([api.me(), api.gameState()]);
      const u = meRes?.user || null;
      const st = stateRes?.state || null;
      setCurrentUser(u);
      applyServerBalance({ ...(meRes?.balance || {}), ...(st?.balance || {}) });
      const resolvedEntertainmentOnly =
        typeof meRes?.entertainmentOnly === 'boolean'
          ? meRes.entertainmentOnly
          : typeof st?.entertainmentOnly === 'boolean'
          ? st.entertainmentOnly
          : null;
      const resolvedScPlayEnabled =
        typeof meRes?.scPlayEnabled === 'boolean'
          ? meRes.scPlayEnabled
          : typeof st?.scPlayEnabled === 'boolean'
          ? st.scPlayEnabled
          : null;
      if (resolvedEntertainmentOnly !== null) {
        setEntertainmentOnly(resolvedEntertainmentOnly);
        setStoreModeResolved(true);
      }
      if (resolvedScPlayEnabled !== null) {
        setScPlayEnabled(resolvedScPlayEnabled);
        if (!resolvedScPlayEnabled) setCurrencyMode('GC');
      }
      const resolvedGeo = meRes?.geo || st?.geo || null;
      if (resolvedGeo) {
        setGeoStatus(resolvedGeo);
        if (resolvedGeo.scAllowed === false) setCurrencyMode('GC');
      }
      if (st) {
        setBonusMeter(st.bonusMeter ?? 0);
        let sessionGuardiansLive = false;
        try {
          sessionGuardiansLive = sessionStorage.getItem('dc_session_guardians_live') === 'true';
        } catch {}
        if (!sessionGuardiansLive && !sessionGuardiansResetRef.current) {
          sessionGuardiansResetRef.current = true;
          setAnubisCharge(0);
          anubisChargeRef.current = 0;
          setBastetCharge(0);
          bastetChargeRef.current = 0;
          setNextPowerUpGuardian('anubis');
          nextPowerUpGuardianRef.current = 'anubis';
          if ((st.anubisCharge ?? 0) > 0 || (st.bastetCharge ?? 0) > 0) {
            api.resetGuardians?.().catch(() => {});
          }
        } else {
          setAnubisCharge(st.anubisCharge ?? 0);
          anubisChargeRef.current = st.anubisCharge ?? 0;
          setBastetCharge(st.bastetCharge ?? 0);
          bastetChargeRef.current = st.bastetCharge ?? 0;
          setNextPowerUpGuardian(st.nextGuardian || 'anubis');
          nextPowerUpGuardianRef.current = st.nextGuardian || 'anubis';
        }
        const resolvedCanClaimDaily =
          typeof st.canClaimDaily === 'boolean'
            ? st.canClaimDaily
            : typeof meRes?.canClaimDaily === 'boolean'
            ? meRes.canClaimDaily
            : false;
        setCanClaimDaily(resolvedCanClaimDaily);
        const resolvedDailyReward = st.dailyReward || meRes?.dailyReward || null;
        if (resolvedDailyReward) setDailyReward(resolvedDailyReward);
        if (st.vip) {
          setVipProg({ ...st.vip, dailyStreak: st.dailyStreak || 0 });
        }
        setPendingBonusTrigger(st.activeBonusSession || null);
        bonusLaunchPendingRef.current = false;
        if (st.activeBonusSession?.sessionId) {
          if (
            st.activeBonusSession.currency === 'SC' &&
            resolvedScPlayEnabled !== false &&
            resolvedGeo?.scAllowed !== false
          ) {
            setCurrencyMode('SC');
          }
          setStatusMessage(
            `UNCLAIMED ${st.activeBonusSession.currency || 'GC'} BONUS READY — TAP THE COLLECTOR METER TO RESUME!`
          );
        }
      } else if (meRes) {
        if (typeof meRes.canClaimDaily === 'boolean') setCanClaimDaily(meRes.canClaimDaily);
        if (meRes.dailyReward) setDailyReward(meRes.dailyReward);
      }
      probeSilentDeviceGeo()
        .then((geoRes) => {
          if (geoRes?.geo) {
            setGeoStatus(geoRes.geo);
            if (geoRes.geo.scAllowed === false) setCurrencyMode('GC');
          }
        })
        .catch(() => {});
      return meRes;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setCurrentUser(null);
        setGoldCoins(0);
        goldCoinsRef.current = 0;
        setSweepsCoins(0);
        sweepsCoinsRef.current = 0;
        setAnubisCharge(0);
        anubisChargeRef.current = 0;
        setBastetCharge(0);
        bastetChargeRef.current = 0;
        setNextPowerUpGuardian('anubis');
        nextPowerUpGuardianRef.current = 'anubis';
        setCanClaimDaily(false);
        setCurrencyMode('GC');
      }
      return null;
    }
  }, [applyServerBalance]);

  const handleCashierBalanceSync = useCallback(
    (data) => {
      if (!data) {
        if (!api.hasSession()) {
          setCurrentUser(null);
          setGoldCoins(0);
          goldCoinsRef.current = 0;
          setSweepsCoins(0);
          sweepsCoinsRef.current = 0;
          setRedeemableSweepsCoins(0);
          setCanClaimDaily(false);
          setCurrencyMode('GC');
        }
        return;
      }
      if (data.user) setCurrentUser(data.user);
      if (data.balance) applyServerBalance(data.balance);
      if (typeof data.canClaimDaily === 'boolean') setCanClaimDaily(data.canClaimDaily);
      if (data.dailyReward) setDailyReward(data.dailyReward);
      if (typeof data.entertainmentOnly === 'boolean') {
        setEntertainmentOnly(data.entertainmentOnly);
        setStoreModeResolved(true);
      }
      if (typeof data.scPlayEnabled === 'boolean') {
        setScPlayEnabled(data.scPlayEnabled);
        if (!data.scPlayEnabled) setCurrencyMode('GC');
      }
      if (data.geo) {
        setGeoStatus(data.geo);
        if (data.geo.scAllowed === false) setCurrencyMode('GC');
      }
    },
    [applyServerBalance]
  );

  // Prewarm Google Identity Services (FedCM / Native) & wire 1-tap Immediate Quick Sign-In
  const completeInstantLogin = useCallback(
    async (fallbackMe = null) => {
      setDailyCoinDismissed(false);
      setPendingGoogleAuth(null);
      const syncedMe = await syncFromServer();
      const resolvedMe = syncedMe || fallbackMe;
      const uName = resolvedMe?.user?.name || resolvedMe?.user?.email || 'Player';
      const dailyReady = typeof resolvedMe?.canClaimDaily === 'boolean' ? resolvedMe.canClaimDaily : false;
      const showScCoin = !entertainmentOnly && resolvedMe?.scAllowed !== false;
      soundEngine.playBigWinCelebration?.('mini');
      setStatusMessage(
        dailyReady
          ? showScCoin
            ? `WELCOME, ${String(uName).toUpperCase()} — TAP YOUR FREE DAILY BONUS COIN (+1.00 SC) TO CLAIM!`
            : `WELCOME, ${String(uName).toUpperCase()} — TAP YOUR FREE DAILY BONUS COIN (+2,000 GC) TO CLAIM!`
          : `WELCOME BACK, ${String(uName).toUpperCase()} — SERVER WALLET SYNCHRONIZED!`
      );
    },
    [syncFromServer, entertainmentOnly]
  );

  const handleLobbyGoogleCredential = useCallback(
    async (credential) => {
      if (!credential || api.hasSession()) return;
      setQuickAuthBusy(true);
      try {
        const res = await api.googleSignIn({ credential, remember: true });
        if (res.needsProfile || res.needsLink) {
          setPendingGoogleAuth(res);
          setAuthModalReason('header_click');
          setAuthModalOpen(true);
          return;
        }
        await completeInstantLogin(res);
      } catch (err) {
        setStatusMessage(err instanceof ApiError ? err.message : 'Google sign-in could not complete. Tap Sign In to retry.');
      } finally {
        setQuickAuthBusy(false);
      }
    },
    [completeInstantLogin]
  );

  // User-initiated Quick Sign-In (`uiMode: 'immediate'`): authenticates returning passkey/saved-password
  // players in 1 tap without leaving the stage, falling back cleanly to AuthModal on NotAllowedError.
  const handleQuickSignInClick = useCallback(
    async (reason = 'header_click') => {
      soundEngine.playButtonClick(750);
      if (quickAuthBusy) return;
      setQuickAuthBusy(true);
      try {
        const authRes = await authenticateWithImmediateUi();
        await completeInstantLogin(authRes);
      } catch (err) {
        if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
          setStatusMessage(err instanceof ApiError ? err.message : 'Choose your sign-in method below.');
        }
        setAuthModalReason(reason);
        setAuthModalOpen(true);
      } finally {
        setQuickAuthBusy(false);
      }
    },
    [quickAuthBusy, completeInstantLogin]
  );

  const handleDirectGoogleClick = useCallback(async () => {
    soundEngine.playButtonClick(750);
    if (quickAuthBusy) return;
    if (isNativeCapacitor()) {
      setQuickAuthBusy(true);
      try {
        const idToken = await triggerNativeGoogleSignIn();
        if (idToken) await handleLobbyGoogleCredential(idToken);
      } catch (err) {
        if (!/cancel/i.test(String(err?.message || ''))) {
          setAuthModalReason('header_click');
          setAuthModalOpen(true);
        }
      } finally {
        setQuickAuthBusy(false);
      }
      return;
    }
    setAuthModalReason('header_click');
    setAuthModalOpen(true);
  }, [quickAuthBusy, handleLobbyGoogleCredential]);

  useEffect(() => {
    let live = true;
    preloadGoogleIdentity().then((cfg) => {
      if (live) setGoogleAuthAvailable(Boolean(cfg?.clientId));
    });
    return () => {
      live = false;
    };
  }, []);

  // Gentle non-blocking FedCM Google One Tap in the lobby for returning signed-out visitors
  useEffect(() => {
    if (showSplash || currentUser || authModalOpen || !googleAuthAvailable || lobbyOneTapTriedRef.current) {
      return undefined;
    }
    lobbyOneTapTriedRef.current = true;
    const tm = setTimeout(() => {
      if (!api.hasSession()) {
        triggerLobbyGoogleOneTap({
          autoSelect: true,
          onCredential: handleLobbyGoogleCredential,
        });
      }
    }, 900);
    return () => {
      clearTimeout(tm);
      cancelGoogleOneTap();
    };
  }, [showSplash, currentUser, authModalOpen, googleAuthAvailable, handleLobbyGoogleCredential]);

  // Boot: fetch public store mode and hydrate active authenticated session if present
  useEffect(() => {
    api.packages()
      .then((d) => {
        if (typeof d?.entertainmentOnly === 'boolean') {
          setEntertainmentOnly(d.entertainmentOnly);
          setStoreModeResolved(true);
          if (d.entertainmentOnly) setCurrencyMode('GC');
        }
        if (typeof d?.scPlayEnabled === 'boolean') {
          setScPlayEnabled(d.scPlayEnabled);
          if (!d.scPlayEnabled) setCurrencyMode('GC');
        }
        if (d?.geo) {
          setGeoStatus(d.geo);
          if (d.geo.scAllowed === false) setCurrencyMode('GC');
        }
      })
      .catch(() => {});
    probeSilentDeviceGeo()
      .then((geoRes) => {
        if (geoRes?.geo) {
          setGeoStatus(geoRes.geo);
          if (geoRes.geo.scAllowed === false) setCurrencyMode('GC');
        }
      })
      .catch(() => {});
    // Persistent sign-in: reuse this tab's access session, or silently exchange the HttpOnly refresh cookie.
    // A successful restore updates the session store, which triggers the subscription below to sync.
    if (api.hasSession()) {
      syncFromServer();
    } else {
      api.restoreSession()
        .then((restored) => {
          if (!restored) syncFromServer();
        })
        .catch(() => syncFromServer());
    }
    return sessionStore.subscribe(() => {
      syncFromServer();
    });
  }, [syncFromServer]);

  // Dynamically sync browser document title to the active theme
  useEffect(() => {
    if (CASINO_BRAND.pageTitle) {
      document.title = CASINO_BRAND.pageTitle;
    }
  }, []);

  // Synchronize React mute button with persistent centralized VolumeController
  useEffect(() => {
    const unsub = audioManager.volume.subscribe((st) => {
      setMuted(Boolean(st.masterMuted));
    });
    return unsub;
  }, []);

  // Ambient Flow Music: Respect persisted muted state on first interaction
  useEffect(() => {
    if (!audioManager.volume.getState().masterMuted && !audioManager.volume.getState().musicMuted) {
      ambientMusicEngine.initAutoStart();
    }
  }, []);

  useEffect(() => {
    ambientMusicEngine.setMuted(muted || audioManager.volume.getState().musicMuted);
    tactileImpact.setMuted(muted || audioManager.volume.getState().sfxMuted);
  }, [muted]);

  // Dedicated Bonus Audio Environment & Sidechain Ducking Lifecycle
  const prevBonusActiveRef = useRef(false);
  useEffect(() => {
    const isSpecialActive =
      bigWinAmount > 0 ||
      Boolean(bonusSession) ||
      freeSpinsOpen ||
      celestialBonusOpen ||
      guardianBonusCelebrationOpen;
    ambientMusicEngine.duck(isSpecialActive);

    const inBonusMode =
      Boolean(bonusSession) ||
      freeSpinsOpen ||
      celestialBonusOpen ||
      guardianBonusCelebrationOpen;
    if (inBonusMode && !prevBonusActiveRef.current) {
      const bonusKind = freeSpinsOpen
        ? (blacklightModeActive ? 'blacklight_turbo' : 'free_spins')
        : celestialBonusOpen
        ? 'celestial_overload'
        : guardianBonusCelebrationOpen
        ? 'guardian_climax'
        : 'bonus_chamber';
      audioManager.bonus.enterBonus(bonusKind);
    } else if (!inBonusMode && prevBonusActiveRef.current) {
      audioManager.bonus.exitBonus({ wonAmount: 0 });
    } else if (!inBonusMode) {
      audioManager.music.setDucked(bigWinAmount > 0, 0.3);
    }
    prevBonusActiveRef.current = inBonusMode;
  }, [bigWinAmount, bonusSession, freeSpinsOpen, celestialBonusOpen, guardianBonusCelebrationOpen, blacklightModeActive]);

  // Adaptive Soundtrack: Sync Guardian Charge Stage (0 -> 4) & dual-guardian apex energy
  useEffect(() => {
    const peakStage = Math.max(anubisCharge, bastetCharge);
    ambientMusicEngine.setGuardianCharge?.(peakStage, anubisCharge + bastetCharge);
  }, [anubisCharge, bastetCharge]);

  // Periodic Guardian eye blink is handled 100% in CSS (guardianEyeBlink /
  // guardianBlinkOverlay keyframes) so it costs zero React re-renders.

  // Cycle highlighted winning payline briskly so multiple winning lines are clearly traced during the highlight window
  useEffect(() => {
    if (winningLines.length <= 1) {
      setActiveWinLineIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setActiveWinLineIdx((prev) => (prev + 1) % winningLines.length);
    }, 650);
    return () => clearInterval(timer);
  }, [winningLines]);

  const toggleMute = () => {
    const next = audioManager.volume.toggleMasterMute();
    setMuted(next);
    soundEngine.setMuted(next);
    playerPreferenceManager.update({ sfxMuted: next });
  };

  const handleColumnStop = useCallback(
    (
      colIdx,
      didExpand,
      targetSymbols,
      rareTileHit = null,
      hasSpecialSlam = false,
      anticipationDirective = null
    ) => {
      if (targetSymbols) {
        landedSymbolsByColRef.current[colIdx] = targetSymbols;
      }
      if (didExpand) {
        setGuardianAction(true);
        tactileImpact.onExpandingWildLock(colIdx, { isTurbo: turboFlow });
        soundEngine.playAnubisExpand(colIdx);
        triggerCabinetImpact('win');
        triggerDualGuardianAcrobatics('bigWin', { showBadge: true, playAudio: false, intensity: 1.08 });
        setTimeout(() => setGuardianAction(false), 1200);
      } else if (hasSpecialSlam) {
        // Tactile physical cabinet recoil when a special tile slams into place!
        triggerCabinetImpact('win');
      }

      // =========================================================================
      // 2026 REAL-TIME REEL-BY-REEL GUARDIAN LIGHTNING & FIRE TILE ILLUMINATION
      // When a rare/scatter/awakener tile slams into a stopping column:
      //  - 1st Tile Hit: Anubis shoots lightning at [col, row] -> Tile 1/3 Illuminated
      //  - 2nd Tile Hit: Bastet shoots solar fire at [col, row] -> Tile 2/3 Illuminated + Extended Suspense Riser!
      //  - 3rd Tile Hit: Both Guardians fire converging beams -> 3/3 Supernova Bonus Explosion!
      // =========================================================================
      if (rareTileHit) {
        const hitCell = [rareTileHit.col, rareTileHit.row];
        const hitCount = rareTileHit.count;

        // Record illuminated cell for the post-spin Guardian Power-Up & Candy-Crush Cascade!
        const key = `${hitCell[0]},${hitCell[1]}`;
        const existingKeys = new Set(spinIlluminatedCellsRef.current.map(([c, r]) => `${c},${r}`));
        if (!existingKeys.has(key)) {
          spinIlluminatedCellsRef.current.push(hitCell);
        }
        if (Array.isArray(rareTileHit.allIlluminatedCells)) {
          rareTileHit.allIlluminatedCells.forEach(([ic, ir]) => {
            const ik = `${ic},${ir}`;
            if (!existingKeys.has(ik)) {
              existingKeys.add(ik);
              spinIlluminatedCellsRef.current.push([ic, ir]);
            }
          });
        }

        if (hitCount === 1) {
          // 1st Illuminated Tile: Lord Anubis shoots High-Voltage Lightning Bolt at the slammed tile!
          setGuardianStrikeEvent({
            id: `strike_1_${Date.now()}`,
            strikes: [
              {
                from: 'left',
                type: 'lightning',
                targetCells: [hitCell],
                delay: 0,
                duration: 420,
              },
            ],
          });
          soundEngine.playThunderStrike();
          triggerCabinetImpact('win');
          triggerGuardianAcrobatics('left', 'roundhouseKick', {
            showBadge: false,
            playAudio: false,
            intensity: 1.05,
          });
          setStatusMessage(
            `⚡ SPECIAL TILE SLAMS IN (1/3 ILLUMINATED)! WATCH FOR 2 MORE TO DETONATE SUPERNOVA BONUS!`
          );
        } else if (hitCount === 2) {
          // 2nd Illuminated Tile: Queen Bastet shoots Solar Fireball + Extended Final-Tile Suspense Mode!
          setGuardianAction(true);
          setTimeout(() => setGuardianAction(false), 1400);
          setGuardianStrikeEvent({
            id: `strike_2_${Date.now()}`,
            strikes: [
              {
                from: 'right',
                type: 'fire',
                targetCells: [hitCell],
                delay: 0,
                duration: 440,
              },
            ],
          });
          soundEngine.playSolarFireball();
          // Audio riser & adaptive suspense are now driven authoritatively by AnticipationDirector in PhaserReelEngine
          triggerCabinetImpact('win');
          triggerGuardianAcrobatics('right', 'spinningHeelKick', {
            showBadge: false,
            playAudio: false,
            intensity: 1.08,
          });
          setStatusMessage(
            `⚡🔥 2/3 SPECIAL TILES SLAMMED & ILLUMINATED! WATCH THE REMAINING REEL!`
          );
        } else if (hitCount >= 3) {
          // 3rd Illuminated Tile: Twin Guardian Supernova Convergence + 3-Tile Explosion!
          setGuardianAction(true);
          triggerDualGuardianAcrobatics('climax', { showBadge: true, playAudio: false, intensity: 1.15 });
          setTimeout(() => setGuardianAction(false), 1800);
          const allTargets =
            Array.isArray(rareTileHit.allIlluminatedCells) &&
            rareTileHit.allIlluminatedCells.length > 0
              ? rareTileHit.allIlluminatedCells
              : [hitCell];

          setGuardianStrikeEvent({
            id: `strike_3_${Date.now()}`,
            strikes: [
              {
                from: 'left',
                type: 'lightning',
                targetCells: allTargets,
                delay: 0,
                duration: 520,
              },
              {
                from: 'right',
                type: 'fire',
                targetCells: allTargets,
                delay: 60,
                duration: 520,
              },
            ],
          });
          soundEngine.playThunderStrike();
          setTimeout(() => soundEngine.playSolarFireball(), 90);
          setTimeout(() => soundEngine.playBonusTrigger(), 260);
          ambientMusicEngine.setSuspense?.(1.0, 1800);
          tactileImpact.onSpecialTileSlam(colIdx, 3, { isTurbo: turboFlow, row: hitCell[1] });
          triggerCabinetImpact('mega');
          setMajorIlluminationCells(allTargets);
          setMajorIlluminationActive(true);
          setTimeout(() => setMajorIlluminationActive(false), 1800);
          setStatusMessage(
            `💥⚡🔥 3/3 TILES SLAMMED & ILLUMINATED — TRIPLE SUPERNOVA BONUS EXPLOSION UNLEASHED!`
          );
        }
        return;
      }

      // Causal 4-of-a-Kind High Symbol -> Reel 5 Anticipation & Meta Finish-Line status cues
      if (anticipationDirective?.tier >= 2 && anticipationDirective?.reason === 'high_line_4oak') {
        setStatusMessage('✨ 4-OF-A-KIND ROYAL ALIGNMENT! REEL 5 DECIDES THE 5-OF-A-KIND STRIKE!');
      } else if (
        anticipationDirective?.tier === 1 &&
        (anticipationDirective?.reason === 'guardian_apex_proximity' ||
          anticipationDirective?.reason === 'collector_meter_proximity')
      ) {
        setStatusMessage(
          anticipationDirective.reason === 'guardian_apex_proximity'
            ? '⚡ GUARDIAN 1 CHARGE FROM APEX OVERCHARGE!'
            : '💎 COLLECTOR METER NEARING FULL CHARGE!'
        );
      }
    },
    [triggerCabinetImpact, turboFlow]
  );

  const handleSpinComplete = useCallback(() => {
    isSpinningRef.current = false;
    setIsSpinning(false);

    const pending = pendingSpinRef.current;
    if (!pending || !pending.serverSpin) {
      return;
    }

    const s = pending.serverSpin;
    const isSC = s.currency === 'SC';
    const { wins, winCoordSet } = mapServerWinsToUi(
      s.wins,
      s.currency,
      s.scatterCount,
      s.scatterWin,
      s.scatterCells
    );
    const baseWin = Number(s.baseWin ?? s.win ?? 0);
    const finalTotalWin = Number(s.win ?? 0);
    const bonusCount = Number(s.scatterCount ?? 0);
    const meterTriggeredBonus = Boolean(s.meterTriggered);
    const spinBet = Number(s.bet ?? pending.spinBet ?? 0);
    const lineBet = Number(s.lineBet ?? pending.lineBet ?? 0);
    const cascade = s.cascade || null;
    const bonusTrigger = s.bonusTrigger || null;
    const serverBalance = s.balance || null;

    // Sync server-authoritative progression (Collector Meter, Missions, VIP)
    if (s.gameState) {
      setBonusMeter(s.gameState.bonusMeter ?? 0);
      if (!cascade) {
        const srvA = s.gameState.anubisCharge ?? 0;
        const srvB = s.gameState.bastetCharge ?? 0;
        const prevA = anubisChargeRef.current;
        const prevB = bastetChargeRef.current;
        if (srvA > prevA) {
          triggerAnubisPowerUp(srvA);
        } else {
          setAnubisCharge(srvA);
          anubisChargeRef.current = srvA;
        }
        if (srvB > prevB) {
          triggerBastetPowerUp(srvB);
        } else {
          setBastetCharge(srvB);
          bastetChargeRef.current = srvB;
        }
        setNextPowerUpGuardian(s.gameState.nextGuardian || 'anubis');
        nextPowerUpGuardianRef.current = s.gameState.nextGuardian || 'anubis';
      }
    }
    if (s.missions) {
      missionsRecordSpinRef.current?.(s.missions);
    }
    // Sync server-authoritative Hot-Roll Win Streak (2, 3, 4, 5+ wins in a row)
    const serverWinStreak =
      typeof s.winStreak === 'number'
        ? s.winStreak
        : finalTotalWin > 0
        ? winStreakRef.current + 1
        : 0;
    winStreakRef.current = serverWinStreak;
    setHotRollStreak(serverWinStreak);

    // Feed evaluated spin into persistent Sacred Relic Album & Mastery meta-progression
    try {
      const winningSymbolIds = wins.map((w) => w?.symbol?.id).filter(Boolean);
      const landedSymbolIds = Array.isArray(pending.nextGrid)
        ? pending.nextGrid.flat().map((cell) => cell?.id).filter(Boolean)
        : [];
      const didExpandAny = Array.isArray(pending.nextExpanded)
        ? pending.nextExpanded.some(Boolean)
        : false;
      relicAlbumRef.current?.onSpinEvaluated({
        winAmount: finalTotalWin,
        betAmount: spinBet,
        winningSymbolIds,
        landedSymbolIds,
        flowStreak: serverWinStreak,
        bonusTriggered: Boolean(bonusTrigger || bonusCount >= 3 || meterTriggeredBonus),
        didExpand: didExpandAny,
        anubisCharge: s.gameState?.anubisCharge ?? anubisChargeRef.current,
        bastetCharge: s.gameState?.bastetCharge ?? bastetChargeRef.current,
      });
      solarCupRef.current?.onSpinEvaluated({
        winAmount: finalTotalWin,
        betAmount: spinBet,
        didExpand: didExpandAny,
        bonusTriggered: Boolean(bonusTrigger || bonusCount >= 3 || meterTriggeredBonus),
        winStreak: serverWinStreak,
      });
      advanceFtueRef.current?.('spin');
    } catch {}
    if (s.streakBonus && serverWinStreak >= 2) {
      const sb = s.streakBonus;
      soundEngine.playFlowStreak?.(Math.min(5, serverWinStreak));
      const payload = {
        streak: serverWinStreak,
        label: sb.label || `HOT ROLL ${serverWinStreak}×`,
        gcBonus: Number(sb.gcBonus || 0),
        bonusVipXp: Number(sb.bonusVipXp || 0),
        cupBonusPoints: Number(sb.cupBonusPoints || 0),
        bonusShards: Number(sb.bonusShards || 0),
        id: Date.now(),
      };
      setStreakBonusToast(payload);
      if (streakToastTimerRef.current) clearTimeout(streakToastTimerRef.current);
      streakToastTimerRef.current = setTimeout(() => {
        setStreakBonusToast((curr) => (curr && curr.id === payload.id ? null : curr));
      }, 3600);
    }
    if (s.vip) {
      setVipProg((prev) => ({ ...prev, ...s.vip }));
    }
    if (Array.isArray(s.jackpotPools)) {
      const jpCur = s.currency || currencyMode;
      setLiveJackpotPools((prev) => ({ ...prev, [jpCur]: s.jackpotPools }));
    }
    const hasConfirmedJackpot = Boolean(s.jackpotWin && s.jackpotWin.tierId);
    if (hasConfirmedJackpot) {
      const jp = s.jackpotWin;
      setActiveJackpotWin(jp);
      setBigWinAmount(jp.payout || 0);
      setWinSplashAmount(0);
      if (serverBalance) applyServerBalance(serverBalance);
      audioManager.rewards.playOutcome({
        wager: spinBet,
        payout: jp.payout || finalTotalWin,
        isJackpot: true,
        jackpotTier: jp.tierId,
      });
      triggerCabinetImpact('mega');
      triggerGuardianUnisonDance('badtimes', 18000);
      triggerDualGuardianAcrobatics('climax', { showBadge: true, playAudio: false, intensity: 1.25 });
      setStatusMessage(
        `👑 ${jp.tierLabel} JACKPOT STRUCK! +${isSC ? `$${Number(jp.payout).toFixed(2)} SC` : `${Math.round(jp.payout).toLocaleString()} GC`} • RECEIPT ${jp.confirmationCode}`
      );
    }
    if (s.last50BonusBoost?.triggered) {
      const boostGc = Number(s.last50BonusBoost.amountGc || 500);
      audioManager.rewards.playAchievementUnlocked();
      triggerDualGuardianAcrobatics('bigWin', { showBadge: true, playAudio: false, intensity: 1.1 });
      setFloatingWinText(`⚡ LAST-50 BONUS BOOST! +${boostGc.toLocaleString()} GC!`);
      setFloatingWinKey((k) => k + 1);
      setStatusMessage(
        `⚡ DOWN TO YOUR LAST 50! PHARAOH'S BONUS BOOST AUTOMATICALLY ADDED +${boostGc.toLocaleString()} FREE GC!`
      );
    }
    if (bonusTrigger) {
      setPendingBonusTrigger(bonusTrigger);
      bonusLaunchPendingRef.current = true;
      bonusLaunchPendingAtRef.current = Date.now();
      setAutoPlayCount(0);
      isHoldingSpinRef.current = false;
      if (bonusLaunchTimerRef.current) {
        clearTimeout(bonusLaunchTimerRef.current);
        bonusLaunchTimerRef.current = null;
      }
    }

    const launchBonusModal = () => {
      if (!bonusTrigger) return;
      bonusLaunchPendingRef.current = false;
      bonusLaunchTimerRef.current = null;
      setAutoPlayCount(0);
      isHoldingSpinRef.current = false;
      setWinSplashAmount(0);
      setBigWinAmount(0);

      if (bonusTrigger.type === 'free_spins' || bonusTrigger.type === 'blacklight_turbo') {
        const isBl = bonusTrigger.type === 'blacklight_turbo';
        setStatusMessage(
          isBl
            ? `UV BLACKLIGHT TURBO UNLOCKED: ${bonusTrigger.triggerReason || `${bonusTrigger.initialSpins || 5} TURBO SPINS`}!`
            : `🌟 BONUS UNLOCKED: ${bonusTrigger.triggerReason || 'SOLAR FREE SPINS'}!`
        );
        setFreeSpinsSessionId(bonusTrigger.sessionId);
        setFreeSpinsMode(isBl ? 'blacklight_turbo' : 'free_spins');
        setFreeSpinsCount(bonusTrigger.initialSpins || (isBl ? 5 : 10));
        setBlacklightModeActive(isBl);
        setFreeSpinsOpen(true);
      } else if (bonusTrigger.type === 'celestial_overload') {
        setStatusMessage(`⚡ BONUS UNLOCKED: ${bonusTrigger.triggerReason || 'WRATH OF THE GODS — CELESTIAL OVERLOAD'}!`);
        setCelestialSessionId(bonusTrigger.sessionId);
        setCelestialBonusBet(bonusTrigger.bet || spinBet || currentBet || 15);
        setCelestialBonusOpen(true);
      } else if (bonusTrigger.type === 'guardian_climax') {
        setStatusMessage('⚡ GUARDIAN APEX OVERCHARGE CLIMAX! CHOOSE YOUR BONUS LEVEL!');
        setGuardianBonusCelebrationOpen(true);
      } else if (bonusTrigger.type === 'bonus_chamber') {
        if (meterTriggeredBonus || bonusTrigger.defaultGame === 'doors') {
          audioManager.rewards.playCollectionCompleted();
          setCollectorCelebrationOpen(true);
          setStatusMessage('⚡ 36/36 ROYAL CHAKRA COLLECTOR FULL! SERVER-VERIFIED 4-CHAMBER BONUS PORTAL UNLOCKED!');
        } else {
          setStatusMessage(`👑 BONUS UNLOCKED: ${bonusTrigger.triggerReason || '3D ROYAL BONUS CHAMBER'}!`);
          setBonusSession({
            sessionId: bonusTrigger.sessionId,
            currency: bonusTrigger.currency || s.currency || currencyMode,
            bet: bonusTrigger.bet || spinBet || currentBet,
            triggerReason: bonusTrigger.triggerReason || BONUS_CONFIG.meterTriggerName,
            initialPicks: bonusTrigger.initialPicks || 3,
            wheelSpins: bonusTrigger.wheelSpins || 1,
            flightsCount: bonusTrigger.flightsCount || 1,
            startingMultiplier: bonusTrigger.startingMultiplier || 1,
            scatterWinCoins: 0,
            defaultGame: bonusTrigger.defaultGame || 'vault',
          });
        }
      }
    };

    spinIlluminatedCellsRef.current = [];
    const allWinCells = Array.from(winCoordSet).map((k) => k.split(',').map(Number));
    const effectiveWinBaselineBet = Math.max(spinBet, (lineBet || currentLineBet) * 15);
    const isBigBase = baseWin >= effectiveWinBaselineBet * 15;
    const isBigTotal = finalTotalWin >= effectiveWinBaselineBet * 15;
    const shouldTriggerGuardianPowerUpSequence = Boolean(cascade && bonusCount < 3);

    const revealSpinWinTotal = (amountToDisplay, isBigHit, customFloatingText = null) => {
      if (!amountToDisplay || amountToDisplay <= 0) return;
      if (hasConfirmedJackpot) {
        // Preserve confirmed jackpot celebration overlay & receipt; surface base line win via floating text only
        setFloatingWinText(
          customFloatingText ||
            (isSC ? `+${formatCoinValue(amountToDisplay)} SC` : `+${amountToDisplay.toLocaleString()} GC`)
        );
        setFloatingWinKey((k) => k + 1);
        return;
      }
      const isPartialReturn = classifyExperienceOutcome(amountToDisplay, spinBet) === 'partial_return';
      if (isPartialReturn) {
        // Dixon et al. (2013) & Barton et al. (2017): Never disguise a partial return (< bet) as a celebratory win
        setFloatingWinText(
          isSC ? `RETURN +${formatCoinValue(amountToDisplay)} SC` : `RETURN +${amountToDisplay.toLocaleString()} GC`
        );
        setFloatingWinKey((k) => k + 1);
        setBigWinAmount(0);
        setWinSplashAmount(0);
        return;
      }
      setFloatingWinText(
        customFloatingText ||
          (isSC ? `+${formatCoinValue(amountToDisplay)} SC` : `+${amountToDisplay.toLocaleString()} GC`)
      );
      setFloatingWinKey((k) => k + 1);
      if (isBigHit) {
        setBigWinAmount(amountToDisplay);
        setWinSplashAmount(0);
      } else {
        setBigWinAmount(0);
        setWinSplashAmount(amountToDisplay);
      }
    };

    const commitAuthoritativeBalance = () => {
      if (serverBalance) applyServerBalance(serverBalance);
    };

    const baseOutcomeKind = classifyExperienceOutcome(finalTotalWin, spinBet);

    if (baseWin > 0) {
      if (!shouldTriggerGuardianPowerUpSequence) {
        commitAuthoritativeBalance();
      }
      const spinOutcome = classifySpinOutcome(finalTotalWin, spinBet);
      const isEthicalPartial = spinOutcome.isPartialReturn || spinOutcome.category === 'break_even';
      const confirmedJackpot = Boolean(s.isJackpot || s.jackpotTier);
      setLastWinCoins(baseWin);
      setWinningLines(wins);
      setWinningCells(winCoordSet);
      setWinSplashAmount(0);
      if (!hasConfirmedJackpot) {
        setBigWinAmount(0);
      }
      setFloatingWinText(null);
      const outcomeResult = hasConfirmedJackpot
        ? null
        : audioManager.rewards.playOutcome({
            wager: spinBet,
            payout: finalTotalWin,
            isJackpot: confirmedJackpot,
            jackpotTier: s.jackpotTier || null,
          });
      experienceEventManager.emit('exp:spin_outcome', {
        currency: s.currency || currencyMode,
        bet: spinBet,
        win: finalTotalWin,
        isBig: isBigTotal,
        bonusTriggered: bonusCount >= 3 || Boolean(bonusTrigger),
      });
      if (!isEthicalPartial) {
        triggerCabinetImpact(isBigBase ? 'mega' : 'win');
        if (isBigBase) {
          tactileImpact.onWinCelebration('big', { isTurbo: turboFlow });
        }
        if (!shouldTriggerGuardianPowerUpSequence) {
          triggerDualGuardianAcrobatics(isBigBase || bonusCount >= 3 ? 'bigWin' : 'standardWin', {
            showBadge: isBigBase || bonusCount >= 3,
            playAudio: false,
            intensity: isBigBase ? 1.12 : 0.96,
          });
          // Occasional synchronized unison dance on Big Wins & every 3rd win when both guardians are awakened
          if (anubisChargeRef.current >= 1 && bastetChargeRef.current >= 1) {
            unisonWinCounterRef.current += 1;
            if (isBigBase || bonusCount >= 3) {
              triggerGuardianUnisonDance('badtimes', 15000);
            } else if (unisonWinCounterRef.current % 3 === 0) {
              const unisonPool = ['street', 'badtimes', 'taichi'];
              const nextUnison = unisonPool[Math.floor(unisonWinCounterRef.current / 3) % unisonPool.length];
              triggerGuardianUnisonDance(nextUnison, 12500);
            }
          }
        }
      } else if (spinOutcome.isPartialReturn && !outcomeResult) {
        // Fallback Anti-LDW chime only if AudioManager did not already play outcomePartialReturn
        soundEngine.playPartialReturnChime?.();
      }

      if (bonusCount >= 3) {
        setGuardianAction(true);
        const leftTargets = allWinCells.filter((c) => c[0] <= 2);
        const rightTargets = allWinCells.filter((c) => c[0] >= 2);
        setGuardianStrikeEvent({
          strikes: [
            { from: 'left', type: 'lightning', targetCells: leftTargets.length > 0 ? leftTargets : allWinCells, delay: 0 },
            { from: 'right', type: 'fire', targetCells: rightTargets.length > 0 ? rightTargets : allWinCells, delay: 150 },
          ],
        });
        soundEngine.playThunderStrike();
        setTimeout(() => soundEngine.playSolarFireball(), 160);
        setTimeout(() => soundEngine.playBonusTrigger(), 450);
        setStatusMessage(`⚡ GRAND CELESTIAL STRIKE UNLEASHED! ${bonusCount} SCATTERS TRIGGER CELESTIAL SOLAR FREE SPINS!`);

        if (winRevealTimerRef.current) clearTimeout(winRevealTimerRef.current);
        winRevealTimerRef.current = setTimeout(() => {
          winRevealTimerRef.current = null;
          revealSpinWinTotal(finalTotalWin, isBigTotal);
        }, 700);
        setTimeout(() => setGuardianAction(false), 1600);
      } else if (!shouldTriggerGuardianPowerUpSequence) {
        setGuardianAction(false);
        const firstWin = wins[0];
        if (!hasConfirmedJackpot) {
          if (isEthicalPartial) {
            setStatusMessage(formatNetOutcomeLabel(spinOutcome, isSC));
          } else {
            setStatusMessage(
              `VERIFIED WIN! ${wins.length} PAYLINE${wins.length > 1 ? 'S' : ''} (${firstWin?.matchCount || 3}× ${firstWin?.symbol?.name || 'Relic'}) PAID ${
                isSC ? `${formatCoinValue(finalTotalWin)} SC` : `${finalTotalWin.toLocaleString()} GC`
              }!`
            );
          }
        }

        isGuardianSequenceActiveRef.current = true;
        setIsGuardianSequenceActive(true);
        let winRevealDone = false;
        const lineHighlightDelayMs = turboFlow ? 800 : wins.length > 1 ? 1350 : 1150;

        const finishWinHighlightAndShowSum = () => {
          if (winRevealDone) return;
          winRevealDone = true;
          if (winRevealTimerRef.current) {
            clearTimeout(winRevealTimerRef.current);
            winRevealTimerRef.current = null;
          }
          fastForwardGuardianSequenceRef.current = null;
          isGuardianSequenceActiveRef.current = false;
          setIsGuardianSequenceActive(false);
          revealSpinWinTotal(finalTotalWin, isBigTotal);

          if (isHoldingSpinRef.current && !bonusTrigger && !freeSpinsOpen && !bonusSession) {
            setTimeout(() => {
              if (isHoldingSpinRef.current && !isSpinningRef.current && !isGuardianSequenceActiveRef.current) {
                triggerSpinRef.current?.();
              }
            }, turboFlow ? 140 : 260);
          }
        };

        fastForwardGuardianSequenceRef.current = finishWinHighlightAndShowSum;
        if (winRevealTimerRef.current) clearTimeout(winRevealTimerRef.current);
        winRevealTimerRef.current = setTimeout(finishWinHighlightAndShowSum, lineHighlightDelayMs);
      }
    } else if (!shouldTriggerGuardianPowerUpSequence) {
      commitAuthoritativeBalance();
      setWinSplashAmount(0);
      // Evidence-based ethical resolution (Fiorillo 2003 / Clark 2009 / Huron ITPRA):
      // Never play a rising anticipation cue AFTER a losing spin finishes; resolve cleanly with neutral exhale.
      if (!hasConfirmedJackpot) {
        soundEngine.stopAnticipationRiser({ resolve: 'miss' });
        ambientMusicEngine.clearSuspense?.();
        audioManager.rewards.playOutcome({ wager: spinBet, payout: 0, playLossCue: false });
      }
      experienceEventManager.emit('exp:spin_outcome', {
        currency: s.currency || currencyMode,
        bet: spinBet,
        win: hasConfirmedJackpot ? (s.jackpotWin?.payout || finalTotalWin) : finalTotalWin,
        isBig: hasConfirmedJackpot,
        bonusTriggered: Boolean(bonusTrigger),
      });
      if (!hasConfirmedJackpot) {
        setStatusMessage(honestNoWinStatus());
      }
    }

    // Server-Authoritative Guardian Power-Up + Board Zap + Candy-Crush Cascade Animation
    if (shouldTriggerGuardianPowerUpSequence) {
      isGuardianSequenceActiveRef.current = true;
      setIsGuardianSequenceActive(true);
      setGuardianAction(true);
      experienceEventManager.emit('exp:guardian_strike');

      const cellsToZap = cascade.cellsToZap || [[1, 1], [2, 1], [3, 1]];
      const wasClimaxStrike = Boolean(cascade.wasClimaxStrike);
      const activeGuardianSide = cascade.guardianSide || 'left';
      const nextA = s.gameState?.anubisCharge ?? anubisChargeRef.current;
      const nextB = s.gameState?.bastetCharge ?? bastetChargeRef.current;

      let statusPrefix = '';
      if (wasClimaxStrike) {
        triggerAnubisPowerUp(4);
        triggerBastetPowerUp(4);
        statusPrefix = '⚡🔥 DUAL GUARDIANS APEX STRIKE (4/4)! ZAPPING & EXPLODING TILES FOR BONUS CASCADE!';
      } else if (activeGuardianSide === 'left') {
        triggerAnubisPowerUp(nextA);
        setNextPowerUpGuardian(s.gameState?.nextGuardian || 'bastet');
        nextPowerUpGuardianRef.current = s.gameState?.nextGuardian || 'bastet';
        statusPrefix = `⚡ LORD ANUBIS TRANSFORMS TO STAGE ${nextA}/4 & ZAPS ${cellsToZap.length} LIT TILE${cellsToZap.length > 1 ? 'S' : ''}!`;
      } else {
        triggerBastetPowerUp(nextB);
        setNextPowerUpGuardian(s.gameState?.nextGuardian || 'anubis');
        nextPowerUpGuardianRef.current = s.gameState?.nextGuardian || 'anubis';
        statusPrefix = `🌸 QUEEN BASTET TRANSFORMS TO STAGE ${nextB}/4 & ZAPS ${cellsToZap.length} LIT TILE${cellsToZap.length > 1 ? 'S' : ''}!`;
      }

      setStatusMessage(`${statusPrefix} WATCH TILES EXPLODE & CASCADE! (PRESS SPIN TO SKIP)`);

      if (activeGuardianSide === 'both') {
        setGuardianStrikeEvent({
          id: `zap_both_${Date.now()}`,
          strikes: [
            { from: 'left', type: 'lightning', targetCells: cellsToZap, delay: 0, duration: 540 },
            { from: 'right', type: 'fire', targetCells: cellsToZap, delay: 90, duration: 540 },
          ],
        });
        soundEngine.playThunderStrike?.();
        setTimeout(() => soundEngine.playSolarFireball?.(), 95);
      } else if (activeGuardianSide === 'left') {
        setGuardianStrikeEvent({
          id: `zap_left_${Date.now()}`,
          strikes: [{ from: 'left', type: 'lightning', targetCells: cellsToZap, delay: 0, duration: 520 }],
        });
        soundEngine.playThunderStrike?.();
      } else {
        setGuardianStrikeEvent({
          id: `zap_right_${Date.now()}`,
          strikes: [{ from: 'right', type: 'fire', targetCells: cellsToZap, delay: 0, duration: 520 }],
        });
        soundEngine.playSolarFireball?.();
      }

      const cascadedGrid = mapServerGridToSymbols(cascade.cascadedGrid, s.currency);
      const rowDropFromByCol = cascade.rowDropFromByCol || Array.from({ length: COLS }, () => [0, 1, 2]);
      const extraWin = Number(cascade.win || 0);
      const { wins: newCascadeWins, winCoordSet: newWinCoordSet } = mapServerWinsToUi(cascade.wins, s.currency);

      let sequenceCompleted = false;
      const finishGuardianCascadeSequence = (wasSkipped = false) => {
        if (sequenceCompleted) return;
        sequenceCompleted = true;
        fastForwardGuardianSequenceRef.current = null;
        setGuardianAction(false);
        setGuardianStrikeEvent(null);
        commitAuthoritativeBalance();

        if (wasClimaxStrike && s.gameState) {
          setAnubisCharge(s.gameState.anubisCharge ?? 0);
          anubisChargeRef.current = s.gameState.anubisCharge ?? 0;
          setBastetCharge(s.gameState.bastetCharge ?? 0);
          bastetChargeRef.current = s.gameState.bastetCharge ?? 0;
        }

        const concludeCascadeAndShowTotal = (totalToDisplay, isTotalBig, customText = null) => {
          if (winRevealTimerRef.current) {
            clearTimeout(winRevealTimerRef.current);
            winRevealTimerRef.current = null;
          }
          fastForwardGuardianSequenceRef.current = null;
          isGuardianSequenceActiveRef.current = false;
          setIsGuardianSequenceActive(false);

          if (totalToDisplay > 0) {
            revealSpinWinTotal(totalToDisplay, isTotalBig, customText);
          }
          if (baseWin <= 0) {
            experienceEventManager.emit('exp:spin_outcome', {
              currency: s.currency || currencyMode,
              bet: spinBet,
              win: finalTotalWin,
              isBig: isTotalBig,
              bonusTriggered: Boolean(bonusTrigger),
            });
          }

          if (bonusTrigger) {
            bonusLaunchTimerRef.current = setTimeout(launchBonusModal, 350);
          } else if (isHoldingSpinRef.current && !freeSpinsOpen && !bonusSession) {
            setTimeout(() => {
              if (isHoldingSpinRef.current && !isSpinningRef.current && !isGuardianSequenceActiveRef.current) {
                triggerSpinRef.current?.();
              }
            }, turboFlow ? 140 : 260);
          }
        };

        if (extraWin > 0) {
          setLastWinCoins(finalTotalWin);
          setWinningLines(newCascadeWins);
          setWinningCells(newWinCoordSet);
          triggerCabinetImpact(isBigTotal ? 'mega' : 'win');
          if (isBigTotal) {
            tactileImpact.onWinCelebration('mega', { isTurbo: turboFlow });
          }
          soundEngine.playWin(false);

          const firstCascadeWin = newCascadeWins[0];
          setStatusMessage(
            `💥 SERVER-VERIFIED CASCADE WIN! (${firstCascadeWin?.matchCount || 3}× ${
              firstCascadeWin?.symbol?.name || 'Relic'
            }) PAID +${
              isSC ? `${formatCoinValue(extraWin)} SC` : `${extraWin.toLocaleString()} GC`
            } (TOTAL: ${
              isSC ? `${formatCoinValue(finalTotalWin)} SC` : `${finalTotalWin.toLocaleString()} GC`
            })!`
          );

          const cascadeFloatText = isSC
            ? `💥 TOTAL +${formatCoinValue(finalTotalWin)} SC!`
            : `💥 TOTAL +${finalTotalWin.toLocaleString()} GC!`;

          if (wasSkipped) {
            concludeCascadeAndShowTotal(finalTotalWin, isBigTotal, cascadeFloatText);
          } else {
            let cascadeRevealDone = false;
            const finishCascadeHighlight = () => {
              if (cascadeRevealDone) return;
              cascadeRevealDone = true;
              concludeCascadeAndShowTotal(finalTotalWin, isBigTotal, cascadeFloatText);
            };
            fastForwardGuardianSequenceRef.current = finishCascadeHighlight;
            if (winRevealTimerRef.current) clearTimeout(winRevealTimerRef.current);
            winRevealTimerRef.current = setTimeout(finishCascadeHighlight, turboFlow ? 750 : 1100);
          }
        } else if (finalTotalWin > 0) {
          const firstWin = wins[0];
          setStatusMessage(
            `${statusPrefix} PAID ${
              isSC ? `${formatCoinValue(finalTotalWin)} SC` : `${finalTotalWin.toLocaleString()} GC`
            } (${firstWin?.matchCount || 3}× ${firstWin?.symbol?.name || 'Relic'})!`
          );
          concludeCascadeAndShowTotal(finalTotalWin, isBigTotal);
        } else {
          setStatusMessage(`${statusPrefix} TILES DETONATED & CASCADED — READY FOR NEXT SPIN!`);
          concludeCascadeAndShowTotal(0, false);
        }
      };

      fastForwardGuardianSequenceRef.current = () => {
        if (anubisTimerRef.current) { clearTimeout(anubisTimerRef.current); anubisTimerRef.current = null; }
        if (bastetTimerRef.current) { clearTimeout(bastetTimerRef.current); bastetTimerRef.current = null; }
        if (anubisMartialTimerRef.current) { clearTimeout(anubisMartialTimerRef.current); anubisMartialTimerRef.current = null; }
        if (bastetMartialTimerRef.current) { clearTimeout(bastetMartialTimerRef.current); bastetMartialTimerRef.current = null; }
        setAnubisPowerUp(null);
        setBastetPowerUp(null);
        setAnubisMartialMove(null);
        setBastetMartialMove(null);
        setGuardianStrikeEvent(null);
        triggerCabinetImpact('slam');
        if (phaserEngineRef.current?.fastForwardCascade) phaserEngineRef.current.fastForwardCascade();
        finishGuardianCascadeSequence(true);
      };

      if (phaserEngineRef.current?.triggerTileCascade) {
        phaserEngineRef.current.triggerTileCascade(cellsToZap, cascadedGrid, rowDropFromByCol, () => finishGuardianCascadeSequence(false));
      } else {
        setTimeout(() => finishGuardianCascadeSequence(false), 1100);
      }
    }

    // Adaptive Soundtrack: Update consecutive win streak & release final-reel suspense
    if (finalTotalWin > 0) {
      winStreakRef.current = Math.min(10, winStreakRef.current + 1);
      ambientMusicEngine.clearSuspense?.();
    } else {
      winStreakRef.current = 0;
    }
    ambientMusicEngine.setWinStreak?.(winStreakRef.current);

    // Flow State Momentum Tracking
    const nowMs = performance.now();
    const intervalSinceLastSpin = nowMs - lastSpinEndTimeRef.current;
    lastSpinEndTimeRef.current = nowMs;
    let nextStreak = 1;
    if (intervalSinceLastSpin < (turboFlow ? 3500 : 5500)) {
      nextStreak = flowStreak + 1;
      setFlowStreak(nextStreak);
      ambientMusicEngine.setFlowMomentum?.(nextStreak);
      if (nextStreak >= 3 && finalTotalWin === 0) {
        soundEngine.playFlowStreak(nextStreak);
        setStatusMessage(`⚡ FLOW MOMENTUM ACTIVE (${nextStreak}X RHYTHM CHAIN) • IN THE ZONE!`);
      }
    } else {
      setFlowStreak(1);
      ambientMusicEngine.setFlowMomentum?.(1);
    }

    if (
      isHoldingSpinRef.current &&
      !shouldTriggerGuardianPowerUpSequence &&
      !isGuardianSequenceActiveRef.current &&
      !bonusTrigger &&
      !freeSpinsOpen &&
      !bonusSession
    ) {
      setTimeout(() => {
        if (isHoldingSpinRef.current && !isSpinningRef.current && !isGuardianSequenceActiveRef.current) {
          triggerSpinRef.current?.();
        }
      }, turboFlow ? 140 : 280);
    }

    // Server VIP Level-Up Announcement
    if (s.vip?.leveledUp && finalTotalWin === 0) {
      audioManager.rewards.playAchievementUnlocked();
      const parts = [];
      if (s.vip.rewardGc > 0) parts.push(`+${s.vip.rewardGc.toLocaleString()} GC`);
      if (s.vip.rewardSc > 0) parts.push(`+$${s.vip.rewardSc.toFixed(2)} SC`);
      if (parts.length > 0) {
        setFloatingWinText(`👑 VIP LV.${s.vip.level} BONUS ${parts.join(' & ')}!`);
        setFloatingWinKey((k) => k + 1);
        setStatusMessage(`👑 VIP LEVEL ${s.vip.level} (${s.vip.tierName}) REACHED! ${parts.join(' & ')} CREDITED!`);
      }
    }

    // Record spin honestly in unified EngagementOrchestrator (Anti-LDW + Peak-Moment Pacing)
    engagementOrchestrator.recordSpinResolution({
      winAmount: finalTotalWin,
      betAmount: spinBet,
      bonusTriggered: Boolean(bonusTrigger),
      nearMiss: Boolean(nearMiss),
    });
    setOrchestratorTick((n) => n + 1);

    // Server-Issued Bonus Round Launchers (only triggered by server bonus_sessions rows).
    // When a Guardian cascade sequence is running, launchBonusModal runs cleanly after the cascade concludes
    // so main-game animations and bonus modals never overlap or flash against each other.
    if (bonusTrigger) {
      if (!shouldTriggerGuardianPowerUpSequence) {
        bonusLaunchTimerRef.current = setTimeout(launchBonusModal, 750);
      }
    } else {
      const nowTimestamp = Date.now();
      const bal = isSC ? (serverBalance?.sc ?? sweepsCoinsRef.current) : (serverBalance?.gc ?? goldCoinsRef.current);
      const isDepleted = isSC ? bal < 0.25 : bal < 25;
      const isCriticallyLow = isSC ? bal <= 0.5 : bal <= 50;
      const cooldownMs = isDepleted ? 30000 : 60000;

      if (
        (isDepleted || isCriticallyLow) &&
        nowTimestamp - lastLowBalanceOfferTimeRef.current > cooldownMs &&
        !isHoldingSpinRef.current &&
        autoPlayCountRef.current === 0
      ) {
        setTimeout(() => {
          if (
            !isSpinningRef.current &&
            !isGuardianSequenceActiveRef.current &&
            !isAnyModalOrBonusActiveRef.current &&
            bigWinAmountRef.current === 0 &&
            !isHoldingSpinRef.current
          ) {
            const liveBal = isSC ? sweepsCoinsRef.current : goldCoinsRef.current;
            if (liveBal <= (isSC ? 0.5 : 50)) {
              setLowBalanceOfferOpen(true);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }
          }
        }, 1200);
      } else {
        sessionSpinCountRef.current += 1;
        const proactiveReason =
          isSC && !entertainmentOnly && geoStatus?.scAllowed !== false && bal >= 34 && bal < 50
            ? 'cashout_bridge'
            : 'hot_streak';
        const offerGate = engagementOrchestrator.canShowProactiveOffer(proactiveReason, {
          isSpinning: isSpinningRef.current,
          isHoldingSpin: isHoldingSpinRef.current,
          autoPlayActive: autoPlayCountRef.current > 0,
          anyModalOpen: isAnyModalOrBonusActiveRef.current,
          flowStreak,
          nowMs: nowTimestamp,
        });
        if (
          !hasShownHotStreakPromoRef.current &&
          offerGate.allowed &&
          sessionSpinCountRef.current >= 14 &&
          nowTimestamp - lastLowBalanceOfferTimeRef.current > 60000
        ) {
          hasShownHotStreakPromoRef.current = true;
          engagementOrchestrator.markProactiveOfferShown(nowTimestamp);
          setTimeout(() => {
            if (
              !isSpinningRef.current &&
              !isGuardianSequenceActiveRef.current &&
              !isAnyModalOrBonusActiveRef.current &&
              bigWinAmountRef.current === 0 &&
              !isHoldingSpinRef.current
            ) {
              setVipPromoAdReason(proactiveReason);
              setVipPromoAdOpen(true);
            }
          }, 1400);
        }
      }
    }
  }, [
    applyServerBalance,
    currentLineBet,
    turboFlow,
    flowStreak,
    entertainmentOnly,
    geoStatus,
    freeSpinsOpen,
    bonusSession,
    triggerAnubisPowerUp,
    triggerBastetPowerUp,
    triggerCabinetImpact,
  ]);

  const handleEnterBonusFromCollector = () => {
    setCollectorCelebrationOpen(false);
    if (!pendingBonusTrigger?.sessionId) return;
    setBonusSession({
      sessionId: pendingBonusTrigger.sessionId,
      currency: pendingBonusTrigger.currency || currencyMode,
      bet: pendingBonusTrigger.bet || currentBet,
      triggerReason: pendingBonusTrigger.triggerReason || BONUS_CONFIG.meterTriggerName,
      initialPicks: pendingBonusTrigger.initialPicks || 5,
      wheelSpins: pendingBonusTrigger.wheelSpins || 3,
      startingMultiplier: pendingBonusTrigger.startingMultiplier || 1,
      scatterWinCoins: 0,
      defaultGame: pendingBonusTrigger.defaultGame || 'doors',
    });
  };

  const handleCollectorClick = () => {
    if (isSpinning) return;
    if (pendingBonusTrigger?.type === 'bonus_chamber') {
      if (pendingBonusTrigger.defaultGame && pendingBonusTrigger.defaultGame !== 'doors') {
        setBonusSession({
          sessionId: pendingBonusTrigger.sessionId,
          currency: pendingBonusTrigger.currency || currencyMode,
          bet: pendingBonusTrigger.bet || currentBet,
          triggerReason: pendingBonusTrigger.triggerReason || BONUS_CONFIG.meterTriggerName,
          initialPicks: pendingBonusTrigger.initialPicks || 3,
          wheelSpins: pendingBonusTrigger.wheelSpins || 1,
          flightsCount: pendingBonusTrigger.flightsCount || 1,
          startingMultiplier: pendingBonusTrigger.startingMultiplier || 1,
          scatterWinCoins: 0,
          defaultGame: pendingBonusTrigger.defaultGame,
        });
      } else {
        setCollectorCelebrationOpen(true);
      }
    } else if (pendingBonusTrigger?.type === 'celestial_overload') {
      setCelestialSessionId(pendingBonusTrigger.sessionId);
      setCelestialBonusBet(pendingBonusTrigger.bet || currentBet || 15);
      setCelestialBonusOpen(true);
    } else if (pendingBonusTrigger?.type === 'free_spins' || pendingBonusTrigger?.type === 'blacklight_turbo') {
      const isBl = pendingBonusTrigger.type === 'blacklight_turbo';
      setFreeSpinsSessionId(pendingBonusTrigger.sessionId);
      setFreeSpinsMode(isBl ? 'blacklight_turbo' : 'free_spins');
      setFreeSpinsCount(pendingBonusTrigger.initialSpins || (isBl ? 5 : 10));
      setBlacklightModeActive(isBl);
      setFreeSpinsOpen(true);
    } else if (pendingBonusTrigger?.type === 'guardian_climax') {
      setGuardianBonusCelebrationOpen(true);
    } else {
      setStatusMessage(
        `⚡ ROYAL CHAKRA COLLECTOR: ${bonusMeter}/${BONUS_METER_GOAL} PIPS — SPIN TO CHARGE OR LAND REEL BONUS COMBINATIONS!`
      );
    }
  };

  const handleCompleteBonus = (payload) => {
    const totalBonusCoins = typeof payload === 'object' && payload !== null ? Number(payload.totalWin || 0) : 0;
    const srvBalance = typeof payload === 'object' && payload !== null ? payload.balance : null;
    if (payload?.missions) missionsRecordSpinRef.current?.(payload.missions);
    if (srvBalance) applyServerBalance(srvBalance);
    else syncFromServer();

    setBonusSession(null);
    setPendingBonusTrigger(null);
    bonusLaunchPendingRef.current = false;

    if (payload?.error) {
      setStatusMessage(payload.error);
      return;
    }

    const isSC = (payload?.currency || currencyMode) === 'SC';
    const bigWinThreshold = Math.max(currentBet, currentLineBet * 15) * 15;
    const cleanWon = isSC ? Number(totalBonusCoins.toFixed(2)) : Math.round(totalBonusCoins);
    setLastWinCoins(cleanWon);

    if (cleanWon > 0) {
      if (cleanWon >= bigWinThreshold) {
        setBigWinAmount(cleanWon);
        setWinSplashAmount(0);
      } else {
        setBigWinAmount(0);
        setWinSplashAmount(cleanWon);
      }
      setStatusMessage(
        isSC
          ? `3D BONUS COMPLETED! SERVER LEDGER CREDITED +${cleanWon.toFixed(2)} SC!`
          : `3D BONUS COMPLETED! SERVER LEDGER CREDITED +${cleanWon.toLocaleString()} GOLD COINS!`
      );
    }
  };

  const handleCompleteFreeSpins = (payload) => {
    setFreeSpinsOpen(false);
    setFreeSpinsSessionId(null);
    setFreeSpinsMode('free_spins');
    setBlacklightModeActive(false);
    setPendingBonusTrigger(null);
    bonusLaunchPendingRef.current = false;

    const totalBonusWon = typeof payload === 'object' && payload !== null ? Number(payload.totalWin || 0) : 0;
    const srvBalance = typeof payload === 'object' && payload !== null ? payload.balance : null;
    if (srvBalance) applyServerBalance(srvBalance);
    else syncFromServer();

    if (payload?.error) {
      setStatusMessage(payload.error);
      return;
    }

    const isSC = (payload?.currency || currencyMode) === 'SC';
    const bigWinThreshold = Math.max(currentBet, currentLineBet * 15) * 15;
    const cleanWon = isSC ? Number(totalBonusWon.toFixed(2)) : Math.round(totalBonusWon);

    if (cleanWon > 0) {
      setLastWinCoins(cleanWon);
      if (cleanWon >= bigWinThreshold) {
        setBigWinAmount(cleanWon);
        setWinSplashAmount(0);
      } else {
        setBigWinAmount(0);
        setWinSplashAmount(cleanWon);
      }
      setStatusMessage(
        `CELESTIAL FREE SPINS COMPLETED! SERVER LEDGER CREDITED +${
          isSC ? `${cleanWon.toFixed(2)} SC` : `${cleanWon.toLocaleString()} GC`
        }!`
      );
    }
  };

  const handlePurchaseSuccess = (data) => {
    const addedGC = Math.max(0, Math.round(Number(data?.goldCoins ?? data?.goldCoinsAdded ?? 0)));
    const creditedSC = Math.max(0, Number(data?.sweepsCoins ?? data?.freeSweepsCoins ?? 0));

    // Re-hydrate authoritative balances straight from the server SQLite ledger
    syncFromServer();

    setLowBalanceOfferOpen(false);
    setSelectedStorePackage(null);
    setPaymentReturnIntentId(null);
    lastLowBalanceOfferTimeRef.current = Date.now();

    if (addedGC > 0) {
      soundEngine.playWin(true);
      setFloatingWinText(
        creditedSC > 0
          ? `+${addedGC.toLocaleString()} GC & +${Number.isInteger(creditedSC) ? creditedSC : creditedSC.toFixed(2)} SC!`
          : `+${addedGC.toLocaleString()} GC!`
      );
      setFloatingWinKey((k) => k + 1);
      triggerCabinetImpact('win');
      setStatusMessage(
        creditedSC > 0
          ? 'PAYMENT VERIFIED! +' + addedGC.toLocaleString() + ' GC & +' + creditedSC.toFixed(2) + ' SC credited in your server ledger.'
          : 'PAYMENT VERIFIED! +' + addedGC.toLocaleString() + ' Gold Coins credited in your server ledger.'
      );
    }
  };

  const handleRedeemSuccess = (amountSC) => {
    syncFromServer();
    soundEngine.playWin(false);
    setStatusMessage(
      `PRIZE REDEMPTION SUBMITTED! $${Number(amountSC || 0).toFixed(2)} SC RESERVED IN YOUR SERVER LEDGER.`
    );
  };

  // Clean payment-return query params and handle Stripe / crypto on-ramp / off-ramp redirects.
  // SECURITY: balances are NEVER credited from URL params — orders settle strictly
  // via signed webhook / server verification while CashierModal polls order status.
  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const isStripeReturn = params.get('stripe_return') === '1';
      const returnedIntentId = params.get('intent_id');
      const onRampOrder = params.get('onramp_order');
      const offRampOrder = params.get('offramp_order');
      if (isStripeReturn && returnedIntentId) {
        setPaymentReturnIntentId(returnedIntentId);
        setPaymentModalTab('store');
        setPaymentModalOpen(true);
      } else if (onRampOrder || offRampOrder) {
        setPaymentModalTab(offRampOrder ? 'wallet' : 'store');
        setPaymentModalOpen(true);
      }
      if (
        isStripeReturn ||
        onRampOrder ||
        offRampOrder ||
        returnedIntentId ||
        params.get('payment_intent') ||
        params.get('payment_intent_client_secret') ||
        params.get('redirect_status') ||
        params.get('payment_success') ||
        params.get('payment_cancelled') ||
        params.get('session_id') ||
        params.get('pkg')
      ) {
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
      localStorage.removeItem('dc_pending_purchase_pkg');
      localStorage.removeItem('dc_pending_purchase_custom_pkg');
      localStorage.removeItem('dc_pending_purchase_time');
    } catch {}
  }, []);

  const triggerSpin = useCallback(
    async (_ignoredForcedMode = null, overrideBet = null) => {
      // PRELOAD GUARD: Player cannot spin until 100% of game assets are pre-cached
      if (!isAssetsLoaded) {
        setStatusMessage('PRE-CACHING 3D RELICS & ASSETS... PLEASE WAIT.');
        return;
      }

      // GUARDIAN POWER-UP / ZAP / CASCADE SPIN LOCK & FAST-FORWARD
      if (isGuardianSequenceActiveRef.current) {
        if (fastForwardGuardianSequenceRef.current) {
          fastForwardGuardianSequenceRef.current();
        } else {
          isGuardianSequenceActiveRef.current = false;
          setIsGuardianSequenceActive(false);
        }
        return;
      }

      // QUICK STOP / SLAM STOP: If reels are already spinning, immediately land on the server grid.
      // Self-heal if isSpinningRef ever drifted out of sync while PhaserReelEngine is already IDLE.
      if (isSpinningRef.current) {
        const didStop = phaserEngineRef.current?.instantStop?.();
        if (didStop) {
          ambientMusicEngine.clearSuspense?.();
          triggerCabinetImpact('slam');
          return;
        }
        isSpinningRef.current = false;
        setIsSpinning(false);
      }
      if (
        bonusLaunchPendingRef.current &&
        bonusLaunchPendingAtRef.current > 0 &&
        Date.now() - bonusLaunchPendingAtRef.current > 4000
      ) {
        bonusLaunchPendingRef.current = false;
        bonusLaunchPendingAtRef.current = 0;
      }
      if (
        bonusSession ||
        freeSpinsOpen ||
        celestialBonusOpen ||
        guardianBonusCelebrationOpen ||
        collectorCelebrationOpen ||
        bonusLaunchPendingRef.current
      ) {
        return;
      }
      if (isSpinRequestInFlightRef.current) {
        if (spinRequestStartedAtRef.current > 0 && Date.now() - spinRequestStartedAtRef.current > 18000) {
          isSpinRequestInFlightRef.current = false;
          spinRequestStartedAtRef.current = 0;
          isSpinningRef.current = false;
          setIsSpinning(false);
          phaserEngineRef.current?.abortPendingSpin?.();
        } else {
          phaserEngineRef.current?.instantStop?.();
          return;
        }
      }

      // SERVER-AUTHORITATIVE AUTH GATE: Spins always execute on the backend against an authenticated account
      if (!api.hasSession() || !currentUser) {
        setAutoPlayCount(0);
        isHoldingSpinRef.current = false;
        setAuthModalReason('spin_required');
        setAuthModalOpen(true);
        setStatusMessage('SIGN IN OR CREATE A FREE ACCOUNT TO SPIN WITH YOUR SERVER-VERIFIED WALLET!');
        return;
      }

      let effectiveCurrency = currencyMode;
      if (effectiveCurrency === 'SC' && (entertainmentOnly || !scPlayEnabled)) {
        setCurrencyMode('GC');
        effectiveCurrency = 'GC';
        setStatusMessage('PLAYING WITH SOCIAL GOLD COINS (GC) — SWEEPS COIN PLAY IS NOT ENABLED YET.');
      } else if (effectiveCurrency === 'SC' && geoStatus?.scAllowed === false) {
        setCurrencyMode('GC');
        effectiveCurrency = 'GC';
        setStatusMessage(
          geoStatus?.message ||
            'SWEEPS COINS UNAVAILABLE IN THIS LOCATION — PLAYING GOLD COINS (GC) SOCIAL MODE.'
        );
      }
      const isSC = effectiveCurrency === 'SC';
      const liveSC = sweepsCoinsRef.current ?? sweepsCoins;
      const liveGC = goldCoinsRef.current ?? goldCoins;

      let activeLineBet = isSC ? lineBetSC : lineBetGC;
      let activeLinesCount = selectedLines;
      let activeSpinBet = overrideBet != null ? overrideBet : (isSC ? totalBetSC : totalBetGC);
      if (overrideBet != null && activeLinesCount > 0) {
        const tiers = isSC ? LINE_BET_TIERS_SC : LINE_BET_TIERS_GC;
        const candidateLine = isSC ? Number((overrideBet / activeLinesCount).toFixed(2)) : Math.round(overrideBet / activeLinesCount);
        if (tiers.includes(candidateLine)) activeLineBet = candidateLine;
      }

      // Smart local bet-tier fit before requesting server spin (server strictly re-validates balance & tiers)
      if (isSC) {
        const minSCBet = LINE_BET_TIERS_SC[0];
        if (liveSC < activeSpinBet) {
          if (liveSC >= minSCBet) {
            let fitIdx = lineBetIndexSC;
            while (fitIdx > 0 && Number((LINE_BET_TIERS_SC[fitIdx] * activeLinesCount).toFixed(2)) > liveSC) fitIdx--;
            if (Number((LINE_BET_TIERS_SC[fitIdx] * activeLinesCount).toFixed(2)) <= liveSC) {
              setLineBetIndexSC(fitIdx);
              activeLineBet = LINE_BET_TIERS_SC[fitIdx];
              activeSpinBet = Number((activeLineBet * activeLinesCount).toFixed(2));
            } else {
              let fitLinesIdx = LINE_OPTIONS.length - 1;
              while (fitLinesIdx > 0 && Number((LINE_BET_TIERS_SC[0] * LINE_OPTIONS[fitLinesIdx]).toFixed(2)) > liveSC) fitLinesIdx--;
              setSelectedLines(LINE_OPTIONS[fitLinesIdx]);
              setLineBetIndexSC(0);
              activeLinesCount = LINE_OPTIONS[fitLinesIdx];
              activeLineBet = LINE_BET_TIERS_SC[0];
              activeSpinBet = Number((activeLineBet * activeLinesCount).toFixed(2));
            }
          } else {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            soundEngine.playButtonClick(420);
            setStatusMessage('OUT OF SWEEPS COINS! REFILL IN STORE OR SWITCH TO GOLD COINS.');
            setLowBalanceOfferOpen(true);
            lastLowBalanceOfferTimeRef.current = Date.now();
            return;
          }
        }
      } else {
        const minGCBet = LINE_BET_TIERS_GC[0];
        if (liveGC < activeSpinBet) {
          if (liveGC >= minGCBet) {
            let fitIdx = lineBetIndexGC;
            while (fitIdx > 0 && Math.round(LINE_BET_TIERS_GC[fitIdx] * activeLinesCount) > liveGC) fitIdx--;
            if (Math.round(LINE_BET_TIERS_GC[fitIdx] * activeLinesCount) <= liveGC) {
              setLineBetIndexGC(fitIdx);
              activeLineBet = LINE_BET_TIERS_GC[fitIdx];
              activeSpinBet = Math.round(activeLineBet * activeLinesCount);
            } else {
              let fitLinesIdx = LINE_OPTIONS.length - 1;
              while (fitLinesIdx > 0 && Math.round(LINE_BET_TIERS_GC[0] * LINE_OPTIONS[fitLinesIdx]) > liveGC) fitLinesIdx--;
              setSelectedLines(LINE_OPTIONS[fitLinesIdx]);
              setLineBetIndexGC(0);
              activeLinesCount = LINE_OPTIONS[fitLinesIdx];
              activeLineBet = LINE_BET_TIERS_GC[0];
              activeSpinBet = Math.round(activeLineBet * activeLinesCount);
            }
          } else {
            // Auto-claim Last-50 Bonus Boost if player is at <= 50 GC before blocking spin!
            if (liveGC <= 50) {
              const boosted = await handleClaimLast50Boost();
              if (boosted) {
                triggerDualGuardianAcrobatics('bigWin', { showBadge: true, playAudio: false, intensity: 1.1 });
                return;
              }
            }
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            soundEngine.playButtonClick(420);
            setStatusMessage('OUT OF GOLD COINS! CLAIM YOUR DAILY FREE COINS OR REFILL IN THE STORE.');
            setLowBalanceOfferOpen(true);
            lastLowBalanceOfferTimeRef.current = Date.now();
            return;
          }
        }
      }

      if (winRevealTimerRef.current) {
        clearTimeout(winRevealTimerRef.current);
        winRevealTimerRef.current = null;
      }

      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `sp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      isSpinRequestInFlightRef.current = true;
      spinRequestStartedAtRef.current = Date.now();
      setStatusMessage('VERIFYING SPIN WITH SERVER LEDGER...');

      // Zero dead-input window: press click, haptic, and reel pull-back start immediately.
      // Authoritative symbols still arrive only from the server ledger.
      audioManager.unlock();
      audioManager.spin.onSpinPressed();
      tactileImpact.onSpinStart();
      experienceEventManager.emit('exp:spin_start', { currency: effectiveCurrency, bet: activeSpinBet });
      isSpinningRef.current = true;
      setIsSpinning(true);
      phaserEngineRef.current?.beginPendingSpin?.(turboFlow);

      let spin;
      try {
        const res = await api.spin(
          {
            currency: effectiveCurrency,
            lines: activeLinesCount,
            lineBet: activeLineBet,
            clientSeed: getActiveClientSeed(),
          },
          idempotencyKey
        );
        spin = res?.spin;
        if (!spin || !Array.isArray(spin.grid)) {
          throw new Error('Invalid spin response from server.');
        }
      } catch (err) {
        isSpinRequestInFlightRef.current = false;
        spinRequestStartedAtRef.current = 0;
        isSpinningRef.current = false;
        setIsSpinning(false);
        phaserEngineRef.current?.abortPendingSpin?.();
        audioManager.spin.stopAll();
        if (err instanceof ApiError) {
          if (err.code === 'INSUFFICIENT_FUNDS' || err.status === 402) {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            syncFromServer();
            setLowBalanceOfferOpen(true);
            lastLowBalanceOfferTimeRef.current = Date.now();
            const msg = err.message || 'Insufficient balance in your server wallet.';
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else if (err.status === 401 || err.code === 'AUTH_REQUIRED') {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            syncFromServer();
            setAuthModalReason('spin_required');
            setAuthModalOpen(true);
            const msg = 'Your session expired. Please sign in again.';
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else if (err.code === 'SC_PLAY_DISABLED') {
            setAutoPlayCount(0);
            setScPlayEnabled(false);
            setCurrencyMode('GC');
            const msg = err.message || 'Sweeps Coin play is not enabled yet. Switched to Gold Coins.';
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else if (err.code === 'RESTRICTED_JURISDICTION') {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            setCurrencyMode('GC');
            setGeoStatus((prev) => ({
              ...(prev || {}),
              scAllowed: false,
              blocked: true,
              message: err.message || prev?.message || 'Sweeps Coin mode is restricted in your location. Switched to Gold Coins (GC).',
            }));
            const msg = `🛡️ ${err.message || 'Sweeps Coin mode is restricted here. Switched to Gold Coins (GC).'}`;
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else if (err.code === 'SELF_EXCLUDED' || err.code === 'ACCOUNT_RESTRICTED') {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            const msg = `🛡️ ${err.message}`;
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else if (err.code === 'TOO_FAST' || err.code === 'RATE_LIMITED') {
            const msg = 'Please wait a moment before spinning again.';
            setStatusMessage(msg);
            showSpinAlert(msg);
          } else {
            setAutoPlayCount(0);
            isHoldingSpinRef.current = false;
            const msg = err.message || 'Unable to complete spin. Please retry.';
            setStatusMessage(msg);
            showSpinAlert(msg);
          }
        } else {
          setAutoPlayCount(0);
          isHoldingSpinRef.current = false;
          const msg = 'Cannot reach game server — please check your connection.';
          setStatusMessage(msg);
          showSpinAlert(msg);
        }
        return;
      } finally {
        isSpinRequestInFlightRef.current = false;
        spinRequestStartedAtRef.current = 0;
      }

      // Visually reflect bet deduction while reels spin; exact server balance is committed upon landing
      if (spin.balance) {
        if (isSC) {
          const preWinSc = Math.max(0, Number(((spin.balance.sc ?? 0) - (spin.win ?? 0)).toFixed(2)));
          setSweepsCoins(preWinSc);
          sweepsCoinsRef.current = preWinSc;
        } else {
          const preWinGc = Math.max(0, Math.round((spin.balance.gc ?? 0) - (spin.win ?? 0)));
          setGoldCoins(preWinGc);
          goldCoinsRef.current = preWinGc;
        }
      }

      const nextGrid = mapServerGridToSymbols(spin.grid, spin.currency);
      const nextExpanded = Array.isArray(spin.expandedCols) ? spin.expandedCols : [false, false, false, false, false];
      const activeLevel = Math.max(1, Math.round(isSC ? spin.bet / 0.15 : spin.bet / 15));

      setLastWinCoins(0);
      setWinSplashAmount(0);
      setFloatingWinText(null);
      setSpinId((sId) => sId + 1);
      setWinningLines((prev) => (prev.length === 0 ? prev : EMPTY_WIN_LINES));
      setWinningCells((prev) => (prev.size === 0 ? prev : EMPTY_WIN_CELLS));
      setLinesPreviewTrigger(0);
      setBigWinAmount(0);
      setGuardianStrikeEvent(null);
      spinIlluminatedCellsRef.current = [];
      landedSymbolsByColRef.current = [null, null, null, null, null];
      isSpinningRef.current = true;
      setIsSpinning(true);
      setStatusMessage(THEME_COPY.spinningTicker);
      setSpinAlertToast(null);
      ambientMusicEngine.clearSuspense?.();

      try {
        // Occasional crisp spin-start martial flourish (only for awakened Stage 1+ guardians!)
        if (!turboFlow && Math.random() < 0.45) {
          const spinSide = spinAcroTurnRef.current;
          spinAcroTurnRef.current = spinSide === 'left' ? 'right' : 'left';
          const sideStage = spinSide === 'left' ? anubisChargeRef.current : bastetChargeRef.current;
          if (sideStage >= 1) {
            const chosenSpinMove = guardianAcrobatics.pickNextMove(spinSide, sideStage);
            triggerGuardianAcrobatics(spinSide, chosenSpinMove, {
              showBadge: true,
              playAudio: false,
              intensity: 0.96,
            });
          }
        }
      } catch (fxErr) {
        console.warn('[triggerSpin] Non-fatal spin FX error:', fxErr);
      }

      pendingSpinRef.current = {
        serverSpin: spin,
        nextGrid,
        nextExpanded,
        activeLevel,
        spinBet: spin.bet,
        lineBet: spin.lineBet,
        linesCount: spin.lines,
      };

      setSpinTrigger({
        id: Date.now() + Math.random(),
        targetGrid: nextGrid,
        targetExpanded: nextExpanded,
        isTurbo: turboFlow,
        spinMeta: {
          anubisCharge: anubisChargeRef.current,
          bastetCharge: bastetChargeRef.current,
          bonusMeter,
          bonusMeterTarget: BONUS_CONFIG?.meterTarget || 36,
          relicsNearSet: Boolean(momentumMetaRef.current?.relicsNearSet),
          missionNearComplete: Boolean(momentumMetaRef.current?.missionNearComplete),
        },
      });
    },
    [
      bonusSession,
      bonusMeter,
      freeSpinsOpen,
      celestialBonusOpen,
      goldCoins,
      sweepsCoins,
      currencyMode,
      entertainmentOnly,
      scPlayEnabled,
      selectedLines,
      lineBetIndexSC,
      lineBetIndexGC,
      lineBetSC,
      lineBetGC,
      totalBetSC,
      totalBetGC,
      currentUser,
      turboFlow,
      isAssetsLoaded,
      syncFromServer,
      triggerCabinetImpact,
      showSpinAlert,
    ]
  );

  triggerSpinRef.current = triggerSpin;

  // --------------------------------------------------------------------------
  // Tap-to-Spin Engine: Allows players on mobile (and desktop) to tap anywhere
  // on the reels / symbols to trigger spin, slam-stop, or hold for continuous flow.
  // --------------------------------------------------------------------------
  const lastReelTapTimeRef = useRef(0);
  const reelTouchStartRef = useRef(null);

  const handleReelPointerDown = useCallback((e) => {
    // Only accept primary touch or left-click
    if (e.button !== undefined && e.button !== 0) return;
    isHoldingSpinRef.current = true;
    reelTouchStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
    };
  }, []);

  const handleReelPointerUp = useCallback((e) => {
    isHoldingSpinRef.current = false;
    if (!reelTouchStartRef.current) return;
    const dx = Math.abs(e.clientX - reelTouchStartRef.current.x);
    const dy = Math.abs(e.clientY - reelTouchStartRef.current.y);
    const dt = Date.now() - reelTouchStartRef.current.time;
    reelTouchStartRef.current = null;

    // Detect quick intentional tap (held < 450ms and moved < 35px)
    if (dt < 450 && dx < 35 && dy < 35) {
      const now = Date.now();
      if (now - lastReelTapTimeRef.current > 200) {
        lastReelTapTimeRef.current = now;
        if (bigWinAmount > 0) setBigWinAmount(0);
        if (winSplashAmount > 0) setWinSplashAmount(0);
        triggerSpin();
      }
    }
  }, [bigWinAmount, winSplashAmount, triggerSpin]);

  const handleReelPointerCancel = useCallback(() => {
    isHoldingSpinRef.current = false;
    reelTouchStartRef.current = null;
  }, []);

  const handleReelClick = useCallback(() => {
    const now = Date.now();
    // Guard against duplicate trigger if pointerup already handled this tap
    if (now - lastReelTapTimeRef.current > 200) {
      lastReelTapTimeRef.current = now;
      if (bigWinAmount > 0) setBigWinAmount(0);
      if (winSplashAmount > 0) setWinSplashAmount(0);
      triggerSpin();
    }
  }, [bigWinAmount, winSplashAmount, triggerSpin]);

  // Autoplay handler (waits for Guardian power-up & cascade animations to complete before spinning)
  useEffect(() => {
    if (
      autoPlayCount > 0 &&
      !isSpinning &&
      !isGuardianSequenceActive &&
      bigWinAmount === 0 &&
      !bonusSession &&
      !freeSpinsOpen &&
      isAssetsLoaded
    ) {
      const timer = setTimeout(() => {
        if (!isGuardianSequenceActiveRef.current && !isSpinningRef.current) {
          setAutoPlayCount((prev) => Math.max(0, prev - 1));
          triggerSpin();
        }
      }, turboFlow ? 450 : 900);
      return () => clearTimeout(timer);
    }
  }, [
    autoPlayCount,
    isSpinning,
    isGuardianSequenceActive,
    bigWinAmount,
    bonusSession,
    freeSpinsOpen,
    triggerSpin,
    turboFlow,
    isAssetsLoaded,
  ]);

  const cashoutGoalSC = Number(SWEEPSTAKES_CONFIG?.minRedemptionSC || 50);
  const isCashoutEligibleNow = Boolean(currentUser) && redeemableSweepsCoins >= cashoutGoalSC;
  const isCashoutBusyLocked = Boolean(
    isSpinning || bonusSession || freeSpinsOpen || celestialBonusOpen
  );

  const handleCashoutClick = useCallback(() => {
    if (isCashoutBusyLocked) return;
    soundEngine.playButtonClick(800);
    experienceEventManager.emit('exp:ui_tap');
    setRewardsHubOpen(false);
    setMobileMenuOpen(false);
    if (currentUser && redeemableSweepsCoins >= cashoutGoalSC) {
      setPaymentModalTab('redeem');
      setPaymentModalOpen(true);
    } else {
      setCashoutEligibilityOpen(true);
    }
  }, [isCashoutBusyLocked, currentUser, redeemableSweepsCoins, cashoutGoalSC]);

  // Global Android / Browser Back Navigation stack:
  // Steps back one screen/modal at a time; at the root screen asks before exiting.
  useEffect(() => {
    return initBackNavigationListeners();
  }, []);

  useEffect(() => {
    const unregExitConfirm = registerBackHandler('app-exit-confirm', 85, () => {
      if (exitConfirmOpen) {
        setExitConfirmOpen(false);
        return true;
      }
      return false;
    });
    const unregCashoutElig = registerBackHandler('app-cashout-eligibility', 80, () => {
      if (cashoutEligibilityOpen) {
        setCashoutEligibilityOpen(false);
        return true;
      }
      return false;
    });
    const unregModals = registerBackHandler('app-modals', 65, () => {
      if (authModalOpen) { setAuthModalOpen(false); return true; }
      if (coinGuideOpen) { setCoinGuideOpen(false); return true; }
      if (paytableOpen) { setPaytableOpen(false); return true; }
      if (missionsModalOpen) { setMissionsModalOpen(false); return true; }
      if (relicAlbumOpen) { setRelicAlbumOpen(false); return true; }
      if (solarCupOpen) { setSolarCupOpen(false); return true; }
      if (streakCalendarOpen) { setStreakCalendarOpen(false); return true; }
      if (destinationHubOpen) { setDestinationHubOpen(false); return true; }
      if (onboardingModalOpen) { setOnboardingModalOpen(false); return true; }
      if (audioSettingsOpen) { setAudioSettingsOpen(false); return true; }
      if (keyboardShortcutsOpen) { setKeyboardShortcutsOpen(false); return true; }
      if (experienceModalOpen) { setExperienceModalOpen(false); return true; }
      if (responsibleGamingOpen) { setResponsibleGamingOpen(false); return true; }
      if (legalModalOpen) { setLegalModalOpen(false); return true; }
      if (lowBalanceOfferOpen) { setLowBalanceOfferOpen(false); return true; }
      if (vipPromoAdOpen) { setVipPromoAdOpen(false); return true; }
      if (adminCenterOpen) { setAdminCenterOpen(false); return true; }
      if (collectorCelebrationOpen) { setCollectorCelebrationOpen(false); return true; }
      if (guardianBonusCelebrationOpen) { setGuardianBonusCelebrationOpen(false); return true; }
      return false;
    });
    const unregDrawers = registerBackHandler('app-drawers', 40, () => {
      if (mobileMenuOpen) { setMobileMenuOpen(false); return true; }
      if (rewardsHubOpen) { setRewardsHubOpen(false); return true; }
      if (devBonusInspectorOpen) { setDevBonusInspectorOpen(false); return true; }
      return false;
    });
    const unregRootExit = registerBackHandler('app-root-exit', 20, () => {
      setExitConfirmOpen(true);
      return true;
    });
    return () => {
      unregExitConfirm();
      unregCashoutElig();
      unregModals();
      unregDrawers();
      unregRootExit();
    };
  }, [
    exitConfirmOpen,
    cashoutEligibilityOpen,
    authModalOpen,
    coinGuideOpen,
    paytableOpen,
    missionsModalOpen,
    relicAlbumOpen,
    solarCupOpen,
    streakCalendarOpen,
    destinationHubOpen,
    onboardingModalOpen,
    audioSettingsOpen,
    keyboardShortcutsOpen,
    experienceModalOpen,
    responsibleGamingOpen,
    legalModalOpen,
    lowBalanceOfferOpen,
    vipPromoAdOpen,
    adminCenterOpen,
    collectorCelebrationOpen,
    guardianBonusCelebrationOpen,
    mobileMenuOpen,
    rewardsHubOpen,
    devBonusInspectorOpen,
  ]);

  // Desktop & Adaptive Keyboard Shortcuts (Space, Bet Up/Down, Lines Left/Right, Mute, Fullscreen, Paytable, Bonus, Navigation, Shortcut Helper, Escape)
  useEffect(() => {
    const onKeyDown = (e) => {
      // Do not intercept if user is typing in an input, textarea, select, or contentEditable field
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) ||
        e.target?.isContentEditable
      ) {
        return;
      }

      // Escape: Dismiss temporary UI (modals, drawers, overlays)
      if (e.code === 'Escape') {
        if (e.repeat) return;
        if (exitConfirmOpen) {
          setExitConfirmOpen(false);
          return;
        }
        if (cashoutEligibilityOpen) {
          setCashoutEligibilityOpen(false);
          return;
        }
        if (keyboardShortcutsOpen) {
          setKeyboardShortcutsOpen(false);
          return;
        }
        if (bigWinAmount > 0) setBigWinAmount(0);
        if (winSplashAmount > 0) setWinSplashAmount(0);
        if (paytableOpen) setPaytableOpen(false);
        if (paymentModalOpen) setPaymentModalOpen(false);
        if (adminCenterOpen) setAdminCenterOpen(false);
        if (authModalOpen) setAuthModalOpen(false);
        if (lowBalanceOfferOpen) setLowBalanceOfferOpen(false);
        if (vipPromoAdOpen) setVipPromoAdOpen(false);
        if (responsibleGamingOpen) setResponsibleGamingOpen(false);
        if (experienceModalOpen) setExperienceModalOpen(false);
        if (missionsModalOpen) setMissionsModalOpen(false);
        if (relicAlbumOpen) setRelicAlbumOpen(false);
        if (solarCupOpen) setSolarCupOpen(false);
        if (streakCalendarOpen) setStreakCalendarOpen(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
        return;
      }

      // Keyboard Shortcut Helper: ? (Shift+Slash) or Ctrl+Slash
      if (
        (e.code === 'Slash' && (e.shiftKey || e.ctrlKey || e.metaKey)) ||
        e.key === '?'
      ) {
        e.preventDefault();
        if (e.repeat) return;
        soundEngine.playButtonClick(680);
        setKeyboardShortcutsOpen((prev) => !prev);
        return;
      }

      // Operator Admin Payout Center: Ctrl+Shift+A
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyA') {
        e.preventDefault();
        if (e.repeat) return;
        soundEngine.playButtonClick(520);
        setAdminCenterOpen((prev) => !prev);
        return;
      }

      // Ctrl+1 to Ctrl+4: Switch top-level navigation destinations
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !showSplash) {
        if (e.code === 'Digit1') {
          e.preventDefault();
          if (e.repeat) return;
          setPaymentModalTab('store');
          setPaymentModalOpen(true);
          return;
        }
        if (e.code === 'Digit2') {
          e.preventDefault();
          if (e.repeat) return;
          handleCashoutClick();
          return;
        }
        if (e.code === 'Digit3') {
          e.preventDefault();
          if (e.repeat) return;
          setPaymentModalTab('history');
          setPaymentModalOpen(true);
          return;
        }
        if (e.code === 'Digit4') {
          e.preventDefault();
          if (e.repeat) return;
          setPaytableOpen((prev) => !prev);
          return;
        }
      }

      // Spacebar / Smart TV Remote Select/Play: Spin trigger (only when no modal or bonus game overlay is open)
      const isTvSpinKey =
        e.code === 'MediaPlayPause' ||
        (e.code === 'Enter' && !['BUTTON', 'A'].includes(e.target?.tagName));
      if ((e.code === 'Space' || isTvSpinKey) && !isAnyModalOrBonusActiveRef.current && isAssetsLoaded) {
        e.preventDefault();
        if (e.repeat) return; // Prevent browser repeat events
        isHoldingSpinRef.current = true;
        if (bigWinAmount > 0) {
          setBigWinAmount(0);
        } else if (winSplashAmount > 0) {
          setWinSplashAmount(0);
          triggerSpin();
        } else {
          triggerSpin();
        }
        return;
      }

      // Lines Left/Right: ArrowLeft / KeyA (Decrease Lines), ArrowRight / KeyD (Increase Lines)
      if ((e.code === 'ArrowLeft' || e.code === 'KeyA') && !isSpinning && !isAnyModalOrBonusActiveRef.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        handleLinesChange(-1);
        return;
      }
      if ((e.code === 'ArrowRight' || e.code === 'KeyD') && !isSpinning && !isAnyModalOrBonusActiveRef.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        handleLinesChange(1);
        return;
      }

      // Bet Up: ArrowUp or KeyW
      if ((e.code === 'ArrowUp' || e.code === 'KeyW') && !isSpinning && !isAnyModalOrBonusActiveRef.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        handleBetChange(1);
        return;
      }

      // Bet Down: ArrowDown or KeyS
      if ((e.code === 'ArrowDown' || e.code === 'KeyS') && !isSpinning && !isAnyModalOrBonusActiveRef.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        handleBetChange(-1);
        return;
      }

      // Mute Toggle: KeyM
      if (e.code === 'KeyM' && !showSplash && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        toggleMute();
        return;
      }

      // Fullscreen Toggle: KeyF
      if (e.code === 'KeyF' && !showSplash && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        toggleFullscreen();
        return;
      }

      // Paytable Toggle: KeyP
      if (e.code === 'KeyP' && !showSplash && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        setPaytableOpen((prev) => !prev);
        return;
      }

      // Turbo Flow Toggle: KeyT
      if (e.code === 'KeyT' && !showSplash && !isAnyModalOrBonusActiveRef.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        setTurboFlow((prev) => {
          soundEngine.playButtonClick(prev ? 440 : 880);
          return !prev;
        });
        return;
      }
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        isHoldingSpinRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    showSplash,
    exitConfirmOpen,
    cashoutEligibilityOpen,
    handleCashoutClick,
    keyboardShortcutsOpen,
    paytableOpen,
    paymentModalOpen,
    adminCenterOpen,
    authModalOpen,
    lowBalanceOfferOpen,
    missionsModalOpen,
    relicAlbumOpen,
    solarCupOpen,
    streakCalendarOpen,
    bonusSession,
    freeSpinsOpen,
    bigWinAmount,
    winSplashAmount,
    triggerSpin,
    isSpinning,
    muted,
    currencyMode,
    selectedLines,
    lineBetIndexSC,
    lineBetIndexGC,
    isAssetsLoaded,
  ]);

  // Handhelds (Steam Deck, ROG Ally), Smart TVs & Controllers (Xbox / PlayStation / Switch)
  useGamepadControls({
    enabled: !showSplash && isAssetsLoaded,
    onSpin: () => {
      if (isAnyModalOrBonusActiveRef.current) return;
      if (bigWinAmount > 0) {
        setBigWinAmount(0);
      } else if (winSplashAmount > 0) {
        setWinSplashAmount(0);
        triggerSpin();
      } else {
        triggerSpin();
      }
    },
    onCancel: () => {
      if (autoPlayCount > 0) setAutoPlayCount(0);
      else if (bigWinAmount > 0) setBigWinAmount(0);
      else if (winSplashAmount > 0) setWinSplashAmount(0);
      else if (paytableOpen) setPaytableOpen(false);
      else if (paymentModalOpen) setPaymentModalOpen(false);
      else if (missionsModalOpen) setMissionsModalOpen(false);
      else if (relicAlbumOpen) setRelicAlbumOpen(false);
      else if (solarCupOpen) setSolarCupOpen(false);
      else if (streakCalendarOpen) setStreakCalendarOpen(false);
      else if (mobileMenuOpen) setMobileMenuOpen(false);
    },
    onToggleAuto: () => {
      if (!isAnyModalOrBonusActiveRef.current) handleAutoPlayToggle();
    },
    onToggleTurbo: () => {
      if (isAnyModalOrBonusActiveRef.current) return;
      setTurboFlow((prev) => {
        soundEngine.playButtonClick(prev ? 440 : 880);
        return !prev;
      });
    },
    onBetChange: (dir) => {
      if (!isSpinning && !isAnyModalOrBonusActiveRef.current) handleBetChange(dir);
    },
    onLinesChange: (dir) => {
      if (!isSpinning && !isAnyModalOrBonusActiveRef.current) handleLinesChange(dir);
    },
  });

  // Operator entry point: opening the app with the #admin URL hash opens the Payout Center
  useEffect(() => {
    try {
      if (window.location.hash === '#admin') {
        setAdminCenterOpen(true);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLinesChange = (delta) => {
    if (isSpinning) return;
    if (delta > 0) audioManager.playBetIncrease();
    else audioManager.playBetDecrease();
    const currIdx = LINE_OPTIONS.indexOf(selectedLines);
    const nextIdx = Math.min(LINE_OPTIONS.length - 1, Math.max(0, (currIdx === -1 ? 4 : currIdx) + delta));
    const nextLines = LINE_OPTIONS[nextIdx];
    setSelectedLines(nextLines);
    setWinningLines([]);
    setWinningCells(new Set());
    setLinesPreviewTrigger(Date.now());
    if (currencyMode === 'SC') {
      const nextTotal = Number((lineBetSC * nextLines).toFixed(2));
      setStatusMessage(`LINES SET TO ${nextLines} ACTIVE PAYLINE${nextLines > 1 ? 'S' : ''}! TOTAL BET: $${formatCoinValue(nextTotal)} SC ($${formatCoinValue(lineBetSC)} × ${nextLines}L)`);
    } else {
      const nextTotal = Math.round(lineBetGC * nextLines);
      setStatusMessage(`LINES SET TO ${nextLines} ACTIVE PAYLINE${nextLines > 1 ? 'S' : ''}! TOTAL BET: ${nextTotal.toLocaleString()} GC (${lineBetGC.toLocaleString()} × ${nextLines}L)`);
    }
  };

  const handleSelectLines = (lines) => {
    if (isSpinning || !LINE_OPTIONS.includes(lines)) return;
    soundEngine.playButtonClick(540);
    setSelectedLines(lines);
    setWinningLines([]);
    setWinningCells(new Set());
    setLinesPreviewTrigger(Date.now());
    if (currencyMode === 'SC') {
      const nextTotal = Number((lineBetSC * lines).toFixed(2));
      setStatusMessage(`LINES SET TO ${lines} ACTIVE PAYLINE${lines > 1 ? 'S' : ''}! TOTAL BET: $${formatCoinValue(nextTotal)} SC`);
    } else {
      const nextTotal = Math.round(lineBetGC * lines);
      setStatusMessage(`LINES SET TO ${lines} ACTIVE PAYLINE${lines > 1 ? 'S' : ''}! TOTAL BET: ${nextTotal.toLocaleString()} GC`);
    }
  };

  const handleBetChange = (delta) => {
    if (isSpinning) return;
    if (delta > 0) audioManager.playBetIncrease();
    else audioManager.playBetDecrease();
    if (currencyMode === 'SC') {
      setLineBetIndexSC((prev) => {
        const next = Math.min(LINE_BET_TIERS_SC.length - 1, Math.max(0, prev + delta));
        const nextLineBet = LINE_BET_TIERS_SC[next];
        const nextTotal = Number((nextLineBet * selectedLines).toFixed(2));
        setStatusMessage(`LINE BET: $${formatCoinValue(nextLineBet)} SC × ${selectedLines} LINES = $${formatCoinValue(nextTotal)} SC TOTAL BET!`);
        return next;
      });
    } else {
      setLineBetIndexGC((prev) => {
        const next = Math.min(LINE_BET_TIERS_GC.length - 1, Math.max(0, prev + delta));
        const nextLineBet = LINE_BET_TIERS_GC[next];
        const nextTotal = Math.round(nextLineBet * selectedLines);
        setStatusMessage(`LINE BET: ${nextLineBet.toLocaleString()} GC × ${selectedLines} LINES = ${nextTotal.toLocaleString()} GC TOTAL BET!`);
        return next;
      });
    }
  };

  const handleSelectLineBet = (tierIdx) => {
    if (isSpinning) return;
    soundEngine.playButtonClick(620);
    if (currencyMode === 'SC') {
      const validIdx = Math.min(LINE_BET_TIERS_SC.length - 1, Math.max(0, tierIdx));
      setLineBetIndexSC(validIdx);
      const nextLineBet = LINE_BET_TIERS_SC[validIdx];
      const nextTotal = Number((nextLineBet * selectedLines).toFixed(2));
      setStatusMessage(`LINE BET: $${formatCoinValue(nextLineBet)} SC × ${selectedLines} LINES = $${formatCoinValue(nextTotal)} SC TOTAL BET!`);
    } else {
      const validIdx = Math.min(LINE_BET_TIERS_GC.length - 1, Math.max(0, tierIdx));
      setLineBetIndexGC(validIdx);
      const nextLineBet = LINE_BET_TIERS_GC[validIdx];
      const nextTotal = Math.round(nextLineBet * selectedLines);
      setStatusMessage(`LINE BET: ${nextLineBet.toLocaleString()} GC × ${selectedLines} LINES = ${nextTotal.toLocaleString()} GC TOTAL BET!`);
    }
  };

  const handleMaxBet = () => {
    if (isSpinning) return;
    audioManager.playBetIncrease();
    const isSC = currencyMode === 'SC';
    const liveBal = isSC ? (sweepsCoinsRef.current ?? sweepsCoins) : (goldCoinsRef.current ?? goldCoins);
    const tiers = isSC ? LINE_BET_TIERS_SC : LINE_BET_TIERS_GC;

    // Max Bet maximizes to 15 lines and highest affordable per-line bet tier
    setSelectedLines(15);
    let targetIdx = tiers.length - 1;
    while (targetIdx > 0 && (tiers[targetIdx] * 15) > liveBal) {
      targetIdx--;
    }

    if (isSC) {
      setLineBetIndexSC(targetIdx);
      const newTotal = Number((tiers[targetIdx] * 15).toFixed(2));
      triggerSpin(null, newTotal);
    } else {
      setLineBetIndexGC(targetIdx);
      const newTotal = Math.round(tiers[targetIdx] * 15);
      triggerSpin(null, newTotal);
    }
  };

  const handleAutoPlayToggle = () => {
    soundEngine.playButtonClick(500);
    if (autoPlayCount > 0) {
      setAutoPlayCount(0);
    } else {
      setAutoPlayCount(25);
    }
  };

  const handleSwitchToSC = useCallback(async () => {
    soundEngine.playButtonClick(880);
    if (!currentUser) {
      setAuthModalReason('sc_toggle');
      setAuthModalOpen(true);
      return;
    }
    if (entertainmentOnly || !scPlayEnabled) {
      setStatusMessage(
        'ENTERTAINMENT MODE ACTIVE — PLAYING WITH GOLD COINS (GC). SWEEPS COIN PLAY IS CURRENTLY DISABLED BY SERVER POLICY.'
      );
      return;
    }
    if (geoStatus?.scAllowed === false) {
      setCurrencyMode('GC');
      setStatusMessage(
        geoStatus?.message ||
          'SWEEPS COINS UNAVAILABLE IN YOUR JURISDICTION — PLAYING GOLD COINS (GC) SOCIAL MODE.'
      );
      return;
    }
    const geoCheck = await verifyDeviceGeoInteractive();
    if (geoCheck?.geo) {
      setGeoStatus(geoCheck.geo);
      if (geoCheck.geo.scAllowed === false) {
        setCurrencyMode('GC');
        setStatusMessage(
          geoCheck.geo.message ||
            'LOCATION CHECK FAILED FOR SWEEPS MODE — PLAYING GOLD COINS (GC) SOCIAL MODE.'
        );
        return;
      }
    }
    setWinningLines([]);
    setLastWinCoins(0);
    setCurrencyMode('SC');
    if ((sweepsCoinsRef.current ?? sweepsCoins) < 0.25) {
      setStatusMessage('OUT OF SWEEPS COINS! REFILL GOLD COINS TO CLAIM FREE BONUS SC.');
      setLowBalanceOfferOpen(true);
      lastLowBalanceOfferTimeRef.current = Date.now();
    } else {
      setStatusMessage('SWITCHED TO SWEEPS COINS (SC) • SERVER-VERIFIED PROMOTIONAL PLAY!');
    }
  }, [currentUser, entertainmentOnly, scPlayEnabled, geoStatus, sweepsCoins]);

  return (
    <div
      className={`casino-app-root theme-${currentTheme.id} ${isTabletopPosture ? 'tabletop-posture-active' : ''} ${
        blacklightModeActive ? 'blacklight-mode-active' : ''
      }`}
    >
      {/* Welcome Screen */}
      {showSplash && (
        <SplashScreen onEnterCasino={handleEnterCasino} />
      )}

      {/* Adaptive Keyboard Shortcuts & Foldable Tabletop Helper Modal */}
      {keyboardShortcutsOpen && (
        <div
          className="adaptive-shortcuts-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts and Adaptive Posture Controls"
          onClick={() => setKeyboardShortcutsOpen(false)}
        >
          <div
            className="adaptive-shortcuts-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="adaptive-shortcuts-header">
              <div>
                <h2 className="adaptive-shortcuts-title">⌨️ KEYBOARD SHORTCUTS &amp; ADAPTIVE POSTURE</h2>
                <p className="adaptive-shortcuts-sub">
                  Desktop, Tablet &amp; Foldable Hardware Controls
                </p>
              </div>
              <button
                type="button"
                className="adaptive-shortcuts-close"
                onClick={() => setKeyboardShortcutsOpen(false)}
                aria-label="Dismiss keyboard shortcuts (Esc)"
                title="Dismiss keyboard shortcuts (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            <div className="adaptive-posture-toggle-row">
              <div>
                <strong>📱 Foldable Tabletop Posture</strong>
                <span>Splits Viewing Stage (top screen) &amp; Controls Deck (bottom flat screen)</span>
              </div>
              <button
                type="button"
                className={`adaptive-posture-btn ${isTabletopPosture ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playButtonClick(660);
                  setIsTabletopPosture((prev) => !prev);
                }}
              >
                {isTabletopPosture ? 'TABLETOP: ON' : 'TABLETOP: OFF'}
              </button>
            </div>

            <div className="adaptive-shortcuts-grid">
              <div className="shortcut-item">
                <span>Spin Reels / Instant Stop</span>
                <kbd>Space</kbd>
              </div>
              <div className="shortcut-item">
                <span>Increase Bet Per Line</span>
                <kbd>↑ / W</kbd>
              </div>
              <div className="shortcut-item">
                <span>Decrease Bet Per Line</span>
                <kbd>↓ / S</kbd>
              </div>
              <div className="shortcut-item">
                <span>Increase Active Paylines</span>
                <kbd>→ / D</kbd>
              </div>
              <div className="shortcut-item">
                <span>Decrease Active Paylines</span>
                <kbd>← / A</kbd>
              </div>
              <div className="shortcut-item">
                <span>Mute / Unmute Audio</span>
                <kbd>M</kbd>
              </div>
              <div className="shortcut-item">
                <span>Toggle Fullscreen</span>
                <kbd>F</kbd>
              </div>
              <div className="shortcut-item">
                <span>Open Paytable &amp; Rules</span>
                <kbd>P</kbd>
              </div>
              <div className="shortcut-item">
                <span>Open Coin Store</span>
                <kbd>Ctrl+1</kbd>
              </div>
              <div className="shortcut-item">
                <span>Cash Out / Redeem Sweeps Prizes</span>
                <kbd>Ctrl+2</kbd>
              </div>
              <div className="shortcut-item">
                <span>View Payment History</span>
                <kbd>Ctrl+3</kbd>
              </div>
              <div className="shortcut-item">
                <span>Dismiss Active Dialog</span>
                <kbd>Esc</kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Progressive Stage Background: Unmount blurred low-res placeholder once high-res WebP is ready */}
      {!isHighResBgLoaded && (
        <div
          className="temple-background-lowres"
          style={{ backgroundImage: `url('${THEME_ASSETS.mainBackgroundLowRes || '/assets/background/background_lowres.jpg'}')` }}
        />
      )}
      <div
        className={`temple-background neon-temple-bg ${isHighResBgLoaded ? 'loaded' : 'loading'}`}
        style={{
          backgroundImage: `url('/assets/background/background_celestial.webp'), url('${THEME_ASSETS.mainBackground}')`,
        }}
      />

      {/* Dynamic Sun & Moon Egyptian Day-to-Night Sky Cycle */}
      <CelestialSkyCycle active={!showSplash} />

      {/* Ambient Spark & Ray Overlays */}
      <img
        ref={setLowFetchPriorityRef}
        src={THEME_ASSETS.ambientSparksImage}
        alt=""
        className="ambient-sparks neon-fx-shift"
        draggable={false}
        decoding="async"
      />

      {/* Top DC Enterprises Casino VIP Navigation & Feature Bar */}
      <header className="dc-casino-topbar">
        <div
          className="dc-topbar-brand"
          onClick={() => setShowSplash(true)}
          title="Open Welcome Screen"
        >
          <img
            src={THEME_ASSETS.splashCreativeImage}
            alt={CASINO_BRAND.creatorName}
            className="dc-daniel-avatar"
          />
          <div className="dc-crest-badge">DC</div>
          <div className="dc-brand-titles">
            <span className="dc-casino-name">{CASINO_BRAND.casinoFullTitle}</span>
            <span className="dc-creator-tag">
              <Crown size={12} /> CREATED BY {String(CASINO_BRAND?.creatorName || 'DC Enterprises').toUpperCase()} •{' '}
              {CASINO_BRAND.shortTitle}
            </span>
          </div>
        </div>

        {/* Sweepstakes Dual-Currency Switcher & Store / Redeem CTAs */}
        <div className="dc-sweepstakes-control-center">
          <div
            className="sweepstakes-mode-switch-box"
            title="Toggle between Social Gold Coins (GC) and Promotional Sweeps Coins (SC)"
          >
            <button
              className={`mode-switch-btn gc-mode ${currencyMode === 'GC' ? 'active' : ''}`}
              onClick={() => {
                soundEngine.playButtonClick(660);
                setWinningLines([]);
                setLastWinCoins(0);
                setCurrencyMode('GC');
                setStatusMessage('SWITCHED TO GOLD COINS (GC) • PURE CASINO SOCIAL FUN!');
              }}
            >
              <div className="mode-btn-content">
                <div className="mode-label-row">
                  <span className="mode-badge-dot gold" />
                  <span className="mode-name">GOLD COINS</span>
                </div>
                <div className="mode-bal-val">
                  {goldCoins.toLocaleString()} <span className="curr-unit">GC</span>
                </div>
              </div>
            </button>

            <button
              className={`mode-switch-btn sc-mode ${currencyMode === 'SC' ? 'active' : ''}`}
              title={
                geoStatus?.scAllowed === false
                  ? geoStatus?.message || 'Sweeps Coin mode unavailable in your location — Gold Coins (GC) active'
                  : 'Switch to Sweeps Coins (SC) Promotional Play'
              }
              onClick={handleSwitchToSC}
            >
              <div className="mode-btn-content">
                <div className="mode-label-row">
                  <span className="mode-badge-dot green" />
                  <span className="mode-name">SWEEPS COINS</span>
                  <span className="mode-prize-tag">
                    {geoStatus?.scAllowed === false ? 'GC ONLY' : 'REAL PRIZES'}
                  </span>
                </div>
                <div className="mode-bal-val">
                  ${sweepsCoins.toFixed(2)} <span className="curr-unit">SC</span>
                </div>
              </div>
            </button>
          </div>

          {/* Compact Quick Buy & Cash Out Buttons for Landscape, Tablet & Narrow Desktop Topbars */}
          <div className="compact-topbar-cashier-pair">
            <button
              type="button"
              className={`landscape-quick-buy-btn ${currencyMode === 'SC' && sweepsCoins < 0.15 ? 'urgent-refill-pulse' : ''}`}
              onClick={() => {
                soundEngine.playButtonClick(700);
                setRewardsHubOpen(false);
                setPaymentModalTab('store');
                setPaymentModalOpen(true);
              }}
              title="Buy Gold Coins bundles & claim Free Bonus Sweeps Coins"
              aria-label="Buy Gold Coins"
            >
              <ShoppingCart size={13} />
              <span>+ BUY</span>
            </button>

            {geoStatus?.scAllowed !== false && !(storeModeResolved && entertainmentOnly) && (
              <button
                type="button"
                className={`landscape-quick-cashout-btn ${isCashoutEligibleNow ? 'cashout-ready' : ''}`}
                disabled={isCashoutBusyLocked}
                onClick={handleCashoutClick}
                title={
                  isCashoutBusyLocked
                    ? 'Cash Out available once the current spin finishes'
                    : `Cash Out Sweeps Coins for Real Cash Prizes (1 SC = $1 USD · Min $${cashoutGoalSC} SC)`
                }
                aria-label="Cash Out Sweeps Coins"
              >
                <DollarSign size={13} />
                <span>
                  {isCashoutEligibleNow ? 'CASH OUT ★' : 'CASH OUT'}
                </span>
              </button>
            )}
          </div>

          <div className="sweepstakes-action-btns">
            {(() => {
              const rewardsReadyCount =
                (canClaimDaily ? 1 : 0) +
                (claimableMissionsCount > 0 || missions.comebackDue ? 1 : 0) +
                (relicAlbum.view.actionBadgeCount > 0 ? 1 : 0) +
                (solarCup.view.pendingWeeklyReward ? 1 : 0) +
                (streakCalendar.view.canClaimToday ? 1 : 0);
              return (
                <div className="rewards-hub-anchor" ref={rewardsHubRef}>
                  <button
                    type="button"
                    className={`dc-pay-btn rewards-hub-trigger ${rewardsReadyCount > 0 ? 'dc-has-alert' : ''} ${rewardsHubOpen ? 'is-open' : ''}`}
                    onClick={() => {
                      soundEngine.playButtonClick(720);
                      setRewardsHubOpen((prev) => !prev);
                    }}
                    aria-expanded={rewardsHubOpen}
                    aria-haspopup="menu"
                    title="Open Rewards Hub: Daily Bonus, Missions, Relics, Solar Cup, 7-Day Streak & VIP Deals"
                  >
                    <Gift size={15} className="pay-btn-icon" />
                    <div className="pay-btn-labels">
                      <span className="pay-btn-primary">REWARDS</span>
                      <span className="pay-btn-secondary">
                        {canClaimDaily
                          ? '+1 SC FREE'
                          : rewardsReadyCount > 0
                          ? `${rewardsReadyCount} READY`
                          : `VIP LV.${vipProg?.level || 1}`}
                      </span>
                    </div>
                    {rewardsReadyCount > 0 && (
                      <span className="rewards-hub-badge" aria-label={`${rewardsReadyCount} rewards ready`}>
                        {rewardsReadyCount}
                      </span>
                    )}
                    <ChevronDown size={13} className={`rewards-hub-chevron ${rewardsHubOpen ? 'rotated' : ''}`} />
                  </button>

                  {rewardsHubOpen && (
                    <div className="rewards-hub-popover" role="menu" aria-label="Rewards Hub">
                      <div className="rewards-hub-header">
                        <span className="rewards-hub-title">ROYAL REWARDS HUB</span>
                        <span className="rewards-hub-vip-chip">VIP LV.{vipProg?.level || 1}</span>
                      </div>

                      {canClaimDaily && (
                        <button
                          type="button"
                          role="menuitem"
                          className="rewards-hub-item is-featured"
                          disabled={claimingDaily}
                          onClick={() => {
                            soundEngine.playButtonClick(780);
                            setRewardsHubOpen(false);
                            handleClaimDailyBonus();
                          }}
                        >
                          <span className="rewards-hub-icon emerald">
                            {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0 ? '1SC' : 'GC'}
                          </span>
                          <div className="rewards-hub-meta">
                            <strong>{claimingDaily ? 'Claiming Daily Coin...' : 'Claim Free Daily Bonus'}</strong>
                            <span>
                              {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                                ? `+${Number(dailyReward?.sc ?? 1).toFixed(2)} SC & +${Number(dailyReward?.gc ?? 2000).toLocaleString()} GC`
                                : `+${Number(dailyReward?.gc ?? 2000).toLocaleString()} Gold Coins`}
                            </span>
                          </div>
                          <span className="rewards-hub-pill ready">CLAIM</span>
                        </button>
                      )}

                      <div className="rewards-hub-grid">
                        <button
                          type="button"
                          role="menuitem"
                          className="rewards-hub-item has-ready"
                          onClick={() => {
                            soundEngine.playButtonClick(780);
                            setRewardsHubOpen(false);
                            openDestinationHub('rewards');
                          }}
                        >
                          <span className="rewards-hub-icon gold"><Sparkles size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>Player Hub</strong>
                            <span>Rewards · Events · Social · Themes</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className="rewards-hub-item"
                          onClick={() => {
                            soundEngine.playButtonClick(720);
                            setRewardsHubOpen(false);
                            setOnboardingModalOpen(true);
                          }}
                        >
                          <span className="rewards-hub-icon purple"><BookOpen size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>Interactive Guide</strong>
                            <span>5-step tour · Currencies · Fair Play</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className={`rewards-hub-item ${claimableMissionsCount > 0 || missions.comebackDue ? 'has-ready' : ''}`}
                          onClick={() => {
                            soundEngine.playButtonClick(740);
                            setRewardsHubOpen(false);
                            setMissionsModalOpen(true);
                          }}
                        >
                          <span className="rewards-hub-icon gold"><Trophy size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>Missions</strong>
                            <span>
                              {claimableMissionsCount > 0
                                ? `${claimableMissionsCount} ready to claim`
                                : `${completedMissionsCount}/${missions.view.list.length} completed`}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className={`rewards-hub-item ${relicAlbum.view.actionBadgeCount > 0 ? 'has-ready' : ''}`}
                          onClick={() => {
                            soundEngine.playButtonClick(760);
                            setRewardsHubOpen(false);
                            setRelicAlbumOpen(true);
                            advanceFtueRef.current?.('meta');
                          }}
                        >
                          <span className="rewards-hub-icon purple"><Gem size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>Relic Album</strong>
                            <span>
                              {relicAlbum.view.canForge
                                ? 'Ready to forge!'
                                : `${relicAlbum.view.unlockedCount}/${relicAlbum.view.totalRelics} relics`}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className={`rewards-hub-item ${solarCup.view.pendingWeeklyReward ? 'has-ready' : ''}`}
                          onClick={() => {
                            soundEngine.playButtonClick(770);
                            setRewardsHubOpen(false);
                            setSolarCupOpen(true);
                            advanceFtueRef.current?.('meta');
                          }}
                        >
                          <span className="rewards-hub-icon gold"><Crown size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>Solar Cup</strong>
                            <span>
                              {solarCup.view.pendingWeeklyReward
                                ? 'Weekly reward ready!'
                                : `Rank #${solarCup.view.playerRank}`}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className={`rewards-hub-item ${streakCalendar.view.canClaimToday ? 'has-ready' : ''}`}
                          onClick={() => {
                            soundEngine.playButtonClick(780);
                            setRewardsHubOpen(false);
                            setStreakCalendarOpen(true);
                            advanceFtueRef.current?.('meta');
                          }}
                        >
                          <span className="rewards-hub-icon emerald"><Flame size={15} /></span>
                          <div className="rewards-hub-meta">
                            <strong>7-Day Streak</strong>
                            <span>
                              {streakCalendar.view.canClaimToday
                                ? `Claim Day ${streakCalendar.view.nextClaimDay}!`
                                : `Day ${streakCalendar.view.streakDay}/7`}
                            </span>
                          </div>
                        </button>
                      </div>

                      <div className="rewards-hub-footer-row">
                        <button
                          type="button"
                          role="menuitem"
                          className="rewards-hub-footer-btn vip"
                          onClick={() => {
                            soundEngine.playButtonClick(760);
                            setRewardsHubOpen(false);
                            setVipPromoAdReason('vip_flash');
                            setVipPromoAdOpen(true);
                          }}
                        >
                          <Gift size={14} />
                          <span>50% OFF VIP Deal</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="rewards-hub-footer-btn"
                          onClick={() => {
                            soundEngine.playButtonClick(540);
                            setRewardsHubOpen(false);
                            setPaymentModalTab('history');
                            setPaymentModalOpen(true);
                          }}
                        >
                          <History size={14} />
                          <span>History</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              className={`dc-pay-btn buy-gc-btn ${currencyMode === 'SC' && sweepsCoins < 0.15 ? 'urgent-refill-pulse' : ''}`}
              onClick={() => {
                soundEngine.playButtonClick(700);
                setRewardsHubOpen(false);
                setPaymentModalTab('store');
                setPaymentModalOpen(true);
              }}
              title="Buy Gold Coins bundles & receive FREE Bonus Sweeps Coins (Crypto / Cash App)"
            >
              <ShoppingCart size={15} className="pay-btn-icon" />
              <div className="pay-btn-labels">
                <span className="pay-btn-primary">GET COINS</span>
                <span className="pay-btn-secondary">+FREE SC</span>
              </div>
            </button>

            {geoStatus?.scAllowed !== false && !(storeModeResolved && entertainmentOnly) && (
              <button
                type="button"
                className={`dc-pay-btn redeem-sc-btn ${isCashoutEligibleNow ? 'cashout-ready' : ''}`}
                disabled={isCashoutBusyLocked}
                onClick={handleCashoutClick}
                title={
                  isCashoutBusyLocked
                    ? 'Cash Out available once the current spin finishes'
                    : `Cash Out Sweeps Coins for Real Cash Prizes — Issued by Mail During Launch (1 SC = $1 USD · Min $${cashoutGoalSC} SC)`
                }
                aria-label="Cash Out Sweeps Coins"
              >
                <DollarSign size={15} className="pay-btn-icon" />
                <div className="pay-btn-labels">
                  <span className="pay-btn-primary">CASH OUT</span>
                  <span className="pay-btn-secondary">
                    {isCashoutEligibleNow ? 'READY!' : 'REDEEM SC'}
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Decluttered Desktop Controls (Utility modals live cleanly inside VIP Menu drawer) */}
        <div className="dc-topbar-actions desktop-actions">
          <button
            className={`dc-action-btn turbo-flow-btn ${turboFlow ? 'active-turbo' : ''}`}
            onClick={() => {
              soundEngine.playButtonClick(turboFlow ? 440 : 880);
              setTurboFlow(!turboFlow);
            }}
            onMouseEnter={() => soundEngine.playButtonHover()}
            title={turboFlow ? "Turbo Flow Active: Rapid Spins (Click to switch to Standard)" : "Enable Turbo Flow: Rapid Spins"}
          >
            <Zap size={15} className={turboFlow ? 'zap-turbo-active' : ''} />
            <span>{turboFlow ? 'TURBO ON' : 'TURBO'}</span>
          </button>

          <button
            className="dc-action-btn"
            onClick={() => {
              audioManager.playSettingsToggle();
              setAudioSettingsOpen(true);
            }}
            title="Audio Mixer & Volume Settings"
            aria-label="Audio Mixer & Volume Settings"
          >
            <Sliders size={15} />
          </button>

          <button
            className="dc-action-btn"
            onClick={toggleMute}
            onMouseEnter={() => soundEngine.playButtonHover()}
            title={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
            aria-label={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          {currentUser ? (
            <div className="topbar-user-badge" title={`Signed in as ${currentUser.email || currentUser.name}`}>
              <User size={14} className="user-icon" />
              <div className="user-meta">
                <span className="user-name">{currentUser.name || currentUser.email}</span>
                <span className="user-tier">VIP LV.{vipProg?.level || 1}</span>
              </div>
              <button
                className="user-logout-btn"
                onClick={async () => {
                  soundEngine.playButtonClick(400);
                  await api.logout().catch(() => {});
                  await syncFromServer();
                }}
                title="Sign Out"
              >
                <LogOut size={13} />
              </button>
            </div>
          ) : (
            <div className="topbar-auth-group">
              <button
                type="button"
                className="topbar-auth-btn"
                disabled={quickAuthBusy}
                onClick={() => handleQuickSignInClick('header_click')}
                title="Quick Sign In with Passkey, Google, or Email"
              >
                <Lock size={13} />
                <span>{quickAuthBusy ? 'SIGNING IN…' : 'SIGN IN'}</span>
              </button>
            </div>
          )}

          <button
            className={`dc-action-btn mobile-menu-toggle ${mobileMenuOpen ? 'active' : ''}`}
            onClick={() => {
              audioManager.playMenuNav();
              setRewardsHubOpen(false);
              setMobileMenuOpen(!mobileMenuOpen);
            }}
            aria-label="Toggle VIP Menu & Settings"
            title="Open VIP Menu: Paytable, Provably Fair, Accessibility, RG Limits & Themes"
          >
            {mobileMenuOpen ? <X size={15} /> : <Menu size={15} />}
            <span>VIP</span>
          </button>
        </div>

        {/* Mobile Quick Action Buttons (Compact Viewport) */}
        <div className="dc-topbar-actions mobile-quick-actions">
          {!currentUser && (
            <button
              type="button"
              className="mobile-auth-quick-btn"
              disabled={quickAuthBusy}
              onClick={() =>
                googleAuthAvailable && isNativeCapacitor()
                  ? handleDirectGoogleClick()
                  : handleQuickSignInClick('header_click')
              }
              aria-label="Quick Sign In with Google or Passkey"
            >
              {googleAuthAvailable ? (
                <svg width="14" height="14" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
              ) : (
                <Lock size={13} />
              )}
              <span>{quickAuthBusy ? '…' : 'SIGN IN'}</span>
            </button>
          )}
          {canClaimDaily && (
            <button
              type="button"
              className="mobile-daily-coin-btn"
              disabled={claimingDaily}
              onClick={() => {
                soundEngine.playButtonClick(780);
                handleClaimDailyBonus();
              }}
              aria-label="Claim Free Daily Bonus Coin"
              title="Tap to claim your Free Daily Bonus Coin"
            >
              <span className="daily-coin-chip-emblem" aria-hidden="true">
                {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0 ? '1SC' : 'GC'}
              </span>
              <span>
                {claimingDaily
                  ? '...'
                  : !entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                  ? `+${Number(dailyReward?.sc ?? 1).toFixed(0)} SC`
                  : 'DAILY'}
              </span>
            </button>
          )}
          <button
            className="dc-action-btn fullscreen-toggle-btn"
            onClick={toggleFullscreen}
            onMouseEnter={() => soundEngine.playButtonHover()}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen (Hide Browser UI)'}
            aria-label="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>

          <AmbientMusicBar onOpenAudioSettings={() => setAudioSettingsOpen(true)} />

          <button
            className="dc-action-btn"
            onClick={() => {
              audioManager.playSettingsToggle();
              setAudioSettingsOpen(true);
            }}
            title="Audio Mixer Settings"
            aria-label="Audio Mixer Settings"
          >
            <Sliders size={15} />
          </button>

          <button
            className="dc-action-btn"
            onClick={toggleMute}
            onMouseEnter={() => soundEngine.playButtonHover()}
            title="Toggle Sound"
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          <button
            className={`dc-action-btn mobile-menu-toggle ${mobileMenuOpen ? 'active' : ''}`}
            onClick={() => {
              audioManager.playMenuNav();
              setMobileMenuOpen(!mobileMenuOpen);
            }}
            aria-label="Toggle VIP Feature Menu"
            title="Open VIP Feature Drawer"
          >
            {mobileMenuOpen ? <X size={15} /> : <Menu size={15} />}
            <span>VIP ⚡</span>
          </button>
        </div>
      </header>

      {/* Mobile Slide-down Egyptian VIP Features Drawer */}
      {mobileMenuOpen && (
        <div className="mobile-features-drawer">
          <div className="mobile-drawer-header">
            <span>VIP CASINO FEATURES &amp; DEMOS</span>
            <button className="mobile-drawer-close" onClick={() => setMobileMenuOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="mobile-drawer-grid">
            {currentUser ? (
              <div
                className="mobile-drawer-card mobile-user-card"
                style={{
                  gridColumn: '1 / -1',
                  borderColor: 'rgba(255, 215, 0, 0.4)',
                  background: 'linear-gradient(135deg, rgba(255, 215, 0, 0.12), rgba(0, 0, 0, 0.6))',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                <User size={24} color="#ffd700" className="card-icon" />
                <div className="card-txt" style={{ flex: 1 }}>
                  <strong style={{ color: '#ffd700', fontSize: '0.9rem' }}>{currentUser?.name || 'VIP Player'} ({currentUser?.tier || 'VIP'})</strong>
                  <small style={{ color: '#00e5ff', display: 'block', marginTop: '2px' }}>Verified via {String(currentUser?.provider || currentUser?.method || 'VIP').toUpperCase()} • SC Active</small>
                </div>
                <button
                  className="mobile-drawer-logout-btn"
                  onClick={async () => {
                    soundEngine.playButtonClick(400);
                    await api.logout().catch(() => {});
                    await syncFromServer();
                    setMobileMenuOpen(false);
                  }}
                  style={{
                    background: 'rgba(255, 60, 60, 0.2)',
                    border: '1px solid rgba(255, 60, 60, 0.4)',
                    color: '#ff6666',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.72rem',
                    fontWeight: 700
                  }}
                >
                  <LogOut size={12} />
                  <span>LOGOUT</span>
                </button>
              </div>
            ) : (
              <button
                className="mobile-drawer-card mobile-auth-card"
                style={{
                  gridColumn: '1 / -1',
                  borderColor: 'rgba(255, 215, 0, 0.5)',
                  background: 'linear-gradient(135deg, rgba(255, 215, 0, 0.2), rgba(0, 229, 255, 0.1))'
                }}
                onClick={() => {
                  soundEngine.playButtonClick(750);
                  setMobileMenuOpen(false);
                  setAuthModalReason('header_click');
                  setAuthModalOpen(true);
                }}
              >
                <Lock size={20} color="#ffd700" className="card-icon" />
                <div className="card-txt">
                  <strong style={{ color: '#ffd700' }}>👑 VIP PLAYER LOGIN / SIGN UP</strong>
                  <small style={{ color: '#00e5ff' }}>Unlock Sweeps Coins &amp; Real Cash Redemptions</small>
                </div>
              </button>
            )}

            {/* Primary Cashier Actions pinned at top of VIP Drawer (immediately accessible on all devices) */}
            <button
              type="button"
              className="mobile-drawer-card store-card"
              onClick={() => {
                soundEngine.playButtonClick(700);
                setMobileMenuOpen(false);
                setPaymentModalTab('store');
                setPaymentModalOpen(true);
              }}
            >
              <ShoppingCart size={20} className="card-icon" color="#ffd700" />
              <div className="card-txt">
                <strong style={{ color: '#ffd700' }}>Get Coins (+Free SC)</strong>
                <small>Buy Gold Coins Packages</small>
              </div>
            </button>

            {geoStatus?.scAllowed !== false && !(storeModeResolved && entertainmentOnly) && (
              <button
                type="button"
                className={`mobile-drawer-card redeem-card ${isCashoutEligibleNow ? 'cashout-ready' : ''}`}
                disabled={isCashoutBusyLocked}
                onClick={handleCashoutClick}
              >
                <DollarSign size={20} className="card-icon" color="#34D399" />
                <div className="card-txt">
                  <strong style={{ color: '#6EE7B7' }}>
                    {isCashoutEligibleNow
                      ? 'Cash Out Prizes (READY!)'
                      : 'Cash Out / Redeem Prizes'}
                  </strong>
                  <small>Cash Out SC · 1 SC = $1 USD (Min ${cashoutGoalSC} SC)</small>
                </div>
              </button>
            )}

            {/* Clickable Free Daily Bonus Coin Card (Mobile Drawer) */}
            {canClaimDaily && (
              <button
                type="button"
                className="mobile-drawer-card"
                disabled={claimingDaily}
                style={{
                  gridColumn: '1 / -1',
                  borderColor: 'rgba(253, 224, 71, 0.9)',
                  background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.25), rgba(245, 158, 11, 0.22))',
                }}
                onClick={() => {
                  soundEngine.playButtonClick(780);
                  setMobileMenuOpen(false);
                  handleClaimDailyBonus();
                }}
              >
                <span className="daily-coin-chip-emblem" aria-hidden="true">
                  {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0 ? '1SC' : 'GC'}
                </span>
                <div className="card-txt">
                  <strong style={{ color: '#fef08a' }}>
                    {claimingDaily ? 'CLAIMING DAILY BONUS COIN...' : '🪙 TAP FREE DAILY BONUS COIN'}
                  </strong>
                  <small style={{ color: '#6ee7b7' }}>
                    {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                      ? `Claim +${Number(dailyReward?.sc ?? 1).toFixed(2)} SC & +${Number(dailyReward?.gc ?? 2000).toLocaleString()} GC right now!`
                      : `Claim +${Number(dailyReward?.gc ?? 2000).toLocaleString()} Free Gold Coins right now!`}
                  </small>
                </div>
              </button>
            )}

            {/* How to Buy Coins Step-by-Step Guide Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: 'rgba(255, 217, 120, 0.72)',
                background: 'linear-gradient(135deg, rgba(255, 217, 120, 0.16), rgba(16, 185, 129, 0.12))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(760);
                setMobileMenuOpen(false);
                setCoinGuideOpen(true);
              }}
            >
              <Coins size={20} color="#ffd978" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#ffd978' }}>📘 HOW TO BUY COINS GUIDE</strong>
                <small style={{ color: '#e7ddc1' }}>4 simple steps · 1 action per page walkthrough</small>
              </div>
            </button>

            {/* Unified Egypt Slots Player Hub Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: 'rgba(255, 210, 74, 0.72)',
                background: 'linear-gradient(135deg, rgba(255, 210, 74, 0.18), rgba(192, 132, 252, 0.16))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(780);
                setMobileMenuOpen(false);
                openDestinationHub('rewards');
              }}
            >
              <Sparkles size={20} color="#ffd24a" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#ffd24a' }}>🌟 PLAYER HUB (REWARDS, EVENTS &amp; SOCIAL)</strong>
                <small style={{ color: '#e8ddc4' }}>Achievements, Server Relics, Friends, Themes &amp; Feedback</small>
              </div>
            </button>

            {/* Re-Accessible Mobile-First Interactive Guide Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: 'rgba(56, 189, 248, 0.5)',
                background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.14), rgba(16, 185, 129, 0.1))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(720);
                setMobileMenuOpen(false);
                setOnboardingModalOpen(true);
              }}
            >
              <BookOpen size={20} color="#38bdf8" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#bae6fd' }}>🧭 INTERACTIVE PLAYER GUIDE &amp; TOUR</strong>
                <small style={{ color: '#cbd5e1' }}>Currencies, honest reels, free progression &amp; play tools</small>
              </div>
            </button>

            {/* Daily Royal Decrees (Missions) Quick Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: claimableMissionsCount > 0 ? 'rgba(255, 210, 74, 0.85)' : 'rgba(255, 210, 74, 0.4)',
                background: 'linear-gradient(135deg, rgba(255, 210, 74, 0.16), rgba(16, 185, 129, 0.1))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(740);
                setMobileMenuOpen(false);
                setMissionsModalOpen(true);
              }}
            >
              <Trophy size={20} color="#ffd24a" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#ffd24a' }}>
                  📜 DAILY ROYAL DECREES ({completedMissionsCount}/{missions.view.list.length})
                </strong>
                <small style={{ color: claimableMissionsCount > 0 ? '#6ee7b7' : '#e8ddc4' }}>
                  {claimableMissionsCount > 0
                    ? `${claimableMissionsCount} reward${claimableMissionsCount > 1 ? 's' : ''} ready to claim!`
                    : 'Complete daily decrees for bonus GC + SC & Triumvirate reward'}
                </small>
              </div>
            </button>

            {/* Persistent Sacred Relic Album & Guardian Mastery Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                gridColumn: '1 / -1',
                borderColor:
                  relicAlbum.view.actionBadgeCount > 0
                    ? 'rgba(103, 232, 249, 0.9)'
                    : 'rgba(192, 132, 252, 0.45)',
                background:
                  'linear-gradient(135deg, rgba(124, 58, 237, 0.2), rgba(0, 240, 255, 0.12))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(760);
                setMobileMenuOpen(false);
                setRelicAlbumOpen(true);
                advanceFtueRef.current?.('meta');
              }}
            >
              <Gem size={20} color="#67e8f9" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#fde68a' }}>
                  🏺 SACRED RELIC ALBUM ({relicAlbum.view.unlockedCount}/{relicAlbum.view.totalRelics})
                </strong>
                <small style={{ color: relicAlbum.view.canForge ? '#6ee7b7' : '#cbd5e1' }}>
                  {relicAlbum.view.canForge
                    ? `${relicAlbum.view.shards} Shards ready — tap to FORGE a locked relic!`
                    : `${relicAlbum.view.masteryRank} • Unlock Guardian Auras & Mastery Flips`}
                </small>
              </div>
            </button>

            {/* Weekly Pharaoh's Solar Cup Leaderboard Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                borderColor: 'rgba(251, 191, 36, 0.55)',
                background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.16), rgba(2, 132, 199, 0.14))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(770);
                setMobileMenuOpen(false);
                setSolarCupOpen(true);
                advanceFtueRef.current?.('meta');
              }}
            >
              <Crown size={20} color="#fbbf24" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#fde68a' }}>
                  🏆 SOLAR CUP (#{solarCup.view.playerRank})
                </strong>
                <small style={{ color: '#67e8f9' }}>
                  {solarCup.view.division.name} • {solarCup.view.points.toLocaleString()} pts
                </small>
              </div>
            </button>

            {/* 7-Day Escalating Streak Calendar + Ankh Shield Card */}
            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                borderColor: streakCalendar.view.canClaimToday
                  ? 'rgba(52, 211, 153, 0.9)'
                  : 'rgba(16, 185, 129, 0.45)',
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.18), rgba(245, 158, 11, 0.14))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(780);
                setMobileMenuOpen(false);
                setStreakCalendarOpen(true);
                advanceFtueRef.current?.('meta');
              }}
            >
              <Flame size={20} color="#34d399" className="card-icon" />
              <div className="card-txt">
                <strong style={{ color: '#6ee7b7' }}>
                  🔥 7-DAY STREAK ({streakCalendar.view.streakDay}/7)
                </strong>
                <small style={{ color: '#fde68a' }}>
                  {streakCalendar.view.canClaimToday
                    ? `Claim Day ${streakCalendar.view.nextClaimDay} Shards! • ${streakCalendar.view.shields} 🛡️`
                    : `${streakCalendar.view.shields} Ankh Shield${streakCalendar.view.shields === 1 ? '' : 's'} active`}
                </small>
              </div>
            </button>

            {/* Paylines & Bet Multiplier Quick Selector Card */}
            <div
              className="mobile-drawer-card mobile-bet-lines-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: 'rgba(255, 215, 0, 0.45)',
                background: 'linear-gradient(135deg, rgba(255, 215, 0, 0.08), rgba(0, 0, 0, 0.85))',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fde047', letterSpacing: '0.04em' }}>
                  WAGER CALCULATOR
                </span>
                <span style={{ fontSize: '0.78rem', color: '#38bdf8', fontWeight: 800 }}>
                  TOTAL BET: {currencyMode === 'SC' ? `$${formatCoinValue(totalBetSC)}` : totalBetGC.toLocaleString()}
                </span>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'rgba(255, 255, 255, 0.75)' }}>
                {currencyMode === 'SC'
                  ? `$${formatCoinValue(lineBetSC)} SC × ${selectedLines} Lines = $${formatCoinValue(totalBetSC)} SC`
                  : `${lineBetGC.toLocaleString()} GC × ${selectedLines} Lines = ${totalBetGC.toLocaleString()} GC`}
              </div>

              {/* Lines chips: 1, 2, 5, 10, 15 */}
              <div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.7)', marginBottom: '5px', fontWeight: 700 }}>
                  SELECT ACTIVE PAYLINES:
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {LINE_OPTIONS.map((lines) => (
                    <button
                      key={lines}
                      type="button"
                      onClick={() => handleSelectLines(lines)}
                      style={{
                        flex: '1 1 auto',
                        minWidth: '48px',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        border: selectedLines === lines ? '1.5px solid #ffd700' : '1px solid rgba(255, 255, 255, 0.2)',
                        background: selectedLines === lines ? 'linear-gradient(180deg, #b45309, #78350f)' : 'rgba(0, 0, 0, 0.45)',
                        color: selectedLines === lines ? '#fff' : 'rgba(255, 255, 255, 0.85)',
                        fontWeight: selectedLines === lines ? 900 : 700,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        boxShadow: selectedLines === lines ? '0 0 10px rgba(245, 158, 11, 0.6)' : 'none',
                      }}
                    >
                      {lines} {lines === 1 ? 'Line' : 'Lines'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bet per line chips */}
              <div>
                <div style={{ fontSize: '0.68rem', color: 'rgba(255, 255, 255, 0.7)', marginBottom: '5px', fontWeight: 700 }}>
                  BET PER LINE:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {activeLineBetTiers.map((tierVal, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectLineBet(idx)}
                      style={{
                        padding: '6px 4px',
                        borderRadius: '6px',
                        border: lineBetIdx === idx ? '1.5px solid #34d399' : '1px solid rgba(255, 255, 255, 0.2)',
                        background: lineBetIdx === idx ? 'linear-gradient(180deg, #047857, #064e3b)' : 'rgba(0, 0, 0, 0.45)',
                        color: lineBetIdx === idx ? '#fff' : 'rgba(255, 255, 255, 0.85)',
                        fontWeight: lineBetIdx === idx ? 900 : 700,
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                        boxShadow: lineBetIdx === idx ? '0 0 10px rgba(52, 211, 153, 0.5)' : 'none',
                      }}
                    >
                      {currencyMode === 'SC' ? `$${formatCoinValue(tierVal)}` : tierVal.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile Ambient Flow Music Card */}
            <div
              className="mobile-drawer-card mobile-music-card"
              style={{
                gridColumn: '1 / -1',
                borderColor: 'rgba(56, 189, 248, 0.4)',
                background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.12), rgba(15, 23, 42, 0.75))',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 14px'
              }}
            >
              <Disc size={22} color="#38bdf8" className="card-icon" />
              <div className="card-txt" style={{ flex: 1 }}>
                <strong style={{ color: '#38bdf8', fontSize: '0.88rem' }}>🎵 Ambient Flow Music</strong>
                <small style={{ color: '#94a3b8', display: 'block', marginTop: '2px' }}>
                  {ambientMusicEngine.getCurrentTrack()?.title || 'Enchanted Pulse'} (Quiet Mix)
                </small>
              </div>
              <button
                onClick={() => {
                  audioManager.playSettingsToggle();
                  setMobileMenuOpen(false);
                  setAudioSettingsOpen(true);
                }}
                style={{
                  background: 'rgba(56, 189, 248, 0.2)',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  color: '#38bdf8',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                MIXER
              </button>
              <button
                onClick={() => {
                  soundEngine.playButtonClick(500);
                  audioManager.unlock();
                  ambientMusicEngine.togglePlay();
                }}
                style={{
                  background: 'rgba(255, 215, 0, 0.18)',
                  border: '1px solid rgba(255, 215, 0, 0.4)',
                  color: '#ffd700',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {ambientMusicEngine.isPlaying ? 'PAUSE' : 'PLAY'}
              </button>
              <button
                onClick={() => {
                  soundEngine.playButtonClick(600);
                  ambientMusicEngine.nextTrack(true);
                }}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#f1f5f9',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                NEXT ⏭
              </button>
            </div>

            <button
              type="button"
              className="mobile-drawer-card"
              style={{
                borderColor: 'rgba(245, 158, 11, 0.55)',
                background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.16), rgba(147, 51, 234, 0.16))',
              }}
              onClick={() => {
                soundEngine.playButtonClick(760);
                setMobileMenuOpen(false);
                setVipPromoAdReason(currencyMode === 'SC' && sweepsCoins < 50 ? 'cashout_bridge' : 'vip_flash');
                setVipPromoAdOpen(true);
              }}
            >
              <Gift size={20} className="card-icon" color="#fbbf24" />
              <div className="card-txt">
                <strong style={{ color: '#fde68a' }}>50% OFF VIP Deal</strong>
                <small>Founder&apos;s Bonus Bundle</small>
              </div>
            </button>
            <button
              type="button"
              className="mobile-drawer-card"
              onClick={() => {
                soundEngine.playButtonClick(650);
                experienceEventManager.emit('exp:ui_tap');
                setMobileMenuOpen(false);
                setExperienceModalOpen(true);
              }}
            >
              <Sliders size={20} className="card-icon" color="#F5C85B" />
              <div className="card-txt">
                <strong style={{ color: '#F5C85B' }}>Experience &amp; Accessibility</strong>
                <small>Reduced motion, colorblind palette &amp; haptics</small>
              </div>
            </button>
            <button
              type="button"
              className="mobile-drawer-card"
              onClick={() => {
                soundEngine.playButtonClick(620);
                setMobileMenuOpen(false);
                setResponsibleGamingOpen(true);
              }}
            >
              <ShieldCheck size={20} className="card-icon" color="#60A5FA" />
              <div className="card-txt">
                <strong style={{ color: '#93C5FD' }}>Responsible Gaming Limits</strong>
                <small>Session checks, deposit caps &amp; cool-off</small>
              </div>
            </button>
            <button
              className={`mobile-drawer-card turbo-card ${turboFlow ? 'active-card' : ''}`}
              onClick={() => {
                soundEngine.playButtonClick(turboFlow ? 440 : 880);
                setTurboFlow(!turboFlow);
              }}
            >
              <Zap size={20} className="card-icon" />
              <div className="card-txt">
                <strong>{turboFlow ? '⚡ Turbo Flow: ON' : '⚡ Turbo Flow: OFF'}</strong>
                <small>Hypnotic rapid cadence</small>
              </div>
            </button>

            <button
              className="mobile-drawer-card theme-card"
              onClick={() => {
                soundEngine.playButtonClick();
                setNeonThemeIdx((p) => (p + 1) % COLOR_PALETTES.length);
              }}
            >
              <Palette size={20} className="card-icon" />
              <div className="card-txt">
                <strong>Theme: {currentTheme.label}</strong>
                <small>Cycle Neon Palette</small>
              </div>
            </button>

            <button
              className="mobile-drawer-card perf-mode-card"
              onClick={() => {
                soundEngine.playButtonClick(720);
                const nextState = smoothPerformance.cycleMode();
                const nextMode = nextState?.mode || 'auto';
                const labelMap = {
                  auto: `AUTO (${String(nextState?.tier || smoothPerformance.getTier()).toUpperCase()})`,
                  high: 'ULTRA 120Hz',
                  balanced: 'BALANCED 60Hz',
                  lite: 'LITE MAX FPS',
                };
                setStatusMessage(`⚡ SMOOTHNESS ENGINE: ${labelMap[nextMode] || nextMode.toUpperCase()} ACTIVE!`);
              }}
            >
              <Zap size={20} className="card-icon" color="#34d399" />
              <div className="card-txt">
                <strong>
                  Smoothness:{' '}
                  {perfState.mode === 'auto'
                    ? `Auto (${perfState.tier.toUpperCase()})`
                    : perfState.mode.toUpperCase()}
                </strong>
                <small>Adaptive 60/120 FPS Guard</small>
              </div>
            </button>

            <button
              className="mobile-drawer-card paytable-card-btn"
              onClick={() => {
                soundEngine.playButtonClick();
                setMobileMenuOpen(false);
                setPaytableOpen(true);
              }}
            >
              <BookOpen size={20} className="card-icon" />
              <div className="card-txt">
                <strong>Paytable &amp; Rules</strong>
                <small>15 Paylines &amp; Symbol Values</small>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Main Slot Machine Stage: Left Guardian + Center Cabinet + Right Guardian */}
      <main className={`slot-stage-container ${stageStoneQuake ? 'stage-stone-quake' : ''}`}>
        {/* Left Guardian Character (Anubis on his Pedestal) */}
        <aside
          className={`anubis-guardian-column left-col ${
            guardianAction ? 'anubis-action-surge' : ''
          } guardian-charge-stage-${anubisCharge} ${
            anubisCharge === 0 && guardianUnisonDance !== 'badtimes' ? 'guardian-charge-stone-statue' : ''
          } ${anubisBreakout ? `guardian-stone-breaking breakout-phase-${anubisBreakout.phase}` : ''} ${
            anubisCharge === 1 ? 'guardian-charge-alive' : ''
          } ${
            anubisCharge === 2 ? 'guardian-charge-eyes-lit' : ''
          } ${anubisCharge === 3 ? 'guardian-charge-orbs-manifest' : ''} ${
            anubisCharge >= 4 ? 'guardian-charge-overcharged' : ''
          } ${guardianStrikeEvent ? 'guardian-charge-strike' : ''} ${
            anubisPowerUp ? 'guardian-pedestal-powerup-surge anubis-powerup-active' : ''
          } ${anubisMartialMove ? `guardian-martial-active guardian-martial-${anubisMartialMove}` : ''} ${
            anubisAcroFx ? 'guardian-acro-playing' : ''
          } ${guardianUnisonDance ? `guardian-unison-sync guardian-unison-mode-${guardianUnisonDance}` : ''} guardian-aura-${relicAlbum.view.equippedAura}`}
          onClick={() => {
            const performed = triggerGuardianAcrobatics('left', null, {
              showBadge: true,
              playAudio: true,
              interactiveTap: true,
              intensity: 1.05,
            });
            if (anubisCharge >= 2) {
              setAnubisSeqTick((t) => t + 1);
            }
            relicAlbumRef.current?.onGuardianTap();
            advanceFtueRef.current?.('guardian');
            if (performed === 'stoneTremor') {
              setStatusMessage(
                '🗿 LORD ANUBIS IS SEALED IN STONE (STAGE 0/4) — LAND WINS & RELICS TO AWAKEN HIS MARTIAL ARTS!'
              );
              if (typeof window !== 'undefined' && window.innerHeight <= 600) {
                openGuardianShowcase('left', 'SEALED IN STONE');
              }
            } else {
              const moveLabel = anubisActiveSeqLabel || ACROBATICS_MOVES[performed]?.label || 'TAI CHI FLOW';
              setStatusMessage(
                `⚡ LORD ANUBIS FLOWS INTO ${moveLabel}! (STAGE ${anubisCharge}/4 — TAP TO CYCLE SEQUENCES)`
              );
              if (typeof window !== 'undefined' && window.innerHeight <= 600) {
                openGuardianShowcase('left', moveLabel);
              }
            }
          }}
          title={`Lord Anubis — Stage ${anubisCharge}/4 (Click to cycle Tai Chi, Liquid & Street Dance sequences!)`}
          style={{ cursor: 'pointer' }}
        >
          {/* Pedestal Power-Up Vertical Energy Surge Effect */}
          {anubisPowerUp && (
            <div className="guardian-pedestal-fx-wrap anubis-fx">
              <div className="guardian-pedestal-light-pillar" />
              <div className="guardian-pedestal-shock-ring ring-1" />
              <div className="guardian-pedestal-shock-ring ring-2" />
              {!anubisBreakout && (
                <div className="guardian-pedestal-badge anubis-badge">
                  <Zap size={14} className="badge-icon" />
                  <span>{anubisPowerUp.badge}</span>
                </div>
              )}
            </div>
          )}
          {anubisMartialMove && <div className="guardian-martial-shockwave" />}

          <div className="anubis-guardian-figure">
            <div ref={anubisAcrobaticsRef} className="guardian-acrobatics-rig left-rig">
              {/* Soft Ambient Backdrop Aura strictly behind character (z-index: 0) */}
              {(anubisCharge >= 1 || guardianUnisonDance === 'badtimes') && (
                <div className="guardian-living-aura anubis-living-aura" />
              )}
              {/* Stage 2+ Subtle Sacred Chakra Halo strictly behind character */}
              {anubisCharge >= 2 && (
                <div className="guardian-stage-2-halo-ring anubis-halo-ring" />
              )}
              {/* Stage 4+ Crown Halo strictly behind character */}
              {anubisCharge >= 4 && (
                <div className="guardian-stage-4-crown-halo anubis-crown-halo" />
              )}
              {anubisCharge >= 1 || guardianUnisonDance === 'badtimes' ? (
                <div
                  className={`guardian-live-figure-layer ${
                    anubisBreakout?.phase === 'cracking'
                      ? 'is-preloading-under-stone'
                      : anubisBreakout?.phase === 'shattering'
                      ? 'guardian-live-emerging is-anubis'
                      : ''
                  }`}
                >
                  <GuardianMotionVideo
                    guardian="anubis"
                    webmSrc="/assets/videos/anubis_martial_flow.webm"
                    mp4Src="/assets/videos/anubis_martial_flow.mp4"
                    stage={Math.max(1, anubisCharge)}
                    unisonMode={guardianUnisonDance}
                    syncEpoch={guardianUnisonSyncEpoch}
                    sequenceAdvanceTick={anubisSeqTick}
                    onSequenceChange={(seq) => setAnubisActiveSeqLabel(seq?.label || '')}
                    alt={GUARDIANS.left.name}
                    className={`guardian-body-img neon-char-filter ${
                      anubisCharge >= 4
                        ? 'guardian-apex-overcharged'
                        : anubisCharge === 3
                        ? 'guardian-perched-charged'
                        : anubisCharge === 2
                        ? 'guardian-stage-2-armored'
                        : ''
                    }`}
                    fallback={
                      <img
                        ref={setLowFetchPriorityRef}
                        src={GUARDIANS.left.bodyImage}
                        alt={GUARDIANS.left.name}
                        className="guardian-body-img neon-char-filter"
                        draggable={false}
                        decoding="async"
                      />
                    }
                  />
                </div>
              ) : (
                <GuardianStoneStatueImage
                  guardian="anubis"
                  alt={GUARDIANS.left.name}
                  className="guardian-body-img neon-char-filter"
                />
              )}
              {(anubisCharge === 0 && guardianUnisonDance !== 'badtimes') || anubisBreakout ? (
                <GuardianStoneBreakoutShell
                  guardian="anubis"
                  phase={anubisBreakout ? anubisBreakout.phase : 'dormant'}
                  alt={GUARDIANS.left.name}
                />
              ) : null}
              {anubisCharge === 1 && !anubisAcroFx && GUARDIANS.left.eyesClosedImage && (
                <img
                  src={GUARDIANS.left.eyesClosedImage}
                  alt=""
                  className="guardian-blink-overlay neon-char-filter"
                  draggable={false}
                />
              )}
            </div>
            {/* GSAP-Synchronized Kinetic Kick-Slash & Flip Trail FX */}
            <GuardianAcrobaticsFx side="left" activeMove={anubisAcroFx} />
          </div>
          <div className="guardian-pedestal-plaque">
            <img
              src={GUARDIANS.plaqueFrameImage}
              alt=""
              className="neon-frame-filter"
              draggable={false}
            />
            <div className="guardian-plaque-txt">
              <span>
                {anubisCharge === 0
                  ? 'STAGE 0/4 • STATUE'
                  : anubisCharge === 1
                  ? 'STAGE 1/4 • AWAKENED'
                  : anubisCharge === 2
                  ? 'STAGE 2/4 • DIVINE ARMOR'
                  : anubisCharge === 3
                  ? 'STAGE 3/4 • PLASMA ORB'
                  : 'STAGE 4/4 • APEX GOD'}
              </span>
              <strong>
                {anubisCharge === 0
                  ? 'DORMANT STONE'
                  : anubisCharge === 1
                  ? 'LIVING DEITY'
                  : anubisCharge === 2
                  ? 'EYES IGNITED'
                  : anubisCharge === 3
                  ? 'ORB MANIFEST'
                  : 'MAX OVERCHARGE'}
              </strong>
              <div className="guardian-stage-pips-row anubis-pips" aria-label={`Anubis Stage ${anubisCharge} of 4`}>
                {[1, 2, 3, 4].map((pipIdx) => (
                  <span
                    key={pipIdx}
                    className={`guardian-stage-pip ${anubisCharge >= pipIdx ? 'active' : ''} ${
                      anubisCharge === 4 ? 'apex-full' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="guardian-floor-runes" />
        </aside>

        {/* Center Slot Machine Cabinet */}
        <section className="slot-cabinet-wrapper">
          {/* 2026 Volumetric Temple Light & 3D Gold Dust Engine */}
          <AmbientAtmosphere
            isSpinning={isSpinning}
            paused={showSplash}
            hasWin={winningLines.length > 0}
            intensity={flowStreak >= 3 ? 1.4 : 1.0}
          />

          {/* Server-Authoritative 4-Tier Jackpot Display Marquee */}
          <div className="casino-jackpots-strip">
            <JackpotMarqueeBar
              currencyMode={currencyMode}
              currentBet={currentBet}
              isSpinning={isSpinning}
              hasWin={winningLines.length > 0 || Boolean(activeJackpotWin)}
              livePools={liveJackpotPools[currencyMode]}
              activeJackpotTier={activeJackpotWin?.tierId || null}
              onOpenRules={() => {
                setPaytableInitialTab('jackpots');
                setPaytableOpen(true);
              }}
            />
          </div>

          {/* Unified Pharaoh's Momentum, Goal-Gradient & Ethical Agency Strip */}
          {!showSplash && (
            <PharaohMomentumStrip
              momentum={momentumState}
              comfortProfileId={comfortProfileId}
              onCycleComfortProfile={handleCycleComfortProfile}
              onNavigate={handleMomentumNavigate}
              onOpenSessionSummary={() => setExperienceModalOpen(true)}
              isSpinning={isSpinning}
            />
          )}

          {/* Mobile Portrait Guardian Companion Bar — Keeps Lord Anubis & Queen Bastet Visible in Vertical Mode */}
          <div className="mobile-portrait-guardians-bar">
            <button
              type="button"
              className={`mpg-companion-pill mpg-anubis stage-${anubisCharge} ${anubisPowerUp ? 'mpg-surge' : ''}`}
              onClick={() => {
                const performed = triggerGuardianAcrobatics('left', null, {
                  showBadge: true,
                  playAudio: true,
                  interactiveTap: true,
                  intensity: 1.0,
                });
                relicAlbumRef.current?.onGuardianTap();
                advanceFtueRef.current?.('guardian');
                if (performed === 'stoneTremor') {
                  setStatusMessage('🗿 LORD ANUBIS IS SEALED IN STONE (0/4) — LAND WINS TO AWAKEN HIM!');
                  openGuardianShowcase('left', 'SEALED IN STONE');
                } else {
                  const moveLabel = anubisActiveSeqLabel || ACROBATICS_MOVES[performed]?.label || 'MARTIAL FLIP';
                  setStatusMessage(`⚡ LORD ANUBIS PERFORMS ${moveLabel}! (STAGE ${anubisCharge}/4)`);
                  openGuardianShowcase('left', moveLabel);
                }
              }}
              title={`Lord Anubis — Stage ${anubisCharge}/4`}
            >
              <span className="mpg-avatar-wrap">
                <img
                  ref={anubisCompactAcroRef}
                  src={
                    anubisCharge === 0 && GUARDIANS.left.stoneStatueImage
                      ? GUARDIANS.left.stoneStatueImage
                      : anubisCharge >= 4 && GUARDIANS.left.apexBodyImage
                      ? GUARDIANS.left.apexBodyImage
                      : anubisCharge === 3 && GUARDIANS.left.chargedBodyImage
                      ? GUARDIANS.left.chargedBodyImage
                      : anubisCharge === 2 && GUARDIANS.left.tallColumnImage
                      ? GUARDIANS.left.tallColumnImage
                      : GUARDIANS.left.bodyImage
                  }
                  alt="Lord Anubis"
                  className="mpg-avatar-img"
                  draggable={false}
                />
                <GuardianElementalFx variant="electricity" stage={anubisCharge} compact />
              </span>
              <div className="mpg-meta">
                <span className="mpg-name">⚡ LORD ANUBIS</span>
                <span className="mpg-stage">
                  STAGE {anubisCharge}/4 •{' '}
                  {anubisCharge === 0
                    ? 'STONE'
                    : anubisCharge === 1
                    ? 'ALIVE'
                    : anubisCharge === 2
                    ? 'ARMOR'
                    : anubisCharge === 3
                    ? 'ORB'
                    : 'APEX!'}
                </span>
                <div className="guardian-stage-pips-row anubis-pips mpg-pips">
                  {[1, 2, 3, 4].map((pipIdx) => (
                    <span
                      key={pipIdx}
                      className={`guardian-stage-pip ${anubisCharge >= pipIdx ? 'active' : ''} ${
                        anubisCharge === 4 ? 'apex-full' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
            </button>

            <button
              type="button"
              className={`mpg-companion-pill mpg-bastet stage-${bastetCharge} ${bastetPowerUp ? 'mpg-surge' : ''}`}
              onClick={() => {
                const performed = triggerGuardianAcrobatics('right', null, {
                  showBadge: true,
                  playAudio: true,
                  interactiveTap: true,
                  intensity: 1.0,
                });
                relicAlbumRef.current?.onGuardianTap();
                advanceFtueRef.current?.('guardian');
                if (performed === 'stoneTremor') {
                  setStatusMessage('🗿 QUEEN BASTET IS SEALED IN STONE (0/4) — LAND WINS TO AWAKEN HER!');
                  openGuardianShowcase('right', 'SEALED IN STONE');
                } else {
                  const moveLabel = bastetActiveSeqLabel || ACROBATICS_MOVES[performed]?.label || 'MARTIAL FLIP';
                  setStatusMessage(`🌸 QUEEN BASTET PERFORMS ${moveLabel}! (STAGE ${bastetCharge}/4)`);
                  openGuardianShowcase('right', moveLabel);
                }
              }}
              title={`Queen Bastet — Stage ${bastetCharge}/4`}
            >
              <div className="mpg-meta mpg-meta-right">
                <span className="mpg-name">QUEEN BASTET 🌸</span>
                <span className="mpg-stage">
                  STAGE {bastetCharge}/4 •{' '}
                  {bastetCharge === 0
                    ? 'STONE'
                    : bastetCharge === 1
                    ? 'ALIVE'
                    : bastetCharge === 2
                    ? 'ARMOR'
                    : bastetCharge === 3
                    ? 'ORB'
                    : 'APEX!'}
                </span>
                <div className="guardian-stage-pips-row bastet-pips mpg-pips">
                  {[1, 2, 3, 4].map((pipIdx) => (
                    <span
                      key={pipIdx}
                      className={`guardian-stage-pip ${bastetCharge >= pipIdx ? 'active' : ''} ${
                        bastetCharge === 4 ? 'apex-full' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
              <span className="mpg-avatar-wrap">
                <img
                  ref={bastetCompactAcroRef}
                  src={
                    bastetCharge === 0 && GUARDIANS.right.stoneStatueImage
                      ? GUARDIANS.right.stoneStatueImage
                      : bastetCharge >= 4 && GUARDIANS.right.apexBodyImage
                      ? GUARDIANS.right.apexBodyImage
                      : bastetCharge >= 2 && GUARDIANS.right.chargedBodyImage
                      ? GUARDIANS.right.chargedBodyImage
                      : GUARDIANS.right.bodyImage
                  }
                  alt="Queen Bastet"
                  className="mpg-avatar-img"
                  draggable={false}
                />
                <GuardianElementalFx variant="fire" stage={bastetCharge} compact />
              </span>
            </button>
          </div>

          {/* 3D Slot Cabinet Container sized deterministically inside flex stage */}
          <div ref={cabinetStageSlotRef} className="reel-cabinet-stage-slot">
          <div ref={cabinetBoxRef} className={`reel-cabinet-box ${flowStreak >= 3 ? 'flow-momentum-active' : ''}`}>
            <img
              ref={setLowFetchPriorityRef}
              src={THEME_ASSETS.reelGlowImage}
              alt=""
              className="psd-reel-glow neon-fx-shift"
              draggable={false}
              decoding="async"
            />

            <img
              ref={setLowFetchPriorityRef}
              src={THEME_ASSETS.reelShadowImage}
              alt=""
              className="psd-reel-shadow"
              draggable={false}
              decoding="async"
            />

            {/* 2026 Architectural Egyptian Temple Pillars: Left & Right Bas-Relief Carved Stone & Gold Textures */}
            <CabinetPillars
              isSpinning={isSpinning}
              hasWin={winningLines.length > 0}
            />

            {/* Top Arch 3D Gold & Jewel-Toned Plaque Logo */}
            <div className="cabinet-dc-neon-logo">
              <DcLogoPlaque className="cabinet-dc-logo-img" />
            </div>

            {/* Reel Cabinet Frame */}
            <img
              ref={setLowFetchPriorityRef}
              src={THEME_ASSETS.reelFrameImage}
              alt="Reel Frame"
              className="psd-reel-frame-img neon-cabinet-filter"
              draggable={false}
              decoding="async"
            />

            {/* Engraved Nameplate on the Top Arch Beam */}
            <div className="cabinet-arch-engraving">
              <span>{CASINO_BRAND.casinoFullTitle}</span>
              <span className="arch-dot">⚡</span>
              <span>CREATED BY {String(CASINO_BRAND?.creatorName || 'DC Enterprises').toUpperCase()}</span>
              {flowStreak >= 3 && (
                <div className="flow-streak-badge">
                  <Zap size={11} className="flow-badge-zap" />
                  <span>FLOW ×{flowStreak}</span>
                </div>
              )}
            </div>

            {/* 5x3 Reel Window - Tap anywhere on reels/symbols to spin or instant stop */}
            <div
              ref={reelViewportRef}
              className={`reel-window-viewport tap-to-spin-viewport ${isSpinning ? 'reels-spinning' : 'reels-idle'}`}
              onClick={handleReelClick}
              onPointerDown={handleReelPointerDown}
              onPointerUp={handleReelPointerUp}
              onPointerCancel={handleReelPointerCancel}
              onPointerLeave={handleReelPointerCancel}
              role="button"
              tabIndex={0}
              aria-label={!isAssetsLoaded ? 'Loading Assets' : (isSpinning ? 'Instant Stop' : 'Tap Anywhere on Tiles to Spin')}
              title={!isAssetsLoaded ? 'Pre-caching 3D Relic Assets...' : (isSpinning ? 'Tap Anywhere on Tiles for Instant Stop' : 'Tap Anywhere on Tiles / Symbols to Spin')}
            >
              <PhaserReelEngine
                ref={phaserEngineRef}
                initialGrid={initialGrid}
                initialExpandedCols={initialExpandedCols}
                spinTrigger={spinTrigger}
                onColumnStop={handleColumnStop}
                onSpinComplete={handleSpinComplete}
                onSlamStop={handleSlamStop}
                winningLines={winningLines}
                winningCells={winningCells}
                activeWinLineIdx={activeWinLineIdx}
                selectedLines={selectedLines}
                linesPreviewTrigger={linesPreviewTrigger}
                isSplashActive={showSplash}
              />
              <PixiSpinFxOverlay
                isSpinning={isSpinning}
                winningCells={winningCells}
              />

              {/* 2026 Curved OLED Glass Overlay, Perimeter LEDs & 24K Micro-Filigree Corners */}
              <CabinetGlassOverlay
                isSpinning={isSpinning}
                hasWin={winningLines.length > 0}
              />

              {/* Floating Spin Error / Refusal Toast (visible even in compact landscape where status pediment is hidden) */}
              {spinAlertToast && (
                <div className="spin-alert-toast" role="status" aria-live="polite">
                  {spinAlertToast}
                </div>
              )}

              {/* Floating Coin Win Badge with Golden Orbit */}
              {floatingWinText && (
                <div key={floatingWinKey} className="floating-win-flyup">
                  <span className="flyup-star">★</span>
                  <span>{floatingWinText}</span>
                  <span className="flyup-star">★</span>
                </div>
              )}

              {/* Real-Time Win Celebration Image & Animation Plaque */}
              <WinCelebrationSplash
                winAmount={winSplashAmount}
                currencyMode={currencyMode}
                betAmount={Math.max(currentBet, currentLineBet * 15)}
                spinId={spinId}
                onClose={handleCloseWinSplash}
              />
            </div>

            {/* Bottom Control Bar */}
            <div className="psd-bottom-control-bar">
              <img
                src="/assets/psd/ui_base_bar.png"
                alt=""
                className="psd-ui-base-img neon-ui-filter"
                draggable={false}
              />

              {/* Left Section: LINES & BET */}
              <div className="psd-ui-left-controls">
                <div className="psd-stat-block lines-block">
                  <img
                    src="/assets/psd/label_lines.png"
                    alt="LINES"
                    className="psd-label-img neon-label-glow"
                    draggable={false}
                  />
                  <div className="psd-Selector-row">
                    <button
                      type="button"
                      className="psd-arrow-btn"
                      onClick={() => handleLinesChange(-1)}
                      onMouseEnter={() => soundEngine.playButtonHover()}
                      disabled={isSpinning || selectedLinesIdx <= 0}
                      aria-label="Decrease Lines"
                      title="Decrease Paylines (1, 2, 5, 10, 15)"
                    >
                      <img
                        src="/assets/psd/arrow_left.png"
                        alt="<"
                        className="neon-label-glow"
                        draggable={false}
                      />
                    </button>
                    <span
                      className="psd-stat-value lines-display"
                      onClick={() => !isSpinning && setLinesPreviewTrigger(Date.now())}
                      title="Click to preview active paylines on the reels"
                      style={{ cursor: 'pointer' }}
                    >
                      {selectedLines}
                    </span>
                    <button
                      type="button"
                      className="psd-arrow-btn"
                      onClick={() => handleLinesChange(1)}
                      onMouseEnter={() => soundEngine.playButtonHover()}
                      disabled={isSpinning || selectedLinesIdx >= LINE_OPTIONS.length - 1}
                      aria-label="Increase Lines"
                      title="Increase Paylines (1, 2, 5, 10, 15)"
                    >
                      <img
                        src="/assets/psd/arrow_right.png"
                        alt=">"
                        className="neon-label-glow"
                        draggable={false}
                      />
                    </button>
                  </div>
                </div>

                <div className="psd-stat-block bet-block">
                  <img
                    src="/assets/psd/label_bet.png"
                    alt="BET"
                    className="psd-label-img neon-label-glow"
                    draggable={false}
                  />
                  <div className="psd-Selector-row">
                    <button
                      type="button"
                      className="psd-arrow-btn"
                      onClick={() => handleBetChange(-1)}
                      onMouseEnter={() => soundEngine.playButtonHover()}
                      disabled={isSpinning || lineBetIdx <= 0}
                      aria-label="Decrease Bet"
                      title="Decrease Bet Per Line (.25, .50, 1, 2, 5, 10, 25, 50)"
                    >
                      <img
                        src="/assets/psd/arrow_left.png"
                        alt="<"
                        className="neon-label-glow"
                        draggable={false}
                      />
                    </button>
                    <div className="psd-bet-stacked-display">
                      <span className="psd-stat-value bet-display">
                        {currencyMode === 'SC'
                          ? `$${formatCoinValue(totalBetSC)}`
                          : totalBetGC.toLocaleString()}
                      </span>
                      <span className="psd-bet-subtext">
                        {currencyMode === 'SC'
                          ? `($${formatCoinValue(lineBetSC)} × ${selectedLines})`
                          : `(${lineBetGC.toLocaleString()} × ${selectedLines})`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="psd-arrow-btn"
                      onClick={() => handleBetChange(1)}
                      onMouseEnter={() => soundEngine.playButtonHover()}
                      disabled={isSpinning || lineBetIdx >= activeLineBetTiers.length - 1}
                      aria-label="Increase Bet"
                      title="Increase Bet Per Line (.25, .50, 1, 2, 5, 10, 25, 50)"
                    >
                      <img
                        src="/assets/psd/arrow_right.png"
                        alt=">"
                        className="neon-label-glow"
                        draggable={false}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Center Button Group: AUTOPLAY + SPIN + MAX BET */}
              <div className="psd-ui-center-buttons">
                <button
                  className={`psd-wing-btn autoplay-wing ${
                    autoPlayCount > 0 ? 'active-auto' : ''
                  }`}
                  onClick={handleAutoPlayToggle}
                  onMouseEnter={() => soundEngine.playButtonHover()}
                >
                  <img
                    src="/assets/psd/btn_autoplay.png"
                    alt=""
                    className="wing-btn-bg neon-wing-filter"
                    draggable={false}
                  />
                  {autoPlayCount > 0 ? (
                    <span className="wing-btn-live-text">STOP ({autoPlayCount})</span>
                  ) : (
                    <img
                      src="/assets/psd/label_autoplay.png"
                      alt="AUTO PLAY"
                      className="wing-btn-label"
                      draggable={false}
                    />
                  )}
                </button>

                <button
                  className={`psd-spin-button ${isSpinning ? 'spinning' : ''} ${
                    isGuardianSequenceActive ? 'guardian-sequence-active' : ''
                  } ${!isAssetsLoaded ? 'assets-loading' : ''}`}
                  onClick={() => triggerSpin()}
                  disabled={!isAssetsLoaded}
                  onPointerDown={() => { isHoldingSpinRef.current = true; }}
                  onPointerUp={() => { isHoldingSpinRef.current = false; }}
                  onPointerLeave={() => { isHoldingSpinRef.current = false; }}
                  aria-label={
                    !isAssetsLoaded
                      ? 'Loading Assets'
                      : isGuardianSequenceActive
                      ? 'Fast-Forward Guardian Animation'
                      : isSpinning
                      ? 'Instant Stop'
                      : 'Spin Reels'
                  }
                  title={
                    !isAssetsLoaded
                      ? 'Pre-caching 3D Relic Assets...'
                      : isGuardianSequenceActive
                      ? 'Click or Press Spacebar to Fast-Forward Guardian Power-Up & Cascade!'
                      : isSpinning
                      ? 'Instant Stop (Spacebar)'
                      : 'Spin Reels (Hold Spacebar or Click for Continuous Flow)'
                  }
                >
                  {spinId > 0 && <div key={spinId} className="spin-shockwave-ring active" />}
                  <img
                    src="/assets/psd/btn_spin_glow.png"
                    alt=""
                    className="spin-btn-glow neon-spin-filter"
                    draggable={false}
                  />
                  <img
                    src="/assets/psd/btn_spin_base.png"
                    alt=""
                    className="spin-btn-base neon-spin-filter"
                    draggable={false}
                  />
                  <img
                    src="/assets/psd/btn_spin_icon.png"
                    alt="SPIN"
                    className="spin-btn-icon"
                    draggable={false}
                  />
                </button>

                <button
                  className="psd-wing-btn maxbet-wing"
                  onClick={handleMaxBet}
                  onMouseEnter={() => soundEngine.playButtonHover()}
                  disabled={isSpinning}
                >
                  <img
                    src="/assets/psd/btn_max_bet.png"
                    alt=""
                    className="wing-btn-bg neon-wing-filter"
                    draggable={false}
                  />
                  <img
                    src="/assets/psd/label_max_bet.png"
                    alt="MAX BET"
                    className="wing-btn-label"
                    draggable={false}
                  />
                </button>
              </div>

              {/* Right Section: WIN & COINS */}
              <div className="psd-ui-right-controls">
                <div className="psd-stat-block win-block">
                  <img
                    src="/assets/psd/label_win.png"
                    alt="WIN"
                    className="psd-label-img neon-label-glow"
                    draggable={false}
                  />
                  <div className="psd-stat-value win-display">
                    {lastWinCoins > 0
                      ? currencyMode === 'SC'
                        ? `$${formatCoinValue(lastWinCoins)}`
                        : lastWinCoins.toLocaleString()
                      : '0'}
                  </div>
                </div>

                <div className="psd-stat-block coins-block">
                  <img
                    src="/assets/psd/label_coins.png"
                    alt="COINS"
                    className="psd-label-img neon-label-glow"
                    draggable={false}
                  />
                  <div className="psd-coins-row">
                    <div className="psd-stat-value coins-number">
                      {currencyMode === 'SC'
                        ? `$${formatCoinValue(sweepsCoins)}`
                        : goldCoins.toLocaleString()}
                    </div>
                    <span className={`psd-curr-badge ${String(currencyMode || 'gc').toLowerCase()}-badge`}>
                      {currencyMode}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>

          {/* 3D Bonus Collector Meter & Live Verified Winning Combination Pill */}
          <div className="cabinet-bonus-and-win-bar">
            <div
              className={`scarab-collector-meter ${bonusMeter >= BONUS_METER_GOAL || collectorCelebrationOpen ? 'full-celebration' : ''}`}
              onClick={handleCollectorClick}
              title="Land Wilds (+1) or 3D Bonus Symbols (+2) to charge! Click anytime to preview the 3D Bonus Games or Celebration!"
            >
              <img
                src={THEME_COPY.collectorMeterIcon}
                alt="Bonus Collector"
                className="meter-scarab-3d-icon"
                draggable={false}
              />
              <div className="meter-body">
                <div className="meter-header-row">
                  <span className="meter-title">{THEME_COPY.collectorMeterTitle}</span>
                  <span className="meter-count">
                    {bonusMeter} / {BONUS_METER_GOAL} {THEME_COPY.collectorMeterUnit} {bonusMeter >= BONUS_METER_GOAL ? '• FULL!' : `(2× MULT AT ${BONUS_METER_GOAL})`}
                  </span>
                </div>
                <div className="meter-gem-pips">
                  {Array.from({ length: BONUS_METER_GOAL }, (_, idx) => (
                    <span
                      key={idx}
                      className={`meter-gem-pip ${idx < bonusMeter ? 'charged' : ''}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {winningLines.length > 0 ? (
              (() => {
                const activeW = winningLines[activeWinLineIdx % winningLines.length];
                return (
                  <div
                    className="verified-win-pill"
                    style={{ borderColor: activeW?.line?.color || '#ffd700' }}
                  >
                    <CheckCircle2 size={15} className="verified-icon" />
                    <span>
                      {activeW.isScatter
                        ? `SCATTER BONUS: ${activeW.matchCount}× ${
                            activeW.symbol.name
                          } = +${
                            currencyMode === 'SC'
                              ? `$${formatCoinValue(activeW.lineWinSC ?? (activeW.lineWin / Math.max(1, totalBetGC)) * currentBetSC)} SC`
                              : `${activeW.lineWin.toLocaleString()} GC`
                          }`
                        : `LINE #${activeW.line.id} (${activeW.line.name}): ${
                            activeW.matchCount
                          }× ${activeW.symbol.name}${
                            activeW.wildMultiplier > 1 ? ' [2× WILD]' : ''
                          } = +${
                            currencyMode === 'SC'
                              ? `$${formatCoinValue(activeW.lineWinSC ?? (activeW.lineWin / Math.max(1, totalBetGC)) * currentBetSC)} SC`
                              : `${activeW.lineWin.toLocaleString()} GC`
                          } (${
                            (activeWinLineIdx % winningLines.length) + 1
                          }/${winningLines.length})`}
                    </span>
                  </div>
                );
              })()
            ) : (
              <div className="verified-win-pill idle-pill">
                <Gem size={14} />
                <span>{THEME_COPY.idleBreakdownHint}</span>
              </div>
            )}
          </div>

          {/* Lower Cabinet Ticker & Pediment */}
          <div className="cabinet-status-pediment">
            <div className="pediment-win-box">
              <span className="pediment-label">LAST WIN</span>
              {lastWinCoins > 0 ? (
                <div className="neon-psd-digits">
                  <PsdGoldNumber value={lastWinCoins} height={28} gap={-2} />
                </div>
              ) : (
                <span className="pediment-zero">0 COINS</span>
              )}
            </div>

            <div className="pediment-ticker">
              <Sparkles size={15} className="ticker-sparkle" />
              <span>{statusMessage}</span>
            </div>

            <div className="pediment-cash-box">
              <span className="pediment-label">
                {currencyMode === 'SC' ? 'REAL CASH PRIZES' : 'SOCIAL PLAY (GC)'}
              </span>
              <span className="pediment-cash-val">
                {currencyMode === 'SC'
                  ? `$${sweepsCoins.toFixed(2)} USD`
                  : `${goldCoins.toLocaleString()} GC`}
              </span>
            </div>
          </div>
        </section>

        {/* Right Guardian Character (Bastet on her Pedestal) */}
        <aside
          className={`anubis-guardian-column right-col ${
            guardianAction ? 'anubis-action-surge' : ''
          } guardian-charge-stage-${bastetCharge} ${
            bastetCharge === 0 && guardianUnisonDance !== 'badtimes' ? 'guardian-charge-stone-statue' : ''
          } ${bastetBreakout ? `guardian-stone-breaking breakout-phase-${bastetBreakout.phase}` : ''} ${
            bastetCharge === 1 ? 'guardian-charge-alive' : ''
          } ${
            bastetCharge === 2 ? 'guardian-charge-eyes-lit' : ''
          } ${bastetCharge === 3 ? 'guardian-charge-orbs-manifest' : ''} ${
            bastetCharge >= 4 ? 'guardian-charge-overcharged' : ''
          } ${guardianStrikeEvent ? 'guardian-charge-strike' : ''} ${
            bastetPowerUp ? 'guardian-pedestal-powerup-surge bastet-powerup-active' : ''
          } ${bastetMartialMove ? `guardian-martial-active guardian-martial-${bastetMartialMove}` : ''} ${
            bastetAcroFx ? 'guardian-acro-playing' : ''
          } ${guardianUnisonDance ? `guardian-unison-sync guardian-unison-mode-${guardianUnisonDance}` : ''} guardian-aura-${relicAlbum.view.equippedAura}`}
          onClick={() => {
            const performed = triggerGuardianAcrobatics('right', null, {
              showBadge: true,
              playAudio: true,
              interactiveTap: true,
              intensity: 1.05,
            });
            if (bastetCharge >= 2) {
              setBastetSeqTick((t) => t + 1);
            }
            relicAlbumRef.current?.onGuardianTap();
            advanceFtueRef.current?.('guardian');
            if (performed === 'stoneTremor') {
              setStatusMessage(
                '🗿 QUEEN BASTET IS SEALED IN STONE (STAGE 0/4) — LAND WINS & RELICS TO AWAKEN HER MARTIAL ARTS!'
              );
              if (typeof window !== 'undefined' && window.innerHeight <= 600) {
                openGuardianShowcase('right', 'SEALED IN STONE');
              }
            } else {
              const moveLabel = bastetActiveSeqLabel || ACROBATICS_MOVES[performed]?.label || 'TAI CHI FLOW';
              setStatusMessage(
                `🌸 QUEEN BASTET FLOWS INTO ${moveLabel}! (STAGE ${bastetCharge}/4 — TAP TO CYCLE SEQUENCES)`
              );
              if (typeof window !== 'undefined' && window.innerHeight <= 600) {
                openGuardianShowcase('right', moveLabel);
              }
            }
          }}
          title={`Queen Bastet — Stage ${bastetCharge}/4 (Click to cycle Tai Chi, Liquid & Street Dance sequences!)`}
          style={{ cursor: 'pointer' }}
        >
          {/* Pedestal Power-Up Vertical Solar Fire Surge Effect */}
          {bastetPowerUp && (
            <div className="guardian-pedestal-fx-wrap bastet-fx">
              <div className="guardian-pedestal-light-pillar" />
              <div className="guardian-pedestal-shock-ring ring-1" />
              <div className="guardian-pedestal-shock-ring ring-2" />
              {!bastetBreakout && (
                <div className="guardian-pedestal-badge bastet-badge">
                  <Flame size={14} className="badge-icon" />
                  <span>{bastetPowerUp.badge}</span>
                </div>
              )}
            </div>
          )}
          {bastetMartialMove && <div className="guardian-martial-shockwave" />}

          <div className="anubis-guardian-figure bastet-figure">
            <div ref={bastetAcrobaticsRef} className="guardian-acrobatics-rig right-rig">
              {/* Soft Ambient Backdrop Aura strictly behind character (z-index: 0) */}
              {(bastetCharge >= 1 || guardianUnisonDance === 'badtimes') && (
                <div className="guardian-living-aura bastet-living-aura" />
              )}
              {/* Stage 2+ Subtle Sacred Solar Halo strictly behind character */}
              {bastetCharge >= 2 && (
                <div className="guardian-stage-2-halo-ring bastet-halo-ring" />
              )}
              {/* Stage 4+ Crown Halo strictly behind character */}
              {bastetCharge >= 4 && (
                <div className="guardian-stage-4-crown-halo bastet-crown-halo" />
              )}
              {bastetCharge >= 1 || guardianUnisonDance === 'badtimes' ? (
                <div
                  className={`guardian-live-figure-layer ${
                    bastetBreakout?.phase === 'cracking'
                      ? 'is-preloading-under-stone'
                      : bastetBreakout?.phase === 'shattering'
                      ? 'guardian-live-emerging is-bastet'
                      : ''
                  }`}
                >
                  <GuardianMotionVideo
                    guardian="bastet"
                    webmSrc="/assets/videos/bastet_dance_flow.webm"
                    mp4Src="/assets/videos/bastet_dance_flow.mp4"
                    stage={Math.max(1, bastetCharge)}
                    unisonMode={guardianUnisonDance}
                    syncEpoch={guardianUnisonSyncEpoch}
                    sequenceAdvanceTick={bastetSeqTick}
                    onSequenceChange={(seq) => setBastetActiveSeqLabel(seq?.label || '')}
                    alt={GUARDIANS.right.name}
                    className={`guardian-body-img bastet-guardian-img ${
                      bastetCharge >= 4
                        ? 'guardian-apex-overcharged'
                        : bastetCharge === 3
                        ? 'guardian-perched-charged'
                        : bastetCharge === 2
                        ? 'guardian-stage-2-armored'
                        : ''
                    }`}
                    fallback={
                      <NeonKeyedImage
                        src={GUARDIANS.right.bodyImage}
                        alt={GUARDIANS.right.name}
                        className="guardian-body-img bastet-guardian-img"
                        threshold={26}
                        feather={44}
                      />
                    }
                  />
                </div>
              ) : (
                <GuardianStoneStatueImage
                  guardian="bastet"
                  alt={GUARDIANS.right.name}
                  className="guardian-body-img bastet-guardian-img"
                />
              )}
              {(bastetCharge === 0 && guardianUnisonDance !== 'badtimes') || bastetBreakout ? (
                <GuardianStoneBreakoutShell
                  guardian="bastet"
                  phase={bastetBreakout ? bastetBreakout.phase : 'dormant'}
                  alt={GUARDIANS.right.name}
                />
              ) : null}
              {bastetCharge === 1 && !bastetAcroFx && GUARDIANS.right.eyesClosedImage && (
                <img
                  src={GUARDIANS.right.eyesClosedImage}
                  alt=""
                  className="guardian-blink-overlay neon-char-filter"
                  draggable={false}
                />
              )}
            </div>
            {/* GSAP-Synchronized Kinetic Kick-Slash & Flip Trail FX */}
            <GuardianAcrobaticsFx side="right" activeMove={bastetAcroFx} />
          </div>
          <div className="guardian-pedestal-plaque">
            <img
              src={GUARDIANS.plaqueFrameImage}
              alt=""
              className="neon-frame-filter"
              draggable={false}
            />
            <div className="guardian-plaque-txt">
              <span>
                {bastetCharge === 0
                  ? 'STAGE 0/4 • STATUE'
                  : bastetCharge === 1
                  ? 'STAGE 1/4 • AWAKENED'
                  : bastetCharge === 2
                  ? 'STAGE 2/4 • SOLAR ARMOR'
                  : bastetCharge === 3
                  ? 'STAGE 3/4 • SUNFIRE ORB'
                  : 'STAGE 4/4 • APEX GODDESS'}
              </span>
              <strong>
                {bastetCharge === 0
                  ? 'DORMANT STONE'
                  : bastetCharge === 1
                  ? 'LIVING DEITY'
                  : bastetCharge === 2
                  ? 'EYES IGNITED'
                  : bastetCharge === 3
                  ? 'ORB MANIFEST'
                  : 'MAX OVERCHARGE'}
              </strong>
              <div className="guardian-stage-pips-row bastet-pips" aria-label={`Bastet Stage ${bastetCharge} of 4`}>
                {[1, 2, 3, 4].map((pipIdx) => (
                  <span
                    key={pipIdx}
                    className={`guardian-stage-pip ${bastetCharge >= pipIdx ? 'active' : ''} ${
                      bastetCharge === 4 ? 'apex-full' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="guardian-floor-runes" />
        </aside>

        {/* 2026 Guardian Dynamic Lightning & Fire Projectile Strike Overlay */}
        <GuardianLightningStrike
          strikeEvent={guardianStrikeEvent}
          onComplete={handleClearGuardianStrike}
        />
        <GuardianStoneBreakoutCanvas breakoutEvents={stoneBreakoutEvents} />
      </main>

      <GuardianStoneBreakoutTheater
        event={stoneBreakoutTheater}
        onDismiss={() => setStoneBreakoutTheater(null)}
      />

      {/* 2026 Major Illumination Effect: Blinding radiant burst upon Guardian combination strike */}
      <MajorIlluminationEffect
        active={majorIlluminationActive}
        targetCells={majorIlluminationCells}
        onIlluminationPeak={() => {
          soundEngine.playWinCelebration?.();
        }}
      />

      {/* Temporary Guardian Character Spotlight Overlay (triggered by tapping Anubis or Bastet) */}
      {guardianShowcase && (() => {
        const isAnubis = guardianShowcase.guardian === 'anubis';
        const stg = guardianShowcase.stage;
        const stageLabel = isAnubis
          ? stg === 0
            ? 'STAGE 0/4 • STATUE'
            : stg === 1
            ? 'STAGE 1/4 • AWAKENED'
            : stg === 2
            ? 'STAGE 2/4 • DIVINE ARMOR'
            : stg === 3
            ? 'STAGE 3/4 • PLASMA ORB'
            : 'STAGE 4/4 • APEX GOD'
          : stg === 0
          ? 'STAGE 0/4 • STATUE'
          : stg === 1
          ? 'STAGE 1/4 • AWAKENED'
          : stg === 2
          ? 'STAGE 2/4 • SOLAR ARMOR'
          : stg === 3
          ? 'STAGE 3/4 • SUNFIRE ORB'
          : 'STAGE 4/4 • APEX GODDESS';
        const powerTitle =
          stg === 0
            ? 'DORMANT STONE'
            : stg === 1
            ? 'LIVING DEITY'
            : stg === 2
            ? 'EYES IGNITED'
            : stg === 3
            ? 'ORB MANIFEST'
            : 'MAX OVERCHARGE';
        const guardianCfg = isAnubis ? GUARDIANS.left : GUARDIANS.right;
        const staticSrc = isAnubis
          ? stg >= 4 && guardianCfg.apexBodyImage
            ? guardianCfg.apexBodyImage
            : stg === 3 && guardianCfg.chargedBodyImage
            ? guardianCfg.chargedBodyImage
            : stg === 2 && guardianCfg.tallColumnImage
            ? guardianCfg.tallColumnImage
            : guardianCfg.bodyImage
          : stg >= 4 && guardianCfg.apexBodyImage
          ? guardianCfg.apexBodyImage
          : stg >= 2 && guardianCfg.chargedBodyImage
          ? guardianCfg.chargedBodyImage
          : guardianCfg.bodyImage;

        return (
          <div
            className={`guardian-showcase-overlay ${isAnubis ? 'is-anubis' : 'is-bastet'} stage-${stg}`}
            role="dialog"
            aria-label={isAnubis ? 'Lord Anubis Spotlight' : 'Queen Bastet Spotlight'}
            onClick={closeGuardianShowcase}
          >
            <div className="guardian-showcase-card" onClick={closeGuardianShowcase}>
              <div className="guardian-showcase-header">
                <div className="guardian-showcase-title">
                  {isAnubis ? '⚡ LORD ANUBIS' : '🌸 QUEEN BASTET'}
                </div>
                <div className="guardian-showcase-subtitle">{stageLabel}</div>
                <div
                  className={`guardian-stage-pips-row ${isAnubis ? 'anubis-pips' : 'bastet-pips'} guardian-showcase-pips`}
                  aria-label={`${isAnubis ? 'Anubis' : 'Bastet'} Stage ${stg} of 4`}
                >
                  {[1, 2, 3, 4].map((pipIdx) => (
                    <span
                      key={pipIdx}
                      className={`guardian-stage-pip ${stg >= pipIdx ? 'active' : ''} ${
                        stg === 4 ? 'apex-full' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="guardian-showcase-figure-stage">
                <div className="guardian-showcase-aura" />
                {stg >= 1 ? (
                  <GuardianMotionVideo
                    key={`showcase-${guardianShowcase.guardian}-${guardianShowcase.openedAt}`}
                    guardian={guardianShowcase.guardian}
                    webmSrc={
                      isAnubis
                        ? '/assets/videos/anubis_martial_flow.webm'
                        : '/assets/videos/bastet_dance_flow.webm'
                    }
                    mp4Src={
                      isAnubis
                        ? '/assets/videos/anubis_martial_flow.mp4'
                        : '/assets/videos/bastet_dance_flow.mp4'
                    }
                    stage={Math.max(1, stg)}
                    sequenceAdvanceTick={guardianShowcase.seqTick}
                    alt={guardianCfg.name}
                    className="guardian-showcase-media"
                    fallback={
                      guardianCfg.keyedBackground ? (
                        <NeonKeyedImage
                          src={staticSrc}
                          alt={guardianCfg.name}
                          className="guardian-showcase-media"
                          threshold={26}
                          feather={44}
                        />
                      ) : (
                        <img
                          src={staticSrc}
                          alt={guardianCfg.name}
                          className="guardian-showcase-media"
                          draggable={false}
                        />
                      )
                    }
                  />
                ) : (
                  <GuardianStoneStatueImage
                    guardian={guardianShowcase.guardian}
                    alt={guardianCfg.name}
                    className="guardian-showcase-media is-stone"
                  />
                )}
              </div>

              <div className="guardian-showcase-footer">
                <div className="guardian-showcase-power-badge">
                  <strong>{powerTitle}</strong>
                  <span>
                    {stg === 0
                      ? 'LAND WINS & RELICS TO AWAKEN'
                      : guardianShowcase.moveLabel}
                  </span>
                </div>
                <div className="guardian-showcase-timer-track">
                  <div
                    key={guardianShowcase.openedAt}
                    className="guardian-showcase-timer-fill"
                  />
                </div>
                <div className="guardian-showcase-hint">
                  Returning to game… · Tap anywhere to skip
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Lazy-Loaded Secondary Modals & Bonus Overlays (Zero reconciliation cost while closed) */}
      <Suspense fallback={null}>
        {/* 2026 Guardian Bonus Celebration Modal: "BONUS!" Fanfare & Automatic Free Spins entry */}
        {guardianBonusCelebrationOpen && (
          <GuardianBonusCelebrationModal
            isOpen={guardianBonusCelebrationOpen}
            onStartFreeSpins={handleStartFreeSpinsFromGuardians}
            onStartBlacklightSpins={handleStartBlacklightFromGuardians}
            onEnterBonusVault={handleEnterBonusVaultFromGuardians}
            onLaunchCelestialOverload={() => handleLaunchCelestialOverload(0)}
            onClose={() => setGuardianBonusCelebrationOpen(false)}
            initialSpins={pendingBonusTrigger?.initialSpins || 8}
            blacklightSpins={pendingBonusTrigger?.blacklightSpins || 10}
          />
        )}

        {/* 3D Bonus Games Modal */}
        {bonusSession && (
          <BonusGameModal
            bonusSession={bonusSession}
            currentBet={bonusSession.bet || currentBet}
            coinValue={coinValue}
            currencyMode={bonusSession.currency || currencyMode}
            onCompleteBonus={handleCompleteBonus}
          />
        )}

        {/* 2026 Grand Climax: Wrath of the Gods — Celestial Overload Bonus Round (Server-Authoritative) */}
        {celestialBonusOpen && (
          <CelestialOverloadBonusModal
            isOpen={celestialBonusOpen}
            bonusSessionId={celestialSessionId}
            currentBet={celestialBonusBet}
            currencyMode={pendingBonusTrigger?.currency || currencyMode}
            onComplete={(payload) => {
              setCelestialBonusOpen(false);
              setCelestialSessionId(null);
              setPendingBonusTrigger(null);
              bonusLaunchPendingRef.current = false;
              const totalWinCoins = typeof payload === 'object' && payload !== null ? Number(payload.totalWin || 0) : 0;
              const srvBalance = typeof payload === 'object' && payload !== null ? payload.balance : null;
              if (payload?.missions) missionsRecordSpinRef.current?.(payload.missions);
              if (srvBalance) applyServerBalance(srvBalance);
              else syncFromServer();

              if (payload?.error) {
                setStatusMessage(payload.error);
              } else {
                const isSC = (payload?.currency || currencyMode) === 'SC';
                const bigWinThreshold = Math.max(currentBet, currentLineBet * 15) * 15;
                const cleanWin = isSC ? Number(totalWinCoins.toFixed(2)) : Math.round(totalWinCoins);
                if (cleanWin > 0) {
                  if (cleanWin >= bigWinThreshold) {
                    setBigWinAmount(cleanWin);
                    setWinSplashAmount(0);
                  } else {
                    setBigWinAmount(0);
                    setWinSplashAmount(cleanWin);
                  }
                  setLastWinCoins(cleanWin);
                  setStatusMessage(
                    isSC
                      ? `⚡ CELESTIAL OVERLOAD COMPLETED! SERVER LEDGER CREDITED +${cleanWin.toFixed(2)} SC!`
                      : `⚡ CELESTIAL OVERLOAD COMPLETED! SERVER LEDGER CREDITED +${cleanWin.toLocaleString()} GOLD COINS!`
                  );
                }
              }
              setGuardianAction(false);
              audioManager.playMenuNav();
            }}
          />
        )}

        {/* Big Win / Mega Win / Ultra Win & Confirmed Jackpot Celebration Pop-Up */}
        {bigWinAmount > 0 && (
          <BigWinPopup
            winCoins={bigWinAmount}
            coinValue={coinValue}
            currencyMode={currencyMode}
            betAmount={Math.max(currentBet, currentLineBet * 15)}
            playerName={currentUser?.displayName || currentUser?.name || 'Pharaoh VIP'}
            jackpotWin={activeJackpotWin}
            onClose={() => {
              const wasJackpot = Boolean(activeJackpotWin);
              setBigWinAmount(0);
              setActiveJackpotWin(null);
              if (wasJackpot) {
                audioManager.music?.setMode?.('main', { fadeSec: 0.6 });
              }
              experienceEventManager.emit('exp:celebration_end');
            }}
            onClaimVipOffer={(wonAmt) => {
              const wasJackpot = Boolean(activeJackpotWin);
              setBigWinAmount(0);
              setActiveJackpotWin(null);
              if (wasJackpot) {
                audioManager.music?.setMode?.('main', { fadeSec: 0.6 });
              }
              setVipPromoLastWin(wonAmt || bigWinAmount);
              setVipPromoAdReason('post_big_win');
              setVipPromoAdOpen(true);
            }}
          />
        )}

        {/* /casino-ad-architect 4-Pillar VIP Founder Promotional Ad & 1-Click Checkout */}
        {vipPromoAdOpen && (
          <VipPromoAdModal
            isOpen={vipPromoAdOpen}
            onClose={() => {
              setVipPromoAdOpen(false);
              engagementOrchestrator.markOfferDismissed();
            }}
            triggerReason={vipPromoAdReason}
            lastWinAmount={vipPromoLastWin}
            currencyMode={currencyMode}
            sweepsCoins={sweepsCoinsRef.current ?? sweepsCoins}
            goldCoins={goldCoinsRef.current ?? goldCoins}
            grandPoolAmount={
              Array.isArray(liveJackpotPools.SC)
                ? liveJackpotPools.SC.find((p) => p.id === 'grand')?.currentAmount ?? null
                : null
            }
            onSelectPackage={(pkg) => {
              setVipPromoAdOpen(false);
              setSelectedStorePackage(pkg);
              setPaymentModalTab('store');
              setPaymentModalOpen(true);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
            onOpenFullStore={() => {
              setVipPromoAdOpen(false);
              setSelectedStorePackage(null);
              setPaymentModalTab('store');
              setPaymentModalOpen(true);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
          />
        )}

        {/* Paytable & Provably Fair Verifier Modal */}
        {paytableOpen && (
          <PaytableModal
            isOpen={paytableOpen}
            onClose={() => setPaytableOpen(false)}
            level={level}
            currencyMode={currencyMode}
            currentBet={currentBet}
            livePools={liveJackpotPools[currencyMode]}
            initialTab={paytableInitialTab}
          />
        )}

        {/* Responsible Gaming, Session Reality Check & Player Limits Modal */}
        {responsibleGamingOpen && (
          <ResponsibleGamingModal
            isOpen={responsibleGamingOpen}
            onClose={() => setResponsibleGamingOpen(false)}
            coins={goldCoinsRef.current ?? goldCoins}
            sweepsCoins={sweepsCoinsRef.current ?? sweepsCoins}
          />
        )}

        {/* Experience, Sensory, Accessibility & Voluntary Session Goal Modal */}
        {experienceModalOpen && (
          <ExperienceSettingsModal
            isOpen={experienceModalOpen}
            onClose={() => setExperienceModalOpen(false)}
            currencyMode={currencyMode}
          />
        )}

        {/* Voluntary Session Goal Natural Stopping Point Banner */}
        {sessionExpSnap.goalReached && (
          <div className="exp-goal-banner" role="status" aria-live="polite">
            <div className="exp-goal-banner-text">
              <strong>🎯 Session Goal Reached ({sessionExpSnap.spins} Spins)</strong>
              <span>
                You set a voluntary goal of {sessionExpSnap.sessionGoalSpins} spins. Take a breather, review your session summary, or continue when ready.
              </span>
            </div>
            <div className="exp-goal-banner-actions">
              <button
                type="button"
                className="exp-pill"
                onClick={() => {
                  sessionExperienceManager.acknowledgeGoalAndContinue();
                  setExperienceModalOpen(true);
                }}
              >
                Session Summary
              </button>
              <button
                type="button"
                className="exp-pill active"
                onClick={() => sessionExperienceManager.acknowledgeGoalAndContinue()}
              >
                Continue Playing
              </button>
            </div>
          </div>
        )}

        {/* Legal & Compliance: Sweepstakes Rules (AMOE), Privacy, Terms — footer-linked */}
        {legalModalOpen && (
          <PrivacyTermsModal
            isOpen={legalModalOpen}
            onClose={() => setLegalModalOpen(false)}
            initialSection={legalInitialSection}
          />
        )}

        {/* Daily Royal Decrees (Missions & Retention Engine) Modal */}
        {missionsModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Daily Royal Decrees"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMissionsModalOpen(false);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9100,
              background: 'rgba(4, 2, 12, 0.82)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 'max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))',
            }}
          >
            <MissionsPanel
              key={missionsInitialTab}
              api={missions}
              vipProg={vipProg}
              initialTab={missionsInitialTab}
              onClose={() => setMissionsModalOpen(false)}
            />
          </div>
        )}

        {/* Persistent Sacred Relic Album & Guardian Mastery Modal */}
        {relicAlbumOpen && (
          <Suspense fallback={null}>
            <RelicAlbumModal
              album={relicAlbum}
              onClose={() => setRelicAlbumOpen(false)}
              onDemoMove={(moveId) => {
                triggerGuardianAcrobatics('left', moveId, {
                  showBadge: true,
                  playAudio: true,
                  intensity: 1.12,
                });
                setTimeout(() => {
                  triggerGuardianAcrobatics('right', moveId, {
                    showBadge: true,
                    playAudio: true,
                    intensity: 1.12,
                  });
                }, 110);
                const label = ACROBATICS_MOVES[moveId]?.label || 'MASTERY MOVE';
                setStatusMessage(`👑 MASTERY SHOWCASE: ANUBIS & BASTET UNLEASH ${label}!`);
              }}
            />
          </Suspense>
        )}

        {/* Non-Blocking Hot-Roll Win Streak Bonus Pill (2, 3, 4, 5+ Wins in a Row!) */}
        {streakBonusToast && !showSplash && (
          <div
            role="status"
            className="hot-roll-streak-toast"
            onClick={() => setStreakBonusToast(null)}
          >
            <div className="hot-roll-streak-badge">🔥 {streakBonusToast.streak} IN A ROW</div>
            <div className="hot-roll-streak-body">
              <strong>{streakBonusToast.label} • BONUS POINTS AWARDED!</strong>
              <span>
                {streakBonusToast.gcBonus > 0 ? `+${streakBonusToast.gcBonus.toLocaleString()} GC • ` : ''}
                +{streakBonusToast.cupBonusPoints} Cup Pts • +{streakBonusToast.bonusVipXp} VIP XP • +{streakBonusToast.bonusShards} Shards
              </span>
            </div>
          </div>
        )}

        {/* Non-Blocking Sacred Relic Discovery Toast */}
        {relicAlbum.recentDiscovery && !relicAlbumOpen && (
          <div
            role="status"
            className="relic-discovery-toast"
            style={{ '--toast-accent': relicAlbum.recentDiscovery.accent || '#ffd24a' }}
            onClick={() => {
              relicAlbum.dismissDiscovery();
              setRelicAlbumOpen(true);
            }}
          >
            {relicAlbum.recentDiscovery.art && (
              <img
                src={relicAlbum.recentDiscovery.art}
                alt=""
                className="relic-discovery-toast-art"
                draggable={false}
              />
            )}
            <div className="relic-discovery-toast-body">
              <div className="relic-discovery-toast-title">
                🏺 {relicAlbum.recentDiscovery.title}
              </div>
              <div className="relic-discovery-toast-sub">
                {relicAlbum.recentDiscovery.subtitle}
              </div>
            </div>
          </div>
        )}

        {/* Weekly Pharaoh's Solar Cup Leaderboard Modal */}
        {solarCupOpen && (
          <Suspense fallback={null}>
            <SolarCupModal cup={solarCup} onClose={() => setSolarCupOpen(false)} />
          </Suspense>
        )}

        {/* 7-Day Escalating Solar Streak Calendar + Ankh Shield Modal */}
        {streakCalendarOpen && (
          <Suspense fallback={null}>
            <StreakCalendarModal
              streak={streakCalendar}
              totalShards={relicAlbum.view.shards}
              onOpenRelicAlbum={() => {
                setStreakCalendarOpen(false);
                setRelicAlbumOpen(true);
              }}
              onClose={() => setStreakCalendarOpen(false)}
            />
          </Suspense>
        )}

        {/* Unified Egypt Slots Retention, Progression, Events & Social Hub */}
        {destinationHubOpen && (
          <Suspense fallback={null}>
            <DestinationHubModal
              isOpen={destinationHubOpen}
              initialTab={destinationHubTab}
              currentUser={currentUser}
              onClose={() => setDestinationHubOpen(false)}
              onRequireAuth={(reason) => {
                setDestinationHubOpen(false);
                setAuthModalReason(reason || 'header_click');
                setAuthModalOpen(true);
              }}
              onBalanceSync={handleCashierBalanceSync}
              onThemeApplied={applyCabinetThemePalette}
              onOpenOnboarding={() => setOnboardingModalOpen(true)}
              onOpenResponsibleGaming={() => setResponsibleGamingOpen(true)}
            />
          </Suspense>
        )}

        {/* Re-Accessible Mobile-First Interactive Onboarding Guide */}
        {onboardingModalOpen && (
          <Suspense fallback={null}>
            <OnboardingHubModal
              isOpen={onboardingModalOpen}
              onClose={() => setOnboardingModalOpen(false)}
              onBalanceSync={handleCashierBalanceSync}
              onOpenResponsibleGaming={() => setResponsibleGamingOpen(true)}
              onOpenExperienceSettings={() => setExperienceModalOpen(true)}
              onOpenDestinationHub={(tabId) => openDestinationHub(tabId)}
            />
          </Suspense>
        )}

        {/* Zero-Friction 60-Second Contextual FTUE Coach (non-blocking, auto-advances on play) */}
        {ftueStep >= 0 && !showSplash && !isAnyModalOrBonusActive && bigWinAmount === 0 && (
          <FirstTimeCoach
            stepIndex={ftueStep}
            onAdvance={() => advanceFtue()}
            onSkip={dismissFtue}
          />
        )}

        {/* Interactive 1-Step-Per-Page Coin Buying Guide Modal */}
        <CoinBuyingGuideModal
          isOpen={coinGuideOpen}
          onClose={() => setCoinGuideOpen(false)}
          onStartBuying={() => {
            setCoinGuideOpen(false);
            setPaymentModalTab('store');
            setPaymentModalOpen(true);
          }}
        />

        {/* Non-Disruptive Smart Low Balance Offer / Rescue Modal */}
        {lowBalanceOfferOpen && (
          <LowBalanceOfferModal
            isOpen={lowBalanceOfferOpen}
            onClose={() => {
              setLowBalanceOfferOpen(false);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
            currencyMode={currencyMode}
            balance={currencyMode === 'SC' ? (sweepsCoinsRef.current ?? sweepsCoins) : (goldCoinsRef.current ?? goldCoins)}
            goldCoins={goldCoinsRef.current ?? goldCoins}
            onSwitchToGC={() => {
              setCurrencyMode('GC');
              setLowBalanceOfferOpen(false);
              setStatusMessage('SWITCHED TO SOCIAL GOLD COINS (GC) • PURE CASINO SOCIAL FUN!');
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
            canClaimDaily={canClaimDaily}
            dailyReward={dailyReward}
            claimingDaily={claimingDaily}
            scAllowed={!entertainmentOnly && geoStatus?.scAllowed !== false}
            grandPoolAmount={
              Array.isArray(liveJackpotPools.SC)
                ? liveJackpotPools.SC.find((p) => p.id === 'grand')?.currentAmount ?? null
                : null
            }
            onClaimDailyBonus={handleClaimDailyBonus}
            onClaimLast50Boost={handleClaimLast50Boost}
            claimingLast50Boost={claimingLast50Boost}
            onSelectPackage={(pkg) => {
              setLowBalanceOfferOpen(false);
              setSelectedStorePackage(pkg);
              setPaymentModalTab('store');
              setPaymentModalOpen(true);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
            onOpenStore={() => {
              setLowBalanceOfferOpen(false);
              setPaymentModalTab('store');
              setPaymentModalOpen(true);
              lastLowBalanceOfferTimeRef.current = Date.now();
            }}
          />
        )}

        {/* Sweepstakes Payment & Coin Store Modal */}
        {paymentModalOpen && (
          <PaymentModal
            isOpen={paymentModalOpen}
            onClose={() => {
              setPaymentModalOpen(false);
              setSelectedStorePackage(null);
              setPaymentReturnIntentId(null);
              setLowBalanceOfferOpen(false);
              lastLowBalanceOfferTimeRef.current = Date.now();
              syncFromServer();
            }}
            initialTab={paymentModalTab}
            initialPackage={selectedStorePackage}
            initialIntentId={paymentReturnIntentId}
            onPurchaseSuccess={handlePurchaseSuccess}
            onBalanceSync={handleCashierBalanceSync}
          />
        )}

        {/* Operator-Only Admin Finance Console (Ctrl+Shift+A or #admin hash) */}
        {adminCenterOpen && (
          <AdminPayoutCenter
            isOpen={adminCenterOpen}
            onClose={() => {
              setAdminCenterOpen(false);
              syncFromServer();
            }}
          />
        )}

        {/* Automated Celestial / UV Blacklight Turbo Free Spins Bonus Stage (Server-Authoritative) */}
        {freeSpinsOpen && (
          <FreeSpinsScreen
            isOpen={freeSpinsOpen}
            bonusSessionId={freeSpinsSessionId}
            bonusMode={freeSpinsMode}
            blacklightLocked={freeSpinsMode === 'blacklight_turbo'}
            initialSpins={freeSpinsCount}
            betAmount={pendingBonusTrigger?.bet || currentBet}
            coinValue={coinValue}
            currencyMode={pendingBonusTrigger?.currency || currencyMode}
            linesCount={pendingBonusTrigger?.lines || selectedLines}
            lineBet={pendingBonusTrigger?.lineBet || currentLineBet}
            onBlacklightChange={setBlacklightModeActive}
            onComplete={handleCompleteFreeSpins}
          />
        )}

        {/* 3D Royal Bonus Collector Full Celebration Animation */}
        {collectorCelebrationOpen && (
          <CollectorCelebrationModal
            isOpen={collectorCelebrationOpen}
            onClose={() => setCollectorCelebrationOpen(false)}
            onEnterBonus={handleEnterBonusFromCollector}
            currencyMode={currencyMode}
            currentBet={currentBet}
          />
        )}

        {/* Server-Backed Player Authentication Modal (Native <dialog> + Google One Tap + WebAuthn Passkeys) */}
        {authModalOpen && (
          <AuthModal
            isOpen={authModalOpen}
            onClose={() => {
              setAuthModalOpen(false);
              setPendingGoogleAuth(null);
            }}
            reason={authModalReason}
            entertainmentOnly={entertainmentOnly}
            detectedState={geoStatus?.state || null}
            initialGoogleResult={pendingGoogleAuth}
            onLoginSuccess={async (me) => {
              setPendingGoogleAuth(null);
              await completeInstantLogin(me);
            }}
          />
        )}
      </Suspense>

      {/* Tactile Clickable Free Daily Bonus Coin (Appears when signed in & unclaimed today) */}
      {currentUser &&
        canClaimDaily &&
        !dailyCoinDismissed &&
        !showSplash &&
        !authModalOpen &&
        !paymentModalOpen &&
        !freeSpinsOpen &&
        !bonusSession &&
        !celestialBonusOpen && (
          <aside className="daily-bonus-coin-widget" role="region" aria-label="Free Daily Bonus Coin">
            <button
              type="button"
              className="daily-bonus-coin-action"
              disabled={claimingDaily}
              onClick={() => {
                soundEngine.playButtonClick(780);
                handleClaimDailyBonus();
              }}
              aria-label={
                !entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                  ? `Click Free Daily Bonus Coin to claim +${Number(dailyReward?.sc ?? 1).toFixed(2)} SC and +${Number(dailyReward?.gc ?? 2000).toLocaleString()} GC`
                  : `Click Free Daily Bonus Coin to claim +${Number(dailyReward?.gc ?? 2000).toLocaleString()} GC`
              }
            >
              <span className="daily-bonus-coin-medallion" aria-hidden="true">
                <strong>
                  {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                    ? `${Number(dailyReward?.sc ?? 1).toFixed(0)} SC`
                    : 'GC'}
                </strong>
                <span>FREE</span>
              </span>
              <span className="daily-bonus-coin-copy">
                <span className="daily-bonus-coin-kicker">DAILY BONUS READY</span>
                <span className="daily-bonus-coin-title">FREE DAILY BONUS COIN</span>
                <span className="daily-bonus-coin-sub">
                  {!entertainmentOnly && geoStatus?.scAllowed !== false && Number(dailyReward?.sc ?? 1) > 0
                    ? `Click coin to add +${Number(dailyReward?.sc ?? 1).toFixed(2)} SC & +${Number(dailyReward?.gc ?? 2000).toLocaleString()} GC`
                    : `Click coin to add +${Number(dailyReward?.gc ?? 2000).toLocaleString()} Gold Coins`}
                </span>
              </span>
              <span className="daily-bonus-coin-cta">
                {claimingDaily ? 'ADDING...' : 'CLICK TO CLAIM'}
              </span>
            </button>
            <button
              type="button"
              className="daily-bonus-coin-close"
              onClick={() => {
                soundEngine.playButtonClick(440);
                setDailyCoinDismissed(true);
              }}
              aria-label="Minimize daily bonus coin prompt"
              title="Minimize (still available in top bar)"
            >
              <X size={14} />
            </button>
          </aside>
        )}

      {/* Last-50 Gold Coins Automatic/Instant Bonus Boost Bar */}
      {currencyMode === 'GC' &&
        goldCoins <= 50 &&
        currentUser &&
        !showSplash &&
        !paymentModalOpen &&
        !lowBalanceOfferOpen && (
          <aside className="out-of-sc-floating-bar" role="status">
            <div className="out-of-sc-content">
              <div className="out-of-sc-icon-group">
                <Zap size={16} className="sparkle-gold" />
                <span className="out-of-sc-title">LAST 50 COINS — BONUS BOOST READY!</span>
              </div>
              <span className="out-of-sc-sub">
                Claim +500 FREE Gold Coins instantly to keep the reels &amp; Guardians spinning!
              </span>
            </div>
            <div className="out-of-sc-actions">
              <button
                type="button"
                className="out-of-sc-buy-btn"
                disabled={claimingLast50Boost}
                onClick={async () => {
                  const ok = await handleClaimLast50Boost();
                  if (ok) {
                    triggerDualGuardianAcrobatics('bigWin', { showBadge: true, playAudio: false });
                  }
                }}
              >
                <Sparkles size={14} />
                <span>{claimingLast50Boost ? 'BOOSTING...' : 'CLAIM +500 GC BOOST'}</span>
              </button>
            </div>
          </aside>
        )}

      {/* Out of Sweeps Coins Floating Action Reminder Bar */}
      {currencyMode === 'SC' && sweepsCoins < 0.15 && !showSplash && !paymentModalOpen && !lowBalanceOfferOpen && (
        <aside className="out-of-sc-floating-bar" role="alert">
          <div className="out-of-sc-content">
            <div className="out-of-sc-icon-group">
              <Sparkles size={16} className="sparkle-gold" />
              <span className="out-of-sc-title">OUT OF SWEEPS COINS</span>
            </div>
            <span className="out-of-sc-sub">
              Get Gold Coins to receive FREE promotional Sweeps Coins ($1 USD / 1 SC)!
            </span>
          </div>
          <div className="out-of-sc-btn-group">
            <button
              type="button"
              className="out-of-sc-buy-btn"
              onClick={() => {
                soundEngine.playButtonClick(640);
                setPaymentModalTab('store');
                setPaymentModalOpen(true);
              }}
            >
              <Coins size={14} />
              <span>REFILL COINS</span>
            </button>
            {goldCoins >= 15 && (
              <button
                type="button"
                className="out-of-sc-switch-btn"
                onClick={() => {
                  soundEngine.playButtonClick(500);
                  setCurrencyMode('GC');
                  setStatusMessage('SWITCHED TO SOCIAL GOLD COINS (GC) • PURE FUN CASINO PLAY!');
                }}
              >
                <span>PLAY FREE (GC)</span>
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Mobile-First Ergonomic Command Center & Balance Dock (Active on Mobile Phones < 680px) */}
      <nav className="mobile-floating-control-dock" aria-label="Mobile Controls">
        {/* Tier 1: Prominent Mobile Balance Display & Quick Refill Button */}
        <div className="mobile-dock-top-hud">
          <div
            className={`mobile-dock-bal-card ${String(currencyMode || 'gc').toLowerCase()}-mode-bal`}
            onClick={() => {
              if (currencyMode === 'GC') {
                handleSwitchToSC();
              } else {
                soundEngine.playButtonClick(660);
                setCurrencyMode('GC');
                setStatusMessage('SWITCHED TO GOLD COINS (GC) • PURE CASINO SOCIAL PLAY!');
              }
            }}
            title={
              geoStatus?.scAllowed === false
                ? geoStatus?.message || 'Gold Coins (GC) social mode active in this region'
                : 'Tap to switch between Gold Coins (GC) and Sweeps Coins (SC)'
            }
            role="button"
            tabIndex={0}
          >
            <div className="mobile-bal-icon-tag">
              {currencyMode === 'SC' ? (
                <Gem size={15} className="mobile-bal-gem-icon" />
              ) : (
                <Coins size={15} className="mobile-bal-coin-icon" />
              )}
              <span className="mobile-bal-currency-name">
                {currencyMode === 'SC' ? 'SWEEPS COINS' : 'GOLD COINS'}
              </span>
            </div>
            <div className="mobile-bal-value-display">
              <span className="mobile-bal-number">
                {currencyMode === 'SC' ? `$${sweepsCoins.toFixed(2)}` : goldCoins.toLocaleString()}
              </span>
              <span className="mobile-bal-badge">{currencyMode}</span>
              <span className="mobile-bal-switch-hint">
                {geoStatus?.scAllowed === false ? 'GC ONLY' : '⇄ SWITCH'}
              </span>
            </div>
          </div>

          {geoStatus?.scAllowed !== false && !(storeModeResolved && entertainmentOnly) ? (
            <button
              type="button"
              className={`mobile-dock-cashout-btn ${isCashoutEligibleNow ? 'cashout-ready' : ''}`}
              disabled={isCashoutBusyLocked}
              onClick={handleCashoutClick}
              title={
                isCashoutBusyLocked
                  ? 'Cash Out available once the current spin finishes'
                  : `Cash Out Sweeps Coins (1 SC = $1 USD · Min $${cashoutGoalSC} SC)`
              }
              aria-label="Cash Out Sweeps Coins"
            >
              <DollarSign size={14} className="mobile-cashout-icon" />
              <div className="mobile-cashout-text-stack">
                <span className="mobile-cashout-main">CASH OUT</span>
                <span className="mobile-cashout-sub">
                  {isCashoutEligibleNow ? 'READY!' : 'REDEEM SC'}
                </span>
              </div>
            </button>
          ) : (
            <button
              type="button"
              className="mobile-dock-vip-deal-btn"
              onClick={() => {
                soundEngine.playButtonClick(760);
                setVipPromoAdReason('vip_flash');
                setVipPromoAdOpen(true);
              }}
              title="Claim 50% OFF VIP Founder's Bundle"
              aria-label="Claim 50% OFF VIP Founder's Bundle"
            >
              <Gift size={14} />
              <span>50% VIP</span>
            </button>
          )}

          <button
            type="button"
            className={`mobile-dock-buy-btn ${currencyMode === 'SC' && sweepsCoins < 0.15 ? 'urgent-refill-pulse' : ''}`}
            onClick={() => {
              soundEngine.playButtonClick(700);
              setPaymentModalTab('store');
              setPaymentModalOpen(true);
            }}
            title="Get Gold Coins & Free Sweeps Coins Bonus"
            aria-label="Get Coins"
          >
            <ShoppingCart size={14} className="mobile-buy-icon" />
            <div className="mobile-buy-text-stack">
              <span className="mobile-buy-main">GET COINS</span>
              <span className="mobile-buy-sub">+FREE SC</span>
            </div>
          </button>
        </div>

        {/* Tier 2: Spin, Lines, Bet & Win Controls */}
        <div className="mobile-dock-bottom-controls">
          <div className="mobile-dock-lines-group">
            <button
              type="button"
              className="mobile-dock-btn lines-stepper-btn"
              onClick={() => handleLinesChange(-1)}
              disabled={isSpinning || selectedLinesIdx <= 0}
              aria-label="Decrease Lines"
              title="Decrease Lines (1, 2, 5, 10, 15)"
            >
              -
            </button>
            <div
              className="mobile-dock-lines-info"
              onClick={() => !isSpinning && setLinesPreviewTrigger(Date.now())}
              title="Tap to preview active paylines on the reels"
              style={{ cursor: 'pointer' }}
            >
              <span className="mobile-dock-label">LINES</span>
              <span className="mobile-dock-val lines-val">{selectedLines}</span>
            </div>
            <button
              type="button"
              className="mobile-dock-btn lines-stepper-btn"
              onClick={() => handleLinesChange(1)}
              disabled={isSpinning || selectedLinesIdx >= LINE_OPTIONS.length - 1}
              aria-label="Increase Lines"
              title="Increase Lines (1, 2, 5, 10, 15)"
            >
              +
            </button>
          </div>

          <div className="mobile-dock-bet-group">
            <button
              type="button"
              className="mobile-dock-btn bet-stepper-btn"
              onClick={() => handleBetChange(-1)}
              disabled={isSpinning || lineBetIdx <= 0}
              aria-label="Decrease Bet"
              title="Decrease Bet"
            >
              -
            </button>
            <div className="mobile-dock-bet-info">
              <span className="mobile-dock-label">BET</span>
              <span className="mobile-dock-val">
                {currencyMode === 'SC' ? `$${formatCoinValue(totalBetSC)}` : totalBetGC.toLocaleString()}
              </span>
              <span className="mobile-dock-subval">
                {currencyMode === 'SC' ? `$${formatCoinValue(lineBetSC)}/L` : `${lineBetGC.toLocaleString()}/L`}
              </span>
            </div>
            <button
              type="button"
              className="mobile-dock-btn bet-stepper-btn"
              onClick={() => handleBetChange(1)}
              disabled={isSpinning || lineBetIdx >= activeLineBetTiers.length - 1}
              aria-label="Increase Bet"
              title="Increase Bet"
            >
              +
            </button>
          </div>

          <button
            className={`mobile-dock-spin-btn ${isSpinning ? 'spinning' : ''} ${!isAssetsLoaded ? 'assets-loading' : ''}`}
            onClick={() => triggerSpin()}
            disabled={!isAssetsLoaded}
            onPointerDown={() => { isHoldingSpinRef.current = true; }}
            onPointerUp={() => { isHoldingSpinRef.current = false; }}
            onPointerLeave={() => { isHoldingSpinRef.current = false; }}
            aria-label={!isAssetsLoaded ? 'Loading Assets' : (isSpinning ? 'Instant Stop' : 'Spin Reels')}
            title={!isAssetsLoaded ? 'Pre-caching 3D Relic Assets...' : (isSpinning ? 'Instant Stop' : 'Spin Reels (Hold for Continuous Flow)')}
          >
            {spinId > 0 && <div key={spinId} className="spin-shockwave-ring active" />}
            <RotateCw size={26} className={`dock-spin-icon ${isSpinning ? 'dock-spin-animated' : ''}`} />
            <span className="dock-spin-text">{isSpinning ? 'STOP' : 'SPIN'}</span>
          </button>

          <div className="mobile-dock-right-group">
            <div className="mobile-dock-win-info">
              <span className="mobile-dock-label">WIN</span>
              <span className="mobile-dock-win-val">
                {lastWinCoins > 0
                  ? currencyMode === 'SC'
                    ? `$${formatCoinValue(lastWinCoins)}`
                    : lastWinCoins.toLocaleString()
                  : '0'}
              </span>
            </div>

            <button
              className={`mobile-dock-turbo-btn ${turboFlow ? 'active' : ''}`}
              onClick={() => {
                soundEngine.playButtonClick(turboFlow ? 440 : 880);
                setTurboFlow(!turboFlow);
              }}
              aria-label="Toggle Turbo Flow Mode"
              title="Toggle Turbo Flow Mode"
            >
              <Zap size={13} />
              <span>{turboFlow ? 'TURBO' : 'NORM'}</span>
            </button>

            <button
              className={`mobile-dock-auto-btn ${autoPlayCount > 0 ? 'active' : ''}`}
              onClick={handleAutoPlayToggle}
              aria-label="Toggle Autoplay"
            >
              {autoPlayCount > 0 ? `STOP (${autoPlayCount})` : 'AUTO'}
            </button>
          </div>
        </div>
      </nav>

      <AudioSettingsPanel
        isOpen={audioSettingsOpen}
        onClose={() => setAudioSettingsOpen(false)}
      />

      <AudioAccessibilityCaptions />

      {/* Legal & Compliance Footer — Sweepstakes Rules (AMOE / No Purchase Necessary) always one tap away */}
      <footer className="dc-legal-footer" aria-label="Legal and compliance links">
        <span className="dc-legal-brand">&copy; {new Date().getFullYear()} AI Service Hub LLC</span>
        <nav className="dc-legal-links">
          <button type="button" onClick={() => openLegalSection('sweeps')}>Sweepstakes Rules</button>
          <button type="button" onClick={() => openLegalSection('privacy')}>Privacy Policy</button>
          <button type="button" onClick={() => openLegalSection('terms')}>Terms of Service</button>
          <button type="button" onClick={() => setResponsibleGamingOpen(true)}>Responsible Gaming</button>
          <button
            type="button"
            onClick={() => {
              setPaytableInitialTab('fairness');
              setPaytableOpen(true);
              soundEngine.playButtonClick(600);
            }}
          >
            Provably Fair
          </button>
        </nav>
        <span className="dc-legal-amoe">No Purchase Necessary &bull; Free AMOE Entry &bull; 18+ (19+ AL/NE &bull; 21+ MS)</span>
      </footer>

      {import.meta.env.DEV && !showSplash && (
        <div
          style={{
            position: 'fixed',
            right: '12px',
            bottom: '44px',
            zIndex: 45,
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          {devBonusInspectorOpen && (
            <div
              style={{
                marginBottom: '8px',
                width: '270px',
                background: 'rgba(10, 8, 22, 0.96)',
                border: '1px solid rgba(255, 215, 0, 0.55)',
                borderRadius: '14px',
                padding: '12px',
                boxShadow: '0 16px 40px rgba(0,0,0,0.85)',
                color: '#fff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong style={{ fontSize: '12px', letterSpacing: '0.06em', color: '#ffd700' }}>
                  DEV BONUS INSPECTOR (8 LEVELS)
                </strong>
                <button
                  type="button"
                  onClick={() => setDevBonusInspectorOpen(false)}
                  style={{ background: 'transparent', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: '14px' }}
                >
                  ✕
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px' }}>
                {[
                  ['free_spins', '1. Solar Free Spins'],
                  ['blacklight_turbo', '2. UV Blacklight Turbo'],
                  ['celestial_overload', '3. Celestial Overload'],
                  ['vault', '4. Pharaoh Vault Pick-Me'],
                  ['wheel', '5. Solar Chakra Wheel'],
                  ['holdspin', '6. Scarab Hold & Spin'],
                  ['ascension', '7. Temple of Ascension'],
                  ['doors', '8. Doors of Eternity'],
                  ['guardian_climax', '★ Guardian Celebration Hub'],
                  ['collector_intro', '★ Collector Celebration Intro'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    disabled={devBonusBusy}
                    onClick={() => handleDevPreviewBonus(key)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255, 215, 0, 0.25)',
                      background: 'rgba(30, 20, 56, 0.9)',
                      color: '#f8fafc',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: devBonusBusy ? 'wait' : 'pointer',
                    }}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleDevCloseAllBonuses}
                  style={{
                    marginTop: '4px',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(248, 113, 113, 0.45)',
                    background: 'rgba(127, 29, 29, 0.7)',
                    color: '#fecaca',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Close Active Bonus Overlay
                </button>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setDevBonusInspectorOpen((v) => !v)}
            style={{
              padding: '9px 14px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 215, 0, 0.75)',
              background: 'linear-gradient(135deg, #1e1145, #0f172a)',
              color: '#ffd700',
              fontSize: '12px',
              fontWeight: 800,
              letterSpacing: '0.04em',
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(0,0,0,0.65)',
            }}
          >
            {devBonusInspectorOpen ? 'Hide Bonus Inspector' : '🎁 Inspect Bonuses (8)'}
          </button>
        </div>
      )}
      <CashOutEligibilityModal
        isOpen={cashoutEligibilityOpen}
        isSignedIn={Boolean(currentUser)}
        totalSc={sweepsCoins}
        redeemableSc={redeemableSweepsCoins}
        minSc={cashoutGoalSC}
        currencyMode={currencyMode}
        onClose={() => {
          soundEngine.playButtonClick(500);
          setCashoutEligibilityOpen(false);
        }}
        onPlayNow={(switchToSc) => {
          soundEngine.playButtonClick(720);
          setCashoutEligibilityOpen(false);
          if (switchToSc && currencyMode !== 'SC' && geoStatus?.scAllowed !== false && !entertainmentOnly && scPlayEnabled) {
            setCurrencyMode('SC');
            setStatusMessage('SWEEPS COINS (SC) ACTIVE — EVERY SPIN COUNTS TOWARD YOUR CASHOUT!');
          }
        }}
        onGetCoins={() => {
          soundEngine.playButtonClick(700);
          setCashoutEligibilityOpen(false);
          setPaymentModalTab('store');
          setPaymentModalOpen(true);
        }}
        onSignIn={() => {
          soundEngine.playButtonClick(750);
          setCashoutEligibilityOpen(false);
          setPaymentModalTab('redeem');
          setPaymentModalOpen(true);
        }}
        onOpenRedeemDetails={() => {
          soundEngine.playButtonClick(650);
          setCashoutEligibilityOpen(false);
          setPaymentModalTab('redeem');
          setPaymentModalOpen(true);
        }}
      />

      <ExitGameConfirmModal
        isOpen={exitConfirmOpen}
        onStay={() => {
          soundEngine.playButtonClick(680);
          setExitConfirmOpen(false);
        }}
        onConfirmExit={() => {
          soundEngine.playButtonClick(420);
          setExitConfirmOpen(false);
          confirmExitGame();
        }}
      />
    </div>
  );
}
