import React, { useState, useEffect } from 'react';
import { X, Volume2, Vibrate, Eye, Palette, Target, BarChart3, RotateCcw } from 'lucide-react';
import { CASINO_BRAND } from '../config/slotConfig';
import { playerPreferenceManager } from '../experience/PlayerPreferenceManager';
import { sessionExperienceManager } from '../experience/SessionExperienceManager';
import { experienceAnalytics } from '../experience/ExperienceAnalytics';
import { experienceEventManager } from '../experience/ExperienceEventManager';

export default function ExperienceSettingsModal({ isOpen, onClose, currencyMode = 'GC' }) {
  const [prefs, setPrefs] = useState(() => playerPreferenceManager.getPrefs());
  const [sessionSnap, setSessionSnap] = useState(() => sessionExperienceManager.getSnapshot());
  const [analyticsSnap, setAnalyticsSnap] = useState(() => experienceAnalytics.getSnapshot());

  useEffect(() => {
    if (!isOpen) return;
    setPrefs(playerPreferenceManager.getPrefs());
    setSessionSnap(sessionExperienceManager.getSnapshot());
    setAnalyticsSnap(experienceAnalytics.getSnapshot());

    const unsubPrefs = playerPreferenceManager.subscribe(setPrefs);
    const unsubSess = sessionExperienceManager.subscribe(setSessionSnap);
    return () => {
      unsubPrefs();
      unsubSess();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const updatePref = (patch) => {
    experienceEventManager.emit('exp:ui_tap');
    playerPreferenceManager.update(patch);
  };

  const netGc = sessionSnap.netByCurrency.GC;
  const netSc = sessionSnap.netByCurrency.SC;
  const formatSigned = (val, isSc) => {
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    const abs = Math.abs(val);
    return isSc ? `${sign}$${abs.toFixed(2)} SC` : `${sign}${Math.round(abs).toLocaleString()} GC`;
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Experience and Accessibility Settings">
      <div className="paytable-modal exp-settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="paytable-header">
          <div>
            <div className="paytable-casino-tag">
              {CASINO_BRAND.casinoFullTitle} • SENSORY, ACCESSIBILITY &amp; SESSION CLARITY
            </div>
            <h2 className="paytable-title">🎛️ Experience &amp; Accessibility</h2>
          </div>
          <button className="modal-close-btn" onClick={onClose} aria-label="Close Experience Settings">
            <X size={20} />
          </button>
        </div>

        <div className="exp-settings-grid">
          {/* Audio & Music */}
          <section className="exp-card">
            <h3 className="exp-card-title"><Volume2 size={16} /> Audio &amp; Psychoacoustics</h3>
            <div className="exp-row">
              <label htmlFor="exp-sfx-vol">Sound Effects ({Math.round(prefs.sfxVolume * 100)}%)</label>
              <input
                id="exp-sfx-vol"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={prefs.sfxMuted ? 0 : prefs.sfxVolume}
                onChange={(e) => updatePref({ sfxVolume: Number(e.target.value), sfxMuted: Number(e.target.value) === 0 })}
              />
            </div>
            <div className="exp-row">
              <label htmlFor="exp-music-vol">Ambient Flow Music ({Math.round(prefs.musicVolume * 100)}%)</label>
              <input
                id="exp-music-vol"
                type="range"
                min="0"
                max="0.6"
                step="0.05"
                value={prefs.musicMuted ? 0 : prefs.musicVolume}
                onChange={(e) => updatePref({ musicVolume: Number(e.target.value), musicMuted: Number(e.target.value) === 0 })}
              />
            </div>
          </section>

          {/* Haptics */}
          <section className="exp-card">
            <h3 className="exp-card-title"><Vibrate size={16} /> Tactile Haptics</h3>
            <div className="exp-pill-group" role="group" aria-label="Haptic Intensity">
              {[
                ['off', 'Off'],
                ['subtle', 'Subtle'],
                ['balanced', 'Balanced'],
                ['strong', 'Strong'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`exp-pill ${prefs.hapticIntensity === val ? 'active' : ''}`}
                  onClick={() => updatePref({ hapticIntensity: val })}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="exp-hint">Tactile feedback scales cleanly on supported mobile devices and stays neutral on partial returns.</p>
          </section>

          {/* Visual & Motion */}
          <section className="exp-card">
            <h3 className="exp-card-title"><Eye size={16} /> Visuals &amp; Reduced Motion</h3>
            <div className="exp-sublabel">Motion Preference</div>
            <div className="exp-pill-group" role="group" aria-label="Motion Preference">
              {[
                ['auto', 'Auto (OS)'],
                ['full', 'Full'],
                ['reduced', 'Reduced'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`exp-pill ${prefs.motionMode === val ? 'active' : ''}`}
                  onClick={() => updatePref({ motionMode: val })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="exp-sublabel" style={{ marginTop: 10 }}>Visual FX Density</div>
            <div className="exp-pill-group" role="group" aria-label="Visual Intensity">
              {[
                ['minimal', 'Minimal'],
                ['balanced', 'Balanced'],
                ['vivid', 'Vivid'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`exp-pill ${prefs.visualIntensity === val ? 'active' : ''}`}
                  onClick={() => updatePref({ visualIntensity: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Color Accessibility */}
          <section className="exp-card">
            <h3 className="exp-card-title"><Palette size={16} /> Color Accessibility</h3>
            <div className="exp-pill-group" role="group" aria-label="Color Palette">
              {[
                ['royal_gold', 'Royal Gold'],
                ['colorblind_safe', 'Colorblind-Safe'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`exp-pill ${prefs.colorPalette === val ? 'active' : ''}`}
                  onClick={() => updatePref({ colorPalette: val })}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="exp-hint">Colorblind-Safe uses an Okabe-Ito high-contrast palette for paylines, wins, and status cues.</p>
          </section>

          {/* Voluntary Session Goal */}
          <section className="exp-card">
            <h3 className="exp-card-title"><Target size={16} /> Voluntary Session Spin Goal</h3>
            <div className="exp-pill-group" role="group" aria-label="Session Spin Goal">
              {[
                [0, 'Off'],
                [25, '25 Spins'],
                [50, '50 Spins'],
                [100, '100 Spins'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`exp-pill ${prefs.sessionGoalSpins === val ? 'active' : ''}`}
                  onClick={() => {
                    sessionExperienceManager.acknowledgeGoalAndContinue(val);
                    updatePref({ sessionGoalSpins: val });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {prefs.sessionGoalSpins > 0 && (
              <div className="exp-goal-progress">
                <div className="exp-goal-bar">
                  <div className="exp-goal-fill" style={{ width: `${sessionSnap.goalProgressPct}%` }} />
                </div>
                <span>{sessionSnap.spins} / {prefs.sessionGoalSpins} spins ({sessionSnap.goalProgressPct}%)</span>
              </div>
            )}
          </section>

          {/* Transparent Session Accounting */}
          <section className="exp-card">
            <div className="exp-card-header-row">
              <h3 className="exp-card-title"><BarChart3 size={16} /> Honest Session Summary</h3>
              <button
                type="button"
                className="exp-reset-btn"
                onClick={() => {
                  experienceEventManager.emit('exp:ui_tap');
                  sessionExperienceManager.resetSession();
                }}
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
            <div className="exp-stats-grid">
              <div><span>Spins</span><strong>{sessionSnap.spins}</strong></div>
              <div><span>Net Wins</span><strong>{sessionSnap.netWins}</strong></div>
              <div><span>Partial Returns</span><strong>{sessionSnap.partialReturns}</strong></div>
              <div><span>No-Win Spins</span><strong>{sessionSnap.noWins}</strong></div>
              <div>
                <span>Net ({currencyMode})</span>
                <strong className={(currencyMode === 'SC' ? netSc : netGc) >= 0 ? 'pos' : 'neg'}>
                  {currencyMode === 'SC' ? formatSigned(netSc, true) : formatSigned(netGc, false)}
                </strong>
              </div>
              <div><span>Avg Latency</span><strong>{analyticsSnap.avgSpinLatencyMs} ms</strong></div>
            </div>
          </section>
        </div>

        <div className="exp-settings-footer">
          <button type="button" className="exp-reset-link" onClick={() => playerPreferenceManager.reset()}>
            Restore Default Preferences
          </button>
          <button type="button" className="exp-done-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
