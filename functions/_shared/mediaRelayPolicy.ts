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
export const DIRECT_MEDIA_HOSTS = ['bcdn.hakunaymatata.com'] as const;
export const HLS_MEDIA_HOSTS = [
  'tiktoks.animanga.fun',
  'authenticbrandbuilders.site',
  'streamvaultsrc.click',
  'cdn6.streamraiwind.stream',
] as const;

export function isRastaMediaHost(hostname: string): boolean {
  return hostname.endsWith('.rasta428jem.com');
}

export function isAnimeMediaHost(hostname: string): boolean {
  return (ANIME_MEDIA_HOSTS as readonly string[]).includes(hostname);
}

export function isApprovedMediaHost(hostname: string): boolean {
  return (APPROVED_MEDIA_HOSTS as readonly string[]).includes(hostname) || isRastaMediaHost(hostname);
}

export function isDirectMediaHost(hostname: string): boolean {
  return (DIRECT_MEDIA_HOSTS as readonly string[]).includes(hostname);
}

export function isHlsMediaHost(hostname: string): boolean {
  return (HLS_MEDIA_HOSTS as readonly string[]).includes(hostname);
}
