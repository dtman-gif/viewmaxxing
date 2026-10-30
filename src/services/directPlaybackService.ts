import { reportProviderTelemetry, type BrowserTelemetryProvider, type BrowserTelemetryReason } from './providerTelemetryService';
import { VIDNEST_PROVIDER_ROUTES } from '../../functions/_shared/vidnestProviderRoutes';
import { withStreamNonce } from '../../functions/_shared/vidnestCrypto';
import {
  clearPlaybackQuarantine,
  getPlaybackQuarantine,
  rememberPlaybackQuarantine,
} from './playbackQuarantine';

export type DirectPlaybackType = 'mp4' | 'hls';

export interface DirectPlayback {
  url: string;
  type: DirectPlaybackType;
  label: string;
  language: 'English' | 'English original' | 'Japanese';
  /** Provider that supplied the accepted native route, for learned ranking. */
  provider: string;
  subtitles?: DirectSubtitle[];
}

export interface DirectSubtitle {
  url: string;
  label: string;
  language: string;
}

export interface DirectPlaybackIdentity {
  catalogId?: string;
  tmdbId?: string;
  title: string;
  kind: 'movie' | 'tv' | 'anime';
  season?: number;
  episode?: number;
  year?: number;
  /** Catalog episode runtime used to reject clipped provider media. */
  expectedDurationSeconds?: number;
  /** Only an explicitly marked CAM title may opt into low-quality markers. */
  allowLowQuality?: boolean;
}

/**
 * Provider labels and filenames are untrusted metadata. These markers are
 * never a substitute for identity or duration checks, but they let us reject
 * common trailer, intro, recap, and studio-logo routes before mounting media.
 */
const UNSAFE_MEDIA_MARKERS = /\b(?:intro|opening|trailer|teaser|preview|clip|promo|recap|highlight|featurette|sample|logo|theme\s+song|music\s+video)\b/i;
/**
 * Legitimate releases can omit an opening/ending or use a slightly different
 * cut. Keep the lower bound aligned with the evidence panel's 15% tolerance,
 * while still rejecting short intros, trailers, and truncated provider media.
 */
export const ACCEPTED_DURATION_VARIANCE = 0.15;
const MEDIA_DURATION_RATIO = 1 - ACCEPTED_DURATION_VARIANCE;

export function hasUnsafeMediaMarker(...values: unknown[]): boolean {
  return values
    .filter((value): value is string => typeof value === 'string')
    .some(value => UNSAFE_MEDIA_MARKERS.test(value));
}

/**
 * A source must clear both the catalog estimate and a kind-specific floor.
 * The floor is deliberately conservative: a short provider response must not
 * become visible just because it answered canplay.
 */
export function getMinimumPlayableDurationSeconds(
  kind: DirectPlaybackIdentity['kind'],
  expectedDurationSeconds?: number,
): number {
  const expected = Number(expectedDurationSeconds);
  const hasExpected = Number.isFinite(expected) && expected > 0;
  const kindFloor = hasExpected && expected <= 900
    ? 8 * 60
    : kind === 'movie'
    ? 45 * 60
    : kind === 'anime'
    ? 18 * 60
    : 20 * 60;
  const estimateFloor = hasExpected ? expected * MEDIA_DURATION_RATIO : 0;
  return Math.ceil(Math.max(kindFloor, estimateFloor));
}

const OPENING_BUMPER_FLOOR_SECONDS: Record<DirectPlaybackIdentity['kind'], number> = {
  movie: 45,
  tv: 15,
  anime: 15,
};

/**
 * Do not expose opening studio/distributor bumpers on normal playback. Movies
 * start after 45 seconds; episodic titles start after 15 seconds, which covers
 * the short reels seen before otherwise verified episodes. CAM items are
 * exempt because their opening frames are often part of the only available
 * capture.
 */
export function getOpeningBumperSkipSeconds(
  identity: Pick<DirectPlaybackIdentity, 'kind' | 'allowLowQuality'>,
): number {
  return identity.allowLowQuality ? 0 : OPENING_BUMPER_FLOOR_SECONDS[identity.kind];
}

const DIRECT_RESOLVER_BASE = '/api/vidnest';
const DIRECT_PROVIDER_BASE = 'https://new.vidnest.fun';
// Keep browser fallback paths coupled to the worker's approved route map.
// A duplicated string here previously made it easy for the UI and health
// probe to drift apart after a provider migration.
const DIRECT_PROVIDER_ROUTES: Record<string, string> = Object.fromEntries(
  Object.entries(VIDNEST_PROVIDER_ROUTES).map(([id, routes]) => [id, routes.movie]),
);

// VidNest's API response is a custom-base64 JSON envelope. Keeping the
// decoder here lets the app consume the media URL without loading the ad
// bearing VidNest page in an iframe.
const VIDNEST_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';

const SUPPORTED_DIRECT_PROVIDERS = new Set(['catflix', 'zeta', 'delta', 'lamda', 'filxer', 'prime', 'moviebox', 'videasy']);
const SUPPORTED_ANIME_PROVIDERS = new Set(['hianime', 'gogoanime', 'aniwave', 'megaplay', 'anitaku']);
const MOVIEBOX_MEDIA_HOSTS = ['bcdn.hakunaymatata.com', 'macdn.aoneroom.com'] as const;
// Prime's TV response can be metadata-free, but its signed HLS source is
// still route-bound when it comes from the exact clean CDN below. Keep this
// exception narrower than a provider-wide trust rule; native identity,
// duration, segment, and playhead checks remain mandatory after admission.
const ROUTE_BOUND_PRIME_TV_MEDIA_HOSTS = ['bx.netrocdn.site'] as const;
// Catflix currently omits title metadata. Keep its route-bound exception
// explicit and per-title; a future source must be admitted with its own
// native identity and media evidence rather than inheriting this fallback.
const ROUTE_BOUND_CATFLIX_MOVIE_SOURCES: Record<string, string> = {
  '1339713': 's8-t25.97bf1.com',
};
const PROVIDER_PROXY_HOST = 'megacloud.animanga.fun';
const ALTERNATE_HLS_MEDIA_HOSTS = {
  videasy: 'tiktoks.animanga.fun',
} as const;
const ANIME_PROVIDER_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:137.0) Gecko/20100101 Firefox/137.0',
  Accept: '*/*',
  'Accept-Language': 'en-US,en;q=0.5',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'cross-site',
  Origin: 'https://megaplay.buzz',
  Referer: 'https://megaplay.buzz/',
};
const MOVIEBOX_REQUEST_HEADERS = {
  // This CDN serves byte ranges to media-client requests but rejects browser
  // UA strings. Keep the request native and range-friendly; the URL remains
  // behind our same-origin relay and the source host is allow-listed below.
  'User-Agent': 'Lavf/60.3.100',
};
const LOW_QUALITY_MARKERS = /\b(?:cam|hdcam|camrip|telesync|telecine|hdts|tsrip|watermark)\b/i;
const TRANSIENT_PROVIDER_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * Some resolver responses identify themselves as clean HLS while delivering
 * media segments from ad/camera infrastructure. Chromium rejects those
 * segments with DEMUXER_ERROR_COULD_NOT_PARSE after the playhead starts, so
 * let the provider fallback continue before mounting the source. This stays
 * scoped to movie/TV admission; anime routes may use a different approved
 * HLS contract and must not inherit this block.
 */
function isKnownAdMediaUrl(source: URL): boolean {
  const hostname = source.hostname.toLowerCase();
  const pathAndHost = `${hostname}${source.pathname}`;
  return hostname === 'pwcloud.animanga.fun'
    || hostname.endsWith('.tiktokcdn.com')
    || /(?:^|[._/-])ad[-_]?site(?:[._/-]|$)/i.test(pathAndHost);
}

function hasKnownAdMediaReference(value: string): boolean {
  return /(?:tiktokcdn\.com|pwcloud\.animanga\.fun|(?:^|[._/-])ad[-_]?site(?:[._/-]|$))/i.test(value);
}

