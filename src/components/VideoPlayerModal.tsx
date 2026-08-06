import React, { useState, useRef, useEffect, useMemo } from 'react';
import { MediaItem, Episode, StreamServer } from '../types/media';
import { getServersForItem } from '../services/mediaService';

interface VideoPlayerModalProps {
  item: MediaItem;
  seasonNumber?: number;
  episodeNumber?: number;
  episode?: Episode;
  onClose: () => void;
  onNextEpisode?: () => void;
  onPrevEpisode?: () => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  seasonNumber = 1,
  episodeNumber = 1,
  episode,
  onClose,
  onNextEpisode,
  onPrevEpisode,
}) => {
  const availableServers = useMemo(
    () => getServersForItem(item, seasonNumber),
    [item.id, item.kind, seasonNumber],
  );
  const displayedEpisode = useMemo(
    () => episode || item.seasons
      ?.find(season => season.seasonNumber === seasonNumber)
      ?.episodes.find(candidate => candidate.episodeNumber === episodeNumber),
    [episode, item.seasons, seasonNumber, episodeNumber],
  );
  const episodeTitle = displayedEpisode?.title?.trim() || `Episode ${episodeNumber}`;
  const [activeServer, setActiveServer] = useState<StreamServer>(availableServers[0]);
  const [isTheater, setIsTheater] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasTimeout, setHasTimeout] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const embedUrl = activeServer.getEmbedUrl(item, seasonNumber, episodeNumber);

  // Keep the preferred route in sync when the user changes title or season.
  // This is what makes a mapped anime season start on its English-Dub route
  // instead of carrying the previous episode's mirror across.
  useEffect(() => {
    setActiveServer(availableServers[0]);
  }, [availableServers]);

  // Loading indicator helper
  useEffect(() => {
    setIsLoading(true);
    setHasTimeout(false);

    // 15-second gentle load buffer warning (does NOT force auto-skip while buffering)
    const timer = setTimeout(() => {
      setHasTimeout(true);
    }, 15000);

    return () => clearTimeout(timer);
  }, [activeServer.id, item.id, seasonNumber, episodeNumber, reloadNonce]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Anti-Ad & Anti-Popup Guard: Trap window.open and refocus if click-ad steals focus
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function() {
      console.warn('Anti-Ad Guard: Neutralized popup window attempt');
      return null;
    };

    const handleBlur = () => {
      setTimeout(() => {
        window.focus();
      }, 50);
    };

    window.addEventListener('blur', handleBlur);
    return () => {
      window.open = originalOpen;
      window.removeEventListener('blur', handleBlur);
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
  };

  const handleReconnect = () => {
    setIsLoading(true);
    setHasTimeout(false);
    setReloadNonce(value => value + 1);
  };
  // Anti-Ad & Anti-Popup Guard: Block window.open and new tab ad redirects
  useEffect(() => {
    const originalOpen = window.open;
    window.open = function() {
      console.warn('Blocked popup ad window');
      return null;
    };
    return () => {
      window.open = originalOpen;
    };
  }, []);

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

          <iframe
            key={`${activeServer.id}:${embedUrl}:${reloadNonce}`}
            src={embedUrl}
            title={`${item.title} Player`}
            onLoad={() => setIsLoading(false)}
            loading="eager"
            className="w-full h-full border-0"
            allowFullScreen
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            // Providers need the embedding origin when requesting their
            // signed media segments. Stripping it can allow the player shell
            // to load while the actual video stalls after its first buffer.
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox={activeServer.sandbox || "allow-scripts allow-same-origin allow-forms allow-presentation allow-pointer-lock allow-downloads allow-modals"}
          />

          {/* Fullscreen Overlay Controls (Barely visible, translucent, hover to brighten) */}
          {isFullscreen && (
            <>
              {/* Top-Right Exit Fullscreen Button */}
              <button
                onClick={handleToggleFullscreen}
                className="absolute top-4 right-4 z-30 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-xs font-semibold text-gray-300 opacity-25 hover:opacity-100 hover:bg-black/90 hover:text-white transition-all duration-300 shadow-xl"
                title="Exit Full Screen"
              >
                Exit Fullscreen ✕
              </button>

              {/* Bottom-Right Minimalist Episode Controls (for TV/Anime) */}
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

        {/* Player Bottom Toolbar (Hidden in Fullscreen mode) */}
        {!isFullscreen && (
          <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3 border-t border-border bg-panel/90 gap-3">
            {/* Server Mirror Tabs */}
            <div className="flex items-center space-x-2 overflow-x-auto">
              <span className="text-xs font-semibold text-gray-400 mr-1">
                {item.kind === 'Anime' ? 'Audio / server:' : 'Server:'}
              </span>
              {availableServers.map(server => {
                const isSelected = server.id === activeServer.id;
                return (
                  <button
                    key={server.id}
                    onClick={() => setActiveServer(server)}
                    aria-label={`Select ${server.name}`}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                      isSelected
                        ? 'bg-magenta text-white font-semibold shadow-md shadow-magenta/30'
                        : 'bg-panel/60 text-gray-400 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {server.name}
                  </button>
                );
              })}
            </div>

            <button
              onClick={handleReconnect}
              aria-label="Reconnect current stream"
              className="px-3 py-1 rounded-lg text-xs font-medium bg-panel/60 text-gray-400 hover:text-white hover:bg-white/10 transition-all"
            >
              Reconnect
            </button>

            {/* Episode Prev / Next Navigation (for TV/Anime) */}
            {item.kind !== 'Movie' && (
              <div className="flex items-center space-x-2">
                {onPrevEpisode && (
                  <button
                    onClick={onPrevEpisode}
                    className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta transition"
                  >
                    <span>⏮ Prev Episode</span>
                  </button>
                )}
                {onNextEpisode && (
                  <button
                    onClick={onNextEpisode}
                    className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-magenta to-purple-600 text-white shadow-md shadow-magenta/25 hover:brightness-110 transition"
                  >
                    <span>Next Episode ▶|</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
