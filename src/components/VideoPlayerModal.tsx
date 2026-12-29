import React, { useState, useEffect, useRef, useImperativeHandle } from 'react';
import type Hls from 'hls.js';
import { MediaItem, StreamServer, Episode } from '../types/media';
import { getAutomaticFallbackServer, getServersForItem } from '../services/mediaService';
import {
  DirectPlayback,
  DirectPlaybackIdentity,
  getOpeningBumperSkipSeconds,
  getMinimumPlayableDurationSeconds,
  isDirectVidNestRoute,
  classifyPlaybackFailureReason,
  getLastPlaybackDiagnostics,
  recordDirectPlaybackOutcome,
  resolveDirectVidNestPlayback,
  recordPlaybackRouteFailure,
  isSharedProviderPlaybackPaused,
} from '../services/directPlaybackService';
import { clearPlaybackQuarantine } from '../services/playbackQuarantine';
import { recordPlaybackEvidence } from '../services/playbackStatusService';
import {
  PlayerLayout,
  PlaybackPreferences,
  SubtitlePreferences,
  readPlayerLayout,
  readPlaybackPreferences,
  readSubtitlePreferences,
  subscribePlaybackPreferences,
  subscribeSubtitlePreferences,
  writePlayerLayout,
  writePlaybackPreferences,
  writeSubtitlePreferences,
  getSubtitleCssValues,
} from '../services/playbackPreferences';
import { SubtitleSettingsModal } from './SubtitleSettingsModal';
import { PlaybackDiagnosticsPanel } from './PlaybackDiagnosticsPanel';
import { getLocalLibraryPlaybackUrl } from '../services/localLibraryService';
import { AddonStream, queryAddonStreams } from '../services/stremioAddonService';

interface DirectVideoPlayerProps {
  playback: DirectPlayback;
  subtitlePreferences: SubtitlePreferences;
  onReady: () => void;
  onVisualReady?: () => void;
  onPlaybackEvidence?: (durationSeconds: number) => void;
  resumeSeconds?: number;
  onProgress?: (seconds: number) => void;
  onError: (reason?: string) => void;
  onEnded?: () => void;
  minimumDurationSeconds: number;
  openingBumperSkipSeconds: number;
  onNeedUserGesture?: () => void;
  onAudioAutoplayBlocked?: () => void;
  onAudioEnabled?: () => void;
  initialVolume: number;
  initialMuted: boolean;
  onVolumeChange: (volume: number, muted: boolean) => void;
}

interface DirectVideoPlayerHandle {
  enableAudio: () => void;
}

function playbackErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/temporarily quarantined|failed verification/i.test(message)) {
    return 'This title is temporarily paused after a failed playback check. Try again after the safety window or use another title.';
  }
  if (isSharedProviderPlaybackPaused(error)) {
    return 'The shared provider health signal is degraded. Direct recovery was attempted; retry shortly or open Diagnostics for the exact route failures.';
  }
  if (/rate.?limit|cooling down|provider_(?:rate_limited|circuit_open)/i.test(message)) {
    return 'Playback routes are cooling down after a provider rate limit. Try again in a few seconds.';
  }
  if (/provider_disabled|temporarily disabled/i.test(message)) {
    return 'This playback route is temporarily disabled because recent checks were not reliable. Try again later or use an approved fallback.';
  }
  return message || 'Direct playback could not be resolved.';
}

function playbackResolutionFailureMessage(fallback: string): string {
  const diagnostics = getLastPlaybackDiagnostics();
  const category = diagnostics?.result === 'failed'
    ? diagnostics.failureCategory
      || [...diagnostics.attempts].reverse().find(attempt => attempt.failureCategory)?.failureCategory
    : undefined;
  return category ? `Direct playback failed (${category}).` : fallback;
}