const NON_RETRYABLE_PROVIDER_CODES = new Set([
  'provider_rate_limited',
  'provider_circuit_open',
  'provider_disabled',
  'provider_playback_paused',
]);
const PROVIDER_REQUEST_TIMEOUT_MS = 6500;
const PROVIDER_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_TIMEOUT_MS = 3000;
// HLS admission may traverse a signed master playlist, a child playlist, and
// two media segments through the same-origin relay. Give that bounded chain
// its own budget instead of aborting immediately after a slow outer playlist.
const HLS_MEDIA_PROBE_TIMEOUT_MS = 5000;
const MEDIA_PROBE_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_RETRY_DELAY_MS = 250;
const MEDIA_DURATION_PROBE_TIMEOUT_MS = 7000;
const HLS_CANARY_MAX_PLAYLIST_DEPTH = 2;
const HLS_CANARY_READ_BYTES = 1024;
const HLS_CANARY_VARIANT_SAMPLES = 3;
const HLS_CANARY_SEGMENT_SAMPLES = 2;
const RESOLUTION_MAX_ATTEMPTS = 2;
const RESOLUTION_RETRY_DELAY_MS = 650;
const RESOLVER_EGRESS_COOLDOWN_FALLBACK_MS = 10 * 60 * 1000;
const PROVIDER_COOLDOWN_MS = 45_000;
const providerCooldowns = new Map<string, number>();
let resolverEgressBlockedUntil = 0;
const PROVIDER_STATS_KEY = 'vm_direct_provider_stats_v1';
const PROVIDER_STATS_CAP = 24;

class ProviderRequestError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;
  readonly code: string;

  constructor(message: string, status: number | null, retryable: boolean, code = '') {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
    this.retryable = retryable;
    this.code = code;
  }
}

function providerErrorReason(error: ProviderRequestError): BrowserTelemetryReason {
  if (error.code === 'provider_disabled' || error.code === 'provider_playback_paused') return 'runtime-policy';
  if (error.code === 'provider_rate_limited' || error.code === 'provider_circuit_open'
    || error.status === 403 || error.status === 429 || /rate.?limit|cooling down/i.test(error.message)) {
    return 'rate-limited';
  }
  if (error.status !== null && error.status >= 500) return 'upstream';
  if (error.status === null && /timed out/i.test(error.message)) return 'timeout';
  return 'unknown';
}

function reportMediaFailure(provider: string): void {
  if (!SUPPORTED_DIRECT_PROVIDERS.has(provider) && !SUPPORTED_ANIME_PROVIDERS.has(provider)) return;
  reportProviderTelemetry({
    provider: provider as BrowserTelemetryProvider,
    phase: 'media',
    outcome: 'failure',
    reason: 'media',
  });
}

type ProviderStats = Record<string, { successes: number; failures: number }>;

/** APKBox-style local Bayesian ranking, capped so old failures can recover. */
function providerScore(provider: string): number {
  const stats = readProviderStats()[provider];
  if (!stats) return 0.5;
  return (stats.successes + 1) / (stats.successes + stats.failures + 2);
}

function recordProviderOutcome(provider: string, success: boolean): void {
  if (typeof localStorage === 'undefined' || !provider) return;
  try {
    const stats = readProviderStats();
    const current = stats[provider] || { successes: 0, failures: 0 };
    if (success) current.successes += 1;
    else current.failures += 1;
    if (current.successes + current.failures > PROVIDER_STATS_CAP) {
      current.successes = Math.ceil(current.successes / 2);
      current.failures = Math.ceil(current.failures / 2);
    }
    stats[provider] = current;
    localStorage.setItem(PROVIDER_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ranking is an enhancement; storage failures must never block playback.
  }
}

function readProviderStats(): ProviderStats {
  if (typeof localStorage === 'undefined') return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(PROVIDER_STATS_KEY) || '{}') as ProviderStats;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function rankProviders(providers: string[]): string[] {
  return providers
    .map((provider, index) => ({ provider, index, score: providerScore(provider) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.provider);
}

function retryEndpoint(endpoint: string, attempt: number): string {
  try {
    const url = new URL(endpoint, globalThis.location?.origin || 'https://view.maxxtopia.com');
    url.searchParams.set('dt_retry', String(attempt));
    return url.toString();
  } catch {
    return endpoint;
  }
}

function decodeVidNestEnvelope(data: string): string {
  const indexes = new Map<string, number>();
  [...VIDNEST_ALPHABET].forEach((character, index) => indexes.set(character, index));

  const bytes: number[] = [];
  for (let offset = 0; offset < data.length; offset += 4) {
    const chunk = data.slice(offset, offset + 4).padEnd(4, '=');
    const values = [...chunk].map(character => indexes.get(character) ?? 64);

    bytes.push((values[0] << 2) | (values[1] >> 4));
    if (values[2] !== 64) {
      bytes.push(((values[1] & 15) << 4) | (values[2] >> 2));
    }
    if (values[3] !== 64) {
      bytes.push(((values[2] & 3) << 6) | values[3]);
    }
  }

  return new TextDecoder().decode(new Uint8Array(bytes));
}

// Match the provider's current player bundle and tolerate a staggered key
// rollout so a rotated VidNest secret does not take the browser fallback down.
const VIDNEST_V2_SECRETS = [
  'K3p8vQ2mX9rL5wZ0fN7bG1sH4tJ6dC9_y8S3wM1nQ5pL2',
  'F9k2mR8vL4qP7wY1zN0fG3bS6tH5jC8d_x4R7vN2mP9qL1',
] as const;

async function decryptVidNestPayload(payload: unknown): Promise<any> {
  if (!payload || typeof payload !== 'object') return null;
  const envelope = payload as { v?: number; d?: string; n?: string; encrypted?: boolean; data?: unknown };

  if (envelope.v === 2 && typeof envelope.d === 'string' && typeof envelope.n === 'string') {
    const b64 = envelope.d.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(b64.length + (4 - (b64.length % 4)) % 4, '=');
    const binStr = atob(padded);
    const raw = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) raw[i] = binStr.charCodeAt(i);

    const iv = raw.slice(0, 12);
    const data = raw.slice(12);
    let lastError: unknown = null;
    for (const secret of VIDNEST_V2_SECRETS) {
      try {
        const keyBytes = new TextEncoder().encode(`${envelope.n}|${secret}`);
        const hash = await crypto.subtle.digest('SHA-256', keyBytes);
        const key = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['decrypt']);
        const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
        const text = new TextDecoder().decode(decrypted);
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('VidNest response could not be decrypted.');
  }

  if (!envelope.encrypted) return payload;
  if (typeof envelope.data !== 'string') throw new Error('Provider response is missing encrypted data.');

  const decoded = decodeVidNestEnvelope(envelope.data);
  try {
    return JSON.parse(decoded);
  } catch {
    throw new Error('Provider response could not be decoded.');
  }
}

function getProviderName(url: URL): string {
  return url.searchParams.get('server')?.toLowerCase() || 'catflix';
}

function getMediaProxyUrl(url: string, headers: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    source: url,
    headers: JSON.stringify(headers),
  });
  const origin = globalThis.location?.origin || 'https://view.maxxtopia.com';
  return new URL(`${DIRECT_RESOLVER_BASE}/stream?${params.toString()}`, origin).toString();
}

function normalizeIdentityText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const IDENTITY_IGNORED_TOKENS = new Set(['the', 'a', 'an', 'series', 'show', 'animated', 'original']);

function identityTokens(value: string): string[] {
  return normalizeIdentityText(value)
    .split(' ')
    .filter(token => token.length > 1 && !IDENTITY_IGNORED_TOKENS.has(token));
}

function titleMatchesIdentity(text: string, identity: DirectPlaybackIdentity): boolean {
  const candidate = normalizeIdentityText(text);
  if (!candidate) return false;

  const titleVariants = [
    identity.title,
    identity.title.replace(/\([^)]*\)/g, ' '),
    identity.title.replace(/\b(?:animated|live action|series|show)\b/gi, ' '),
  ];
  return titleVariants.some(variant => {
    const tokens = identityTokens(variant);
    return tokens.length > 0 && tokens.every(token => candidate.includes(token));
  });
}

function episodeMatchesIdentity(text: string, identity: DirectPlaybackIdentity): boolean {
  if (identity.kind !== 'tv' || !identity.season || !identity.episode) return true;
  const normalized = text.replace(/[^a-z0-9]+/gi, ' ');
  if (!/(?:s\s*0*\d+\s*e\s*0*\d+|season\s*0*\d+\s*episode\s*0*\d+)/i.test(normalized)) {
    return true;
  }
  return new RegExp(
    `(?:s|season\\s*)0*${identity.season}\\s*(?:e|episode\\s*)0*${identity.episode}\\b`,
    'i',
  ).test(normalized);
}

function matchesProviderIdentity(text: string, identity: DirectPlaybackIdentity, requireEpisode: boolean): boolean {
  return titleMatchesIdentity(text, identity) && (!requireEpisode || episodeMatchesIdentity(text, identity));
}

function getProviderIdentityText(value: any): string {
  return [value?.title, value?.name, value?.label, value?.filename, value?.fileName, value?.provider]
    .filter(valuePart => typeof valuePart === 'string')
    .join(' ');
}

