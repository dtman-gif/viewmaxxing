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

  useEffect(() => {
    try {
      localStorage.setItem('vm_pc_history', JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  const featuredItems = getFeaturedItems();
  const [featuredIndex, setFeaturedIndex] = useState<number>(0);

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
        item.genres.some(genre => genre.toLowerCase().includes(g))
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
    }
    return 0;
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
    <div className="flex flex-col min-h-screen bg-bg text-gray-100 selection:bg-magenta selection:text-white">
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
        <Sidebar activeTab={activeTab} onTabChange={handleTabChange} />

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-6 space-y-8">
          {/* Featured Hero Banner Carousel */}
          {!searchQuery && activeCategory === 'All' && currentFeatured && (
            <div className="relative w-full h-80 md:h-96 rounded-2xl overflow-hidden glass-panel border border-magenta/30 shadow-2xl group transition-all duration-500">
              <img
                src={currentFeatured.backdrop || currentFeatured.poster}
                alt={currentFeatured.title}
                className="w-full h-full object-cover object-center transition-all duration-700 scale-100 group-hover:scale-105"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = currentFeatured.poster;
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/60 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/50 to-transparent" />

              {/* Carousel Controls */}
              <div className="absolute top-4 right-4 z-10 flex items-center space-x-2">
                <button
                  onClick={() => setFeaturedIndex(prev => (prev - 1 + featuredItems.length) % featuredItems.length)}
                  aria-label="Previous Featured Media"
                  className="p-2 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-white hover:bg-magenta transition shadow-lg text-xs font-bold"
                  title="Previous Featured"
                >
                  ◀ PREV
                </button>
                <button
                  onClick={() => setFeaturedIndex(prev => (prev + 1) % featuredItems.length)}
                  aria-label="Next Featured Media"
                  className="p-2 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 text-white hover:bg-magenta transition shadow-lg text-xs font-bold"
                  title="Next Featured"
                >
                  NEXT ▶
                </button>
              </div>

              {/* Bottom Details Overlay */}
              <div className="absolute bottom-6 left-6 md:bottom-8 md:left-8 max-w-xl space-y-3 z-10">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-md bg-gradient-to-r from-magenta to-purple-600 text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-magenta/40 animate-pulse">
                    Featured 🔥
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md bg-white/10 backdrop-blur-md text-xs font-bold text-white border border-white/20">
                    {currentFeatured.kind === 'Movie' ? '🎬 Blockbuster Movie' : currentFeatured.kind === 'Anime' ? '⚔️ Top Anime' : '📺 Hit TV Series'}
                  </span>
                  <span className="text-xs text-yellow-400 font-bold flex items-center gap-1">
                    <span>★</span>
                    <span>{currentFeatured.rating}</span>
                  </span>
                  <span className="text-xs text-gray-300">•</span>
                  <span className="text-xs text-gray-300 font-mono">{currentFeatured.year}</span>
                </div>

                <h2 className="font-display font-extrabold text-3xl md:text-5xl text-white tracking-tight drop-shadow-md">
                  {currentFeatured.title}
                </h2>

                <p className="text-xs md:text-sm text-gray-300 line-clamp-2 leading-relaxed max-w-lg">
                  {currentFeatured.synopsis}
                </p>

                <div className="flex items-center space-x-3 pt-2">
                  <button
                    onClick={() => handlePlayMedia(currentFeatured)}
                    className="flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-magenta to-purple-600 text-white font-bold text-sm shadow-lg shadow-magenta/40 hover:scale-105 transition-transform"
                  >
                    <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>Watch Now</span>
                  </button>
                  <button
                    onClick={() => setSelectedMedia(currentFeatured)}
                    className="px-5 py-2.5 rounded-xl bg-panel/80 border border-border text-gray-300 text-sm font-semibold hover:text-white hover:border-magenta transition"
                  >
                    View Details
                  </button>
                </div>
              </div>

              {/* Carousel Pagination Dots */}
              <div className="absolute bottom-4 right-6 z-10 hidden sm:flex items-center space-x-1.5">
                {featuredItems.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setFeaturedIndex(idx)}
                    className={`h-2.5 rounded-full transition-all ${
                      idx === featuredIndex ? 'bg-magenta w-6 shadow-md shadow-magenta/50' : 'bg-white/40 w-2.5 hover:bg-white/70'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Media Grid Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-xl text-white">
                {searchQuery
                  ? `Search Results for "${searchQuery}"`
                  : activeCategory === 'All'
                  ? 'Popular Shows & Movies'
                  : activeCategory}
              </h3>
            </div>

            {/* Filter & Sort Bar */}
            <FilterBar
              sortBy={sortBy}
              onSortChange={setSortBy}
              selectedGenre={selectedGenre}
              onGenreChange={setSelectedGenre}
              totalCount={mediaItems.length}
              activeCategory={activeCategory}
            />

            {mediaItems.length === 0 ? (
              <div className="text-center py-16 glass-panel rounded-2xl border border-border">
                <p className="text-gray-400 text-sm">No titles matched your search.</p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('All');
                  }}
                  className="mt-3 px-4 py-2 rounded-xl bg-magenta/20 text-magenta border border-magenta/30 text-xs font-semibold hover:bg-magenta hover:text-white transition-colors"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 md:gap-5">
                {mediaItems.map(item => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    onClick={selected => setSelectedMedia(selected)}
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
