export {
  MEDIA_PROXY_HOST,
  ANIME_PROXY_HOST,
  ANIME_MEDIA_HOST,
  LEGACY_ANIME_MEDIA_HOST,
  ANIME_MEDIA_HOSTS,
  APPROVED_MEDIA_HOSTS,
  DIRECT_MEDIA_HOSTS,
  HLS_MEDIA_HOSTS,
  decodeFlixHqWorkerSource,
  filterSafeProviderHeaders,
  isFlixHqWorkerMediaHost,
  isFlixHqSegmentWorkerTarget,
  isFlixHqDirectMediaSource,
  isFlixHqCdnMediaSource,
  isRastaMediaHost,
  isAnimeMediaHost,
  isApprovedMediaHost,
  isDirectMediaHost,
  isHlsMediaHost,
  normalizeVodHlsPlaylist,
  selectHlsAudioRendition,
} from './mediaRelayPolicy.mjs';

export type DecodedFlixHqWorkerSource = {
  url: string;
  headers: Record<string, string>;
};

export type AnimeHlsAudioMode = 'dub' | 'sub';
