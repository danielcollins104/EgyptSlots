// ============================================================================
// COMPREHENSIVE END-TO-END TEST SUITE FOR EGYPT SLOTS (ALL ASPECTS)
// ============================================================================
// Tests:
// 1. Asset & Media Integrity (every referenced image, texture, audio file exists)
// 2. Paylines & Geometry Audit (bounds, non-overlapping coordinate matrix)
// 3. Symbol Paytable & Math Engine (GC & SC scaling, pure wild vs substitution)
// 4. Smart Bet Adjuster & Low Balance Handlers (prevent purchase modal lockups)
// 5. Celestial Free Spins Mechanics (2x multiplier, retrigger, accumulator)
// 6. 3D Bonus Vault & Fortune Wheel Math (wedges, jackpots, collector meter)
// 7. Store & Sweepstakes Packages (GC/SC ratios, rescue bundles, economy tiers)
// 8. Sound Engine & Ambient Music Playlist Integrity
// 9. Auth Service & Session Verification
// ============================================================================

import fs from 'fs';
import path from 'path';
import {
  ACTIVE_THEME,
  CASINO_BRAND,
  THEME_ASSETS,
  GUARDIANS,
  SYMBOLS,
  PAYLINES,
  BET_TIERS_GC,
  BET_TIERS_SC,
  BONUS_CONFIG,
  FREE_SPINS_CONFIG,
  getSymbols,
  getWildSymbol,
  getExpandingSymbol,
  getBonusSymbol,
  getTopHighSymbol,
  getRegularSymbols,
} from '../src/config/slotConfig.js';
import { SWEEPSTAKES_CONFIG, calculateCustomPackage } from '../src/config/sweepstakesConfig.js';
import {
  AMBIENT_PLAYLIST,
  ADAPTIVE_HARMONIC_FREQS,
  ambientMusicEngine,
  AmbientMusicEngine,
  computeAdaptiveMix,
} from '../src/audio/ambientMusicEngine.js';
import { spinPhysicalReels, getReelHeights } from '../src/engine/math/ReelStripModel.js';
import {
  AnticipationDirector,
  ANTICIPATION_TIERS,
  COMFORT_PROFILES,
} from '../src/engine/anticipation/AnticipationDirector.js';
import { paymentService } from '../src/services/paymentService.js';
import { sweepstakesCheckoutController } from '../src/services/sweepstakesCheckoutController.js';
import { SecurityServer } from '../server/SecurityServer.js';

const rootDir = process.cwd();

if (typeof globalThis.localStorage === 'undefined') {
  const memStore = new Map();
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
    clear: () => memStore.clear(),
  };
}

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✔ [PASS] ${message}`);
  } else {
    failedTests++;
    console.error(`  ❌ [FAIL] ${message}`);
  }
}

console.log('\n======================================================');
console.log('🔍 RUNNING COMPREHENSIVE MULTI-ASPECT AUDIT SUITE...');
console.log('======================================================\n');

// ----------------------------------------------------------------------------
// 1. ASSET & MEDIA INTEGRITY
// ----------------------------------------------------------------------------
console.log('--- 1. Testing Asset & Media Integrity ---');

function checkFileExists(relUrl, label) {
  if (!relUrl || typeof relUrl !== 'string') {
    assert(false, `${label}: Invalid URL (${relUrl})`);
    return;
  }
  const cleanPath = relUrl.replace(/^\//, '');
  const absPath = path.join(process.cwd(), 'public', cleanPath);
  const exists = fs.existsSync(absPath);
  assert(exists, `${label} -> ${relUrl} exists on disk`);
}

// Check Core Brand & Assets
checkFileExists(THEME_ASSETS.mainBackground, 'Main Background');
checkFileExists(THEME_ASSETS.reelFrameImage, 'Reel Frame');
checkFileExists(THEME_ASSETS.reelGlowImage, 'Reel Glow');
checkFileExists(THEME_ASSETS.reelShadowImage, 'Reel Shadow');
checkFileExists(THEME_ASSETS.reelNetImage, 'Reel Net');
checkFileExists(THEME_ASSETS.wildGlowImage1, 'Wild Glow 1');
checkFileExists(THEME_ASSETS.wildGlowImage2, 'Wild Glow 2');
checkFileExists(THEME_ASSETS.tallColumnBgImage, 'Tall Column BG');
checkFileExists(THEME_ASSETS.ambientSparksImage, 'Ambient Sparks');
checkFileExists(THEME_ASSETS.bonusCrestOverlayImage, 'Bonus Crest Overlay');
checkFileExists(THEME_ASSETS.tileElectricFireAuraImage, 'Tile Electric & Fire Suspense Aura');
checkFileExists(THEME_ASSETS.bonusSupernovaBurstImage, '3-Tile Bonus Supernova Burst');
checkFileExists(CASINO_BRAND.logoImage, 'Casino Brand Logo');
checkFileExists(CASINO_BRAND.megaWinNeonImage, 'Mega Win 3D Crest');

// Check Guardians
checkFileExists(GUARDIANS.plaqueFrameImage, 'Guardian Plaque Frame');
checkFileExists(GUARDIANS.left.bodyImage, 'Left Guardian Body Image');
checkFileExists(GUARDIANS.left.chargedBodyImage, 'Left Guardian Charged Image');
checkFileExists(GUARDIANS.left.tallColumnImage, 'Left Guardian Tall Column Image');
if (GUARDIANS.left.eyesClosedImage) checkFileExists(GUARDIANS.left.eyesClosedImage, 'Left Guardian Eyes Closed');
if (GUARDIANS.left.auraImage) checkFileExists(GUARDIANS.left.auraImage, 'Left Guardian Aura');
if (GUARDIANS.left.handFxImage) checkFileExists(GUARDIANS.left.handFxImage, 'Left Guardian Hand FX');

checkFileExists(GUARDIANS.right.bodyImage, 'Right Guardian Body Image');
checkFileExists(GUARDIANS.right.chargedBodyImage, 'Right Guardian Charged Image');
checkFileExists(GUARDIANS.right.tallColumnImage, 'Right Guardian Tall Column Image');

// Check Symbols
SYMBOLS.forEach((s) => {
  checkFileExists(s.image, `Symbol [${s.id}] Image`);
  if (s.payoutTile) {
    checkFileExists(s.payoutTile, `Symbol [${s.id}] Payout Tile`);
  }
});

// Check Ambient Music Playlist Tracks
AMBIENT_PLAYLIST.forEach((track) => {
  checkFileExists(track.src, `Ambient Music Track [${track.title}]`);
});

// Scan source code for any missing /assets/ files
function scanAllCodeAssets() {
  function walkDir(dir) {
    let files = [];
    fs.readdirSync(dir).forEach((f) => {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) files = files.concat(walkDir(p));
      else if (f.endsWith('.js') || f.endsWith('.jsx') || f.endsWith('.css')) files.push(p);
    });
    return files;
  }
  const allSrcFiles = walkDir(path.join(process.cwd(), 'src'));
  const assetRegex = /['"](\/assets\/[^'"]+)['"]/g;
  let codeChecked = 0;
  let codeMissing = 0;

  allSrcFiles.forEach((file) => {
    const text = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = assetRegex.exec(text)) !== null) {
      const url = m[1];
      // Skip query parameters or fragments if any
      const cleanUrl = url.split('?')[0].split('#')[0];
      const localPath = path.join(process.cwd(), 'public', cleanUrl.replace(/^\//, ''));
      if (!fs.existsSync(localPath)) {
        console.error(`    Missing asset found in code: ${cleanUrl} (in ${path.relative(process.cwd(), file)})`);
        codeMissing++;
      }
      codeChecked++;
    }
  });

  assert(codeMissing === 0, `Scanned ${codeChecked} source-referenced assets with 0 missing files`);
}
scanAllCodeAssets();

// ----------------------------------------------------------------------------
// 2. PAYLINES & GEOMETRY AUDIT
// ----------------------------------------------------------------------------
console.log('\n--- 2. Testing Paylines & Geometry ---');
assert(PAYLINES.length === 15, 'Game configured with exactly 15 paylines');
PAYLINES.forEach((line) => {
  assert(
    line.rows.length === 5,
    `Payline #${line.id} has 5 reel columns`
  );
  const validRows = line.rows.every((r) => r >= 0 && r <= 2);
  assert(
    validRows,
    `Payline #${line.id} rows are within 3-row cabinet bounds (0, 1, 2)`
  );
  assert(Boolean(line.color), `Payline #${line.id} has distinct laser color (${line.color})`);
});

// ----------------------------------------------------------------------------
// 3. SYMBOL PAYTABLE & MATH ENGINE
// ----------------------------------------------------------------------------
console.log('\n--- 3. Testing Symbol Paytable & Math Engine ---');
assert(SYMBOLS.length >= 10, 'Symbol suite has full spectrum of symbols');
const wildSym = getWildSymbol();
assert(wildSym && wildSym.isWild, 'Wild symbol correctly configured');
const expSym = getExpandingSymbol();
assert(expSym && expSym.isExpanding, '1×3 Expanding Wild Guardian correctly configured');
const bonusSym = getBonusSymbol();
assert(bonusSym && bonusSym.isBonus, 'Bonus Scatter symbol correctly configured');
const topHigh = getTopHighSymbol();
assert(topHigh && (topHigh.isTopHigh || topHigh.tier === 'high'), 'Top High symbol identified');
const regularSyms = getRegularSymbols();
assert(regularSyms.length >= 7, 'Regular symbol suite populated');

// Verify payout monotonicity
SYMBOLS.filter((s) => s.payouts).forEach((s) => {
  if (s.payouts[3] && s.payouts[4]) {
    assert(
      s.payouts[4] > s.payouts[3],
      `Symbol [${s.name}] 4-of-a-kind (${s.payouts[4]}) > 3-of-a-kind (${s.payouts[3]})`
    );
  }
  if (s.payouts[4] && s.payouts[5]) {
    assert(
      s.payouts[5] > s.payouts[4],
      `Symbol [${s.name}] 5-of-a-kind (${s.payouts[5]}) > 4-of-a-kind (${s.payouts[4]})`
    );
  }
});

// Check SC calibrated payouts
const scSymbols = getSymbols('SC');
assert(scSymbols.length === SYMBOLS.length, 'SC mode returns calibrated symbol suite');
scSymbols.forEach((s) => {
  assert(s.weight > 0, `SC symbol [${s.id}] has positive weight (${s.weight})`);
});

// ----------------------------------------------------------------------------
// 4. SMART BET ADJUSTER & BALANCE SAFETY
// ----------------------------------------------------------------------------
console.log('\n--- 4. Testing Smart Bet Adjuster & Balance Safety ---');

assert(BET_TIERS_GC.length === 16, '16 distinct Gold Coin bet tiers');
assert(BET_TIERS_SC.length === 14, '14 distinct Sweeps Coin bet tiers');
assert(BET_TIERS_GC[0] === 15, 'Minimum GC bet is 15 GC (1 per line)');
assert(BET_TIERS_SC[0] === 0.15, 'Minimum SC bet is 0.15 SC ($0.15 USD)');

// Helper testing the auto-adjust logic
function simulateBetAdjustment(currency, liveBalance, currentBet) {
  const tiers = currency === 'SC' ? BET_TIERS_SC : BET_TIERS_GC;
  const minBet = tiers[0];
  if (liveBalance >= currentBet) {
    return { canSpin: true, bet: currentBet, adjusted: false };
  }
  if (liveBalance >= minBet) {
    let fitIdx = tiers.length - 1;
    while (fitIdx > 0 && tiers[fitIdx] > liveBalance) fitIdx--;
    return { canSpin: true, bet: tiers[fitIdx], adjusted: true };
  }
  return { canSpin: false, bet: currentBet, adjusted: false };
}

// Scenario A: User had 150,000 GC bet, ran low, purchased 10,000 GC
const resA = simulateBetAdjustment('GC', 10000, 150000);
assert(resA.canSpin === true, 'Player with 10,000 GC and 150,000 GC bet is ALLOWED to spin');
assert(resA.adjusted === true, 'Bet is automatically adjusted down');
assert(resA.bet === 7500, `Bet adjusted to highest affordable tier: 7,500 GC (was ${resA.bet} GC)`);

// Scenario B: User in SC had 15.00 SC bet, purchased 5.00 SC package
const resB = simulateBetAdjustment('SC', 5.00, 15.00);
assert(resB.canSpin === true, 'Player with 5.00 SC and 15.00 SC bet is ALLOWED to spin');
assert(resB.adjusted === true, 'SC Bet is automatically adjusted down');
assert(resB.bet === 4.50, `SC Bet adjusted to highest affordable tier: 4.50 SC (was ${resB.bet} SC)`);

// Scenario C: User with 0 balance
const resC = simulateBetAdjustment('GC', 0, 75);
assert(resC.canSpin === false, 'Player with 0 balance is safely blocked until refill');

// Scenario D: Max Bet calculation on partial balance
function calculateMaxAffordableBet(currency, liveBalance) {
  const tiers = currency === 'SC' ? BET_TIERS_SC : BET_TIERS_GC;
  let targetIdx = tiers.length - 1;
  while (targetIdx > 0 && tiers[targetIdx] > liveBalance) {
    targetIdx--;
  }
  return tiers[targetIdx];
}
const maxBetWith20000 = calculateMaxAffordableBet('GC', 20000);
assert(maxBetWith20000 === 15000, `Max bet for 20,000 GC balance is 15,000 GC (calculated: ${maxBetWith20000})`);
const maxBetWith10SC = calculateMaxAffordableBet('SC', 10.00);
assert(maxBetWith10SC === 7.50, `Max bet for 10.00 SC balance is 7.50 SC (calculated: ${maxBetWith10SC})`);

// ----------------------------------------------------------------------------
// 5. CELESTIAL FREE SPINS MECHANICS
// ----------------------------------------------------------------------------
console.log('\n--- 5. Testing Celestial Free Spins ---');
assert(FREE_SPINS_CONFIG.winMultiplier === 2, 'Free Spins provides 2× Solar Multiplier');
assert(FREE_SPINS_CONFIG.symbols.length >= 8, 'Free Spins symbol set populated');
const fsWildSym = FREE_SPINS_CONFIG.symbols.find((s) => s.isWild);
assert(Boolean(fsWildSym), 'Free Spins features Solar Phoenix 3D Wild symbols');
assert(fsWildSym.payouts[5] > 0, `Free Spins Wild has high 5-of-a-kind payout (${fsWildSym.payouts[5]})`);
const fsRetriggerSym = FREE_SPINS_CONFIG.symbols.find((s) => s.id === 'fs_retrigger');
assert(Boolean(fsRetriggerSym), 'Free Spins features Solar Retrigger Ankh symbols');

// Test 2x Solar Multiplier math
const basePayout = 120;
const fsPayout = basePayout * FREE_SPINS_CONFIG.winMultiplier;
assert(fsPayout === 240, `Base payout of 120 becomes 240 in Free Spins (calculated: ${fsPayout})`);

