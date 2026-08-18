import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MediaItem, StreamServer } from '../types/media';
import { getServersForItem } from '../services/mediaService';

interface VideoPlayerModalProps {
  item: MediaItem;
  seasonNumber?: number;
  episodeNumber?: number;
  episode?: any;
  onClose: () => void;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  seasonNumber = 1,
  episodeNumber = 1,
  onClose,
  onPrevEpisode,
  onNextEpisode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const availableServers = getServersForItem(item, seasonNumber, episodeNumber);
  const [activeServer, setActiveServer] = useState<StreamServer>(availableServers[0]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasTimeout, setHasTimeout] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [clickShieldActive, setClickShieldActive] = useState(true);

  const isSeries = item.kind !== 'Movie' && !!(item.seasons && item.seasons.length > 0);
  const currentSeason = isSeries ? item.seasons?.find(s => s.seasonNumber === seasonNumber) : undefined;
  const currentEpisode = isSeries ? currentSeason?.episodes?.find(e => e.episodeNumber === episodeNumber) : undefined;
  const episodeTitle = currentEpisode?.title || `Episode ${episodeNumber}`;

  useEffect(() => {
    setActiveServer(availableServers[0]);
    setIsLoading(true);
    setHasTimeout(false);
    setClickShieldActive(true);
  }, [item.id, seasonNumber, episodeNumber]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isLoading) {
        setHasTimeout(true);
      }
    }, 15000);

    return () => clearTimeout(timer);
  }, [activeServer.id, item.id, seasonNumber, episodeNumber, reloadNonce, isLoading]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Enhanced Anti-Ad Guard: Override window.open to instantly close any popups,
  // block _blank anchors, and refocus the main window if focus is stolen.
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function(...args: Parameters<typeof window.open>) {
      console.warn('[Anti-Ad Guard] Blocked popup attempt:', args[0]);
      // If a popup somehow gets created, close it immediately
      const popup = originalOpen.apply(window, args);
      if (popup) {
        try { popup.close(); } catch (_) { /* cross-origin, ignore */ }
      }
      return null;
    };

    // If the iframe steals focus (ad redirect), yank it back
    const handleBlur = () => {
      setTimeout(() => {
        window.focus();
      }, 0);
    };

    // Block any _blank anchor clicks in the parent document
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

    // Block beforeunload navigation attempts from ads
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Only block if it looks like an ad redirect (not user-initiated)
      if (document.activeElement?.tagName === 'IFRAME') {
        e.preventDefault();
      }
    };

    window.addEventListener('blur', handleBlur);
    document.addEventListener('click', handleClickCapture, true);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.open = originalOpen;
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('click', handleClickCapture, true);
      window.removeEventListener('beforeunload', handleBeforeUnload);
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
    const currentIndex = availableServers.findIndex(s => s.id === activeServer.id);
    const nextIndex = (currentIndex + 1) % availableServers.length;
    setActiveServer(availableServers[nextIndex]);
    setIsLoading(true);
    setHasTimeout(false);
    setClickShieldActive(true);
  };

  const handleReconnect = () => {
    setIsLoading(true);
    setHasTimeout(false);
    setClickShieldActive(true);
    setReloadNonce(value => value + 1);
  };

  // Click shield handler: absorb the first click (the ad trigger), then disappear
  const handleShieldClick = useCallback(() => {
    setClickShieldActive(false);
  }, []);

  const embedUrl = activeServer.getEmbedUrl(item, seasonNumber, episodeNumber);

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
                  {item.kind === 'Movie'
                    ? `Movie (${item.year})`
                    : `Season ${seasonNumber} · Episode ${episodeNumber} · ${episodeTitle}`}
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
                  {availableServers.length > 1 && (
                    <button
                      onClick={handleNextServer}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-magenta text-white shadow-lg shadow-magenta/40 hover:brightness-110 transition"
                    >
                      Switch to Next Server ▶
                    </button>
                  )}
                  {availableServers.length === 1 && (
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

          {embedUrl.endsWith('.mp4') || embedUrl.includes('.archive.org/') || embedUrl.includes('/download/') ? (
            <video
              key={`${activeServer.id}:${embedUrl}:${reloadNonce}:${seasonNumber}:${episodeNumber}`}
              src={embedUrl}
              controls
              autoPlay
              onCanPlay={() => setIsLoading(false)}
              onLoadedData={() => setIsLoading(false)}
              onPlay={() => setIsLoading(false)}
              onLoadStart={() => {
                setTimeout(() => setIsLoading(false), 800);
              }}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <>
              <iframe
                key={`${activeServer.id}:${embedUrl}:${reloadNonce}`}
                src={embedUrl}
                title={`${item.title} Player`}
                onLoad={() => setIsLoading(false)}
                loading="eager"
                className="w-full h-full border-0"
                allowFullScreen
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                referrerPolicy="origin"
              />
              {/* Click shield: absorbs the first click (ad trigger), then disappears */}
              {clickShieldActive && !isLoading && (
                <div
                  onClick={handleShieldClick}
                  className="absolute inset-0 z-10 cursor-pointer"
                  style={{ background: 'transparent' }}
                />
              )}
            </>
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
              {availableServers.map(server => (
                <button
                  key={server.id}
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
                  {server.name} {server.audio ? `(${server.audio.toUpperCase()})` : ''}
                </button>
              ))}
            </div>

            {/* Episode Navigation Buttons */}
            {isSeries && (
              <div className="flex items-center space-x-2 shrink-0 ml-auto sm:ml-0">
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
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
