import React, { useEffect, useRef, useState } from 'react';

/**
 * GuardianMotionVideo
 * -------------------
 * Renders fluid, human-like looping martial arts & Egyptian dance videos for
 * awakened guardians (Stage 1+) with true VP9 alpha transparency on Chromium /
 * Electron / Firefox / Android WebView and screen-blended H.264 MP4 fallback
 * on iOS / Safari.
 *
 * Gracefully shows the static fallback node until the first decoded frame is
 * ready (zero blank flash), scales playback pace subtly by stage, pauses on
 * background tabs, and honors `prefers-reduced-motion`.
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
  webmSrc,
  mp4Src,
  className = '',
  stage = 1,
  alt = '',
  fallback = null,
}) {
  const videoRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [useWebm] = useState(() => supportsAlphaWebm());

  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || failed || reducedMotion) return undefined;

    const rate = stage >= 4 ? 1.16 : stage === 3 ? 1.08 : stage === 2 ? 1.0 : 0.92;
    try {
      v.playbackRate = rate;
    } catch {}

    const tryPlay = () => {
      if (document.hidden) return;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    };

    tryPlay();

    const onVisibility = () => {
      if (document.hidden) {
        try {
          v.pause();
        } catch {}
      } else {
        tryPlay();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stage, failed, reducedMotion]);

  if (failed || reducedMotion || (!webmSrc && !mp4Src)) {
    return fallback;
  }

  const activeSrc = useWebm && webmSrc ? webmSrc : mp4Src || webmSrc;
  const screenFallbackClass = !useWebm ? 'guardian-video-screen-fallback' : '';

  return (
    <div className={`guardian-motion-video-host ${ready ? 'guardian-video-active' : ''}`}>
      {!ready && fallback}
      <video
        ref={videoRef}
        className={`${className} guardian-motion-video ${screenFallbackClass} ${
          ready ? 'is-ready' : 'is-loading'
        }`}
        src={activeSrc}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-label={alt}
        disablePictureInPicture
        controlsList="nodownload noplaybackrate"
        onPlaying={() => setReady(true)}
        onCanPlay={() => {
          const v = videoRef.current;
          if (v && v.paused && !document.hidden) {
            v.play().catch(() => {});
          }
        }}
        onError={() => setFailed(true)}
      />
    </div>
  );
}
