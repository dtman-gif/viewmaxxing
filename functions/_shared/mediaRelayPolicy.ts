// Keep the development relay and the deployed Pages relay on the same
// allowlist. Provider hostnames rotate; a single policy prevents a valid
// resolver response from being rejected only in one environment.
export const MEDIA_PROXY_HOST = 'megacloud.animanga.fun';
export const ANIME_PROXY_HOST = 'upcloud.animanga.fun';
export const ANIME_MEDIA_HOST = 'cdn.watching.onl';
export const LEGACY_ANIME_MEDIA_HOST = 'cdn.kryntal.top';

export const ANIME_MEDIA_HOSTS = [
  ANIME_MEDIA_HOST,
  'cdn.imgnex.top',
  'ncdn.imgnex.top',
  'megap.shiora.top',
  'megap.shiora.site',
  'megap.akirax.buzz',
  'megap.mikora.top',
  'megap.norami.top',
] as const;

export const APPROVED_MEDIA_HOSTS = ['i-arch-400.rasta428jem.com'] as const;
export const DIRECT_MEDIA_HOSTS = [
  // MovieBox has rotated this exact CDN between the two approved hosts. Keep
  // the set host-scoped; never turn the MP4 relay into a provider wildcard.
  'bcdn.hakunaymatata.com',
  'macdn.aoneroom.com',
] as const;
export const HLS_MEDIA_HOSTS = [
  'tiktoks.animanga.fun',
  'pwcloud.animanga.fun',
  'akcloud.animanga.fun',
  'authenticbrandbuilders.site',
  'scalableimpactgroup.site',
  'innovationdrivenstudio.site',
  'conversionfocusedstudio.site',
  'streamvaultsrc.click',
  'cdn6.streamraiwind.stream',
  's1.streamflixserver.site',
  // Catflix's verified Obsession route publishes signed HLS on this exact
  // host. Keep it host-scoped; do not turn the relay into a wildcard proxy.
  's8-t25.97bf1.com',
  'embed.vidrift.net',
] as const;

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