function addonStreamToPlayback(stream: AddonStream): DirectPlayback {
  return {
    url: stream.url,
    type: /\.m3u8(?:$|[?#])/i.test(stream.url) ? 'hls' : 'mp4',
    label: stream.warning ? `${stream.label} · ${stream.warning}` : stream.label,
    language: 'English',
    provider: `addon:${stream.addonName}`,
  };
}

function inferPlaybackIdentityKind(item: MediaItem, embedUrl: string): DirectPlaybackIdentity['kind'] {
  if (item.kind === 'Movie') return 'movie';
  try {
    const parsed = new URL(embedUrl);
    if (parsed.hostname.toLowerCase() === 'vidnest.fun') {
      if (/^\/tv\/\d+\/\d+\/\d+\/?$/i.test(parsed.pathname)) return 'tv';
      if (/^\/(?:anime|animepahe)\/\d+\/\d+\/(?:dub|sub)\/?$/i.test(parsed.pathname)) return 'anime';
    }
  } catch {
    // Keep the catalog kind as the safe fallback for malformed or indirect URLs.
  }
  return item.kind === 'Anime' ? 'anime' : 'tv';
}

type FrameAwareVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: (now: number, metadata: { mediaTime?: number }) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};
const DirectVideoPlayer = React.forwardRef<DirectVideoPlayerHandle, DirectVideoPlayerProps>(function DirectVideoPlayer({
  playback,
  subtitlePreferences,
  onReady,
  onVisualReady,
  onPlaybackEvidence,
  resumeSeconds = 0,
  onProgress,
  onError,
  onEnded,
  minimumDurationSeconds,
  openingBumperSkipSeconds,
  onNeedUserGesture,
  onAudioAutoplayBlocked,
  onAudioEnabled,
  initialVolume,
  initialMuted,
  onVolumeChange,
}, ref) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onReadyRef = useRef(onReady);
  const onVisualReadyRef = useRef(onVisualReady);
  const onPlaybackEvidenceRef = useRef(onPlaybackEvidence);
  const onProgressRef = useRef(onProgress);
  const resumeSecondsRef = useRef(resumeSeconds);
  const onErrorRef = useRef(onError);
  const onNeedUserGestureRef = useRef(onNeedUserGesture);
  const onAudioAutoplayBlockedRef = useRef(onAudioAutoplayBlocked);
  const onAudioEnabledRef = useRef(onAudioEnabled);
  const minimumDurationRef = useRef(minimumDurationSeconds);
  const openingBumperSkipRef = useRef(openingBumperSkipSeconds);
  const onVolumeChangeRef = useRef(onVolumeChange);
  const initialVolumeRef = useRef(initialVolume);
  const initialMutedRef = useRef(initialMuted);
  const readyReportedRef = useRef(false);
  const failedRef = useRef(false);
  const visualReadyRef = useRef(false);
  const applyingVolumeRef = useRef(false);
  const audioUnlockedRef = useRef(false);
  const [needsUserGesture, setNeedsUserGesture] = useState(false);
  const [needsAudioGesture, setNeedsAudioGesture] = useState(false);
  const [isVisualReady, setIsVisualReady] = useState(false);
  const [isValidated, setIsValidated] = useState(false);
  const cueCss = getSubtitleCssValues(subtitlePreferences);

  useEffect(() => {
    onReadyRef.current = onReady;
    onVisualReadyRef.current = onVisualReady;
    onPlaybackEvidenceRef.current = onPlaybackEvidence;
    onProgressRef.current = onProgress;
    onErrorRef.current = onError;
    onNeedUserGestureRef.current = onNeedUserGesture;
    onAudioAutoplayBlockedRef.current = onAudioAutoplayBlocked;
    onAudioEnabledRef.current = onAudioEnabled;
    minimumDurationRef.current = minimumDurationSeconds;
    openingBumperSkipRef.current = openingBumperSkipSeconds;
    onVolumeChangeRef.current = onVolumeChange;
    initialVolumeRef.current = initialVolume;
    initialMutedRef.current = initialMuted;
  }, [initialMuted, initialVolume, minimumDurationSeconds, onAudioAutoplayBlocked, onAudioEnabled, onError, onNeedUserGesture, onPlaybackEvidence, onProgress, onReady, onVisualReady, onVolumeChange, openingBumperSkipSeconds]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = initialVolume;
    video.muted = !visualReadyRef.current || initialMuted || !audioUnlockedRef.current;
  }, [initialMuted, initialVolume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const frameVideo = video as FrameAwareVideo;
    let hls: Hls | null = null;
    let healthTimer: number | null = null;
    let openingSeekTimer: number | null = null;
    let frameCallbackId: number | null = null;
    let healthStartedAt: number | null = null;
    let autoplayTimer: number | null = null;
    let autoplayInFlight = false;
    const autoplayDeadline = performance.now() + 12_000;
    let startingPosition = 0;
    let renderedFrameCount = 0;
    let lastObservedTime: number | null = null;
    let lastSeekAt = 0;
    let loopResetCount = 0;
    let applyingOpeningFloor = false;
    let disposed = false;
    let lastSavedPosition = -1;
    let lastSavedAt = 0;
    let lastAdvanceAt = performance.now();
    let watchdogPosition = 0;

    readyReportedRef.current = false;
    failedRef.current = false;
    visualReadyRef.current = false;
    audioUnlockedRef.current = false;
    setNeedsUserGesture(false);
    setNeedsAudioGesture(false);
    setIsVisualReady(false);
    setIsValidated(false);
    // Autoplay is allowed to warm the decoder, but never release sound before
    // the first frame is ready to show. This prevents an audio-only loading
    // state when a provider takes longer to paint than to buffer audio.
    video.defaultMuted = true;
    video.muted = true;

    const clearHealthTimer = () => {
      if (healthTimer !== null) {
        window.clearTimeout(healthTimer);
        healthTimer = null;
      }
    };

    const attemptAutoplay = () => {
      if (disposed || failedRef.current || !video.paused) return;
      // The video element mounts before hls.js attaches MediaSource. A fixed
      // delay can call play() against an empty element, then strand a valid
      // route behind the gesture prompt. Wait for media metadata instead and
      // keep the retry bounded so a genuinely blocked autoplay still gets an
      // explicit, accessible Start playback action.
      if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
        if (performance.now() < autoplayDeadline && autoplayTimer === null) {
          autoplayTimer = window.setTimeout(() => {
            autoplayTimer = null;
            attemptAutoplay();
          }, 250);
        }
        return;
      }
      // Muted autoplay is the browser-compatible path. Do not immediately
      // release sound here: Chromium can pause a video when sound is restored
      // outside a user gesture, even if muted play has already succeeded.
      if (autoplayInFlight) return;
      autoplayInFlight = true;
      video.defaultMuted = true;
      video.muted = true;
      video.play().then(() => {
        if (disposed || failedRef.current || initialMutedRef.current) return;
        setNeedsAudioGesture(true);
        onAudioAutoplayBlockedRef.current?.();
      }).catch(() => {
        if (disposed || failedRef.current || !video.paused) return;
        // A media-source attach or the opening-floor seek can reject the
        // first play() even though muted autoplay is allowed. Keep retrying
        // during the bounded startup window; only then expose the manual
        // button. This avoids stranding a healthy route at the 15s floor.
        if (performance.now() < autoplayDeadline && autoplayTimer === null) {
          autoplayTimer = window.setTimeout(() => {
            autoplayTimer = null;
            attemptAutoplay();
          }, 250);
        } else {
          setNeedsUserGesture(true);
          onNeedUserGestureRef.current?.();
        }
      }).finally(() => {
        autoplayInFlight = false;
      });
    };

    const fail = (reason: string) => {
      if (disposed || failedRef.current) return;
      failedRef.current = true;
      clearHealthTimer();
      onErrorRef.current(reason);
    };

    const validateDuration = (elapsed: number): boolean => {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        if (elapsed >= 6000) {
          fail('The returned media did not expose a finite on-demand duration.');
        }
        return false;
      }

      const minimumDuration = minimumDurationRef.current;
      if (duration < minimumDuration) {
        fail('The returned media is too short for this title ('
          + Math.round(duration)
          + 's; expected at least '
          + minimumDuration
          + 's).');
        return false;
      }
      return true;
    };

    const applyVolume = () => {
      applyingVolumeRef.current = true;
      video.volume = initialVolumeRef.current;
      video.muted = !visualReadyRef.current || initialMutedRef.current || !audioUnlockedRef.current;
      applyingVolumeRef.current = false;
    };

    const markVisualReady = (): boolean => {
      if (disposed || failedRef.current || visualReadyRef.current) return visualReadyRef.current;
      if (!validateDuration(0)) return false;
      visualReadyRef.current = true;
      setIsVisualReady(true);
      applyVolume();
      onVisualReadyRef.current?.();
      return true;
    };

    const saveProgress = (force = false) => {
      if (!readyReportedRef.current || failedRef.current || video.seeking || !Number.isFinite(video.currentTime)) return;
      const now = Date.now();
      const position = Math.max(0, Math.floor(video.currentTime));
      if (position === lastSavedPosition || (!force && now - lastSavedAt < 10_000)) return;
      lastSavedPosition = position;
      lastSavedAt = now;
      onProgressRef.current?.(position);
    };

    const flushProgress = () => saveProgress(true);

    const reportReady = () => {
      if (disposed || failedRef.current || readyReportedRef.current) return;
      if (!markVisualReady()) return;
      readyReportedRef.current = true;
      setIsValidated(true);
      clearHealthTimer();
      if (Number.isFinite(video.duration) && video.duration > 0) {
        onPlaybackEvidenceRef.current?.(video.duration);
      }
      // Seek only after normal media verification. Ignore stale or near-end
      // positions when the replacement media has a different duration.
      const savedPosition = resumeSecondsRef.current;
      if (Number.isFinite(savedPosition) && savedPosition > video.currentTime + 5 && savedPosition < video.duration - 20) {
        video.currentTime = savedPosition;
      }
      onReadyRef.current();
      saveProgress(true);
    };

    const scheduleFrameObservation = () => {
      if (disposed || typeof frameVideo.requestVideoFrameCallback !== 'function') return;
      frameCallbackId = frameVideo.requestVideoFrameCallback(() => {
        renderedFrameCount += 1;
        markVisualReady();
        scheduleFrameObservation();
      });
    };

    const checkPlaybackHealth = () => {
      if (disposed || failedRef.current || readyReportedRef.current) return;
      if (video.error) {
        fail('The media element reported a playback error before the episode became ready.');
        return;
      }

      const elapsed = healthStartedAt === null ? 0 : performance.now() - healthStartedAt;
      if (!validateDuration(elapsed)) {
        if (!failedRef.current) {
          healthTimer = window.setTimeout(checkPlaybackHealth, 500);
        }
        return;
      }

      const hasAdvanced = video.currentTime >= startingPosition + 1.25;
      const hasRenderedFrames = typeof frameVideo.requestVideoFrameCallback !== 'function' || renderedFrameCount > 0;
      if (
        elapsed >= 2200
        && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && !video.paused
        && !video.seeking
        && hasAdvanced
        && hasRenderedFrames
      ) {
        reportReady();
        return;
      }

      if (elapsed >= 4500 && video.paused) {
        attemptAutoplay();
        if (performance.now() >= autoplayDeadline && video.paused) {
          setNeedsUserGesture(true);
          onNeedUserGestureRef.current?.();
        }
      }
      healthTimer = window.setTimeout(checkPlaybackHealth, 500);
    };

    const getOpeningFloor = () => {
      const duration = video.duration;
      if (
        openingBumperSkipRef.current <= 0
        || !Number.isFinite(duration)
        || duration <= 0
      ) {
        return 0;
      }
      return Math.min(openingBumperSkipRef.current, Math.max(0, duration - 1));
    };

    const enforceOpeningFloor = (): boolean => {
      const floor = getOpeningFloor();
      const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (floor <= 0 || currentTime >= floor - 0.25) return true;
      applyingOpeningFloor = true;
      video.currentTime = floor;
      applyingOpeningFloor = false;
      return false;
    };

    const beginHealthCheck = () => {
      if (healthStartedAt !== null || disposed || failedRef.current) return;
      if (!enforceOpeningFloor()) {
        if (openingSeekTimer === null) {
          openingSeekTimer = window.setTimeout(() => {
            openingSeekTimer = null;
            beginHealthCheck();
            attemptAutoplay();
          }, 250);
        }
        return;
      }
      healthStartedAt = performance.now();
      startingPosition = video.currentTime;
      checkPlaybackHealth();
    };

    const applyCaptionPreferences = () => {
      Array.from(video.textTracks).forEach((track, index) => {
        track.mode = subtitlePreferences.enabled && index === 0 ? 'showing' : 'disabled';
      });
    };
    const handleVolumeChange = () => {
      if (applyingVolumeRef.current || !visualReadyRef.current) return;
      // Muted autoplay is an implementation detail, not a preference change.
      // Only persist that state after audio has been explicitly unlocked or
      // the user has actually unmuted the native control.
      if (video.muted && !audioUnlockedRef.current) return;
      if (!video.muted) audioUnlockedRef.current = true;
      onVolumeChangeRef.current(video.volume, video.muted);
    };
    const handleCanPlay = () => {
      beginHealthCheck();
      attemptAutoplay();
    };
    const handlePlaying = () => {
      setNeedsUserGesture(false);
      beginHealthCheck();
    };
    const handleLoadedMetadata = () => {
      applyCaptionPreferences();
      applyVolume();
      beginHealthCheck();
      attemptAutoplay();
    };
    const handleLoadedData = () => {
      // requestVideoFrameCallback gives the strongest visual signal. The
      // loadeddata fallback keeps older browsers from staying audio-gated.
      if (typeof frameVideo.requestVideoFrameCallback !== 'function') markVisualReady();
    };
    const handleError = () => fail('The media element reported a playback error before the episode became ready.');
    const handleSeeking = () => {
      lastSeekAt = performance.now();
      lastAdvanceAt = lastSeekAt;
      watchdogPosition = video.currentTime;
      lastObservedTime = null;
      loopResetCount = 0;
      if (!applyingOpeningFloor) enforceOpeningFloor();
    };
    // A decoder can stop progressing without an error or ended event.
    // User pauses, seeks and hidden windows do not count as a stalled stream.
    const watchdog = window.setInterval(() => {
      if (disposed || failedRef.current) return;
      const now = performance.now();
      if (
        !visualReadyRef.current || video.paused || video.ended || video.seeking
        || document.visibilityState === 'hidden' || Math.abs(video.currentTime - watchdogPosition) > 0.2
      ) {
        watchdogPosition = video.currentTime;
        lastAdvanceAt = now;
        return;
      }
      if (now - lastAdvanceAt >= 20_000) {
        fail('Playback timeout: the media clock stopped advancing for 20 seconds.');
      }
    }, 1000);
    const handleTimeUpdate = () => {
      if (!applyingOpeningFloor && !enforceOpeningFloor()) return;
      saveProgress();
      if (performance.now() - lastSeekAt < 1500) {
        lastObservedTime = video.currentTime;
        return;
      }
      if (lastObservedTime !== null && !video.seeking && video.currentTime < lastObservedTime - 2) {
        loopResetCount += 1;
        if (loopResetCount >= 2) {
          fail('The returned media is looping instead of continuing through the requested title.');
          return;
        }
      }
      lastObservedTime = video.currentTime;
    };
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('error', handleError);
    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('volumechange', handleVolumeChange);
    video.addEventListener('seeking', handleSeeking);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('pause', flushProgress);
    video.addEventListener('seeked', flushProgress);
    window.addEventListener('pagehide', flushProgress);

    const attachPlayback = async () => {
      // Prefer hls.js whenever MediaSource is available. Chromium can report
      // a non-empty native HLS capability for playlists that its decoder
      // cannot actually parse (notably provider child playlists), which turns
      // a valid HLS route into a misleading media-element demuxer error.
      // Safari/iOS and other browsers without hls.js support still use their
      // native HLS path below.
      if (playback.type === 'hls') {
        const hlsModule = await import('hls.js');
        if (disposed) return;
        const HlsRuntime = hlsModule.default;
        if (HlsRuntime.isSupported()) {
          hls = new HlsRuntime({ enableWorker: true, lowLatencyMode: false });
          hls.on(HlsRuntime.Events.ERROR, (_event, data) => {
            if (data.fatal) fail('The HLS stream failed before the title became ready.');
          });
          hls.on(HlsRuntime.Events.MEDIA_ATTACHED, () => {
            hls?.loadSource(playback.url);
            attemptAutoplay();
          });
          hls.attachMedia(video);
          return;
        }
      }
      video.src = playback.url;
      video.load();
      attemptAutoplay();
    };
    void attachPlayback().catch(() => {
      if (!disposed) fail('The HLS player runtime could not be loaded.');
    });
    scheduleFrameObservation();

    return () => {
      flushProgress();
      disposed = true;
      if (autoplayTimer !== null) window.clearTimeout(autoplayTimer);
      window.clearInterval(watchdog);
      clearHealthTimer();
      if (openingSeekTimer !== null) window.clearTimeout(openingSeekTimer);
      if (frameCallbackId !== null) frameVideo.cancelVideoFrameCallback?.(frameCallbackId);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('error', handleError);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('volumechange', handleVolumeChange);
      video.removeEventListener('seeking', handleSeeking);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('pause', flushProgress);
      video.removeEventListener('seeked', flushProgress);
      window.removeEventListener('pagehide', flushProgress);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [playback.type, playback.url]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const syncCaptions = () => {
      Array.from(video.textTracks).forEach((track, index) => {
        track.mode = subtitlePreferences.enabled && index === 0 ? 'showing' : 'disabled';
      });
    };

    syncCaptions();
    const textTracks = video.textTracks;
    textTracks.addEventListener('addtrack', syncCaptions);
    return () => {
      textTracks.removeEventListener('addtrack', syncCaptions);
    };
  }, [subtitlePreferences.enabled, playback.subtitles]);

  const handleStartPlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    setNeedsUserGesture(false);
    setNeedsAudioGesture(false);
    audioUnlockedRef.current = true;
    video.volume = initialVolumeRef.current;
    video.muted = false;
    video.play().then(() => {
      onAudioEnabledRef.current?.();
      onVolumeChangeRef.current?.(video.volume, false);
    }).catch(() => {
      audioUnlockedRef.current = false;
      video.muted = true;
      if (!initialMutedRef.current) {
        setNeedsAudioGesture(true);
        onAudioAutoplayBlockedRef.current?.();
      }
      video.play().catch(() => {
        setNeedsUserGesture(true);
        onNeedUserGestureRef.current?.();
      });
    });
  };

  useImperativeHandle(ref, () => ({ enableAudio: handleStartPlayback }), [handleStartPlayback]);

  return (
    <div className="relative h-full w-full bg-black">
      <style>{`
        video::cue {
          font-size: ${cueCss.fontSize} !important;
          color: ${cueCss.color} !important;
          background-color: ${cueCss.backgroundColor} !important;
          text-shadow: ${cueCss.textShadow} !important;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        }
      `}</style>
      <video
        ref={videoRef}
        controls
        autoPlay
        playsInline
        onPlay={() => setNeedsUserGesture(false)}
        onEnded={onEnded}
        className={[
          'w-full h-full object-contain bg-black transition-opacity duration-150',
          isVisualReady || isValidated ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      >
        {playback.subtitles?.map((subtitle, index) => (
          <track
            key={subtitle.url + ':' + index}
            kind="subtitles"
            src={subtitle.url}
            srcLang={subtitle.language}
            label={subtitle.label}
            default={subtitlePreferences.enabled && index === 0}
            onLoad={(e) => {
              const target = e.currentTarget;
              if (target.track) {
                target.track.mode = subtitlePreferences.enabled && index === 0 ? 'showing' : 'disabled';
              }
            }}
          />
        ))}
      </video>
      {needsAudioGesture && isVisualReady && !needsUserGesture && (
        <div className="absolute bottom-14 left-1/2 z-10 -translate-x-1/2">
          <button
            type="button"
            onClick={handleStartPlayback}
            className="rounded-lg border border-white/20 bg-black/75 px-3 py-1.5 text-xs font-bold text-white shadow-xl backdrop-blur-md transition hover:border-magenta hover:bg-magenta/90"
          >
            Enable sound
          </button>
        </div>
      )}
      {needsUserGesture && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/45 p-4">
          <button
            type="button"
            onClick={handleStartPlayback}
            className="rounded-xl bg-magenta px-5 py-3 text-sm font-bold text-white shadow-xl shadow-magenta/30 transition hover:brightness-110"
          >
            Start playback
          </button>
        </div>
      )}
    </div>
  );
});

