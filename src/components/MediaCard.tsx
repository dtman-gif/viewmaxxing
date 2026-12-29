import React, { useState } from 'react';
import { MediaItem } from '../types/media';

interface MediaCardProps {
  item: MediaItem;
  onClick: (item: MediaItem) => void;
  isHidden: boolean;
  onToggleHidden: (item: MediaItem) => void;
  priority?: boolean;
}

const optimizePosterUrl = (url: string) =>
  url.replace('https://image.tmdb.org/t/p/w500/', 'https://image.tmdb.org/t/p/w342/');

export const MediaCard = React.memo(function MediaCard({ item, onClick, isHidden, onToggleHidden, priority = false }: MediaCardProps) {
  const usesIntentionalPlaceholder = Boolean(item.searchOnly && item.poster === '/viewmaxxing-icon.png');
  const [imageSrc, setImageSrc] = useState<string>(usesIntentionalPlaceholder ? '' : optimizePosterUrl(item.poster));
  const [hasError, setHasError] = useState<boolean>(usesIntentionalPlaceholder);
  const latestSeason = item.seasons?.reduce((latest, season) =>
    !latest || season.seasonNumber > latest.seasonNumber ? season : latest,
  );
  const displayYear = item.searchOnly ? 'Search only' : item.year;

  const handleImageError = () => {
    setImageSrc('');
    setHasError(true);
  };

  return (
    <div
      onClick={() => onClick(item)}
      role="button"
      tabIndex={0}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick(item);
        }
      }}
      className="group relative cursor-pointer flex flex-col transition-all duration-300 transform hover:-translate-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-magenta focus-visible:ring-offset-2 focus-visible:ring-offset-[#090514]"
    >
      {/* Poster Image Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-2xl bg-panel border border-white/[0.08] group-hover:border-magenta/60 group-hover:shadow-2xl group-hover:shadow-magenta/25 transition-all duration-300">
        {!hasError ? (
          <>
            <img
              src={imageSrc}
              alt={item.title}
              onError={handleImageError}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
            />
            {/* Cinematic Gradient Vignette */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#090514] via-transparent to-black/30 opacity-70 group-hover:opacity-85 transition-opacity" />

            {/* Offline / Lost Media Badge */}
            {item.status && (
              <div className={`absolute top-2.5 right-2.5 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-lg shadow-lg z-20 ${item.status === 'cam' ? 'bg-amber-600 border border-amber-300' : 'bg-red-600 border border-red-400'}`}>
                {item.status === 'cam' ? 'CAM ONLY' : 'SERVERS DOWN'}
              </div>
            )}
          </>
        ) : (
          /* Vibrant Fallback Poster Art */
          <div className="h-full w-full flex flex-col justify-between p-4 bg-gradient-to-br from-panel via-purple-950/90 to-[#090514] border border-magenta/40">
            <div className="flex items-center justify-between z-10">
              <span className="w-2.5 h-2.5 rounded-full bg-magenta animate-pulse" />
              <span className="px-2 py-0.5 rounded-lg bg-magenta/20 text-magenta text-[10px] font-extrabold tracking-wider uppercase border border-magenta/30">
                {item.searchOnly ? 'SEARCH ONLY' : item.kind}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center my-auto text-center space-y-2.5 z-10">
              <div className="w-14 h-14 rounded-2xl bg-magenta/20 border border-magenta/50 flex items-center justify-center text-magenta font-display font-extrabold text-2xl shadow-xl shadow-magenta/30">
                {item.title.charAt(0)}
              </div>
              <h4 className="font-display font-bold text-sm text-white leading-tight px-1 line-clamp-2">
                {item.title}
              </h4>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-gray-300 z-10 pt-2 border-t border-white/10">
              <span>{item.searchOnly ? 'Cover pending' : displayYear}</span>
              {item.rating && <span className="text-yellow-400 font-bold">★ {item.rating}</span>}
            </div>
          </div>
        )}

        {/* Rating Badge (on top of real poster) */}
        {!hasError && item.rating && (
          <div className="absolute top-2.5 right-2.5 flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-black/80 backdrop-blur-md border border-white/10 text-[11px] font-extrabold text-yellow-400 z-10 shadow-md">
            <span>★</span>
            <span>{item.rating}</span>
          </div>
        )}

        {/* Media Kind Badge (on top of real poster) */}
        {!hasError && (
          <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-black/80 backdrop-blur-md border border-white/10 text-[10px] font-bold text-gray-200 z-10 shadow-md">
            {item.kind}
          </div>
        )}

        {item.catalogOrigin === 'live' && (
          <div className="absolute bottom-2.5 right-2.5 rounded-lg border border-cyan-300/40 bg-cyan-950/80 px-2 py-0.5 text-[10px] font-bold text-cyan-200 shadow-md">
            LIVE DISCOVERY
          </div>
        )}

        {item.catalogOrigin === 'pending' && (
          <div className="absolute bottom-2.5 right-2.5 rounded-lg border border-violet-300/40 bg-violet-950/85 px-2 py-0.5 text-[10px] font-bold text-violet-200 shadow-md">
            {item.searchOnly ? 'SEARCH ONLY' : 'PENDING VERIFICATION'}
          </div>
        )}

        {/* Per-device visibility control. It never opens the title details. */}
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            onToggleHidden(item);
          }}
          aria-label={isHidden ? `Show ${item.title}` : `Hide ${item.title}`}
          title={isHidden ? 'Show this title in the catalog' : 'Hide this title from the catalog'}
          className="absolute bottom-2.5 left-2.5 z-30 px-2 py-1 rounded-lg bg-black/75 backdrop-blur-md border border-white/20 text-[10px] font-bold text-gray-200 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 hover:bg-magenta hover:border-magenta transition"
        >
          {isHidden ? 'Show' : 'Hide'}
        </button>

        {/* Do not imply that a browse-only candidate can play. */}
        {item.catalogOrigin !== 'pending' && item.status !== 'offline' && (
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-20 bg-black/20 backdrop-blur-[2px]">
            <div className="relative flex items-center justify-center w-14 h-14 rounded-full bg-gradient-to-tr from-magenta to-fuchsia-500 text-white shadow-2xl shadow-magenta/60 transform scale-75 group-hover:scale-100 transition-all duration-300 ring-4 ring-white/20">
              <svg className="w-6 h-6 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
          </div>
        )}
      </div>

      {/* Title & Metadata below card */}
      <div className="mt-2.5 px-1">
        <h3 className="font-display font-bold text-sm text-white truncate group-hover:text-magenta transition-colors">
          {item.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400 mt-1 font-mono">
          <span>{displayYear}</span>
          {item.seasonsCount && (
            <>
              <span className="text-gray-600">•</span>
              <span className="text-gray-300">{item.seasonsCount} {item.seasonsCount === 1 ? 'Season' : 'Seasons'}</span>
            </>
          )}
          {latestSeason && item.seasonsCount && item.seasonsCount > 1 && (
            <>
              <span className="text-gray-600">•</span>
              <span className="text-magenta-200" title={`Season ${latestSeason.seasonNumber} has ${latestSeason.episodeCount} episodes`}>
                Latest S{latestSeason.seasonNumber} · {latestSeason.episodeCount} eps
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
