import React from 'react';

interface SearchOnlyArtworkProps {
  title: string;
  year?: number;
  className?: string;
}

/**
 * Honest artwork for a search-only title that has no trusted poster yet.
 * This is deliberately a branded title card, not invented movie artwork.
 */
export const SearchOnlyArtwork: React.FC<SearchOnlyArtworkProps> = ({ title, year, className = '' }) => {
  const initial = title.trim().charAt(0).toUpperCase() || '?';
  const displayYear = year && year > 0 ? String(year) : 'Metadata pending';

  return (
    <div className={`relative h-full w-full overflow-hidden bg-gradient-to-br from-[#211039] via-[#120b24] to-[#080510] ${className}`}>
      <div className="absolute -right-16 -top-20 h-48 w-48 rounded-full bg-magenta/20 blur-3xl" />
      <div className="absolute -bottom-20 -left-10 h-44 w-44 rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.08)_1px,transparent_1px)] bg-[size:18px_18px] opacity-30" />

      <div className="relative z-10 flex h-full flex-col justify-between p-5">
        <div className="flex items-center justify-between gap-3 text-[10px] font-extrabold uppercase tracking-[0.18em] text-magenta-200">
          <span>Viewmaxxing</span>
          <span className="rounded-md border border-magenta/40 bg-magenta/15 px-2 py-1 text-magenta-100">Search only</span>
        </div>

        <div className="my-auto flex flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-magenta/50 bg-magenta/20 font-display text-3xl font-extrabold text-magenta-100 shadow-xl shadow-magenta/25">
            {initial}
          </div>
          <h4 className="max-w-full font-display text-base font-bold leading-tight text-white line-clamp-4">
            {title}
          </h4>
          <span className="rounded-full border border-white/15 bg-black/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-300">
            Cover artwork pending
          </span>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-3 text-[10px] font-mono text-gray-300">
          <span>{displayYear}</span>
          <span>Playback pending</span>
        </div>
      </div>
    </div>
  );
};
