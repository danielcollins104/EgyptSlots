import React, { useState, useEffect, useRef } from 'react';
import { Volume2, Sparkles, Trophy, Award, Crown, Info } from 'lucide-react';
import { audioCaptionBus, CAPTION_CATEGORIES } from '../audio/AudioCaptionBus';
import { audioManager } from '../audio/AudioManager';

const CATEGORY_ICON = {
  [CAPTION_CATEGORIES.NEUTRAL]: Info,
  [CAPTION_CATEGORIES.WIN]: Sparkles,
  [CAPTION_CATEGORIES.JACKPOT]: Crown,
  [CAPTION_CATEGORIES.BONUS]: Trophy,
  [CAPTION_CATEGORIES.ACHIEVEMENT]: Award,
  [CAPTION_CATEGORIES.SYSTEM]: Volume2,
};

/**
 * Accessible Visual Sound Captions HUD (Phase 5 — D/HoH & Muted Play Support).
 * Renders non-intrusive, high-contrast closed captions for critical audio cues
 * with `role="status"` and `aria-live="polite"` when Visual Sound Captions are enabled.
 */
export default function AudioAccessibilityCaptions() {
  const [enabled, setEnabled] = useState(() => Boolean(audioManager.volume.getState().visualCaptions));
  const [activeCaption, setActiveCaption] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const unsubVol = audioManager.volume.subscribe((st) => {
      setEnabled(Boolean(st.visualCaptions));
      if (!st.visualCaptions) {
        setActiveCaption(null);
      }
    });

    const unsubBus = audioCaptionBus.subscribe((entry) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (!entry) {
        setActiveCaption(null);
        return;
      }
      setActiveCaption(entry);
      timerRef.current = setTimeout(() => {
        setActiveCaption(null);
        timerRef.current = null;
      }, entry.ttlMs || 2600);
    });

    return () => {
      unsubVol();
      unsubBus();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!enabled || !activeCaption) return null;

  const Icon = CATEGORY_ICON[activeCaption.category] || Volume2;

  return (
    <div
      className={`audio-caption-hud audio-caption-${activeCaption.category}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="audio-caption-badge" aria-hidden="true">
        <Icon size={14} />
      </span>
      <div className="audio-caption-text">
        <span className="audio-caption-label">{activeCaption.label}</span>
        {activeCaption.detail && (
          <span className="audio-caption-detail">{activeCaption.detail}</span>
        )}
      </div>
    </div>
  );
}
