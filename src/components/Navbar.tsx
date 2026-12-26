import React, { useEffect, useState } from 'react';
import { AccountUser } from '../services/accountService';
import { PlaybackState } from '../services/playbackStatusService';

const SEARCH_COMMIT_DELAY_MS = 120;

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
}

const SearchInput: React.FC<SearchInputProps> = ({ value, onChange }) => {
  const [draftQuery, setDraftQuery] = useState(value);

  useEffect(() => {
    setDraftQuery(value);
  }, [value]);

  useEffect(() => {
    if (draftQuery === value) return undefined;
    const timer = window.setTimeout(() => onChange(draftQuery), SEARCH_COMMIT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draftQuery, onChange, value]);

  const clearSearch = () => {
    setDraftQuery('');
    onChange('');
  };

  return (
    <div className="relative min-w-0 flex-1 md:w-48 md:flex-none sm:w-64 md:w-80">
      <input
        type="text"
        value={draftQuery}
        onChange={event => setDraftQuery(event.target.value)}
        placeholder="Search shows, movies, anime..."
        aria-label="Search shows, movies, and anime"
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
      {draftQuery ? (
        <button
          type="button"
          onClick={clearSearch}
          className="absolute right-2.5 top-2.5 text-xs text-gray-400 hover:text-white p-0.5 rounded-full hover:bg-white/10"
          title="Clear search"
          aria-label="Clear search"
        >
          ✕
        </button>
      ) : (
        <kbd className="hidden lg:block absolute right-2.5 top-2 text-[10px] font-mono text-gray-400 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded">
          /
        </kbd>
      )}
    </div>
  );
};

interface NavbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeCategory: string;
  onCategoryChange: (cat: string) => void;
  historyCount: number;
  onOpenHistory: () => void;
  onOpenPlaybackStatus: () => void;
  playbackStatusState: PlaybackState;
  playbackIssueCount: number;
  accountUser: AccountUser | null;
  onOpenAccount: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  searchQuery,
  onSearchChange,
  activeCategory,
  onCategoryChange,
  historyCount,
  onOpenHistory,
  onOpenPlaybackStatus,
  playbackStatusState,
  playbackIssueCount,
  accountUser,
  onOpenAccount,
}) => {
  const playbackLabel = playbackStatusState === 'down'
    ? 'Playback status: issues confirmed'
    : playbackStatusState === 'limited'
      ? 'Playback status: some titles are limited'
      : 'Playback status: no confirmed issues';
  const categories = [
    { id: 'All', label: 'All Library', icon: '🌌' },
    { id: 'Movies', label: 'Movies', icon: '🎬' },
    { id: 'TV Shows', label: 'TV Shows', icon: '📺' },
    { id: 'Anime', label: 'Anime', icon: '⚔️' },
  ];

  return (
    <header className="sticky top-0 z-40 flex flex-col gap-3 px-3 sm:px-6 py-3.5 glass-nav border-b border-white/[0.08] md:flex-row md:items-center md:justify-between">
      {/* Brand Logo */}
      <div className="flex min-w-0 items-center space-x-2.5 sm:space-x-3.5">
        <div className="relative group cursor-pointer flex items-center">
          <div className="absolute -inset-1 bg-gradient-to-r from-magenta to-cyan rounded-2xl blur-sm opacity-50 group-hover:opacity-100 transition duration-300" />
          <div className="relative flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-black/40 border border-white/15 p-1 backdrop-blur-md shadow-xl overflow-hidden group-hover:scale-105 transition-transform duration-200">
            <img
              src="/viewmaxxing-icon.png"
              alt="viewmaxxing logo"
              className="w-full h-full object-contain filter drop-shadow"
            />
          </div>
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="font-display font-extrabold text-lg sm:text-2xl tracking-tight bg-gradient-to-r from-white via-gray-100 to-magenta bg-clip-text text-transparent truncate">
              viewmaxxing
            </h1>
            <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-magenta/20 text-magenta border border-magenta/30 font-mono">
              PRO
            </span>
          </div>
          <p className="text-[10px] text-gray-400 font-mono tracking-wider uppercase hidden sm:block">
            Multi-Server Playback Suite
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
      <div className="flex w-full min-w-0 items-center space-x-2 sm:space-x-3 md:w-auto">
        <SearchInput value={searchQuery} onChange={onSearchChange} />

        {/* Watch History Drawer Trigger */}
        <button
          onClick={onOpenHistory}
          className="relative shrink-0 p-2 sm:p-2.5 rounded-xl glass-panel border border-white/[0.1] text-gray-300 hover:text-white hover:border-magenta/50 transition duration-200 shadow-md group touch-manipulation"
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
        <button
          onClick={onOpenPlaybackStatus}
          className="relative flex shrink-0 items-center gap-2 rounded-xl border border-white/[0.1] bg-black/20 p-2 text-gray-300 shadow-md transition duration-200 hover:border-cyan/50 hover:text-white sm:px-3 sm:py-2 touch-manipulation"
          title={`${playbackLabel}. Open playback pulse`}
          aria-label={`${playbackLabel}. Open playback pulse`}
        >
          <span className={`relative flex h-5 w-5 items-center justify-center rounded-full border ${playbackStatusState === 'down' ? 'border-rose-300/60 text-rose-200' : playbackStatusState === 'limited' ? 'border-amber-200/60 text-amber-100' : 'border-cyan/60 text-cyan-100'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${playbackStatusState === 'down' ? 'bg-rose-300' : playbackStatusState === 'limited' ? 'bg-amber-200' : 'bg-cyan'}`} />
          </span>
          <span className="hidden xl:inline text-xs font-bold">Playback</span>
          {playbackIssueCount > 0 && (
            <span aria-hidden="true" className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full border border-black bg-amber-200 px-1 text-[10px] font-extrabold text-[#24130a]">
              {playbackIssueCount}
            </span>
          )}
        </button>
        <button
          onClick={onOpenAccount}
          className="flex shrink-0 items-center gap-2 p-2 sm:px-3 sm:py-2 rounded-xl glass-panel border border-white/[0.1] text-gray-300 hover:text-white hover:border-cyan/50 transition duration-200 shadow-md touch-manipulation"
          title={accountUser ? `Account @${accountUser.handle}` : 'Guest mode — sign in to sync'}
          aria-label={accountUser ? `Open account @${accountUser.handle}` : 'Open account'}
        >
          <span className="flex items-center justify-center w-5 h-5 rounded-full bg-gradient-to-br from-cyan to-magenta text-[10px] font-extrabold text-white">
            {accountUser ? accountUser.handle.slice(0, 1).toUpperCase() : '◉'}
          </span>
          <span className="hidden xl:inline text-xs font-bold max-w-24 truncate">{accountUser ? `@${accountUser.handle}` : 'Account'}</span>
        </button>
      </div>

      {/* Mobile catalog sections. The desktop capsule is hidden on small screens,
          so keep the same navigation one thumb-swipe away on phones. */}
      <nav
        aria-label="Mobile catalog sections"
        className="-mx-1 grid w-[calc(100%+0.5rem)] grid-cols-4 gap-1 rounded-2xl border border-white/[0.08] bg-black/30 p-1 md:hidden"
      >
        {categories.map(cat => {
          const isActive = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onCategoryChange(cat.id)}
              aria-pressed={isActive}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-bold leading-tight transition-all touch-manipulation sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs ${
                isActive
                  ? 'bg-gradient-to-r from-magenta to-purple-600 text-white shadow-lg shadow-magenta/25 border border-magenta/40'
                  : 'border border-transparent text-gray-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span aria-hidden="true" className="text-base leading-none">{cat.icon}</span>
              <span className="max-w-full truncate">{cat.label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
};