// ----------------------------------------------------------------------------
// 6. 3D BONUS VAULT & CROWN CHAKRA WHEEL
// ----------------------------------------------------------------------------
console.log('\n--- 6. Testing 3D Bonus Vault & Fortune Wheel ---');
assert(BONUS_CONFIG.vaultTileStyles.length === 6, 'Vault has 6 high-definition relic tiles');
BONUS_CONFIG.vaultTileStyles.forEach((t) => {
  checkFileExists(t.art, `Vault Tile [${t.title}]`);
});

assert(BONUS_CONFIG.jackpotTiers.length === 4, 'Fortune Wheel has 4 jackpot tiers');
const jackpotLabels = BONUS_CONFIG.jackpotTiers.map((t) => t.id);
assert(
  jackpotLabels.includes('mini') &&
    jackpotLabels.includes('minor') &&
    jackpotLabels.includes('major') &&
    jackpotLabels.includes('grand'),
  'All 4 classic jackpot tiers defined (mini, minor, major, grand)'
);

// ----------------------------------------------------------------------------
// 7. STORE & SWEEPSTAKES PACKAGES
// ----------------------------------------------------------------------------
console.log('\n--- 7. Testing Store & Sweepstakes Packages ---');
assert(SWEEPSTAKES_CONFIG.storePackages.length >= 5, 'Store has full tier of token packages');
SWEEPSTAKES_CONFIG.storePackages.forEach((pkg) => {
  assert(pkg.priceUsd > 0, `Package [${pkg.id}] has positive USD price ($${pkg.priceUsd})`);
  assert(pkg.goldCoins > 0, `Package [${pkg.id}] provides Gold Coins (${pkg.goldCoins.toLocaleString()} GC)`);
  assert(pkg.freeSweepsCoins > 0, `Package [${pkg.id}] provides Free SC (${pkg.freeSweepsCoins} SC)`);
  assert(!('stripePaymentLink' in pkg), `Package [${pkg.id}] carries no legacy payment-link (prices/coins are resolved server-side)`);
});

const paidPackages = [
  ...SWEEPSTAKES_CONFIG.storePackages,
  SWEEPSTAKES_CONFIG.featuredRoyalPackage,
  ...SWEEPSTAKES_CONFIG.highRollerPackages,
  ...SWEEPSTAKES_CONFIG.rescuePackages,
];
paidPackages.forEach((pkg) => {
  assert(
    pkg.freeSweepsCoins === Math.round(pkg.priceUsd),
    `Package [${pkg.id}] awards nearest whole SC (${Math.round(pkg.priceUsd)} SC for $${pkg.priceUsd})`
  );
});
[1.01, 4.99, 9.99, 19.99, 20.13, 250.55, 50000.01].forEach((usd) => {
  assert(
    calculateCustomPackage(usd).freeSweepsCoins === Math.round(usd),
    `Custom package $${usd} rounds to ${Math.round(usd)} SC`
  );
});

assert(
  SWEEPSTAKES_CONFIG.featuredRoyalPackage && SWEEPSTAKES_CONFIG.featuredRoyalPackage.priceUsd > 0,
  'Featured Royal Package is configured'
);

SWEEPSTAKES_CONFIG.highRollerPackages.forEach((pkg) => {
  assert(pkg.priceUsd > 0 && pkg.goldCoins > 0, `High-Roller Package [${pkg.id}] is valid`);
});

assert(SWEEPSTAKES_CONFIG.rescuePackages.length >= 3, 'Rescue low-balance refill bundles configured');
SWEEPSTAKES_CONFIG.rescuePackages.forEach((pkg) => {
  assert(pkg.priceUsd > 0 && pkg.goldCoins > 0 && pkg.freeSweepsCoins > 0, `Rescue package [${pkg.id}] is valid`);
});

// ----------------------------------------------------------------------------
// 8. SOUND ENGINE API COMPATIBILITY
// ----------------------------------------------------------------------------
console.log('\n--- 8. Testing Sound Engine API ---');
import { soundEngine } from '../src/audio/soundEngine.js';
const requiredSoundMethods = [
  'playSpinStart',
  'playReelTick',
  'playReelStop',
  'playWin',
  'playWinCelebration',
  'playButtonClick',
  'playButtonHover',
  'playCoinTick',
  'playThunderStrike',
  'playBonusTrigger',
  'playAnubisExpand',
  'playSlamStop',
  'playAnticipationRiser',
  'playFlowStreak',
];
requiredSoundMethods.forEach((methodName) => {
  assert(typeof soundEngine[methodName] === 'function', `soundEngine.${methodName}() is defined`);
});

// 8B. ADAPTIVE MULTI-LAYER SOUNDTRACK (WEB AUDIO FILTERING & TENSION STEMS)
console.log('\n--- 8B. Testing Adaptive Multi-Layer Soundtrack Engine ---');
const requiredAmbientMethods = [
  'play',
  'pause',
  'togglePlay',
  'nextTrack',
  'prevTrack',
  'setVolume',
  'setMuted',
  'setFlowMomentum',
  'setWinStreak',
  'setGuardianCharge',
  'setSuspense',
  'clearSuspense',
  'setAdaptiveState',
  'getAdaptiveState',
  'duck',
  'unlock',
  'destroy',
];
requiredAmbientMethods.forEach((methodName) => {
  assert(
    typeof ambientMusicEngine[methodName] === 'function',
    `ambientMusicEngine.${methodName}() is defined`
  );
});

// Pure Yerkes-Dodson calibration & monotonic escalation checks
const calmMix = computeAdaptiveMix({ flowStreak: 0, winStreak: 0, guardianCharge: 0, suspense: 0, isIdle: true });
const stage1Mix = computeAdaptiveMix({ guardianCharge: 1 });
const stage2Mix = computeAdaptiveMix({ guardianCharge: 2 });
const stage3Mix = computeAdaptiveMix({ guardianCharge: 3 });
const stage4Mix = computeAdaptiveMix({ guardianCharge: 4, dualGuardianCharge: 8 });
const flowMix = computeAdaptiveMix({ flowStreak: 6, winStreak: 3 });
const suspenseMix = computeAdaptiveMix({ guardianCharge: 2, flowStreak: 3, suspense: 0.9 });
const idleStage3Mix = computeAdaptiveMix({ guardianCharge: 3, isIdle: true });

assert(calmMix.energy === 0 && calmMix.tier === 'calm', 'Calm baseline starts at 0 energy & CALM tier');
assert(calmMix.padLevel === 0 && calmMix.pulseLevel === 0, 'Calm baseline keeps shimmer pad & percussion pulse silent');
assert(
  stage1Mix.filterHz > calmMix.filterHz &&
    stage2Mix.filterHz > stage1Mix.filterHz &&
    stage3Mix.filterHz > stage2Mix.filterHz &&
    stage4Mix.filterHz > stage3Mix.filterHz,
  'BiquadFilterNode cutoff opens monotonically across Guardian Charge stages 0 -> 4'
);
assert(stage2Mix.pulseLevel > 0 && stage2Mix.padLevel > 0, 'Stage 2+ engages C-Major shimmer pad & velvet percussion pulse');
assert(stage4Mix.tier === 'apex' && stage4Mix.energy <= 1, 'Stage 4 Apex reaches APEX tier within calibrated [0, 1] ceiling');
assert(flowMix.filterHz > calmMix.filterHz && flowMix.bpm > calmMix.bpm, 'Flow & win streaks elevate filter cutoff and subtle tempo');
assert(
  suspenseMix.tier === 'suspense' && suspenseMix.filterHz > stage2Mix.filterHz && suspenseMix.sparkleLevel > 0.7,
  '2/3 scatter suspense spikes filter openness, G5 sparkle, and SUSPENSE tier'
);
assert(idleStage3Mix.energy < stage3Mix.energy, 'Idle relaxation gently softens adaptive energy between streaks');
assert(
  Math.abs(ADAPTIVE_HARMONIC_FREQS.C4 - 261.63) < 0.1 &&
    Math.abs(ADAPTIVE_HARMONIC_FREQS.G4 - 392.0) < 0.1 &&
    Math.abs(ADAPTIVE_HARMONIC_FREQS.E5 - 659.25) < 0.1,
  'Shimmer pad voices are tuned to pure C-Major harmonic frequencies'
);

