// ============================================================================
// UNIFIED EXPERIENCE SYSTEM VERIFICATION SUITE
// ============================================================================
import assert from 'node:assert/strict';
import { classifySpinOutcome, experienceEventManager } from '../src/experience/ExperienceEventManager.js';
import { playerPreferenceManager, DEFAULT_EXPERIENCE_PREFS } from '../src/experience/PlayerPreferenceManager.js';
import { sessionExperienceManager } from '../src/experience/SessionExperienceManager.js';
import { visualFeedbackEngine } from '../src/experience/VisualFeedbackEngine.js';
import { experienceAnalytics } from '../src/experience/ExperienceAnalytics.js';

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

console.log(`\n🎉 ALL ${passed} EXPERIENCE SYSTEM TESTS PASSED!\n`);