interface VideoPlayerModalProps {
  item: MediaItem;
  seasonNumber?: number;
  episodeNumber?: number;
  episode?: Episode;
  resumeSeconds?: number;
  onPlaybackProgress?: (seconds: number) => void;
  relatedItems?: MediaItem[];
  watchedKeys?: ReadonlySet<string>;
  onClose: () => void;
  isMarkedWatched?: boolean;
  onToggleWatched?: () => void;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
  onSelectEpisode?: (seasonNumber: number, episodeNumber: number, episode: Episode) => void;
  onPlayRelated?: (item: MediaItem) => void;
  playbackBlocked?: boolean;
  playbackBlockMessage?: string;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  seasonNumber = 1,
  episodeNumber = 1,
  episode,
  resumeSeconds = 0,
  onPlaybackProgress,
  relatedItems = [],
  watchedKeys = new Set<string>(),
  onClose,
  isMarkedWatched = false,
  onToggleWatched,
  onPrevEpisode,
  onNextEpisode,
  onSelectEpisode,
  onPlayRelated,
  playbackBlocked = false,
  playbackBlockMessage = 'New playback is temporarily unavailable while approved provider routes recover.',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const directVideoPlayerRef = useRef<DirectVideoPlayerHandle>(null);
  const lastPosition = useRef(resumeSeconds);
  const handleProgress = (seconds: number) => {
    lastPosition.current = seconds;
    onPlaybackProgress?.(seconds);
  };
  const availableServers = getServersForItem(item, seasonNumber, episodeNumber);
  const [activeServer, setActiveServer] = useState<StreamServer | null>(availableServers[0] ?? null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasTimeout, setHasTimeout] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [failedServerIds, setFailedServerIds] = useState<string[]>([]);
  const [directPlayback, setDirectPlayback] = useState<DirectPlayback | null>(null);
  const [addonStreams, setAddonStreams] = useState<AddonStream[]>([]);
  const [addonStreamIndex, setAddonStreamIndex] = useState(0);
  const [localFileUrl, setLocalFileUrl] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [playerLayout, setPlayerLayout] = useState<PlayerLayout>(() => readPlayerLayout());
  const [workspaceSeasonNumber, setWorkspaceSeasonNumber] = useState(seasonNumber);
  const [playbackPreferences, setPlaybackPreferences] = useState<PlaybackPreferences>(() => readPlaybackPreferences());
  const [audioNeedsGesture, setAudioNeedsGesture] = useState(false);
  const [subtitlePreferences, setSubtitlePreferences] = useState<SubtitlePreferences>(() => readSubtitlePreferences());
  const [isSubtitleSettingsOpen, setIsSubtitleSettingsOpen] = useState(false);