function isGenericProviderField(value: unknown): boolean {
  const normalized = typeof value === 'string' ? normalizeIdentityText(value) : '';
  return !normalized
    || /^(?:video|file|source|stream)(?: \d+)?$/.test(normalized)
    || /^(?:\d{3,4}p|4k|8k|hd|fhd|full hd|sd|english|english original|japanese|main|original|sub|dub|moviebox|hianime|gogoanime|lamda|prime|videasy|zeta|catflix|megavid|megacloud|megavid english dub|megavid japanese subtitles|megacloud english dub|megacloud japanese subtitles|inline|attachment|binary|video mp4|application mp4)$/.test(normalized);
}

function hasProviderIdentitySignal(value: any): boolean {
  const namedFields = [value?.title, value?.filename, value?.fileName, value?.name]
    .filter(valuePart => typeof valuePart === 'string' && !isGenericProviderField(valuePart));
  if (namedFields.length > 0) return true;
  const label = typeof value?.label === 'string' ? normalizeIdentityText(value.label) : '';
  return !!label && !isGenericProviderField(label);
}

/**
 * MovieBox does not repeat the title in its response. Its approved response
 * is still route-bound: the resolver requested the exact movie/episode path,
 * and the payload identifies an English MP4 on an explicitly allowed CDN.
 * Keep this exception narrow; the native media probe remains mandatory.
 */
function hasRouteBoundMovieBoxIdentity(payload: any, candidate: any, provider: string): boolean {
  if (provider !== 'moviebox' || normalizeIdentityText(payload?.provider) !== 'moviebox') return false;
  const candidateUrl = typeof candidate?.link === 'string' ? candidate.link : '';
  if (!candidateUrl
    || String(candidate?.lang || '').toLowerCase() !== 'english'
    || String(candidate?.type || '').toLowerCase() !== 'mp4'
    || !Array.isArray(payload?.url)
    || !payload.url.some((source: any) => source?.link === candidateUrl)) {
    return false;
  }
  try {
    const source = new URL(candidateUrl);
    return source.protocol === 'https:' && MOVIEBOX_MEDIA_HOSTS.some(host => host === source.hostname);
  } catch {
    return false;
  }
}

function hasRouteBoundCatflixIdentity(
  payload: any,
  candidate: any,
  provider: string,
  route: { kind: 'movie' | 'tv' | 'anime'; id: string },
  identity: DirectPlaybackIdentity,
): boolean {
  if (provider !== 'catflix' || route.kind !== 'movie' || identity.kind !== 'movie') return false;
  if (identity.catalogId !== 'obsession-2026'
    || normalizeIdentityText(identity.title) !== 'obsession 2026'
    || route.id !== '1339713') return false;

  const expectedHost = ROUTE_BOUND_CATFLIX_MOVIE_SOURCES[route.id];
  const sourceUrls = [
    candidate?.url,
    payload?.url,
    ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
  ].filter((value): value is string => typeof value === 'string');
  return sourceUrls.some(sourceUrl => {
    try {
      const source = new URL(sourceUrl);
      return source.protocol === 'https:'
        && source.hostname === expectedHost
        && source.pathname.startsWith('/hls/')
        && /\.m3u8$/i.test(source.pathname);
    } catch {
      return false;
    }
  });
}

function hasRouteBoundPrimeTvIdentity(
  payload: any,
  candidate: any,
  provider: string,
  route: { kind: 'movie' | 'tv' | 'anime'; id: string },
  identity: DirectPlaybackIdentity,
): boolean {
  if (provider !== 'prime' || route.kind !== 'tv' || identity.kind !== 'tv') return false;
  if (identity.tmdbId && String(identity.tmdbId) !== route.id) return false;
  if (!Array.isArray(payload?.streams)) return false;

  const candidateUrl = typeof candidate?.url === 'string' ? candidate.url : '';
  if (!candidateUrl
    || !payload.streams.some((stream: any) => (stream?.url || stream?.file) === candidateUrl)
    || !['english', 'original', 'main'].includes(String(candidate?.language || '').toLowerCase())
    || String(candidate?.type || '').toLowerCase() !== 'hls') {
    return false;
  }

  try {
    const source = new URL(candidateUrl);
    return source.protocol === 'https:'
      && ROUTE_BOUND_PRIME_TV_MEDIA_HOSTS.includes(source.hostname as typeof ROUTE_BOUND_PRIME_TV_MEDIA_HOSTS[number])
      && /\/hls(?:\d*)\//i.test(source.pathname);
  } catch {
    return false;
  }
}

function hasRouteBoundDirectIdentity(
  payload: any,
  candidate: any,
  provider: string,
): boolean {
  if (provider === 'catflix' || provider === 'filxer' || provider === 'zeta' || provider === 'delta' || provider === 'videasy' || provider === 'lamda' || provider === 'moviebox') {
    const urls = [
      candidate?.url,
      candidate?.file,
      payload?.url,
      ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
      ...(Array.isArray(payload?.streams) ? payload.streams.map((s: any) => s?.url || s?.file) : []),
    ].filter((value): value is string => typeof value === 'string');
    return urls.some(sourceUrl => {
      try {
        const source = new URL(sourceUrl);
        return source.protocol === 'https:'
          && (source.pathname.endsWith('.m3u8') || source.pathname.includes('/hls/'));
      } catch {
        return false;
      }
    });
  }
  return false;
}

function getProviderProxyUrl(url: string, headers: Record<string, string> = {}): string | null {
  try {
    const source = new URL(url);
    // Provider responses may rotate their CDN host. The source still must be
    // HTTPS and remote before it is handed to the provider's HLS wrapper.
    if (source.protocol !== 'https:' || /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(source.hostname)) return null;
    const params = new URLSearchParams({
      url: source.toString(),
      headers: JSON.stringify(headers),
    });
    return `https://${PROVIDER_PROXY_HOST}/proxy?${params.toString()}`;
  } catch {
    return null;
  }
}

function getProviderErrorDetail(payload: unknown): string {
  try {
    if (!payload || typeof payload !== 'object') return '';
    const err = (payload as any)?.error;
    return typeof err === 'string' ? err.slice(0, 180) : '';
  } catch {
    return '';
  }
}

function isResolverRateLimitBlock(status: number, detail: string, code = ''): boolean {
  return (status === 403 || status === 503)
    && (code === 'provider_rate_limited' || code === 'provider_circuit_open'
      || /ip blocked|rate.?limit|excessive|cooling down/i.test(detail));
}

function providerRetryDelay(detail: string): number {
  const minutes = Number(/(\d+)\s*m/i.exec(detail)?.[1] || 0);
  const seconds = Number(/(\d+)\s*s/i.exec(detail)?.[1] || 0);
  const parsed = (minutes * 60 + seconds) * 1000;
  return parsed > 0 ? parsed : RESOLVER_EGRESS_COOLDOWN_FALLBACK_MS;
}

function rememberResolverEgressBlock(detail: string): void {
  resolverEgressBlockedUntil = Math.max(
    resolverEgressBlockedUntil,
    Date.now() + Math.max(60_000, providerRetryDelay(detail)),
  );
}

function isResolverEgressBlocked(): boolean {
  if (resolverEgressBlockedUntil <= Date.now()) {
    resolverEgressBlockedUntil = 0;
    return false;
  }
  return true;
}

type DirectProviderResult =
  | { ok: true; payload: any }
  | { ok: false; status: number | null; detail: string };

