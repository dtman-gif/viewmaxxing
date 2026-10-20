import React, { useEffect, useState } from 'react';
import { Season, Episode } from '../types/media';

interface SeasonEpisodePickerProps {
  seasons: Season[];
  mediaId: string;
  watchedKeys: ReadonlySet<string>;
  onSelectEpisode: (seasonNumber: number, episodeNumber: number, episode: Episode) => void;
  onToggleWatched: (seasonNumber: number, episodeNumber: number) => void;
  activeSeason?: number;
  activeEpisode?: number;
  playbackBlocked?: boolean;
  playbackBlockMessage?: string;
}

export const SeasonEpisodePicker: React.FC<SeasonEpisodePickerProps> = ({
  seasons,
  mediaId,
  watchedKeys,
  onSelectEpisode,
  onToggleWatched,
  activeSeason = 1,
  activeEpisode = 1,
  playbackBlocked = false,
  playbackBlockMessage = 'New playback is temporarily unavailable while approved provider routes recover.',
}) => {
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(activeSeason);

  useEffect(() => {
    setSelectedSeasonNum(activeSeason);
  }, [activeSeason]);

  const currentSeason = seasons.find(s => s.seasonNumber === selectedSeasonNum) || seasons[0];
  const getEpisodeKey = (seasonNumber: number, episodeNumber: number) =>
    `${mediaId}:s${seasonNumber}e${episodeNumber}`;
  const isSeasonComplete = (season: Season) =>
    season.episodes.length > 0 && season.episodes.every(ep =>
      ep.playbackAvailable !== false && watchedKeys.has(getEpisodeKey(season.seasonNumber, ep.episodeNumber))
    );
  const availableEpisodesInCurrentSeason = currentSeason?.episodes.filter(ep => ep.playbackAvailable !== false) || [];
  const unavailableEpisodesInCurrentSeason = currentSeason?.episodes.length
    ? currentSeason.episodes.length - availableEpisodesInCurrentSeason.length
    : 0;
  const watchedInCurrentSeason = availableEpisodesInCurrentSeason.filter(ep =>
    watchedKeys.has(getEpisodeKey(currentSeason.seasonNumber, ep.episodeNumber))
  ).length || 0;

  if (!seasons || seasons.length === 0) {
    return (
      <div className="text-gray-400 text-sm py-4">No season data available.</div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Season Selector Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 pb-1">
        {seasons.map(s => {
          const isSelected = s.seasonNumber === selectedSeasonNum;
          const isComplete = isSeasonComplete(s);
          return (
            <button
              key={s.seasonNumber}
              onClick={() => setSelectedSeasonNum(s.seasonNumber)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
                isSelected
                  ? isComplete
                    ? 'bg-gradient-to-r from-emerald-500/40 to-emerald-700/30 text-emerald-100 shadow-md shadow-emerald-500/20 border border-emerald-400/70'
                    : 'bg-gradient-to-r from-magenta to-purple-600 text-white shadow-md shadow-magenta/30 border border-magenta/50'
                  : isComplete
                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/20'
                  : 'bg-panel/80 text-gray-400 border border-border hover:text-white hover:border-gray-500'
              }`}
            >
              <span>{s.title} ({s.episodeCount} Eps)</span>
              {isComplete && <span className="ml-1" aria-label="Season complete">✓</span>}
            </button>
          );
        })}
      </div>

      {/* Episode Grid / List */}
      <div className="flex items-center justify-between text-[11px] font-mono text-gray-400">
        <span>{currentSeason?.title || `Season ${selectedSeasonNum}`}</span>
        <span className={availableEpisodesInCurrentSeason.length > 0 && watchedInCurrentSeason === availableEpisodesInCurrentSeason.length && unavailableEpisodesInCurrentSeason === 0 ? 'text-emerald-300 font-bold' : ''}>
          {watchedInCurrentSeason}/{currentSeason?.episodeCount || 0} watched
          {unavailableEpisodesInCurrentSeason > 0 && ` · ${unavailableEpisodesInCurrentSeason} unavailable`}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 max-h-80 overflow-y-auto pr-2">
        {currentSeason?.episodes.map(ep => {
          const isActive =
            selectedSeasonNum === activeSeason && ep.episodeNumber === activeEpisode;
          const isAvailable = ep.playbackAvailable !== false;
          const canPlay = isAvailable && !playbackBlocked;
          const isWatched = watchedKeys.has(getEpisodeKey(selectedSeasonNum, ep.episodeNumber));
          const isFiller = ep.isFiller === true;
          const isSubOnly = Boolean(ep.verifiedAudio && ep.verifiedAudio.length === 1 && ep.verifiedAudio[0] === 'sub');
          const isDubReady = Boolean(ep.verifiedAudio && ep.verifiedAudio.includes('dub'));
          const stateLabel = !isAvailable
            ? 'Unavailable'
            : playbackBlocked
            ? 'Temporarily unavailable'
            : isSubOnly
            ? (isWatched ? 'Watched · Japanese Sub (Dub coming soon)' : 'Japanese Sub (Dub coming soon)')
            : isDubReady
            ? (isWatched ? 'Watched · Dub & Sub' : 'Dub & Sub Ready')
            : isWatched
            ? 'Watched'
            : isFiller
            ? 'Filler'
            : 'Unwatched';
          return (
            <div
              key={ep.id}
              className={`group flex items-stretch rounded-xl border text-left transition-all duration-200 overflow-hidden ${
                !isAvailable
                  ? 'bg-red-500/5 border-red-500/25 text-gray-500'
                  : isWatched
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-50'
                  : isFiller
                  ? 'bg-amber-500/10 border-amber-400/40 text-amber-50'
                  : isSubOnly
                  ? 'bg-amber-500/[0.04] border-amber-400/30 text-amber-100 hover:border-amber-400/60'
                  : isActive
                  ? 'bg-white/[0.06] border-magenta text-white shadow-sm shadow-magenta/20'
                  : 'bg-white/[0.025] border-white/[0.08] text-gray-400 hover:bg-white/[0.06] hover:border-magenta/50 hover:text-white'
              }`}
            >
              <button
                type="button"
                disabled={!canPlay}
                onClick={() => onSelectEpisode(selectedSeasonNum, ep.episodeNumber, ep)}
                aria-label={canPlay
                  ? `Play ${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber}: ${ep.title || `Episode ${ep.episodeNumber}`}`
                  : `${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber} ${!isAvailable ? 'unavailable' : 'temporarily unavailable'}`}
                title={!isAvailable ? `${ep.title || `Episode ${ep.episodeNumber}`} · No verified playback route` : playbackBlocked ? playbackBlockMessage : `${ep.title || `Episode ${ep.episodeNumber}`} · ${stateLabel}`}
                className="flex min-w-0 flex-1 items-center justify-between p-3 text-left disabled:cursor-not-allowed"
              >
                <div className="flex items-center space-x-3 overflow-hidden">
                  <div
                    className={`flex items-center justify-center w-8 h-8 rounded-lg text-xs font-bold shrink-0 ${
                      !isAvailable
                        ? 'bg-red-500/10 text-red-300'
                        : isWatched
                        ? 'bg-emerald-500/30 text-emerald-200'
                        : isFiller
                        ? 'bg-amber-500/20 text-amber-200'
                        : isSubOnly
                        ? 'bg-amber-500/20 text-amber-300'
                        : isActive
                        ? 'bg-white/10 text-gray-200'
                        : 'bg-white/[0.08] text-gray-400 group-hover:text-white'
                    }`}
                  >
                    {ep.episodeNumber}
                  </div>
                  <div className="truncate">
                    <div className="flex items-center gap-1.5 truncate">
                      <p className="text-xs font-medium truncate">{ep.title}</p>
                      {isSubOnly && (
                        <span className="shrink-0 rounded px-1.5 py-0.5 text-[8px] font-bold bg-amber-400/20 text-amber-200 border border-amber-400/30">
                          Sub (Dub airing weekly)
                        </span>
                      )}
                      {isDubReady && (
                        <span className="shrink-0 rounded px-1.5 py-0.5 text-[8px] font-bold bg-cyan/20 text-cyan border border-cyan/30">
                          Dub
                        </span>
                      )}
                    </div>
                    <p className={`text-[10px] font-mono ${!isAvailable ? 'text-red-300' : isWatched ? 'text-emerald-300' : isFiller ? 'text-amber-300' : isSubOnly ? 'text-amber-300/80' : 'text-gray-500'}`}>
                      S{selectedSeasonNum} E{ep.episodeNumber} · {stateLabel}
                    </p>
                  </div>
                </div>

                <svg
                  className={`w-4 h-4 shrink-0 transition-transform ${
                    !isAvailable
                      ? 'text-red-300'
                      : isWatched
                      ? 'text-emerald-300'
                      : isFiller
                      ? 'text-amber-300'
                      : isActive
                      ? 'text-magenta'
                      : 'text-gray-500 group-hover:text-white group-hover:translate-x-0.5'
                  }`}
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d={isAvailable ? 'M8 5v14l11-7z' : 'M12 8v8m-4-4h8'} />
                </svg>
              </button>
              <button
                type="button"
                disabled={!isAvailable}
                onClick={() => onToggleWatched(selectedSeasonNum, ep.episodeNumber)}
                aria-label={!isAvailable
                  ? `${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber} unavailable`
                  : isWatched
                  ? `Mark ${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber} unwatched`
                  : `Mark ${currentSeason?.title || `Season ${selectedSeasonNum}`}, episode ${ep.episodeNumber} watched`}
                title={!isAvailable ? 'No verified playback route' : isWatched ? 'Mark unwatched' : 'Mark watched'}
                className={`w-10 shrink-0 border-l px-2 text-sm font-bold transition disabled:cursor-not-allowed ${!isAvailable ? 'border-red-500/20 text-red-300' : isWatched ? 'border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20' : isFiller ? 'border-amber-500/30 text-amber-300 hover:bg-amber-500/20' : 'border-white/[0.08] text-gray-500 hover:bg-white/10 hover:text-white'}`}
              >
                {!isAvailable ? '—' : isWatched ? '✓' : isFiller ? '•' : '○'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