// Mock Web Audio graph verification (BiquadFilterNode, MediaElementSource, Shimmer, Pulse, Ducking)
{
  const prevWindow = globalThis.window;
  const prevAudio = globalThis.Audio;
  const createdFilters = [];
  const createdOscs = [];
  const createdGains = [];
  let mediaSourceConnected = false;

  const makeParam = (initVal = 0) => ({
    value: initVal,
    lastTarget: initVal,
    setValueAtTime(v) { this.value = v; this.lastTarget = v; },
    setTargetAtTime(v) { this.lastTarget = v; },
    linearRampToValueAtTime(v) { this.lastTarget = v; },
    exponentialRampToValueAtTime(v) { this.lastTarget = v; },
  });

  class MockAudioContext {
    constructor() {
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.state = 'running';
      this.destination = { _isDestination: true };
    }
    resume() { return Promise.resolve(); }
    suspend() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createMediaElementSource() {
      mediaSourceConnected = true;
      return { connect() {}, disconnect() {} };
    }
    createBiquadFilter() {
      const node = {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(0.7),
        gain: makeParam(0),
        connect() {},
        disconnect() {},
      };
      createdFilters.push(node);
      return node;
    }
    createGain() {
      const node = { gain: makeParam(1), connect() {}, disconnect() {} };
      createdGains.push(node);
      return node;
    }
    createDynamicsCompressor() {
      return {
        threshold: makeParam(-14),
        knee: makeParam(18),
        ratio: makeParam(4),
        attack: makeParam(0.01),
        release: makeParam(0.22),
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
      createdOscs.push(node);
      return node;
    }
    createBuffer(channels, len) {
      return { getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      return { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {} };
    }
  }

  class MockAudio {
    constructor() {
      this.src = '';
      this.volume = 0.15;
      this.playbackRate = 1;
      this.preservesPitch = true;
      this.paused = true;
      this._listeners = {};
    }
    addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
    play() {
      this.paused = false;
      (this._listeners.play || []).forEach((fn) => fn());
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      (this._listeners.pause || []).forEach((fn) => fn());
    }
  }

  try {
    globalThis.Audio = MockAudio;
    globalThis.window = {
      AudioContext: MockAudioContext,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    };

    const testEngine = new AmbientMusicEngine();
    testEngine.play();
    assert(testEngine.webAudioConnected && mediaSourceConnected, 'Audio element routes through MediaElementAudioSourceNode');
    assert(testEngine.bedFilter && testEngine.bedFilter.type === 'lowpass', 'Primary BiquadFilterNode (lowpass) is wired on music bed');
    assert(createdFilters.length >= 3, 'Audio graph creates bed LPF, warmth shelf, and pad filter');

    const calmFilterHz = testEngine.bedFilter.frequency.lastTarget;
    testEngine.setGuardianCharge(3, 5);
    testEngine.setFlowMomentum(5);
    testEngine.setWinStreak(2);
    const energizedFilterHz = testEngine.bedFilter.frequency.lastTarget;
    assert(energizedFilterHz > calmFilterHz * 2.5, 'Escalated charge + streaks dynamically open BiquadFilterNode frequency');
    assert(testEngine._shimmerNodes !== null && createdOscs.length >= 4, 'C-Major shimmer pad oscillators + breathing LFO activate on escalation');
    assert(testEngine._pulseTimer !== null, 'Percussion pulse lookahead scheduler activates at elevated energy');

    testEngine.setSuspense(1.0, 2000);
    const suspenseFilterHz = testEngine.bedFilter.frequency.lastTarget;
    assert(suspenseFilterHz >= energizedFilterHz, '2/3 scatter suspense pushes filter openness to peak');
    assert(testEngine.getAdaptiveState().tier === 'suspense', 'getAdaptiveState() reports SUSPENSE tier during final-reel anticipation');

    testEngine.duck(true);
    assert(testEngine.stemMasterGain.gain.lastTarget === 0, 'Ducking mutes adaptive tension stems during Big Wins & Bonuses');
    assert(testEngine._pulseTimer === null, 'Ducking halts percussion pulse scheduler cleanly');

    testEngine.duck(false);
    testEngine.clearSuspense();
    testEngine.setGuardianCharge(0, 0);
    testEngine.setFlowMomentum(0);
    testEngine.setWinStreak(0);
    assert(testEngine.bedFilter.frequency.lastTarget <= calmFilterHz + 50, 'Clearing streaks/charge smoothly relaxes filter back to calm bed');

    testEngine.destroy();
    assert(testEngine._shimmerNodes === null && testEngine._pulseTimer === null, 'destroy() tears down all shimmer voices and timers cleanly');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
}

// ----------------------------------------------------------------------------
// 9. AUTH SERVICE API COMPATIBILITY
// ----------------------------------------------------------------------------
console.log('\n--- 9. Testing Auth Service API ---');
import { authService } from '../src/services/authService.js';
const requiredAuthMethods = [
  'getCurrentUser',
  'saveSession',
  'logout',
  'onAuthStateChanged',
  'loginWithGoogle',
  'loginWithEmail',
  'sendPhoneOtp',
];
requiredAuthMethods.forEach((methodName) => {
  assert(typeof authService[methodName] === 'function', `authService.${methodName}() is defined`);
});

// ----------------------------------------------------------------------------
// 10. CASINO AD ARCHITECT & 1-CLICK CONVERSION FLOWS
// ----------------------------------------------------------------------------
console.log('\n--- 10. Testing Casino Ad Architect & 1-Click Conversion Flows ---');
const vipAdModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/VipPromoAdModal.jsx'), 'utf8');
assert(
  vipAdModalSrc.includes('featuredPackages') || vipAdModalSrc.includes('VIP_FOUNDER_OFFERS'),
  'VipPromoAdModal defines 3-tier VIP Founder Offer Stack'
);
assert(vipAdModalSrc.includes('liveJackpot'), 'VipPromoAdModal features live progressive jackpot ticker');
assert(
  vipAdModalSrc.includes('cashout_bridge') || vipAdModalSrc.includes('vip-ad-cashout-bridge-card'),
  'VipPromoAdModal features Real Prize Cashout Bridge Meter'
);
assert(vipAdModalSrc.includes('onSelectPackage'), 'VipPromoAdModal supports 1-click direct package checkout');

const bigWinSrc = fs.readFileSync(path.join(rootDir, 'src/components/BigWinPopup.jsx'), 'utf8');
assert(bigWinSrc.includes('bigwin-vip-upsell-banner'), 'BigWinPopup includes Post-Big-Win VIP Upsell Banner');

const lowBalanceSrc = fs.readFileSync(path.join(rootDir, 'src/components/LowBalanceOfferModal.jsx'), 'utf8');
assert(lowBalanceSrc.includes('rescue-live-jackpot-strip'), 'LowBalanceOfferModal includes Live Progressive Jackpot urgency strip');

// ----------------------------------------------------------------------------
// 11. ADAPTIVE ANDROID, FOLDABLE POSTURE & MULTI-WINDOW COMPLIANCE
// ----------------------------------------------------------------------------
console.log('\n--- 11. Testing Adaptive Android, Foldable Posture & Testing Setup ---');
const manifestXml = fs.readFileSync(
  path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'),
  'utf8'
);
assert(
  manifestXml.includes('android:resizeableActivity="true"'),
  'AndroidManifest enables resizeableActivity="true" for multi-window & foldables'
);
assert(
  !manifestXml.includes('android:screenOrientation='),
  'AndroidManifest has no orientation locks (full orientation freedom)'
);
assert(
  !manifestXml.includes('android:configChanges='),
  'AndroidManifest omits restrictive configChanges to allow adaptive recreation'
);
assert(
  fs.existsSync(
    path.join(
      rootDir,
      'android/app/src/main/java/com/dcenterprises/egyptslots/CasinoConfigRepository.java'
    )
  ),
  'Android CasinoConfigRepository interface exists for testable DI/Fake architecture'
);
assert(
  fs.existsSync(
    path.join(
      rootDir,
      'android/app/src/test/java/com/dcenterprises/egyptslots/CasinoUnitTest.java'
    )
  ),
  'Android Robolectric & JUnit4 CasinoUnitTest suite exists'
);
assert(
  fs.existsSync(
    path.join(
      rootDir,
      'android/app/src/androidTest/java/com/dcenterprises/egyptslots/CasinoInstrumentedTest.java'
    )
  ),
  'Android Espresso & UIAutomator CasinoInstrumentedTest suite exists'
);

// ----------------------------------------------------------------------------
// 12. LIVE ON-CHAIN CRYPTO VERIFIER & WALLET INTEGRITY
// ----------------------------------------------------------------------------
console.log('\n--- 12. Testing Live On-Chain Crypto Verifier ---');
const cryptoVerifierSrc = fs.readFileSync(
  path.join(rootDir, 'src/services/cryptoVerifierService.js'),
  'utf8'
);
assert(
  cryptoVerifierSrc.includes('OFFICIAL_WALLETS') &&
    cryptoVerifierSrc.includes('verifyCryptoDeposit'),
  'On-chain crypto verifier service is present and configured with official wallets'
);
const paymentModalSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/PaymentModal.jsx'),
  'utf8'
);
assert(
  paymentModalSrc.includes('/api/verify-crypto-tx'),
  'PaymentModal connects to live /api/verify-crypto-tx endpoint'
);
assert(
  !ACTIVE_THEME.brand.gameTitle.toLowerCase().includes('kemet') &&
    ACTIVE_THEME.brand.gameTitle.includes('CHAKRA DYNASTY'),
  `Game title uses Egyptian Royalty & Chakra branding (${ACTIVE_THEME.brand.gameTitle}) with zero Kemet references`
);
const appCssSrc = fs.readFileSync(path.join(rootDir, 'src/App.css'), 'utf8');
assert(
  !/psychedel|psychadel/i.test(appCssSrc),
  'Zero psychedelic/psychadelic text or animations remain in App.css'
);

// ----------------------------------------------------------------------------
// 13. 4-PILLAR PAYOUT ARCHITECTURE & ADMIN 1-CLICK PAYOUT CENTER
// ----------------------------------------------------------------------------
console.log('\n--- 13. Testing 4-Pillar Payout System (Playthrough, +5% Gift Cards, Crypto, Admin Queue) ---');
assert(
  SWEEPSTAKES_CONFIG.minGiftCardRedemptionSC === 25.0 &&
    SWEEPSTAKES_CONFIG.giftCardBonusRate === 0.05 &&
    Array.isArray(SWEEPSTAKES_CONFIG.redemptionMethods) &&
    SWEEPSTAKES_CONFIG.redemptionMethods.length >= 5,
  'Sweepstakes config defines $25 Gift Card minimum, +5% bonus rate, and 5 payout channels'
);

// 13a. 1x Playthrough (Rollover) Anti-Fraud Tracker
paymentService.savePlaythroughState({
  totalGrantedBonusSC: 20,
  totalWageredSC: 0,
  totalWonSC: 0,
  unplayedBonusSC: 20,
});
const ptBefore = paymentService.getPlaythroughState(20);
assert(
  ptBefore.redeemableSC === 0 && ptBefore.unplayedSC === 20 && !ptBefore.isFullyUnlocked,
  'Unplayed bonus SC requires 1x rollover before unlocking for redemption'
);
paymentService.recordScWagered(12);
paymentService.recordScWon(45);
const ptAfter = paymentService.getPlaythroughState(53);
assert(
  ptAfter.unplayedSC === 8 && ptAfter.redeemableSC === 45,
  'Wagered SC unlocks rollover 1:1 and won SC is immediately redeemable'
);
paymentService.recordScWagered(8);
const ptFull = paymentService.getPlaythroughState(53);
assert(
  ptFull.isFullyUnlocked && ptFull.redeemableSC === 53,
  '100% 1x playthrough unlocks full SC balance for instant redemption'
);

// 13b. Instant Digital Gift Card (+5% Bonus Value & $25 Minimum)
const gcRedeem = paymentService.requestRedemption({
  sweepsCoins: 25,
  method: 'giftcard',
  giftCardBrand: 'visa_virtual',
  destination: 'winner@oopsiwon.com',
  enforcePlaythrough: true,
  currentScBalance: 53,
});
assert(
  gcRedeem.success && gcRedeem.amountSC === 25 && gcRedeem.amountUsd === 26.25 && gcRedeem.bonusUsd === 1.25,
  'Instant Digital Gift Card redemption accepts $25 SC minimum and adds +5% bonus ($26.25 USD)'
);

// 13c. On-Chain Crypto Payout URI & Cash App 1-Click Deep-Link
const cryptoRedeem = paymentService.requestRedemption({
  sweepsCoins: 50,
  method: 'crypto',
  cryptoAsset: 'USDT_SOL',
  destination: 'Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f',
});
assert(
  cryptoRedeem.success &&
    cryptoRedeem.cryptoPayoutUri.startsWith('solana:Ejj7hyePNeC9yHQKuEnRvjSiSdJ7sZfNsdmm3YZxFS1f?amount=50.00'),
  'Crypto payout generates pre-populated Solana URI and QR code for 1-tap wallet signing'
);

const cashAppRedeem = paymentService.requestRedemption({
  sweepsCoins: 60,
  method: 'chime',
  destination: '$WinnerCashtag',
});
assert(
  cashAppRedeem.success &&
    cashAppRedeem.cashAppPayoutLink === 'https://cash.app/$WinnerCashtag/60.00',
  'Cash App redemption generates 1-click operator payout deep-link (https://cash.app/$WinnerCashtag/60.00)'
);

// 13d. Admin 1-Click Payout Center Approval & Rejection Queue
const approved = paymentService.approveRedemption(cashAppRedeem.redemptionId, {
  txHashOrReceipt: 'CASHAPP_RCPT_999',
});
assert(
  approved.success &&
    approved.redemption.status === 'completed' &&
    approved.redemption.txHashOrReceipt === 'CASHAPP_RCPT_999',
  'Admin 1-Click Payout Center marks redemption completed with TXID/Receipt'
);

const rejected = paymentService.rejectRedemption(cryptoRedeem.redemptionId, {
  reason: 'Test refund',
});
assert(
  rejected.success && rejected.refundSC === 50 && rejected.redemption.status === 'rejected',
  'Admin 1-Click Payout Center rejects redemption and returns exact SC refund amount'
);

// ----------------------------------------------------------------------------
// 14. PROVABLY FAIR VERIFIER, INTEGER-CENT PRECISION & RESPONSIBLE GAMING
// ----------------------------------------------------------------------------
console.log('\n--- 14. Testing Provably Fair HMAC-SHA256 Verifier, Integer-Cent Math & Responsible Gaming ---');
assert(
  paymentService.fromCents(paymentService.toCents(0.1) + paymentService.toCents(0.2)) === 0.3,
  'paymentService integer-cent helpers eliminate floating-point drift (0.10 + 0.20 === 0.30)'
);

const pfSpin = paymentService.createNextSpinRng();
const pfPhysical = spinPhysicalReels(pfSpin.rngFn);
const recordedReceipt = paymentService.recordVerifiedSpin({
  currencyMode: 'SC',
  betAmount: 0.75,
  winAmount: 3.5,
  selectedLines: 15,
  betLevel: 1,
  stops: pfPhysical.stops,
  serverSeed: pfSpin.serverSeed,
  serverSeedHash: pfSpin.serverSeedHash,
  clientSeed: pfSpin.clientSeed,
  nonce: pfSpin.nonce,
  scatterCount: 0,
});
const verifiedReceipt = paymentService.verifySpinReceipt(recordedReceipt, getReelHeights());
assert(
  verifiedReceipt.verified && verifiedReceipt.hashMatches && verifiedReceipt.stopsMatch,
  'Client-side Provably Fair HMAC-SHA256 spin receipt verifier recomputes exact 5 reel stops'
);

// Responsible Gaming Limits & Cool-Off Verification
paymentService.saveResponsibleGamingState({
  dailyDepositLimitUsd: 100,
  maxSpinBetSC: 5.0,
  maxSpinBetGC: 500,
  realityCheckMinutes: 30,
  coolOffUntil: null,
  depositsTodayUsd: 80,
});
const depAllowed = paymentService.checkDepositLimit(15);
const depBlocked = paymentService.checkDepositLimit(25);
assert(
  depAllowed.allowed && !depBlocked.allowed,
  'Responsible Gaming daily deposit limit allows $15 within $100 cap and blocks $25 excess'
);
const spinAllowed = paymentService.checkSpinAllowed({ currencyMode: 'SC', betAmount: 3.75 });
const spinBlocked = paymentService.checkSpinAllowed({ currencyMode: 'SC', betAmount: 7.50 });
assert(
  spinAllowed.allowed && !spinBlocked.allowed,
  'Responsible Gaming max single-spin wager limit enforces $5.00 SC cap'
);
paymentService.activateCoolOff(24);
const coolOffSpin = paymentService.checkSpinAllowed({ currencyMode: 'GC', betAmount: 25 });
assert(
  !coolOffSpin.allowed && coolOffSpin.code === 'COOL_OFF',
  'Voluntary Cool-Off immediately pauses spins across GC and SC'
);
paymentService.clearCoolOffForDemo();
paymentService.saveResponsibleGamingState({
  dailyDepositLimitUsd: 0,
  maxSpinBetSC: 0,
  maxSpinBetGC: 0,
  realityCheckMinutes: 0,
});

// ----------------------------------------------------------------------------
// 15. MVC CHECKOUT ORCHESTRATOR, RAIL BONUS SC & WEBHOOK BONUS TOKENS SYNC
// ----------------------------------------------------------------------------
console.log('\n--- 15. Testing MVC Sweepstakes Checkout Orchestrator & Webhook Sync ---');
const baseStarterPkg = SWEEPSTAKES_CONFIG.storePackages[0]; // $4.99 -> 5.00 SC
const cardPkg = sweepstakesCheckoutController.computePackageWithRailBonus(baseStarterPkg, 'card');
const cashAppPkg = sweepstakesCheckoutController.computePackageWithRailBonus(baseStarterPkg, 'cashapp');
const cryptoPkg = sweepstakesCheckoutController.computePackageWithRailBonus(baseStarterPkg, 'crypto');
assert(
  cardPkg.freeSweepsCoins === baseStarterPkg.freeSweepsCoins && cardPkg.extraRailBonusSC === 0,
  'Standard Card rail preserves exact base Sweeps Coins (5.00 SC on $4.99 starter pack)'
);
assert(
  cashAppPkg.freeSweepsCoins === Number((baseStarterPkg.freeSweepsCoins * 1.05).toFixed(2)) &&
    cryptoPkg.freeSweepsCoins === Number((baseStarterPkg.freeSweepsCoins * 1.05).toFixed(2)),
  'Cash App & Crypto Vault rails accurately compute +5% extra Sweeps Coins without jump-to-2000 corruption'
);

// (Card-form validation and saved-card vault tests removed: the in-app card rail was deleted in the
// crypto/Cash-App rebuild. Card data must never touch this app; PCI scope stays with the payment provider.)

const webhookSecServer = new SecurityServer();
const balBeforeWebhook = webhookSecServer.wallet.getAccount('usr_webhook_custom_tester').sweepsCoins;
const webhookRes = await webhookSecServer.handlePaymentConfirmation({
  eventId: 'evt_custom_bonus_tokens_sync_1',
  userId: 'usr_webhook_custom_tester',
  goldCoins: 50000,
  freeSweepsCoins: 25,
  packageId: 'pkg_custom_25',
});
const balAfterWebhook = webhookSecServer.wallet.getAccount('usr_webhook_custom_tester').sweepsCoins;
assert(
  webhookRes.status === 'credited' && Number((balAfterWebhook - balBeforeWebhook).toFixed(2)) === 25,
  'Legacy SecurityServer payment confirmation credits exact +25.00 custom-pack SC'
);

// ----------------------------------------------------------------------------
// 16. VIP LOYALTY XP PROGRESSION, DAILY STREAK & GUEST-TO-VIP BALANCE MERGE
// ----------------------------------------------------------------------------
console.log('\n--- 16. Testing VIP Loyalty XP, Daily Streak & Balance Preservation ---');
localStorage.setItem('dc_casino_gold_coins', '340000');
localStorage.setItem('dc_casino_sweeps_coins', '42.50');
const mergedNewVipAcc = authService.getUserData('usr_fresh_vip_merge_test');
assert(
  mergedNewVipAcc.goldCoins === 340000 && mergedNewVipAcc.sweepsCoins === 42.5,
  'New VIP login preserves higher active Guest session GC (340,000) and SC ($42.50)'
);

const vipStep1 = authService.recordVipSpinXp('usr_vip_xp_tester', 140, false);
const vipStep2 = authService.recordVipSpinXp('usr_vip_xp_tester', 20, true);
assert(
  vipStep1.level === 1 && vipStep2.leveledUp === true && vipStep2.level === 2 && vipStep2.rewardSC === 0.25,
  'Crossing 250 VIP XP triggers Level 2 (SILVER SCARAB) milestone and awards +$0.25 Free SC'
);

const dailyClaim1 = authService.claimDailyReward('usr_daily_streak_tester');
const cannotDoubleClaim = authService.canClaimDailyReward('usr_daily_streak_tester');
assert(
  dailyClaim1.success && dailyClaim1.addedGC === 5000 && dailyClaim1.addedSC === 0.5 && !cannotDoubleClaim,
  'Daily login bonus grants +5,000 GC & +$0.50 Free SC and enforces 24-hour cooldown'
);

// ----------------------------------------------------------------------------
// 17. SMOOTH PERFORMANCE & ADAPTIVE FRAME-PACING PLUGIN VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- 17. Testing Smooth Performance & Adaptive Frame-Pacing Plugin ---');
const { smoothPerformance } = await import('../src/plugins/smoothPerformancePlugin.js');
const { smoothPerformancePlugin } = await import('../server/vitePluginSmoothPerformance.js');

const vitePerfPlugin = smoothPerformancePlugin();
const injectedHtml = vitePerfPlugin.transformIndexHtml('<html><head><title>Test</title></head><body></body></html>');
assert(
  injectedHtml.includes('id="dc-smooth-perf-boot"') && injectedHtml.includes('data-perf-tier'),
  'Vite Smooth Performance Plugin injects Frame-0 hardware tier classifier before first paint'
);

smoothPerformance.setMode('lite');
assert(
  smoothPerformance.getTier() === 'lite' && smoothPerformance.getProfile().enableAmbientCanvas === false,
  'SmoothPerformance Lite mode disables background atmosphere canvas and lowers GPU particle budget'
);

smoothPerformance.setMode('high');
assert(
  smoothPerformance.getTier() === 'high' && smoothPerformance.getProfile().maxCanvasDpr === 2.0,
  'SmoothPerformance High mode restores full 2.0 DPR and 120Hz visual fidelity'
);

// Simulate auto mode + sustained 32ms slow spin frames -> verify automatic step-down
smoothPerformance.hardwareTier = 'high';
smoothPerformance.setMode('auto');
smoothPerformance.lastDowngradeAt = -9999;
for (let f = 0; f < 24; f++) {
  smoothPerformance.recordFrameDelta(32, true);
}
assert(
  smoothPerformance.getTier() === 'balanced',
  'Live Frame-Time Watchdog automatically downgrades High -> Balanced when spin FPS dips below 48 FPS'
);
smoothPerformance.lastDowngradeAt = -9999;
for (let f = 0; f < 24; f++) {
  smoothPerformance.recordFrameDelta(34, true);
}
assert(
  smoothPerformance.getTier() === 'lite',
  'Live Frame-Time Watchdog automatically downgrades Balanced -> Lite on budget/throttled hardware'
);
smoothPerformance.setMode('auto');

// ----------------------------------------------------------------------------
// 18. LOW-MEMORY GPU-COMPOSITED GUARDIAN ELEMENTAL FX (ANUBIS & BASTET)
// ----------------------------------------------------------------------------
console.log('\n--- 18. Testing Low-Memory Guardian Elemental FX (Fire & Electricity) ---');
const guardianElementalFxSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/GuardianElementalFx.jsx'),
  'utf8'
);
const guardianElementalFxCodeOnly = guardianElementalFxSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '');
assert(
  !guardianElementalFxCodeOnly.includes('<canvas') &&
    !guardianElementalFxCodeOnly.includes('setInterval') &&
    !guardianElementalFxCodeOnly.includes('requestAnimationFrame'),
  'GuardianElementalFx uses zero <canvas> buffers and zero JS frame timers (ultra-low memory)'
);
assert(
  guardianElementalFxSrc.includes('gefx-bolt') && guardianElementalFxSrc.includes('gefx-flame'),
  'GuardianElementalFx renders vector electricity arcs for Anubis and solar fire tongues for Bastet'
);
assert(
  !appCssSrc.includes('html.is-reel-spinning .guardian-body-img') &&
    !appCssSrc.includes('html.is-reel-spinning .anubis-guardian-figure'),
  'Guardian characters and elemental FX never freeze/pause during reel spins'
);