async function fetchDirectProviderPayload(
  path: string,
  provider: string,
  deadline: number,
): Promise<DirectProviderResult> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    return { ok: false, status: null, detail: `Provider ${provider} direct request timed out.` };
  }

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(
    () => controller.abort(),
    Math.min(PROVIDER_REQUEST_TIMEOUT_MS, remainingMs),
  );
  try {
    const directUrl = new URL(withStreamNonce(`${DIRECT_PROVIDER_BASE}/${path}`));
    directUrl.searchParams.set('dt_retry', String(Date.now()));
    const response = await fetch(directUrl.toString(), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const rawBody = await response.text();
    let body: any = null;
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = null;
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        detail: getProviderErrorDetail(body) || `HTTP ${response.status}`,
      };
    }

    try {
      return { ok: true, payload: await decryptVidNestPayload(body) };
    } catch {
      return { ok: false, status: response.status, detail: 'Provider response could not be decoded.' };
    }
  } catch (error) {
    return {
      ok: false,
      status: null,
      detail: error instanceof Error && error.name === 'AbortError'
        ? `Provider ${provider} direct request timed out.`
        : `Provider ${provider} direct request was unavailable.`,
    };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

async function probeDirectPlayback(
  playback: DirectPlayback,
  identity?: DirectPlaybackIdentity,
  requireContentIdentity = false,
): Promise<boolean> {
  if (hasUnsafeMediaMarker(playback.url, playback.label, playback.language)) return false;
  const rejectAdMedia = identity?.kind === 'movie' || identity?.kind === 'tv';

  for (let attempt = 0; attempt < MEDIA_PROBE_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(
      () => controller.abort(),
      playback.type === 'hls' ? HLS_MEDIA_PROBE_TIMEOUT_MS : MEDIA_PROBE_TIMEOUT_MS,
    );
    try {
      const response = await fetch(playback.url, {
        cache: 'no-store',
        headers: {
          Accept: playback.type === 'hls' ? 'application/vnd.apple.mpegurl,*/*' : 'video/mp4,*/*',
          Range: 'bytes=0-1023',
        },
        signal: controller.signal,
      });
      if (response.ok) {
        if (identity && requireContentIdentity) {
          const contentDisposition = response.headers.get('content-disposition') || '';
          if (contentDisposition && !matchesProviderIdentity(contentDisposition, identity, identity.kind === 'tv')) {
            return false;
          }
        }
        if (playback.type === 'hls') {
          const manifest = await response.text();
          if (
            manifest.trimStart().startsWith('#EXTM3U')
            && !hasUnsafeMediaMarker(manifest)
            && !(rejectAdMedia && hasKnownAdMediaReference(manifest))
          ) {
            const playableUrl = await probeHlsCanary(
              manifest,
              playback.url,
              controller.signal,
              identity ? getMinimumPlayableDurationSeconds(identity.kind, identity.expectedDurationSeconds) : 0,
              rejectAdMedia,
            );
            if (playableUrl) {
              // A provider master playlist can advertise stale or rate-limited
              // quality variants. Pin the native player to the first variant
              // only when the stream does not depend on an external audio rendition.
              if (!/#EXT-X-MEDIA:TYPE=AUDIO\b/i.test(manifest)) {
                playback.url = playableUrl;
              }
              return true;
            }
          }
        } else if (response.status === 200 || response.status === 206) {
          await response.body?.cancel().catch(() => undefined);
          return !identity || await probeNativeMediaDuration(playback, identity);
        }
      }
    } catch {
      // A provider can publish a valid token before its edge is ready. Use
      // one bounded retry, then move on to the next verified route.
    } finally {
      globalThis.clearTimeout(timeout);
    }

    if (attempt < MEDIA_PROBE_MAX_ATTEMPTS - 1) {
      await new Promise(resolve => globalThis.setTimeout(resolve, MEDIA_PROBE_RETRY_DELAY_MS));
    }
  }
  return false;
}

/**
 * A byte-range response proves that a provider returned media-shaped bytes,
 * not that it returned the requested title in full. Use the browser's native
 * metadata parser for MP4 candidates so clipped trailers and short samples
 * fall through to the next approved provider before the player mounts them.
 */
async function probeNativeMediaDuration(
  playback: DirectPlayback,
  identity: DirectPlaybackIdentity,
): Promise<boolean> {
  if (playback.type !== 'mp4' || typeof document === 'undefined') return true;

  const minimumDurationSeconds = getMinimumPlayableDurationSeconds(
    identity.kind,
    identity.expectedDurationSeconds,
  );
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;

  return new Promise(resolve => {
    let settled = false;
    const timeout = globalThis.setTimeout(() => finish(false), MEDIA_DURATION_PROBE_TIMEOUT_MS);
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeout);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('error', handleError);
      video.removeAttribute('src');
      video.load();
      resolve(ok);
    };
    const handleLoadedMetadata = () => {
      const duration = video.duration;
      finish(Number.isFinite(duration) && duration >= minimumDurationSeconds);
    };
    const handleError = () => finish(false);

    video.addEventListener('loadedmetadata', handleLoadedMetadata, { once: true });
    video.addEventListener('error', handleError, { once: true });
    video.src = playback.url;
    video.load();
  });
}

function hlsMediaUris(manifest: string, limit: number): string[] {
  return manifest
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
    .filter((line, index, values) => values.indexOf(line) === index)
    .slice(0, limit);
}

