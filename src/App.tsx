import { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MediaCard } from './components/MediaCard';
import { FilterBar } from './components/FilterBar';
import { MediaDetailsModal } from './components/MediaDetailsModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { WatchHistoryModal } from './components/WatchHistoryModal';
import { MediaItem, Episode, WatchProgress } from './types/media';
import {
  searchCatalog,
  getFeaturedItems,
  getPopularityScore,
  getMediaById,
  DIGGYS_FAVORITES_ORDER,
  DIGGYS_ANIME_FAVORITES_ORDER,
  DIGGYS_TV_FAVORITES_ORDER,
  DIGGYS_MOVIES_FAVORITES_ORDER,
} from './services/mediaService';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('home');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('popular');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  // Selected media for Details Modal
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);

  // Playing state for Video Player Modal
  const [playingState, setPlayingState] = useState<{
    item: MediaItem;
    seasonNumber: number;
    episodeNumber: number;
    episode?: Episode;
  } | null>(null);

  // Watch History
  const [history, setHistory] = useState<WatchProgress[]>(() => {
    try {
      const saved = localStorage.getItem('vm_pc_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [hiddenMediaIds, setHiddenMediaIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vm_pc_hidden_media');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showHidden, setShowHidden] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem('vm_pc_history', JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem('vm_pc_hidden_media', JSON.stringify(hiddenMediaIds));
    } catch {
      // Ignore quota errors
    }
  }, [hiddenMediaIds]);

  const catalogCounts = {
    total: searchCatalog('', 'All').length,
    movies: searchCatalog('', 'Movies').length,
    series: searchCatalog('', 'TV Shows').length,
    anime: searchCatalog('', 'Anime').length,
  };
  const hiddenIdSet = new Set(hiddenMediaIds);
  const featuredItems = getFeaturedItems(activeCategory)
    .filter(item => showHidden || !hiddenIdSet.has(item.id));
  const [featuredIndex, setFeaturedIndex] = useState<number>(0);

  // Reset featured index when category changes
  useEffect(() => {
    setFeaturedIndex(0);
  }, [activeCategory]);

  useEffect(() => {
    setFeaturedIndex(previous => featuredItems.length ? Math.min(previous, featuredItems.length - 1) : 0);
  }, [featuredItems.length]);

  useEffect(() => {
    if (featuredItems.length <= 1) return;
    const timer = setInterval(() => {
      setFeaturedIndex(prev => (prev + 1) % featuredItems.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [featuredItems.length]);

  const currentFeatured = featuredItems[featuredIndex] || featuredItems[0];

  // Handle Tab / Category Sync
  const handleCategoryChange = (cat: string) => {
    setActiveCategory(cat);
    setSelectedGenre('All');
    if (sortBy === 'diggys-favorites') setSortBy('popular');
    if (cat === 'Movies') setActiveTab('movies');
    else if (cat === 'TV Shows') setActiveTab('tv');
    else if (cat === 'Anime') setActiveTab('anime');
    else setActiveTab('home');
  };

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setSelectedGenre('All');
    if (sortBy === 'diggys-favorites') setSortBy('popular');
    if (tab === 'movies') setActiveCategory('Movies');
    else if (tab === 'tv') setActiveCategory('TV Shows');
    else if (tab === 'anime') setActiveCategory('Anime');
    else if (tab === 'history') {
      setIsHistoryOpen(true);
      setActiveTab('home');
    } else setActiveCategory('All');
  };

  // Filtered and Sorted media items
  let mediaItems = searchCatalog(searchQuery, activeCategory);
  mediaItems = mediaItems.filter(item => showHidden || !hiddenIdSet.has(item.id));

  // Enforce strict category boundary
  if (activeCategory === 'Movies') {
    mediaItems = mediaItems.filter(item => item.kind === 'Movie');
  } else if (activeCategory === 'TV Shows') {
    mediaItems = mediaItems.filter(item => item.kind === 'Series');
  } else if (activeCategory === 'Anime') {
    mediaItems = mediaItems.filter(item => item.kind === 'Anime');
  }

  const getActiveFavoritesOrder = () => {
    if (activeCategory === 'Anime') return DIGGYS_ANIME_FAVORITES_ORDER;
    if (activeCategory === 'TV Shows') return DIGGYS_TV_FAVORITES_ORDER;
    if (activeCategory === 'Movies') return DIGGYS_MOVIES_FAVORITES_ORDER;
    return DIGGYS_FAVORITES_ORDER;
  };

  const activeFavoritesOrder = getActiveFavoritesOrder();

  if (selectedGenre !== 'All') {
    if (selectedGenre.includes("Diggy's Favorites")) {
      mediaItems = mediaItems.filter(item =>
        activeFavoritesOrder.includes(item.id)
      );
    } else {
      const g = selectedGenre.toLowerCase();
      mediaItems = mediaItems.filter(item =>
        item.genres.some(genre => {
          const gen = genre.toLowerCase();
          if (g.includes('marvel') || g.includes('mcu')) {
            return gen.includes('marvel') || gen.includes('mcu');
          }
          return gen.includes(g);
        })
      );
    }
  } else if (sortBy === 'diggys-favorites') {
    mediaItems = mediaItems.filter(item =>
      activeFavoritesOrder.includes(item.id)
    );
  }

  mediaItems = [...mediaItems].sort((a, b) => {
    if (sortBy === 'diggys-favorites' || selectedGenre.includes("Diggy's Favorites")) {
      const indexA = activeFavoritesOrder.indexOf(a.id);
      const indexB = activeFavoritesOrder.indexOf(b.id);
      if (indexA !== -1 && indexB !== -1) {
        return indexA - indexB;
      }
      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;
    }
    if (sortBy === 'newest') {
      return b.year - a.year;
    } else if (sortBy === 'oldest') {
      return a.year - b.year;
    } else if (sortBy === 'rating') {
      return (b.rating || 0) - (a.rating || 0);
    } else if (sortBy === 'title') {
      return a.title.localeCompare(b.title);
    } else if (sortBy === 'popular') {
      return getPopularityScore(b) - getPopularityScore(a);
    }
    return getPopularityScore(b) - getPopularityScore(a);
  });

  // Play Media Trigger
  const handlePlayMedia = (
    item: MediaItem,
    seasonNumber: number = 1,
    episodeNumber: number = 1,
    episode?: Episode
  ) => {
    const resolvedEpisode = episode || item.seasons
      ?.find(season => season.seasonNumber === seasonNumber)
      ?.episodes.find(candidate => candidate.episodeNumber === episodeNumber);
    setPlayingState({
      item,
      seasonNumber,
      episodeNumber,
      episode: resolvedEpisode,
    });

    // Save to Watch History
    setHistory(prev => {
      const filtered = prev.filter(h => h.mediaId !== item.id);
      return [
        {
          mediaId: item.id,
          title: item.title,
          poster: item.poster,
          kind: item.kind,
          seasonNumber,
          episodeNumber,
          episodeTitle: resolvedEpisode?.title || `Episode ${episodeNumber}`,
          timestamp: Date.now(),
        },
        ...filtered,
      ];
    });
  };

  const handleToggleHidden = (item: MediaItem) => {
    const isCurrentlyHidden = hiddenIdSet.has(item.id);
    setHiddenMediaIds(previous => isCurrentlyHidden
      ? previous.filter(id => id !== item.id)
      : [...previous, item.id]
    );
    if (!isCurrentlyHidden && !showHidden && selectedMedia?.id === item.id) {
      setSelectedMedia(null);
    }
  };

  // Handle Next Episode
  const handleNextEpisode = () => {
    if (!playingState || !playingState.item.seasons) return;
    const { item, seasonNumber, episodeNumber } = playingState;
    const seasons = item.seasons;
    if (!seasons) return;

    const currentSeasonObj = seasons.find(s => s.seasonNumber === seasonNumber);
    if (!currentSeasonObj) return;

    if (episodeNumber < currentSeasonObj.episodeCount) {
      const nextEpNum = episodeNumber + 1;
      const nextEp = currentSeasonObj.episodes.find(e => e.episodeNumber === nextEpNum);
      handlePlayMedia(item, seasonNumber, nextEpNum, nextEp);
    } else {
      // Check if next season exists
      const nextSeasonObj = seasons.find(s => s.seasonNumber === seasonNumber + 1);
      if (nextSeasonObj) {
        const nextEp = nextSeasonObj.episodes[0];
        handlePlayMedia(item, seasonNumber + 1, 1, nextEp);
      }
    }
  };

  // Handle Prev Episode
  const handlePrevEpisode = () => {
    if (!playingState || !playingState.item.seasons) return;
    const { item, seasonNumber, episodeNumber } = playingState;
    const seasons = item.seasons;
    if (!seasons) return;

    if (episodeNumber > 1) {
      const prevEpNum = episodeNumber - 1;
      const currentSeasonObj = seasons.find(s => s.seasonNumber === seasonNumber);
      const prevEp = currentSeasonObj?.episodes.find(e => e.episodeNumber === prevEpNum);
      handlePlayMedia(item, seasonNumber, prevEpNum, prevEp);
    }
  };

  return (
    <div className="flex flex-col min-h-screen ambient-bg text-gray-100 selection:bg-magenta selection:text-white">
      {/* Top Navbar */}
      <Navbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeCategory={activeCategory}
        onCategoryChange={handleCategoryChange}
        historyCount={history.length}
        onOpenHistory={() => setIsHistoryOpen(true)}
      />

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          catalogCounts={catalogCounts}
          hiddenCount={hiddenMediaIds.length}
          showHidden={showHidden}
          onToggleShowHidden={() => setShowHidden(previous => !previous)}
        />

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8">
          {/* Featured Hero Banner Carousel */}
          {!searchQuery && currentFeatured && (
            <div className="relative w-full h-[360px] sm:h-[420px] md:h-[480px] lg:h-[510px] rounded-3xl overflow-hidden glass-panel border border-white/[0.12] shadow-2xl group transition-all duration-500 bg-[#07040e]">
              <img
                src={currentFeatured.backdrop || currentFeatured.poster}
                alt={currentFeatured.title}
                className="w-full h-full object-cover object-[center_20%] transition-all duration-1000 ease-out scale-100 group-hover:scale-105"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = currentFeatured.poster;
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#07040e] via-[#07040e]/60 via-40% to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#07040e] via-[#07040e]/70 via-35% to-transparent" />
              <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#07040e]/60 to-transparent" />

              {/* Carousel Controls */}
              <div className="absolute top-4 right-4 z-10 flex items-center space-x-2">
                <button
                  onClick={() => setFeaturedIndex(prev => (prev - 1 + featuredItems.length) % featuredItems.length)}
                  aria-label="Previous Featured Media"
                  className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-white hover:bg-magenta hover:border-magenta transition shadow-xl text-xs font-bold flex items-center gap-1"
                  title="Previous Featured"
                >
                  <span>◀</span>
                  <span className="hidden sm:inline">PREV</span>
                </button>
                <button
                  onClick={() => setFeaturedIndex(prev => (prev + 1) % featuredItems.length)}
                  aria-label="Next Featured Media"
                  className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-white hover:bg-magenta hover:border-magenta transition shadow-xl text-xs font-bold flex items-center gap-1"
                  title="Next Featured"
                >
                  <span className="hidden sm:inline">NEXT</span>
                  <span>▶</span>
                </button>
              </div>

              {/* Bottom Details Overlay */}
              <div className="absolute bottom-6 left-6 md:bottom-8 md:left-8 max-w-2xl space-y-3 z-10 pr-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-lg bg-gradient-to-r from-magenta to-purple-600 text-white text-xs font-extrabold uppercase tracking-wider shadow-lg shadow-magenta/40 animate-pulse font-mono">
                    Featured 🔥
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-xs font-bold text-gray-200 border border-white/10 font-mono">
                    {currentFeatured.kind === 'Movie' ? '🎬 Blockbuster Movie' : currentFeatured.kind === 'Anime' ? '⚔️ Top Anime' : '📺 Hit TV Series'}
                  </span>
                  <span className="text-xs text-yellow-400 font-extrabold flex items-center gap-1 bg-black/60 backdrop-blur-md px-2 py-1 rounded-lg border border-white/10 font-mono">
                    <span>★</span>
                    <span>{currentFeatured.rating}</span>
                  </span>
                  <span className="text-xs text-gray-300 font-mono bg-black/60 backdrop-blur-md px-2 py-1 rounded-lg border border-white/10">
                    {currentFeatured.year}
                  </span>
                </div>

                <h2 className="font-display font-black text-2xl sm:text-4xl md:text-5xl text-white tracking-tight drop-shadow-2xl">
                  {currentFeatured.title}
                </h2>

                <p className="text-xs sm:text-sm text-gray-300 line-clamp-2 leading-relaxed max-w-xl font-normal drop-shadow">
                  {currentFeatured.synopsis}
                </p>

                <div className="flex items-center space-x-3 pt-2">
                  <button
                    onClick={() => handlePlayMedia(currentFeatured)}
                    className="flex items-center space-x-2 px-6 sm:px-7 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-r from-magenta via-fuchsia-600 to-purple-600 text-white font-extrabold text-sm shadow-xl shadow-magenta/40 hover:scale-105 hover:shadow-magenta/60 transition-all duration-200"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>Watch Now</span>
                  </button>
                  <button
                    onClick={() => setSelectedMedia(currentFeatured)}
                    className="px-5 sm:px-6 py-2.5 sm:py-3 rounded-2xl bg-black/50 backdrop-blur-md border border-white/20 text-gray-200 text-sm font-bold hover:text-white hover:border-magenta hover:bg-white/[0.08] transition shadow-lg"
                  >
                    View Details
                  </button>
                </div>
              </div>

              {/* Carousel Pagination Dots */}
              <div className="absolute bottom-6 right-6 z-10 hidden sm:flex items-center space-x-1.5 p-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/10">
                {featuredItems.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setFeaturedIndex(idx)}
                    aria-label={`Go to slide ${idx + 1}`}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      idx === featuredIndex ? 'bg-magenta w-6 shadow-md shadow-magenta/60' : 'bg-white/30 w-2 hover:bg-white/60'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Media Grid Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <span className="w-1.5 h-6 rounded-full bg-gradient-to-b from-magenta to-cyan" />
                <h3 className="font-display font-extrabold text-xl sm:text-2xl text-white tracking-tight">
                  {searchQuery
                    ? `Search Results for "${searchQuery}"`
                    : activeCategory === 'All'
                    ? 'Explore Full Catalog'
                    : activeCategory}
                </h3>
              </div>
            </div>

            {/* Filter & Sort Bar */}
            <FilterBar
              sortBy={sortBy}
              onSortChange={setSortBy}
              selectedGenre={selectedGenre}
              onGenreChange={setSelectedGenre}
              totalCount={mediaItems.length}
              activeCategory={activeCategory}
              hiddenCount={hiddenMediaIds.length}
              showHidden={showHidden}
              onToggleShowHidden={() => setShowHidden(previous => !previous)}
            />

            {mediaItems.length === 0 ? (
              <div className="text-center py-20 glass-panel rounded-3xl border border-white/[0.08] shadow-2xl">
                <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-magenta/10 border border-magenta/30 flex items-center justify-center text-magenta text-2xl">
                  🔍
                </div>
                <p className="text-gray-300 font-bold text-base">No titles matched your query.</p>
                <p className="text-gray-500 text-xs mt-1">Try searching for a different keyword or genre.</p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('All');
                    setSelectedGenre('All');
                    setSortBy('popular');
                  }}
                  className="mt-4 px-5 py-2.5 rounded-xl bg-magenta/20 text-magenta border border-magenta/30 text-xs font-bold hover:bg-magenta hover:text-white transition-all shadow-md shadow-magenta/20"
                >
                  Reset All Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5 md:gap-6">
                {mediaItems.map(item => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    onClick={selected => setSelectedMedia(selected)}
                    isHidden={hiddenIdSet.has(item.id)}
                    onToggleHidden={handleToggleHidden}
                  />
                ))}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Show/Movie Details Modal */}
      {selectedMedia && (
        <MediaDetailsModal
          item={selectedMedia}
          onClose={() => setSelectedMedia(null)}
          onPlay={(sNum = 1, eNum = 1, ep) => {
            handlePlayMedia(selectedMedia, sNum, eNum, ep);
          }}
          isHidden={hiddenIdSet.has(selectedMedia.id)}
          onToggleHidden={() => handleToggleHidden(selectedMedia)}
        />
      )}

      {/* Embedded Video Player Modal */}
      {playingState && (
        <VideoPlayerModal
          item={playingState.item}
          seasonNumber={playingState.seasonNumber}
          episodeNumber={playingState.episodeNumber}
          episode={playingState.episode}
          onClose={() => setPlayingState(null)}
          onNextEpisode={playingState.item.kind !== 'Movie' ? handleNextEpisode : undefined}
          onPrevEpisode={playingState.item.kind !== 'Movie' ? handlePrevEpisode : undefined}
        />
      )}

      {/* Watch History Drawer */}
      {isHistoryOpen && (
        <WatchHistoryModal
          history={history}
          onClose={() => setIsHistoryOpen(false)}
          onClear={() => setHistory([])}
          onRemoveItem={(index) => {
            setHistory(prev => prev.filter((_, idx) => idx !== index));
          }}
          onResume={h => {
            const media = getMediaById(h.mediaId);
            if (media) {
              setIsHistoryOpen(false);
              setSelectedMedia(media);
            }
          }}
        />
      )}
    </div>
  );
}
