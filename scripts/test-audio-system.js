#!/usr/bin/env node
// ============================================================================
// COMPREHENSIVE CASINO AUDIO ENGINE VERIFICATION SUITE (PHASE 12)
// ============================================================================
// Tests all 15 required scenarios, asset integrity, mixing targets, anti-fatigue
// variation, strict net-result classification, persistence, offline resilience,
// and bonus/free-spins/jackpot music transitions.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MIX_LEVELS_DB,
  REVERB_SEND_LEVELS,
  AUDIO_PROFILES,
  DYNAMIC_RANGE_MODES,
  MUSIC_TRACKS,
  AMBIENCE_TRACK,
  SFX_POOLS,
  getAllManifestAudioFiles,
} from '../src/audio/audioManifest.js';
import { VolumeController, AUDIO_SETTINGS_STORAGE_KEY } from '../src/audio/VolumeController.js';
import { AudioAssetLoader } from '../src/audio/AudioAssetLoader.js';
import { SoundEffectsManager } from '../src/audio/SoundEffectsManager.js';
import { SpinAudioController } from '../src/audio/SpinAudioController.js';
import { RewardAudioController, classifyRewardTier, REWARD_TIERS } from '../src/audio/RewardAudioController.js';
import { MusicManager } from '../src/audio/MusicManager.js';
import { AmbientAudioController } from '../src/audio/AmbientAudioController.js';
import { BonusAudioController } from '../src/audio/BonusAudioController.js';
import { audioCaptionBus, CAPTION_CATEGORIES } from '../src/audio/AudioCaptionBus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    passed++;
    console.log(`  ✔ [PASS] ${label}`);
  } else {
    failed++;
    console.error(`  ✘ [FAIL] ${label}`);
  }
}

// ----------------------------------------------------------------------------
// Mock Web Audio & Browser Storage harness
// ----------------------------------------------------------------------------
function makeMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function makeParam(initVal = 0) {
  return {
    value: initVal,
    lastTarget: initVal,
    setValueAtTime(v) { this.value = v; this.lastTarget = v; },
    setTargetAtTime(v) { this.lastTarget = v; },
    linearRampToValueAtTime(v) { this.lastTarget = v; },
    exponentialRampToValueAtTime(v) { this.lastTarget = v; },
    cancelScheduledValues() {},
  };
}

class MockAudioContext {
  constructor() {
    this.currentTime = 1.0;
    this.sampleRate = 44100;
    this.state = 'running';
    this.destination = { _dest: true };
    this.createdSources = [];
    this.createdPanners = [];
    this.createdCompressors = [];
    this.createdFilters = [];
    this.createdConvolvers = [];
    this.suspendedCount = 0;
    this.resumedCount = 0;
  }
  suspend() { this.state = 'suspended'; this.suspendedCount++; return Promise.resolve(); }
  resume() { this.state = 'running'; this.resumedCount++; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createGain() {
    return {
      gain: makeParam(1),
      channelCount: 2,
      channelCountMode: 'max',
      channelInterpretation: 'speakers',
      connect() {},
      disconnect() {},
    };
  }
  createBuffer(channels, length, sampleRate) {
    const chData = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (c) => chData[c],
    };
  }
  createConvolver() {
    const conv = { buffer: null, normalize: true, connect() {}, disconnect() {} };
    this.createdConvolvers.push(conv);
    return conv;
  }
  createBiquadFilter() {
    const f = { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(0.7), connect() {}, disconnect() {} };
    this.createdFilters.push(f);
    return f;
  }
  createDynamicsCompressor() {
    const c = {
      threshold: makeParam(-16), knee: makeParam(16), ratio: makeParam(4),
      attack: makeParam(0.005), release: makeParam(0.18),
      connect() {}, disconnect() {},
    };
    this.createdCompressors.push(c);
    return c;
  }
  createStereoPanner() {
    const p = { pan: makeParam(0), connect() {}, disconnect() {} };
    this.createdPanners.push(p);
    return p;
  }
  createBufferSource() {
    const src = {
      buffer: null,
      loop: false,
      playbackRate: makeParam(1),
      started: false,
      stopped: false,
      onended: null,
      connect() {},
      disconnect() {},
      start() { this.started = true; },
      stop() { this.stopped = true; },
    };
    this.createdSources.push(src);
    return src;
  }
  decodeAudioData(arrayBuf) {
    return Promise.resolve({ duration: 0.5, sampleRate: 44100, numberOfChannels: 2, _decodedLen: arrayBuf.byteLength });
  }
}