function isHlsPlaylistUrl(url: string): boolean {
  try {
    return /\.m3u8(?:$|[?#])/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function isHlsMasterPlaylist(manifest: string): boolean {
  return /#EXT-X-STREAM-INF\b/i.test(manifest);
}

function getHlsPlaylistDurationSeconds(manifest: string): number {
  return [...manifest.matchAll(/#EXTINF:([0-9]+(?:\.[0-9]+)?)/gi)]
    .reduce((total, match) => total + Number(match[1] || 0), 0);
}

function isPlayableMediaChunk(bytes: Uint8Array, contentType: string): boolean {
  if (bytes.length === 0) return false;
  const isTransportStream = bytes[0] === 0x47;
  const boxType = bytes.length >= 8 ? new TextDecoder().decode(bytes.slice(4, 8)) : '';
  const isFragmentedMp4 = boxType === 'styp' || boxType === 'ftyp' || boxType === 'moof' || boxType === 'sidx';
  if (isTransportStream || isFragmentedMp4) return true;

  const normalizedType = contentType.toLowerCase();
  if (/text\/|json|html|javascript|xml/.test(normalizedType)) return false;

  const prefix = new TextDecoder().decode(bytes.slice(0, 96)).trimStart().toLowerCase();
  if (
    prefix.startsWith('<')
    || prefix.startsWith('{')
    || prefix.startsWith('[')
    || /^(?:bad signature|forbidden|not found|error(?:\s|$))/.test(prefix)
  ) return false;

  return /video|audio|octet-stream|mpeg|mp2t|mp4|aac|webm|binary/.test(normalizedType);
}

async function readMediaCanaryChunk(response: Response, signal: AbortSignal): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());
  try {
    const result = await reader.read();
    return result.value ? result.value.slice(0, HLS_CANARY_READ_BYTES) : new Uint8Array();
  } finally {
    await reader.cancel().catch(() => undefined);
    // Keep the signal in the helper signature so callers cannot accidentally
    // issue a canary without the same bounded resolver timeout.
    void signal;
  }
}

async function probeHlsMediaPlaylist(
  manifest: string,
  baseUrl: string,
  signal: AbortSignal,
  minimumDurationSeconds: number,
  rejectAdMedia = false,
): Promise<string | null> {
  if (rejectAdMedia && hasKnownAdMediaReference(manifest)) return null;
  const mediaUris = hlsMediaUris(manifest, HLS_CANARY_SEGMENT_SAMPLES);
  if (mediaUris.length === 0) return null;
  if (minimumDurationSeconds > 0 && getHlsPlaylistDurationSeconds(manifest) < minimumDurationSeconds) return null;

  for (const mediaUri of mediaUris) {
    let mediaUrl: string;
    try {
      mediaUrl = new URL(mediaUri, baseUrl).toString();
    } catch {
      return null;
    }
    if (rejectAdMedia && hasKnownAdMediaReference(mediaUrl)) return null;

    const response = await fetch(mediaUrl, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.apple.mpegurl,*/*',
        Range: `bytes=0-${HLS_CANARY_READ_BYTES - 1}`,
      },
      signal,
    });
    if (!response.ok) return null;

    const contentType = response.headers.get('content-type') || '';
    if (/mpegurl/i.test(contentType) || isHlsPlaylistUrl(mediaUrl)) return null;
    const bytes = await readMediaCanaryChunk(response, signal);
    if (!isPlayableMediaChunk(bytes, contentType)) return null;
  }
  return baseUrl;
}

function isCodecSupported(codecs: string): boolean {
  if (typeof MediaSource === 'undefined' || typeof MediaSource.isTypeSupported !== 'function') {
    if (/\b(?:hev1|hvc1|hevc)\b/i.test(codecs)) return false;
    return true;
  }
  return MediaSource.isTypeSupported(`video/mp4; codecs="${codecs}"`);
}

function hlsSupportedVariantUris(manifest: string, limit: number): string[] {
  const lines = manifest.split(/\r?\n/).map(line => line.trim());
  const uris: string[] = [];
  let lastStreamInf = '';
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      lastStreamInf = line;
    } else if (line.length > 0 && !line.startsWith('#')) {
      if (lastStreamInf) {
        const match = lastStreamInf.match(/CODECS="([^"]+)"/i);
        const codecs = match ? match[1] : '';
        if (codecs && !isCodecSupported(codecs)) {
          lastStreamInf = '';
          continue;
        }
      }
      if (!uris.includes(line)) {
        uris.push(line);
        if (uris.length >= limit) break;
      }
      lastStreamInf = '';
    }
  }
  return uris;
}

async function probeHlsPlaylist(
  manifest: string,
  baseUrl: string,
  signal: AbortSignal,
  depth: number,
  minimumDurationSeconds: number,
  rejectAdMedia = false,
): Promise<string | null> {
  if (rejectAdMedia && hasKnownAdMediaReference(manifest)) return null;
  if (!isHlsMasterPlaylist(manifest)) {
    return probeHlsMediaPlaylist(manifest, baseUrl, signal, minimumDurationSeconds, rejectAdMedia);
  }
  if (depth >= HLS_CANARY_MAX_PLAYLIST_DEPTH - 1) return null;

  const variantUris = hlsSupportedVariantUris(manifest, HLS_CANARY_VARIANT_SAMPLES);
  if (variantUris.length === 0) return null;

  for (const variantUri of variantUris) {
    let variantUrl: string;
    try {
      variantUrl = new URL(variantUri, baseUrl).toString();
    } catch {
      continue;
    }
    if (rejectAdMedia && hasKnownAdMediaReference(variantUrl)) continue;

    const response = await fetch(variantUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.apple.mpegurl,*/*' },
      signal,
    });
    if (!response.ok) continue;

    const contentType = response.headers.get('content-type') || '';
    if (!/mpegurl/i.test(contentType) && !isHlsPlaylistUrl(variantUrl)) continue;
    const childManifest = await response.text();
    if (
      !childManifest.trimStart().startsWith('#EXTM3U')
      || hasUnsafeMediaMarker(childManifest)
      || (rejectAdMedia && hasKnownAdMediaReference(childManifest))
    ) continue;
    const playableUrl = await probeHlsPlaylist(
      childManifest,
      variantUrl,
      signal,
      depth + 1,
      minimumDurationSeconds,
      rejectAdMedia,
    );
    if (playableUrl) return playableUrl;
  }

  return null;
}

async function probeHlsCanary(
  initialManifest: string,
  initialUrl: string,
  signal: AbortSignal,
  minimumDurationSeconds = 0,
  rejectAdMedia = false,
): Promise<string | null> {
  return probeHlsPlaylist(initialManifest, initialUrl, signal, 0, minimumDurationSeconds, rejectAdMedia);
}

function asDirectPlayback(
  stream: any,
  language: DirectPlayback['language'],
  subtitles?: DirectSubtitle[],
  options: {
    proxy?: boolean;
    allowedHost?: string;
    allowedHosts?: readonly string[];
    providerProxy?: boolean;
    allowLowQuality?: boolean;
    /** Reject known ad/camera delivery edges for movie and TV routes only. */
    rejectAdMedia?: boolean;
  } = {},
): DirectPlayback | null {
  const sourceUrl = stream?.url || stream?.file;
  if (!sourceUrl) return null;
  let parsedSource: URL;
  try {
    parsedSource = new URL(sourceUrl);
  } catch {
    return null;
  }
  if (parsedSource.protocol !== 'https:') return null;
  if (options.allowedHost && parsedSource.hostname !== options.allowedHost) return null;
  if (options.allowedHosts && !options.allowedHosts.includes(parsedSource.hostname)) return null;
  if (options.rejectAdMedia && isKnownAdMediaUrl(parsedSource)) return null;
  if (hasUnsafeMediaMarker(
    sourceUrl,
    stream.quality,
    stream.label,
    stream.name,
    stream.title,
    stream.filename,
    stream.fileName,
  )) {
    return null;
  }
  const qualityText = [stream.quality, stream.label, stream.name]
    .filter(Boolean)
    .join(' ');
  if (LOW_QUALITY_MARKERS.test(qualityText) && !options.allowLowQuality) return null;
  const type = stream.type === 'mp4' ? 'mp4' : 'hls';
  const sourceHeaders = stream.headers
    && typeof stream.headers === 'object'
    && Object.keys(stream.headers).length > 0
    ? stream.headers
    : {};
  const relaySource = options.providerProxy ? getProviderProxyUrl(sourceUrl, sourceHeaders) : sourceUrl;
  if (!relaySource) return null;
  const url = type === 'mp4' && !options.proxy
    ? sourceUrl
    : getMediaProxyUrl(relaySource, sourceHeaders);

  return {
    url,
    type,
    label: stream.language || 'English',
    language,
    provider: '',
    subtitles,
  };
}

function providerStreams(payload: any, provider: string): any[] {
  if (provider === 'moviebox') return [];
  const streams = Array.isArray(payload?.streams) ? payload.streams : [];
  // VidNest's current Prime/VidRock handler calls the same records `sources`
  // instead of `streams`. Preserve the explicit language/type checks below;
  // this only adapts the response envelope, it does not broaden acceptance.
  const sources = provider === 'prime' && Array.isArray(payload?.sources)
    ? payload.sources
    : [];
  return [...streams, ...sources];
}

async function fetchProviderPayload(
  endpoint: string,
  provider: string,
  deadline: number,
  directPath?: string,
): Promise<any> {
  if (directPath && isResolverEgressBlocked()) {
    const direct = await fetchDirectProviderPayload(directPath, provider, deadline);
    if (direct.ok) return direct.payload;
    throw new ProviderRequestError(
      `Direct provider request failed (${direct.status ?? 'network'}). ${direct.detail}`,
      direct.status,
      direct.status === null || TRANSIENT_PROVIDER_STATUSES.has(direct.status),
    );
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < PROVIDER_MAX_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new ProviderRequestError('Provider resolution timed out.', null, false);
    }

    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort(), Math.min(PROVIDER_REQUEST_TIMEOUT_MS, remainingMs));
    try {
      const response = await fetch(retryEndpoint(endpoint, attempt + 1), {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const rawBody = await response.text();
      let body: any = null;
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = null;
      }

      if (response.ok) return await decryptVidNestPayload(body);

      const code = typeof body?.code === 'string' ? body.code : '';
      const decodedDetail = getProviderErrorDetail(body);
      const plainDetail = typeof body?.error === 'string' ? body.error : '';
      const detailText = decodedDetail || plainDetail;
      if (directPath && isResolverRateLimitBlock(response.status, detailText, code)) {
        rememberResolverEgressBlock(detailText);
        const direct = await fetchDirectProviderPayload(directPath, provider, deadline);
        if (direct.ok) return direct.payload;
      }
      const detail = detailText ? ` ${detailText}` : '';
      const requestError = new ProviderRequestError(
        `Provider request failed (${response.status}).${detail}`,
        response.status,
        TRANSIENT_PROVIDER_STATUSES.has(response.status) && !NON_RETRYABLE_PROVIDER_CODES.has(code),
        code,
      );
      lastError = requestError;
      if (!requestError.retryable || attempt === PROVIDER_MAX_ATTEMPTS - 1) {
        reportProviderTelemetry({
          provider: provider as BrowserTelemetryProvider,
          phase: 'resolve',
          outcome: 'failure',
          reason: providerErrorReason(requestError),
        });
        throw requestError;
      }
    } catch (error) {
      const requestError = error instanceof ProviderRequestError
        ? error
        : new ProviderRequestError(
          error instanceof Error && error.name === 'AbortError'
            ? `Provider ${provider} timed out while resolving this episode.`
            : 'Provider request failed.',
          null,
          true,
        );
      lastError = requestError;
      if (!requestError.retryable || attempt === PROVIDER_MAX_ATTEMPTS - 1) {
        reportProviderTelemetry({
          provider: provider as BrowserTelemetryProvider,
          phase: 'resolve',
          outcome: 'failure',
          reason: providerErrorReason(requestError),
        });
        throw requestError;
      }
    } finally {
      globalThis.clearTimeout(timeout);
    }

    // VidNest intermittently answers a valid title lookup with a short-lived
    // edge 502/504. One bounded retry absorbs that blip without ever opening
    // the provider page or silently switching the requested language.
    const retryDelay = Math.min(350, Math.max(0, deadline - Date.now()));
    if (retryDelay > 0) {
      await new Promise(resolve => globalThis.setTimeout(resolve, retryDelay));
    }
  }

  throw lastError || new Error('Provider request failed.');
}

function providerCooldownKey(provider: string, scope = provider): string {
  return `${provider}:${scope}`;
}

function isProviderCoolingDown(provider: string, scope = provider): boolean {
  const key = providerCooldownKey(provider, scope);
  const until = providerCooldowns.get(key) || 0;
  if (until <= Date.now()) {
    providerCooldowns.delete(key);
    return false;
  }
  return true;
}

function rememberProviderFailure(provider: string, error: unknown, scope = provider): void {
  if (!(error instanceof ProviderRequestError)) return;
  if (error.status === null || error.status === 403 || error.status === 429 || error.status >= 500) {
    providerCooldowns.set(providerCooldownKey(provider, scope), Date.now() + PROVIDER_COOLDOWN_MS);
  }
}

export function recordDirectPlaybackOutcome(playback: DirectPlayback, success: boolean): void {
  recordProviderOutcome(playback.provider, success);
  reportProviderTelemetry({
    provider: playback.provider as BrowserTelemetryProvider,
    phase: 'playback',
    outcome: success ? 'success' : 'failure',
    ...(success ? {} : { reason: 'media' as const }),
  });
}

function parseVidNestRoute(embedUrl: string): {
  kind: 'movie' | 'tv' | 'anime';
  provider: string;
  id: string;
  season?: string;
  episode?: string;
  audio?: 'dub' | 'sub';
} | null {
  let url: URL;
  try {
    url = new URL(embedUrl);
  } catch {
    return null;
  }

  if (url.hostname !== 'vidnest.fun') return null;

  const movieMatch = url.pathname.match(/^\/movie\/(\d+)\/?$/);
  if (movieMatch) {
    return { kind: 'movie', provider: getProviderName(url), id: movieMatch[1] };
  }

  const tvMatch = url.pathname.match(/^\/tv\/(\d+)\/(\d+)\/(\d+)\/?$/);
  if (tvMatch) {
    return {
      kind: 'tv',
      provider: getProviderName(url),
      id: tvMatch[1],
      season: tvMatch[2],
      episode: tvMatch[3],
    };
  }

  const animeMatch = url.pathname.match(/^\/(?:anime|animepahe)\/(\d+)\/(\d+)\/(dub|sub)\/?$/);
  if (animeMatch) {
    return {
      kind: 'anime',
      provider: 'hianime',
      id: animeMatch[1],
      episode: animeMatch[2],
      audio: animeMatch[3] as 'dub' | 'sub',
    };
  }

  return null;
}

export function isDirectVidNestRoute(embedUrl: string): boolean {
  return parseVidNestRoute(embedUrl) !== null;
}

export async function resolveDirectVidNestPlayback(
  embedUrl: string,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route) return null;

  if (identity) {
    const quarantine = getPlaybackQuarantine(identity);
    if (quarantine) {
      const retryMinutes = Math.max(1, Math.ceil((quarantine.expiresAt - Date.now()) / 60_000));
      throw new Error(`Playback is temporarily quarantined after failed verification. Retry in about ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`);
    }
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < RESOLUTION_MAX_ATTEMPTS; attempt += 1) {
    try {
      const playback = identity
        ? await resolveDirectVidNestPlaybackWithIdentity(embedUrl, identity)
        : await resolveDirectVidNestPlaybackUncached(embedUrl, identity);
      if (playback || attempt === RESOLUTION_MAX_ATTEMPTS - 1) {
        if (playback && identity) clearPlaybackQuarantine(identity);
        if (!playback && identity && route.kind === identity.kind) {
          const quarantine = rememberPlaybackQuarantine(
            identity,
            'No provider returned a verified playback route.',
          );
          const retryMinutes = Math.max(1, Math.ceil((quarantine.expiresAt - Date.now()) / 60_000));
          throw new Error(`Playback is temporarily quarantined after failed verification. Retry in about ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`);
        }
        return playback;
      }

      // A provider can return an empty result during a short edge hiccup. A
      // single delayed retry gives the route a chance to repopulate without
      // looping forever or bypassing identity checks.
      await new Promise(resolve => globalThis.setTimeout(resolve, RESOLUTION_RETRY_DELAY_MS));
    } catch (error) {
      lastError = error;
      const retryable = error instanceof ProviderRequestError
        ? error.retryable
        : error instanceof Error && /timed out|temporarily|unavailable|upstream|network|provider request failed/i.test(error.message);
      if (!retryable || attempt === RESOLUTION_MAX_ATTEMPTS - 1) throw error;
      await new Promise(resolve => globalThis.setTimeout(resolve, RESOLUTION_RETRY_DELAY_MS));
    }
  }

  if (lastError) throw lastError;
  return null;
}