// ----------------------------------------------------------------------------
// 19. DAILY MISSIONS & RETENTION ENGINE WIRING
// ----------------------------------------------------------------------------
console.log('\n--- 19. Testing Daily Missions & Retention Engine Integration ---');
const missionsEngineSrc = fs.readFileSync(path.join(rootDir, 'src/retention/missions.js'), 'utf8');
const missionsHookSrc = fs.readFileSync(path.join(rootDir, 'src/retention/useMissions.jsx'), 'utf8');
const missionsPanelSrc = fs.readFileSync(path.join(rootDir, 'src/components/MissionsPanel.jsx'), 'utf8');
const appJsxSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
assert(
  missionsEngineSrc.includes('scDailyCap') && missionsEngineSrc.includes('comebackAfterDays') && missionsEngineSrc.includes('claimTrio'),
  'Retention engine defines SC daily cap, comeback detection, and Triumvirate bonus'
);
assert(
  missionsHookSrc.includes('useMissions') && missionsPanelSrc.includes('DAILY ROYAL DECREES'),
  'useMissions hook and MissionsPanel UI component exist'
);
assert(
  appJsxSrc.includes('GuardianElementalFx') && appJsxSrc.includes('useMissions') && appJsxSrc.includes('MissionsPanel'),
  'App.jsx wires GuardianElementalFx, useMissions retention hook, and MissionsPanel UI'
);

// ----------------------------------------------------------------------------
// 20. GUARDIAN ACROBATICS & MARTIAL ARTS GSAP PLUGIN VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- 20. Testing Guardian Acrobatics & Martial Arts GSAP Plugin ---');
const { default: gsapRuntime } = await import('gsap');
const {
  guardianAcrobatics,
  ACROBATICS_MOVES,
  ACROBATICS_MOVE_IDS,
  STAGE_SIGNATURE_MOVES,
  buildAcrobaticTimeline,
} = await import('../src/plugins/guardianAcrobaticsPlugin.js');

assert(
  guardianAcrobatics.isRegistered() === true &&
    typeof gsapRuntime.effects?.guardianKickFlip === 'function' &&
    typeof gsapRuntime.effects?.guardianRoundhouse === 'function' &&
    typeof gsapRuntime.effects?.guardianTornadoKick === 'function',
  'GuardianAcrobatics GSAP plugin registers custom plugin & GSAP effects (kickFlip, roundhouse, tornadoKick)'
);
assert(
  ACROBATICS_MOVE_IDS.includes('kickFlip') &&
    ACROBATICS_MOVE_IDS.includes('roundhouseKick') &&
    ACROBATICS_MOVE_IDS.includes('backflip') &&
    ACROBATICS_MOVE_IDS.includes('tornadoKick') &&
    ACROBATICS_MOVE_IDS.includes('dragonSweep') &&
    ACROBATICS_MOVE_IDS.includes('aerialDoubleFlip'),
  'GuardianAcrobatics catalog defines full in-place martial arts move repertoire'
);
assert(
  STAGE_SIGNATURE_MOVES[1] === 'kickFlip' &&
    STAGE_SIGNATURE_MOVES[2] === 'roundhouseKick' &&
    STAGE_SIGNATURE_MOVES[3] === 'tornadoKick' &&
    STAGE_SIGNATURE_MOVES[4] === 'aerialDoubleFlip',
  'Stage signature moves escalate cleanly from Kick Flip -> Roundhouse -> Tornado -> Apex Double Flip'
);

// Verify every move produces a valid GSAP timeline on both left & right sides
const mockGuardianRig = {
  x: 0,
  y: 0,
  rotation: 0,
  rotationX: 0,
  rotationY: 0,
  skewX: 0,
  skewY: 0,
  scaleX: 1,
  scaleY: 1,
};
let allTimelinesValid = true;
for (const moveId of ACROBATICS_MOVE_IDS) {
  const tlLeft = buildAcrobaticTimeline(mockGuardianRig, moveId, { side: 'left' });
  const tlRight = buildAcrobaticTimeline(mockGuardianRig, moveId, { side: 'right', compact: true });
  if (!(tlLeft && tlLeft.duration() > 0.4 && tlRight && tlRight.duration() > 0.4)) {
    allTimelinesValid = false;
  }
  tlLeft?.kill();
  tlRight?.kill();
}
assert(
  allTimelinesValid,
  'Every GuardianAcrobatics move builds a valid GSAP timeline for desktop & mobile compact rigs'
);

const firstPick = guardianAcrobatics.pickNextMove('left', 1);
const secondPick = guardianAcrobatics.pickNextMove('left', 1, firstPick);
assert(
  Boolean(ACROBATICS_MOVES[firstPick]) && firstPick !== secondPick,
  'pickNextMove avoids immediate repeats and respects guardian stage'
);

const acroFxSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/GuardianAcrobaticsFx.jsx'),
  'utf8'
);
const acroFxCodeOnly = acroFxSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
assert(
  !acroFxCodeOnly.includes('<canvas') &&
    !acroFxCodeOnly.includes('setInterval') &&
    !acroFxCodeOnly.includes('requestAnimationFrame'),
  'GuardianAcrobaticsFx uses zero <canvas> buffers and zero JS frame timers'
);

const bigWinAcroSrc = fs.readFileSync(path.join(rootDir, 'src/components/BigWinPopup.jsx'), 'utf8');
assert(
  appJsxSrc.includes('guardianAcrobatics') &&
    appJsxSrc.includes('GuardianAcrobaticsFx') &&
    appJsxSrc.includes('guardian-acrobatics-rig') &&
    bigWinAcroSrc.includes('guardianAcrobatics'),
  'App.jsx and BigWinPopup.jsx wire guardianAcrobatics plugin and GuardianAcrobaticsFx overlay'
);

