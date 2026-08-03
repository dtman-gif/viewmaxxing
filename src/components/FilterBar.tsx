import React from 'react';

interface FilterBarProps {
  sortBy: string;
  onSortChange: (sort: string) => void;
  selectedGenre: string;
  onGenreChange: (genre: string) => void;
  totalCount: number;
}

const GENRES = [
  'All',
  'Action',
  'Adventure',
  'Drama',
  'Sci-Fi',
  'Comedy',
  'Animation',
  'Horror',
];

export const FilterBar: React.FC<FilterBarProps> = ({
  sortBy,
  onSortChange,
  selectedGenre,
  onGenreChange,
  totalCount,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4 rounded-xl glass-panel border border-border/80 bg-panel/60">
      {/* Genre Filter Pills */}
      <div className="flex items-center space-x-1.5 overflow-x-auto py-1 scrollbar-none">
        <span className="text-xs font-semibold text-gray-400 mr-1.5 shrink-0">Genre:</span>
        {GENRES.map(genre => {
          const isSelected = selectedGenre === genre;
          return (
            <button
              key={genre}
              onClick={() => onGenreChange(genre)}
              className={`px-3 py-1 rounded-lg text-xs font-medium shrink-0 transition-all ${
                isSelected
                  ? 'bg-magenta text-white font-semibold shadow-md shadow-magenta/30'
                  : 'bg-bg/60 text-gray-400 hover:text-white hover:bg-white/10 border border-white/5'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {/* Sort Selector & Count */}
      <div className="flex items-center space-x-3 ml-auto">
        <div className="flex items-center space-x-2">
          <label htmlFor="sort-select" className="text-xs font-semibold text-gray-400">
            Sort:
          </label>
          <select
            id="sort-select"
            value={sortBy}
            onChange={e => onSortChange(e.target.value)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-bg border border-border text-white focus:outline-none focus:border-magenta transition"
          >
            <option value="popular">🔥 Popular / Featured</option>
            <option value="newest">✨ Newest Release</option>
            <option value="oldest">📜 Oldest / Classic</option>
            <option value="rating">★ Highest Rated</option>
            <option value="title">🔤 Alphabetical (A-Z)</option>
          </select>
        </div>

        <span className="text-xs text-gray-400 font-mono hidden sm:inline-block">
          {totalCount} {totalCount === 1 ? 'title' : 'titles'}
        </span>
      </div>
    </div>
  );
};
