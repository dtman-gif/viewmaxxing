export type MediaKind = 'Movie' | 'Series' | 'Anime';

export interface Episode {
  id: string;
  seasonNumber: Int;
  episodeNumber: Int;
  title: string;
  synopsis?: string;
  thumbnail?: string;
  runtimeSeconds?: number;
  /** True when editorial metadata identifies this as a filler episode. */
  isFiller?: boolean;
  /** False when the catalog keeps the real episode count but no safe route is verified. */
  playbackAvailable?: boolean;
}

export type Int = number;

export interface Season {
  seasonNumber: number;
  title: string;
  episodeCount: number;
  episodes: Episode[];
}

export interface MediaItem {
  id: string;
  imdbId?: string;
  tmdbId?: string;
  title: string;
  kind: MediaKind;
  poster: string;
  backdrop: string;
  year: number;
  synopsis: string;
  rating?: number;
  genres: string[];
  seasonsCount?: number;
  episodesCount?: number;
  seasons?: Season[];
  /** AniList IDs keyed by season for anime providers with explicit audio tracks. */
  anilistSeasonIds?: Record<number, string>;
  /**
   * Optional episode-level routing for a visible season assembled from more
   * than one AniList cour (for example, Mugen Train + Entertainment District).
   */
  anilistEpisodeRoutes?: Record<number, {
    startEpisode: number;
    endEpisode: number;
    anilistId: string;
  }[]>;
  /** Optional franchise grouping for adjacent related catalog cards. */
  relatedGroup?: string;
  relatedOrder?: number;
  featured?: boolean;
  status?: 'offline' | 'cam';
  statusNote?: string;
  /** A live TMDB discovery card is playable on demand, but not pre-certified. */
  catalogOrigin?: 'curated' | 'live';
}

export interface StreamServer {
  id: string;
  name: string;
  quality?: string;
  /**
   * Optional sandbox policy for providers that explicitly support iframe
   * sandboxing. Providers that reject sandboxed frames leave this undefined.
  */
  sandbox?: string;
  /** Provider audio mode, when the source has an explicit language route. */
  audio?: 'dub' | 'sub' | 'auto' | 'original';
  getEmbedUrl: (item: MediaItem, season?: number, episode?: number) => string;
}

export interface WatchProgress {
  mediaId: string;
  title: string;
  poster: string;
  kind: MediaKind;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  timestamp: number;
}
