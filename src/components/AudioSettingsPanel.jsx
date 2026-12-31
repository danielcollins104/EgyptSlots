import React, { useState, useEffect, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Music,
  Sparkles,
  Waves,
  Sliders,
  X,
  RotateCcw,
  Disc,
  SkipForward,
  Play,
  Pause,
  Subtitles,
  Headphones,
  Moon,
} from 'lucide-react';
import { audioManager } from '../audio/AudioManager';
import { ambientMusicEngine } from '../audio/ambientMusicEngine';
import { AUDIO_PROFILES, DYNAMIC_RANGE_MODES } from '../audio/audioManifest';

export default function AudioSettingsPanel({ isOpen, onClose }) {
  const [settings, setSettings] = useState(() => audioManager.volume.getState());
  const [musicState, setMusicState] = useState(() => audioManager.music.getState());
  const [ambientState, setAmbientState] = useState(() => ({
    isPlaying: ambientMusicEngine.isPlaying,
    currentTrack: ambientMusicEngine.getCurrentTrack(),
    adaptive: ambientMusicEngine.getAdaptiveState?.() || null,
  }));

  useEffect(() => {
    const unsubVol = audioManager.volume.subscribe(setSettings);
    const unsubMusic = audioManager.music.subscribe(setMusicState);
    const unsubAmbient = ambientMusicEngine.onStateChange((st) => {
      setAmbientState({
        isPlaying: st.isPlaying,
        currentTrack: st.currentTrack,
        adaptive: st.adaptive || null,
      });
    });
    return () => {
      unsubVol();
      unsubMusic();
      unsubAmbient();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleMasterVol = useCallback((e) => {
    audioManager.volume.setMasterVolume(parseFloat(e.target.value));
  }, []);

  const handleMusicVol = useCallback((e) => {
    audioManager.volume.setMusicVolume(parseFloat(e.target.value));
  }, []);

  const handleSfxVol = useCallback((e) => {
    audioManager.volume.setSfxVolume(parseFloat(e.target.value));
  }, []);

  const handleAmbienceVol = useCallback((e) => {
    audioManager.volume.setAmbienceVolume(parseFloat(e.target.value));
  }, []);

  const handleToggleMasterMute = useCallback(() => {
    const nextMuted = audioManager.volume.toggleMasterMute();
    if (!nextMuted) {
      audioManager.playSettingsToggle();
    }
  }, []);

  const handleToggleMusicMute = useCallback(() => {
    audioManager.volume.toggleMusicMute();
    audioManager.playSettingsToggle();
  }, []);

  const handleToggleSfxMute = useCallback(() => {
    const nextMuted = audioManager.volume.toggleSfxMute();
    if (!nextMuted) {
      audioManager.playSettingsToggle();
    }
  }, []);

  const handleToggleAmbienceMute = useCallback(() => {
    audioManager.volume.toggleAmbienceMute();
    audioManager.playSettingsToggle();
  }, []);

  const handleTestSfx = useCallback(() => {
    audioManager.unlock();
    audioManager.rewards.playMetallicChime();
  }, []);

  const handleReset = useCallback(() => {
    audioManager.volume.resetDefaults();
    audioManager.playSettingsToggle();
  }, []);

  const handleProfileChange = useCallback((profileId) => {
    audioManager.unlock();
    audioManager.volume.setAudioProfile(profileId);
    audioManager.playSettingsToggle();
  }, []);

  const handleDrModeChange = useCallback((mode) => {
    audioManager.unlock();
    audioManager.volume.setDynamicRangeMode(mode);
    audioManager.playSettingsToggle();
  }, []);

  const handleToggleMono = useCallback(() => {
    audioManager.unlock();
    audioManager.volume.toggleMonoMix();
    audioManager.playSettingsToggle();
  }, []);

  const handleToggleCaptions = useCallback(() => {
    const next = audioManager.volume.toggleVisualCaptions();
    audioManager.playSettingsToggle();
    if (next) {
      audioManager.captions.emit({
        label: 'Visual Sound Captions Enabled',
        detail: 'Critical wins, bonuses & neutral cues shown here',
        category: 'system',
        soundId: 'settingsToggle',
        ttlMs: 2600,
      });
    }
  }, []);

  if (!isOpen) return null;

  const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
  const masterOff = settings.masterMuted;
  const musicOff = masterOff || settings.musicMuted;
  const sfxOff = masterOff || settings.sfxMuted;
  const ambienceOff = masterOff || settings.ambienceMuted;

  return (
    <div
      className="audio-settings-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="audio-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="audio-settings-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="audio-settings-header">
          <div className="audio-settings-title-wrap">
            <Sliders size={18} className="audio-settings-gold-icon" />
            <div>
              <h2 id="audio-settings-heading" className="audio-settings-title">
                CASINO AUDIO MIXER
              </h2>
              <p className="audio-settings-subtitle">
                Precision studio levels • Saved automatically
              </p>
            </div>
          </div>
          <button
            type="button"
            className="audio-settings-close-btn"
            onClick={() => {
              audioManager.playSettingsToggle();
              onClose?.();
            }}
            aria-label="Close audio settings"
          >
            <X size={18} />
          </button>
        </div>

        {/* Master Mute All Banner */}
        <div className="audio-settings-master-bar">
          <button
            type="button"
            className={`audio-mute-all-btn ${masterOff ? 'is-muted' : 'is-active'}`}
            onClick={handleToggleMasterMute}
            aria-pressed={masterOff}
          >
            {masterOff ? <VolumeX size={18} /> : <Volume2 size={18} />}
            <span>{masterOff ? 'ALL AUDIO MUTED (TAP TO UNMUTE)' : 'MUTE ALL AUDIO'}</span>
          </button>

          <button
            type="button"
            className="audio-quick-pill-btn"
            onClick={handleTestSfx}
            disabled={sfxOff}
            title="Play a calibrated luxury chime to preview volume"
          >
            <Sparkles size={14} />
            <span>Preview</span>
          </button>
        </div>

        {/* 4 Independent Volume Sliders + Separate Channel Mute Toggles */}
        <div className="audio-settings-channels">
          {/* 1. Master Volume */}
          <div className={`audio-channel-row ${masterOff ? 'channel-muted' : ''}`}>
            <div className="audio-channel-top">
              <label htmlFor="audio-slider-master" className="audio-channel-label">
                <Volume2 size={15} />
                <span>Master Volume</span>
              </label>
              <div className="audio-channel-actions">
                <span className="audio-channel-pct">{masterOff ? 'MUTED' : pct(settings.masterVolume)}</span>
                <button
                  type="button"
                  className={`audio-channel-mute-btn ${masterOff ? 'muted' : ''}`}
                  onClick={handleToggleMasterMute}
                  aria-label={masterOff ? 'Unmute master audio' : 'Mute master audio'}
                  aria-pressed={masterOff}
                >
                  {masterOff ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
              </div>
            </div>
            <input
              id="audio-slider-master"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.masterVolume}
              onChange={handleMasterVol}
              className="audio-mixer-slider"
              aria-label="Master volume"
            />
          </div>

          {/* 2. Background Music Volume + Separate Music Mute */}
          <div className={`audio-channel-row ${musicOff ? 'channel-muted' : ''}`}>
            <div className="audio-channel-top">
              <label htmlFor="audio-slider-music" className="audio-channel-label">
                <Music size={15} />
                <span>Background Music</span>
              </label>
              <div className="audio-channel-actions">
                <span className="audio-channel-pct">{musicOff ? 'MUTED' : pct(settings.musicVolume)}</span>
                <button
                  type="button"
                  className={`audio-channel-mute-btn ${settings.musicMuted ? 'muted' : ''}`}
                  onClick={handleToggleMusicMute}
                  aria-label={settings.musicMuted ? 'Unmute background music' : 'Mute background music'}
                  aria-pressed={settings.musicMuted}
                  title="Mute Music"
                >
                  {settings.musicMuted ? <VolumeX size={15} /> : <Music size={15} />}
                </button>
              </div>
            </div>
            <input
              id="audio-slider-music"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.musicVolume}
              onChange={handleMusicVol}
              className="audio-mixer-slider"
              aria-label="Background music volume"
            />
          </div>

          {/* 3. Sound Effects Volume + Separate Effects Mute */}
          <div className={`audio-channel-row ${sfxOff ? 'channel-muted' : ''}`}>
            <div className="audio-channel-top">
              <label htmlFor="audio-slider-sfx" className="audio-channel-label">
                <Sparkles size={15} />
                <span>Sound Effects</span>
              </label>
              <div className="audio-channel-actions">
                <span className="audio-channel-pct">{sfxOff ? 'MUTED' : pct(settings.sfxVolume)}</span>
                <button
                  type="button"
                  className={`audio-channel-mute-btn ${settings.sfxMuted ? 'muted' : ''}`}
                  onClick={handleToggleSfxMute}
                  aria-label={settings.sfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
                  aria-pressed={settings.sfxMuted}
                  title="Mute Sound Effects"
                >
                  {settings.sfxMuted ? <VolumeX size={15} /> : <Sparkles size={15} />}
                </button>
              </div>
            </div>
            <input
              id="audio-slider-sfx"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.sfxVolume}
              onChange={handleSfxVol}
              className="audio-mixer-slider"
              aria-label="Sound effects volume"
            />
          </div>

          {/* 4. Casino Ambience Volume + Separate Ambience Mute */}
          <div className={`audio-channel-row ${ambienceOff ? 'channel-muted' : ''}`}>
            <div className="audio-channel-top">
              <label htmlFor="audio-slider-ambience" className="audio-channel-label">
                <Waves size={15} />
                <span>Casino Ambience</span>
              </label>
              <div className="audio-channel-actions">
                <span className="audio-channel-pct">{ambienceOff ? 'MUTED' : pct(settings.ambienceVolume)}</span>
                <button
                  type="button"
                  className={`audio-channel-mute-btn ${settings.ambienceMuted ? 'muted' : ''}`}
                  onClick={handleToggleAmbienceMute}
                  aria-label={settings.ambienceMuted ? 'Unmute casino ambience' : 'Mute casino ambience'}
                  aria-pressed={settings.ambienceMuted}
                  title="Mute Casino Ambience"
                >
                  {settings.ambienceMuted ? <VolumeX size={15} /> : <Waves size={15} />}
                </button>
              </div>
            </div>
            <input
              id="audio-slider-ambience"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.ambienceVolume}
              onChange={handleAmbienceVol}
              className="audio-mixer-slider"
              aria-label="Casino ambience volume"
            />
          </div>
        </div>

        {/* Sound Arrangement Profile & Audio Accessibility (Phases 4–6) */}
        <div className="audio-settings-a11y-section">
          <div className="audio-a11y-group">
            <span className="audio-a11y-heading">Sound Arrangement Profile</span>
            <div className="audio-pill-row" role="group" aria-label="Sound Arrangement Profile">
              {Object.values(AUDIO_PROFILES).map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  className={`audio-option-pill ${settings.audioProfile === prof.id ? 'active' : ''}`}
                  onClick={() => handleProfileChange(prof.id)}
                  aria-pressed={settings.audioProfile === prof.id}
                  title={prof.subtitle}
                >
                  {prof.label}
                </button>
              ))}
            </div>
          </div>

          <div className="audio-a11y-group">
            <span className="audio-a11y-heading">
              <Moon size={13} /> Dynamic Range
            </span>
            <div className="audio-pill-row" role="group" aria-label="Dynamic Range Mode">
              {Object.values(DYNAMIC_RANGE_MODES).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  className={`audio-option-pill ${settings.dynamicRangeMode === mode.id ? 'active' : ''}`}
                  onClick={() => handleDrModeChange(mode.id)}
                  aria-pressed={settings.dynamicRangeMode === mode.id}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="audio-a11y-toggles">
            <button
              type="button"
              className={`audio-a11y-toggle-btn ${settings.visualCaptions ? 'active' : ''}`}
              onClick={handleToggleCaptions}
              aria-pressed={Boolean(settings.visualCaptions)}
            >
              <Subtitles size={15} />
              <span>Visual Captions: {settings.visualCaptions ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`audio-a11y-toggle-btn ${settings.monoMix ? 'active' : ''}`}
              onClick={handleToggleMono}
              aria-pressed={Boolean(settings.monoMix)}
            >
              <Headphones size={15} />
              <span>Mono Downmix: {settings.monoMix ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* Soundtrack & Adaptive Telemetry Strip */}
        <div className="audio-settings-track-bar">
          <div className="audio-track-info">
            <Disc size={16} className={`music-disc-icon ${ambientState.isPlaying || musicState.isSpecialActive ? 'spinning' : ''}`} />
            <div className="audio-track-meta">
              <span className="audio-track-name">
                {musicState.isSpecialActive
                  ? musicState.track?.title
                  : ambientState.currentTrack?.title || 'Enchanted Pulse'}
              </span>
              <span className="audio-track-sub">
                {musicState.isSpecialActive
                  ? `ACTIVE MODE: ${String(musicState.mode || '').toUpperCase().replace('_', ' ')}`
                  : `ADAPTIVE FLOW • ${ambientState.adaptive?.tierLabel || 'CALM FLOW'}`}
              </span>
            </div>
          </div>
          <div className="audio-track-controls">
            <button
              type="button"
              className="audio-track-btn"
              onClick={() => {
                audioManager.unlock();
                ambientMusicEngine.togglePlay();
              }}
              aria-label={ambientState.isPlaying ? 'Pause music' : 'Play music'}
              disabled={musicOff}
            >
              {ambientState.isPlaying ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              className="audio-track-btn"
              onClick={() => {
                audioManager.unlock();
                ambientMusicEngine.nextTrack(true);
              }}
              aria-label="Next soundtrack"
              disabled={musicOff || musicState.isSpecialActive}
            >
              <SkipForward size={15} />
            </button>
          </div>
        </div>

        <div className="audio-settings-footer">
          <button type="button" className="audio-reset-btn" onClick={handleReset}>
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            className="audio-done-btn"
            onClick={() => {
              audioManager.playSettingsToggle();
              onClose?.();
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
