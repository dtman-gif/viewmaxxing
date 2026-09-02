import React, { useState, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import { MediaItem, StreamServer, Episode } from '../types/media';
import { getServersForItem } from '../services/mediaService';
import {
  DirectPlayback,
  isDirectVidNestRoute,
  recordDirectPlaybackOutcome,
  resolveDirectVidNestPlayback,
} from '../services/directPlaybackService';
import {
  PlaybackPreferences,
  readPlaybackPreferences,
  subscribePlaybackPreferences,
  writePlaybackPreferences,
} from '../services/playbackPreferences';

interface DirectVideoPlayerProps {
  playback: DirectPlayback;
  onReady: () => void;
  onError: () => void;
  onEnded?: () => void;
  initialVolume: number;
  initialMuted: boolean;
  onVolumeChange: (volume: number, muted: boolean) => void;
}

const DirectVideoPlayer: React.FC<DirectVideoPlayerProps> = ({
  playback,
  onReady,
  onError,
  onEnded,
  initialVolume,
  initialMuted,
  onVolumeChange,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const onVolumeChangeRef = useRef(onVolumeChange);
  const initialVolumeRef = useRef(initialVolume);
  const initialMutedRef = useRef(initialMuted);
  const readyReportedRef = useRef(false);

  useEffect(() => {
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
    onVolumeChangeRef.current = onVolumeChange;
    initialVolumeRef.current = initialVolume;
    initialMutedRef.current = initialMuted;
  }, [initialMuted, initialVolume, onError, onReady, onVolumeChange]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = initialVolume;
    video.muted = initialMuted;
  }, [initialMuted, initialVolume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let hls: Hls | null = null;
    const reportReady = () => {
      if (readyReportedRef.current) return;
      readyReportedRef.current = true;
      onReadyRef.current();
    };
    const handleCanPlay = reportReady;
    const handleError = () => onErrorRef.current();
    const disableCaptions = () => {
      Array.from(video.textTracks).forEach(track => {
        track.mode = 'disabled';
      });
    };
    const applyVolume = () => {
      video.volume = initialVolumeRef.current;
      video.muted = initialMutedRef.current;
    };
    const handleVolumeChange = () => {
      onVolumeChangeRef.current(video.volume, video.muted);
    };
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('error', handleError);
    video.addEventListener('loadedmetadata', disableCaptions);
    video.addEventListener('loadedmetadata', applyVolume);
    video.addEventListener('volumechange', handleVolumeChange);

    if (playback.type === 'hls' && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) onErrorRef.current();
      });
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        hls?.loadSource(playback.url);
      });
      hls.attachMedia(video);
    } else {
      video.src = playback.url;
      video.load();
    }

    const playTimer = window.setTimeout(() => {
      video.play().catch(() => {
        // Browsers may require the user's first click before autoplay. The
        // native controls remain available and the provider page is avoided.
      });
    }, 150);

    return () => {
      window.clearTimeout(playTimer);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('error', handleError);
      video.removeEventListener('loadedmetadata', disableCaptions);
      video.removeEventListener('loadedmetadata', applyVolume);
      video.removeEventListener('volumechange', handleVolumeChange);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [playback.url, playback.type]);

  return (
    <video
      ref={videoRef}
      controls
      autoPlay
      playsInline
      onPlay={() => {
        if (readyReportedRef.current) return;
        readyReportedRef.current = true;
        onReady();
      }}
      onEnded={onEnded}
      className="w-full h-full object-contain bg-black"
    >
      {playback.subtitles?.map((subtitle, index) => (
        <track
          key={`${subtitle.url}:${index}`}
          kind="subtitles"
          src={subtitle.url}
          srcLang={subtitle.language}
          label={subtitle.label}
        />
      ))}
    </video>
  );
};

interface VideoPlayerModalProps {
  item: MediaItem;
  seasonNumber?: number;
  episodeNumber?: number;
  episode?: Episode;
  onClose: () => void;
  isMarkedWatched?: boolean;
  onToggleWatched?: () => void;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  seasonNumber = 1,
  episodeNumber = 1,
  episode,
  onClose,
  isMarkedWatched = false,
  onToggleWatched,
  onPrevEpisode,
  onNextEpisode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const availableServers = getServersForItem(item, seasonNumber, episodeNumber);
  const [activeServer, setActiveServer] = useState<StreamServer | null>(availableServers[0] ?? null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasTimeout, setHasTimeout] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [failedServerIds, setFailedServerIds] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [playbackPreferences, setPlaybackPreferences] = useState<PlaybackPreferences>(() => readPlaybackPreferences());