  const isSeries = item.kind !== 'Movie' && !!(item.seasons && item.seasons.length > 0);
  const currentSeason = isSeries ? item.seasons?.find(s => s.seasonNumber === seasonNumber) : undefined;
  const currentEpisode = isSeries
    ? episode || currentSeason?.episodes?.find(e => e.episodeNumber === episodeNumber)
    : undefined;
  const isAnime = item.kind === 'Anime';
  const isSubOnlyEpisode = Boolean(
    currentEpisode?.verifiedAudio &&
    currentEpisode.verifiedAudio.length === 1 &&
    currentEpisode.verifiedAudio[0] === 'sub'
  );
  const isDubPending = isAnime && isSubOnlyEpisode;
  const workspaceSeason = isSeries
    ? item.seasons?.find(season => season.seasonNumber === workspaceSeasonNumber) || item.seasons?.[0]
    : undefined;
  const railSeasonNumber = workspaceSeason?.seasonNumber || seasonNumber;
  const episodeTitle = currentEpisode?.title || `Episode ${episodeNumber}`;
  const playbackSubtitle = item.kind === 'Movie'
    ? `Movie (${item.year})`
    : isSeries
    ? `Season ${seasonNumber} · Episode ${episodeNumber} · ${episodeTitle}`
    : `Anime special (${item.year})`;
  const embedUrl = activeServer?.getEmbedUrl(item, seasonNumber, episodeNumber) || '';
  const effectiveEmbedUrl = item.localFileId ? localFileUrl : embedUrl;
  const playbackRouteKind = inferPlaybackIdentityKind(item, effectiveEmbedUrl);
  const playbackIdentity: DirectPlaybackIdentity = {
    catalogId: item.id,
    ...(item.tmdbId ? { tmdbId: String(item.tmdbId) } : {}),
    title: item.title,
    kind: playbackRouteKind,
    ...(item.kind !== 'Movie' ? { season: seasonNumber, episode: episodeNumber } : {}),
    year: item.year,
    ...(currentEpisode?.runtimeSeconds ? { expectedDurationSeconds: currentEpisode.runtimeSeconds } : {}),
    ...(item.status === 'cam' ? { allowLowQuality: true } : {}),
  };
  const minimumPlayableDurationSeconds = getMinimumPlayableDurationSeconds(
    playbackIdentity.kind,
    currentEpisode?.runtimeSeconds,
  );
  const openingBumperSkipSeconds = getOpeningBumperSkipSeconds(playbackIdentity);

  useEffect(() => {
    clearPlaybackQuarantine(playbackIdentity);
    setActiveServer(availableServers[0] ?? null);
    setIsLoading(true);
    setHasTimeout(false);
    setFailedServerIds([]);
    setLocalFileUrl('');
    setAddonStreams([]);
    setAddonStreamIndex(0);
    setWorkspaceSeasonNumber(seasonNumber);
    setAudioNeedsGesture(false);
  }, [item.id, seasonNumber, episodeNumber]);

  useEffect(() => {
    if (!isLoading) return;
    // Direct routes have already passed identity/provider resolution, but the
    // native element may still need extra time to expose metadata and render
    // its first frame. Do not quarantine a working English dub just because
    // that second phase takes longer than the route-resolution budget.
    // Direct resolution can legitimately spend 14 seconds on a healthy
    // FlixHQ/anime handshake and still need a bounded fallback route. Keep the
    // UI deadline above the resolver's 22-second aggregate budget; once media
    // is selected, the native startup phase retains its shorter 15-second cap.
    const timeoutMs = directPlayback
      ? 15000
      : isDirectVidNestRoute(effectiveEmbedUrl)
        ? 24000
        : 8500;
    const timer = setTimeout(() => {
      if (isLoading) {
        const reason = 'Playback timeout: the route did not become ready in time.';
        // The direct resolver already exhausted its approved provider ladder
        // inside one bounded pass. Starting the same ladder again through the
        // visible server buttons created the old 40-50s Snowfall spinner.
        // Keep failover for a stream that actually mounted and later stopped,
        // but end unresolved direct playback once with its diagnostics intact.
        if (!directPlayback && isDirectVidNestRoute(effectiveEmbedUrl)) {
          setDirectPlaybackError(reason);
          setIsLoading(false);
          setHasTimeout(true);
          return;
        }
        if (directPlayback) recordPlaybackRouteFailure(directPlayback.provider, 'timeout', reason);
        const movedToNextServer = markActiveServerFailed(true);
        if (!movedToNextServer) {
          setDirectPlaybackError(reason);
          setIsLoading(false);
          setHasTimeout(true);
        }
      }
    }, timeoutMs);

    return () => clearTimeout(timer);
  }, [activeServer?.id, item.id, seasonNumber, episodeNumber, reloadNonce, isLoading, failedServerIds, directPlayback, effectiveEmbedUrl]);

  useEffect(() => subscribePlaybackPreferences(setPlaybackPreferences), []);
  useEffect(() => subscribeSubtitlePreferences(setSubtitlePreferences), []);

