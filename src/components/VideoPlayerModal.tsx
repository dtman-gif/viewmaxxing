import React, { useState, useRef, useEffect } from 'react';
import { MediaItem, Episode, StreamServer } from '../types/media';
import { STREAM_SERVERS } from '../services/mediaService';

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
  const [activeServer, setActiveServer] = useState<StreamServer>(STREAM_SERVERS[0]);
  const [isTheater, setIsTheater] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const embedUrl = activeServer.getEmbedUrl(item, seasonNumber, episodeNumber);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/90 backdrop-blur-md animate-fade-in">
      <div
        ref={containerRef}
        className={`w-full flex flex-col glass-panel rounded-2xl border border-magenta/30 shadow-2xl overflow-hidden transition-all duration-300 ${
          isFullscreen
            ? 'w-screen h-screen rounded-none border-none p-0'
            : isTheater
            ? 'max-w-7xl h-[92vh]'
            : 'max-w-5xl h-[85vh]'
        }`}
      >
        {/* Header Bar */}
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
                  : `Season ${seasonNumber} · Episode ${episodeNumber}${episode?.title ? ` · ${episode.title}` : ''}`}
              </p>
            </div>
          </div>

          {/* Top Controls */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handleToggleFullscreen}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 border border-magenta/40 text-magenta hover:bg-magenta hover:text-white transition"
              title="Full Screen Mode"
            >
              {isFullscreen ? 'Exit Full Screen ✕' : 'Full Screen ⛶'}
            </button>
            {!isFullscreen && (
              <button
                onClick={() => setIsTheater(!isTheater)}
                className="hidden sm:block px-3 py-1.5 rounded-lg text-xs font-semibold bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta transition"
              >
                {isTheater ? 'Normal View' : 'Theater Mode'}
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
              title="Close Player"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Video Iframe Container */}
        <div className="relative flex-1 bg-black overflow-hidden">
          <iframe
            src={embedUrl}
            title={`${item.title} Player`}
            className="w-full h-full border-0"
            allowFullScreen
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="no-referrer"
          />
        </div>

        {/* Player Bottom Toolbar */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3 border-t border-border bg-panel/90 gap-3">
          {/* Server Mirror Tabs */}
          <div className="flex items-center space-x-2 overflow-x-auto">
            <span className="text-xs font-semibold text-gray-400 mr-1">Server:</span>
            {STREAM_SERVERS.map(server => {
              const isSelected = server.id === activeServer.id;
              return (
                <button
                  key={server.id}
                  onClick={() => setActiveServer(server)}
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
      </div>
    </div>
  );
};