  const isSeries = item.kind !== 'Movie' && !!(item.seasons && item.seasons.length > 0);
  const currentSeason = isSeries ? item.seasons?.find(s => s.seasonNumber === seasonNumber) : undefined;
  const currentEpisode = isSeries
    ? episode || currentSeason?.episodes?.find(e => e.episodeNumber === episodeNumber)
    : undefined;
  const episodeTitle = currentEpisode?.title || `Episode ${episodeNumber}`;
  const playbackSubtitle = item.kind === 'Movie'
    ? `Movie (${item.year})`
    : isSeries
    ? `Season ${seasonNumber} · Episode ${episodeNumber} · ${episodeTitle}`
    : `Anime special (${item.year})`;

  useEffect(() => {
    setActiveServer(availableServers[0] ?? null);
    setIsLoading(true);
    setHasTimeout(false);
    setFailedServerIds([]);
  }, [item.id, seasonNumber, episodeNumber]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isLoading) {
        setHasTimeout(true);
      }
    }, 15000);

    return () => clearTimeout(timer);
  }, [activeServer?.id, item.id, seasonNumber, episodeNumber, reloadNonce, isLoading]);

  useEffect(() => subscribePlaybackPreferences(setPlaybackPreferences), []);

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
    setIsLoading(true);
    setHasTimeout(false);
    setReloadNonce(value => value + 1);
  };

  const markActiveServerFailed = () => {
    if (!activeServer) return;
    setFailedServerIds(previous => previous.includes(activeServer.id)
      ? previous
      : [...previous, activeServer.id]
    );
    setIsLoading(true);
    setHasTimeout(true);
  };

  const handlePlaybackVolumeChange = (volume: number, muted: boolean) => {
    if (Math.abs(playbackPreferences.volume - volume) < 0.001 && playbackPreferences.muted === muted) return;
    const next = { volume, muted };
    setPlaybackPreferences(next);
    writePlaybackPreferences(next);
  };

  const applyNativeVideoPreferences = (video: HTMLVideoElement) => {
    video.volume = playbackPreferences.volume;
    video.muted = playbackPreferences.muted;
  };

  const embedUrl = activeServer?.getEmbedUrl(item, seasonNumber, episodeNumber) || '';
  const directRoute = isDirectVidNestRoute(embedUrl);
  const [directPlayback, setDirectPlayback] = useState<DirectPlayback | null>(null);
  const [directPlaybackError, setDirectPlaybackError] = useState<string | null>(null);
  const visibleServers = availableServers.filter(server => !failedServerIds.includes(server.id));

  useEffect(() => {
    let cancelled = false;
    setDirectPlayback(null);
    setDirectPlaybackError(null);

    if (!directRoute) return () => { cancelled = true; };

    setIsLoading(true);
    resolveDirectVidNestPlayback(embedUrl)
      .then(playback => {
        if (cancelled) return;
        if (!playback) {
          setDirectPlaybackError('No popup-safe English stream was returned by this route.');
          markActiveServerFailed();
          setIsLoading(false);
          return;
        }
        setDirectPlayback(playback);
        setIsLoading(true);
      })
      .catch(error => {
        if (cancelled) return;
        setDirectPlaybackError(error instanceof Error ? error.message : 'Direct playback could not be resolved.');
        markActiveServerFailed();
        setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [directRoute, embedUrl, reloadNonce]);

  if (!activeServer || !embedUrl) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
        <div className="w-full max-w-md rounded-2xl border border-yellow-500/30 bg-panel p-6 text-center shadow-2xl">
          <p className="text-sm font-bold text-yellow-300">No verified playback route is available for this episode.</p>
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
        className={`w-full flex flex-col bg-panel rounded-2xl border border-magenta/30 shadow-2xl overflow-hidden transition-all duration-300 ${
          isFullscreen
            ? 'w-screen h-screen rounded-none border-none p-0 bg-black'
            : isTheater
            ? 'max-w-7xl h-[92vh]'
            : 'max-w-5xl h-[85vh]'
        }`}
      >
        {/* Header Bar (Hidden in Fullscreen mode) */}
        {!isFullscreen && (
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-border bg-panel/80">
            <div className="flex items-center space-x-3 overflow-hidden">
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
            <div className="flex items-center space-x-2">
              <button
                onClick={handleToggleFullscreen}
                aria-label="Enter full screen"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 border border-magenta/40 text-magenta hover:bg-magenta hover:text-white transition"
                title="Full Screen Mode"
              >
                Full Screen ⛶
              </button>
              <button
                onClick={() => setIsTheater(!isTheater)}
                aria-label={isTheater ? 'Use normal view' : 'Use theater mode'}
                className="hidden sm:block px-3 py-1.5 rounded-lg text-xs font-semibold bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta transition"
              >
                {isTheater ? 'Normal View' : 'Theater Mode'}
              </button>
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

        {/* Video Iframe Container */}
        <div className="relative flex-1 bg-black overflow-hidden group">
          {/* Iframe Loading Banner Overlay */}
          {isLoading && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 space-y-3 p-4 text-center">
              <div className="w-10 h-10 border-4 border-magenta border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-display text-gray-200">
                Connecting to <span className="text-magenta font-semibold">{activeServer.name}</span>...
              </p>
              {hasTimeout && (
                <div className="mt-2 flex flex-col items-center space-y-2 animate-fade-in">
                  <p className="text-xs text-yellow-400">Stream taking longer than usual?</p>
                  {availableServers.length > 1 && visibleServers.some(server => server.id !== activeServer.id) && (
                    <button
                      onClick={handleNextServer}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-magenta text-white shadow-lg shadow-magenta/40 hover:brightness-110 transition"
                    >
                      Switch to Next Server ▶
                    </button>
                  )}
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
              key={`${activeServer.id}:${directPlayback.url}:${reloadNonce}`}
              playback={directPlayback}
              onReady={() => {
                recordDirectPlaybackOutcome(directPlayback, true);
                setIsLoading(false);
              }}
              onError={() => {
                recordDirectPlaybackOutcome(directPlayback, false);
                setDirectPlayback(null);
                setDirectPlaybackError('The direct stream failed before playback could start.');
                setIsLoading(false);
                markActiveServerFailed();
              }}
              onEnded={onToggleWatched}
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
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {availableServers.length > 1 && visibleServers.some(server => server.id !== activeServer.id) && (
                      <button
                        type="button"
                        onClick={handleNextServer}
                        className="rounded-xl bg-magenta px-4 py-2 text-xs font-bold text-white transition hover:brightness-110"
                      >
                        Try next verified audio route
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleReconnect}
                      className="rounded-xl border border-border bg-panel px-4 py-2 text-xs font-bold text-gray-200 transition hover:border-magenta/50 hover:text-white"
                    >
                      Retry direct playback
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : embedUrl.endsWith('.mp4') || embedUrl.includes('.archive.org/') || embedUrl.includes('/download/') ? (
            <video
              key={`${activeServer.id}:${embedUrl}:${reloadNonce}:${seasonNumber}:${episodeNumber}`}
              src={embedUrl}
              controls
              autoPlay
              ref={(video) => {
                if (video) applyNativeVideoPreferences(video);
              }}
              onCanPlay={() => setIsLoading(false)}
              onLoadedData={(event) => {
                applyNativeVideoPreferences(event.currentTarget);
                setIsLoading(false);
              }}
              onPlay={() => setIsLoading(false)}
              onVolumeChange={(event) => handlePlaybackVolumeChange(event.currentTarget.volume, event.currentTarget.muted)}
              onEnded={() => onToggleWatched?.()}
              onError={markActiveServerFailed}
              onLoadStart={() => setIsLoading(true)}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <iframe
              key={`${activeServer.id}:${embedUrl}:${reloadNonce}`}
              src={embedUrl}
              title={`${item.title} Player`}
              onLoad={() => setIsLoading(false)}
              onError={markActiveServerFailed}
              loading="eager"
              className="w-full h-full border-0"
              allowFullScreen
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="origin"
            />
          )}

          {/* Fullscreen Overlay Controls */}
          {isFullscreen && (
            <>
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
                      onClick={onPrevEpisode}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-200 hover:bg-white/10 hover:text-white transition"
                    >
                      ⏮ Prev
                    </button>
                  )}
                  {onNextEpisode && (
                    <button
                      onClick={onNextEpisode}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/60 text-white hover:bg-magenta transition"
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
              {visibleServers.map(server => (
                <button
                  key={server.id}
                  aria-pressed={activeServer.id === server.id}
                  onClick={() => {
                    if (activeServer.id !== server.id) {
                      setActiveServer(server);
                      setIsLoading(true);
                      setHasTimeout(false);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                    activeServer.id === server.id
                      ? 'bg-magenta text-white shadow-md shadow-magenta/30'
                      : 'bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta/40'
                  }`}
                >
                  {server.name}
                </button>
              ))}
              {visibleServers.length === 0 && (
                <span className="text-xs text-yellow-300">No route left this session</span>
              )}
              <span className="text-[10px] font-mono text-gray-500 shrink-0 border-l border-border pl-2" title="The provider frame owns its own caption control; the app does not turn captions on automatically.">
                {activeServer.audio === 'sub'
                  ? 'Japanese audio · CC available'
                  : activeServer.audio === 'original'
                  ? 'English original audio · captions off'
                  : activeServer.id === 'vidnest-standard'
                  ? 'Original audio · captions off'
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
                onClick={() => handlePlaybackVolumeChange(playbackPreferences.volume, !playbackPreferences.muted)}
                className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-bold text-gray-300 hover:border-cyan/50 hover:text-white"
                aria-pressed={playbackPreferences.muted}
              >
                {playbackPreferences.muted ? 'Muted' : 'Sound on'}
              </button>
            </div>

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
                  disabled={!onPrevEpisode}
                  onClick={onPrevEpisode}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta/40 disabled:opacity-40 disabled:hover:border-border transition"
                >
                  ⏮ Prev
                </button>
                <button
                  disabled={!onNextEpisode}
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
    </div>
  );
};
