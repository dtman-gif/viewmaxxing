import React, { useEffect, useState } from 'react';
import {
  PlaybackPreferences,
  readPlaybackPreferences,
  subscribePlaybackPreferences,
  writePlaybackPreferences,
} from '../services/playbackPreferences';
import { DesktopUpdateControl } from './DesktopUpdateControl';

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  catalogCounts: {
    total: number;
    movies: number;
    series: number;
    anime: number;
  };
  historyCount: number;
  hiddenCount: number;
  showHidden: boolean;
  onToggleShowHidden: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  catalogCounts,
  historyCount,
  hiddenCount,
  showHidden,
  onToggleShowHidden,
}) => {
  const [playbackPreferences, setPlaybackPreferences] = useState<PlaybackPreferences>(() => readPlaybackPreferences());

  useEffect(() => subscribePlaybackPreferences(setPlaybackPreferences), []);

  const handleStartingVolumeChange = (value: number) => {
    const next = { ...playbackPreferences, volume: value };
    setPlaybackPreferences(next);
    writePlaybackPreferences(next);
  };

  const navItems = [
    {
      id: 'home',
      label: 'Home',
      badge: 'All',
      icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    },
    {
      id: 'movies',
      label: 'Movies',
      badge: String(catalogCounts.movies),
      icon: 'M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z',
    },
    {
      id: 'tv',
      label: 'TV Shows',
      badge: String(catalogCounts.series),
      icon: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
    },
    {
      id: 'anime',
      label: 'Anime',
      badge: String(catalogCounts.anime),
      icon: 'M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    },
    {
      id: 'history',
      label: 'Watch History',
      badge: 'Recent',
      icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
    },
    {
      id: 'settings',
      label: 'Settings',
      badge: 'Tools',
      icon: 'M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z M19.4 15a1.7 1.7 0 00.34 1.88l.06.06-1.7 1.7-.06-.06a1.7 1.7 0 00-1.88-.34 1.7 1.7 0 00-1.03 1.56V20h-2.4v-.2a1.7 1.7 0 00-1.03-1.56 1.7 1.7 0 00-1.88.34l-.06.06-1.7-1.7.06-.06A1.7 1.7 0 008.4 15a1.7 1.7 0 00-1.56-1.03H6v-2.4h.84A1.7 1.7 0 008.4 10a1.7 1.7 0 00-.34-1.88L8 8.06l1.7-1.7.06.06a1.7 1.7 0 001.88.34A1.7 1.7 0 0012.67 5.2V5h2.4v.2a1.7 1.7 0 001.03 1.56 1.7 1.7 0 001.88-.34l.06-.06 1.7 1.7-.06.06A1.7 1.7 0 0019.4 10a1.7 1.7 0 001.56 1.03H21v2.4h-.04A1.7 1.7 0 0019.4 15z',
    },
  ];

  return (
    <aside className="w-64 h-[calc(100vh-73px)] glass-sidebar p-4 flex flex-col justify-between hidden lg:flex select-none z-20">
      <div className="space-y-6">
        {/* Navigation Section */}
        <div>
          <div className="flex items-center justify-between px-3 mb-3">
            <span className="text-[11px] font-bold tracking-wider text-gray-400 uppercase font-mono">
              Explore Catalog
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-gray-400 font-mono">
              {catalogCounts.total} Titles
            </span>
          </div>

          <div className="space-y-1.5">
            {navItems.map(item => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onTabChange(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 group relative ${
                    isActive
                      ? 'bg-gradient-to-r from-magenta/25 via-magenta/15 to-transparent text-white border-l-4 border-magenta shadow-lg shadow-magenta/10'
                      : 'text-gray-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center space-x-3">
                    <div
                      className={`p-1.5 rounded-lg transition-colors ${
                        isActive
                          ? 'bg-magenta text-white shadow-md shadow-magenta/40'
                          : 'bg-white/5 text-gray-400 group-hover:text-white group-hover:bg-white/10'
                      }`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} />
                      </svg>
                    </div>
                    <span className="font-semibold">{item.label}</span>
                  </div>

                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full transition-colors ${
                      isActive
                        ? 'bg-magenta/30 text-magenta font-bold'
                        : 'bg-white/5 text-gray-500 group-hover:text-gray-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact quick start */}
        <div className="px-1">
          <div className="w-full rounded-2xl bg-gradient-to-br from-magenta/10 via-purple-950/25 to-cyan/10 border border-magenta/20 p-3 shadow-inner space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan font-mono">Quick start</p>
                <h2 className="mt-1 text-sm font-display font-extrabold text-white">Start watching faster</h2>
              </div>
              <span className="rounded-full border border-white/10 bg-black/20 px-2 py-0.5 text-[9px] font-mono text-gray-400">LOCAL</span>
            </div>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Resume a title or jump into movie night.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onTabChange('history')}
                className="flex min-w-0 items-center justify-between gap-1.5 rounded-xl border border-white/[0.08] bg-black/25 px-2.5 py-2 text-left text-[11px] font-bold text-gray-200 transition hover:border-magenta/50 hover:bg-magenta/10 hover:text-white"
                title="Open watch history"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <svg className="h-3.5 w-3.5 shrink-0 text-magenta" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="truncate">{historyCount > 0 ? 'Resume' : 'History'}</span>
                </span>
                {historyCount > 0 && <span className="rounded-full bg-magenta/20 px-1.5 py-0.5 text-[9px] text-magenta">{historyCount}</span>}
              </button>
              <button
                type="button"
                onClick={() => onTabChange('movies')}
                className="flex min-w-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/25 px-2.5 py-2 text-left text-[11px] font-bold text-gray-200 transition hover:border-cyan/50 hover:bg-cyan/10 hover:text-white"
                title="Browse movies"
              >
                <svg className="h-3.5 w-3.5 shrink-0 text-cyan" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
                </svg>
                <span className="truncate">Movie night</span>
              </button>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-black/20 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="viewmaxxing-start-volume" className="text-[10px] font-bold text-gray-300">
                  Starting volume
                </label>
                <span className="text-[10px] font-mono text-cyan">{Math.round(playbackPreferences.volume * 100)}%</span>
              </div>
              <input
                id="viewmaxxing-start-volume"
                type="range"
                min="0"
                max="100"
                step="5"
                value={Math.round(playbackPreferences.volume * 100)}
                onChange={(event) => handleStartingVolumeChange(Number(event.target.value) / 100)}
                aria-label="Default native playback volume"
                className="mt-1.5 h-1.5 w-full cursor-pointer accent-cyan"
                title="Choose the volume used when a native title starts"
              />
              <p className="mt-1 text-[9px] leading-relaxed text-gray-500">Used when the app owns the player.</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <p className="px-1 text-[10px] leading-relaxed text-gray-500">
          Availability can vary by title and country; the app will not pretend an unavailable route works.
        </p>
        <DesktopUpdateControl className="w-full" />
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={onToggleShowHidden}
            aria-pressed={showHidden}
            className="w-full px-3 py-2 rounded-xl text-xs font-bold text-gray-300 border border-white/[0.08] hover:border-magenta/40 hover:text-white transition"
          >
            {showHidden ? 'Hide marked titles' : `Show hidden titles (${hiddenCount})`}
          </button>
        )}
      </div>
    </aside>
  );
};
