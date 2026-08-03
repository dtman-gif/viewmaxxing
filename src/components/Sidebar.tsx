import React from 'react';

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onTabChange }) => {
  const navItems = [
    { id: 'home', label: 'Home', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
    { id: 'movies', label: 'Movies', icon: 'M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z' },
    { id: 'tv', label: 'TV Shows', icon: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z' },
    { id: 'anime', label: 'Anime', icon: 'M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
    { id: 'history', label: 'Watch History', icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' },
  ];

  return (
    <aside className="w-60 h-[calc(100vh-73px)] border-r border-border bg-panel/40 p-4 flex flex-col justify-between hidden lg:flex">
      <div className="space-y-1">
        <p className="px-3 text-[11px] font-semibold tracking-wider text-gray-500 uppercase mb-3">
          Discover
        </p>
        {navItems.map(item => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onTabChange(item.id)}
              className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                isActive
                  ? 'bg-gradient-to-r from-magenta/20 to-transparent text-magenta border-l-2 border-magenta'
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <svg className={`w-5 h-5 ${isActive ? 'text-magenta' : 'text-gray-400'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="p-3 glass-panel rounded-xl border border-magenta/20">
        <div className="flex items-center space-x-2 text-xs font-medium text-cyan mb-1">
          <span className="w-2 h-2 rounded-full bg-cyan animate-pulse" />
          <span>Pop-up Protection Active</span>
        </div>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          Single-window playback guard enabled; verified mirrors stay in this app.
        </p>
      </div>
    </aside>
  );
};
