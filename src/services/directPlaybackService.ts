import { reportProviderTelemetry, type BrowserTelemetryProvider, type BrowserTelemetryReason } from './providerTelemetryService';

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
  title: string;
  kind: 'movie' | 'tv' | 'anime';
  season?: number;
  episode?: number;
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
const DIRECT_PROVIDER_ROUTES: Record<string, string> = {
  lamda: 'allmovies',
  prime: 'vidrock',
  moviebox: 'moviebox',
  videasy: 'videasy',
  zeta: 'nextgencloudfabric',
  catflix: 'buzz',
};

// VidNest's API response is a custom-base64 JSON envelope. Keeping the
// decoder here lets the app consume the media URL without loading the ad
// bearing VidNest page in an iframe.
const VIDNEST_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';

const SUPPORTED_DIRECT_PROVIDERS = new Set(['lamda', 'prime', 'moviebox', 'videasy', 'zeta', 'catflix']);
const SUPPORTED_ANIME_PROVIDERS = new Set(['hianime', 'gogoanime', 'aniwave', 'megaplay', 'anitaku']);
const MOVIEBOX_MEDIA_HOST = 'bcdn.hakunaymatata.com';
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
const NON_RETRYABLE_PROVIDER_CODES = new Set(['provider_rate_limited', 'provider_circuit_open', 'provider_disabled']);
const PROVIDER_REQUEST_TIMEOUT_MS = 6500;
const PROVIDER_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_TIMEOUT_MS = 3000;
const MEDIA_PROBE_MAX_ATTEMPTS = 2;
const MEDIA_PROBE_RETRY_DELAY_MS = 250;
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
  if (error.code === 'provider_disabled') return 'runtime-policy';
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

function decryptVidNestPayload(payload: unknown): any {
  if (!payload || typeof payload !== 'object') return null;
  const envelope = payload as { encrypted?: boolean; data?: unknown };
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
  return url.searchParams.get('server')?.toLowerCase() || 'lamda';
}

