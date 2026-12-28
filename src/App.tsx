import { lazy, Suspense, useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react';
import catalogAddedDates from './services/catalogAddedDates.json';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MediaCard } from './components/MediaCard';
import { FilterBar } from './components/FilterBar';
import { MediaItem, Episode, WatchProgress } from './types/media';
import { fetchLiveCatalogPulse, LiveCatalogSource } from './services/liveCatalogService';
import {
  fetchProviderHealth,
  getProviderPlaybackGate,
  ProviderHealthSnapshot,
} from './services/providerHealthService';
import {
  getPlaybackReport,
  getPlaybackStatusEventName,
} from './services/playbackStatusService';
import { DesktopUpdatePrompt } from './components/DesktopUpdatePrompt';
import { DesktopBetaBanner } from './components/DesktopBetaBanner';
import { SettingsPanel } from './components/SettingsPanel';
import { loadProviderRuntimeConfig } from './services/providerConfigService';
import { getLocalMediaById, listLocalLibrary, localEntryToMedia } from './services/localLibraryService';
import {
  AccountState,
  AccountUser,
  emptyAccountState,
  getCurrentAccount,
  loadAccountState,
  mergeAccountState,
  resetPassword,
  saveAccountState,
  signIn,
  signOut,
  signUp,
  deleteAccount,
  stateFromValues,
} from './services/accountService';
import {
  searchCatalog,
  getFeaturedItems,
  getPopularityScore,
  getRelatedMediaKey,
  getRelatedMediaPart,
  isAnimeMovie,
  deduplicateMediaItems,
  getMediaById,
  DIGGYS_FAVORITES_ORDER,
  DIGGYS_ANIME_FAVORITES_ORDER,
  DIGGYS_TV_FAVORITES_ORDER,
  DIGGYS_MOVIES_FAVORITES_ORDER,
} from './services/mediaService';

const GUEST_STORAGE_PREFIX = 'vm_pc_guest_';
const STATUS_CATALOG_ITEMS = searchCatalog('', 'All');
const CATALOG_COUNTS = {
  total: STATUS_CATALOG_ITEMS.length,
  movies: searchCatalog('', 'Movies').length,
  series: searchCatalog('', 'TV Shows').length,
  anime: searchCatalog('', 'Anime').length,
};
const CATALOG_ADDED_DATE = new Map(Object.entries(catalogAddedDates)
  .flatMap(([date, ids]) => ids.map(id => [id, date] as const)));

// Keep player and account surfaces out of the initial catalog bundle. These
// components are only needed after an explicit user action, and the player
// chunk also contains the heavier HLS runtime.
const MediaDetailsModal = lazy(() => import('./components/MediaDetailsModal').then(module => ({ default: module.MediaDetailsModal })));
const VideoPlayerModal = lazy(() => import('./components/VideoPlayerModal').then(module => ({ default: module.VideoPlayerModal })));
const WatchHistoryModal = lazy(() => import('./components/WatchHistoryModal').then(module => ({ default: module.WatchHistoryModal })));
const AccountModal = lazy(() => import('./components/AccountModal').then(module => ({ default: module.AccountModal })));
const PlaybackStatusPanel = lazy(() => import('./components/PlaybackStatusPanel').then(module => ({ default: module.PlaybackStatusPanel })));

function ModalLoadingState({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
    >
      <div className="rounded-2xl border border-white/15 bg-[#100b1d] px-5 py-4 text-sm font-semibold text-gray-200 shadow-2xl">
        {label}
      </div>
    </div>
  );
}

function readStored<T>(key: string, fallbackKey: string | null, fallback: T): T {
  try {
    const saved = localStorage.getItem(key) ?? (fallbackKey ? localStorage.getItem(fallbackKey) : null);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved) as T;
    return Array.isArray(fallback) && !Array.isArray(parsed) ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep playback usable when storage is disabled or full.
  }
}

function readAccountCache(userId: string): AccountState {
  const prefix = `vm_pc_account_${userId}_`;
  return stateFromValues(
    readStored<WatchProgress[]>(`${prefix}history`, null, []),
    readStored<string[]>(`${prefix}watched_episodes`, null, []),
    readStored<string[]>(`${prefix}hidden_media`, null, []),
  );
}

