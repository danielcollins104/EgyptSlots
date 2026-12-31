// ============================================================================
// UNIFIED EXPERIENCE SYSTEM VERIFICATION SUITE
// ============================================================================
import assert from 'node:assert/strict';
import { classifySpinOutcome, experienceEventManager } from '../src/experience/ExperienceEventManager.js';
import { playerPreferenceManager, DEFAULT_EXPERIENCE_PREFS } from '../src/experience/PlayerPreferenceManager.js';
import { sessionExperienceManager } from '../src/experience/SessionExperienceManager.js';
import { visualFeedbackEngine } from '../src/experience/VisualFeedbackEngine.js';
import { experienceAnalytics } from '../src/experience/ExperienceAnalytics.js';
import {
  computeCommitCruiseDurations,
  shouldCelebrateNetWin,
  honestNoWinStatus,
  applyReducedMotionSpinCurve,
} from '../src/engine/spinLifecycle.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✔ [PASS] ${name}`);
}

console.log('\n🧪 RUNNING UNIFIED EXPERIENCE SYSTEM TEST SUITE...\n');

test('classifySpinOutcome separates net_win, partial_return (LDW), and no_win', () => {
  assert.equal(classifySpinOutcome(0, 100), 'no_win');
  assert.equal(classifySpinOutcome(-5, 100), 'no_win');
  assert.equal(classifySpinOutcome(40, 100), 'partial_return');
  assert.equal(classifySpinOutcome(99.99, 100), 'partial_return');
  assert.equal(classifySpinOutcome(100, 100), 'net_win');
  assert.equal(classifySpinOutcome(250, 100), 'net_win');
});

test('PlayerPreferenceManager sanitizes invalid inputs and clamps volumes', () => {
  playerPreferenceManager.reset();
  const updated = playerPreferenceManager.update({
    sfxVolume: 1.8,
    musicVolume: -0.4,
    hapticIntensity: 'invalid_mode',
    colorPalette: 'colorblind_safe',
    motionMode: 'reduced',
    sessionGoalSpins: 50,
  });
  assert.equal(updated.sfxVolume, 1);
  assert.equal(updated.musicVolume, 0);
  assert.equal(updated.hapticIntensity, DEFAULT_EXPERIENCE_PREFS.hapticIntensity);
  assert.equal(updated.colorPalette, 'colorblind_safe');
  assert.equal(playerPreferenceManager.isReducedMotion(), true);
});

test('VisualFeedbackEngine provides colorblind-safe payline colors and scales particles', () => {
  playerPreferenceManager.update({ colorPalette: 'colorblind_safe', motionMode: 'reduced' });
  const cbColor = visualFeedbackEngine.getPaylineColor('#ffd700', 0);
  assert.equal(cbColor, '#E69F00');
  assert.equal(visualFeedbackEngine.shouldAllowHeavyParticles(), false);
  assert.equal(visualFeedbackEngine.getParticleMultiplier(), 0.15);

  playerPreferenceManager.update({ colorPalette: 'royal_gold', motionMode: 'full', visualIntensity: 'vivid' });
  assert.equal(visualFeedbackEngine.getPaylineColor('#ffd700', 0), '#ffd700');
  assert.equal(visualFeedbackEngine.getParticleMultiplier(), 1.25);
});

test('SessionExperienceManager tracks net accounting and triggers voluntary goal', () => {
  sessionExperienceManager.resetSession();
  playerPreferenceManager.update({ sessionGoalSpins: 3 });

  const r1 = sessionExperienceManager.recordSpinOutcome({ currency: 'GC', bet: 100, win: 40 });
  assert.equal(r1.outcomeKind, 'partial_return');
  assert.equal(r1.justReachedGoal, false);

  const r2 = sessionExperienceManager.recordSpinOutcome({ currency: 'GC', bet: 100, win: 200 });
  assert.equal(r2.outcomeKind, 'net_win');
  assert.equal(r2.justReachedGoal, false);

  const r3 = sessionExperienceManager.recordSpinOutcome({ currency: 'GC', bet: 100, win: 0 });
  assert.equal(r3.outcomeKind, 'no_win');
  assert.equal(r3.justReachedGoal, true);

  const snap = sessionExperienceManager.getSnapshot();
  assert.equal(snap.spins, 3);
  assert.equal(snap.netWins, 1);
  assert.equal(snap.partialReturns, 1);
  assert.equal(snap.noWins, 1);
  assert.equal(snap.totalWageredByCurrency.GC, 300);
  assert.equal(snap.totalReturnedByCurrency.GC, 240);
  assert.equal(snap.netByCurrency.GC, -60);
  assert.equal(snap.goalReached, true);

  sessionExperienceManager.acknowledgeGoalAndContinue();
  assert.equal(sessionExperienceManager.getSnapshot().goalReached, false);
});

test('ExperienceEventManager orchestrates spin lifecycle events through EventBus', () => {
  sessionExperienceManager.resetSession();
  playerPreferenceManager.reset();
  experienceEventManager.init();
  experienceEventManager.emit('exp:spin_start', { currency: 'SC', bet: 2 });
  experienceEventManager.emit('exp:reel_stop', { col: 0, isSpecial: false });
  experienceEventManager.emit('exp:spin_outcome', { currency: 'SC', bet: 2, win: 1, isBig: false, bonusTriggered: false });

  const sess = sessionExperienceManager.getSnapshot();
  const ana = experienceAnalytics.getSnapshot();
  assert.equal(sess.partialReturns, 1);
  assert.equal(ana.eventCounts.outcome_partial_return >= 1, true);
  assert.equal(ana.sampleCount >= 1, true);
});

test('Spin lifecycle commit keeps strict left-to-right stop order', () => {
  const standard = computeCommitCruiseDurations({ isTurbo: false, elapsedSec: 0.4, cols: 5 });
  const turbo = computeCommitCruiseDurations({ isTurbo: true, elapsedSec: 0.2, cols: 5 });
  assert.equal(standard.length, 5);
  for (let i = 1; i < standard.length; i++) {
    assert.ok(standard[i] > standard[i - 1], 'standard cruise stays left-to-right');
    assert.ok(turbo[i] > turbo[i - 1], 'turbo cruise stays left-to-right');
  }
  assert.ok(turbo[4] < standard[4], 'turbo shortens presentation without changing outcomes');
});

test('Honest celebration gate never treats partial returns as net wins', () => {
  assert.equal(shouldCelebrateNetWin(0, 100), false);
  assert.equal(shouldCelebrateNetWin(40, 100), false);
  assert.equal(shouldCelebrateNetWin(100, 100), true);
  assert.equal(shouldCelebrateNetWin(250, 100), true);
  assert.equal(honestNoWinStatus().includes('RANDOMLY DETERMINED'), true);
});

test('Reduced-motion spin curve removes pull-back without touching outcomes', () => {
  const full = applyReducedMotionSpinCurve({ windupDur: 0.065, pullbackPx: 11, overshootPx: 12, settleDur: 0.11 }, false);
  const reduced = applyReducedMotionSpinCurve({ windupDur: 0.065, pullbackPx: 11, overshootPx: 12, settleDur: 0.11 }, true);
  assert.equal(full.pullbackPx, 11);
  assert.equal(reduced.pullbackPx, 0);
  assert.equal(reduced.windupDur, 0);
  assert.ok(reduced.overshootPx <= 3);
});

console.log(`\n🎉 ALL ${passed} EXPERIENCE SYSTEM TESTS PASSED!\n`);
