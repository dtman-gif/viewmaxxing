import React, { useState } from 'react';
import { MediaItem } from '../types/media';

interface MediaCardProps {
  item: MediaItem;
  onClick: (item: MediaItem) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({ item, onClick }) => {
  const [imageSrc, setImageSrc] = useState<string>(item.poster);
  const [hasError, setHasError] = useState<boolean>(false);
  const [fallbackAttempted, setFallbackAttempted] = useState<boolean>(false);

  const handleImageError = () => {
    if (!fallbackAttempted) {
      setFallbackAttempted(true);
      // Stage 1: Try TVMaze / TMDB direct poster fallback
      const searchTitle = encodeURIComponent(item.title);
      if (item.kind === 'Series') {
        setImageSrc(`https://api.tvmaze.com/singlesearch/shows?q=${searchTitle}`);
      } else if (item.tmdbId) {
        setImageSrc(`https://image.tmdb.org/t/p/w500/${item.tmdbId}.jpg`);
      } else {
        setHasError(true);
      }
    } else {
      // Stage 2: Render vibrant gradient fallback card
      setHasError(true);
    }
  };

  return (
    <div
      onClick={() => onClick(item)}
      className="group relative cursor-pointer flex flex-col transition-all duration-300 transform hover:-translate-y-1.5"
    >
      {/* Poster Image Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-panel border border-border group-hover:border-magenta/50 group-hover:shadow-lg group-hover:shadow-magenta/20 transition-all duration-300">
        {!hasError ? (
          <>
            <img
              src={imageSrc}
              alt={item.title}
              onError={handleImageError}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
            />
            {/* Gradient Overlay for real posters */}
            <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-black/30 opacity-60 group-hover:opacity-80 transition-opacity" />
          </>
        ) : (
          /* Vibrant Fallback Poster Art when image URL fails or is blocked */
          <div className="h-full w-full flex flex-col justify-between p-4 bg-gradient-to-br from-panel via-purple-950/80 to-black border border-magenta/40">
            <div className="flex items-center justify-between z-10">
              <span className="w-2.5 h-2.5 rounded-full bg-magenta animate-pulse" />
              <span className="px-2 py-0.5 rounded bg-magenta/20 text-magenta text-[10px] font-bold tracking-wider uppercase border border-magenta/30">
                {item.kind}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center my-auto text-center space-y-2 z-10">
              <div className="w-12 h-12 rounded-full bg-magenta/20 border border-magenta/50 flex items-center justify-center text-magenta font-display font-extrabold text-xl shadow-lg shadow-magenta/30">
                {item.title.charAt(0)}
              </div>
              <h4 className="font-display font-bold text-sm text-white leading-tight px-1">
                {item.title}
              </h4>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-gray-300 z-10 pt-2 border-t border-white/10">
              <span>{item.year}</span>
              {item.rating && <span className="text-yellow-400 font-bold">★ {item.rating}</span>}
            </div>
          </div>
        )}

        {/* Rating Badge (on top of real poster) */}
        {!hasError && item.rating && (
          <div className="absolute top-2.5 right-2.5 flex items-center space-x-1 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[11px] font-bold text-yellow-400 z-10">
            <span>★</span>
            <span>{item.rating}</span>
          </div>
        )}

        {/* Media Kind Badge (on top of real poster) */}
        {!hasError && (
          <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[10px] font-semibold text-gray-200 z-10">
            {item.kind}
          </div>
        )}

        {/* Play Icon on Hover */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-20">
          <div className="flex items-center justify-center w-12 h-12 rounded-full bg-magenta text-white shadow-lg shadow-magenta/50 transform scale-75 group-hover:scale-100 transition-transform duration-300">
            <svg className="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
        </div>
      </div>

      {/* Title & Metadata below card */}
      <div className="mt-2.5 px-1">
        <h3 className="font-display font-semibold text-sm text-white truncate group-hover:text-magenta transition-colors">
          {item.title}
        </h3>
        <div className="flex items-center space-x-2 text-xs text-gray-400 mt-0.5">
          <span>{item.year}</span>
          {item.seasonsCount && (
            <>
              <span>•</span>
              <span>{item.seasonsCount} {item.seasonsCount === 1 ? 'Season' : 'Seasons'}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
