import React from 'react';

interface FilterBarProps {
  sortBy: string;
  onSortChange: (sort: string) => void;
  selectedGenre: string;
  onGenreChange: (genre: string) => void;
  totalCount: number;
  activeCategory?: string;
  hiddenCount: number;
  showHidden: boolean;
  onToggleShowHidden: () => void;
}

const TV_GENRES = [
  'All',
  "⭐ Diggy's Favorites",
  'New Releases',
  'Marvel & MCU',
  'Action',
  'Adventure',
  'Drama',
  'Sci-Fi',
  'Comedy',
  'Animation',
  'Horror',
];

const MOVIE_GENRES = [
  'All',
  "⭐ Diggy's Favorites",
  'New Releases',
  'Marvel & MCU',
  'Anime Movies',
  'Fate Series',
  'Action',
  'Drama',
  'Sci-Fi',
  'Comedy',
  'Animation',
  'Horror',
];

const ANIME_GENRES = [
  'All',
  "⭐ Diggy's Favorites",
  'New Releases',
  'Fate Series',
  'English Dub',
  'Action',
  'Adventure',
  'Fantasy',
  'Sci-Fi',
  'Comedy',
  'Drama',
  'Psychological',
];

export const FilterBar: React.FC<FilterBarProps> = ({
  sortBy,
  onSortChange,
  selectedGenre,
  onGenreChange,
  totalCount,
  activeCategory,
  hiddenCount,
  showHidden,
  onToggleShowHidden,
}) => {
  const genres = activeCategory === 'Anime'
    ? ANIME_GENRES
    : activeCategory === 'Movies'
      ? MOVIE_GENRES
      : TV_GENRES;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl glass-panel border border-white/[0.08] shadow-lg">
      {/* Genre Filter Pills */}
      <div className="flex items-center space-x-2 overflow-x-auto py-1 scrollbar-none max-w-full">
        <span className="text-xs font-bold text-gray-400 mr-1 shrink-0 uppercase tracking-wider font-mono">
          Genre:
        </span>
        {genres.map(genre => {
          const isSelected = selectedGenre === genre;
          const isDiggyFav = genre.includes("Diggy's Favorites");
          const isMarvelCollection = genre === 'Marvel & MCU';
          const label = isMarvelCollection && activeCategory !== 'Movies'
            ? 'Marvel & MCU → Movies'
            : genre;
          return (
            <button
              key={genre}
              onClick={() => onGenreChange(genre)}
              title={isMarvelCollection ? 'Open the Marvel & MCU movie collection' : undefined}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all duration-200 ${
                isSelected
                  ? isDiggyFav
                    ? 'bg-gradient-to-r from-amber-500 via-fuchsia-600 to-magenta text-white font-extrabold shadow-lg shadow-magenta/40 ring-1 ring-amber-300 scale-105'
                    : 'bg-gradient-to-r from-magenta to-purple-600 text-white font-bold shadow-md shadow-magenta/30 scale-105'
                  : isDiggyFav
                  ? 'bg-gradient-to-r from-amber-500/15 to-magenta/15 text-amber-300 hover:text-white hover:border-amber-400/50 border border-amber-500/30 font-bold shadow-sm'
                  : 'bg-black/30 text-gray-400 hover:text-white hover:bg-white/[0.08] border border-white/[0.05]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Sort Selector & Total Library Counter */}
      <div className="flex items-center space-x-3 ml-auto shrink-0">
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={onToggleShowHidden}
            aria-pressed={showHidden}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              showHidden
                ? 'bg-magenta/20 border-magenta/40 text-magenta'
                : 'bg-black/30 border-white/[0.08] text-gray-400 hover:text-white hover:border-magenta/40'
            }`}
            title={showHidden ? 'Hide titles you marked hidden' : 'Show titles you marked hidden'}
          >
            {showHidden ? 'Hide hidden' : `Hidden (${hiddenCount})`}
          </button>
        )}
        <div className="flex items-center space-x-2">
          <label htmlFor="sort-select" className="text-xs font-bold text-gray-400 uppercase tracking-wider font-mono">
            Sort:
          </label>
          <div className="relative">
            <select
              id="sort-select"
              value={sortBy}
              onChange={e => onSortChange(e.target.value)}
              className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-black/50 border border-white/[0.1] text-white focus:outline-none focus:border-magenta focus:ring-1 focus:ring-magenta transition cursor-pointer shadow-inner pr-8"
            >
              <option value="popular">🔥 Popular / Featured</option>
              <option value="diggys-favorites">⭐ Diggy's Favorites</option>
              <option value="recently-added">Recently Added</option>
              <option value="newest">✨ Newest Release</option>
              <option value="oldest">📜 Oldest / Classic</option>
              <option value="rating">★ Highest Rated</option>
              <option value="title">🔤 Alphabetical (A-Z)</option>
            </select>
            <span className="pointer-events-none absolute right-2.5 top-2 text-gray-400 text-xs">
              ▾
            </span>
          </div>
        </div>

        <span className="text-xs text-gray-300 font-mono bg-white/[0.06] border border-white/[0.08] px-2.5 py-1 rounded-xl hidden sm:inline-block shadow-inner">
          <span className="text-magenta font-bold">{totalCount}</span> {totalCount === 1 ? 'title' : 'titles'}
        </span>
      </div>
    </div>
  );
};
