export type MediaKind = 'Movie' | 'Series' | 'Anime';
export type EpisodeAudio = 'dub' | 'sub';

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
  /**
   * Optional episode-level certification. When present, only these anime
   * audio tracks may be offered; an omitted value keeps the normal route set.
   */
  verifiedAudio?: EpisodeAudio[];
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
  /** Opaque desktop-local file id. The exact path never enters the media model. */
  localFileId?: string;
  localFileExtension?: string;
  imdbId?: string;
  tmdbId?: string;
  title: string;
  kind: MediaKind;
  poster: string;
  backdrop: string;
  year: number;
  /**
   * Explicit provider metadata aliases for legitimate festival or territory
   * release years. The displayed/catalog year remains `year`.
   */
  providerYearAliases?: number[];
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
  /**
   * `pending` is a browse-only admission state. It is used for a newly added
   * candidate until strict route checks and a native playback canary certify
   * the title. `live` is retained for compatibility with older cached cards.
   */
  catalogOrigin?: 'curated' | 'live' | 'pending';
  /** Search-only candidates stay out of empty/public catalog views. */
  searchOnly?: boolean;
}

export type StreamAudioMode = 'dub' | 'sub' | 'auto' | 'original';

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
  audio?: StreamAudioMode;
  /**
   * Audio modes this route may be tried after a failed route. This is a
   * narrow, explicit exception to same-mode recovery and must only be used
   * when the downstream resolver verifies the returned language and media.
   * Anime routes intentionally leave this unset.
   */
  automaticFallbackFrom?: readonly StreamAudioMode[];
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
  positionSeconds?: number;
  timestamp: number;
}
