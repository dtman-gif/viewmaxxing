import React, { useEffect, useState } from 'react';
import { Season, Episode } from '../types/media';

interface SeasonEpisodePickerProps {
  seasons: Season[];
  onSelectEpisode: (seasonNumber: number, episodeNumber: number, episode: Episode) => void;
  activeSeason?: number;
  activeEpisode?: number;
}

export const SeasonEpisodePicker: React.FC<SeasonEpisodePickerProps> = ({
  seasons,
  onSelectEpisode,
  activeSeason = 1,
  activeEpisode = 1,
}) => {
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(activeSeason);

  useEffect(() => {
    setSelectedSeasonNum(activeSeason);
  }, [activeSeason]);

  const currentSeason = seasons.find(s => s.seasonNumber === selectedSeasonNum) || seasons[0];

  if (!seasons || seasons.length === 0) {
    return (
      <div className="text-gray-400 text-sm py-4">No season data available.</div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Season Selector Tabs */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-2 scrollbar-thin">
        {seasons.map(s => {
          const isSelected = s.seasonNumber === selectedSeasonNum;
          return (
            <button
              key={s.seasonNumber}
              onClick={() => setSelectedSeasonNum(s.seasonNumber)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
                isSelected
                  ? 'bg-gradient-to-r from-magenta to-purple-600 text-white shadow-md shadow-magenta/30 border border-magenta/50'
                  : 'bg-panel/80 text-gray-400 border border-border hover:text-white hover:border-gray-500'
              }`}
            >
              {s.title} ({s.episodeCount} Eps)
            </button>
          );
        })}
      </div>

      {/* Episode Grid / List */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 max-h-80 overflow-y-auto pr-2">
        {currentSeason?.episodes.map(ep => {
          const isActive =
            selectedSeasonNum === activeSeason && ep.episodeNumber === activeEpisode;
          return (
            <button
              key={ep.id}
              onClick={() => onSelectEpisode(selectedSeasonNum, ep.episodeNumber, ep)}
              aria-label={`Play ${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber}: ${ep.title || `Episode ${ep.episodeNumber}`}`}
              title={ep.title || `Episode ${ep.episodeNumber}`}
              className={`group flex items-center justify-between p-3 rounded-xl border text-left transition-all duration-200 ${
                isActive
                  ? 'bg-magenta/20 border-magenta text-white shadow-sm shadow-magenta/20'
                  : 'bg-panel/60 border-border text-gray-300 hover:bg-panel hover:border-magenta/50 hover:text-white'
              }`}
            >
              <div className="flex items-center space-x-3 overflow-hidden">
                <div
                  className={`flex items-center justify-center w-8 h-8 rounded-lg text-xs font-bold shrink-0 ${
                    isActive ? 'bg-magenta text-white' : 'bg-border/60 text-gray-400 group-hover:text-white'
                  }`}
                >
                  {ep.episodeNumber}
                </div>
                <div className="truncate">
                  <p className="text-xs font-medium truncate">{ep.title}</p>
                  <p className="text-[10px] text-gray-400 font-mono">
                    S{selectedSeasonNum} E{ep.episodeNumber}
                  </p>
                </div>
              </div>

              <svg
                className={`w-4 h-4 shrink-0 transition-transform ${
                  isActive ? 'text-magenta' : 'text-gray-500 group-hover:text-white group-hover:translate-x-0.5'
                }`}
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
};