type AnimePlaybackRoute = {
  kind: 'anime';
  provider: string;
  id: string;
  episode?: string;
  audio?: 'dub' | 'sub';
};

function getAnimePayloadMetadata(payload: any): Record<string, unknown> | null {
  const metadata = payload?.metadata || payload?.meta || payload?.data?.metadata;
  return metadata && typeof metadata === 'object' ? metadata : null;
}

function animePayloadMatchesRoute(
  payload: any,
  route: AnimePlaybackRoute,
): boolean {
  const metadata = getAnimePayloadMetadata(payload);
  if (!metadata) return true;

  const anilistId = metadata.anilistId ?? metadata.anilist_id;
  if (anilistId !== undefined && String(anilistId) !== route.id) return false;

  const episode = metadata.episode ?? metadata.episodeNumber ?? metadata.episode_number;
  if (episode !== undefined && Number(episode) !== Number(route.episode)) return false;

  const audio = String(metadata.subOrDub ?? metadata.audio ?? '').toLowerCase();
  if (!audio) return true;
  const isDub = audio === 'dub' || audio === 'english' || audio === 'en' || audio === 'main';
  const isSub = audio === 'sub' || audio === 'japanese' || audio === 'ja' || audio === 'original';
  return !(route.audio === 'dub' ? isSub : isDub);
}

