import React, { useEffect, useState } from 'react';
import { MediaItem, Episode } from '../types/media';
import { SeasonEpisodePicker } from './SeasonEpisodePicker';
import { SearchOnlyArtwork } from './SearchOnlyArtwork';
import { applyEpisodeTitleMap, fetchEpisodeTitleMap } from '../services/episodeMetadataService';

interface MediaDetailsModalProps {
  item: MediaItem;
  onClose: () => void;
  onPlay: (seasonNum?: number, episodeNum?: number, episode?: Episode) => void;
  watchedKeys: ReadonlySet<string>;
  onToggleWatched: (seasonNumber: number, episodeNumber: number) => void;
  isHidden: boolean;
  onToggleHidden: () => void;
  playbackBlocked: boolean;
  playbackBlockMessage: string;
}

export const MediaDetailsModal: React.FC<MediaDetailsModalProps> = ({
  item,
  onClose,
  onPlay,
  watchedKeys,
  onToggleWatched,
  isHidden,
  onToggleHidden,
  playbackBlocked,
  playbackBlockMessage,
}) => {
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [displaySeasons, setDisplaySeasons] = useState(item.seasons || []);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const pendingAdmission = item.catalogOrigin === 'pending';
  const usesIntentionalPlaceholder = item.searchOnly && item.poster === '/viewmaxxing-icon.png';
  const usesBackdropPlaceholder = item.searchOnly && item.backdrop === '/viewmaxxing-icon.png';
  const displayYear = item.searchOnly ? 'Search only' : item.year;
  const effectivePlaybackBlocked = playbackBlocked || pendingAdmission;
  const effectivePlaybackBlockMessage = pendingAdmission
    ? 'This title is waiting for strict route and native playback verification.'
    : playbackBlockMessage;

  useEffect(() => {
    let cancelled = false;
    const baseSeasons = item.seasons || [];
    setBackdropFailed(false);
    setPosterFailed(false);
    setDisplaySeasons(baseSeasons);
    setSelectedSeason(baseSeasons[0]?.seasonNumber || 1);
    setSelectedEpisode(1);

    if (item.kind === 'Movie' || baseSeasons.length === 0) return () => { cancelled = true; };

    fetchEpisodeTitleMap(item).then(titleMap => {
      if (!cancelled) setDisplaySeasons(applyEpisodeTitleMap(baseSeasons, titleMap));
    });

    return () => { cancelled = true; };
  }, [item]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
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
      className="fixed inset-0 z-40 flex items-start justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in overflow-y-auto cursor-pointer"
    >
      {/* Floating Persistent Close Button (Stays Visible On Scroll) */}
      <button
        onClick={onClose}
        aria-label="Close details"
        title="Close (Esc or click outside)"
        className="fixed top-4 right-4 sm:top-6 sm:right-8 z-50 p-2.5 sm:p-3 rounded-full bg-panel/90 text-white border border-white/20 hover:bg-magenta hover:border-magenta hover:scale-110 shadow-2xl backdrop-blur-md transition-all cursor-pointer group"
      >
        <svg className="w-5 h-5 sm:w-6 sm:h-6 group-hover:rotate-90 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${item.title} details`}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl glass-panel rounded-2xl border border-magenta/30 shadow-2xl overflow-hidden my-4 sm:my-8 cursor-default"
      >
        {/* Backdrop Header */}
        <div className="relative h-72 md:h-96 w-full overflow-hidden">
          {item.backdrop && !usesBackdropPlaceholder && !backdropFailed ? (
            <img
              src={item.backdrop}
              alt={item.title}
              referrerPolicy="no-referrer"
              onError={() => setBackdropFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <SearchOnlyArtwork title={item.title} year={item.year} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-panel via-panel/60 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-panel via-panel/40 to-transparent" />

          {/* Header Close Button */}
          <button
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/60 text-white hover:bg-magenta transition-colors sm:hidden"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content Section */}
        <div className="relative -mt-32 p-6 md:p-8 space-y-6">
          <div className="flex flex-col md:flex-row gap-6 items-start">
            {/* Poster Card */}
            <div className="w-36 md:w-44 aspect-[2/3] rounded-xl overflow-hidden border border-border shadow-xl shrink-0">
              {!usesIntentionalPlaceholder && !posterFailed ? (
                <img
                  src={item.poster}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  onError={() => setPosterFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <SearchOnlyArtwork title={item.title} year={item.year} />
              )}
            </div>

            {/* Info */}
            <div className="flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-magenta/20 text-magenta border border-magenta/30 text-xs font-semibold">
                  {item.kind}
                </span>
                <span className="text-xs text-gray-400 font-medium">{displayYear}</span>
                {item.rating && (
                  <span className="flex items-center space-x-1 text-xs font-bold text-yellow-400">
                    <span>★</span>
                    <span>{item.rating}</span>
                  </span>
                )}
              </div>

              <h1 className="font-display font-extrabold text-3xl md:text-4xl text-white flex items-center gap-3">
                {item.title}
                {item.status && (
                  <span className={`${item.status === 'cam' ? 'bg-amber-600/90 border-amber-300' : 'bg-red-600/90 border-red-400'} text-white text-xs font-bold px-2 py-1 rounded border whitespace-nowrap`}>
                    {item.status === 'cam' ? 'CAM ONLY' : 'SERVERS DOWN'}
                  </span>
                )}
              </h1>

              <div className="flex flex-wrap gap-1.5">
                {item.genres.map(g => (
                  <span key={g} className="px-2 py-0.5 rounded-md bg-white/5 text-gray-300 text-[11px]">
                    {g}
                  </span>
                ))}
              </div>

              <p className="text-sm text-gray-300 leading-relaxed max-w-2xl">
                {item.synopsis}
              </p>

              {item.status && (
                <p className="max-w-2xl rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs leading-relaxed text-yellow-200">
                  {item.statusNote || 'New playback is unavailable because no verified route is available right now. The title stays searchable, and the app will not redirect you to an unreviewed source.'}
                </p>
              )}

              {item.catalogOrigin === 'live' && (
                <p className="max-w-2xl rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs leading-relaxed text-cyan-100">
                  Live catalog discovery. Playback is checked when you start it; this card is not labelled verified until the native player proves the returned title is advancing.
                </p>
              )}

              {pendingAdmission && (
                <p className="max-w-2xl rounded-xl border border-violet-400/30 bg-violet-500/10 px-3 py-2 text-xs leading-relaxed text-violet-100">
                  {item.searchOnly
                    ? 'Search-only mature candidate. It is hidden from the public catalog and remains unavailable until its identity, metadata, language, duration, native media, and advancing playhead are verified.'
                    : 'Pending catalog admission. This title stays browsable, but playback remains disabled until identity, language, duration, native media, and an advancing playhead are verified.'}
                </p>
              )}

              <button
                type="button"
                onClick={onToggleHidden}
                aria-pressed={isHidden}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-gray-300 border border-white/15 hover:text-white hover:border-magenta/50 transition"
              >
                {isHidden ? 'Show in catalog' : 'Hide from catalog'}
              </button>

              {/* Play Button for Movies or Standalone Anime / Specials */}
              {item.status !== 'offline' && (item.kind === 'Movie' || displaySeasons.length === 0) && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onPlay(1, 1)}
                    disabled={effectivePlaybackBlocked}
                    title={effectivePlaybackBlocked ? effectivePlaybackBlockMessage : undefined}
                    className={`flex items-center space-x-2 px-8 py-3 rounded-xl text-white font-bold shadow-lg transition-transform disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100 ${effectivePlaybackBlocked ? 'bg-gray-700 shadow-none' : item.status === 'cam' ? 'bg-gradient-to-r from-amber-500 to-orange-600 shadow-amber-500/25 hover:scale-105' : 'bg-gradient-to-r from-magenta to-purple-600 shadow-magenta/30 hover:scale-105'}`}
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>{effectivePlaybackBlocked ? (pendingAdmission ? 'Awaiting verification' : 'New playback unavailable') : item.status === 'cam' ? 'Play CAM copy' : item.kind === 'Movie' ? 'Play Movie' : 'Play Stream'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* TV Shows / Multi-Season Anime Season & Episode Selector */}
          {displaySeasons.length > 0 && (
            <div className="pt-4 border-t border-border/80">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-display font-bold text-lg text-white">
                  Episodes & Seasons
                </h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-gray-400" aria-label="Episode color legend">
                  <span className="font-bold uppercase tracking-wider text-gray-500">Episode status</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-gray-500" />Unwatched</span>
                  <span className="inline-flex items-center gap-1 text-amber-300"><span className="h-2 w-2 rounded-full bg-amber-400" />Filler</span>
                  <span className="inline-flex items-center gap-1 text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" />Watched here</span>
                  <span className="inline-flex items-center gap-1 text-red-300"><span className="h-2 w-2 rounded-full bg-red-400" />Unavailable</span>
                </div>
              </div>
              <SeasonEpisodePicker
                seasons={displaySeasons}
                mediaId={item.id}
                watchedKeys={watchedKeys}
                activeSeason={selectedSeason}
                activeEpisode={selectedEpisode}
                onToggleWatched={onToggleWatched}
                onSelectEpisode={(sNum, eNum, ep) => {
                  setSelectedSeason(sNum);
                  setSelectedEpisode(eNum);
                  onPlay(sNum, eNum, ep);
                }}
                playbackBlocked={effectivePlaybackBlocked}
                playbackBlockMessage={effectivePlaybackBlockMessage}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
