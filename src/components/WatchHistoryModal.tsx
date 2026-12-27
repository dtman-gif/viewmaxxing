import React from 'react';
import { WatchProgress } from '../types/media';

interface WatchHistoryModalProps {
  history: WatchProgress[];
  onClose: () => void;
  onClear: () => void;
  onRemoveItem: (index: number) => void;
  onResume: (item: WatchProgress) => void;
}

export const WatchHistoryModal: React.FC<WatchHistoryModalProps> = ({
  history,
  onClose,
  onClear,
  onRemoveItem,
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
          <button onClick={onClose} className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors">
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
                <img src={h.poster} alt={h.title} className="w-12 h-16 object-cover rounded-lg shrink-0 shadow-md" />
                <div className="flex-1 min-w-0 pr-1">
                  <h4 className="font-semibold text-sm text-white truncate group-hover:text-magenta transition-colors">
                    {h.title}
                  </h4>
                  <p className="text-xs text-gray-400 font-mono mt-0.5 truncate">
                    {h.kind === 'Movie'
                      ? 'Movie'
                      : `Season ${h.seasonNumber || 1} · Ep ${h.episodeNumber || 1}${h.episodeTitle ? ` · ${h.episodeTitle}` : ''}`}
                  </p>
                  {Number.isFinite(h.positionSeconds) && (h.positionSeconds || 0) > 0 && (
                    <p className="mt-1 text-xs text-gray-500">Resume at {Math.floor(h.positionSeconds! / 60)}:{String(h.positionSeconds! % 60).padStart(2, '0')}</p>
                  )}
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onResume(h);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-magenta/20 text-magenta border border-magenta/30 hover:bg-magenta hover:text-white transition-colors"
                    title="Resume playback"
                  >
                    Resume
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(i);
                    }}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-all"
                    title="Remove this item from history"
                    aria-label="Remove title"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {history.length > 0 && (
          <div className="p-4 border-t border-border bg-panel/80">
            <button
              onClick={onClear}
              className="w-full py-2 text-xs font-semibold text-gray-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors border border-transparent hover:border-red-500/20"
            >
              Clear All Watch History
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