function getMediaProxyUrl(url: string, headers: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    source: url,
    headers: JSON.stringify(headers),
  });
  return `${DIRECT_RESOLVER_BASE}/stream?${params.toString()}`;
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
    const decoded = decryptVidNestPayload(payload);
    return typeof decoded?.error === 'string' ? decoded.error.slice(0, 180) : '';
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
    const directUrl = new URL(`${DIRECT_PROVIDER_BASE}/${path}`);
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
      return { ok: true, payload: decryptVidNestPayload(body) };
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

  for (let attempt = 0; attempt < MEDIA_PROBE_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort(), MEDIA_PROBE_TIMEOUT_MS);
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
          ) {
            return true;
          }
        } else if (response.status === 200 || response.status === 206) {
          return true;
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

function asDirectPlayback(
  stream: any,
  language: DirectPlayback['language'],
  subtitles?: DirectSubtitle[],
  options: { proxy?: boolean; allowedHost?: string; providerProxy?: boolean; allowLowQuality?: boolean } = {},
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

      if (response.ok) return decryptVidNestPayload(body);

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

  let lastError: unknown = null;
  for (let attempt = 0; attempt < RESOLUTION_MAX_ATTEMPTS; attempt += 1) {
    try {
      const playback = identity
        ? await resolveDirectVidNestPlaybackWithIdentity(embedUrl, identity)
        : await resolveDirectVidNestPlaybackUncached(embedUrl);
      if (playback || attempt === RESOLUTION_MAX_ATTEMPTS - 1) return playback;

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
    // HiAnime is the primary anime route. It is the provider that returns the
    // current signed HLS records for the catalog's AniList episode IDs; keep
    // the other adapters as bounded fallbacks for provider-side gaps.
    {
      id: 'hianime',
      directPath: `hianime/anime/${route.id}/${route.episode}/${route.audio}/hd-2`,
    },
    { id: 'gogoanime' },
    {
      id: 'aniwave',
      directPath: `aniwave_hls/${route.id}/${route.episode}/${route.audio}`,
    },
    {
      id: 'megaplay',
      directPath: `animehub/${route.id}/${route.episode}/${route.audio}`,
    },
    {
      id: 'anitaku',
      directPath: `hianime/anime/${route.id}/${route.episode}/${route.audio}/hd-2`,
    },
  ];
  const scope = `anime:${route.id}:${route.episode}:${route.audio}`;
  const healthyRoutes = providerRoutes.filter(({ id }) => !isProviderCoolingDown(id, scope));
  const routes = healthyRoutes.length > 0 ? healthyRoutes : providerRoutes;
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
          : { ...source, headers: ANIME_PROVIDER_HEADERS };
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
    return resolveAnimePlayback({ ...route, kind: 'anime' }, identity);
  }

  if (!SUPPORTED_DIRECT_PROVIDERS.has(route.provider)) return null;

  const preferredProviders = route.provider === 'prime'
    ? ['prime', 'videasy', 'zeta', 'catflix', 'lamda', 'moviebox']
    : route.provider === 'moviebox'
      ? ['moviebox', 'videasy', 'zeta', 'catflix', 'prime', 'lamda']
      : route.provider === 'videasy'
        ? ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda']
        : route.provider === 'zeta'
          ? ['zeta', 'videasy', 'catflix', 'prime', 'moviebox', 'lamda']
          : route.provider === 'catflix'
            ? ['catflix', 'videasy', 'zeta', 'prime', 'moviebox', 'lamda']
            : ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda'];
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider));
  const providerOrder = healthyProviders.length > 0 ? healthyProviders : preferredProviders;
  const deadline = Date.now() + 15_000;
  let lastProviderError: unknown = null;
  let identityRejected = false;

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
        if (!hasProviderIdentitySignal(payload) && !hasProviderIdentitySignal(candidate)) {
          identityRejected = true;
          return false;
        }
        if (
          hasUnsafeMediaMarker(identityText)
          || !matchesProviderIdentity(identityText, identity, requireEpisode)
        ) {
          identityRejected = true;
          return false;
        }
        return true;
      };

      if (provider === 'lamda') {
        const englishStreams = streams.filter((stream: any) =>
          String(stream?.language || '').toLowerCase() === 'english'
          && (stream?.url || stream?.file)
        );
        for (const english of englishStreams) {
          if (!verifyIdentity(english, true)) continue;
          const playback = asDirectPlayback(english, 'English', undefined, {
            allowLowQuality: identity.allowLowQuality,
          });
          if (playback && await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
        identityRejected = true;
      } else if (provider === 'prime') {
        const englishSources = streams.filter((stream: any) => {
          const language = String(stream?.language || '').toLowerCase();
          return (language === 'english' || language === 'main' || language === 'original')
            && (stream?.url || stream?.file);
        });
        for (const english of englishSources) {
          if (!verifyIdentity(english, true)) continue;
          const originalPlayback = asDirectPlayback(english, 'English original', undefined, {
            providerProxy: String(english.type || '').toLowerCase() !== 'mp4',
            allowLowQuality: identity.allowLowQuality,
          });
          if (originalPlayback && await probeDirectPlayback(originalPlayback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...originalPlayback, provider };
          }
        }
        identityRejected = true;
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
            allowedHost: MOVIEBOX_MEDIA_HOST,
            allowLowQuality: identity.allowLowQuality,
          });
          if (playback && await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
        identityRejected = true;
      } else if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix') {
        const sourceUrls = [
          payload?.url,
          ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
        ].filter((sourceUrl, index, values): sourceUrl is string =>
          typeof sourceUrl === 'string' && values.indexOf(sourceUrl) === index,
        );
        if (!verifyIdentity(payload, false)) {
          recordProviderOutcome(provider, false);
          continue;
        }
        for (const sourceUrl of sourceUrls) {
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: sourceUrl,
            type: 'hls',
            quality: payload?.label,
            label: 'English original catalog fallback',
            headers: payload?.headers || {},
          }, 'English original', undefined, {
            proxy: true,
            allowedHost,
            providerProxy: provider !== 'videasy',
            allowLowQuality: identity.allowLowQuality,
          });
          if (playback && await probeDirectPlayback(playback, identity, false)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
        identityRejected = true;
      }

      reportMediaFailure(provider);
      recordProviderOutcome(provider, false);
    } catch (error) {
      lastProviderError = error;
      rememberProviderFailure(provider, error);
      recordProviderOutcome(provider, false);
    }
  }

  if (identityRejected) {
    throw new Error('No provider returned verified title and episode identity for this route. Playback is paused rather than showing unrelated media.');
  }
  if (lastProviderError) throw lastProviderError;
  return null;
}

