import React, { useState, useEffect } from 'react';
import { SkipForward, Volume2, VolumeX, Disc, Sliders } from 'lucide-react';
import { ambientMusicEngine } from '../audio/ambientMusicEngine';
import { audioManager } from '../audio/AudioManager';

export default function AmbientMusicBar({ className = '', onOpenAudioSettings = null }) {
  const [isPlaying, setIsPlaying] = useState(() => ambientMusicEngine.isPlaying);
  const [currentTrack, setCurrentTrack] = useState(() => ambientMusicEngine.getCurrentTrack());
  const [audioSettings, setAudioSettings] = useState(() => audioManager.volume.getState());
  const [adaptive, setAdaptive] = useState(() => ambientMusicEngine.getAdaptiveState?.() || null);
  const [showSlider, setShowSlider] = useState(false);

  useEffect(() => {
    const unsub = ambientMusicEngine.onStateChange((state) => {
      setIsPlaying(state.isPlaying);
      setCurrentTrack(state.currentTrack);
      if (state.adaptive) {
        setAdaptive(state.adaptive);
      }
    });
    const unsubVol = audioManager.volume.subscribe((st) => {
      setAudioSettings(st);
    });
    return () => {
      unsub();
      unsubVol();
    };
  }, []);

  const handleToggle = (e) => {
    e.stopPropagation();
    audioManager.unlock();
    if (audioSettings.musicMuted) {
      audioManager.volume.setMusicMuted(false);
    }
    ambientMusicEngine.togglePlay();
  };

  const handleNext = (e) => {
    e.stopPropagation();
    audioManager.unlock();
    ambientMusicEngine.nextTrack(true);
  };

  const handleVolumeChange = (e) => {
    const newVol = parseFloat(e.target.value);
    audioManager.volume.setMusicVolume(newVol);
    if (newVol > 0 && audioSettings.musicMuted) {
      audioManager.volume.setMusicMuted(false);
    }
  };

  const isMutedMusic = audioSettings.masterMuted || audioSettings.musicMuted || audioSettings.musicVolume <= 0;
  const adaptiveTier = isPlaying && !isMutedMusic && adaptive ? adaptive.tier : 'calm';
  const adaptiveLabel = adaptive?.tierLabel || 'CALM FLOW';

  return (
    <div
      className={`ambient-music-widget ${className}`}
      data-adaptive-tier={adaptiveTier}
    >
      <button
        type="button"
        className={`ambient-music-pill ${isPlaying && !isMutedMusic ? 'playing' : 'paused'} tier-${adaptiveTier}`}
        onClick={handleToggle}
        title={
          isPlaying && !isMutedMusic
            ? `Pause Adaptive Flow Music (${adaptiveLabel} • ${adaptive?.bpm ?? 92} BPM)`
            : 'Play Adaptive Flow Music'
        }
        aria-label="Ambient Flow Music"
      >
        <Disc size={13} className={`music-disc-icon ${isPlaying && !isMutedMusic ? 'spinning' : ''}`} />
        <span className="music-pill-label">
          {isPlaying && !isMutedMusic ? currentTrack.title : 'FLOW MUSIC: OFF'}
        </span>
      </button>

      <button
        type="button"
        className="ambient-skip-btn"
        onClick={handleNext}
        title="Next Ambient Soundtrack"
        aria-label="Next Soundtrack"
      >
        <SkipForward size={12} />
      </button>

      {onOpenAudioSettings && (
        <button
          type="button"
          className="ambient-vol-btn"
          onClick={(e) => {
            e.stopPropagation();
            audioManager.playSettingsToggle();
            onOpenAudioSettings();
          }}
          title="Open Casino Audio Mixer (Master, Music, SFX & Ambience)"
          aria-label="Open Casino Audio Mixer"
        >
          <Sliders size={12} />
        </button>
      )}

      <div
        className="ambient-vol-trigger"
        onMouseEnter={() => setShowSlider(true)}
        onMouseLeave={() => setShowSlider(false)}
      >
        <button
          type="button"
          className="ambient-vol-btn"
          onClick={() => setShowSlider(!showSlider)}
          title={`Music Volume: ${Math.round(audioSettings.musicVolume * 100)}%`}
          aria-label="Quick Music Volume"
        >
          {isMutedMusic ? <VolumeX size={12} /> : <Volume2 size={12} />}
        </button>

        {showSlider && (
          <div className="ambient-vol-popover">
            <span className="vol-popover-title">MUSIC VOLUME</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={audioSettings.musicVolume}
              onChange={handleVolumeChange}
              className="ambient-vol-slider"
              aria-label="Music volume"
            />
            <span className="vol-popover-val">
              {isMutedMusic ? 'MUTED' : `${Math.round(audioSettings.musicVolume * 100)}%`}
            </span>
            <span className={`vol-popover-adaptive tier-${adaptiveTier}`}>
              ADAPTIVE: {adaptiveLabel} • {adaptive ? `${Math.round((adaptive.filterHz || 1150) / 100) / 10}kHz` : '1.2kHz'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
