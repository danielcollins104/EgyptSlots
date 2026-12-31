import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSequenceById,
  getStagePlaylist,
  getUnisonSequence,
} from '../config/guardianChoreography';

/**
 * GuardianMotionVideo
 * -------------------
 * Renders fluid, rhythmic, hypnotic looping Tai Chi, liquid dancing, urban
 * street dance, and synchronized unison ("BAD TIMES") choreography videos for
 * awakened guardians (Stage 1+) with true VP9 alpha transparency on Chromium /
 * Electron / Firefox / Android WebView and screen-blended H.264 MP4 fallback
 * on iOS / Safari.
 *
 * Key upgrades:
 *  - Double-buffered crossfade between progressive stage sequences (zero blank
 *    flash, zero cut stutter, continuous flow-state cadence).
 *  - Escalating power-up choreography: Stage 1 foundational flow -> Stage 2
 *    Tai Chi & liquid dancing -> Stage 3 NYC urban street dance & freeze ->
 *    Stage 4 Apex elemental liquid overdrive.
 *  - Lockstep Unison Mode (`unisonMode` + `syncEpoch`) so Anubis & Bastet
 *    reset `currentTime = 0` together and dance in exact rhythmic unison on
 *    jackpots and occasional unison showcases.
 *  - Graceful per-clip fallback to base Stage 1 loop if any secondary clip
 *    ever fails to decode, pauses on background tabs, honors reduced motion.
 */

function supportsAlphaWebm() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const ua = navigator.userAgent || '';
    const isAppleWebKitOnly =
      /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/i.test(ua);
    if (isAppleWebKitOnly) return false;
    const v = document.createElement('video');
    return Boolean(v.canPlayType && v.canPlayType('video/webm; codecs="vp9"'));
  } catch {
    return false;
  }
}

