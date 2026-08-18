import React from 'react';
import { WatchProgress } from '../types/media';

interface WatchHistoryModalProps {
  history: WatchProgress[];
  onClose: () => void;
  onClear: () => void;
  onResume: (item: WatchProgress) => void;
}

export const WatchHistoryModal: React.FC<WatchHistoryModalProps> = ({
  history,
  onClose,
  onClear,
  onResume,
}) => {
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-end p-4 bg-black/70 backdrop-blur-sm animate-fade-in cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full glass-panel rounded-2xl border border-magenta/30 shadow-2xl flex flex-col overflow-hidden cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-panel/80">
          <div className="flex items-center space-x-2">
            <svg className="w-5 h-5 text-magenta" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <h2 className="font-display font-bold text-lg text-white">Watch History</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            ✕
          </button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {history.length === 0 ? (
            <div className="text-center py-12 text-gray-500 text-sm">
              No watch history yet. Start watching a show or movie!
            </div>
          ) : (
            history.map((h, i) => (
              <div
                key={`${h.mediaId}-${i}`}
                onClick={() => onResume(h)}
                className="group flex items-center space-x-3 p-3 rounded-xl bg-panel/60 border border-border hover:border-magenta/50 cursor-pointer transition-all"
              >
                <img src={h.poster} alt={h.title} className="w-12 h-16 object-cover rounded-lg shrink-0" />
                <div className="flex-1 truncate">
                  <h4 className="font-semibold text-sm text-white truncate group-hover:text-magenta transition-colors">
                    {h.title}
                  </h4>
                  <p className="text-xs text-gray-400 font-mono mt-0.5">
                    {h.kind === 'Movie'
                      ? 'Movie'
                      : `Season ${h.seasonNumber || 1} · Episode ${h.episodeNumber || 1} · ${h.episodeTitle || `Episode ${h.episodeNumber || 1}`}`}
                  </p>
                </div>
                <button className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 text-magenta border border-magenta/30 group-hover:bg-magenta group-hover:text-white transition-colors">
                  Resume
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {history.length > 0 && (
          <div className="p-4 border-t border-border bg-panel/80">
            <button
              onClick={onClear}
              className="w-full py-2 text-xs font-semibold text-gray-400 hover:text-red-400 transition-colors"
            >
              Clear Watch History
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