  const handleSubtitlePreferencesChange = (next: SubtitlePreferences) => {
    setSubtitlePreferences(next);
    writeSubtitlePreferences(next);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Popup Guard: intercept window.open and trap focus theft
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function(...args: Parameters<typeof window.open>) {
      console.warn('[AdGuard] Blocked popup window.open attempt:', args[0]);
      return null;
    };

    const handleBlur = () => {
      setTimeout(() => {
        window.focus();
      }, 50);
    };

    const handleClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const anchor = target.tagName === 'A' ? (target as HTMLAnchorElement) : target.closest('a');
        if (anchor && anchor.target === '_blank') {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };

    window.addEventListener('blur', handleBlur);
    document.addEventListener('click', handleClickCapture, true);

    return () => {
      window.open = originalOpen;
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('click', handleClickCapture, true);
    };
  }, []);

  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(err => {
        console.warn('Fullscreen request failed:', err);
      });
    } else {
      document.exitFullscreen().catch(err => {
        console.warn('Exit fullscreen failed:', err);
      });
    }
  };

  const handleNextServer = () => {
    if (!activeServer || availableServers.length < 2) return;
    const nextServer = availableServers.find(server =>
      server.id !== activeServer.id && !failedServerIds.includes(server.id)
    );
    if (!nextServer) return;
    setActiveServer(nextServer);
    setIsLoading(true);
    setHasTimeout(false);
  };

  const handleReconnect = () => {
    clearPlaybackQuarantine(playbackIdentity);
    setFailedServerIds([]);
    setIsLoading(true);
    setHasTimeout(false);
    setReloadNonce(value => value + 1);
  };

  const markActiveServerFailed = (showTimeout = true, allowAutomaticFallback = true): boolean => {
    if (!activeServer) return false;
    const nextServer = allowAutomaticFallback
      ? getAutomaticFallbackServer(availableServers, activeServer, failedServerIds)
      : undefined;
    setFailedServerIds(previous => previous.includes(activeServer.id)
      ? previous
      : [...previous, activeServer.id]
    );
    if (nextServer) {
      setActiveServer(nextServer);
      setIsLoading(true);
      setHasTimeout(false);
      return true;
    }
    setIsLoading(false);
    setHasTimeout(showTimeout);
    return false;
  };

  const handlePlaybackVolumeChange = (volume: number, muted: boolean) => {
    if (Math.abs(playbackPreferences.volume - volume) < 0.001 && playbackPreferences.muted === muted) return;
    const next = { volume, muted };
    setPlaybackPreferences(next);
    writePlaybackPreferences(next);
  };

  const handleToolbarSoundToggle = () => {
    if (playbackPreferences.muted || audioNeedsGesture) {
      directVideoPlayerRef.current?.enableAudio();
      handlePlaybackVolumeChange(playbackPreferences.volume, false);
      return;
    }
    handlePlaybackVolumeChange(playbackPreferences.volume, true);
  };

  const handlePlayerLayoutChange = (layout: PlayerLayout) => {
    setPlayerLayout(layout);
    writePlayerLayout(layout);
  };

  const directRoute = isDirectVidNestRoute(effectiveEmbedUrl);
  const normalizedEmbedUrl = effectiveEmbedUrl.toLowerCase();
  const isNativeFileRoute = Boolean(item.localFileId)
    || normalizedEmbedUrl.endsWith('.mp4')
    || normalizedEmbedUrl.includes('.archive.org/')
    || normalizedEmbedUrl.includes('/download/');
  const isAddonCandidateRoute = !directRoute && !isNativeFileRoute && !item.localFileId;
  const isUnsupportedEmbedRoute = Boolean(effectiveEmbedUrl) && !directRoute && !isNativeFileRoute && !isAddonCandidateRoute;
  const [directPlaybackError, setDirectPlaybackError] = useState<string | null>(null);
  // Keep the selected route visible even after a failed attempt so the user
  // can see which audio mode is active and explicitly retry or switch modes.
  // Automatic fallback decisions still use failedServerIds and the
  // audio-preserving selector above.
  const visibleServers = availableServers.filter(server =>
    server.id === activeServer?.id || !failedServerIds.includes(server.id),
  );
  const showWorkspace = playerLayout === 'workspace' && !isFullscreen;
  useEffect(() => {
    setAudioNeedsGesture(false);
  }, [activeServer?.id, effectiveEmbedUrl, item.id, reloadNonce, seasonNumber, episodeNumber]);
  const relatedSuggestions = relatedItems
    .filter(candidate => candidate.id !== item.id)
    .sort((a, b) => {
      const score = (candidate: MediaItem) => {
        const sameGroup = Boolean(item.relatedGroup && candidate.relatedGroup && item.relatedGroup === candidate.relatedGroup);
        const sharedGenres = candidate.genres.filter(genre => item.genres.includes(genre)).length;
        return (sameGroup ? 1000 : 0)
          + (candidate.kind === item.kind ? 100 : 0)
          + (sharedGenres * 25)
          + (candidate.rating || 0);
      };
      return score(b) - score(a);
    })
    .slice(0, 6);

  const recordCurrentPlaybackEvidence = (
    outcome: 'ready' | 'failed',
    provider: string | undefined,
    actualDurationSeconds?: number,
    error?: string,
  ) => {
    recordPlaybackEvidence({
      mediaId: item.id,
      title: item.title,
      kind: item.kind,
      ...(item.kind !== 'Movie' ? { seasonNumber, episodeNumber } : {}),
      expectedDurationSeconds: currentEpisode?.runtimeSeconds,
      actualDurationSeconds,
      provider,
      outcome,
      error,
    });
  };

  const handleDirectPlaybackFailure = (reason?: string) => {
    if (directPlayback) recordDirectPlaybackOutcome(directPlayback, false);
    if (directPlayback) {
      recordPlaybackRouteFailure(
        directPlayback.provider,
        classifyPlaybackFailureReason(reason || 'The active route stopped decoding during playback.'),
        reason,
      );
    }
    recordCurrentPlaybackEvidence(
      'failed',
      directPlayback?.provider || activeServer?.id,
      undefined,
      reason,
    );
    if (directPlayback?.provider.startsWith('addon:')) {
      const nextIndex = addonStreamIndex + 1;
      const nextStream = addonStreams[nextIndex];
      if (nextStream) {
        setAddonStreamIndex(nextIndex);
        setDirectPlayback(addonStreamToPlayback(nextStream));
        setDirectPlaybackError(null);
        setIsLoading(true);
        return;
      }
    }
    setDirectPlayback(null);
    setDirectPlaybackError(reason || 'The direct stream failed before the requested episode became ready.');
    const movedToNextServer = markActiveServerFailed(false);
    if (!movedToNextServer) {
      setIsLoading(false);
      setHasTimeout(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setDirectPlayback(null);
    setDirectPlaybackError(null);

    if (!directRoute) return () => { cancelled = true; };

    setIsLoading(true);
    const adoptAddonFallback = async (): Promise<boolean> => {
      const streams = await queryAddonStreams(item, seasonNumber, episodeNumber);
      if (cancelled || streams.length === 0) return false;
      setAddonStreams(streams);
      setAddonStreamIndex(0);
      setDirectPlayback(addonStreamToPlayback(streams[0]));
      setDirectPlaybackError(null);
      setIsLoading(true);
      return true;
    };

    resolveDirectVidNestPlayback(effectiveEmbedUrl, playbackIdentity)
      .then(async playback => {
        if (cancelled) return;
        if (!playback) {
          try {
            if (await adoptAddonFallback()) return;
          } catch { /* fall through to the local resolver diagnostics */ }
          const reason = playbackResolutionFailureMessage(
            'No approved playback source was returned by this route.',
          );
          recordCurrentPlaybackEvidence('failed', activeServer?.id, undefined, reason);
          setDirectPlaybackError(reason);
          // The resolver already tried the approved provider ladder and
          // published every route attempt locally. Do not repeat it through
          // Blue VOD/FlixHQ UI routes; those embeds resolve through the same
          // ladder and only add another long spinner.
          setIsLoading(false);
          return;
        }
        setDirectPlayback(playback);
        setIsLoading(true);
      })
      .catch(async error => {
        if (cancelled) return;
        try {
          if (await adoptAddonFallback()) return;
        } catch { /* fall through to the local resolver diagnostics */ }
        const reason = playbackErrorMessage(error);
        recordCurrentPlaybackEvidence('failed', activeServer?.id, undefined, reason);
        setDirectPlaybackError(reason);
        // The resolver already uses a bounded direct-origin recovery lane. If
        // that lane still fails, surface the exact local diagnostics once.
        // A real post-start decode failure is handled by
        // handleDirectPlaybackFailure and may still fail over.
        setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [
    activeServer?.id,
    directRoute,
    effectiveEmbedUrl,
    item.kind,
    item.status,
    item.title,
    reloadNonce,
    seasonNumber,
    episodeNumber,
    currentEpisode?.runtimeSeconds,
  ]);

  useEffect(() => {
    if (item.localFileId) {
      let cancelled = false;
      void getLocalLibraryPlaybackUrl(item.localFileId).then(url => { if (!cancelled) setLocalFileUrl(url); }).catch(error => {
        if (!cancelled) { setDirectPlaybackError(error instanceof Error ? error.message : 'The local file is not available.'); setIsLoading(false); }
      });
      return () => { cancelled = true; };
    }
    if (!isAddonCandidateRoute) return;
    let cancelled = false;
    void queryAddonStreams(item, seasonNumber, episodeNumber).then(streams => {
      if (cancelled) return;
      const stream = streams[0];
      if (!stream) {
        setDirectPlaybackError('No configured addon returned an admissible direct stream.');
        setIsLoading(false);
        return;
      }
      setDirectPlayback({
        url: stream.url,
        type: /\.m3u8(?:$|[?#])/i.test(stream.url) ? 'hls' : 'mp4',
        label: stream.warning ? `${stream.label} · ${stream.warning}` : stream.label,
        language: 'English',
        provider: `addon:${stream.addonName}`,
      });
      setIsLoading(true);
    }).catch(error => {
      if (!cancelled) { setDirectPlaybackError(error instanceof Error ? error.message : 'Addon playback failed.'); setIsLoading(false); }
    });
    return () => { cancelled = true; };
  }, [item.localFileId, item.id, item.kind, seasonNumber, episodeNumber, isAddonCandidateRoute]);

  useEffect(() => {
    if (!isUnsupportedEmbedRoute) return;
    setDirectPlayback(null);
    setDirectPlaybackError('This title did not return an approved native media route.');
    setIsLoading(false);
    setHasTimeout(false);
  }, [effectiveEmbedUrl, isUnsupportedEmbedRoute]);

  if (!activeServer || (!effectiveEmbedUrl && !item.localFileId)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
        <div className="w-full max-w-md rounded-2xl border border-yellow-500/30 bg-panel p-6 text-center shadow-2xl">
          <p className="text-sm font-bold text-yellow-300">{item.catalogOrigin === 'pending' ? 'This title is awaiting playback verification.' : 'No verified playback route is available for this episode.'}</p>
          <p className="mt-2 text-xs leading-relaxed text-gray-400">The title stays visible, but the player will not guess at an unrelated source.</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-5 rounded-xl bg-magenta px-5 py-2.5 text-xs font-bold text-white transition hover:brightness-110"
          >
            Close Player
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/90 animate-fade-in">
      <div
        ref={containerRef}
        className={`w-full flex min-h-0 flex-col bg-panel rounded-2xl border border-magenta/30 shadow-2xl overflow-hidden transition-all duration-300 ${
          isFullscreen
            ? 'w-screen h-screen rounded-none border-none p-0 bg-black'
            : showWorkspace
            ? 'max-w-[1440px] h-[94vh] lg:h-[92vh]'
            : isTheater
            ? 'max-w-7xl h-[92vh]'
            : 'max-w-5xl h-[85vh]'
        }`}
      >
        {/* Header Bar (Hidden in Fullscreen mode) */}
        {!isFullscreen && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border bg-panel/80">
            <div className="flex min-w-0 items-center space-x-3 overflow-hidden">
              <span className="w-2.5 h-2.5 rounded-full bg-magenta animate-pulse shrink-0" />
              <div className="truncate">
                <h2 className="font-display font-bold text-base sm:text-lg text-white truncate">
                  {item.title}
                </h2>
                <p className="text-xs text-gray-400 font-mono">
                  {playbackSubtitle}
                </p>
              </div>
            </div>

            {/* Top Controls */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div
                role="group"
                aria-label="Player layout"
                className="flex items-center rounded-xl border border-white/10 bg-black/20 p-1"
              >
                <button
                  type="button"
                  onClick={() => handlePlayerLayoutChange('focus')}
                  aria-pressed={playerLayout === 'focus'}
                  className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition sm:text-xs ${playerLayout === 'focus' ? 'bg-magenta text-white shadow-md shadow-magenta/25' : 'text-gray-400 hover:text-white'}`}
                  title="Keep the player front and center"
                >
                  Focus
                </button>
                <button
                  type="button"
                  onClick={() => handlePlayerLayoutChange('workspace')}
                  aria-pressed={playerLayout === 'workspace'}
                  className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition sm:text-xs ${playerLayout === 'workspace' ? 'bg-magenta text-white shadow-md shadow-magenta/25' : 'text-gray-400 hover:text-white'}`}
                  title="Show episodes and related titles around the player"
                >
                  Workspace
                </button>
              </div>
              <button
                onClick={handleToggleFullscreen}
                aria-label="Enter full screen"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 border border-magenta/40 text-magenta hover:bg-magenta hover:text-white transition"
                title="Full Screen Mode"
              >
                Full Screen ⛶
              </button>
              {!showWorkspace && (
                <button
                  onClick={() => setIsTheater(!isTheater)}
                  aria-label={isTheater ? 'Use normal view' : 'Use theater mode'}
                  className="hidden sm:block px-3 py-1.5 rounded-lg text-xs font-semibold bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta transition"
                >
                  {isTheater ? 'Normal View' : 'Theater Mode'}
                </button>
              )}
              <button
                onClick={onClose}
                aria-label="Close Player"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
                title="Close Player"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {playbackBlocked && (
          <div role="status" className="border-b border-yellow-400/20 bg-yellow-400/[0.08] px-4 py-2 text-xs text-yellow-100 sm:px-6">
            <span className="font-bold">New playback selections are temporarily unavailable.</span>{' '}
            {playbackBlockMessage} The current stream, if already advancing, may continue.
          </div>
        )}

        {isDubPending && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 sm:px-6"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300">
                🎙️
              </span>
              <span>
                <strong className="font-semibold text-amber-100">English Dub not yet released:</strong>{' '}
                Episode {episodeNumber} is airing weekly in Japan. Playing Japanese audio with English subtitles.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsSubtitleSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/30 transition"
            >
              <span>💬</span> Subtitle Settings
            </button>
          </div>
        )}

        <div className={`flex min-h-0 flex-1 ${showWorkspace
          ? 'flex-col overflow-y-auto lg:grid lg:grid-cols-[minmax(190px,220px)_minmax(0,1fr)_minmax(220px,280px)] lg:overflow-hidden'
          : 'flex-col'
        }`}>
          {showWorkspace && (
            <aside
              aria-label="Episode list"
              className="order-2 flex min-h-0 flex-col border-b border-border bg-[#0b0714]/90 px-3 py-3 lg:order-1 lg:col-start-1 lg:border-b-0 lg:border-r lg:px-3 lg:py-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan">Watch queue</p>
                  <h3 className="mt-1 font-display text-base font-bold text-white">{isSeries ? 'Episodes' : 'About this movie'}</h3>
                </div>
                {isSeries && (
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-mono text-gray-400">
                    {workspaceSeason?.episodes.length || 0} eps
                  </span>
                )}
              </div>

              {isSeries ? (
                <>
                  {(item.seasons?.length || 0) > 1 && (
                    <label className="mt-3 flex items-center gap-2 text-[10px] font-mono text-gray-400">
                      <span className="shrink-0">Season</span>
                      <select
                        value={railSeasonNumber}
                        onChange={event => setWorkspaceSeasonNumber(Number(event.target.value))}
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-panel px-2 py-1.5 text-[11px] font-semibold text-gray-200 outline-none transition focus:border-magenta"
                        aria-label="Choose season"
                      >
                        {item.seasons?.map(season => (
                          <option key={season.seasonNumber} value={season.seasonNumber}>{season.title}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="mt-3 min-h-0 max-h-60 space-y-1 overflow-y-auto pr-1 lg:max-h-none lg:flex-1">
                    {workspaceSeason?.episodes.map(ep => {
                      const isActive = railSeasonNumber === seasonNumber && ep.episodeNumber === episodeNumber;
                      const isAvailable = ep.playbackAvailable !== false;
                      const isWatched = watchedKeys.has(`${item.id}:s${railSeasonNumber}e${ep.episodeNumber}`);
                      const isEpSubOnly = Boolean(ep.verifiedAudio && ep.verifiedAudio.length === 1 && ep.verifiedAudio[0] === 'sub');
                      const isEpDubReady = Boolean(ep.verifiedAudio && ep.verifiedAudio.includes('dub'));
                      const epAudioTag = isEpSubOnly
                        ? ' · Sub (Dub airing weekly)'
                        : isEpDubReady
                        ? ' · Dub & Sub'
                        : '';
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          disabled={!isAvailable || !onSelectEpisode || playbackBlocked}
                          onClick={() => onSelectEpisode?.(railSeasonNumber, ep.episodeNumber, ep)}
                          aria-current={isActive ? 'true' : undefined}
                          title={!isAvailable ? 'No verified playback route' : playbackBlocked ? playbackBlockMessage : ep.title}
                          className={`group flex w-full items-center gap-2 rounded-lg border px-2 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            isActive
                              ? 'border-magenta/70 bg-magenta/20 text-white shadow-sm shadow-magenta/20'
                              : isWatched
                              ? 'border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-100 hover:border-emerald-400/50'
                              : isEpSubOnly
                              ? 'border-amber-400/20 bg-amber-500/[0.04] text-amber-200/90 hover:border-amber-400/50'
                              : 'border-white/[0.06] bg-white/[0.025] text-gray-400 hover:border-magenta/40 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold ${
                            isActive ? 'bg-magenta text-white' : isWatched ? 'bg-emerald-500/20 text-emerald-300' : isEpSubOnly ? 'bg-amber-500/20 text-amber-300' : 'bg-white/[0.08] text-gray-400 group-hover:text-white'
                          }`}>
                            {ep.episodeNumber}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-semibold">{ep.title || `Episode ${ep.episodeNumber}`}</span>
                            <span className={`mt-0.5 block text-[9px] font-mono ${isWatched ? 'text-emerald-300' : isEpSubOnly ? 'text-amber-300/90' : isAvailable ? 'text-gray-500' : 'text-red-300'}`}>
                              S{railSeasonNumber} E{ep.episodeNumber}{epAudioTag} · {isWatched ? 'Watched' : isAvailable ? 'Ready' : 'Unavailable'}
                            </span>
                          </span>
                          <span className={`shrink-0 text-xs ${isActive ? 'text-magenta' : isWatched ? 'text-emerald-300' : isEpSubOnly ? 'text-amber-300' : 'text-gray-600 group-hover:text-gray-300'}`}>
                            {isWatched ? '✓' : '▶'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="mt-4 min-h-0 overflow-y-auto lg:flex-1">
                  <div className="flex items-center gap-3">
                    <img src={item.poster} alt="" className="h-16 w-11 rounded-lg object-cover" referrerPolicy="no-referrer" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">{item.title}</p>
                      <p className="mt-1 text-[10px] font-mono text-gray-400">{item.year} · {item.rating ? `★ ${item.rating}` : item.kind}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-xs leading-relaxed text-gray-400">{item.synopsis}</p>
                </div>
              )}
            </aside>
          )}

          <div className={`order-1 flex min-h-0 min-w-0 flex-1 flex-col ${showWorkspace ? 'min-h-[min(48vh,560px)] lg:order-2 lg:col-start-2 lg:min-h-0' : ''}`}>
            {/* Video Container */}
            <div className="relative min-h-0 flex-1 bg-black overflow-hidden group">
          {/* Playback Loading Banner Overlay */}
          {isLoading && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 space-y-3 p-4 text-center">
              <div className="w-10 h-10 border-4 border-magenta border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-display text-gray-200">
                Connecting to <span className="text-magenta font-semibold">{activeServer.name}</span>...
              </p>
              {hasTimeout && (
                <div className="mt-2 flex flex-col items-center space-y-2 animate-fade-in">
                  <p className="text-xs text-yellow-400">Stream taking longer than usual?</p>
                  {availableServers.length > 1 && visibleServers.some(server => server.id !== activeServer.id) && (() => {
                    const nextServer = availableServers.find(server =>
                      server.id !== activeServer.id && !failedServerIds.includes(server.id)
                    );
                    return (
                      <button
                        onClick={handleNextServer}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-magenta text-white shadow-lg shadow-magenta/40 hover:brightness-110 transition"
                      >
                        Switch to {nextServer?.name || 'Next Server'} ▶
                      </button>
                    );
                  })()}
                  {(availableServers.length === 1 || !visibleServers.some(server => server.id !== activeServer.id)) && (
                    <button
                      onClick={handleReconnect}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-magenta text-white shadow-lg shadow-magenta/40 hover:brightness-110 transition"
                    >
                      Reconnect
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {directPlayback ? (
            <DirectVideoPlayer
              ref={directVideoPlayerRef}
              key={activeServer.id + ':' + directPlayback.url + ':' + reloadNonce}
              playback={directPlayback}
              subtitlePreferences={subtitlePreferences}
              onVisualReady={() => setIsLoading(false)}
              onPlaybackEvidence={(durationSeconds) => {
                recordCurrentPlaybackEvidence('ready', directPlayback.provider, durationSeconds);
              }}
              onReady={() => {
                recordDirectPlaybackOutcome(directPlayback, true);
                setIsLoading(false);
              }}
              onError={handleDirectPlaybackFailure}
              onNeedUserGesture={() => setIsLoading(false)}
              onAudioAutoplayBlocked={() => setAudioNeedsGesture(true)}
              onAudioEnabled={() => setAudioNeedsGesture(false)}
              minimumDurationSeconds={minimumPlayableDurationSeconds}
              openingBumperSkipSeconds={openingBumperSkipSeconds}
              resumeSeconds={lastPosition.current}
              onProgress={handleProgress}
              onEnded={isMarkedWatched ? undefined : onToggleWatched}
              initialVolume={playbackPreferences.volume}
              initialMuted={playbackPreferences.muted}
              onVolumeChange={handlePlaybackVolumeChange}
            />
          ) : directRoute ? (
            <div className="flex h-full items-center justify-center bg-black p-6 text-center">
              <div className="max-w-md space-y-3">
                <p className="text-sm font-bold text-yellow-300">
                  {directPlaybackError || 'Resolving a popup-free English stream...'}
                </p>
                {directPlaybackError && (
                  <>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {availableServers.length > 1 && visibleServers.some(server => server.id !== activeServer.id) && (() => {
                        const nextServer = availableServers.find(server =>
                          server.id !== activeServer.id && !failedServerIds.includes(server.id)
                        );
                        return (
                          <button
                            type="button"
                            onClick={handleNextServer}
                            className="rounded-xl bg-magenta px-4 py-2 text-xs font-bold text-white transition hover:brightness-110"
                          >
                            Switch to {nextServer?.name || 'next route'} ▶
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={handleReconnect}
                        className="rounded-xl border border-border bg-panel px-4 py-2 text-xs font-bold text-gray-200 transition hover:border-magenta/50 hover:text-white"
                      >
                        Retry direct playback
                      </button>
                    </div>
                    <PlaybackDiagnosticsPanel />
                  </>
                )}
              </div>
            </div>
          ) : isNativeFileRoute ? (
            <DirectVideoPlayer
              ref={directVideoPlayerRef}
              key={activeServer.id + ':' + effectiveEmbedUrl + ':' + reloadNonce + ':' + seasonNumber + ':' + episodeNumber}
              playback={{
                url: effectiveEmbedUrl,
                type: item.localFileExtension === 'm3u8' ? 'hls' : 'mp4',
                label: item.localFileId ? `Local ${item.localFileExtension?.toUpperCase() || 'media'}` : 'Native MP4',
                language: 'English',
                provider: activeServer.id,
              }}
              subtitlePreferences={subtitlePreferences}
              onVisualReady={() => setIsLoading(false)}
              onPlaybackEvidence={(durationSeconds) => {
                recordCurrentPlaybackEvidence('ready', activeServer.id, durationSeconds);
              }}
              onReady={() => setIsLoading(false)}
              onError={(reason) => {
                recordCurrentPlaybackEvidence('failed', activeServer.id, undefined, reason);
                const movedToNextServer = markActiveServerFailed(false);
                if (!movedToNextServer) {
                  setDirectPlaybackError(reason || 'The native media failed before the title became ready.');
                  setIsLoading(false);
                  setHasTimeout(false);
                }
              }}
              onNeedUserGesture={() => setIsLoading(false)}
              onAudioAutoplayBlocked={() => setAudioNeedsGesture(true)}
              onAudioEnabled={() => setAudioNeedsGesture(false)}
              minimumDurationSeconds={minimumPlayableDurationSeconds}
              openingBumperSkipSeconds={openingBumperSkipSeconds}
              resumeSeconds={lastPosition.current}
              onProgress={handleProgress}
              onEnded={isMarkedWatched ? undefined : onToggleWatched}
              initialVolume={playbackPreferences.volume}
              initialMuted={playbackPreferences.muted}
              onVolumeChange={handlePlaybackVolumeChange}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-black p-6 text-center">
              <div className="max-w-md space-y-3">
                <p className="text-sm font-bold text-yellow-300">
                  {directPlaybackError || 'No approved native media route is available for this title.'}
                </p>
                <p className="text-xs leading-relaxed text-gray-400">
                  The player will stay closed instead of loading an unverified provider page or unrelated media.
                </p>
                <button
                  type="button"
                  onClick={handleReconnect}
                  className="rounded-xl bg-magenta px-4 py-2 text-xs font-bold text-white transition hover:brightness-110"
                >
                  Retry verified playback
                </button>
              </div>
            </div>
          )}

          {/* Fullscreen Overlay Controls */}
          {isFullscreen && (
            <>
              <button
                type="button"
                onClick={() => setIsSubtitleSettingsOpen(true)}
                className="absolute top-4 left-4 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-xs font-semibold text-gray-300 opacity-25 hover:opacity-100 hover:bg-black/90 hover:text-white transition-all duration-300 shadow-xl"
                title="Subtitle Settings"
              >
                💬 Subtitles
              </button>

              <button
                onClick={handleToggleFullscreen}
                className="absolute top-4 right-4 z-30 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-xs font-semibold text-gray-300 opacity-25 hover:opacity-100 hover:bg-black/90 hover:text-white transition-all duration-300 shadow-xl"
                title="Exit Full Screen"
              >
                Exit Fullscreen ✕
              </button>

              {item.kind !== 'Movie' && (
                <div className="absolute bottom-6 right-6 z-30 flex items-center space-x-2 p-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 opacity-25 hover:opacity-100 transition-all duration-300 shadow-xl">
                  {onPrevEpisode && (
                    <button
                      disabled={playbackBlocked}
                      onClick={onPrevEpisode}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-200 hover:bg-white/10 hover:text-white transition disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ⏮ Prev
                    </button>
                  )}
                  {onNextEpisode && (
                    <button
                      disabled={playbackBlocked}
                      onClick={onNextEpisode}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/60 text-white hover:bg-magenta transition disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Next ▶|
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Player Bottom Toolbar */}
        {!isFullscreen && (
          <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3 border-t border-border bg-panel/90 gap-3">
            {/* Server Mirror Tabs */}
            <div className="flex items-center space-x-2 overflow-x-auto max-w-full pb-1 sm:pb-0">
              <span className="text-xs text-gray-400 font-medium shrink-0">Server:</span>
              {visibleServers.map(server => {
                const isBlueVod = server.id.includes('bluevod') || server.id === 'vidnest-movie-lamda';
                return (
                  <button
                    key={server.id}
                    aria-pressed={activeServer.id === server.id}
                    title={isBlueVod
                      ? 'Blue VOD APK equivalent — clean 1080p Web-DL stream; automatic last resort for verified English-compatible movie and TV media'
                      : server.name}
                    onClick={() => {
                      if (activeServer.id !== server.id) {
                        setActiveServer(server);
                        setIsLoading(true);
                        setHasTimeout(false);
                      } else {
                        // A repeated click is an explicit retry for the
                        // selected route. This is useful after a transient
                        // decoder/autoplay failure without changing provider
                        // order or bypassing identity checks.
                        handleReconnect();
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                      activeServer.id === server.id
                        ? 'bg-magenta text-white shadow-md shadow-magenta/30'
                        : isBlueVod
                        ? 'bg-panel border border-cyan/40 text-cyan-200 hover:text-white hover:border-cyan shadow-sm shadow-cyan/10'
                        : 'bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta/40'
                    }`}
                  >
                    {server.name}
                  </button>
                );
              })}
              {visibleServers.length === 0 && (
                <span className="text-xs text-yellow-300">No route left this session</span>
              )}
              <span className="text-[10px] font-mono text-gray-500 shrink-0 border-l border-border pl-2" title="The provider frame owns its own caption control; the app does not turn captions on automatically.">
                {activeServer.audio === 'sub'
                  ? 'Japanese audio · CC available'
                  : activeServer.audio === 'original'
                  ? activeServer.automaticFallbackFrom?.includes('dub')
                    ? 'English-compatible original audio · captions off'
                    : 'Original audio · captions off'
                  : 'English audio · CC off by default'}
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-2.5 py-1.5">
              <label htmlFor="viewmaxxing-player-volume" className="text-[10px] font-mono text-gray-400 whitespace-nowrap">
                Start volume {Math.round(playbackPreferences.volume * 100)}%
              </label>
              <input
                id="viewmaxxing-player-volume"
                type="range"
                min="0"
                max="100"
                step="5"
                value={Math.round(playbackPreferences.volume * 100)}
                onChange={(event) => handlePlaybackVolumeChange(Number(event.target.value) / 100, playbackPreferences.muted)}
                aria-label="Default native playback volume"
                className="h-1.5 w-20 cursor-pointer accent-cyan"
              />
              <button
                type="button"
                onClick={handleToolbarSoundToggle}
                className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-bold text-gray-300 hover:border-cyan/50 hover:text-white"
                aria-pressed={playbackPreferences.muted}
              >
                {playbackPreferences.muted ? 'Muted' : audioNeedsGesture ? 'Enable sound' : 'Sound on'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsSubtitleSettingsOpen(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                subtitlePreferences.enabled
                  ? 'bg-panel border-magenta/40 text-gray-200 hover:text-white hover:border-magenta shadow-sm shadow-magenta/10'
                  : 'bg-panel border-border text-gray-400 hover:text-white'
              }`}
              title="Customize Subtitles & Captions"
              aria-label="Customize Subtitles"
            >
              <span className="text-magenta">💬</span>
              <span>Subtitles</span>
              <span className={`h-1.5 w-1.5 rounded-full ${subtitlePreferences.enabled ? 'bg-magenta' : 'bg-gray-500'}`} />
            </button>

            {/* Episode Navigation Buttons */}
            <div className="flex items-center space-x-2 shrink-0 ml-auto sm:ml-0">
              {onToggleWatched && (
                <button
                  type="button"
                  onClick={onToggleWatched}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${isMarkedWatched ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300' : 'bg-panel border-border text-gray-300 hover:text-white hover:border-emerald-400/50'}`}
                  title="Save watched state on this device"
                >
                  {isMarkedWatched ? '✓ Watched' : 'Mark watched'}
                </button>
              )}
              {isSeries && (
                <>
                <button
                  disabled={!onPrevEpisode || playbackBlocked}
                  onClick={onPrevEpisode}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta/40 disabled:opacity-40 disabled:hover:border-border transition"
                >
                  ⏮ Prev
                </button>
                <button
                  disabled={!onNextEpisode || playbackBlocked}
                  onClick={onNextEpisode}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 border border-magenta/40 text-magenta hover:bg-magenta hover:text-white disabled:opacity-40 transition"
                >
                  Next ▶|
                </button>
                </>
              )}
            </div>
          </div>
        )}
          </div>

          {showWorkspace && (
            <aside
              aria-label="Related titles"
              className="order-3 flex min-h-0 flex-col border-t border-border bg-[#0b0714]/90 px-3 py-3 lg:col-start-3 lg:border-l lg:border-t-0 lg:px-4 lg:py-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-magenta">Keep watching</p>
                  <h3 className="mt-1 font-display text-base font-bold text-white">Related</h3>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-mono text-gray-500">
                  {relatedSuggestions.length}
                </span>
              </div>
              <div className="mt-3 grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:flex lg:max-h-none lg:flex-1 lg:flex-col">
                {relatedSuggestions.map(candidate => (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => onPlayRelated?.(candidate)}
                    disabled={!onPlayRelated || playbackBlocked}
                    className="group flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-2 text-left transition hover:border-magenta/50 hover:bg-white/[0.06] disabled:cursor-default"
                    title={playbackBlocked ? playbackBlockMessage : `Play ${candidate.title}`}
                  >
                    <img
                      src={candidate.poster}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-14 w-10 shrink-0 rounded-lg object-cover transition group-hover:scale-[1.03]"
                      onError={event => { event.currentTarget.style.visibility = 'hidden'; }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-gray-200 group-hover:text-white">{candidate.title}</span>
                      <span className="mt-1 block truncate text-[10px] font-mono text-gray-500">
                        {candidate.kind} · {candidate.year}{candidate.rating ? ` · ★ ${candidate.rating}` : ''}
                      </span>
                    </span>
                  </button>
                ))}
                {relatedSuggestions.length === 0 && (
                  <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs leading-relaxed text-gray-500">
                    More titles will appear here as the catalog finds a closer match.
                  </p>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      <SubtitleSettingsModal
        isOpen={isSubtitleSettingsOpen}
        onClose={() => setIsSubtitleSettingsOpen(false)}
        preferences={subtitlePreferences}
        onChange={handleSubtitlePreferencesChange}
      />
    </div>
  );
};
