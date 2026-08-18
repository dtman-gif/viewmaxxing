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
  const categories = [
    { id: 'All', label: 'All Library', icon: '🌌' },
    { id: 'Movies', label: 'Movies', icon: '🎬' },
    { id: 'TV Shows', label: 'TV Shows', icon: '📺' },
    { id: 'Anime', label: 'Anime', icon: '⚔️' },
  ];

  return (
    <header className="sticky top-0 z-40 flex items-center justify-between px-4 sm:px-6 py-3.5 glass-nav border-b border-white/[0.08]">
      {/* Brand Logo */}
      <div className="flex items-center space-x-3.5">
        <div className="relative group cursor-pointer flex items-center">
          <div className="absolute -inset-1 bg-gradient-to-r from-magenta to-cyan rounded-2xl blur-sm opacity-50 group-hover:opacity-100 transition duration-300" />
          <div className="relative flex items-center justify-center w-11 h-11 rounded-2xl bg-black/40 border border-white/15 p-1 backdrop-blur-md shadow-xl overflow-hidden group-hover:scale-105 transition-transform duration-200">
            <img
              src="/viewmaxxing-icon.png"
              alt="viewmaxxing logo"
              className="w-full h-full object-contain filter drop-shadow"
            />
          </div>
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="font-display font-extrabold text-xl sm:text-2xl tracking-tight bg-gradient-to-r from-white via-gray-100 to-magenta bg-clip-text text-transparent">
              viewmaxxing
            </h1>
            <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-magenta/20 text-magenta border border-magenta/30 font-mono">
              PRO
            </span>
          </div>
          <p className="text-[10px] text-gray-400 font-mono tracking-wider uppercase hidden sm:block">
            4K Multi-Server Stream Suite
          </p>
        </div>
      </div>

      {/* Category Navigation Capsule */}
      <div className="hidden md:flex items-center space-x-1.5 p-1 rounded-2xl glass-panel border border-white/[0.08] bg-black/40 shadow-inner">
        {categories.map(cat => {
          const isActive = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              onClick={() => onCategoryChange(cat.id)}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 ${
                isActive
                  ? 'bg-gradient-to-r from-magenta to-purple-600 text-white shadow-lg shadow-magenta/30 border border-magenta/40 scale-[1.02]'
                  : 'text-gray-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <span>{cat.icon}</span>
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search Input & Actions */}
      <div className="flex items-center space-x-3">
        <div className="relative w-48 sm:w-64 md:w-80">
          <input
            type="text"
            value={searchQuery}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search shows, movies, anime..."
            className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-panel/90 border border-white/[0.1] rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-magenta focus:ring-2 focus:ring-magenta/30 transition-all shadow-inner"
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
          {searchQuery ? (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-2.5 text-xs text-gray-400 hover:text-white p-0.5 rounded-full hover:bg-white/10"
              title="Clear search"
            >
              ✕
            </button>
          ) : (
            <kbd className="hidden lg:block absolute right-2.5 top-2 text-[10px] font-mono text-gray-400 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded">
              /
            </kbd>
          )}
        </div>

        {/* Watch History Drawer Trigger */}
        <button
          onClick={onOpenHistory}
          className="relative p-2 sm:p-2.5 rounded-xl glass-panel border border-white/[0.1] text-gray-300 hover:text-white hover:border-magenta/50 transition duration-200 shadow-md group"
          title="Watch History"
          aria-label="Open Watch History"
        >
          <svg className="w-5 h-5 group-hover:scale-110 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {historyCount > 0 && (
            <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-4 h-4 px-1 text-[10px] font-extrabold text-white bg-magenta rounded-full shadow-lg shadow-magenta/50 border border-black animate-pulse">
              {historyCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
};