export default function GuardianMotionVideo({
  guardian = 'anubis',
  webmSrc,
  mp4Src,
  className = '',
  stage = 1,
  unisonMode = null,
  syncEpoch = 0,
  sequenceAdvanceTick = 0,
  alt = '',
  fallback = null,
  onSequenceChange = null,
}) {
  const slotRefs = useRef([null, null]);
  const [useWebm] = useState(() => supportsAlphaWebm());
  const [failedIds, setFailedIds] = useState(() => new Set());
  const [allFailed, setAllFailed] = useState(false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  const playlist = useMemo(() => {
    const baseList = getStagePlaylist(guardian, stage);
    const filtered = baseList.filter((seq) => !failedIds.has(seq.id));
    if (filtered.length > 0) return filtered;
    if (webmSrc || mp4Src) {
      return [{ id: 'explicit_fallback', label: 'FLOW', webm: webmSrc, mp4: mp4Src, tempoBase: 0.96 }];
    }
    return [];
  }, [guardian, stage, failedIds, webmSrc, mp4Src]);

  const [playlistIdx, setPlaylistIdx] = useState(0);
  const prevStageRef = useRef(stage);
  const prevAdvanceTickRef = useRef(sequenceAdvanceTick);

  // Immediately debut the newly unlocked stage's signature choreography (index 0) on power-up
  useEffect(() => {
    if (prevStageRef.current !== stage) {
      prevStageRef.current = stage;
      setPlaylistIdx(0);
    }
  }, [stage]);

  // Allow interactive tap or external trigger to advance smoothly to the next sequence
  useEffect(() => {
    if (prevAdvanceTickRef.current !== sequenceAdvanceTick) {
      prevAdvanceTickRef.current = sequenceAdvanceTick;
      if (!unisonMode && playlist.length > 1) {
        setPlaylistIdx((idx) => (idx + 1) % playlist.length);
      }
    }
  }, [sequenceAdvanceTick, unisonMode, playlist.length]);

  const targetEntry = useMemo(() => {
    if (unisonMode) {
      const unison = getUnisonSequence(guardian, unisonMode);
      if (unison?.sequence && !failedIds.has(unison.sequence.id)) {
        return {
          sequence: unison.sequence,
          playbackRate: unison.playbackRate,
          isUnison: true,
        };
      }
    }
    if (playlist.length === 0) return null;
    const seq = playlist[playlistIdx % playlist.length] || playlist[0];
    // Hypnotic, rhythmic tempo scaling — subtly energized at higher stages without looking rushed
    const stageBoost = stage >= 4 ? 1.05 : stage === 3 ? 1.02 : stage === 2 ? 1.0 : 0.96;
    return {
      sequence: seq,
      playbackRate: Number(((seq.tempoBase || 1.0) * stageBoost).toFixed(3)),
      isUnison: false,
    };
  }, [unisonMode, guardian, failedIds, playlist, playlistIdx, stage]);

  const resolveSrc = useCallback(
    (seq) => {
      if (!seq) return '';
      return useWebm && seq.webm ? seq.webm : seq.mp4 || seq.webm || '';
    },
    [useWebm]
  );

  // Double-buffered slot state: activeSlot is currently visible, standbySlot preloads incoming sequence
  const [slots, setSlots] = useState(() => [
    { src: '', seqId: '', ready: false },
    { src: '', seqId: '', ready: false },
  ]);
  const [activeSlot, setActiveSlot] = useState(0);
  const activeSlotRef = useRef(0);
  activeSlotRef.current = activeSlot;
  const pendingSwapSlotRef = useRef(null);
  const cleanupTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current);
        cleanupTimerRef.current = null;
      }
    };
  }, []);

  const desiredSrc = targetEntry ? resolveSrc(targetEntry.sequence) : '';
  const desiredSeqId = targetEntry?.sequence?.id || '';
  const desiredRate = targetEntry?.playbackRate || 1.0;
  const shouldLoopSingle = Boolean(unisonMode) || playlist.length <= 1;

  // Notify parent when active sequence changes (optional telemetry / subtle badge)
  useEffect(() => {
    if (targetEntry?.sequence && typeof onSequenceChange === 'function') {
      onSequenceChange(targetEntry.sequence);
    }
  }, [targetEntry?.sequence?.id, onSequenceChange]);

  // Load desiredSrc into either active slot (initial) or standby slot (seamless crossfade)
  useEffect(() => {
    if (!desiredSrc || allFailed || reducedMotion) return;

    setSlots((prev) => {
      const curIdx = activeSlotRef.current;
      const cur = prev[curIdx];
      if (cur.src === desiredSrc) {
        return prev;
      }
      // Initial mount: populate active slot directly
      if (!cur.src) {
        const next = [...prev];
        next[curIdx] = { src: desiredSrc, seqId: desiredSeqId, ready: false };
        pendingSwapSlotRef.current = null;
        return next;
      }
      // Load into standby slot so current animation keeps playing smoothly until standby decodes first frame
      const standbyIdx = 1 - curIdx;
      const next = [...prev];
      next[standbyIdx] = { src: desiredSrc, seqId: desiredSeqId, ready: false };
      pendingSwapSlotRef.current = standbyIdx;
      return next;
    });
  }, [desiredSrc, desiredSeqId, allFailed, reducedMotion]);

  // Apply playbackRate & lockstep syncEpoch reset (for exact dual-guardian unison!)
  useEffect(() => {
    if (allFailed || reducedMotion) return undefined;

    const applyPlayback = () => {
      const activeVideo = slotRefs.current[activeSlotRef.current];
      if (!activeVideo) return;
      try {
        activeVideo.playbackRate = desiredRate;
      } catch {}
      if (!document.hidden && activeVideo.paused) {
        activeVideo.play().catch(() => {});
      }
    };

    applyPlayback();

    const onVisibility = () => {
      slotRefs.current.forEach((v, idx) => {
        if (!v) return;
        if (document.hidden) {
          try {
            v.pause();
          } catch {}
        } else if (idx === activeSlotRef.current && v.getAttribute('src')) {
          v.play().catch(() => {});
        }
      });
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [desiredRate, activeSlot, allFailed, reducedMotion]);

  // Exact lockstep reset to t=0 whenever syncEpoch increments during Unison Mode
  useEffect(() => {
    if (!unisonMode || !syncEpoch || allFailed || reducedMotion) return;
    slotRefs.current.forEach((v) => {
      if (!v || !v.getAttribute('src')) return;
      try {
        v.currentTime = 0;
        v.playbackRate = desiredRate;
        if (!document.hidden) {
          v.play().catch(() => {});
        }
      } catch {}
    });
  }, [unisonMode, syncEpoch, desiredRate, allFailed, reducedMotion]);

  const handleSlotPlaying = useCallback(
    (slotIdx) => {
      const v = slotRefs.current[slotIdx];
      if (v) {
        try {
          v.playbackRate = desiredRate;
        } catch {}
      }

      setSlots((prev) => {
        if (prev[slotIdx].ready) return prev;
        const next = [...prev];
        next[slotIdx] = { ...next[slotIdx], ready: true };
        return next;
      });

      if (pendingSwapSlotRef.current === slotIdx) {
        pendingSwapSlotRef.current = null;
        const prevSlotIdx = activeSlotRef.current;
        setActiveSlot(slotIdx);
        // Immediately pause and unmount the outgoing slot so two guardian frames never overlap
        if (prevSlotIdx !== slotIdx) {
          try {
            slotRefs.current[prevSlotIdx]?.pause();
          } catch {}
          if (cleanupTimerRef.current) {
            clearTimeout(cleanupTimerRef.current);
          }
          cleanupTimerRef.current = setTimeout(() => {
            cleanupTimerRef.current = null;
            if (activeSlotRef.current !== prevSlotIdx) {
              setSlots((prev) => {
                if (!prev[prevSlotIdx]?.src) return prev;
                const next = [...prev];
                next[prevSlotIdx] = { src: '', seqId: '', ready: false };
                return next;
              });
            }
          }, 90);
        }
      }
    },
    [desiredRate]
  );

  const handleSlotEnded = useCallback(
    (slotIdx) => {
      if (slotIdx !== activeSlotRef.current) return;
      if (shouldLoopSingle) {
        const v = slotRefs.current[slotIdx];
        if (v && !document.hidden) {
          try {
            v.currentTime = 0;
            v.play().catch(() => {});
          } catch {}
        }
        return;
      }
      // Smoothly advance to the next rhythmic sequence in this stage's playlist
      setPlaylistIdx((idx) => (idx + 1) % playlist.length);
    },
    [shouldLoopSingle, playlist.length]
  );

  const handleSlotError = useCallback(
    (slotIdx) => {
      const badId = slots[slotIdx]?.seqId;
      if (badId && badId !== 'explicit_fallback') {
        setFailedIds((prev) => {
          const next = new Set(prev);
          next.add(badId);
          return next;
        });
        // Fall back gracefully to Stage 1 base loop if available
        const baseSeq = getSequenceById(guardian);
        if (baseSeq && badId === baseSeq.id) {
          setAllFailed(true);
        }
      } else {
        setAllFailed(true);
      }
    },
    [slots, guardian]
  );

  const anyReady = slots[activeSlot]?.ready || slots[1 - activeSlot]?.ready;

  if (allFailed || reducedMotion || !desiredSrc) {
    return fallback;
  }

  const screenFallbackClass = !useWebm ? 'guardian-video-screen-fallback' : '';

  return (
    <div
      className={`guardian-motion-video-host ${anyReady ? 'guardian-video-active' : ''} ${
        unisonMode ? `guardian-unison-playing guardian-unison-${unisonMode}` : ''
      }`}
      data-sequence={desiredSeqId}
    >
      {!anyReady && fallback}
      {[0, 1].map((slotIdx) => {
        const slot = slots[slotIdx];
        if (!slot.src) return null;
        const isCurrent = slotIdx === activeSlot && slot.ready;
        return (
          <video
            key={slotIdx}
            ref={(el) => {
              slotRefs.current[slotIdx] = el;
            }}
            className={`${className} guardian-motion-video ${screenFallbackClass} ${
              isCurrent ? 'is-ready is-active-slot' : 'is-loading is-standby-slot'
            }`}
            src={slot.src}
            autoPlay
            loop={shouldLoopSingle}
            muted
            playsInline
            preload="auto"
            aria-label={slotIdx === activeSlot ? alt : undefined}
            aria-hidden={slotIdx !== activeSlot}
            disablePictureInPicture
            controlsList="nodownload noplaybackrate"
            onPlaying={() => handleSlotPlaying(slotIdx)}
            onCanPlay={() => {
              const v = slotRefs.current[slotIdx];
              if (v && v.paused && !document.hidden) {
                try {
                  v.playbackRate = desiredRate;
                } catch {}
                if (unisonMode && syncEpoch > 0) {
                  try {
                    v.currentTime = 0;
                  } catch {}
                }
                v.play().catch(() => {});
              }
            }}
            onEnded={() => handleSlotEnded(slotIdx)}
            onError={() => handleSlotError(slotIdx)}
          />
        );
      })}
    </div>
  );
}
