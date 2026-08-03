import React from 'react';
import { MediaItem } from '../types/media';

interface MediaCardProps {
  item: MediaItem;
  onClick: (item: MediaItem) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({ item, onClick }) => {
  return (
    <div
      onClick={() => onClick(item)}
      className="group relative cursor-pointer flex flex-col transition-all duration-300 transform hover:-translate-y-1.5"
    >
      {/* Poster Image Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-panel border border-border group-hover:border-magenta/50 group-hover:shadow-lg group-hover:shadow-magenta/20 transition-all duration-300">
        <img
          src={item.poster}
          alt={item.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
        />

        {/* Gradient Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-black/30 opacity-70 group-hover:opacity-90 transition-opacity" />

        {/* Rating Badge */}
        {item.rating && (
          <div className="absolute top-2.5 right-2.5 flex items-center space-x-1 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[11px] font-bold text-yellow-400">
            <span>★</span>
            <span>{item.rating}</span>
          </div>
        )}

        {/* Media Kind Badge */}
        <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 text-[10px] font-semibold text-gray-200">
          {item.kind}
        </div>

        {/* Play Icon on Hover */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <div className="flex items-center justify-center w-12 h-12 rounded-full bg-magenta text-white shadow-lg shadow-magenta/50 transform scale-75 group-hover:scale-100 transition-transform duration-300">
            <svg className="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
        </div>
      </div>

      {/* Title & Metadata */}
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