function clearStoredPrefix(prefix: string): void {
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith(prefix))
      .forEach(key => localStorage.removeItem(key));
  } catch {
    // Ignore storage cleanup errors.
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('home');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const isSearching = searchQuery !== deferredSearchQuery;
  const [sortBy, setSortBy] = useState<string>('popular');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const [accountUser, setAccountUser] = useState<AccountUser | null>(null);
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(false);
  const [accountRecoveryCode, setAccountRecoveryCode] = useState<string | null>(null);
  const [accountStatus, setAccountStatus] = useState<string>('Guest mode');
  const [accountServiceError, setAccountServiceError] = useState<string | null>(null);
  const [accountHydrated, setAccountHydrated] = useState<boolean>(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selected media for Details Modal
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);

  const liveCatalogSources: LiveCatalogSource[] = activeCategory === 'Movies'
    ? ['new', 'movies']
    : activeCategory === 'TV Shows'
    ? ['tv']
    : ['trending'];
  const liveCatalogSourceKey = liveCatalogSources.join(',');
  const [liveCatalogItems, setLiveCatalogItems] = useState<MediaItem[]>([]);
  const [providerHealth, setProviderHealth] = useState<ProviderHealthSnapshot | null>(null);
  const [isProviderHealthRefreshing, setIsProviderHealthRefreshing] = useState(false);
  const [providerHealthError, setProviderHealthError] = useState<string | null>(null);
  const providerHealthRefreshRef = useRef<((force?: boolean) => void) | null>(null);
  const providerHealthInFlightRef = useRef(false);
  const [isStatusOpen, setIsStatusOpen] = useState<boolean>(false);
  const [playbackStatusRevision, setPlaybackStatusRevision] = useState(0);
  const [localLibraryRevision, setLocalLibraryRevision] = useState(0);
  const searchActive = !!searchQuery;

  useEffect(() => {
    void loadProviderRuntimeConfig();
  }, []);

  useEffect(() => {
    const handleLocalLibraryChange = () => setLocalLibraryRevision(value => value + 1);
    window.addEventListener('viewmaxxing:local-library-changed', handleLocalLibraryChange);
    return () => window.removeEventListener('viewmaxxing:local-library-changed', handleLocalLibraryChange);
  }, []);

  const localLibraryItems = useMemo(
    () => listLocalLibrary().map(localEntryToMedia),
    [localLibraryRevision],
  );

  useEffect(() => {
    const handleStatusUpdate = () => setPlaybackStatusRevision(value => value + 1);
    const eventName = getPlaybackStatusEventName();
    window.addEventListener(eventName, handleStatusUpdate);
    const expiryTimer = window.setInterval(handleStatusUpdate, 60_000);
    return () => {
      window.removeEventListener(eventName, handleStatusUpdate);
      window.clearInterval(expiryTimer);
    };
  }, []);

  useEffect(() => {
    const enabled = !searchActive && activeCategory !== 'Anime';
    if (!enabled) {
      setLiveCatalogItems([]);
      return;
    }

    let cancelled = false;
    const refresh = async () => {
      const batches = await Promise.all(liveCatalogSources.map(source => fetchLiveCatalogPulse(source)));
      if (cancelled) return;
      const seen = new Set<string>();
      setLiveCatalogItems(batches.flat().filter(item => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      }));
    };
    void refresh();
    const refreshTimer = window.setInterval(() => { void refresh(); }, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [activeCategory, liveCatalogSourceKey, searchActive]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;

    const schedule = (snapshot: ProviderHealthSnapshot | null) => {
      if (cancelled) return;
      if (timer !== null) window.clearTimeout(timer);
      const delay = snapshot?.incident.scope === 'provider-network' ? 30_000 : 90_000;
      timer = window.setTimeout(() => {
        timer = null;
        void refresh(false);
      }, delay);
    };

    const refresh = async (force: boolean) => {
      if (cancelled || providerHealthInFlightRef.current) return;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      providerHealthInFlightRef.current = true;
      setIsProviderHealthRefreshing(true);
      try {
        const snapshot = await fetchProviderHealth({ force });
        if (cancelled) return;
        setProviderHealth(snapshot);
        setProviderHealthError(null);
        schedule(snapshot);
      } catch (error) {
        if (cancelled) return;
        setProviderHealthError(error instanceof Error ? error.message : 'The provider pulse could not be read.');
        // Keep the last known snapshot visible so a transient read failure
        // cannot make the status drawer look falsely clear.
        schedule(providerHealth);
      } finally {
        providerHealthInFlightRef.current = false;
        if (!cancelled) setIsProviderHealthRefreshing(false);
      }
    };

    providerHealthRefreshRef.current = (force = true) => { void refresh(force); };
    void refresh(false);
    return () => {
      cancelled = true;
      providerHealthRefreshRef.current = null;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  const handleRefreshProviderHealth = () => {
    providerHealthRefreshRef.current?.(true);
  };

  // Playing state for Video Player Modal
  const [playingState, setPlayingState] = useState<{
    item: MediaItem;
    seasonNumber: number;
    episodeNumber: number;
    episode?: Episode;
    resumeSeconds: number;
  } | null>(null);

  // Watch History
  const [history, setHistory] = useState<WatchProgress[]>(() => {
    return readStored<WatchProgress[]>(`${GUEST_STORAGE_PREFIX}history`, 'vm_pc_history', []);
  });
  const historyRef = useRef(history);
  historyRef.current = history;
  const [watchedKeys, setWatchedKeys] = useState<string[]>(() => {
    return readStored<string[]>(`${GUEST_STORAGE_PREFIX}watched_episodes`, 'vm_pc_watched_episodes', []);
  });
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [hiddenMediaIds, setHiddenMediaIds] = useState<string[]>(() => {
    return readStored<string[]>(`${GUEST_STORAGE_PREFIX}hidden_media`, 'vm_pc_hidden_media', []);
  });
  const [showHidden, setShowHidden] = useState<boolean>(false);

  const accountStoragePrefix = accountUser ? `vm_pc_account_${accountUser.id}_` : GUEST_STORAGE_PREFIX;

  useEffect(() => {
    writeStored(`${accountStoragePrefix}history`, history);
  }, [history, accountStoragePrefix]);

  useEffect(() => {
    writeStored(`${accountStoragePrefix}watched_episodes`, watchedKeys);
  }, [watchedKeys, accountStoragePrefix]);

  useEffect(() => {
    writeStored(`${accountStoragePrefix}hidden_media`, hiddenMediaIds);
  }, [hiddenMediaIds, accountStoragePrefix]);

  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        const user = await getCurrentAccount();
        if (cancelled) return;
        if (!user) {
          setAccountStatus('Guest mode');
          setAccountHydrated(true);
          return;
        }

        let merged = mergeAccountState(stateFromValues(historyRef.current, watchedKeys, hiddenMediaIds), readAccountCache(user.id));
        try {
          merged = mergeAccountState(merged, await loadAccountState());
          setAccountStatus('Synced');
        } catch {
          setAccountStatus('Local copy');
          setAccountServiceError('You are signed in, but sync is temporarily unavailable. Playback and your local copy still work.');
        }
        if (cancelled) return;
        merged = mergeAccountState(merged, stateFromValues(historyRef.current, watchedKeys, hiddenMediaIds));
        setAccountUser(user);
        setHistory(merged.history);
        setWatchedKeys(merged.watchedKeys);
        setHiddenMediaIds(merged.hiddenMediaIds);
        setAccountHydrated(true);
      } catch {
        if (!cancelled) {
          setAccountStatus('Guest mode');
          setAccountHydrated(true);
        }
      }
    };

    void restoreSession();
    return () => { cancelled = true; };
    // The initial local snapshot is intentionally captured once before any account session is restored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!accountUser || !accountHydrated) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      setAccountStatus('Syncing');
      void saveAccountState(stateFromValues(history, watchedKeys, hiddenMediaIds))
        .then(() => {
          setAccountStatus('Synced');
          setAccountServiceError(null);
        })
        .catch(() => {
          setAccountStatus('Local copy');
          setAccountServiceError('Sync is temporarily unavailable. Your local copy will retry automatically.');
        });
    }, 700);
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [accountUser, accountHydrated, history, watchedKeys, hiddenMediaIds]);

  const catalogCounts = CATALOG_COUNTS;
  const statusCatalogItems = STATUS_CATALOG_ITEMS;
  const playbackReport = useMemo(() => getPlaybackReport(statusCatalogItems), [playbackStatusRevision]);
  const playbackStatusState = playbackReport.downCount > 0
    ? 'down'
    : playbackReport.limitedCount > 0
    ? 'limited'
    : 'clear';
  const hiddenIdSet = useMemo(() => new Set(hiddenMediaIds), [hiddenMediaIds]);
  const playbackById = useMemo(() => new Map(playbackReport.titles.map(report => [report.item.id, report])), [playbackReport]);
  const featuredItems = useMemo(() => getFeaturedItems(activeCategory)
    // A route-shaped server is not enough for a Featured promise. If this
    // browser has recently confirmed every episode down, fail closed until a
    // later playback check clears the quarantine.
    .filter(item => playbackById.get(item.id)?.state !== 'down')
    .filter(item => showHidden || !hiddenIdSet.has(item.id)), [activeCategory, playbackById, showHidden, hiddenIdSet]);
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
  const providerPlaybackGate = getProviderPlaybackGate(providerHealth);
  const isPlaybackBlockedFor = (item?: MediaItem | null) =>
    providerPlaybackGate.mode === 'browse-only'
    && !item?.localFileId
    && !(item?.kind === 'Anime' && providerHealth?.policy.playbackMode !== 'browse-only');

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

  // Marvel & MCU is a cross-category collection. Keep the pill visible while
  // browsing TV Shows, but take the user to the movie view instead of applying
  // a movie-only genre to an already series-only result set.
  const handleGenreChange = (genre: string) => {
    setSelectedGenre(genre);
    const normalizedGenre = genre.toLowerCase();
    if (normalizedGenre.includes('marvel') || normalizedGenre.includes('mcu')) {
      setActiveCategory('Movies');
      setActiveTab('movies');
    }
  };

  // Filtered and Sorted media items
  const mediaItems = useMemo(() => {
    let mediaItems = deduplicateMediaItems([...searchCatalog(deferredSearchQuery, activeCategory), ...localLibraryItems]);
    const liveCatalogPriorityEnabled = !deferredSearchQuery && selectedGenre === 'All' && sortBy === 'popular';
    const liveDiscoveryItems = (deferredSearchQuery ? [] : liveCatalogItems).filter(item =>
      item.catalogOrigin === 'live'
        && (activeCategory === 'All' || activeCategory === 'Movies')
        && item.kind === 'Movie'
    );
    // Live discovery resolves known identities back to the curated catalog.
    // Keep those results as ranking input without rendering a second card.
    mediaItems = deduplicateMediaItems([...mediaItems, ...liveDiscoveryItems]);
    mediaItems = mediaItems.filter(item => showHidden || !hiddenIdSet.has(item.id));

    // Enforce strict category boundary
    if (activeCategory === 'Movies') {
      mediaItems = mediaItems.filter(item => item.kind === 'Movie' || isAnimeMovie(item));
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
        if (g === 'new releases') {
          mediaItems = mediaItems.filter(item => item.year >= new Date().getFullYear() - 1);
        } else {
          mediaItems = mediaItems.filter(item =>
            item.genres.some(genre => {
              const gen = genre.toLowerCase();
              if (g.includes('marvel') || g.includes('mcu')) {
                return gen.includes('marvel') || gen.includes('mcu');
              }
              if (g === 'anime movies') {
                return isAnimeMovie(item);
              }
              return gen.includes(g);
            })
          );
        }
      }
    } else if (sortBy === 'diggys-favorites') {
      mediaItems = mediaItems.filter(item =>
        activeFavoritesOrder.includes(item.id)
      );
    }

    const compareMediaItems = (a: MediaItem, b: MediaItem) => {
      if (sortBy === 'diggys-favorites' || selectedGenre.includes("Diggy's Favorites")) {
        const indexA = activeFavoritesOrder.indexOf(a.id);
        const indexB = activeFavoritesOrder.indexOf(b.id);
        if (indexA !== -1 && indexB !== -1) {
          return indexA - indexB;
        }
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
      }
      if (sortBy === 'recently-added') {
        const dateOrder = (CATALOG_ADDED_DATE.get(b.id) || '').localeCompare(CATALOG_ADDED_DATE.get(a.id) || '');
        return dateOrder || getPopularityScore(b) - getPopularityScore(a);
      }
      if (sortBy === 'newest') {
        const yearDiff = b.year - a.year;
        if (yearDiff !== 0) return yearDiff;
        if (getRelatedMediaKey(a) === getRelatedMediaKey(b)) {
          const partDiff = getRelatedMediaPart(b) - getRelatedMediaPart(a);
          if (partDiff !== 0) return partDiff;
        }
        return getPopularityScore(b) - getPopularityScore(a);
      } else if (sortBy === 'oldest') {
        const yearDiff = a.year - b.year;
        if (yearDiff !== 0) return yearDiff;
        if (getRelatedMediaKey(a) === getRelatedMediaKey(b)) {
          const partDiff = getRelatedMediaPart(a) - getRelatedMediaPart(b);
          if (partDiff !== 0) return partDiff;
        }
        return getPopularityScore(b) - getPopularityScore(a);
      } else if (sortBy === 'rating') {
        return ((b.rating || 0) - (a.rating || 0)) || (getPopularityScore(b) - getPopularityScore(a));
      } else if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      } else if (sortBy === 'popular') {
        return getPopularityScore(b) - getPopularityScore(a);
      }
      return getPopularityScore(b) - getPopularityScore(a);
    };

    // Keep explicit parts/seasons together while preserving the selected sort.
    // They remain separate MediaItems because each can have its own cover and
    // provider identity (for example, Solo Leveling Season 2).
    const relatedGroups = new Map<string, MediaItem[]>();
    mediaItems.forEach(item => {
      const key = getRelatedMediaKey(item);
      const group = relatedGroups.get(key) || [];
      group.push(item);
      relatedGroups.set(key, group);
    });

    // Keep the live catalog service as a ranking signal inside the main shelf.
    // An explicit search, genre, or sort choice always takes precedence.
    const liveCatalogRank = new Map<string, number>();
    if (liveCatalogPriorityEnabled) {
      liveCatalogItems
        .filter(item => {
          if (!showHidden && hiddenIdSet.has(item.id)) return false;
          if (activeCategory === 'Movies') return item.kind === 'Movie' || isAnimeMovie(item);
          if (activeCategory === 'TV Shows') return item.kind === 'Series';
          if (activeCategory === 'Anime') return item.kind === 'Anime';
          return true;
        })
        .forEach((item, index) => {
          const key = getRelatedMediaKey(item);
          if (!liveCatalogRank.has(key)) liveCatalogRank.set(key, index);
        });
    }

    if (sortBy === 'popular' || sortBy === 'diggys-favorites') {
      mediaItems = Array.from(relatedGroups.values())
        .sort((groupA, groupB) => {
          if (liveCatalogPriorityEnabled) {
            const rankA = liveCatalogRank.get(getRelatedMediaKey(groupA[0]));
            const rankB = liveCatalogRank.get(getRelatedMediaKey(groupB[0]));
            if (rankA !== rankB) {
              if (rankA === undefined) return 1;
              if (rankB === undefined) return -1;
              return rankA - rankB;
            }
          }
          const representativeA = [...groupA].sort(compareMediaItems)[0];
          const representativeB = [...groupB].sort(compareMediaItems)[0];
          return compareMediaItems(representativeA, representativeB);
        })
        .flatMap(group => [...group].sort((a, b) => {
          const partOrder = getRelatedMediaPart(a) - getRelatedMediaPart(b);
          return partOrder || compareMediaItems(a, b);
        }));
    } else {
      mediaItems = [...mediaItems].sort(compareMediaItems);
    }

    return mediaItems;
  }, [deferredSearchQuery, activeCategory, selectedGenre, sortBy, liveCatalogItems, showHidden, hiddenIdSet, localLibraryItems]);

  // Play Media Trigger
  const handlePlayMedia = (
    item: MediaItem,
    seasonNumber: number = 1,
    episodeNumber: number = 1,
    episode?: Episode
  ) => {
    if (isPlaybackBlockedFor(item)) {
      setIsStatusOpen(true);
      return;
    }
    if (item.catalogOrigin === 'pending') {
      setSelectedMedia(item);
      return;
    }
    const resolvedEpisode = episode || item.seasons
      ?.find(season => season.seasonNumber === seasonNumber)
      ?.episodes.find(candidate => candidate.episodeNumber === episodeNumber);
    if (resolvedEpisode?.playbackAvailable === false) {
      setSelectedMedia(item);
      return;
    }

    const previous = historyRef.current.find(entry => entry.mediaId === item.id
      && (item.kind === 'Movie' || (entry.seasonNumber === seasonNumber && entry.episodeNumber === episodeNumber)));
    const resumeSeconds = previous?.positionSeconds;
    setPlayingState({
      item,
      seasonNumber,
      episodeNumber,
      episode: resolvedEpisode,
      resumeSeconds: typeof resumeSeconds === 'number' && Number.isFinite(resumeSeconds) ? Math.max(0, resumeSeconds) : 0,
    });
  };

  // A failed attempt must not replace the last successfully watched episode.
  const savePlaybackProgress = (item: MediaItem, seasonNumber: number, episodeNumber: number, episode: Episode | undefined, positionSeconds: number) => {
    const entry: WatchProgress = {
      mediaId: item.id,
      title: item.title,
      poster: item.poster,
      kind: item.kind,
      seasonNumber,
      episodeNumber,
      episodeTitle: episode?.title || `Episode ${episodeNumber}`,
      positionSeconds,
      timestamp: Date.now(),
    };
    const next = [entry, ...historyRef.current.filter(previous => previous.mediaId !== item.id)].slice(0, 500);
    historyRef.current = next;
    writeStored(`${accountStoragePrefix}history`, next);
    setHistory(next);
  };

  const getWatchedKey = (item: MediaItem, seasonNumber = 1, episodeNumber = 1) =>
    item.kind === 'Movie'
      ? `${item.id}:movie`
      : `${item.id}:s${seasonNumber}e${episodeNumber}`;

  const isMarkedWatched = (item: MediaItem, seasonNumber = 1, episodeNumber = 1) =>
    watchedKeys.includes(getWatchedKey(item, seasonNumber, episodeNumber));

  const markWatched = (item: MediaItem, seasonNumber = 1, episodeNumber = 1) => {
    const key = getWatchedKey(item, seasonNumber, episodeNumber);
    setWatchedKeys(previous => previous.includes(key) ? previous : [...previous, key]);
  };

  const toggleWatched = (item: MediaItem, seasonNumber = 1, episodeNumber = 1) => {
    const key = getWatchedKey(item, seasonNumber, episodeNumber);
    setWatchedKeys(previous => previous.includes(key)
      ? previous.filter(existing => existing !== key)
      : [...previous, key]
    );
  };

  const handleToggleHidden = useCallback((item: MediaItem) => {
    const isCurrentlyHidden = hiddenIdSet.has(item.id);
    setHiddenMediaIds(previous => isCurrentlyHidden
      ? previous.filter(id => id !== item.id)
      : [...previous, item.id]
    );
    if (!isCurrentlyHidden && !showHidden && selectedMedia?.id === item.id) {
      setSelectedMedia(null);
    }
  }, [hiddenIdSet, showHidden, selectedMedia?.id]);

  // Handle Next Episode
  const handleNextEpisode = () => {
    if (!playingState || !playingState.item.seasons) return;
    const { item, seasonNumber, episodeNumber } = playingState;
    const seasons = item.seasons;
    if (!seasons) return;

    const currentSeasonObj = seasons.find(s => s.seasonNumber === seasonNumber);
    if (!currentSeasonObj) return;

    // Advancing is an explicit signal that the current episode was completed.
    // Embedded cross-origin players do not expose reliable timeupdate events.
    markWatched(item, seasonNumber, episodeNumber);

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

  const activateAccount = async (user: AccountUser, recoveryCode: string | null = null) => {
    const localState = mergeAccountState(stateFromValues(historyRef.current, watchedKeys, hiddenMediaIds), readAccountCache(user.id));
    let remoteState = emptyAccountState();
    let remoteAvailable = true;
    try {
      remoteState = await loadAccountState();
    } catch {
      remoteAvailable = false;
    }
    const merged = mergeAccountState(localState, remoteState);
    setAccountUser(user);
    setAccountRecoveryCode(recoveryCode);
    setHistory(merged.history);
    setWatchedKeys(merged.watchedKeys);
    setHiddenMediaIds(merged.hiddenMediaIds);
    setAccountHydrated(true);
    setAccountStatus(remoteAvailable ? 'Synced' : 'Local copy');
    setAccountServiceError(remoteAvailable ? null : 'Account created, but the server sync is temporarily unavailable. Your local copy will retry automatically.');
  };

  const handleAccountSignIn = async (handle: string, password: string) => {
    setAccountServiceError(null);
    const result = await signIn(handle, password);
    await activateAccount(result.user);
  };

  const handleAccountSignUp = async (handle: string, password: string): Promise<string | null> => {
    setAccountServiceError(null);
    const result = await signUp(handle, password);
    await activateAccount(result.user, result.recoveryCode);
    return result.recoveryCode;
  };

  const handleAccountReset = async (handle: string, recoveryCode: string, password: string) => {
    setAccountServiceError(null);
    const result = await resetPassword(handle, recoveryCode, password);
    await activateAccount(result.user);
  };

  const restoreGuestState = () => {
    setHistory(readStored<WatchProgress[]>(`${GUEST_STORAGE_PREFIX}history`, 'vm_pc_history', []));
    setWatchedKeys(readStored<string[]>(`${GUEST_STORAGE_PREFIX}watched_episodes`, 'vm_pc_watched_episodes', []));
    setHiddenMediaIds(readStored<string[]>(`${GUEST_STORAGE_PREFIX}hidden_media`, 'vm_pc_hidden_media', []));
  };

  const handleAccountSignOut = async () => {
    await signOut();
    clearStoredPrefix(accountStoragePrefix);
    setAccountUser(null);
    setAccountRecoveryCode(null);
    setAccountHydrated(true);
    setAccountStatus('Guest mode');
    setAccountServiceError(null);
    restoreGuestState();
  };

  const handleAccountDelete = async (password: string) => {
    await deleteAccount(password);
    clearStoredPrefix(accountStoragePrefix);
    setAccountUser(null);
    setAccountRecoveryCode(null);
    setAccountHydrated(true);
    setAccountStatus('Guest mode');
    setAccountServiceError(null);
    restoreGuestState();
  };

  const handleExportBackup = () => {
    const payload = {
      format: 'viewmaxxing-progress-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      history,
      watchedKeys,
      hiddenMediaIds,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `viewmaxxing-progress-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setAccountServiceError('Backup downloaded. Keep it somewhere private if it contains your viewing history.');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const payload = JSON.parse(await file.text()) as Partial<AccountState> & { format?: string };
      if (payload.format !== 'viewmaxxing-progress-backup' || !Array.isArray(payload.history) || !Array.isArray(payload.watchedKeys) || !Array.isArray(payload.hiddenMediaIds)) {
        throw new Error('That file is not a Viewmaxxing progress backup.');
      }
      const imported = stateFromValues(
        payload.history.filter(entry => entry && typeof entry === 'object' && typeof (entry as WatchProgress).mediaId === 'string') as WatchProgress[],
        payload.watchedKeys.filter(value => typeof value === 'string'),
        payload.hiddenMediaIds.filter(value => typeof value === 'string'),
      );
      const merged = mergeAccountState(stateFromValues(history, watchedKeys, hiddenMediaIds), imported);
      setHistory(merged.history);
      setWatchedKeys(merged.watchedKeys);
      setHiddenMediaIds(merged.hiddenMediaIds);
      setAccountServiceError(accountUser ? 'Backup imported and queued for account sync.' : 'Backup imported into guest mode.');
    } catch (error) {
      setAccountServiceError(error instanceof Error ? error.message : 'Could not import that backup.');
    }
  };

  return (
    <div className="flex flex-col min-h-screen ambient-bg text-gray-100 selection:bg-magenta selection:text-white">
      <DesktopBetaBanner />
      {/* Top Navbar */}
      <Navbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeCategory={activeCategory}
        onCategoryChange={handleCategoryChange}
        historyCount={history.length}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenPlaybackStatus={() => setIsStatusOpen(true)}
        playbackStatusState={playbackStatusState}
        playbackIssueCount={playbackReport.downCount + playbackReport.limitedCount}
        accountUser={accountUser}
        onOpenAccount={() => setIsAccountOpen(true)}
      />

      {isStatusOpen && (
        <Suspense fallback={<ModalLoadingState label="Loading playback status..." />}>
          <PlaybackStatusPanel
            items={statusCatalogItems}
            providerHealth={providerHealth}
            revision={playbackStatusRevision}
            onClose={() => setIsStatusOpen(false)}
            onRefreshProviderHealth={handleRefreshProviderHealth}
            isRefreshingProviderHealth={isProviderHealthRefreshing}
            providerHealthError={providerHealthError}
          />
        </Suspense>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          catalogCounts={catalogCounts}
          historyCount={history.length}
          hiddenCount={hiddenMediaIds.length}
          showHidden={showHidden}
          onToggleShowHidden={() => setShowHidden(previous => !previous)}
        />

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8">
          {activeTab === 'settings' ? <SettingsPanel /> : <>
          {providerPlaybackGate.mode === 'browse-only' && (
            <div
              role="status"
              className="flex flex-col gap-3 rounded-2xl border border-yellow-400/30 bg-yellow-400/[0.08] px-4 py-3 text-sm text-yellow-100 shadow-lg sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-bold">New playback is temporarily unavailable.</p>
                <p className="mt-1 text-xs text-yellow-100/75">{providerPlaybackGate.message}</p>
              </div>
              <button
                onClick={() => setIsStatusOpen(true)}
                className="shrink-0 rounded-xl border border-yellow-300/30 px-3 py-2 text-xs font-bold text-yellow-100 transition hover:bg-yellow-300/10"
              >
                View playback status
              </button>
            </div>
          )}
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
                    disabled={isPlaybackBlockedFor(currentFeatured)}
                    title={isPlaybackBlockedFor(currentFeatured) ? providerPlaybackGate.message : 'Watch now'}
                    className="flex items-center space-x-2 px-6 sm:px-7 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-r from-magenta via-fuchsia-600 to-purple-600 text-white font-extrabold text-sm shadow-xl shadow-magenta/40 hover:scale-105 hover:shadow-magenta/60 transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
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
                    : activeCategory === 'Movies'
                    ? 'Movies & New Releases'
                    : activeCategory}
                </h3>
              </div>
            </div>

            {/* Filter & Sort Bar */}
            <FilterBar
              sortBy={sortBy}
              onSortChange={setSortBy}
              selectedGenre={selectedGenre}
              onGenreChange={handleGenreChange}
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
              <div aria-busy={isSearching} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5 md:gap-6">
                {mediaItems.map((item, index) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    priority={index < 6}
                    onClick={setSelectedMedia}
                    isHidden={hiddenIdSet.has(item.id)}
                    onToggleHidden={handleToggleHidden}
                  />
                ))}
              </div>
            )}
          </div>
          </>}
        </main>
      </div>

      {/* Show/Movie Details Modal */}
      {selectedMedia && (
        <Suspense fallback={<ModalLoadingState label="Loading title details..." />}>
          <MediaDetailsModal
            item={selectedMedia}
            onClose={() => setSelectedMedia(null)}
            onPlay={(sNum = 1, eNum = 1, ep) => {
              handlePlayMedia(selectedMedia, sNum, eNum, ep);
            }}
            watchedKeys={new Set(watchedKeys)}
            onToggleWatched={(sNum, eNum) => toggleWatched(selectedMedia, sNum, eNum)}
            isHidden={hiddenIdSet.has(selectedMedia.id)}
            onToggleHidden={() => handleToggleHidden(selectedMedia)}
            playbackBlocked={isPlaybackBlockedFor(selectedMedia)}
            playbackBlockMessage={providerPlaybackGate.message}
          />
        </Suspense>
      )}

      {/* Embedded Video Player Modal */}
      {playingState && (
        <Suspense fallback={<ModalLoadingState label="Loading player..." />}>
          <VideoPlayerModal
            key={`${playingState.item.id}:${playingState.seasonNumber}:${playingState.episodeNumber}`}
            item={playingState.item}
            resumeSeconds={playingState.resumeSeconds}
            onPlaybackProgress={seconds => savePlaybackProgress(playingState.item, playingState.seasonNumber, playingState.episodeNumber, playingState.episode, seconds)}
            seasonNumber={playingState.seasonNumber}
            episodeNumber={playingState.episodeNumber}
            episode={playingState.episode}
            relatedItems={statusCatalogItems}
            watchedKeys={new Set(watchedKeys)}
            isMarkedWatched={isMarkedWatched(playingState.item, playingState.seasonNumber, playingState.episodeNumber)}
            onToggleWatched={() => toggleWatched(playingState.item, playingState.seasonNumber, playingState.episodeNumber)}
            onClose={() => setPlayingState(null)}
            onNextEpisode={playingState.item.kind !== 'Movie' ? handleNextEpisode : undefined}
            onPrevEpisode={playingState.item.kind !== 'Movie' ? handlePrevEpisode : undefined}
            onSelectEpisode={(nextSeasonNumber, nextEpisodeNumber, nextEpisode) => {
              handlePlayMedia(playingState.item, nextSeasonNumber, nextEpisodeNumber, nextEpisode);
            }}
            onPlayRelated={relatedItem => handlePlayMedia(relatedItem)}
            playbackBlocked={isPlaybackBlockedFor(playingState.item)}
            playbackBlockMessage={providerPlaybackGate.message}
          />
        </Suspense>
      )}

      {/* Watch History Drawer */}
      {isHistoryOpen && (
        <Suspense fallback={<ModalLoadingState label="Loading watch history..." />}>
          <WatchHistoryModal
            history={history}
            onClose={() => setIsHistoryOpen(false)}
            onClear={() => setHistory([])}
            onRemoveItem={(index) => {
              setHistory(prev => prev.filter((_, idx) => idx !== index));
            }}
            onResume={h => {
              const media = getMediaById(h.mediaId) || getLocalMediaById(h.mediaId);
              if (media) {
                setIsHistoryOpen(false);
                const season = media.seasons?.find(value => value.seasonNumber === (h.seasonNumber || 1));
                const episode = season?.episodes.find(value => value.episodeNumber === (h.episodeNumber || 1));
                if (media.kind !== 'Movie' && (!episode || episode.playbackAvailable === false)) {
                  setSelectedMedia(media);
                  return;
                }
                handlePlayMedia(media, h.seasonNumber || 1, h.episodeNumber || 1, episode);
              }
            }}
          />
        </Suspense>
      )}

      {isAccountOpen && (
        <Suspense fallback={<ModalLoadingState label="Loading account..." />}>
          <AccountModal
            user={accountUser}
            syncStatus={accountStatus}
            recoveryCode={accountRecoveryCode}
            serviceError={accountServiceError}
            onClose={() => setIsAccountOpen(false)}
            onSignIn={handleAccountSignIn}
            onSignUp={handleAccountSignUp}
            onResetPassword={handleAccountReset}
            onSignOut={handleAccountSignOut}
            onDeleteAccount={handleAccountDelete}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        </Suspense>
      )}

      <DesktopUpdatePrompt />
    </div>
  );
}
