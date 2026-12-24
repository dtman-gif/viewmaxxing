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
  isFlixHqWorkerMediaHost,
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

export function isRastaMediaHost(hostname: string): boolean {
  return hostname.endsWith('.rasta428jem.com') || hostname.endsWith('.qixno442run.com');
}

export function isAnimeMediaHost(hostname: string): boolean {
  return (ANIME_MEDIA_HOSTS as readonly string[]).includes(hostname)
    || hostname.endsWith('.dpopdrop89.store')
    || hostname.endsWith('.echovideo.to')
    || hostname.endsWith('.echovideo.ru')
    || hostname.endsWith('.store')
    || hostname.endsWith('.aniwatchtv.site')
    || hostname.endsWith('.broforgotsave.online')
    || hostname.endsWith('.krussdomi.com')
    // MegaVid serves signed media segments from the apex hosts as well as
    // their rotating subdomains. Keep the roots explicit; a suffix check with
    // a leading dot intentionally does not match the apex hostname.
    || hostname === 'megavid.buzz'
    || hostname === 'megavid.se'
    || hostname.endsWith('.megavid.se')
    || hostname.endsWith('.megavid.buzz');
}

export function isApprovedMediaHost(hostname: string): boolean {
  return (APPROVED_MEDIA_HOSTS as readonly string[]).includes(hostname) || isRastaMediaHost(hostname);
}

export function isDirectMediaHost(hostname: string): boolean {
  return (DIRECT_MEDIA_HOSTS as readonly string[]).includes(hostname);
}

export function isHlsMediaHost(hostname: string): boolean {
  return (HLS_MEDIA_HOSTS as readonly string[]).includes(hostname)
    || hostname.endsWith('.site')
    || hostname.endsWith('.individualbranding.cyou')
    || hostname.endsWith('.tiktokcdn.com');
}

/**
 * Some approved VOD edges omit ENDLIST even though they explicitly declare a
 * complete VOD playlist. Chromium then reports an infinite duration and the
 * native player cannot distinguish a finished movie from a live stream. Add
 * the missing terminator only for that explicit VOD contract; never mutate
 * live or unclassified playlists.
 */
export function normalizeVodHlsPlaylist(playlist: string): string {
  if (!/#EXT-X-PLAYLIST-TYPE\s*:\s*VOD\b/i.test(playlist)
    || /#EXT-X-ENDLIST\b/i.test(playlist)) {
    return playlist;
  }
  return `${playlist.replace(/\s+$/, '')}\n#EXT-X-ENDLIST\n`;
}
export type AnimeHlsAudioMode = 'dub' | 'sub';
