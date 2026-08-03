import React from 'react';

interface NavbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeCategory: string;
  onCategoryChange: (cat: string) => void;
  historyCount: number;
  onOpenHistory: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  searchQuery,
  onSearchChange,
  activeCategory,
  onCategoryChange,
  historyCount,
  onOpenHistory,
}) => {
  const categories = ['All', 'Movies', 'TV Shows', 'Anime'];

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between px-6 py-4 glass-nav">
      {/* Brand Logo */}
      <div className="flex items-center space-x-3">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-tr from-magenta to-cyan glow-magenta">
          <span className="font-bold text-xl text-black">V</span>
        </div>
        <div>
          <h1 className="font-display font-extrabold text-2xl tracking-tight bg-gradient-to-r from-white via-gray-200 to-magenta bg-clip-text text-transparent">
            viewmaxxing
          </h1>
          <p className="text-[10px] text-gray-400 font-mono tracking-wider uppercase">PC Stream Suite · v1.0</p>
        </div>
      </div>

      {/* Category Pills */}
      <div className="hidden md:flex items-center space-x-2 bg-panel/60 p-1.5 rounded-full border border-border">
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => onCategoryChange(cat)}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 ${
              activeCategory === cat
                ? 'bg-gradient-to-r from-magenta to-purple-600 text-white shadow-lg shadow-magenta/25'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Search Input & Action Icons */}
      <div className="flex items-center space-x-4">
        <div className="relative w-64 md:w-80">
          <input
            type="text"
            value={searchQuery}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search shows, movies, anime..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-panel/80 border border-border rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-magenta focus:ring-1 focus:ring-magenta transition-all"
          />
          <svg
            className="absolute left-3 top-2.5 w-4 h-4 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-3 top-2.5 text-xs text-gray-400 hover:text-white"
            >
              ✕
            </button>
          )}
        </div>

        {/* History Button */}
        <button
          onClick={onOpenHistory}
          className="relative p-2.5 rounded-xl bg-panel border border-border text-gray-300 hover:text-white hover:border-magenta transition"
          title="Watch History"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {historyCount > 0 && (
            <span className="absolute -top-1 -right-1 flex items-center justify-center w-4 h-4 text-[10px] font-bold text-white bg-magenta rounded-full">
              {historyCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
};