async function resolveAnimePlayback(
  route: AnimePlaybackRoute,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  if (!route.episode || !route.audio) return null;

  const providerRoutes: Array<{
    id: 'gogoanime' | 'aniwave' | 'megaplay' | 'anitaku' | 'hianime';
    directPath?: string;
  }> = [
    // Prefer the route that is currently returning verified English media.
    // GogoAnime is retained as a last-resort independent fallback, but its
    // fast 404 must not consume the shared 15s budget before the healthy
    // Hianime/Anitaku paths get a chance to resolve.
    {
      id: 'anitaku',
      directPath: `hianime/anime/${route.id}/${route.episode}/${route.audio}/hd-1`,
    },
    {
      id: 'hianime',
      directPath: `hianime/anime/${route.id}/${route.episode}/${route.audio}/hd-2`,
    },
    {
      id: 'megaplay',
      directPath: `animehub/${route.id}/${route.episode}/${route.audio}`,
    },
    {
      id: 'aniwave',
      directPath: `aniwave_hls/${route.id}/${route.episode}/${route.audio}`,
    },
    { id: 'gogoanime' },
  ];
  const scope = `anime:${route.id}:${route.episode}:${route.audio}`;
  const healthyRoutes = providerRoutes.filter(({ id }) => !isProviderCoolingDown(id, scope));
  if (healthyRoutes.length === 0) {
    throw new ProviderRequestError(
      'All approved anime routes are cooling down; retry shortly.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  const routes = healthyRoutes;
  const deadline = Date.now() + 15_000;
  let lastProviderError: unknown = null;

  for (const providerRoute of routes) {
    const endpoint = `${DIRECT_RESOLVER_BASE}/anime/${route.id}/${route.episode}/${route.audio}`
      + `?server=${encodeURIComponent(providerRoute.id)}`;
    try {
      const payload = await fetchProviderPayload(
        endpoint,
        providerRoute.id,
        deadline,
        providerRoute.directPath,
      );
      const metadata = getAnimePayloadMetadata(payload);
      const providerIdentity = `${getProviderIdentityText(payload)} ${getProviderIdentityText(metadata)}`.trim();
      if (!animePayloadMatchesRoute(payload, route)
        || (identity && hasProviderIdentitySignal(payload)
          && (hasUnsafeMediaMarker(providerIdentity)
            || !matchesProviderIdentity(providerIdentity, identity, false)))) {
        reportMediaFailure(providerRoute.id);
        recordProviderOutcome(providerRoute.id, false);
        continue;
      }

      const sources = Array.isArray(payload?.sources)
        ? payload.sources
        : Array.isArray(payload?.multiSrc) ? payload.multiSrc : [];
      const sourceCandidates = sources.filter((candidate: any) => {
        if (!candidate?.file && !candidate?.url) return false;
        if (route.audio !== 'dub') return true;
        const language = String(candidate?.language || '').toLowerCase();
        return !language || language.includes('english') || language.includes('dub') || language === 'main';
      });
      const trackSource = Array.isArray(payload?.tracks)
        ? payload.tracks
        : Array.isArray(payload?.subtitles) ? payload.subtitles : [];
      const subtitles = trackSource
        .filter((track: any) => {
          const url = track?.file || track?.url;
          const label = String(track?.label || track?.lang || '').toLowerCase();
          return url && (!label || label.includes('english') || label === 'en');
        })
        .map((track: any) => ({
          url: getMediaProxyUrl(track.file || track.url, track.headers || {}),
          label: track.label || track.lang || 'English',
          language: 'en',
        }));

      for (const source of sourceCandidates) {
        const sourceIdentity = `${providerIdentity} ${getProviderIdentityText(source)}`.trim();
        if (identity && hasProviderIdentitySignal(source)
          && (hasUnsafeMediaMarker(sourceIdentity)
            || !matchesProviderIdentity(sourceIdentity, identity, false))) {
          continue;
        }

        const sourceWithHeaders = source.headers
          && typeof source.headers === 'object'
          && Object.keys(source.headers).length > 0
          ? source
          : {
            ...source,
            headers: source.referer
              ? { ...ANIME_PROVIDER_HEADERS, Referer: source.referer }
              : ANIME_PROVIDER_HEADERS,
          };
        const playback = asDirectPlayback(
          sourceWithHeaders,
          route.audio === 'dub' ? 'English' : 'Japanese',
          subtitles,
          { allowLowQuality: identity?.allowLowQuality },
        );
        if (playback && await probeDirectPlayback(playback, identity, false)) {
          recordProviderOutcome(providerRoute.id, true);
          return { ...playback, provider: providerRoute.id };
        }
      }

      reportMediaFailure(providerRoute.id);
      recordProviderOutcome(providerRoute.id, false);
    } catch (error) {
      lastProviderError = error;
      rememberProviderFailure(providerRoute.id, error, scope);
      recordProviderOutcome(providerRoute.id, false);
    }
  }

  if (lastProviderError) throw lastProviderError;
  return null;
}

async function resolveDirectVidNestPlaybackWithIdentity(
  embedUrl: string,
  identity: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route || route.kind !== identity.kind) return null;

  if (route.kind === 'anime') {
    let animePlayback: DirectPlayback | null = null;
    let animeError: unknown = null;
    try {
      animePlayback = await resolveAnimePlayback({ ...route, kind: 'anime' }, identity);
    } catch (err) {
      animeError = err;
    }
    if (animePlayback) return animePlayback;

    // Do not cross-fallback an anime audio route into a TV/TMDB route. The
    // latter can resolve a valid episode with the wrong language, which would
    // violate the active dub/sub certification. Keep this route fail-closed.
    if (animeError) throw animeError;
    return null;
  }

  if (!SUPPORTED_DIRECT_PROVIDERS.has(route.provider)) return null;

  const defaultProviderOrder = ['catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta', 'lamda'];
  const preferredProviders = route.provider && defaultProviderOrder.includes(route.provider)
    ? [route.provider, ...defaultProviderOrder.filter(provider => provider !== route.provider)]
    : defaultProviderOrder;
  // A resolver outage for one episode must not suppress the same provider for
  // every other title. Keep the circuit breaker, but scope it to the exact
  // requested route so neighboring episodes can still use a healthy edge.
  const providerScope = `${route.kind}:${route.id}:${route.season || ''}:${route.episode || ''}`;
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider, providerScope));
  if (healthyProviders.length === 0) {
    throw new ProviderRequestError(
      'All approved movie and TV routes are cooling down; retry shortly.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  const providerOrder = healthyProviders;
  const deadline = Date.now() + 15_000;
  let lastProviderError: unknown = null;
  let identityRejected = false;
  let mediaRejected = false;

  for (const provider of providerOrder) {
    const providerPath = route.kind === 'movie'
      ? 'movie/' + route.id
      : 'tv/' + route.id + '/' + route.season + '/' + route.episode;
    const endpoint = DIRECT_RESOLVER_BASE + '/' + providerPath
      + '?server=' + encodeURIComponent(provider);
    const directProviderPath = DIRECT_PROVIDER_ROUTES[provider]
      ? DIRECT_PROVIDER_ROUTES[provider] + '/' + providerPath
      : undefined;
    try {
      const payload = await fetchProviderPayload(endpoint, provider, deadline, directProviderPath);
      const streams = providerStreams(payload, provider);
      const payloadIdentity = getProviderIdentityText(payload);
      const verifyIdentity = (candidate: any, requireEpisode = false): boolean => {
        const identityText = (payloadIdentity + ' ' + getProviderIdentityText(candidate)).trim();
        const routeBoundMovieBox = hasRouteBoundMovieBoxIdentity(payload, candidate, provider);
        const routeBoundCatflix = hasRouteBoundCatflixIdentity(payload, candidate, provider, route, identity);
        const routeBoundPrimeTv = hasRouteBoundPrimeTvIdentity(payload, candidate, provider, route, identity);
        const routeBoundDirect = hasRouteBoundDirectIdentity(payload, candidate, provider);
        const routeBoundIdentity = routeBoundMovieBox || routeBoundCatflix || routeBoundPrimeTv || routeBoundDirect;
        if (!hasProviderIdentitySignal(payload) && !hasProviderIdentitySignal(candidate)) {
          if (!routeBoundIdentity) {
            identityRejected = true;
            return false;
          }
        }
        if (
          hasUnsafeMediaMarker(identityText)
          || (!routeBoundIdentity && !matchesProviderIdentity(identityText, identity, requireEpisode))
        ) {
          identityRejected = true;
          return false;
        }
        return true;
      };

      if (provider === 'lamda') {
        const englishStreams = streams.filter((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'original' || language.includes('original') || language.includes('english') || language === 'main')
            && (stream?.url || stream?.file);
        });
        for (const english of englishStreams) {
          if (!verifyIdentity(english, true)) continue;
          const playback = asDirectPlayback(english, 'English original', undefined, {
            allowLowQuality: identity.allowLowQuality,
            rejectAdMedia: true,
          });
          if (!playback) {
            mediaRejected = true;
            continue;
          }
          if (await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          mediaRejected = true;
        }
      } else if (provider === 'prime') {
        const englishSources = streams.filter((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'main' || language === 'original')
            && (stream?.url || stream?.file);
        });
        for (const english of englishSources) {
          if (!verifyIdentity(english, true)) continue;
          const routeBoundPrimeTv = hasRouteBoundPrimeTvIdentity(
            payload,
            english,
            provider,
            route,
            identity,
          );
          const originalPlayback = asDirectPlayback(english, 'English original', undefined, {
            // Prime's exact TV AVC edge is already a clean HLS source. Sending
            // it through the Megacloud wrapper changes the segment contract
            // and can make Chromium reject an otherwise valid native stream.
            // Keep the exception route-bound and retain the native probe.
            providerProxy: !routeBoundPrimeTv && String(english.type || '').toLowerCase() !== 'mp4',
            allowedHosts: routeBoundPrimeTv ? ROUTE_BOUND_PRIME_TV_MEDIA_HOSTS : undefined,
            allowLowQuality: identity.allowLowQuality,
            rejectAdMedia: true,
          });
          if (!originalPlayback) {
            mediaRejected = true;
            continue;
          }
          if (await probeDirectPlayback(originalPlayback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...originalPlayback, provider };
          }
          mediaRejected = true;
        }
      } else if (provider === 'moviebox') {
        const englishStreams = (Array.isArray(payload?.url) ? payload.url : []).filter((stream: any) =>
          String(stream?.lang || '').toLowerCase() === 'english'
          && String(stream?.type || '').toLowerCase() === 'mp4'
          && stream?.link
        );
        for (const english of englishStreams) {
          if (!verifyIdentity(english, true)) continue;
          const playback = asDirectPlayback({
            url: english.link,
            type: 'mp4',
            quality: english.resolution,
            label: english.lang,
            name: english.name,
            filename: english.filename,
            fileName: english.fileName,
            headers: MOVIEBOX_REQUEST_HEADERS,
          }, 'English', undefined, {
            proxy: true,
            allowedHosts: MOVIEBOX_MEDIA_HOSTS,
            allowLowQuality: identity.allowLowQuality,
          });
          if (!playback) {
            mediaRejected = true;
            continue;
          }
          if (await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          mediaRejected = true;
        }
      } else if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix' || provider === 'delta' || provider === 'filxer') {
        const streamEntries: Array<{ url: string; headers?: Record<string, string>; label?: string }> = [];
        if (Array.isArray(payload?.streams)) {
          for (const s of payload.streams) {
            const u = s?.url || s?.file;
            if (typeof u === 'string') {
              streamEntries.push({
                url: u,
                headers: s?.headers || payload?.headers,
                label: s?.label || s?.quality || payload?.label,
              });
            }
          }
        }
        const flatUrls = [
          payload?.url,
          ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
        ].filter((sourceUrl): sourceUrl is string => typeof sourceUrl === 'string');
        for (const u of flatUrls) {
          if (!streamEntries.some(e => e.url === u)) {
            streamEntries.push({
              url: u,
              headers: payload?.headers,
              label: payload?.label,
            });
          }
        }

        if (!verifyIdentity(payload, false)) {
          recordProviderOutcome(provider, false);
          continue;
        }
        for (const entry of streamEntries) {
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: entry.url,
            type: 'hls',
            quality: entry.label,
            label: 'English original catalog fallback',
            headers: entry.headers || {},
          }, 'English original', undefined, {
            proxy: true,
            allowedHost,
            providerProxy: provider === 'zeta',
            allowLowQuality: identity.allowLowQuality,
            rejectAdMedia: true,
          });
          if (!playback) {
            mediaRejected = true;
            continue;
          }
          if (await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
          mediaRejected = true;
        }
      }

      reportMediaFailure(provider);
      recordProviderOutcome(provider, false);
    } catch (error) {
      lastProviderError = error;
      rememberProviderFailure(provider, error, providerScope);
      recordProviderOutcome(provider, false);
    }
  }

  if (!lastProviderError && (mediaRejected || identityRejected)) {
    const quarantine = rememberPlaybackQuarantine(
      identity,
      mediaRejected
        ? 'No provider returned playable verified media.'
        : 'No provider returned verified title and episode identity.',
    );
    const retryMinutes = Math.max(1, Math.ceil((quarantine.expiresAt - Date.now()) / 60_000));
    throw new Error(`Playback is temporarily quarantined after failed verification. Retry in about ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`);
  }
  if (mediaRejected) {
    throw new Error('Providers returned no playable verified media route for this title. It remains unavailable rather than showing unrelated media.');
  }
  if (identityRejected) {
    throw new Error('No provider returned verified title and episode identity for this route. It remains unavailable rather than showing unrelated media.');
  }
  if (lastProviderError) throw lastProviderError;
  return null;
}