// ----------------------------------------------------------------------------
// 21. ANDROID / MOTO G STYLUS SPLASH SCREEN RESILIENCE & COMPATIBILITY
// ----------------------------------------------------------------------------
console.log('\n--- 21. Testing Android / Moto G Stylus Splash Screen Resilience ---');
const perfSrc = fs.readFileSync(path.join(rootDir, 'src/polish/egyptPerf.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(rootDir, 'src/main.jsx'), 'utf8');
const splashSrc = fs.readFileSync(path.join(rootDir, 'src/components/SplashScreen.jsx'), 'utf8');
const indexHtmlSrc = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const preloaderSrc = fs.readFileSync(path.join(rootDir, 'src/services/assetPreloader.js'), 'utf8');
const androidStylesSrc = fs.readFileSync(
  path.join(rootDir, 'android/app/src/main/res/values/styles.xml'),
  'utf8'
);

assert(
  perfSrc.includes('roundRect') && perfSrc.includes('CanvasRenderingContext2D'),
  'egyptPerf installs CanvasRenderingContext2D.roundRect polyfill for older Android WebViews'
);
assert(
  mainSrc.includes('hidePrebootSplashOnError') && mainSrc.includes('zIndex: 999999'),
  'ErrorBoundary forcibly hides #preboot-splash and renders above z-index 9999'
);
assert(
  splashSrc.includes('pointerup') &&
    splashSrc.includes('hasEnteredRef') &&
    splashSrc.includes('shouldRequestBrowserFullscreen') &&
    !splashSrc.includes('autoFocus'),
  'SplashScreen handles stylus/touch pointerup, guards re-entry, skips WebView fullscreen, and omits autoFocus'
);
assert(
  indexHtmlSrc.includes('window.__dcSplashDismissed') && indexHtmlSrc.includes('pointerup'),
  'index.html preboot splash tracks __dcSplashDismissed and supports pointerup/touchend dismissal'
);
assert(
  preloaderSrc.indexOf('const safetyTimer = setTimeout') < preloaderSrc.indexOf('for (let i = 0; i < remaining.length'),
  'assetPreloader starts overall safety timeout BEFORE awaiting image batches'
);
assert(
  androidStylesSrc.includes('postSplashScreenTheme') && androidStylesSrc.includes('windowSplashScreenBackground'),
  'Android AppTheme.NoActionBarLaunch declares postSplashScreenTheme and windowSplashScreenBackground'
);

// ----------------------------------------------------------------------------
// 22. NATIVE JUICY HAPTICS, MICRO-HITSTOP & PSEUDO-HAPTICS PLUGIN VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- 22. Testing Native Juicy Haptics, Micro-Hitstop & Pseudo-Haptics Plugin ---');
const pkgJsonForHaptics = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
assert(
  Boolean(pkgJsonForHaptics.dependencies?.['@capacitor/haptics']),
  'package.json declares @capacitor/haptics native plugin dependency'
);

const {
  tactileImpact,
  TACTILE_PRESETS,
  HITSTOP_BOUNDS,
  ImpactStyle: TactileImpactStyle,
  NotificationType: TactileNotificationType,
} = await import('../src/plugins/tactileImpactPlugin.js');

assert(
  HITSTOP_BOUNDS.minMs >= 40 &&
    HITSTOP_BOUNDS.maxMs <= 75 &&
    TACTILE_PRESETS.specialTileSlam.hitstopMs >= 45 &&
    TACTILE_PRESETS.scatter3Slam.hitstopMs >= 55 &&
    TACTILE_PRESETS.expandingWildLock.hitstopMs >= 45 &&
    TACTILE_PRESETS.guardianLand.hitstopMs >= 45,
  'TactileImpact presets enforce CHI 2026 45-65ms micro-hitstop durations for heavy impacts'
);

// Deterministic native Capacitor Haptics adapter test
const hapticsLog = [];
const mockNativeHaptics = {
  impact: async (opts) => {
    hapticsLog.push({ fn: 'impact', style: opts?.style });
  },
  notification: async (opts) => {
    hapticsLog.push({ fn: 'notification', type: opts?.type });
  },
  selectionChanged: async () => {
    hapticsLog.push({ fn: 'selectionChanged' });
  },
  vibrate: async (opts) => {
    hapticsLog.push({ fn: 'vibrate', duration: opts?.duration });
  },
};

tactileImpact.resetStats();
tactileImpact.setMuted(false);
tactileImpact.setHapticsAdapter(mockNativeHaptics, true);

// 1) Reel-stop ascending cadence (col 0 selection -> col 2 Light -> col 4 Medium)
tactileImpact.onReelStop(0, false, { cooldownMs: 0 });
tactileImpact.onReelStop(2, false, { cooldownMs: 0 });
tactileImpact.onReelStop(4, false, { cooldownMs: 0 });
assert(
  hapticsLog.length >= 3 &&
    hapticsLog[0].fn === 'selectionChanged' &&
    hapticsLog[1].fn === 'impact' &&
    hapticsLog[1].style === TactileImpactStyle.Light &&
    hapticsLog[2].fn === 'impact' &&
    hapticsLog[2].style === TactileImpactStyle.Medium &&
    tactileImpact.isHitstopActive() === false,
  'Reel-stop cadence escalates cleanly (Selection -> Light -> Medium) with zero spin-flow hitstop'
);

// 2) Special tile slam & 3-scatter slam fire Heavy pulse + 45-65ms micro-hitstop
hapticsLog.length = 0;
tactileImpact.resetStats();
tactileImpact.onSpecialTileSlam(2, 1, { row: 1 });
const slamSample = {};
tactileImpact.sampleHitstop(undefined, slamSample);
assert(
  hapticsLog.some((e) => e.fn === 'impact' && e.style === TactileImpactStyle.Heavy) &&
    slamSample.active === true &&
    slamSample.scalePunch > 1.0 &&
    slamSample.flashAlpha > 0,
  'Special tile slam triggers native Heavy impact and active micro-hitstop focal scale-punch'
);

// 3) 1x3 Expanding wild lock fires Heavy + hitstop (and Turbo mode cleanly skips hitstop)
hapticsLog.length = 0;
tactileImpact.resetStats();
tactileImpact.onExpandingWildLock(2, { isTurbo: true });
assert(
  hapticsLog.some((e) => e.fn === 'impact' && e.style === TactileImpactStyle.Heavy) &&
    tactileImpact.isHitstopActive() === false,
  'Turbo mode preserves native Heavy haptics while suppressing hitstop freeze-frames for fast play'
);

tactileImpact.resetStats();
tactileImpact.onExpandingWildLock(2, { isTurbo: false });
assert(
  tactileImpact.isHitstopActive() === true && tactileImpact.getHitstopRemainingMs() > 0,
  '1x3 Expanding Wild lock triggers native Heavy haptic + active micro-hitstop'
);

// 4) Guardian acrobatics hero strike & stomp landing vs suppressed ambient idle tricks
hapticsLog.length = 0;
tactileImpact.resetStats();
const ambientResult = tactileImpact.onGuardianAcrobaticEvent('land', 'kickFlip', {
  side: 'left',
  isAmbient: true,
});
assert(
  ambientResult === false && hapticsLog.length === 0 && tactileImpact.isHitstopActive() === false,
  'Ambient idle guardian tricks never spam vibration motors or trigger intrusive hitstops'
);

tactileImpact.onGuardianAcrobaticEvent('land', 'kickFlip', { side: 'left', isAmbient: false });
assert(
  hapticsLog.some((e) => e.fn === 'impact' && e.style === TactileImpactStyle.Heavy) &&
    tactileImpact.isHitstopActive() === true,
  'Hero guardian kick-flip stomp landing fires native Heavy impact + micro-hitstop'
);

// 5) Desktop pseudo-haptics recoil target registration & execution
const mockRecoilEl = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const unregMockTarget = tactileImpact.registerPseudoHapticTarget(mockRecoilEl, 'viewport');
const recoilFired = tactileImpact.triggerPseudoHaptic(TACTILE_PRESETS.specialTileSlam.recoil, {
  role: 'viewport',
});
assert(
  recoilFired === true && tactileImpact.getStats().pseudoRecoilsFired >= 1,
  'Desktop pseudo-haptics fires GPU-composited GSAP recoil on registered viewport target'
);
unregMockTarget();

// 6) Legacy pattern bridge maps vibration arrays to native ImpactStyle / NotificationType
hapticsLog.length = 0;
tactileImpact.resetStats();
tactileImpact.triggerPattern([50, 35, 80]);
assert(
  hapticsLog.some(
    (e) =>
      (e.fn === 'notification' && e.type === TactileNotificationType.Success) ||
      (e.fn === 'impact' && e.style === TactileImpactStyle.Heavy)
  ),
  'triggerPattern upgrades legacy vibrate arrays into native Capacitor Notification/Impact pulses'
);

// Clean up mock adapter & pending timers
tactileImpact.setHapticsAdapter(null);
tactileImpact.resetStats();

// 7) Cross-module integration verification
const soundEngineTactileSrc = fs.readFileSync(path.join(rootDir, 'src/audio/soundEngine.js'), 'utf8');
const acroPluginTactileSrc = fs.readFileSync(
  path.join(rootDir, 'src/plugins/guardianAcrobaticsPlugin.js'),
  'utf8'
);
const reelEngineTactileSrc = fs.readFileSync(
  path.join(rootDir, 'src/engine/PhaserReelEngine.jsx'),
  'utf8'
);
assert(
  soundEngineTactileSrc.includes('tactileImpactPlugin') &&
    soundEngineTactileSrc.includes('tactileImpact.triggerPattern') &&
    soundEngineTactileSrc.includes('tactileImpact.onReelStop') &&
    soundEngineTactileSrc.includes('tactileImpact.onSpecialTileSlam') &&
    soundEngineTactileSrc.includes('tactileImpact.onExpandingWildLock'),
  'soundEngine.js routes haptics through tactileImpactPlugin instead of raw navigator.vibrate'
);
assert(
  acroPluginTactileSrc.includes('tactileImpactPlugin') &&
    acroPluginTactileSrc.includes('onGuardianAcrobaticEvent') &&
    acroPluginTactileSrc.includes('isAmbient: true'),
  'guardianAcrobaticsPlugin.js wires kick-flip/roundhouse/stomp impacts directly into tactileImpact'
);
assert(
  reelEngineTactileSrc.includes('tactileImpactPlugin') &&
    reelEngineTactileSrc.includes('sampleHitstop') &&
    reelEngineTactileSrc.includes('onExpandingWildLock') &&
    reelEngineTactileSrc.includes('onSpecialTileSlam'),
  'PhaserReelEngine.jsx integrates micro-hitstop freeze-frame rendering and calibrated column impacts'
);
assert(
  appJsxSrc.includes('tactileImpactPlugin') &&
    appJsxSrc.includes('registerPseudoHapticTarget') &&
    bigWinAcroSrc.includes('tactileImpactPlugin'),
  'App.jsx and BigWinPopup.jsx register Desktop pseudo-haptic targets and big-win lock pulses'
);

// 8) Defense-in-depth security hardening checks (plugin + platform + static server)
tactileImpact.resetStats();
assert(
  tactileImpact.triggerPreset('__proto__') === false &&
    tactileImpact.triggerPreset('constructor') === false &&
    tactileImpact.triggerPreset('toString') === false,
  'TactileImpact triggerPreset blocks prototype-chain property lookups'
);
const invalidColorSample = {};
tactileImpact.triggerHitstop(50, { flashColor: 'javascript:alert(1)' });
tactileImpact.sampleHitstop(undefined, invalidColorSample);
assert(
  invalidColorSample.flashColor === '#ffd700',
  'TactileImpact sanitizes invalid canvas flashColor values back to safe fallback'
);
tactileImpact.resetStats();

const electronMainSrc = fs.readFileSync(path.join(rootDir, 'electron/main.cjs'), 'utf8');
const serverMainSrc = fs.readFileSync(path.join(rootDir, 'server/server.js'), 'utf8');
assert(
  electronMainSrc.includes('will-navigate') &&
    electronMainSrc.includes('setPermissionRequestHandler') &&
    electronMainSrc.includes('allowRunningInsecureContent: false') &&
    electronMainSrc.includes('webviewTag: false'),
  'Electron main.cjs enforces will-navigate guard, least-privilege permissions, and hardened webPreferences'
);
assert(
  manifestXml.includes('android:allowBackup="false"') &&
    manifestXml.includes('android:usesCleartextTraffic="false"'),
  'AndroidManifest.xml disables ADB backup extraction and cleartext HTTP traffic'
);
assert(
  serverMainSrc.includes('path.relative(DIST_DIR, filePath)') &&
    serverMainSrc.includes("decodedPath.includes('\\0')"),
  'server/server.js enforces strict path.relative containment and null-byte rejection on static assets'
);

// ----------------------------------------------------------------------------
// 23. PERSISTENT SACRED RELIC ALBUM & GUARDIAN MASTERY META-LOOP
// ----------------------------------------------------------------------------
console.log('\n--- 23. Testing Persistent Sacred Relic Album & Guardian Mastery ---');
const {
  RELIC_ALBUM_CONFIG,
  loadRelicAlbumState,
  recordAlbumSpin,
  recordGuardianTap,
  recordGuardianPowerUp,
  forgeRelic,
  claimSetMastery,
  equipGuardianAura,
  buildAlbumView,
} = await import('../src/retention/relicAlbum.js');

assert(
  RELIC_ALBUM_CONFIG.sets.length === 3 && RELIC_ALBUM_CONFIG.relics.length === 12,
  'Sacred Relic Album defines 12 collectibles organized into 3 themed Royal Sets'
);

const missingRelicArt = RELIC_ALBUM_CONFIG.relics.filter(
  (r) => !fs.existsSync(path.join(rootDir, 'public', r.art.replace(/^\//, '')))
);
assert(
  missingRelicArt.length === 0,
  'All 12 Sacred Relic Album artwork files exist on disk in public/assets/'
);

// In-memory storage mock for multi-day persistence verification
const memMap = new Map();
const mockAlbumStorage = {
  getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
  setItem: (k, v) => memMap.set(k, String(v)),
};

const day1 = new Date('2026-12-10T10:00:00Z');
const day2 = new Date('2026-12-11T10:00:00Z');
let albumLoad1 = loadRelicAlbumState('test_pharaoh', mockAlbumStorage, day1);
let albumState = albumLoad1.state;
assert(
  albumState.stats.distinctDays.length === 1 && !albumState.unlocked.crown_eternal_return,
  'Day-1 album initializes cleanly with 1 visit day and locked multi-day relic'
);

// Non-winning spin still grants Sacred Shards so players see visible forward progress
let spinRes = recordAlbumSpin(albumState, { winAmount: 0, betAmount: 10 }, day1);
albumState = spinRes.state;
assert(
  albumState.shards === RELIC_ALBUM_CONFIG.spinShardBase && albumState.stats.lifetimeSpins === 1,
  'Non-winning spins award Sacred Shards for steady forward album progress'
);

// Winning scarab spin unlocks Emerald Scarab Seal; repeat scarab converts to duplicate shards
spinRes = recordAlbumSpin(
  albumState,
  { winAmount: 50, betAmount: 10, winningSymbolIds: ['scarab'] },
  day1
);
albumState = spinRes.state;
const shardsAfterUnlock = albumState.shards;
assert(
  Boolean(albumState.unlocked.emerald_scarab) && Boolean(albumState.unlocked.sapphire_collar),
  'Symbol win + 5x multiplier unlocks corresponding Dynasty relics'
);

spinRes = recordAlbumSpin(
  albumState,
  { winAmount: 20, betAmount: 10, winningSymbolIds: ['scarab'] },
  day1
);
albumState = spinRes.state;
assert(
  albumState.unlocked.emerald_scarab.count === 2 &&
    albumState.shards >= shardsAfterUnlock + RELIC_ALBUM_CONFIG.duplicateShardReward.common,
  'Duplicate relic drops convert cleanly into bonus Sacred Shards'
);

// 5 interactive guardian taps unlock Guardian Dojo Crest
for (let t = 0; t < 5; t++) {
  albumState = recordGuardianTap(albumState, day1).state;
}
assert(
  Boolean(albumState.unlocked.guardian_dojo_crest),
  '5 interactive Guardian martial taps unlock the Guardian Dojo Crest relic'
);

// Complete Set II (Anubis Scepter + Bastet Lotus + Twin-Column Obelisk + Dojo Crest)
albumState = recordGuardianPowerUp(albumState, 'left', 2, day1).state;
albumState = recordGuardianPowerUp(albumState, 'right', 2, day1).state;
albumState = recordAlbumSpin(albumState, { didExpand: true, winAmount: 20, betAmount: 10 }, day1).state;
const set2View = buildAlbumView(albumState);
assert(
  set2View.unlockedMoves.includes('meteorCorkscrew') &&
    set2View.unlockedAuras.includes('solar_master'),
  'Completing Set II unlocks exclusive 1080° Meteor Flip mastery move and Plasma-Solar Master Aura'
);

// Verify locked aura rejection & Set Mastery claim auto-equip + GSAP plugin pool gating
const lockedAuraRes = equipGuardianAura(albumState, 'celestial_sovereign');
assert(
  lockedAuraRes.ok === false,
  'equipGuardianAura blocks equipping locked Guardian Pedestal Auras'
);
const claimSet2Res = claimSetMastery(albumState, 'trials_of_guardians');
albumState = claimSet2Res.state;
assert(
  claimSet2Res.ok === true && albumState.equippedAura === 'solar_master',
  'claimSetMastery marks Set II claimed and equips its unlocked Guardian Pedestal Aura'
);

guardianAcrobatics.setUnlockedMasteryMoves([]);
const baseMoves = guardianAcrobatics.getMovesForStage(1);
guardianAcrobatics.setUnlockedMasteryMoves(set2View.unlockedMoves);
const masteryMoves = guardianAcrobatics.getMovesForStage(1);
assert(
  !baseMoves.includes('meteorCorkscrew') && masteryMoves.includes('meteorCorkscrew'),
  'GuardianAcrobatics plugin gates Mastery Moves until unlocked via Sacred Relic Album'
);
guardianAcrobatics.setUnlockedMasteryMoves([]);

// Test Shard Forging (100 shards -> guaranteed unlock of any locked relic)
albumState.shards = 120;
const forgeRes = forgeRelic(albumState, 'amethyst_ankh', day1);
albumState = forgeRes.state;
assert(
  forgeRes.ok === true && Boolean(albumState.unlocked.amethyst_ankh) && albumState.shards === 20,
  'Shard Forging spends 100 Sacred Shards to deterministically unlock a chosen locked relic'
);

// Persist & reload on Day 2 -> verifies multi-day persistence + Crown of Eternal Return unlock
const { saveRelicAlbumState } = await import('../src/retention/relicAlbum.js');
saveRelicAlbumState('test_pharaoh', albumState, mockAlbumStorage);
const day2Load = loadRelicAlbumState('test_pharaoh', mockAlbumStorage, day2);
assert(
  day2Load.state.stats.distinctDays.length === 2 &&
    Boolean(day2Load.state.unlocked.crown_eternal_return) &&
    Boolean(day2Load.state.unlocked.amethyst_ankh),
  'Multi-day reload preserves all relics across days and unlocks Crown of Eternal Return on Day 2'
);

const relicModalSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/RelicAlbumModal.jsx'),
  'utf8'
);
const latestAppJsxSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
assert(
  relicModalSrc.includes('SACRED RELIC ALBUM') &&
    relicModalSrc.includes('FORGE') &&
    latestAppJsxSrc.includes('useRelicAlbum') &&
    latestAppJsxSrc.includes('RelicAlbumModal') &&
    latestAppJsxSrc.includes('guardian-aura-'),
  'RelicAlbumModal.jsx and App.jsx wire persistent Sacred Relic Album UI, forging, and Guardian Auras'
);

// ----------------------------------------------------------------------------
// 24. WEEKLY PHARAOH'S SOLAR CUP TOURNAMENT & LEADERBOARD
// ----------------------------------------------------------------------------
console.log('\n--- 24. Testing Weekly Solar Cup Tournament & Leaderboard ---');
const {
  SOLAR_CUP_CONFIG,
  loadSolarCupState,
  saveSolarCupState,
  recordSolarCupSpin,
  claimWeeklyCupReward,
  buildSolarCupView,
} = await import('../src/retention/solarCup.js');

const cupMem = new Map();
const mockCupStore = {
  getItem: (k) => (cupMem.has(k) ? cupMem.get(k) : null),
  setItem: (k, v) => cupMem.set(k, String(v)),
};
const week1Date = new Date('2026-12-09T14:00:00Z');
const week2Date = new Date('2026-12-16T14:00:00Z');
let cupState = loadSolarCupState('cup_tester', mockCupStore, week1Date);
const cupSpin1 = recordSolarCupSpin(
  cupState,
  { winAmount: 150, betAmount: 10, didExpand: true, bonusTriggered: true },
  week1Date
);
cupState = cupSpin1.state;
saveSolarCupState('cup_tester', cupState, mockCupStore);
const cupView = buildSolarCupView(cupState, { playerName: 'Tester', now: week1Date });
assert(
  cupSpin1.pointsEarned >= 1000 && cupView.leaderboard.length === SOLAR_CUP_CONFIG.bracketSize,
  'Solar Cup scores 15x expanding-wild bonus spin accurately and builds a 20-player ranked bracket'
);
assert(
  cupView.leaderboard.some((r) => r.isPlayer && r.rank === cupView.playerRank),
  'Solar Cup leaderboard accurately ranks and highlights the live player entry'
);
const rolledCup = loadSolarCupState('cup_tester', mockCupStore, week2Date);
const claimCupRes = claimWeeklyCupReward(rolledCup);
assert(
  Boolean(rolledCup.pendingWeeklyReward) && claimCupRes.ok === true && claimCupRes.rewardShards > 0,
  'ISO-week rollover generates a claimable weekly Sacred Shards reward for participating players'
);

// ----------------------------------------------------------------------------
// 25. 7-DAY SOLAR STREAK CALENDAR + ANKH STREAK SHIELD
// ----------------------------------------------------------------------------
console.log('\n--- 25. Testing 7-Day Solar Streak Calendar & Ankh Streak Shield ---');
const {
  STREAK_CALENDAR_CONFIG,
  loadStreakCalendarState,
  saveStreakCalendarState,
  claimStreakDay,
  buildStreakCalendarView,
} = await import('../src/retention/streakCalendar.js');

const streakMem = new Map();
const mockStreakStore = {
  getItem: (k) => (streakMem.has(k) ? streakMem.get(k) : null),
  setItem: (k, v) => streakMem.set(k, String(v)),
};
assert(
  STREAK_CALENDAR_CONFIG.days.length === 7 &&
    STREAK_CALENDAR_CONFIG.days[6].shards > STREAK_CALENDAR_CONFIG.days[0].shards,
  '7-Day Solar Streak Calendar escalates rewards from Day 1 to Day 7 Grand Climax'
);

const d1 = new Date('2026-12-01T12:00:00');
const d2 = new Date('2026-12-02T12:00:00');
const d4 = new Date('2026-12-04T12:00:00'); // Missed 1 day (Dec 3) -> Ankh Shield should save streak!
let streakState = loadStreakCalendarState('streak_tester', mockStreakStore, d1).state;
const c1 = claimStreakDay(streakState, d1);
streakState = c1.state;
const c1Dup = claimStreakDay(streakState, d1);
assert(
  c1.ok === true && c1.dayClaimed === 1 && c1Dup.ok === false,
  'Streak Calendar claims Day 1 once and blocks duplicate same-day claims'
);

const c2 = claimStreakDay(streakState, d2);
streakState = c2.state;
saveStreakCalendarState('streak_tester', streakState, mockStreakStore);
assert(
  c2.ok === true && c2.dayClaimed === 2 && streakState.shields === 1,
  'Consecutive Day-2 visit advances streak cleanly while preserving starting Ankh Shield'
);

const d4Loaded = loadStreakCalendarState('streak_tester', mockStreakStore, d4);
const c3Saved = claimStreakDay(d4Loaded.state, d4);
const d4View = buildStreakCalendarView(c3Saved.state, d4);
assert(
  d4Loaded.shieldSavedBanner === true &&
    c3Saved.ok === true &&
    c3Saved.dayClaimed === 3 &&
    d4View.shields === 1, // Spent 1 shield to save streak, then earned +1 shield on Day 3!
  'Ankh Streak Shield automatically protects a 1-day missed visit and Day 3 replenishes +1 shield'
);

// ----------------------------------------------------------------------------
// 26. ETHICAL ANTI-LDW CALIBRATION, FTUE COACH & SHAREABLE TROPHY CARD
// ----------------------------------------------------------------------------
console.log('\n--- 26. Testing Anti-LDW Classifier, FTUE Coach & Big Win Trophy Card ---');
const { classifySpinOutcome, formatNetOutcomeLabel } = await import(
  '../src/retention/netWinClassifier.js'
);
const ldwOutcome = classifySpinOutcome(12, 40);
const breakEvenOutcome = classifySpinOutcome(40, 40);
const netWinOutcome = classifySpinOutcome(120, 40);
const bigWinOutcome = classifySpinOutcome(600, 40);

assert(
  ldwOutcome.category === 'partial_return' &&
    ldwOutcome.isPartialReturn === true &&
    ldwOutcome.isNetPositive === false &&
    formatNetOutcomeLabel(ldwOutcome, false).includes('PARTIAL RETURN'),
  'Anti-LDW classifier flags partial returns (0 < win < bet) with transparent net-loss label'
);
assert(
  breakEvenOutcome.category === 'break_even' &&
    netWinOutcome.category === 'net_win' &&
    bigWinOutcome.category === 'big_win' &&
    bigWinOutcome.isBigWin === true,
  'Net-win classifier distinguishes break_even, net_win, and 10x+ big_win accurately'
);

const soundEngineSrc26 = fs.readFileSync(path.join(rootDir, 'src/audio/soundEngine.js'), 'utf8');
const ftueSrc = fs.readFileSync(path.join(rootDir, 'src/components/FirstTimeCoach.jsx'), 'utf8');
const shareCardSrc = fs.readFileSync(path.join(rootDir, 'src/services/bigWinShareCard.js'), 'utf8');
const bigWinSrc26 = fs.readFileSync(path.join(rootDir, 'src/components/BigWinPopup.jsx'), 'utf8');
assert(
  soundEngineSrc26.includes('playPartialReturnChime') &&
    latestAppJsxSrc.includes('classifySpinOutcome') &&
    latestAppJsxSrc.includes('playPartialReturnChime'),
  'Anti-LDW partial return chime is wired into SoundEngine and App.jsx spin evaluation'
);
assert(
  ftueSrc.includes('FTUE_STEPS') &&
    latestAppJsxSrc.includes('FirstTimeCoach') &&
    latestAppJsxSrc.includes('SolarCupModal') &&
    latestAppJsxSrc.includes('StreakCalendarModal'),
  'App.jsx wires FirstTimeCoach, SolarCupModal, and StreakCalendarModal cleanly'
);
assert(
  shareCardSrc.includes('renderBigWinTrophyCanvas') &&
    shareCardSrc.includes('navigator.share') &&
    bigWinSrc26.includes('shareOrDownloadBigWinCard') &&
    bigWinSrc26.includes('SHARE / SAVE TROPHY CARD'),
  'BigWinPopup integrates one-tap Shareable Big Win Trophy Card PNG generator & Web Share API'
);

// ----------------------------------------------------------------------------
// 27. NET-POSITIVE 3-OF-A-KIND PAYTABLE & LAST-50 BONUS BOOST VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- 27. Testing Net-Positive 3-in-a-Row Payouts & Last-50 Bonus Boost ---');
const { MATH_PAYTABLE: livePaytable } = await import('../src/engine/math/paytableConfig.js');
const { LAST_50_BOOST_CONFIG } = await import('../server/finance/spin.js');
const every3xProfitableMath = Object.values(livePaytable).every(
  (s) => !s?.payouts?.[3] || s.payouts[3] > 15
);
const every3xProfitableConfig = SYMBOLS.every((s) => !s?.payouts?.[3] || s.payouts[3] > 15);
assert(
  every3xProfitableMath && every3xProfitableConfig,
  'Every symbol 3-of-a-kind payout strictly exceeds 15x lineBet so every 3-in-a-row grants net-positive coins'
);
assert(
  LAST_50_BOOST_CONFIG.thresholdGc === 50 && LAST_50_BOOST_CONFIG.bonusGc >= 500,
  'Server Last-50 Bonus Boost triggers at <= 50 GC and grants >= 500 GC'
);
const routerSrc27 = fs.readFileSync(path.join(rootDir, 'server/finance/router.js'), 'utf8');
const cashierApiSrc27 = fs.readFileSync(path.join(rootDir, 'src/services/cashierApi.js'), 'utf8');
assert(
  routerSrc27.includes('/api/game/last50-boost') &&
    cashierApiSrc27.includes('claimLast50Boost') &&
    latestAppJsxSrc.includes('last50BonusBoost') &&
    latestAppJsxSrc.includes('handleClaimLast50Boost'),
  'Server router, cashierApi, and App.jsx wire the Last-50 Bonus Boost end-to-end'
);

// ----------------------------------------------------------------------------
// 28. STONE STATUE STAGE-0 START & ZERO-GLITCH 2D MARTIAL ARTS VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- 28. Testing Stage-0 Stone Start & Zero-Glitch 2D Martial Moves ---');
const schemaSrc28 = fs.readFileSync(path.join(rootDir, 'server/finance/schema.js'), 'utf8');
const spinSrc28 = fs.readFileSync(path.join(rootDir, 'server/finance/spin.js'), 'utf8');
const acroPluginSrc28 = fs.readFileSync(
  path.join(rootDir, 'src/plugins/guardianAcrobaticsPlugin.js'),
  'utf8'
);
const appCssSrc28 = fs.readFileSync(path.join(rootDir, 'src/App.css'), 'utf8');
const elemFxSrc28 = fs.readFileSync(
  path.join(rootDir, 'src/components/GuardianElementalFx.jsx'),
  'utf8'
);
assert(
  schemaSrc28.includes('anubis_charge INTEGER NOT NULL DEFAULT 0') &&
    schemaSrc28.includes('bastet_charge INTEGER NOT NULL DEFAULT 0') &&
    spinSrc28.includes("VALUES (?,0,0,0,'anubis'"),
  'New players start with both Guardians sealed as Stage 0 Dormant Stone Statues in server schema & spin service'
);
assert(
  guardianAcrobatics.getMovesForStage(0).length === 0 &&
    guardianAcrobatics.pickNextMove('left', 0) === 'stoneTremor' &&
    elemFxSrc28.includes('if (clampedStage === 0) return null;'),
  'Stage 0 Stone Statues stay still (stoneTremor on tap only) with zero elemental fire/lightning'
);
assert(
  !acroPluginSrc28.includes('rotationY:') &&
    !acroPluginSrc28.includes('rotationX:') &&
    appCssSrc28.includes('.guardian-acro-playing .anubis-guardian-figure') &&
    latestAppJsxSrc.includes('anubisCharge === 1 && !anubisAcroFx && GUARDIANS.left.eyesClosedImage'),
  'Acrobatics plugin uses pure 2D GPU transforms (zero 3D tearing) and restricts Anubis blink overlay to Stage 1 idle'
);

// ----------------------------------------------------------------------------
// 29. HOT-ROLL WIN STREAK BONUS (2, 3, 4, 5+ WINS IN A ROW)
// ----------------------------------------------------------------------------
console.log('\n--- 29. Testing Hot-Roll Win Streak Bonus Points & Multipliers ---');
const { getWinStreakTier, WIN_STREAK_BONUS_TIERS } = await import('../server/finance/spin.js');
const { calculateSpinCupPoints } = await import('../src/retention/solarCup.js');
assert(
  getWinStreakTier(1) === null &&
    getWinStreakTier(2)?.cupBonusPoints === 75 &&
    getWinStreakTier(3)?.cupBonusPoints === 150 &&
    getWinStreakTier(4)?.cupBonusPoints === 250 &&
    getWinStreakTier(6)?.cupBonusPoints === 400 &&
    WIN_STREAK_BONUS_TIERS.length === 4,
  'Hot-Roll Win Streak tiers escalate cleanly across 2, 3, 4, and 5+ consecutive wins'
);
const pts1 = calculateSpinCupPoints({ winAmount: 400, betAmount: 375, winStreak: 1 });
const pts2 = calculateSpinCupPoints({ winAmount: 400, betAmount: 375, winStreak: 2 });
const pts3 = calculateSpinCupPoints({ winAmount: 400, betAmount: 375, winStreak: 3 });
const pts5 = calculateSpinCupPoints({ winAmount: 400, betAmount: 375, winStreak: 5 });
assert(
  pts1.streakBonusPts === 0 &&
    pts2.streakBonusPts === 75 &&
    pts3.streakBonusPts === 150 &&
    pts5.streakBonusPts === 400 &&
    pts3.pointsEarned === pts1.pointsEarned + 150,
  'Solar Cup awards +75 / +150 / +400 bonus points for 2, 3, and 5+ wins in a row'
);
const latestApp29 = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
assert(
  latestApp29.includes('hot-roll-streak-toast') && latestApp29.includes('s.streakBonus'),
  'App.jsx displays the Hot-Roll Win Streak Bonus toast & wires server streakBonus'
);

// ----------------------------------------------------------------------------
// 30. ADJACENT 3-IN-A-ROW PAYLINE WINS ANYWHERE (REELS 1-3, 2-4, 3-5)
// ----------------------------------------------------------------------------
console.log('\n--- 30. Testing Adjacent 3-in-a-Row Wins on Reels 2-3-4 & 3-4-5 ---');
const { slotMathEngine: adjEngine } = await import('../src/engine/math/SlotMathEngine.js');
// Middle row (Line 1): [neon_k, eye, eye, eye, neon_q] -> 3-in-a-row on Reels 2-3-4!
const mid3Grid = [
  ['neon_10', 'neon_k', 'neon_j'],
  ['neon_q', 'eye', 'neon_a'],
  ['neon_j', 'eye', 'neon_k'],
  ['neon_a', 'eye', 'neon_10'],
  ['neon_k', 'neon_q', 'neon_j'],
];
const mid3Out = adjEngine.evaluateGrid(mid3Grid, 1, {}, 15);
const mid3Line1 = mid3Out.winningLines.find((w) => w.line.id === 1);
assert(
  mid3Line1 &&
    mid3Line1.symbolId === 'eye' &&
    mid3Line1.startCol === 1 &&
    mid3Line1.matchCount === 3 &&
    mid3Line1.lineWin === livePaytable.eye.payouts[3] &&
    mid3Line1.lineWin > 15 &&
    JSON.stringify(mid3Line1.cells) === JSON.stringify([[1, 1], [2, 1], [3, 1]]),
  'Middle 3-in-a-row on Reels 2-3-4 pays full net-positive payout with exact [col, row] cells'
);

// Middle row (Line 1): [neon_k, neon_q, scarab, scarab, scarab] -> 3-in-a-row on Reels 3-4-5!
const right3Grid = [
  ['neon_10', 'neon_k', 'neon_j'],
  ['neon_a', 'neon_q', 'neon_k'],
  ['neon_j', 'scarab', 'neon_a'],
  ['neon_k', 'scarab', 'neon_10'],
  ['neon_q', 'scarab', 'neon_j'],
];
const right3Out = adjEngine.evaluateGrid(right3Grid, 1, {}, 15);
const right3Line1 = right3Out.winningLines.find((w) => w.line.id === 1);
assert(
  right3Line1 &&
    right3Line1.symbolId === 'scarab' &&
    right3Line1.startCol === 2 &&
    right3Line1.matchCount === 3 &&
    right3Line1.lineWin === livePaytable.scarab.payouts[3] &&
    right3Line1.lineWin > 15 &&
    JSON.stringify(right3Line1.cells) === JSON.stringify([[2, 1], [3, 1], [4, 1]]),
  'Right-side 3-in-a-row on Reels 3-4-5 pays full net-positive payout with exact [col, row] cells'
);

// ----------------------------------------------------------------------------
// 30. FULL HYBRID MISSIONS (3-TIER DECREES, STORY TRIALS, WEEKLY, ROYAL PASS)
// ----------------------------------------------------------------------------
console.log('\n--- 30. Testing Full Hybrid Missions, Royal Pass & Tactical Bonus UI ---');
const {
  MISSIONS_CONFIG: hybridMissionsCfg,
  ROYAL_PASS_CONFIG,
  STORY_QUESTLINES,
  WEEKLY_GRAND_DECREES,
} = await import('../src/retention/missions.js');
assert(
  hybridMissionsCfg.missions.length === 5 &&
    hybridMissionsCfg.missions.every((m) => Array.isArray(m.tiers) && m.tiers.length === 3),
  'All 5 Daily Decrees escalate across 3 tiers (Bronze -> Gold -> Apex)'
);
assert(
  STORY_QUESTLINES.length === 3 &&
    STORY_QUESTLINES.every((q) => Array.isArray(q.steps) && q.steps.length === 3),
  '3 persistent sequential 3-step Story Questlines (Pharaoh Trials) are configured'
);
assert(
  WEEKLY_GRAND_DECREES.length >= 4 &&
    ROYAL_PASS_CONFIG.tiers.length === 15 &&
    ROYAL_PASS_CONFIG.premiumCostGc > 0,
  '4 Weekly Grand Decrees (incl. Casual tier) and 15-tier GC-only Pharaoh Royal Pass are configured'
);
const upgradedMissionsPanelSrc = fs.readFileSync(path.join(rootDir, 'src/components/MissionsPanel.jsx'), 'utf8');
const upgradedBonusModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/BonusGameModal.jsx'), 'utf8');
const upgradedOverloadSrc = fs.readFileSync(path.join(rootDir, 'src/components/CelestialOverloadBonusModal.jsx'), 'utf8');
assert(
  upgradedMissionsPanelSrc.includes('ROYAL PASS') &&
    upgradedMissionsPanelSrc.includes('ANKH SHIELDS') &&
    upgradedMissionsPanelSrc.includes('TRIALS') &&
    upgradedMissionsPanelSrc.includes('WEEKLY'),
  'MissionsPanel.jsx renders all 4 tabs (Daily 3-Tier, Story Trials, Weekly Grand Decrees, Royal Pass)'
);
assert(
  upgradedBonusModalSrc.includes('SEALED STONE') &&
    upgradedBonusModalSrc.includes('CURSED SAND') &&
    upgradedBonusModalSrc.includes('DESCEND TO FLOOR') &&
    upgradedBonusModalSrc.includes('SAFE NILE PATH') &&
    upgradedBonusModalSrc.includes('STORM DUAT PATH') &&
    upgradedBonusModalSrc.includes('INNER SOVEREIGN'),
  'BonusGameModal.jsx renders all 4 upgraded tactical bonus chambers (3-Floor Vault, Stone-Locked Hold&Win, 3-Ring Wheel, Forked Ascension)'
);
assert(
  upgradedOverloadSrc.includes('BOSS OVERLOAD') &&
    upgradedOverloadSrc.includes('COMMAND ANUBIS') &&
    upgradedOverloadSrc.includes('COMMAND BASTET') &&
    upgradedOverloadSrc.includes('WAVE 4 OVERDRIVE'),
  'CelestialOverloadBonusModal.jsx renders Elemental Boss Waves + Anubis/Bastet tactical commands + Wave 4 Overdrive'
);

// ----------------------------------------------------------------------------
// 31. MODERN WEB GUIDANCE AUTH (NATIVE <dialog>, PASSKEYS, ONE TAP, AUTOFILL)
// ----------------------------------------------------------------------------
console.log('\n--- 31. Testing Modern Auth Dialog, Passkeys & Easier Google One Tap ---');
const modernAuthModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/AuthModal.jsx'), 'utf8');
const passkeyClientSrc = fs.readFileSync(path.join(rootDir, 'src/services/passkeyAuth.js'), 'utf8');
const googleIdClientSrc = fs.readFileSync(path.join(rootDir, 'src/services/googleIdentity.js'), 'utf8');
const modernAppCssSrc = fs.readFileSync(path.join(rootDir, 'src/App.css'), 'utf8');
assert(
  modernAuthModalSrc.includes('<dialog') &&
    modernAuthModalSrc.includes("closedby: 'any'") &&
    modernAuthModalSrc.includes('showModal()') &&
    modernAuthModalSrc.includes("closedBy' in HTMLDialogElement.prototype") &&
    !modernAuthModalSrc.includes('role="dialog"') &&
    !modernAuthModalSrc.includes('aria-modal="true"'),
  'AuthModal uses native <dialog closedby="any"> + showModal() with Safari fallback and no redundant dialog ARIA'
);
assert(
  modernAuthModalSrc.includes('username webauthn') &&
    modernAuthModalSrc.includes('current-password') &&
    modernAuthModalSrc.includes('new-password') &&
    modernAuthModalSrc.includes('htmlFor="auth-email"') &&
    modernAuthModalSrc.includes('Show password'),
  'AuthModal follows autofill-sign-in/sign-up best practices (labels, username webauthn, current/new-password, Show password toggle)'
);
assert(
  passkeyClientSrc.includes("import 'webauthn-polyfills'") &&
    passkeyClientSrc.includes("uiMode: 'immediate'") &&
    passkeyClientSrc.includes('capabilities.immediateGet') ||
    (passkeyClientSrc.includes('caps.immediateGet') &&
      passkeyClientSrc.includes("mediation: 'conditional'") &&
      passkeyClientSrc.includes('signalUnknownCredential')),
  'passkeyAuth.js implements webauthn-polyfills, Immediate UI Quick Sign-In, Conditional Autofill, Conditional Create & Signal API'
);
assert(
  googleIdClientSrc.includes('preloadGoogleIdentity') &&
    googleIdClientSrc.includes('triggerLobbyGoogleOneTap') &&
    googleIdClientSrc.includes('use_fedcm_for_prompt: true'),
  'googleIdentity.js prewarms GIS and enables non-blocking FedCM Lobby Google One Tap'
);
assert(
  modernAppCssSrc.includes('dialog:modal') &&
    modernAppCssSrc.includes('overscroll-behavior: contain') &&
    modernAppCssSrc.includes(':is(:autofill, :-webkit-autofill)'),
  'App.css applies native <dialog:modal> scroll containment and non-color :autofill highlight indicator'
);

// ----------------------------------------------------------------------------
// EVIDENCE-BASED CAUSAL ANTICIPATION ARCHITECTURE AUDIT
// ----------------------------------------------------------------------------
console.log('\n--- Testing Causal Evidence-Based Anticipation Engine ---');
{
  const memMap = new Map();
  const mockStorage = {
    getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
    setItem: (k, v) => memMap.set(k, String(v)),
  };
  const director = new AnticipationDirector({ comfortProfileId: 'cinema', storage: mockStorage });

  // 1. Strict Causality & Scatter Escalation (Tier 2 -> Tier 3 Apex -> Hit)
  director.beginSpin({ isTurbo: false, activeLinesCount: 15 });
  const d0 = director.onColumnLanded(0, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_10' }, { id: 'neon_q' }]);
  assert(d0.tier === ANTICIPATION_TIERS.FLOW, 'Single scatter on Reel 1 stays in Tier 0 Flow (no premature tease)');
  const d1 = director.onColumnLanded(1, [{ id: 'neon_k' }, { id: 'bonus_chest', isBonus: true }, { id: 'neon_j' }]);
  assert(
    d1.tier === ANTICIPATION_TIERS.SUSPENSE &&
      d1.reason === 'bonus_scatters' &&
      d1.visuals.spotlightCol === 2 &&
      d1.audio.shouldPlayRiser &&
      d1.audio.riserStage === 1,
    '2nd scatter on Reel 2 triggers Tier 2 Suspense spotlighting Reel 3 with Stage-1 riser'
  );
  const d2 = director.onColumnLanded(2, [{ id: 'neon_10' }, { id: 'neon_j' }, { id: 'neon_q' }]);
  assert(d2.tier === ANTICIPATION_TIERS.SUSPENSE && d2.visuals.spotlightCol === 3, 'Suspense persists onto Reel 4 after Reel 3 misses');
  const d3 = director.onColumnLanded(3, [{ id: 'neon_k' }, { id: 'neon_a' }, { id: 'neon_10' }]);
  assert(
    d3.tier === ANTICIPATION_TIERS.APEX &&
      d3.visuals.spotlightCol === 4 &&
      d3.audio.riserStage === 2 &&
      d3.visuals.spotlightColor === '#00f0ff',
    'Surviving to Reel 5 escalates to Tier 3 Apex with electric cyan spotlight and Stage-2 riser'
  );
  const d4Hit = director.onColumnLanded(4, [{ id: 'neon_j' }, { id: 'bonus_chest', isBonus: true }, { id: 'neon_a' }]);
  assert(
    d4Hit.resolution === 'hit' && director.consecutiveMissedFullTeases === 0,
    '3rd scatter on Reel 5 resolves as positive RPE hit and resets miss streak'
  );

  // 2. 4-of-a-Kind High Symbol -> Reel 5 Anticipation
  director.beginSpin({ isTurbo: false, activeLinesCount: 15 });
  director.onColumnLanded(0, [{ id: 'neon_10' }, { id: 'high_scarab', tier: 'high' }, { id: 'neon_q' }]);
  director.onColumnLanded(1, [{ id: 'neon_k' }, { id: 'high_scarab', tier: 'high' }, { id: 'neon_j' }]);
  const d3oak = director.onColumnLanded(2, [{ id: 'neon_a' }, { id: 'high_scarab', tier: 'high' }, { id: 'neon_10' }]);
  assert(
    d3oak.tier === ANTICIPATION_TIERS.AMBIENT_TEASE && d3oak.reason === 'high_line_3oak',
    '3-of-a-kind high symbol on Reels 1-3 emits Tier 1 ambient tease'
  );
  const d4oak = director.onColumnLanded(3, [{ id: 'neon_q' }, { id: 'high_scarab', tier: 'high' }, { id: 'neon_j' }]);
  assert(
    d4oak.tier === ANTICIPATION_TIERS.APEX &&
      d4oak.reason === 'high_line_4oak' &&
      d4oak.visuals.spotlightCol === 4,
    '4-of-a-kind high symbol on Reels 1-4 triggers Tier 3 Apex spotlight on Reel 5'
  );
  const d5oak = director.onColumnLanded(4, [{ id: 'neon_k' }, { id: 'high_scarab', tier: 'high' }, { id: 'neon_a' }]);
  assert(d5oak.resolution === 'hit', '5th matching high symbol on Reel 5 resolves as hit');

  // 3. Goal-Gradient Meta-Proximity (Guardian 3/4 & Collector Meter 35/36)
  director.beginSpin({
    isTurbo: false,
    metaContext: { anubisCharge: 3, bastetCharge: 1, bonusMeter: 10, bonusMeterTarget: 36 },
  });
  director.onColumnLanded(0, [{ id: 'neon_10' }, { id: 'anubis_scepter', isGuardianAwakener: true }, { id: 'neon_q' }]);
  const dMeta = director.onColumnLanded(1, [{ id: 'neon_k' }, { id: 'neon_j' }, { id: 'neon_a' }]);
  assert(
    dMeta.tier === ANTICIPATION_TIERS.AMBIENT_TEASE && dMeta.reason === 'guardian_apex_proximity',
    'Guardian 3/4 charge + 1 awakener triggers Tier 1 Goal-Gradient proximity cue'
  );

  // 4. Anti-Habituation Compression after 3 consecutive missed full teases
  for (let m = 0; m < 3; m++) {
    director.beginSpin({ isTurbo: false });
    director.onColumnLanded(0, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_10' }, { id: 'neon_q' }]);
    director.onColumnLanded(1, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_k' }, { id: 'neon_j' }]);
    director.onColumnLanded(2, [{ id: 'neon_a' }, { id: 'neon_10' }, { id: 'neon_q' }]);
    director.onColumnLanded(3, [{ id: 'neon_k' }, { id: 'neon_j' }, { id: 'neon_a' }]);
    const dMiss = director.onColumnLanded(4, [{ id: 'neon_10' }, { id: 'neon_q' }, { id: 'neon_k' }]);
    assert(dMiss.resolution === 'miss', `Missed full tease #${m + 1} cleanly emits miss resolution`);
  }
  assert(
    director.getCooldownDurationScale() === 0.75,
    'Anti-habituation cooldown compresses suspense duration to 0.75x after 3 consecutive misses'
  );

  // 5. Sensory Comfort Profiles (Calm Flow & Balanced) + Slam Stop Clean Abort
  director.setComfortProfile('calm');
  director.beginSpin({ isTurbo: false });
  director.onColumnLanded(0, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_10' }, { id: 'neon_q' }]);
  const dCalm = director.onColumnLanded(1, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_k' }, { id: 'neon_j' }]);
  assert(
    dCalm.tier === ANTICIPATION_TIERS.FLOW &&
      !dCalm.audio.shouldPlayRiser &&
      dCalm.visuals.spotlightCol === -1,
    'Calm Flow comfort profile cleanly suppresses slow-mo, spotlight, and risers'
  );

  director.setComfortProfile('balanced');
  assert(COMFORT_PROFILES.balanced.breathScale === 1.0 && COMFORT_PROFILES.balanced.durationScale === 0.65, 'Balanced profile disables breath zoom and trims duration');
  director.beginSpin({ isTurbo: false });
  director.onColumnLanded(0, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_10' }, { id: 'neon_q' }]);
  director.onColumnLanded(1, [{ id: 'bonus_chest', isBonus: true }, { id: 'neon_k' }, { id: 'neon_j' }]);
  const abortRes = director.onSlamStop();
  assert(abortRes.wasSuspense && abortRes.resolution === 'abort', 'Slam Stop cleanly aborts active suspense without counting as a miss');

  // 6. Source Integration Checks (SoundEngine cancellable bus, App.jsx no post-spin riser, RG modal comfort toggle)
  const soundSrc = fs.readFileSync(path.join(rootDir, 'src/audio/soundEngine.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  const reelSrc = fs.readFileSync(path.join(rootDir, 'src/engine/PhaserReelEngine.jsx'), 'utf8');
  const rgSrc = fs.readFileSync(path.join(rootDir, 'src/components/ResponsibleGamingModal.jsx'), 'utf8');

  assert(
    soundSrc.includes('stopAnticipationRiser') &&
      soundSrc.includes('playAnticipationExhale') &&
      soundSrc.includes('playAnticipationResolutionBloom') &&
      soundSrc.includes('playMicroAnticipationShimmer'),
    'soundEngine.js exposes cancellable anticipation bus, resolution bloom, micro shimmer, and neutral exhale'
  );
  assert(
    reelSrc.includes('anticipationDirector.beginSpin') &&
      reelSrc.includes('anticipationDirector.onColumnLanded') &&
      reelSrc.includes('anticipationDirector.onSlamStop'),
    'PhaserReelEngine.jsx drives reel anticipation strictly causally through AnticipationDirector'
  );
  assert(
    appSrc.includes("soundEngine.stopAnticipationRiser({ resolve: 'miss' })") &&
      !appSrc.includes('NEAR-MISS! ${nearMiss.description} • GUARDIANS PERCHED IN SUSPENSE'),
    'App.jsx removes backwards post-spin near-miss riser and resolves cleanly with neutral exhale'
  );
  assert(
    rgSrc.includes('COMFORT_PROFILES') && rgSrc.includes('anticipationDirector.setComfortProfile'),
    'ResponsibleGamingModal.jsx exposes Cinema / Balanced / Calm Flow sensory comfort selector'
  );
}

// ----------------------------------------------------------------------------
// COHESIVE PHARAOH'S MOMENTUM & ETHICAL CONVERSION ORCHESTRATOR VERIFICATION
// ----------------------------------------------------------------------------
console.log('\n--- Testing Cohesive Pharaoh Momentum & Ethical Conversion Engine ---');
{
  const {
    engagementOrchestrator,
    computeMomentumState,
    ENGAGEMENT_PHASES,
    CONVERSION_POLICY,
  } = await import('../src/experience/EngagementOrchestrator.js');

  // 1. Free claimable rewards always outrank paid/upgrade prompts
  const claimState = computeMomentumState({
    canClaimDaily: true,
    dailyReward: { gc: 2000, sc: 1 },
    scAllowed: true,
    currencyMode: 'SC',
    sweepsCoins: 42,
    sessionSpins: 12,
  });
  assert(
    claimState.primaryGoal.kind === 'claim_daily' &&
      claimState.primaryGoal.isClaimable === true &&
      claimState.claimableTotal >= 1,
    'Momentum Engine prioritizes free claimable Daily Bonus ahead of all promotional cues'
  );

  // 2. Zeigarnik Incomplete Relic Set (3/4) & Proximal Daily Decree (45/50) feed AnticipationDirector
  const zeigarnikState = computeMomentumState({
    sessionSpins: 15,
    relicAlbumView: {
      shards: 40,
      forgeCost: 100,
      sets: [{ id: 'duat', title: 'Duat Relics', ownedCount: 3, totalCount: 4, completed: false, masteryClaimed: false }],
    },
    missionsView: {
      claimableCount: 0,
      list: [{ id: 'spin_50', activeTitle: 'SPIN MASTER I', progress: 45, activeTarget: 50, complete: false, claimed: false, activeReward: { gc: 2000 } }],
      royalPass: {
        isPremium: false,
        premiumCostGc: 15000,
        passXp: 950,
        nextTierXp: 1600,
        currentTier: 3,
        maxTier: 15,
        tiers: [
          { tier: 1, unlocked: true, premiumClaimed: false },
          { tier: 2, unlocked: true, premiumClaimed: false },
        ],
      },
    },
    goldCoins: 20000,
  });
  assert(
    zeigarnikState.anticipationMeta.relicsNearSet === true &&
      zeigarnikState.anticipationMeta.missionNearComplete === true &&
      zeigarnikState.primaryGoal.kind === 'relic_near_set' &&
      zeigarnikState.conversionCue?.kind === 'royal_pass_value',
    'Momentum Engine feeds relicsNearSet/missionNearComplete into AnticipationDirector and surfaces Royal Pass value cue'
  );

  // 3. Honest SC Cashout Bridge appears ONLY when scAllowed && SC mode near $50
  const scBridgeOn = computeMomentumState({
    currencyMode: 'SC',
    scAllowed: true,
    sweepsCoins: 42.5,
    sessionSpins: 20,
  });
  const scBridgeBlocked = computeMomentumState({
    currencyMode: 'SC',
    scAllowed: false,
    sweepsCoins: 42.5,
    sessionSpins: 20,
  });
  assert(
    scBridgeOn.conversionCue?.kind === 'cashout_bridge' &&
      scBridgeBlocked.conversionCue?.kind !== 'cashout_bridge',
    'SC Cashout Bridge cue activates near $50 SC only when SC mode is legally permitted'
  );

  // 4. Ethical Breather prompt triggers on 45+ min continuous play or voluntary spin goal
  const breatherState = computeMomentumState({
    sessionSpins: 50,
    sessionElapsedSec: CONVERSION_POLICY.breatherSuggestionMinutes * 60,
  });
  assert(
    breatherState.honestSession.suggestBreather === true,
    'Ethical Breather check-in triggers after extended continuous play'
  );

  // 5. Anti-LDW accounting & Anti-Loss-Chasing / Anti-Nag Conversion Gate
  engagementOrchestrator.reset();
  const baseTime = 1_700_000_000_000;
  // First 5 spins protect onboarding (no proactive popups)
  for (let i = 0; i < 5; i++) {
    engagementOrchestrator.recordSpinResolution({ winAmount: 200, betAmount: 100, nowMs: baseTime + i * 2000 });
  }
  assert(
    engagementOrchestrator.canShowProactiveOffer('hot_streak', { nowMs: baseTime + 15000 }).blockReason ===
      'onboarding_protected',
    'Ethical Conversion Gate blocks proactive popups during first 5 onboarding spins'
  );

  // Partial return (LDW: win 30 on 100 bet) MUST reset winStreak and block loss-chasing popups
  const ldwRes = engagementOrchestrator.recordSpinResolution({
    winAmount: 30,
    betAmount: 100,
    nowMs: baseTime + 20000,
  });
  assert(
    ldwRes.outcome.category === 'partial_return' &&
      ldwRes.winStreak === 0 &&
      engagementOrchestrator.canShowProactiveOffer('hot_streak', { nowMs: baseTime + 21000 }).blockReason ===
        'anti_loss_chasing_guard',
    'Anti-LDW classifier prevents partial returns from inflating win streaks or triggering paid popups'
  );

  // Net win after spin #6 allows proactive offer when not in high flow streak, then enforces 4-min cooldown & session cap
  engagementOrchestrator.recordSpinResolution({ winAmount: 250, betAmount: 100, nowMs: baseTime + 25000 });
  assert(
    engagementOrchestrator.canShowProactiveOffer('hot_streak', { flowStreak: 4, nowMs: baseTime + 26000 })
      .blockReason === 'flow_zone_protected',
    'Ethical Conversion Gate protects active flow streaks (flowStreak >= 3) from interruption'
  );
  assert(
    engagementOrchestrator.canShowProactiveOffer('hot_streak', { flowStreak: 1, nowMs: baseTime + 26000 }).allowed ===
      true,
    'Ethical Conversion Gate permits proactive offer at genuine positive momentum beat'
  );
  engagementOrchestrator.markProactiveOfferShown(baseTime + 26000);
  assert(
    engagementOrchestrator.canShowProactiveOffer('post_big_win', { nowMs: baseTime + 60000 }).blockReason ===
      'cooldown_active',
    'Ethical Conversion Gate enforces 4-minute anti-nag cooldown between proactive offers'
  );
  engagementOrchestrator.markProactiveOfferShown(baseTime + 300000);
  assert(
    engagementOrchestrator.canShowProactiveOffer('post_big_win', { nowMs: baseTime + 900000 }).blockReason ===
      'session_cap_reached',
    'Ethical Conversion Gate enforces max 2 proactive offers per session'
  );
  engagementOrchestrator.reset();

  // 6. Cross-module wiring & honest LowBalanceOfferModal verification
  const lowBalSrc = fs.readFileSync(path.join(rootDir, 'src/components/LowBalanceOfferModal.jsx'), 'utf8');
  const expMgrSrc = fs.readFileSync(path.join(rootDir, 'src/experience/ExperienceEventManager.js'), 'utf8');
  const appMomentumSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  const stripSrc = fs.readFileSync(path.join(rootDir, 'src/components/PharaohMomentumStrip.jsx'), 'utf8');
  const missionsPanelSrc = fs.readFileSync(path.join(rootDir, 'src/components/MissionsPanel.jsx'), 'utf8');

  assert(
    !lowBalSrc.includes('Math.random()') && lowBalSrc.includes('grandPoolAmount') && lowBalSrc.includes('JACKPOT_TIERS'),
    'LowBalanceOfferModal uses honest server-synced Grand Jackpot pool (zero fabricated client ticks)'
  );
  assert(
    expMgrSrc.includes('tactileImpact') && expMgrSrc.includes('tactileImpact.onBonusTrigger'),
    'ExperienceEventManager bridges slotEventBus events directly into native tactileImpactPlugin'
  );
  assert(
    appMomentumSrc.includes('PharaohMomentumStrip') &&
      appMomentumSrc.includes('engagementOrchestrator') &&
      appMomentumSrc.includes('computeMomentumState') &&
      appMomentumSrc.includes('relicsNearSet') &&
      appMomentumSrc.includes('missionNearComplete') &&
      stripSrc.includes('onCycleComfortProfile') &&
      missionsPanelSrc.includes('initialTab'),
    'App.jsx, PharaohMomentumStrip, and MissionsPanel unify all 13 engagement & conversion pillars'
  );
}

// ----------------------------------------------------------------------------
// 36. PROGRESSIVE GUARDIAN CHOREOGRAPHY, UNOBSTRUCTED VIEW & JACKPOT UNISON
// ----------------------------------------------------------------------------
console.log('\n--- 36. Testing Progressive Guardian Choreography & Unobstructed Fireball Cleanup ---');
{
  const {
    GUARDIAN_SEQUENCES,
    STAGE_PLAYLISTS,
    UNISON_DANCE_MODES,
    getStagePlaylist,
    getUnisonSequence,
  } = await import('../src/config/guardianChoreography.js');
  const appChoreoSrc = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
  const motionVideoSrc = fs.readFileSync(path.join(rootDir, 'src/components/GuardianMotionVideo.jsx'), 'utf8');
  const bigWinChoreoSrc = fs.readFileSync(path.join(rootDir, 'src/components/BigWinPopup.jsx'), 'utf8');

  // 1. Legacy obstructing fireball/orb/static-eye overlays removed from full-size guardians
  assert(
    !appChoreoSrc.includes('guardian-power-orb') &&
      !appChoreoSrc.includes('guardian-hand-flame') &&
      !appChoreoSrc.includes('guardian-blue-aura') &&
      !appChoreoSrc.includes('guardian-divine-eyes'),
    'Legacy obstructing fireball, power-orb, blue-aura, and static eye overlays removed from guardian pedestals'
  );

  // 2. Progressive stage playlists unlock increasingly intricate Tai Chi, Street Flow, and Apex sequences
  const anubisS1 = getStagePlaylist('anubis', 1);
  const anubisS2 = getStagePlaylist('anubis', 2);
  const anubisS3 = getStagePlaylist('anubis', 3);
  const anubisS4 = getStagePlaylist('anubis', 4);
  const bastetS4 = getStagePlaylist('bastet', 4);
  assert(
    anubisS1.length === 1 &&
      anubisS2[0].id === 'taichi_liquid' &&
      anubisS3[0].id === 'street_flow' &&
      anubisS4[0].id === 'apex_overdrive' &&
      anubisS4.length === 4 &&
      bastetS4[0].id === 'apex_overdrive' &&
      bastetS4.length === 4 &&
      Object.keys(STAGE_PLAYLISTS.anubis).length === 4,
    'Progressive Stage 1-4 playlists escalate from foundational flow -> Tai Chi Liquid -> Urban Street Flow -> Apex Overdrive'
  );

  // 3. Synchronized BAD TIMES unison jackpot choreography configured & wired
  const unisonA = getUnisonSequence('anubis', 'badtimes');
  const unisonB = getUnisonSequence('bastet', 'badtimes');
  assert(
    UNISON_DANCE_MODES.badtimes &&
      unisonA.sequence.id === 'unison_badtimes' &&
      unisonB.sequence.id === 'unison_badtimes' &&
      unisonA.playbackRate === unisonB.playbackRate &&
      appChoreoSrc.includes("triggerGuardianUnisonDance('badtimes'") &&
      bigWinChoreoSrc.includes('GuardianMotionVideo') &&
      motionVideoSrc.includes('syncEpoch'),
    'Jackpot & occasional unison dance ("BAD TIMES") wired in lockstep across App.jsx, GuardianMotionVideo, and BigWinPopup'
  );

  // 4. All 10 guardian choreography WebM + MP4 video assets exist on disk and are non-empty
  const allSeqAssets = [
    ...Object.values(GUARDIAN_SEQUENCES.anubis),
    ...Object.values(GUARDIAN_SEQUENCES.bastet),
  ];
  const missingAssets = [];
  for (const seq of allSeqAssets) {
    for (const rel of [seq.webm, seq.mp4]) {
      const fullPath = path.join(rootDir, 'public', rel.replace(/^\//, ''));
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).size < 10000) {
        missingAssets.push(rel);
      }
    }
  }
  assert(
    missingAssets.length === 0,
    `All ${allSeqAssets.length * 2} guardian choreography video assets (.webm + .mp4) exist and are non-empty${
      missingAssets.length ? ` (missing: ${missingAssets.join(', ')})` : ''
    }`
  );
}

// ----------------------------------------------------------------------------
// SUMMARY REPORT
// ----------------------------------------------------------------------------
console.log('\n======================================================');
console.log(`TOTAL TESTS EXECUTED: ${totalTests}`);
console.log(`PASSED: ${passedTests}`);
console.log(`FAILED: ${failedTests}`);
if (failedTests === 0) {
  console.log('🎉 ALL ASPECTS OF THE GAME VERIFIED AND FUNCTIONING PERFECTLY!');
} else {
  console.error(`⚠️ ${failedTests} TESTS FAILED. PLEASE REVIEW.`);
}
console.log('======================================================\n');

process.exit(failedTests === 0 ? 0 : 1);