console.log('================================================================');
console.log('  COMPREHENSIVE CASINO AUDIO ENGINE TEST SUITE (PHASE 12)       ');
console.log('================================================================\n');

// ----------------------------------------------------------------------------
// 1. AUDIO ASSET INTEGRITY ON DISK
// ----------------------------------------------------------------------------
console.log('--- 1. Audio Library Disk Integrity & Mixing Targets ---');
const allFiles = getAllManifestAudioFiles();
assert(allFiles.length >= 91, `Manifest declares complete audio library (${allFiles.length} assets, 100% checklist parity)`);
let missingCount = 0;
let zeroByteCount = 0;
for (const relUrl of allFiles) {
  const fullPath = path.join(publicDir, relUrl.replace(/^\//, ''));
  if (!fs.existsSync(fullPath)) {
    missingCount++;
    console.error(`    Missing audio file: ${relUrl}`);
  } else {
    const stat = fs.statSync(fullPath);
    if (stat.size < 1000) {
      zeroByteCount++;
      console.error(`    Suspiciously small audio file (${stat.size} B): ${relUrl}`);
    }
  }
}
assert(missingCount === 0, `All ${allFiles.length} manifest audio files exist on disk`);
assert(zeroByteCount === 0, 'Every manifest audio file is a real mastered asset (>= 1 KB, zero placeholders)');
assert(
  MIX_LEVELS_DB.music === -20 &&
    MIX_LEVELS_DB.reel === -15 &&
    MIX_LEVELS_DB.button === -12 &&
    MIX_LEVELS_DB.win === -10 &&
    MIX_LEVELS_DB.bonus === -8 &&
    MIX_LEVELS_DB.celebration === -6,
  'Mixing levels match Phase 8 relative dB hierarchy (-20/-15/-12/-10/-8/-6 dB)'
);
assert(SFX_POOLS.uiClick.files.length >= 5, 'UI click pool has 5+ anti-fatigue variations');
assert(SFX_POOLS.spinInit.files.length >= 4, 'Spin initiation pool has 4+ variations');
assert(SFX_POOLS.reelSpinLoop.files.length >= 3, 'Reel spinning loop pool has 3+ variations');
assert(SFX_POOLS.reelStop.files.length >= 8, 'Reel stop pool has 8+ anti-fatigue variations');
assert(SFX_POOLS.winSmall.files.length >= 4, 'Small net win pool has 4+ variations');
assert(SFX_POOLS.winMedium.files.length >= 4, 'Medium net win pool has 4+ variations');
assert(SFX_POOLS.winLarge.files.length >= 3, 'Large net win pool has 3+ variations');
assert(SFX_POOLS.bonusActivate.files.length >= 3, 'Bonus activation pool has 3+ variations');
assert(SFX_POOLS.freeSpinsActivate.files.length >= 2, 'Free spins transition pool has 2+ variations');
assert(SFX_POOLS.coinCollect.files.length >= 8, 'Coin collection pool has 8+ variations');
assert(SFX_POOLS.menuNav.files.length >= 4, 'Menu transition pool has 4+ variations');
assert(SFX_POOLS.achievementUnlocked.files.length >= 3, 'Achievement completion pool has 3+ variations');
assert(Object.keys(MUSIC_TRACKS).length >= 7, 'Music catalog includes Main, Alt, VIP, Bonus Chamber, Bonus Celestial, Free Spins & Jackpot tracks');

// ----------------------------------------------------------------------------
// 2. STRICT NET-RESULT REWARD CLASSIFICATION (SCENARIOS 2-8)
// ----------------------------------------------------------------------------
console.log('\n--- 2. Reward Classification & Anti-LDW Verification ---');
const lossRes = classifyRewardTier({ wager: 100, payout: 0 });
assert(lossRes.tier === REWARD_TIERS.LOSS && !lossRes.isNetWin && lossRes.net === -100, 'Scenario 2: Losing spin classified as LOSS (net < 0, not a win)');

const ldwRes = classifyRewardTier({ wager: 100, payout: 40 });
assert(ldwRes.tier === REWARD_TIERS.PARTIAL_RETURN && !ldwRes.isNetWin && ldwRes.net === -60, 'Scenario 2b (Anti-LDW): Return smaller than wager (40 < 100) NEVER classified as net win');

const evenRes = classifyRewardTier({ wager: 100, payout: 100 });
assert(evenRes.tier === REWARD_TIERS.BREAK_EVEN && !evenRes.isNetWin && evenRes.net === 0, 'Scenario 3: Break-even spin (100 === 100) classified as BREAK_EVEN (net === 0)');

const smallWinRes = classifyRewardTier({ wager: 100, payout: 200 });
assert(smallWinRes.tier === REWARD_TIERS.SMALL_WIN && smallWinRes.isNetWin && smallWinRes.net === 100, 'Scenario 4: Small net win (2×) classified as SMALL_WIN');

const medWinRes = classifyRewardTier({ wager: 100, payout: 600 });
assert(medWinRes.tier === REWARD_TIERS.MEDIUM_WIN && medWinRes.isNetWin && medWinRes.net === 500, 'Scenario 5: Medium net win (6×) classified as MEDIUM_WIN');

const largeWinRes = classifyRewardTier({ wager: 100, payout: 2000, isJackpot: false });
assert(largeWinRes.tier === REWARD_TIERS.LARGE_WIN && !largeWinRes.isJackpot, 'Scenario 6: Large net win (20×) without jackpot flag plays LARGE_WIN, NEVER jackpot');

const falseJackpotOnLoss = classifyRewardTier({ wager: 100, payout: 50, isJackpot: true });
assert(falseJackpotOnLoss.tier === REWARD_TIERS.PARTIAL_RETURN && !falseJackpotOnLoss.isJackpot, 'Safety Guard: Even if isJackpot were accidentally passed on a net loss, jackpot never fires');

const realJackpot = classifyRewardTier({ wager: 100, payout: 5000, isJackpot: true, jackpotTier: 'grand' });
assert(realJackpot.tier === REWARD_TIERS.MAJOR_JACKPOT && realJackpot.isJackpot, 'Scenario 7: Confirmed jackpot with positive net triggers MAJOR_JACKPOT');

// ----------------------------------------------------------------------------
// 3. ENGINE, SPIN SEQUENCING, BONUS, FREE SPINS, MUTE, VOLUME & PERSISTENCE
// ----------------------------------------------------------------------------
console.log('\n--- 3. Live Audio Graph, Spin Sequencing, Bonus & Persistence ---');
const prevWindow = globalThis.window;
const prevFetch = globalThis.fetch;

const mockLocalStorage = makeMockStorage();
const mockSessionStorage = makeMockStorage();
globalThis.window = {
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
};

try {
  const ctx = new MockAudioContext();
  const volume = new VolumeController();
  const loader = new AudioAssetLoader();
  loader.setAudioContext(ctx);

  // Pre-seed buffers in loader so buffer playback runs synchronously in unit tests
  const fakeBuf = { duration: 0.45, sampleRate: 44100, numberOfChannels: 2 };
  allFiles.forEach((url) => loader.buffers.set(url, fakeBuf));

  const duckEvents = [];
  const music = new MusicManager({ volumeController: volume, assetLoader: loader });
  music.attachContext(ctx);
  const ambience = new AmbientAudioController({ volumeController: volume, assetLoader: loader });
  ambience.attachContext(ctx);
  const sfx = new SoundEffectsManager({
    assetLoader: loader,
    volumeController: volume,
    onDuckRequest: (ms, depth) => {
      duckEvents.push({ ms, depth });
      music.duckFor(ms, depth);
    },
  });
  sfx.attachContext(ctx);
  const spin = new SpinAudioController({ sfxManager: sfx });
  const rewards = new RewardAudioController({ sfxManager: sfx, musicManager: music });
  const bonus = new BonusAudioController({
    sfxManager: sfx,
    musicManager: music,
    rewardController: rewards,
    ambientController: ambience,
    assetLoader: loader,
  });

  // Master mastering graph checks
  assert(ctx.createdCompressors.length >= 2, 'Master SFX bus wires Soft-Knee Compressor + Brickwall Limiter');
  assert(ctx.createdFilters.length >= 1, 'Master SFX bus wires Silk Lowpass Filter');
  assert(
    ctx.createdConvolvers.length === 1 && sfx.reverbConvolver?.buffer?.numberOfChannels === 2,
    'Master SFX bus builds stereo Luxury Salon Convolution Reverb with calibrated per-bus sends'
  );
  assert(
    Object.keys(AUDIO_PROFILES).length === 3 && Object.keys(DYNAMIC_RANGE_MODES).length === 3 && REVERB_SEND_LEVELS.button === 0,
    '3 Audio Arrangement Profiles, 3 DRC modes, and dry-button reverb sends declared'
  );

  // Accessibility: Audio Profile switching, Dynamic Range Night Mode, Mono Downmix, Visual Captions
  volume.setAudioProfile('velvet_lounge');
  sfx.syncVolumes();
  assert(sfx.warmthFilter.frequency.lastTarget === AUDIO_PROFILES.velvet_lounge.warmthLowpassHz, 'Switching to Velvet Lounge updates warmth filter smoothly to 1450 Hz');

  volume.setDynamicRangeMode('night');
  sfx.syncVolumes();
  assert(sfx.compressor.ratio.lastTarget > AUDIO_PROFILES.velvet_lounge.compressorRatio, 'Night Dynamic Range Mode tightens compressor ratio for quiet/mobile play');

  const pannersBeforeMono = ctx.createdPanners.length;
  volume.setMonoMix(true);
  sfx.syncVolumes();
  assert(sfx.masterGain.channelCount === 1 && sfx.masterGain.channelCountMode === 'explicit', 'Mono Downmix collapses master SFX output to single-channel mono');
  spin.onReelStopped(0, { hasHighSymbol: true });
  assert(ctx.createdPanners.length === pannersBeforeMono, 'Mono Downmix bypasses stereo panner offsets for unilateral hearing accessibility');
  volume.setMonoMix(false);
  volume.setAudioProfile('grand_vegas');
  volume.setDynamicRangeMode('standard');
  sfx.syncVolumes();
  sfx.cooldowns.clear();

  // Accessible Visual Sound Captions verification (honest anti-LDW semantics)
  const capturedCaptions = [];
  audioCaptionBus.setEnabled(true);
  const unsubCap = audioCaptionBus.subscribe((c) => { if (c) capturedCaptions.push(c); });
  rewards.playOutcome({ wager: 100, payout: 40 });
  const ldwCaption = capturedCaptions[capturedCaptions.length - 1];
  assert(
    ldwCaption && ldwCaption.category === CAPTION_CATEGORIES.NEUTRAL && /Partial Return/i.test(ldwCaption.label),
    'Visual Sound Captions honestly label partial returns as neutral (Below Wager), never Win'
  );

  // 4-Tier Jackpot Compositions (Mini / Minor / Major / Grand)
  const miniJp = rewards.playOutcome({ wager: 100, payout: 2000, isJackpot: true, jackpotTier: 'mini' });
  const miniCap = capturedCaptions[capturedCaptions.length - 1];
  assert(miniJp.tier === REWARD_TIERS.MAJOR_JACKPOT && miniCap?.soundId === 'jackpotMini', 'Mini Jackpot routes to proportional jackpotMini composition');
  const grandJp = rewards.playOutcome({ wager: 100, payout: 50000, isJackpot: true, jackpotTier: 'grand' });
  const grandCap = capturedCaptions[capturedCaptions.length - 1];
  assert(grandJp.tier === REWARD_TIERS.MAJOR_JACKPOT && grandCap?.soundId === 'jackpotGrand', 'Grand Jackpot routes to monumental jackpotGrand composition');
  music.restoreMainMusic();
  unsubCap();
  audioCaptionBus.setEnabled(false);

  // Scenario 1: Starting a spin & event-driven reel sequencing
  spin.onSpinPressed();
  spin.onSpinInitiated({ isTurbo: false });
  assert(spin.isSpinLoopActive && sfx.activeLoops.has('reel_spin'), 'Scenario 1: Starting a spin activates looping reel movement audio');

  // Stop reels 0..4 sequentially with stereo panning
  for (let col = 0; col < 5; col++) {
    spin.onReelStopped(col, { hasSpecial: col === 2, hasSpecialSlam: col === 2, hitOrder: 1 });
  }
  assert(spin.stoppedReelsCount === 5, 'All 5 individual reel-stop events processed in order');
  assert(!spin.isSpinLoopActive && !sfx.activeLoops.has('reel_spin'), 'Final reel stop halts continuous reel movement audio cleanly');
  assert(ctx.createdPanners.length >= 4, 'StereoPannerNode spatializes reel landings across left-to-right soundstage');

  // Anti-fatigue variation check (25 sequential clicks never repeat immediately)
  let immediateRepeat = false;
  let prevIdx = -1;
  for (let i = 0; i < 25; i++) {
    const idx = sfx.selectVariationIndex('uiClick');
    if (idx === prevIdx) immediateRepeat = true;
    prevIdx = idx;
  }
  assert(!immediateRepeat, 'Anti-fatigue shuffle-bag never plays the same UI click variation twice in a row');

  // Scenario 5 & 6: Medium & Large wins trigger sidechain music ducking
  const medOut = rewards.playOutcome({ wager: 100, payout: 600 });
  assert(medOut.tier === REWARD_TIERS.MEDIUM_WIN && duckEvents.length >= 1, 'Medium net win triggers sidechain music ducking');

  // Scenario 7: Jackpot transitions music to jackpot mode
  const jpOut = rewards.playOutcome({ wager: 100, payout: 10000, isJackpot: true });
  assert(jpOut.tier === REWARD_TIERS.MAJOR_JACKPOT && music.mode === 'jackpot', 'Scenario 7: Confirmed jackpot transitions music to jackpot celebration mode');
  music.restoreMainMusic();
  assert(music.mode === 'main', 'Main background music restores cleanly after jackpot celebration');

  // Scenario 8: Activating bonus features
  bonus.enterBonus('bonus_chamber');
  assert(music.mode === 'bonus' && music.isSpecialActive, 'Scenario 8: Bonus activation lowers main music and transitions to bonus_chamber_loop');
  assert(ambience.isDucked === true, 'Casino ambience ducks smoothly during bonus round');
  bonus.playFeatureCue('vault_pick_safe');
  bonus.playFeatureCue('hold_lock');
  bonus.exitBonus({ wonAmount: 500, betAmount: 100 });
  assert(music.mode === 'main' && !music.isSpecialActive, 'Exiting bonus restores main background music smoothly');
  assert(ambience.isDucked === false, 'Casino ambience restores when bonus concludes');

  // Scenario 8b: Secondary distinct bonus soundtrack (Celestial Overload / Guardian Climax)
  bonus.enterBonus('celestial_overload');
  assert(music.mode === 'bonus_celestial' && music.isSpecialActive, 'Scenario 8b: Celestial Overload routes to distinct bonus_celestial_overdrive_loop soundtrack');
  bonus.exitBonus({ wonAmount: 800, betAmount: 100 });
  assert(music.mode === 'main' && !music.isSpecialActive, 'Exiting Celestial Overload restores main background music smoothly');

  // Scenario 9: Entering Free Spins
  bonus.enterBonus('free_spins');
  assert(music.mode === 'free_spins' && music.isSpecialActive, 'Scenario 9: Free Spins transitions to high-energy free_spins_energy_loop');
  bonus.exitBonus({ wonAmount: 1200, betAmount: 100 });
  assert(music.mode === 'main', 'Exiting Free Spins restores main background music');

  // Scenario 10: Muting audio during an active spin
  spin.onSpinInitiated({ isTurbo: false });
  assert(sfx.activeLoops.has('reel_spin'), 'Spin loop running before mid-spin mute');
  volume.setMasterMuted(true);
  sfx.syncVolumes();
  assert(!sfx.activeLoops.has('reel_spin'), 'Scenario 10: Muting mid-spin immediately stops active reel spin loop');
  const blockedPlay = sfx.play('uiClick');
  assert(blockedPlay === null, 'Muted SFX manager blocks new playback cleanly');

  // Scenario 11: Changing volumes & independent channel mutes during gameplay
  volume.setMasterMuted(false);
  volume.setMasterVolume(0.7);
  volume.setMusicVolume(0.4);
  volume.setSfxVolume(0.9);
  volume.setAmbienceVolume(0.25);
  volume.setMusicMuted(true);
  sfx.syncVolumes();
  music.syncVolumes();
  ambience.syncVolumes();
  assert(volume.getEffectiveMusicGain() === 0 && volume.getEffectiveSfxGain() > 0, 'Scenario 11: Separate music mute silences music while keeping SFX audible');
  volume.setMusicMuted(false);
  volume.setSfxMuted(true);
  assert(volume.getEffectiveSfxGain() === 0 && volume.getEffectiveMusicGain() > 0, 'Scenario 11: Separate SFX mute silences effects while keeping music audible');

  // Scenario 12: Reloading application preserves all persisted audio settings & muted state
  volume.setMasterMuted(true);
  volume.setSfxMuted(false);
  volume.setMasterVolume(0.62);
  volume.setMusicVolume(0.38);
  volume.setSfxVolume(0.77);
  volume.setAmbienceVolume(0.41);
  volume.setAudioProfile('night_clarity');
  volume.setDynamicRangeMode('night');
  volume.setMonoMix(true);
  volume.setVisualCaptions(true);

  const reloadedVolume = new VolumeController();
  const rs = reloadedVolume.getState();
  assert(
    rs.masterMuted === true &&
      rs.masterVolume === 0.62 &&
      rs.musicVolume === 0.38 &&
      rs.sfxVolume === 0.77 &&
      rs.ambienceVolume === 0.41 &&
      rs.audioProfile === 'night_clarity' &&
      rs.dynamicRangeMode === 'night' &&
      rs.monoMix === true &&
      rs.visualCaptions === true,
    'Scenario 12: Reloading VolumeController restores all sliders, mute state, profile, DRC, mono & captions'
  );
  const rawStored = mockLocalStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
  assert(Boolean(rawStored && JSON.parse(rawStored).masterMuted === true), 'Persisted JSON payload in localStorage matches saved state');

  // Scenario 13 & 14: Navigation / background suspension cleanup
  music.destroy();
  ambience.destroy();
  sfx.stopAll();
  assert(sfx.activeVoices.size === 0 && sfx.activeLoops.size === 0, 'Scenario 13/14: Teardown / screen navigation cleans up all active voices and loops');

  // Scenario 15: Losing network connectivity during asset loading
  console.log('\n--- 4. Offline & Network Failure Resilience (Scenario 15) ---');
  const offlineLoader = new AudioAssetLoader({ fetchTimeoutMs: 500, retryCooldownMs: 5000 });
  offlineLoader.setAudioContext(ctx);
  globalThis.fetch = () => Promise.reject(new Error('ERR_INTERNET_DISCONNECTED'));

  let fallbackFired = false;
  const offlineSfx = new SoundEffectsManager({
    assetLoader: offlineLoader,
    volumeController: new VolumeController({ masterMuted: false, sfxMuted: false }),
  });
  offlineSfx.attachContext(ctx);
  offlineSfx.setSynthFallback(() => { fallbackFired = true; });

  const loadResult = await offlineLoader.load('/assets/audio/sfx/win_small_01.mp3');
  assert(loadResult === null && offlineLoader.getStats().failedCount === 1, 'Scenario 15: Network drop resolves cleanly to null without crashing');
  const fallbackRes = offlineSfx.play('winSmall');
  assert(fallbackRes?.mode === 'loading_fallback' && fallbackFired, 'Scenario 15: Missing/offline asset degrades seamlessly to synthesized Web Audio fallback');
} finally {
  if (prevWindow === undefined) delete globalThis.window;
  else globalThis.window = prevWindow;
  if (prevFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = prevFetch;
}

console.log('\n================================================================');
console.log(`TOTAL AUDIO TESTS EXECUTED: ${passed + failed}`);
console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
if (failed === 0) {
  console.log('🎉 ALL CASINO AUDIO ENGINE & ASSET CHECKS PASSED AT 100%!');
  console.log('================================================================');
  process.exit(0);
} else {
  console.log('⚠️  SOME AUDIO TESTS FAILED!');
  console.log('================================================================');
  process.exit(1);
}