async function resolveDirectVidNestPlaybackUncached(
  embedUrl: string,
  identity?: DirectPlaybackIdentity,
): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route) return null;

  if (route.kind === 'anime') {
    let animePlayback: DirectPlayback | null = null;
    let animeError: unknown = null;
    try {
      animePlayback = await resolveAnimePlayback({ ...route, kind: 'anime' }, identity);
    } catch (err) {
      animeError = err;
    }
    if (animePlayback) return animePlayback;

    // Keep anime audio routes isolated from TV/TMDB fallbacks. A successful
    // TV route can still be the wrong language for an explicitly requested
    // English dub or subtitle track, so this branch remains fail-closed.
    if (animeError) throw animeError;
    return null;
  }

  if (!SUPPORTED_DIRECT_PROVIDERS.has(route.provider)) return null;

  // Movie and TV routes get a silent provider fallback. It is intentionally
  // kept inside the native resolver so the UI never displays a second dead
  // server button and the app never falls back to a provider page with
  // popups. The fallback only accepts an explicitly English stream, a
  // provider-labelled English-original MAIN stream, or an allow-listed HLS
  // source for this already-English catalog. It never guesses at Sub.
  const defaultProviderOrder = ['catflix', 'filxer', 'delta', 'videasy', 'moviebox', 'prime', 'zeta', 'lamda'];
  const preferredProviders = route.provider && defaultProviderOrder.includes(route.provider)
    ? [route.provider, ...defaultProviderOrder.filter(provider => provider !== route.provider)]
    : defaultProviderOrder;
  const providerScope = `${route.kind}:${route.id}:${route.season || ''}:${route.episode || ''}`;
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider, providerScope));
  if (healthyProviders.length === 0) {
    throw new ProviderRequestError(
      'All approved movie and TV routes are cooling down; retry shortly.',
      503,
      false,
      'provider_circuit_open',
    );
  }
  const providerOrder = rankProviders(healthyProviders);
  const deadline = Date.now() + 15_000;
  let lastProviderError: unknown = null;

  for (const provider of providerOrder) {
    const providerPath = route.kind === 'movie'
      ? `movie/${route.id}`
      : `tv/${route.id}/${route.season}/${route.episode}`;
    const endpoint = `${DIRECT_RESOLVER_BASE}/${providerPath}?server=${encodeURIComponent(provider)}`;
    const directProviderPath = DIRECT_PROVIDER_ROUTES[provider]
      ? `${DIRECT_PROVIDER_ROUTES[provider]}/${providerPath}`
      : undefined;

    try {
      const payload = await fetchProviderPayload(endpoint, provider, deadline, directProviderPath);
      const streams = providerStreams(payload, provider);

      if (provider === 'lamda') {
        const english = streams.find((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'original' || language.includes('original') || language.includes('english') || language === 'main')
            && (stream?.url || stream?.file);
        });
        const playback = asDirectPlayback(english, 'English original', undefined, {
          rejectAdMedia: true,
        });
        if (playback && await probeDirectPlayback(playback, identity)) {
          recordProviderOutcome(provider, true);
          return { ...playback, provider };
        }
        reportMediaFailure(provider);
        recordProviderOutcome(provider, false);
        continue;
      }

      if (provider === 'prime') {
        // Prime calls its original-language source MAIN rather than spelling
        // out English. Only an explicitly selected Prime route may use MAIN;
        // the hidden fallback accepts an English-labelled stream only.
        const english = streams.find((stream: any) =>
          String(stream?.language || '').toLowerCase() === 'english'
          && stream?.url
        );
        const englishPlayback = asDirectPlayback(english, 'English', undefined, {
          providerProxy: english && String(english.type || '').toLowerCase() !== 'mp4',
          rejectAdMedia: true,
        });
          if (englishPlayback && await probeDirectPlayback(englishPlayback, identity)) {
            recordProviderOutcome(provider, true);
            return { ...englishPlayback, provider };
          }

        if (route.provider === 'prime' || route.kind === 'tv') {
          const main = streams.find((stream: any) =>
            String(stream?.language || '').toUpperCase() === 'MAIN'
            && stream?.url
            && stream?.type === 'mp4'
          );
          const originalPlayback = asDirectPlayback(main, 'English original', undefined, {
            rejectAdMedia: true,
          });
            if (originalPlayback && await probeDirectPlayback(originalPlayback, identity)) {
              recordProviderOutcome(provider, true);
              return { ...originalPlayback, provider };
            }
        }
      }

      if (provider === 'moviebox') {
        // MovieBox exposes an explicit language field, so it is a safe
        // fallback for the same native player. Accept only English MP4 from
        // the allow-listed CDN; opaque HLS or unknown language stays hidden.
        const english = (Array.isArray(payload?.url) ? payload.url : []).find((stream: any) =>
          String(stream?.lang || '').toLowerCase() === 'english'
          && String(stream?.type || '').toLowerCase() === 'mp4'
          && stream?.link
        );
        const playback = asDirectPlayback({
          url: english?.link,
          type: 'mp4',
          quality: english?.resolution,
          label: english?.lang,
          headers: MOVIEBOX_REQUEST_HEADERS,
        }, 'English', undefined, { proxy: true, allowedHosts: MOVIEBOX_MEDIA_HOSTS });
        if (playback && await probeDirectPlayback(playback, identity)) {
          recordProviderOutcome(provider, true);
          return { ...playback, provider };
        }
      }

      if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix' || provider === 'delta' || provider === 'filxer') {
        const streamEntries: Array<{ url: string; headers?: Record<string, string>; label?: string }> = [];
        if (Array.isArray(payload?.streams)) {
          for (const s of payload.streams) {
            const u = s?.url || s?.file;
            if (typeof u === 'string') {
              streamEntries.push({
                url: u,
                headers: s?.headers || payload?.headers,
                label: s?.label || s?.quality || payload?.label,
              });
            }
          }
        }
        const flatUrls = [
          payload?.url,
          ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
        ].filter((sourceUrl): sourceUrl is string => typeof sourceUrl === 'string');
        for (const u of flatUrls) {
          if (!streamEntries.some(e => e.url === u)) {
            streamEntries.push({
              url: u,
              headers: payload?.headers,
              label: payload?.label,
            });
          }
        }

        for (const entry of streamEntries) {
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: entry.url,
            type: 'hls',
            quality: entry.label,
            label: 'English original catalog fallback',
            headers: entry.headers || {},
          }, 'English original', undefined, {
            proxy: true,
            allowedHost,
            providerProxy: provider === 'zeta',
            rejectAdMedia: true,
          });
          if (playback && await probeDirectPlayback(playback, identity)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
      }

      reportMediaFailure(provider);
      recordProviderOutcome(provider, false);
    } catch (error) {
      lastProviderError = error;
      rememberProviderFailure(provider, error, providerScope);
      recordProviderOutcome(provider, false);
    }
  }

  if (lastProviderError) throw lastProviderError;

  return null;
}