async function resolveDirectVidNestPlaybackUncached(embedUrl: string): Promise<DirectPlayback | null> {
  const route = parseVidNestRoute(embedUrl);
  if (!route) return null;

  if (route.kind === 'anime') {
    return resolveAnimePlayback({ ...route, kind: 'anime' });
  }

  if (!SUPPORTED_DIRECT_PROVIDERS.has(route.provider)) return null;

  // Movie and TV routes get a silent provider fallback. It is intentionally
  // kept inside the native resolver so the UI never displays a second dead
  // server button and the app never falls back to a provider page with
  // popups. The fallback only accepts an explicitly English stream, a
  // provider-labelled English-original MAIN stream, or an allow-listed HLS
  // source for this already-English catalog. It never guesses at Sub.
  const preferredProviders = route.provider === 'prime'
    ? ['prime', 'videasy', 'zeta', 'catflix', 'lamda', 'moviebox']
    : route.provider === 'moviebox'
      ? ['moviebox', 'videasy', 'zeta', 'catflix', 'prime', 'lamda']
      : route.provider === 'videasy'
        ? ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda']
      : route.provider === 'zeta'
        ? ['zeta', 'videasy', 'catflix', 'prime', 'moviebox', 'lamda']
      : route.provider === 'catflix'
        ? ['catflix', 'videasy', 'zeta', 'prime', 'moviebox', 'lamda']
        : ['videasy', 'zeta', 'catflix', 'prime', 'moviebox', 'lamda'];
  const healthyProviders = preferredProviders.filter(provider => !isProviderCoolingDown(provider));
  const providerOrder = rankProviders(healthyProviders.length > 0 ? healthyProviders : preferredProviders);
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
        const english = streams.find((stream: any) =>
          String(stream?.language || '').toLowerCase() === 'english'
          && stream?.url
        );
        const playback = asDirectPlayback(english, 'English');
        if (playback && await probeDirectPlayback(playback)) {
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
        });
          if (englishPlayback && await probeDirectPlayback(englishPlayback)) {
            recordProviderOutcome(provider, true);
            return { ...englishPlayback, provider };
          }

        if (route.provider === 'prime' || route.kind === 'tv') {
          const main = streams.find((stream: any) =>
            String(stream?.language || '').toUpperCase() === 'MAIN'
            && stream?.url
            && stream?.type === 'mp4'
          );
          const originalPlayback = asDirectPlayback(main, 'English original');
            if (originalPlayback && await probeDirectPlayback(originalPlayback)) {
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
        }, 'English', undefined, { proxy: true, allowedHost: MOVIEBOX_MEDIA_HOST });
        if (playback && await probeDirectPlayback(playback)) {
          recordProviderOutcome(provider, true);
          return { ...playback, provider };
        }
      }

      if (provider === 'videasy' || provider === 'zeta' || provider === 'catflix') {
        const sourceUrls = [
          payload?.url,
          ...(Array.isArray(payload?.all_urls) ? payload.all_urls : []),
        ].filter((sourceUrl, index, values): sourceUrl is string =>
          typeof sourceUrl === 'string' && values.indexOf(sourceUrl) === index,
        );
        for (const sourceUrl of sourceUrls) {
          const allowedHost = provider === 'videasy' ? ALTERNATE_HLS_MEDIA_HOSTS.videasy : undefined;
          const playback = asDirectPlayback({
            url: sourceUrl,
            type: 'hls',
            quality: payload?.label,
            label: 'English original catalog fallback',
            headers: payload?.headers || {},
          }, 'English original', undefined, {
            proxy: true,
            allowedHost,
            providerProxy: provider !== 'videasy',
          });
          if (playback && await probeDirectPlayback(playback)) {
            recordProviderOutcome(provider, true);
            return { ...playback, provider };
          }
        }
      }

      reportMediaFailure(provider);
      recordProviderOutcome(provider, false);
    } catch (error) {
      lastProviderError = error;
      rememberProviderFailure(provider, error);
      recordProviderOutcome(provider, false);
    }
  }

  if (lastProviderError) throw lastProviderError;

  return null;
}
